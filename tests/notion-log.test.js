/**
 * netlify/functions/notion-log.js 단위 테스트 (외부 의존성 없음)
 * 실행: node tests/notion-log.test.js
 *
 * 노션 API는 가짜 fetch로 대신합니다. 실제 노션 DB에는 아무것도 쓰지 않습니다.
 */
'use strict';

const assert = require('node:assert');
const path = require('node:path');

const MODULE_PATH = path.join(__dirname, '..', 'netlify', 'functions', 'notion-log.js');

/* ------------------------------------------------------------- 가짜 노션 */
const SCHEMA = {
  '이름': { type: 'title', title: {} },
  '언어': { type: 'select', select: { options: [] } },
  '유형': { type: 'select', select: { options: [] } },
  '날짜': { type: 'date', date: {} },
  '난이도': { type: 'rich_text', rich_text: {} },
  '활동': { type: 'select', select: { options: [{ name: '스스로 읽기' }] } },
  '독후감': { type: 'rich_text', rich_text: {} },
  'ISBN': { type: 'rich_text', rich_text: {} },
};

const SAMPLE_PAGE = {
  id: 'page-aaa',
  created_time: '2026-11-25T01:00:00.000Z',
  url: 'https://notion.so/page-aaa',
  archived: false,
  properties: {
    '이름': { type: 'title', title: [{ plain_text: 'Elephant & Piggie' }] },
    '언어': { type: 'select', select: { name: '영어' } },
    '유형': { type: 'select', select: { name: '책' } },
    '날짜': { type: 'date', date: { start: '2026-11-24' } },
    '난이도': { type: 'rich_text', rich_text: [{ plain_text: 'AR 0.9 · 170L · ORT 2' }] },
    '활동': { type: 'select', select: { name: '집중듣기' } },
    '독후감': { type: 'rich_text', rich_text: [{ plain_text: '책이 말을 걸어서 웃겼어요' }] },
    'ISBN': { type: 'rich_text', rich_text: [{ plain_text: '9781423101467' }] },
  },
};

function jsonResponse(status, payload) {  return {
    status,
    ok: status >= 200 && status < 300,
    text: async () => JSON.stringify(payload),
  };
}

/**
 * routes: [{ method, match(url, version), status, body }]
/** 요청으로 보낸 속성을 노션이 돌려주는 모양(type 포함)으로 되돌려 줍니다. */
function echoPage(props) {
  const out = {};
  Object.keys(props || {}).forEach((key) => {
    const v = props[key];
    if (v.title) out[key] = { type: 'title', title: v.title.map((t) => ({ plain_text: t.text.content })) };
    else if (v.rich_text) out[key] = { type: 'rich_text', rich_text: v.rich_text.map((t) => ({ plain_text: t.text.content })) };
    else if (v.select !== undefined) out[key] = { type: 'select', select: v.select };
    else if (v.date !== undefined) out[key] = { type: 'date', date: v.date };
  });
  return Object.assign({}, SAMPLE_PAGE, { properties: out });
}

function installFetch(options) {
  const opts = options || {};
  const calls = [];
  global.fetch = async (url, init) => {
    const method = (init && init.method) || 'GET';
    const headers = (init && init.headers) || {};
    const version = headers['Notion-Version'];
    const body = init && init.body ? JSON.parse(init.body) : null;
    calls.push({ url, method, version, body });

    const custom = (opts.routes || []).find(
      (r) => r.method === method && url.indexOf(r.url) >= 0 && (!r.version || r.version === version)
    );
    if (custom) return jsonResponse(custom.status, custom.body);

    if (method === 'GET' && url.endsWith('/databases/' + (opts.dbId || 'db'))) {
      if (opts.legacyStatus && opts.legacyStatus !== 200) {
        return jsonResponse(opts.legacyStatus, { object: 'error', code: 'validation_error', message: 'legacy blocked' });
      }
      return jsonResponse(200, { object: 'database', id: 'db', title: [{ plain_text: '은서 기록' }], properties: opts.schema || SCHEMA });
    }
    if (method === 'POST' && url.indexOf('/query') >= 0) {
      return jsonResponse(200, { object: 'list', results: opts.pages || [SAMPLE_PAGE] });
    }
    if (method === 'PATCH') {
      if (opts.patchStatus && opts.patchStatus !== 200) {
        return jsonResponse(opts.patchStatus, { object: 'error', code: 'validation_error', message: 'cannot update schema' });
      }
      return jsonResponse(200, { object: 'database', properties: {} });
    }
    if (method === 'POST' && url.endsWith('/pages')) {
      if (opts.createStatus && opts.createStatus !== 200) {
        return jsonResponse(opts.createStatus, { object: 'error', code: 'validation_error', message: 'bad properties' });
      }
      return jsonResponse(200, echoPage(body.properties));
    }
    return jsonResponse(404, { object: 'error', code: 'object_not_found', message: 'not found: ' + url });
  };
  return calls;
}

function loadFunction(env) {
  delete require.cache[require.resolve(MODULE_PATH)];
  process.env.NOTION_DATABASE_ID = 'db';
  if (env && env.token === false) delete process.env.NOTION_TOKEN;
  else process.env.NOTION_TOKEN = (env && env.token) || 'secret_test_token';
  return require(MODULE_PATH);
}

function textOf(res) {
  return JSON.parse(res.body);
}

const tests = [];
function test(name, fn) {
  tests.push({ name, fn });
}

/* ---------------------------------------------------------------- 데모 모드 */
test('토큰이 없으면 GET은 데모 모드로 응답하고 노션을 부르지 않는다', async () => {
  const calls = installFetch({});
  const fn = loadFunction({ token: false });
  const res = await fn.handler({ httpMethod: 'GET', headers: { host: 'app.test' } });
  const body = textOf(res);
  assert.strictEqual(res.statusCode, 200);
  assert.strictEqual(body.ok, true);
  assert.strictEqual(body.demo, true);
  assert.deepStrictEqual(body.records, []);
  assert.strictEqual(calls.length, 0, '데모 모드에서는 노션 호출이 없어야 합니다');
  assert.match(body.message, /NOTION_TOKEN/);
});

test('토큰이 없으면 POST는 saved:false 로 응답해 앱이 로컬 저장으로 넘어가게 한다', async () => {
  installFetch({});
  const fn = loadFunction({ token: false });
  const res = await fn.handler({
    httpMethod: 'POST',
    headers: { host: 'app.test' },
    body: JSON.stringify({ title: 'Peppa Pig', language: '영어', type: '영상', activity: '영상' }),
  });
  const body = textOf(res);
  assert.strictEqual(res.statusCode, 200);
  assert.strictEqual(body.demo, true);
  assert.strictEqual(body.saved, false);
  assert.strictEqual(body.draft.title, 'Peppa Pig');
});

test('ping 은 토큰 설정 여부를 알려 준다', async () => {
  installFetch({});
  const fn = loadFunction({});
  const res = await fn.handler({ httpMethod: 'GET', queryStringParameters: { ping: '1' }, headers: {} });
  const body = textOf(res);
  assert.strictEqual(body.pong, true);
  assert.strictEqual(body.hasToken, true);
  assert.strictEqual(body.databaseId, 'db');
});

/* -------------------------------------------------------------------- GET */
test('GET 은 최근 기록을 앱이 쓰는 형태로 돌려준다', async () => {
  const calls = installFetch({});
  const fn = loadFunction({});
  const res = await fn.handler({ httpMethod: 'GET', headers: {} });
  const body = textOf(res);

  assert.strictEqual(res.statusCode, 200);
  assert.strictEqual(body.ok, true);
  assert.strictEqual(body.demo, false);
  assert.strictEqual(body.mode, 'database');
  assert.strictEqual(body.count, 1);
  const rec = body.records[0];
  assert.strictEqual(rec.title, 'Elephant & Piggie');
  assert.strictEqual(rec.language, '영어');
  assert.strictEqual(rec.type, '책');
  assert.strictEqual(rec.date, '2026-11-24');
  assert.strictEqual(rec.level, 'AR 0.9 · 170L · ORT 2');
  assert.strictEqual(rec.activity, '집중듣기');
  assert.strictEqual(rec.review, '책이 말을 걸어서 웃겼어요');
  assert.strictEqual(rec.isbn, '9781423101467');
  assert.deepStrictEqual(body.missingColumns, []);

  const query = calls.find((c) => c.method === 'POST' && c.url.indexOf('/query') >= 0);
  assert.deepStrictEqual(query.body.sorts, [{ property: '날짜', direction: 'descending' }]);
  assert.strictEqual(query.version, '2022-06-28');
});

test('GET 은 limit 을 1~100 사이로 자른다', async () => {
  const calls = installFetch({});
  const fn = loadFunction({});
  await fn.handler({ httpMethod: 'GET', queryStringParameters: { limit: '999' }, headers: {} });
  const query = calls.find((c) => c.method === 'POST' && c.url.indexOf('/query') >= 0);
  assert.strictEqual(query.body.page_size, 100);
});

/* ------------------------------------------------------------------- POST */
test('POST 는 8개 속성을 노션 형식으로 만들어 새 행을 만든다', async () => {
  const calls = installFetch({});
  const fn = loadFunction({});
  const res = await fn.handler({
    httpMethod: 'POST',
    headers: { host: 'app.test' },
    body: JSON.stringify({
      title: 'Fly Guy',
      language: '영어',
      type: '책',
      date: '2026-11-25',
      level: 'AR 1.3 · 270L · ORT 2',
      activity: '스스로 읽기',
      review: '파리가 재밌었어요',
      isbn: '9780439552492',
    }),
  });
  const body = textOf(res);
  assert.strictEqual(res.statusCode, 200);
  assert.strictEqual(body.saved, true);
  assert.strictEqual(body.record.title, 'Fly Guy');
  assert.deepStrictEqual(body.warnings, []);

  const create = calls.find((c) => c.method === 'POST' && c.url.endsWith('/pages'));
  assert.deepStrictEqual(create.body.parent, { database_id: 'db' });
  const p = create.body.properties;
  assert.deepStrictEqual(p['이름'], { title: [{ type: 'text', text: { content: 'Fly Guy' } }] });
  assert.deepStrictEqual(p['언어'], { select: { name: '영어' } });
  assert.deepStrictEqual(p['유형'], { select: { name: '책' } });
  assert.deepStrictEqual(p['날짜'], { date: { start: '2026-11-25' } });
  assert.deepStrictEqual(p['난이도'], { rich_text: [{ type: 'text', text: { content: 'AR 1.3 · 270L · ORT 2' } }] });
  assert.deepStrictEqual(p['활동'], { select: { name: '스스로 읽기' } });
  assert.deepStrictEqual(p['독후감'], { rich_text: [{ type: 'text', text: { content: '파리가 재밌었어요' } }] });
  assert.deepStrictEqual(p['ISBN'], { rich_text: [{ type: 'text', text: { content: '9780439552492' } }] });
});

test('비어 있는 select 옵션은 저장 전에 노션 스키마에 추가한다', async () => {
  const calls = installFetch({});
  const fn = loadFunction({});
  await fn.handler({
    httpMethod: 'POST',
    headers: {},
    body: JSON.stringify({ title: 'Peppa Pig', language: '영어', type: '영상', activity: '영상' }),
  });
  const patch = calls.find((c) => c.method === 'PATCH');
  assert.ok(patch, '옵션 추가를 위한 PATCH 가 있어야 합니다');
  assert.deepStrictEqual(patch.body.properties['언어'], { select: { options: [{ name: '영어' }] } });
  assert.deepStrictEqual(patch.body.properties['유형'], { select: { options: [{ name: '영상' }] } });
  assert.deepStrictEqual(patch.body.properties['활동'], {
    select: { options: [{ name: '스스로 읽기' }, { name: '영상' }] },
  });
  // 이미 있는 옵션은 건드리지 않습니다
  assert.ok(calls.findIndex((c) => c.method === 'PATCH') < calls.findIndex((c) => c.url.endsWith('/pages')));
});

test('옵션 추가 권한이 없어도 기록 자체는 저장한다', async () => {
  installFetch({ patchStatus: 403 });
  const fn = loadFunction({});
  const res = await fn.handler({
    httpMethod: 'POST',
    headers: {},
    body: JSON.stringify({ title: 'Bluey', language: '영어', type: '영상', activity: '영상' }),
  });
  const body = textOf(res);
  assert.strictEqual(body.saved, true);
  assert.ok(body.warnings.some((w) => w.indexOf('옵션') >= 0));
});

test('컬럼이 빠져 있으면 그 값만 건너뛰고 경고를 남긴다', async () => {
  const partial = Object.assign({}, SCHEMA);
  delete partial['난이도'];
  delete partial['ISBN'];
  const calls = installFetch({ schema: partial });
  const fn = loadFunction({});
  const res = await fn.handler({
    httpMethod: 'POST',
    headers: {},
    body: JSON.stringify({ title: 'Magic Tree House', language: '영어', type: '책', level: 'AR 2.6', isbn: '9780679824114' }),
  });
  const body = textOf(res);
  assert.strictEqual(body.saved, true);
  assert.strictEqual(body.warnings.length >= 2, true);
  assert.deepStrictEqual(body.missingColumns.sort(), ['ISBN', '난이도'].sort());
  const create = calls.find((c) => c.method === 'POST' && c.url.endsWith('/pages'));
  assert.strictEqual(create.body.properties['난이도'], undefined);
  assert.strictEqual(create.body.properties['이름'].title[0].text.content, 'Magic Tree House');
});

test('제목이 없으면 400 으로 알려 준다', async () => {
  installFetch({});
  const fn = loadFunction({});
  const res = await fn.handler({
    httpMethod: 'POST',
    headers: {},
    body: JSON.stringify({ language: '영어', type: '책' }),
  });
  const body = textOf(res);
  assert.strictEqual(res.statusCode, 400);
  assert.strictEqual(body.code, 'missing_title');
  assert.match(body.message, /제목/);
});

test('제목 컬럼이 DB에 없으면 명확히 알려 준다', async () => {
  const noTitle = { '언어': { type: 'select', select: { options: [] } } };
  installFetch({ schema: noTitle, legacyStatus: 200 });
  const fn = loadFunction({});
  const res = await fn.handler({
    httpMethod: 'POST',
    headers: {},
    body: JSON.stringify({ title: '무제' }),
  });
  assert.strictEqual(res.statusCode, 400);
  assert.strictEqual(textOf(res).code, 'notion_missing_title');
});

test('날짜가 비어 있으면 오늘 날짜(Asia/Shanghai)로 채운다', async () => {
  const calls = installFetch({});
  const fn = loadFunction({});
  await fn.handler({ httpMethod: 'POST', headers: {}, body: JSON.stringify({ title: '구름빵', language: '한글', type: '책' }) });
  const create = calls.find((c) => c.method === 'POST' && c.url.endsWith('/pages'));
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date());
  assert.deepStrictEqual(create.body.properties['날짜'], { date: { start: today } });
});

/* ------------------------------------------------------------------ 오류 */
test('토큰이 틀리면 401 과 한국어 안내를 돌려준다', async () => {
  installFetch({ legacyStatus: 401 });
  const fn = loadFunction({ token: 'bad' });
  const res = await fn.handler({ httpMethod: 'GET', headers: {} });
  const body = textOf(res);
  assert.strictEqual(res.statusCode, 401);
  assert.strictEqual(body.code, 'notion_auth');
  assert.match(body.message, /NOTION_TOKEN/);
});

test('OPTIONS 는 204 로 응답한다', async () => {
  installFetch({});
  const fn = loadFunction({});
  const res = await fn.handler({ httpMethod: 'OPTIONS', headers: { origin: 'https://app.test', host: 'app.test' } });
  assert.strictEqual(res.statusCode, 204);
  assert.strictEqual(res.headers['Access-Control-Allow-Origin'], 'https://app.test');
});

test('다른 사이트(origin)에서 부르면 CORS 헤더를 주지 않는다', async () => {
  installFetch({});
  const fn = loadFunction({});
  const res = await fn.handler({ httpMethod: 'GET', headers: { origin: 'https://evil.test', host: 'app.test' } });
  assert.strictEqual(res.headers['Access-Control-Allow-Origin'], undefined);
});

test('DELETE 같은 지원하지 않는 메서드는 405', async () => {
  installFetch({});
  const fn = loadFunction({});
  const res = await fn.handler({ httpMethod: 'DELETE', headers: {} });
  assert.strictEqual(res.statusCode, 405);
});

/* ------------------------------------------------- 2025-09-03 데이터 소스 */
test('레거시 DB API가 막히면 data source 방식으로 자동 전환한다', async () => {
  const DS_ID = 'ds-1234';
  const calls = installFetch({
    legacyStatus: 400,
    routes: [
      { method: 'GET', url: '/databases/db', version: '2025-09-03', status: 200, body: { object: 'database', id: 'db', data_sources: [{ id: DS_ID, name: '기록', properties: SCHEMA }] } },
      { method: 'GET', url: '/data_sources/' + DS_ID, version: '2025-09-03', status: 200, body: { object: 'data_source', id: DS_ID, title: [{ plain_text: '기록' }], properties: SCHEMA } },
      { method: 'POST', url: '/data_sources/' + DS_ID + '/query', version: '2025-09-03', status: 200, body: { object: 'list', results: [SAMPLE_PAGE] } },
      { method: 'POST', url: '/pages', version: '2025-09-03', status: 200, body: Object.assign({}, SAMPLE_PAGE, { properties: {} }) },
    ],
  });
  const fn = loadFunction({});

  const getRes = await fn.handler({ httpMethod: 'GET', headers: {} });
  const getBody = textOf(getRes);
  assert.strictEqual(getBody.mode, 'data_source');
  assert.strictEqual(getBody.records.length, 1);

  const query = calls.find((c) => c.url.indexOf('/data_sources/' + DS_ID + '/query') >= 0);
  assert.ok(query, 'data source 쿼리를 써야 합니다');

  await fn.handler({
    httpMethod: 'POST',
    headers: {},
    body: JSON.stringify({ title: 'Holes', language: '영어', type: '책' }),
  });
  const create = calls.filter((c) => c.method === 'POST' && c.url.endsWith('/pages')).pop();
  assert.deepStrictEqual(create.body.parent, { type: 'data_source_id', data_source_id: DS_ID });
  assert.strictEqual(create.version, '2025-09-03');
});

/* ------------------------------------------------------------- 내부 함수 */
test('readProperty/findColumn/normalizeDate 동작', async () => {
  installFetch({});
  const fn = loadFunction({});
  const internals = fn._internal;
  assert.strictEqual(internals.findColumn({ '난이도': {}, Level: {} }, ['난이도']), '난이도');
  assert.strictEqual(internals.findColumn({ Level: {}, '언어': {} }, ['level']), 'Level');
  assert.strictEqual(internals.normalizeDate('2026-02-31'), internals.todayInTz());
  assert.strictEqual(internals.normalizeDate('2026-12-01'), '2026-12-01');
  assert.strictEqual(internals.normalizeDate(''), internals.todayInTz());
});

/* ---------------------------------------------------------------- runner */
(async function run() {
  let failed = 0;
  for (const t of tests) {
    try {
      await t.fn();
      console.log('  ✓ ' + t.name);
    } catch (err) {
      failed += 1;
      console.error('  ✗ ' + t.name);
      console.error('    ' + (err && err.message));
      if (err && err.stack) console.error('    ' + err.stack.split('\n').slice(1, 4).join('\n    '));
    }
  }
  console.log('\n' + (tests.length - failed) + '/' + tests.length + ' 통과');
  if (failed) process.exitCode = 1;
})();
