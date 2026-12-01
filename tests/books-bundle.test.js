/**
 * tests/books-bundle.test.js — data/books.json (노션 책 DB 묶음) 과 정적 판 병합 검사
 *   node tests/books-bundle.test.js
 *
 * GitHub Pages(정적) 판에서는 노션 함수가 없어, 이미 등록된 책을 books.json 에서 읽어
 * 이 기기(localStorage)에 있는 책과 합칩니다. 이 파일은 그 두 가지를 확인합니다.
 *  · books.json 내용(책 5권·본문·언어·id 중복 없음)
 *  · 정적 모드에서 병합 — 이 기기 책이 먼저, 고친 책은 유지, 지운 책은 다시 나타나지 않음
 *  · books.json 사본은 localStorage 에 쓰지 않음(Netlify 판과 섞이지 않게)
 */
'use strict';

const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const BUNDLE_PATH = path.join(ROOT, 'public', 'data', 'books.json');
const BUNDLE = JSON.parse(fs.readFileSync(BUNDLE_PATH, 'utf8'));

/* --------------------------------------------------------- 가짜 브라우저 */
function makeStorage() {
  const map = new Map();
  return {
    map,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
    clear: () => map.clear(),
  };
}

const storage = makeStorage();
const fetched = [];
globalThis.localStorage = storage;
globalThis.location = {
  protocol: 'https:',
  hostname: 'cc1825.github.io',
  href: 'https://cc1825.github.io/multilingual/',
  origin: 'https://cc1825.github.io',
  pathname: '/multilingual/',
  hash: '',
};
globalThis.__STATIC_MODE__ = true;
globalThis.fetch = (url) => {
  fetched.push(String(url));
  const body = JSON.parse(JSON.stringify(BUNDLE));
  return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) });
};

const Zh = require(path.join(ROOT, 'public', 'js', 'zh-reader.js'));

let passed = 0;
let failed = 0;
function check(name, fn) {
  try {
    fn();
    passed += 1;
    console.log('  ok  ' + name);
  } catch (err) {
    failed += 1;
    console.error('  FAIL ' + name);
    console.error('       ' + (err && err.message));
    process.exitCode = 1;
  }
}

async function checkAsync(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log('  ok  ' + name);
  } catch (err) {
    failed += 1;
    console.error('  FAIL ' + name);
    console.error('       ' + (err && err.message));
    process.exitCode = 1;
  }
}

function reset(books) {
  storage.clear();
  Zh.state.books = books || [];
  Zh.state.bundleLoaded = false;
  Zh.state.bundleCount = 0;
  Zh.state.bundlePromise = null;
  Zh.state.textBusy = {};
  Zh.state.currentId = '';
}

const LS_BOOKS = 'eunseo.books.v2';
const LS_HIDDEN = 'eunseo.books.bundle-hidden.v1';

console.log('books.json: 내용');
check('meta 와 books 가 있고 책 수가 맞는다', () => {
  assert.ok(BUNDLE.meta && BUNDLE.meta.generated, 'meta.generated 없음');
  assert.match(BUNDLE.meta.parentId, /^[0-9a-f-]{36}$/i);
  assert.ok(Array.isArray(BUNDLE.books));
  assert.strictEqual(BUNDLE.meta.count, BUNDLE.books.length);
  assert.ok(BUNDLE.books.length >= 5, '책 ' + BUNDLE.books.length + '권');
});

check('책마다 id·제목·언어·본문이 있고 id 가 겹치지 않는다', () => {
  const ids = new Set();
  BUNDLE.books.forEach((b) => {
    assert.match(b.id, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, 'id ' + b.id);
    assert.ok(!ids.has(b.id), 'id 중복 ' + b.id);
    ids.add(b.id);
    assert.ok(b.title && b.title.trim(), '제목 없음');
    assert.ok(['ko', 'en', 'zh', 'fr'].includes(b.lang), b.title + ' lang=' + b.lang);
    assert.ok(typeof b.text === 'string' && b.text.length > 40, b.title + ' 본문 ' + b.text.length + '자');
  });
});

check('노션에 있던 책 5권이 모두 담겨 있다 (본문도 끝까지)', () => {
  const byTitle = {};
  BUNDLE.books.forEach((b) => { byTitle[b.title] = b; });
  ['달빛 우체국', 'The Lost Kitten of Maple Street', 'Le chat de Mina', '小熊找月亮', '한어1-하'].forEach((t) => {
    assert.ok(byTitle[t], t + ' 없음');
  });
  assert.match(byTitle['小熊找月亮'].text, /^从前，森林里住着一只小熊。/);
  assert.strictEqual(byTitle['小熊找月亮'].lang, 'zh');
  assert.strictEqual(byTitle['한어1-하'].lang, 'zh');
  assert.match(byTitle['한어1-하'].text, /成了一朵白云，一朵很美很美的白云。$/);
  assert.match(byTitle['달빛 우체국'].text, /달님께\. 오늘 저는 아주 좋은 우체국을 알게 되었어요/);
  assert.strictEqual(byTitle['달빛 우체국'].lang, 'ko');
  assert.match(byTitle['The Lost Kitten of Maple Street'].text, /you can call me from the window\.["”]?$/);
  assert.strictEqual(byTitle['The Lost Kitten of Maple Street'].lang, 'en');
  assert.match(byTitle['Le chat de Mina'].text, /Bonne nuit, Mina/);
  assert.strictEqual(byTitle['Le chat de Mina'].lang, 'fr');
});

console.log('\nbooks.json: 정적 판 병합');

(async () => {
  await checkAsync('정적 모드에서 books.json 을 받아 책이 바로 뜬다', async () => {
    reset();
    const ok = await Zh.loadBundle();
    assert.strictEqual(ok, true);
    assert.ok(fetched.some((u) => /data\/books\.json$/.test(u)), 'books.json 을 부르지 않았습니다: ' + fetched.join(', '));
    assert.strictEqual(Zh.state.books.length, BUNDLE.books.length);
    assert.strictEqual(Zh.state.bundleCount, BUNDLE.books.length);
    Zh.state.books.forEach((b) => {
      assert.strictEqual(b.fromBundle, true, b.title);
      assert.strictEqual(b.bundleCopy, true, b.title);
      assert.strictEqual(b.textLoaded, true, b.title);
      assert.ok(b.sentences > 0, b.title + ' 문장 수');
    });
  });

  await checkAsync('books.json 책은 순서를 지켜 담긴다', async () => {
    reset();
    await Zh.loadBundle();
    assert.deepStrictEqual(Zh.state.books.map((b) => b.id), BUNDLE.books.map((b) => b.id));
  });

  await checkAsync('books.json 사본은 localStorage 에 쓰지 않는다 (Netlify 판과 안 섞이게)', async () => {
    reset();
    await Zh.loadBundle();
    Zh.saveBooks();
    const saved = storage.getItem(LS_BOOKS);
    assert.ok(saved === null || JSON.parse(saved).length === 0, '묶음 책이 저장소에 쓰였습니다: ' + saved);
  });

  await checkAsync('이 기기에서 고친 책은 유지되고 나머지는 책 파일에서 다시 담긴다', async () => {
    reset();
    await Zh.loadBundle();
    const edited = Zh.state.books[2];
    edited.bundleCopy = false;
    edited.title = '달빛 우체국 (고침)';
    edited.text = '고친 본문입니다.';
    Zh.saveBooks();
    const saved = JSON.parse(storage.getItem(LS_BOOKS));
    assert.strictEqual(saved.length, 1, '저장된 책 ' + saved.length + '권');
    assert.strictEqual(saved[0].id, edited.id);

    // 앱을 다시 연 것처럼
    Zh.state.books = [];
    Zh.state.bundlePromise = null;
    Zh.loadBooks();
    await Zh.loadBundle();
    assert.strictEqual(Zh.state.books.length, BUNDLE.books.length);
    const again = Zh.findBook(edited.id);
    assert.strictEqual(again.title, '달빛 우체국 (고침)');
    assert.strictEqual(again.text, '고친 본문입니다.');
    assert.strictEqual(again.bundleCopy, false);
  });

  await checkAsync('이 기기에서 새로 만든 책이 앞에 오고 책 파일 책이 뒤에 붙는다', async () => {
    reset([{ id: 'bk-local', title: '내 새 책', lang: 'ko', text: '내가 쓴 책입니다.', textLoaded: true }]);
    Zh.saveBooks();
    await Zh.loadBundle();
    assert.strictEqual(Zh.state.books.length, BUNDLE.books.length + 1);
    assert.strictEqual(Zh.state.books[0].id, 'bk-local');
  });

  await checkAsync('같은 제목·언어의 책이 이 기기에 이미 있으면 두 번 보이지 않는다', async () => {
    const bear = BUNDLE.books.find((b) => b.title === '小熊找月亮');
    reset([{ id: 'bk-bear', title: '小熊找月亮', lang: 'zh', text: bear.text, textLoaded: true }]);
    Zh.saveBooks();
    await Zh.loadBundle();
    const same = Zh.state.books.filter((b) => b.title === '小熊找月亮');
    assert.strictEqual(same.length, 1, '같은 책이 ' + same.length + '번 보입니다');
    assert.strictEqual(same[0].id, 'bk-bear');
    assert.strictEqual(Zh.state.books.length, BUNDLE.books.length);
  });

  await checkAsync('이 기기에서 지운 책은 다시 열어도 나타나지 않는다', async () => {
    reset();
    await Zh.loadBundle();
    const gone = Zh.state.books[1];
    Zh.deleteBook(gone.id);
    assert.strictEqual(Zh.state.books.length, BUNDLE.books.length - 1);
    assert.ok(JSON.parse(storage.getItem(LS_HIDDEN)).indexOf(gone.id) >= 0, '지운 책 기록이 없습니다');

    Zh.state.books = [];
    Zh.state.bundlePromise = null;
    Zh.loadBooks();
    await Zh.loadBundle();
    assert.strictEqual(Zh.state.books.length, BUNDLE.books.length - 1, '지운 책이 다시 나타났습니다');
    assert.strictEqual(Zh.state.bundleCount, BUNDLE.books.length - 1);
  });

  await checkAsync('책 파일이 없거나 깨져도 이 기기 책으로 그대로 돈다', async () => {
    reset([{ id: 'bk-only', title: '이 기기 책', lang: 'ko', text: '본문', textLoaded: true }]);
    const good = globalThis.fetch;
    globalThis.fetch = () => Promise.reject(new Error('offline'));
    Zh.loadBundle().catch(() => {});   // 이미 받은 promise 가 있으면 다시 부르지 않는다
    Zh.state.bundlePromise = null;
    const ok = await Zh.loadBundle();
    globalThis.fetch = good;
    assert.strictEqual(ok, false);
    assert.strictEqual(Zh.state.bundleLoaded, true);
    assert.strictEqual(Zh.state.books.length, 1);
    assert.strictEqual(Zh.state.books[0].id, 'bk-only');
  });

  console.log('\n' + passed + '/' + (passed + failed) + ' 통과');
  if (failed) process.exitCode = 1;
})();
