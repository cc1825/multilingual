#!/usr/bin/env node
'use strict';

/**
 * tools/serve-vercel.js
 *
 * Vercel 배포 없이 로컬에서 'Vercel 판' 그대로 확인하는 미니 서버.
 *
 *   node tools/serve-vercel.js [--port 8080] [--env .env.vercel]
 *
 * 흉내내는 것 (vercel.json 과 같은 규칙)
 *   · public/ 을 사이트 루트로 서빙
 *   · /api/<이름>                  → api/<이름>.js   (Vercel Node 함수)
 *   · /.netlify/functions/<이름>   → api/<이름>.js   (vercel.json rewrite)
 *   · 없는 경로는 404 (앱은 상대경로만 쓰므로 그대로 동작)
 *
 * 이 서버는 확인용입니다. 배포에는 쓰이지 않습니다.
 */

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const API_DIR = path.join(ROOT, 'api');

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.gz': 'application/gzip',
  '.wasm': 'application/wasm',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg',
};

function arg(name, fallback) {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

function loadEnv(file) {
  if (!file) return;
  const full = path.isAbsolute(file) ? file : path.join(ROOT, file);
  if (!fs.existsSync(full)) return;
  fs.readFileSync(full, 'utf8')
    .split('\n')
    .forEach((line) => {
      const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
      if (!m) return;
      const value = m[2].replace(/^["']|["']$/g, '');
      if (!process.env[m[1]]) process.env[m[1]] = value;
    });
}

function sendStatic(res, filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const type = TYPES[ext] || 'application/octet-stream';
  res.writeHead(200, {
    'Content-Type': type,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=60',
  });
  fs.createReadStream(filePath).pipe(res);
}

function apiNameFrom(pathname) {
  const m1 = /^\/api\/([A-Za-z0-9_-]+)\/?$/.exec(pathname);
  if (m1) return m1[1];
  const m2 = /^\/\.netlify\/functions\/([A-Za-z0-9_-]+)\/?$/.exec(pathname);
  if (m2) return m2[1];
  return null;
}

function handlerFor(name) {
  if (!name || name.startsWith('_')) return null;
  const file = path.join(API_DIR, name + '.js');
  if (!fs.existsSync(file)) return null;
  delete require.cache[require.resolve(file)];
  const mod = require(file);
  return typeof mod === 'function' ? mod : mod && mod.default;
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://' + (req.headers.host || 'localhost'));
  const pathname = decodeURIComponent(url.pathname);

  const name = apiNameFrom(pathname);
  if (name) {
    const handler = handlerFor(name);
    if (handler) {
      // Vercel 처럼 JSON 본문을 파싱해 req.body 로 넣어 준다
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        const contentType = String(req.headers['content-type'] || '');
        if (raw && /application\/json/i.test(contentType)) {
          try {
            req.body = JSON.parse(raw);
          } catch (err) {
            req.body = raw;
          }
        } else if (raw) {
          req.body = raw;
        }
        Promise.resolve(handler(req, res)).catch((err) => {
          if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ ok: false, code: 'server_error', detail: String(err && err.message) }));
        });
      });
      return;
    }
    res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: false, code: 'function_not_found', name }));
    return;
  }

  let rel = pathname;
  if (rel === '/' || rel === '') rel = '/index.html';
  const filePath = path.join(PUBLIC_DIR, path.normalize(rel));
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403).end('forbidden');
    return;
  }
  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('not found');
      return;
    }
    sendStatic(res, filePath);
  });
});

const port = Number(arg('port', process.env.PORT || 8080));
loadEnv(arg('env', ''));

server.listen(port, () => {
  console.log('Vercel 판 로컬 서버: http://localhost:' + port);
  console.log('  NOTION_TOKEN: ' + (process.env.NOTION_TOKEN ? '있음' : '없음(내장 자료로 동작)'));
  console.log('  NOTION_LIBRARY_ID: ' + (process.env.NOTION_LIBRARY_ID || '(기본값)'));
});
