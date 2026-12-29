/**
 * 은서의 다국어 놀이터 — 🎓 중국어 교과서 낭독 (v40 · 中小学语文示范诵读库)
 *
 * 央广网·教育部 「中小学语文示范诵读库」(https://edu.cnr.cn/eduzt/ywkwsfsd/)의
 * 一年级上册 43편 + 一年级下册 40편(+ 二上 연계 《雪孩子》)을 교과 유형별 4섹션으로 보여 준다:
 *   识字(한자 익히기) · 儿歌·童谣(동요·운율시) · 绕口令·日积月累(잰말놀이·속담·고시) · 课文·이야기(본문·이야기)
 *
 * 원문·병음·한국어 뜻(sentKo·wordKo)은 data/cn-textbook-recitation.json 에 미리 담아 두어
 * Gemini 호출 0회로 바로 보인다. 항목을 누르면 `내 책 읽기`의 중국어 리더(ZhReader)를 그대로 열어
 * 병음·문장 뜻·낱말 칩·문장별 🔊 재생을 재사용하고, 리더 위에 央广网 공식 아나운서 원음 바를 띄운다.
 * 원음은 공식 서버(https) URL을 <audio>로 바로 스트리밍할 뿐 파일을 저장하지 않는다.
 */
(function (root) {
  'use strict';

  var DATA_URL = 'data/cn-textbook-recitation.json';
  var state = {
    doc: null,
    promise: null,
    grade: 'y1a',
    error: false
  };

  function $(sel, el) { return (el || document).querySelector(sel); }
  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function assetUrl(path) {
    var base = (document.baseURI) || (root.location && root.location.href) || '';
    try { return new URL(path, base).href; } catch (e) { return path; }
  }
  function appState() { return root.__eunseo && root.__eunseo.state ? root.__eunseo.state : null; }
  function isStaticMode() {
    return Boolean(root.__STATIC_MODE__) || /(^|\.)github\.io$/i.test((root.location && root.location.hostname) || '');
  }

  function itemById(id) {
    var list = (state.doc && state.doc.items) || [];
    for (var i = 0; i < list.length; i += 1) if (list[i].id === id) return list[i];
    return null;
  }

  /** 필터(언어·유형·단계·검색어)에 맞을 때만 코너를 보여 준다 — 챕터북·페어링 읽기 선반과 같은 규칙 */
  function filterInfo() {
    var st = appState();
    var lang = st ? st.langFilter : 'all';
    var type = st ? st.typeFilter : 'all';
    var stage = st && st.stageFilter ? String(st.stageFilter) : 'all';
    var q = st && st.q ? String(st.q).trim().toLowerCase() : '';
    var ok = (lang === 'all' || lang === 'zh') &&
      (type === 'all' || type === 'book') &&
      (stage === 'all' || !stage || stage.indexOf('zh#') === 0);
    return { ok: ok, q: q };
  }

  function matches(item, q) {
    if (!q) return true;
    var hay = [item.title, item.titlePy, item.titleKo, item.reader, item.lesson, item.lessonKo, item.cat].join(' ').toLowerCase();
    return hay.indexOf(q) >= 0;
  }

  function coverHtml(item) {
    var longTitle = String(item.title || '').length >= 5;
    return '' +
      '<span class="cnr-cover' + (longTitle ? ' py-long' : '') + '">' +
        '<span class="cnr-cover-spine" aria-hidden="true"></span>' +
        '<span class="cnr-cover-grade">' + esc(item.lesson) + '</span>' +
        (item.bonus ? '<span class="cnr-cover-bonus">' + esc(item.bonus) + '</span>' : '') +
        '<span class="cnr-cover-hz" lang="zh-CN">' + esc(item.title) + '</span>' +
        '<span class="cnr-cover-py" lang="zh-Latn">' + esc(item.titlePy) + '</span>' +
        '<span class="cnr-cover-ko">' + esc(item.titleKo) + '</span>' +
        '<span class="cnr-cover-mic">🎙 ' + esc(item.reader) + '</span>' +
      '</span>';
  }

  function cardHtml(item) {
    return '' +
      '<article class="cnr-card" data-cat="' + esc(item.cat) + '" data-grade="' + esc(item.grade) + '">' +
        '<button type="button" class="cnr-card-btn" data-cnr-open="' + esc(item.id) + '"' +
          ' aria-label="' + esc(item.title + ' ' + item.titleKo + ' — 병음·한국어 뜻·공식 아나운서 원음') + '">' +
          coverHtml(item) +
          '<span class="cnr-card-copy">' +
            '<span class="cnr-card-lesson">' + esc(item.lesson + ' · ' + item.lessonKo) + '</span>' +
            '<strong class="cnr-card-title">' + esc(item.titleKo) + '</strong>' +
            '<span class="cnr-card-author">🎙 ' + esc(item.reader) + '</span>' +
            '<span class="cnr-card-line">' + esc(String(item.sentences || 0)) + '문장 · 공식 원음</span>' +
          '</span>' +
        '</button>' +
      '</article>';
  }

  function gradeTabsHtml(doc, active) {
    return (doc.grades || []).map(function (g) {
      var on = g.code === active;
      return '<button type="button" class="cnr-grade-tab' + (on ? ' is-on' : '') + '" data-cnr-grade="' + esc(g.code) + '"' +
        ' role="tab" aria-selected="' + (on ? 'true' : 'false') + '">' +
        esc(g.label) + ' <span lang="zh-CN">' + esc(g.hanzi) + '</span> <b>' + esc(String(g.count)) + '</b></button>';
    }).join('');
  }

  function sectionsHtml(doc, grade, q) {
    var items = (doc.items || []).filter(function (it) { return it.grade === grade && matches(it, q); });
    if (!items.length) {
      return '<p class="cnr-empty">' + (q ? '‘' + esc(q) + '’에 맞는 교과서 낭독이 없어요.' : '이 학년에는 아직 낭독이 없어요.') + '</p>';
    }
    var html = (doc.cats || []).map(function (cat) {
      var list = items.filter(function (it) { return it.cat === cat.code; });
      if (!list.length) return '';
      return '' +
        '<section class="cnr-section" data-cnr-cat="' + esc(cat.code) + '" aria-label="' + esc(cat.label + ' ' + cat.hanzi) + '">' +
          '<div class="cnr-section-head">' +
            '<h3>' + esc(cat.emoji ? cat.emoji + ' ' : '') + esc(cat.label) + '<small lang="zh-CN">' + esc(cat.hanzi) + '</small></h3>' +
            '<span class="cnr-cat-count">' + list.length + '편</span>' +
          '</div>' +
          '<p class="cnr-section-sub">' + esc(cat.sub || '') + '</p>' +
          '<div class="cnr-row">' + list.map(cardHtml).join('') + '</div>' +
        '</section>';
    }).join('');
    return html;
  }

  function renderShelf() {
    var corner = $('#cnrCorner');
    if (!corner) return;
    var doc = state.doc;
    var f = filterInfo();
    if (!doc || !doc.items || !doc.items.length || !f.ok) {
      corner.hidden = true;
      return;
    }
    // 검색어가 학년 전체와 맞지 않으면 그 학년 중 맞는 항목이 있는 학년을 보여 준다
    var active = state.grade;
    if (f.q) {
      var any = doc.items.some(function (it) { return it.grade === active && matches(it, f.q); });
      if (!any) {
        var other = (doc.grades || []).filter(function (g) {
          return doc.items.some(function (it) { return it.grade === g.code && matches(it, f.q); });
        });
        if (!other.length) { corner.hidden = true; return; }
        active = other[0].code;
      }
    }
    corner.hidden = false;
    var countEl = $('#cnrCornerCount');
    if (countEl) countEl.textContent = doc.items.length + '편';
    var tabs = $('#cnrGradeTabs');
    if (tabs) tabs.innerHTML = gradeTabsHtml(doc, active);
    var box = $('#cnrSections');
    if (box) box.innerHTML = sectionsHtml(doc, active, f.q);
  }

  function register() {
    var zh = root.ZhReader;
    if (!zh || typeof zh.setRecitation !== 'function' || !state.doc) return;
    zh.setRecitation(state.doc.items, state.doc.wordKo);
  }

  function open(id) {
    if (!itemById(id)) return;
    register();
    if (typeof root.__eunseoSwitchTab === 'function') root.__eunseoSwitchTab('zhread', true);
    if (root.ZhReader && typeof root.ZhReader.openBook === 'function') root.ZhReader.openBook(id);
  }

  function load() {
    if (state.doc) return Promise.resolve(state.doc);
    if (state.promise) return state.promise;
    if (typeof root.fetch !== 'function') { state.error = true; return Promise.resolve(null); }
    state.promise = root.fetch(assetUrl(DATA_URL), { cache: 'no-cache' })
      .then(function (res) {
        if (!res || !res.ok) throw new Error('HTTP ' + (res && res.status));
        return res.json();
      })
      .then(function (json) {
        state.doc = json;
        register();
        renderShelf();
        return json;
      })
      .catch(function () {
        state.error = true;
        state.promise = null;
        renderShelf();
        return null;
      });
    return state.promise;
  }

  function bind() {
    var corner = $('#cnrCorner');
    if (!corner || corner.__cnrBound) return;
    corner.__cnrBound = true;
    corner.addEventListener('click', function (e) {
      var t = e.target;
      if (!t || !t.closest) return;
      var tab = t.closest('[data-cnr-grade]');
      if (tab) {
        var g = tab.getAttribute('data-cnr-grade');
        if (g && g !== state.grade) { state.grade = g; renderShelf(); }
        return;
      }
      var card = t.closest('[data-cnr-open]');
      if (card) { open(card.getAttribute('data-cnr-open')); return; }
    });
  }

  function init() {
    if (!document.getElementById('cnrCorner')) return;
    bind();
    load();
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
  }

  root.CnRecitation = {
    state: state,
    load: load,
    renderShelf: renderShelf,
    open: open,
    setGrade: function (code) { if (code) { state.grade = code; renderShelf(); } },
    isStaticMode: isStaticMode
  };
})(typeof window !== 'undefined' ? window : globalThis);
