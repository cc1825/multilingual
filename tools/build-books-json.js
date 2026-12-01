#!/usr/bin/env node
/**
 * tools/build-books-json.js
 *
 * 노션 '중국어 책 DB'(앱의 📖 내 책 읽기) 아래에 쌓인 책을 읽어
 * public/data/books.json 으로 묶습니다. GitHub Pages(정적) 판이 서버 없이도
 * 이미 등록된 책을 바로 보여 줄 수 있게 하려는 것입니다.
 *
 * 사용:
 *   node tools/build-books-json.js                 # public/data/books.json 다시 만들기
 *   node tools/build-books-json.js --out tmp/books.json
 *   node tools/build-books-json.js --parent <페이지 id>
 *
 * 노션은 이 작업 환경에 연결된 `notion` 명령으로 읽습니다(토큰을 다루지 않음).
 * 책 본문은 netlify/functions/zh-books.js 의 readBookText 와 같은 규칙으로 이어 붙입니다
 * (문단 블록 하나면 그대로, 여러 개면 줄바꿈으로 잇고 빈 줄을 정리).
 * 책 언어는 노션 페이지 아이콘을 CLI 가 보여 주지 않아 본문에서 알아냅니다
 * (zh-reader.js 의 detectLangCode — 앱이 아이콘 없는 책에 쓰는 규칙과 같음).
 */
'use strict';

const { execSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const Zh = require(path.join(ROOT, 'public', 'js', 'zh-reader.js'));

/** '중국어 책 DB' 페이지 (자료 목록 422b91ef-12f0-816f-a00f-febc924bff30 의 하위 페이지) */
const DEFAULT_PARENT = '426b91ef-12f0-80f5-8b3c-f2fe3aa31ce8';
const DEFAULT_OUT = path.join(ROOT, 'public', 'data', 'books.json');

/** zh-books.js 의 TEXT_BLOCK_TYPES 와 같게 유지합니다. */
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

function arg(name, fallback) {
  const i = process.argv.indexOf('--' + name);
  if (i < 0) return fallback;
  const value = process.argv[i + 1];
  return value && value.charAt(0) !== '-' ? value : fallback;
}

/** `notion …` 명령의 JSON 출력을 읽습니다. */
function notionJson(args) {
  let raw = '';
  try {
    raw = execSync('notion ' + args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (err) {
    const detail = String((err && (err.stdout || err.message)) || '');
    throw new Error('notion ' + args + ' 실패: ' + detail.slice(0, 400));
  }
  const start = raw.indexOf('{');
  if (start < 0) throw new Error('notion ' + args + ' 출력에서 JSON 을 찾지 못했습니다');
  const json = JSON.parse(raw.slice(start));
  if (!json || json.ok !== true) {
    throw new Error('notion ' + args + ' 오류: ' + ((json && (json.message || json.code)) || 'unknown'));
  }
  return json.data;
}

/** 책 본문 — zh-books.js 의 readBookText 와 같은 규칙 */
function blockTexts(blocks) {
  return (blocks || [])
    .filter((b) => b && TEXT_BLOCK_TYPES.indexOf(b.type) >= 0 && !b.archived && !b.in_trash)
    .map((b) => String(b.text == null ? '' : b.text));
}

function readBookText(blocks) {
  const texts = blockTexts(blocks);
  if (texts.length === 1) return texts[0];
  return texts.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

function todayInShanghai() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function main() {
  const parentId = arg('parent', DEFAULT_PARENT);
  const outPath = path.resolve(arg('out', DEFAULT_OUT));

  const parent = notionJson('blocks list ' + parentId);
  const children = (parent.blocks || []).filter((b) => b && b.type === 'child_page');
  // 노션 페이지의 하위 페이지는 만든 순서대로 붙습니다 — 앱(서버 판)처럼 최근 책이 앞에 오게 뒤집습니다.
  const pages = children.slice().reverse();

  const books = pages.map((page) => {
    const detail = notionJson('blocks list ' + page.id);
    const text = readBookText(detail.blocks);
    const lang = Zh.detectLangCode(text) || 'zh';
    const book = {
      id: page.id,
      title: String((detail.block && detail.block.text) || page.text || '내 책'),
      lang: lang,
      text: text,
      // 노션 CLI 출력에는 만든 날짜가 없어 고친 날짜만 담습니다(카드 날짜 표시에 씀).
      updatedAt: (detail.block && detail.block.last_edited_time) || page.last_edited_time || '',
    };
    if (!text.trim()) throw new Error('본문이 비어 있는 책: ' + book.title + ' (' + book.id + ')');
    return book;
  });

  const payload = {
    meta: {
      title: '내 책 — 노션 책 DB 묶음',
      source: '노션 ‘중국어 책 DB’ 하위 페이지(앱 📖 내 책 읽기)',
      parentId: parentId,
      generated: todayInShanghai(),
      count: books.length,
      note:
        'GitHub Pages(정적) 판이 서버 없이도 이미 등록된 책을 바로 열 수 있게 미리 담아 둔 파일입니다. ' +
        '새 책·고친 책은 Netlify 판에서 노션에 저장되고, 이 파일은 node tools/build-books-json.js 로 다시 만듭니다.',
    },
    books: books,
  };

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(payload, null, 2) + '\n', 'utf8');

  books.forEach((b, i) => {
    console.log('  ' + (i + 1) + '. ' + b.lang + ' · ' + b.title + ' — ' + b.text.length + '자');
  });
  console.log('\n' + books.length + '권 → ' + path.relative(ROOT, outPath));
}

try {
  main();
} catch (err) {
  console.error((err && err.message) || err);
  process.exitCode = 1;
}
