/**
 * 은서의 다국어 놀이터 — 앱 로직
 * ① 오늘의 가이드 ② 라이브러리 ③ 독서 기록
 */
(function () {
  'use strict';

  var API = '/.netlify/functions/notion-log';
  var LIB_API = '/.netlify/functions/library'; // 노션 자료 목록을 실시간으로 읽는 함수
  var LIB_FILE = 'data/library.json';          // 함수가 없거나 실패할 때 쓰는 내장 자료
  var FILE_MODE = window.location.protocol === 'file:'; // 단일 HTML 미리보기·로컬 파일로 열었을 때
  // 정적 호스팅(GitHub Pages 등) — 서버 함수(/.netlify/functions/...)가 없는 주소.
  // index.html 이 가장 먼저 window.__STATIC_MODE__ 를 정해 둔다(?mode=static 으로도 켤 수 있음).
  var STATIC = Boolean(window.__STATIC_MODE__) || /(^|\.)github\.io$/i.test(window.location.hostname || '');
  var LS = {
    checks: 'eunseo.checks.v1',
    logs: 'eunseo.logs.v1',
    cache: 'eunseo.records.v1',
    prefs: 'eunseo.prefs.v1',
    profile: 'eunseo.profile.v1',
    speaking: 'eunseo.speaking.v1'   // 말하기 카드에서 켜 둔 언어(한·영·중·프·스)
  };
  var SPEAK_LANGS = ['ko', 'en', 'zh', 'fr', 'es', 'de', 'ru'];
  var SPEAK_SHORT = { ko: '한', en: '영', zh: '중', fr: '프', es: '스', de: '독', ru: '러' };
  var SPEAK_VOICE = { ko: 'ko-KR', en: 'en-US', zh: 'zh-CN', fr: 'fr-FR', es: 'es-ES', de: 'de-DE', ru: 'ru-RU' };
  var SPEAK_PER_CARD = 3;
  var ACTIVITIES = ['스스로 읽기', '집중듣기', '흘려듣기', '영상'];
  var WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];
  var FOCUS_BY_DAY = ['en', 'de', 'en', 'ko', 'zh', 'fr', 'ru']; // 일~토
  var FOCUS_NOTE = {
    en: '오늘은 영어 챕터북 읽는 날',
    ko: '오늘은 한글 동화 읽는 날',
    zh: '오늘은 학교 중국어 문장 날',
    fr: '오늘은 프랑스어 발음 놀이 날',
    es: '오늘은 스페인어 인사 놀이 날',
    de: '오늘은 독일어 알파벳 놀이 날',
    ru: '오늘은 러시아어 키릴 문자 놀이 날'
  };

  var DEFAULT_PROFILE = { name: '은서', levels: { en: 3, ko: 3, zh: 1, fr: 1, es: 1, de: 1, ru: 1 } };

  var state = {
    data: null,
    today: '',
    tab: 'guide',
    langFilter: 'all',
    typeFilter: 'all',
    stageFilter: 'all',
    q: '',
    records: [],
    sync: 'loading',
    missingColumns: [],
    form: { type: '책', lang: 'en', activity: '스스로 읽기' },
    lastGuess: '',
    saving: false,
    dataSource: '',
    speakOffset: { ko: 0, en: 0, zh: 0, fr: 0, es: 0, de: 0, ru: 0 },
    speakOn: { ko: true, en: true, zh: true, fr: true, es: true, de: true, ru: true },
    profile: { name: '은서', levels: { en: 3, ko: 3, zh: 1, fr: 1, es: 1, de: 1, ru: 1 } },
    levelOnly: false,
    kidDraft: null,
    kidMode: {}
  };

  /* ------------------------------------------------------------ helpers */
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function toISO(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function todayISO() { return toISO(new Date()); }
  function parseISO(s) {
    var p = String(s || '').split('-').map(Number);
    return new Date(p[0], (p[1] || 1) - 1, p[2] || 1);
  }
  function formatKoreanDate(iso) {
    var d = parseISO(iso);
    return d.getMonth() + 1 + '월 ' + d.getDate() + '일 ' + WEEKDAYS[d.getDay()] + '요일';
  }
  function monthLabel(iso) {
    var d = parseISO(iso);
    return d.getFullYear() + '년 ' + (d.getMonth() + 1) + '월';
  }
  function shortDate(iso) {
    var d = parseISO(iso);
    return d.getMonth() + 1 + '/' + d.getDate();
  }

  function readLS(key, fallback) {
    if (Object.prototype.hasOwnProperty.call(memStore, key)) return memStore[key];
    try {
      var raw = window.localStorage.getItem(key);
      if (raw) return JSON.parse(raw);
    } catch (e) { /* 파일로 열었거나 저장이 막힌 브라우저면 메모리에만 쌓습니다 */ }
    return fallback;
  }
  function writeLS(key, value) {
    memStore[key] = value;
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
    } catch (e) { /* 저장 공간이 가득 차거나 막혀 있으면 조용히 넘어갑니다 */ }
  }

  function hashStr(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i += 1) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function langMeta(code) {
    var list = (state.data && state.data.languages) || [];
    for (var i = 0; i < list.length; i += 1) if (list[i].code === code) return list[i];
    return { code: code, label: code, emoji: '', color: '#7a6552', soft: '#f4ece4' };
  }
  function langLabel(code) { return langMeta(code).label; }
  function langCodeOfLabel(label) {
    var list = (state.data && state.data.languages) || [];
    for (var i = 0; i < list.length; i += 1) if (list[i].label === label) return list[i].code;
    return '';
  }

  var toastTimer = null;
  var memStore = {}; // localStorage 가 막힌 환경(파일로 열기 등)에서도 이번 실행 동안은 기억
  function toast(message, isError) {
    var el = $('#toast');
    if (!el) return;
    el.textContent = message;
    el.className = 'toast' + (isError ? ' is-error' : '');
    el.hidden = false;
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () { el.hidden = true; }, 3200);
  }

  /* -------------------------------------------------------------- checks */
  function getChecks() { return readLS(LS.checks, {}) || {}; }
  function isChecked(date, key) {
    var day = getChecks()[date] || {};
    return Boolean(day[key]);
  }
  function setChecked(date, key, on) {
    var all = getChecks();
    var day = all[date] || {};
    if (on) day[key] = true;
    else delete day[key];
    if (Object.keys(day).length) all[date] = day;
    else delete all[date];
    writeLS(LS.checks, all);
  }
  function dayDone(date) { return Object.keys(getChecks()[date] || {}).length; }
  function totalSteps() {
    var langs = (state.data && state.data.languages) || [];
    var n = 0;
    langs.forEach(function (l) { n += courseTasksOf(l.code).length; });
    return n || 12;
  }

  /** 오늘 화면에 실제로 그려진 할 일의 키 — 체크 진행률은 이 키들만 셉니다. */
  function todayTaskKeys() {
    var langs = (state.data && state.data.languages) || [];
    var keys = [];
    langs.forEach(function (l) {
      courseTasksOf(l.code).forEach(function (t) { keys.push(t.key); });
    });
    return keys;
  }
  function todayDone() {
    var checks = getChecks()[state.today] || {};
    return todayTaskKeys().filter(function (k) { return checks[k]; }).length;
  }
  function streakDays() {
    var all = getChecks();
    var streak = 0;
    var cursor = new Date();
    // 오늘 아직 아무것도 안 했으면 어제부터 셉니다.
    if (!Object.keys(all[toISO(cursor)] || {}).length) cursor.setDate(cursor.getDate() - 1);
    while (Object.keys(all[toISO(cursor)] || {}).length) {
      streak += 1;
      cursor.setDate(cursor.getDate() - 1);
    }
    return streak;
  }

  /* -------------------------------------------------------- 아이 맞춤 설정 */
  function defaultProfile() {
    var fromData = state.data && state.data.meta && state.data.meta.defaultProfile;
    var base = fromData && fromData.levels ? fromData : DEFAULT_PROFILE;
    return {
      name: String(base.name || '은서'),
      levels: {
        en: Number(base.levels.en) || 3,
        ko: Number(base.levels.ko) || 3,
        zh: Number(base.levels.zh) || 1,
        fr: Number(base.levels.fr) || 1,
        es: Number(base.levels.es) || 1,
        de: Number(base.levels.de) || 1,
        ru: Number(base.levels.ru) || 1
      }
    };
  }

  function sanitizeProfile(raw) {
    var base = defaultProfile();
    if (!raw || typeof raw !== 'object') return base;
    var name = String(raw.name || '').trim().slice(0, 12);
    var out = { name: name || base.name, levels: {} };
    ['en', 'ko', 'zh', 'fr', 'es', 'de', 'ru'].forEach(function (code) {
      var v = Number(raw.levels && raw.levels[code]);
      out.levels[code] = v >= 1 && v <= 4 ? v : base.levels[code];
    });
    return out;
  }

  function levelTable(code) {
    var table = (state.data && state.data.levels) || {};
    return table[code] || null;
  }

  function stepsOf(code) {
    var table = levelTable(code);
    return (table && table.steps) || [];
  }

  function stepOf(code, tier) {
    var steps = stepsOf(code);
    var want = Number(tier);
    for (var i = 0; i < steps.length; i += 1) {
      if (Number(steps[i].tier) === want) return steps[i];
    }
    return steps[0] || null;
  }

  function levelOf(code) {
    var lv = state.profile && state.profile.levels ? state.profile.levels[code] : 0;
    return Number(lv) || 0;
  }

  function childName() {
    return (state.profile && state.profile.name) || '은서';
  }

  function loadProfile() {
    var saved = readLS(LS.profile, null);
    state.profile = sanitizeProfile(saved || defaultProfile());
    return state.profile;
  }

  function saveProfile(profile) {
    state.profile = sanitizeProfile(profile);
    writeLS(LS.profile, state.profile);
    return state.profile;
  }

  function profileSummary(profile) {
    var p = profile || state.profile;
    var langs = (state.data && state.data.languages) || [];
    return langs.map(function (l) {
      var tier = (p.levels && p.levels[l.code]) || 0;
      var step = stepOf(l.code, tier);
      return l.label + ' ' + (step ? step.short : 'Step ' + tier);
    }).join(' · ');
  }

  function applyProfile() {
    var name = childName();
    var h1 = $('#appTitle');
    if (h1) h1.textContent = name + '의 다국어 놀이터';
    var chip = $('#kidChipName');
    if (chip) chip.textContent = name;
    // 은서 설정 모달 — 제목과 안쪽 '맞춤' 칸 이름도 같이 바뀐다
    var settingsTitle = $('#settingsTitle');
    if (settingsTitle) settingsTitle.textContent = name + ' 설정';
    var sectionTitle = $('#kidSectionTitle');
    if (sectionTitle) sectionTitle.textContent = '👧 ' + name + ' 맞춤';
    var chipBtn = $('#kidChip');
    if (chipBtn && chipBtn.setAttribute) {
      chipBtn.setAttribute('title', name + ' 설정 — 이름·난이도, Google 드라이브 자동 저장, 사진 읽기 키');
    }
    var label = $('#fReviewLabel');
    if (label) label.textContent = name + '의 한 줄 독후감';
    var review = $('#fReview');
    if (review && review.setAttribute) review.setAttribute('placeholder', name + '가 오늘 읽은 책에서 제일 재미있었던 건?');
    if (typeof document !== 'undefined') {
      document.title = name + '의 다국어 놀이터 🍬';
      var desc = document.querySelector ? document.querySelector('meta[name="description"]') : null;
      if (desc && desc.setAttribute) {
        desc.setAttribute('content', name + '의 7개국어(영어·한글·중국어·프랑스어·스페인어·독일어·러시아어) 독서·영상 놀이터');
      }
    }
  }

  function renderKidLevels() {
    var box = $('#kidLevels');
    if (!box) return;
    var langs = (state.data && state.data.languages) || [];
    var draft = state.kidDraft || state.profile;
    box.innerHTML = langs.map(function (l) {
      var code = l.code;
      var table = levelTable(code) || {};
      var survey = table.survey || { question: '', options: [] };
      var steps = stepsOf(code);
      var now = Number(draft.levels && draft.levels[code]) || levelOf(code);
      var mode = state.kidMode[code] || 'survey';
      var nowStep = stepOf(code, now);
      var opts = (survey.options || []).map(function (o) {
        var st = stepOf(code, o.tier);
        return '<button type="button" class="kid-opt' + (Number(o.tier) === now ? ' is-on' : '') + '" data-tier="' + o.tier + '">' +
          '<b>' + esc(st ? st.short : 'Step ' + o.tier) + '</b>' +
          '<span>' + esc(o.text) + '</span></button>';
      }).join('');
      var stepBtns = steps.map(function (s) {
        var counts = [];
        if (s.books) counts.push('책 ' + s.books);
        if (s.videos) counts.push('영상 ' + s.videos);
        return '<button type="button" class="kid-step' + (Number(s.tier) === now ? ' is-on' : '') + '" data-tier="' + s.tier + '">' +
          '<b>' + esc(s.short) + '</b>' +
          '<span>' + esc(s.standard) + '</span>' +
          '<em>' + esc(s.detail || '') + (counts.length ? ' · ' + counts.join(' · ') : '') + '</em></button>';
      }).join('');
      return '<section class="kid-lang" data-lang="' + code + '">' +
        '<div class="kid-lang-head"><span class="kid-lang-name">' + l.emoji + ' ' + esc(l.label) + '</span>' +
        '<span class="kid-now">지금 ' + esc(nowStep ? nowStep.short : '') + '</span></div>' +
        '<div class="kid-tabs" role="tablist">' +
        '<button type="button" class="kid-tab' + (mode === 'survey' ? ' is-on' : '') + '" data-mode="survey" data-lang="' + code + '">설문으로 고르기</button>' +
        '<button type="button" class="kid-tab' + (mode === 'step' ? ' is-on' : '') + '" data-mode="step" data-lang="' + code + '">단계 직접 고르기</button>' +
        '</div>' +
        '<div class="kid-panel" data-panel="survey"' + (mode === 'survey' ? '' : ' hidden') + '>' +
        '<p class="kid-q">' + esc(survey.question || '') + '</p>' +
        '<div class="kid-options">' + opts + '</div></div>' +
        '<div class="kid-panel" data-panel="step"' + (mode === 'step' ? '' : ' hidden') + '>' +
        '<div class="kid-steps">' + stepBtns + '</div></div>' +
        '</section>';
    }).join('') || '<p class="form-note">자료를 먼저 불러와 주세요.</p>';
  }

  /* ------------------------------------------- 은서 설정 모달
     이름·난이도, Google 드라이브 자동 저장, 사진 읽기(Gemini) 키를 한 모달에 모은다.
     헤더의 '👧 은서 · 설정' 칩 하나가 이 모달을 열고, 연결이 끝난 카드는 한 줄로 접혀 있다.
     탭 본문에는 필요할 때만 한 줄 안내(#driveHint)를 남긴다. */
  function openSettings() {
    var modal = $('#settingsModal');
    if (!modal) return;
    // 이름·난이도 초안은 열 때마다 지금 값에서 새로 시작한다
    state.kidDraft = sanitizeProfile(state.profile);
    state.kidMode = {};
    var input = $('#kidName');
    if (input) input.value = state.kidDraft.name;
    var note = $('#kidNote');
    if (note) { note.textContent = ''; note.className = 'form-note'; }
    renderKidLevels();
    modal.hidden = false;
    var closeBtn = $('#settingsClose');
    if (closeBtn && closeBtn.focus) {
      try { closeBtn.focus({ preventScroll: true }); } catch (err) { closeBtn.focus(); }
    }
    // 카드 안의 상태(드라이브 연결·키 유무)를 열 때마다 최신으로 맞춘다
    if (window.EunseoDrive && window.EunseoDrive.render) window.EunseoDrive.render();
    if (window.ZhReader && window.ZhReader.renderGemini) window.ZhReader.renderGemini();
  }

  function closeSettings() {
    var modal = $('#settingsModal');
    if (modal) modal.hidden = true;
    state.kidDraft = null;
  }

  function bindSettings() {
    var closeBtn = $('#settingsClose');
    if (closeBtn) closeBtn.addEventListener('click', closeSettings);
    var modal = $('#settingsModal');
    if (modal) {
      modal.addEventListener('click', function (e) {
        if (e.target === modal) closeSettings();
      });
    }
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && modal && !modal.hidden) closeSettings();
    });
    // 탭 본문의 한 줄 안내·상태 배지에 있는 '설정 열기'도 같은 모달을 연다
    document.addEventListener('click', function (e) {
      var pick = e.target && e.target.closest ? e.target.closest('[data-open-settings]') : null;
      if (!pick) return;
      e.preventDefault();
      openSettings();
    });
  }

  function confirmKidModal() {
    var draft = sanitizeProfile(state.kidDraft || state.profile);
    var input = $('#kidName');
    var typed = input ? String(input.value || '').trim() : '';
    if (typed) draft.name = typed.slice(0, 12);
    saveProfile(draft);
    state.kidDraft = null;
    closeSettings();
    applyProfile();
    renderGuide();
    renderLibrary();
    renderFormStatic();
    toast(draft.name + ' 맞춤으로 바꿨어요 · ' + profileSummary(draft));
  }

  function pickTierFor(code) {
    return levelOf(code);
  }

  function bindKid() {
    // 헤더의 '👧 은서 · 설정' 칩 하나가 설정 모달을 연다
    var chip = $('#kidChip');
    if (chip) chip.addEventListener('click', openSettings);
    var saveBtn = $('#kidSave');
    if (saveBtn) saveBtn.addEventListener('click', confirmKidModal);
    var resetBtn = $('#kidReset');
    if (resetBtn) {
      resetBtn.addEventListener('click', function () {
        state.kidDraft = defaultProfile();
        state.kidMode = {};
        var input = $('#kidName');
        if (input) input.value = state.kidDraft.name;
        renderKidLevels();
        toast('기본값(' + state.kidDraft.name + ')으로 되돌렸어요');
      });
    }
    var levels = $('#kidLevels');
    if (levels) {
      levels.addEventListener('click', function (e) {
        var tab = e.target.closest ? e.target.closest('.kid-tab') : null;
        if (tab) {
          state.kidMode[tab.getAttribute('data-lang')] = tab.getAttribute('data-mode');
          renderKidLevels();
          return;
        }
        var pick = e.target.closest ? e.target.closest('[data-tier]') : null;
        if (!pick) return;
        var section = pick.closest('.kid-lang');
        var code = section ? section.getAttribute('data-lang') : '';
        var tier = Number(pick.getAttribute('data-tier')) || 0;
        if (!code || !tier) return;
        if (!state.kidDraft) state.kidDraft = sanitizeProfile(state.profile);
        state.kidDraft.levels[code] = tier;
        renderKidLevels();
      });
    }
    var nameInput = $('#kidName');
    if (nameInput) {
      nameInput.addEventListener('input', function () {
        if (!state.kidDraft) state.kidDraft = sanitizeProfile(state.profile);
        state.kidDraft.name = String(nameInput.value || '');
      });
    }
    // 모달 배경 탭·Esc 닫기는 bindSettings 가 맡는다
  }

  /* ---------------------------------------------------------------- init */
  document.addEventListener('DOMContentLoaded', function () {
    state.today = todayISO();
    state.langFilter = 'all';
    state.typeFilter = 'all';
    state.stageFilter = 'all';
    bindTabs();
    bindForm();
    bindLibrary();
    bindScanner();
    bindKid();
    bindSettings();
    watchNetlifyBadge();

    var prefs = readLS(LS.prefs, {}) || {};
    if (prefs.tab) state.tab = prefs.tab;
    if (prefs.langFilter) state.langFilter = prefs.langFilter;
    if (prefs.typeFilter) state.typeFilter = prefs.typeFilter;

    loadProfile();
    applyProfile();
    loadSpeakPrefs();

    loadData();

    // Google 드라이브 병합(gdrive)으로 이 기기 기록이 바뀌면 목록·통계를 다시 그린다
    document.addEventListener('eunseo:data-merged', function () { loadRecords(); });
  });

  function fetchJson(url) {
    return fetch(url, { cache: 'no-cache' }).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    });
  }

  function usableData(data) {
    return Boolean(data && Array.isArray(data.items) && data.items.length && data.languages && data.roadmap);
  }

  function loadLibrary() {
    // ① 단일 HTML 미리보기: 자료를 window.__LIB_DATA__ 로 들고 있어요(파일로 열어도 동작)
    if (window.__LIB_DATA__) return Promise.resolve({ data: window.__LIB_DATA__, source: 'preview' });
    // ② 파일로 연 경우(file://)에는 함수를 부를 수 없어 내장 자료를 씁니다
    if (FILE_MODE) {
      return fetchJson(LIB_FILE).then(function (data) { return { data: data, source: 'file' }; });
    }
    // ③ 정적 호스팅(GitHub Pages): 서버 함수가 없으니 부르지 않고 내장 자료만 씁니다(404 요청 0건)
    if (STATIC) {
      return fetchJson(LIB_FILE).then(function (data) { return { data: data, source: 'static' }; });
    }
    // ④ 배포본(Netlify): 노션 자료 목록(/.netlify/functions/library) → 실패하면 내장 자료
    return fetchJson(LIB_API)
      .then(function (payload) {
        if (!usableData(payload)) throw new Error('자료 형식이 올바르지 않아요');
        return { data: payload, source: payload.source || 'notion' };
      })
      .catch(function () {
        return fetchJson(LIB_FILE).then(function (data) { return { data: data, source: 'file' }; });
      });
  }

  function loadData() {
    loadLibrary()
      .then(function (result) {
        var data = result.data;
        if (!usableData(data)) throw new Error('자료를 읽지 못했어요');
        state.dataSource = result.source;
        state.data = data;
        if (!readLS(LS.profile, null)) state.profile = defaultProfile();
        applyProfile();
        var d = parseISO(state.today);
        var focus = FOCUS_BY_DAY[d.getDay()] || 'en';
        state.form.lang = focus;
        setTodayLabel();
        renderGuide();
        renderLibrary();
        renderFormStatic();
        loadRecords(false);
        switchTab(state.tab, true);
      })
      .catch(function (err) {
        var main = $('#main');
        if (main) {
          main.innerHTML =
            '<div class="empty" style="margin-top:40px"><b>자료를 불러오지 못했어요.</b><br />' +
            '인터넷 연결을 확인하고 새로고침해 주세요.<br /><span style="font-size:12px">(' + esc(err.message) + ')</span></div>';
        }
      });
  }

  function setTodayLabel() {
    var el = $('#todayLabel');
    if (el) el.textContent = formatKoreanDate(state.today);
    var sd = $('#streakDays');
    if (sd) sd.textContent = String(streakDays());
    var mb = $('#monthLabel');
    if (mb) mb.textContent = monthLabel(state.today);
  }

  /* ---------------------------------------------------------------- tabs */
  function bindTabs() {
    $$('.tab').forEach(function (btn) {
      btn.addEventListener('click', function () { switchTab(btn.getAttribute('data-tab')); });
    });
  }

  function switchTab(name, silent) {
    if (!name) return;
    state.tab = name;
    $$('.tab').forEach(function (btn) {
      var on = btn.getAttribute('data-tab') === name;
      btn.classList.toggle('is-on', on);
      if (on) btn.setAttribute('aria-current', 'page');
      else btn.removeAttribute('aria-current');
    });
    $$('.view').forEach(function (view) {
      view.hidden = view.getAttribute('data-view') !== name;
    });
    var prefs = readLS(LS.prefs, {}) || {};
    prefs.tab = name;
    writeLS(LS.prefs, prefs);
    // '중국어 읽기'를 열면 노션에서 책 목록을 새로 받아 온다 (다른 기기에서 더한 책까지)
    if (name === 'zhread' && window.ZhReader && window.ZhReader.refreshFromServer) {
      var s = window.ZhReader.state && window.ZhReader.state.sync;
      if (!s || !s.at || Date.now() - s.at > 20 * 1000) window.ZhReader.refreshFromServer();
    }
    if (!silent) window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  /* --------------------------------------------------------------- guide */
  function focusLangToday() {
    var d = parseISO(state.today);
    return FOCUS_BY_DAY[d.getDay()] || 'en';
  }

  function dailyPick(lang, type) {
    var all = state.data.items.filter(function (i) { return i.lang === lang && i.type === type; });
    if (!all.length) return null;
    var tier = levelOf(lang);
    var pool = all;
    if (tier) {
      var exact = all.filter(function (i) { return Number(i.tier) === tier; });
      if (exact.length) {
        pool = exact;
      } else {
        var near = all.filter(function (i) { return Math.abs(Number(i.tier) - tier) === 1; });
        if (near.length) pool = near;
      }
    }
    var seed = state.today + ':' + lang + ':' + type + ':' + (tier || 0);
    return pool[hashStr(seed) % pool.length];
  }

  /* ------------------------------------------------- 스텝별 오늘의 코스 할 일 */
  /** 아이의 지금 단계에 맞는 코스 할 일. 노션 표에 없으면 예전 로드맵 단계로 대신합니다. */
  function courseTasksOf(code) {
    var tier = levelOf(code) || 1;
    var all = (state.data && state.data.courseTasks) || [];
    var mine = all.filter(function (t) { return t && t.lang === code; });
    var out = [];
    if (mine.length) {
      var exact = mine.filter(function (t) { return Number(t.tier) === tier; });
      if (!exact.length) {
        // 그 단계가 비어 있으면 가장 가까운 단계로 (위→아래) 채웁니다
        var tiers = mine.map(function (t) { return Number(t.tier); });
        var best = tiers.reduce(function (a, b) {
          return Math.abs(b - tier) < Math.abs(a - tier) ? b : a;
        }, tiers[0]);
        exact = mine.filter(function (t) { return Number(t.tier) === best; });
      }
      out = exact.map(function (t, i) {
        return {
          key: 'ct:' + code + ':' + t.tier + ':' + (t.no || i + 1),
          label: t.task,
          hint: t.hint || '',
          tier: Number(t.tier) || tier
        };
      });
    }
    if (out.length) return out;
    var road = (state.data && state.data.roadmap && state.data.roadmap[code]) || {};
    return (road.steps || []).map(function (s) {
      return { key: code + ':' + s.key, label: s.label, hint: s.hint, tier: tier };
    });
  }

  /* --------------------------------------------- 매일 말하기 카드 (4개 언어) */
  function todaySlice(list, size, offset) {
    var pool = list || [];
    var total = pool.length;
    if (!total) return { items: [], total: 0, group: 1 };
    var base = hashStr('daily:' + state.today) % total;
    var from = (base + (offset || 0) * size) % total;
    var picked = [];
    for (var i = 0; i < size && i < total; i += 1) picked.push(pool[(from + i) % total]);
    return { items: picked, total: total, group: (offset || 0) + 1 };
  }

  function loadSpeakPrefs() {
    var saved = readLS(LS.speaking, null) || {};
    var on = saved.on || saved;
    SPEAK_LANGS.forEach(function (code) {
      state.speakOn[code] = on && on[code] !== undefined ? Boolean(on[code]) : true;
    });
    return state.speakOn;
  }

  function saveSpeakPrefs() {
    writeLS(LS.speaking, { on: state.speakOn });
  }

  function toggleSpeak(code) {
    state.speakOn[code] = !state.speakOn[code];
    saveSpeakPrefs();
    renderSpeakChips();
    renderTodayCards();
  }

  function renderSpeakChips() {
    var box = $('#speakChips');
    if (!box) return;
    var langs = (state.data && state.data.languages) || [];
    box.innerHTML = SPEAK_LANGS.map(function (code) {
      var meta = langMeta(code);
      var on = Boolean(state.speakOn[code]);
      var label = SPEAK_SHORT[code] || (meta.label || code).slice(0, 1);
      var name = langs.length ? meta.label : SPEAK_SHORT[code];
      return '<button type="button" class="speak-chip' + (on ? ' is-on' : '') + '" data-speak-toggle="' + code + '"' +
        ' aria-pressed="' + (on ? 'true' : 'false') + '" title="' + esc(name + (on ? ' 켜짐 — 눌러서 끄기' : ' 꺼짐 — 눌러서 켜기')) + '">' +
        '<span class="sc-emoji">' + esc(meta.emoji || '') + '</span>' + esc(label) + '</button>';
    }).join('');
  }

  /** 한 언어의 오늘 문장 후보 — 그 언어·아이 단계의 문장만. 노션 표가 없으면 예전 자료로 대신합니다. */
  function speakPool(lang) {
    var data = state.data || {};
    var tier = levelOf(lang) || 1;
    var all = (data.speaking || []).filter(function (s) { return s && s.lang === lang && s.text; });
    if (all.length) {
      var exact = all.filter(function (s) { return Number(s.tier) === tier; });
      var usedTier = tier;
      if (!exact.length) {
        var tiers = all.map(function (s) { return Number(s.tier); });
        usedTier = tiers.reduce(function (a, b) { return Math.abs(b - tier) < Math.abs(a - tier) ? b : a; }, tiers[0]);
        exact = all.filter(function (s) { return Number(s.tier) === usedTier; });
      }
      return { items: exact, tier: usedTier, from: 'table' };
    }
    // 예전 자료 호환 — 중국어 100문장 / 프랑스어 60단어
    if (lang === 'zh') {
      return {
        items: (data.chineseSentences || []).map(function (s, i) {
          return { no: s.no || i + 1, situation: s.situation, text: s.zh, reading: s.pinyin, ko: s.ko };
        }),
        tier: 0,
        from: 'legacy'
      };
    }
    if (lang === 'fr') {
      return {
        items: (data.frenchWords || []).map(function (w, i) {
          return { no: w.no || i + 1, situation: w.topic, text: w.fr, reading: w.reading, ko: w.ko };
        }),
        tier: 0,
        from: 'legacy'
      };
    }
    return { items: [], tier: 0, from: '' };
  }

  function speakSlice(lang, size, offset) {
    var pool = speakPool(lang).items || [];
    var total = pool.length;
    if (!total) return { items: [], total: 0, group: 1, tier: 0 };
    var base = hashStr('speak:' + state.today + ':' + lang);
    var from = (base + (offset || 0) * size) % total;
    var picked = [];
    for (var i = 0; i < size && i < total; i += 1) picked.push(pool[(from + i) % total]);
    return { items: picked, total: total, group: (offset || 0) + 1, tier: speakPool(lang).tier };
  }

  function speakItemHtml(item, lang) {
    var meta = langMeta(lang);
    var text = String(item.text || '');
    var tip = String(item.tip || '');
    var ko = String(item.ko || '');
    // 영어는 한글 독음 없이 — 중국어 병음 등 다른 언어만 발음 줄을 보여 준다
    var reading = lang === 'en' ? '' : String(item.reading || '');
    return (
      '<li class="speak-item" data-lang="' + lang + '">' +
      '<div class="si-copy">' +
      '<div class="si-top"><span class="si-text">' + esc(text) + '</span>' +
      (item.situation ? '<span class="s-tag">' + esc(item.situation) + '</span>' : '') + '</div>' +
      (reading ? '<div class="si-reading">' + esc(reading) + '</div>' : '') +
      (ko ? '<div class="si-ko">' + esc(ko) + '</div>' : '') +
      (tip ? '<div class="si-tip">' + (lang === 'ko' ? '🇬🇧 ' : '💡 ') + esc(tip) + '</div>' : '') +
      '</div>' +
      '<button type="button" class="say-btn" data-speak="' + SPEAK_VOICE[lang] + '" data-text="' + esc(text) + '"' +
      ' aria-label="' + esc(meta.label + '로 듣기') + ' " title="소리 내어 듣기">🔊</button>' +
      '</li>'
    );
  }

  function speakCardHtml(lang) {
    var meta = langMeta(lang);
    var slice = speakSlice(lang, SPEAK_PER_CARD, state.speakOffset[lang] || 0);
    if (!slice.items.length) return '';
    var step = stepOf(lang, levelOf(lang));
    var stepLabel = slice.tier ? 'Step ' + slice.tier : (step ? step.short : '');
    return (
      '<article class="today-card today-' + lang + '" data-speak-card="' + lang + '">' +
      '<div class="tc-head"><h3>' + meta.emoji + ' ' + esc(meta.label) + ' 학교에서 쓰는 말' +
      (stepLabel ? ' <span class="tc-step">' + esc(stepLabel) + '</span>' : '') + '</h3>' +
      '<span>오늘 ' + slice.items.length + '문장</span></div>' +
      '<ol class="speak-list">' + slice.items.map(function (it) { return speakItemHtml(it, lang); }).join('') + '</ol>' +
      '<div class="tc-foot"><button type="button" class="mini-btn" data-speak-more="' + lang + '">다른 문장 보기</button>' +
      '<span class="tc-count">전체 ' + slice.total + '문장 · ' + slice.group + '번째 묶음</span></div>' +
      '</article>'
    );
  }

  function renderTodayCards() {
    var box = $('#guideToday');
    if (!box) return;
    var html = SPEAK_LANGS.filter(function (code) { return state.speakOn[code]; })
      .map(speakCardHtml)
      .join('');
    if (!html) {
      box.innerHTML = '<div class="empty">말하기 카드를 모두 껐어요. 제목 옆 <b>한·영·중·프·스·독·러</b> 칩을 눌러 다시 켜 보세요.</div>';
      return;
    }
    box.innerHTML = html;
  }

  function speakText(text, lang) {
    var synth = window.speechSynthesis;
    var Utter = window.SpeechSynthesisUtterance;
    if (!synth || typeof Utter !== 'function') {
      toast('이 브라우저에서는 소리로 읽어 주기를 쓸 수 없어요', true);
      return;
    }
    // 중국어는 조금 느리게, 나머지는 0.85배로 — 말하기 카드는 책과 달리 늘 이 속도예요
    var base = lang.indexOf('zh') === 0 ? 0.8 : 0.85;
    try {
      // 안드로이드 크롬에서 소리가 씹히지 않도록 공용 도우미(js/tts.js)에 맡긴다
      if (window.EunseoTTS && typeof window.EunseoTTS.speak === 'function') {
        if (!window.EunseoTTS.speak(text, lang, base)) toast('읽을 글이 없어요', true);
        return;
      }
      synth.cancel();
      var utter = new Utter(String(text || ''));
      utter.lang = lang;
      utter.rate = base;
      var voices = synth.getVoices ? synth.getVoices() : [];
      var want = String(lang).slice(0, 2).toLowerCase();
      for (var i = 0; i < voices.length; i += 1) {
        if (voices[i].lang && String(voices[i].lang).toLowerCase().indexOf(want) === 0) {
          utter.voice = voices[i];
          break;
        }
      }
      synth.speak(utter);
    } catch (err) {
      toast('소리로 읽어 주지 못했어요', true);
    }
  }

  function renderGuide() {
    var total = totalSteps();
    var done = todayDone();
    var pct = Math.round((done / total) * 100);
    var focus = focusLangToday();

    var hero = $('#guideHero');
    if (hero) {
      hero.innerHTML =
        '<div class="hero">' +
        '<div class="hero-copy">' +
        '<p class="hero-eyebrow">' + esc(formatKoreanDate(state.today)) + '</p>' +
        '<h2 class="hero-title">안녕, ' + esc(childName()) + '! 🌞</h2>' +
        '<p class="hero-sub">오늘 미션 <b>' + done + '/' + total + '</b> · ' +
        (done === 0 ? '20분만 책이랑 놀아 볼까요?' : done === total ? '오늘 미션 모두 끝! 최고예요 🎉' : '아주 잘하고 있어요!') +
        '</p></div>' +
        '<div class="ring" style="--p:' + pct + '" role="img" aria-label="오늘 진행률 ' + pct + '퍼센트">' +
        '<div class="ring-inner"><span class="ring-num">' + pct + '%</span><span class="ring-cap">오늘</span></div>' +
        '</div></div>';
    }

    var pickBox = $('#guidePick');
    if (pickBox) {
      var book = dailyPick(focus, 'book');
      var video = dailyPick(focus, 'video');
      if (!video) {
        var withVideo = state.data.languages.filter(function (l) {
          return state.data.items.some(function (i) { return i.lang === l.code && i.type === 'video'; });
        });
        if (withVideo.length) {
          var alt = withVideo[hashStr(state.today + focus) % withVideo.length];
          video = dailyPick(alt.code, 'video');
        }
      }
      var meta = langMeta(focus);
      var focusStep = stepOf(focus, levelOf(focus));
      pickBox.innerHTML =
        '<div class="pick-wrap">' +
        '<div class="pick-head"><h2>' + meta.emoji + ' 오늘의 추천</h2><span>' +
        (focusStep ? esc(focusStep.short + ' 기준 · ') : '') + esc(FOCUS_NOTE[focus] || '') + '</span></div>' +
        '<div class="pick-grid">' +
        (book ? pickCard(book) : '') +
        (video ? pickCard(video) : '') +
        '</div></div>';
    }

    var courses = $('#guideCourses');
    if (courses) {
      courses.innerHTML = state.data.languages.map(courseHtml).join('');
    }
    renderSpeakChips();

    var foot = $('#guideFootnote');
    if (foot) {
      foot.innerHTML =
        '오늘의 추천과 말하기 카드는 날짜에 따라 매일 바뀌어요. 미션은 눌러서 체크하면 기억해 둘게요.<br />' +
        esc((state.data.meta && state.data.meta.disclaimer) || '');
    }

    renderTodayCards();

    var sd = $('#streakDays');
    if (sd) sd.textContent = String(streakDays());
  }

  function pickCard(item) {
    var meta = langMeta(item.lang);
    return (
      '<article class="pick-card">' +
      '<div class="pc-top">' +
      '<span class="badge badge-lang" style="--soft:' + esc(meta.soft) + ';--fg:' + esc(meta.color) + '">' + meta.emoji + ' ' + esc(meta.label) + '</span>' +
      '<span class="badge badge-type">' + (item.type === 'book' ? '📖 책' : '🎬 영상') + '</span>' +
      '<span class="badge">' + esc(item.level) + '</span>' +
      '</div>' +
      '<h3>' + esc(item.title) + '</h3>' +
      (item.subtitle ? '<p class="pc-sub">' + esc(item.subtitle) + '</p>' : '') +
      (item.note ? '<p class="pc-note">' + esc(item.note) + '</p>' : '') +
      (sourceLine(item) ? '<p class="pc-sub">' + esc(sourceLine(item)) + '</p>' : '') +
      '<div class="pick-actions">' + itemActions(item) + '</div>' +
      '</article>'
    );
  }

  function youtubeSearch(q) {
    return 'https://www.youtube.com/results?search_query=' + encodeURIComponent(q || '');
  }

  function fmtDuration(sec) {
    var s = Number(sec) || 0;
    if (!s) return '';
    var m = Math.round(s / 60);
    if (m < 60) return m + '분';
    return Math.floor(m / 60) + '시간' + (m % 60 ? ' ' + (m % 60) + '분' : '');
  }

  function bookLinkLabel(url) {
    var u = String(url || '');
    if (/search\.bilibili\.com/.test(u)) return '🔎 빌리빌리에서 찾기';
    if (/bilibili\.com\/video/.test(u)) return '🎬 빌리빌리에서 보기';
    if (/youtube\.com\/results/.test(u)) return '🎧 낭독 찾기';
    return '🎧 낭독 듣기';
  }

  function itemActions(item) {
    var out = '';
    if (item.type === 'video') {
      var used = {};
      if (item.bilibiliDirect) {
        out += '<a class="btn btn-primary" href="' + esc(item.bilibiliDirect) + '" target="_blank" rel="noopener noreferrer">▶ 빌리빌리에서 보기</a>';
        used[item.bilibiliDirect] = true;
      }
      if (item.url && !used[item.url]) {
        var onBili = /bilibili\.com/.test(item.url);
        var label = item.bilibiliDirect ? '유튜브에서 보기' : (onBili ? '빌리빌리에서 보기' : '▶ 바로 재생');
        var kind = item.bilibiliDirect ? 'btn-soft' : 'btn-primary';
        out += '<a class="btn ' + kind + '" href="' + esc(item.url) + '" target="_blank" rel="noopener noreferrer">' + label + '</a>';
        used[item.url] = true;
      }
      if (!item.bilibiliDirect) {
        if (item.bilibiliUrl && !item.bilibili) {
          out += '<a class="btn btn-soft" href="' + esc(item.bilibiliUrl) + '" target="_blank" rel="noopener noreferrer">빌리빌리에서 찾기</a>';
        } else if (item.guideUrl && item.guideUrl !== item.url) {
          out += '<a class="btn btn-soft" href="' + esc(item.guideUrl) + '" target="_blank" rel="noopener noreferrer">공식 채널</a>';
        }
      }
      if (!item.url && item.searchQ) {
        out += '<a class="btn btn-primary" href="' + esc(youtubeSearch(item.searchQ)) + '" target="_blank" rel="noopener noreferrer">유튜브에서 찾기</a>';
      }
    } else {
      // 책: 바로 읽을 수 있는 1:1 링크가 있으면 그것을 첫 버튼으로 두고,
      // 없을 때만 유튜브 낭독 검색으로 안내합니다(빈 검색 결과로 헤매지 않게).
      var readHref = item.url || '';
      if (item.readAloudUrl) {
        out += '<a class="btn btn-primary" href="' + esc(item.readAloudUrl) + '" target="_blank" rel="noopener noreferrer">' + bookLinkLabel(item.readAloudUrl) + '</a>';
      } else if (readHref) {
        out += '<a class="btn btn-primary" href="' + esc(readHref) + '" target="_blank" rel="noopener noreferrer">' + (item.free ? '📖 무료로 읽기' : '📖 사이트에서 읽기') + '</a>';
      } else if (item.searchQ) {
        out += '<a class="btn btn-primary" href="' + esc(youtubeSearch(item.searchQ)) + '" target="_blank" rel="noopener noreferrer">🎧 낭독 찾기</a>';
      }
      if (readHref && item.readAloudUrl) {
        out += '<a class="btn btn-soft" href="' + esc(readHref) + '" target="_blank" rel="noopener noreferrer">' + (item.free ? '📖 무료로 읽기' : '사이트 열기') + '</a>';
      }
      // 한국어(한글) 책은 Open Library에서 찾아도 쓸모가 없어 '도서관에서 찾기' 버튼을 달지 않습니다.
      // 오늘의 추천 카드와 라이브러리 카드가 모두 이 함수를 거치므로 두 곳이 함께 빠집니다.
      if (item.readUrl && item.lang !== 'ko') {
        out += '<a class="btn btn-soft" href="' + esc(item.readUrl) + '" target="_blank" rel="noopener noreferrer">' + esc(item.readLabel || '도서관에서 찾기') + '</a>';
      }
    }
    out += '<button type="button" class="btn" data-log-item="' + esc(item.id) + '">기록하기</button>';
    return out;
  }

  function sourceLine(item) {
    // 노션 표에 적어 둔 출처·낭독 설명(예: 'PBS KIDS · 27분')이 있으면 그대로 보여 줍니다
    if (item.sourceLabel) return item.sourceLabel;
    if (item.type === 'video') {
      var bits = [];
      if (item.channel) bits.push(item.channel);
      if (item.seconds) bits.push(fmtDuration(item.seconds));
      if (item.guideUrl) bits.push('공식 사이트');
      return bits.join(' · ');
    }
    var parts = [];
    if (item.readAloudChannel) parts.push('낭독: ' + item.readAloudChannel);
    if (item.readAloudSeconds) parts.push(fmtDuration(item.readAloudSeconds));
    return parts.join(' · ');
  }

  function courseHtml(lang) {
    var meta = langMeta(lang.code);
    var road = state.data.roadmap[lang.code];
    var checks = getChecks()[state.today] || {};
    var doneCount = 0;

    var tasks = courseTasksOf(lang.code);
    var steps = tasks.map(function (step) {
      var key = step.key;
      var on = Boolean(checks[key]);
      if (on) doneCount += 1;
      return (
        '<label class="step' + (on ? ' is-done' : '') + '" data-check="' + esc(key) + '">' +
        '<input type="checkbox"' + (on ? ' checked' : '') + ' />' +
        '<span class="step-box" aria-hidden="true">✓</span>' +
        '<span class="step-copy"><span class="step-text">' + esc(step.label) + '</span>' +
        '<span class="step-hint">' + esc(step.hint) + '</span></span>' +
        '</label>'
      );
    }).join('');

    var book = dailyPick(lang.code, 'book');
    var video = dailyPick(lang.code, 'video');
    var links = '';
    if (book) {
      var bookHref = book.readAloudUrl || book.url || (book.searchQ ? youtubeSearch(book.searchQ) : '');
      links +=
        '<a class="mini-btn" href="' + esc(bookHref) + '" target="_blank" rel="noopener noreferrer">' +
        '📖 오늘의 책: ' + esc(shortTitle(book.title)) + '</a>';
    }
    if (video) {
      links +=
        '<a class="mini-btn" href="' + esc(video.url || youtubeSearch(video.searchQ)) + '" target="_blank" rel="noopener noreferrer">' +
        '🎬 오늘의 영상: ' + esc(shortTitle(video.title)) + '</a>';
    }

    var tips = (road.tips || []).map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('');

    var step = stepOf(lang.code, levelOf(lang.code));
    return (
      '<article class="course" data-open="true">' +
      '<button type="button" class="course-head" data-toggle-course aria-expanded="true">' +
      '<span class="course-emoji" style="background:' + esc(meta.soft) + '">' + meta.emoji + '</span>' +
      '<span class="course-titles">' +
      '<h3>' + esc(meta.label) + ' <span class="stage-pill">' + esc(step ? step.short : road.stage) + '</span></h3>' +
      '<p>' + esc(step ? step.standard : '') + ' · ' + esc(road.weekly) + '</p>' +
      '</span>' +
      '<span class="course-progress">' + doneCount + '/' + tasks.length + '</span>' +
      '</button>' +
      '<div class="course-body">' +
      '<div class="steps">' + steps + '</div>' +
      (links ? '<div class="course-links">' + links + '</div>' : '') +
      '<details class="course-tips"><summary>이렇게 하면 좋아요</summary><ul>' + tips + '</ul></details>' +
      '<p class="course-next">' + esc(road.next) + '</p>' +
      '</div></article>'
    );
  }

  function shortTitle(title) {
    var t = String(title || '');
    return t.length > 18 ? t.slice(0, 17) + '…' : t;
  }

  /* ------------------------------------------------------------- library */
  function bindLibrary() {
    var langBox = $('#langFilter');
    if (langBox) {
      langBox.addEventListener('click', function (e) {
        var chip = e.target.closest('.chip');
        if (!chip) return;
        state.langFilter = chip.getAttribute('data-value');
        state.stageFilter = 'all';
        savePrefs();
        renderLibrary();
      });
    }
    var typeBox = $('#typeFilter');
    if (typeBox) {
      typeBox.addEventListener('click', function (e) {
        var chip = e.target.closest('.chip');
        if (!chip) return;
        state.typeFilter = chip.getAttribute('data-value');
        savePrefs();
        renderLibrary();
      });
    }
    var levelBox = $('#levelFilter');
    if (levelBox) {
      levelBox.addEventListener('click', function (e) {
        var chip = e.target.closest('.chip');
        if (!chip) return;
        state.levelOnly = !state.levelOnly;
        renderLibrary();
      });
    }
    var stage = $('#stageFilter');
    if (stage) {
      stage.addEventListener('change', function () {
        state.stageFilter = stage.value;
        renderLibrary();
      });
    }
    var search = $('#searchInput');
    if (search) {
      search.addEventListener('input', function () {
        state.q = search.value.trim();
        renderLibrary();
      });
    }
  }

  function savePrefs() {
    writeLS(LS.prefs, {
      tab: state.tab,
      langFilter: state.langFilter,
      typeFilter: state.typeFilter
    });
  }

  function renderLibrary() {
    var langs = state.data.languages;
    var langBox = $('#langFilter');
    if (langBox) {
      langBox.innerHTML =
        '<button type="button" class="chip' + (state.langFilter === 'all' ? ' is-on' : '') + '" data-value="all">전체</button>' +
        langs.map(function (l) {
          return '<button type="button" class="chip' + (state.langFilter === l.code ? ' is-on' : '') + '" data-value="' + l.code + '">' +
            l.emoji + ' ' + esc(l.label) + '</button>';
        }).join('');
      // 페어링 읽기만 있는 언어(일본어)는 언어 탭에 자연스럽게 끼워 넣는다
      if (window.Storybooks && typeof window.Storybooks.decorateLangBar === 'function') {
        window.Storybooks.decorateLangBar(langBox, state.langFilter);
      }
    }
    // 라이브러리 자료는 없고 원음 페어링 읽기 선반만 있는 언어인지 (예: 일본어)
    var storyOnly = state.langFilter !== 'all' && !langs.some(function (l) { return l.code === state.langFilter; }) &&
      Boolean(window.Storybooks && window.Storybooks.hasLang && window.Storybooks.hasLang(state.langFilter));

    var typeBox = $('#typeFilter');
    if (typeBox) {
      var types = [{ v: 'all', label: '전체' }, { v: 'book', label: '📖 책' }, { v: 'video', label: '🎬 영상' }];
      typeBox.innerHTML = types.map(function (t) {
        return '<button type="button" class="chip' + (state.typeFilter === t.v ? ' is-on' : '') + '" data-value="' + t.v + '">' + t.label + '</button>';
      }).join('');
    }

    var levelBox = $('#levelFilter');
    if (levelBox) {
      var mine = langs.map(function (l) {
        var s = stepOf(l.code, levelOf(l.code));
        return l.label + ' ' + (s ? s.short : '');
      }).join(' · ');
      levelBox.innerHTML =
        '<button type="button" class="chip chip-kid' + (state.levelOnly ? ' is-on' : '') + '" data-value="mine">' +
        '👧 ' + esc(childName()) + (state.levelOnly ? ' 맞춤 해제' : ' 맞춤 레벨만') + '</button>' +
        '<span class="chip-note">' + esc(mine) + '</span>';
    }

    var stageSel = $('#stageFilter');
    if (stageSel) {
      var options = ['<option value="all">난이도 전체</option>'];
      var stepOptions = function (code) {
        return stepsOf(code).map(function (s) {
          return '<option value="' + code + '#' + s.tier + '">' + esc(s.short + ' · ' + s.standard) + '</option>';
        }).join('');
      };
      if (state.langFilter === 'all') {
        langs.forEach(function (l) {
          options.push('<optgroup label="' + esc(l.label) + '">' + stepOptions(l.code) + '</optgroup>');
        });
      } else {
        options.push(stepOptions(state.langFilter));
      }
      stageSel.innerHTML = options.join('');
      stageSel.value = stageExists(state.stageFilter) ? state.stageFilter : 'all';
    }

    var list = filteredItems();
    var countEl = $('#resultCount');
    if (storyOnly) {
      var storyN = 0;
      if (window.Storybooks && window.Storybooks.state && window.Storybooks.state.index) {
        var sb = window.Storybooks.state.index.books || [];
        for (var si = 0; si < sb.length; si += 1) if (sb[si].lang === state.langFilter) storyN += 1;
      }
      if (countEl) countEl.textContent = '원어민 원음 다개국어 페어링 읽기 ' + (storyN ? storyN + '편' : '') + ' — 위 선반에서 펼쳐 보세요';
    } else if (countEl) {
      countEl.textContent =
        list.length + '개 자료 · ' + state.data.items.length + '개 중' +
        (state.levelOnly ? ' · ' + childName() + ' 맞춤' : '') +
        (state.dataSource === 'notion' ? ' · 노션 연동' : '');
    }

    var box = $('#libraryList');
    if (box) {
      if (storyOnly) box.innerHTML = '';
      else box.innerHTML = list.length
        ? list.map(libCard).join('')
        : '<div class="empty"><b>찾는 자료가 없어요.</b><br />필터를 바꾸거나 다른 낱말로 찾아보세요.</div>';
    }

    var platforms = $('#platformList');
    var platformHead = $('#platformHead');
    if (platformHead) platformHead.hidden = storyOnly;
    if (platforms) {
      platforms.hidden = storyOnly;
      var pool = state.data.platforms.filter(function (p) {
        return state.langFilter === 'all' || p.lang === state.langFilter;
      });
      platforms.innerHTML = pool.length
        ? pool.map(function (p) {
          var meta = langMeta(p.lang);
          return (
            '<article class="platform">' +
            '<h3>' + meta.emoji + ' ' + esc(p.name) + '</h3>' +
            '<p>' + esc(p.what) + ' · ' + esc(p.ages) + '</p>' +
            '<p>' + esc(p.tip) + '</p>' +
            (p.picks && p.picks.length
              ? '<ul class="pick-list">' + p.picks.map(function (pk) {
                return '<li><a href="' + esc(pk.url) + '" target="_blank" rel="noopener noreferrer">' + esc(pk.name) + '</a>' +
                  (pk.note ? '<span>' + esc(pk.note) + '</span>' : '') + '</li>';
              }).join('') + '</ul>'
              : '') +
            '<a class="mini-btn" href="' + esc(p.url) + '" target="_blank" rel="noopener noreferrer">바로 열기</a>' +
            '</article>'
          );
        }).join('')
        : '<div class="empty">이 언어의 무료 사이트는 아직 없어요.</div>';
    }

    // 🎓 중국어 교과서 낭독 코너 (v40) — 필터·검색어에 맞을 때만 보여 준다
    if (window.CnRecitation && typeof window.CnRecitation.renderShelf === 'function') {
      window.CnRecitation.renderShelf();
    }
    // 어린이 명작 챕터북 선반 — 필터·검색어에 맞을 때만 보여 준다
    if (window.ChapterBooks && typeof window.ChapterBooks.renderShelf === 'function') {
      window.ChapterBooks.renderShelf();
    }
    // 7개국어 다개국어 페어링 읽기 선반 — 고른 언어 탭에 맞춰 보여 준다 (영어 챕터북 선반과 별도)
    if (window.Storybooks && typeof window.Storybooks.renderShelf === 'function') {
      window.Storybooks.renderShelf();
    }
    // ✨ 라마몬스 이야기책 (v43) — 8개국어 움직이는 그림책 카드
    if (window.LamamonsShelf && typeof window.LamamonsShelf.renderShelf === 'function') {
      window.LamamonsShelf.renderShelf();
    }
  }

  function stageExists(value) {
    if (!value || value === 'all') return true;
    var parts = value.split('#');
    if (parts.length !== 2) return false;
    return stepsOf(parts[0]).some(function (s) { return Number(s.tier) === Number(parts[1]); });
  }

  function filteredItems() {
    var langOrder = state.data.languages.map(function (l) { return l.code; });
    var q = state.q.toLowerCase();
    var list = state.data.items.filter(function (item) {
      if (state.langFilter !== 'all' && item.lang !== state.langFilter) return false;
      if (state.typeFilter !== 'all' && item.type !== state.typeFilter) return false;
      if (state.levelOnly) {
        var want = levelOf(item.lang);
        if (want && Number(item.tier) !== want) return false;
      }
      if (state.stageFilter && state.stageFilter !== 'all') {
        var parts = state.stageFilter.split('#');
        if (parts.length === 2) {
          if (item.lang !== parts[0] || Number(item.tier) !== Number(parts[1])) return false;
        }
      }
      if (q) {
        var hay = (item.title + ' ' + (item.subtitle || '') + ' ' + (item.level || '') + ' ' + (item.note || '') + ' ' + (item.bilibiliDirectNote || '')).toLowerCase();
        if (hay.indexOf(q) < 0) return false;
      }
      return true;
    });
    list.sort(function (a, b) {
      var la = langOrder.indexOf(a.lang);
      var lb = langOrder.indexOf(b.lang);
      if (la !== lb) return la - lb;
      var sa = (state.data.roadmap[a.lang].stages || []).indexOf(a.stage);
      var sb = (state.data.roadmap[b.lang].stages || []).indexOf(b.stage);
      if (sa !== sb) return sa - sb;
      if (a.type !== b.type) return a.type === 'book' ? -1 : 1;
      return a.title.localeCompare(b.title);
    });
    return list;
  }

  function libCard(item) {
    var meta = langMeta(item.lang);
    return (
      '<article class="lib-card" style="--soft:' + esc(meta.soft) + ';--fg:' + esc(meta.color) + '">' +
      '<div class="lib-top">' +
      '<span class="badge badge-lang">' + meta.emoji + ' ' + esc(meta.label) + '</span>' +
      '<span class="badge badge-type">' + (item.type === 'book' ? '📖 책' : '🎬 영상') + '</span>' +
      '<span class="badge badge-level">' + esc(item.stage) + '</span>' +
      (item.free ? '<span class="badge" style="background:#e8f8ef;color:#157a5f">무료</span>' : '') +
      '</div>' +
      '<h3>' + esc(item.title) + '</h3>' +
      (sourceLine(item) ? '<p class="lib-sub">' + esc(sourceLine(item)) + '</p>' : '') +
      (item.subtitle ? '<p class="lib-sub">' + esc(item.subtitle) + '</p>' : '') +
      (item.note ? '<p class="lib-note">' + esc(item.note) + '</p>' : '') +
      (item.tip ? '<p class="lib-tip">💡 ' + esc(item.tip) + '</p>' : '') +
      (item.bilibiliDirectNote ? '<p class="lib-sub">🀄 ' + esc(item.bilibiliDirectNote) + '</p>' : '') +
      '<p class="lib-sub">' + esc(item.level) + '</p>' +
      '<div class="lib-actions">' + itemActions(item) + '</div>' +
      '</article>'
    );
  }

  /* ---------------------------------------------------------------- form */
  function renderFormStatic() {
    var langSeg = $('#langSeg');
    if (langSeg) {
      langSeg.innerHTML = state.data.languages.map(function (l) {
        return '<button type="button" class="seg" data-value="' + l.code + '" role="radio" aria-checked="false">' +
          l.emoji + ' ' + esc(l.label) + '</button>';
      }).join('');
    }
    var chips = $('#activityChips');
    if (chips) {
      chips.innerHTML = ACTIVITIES.map(function (a) {
        return '<button type="button" class="chip" data-value="' + esc(a) + '">' + esc(a) + '</button>';
      }).join('');
    }
    var dateInput = $('#fDate');
    if (dateInput && !dateInput.value) dateInput.value = state.today;
    syncFormUI();
  }

  function syncFormUI() {
    $$('#typeSeg .seg').forEach(function (btn) {
      var on = btn.getAttribute('data-value') === state.form.type;
      btn.classList.toggle('is-on', on);
      btn.setAttribute('aria-checked', on ? 'true' : 'false');
    });
    $$('#langSeg .seg').forEach(function (btn) {
      var on = btn.getAttribute('data-value') === state.form.lang;
      btn.classList.toggle('is-on', on);
      btn.setAttribute('aria-checked', on ? 'true' : 'false');
    });
    $$('#activityChips .chip').forEach(function (btn) {
      var on = btn.getAttribute('data-value') === state.form.activity;
      btn.classList.toggle('is-on', on);
    });
    var fm = $('#formMode');
    if (fm) fm.textContent = state.form.type;
  }

  function bindForm() {
    var typeSeg = $('#typeSeg');
    if (typeSeg) {
      typeSeg.addEventListener('click', function (e) {
        var btn = e.target.closest('.seg');
        if (!btn) return;
        state.form.type = btn.getAttribute('data-value');
        state.form.activity = state.form.type === '영상' ? '영상' : (state.form.activity === '영상' ? '스스로 읽기' : state.form.activity);
        syncFormUI();
      });
    }

    var langSeg = $('#langSeg');
    if (langSeg) {
      langSeg.addEventListener('click', function (e) {
        var btn = e.target.closest('.seg');
        if (!btn) return;
        state.form.lang = btn.getAttribute('data-value');
        syncFormUI();
      });
    }

    var chips = $('#activityChips');
    if (chips) {
      chips.addEventListener('click', function (e) {
        var chip = e.target.closest('.chip');
        if (!chip) return;
        state.form.activity = chip.getAttribute('data-value');
        if (state.form.activity === '영상') state.form.type = '영상';
        syncFormUI();
      });
    }

    var review = $('#fReview');
    if (review) {
      review.addEventListener('input', function () {
        var counter = $('#reviewCount');
        if (counter) counter.textContent = String(review.value.length);
      });
    }

    var lookup = $('#btnLookup');
    if (lookup) lookup.addEventListener('click', runLookup);

    var isbnInput = $('#fIsbn');
    if (isbnInput) {
      isbnInput.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); runLookup(); }
      });
    }

    var guessBtn = $('#btnGuess');
    if (guessBtn) {
      guessBtn.addEventListener('click', function () {
        var title = $('#fTitle').value.trim();
        if (!title) { toast('제목을 먼저 적어 주세요', true); return; }
        var info = { title: title, author: '', pages: state.bookPages || 0 };
        var guess = guessLevel(info);
        setLevel(guess);
        toast('난이도를 다시 추정했어요');
      });
    }

    var form = $('#logForm');
    if (form) {
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        submitLog();
      });
    }

    var refresh = $('#btnRefresh');
    if (refresh) refresh.addEventListener('click', function () { loadRecords(true); });

    var logExport = $('#logExport');
    if (logExport) logExport.addEventListener('click', exportRecords);
    var logImport = $('#logImport');
    if (logImport) {
      logImport.addEventListener('change', function () {
        importRecords(logImport.files && logImport.files[0]);
        logImport.value = '';
      });
    }
  }

  function setLevel(guess) {
    var input = $('#fLevel');
    if (!input) return;
    input.value = guess.label;
    state.lastGuess = guess.label;
    if (guess.otherLang) {
      toast('다른 언어 자료로 보여요. 언어를 바꿔 볼까요?', false);
    }
  }

  /* -------------------------------------------------------------- lookup */
  function normalizeIsbn(raw) {
    return String(raw || '').replace(/[^0-9Xx]/g, '').toUpperCase();
  }

  function isValidIsbn13(s) {
    if (!/^\d{13}$/.test(s)) return false;
    var sum = 0;
    for (var i = 0; i < 12; i += 1) sum += (i % 2 ? 3 : 1) * Number(s[i]);
    var check = (10 - (sum % 10)) % 10;
    return check === Number(s[12]);
  }

  function isValidIsbn10(s) {
    if (!/^\d{9}[\dX]$/.test(s)) return false;
    var sum = 0;
    for (var i = 0; i < 9; i += 1) sum += (10 - i) * Number(s[i]);
    sum += s[9] === 'X' ? 10 : Number(s[9]);
    return sum % 11 === 0;
  }

  function extractIsbn(text) {
    var cleaned = String(text || '').replace(/[^0-9Xx]/g, ' ').trim();
    var parts = cleaned.split(/\s+/);
    for (var i = 0; i < parts.length; i += 1) {
      var p = parts[i].toUpperCase();
      if (p.length === 13 && (p.indexOf('978') === 0 || p.indexOf('979') === 0)) return p;
    }
    for (var j = 0; j < parts.length; j += 1) {
      var q = parts[j].toUpperCase();
      if (q.length === 10) return q;
    }
    var digits = String(text || '').replace(/[^0-9]/g, '');
    var idx = digits.indexOf('978');
    if (idx >= 0 && digits.length >= idx + 13) return digits.slice(idx, idx + 13);
    return '';
  }

  function withTimeout(promise, ms) {
    return new Promise(function (resolve, reject) {
      var timer = window.setTimeout(function () { reject(new Error('timeout')); }, ms);
      promise.then(function (v) { window.clearTimeout(timer); resolve(v); },
        function (e) { window.clearTimeout(timer); reject(e); });
    });
  }

  function jsonFetch(url) {
    return withTimeout(fetch(url, { headers: { Accept: 'application/json' } }), 7000)
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      });
  }

  function lookupByIsbn(isbn) {
    var fromOpenLibrary = jsonFetch('https://openlibrary.org/api/books?bibkeys=ISBN:' + isbn + '&format=json&jscmd=data')
      .then(function (json) {
        var key = Object.keys(json || {})[0];
        if (!key) return null;
        var b = json[key];
        return {
          title: b.title || '',
          author: (b.authors || []).map(function (a) { return a.name; }).filter(Boolean).join(', '),
          pages: b.number_of_pages || 0,
          year: b.publish_date || '',
          publisher: (b.publishers || []).map(function (p) { return p.name; }).filter(Boolean).join(', '),
          subjects: (b.subjects || []).slice(0, 10).map(function (s) { return s.name; }).join(' '),
          cover: (b.cover && (b.cover.medium || b.cover.small)) || '',
          source: 'Open Library'
        };
      })
      .catch(function () { return null; });

    var fromGoogle = function () {
      return jsonFetch('https://www.googleapis.com/books/v1/volumes?q=isbn:' + isbn + '&country=US')
        .then(function (json) {
          var item = json && json.items && json.items[0];
          if (!item || !item.volumeInfo) return null;
          var v = item.volumeInfo;
          return {
            title: v.title ? v.title + (v.subtitle ? ': ' + v.subtitle : '') : '',
            author: (v.authors || []).join(', '),
            pages: v.pageCount || 0,
            year: v.publishedDate || '',
            publisher: v.publisher || '',
            subjects: (v.categories || []).join(' ') + ' ' + (v.description || '').slice(0, 200),
            cover: v.imageLinks ? String(v.imageLinks.thumbnail || '').replace(/^http:/, 'https:') : '',
            source: 'Google Books'
          };
        })
        .catch(function () { return null; });
    };

    var fromSearch = function () {
      return jsonFetch('https://openlibrary.org/search.json?isbn=' + isbn + '&limit=1&fields=title,author_name,number_of_pages_median,first_publish_year,publisher')
        .then(function (json) {
          var d = json && json.docs && json.docs[0];
          if (!d) return null;
          return {
            title: d.title || '',
            author: (d.author_name || []).join(', '),
            pages: d.number_of_pages_median || 0,
            year: d.first_publish_year ? String(d.first_publish_year) : '',
            publisher: (d.publisher || []).slice(0, 2).join(', '),
            subjects: '',
            cover: '',
            source: 'Open Library 검색'
          };
        })
        .catch(function () { return null; });
    };

    return fromOpenLibrary.then(function (hit) {
      if (hit && hit.title) return hit;
      return fromGoogle().then(function (g) {
        if (g && g.title) return g;
        return fromSearch().then(function (s) {
          if (s && s.title) return s;
          return fromOpenLibrary.then(function (again) { return again && again.title ? again : null; });
        });
      });
    });
  }

  function searchByTitle(query) {
    return jsonFetch(
      'https://openlibrary.org/search.json?q=' + encodeURIComponent(query) +
      '&limit=6&fields=title,author_name,number_of_pages_median,first_publish_year,publisher'
    )
      .then(function (json) { return (json && json.docs) || []; })
      .catch(function () { return []; });
  }

  function runLookup() {
    var isbnRaw = $('#fIsbn') ? $('#fIsbn').value : '';
    var isbn = normalizeIsbn(isbnRaw);
    var title = $('#fTitle') ? $('#fTitle').value.trim() : '';
    var note = $('#saveState');

    if (isbn && !isValidIsbn13(isbn) && !isValidIsbn10(isbn)) {
      if (note) { note.textContent = 'ISBN 숫자가 맞지 않아요. 다시 확인해 주세요.'; note.className = 'form-note is-error'; }
      return;
    }

    if (!isbn && !title) {
      toast('ISBN이나 제목을 먼저 적어 주세요', true);
      return;
    }

    var lookupBtn = $('#btnLookup');
    if (lookupBtn) { lookupBtn.disabled = true; lookupBtn.textContent = '찾는 중…'; }
    if (note) { note.textContent = '책 정보를 찾고 있어요…'; note.className = 'form-note'; }

    function done() {
      if (lookupBtn) { lookupBtn.disabled = false; lookupBtn.textContent = '책 조회'; }
    }

    if (isbn) {
      lookupByIsbn(isbn)
        .then(function (info) {
          done();
          if (!info || !info.title) {
            if (note) {
              note.textContent = 'ISBN으로 찾지 못했어요. 제목을 적고 다시 조회해 보세요.';
              note.className = 'form-note is-error';
            }
            return;
          }
          applyBook(info);
          if (note) { note.textContent = info.source + '에서 책 정보를 가져왔어요.'; note.className = 'form-note is-ok'; }
        })
        .catch(function () {
          done();
          if (note) { note.textContent = '책 정보를 가져오지 못했어요. 잠시 뒤 다시 시도해 주세요.'; note.className = 'form-note is-error'; }
        });
      return;
    }

    searchByTitle(title)
      .then(function (docs) {
        done();
        renderTitleHits(docs);
        if (!docs.length && note) {
          note.textContent = '제목으로 찾지 못했어요. ISBN을 적으면 더 정확해요.';
          note.className = 'form-note is-error';
        }
      })
      .catch(function () {
        done();
        if (note) { note.textContent = '검색에 실패했어요.'; note.className = 'form-note is-error'; }
      });
  }

  function renderTitleHits(docs) {
    var box = $('#titleHits');
    if (!box) return;
    if (!docs || !docs.length) { box.hidden = true; box.innerHTML = ''; return; }
    box.hidden = false;
    box.innerHTML = docs.slice(0, 5).map(function (d, i) {
      var pages = d.number_of_pages_median || 0;
      return '<button type="button" data-hit="' + i + '">' +
        esc(d.title) +
        (d.author_name && d.author_name.length ? ' · ' + esc(d.author_name[0]) : '') +
        (pages ? ' · ' + pages + '쪽' : '') +
        '</button>';
    }).join('');
    $$('#titleHits button').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var d = docs[Number(btn.getAttribute('data-hit'))];
        if (!d) return;
        applyBook({
          title: d.title || '',
          author: (d.author_name || []).join(', '),
          pages: d.number_of_pages_median || 0,
          year: d.first_publish_year ? String(d.first_publish_year) : '',
          publisher: (d.publisher || []).slice(0, 2).join(', '),
          subjects: '',
          cover: '',
          source: 'Open Library 검색'
        });
      });
    });
  }

  function applyBook(info) {
    var titleInput = $('#fTitle');
    if (titleInput && info.title) titleInput.value = info.title;
    state.bookPages = info.pages || 0;
    state.bookSubjects = info.subjects || '';

    var guess = guessLevel(info);
    var levelInput = $('#fLevel');
    if (levelInput && (!levelInput.value || levelInput.value === state.lastGuess)) {
      levelInput.value = guess.label;
      state.lastGuess = guess.label;
    }

    var box = $('#bookInfo');
    if (box) {
      box.hidden = false;
      box.innerHTML =
        (info.cover ? '<img alt="" src="' + esc(info.cover) + '" />' : '') +
        '<div class="bi-text">' +
        '<strong>' + esc(info.title) + '</strong>' +
        (info.author ? '<span>' + esc(info.author) + '</span>' : '') +
        '<span>' + [info.pages ? info.pages + '쪽' : '', info.year, info.publisher].filter(Boolean).map(esc).join(' · ') + '</span>' +
        '<span class="bi-guess">자동 난이도: ' + esc(guess.label) + '</span>' +
        '<span style="color:#8b7c70">' + esc(info.source || '') + '</span>' +
        '</div>';
      var img = box.querySelector('img');
      if (img) img.addEventListener('error', function () { img.remove(); });
    }
    var hits = $('#titleHits');
    if (hits) { hits.hidden = true; hits.innerHTML = ''; }
  }

  function guessLevel(info) {
    var hay = [info.title, info.author, info.subjects].filter(Boolean).join(' ').toLowerCase();
    var rules = (state.data && state.data.levelRules) || [];
    var other = null;
    for (var i = 0; i < rules.length; i += 1) {
      var rule = rules[i];
      var hit = (rule.match || []).some(function (m) { return hay.indexOf(String(m).toLowerCase()) >= 0; });
      if (!hit) continue;
      if (rule.lang === state.form.lang) return { label: rule.label, source: 'series' };
      if (!other) other = { label: rule.label, source: 'series', otherLang: rule.lang };
    }
    if (other) return other;

    var pages = Number(info.pages) || 0;
    var lang = state.form.lang;
    if (lang === 'en') {
      if (pages && pages <= 40) return { label: '그림책 추정 · ' + pages + '쪽 · AR 0.5~2.0 · Pre-A1', source: 'pages' };
      if (pages && pages <= 64) return { label: '리더스 추정 · ' + pages + '쪽 · AR 1.0~2.5 · A1', source: 'pages' };
      if (pages && pages <= 100) return { label: '초기 챕터북 추정 · ' + pages + '쪽 · AR 2.3~3.5 · A2', source: 'pages' };
      if (pages && pages <= 200) return { label: '챕터북 추정 · ' + pages + '쪽 · AR 3.5~5.0 · B1', source: 'pages' };
      if (pages) return { label: '장편 추정 · ' + pages + '쪽 · AR 5.0+ · B1', source: 'pages' };
      return { label: 'AR 확인 전 · Step 2 (AR 1.5~2.5)부터', source: 'default' };
    }
    if (lang === 'zh') return { label: 'YCT 이전 · 입문 (듣기→병음)', source: 'default' };
    if (lang === 'fr') return { label: 'Pre-A1 · 파닉스 입문 (GS~CP)', source: 'default' };
    if (lang === 'es') return { label: 'Pre-A1 · 인사·모음 입문', source: 'default' };
    if (lang === 'de') return { label: 'Pre-A1 · 알파벳·인사 입문', source: 'default' };
    if (lang === 'ru') return { label: 'Pre-A1 · 키릴 문자·인사 입문', source: 'default' };
    if (pages && pages <= 40) return { label: '그림책 추정 · ' + pages + '쪽 · 아주 쉬움', source: 'pages' };
    if (pages && pages <= 100) return { label: '동화 추정 · ' + pages + '쪽 · 쉬움', source: 'pages' };
    if (pages) return { label: '중학년 추정 · ' + pages + '쪽 · 중간', source: 'pages' };
    return { label: '그림책 · 쉬움부터', source: 'default' };
  }

  /* -------------------------------------------------------------- 저장 */
  function submitLog() {
    if (state.saving) return;
    var titleEl = $('#fTitle');
    var dateEl = $('#fDate');
    var levelEl = $('#fLevel');
    var reviewEl = $('#fReview');
    var isbnEl = $('#fIsbn');
    var note = $('#saveState');

    var title = titleEl ? titleEl.value.trim() : '';
    if (!title) {
      if (note) { note.textContent = '제목을 먼저 적어 주세요.'; note.className = 'form-note is-error'; }
      if (titleEl) titleEl.focus();
      return;
    }

    var payload = {
      title: title,
      language: langLabel(state.form.lang),
      type: state.form.type,
      date: (dateEl && dateEl.value) || state.today,
      level: levelEl ? levelEl.value.trim() : '',
      activity: state.form.activity,
      review: reviewEl ? reviewEl.value.trim() : '',
      isbn: isbnEl ? normalizeIsbn(isbnEl.value) : ''
    };

    var record = {
      id: 'local-' + Date.now(),
      title: payload.title,
      language: payload.language,
      type: payload.type,
      date: payload.date,
      level: payload.level,
      activity: payload.activity,
      review: payload.review,
      isbn: payload.isbn,
      source: 'local',
      createdTime: new Date().toISOString()
    };

    state.saving = true;
    var saveBtn = $('#btnSave');
    if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = '저장 중…'; }
    if (note) { note.textContent = '저장하고 있어요…'; note.className = 'form-note'; }

    postRecord(payload)
      .then(function (result) {
        saveLocal(record, result && result.saved ? result.record : null);
        if (result && result.saved) {
          var saved = Object.assign({}, record, result.record || {}, { source: 'notion' });
          state.records = [saved].concat(state.records.filter(function (r) {
            return !(r.date === saved.date && r.title === saved.title);
          }));
          if (note) {
            note.textContent = '노션에 저장했어요! ' + (result.warnings && result.warnings.length ? result.warnings[0] : '');
            note.className = 'form-note ' + (result.warnings && result.warnings.length ? 'is-error' : 'is-ok');
          }
          toast('노션에 기록을 저장했어요 ✓');
        } else if (result && result.static) {
          state.records = [record].concat(state.records);
          if (note) {
            note.textContent = '이 주소에서는 이 브라우저에만 저장해요. 노션 기록은 Netlify 버전에서 쌓여요.';
            note.className = 'form-note ';
          }
          toast('기기에 기록을 저장했어요');
        } else if (result && result.demo) {
          state.records = [record].concat(state.records);
          if (note) {
            note.textContent = '이 브라우저에 저장했어요. 노션 연결(NOTION_TOKEN) 후에는 노션에도 쌓여요.';
            note.className = 'form-note';
          }
          toast('기기에 기록을 저장했어요');
        } else {
          state.records = [record].concat(state.records);
          if (note) {
            note.textContent = '노션 저장에 실패해 이 기기에 남겼어요. ' + (result && result.message ? result.message : '');
            note.className = 'form-note is-error';
          }
          toast('기기에 저장했어요 (노션 연결 확인 필요)', true);
        }
        resetFormAfterSave();
        renderRecords();
        renderStats();
        renderSyncNote();
        renderGuide();
      })
      .catch(function () {
        saveLocal(record, null);
        state.records = [record].concat(state.records);
        if (note) {
          note.textContent = '인터넷 문제로 이 기기에만 저장했어요. 나중에 다시 저장해 주세요.';
          note.className = 'form-note is-error';
        }
        toast('기기에 저장했어요', true);
        resetFormAfterSave();
        renderRecords();
        renderStats();
        renderSyncNote();
        renderGuide();
      })
      .then(function () {
        state.saving = false;
        if (saveBtn) { saveBtn.disabled = false; saveBtn.textContent = '기록 저장하기'; }
      });
  }

  function postRecord(payload) {
    if (FILE_MODE) return Promise.resolve({ ok: true, demo: true, saved: false });
    // GitHub Pages: 노션 기록 함수가 없으니 부르지 않고 기기에만 남긴다
    if (STATIC) return Promise.resolve({ ok: true, demo: true, static: true, saved: false });
    return fetch(API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }).then(function (res) {
      return res.json().catch(function () { return null; }).then(function (json) {
        if (!json) {
          return { ok: false, message: '서버 응답을 읽지 못했어요 (HTTP ' + res.status + ')' };
        }
        if (!res.ok && json.ok !== true) {
          if (json.demo) return json;
          return {
            ok: false,
            demo: false,
            saved: false,
            message: json.message || 'HTTP ' + res.status
          };
        }
        return json;
      });
    });
  }

  function saveLocal(record, notionRecord) {
    var list = readLS(LS.logs, []) || [];
    var entry = Object.assign({}, record);
    if (notionRecord && notionRecord.id) {
      entry.notionId = notionRecord.id;
      entry.source = 'notion';
    }
    list = [entry].concat(list.filter(function (r) {
      return !(r.date === entry.date && r.title === entry.title && r.language === entry.language);
    })).slice(0, 300);
    writeLS(LS.logs, list);
    // Google 드라이브 자동 저장 — 기록이 바뀌었으니 잠시 뒤 올린다(로그인한 경우에만 동작)
    if (window.EunseoDrive && typeof window.EunseoDrive.requestSave === 'function') window.EunseoDrive.requestSave();
  }

  function resetFormAfterSave() {
    ['#fTitle', '#fIsbn', '#fLevel', '#fReview'].forEach(function (sel) {
      var el = $(sel);
      if (el) el.value = '';
    });
    var bi = $('#bookInfo');
    if (bi) { bi.hidden = true; bi.innerHTML = ''; }
    var hits = $('#titleHits');
    if (hits) { hits.hidden = true; hits.innerHTML = ''; }
    var counter = $('#reviewCount');
    if (counter) counter.textContent = '0';
    var dateEl = $('#fDate');
    if (dateEl) dateEl.value = state.today;
    state.lastGuess = '';
  }

  /* ------------------------------------------- 독서 기록 파일 내보내기·가져오기 */
  /** 같은 기록인지 보는 열쇠 — 날짜·제목·언어·ISBN 이 모두 같으면 같은 기록 */
  function recordKey(r) {
    return [r && r.date, r && r.title, r && r.language, r && r.isbn].join('|');
  }

  /** 화면에 있는 기록 전체를 JSON 파일로 내보낸다(이 기기 + 노션에서 받아 온 기록). */
  function exportRecords() {
    var list = (state.records || []).filter(function (r) { return r && r.title; });
    if (!list.length) { toast('내보낼 기록이 없어요', true); return; }
    var rows = list.map(function (r) {
      return {
        title: r.title,
        language: r.language || '',
        type: r.type || '',
        date: r.date || '',
        level: r.level || '',
        activity: r.activity || '',
        review: r.review || '',
        isbn: r.isbn || '',
        createdTime: r.createdTime || '',
        source: r.source || 'local'
      };
    });
    var payload = {
      app: 'eunseo-reading-log',
      version: 1,
      exportedAt: new Date().toISOString(),
      count: rows.length,
      records: rows
    };
    try {
      var blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'eunseo-reading-log-' + state.today + '.json';
      document.body.appendChild(a);
      a.click();
      window.setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
      var note = $('#logIoNote');
      if (note) { note.textContent = '기록 ' + rows.length + '개를 파일로 내보냈어요. 다른 기기·브라우저에서 가져오면 그대로 되살아나요.'; note.className = 'form-note is-ok'; }
      toast('기록 ' + rows.length + '개를 파일로 내보냈어요');
    } catch (err) {
      toast('파일을 만들지 못했어요', true);
    }
  }

  /** 내보낸 JSON 파일을 읽어 지금 기록에 합친다(같은 기록은 한 번만). */
  function importRecords(file) {
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      var list;
      try {
        var json = JSON.parse(String(reader.result || '{}'));
        list = Array.isArray(json) ? json : json.records;
      } catch (err) {
        toast('파일을 읽지 못했어요. 내보낸 JSON 파일인지 확인해 주세요.', true);
        return;
      }
      if (!Array.isArray(list)) {
        toast('이 파일에는 독서 기록이 없어요.', true);
        return;
      }
      var known = {};
      var merged = [];
      (state.records || []).forEach(function (r) { if (r && r.title) { known[recordKey(r)] = true; merged.push(r); } });
      var local = readLS(LS.logs, []) || [];
      var localKeys = {};
      local.forEach(function (r) { if (r && r.title) localKeys[recordKey(r)] = true; });
      var added = 0;
      var skipped = 0;
      list.forEach(function (raw) {
        if (!raw || !raw.title) { skipped += 1; return; }
        var rec = {
          id: raw.id || ('local-import-' + Date.now() + '-' + added),
          title: String(raw.title).slice(0, 200),
          language: String(raw.language || ''),
          type: String(raw.type || ''),
          date: String(raw.date || state.today),
          level: String(raw.level || ''),
          activity: String(raw.activity || ''),
          review: String(raw.review || ''),
          isbn: String(raw.isbn || ''),
          source: 'local',
          imported: true,
          createdTime: raw.createdTime || new Date().toISOString()
        };
        var key = recordKey(rec);
        if (known[key]) { skipped += 1; return; }
        known[key] = true;
        merged.unshift(rec);
        if (!localKeys[key]) { localKeys[key] = true; local.push(rec); }
        added += 1;
      });
      if (added) {
        writeLS(LS.logs, local.slice(0, 500));
        state.records = merged;
        renderRecords();
        renderStats();
      }
      var note = $('#logIoNote');
      if (note) {
        note.textContent = added
          ? '기록 ' + added + '개를 가져왔어요' + (skipped ? ' (이미 있던 ' + skipped + '개는 건너뜀)' : '') + '. 이 기기에 저장했어요.'
          : '새로 가져올 기록이 없어요' + (skipped ? ' (이미 있는 기록 ' + skipped + '개)' : '') + '.';
        note.className = 'form-note ' + (added ? 'is-ok' : '');
      }
      toast(added ? '기록 ' + added + '개를 가져왔어요' : '새로 가져올 기록이 없어요', !added);
    };
    reader.onerror = function () { toast('파일을 읽지 못했어요', true); };
    reader.readAsText(file);
  }

  /* ------------------------------------------------------------ records */
  function loadRecords(manual) {
    state.sync = 'loading';
    renderSyncNote();
    var local = (readLS(LS.logs, []) || []).map(function (r) {
      return Object.assign({}, r, { source: r.source || 'local' });
    });

    if (FILE_MODE) {
      state.sync = 'demo';
      state.records = local;
      renderRecords();
      renderStats();
      renderSyncNote();
      return;
    }

    // GitHub Pages: 노션 기록 함수가 없으니 부르지 않고 기기에 저장한 기록만 보여 준다
    if (STATIC) {
      state.sync = 'static';
      state.records = local;
      renderRecords();
      renderStats();
      renderSyncNote();
      return;
    }

    var apiPromise = fetch(API + '?limit=80', { headers: { Accept: 'application/json' } })
      .then(function (res) { return res.json(); })
      .catch(function () { return null; });

    apiPromise.then(function (data) {
      var notionRecords = [];
      if (data && data.ok && !data.demo) {
        state.sync = 'notion';
        state.missingColumns = data.missingColumns || [];
        notionRecords = (data.records || []).map(function (r) {
          return Object.assign({}, r, { source: 'notion' });
        });
        var keyOf = function (r) { return [r.date, r.title, r.isbn || ''].join('|'); };
        var seen = {};
        notionRecords.forEach(function (r) { seen[keyOf(r)] = true; });
        var manualOnes = local.filter(function (r) { return !seen[keyOf(r)]; });
        state.records = notionRecords.concat(manualOnes);
        writeLS(LS.cache, data.records || []);
      } else if (data && data.demo) {
        state.sync = 'demo';
        state.records = local;
      } else {
        state.sync = 'offline';
        var cached = (readLS(LS.cache, []) || []).map(function (r) {
          return Object.assign({}, r, { source: 'notion' });
        });
        state.records = local.concat(cached);
      }
      renderRecords();
      renderStats();
      renderSyncNote();
      // 노션 연결이 살아 있으면 기기에만 남은 기록([기기] 배지)을 노션에 올린다
      if (state.sync === 'notion') uploadDeviceRecords(notionRecords);
    });
  }

  /* ------------------------------------- 기기 기록 → 노션 자동 업로드
     인터넷 문제 등으로 이 기기에만 저장된 기록(source: 'local' / notionId 없음)을
     새로고침(또는 노션 연결 성공) 때 조용히 노션 DB로 올린다.
     - 서버 함수가 살아 있는 배포본(Vercel·Netlify)에서 노션 조회가 성공한 경우(state.sync === 'notion')에만 동작
     - 파일 미리보기(file://)·정적 호스팅(GitHub Pages)에서는 아무 것도 하지 않는다
     - 이미 노션에 있는 항목은 올리지 않고 로컬 사본에 notionId만 채워 [기기] 배지를 정리한다
     - 실패한 항목은 local 로 남겨 다음 새로고침 때 다시 시도한다 */
  var uploadTask = null; // 동시 실행(재진입) 방지 — 진행 중인 업로드 약속을 들고 있는다

  function recordKeyOf(r) {
    return [(r && r.date) || '', (r && r.title) || '', (r && r.language) || ''].join('|');
  }
  function isbnKeyOf(r) {
    return r && r.isbn ? [r.date || '', r.title || '', r.isbn].join('|') : '';
  }

  // 노션 목록을 date+title+language 로 찾고, 같은 책(ISBN)으로도 한 번 더 찾는다
  function notionLookup(notionRecords) {
    var byKey = {};
    var byIsbn = {};
    (notionRecords || []).forEach(function (r) {
      if (!r) return;
      var k = recordKeyOf(r);
      if (!byKey[k]) byKey[k] = r;
      var ik = isbnKeyOf(r);
      if (ik && !byIsbn[ik]) byIsbn[ik] = r;
    });
    return { byKey: byKey, byIsbn: byIsbn };
  }

  function notionTwinOf(record, lookup) {
    var hit = lookup.byKey[recordKeyOf(record)];
    if (hit) return hit;
    var ik = isbnKeyOf(record);
    return (ik && lookup.byIsbn[ik]) || null;
  }

  function uploadPayloadOf(record) {
    return {
      title: record.title || '',
      language: record.language || '',
      type: record.type || '',
      date: record.date || state.today,
      level: record.level || '',
      activity: record.activity || '',
      review: record.review || '',
      isbn: record.isbn || ''
    };
  }

  // 노션에 올라간 기록을 화면 목록에서도 노션 항목으로 바꾼다 ([기기] 배지 정리)
  function markRecordUploaded(record, notionRecord) {
    var key = recordKeyOf(record);
    var saved = Object.assign({}, record, notionRecord || {}, { source: 'notion' });
    if (notionRecord && notionRecord.id) saved.notionId = notionRecord.id;
    var hasNotion = false;
    state.records.forEach(function (r) {
      if (r.source === 'notion' && recordKeyOf(r) === key) hasNotion = true;
    });
    var placed = false;
    var next = [];
    state.records.forEach(function (r) {
      if (recordKeyOf(r) !== key) { next.push(r); return; }
      if (r.source === 'notion') { next.push(r); return; }   // 노션 사본은 그대로 둔다
      if (hasNotion || placed) return;                        // 중복된 로컬 사본은 숨긴다
      placed = true;
      next.push(saved);
    });
    if (!placed && !hasNotion) next.push(saved);
    state.records = next;
  }

  // 로컬 사본에 노션 페이지 id 를 채워 넣는다(올리지 않고 중복만 막는 경우)
  function adoptNotionTwin(record, twin) {
    var key = recordKeyOf(record);
    var hasNotion = false;
    state.records.forEach(function (r) {
      if (r.source === 'notion' && recordKeyOf(r) === key) hasNotion = true;
    });
    if (!hasNotion) return;
    state.records = state.records.filter(function (r) {
      return !(recordKeyOf(r) === key && r.source !== 'notion');
    });
  }

  function uploadDeviceRecords(notionRecords) {
    if (FILE_MODE || STATIC || state.sync !== 'notion') return Promise.resolve(0);
    if (uploadTask) return uploadTask;

    var stored = readLS(LS.logs, []) || [];
    var lookup = notionLookup(notionRecords);
    var pending = [];
    var queued = {};
    var adopted = [];
    var next = stored.map(function (r) {
      if (!r || r.notionId || r.source === 'notion') return r;
      var twin = notionTwinOf(r, lookup);
      if (!twin) {
        // 같은 날·같은 책이 두 줄 있으면 한 번만 올린다
        var qk = recordKeyOf(r);
        if (!queued[qk]) { queued[qk] = true; pending.push(r); }
        return r;
      }
      // 이미 노션에 있는 항목 — notionId 를 채우고 [기기] 배지를 정리한다
      adopted.push(r);
      return Object.assign({}, r, { notionId: twin.id || '', source: 'notion' });
    });
    if (adopted.length) {
      writeLS(LS.logs, next);
      adopted.forEach(function (r) { adoptNotionTwin(r, lookup.byKey[recordKeyOf(r)]); });
      renderRecords();
    }
    if (!pending.length) return Promise.resolve(0);

    var done = 0;
    var run = pending.reduce(function (chain, record) {
      return chain.then(function () {
        return postRecord(uploadPayloadOf(record))
          .then(function (result) {
            if (result && result.ok && result.saved) {
              saveLocal(record, result.record);
              markRecordUploaded(record, result.record);
              done += 1;
            }
            // 실패한 항목은 손대지 않고 local 로 남긴다(다음 새로고침에 다시 시도)
          })
          .catch(function () { /* 이 항목만 건너뛰고 다음 항목으로 */ });
      });
    }, Promise.resolve()).then(function () {
      if (done > 0) {
        renderRecords();
        renderStats();
        renderSyncNote();
        toast('기기에 있던 기록 ' + done + '건을 노션에 올렸어요 ✓');
      }
      return done;
    });

    uploadTask = run.then(function (n) { uploadTask = null; return n; }, function () { uploadTask = null; return 0; });
    return uploadTask;
  }

  function sortByDate(list) {
    return list.slice().sort(function (a, b) {
      var da = a.date || '';
      var db = b.date || '';
      if (da !== db) return da < db ? 1 : -1;
      return String(b.createdTime || '').localeCompare(String(a.createdTime || ''));
    });
  }

  function renderRecords() {
    var box = $('#recentList');
    if (!box) return;
    var list = sortByDate(state.records).slice(0, 30);
    if (!list.length) {
      box.innerHTML =
        '<li class="empty"><b>아직 기록이 없어요.</b><br />책을 읽고 위에서 한 줄만 남겨 볼까요?<br />' +
        '바코드를 찍으면 난이도까지 자동으로 채워져요.</li>';
      return;
    }
    box.innerHTML = list.map(function (r) {
      var code = langCodeOfLabel(r.language);
      var meta = code ? langMeta(code) : null;
      return (
        '<li class="record">' +
        '<div class="record-top">' +
        (meta ? '<span class="badge badge-lang" style="--soft:' + esc(meta.soft) + ';--fg:' + esc(meta.color) + '">' + meta.emoji + ' ' + esc(r.language) + '</span>' : '') +
        '<span class="badge badge-type">' + esc(r.type || '') + '</span>' +
        (r.activity ? '<span class="badge">' + esc(r.activity) + '</span>' : '') +
        '<span class="badge">' + esc(shortDate(r.date || state.today)) + '</span>' +
        (r.source === 'local' ? '<span class="badge" title="이 기기에만 저장됨">기기</span>' : '') +
        '</div>' +
        '<h3>' + esc(r.title || '') + '</h3>' +
        (r.level ? '<p class="rc-level">' + esc(r.level) + '</p>' : '') +
        (r.review ? '<p class="rc-review">' + esc(r.review) + '</p>' : '') +
        (r.isbn ? '<p class="rc-meta">ISBN ' + esc(r.isbn) + '</p>' : '') +
        '</li>'
      );
    }).join('');
  }

  function renderStats() {
    ['#monthStats'].forEach(function (sel) {
      var box = $(sel);
      if (!box) return;
      var month = (state.today || '').slice(0, 7);
      var inMonth = state.records.filter(function (r) { return (r.date || '').slice(0, 7) === month; });
      box.innerHTML = state.data.languages.map(function (l) {
        var mine = inMonth.filter(function (r) { return r.language === l.label; });
        var books = mine.filter(function (r) { return r.type === '책'; }).length;
        var videos = mine.filter(function (r) { return r.type === '영상'; }).length;
        return (
          '<div class="stat" style="--soft:' + esc(l.soft) + ';--fg:' + esc(l.color) + '">' +
          '<div class="st-emoji">' + l.emoji + '</div>' +
          '<div class="st-num">' + (books + videos) + '</div>' +
          '<div class="st-label">' + esc(l.label) + '</div>' +
          '<div class="st-detail">책 ' + books + ' · 영상 ' + videos + '</div>' +
          '</div>'
        );
      }).join('');

      var tip = $('#levelTip');
      if (tip) {
        var enBooks = inMonth.filter(function (r) { return r.language === '영어' && r.type === '책'; }).length;
        if (enBooks > 0) {
          tip.hidden = false;
          tip.textContent = enBooks >= 3
            ? '이번 달 영어 책 ' + enBooks + '권! 이 정도면 단계를 다시 점검해 볼 때예요. 기록 화면의 난이도와 가이드의 J단계를 비교해 보세요.'
            : '이번 달 영어 책 ' + enBooks + '권을 기록했어요. 3권쯤 모이면 단계를 다시 잡아 봐요.';
        } else {
          tip.hidden = true;
        }
      }
    });
  }

  function renderSyncNote() {
    var el = $('#syncNote');
    if (!el) return;
    el.className = 'sync-note';
    if (state.sync === 'loading') {
      el.textContent = STATIC ? '기록을 불러오는 중…' : '노션과 연결하는 중…';
      return;
    }
    if (state.sync === 'notion') {
      var n = state.records.filter(function (r) { return r.source === 'notion'; }).length;
      el.classList.add('is-ok');
      var extra = '';
      if (state.missingColumns && state.missingColumns.length) {
        el.classList.add('is-warn');
        el.classList.remove('is-ok');
        extra = ' · 노션에 없는 컬럼: ' + state.missingColumns.join(', ');
      }
      el.textContent = '노션 DB와 연결됐어요 · 기록 ' + n + '건' + extra;
      return;
    }
    if (state.sync === 'static') {
      el.classList.add('is-warn');
      el.textContent = '기록은 이 브라우저에 저장돼요. ' + childName() + ' 설정에서 Google 드라이브 자동 저장을 연결하면 다른 기기와도 이어져요.';
      return;
    }
    if (state.sync === 'demo') {
      el.classList.add('is-warn');
      el.textContent = FILE_MODE
        ? '미리보기 파일이라 기록은 이 브라우저에만 저장돼요. 배포하면 노션에 쌓입니다.'
        : '노션 연결 전(데모)이라 지금 기록은 이 브라우저에만 저장돼요.';
      return;
    }
    el.classList.add('is-warn');
    el.textContent = '노션에 연결하지 못했어요. 화면에 보이는 기록은 이 기기에 저장된 것이에요.';
  }

  /* ------------------------------------------------------------- scanner */
  var html5Loaded = null;
  var scanner = null;
  var scannerRunning = false;

  function loadScannerLib() {
    if (window.Html5Qrcode) return Promise.resolve(window.Html5Qrcode);
    if (html5Loaded) return html5Loaded;
    var urls = [
      'https://unpkg.com/html5-qrcode@2.3.8/html5-qrcode.min.js',
      'https://cdn.jsdelivr.net/npm/html5-qrcode@2.3.8/html5-qrcode.min.js'
    ];
    html5Loaded = new Promise(function (resolve, reject) {
      var i = 0;
      function tryNext() {
        if (i >= urls.length) { reject(new Error('cdn')); return; }
        var script = document.createElement('script');
        script.src = urls[i];
        script.async = true;
        script.onload = function () {
          if (window.Html5Qrcode) resolve(window.Html5Qrcode);
          else { i += 1; tryNext(); }
        };
        script.onerror = function () { i += 1; tryNext(); };
        document.head.appendChild(script);
      }
      tryNext();
    });
    return html5Loaded;
  }

  function bindScanner() {
    var openBtn = $('#btnScan');
    if (openBtn) openBtn.addEventListener('click', openScanner);
    var closeBtn = $('#btnScanClose');
    if (closeBtn) closeBtn.addEventListener('click', function () { closeScanner(); });
    var manual = $('#btnScanManual');
    if (manual) {
      manual.addEventListener('click', function () {
        closeScanner();
        var el = $('#fIsbn');
        if (el) el.focus();
      });
    }
    var modal = $('#scanModal');
    if (modal) {
      modal.addEventListener('click', function (e) {
        if (e.target === modal) closeScanner();
      });
    }
    var file = $('#scanFile');
    if (file) {
      file.addEventListener('change', function () {
        var picked = file.files && file.files[0];
        if (!picked) return;
        scanFile(picked);
        file.value = '';
      });
    }
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && modal && !modal.hidden) closeScanner();
    });
  }

  function scanMessage(text, isError) {
    var el = $('#scanMsg');
    if (!el) return;
    el.textContent = text || '';
    el.className = 'form-note' + (isError ? ' is-error' : '');
  }

  function openScanner() {
    var modal = $('#scanModal');
    if (!modal) return;
    modal.hidden = false;
    scanMessage('카메라를 준비하고 있어요…');
    var reader = $('#scanReader');
    if (reader) reader.innerHTML = '<p class="scan-hint">카메라를 준비하고 있어요…</p>';

    loadScannerLib()
      .then(function (Lib) {
        if (reader) reader.innerHTML = '';
        scanner = new Lib('scanReader', { verbose: false });
        return scanner.start(
          { facingMode: 'environment' },
          { fps: 10, qrbox: { width: 260, height: 150 }, aspectRatio: 1.4 },
          onScanSuccess,
          function () { /* 프레임마다 오는 실패는 무시 */ }
        );
      })
      .then(function () {
        scannerRunning = true;
        scanMessage('바코드를 네모 안에 맞춰 주세요.');
      })
      .catch(function (err) {
        scanMessage(cameraMessage(err), true);
      });
  }

  function cameraMessage(err) {
    var name = (err && (err.name || err.message)) || '';
    if (/NotAllowed|Permission/i.test(name)) {
      return '카메라 권한이 꺼져 있어요. 아이폰은 설정 > Safari > 카메라를 허용으로 바꿔 주세요.';
    }
    if (/NotFound|Devices/i.test(name)) {
      return '카메라를 찾지 못했어요. 아래에서 사진을 고르거나 ISBN을 직접 입력해 주세요.';
    }
    if (/cdn/.test(name)) {
      return '스캐너를 불러오지 못했어요. ISBN을 직접 입력해 주세요.';
    }
    if (/NotSupported|secure/i.test(name)) {
      return '카메라는 https 주소에서만 열려요. ISBN을 직접 입력해 주세요.';
    }
    return '카메라를 열지 못했어요. ISBN을 직접 입력하거나 사진으로 골라 주세요.';
  }

  function stopScanner() {
    if (!scanner) return Promise.resolve();
    var current = scanner;
    scanner = null;
    scannerRunning = false;
    return current.stop()
      .catch(function () { return null; })
      .then(function () { return current.clear(); })
      .catch(function () { return null; });
  }

  function closeScanner() {
    var modal = $('#scanModal');
    if (modal) modal.hidden = true;
    stopScanner();
    scanMessage('');
  }

  function onScanSuccess(text) {
    var isbn = extractIsbn(text);
    if (!isbn || (!isValidIsbn13(isbn) && !isValidIsbn10(isbn))) {
      scanMessage('바코드를 읽었지만 ISBN이 아니에요. 다시 맞춰 주세요.', true);
      return;
    }
    if (navigator.vibrate) navigator.vibrate(40);
    closeScanner();
    var input = $('#fIsbn');
    if (input) input.value = isbn;
    runLookup();
  }

  function scanFile(file) {
    loadScannerLib()
      .then(function (Lib) {
        scanMessage('사진에서 바코드를 찾고 있어요…');
        var reader = $('#scanReader');
        if (reader) reader.innerHTML = '';
        if (!scanner) scanner = new Lib('scanReader', { verbose: false });
        return scanner.scanFile(file, true);
      })
      .then(function (text) {
        onScanSuccess(text);
      })
      .catch(function () {
        scanMessage('사진에서 바코드를 찾지 못했어요. 더 밝은 사진으로 다시 시도해 주세요.', true);
      });
  }

  /* --------------------------------------------------------- 전역 핸들러 */
  document.addEventListener('click', function (e) {
    var toggle = e.target.closest('[data-toggle-course]');
    if (toggle) {
      var card = toggle.closest('.course');
      if (card) {
        var open = card.getAttribute('data-open') !== 'false';
        card.setAttribute('data-open', open ? 'false' : 'true');
        toggle.setAttribute('aria-expanded', open ? 'false' : 'true');
      }
      return;
    }

    var logBtn = e.target.closest('[data-log-item]');
    if (logBtn && state.data) {
      var id = logBtn.getAttribute('data-log-item');
      var item = state.data.items.filter(function (i) { return i.id === id; })[0];
      if (item) openLogWith(item);
      return;
    }

    var speakBtn = e.target.closest('[data-speak]');
    if (speakBtn) {
      speakText(speakBtn.getAttribute('data-text'), speakBtn.getAttribute('data-speak'));
      return;
    }

    var cnMore = e.target.closest('[data-speak-toggle]');
    if (cnMore) {
      toggleSpeak(cnMore.getAttribute('data-speak-toggle'));
      return;
    }

    var speakMore = e.target.closest('[data-speak-more]');
    if (speakMore) {
      var code = speakMore.getAttribute('data-speak-more');
      state.speakOffset[code] = (state.speakOffset[code] || 0) + 1;
      renderTodayCards();
      return;
    }

    var cnMoreOld = e.target.closest('[data-cn-more]');
    if (cnMoreOld) {
      state.speakOffset.zh = (state.speakOffset.zh || 0) + 1;
      renderTodayCards();
      return;
    }

    var frMoreOld = e.target.closest('[data-fr-more]');
    if (frMoreOld) {
      state.speakOffset.fr = (state.speakOffset.fr || 0) + 1;
      renderTodayCards();
    }
  });

  document.addEventListener('change', function (e) {
    var label = e.target.closest('[data-check]');
    if (label && e.target.type === 'checkbox') {
      var key = label.getAttribute('data-check');
      var on = e.target.checked;
      setChecked(state.today, key, on);
      label.classList.toggle('is-done', on);
      updateCourseProgress(label.closest('.course'));
      var hero = $('#guideHero');
      if (hero) {
        var total = totalSteps();
        var done = todayDone();
        var pct = Math.round((done / total) * 100);
        var ring = hero.querySelector('.ring');
        if (ring) {
          ring.style.setProperty('--p', String(pct));
          ring.setAttribute('aria-label', '오늘 진행률 ' + pct + '퍼센트');
        }
        var num = hero.querySelector('.ring-num');
        if (num) num.textContent = pct + '%';
        var sub = hero.querySelector('.hero-sub');
        if (sub) {
          sub.innerHTML = '오늘 미션 <b>' + done + '/' + total + '</b> · ' +
            (done === 0 ? '20분만 책이랑 놀아 볼까요?' : done === total ? '오늘 미션 모두 끝! 최고예요 🎉' : '아주 잘하고 있어요!');
        }
        var sd = $('#streakDays');
        if (sd) sd.textContent = String(streakDays());
      }
      if (on) toast('잘했어요! 하나 끝 ✓');
    }
  });

  function updateCourseProgress(course) {
    if (!course) return;
    var boxes = $$('input[type="checkbox"]', course);
    var done = boxes.filter(function (b) { return b.checked; }).length;
    var label = course.querySelector('.course-progress');
    if (label) label.textContent = done + '/' + boxes.length;
  }

  function openLogWith(item) {
    state.form.type = item.type === 'video' ? '영상' : '책';
    state.form.lang = item.lang;
    state.form.activity = item.type === 'video' ? '영상' : '스스로 읽기';
    syncFormUI();

    var title = $('#fTitle');
    if (title) title.value = item.title;
    var level = $('#fLevel');
    if (level) {
      level.value = item.level;
      state.lastGuess = item.level;
    }
    var isbn = $('#fIsbn');
    if (isbn) isbn.value = '';
    var bi = $('#bookInfo');
    if (bi) { bi.hidden = true; bi.innerHTML = ''; }

    switchTab('log');
    var note = $('#saveState');
    if (note) {
      note.textContent = '“' + item.title + '” 정보를 채웠어요. 오늘 한 줄 독후감만 적으면 돼요.';
      note.className = 'form-note';
    }
    var review = $('#fReview');
    if (review) {
      window.setTimeout(function () {
        try { review.focus({ preventScroll: true }); } catch (err) { review.focus(); }
        review.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }, 260);
    }
  }

  /* Netlify 무료 플랜이 넣는 'Powered by Netlify' 배지가 휴대폰 하단 탭바를 덮지 않도록
     배지가 있을 때만 body 에 표시를 남긴다(배지가 없으면 아무 일도 없다). */
  function watchNetlifyBadge() {
    function apply() {
      if (!document.getElementById || !document.body || !document.body.classList) return;
      var badge = document.getElementById('nl-badge-frame');
      var lift = Boolean(badge) && window.innerWidth < 768;
      document.body.classList.toggle('has-nl-badge', lift);
    }
    apply();
    [300, 1000, 2500, 5000].forEach(function (ms) { window.setTimeout(apply, ms); });
    window.addEventListener('resize', apply);
    if (window.MutationObserver) {
      try { new MutationObserver(apply).observe(document.body, { childList: true }); } catch (err) { /* 무시 */ }
    }
  }

  /* 홈 화면 앱(standalone) 인식을 위한 서비스 워커 — http(s) 배포본에서만 등록
     (file:// 단일 HTML 미리보기에서는 등록하지 않는다) */
  if ('serviceWorker' in navigator && window.location.protocol.indexOf('http') === 0) {
    window.addEventListener('load', function () {
      try {
        navigator.serviceWorker.register('sw.js').catch(function () {});
      } catch (err) {}
    });
  }

  /* 테스트를 위해 일부 내부 함수 노출 */
  window.__eunseo = {
    state: state,
    guessLevel: guessLevel,
    extractIsbn: extractIsbn,
    isValidIsbn13: isValidIsbn13,
    isValidIsbn10: isValidIsbn10,
    normalizeIsbn: normalizeIsbn,
    openLogWith: openLogWith,
    renderTodayCards: renderTodayCards,
    speakText: speakText,
    itemActions: itemActions,
    todaySlice: todaySlice,
    speakPool: speakPool,
    speakSlice: speakSlice,
    speakItemHtml: speakItemHtml,
    courseTasksOf: courseTasksOf,
    toggleSpeak: toggleSpeak,
    loadSpeakPrefs: loadSpeakPrefs,
    todayDone: todayDone,
    renderSpeakChips: renderSpeakChips,
    levelOf: levelOf,
    stepOf: stepOf,
    stepsOf: stepsOf,
    childName: childName,
    openSettings: openSettings,
    closeSettings: closeSettings,
    renderKidLevels: renderKidLevels,
    confirmKidModal: confirmKidModal,
    saveProfile: saveProfile,
    loadProfile: loadProfile,
    applyProfile: applyProfile,
    dailyPick: dailyPick,
    filteredItems: filteredItems,
    renderGuide: renderGuide,
    renderLibrary: renderLibrary,
    loadRecords: loadRecords,
    uploadDeviceRecords: uploadDeviceRecords,
    profileSummary: profileSummary,
    defaultProfile: defaultProfile,
    exportRecords: exportRecords,
    importRecords: importRecords
  };
  // 중국어 읽기 탭이 공유 링크로 열릴 때 탭을 바꿀 수 있게
  window.__eunseoSettings = { open: openSettings, close: closeSettings };
  window.__eunseoSwitchTab = switchTab;
})();
