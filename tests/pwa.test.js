/**
 * PWA 설정 검사 — 홈 화면에 추가했을 때 사파리 브라우저가 아니라 앱으로 열리게 하는 조건
 * 실행: node tests/pwa.test.js
 *
 * 2026-11-25 라이브 사고: /manifest.webmanifest 가 application/octet-stream 으로 내려오고
 * nosniff 가 걸려 있어 iOS가 매니페스트를 읽지 못했고, 홈 화면 추가가 북마크로 동작했다.
 * 같은 실수가 다시 들어가지 않도록 파일·헤더·등록 코드를 함께 검사한다.
 */
'use strict';

const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const TOML = fs.readFileSync(path.join(ROOT, 'netlify.toml'), 'utf8');
const HTML = fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8');
const APP = fs.readFileSync(path.join(ROOT, 'public', 'js', 'app.js'), 'utf8');
const SW_PATH = path.join(ROOT, 'public', 'sw.js');
const SW = fs.readFileSync(SW_PATH, 'utf8');
const MANIFEST = JSON.parse(fs.readFileSync(path.join(ROOT, 'public', 'manifest.webmanifest'), 'utf8'));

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

/* netlify.toml 에서 for = "..." 규칙의 values 블록을 꺼낸다 */
function headerBlock(forPath) {
  const re = new RegExp('\\[\\[headers\\]\\]\\s*\\n\\s*for\\s*=\\s*"' + forPath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '"[\\s\\S]*?\\[headers\\.values\\]([\\s\\S]*?)(?=\\n\\[|$)');
  const m = TOML.match(re);
  return m ? m[1] : null;
}

console.log('\n[PWA — 홈 화면 앱 설치 조건]');

check('매니페스트 헤더가 application/manifest+json 으로 지정되어 있다', () => {
  const block = headerBlock('/manifest.webmanifest');
  assert.ok(block, 'netlify.toml 에 /manifest.webmanifest 헤더 규칙이 없습니다');
  assert.ok(/Content-Type\s*=\s*"application\/manifest\+json/.test(block), 'Content-Type 이 application/manifest+json 이 아닙니다');
  assert.ok(/Cache-Control\s*=\s*"no-cache"/.test(block), 'Cache-Control: no-cache 가 없습니다');
});

check('/manifest.json 도 같은 타입으로 지정되어 있다', () => {
  const block = headerBlock('/manifest.json');
  assert.ok(block, '/manifest.json 헤더 규칙이 없습니다');
  assert.ok(/Content-Type\s*=\s*"application\/manifest\+json/.test(block));
});

check('start_url·scope 가 상대 경로다 (Netlify 루트·GitHub Pages /multilingual/ 양쪽)', () => {
  assert.strictEqual(MANIFEST.start_url, './', 'start_url 이 "./" 가 아닙니다: ' + MANIFEST.start_url);
  assert.strictEqual(MANIFEST.scope, './', 'scope 가 "./" 가 아닙니다: ' + MANIFEST.scope);
});

check('display 가 standalone 이다', () => {
  assert.strictEqual(MANIFEST.display, 'standalone');
});

check('매니페스트 아이콘 192·512 가 실제 파일로 있다', () => {
  const sizes = (MANIFEST.icons || []).map((i) => i.sizes);
  assert.ok(sizes.includes('192x192'), '192x192 아이콘 선언 없음');
  assert.ok(sizes.includes('512x512'), '512x512 아이콘 선언 없음');
  for (const icon of MANIFEST.icons) {
    assert.ok(!/^\//.test(icon.src), '아이콘 경로가 루트 절대경로입니다(서브패스에서 404): ' + icon.src);
    assert.ok(fs.existsSync(path.join(ROOT, 'public', icon.src)), '아이콘 파일 없음: ' + icon.src);
  }
});

check('index.html 이 매니페스트를 상대 경로로 연결한다', () => {
  assert.ok(HTML.includes('<link rel="manifest" href="./manifest.webmanifest" />'), 'manifest 링크가 ./manifest.webmanifest 가 아닙니다');
  assert.ok(!/href="\/(css|js|icon|manifest|data)/.test(HTML), 'index.html 에 루트 절대경로가 남아 있습니다');
  assert.ok(HTML.includes('name="apple-mobile-web-app-capable"'), 'apple-mobile-web-app-capable 메타가 없습니다');
});

check('sw.js 가 있고 함수·API 는 그대로 통과시킨다', () => {
  assert.ok(fs.existsSync(SW_PATH), 'public/sw.js 가 없습니다');
  assert.ok(SW.includes("addEventListener('fetch'"), 'fetch 핸들러가 없습니다');
  assert.ok(SW.includes('/.netlify/functions/'), '/.netlify/functions/ 통과 규칙이 없습니다');
  assert.ok(!/cache\.put\([^)]*\.netlify\/functions/.test(SW), '함수 응답을 캐시하면 안 됩니다');
});

check('app.js 가 http(s) 에서만 sw.js 를 등록한다', () => {
  assert.ok(APP.includes("'serviceWorker' in navigator"), '서비스 워커 등록 코드가 없습니다');
  assert.ok(APP.includes("navigator.serviceWorker.register('sw.js')"), 'sw.js 등록이 상대 경로가 아닙니다(서브패스에서 404)');
  assert.ok(APP.includes("window.location.protocol.indexOf('http') === 0"), 'file:// 미리보기 보호 조건이 없습니다');
});

const passed = checks.filter(Boolean).length;
console.log('\n' + passed + '/' + checks.length + ' 통과');
if (passed !== checks.length) process.exit(1);
