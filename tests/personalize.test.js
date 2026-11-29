/**
 * public/js/app.js 아이 맞춤 설정 검사 (가짜 DOM, 외부 의존성 없음)
 * 실행: node tests/personalize.test.js
 *
 * ① 칩·모달 렌더 ② 설문·직접 선택 ③ localStorage 저장/복원
 * ④ 제목·인사·독후감 이름 반영 ⑤ 오늘의 가이드 추천이 설정 레벨을 따르는지
 * ⑥ 라이브러리 레벨 필터 ⑦ 옛 단계 표기 0건
 */
'use strict';

const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const APP = fs.readFileSync(path.join(ROOT, 'public', 'js', 'app.js'), 'utf8');
const LIB = JSON.parse(fs.readFileSync(path.join(ROOT, 'public', 'data', 'library.json'), 'utf8'));

const checks = [];
async function check(name, fn) {
  try {
    await fn();
    checks.push(true);
    console.log('  ✓ ' + name);
  } catch (err) {
    checks.push(false);
    console.error('  ✗ ' + name + '\n    ' + (err && err.message));
  }
}

/* --------------------------------------------------------------- 가짜 DOM */

function makeEl() {
  const el = {
    innerHTML: '',
    textContent: '',
    value: '',
    hidden: false,
    title: '',
    className: '',
    files: [],
    style: { setProperty() {}, removeProperty() {} },
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    addEventListener() {},
    removeEventListener() {},
    appendChild() {},
    setAttribute(name, value) { this['attr:' + name] = value; },
    removeAttribute() {},
    getAttribute() { return null; },
    focus() {},
    blur() {},
    scrollIntoView() {},
    remove() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
  };
  return el;
}

function makeWindow(props) {
  const els = {};
  const listeners = {};
  const store = {};
  const win = Object.assign(
    {
      location: { protocol: 'https:' },
      addEventListener(type, fn) { listeners[type] = fn; },
      removeEventListener() {},
      setTimeout: (fn) => setTimeout(fn, 0),
      clearTimeout: (id) => clearTimeout(id),
      scrollTo() {},
      localStorage: {
        getItem: (k) => (k in store ? store[k] : null),
        setItem: (k, v) => { store[k] = String(v); },
        removeItem: (k) => { delete store[k]; },
      },
      document: {
        documentElement: makeEl(),
        addEventListener(type, fn) { listeners['doc:' + type] = fn; },
        querySelector(sel) {
          if (!els[sel]) els[sel] = makeEl();
          return els[sel];
        },
        querySelectorAll() { return []; },
        createElement() { return makeEl(); },
        head: makeEl(),
        body: makeEl(),
      },
    },
    props || {}
  );
  win.els = els;
  win.listeners = listeners;
  win.store = store;
  return win;
}

async function runApp(options) {
  const opts = options || {};
  const win = makeWindow(opts.windowProps);
  const fetchFn = async (url) => {
    const handler = opts.routes && (opts.routes[String(url).split('?')[0]] || opts.routes[String(url)]);
    if (!handler) return { ok: false, status: 404, json: async () => ({ ok: false }) };
    return handler();
  };
  const fn = new Function(
    'window', 'document', 'navigator', 'fetch', 'setTimeout', 'clearTimeout', 'console',
    APP + '\n//# sourceURL=app.js'
  );
  fn(win, win.document, {}, fetchFn, setTimeout, clearTimeout, console);
  const ready = win.listeners['doc:DOMContentLoaded'];
  assert.ok(ready, 'DOMContentLoaded 리스너가 없습니다');
  ready();
  for (let i = 0; i < 5; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  return { win, api: win.__eunseo, store: win.store };
}

const ROUTES = {
  '/.netlify/functions/library': () => ({ ok: true, status: 200, json: async () => Object.assign({}, LIB, { source: 'notion' }) }),
  '/.netlify/functions/notion-log': () => ({ ok: true, status: 200, json: async () => ({ ok: true, records: [] }) }),
};

/* ------------------------------------------------------------------ 검사 */

(async function main() {
  console.log('\n[아이 맞춤 칩]');

  await check('기본값은 은서 · 영어 3 · 한글 3 · 중국어 1 · 프랑스어 1', async () => {
    const { win, api } = await runApp({ routes: ROUTES });
    assert.strictEqual(win.__eunseo, api);
    assert.strictEqual(api.state.profile.name, '은서');
    assert.deepStrictEqual(api.state.profile.levels, { en: 3, ko: 3, zh: 1, fr: 1 });
    assert.strictEqual(win.els['#appTitle'].textContent, '은서의 다국어 놀이터');
    assert.strictEqual(win.els['#kidChipName'].textContent, '은서');
    assert.strictEqual(win.els['#fReviewLabel'].textContent, '은서의 한 줄 독후감');
    assert.ok(win.els['#guideHero'].innerHTML.includes('안녕, 은서!'), '인사말');
  });

  await check('칩을 누르면 모달에 4개 언어 × 설문 4지선다가 그려진다', async () => {
    const { win, api } = await runApp({ routes: ROUTES });
    api.openKidModal();
    const html = win.els['#kidLevels'].innerHTML;
    assert.strictEqual(win.els['#kidModal'].hidden, false, '모달이 열리지 않음');
    ['🇬🇧 영어', '🇰🇷 한글', '🇨🇳 중국어', '🇫🇷 프랑스어'].forEach((label) => {
      assert.ok(html.includes(label), label + ' 없음');
    });
    assert.strictEqual((html.match(/class="kid-lang"/g) || []).length, 4, '언어 묶음 4개가 아님');
    assert.strictEqual((html.match(/class="kid-opt[ "]/g) || []).length, 16, '설문 선택지 16개가 아님');
    assert.ok(html.includes('영어 책을 혼자 읽을 때 어떤 수준인가요?'), '영어 설문 질문 없음');
    assert.ok(html.includes('단계 직접 고르기'), '직접 선택 탭 없음');
    assert.ok(html.includes('지금 Step 3'), '현재 단계 표시 없음');
  });

  await check('단계 직접 고르기에는 Step 1~4와 공인 기준·보유 자료 수가 보인다', async () => {
    const { win, api } = await runApp({ routes: ROUTES });
    api.openKidModal();
    ['en', 'ko', 'zh', 'fr'].forEach((lang) => { api.state.kidMode[lang] = 'step'; });
    api.renderKidLevels();
    const html = win.els['#kidLevels'].innerHTML;
    assert.ok(html.includes('ORT 1~4 · AR 0.5~1.5 · Pre-A1'), 'Step 1 기준 없음');
    assert.ok(html.includes('ORT 5~9 · AR 1.5~2.5 · A1'), 'Step 2 기준 없음');
    assert.ok(html.includes('ORT 10~12 · AR 2.5~4.5 · A2'), 'Step 3 기준 없음');
    assert.ok(html.includes('AR 4.5+ · Lexile 650L+ · B1'), 'Step 4 기준 없음');
    assert.ok(/책 \d+ · 영상 \d+/.test(html), '자료 수 표시 없음');
    const zhBlock = html.split('<section class="kid-lang" data-lang="zh"')[1] || '';
    assert.ok(zhBlock.includes('YCT 이전·입문'), '중국어 Step 1 기준 없음');
    assert.ok(zhBlock.includes('HSK 4+'), '중국어 Step 4 기준 없음');
  });

  console.log('\n[설문·직접 선택 → 저장]');

  await check('설문으로 고르고 이름을 바꾸면 저장되고 화면이 함께 바뀐다', async () => {
    const { win, api, store } = await runApp({ routes: ROUTES });
    api.openKidModal();
    win.els['#kidName'].value = '민지';
    api.state.kidDraft.name = '민지';
    api.state.kidDraft.levels.en = 1;
    api.state.kidDraft.levels.ko = 2;
    api.confirmKidModal();
    const saved = JSON.parse(store['eunseo.profile.v1']);
    assert.strictEqual(saved.name, '민지');
    assert.deepStrictEqual(saved.levels, { en: 1, ko: 2, zh: 1, fr: 1 });
    assert.strictEqual(win.els['#appTitle'].textContent, '민지의 다국어 놀이터');
    assert.strictEqual(win.els['#kidChipName'].textContent, '민지');
    assert.strictEqual(win.els['#fReviewLabel'].textContent, '민지의 한 줄 독후감');
    assert.ok(win.els['#guideHero'].innerHTML.includes('안녕, 민지!'), '인사말이 안 바뀜');
    assert.strictEqual(win.els['#kidModal'].hidden, true, '저장 후 모달이 닫히지 않음');
  });

  await check('저장한 값은 다시 열어도 그대로다 (localStorage)', async () => {
    const first = await runApp({ routes: ROUTES });
    first.api.openKidModal();
    first.win.els['#kidName'].value = '하준';
    first.api.state.kidDraft.name = '하준';
    first.api.state.kidDraft.levels.fr = 3;
    first.api.confirmKidModal();
    const second = await runApp({ routes: ROUTES, windowProps: { localStorage: first.win.localStorage } });
    assert.strictEqual(second.api.state.profile.name, '하준');
    assert.strictEqual(second.api.state.profile.levels.fr, 3);
    assert.ok(second.win.els['#appTitle'].textContent.includes('하준'));
  });

  await check('기본값으로 되돌리면 은서 현재 레벨로 돌아간다', async () => {
    const { api } = await runApp({ routes: ROUTES });
    api.openKidModal();
    api.state.kidDraft.name = '다른이름';
    api.state.kidDraft.levels.zh = 4;
    api.confirmKidModal();
    const reset = api.defaultProfile();
    assert.strictEqual(reset.name, '은서');
    assert.deepStrictEqual(reset.levels, { en: 3, ko: 3, zh: 1, fr: 1 });
  });

  await check('이름이 비면 기본 이름을 유지하고 12자까지만 쓴다', async () => {
    const { win, api } = await runApp({ routes: ROUTES });
    api.openKidModal();
    api.state.kidDraft.name = '';
    api.confirmKidModal();
    assert.strictEqual(api.state.profile.name, '은서');
    api.saveProfile({ name: '가나다라마바사아자차카타파하', levels: { en: 2, ko: 2, zh: 2, fr: 2 } });
    assert.strictEqual(api.state.profile.name.length, 12);
    api.applyProfile();
    assert.strictEqual(win.els['#kidChipName'].textContent.length, 12);
  });

  console.log('\n[오늘의 가이드 · 라이브러리 연동]');

  await check('오늘의 추천 책·영상이 설정한 Step 자료에서 나온다', async () => {
    const { api } = await runApp({ routes: ROUTES });
    api.saveProfile({ name: '은서', levels: { en: 1, ko: 2, zh: 1, fr: 4 } });
    ['en', 'ko', 'zh', 'fr'].forEach((lang) => {
      const book = api.dailyPick(lang, 'book');
      const video = api.dailyPick(lang, 'video');
      assert.ok(book, lang + ' 책 추천 없음');
      assert.strictEqual(book.tier, api.state.profile.levels[lang], lang + ' 책 tier');
      assert.ok(video, lang + ' 영상 추천 없음');
      assert.strictEqual(video.tier, api.state.profile.levels[lang], lang + ' 영상 tier');
    });
  });

  await check('레벨을 올리면 추천 자료도 바뀐다', async () => {
    const { api } = await runApp({ routes: ROUTES });
    api.saveProfile({ name: '은서', levels: { en: 1, ko: 3, zh: 1, fr: 1 } });
    const a = api.dailyPick('en', 'book');
    api.saveProfile({ name: '은서', levels: { en: 4, ko: 3, zh: 1, fr: 1 } });
    const b = api.dailyPick('en', 'book');
    assert.notStrictEqual(a.tier, b.tier, '추천 tier 가 그대로');
    assert.strictEqual(b.tier, 4);
  });

  await check('라이브러리 “맞춤 레벨만” 필터가 설정 레벨 자료만 남긴다', async () => {
    const { win, api } = await runApp({ routes: ROUTES });
    api.state.levelOnly = true;
    api.renderLibrary();
    const list = api.filteredItems();
    assert.ok(list.length > 0, '자료가 없음');
    list.forEach((item) => {
      assert.strictEqual(Number(item.tier), api.state.profile.levels[item.lang], item.title);
    });
    const all = LIB.items.length;
    assert.ok(list.length < all, '필터가 아무것도 거르지 않음');
    assert.ok(win.els['#resultCount'].textContent.includes('맞춤'), '결과 줄에 맞춤 표시 없음');
    assert.ok(win.els['#levelFilter'].innerHTML.includes('은서 맞춤 해제'), '칩 상태가 바뀌지 않음');
  });

  await check('라이브러리 난이도 선택지가 Step 1~4 + 공인 기준으로 나온다', async () => {
    const { win, api } = await runApp({ routes: ROUTES });
    api.state.langFilter = 'en';
    api.renderLibrary();
    const html = win.els['#stageFilter'].innerHTML;
    assert.ok(html.includes('Step 1 · ORT 1~4 · AR 0.5~1.5 · Pre-A1'), '영어 Step 1 선택지 없음');
    assert.ok(html.includes('en#4'), 'Step 4 값 없음');
    api.state.stageFilter = 'en#2';
    const list = api.filteredItems();
    list.forEach((i) => {
      assert.strictEqual(i.lang, 'en');
      assert.strictEqual(i.tier, 2);
    });
  });

  await check('코스 카드가 아이의 Step과 공인 기준을 보여 준다', async () => {
    const { win } = await runApp({ routes: ROUTES });
    const html = win.els['#guideCourses'].innerHTML;
    assert.ok(html.includes('Step 3'), '영어/한글 Step 3 없음');
    assert.ok(html.includes('ORT 10~12 · AR 2.5~4.5 · A2'), '영어 기준 없음');
    assert.ok(html.includes('YCT 이전·입문'), '중국어 기준 없음');
  });

  console.log('\n[표기 검사]');

  const OLD_BRAND = '잠' + '수네';
  const OLD_STAGE = new RegExp('(^|[^A-Za-z])J[1-' + '7]([^0-9]|$)');

  await check('화면 어디에도 옛 단계 표기가 없다', async () => {
    const { win, api } = await runApp({ routes: ROUTES });
    api.openKidModal();
    const html = [
      win.els['#guideHero'].innerHTML, win.els['#guidePick'].innerHTML, win.els['#guideToday'].innerHTML,
      win.els['#guideCourses'].innerHTML, win.els['#libraryList'].innerHTML, win.els['#kidLevels'].innerHTML,
      win.els['#stageFilter'].innerHTML, win.els['#levelFilter'].innerHTML,
    ].join('\n');
    assert.ok(!html.includes(OLD_BRAND), '옛 브랜드 표기');
    assert.ok(!OLD_STAGE.test(html), 'J단계 표기');
  });

  await check('설문 응답 → 단계 매핑이 1:1이다 (4개 언어)', async () => {
    const { win, api } = await runApp({ routes: ROUTES });
    api.openKidModal();
    ['en', 'ko', 'zh', 'fr'].forEach((lang) => {
      const survey = LIB.levels[lang].survey;
      survey.options.forEach((opt) => {
        api.state.kidDraft.levels[lang] = opt.tier;
        const step = api.stepOf(lang, api.state.kidDraft.levels[lang]);
        assert.strictEqual(step.tier, opt.tier, lang + ' ' + opt.text);
        assert.ok(step.standard && step.standard.length > 4, lang + ' 기준 없음');
      });
    });
    assert.ok(win.els['#kidLevels'].innerHTML.length > 500);
  });

  const passed = checks.filter(Boolean).length;
  console.log('\n' + passed + '/' + checks.length + ' 통과');
  if (passed !== checks.length) process.exit(1);
})();
