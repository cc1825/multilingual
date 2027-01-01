/**
 * 은서의 다국어 놀이터 — 서비스 워커
 *
 * 목적: iOS(홈 화면 추가)·Android Chrome 이 이 사이트를 "설치 가능한 앱"으로 인식하게 한다.
 * 방식: 네트워크 우선(network-first). 항상 최신 파일을 먼저 받아 보여 주고,
 *       오프라인이거나 네트워크가 실패할 때만 캐시를 쓴다.
 * 통과: /.netlify/functions/* 와 /api/* (노션 기록·자료 조회), 외부 도메인(유튜브 등)은
 *       손대지 않고 그대로 흘려보낸다.
 * 경로: 모든 경로는 서비스 워커 파일 위치 기준 상대경로다.
 *       Netlify(루트, /sw.js)와 GitHub Pages(/multilingual/sw.js) 양쪽에서 같은 파일이 동작한다.
 */
'use strict';

var CACHE = 'eunseo-playground-v44';
// 서비스 워커 파일 위치(= 배포 서브패스) 기준 — GitHub Pages 의 /multilingual/ 에서도 같게 동작한다
var BASE = new URL('./', self.location.href).href;
// 본문 JSON(data/chapterbooks/*.json)은 책 한 권이 수백 KB~1MB라 설치 때 미리 받지 않고
// 아래 network-first 핸들러가 처음 열 때 런타임 캐시에 담는다.
// 문장 타임스탬프(data/cb_ts/*.json)도 v30 이후의 큰 책들(마법의 성·스위스 가족 로빈슨·닐스의 모험·작은 아씨들, 합계 약 4.0MB)은
// 첫 로딩을 가볍게 두려고 PRECACHE에 넣지 않고 같은 런타임 캐시를 쓴다(앞선 책들의 작은 타임스탬프·표지만 PRECACHE).
// 그림 이야기 본문 JSON(data/storybooks/{lang}/*.json)도 v28부터 같은 런타임 캐시를 쓴다 — v33의 한국어 뜻(data/storybooks/ko/*.json)도 PRECACHE 제외.
// v36 문장 타임스탬프(data/storybooks/ts/zh.json, 약 77KB)는 작아서 PRECACHE 에 넣는다(오프라인에서도 하이라이트·문장 듣기).
var PRECACHE = [
  './',
  './index.html',
  './css/styles.css',
  './js/drive-sync.js',
  './js/tts.js',
  './js/app.js',
  './js/zh-reader.js',
  './js/chapterbooks.js',
  './js/storybooks.js',
  './js/cn-recitation.js',
  './data/library.json',
  './data/cn-textbook-recitation.json',
  './data/storybooks/index.json',
  './data/storybooks/ts/zh.json',
  './data/chapterbooks/index.json',
  './data/chapterbook_audio.json',
  './data/cb_ts/velveteen-rabbit.json',
  './data/cb_ts/peter-rabbit.json',
  './data/cb_ts/alice.json',
  './data/cb_ts/winnie-the-pooh.json',
  './data/cb_ts/oz.json',
  './data/cb_ts/peter-pan.json',
  './data/cb_ts/secret-garden.json',
  './data/cb_ts/childs-garden-of-verses.json',
  './data/cb_ts/old-mother-west-wind.json',
  './data/cb_ts/house-at-pooh-corner.json',
  './data/cb_ts/through-the-looking-glass.json',
  './data/cb_ts/ozma-of-oz.json',
  './data/cb_ts/daddy-long-legs.json',
  './data/cb_ts/marvelous-land-of-oz.json',
  './data/books.json',
  './data/zh-dict.json',
  './data/chapterbooks/covers/narnia.jpg',
  './data/chapterbooks/covers/oz.jpg',
  './data/chapterbooks/covers/peter-pan.jpg',
  './data/chapterbooks/covers/alice.jpg',
  './data/chapterbooks/covers/winnie-the-pooh.jpg',
  './data/chapterbooks/covers/secret-garden.jpg',
  './data/chapterbooks/covers/velveteen-rabbit.jpg',
  './data/chapterbooks/covers/peter-rabbit.jpg',
  './data/chapterbooks/covers/house-at-pooh-corner.jpg',
  './data/chapterbooks/covers/marvelous-land-of-oz.jpg',
  './data/chapterbooks/covers/ozma-of-oz.jpg',
  './data/chapterbooks/covers/through-the-looking-glass.jpg',
  './data/chapterbooks/covers/childs-garden-of-verses.jpg',
  './data/chapterbooks/covers/old-mother-west-wind.jpg',
  './data/chapterbooks/covers/enchanted-castle.jpg',
  './data/chapterbooks/covers/daddy-long-legs.jpg',
  './data/chapterbooks/covers/swiss-family-robinson.jpg',
  './data/chapterbooks/covers/wonderful-adventures-of-nils.jpg',
  './data/chapterbooks/covers/little-women.jpg',
  './manifest.webmanifest',
  './icon-192.png',
  './icon-512.png',
  // v43 — ✨ 라마몬스 이야기책(8개국어 움직이는 그림책) 카드·그림책·표지
  './lamamons-book1.html',
  './js/lamamons.js',
  './data/lamamons/cover.jpg'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE)
      .then(function (cache) {
        // 일부 파일이 없어도 설치가 계속되도록 개별적으로 담는다
        return Promise.all(PRECACHE.map(function (url) {
          return cache.add(url).catch(function () {});
        }));
      })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys()
      .then(function (keys) {
        return Promise.all(keys.map(function (key) {
          return key === CACHE ? null : caches.delete(key);
        }));
      })
      .then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (event) {
  var request = event.request;

  if (request.method !== 'GET') return;

  var url;
  try {
    url = new URL(request.url);
  } catch (err) {
    return;
  }

  // 다른 도메인(폰트·영상·LibriVox/Internet Archive 원음 MP3 등)은 가로채지 않는다.
  // 외부 MP3 스트리밍은 서비스 워커 캐시를 거치지 않고 브라우저가 직접 206 Range 로 받아야
  // iOS Safari 에서 <audio> 시크·이어 듣기가 깨지지 않는다.
  if (url.origin !== self.location.origin) return;
  if (/(^|\.)(archive\.org|librivox\.org)$/i.test(url.hostname)) return;

  // 서버 함수·API 는 항상 네트워크로 바로 보낸다
  if (url.pathname.indexOf('/.netlify/functions/') >= 0) return;
  if (url.pathname.indexOf('/api/') >= 0) return;

  event.respondWith(
    fetch(request)
      .then(function (response) {
        if (response && response.ok && response.type === 'basic') {
          var copy = response.clone();
          caches.open(CACHE).then(function (cache) {
            cache.put(request, copy).catch(function () {});
          }).catch(function () {});
        }
        return response;
      })
      .catch(function () {
        return caches.match(request).then(function (hit) {
          if (hit) return hit;
          // 화면 이동 요청은 캐시된 첫 화면으로 대신한다 (서브패스에서도 자기 위치 기준)
          if (request.mode === 'navigate') {
            return caches.match(BASE + 'index.html').then(function (page) {
              return page || Response.error();
            });
          }
          return Response.error();
        });
      })
  );
});
