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
 *
 * 쓰는 법: EunseoTTS.speak(text, 'zh-CN', 0.8, { onend, onerror }) / EunseoTTS.stop()
 */
(function (root) {
  'use strict';

  var synth = root.speechSynthesis || null;
  var Utter = root.SpeechSynthesisUtterance || null;
  var pending = null;   // 다음 틱에 보낼 발화 타이머
  var warmed = false;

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

  function stop() {
    if (pending) { root.clearTimeout(pending); pending = null; }
    if (!synth) return;
    try { synth.cancel(); } catch (e) { warn('읽기를 멈추지 못했어요', e); }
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
    u.onend = function () { if (handlers.onend) handlers.onend(); };
    u.onerror = function (ev) {
      // 'interrupted'·'canceled' 는 우리가 끊었을 때라 오류가 아니다
      var code = ev && ev.error;
      if (code && code !== 'interrupted' && code !== 'canceled') warn('읽어 주기가 실패했어요 (' + code + ')');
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

  var api = { supported: supported, speak: speak, stop: stop, warmUp: warmUp, pickVoice: pickVoice };
  root.EunseoTTS = api;
  bindWarmUp();
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
