/**
 * netlify/functions/zh-books.js 단위 테스트 (외부 의존성 없음)
 * 실행: node tests/zh-books.test.js
 *
 * 노션 API는 가짜 fetch로 대신합니다. 실제 노션에는 아무것도 쓰지 않습니다.
 */
'use strict';

const assert = require('node:assert');
const path = require('node:path');

const MODULE_PATH = path.join(__dirname, '..', 'netlify', 'functions', 'zh-books.js');
const zh = require(MODULE_PATH);
const { _internal } = zh;

const PARENT = '426b91ef-12f0-80f5-8b3c-f2fe3aa31ce8';
const BOOK_A = '11111111-2222-4333-8444-555555555555';
const BOOK_B = '99999999-8888-4777-8666-555555555555';
const OTHER = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';

process.env.NOTION_TOKEN = 'test-token';
delete process.env.NOTION_ZH_DB_ID;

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

/* ----------------------------------------------------- 가짜 노션 응답 만들기 */

function rich(text) {
  return { type: 'text', plain_text: text, text: { content: text } };
}

function childPage(id, title, created) {
  return {
    object: 'block',
    id,
    type: 'child_page',
    created_time: created || '2026-11-28T10:00:00.000Z',
    last_edited_time: created || '2026-11-28T10:00:00.000Z',
    archived: false,
    in_trash: false,
    child_page: { title },
  };
}

function paragraphBlock(id, text) {
  const segs = [];
  for (let i = 0; i < String(text).length; i += 1900) segs.push(rich(String(text).slice(i, i + 1900)));
  return { object: 'block', id, type: 'paragraph', archived: false, in_trash: false, paragraph: { rich_text: segs } };
}

function pageObject(id, title, parentId, extra) {
  return Object.assign(
    {
      object: 'page',
      id,
      created_time: '2026-11-28T10:00:00.000Z',
      last_edited_time: '2026-11-28T11:00:00.000Z',
      archived: false,
      in_trash: false,
      parent: { type: 'page_id', page_id: parentId },
      properties: { title: { type: 'title', title: [rich(title)] } },
      url: 'https://app.notion.com/p/' + id,
    },
    extra || {}
  );
}

function listBody(results) {
  return { object: 'list', results, has_more: false, next_cursor: null };
}

let calls = [];

/**
 * routes: [{ match, method, status, body }] — url 에 match 가 들어 있으면 그 응답을 돌려줍니다.
 * body 가 함수면 (init) => 응답으로 씁니다.
 */
function installFetch(routes) {
  calls = [];
  global.fetch = async (url, init) => {
    const method = ((init && init.method) || 'GET').toUpperCase();
    let payload = null;
    if (init && init.body) {
      try {
        payload = JSON.parse(init.body);
      } catch (e) {
        payload = null;
      }
    }
    calls.push({ url, method, body: payload });
    const route = routes.find((r) => url.indexOf(r.match) >= 0 && (!r.method || r.method === method));
    if (!route) {
      return { status: 404, ok: false, text: async () => JSON.stringify({ code: 'object_not_found', message: 'no route ' + url }) };
    }
    const body = typeof route.body === 'function' ? route.body(payload, { url, method }) : route.body;
    return { status: route.status || 200, ok: (route.status || 200) < 300, text: async () => JSON.stringify(body) };
  };
  return calls;
}

function restoreFetch() {
  delete global.fetch;
}

/* ------------------------------------------------------------------ 검사 */

console.log('\n[본문 나누기·되붙이기]');

check('긴 본문을 1,900자 이하 조각으로 나눈다', () => {
  const text = '月'.repeat(4100);
  const segs = _internal.splitSegments(text);
  assert.strictEqual(segs.length, 3);
  assert.ok(segs.every((s) => s.length <= _internal.SEGMENT_CHARS));
});

check('나눈 조각을 이어 붙이면 원문 그대로다', () => {
  const text = '小熊在森林里走。它看到月亮，月亮对它说：你好呀。\n第二段。'.repeat(200);
  const segs = _internal.splitSegments(text);
  assert.ok(segs.length > 1);
  assert.strictEqual(segs.join(''), text);
});

check('본문 한 권은 문단 블록 하나에 담긴다', () => {
  const text = '第一段。\n第二段。\n\n第四段。';
  const blocks = _internal.paragraphBlocks(text);
  assert.strictEqual(blocks.length, 1);
  assert.strictEqual(blocks[0].type, 'paragraph');
  assert.strictEqual(blocks[0].paragraph.rich_text.map((t) => t.text.content).join(''), text);
  assert.ok(blocks[0].paragraph.rich_text.every((t) => t.text.content.length <= _internal.SEGMENT_CHARS));
});

check('19만 자를 넘으면 문단 블록을 여러 개로 나눈다', () => {
  const text = '月'.repeat(1900 * 100 + 10);
  const blocks = _internal.paragraphBlocks(text);
  assert.strictEqual(blocks.length, 2);
  assert.strictEqual(blocks[0].paragraph.rich_text.length, 100);
});

console.log('\n[노션 응답 읽기]');

check('문단 블록의 글 조각을 그대로 이어 붙인다', () => {
  const block = { type: 'paragraph', paragraph: { rich_text: [rich('第一段。'), rich('第二段。')] } };
  assert.strictEqual(_internal.blockText(block), '第一段。第二段。');
});

check('제목·문단 외 블록은 본문에서 뺀다', () => {
  assert.strictEqual(_internal.isTextBlock({ type: 'divider' }), false);
  assert.strictEqual(_internal.isTextBlock({ type: 'table' }), false);
  assert.strictEqual(_internal.isTextBlock({ type: 'heading_2', heading_2: { rich_text: [rich('머리글')] } }), true);
});

console.log('\n[목록·읽기]');

(async () => {
  await checkAsync('책 목록: 하위 페이지만, 최근 책이 앞', async () => {
    _internal.resetCache();
    installFetch([
      {
        match: `/blocks/${PARENT}/children`,
        body: listBody([
          childPage(BOOK_A, '小熊找月亮', '2026-11-28T09:00:00.000Z'),
          { object: 'block', id: 't1', type: 'table', archived: false, in_trash: false, table: { table_width: 3 } },
          childPage(BOOK_B, '好饿的毛毛虫', '2026-11-28T11:00:00.000Z'),
          { object: 'block', id: 'x1', type: 'child_page', archived: true, child_page: { title: '지운 책' } },
        ]),
      },
    ]);
    const payload = await zh.handler({ httpMethod: 'GET', headers: {}, queryStringParameters: {} });
    const json = JSON.parse(payload.body);
    assert.strictEqual(payload.statusCode, 200);
    assert.strictEqual(json.ok, true);
    assert.strictEqual(json.source, 'notion');
    assert.strictEqual(json.count, 2);
    assert.deepStrictEqual(
      json.books.map((b) => b.title),
      ['好饿的毛毛虫', '小熊找月亮']
    );
    assert.strictEqual(json.books[0].id, BOOK_B);
    assert.ok(json.books[0].createdAt);
  });

  await checkAsync('목록은 30초 캐시, refresh=1 이면 새로 읽는다', async () => {
    const before = calls.length;
    const again = JSON.parse((await zh.handler({ httpMethod: 'GET', headers: {}, queryStringParameters: {} })).body);
    assert.strictEqual(again.cached, true);
    assert.strictEqual(calls.length, before, '캐시 중에는 노션을 다시 부르지 않는다');
    const fresh = JSON.parse((await zh.handler({ httpMethod: 'GET', headers: {}, queryStringParameters: { refresh: '1' } })).body);
    assert.strictEqual(fresh.cached, false);
    assert.ok(calls.length > before);
  });

  await checkAsync('책 한 권은 제목과 본문을 함께 준다', async () => {
    installFetch([
      { match: `/pages/${BOOK_A}`, body: pageObject(BOOK_A, '小熊找月亮', PARENT) },
      { match: `/blocks/${BOOK_A}/children`, body: listBody([paragraphBlock('p1', '小熊在森林里走。\n它看到月亮。')]) },
    ]);
    const res = await zh.handler({ httpMethod: 'GET', headers: {}, queryStringParameters: { id: BOOK_A } });
    const json = JSON.parse(res.body);
    assert.strictEqual(json.ok, true);
    assert.strictEqual(json.book.title, '小熊找月亮');
    assert.strictEqual(json.book.text, '小熊在森林里走。\n它看到月亮。');
    assert.strictEqual(json.book.url.indexOf('https://app.notion.com/p/'), 0);
  });

  console.log('\n[등록·고치기·지우기]');

  await checkAsync('등록: 중국어 책 DB 아래에 하위 페이지로 만든다', async () => {
    _internal.resetCache();
    installFetch([
      {
        match: '/pages',
        method: 'POST',
        status: 200,
        body: pageObject(BOOK_A, '小熊找月亮', PARENT),
      },
      { match: `/blocks/${BOOK_A}/children`, body: listBody([paragraphBlock('p1', '小熊在森林里走。')]) },
      { match: `/pages/${BOOK_A}`, body: pageObject(BOOK_A, '小熊找月亮', PARENT) },
    ]);
    const res = await zh.handler({
      httpMethod: 'POST',
      headers: {},
      body: JSON.stringify({ title: '小熊找月亮', text: '小熊在森林里走。' }),
    });
    const json = JSON.parse(res.body);
    assert.strictEqual(res.statusCode, 201);
    assert.strictEqual(json.saved, true);
    assert.strictEqual(json.book.id, BOOK_A);
    assert.strictEqual(json.book.text, '小熊在森林里走。');
    const post = calls.find((c) => c.method === 'POST');
    assert.strictEqual(post.body.parent.page_id, PARENT, '부모는 중국어 책 DB 페이지');
    assert.strictEqual(post.body.properties.title.title[0].text.content, '小熊找月亮');
    assert.strictEqual(post.body.children[0].type, 'paragraph');
    assert.strictEqual(post.body.children[0].paragraph.rich_text[0].text.content, '小熊在森林里走。');
  });

  await checkAsync('등록: 본문이 비면 400', async () => {
    const res = await zh.handler({ httpMethod: 'POST', headers: {}, body: JSON.stringify({ title: '빈 책', text: '   ' }) });
    assert.strictEqual(res.statusCode, 400);
    assert.strictEqual(JSON.parse(res.body).code, 'missing_text');
  });

  await checkAsync('등록: 제목이 비면 첫 글자로 대신하지 않고 기본 이름을 쓴다', async () => {
    installFetch([
      { match: '/pages', method: 'POST', body: pageObject(BOOK_A, '내 책', PARENT) },
      { match: `/blocks/${BOOK_A}/children`, body: listBody([paragraphBlock('p1', '小熊。')]) },
      { match: `/pages/${BOOK_A}`, body: pageObject(BOOK_A, '내 책', PARENT) },
    ]);
    const res = await zh.handler({ httpMethod: 'POST', headers: {}, body: JSON.stringify({ title: '', text: '小熊。' }) });
    assert.strictEqual(res.statusCode, 201);
    const post = calls.find((c) => c.method === 'POST');
    assert.strictEqual(post.body.properties.title.title[0].text.content, '내 책');
  });

  await checkAsync('고치기: 제목은 페이지를, 본문은 문단 블록을 그 자리에서 고친다', async () => {
    installFetch([
      { match: `/pages/${BOOK_A}`, method: 'GET', body: pageObject(BOOK_A, '小熊找月亮', PARENT) },
      { match: `/pages/${BOOK_A}`, method: 'PATCH', body: pageObject(BOOK_A, '小熊找月亮 2', PARENT) },
      { match: `/blocks/${BOOK_A}/children`, body: listBody([paragraphBlock('p1', '옛 본문')]) },
      { match: '/blocks/p1', method: 'PATCH', body: { object: 'block', id: 'p1', type: 'paragraph', paragraph: { rich_text: [] } } },
    ]);
    const res = await zh.handler({
      httpMethod: 'PATCH',
      headers: {},
      body: JSON.stringify({ id: BOOK_A, title: '小熊找月亮 2', text: '새 본문' }),
    });
    const json = JSON.parse(res.body);
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(json.saved, true);
    const titlePatch = calls.find((c) => c.method === 'PATCH' && c.url.indexOf(`/pages/${BOOK_A}`) >= 0);
    assert.strictEqual(titlePatch.body.properties.title.title[0].text.content, '小熊找月亮 2');
    const blockPatch = calls.find((c) => c.method === 'PATCH' && c.url.indexOf('/blocks/p1') >= 0);
    assert.strictEqual(blockPatch.body.paragraph.rich_text[0].text.content, '새 본문');
  });

  await checkAsync('고치기: 다른 곳의 페이지는 건드리지 않는다', async () => {
    installFetch([{ match: `/pages/${OTHER}`, body: pageObject(OTHER, '남의 책', '422b91ef-12f0-816f-a00f-febc924bff30') }]);
    const res = await zh.handler({ httpMethod: 'PATCH', headers: {}, body: JSON.stringify({ id: OTHER, text: '건드리면 안 됨' }) });
    assert.strictEqual(res.statusCode, 400);
    assert.strictEqual(JSON.parse(res.body).code, 'not_own_book');
    assert.strictEqual(calls.filter((c) => c.method === 'PATCH').length, 0);
  });

  await checkAsync('지우기: 보관(archived)으로 지운다', async () => {
    _internal.resetCache();
    installFetch([
      { match: `/pages/${BOOK_B}`, method: 'GET', body: pageObject(BOOK_B, '好饿的毛毛虫', PARENT) },
      { match: `/pages/${BOOK_B}`, method: 'PATCH', body: pageObject(BOOK_B, '好饿的毛毛虫', PARENT, { archived: true }) },
    ]);
    const res = await zh.handler({ httpMethod: 'DELETE', headers: {}, queryStringParameters: { id: BOOK_B } });
    const json = JSON.parse(res.body);
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(json.deleted, true);
    const patch = calls.find((c) => c.method === 'PATCH');
    assert.strictEqual(patch.body.archived, true);
    assert.strictEqual(patch.body.in_trash, undefined);
  });

  await checkAsync('지우기: 다른 곳의 페이지는 지우지 않는다', async () => {
    installFetch([{ match: `/pages/${OTHER}`, body: pageObject(OTHER, '남의 책', '422b91ef-12f0-816f-a00f-febc924bff30') }]);
    const res = await zh.handler({ httpMethod: 'DELETE', headers: {}, queryStringParameters: { id: OTHER } });
    assert.strictEqual(res.statusCode, 400);
    assert.strictEqual(calls.filter((c) => c.method === 'PATCH').length, 0);
  });

  console.log('\n[연결·오류]');

  await checkAsync('토큰이 없으면 앱이 쓸 수 있는 빈 목록을 준다', async () => {
    const saved = process.env.NOTION_TOKEN;
    delete process.env.NOTION_TOKEN;
    const res = await zh.handler({ httpMethod: 'GET', headers: {}, queryStringParameters: {} });
    const json = JSON.parse(res.body);
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(json.source, 'local');
    assert.deepStrictEqual(json.books, []);
    assert.ok(json.warning);
    process.env.NOTION_TOKEN = saved;
  });

  await checkAsync('노션 401 은 401 notion_auth 로 알린다', async () => {
    installFetch([{ match: `/blocks/${PARENT}/children`, status: 401, body: { code: 'unauthorized', message: 'API token is invalid.' } }]);
    _internal.resetCache();
    const res = await zh.handler({ httpMethod: 'GET', headers: {}, queryStringParameters: {} });
    assert.strictEqual(res.statusCode, 401);
    assert.strictEqual(JSON.parse(res.body).code, 'notion_auth');
  });

  await checkAsync('ping 은 연결 상태를 알려 준다', async () => {
    const res = await zh.handler({ httpMethod: 'GET', headers: {}, queryStringParameters: { ping: '1' } });
    const json = JSON.parse(res.body);
    assert.strictEqual(json.pong, true);
    assert.strictEqual(json.parentId, PARENT);
  });

  await checkAsync('OPTIONS 는 204 로 받는다', async () => {
    const res = await zh.handler({ httpMethod: 'OPTIONS', headers: { origin: 'https://candy-playground.netlify.app', host: 'candy-playground.netlify.app' } });
    assert.strictEqual(res.statusCode, 204);
  });

  await checkAsync('없는 메서드는 405', async () => {
    const res = await zh.handler({ httpMethod: 'PUTXYZ', headers: {} });
    assert.strictEqual(res.statusCode, 405);
  });

  restoreFetch();
  console.log('\n' + passed + ' passed, ' + failed + ' failed\n');
})();
