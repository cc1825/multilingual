/**
 * netlify/functions/zh-translate.js
 *
 * '내 책 읽기' 탭의 문장·낱말 뜻을 무료 번역으로 채워 주는 함수입니다.
 *   (한국어 책은 반대로 '영어 표현'을 만들어 줍니다.)
 *
 *   POST /.netlify/functions/zh-translate
 *     { "src": "zh", "sentences": ["小兔子在森林里迷路了。"], "words": ["森林", "迷路"] }
 *     src 는 ko·en·zh·fr (없으면 zh). 기본 target 은 ko 이고, target:"en" 도 됩니다.
 *   → { ok:true, sentences:{ "…":"…" }, words:{ "森林":"숲" }, failed:{ sentences:[], words:[] },
 *       provider:"mymemory", cached:3, ms:840 }
 *
 *   GET  /.netlify/functions/zh-translate?ping=1  → { ok:true, pong:true, provider, cache }
 *
 * 원칙
 * - 비용 0원: MyMemory(공개 무료 API)를 먼저 쓰고, 막히면 Google 공개 번역 엔드포인트를 한 번 더 시도합니다.
 * - 둘 다 실패하면 그 항목을 failed 에 담아 돌려주고, 앱은 병음·단어 뜻만으로 계속 읽습니다.
 * - 한 번 번역한 문장·낱말은 이 함수 인스턴스 메모리에 캐시합니다(앱도 기기에 캐시).
 * - 환경변수는 필요 없습니다.
 */

'use strict';

const MYMEMORY = 'https://api.mymemory.translated.net/get';
const GOOGLE = 'https://translate.googleapis.com/translate_a/single';
const MAX_SENTENCES = 30;
const MAX_WORDS = 80;
const CONCURRENCY = 6;
const PER_REQUEST_MS = 4500;
const TOTAL_BUDGET_MS = 8500;
const CACHE_LIMIT = 4000;

const cache = new Map(); // 'zh>ko:원문' -> 번역
const LANGS = { ko: 'ko', en: 'en', fr: 'fr', zh: 'zh-CN', 'zh-CN': 'zh-CN' };
const LANG_NAMES = { ko: 'ko', en: 'en', fr: 'fr', zh: 'zh-CN' };

function srcCode(value) {
  const key = String(value || '').trim();
  if (!key) return 'zh';
  const lower = key.toLowerCase();
  return LANG_NAMES[lower] || LANG_NAMES[lower.slice(0, 2)] || 'zh';
}

function targetCode(value) {
  const key = String(value || '').trim().toLowerCase();
  return LANG_NAMES[key] || 'ko';
}

/* ------------------------------------------------------------------ util */

function json(statusCode, body, extraHeaders) {
  return {
    statusCode,
    headers: Object.assign(
      {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
      extraHeaders || {}
    ),
    body: JSON.stringify(body),
  };
}

function corsHeaders(event) {
  const headers = event && event.headers ? event.headers : {};
  const origin = headers.origin || headers.Origin || '';
  const host = headers.host || headers.Host || '';
  const allowed = (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  let sameOrigin = false;
  try {
    sameOrigin = Boolean(origin) && new URL(origin).host === host;
  } catch (err) {
    sameOrigin = false;
  }
  const ok =
    !origin ||
    sameOrigin ||
    allowed.indexOf(origin) >= 0 ||
    /^https:\/\/([a-z0-9-]+\.)*(candy-playground\.netlify\.app|netlify\.app)$/.test(origin) ||
    /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
  if (!ok) return null;
  return {
    'Access-Control-Allow-Origin': origin || '*',
    'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    Vary: 'Origin',
  };
}

function normalizeKey(text) {
  return String(text || '').replace(/\s+/g, ' ').trim();
}

function tidy(text, isWord) {
  let out = String(text || '')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
  if (isWord) out = out.replace(/[.!?。！？,，]+$/g, '').trim();
  return out;
}

function looksKorean(text) {
  return /[가-힣]/.test(String(text || ''));
}

function cacheSet(key, value) {
  if (cache.size >= CACHE_LIMIT) {
    const first = cache.keys().next().value;
    cache.delete(first);
  }
  cache.set(key, value);
}

async function fetchWithTimeout(url, ms) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent': 'eunseo-playground/1.0 (+https://candy-playground.netlify.app)',
      },
    });
    if (!res.ok) return null;
    return await res.json();
  } catch (err) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/* -------------------------------------------------------------- providers */

async function viaMyMemory(text, ms, src, target) {
  const pair = `${LANGS[src] || src}|${LANGS[target] || target}`;
  const url = `${MYMEMORY}?q=${encodeURIComponent(text)}&langpair=${encodeURIComponent(pair)}`;
  const data = await fetchWithTimeout(url, ms);
  if (!data || !data.responseData) return '';
  const raw = String(data.responseData.translatedText || '');
  if (/MYMEMORY WARNING|QUERY LENGTH LIMIT|INVALID/i.test(raw)) return '';
  if (data.quotaFinished) return '';
  return tidy(raw);
}

async function viaGoogle(text, ms, src, target) {
  const url = `${GOOGLE}?client=gtx&sl=${encodeURIComponent(LANGS[src] || src)}&tl=${encodeURIComponent(LANGS[target] || target)}&dt=t&q=${encodeURIComponent(text)}`;
  const data = await fetchWithTimeout(url, ms);
  if (!Array.isArray(data) || !Array.isArray(data[0])) return '';
  const out = data[0]
    .map((row) => (Array.isArray(row) ? row[0] : ''))
    .filter(Boolean)
    .join('')
    .trim();
  return tidy(out);
}

function acceptable(source, translated, target) {
  if (!translated) return false;
  if (translated === source) return false;
  if (target === 'ko' && !looksKorean(translated) && /[\u3400-\u9FFF]/.test(source)) return false;
  // 한 글자 낱말이 문장처럼 길게 번역되면 잘못된 응답으로 본다
  if (source.length <= 2 && translated.length > 24) return false;
  return true;
}

async function translateOne(text, deadline, src, target) {
  const key = normalizeKey(text);
  if (!key) return '';
  const cacheKey = src + '>' + target + ':' + key;
  if (cache.has(cacheKey)) return cache.get(cacheKey);

  const ms = Math.max(800, Math.min(PER_REQUEST_MS, deadline - Date.now()));
  if (Date.now() >= deadline) return '';

  let provider = 'mymemory';
  let out = await viaMyMemory(key, ms, src, target);
  if (!acceptable(key, out, target)) {
    provider = 'google';
    const left = Math.max(600, Math.min(PER_REQUEST_MS, deadline - Date.now()));
    if (Date.now() < deadline) out = await viaGoogle(key, left, src, target);
  }
  if (!acceptable(key, out, target)) return '';
  // 낱말은 끝에 붙은 마침표를 떼어 낸다 ("한 마리!" → "한 마리")
  if (key.length <= 4 && !/[。！？!?，,、；;]/.test(key)) {
    out = out.replace(/[.!?。！？,，]+$/g, '').trim();
  }
  cacheSet(cacheKey, out);
  cacheSet(cacheKey + '\u0000provider', provider);
  return out;
}

async function mapLimited(items, limit, fn) {
  const results = new Array(items.length);
  let cursor = 0;
  async function worker() {
    while (cursor < items.length) {
      const i = cursor;
      cursor += 1;
      results[i] = await fn(items[i], i);
    }
  }
  const workers = [];
  for (let i = 0; i < Math.min(limit, items.length); i += 1) workers.push(worker());
  await Promise.all(workers);
  return results;
}

/* --------------------------------------------------------------- handler */

exports.handler = async function handler(event) {
  const cors = corsHeaders(event);
  if (!cors) return json(403, { ok: false, code: 'origin_not_allowed' });
  const method = (event.httpMethod || 'GET').toUpperCase();

  if (method === 'OPTIONS') return { statusCode: 204, headers: cors, body: '' };

  if (method === 'GET') {
    const qs = event.queryStringParameters || {};
    if (qs.ping || qs.ping === '') {
      return json(200, { ok: true, pong: true, provider: 'mymemory', cache: cache.size, langs: Object.keys(LANG_NAMES) }, cors);
    }
    return json(400, { ok: false, code: 'bad_request', message: 'POST 로 번역할 문장을 보내 주세요.' }, cors);
  }

  if (method !== 'POST') return json(405, { ok: false, code: 'method_not_allowed' }, cors);

  let payload = {};
  try {
    payload = JSON.parse(event.body || '{}');
  } catch (err) {
    return json(400, { ok: false, code: 'bad_json' }, cors);
  }

  const src = srcCode(payload.src);
  const target = targetCode(payload.target);
  if (src === target) {
    return json(200, { ok: true, src, target, sentences: {}, words: {}, failed: { sentences: [], words: [] }, note: 'same_language' }, cors);
  }
  const sentences = Array.isArray(payload.sentences)
    ? payload.sentences.map(normalizeKey).filter(Boolean).slice(0, MAX_SENTENCES)
    : [];
  const words = Array.isArray(payload.words)
    ? payload.words.map(normalizeKey).filter(Boolean).slice(0, MAX_WORDS)
    : [];
  const uniqSentences = Array.from(new Set(sentences));
  const uniqWords = Array.from(new Set(words)).filter((w) => uniqSentences.indexOf(w) < 0);

  if (!uniqSentences.length && !uniqWords.length) {
    return json(200, { ok: true, sentences: {}, words: {}, failed: { sentences: [], words: [] } }, cors);
  }

  const started = Date.now();
  const deadline = started + TOTAL_BUDGET_MS;
  let cached = 0;

  const outSentences = {};
  const outWords = {};
  const failed = { sentences: [], words: [] };

  // 이미 아는 것은 바로 채운다
  const pendingSentences = [];
  uniqSentences.forEach((s) => {
    const key = src + '>' + target + ':' + s;
    if (cache.has(key)) {
      outSentences[s] = cache.get(key);
      cached += 1;
    } else {
      pendingSentences.push(s);
    }
  });
  const pendingWords = [];
  uniqWords.forEach((w) => {
    const key = src + '>' + target + ':' + w;
    if (cache.has(key)) {
      outWords[w] = cache.get(key);
      cached += 1;
    } else {
      pendingWords.push(w);
    }
  });

  // 문장 뜻을 먼저, 낱말을 뒤에 — 앱은 문장 뜻을 먼저 보여 줍니다.
  await mapLimited(pendingSentences, CONCURRENCY, async (s) => {
    const out = await translateOne(s, deadline, src, target);
    if (out) outSentences[s] = out;
    else failed.sentences.push(s);
  });

  await mapLimited(pendingWords, CONCURRENCY, async (w) => {
    const out = await translateOne(w, deadline, src, target);
    if (out) outWords[w] = out;
    else failed.words.push(w);
  });

  return json(
    200,
    {
      ok: true,
      provider: 'mymemory',
      src,
      target,
      sentences: outSentences,
      words: outWords,
      failed,
      cached,
      count: Object.keys(outSentences).length + Object.keys(outWords).length,
      ms: Date.now() - started,
    },
    cors
  );
};
