/**
 * netlify/functions/library.js
 *
 * 은서의 다국어 놀이터 — 자료(library)를 노션에서 실시간으로 읽어 오는 함수
 *   GET  /.netlify/functions/library         → 앱이 쓰는 자료 JSON (items·platforms·roadmap …)
 *   GET  /.netlify/functions/library?ping=1  → 연결 점검
 *
 * 원리
 *   노션 페이지(기본 422b91ef-12f0-816a… 자료 목록)의 표(table) 블록을 읽어
 *   행을 자료 항목으로 변환합니다. 표의 머리글 이름으로 열을 찾기 때문에
 *   열 순서를 바꾸거나 열을 추가해도 동작합니다.
 *
 *   표 종류는 머리글로 판별합니다.
 *     ① 자료 표   : 제목 + 유형 + 언어  → items ('단계'가 Step 1~4면 tier 로 변환)
 *     ② 사이트 표 : 사이트 + 언어       → platforms
 *     ③ 작품 표   : 사이트 + 작품       → platforms[].picks
 *     ④ 말하기 문장 표 : 언어 + 단계 + 문장 → speaking (4개 언어 × Step 1~4 학교 문장)
 *     ⑤ 코스 할 일 표  : 언어 + 단계 + 할 일 → courseTasks (4개 언어 × Step 1~4)
 *     ⑥ 학교 문장 표 : 상황 + 중국어 + 병음 + 한국어 → chineseSentences (예전 표)
 *     ⑦ 기초 단어 표 : 주제 + 프랑스어 + 한국어      → frenchWords   (예전 표)
 *   그 밖의 표(단계 기준표 등)는 조용히 무시합니다.
 *
 * 필요한 환경변수 (Netlify > Site settings > Environment variables)
 *   NOTION_TOKEN       노션 Integration 토큰 (notion-log.js와 같은 값)
 *   NOTION_LIBRARY_ID  자료 페이지 id (선택, 기본값은 은서 자료 목록 페이지)
 *   ALLOWED_ORIGINS    (선택) 다른 도메인 허용 origin, 쉼표 구분
 *
 * 안전장치
 *   토큰이 없거나 노션 조회에 실패하거나, 읽어 온 자료가 10개 미만이면
 *   사이트에 함께 배포된 public/data/library.json 으로 자동 대체합니다.
 *   (앱은 항상 자료를 받습니다. 응답의 source / warning 으로 상태를 알 수 있어요.)
 *
 * 의존성 없음 (Netlify의 Node 18+ 내장 fetch 사용).
 */

'use strict';

const BASE = require('../../public/data/library.json');

const API_BASE = 'https://api.notion.com/v1';
const NOTION_VERSION = '2022-06-28';
const TTL_MS = 5 * 60 * 1000;
const DEFAULT_LIBRARY_ID = '422b91ef-12f0-816f-a00f-febc924bff30';
const TZ = process.env.NOTION_TZ || 'Asia/Shanghai';

/** 읽어 온 자료가 이보다 적으면 페이지를 잘못 읽은 것으로 보고 JSON으로 대체합니다. */
const MIN_ITEMS = 10;
/** 한 번의 요청에서 살펴볼 블록 요청 수 상한 (폭주 방지) */
const MAX_FETCHES = 70;

const LANG_NAMES = {
  영어: 'en',
  english: 'en',
  en: 'en',
  한글: 'ko',
  한국어: 'ko',
  korean: 'ko',
  ko: 'ko',
  중국어: 'zh',
  중국: 'zh',
  chinese: 'zh',
  mandarin: 'zh',
  zh: 'zh',
  프랑스어: 'fr',
  불어: 'fr',
  french: 'fr',
  fr: 'fr',
};

/** 자료 표의 열 이름 후보 (공백·기호를 지우고 비교합니다) */
const ITEM_COLUMNS = {
  title: ['제목', '이름', '책제목', 'title', 'name'],
  type: ['유형', '종류', 'type'],
  lang: ['언어', 'language'],
  stage: ['단계', 'stage', '레벨단계', 'step'],
  level: ['난이도', '레벨', '지수', 'level', 'arlexile', '공인기준', '기준'],
  subtitle: ['저자채널', '저자출판', '저자', '채널', '부제', '저자·출판', '저자·채널', 'subtitle', 'author', 'channel'],
  note: ['메모', '비고', '포인트', '설명', 'note'],
  tip: ['팁', '활용팁', 'tip'],
  url: ['재생링크', '읽기링크', '바로보기', '링크', 'url', 'play'],
  readAloud: ['낭독링크', '낭독', 'readaloud'],
  /** Open Library '도서관에서 찾기' — 실제 대출·열람이 확인된 책에만 채웁니다. */
  library: ['도서관링크', '도서관에서찾기', 'openlibrary', 'librarylink'],
  bilibili: ['빌리빌리', '빌리빌리직링크', 'bilibili'],
  searchQ: ['검색어', '검색', 'search'],
};

const SITE_COLUMNS = {
  name: ['사이트', '이름', 'site', 'name'],
  lang: ['언어', 'language'],
  url: ['링크', '주소', 'url', 'link'],
  what: ['무엇을주나', '무엇', '제공', 'what'],
  ages: ['대상', '나이', '연령', 'ages'],
  tip: ['팁', '활용팁', 'tip'],
};

const PICK_COLUMNS = {
  site: ['사이트', 'site'],
  name: ['작품', '작품명', '제목', 'name', 'title'],
  url: ['링크', '주소', 'url', 'link'],
  note: ['메모', '비고', 'note'],
};

/** 말하기 카드 문장 표 — 네 언어를 Step 1~4로 나눠 담습니다 */
const SPEAKING_COLUMNS = {
  no: ['번호', '순번', 'no'],
  lang: ['언어', 'language'],
  stage: ['단계', 'stage', '레벨단계', 'step'],
  situation: ['상황', '때', '장면', 'situation'],
  text: ['문장', '표현', '말', '문장표현', 'sentence', 'text'],
  reading: ['발음', '병음', '읽는법', '한글발음', 'reading', 'pronunciation'],
  ko: ['한국어뜻', '뜻', '한국어', '우리말', 'meaning', 'korean'],
  tip: ['팁', '영어표현', '힌트', 'tip', 'note'],
};

/** 스텝별 오늘의 코스 할 일 표 */
const COURSE_COLUMNS = {
  no: ['번호', '순번', 'no'],
  lang: ['언어', 'language'],
  stage: ['단계', 'stage', '레벨단계', 'step'],
  task: ['할일', '미션', '과제', '오늘의할일', 'task', 'todo'],
  hint: ['힌트', '팁', '설명', 'hint', 'tip'],
};

/** 학교에서 쓰는 중국어 문장 표 */
const SENTENCE_COLUMNS = {
  no: ['번호', '순번', 'no'],
  situation: ['상황', '때', '장면', 'situation'],
  zh: ['중국어간체', '중국어', '간체', '중국어문장', 'chinese'],
  pinyin: ['병음', 'pinyin'],
  ko: ['한국어뜻', '뜻', '한국어', '우리말', 'meaning', 'korean'],
};

/** 프랑스어 기초 발음·단어 표 */
const WORD_COLUMNS = {
  no: ['번호', '순번', 'no'],
  topic: ['주제', '분류', 'topic'],
  fr: ['프랑스어', '불어', '단어', 'french'],
  reading: ['쉬운한글발음', '한글발음', '발음', '읽는법', 'reading'],
  ko: ['한국어뜻', '뜻', '한국어', '우리말', 'meaning', 'korean'],
};

/** 무료로 바로 읽을 수 있는 사이트 (앱의 '무료' 배지 판단) */
const FREE_HOSTS = [
  'storylineonline.net',
  'storynory.com',
  'freekidsbooks.org',
  'storybookscanada.ca',
  'globalstorybooks.net',
  'pagineapp.com',
  'bbchinese.com',
  'iletaitunehistoire.com',
  'storyweaver.org.in',
  'uniteforliteracy.com',
  'oxfordowl.co.uk',
  'storyberries.com',
];

class LibraryError extends Error {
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

function libraryId() {
  return (process.env.NOTION_LIBRARY_ID || DEFAULT_LIBRARY_ID).trim();
}

function todayInTz() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function normalizeKey(text) {
  return String(text == null ? '' : text)
    .replace(/[\s\u00a0]+/g, '')
    .replace(/[()\[\]{}:·・/\\]/g, '')
    .replace(/[*_`]/g, '')
    .toLowerCase();
}

function cellText(cell) {
  if (!Array.isArray(cell)) return '';
  return cell
    .map((rt) => {
      if (!rt) return '';
      if (typeof rt === 'string') return rt;
      return rt.plain_text || (rt.text && rt.text.content) || '';
    })
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
}

const MD_LINK = /\[([^\]]*)\]\((https?:\/\/[^)\s]+)\)/;

function cellUrl(cell) {
  if (!Array.isArray(cell)) return '';
  for (const rt of cell) {
    if (!rt) continue;
    const href = rt.href || (rt.text && rt.text.link && rt.text.link.url);
    if (href) return String(href).trim();
  }
  const text = cellText(cell);
  const linked = MD_LINK.exec(text);
  if (linked) return linked[2];
  return /^https?:\/\//i.test(text) ? text : '';
}

/** 링크 셀의 사람이 읽는 글자. 링크가 풀린 채로 저장된 경우([이름](주소))에도 이름만 남깁니다. */
function cellLabel(cell) {
  const text = cellText(cell);
  const linked = MD_LINK.exec(text);
  return linked ? linked[1].trim() : text;
}

function isUrl(value) {
  return /^https?:\/\//i.test(String(value || ''));
}

function hostOf(url) {
  const m = /^https?:\/\/([^/?#]+)/i.exec(String(url || ''));
  return m ? m[1].toLowerCase().replace(/^www\./, '') : '';
}

function searchUrl(kind, query) {
  const q = String(query || '').trim();
  if (!q) return '';
  if (kind === 'bilibili') return 'https://search.bilibili.com/all?keyword=' + encodeURIComponent(q);
  return 'https://www.youtube.com/results?search_query=' + encodeURIComponent(q);
}

function openLibraryUrl(title) {
  const q = String(title || '').trim();
  if (!q) return '';
  return 'https://openlibrary.org/search?q=' + encodeURIComponent(q) + '&mode=everything';
}

/* ------------------------------------------------------------ tables */

function tableRows(block, rows) {
  const width = Number(block && block.table && block.table.table_width) || 0;
  const matrix = (rows || [])
    .filter((r) => r && r.type === 'table_row' && r.table_row && Array.isArray(r.table_row.cells))
    .map((r) => r.table_row.cells);
  return { width, matrix };
}

function headerMap(headerCells) {
  const map = {};
  headerCells.forEach((cell, index) => {
    const key = normalizeKey(cellText(cell));
    if (!key) return;
    if (map[key] === undefined) map[key] = index;
  });
  return map;
}

function pickIndex(map, names) {
  for (const name of names) {
    const key = normalizeKey(name);
    if (map[key] !== undefined) return map[key];
  }
  return -1;
}

function columnIndexes(map, spec) {
  const out = {};
  Object.keys(spec).forEach((field) => {
    out[field] = pickIndex(map, spec[field]);
  });
  return out;
}

function hasAll(indexes, fields) {
  return fields.every((f) => indexes[f] >= 0);
}

function tableKind(headerCells) {
  const map = headerMap(headerCells);
  const speaking = columnIndexes(map, SPEAKING_COLUMNS);
  if (hasAll(speaking, ['lang', 'stage', 'text']) && (speaking.ko >= 0 || speaking.tip >= 0)) {
    return { kind: 'speaking', indexes: speaking };
  }
  const course = columnIndexes(map, COURSE_COLUMNS);
  if (hasAll(course, ['lang', 'stage', 'task'])) return { kind: 'course', indexes: course };
  const sentences = columnIndexes(map, SENTENCE_COLUMNS);
  if (hasAll(sentences, ['situation', 'zh', 'pinyin', 'ko'])) return { kind: 'sentences', indexes: sentences };
  const words = columnIndexes(map, WORD_COLUMNS);
  if (hasAll(words, ['topic', 'fr', 'ko'])) return { kind: 'words', indexes: words };
  const items = columnIndexes(map, ITEM_COLUMNS);
  if (hasAll(items, ['title', 'type', 'lang'])) return { kind: 'items', indexes: items };
  const picks = columnIndexes(map, PICK_COLUMNS);
  if (hasAll(picks, ['site', 'name'])) return { kind: 'picks', indexes: picks };
  const sites = columnIndexes(map, SITE_COLUMNS);
  if (hasAll(sites, ['name', 'lang'])) return { kind: 'sites', indexes: sites };
  return { kind: 'other', indexes: null };
}

function cellAt(row, index) {
  if (index === undefined || index < 0) return [];
  const cell = row[index];
  return Array.isArray(cell) ? cell : [];
}

/* ------------------------------------------------------------ item build */

function typeCode(value) {
  const text = normalizeKey(value);
  if (/영상|video|동영상/.test(String(value || '')) || text === 'video') return 'video';
  if (/책|book|도서/.test(String(value || ''))) return 'book';
  return '';
}

/** '단계' 셀(예: 'Step 3')에서 1~4 숫자를 꺼냅니다. 아이 맞춤 레벨 필터가 이 값을 씁니다. */
function tierOf(value) {
  const m = /step\s*([1-4])/i.exec(String(value || ''));
  return m ? Number(m[1]) : 0;
}

function langCode(value) {
  const raw = String(value || '').trim();
  const key = raw.toLowerCase();
  return LANG_NAMES[raw] || LANG_NAMES[key] || '';
}

function buildItem(fields, context) {
  const lang = langCode(fields.lang);
  const type = typeCode(fields.type);
  const title = String(fields.title || '').trim();
  if (!lang || !type || !title) return null;

  const counter = context.counter;
  const key = lang + ':' + type;
  counter[key] = (counter[key] || 0) + 1;
  const id = lang + '-' + (type === 'book' ? 'b' : 'v') + '-' + counter[key];

  const mediaLabel =
    type === 'video'
      ? fields.urlLabel || ''
      : fields.readAloudLabel || fields.urlLabel || '';
  const bilibiliNote = fields.bilibiliLabel || '';

  const item = {
    id,
    lang,
    type,
    title,
    subtitle: String(fields.subtitle || '').trim(),
    stage: String(fields.stage || '').trim(),
    tier: tierOf(fields.stage),
    level: String(fields.level || '').trim(),
    note: String(fields.note || '').trim(),
    tip: String(fields.tip || '').trim(),
    url: '',
    site: '',
    searchQ: String(fields.searchQ || '').trim() || title,
  };

  if (type === 'video') {
    item.url = fields.url || '';
    item.site = item.url ? (hostOf(item.url) === 'youtu.be' ? 'YouTube' : hostOf(item.url)) : '';
  } else {
    item.url = fields.url || '';
    item.readAloudUrl = fields.readAloudUrl || '';
    // '도서관에서 찾기'는 제목만으로 만들지 않습니다. Open Library Search API로
    // 실제 대출·열람 가능한 판본이 확인된 책만 표의 '도서관 링크' 열에 적혀 있고,
    // 그 값이 있을 때만 버튼이 생깁니다(검색 결과 0건·다른 책만 나오는 경우 방지).
    const libraryUrl = fields.libraryUrl || '';
    if (lang !== 'ko' && libraryUrl) {
      item.readUrl = libraryUrl;
      item.readLabel =
        fields.libraryLabel && !isUrl(fields.libraryLabel) ? fields.libraryLabel : '도서관에서 찾기';
    }
    item.free = Boolean(item.url && FREE_HOSTS.indexOf(hostOf(item.url)) >= 0);
    item.site = item.url ? hostOf(item.url) : '';
  }

  if (mediaLabel && !isUrl(mediaLabel)) item.sourceLabel = mediaLabel;

  if (fields.bilibiliUrl) {
    item.bilibiliDirect = fields.bilibiliUrl;
    item.bilibili = true;
    if (bilibiliNote && !isUrl(bilibiliNote)) item.bilibiliDirectNote = bilibiliNote;
  } else if (lang === 'zh' && !/bilibili\.com\/video/.test(item.url || '')) {
    // 이미 빌리빌리 영상 직링크를 첫 버튼으로 쓰는 항목에는 검색 버튼을 또 달지 않습니다.
    item.bilibiliUrl = searchUrl('bilibili', item.searchQ);
  }

  return item;
}

/* ---------------------------------------------------------- parse blocks */

function mergePlatforms(sites, picks, base) {
  if (!sites.length) return base;
  const byName = {};
  sites.forEach((site) => {
    byName[normalizeKey(site.name)] = site;
    site.picks = [];
  });
  picks.forEach((pick) => {
    const site = byName[normalizeKey(pick.site)];
    if (!site) return;
    site.picks.push({ name: pick.name, url: pick.url, note: pick.note });
  });
  return sites;
}

/**
 * 페이지 블록 트리에서 자료·사이트·작품 표를 찾아 앱 데이터로 바꿉니다.
 * blocks: [{ block: {type:'table', table:{table_width, has_column_header}, has_children}, rows:[...] }, …]
 */
function parseTables(tables, base) {
  const data = base || BASE;
  const items = [];
  const sites = [];
  const picks = [];
  const sentences = [];
  const words = [];
  const speaking = [];
  const courseTasks = [];
  const counter = {};
  const warnings = [];
  const kinds = { items: 0, sites: 0, picks: 0, speaking: 0, course: 0, sentences: 0, words: 0, other: 0 };

  (tables || []).forEach((entry) => {
    const { matrix } = tableRows(entry.block, entry.rows);
    if (!matrix.length) return;
    const kind = tableKind(matrix[0]);
    kinds[kind.kind] = (kinds[kind.kind] || 0) + 1;
    if (kind.kind === 'other') return;
    const body = matrix.slice(1);
    if (kind.kind === 'items') {
      const idx = kind.indexes;
      body.forEach((row) => {
        if (!row || !row.length) return;
        const linkCell = cellAt(row, idx.url);
        const readAloudCell = cellAt(row, idx.readAloud);
        const libraryCell = cellAt(row, idx.library);
        const bilibiliCell = cellAt(row, idx.bilibili);
        const item = buildItem(
          {
            title: cellText(cellAt(row, idx.title)),
            type: cellText(cellAt(row, idx.type)),
            lang: cellText(cellAt(row, idx.lang)),
            stage: cellText(cellAt(row, idx.stage)),
            level: cellText(cellAt(row, idx.level)),
            subtitle: cellText(cellAt(row, idx.subtitle)),
            note: cellText(cellAt(row, idx.note)),
            tip: cellText(cellAt(row, idx.tip)),
            url: cellUrl(linkCell),
            urlLabel: cellLabel(linkCell),
            readAloudUrl: cellUrl(readAloudCell),
            readAloudLabel: cellLabel(readAloudCell),
            libraryUrl: cellUrl(libraryCell),
            libraryLabel: cellLabel(libraryCell),
            searchQ: cellText(cellAt(row, idx.searchQ)),
            bilibiliUrl: cellUrl(bilibiliCell),
            bilibiliLabel: cellLabel(bilibiliCell),
          },
          { counter }
        );
        if (item) items.push(item);
      });
    } else if (kind.kind === 'sites') {
      const idx = kind.indexes;
      body.forEach((row) => {
        if (!row || !row.length) return;
        const name = cellText(cellAt(row, idx.name));
        const lang = langCode(cellText(cellAt(row, idx.lang)));
        if (!name || !lang) return;
        sites.push({
          lang,
          name,
          url: cellUrl(cellAt(row, idx.url)),
          what: cellText(cellAt(row, idx.what)),
          ages: cellText(cellAt(row, idx.ages)),
          tip: cellText(cellAt(row, idx.tip)),
          picks: [],
        });
      });
    } else if (kind.kind === 'picks') {
      const idx = kind.indexes;
      body.forEach((row) => {
        if (!row || !row.length) return;
        const site = cellText(cellAt(row, idx.site));
        const name = cellText(cellAt(row, idx.name));
        if (!site || !name) return;
        picks.push({
          site,
          name,
          url: cellUrl(cellAt(row, idx.url)),
          note: cellText(cellAt(row, idx.note)),
        });
      });
    } else if (kind.kind === 'speaking') {
      const idx = kind.indexes;
      body.forEach((row) => {
        if (!row || !row.length) return;
        const lang = langCode(cellText(cellAt(row, idx.lang)));
        const text = cellText(cellAt(row, idx.text));
        const tier = tierOf(cellText(cellAt(row, idx.stage)));
        if (!lang || !text || !tier) return;
        speaking.push({
          lang,
          tier,
          no: Number(cellText(cellAt(row, idx.no))) || speaking.length + 1,
          situation: cellText(cellAt(row, idx.situation)),
          text,
          reading: cellText(cellAt(row, idx.reading)),
          ko: cellText(cellAt(row, idx.ko)),
          tip: cellText(cellAt(row, idx.tip)),
        });
      });
    } else if (kind.kind === 'course') {
      const idx = kind.indexes;
      body.forEach((row) => {
        if (!row || !row.length) return;
        const lang = langCode(cellText(cellAt(row, idx.lang)));
        const task = cellText(cellAt(row, idx.task));
        const tier = tierOf(cellText(cellAt(row, idx.stage)));
        if (!lang || !task || !tier) return;
        courseTasks.push({
          lang,
          tier,
          no: Number(cellText(cellAt(row, idx.no))) || courseTasks.length + 1,
          task,
          hint: cellText(cellAt(row, idx.hint)),
        });
      });
    } else if (kind.kind === 'sentences') {
      const idx = kind.indexes;
      body.forEach((row) => {
        if (!row || !row.length) return;
        const zh = cellText(cellAt(row, idx.zh));
        const pinyin = cellText(cellAt(row, idx.pinyin));
        if (!zh || !pinyin) return;
        sentences.push({
          no: Number(cellText(cellAt(row, idx.no))) || sentences.length + 1,
          situation: cellText(cellAt(row, idx.situation)),
          zh,
          pinyin,
          ko: cellText(cellAt(row, idx.ko)),
        });
      });
    } else {
      const idx = kind.indexes;
      body.forEach((row) => {
        if (!row || !row.length) return;
        const fr = cellText(cellAt(row, idx.fr));
        if (!fr) return;
        words.push({
          no: Number(cellText(cellAt(row, idx.no))) || words.length + 1,
          topic: cellText(cellAt(row, idx.topic)),
          fr,
          reading: cellText(cellAt(row, idx.reading)),
          ko: cellText(cellAt(row, idx.ko)),
        });
      });
    }
  });

  if (!items.length) {
    warnings.push('노션 페이지에서 자료 표(제목·유형·언어 열)를 찾지 못했어요.');
  }
  return {
    items,
    platforms: mergePlatforms(sites, picks, data.platforms || []),
    warnings,
    tables: kinds,
    sentences,
    words,
    speaking: sortByLangTier(speaking),
    courseTasks: sortByLangTier(courseTasks),
  };
}

/** 언어(ko·en·zh·fr 순) → 단계 → 번호 순으로 정렬해 두면 앱이 그대로 잘라 쓰기 좋습니다. */
function sortByLangTier(list) {
  const order = { ko: 0, en: 1, zh: 2, fr: 3 };
  return list.slice().sort((a, b) => {
    const la = order[a.lang] === undefined ? 9 : order[a.lang];
    const lb = order[b.lang] === undefined ? 9 : order[b.lang];
    if (la !== lb) return la - lb;
    if (a.tier !== b.tier) return a.tier - b.tier;
    return (a.no || 0) - (b.no || 0);
  });
}

/* --------------------------------------------------------------- notion */

async function notionFetch(path) {
  const token = envToken();
  const init = {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
      'Notion-Version': NOTION_VERSION,
    },
  };
  let res;
  try {
    res = await fetch(`${API_BASE}${path}`, init);
  } catch (e) {
    throw new LibraryError('notion_network', '노션 서버에 연결하지 못했어요.', String(e && e.message));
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
  if (!res.ok) {
    const detail = json ? `${json.code || ''} ${json.message || ''}`.trim() : String(text).slice(0, 200);
    if (res.status === 401 || res.status === 403) {
      throw new LibraryError(
        'notion_auth',
        '노션 토큰이 올바르지 않거나 이 페이지에 대한 권한이 없어요. Netlify의 NOTION_TOKEN과 페이지 Connections를 확인해 주세요.',
        detail
      );
    }
    if (res.status === 404) {
      throw new LibraryError(
        'notion_not_found',
        '자료 페이지를 찾을 수 없어요. NOTION_LIBRARY_ID가 맞는지, 페이지를 Integration에 연결(⋯ → Connections)했는지 확인해 주세요.',
        detail
      );
    }
    throw new LibraryError('notion_error', '노션 요청이 실패했어요.', `${res.status} ${detail}`);
  }
  return json || {};
}

async function fetchChildren(blockId, state) {
  const out = [];
  let cursor = null;
  let guard = 0;
  do {
    const query = cursor
      ? `?page_size=100&start_cursor=${encodeURIComponent(cursor)}`
      : '?page_size=100';
    state.fetches += 1;
    const json = await notionFetch(`/blocks/${blockId}/children${query}`);
    const results = Array.isArray(json.results) ? json.results : [];
    results.forEach((block) => out.push(block));
    cursor = json.has_more && json.next_cursor ? json.next_cursor : null;
    guard += 1;
  } while (cursor && guard < 30);
  return out;
}

const SKIP_TYPES = ['child_page', 'child_database', 'table_row'];

async function collectTables(pageId) {
  const tables = [];
  const state = { fetches: 0 };

  async function walk(blockId, depth) {
    if (depth > 3 || state.fetches >= MAX_FETCHES) return;
    const blocks = await fetchChildren(blockId, state);
    for (const block of blocks) {
      if (!block || block.archived) continue;
      if (block.type === 'table') {
        const rows = await fetchChildren(block.id, state);
        tables.push({ block, rows });
        continue;
      }
      if (block.has_children && SKIP_TYPES.indexOf(block.type) < 0) {
        await walk(block.id, depth + 1);
      }
    }
  }

  await walk(pageId, 0);
  return tables;
}

/* ------------------------------------------------------------- payload */

function basePayload(reason) {
  const payload = JSON.parse(JSON.stringify(BASE));
  payload.meta = Object.assign({}, payload.meta, {
    source: 'public/data/library.json',
    updated: todayInTz(),
  });
  payload.ok = true;
  payload.source = 'file';
  payload.count = payload.items.length;
  payload.platformCount = payload.platforms.length;
  payload.sentenceCount = (payload.chineseSentences || []).length;
  payload.wordCount = (payload.frenchWords || []).length;
  payload.speakingCount = (payload.speaking || []).length;
  payload.courseTaskCount = (payload.courseTasks || []).length;
  payload.generatedAt = new Date().toISOString();
  if (reason) payload.fallback = { code: reason.code || 'notion_error', message: reason.message || '' };
  return payload;
}

function notionPayload(parsed, pageId) {
  const data = JSON.parse(JSON.stringify(BASE));
  data.items = parsed.items;
  data.platforms = parsed.platforms;
  data.chineseSentences = parsed.sentences.length ? parsed.sentences : data.chineseSentences || [];
  data.frenchWords = parsed.words.length ? parsed.words : data.frenchWords || [];
  data.speaking = parsed.speaking.length ? parsed.speaking : data.speaking || [];
  data.courseTasks = parsed.courseTasks.length ? parsed.courseTasks : data.courseTasks || [];
  data.meta = Object.assign({}, data.meta, {
    source: 'notion',
    pageId,
    updated: todayInTz(),
  });
  data.ok = true;
  data.source = 'notion';
  data.count = data.items.length;
  data.platformCount = data.platforms.length;
  data.sentenceCount = data.chineseSentences.length;
  data.wordCount = data.frenchWords.length;
  data.speakingCount = data.speaking.length;
  data.courseTaskCount = data.courseTasks.length;
  data.tables = parsed.tables;
  data.warnings = parsed.warnings.slice();
  if (!parsed.sentences.length) {
    data.warnings.push('페이지에서 학교 중국어 문장 표를 찾지 못해 내장 문장으로 채웠어요.');
  }
  if (!parsed.words.length) {
    data.warnings.push('페이지에서 프랑스어 기초 단어 표를 찾지 못해 내장 단어로 채웠어요.');
  }
  if (!parsed.speaking.length) {
    data.warnings.push('페이지에서 말하기 문장 표(언어·단계·문장)를 찾지 못해 내장 문장으로 채웠어요.');
  }
  if (!parsed.courseTasks.length) {
    data.warnings.push('페이지에서 스텝별 코스 할 일 표(언어·단계·할 일)를 찾지 못해 내장 할 일로 채웠어요.');
  }
  data.generatedAt = new Date().toISOString();
  return data;
}

let cache = null;

function cacheGet(pageId) {
  if (cache && cache.pageId === pageId && Date.now() - cache.at < TTL_MS) return cache.payload;
  return null;
}

function cacheSet(pageId, payload) {
  cache = { pageId, at: Date.now(), payload };
}

/* -------------------------------------------------------------- handler */

function response(statusCode, payload, extraHeaders) {
  return {
    statusCode,
    headers: Object.assign(
      {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'public, max-age=300, stale-while-revalidate=600',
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
    return { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' };
  }
  return {};
}

async function loadFromNotion(pageId) {
  const tables = await collectTables(pageId);
  const parsed = parseTables(tables, BASE);
  if (parsed.items.length < MIN_ITEMS) {
    throw new LibraryError(
      'notion_empty',
      `노션에서 읽은 자료가 ${parsed.items.length}개뿐이라 내장 자료로 대체했어요. 표의 머리글(제목·유형·언어)을 확인해 주세요.`,
      parsed.warnings.join(' / ')
    );
  }
  return notionPayload(parsed, pageId);
}

exports.handler = async function handler(event) {
  const method = ((event && event.httpMethod) || 'GET').toUpperCase();
  const cors = corsHeaders(event);

  if (method === 'OPTIONS') {
    return { statusCode: 204, headers: Object.assign({ 'Cache-Control': 'no-store' }, cors), body: '' };
  }
  if (method !== 'GET') {
    return response(405, { ok: false, code: 'method_not_allowed', message: 'GET만 지원합니다.' }, cors);
  }

  const pageId = libraryId();
  const hasToken = Boolean(envToken());
  const qs = (event && event.queryStringParameters) || {};

  if (qs.ping) {
    return response(
      200,
      {
        ok: true,
        pong: true,
        hasToken,
        libraryId: pageId,
        timezone: TZ,
        source: hasToken ? 'notion' : 'file',
        cached: Boolean(cacheGet(pageId)),
      },
      Object.assign({ 'Cache-Control': 'no-store' }, cors)
    );
  }

  const cached = qs.refresh ? null : cacheGet(pageId);
  if (cached) {
    return response(200, Object.assign({}, cached, { cached: true }), cors);
  }

  if (!hasToken) {
    const payload = basePayload({
      code: 'no_token',
      message: 'NOTION_TOKEN이 없어 내장 자료(library.json)로 응답합니다.',
    });
    return response(200, payload, Object.assign({ 'Cache-Control': 'no-store' }, cors));
  }

  try {
    const payload = await loadFromNotion(pageId);
    cacheSet(pageId, payload);
    return response(200, Object.assign({}, payload, { cached: false }), cors);
  } catch (err) {
    const payload = basePayload({
      code: (err && err.code) || 'notion_error',
      message: (err && err.message) || '노션 자료를 읽지 못해 내장 자료로 응답합니다.',
    });
    if (err && err.detail) payload.fallback.detail = String(err.detail).slice(0, 300);
    return response(200, payload, cors);
  }
};

/* 테스트에서 쓰는 내부 함수 */
exports._internal = {
  parseTables,
  tableKind,
  buildItem,
  cellText,
  cellUrl,
  cellLabel,
  normalizeKey,
  headerMap,
  langCode,
  typeCode,
  tierOf,
  sortByLangTier,
  SPEAKING_COLUMNS,
  COURSE_COLUMNS,
  openLibraryUrl,
  searchUrl,
  hostOf,
  mergePlatforms,
  LibraryError,
  basePayload,
  loadFromNotion,
  collectTables,
  MIN_ITEMS,
  TTL_MS,
  resetCache: () => {
    cache = null;
  },
};
