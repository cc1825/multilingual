/**
 * 은서의 다국어 놀이터 — 어린이 명작 챕터북 · 책 읽기 모드 (window.ChapterBooks)
 *
 * · 라이브러리 위쪽 '명작 챕터북' 선반에 6권 표지를 보여 주고,
 * · 책을 고르면 종이책처럼 문단이 이어지는 전체 화면 책 읽기 모드로 연다.
 * · 쪽 넘기기: 좌우 스와이프 · 하단 이전/다음 쪽 · 키보드 ←/→ · 목차 점프
 * · 문장을 누르면 은은한 형광펜 하이라이트 + 문장 듣기(🔊) + 한국어 뜻 보기
 * · 낱말을 콕 누르면 뜻과 발음(🔊) 팝업 — 내장 낱말 사전 → 기기 캐시 → Gemini 키 순서
 * · 읽던 위치와 책별 읽기 속도(0.5×·0.7×·1×)는 이 기기에 저장한다.
 */
(function (root) {
  'use strict';

  var INDEX_URL = 'data/chapterbooks/index.json';
  var GLOSSARY_URL = 'data/chapterbooks/en-glossary.json';
  var LS_PROGRESS = 'eunseo.chapterbook.progress.v1';
  var LS_SPEED = 'eunseo.chapterbook.speed.v1';
  var SPEEDS = [0.5, 0.7, 1];

  var state = {
    index: null,
    indexPromise: null,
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
    speed: 1,
    sel: null,
    wordEl: null,
    wordToken: 0,
    transToken: 0,
    lastSwipeAt: 0,
    lastLongPressAt: 0,
    press: null,
    pointer: null,
    sheetToken: 0,
    sheetOpen: false,
    tocOpen: false,
    resizeTimer: null,
    anchoredPi: null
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
      if (state.slug !== slug || !state.open) return;
      state.book = book;
      state.speed = speedOf(slug);
      renderSpeed();
      var prog = progressOf(slug);
      state.chapterIndex = clamp(Number(prog.chapter) || 0, 0, book.chapters.length - 1);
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
      var start = function () {
        if (state.slug !== slug || !state.open) return;
        var rect = $('#cbPageText').getBoundingClientRect();
        if (rect.width < 20 || rect.height < 20) {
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
        }
        renderPage('');
        var close = $('#cbClose');
        if (close && close.focus) { try { close.focus({ preventScroll: true }); } catch (e) { close.focus(); } }
      };
      if (root.requestAnimationFrame) root.requestAnimationFrame(start); else root.setTimeout(start, 16);
    }).catch(function () {
      if (state.slug !== slug || !state.open) return;
      setLoading('책을 불러오지 못했어요. 인터넷을 확인하고 한 번 더 펼쳐 주세요.', true, retry);
    });
  }

  function closeBook() {
    stopSpeaking();
    clearSelection();
    closeSentenceSheet();
    closeToc();
    state.open = false;
    state.book = null;
    state.slug = '';
    var overlay = $('#chapterReader');
    if (overlay) overlay.hidden = true;
    document.body.classList.remove('cb-open');
    renderShelf();
  }

  /* ------------------------------------------------------- 쪽 나누기 (조판) */
  function splitTextPieces(text) {
    var zr = root.ZhReader;
    var pieces = [];
    if (zr && typeof zr.splitSentences === 'function') {
      pieces = zr.splitSentences(text, 'en');
    }
    if (!pieces || pieces.length <= 1) return splitByWords(text);
    // group into chunks of roughly 200 chars so page turns don't split every sentence
    var out = [];
    var cur = '';
    pieces.forEach(function (s) {
      if (cur && (cur + ' ' + s).length > 210) { out.push(cur); cur = s; }
      else cur = cur ? cur + ' ' + s : s;
    });
    if (cur) out.push(cur);
    return out;
  }

  function splitByWords(text) {
    var words = String(text || '').split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    var out = [];
    var cur = '';
    words.forEach(function (w) {
      if (cur && (cur + ' ' + w).length > 72) { out.push(cur); cur = w; }
      else cur = cur ? cur + ' ' + w : w;
    });
    if (cur) out.push(cur);
    if (out.length <= 1 && String(text || '').length > 72) {
      // 아주 긴 낱말 하나뿐이면 글자 수로 나눈다
      out = [];
      var t = String(text || '');
      for (var i = 0; i < t.length; i += 60) out.push(t.slice(i, i + 60));
    }
    return out;
  }

  function paginateCurrent(force) {
    var book = state.book;
    var box = $('#cbPageText');
    var measure = $('#cbMeasure');
    if (!book || !box || !measure) return state.pages || [];
    var chapter = book.chapters[state.chapterIndex];
    if (!chapter) return state.pages || [];

    // 챕터 제목은 쪽마다 같은 높이로 보이므로, 조판 전에 먼저 넣어 둔다
    $('#cbChapterNo').textContent = 'CHAPTER ' + chapter.number;
    $('#cbChapterTitle').textContent = chapter.title;

    var rect = box.getBoundingClientRect();
    var w = Math.floor(rect.width);
    var h = Math.floor(rect.height);
    if (w < 20 || h < 20) return state.pages || [];
    var dimKey = w + 'x' + h;
    if (!force && state.pages && state.pages.length && state.dimKey === dimKey) return state.pages;

    measure.style.width = w + 'px';
    measure.style.height = h + 'px';
    measure.innerHTML = '';
    var pages = [];
    var current = [];

    function fits() { return measure.scrollHeight <= h + 1; }
    function resetMeasure() { measure.innerHTML = ''; }
    function appendMeasure(text, cont) {
      var p = document.createElement('p');
      p.className = 'cb-para' + (cont ? ' is-cont' : '');
      p.textContent = text;
      measure.appendChild(p);
      return p;
    }
    function tryPush(text, pi, cont) {
      var p = appendMeasure(text, cont);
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

    chapter.paragraphs.forEach(function (para, pi) {
      addChunk(para, pi, false);
    });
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
        if (pages[i][j].pi === para) return i;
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
        out += esc(m[3] || '');
      }
    }
    return out;
  }

  function paragraphHtml(block, blockIndex) {
    var zr = root.ZhReader;
    var sents = (zr && typeof zr.splitSentences === 'function') ? zr.splitSentences(block.text, 'en') : [];
    if (!sents || !sents.length) sents = [block.text];
    var prefix = 'b' + blockIndex + 's';
    var inner = sents.map(function (s, si) {
      var sid = prefix + si;
      state.pageSentences[sid] = { text: s, pi: block.pi };
      return '<span class="cb-sent" data-sent="' + sid + '">' + sentenceHtml(s) + '</span>';
    }).join(' ');
    return '<p class="cb-para' + (block.cont ? ' is-cont' : '') + '">' + inner + '</p>';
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
    var pageText = $('#cbPageText');
    if (pageText) {
      pageText.innerHTML = page.map(function (blk, i) { return paragraphHtml(blk, i); }).join('');
      pageText.scrollTop = 0;
    }
    var total = pages.length;
    var no = state.pageIndex + 1;
    var chapter = book.chapters[state.chapterIndex];
    $('#cbPageNum').textContent = no + ' / ' + total;
    $('#cbCounter').textContent = chapter.number + '장 · ' + no + ' / ' + total + '쪽';
    var bar = $('#cbProgress');
    if (bar) bar.style.width = Math.round((no / total) * 100) + '%';
    updateNavDisabled();
    saveProgress();
    if (state.tocOpen) renderTocList();

    var pageEl = $('#cbPage');
    if (pageEl && dir) {
      pageEl.classList.remove('cb-turn-next', 'cb-turn-prev');
      // reflow to restart the animation
      void pageEl.offsetWidth;
      pageEl.classList.add(dir === 'next' ? 'cb-turn-next' : 'cb-turn-prev');
      root.setTimeout(function () { pageEl.classList.remove('cb-turn-next', 'cb-turn-prev'); }, 360);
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
      state.chapterIndex -= 1;
      state.pages = [];
      state.dimKey = '';
      var pages = paginateCurrent(true);
      state.pageIndex = Math.max(0, pages.length - 1);
      renderPage('prev');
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
      state.chapterIndex += 1;
      state.pageIndex = 0;
      state.pages = [];
      state.dimKey = '';
      paginateCurrent(true);
      renderPage('next');
    }
  }

  function jumpChapter(idx) {
    if (!state.book) return;
    var n = Number(idx) || 0;
    if (n < 0 || n >= state.book.chapters.length) return;
    state.chapterIndex = n;
    state.pageIndex = 0;
    state.pages = [];
    state.dimKey = '';
    paginateCurrent(true);
    renderPage('next');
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
    state.wordEl = null;
    state.transToken += 1;
    var sel = $('#cbSel'); if (sel) sel.hidden = true;
    var trans = $('#cbTrans'); if (trans) { trans.hidden = true; trans.textContent = ''; }
    var pop = $('#cbWordPop'); if (pop) pop.hidden = true;
    var mean = $('#cbSelMean'); if (mean) mean.textContent = '🇰🇷 뜻 보기';
    var speak = $('#cbSelSpeak'); if (speak) speak.textContent = '🔊 문장 듣기';
  }

  function selectSentence(sentEl, wordEl) {
    if (!sentEl) return;
    var sid = sentEl.getAttribute('data-sent');
    var data = state.pageSentences[sid];
    if (!data) return;
    if (state.speakingKind) stopSpeaking();
    clearSelection();
    sentEl.classList.add('is-on');
    state.sel = { sid: sid, text: data.text, sentEl: sentEl };
    var sel = $('#cbSel');
    var textEl = $('#cbSelText');
    if (textEl) textEl.textContent = data.text;
    if (sel) sel.hidden = false;
    if (wordEl) {
      wordEl.classList.add('is-on');
      state.wordEl = wordEl;
      openWordPop(wordEl);
    } else {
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
    var left = clamp(r.left + r.width / 2 - pw / 2, 12, vw - pw - 12);
    var top = r.top - ph - 10;
    if (top < 72) top = r.bottom + 10;
    // 문장 선택 바가 화면 아래에 떠 있으면 그 위로 올린다
    if (top + ph > vh - selH) top = Math.max(72, vh - selH - ph);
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
        mean.textContent = '뜻을 찾지 못했어요. 🔊 발음으로 소리를 먼저 들어 보세요.';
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

  function closeWordPop() {
    state.wordToken += 1;
    var pop = $('#cbWordPop'); if (pop) pop.hidden = true;
    if (state.wordEl) state.wordEl.classList.remove('is-on');
    state.wordEl = null;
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
    state.sheetToken += 1;
    state.sheetOpen = false;
    var sheet = $('#cbSentenceSheet'); if (sheet) sheet.hidden = true;
    var back = $('#cbSheetBackdrop'); if (back) back.hidden = true;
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
    var token = ++state.sheetToken;
    state.sheetOpen = true;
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
        '<button type="button" class="cb-action is-primary" id="cbSheetSpeak">🔊 문장 듣기</button>' +
        '<button type="button" class="cb-action" id="cbSheetClose2">닫기</button>' +
      '</div>';
    sheet.hidden = false;
    if (back) back.hidden = false;
    var closeBtn = $('#cbSheetClose'); if (closeBtn) closeBtn.addEventListener('click', closeSentenceSheet);
    var closeBtn2 = $('#cbSheetClose2'); if (closeBtn2) closeBtn2.addEventListener('click', closeSentenceSheet);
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
      onSpeak: function () { speakSingle(data.text); }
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

  function setReadButton() {
    var btn = $('#cbReadPage');
    if (!btn) return;
    if (state.speakingKind === 'page') btn.textContent = state.readPaused ? '▶ 이어 읽기' : '⏸ 일시중지';
    else btn.textContent = '🔊 이 쪽 읽기';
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
    var selBtn = $('#cbSelSpeak'); if (selBtn) selBtn.textContent = '🔊 문장 듣기';
  }

  function stopSpeaking() {
    state.speakToken += 1;
    state.speakingKind = '';
    state.readPaused = false;
    state.readResumeIndex = 0;
    state.activeSentenceEl = null;
    stopTts();
    clearSpeakingMarks();
    setReadButton();
    var selBtn = $('#cbSelSpeak'); if (selBtn) selBtn.textContent = '🔊 문장 듣기';
  }

  function speakSelectedSentence() {
    if (!state.sel || !state.sel.sentEl) return;
    if (state.speakingKind === 'sentence' && state.activeSentenceEl === state.sel.sentEl) {
      stopSpeaking();
      return;
    }
    stopSpeaking();
    var token = ++state.speakToken;
    state.speakingKind = 'sentence';
    state.activeSentenceEl = state.sel.sentEl;
    state.sel.sentEl.classList.add('is-speaking');
    var btn = $('#cbSelSpeak'); if (btn) btn.textContent = '⏹ 문장 멈추기';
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

  /** 해석 시트에서 문장 하나만 듣기 */
  function speakSingle(text) {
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
    toast('⏸ 잠깐 멈췄어요 — ▶ 이어 읽기를 누르면 계속 읽어요');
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

  /* ---------------------------------------------------------- 속도 */
  function renderSpeed() {
    var box = $('#cbSpeed');
    if (!box) return;
    $$('[data-cb-speed]', box).forEach(function (btn) {
      var on = Number(btn.getAttribute('data-cb-speed')) === state.speed;
      btn.classList.toggle('is-on', on);
      btn.setAttribute('aria-checked', on ? 'true' : 'false');
    });
  }

  function setSpeed(val) {
    var v = Number(val);
    if (SPEEDS.indexOf(v) < 0 || !state.slug) return;
    state.speed = v;
    var map = speedMap();
    map[state.slug] = v;
    writeLS(LS_SPEED, map);
    renderSpeed();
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
    if (p.moved) return;
    var dx = e.clientX - p.x;
    var dy = e.clientY - p.y;
    if (Math.abs(dx) > 58 && Math.abs(dy) < 52) {
      state.lastSwipeAt = Date.now();
      if (dx < 0) goNext(); else goPrev();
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
        var btn = e.target.closest ? e.target.closest('[data-cb-speed]') : null;
        if (!btn) return;
        setSpeed(btn.getAttribute('data-cb-speed'));
      });
    }

    var readPage = $('#cbReadPage');
    if (readPage) readPage.addEventListener('click', togglePageReading);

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
      // 안드로이드·iOS 길게 누르기 메뉴(contextmenu)도 문장 해석 시트로
      page.addEventListener('contextmenu', function (e) {
        var sent = e.target.closest ? e.target.closest('.cb-sent') : null;
        if (!sent) return;
        e.preventDefault();
        state.lastLongPressAt = Date.now();
        openSentenceSheetFromEl(sent);
      });
    }

    // 문장 해석 시트 닫기(바깥 탭·✕·닫기·Esc)
    var sheetBack = $('#cbSheetBackdrop');
    if (sheetBack) sheetBack.addEventListener('click', closeSentenceSheet);
    var sheetEl = $('#cbSentenceSheet');
    if (sheetEl) {
      sheetEl.addEventListener('click', function (e) {
        if (e.target === sheetEl) closeSentenceSheet();
      });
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
      closeWordPop();
      if (state.sel) speakSelectedSentence();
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
        var box = $('#cbPageText');
        if (!box) return;
        var rect = box.getBoundingClientRect();
        var dim = Math.floor(rect.width) + 'x' + Math.floor(rect.height);
        if (dim === state.dimKey) return;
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
