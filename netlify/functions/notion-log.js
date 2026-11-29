/**
 * netlify/functions/notion-log.js
 *
 * 은서 독서 기록 ↔ 노션 DB 연결 함수
 *   GET  /.netlify/functions/notion-log?limit=40   → 최근 기록 조회
 *   POST /.netlify/functions/notion-log            → 새 기록 1건 저장
 *
 * 필요한 환경변수 (Netlify > Site settings > Environment variables)
 *   NOTION_TOKEN        노션 Integration 토큰 (필수)
 *   NOTION_DATABASE_ID  기록 DB id (선택, 기본값은 은서 DB)
 *   ALLOWED_ORIGINS     (선택) 다른 도메인에서 이 함수를 부를 때 허용할 origin, 쉼표 구분
 *
 * 노션 API 버전은 2022-06-28(레거시 데이터베이스)을 먼저 쓰고,
 * 그 응답이 막히면 2025-09-03(data source) 방식으로 자동 전환합니다.
 * 의존성 없음 (Netlify의 Node 18+ 내장 fetch 사용).
 */

'use strict';

const API_BASE = 'https://api.notion.com/v1';
const V_LEGACY = '2022-06-28';
const V_DATA_SOURCE = '2025-09-03';
const TTL_MS = 5 * 60 * 1000;

const DEFAULT_DATABASE_ID = '422b91ef-12f0-8086-94fb-efddc4a764ce';
const TZ = process.env.NOTION_TZ || 'Asia/Shanghai';

/** 노션 컬럼 이름 후보 (한글 우선, 영문 별칭 허용) */
const FIELDS = [
  { key: 'title', names: ['이름', '제목', '책 제목', 'Name', 'Title'] },
  { key: 'language', names: ['언어', 'Language'] },
  { key: 'type', names: ['유형', '종류', 'Type'] },
  { key: 'date', names: ['날짜', '읽은 날짜', 'Date'] },
  { key: 'level', names: ['난이도', 'Level'] },
  { key: 'activity', names: ['활동', 'Activity'] },
  { key: 'review', names: ['독후감', '한 줄 독후감', 'Review', '메모'] },
  { key: 'isbn', names: ['ISBN', 'Isbn'] },
];

class NotionError extends Error {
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

function databaseId() {
  return (process.env.NOTION_DATABASE_ID || DEFAULT_DATABASE_ID).trim();
}

function todayInTz() {
  // en-CA 는 YYYY-MM-DD 형식으로 나옵니다.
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
  return s.length > limit ? s.slice(0, limit - 1) + '…' : s;
}

function plainText(richArray) {
  if (!Array.isArray(richArray)) return '';
  return richArray.map((t) => t.plain_text || (t.text && t.text.content) || '').join('');
}

function richText(str) {
  if (!str) return [];
  return [{ type: 'text', text: { content: clip(str) } }];
}

function selectOptions(prop) {
  if (!prop) return [];
  if (prop.select && Array.isArray(prop.select.options)) return prop.select.options;
  if (prop.multi_select && Array.isArray(prop.multi_select.options)) return prop.multi_select.options;
  if (Array.isArray(prop.options)) return prop.options;
  return [];
}

function findColumn(schema, names) {
  if (!schema) return null;
  for (const name of names) {
    if (schema[name]) return name;
  }
  const lower = Object.keys(schema).map((k) => [k.toLowerCase(), k]);
  for (const name of names) {
    const hit = lower.find(([l]) => l === name.toLowerCase());
    if (hit) return hit[1];
  }
  return null;
}

function readProperty(prop) {
  if (!prop) return '';
  switch (prop.type) {
    case 'title':
      return plainText(prop.title);
    case 'rich_text':
      return plainText(prop.rich_text);
    case 'select':
      return prop.select ? prop.select.name : '';
    case 'multi_select':
      return (prop.multi_select || []).map((o) => o.name).join(', ');
    case 'date':
      return prop.date ? prop.date.start || '' : '';
    case 'number':
      return prop.number == null ? '' : String(prop.number);
    case 'url':
      return prop.url || '';
    case 'formula':
      return prop.formula ? String(prop.formula.string || prop.formula.number || '') : '';
    default:
      return '';
  }
}

function errorBody(res) {
  if (!res || !res.json) return null;
  return {
    code: res.json.code || null,
    message: res.json.message || null,
  };
}

function notionFailure(res) {
  const err = errorBody(res);
  const detail = err ? `${err.code || ''} ${err.message || ''}`.trim() : clip(res.text || '', 300);
  if (res.status === 401 || res.status === 403) {
    return new NotionError(
      'notion_auth',
      '노션 토큰이 올바르지 않거나 권한이 없어요. Netlify 환경변수 NOTION_TOKEN을 다시 확인해 주세요.',
      detail
    );
  }
  if (res.status === 404) {
    return new NotionError(
      'notion_not_found',
      '노션 데이터베이스를 찾을 수 없어요. NOTION_DATABASE_ID가 맞는지, DB를 Integration에 연결(⋯ → Connections)했는지 확인해 주세요.',
      detail
    );
  }
  return new NotionError('notion_error', '노션 요청이 실패했어요.', `${res.status} ${detail}`);
}

/* ------------------------------------------------------------------ notion */

async function notionFetch(path, options) {
  const opts = options || {};
  const token = envToken();
  const headers = {
    Authorization: `Bearer ${token}`,
    'Notion-Version': opts.version || V_LEGACY,
    'Content-Type': 'application/json',
  };
  const init = { method: opts.method || 'GET', headers };
  if (opts.body !== undefined) init.body = JSON.stringify(opts.body);

  let res;
  try {
    res = await fetch(`${API_BASE}${path}`, init);
  } catch (e) {
    throw new NotionError('notion_network', '노션 서버에 연결하지 못했어요. 잠시 뒤 다시 시도해 주세요.', String(e && e.message));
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

let targetCache = null;

async function resolveTarget(force) {
  if (!force && targetCache && Date.now() - targetCache.at < TTL_MS) return targetCache;

  // 1) 레거시 데이터베이스 API (2022-06-28)
  const legacy = await notionFetch(`/databases/${databaseId()}`, { version: V_LEGACY });
  if (legacy.ok && legacy.json && legacy.json.properties && Object.keys(legacy.json.properties).length) {
    targetCache = {
      mode: 'database',
      dbId: databaseId(),
      dsId: null,
      title: plainText(legacy.json.title),
      schema: legacy.json.properties,
      at: Date.now(),
    };
    return targetCache;
  }

  // 2) 데이터 소스 API (2025-09-03)
  const db = await notionFetch(`/databases/${databaseId()}`, { version: V_DATA_SOURCE });
  if (db.ok && db.json && Array.isArray(db.json.data_sources) && db.json.data_sources.length) {
    const first = db.json.data_sources[0];
    const ds = await notionFetch(`/data_sources/${first.id}`, { version: V_DATA_SOURCE });
    const schema = (ds.ok && ds.json && ds.json.properties) || first.properties || {};
    targetCache = {
      mode: 'data_source',
      dbId: databaseId(),
      dsId: first.id,
      title: (ds.ok && ds.json && plainText(ds.json.title)) || first.name || '',
      schema,
      at: Date.now(),
    };
    return targetCache;
  }

  if (legacy.status === 401 || legacy.status === 403) throw notionFailure(legacy);
  if (db.status === 401 || db.status === 403) throw notionFailure(db);
  if (legacy.status === 404 || db.status === 404) throw notionFailure({ status: 404, json: db.json || legacy.json, text: db.text || legacy.text });
  throw new NotionError(
    'notion_schema_unreadable',
    '노션 DB 구조를 읽지 못했어요. DB를 Integration에 연결했는지 확인해 주세요.',
    clip(db.text || legacy.text || '', 300)
  );
}

function queryPath(target) {
  return target.mode === 'data_source' ? `/data_sources/${target.dsId}/query` : `/databases/${target.dbId}/query`;
}

function writeVersion(target) {
  return target.mode === 'data_source' ? V_DATA_SOURCE : V_LEGACY;
}

/* ------------------------------------------------------- properties build */

function normalizeDate(value) {
  const v = String(value || '').trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (m) {
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    const probe = new Date(Date.UTC(y, mo - 1, d));
    if (probe.getUTCFullYear() === y && probe.getUTCMonth() === mo - 1 && probe.getUTCDate() === d) return v;
    return todayInTz();
  }
  const parsed = new Date(v);
  if (!Number.isNaN(parsed.getTime())) {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: TZ,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(parsed);
  }
  return todayInTz();
}

function propertyValue(type, value) {
  const str = value == null ? '' : String(value).trim();
  switch (type) {
    case 'title':
      return { title: richText(str || '제목 없음') };
    case 'rich_text':
      return { rich_text: richText(str) };
    case 'select':
      return { select: str ? { name: clip(str, 100) } : null };
    case 'multi_select':
      return { multi_select: str ? [{ name: clip(str, 100) }] : [] };
    case 'date':
      return { date: { start: normalizeDate(str || todayInTz()) } };
    case 'number': {
      const num = Number(str.replace(/[^\d.-]/g, ''));
      return { number: Number.isFinite(num) && str !== '' ? num : null };
    }
    case 'url':
      return { url: /^https?:\/\//.test(str) ? str : null };
    default:
      // 지원하지 않는 타입은 건드리지 않습니다.
      return null;
  }
}

function buildProperties(schema, input, opts) {
  const options = opts || {};
  const properties = {};
  const used = {};
  const warnings = [];
  const missing = [];

  FIELDS.forEach((field) => {
    const column = findColumn(schema, field.names);
    if (column) used[field.key] = column;
  });

  if (!used.title) {
    throw new NotionError(
      'notion_missing_title',
      "'이름' 제목 컬럼을 찾지 못했어요. 노션 DB에 '이름'(Title) 컬럼이 있는지 확인해 주세요."
    );
  }

  const values = {
    title: input.title || input['이름'] || input.name || '제목 없음',
    language: input.language || input['언어'] || '',
    type: input.type || input['유형'] || '',
    date: input.date || input['날짜'] || todayInTz(),
    level: input.level || input['난이도'] || '',
    activity: input.activity || input['활동'] || '',
    review: input.review || input['독후감'] || '',
    isbn: input.isbn || input['ISBN'] || '',
  };

  Object.keys(values).forEach((key) => {
    const column = used[key];
    if (!column) {
      if (key !== 'title') missing.push(FIELDS.find((f) => f.key === key));
      return;
    }
    const type = schema[column] && schema[column].type;
    if (!type) return;
    if (options.skipSelects && (type === 'select' || type === 'multi_select')) return;
    const value = propertyValue(type, values[key]);
    if (value) properties[column] = value;
  });

  missing.forEach((field) => {
    warnings.push(`노션 DB에 '${field.names[0]}' 컬럼이 없어 그 값은 저장되지 않았어요.`);
  });

  return { properties, warnings, used, values };
}

/** 비어 있는 select 옵션을 채워 넣습니다 (실패해도 저장은 계속 진행). */
async function ensureSelectOptions(target, built) {
  const updates = {};
  ['language', 'type', 'activity'].forEach((key) => {
    const column = built.used[key];
    if (!column) return;
    const prop = target.schema[column];
    if (!prop || (prop.type !== 'select' && prop.type !== 'multi_select')) return;
    const value = built.values[key];
    if (!value) return;
    const opts = selectOptions(prop);
    if (opts.some((o) => o.name === value)) return;
    const nextOptions = opts.map((o) => ({ name: o.name }));
    if (!nextOptions.some((o) => o.name === value)) nextOptions.push({ name: value });
    updates[column] = { [prop.type]: { options: nextOptions } };
  });

  if (!Object.keys(updates).length) return { ok: true, added: [] };

  const path = target.mode === 'data_source' ? `/data_sources/${target.dsId}` : `/databases/${target.dbId}`;
  const res = await notionFetch(path, { method: 'PATCH', body: { properties: updates }, version: writeVersion(target) });
  if (!res.ok) {
    return {
      ok: false,
      added: [],
      message: '노션 select 옵션을 자동으로 추가하지 못했어요. 노션 DB의 언어·유형·활동 컬럼에 옵션을 직접 추가해 주세요.',
      detail: errorBody(res),
    };
  }
  // 캐시 스키마에 새 옵션 반영
  Object.keys(updates).forEach((column) => {
    const prop = target.schema[column];
    const type = prop.type;
    const holder = prop[type] && typeof prop[type] === 'object' ? prop[type] : null;
    if (holder) {
      if (!Array.isArray(holder.options)) holder.options = [];
      updates[column][type].options.forEach((o) => holder.options.push(o));
    }
  });
  return { ok: true, added: Object.keys(updates) };
}

/* ------------------------------------------------------------------ http */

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
  const headers = event && event.headers ? event.headers : {};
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
      'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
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
    throw new NotionError('bad_json', '요청 본문(JSON)을 읽지 못했어요.');
  }
}

function toClientRecord(page, schema) {
  const props = page.properties || {};
  const pick = (names) => {
    const column = findColumn(schema, names) || findColumn(props, names);
    if (!column) return '';
    return readProperty(props[column]);
  };
  return {
    id: page.id,
    title: pick(['이름', '제목', '책 제목', 'Name', 'Title']),
    language: pick(['언어', 'Language']),
    type: pick(['유형', '종류', 'Type']),
    date: pick(['날짜', '읽은 날짜', 'Date']),
    level: pick(['난이도', 'Level']),
    activity: pick(['활동', 'Activity']),
    review: pick(['독후감', '한 줄 독후감', 'Review', '메모']),
    isbn: pick(['ISBN', 'Isbn']),
    createdTime: page.created_time || '',
    url: page.url || '',
  };
}

/* --------------------------------------------------------------- handlers */

async function handleGet(event) {
  const target = await resolveTarget();
  const qs = (event && event.queryStringParameters) || {};
  const limit = Math.max(1, Math.min(100, Number(qs.limit) || 40));

  const dateColumn = findColumn(target.schema, ['날짜', '읽은 날짜', 'Date']);
  const sorts =
    dateColumn && target.schema[dateColumn] && target.schema[dateColumn].type === 'date'
      ? [{ property: dateColumn, direction: 'descending' }]
      : [{ timestamp: 'created_time', direction: 'descending' }];

  const res = await notionFetch(queryPath(target), {
    method: 'POST',
    body: { page_size: limit, sorts },
    version: writeVersion(target),
  });
  if (!res.ok) throw notionFailure(res);

  const schema = target.schema;
  const missingColumns = FIELDS.filter((f) => !findColumn(schema, f.names)).map((f) => f.names[0]);
  const records = (res.json.results || [])
    .filter((p) => p && !p.archived)
    .map((p) => toClientRecord(p, schema));

  return response(200, {
    ok: true,
    demo: false,
    source: 'notion',
    mode: target.mode,
    databaseTitle: target.title,
    columns: Object.keys(schema),
    missingColumns,
    count: records.length,
    records,
  });
}

async function handlePost(event) {
  const input = readBody(event);
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new NotionError('bad_body', '저장할 기록 내용이 없어요.');
  }
  const title = input.title || input['이름'] || input.name;
  if (!title || !String(title).trim()) {
    throw new NotionError('missing_title', '책이나 영상 제목을 먼저 적어 주세요.');
  }

  const target = await resolveTarget();
  const built = buildProperties(target.schema, input);
  const warnings = built.warnings.slice();

  const selectState = await ensureSelectOptions(target, built);
  if (!selectState.ok) warnings.push(selectState.message);

  const parent =
    target.mode === 'data_source'
      ? { type: 'data_source_id', data_source_id: target.dsId }
      : { database_id: target.dbId };

  let res = await notionFetch('/pages', {
    method: 'POST',
    body: { parent, properties: built.properties },
    version: writeVersion(target),
  });

  if (!res.ok && res.status === 400) {
    // select 값 때문에 거절되면 select 를 빼고 한 번 더 시도합니다.
    const retryBuilt = buildProperties(target.schema, input, { skipSelects: true });
    const retry = await notionFetch('/pages', {
      method: 'POST',
      body: { parent, properties: retryBuilt.properties },
      version: writeVersion(target),
    });
    if (retry.ok) {
      warnings.push('노션 select 옵션(언어·유형·활동)을 저장하지 못해 나머지만 기록했어요. 노션 컬럼에 옵션을 추가해 주세요.');
      res = retry;
    }
  }

  if (!res.ok) throw notionFailure(res);

  const record = toClientRecord(res.json, target.schema);
  return response(res.status === 200 ? 200 : 201, {
    ok: true,
    saved: true,
    source: 'notion',
    record,
    warnings,
    missingColumns: FIELDS.filter((f) => !findColumn(target.schema, f.names)).map((f) => f.names[0]),
  });
}

function demoGet(event) {
  return response(200, {
    ok: true,
    demo: true,
    source: 'local',
    mode: 'demo',
    count: 0,
    records: [],
    message:
      'NOTION_TOKEN이 설정되지 않아 데모 모드로 동작합니다. 기록은 이 브라우저(localStorage)에 저장돼요.',
  });
}

function demoPost(event) {
  return response(200, {
    ok: true,
    demo: true,
    saved: false,
    source: 'local',
    message: 'NOTION_TOKEN이 없어 노션에는 저장하지 않고, 브라우저 저장소에만 남겼어요.',
  });
}

exports.handler = async function handler(event) {
  const method = ((event && event.httpMethod) || 'GET').toUpperCase();
  const cors = corsHeaders(event);

  if (method === 'OPTIONS') {
    return { statusCode: 204, headers: Object.assign({ 'Cache-Control': 'no-store' }, cors), body: '' };
  }

  const hasToken = Boolean(envToken());

  try {
    if (method === 'GET') {
      const qs = (event && event.queryStringParameters) || {};
      if (qs.ping) {
        return response(200, {
          ok: true,
          pong: true,
          hasToken,
          databaseId: databaseId(),
          timezone: TZ,
          demo: !hasToken,
        }, cors);
      }
      if (!hasToken) return response(200, JSON.parse(demoGet(event).body), cors);
      const result = await handleGet(event);
      result.headers = Object.assign(result.headers, cors);
      return result;
    }

    if (method === 'POST') {
      if (!hasToken) {
        const demo = JSON.parse(demoPost(event).body);
        demo.draft = readBodyOrEmpty(event);
        return response(200, demo, cors);
      }
      const result = await handlePost(event);
      result.headers = Object.assign(result.headers, cors);
      return result;
    }

    return response(405, { ok: false, code: 'method_not_allowed', message: 'GET 또는 POST만 지원합니다.' }, cors);
  } catch (err) {
    const isNotion = err instanceof NotionError;
    const badRequestCodes = ['bad_body', 'bad_json', 'missing_title', 'notion_missing_title'];
    let status = 500;
    if (isNotion && err.code === 'notion_auth') status = 401;
    else if (isNotion && badRequestCodes.indexOf(err.code) >= 0) status = 400;
    return response(
      status,
      {
        ok: false,
        code: isNotion ? err.code : 'server_error',
        message: isNotion ? err.message : '기록을 처리하는 중 문제가 생겼어요.',
        detail: isNotion ? err.detail : String(err && err.message),
      },
      cors
    );
  }
};

function readBodyOrEmpty(event) {
  try {
    return readBody(event);
  } catch (e) {
    return {};
  }
}

/* 테스트에서 쓰는 내부 함수 */
exports._internal = {
  buildProperties,
  normalizeDate,
  readProperty,
  findColumn,
  toClientRecord,
  selectOptions,
  todayInTz,
  NotionError,
  resetCache: () => {
    targetCache = null;
  },
};
