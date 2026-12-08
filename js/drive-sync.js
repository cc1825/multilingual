/**
 * 은서의 다국어 놀이터 — Google 로그인 + Google 시트 자동 저장 (정적 판)
 *
 * 서버가 없는 GitHub Pages 판에서, 엄마(또는 아이)의 Google 계정으로 로그인해
 *  ① 이 기기의 `내 책`과 `독서 기록`을 내 Google 드라이브의
 *     `multilingual-playground-backup` 폴더 안 `multilingual-playground-backup` 구글 시트에
 *     사람이 바로 읽을 수 있는 표 두 탭(`독서 기록` · `내 책`)으로 저장하고,
 *  ② 다른 기기에서 로그인하면 그 표를 받아 이 기기 자료와 합친 뒤(병합) 다시 쓴다.
 *
 * 쓰는 구글 기능
 *  · Google Identity Services — https://accounts.google.com/gsi/client (OAuth 토큰만 받는다)
 *  · Google Drive REST API — 폴더·시트 찾기/만들기 (files.list / files.create)
 *  · Google Sheets API — 탭 만들기, 표 값 읽기/쓰기 (spreadsheets / values)
 *  · 권한(scope)은 https://www.googleapis.com/auth/drive.file 하나뿐 —
 *    이 앱이 만든 폴더·시트 밖의 드라이브 파일은 보지도 건드리지도 못한다.
 *
 * 시트 모양 (사람이 읽는 표)
 *  · `독서 기록` : 날짜 | 언어 | 유형 | 제목 | 난이도 | 활동 | 독후감 | ISBN | id | updatedAt
 *  · `내 책`     : 언어 | 제목 | 문장 수 | 본문 | 등록일 | id | updatedAt | deleted
 *  · `_sync_meta`: 앱 이름·저장 시각·지운 표시(JSON) — 탭 자체를 숨겨 둔다
 *  · 각 표의 맨 오른쪽 `_json` 열(여러 열로 나뉨)은 그 행의 원래 자료를 그대로 담는다.
 *    화면에서는 숨겨 두고, 복원할 때 그대로 되살린다(100% 손실 없는 복원용).
 *  · 구글 시트 한 셀은 50,000자까지 — 긴 본문은 `_json` 여러 열에 나눠 담는다.
 *
 * 안전 규칙
 *  · Client ID 가 비어 있으면(개발 전) 네트워크 요청을 하나도 하지 않고 '준비 중' 화면만 보여 준다.
 *  · 토큰은 메모리에만 두고 localStorage 에 남기지 않는다.
 *  · 책·기록은 이 기기(localStorage)가 원본이고, 드라이브 시트는 백업·동기화 사본이다.
 *    그래서 드라이브가 사라져도 기기 자료는 그대로다.
 *
 * 테스트: node tests/gdrive.test.js (같은 함수를 브라우저에서도 그대로 쓴다)
 */
(function (root) {
  'use strict';

  /** ── 여기에 Google Cloud Console 에서 만든 '웹 애플리케이션' OAuth 클라이언트 ID 를 넣는다.
   *     (승인된 자바스크립트 출처: https://cc1825.github.io)
   *     비어 있으면 화면은 'Google 로그인 준비 중' 상태로만 보인다. */
  var GOOGLE_CLIENT_ID = '401223802817-8nd69s4dmfpaeod2l6122h41a523ral3.apps.googleusercontent.com';

  var LS_CLIENT = 'eunseo.gdrive.client-id.v1';   // 개발·시험용 Client ID (상수보다 우선하지 않는다)
  var LS_STATE = 'eunseo.gdrive.state.v1';        // { sheetId, lastSyncAt, deleted:{} }
  var LS_BOOKS = 'eunseo.books.v2';               // zh-reader.js 의 책 저장 키
  var LS_LOGS = 'eunseo.logs.v1';                 // app.js 의 독서 기록 저장 키
  var SCOPE = 'https://www.googleapis.com/auth/drive.file';
  var FOLDER_NAME = 'multilingual-playground-backup';
  var SHEET_NAME = 'multilingual-playground-backup';
  var APP_TAG = 'multilingual-playground-backup';
  var SPREADSHEET_MIME = 'application/vnd.google-apps.spreadsheet';
  var FOLDER_MIME = 'application/vnd.google-apps.folder';
  var GIS_SRC = 'https://accounts.google.com/gsi/client';
  var DRIVE_FILES = 'https://www.googleapis.com/drive/v3/files';
  var SHEET_API = 'https://sheets.googleapis.com/v4/spreadsheets';
  var SHEET_URL = 'https://docs.google.com/spreadsheets/d/';
  var SAVE_DELAY = 2500;      // 책·기록이 바뀐 뒤 드라이브에 올리기까지 (debounce)
  var RETRY_DELAY = 20000;    // 인터넷이 살아 있는데 저장에 실패했을 때 한 번 더 해 보는 간격
  var MAX_RECORDS = 300;      // app.js saveLocal 과 같은 상한
  var CELL_LIMIT = 45000;     // 구글 시트 한 셀 50,000자 — 여유를 둔다
  var JSON_CHUNK = 38000;     // _json 을 여러 열에 나눠 담을 때 한 칸 크기
  var TAB_RECORDS = '독서 기록';
  var TAB_BOOKS = '내 책';
  var TAB_META = '_sync_meta';

  /** 표 머리글 — 사람이 읽는 열 */
  var RECORD_HEADER = ['날짜', '언어', '유형', '제목', '난이도', '활동', '독후감', 'ISBN', 'id', 'updatedAt', '_json', '_json2', '_json3'];
  var BOOK_HEADER = ['언어', '제목', '문장 수', '본문', '등록일', 'id', 'updatedAt', 'deleted', '_json', '_json2', '_json3', '_json4'];
  var META_HEADER = ['항목', '값'];

  var LANG_LABEL = {
    ko: '한국어', en: '영어', zh: '중국어', fr: '프랑스어',
    es: '스페인어', de: '독일어', ru: '러시아어'
  };
  var LANG_CODE = {};
  Object.keys(LANG_LABEL).forEach(function (code) { LANG_CODE[LANG_LABEL[code]] = code; });

  var state = {
    phase: 'idle',            // idle | connecting | syncing | synced | error
    token: '',
    tokenUntil: 0,
    folderId: '',             // multilingual-playground-backup 폴더 id (이번 연결 동안만)
    sheetId: '',              // multilingual-playground-backup 시트 id
    sheetReady: false,        // 이번 연결에서 폴더·시트·탭까지 확인했는가
    lastSyncAt: 0,
    lastError: '',
    busy: false,
    deleted: {},              // 'book:<id>' | 'record:<key>' → 지운 시각(ISO)
    dirty: false,             // 아직 드라이브에 올리지 못한 기기 변경이 있는가
    pendingAt: 0,             // 그 변경이 생긴 시각 (새로고침해도 남는다)
    retryTimer: 0,            // 실패 뒤 다시 해 보는 타이머
    autoSaveTimer: 0,
    applying: false,          // 병합 결과를 localStorage 에 쓰는 중 (다시 올리지 않게)
    patched: false,
    inited: false,
    client: null,             // google.accounts.oauth2 토큰 클라이언트
    pending: null,            // 토큰을 기다리는 { resolve, reject, timer }
    gis: null,                // 구글 스크립트 로딩 Promise
    lastMerged: null
  };

  /* 은서 설정 모달 안에서 드라이브 카드를 펼쳐 둔 상태.
     연결이 끝나면 한 줄 요약 바로 접히고, '관리'를 누르면 이 값이 true 가 된다. */
  var driveOpen = false;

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

  /** 셀에 넣을 문자열 */
  function text(value) { return value == null ? '' : String(value); }

  /** 셀 한 칸 한도에 맞춰 자른다 (넘치면 …) */
  function clip(value, limit) {
    var s = text(value);
    var max = Number(limit) || CELL_LIMIT;
    return s.length > max ? s.slice(0, max - 1) + '…' : s;
  }

  /** 구글 시트 날짜 일련번호(1899-12-30 기준)를 YYYY-MM-DD 로 */
  function serialDate(n) {
    var ms = Date.UTC(1899, 11, 30) + Math.round(Number(n) * 86400000);
    var d = new Date(ms);
    if (isNaN(d.getTime())) return '';
    return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
  }

  /** 표에서 읽은 날짜 칸 — 숫자면 일련번호로 보고 날짜 문자열로 바꾼다 */
  function dateText(value) {
    if (value === '' || value == null) return '';
    if (typeof value === 'number' && isFinite(value)) return serialDate(value);
    return text(value).trim();
  }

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
    state.sheetId = String(saved.sheetId || '');
    state.folderId = '';
    state.sheetReady = false;
    state.lastSyncAt = Number(saved.lastSyncAt) || 0;
    state.deleted = (saved.deleted && typeof saved.deleted === 'object') ? saved.deleted : {};
    state.pendingAt = Number(saved.pendingAt) || 0;
    state.dirty = state.pendingAt > 0;
  }

  function persistState() {
    writeLS(LS_STATE, {
      sheetId: state.sheetId,
      lastSyncAt: state.lastSyncAt,
      deleted: state.deleted,
      pendingAt: state.pendingAt
    });
  }

  /* ------------------------------------------- 아직 못 올린 변경 표시
     기록·책이 바뀌면 '올릴 것 있음'으로 표시해 두고, 드라이브에 다 올린 뒤에 지운다.
     이 표시는 localStorage 에 남겨 두어 새로고침·재접속에도 "밀린 것이 있다"를 안다. */
  function markPending() {
    if (!state.pendingAt) state.pendingAt = Date.now();
    state.dirty = true;
    persistState();
  }

  function clearPending() {
    state.dirty = false;
    state.pendingAt = 0;
    if (state.retryTimer) {
      root.clearTimeout(state.retryTimer);
      state.retryTimer = 0;
    }
    persistState();
  }

  function hasPending() { return Boolean(state.dirty || state.pendingAt); }

  function isOnline() {
    var nav = root.navigator;
    return !(nav && nav.onLine === false);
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

  /** 기록을 표에 읽기 좋은 순서(최신 날짜 먼저)로 */
  function sortRecords(list) {
    return (list || []).slice().sort(function (a, b) {
      var da = String(a && a.date || '');
      var db = String(b && b.date || '');
      if (da !== db) return da < db ? 1 : -1;
      return recordTime(b) - recordTime(a);
    });
  }

  /* ------------------------------------------------------- 표 행 ↔ 자료 */
  /** JSON 을 여러 칸에 나눠 담는다 — 되살릴 때 이어 붙인다 */
  function packJson(obj) {
    var raw = '';
    try { raw = JSON.stringify(obj) || ''; } catch (e) { raw = ''; }
    var out = [];
    for (var i = 0; i < raw.length; i += JSON_CHUNK) out.push(raw.slice(i, i + JSON_CHUNK));
    if (!out.length) out.push('');
    return out;
  }

  function unpackJson(cells) {
    var raw = (cells || []).map(function (c) { return text(c); }).join('');
    if (!raw) return null;
    try {
      var obj = JSON.parse(raw);
      return (obj && typeof obj === 'object' && !Array.isArray(obj)) ? obj : null;
    } catch (e) { return null; }
  }

  function copyObject(obj) {
    var out = {};
    Object.keys(obj || {}).forEach(function (k) { out[k] = obj[k]; });
    return out;
  }

  /** `독서 기록` 한 줄 */
  function recordToRow(rec) {
    rec = rec || {};
    var packed = packJson(rec);
    return [
      text(rec.date), text(rec.language), text(rec.type), text(rec.title), text(rec.level),
      text(rec.activity), clip(rec.review), text(rec.isbn), text(rec.id),
      text(rec.updatedAt || rec.createdTime),
      packed[0] || '', packed[1] || '', packed[2] || ''
    ];
  }

  /** `내 책` 한 줄 — 본문은 읽기 칸에, 원래 자료 전체는 _json 칸에 */
  function bookToRow(book) {
    book = book || {};
    var packed = packJson(book);
    if (packed.length > 4) {
      // 아주 긴 책 — 본문은 옆 칸에 있으니 JSON 에서는 빼고 나머지를 담는다
      var slim = copyObject(book);
      delete slim.text;
      packed = packJson(slim);
    }
    return [
      text(LANG_LABEL[book.lang] || book.lang), text(book.title), text(book.sentences),
      clip(book.text), text(book.createdAt), text(book.id), text(book.updatedAt), '',
      packed[0] || '', packed[1] || '', packed[2] || '', packed[3] || ''
    ];
  }

  function headerIndex(header) {
    var map = {};
    (header || []).forEach(function (name, i) { map[text(name).trim()] = i; });
    return map;
  }

  function cellAt(row, map, name, fallback) {
    var i = Object.prototype.hasOwnProperty.call(map, name) ? map[name] : fallback;
    if (i == null || i < 0) return '';
    var v = row[i];
    return v == null ? '' : v;
  }

  function rowHasData(row) {
    for (var i = 0; i < (row || []).length; i += 1) {
      if (text(row[i]).trim() !== '') return true;
    }
    return false;
  }

  /** `독서 기록` 탭 값 → 기록 목록 */
  function recordsFromRows(values) {
    var out = [];
    if (!Array.isArray(values) || !values.length) return out;
    var map = headerIndex(values[0]);
    for (var i = 1; i < values.length; i += 1) {
      var row = values[i] || [];
      if (!rowHasData(row)) continue;
      var json = unpackJson([
        cellAt(row, map, '_json', 10),
        cellAt(row, map, '_json2', 11),
        cellAt(row, map, '_json3', 12)
      ]);
      var rec = json ? copyObject(json) : {
        date: dateText(cellAt(row, map, '날짜', 0)),
        language: text(cellAt(row, map, '언어', 1)),
        type: text(cellAt(row, map, '유형', 2)),
        title: text(cellAt(row, map, '제목', 3)),
        level: text(cellAt(row, map, '난이도', 4)),
        activity: text(cellAt(row, map, '활동', 5)),
        review: text(cellAt(row, map, '독후감', 6)),
        isbn: text(cellAt(row, map, 'ISBN', 7)),
        id: text(cellAt(row, map, 'id', 8)),
        updatedAt: text(cellAt(row, map, 'updatedAt', 9))
      };
      if (!text(rec.title).trim()) continue;
      out.push(rec);
    }
    return out;
  }

  /** `내 책` 탭 값 → 책 목록 (시트에서 지운 책은 __deleted 로 표시해 돌려준다) */
  function booksFromRows(values) {
    var out = [];
    if (!Array.isArray(values) || !values.length) return out;
    var map = headerIndex(values[0]);
    for (var i = 1; i < values.length; i += 1) {
      var row = values[i] || [];
      if (!rowHasData(row)) continue;
      var json = unpackJson([
        cellAt(row, map, '_json', 8),
        cellAt(row, map, '_json2', 9),
        cellAt(row, map, '_json3', 10),
        cellAt(row, map, '_json4', 11)
      ]);
      var book = json ? copyObject(json) : {
        lang: LANG_CODE[text(cellAt(row, map, '언어', 0)).trim()] || text(cellAt(row, map, '언어', 0)).trim(),
        title: text(cellAt(row, map, '제목', 1)),
        sentences: Number(cellAt(row, map, '문장 수', 2)) || 0,
        text: text(cellAt(row, map, '본문', 3)),
        createdAt: text(cellAt(row, map, '등록일', 4)),
        id: text(cellAt(row, map, 'id', 5)),
        updatedAt: text(cellAt(row, map, 'updatedAt', 6))
      };
      if (!text(book.title).trim()) continue;
      var deleted = dateText(cellAt(row, map, 'deleted', 7));
      if (deleted) book.__deleted = deleted;   // 시트에서 직접 지운 책
      out.push(book);
    }
    return out;
  }

  /** `_sync_meta` 탭 값 → 지운 표시 */
  function metaDeleted(values) {
    var out = {};
    (values || []).forEach(function (row) {
      if (!row || !row.length) return;
      if (text(row[0]).trim() !== 'deleted') return;
      var raw = text(row[1]);
      if (!raw) return;
      try {
        var obj = JSON.parse(raw);
        if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
          Object.keys(obj).forEach(function (k) {
            if (text(obj[k])) out[k] = text(obj[k]);
          });
        }
      } catch (e) { /* 손으로 고친 값이 깨졌으면 무시 */ }
    });
    return out;
  }

  /** `_sync_meta` 탭 값 */
  function buildMetaRows(backup) {
    var counts = (backup && backup.counts) || { books: 0, records: 0 };
    var deleted = (backup && backup.deleted) || {};
    return [
      META_HEADER,
      ['app', APP_TAG],
      ['version', '2'],
      ['savedAt', text(backup && backup.savedAt)],
      ['counts', '책 ' + (counts.books || 0) + '권 · 기록 ' + (counts.records || 0) + '개'],
      ['deleted', clip(JSON.stringify(deleted))],
      ['설명', '이 시트는 은서의 다국어 놀이터가 자동으로 채워요. 앱에서 고친 내용이 잠시 뒤 여기에 표로 저장돼요.']
    ];
  }

  /** 시트 세 탭 값 → 드라이브 쪽 자료 */
  function sheetToRemote(recordValues, bookValues, metaValues) {
    var remote = {
      books: [],
      records: recordsFromRows(recordValues),
      deleted: metaDeleted(metaValues)
    };
    booksFromRows(bookValues).forEach(function (book) {
      if (book.__deleted) {
        var key = 'book:' + (book.id ? String(book.id) : bookKey(book));
        remote.deleted[key] = book.__deleted;
        return;
      }
      delete book.__deleted;
      remote.books.push(book);
    });
    return remote;
  }

  /** 백업 한 벌 — 이 기기의 책·기록 + 지운 표시 */
  function buildBackup() {
    var books = localBooks().map(function (b) {
      var copy = {};
      Object.keys(b).forEach(function (k) {
        if (k === 'bundleCopy' || k === 'fromBundle') return;   // 기기 전용 표시는 올리지 않는다
        copy[k] = b[k];
      });
      return copy;
    });
    var records = sortRecords(localRecords()).slice(0, MAX_RECORDS);
    return {
      app: APP_TAG,
      version: 2,
      savedAt: nowISO(),
      counts: { books: books.length, records: records.length },
      deleted: state.deleted,
      books: books,
      records: records
    };
  }

  /** 드라이브에서 받은 JSON 을 믿을 수 있는 모양으로 (예전 JSON 백업 호환) */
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

    return {
      books: books.map(function (x) { return x.book; }),
      records: sortRecords(records.map(function (x) { return x.rec; })).slice(0, MAX_RECORDS),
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

  /** Google API 호출 — 토큰을 붙이고, 401 이면 토큰을 버려 다음에 다시 로그인하게 한다 */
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
        return res.text().then(function (body) {
          throw { code: 'http', status: res.status, detail: String(body || '').slice(0, 400) };
        });
      }
      if (opts.raw) return res;
      return res.text().then(function (body) {
        if (!body) return null;
        try { return JSON.parse(body); } catch (e) { return null; }
      });
    }, function (err) {
      throw { code: 'network', detail: String((err && err.message) || err) };
    });
  }

  /* ------------------------------------------------------- 드라이브 폴더·시트 */
  function encodedQuery(parts) { return encodeURIComponent(parts.join(' and ')); }

  /** 드라이브에서 이름·종류(·부모 폴더)로 파일 하나 찾기 */
  function findFile(name, mime, parentId) {
    var parts = ["name='" + String(name).replace(/'/g, "\\'") + "'", "mimeType='" + mime + "'", 'trashed=false'];
    if (parentId) parts.push("'" + parentId + "' in parents");
    var url = DRIVE_FILES + '?pageSize=10&orderBy=modifiedTime desc&fields=' +
      encodeURIComponent('files(id,name,modifiedTime)') + '&q=' + encodedQuery(parts);
    return driveFetch(url).then(function (json) {
      var file = json && Array.isArray(json.files) ? json.files[0] : null;
      return file || null;
    });
  }

  function ensureFolder() {
    if (state.folderId) return Promise.resolve(state.folderId);
    return findFile(FOLDER_NAME, FOLDER_MIME, '').then(function (folder) {
      if (folder) { state.folderId = String(folder.id); return state.folderId; }
      return driveFetch(DRIVE_FILES + '?fields=id,name', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=UTF-8' },
        body: JSON.stringify({ name: FOLDER_NAME, mimeType: FOLDER_MIME })
      }).then(function (created) {
        state.folderId = String(created && created.id || '');
        return state.folderId;
      });
    });
  }

  function createSheet(folderId) {
    return driveFetch(DRIVE_FILES + '?fields=id,name,parents', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=UTF-8' },
      body: JSON.stringify({ name: SHEET_NAME, mimeType: SPREADSHEET_MIME, parents: [folderId] })
    });
  }

  function sheetMeta() {
    return driveFetch(SHEET_API + '/' + encodeURIComponent(state.sheetId) +
      '?fields=' + encodeURIComponent('sheets(properties(sheetId,title))'));
  }

  function sendBatch(requests) {
    if (!requests || !requests.length) return Promise.resolve(null);
    return driveFetch(SHEET_API + '/' + encodeURIComponent(state.sheetId) + ':batchUpdate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=UTF-8' },
      body: JSON.stringify({ requests: requests })
    });
  }

  /** 탭이 없으면 만들고(이름·머리글·너비·숨김) 표를 읽기 좋게 한 번 꾸민다 */
  function ensureTabs(fresh) {
    return sheetMeta().then(function (meta) {
      var sheets = (meta && meta.sheets) || [];
      var byTitle = {};
      var nextId = 1000;
      sheets.forEach(function (s) {
        var p = (s && s.properties) || {};
        if (p.title) byTitle[p.title] = p;
        var id = Number(p.sheetId);
        if (!isNaN(id) && id >= nextId) nextId = id + 1;
      });

      var ids = {};
      var requests = [];
      [TAB_RECORDS, TAB_BOOKS, TAB_META].forEach(function (title) {
        if (byTitle[title]) ids[title] = Number(byTitle[title].sheetId);
      });

      // 새로 만든 시트는 기본 탭이 Sheet1 하나다 — 그 탭을 `독서 기록` 으로 바꿔 쓴다
      if (ids[TAB_RECORDS] == null && byTitle.Sheet1 && sheets.length === 1) {
        ids[TAB_RECORDS] = Number(byTitle.Sheet1.sheetId);
        requests.push({
          updateSheetProperties: {
            properties: { sheetId: ids[TAB_RECORDS], title: TAB_RECORDS },
            fields: 'title'
          }
        });
      }

      [TAB_RECORDS, TAB_BOOKS, TAB_META].forEach(function (title) {
        if (ids[title] != null) return;
        ids[title] = nextId++;
        requests.push({
          addSheet: {
            properties: {
              sheetId: ids[title],
              title: title,
              gridProperties: { frozenRowCount: 1 },
              hidden: title === TAB_META
            }
          }
        });
      });

      var changed = requests.length > 0;
      return sendBatch(requests).then(function () {
        if (!fresh && !changed) return null;
        // 꾸미기는 실패해도 저장을 막지 않는다 — 표 값이 더 중요하다
        return formatTabs(ids).catch(function () { return null; });
      });
    });
  }

  /** 표를 사람이 읽기 좋게 — 머리글 굵게·배경, 첫 줄 고정, 열 너비, 기술 열 숨김 */
  function formatTabs(ids) {
    var requests = [];
    var headerBg = { red: 0.984, green: 0.945, blue: 0.902 };
    var headerFg = { red: 0.28, green: 0.21, blue: 0.16 };

    function header(sheetId, columns) {
      requests.push({
        repeatCell: {
          range: { sheetId: sheetId, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: columns },
          cell: { userEnteredFormat: { textFormat: { bold: true, foregroundColor: headerFg }, backgroundColor: headerBg } },
          fields: 'userEnteredFormat(textFormat,backgroundColor)'
        }
      });
      requests.push({
        updateSheetProperties: {
          properties: { sheetId: sheetId, gridProperties: { frozenRowCount: 1 } },
          fields: 'gridProperties.frozenRowCount'
        }
      });
    }

    function width(sheetId, index, pixels) {
      requests.push({
        updateDimensionProperties: {
          range: { sheetId: sheetId, dimension: 'COLUMNS', startIndex: index, endIndex: index + 1 },
          properties: { pixelSize: pixels },
          fields: 'pixelSize'
        }
      });
    }

    function hide(sheetId, start, count) {
      if (!count || count < 1) return;
      requests.push({
        updateDimensionProperties: {
          range: { sheetId: sheetId, dimension: 'COLUMNS', startIndex: start, endIndex: start + count },
          properties: { hiddenByUser: true },
          fields: 'hiddenByUser'
        }
      });
    }

    if (ids[TAB_RECORDS] != null) {
      header(ids[TAB_RECORDS], RECORD_HEADER.length);
      [96, 74, 64, 240, 150, 110, 300, 120, 160, 152].forEach(function (w, i) {
        width(ids[TAB_RECORDS], i, w);
      });
      requests.push({
        repeatCell: {
          range: { sheetId: ids[TAB_RECORDS], startRowIndex: 1, startColumnIndex: 6, endColumnIndex: 7 },
          cell: { userEnteredFormat: { wrapStrategy: 'WRAP' } },
          fields: 'userEnteredFormat.wrapStrategy'
        }
      });
      hide(ids[TAB_RECORDS], 10, RECORD_HEADER.length - 10);
    }

    if (ids[TAB_BOOKS] != null) {
      header(ids[TAB_BOOKS], BOOK_HEADER.length);
      [74, 220, 74, 440, 110, 160, 152, 90].forEach(function (w, i) {
        width(ids[TAB_BOOKS], i, w);
      });
      hide(ids[TAB_BOOKS], 8, BOOK_HEADER.length - 8);
    }

    if (ids[TAB_META] != null) {
      header(ids[TAB_META], META_HEADER.length);
      width(ids[TAB_META], 0, 110);
      width(ids[TAB_META], 1, 420);
    }

    return sendBatch(requests);
  }

  function ensureSheet() {
    if (state.sheetReady && state.sheetId) return Promise.resolve(state.sheetId);

    function openOrCreate() {
      return ensureFolder().then(function (folderId) {
        return findFile(SHEET_NAME, SPREADSHEET_MIME, folderId).then(function (file) {
          if (file) {
            state.sheetId = String(file.id);
            persistState();
            return ensureTabs(false).then(function () { return state.sheetId; });
          }
          return createSheet(folderId).then(function (created) {
            state.sheetId = String(created && created.id || '');
            persistState();
            return ensureTabs(true).then(function () { return state.sheetId; });
          });
        });
      });
    }

    var job = state.sheetId
      ? driveFetch(DRIVE_FILES + '/' + encodeURIComponent(state.sheetId) + '?fields=id,name,trashed')
        .then(function (file) {
          if (!file || file.trashed) throw { code: 'gone' };
          return state.sheetId;
        })
        .catch(function () {
          state.sheetId = '';
          state.folderId = '';
          state.sheetReady = false;
          persistState();
          return openOrCreate();
        })
      : openOrCreate();

    return job.then(function (id) {
      state.sheetReady = true;
      return id;
    });
  }

  /* --------------------------------------------------------------- 표 읽기·쓰기 */
  function tabRef(title, a1) {
    return "'" + String(title).replace(/'/g, "''") + "'!" + a1;
  }

  function readBackup(sheetId) {
    var ranges = [
      tabRef(TAB_RECORDS, 'A1:Z1000'),
      tabRef(TAB_BOOKS, 'A1:Z1000'),
      tabRef(TAB_META, 'A1:C100')
    ];
    var url = SHEET_API + '/' + encodeURIComponent(sheetId) + '/values:batchGet?' +
      ranges.map(function (r) { return 'ranges=' + encodeURIComponent(r); }).join('&') +
      '&valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER';
    return driveFetch(url).then(function (json) {
      var vr = (json && json.valueRanges) || [];
      return sheetToRemote(
        vr[0] && vr[0].values,
        vr[1] && vr[1].values,
        vr[2] && vr[2].values
      );
    });
  }

  function writeBackup(backup) {
    return ensureSheet().then(function (sheetId) {
      return driveFetch(SHEET_API + '/' + encodeURIComponent(sheetId) + '/values:batchClear', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=UTF-8' },
        body: JSON.stringify({
          ranges: [tabRef(TAB_RECORDS, 'A1:Z1000'), tabRef(TAB_BOOKS, 'A1:Z1000'), tabRef(TAB_META, 'A1:C100')]
        })
      }).then(function () {
        return driveFetch(SHEET_API + '/' + encodeURIComponent(sheetId) + '/values:batchUpdate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json; charset=UTF-8' },
          body: JSON.stringify({
            valueInputOption: 'RAW',
            data: [
              {
                range: tabRef(TAB_RECORDS, 'A1'),
                values: [RECORD_HEADER].concat((backup.records || []).map(recordToRow))
              },
              {
                range: tabRef(TAB_BOOKS, 'A1'),
                values: [BOOK_HEADER].concat((backup.books || []).map(bookToRow))
              },
              {
                range: tabRef(TAB_META, 'A1'),
                values: buildMetaRows(backup)
              }
            ]
          })
        });
      });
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
      var detail = String(err && err.detail || '');
      if (status === 403 && /SERVICE_DISABLED|has not been used|is disabled/.test(detail)) {
        return 'Google 시트 기능이 아직 켜지지 않았어요 — 잠시 뒤 다시 해 주세요.';
      }
      if (status === 403) return '드라이브·시트 권한이 없어요 — 다시 로그인해 주세요.';
      if (status === 404) return '백업 시트를 찾지 못했어요 — 다시 동기화하면 새로 만들어요.';
      return '드라이브 저장에 실패했어요 (HTTP ' + status + ')';
    }
    return '드라이브와 연결하지 못했어요';
  }

  /** 시트가 사라졌으면(404) 다음에 새로 만들도록 표시 — 한 번만 다시 해 본다 */
  function recoverSheet(err) {
    if (!(err && err.code === 'http' && err.status === 404)) return false;
    state.sheetReady = false;
    state.sheetId = '';
    state.folderId = '';
    persistState();
    return true;
  }

  /** 지금 이 기기 자료를 드라이브 시트에 쓴다 (없으면 폴더·시트를 만든다) */
  function pushBackup(reason) {
    if (!isSignedIn()) return Promise.resolve(false);
    var payload = buildBackup();
    state.busy = true;
    setPhase('syncing');
    return writeBackup(payload).catch(function (err) {
      if (!recoverSheet(err)) throw err;
      return writeBackup(payload);
    }).then(function () {
      state.busy = false;
      state.lastSyncAt = Date.now();
      clearPending();
      setPhase('synced', reason === 'merge' ? '드라이브와 맞췄어요'
        : (reason === 'online' || reason === 'pending' || reason === 'retry'
          ? '기기에 있던 기록을 드라이브에 올려 두었어요 ✓'
          : ''));
      persistState();
      return true;
    }).catch(function (err) {
      state.busy = false;
      // 올리지 못했으니 '밀린 것 있음'을 그대로 둔다 — online 이벤트·다시 로그인에서 다시 올린다
      markPending();
      setPhase('error', errorText(err));
      armRetry(err);
      throw err;
    });
  }

  /** 인터넷은 살아 있는데 잠깐 실패했을 수 있으니 한 번 더 해 본다(오프라인이면 online 이벤트가 부른다) */
  function armRetry(err) {
    if (state.retryTimer) return;
    var code = (err && err.code) || '';
    if (code && code !== 'network') return;          // 로그인·권한 문제는 다시 해도 같다
    if (!isOnline()) return;
    state.retryTimer = root.setTimeout(function () {
      state.retryTimer = 0;
      if (!hasPending() || !isSignedIn()) return;
      pushBackup('retry').catch(function () {});
    }, RETRY_DELAY);
    if (state.retryTimer && typeof state.retryTimer.unref === 'function') state.retryTimer.unref();
  }

  /** 밀린 변경이 있으면 지금 올린다 — 로그인이 풀려 있으면 올릴 수 없다고만 알린다 */
  function flushPending(reason) {
    if (!hasPending()) return Promise.resolve(false);
    if (!configured()) return Promise.resolve(false);
    if (!isOnline()) {
      setNote('인터넷이 끊겨 있어요 — 기록은 이 기기에 저장되고, 연결되면 자동으로 올려요.', true);
      return Promise.resolve(false);
    }
    if (!isSignedIn()) {
      setNote('기기에 아직 올리지 못한 기록이 있어요 — "Google로 로그인"을 누르면 자동으로 올려요.', true);
      render();
      return Promise.resolve(false);
    }
    return pushBackup(reason || 'pending').then(function () { return true; }).catch(function () { return false; });
  }

  /** 인터넷이 다시 연결됐다 — 밀린 기록을 스스로 올린다 */
  function onOnline() {
    if (!configured()) return;
    if (!hasPending()) { render(); return; }
    if (isSignedIn()) {
      return flushPending('online');
    }
    setNote('인터넷이 돌아왔어요 — "Google로 로그인"을 누르면 기기에 쌓인 기록을 올려요.', true);
    render();
    return Promise.resolve(false);
  }

  /** 인터넷이 끊겼다 — 쓸데없이 실패하지 않게 예약된 저장을 접어 두고, 기기에 남는다고 알린다 */
  function onOffline() {
    if (state.autoSaveTimer) {
      root.clearTimeout(state.autoSaveTimer);
      state.autoSaveTimer = 0;
    }
    if (state.retryTimer) {
      root.clearTimeout(state.retryTimer);
      state.retryTimer = 0;
    }
    if (!configured()) return;
    if (hasPending()) setNote('인터넷이 끊겼어요 — 기록은 이 기기에 저장되고, 연결되면 자동으로 올려요.', true);
    render();
  }

  /** 드라이브 시트를 받아 이 기기 자료와 합치고, 합친 것을 다시 쓴다 */
  function pullAndMerge() {
    state.busy = true;
    setPhase('syncing');

    function readOnce() {
      return ensureSheet().then(function (sheetId) { return readBackup(sheetId); })
        .catch(function (err) {
          // 시트가 사라졌으면 새로 만들어 한 번만 더 읽는다
          if (!recoverSheet(err)) throw err;
          return ensureSheet().then(function (sheetId) { return readBackup(sheetId); });
        });
    }

    return readOnce().then(function (remote) {
      var merged = mergeBackup(
        { books: localBooks(), records: localRecords(), deleted: state.deleted },
        remote
      );
      applyMerged(merged);
      state.busy = false;
      state.lastSyncAt = Date.now();
      state.lastMerged = merged;
      return writeBackup(merged).then(function () {
        // 합친 결과에 이 기기의 기록이 모두 들어 있으니 밀린 것도 없다
        clearPending();
        return {
          ok: true,
          added: merged.added,
          tookRemote: merged.tookRemote,
          file: Boolean(remote && ((remote.books && remote.books.length) || (remote.records && remote.records.length)))
        };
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
    state.sheetId = '';
    state.folderId = '';
    state.sheetReady = false;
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
  /** 책·기록이 바뀌면 잠시 뒤 드라이브에 쓴다 */
  function scheduleSave() {
    markPending();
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
    if (state.autoSaveTimer && typeof state.autoSaveTimer.unref === 'function') state.autoSaveTimer.unref();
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

  function setNote(str, isError) {
    var note = $('#driveNote');
    if (!note) return;
    note.textContent = str || '';
    note.className = 'form-note' + (isError ? ' is-error' : (str ? ' is-ok' : ''));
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
      return 'Google 로그인 준비 중이에요 — Client ID 를 연결하면 바로 사용할 수 있어요. 연결되면 ' + mine + '를 드라이브의 표에 자동으로 저장해요.';
    }
    if (state.phase === 'connecting') return 'Google 로그인 창을 기다리고 있어요…';
    if (state.phase === 'syncing') return '드라이브의 표에서 백업을 받아 이 기기 자료와 맞추고 있어요…';
    if (state.phase === 'error') return state.lastError || '드라이브와 연결하지 못했어요.';
    if (state.phase === 'synced') {
      return '책 ' + books + '권 · 기록 ' + records + '개를 이 기기와 드라이브의 표에 함께 두고 있어요. 바뀌면 잠시 뒤 자동으로 저장해요.';
    }
    return mine + '를 내 Google 드라이브의 multilingual-playground-backup 시트에 표로 저장해 두면, 아이폰·태블릿 어느 기기에서 로그인해도 같은 책과 기록을 볼 수 있어요.';
  }

  /* 탭 본문에는 카드 대신 한 줄만 — 연결이 필요할 때(로그인 전·오류·밀린 기록)만 보인다 */
  function hintText() {
    if (!configured()) return '';
    if (state.phase === 'error') return '☁️ 드라이브 저장에 문제가 있어요.';
    if (!isSignedIn()) return '☁️ Google 드라이브 자동 저장이 꺼져 있어요.';
    if (hasPending()) return '☁️ 아직 올리지 못한 기록이 있어요.';
    return '';
  }

  function renderHint() {
    var el = $('#driveHint');
    if (!el || !root.document) return;
    var text = hintText();
    el.hidden = !text;
    while (el.firstChild) el.removeChild(el.firstChild);
    if (!text) return;
    var span = root.document.createElement('span');
    span.textContent = text;
    el.appendChild(span);
    var btn = root.document.createElement('button');
    btn.type = 'button';
    btn.className = 'link-btn';
    btn.setAttribute('data-open-settings', '');
    btn.textContent = '설정 열기';
    el.appendChild(btn);
  }

  /* 이 기기에서 한 번이라도 연결해 저장한 적이 있는가.
     토큰은 메모리에만 있어 새로 고치면 '로그인 전'이 되지만, 시트 id·마지막 저장 시각은 남는다. */
  function hasConnected() {
    return configured() && (isSignedIn() || Boolean(state.sheetId && state.lastSyncAt));
  }

  /* 한 줄 요약 바 오른쪽에 붙는 짧은 설명 */
  function summaryMeta() {
    if (state.phase === 'error') return '연결 오류';
    if (!isSignedIn()) return '다시 연결하면 이어서 저장해요';
    if (state.lastSyncAt) return '마지막 저장 ' + clockText(state.lastSyncAt);
    return '';
  }

  function render() {
    renderHint();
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

    /* 연결이 끝났으면 한 줄 요약 바로 접는다 — '관리'로 다시 펼친다.
       연결 중·동기화 중·오류일 때는 진행 상황이 보이도록 펼친 채로 둔다. */
    var busy = state.phase === 'connecting' || state.phase === 'syncing' || state.phase === 'error';
    var collapsed = hasConnected() && !driveOpen && !busy;
    if (card) card.classList.toggle('is-collapsed', collapsed);
    var summary = $('#driveSummary');
    if (summary) summary.hidden = !collapsed;
    var body = $('#driveBody');
    if (body) body.hidden = collapsed;
    var manage = $('#driveManage');
    if (manage) manage.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
    var meta = $('#driveSummaryMeta');
    if (meta) meta.textContent = collapsed ? summaryMeta() : '';

    var login = $('#driveLogin');
    if (login) {
      // 로그인된 동안에는 숨긴다 — 토큰이 만료되거나 오류가 나면 다시 나타난다
      login.hidden = !configured() || isSignedIn();
      login.disabled = state.busy || state.phase === 'connecting' || state.phase === 'syncing';
      // 한 번 연결했던 기기면 '다시 연결' — 토큰은 메모리에만 있어 새로 열면 한 번 더 필요하다
      login.textContent = state.lastSyncAt ? 'Google로 다시 연결' : 'Google로 로그인';
    }
    var sync = $('#driveSync');
    if (sync) {
      sync.hidden = !isSignedIn();
      sync.disabled = state.busy;
    }
    var open = $('#driveOpen');
    if (open) {
      open.hidden = !(isSignedIn() && state.sheetId);
      if (state.sheetId) open.href = SHEET_URL + encodeURIComponent(state.sheetId) + '/edit';
    }
    var out = $('#driveLogout');
    if (out) out.hidden = !isSignedIn();
    var actions = $('.drive-actions');
    if (actions) actions.hidden = Boolean(login && login.hidden && sync && sync.hidden && out && out.hidden && open && open.hidden);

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

  /* 상태 배지·한 줄 안내를 누르면 은서 설정 모달을 연다 (그 안에 드라이브 카드가 있다) */
  function openCard() {
    // 배지·'설정 열기'로 들어오면 무엇을 할지 보이도록 드라이브 카드를 펼쳐 둔다
    driveOpen = true;
    if (root.__eunseoSettings && typeof root.__eunseoSettings.open === 'function') {
      root.__eunseoSettings.open();
      render();
      return;
    }
    var opener = root.document ? root.document.getElementById('kidChip') : null;
    if (opener && opener.click) opener.click();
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
    var manage = $('#driveManage');
    if (manage) manage.addEventListener('click', function () {
      driveOpen = true;
      render();
      var login = $('#driveLogin');
      if (login && !login.hidden && login.focus) login.focus({ preventScroll: true });
    });
    if (root.document) {
      root.document.addEventListener('visibilitychange', function () {
        if (root.document.hidden) {
          if (state.autoSaveTimer && isSignedIn()) {
            root.clearTimeout(state.autoSaveTimer);
            state.autoSaveTimer = 0;
            pushBackup('auto').catch(function () {});
          }
          return;
        }
        // 화면으로 돌아왔을 때 밀린 기록이 있으면 한 번 올려 본다
        if (hasPending() && isSignedIn() && isOnline()) flushPending('visible');
      });
    }
    // 인터넷이 끊겼다 돌아오면 스스로 다시 올린다 (아이폰이 잠깐 끊기는 일이 잦다)
    if (typeof root.addEventListener === 'function') {
      root.addEventListener('online', onOnline);
      root.addEventListener('offline', onOffline);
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
    // 지난번에 올리지 못한 기록이 남아 있으면 무엇을 하면 되는지 알린다
    if (configured() && hasPending() && !isSignedIn()) {
      if (!isOnline()) setNote('인터넷이 끊겨 있어요 — 기록은 이 기기에 저장되고, 연결되면 자동으로 올려요.', true);
      else setNote('기기에 아직 올리지 못한 기록이 있어요 — "Google로 로그인"을 누르면 자동으로 올려요.', true);
    }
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
    flushPending: flushPending,
    pending: function () { return { dirty: hasPending(), at: state.pendingAt }; },
    clientId: clientId,
    setClientId: setClientId,
    configured: configured,
    signedIn: isSignedIn,
    phase: function () { return state.phase; },
    sheetUrl: function () { return state.sheetId ? SHEET_URL + encodeURIComponent(state.sheetId) + '/edit' : ''; },
    status: function () {
      return {
        phase: state.phase,
        configured: configured(),
        signedIn: isSignedIn(),
        folderId: state.folderId,
        sheetId: state.sheetId,
        lastSyncAt: state.lastSyncAt,
        lastError: state.lastError,
        books: localBooks().length,
        records: localRecords().length
      };
    },
    /* 시험용 — 브라우저·Node 양쪽에서 같은 함수를 검사한다 */
    _internals: {
      state: state,
      scope: SCOPE,
      folderName: FOLDER_NAME,
      sheetName: SHEET_NAME,
      tabNames: { records: TAB_RECORDS, books: TAB_BOOKS, meta: TAB_META },
      recordHeader: RECORD_HEADER,
      bookHeader: BOOK_HEADER,
      metaHeader: META_HEADER,
      bookKey: bookKey,
      recordKey: recordKey,
      buildBackup: buildBackup,
      parseBackup: parseBackup,
      mergeBackup: mergeBackup,
      applyMerged: applyMerged,
      markPending: markPending,
      clearPending: clearPending,
      hasPending: hasPending,
      flushPending: flushPending,
      onOnline: onOnline,
      onOffline: onOffline,
      localBooks: localBooks,
      localRecords: localRecords,
      sortRecords: sortRecords,
      loadState: loadState,
      persistState: persistState,
      render: render,
      renderHint: renderHint,
      hintText: hintText,
      hasConnected: hasConnected,
      summaryMeta: summaryMeta,
      isOpen: function () { return driveOpen; },
      setOpen: function (open) { driveOpen = Boolean(open); render(); },
      scheduleSave: scheduleSave,
      hookStorage: hookStorage,
      errorText: errorText,
      recordToRow: recordToRow,
      bookToRow: bookToRow,
      recordsFromRows: recordsFromRows,
      booksFromRows: booksFromRows,
      sheetToRemote: sheetToRemote,
      buildMetaRows: buildMetaRows,
      metaDeleted: metaDeleted,
      packJson: packJson,
      unpackJson: unpackJson,
      dateText: dateText,
      clip: clip,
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
