/**
 * netlify/functions/zh-books.js
 *
 * 은서의 다국어 놀이터 — '내 책 읽기'에서 찍고 등록한 책(한글·영어·중국어·프랑스어)을
 * 노션에 저장·조회하는 함수
 *
 *   GET    /.netlify/functions/zh-books                 → 책 목록 (id·이름·만든 날짜)
 *   GET    /.netlify/functions/zh-books?id=<page_id>    → 책 한 권의 본문까지
 *   GET    /.netlify/functions/zh-books?ping=1          → 연결 점검
 *   POST   /.netlify/functions/zh-books  { title, text, lang }  → 새 책
 *   PATCH  /.netlify/functions/zh-books  { id, title?, text? }  → 책 고치기
 *   DELETE /.netlify/functions/zh-books?id=<page_id>            → 책 지우기(보관)
 *
 * 저장 구조 (노션 '중국어 책 DB' 페이지 = 아이폰·갤럭시 탭이 함께 보는 원본)
 *   책 한 권 = 그 페이지 아래의 하위 페이지 하나.
 *     · 페이지 제목 = 책 이름
 *     · 페이지 본문 = 동화 본문 한 덩어리(문단 블록). rich_text 여러 조각으로 나눠
 *       담기 때문에 노션 rich_text 의 2,000자 제한에 걸리지 않고, 아주 긴 본문도
 *       한 번에 저장·수정됩니다. (읽을 때는 조각을 그대로 이어 붙여 원문과 똑같이 복원)
 *     · 책 언어 = 페이지 아이콘(🇰🇷 ko · 🇬🇧 en · 🇨🇳 zh · 🇫🇷 fr). 아이콘이 없으면 앱이 본문에서 알아냅니다.
 *     · 만든 날짜·고친 날짜 = 노션 페이지의 created_time / last_edited_time
 *   노션에서는 '중국어 책 DB' 페이지를 열면 책들이 하위 페이지 목록으로 보이고,
 *   하나를 누르면 병음 없이 본문을 그대로 읽고 고칠 수 있습니다.
 *
 * 필요한 환경변수 (Netlify > Site settings > Environment variables)
 *   NOTION_TOKEN        노션 Integration 토큰 (notion-log.js·library.js와 같은 값, 필수)
 *   NOTION_ZH_DB_ID     '중국어 책 DB' 페이지 id (선택, 기본값은 아래 DEFAULT_PARENT_ID)
 *   ALLOWED_ORIGINS     (선택) 다른 도메인에서 이 함수를 부를 때 허용할 origin, 쉼표 구분
 *
 * 안전장치
 *   · 고치기·지우기는 그 책이 정말 '중국어 책 DB' 페이지의 하위 페이지일 때만 실행합니다.
 *     (다른 페이지 id가 들어와도 은서 책 기록 db·자료 목록 등은 건드리지 않습니다)
 *   · 같은 목록은 30초 동안 기억했다가 돌려주고(그 사이 쓰기가 있으면 바로 버립니다),
 *     ?refresh=1 로 항상 새로 읽게 할 수 있습니다.
 *
 * 의존성 없음 (Netlify의 Node 18+ 내장 fetch 사용).
 */

'use strict';

const API_BASE = 'https://api.notion.com/v1';
const NOTION_VERSION = '2022-06-28';
/** 목록을 기억하는 시간 — 쓰기가 생기면 바로 버립니다. */
const TTL_MS = 30 * 1000;
/** 노션 rich_text 한 조각에 담을 수 있는 글자 수 상한 (노션 제한 2,000자보다 조금 낮게) */
const SEGMENT_CHARS = 1900;
/** rich_text 배열 하나에 담을 수 있는 조각 수 상한 */
const MAX_SEGMENTS = 100;
/** 한 번에 보낼 수 있는 자식 블록 수 상한 */
const MAX_BLOCKS_PER_REQUEST = 100;

/** '중국어 책 DB' 페이지 (자료 목록 422b91ef-12f0-816f-a00f-febc924bff30 의 하위 페이지) */
const DEFAULT_PARENT_ID = '426b91ef-12f0-80f5-8b3c-f2fe3aa31ce8';

const TZ = process.env.NOTION_TZ || 'Asia/Shanghai';

/** 본문으로 읽는 블록 종류 (노션에서 손으로 고쳐 문단 모양이 바뀌어도 읽도록) */
const TEXT_BLOCK_TYPES = [
  'paragraph',
  'heading_1',
  'heading_2',
  'heading_3',
  'quote',
  'code',
  'bulleted_list_item',
  'numbered_list_item',
  'callout',
];

/** 책 언어 ↔ 노션 페이지 아이콘 */
const LANG_ICONS = { ko: '🇰🇷', en: '🇬🇧', zh: '🇨🇳', fr: '🇫🇷' };
const ICON_LANGS = { '🇰🇷': 'ko', '🇬🇧': 'en', '🇨🇳': 'zh', '🇫🇷': 'fr' };
/** 아이콘을 확인할 책 수 상한 — 목록이 아주 길어도 페이지를 다 열어 보지 않습니다. */
const MAX_ICON_LOOKUPS = 30;

function iconForLang(lang) {
  return LANG_ICONS[String(lang || '').trim()] || '';
}

function langOfPage(page) {
  const icon = page && page.icon;
  const emoji = icon && icon.type === 'emoji' ? icon.emoji : '';
  return ICON_LANGS[emoji] || '';
}

class ZhBooksError extends Error {
  constructor(code, message, detail) {
    super(message);
    this.code = code;
    this.detail = detail || null;
  }
}

/* ------------------------------------------------------------------ util */

function envToken() {
  return (process.env.NOTION_TOKEN || '').trim();
}

function parentId() {
  return (process.env.NOTION_ZH_DB_ID || process.env.NOTION_ZH_PAGE_ID || DEFAULT_PARENT_ID).trim();
}

function todayInTz() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function clip(str, max) {
  const s = String(str == null ? '' : str);
  const limit = max || 1900;
  return s.length > limit ? s.slice(0, limit) : s;
}

function plainText(richArray) {
  if (!Array.isArray(richArray)) return '';
  return richArray.map((t) => (t && (t.plain_text || (t.text && t.text.content))) || '').join('');
}

/** 긴 글을 rich_text 조각(≤1,900자)으로 나눕니다. 나눈 자리는 그대로 이어 붙이면 원문이 됩니다. */
function splitSegments(text) {
  const value = String(text == null ? '' : text);
  const out = [];
  for (let i = 0; i < value.length; i += SEGMENT_CHARS) out.push(value.slice(i, i + SEGMENT_CHARS));
  return out;
}

function richTextSegments(text) {
  return splitSegments(text).map((content) => ({ type: 'text', text: { content } }));
}

/**
 * 본문을 노션 블록으로 만듭니다. 보통은 문단 블록 하나(안에 조각 여러 개)이고,
 * 19만 자를 넘는 아주 긴 글만 문단 블록 여러 개로 나눕니다.
 */
function paragraphBlocks(text) {
  const segments = richTextSegments(text);
  if (!segments.length) return [];
  const blocks = [];
  for (let i = 0; i < segments.length; i += MAX_SEGMENTS) {
    blocks.push({
      object: 'block',
      type: 'paragraph',
      paragraph: { rich_text: segments.slice(i, i + MAX_SEGMENTS) },
    });
  }
  return blocks;
}

function isTextBlock(block) {
  return Boolean(block && TEXT_BLOCK_TYPES.indexOf(block.type) >= 0);
}

function blockText(block) {
  if (!block || !isTextBlock(block)) return '';
  const holder = block[block.type] || {};
  return plainText(holder.rich_text);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/* ------------------------------------------------------------------ notion */

async function notionFetch(path, options) {
  const opts = options || {};
  const token = envToken();
  const init = {
    method: opts.method || 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
      'Notion-Version': NOTION_VERSION,
      'Content-Type': 'application/json',
    },
  };
  if (opts.body !== undefined) init.body = JSON.stringify(opts.body);

  let res = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      res = await fetch(`${API_BASE}${path}`, init);
    } catch (e) {
      if (attempt < 2) {
        await sleep(400 * (attempt + 1));
        continue;
      }
      throw new ZhBooksError('notion_network', '노션 서버에 연결하지 못했어요. 잠시 뒤 다시 시도해 주세요.', String(e && e.message));
    }
    // 노션은 초당 3회 평균을 넘기면 429 + Retry-After 를 줍니다.
    if (res.status === 429 && attempt < 2) {
      const wait = Math.min(4000, Math.max(500, Number(res.headers && res.headers.get && res.headers.get('retry-after')) * 1000 || 800));
      await sleep(wait);
      continue;
    }
    break;
  }

  const text = await res.text();
  let json = null;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch (e) {
      json = null;
    }
  }
  return { status: res.status, ok: res.ok, json, text };
}

function notionFailure(res) {
  const detail = res && res.json ? `${res.json.code || ''} ${res.json.message || ''}`.trim() : clip((res && res.text) || '', 300);
  if (res && (res.status === 401 || res.status === 403)) {
    return new ZhBooksError(
      'notion_auth',
      '노션 토큰이 올바르지 않거나 이 페이지에 대한 권한이 없어요. Netlify의 NOTION_TOKEN과 페이지 Connections를 확인해 주세요.',
      detail
    );
  }
  if (res && res.status === 404) {
    return new ZhBooksError(
      'notion_not_found',
      "'중국어 책 DB' 페이지를 찾을 수 없어요. NOTION_ZH_DB_ID가 맞는지, 페이지를 Integration에 연결(⋯ → Connections)했는지 확인해 주세요.",
      detail
    );
  }
  if (res && res.status === 429) {
    return new ZhBooksError('notion_rate_limited', '노션 요청이 잠시 몰렸어요. 조금 뒤 다시 시도해 주세요.', detail);
  }
  return new ZhBooksError('notion_error', '노션 요청이 실패했어요.', `${res && res.status} ${detail}`);
}

async function listChildren(blockId) {
  const out = [];
  let cursor = null;
  let guard = 0;
  do {
    const query = cursor ? `?page_size=100&start_cursor=${encodeURIComponent(cursor)}` : '?page_size=100';
    const res = await notionFetch(`/blocks/${blockId}/children${query}`);
    if (!res.ok) throw notionFailure(res);
    const results = (res.json && res.json.results) || [];
    results.forEach((b) => out.push(b));
    cursor = res.json && res.json.has_more && res.json.next_cursor ? res.json.next_cursor : null;
    guard += 1;
  } while (cursor && guard < 20);
  return out;
}

/** '중국어 책 DB' 아래의 책(하위 페이지) 목록. 최근에 만든 책이 앞에 옵니다. */
async function listBooks() {
  const blocks = await listChildren(parentId());
  const pages = blocks
    .filter((b) => b && b.type === 'child_page' && !b.archived && !b.in_trash)
    .sort((a, b) => String(b.created_time || '').localeCompare(String(a.created_time || '')));
  // 책 언어는 페이지 아이콘에 있습니다. child_page 블록에는 아이콘이 없어
  // 최근 책 몇 권만 페이지를 열어 확인합니다(목록이 길어도 요청이 폭주하지 않게).
  const langs = {};
  const lookups = pages.slice(0, MAX_ICON_LOOKUPS);
  let cursor = 0;
  async function worker() {
    while (cursor < lookups.length) {
      const b = lookups[cursor];
      cursor += 1;
      try {
        const page = await getPage(b.id);
        const lang = langOfPage(page);
        if (lang) langs[b.id] = lang;
      } catch (e) {
        // 아이콘을 못 읽어도 목록은 그대로 줍니다(앱이 본문에서 언어를 알아냅니다)
      }
    }
  }
  await Promise.all([0, 1, 2, 3].map(() => worker()));
  return pages.map((b) => ({
    id: b.id,
    title: (b.child_page && b.child_page.title) || '내 책',
    lang: langs[b.id] || '',
    createdAt: b.created_time || '',
    updatedAt: b.last_edited_time || '',
  }));
}

/**
 * 책 한 권의 본문 — 문단 블록의 글 조각을 그대로 이어 붙입니다(원문 복원).
 * 앱이 저장한 책은 문단 블록 하나에 원문 전체를 담으므로 그대로 돌려주고,
 * 노션에서 손으로 여러 문단으로 나눠 쓴 책은 문단 사이를 줄바꿈으로 잇습니다.
 */
async function readBookText(pageId) {
  const blocks = await listChildren(pageId);
  const texts = blocks.filter(isTextBlock).map(blockText);
  if (texts.length === 1) return texts[0];
  return texts.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

async function getPage(pageId) {
  const res = await notionFetch(`/pages/${pageId}`);
  if (!res.ok) throw notionFailure(res);
  return res.json || {};
}

/** 이 페이지가 정말 '중국어 책 DB'의 하위 페이지인지 확인합니다. */
async function assertOwnBook(pageId) {
  const page = await getPage(pageId);
  if (page.archived || page.in_trash) {
    throw new ZhBooksError('not_found', '이미 지운 책이에요. 목록을 새로 고쳐 주세요.');
  }
  const parent = page.parent || {};
  if (parent.page_id !== parentId()) {
    throw new ZhBooksError('not_own_book', "'중국어 책 DB'에 속한 책이 아니라서 고치거나 지울 수 없어요.");
  }
  return page;
}

async function bookFromPage(pageId) {
  const page = await getPage(pageId);
  const text = await readBookText(pageId);
  const titleProp = (page.properties && page.properties.title && page.properties.title.title) || [];
  return {
    id: page.id,
    title: plainText(titleProp) || '내 책',
    lang: langOfPage(page),
    text,
    createdAt: page.created_time || '',
    updatedAt: page.last_edited_time || '',
    url: page.url || '',
  };
}

async function createBook(input) {
  const title = clip(String(input.title || '').trim() || '내 책', 200);
  const text = String(input.text || '');
  if (!text.trim()) throw new ZhBooksError('missing_text', '책 본문을 먼저 넣어 주세요.');
  const lang = String(input.lang || '').trim().toLowerCase();
  const icon = iconForLang(lang);

  const children = paragraphBlocks(text);
  const body = {
    parent: { page_id: parentId() },
    properties: { title: { title: [{ type: 'text', text: { content: title } }] } },
    children: children.slice(0, MAX_BLOCKS_PER_REQUEST),
  };
  if (icon) body.icon = { type: 'emoji', emoji: icon };
  const res = await notionFetch('/pages', { method: 'POST', body });
  if (!res.ok) throw notionFailure(res);
  const page = res.json || {};

  // 19만 자를 넘어 블록이 여러 개면 남은 블록을 뒤에 붙입니다.
  for (let i = MAX_BLOCKS_PER_REQUEST; i < children.length; i += MAX_BLOCKS_PER_REQUEST) {
    const more = await notionFetch(`/blocks/${page.id}/children`, {
      method: 'PATCH',
      body: { children: children.slice(i, i + MAX_BLOCKS_PER_REQUEST) },
    });
    if (!more.ok) throw notionFailure(more);
  }

  invalidateCache();
  return {
    id: page.id,
    title,
    lang: icon ? lang : '',
    text,
    createdAt: page.created_time || '',
    updatedAt: page.last_edited_time || '',
    url: page.url || '',
  };
}

async function updateBook(input) {
  const pageId = String(input.id || '').trim();
  if (!pageId) throw new ZhBooksError('missing_id', '고칠 책을 찾지 못했어요.');
  const page = await assertOwnBook(pageId);
  const currentTitle =
    plainText((page.properties && page.properties.title && page.properties.title.title) || []) || '중국어 책';

  const patch = {};
  if (input.title !== undefined) {
    const title = clip(String(input.title || '').trim() || '내 책', 200);
    patch.properties = { title: { title: [{ type: 'text', text: { content: title } }] } };
  }
  if (input.lang !== undefined) {
    const icon = iconForLang(String(input.lang || '').trim().toLowerCase());
    patch.icon = icon ? { type: 'emoji', emoji: icon } : null;
  }
  if (Object.keys(patch).length) {
    const res = await notionFetch(`/pages/${pageId}`, { method: 'PATCH', body: patch });
    if (!res.ok) throw notionFailure(res);
  }

  if (input.text !== undefined) {
    const text = String(input.text || '');
    if (!text.trim()) throw new ZhBooksError('missing_text', '중국어 본문을 먼저 넣어 주세요.');
    await replaceText(pageId, text);
    // 노션은 자식 블록만 바뀌면 페이지의 last_edited_time 을 올려 주지 않습니다.
    // 다른 기기가 '글이 바뀌었다'를 알아채도록 제목을 같은 값으로 한 번 더 저장해 고친 날짜를 올립니다.
    if (input.title === undefined) {
      const touchBody = { properties: { title: { title: [{ type: 'text', text: { content: currentTitle } }] } } };
      const touch = await notionFetch(`/pages/${pageId}`, { method: 'PATCH', body: touchBody });
      if (!touch.ok) {
        // 본문은 이미 저장됐으므로 이 실패는 치명적으로 보지 않습니다.
      }
    }
  }

  invalidateCache();
  return bookFromPage(pageId);
}

/** 책 본문을 새 글로 바꿉니다. 보통은 문단 블록 하나를 그 자리에서 고칩니다. */
async function replaceText(pageId, text) {
  const blocks = await listChildren(pageId);
  const textBlocks = blocks.filter((b) => isTextBlock(b) && !b.archived && !b.in_trash);

  if (textBlocks.length === 1 && textBlocks[0].type === 'paragraph') {
    const res = await notionFetch(`/blocks/${textBlocks[0].id}`, {
      method: 'PATCH',
      body: { paragraph: { rich_text: richTextSegments(text) } },
    });
    if (!res.ok) throw notionFailure(res);
    return;
  }

  for (const block of textBlocks) {
    const res = await notionFetch(`/blocks/${block.id}`, { method: 'DELETE' });
    if (!res.ok && res.status !== 404) throw notionFailure(res);
  }

  const children = paragraphBlocks(text);
  for (let i = 0; i < children.length; i += MAX_BLOCKS_PER_REQUEST) {
    const res = await notionFetch(`/blocks/${pageId}/children`, {
      method: 'PATCH',
      body: { children: children.slice(i, i + MAX_BLOCKS_PER_REQUEST) },
    });
    if (!res.ok) throw notionFailure(res);
  }
}

async function deleteBook(pageId) {
  const id = String(pageId || '').trim();
  if (!id) throw new ZhBooksError('missing_id', '지울 책을 찾지 못했어요.');
  await assertOwnBook(id);
  const res = await notionFetch(`/pages/${id}`, { method: 'PATCH', body: { archived: true } });
  if (!res.ok) throw notionFailure(res);
  invalidateCache();
  return { id };
}

/* ------------------------------------------------------------------ cache */

let listCache = null;

function invalidateCache() {
  listCache = null;
}

async function cachedList(force) {
  const parent = parentId();
  if (!force && listCache && listCache.parent === parent && Date.now() - listCache.at < TTL_MS) {
    return Object.assign({}, listCache.payload, { cached: true });
  }
  const books = await listBooks();
  const payload = {
    ok: true,
    source: 'notion',
    parentId: parent,
    updated: todayInTz(),
    count: books.length,
    books,
  };
  listCache = { parent, at: Date.now(), payload };
  return Object.assign({}, payload, { cached: false });
}

/* ------------------------------------------------------------------- http */

function response(statusCode, payload, extraHeaders) {
  return {
    statusCode,
    headers: Object.assign(
      {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      },
      extraHeaders || {}
    ),
    body: JSON.stringify(payload),
  };
}

function corsHeaders(event) {
  const headers = (event && event.headers) || {};
  const origin = headers.origin || headers.Origin || '';
  const host = headers.host || headers.Host || '';
  if (!origin) return {};
  const allowed = (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  let originHost = '';
  try {
    originHost = new URL(origin).host;
  } catch (e) {
    return {};
  }
  if (originHost === host || allowed.indexOf(origin) >= 0) {
    return {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Methods': 'GET,POST,PATCH,DELETE,OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Max-Age': '86400',
      Vary: 'Origin',
    };
  }
  return {};
}

function readBody(event) {
  if (!event || !event.body) return {};
  const raw = event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString('utf8') : event.body;
  try {
    return JSON.parse(raw);
  } catch (e) {
    throw new ZhBooksError('bad_json', '요청 본문(JSON)을 읽지 못했어요.');
  }
}

function queryOf(event) {
  return (event && event.queryStringParameters) || {};
}

/* --------------------------------------------------------------- handler */

exports.handler = async function handler(event) {
  const method = ((event && event.httpMethod) || 'GET').toUpperCase();
  const cors = corsHeaders(event);

  if (method === 'OPTIONS') {
    return { statusCode: 204, headers: Object.assign({ 'Cache-Control': 'no-store' }, cors), body: '' };
  }

  const hasToken = Boolean(envToken());
  const qs = queryOf(event);

  if (!hasToken) {
    // 토큰이 없으면 앱은 이 기기에 저장된 책을 그대로 씁니다(응답은 정상 형태 유지).
    const payload = {
      ok: true,
      source: 'local',
      count: 0,
      books: [],
      warning: 'NOTION_TOKEN이 없어 노션과 연결하지 못했어요. 이 기기에 저장된 책만 보여 줍니다.',
    };
    if (qs.id) payload.book = null;
    return response(200, payload, cors);
  }

  try {
    if (method === 'GET') {
      if (qs.ping) {
        return response(
          200,
          { ok: true, pong: true, hasToken, parentId: parentId(), timezone: TZ, cached: Boolean(listCache) },
          cors
        );
      }
      if (qs.id) {
        const book = await bookFromPage(String(qs.id).trim());
        return response(200, { ok: true, source: 'notion', book }, cors);
      }
      const payload = await cachedList(Boolean(qs.refresh));
      return response(200, payload, cors);
    }

    if (method === 'POST') {
      const input = readBody(event);
      if (!input || typeof input !== 'object' || Array.isArray(input)) {
        throw new ZhBooksError('bad_body', '저장할 책 내용이 없어요.');
      }
      const book = await createBook(input);
      return response(201, { ok: true, source: 'notion', saved: true, book }, cors);
    }

    if (method === 'PATCH' || method === 'PUT') {
      const input = readBody(event);
      if (!input || typeof input !== 'object' || Array.isArray(input)) {
        throw new ZhBooksError('bad_body', '고칠 책 내용이 없어요.');
      }
      const book = await updateBook(input);
      return response(200, { ok: true, source: 'notion', saved: true, book }, cors);
    }

    if (method === 'DELETE') {
      let id = qs.id || '';
      if (!id) {
        const input = readBody(event);
        id = (input && (input.id || input.pageId)) || '';
      }
      const result = await deleteBook(id);
      return response(200, { ok: true, source: 'notion', deleted: true, id: result.id }, cors);
    }

    return response(405, { ok: false, code: 'method_not_allowed', message: 'GET·POST·PATCH·DELETE만 지원합니다.' }, cors);
  } catch (err) {
    const known = err instanceof ZhBooksError;
    const badRequest = ['bad_body', 'bad_json', 'missing_id', 'missing_text', 'not_own_book', 'not_found'];
    let status = 500;
    if (known && err.code === 'notion_auth') status = 401;
    else if (known && err.code === 'notion_not_found') status = 404;
    else if (known && badRequest.indexOf(err.code) >= 0) status = 400;
    else if (known && err.code === 'notion_rate_limited') status = 429;
    return response(
      status,
      {
        ok: false,
        code: known ? err.code : 'server_error',
        message: known ? err.message : '중국어 책을 처리하는 중 문제가 생겼어요.',
        detail: known ? err.detail : String(err && err.message),
      },
      cors
    );
  }
};

/* 테스트에서 쓰는 내부 함수 */
exports._internal = {
  splitSegments,
  richTextSegments,
  paragraphBlocks,
  readBookText,
  listBooks,
  createBook,
  updateBook,
  deleteBook,
  replaceText,
  assertOwnBook,
  bookFromPage,
  plainText,
  blockText,
  isTextBlock,
  iconForLang,
  langOfPage,
  listChildren,
  parentId,
  ZhBooksError,
  SEGMENT_CHARS,
  MAX_SEGMENTS,
  resetCache: invalidateCache,
};
