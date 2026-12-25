/* 은서의 다국어 놀이터 — 중국어 그림 이야기 (Global-ASP 中文故事集)
 *
 * · 라이브러리 '중국어' 탭에 '🇨🇳 중국어 그림 이야기' 선반을 띄운다 (영어 챕터북 선반과 별도)
 * · 쪽마다 삽화 + 간체자 + 병음(ruby, 숨기기 토글) + 원어민 보통화 MP3
 * · 쪽을 넘기면 그 쪽 원음이 자동 재생되고, ▶ 버튼으로 한 번 더 듣는다
 * · 삽화(raw.githubusercontent)와 원음(globalstorybooks.net)은 온라인에서 바로 불러온다
 */
(function (root) {
  'use strict';

  var doc = root.document;
  var INDEX_URL = 'data/zh_stories/index.json';
  var LS_PINYIN = 'eunseo.zhStories.showPinyin';

  var state = {
    index: null,
    indexPromise: null,
    book: null,
    bookCache: {},
    open: false,
    pageIndex: 0,
    showPinyin: true,
    audio: null,
    playing: false,
    loading: false,
    token: 0,
    swipe: null,
    lastSwipeAt: 0,
    resizeTimer: 0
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

  /* ------------------------------------------------------------- 데이터 */
  function loadIndex() {
    if (state.index) return Promise.resolve(state.index);
    if (state.indexPromise) return state.indexPromise;
    state.indexPromise = fetchJson(INDEX_URL).then(function (json) {
      state.index = json && Array.isArray(json.books) ? json : { books: [] };
      return state.index;
    }).catch(function (err) {
      state.indexPromise = null;
      throw err;
    });
    return state.indexPromise;
  }

  function loadBook(id) {
    if (state.bookCache[id]) return Promise.resolve(state.bookCache[id]);
    return fetchJson('data/zh_stories/' + encodeURIComponent(id) + '.json').then(function (book) {
      state.bookCache[id] = book;
      return book;
    });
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
    var cover = assetUrl(b.cover || '');
    return (
      '<article class="zs-shelf-card" style="--zs-accent:' + esc(b.accent || '#7a5aa6') + ';--zs-soft:' + esc(b.accentSoft || '#efe8f8') + '">' +
        '<button type="button" class="zs-card-btn" data-zs-open="' + esc(b.id) + '" aria-label="' + esc((b.titleKo || b.title) + ' · ' + b.title) + ' 펼치기">' +
          '<span class="zs-cover-wrap">' +
            '<img class="zs-cover" src="' + esc(cover) + '" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" />' +
            '<span class="zs-cover-level">' + esc(b.levelLabel || '1级') + '</span>' +
            '<span class="zs-cover-go" aria-hidden="true">📖 펼치기</span>' +
          '</span>' +
          '<span class="zs-card-copy">' +
            '<span class="zs-card-series" lang="zh-CN">' + esc(b.title) + '</span>' +
            '<strong class="zs-card-title">' + esc(b.titleKo || b.title) + '</strong>' +
            '<span class="zs-card-author" lang="zh-CN">' + esc(b.titlePy || '') + '</span>' +
            '<span class="zs-card-line">' + esc((b.pages || 0) + '쪽 · ' + (b.license || 'CC BY 3.0')) + '</span>' +
          '</span>' +
        '</button>' +
      '</article>'
    );
  }

  function renderShelf(filters) {
    var shelf = $('#zsStoryShelf');
    if (!shelf) return;
    if (!state.index || !Array.isArray(state.index.books) || !state.index.books.length) {
      shelf.hidden = true;
      return;
    }
    var f = filters || currentFilters();
    var stageOk = (!f.stage || f.stage === 'all' || f.stage === 'zh#1');
    var show = (f.lang === 'all' || f.lang === 'zh') &&
      (f.type === 'all' || f.type === 'book') &&
      stageOk;
    if (!show) { shelf.hidden = true; return; }
    var q = String(f.q || '').trim().toLowerCase();
    var books = state.index.books.filter(function (b) {
      if (!q) return true;
      var hay = [b.title, b.titleKo, b.titlePy, b.author, b.illustrator, b.blurb, b.license].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
    if (!books.length) { shelf.hidden = true; return; }
    shelf.hidden = false;
    var countEl = $('#zsShelfCount');
    if (countEl) countEl.textContent = books.length + '권';
    var row = $('#zsShelfRow');
    if (row) row.innerHTML = books.map(shelfCard).join('');
  }

  /* --------------------------------------------------------------- 독자 */
  function overlayEl() { return $('#zsReader'); }
  function pages() { return (state.book && state.book.pages) || []; }
  function currentPage() { return pages()[state.pageIndex] || null; }

  function setLoading(message, isError, onRetry) {
    var box = $('#zsText');
    var fig = $('#zsFigure');
    var credit = $('#zsCredit');
    if (fig) fig.hidden = true;
    if (credit) credit.innerHTML = '';
    if (box) {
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

  function creditHtml(book) {
    var parts = [];
    if (book.author) parts.push('글 ' + book.author);
    if (book.illustrator) parts.push('그림 ' + book.illustrator);
    if (book.translator) parts.push('번역 ' + book.translator);
    if (book.reader) parts.push('낭독 ' + book.reader);
    var links = '<a href="' + esc(book.licenseUrl || 'https://creativecommons.org/licenses/by/3.0/') + '" target="_blank" rel="noopener noreferrer">' + esc(book.license || 'CC BY 3.0') + '</a>' +
      ' · <a href="' + esc((book.source && book.source.storyUrl) || 'https://global-asp.github.io/storybooks-chinese/') + '" target="_blank" rel="noopener noreferrer">Global-ASP 中文故事集</a>';
    return (parts.length ? parts.join(' · ') + '<br />' : '') + links;
  }

  function syncPlayBtn() {
    var btn = $('#zsPlay');
    if (!btn) return;
    btn.classList.toggle('is-on', state.playing && !state.loading);
    btn.classList.toggle('is-loading', state.playing && state.loading);
    btn.setAttribute('aria-pressed', state.playing ? 'true' : 'false');
    btn.setAttribute('aria-label', state.playing ? '원음 잠시 멈추기' : '이 쪽 원음 듣기');
    btn.setAttribute('title', state.playing ? '원음 잠시 멈추기' : '이 쪽 원음 듣기');
  }

  function syncPinyinBtn() {
    var btn = $('#zsPinyinToggle');
    if (btn) {
      btn.textContent = state.showPinyin ? '병음 숨기기' : '병음 보기';
      btn.setAttribute('aria-pressed', state.showPinyin ? 'true' : 'false');
    }
    var pg = $('#zsPage');
    if (pg) pg.classList.toggle('no-pinyin', !state.showPinyin);
  }

  function updateNav() {
    var n = pages().length;
    var atStart = state.pageIndex <= 0;
    var atEnd = state.pageIndex >= n - 1;
    ['#zsPrev', '#zsPrevEdge'].forEach(function (sel) { var b = $(sel); if (b) b.disabled = atStart; });
    ['#zsNext', '#zsNextEdge'].forEach(function (sel) { var b = $(sel); if (b) b.disabled = atEnd; });
    var counter = $('#zsCounter');
    if (counter) counter.textContent = n ? (state.pageIndex + 1) + ' / ' + n : '0 / 0';
    var bar = $('#zsProgressBar');
    if (bar) bar.style.width = n ? Math.round((state.pageIndex + 1) / n * 100) + '%' : '0%';
  }

  function renderPage(dir, opts) {
    var book = state.book;
    if (!book) return;
    var page = currentPage();
    if (!page) return;
    var o = opts || {};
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
    if (series) series.textContent = '中文故事集 · ' + (book.levelLabel || '1级') + ' · ' + (book.titleKo || '');
    var title = $('#zsTitle');
    if (title) {
      title.textContent = book.title || '';
      title.setAttribute('lang', 'zh-CN');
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
      text.innerHTML = rubyHtml(page.zh, page.py);
      text.setAttribute('lang', 'zh-CN');
    }
    if (credit) credit.innerHTML = creditHtml(book);
    if (pg) {
      pg.classList.remove('zs-turn-next', 'zs-turn-prev');
      if (dir === 'next' || dir === 'prev') {
        // 다음 프레임에 애니메이션을 다시 붙인다
        void pg.offsetWidth;
        pg.classList.add(dir === 'next' ? 'zs-turn-next' : 'zs-turn-prev');
      }
    }
    syncPinyinBtn();
    updateNav();
    if (o.autoplay) playPageAudio(false);
  }

  /* --------------------------------------------------------------- 원음 */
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

  function stopAudio() {
    var a = state.audio;
    state.playing = false;
    state.loading = false;
    if (a) { try { a.pause(); } catch (e) { /* */ } }
    syncPlayBtn();
  }

  function playPageAudio(restart) {
    var page = currentPage();
    if (!page || !page.audio) return;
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
    if (!page || !page.audio) return;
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
    state.pageIndex = 0;
    stopAudio();
    ov.hidden = false;
    ov.setAttribute('aria-hidden', 'false');
    doc.body.classList.add('zs-open');
    setLoading('그림 이야기를 펼치는 중…');
    updateNav();
    loadBook(id).then(function (book) {
      if (token !== state.token || !state.open) return;
      state.book = book;
      state.pageIndex = 0;
      renderPage('', { autoplay: false });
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
    var ov = overlayEl();
    if (ov) { ov.hidden = true; ov.setAttribute('aria-hidden', 'true'); }
    doc.body.classList.remove('zs-open');
  }

  /* ------------------------------------------------------------- 이벤트 */
  function bind() {
    var ov = overlayEl();
    if (!ov) return;

    var shelfRow = $('#zsShelfRow');
    if (shelfRow) {
      shelfRow.addEventListener('click', function (e) {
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

    doc.addEventListener('keydown', function (e) {
      if (!state.open || ov.hidden) return;
      if (e.key === 'Escape') { closeBook(); e.preventDefault(); return; }
      if (e.key === 'ArrowLeft') { goPrev(); e.preventDefault(); }
      else if (e.key === 'ArrowRight') { goNext(); e.preventDefault(); }
      else if (e.key === ' ') { togglePlay(); e.preventDefault(); }
    });
  }

  function init() {
    if (!doc.getElementById('zsReader')) return;
    try {
      var v = root.localStorage.getItem(LS_PINYIN);
      if (v === '0') state.showPinyin = false;
    } catch (e) { /* */ }
    bind();
    loadIndex().then(function () { renderShelf(); }).catch(function () { renderShelf(); });
  }

  if (typeof doc !== 'undefined') {
    if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', init);
    else init();
  }

  root.ZhStories = {
    state: state,
    open: openBook,
    close: closeBook,
    renderShelf: renderShelf,
    loadIndex: loadIndex
  };
})(typeof window !== 'undefined' ? window : globalThis);
