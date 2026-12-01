/**
 * GitHub Pages 호환 검사 — 서브패스(/multilingual/) 배포에서도 404 없이 도는지
 * 실행: node tests/pages.test.js
 *
 * 왜 필요한가
 *  · GitHub Pages 는 https://cc1825.github.io/multilingual/ 처럼 하위 경로로 열린다.
 *    '/css/styles.css', '/sw.js' 같은 루트 절대경로는 그 주소에서 404 가 된다.
 *  · 노션 기록·사진 OCR·번역은 Netlify 함수(/.netlify/functions/...)가 있어야 하므로
 *    정적 호스팅에서는 '부르지 않는' 것이 맞다(404 네트워크 오류 0건).
 *  · 반대로 Netlify 배포본(candy-playground.netlify.app)에서는 이 기능이 그대로 남아야 한다.
 */
'use strict';

const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const PUB = path.join(ROOT, 'public');
const HTML = fs.readFileSync(path.join(PUB, 'index.html'), 'utf8');
const CSS = fs.readFileSync(path.join(PUB, 'css', 'styles.css'), 'utf8');
const APP = fs.readFileSync(path.join(PUB, 'js', 'app.js'), 'utf8');
const ZH = fs.readFileSync(path.join(PUB, 'js', 'zh-reader.js'), 'utf8');
const SW = fs.readFileSync(path.join(PUB, 'sw.js'), 'utf8');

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

/** index.html 의 href/src 에 루트 절대경로(/)가 남아 있는지 */
function rootAbsoluteAttrs(html) {
  const out = [];
  const re = /(?:href|src)="(\/[^/][^"]*)"/g;
  let m;
  while ((m = re.exec(html))) out.push(m[1]);
  return out;
}

/** 한 함수 본문(중괄호 균형)을 꺼낸다 — STATIC 분기 위치를 순서로 확인하려고 */
function functionBody(src, header) {
  const start = src.indexOf(header);
  assert.ok(start >= 0, '함수를 찾지 못했습니다: ' + header);
  let i = src.indexOf('{', start);
  let depth = 0;
  for (; i < src.length; i += 1) {
    if (src[i] === '{') depth += 1;
    else if (src[i] === '}') {
      depth -= 1;
      if (depth === 0) return src.slice(start, i + 1);
    }
  }
  throw new Error('함수 본문을 읽지 못했습니다: ' + header);
}

console.log('\n[GitHub Pages 서브패스 호환]');

check('index.html 에 루트 절대경로(href="/…", src="/…")가 없다', () => {
  const bad = rootAbsoluteAttrs(HTML);
  assert.deepStrictEqual(bad, [], '서브패스에서 404 가 되는 경로: ' + bad.join(', '));
});

check('index.html 이 정적 모드를 가장 먼저 판별해 html.static-mode 를 붙인다', () => {
  assert.ok(HTML.includes('window.__STATIC_MODE__'), '정적 모드 표시가 없습니다');
  assert.ok(HTML.includes("document.documentElement.className += ' static-mode'"), 'static-mode 클래스를 붙이지 않습니다');
  const scriptIdx = HTML.indexOf('window.__STATIC_MODE__');
  const cssIdx = HTML.indexOf('./css/styles.css');
  assert.ok(scriptIdx > 0 && scriptIdx < cssIdx, '모드 판별 스크립트가 CSS 뒤에 있습니다');
});

check('매니페스트가 상대경로 id·start_url·scope·icons 를 쓴다', () => {
  const m = JSON.parse(fs.readFileSync(path.join(PUB, 'manifest.webmanifest'), 'utf8'));
  assert.strictEqual(m.id, './');
  assert.strictEqual(m.start_url, './');
  assert.strictEqual(m.scope, './');
  m.icons.forEach((icon) => assert.ok(!/^\//.test(icon.src), '아이콘 루트 경로: ' + icon.src));
});

check('서비스 워커의 미리 캐시 목록이 모두 상대경로다', () => {
  const list = SW.slice(SW.indexOf('var PRECACHE = ['), SW.indexOf('];', SW.indexOf('var PRECACHE = [')));
  const urls = Array.from(list.matchAll(/'([^']+)'/g)).map((x) => x[1]);
  assert.ok(urls.length >= 8, '미리 캐시 목록이 비었습니다');
  const bad = urls.filter((u) => u.charAt(0) === '/');
  assert.deepStrictEqual(bad, [], '루트 절대경로: ' + bad.join(', '));
  assert.ok(SW.includes("caches.match(BASE + 'index.html')"), '오프라인 첫 화면 대체가 자기 위치 기준이 아닙니다');
});

check('앱이 등록하는 서비스 워커 경로가 상대경로다', () => {
  assert.ok(APP.includes("register('sw.js')"), "등록 경로가 'sw.js' 가 아닙니다");
  assert.ok(!APP.includes("register('/sw.js')"), "루트 경로 '/sw.js' 가 남아 있습니다");
});

check('css·js 안에 루트 절대경로 리소스가 없다', () => {
  [APP, ZH].forEach((src) => {
    const bad = Array.from(src.matchAll(/['"](\/(?:css|js|data|vendor|icon)[^'"]*)['"]/g)).map((x) => x[1]);
    assert.deepStrictEqual(bad, [], '루트 절대경로: ' + bad.join(', '));
  });
  assert.ok(!/url\(['"]?\//.test(CSS), 'CSS 에 루트 절대경로 url() 이 있습니다');
});

check('정적 모드에서 앱이 자료·기록 함수를 부르지 않는다 (분기가 fetch 앞)', () => {
  const loadLibrary = functionBody(APP, 'function loadLibrary(');
  assert.ok(loadLibrary.indexOf('if (STATIC)') >= 0, 'loadLibrary 에 정적 모드 분기가 없습니다');
  assert.ok(loadLibrary.indexOf('if (STATIC)') < loadLibrary.indexOf('fetchJson(LIB_API)'), 'STATIC 분기가 함수 호출 뒤에 있습니다');

  const post = functionBody(APP, 'function postRecord(');
  assert.ok(post.indexOf('if (STATIC)') < post.indexOf('fetch(API'), 'postRecord 에 정적 모드 분기가 없거나 뒤에 있습니다');

  const records = functionBody(APP, 'function loadRecords(');
  assert.ok(records.indexOf("state.sync = 'static'") >= 0, 'loadRecords 에 정적 모드 분기가 없습니다');
  assert.ok(records.indexOf("state.sync = 'static'") < records.indexOf('fetch(API'), '정적 분기가 기록 함수 호출 뒤에 있습니다');
});

check('책 목록 묶음(books.json)은 정적 모드에서만, 상대경로로 부른다', () => {
  const loadBundle = functionBody(ZH, 'function loadBundle(');
  assert.ok(loadBundle.indexOf('if (!STATIC') >= 0, 'loadBundle 이 정적 모드에서만 돌지 않습니다');
  assert.ok(ZH.includes("var BUNDLE_URL = 'data/books.json'"), 'books.json 경로가 상대경로가 아닙니다');
  assert.ok(loadBundle.indexOf('assetUrl(BUNDLE_URL)') >= 0, 'books.json 을 서브패스 기준으로 부르지 않습니다');
  assert.ok(loadBundle.indexOf('BOOKS_API') < 0, '정적 판 묶음이 노션 함수를 부릅니다');
  const precache = SW.slice(SW.indexOf('var PRECACHE = ['), SW.indexOf('];', SW.indexOf('var PRECACHE = [')));
  assert.ok(precache.includes("'./data/books.json'"), '서비스 워커 미리 캐시에 books.json 이 없습니다');
  const exp = functionBody(ZH, 'function exportBooks(');
  assert.ok(exp.includes('!b.bundleCopy'), '내보내기에 노션 책 사본이 섮입니다(노션에 중복이 생김)');
});

check('정적 모드에서 zh-reader 가 책 DB·번역 함수를 부르지 않는다', () => {
  const canSync = functionBody(ZH, 'function canSync(');
  assert.ok(canSync.includes('STATIC'), 'canSync 가 정적 모드를 보지 않습니다');
  const callTranslate = functionBody(ZH, 'function callTranslate(');
  assert.ok(callTranslate.indexOf('STATIC') >= 0 && callTranslate.indexOf('STATIC') < callTranslate.indexOf('fetch(API'), 'callTranslate 가 정적 모드에서 막히지 않습니다');
  const translateMissing = functionBody(ZH, 'function translateMissing(');
  assert.ok(translateMissing.indexOf('STATIC') >= 0, 'translateMissing 이 정적 모드를 보지 않습니다');
  const ocr = functionBody(ZH, 'function recognizeFiles(');
  assert.ok(ocr.includes('STATIC'), 'recognizeFiles 가 정적 모드를 보지 않습니다');
  assert.ok(!ZH.includes("'/vendor/tesseract/"), 'OCR 워커 경로가 루트 절대경로입니다');
});

check('CSS 가 정적 모드에서만 노션·사진 화면을 숨긴다', () => {
  assert.ok(CSS.includes('html.static-mode .netlify-only'), 'netlify-only 숨김 규칙이 없습니다');
  assert.ok(CSS.includes('html:not(.static-mode) .static-only'), 'static-only 숨김 규칙이 없습니다');
  assert.ok(HTML.includes('class="zh-capture'), '사진 읽기 영역을 찾지 못했습니다');
  assert.ok(/id="zhCamera"[^>]*netlify-only/.test(HTML), '사진 찍기 버튼이 정적 모드에서 숨겨지지 않습니다');
  assert.ok(/class="mini-btn file-btn netlify-only"/.test(HTML), '앨범 버튼이 정적 모드에서 숨겨지지 않습니다');
});

check('GitHub Pages 가 Jekyll 처리 없이 그대로 올리도록 .nojekyll 이 있다', () => {
  assert.ok(fs.existsSync(path.join(PUB, '.nojekyll')), 'public/.nojekyll 이 없습니다');
});

check('Netlify 기능은 그대로 남아 있다 (회귀 방지)', () => {
  assert.ok(APP.includes("var API = '/.netlify/functions/notion-log'"));
  assert.ok(APP.includes("var LIB_API = '/.netlify/functions/library'"));
  assert.ok(ZH.includes("var BOOKS_API = '/.netlify/functions/zh-books'"));
  assert.ok(ZH.includes("var API = '/.netlify/functions/zh-translate'"));
  assert.ok(!/STATIC\s*=\s*true/.test(APP), 'STATIC 이 상시 true 로 고정되면 Netlify 기능이 죽습니다');
});

const passed = checks.filter(Boolean).length;
console.log('\n' + passed + '/' + checks.length + ' 통과');
if (passed !== checks.length) process.exit(1);
