/**
 * netlify/functions/library.js 단위 테스트 (외부 의존성 없음)
 * 실행: node tests/library.test.js
 *
 * 노션 API는 가짜 fetch로 대신합니다. 실제 노션에는 아무것도 쓰지 않습니다.
 */
'use strict';

const assert = require('node:assert');
const path = require('node:path');

const MODULE_PATH = path.join(__dirname, '..', 'netlify', 'functions', 'library.js');
const lib = require(MODULE_PATH);
const { _internal } = lib;

const checks = [];
function check(name, fn) {
  try {
    fn();
    checks.push(true);
    console.log('  ✓ ' + name);
  } catch (err) {
    checks.push(false);
    console.error('  ✗ ' + name + '\n    ' + (err && err.message));
  }
}

async function checkAsync(name, fn) {
  try {
    await fn();
    checks.push(true);
    console.log('  ✓ ' + name);
  } catch (err) {
    checks.push(false);
    console.error('  ✗ ' + name + '\n    ' + (err && err.message));
  }
}

/* --------------------------------------------------- 가짜 노션 블록 만들기 */

function rich(text, href) {
  return {
    type: 'text',
    plain_text: text,
    href: href || null,
    text: { content: text, link: href ? { url: href } : null },
  };
}

/** cell('책') 또는 cell('낭독', 'https://…') */
function cell(text, href) {
  return [rich(text, href)];
}

function row(cells) {
  return { type: 'table_row', table_row: { cells } };
}

function table(id, cellsByRow, width) {
  return {
    block: { id, type: 'table', has_children: true, table: { table_width: width || (cellsByRow[0] || []).length, has_column_header: true } },
    rows: cellsByRow.map(row),
  };
}

const BOOK_HEAD = ['제목', '유형', '언어', '단계', '난이도', '저자·출판', '메모', '팁', '낭독 링크', '읽기 링크', '도서관 링크', '빌리빌리', '검색어'];
const VIDEO_HEAD = ['제목', '유형', '언어', '단계', '난이도', '채널', '메모', '팁', '재생 링크', '빌리빌리', '검색어'];

const BOOK_TABLE = table('t-book', [
  BOOK_HEAD.map((h) => cell(h)),
  [
    cell('Brown Bear, Brown Bear, What Do You See?'),
    cell('책'),
    cell('영어'),
    cell('Step 1'),
    cell('AR 1.5 · AD200L'),
    cell('Bill Martin Jr.'),
    cell('색·동물 반복'),
    cell(''),
    cell('낭독: HenryHoltBYR', 'https://www.youtube.com/watch?v=pdHCYgO9zh8'),
    cell(''),
    cell('도서관에서 찾기', 'https://openlibrary.org/search?q=Brown%20Bear&mode=everything'),
    cell(''),
    cell('Brown Bear read aloud'),
  ],
  [
    cell('The Tale of Peter Rabbit'),
    cell('책'),
    cell('영어'),
    cell('Step 3'),
    cell('AR 3.5'),
    cell('Beatrix Potter'),
    cell('무료 낭독 영상'),
    cell(''),
    cell(''),
    cell('무료 · Storyline Online', 'https://storylineonline.net/books/peter-rabbit/'),
    cell(''),
    cell(''),
    cell('Peter Rabbit read aloud'),
  ],
]);

function bookRow(title, stage) {
  return [
    cell(title),
    cell('책'),
    cell('한글'),
    cell(stage || 'Step 3'),
    cell('AR 2.0'),
    cell('테스트 저자'),
    cell('메모'),
    cell(''),
    cell('낭독', 'https://www.youtube.com/watch?v=aaa' + title.length),
    cell(''),
    cell(''),
    cell(''),
    cell(title + ' 낭독'),
  ];
}

const FILLER = ['구름빵', '알사탕', '강아지똥', '소원 떡집', '꼬마마녀', '마법의 설탕 두 조각', '내 이름은 삐삐 롱스타킹', '5번 레인'];

const VIDEO_TABLE = table('t-video', [
  VIDEO_HEAD.map((h) => cell(h)),
  [
    cell('WordWorld'),
    cell('영상'),
    cell('영어'),
    cell('Step 2'),
    cell('입문 · 12분'),
    cell('PBS KIDS'),
    cell('12분 애니'),
    cell('단어 인식'),
    cell('27분', 'https://www.youtube.com/watch?v=nuu9ckhkOuM'),
    cell(''),
    cell('WordWorld full episode'),
  ],
  [
    cell('布鲁伊 (Bluey 중국어판)'),
    cell('영상'),
    cell('중국어'),
    cell('초급'),
    cell('입문'),
    cell('Bluey 공식'),
    cell('가족 대화'),
    cell('1화 3회 반복'),
    cell('7분', 'https://www.bilibili.com/video/BV18T3G6jEVM2'),
    cell('블루이 1기 52화 전체', 'https://www.bilibili.com/video/BV18T3G6jEVM'),
    cell('布鲁伊'),
  ],
]);

const SITE_TABLE = table('t-site', [
  ['사이트', '언어', '무엇을 주나', '대상', '팁', '링크'].map((h) => cell(h)),
  [
    cell('Storynory'),
    cell('영어'),
    cell('무료 오디오 스토리 + 원문'),
    cell('7~11세'),
    cell('같은 이야기 3회 반복'),
    cell('storynory.com', 'https://www.storynory.com/'),
  ],
]);

const PICK_TABLE = table('t-pick', [
  ['사이트', '작품', '링크', '메모'].map((h) => cell(h)),
  [cell('Storynory'), cell('The Hedley Kow'), cell('열기', 'https://www.storynory.com/the-headly-kow/'), cell('8세 · 5분')],
]);


const SENTENCE_TABLE = table('t-sent', [
  ['번호', '상황', '중국어(간체)', '병음', '한국어 뜻'].map((h) => cell(h)),
  [cell('1'), cell('인사'), cell('老师好'), cell('Lǎoshī hǎo'), cell('선생님, 안녕하세요')],
  [cell('2'), cell('화장실·물'), cell('我可以喝水吗？'), cell('Wǒ kěyǐ hē shuǐ ma?'), cell('물 마셔도 될까요?')],
]);

const WORD_TABLE = table('t-word', [
  ['번호', '주제', '프랑스어', '쉬운 한글 발음', '한국어 뜻'].map((h) => cell(h)),
  [cell('1'), cell('인사'), cell('bonjour'), cell('봉주르'), cell('안녕하세요')],
]);

const SPEAKING_TABLE = table('t-speaking', [
  ['언어', '단계', '상황', '문장', '발음', '한국어 뜻', '팁'].map((h) => cell(h)),
  [cell('프랑스어'), cell('Step 1'), cell('인사'), cell('Bonjour !'), cell('봉주르'), cell('안녕'), cell('Je m’appelle ~')],
  [cell('영어'), cell('Step 3'), cell('부탁'), cell('Could you explain that again?'), cell('쿠드 유 익스플레인 댓 어겐'), cell('다시 설명해 주시겠어요?'), cell('Could you ~? 는 공손한 부탁')],
  [cell('한글'), cell('Step 1'), cell('인사'), cell('선생님, 안녕하세요.'), cell(''), cell('아침 인사'), cell('Good morning, teacher.')],
  [cell('중국어'), cell('Step 2'), cell('질문'), cell('现在第几页？'), cell('Xiànzài dì jǐ yè?'), cell('지금 몇 쪽이에요?'), cell('第 + 숫자')],
  [cell('영어'), cell('Step 9'), cell('무시'), cell('This row has no valid stage'), cell(''), cell('무시'), cell('')],
]);

const COURSE_TABLE = table('t-course', [
  ['언어', '단계', '할 일', '힌트'].map((h) => cell(h)),
  [cell('영어'), cell('Step 3'), cell('새 챕터 1개 소리 내어 읽고 모르는 단어 3개 찾기'), cell('15~20분')],
  [cell('중국어'), cell('Step 1'), cell('병음 보면서 성조 살려 5문장 따라 읽기'), cell('손으로 성조 표시')],
  [cell('프랑스어'), cell('Step 2'), cell('짧은 그림책 한 권 소리 내어 읽기'), cell('한 페이지에 한 문장')],
]);

const CRITERIA_TABLE = table('t-criteria', [
  ['단계', '읽기 특징', 'ORT', 'AR', 'Lexile', '대표작'].map((h) => cell(h)),
  [cell('Step 1'), cell('리듬·반복'), cell('1–2'), cell('0.3–1.0'), cell('BR–150L'), cell('Brown Bear')],
]);

/* ------------------------------------------------------------------ 검사 */

console.log('\n[표 판별]');

check('자료 표 판별 (제목+유형+언어)', () => {
  assert.strictEqual(_internal.tableKind(BOOK_TABLE.rows[0].table_row.cells).kind, 'items');
  assert.strictEqual(_internal.tableKind(VIDEO_TABLE.rows[0].table_row.cells).kind, 'items');
});

check('사이트·작품 표 판별', () => {
  assert.strictEqual(_internal.tableKind(SITE_TABLE.rows[0].table_row.cells).kind, 'sites');
  assert.strictEqual(_internal.tableKind(PICK_TABLE.rows[0].table_row.cells).kind, 'picks');
});

check('학교 중국어 문장 표·프랑스어 단어 표 판별', () => {
  assert.strictEqual(_internal.tableKind(SENTENCE_TABLE.rows[0].table_row.cells).kind, 'sentences');
  assert.strictEqual(_internal.tableKind(WORD_TABLE.rows[0].table_row.cells).kind, 'words');
});

check('말하기 문장 표·스텝별 코스 할 일 표 판별', () => {
  assert.strictEqual(_internal.tableKind(SPEAKING_TABLE.rows[0].table_row.cells).kind, 'speaking');
  assert.strictEqual(_internal.tableKind(COURSE_TABLE.rows[0].table_row.cells).kind, 'course');
});

check('단계 기준표 같은 다른 표는 무시', () => {
  assert.strictEqual(_internal.tableKind(CRITERIA_TABLE.rows[0].table_row.cells).kind, 'other');
});

check('열 순서를 바꿔도 이름으로 찾는다', () => {
  const shuffled = table('t-shuffle', [
    ['언어', '제목', '유형', '단계', '난이도', '메모'].map((h) => cell(h)),
    [cell('영어'), cell('Biscuit'), cell('책'), cell('Step 2'), cell('AR 1.1'), cell('Woof 반복')],
  ]);
  const parsed = _internal.parseTables([shuffled]);
  assert.strictEqual(parsed.items.length, 1);
  assert.strictEqual(parsed.items[0].title, 'Biscuit');
  assert.strictEqual(parsed.items[0].lang, 'en');
  assert.strictEqual(parsed.items[0].stage, 'Step 2');
  assert.strictEqual(parsed.items[0].tier, 2);
});

console.log('\n[자료 변환]');

const FILLER_TABLE = table('t-filler', [BOOK_HEAD.map((h) => cell(h))].concat(FILLER.map((t) => bookRow(t))));

const parsed = _internal.parseTables([BOOK_TABLE, FILLER_TABLE, VIDEO_TABLE, SITE_TABLE, PICK_TABLE, CRITERIA_TABLE, SENTENCE_TABLE, WORD_TABLE, SPEAKING_TABLE, COURSE_TABLE]);

check('책 10건·영상 2건, 사이트 1곳, 작품 1개', () => {
  assert.strictEqual(parsed.items.length, 12);
  assert.deepStrictEqual(parsed.tables, { items: 3, sites: 1, picks: 1, speaking: 1, course: 1, sentences: 1, words: 1, other: 1 });
  assert.strictEqual(parsed.platforms.length, 1);
  assert.strictEqual(parsed.platforms[0].picks.length, 1);
  assert.strictEqual(parsed.platforms[0].picks[0].name, 'The Hedley Kow');
});

check('책: 낭독 링크·무료 여부·도서관 링크', () => {
  const brown = parsed.items[0];
  assert.strictEqual(brown.type, 'book');
  assert.strictEqual(brown.readAloudUrl, 'https://www.youtube.com/watch?v=pdHCYgO9zh8');
  assert.strictEqual(brown.sourceLabel, '낭독: HenryHoltBYR');
  assert.strictEqual(brown.free, false);
  // 표의 '도서관 링크' 열에 적힌 주소만 그대로 쓴다(제목으로 만들지 않는다)
  assert.strictEqual(brown.readUrl, 'https://openlibrary.org/search?q=Brown%20Bear&mode=everything');
  assert.strictEqual(brown.readLabel, '도서관에서 찾기');

  const rabbit = parsed.items[1];
  assert.strictEqual(rabbit.url, 'https://storylineonline.net/books/peter-rabbit/');
  assert.strictEqual(rabbit.free, true);
  assert.strictEqual(rabbit.sourceLabel, '무료 · Storyline Online');
  assert.strictEqual(rabbit.readUrl, undefined, '도서관 링크가 비어 있으면 만들지 않아야 함');
});

check('도서관 링크: 표에 적힌 책만 붙고, 한글 책에는 절대 붙지 않는다', () => {
  const ko = parsed.items.filter((i) => i.lang === 'ko');
  assert.ok(ko.length >= 8, '한글 책이 부족함');
  ko.forEach((i) => {
    assert.strictEqual(i.readUrl, undefined, i.title + ' 에 도서관 링크가 붙음');
    assert.strictEqual(i.readLabel, undefined, i.title + ' 에 도서관 버튼 이름이 붙음');
  });
  const en = parsed.items.filter((i) => i.lang === 'en' && i.type === 'book');
  assert.strictEqual(en.length, 2);
  assert.strictEqual(en[0].readUrl, 'https://openlibrary.org/search?q=Brown%20Bear&mode=everything');
  assert.strictEqual(en[1].readUrl, undefined, '표에 도서관 링크가 없으면 제목으로 만들지 않는다');
  // 제목만으로 Open Library 주소를 만드는 함수는 남아 있지만, 자료 변환에는 쓰지 않는다
  assert.match(_internal.openLibraryUrl('Frog and Toad'), /^https:\/\/openlibrary\.org\/search\?q=/);
});

check('영상: 재생 링크·길이 라벨·빌리빌리 직링크', () => {
  const wordworld = parsed.items[10];
  assert.strictEqual(wordworld.type, 'video');
  assert.strictEqual(wordworld.url, 'https://www.youtube.com/watch?v=nuu9ckhkOuM');
  assert.strictEqual(wordworld.sourceLabel, '27분');

  const bluey = parsed.items[11];
  assert.strictEqual(bluey.bilibiliDirect, 'https://www.bilibili.com/video/BV18T3G6jEVM');
  assert.strictEqual(bluey.bilibiliDirectNote, '블루이 1기 52화 전체');
  assert.strictEqual(bluey.bilibili, true);
});

check('학교 문장 표: 번호·상황·간체·병음·뜻을 그대로 읽는다', () => {
  assert.strictEqual(parsed.sentences.length, 2);
  assert.deepStrictEqual(parsed.sentences[0], {
    no: 1, situation: '인사', zh: '老师好', pinyin: 'Lǎoshī hǎo', ko: '선생님, 안녕하세요',
  });
  assert.strictEqual(parsed.sentences[1].situation, '화장실·물');
});

check('프랑스어 단어 표: 주제·단어·한글 발음·뜻을 그대로 읽는다', () => {
  assert.strictEqual(parsed.words.length, 1);
  assert.deepStrictEqual(parsed.words[0], {
    no: 1, topic: '인사', fr: 'bonjour', reading: '봉주르', ko: '안녕하세요',
  });
});

check('문장·단어 표는 자료(items) 개수에 끼지 않는다', () => {
  assert.strictEqual(parsed.items.length, 12);
});

check('중국어는 빌리빌리 검색 링크를 스스로 만든다', () => {
  const zh = table('t-zh', [
    VIDEO_HEAD.map((h) => cell(h)),
    [
      cell('贝瓦儿歌'), cell('영상'), cell('중국어'), cell('왕초보'), cell('입문'), cell('YouTube'),
      cell('동요'), cell(''), cell('2분', 'https://www.youtube.com/watch?v=9oqZ5swaTmo'), cell(''), cell('贝瓦儿歌'),
    ],
  ]);
  const one = _internal.parseTables([zh]).items[0];
  assert.match(one.bilibiliUrl, /^https:\/\/search\.bilibili\.com\/all\?keyword=/);
});

check('id는 언어·유형별로 겹치지 않는다', () => {
  const ids = parsed.items.map((i) => i.id);
  assert.strictEqual(new Set(ids).size, ids.length);
  assert.strictEqual(ids[0], 'en-b-1');
  assert.strictEqual(ids[10], 'en-v-1');
});

check('머리글이 없는 표는 조용히 건너뛴다', () => {
  const broken = table('t-broken', [[cell('값'), cell('값')]]);
  const out = _internal.parseTables([broken]);
  assert.strictEqual(out.items.length, 0);
  assert.ok(out.warnings.length >= 1);
});

check('셀에 링크(href)가 없고 주소만 적혀도 읽는다', () => {
  const plain = table('t-plain', [
    VIDEO_HEAD.map((h) => cell(h)),
    [
      cell('Peppa Pig'), cell('영상'), cell('영어'), cell('Step 1'), cell('입문'), cell('YouTube'),
      cell('5분'), cell(''), cell('https://www.youtube.com/watch?v=cKEK7K5PKAE'), cell(''), cell('peppa'),
    ],
  ]);
  assert.strictEqual(
    _internal.parseTables([plain]).items[0].url,
    'https://www.youtube.com/watch?v=cKEK7K5PKAE'
  );
});

check('링크가 글자로 풀려 있어도([이름](주소)) 주소를 뽑는다', () => {
  const literal = table('t-literal', [
    VIDEO_HEAD.map((h) => cell(h)),
    [
      cell('Bluey'), cell('영상'), cell('영어'), cell('Step 2'), cell('입문'), cell('Disney Jr.'),
      cell('7분'), cell(''), cell('[7분](https://www.youtube.com/watch?v=fWBJTdq_pdU)'), cell(''), cell('Bluey'),
    ],
  ]);
  const item = _internal.parseTables([literal]).items[0];
  assert.strictEqual(item.url, 'https://www.youtube.com/watch?v=fWBJTdq_pdU');
  assert.strictEqual(item.sourceLabel, '7분');
});

check('언어·유형 이름이 영문이어도 읽는다', () => {
  const en = table('t-en', [
    ['Title', 'Type', 'Language'].map((h) => cell(h)),
    [cell('Fly Guy'), cell('book'), cell('English')],
  ]);
  const item = _internal.parseTables([en]).items[0];
  assert.strictEqual(item.lang, 'en');
  assert.strictEqual(item.type, 'book');
});

check('링크가 없는 자료도 제목·언어·유형만 있으면 남는다', () => {
  const bare = table('t-bare', [
    ['제목', '유형', '언어'].map((h) => cell(h)),
    [cell('몽실 언니'), cell('책'), cell('한글')],
  ]);
  const item = _internal.parseTables([bare]).items[0];
  assert.strictEqual(item.title, '몽실 언니');
  assert.strictEqual(item.stage, '');
  assert.strictEqual(item.searchQ, '몽실 언니');
});

/* ------------------------------------------------------ 노션 조회 흐름 */

function installFetch(routes) {
  const calls = [];
  global.fetch = async (url, init) => {
    const headers = (init && init.headers) || {};
    calls.push({ url, auth: headers.Authorization, version: headers['Notion-Version'] });
    const route = routes.find((r) => url.indexOf(r.match) >= 0);
    if (!route) {
      return {
        status: 404,
        ok: false,
        text: async () => JSON.stringify({ code: 'object_not_found', message: 'no route ' + url }),
      };
    }
    if (route.body === undefined) {
      return { status: route.status || 200, ok: false, text: async () => 'oops' };
    }
    return { status: route.status || 200, ok: true, text: async () => JSON.stringify(route.body) };
  };
  return calls;
}

function pageBody(blocks, hasMore, cursor) {
  return { object: 'list', results: blocks, has_more: Boolean(hasMore), next_cursor: cursor || null };
}

const PAGE_ID = '422b91ef-12f0-816f-a00f-febc924bff30';

function notionRoutes() {
  return [
    {
      match: `/blocks/${PAGE_ID}/children`,
      body: pageBody([
        { id: 'h1', type: 'heading_1', heading_1: {}, has_children: false },
        { id: 'toggle', type: 'toggle', toggle: {}, has_children: true },
        { id: 't-book', type: 'table', table: { table_width: 12, has_column_header: true }, has_children: true },
        { id: 't-filler', type: 'table', table: { table_width: 12, has_column_header: true }, has_children: true },
        { id: 't-video', type: 'table', table: { table_width: 11, has_column_header: true }, has_children: true },
        { id: 't-criteria', type: 'table', table: { table_width: 6, has_column_header: true }, has_children: true },
        { id: 't-pick', type: 'table', table: { table_width: 4, has_column_header: true }, has_children: true },
        { id: 't-sent', type: 'table', table: { table_width: 5, has_column_header: true }, has_children: true },
        { id: 't-word', type: 'table', table: { table_width: 5, has_column_header: true }, has_children: true },
      ]),
    },
    { match: '/blocks/toggle/children', body: pageBody([{ id: 't-site', type: 'table', table: { table_width: 6, has_column_header: true }, has_children: true }]) },
    { match: 'start_cursor=cursor-2', body: pageBody([], false) },
    { match: '/blocks/t-book/children', body: pageBody(BOOK_TABLE.rows, true, 'cursor-2') },
    { match: '/blocks/t-filler/children', body: pageBody(FILLER_TABLE.rows) },
    { match: '/blocks/t-video/children', body: pageBody(VIDEO_TABLE.rows) },
    { match: '/blocks/t-site/children', body: pageBody(SITE_TABLE.rows) },
    { match: '/blocks/t-pick/children', body: pageBody(PICK_TABLE.rows) },
    { match: '/blocks/t-criteria/children', body: pageBody(CRITERIA_TABLE.rows) },
    { match: '/blocks/t-sent/children', body: pageBody(SENTENCE_TABLE.rows) },
    { match: '/blocks/t-word/children', body: pageBody(WORD_TABLE.rows) },
  ];
}

function event(overrides) {
  return Object.assign({ httpMethod: 'GET', headers: { host: 'eunseo.netlify.app' }, queryStringParameters: null }, overrides || {});
}

async function main() {
  check('말하기 표: 4개 언어 · 단계 숫자 · 발음·뜻·팁', () => {
  assert.strictEqual(parsed.speaking.length, 4, '유효한 행만 남아야 함');
  const byLang = {};
  parsed.speaking.forEach((x) => { byLang[x.lang] = x; });
  assert.deepStrictEqual(Object.keys(byLang).sort(), ['en', 'fr', 'ko', 'zh']);
  assert.strictEqual(byLang.en.tier, 3);
  assert.strictEqual(byLang.en.text, 'Could you explain that again?');
  assert.strictEqual(byLang.en.reading, '쿠드 유 익스플레인 댓 어겐');
  assert.strictEqual(byLang.en.ko, '다시 설명해 주시겠어요?');
  assert.strictEqual(byLang.en.tip, 'Could you ~? 는 공손한 부탁');
  assert.strictEqual(byLang.fr.tier, 1);
  assert.strictEqual(byLang.zh.tier, 2);
  assert.strictEqual(byLang.ko.reading, '');
});

check('말하기 표: 언어(ko·en·zh·fr) → 단계 순으로 정렬된다', () => {
  const order = parsed.speaking.map((x) => x.lang + x.tier);
  const sorted = parsed.speaking.slice().sort((a, b) => {
    const rank = { ko: 0, en: 1, zh: 2, fr: 3 };
    return rank[a.lang] - rank[b.lang] || a.tier - b.tier;
  }).map((x) => x.lang + x.tier);
  assert.deepStrictEqual(order, sorted);
});

check('코스 표: 언어·단계·할 일·힌트', () => {
  assert.strictEqual(parsed.courseTasks.length, 3);
  const en = parsed.courseTasks.find((t) => t.lang === 'en');
  assert.strictEqual(en.tier, 3);
  assert.strictEqual(en.task, '새 챕터 1개 소리 내어 읽고 모르는 단어 3개 찾기');
  assert.strictEqual(en.hint, '15~20분');
  assert.ok(parsed.courseTasks.every((t) => t.lang && t.tier >= 1 && t.tier <= 4 && t.task));
});

console.log('\n[핸들러]');

  delete process.env.NOTION_TOKEN;
  _internal.resetCache();

  await checkAsync('토큰이 없으면 내장 자료(216개)로 응답한다', async () => {
    const res = await lib.handler(event());
    const body = JSON.parse(res.body);
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(body.ok, true);
    assert.strictEqual(body.source, 'file');
    assert.strictEqual(body.items.length, 216);
    assert.strictEqual(body.fallback.code, 'no_token');
    assert.ok(body.roadmap.en, 'roadmap 은 내장 자료에서 온다');
    assert.ok(body.platforms.length >= 7);
    assert.strictEqual(body.chineseSentences.length, 100, '내장 중국어 문장 100개');
    assert.strictEqual(body.frenchWords.length, 60, '내장 프랑스어 단어 60개');
    assert.strictEqual(body.sentenceCount, 100);
    assert.match(res.headers['Cache-Control'], /no-store/);
  });

  await checkAsync('ping 은 연결 상태를 알려 준다', async () => {
    const res = await lib.handler(event({ queryStringParameters: { ping: '1' } }));
    const body = JSON.parse(res.body);
    assert.strictEqual(body.pong, true);
    assert.strictEqual(body.hasToken, false);
    assert.strictEqual(body.libraryId, PAGE_ID);
  });

  await checkAsync('GET 외 메서드는 405', async () => {
    const res = await lib.handler(event({ httpMethod: 'POST' }));
    assert.strictEqual(res.statusCode, 405);
  });

  await checkAsync('OPTIONS 는 204', async () => {
    const res = await lib.handler(event({ httpMethod: 'OPTIONS' }));
    assert.strictEqual(res.statusCode, 204);
    assert.strictEqual(res.body, '');
  });

  process.env.NOTION_TOKEN = 'ntn_test_token';
  _internal.resetCache();

  await checkAsync('노션 페이지의 표를 자료로 읽어 온다 (중첩·페이지 나눔 포함)', async () => {
    const calls = installFetch(notionRoutes());
    const res = await lib.handler(event());
    const body = JSON.parse(res.body);
    assert.strictEqual(body.source, 'notion');
    assert.strictEqual(body.count, 12);
    assert.strictEqual(body.tables.items, 3);
    assert.strictEqual(body.platforms.length, 1);
    assert.strictEqual(body.platforms[0].picks.length, 1, '중첩(toggle) 안의 사이트 표도 읽는다');
    assert.strictEqual(body.chineseSentences.length, 2, '노션의 학교 문장 표');
    assert.strictEqual(body.chineseSentences[0].pinyin, 'Lǎoshī hǎo');
    assert.strictEqual(body.frenchWords.length, 1, '노션의 프랑스어 단어 표');
    assert.strictEqual(body.sentenceCount, 2);
    assert.strictEqual(body.wordCount, 1);
    assert.ok(body.roadmap, 'roadmap 은 내장 자료에서 온다');
    assert.ok(calls.length >= 6, '블록 조회 호출 ' + calls.length);
    assert.strictEqual(calls[0].version, '2022-06-28');
    assert.strictEqual(calls[0].auth, 'Bearer ntn_test_token');
    assert.ok(body.generatedAt);
  });

  await checkAsync('5분 캐시 — 두 번째 호출은 노션을 다시 부르지 않는다', async () => {
    const calls = installFetch(notionRoutes());
    const res = await lib.handler(event());
    const body = JSON.parse(res.body);
    assert.strictEqual(body.cached, true);
    assert.strictEqual(calls.length, 0);
  });

  await checkAsync('?refresh=1 은 캐시를 건너뛴다', async () => {
    const calls = installFetch(notionRoutes());
    const res = await lib.handler(event({ queryStringParameters: { refresh: '1' } }));
    const body = JSON.parse(res.body);
    assert.strictEqual(body.cached, false);
    assert.ok(calls.length >= 6);
  });

  await checkAsync('401 이면 내장 자료로 대체하고 이유를 남긴다', async () => {
    _internal.resetCache();
    installFetch([{ match: '/blocks/', status: 401 }]);
    const res = await lib.handler(event());
    const body = JSON.parse(res.body);
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(body.source, 'file');
    assert.strictEqual(body.items.length, 216);
    assert.strictEqual(body.fallback.code, 'notion_auth');
  });

  await checkAsync('표가 거의 비어 있으면(10개 미만) 내장 자료로 대체한다', async () => {
    _internal.resetCache();
    installFetch([
      { match: `/blocks/${PAGE_ID}/children`, body: pageBody([{ id: 't-book', type: 'table', table: { table_width: 12, has_column_header: true }, has_children: true }]) },
      { match: '/blocks/t-book/children', body: pageBody(BOOK_TABLE.rows) },
    ]);
    const res = await lib.handler(event());
    const body = JSON.parse(res.body);
    assert.strictEqual(body.source, 'file');
    assert.strictEqual(body.fallback.code, 'notion_empty');
    assert.strictEqual(body.items.length, 216);
  });

  await checkAsync('같은 사이트에서 온 요청에만 CORS 헤더를 준다', async () => {
    const same = await lib.handler(event({ headers: { host: 'eunseo.netlify.app', origin: 'https://eunseo.netlify.app' } }));
    assert.strictEqual(same.headers['Access-Control-Allow-Origin'], 'https://eunseo.netlify.app');
    const other = await lib.handler(event({ headers: { host: 'eunseo.netlify.app', origin: 'https://evil.example' } }));
    assert.strictEqual(other.headers['Access-Control-Allow-Origin'], undefined);
  });

  const passed = checks.filter(Boolean).length;
  console.log('\n' + passed + '/' + checks.length + ' 통과');
  if (passed !== checks.length) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
