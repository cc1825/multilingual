/**
 * data/library.json 검사 (외부 의존성 없음)
 * 실행: node tests/data.test.js
 *
 * v6 기준 — 4개 언어 × Step 1~4 전 레벨, 옛 단계 표기(잠O수네·J단계) 0건.
 */
'use strict';

const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const LIB_PATH = path.join(ROOT, 'public', 'data', 'library.json');
const lib = JSON.parse(fs.readFileSync(LIB_PATH, 'utf8'));
const LANGS = ['en', 'ko', 'zh', 'fr'];

const checks = [];
function check(name, fn) {
  try {
    fn();
    checks.push(true);
    console.log('  ✓ ' + name);
  } catch (err) {
    checks.push(false);
    console.error('  ✗ ' + name + '\n    ' + err.message);
  }
}

function readAll(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

check('필수 최상위 키가 있다', () => {
  ['meta', 'languages', 'levels', 'roadmap', 'platforms', 'items', 'levelRules', 'references'].forEach((k) => {
    assert.ok(lib[k], k + ' 없음');
  });
});

check('언어는 4개(영어·한글·중국어·프랑스어)', () => {
  assert.deepStrictEqual(lib.languages.map((l) => l.code), LANGS);
});

check('앱 이름이 다국어 놀이터로 통일되어 있다', () => {
  assert.strictEqual(lib.meta.title, '은서의 다국어 놀이터');
  const html = readAll('public/index.html');
  const manifest = JSON.parse(readAll('public/manifest.webmanifest'));
  assert.match(html, /<title>은서의 다국어 놀이터/);
  assert.match(html, /<h1 id="appTitle">은서의 다국어 놀이터<\/h1>/);
  assert.strictEqual(manifest.name, '은서의 다국어 놀이터');
  assert.strictEqual(manifest.short_name, '다국어 놀이터');
  [html, manifest.name, manifest.short_name].forEach((text) => assert.ok(!/책\s?놀이터/.test(text), '옛 이름이 남아 있음'));
});

check('자료가 200개 이상이고 id·제목이 겹치지 않는다', () => {
  assert.ok(lib.items.length >= 200, '자료 ' + lib.items.length + '개');
  const ids = new Set(lib.items.map((i) => i.id));
  assert.strictEqual(ids.size, lib.items.length, 'id 중복');
  const seen = new Set();
  lib.items.forEach((i) => {
    const key = i.lang + '|' + i.title;
    assert.ok(!seen.has(key), '같은 언어에 같은 제목: ' + key);
    seen.add(key);
  });
});

check('모든 항목이 언어·유형·Step 단계·tier 를 갖는다', () => {
  lib.items.forEach((i) => {
    assert.ok(LANGS.includes(i.lang), i.id + ' lang');
    assert.ok(['book', 'video'].includes(i.type), i.id + ' type');
    assert.ok(i.title && i.title.trim(), i.id + ' title');
    assert.ok(i.level, i.id + ' level');
    assert.match(i.stage, /^Step [1-4]$/, i.id + ' stage=' + i.stage);
    assert.strictEqual(i.tier, Number(i.stage.replace('Step ', '')), i.id + ' tier');
    assert.ok((lib.roadmap[i.lang].stages || []).includes(i.stage), i.id + ' roadmap stage');
  });
});

check('언어별 Step 1~4 에 책과 영상이 모두 있다 (4개 언어 × 4단계)', () => {
  LANGS.forEach((lang) => {
    const steps = lib.levels[lang].steps;
    assert.deepStrictEqual(steps.map((s) => s.tier), [1, 2, 3, 4], lang + ' 단계');
    steps.forEach((step) => {
      const books = lib.items.filter((i) => i.lang === lang && i.type === 'book' && i.tier === step.tier);
      const videos = lib.items.filter((i) => i.lang === lang && i.type === 'video' && i.tier === step.tier);
      assert.ok(books.length >= 4, lang + ' Step ' + step.tier + ' 책 ' + books.length + '권');
      assert.ok(videos.length >= 2, lang + ' Step ' + step.tier + ' 영상 ' + videos.length + '편');
      assert.strictEqual(step.books, books.length, lang + ' Step ' + step.tier + ' books 값');
      assert.strictEqual(step.videos, videos.length, lang + ' Step ' + step.tier + ' videos 값');
    });
  });
});

check('단계 이름이 공인 기준(ORT·AR·Lexile·CEFR·YCT·HSK·학년)으로 표시된다', () => {
  const want = {
    en: [/ORT/, /AR/, /Pre-A1/, /A1/, /A2/, /B1/, /Lexile/],
    ko: [/유아~7세/, /초1~2/, /초2~3/, /초4~6/],
    zh: [/YCT 이전/, /YCT 1~2/, /YCT 3~4/, /HSK 2~3/, /HSK 4\+/],
    fr: [/Pré-A1/, /A1 기초/, /A1\+~A2/, /A2\+~B1/],
  };
  LANGS.forEach((lang) => {
    const all = lib.levels[lang].steps.map((s) => s.short + ' · ' + s.standard).join(' | ');
    want[lang].forEach((re) => assert.match(all, re, lang + ' 기준 누락: ' + re));
  });
  assert.strictEqual(lib.levels.en.steps[0].standard, 'ORT 1~4 · AR 0.5~1.5 · Pre-A1');
  assert.strictEqual(lib.levels.en.steps[3].standard, 'AR 4.5+ · Lexile 650L+ · B1');
  assert.strictEqual(lib.levels.zh.steps[3].standard, 'HSK 4+');
});

check('언어별 진단 설문이 4지선다이고 선택지가 Step 1~4 로 이어진다', () => {
  LANGS.forEach((lang) => {
    const survey = lib.levels[lang].survey;
    assert.ok(survey && survey.question && survey.question.length > 8, lang + ' 질문 없음');
    assert.strictEqual(survey.options.length, 4, lang + ' 선택지');
    assert.deepStrictEqual(survey.options.map((o) => o.tier), [1, 2, 3, 4], lang + ' tier');
    survey.options.forEach((o) => assert.ok(o.text && o.text.length > 6, lang + ' 선택지 글자'));
  });
});

check('기본값은 은서 현재 레벨(영어 3 · 한글 3 · 중국어 1 · 프랑스어 1)', () => {
  assert.deepStrictEqual(lib.meta.defaultProfile.levels, { en: 3, ko: 3, zh: 1, fr: 1 });
  assert.strictEqual(lib.meta.defaultProfile.name, '은서');
  assert.match(lib.roadmap.en.stage, /^Step 3 · ORT 10~12/);
  assert.match(lib.roadmap.ko.stage, /^Step 3 · 초2~3/);
  assert.match(lib.roadmap.zh.stage, /^Step 1 · YCT 이전/);
  assert.match(lib.roadmap.fr.stage, /^Step 1 · Pré-A1/);
});

check('영상은 실제 재생 링크(유튜브 watch / 빌리빌리)를 갖는다', () => {
  const videos = lib.items.filter((i) => i.type === 'video');
  assert.ok(videos.length >= 50, '영상 ' + videos.length + '편');
  videos.forEach((v) => {
    assert.match(v.url, /^https:\/\/(www\.youtube\.com\/watch\?v=|www\.bilibili\.com\/video\/|search\.bilibili\.com\/)/, v.title);
  });
  assert.ok(videos.filter((v) => /youtube\.com\/watch/.test(v.url)).length >= 45);
});

check('책은 낭독 링크·무료 읽기 링크·검색 링크 중 하나를 갖는다', () => {
  const books = lib.items.filter((i) => i.type === 'book');
  assert.ok(books.length >= 140, '책 ' + books.length + '권');
  assert.ok(books.filter((b) => b.readAloudUrl).length >= 90, '낭독 링크');
  const noLink = books.filter((b) => !b.readAloudUrl && !b.url);
  assert.ok(noLink.length <= 3, '링크 없는 책 ' + noLink.length + '권: ' + noLink.map((b) => b.title).join(', '));
  books.forEach((b) => {
    assert.ok(b.readAloudUrl || b.url || b.searchQ, b.title + ' 링크 없음');
  });
});

check('무료로 바로 읽는 책 45권 이상 — Storybooks Canada·Storyline·Storynory', () => {
  const free = lib.items.filter((i) => i.free);
  assert.ok(free.length >= 45, '무료 ' + free.length + '권');
  free.forEach((f) => assert.match(f.url, /^https:\/\//, f.title));
  const sbc = free.filter((f) => /storybookscanada\.ca/.test(f.url));
  assert.ok(sbc.length >= 28, 'Storybooks Canada ' + sbc.length + '권');
  sbc.forEach((f) => assert.match(f.url, /^https:\/\/storybookscanada\.ca\/stories\/(zh|fr)\/\d+\/$/, f.title));
  const en = free.filter((f) => f.lang === 'en');
  en.forEach((f) => assert.ok(['Storyline Online', 'Storynory'].includes(f.platform), String(f.platform)));
});

check('“도서관에서 찾기”는 영어·프랑스어 책에만 붙는다', () => {
  const books = lib.items.filter((i) => i.type === 'book' && ['en', 'fr'].includes(i.lang));
  books.forEach((b) => {
    if (!b.readUrl) {
      assert.strictEqual(b.readLabel, undefined, b.title + ' 라벨만 남음');
      return;
    }
    assert.match(b.readUrl, /^https:\/\/openlibrary\.org\/search\?q=/, b.title);
    assert.strictEqual(b.readLabel, '도서관에서 찾기');
  });
  lib.items.filter((i) => i.type === 'book' && ['ko', 'zh'].includes(i.lang)).forEach((b) => {
    assert.strictEqual(b.readUrl, undefined, b.title + ' 에 도서관 링크');
  });
});

check('무료 사이트 9곳 — 중국어 그림책 사이트 3곳 포함', () => {
  assert.strictEqual(lib.platforms.length, 9);
  const zh = lib.platforms.filter((p) => p.lang === 'zh');
  assert.strictEqual(zh.length, 3, '중국어 무료 사이트 ' + zh.length + '곳');
  const byName = {};
  zh.forEach((p) => { byName[p.name] = p; });
  assert.strictEqual(byName['Boba Chinese Library'].url, 'https://bbchinese.com/zh-CN/books');
  assert.strictEqual(byName['Pagine 중국어 그림책'].url, 'https://www.pagineapp.com/languages/zh');
  assert.strictEqual(byName['Little Fox Chinese'].url, 'https://chinese.littlefox.com/en');
  lib.platforms.forEach((p) => {
    assert.match(p.url, /^https:\/\//, p.name);
    assert.ok(p.what && p.what.trim(), p.name + ' 무엇을 주나 없음');
    assert.ok(p.ages && p.ages.trim(), p.name + ' 대상 없음');
    (p.picks || []).forEach((pk) => assert.match(pk.url, /^https:\/\//, p.name + ' ' + pk.name));
  });
});

check('난이도 규칙이 4개 언어를 모두 덮고 match 는 문자열 배열', () => {
  const langs = new Set(lib.levelRules.map((r) => r.lang));
  LANGS.forEach((l) => assert.ok(langs.has(l), l));
  lib.levelRules.forEach((r) => {
    assert.ok(Array.isArray(r.match) && r.match.length, 'match');
    r.match.forEach((m) => assert.strictEqual(typeof m, 'string'));
    assert.ok(r.label && r.label.length > 3, 'label');
  });
});

check('링크는 모두 https 이고 빈 문자열이 아니다', () => {
  lib.items.forEach((i) => {
    ['url', 'guideUrl', 'readAloudUrl', 'readUrl', 'bilibiliUrl', 'bilibiliDirect'].forEach((k) => {
      const v = i[k];
      if (v === undefined) return;
      assert.strictEqual(typeof v, 'string', i.id + ' ' + k);
      if (v !== '') assert.match(v, /^https:\/\//, i.id + ' ' + k + '=' + v);
    });
  });
});

const OLD_BRAND = '잠' + '수네';
const OLD_STAGE = new RegExp('(^|[^A-Za-z])J[1-' + '7]([^0-9]|$)');

check('옛 단계 브랜드 표기가 자료·코드·문서에 하나도 없다', () => {
  const files = [
    'public/index.html', 'public/js/app.js', 'public/data/library.json', 'public/css/styles.css',
    'public/sw.js', 'public/manifest.webmanifest',
    'netlify/functions/library.js', 'netlify/functions/notion-log.js',
    'netlify/functions/zh-books.js', 'netlify/functions/zh-translate.js',
    'README.md', 'tools/build-notion-library-page.py', 'tools/verify-notion-page.py',
    'tools/build-preview.py', 'package.json',
  ];
  files.concat(fs.readdirSync(path.join(ROOT, 'tests')).map((f) => 'tests/' + f)).forEach((rel) => {
    const text = readAll(rel);
    assert.ok(text.indexOf(OLD_BRAND) < 0, rel + ' 에 옛 브랜드 표기');
  });
});

check('J단계(J1~J7) 표기가 하나도 없다', () => {
  const files = [
    'public/index.html', 'public/js/app.js', 'public/data/library.json',
    'netlify/functions/library.js', 'netlify/functions/notion-log.js',
    'README.md', 'tools/build-notion-library-page.py',
  ];
  files.forEach((rel) => {
    const text = readAll(rel);
    assert.ok(!OLD_STAGE.test(text), rel + ' 에 J단계 표기');
  });
});

check('학교 중국어 문장 100개 — 번호·중복·필수값', () => {
  const list = lib.chineseSentences;
  assert.ok(Array.isArray(list), 'chineseSentences 없음');
  assert.strictEqual(list.length, 100);
  const seen = new Set();
  list.forEach((s, idx) => {
    assert.strictEqual(s.no, idx + 1, '번호 ' + s.no);
    assert.ok(s.situation && s.situation.trim(), '상황 ' + s.no);
    assert.ok(s.zh && s.zh.trim(), '중국어 ' + s.no);
    assert.ok(s.pinyin && s.pinyin.trim(), '병음 ' + s.no);
    assert.ok(s.ko && s.ko.trim(), '뜻 ' + s.no);
    assert.match(s.pinyin, /[A-Za-z]/, '병음 형식 ' + s.no);
    assert.ok(!seen.has(s.zh), '중복 문장: ' + s.zh);
    seen.add(s.zh);
  });
});

check('프랑스어 기초 단어 50~60개 — 주제·발음·중복', () => {
  const list = lib.frenchWords;
  assert.ok(Array.isArray(list), 'frenchWords 없음');
  assert.ok(list.length >= 50 && list.length <= 60, '개수 ' + list.length);
  const topics = new Set(['알파벳·발음기초', '색깔', '숫자', '인사', '동물', '과일·음식']);
  const seen = new Set();
  list.forEach((w, idx) => {
    assert.strictEqual(w.no, idx + 1, '번호 ' + w.no);
    assert.ok(topics.has(w.topic), '주제 ' + w.topic);
    assert.ok(w.fr && w.fr.trim(), '프랑스어 ' + w.no);
    assert.ok(w.reading && w.reading.trim(), '한글 발음 ' + w.no);
    assert.ok(w.ko && w.ko.trim(), '뜻 ' + w.no);
    assert.ok(!seen.has(w.fr), '중복 단어: ' + w.fr);
    seen.add(w.fr);
  });
});

check('코스 설명이 새 기준(Step·ORT 10·초2~3·유치원·발음)을 담는다', () => {
  assert.match(lib.roadmap.en.stage + lib.roadmap.en.headline, /ORT 10/);
  assert.match(lib.roadmap.ko.stage, /초2~3/);
  assert.match(lib.roadmap.zh.headline, /유치원/);
  assert.match(lib.roadmap.zh.headline, /문장/);
  assert.match(lib.roadmap.fr.headline, /알파벳|발음/);
  LANGS.forEach((l) => {
    ['steps', 'tips'].forEach((k) => assert.ok(lib.roadmap[l][k].length >= 3, l + ' ' + k));
  });
});

const failed = checks.filter((c) => !c).length;
console.log('\n' + (checks.length - failed) + '/' + checks.length + ' 통과');
if (failed) process.exitCode = 1;
