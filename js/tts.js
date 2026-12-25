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
 * 책 읽어 주기가 '중간에 자꾸 끊기는' 문제도 여기서 함께 막는다:
 *  ⑥ 긴 글은 한 번에 읽히면 Chrome(약 15초) · iOS 가 중간에 잘라 버린다
 *     → 글을 짧은 덩어리(청크)로 나누고 onend 마다 이어서 읽는다. 느린 배속일수록 더 짧게 나눈다.
 *  ⑦ utterance 를 지역 변수로만 두면 크롬이 가비지 컬렉션으로 치워 onend 가 오지 않는다
 *     → 지금 말하는 utterance 를 current 에 붙잡아 둔다.
 *  ⑧ onend 가 영영 오지 않는 경우에도 멈추지 않게 워치독을 둔다(스스로 pause 되면 resume 후 재시도).
 *  ⑨ 세대 번호(runGen)로 끊은 발화의 늦은 onend/onerror 가 다음 문장을 깨우지 못하게 한다.
 *
 * 쓰는 법: EunseoTTS.speak(text, 'zh-CN', 0.8, { onend, onerror }) / EunseoTTS.stop()
 */
(function (root) {
  'use strict';

  var synth = root.speechSynthesis || null;
  var Utter = root.SpeechSynthesisUtterance || null;
  var pending = null;      // 다음 틱에 보낼 발화 타이머
  var watchdog = null;     // onend 가 오지 않을 때를 대비하는 안전 타이머
  var runGen = 0;          // 지금 살아 있는 읽기 세대
  var current = null;      // 지금 말하는 utterance — GC 로 사라지지 않게 붙잡아 둔다
  var warmed = false;
  var silentEl = null;     // 무음 재생용 <audio> — 옛 iOS 오디오 세션 승격
  var silentStop = null;   // 무음 요소를 멈출 타이머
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

  /* ------------------------------------------------------- 긴 글 나누기
     Chrome 은 한 발화가 약 15초를 넘으면 중간에 끊기고, iOS 는 더 짧게 잘리는 때가 있다.
     그래서 문장 하나도 안전한 길이의 덩어리로 나눠 이어 읽는다. 나누는 틈은 눈에 띄지 않을 만큼 짧다. */

  function chunkLimit(lang, rate) {
    var p = String(lang || '').toLowerCase().slice(0, 2);
    var base = (p === 'zh' || p === 'ja') ? 46 : (p === 'ko' ? 78 : 140);
    var r = Math.max(0.1, Number(rate) || 1);
    // 느리게 읽을수록 한 덩어리를 짧게(같은 글자라도 오래 걸리므로)
    var scaled = Math.round(base * Math.min(1, r / 0.88));
    return Math.max((p === 'zh' || p === 'ja') ? 18 : 36, scaled);
  }

  var ABBREV_END = /(?:^|[\s(])(?:mr|mrs|ms|dr|st|jr|sr|vs|etc|no|vol|ch|capt|col|gen|rev|prof|hon|sir|chapter)\.$/i;

  /* ------------------------------------------------- 말하기 전 글 다듬기 (sanitizeForSpeech)
     화면 글은 그대로 두고 소리로 읽기 직전에만 기호를 걷어 낸다.
     · “ ” ‘ ’ " ' 따옴표는 소리 내어 읽지 않으므로 모두 뺀다
       — 단, don't · it's · Pooh's · o'clock 처럼 낱말 안의 어포스트로피는 그대로 둔다
     · _기울임_ · *강조* · [그림] 표시와 긴 대시(--, ----, —)는 말의 쉼으로 바꾼다
     · 다 걷어 낸 뒤 기호만 남는 조각은 발화 큐에 넣지 않는다 */
  function sanitizeForSpeech(text) {
    var s = String(text == null ? '' : text);
    if (!s) return '';
    // [illustration] 같은 대괄호 안 지시문
    s = s.replace(/\[[^\]]*\]/g, ' ');
    // 줄바꿈·탭 → 공백 하나
    s = s.replace(/\s+/g, ' ').trim();
    // 긴 대시(--, ----, —)는 짧은 쉼(쉼표)으로
    s = s.replace(/\s*(?:--+|—+)\s*/g, ', ');
    // 기울임·강조 표시(_word_, *word*)
    s = s.replace(/[_*]+/g, ' ');
    // 따옴표 — 낱말 안의 어포스트로피는 먼저 표시해 두고 살린다
    s = s.replace(/([A-Za-zÀ-ÖØ-öø-ÿ])['’‘]([A-Za-zÀ-ÖØ-öø-ÿ])/g, '$1\u0001$2');
    s = s.replace(/["“”‘’']/g, '');
    s = s.replace(/\u0001/g, "'");
    // 쉼표·마침표 앞 공백과 겹친 쉼표 정리
    s = s.replace(/\s+([,.;:!?…])/g, '$1');
    s = s.replace(/,(?:\s*,)+/g, ',');
    s = s.replace(/\s+/g, ' ').trim();
    return s;
  }

  /** 소리 내어 읽을 글자가 하나라도 있는가 — 기호·따옴표만 남은 조각은 거른다 */
  function speakable(text) {
    return /[A-Za-z0-9\u00C0-\u024F\u0370-\u03FF\u0400-\u04FF\u0590-\u06FF\u0900-\u0DFF\u3040-\u30FF\u3400-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF]/.test(String(text || ''));
  }

  function splitForSpeech(text, lang, rate) {
    // 화면에 보이는 원문은 그대로 두고, 소리로 읽을 글만 다듬는다
    var s = sanitizeForSpeech(text).replace(/\s+/g, ' ').trim();
    if (!s) return [];
    var limit = chunkLimit(lang, rate);
    if (s.length <= limit) return speakable(s) ? [s] : [];
    var out = [];
    var rest = s;
    while (rest.length > limit) {
      var hard = rest.slice(0, limit + 1);
      var floor = Math.floor(limit * 0.45);
      var cut = -1;
      var i;
      // ① 문장 끝 부근 ② 쉼표 ③ 공백 순서로 자를 자리를 찾는다
      for (i = hard.length - 1; i >= floor; i -= 1) {
        if (!/[.!?;:。！？；：…]/.test(hard.charAt(i))) continue;
        var after = hard.charAt(i + 1);
        if (after && !/[\s"'”’)\]]/.test(after)) continue;
        var head = rest.slice(0, i + 1);
        if (ABBREV_END.test(head) || /(?:^|\s)[A-Z]\.$/.test(head)) continue;
        cut = i + 1;
        break;
      }
      if (cut < 0) {
        var floorC = Math.floor(limit * 0.4);
        for (i = hard.length - 1; i >= floorC; i -= 1) {
          if (/[,，、—–]/.test(hard.charAt(i))) { cut = i + 1; break; }
        }
      }
      if (cut < 0) {
        var sp = hard.lastIndexOf(' ');
        if (sp > limit * 0.3) cut = sp;
      }
      if (cut <= 0 || cut > limit + 1) cut = limit;
      // 닫는 괄호·따옴표가 다음 조각 첫머리로 떨어지지 않게 앞 조각 끝에 붙인다
      while (cut < rest.length && /[)\]}”’"'』」]/.test(rest.charAt(cut))) cut += 1;
      var piece = rest.slice(0, cut).trim();
      if (piece && speakable(piece)) out.push(piece);
      rest = rest.slice(cut).replace(/^\s+/, '');
    }
    if (rest && speakable(rest)) out.push(rest);
    return out;
  }

  function msPerChar(lang) {
    var p = String(lang || '').toLowerCase().slice(0, 2);
    if (p === 'zh' || p === 'ja') return 300;
    if (p === 'ko') return 190;
    return 78;
  }
  function estimateMs(text, lang, rate) {
    var r = Math.max(0.1, Number(rate) || 1);
    return Math.max(1200, Math.round(String(text || '').length * msPerChar(lang) / r));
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

  function clearTimers() {
    if (pending) { root.clearTimeout(pending); pending = null; }
    if (watchdog) { root.clearTimeout(watchdog); watchdog = null; }
  }

  function stop() {
    runGen += 1;
    clearTimers();
    current = null;
    if (!synth) return;
    try { synth.cancel(); } catch (e) { warn('읽기를 멈추지 못했어요', e); }
    scheduleSilentStop();
  }

  /**
   * @param {string} text 읽을 글
   * @param {string} lang 'zh-CN' 같은 목소리 언어
   * @param {number} rate 말하는 속도(0.1~2)
   * @param {{onend?:Function,onerror?:Function}} cbs 끝났을 때·실패했을 때 (긴 글은 모든 덩어리를 다 읽은 뒤 onend)
   * @returns {boolean} 읽기를 시작했는지
   */
  function speak(text, lang, rate, cbs) {
    if (!supported()) return false;
    var t = String(text == null ? '' : text).trim();
    if (!t) return false;
    var handlers = cbs || {};

    // 손가락이 닿은 그 순간에 무음 스위치를 넘긴다(이 호출이 제스처 밖이면 효과가 없다)
    promote();

    clearTimers();
    var gen = ++runGen;
    var r = Math.max(0.1, Math.min(2, Number(rate) || 1));
    var chunks = splitForSpeech(t, lang, r);
    if (!chunks.length) return false;

    var busy = false;
    try { busy = Boolean(synth.speaking || synth.pending); } catch (e) { busy = false; }
    if (busy) {
      try { synth.cancel(); } catch (e) { warn('앞의 읽기를 끊지 못했어요', e); }
    }
    try {
      if (synth.paused && typeof synth.resume === 'function') synth.resume();
    } catch (e) { warn('읽기를 다시 시작하지 못했어요', e); }

    function finish(type, ev) {
      if (gen !== runGen) return;
      clearTimers();
      current = null;
      scheduleSilentStop();
      if (type === 'error') { if (handlers.onerror) handlers.onerror(ev); }
      else if (handlers.onend) handlers.onend();
    }

    function sayChunk(idx) {
      if (gen !== runGen) return;
      var chunk = chunks[idx];
      var u = new Utter(chunk);
      u.lang = lang || '';
      u.rate = r;
      u.pitch = 1;
      u.volume = 1;
      var voice = pickVoice(lang);
      if (voice) u.voice = voice;
      current = u; // GC 방지 — onend 가 올 때까지 붙잡아 둔다
      var done = false;

      function onDone(type, ev) {
        if (done) return;
        done = true;
        if (gen !== runGen) return;
        if (watchdog) { root.clearTimeout(watchdog); watchdog = null; }
        if (type === 'error') { finish('error', ev); return; }
        if (idx + 1 < chunks.length) {
          pending = root.setTimeout(function () { pending = null; sayChunk(idx + 1); }, 60);
        } else {
          finish('end');
        }
      }

      u.onend = function () { onDone('end'); };
      u.onerror = function (ev) {
        // 'interrupted'·'canceled' 는 우리가 끊었을 때라 오류가 아니다
        var code = ev && ev.error;
        if (code && code !== 'interrupted' && code !== 'canceled') warn('읽어 주기가 실패했어요 (' + code + ')');
        onDone('error', ev);
      };

      // 워치독 — 이 덩어리 길이에 맞춰 새로 건다. 스스로 pause 되면 resume 으로 깨우고 한 번 더 기다린다
      if (watchdog) { root.clearTimeout(watchdog); watchdog = null; }
      (function armForChunk() {
        var ms = Math.round(estimateMs(chunk, lang, r) * 1.7) + 3500;
        watchdog = root.setTimeout(function () {
          if (gen !== runGen) return;
          watchdog = null;
          var speaking = false, paused = false;
          try {
            speaking = Boolean(synth.speaking) && current === u;
            paused = Boolean(synth.paused);
          } catch (e) { /* */ }
          if ((paused || speaking) && !u.__wdRetry) {
            u.__wdRetry = true;
            try { if (paused && typeof synth.resume === 'function') synth.resume(); } catch (e2) { /* */ }
            armForChunk();
            return;
          }
          warn('읽어 주기 응답이 없어 다음으로 넘어가요');
          onDone('end');
        }, ms);
      })();

      try {
        synth.speak(u);
        if (synth.paused && typeof synth.resume === 'function') synth.resume();
      } catch (e) {
        warn('읽어 주기를 시작하지 못했어요', e);
        onDone('error', e);
      }
    }

    // 안드로이드 크롬이 cancel 직후의 speak 를 버리지 않도록 다음 틱에 보낸다
    pending = root.setTimeout(function () {
      pending = null;
      try { if (synth.paused && typeof synth.resume === 'function') synth.resume(); } catch (e) { /* */ }
      sayChunk(0);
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

  var api = {
    supported: supported,
    speak: speak,
    stop: stop,
    warmUp: warmUp,
    pickVoice: pickVoice,
    promote: promote,
    sanitizeForSpeech: sanitizeForSpeech,
    splitForSpeech: splitForSpeech
  };
  root.EunseoTTS = api;
  bindWarmUp();
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
