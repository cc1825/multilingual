/**
 * public/js/app.js 자료 로딩·렌더링 검사 (가짜 DOM, 외부 의존성 없음)
 * 실행: node tests/app.test.js
 *
 * 브라우저 없이 앱 스크립트를 실행해 ① 미리보기 자료 ② 노션 함수(성공) ③ 함수 실패 시
 * data/library.json 대체 — 세 경로가 모두 카드까지 그려지는지 확인합니다.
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
    className: '',
    files: [],
    style: { setProperty() {}, removeProperty() {} },
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    addEventListener() {},
    removeEventListener() {},
    appendChild() {},
    setAttribute() {},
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
  return win;
}

async function runApp(options) {
  const opts = options || {};
  const win = makeWindow(opts.windowProps);
  const requests = [];
  const fetchFn = async (url) => {
    requests.push(String(url));
    const handler = opts.routes[String(url).split('?')[0]] || opts.routes[String(url)];
    if (!handler) return { ok: false, status: 404, json: async () => ({ ok: false }) };
    return handler();
  };

  const sandbox = {
    window: win,
    document: win.document,
    navigator: {},
    fetch: fetchFn,
    console,
    setTimeout,
    clearTimeout,
    Promise,
    Date,
    Math,
    Intl,
    Object,
    Array,
    JSON,
    String,
    Number,
    Boolean,
    RegExp,
    Error,
    encodeURIComponent,
    decodeURIComponent,
  };

  const fn = new Function(
    'window', 'document', 'navigator', 'fetch', 'setTimeout', 'clearTimeout', 'console',
    APP + '\n//# sourceURL=app.js'
  );
  fn(win, win.document, sandbox.navigator, fetchFn, setTimeout, clearTimeout, console);

  // DOMContentLoaded 를 직접 실행하고 비동기 로딩이 끝날 때까지 기다립니다.
  const ready = win.listeners['doc:DOMContentLoaded'];
  assert.ok(ready, 'DOMContentLoaded 리스너가 없습니다');
  ready();
  for (let i = 0; i < 5; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  return { win, requests };
}

/* ------------------------------------------------------------------ 검사 */

(async function main() {
  console.log('\n[자료 로딩 경로]');

  await check('미리보기(window.__LIB_DATA__)는 함수를 부르지 않고 그대로 그린다', async () => {
    const { win, requests } = await runApp({
      windowProps: { __LIB_DATA__: LIB },
      routes: {},
    });
    assert.deepStrictEqual(requests.filter((u) => u.indexOf('/library') >= 0), [], '미리보기인데 자료 함수를 부름');
    const html = win.els['#libraryList'].innerHTML;
    assert.ok(html.length > 2000, '카드가 그려지지 않음');
    assert.ok(html.includes('Magic Tree House'), '영어 책 카드 없음');
    assert.ok(html.includes('Storynory'), '무료 사이트 카드 없음');
    assert.strictEqual(win.__eunseo.state.items, undefined);
    assert.strictEqual(win.__eunseo.state.dataSource, 'preview');
  });

  await check('노션 자료 함수가 응답하면 그 자료로 그리고 “노션 연동”을 표시한다', async () => {
    const notion = JSON.parse(JSON.stringify(LIB));
    notion.source = 'notion';
    notion.count = notion.items.length;
    notion.items[0].title = '노션에서 온 책';
    const { win, requests } = await runApp({
      routes: {
        '/.netlify/functions/library': () => ({ ok: true, status: 200, json: async () => notion }),
        '/.netlify/functions/notion-log': () => ({ ok: true, status: 200, json: async () => ({ ok: true, records: [] }) }),
      },
    });
    assert.ok(requests.includes('/.netlify/functions/library'), '자료 함수를 부르지 않음');
    assert.strictEqual(win.__eunseo.state.dataSource, 'notion');
    const html = win.els['#libraryList'].innerHTML;
    assert.ok(html.includes('노션에서 온 책'), '노션 자료가 그려지지 않음');
    assert.ok(win.els['#resultCount'].textContent.includes('노션 연동'), '결과 줄에 노션 연동 표시가 없음');
  });

  await check('자료 함수가 실패하면 data/library.json 으로 대체한다', async () => {
    const { win, requests } = await runApp({
      routes: {
        '/.netlify/functions/library': () => ({ ok: false, status: 502, json: async () => ({}) }),
        'data/library.json': () => ({ ok: true, status: 200, json: async () => LIB }),
        '/.netlify/functions/notion-log': () => ({ ok: true, status: 200, json: async () => ({ ok: true, records: [] }) }),
      },
    });
    assert.ok(requests.includes('/.netlify/functions/library'));
    assert.ok(requests.includes('data/library.json'), '대체 자료를 부르지 않음');
    assert.strictEqual(win.__eunseo.state.dataSource, 'file');
    assert.ok(win.els['#libraryList'].innerHTML.includes('Magic Tree House'));
    assert.ok(!win.els['#resultCount'].textContent.includes('노션 연동'));
  });

  await check('자료 함수가 이상한 모양을 주면 파일로 대체한다', async () => {
    const { win } = await runApp({
      routes: {
        '/.netlify/functions/library': () => ({ ok: true, status: 200, json: async () => ({ ok: true, items: [] }) }),
        'data/library.json': () => ({ ok: true, status: 200, json: async () => LIB }),
        '/.netlify/functions/notion-log': () => ({ ok: true, status: 200, json: async () => ({ ok: true, records: [] }) }),
      },
    });
    assert.strictEqual(win.__eunseo.state.dataSource, 'file');
    assert.ok(win.els['#libraryList'].innerHTML.includes('Magic Tree House'));
  });

  await check('한국어 책 카드에는 “도서관에서 찾기” 버튼이 없다 — 라이브러리 카드', async () => {
    const { win } = await runApp({ windowProps: { __LIB_DATA__: LIB }, routes: {} });
    const cards = win.els['#libraryList'].innerHTML.split('<article class="lib-card"').slice(1);
    const koCard = cards.find((c) => c.includes('구름빵'));
    assert.ok(koCard, '한국어 책 카드가 없음');
    assert.ok(!koCard.includes('도서관에서 찾기'), '한국어 책에 도서관 버튼이 남아 있음');
    assert.ok(!koCard.includes('openlibrary.org'), '한국어 책에 Open Library 링크가 남아 있음');
    const enCard = cards.find((c) => c.includes('Charlotte'));
    assert.ok(enCard && enCard.includes('도서관에서 찾기'), '영어 책의 도서관 버튼이 사라짐');
    const noLibCard = cards.find((c) => c.includes('The Wild Robot'));
    assert.ok(noLibCard && !noLibCard.includes('도서관에서 찾기'), '검증에서 뺀 책에 도서관 버튼이 남음');
  });

  await check('자료에 readUrl이 있어도 한국어 책에는 버튼을 안 그린다 — 오늘의 추천·라이브러리 공통 함수', async () => {
    const { win } = await runApp({ windowProps: { __LIB_DATA__: LIB }, routes: {} });
    const fake = 'https://openlibrary.org/search?q=test';
    const ko = LIB.items.find((i) => i.lang === 'ko');
    const koHtml = win.__eunseo.itemActions(Object.assign({}, ko, { readUrl: fake, readLabel: '도서관에서 찾기' }));
    assert.ok(!koHtml.includes('도서관에서 찾기'), '한국어 책에 도서관 버튼이 그려짐');
    assert.ok(!koHtml.includes(fake), '한국어 책에 Open Library 링크가 들어감');
    ['en', 'fr'].forEach((lang) => {
      const book = LIB.items.find((i) => i.lang === lang && i.type === 'book');
      const html = win.__eunseo.itemActions(Object.assign({}, book, { readUrl: fake, readLabel: '도서관에서 찾기' }));
      assert.ok(html.includes('도서관에서 찾기'), lang + ' 책의 도서관 버튼이 사라짐');
    });
  });

  await check('중국어 그림책 카드: 첫 버튼이 1:1 무료 읽기 링크, 유튜브 검색 버튼 없음', async () => {
    const { win } = await runApp({ windowProps: { __LIB_DATA__: LIB }, routes: {} });
    const book = LIB.items.find((i) => i.id === 'zh-b-1');
    const html = win.__eunseo.itemActions(book);
    assert.ok(html.includes('href="' + book.url + '"'), '책 페이지 직링크가 없음');
    assert.ok(html.includes('📖 무료로 읽기'), '무료 읽기 버튼 이름이 아님');
    assert.ok(!html.includes('youtube.com/results'), '유튜브 검색 버튼이 남음');
    assert.ok(!html.includes('도서관에서 찾기'), '중국어 그림책에 도서관 버튼이 붙음');
    assert.ok(html.indexOf(book.url) < html.indexOf('기록하기'), '읽기 버튼이 기록 버튼보다 뒤에 있음');
  });

  await check('낭독 영상이 있는 책은 낭독 버튼이 먼저, 읽기 링크는 두 번째', async () => {
    const { win } = await runApp({ windowProps: { __LIB_DATA__: LIB }, routes: {} });
    const chat = LIB.items.find((i) => i.id === 'zh-b-9'); // 好饿的毛毛虫 (유튜브 낭독)
    const html = win.__eunseo.itemActions(chat);
    assert.ok(html.includes(chat.readAloudUrl), '낭독 링크가 없음');
    assert.ok(html.includes('낭독 듣기'), '낭독 버튼 이름이 아님');
    assert.ok(!html.includes('youtube.com/results'), '검색 버튼이 대신 그려짐');
  });

  await check('무료 사이트에 중국어 그림책 사이트 3곳이 보인다', async () => {
    const { win } = await runApp({ windowProps: { __LIB_DATA__: LIB }, routes: {} });
    const html = win.els['#platformList'].innerHTML;
    ['Little Fox Chinese', 'Boba Chinese Library', 'Pagine 중국어 그림책'].forEach((name) => {
      assert.ok(html.includes(name), name + ' 카드 없음');
    });
    assert.ok(html.includes('bbchinese.com'), 'Boba 링크 없음');
    assert.ok(html.includes('pagineapp.com'), 'Pagine 링크 없음');
  });

  await check('오늘의 가이드에 4개 언어 말하기 카드가 그려진다 (제목·켜기 칩·문장)', async () => {
    const { win } = await runApp({ windowProps: { __LIB_DATA__: LIB }, routes: {} });
    const html = win.els['#guideToday'].innerHTML;
    ['ko', 'en', 'zh', 'fr'].forEach((code) => {
      assert.ok(html.includes('data-speak-card="' + code + '"'), code + ' 카드 없음');
      assert.ok(html.includes('data-speak="' + { ko: 'ko-KR', en: 'en-US', zh: 'zh-CN', fr: 'fr-FR' }[code] + '"'), code + ' 듣기 버튼 없음');
    });
    assert.strictEqual((html.match(/class="speak-item"/g) || []).length, 12, '언어마다 3문장이 아님');
    // 제목 옆 켜기/끄기 칩 — 한·영·중·프
    const chips = win.els['#speakChips'].innerHTML;
    ['ko', 'en', 'zh', 'fr'].forEach((code) => {
      assert.ok(chips.includes('data-speak-toggle="' + code + '"'), code + ' 칩 없음');
      assert.ok(chips.includes('aria-pressed="true"'), '기본값이 켜짐이 아님');
    });
    assert.ok(chips.includes('>한<') || chips.includes('한</button>'), '한 칩 글자 없음');
  });

  await check('중국어 🔊 버튼은 글자 옆 한 줄 — 한글 버튼명 없이 아이콘만', async () => {
    const { win } = await runApp({ windowProps: { __LIB_DATA__: LIB }, routes: {} });
    const html = win.els['#guideToday'].innerHTML;
    const card = html.split('data-speak-card="zh"')[1].split('</article>')[0];
    assert.ok(card.includes('class="speak-item"'), '한 줄 배치용 speak-item 이 없음');
    assert.ok(card.includes('>🔊</button>'), '🔊 아이콘 버튼이 없음');
    assert.ok(!card.includes('따라 읽기'), '중국어 버튼에 한글 이름이 붙음');
    // 버튼이 문장 복사부(si-copy) 밖, 같은 항목 안에 있다 = 오른쪽 옆 한 줄
    const item = card.split('<li class="speak-item"')[1].split('</li>')[0];
    assert.ok(item.indexOf('si-copy') < item.indexOf('say-btn'), '버튼이 글자 앞에 있음');
  });

  await check('언어별 Step 에 맞는 문장이 나온다 (4개 언어 × Step 1~4)', async () => {
    for (const code of ['ko', 'en', 'zh', 'fr']) {
      for (const tier of [1, 2, 3, 4]) {
        const { win } = await runApp({ windowProps: { __LIB_DATA__: LIB }, routes: {} });
        const profile = { name: '은서', levels: { en: 3, ko: 3, zh: 1, fr: 1 } };
        profile.levels[code] = tier;
        win.__eunseo.saveProfile(profile);
        win.__eunseo.renderTodayCards();
        const card = win.els['#guideToday'].innerHTML.split('data-speak-card="' + code + '"')[1].split('</article>')[0];
        assert.ok(card.includes('Step ' + tier), code + ' Step ' + tier + ' 표시 없음');
        const pool = LIB.speaking.filter((x) => x.lang === code && Number(x.tier) === tier);
        const shown = Array.from(card.matchAll(/data-text="([^"]+)"/g)).map((m) => m[1]);
        assert.ok(shown.length >= 3, code + tier + ' 문장이 3개 미만');
        shown.forEach((t) => {
          assert.ok(pool.some((x) => x.text === t), code + ' Step ' + tier + ' 아닌 문장: ' + t);
        });
      }
    }
  });

  await check('말하기 카드 언어 칩을 끄면 그 카드가 사라지고 localStorage 에 남는다', async () => {
    const { win } = await runApp({ windowProps: { __LIB_DATA__: LIB }, routes: {} });
    win.__eunseo.toggleSpeak('zh');
    win.__eunseo.renderTodayCards();
    assert.ok(!win.els['#guideToday'].innerHTML.includes('data-speak-card="zh"'), '끈 중국어 카드가 남음');
    assert.ok(win.els['#guideToday'].innerHTML.includes('data-speak-card="fr"'), '다른 카드까지 사라짐');
    const saved = JSON.parse(win.localStorage.getItem('eunseo.speaking.v1'));
    assert.strictEqual(saved.on.zh, false);
    // 다시 켜면 돌아온다
    win.__eunseo.toggleSpeak('zh');
    win.__eunseo.renderTodayCards();
    assert.ok(win.els['#guideToday'].innerHTML.includes('data-speak-card="zh"'), '다시 켜도 안 나옴');
  });

  await check('오늘의 코스가 스텝별 할 일을 체크박스로 보여 준다', async () => {
    const { win } = await runApp({ windowProps: { __LIB_DATA__: LIB }, routes: {} });
    const html = win.els['#guideCourses'].innerHTML;
    const tasks = LIB.courseTasks.filter((t) => t.lang === 'en' && t.tier === 3);
    tasks.forEach((t) => {
      assert.ok(html.includes(t.task.replace(/&/g, '&amp;')), '영어 Step 3 할 일이 없음: ' + t.task);
    });
    assert.ok(html.includes('data-check="ct:en:3:1"'), '체크 키가 없음');
    assert.ok(html.includes('type="checkbox"') || html.includes('<input'), '체크박스 없음');
    // 단계를 바꾸면 그 단계의 할 일로 바뀐다
    const profile = { name: '은서', levels: { en: 1, ko: 3, zh: 1, fr: 1 } };
    win.__eunseo.saveProfile(profile);
    win.__eunseo.renderGuide();
    const html1 = win.els['#guideCourses'].innerHTML;
    const step1 = LIB.courseTasks.filter((t) => t.lang === 'en' && t.tier === 1);
    step1.forEach((t) => assert.ok(html1.includes(t.task.replace(/&/g, '&amp;')), '영어 Step 1 할 일이 없음: ' + t.task));
  });

  await check('날짜 기준 3개/4개 순환 — 묶음을 넘기면 다른 문장이 나온다', async () => {
    const { win } = await runApp({ windowProps: { __LIB_DATA__: LIB }, routes: {} });
    const first = win.__eunseo.todaySlice(LIB.chineseSentences, 3, 0).items.map((s2) => s2.no);
    const next = win.__eunseo.todaySlice(LIB.chineseSentences, 3, 1).items.map((s2) => s2.no);
    assert.strictEqual(first.length, 3);
    assert.notDeepStrictEqual(first, next, '다음 묶음이 같음');
    const frFirst = win.__eunseo.todaySlice(LIB.frenchWords, 4, 0).items.map((w) => w.fr);
    assert.strictEqual(frFirst.length, 4);
  });

  await check('소리로 읽기 API가 없어도 앱이 멈추지 않는다', async () => {
    const { win } = await runApp({ windowProps: { __LIB_DATA__: LIB }, routes: {} });
    win.__eunseo.speakText('老师好', 'zh-CN');
    assert.ok(win.els['#toast'], '토스트 요소가 없음');
  });

  await check('정적 모드(GitHub Pages)에서는 노션 함수를 한 번도 부르지 않고 내장 자료로 그린다', async () => {
    const { win, requests } = await runApp({
      windowProps: { __STATIC_MODE__: true, location: { protocol: 'https:', hostname: 'cc1825.github.io' } },
      routes: {
        'data/library.json': () => ({ ok: true, status: 200, json: async () => LIB }),
        '/.netlify/functions/library': () => { throw new Error('정적 모드인데 자료 함수를 부름'); },
        '/.netlify/functions/notion-log': () => { throw new Error('정적 모드인데 기록 함수를 부름'); },
      },
    });
    assert.deepStrictEqual(
      requests.filter((u) => u.indexOf('/.netlify/functions/') >= 0),
      [],
      '정적 모드인데 노션 함수를 부름: ' + requests.join(', ')
    );
    assert.strictEqual(win.__eunseo.state.dataSource, 'static');
    assert.ok(win.els['#libraryList'].innerHTML.includes('Magic Tree House'), '내장 자료로 카드가 안 그려짐');
    assert.ok(win.els['#guideToday'].innerHTML.includes('data-speak-card="zh"'), '말하기 카드가 안 그려짐');
    assert.ok(win.els['#syncNote'].textContent.includes('이 브라우저에만'), '기기 저장 안내가 없음: ' + win.els['#syncNote'].textContent);
  });

  await check('정적 모드가 아니면 기존처럼 노션 함수를 부른다(Netlify 동작 유지)', async () => {
    const notion = JSON.parse(JSON.stringify(LIB));
    notion.source = 'notion';
    const { requests } = await runApp({
      routes: {
        '/.netlify/functions/library': () => ({ ok: true, status: 200, json: async () => notion }),
        '/.netlify/functions/notion-log': () => ({ ok: true, status: 200, json: async () => ({ ok: true, records: [] }) }),
      },
    });
    assert.ok(requests.includes('/.netlify/functions/library'), 'Netlify 모드인데 자료 함수를 안 부름');
    assert.ok(requests.includes('/.netlify/functions/notion-log?limit=80'), 'Netlify 모드인데 기록 함수를 안 부름');
  });

  const passed = checks.filter(Boolean).length;
  console.log('\n' + passed + '/' + checks.length + ' 통과');
  if (passed !== checks.length) process.exit(1);
})();
