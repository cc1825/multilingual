/**
 * 은서의 다국어 놀이터 — 음성 읽어 주기 공용 도우미 (window.EunseoTTS)
 *
 * 아이폰에서는 잘 되는데 갤럭시 탭(안드로이드 크롬·삼성 인터넷)에서 소리가 안 나오던 문제를
 * 한곳에서 막는다. 원인과 대응:
 *  ① cancel() 과 speak() 를 같은 틱에 부르면 안드로이드 크롬이 발화를 버린다
 *     → 실제로 말하는 중일 때만 cancel 하고, speak 는 다음 틱에 보낸다.
 *  ② getVoices() 가 처음엔 빈 배열이다(voiceschanged 로 늦게 채워진다)
 *     → 목소리를 못 찾으면 utterance.lang 만 두고 브라우저가 고르게 한다. + voiceschanged 대기.
 *  ③ cancel 뒤 paused 로 남는 경우가 있다 → resume() 으로 깨운다.
 *  ④ 실패를 조용히 삼키지 않는다 → 콘솔 경고를 남긴다.
 *  ⑤ 아이폰 무음 스위치가 켜져 있으면 소리가 나지 않는다
 *     → 누른 그 손가락 안에서 오디오 세션을 '미디어 재생'으로 올린다(promote).
 *        · Safari 16.4+ : navigator.audioSession.type = 'playback'
 *        · 그 API 가 없는 옛 iOS : 무음 WAV 를 loop 로 재생해 세션을 미디어 쪽으로 끌어온다.
 *        재생이 끝나면 무음 요소는 잠시 뒤 멈춘다(다른 앱 소리를 오래 붙잡지 않도록).
 *
 * 쓰는 법: EunseoTTS.speak(text, 'zh-CN', 0.8, { onend, onerror }) / EunseoTTS.stop()
 */
(function (root) {
  'use strict';

  var synth = root.speechSynthesis || null;
  var Utter = root.SpeechSynthesisUtterance || null;
  var pending = null;   // 다음 틱에 보낼 발화 타이머
  var warmed = false;
  var silentEl = null;  // 무음 재생용 <audio> — 옛 iOS 오디오 세션 승격
  var silentStop = null; // 무음 요소를 멈출 타이머
  var silentWarned = false;
  var SESSION_GRACE = 3000; // 마지막 발화 뒤 무음 요소를 유지하는 시간(연속 읽기 대비)

  function supported() {
    return Boolean(synth && typeof Utter === 'function');
  }

  function warn(what, err) {
    if (root.console && root.console.warn) root.console.warn('[tts] ' + what, err || '');
  }

  /** 목소리 목록이 늦게 도착하는 브라우저를 위해 미리 한 번 불러 둔다 */
  function warmUp() {
    if (!synth || warmed) return;
    warmed = true;
    try {
      if (typeof synth.addEventListener === 'function') {
        synth.addEventListener('voiceschanged', function () {
          try { synth.getVoices(); } catch (e) { /* 목록 없음 */ }
        });
      }
      synth.getVoices();
    } catch (e) { warn('목소리 목록을 읽지 못했어요', e); }
  }

  function pickVoice(lang) {
    var want = String(lang || '').slice(0, 2).toLowerCase();
    var list = [];
    try { list = synth.getVoices ? synth.getVoices() : []; } catch (e) { list = []; }
    if (!want || !list || !list.length) return null;
    var i;
    // ① 같은 언어의 기본 목소리 ② 같은 언어 아무 목소리
    for (i = 0; i < list.length; i += 1) {
      var l = String(list[i].lang || '').toLowerCase();
      if (l.indexOf(want) === 0 && list[i].default) return list[i];
    }
    for (i = 0; i < list.length; i += 1) {
      if (String(list[i].lang || '').toLowerCase().indexOf(want) === 0) return list[i];
    }
    return null;
  }

  /* ------------------------------------------------------------ 오디오 세션
     iOS 는 페이지 소리를 기본 'ambient' 로 두고, 그 갈래만 무음 스위치가 막는다.
     'playback'(미디어 재생)으로 올리면 스위치가 켜져 있어도 소리가 난다.
     반드시 사용자가 누른 그 순간(제스처 안)에 불러야 한다. */

  /** 0.5초짜리 8비트 무음 WAV — 파일 없이 그 자리에서 만든다 */
  function silentUrl() {
    try {
      var rate = 8000, n = rate / 2;
      var buf = new ArrayBuffer(44 + n);
      var v = new DataView(buf);
      function tag(off, s) { for (var i = 0; i < s.length; i += 1) v.setUint8(off + i, s.charCodeAt(i)); }
      tag(0, 'RIFF'); v.setUint32(4, 36 + n, true); tag(8, 'WAVE'); tag(12, 'fmt ');
      v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
      v.setUint32(24, rate, true); v.setUint32(28, rate, true);
      v.setUint16(32, 1, true); v.setUint16(34, 8, true);
      tag(36, 'data'); v.setUint32(40, n, true);
      for (var i = 0; i < n; i += 1) v.setUint8(44 + i, 128); // 8비트 PCM 의 무음
      return root.URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
    } catch (e) { warn('무음 안내음을 만들지 못했어요', e); return ''; }
  }

  function silentElement() {
    if (silentEl || !root.document || !root.document.createElement) return silentEl;
    try {
      var a = root.document.createElement('audio');
      a.setAttribute('playsinline', '');
      a.setAttribute('webkit-playsinline', '');
      a.setAttribute('aria-hidden', 'true');
      a.loop = true;
      a.preload = 'auto';
      a.src = silentUrl();
      a.style.display = 'none';
      (root.document.body || root.document.documentElement).appendChild(a);
      silentEl = a;
    } catch (e) { warn('무음 안내음 요소를 만들지 못했어요', e); }
    return silentEl;
  }

  function startSilentLoop() {
    var a = silentElement();
    if (!a) return;
    try {
      var p = a.play();
      if (p && typeof p.then === 'function') {
        p.then(null, function () {
          if (!silentWarned) { silentWarned = true; warn('무음 안내음이 막혔어요 — 그래도 읽기는 그대로 시도해요'); }
        });
      }
    } catch (e) { warn('무음 안내음을 재생하지 못했어요', e); }
  }

  function keepSilentLoop() {
    if (silentStop) { root.clearTimeout(silentStop); silentStop = null; }
    startSilentLoop();
  }

  function scheduleSilentStop() {
    if (!silentEl) return;
    if (silentStop) root.clearTimeout(silentStop);
    silentStop = root.setTimeout(function () {
      silentStop = null;
      try { if (silentEl) silentEl.pause(); } catch (e) { /* 이미 멈춤 */ }
    }, SESSION_GRACE);
  }

  /** 아이폰·아이패드인가 (아이패드OS 13+ 는 MacIntel 로 보인다) */
  function isIOS() {
    var nav = root.navigator || {};
    var ua = String(nav.userAgent || '');
    if (/iP(hone|ad|od)/.test(ua)) return true;
    return nav.platform === 'MacIntel' && Number(nav.maxTouchPoints || 0) > 1;
  }

  /**
   * 무음 스위치가 켜져 있어도 소리가 나도록 오디오 세션을 올린다.
   * 반드시 클릭·터치 핸들러 안에서(제스처와 같은 틱) 부른다.
   * @returns {boolean} 'playback' 세션을 확인했는지
   */
  function promote() {
    var playback = false;
    try {
      var sess = root.navigator && root.navigator.audioSession;
      if (sess) {
        if (sess.type !== 'playback') sess.type = 'playback';
        playback = sess.type === 'playback';
      }
    } catch (e) { warn('오디오 세션을 미디어 재생으로 올리지 못했어요', e); }
    // 안드로이드는 이 처리가 필요 없고, 무음 요소를 계속 틀면 알림이 생길 수 있어 iOS 에서만
    if (isIOS()) keepSilentLoop();
    return playback;
  }

  function stop() {
    if (pending) { root.clearTimeout(pending); pending = null; }
    if (!synth) return;
    try { synth.cancel(); } catch (e) { warn('읽기를 멈추지 못했어요', e); }
    scheduleSilentStop();
  }

  /**
   * @param {string} text 읽을 글
   * @param {string} lang 'zh-CN' 같은 목소리 언어
   * @param {number} rate 말하는 속도(0.1~2)
   * @param {{onend?:Function,onerror?:Function}} cbs 끝났을 때·실패했을 때
   * @returns {boolean} 읽기를 시작했는지
   */
  function speak(text, lang, rate, cbs) {
    if (!supported()) return false;
    var t = String(text == null ? '' : text);
    if (!t) return false;
    var handlers = cbs || {};

    // 손가락이 닿은 그 순간에 무음 스위치를 넘긴다(이 호출이 제스처 밖이면 효과가 없다)
    promote();

    if (pending) { root.clearTimeout(pending); pending = null; }

    var busy = false;
    try { busy = Boolean(synth.speaking || synth.pending); } catch (e) { busy = false; }
    if (busy) {
      try { synth.cancel(); } catch (e) { warn('앞의 읽기를 끊지 못했어요', e); }
    }
    try {
      if (synth.paused && typeof synth.resume === 'function') synth.resume();
    } catch (e) { warn('읽기를 다시 시작하지 못했어요', e); }

    var u = new Utter(t);
    u.lang = lang || '';
    u.rate = Math.max(0.1, Math.min(2, Number(rate) || 1));
    u.pitch = 1;
    u.volume = 1;
    var voice = pickVoice(lang);
    if (voice) u.voice = voice;
    u.onend = function () {
      scheduleSilentStop();
      if (handlers.onend) handlers.onend();
    };
    u.onerror = function (ev) {
      // 'interrupted'·'canceled' 는 우리가 끊었을 때라 오류가 아니다
      var code = ev && ev.error;
      if (code && code !== 'interrupted' && code !== 'canceled') warn('읽어 주기가 실패했어요 (' + code + ')');
      scheduleSilentStop();
      if (handlers.onerror) handlers.onerror(ev);
    };

    // 안드로이드 크롬이 cancel 직후의 speak 를 버리지 않도록 다음 틱에 보낸다
    pending = root.setTimeout(function () {
      pending = null;
      try {
        synth.speak(u);
        if (synth.paused && typeof synth.resume === 'function') synth.resume();
      } catch (e) {
        warn('읽어 주기를 시작하지 못했어요', e);
        if (handlers.onerror) handlers.onerror(e);
      }
    }, busy ? 120 : 30);
    return true;
  }

  /** 화면을 처음 눌렀을 때 목소리 목록을 한 번 깨운다(안드로이드) */
  function bindWarmUp() {
    if (!synth) return;
    try {
      root.addEventListener('pointerdown', warmUp, { passive: true, once: true });
      root.addEventListener('touchstart', warmUp, { passive: true, once: true });
      root.addEventListener('click', warmUp, { once: true });
      if (root.document && root.document.readyState !== 'loading') warmUp();
    } catch (e) { warn('목소리를 미리 불러오지 못했어요', e); }
  }

  var api = { supported: supported, speak: speak, stop: stop, warmUp: warmUp, pickVoice: pickVoice, promote: promote };
  root.EunseoTTS = api;
  bindWarmUp();
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
