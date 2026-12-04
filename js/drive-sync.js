/**
 * 은서의 다국어 놀이터 — Google 로그인 + Google Drive 자동 저장 (정적 판)
 *
 * 서버가 없는 GitHub Pages 판에서, 엄마(또는 아이)의 Google 계정으로 로그인해
 *  ① 이 기기의 `내 책`과 `독서 기록`을 Google 드라이브 앱 전용 폴더(appDataFolder)에
 *     `eunseo-playground-backup.json` 한 파일로 저장하고,
 *  ② 다른 기기에서 로그인하면 그 파일을 받아 이 기기 자료와 합친 뒤(병합) 다시 올린다.
 *
 * 쓰는 구글 기능
 *  · Google Identity Services — https://accounts.google.com/gsi/client (OAuth 토큰만 받는다)
 *  · Google Drive REST API — files.list / files.get?alt=media / upload(drive/v3/files)
 *  · 권한(scope)은 https://www.googleapis.com/auth/drive.appdata 하나뿐 —
 *    이 앱이 만든 숨은 폴더 밖의 드라이브 파일은 보지도 건드리지도 못한다.
 *
 * 안전 규칙
 *  · Client ID 가 비어 있으면(개발 전) 네트워크 요청을 하나도 하지 않고 '준비 중' 화면만 보여 준다.
 *  · 토큰은 메모리에만 두고 localStorage 에 남기지 않는다.
 *  · 책·기록은 이 기기(localStorage)가 원본이고, 드라이브는 백업·동기화 사본이다.
 *    그래서 드라이브가 사라져도 기기 자료는 그대로다.
 *
 * 테스트: node tests/gdrive.test.js (같은 함수를 브라우저에서도 그대로 쓴다)
 */
(function (root) {
  'use strict';

  /** ── 여기에 Google Cloud Console 에서 만든 '웹 애플리케이션' OAuth 클라이언트 ID 를 넣는다.
   *     (승인된 자바스크립트 출처: https://cc1825.github.io)
   *     비어 있으면 화면은 'Google 로그인 준비 중' 상태로만 보인다. */
  var GOOGLE_CLIENT_ID = '';

  var LS_CLIENT = 'eunseo.gdrive.client-id.v1';   // 개발·시험용 Client ID (상수보다 우선하지 않는다)
  var LS_STATE = 'eunseo.gdrive.state.v1';        // { fileId, lastSyncAt, deleted:{} }
  var LS_BOOKS = 'eunseo.books.v2';               // zh-reader.js 의 책 저장 키
  var LS_LOGS = 'eunseo.logs.v1';                 // app.js 의 독서 기록 저장 키
  var SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
  var FILE_NAME = 'eunseo-playground-backup.json';
  var APP_TAG = 'eunseo-playground-backup';
  var GIS_SRC = 'https://accounts.google.com/gsi/client';
  var DRIVE_FILES = 'https://www.googleapis.com/drive/v3/files';
  var DRIVE_UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
  var SAVE_DELAY = 2500;      // 책·기록이 바뀐 뒤 드라이브에 올리기까지 (debounce)
  var MAX_RECORDS = 300;      // app.js saveLocal 과 같은 상한

  var state = {
    phase: 'idle',            // idle | connecting | syncing | synced | error
    token: '',
    tokenUntil: 0,
    fileId: '',
    lastSyncAt: 0,
    lastError: '',
    busy: false,
    deleted: {},              // 'book:<id>' | 'record:<key>' → 지운 시각(ISO)
    autoSaveTimer: 0,
    applying: false,          // 병합 결과를 localStorage 에 쓰는 중 (다시 올리지 않게)
    patched: false,
    inited: false,
    client: null,             // google.accounts.oauth2 토큰 클라이언트
    pending: null,            // 토큰을 기다리는 { resolve, reject, timer }
    gis: null                 // 구글 스크립트 로딩 Promise
  };

  /* ------------------------------------------------------------- 작은 도구 */
  function $(sel) { return root.document ? root.document.querySelector(sel) : null; }

  function readLS(key, fallback) {
    try {
      var raw = root.localStorage.getItem(key);
      if (raw) return JSON.parse(raw);
    } catch (e) { /* 사생활 보호 모드 */ }
    return fallback;
  }

  function writeLS(key, value) {
    try { root.localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* 용량 초과 등 */ }
  }

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  function clockText(ts) {
    if (!ts) return '';
    var d = new Date(ts);
    if (isNaN(d.getTime())) return '';
    return pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  /** ISO 문자열·날짜 문자열을 밀리초로 — 못 읽으면 0(가장 오래된 것) */
  function stamp(value) {
    if (!value) return 0;
    var t = Date.parse(String(value));
    return isNaN(t) ? 0 : t;
  }

  /** 지금 시각 ISO */
  function nowISO() { return new Date().toISOString(); }

  /* ------------------------------------------------------------ Client ID */
  function clientId() {
    var fixed = String(GOOGLE_CLIENT_ID || '').trim();
    if (fixed) return fixed;
    var saved = '';
    try { saved = String(root.localStorage.getItem(LS_CLIENT) || '').trim(); } catch (e) { saved = ''; }
    // google 이 아닌 값은 Client ID 로 보지 않는다 (오타로 GSI 를 부르면 콘솔 오류가 난다)
    return /\.apps\.googleusercontent\.com$/.test(saved) ? saved : '';
  }

  function configured() { return Boolean(clientId()); }

  function setClientId(id) {
    var value = String(id || '').trim();
    try {
      if (value) root.localStorage.setItem(LS_CLIENT, value);
      else root.localStorage.removeItem(LS_CLIENT);
    } catch (e) { /* 무시 */ }
    state.client = null;
    render();
  }

  /* ---------------------------------------------------------- 저장된 상태 */
  function loadState() {
    var saved = readLS(LS_STATE, null) || {};
    state.fileId = String(saved.fileId || '');
    state.lastSyncAt = Number(saved.lastSyncAt) || 0;
    state.deleted = (saved.deleted && typeof saved.deleted === 'object') ? saved.deleted : {};
  }

  function persistState() {
    writeLS(LS_STATE, {
      fileId: state.fileId,
      lastSyncAt: state.lastSyncAt,
      deleted: state.deleted
    });
  }

  /* ------------------------------------------------------------- 이 기기 자료 */
  /** 드라이브에 올릴 책 — books.json 에서 담은 사본(bundleCopy)은 뺀다(이미 책 파일에 있다) */
  function localBooks() {
    var list = readLS(LS_BOOKS, []);
    if (!Array.isArray(list)) return [];
    return list.filter(function (b) { return b && typeof b === 'object' && !b.bundleCopy; });
  }

  function localRecords() {
    var list = readLS(LS_LOGS, []);
    if (!Array.isArray(list)) return [];
    return list.filter(function (r) { return r && typeof r === 'object' && r.title; });
  }

  /** 같은 책을 가리키는 열쇠 — id 가 있으면 id, 없으면 언어+제목 */
  function bookKey(book) {
    if (!book) return '';
    if (book.id) return 'id:' + String(book.id);
    return 'title:' + String(book.lang || '') + '|' + String(book.title || '').trim().toLowerCase();
  }

  /** 같은 기록을 가리키는 열쇠 — app.js 의 recordKey 와 같은 규칙 */
  function recordKey(rec) {
    if (!rec) return '';
    return [rec.date, rec.title, rec.language, rec.isbn].join('|');
  }

  function bookTime(book) {
    return Math.max(stamp(book && book.updatedAt), stamp(book && book.textAt), stamp(book && book.createdAt));
  }

  function recordTime(rec) {
    return Math.max(stamp(rec && rec.updatedAt), stamp(rec && rec.createdTime));
  }

  /** 백업 파일 한 개 — 이 기기의 책·기록 + 지운 표시 */
  function buildBackup() {
    var books = localBooks().map(function (b) {
      var copy = {};
      Object.keys(b).forEach(function (k) {
        if (k === 'bundleCopy' || k === 'fromBundle') return;   // 기기 전용 표시는 올리지 않는다
        copy[k] = b[k];
      });
      return copy;
    });
    var records = localRecords().slice(0, MAX_RECORDS);
    return {
      app: APP_TAG,
      version: 1,
      savedAt: nowISO(),
      counts: { books: books.length, records: records.length },
      deleted: state.deleted,
      books: books,
      records: records
    };
  }

  /** 드라이브에서 받은 JSON 을 믿을 수 있는 모양으로 */
  function parseBackup(json) {
    var out = { books: [], records: [], deleted: {} };
    if (!json || typeof json !== 'object') return out;
    if (Array.isArray(json.books)) out.books = json.books.filter(function (b) { return b && typeof b === 'object'; });
    if (Array.isArray(json.records)) out.records = json.records.filter(function (r) { return r && typeof r === 'object'; });
    if (json.deleted && typeof json.deleted === 'object') {
      Object.keys(json.deleted).forEach(function (k) { out.deleted[k] = String(json.deleted[k] || ''); });
    }
    return out;
  }

  /**
   * 이 기기(local)와 드라이브(remote)를 합친다.
   *  · 책: 같은 열쇠면 고친 시각(updatedAt)이 더 새로운 쪽
   *  · 기록: 같은 열쇠(날짜·제목·언어·ISBN)면 만든/고친 시각이 더 새로운 쪽
   *  · 지운 표시(deleted)가 그 자료보다 나중이면 되살리지 않는다
   * 반환: { books, records, deleted, added: { books, records }, tookRemote: { books, records } }
   */
  function mergeBackup(local, remote) {
    local = parseBackup(local);
    remote = parseBackup(remote);

    // 지운 표시는 둘을 합쳐 더 최근 시각을 남긴다
    var deleted = {};
    [local.deleted, remote.deleted].forEach(function (map) {
      Object.keys(map || {}).forEach(function (key) {
        var t = stamp(map[key]);
        if (!deleted[key] || t > stamp(deleted[key])) deleted[key] = map[key] || nowISO();
      });
    });

    function tombstoned(key, time) {
      if (!Object.prototype.hasOwnProperty.call(deleted, key)) return false;
      return stamp(deleted[key]) >= time;
    }

    var books = [];
    var byKey = {};
    var addedBooks = 0;
    var tookRemoteBooks = 0;

    local.books.forEach(function (b) {
      var key = bookKey(b);
      if (!key) return;
      if (tombstoned('book:' + (b.id ? String(b.id) : key), bookTime(b))) return;
      if (byKey[key]) return;
      byKey[key] = { book: b, from: 'local' };
      books.push(byKey[key]);
    });

    remote.books.forEach(function (b) {
      var key = bookKey(b);
      if (!key) return;
      var slot = byKey[key];
      var idKey = 'book:' + (b.id ? String(b.id) : key);
      if (tombstoned(idKey, bookTime(b))) return;
      if (!slot) {
        if (tombstoned('book:' + key, bookTime(b))) return;
        byKey[key] = { book: b, from: 'remote' };
        books.push(byKey[key]);
        addedBooks += 1;
        return;
      }
      if (slot.from === 'local' && bookTime(b) > bookTime(slot.book)) {
        slot.book = b;
        slot.from = 'remote';
        tookRemoteBooks += 1;
      }
    });

    var records = [];
    var recByKey = {};
    var addedRecords = 0;
    var tookRemoteRecords = 0;

    local.records.forEach(function (r) {
      var key = recordKey(r);
      if (!key) return;
      if (tombstoned('record:' + key, recordTime(r))) return;
      if (recByKey[key]) return;
      recByKey[key] = { rec: r, from: 'local' };
      records.push(recByKey[key]);
    });

    remote.records.forEach(function (r) {
      var key = recordKey(r);
      if (!key) return;
      if (tombstoned('record:' + key, recordTime(r))) return;
      var slot = recByKey[key];
      if (!slot) {
        recByKey[key] = { rec: r, from: 'remote' };
        records.push(recByKey[key]);
        addedRecords += 1;
        return;
      }
      if (slot.from === 'local' && recordTime(r) > recordTime(slot.rec)) {
        slot.rec = r;
        slot.from = 'remote';
        tookRemoteRecords += 1;
      }
    });

    var orderedRecords = records.map(function (x) { return x.rec; }).sort(function (a, b) {
      var da = String(a.date || '');
      var db = String(b.date || '');
      if (da !== db) return da < db ? 1 : -1;
      return recordTime(b) - recordTime(a);
    }).slice(0, MAX_RECORDS);

    return {
      books: books.map(function (x) { return x.book; }),
      records: orderedRecords,
      deleted: deleted,
      added: { books: addedBooks, records: addedRecords },
      tookRemote: { books: tookRemoteBooks, records: tookRemoteRecords }
    };
  }

  /** 병합 결과를 이 기기 저장소에 반영하고 화면에 알린다 */
  function applyMerged(merged) {
    state.applying = true;
    try {
      if (merged.books && merged.books.length >= 0) writeLS(LS_BOOKS, merged.books);
      if (merged.records && merged.records.length >= 0) writeLS(LS_LOGS, merged.records.slice(0, MAX_RECORDS));
      state.deleted = merged.deleted || state.deleted;
      persistState();
    } finally {
      state.applying = false;
    }
    notifyDataMerged();
  }

  function notifyDataMerged() {
    if (!root.document || !root.CustomEvent) return;
    try {
      root.document.dispatchEvent(new root.CustomEvent('eunseo:data-merged', { detail: { by: 'google-drive' } }));
    } catch (e) { /* 예전 브라우저 */ }
  }

  /* ------------------------------------------------------------- 네트워크 */
  function loadGis() {
    if (state.gis) return state.gis;
    var existing = root.google && root.google.accounts && root.google.accounts.oauth2;
    if (existing) { state.gis = Promise.resolve(root.google); return state.gis; }
    state.gis = new Promise(function (resolve, reject) {
      if (!root.document) { reject({ code: 'gis' }); return; }
      var s = root.document.createElement('script');
      s.src = GIS_SRC;
      s.async = true;
      s.defer = true;
      s.onload = function () {
        if (root.google && root.google.accounts && root.google.accounts.oauth2) resolve(root.google);
        else reject({ code: 'gis' });
      };
      s.onerror = function () { reject({ code: 'gis' }); };
      root.document.head.appendChild(s);
    }).catch(function (err) {
      state.gis = null;
      throw err;
    });
    return state.gis;
  }

  function isSignedIn() {
    return Boolean(state.token) && Date.now() < state.tokenUntil - 60 * 1000;
  }

  function clearToken() {
    state.token = '';
    state.tokenUntil = 0;
  }

  function onToken(resp) {
    var pending = state.pending;
    state.pending = null;
    if (pending && pending.timer) root.clearTimeout(pending.timer);
    if (resp && resp.access_token) {
      state.token = String(resp.access_token);
      var life = Number(resp.expires_in) || 3600;
      state.tokenUntil = Date.now() + Math.max(60, life) * 1000;
      if (pending) pending.resolve(state.token);
      return;
    }
    if (pending) pending.reject({ code: 'auth', detail: (resp && resp.error) || 'no_token' });
  }

  function onTokenError(err) {
    var pending = state.pending;
    state.pending = null;
    if (pending && pending.timer) root.clearTimeout(pending.timer);
    if (pending) pending.reject({ code: 'auth', detail: (err && (err.type || err.message)) || 'auth' });
  }

  function ensureClient() {
    if (state.client) return Promise.resolve(state.client);
    return loadGis().then(function (google) {
      if (state.client) return state.client;
      if (!configured()) throw { code: 'client_id' };
      state.client = google.accounts.oauth2.initTokenClient({
        client_id: clientId(),
        scope: SCOPE,
        callback: onToken,
        error_callback: onTokenError
      });
      return state.client;
    });
  }

  /** OAuth 토큰 — 있으면 그대로, 없으면 구글 로그인 창을 띄운다 */
  function getToken() {
    if (isSignedIn()) return Promise.resolve(state.token);
    return ensureClient().then(function (client) {
      return new Promise(function (resolve, reject) {
        var timer = root.setTimeout(function () {
          if (!state.pending) return;
          state.pending = null;
          reject({ code: 'timeout' });
        }, 90000);
        state.pending = { resolve: resolve, reject: reject, timer: timer };
        try {
          client.requestAccessToken();
        } catch (e) {
          state.pending = null;
          root.clearTimeout(timer);
          reject({ code: 'gis' });
        }
      });
    });
  }

  /** Drive REST 호출 — 토큰을 붙이고, 401 이면 토큰을 버려 다음에 다시 로그인하게 한다 */
  function driveFetch(url, opts) {
    opts = opts || {};
    var headers = {};
    Object.keys(opts.headers || {}).forEach(function (k) { headers[k] = opts.headers[k]; });
    if (state.token) headers.Authorization = 'Bearer ' + state.token;
    return root.fetch(url, {
      method: opts.method || 'GET',
      headers: headers,
      body: opts.body
    }).then(function (res) {
      if (res.status === 401) {
        clearToken();
        throw { code: 'auth', status: 401 };
      }
      if (!res.ok) {
        return res.text().then(function (text) {
          throw { code: 'http', status: res.status, detail: String(text || '').slice(0, 300) };
        });
      }
      if (opts.raw) return res;
      return res.text().then(function (text) {
        if (!text) return null;
        try { return JSON.parse(text); } catch (e) { return null; }
      });
    }, function (err) {
      throw { code: 'network', detail: String((err && err.message) || err) };
    });
  }

  function findFile() {
    var q = encodeURIComponent("name='" + FILE_NAME + "' and trashed=false");
    var fields = encodeURIComponent('files(id,name,modifiedTime,size)');
    var order = encodeURIComponent('modifiedTime desc');
    return driveFetch(DRIVE_FILES + '?spaces=appDataFolder&pageSize=5&fields=' + fields + '&orderBy=' + order + '&q=' + q)
      .then(function (json) {
        var file = json && Array.isArray(json.files) ? json.files[0] : null;
        return file || null;
      });
  }

  function downloadFile(fileId) {
    return driveFetch(DRIVE_FILES + '/' + encodeURIComponent(fileId) + '?alt=media')
      .then(function (json) { return parseBackup(json); });
  }

  function multipartBody(payload) {
    var boundary = 'eunseo' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    var meta = JSON.stringify({
      name: FILE_NAME,
      mimeType: 'application/json',
      parents: ['appDataFolder']
    });
    var body = [
      '--' + boundary,
      'Content-Type: application/json; charset=UTF-8',
      '',
      meta,
      '--' + boundary,
      'Content-Type: application/json; charset=UTF-8',
      '',
      JSON.stringify(payload),
      '--' + boundary + '--'
    ].join('\r\n');
    return { body: body, contentType: 'multipart/related; boundary=' + boundary };
  }

  function createFile(payload) {
    var pack = multipartBody(payload);
    return driveFetch(DRIVE_UPLOAD + '?uploadType=multipart&fields=id,modifiedTime', {
      method: 'POST',
      headers: { 'Content-Type': pack.contentType },
      body: pack.body
    });
  }

  function updateFile(fileId, payload) {
    return driveFetch(DRIVE_UPLOAD + '/' + encodeURIComponent(fileId) + '?uploadType=media&fields=id,modifiedTime', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json; charset=UTF-8' },
      body: JSON.stringify(payload)
    });
  }

  /* --------------------------------------------------------------- 동기화 */
  function errorText(err) {
    var code = (err && err.code) || '';
    if (code === 'client_id') return '아직 Client ID 가 없어요 — 연결되면 바로 쓸 수 있어요.';
    if (code === 'auth') {
      if (String(err && err.detail) === 'popup_closed') return '로그인 창을 닫았어요 — 다시 눌러 주세요.';
      return 'Google 로그인이 끝나지 않았어요 — 다시 눌러 주세요.';
    }
    if (code === 'timeout') return 'Google 응답이 늦어요 — 한 번 더 눌러 주세요.';
    if (code === 'network') return '인터넷에 연결하지 못했어요 — 연결을 확인해 주세요.';
    if (code === 'gis') return 'Google 로그인을 불러오지 못했어요 — 잠시 뒤 다시 해 주세요.';
    if (code === 'http') {
      var status = Number(err && err.status) || 0;
      if (status === 403) return '드라이브 권한이 없어요 — 다시 로그인해 주세요.';
      if (status === 404) return '드라이브 백업 파일을 찾지 못했어요 — 다시 동기화하면 새로 만들어요.';
      return '드라이브 저장에 실패했어요 (HTTP ' + status + ')';
    }
    return '드라이브와 연결하지 못했어요';
  }

  /** 지금 이 기기 자료를 드라이브에 올린다 (파일이 없으면 만든다) */
  function pushBackup(reason) {
    if (!isSignedIn()) return Promise.resolve(false);
    var payload = buildBackup();
    state.busy = true;
    setPhase('syncing');
    var job = state.fileId ? updateFile(state.fileId, payload) : Promise.resolve(null);
    return job.catch(function (err) {
      // 파일 id 가 낡았거나 지워졌으면 새로 만든다
      if (err && err.code === 'http' && (err.status === 404 || err.status === 403)) {
        state.fileId = '';
        return null;
      }
      throw err;
    }).then(function (res) {
      if (res && res.id) { state.fileId = String(res.id); return res; }
      // 파일 id 가 없을 때만 새로 만든다 — 고치기가 성공했는데 응답에 id 가 없어도 파일은 그대로다
      if (!state.fileId) return createFile(payload);
      return res;
    }).then(function (res) {
      if (res && res.id) state.fileId = String(res.id);
      state.lastSyncAt = Date.now();
      state.busy = false;
      setPhase('synced', reason === 'merge' ? '드라이브와 맞췄어요' : '');
      persistState();
      return true;
    }).catch(function (err) {
      state.busy = false;
      setPhase('error', errorText(err));
      throw err;
    });
  }

  /** 드라이브 파일을 받아 이 기기 자료와 합치고, 합친 것을 다시 올린다 */
  function pullAndMerge() {
    state.busy = true;
    setPhase('syncing');
    return findFile().then(function (file) {
      if (!file) return null;
      state.fileId = String(file.id);
      persistState();
      return downloadFile(file.id).then(function (remote) { return remote; });
    }).then(function (remote) {
      var merged = mergeBackup({ books: localBooks(), records: localRecords(), deleted: state.deleted },
        remote || { books: [], records: [], deleted: {} });
      state.applying = true;
      try {
        state.deleted = merged.deleted;
        writeLS(LS_BOOKS, merged.books);
        writeLS(LS_LOGS, merged.records);
        persistState();
      } finally {
        state.applying = false;
      }
      notifyDataMerged();
      state.busy = false;
      state.lastSyncAt = Date.now();
      state.lastMerged = merged;
      return pushBackup('merge').then(function () {
        return { ok: true, added: merged.added, tookRemote: merged.tookRemote, file: Boolean(remote) };
      });
    }).catch(function (err) {
      state.busy = false;
      setPhase('error', errorText(err));
      throw err;
    });
  }

  function login() {
    if (!configured()) {
      setPhase('error', errorText({ code: 'client_id' }));
      return Promise.resolve(false);
    }
    setPhase('connecting');
    return getToken().then(function () {
      return pullAndMerge();
    }).then(function () {
      setPhase('synced', 'Google 드라이브에 연결했어요');
      return true;
    }).catch(function (err) {
      setPhase('error', errorText(err));
      return false;
    });
  }

  function syncNow() {
    if (!isSignedIn()) return login();
    setPhase('syncing');
    return pullAndMerge().then(function () { return true; }).catch(function () { return false; });
  }

  function logout() {
    var token = state.token;
    clearToken();
    state.phase = 'idle';
    state.fileId = '';
    state.lastSyncAt = 0;
    state.lastError = '';
    if (state.autoSaveTimer) {
      root.clearTimeout(state.autoSaveTimer);
      state.autoSaveTimer = 0;
    }
    persistState();
    render();
    setNote('로그아웃했어요. 이 기기의 책과 기록은 그대로 남아 있어요.', false);
    var google = root.google;
    if (token && google && google.accounts && google.accounts.oauth2 && google.accounts.oauth2.revoke) {
      try { google.accounts.oauth2.revoke(token, function () {}); } catch (e) { /* 무시 */ }
    }
  }

  /* ------------------------------------------------------------ 자동 저장 */
  /** 책·기록이 바뀌면 잠시 뒤 드라이브에 올린다 */
  function scheduleSave() {
    if (!isSignedIn()) {
      // 토큰이 만료됐다 — 조용히 넘기지 않고 다시 로그인할 수 있게 알린다(자료는 이 기기에 그대로 있다)
      if (configured() && state.lastSyncAt && (state.phase === 'synced' || state.phase === 'idle')) {
        state.phase = 'idle';
        render();
        setNote('연결이 풀렸어요 — Google로 다시 로그인하면 이어서 저장해요.', true);
      }
      return;
    }
    if (state.autoSaveTimer) root.clearTimeout(state.autoSaveTimer);
    state.autoSaveTimer = root.setTimeout(function () {
      state.autoSaveTimer = 0;
      if (!isSignedIn()) {
        state.phase = 'idle';
        render();
        setNote('연결이 풀렸어요 — Google로 다시 로그인하면 이어서 저장해요.', true);
        return;
      }
      pushBackup('auto').catch(function () {});
    }, SAVE_DELAY);
  }

  /** 책을 지운 사실을 남긴다 — 다른 기기에서 되살아나지 않게 */
  function noteBookDeleted(id) {
    if (!id) return;
    state.deleted['book:' + String(id)] = nowISO();
    persistState();
    scheduleSave();
  }

  function noteRecordDeleted(key) {
    if (!key) return;
    state.deleted['record:' + String(key)] = nowISO();
    persistState();
    scheduleSave();
  }

  /** localStorage 쓰기를 지켜본다 — app.js·zh-reader.js 를 고치지 않아도 자동 저장이 걸린다 */
  function hookStorage() {
    if (state.patched) return;
    try {
      var ls = root.localStorage;
      if (!ls || typeof ls.setItem !== 'function') return;
      var original = ls.setItem;
      if (original.__eunseoDriveHooked) { state.patched = true; return; }
      var wrapped = function (key, value) {
        var out = original.call(this, key, value);
        if (!state.applying && (key === LS_BOOKS || key === LS_LOGS)) scheduleSave();
        return out;
      };
      wrapped.__eunseoDriveHooked = true;
      ls.setItem = wrapped;
      state.patched = true;
    } catch (e) { /* 막힌 브라우저 */ }
  }

  /* ------------------------------------------------------------------ 화면 */
  var PHASE_LABEL = {
    idle: '로그인 전',
    connecting: '연결 중…',
    syncing: '동기화 중…',
    synced: '저장됨',
    error: '연결 오류'
  };

  function setPhase(phase, message) {
    state.phase = phase;
    if (phase === 'error') state.lastError = String(message || '');
    else state.lastError = '';
    render();
    if (message) setNote(message, phase === 'error');
  }

  function setNote(text, isError) {
    var note = $('#driveNote');
    if (!note) return;
    note.textContent = text || '';
    note.className = 'form-note' + (isError ? ' is-error' : (text ? ' is-ok' : ''));
  }

  function badgeText() {
    if (!configured()) return '준비 중';
    if (state.phase === 'connecting') return '연결 중';
    if (state.phase === 'syncing') return '동기화 중';
    if (state.phase === 'synced') return '저장됨 ' + clockText(state.lastSyncAt);
    if (state.phase === 'error') return '오류';
    return isSignedIn() ? '연결됨' : '로그인 전';
  }

  function badgeClass() {
    if (!configured()) return 'is-off';
    if (state.phase === 'error') return 'is-error';
    if (state.phase === 'connecting' || state.phase === 'syncing') return 'is-busy';
    if (state.phase === 'synced') return 'is-ok';
    return 'is-off';
  }

  function leadText() {
    var books = localBooks().length;
    var records = localRecords().length;
    var mine = '이 기기의 책 ' + books + '권 · 기록 ' + records + '개';
    if (!configured()) {
      return 'Google 로그인 준비 중이에요 — Client ID 를 연결하면 바로 사용할 수 있어요. 연결되면 ' + mine + '를 드라이브에 자동으로 저장해요.';
    }
    if (state.phase === 'connecting') return 'Google 로그인 창을 기다리고 있어요…';
    if (state.phase === 'syncing') return '드라이브에서 백업을 받아 이 기기 자료와 맞추고 있어요…';
    if (state.phase === 'error') return state.lastError || '드라이브와 연결하지 못했어요.';
    if (state.phase === 'synced') {
      return '책 ' + books + '권 · 기록 ' + records + '개를 이 기기와 Google 드라이브에 함께 두고 있어요. 바뀌면 잠시 뒤 자동으로 저장해요.';
    }
    return mine + '를 Google 드라이브(앱 전용 폴더)에 저장해 두면, 아이폰·태블릿 어느 기기에서 로그인해도 같은 책과 기록을 볼 수 있어요.';
  }

  function render() {
    var card = $('#driveCard');
    if (card) {
      card.classList.toggle('is-off', !configured());
      card.classList.toggle('is-error', state.phase === 'error');
    }
    var stateEl = $('#driveState');
    if (stateEl) {
      stateEl.textContent = badgeText();
      stateEl.className = 'badge-soft drive-state ' + badgeClass();
    }
    var lead = $('#driveLead');
    if (lead) lead.textContent = leadText();

    var login = $('#driveLogin');
    if (login) {
      // 로그인된 동안에는 숨긴다 — 토큰이 만료되거나 오류가 나면 다시 나타난다
      login.hidden = !configured() || isSignedIn();
      login.disabled = state.busy || state.phase === 'connecting' || state.phase === 'syncing';
      login.textContent = 'Google로 로그인';
    }
    var sync = $('#driveSync');
    if (sync) {
      sync.hidden = !isSignedIn();
      sync.disabled = state.busy;
    }
    var out = $('#driveLogout');
    if (out) out.hidden = !isSignedIn();
    var actions = $('.drive-actions');
    if (actions) actions.hidden = Boolean(login && login.hidden && sync && sync.hidden && out && out.hidden);

    var badge = $('#driveMini');
    if (badge) {
      badge.hidden = !configured();
      badge.textContent = '☁️ ' + badgeText();
      badge.className = 'badge-soft drive-state drive-mini ' + badgeClass();
      badge.setAttribute('aria-label', 'Google 드라이브 — ' + badgeText());
    }
    if (configured() && state.phase === 'idle' && state.lastSyncAt) {
      setNote('마지막 저장 ' + clockText(state.lastSyncAt) + ' · 다시 연결하면 이어서 저장해요.', false);
    }
  }

  function openCard() {
    var logTab = root.document ? root.document.querySelector('[data-tab="log"]') : null;
    if (logTab && !logTab.classList.contains('is-on')) logTab.click();
    var card = $('#driveCard');
    if (card && card.scrollIntoView) {
      root.setTimeout(function () { card.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 60);
    }
  }

  function bind() {
    var loginBtn = $('#driveLogin');
    if (loginBtn) loginBtn.addEventListener('click', function () { login(); });
    var syncBtn = $('#driveSync');
    if (syncBtn) syncBtn.addEventListener('click', function () { syncNow(); });
    var logoutBtn = $('#driveLogout');
    if (logoutBtn) logoutBtn.addEventListener('click', function () {
      if (root.confirm && !root.confirm('Google 드라이브 연결을 끊을까요? 이 기기의 책과 기록은 그대로 남아요.')) return;
      logout();
    });
    var badge = $('#driveMini');
    if (badge) badge.addEventListener('click', openCard);
    if (root.document) {
      root.document.addEventListener('visibilitychange', function () {
        if (root.document.hidden && state.autoSaveTimer && isSignedIn()) {
          root.clearTimeout(state.autoSaveTimer);
          state.autoSaveTimer = 0;
          pushBackup('auto').catch(function () {});
        }
      });
    }
  }

  function init() {
    if (state.inited) return;
    if (!root.document || !$('#driveCard')) return;
    state.inited = true;
    loadState();
    hookStorage();
    bind();
    render();
  }

  /* ------------------------------------------------------------------ 공개 */
  var api = {
    init: init,
    login: login,
    logout: logout,
    syncNow: syncNow,
    pushBackup: pushBackup,
    pullAndMerge: pullAndMerge,
    noteBookDeleted: noteBookDeleted,
    noteRecordDeleted: noteRecordDeleted,
    requestSave: scheduleSave,
    clientId: clientId,
    setClientId: setClientId,
    configured: configured,
    signedIn: isSignedIn,
    phase: function () { return state.phase; },
    status: function () {
      return {
        phase: state.phase,
        configured: configured(),
        signedIn: isSignedIn(),
        fileId: state.fileId,
        lastSyncAt: state.lastSyncAt,
        lastError: state.lastError,
        books: localBooks().length,
        records: localRecords().length
      };
    },
    /* 시험용 — 브라우저·Node 양쪽에서 같은 함수를 검사한다 */
    _internals: {
      state: state,
      bookKey: bookKey,
      recordKey: recordKey,
      buildBackup: buildBackup,
      parseBackup: parseBackup,
      mergeBackup: mergeBackup,
      applyMerged: applyMerged,
      localBooks: localBooks,
      localRecords: localRecords,
      loadState: loadState,
      persistState: persistState,
      render: render,
      scheduleSave: scheduleSave,
      hookStorage: hookStorage,
      errorText: errorText,
      setFetch: function (fn) { root.fetch = fn; }
    }
  };

  root.EunseoDrive = api;
  if (typeof module === 'object' && module.exports) module.exports = api;

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
  }
})(typeof window !== 'undefined' ? window : globalThis);
