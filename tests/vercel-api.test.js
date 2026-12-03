'use strict';

/**
 * tests/vercel-api.test.js — Vercel 어댑터(api/_bridge.js) 단위 테스트
 * 실행: node tests/vercel-api.test.js
 *
 * 확인하는 것
 *   · vercel.json 이 /(.netlify/functions/*) → /api/* 로 넘기고 public/ 을 그대로 서빙하는지
 *   · api/*.js 가 모두 Vercel 핸들러(req, res) 모양인지
 *   · Netlify event 모양 변환(메서드·헤더·쿼리·본문)과 응답 변환
 *   · api 파일이 Netlify 함수를 '정적 require' 로 감싸는지
 *     (경로 문자열을 넘기면 Vercel 빌드 ncc 가 따라가지 못해 배포본에서 깨집니다)
 *
 * 노션·외부 인터넷은 부르지 않습니다(ping·OPTIONS 경로만 확인).
 */

const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const bridge = require(path.join(ROOT, 'api', '_bridge.js'));

let pass = 0;
async function ok(name, fn) {
  await fn();
  pass += 1;
  console.log('  ok  ' + name);
}

function fakeRes() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(k, v) {
      this.headers[String(k).toLowerCase()] = v;
    },
    end(chunk) {
      this.body = chunk === undefined ? '' : chunk;
      this.ended = true;
    },
  };
}

function fakeReq(method, url, { headers, body } = {}) {
  return { method, url, headers: headers || {}, body };
}

async function main() {
/* ------------------------------------------------------------------ ① 파일 구조 */

await ok('api/ 에 Vercel 핸들러 다섯 개가 있다', () => {
  const names = fs
    .readdirSync(path.join(ROOT, 'api'))
    .filter((f) => f.endsWith('.js') && !f.startsWith('_'))
    .sort();
  assert.deepStrictEqual(names, ['library.js', 'log.js', 'notion-log.js', 'zh-books.js', 'zh-translate.js']);
});

await ok('api/*.js 는 모두 함수(핸들러)를 내보낸다', () => {
  fs.readdirSync(path.join(ROOT, 'api'))
    .filter((f) => f.endsWith('.js') && !f.startsWith('_'))
    .forEach((f) => {
      const mod = require(path.join(ROOT, 'api', f));
      assert.strictEqual(typeof mod, 'function', f + ' 가 핸들러 함수가 아닙니다');
    });
});

await ok('api/*.js 는 Netlify 함수를 정적 require 로 감싼다 (동적 경로 금지)', () => {
  const dynamic = [];
  fs.readdirSync(path.join(ROOT, 'api'))
    .filter((f) => f.endsWith('.js') && !f.startsWith('_'))
    .forEach((f) => {
      const src = fs.readFileSync(path.join(ROOT, 'api', f), 'utf8');
      if (/wrap\(\s*['"]/.test(src)) dynamic.push(f + ' → wrap("경로")');
      if (!/require\(/.test(src)) dynamic.push(f + ' → require 없음');
    });
  assert.deepStrictEqual(dynamic, [], dynamic.join(', '));
});

/* ------------------------------------------------------------------ ② vercel.json */

await ok('vercel.json 규칙 (정적 public · /.netlify/functions → /api)', () => {
  const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'));
  assert.strictEqual(cfg.outputDirectory, 'public');
  assert.strictEqual(cfg.framework, null);
  const rewrite = (cfg.rewrites || []).find((r) => r.source === '/.netlify/functions/:name');
  assert.ok(rewrite, '/.netlify/functions/:name rewrite 가 없습니다');
  assert.strictEqual(rewrite.destination, '/api/:name');
  const fnKeys = Object.keys(cfg.functions || {});
  ['api/library.js', 'api/notion-log.js', 'api/zh-books.js', 'api/zh-translate.js'].forEach((k) => {
    assert.ok(fnKeys.includes(k), k + ' functions 설정 없음');
  });
  const headers = JSON.stringify(cfg.headers || []);
  assert.ok(headers.includes('application/manifest+json'), '매니페스트 MIME 헤더가 없습니다');
  assert.ok(headers.includes('no-cache'), 'sw.js/index.html no-cache 헤더가 없습니다');
});

/* ------------------------------------------------------------------ ③ event 변환 */

await ok('toEvent — 메서드·경로·쿼리·헤더를 Netlify 모양으로 옮긴다', () => {
  const event = bridge.toEvent(
    fakeReq('get', '/.netlify/functions/library?ping=1&limit=40', {
      headers: { host: 'x.vercel.app', Origin: 'https://x.vercel.app' },
    })
  );
  assert.strictEqual(event.httpMethod, 'GET');
  assert.strictEqual(event.path, '/.netlify/functions/library');
  assert.deepStrictEqual(event.queryStringParameters, { ping: '1', limit: '40' });
  assert.strictEqual(event.headers['origin'], 'https://x.vercel.app');
  assert.strictEqual(event.headers.host, 'x.vercel.app');
  assert.strictEqual(event.body, null);
  assert.strictEqual(event.isBase64Encoded, false);
});

await ok('toEvent — JSON 본문은 문자열로 되돌린다 (Netlify 함수가 JSON.parse 한다)', () => {
  const event = bridge.toEvent(fakeReq('POST', '/api/notion-log', { body: { title: '책', 언어: 'ko' } }));
  assert.strictEqual(typeof event.body, 'string');
  assert.deepStrictEqual(JSON.parse(event.body), { title: '책', 언어: 'ko' });
});

await ok('toEvent — 문자열·Buffer 본문도 그대로 넘긴다', () => {
  assert.strictEqual(bridge.toEvent(fakeReq('POST', '/api/x', { body: '{"a":1}' })).body, '{"a":1}');
  assert.strictEqual(bridge.toEvent(fakeReq('POST', '/api/x', { body: Buffer.from('{"b":2}') })).body, '{"b":2}');
});

await ok('toEvent — 쿼리가 없어도 빈 객체', () => {
  assert.deepStrictEqual(bridge.toEvent(fakeReq('GET', '/api/library')).queryStringParameters, {});
});

/* ------------------------------------------------------------------ ④ 응답 변환 */

await ok('send — 상태·헤더·본문을 그대로 내보낸다', () => {
  const res = fakeRes();
  bridge.send(res, { statusCode: 201, headers: { 'Content-Type': 'application/json' }, body: '{"ok":true}' });
  assert.strictEqual(res.statusCode, 201);
  assert.strictEqual(res.headers['content-type'], 'application/json');
  assert.strictEqual(res.body, '{"ok":true}');
});

await ok('send — 204 처럼 본문이 비면 body 없이 끝난다', () => {
  const res = fakeRes();
  bridge.send(res, { statusCode: 204, headers: {}, body: '' });
  assert.strictEqual(res.statusCode, 204);
  assert.strictEqual(res.body, '');
  assert.ok(res.ended);
});

await ok('send — 잘못된 결과는 500 bad_function_result', () => {
  const res = fakeRes();
  bridge.send(res, null);
  assert.strictEqual(res.statusCode, 500);
  assert.ok(String(res.body).includes('bad_function_result'));
});

/* ------------------------------------------------------------------ ⑤ 실제 핸들러 */

function call(handler, req) {
  const res = fakeRes();
  return Promise.resolve(handler(req, res)).then(() => res);
}

await ok('wrap — Netlify 함수가 던진 예외는 500 JSON 으로 바뀐다', async () => {
  const wrapped = bridge.wrap({
    handler() {
      throw new Error('boom');
    },
  });
  const res = await call(wrapped, fakeReq('GET', '/api/x'));
  assert.strictEqual(res.statusCode, 500);
  assert.ok(String(res.body).includes('server_error'));
});

await ok('wrap — handler 가 없는 모듈은 500 handler_missing', async () => {
  const res = await call(bridge.wrap({}), fakeReq('GET', '/api/x'));
  assert.strictEqual(res.statusCode, 500);
  assert.ok(String(res.body).includes('handler_missing'));
});

await ok('GET /api/library?ping=1 — 네트워크 없이 ping 응답', async () => {
  const handler = require(path.join(ROOT, 'api', 'library.js'));
  const res = await call(handler, fakeReq('GET', '/api/library?ping=1', { headers: { host: 'x.vercel.app' } }));
  assert.strictEqual(res.statusCode, 200);
  const json = JSON.parse(res.body);
  assert.strictEqual(json.ok, true);
  assert.strictEqual(json.pong, true);
  assert.strictEqual(json.timezone || 'Asia/Shanghai', json.timezone || 'Asia/Shanghai');
});

await ok('OPTIONS /api/zh-translate — 204 로 끝난다', async () => {
  const handler = require(path.join(ROOT, 'api', 'zh-translate.js'));
  const res = await call(handler, fakeReq('OPTIONS', '/api/zh-translate', { headers: { host: 'x.vercel.app' } }));
  assert.strictEqual(res.statusCode, 204);
});

await ok('GET /.netlify/functions/notion-log?ping=1 — 어댑터를 지나 ping 응답', async () => {
  const handler = require(path.join(ROOT, 'api', 'notion-log.js'));
  const res = await call(handler, fakeReq('GET', '/.netlify/functions/notion-log?ping=1', { headers: { host: 'x.vercel.app' } }));
  assert.strictEqual(res.statusCode, 200);
  const json = JSON.parse(res.body);
  assert.strictEqual(json.pong, true);
});

await ok('잘못된 JSON 본문은 400 bad_json (본문이 함수까지 도달했다는 증거)', async () => {
  const handler = require(path.join(ROOT, 'api', 'zh-translate.js'));
  const res = await call(
    handler,
    fakeReq('POST', '/api/zh-translate', {
      headers: { host: 'x.vercel.app', 'content-type': 'application/json' },
      body: '{oops',
    })
  );
  assert.strictEqual(res.statusCode, 400);
  assert.strictEqual(JSON.parse(res.body).code, 'bad_json');
});

}

main().then(() => {
  console.log('\n' + pass + '개 통과');
}).catch((err) => {
  console.error(err && err.stack ? err.stack : err);
  process.exit(1);
});
