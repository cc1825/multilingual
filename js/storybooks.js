/* 은서의 다국어 놀이터 — 7개국어 삽화 그림 이야기 (Global-ASP Storybooks)
 *
 * · 라이브러리 언어 탭(한국어·중국어·일본어·스페인어·프랑스어·독일어·러시아어)에 맞춰
 *   그 언어의 '그림 이야기' 선반을 띄운다 (191편 = 6개 언어 × 29편 + 러시아어 17편, CC BY 3.0/4.0)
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
    { code: 'ko', label: '한국어', emoji: '🇰🇷', series: '한국어 그림 이야기', htmlLang: 'ko', accent: '#e8930c', soft: '#fff4e0' },
    { code: 'zh', label: '중국어', emoji: '🇨🇳', series: '중국어 그림 이야기', htmlLang: 'zh-CN', accent: '#c0503a', soft: '#fbe9e3' },
    { code: 'ja', label: '일본어', emoji: '🇯🇵', series: '일본어 그림 이야기', htmlLang: 'ja', accent: '#b44b68', soft: '#fbe6ec' },
    { code: 'es', label: '스페인어', emoji: '🇪🇸', series: '스페인어 그림 이야기', htmlLang: 'es', accent: '#c1442e', soft: '#fff0ea' },
    { code: 'fr', label: '프랑스어', emoji: '🇫🇷', series: '프랑스어 그림 이야기', htmlLang: 'fr', accent: '#7c5cff', soft: '#f1ecff' },
    { code: 'de', label: '독일어', emoji: '🇩🇪', series: '독일어 그림 이야기', htmlLang: 'de', accent: '#a06a00', soft: '#fff6de' },
    { code: 'ru', label: '러시아어', emoji: '🇷🇺', series: '러시아어 그림 이야기', htmlLang: 'ru', accent: '#3f5fa8', soft: '#e8eefb' }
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
    ttsActive: false
  };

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
    var base = fixedMeta(code) || { code: code, label: code, emoji: '', series: '그림 이야기', htmlLang: 'ko', accent: '#7a5aa6', soft: '#efe8f8' };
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
      pills = '<div class="zs-shelf-langs" role="group" aria-label="그림 이야기 언어">' +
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
          '<span class="zs-shelf-count">' + books.length + '권</span>' +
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
          meta: { code: 'all', emoji: '🌍', series: '그림 이야기 검색 결과', accent: '#7a5aa6', soft: '#efe8f8' },
          books: hits,
          subtitle: '7개국어 그림 이야기에서 "' + String(f.q).trim() + '" 찾기',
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

  function setLoading(message, isError, onRetry) {
    var box = $('#zsText');
    var fig = $('#zsFigure');
    var credit = $('#zsCredit');
    var ko = $('#zsKo');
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
    var chars = Array.from(String(text || ''));
    var out = '';
    var cell = '';
    function flush() {
      if (cell) { out += '<span class="zs-cell">' + cell + '</span>'; cell = ''; }
    }
    chars.forEach(function (ch, i) {
      if (isHan(ch)) {
        flush();
        cell = '<ruby><span class="hz">' + esc(ch) + '</span><rt>' + esc((py && py[i]) || ' ') + '</rt></ruby>';
      } else if (ch === ' ') {
        flush();
        out += '<span class="zs-gap"></span>';
      } else if (ch === '\n') {
        flush();
        out += '<br />';
      } else if (cell) {
        cell += '<span class="zs-tail zs-punct">' + esc(ch) + '</span>';
      } else {
        out += '<span class="zs-ch is-punct"><span class="hz zs-punct">' + esc(ch) + '</span></span>';
      }
    });
    flush();
    return '<span class="zs-line">' + out + '</span>';
  }

  function plainHtml(text) {
    return '<span class="zs-line">' + esc(text || '').replace(/\n/g, '<br />') + '</span>';
  }

  function pageTextHtml(book, page) {
    if (book.lang === 'zh' && page.py && page.py.length) return rubyHtml(page.text, page.py);
    return plainHtml(page.text);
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

  function stopAudio() {
    var a = state.audio;
    state.playing = false;
    state.loading = false;
    state.playSeq += 1;
    if (a) { try { a.pause(); } catch (e) { /* */ } }
    if (state.ttsActive) { state.ttsActive = false; stopTts(); }
    syncPlayBtn();
  }

  /** 원어민 원음이 없는 쪽(러시아어) — 기기 음성(TTS · ru-RU)으로 읽어 주고, 끝나면 다음 쪽으로 */
  function playPageTts() {
    var book = state.book;
    var page = currentPage();
    if (!book || !page) return;
    var text = String(page.text || '').trim();
    if (!text) return;
    var api = root.EunseoTTS;
    if (!root.speechSynthesis || !(api && typeof api.speak === 'function')) {
      state.playing = false; state.loading = false; syncPlayBtn();
      toast('이 브라우저에서는 읽어 주기를 쓸 수 없어요', true);
      return;
    }
    state.playSeq += 1;
    var seq = state.playSeq;
    state.ttsActive = true;
    state.playing = true;
    state.loading = false;
    syncPlayBtn();
    var started = api.speak(text, speechLangOf(book), TTS_RATE, {
      onend: function () {
        if (seq !== state.playSeq) return;
        state.ttsActive = false;
        state.playing = false;
        state.loading = false;
        syncPlayBtn();
        onAudioEnded();
      },
      onerror: function () {
        if (seq !== state.playSeq) return;
        state.ttsActive = false;
        state.playing = false;
        state.loading = false;
        syncPlayBtn();
      }
    });
    if (!started) {
      state.ttsActive = false;
      state.playing = false;
      syncPlayBtn();
    }
  }

  function playPageAudio(restart) {
    var page = currentPage();
    if (!page) return;
    if (!page.audio) { playPageTts(restart); return; }
    if (state.ttsActive) { state.ttsActive = false; stopTts(); }
    var a = audioEl();
    var same = a.getAttribute('src') === page.audio;
    if (!same) {
      try { a.setAttribute('src', page.audio); a.load(); } catch (e) { /* */ }
    } else if (restart !== false) {
      try { a.currentTime = 0; } catch (e) { /* */ }
    }
    state.playing = true;
    state.loading = true;
    syncPlayBtn();
    var p;
    try { p = a.play(); } catch (e) {
      state.playing = false; state.loading = false; syncPlayBtn(); return;
    }
    if (p && p.catch) {
      p.catch(function () { state.playing = false; state.loading = false; syncPlayBtn(); });
    }
  }

  function togglePlay() {
    var page = currentPage();
    if (!page) return;
    var hasText = Boolean(page.text && String(page.text).trim());
    if (!page.audio && !hasText) return;
    if (state.playing) { stopAudio(); return; }
    playPageAudio(true);
  }

  function onAudioEnded() {
    state.playing = false;
    state.loading = false;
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

  /* ---------------------------------------------------------- 열기/닫기 */
  function openBook(id) {
    if (!id) return;
    var ov = overlayEl();
    if (!ov) return;
    state.token += 1;
    var token = state.token;
    state.open = true;
    state.book = null;
    state.koBook = null;
    state.pageIndex = 0;
    stopAudio();
    ov.hidden = false;
    ov.setAttribute('aria-hidden', 'false');
    doc.body.classList.add('zs-open');
    setLoading('그림 이야기를 펼치는 중…');
    syncPinyinBtn();
    updateNav();
    loadBook(id).then(function (book) {
      if (token !== state.token || !state.open) return;
      state.book = book;
      state.pageIndex = 0;
      state.koBook = null;
      renderPage('', { autoplay: false });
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
      setLoading('그림 이야기를 불러오지 못했어요. 인터넷 연결을 확인해 주세요.', true, function () { openBook(id); });
    });
  }

  function closeBook() {
    if (!state.open) return;
    state.token += 1;
    state.open = false;
    stopAudio();
    state.book = null;
    state.koBook = null;
    var ov = overlayEl();
    if (ov) { ov.hidden = true; ov.setAttribute('aria-hidden', 'true'); }
    doc.body.classList.remove('zs-open');
  }

  /* ----------------------------------------------------------- 언어 칩 */
  /** 라이브러리 언어 탭에 없는 그림 이야기 언어(일본어)를 자연스럽게 끼워 넣는다 */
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
      if (!state.open || ov.hidden) return;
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
    hasLang: function (code) { return Boolean(fixedMeta(code)); },
    langCodes: function () { return STORY_LANGS.map(function (l) { return l.code; }); }
  };
})(typeof window !== 'undefined' ? window : globalThis);
