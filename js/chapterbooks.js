/**
 * 은서의 다국어 놀이터 — 어린이 명작 챕터북 · 책 읽기 모드 (window.ChapterBooks)
 *
 * · 라이브러리 위쪽 '명작 챕터북' 선반에 19권 표지를 보여 주고,
 * · 책을 고르면 종이책처럼 문단이 이어지는 전체 화면 책 읽기 모드로 연다.
 * · 쪽 넘기기: 좌우 스와이프 · 하단 이전/다음 쪽 · 키보드 ←/→ · 목차 점프
 * · 문장을 누르면 은은한 형광펜 하이라이트 + 문장 듣기(🔊) + 한국어 뜻 보기
 * · 낱말을 콕 누르면 뜻과 발음(🔊) 팝업 — 내장 낱말 사전 → 기기 캐시 → Gemini 키 순서
 * · 읽던 위치와 책별 읽기 속도(0.5×·0.7×·1×)는 이 기기에 저장한다.
 *
 * 🎧 원음(LibriVox · 2026-12-25)
 * · data/chapterbook_audio.json 의 LibriVox 원음을 Internet Archive에서 실시간 스트리밍한다(MP3는 리포에 없음).
 * · 원음이 있는 책은 기본 🎧 원음, 없는 책(나니아)은 TTS. 원음 ↔ TTS 전환 가능.
 * · ▶ 원음 듣기 ↔ ⏸ 일시중지 ↔ ▶ 이어 듣기 · 시크 슬라이더 · 배속(0.7·0.85·1·1.2×) · 장 끝 → 다음 장 자동 연속 재생.
 * · 마지막 듣던 장·시간을 localStorage에 기억하고, 문장 타임스탬프(data/cb_ts)가 있으면
 *   재생 중인 문장을 실시간으로 비추고(쪽도 따라 넘김) 문장 듣기(🔊)는 그 문장 원음 구간만 정확히 재생한다.
 *   타임스탬프가 없는 책은 문장 듣기(🔊)가 TTS로 자연스럽게 폴백한다.
 */
(function (root) {
  'use strict';

  var INDEX_URL = 'data/chapterbooks/index.json';
  var GLOSSARY_URL = 'data/chapterbooks/en-glossary.json';
  var AUDIO_URL = 'data/chapterbook_audio.json';
  var LS_PROGRESS = 'eunseo.chapterbook.progress.v1';
  var LS_SPEED = 'eunseo.chapterbook.speed.v1';
  var LS_AUDIO_POS = 'eunseo.chapterbook.audioPos.v1';
  var LS_AUDIO_RATE = 'eunseo.chapterbook.audioRate.v1';
  var SPEEDS = [0.5, 0.7, 1];
  var TTS_RATE_CYCLE = [1, 0.7, 0.5];
  var AUDIO_RATES = [0.7, 0.85, 1, 1.2];
  var SEG_PAD = 0.12;

  var state = {
    index: null,
    indexPromise: null,
    audioIndex: null,
    audioIndexPromise: null,
    book: null,
    slug: '',
    bookCache: {},
    bookPromise: null,
    glossary: null,
    glossaryPromise: null,
    chapterIndex: 0,
    pageIndex: 0,
    pages: [],
    dimKey: '',
    pageSentences: {},
    open: false,
    speakingKind: '',
    speakToken: 0,
    readPaused: false,
    readResumeIndex: 0,
    activeSentenceEl: null,
    figCtx: null,
    speed: 1,
    sel: null,
    selFromWord: false,   // 단어 탭으로 고른 문장(하단 문장 바 없이 낱말 팝업만) — 팝업을 닫으면 해제
    wordEl: null,
    wordToken: 0,
    transToken: 0,
    lastSwipeAt: 0,
    lastLongPressAt: 0,
    press: null,
    pointer: null,
    sheetToken: 0,
    sheetOpen: false,
    sheetTs: -1,
    tocOpen: false,
    resizeTimer: null,
    anchoredPi: null,
    /* 🎧 원음 재생기 */
    source: 'tts',
    audEl: null,
    aud: {
      available: false,
      book: null,
      chapterIdx: -1,
      loadedUrl: '',
      duration: 0,
      playing: false,
      loading: false,
      hasPaused: false,
      rate: 1,
      pendingResume: 0,
      pendingSeek: -1,      // 메타데이터를 받으면 옮겨 갈 위치(초)
      pausedChapter: -1,    // 일시중지한 자리의 장·쪽 — 같은 쪽 이어 듣기인지 판정
      pausedPage: -1,
      resumePage: -1,       // 책을 열 때 저장된 위치가 있던 쪽
      lastSaveAt: 0,
      tsPtr: -1
    },
    seg: { on: false, idx: -1, start: 0, end: 0, token: 0, wasPlaying: false, iv: 0, raf: 0 },
    tsData: null,
    tsSlug: '',
    tsPromise: null,
    tsSentences: null,
    tsCursor: 0,
    tsPageMap: null,
    audioHighlightTs: -1,
    seekDragging: false
  };

  function $(sel, el) { return (el || document).querySelector(sel); }
  function $$(sel, el) { return Array.prototype.slice.call((el || document).querySelectorAll(sel)); }
  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function assetUrl(path) {
    try { return new URL(path, document.baseURI).href; } catch (e) { return path; }
  }
  /* 인라인 SVG 아이콘 — 이모지(▶ ⏸ 🔊 ⏹) 대신 글자색(currentColor)을 따르는 깔끔한 벡터
     · play: 삼각형 · pause: 두 줄 막대 · speaker: 스피커 · stop: 네모 · loading: 도는 점 */
  var ICON_PATHS = {
    play: '<path d="M8 5v14l11-7z"/>',
    pause: '<path d="M6 5h4.4v14H6zM13.6 5H18v14h-4.4z"/>',
    speaker: '<path d="M3 9v6h4l5 4V5L7 9H3z"/><path d="M15.5 8.5a5 5 0 0 1 0 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M18 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
    stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>',
    loading: '<circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-dasharray="34 16"/>'
  };
  function svgIcon(kind) {
    var inner = ICON_PATHS[kind] || ICON_PATHS.play;
    return '<svg class="cb-ico" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false">' + inner + '</svg>';
  }
  /** 버튼 안에 [아이콘 + 글자]를 넣는다 — 같은 내용이면 다시 그리지 않는다 */
  function setBtnIcon(btn, kind, text) {
    if (!btn) return;
    var key = kind + '|' + text;
    if (btn._cbIconKey === key) return;
    btn._cbIconKey = key;
    btn.innerHTML = svgIcon(kind) + '<span>' + esc(text) + '</span>';
  }
  function fetchJson(url) {
    return fetch(url, { cache: 'no-cache' }).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    });
  }
  function readLS(key, fallback) {
    try {
      var raw = root.localStorage.getItem(key);
      if (raw) return JSON.parse(raw);
    } catch (e) { /* 저장이 막힌 브라우저 */ }
    return fallback;
  }
  function writeLS(key, value) {
    try { root.localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* 저장 공간 없음 */ }
  }
  function toast(message, isError) {
    var el = $('#toast');
    if (!el) return;
    el.textContent = message;
    el.className = 'toast' + (isError ? ' is-error' : '');
    el.hidden = false;
    root.clearTimeout(toast._timer);
    toast._timer = root.setTimeout(function () { el.hidden = true; }, 3200);
  }
  function clamp(n, min, max) { return Math.max(min, Math.min(max, n)); }

  function progressMap() {
    var map = readLS(LS_PROGRESS, {});
    return map && typeof map === 'object' ? map : {};
  }
  function progressOf(slug) {
    var p = progressMap()[slug];
    return p && typeof p === 'object' ? p : { chapter: 0, page: 0 };
  }
  function saveProgress() {
    if (!state.slug) return;
    var map = progressMap();
    var page = state.pages[state.pageIndex] || [];
    var first = page.length ? page[0] : null;
    map[state.slug] = {
      chapter: state.chapterIndex,
      page: state.pageIndex,
      para: first ? first.pi : 0,
      updatedAt: Date.now()
    };
    writeLS(LS_PROGRESS, map);
  }
  function speedMap() {
    var map = readLS(LS_SPEED, {});
    return map && typeof map === 'object' ? map : {};
  }
  function speedOf(slug) {
    var v = Number(speedMap()[slug]);
    return SPEEDS.indexOf(v) >= 0 ? v : 1;
  }
  function audioRateOf() {
    var v = Number(readLS(LS_AUDIO_RATE, 1));
    return AUDIO_RATES.indexOf(v) >= 0 ? v : 1;
  }
  function audioPosMap() {
    var m = readLS(LS_AUDIO_POS, {});
    return m && typeof m === 'object' ? m : {};
  }
  function audioPosOf(slug) {
    var p = audioPosMap()[slug];
    return p && typeof p === 'object' ? p : null;
  }
  function saveAudioPos(force) {
    if (!state.slug || !state.aud.available || !state.aud.loadedUrl) return;
    var now = Date.now();
    if (!force && now - state.aud.lastSaveAt < 4000) return;
    state.aud.lastSaveAt = now;
    var a = state.audEl;
    var t = a ? (Number(a.currentTime) || 0) : 0;
    if (state.seg.on && state.seg.start) t = state.seg.start;
    var map = audioPosMap();
    var posPage = (state.aud.hasPaused && state.aud.pausedPage >= 0) ? state.aud.pausedPage : state.pageIndex;
    map[state.slug] = { chapter: state.aud.chapterIdx, time: Math.round(t * 10) / 10, page: posPage, updatedAt: now };
    writeLS(LS_AUDIO_POS, map);
  }

  /* ---------------------------------------- 쪽에서 듣기 시작하기 (이어 듣기 판정 · 시작 위치)
     · 같은 쪽에서 잠깐 멈췄다 ▶ 이어 듣기 → 멈춘 정확한 초에서 계속
     · 처음 듣거나 다른 쪽으로 넘겨 둔 뒤 ▶ 원음 듣기 → 지금 쪽 첫 문장 자리에서 시작
       (타임스탬프가 있는 장은 그 문장의 s, 없으면 쪽 글자 비율 × 길이로 어림) */
  function audioPausedHere() {
    return Boolean(state.aud.hasPaused) &&
      state.aud.pausedChapter === state.chapterIndex &&
      state.aud.pausedPage === state.pageIndex;
  }
  function markAudioPaused(on) {
    state.aud.hasPaused = Boolean(on);
    state.aud.pausedChapter = on ? state.chapterIndex : -1;
    state.aud.pausedPage = on ? state.pageIndex : -1;
  }
  /** 지금 쪽 첫 문장의 원음 타임스탬프(초) — 타임스탬프가 없는 장이면 -1 */
  function pageFirstTsStart() {
    var list = state.tsSentences;
    if (!list || !list.length) return -1;
    var els = $$('#cbPageText .cb-sent');
    for (var i = 0; i < els.length; i += 1) {
      var sid = els[i].getAttribute('data-sent');
      var d = sid ? state.pageSentences[sid] : null;
      if (d && d.ts !== undefined && d.ts !== null && d.ts >= 0 && list[d.ts]) return Math.max(0, list[d.ts].s - 0.15);
    }
    return -1;
  }
  /** 타임스탬프 없는 장 — 이 쪽 앞까지의 글자 비율로 원음 위치를 어림한다 */
  function pageEstimateTime() {
    var pages = state.pages || [];
    var idx = state.pageIndex;
    if (idx <= 0 || pages.length <= 1) return 0;
    var before = 0, all = 0;
    for (var i = 0; i < pages.length; i += 1) {
      var len = 0;
      for (var j = 0; j < pages[i].length; j += 1) {
        if (pages[i][j].fig) continue;
        len += String(pages[i][j].text || '').length;
      }
      all += len;
      if (i < idx) before += len;
    }
    var dur = Number(state.aud.duration) || 0;
    if (!(dur > 0) && state.audEl && isFinite(state.audEl.duration)) dur = state.audEl.duration;
    if (!(dur > 0) || !(all > 0)) return 0;
    return Math.max(0, Math.min(dur - 1, dur * (before / all)));
  }
  /** ▶ 원음 듣기를 누를 때 시작할 위치 — 지금 쪽 첫 문장(타임스탬프 → 없으면 비율 어림) */
  function audioPageStartTime() {
    var ts = pageFirstTsStart();
    if (ts >= 0) return ts;
    return pageEstimateTime();
  }
  function fmtTime(sec) {
    sec = Math.max(0, Math.floor(Number(sec) || 0));
    var h = Math.floor(sec / 3600);
    var m = Math.floor((sec % 3600) / 60);
    var s = sec % 60;
    var ss = s < 10 ? '0' + s : '' + s;
    if (h) return h + ':' + (m < 10 ? '0' + m : m) + ':' + ss;
    return m + ':' + ss;
  }

  /* ------------------------------------------------------- 자료 불러오기 */
  function loadIndex() {
    if (state.index) return Promise.resolve(state.index);
    if (state.indexPromise) return state.indexPromise;
    state.indexPromise = fetchJson(assetUrl(INDEX_URL)).then(function (json) {
      state.index = json && Array.isArray(json.books) ? json : { books: [] };
      return state.index;
    }).catch(function (err) {
      state.indexPromise = null;
      throw err;
    });
    return state.indexPromise;
  }

  function loadBook(slug) {
    if (state.bookCache[slug]) return Promise.resolve(state.bookCache[slug]);
    if (state.bookPromise && state.slug === slug) return state.bookPromise;
    var url = assetUrl('data/chapterbooks/' + encodeURIComponent(slug) + '.json');
    state.bookPromise = fetchJson(url).then(function (book) {
      state.bookCache[slug] = book;
      return book;
    }).catch(function (err) {
      if (state.slug === slug) state.bookPromise = null;
      throw err;
    });
    return state.bookPromise;
  }

  function loadGlossary() {
    if (state.glossary) return Promise.resolve(state.glossary);
    if (state.glossaryPromise) return state.glossaryPromise;
    state.glossaryPromise = fetchJson(assetUrl(GLOSSARY_URL)).then(function (json) {
      state.glossary = (json && json.words) || {};
      return state.glossary;
    }).catch(function () {
      state.glossary = {};
      return state.glossary;
    });
    return state.glossaryPromise;
  }

  /* ========================================================= 🎧 원음 재생기 (LibriVox · Internet Archive)
     · 실제 사람이 읽은 LibriVox 원음을 챕터별로 실시간 스트리밍한다(MP3는 리포에 넣지 않음).
     · 한 개의 <audio> 로 챕터 재생과 문장 구간 재생(타임스탬프)을 함께 쓴다.
     · iOS Safari: 시크는 일시정지 → currentTime → seeked(또는 타임아웃) → play 순서로 한다.
     · TTS 와는 서로 배타(mutex) — 원음을 틀면 TTS 를 멈추고, TTS 를 틀면 원음을 잠깐 멈춘다. */
  function loadAudioIndex() {
    if (state.audioIndex) return Promise.resolve(state.audioIndex);
    if (state.audioIndexPromise) return state.audioIndexPromise;
    state.audioIndexPromise = fetchJson(assetUrl(AUDIO_URL)).then(function (json) {
      state.audioIndex = json && typeof json === 'object' ? json : { books: {} };
      return state.audioIndex;
    }).catch(function (err) {
      state.audioIndexPromise = null;
      throw err;
    });
    return state.audioIndexPromise;
  }

  function audioIndexFor(slug) {
    var idx = state.audioIndex;
    if (!idx || !idx.books) return null;
    var b = idx.books[slug];
    return b && b.chapters && b.chapters.length ? b : null;
  }

  /** 이 책의 타임스탬프 파일이 있는지 (data/chapterbook_audio.json 의 timestamps 매니페스트) */
  function tsManifestFor(slug) {
    var idx = state.audioIndex;
    var t = idx && idx.timestamps ? idx.timestamps[slug] : null;
    return t && t.file ? t : null;
  }

  function loadTsFor(slug, chapterIdx) {
    var man = tsManifestFor(slug);
    if (!man) return Promise.resolve(null);
    // 매니페스트에 타임스탬프가 있는 책이면 파일을 받아 둔다 — 다른 장으로 옮겨 다닐 때도 바로 쓰려고
    var p;
    if (state.tsSlug === slug && state.tsData) p = Promise.resolve(state.tsData);
    else if (state.tsSlug === slug && state.tsPromise) p = state.tsPromise;
    else {
      state.tsSlug = slug;
      state.tsData = null;
      state.tsPromise = fetchJson(assetUrl(man.file)).then(function (json) {
        state.tsData = json && json.chapters ? json : { chapters: {} };
        return state.tsData;
      }).catch(function () {
        state.tsData = { chapters: {} };
        return state.tsData;
      });
      p = state.tsPromise;
    }
    return p.then(function (data) {
      if (state.slug !== slug) return null;
      if (state.tsSlug !== slug) { state.tsSlug = slug; state.tsData = data; }
      var ch = data && data.chapters ? data.chapters[String(chapterIdx)] : null;
      state.tsSentences = ch && ch.sentences && ch.sentences.length ? ch.sentences : null;
      state.tsPageMap = null;
      state.audioHighlightTs = -1;
      return state.tsSentences;
    });
  }

  /** 저장된 타임스탬프가 있으면 지금 장에 적용 (장 이동 때 동기적으로) */
  function applyTsForChapter(chapterIdx) {
    var man = tsManifestFor(state.slug);
    state.audioHighlightTs = -1;
    state.tsPageMap = null;
    if (!man || !state.tsData || state.tsSlug !== state.slug) { state.tsSentences = null; return null; }
    var ch = state.tsData.chapters ? state.tsData.chapters[String(chapterIdx)] : null;
    state.tsSentences = ch && ch.sentences && ch.sentences.length ? ch.sentences : null;
    return state.tsSentences;
  }

  function audioEl() {
    if (state.audEl) return state.audEl;
    var a = new Audio();
    a.preload = 'metadata';
    try { a.setAttribute('playsinline', ''); } catch (e) { /* */ }
    a.addEventListener('loadedmetadata', onAudioMeta);
    a.addEventListener('durationchange', onAudioMeta);
    a.addEventListener('timeupdate', onAudioTime);
    a.addEventListener('progress', function () { /* 버퍼링 진행 */ });
    a.addEventListener('ended', onAudioEnded);
    a.addEventListener('error', onAudioError);
    a.addEventListener('playing', function () { if (!state.seg.on) { if (state.aud.pendingSeek >= 0) applyPendingAudioSeek(); state.aud.playing = true; state.aud.loading = false; setReadButton(); updateAudioTimeUI(); } });
    a.addEventListener('waiting', function () { if (state.aud.playing && !state.seg.on) { state.aud.loading = true; setReadButton(); } });
    a.addEventListener('canplay', function () { if (state.aud.pendingSeek >= 0) applyPendingAudioSeek(); if (state.aud.loading) { state.aud.loading = false; setReadButton(); } });
    state.audEl = a;
    return a;
  }

  function audioChapterMeta(idx) {
    var b = state.aud.book;
    if (!b || !b.chapters) return null;
    return b.chapters[idx] || null;
  }

  function setAudioChapter(idx, opts) {
    if (!state.aud.available) return;
    var ch = audioChapterMeta(idx);
    if (!ch) return;
    var a = audioEl();
    var o = opts || {};
    state.aud.chapterIdx = idx;
    state.aud.loadedUrl = ch.url;
    state.aud.duration = Number(ch.dur) || 0;
    state.aud.pendingResume = Number(o.resume) || 0;
    state.aud.pendingSeek = -1;
    state.aud.hasPaused = state.aud.pendingResume > 2;
    state.aud.pausedChapter = -1;
    state.aud.pausedPage = -1;
    state.aud.loading = false;
    state.aud.tsPtr = -1;
    state.audioHighlightTs = -1;
    state.seg.on = false;
    state.seg.token += 1;
    clearAudioHighlight();
    try { a.pause(); } catch (e) { /* */ }
    state.aud.playing = false;
    try { a.src = ch.url; a.load(); } catch (e) { /* */ }
    updateAudioTimeUI();
    setReadButton();
  }

  /* ---------------------------------------- 하단 도크 — 슬라이더 1개를 원음 시크 ↔ 쪽 넘김에 함께 쓴다 */
  function sliderIsAudio() {
    return state.source === 'audio' && state.aud.available;
  }
  function currentAudioDuration() {
    var a = state.audEl;
    return (a && isFinite(a.duration) && a.duration > 0) ? a.duration : (Number(state.aud.duration) || 0);
  }
  function updateAudioTimeUI() {
    var a = state.audEl;
    var dur = currentAudioDuration();
    var cur = a && a.readyState >= 1 ? (Number(a.currentTime) || 0) : (state.aud.pendingResume || (a ? Number(a.currentTime) || 0 : 0));
    if (state.seg.on) cur = a ? Number(a.currentTime) || 0 : cur;
    var timeEl = $('#cbAudioTime');
    if (timeEl) timeEl.textContent = fmtTime(cur) + ' / ' + fmtTime(dur);
    var seek = $('#cbSeek');
    if (seek && sliderIsAudio()) {
      seek.disabled = !(dur > 0);
      if (!state.seekDragging) {
        var frac = dur > 0 ? Math.max(0, Math.min(1, cur / dur)) : 0;
        seek.value = dur > 0 ? Math.round(frac * 10000) : 0;
        seek.style.setProperty('--p', (frac * 100).toFixed(1) + '%');
      }
    }
  }
  /** 하단 도크를 지금 모드(원음 시크 / TTS 쪽 넘김)에 맞춘다 */
  function syncDockMode() {
    var seek = $('#cbSeek');
    var timeEl = $('#cbAudioTime');
    var none = $('#cbAudioNone');
    var audioMode = sliderIsAudio();
    if (seek) seek.setAttribute('aria-label', audioMode ? '원음 재생 위치' : '쪽 이동 슬라이더');
    if (audioMode) {
      if (timeEl) timeEl.hidden = false;
      if (none) none.hidden = true;
      if (seek) {
        seek.classList.add('is-audio');
        seek.min = '0';
        seek.max = '10000';
        seek.step = '1';
        seek.disabled = !(currentAudioDuration() > 0);
      }
      updateAudioTimeUI();
    } else {
      if (timeEl) timeEl.hidden = true;
      if (seek) seek.classList.remove('is-audio');
      if (none) {
        none.hidden = !state.book;
        none.textContent = state.aud.available ? 'TTS로 읽어요' : '원음 없음 · TTS로 읽어요';
      }
      paintPageSlider(state.pageIndex, (state.pages || []).length || 1, false);
    }
  }
  /** 타임스탬프가 없는 장에서 시간 비율(t/duration)에 맞는 쪽을 글자 비율로 어림한다 */
  function pageForTimeRatio(t, dur) {
    var pages = state.pages || [];
    if (!pages.length || !(dur > 0)) return 0;
    var frac = clamp(t / dur, 0, 0.9999);
    var lens = [];
    var all = 0;
    for (var i = 0; i < pages.length; i += 1) {
      var len = 0;
      for (var j = 0; j < pages[i].length; j += 1) {
        var b = pages[i][j];
        if (b && !b.fig) len += String(b.text || '').length;
      }
      lens.push(len);
      all += len;
    }
    if (!(all > 0)) return clamp(Math.floor(frac * pages.length), 0, pages.length - 1);
    var acc = 0;
    for (var k = 0; k < lens.length; k += 1) {
      acc += lens[k];
      if (frac * all <= acc) return k;
    }
    return pages.length - 1;
  }
  /** 고른 시간 t에 해당하는 문장을 찾아 그 쪽으로 넘기고 .is-audio 하이라이트를 켠다 */
  function highlightSeekTime(t) {
    var list = state.tsSentences;
    if (!list || !list.length) return false;
    var idx = 0;
    for (var i = 0; i < list.length; i += 1) {
      if (list[i].s - 0.06 <= t) idx = i;
      else break;
    }
    if (!state.tsPageMap) buildTsPageMap();
    var map = state.tsPageMap || {};
    var pg = map[idx];
    if (pg === undefined) {
      for (var d = 1; d < list.length && pg === undefined; d += 1) {
        if (map[idx - d] !== undefined) pg = map[idx - d];
        else if (map[idx + d] !== undefined) pg = map[idx + d];
      }
    }
    if (pg !== undefined && pg >= 0 && pg < state.pages.length && (pg !== state.pageIndex || !findPageSentElForTs(idx))) {
      var old = state.pageIndex;
      state.pageIndex = pg;
      renderPage(pg === old ? '' : (pg > old ? 'next' : 'prev'), { keepReading: true });
    }
    var target = findPageSentElForTs(idx);
    if (!target) return false;
    clearAudioHighlight();
    state.audioHighlightTs = idx;
    target.classList.add('is-audio');
    scrollSentenceIntoView(target);
    return true;
  }
  /** 통합 슬라이더를 놓았을 때 — 그 시간으로 시크 + 그 시간의 문장/쪽으로 자동 이동 */
  function seekAudioTo(t) {
    var a = audioEl();
    var dur = currentAudioDuration();
    if (!(dur > 0)) return;
    t = clamp(t, 0, Math.max(0, dur - 0.05));
    if (state.seg.on) stopAudioSegment(false);
    try { a.currentTime = t; } catch (e) { /* */ }
    state.aud.pendingSeek = -1;
    state.aud.pendingResume = 0;
    state.audioHighlightTs = -1;
    clearAudioHighlight();
    if (state.tsSentences && state.tsSentences.length) {
      highlightSeekTime(t);
    } else if (state.pages && state.pages.length > 1) {
      var pg = pageForTimeRatio(t, dur);
      if (pg !== state.pageIndex) {
        var old = state.pageIndex;
        state.pageIndex = pg;
        renderPage(pg > old ? 'next' : 'prev', { keepReading: true });
      }
    }
    markAudioPaused(true);
    updateAudioTimeUI();
    setReadButton();
    saveAudioPos(true);
  }

  /** 메타데이터가 늦게 와도 옮겨 갈 자리(pendingSeek)로 꼭 시크한다
     · iOS Safari 는 스트리밍 MP3 가 로딩 중일 때 currentTime 대입을 무시할 때가 있어
       loadedmetadata · canplay · playing 때마다 다시 확인해 옮긴다 */
  function applyPendingAudioSeek() {
    var a = state.audEl;
    if (!a || state.aud.pendingSeek < 0 || a.readyState < 1) return;
    var dur = (isFinite(a.duration) && a.duration > 0) ? a.duration : (state.aud.duration || 0);
    var t = state.aud.pendingSeek;
    if (dur > 0) t = Math.min(t, Math.max(0, dur - 0.3));
    try { a.currentTime = t; } catch (e) { /* */ }
    state.aud.pendingSeek = -1;
    state.aud.pendingResume = 0;
  }

  function onAudioMeta() {
    var a = state.audEl;
    if (!a) return;
    if (isFinite(a.duration) && a.duration > 0) state.aud.duration = a.duration;
    if (state.aud.pendingSeek >= 0) {
      // 쪽 첫 문장 자리로 옮겨서 시작 (메타데이터가 늦게 왔을 때)
      applyPendingAudioSeek();
    } else if (state.aud.pendingResume > 1) {
      var t = Math.min(state.aud.pendingResume, Math.max(0, state.aud.duration - 1));
      try { a.currentTime = t; } catch (e) { /* */ }
      state.aud.pendingResume = 0;
    }
    state.aud.loading = false;
    updateAudioTimeUI();
    setReadButton();
    if (state.aud.playing && state.tsSentences) paintAudioHighlight(a.currentTime || 0);
  }

  function onAudioTime() {
    var a = state.audEl;
    if (!a) return;
    if (state.seg.on) {
      updateAudioTimeUI();
      return;
    }
    updateAudioTimeUI();
    if (state.aud.playing) {
      saveAudioPos(false);
      if (state.tsSentences) paintAudioHighlight(Number(a.currentTime) || 0);
    }
  }

  function onAudioError() {
    var a = state.audEl;
    if (!a || !a.error) return;
    if (state.seg.on) {
      finishSegment(false);
      toast('이 문장의 원음 구간을 불러오지 못했어요', true);
      return;
    }
    if (!state.aud.loadedUrl) return;
    var was = state.aud.playing || state.aud.loading;
    state.aud.playing = false;
    state.aud.loading = false;
    setReadButton();
    if (was) {
      // 재생을 눌러서 시작한 뒤 실패 — 토스트로 알리고 TTS 로 이어서 들려준다
      toast('원음을 불러오지 못했어요 — TTS로 이어서 들려줄게요', true);
      fallbackToTts(true);
    } else if (state.source === 'audio') {
      // 책을 열면서 미리 받아 보던 메타데이터가 실패 — 저절로 TTS 를 틀지는 않고, TTS 로 바꿔 둔다
      fallbackToTts(false);
      toast('원음을 불러오지 못해 TTS로 준비했어요', true);
    }
  }

  function fallbackToTts(autoStart) {
    if (!state.open || !state.book) return;
    state.source = 'tts';
    if (state.seg.on) stopAudioSegment(false);
    if (state.audEl && !state.audEl.paused) { try { state.audEl.pause(); } catch (e) { /* */ } }
    state.aud.playing = false;
    state.aud.loading = false;
    renderSourceUI();
    if (autoStart && state.speakingKind !== 'page') {
      var items = pageItems();
      if (items.length) togglePageReading();
    }
  }

  function audioPlay() {
    if (!state.aud.available || state.source !== 'audio' || !state.book) return;
    var a = audioEl();
    if (!state.aud.loadedUrl || state.aud.chapterIdx !== state.chapterIndex) {
      setAudioChapter(state.chapterIndex, {});
    }
    // TTS 와 절대 겹치지 않는다
    if (state.seg.on) stopAudioSegment(false);
    ttsStopAll();
    var cur = audioChapterMeta(state.aud.chapterIdx);
    if (cur && a.src !== cur.url) { try { a.src = cur.url; a.load(); } catch (e) { /* */ } }
    try { a.playbackRate = state.aud.rate; } catch (e) { /* */ }
    // 같은 쪽에서 멈췄던 자리면 그 정확한 초에서 이어 듣고,
    // 아니면(처음 듣기 · 다른 쪽으로 넘긴 뒤) 지금 쪽 첫 문장 자리에서 시작한다
    if (!audioPausedHere()) {
      var target = audioPageStartTime();
      state.aud.pendingResume = 0;
      state.aud.pendingSeek = Math.max(0, target);
      if (a.src) applyPendingAudioSeek();
    } else if (a.readyState >= 1) {
      // v35: 멈춘 자리에서 이어 들을 때는 1.2초만 되감아 말이 잘리지 않게
      var back = Math.max(0, (Number(a.currentTime) || 0) - 1.2);
      if ((Number(a.currentTime) || 0) - back > 0.05) { try { a.currentTime = back; } catch (e) { /* */ } }
    }
    markAudioPaused(false);
    state.aud.playing = true;
    state.aud.loading = true;
    setReadButton();
    var p;
    try { p = a.play(); } catch (e) { state.aud.playing = false; state.aud.loading = false; setReadButton(); toast('원음을 재생하지 못했어요', true); return; }
    if (p && p.catch) {
      p.catch(function () {
        if (state.seg.on) return;
        state.aud.playing = false;
        state.aud.loading = false;
        setReadButton();
      });
    }
    saveAudioPos(true);
  }

  function audioPause(silent) {
    var a = state.audEl;
    if (a && !a.paused) { try { a.pause(); } catch (e) { /* */ } }
    if (state.seg.on) stopAudioSegment(false);
    var was = state.aud.playing;
    state.aud.playing = false;
    state.aud.loading = false;
    if (was || silent !== 'quiet') markAudioPaused(Boolean(a && (a.currentTime || 0) > 0.2) || state.aud.hasPaused);
    saveAudioPos(true);
    setReadButton();
    updateAudioTimeUI();
  }

  function audioToggle() {
    if (!state.aud.available) return;
    if (state.aud.playing) audioPause();
    else if (state.seg.on) { stopAudioSegment(); }
    else audioPlay();
  }

  /** TTS 가 시작될 때 원음을 잠깐 멈춘다 (자리는 기억) */
  function pauseAudioForTts() {
    if (state.seg.on) stopAudioSegment(false);
    var a = state.audEl;
    if (state.aud.playing || (a && !a.paused)) {
      try { if (a && !a.paused) a.pause(); } catch (e) { /* */ }
      state.aud.playing = false;
      state.aud.loading = false;
      if (a && (a.currentTime || 0) > 0.2) markAudioPaused(true);
      saveAudioPos(true);
      setReadButton();
    }
  }

  /** TTS 만 멈춘다 (원음 재생은 건드리지 않음) — 원음 시작 시 사용 */
  function ttsStopAll() {
    state.speakToken += 1;
    state.speakingKind = '';
    state.readPaused = false;
    state.readResumeIndex = 0;
    state.activeSentenceEl = null;
    stopTts();
    clearSpeakingMarks();
  }

  function onAudioEnded() {
    if (state.seg.on) return;
    if (!state.book || !state.aud.available) return;
    if (state.aud.chapterIdx !== state.chapterIndex) return;
    // 장 끝 → 다음 장 자동 연속 재생
    if (state.chapterIndex < state.book.chapters.length - 1) {
      state.chapterIndex += 1;
      state.pageIndex = 0;
      state.pages = [];
      state.dimKey = '';
      applyTsForChapter(state.chapterIndex);
      paginateCurrent(true);
      renderPage('next', { keepReading: true });
      setAudioChapter(state.chapterIndex, {});
      audioPlay();
      toast('🎧 ' + (state.book.chapters[state.chapterIndex].number ? state.book.chapters[state.chapterIndex].number + '장 · ' : '') + '다음 이야기를 이어서 들려줄게요');
    } else {
      state.aud.playing = false;
      markAudioPaused(false);
      state.aud.loading = false;
      setReadButton();
      updateAudioTimeUI();
      saveAudioPos(true);
      toast('🎧 책을 끝까지 다 들었어요!');
    }
  }

  /** 특정 문장 타임스탬프 자리부터 원음을 연속 재생 (해석 시트 '▶ 여기부터 이어 듣기')
     · 그 문장의 s - 0.1초로 시크한 뒤, 평소 원음 재생과 같은 길(문장 하이라이트·쪽 넘김·장 자동 연속)로 이어 간다. */
  function audioPlayFromTs(tsIdx) {
    if (!state.aud.available || state.source !== 'audio' || !state.book) return false;
    var list = state.tsSentences;
    var item = list && list[tsIdx];
    if (!item) return false;
    var a = audioEl();
    if (!state.aud.loadedUrl || state.aud.chapterIdx !== state.chapterIndex) setAudioChapter(state.chapterIndex, {});
    if (state.seg.on) stopAudioSegment(false);
    ttsStopAll();
    var cur = audioChapterMeta(state.aud.chapterIdx);
    if (cur && a.src !== cur.url) { try { a.src = cur.url; a.load(); } catch (e) { /* */ } }
    try { a.playbackRate = state.aud.rate; } catch (e) { /* */ }
    var target = Math.max(0, Number(item.s) - 0.1);
    state.aud.pendingResume = 0;
    state.aud.pendingSeek = target;
    if (a.readyState >= 1 && a.src) {
      try { a.currentTime = target; } catch (e) { /* */ }
      state.aud.pendingSeek = -1;
    }
    markAudioPaused(false);
    state.aud.playing = true;
    state.aud.loading = true;
    state.audioHighlightTs = -1;
    clearAudioHighlight();
    setReadButton();
    paintAudioHighlight(Number(item.s) || 0);
    var p;
    try { p = a.play(); } catch (e) {
      state.aud.playing = false;
      state.aud.loading = false;
      setReadButton();
      toast('원음을 재생하지 못했어요', true);
      return false;
    }
    if (p && p.catch) {
      p.catch(function () {
        if (state.seg.on) return;
        state.aud.playing = false;
        state.aud.loading = false;
        setReadButton();
      });
    }
    saveAudioPos(true);
    return true;
  }

  function setAudioRate(val) {
    var v = Number(val);
    if (AUDIO_RATES.indexOf(v) < 0) return;
    state.aud.rate = v;
    writeLS(LS_AUDIO_RATE, v);
    var a = state.audEl;
    if (a) { try { a.playbackRate = v; a.preservesPitch = true; } catch (e) { /* */ } }
    renderSpeed();
  }

  /* ------------------------------------------------- 원음 문장 타임스탬프 싱크 */
  function normSent(s) {
    return String(s || '').toLowerCase().replace(/[’‘]/g, "'").replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim();
  }

  function tsKeyOf(list, i) {
    if (list[i]._k === undefined) list[i]._k = normSent(list[i].t);
    return list[i]._k;
  }

  function matchTsIndex(text, pi, cursor) {
    var list = state.tsSentences;
    if (!list || !list.length) return -1;
    var key = normSent(text);
    if (!key) return -1;
    var i, k;
    for (i = cursor; i < list.length; i += 1) {
      if (list[i].p !== pi) continue;
      k = tsKeyOf(list, i);
      if (k === key) return i;
    }
    // 쪽에서 잘린 조각이거나 문장 나누기가 조금 다를 때 — 앞뒤가 맞는 항목으로
    // (반대 방향은 너무 짧은 문장(("Hi!" 같은))이 아무 낱말 안에나 걸리지 않게 8자 이상만)
    for (i = cursor; i < list.length; i += 1) {
      k = tsKeyOf(list, i);
      if (!k) continue;
      if (k.indexOf(key) >= 0 || (k.length >= 8 && key.indexOf(k) >= 0)) return i;
    }
    // 쪽을 넘어간 긴 문장(시의 긴 연·긴 산문)의 뒷조각 — 앞 조각이 이미 커서를 넘겼어도
    // 같은 문단(pi)의 타임스탬프 문장 중 이 조각을 품고 있는 항목이 있으면 그 문장으로 맞춘다 (v34)
    if (key.length >= 8) {
      for (i = 0; i < list.length; i += 1) {
        if (list[i].p !== pi) continue;
        k = tsKeyOf(list, i);
        if (k && k.indexOf(key) >= 0) return i;
      }
    }
    return -1;
  }

  function clearAudioHighlight() {
    $$('.cb-sent.is-audio').forEach(function (el) { el.classList.remove('is-audio'); });
  }

  function findPageSentElForTs(idx) {
    var els = $$('#cbPageText .cb-sent');
    for (var i = 0; i < els.length; i += 1) {
      var sid = els[i].getAttribute('data-sent');
      var data = sid ? state.pageSentences[sid] : null;
      if (data && data.ts === idx) return els[i];
    }
    return null;
  }

  /** 현재 장의 모든 쪽을 훑어 타임스탬프 문장 index → 쪽 번호 지도 만들기 */
  function buildTsPageMap() {
    state.tsPageMap = null;
    var list = state.tsSentences;
    var pages = state.pages || [];
    if (!list || !list.length || !pages.length) return;
    var zr = root.ZhReader;
    var map = {};
    var cursor = 0;
    for (var pg = 0; pg < pages.length; pg += 1) {
      var blocks = pages[pg];
      for (var b = 0; b < blocks.length; b += 1) {
        var blk = blocks[b];
        if (blk.fig) continue;
        var vlist = verseSentences(blk.text);
        var sents = vlist ? vlist.map(function (v) { return v.text; })
          : ((zr && typeof zr.splitSentences === 'function') ? zr.splitSentences(blk.text, 'en') : [blk.text]);
        if (!sents || !sents.length) sents = [blk.text];
        for (var si = 0; si < sents.length; si += 1) {
          var idx = matchTsIndex(sents[si], blk.pi, cursor);
          // 한 문장이 여러 쪽에 걸쳐 나뉜 경우 — 문장이 처음 나오는 쪽을 그 문장의 쪽으로 둔다
          if (idx >= 0) { if (map[idx] === undefined) map[idx] = pg; cursor = Math.max(cursor, idx + 1); }
        }
      }
    }
    state.tsPageMap = map;
  }

  function paintAudioHighlight(t) {
    var list = state.tsSentences;
    if (!list || !list.length) return;
    var idx = -1;
    var i;
    for (i = 0; i < list.length; i += 1) {
      if (t >= list[i].s - 0.06 && t < list[i].e) { idx = i; break; }
      if (list[i].s - 0.06 > t) break;
    }
    if (idx < 0) {
      var prev = state.audioHighlightTs;
      if (prev >= 0 && list[prev] && t >= list[prev].s && t < list[prev].e + 0.75) idx = prev;
      else return;
    }
    if (idx === state.audioHighlightTs) {
      var onNow = findPageSentElForTs(idx);
      if (onNow) { if (!onNow.classList.contains('is-audio')) { clearAudioHighlight(); onNow.classList.add('is-audio'); } return; }
    }
    var target = findPageSentElForTs(idx);
    if (!target) {
      if (!state.tsPageMap) buildTsPageMap();
      var map = state.tsPageMap || {};
      var pg = map[idx];
      if (pg === undefined) return;
      if (pg !== state.pageIndex && pg >= 0 && pg < state.pages.length) {
        var dir = pg > state.pageIndex ? 'next' : 'prev';
        state.pageIndex = pg;
        renderPage(dir, { keepReading: true });
        target = findPageSentElForTs(idx);
      }
    }
    if (!target) return;
    clearAudioHighlight();
    state.audioHighlightTs = idx;
    target.classList.add('is-audio');
    scrollSentenceIntoView(target);
  }

  /* -------------------------------------------- 문장 하나만 원음 구간 재생 (0.12s 여유) */
  function sentenceAudioIdx(data) {
    if (!data || state.source !== 'audio' || !state.aud.available) return -1;
    var list = state.tsSentences;
    if (!list || !list.length) return -1;
    var ts = data.ts;
    if (ts === undefined || ts === null || ts < 0 || ts >= list.length) return -1;
    return ts;
  }

  function clearSegWatch() {
    if (state.seg.iv) { root.clearInterval(state.seg.iv); state.seg.iv = 0; }
    if (state.seg.raf && root.cancelAnimationFrame) { try { root.cancelAnimationFrame(state.seg.raf); } catch (e) { /* */ } state.seg.raf = 0; }
  }

  function paintSentenceSpeakButtons() {
    var on = state.seg.on;
    var selBtn = $('#cbSelSpeak');
    if (selBtn) {
      var selData = state.sel ? state.pageSentences[state.sel.sid] : null;
      var mine = on && selData && selData.ts === state.seg.idx;
      setBtnIcon(selBtn, mine ? 'pause' : 'speaker', mine ? '문장 멈추기' : '문장 듣기');
    }
    var sheetBtn = $('#cbSheetSpeak');
    if (sheetBtn) {
      var mineS = on && state.sheetOpen && state.sheetTs === state.seg.idx;
      setBtnIcon(sheetBtn, mineS ? 'pause' : 'speaker', mineS ? '문장 멈추기' : '문장 듣기');
    }
  }

  function stopAudioSegment(resume) {
    if (!state.seg.on) { clearSegWatch(); return; }
    var a = state.audEl;
    var was = state.seg.wasPlaying;
    state.seg.token += 1;
    state.seg.on = false;
    var idx = state.seg.idx;
    state.seg.idx = -1;
    clearSegWatch();
    if (a) { try { a.pause(); } catch (e) { /* */ } }
    state.aud.playing = false;
    markAudioPaused(Boolean(a && (a.currentTime || 0) > 0.2));
    paintSentenceSpeakButtons();
    setReadButton();
    updateAudioTimeUI();
    saveAudioPos(true);
    if (idx >= 0) clearAudioHighlight();
    // 원래 챕터를 듣고 있었다면 그 자리에서 이어서
    if (resume && was && state.source === 'audio' && state.open) audioPlay();
  }

  function finishSegment(ok) {
    var was = state.seg.wasPlaying;
    state.seg.token += 1;
    state.seg.on = false;
    state.seg.idx = -1;
    clearSegWatch();
    var a = state.audEl;
    if (a) { try { a.pause(); } catch (e) { /* */ } }
    state.aud.playing = false;
    markAudioPaused(Boolean(a && (a.currentTime || 0) > 0.2));
    paintSentenceSpeakButtons();
    setReadButton();
    updateAudioTimeUI();
    saveAudioPos(true);
    clearAudioHighlight();
    dropWordSelection();
    if (ok && was && state.source === 'audio' && state.open) audioPlay();
  }

  function playAudioSegment(tsIdx) {
    var list = state.tsSentences;
    var ts = list && list[tsIdx];
    if (!ts || !state.aud.available) return false;
    ttsStopAll();
    clearSpeakingMarks();
    if (!state.aud.loadedUrl || state.aud.chapterIdx !== state.chapterIndex || state.audEl && state.audEl.src !== (audioChapterMeta(state.chapterIndex) || {}).url) {
      setAudioChapter(state.chapterIndex, {});
    }
    var a = audioEl();
    var seg = state.seg;
    if (seg.on) stopAudioSegment(false);
    var wasPlaying = state.aud.playing;
    var tok = ++seg.token;
    var dur = (isFinite(a.duration) && a.duration > 0) ? a.duration : (state.aud.duration || 0);
    seg.on = true;
    seg.idx = tsIdx;
    seg.wasPlaying = wasPlaying;
    seg.start = Math.max(0, ts.s - SEG_PAD);
    seg.end = Math.min(dur || (ts.e + SEG_PAD), ts.e + SEG_PAD);
    state.aud.playing = false;
    paintSentenceSpeakButtons();
    setReadButton();
    try { a.pause(); } catch (e) { /* */ }
    try { a.playbackRate = state.aud.rate; } catch (e) { /* */ }

    function startWatch() {
      if (tok !== seg.token || !seg.on) return;
      paintSentenceSpeakButtons();
      var chk = function () {
        if (tok !== seg.token || !seg.on) return;
        var ct = Number(a.currentTime) || 0;
        if (ct >= seg.end - 0.03) { finishSegment(true); return; }
        var el = findPageSentElForTs(seg.idx);
        if (el) {
          if (!el.classList.contains('is-audio')) {
            clearAudioHighlight();
            el.classList.add('is-audio');
            scrollSentenceIntoView(el);
          }
        } else {
          // 다른 쪽에 있으면 그 쪽으로 넘겨서 비춰 준다
          if (!state.tsPageMap) buildTsPageMap();
          var pg = state.tsPageMap ? state.tsPageMap[seg.idx] : undefined;
          if (pg !== undefined && pg !== state.pageIndex) {
            var dir = pg > state.pageIndex ? 'next' : 'prev';
            state.pageIndex = pg;
            renderPage(dir, { keepReading: true });
            el = findPageSentElForTs(seg.idx);
            if (el) { el.classList.add('is-audio'); scrollSentenceIntoView(el); }
          }
        }
      };
      seg.iv = root.setInterval(chk, 50);
      var loop = function () {
        if (tok !== seg.token || !seg.on) return;
        chk();
        if (root.requestAnimationFrame) seg.raf = root.requestAnimationFrame(loop);
      };
      if (root.requestAnimationFrame) seg.raf = root.requestAnimationFrame(loop);
    }

    function playNow() {
      if (tok !== seg.token || !seg.on) return;
      try { a.playbackRate = state.aud.rate; } catch (e) { /* */ }
      var p;
      try { p = a.play(); } catch (e) { finishSegment(false); return; }
      if (p && p.catch) p.catch(function () { if (tok === seg.token && seg.on) finishSegment(false); });
      startWatch();
    }

    function seekAndPlay() {
      if (tok !== seg.token || !seg.on) return;
      var target = seg.start;
      if (Math.abs((a.currentTime || 0) - target) <= 0.05) { playNow(); return; }
      var done = false;
      var deadline = Date.now() + 1500;
      var onSeeked = function () {
        if (done) return;
        done = true;
        a.removeEventListener('seeked', onSeeked);
        if (tok !== seg.token || !seg.on) return;
        playNow();
      };
      a.addEventListener('seeked', onSeeked);
      try { a.currentTime = target; } catch (e) { /* */ }
      (function poll() {
        if (done || tok !== seg.token || !seg.on) return;
        if (Date.now() > deadline) {
          done = true;
          a.removeEventListener('seeked', onSeeked);
          playNow();
          return;
        }
        root.setTimeout(poll, 40);
      })();
    }

    if (a.readyState >= 1 && a.src) seekAndPlay();
    else {
      var onMeta = function () {
        a.removeEventListener('loadedmetadata', onMeta);
        a.removeEventListener('canplay', onMeta);
        if (tok !== seg.token || !seg.on) return;
        if (isFinite(a.duration) && a.duration > 0 && !state.aud.duration) state.aud.duration = a.duration;
        seekAndPlay();
      };
      a.addEventListener('loadedmetadata', onMeta);
      a.addEventListener('canplay', onMeta);
    }
    updateAudioTimeUI();
    return true;
  }

  /** 원음 배속을 도는 순서 — 탭할 때마다 1× → 1.2× → 0.7× → 0.85× → 1× */
  var AUDIO_RATE_CYCLE = [1, 1.2, 0.7, 0.85];
  function nextAudioRate(cur) {
    var i = AUDIO_RATE_CYCLE.indexOf(Number(cur));
    return AUDIO_RATE_CYCLE[(i + 1) % AUDIO_RATE_CYCLE.length];
  }
  function cycleAudioRate() {
    setAudioRate(nextAudioRate(state.aud.rate));
    var btn = $('#cbSpeed [data-cb-speed-toggle]');
    if (btn) {
      var label = state.aud.rate + '×';
      btn.textContent = label;
      btn.setAttribute('aria-label', '원음 속도 ' + label + ' — 탭해서 다음 속도로');
      btn.setAttribute('title', state.aud.rate === 1 ? '보통 (1배속) — 탭해서 바꾸기' : state.aud.rate + '배속 — 탭해서 바꾸기');
    }
  }

  function renderSpeed() {
    var box = $('#cbSpeed');
    if (!box) return;
    // 원음·TTS 모두 속도 토글 버튼 1개 — 탭할 때마다 다음 속도로 돈다
    var isAudio = sliderIsAudio();
    var cur = isAudio ? state.aud.rate : state.speed;
    var name = isAudio ? '원음' : '읽기';
    box.removeAttribute('role');
    box.setAttribute('aria-label', name + ' 속도');
    box.innerHTML = '<button type="button" class="cb-speed-chip cb-speed-toggle is-on" data-cb-speed-toggle="1" aria-label="' + name + ' 속도 ' + cur + '× — 탭해서 바꾸기" title="' + name + ' 속도 ' + cur + '× — 탭해서 바꾸기">' + cur + '×</button>';
  }
  function cycleTtsSpeed() {
    var cur = Number(state.speed) || 1;
    var i = TTS_RATE_CYCLE.indexOf(cur);
    var next = TTS_RATE_CYCLE[(i < 0 ? 0 : i + 1) % TTS_RATE_CYCLE.length];
    setSpeed(next);
  }

  function renderSourceUI() {
    renderSpeed();
    setReadButton();
    syncDockMode();
  }

  /* --------------------------------------------------------- 라이브러리 선반 */
  function currentFilters() {
    var st = root.__eunseo && root.__eunseo.state;
    return {
      lang: (st && st.langFilter) || 'all',
      type: (st && st.typeFilter) || 'all',
      q: (st && st.q) || '',
      stage: (st && st.stageFilter) || 'all',
      levelOnly: Boolean(st && st.levelOnly)
    };
  }

  function shelfCard(book) {
    var cover = assetUrl(book.cover || ('data/chapterbooks/covers/' + book.slug + '.jpg'));
    var count = book.meta && book.meta.chapters ? book.meta.chapters + '장' : '';
    return (
      '<article class="cb-shelf-card" style="--cb-accent:' + esc(book.accent || '#a67c3d') + ';--cb-soft:' + esc(book.accentSoft || '#f7ecd6') + '">' +
        '<button type="button" class="cb-card-btn" data-cb-open="' + esc(book.slug) + '" aria-label="' + esc(book.title) + ' 책 펼치기">' +
          '<span class="cb-cover-wrap">' +
            '<img class="cb-cover" src="' + esc(cover) + '" alt="" loading="lazy" decoding="async" />' +
            '<span class="cb-cover-spine" aria-hidden="true"></span>' +
            '<span class="cb-cover-go" aria-hidden="true">📖 펼치기</span>' +
          '</span>' +
          '<span class="cb-card-copy">' +
            '<span class="cb-card-series">' + esc(book.series || '세계 명작') + '</span>' +
            '<strong class="cb-card-title">' + esc(book.short || book.title) + '</strong>' +
            '<span class="cb-card-author">' + esc(book.author || '') + '</span>' +
            '<span class="cb-card-line">' + esc(book.tag || '') + (book.tag && count ? ' · ' : '') + esc(count) + '</span>' +
          '</span>' +
        '</button>' +
      '</article>'
    );
  }

  function renderShelf(filters) {
    var shelf = $('#cbShelf');
    if (!shelf) return;
    if (!state.index || !Array.isArray(state.index.books) || !state.index.books.length) {
      shelf.hidden = true;
      return;
    }
    var f = filters || currentFilters();
    var show = (f.lang === 'all' || f.lang === 'en') &&
      (f.type === 'all' || f.type === 'book') &&
      (!f.stage || f.stage === 'all' || String(f.stage).indexOf('en#') === 0);
    if (!show) { shelf.hidden = true; return; }
    var q = String(f.q || '').trim().toLowerCase();
    var books = state.index.books.filter(function (b) {
      if (!q) return true;
      var hay = [b.title, b.short, b.titleEn, b.author, b.tag, b.blurb, b.series].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
    if (!books.length) { shelf.hidden = true; return; }
    shelf.hidden = false;
    var countEl = $('#cbShelfCount');
    if (countEl) countEl.textContent = books.length + '권';
    var row = $('#cbShelfRow');
    if (row) row.innerHTML = books.map(shelfCard).join('');
  }

  /* -------------------------------------------------------- 책 읽기 — 열기/닫기 */
  function setLoading(message, isError, onRetry) {
    var box = $('#cbPageText');
    if (!box) return;
    box.innerHTML = '<div class="cb-state' + (isError ? ' is-error' : '') + '">' +
      '<span class="cb-state-emoji" aria-hidden="true">' + (isError ? '🌧️' : '📖') + '</span>' +
      '<p>' + esc(message) + '</p>' +
      (isError && onRetry ? '<button type="button" class="cb-action is-primary" id="cbRetry">다시 펼쳐 보기</button>' : '') +
      '</div>';
    var retry = $('#cbRetry');
    if (retry && onRetry) retry.addEventListener('click', onRetry);
  }

  function updateNavDisabled() {
    var book = state.book;
    if (!book) return;
    var atStart = state.chapterIndex <= 0 && state.pageIndex <= 0;
    var atEnd = false;
    if (state.chapterIndex >= book.chapters.length - 1) {
      var pages = paginateCurrent(false);
      atEnd = state.pageIndex >= pages.length - 1;
    }
    ['#cbPrev', '#cbPrevBtn'].forEach(function (sel) {
      var btn = $(sel); if (btn) btn.disabled = atStart;
    });
    ['#cbNext', '#cbNextBtn'].forEach(function (sel) {
      var btn = $(sel); if (btn) btn.disabled = atEnd;
    });
  }

  function openBook(slug) {
    if (!slug) return;
    var meta = null;
    if (state.index && Array.isArray(state.index.books)) {
      for (var i = 0; i < state.index.books.length; i += 1) {
        if (state.index.books[i].slug === slug) { meta = state.index.books[i]; break; }
      }
    }
    state.slug = slug;
    state.book = null;
    state.bookPromise = null;
    state.pages = [];
    state.dimKey = '';
    state.chapterIndex = 0;
    state.pageIndex = 0;
    state.open = true;
    stopSpeaking();
    clearSelection();
    closeSentenceSheet();
    closeToc();
    // 이전 책의 원음·타임스탬프 상태 초기화
    if (state.seg.on) stopAudioSegment(false);
    clearSegWatch();
    state.seg.token += 1;
    state.seg.on = false;
    state.seg.idx = -1;
    if (state.audEl) { try { state.audEl.pause(); } catch (e) { /* */ } }
    state.aud.playing = false;
    state.aud.loading = false;
    state.aud.hasPaused = false;
    state.aud.chapterIdx = -1;
    state.aud.loadedUrl = '';
    state.aud.available = false;
    state.aud.book = null;
    state.aud.pendingResume = 0;
    state.source = 'tts';
    state.tsData = null;
    state.tsSlug = '';
    state.tsPromise = null;
    state.tsSentences = null;
    state.tsPageMap = null;
    state.audioHighlightTs = -1;
    state.audioResume = 0;
    state.aud.pendingSeek = -1;
    state.aud.pausedChapter = -1;
    state.aud.pausedPage = -1;
    state.aud.resumePage = -1;
    var audioNone0 = $('#cbAudioNone'); if (audioNone0) audioNone0.hidden = true;
    setReadButton();
    var overlay = $('#chapterReader');
    if (overlay) overlay.hidden = false;
    document.body.classList.add('cb-open');
    $('#cbTitle').textContent = meta ? (meta.short || meta.title) : '책을 펴는 중…';
    $('#cbSeries').textContent = meta ? (meta.series || '어린이 명작') : '어린이 명작';
    $('#cbPageBook').textContent = meta ? (meta.short || meta.title) : '';
    if (overlay && meta) {
      overlay.style.setProperty('--cb-accent', meta.accent || '#a67c3d');
      overlay.style.setProperty('--cb-soft', meta.accentSoft || '#f7ecd6');
    }
    $('#cbChapterNo').textContent = '';
    $('#cbChapterTitle').textContent = '';
    $('#cbPageNum').textContent = '';
    $('#cbCounter').textContent = '';
    setLoading('책을 펴는 중이에요…', false, null);

    function retry() { openBook(slug); }
    loadBook(slug).then(function (book) {
      if (state.slug !== slug || !state.open) return null;
      state.book = book;
      state.speed = speedOf(slug);
      // 🎧 원음 색인 + 문장 타임스탬프 매니페스트 준비 (원음이 없거나 실패해도 TTS 로 계속)
      return loadAudioIndex().catch(function () { return null; }).then(function (aidx) {
        if (state.slug !== slug || !state.open) return false;
        if (aidx) state.audioIndex = aidx;
        var ab = audioIndexFor(slug);
        state.aud.available = Boolean(ab);
        state.aud.book = ab;
        state.aud.rate = audioRateOf();
        // 원음이 있는 책은 늘 원음이 기본 — TTS 는 원음을 못 불러올 때만 조용히 대신한다
        state.source = ab ? 'audio' : 'tts';
        var prog = progressOf(slug);
        state.chapterIndex = clamp(Number(prog.chapter) || 0, 0, book.chapters.length - 1);
        state.audioResume = 0;
        // 마지막으로 듣던 장·시간이 있으면 그 자리에서 이어 듣기
        var saved = audioPosOf(slug);
        if (ab && state.source === 'audio' && saved && typeof saved.chapter === 'number' && saved.chapter >= 0 && saved.chapter < book.chapters.length) {
          state.chapterIndex = saved.chapter;
          state.audioResume = Number(saved.time) || 0;
          state.aud.resumePage = (typeof saved.page === 'number') ? saved.page : -1;
        }
        return loadTsFor(slug, state.chapterIndex).then(function () { return true; });
      }).then(function (ready) {
        if (ready === false || state.slug !== slug || !state.open) return;
        var prog = progressOf(slug);
        state.pageIndex = 0;
        state.pages = [];
        state.dimKey = '';
        $('#cbTitle').textContent = book.short || book.title;
        $('#cbSeries').textContent = book.series || '어린이 명작';
        $('#cbPageBook').textContent = book.short || book.title;
        if (overlay) {
          overlay.style.setProperty('--cb-accent', book.accent || '#a67c3d');
          overlay.style.setProperty('--cb-soft', book.accentSoft || '#f7ecd6');
        }
        renderTocList();
        if (state.aud.available) {
          setAudioChapter(state.chapterIndex, { resume: state.audioResume });
          if (state.aud.hasPaused && state.aud.resumePage >= 0) {
            state.aud.pausedChapter = state.chapterIndex;
            state.aud.pausedPage = state.aud.resumePage;
          }
        }
        renderSourceUI();
        var start = function () {
          if (state.slug !== slug || !state.open) return;
          var ptBox = $('#cbPageText');
          if (!ptBox || ptBox.clientWidth < 20 || ptBox.clientHeight < 20) {
            root.setTimeout(start, 80);
            return;
          }
          paginateCurrent(true);
          if (prog.chapter === state.chapterIndex) {
            if (prog.para !== undefined && prog.para !== null) {
              var found = findPageForPara(Number(prog.para) || 0);
              state.pageIndex = found >= 0 ? found : clamp(Number(prog.page) || 0, 0, state.pages.length - 1);
            } else {
              state.pageIndex = clamp(Number(prog.page) || 0, 0, state.pages.length - 1);
            }
          } else if (state.aud.available && state.source === 'audio' && state.audioResume >= 0 && state.tsSentences) {
            // 이어 듣기 위치의 문장이 있는 쪽으로
            var tsIdx = -1;
            for (var ti = 0; ti < state.tsSentences.length; ti += 1) {
              if (state.audioResume >= state.tsSentences[ti].s && state.audioResume < state.tsSentences[ti].e) { tsIdx = ti; break; }
            }
            if (tsIdx >= 0) {
              buildTsPageMap();
              var pg0 = state.tsPageMap ? state.tsPageMap[tsIdx] : undefined;
              if (pg0 !== undefined) state.pageIndex = pg0;
            }
          }
          renderPage('');
          // 원음이 일시중지된 채 열렸으면(이어 듣기 위치) 그 문장을 비춰 둔다
          if (state.tsSentences && state.source === 'audio' && state.aud.available && !state.aud.playing && !state.seg.on) {
            var aNow = state.audEl;
            var tNow = (aNow && aNow.readyState >= 1) ? (Number(aNow.currentTime) || 0) : (state.audioResume || 0);
            if (tNow > 0) paintAudioHighlight(tNow);
          }
          var close = $('#cbClose');
          if (close && close.focus) { try { close.focus({ preventScroll: true }); } catch (e) { close.focus(); } }
        };
        if (root.requestAnimationFrame) root.requestAnimationFrame(start); else root.setTimeout(start, 16);
      });
    }).catch(function () {
      if (state.slug !== slug || !state.open) return;
      setLoading('책을 불러오지 못했어요. 인터넷을 확인하고 한 번 더 펼쳐 주세요.', true, retry);
    });
  }

  function closeBook() {
    stopSpeaking();
    if (state.seg.on) stopAudioSegment(false);
    if (state.aud.playing || (state.audEl && !state.audEl.paused)) audioPause('quiet');
    saveAudioPos(true);
    clearSegWatch();
    state.aud.playing = false;
    state.aud.loading = false;
    markAudioPaused(false);
    state.aud.loadedUrl = '';
    state.aud.available = false;
    state.aud.book = null;
    state.tsSentences = null;
    state.tsPageMap = null;
    state.audioHighlightTs = -1;
    clearSelection();
    closeSentenceSheet();
    closeToc();
    state.open = false;
    state.book = null;
    state.slug = '';
    var overlay = $('#chapterReader');
    if (overlay) overlay.hidden = true;
    var none = $('#cbAudioNone'); if (none) none.hidden = true;
    document.body.classList.remove('cb-open');
    renderShelf();
  }

  /* ------------------------------------------------------- 쪽 나누기 (조판) */
  /* 시(詩) 본문 (v34) — 《어린이 시집》은 연 안의 줄바꿈이 문단 텍스트의 '\n' 으로 들어 있다.
     문장 나누기·단어 토큰·문장 싱크 타임스탬프 맞추기는 기존과 똑같이 줄바꿈을 공백으로 본
     평문(flat) 기준으로 하고, 화면에 그릴 때만 원래 줄바꿈 자리에 <br> 을 넣는다. */
  function isVerseTitle(chapter, pi) {
    return !!(chapter && chapter.titles && chapter.titles.indexOf(pi) >= 0);
  }

  /* 문단 안에 '\n' 이 있으면 [{ text: 평문 문장, raw: '\n' 포함 원문 조각 }] 을 돌려준다.
     '\n' 이 없으면 null — 호출부는 기존 경로를 그대로 쓴다. */
  function verseSentences(text) {
    var orig = String(text || '');
    if (orig.indexOf('\n') < 0) return null;
    var flat = orig.replace(/\n/g, ' ');   // orig 와 같은 길이 — 문자 위치가 1:1 로 같다
    var zr = root.ZhReader;
    var sents = (zr && typeof zr.splitSentences === 'function') ? zr.splitSentences(flat, 'en') : [];
    if (!sents || !sents.length) return null;
    var out = [];
    var pos = 0;
    for (var i = 0; i < sents.length; i += 1) {
      var s = sents[i];
      var at = flat.indexOf(s, pos);
      if (at < 0) { at = pos; }
      var end = at + s.length;
      var rawEnd = end;
      // 문장 바로 뒤의 줄바꿈은 이 문장에 붙여 <br> 로 남긴다 (문장 사이 개행이 공백으로 사라지지 않게)
      while (rawEnd < orig.length && orig.charAt(rawEnd) === '\n') { rawEnd += 1; }
      out.push({ text: s, raw: orig.slice(at, rawEnd) });
      pos = end;
    }
    return out;
  }

  function verseParaClass(cont, isTitle, hasBreaks) {
    return 'cb-para' + (cont ? ' is-cont' : '') + ((isTitle || hasBreaks) ? ' is-verse' : '') + (isTitle ? ' is-verse-title' : '');
  }

  function splitTextPieces(text) {
    var orig = String(text || '');
    var hasNl = orig.indexOf('\n') >= 0;
    var flat = hasNl ? orig.replace(/\n/g, ' ') : orig;
    var zr = root.ZhReader;
    var pieces = [];
    if (zr && typeof zr.splitSentences === 'function') {
      pieces = zr.splitSentences(flat, 'en');
    }
    if (!pieces || pieces.length <= 1) return splitByWords(orig);
    // group into chunks of roughly 200 chars so page turns don't split every sentence
    var out = [];
    var cur = '';
    pieces.forEach(function (s) {
      if (cur && (cur + ' ' + s).length > 210) { out.push(cur); cur = s; }
      else cur = cur ? cur + ' ' + s : s;
    });
    if (cur) out.push(cur);
    if (!hasNl) return out;
    // 시(줄바꿈 포함) — 평문 문장의 위치를 원문에 그대로 대응시켜 조각을 만든다.
    //   한 문장이 한 쪽보다 길면(긴 연·긴 문장) 시 줄 끝에서 잘게 나누고,
    //   짧은 문장들은 210자 안팎으로 묶는다.
    var spans = [];
    var pos0 = 0;
    pieces.forEach(function (s) {
      var at = flat.indexOf(s, pos0);
      if (at < 0) at = pos0;
      spans.push({ flat: s, at: at, end: at + s.length });
      pos0 = at + s.length;
    });
    var res = [];
    var curFlat = '';
    var curStart = -1, curEnd = -1;
    function flushRange() {
      if (curFlat) { res.push(orig.slice(curStart, curEnd)); curFlat = ''; curStart = -1; curEnd = -1; }
    }
    spans.forEach(function (sp) {
      if (sp.flat.length > 210) {
        flushRange();
        var lines = orig.slice(sp.at, sp.end).split('\n');
        var acc = '';
        lines.forEach(function (ln) {
          if (acc && (acc + '\n' + ln).length > 110) { res.push(acc); acc = ln; }
          else acc = acc ? acc + '\n' + ln : ln;
        });
        if (acc) res.push(acc);
        return;
      }
      if (curFlat && (curFlat + ' ' + sp.flat).length > 210) flushRange();
      if (!curFlat) { curStart = sp.at; curFlat = sp.flat; }
      else curFlat = curFlat + ' ' + sp.flat;
      curEnd = sp.end;
    });
    flushRange();
    return res;
  }

  function splitByWords(text) {
    // '\n' 은 한 토큰으로 남겨 앞 낱말에 그대로 붙인다 (시 줄바꿈 보존)
    var raw = String(text || '');
    var verse = raw.indexOf('\n') >= 0;
    var words = raw.match(/\n|[^\s]+/g) || [];
    if (!words.length) return [];
    var out = [];
    var cur = '';
    words.forEach(function (w) {
      if (w === '\n') { cur += '\n'; return; }
      if (cur) {
        var nextLen = (cur + ' ' + w).replace(/\n/g, ' ').length;
        // 시는 되도록 시 줄 끝에서 끊는다 (쪽이 줄 중간에서 갈리지 않게)
        var brk = verse ? ((cur.slice(-1) === '\n' && nextLen > 72) || nextLen > 150) : nextLen > 72;
        if (brk) { out.push(cur.replace(/\n+$/, '')); cur = w; return; }
      }
      if (!cur || cur.slice(-1) === '\n') cur = cur + w;
      else cur = cur + ' ' + w;
    });
    if (cur) out.push(cur);
    if (out.length <= 1 && raw.length > 72) {
      // 아주 긴 낱말 하나뿐이면 글자 수로 나눈다
      out = [];
      for (var i = 0; i < raw.length; i += 60) out.push(raw.slice(i, i + 60));
    }
    return out;
  }

  /* 챕터 제목(.cb-page-head)은 그 장의 첫 쪽(pageIndex 0)에만 보인다.
     조판은 첫 쪽 = 제목이 있는 높이(h0), 2쪽부터 = 제목이 없는 더 넓은 높이(h1)로 나눠 계산한다. */
  function pageBoxDims() {
    var box = $('#cbPageText');
    if (!box) return null;
    var head = $('.cb-page-head');
    var wasCont = head ? head.classList.contains('is-cont') : false;
    if (head) head.classList.remove('is-cont');
    // 쪽 넘김 애니메이션(transform) 중에도 흔들리지 않게 레이아웃 크기(clientWidth/Height)로 잰다
    var w = box.clientWidth;
    var h0 = box.clientHeight;
    if (head) head.classList.add('is-cont');
    var h1 = head ? box.clientHeight : h0;
    if (head) head.classList.toggle('is-cont', wasCont);
    return { w: w, h0: h0, h1: Math.max(h0, h1), key: w + 'x' + h0 + 'x' + h1 };
  }

  function paginateCurrent(force) {
    var book = state.book;
    var box = $('#cbPageText');
    var measure = $('#cbMeasure');
    if (!book || !box || !measure) return state.pages || [];
    var chapter = book.chapters[state.chapterIndex];
    if (!chapter) return state.pages || [];

    // 챕터 제목은 이 장의 첫 쪽에만 보인다 — 조판 전에 먼저 넣어 둔다
    $('#cbChapterNo').textContent = 'CHAPTER ' + chapter.number;
    $('#cbChapterTitle').textContent = chapter.title;

    var dims = pageBoxDims();
    if (!dims) return state.pages || [];
    var w = dims.w;
    var h0 = dims.h0;
    var h1 = dims.h1;
    if (w < 20 || h0 < 20) return state.pages || [];
    var dimKey = dims.key;
    state.figCtx = { cw: w, maxH: Math.max(120, Math.round(h1 * 0.46)) };
    if (!force && state.pages && state.pages.length && state.dimKey === dimKey) return state.pages;

    measure.style.width = w + 'px';
    measure.style.height = h0 + 'px';
    measure.innerHTML = '';
    var pages = [];
    var current = [];
    var limit = h0;

    function fits() { return measure.scrollHeight <= limit + 1; }
    function resetMeasure() { measure.innerHTML = ''; }
    function appendMeasure(text, cont, isTitle) {
      var p = document.createElement('p');
      p.className = verseParaClass(cont, isTitle, String(text || '').indexOf('\n') >= 0);
      // 본문과 같은 문장·단어 마크업으로 재서 줄바꿈 높이가 렌더와 정확히 같게 한다
      p.innerHTML = measureParagraphHtml(text);
      measure.appendChild(p);
      return p;
    }
    function tryPush(text, pi, cont) {
      var p = appendMeasure(text, cont, isVerseTitle(chapter, pi));
      if (fits()) {
        current.push({ text: text, pi: pi, cont: Boolean(cont) });
        return true;
      }
      measure.removeChild(p);
      return false;
    }
    function pushPage() {
      if (!current.length) return;
      pages.push(current);
      current = [];
      resetMeasure();
      // 2쪽부터는 챕터 제목이 없으니 본문 영역이 더 넓다
      if (limit !== h1) {
        limit = h1;
        measure.style.height = h1 + 'px';
      }
    }
    function addChunk(text, pi, cont) {
      if (!text) return;
      if (tryPush(text, pi, cont)) return;
      if (current.length) {
        pushPage();
        if (tryPush(text, pi, cont)) return;
      }
      var pieces = splitTextPieces(text);
      if (pieces.length <= 1) {
        if (text.length > 1) {
          var left = text.slice(0, Math.ceil(text.length / 2));
          var right = text.slice(Math.ceil(text.length / 2));
          // 글자로 반씩 나눠 한 쪽에 들어갈 때까지 다시 시도
          addChunk(left, pi, cont);
          addChunk(right, pi, true);
        }
        return;
      }
      pieces.forEach(function (piece, idx) {
        addChunk(piece, pi, cont || idx > 0);
      });
    }

    // 삽화(그림 블록) — 문단 사이에 끼워 넣고 쪽 높이를 재며 자리를 잡는다
    function tryPushFigure(fig) {
      var el = document.createElement('figure');
      el.className = 'cb-figure is-' + (fig.style === 'pen' ? 'pen' : 'color');
      el.innerHTML = figureInner(fig);
      measure.appendChild(el);
      if (fits()) {
        current.push({ fig: fig, pi: fig.beforePara || 0 });
        return true;
      }
      measure.removeChild(el);
      return false;
    }
    function addFigure(fig) {
      if (!fig || !fig.file) return;
      if (tryPushFigure(fig)) return;
      if (current.length) {
        pushPage();
        if (tryPushFigure(fig)) return;
      }
      current.push({ fig: fig, pi: fig.beforePara || 0 });
      pushPage();
    }

    var figs = (chapter.illustrations || []).slice().sort(function (a, b) {
      return (Number(a.beforePara) || 0) - (Number(b.beforePara) || 0);
    });
    var figIdx = 0;
    var paras = chapter.paragraphs;
    function probeFits(from, to, nextPi) {
      var els = [];
      for (var q = from; q <= to; q += 1) els.push(appendMeasure(paras[q], false, isVerseTitle(chapter, q)));
      if (nextPi >= 0 && nextPi < paras.length) els.push(appendMeasure(paras[nextPi], false, isVerseTitle(chapter, nextPi)));
      var okf = fits();
      els.forEach(function (el) { measure.removeChild(el); });
      return okf;
    }
    for (var pi = 0; pi < paras.length; pi += 1) {
      while (figIdx < figs.length && (Number(figs[figIdx].beforePara) || 0) <= pi) {
        addFigure(figs[figIdx]);
        figIdx += 1;
      }
      var para = paras[pi];
      // 시 제목은 뒤따르는 연과 같은 쪽에 — 제목만 쪽 끝에 외톨이로 남지 않게 (v34)
      if (isVerseTitle(chapter, pi)) {
        var tj = pi;
        while (tj + 1 < paras.length && isVerseTitle(chapter, tj + 1)) tj += 1;
        var nx = tj + 1 < paras.length ? tj + 1 : -1;
        var together = probeFits(pi, tj, nx);
        if (!together && current.length) pushPage();
        // 쪽을 새로 시작했으면 빈 쪽 기준으로 다시 잰다 (제목 + 다음 연이 한 쪽에 들어가면 그대로)
        var together2 = together || probeFits(pi, tj, nx);
        for (var ti = pi; ti <= tj; ti += 1) addChunk(paras[ti], ti, false);
        if (!together2 && nx >= 0 && current.length) {
          // 아주 긴 연 — 조각으로 나눠 제목과 첫 줄들이 같은 쪽에 이어 붙게 한다
          var pcs = splitTextPieces(paras[nx]);
          if (pcs.length > 1) {
            pcs.forEach(function (piece, idx) { addChunk(piece, nx, idx > 0); });
            pi = nx;
          }
        } else if (tj > pi) {
          pi = tj;
        }
        continue;
      }
      addChunk(para, pi, false);
    }
    while (figIdx < figs.length) {
      addFigure(figs[figIdx]);
      figIdx += 1;
    }
    pushPage();
    if (!pages.length) pages.push([{ text: '', pi: 0, cont: false }]);
    state.pages = pages;
    state.dimKey = dimKey;
    return pages;
  }

  function findPageForPara(para) {
    var pages = state.pages || [];
    for (var i = 0; i < pages.length; i += 1) {
      for (var j = 0; j < pages[i].length; j += 1) {
        if (!pages[i][j].fig && pages[i][j].pi === para) return i;
      }
    }
    return -1;
  }

  /* ---------------------------------------------------------- 쪽 그리기 */
  function normKey(word) {
    return String(word || '').toLowerCase().replace(/[’‘]/g, "'");
  }

  function sentenceHtml(text) {
    var out = '';
    // A word and the punctuation right after it stay in one button, so a period never wraps
    // onto the next line by itself when a line ends at the edge of the page.
    var re = /([A-Za-z]+(?:[’'-][A-Za-z]+)*)([.,!?;:”’")\]]*)|([^A-Za-z]+)/g;
    var m;
    while ((m = re.exec(String(text || ''))) !== null) {
      if (m[1]) {
        var word = m[1];
        var tail = m[2] || '';
        out += '<button type="button" class="cb-word" data-word="' + esc(word) + '" data-key="' + esc(normKey(word)) + '">' + esc(word + tail) + '</button>';
      } else {
        out += esc(m[3] || '').replace(/\n/g, '<br>');
      }
    }
    return out;
  }

  function measureParagraphHtml(text) {
    var zr = root.ZhReader;
    var vlist = verseSentences(text);
    if (vlist) {
      return vlist.map(function (v, i) {
        var raw = i === vlist.length - 1 ? v.raw.replace(/\n+$/, '') : v.raw;
        return '<span class="cb-sent">' + sentenceHtml(raw) + '</span>';
      }).join(' ');
    }
    var sents = (zr && typeof zr.splitSentences === 'function') ? zr.splitSentences(text, 'en') : [];
    if (!sents || !sents.length) sents = [text];
    return sents.map(function (s) { return '<span class="cb-sent">' + sentenceHtml(s) + '</span>'; }).join(' ');
  }

  function figureSize(fig) {
    var w = Number(fig.w) || 0;
    var h = Number(fig.h) || 0;
    if (!(w > 0 && h > 0)) return null;
    var ctx = state.figCtx || { cw: 320, maxH: 300 };
    var pen = fig.style === 'pen';
    var maxW = Math.min(w, pen ? 330 : 400, ctx.cw * (pen ? 0.86 : 0.94));
    var maxH = Math.min(h, ctx.maxH);
    var s = Math.min(maxW / w, maxH / h, 1);
    return { w: Math.max(1, Math.round(w * s)), h: Math.max(1, Math.round(h * s)) };
  }
  /** 삽화 <img> — 표시 크기를 px 로 못박아 그림이 로드되기 전에도 조판 높이가 정확하다 */
  function figureInner(fig) {
    var sz = figureSize(fig);
    var w = Number(fig.w) || 0;
    var h = Number(fig.h) || 0;
    var size = sz
      ? (' width="' + sz.w + '" height="' + sz.h + '" style="width:' + sz.w + 'px;height:' + sz.h + 'px"')
      : ((w > 0 && h > 0) ? (' width="' + w + '" height="' + h + '"') : '');
    return '<img src="' + esc(assetUrl(fig.file)) + '" alt="' + esc(fig.alt || '') + '"' + size + ' decoding="async" />';
  }
  function figureHtml(fig, idx) {
    return '<figure class="cb-figure is-' + (fig.style === 'pen' ? 'pen' : 'color') + '" data-fig="' + idx + '">' + figureInner(fig) + '</figure>';
  }

  function paragraphHtml(block, blockIndex) {
    var zr = root.ZhReader;
    var chapter = state.book ? state.book.chapters[state.chapterIndex] : null;
    var isTitle = isVerseTitle(chapter, block.pi);
    var vlist = verseSentences(block.text);
    var items;
    if (vlist) {
      items = vlist;
    } else {
      var sents = (zr && typeof zr.splitSentences === 'function') ? zr.splitSentences(block.text, 'en') : [];
      if (!sents || !sents.length) sents = [block.text];
      items = sents.map(function (s) { return { text: s, raw: s }; });
    }
    var prefix = 'b' + blockIndex + 's';
    var inner = items.map(function (it, si) {
      var s = it.text;
      var sid = prefix + si;
      var tsIdx = -1;
      if (state.tsSentences) {
        tsIdx = matchTsIndex(s, block.pi, state.tsCursor);
        if (tsIdx >= 0) state.tsCursor = tsIdx + 1;
      }
      state.pageSentences[sid] = { text: s, pi: block.pi, ts: tsIdx };
      var raw = (si === items.length - 1) ? it.raw.replace(/\n+$/, '') : it.raw;
      return '<span class="cb-sent" data-sent="' + sid + '"' + (tsIdx >= 0 ? ' data-ts="' + tsIdx + '"' : '') + '>' + sentenceHtml(raw) + '</span>';
    }).join(' ');
    return '<p class="' + verseParaClass(block.cont, isTitle, !!vlist) + '">' + inner + '</p>';
  }

  function renderPage(dir, opts) {
    var book = state.book;
    if (!book) return;
    var pages = paginateCurrent(false);
    if (!pages.length) return;
    state.pageIndex = clamp(state.pageIndex, 0, pages.length - 1);
    var keepReading = Boolean(opts && opts.keepReading);
    clearSelection();
    if (!keepReading) stopSpeaking();
    var page = pages[state.pageIndex] || [];
    state.pageSentences = {};
    state.tsCursor = 0;
    var pageText = $('#cbPageText');
    if (pageText) {
      pageText.innerHTML = page.map(function (blk, i) {
        return blk.fig ? figureHtml(blk.fig, i) : paragraphHtml(blk, i);
      }).join('');
      pageText.scrollTop = 0;
    }
    if (state.tsSentences) {
      buildTsPageMap();
    }
    var total = pages.length;
    var no = state.pageIndex + 1;
    var chapter = book.chapters[state.chapterIndex];
    // 챕터 제목은 이 장의 첫 쪽에만 보여 주고 2쪽부터는 숨겨 본문에 자리를 내준다
    var head = $('.cb-page-head');
    if (head) head.classList.toggle('is-cont', state.pageIndex !== 0);
    $('#cbPageNum').textContent = no + ' / ' + total;
    $('#cbCounter').textContent = chapter.number + '장 · ' + no + ' / ' + total + '쪽';
    syncDockMode();
    updateNavDisabled();
    saveProgress();
    if (state.tocOpen) renderTocList();

    // 원음 재생 중이면 지금 읽는 문장을 다시 비춰 준다 (쪽을 다시 그렸을 때)
    if (state.tsSentences && state.aud.playing && !state.seg.on && state.audEl) {
      state.audioHighlightTs = -1;
      paintAudioHighlight(Number(state.audEl.currentTime) || 0);
    } else if (state.seg.on) {
      var segEl = findPageSentElForTs(state.seg.idx);
      if (segEl) { segEl.classList.add('is-audio'); scrollSentenceIntoView(segEl); }
    }

    var pageEl = $('#cbPage');
    if (pageEl && dir) {
      pageEl.classList.remove('cb-turn-next', 'cb-turn-prev');
      // reflow to restart the animation
      void pageEl.offsetWidth;
      pageEl.classList.add(dir === 'next' ? 'cb-turn-next' : 'cb-turn-prev');
      root.setTimeout(function () { pageEl.classList.remove('cb-turn-next', 'cb-turn-prev'); }, 360);
    }
  }

  /* 쪽수 진행 바 = 드래그·탭 가능한 슬라이더 (0 ~ total-1) */
  function paintPageSlider(idx, total, showBubble) {
    if (sliderIsAudio()) return;
    var s = $('#cbSeek');
    if (!s) return;
    var max = Math.max(0, total - 1);
    var v = clamp(idx, 0, max);
    s.min = '0';
    s.max = String(max);
    s.step = '1';
    s.value = String(v);
    s.disabled = total <= 1;
    var pct = max > 0 ? (v / max) * 100 : 0;
    s.style.setProperty('--p', pct.toFixed(1) + '%');
    var bubble = $('#cbProgressBubble');
    if (bubble) {
      bubble.textContent = (v + 1) + ' / ' + total + '쪽';
      bubble.style.left = Math.round(9 + Math.max(0, (s.clientWidth || 300) - 18) * (pct / 100)) + 'px';
      if (showBubble) bubble.classList.add('is-on');
    }
  }

  function goPrev() {
    if (!state.book) return;
    if (state.pageIndex > 0) {
      state.pageIndex -= 1;
      renderPage('prev');
      return;
    }
    if (state.chapterIndex > 0) {
      var wasPlaying = state.aud.playing && !state.seg.on;
      state.chapterIndex -= 1;
      state.pages = [];
      state.dimKey = '';
      applyTsForChapter(state.chapterIndex);
      if (state.aud.available && state.source === 'audio') setAudioChapter(state.chapterIndex, {});
      var pages = paginateCurrent(true);
      state.pageIndex = Math.max(0, pages.length - 1);
      renderPage('prev');
      if (wasPlaying) audioPlay();
    }
  }

  function goNext() {
    if (!state.book) return;
    var pages = paginateCurrent(false);
    if (state.pageIndex < pages.length - 1) {
      state.pageIndex += 1;
      renderPage('next');
      return;
    }
    if (state.chapterIndex < state.book.chapters.length - 1) {
      var wasPlaying2 = state.aud.playing && !state.seg.on;
      state.chapterIndex += 1;
      state.pageIndex = 0;
      state.pages = [];
      state.dimKey = '';
      applyTsForChapter(state.chapterIndex);
      if (state.aud.available && state.source === 'audio') setAudioChapter(state.chapterIndex, {});
      paginateCurrent(true);
      renderPage('next');
      if (wasPlaying2) audioPlay();
    }
  }

  function jumpChapter(idx) {
    if (!state.book) return;
    var n = Number(idx) || 0;
    if (n < 0 || n >= state.book.chapters.length) return;
    if (n === state.chapterIndex) return;
    var wasPlayingJ = state.aud.playing && !state.seg.on;
    state.chapterIndex = n;
    state.pageIndex = 0;
    state.pages = [];
    state.dimKey = '';
    applyTsForChapter(state.chapterIndex);
    if (state.aud.available && state.source === 'audio') setAudioChapter(state.chapterIndex, {});
    paginateCurrent(true);
    renderPage('next');
    if (wasPlayingJ) audioPlay();
  }

  /* ---------------------------------------------------------- 목차 */
  function renderTocList() {
    var book = state.book;
    var list = $('#cbTocList');
    if (!book || !list) return;
    var title = $('#cbTocTitle');
    if (title) title.textContent = book.title;
    var src = $('#cbTocSource');
    if (src) {
      var s = book.source || {};
      src.textContent = s.name ? ('본문 출처 · ' + s.name + (s.note ? ' (' + s.note + ')' : '')) : '';
    }
    list.innerHTML = book.chapters.map(function (ch, i) {
      var cur = i === state.chapterIndex;
      return '<button type="button" class="cb-toc-item' + (cur ? ' is-current' : '') + '" data-cb-ch="' + i + '"' + (cur ? ' aria-current="true"' : '') + '>' +
        '<span class="cb-toc-num">' + esc(ch.number) + '</span>' +
        '<span class="cb-toc-name">' + esc(ch.title) + '</span>' +
        (cur ? '<span class="cb-toc-now">지금</span>' : '') +
        '</button>';
    }).join('');
    var curEl = $('.cb-toc-item.is-current', list);
    if (curEl && curEl.scrollIntoView) {
      root.setTimeout(function () { try { curEl.scrollIntoView({ block: 'center' }); } catch (e) { /* */ } }, 30);
    }
  }

  function openToc() {
    if (!state.book) return;
    state.tocOpen = true;
    renderTocList();
    var toc = $('#cbToc');
    if (toc) toc.hidden = false;
    var close = $('#cbTocClose');
    if (close && close.focus) { try { close.focus({ preventScroll: true }); } catch (e) { close.focus(); } }
  }
  function closeToc() {
    state.tocOpen = false;
    var toc = $('#cbToc');
    if (toc) toc.hidden = true;
  }

  /* ---------------------------------------------------- 문장 고르기·낱말 팝업 */
  function clearHighlights() {
    $$('.cb-sent.is-on, .cb-word.is-on, .cb-sent.is-speaking').forEach(function (el) {
      el.classList.remove('is-on', 'is-speaking');
    });
  }

  function clearSelection() {
    clearHighlights();
    state.sel = null;
    state.selFromWord = false;
    state.wordEl = null;
    state.transToken += 1;
    var sel = $('#cbSel'); if (sel) sel.hidden = true;
    var trans = $('#cbTrans'); if (trans) { trans.hidden = true; trans.textContent = ''; }
    var pop = $('#cbWordPop'); if (pop) pop.hidden = true;
    var mean = $('#cbSelMean'); if (mean) mean.textContent = '🇰🇷 뜻 보기';
    var speak = $('#cbSelSpeak'); if (speak) setBtnIcon(speak, 'speaker', '문장 듣기');
  }

  function selectSentence(sentEl, wordEl) {
    if (!sentEl) return;
    var sid = sentEl.getAttribute('data-sent');
    var data = state.pageSentences[sid];
    if (!data) return;
    if (state.speakingKind) stopSpeaking();
    if (state.seg.on) stopAudioSegment(false);
    clearSelection();
    sentEl.classList.add('is-on');
    state.sel = { sid: sid, text: data.text, sentEl: sentEl };
    var sel = $('#cbSel');
    var textEl = $('#cbSelText');
    if (textEl) textEl.textContent = data.text;
    if (wordEl) {
      // 단어를 탭하면 낱말 팝업만 띄운다 — 아래 문장 바는 원음 재생 바를 가려 중복이므로 내보내지 않는다.
      // 문장 하이라이트는 팝업이 열려 있는 동안 맥락으로만 남기고, 팝업을 닫으면 함께 해제한다.
      state.selFromWord = true;
      if (sel) sel.hidden = true;
      wordEl.classList.add('is-on');
      state.wordEl = wordEl;
      openWordPop(wordEl);
    } else {
      if (sel) sel.hidden = false;
      var pop = $('#cbWordPop'); if (pop) pop.hidden = true;
    }
  }

  function placeWordPop(wordEl) {
    var pop = $('#cbWordPop');
    if (!pop || pop.hidden || !wordEl) return;
    var r = wordEl.getBoundingClientRect();
    var vw = root.innerWidth || document.documentElement.clientWidth || 390;
    var vh = root.innerHeight || document.documentElement.clientHeight || 844;
    pop.style.maxWidth = Math.min(320, vw - 24) + 'px';
    var pw = pop.offsetWidth || Math.min(300, vw - 24);
    var ph = pop.offsetHeight || 128;
    var selEl = $('#cbSel');
    var selH = selEl && !selEl.hidden ? selEl.offsetHeight + 18 : 14;
    // 화면 아래 도구·원음 재생 바는 가리지 않도록 그 위까지만 내려간다
    var dock = $('.cb-dock');
    var dockTop = dock && dock.getBoundingClientRect ? dock.getBoundingClientRect().top : vh;
    var bottomLimit = Math.min(vh - selH, Math.max(72 + ph, dockTop - 10));
    var left = clamp(r.left + r.width / 2 - pw / 2, 12, vw - pw - 12);
    var top = r.top - ph - 10;
    if (top < 72) top = r.bottom + 10;
    // 문장 선택 바·하단 도구 바가 화면 아래에 있으면 그 위로 올린다
    if (top + ph > bottomLimit) top = Math.max(72, bottomLimit - ph);
    pop.style.left = Math.round(left) + 'px';
    pop.style.top = Math.round(top) + 'px';
  }

  function glossaryLookup(words, word, key) {
    if (!words) return '';
    var k = key || normKey(word);
    if (words[k]) return words[k];
    if (k.length > 2 && /'s$/.test(k)) {
      var stem = k.slice(0, -2);
      if (words[stem]) return words[stem] + '의';
    }
    if (k.length > 2 && /s'$/.test(k)) {
      var stem2 = k.slice(0, -1);
      if (words[stem2]) return words[stem2] + '의';
    }
    if (k.indexOf('-') >= 0) {
      var bits = k.split('-').map(function (x) { return words[x] || ''; }).filter(Boolean);
      if (bits.length === k.split('-').length) return bits.join(' ');
    }
    return '';
  }

  function openWordPop(wordEl) {
    if (!wordEl) return;
    var word = wordEl.getAttribute('data-word') || '';
    var key = wordEl.getAttribute('data-key') || normKey(word);
    var pop = $('#cbWordPop');
    if (!pop) return;
    pop.hidden = false;
    $('#cbWordText').textContent = word;
    var mean = $('#cbWordMean');
    mean.textContent = '뜻을 찾고 있어요…';
    mean.className = 'cb-word-mean is-loading';
    placeWordPop(wordEl);
    var token = ++state.wordToken;
    function show(ko) {
      if (token !== state.wordToken) return;
      if (ko) {
        mean.textContent = ko;
        mean.className = 'cb-word-mean';
      } else {
        mean.textContent = '뜻을 찾지 못했어요. 발음 버튼으로 소리를 먼저 들어 보세요.';
        mean.className = 'cb-word-mean is-empty';
      }
      placeWordPop(wordEl);
    }
    loadGlossary().then(function (words) {
      if (token !== state.wordToken) return;
      var g = glossaryLookup(words, word, key);
      if (g) { show(g); return; }
      var zr = root.ZhReader;
      if (!zr || typeof zr.lookupWord !== 'function') { show(''); return; }
      zr.lookupWord(key, 'en').then(function (ko) {
        show(ko || '');
      }).catch(function (err) {
        if (token !== state.wordToken) return;
        var msg = zr.geminiError ? zr.geminiError(err) : '뜻을 불러오지 못했어요';
        mean.textContent = '뜻을 불러오지 못했어요 — ' + msg;
        mean.className = 'cb-word-mean is-empty';
        placeWordPop(wordEl);
      });
    });
  }

  function closeWordPop(opts) {
    state.wordToken += 1;
    var pop = $('#cbWordPop'); if (pop) pop.hidden = true;
    if (state.wordEl) state.wordEl.classList.remove('is-on');
    state.wordEl = null;
    // 단어 탭으로 열었던 문장 하이라이트는 팝업을 닫을 때 함께 해제한다.
    // ('이 문장 듣기'처럼 그 문장을 계속 보여 줘야 하는 경우는 keepSel 로 남긴다)
    if (!(opts && opts.keepSel) && state.selFromWord) clearSelection();
  }

  function dropWordSelection() {
    if (!state.selFromWord || state.wordEl) return;
    clearSelection();
  }

  function toggleSentenceMeaning() {
    if (!state.sel) return;
    var trans = $('#cbTrans');
    var btn = $('#cbSelMean');
    if (!trans) return;
    if (!trans.hidden) {
      trans.hidden = true;
      if (btn) btn.textContent = '🇰🇷 뜻 보기';
      return;
    }
    trans.hidden = false;
    trans.className = 'cb-trans is-loading';
    trans.textContent = '뜻을 준비하고 있어요…';
    // 낱말 팝업이 켜져 있으면 접어서 문장 뜻을 가리지 않게 한다
    closeWordPop();
    if (btn) btn.textContent = '뜻 숨기기';
    var token = ++state.transToken;
    var zr = root.ZhReader;
    if (!zr || typeof zr.translateSentenceDetail !== 'function') {
      trans.textContent = '문장 뜻을 볼 수 없어요.';
      trans.className = 'cb-trans is-empty';
      return;
    }
    zr.translateSentenceDetail(state.sel.text, 'en').then(function (res) {
      if (token !== state.transToken) return;
      var ko = res && res.translation;
      if (ko) {
        trans.innerHTML = '🇰🇷 ' + esc(ko) + (res.source ? ' <span class="cb-trans-src">' + esc(res.source) + '</span>' : '');
        trans.className = 'cb-trans';
      } else {
        trans.textContent = '문장 뜻을 찾지 못했어요. 잠시 뒤 다시 눌러 보세요.';
        trans.className = 'cb-trans is-empty';
      }
    }).catch(function (err) {
      if (token !== state.transToken) return;
      var msg = zr.geminiError ? zr.geminiError(err) : '뜻을 불러오지 못했어요';
      trans.textContent = '문장 뜻을 불러오지 못했어요 — ' + msg;
      trans.className = 'cb-trans is-empty';
    });
  }

  /* --------------------------------------- 문장 해석 바텀시트 (서재와 같은 길게 누르기)
     · 문장을 450ms 이상 길게 누르면 열린다(터치·마우스 공통, 스크롤·쓸어넘기기와 충돌하지 않게 이동 10px 초과 시 취소).
     · 안드로이드·iOS 의 길게 누르기 메뉴(contextmenu)도 같은 시트로 연결한다.
     · 번역은 ZhReader.translateSentenceDetail — Gemini 키가 있으면 Gemini, 없으면 무료 번역. */
  function chapterLabel() {
    if (!state.book) return '';
    var ch = state.book.chapters[state.chapterIndex];
    if (!ch) return '';
    return 'CHAPTER ' + ch.number + ' · ' + ch.title;
  }

  function closeSentenceSheet() {
    if (state.seg.on && state.sheetTs === state.seg.idx) stopAudioSegment(false);
    state.sheetTs = -1;
    state.sheetToken += 1;
    state.sheetOpen = false;
    var sheet = $('#cbSentenceSheet');
    if (sheet) {
      sheet.hidden = true;
      sheet.style.transform = '';
      sheet.style.animation = '';
      sheet.classList.remove('is-dragging', 'is-snapping');
    }
    var back = $('#cbSheetBackdrop');
    if (back) {
      back.hidden = true;
      back.style.opacity = '';
      back.classList.remove('is-dragging', 'is-snapping');
    }
  }

  function openSentenceSheet(text, opts) {
    var o = opts || {};
    var sentence = String(text || '').replace(/\s+/g, ' ').trim();
    if (!sentence) return;
    var sheet = $('#cbSentenceSheet');
    var back = $('#cbSheetBackdrop');
    if (!sheet) return;
    closeWordPop();
    var selBar = $('#cbSel'); if (selBar) selBar.hidden = true;
    // 책을 읽어 주는 중에 길게 눌렀으면 잠깐 멈춰 준다
    if (state.speakingKind === 'page') { if (!state.readPaused) pausePageReading(); }
    else if (state.speakingKind) stopSpeaking();
    // 원음을 듣고 있었으면 잠깐 멈춰 두고, 문장 듣기를 누르면 그 문장 원음 구간만 들려준다
    if (state.aud.playing) audioPause('quiet');
    state.sheetTs = (o.ts !== undefined && o.ts !== null) ? o.ts : -1;
    var token = ++state.sheetToken;
    state.sheetOpen = true;
    // 쓸어 내리기 드래그가 남긴 모양을 지우고 새 시트로 연다 (올라오는 애니메이션도 다시)
    sheet.style.transform = '';
    sheet.style.animation = '';
    sheet.classList.remove('is-dragging', 'is-snapping');
    if (back) { back.style.opacity = ''; back.classList.remove('is-dragging', 'is-snapping'); }
    var lang = o.lang || 'en';
    sheet.innerHTML =
      '<div class="cbs-grip" aria-hidden="true"></div>' +
      '<div class="cbs-head"><div class="cbs-kicker">문장 해석' +
        (o.chapterLabel ? ' <span class="cbs-chap">' + esc(o.chapterLabel) + '</span>' : '') +
      '</div><button type="button" class="cbs-close" id="cbSheetClose" aria-label="문장 해석 닫기">✕</button></div>' +
      '<blockquote class="cbs-sentence">' + esc(sentence) + '</blockquote>' +
      '<div class="cbs-trans-head"><div class="cbs-sec-label">' + (lang === 'ko' ? '현대어 풀이' : '해석 보기') + '</div>' +
        '<span class="cbs-src" id="cbSheetSrc" hidden></span></div>' +
      '<div class="cbs-trans is-empty" id="cbSheetTrans"><div class="cbs-loading"><span class="cbs-dots"><i></i><i></i><i></i></span><span>문장을 옮기는 중…</span></div></div>' +
      '<div class="cbs-actions">' +
        '<button type="button" class="cb-action is-primary" id="cbSheetSpeak">' + svgIcon('speaker') + '<span>문장 듣기</span></button>' +
        (typeof o.onPlayFrom === 'function'
          ? '<button type="button" class="cb-action cbs-playfrom" id="cbSheetPlayFrom">' + svgIcon('play') + '<span>여기부터 이어 듣기</span></button>'
          : '') +
        '<button type="button" class="cb-action cbs-close-btn" id="cbSheetClose2">닫기</button>' +
      '</div>';
    sheet.hidden = false;
    if (back) back.hidden = false;
    var closeBtn = $('#cbSheetClose'); if (closeBtn) closeBtn.addEventListener('click', closeSentenceSheet);
    var closeBtn2 = $('#cbSheetClose2'); if (closeBtn2) closeBtn2.addEventListener('click', closeSentenceSheet);
    var fromBtn = $('#cbSheetPlayFrom');
    if (fromBtn) fromBtn.addEventListener('click', function () {
      var fn = o.onPlayFrom;
      closeSentenceSheet();
      if (typeof fn === 'function') fn();
    });
    var speakBtn = $('#cbSheetSpeak');
    if (speakBtn) speakBtn.addEventListener('click', function () {
      if (typeof o.onSpeak === 'function') o.onSpeak();
      else if (root.EunseoTTS && root.EunseoTTS.speak) root.EunseoTTS.speak(sentence, 'en-US', 0.88, {});
    });
    var transEl = $('#cbSheetTrans');
    var srcEl = $('#cbSheetSrc');
    var zr = root.ZhReader;
    if (!zr || typeof zr.translateSentenceDetail !== 'function') {
      transEl.className = 'cbs-trans is-empty';
      transEl.textContent = '해석을 준비하지 못했어요.';
      return;
    }
    zr.translateSentenceDetail(sentence, lang).then(function (res) {
      if (token !== state.sheetToken) return;
      var out = (res && res.translation) || '';
      if (!out) {
        transEl.className = 'cbs-trans is-empty';
        transEl.textContent = '해석을 찾지 못했어요. 잠시 뒤 다시 길게 눌러 보세요.';
        return;
      }
      transEl.className = 'cbs-trans';
      transEl.innerHTML = esc(out) +
        ((!zr.geminiReady || !zr.geminiReady())
          ? '<div class="cbs-hintline">설정의 ‘사진 읽기 도우미’에 Gemini 키를 넣으면 문맥에 맞는 더 자연스러운 번역으로 볼 수 있어요.</div>'
          : '');
      if (srcEl && res.source) { srcEl.hidden = false; srcEl.textContent = res.source; }
    }).catch(function (err) {
      if (token !== state.sheetToken) return;
      var msg = zr.geminiError ? zr.geminiError(err) : '해석을 불러오지 못했어요';
      transEl.className = 'cbs-trans is-empty';
      transEl.innerHTML = '<div class="cbs-error">해석을 불러오지 못했어요 — ' + esc(msg) + '</div>' +
        '<button type="button" class="cb-action cbs-retry" id="cbSheetRetry">다시 해석하기</button>';
      var retry = $('#cbSheetRetry');
      if (retry) retry.addEventListener('click', function () { openSentenceSheet(sentence, o); });
    });
  }

  function openSentenceSheetFromEl(sentEl) {
    if (!sentEl) return;
    if (state.sheetOpen && state.sel && state.sel.sentEl === sentEl) return;
    var sid = sentEl.getAttribute('data-sent');
    var data = state.pageSentences[sid];
    if (!data) return;
    if (state.sel && state.sel.sentEl && state.sel.sentEl !== sentEl) state.sel.sentEl.classList.remove('is-on');
    sentEl.classList.add('is-on');
    state.sel = { sid: sid, text: data.text, sentEl: sentEl };
    openSentenceSheet(data.text, {
      lang: 'en',
      chapterLabel: chapterLabel(),
      ts: data.ts,
      onSpeak: function () { speakSingle(data.text, data); },
      onPlayFrom: canPlayFromSentence(data, sentEl) ? function () { playFromSentence(data, sentEl); } : null
    });
  }

  /* ----------------------------------------------------------- 읽어 주기
     · 버튼: 🔊 이 쪽 읽기 → ⏸ 일시중지 ↔ ▶ 이어 읽기
     · speechSynthesis.pause() 는 iOS·안드로이드에서 자주 깨지므로, 멈출 때는 cancel 하고
       '몇 번째 문장을 읽고 있었는지'(readResumeIndex)만 남겨 두었다가 이어 읽기 때 그 문장부터 다시 읽는다.
     · 쪽의 마지막 문장이 끝나면 다음 쪽(없으면 다음 장)으로 저절로 넘어가 책 끝까지 연속 재생한다.
     · speakToken(세대 번호)으로 끊은 뒤 늦게 오는 onend/onerror 가 다음 문장을 깨우지 못하게 막는다. */
  function ttsBaseRate() { return 0.88; }

  function stopTts() {
    if (root.EunseoTTS && typeof root.EunseoTTS.stop === 'function') {
      root.EunseoTTS.stop();
    } else if (root.speechSynthesis) {
      try { root.speechSynthesis.cancel(); } catch (e) { /* */ }
    }
  }

  function speakText(text, cbs) {
    var synth = root.speechSynthesis;
    var Utter = root.SpeechSynthesisUtterance;
    if (!synth || typeof Utter !== 'function') {
      toast('이 브라우저에서는 소리로 읽어 주기를 쓸 수 없어요', true);
      return false;
    }
    // 원음과 TTS 는 절대 겹치지 않는다 — TTS 가 시작되면 원음은 잠깐 멈춘다
    pauseAudioForTts();
    var rate = clamp(ttsBaseRate() * state.speed, 0.25, 1.8);
    if (root.EunseoTTS && typeof root.EunseoTTS.speak === 'function') {
      return root.EunseoTTS.speak(text, 'en-US', rate, cbs || {});
    }
    try {
      try { synth.cancel(); } catch (e) { /* */ }
      var u = new Utter(String(text || ''));
      u.lang = 'en-US';
      u.rate = rate;
      if (cbs && cbs.onend) u.onend = cbs.onend;
      if (cbs && cbs.onerror) u.onerror = cbs.onerror;
      synth.speak(u);
      return true;
    } catch (e) {
      return false;
    }
  }

  function pageItems() {
    return $$('#cbPageText .cb-sent').map(function (el) {
      return { el: el, sid: el.getAttribute('data-sent') };
    }).filter(function (x) { return x.sid && state.pageSentences[x.sid]; });
  }

  function clearSpeakingMarks() {
    $$('.cb-sent.is-speaking, .cb-sent.is-paused, .cb-sent.is-pressing').forEach(function (el) {
      el.classList.remove('is-speaking', 'is-paused', 'is-pressing');
    });
  }

  function scrollSentenceIntoView(el) {
    var box = $('#cbPageText');
    if (!box || !el || !el.getBoundingClientRect) return;
    var br = box.getBoundingClientRect();
    var er = el.getBoundingClientRect();
    if (er.top < br.top + 2) box.scrollTop -= (br.top + 2 - er.top) + 8;
    else if (er.bottom > br.bottom - 2) box.scrollTop += (er.bottom - br.bottom) + 8;
  }

  function setPlayButton(btn, kind, label) {
    if (!btn) return;
    var key = kind + '|' + label;
    if (btn._cbPlayKey === key) return;
    btn._cbPlayKey = key;
    btn.innerHTML = svgIcon(kind);
    btn.setAttribute('aria-label', label);
    btn.setAttribute('title', label);
  }

  function setReadButton() {
    var btn = $('#cbReadPage');
    if (!btn) return;
    var aud = state.aud;
    if (state.source === 'audio' && aud.available) {
      if (aud.loading) setPlayButton(btn, 'loading', '원음 불러오는 중');
      else if (aud.playing) setPlayButton(btn, 'pause', '일시중지');
      else if (audioPausedHere()) setPlayButton(btn, 'play', '이어 듣기');
      else setPlayButton(btn, 'play', '원음 듣기');
      btn.setAttribute('aria-pressed', aud.playing ? 'true' : 'false');
      return;
    }
    if (state.speakingKind === 'page') setPlayButton(btn, state.readPaused ? 'play' : 'pause', state.readPaused ? '이어 읽기' : '일시중지');
    else setPlayButton(btn, 'play', '이 쪽 읽기');
    btn.setAttribute('aria-pressed', state.speakingKind === 'page' ? 'true' : 'false');
  }

  function markActive(el) {
    clearSpeakingMarks();
    state.activeSentenceEl = el || null;
    if (!el) return;
    el.classList.add(state.readPaused ? 'is-paused' : 'is-speaking');
    if (!state.readPaused) scrollSentenceIntoView(el);
  }

  function finishSpeech(token) {
    if (token !== state.speakToken) return;
    state.speakingKind = '';
    state.readPaused = false;
    state.readResumeIndex = 0;
    state.activeSentenceEl = null;
    clearSpeakingMarks();
    setReadButton();
    var selBtn = $('#cbSelSpeak'); if (selBtn) setBtnIcon(selBtn, 'speaker', '문장 듣기');
    dropWordSelection();
  }

  function stopSpeaking() {
    if (state.seg.on) stopAudioSegment(false);
    state.speakToken += 1;
    state.speakingKind = '';
    state.readPaused = false;
    state.readResumeIndex = 0;
    state.activeSentenceEl = null;
    stopTts();
    clearSpeakingMarks();
    setReadButton();
    var selBtn = $('#cbSelSpeak'); if (selBtn) setBtnIcon(selBtn, 'speaker', '문장 듣기');
    var sheetBtn = $('#cbSheetSpeak'); if (sheetBtn) setBtnIcon(sheetBtn, 'speaker', '문장 듣기');
  }

  function speakSelectedSentence() {
    if (!state.sel || !state.sel.sentEl) return;
    var sdata = state.pageSentences[state.sel.sid];
    var tsIdx = sentenceAudioIdx(sdata);
    if (tsIdx >= 0) {
      // 타임스탬프가 있으면 TTS 대신 그 문장 원음 구간만 정확히 재생
      if (state.seg.on && state.seg.idx === tsIdx) { stopAudioSegment(); return; }
      playAudioSegment(tsIdx);
      return;
    }
    if (state.speakingKind === 'sentence' && state.activeSentenceEl === state.sel.sentEl) {
      stopSpeaking();
      return;
    }
    stopSpeaking();
    var token = ++state.speakToken;
    state.speakingKind = 'sentence';
    state.activeSentenceEl = state.sel.sentEl;
    state.sel.sentEl.classList.add('is-speaking');
    var btn = $('#cbSelSpeak'); if (btn) setBtnIcon(btn, 'pause', '문장 멈추기');
    var started = speakText(state.sel.text, {
      onend: function () { finishSpeech(token); },
      onerror: function () { finishSpeech(token); }
    });
    if (!started) finishSpeech(token);
  }

  function speakWord(word) {
    stopSpeaking();
    var token = ++state.speakToken;
    state.speakingKind = 'word';
    var started = speakText(word, {
      onend: function () { finishSpeech(token); },
      onerror: function () { finishSpeech(token); }
    });
    if (!started) finishSpeech(token);
  }

  /** 해석 시트의 '▶ 여기부터 이어 듣기' 버튼을 띄울 수 있는지
     · 원음+타임스탬프: 그 문장 자리로 시크해 연속 재생
     · TTS 전용(원음 없는 책·원음 실패 폴백): 지금 쪽 고른 문장부터 TTS 연속 읽기
     · 원음이지만 타임스탬프가 없는 장(비밀의 화원): 어색한 점프가 되지 않게 버튼을 숨긴다 */
  function canPlayFromSentence(data, sentEl) {
    if (!state.book || !sentEl) return false;
    if (state.source === 'audio' && state.aud.available) return sentenceAudioIdx(data) >= 0;
    var items = pageItems();
    for (var i = 0; i < items.length; i += 1) if (items[i].el === sentEl) return true;
    return false;
  }

  function playFromSentence(data, sentEl) {
    if (!state.book) return;
    if (state.source === 'audio' && state.aud.available) {
      var tsIdx = sentenceAudioIdx(data);
      if (tsIdx >= 0) audioPlayFromTs(tsIdx);
      return;
    }
    if (!sentEl) return;
    var items = pageItems();
    var idx = 0;
    for (var i = 0; i < items.length; i += 1) {
      if (items[i].el === sentEl) { idx = i; break; }
    }
    if (!items.length) return;
    stopSpeaking();
    var token = ++state.speakToken;
    state.speakingKind = 'page';
    state.readPaused = false;
    state.readResumeIndex = idx;
    setReadButton();
    if (root.EunseoTTS && typeof root.EunseoTTS.promote === 'function') root.EunseoTTS.promote();
    runPageReading(items, idx, token);
  }

  /** 해석 시트에서 문장 하나만 듣기 */
  function speakSingle(text, data) {
    var tsIdx = sentenceAudioIdx(data);
    if (tsIdx >= 0) {
      if (state.seg.on && state.seg.idx === tsIdx) { stopAudioSegment(); return; }
      playAudioSegment(tsIdx);
      return;
    }
    stopSpeaking();
    var token = ++state.speakToken;
    state.speakingKind = 'sentence';
    var started = speakText(text, {
      onend: function () { finishSpeech(token); },
      onerror: function () { finishSpeech(token); }
    });
    if (!started) finishSpeech(token);
  }

  function togglePageReading() {
    if (state.speakingKind === 'page') {
      if (state.readPaused) resumePageReading(); else pausePageReading();
      return;
    }
    var items = pageItems();
    if (!items.length) { toast('이 쪽에는 읽을 문장이 없어요', true); return; }
    stopSpeaking();
    var token = ++state.speakToken;
    state.speakingKind = 'page';
    state.readPaused = false;
    state.readResumeIndex = 0;
    setReadButton();
    runPageReading(items, 0, token);
  }

  function pausePageReading() {
    if (state.speakingKind !== 'page' || state.readPaused) return;
    state.readPaused = true;
    state.speakToken += 1;   // 잔여 onend 무시
    stopTts();
    // 이어 읽을 자리(readResumeIndex)를 읽던 문장이 있으면 그 자리에 그대로 표시해 둔다
    clearSpeakingMarks();
    var items = pageItems();
    if (items.length) {
      var idx = clamp(Number(state.readResumeIndex) || 0, 0, items.length - 1);
      state.activeSentenceEl = items[idx].el;
      items[idx].el.classList.add('is-paused');
    }
    setReadButton();
    toast('잠깐 멈췄어요 — 이어 읽기를 누르면 계속 읽어요');
  }

  function resumePageReading() {
    if (state.speakingKind !== 'page' || !state.readPaused) return;
    var items = pageItems();
    if (!items.length) { stopSpeaking(); return; }
    state.readPaused = false;
    var token = ++state.speakToken;
    var start = clamp(Number(state.readResumeIndex) || 0, 0, items.length - 1);
    setReadButton();
    if (root.EunseoTTS && typeof root.EunseoTTS.promote === 'function') root.EunseoTTS.promote();
    runPageReading(items, start, token);
  }

  function runPageReading(items, startIndex, token) {
    var i = startIndex;
    function step() {
      if (token !== state.speakToken || state.speakingKind !== 'page' || state.readPaused) return;
      clearSpeakingMarks();
      if (i >= items.length) { autoContinueReading(token); return; }
      var item = items[i];
      state.readResumeIndex = i;
      markActive(item.el);
      var started = speakText(state.pageSentences[item.sid].text, {
        onend: function () {
          if (token !== state.speakToken) return;
          state.readResumeIndex = i + 1;
          i += 1;
          root.setTimeout(function () { if (token === state.speakToken) step(); }, 140);
        },
        onerror: function () {
          if (token !== state.speakToken) return;
          state.readResumeIndex = i + 1;
          i += 1;
          root.setTimeout(function () { if (token === state.speakToken) step(); }, 160);
        }
      });
      if (!started) {
        stopSpeaking();
        toast('이 브라우저에서는 소리로 읽어 주기를 쓸 수 없어요', true);
      }
    }
    step();
  }

  /** 쪽 끝 → 다음 쪽(없으면 다음 장)으로 저절로 넘겨 책 끝까지 연속 재생 */
  function autoContinueReading(token) {
    if (token !== state.speakToken) return;
    if (!state.book) { finishSpeech(token); return; }
    var pages = paginateCurrent(false);
    var moved = false;
    if (state.pageIndex < pages.length - 1) {
      state.pageIndex += 1;
      renderPage('next', { keepReading: true });
      moved = true;
    } else if (state.chapterIndex < state.book.chapters.length - 1) {
      state.chapterIndex += 1;
      state.pageIndex = 0;
      state.pages = [];
      state.dimKey = '';
      applyTsForChapter(state.chapterIndex);
      if (state.aud.available && state.source === 'audio') setAudioChapter(state.chapterIndex, {});
      paginateCurrent(true);
      renderPage('next', { keepReading: true });
      moved = true;
    }
    if (!moved) {
      finishSpeech(token);
      toast('📖 책을 끝까지 읽었어요!');
      return;
    }
    state.readResumeIndex = 0;
    root.setTimeout(function () {
      if (token !== state.speakToken) return;
      var items = pageItems();
      if (!items.length) { autoContinueReading(token); return; }
      runPageReading(items, 0, token);
    }, 320);
  }

  /* ---------------------------------------------------------- 속도 (TTS 0.5·0.7·1× · 원음 0.7·0.85·1·1.2×) */
  function setSpeed(val) {
    var v = Number(val);
    if (SPEEDS.indexOf(v) < 0 || !state.slug) return;
    state.speed = v;
    var map = speedMap();
    map[state.slug] = v;
    writeLS(LS_SPEED, map);
    renderSpeed();
  }

  function changeSpeed(val) {
    if (state.source === 'audio' && state.aud.available) setAudioRate(val);
    else setSpeed(val);
  }

  /* ----------------------------------------------------- 쪽 누르기 판정 (탭 · 길게 누르기 · 쓸어넘기기)
     library 서재와 같은 규칙 — 450ms 이상 누르고 있으면 문장 해석 시트, 10px 넘게 움직이면 길게 누르기 취소,
     가로 58px 넘게 쓸면 쪽 넘김. */
  function clearPress() {
    var g = state.press;
    if (!g) return;
    if (g.timer) root.clearTimeout(g.timer);
    if (g.sentEl) g.sentEl.classList.remove('is-pressing');
    state.press = null;
  }

  function onPagePointerDown(e) {
    if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
    var t = e.target;
    if (!t || !t.closest) return;
    if (t.closest('.cb-edge-btn') || t.closest('.cb-x')) return;
    var sentEl = t.closest('.cb-sent');
    var wordEl = t.closest('.cb-word');
    // 누르기 시작할 때 남아 있는 이전 선택도 걷어 낸다
    try { if (root.getSelection) root.getSelection().removeAllRanges(); } catch (err) { /* */ }
    clearPress();
    var g = {
      x: e.clientX, y: e.clientY, pointerId: e.pointerId,
      sentEl: sentEl, wordEl: wordEl, moved: false, longFired: false, timer: null
    };
    state.press = g;
    state.pointer = { x: e.clientX, y: e.clientY, id: e.pointerId };
    if (sentEl) {
      sentEl.classList.add('is-pressing');
      g.timer = root.setTimeout(function () {
        if (state.press !== g || g.moved) return;
        g.longFired = true;
        g.sentEl.classList.remove('is-pressing');
        state.lastLongPressAt = Date.now();
        // iOS 길게 누르기 기본 '전체 선택'(파란 영역)이 잡히면 걷어 낸다 — 해석 시트로
        try { if (root.getSelection) root.getSelection().removeAllRanges(); } catch (err) { /* */ }
        openSentenceSheetFromEl(g.sentEl);
      }, 450);
    }
  }

  function onPagePointerMove(e) {
    var g = state.press;
    if (!g) return;
    if (e.pointerId != null && g.pointerId != null && e.pointerId !== g.pointerId) return;
    if (Math.hypot(e.clientX - g.x, e.clientY - g.y) > 10 && !g.moved) {
      g.moved = true;
      if (g.timer) { root.clearTimeout(g.timer); g.timer = null; }
      if (g.sentEl) g.sentEl.classList.remove('is-pressing');
      if (state.pointer) state.pointer.moved = true;
    }
  }

  function onPagePointerUp(e) {
    var g = state.press;
    var p = state.pointer;
    state.pointer = null;
    if (g) {
      if (g.timer) { root.clearTimeout(g.timer); g.timer = null; }
      if (g.sentEl) g.sentEl.classList.remove('is-pressing');
      state.press = null;
      var same = e.pointerId == null || g.pointerId == null || e.pointerId === g.pointerId;
      if (same && g.longFired) return; // 길게 누르기로 이미 열었다 — 클릭·쓸어넘기기 무시
    }
    if (!p) return;
    var dx = e.clientX - p.x;
    var dy = e.clientY - p.y;
    if (p.moved) {
      state.lastSwipeAt = Date.now();
      // 가로로 45px 넘게, 세로 움직임보다 더 크게 쓸면 책장을 넘긴다 (장 끝이면 옆 장으로)
      if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy)) {
        if (dx < 0) goNext(); else goPrev();
      }
    }
  }

  function onPagePointerCancel() {
    clearPress();
    state.pointer = null;
  }

  /* --------------------------------------------------------- 이벤트 연결 */
  function bind() {
    var overlay = $('#chapterReader');
    if (!overlay) return;

    var shelfRow = $('#cbShelfRow');
    if (shelfRow) {
      shelfRow.addEventListener('click', function (e) {
        var open = e.target.closest ? e.target.closest('[data-cb-open]') : null;
        if (open) openBook(open.getAttribute('data-cb-open'));
      });
    }

    var close = $('#cbClose');
    if (close) close.addEventListener('click', closeBook);

    var tocOpen = $('#cbTocOpen');
    if (tocOpen) tocOpen.addEventListener('click', openToc);
    var tocClose = $('#cbTocClose');
    if (tocClose) tocClose.addEventListener('click', closeToc);
    var toc = $('#cbToc');
    if (toc) {
      toc.addEventListener('click', function (e) {
        if (e.target === toc) { closeToc(); return; }
        var item = e.target.closest ? e.target.closest('[data-cb-ch]') : null;
        if (item) {
          closeToc();
          jumpChapter(item.getAttribute('data-cb-ch'));
        }
      });
    }

    ['#cbPrev', '#cbPrevBtn'].forEach(function (sel) {
      var b = $(sel); if (b) b.addEventListener('click', goPrev);
    });
    ['#cbNext', '#cbNextBtn'].forEach(function (sel) {
      var b = $(sel); if (b) b.addEventListener('click', goNext);
    });

    var speedBox = $('#cbSpeed');
    if (speedBox) {
      speedBox.addEventListener('click', function (e) {
        var toggle = e.target.closest ? e.target.closest('[data-cb-speed-toggle]') : null;
        if (!toggle) return;
        if (sliderIsAudio()) { cycleAudioRate(); return; }
        cycleTtsSpeed();
      });
    }

    var readPage = $('#cbReadPage');
    if (readPage) readPage.addEventListener('click', function () {
      if (state.source === 'audio' && state.aud.available) { audioToggle(); return; }
      togglePageReading();
    });

    // 하단 통합 슬라이더 — 원음이 있는 책은 원음 시크(+그 시간의 문장·쪽으로 이동),
    // 원음이 없는 TTS 전용 책은 쪽 넘김 슬라이더로 함께 쓴다
    var seek = $('#cbSeek');
    if (seek) {
      var sliderTimer = 0;
      var showSliderBubble = function (text, pct) {
        var b = $('#cbProgressBubble');
        if (!b) return;
        b.textContent = text;
        b.style.left = Math.round(9 + Math.max(0, (seek.clientWidth || 300) - 18) * (pct / 100)) + 'px';
        b.classList.add('is-on');
      };
      var hideSliderBubble = function (delay) {
        if (sliderTimer) root.clearTimeout(sliderTimer);
        sliderTimer = root.setTimeout(function () {
          var b = $('#cbProgressBubble'); if (b) b.classList.remove('is-on');
        }, delay);
      };
      var previewSlider = function () {
        if (sliderIsAudio()) {
          var dur = currentAudioDuration();
          var pct = clamp(Number(seek.value) / 10000, 0, 1) * 100;
          var t = (pct / 100) * dur;
          var timeEl = $('#cbAudioTime');
          if (timeEl) timeEl.textContent = fmtTime(t) + ' / ' + fmtTime(dur);
          showSliderBubble(fmtTime(t), pct);
        } else {
          var total = state.pages ? state.pages.length : 1;
          paintPageSlider(Number(seek.value) || 0, total, true);
        }
      };
      seek.addEventListener('pointerdown', function () { previewSlider(); });
      seek.addEventListener('input', function () {
        if (sliderIsAudio()) state.seekDragging = true;
        previewSlider();
      });
      seek.addEventListener('change', function () {
        hideSliderBubble(450);
        if (sliderIsAudio()) {
          state.seekDragging = false;
          var dur = currentAudioDuration();
          if (!(dur > 0)) return;
          seekAudioTo((clamp(Number(seek.value) / 10000, 0, 1)) * dur);
          return;
        }
        state.seekDragging = false;
        var total = state.pages ? state.pages.length : 1;
        var v = clamp(Number(seek.value) || 0, 0, Math.max(0, total - 1));
        if (!state.open || v === state.pageIndex) return;
        var dir = v > state.pageIndex ? 'next' : 'prev';
        state.pageIndex = v;
        renderPage(dir);
      });
      seek.addEventListener('pointerup', function () { state.seekDragging = false; hideSliderBubble(450); });
      seek.addEventListener('touchend', function () { state.seekDragging = false; });
      seek.addEventListener('pointercancel', function () { state.seekDragging = false; hideSliderBubble(200); });
      seek.addEventListener('blur', function () { state.seekDragging = false; hideSliderBubble(0); });
    }

    if (root.addEventListener) {
      root.addEventListener('pagehide', function () { saveAudioPos(true); stopTts(); });
      root.addEventListener('beforeunload', function () { saveAudioPos(true); });
      document.addEventListener('visibilitychange', function () {
        if (document.visibilityState === 'hidden') saveAudioPos(true);
      });
    }

    var pageText = $('#cbPageText');
    if (pageText) {
      pageText.addEventListener('click', function (e) {
        if (Date.now() - state.lastSwipeAt < 360) return;
        if (Date.now() - state.lastLongPressAt < 550) return;
        if (state.sheetOpen) return;
        var word = e.target.closest ? e.target.closest('.cb-word') : null;
        var sent = e.target.closest ? e.target.closest('.cb-sent') : null;
        if (!sent) return;
        selectSentence(sent, word);
      });
    }

    // 좌우로 쓸어 넘기기 + 길게 누르기 — 종이책 장 넘기듯
    var page = $('#cbPage');
    if (page) {
      page.addEventListener('pointerdown', onPagePointerDown);
      page.addEventListener('pointermove', onPagePointerMove);
      page.addEventListener('pointerup', onPagePointerUp);
      page.addEventListener('pointercancel', onPagePointerCancel);
      // 안드로이드·iOS 길게 누르기 메뉴(contextmenu)는 막고 — 문장이면 해석 시트로 연결한다
      page.addEventListener('contextmenu', function (e) {
        e.preventDefault();
        try { if (root.getSelection) root.getSelection().removeAllRanges(); } catch (err) { /* */ }
        var sent = e.target.closest ? e.target.closest('.cb-sent') : null;
        if (!sent) return;
        state.lastLongPressAt = Date.now();
        openSentenceSheetFromEl(sent);
      });
      // iOS 가 텍스트 선택을 새로 시작하려 하면 막는다 (본문 CSS 의 user-select: none 과 함께)
      page.addEventListener('selectstart', function (e) { e.preventDefault(); });
    }

    // 문장 해석 시트 닫기(바깥 탭·✕·닫기·Esc)
    var sheetBack = $('#cbSheetBackdrop');
    if (sheetBack) sheetBack.addEventListener('click', closeSentenceSheet);
    var sheetEl = $('#cbSentenceSheet');
    if (sheetEl) {
      sheetEl.addEventListener('click', function (e) {
        if (e.target === sheetEl) closeSentenceSheet();
      });

      /* 문장 해석 시트 — 아래로 쓸어 내려 닫기
         · 핸들·헤더(.cbs-grip · .cbs-head)는 어디서나 아래로 끌면 따라 내려온다
         · 본문은 내부 스크롤이 맨 위(sheet.scrollTop <= 0)일 때만 아래로 당기면 내려온다
         · 80px 이상 내리거나 빠르게 튕기면 닫힘, 모자라면 탄성 있게 제자리로
         · 마우스·펜은 Pointer Events, 터치는 Touch Events(본문 스크롤을 가로채지 않도록) */
      var sheetDrag = null;
      var sheetDragEndAt = 0;
      var sheetBackEl = $('#cbSheetBackdrop');
      var sheetDragBegin = function (target, x, y, src) {
        if (!state.sheetOpen) return null;
        var header = !!(target && target.closest && target.closest('.cbs-grip, .cbs-head'));
        if (!header && sheetEl.scrollTop > 0) return null;
        return { src: src, startX: x, startY: y, startT: Date.now(), dy: 0, active: false, locked: false, header: header };
      };
      var sheetDragMove = function (d, x, y) {
        var dx = x - d.startX;
        var dy = y - d.startY;
        if (!d.active) {
          if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
          if (d.locked) return;
          if (Math.abs(dx) > Math.abs(dy)) { d.locked = true; return; }
          if (dy < 0 && !d.header) { d.locked = true; return; }   // 위로 밀기 = 본문 스크롤에 맡김
          if (!d.header && sheetEl.scrollTop > 0) { d.locked = true; return; }
          d.active = true;
          sheetEl.style.animation = 'none';
          sheetEl.classList.remove('is-snapping');
          sheetEl.classList.add('is-dragging');
          if (sheetBackEl) { sheetBackEl.classList.remove('is-snapping'); sheetBackEl.classList.add('is-dragging'); }
        }
        if (d.locked) return;
        var pull = dy > 0 ? dy : 0;
        d.dy = pull;
        sheetEl.style.transform = 'translate(-50%, ' + pull.toFixed(1) + 'px)';
        if (sheetBackEl) sheetBackEl.style.opacity = String(Math.max(0.12, 1 - pull / 380));
      };
      var sheetDragFinish = function (d, cancelled) {
        if (!d || !d.active) return;
        sheetDragEndAt = Date.now();
        sheetEl.classList.remove('is-dragging');
        if (sheetBackEl) sheetBackEl.classList.remove('is-dragging');
        var dt = Math.max(1, Date.now() - d.startT);
        var flick = d.dy > 20 && (d.dy / dt) > 0.5;
        if (!cancelled && (d.dy >= 80 || flick)) {
          // 충분히 내렸거나 빠르게 튕겼다 → 아래로 미끄러지며 닫힘 (✕·닫기와 같은 정리)
          var tk = state.sheetToken;
          sheetEl.classList.add('is-snapping');
          if (sheetBackEl) sheetBackEl.classList.add('is-snapping');
          sheetEl.style.transform = 'translate(-50%, 110%)';
          if (sheetBackEl) sheetBackEl.style.opacity = '0';
          root.setTimeout(function () {
            if (state.sheetOpen && state.sheetToken === tk) closeSentenceSheet();
          }, 200);
        } else {
          // 모자란 드래그 → 탄성 있게 제자리로 복귀
          sheetEl.classList.add('is-snapping');
          if (sheetBackEl) sheetBackEl.classList.add('is-snapping');
          sheetEl.style.transform = '';
          if (sheetBackEl) sheetBackEl.style.opacity = '';
          root.setTimeout(function () {
            sheetEl.classList.remove('is-snapping');
            if (sheetBackEl) sheetBackEl.classList.remove('is-snapping');
          }, 260);
        }
      };
      sheetEl.addEventListener('pointerdown', function (e) {
        if (e.pointerType === 'touch') return;   // 터치는 아래 touch 이벤트가 맡는다
        if (e.button !== undefined && e.button !== 0) return;
        sheetDrag = sheetDragBegin(e.target, e.clientX, e.clientY, 'pointer');
      });
      if (root.addEventListener) {
        root.addEventListener('pointermove', function (e) {
          if (!sheetDrag || sheetDrag.src !== 'pointer') return;
          sheetDragMove(sheetDrag, e.clientX, e.clientY);
        });
        root.addEventListener('pointerup', function () {
          if (!sheetDrag || sheetDrag.src !== 'pointer') return;
          var d = sheetDrag; sheetDrag = null;
          sheetDragFinish(d, false);
        });
        root.addEventListener('pointercancel', function () {
          if (!sheetDrag || sheetDrag.src !== 'pointer') return;
          var d = sheetDrag; sheetDrag = null;
          sheetDragFinish(d, true);
        });
      }
      sheetEl.addEventListener('touchstart', function (e) {
        if (e.touches.length !== 1) return;
        var t = e.touches[0];
        sheetDrag = sheetDragBegin(e.target, t.clientX, t.clientY, 'touch');
      }, { passive: true });
      sheetEl.addEventListener('touchmove', function (e) {
        if (!sheetDrag || sheetDrag.src !== 'touch' || e.touches.length !== 1) return;
        var t = e.touches[0];
        sheetDragMove(sheetDrag, t.clientX, t.clientY);
        if (sheetDrag.active && !sheetDrag.locked && e.cancelable) e.preventDefault();
      }, { passive: false });
      sheetEl.addEventListener('touchend', function () {
        if (!sheetDrag || sheetDrag.src !== 'touch') return;
        var d = sheetDrag; sheetDrag = null;
        sheetDragFinish(d, false);
      });
      sheetEl.addEventListener('touchcancel', function () {
        if (!sheetDrag || sheetDrag.src !== 'touch') return;
        var d = sheetDrag; sheetDrag = null;
        sheetDragFinish(d, true);
      });
      // 드래그를 마친 직후에 생기는 클릭(✕·닫기 버튼)은 누른 것으로 치지 않는다
      sheetEl.addEventListener('click', function (e) {
        if (Date.now() - sheetDragEndAt < 320) { e.preventDefault(); e.stopPropagation(); }
      }, true);
    }

    var selClose = $('#cbSelClose');
    if (selClose) selClose.addEventListener('click', function () { stopSpeaking(); clearSelection(); });
    var selSpeak = $('#cbSelSpeak');
    if (selSpeak) selSpeak.addEventListener('click', speakSelectedSentence);
    var selMean = $('#cbSelMean');
    if (selMean) selMean.addEventListener('click', toggleSentenceMeaning);

    var wordClose = $('#cbWordClose');
    if (wordClose) wordClose.addEventListener('click', closeWordPop);
    var wordSay = $('#cbWordSay');
    if (wordSay) wordSay.addEventListener('click', function () {
      var w = $('#cbWordText') ? $('#cbWordText').textContent : '';
      if (w) speakWord(w);
    });
    var wordSent = $('#cbWordSentence');
    if (wordSent) wordSent.addEventListener('click', function () {
      // 팝업은 닫고(낱말 강조 해제) 고른 문장으로 그대로 넘어가 그 문장만 들려준다
      var sel = state.sel;
      if (!sel) return;
      closeWordPop({ keepSel: true });
      speakSelectedSentence();
    });

    document.addEventListener('keydown', function (e) {
      if (!state.open) return;
      if (e.key === 'Escape') {
        if (state.sheetOpen) { closeSentenceSheet(); e.preventDefault(); return; }
        if (state.tocOpen) { closeToc(); e.preventDefault(); return; }
        if (state.wordEl) { closeWordPop(); e.preventDefault(); return; }
        if (state.sel) { stopSpeaking(); clearSelection(); e.preventDefault(); return; }
        closeBook();
        return;
      }
      if (state.tocOpen) return;
      if (e.key === 'ArrowLeft') { e.preventDefault(); goPrev(); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); goNext(); }
    });

    root.addEventListener('resize', function () {
      if (!state.open || !state.book) return;
      root.clearTimeout(state.resizeTimer);
      state.resizeTimer = root.setTimeout(function () {
        if (!state.open || !state.book) return;
        var dims = pageBoxDims();
        if (!dims || dims.w < 20 || dims.h0 < 20) return;
        if (dims.key === state.dimKey) return;
        var curPage = state.pages[state.pageIndex] || [];
        var anchor = curPage.length ? curPage[0].pi : 0;
        state.pages = [];
        state.dimKey = '';
        paginateCurrent(true);
        var found = findPageForPara(anchor);
        state.pageIndex = found >= 0 ? found : clamp(state.pageIndex, 0, state.pages.length - 1);
        renderPage('');
      }, 180);
    });
  }

  function init() {
    if (!document.getElementById('chapterReader')) return;
    bind();
    loadIndex().then(function () {
      renderShelf();
    }).catch(function () {
      renderShelf();
    });
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
  }

  root.ChapterBooks = {
    state: state,
    open: openBook,
    close: closeBook,
    renderShelf: renderShelf,
    loadIndex: loadIndex,
    openToc: openToc,
    openSentenceSheet: openSentenceSheet
  };
})(typeof window !== 'undefined' ? window : globalThis);
