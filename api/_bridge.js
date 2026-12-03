'use strict';

/**
 * api/_bridge.js
 *
 * Netlify 함수(=`netlify/functions/*.js`, `exports.handler(event)`)를
 * Vercel Node.js 서버리스 함수(`handler(req, res)`)로 그대로 돌리기 위한 얇은 어댑터.
 *
 *   · 요청  : Vercel 의 (req, res)  →  Netlify 함수가 아는 event 객체
 *   · 응답  : Netlify 의 { statusCode, headers, body, isBase64Encoded }  →  res
 *
 * 이렇게 두면 함수 본체는 저장소에 한 벌만 있고(Netlify·Vercel 이 같은 코드),
 * Netlify 판과 Vercel 판의 동작이 갈라지지 않습니다.
 * (Vercel 은 `api/` 안에서 `_` 로 시작하는 파일을 라우트로 만들지 않습니다.)
 *
 * 쓰는 법 — api/<이름>.js 에서 모듈을 '그대로' 넘깁니다.
 *     const { wrap } = require('./_bridge');
 *     module.exports = wrap(require('../netlify/functions/library.js'));
 *
 *   ★ 경로 문자열을 넘기면(예: wrap('../…/library.js')) Vercel 빌드(ncc)가
 *     그 require 를 정적으로 따라가지 못해 배포본에서 함수를 못 찾습니다.
 *     반드시 위처럼 모듈을 require 해서 넘기세요.
 */

/** Vercel 요청을 Netlify 함수의 event 모양으로 바꿉니다. */
function toEvent(req) {
  const headers = {};
  const rawHeaders = req.headers || {};
  Object.keys(rawHeaders).forEach((key) => {
    const value = rawHeaders[key];
    headers[String(key).toLowerCase()] = Array.isArray(value) ? value.join(', ') : String(value);
  });

  let host = headers.host || '';
  if (!host && headers['x-forwarded-host']) host = String(headers['x-forwarded-host']).split(',')[0].trim();
  const proto = headers['x-forwarded-proto'] || 'https';
  const rawUrl = req.url || '/';
  let path = rawUrl;
  const query = {};
  try {
    const url = new URL(rawUrl, proto + '://' + (host || 'localhost'));
    path = url.pathname;
    url.searchParams.forEach((value, key) => {
      // 같은 이름이 여러 번 오면 Netlify 와 같이 마지막 값을 씁니다.
      query[key] = value;
    });
  } catch (err) {
    const qIndex = rawUrl.indexOf('?');
    path = qIndex >= 0 ? rawUrl.slice(0, qIndex) : rawUrl;
  }

  return {
    path,
    rawUrl,
    httpMethod: String(req.method || 'GET').toUpperCase(),
    headers,
    queryStringParameters: query,
    body: normalizeBody(req),
    isBase64Encoded: false,
  };
}

/** Vercel 이 파싱해 둔 body 를 Netlify 처럼 '문자열'로 되돌립니다. */
function normalizeBody(req) {
  const body = req.body;
  if (body === undefined || body === null) return null;
  if (Buffer.isBuffer(body)) return body.toString('utf8');
  if (typeof body === 'string') return body;
  if (typeof body === 'object') {
    try {
      return JSON.stringify(body);
    } catch (err) {
      return null;
    }
  }
  return String(body);
}

/** Netlify 함수의 반환값을 Vercel 응답으로 내보냅니다. */
function send(res, result) {
  if (!result || typeof result !== 'object') {
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ ok: false, code: 'bad_function_result' }));
    return;
  }

  const status = Number(result.statusCode) || 200;
  const headers = result.headers || {};
  res.statusCode = status;
  Object.keys(headers).forEach((key) => {
    const value = headers[key];
    if (value === undefined || value === null) return;
    try {
      res.setHeader(key, value);
    } catch (err) {
      /* 잘못된 헤더 값은 건너뜁니다 (응답 자체는 내보냅니다) */
    }
  });

  if (result.body === undefined || result.body === null || result.body === '') {
    res.end();
    return;
  }
  if (result.isBase64Encoded) {
    res.end(Buffer.from(String(result.body), 'base64'));
    return;
  }
  res.end(typeof result.body === 'string' ? result.body : JSON.stringify(result.body));
}

/**
 * Netlify 함수 '모듈'을 Vercel 핸들러로 감쌉니다.
 * @param {{handler?: Function}} mod  require('../netlify/functions/…') 의 결과
 */
function wrap(mod) {
  return async function vercelHandler(req, res) {
    const handler = mod && (mod.handler || mod.default);
    if (typeof handler !== 'function') {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ ok: false, code: 'handler_missing' }));
      return;
    }

    let result;
    try {
      result = await handler(toEvent(req), {});
    } catch (err) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(
        JSON.stringify({
          ok: false,
          code: 'server_error',
          message: '요청을 처리하는 중 문제가 생겼어요.',
          detail: String((err && err.message) || err),
        })
      );
      return;
    }
    send(res, result);
  };
}

module.exports = { toEvent, normalizeBody, send, wrap };
