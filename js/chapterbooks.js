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
    activeSentenceEl: null,
    speed: 1,
    sel: null,
    wordEl: null,
    wordToken: 0,
    transToken: 0,
    lastSwipeAt: 0,
    pointer: null,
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

  function renderPage(dir) {
    var book = state.book;
    if (!book) return;
    var pages = paginateCurrent(false);
    if (!pages.length) return;
    state.pageIndex = clamp(state.pageIndex, 0, pages.length - 1);
    clearSelection();
    stopSpeaking();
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
    if (!zr || typeof zr.translateSentence !== 'function') {
      trans.textContent = '문장 뜻을 볼 수 없어요.';
      trans.className = 'cb-trans is-empty';
      return;
    }
    zr.translateSentence(state.sel.text, 'en').then(function (ko) {
      if (token !== state.transToken) return;
      if (ko) {
        trans.textContent = '🇰🇷 ' + ko;
        trans.className = 'cb-trans';
      } else {
        trans.textContent = '문장 뜻은 아직 없어요. 설정의 ‘사진 읽기 도우미’에 Gemini 키를 넣으면 바로 볼 수 있어요.';
        trans.className = 'cb-trans is-empty';
      }
    }).catch(function (err) {
      if (token !== state.transToken) return;
      var msg = zr.geminiError ? zr.geminiError(err) : '뜻을 불러오지 못했어요';
      trans.textContent = '문장 뜻을 불러오지 못했어요 — ' + msg;
      trans.className = 'cb-trans is-empty';
    });
  }

  /* ----------------------------------------------------------- 읽어 주기 */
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

  function finishSpeech(token) {
    if (token !== state.speakToken) return;
    state.speakingKind = '';
    state.activeSentenceEl = null;
    $$('.cb-sent.is-speaking').forEach(function (el) { el.classList.remove('is-speaking'); });
    var readBtn = $('#cbReadPage'); if (readBtn) readBtn.textContent = '🔊 이 쪽 읽기';
    var selBtn = $('#cbSelSpeak'); if (selBtn) selBtn.textContent = '🔊 문장 듣기';
  }

  function stopSpeaking() {
    state.speakToken += 1;
    state.speakingKind = '';
    state.activeSentenceEl = null;
    stopTts();
    $$('.cb-sent.is-speaking').forEach(function (el) { el.classList.remove('is-speaking'); });
    var readBtn = $('#cbReadPage'); if (readBtn) readBtn.textContent = '🔊 이 쪽 읽기';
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

  function speakPage() {
    if (state.speakingKind === 'page') { stopSpeaking(); return; }
    var items = $$('#cbPageText .cb-sent').map(function (el) {
      return { el: el, sid: el.getAttribute('data-sent') };
    }).filter(function (x) { return x.sid && state.pageSentences[x.sid]; });
    if (!items.length) return;
    stopSpeaking();
    var token = ++state.speakToken;
    state.speakingKind = 'page';
    var readBtn = $('#cbReadPage'); if (readBtn) readBtn.textContent = '⏹ 멈추기';
    var i = 0;
    function next() {
      if (token !== state.speakToken) return;
      $$('.cb-sent.is-speaking').forEach(function (el) { el.classList.remove('is-speaking'); });
      if (i >= items.length) { finishSpeech(token); return; }
      var item = items[i];
      state.activeSentenceEl = item.el;
      item.el.classList.add('is-speaking');
      var started = speakText(state.pageSentences[item.sid].text, {
        onend: function () {
          if (token !== state.speakToken) return;
          i += 1;
          root.setTimeout(next, 160);
        },
        onerror: function () {
          if (token !== state.speakToken) return;
          i += 1;
          root.setTimeout(next, 100);
        }
      });
      if (!started) finishSpeech(token);
    }
    next();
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
    if (readPage) readPage.addEventListener('click', speakPage);

    var pageText = $('#cbPageText');
    if (pageText) {
      pageText.addEventListener('click', function (e) {
        if (Date.now() - state.lastSwipeAt < 360) return;
        var word = e.target.closest ? e.target.closest('.cb-word') : null;
        var sent = e.target.closest ? e.target.closest('.cb-sent') : null;
        if (!sent) return;
        selectSentence(sent, word);
      });
    }

    // 좌우로 쓸어 넘기기 — 종이책 장 넘기듯
    var page = $('#cbPage');
    if (page) {
      page.addEventListener('pointerdown', function (e) {
        if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
        state.pointer = { x: e.clientX, y: e.clientY, id: e.pointerId };
      });
      page.addEventListener('pointerup', function (e) {
        var p = state.pointer;
        state.pointer = null;
        if (!p) return;
        var dx = e.clientX - p.x;
        var dy = e.clientY - p.y;
        if (Math.abs(dx) > 58 && Math.abs(dy) < 52) {
          state.lastSwipeAt = Date.now();
          if (dx < 0) goNext(); else goPrev();
        }
      });
      page.addEventListener('pointercancel', function () { state.pointer = null; });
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
    openToc: openToc
  };
})(typeof window !== 'undefined' ? window : globalThis);
