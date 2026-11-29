/**
 * tests/zh-translate.test.js — 번역 함수 단위 검사 (실제 인터넷은 쓰지 않습니다)
 *   node tests/zh-translate.test.js
 */
'use strict';

const path = require('path');
const assert = require('assert');
const { handler } = require(path.join(__dirname, '..', 'netlify', 'functions', 'zh-translate.js'));

let passed = 0;
function check(name, fn) {
  return Promise.resolve()
    .then(fn)
    .then(() => { passed += 1; console.log('  ok  ' + name); })
    .catch((err) => {
      console.error('  FAIL ' + name);
      console.error('       ' + (err && err.message));
      process.exitCode = 1;
    });
}

const realFetch = global.fetch;
let calls = [];

function fakeFetch(map) {
  calls = [];
  global.fetch = async (url) => {
    calls.push(String(url));
    const hit = map(String(url));
    if (hit === undefined) throw new Error('network down');
    if (hit === null) return { ok: false, json: async () => ({}) };
    return { ok: true, json: async () => hit };
  };
}

function event(body, headers) {
  return {
    httpMethod: 'POST',
    headers: Object.assign({ origin: 'https://candy-playground.netlify.app', host: 'candy-playground.netlify.app' }, headers || {}),
    body: JSON.stringify(body),
  };
}

function myMemory(text) {
  const q = decodeURIComponent(/[?&]q=([^&]*)/.exec(text)[1] || '');
  return { responseData: { translatedText: '번역:' + q, match: 0.9 }, responseStatus: 200 };
}

async function run() {
  await check('GET ping 이 살아 있다', async () => {
    const res = await handler({ httpMethod: 'GET', headers: {}, queryStringParameters: { ping: '1' } });
    const body = JSON.parse(res.body);
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(body.ok, true);
  });

  await check('다른 사이트에서 부르면 403', async () => {
    const res = await handler({
      httpMethod: 'POST',
      headers: { origin: 'https://evil.example.com', host: 'candy-playground.netlify.app' },
      body: '{}',
    });
    assert.strictEqual(res.statusCode, 403);
  });

  await check('같은 사이트(origin=host)는 허용한다', async () => {
    fakeFetch(() => ({ responseData: { translatedText: '안녕' } }));
    const res = await handler(event({ sentences: ['你好。'] }));
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(JSON.parse(res.body).ok, true);
  });

  await check('문장과 낱말을 번역해 돌려준다', async () => {
    fakeFetch((url) => (url.indexOf('mymemory') >= 0 ? myMemory(url) : undefined));
    const res = await handler(event({ sentences: ['小兔子在森林里迷路了。'], words: ['森林'] }));
    const body = JSON.parse(res.body);
    assert.strictEqual(body.ok, true);
    assert(body.sentences['小兔子在森林里迷路了。'], '문장 번역이 없습니다');
    assert(body.words['森林'], '낱말 번역이 없습니다');
  });

  await check('빈 요청은 빈 결과', async () => {
    const res = await handler(event({ sentences: [], words: [] }));
    const body = JSON.parse(res.body);
    assert.deepStrictEqual(body.sentences, {});
    assert.deepStrictEqual(body.words, {});
  });

  await check('네트워크가 죽으면 failed 에 담고 200 으로 답한다', async () => {
    fakeFetch(() => undefined);
    const res = await handler(event({ sentences: ['从来没有听过的句子입니다.'], words: [] }));
    const body = JSON.parse(res.body);
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(body.ok, true);
    assert.deepStrictEqual(body.failed.sentences, ['从来没有听过的句子입니다.']);
  });

  await check('한국어가 아닌 응답은 버린다', async () => {
    fakeFetch(() => ({ responseData: { translatedText: 'spring flowers bloomed' } }));
    const res = await handler(event({ sentences: ['春天的花开了。'] }));
    const body = JSON.parse(res.body);
    assert.deepStrictEqual(body.failed.sentences, ['春天的花开了。']);
  });

  await check('같은 문장은 두 번 번역하지 않는다(캐시)', async () => {
    fakeFetch((url) => (url.indexOf('mymemory') >= 0 ? myMemory(url) : undefined));
    const sent = '月亮在水里笑呢。';
    await handler(event({ sentences: [sent] }));
    const before = calls.length;
    const res = await handler(event({ sentences: [sent] }));
    const body = JSON.parse(res.body);
    assert(body.sentences[sent]);
    assert.strictEqual(calls.length, before, '캐시를 쓰지 않고 다시 요청했습니다');
    assert(body.cached >= 1);
  });

  await check('MyMemory 가 막히면 Google 로 한 번 더 시도한다', async () => {
    fakeFetch((url) => {
      if (url.indexOf('mymemory') >= 0) return null; // 막힘
      if (url.indexOf('translate.googleapis') >= 0) return [[['구글 번역 결과', '陌生的句子', null, null, 1]], null, 'zh-CN'];
      return undefined;
    });
    const res = await handler(event({ sentences: ['陌生的句子'] }));
    const body = JSON.parse(res.body);
    assert(body.sentences['陌生的句子'], JSON.stringify(body));
  });

  await check('낱말 번역의 끝 마침표를 떼어 낸다', async () => {
    fakeFetch(() => ({ responseData: { translatedText: '한 마리!' } }));
    const res = await handler(event({ words: ['一只'] }));
    const body = JSON.parse(res.body);
    assert.strictEqual(body.words['一只'], '한 마리');
  });
}

run().then(() => {
  global.fetch = realFetch;
  console.log('\n' + passed + '개 통과' + (process.exitCode ? ' · 실패 있음' : ''));
});
