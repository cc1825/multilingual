/* 은서의 다국어 놀이터 — 7개국어 다개국어 페어링 읽기 (Global-ASP Storybooks)
 *
 * · 라이브러리 언어 탭(한국어·중국어·일본어·스페인어·프랑스어·독일어·러시아어)에 맞춰
 *   그 언어의 '다개국어 페어링 읽기' 선반을 띄운다 (191편 = 6개 언어 × 29편 + 러시아어 17편, CC BY 3.0/4.0)
 * · '전체' 탭에서는 선반 안의 언어 알약(한국어·중국어·…)으로 언어를 골라 본다
 * · 쪽마다 삽화 + 원어 텍스트 + (중국어만) 병음(ruby, 숨기기 토글) + 원어민 원음 MP3
 * · 쪽을 넘기면 그 쪽 원음이 자동 재생되고, 끝까지 들으면 다음 쪽으로 넘어간다
 * · 러시아어 17편은 원어민 원음이 없어(audio: null) 기기 음성(TTS · ru-RU, 기존 EunseoTTS)으로
 *   읽어 주고, 끝까지 들으면 다음 쪽으로 자동 진행한다 — 카드에 TTS 배지로 원음 책과 구분한다
 * · 삽화(raw.githubusercontent)와 원음(globalstorybooks.net)은 온라인에서 바로 불러온다
 * · v32: iOS 길게 누르기 기본 '전체 선택'을 막는다 (본문 user-select: none + contextmenu 차단 + 선택 해제)
 * · v33: 외국어판(zh·ja·es·fr·de·ru) 카드 하단에 같은 쪽 한국어 뜻(.zs-ko)을 작고 흐리게 띄운다
 *   — 같은 sourceId의 한국어판(data/storybooks/ko/{sourceId}.json)을 1회 받아 메모리·런타임 캐시.
 *   한국어판은 뜻 줄 숨김 + 크레딧 유지, 외국어판은 크레딧 줄 숨김(크레딧은 한국어판에 있음).
 * · v35: 일시정지 → 이어 듣기
 *   — 원음(MP3) 쪽: 멈춘 자리를 기억했다가 다시 누르면 Math.max(0, 멈춘 자리 - 1.2초)로 되감아 이어 듣는다.
 *   — TTS(러시아어) 쪽: 글을 문장 단위(.zs-sent)로 나눠 한 문장씩 읽고, 읽는 문장에 따뜻한 하이라이트(.is-speaking).
 *     멈추면 그 문장 번호를 기억했다가 이어 듣기 때 그 문장 처음부터 다시 읽는다.
 *   — 도크의 « 버튼 하나로 MP3 는 5초 뒤로, TTS 는 이전 문장으로. 문장을 누르면 한국어 뜻 시트(#zsSheet).
 * · v36: 중국어 29권 MP3 문장 타임스탬프(data/storybooks/ts/zh.json — 책을 열 때 1회 지연 로딩)
 *   — 재생 중 지금 읽는 문장에 하이라이트(.is-speaking), 멈추면 .is-paused 와 자리를 기억(이어 듣기는 −1.2초).
 *   — « 버튼: MP3 5초 뒤로 (재생/멈춤 상태 유지, 하이라이트도 그 자리 문장으로).
 *   — 문장 뜻 시트: 문장 듣기 = 그 문장의 [start, end] MP3 조각만 재생, 여기부터 듣기 = start 로 시크해 재생.
 *   — 문장 나누기: 중국어·일본어 전각 문장 끝(。！？…)은 띄어쓰기 없이 다음 글자에서도 나눈다(타임스탬프와 1:1).
 * · v38: 문장을 누르면 '문장 카드'가 아니라 '단어 카드'(#zsSheet)
 *   — 문장 인용(.cbs-sentence)을 빼고 머리 라벨을 `단어`로 바꾼다. 본문의 낱말마다 .zs-w 로 감싸 직접 누르게 한다
 *     (중국어 ruby 줄은 낱말마다 ruby 칸을 감싸기만 해 한자 뒤 형광펜·병음 숨김·줄바꿈을 그대로 둔다 —
 *      ZhReader.wordTokensFor 에 maxWords 인자 추가: 0 이면 낱말 제한 없음).
 *   — 시트에는 '누른 그 낱말 하나'만: 큰 낱말 + 읽기(병음) + 뜻 + '단어 듣기' + '+ 단어장에 추가'. 낱말 칩 목록 없음.
 *     문장부호·빈칸을 누르면 그 문장에서 가장 가까운 낱말, 낱말이 없는 쪽(한국어·일본어)은 듣기 버튼만 남긴다.
 * · v37: 중국어 하이라이트가 병음이 아니라 한자 뒤에 오게 한다 (.zs-line-ruby 의 ruby·문장부호 칸에만 띠를 칠함)
 *   — 문장 시트는 '고른 낱말 뜻 + 단어장에 추가'만 남긴다(한국어 뜻·이 쪽 전체는 본문 아래 .zs-ko 로 충분).
 *   — 낱말 단어장(localStorage eunseo-wordbook-v1): 문장 시트의 '+ 단어장에 추가', 선반·시트의 '📒 단어장'에서 목록·
 *     발음·빼기.
 */
(function (root) {
  'use strict';

  var doc = root.document;
  var INDEX_URL = 'data/storybooks/index.json';
  var BOOK_BASE = 'data/storybooks/';
  var LS_PINYIN = 'eunseo.storybooks.showPinyin';
  var LS_SHELF_LANG = 'eunseo.storybooks.shelfLang';

  /* 서버 인덱스가 오기 전에도 언어 탭·칩을 그릴 수 있도록 하는 고정 목록 (인덱스와 같은 순서) */
  var STORY_LANGS = [
    { code: 'ko', label: '한국어', emoji: '🇰🇷', series: '다개국어 페어링 읽기 · 한국어', htmlLang: 'ko', accent: '#e8930c', soft: '#fff4e0' },
    { code: 'zh', label: '중국어', emoji: '🇨🇳', series: '다개국어 페어링 읽기 · 중국어', htmlLang: 'zh-CN', accent: '#c0503a', soft: '#fbe9e3' },
    { code: 'ja', label: '일본어', emoji: '🇯🇵', series: '다개국어 페어링 읽기 · 일본어', htmlLang: 'ja', accent: '#b44b68', soft: '#fbe6ec' },
    { code: 'es', label: '스페인어', emoji: '🇪🇸', series: '다개국어 페어링 읽기 · 스페인어', htmlLang: 'es', accent: '#c1442e', soft: '#fff0ea' },
    { code: 'fr', label: '프랑스어', emoji: '🇫🇷', series: '다개국어 페어링 읽기 · 프랑스어', htmlLang: 'fr', accent: '#7c5cff', soft: '#f1ecff' },
    { code: 'de', label: '독일어', emoji: '🇩🇪', series: '다개국어 페어링 읽기 · 독일어', htmlLang: 'de', accent: '#a06a00', soft: '#fff6de' },
    { code: 'ru', label: '러시아어', emoji: '🇷🇺', series: '다개국어 페어링 읽기 · 러시아어', htmlLang: 'ru', accent: '#3f5fa8', soft: '#e8eefb' }
  ];

  var TTS_RATE = 0.85;

  var state = {
    index: null,
    indexPromise: null,
    book: null,
    bookCache: {},
    koCache: {},
    koBook: null,
    open: false,
    pageIndex: 0,
    showPinyin: true,
    shelfLang: 'ko',
    audio: null,
    playing: false,
    loading: false,
    token: 0,
    swipe: null,
    lastSwipeAt: 0,
    resizeTimer: 0,
    playSeq: 0,
    ttsActive: false,
    sentences: [],
    ttsIdx: -1,
    cursor: { key: '', audioTime: 0, sentIdx: 0 },
    sheetOpen: false,
    sheetToken: 0,
    sheetSpeak: false,
    tsCache: {},
    tsIndex: null,
    segment: null,
    hlIdx: -1,
    hlKind: '',
    sheetWords: [],
    sheetWord: null,
    wbOpen: false,
    wbSpeak: false
  };

  // v36: 문장 타임스탬프 파일이 있는 언어 — 없으면 받지 않는다(404 방지)
  var TS_LANGS = { zh: 'data/storybooks/ts/zh.json' };

  var RESUME_REWIND = 1.2; // v35: 이어 듣기 전에 살짝 되감는 초
  var REWIND_STEP = 5;     // v35: « 버튼 — MP3 5초 뒤로 / TTS 이전 문장

  /* ------------------------------------------------------- 멈춘 자리 (v35)
     책+쪽이 바뀌면 자동으로 지워진다 — 쪽을 넘기면 처음부터 시작 */
  function pageKey() { return state.book ? (state.book.id + '#' + state.pageIndex) : ''; }
  function cursorForPage() { return state.cursor && state.cursor.key === pageKey() ? state.cursor : null; }
  function resetCursor() { state.cursor = { key: '', audioTime: 0, sentIdx: 0 }; }
  function setCursor(patch) {
    var key = pageKey();
    if (!key) return;
    if (state.cursor.key !== key) state.cursor = { key: key, audioTime: 0, sentIdx: 0 };
    if (patch && patch.audioTime !== undefined) state.cursor.audioTime = Math.max(0, Number(patch.audioTime) || 0);
    if (patch && patch.sentIdx !== undefined) state.cursor.sentIdx = Math.max(0, Number(patch.sentIdx) || 0);
  }

  /* ---------------------------------------------------- 문장 나누기 (v35)
     · TTS 를 문장 하나씩 읽고, 문장마다 따로 눌러 뜻을 보게 한다.
     · 나눈 조각을 그대로 이어 붙이면 원문과 똑같아야 한다 (띄어쓰기·줄바꿈 보존). */
  var SENT_END = /[.!?…。！？]/;
  var SENT_CLOSE = /[»”"’')\]』」〉》]/;
  var SENT_CJK_END = /[。！？…]/;
  var SENT_CJK = /[\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]/;
  var SENT_CONTENT = /[\p{L}\p{N}]/u; // 글자·숫자가 하나라도 있는가 (러시아어 키릴·한글·한자 모두)
  function isAbbrevHead(head) {
    if (/(^|[\s(])[A-ZА-ЯЁ]$/.test(head)) return true; // 이름 머리글자 (J. / А. — 소문자 я·а 같은 낱말은 문장 끝으로 본다)
    return /(^|[\s(])(?:т|д|ст|г|гг|ул|им|etc|vs|mr|mrs|ms|dr|st|jr|sr|no|vol|ch|prof)\.$/i.test(head + '.');
  }
  function splitPageSentences(text) {
    var chars = Array.from(String(text == null ? '' : text));
    var n = chars.length;
    var parts = [];
    function pushGap(s) { if (s) parts.push({ kind: 'gap', text: s }); }
    function pushPiece(a, b) {
      var raw = chars.slice(a, b).join('');
      var lead = (raw.match(/^\s+/) || [''])[0];
      var restAfterLead = raw.slice(lead.length);
      var trail = (restAfterLead.match(/\s+$/) || [''])[0];
      var body = restAfterLead.slice(0, restAfterLead.length - trail.length);
      if (!body.trim()) { pushGap(raw); return; }
      var leadLen = Array.from(lead).length;
      var trailLen = Array.from(trail).length;
      if (lead) pushGap(lead);
      parts.push({ kind: 'sent', text: body.trim(), cpStart: a + leadLen, cpEnd: b - trailLen });
      if (trail) pushGap(trail);
    }
    var start = 0;
    var i = 0;
    while (i < n) {
      var ch = chars[i];
      if (!SENT_END.test(ch)) { i += 1; continue; }
      var j = i;
      while (j + 1 < n && SENT_END.test(chars[j + 1])) j += 1;
      while (j + 1 < n && SENT_CLOSE.test(chars[j + 1])) j += 1;
      var next = j + 1 < n ? chars[j + 1] : '';
      var boundary = (j + 1 >= n) || /\s/.test(next);
      // v36: 중국어·일본어는 문장 끝 뒤에 띄어쓰기가 없다 — 전각 문장 끝(。！？…)은 다음 글자에서 바로 나눈다
      if (!boundary && SENT_CJK_END.test(ch) &&
          (SENT_CJK.test(chars.slice(start, i + 1).join('')) || SENT_CJK.test(next))) boundary = true;
      if (ch === '.' && boundary) {
        if (/[0-9]/.test(chars[i - 1] || '') && /[0-9]/.test(next)) boundary = false; // 3.5 같은 숫자
        else if (isAbbrevHead(chars.slice(start, i).join(''))) boundary = false;
      }
      // 구두점만 있는 조각(…… 같은 것)은 문장으로 떼지 않는다 — 타임스탬프 문장 나누기와 같은 규칙
      if (boundary && !SENT_CONTENT.test(chars.slice(start, j + 1).join(''))) boundary = false;
      if (boundary) {
        pushPiece(start, j + 1);
        start = j + 1;
      }
      i = j + 1;
    }
    if (start < n) pushPiece(start, n);
    return parts;
  }

  function $(sel, el) { return (el || doc).querySelector(sel); }
  function $$(sel, el) { return Array.prototype.slice.call((el || doc).querySelectorAll(sel)); }
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function assetUrl(path) {
    try { return new URL(path, doc.baseURI).href; } catch (e) { return path; }
  }
  function fetchJson(url) {
    return fetch(assetUrl(url), { cache: 'no-cache' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    });
  }
  function isHan(ch) { return /[\u3400-\u9fff]/.test(ch); }

  function fixedMeta(code) {
    for (var i = 0; i < STORY_LANGS.length; i += 1) if (STORY_LANGS[i].code === code) return STORY_LANGS[i];
    return null;
  }

  /** 원어민 원음이 없어 기기 음성(TTS)으로 읽는 책인가 (러시아어 17편) */
  function isTtsBook(b) { return Boolean(b && b.audioMode === 'tts'); }
  function isTtsPage(page) { return Boolean(page && !page.audio); }
  function speechLangOf(book) {
    if (!book) return 'ru-RU';
    if (book.lang === 'ru') return 'ru-RU';
    var m = fixedMeta(book.lang);
    return (m && m.htmlLang) || 'ko';
  }

  /** iOS 길게 누르기 기본 선택(파란 영역)을 걷어 낸다 */
  function clearTextSelection() {
    try { if (root.getSelection) root.getSelection().removeAllRanges(); } catch (e) { /* */ }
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

  function langMeta(code) {
    var base = fixedMeta(code) || { code: code, label: code, emoji: '', series: '다개국어 페어링 읽기', htmlLang: 'ko', accent: '#7a5aa6', soft: '#efe8f8' };
    var list = state.index && state.index.langs;
    if (list) {
      for (var i = 0; i < list.length; i += 1) {
        if (list[i].code === code) {
          return {
            code: code, label: list[i].label || base.label, emoji: list[i].emoji || base.emoji,
            series: list[i].series || base.series, htmlLang: base.htmlLang, accent: base.accent, soft: base.soft
          };
        }
      }
    }
    return base;
  }

  function seriesSubtitle(code) {
    if (code === 'zh') return '원어민 보통화 원음 + 삽화 + 병음 — 한 쪽씩 넘겨 읽어요';
    if (code === 'ru') return '기기 음성(TTS)으로 읽어 주는 삽화 이야기 — 한 쪽씩 넘겨 읽어요';
    return '원어민 원음 + 삽화 — 한 쪽씩 넘겨 읽어요';
  }

  /* ------------------------------------------------------------- 데이터 */
  function loadIndex() {
    if (state.index) return Promise.resolve(state.index);
    if (state.indexPromise) return state.indexPromise;
    state.indexPromise = fetchJson(INDEX_URL).then(function (json) {
      state.index = json && Array.isArray(json.books) ? json : { langs: [], books: [] };
      return state.index;
    }).catch(function (err) {
      state.indexPromise = null;
      throw err;
    });
    return state.indexPromise;
  }

  function loadBook(id) {
    if (state.bookCache[id]) return Promise.resolve(state.bookCache[id]);
    return loadIndex().then(function (idx) {
      var ent = null;
      var books = (idx && idx.books) || [];
      for (var i = 0; i < books.length; i += 1) if (books[i].id === id) { ent = books[i]; break; }
      if (!ent) throw new Error('unknown story ' + id);
      return fetchJson(BOOK_BASE + encodeURIComponent(ent.lang) + '/' + encodeURIComponent(ent.sourceId) + '.json');
    }).then(function (book) {
      state.bookCache[id] = book;
      return book;
    });
  }

  /** 같은 sourceId의 한국어판 — 책을 열 때 1회 받아 캐시한다 (없으면 null) */
  function loadKoBook(sourceId) {
    if (!sourceId) return Promise.resolve(null);
    if (state.koCache[sourceId]) return state.koCache[sourceId];
    var p = fetchJson(BOOK_BASE + 'ko/' + encodeURIComponent(sourceId) + '.json').catch(function () { return null; });
    state.koCache[sourceId] = p;
    return p;
  }

  /** v36: 문장 타임스탬프(data/storybooks/ts/<lang>.json) — 책을 열 때 1회 지연 로딩해 캐시한다 (없는 언어는 받지 않는다) */
  function loadTsIndex(lang) {
    if (!lang || !TS_LANGS[lang]) return Promise.resolve(null);
    if (state.tsCache[lang]) return state.tsCache[lang];
    var p = fetchJson(TS_LANGS[lang]).catch(function () { return null; });
    state.tsCache[lang] = p;
    return p;
  }

  /** 외국어판 책의 sourceId (인덱스에 없더라도 id 에서 뽑는다) */
  function sourceIdOf(book) {
    if (!book) return '';
    if (book.sourceId) return String(book.sourceId);
    var id = String(book.id || '');
    var at = id.indexOf('-');
    return at >= 0 ? id.slice(at + 1) : id;
  }

  /** 현재 쪽에 맞는 한국어 문장 — 쪽수가 같으면 같은 순서, 다르면 쪽 번호(n)로맞춘다 */
  function koTextFor(book, page) {
    if (!book || book.lang === 'ko' || !page) return '';
    var koBook = state.koBook;
    var list = (koBook && koBook.pages) || [];
    if (!list.length) return '';
    var kp = null;
    if (list.length === pages().length) kp = list[state.pageIndex] || null;
    if (!kp || kp.n !== page.n) {
      for (var i = 0; i < list.length; i += 1) {
        if (list[i].n === page.n) { kp = list[i]; break; }
      }
    }
    if (!kp) kp = list[state.pageIndex] || list[list.length - 1] || null;
    var text = kp && kp.text ? String(kp.text).trim() : '';
    return text;
  }

  /** 카드 하단 한국어 뜻 줄(.zs-ko) — 외국어판만 표시, 한국어판·뜻 없음이면 숨김 */
  function updateKoLine() {
    var ko = $('#zsKo');
    if (!ko) return;
    ko.style.fontSize = '';
    if (!state.book || state.book.lang === 'ko') { ko.hidden = true; ko.innerHTML = ''; return; }
    var text = koTextFor(state.book, currentPage());
    if (!text) { ko.hidden = true; ko.innerHTML = ''; return; }
    ko.innerHTML = esc(text).replace(/\n/g, '<br />');
    ko.hidden = false;
  }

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

  /* --------------------------------------------------------------- 선반 */
  function shelfCard(b) {
    var m = langMeta(b.lang);
    var cover = assetUrl(b.cover || '');
    var second = b.titleKo && b.titleKo !== b.title;
    var sub = b.titlePy || b.author || '';
    var tts = isTtsBook(b);
    return (
      '<article class="zs-shelf-card" style="--zs-accent:' + esc(b.accent || m.accent) + ';--zs-soft:' + esc(b.accentSoft || m.soft) + '">' +
        '<button type="button" class="zs-card-btn" data-zs-open="' + esc(b.id) + '" aria-label="' + esc((b.titleKo || b.title) + ' · ' + b.title) + (tts ? ' · TTS 읽어주기' : '') + ' 펼치기">' +
          '<span class="zs-cover-wrap">' +
            '<img class="zs-cover" src="' + esc(cover) + '" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" />' +
            '<span class="zs-cover-level">' + esc(b.levelLabel || 'L1') + '</span>' +
            (tts ? '<span class="zs-cover-tts" title="원어민 원음 대신 기기 음성(TTS)으로 읽어요">🔊 TTS</span>' : '') +
            '<span class="zs-cover-go" aria-hidden="true">📖 펼치기</span>' +
          '</span>' +
          '<span class="zs-card-copy">' +
            '<span class="zs-card-series" lang="' + esc(m.htmlLang) + '">' + esc(b.title) + '</span>' +
            (second ? '<strong class="zs-card-title">' + esc(b.titleKo) + '</strong>' : '') +
            '<span class="zs-card-author"' + (b.titlePy ? ' lang="zh-Latn"' : '') + '>' + esc(sub) + '</span>' +
            '<span class="zs-card-line">' + esc((b.pagesCount || 0) + '쪽 · ' + (b.license || 'CC BY')) + '</span>' +
          '</span>' +
        '</button>' +
      '</article>'
    );
  }

  function shelfSection(opts) {
    // opts: { meta, books, pills }
    var m = opts.meta;
    var books = opts.books;
    var pills = '';
    if (opts.pills && opts.pills.length) {
      pills = '<div class="zs-shelf-langs" role="group" aria-label="페어링 읽기 언어">' +
        opts.pills.map(function (l) {
          var lm = langMeta(l.code);
          return '<button type="button" class="zs-lang-pill' + (l.code === m.code ? ' is-on' : '') + '" data-zs-lang-pick="' + esc(l.code) + '" aria-pressed="' + (l.code === m.code ? 'true' : 'false') + '">' +
            lm.emoji + ' ' + esc(lm.label) + '</button>';
        }).join('') +
        '</div>';
    }
    return (
      '<section class="zs-shelf" data-zs-lang="' + esc(m.code) + '" style="--zs-accent:' + esc(m.accent) + ';--zs-soft:' + esc(m.soft) + '" aria-label="' + esc(m.series) + '">' +
        '<div class="zs-shelf-head">' +
          '<div>' +
            '<h2>' + m.emoji + ' ' + esc(m.series) + '</h2>' +
            '<p>' + esc(opts.subtitle || seriesSubtitle(m.code)) + '</p>' +
          '</div>' +
          '<div class="zs-shelf-tools">' +
            '<button type="button" class="zs-wb-pill" data-zs-wordbook aria-label="낱말 단어장 열기">📒 단어장 <b data-zs-wb-count>' + readWordbook().length + '</b></button>' +
            '<span class="zs-shelf-count">' + books.length + '권</span>' +
          '</div>' +
        '</div>' +
        pills +
        '<div class="zs-shelf-row">' + books.map(shelfCard).join('') + '</div>' +
        '<p class="zs-shelf-credit">' + esc(books.length && books.every(isTtsBook)
          ? 'Global-ASP Storybooks (African Storybook) · CC BY 3.0 / 4.0 · 원어민 원음이 없어 기기 음성(TTS)으로 읽어 드려요'
          : (books.some(isTtsBook)
            ? 'Global-ASP Storybooks (African Storybook) · CC BY 3.0 / 4.0 · 🔊 TTS 배지 책은 기기 음성으로 읽어요'
            : 'Global-ASP Storybooks (African Storybook) · CC BY 3.0 / 4.0 · 삽화·원음은 온라인에서 바로 불러와요')) + '</p>' +
      '</section>'
    );
  }

  function matchesQuery(b, q) {
    if (!q) return true;
    var hay = [b.title, b.titleKo, b.titlePy, b.author, b.illustrator, b.blurb, b.license, b.levelLabel].join(' ').toLowerCase();
    return hay.indexOf(q) >= 0;
  }

  function renderShelf(filters) {
    var wrap = $('#zsStoryShelves');
    if (!wrap) return;
    if (!state.index || !Array.isArray(state.index.books) || !state.index.books.length) {
      wrap.hidden = true;
      wrap.innerHTML = '';
      return;
    }
    var f = filters || currentFilters();
    if (!(f.type === 'all' || f.type === 'book')) { wrap.hidden = true; wrap.innerHTML = ''; return; }
    var q = String(f.q || '').trim().toLowerCase();
    var stageLang = (!f.stage || f.stage === 'all') ? '' : String(f.stage).split('#')[0];
    var target = (f.lang && f.lang !== 'all') ? f.lang : (stageLang || '');

    var html = [];
    var books = state.index.books;

    if (target) {
      if (!fixedMeta(target)) { wrap.hidden = true; wrap.innerHTML = ''; return; }
      var mine = books.filter(function (b) { return b.lang === target && matchesQuery(b, q); });
      if (mine.length) html.push(shelfSection({ meta: langMeta(target), books: mine }));
    } else if (q) {
      var hits = books.filter(function (b) { return matchesQuery(b, q); });
      if (hits.length) {
        html.push(shelfSection({
          meta: { code: 'all', emoji: '🌍', series: '다개국어 페어링 읽기 검색 결과', accent: '#7a5aa6', soft: '#efe8f8' },
          books: hits,
          subtitle: '다개국어 페어링 읽기에서 "' + String(f.q).trim() + '" 찾기',
          pills: null
        }));
      }
    } else {
      var cur = fixedMeta(state.shelfLang) ? state.shelfLang : 'ko';
      var curBooks = books.filter(function (b) { return b.lang === cur; });
      if (curBooks.length) {
        html.push(shelfSection({ meta: langMeta(cur), books: curBooks, pills: state.index.langs || STORY_LANGS }));
      }
    }

    if (!html.length) { wrap.hidden = true; wrap.innerHTML = ''; return; }
    wrap.innerHTML = html.join('');
    wrap.hidden = false;
  }

  /* --------------------------------------------------------------- 독자 */
  function overlayEl() { return $('#zsReader'); }
  function pages() { return (state.book && state.book.pages) || []; }
  function currentPage() { return pages()[state.pageIndex] || null; }

  /* ------------------------------------------- v36: 문장 타임스탬프 (MP3)
     data/storybooks/ts/zh.json — book.id → pageIndex → [{ text, start, end }].
     타임스탬프 수와 이 쪽 문장 수(.zs-sent)가 같을 때만 쓴다. */
  function pageTimings() {
    var book = state.book;
    if (!book || !state.tsIndex) return null;
    var pagesTs = state.tsIndex[book.id];
    var list = pagesTs && pagesTs[state.pageIndex];
    return (Array.isArray(list) && list.length) ? list : null;
  }
  function sentenceTiming(idx) {
    var list = pageTimings();
    if (!list || list.length !== (state.sentences || []).length) return null;
    var s = list[idx];
    if (!s || typeof s.start !== 'number' || typeof s.end !== 'number') return null;
    return s;
  }
  function sentenceIdxAtTime(t) {
    var list = pageTimings();
    if (!list || list.length !== (state.sentences || []).length) return -1;
    var last = -1;
    for (var i = 0; i < list.length; i += 1) {
      var s = list[i];
      if (!s) continue;
      if (t < s.start) break;
      if (t <= s.end) return i;
      last = i;
    }
    return last; // 문장 사이 여백이면 방금 끝난 문장을 그대로 표시한다
  }
  /** 재생 위치(초)에 맞는 문장에 is-speaking / is-paused 표시 — 바뀔 때만 DOM 을 건드린다 */
  function paintNativeTime(t, kind) {
    var list = pageTimings();
    if (!list || list.length !== (state.sentences || []).length) return;
    var idx = sentenceIdxAtTime(t);
    if (idx < 0) {
      if (state.hlIdx !== -2 || state.hlKind !== '') { clearSentenceMarks(); state.hlIdx = -2; state.hlKind = ''; }
      return;
    }
    if (state.hlIdx === idx && state.hlKind === kind) return;
    paintSentence(idx, kind);
  }

  function setLoading(message, isError, onRetry) {
    var box = $('#zsText');
    var fig = $('#zsFigure');
    var credit = $('#zsCredit');
    var ko = $('#zsKo');
    state.sentences = [];
    if (fig) fig.hidden = true;
    if (credit) { credit.innerHTML = ''; credit.hidden = true; }
    if (ko) { ko.innerHTML = ''; ko.hidden = true; }
    if (box) {
      box.style.fontSize = '';
      box.className = 'zs-text zs-state' + (isError ? ' is-error' : '');
      box.innerHTML = '<span class="zs-state-emoji" aria-hidden="true">' + (isError ? '🌧️' : '📖') + '</span>' +
        '<p>' + esc(message) + '</p>' +
        (isError && onRetry ? '<button type="button" class="zs-action is-primary" id="zsRetry">다시 펼쳐 보기</button>' : '');
      var retry = $('#zsRetry');
      if (retry && onRetry) retry.addEventListener('click', onRetry);
    }
  }

  function rubyHtml(text, py) {
    return '<span class="zs-line">' + rubyInnerHtml(text, py) + '</span>';
  }

  /** v38: 한자 글자를 ruby 로 그리고, wordMap 이 있으면 낱말(.zs-w)마다 감싼다 — 누르면 그 단어 카드가 열린다.
     인라인 span 만 더할 뿐 ruby·문장부호 칸(.zs-cell) 구조는 그대로라 형광펜 위치·줄바꿈이 바뀌지 않는다. */
  function rubyInnerHtml(text, py, wordMap) {
    var chars = Array.from(String(text || ''));
    var out = '';
    var cell = '';
    var cellW = -1;   // 이 칸이 속한 낱말 번호 (없으면 -1)
    var openW = -1;   // 지금 열어 둔 .zs-w 낱말 번호
    function closeW() {
      if (openW >= 0) { out += '</span>'; openW = -1; }
    }
    function emit(html, w) {
      if (w !== openW) {
        closeW();
        if (w >= 0) {
          var wt = wordMap.tokens[w];
          var attrs = ' role="button" tabindex="0" data-zs-w="' + esc(wt.w) + '"';
          if (wt.py) attrs += ' data-zs-py="' + esc(wt.py) + '"';
          out += '<span class="zs-w"' + attrs + '>';
          openW = w;
        }
      }
      out += html;
    }
    function flush() {
      if (cell) { emit('<span class="zs-cell">' + cell + '</span>', cellW); cell = ''; cellW = -1; }
    }
    chars.forEach(function (ch, i) {
      var w = wordMap && wordMap.map ? wordMap.map[i] : -1;
      if (isHan(ch)) {
        flush();
        cell = '<ruby><span class="hz">' + esc(ch) + '</span><rt>' + esc((py && py[i]) || ' ') + '</rt></ruby>';
        cellW = w;
      } else if (ch === ' ') {
        flush();
        emit('<span class="zs-gap"></span>', -1);
      } else if (ch === '\n') {
        flush();
        emit('<br />', -1);
      } else if (cell) {
        cell += '<span class="zs-tail zs-punct">' + esc(ch) + '</span>';
      } else {
        emit('<span class="zs-ch is-punct"><span class="hz zs-punct">' + esc(ch) + '</span></span>', -1);
      }
    });
    flush();
    closeW();
    return out;
  }

  function plainHtml(text) {
    return '<span class="zs-line">' + esc(text || '').replace(/\n/g, '<br />') + '</span>';
  }

  /** v38: 글을 낱말마다 .zs-w 로 나눈다 — 기존 낱말 나누기(ZhReader.wordTokensFor: 중국어 사전 분리·키릴/로마자 토큰)를 그대로 쓰고,
     토큰을 이어 붙이면 원문과 똑같을 때만 감싼다(아니면 null → 원문 그대로 그린다).
     · 중국어: Han 낱말 토큰(type 'word')을 감싼다. · 띄어쓰기 언어: 글자 모양인 토큰은 짧은말(불용어)까지 전부 감싼다.
     · 한국어(그리고 LANG_INFO 에 없는 일본어·ko)는 감싸지 않는다 — 문장 듣기 버튼만 있는 시트를 연다. */
  var WORD_SHAPE = /^[A-Za-zÀ-ÖØ-öø-ÿŒœÆæÑñА-Яа-яЁё]+(?:['’-][A-Za-zÀ-ÖØ-öø-ÿŒœÆæÑñА-Яа-яЁё]+)*$/;
  function wordMapFor(text, lang, pyChars) {
    var zr = root.ZhReader;
    if (lang === 'ko' || !zr || typeof zr.wordTokensFor !== 'function' || !zr.LANG_INFO || !zr.LANG_INFO[lang]) return null;
    var toks = null;
    try { toks = zr.wordTokensFor(text, lang, 0) || []; } catch (e) { toks = null; }
    if (!toks || !toks.length) return null;
    var joined = toks.map(function (t) { return t.w; }).join('');
    if (joined !== text) return null;
    var map = [];
    var words = [];
    var off = 0;
    toks.forEach(function (t) {
      var len = Array.from(String(t.w || '')).length;
      var isWord = t.type === 'word' || (lang !== 'zh' && WORD_SHAPE.test(String(t.w || '')));
      if (isWord) {
        var w = { w: t.w, py: '' };
        if (pyChars) {
          var parts = pyChars.slice(off, off + len).filter(function (x) { return x && String(x).trim(); });
          w.py = parts.join(' ').replace(/\s+/g, ' ').trim();
        }
        if (!w.py && t.py) w.py = t.py;
        var wi = words.length;
        words.push(w);
        for (var i = 0; i < len; i += 1) map[off + i] = wi;
      } else {
        for (var j = 0; j < len; j += 1) map[off + j] = -1;
      }
      off += len;
    });
    if (!words.length) return null;
    return { map: map, tokens: words, src: toks, wrap: toks.map(function (t) { return t.type === 'word' || (lang !== 'zh' && WORD_SHAPE.test(String(t.w || ''))); }) };
  }

  /** v38: 띄어쓰기로 낱말을 나누는 언어(러시아어·스페인어·프랑스어·독일어) 본문 — 낱말만 .zs-w 로 감싼다 */
  function wordSpanHtml(text, lang) {
    var s = String(text || '');
    var wm = wordMapFor(s, lang, null);
    if (!wm) return esc(s).replace(/\n/g, '<br />');
    var wi = 0;
    return wm.src.map(function (t, i) {
      if (wm.wrap[i]) {
        var w = wm.tokens[wi]; wi += 1;
        return '<span class="zs-w" role="button" tabindex="0" data-zs-w="' + esc(w.w) + '">' + esc(t.w).replace(/\n/g, '<br />') + '</span>';
      }
      return esc(t.w).replace(/\n/g, '<br />');
    }).join('');
  }

  /** v35: 쪽 글을 문장 단위 .zs-sent 로 감싼다 — 누르면 뜻 시트, TTS 는 한 문장씩 */
  function pageTextHtml(book, page) {
    var text = String((page && page.text) || '');
    var parts = splitPageSentences(text);
    state.sentences = parts.filter(function (p) { return p.kind === 'sent'; }).map(function (p) { return p.text; });
    if (book.lang === 'zh' && page.py && page.py.length) {
      var chars = Array.from(text);
      var out = '';
      var k = 0;
      parts.forEach(function (p) {
        if (p.kind === 'gap') { out += esc(p.text).replace(/\n/g, '<br />'); return; }
        var sub = chars.slice(p.cpStart, p.cpEnd).join('');
        var subPy = Array.isArray(page.py) ? page.py.slice(p.cpStart, p.cpEnd) : [];
        out += '<span class="zs-sent" data-zs-sent="' + k + '">' + rubyInnerHtml(sub, subPy, wordMapFor(sub, 'zh', subPy)) + '</span>';
        k += 1;
      });
      return '<span class="zs-line zs-line-ruby">' + out + '</span>';
    }
    if (!state.sentences.length) return plainHtml(text);
    var out2 = '';
    var k2 = 0;
    parts.forEach(function (p) {
      if (p.kind === 'gap') { out2 += esc(p.text).replace(/\n/g, '<br />'); return; }
      out2 += '<span class="zs-sent" data-zs-sent="' + k2 + '" role="button" tabindex="0">' + wordSpanHtml(p.text, book.lang) + '</span>';
      k2 += 1;
    });
    return '<span class="zs-line">' + out2 + '</span>';
  }

  function clearSentenceMarks() {
    $$('#zsText .zs-sent').forEach(function (el) {
      el.classList.remove('is-speaking', 'is-paused', 'is-picked');
    });
    state.hlIdx = -1;
    state.hlKind = '';
  }
  /** idx 번째 문장에 표시를 단다 — kind: 'is-speaking' | 'is-paused' */
  function paintSentence(idx, kind) {
    if (kind !== 'is-picked') clearSentenceMarks();
    var el = $('#zsText .zs-sent[data-zs-sent="' + idx + '"]');
    if (el) {
      el.classList.remove('is-speaking', 'is-paused');
      el.classList.add(kind);
    }
    state.hlIdx = idx;
    state.hlKind = kind;
  }

  function creditHtml(book) {
    var parts = [];
    if (book.author) parts.push('글 ' + book.author);
    if (book.illustrator) parts.push('그림 ' + book.illustrator);
    if (book.translator) parts.push('번역 ' + book.translator);
    if (book.reader) parts.push('낭독 ' + book.reader);
    var licUrl = book.licenseUrl || (book.license === 'CC BY 4.0'
      ? 'https://creativecommons.org/licenses/by/4.0/'
      : 'https://creativecommons.org/licenses/by/3.0/');
    var src = book.source || {};
    var srcName = src.name || 'Global-ASP Storybooks';
    var links = '<a href="' + esc(licUrl) + '" target="_blank" rel="noopener noreferrer">' + esc(book.license || 'CC BY 3.0') + '</a>' +
      ' · ' + (src.storyUrl
        ? '<a href="' + esc(src.storyUrl) + '" target="_blank" rel="noopener noreferrer">' + esc(srcName) + '</a>'
        : esc(srcName));
    return (parts.length ? parts.join(' · ') + '<br />' : '') + links;
  }

  function syncPlayBtn() {
    var btn = $('#zsPlay');
    if (!btn) return;
    var tts = isTtsPage(currentPage());
    btn.classList.toggle('is-on', state.playing && !state.loading);
    btn.classList.toggle('is-loading', state.playing && state.loading);
    btn.setAttribute('aria-pressed', state.playing ? 'true' : 'false');
    var stopLabel = tts ? '읽어 주기 잠시 멈추기' : '원음 잠시 멈추기';
    var playLabel = tts ? '기기 음성(TTS)으로 이 쪽 읽어 주기' : '이 쪽 원음 듣기';
    btn.setAttribute('aria-label', state.playing ? stopLabel : playLabel);
    btn.setAttribute('title', state.playing ? stopLabel : playLabel);
    btn.setAttribute('data-audio-mode', tts ? 'tts' : 'native');
    var rew = $('#zsRewind');
    if (rew) {
      var rewLabel = tts ? '이전 문장으로' : '5초 뒤로';
      rew.setAttribute('aria-label', rewLabel);
      rew.setAttribute('title', rewLabel);
      rew.setAttribute('data-audio-mode', tts ? 'tts' : 'native');
    }
  }

  function syncPinyinBtn() {
    var btn = $('#zsPinyinToggle');
    var isZh = Boolean(state.book && state.book.lang === 'zh');
    if (btn) {
      btn.hidden = !isZh;
      btn.textContent = state.showPinyin ? '병음 숨기기' : '병음 보기';
      btn.setAttribute('aria-pressed', state.showPinyin ? 'true' : 'false');
    }
    var pg = $('#zsPage');
    if (pg) pg.classList.toggle('no-pinyin', !(isZh && state.showPinyin));
  }

  /** 쪽 안에 글과 삽화가 다 들어오도록 글자 크기를 맞춘다 (긴 문단 쪽은 글자가 작아진다) */
  function fitText() {
    var text = $('#zsText');
    var page = $('#zsPage');
    var ko = $('#zsKo');
    if (!text || !page || !state.book) return;
    var isCover = page.classList.contains('is-cover');
    var narrow = root.matchMedia && root.matchMedia('(max-width: 430px)').matches;
    var size = isCover ? (narrow ? 34 : 40) : (state.book.lang === 'zh' ? (narrow ? 28 : 30) : (narrow ? 28 : 30));
    var min = 11;
    text.style.fontSize = size + 'px';
    if (ko) ko.style.fontSize = '';
    var guard = 60;
    while (guard-- > 0 && size > min && page.scrollHeight > page.clientHeight + 1) {
      size -= 1;
      text.style.fontSize = size + 'px';
    }
    // 한국어 뜻 줄(.zs-ko) — 긴 문단이면 뜻 글자를 13~14px에서 10.5px까지 줄여 쪽 넘침을 막는다
    if (ko && !ko.hidden) {
      var ks = narrow ? 13 : 14;
      while (ks > 10.5 && page.scrollHeight > page.clientHeight) {
        ks -= 0.5;
        ko.style.fontSize = ks + 'px';
      }
      // 뜻 줄을 줄여도 넘치면 원어 글자를 더 줄인다
      guard = 60;
      while (guard-- > 0 && size > min && page.scrollHeight > page.clientHeight) {
        size -= 1;
        text.style.fontSize = size + 'px';
      }
    }
  }

  function updateNav() {
    var n = pages().length;
    var atStart = state.pageIndex <= 0;
    var atEnd = state.pageIndex >= n - 1;
    ['#zsPrev', '#zsPrevEdge'].forEach(function (sel) { var b = $(sel); if (b) b.disabled = atStart; });
    ['#zsNext', '#zsNextEdge'].forEach(function (sel) { var b = $(sel); if (b) b.disabled = atEnd; });
    var counter = $('#zsCounter');
    if (counter) {
      var cnt = n ? (state.pageIndex + 1) + ' / ' + n : '0 / 0';
      if (state.book && isTtsBook(state.book)) cnt += ' · TTS';
      counter.textContent = cnt;
    }
    var bar = $('#zsProgressBar');
    if (bar) bar.style.width = n ? Math.round((state.pageIndex + 1) / n * 100) + '%' : '0%';
  }

  function preloadNext() {
    var nxt = pages()[state.pageIndex + 1];
    if (nxt && nxt.img) {
      try { var im = new Image(); im.src = nxt.img; } catch (e) { /* */ }
    }
  }

  function renderPage(dir, opts) {
    var book = state.book;
    if (!book) return;
    var page = currentPage();
    if (!page) return;
    var o = opts || {};
    // v35: 쪽이 바뀌면 멈춘 자리(커서)·뜻 시트를 정리한다
    if (state.cursor && state.cursor.key && state.cursor.key !== pageKey()) resetCursor();
    if (state.sheetOpen) closeSentenceSheet();
    var m = langMeta(book.lang);
    var ov = overlayEl();
    var pg = $('#zsPage');
    var fig = $('#zsFigure');
    var img = $('#zsImg');
    var text = $('#zsText');
    var credit = $('#zsCredit');
    if (ov) {
      if (book.accent) ov.style.setProperty('--zs-accent', book.accent);
      if (book.accentSoft) ov.style.setProperty('--zs-accent-soft', book.accentSoft);
    }
    var series = $('#zsSeries');
    if (series) {
      series.textContent = m.emoji + ' ' + m.series + ' · ' + (book.levelLabel || 'L1') +
        (book.titleKo && book.titleKo !== book.title ? ' · ' + book.titleKo : '');
    }
    var title = $('#zsTitle');
    if (title) {
      title.textContent = book.title || '';
      title.setAttribute('lang', m.htmlLang);
    }
    // 쪽 그림
    if (fig && img) {
      fig.hidden = false;
      if (img.getAttribute('src') !== page.img) img.setAttribute('src', page.img || '');
      img.setAttribute('alt', '《' + (book.title || '') + '》 ' + page.n + '쪽 삽화');
    }
    // 쪽 글 — 표지(첫 쪽)는 제목이라 크게
    if (text) {
      if (pg) pg.classList.toggle('is-cover', page.kind === 'cover');
      text.className = 'zs-text' + (page.kind === 'cover' ? ' is-cover' : '');
      text.style.fontSize = '';
      text.innerHTML = pageTextHtml(book, page);
      text.setAttribute('lang', m.htmlLang);
    }
    if (credit) {
      if (book.lang === 'ko') {
        credit.hidden = false;
        credit.innerHTML = creditHtml(book);
      } else {
        // 외국어판은 크레딧 줄을 숨긴다 (크레딧은 한국어판에 있고, 그 자리에 한국어 뜻이 온다)
        credit.hidden = true;
        credit.innerHTML = '';
      }
    }
    updateKoLine();
    if (pg) {
      pg.classList.remove('zs-turn-next', 'zs-turn-prev');
      if (dir === 'next' || dir === 'prev') {
        // 다음 프레임에 애니메이션을 다시 붙인다
        void pg.offsetWidth;
        pg.classList.add(dir === 'next' ? 'zs-turn-next' : 'zs-turn-prev');
      }
    }
    syncPinyinBtn();
    syncPlayBtn();
    updateNav();
    fitText();
    preloadNext();
    if (o.autoplay) playPageAudio(false);
  }

  /* ------------------------------------------------------------ 원음/TTS */
  function audioEl() {
    if (state.audio) return state.audio;
    var a = new Audio();
    a.preload = 'auto';
    try { a.setAttribute('playsinline', ''); } catch (e) { /* */ }
    a.addEventListener('playing', function () {
      state.playing = true;
      state.loading = false;
      syncPlayBtn();
    });
    a.addEventListener('pause', function () {
      if (!state.playing) { syncPlayBtn(); return; }
      // src 를 바꾸면 pause 가 먼저 온다 — 그때는 playing 플래그를 유지한다
      if (a.ended) { state.playing = false; state.loading = false; syncPlayBtn(); }
    });
    // v35: 재생 중 자리를 기억한다 (멈췄을 때 이어 듣기·« 되감기의 기준)
    a.addEventListener('timeupdate', function () {
      var pg = currentPage();
      if (!pg || !pg.audio || a.getAttribute('src') !== pg.audio) return;
      if (a.seeking) return; // v36: 시크 중 옛 위치로 하이라이트하지 않는다
      var ct = Number(a.currentTime) || 0;
      // v36: 문장 듣기([start, end] 조각) 중 — 끝에 닿으면 멈춘다
      if (state.segment) {
        if (ct >= state.segment.end - 0.02) finishSentenceSegment();
        else paintNativeTime(ct, 'is-speaking');
        return;
      }
      if (!state.playing) return;
      // v35: 재생 중 자리를 기억한다 (멈췄을 때 이어 듣기·« 되감기의 기준)
      setCursor({ audioTime: ct });
      // v36: 문장 타임스탬프가 있으면 지금 읽는 문장에 하이라이트
      paintNativeTime(ct, 'is-speaking');
    });
    a.addEventListener('ended', onAudioEnded);
    a.addEventListener('error', function () {
      state.playing = false;
      state.loading = false;
      syncPlayBtn();
    });
    state.audio = a;
    return a;
  }

  function stopTts() {
    if (root.EunseoTTS && typeof root.EunseoTTS.stop === 'function') root.EunseoTTS.stop();
    else if (root.speechSynthesis) { try { root.speechSynthesis.cancel(); } catch (e) { /* */ } }
  }

  function stopAudio(savePosition) {
    var a = state.audio;
    // v35: 원음을 멈추기 직전 자리를 기억한다 (끝까지 들은 뒤·쪽을 넘기기 전에는 저장하지 않는다)
    if (savePosition !== false && a && state.playing && !a.ended) {
      var pg = currentPage();
      if (pg && pg.audio && a.getAttribute('src') === pg.audio) setCursor({ audioTime: Number(a.currentTime) || 0 });
    }
    state.segment = null;
    state.playing = false;
    state.loading = false;
    state.playSeq += 1;
    if (a) { try { a.pause(); } catch (e) { /* */ } }
    if (state.ttsActive) { state.ttsActive = false; stopTts(); }
    state.ttsIdx = -1;
    clearSentenceMarks();
    syncPlayBtn();
  }

  /* ------------------------------------------- v35: TTS 문장 하나씩 읽기 */
  /** idx 번째 문장부터 읽는다 — 끝나면 다음 문장, 마지막 문장이면 다음 쪽으로 */
  function speakSentenceAt(idx) {
    var book = state.book;
    var page = currentPage();
    var list = state.sentences || [];
    if (!book || !page || !state.ttsActive) return;
    if (idx < 0) idx = 0;
    if (idx >= list.length) { finishTtsPage(); return; }
    var api = root.EunseoTTS;
    if (!root.speechSynthesis || !(api && typeof api.speak === 'function')) {
      state.ttsActive = false; state.playing = false; state.loading = false; state.ttsIdx = -1;
      syncPlayBtn();
      toast('이 브라우저에서는 읽어 주기를 쓸 수 없어요', true);
      return;
    }
    state.ttsIdx = idx;
    setCursor({ sentIdx: idx });
    state.playSeq += 1;
    var seq = state.playSeq;
    state.playing = true;
    state.loading = false;
    paintSentence(idx, 'is-speaking');
    syncPlayBtn();
    var started = api.speak(list[idx], speechLangOf(book), TTS_RATE, {
      onend: function () {
        if (seq !== state.playSeq || !state.ttsActive) return;
        if (idx + 1 < list.length) speakSentenceAt(idx + 1);
        else finishTtsPage();
      },
      onerror: function () {
        if (seq !== state.playSeq) return;
        state.ttsActive = false;
        state.ttsIdx = -1;
        state.playing = false;
        state.loading = false;
        clearSentenceMarks();
        syncPlayBtn();
      }
    });
    if (!started) {
      state.ttsActive = false;
      state.ttsIdx = -1;
      state.playing = false;
      clearSentenceMarks();
      syncPlayBtn();
    }
  }

  function finishTtsPage() {
    state.ttsActive = false;
    state.ttsIdx = -1;
    state.playing = false;
    state.loading = false;
    clearSentenceMarks();
    resetCursor();
    syncPlayBtn();
    onAudioEnded();
  }

  /** 원어민 원음이 없는 쪽(러시아어) — 기기 음성(TTS · ru-RU)으로 문장 하나씩 읽고, 끝나면 다음 쪽으로
     resumeFromCursor 가 true 면 멈춘 문장(pausedSentenceIdx)부터 다시 읽는다 */
  function playPageTts(resumeFromCursor) {
    var book = state.book;
    var page = currentPage();
    if (!book || !page) return;
    var text = String(page.text || '').trim();
    if (!text) return;
    if (!(state.sentences && state.sentences.length)) {
      state.sentences = splitPageSentences(text).filter(function (p) { return p.kind === 'sent'; }).map(function (p) { return p.text; });
    }
    if (!state.sentences.length) return;
    var api = root.EunseoTTS;
    if (!root.speechSynthesis || !(api && typeof api.speak === 'function')) {
      state.playing = false; state.loading = false; syncPlayBtn();
      toast('이 브라우저에서는 읽어 주기를 쓸 수 없어요', true);
      return;
    }
    var cur = cursorForPage();
    var start = (resumeFromCursor !== false && cur) ? Math.max(0, Math.min(state.sentences.length - 1, cur.sentIdx || 0)) : 0;
    state.playSeq += 1;
    state.ttsActive = true;
    state.ttsIdx = -1;
    state.playing = true;
    state.loading = false;
    speakSentenceAt(start);
  }

  /* --------------------------------------------- v35: 원음 시크(iOS 안전)
     iOS Safari 는 pause → currentTime → seeked(또는 짧은 타임아웃) → play 순서로 해야 시크가 먹는다 */
  function nativePlayNow(a, seq) {
    if (seq !== state.playSeq) return;
    var p;
    try { p = a.play(); } catch (e) {
      if (seq === state.playSeq) { state.playing = false; state.loading = false; syncPlayBtn(); }
      return;
    }
    if (p && p.catch) {
      p.catch(function () {
        if (seq !== state.playSeq) return;
        state.playing = false; state.loading = false; syncPlayBtn();
      });
    }
  }

  function seekNative(a, target, seq, andPlay) {
    if (seq !== state.playSeq) return;
    target = Math.max(0, Number(target) || 0);
    if (a.readyState < 1) {
      // 아직 메타데이터 전 — 준비되면 다시 시도하고, 늦으면 그냥 재생부터 한다
      var onMeta = function () {
        a.removeEventListener('loadedmetadata', onMeta);
        a.removeEventListener('canplay', onMeta);
        if (seq === state.playSeq) seekNative(a, target, seq, andPlay);
      };
      a.addEventListener('loadedmetadata', onMeta);
      a.addEventListener('canplay', onMeta);
      root.setTimeout(function () {
        a.removeEventListener('loadedmetadata', onMeta);
        a.removeEventListener('canplay', onMeta);
        if (seq === state.playSeq && andPlay) nativePlayNow(a, seq);
      }, 1800);
      return;
    }
    var go = function () { if (seq === state.playSeq && andPlay) nativePlayNow(a, seq); };
    if (Math.abs((Number(a.currentTime) || 0) - target) < 0.05) { go(); return; }
    try { a.pause(); } catch (e) { /* */ }
    var done = false;
    var finish = function () {
      if (done) return;
      done = true;
      root.clearTimeout(timer);
      a.removeEventListener('seeked', finish);
      go();
    };
    var timer = root.setTimeout(finish, 450);
    a.addEventListener('seeked', finish);
    try { a.currentTime = target; } catch (e) { finish(); }
  }

  /** restart !== false 이고 멈춘 자리가 있으면 Math.max(0, 멈춘 자리 - 1.2초)로 되감아 이어 듣는다 */
  function playPageAudio(restart) {
    var page = currentPage();
    if (!page) return;
    if (!page.audio) { playPageTts(restart); return; }
    if (state.ttsActive) { state.ttsActive = false; stopTts(); }
    state.ttsIdx = -1;
    state.segment = null;
    clearSentenceMarks();
    var a = audioEl();
    var same = a.getAttribute('src') === page.audio;
    var cur = cursorForPage();
    var target = (restart !== false && cur && cur.audioTime > 0) ? Math.max(0, cur.audioTime - RESUME_REWIND) : 0;
    if (!same) {
      try { a.setAttribute('src', page.audio); a.load(); } catch (e) { /* */ }
    }
    state.playSeq += 1;
    var seq = state.playSeq;
    state.playing = true;
    state.loading = true;
    paintNativeTime(target, 'is-speaking'); // v36: 시작 자리의 문장을 바로 표시
    syncPlayBtn();
    if (target > 0) {
      seekNative(a, target, seq, true);
      return;
    }
    if (same) { try { a.currentTime = 0; } catch (e) { /* */ } }
    nativePlayNow(a, seq);
  }

  /* ------------------------------------ v36: 문장 듣기 · 여기부터 듣기 (MP3 타임스탬프)
     · 문장 듣기: 그 문장의 [start, end] 구간만 재생하고 end 에서 멈춘다.
     · 여기부터 듣기: start 로 시크해 이어서 재생한다 (끝나면 다음 쪽). */
  function audioForPage(page) {
    var a = audioEl();
    if (a.getAttribute('src') !== page.audio) {
      try { a.setAttribute('src', page.audio); a.load(); } catch (e) { /* */ }
    }
    return a;
  }
  function playSentenceSegment(idx) {
    var page = currentPage();
    var tim = sentenceTiming(idx);
    if (!page || !page.audio || !tim) return;
    if (state.ttsActive) { state.ttsActive = false; stopTts(); }
    state.ttsIdx = -1;
    var a = audioForPage(page);
    state.playSeq += 1;
    var seq = state.playSeq;
    state.segment = { idx: idx, start: tim.start, end: tim.end };
    state.playing = true;
    state.loading = true;
    clearSentenceMarks();
    paintSentence(idx, 'is-speaking');
    syncPlayBtn();
    seekNative(a, tim.start, seq, true);
  }
  function finishSentenceSegment() {
    var seg = state.segment;
    if (!seg) return;
    state.segment = null;
    state.playSeq += 1;
    var a = state.audio;
    state.playing = false;
    state.loading = false;
    if (a) { try { a.pause(); } catch (e) { /* */ } }
    setCursor({ audioTime: seg.end });
    paintNativeTime(seg.end, 'is-paused');
    syncPlayBtn();
  }
  function playFromSentenceTiming(idx) {
    var page = currentPage();
    var tim = sentenceTiming(idx);
    if (!page || !page.audio || !tim) return;
    if (state.ttsActive) { state.ttsActive = false; stopTts(); }
    state.ttsIdx = -1;
    state.segment = null;
    var a = audioForPage(page);
    state.playSeq += 1;
    var seq = state.playSeq;
    state.playing = true;
    state.loading = true;
    setCursor({ audioTime: tim.start });
    clearSentenceMarks();
    paintSentence(idx, 'is-speaking');
    syncPlayBtn();
    seekNative(a, tim.start, seq, true);
  }

  /** 일시정지 — 지금 자리(MP3 초 / TTS 문장)를 커서에 남기고 멈춘다 */
  function pausePlayback() {
    var page = currentPage();
    if (!page) return;
    if (!page.audio) {
      var idx = state.ttsIdx >= 0 ? state.ttsIdx : (cursorForPage() ? state.cursor.sentIdx : 0);
      stopAudio();
      setCursor({ sentIdx: idx });
      paintSentence(idx, 'is-paused');
      syncPlayBtn();
      return;
    }
    stopAudio();
    // v36: MP3 도 멈춘 자리의 문장에 is-paused 표시를 남긴다 (타임스탬프가 있을 때)
    var cur = cursorForPage();
    if (cur && cur.audioTime > 0) paintNativeTime(cur.audioTime, 'is-paused');
  }

  function togglePlay() {
    var page = currentPage();
    if (!page) return;
    var hasText = Boolean(page.text && String(page.text).trim());
    if (!page.audio && !hasText) return;
    if (state.playing) { pausePlayback(); return; }
    playPageAudio(true);
  }

  /** 도크의 « 버튼 — MP3 는 5초 뒤로, TTS 는 이전 문장으로 (재생 중이면 그대로 이어서, 멈췄으면 그 자리에) */
  function rewindPlayback() {
    var page = currentPage();
    if (!page) return;
    if (Date.now() - state.lastSwipeAt < 400) return;
    if (!page.audio) {
      // TTS — 이전 문장으로
      var base = (state.playing && state.ttsIdx >= 0) ? state.ttsIdx : (cursorForPage() ? state.cursor.sentIdx : 0);
      var targetIdx = Math.max(0, base - 1);
      if (state.playing) {
        if (!state.ttsActive) { playPageTts(true); return; }
        speakSentenceAt(targetIdx);
      } else {
        setCursor({ sentIdx: targetIdx });
        paintSentence(targetIdx, 'is-paused');
      }
      return;
    }
    // 원음(MP3) — 5초 뒤로
    state.segment = null;
    var a = audioEl();
    var same = a.getAttribute('src') === page.audio;
    var cur = cursorForPage();
    var now = (same && state.audio) ? (Number(a.currentTime) || 0) : (cur ? cur.audioTime : 0);
    var targetT = Math.max(0, now - REWIND_STEP);
    if (state.playing) {
      state.playSeq += 1;
      var seq = state.playSeq;
      if (same) {
        paintNativeTime(targetT, 'is-speaking'); // v36: 되감은 자리 문장으로 바로 옮긴다
        seekNative(a, targetT, seq, true);
        return;
      }
      playPageAudio(true);
      return;
    }
    if (same && a.readyState >= 1) { try { a.pause(); a.currentTime = targetT; } catch (e) { /* */ } }
    setCursor({ audioTime: targetT });
    paintNativeTime(targetT, 'is-paused'); // v36: 멈춘 채 되감아도 하이라이트가 그 자리 문장으로
  }

  function onAudioEnded() {
    if (state.segment) { finishSentenceSegment(); return; }
    state.playing = false;
    state.loading = false;
    resetCursor();
    syncPlayBtn();
    if (!state.open) return;
    if (state.pageIndex < pages().length - 1) goNext();
  }

  /* ----------------------------------------------------------- 쪽 넘기기 */
  function goTo(idx, dir) {
    var n = pages().length;
    if (!n) return;
    idx = Math.max(0, Math.min(n - 1, idx));
    if (idx === state.pageIndex && dir) { /* 같은 쪽 */ }
    stopAudio();
    state.pageIndex = idx;
    renderPage(dir || '', { autoplay: false });
  }

  function goNext() {
    if (state.pageIndex >= pages().length - 1) return;
    stopAudio();
    state.pageIndex += 1;
    renderPage('next', { autoplay: true });
  }

  function goPrev() {
    if (state.pageIndex <= 0) return;
    stopAudio();
    state.pageIndex -= 1;
    renderPage('prev', { autoplay: true });
  }

  /* ------------------------------------------------- v35: 문장 뜻 바텀시트
     · 문장(.zs-sent)을 누르면 열린다 (챕터북 해석 시트와 같은 모양·같은 클래스를 쓴다).
     · 한국어판에 같은 쪽이 있고 문장 수가 같으면 → 그 문장의 한국어 뜻을 바로(한국어판).
     · 다르면 → ZhReader.translateSentenceDetail(제미나이 키 또는 무료 번역) → 막히면 이 쪽 한국어 뜻.
     · 낱말 칩을 누르면 내장 사전(zh·ru·es·de)·캐시·제미나이로 낱말 뜻을 보여 준다. */
  var ZS_SPEAKER_SVG = '<svg class="cb-ico" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><path d="M3 9v6h4l5 4V5L7 9H3z"/><path d="M15.5 8.5a5 5 0 0 1 0 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M18 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';

  function closeSentenceSheet() {
    if (!state.sheetOpen) return;
    state.sheetOpen = false;
    state.sheetToken += 1;
    state.sheetWord = null;
    state.sheetWords = [];
    if (state.sheetSpeak) { state.sheetSpeak = false; stopTts(); }
    // v36: 시트에서 띄운 문장 듣기(MP3 조각)가 아직 재생 중이면 멈춘다
    if (state.segment) stopAudio();
    var sh = $('#zsSheet');
    if (sh) sh.hidden = true;
    var bk = $('#zsSheetBackdrop');
    if (bk) bk.hidden = true;
    $$('#zsText .zs-sent.is-picked, #zsText .zs-w.is-picked').forEach(function (el) { el.classList.remove('is-picked'); });
    // 멈춰 둔 자리가 있으면 그 문장에 다시 표시를 단다 (TTS = 문장 번호 · MP3 타임스탬프 = 재생 위치)
    if (!state.playing) {
      var pg = currentPage();
      var cur = cursorForPage();
      if (pg && cur) {
        if (!pg.audio) paintSentence(cur.sentIdx, 'is-paused');
        else if (cur.audioTime > 0) paintNativeTime(cur.audioTime, 'is-paused');
      }
    }
    clearTextSelection();
  }

  /* ------------------------------------------------- v37: 낱말 단어장 (localStorage)
     · 본문에서 누른 낱말을 '+ 단어장에 추가'로 담는다 (eunseo-wordbook-v1).
     · 담은 낱말은 선반·단어 카드의 '📒 단어장'에서 보고, 발음을 듣거나 뺄 수 있다. */
  var LS_WORDBOOK = 'eunseo-wordbook-v1';

  function readWordbook() {
    try {
      var list = JSON.parse(root.localStorage.getItem(LS_WORDBOOK) || '[]');
      return Array.isArray(list) ? list.filter(function (w) { return w && w.word; }) : [];
    } catch (e) { return []; }
  }
  function writeWordbook(list) {
    try { root.localStorage.setItem(LS_WORDBOOK, JSON.stringify(list)); } catch (e) { /* 저장 공간 없음 */ }
  }
  function wordbookKey(lang, word) { return String(lang || '') + '|' + String(word || '').toLowerCase(); }
  function wordbookFind(list, lang, word) {
    var k = wordbookKey(lang, word);
    for (var i = 0; i < list.length; i += 1) if (wordbookKey(list[i].lang, list[i].word) === k) return i;
    return -1;
  }
  function syncWordbookBadges() {
    var n = String(readWordbook().length);
    $$('[data-zs-wb-count]').forEach(function (el) { el.textContent = n; });
  }
  /** 단어 카드의 '+ 단어장에 추가' 버튼 — 고른 낱말이 이미 담겨 있으면 '✓ 단어장에 추가됨' */
  function syncSheetAddBtn() {
    var btn = $('#zsSheetAdd');
    if (!btn) return;
    var w = state.sheetWord;
    if (!w) { btn.hidden = true; return; }
    btn.hidden = false;
    var saved = wordbookFind(readWordbook(), w.lang, w.word) >= 0;
    btn.classList.toggle('is-on', saved);
    btn.setAttribute('aria-pressed', saved ? 'true' : 'false');
    btn.disabled = Boolean(w.loading);
    btn.textContent = saved ? '✓ 단어장에 추가됨' : '+ 단어장에 추가';
  }

  /* v38: 단어 카드 — 본문에서 누른 '그 단어 하나'만 담는다.
     · 칩 목록·문장 인용은 두지 않는다. 단어가 없는 곳(한국어·일본어 등)은 듣기 버튼만 보인다.
     · 뜻은 ZhReader.lookupWord(기기 캐시 → 내장 사전 → 제미나이)로 찾는다. */
  function wordCardHtml() {
    return '<div class="zs-word-card" id="zsSheetWordCard">' +
      '<div class="zs-word-main">' +
        '<span class="zs-word-big" id="zsSheetWordBig"></span>' +
        '<span class="zs-word-read" id="zsSheetWordRead" hidden></span>' +
      '</div>' +
      '<p class="zs-word-out zs-word-mean" id="zsSheetWordOut"></p>' +
      '<div class="zs-word-tools">' +
        '<button type="button" class="zs-word-say" id="zsSheetWordSay">' + ZS_SPEAKER_SVG + '<span>단어 듣기</span></button>' +
        '<button type="button" class="zs-word-add" id="zsSheetAdd" aria-pressed="false" disabled>+ 단어장에 추가</button>' +
      '</div>' +
    '</div>';
  }

  /* v38: 시트 열기 — wordInfo({ word, reading, el })가 있으면 그 단어 카드 하나만,
     없으면(한국어·일본어처럼 낱말이 없는 쪽) 문장 듣기 버튼만 보여 준다. */
  function openWordSheet(idx, wEl) {
    if (!wEl) return;
    var word = String(wEl.getAttribute('data-zs-w') || wEl.textContent || '').trim();
    if (!word) return;
    openSentenceSheet(idx, { word: word, reading: wEl.getAttribute('data-zs-py') || '', el: wEl });
  }

  /** v38: 낱말이 아닌 곳(문장부호·빈칸)을 눌렀을 때 그 문장에서 가장 가까운 낱말(.zs-w) */
  function nearestWordEl(sentEl, x, y) {
    var list = $$('.zs-w', sentEl);
    if (!list.length) return null;
    if (typeof x !== 'number' || typeof y !== 'number') return list[0];
    var best = null, bestD = Infinity;
    list.forEach(function (el) {
      var r = el.getBoundingClientRect();
      if (!r.width && !r.height) return;
      var dx = x < r.left ? r.left - x : (x > r.right ? x - r.right : 0);
      var dy = y < r.top ? r.top - y : (y > r.bottom ? y - r.bottom : 0);
      var d = dx * dx + dy * dy;
      if (d < bestD) { bestD = d; best = el; }
    });
    return best || list[0];
  }

  function openSentenceSheet(idx, wordInfo) {
    var book = state.book, page = currentPage();
    if (!book || !page) return;
    var sentence = (state.sentences || [])[idx];
    if (!sentence) return;
    var sh = $('#zsSheet'), bk = $('#zsSheetBackdrop');
    if (!sh) return;
    if (state.playing) pausePlayback(); // 읽어 주는 중이면 잠깐 멈춰 둔다 (자리는 기억)
    state.sheetOpen = true;
    state.sheetSpeak = false;
    state.sheetWord = null;
    state.sheetWords = [];
    var token = ++state.sheetToken;
    // 누른 자리 표시 — 단어를 누르면 그 단어만, 아니면 문장 전체
    $$('#zsText .zs-w.is-picked').forEach(function (el) { el.classList.remove('is-picked'); });
    var word = (wordInfo && wordInfo.word) ? String(wordInfo.word) : '';
    var reading = (wordInfo && wordInfo.reading) ? String(wordInfo.reading) : '';
    if (word && wordInfo.el) wordInfo.el.classList.add('is-picked');
    else paintSentence(idx, 'is-picked');
    var tim = sentenceTiming(idx);
    var mp3Timed = !isTtsPage(page) && Boolean(tim);
    var m = langMeta(book.lang);
    var chap = (m.emoji ? m.emoji + ' ' : '') + (book.title || '') + ' · ' + page.n + '쪽';
    sh.innerHTML =
      '<div class="cbs-grip" aria-hidden="true"></div>' +
      '<div class="cbs-head"><div class="cbs-kicker">' + (word ? '단어' : '문장') + ' <span class="cbs-chap">' + esc(chap) + '</span></div>' +
        '<div class="cbs-head-tools">' +
          '<button type="button" class="zs-wb-link" id="zsSheetWordbook">📒 단어장 <b data-zs-wb-count>' + readWordbook().length + '</b></button>' +
          '<button type="button" class="cbs-close" id="zsSheetClose" aria-label="' + (word ? '단어 카드 닫기' : '문장 듣기 닫기') + '">✕</button>' +
        '</div></div>' +
      (word ? wordCardHtml() : '') +
      '<div class="cbs-actions">' +
        '<button type="button" class="cb-action is-primary" id="zsSheetSpeak">' + ZS_SPEAKER_SVG + '<span>문장 듣기</span></button>' +
        (isTtsPage(page) || mp3Timed ? '<button type="button" class="cb-action cbs-playfrom" id="zsSheetPlayFrom">여기부터 듣기</button>' : '') +
        '<button type="button" class="cb-action cbs-close-btn" id="zsSheetClose2">닫기</button>' +
      '</div>';
    sh.hidden = false;
    if (bk) bk.hidden = false;
    var c1 = $('#zsSheetClose'); if (c1) c1.addEventListener('click', closeSentenceSheet);
    var c2 = $('#zsSheetClose2'); if (c2) c2.addEventListener('click', closeSentenceSheet);
    var wbLink = $('#zsSheetWordbook'); if (wbLink) wbLink.addEventListener('click', openWordbook);
    var speakBtn = $('#zsSheetSpeak');
    if (speakBtn) speakBtn.addEventListener('click', function () {
      // v36: MP3 타임스탬프가 있으면 그 문장 [start, end] 구간만 원음으로 듣는다
      if (mp3Timed) { state.sheetSpeak = false; playSentenceSegment(idx); return; }
      var api = root.EunseoTTS;
      if (!root.speechSynthesis || !(api && typeof api.speak === 'function')) { toast('이 브라우저에서는 읽어 주기를 쓸 수 없어요', true); return; }
      state.sheetSpeak = true;
      api.speak(sentence, speechLangOf(book), TTS_RATE, {});
    });
    var fromBtn = $('#zsSheetPlayFrom');
    if (fromBtn) fromBtn.addEventListener('click', function () {
      // v36: MP3 타임스탬프 쪽은 그 문장 start 로 시크해 이어서 재생한다
      if (mp3Timed) { closeSentenceSheet(); playFromSentenceTiming(idx); return; }
      closeSentenceSheet();
      state.playSeq += 1;
      state.ttsActive = true;
      state.ttsIdx = -1;
      state.playing = true;
      state.loading = false;
      speakSentenceAt(idx);
    });
    /* v38: 단어 카드 채우기 — 누른 단어 하나만 크게 보여 주고 뜻을 찾는다 */
    if (word) {
      var big = $('#zsSheetWordBig'), read = $('#zsSheetWordRead'), out = $('#zsSheetWordOut');
      if (big) { big.textContent = word; big.setAttribute('lang', m.htmlLang); }
      if (read) { read.textContent = reading; read.hidden = !reading; }
      state.sheetWord = { word: word, reading: reading, meaning: '', lang: book.lang, loading: true };
      if (out) { out.classList.add('is-loading'); out.classList.remove('is-empty'); out.textContent = '뜻 찾는 중…'; }
      syncSheetAddBtn();
      var zr = root.ZhReader;
      function settleWord(ko, msg) {
        if (token !== state.sheetToken || !state.sheetWord || state.sheetWord.word !== word) return;
        state.sheetWord.meaning = ko || '';
        state.sheetWord.loading = false;
        if (out) {
          out.classList.remove('is-loading');
          out.classList.toggle('is-empty', !ko);
          out.textContent = ko || msg;
        }
        syncSheetAddBtn();
      }
      if (!zr || typeof zr.lookupWord !== 'function') {
        settleWord('', '뜻을 찾을 수 없어요');
      } else {
        zr.lookupWord(word, book.lang).then(function (ko) {
          settleWord(ko, '뜻을 찾지 못했어요');
        }).catch(function () {
          settleWord('', '뜻을 불러오지 못했어요');
        });
      }
      var wordSay = $('#zsSheetWordSay');
      if (wordSay) wordSay.addEventListener('click', function () {
        var w = state.sheetWord;
        if (!w || !w.word) return;
        var api = root.EunseoTTS;
        if (!root.speechSynthesis || !(api && typeof api.speak === 'function')) { toast('이 브라우저에서는 읽어 주기를 쓸 수 없어요', true); return; }
        state.sheetSpeak = true;
        api.speak(w.word, speechLangOf(book), TTS_RATE, {});
      });
    }
    var addBtn = $('#zsSheetAdd');
    if (addBtn) addBtn.addEventListener('click', function () {
      var w = state.sheetWord;
      if (!w || w.loading) return;
      var list = readWordbook();
      var at = wordbookFind(list, w.lang, w.word);
      if (at >= 0) {
        list.splice(at, 1); // 한 번 더 누르면 단어장에서 뺀다
      } else {
        list.unshift({
          word: w.word, reading: w.reading || '', meaning: w.meaning || '', lang: w.lang,
          bookId: book.id || '', bookTitle: book.title || '', pageIndex: state.pageIndex, pageN: page.n || 0,
          addedAt: Date.now()
        });
      }
      writeWordbook(list);
      syncWordbookBadges();
      syncSheetAddBtn();
    });
  }

  /* ------------------------------------------------- v37: 단어장 바텀시트 */
  function wordbookRowHtml(w, i) {
    var m = langMeta(w.lang);
    var pageLabel = (w.pageN || (Number(w.pageIndex) + 1)) + '쪽';
    var where = w.bookTitle ? (w.bookTitle + ' · ' + pageLabel) : pageLabel;
    return '<div class="zs-wb-row">' +
      '<div class="zs-wb-main">' +
        '<div class="zs-wb-word"><strong lang="' + esc(m.htmlLang) + '">' + esc(w.word) + '</strong>' +
          (w.reading ? ' <span class="zs-wb-py">' + esc(w.reading) + '</span>' : '') + '</div>' +
        (w.meaning ? '<div class="zs-wb-mean">' + esc(w.meaning) + '</div>' : '') +
        '<div class="zs-wb-src">' + esc((m.emoji ? m.emoji + ' ' : '') + where) + '</div>' +
      '</div>' +
      '<button type="button" class="zs-wb-say" data-zs-wb-say="' + i + '" aria-label="' + esc(w.word) + ' 발음 듣기">' + ZS_SPEAKER_SVG + '</button>' +
      '<button type="button" class="zs-wb-del" data-zs-wb-del="' + i + '" aria-label="' + esc(w.word) + ' 단어장에서 빼기">✕</button>' +
    '</div>';
  }

  function renderWordbookSheet() {
    var sh = $('#zsWordbookSheet');
    if (!sh) return;
    var list = readWordbook();
    sh.innerHTML =
      '<div class="cbs-grip" aria-hidden="true"></div>' +
      '<div class="cbs-head"><div class="cbs-kicker">📒 단어장 <span class="cbs-chap">' + (list.length ? list.length + '개' : '아직 비었어요') + '</span></div>' +
        '<button type="button" class="cbs-close" id="zsWbClose" aria-label="단어장 닫기">✕</button></div>' +
      (list.length
        ? '<div class="zs-wb-list" id="zsWbList">' + list.map(wordbookRowHtml).join('') + '</div>'
        : '<p class="zs-wb-empty">아직 담은 낱말이 없어요.<br />페어링 읽기 본문에서 낱말을 누르고 <b>+ 단어장에 추가</b>를 눌러 보세요.</p>');
    sh.scrollTop = 0;
  }

  function openWordbook() {
    var sh = $('#zsWordbookSheet'), bk = $('#zsWordbookBackdrop');
    if (!sh) return;
    if (state.sheetOpen) closeSentenceSheet();
    state.wbOpen = true;
    renderWordbookSheet();
    sh.hidden = false;
    if (bk) bk.hidden = false;
  }

  function closeWordbook() {
    if (!state.wbOpen) return;
    state.wbOpen = false;
    var sh = $('#zsWordbookSheet'); if (sh) sh.hidden = true;
    var bk = $('#zsWordbookBackdrop'); if (bk) bk.hidden = true;
    if (state.wbSpeak) { state.wbSpeak = false; stopTts(); }
  }

  function onWordbookSheetClick(e) {
    var t = e.target;
    if (t && t.closest && t.closest('#zsWbClose')) { closeWordbook(); return; }
    var del = t && t.closest ? t.closest('[data-zs-wb-del]') : null;
    if (del) {
      var list = readWordbook();
      var d = Number(del.getAttribute('data-zs-wb-del'));
      if (list[d]) { list.splice(d, 1); writeWordbook(list); syncWordbookBadges(); }
      renderWordbookSheet();
      return;
    }
    var say = t && t.closest ? t.closest('[data-zs-wb-say]') : null;
    if (say) {
      var it = readWordbook()[Number(say.getAttribute('data-zs-wb-say'))];
      if (it) speakWordbookWord(it);
    }
  }

  function speakWordbookWord(w) {
    var api = root.EunseoTTS;
    if (!root.speechSynthesis || !(api && typeof api.speak === 'function')) return;
    var m = fixedMeta(w.lang);
    state.wbSpeak = true;
    api.speak(w.word, (m && m.htmlLang) || 'ko', TTS_RATE, {
      onend: function () { state.wbSpeak = false; },
      onerror: function () { state.wbSpeak = false; }
    });
  }

  /* ---------------------------------------------------------- 열기/닫기 */
  function openBook(id) {
    if (!id) return;
    var ov = overlayEl();
    if (!ov) return;
    closeSentenceSheet();
    closeWordbook();
    state.token += 1;
    var token = state.token;
    state.open = true;
    state.book = null;
    state.koBook = null;
    state.pageIndex = 0;
    resetCursor();
    stopAudio();
    ov.hidden = false;
    ov.setAttribute('aria-hidden', 'false');
    doc.body.classList.add('zs-open');
    setLoading('페어링 읽기를 펼치는 중…');
    syncPinyinBtn();
    updateNav();
    loadBook(id).then(function (book) {
      if (token !== state.token || !state.open) return;
      state.book = book;
      state.pageIndex = 0;
      state.koBook = null;
      state.tsIndex = null;
      renderPage('', { autoplay: false });
      // v36: 문장 타임스탬프(있으면)를 지연 로딩 — 받는 동안에도 책은 바로 쓴다
      loadTsIndex(book.lang).then(function (ts) {
        if (token !== state.token || !state.open || state.book !== book) return;
        state.tsIndex = ts;
        if (ts && state.playing && state.audio && !state.segment) {
          var pgNow = currentPage();
          if (pgNow && pgNow.audio) paintNativeTime(Number(state.audio.currentTime) || 0, 'is-speaking');
        }
      });
      if (book.lang !== 'ko') {
        loadKoBook(sourceIdOf(book)).then(function (koBook) {
          if (token !== state.token || !state.open || state.book !== book) return;
          state.koBook = koBook;
          updateKoLine();
          fitText();
        });
      }
    }).catch(function () {
      if (token !== state.token) return;
      setLoading('페어링 읽기를 불러오지 못했어요. 인터넷 연결을 확인해 주세요.', true, function () { openBook(id); });
    });
  }

  function closeBook() {
    if (!state.open) return;
    closeSentenceSheet();
    closeWordbook();
    state.token += 1;
    state.open = false;
    stopAudio();
    resetCursor();
    state.book = null;
    state.koBook = null;
    state.tsIndex = null;
    var ov = overlayEl();
    if (ov) { ov.hidden = true; ov.setAttribute('aria-hidden', 'true'); }
    doc.body.classList.remove('zs-open');
  }

  /* ----------------------------------------------------------- 언어 칩 */
  /** 라이브러리 언어 탭에 없는 페어링 읽기 언어(일본어)를 자연스럽게 끼워 넣는다 */
  function decorateLangBar(langBox, active) {
    if (!langBox) return;
    var have = {};
    $$('.chip', langBox).forEach(function (c) { have[c.getAttribute('data-value')] = c; });
    STORY_LANGS.forEach(function (lm) {
      if (have[lm.code]) {
        if (active === lm.code) have[lm.code].classList.add('is-on');
        return;
      }
      var btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'chip' + (active === lm.code ? ' is-on' : '');
      btn.setAttribute('data-value', lm.code);
      btn.textContent = lm.emoji + ' ' + lm.label;
      // 같은 순서의 앞 언어 칩 뒤에 붙인다 (일본어 → 중국어 뒤)
      var idx = STORY_LANGS.indexOf(lm);
      var anchor = null;
      for (var j = idx - 1; j >= 0; j -= 1) {
        if (have[STORY_LANGS[j].code]) { anchor = have[STORY_LANGS[j].code]; break; }
      }
      if (anchor && anchor.parentNode === langBox) anchor.insertAdjacentElement('afterend', btn);
      else langBox.appendChild(btn);
      have[lm.code] = btn;
    });
  }

  /* ------------------------------------------------------------- 이벤트 */
  function bind() {
    var ov = overlayEl();
    if (!ov) return;

    var wrap = $('#zsStoryShelves');
    if (wrap) {
      wrap.addEventListener('click', function (e) {
        var pill = e.target.closest ? e.target.closest('[data-zs-lang-pick]') : null;
        if (pill) {
          var code = pill.getAttribute('data-zs-lang-pick');
          if (code) {
            state.shelfLang = code;
            try { root.localStorage.setItem(LS_SHELF_LANG, code); } catch (err) { /* */ }
            renderShelf();
          }
          return;
        }
        var wb = e.target.closest ? e.target.closest('[data-zs-wordbook]') : null;
        if (wb) { openWordbook(); return; }
        var open = e.target.closest ? e.target.closest('[data-zs-open]') : null;
        if (open) openBook(open.getAttribute('data-zs-open'));
      });
    }

    var close = $('#zsClose');
    if (close) close.addEventListener('click', closeBook);
    ['#zsPrev', '#zsPrevEdge'].forEach(function (sel) {
      var b = $(sel); if (b) b.addEventListener('click', goPrev);
    });
    ['#zsNext', '#zsNextEdge'].forEach(function (sel) {
      var b = $(sel); if (b) b.addEventListener('click', goNext);
    });
    var play = $('#zsPlay');
    if (play) play.addEventListener('click', togglePlay);
    // v35: « 버튼 — MP3 5초 뒤로 · TTS 이전 문장으로
    var rew = $('#zsRewind');
    if (rew) rew.addEventListener('click', rewindPlayback);
    // v35: 문장을 누르면 뜻 시트 — 쓸어 넘기기 직후에는 열지 않는다
    // v38: 본문의 낱말(.zs-w)을 누르면 그 단어 하나의 카드만 연다. 문장부호·빈칸이면 가장 가까운 낱말,
    //      그 문장에 낱말이 없으면(한국어·일본어) 문장 듣기 버튼만.
    var textBox = $('#zsText');
    if (textBox) {
      textBox.addEventListener('click', function (e) {
        var t = e.target;
        var s = t && t.closest ? t.closest('.zs-sent') : null;
        if (!s) return;
        if (Date.now() - state.lastSwipeAt < 400) return;
        var idx = Number(s.getAttribute('data-zs-sent'));
        if (isNaN(idx)) return;
        var wEl = t.closest ? t.closest('.zs-w') : null;
        if (!wEl) wEl = nearestWordEl(s, e.clientX, e.clientY);
        if (wEl) openWordSheet(idx, wEl);
        else openSentenceSheet(idx);
      });
      textBox.addEventListener('keydown', function (e) {
        if (e.key !== 'Enter') return;
        var t = e.target;
        var s = t && t.closest ? t.closest('.zs-sent') : null;
        if (!s) return;
        e.preventDefault();
        var idx = Number(s.getAttribute('data-zs-sent'));
        if (isNaN(idx)) return;
        var wEl = t.closest ? (t.closest('.zs-w') || $('.zs-w', s)) : null;
        if (wEl) openWordSheet(idx, wEl);
        else openSentenceSheet(idx);
      });
    }
    var sheetBack = $('#zsSheetBackdrop');
    if (sheetBack) sheetBack.addEventListener('click', closeSentenceSheet);
    var wbBack = $('#zsWordbookBackdrop');
    if (wbBack) wbBack.addEventListener('click', closeWordbook);
    var wbSheet = $('#zsWordbookSheet');
    if (wbSheet) wbSheet.addEventListener('click', onWordbookSheetClick);
    var py = $('#zsPinyinToggle');
    if (py) py.addEventListener('click', function () {
      state.showPinyin = !state.showPinyin;
      try { root.localStorage.setItem(LS_PINYIN, state.showPinyin ? '1' : '0'); } catch (e) { /* */ }
      syncPinyinBtn();
      fitText();
    });
    var img = $('#zsImg');
    if (img) { img.setAttribute('draggable', 'false'); img.addEventListener('click', function () {
      if (Date.now() - state.lastSwipeAt < 400) return;
      togglePlay();
    }); }

    // 옆으로 쓸어 넘기기 (쪽 넘김 = 그 쪽 원음 자동 재생)
    var stage = $('.zs-stage');
    if (stage) {
      stage.addEventListener('pointerdown', function (e) {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        state.swipe = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
      });
      stage.addEventListener('pointermove', function (e) {
        var s = state.swipe;
        if (!s || (s.id != null && e.pointerId != null && e.pointerId !== s.id)) return;
        if (Math.abs(e.clientX - s.x) > 12) s.moved = true;
      });
      var end = function (e) {
        var s = state.swipe;
        if (!s) return;
        state.swipe = null;
        if (s.id != null && e && e.pointerId != null && e.pointerId !== s.id) { state.swipe = s; return; }
        if (!e) return;
        var dx = e.clientX - s.x;
        var dy = e.clientY - s.y;
        if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy)) {
          state.lastSwipeAt = Date.now();
          if (dx < 0) goNext(); else goPrev();
        }
      };
      stage.addEventListener('pointerup', end);
      stage.addEventListener('pointercancel', function () { state.swipe = null; });
    }

    // iOS 길게 누르기 기본 선택·콜아웃 메뉴를 막는다 (본문은 user-select: none)
    ov.addEventListener('contextmenu', function (e) {
      e.preventDefault();
      clearTextSelection();
    });
    ov.addEventListener('selectstart', function (e) { e.preventDefault(); });

    doc.addEventListener('keydown', function (e) {
      if (state.wbOpen) {
        if (e.key === 'Escape') { closeWordbook(); e.preventDefault(); }
        return;
      }
      if (!state.open || ov.hidden) return;
      if (state.sheetOpen) {
        if (e.key === 'Escape') { closeSentenceSheet(); e.preventDefault(); }
        return;
      }
      if (e.key === 'Escape') { closeBook(); e.preventDefault(); return; }
      if (e.key === 'ArrowLeft') { goPrev(); e.preventDefault(); }
      else if (e.key === 'ArrowRight') { goNext(); e.preventDefault(); }
      else if (e.key === ' ') { togglePlay(); e.preventDefault(); }
    });

    root.addEventListener('resize', function () {
      root.clearTimeout(state.resizeTimer);
      state.resizeTimer = root.setTimeout(function () { if (state.open) fitText(); }, 120);
    });
  }

  /** 일본어처럼 선반만 있는 언어 탭이면, 인덱스가 온 뒤 안내 문구의 편 수를 채우려고 라이브러리를 다시 그린다 */
  function refreshStoryOnlyLang() {
    var st = root.__eunseo && root.__eunseo.state;
    if (!st || !st.langFilter || st.langFilter === 'all') return;
    if (!fixedMeta(st.langFilter)) return;
    var langs = (st.data && st.data.languages) || [];
    for (var i = 0; i < langs.length; i += 1) if (langs[i].code === st.langFilter) return;
    if (root.__eunseo && typeof root.__eunseo.renderLibrary === 'function') root.__eunseo.renderLibrary();
  }

  function init() {
    if (!doc.getElementById('zsReader')) return;
    try {
      var v = root.localStorage.getItem(LS_PINYIN);
      if (v === '0') state.showPinyin = false;
      var sl = root.localStorage.getItem(LS_SHELF_LANG);
      if (sl && fixedMeta(sl)) state.shelfLang = sl;
    } catch (e) { /* */ }
    bind();
    loadIndex().then(function () { renderShelf(); refreshStoryOnlyLang(); }).catch(function () { renderShelf(); });
  }

  if (typeof doc !== 'undefined') {
    if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', init);
    else init();
  }

  root.Storybooks = {
    state: state,
    open: openBook,
    close: closeBook,
    renderShelf: renderShelf,
    loadIndex: loadIndex,
    decorateLangBar: decorateLangBar,
    rewind: rewindPlayback,
    openSentenceSheet: openSentenceSheet,
    closeSentenceSheet: closeSentenceSheet,
    openWordbook: openWordbook,
    closeWordbook: closeWordbook,
    splitPageSentences: splitPageSentences,
    hasLang: function (code) { return Boolean(fixedMeta(code)); },
    langCodes: function () { return STORY_LANGS.map(function (l) { return l.code; }); }
  };
})(typeof window !== 'undefined' ? window : globalThis);
