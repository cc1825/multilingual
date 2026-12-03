/**
 * 은서의 다국어 놀이터 — ③ 내 책 읽기 (한글 · 영어 · 중국어 · 프랑스어 · 스페인어)
 *
 * 책 페이지 사진 → 브라우저 안에서 무료 OCR → 언어 자동 인식(ko·en·zh·fr·es)
 *   · zh: 한자 위 병음(pinyin-pro) + 단어/문장 한국어 뜻 + zh-CN 🔊
 *   · en: 문장별 한국어 뜻 + 주요 단어 뜻 + en-US 🔊
 *   · fr: 문장별 한국어 뜻 + 주요 단어 뜻 + fr-FR 🔊
 *   · es: 문장별 한국어 뜻 + 주요 단어 뜻 + es-ES 🔊 (es-MX 목소리도 같은 es 로 고른다)
 *   · ko: 문장별 읽기 + 어려운 낱말 풀이 + 영어 표현 팁 + ko-KR 🔊
 *
 * 사진은 여러 장을 한 번에 골라도 된다(앨범 input 의 multiple). 고른 순서대로 한 장씩
 * 연속으로 읽어 '사진 2/5장 읽는 중…'처럼 진행을 보여 주고, 페이지 글은 빈 줄로 띄워
 * 본문칸에 이어 붙인다. 한 장씩 찍어도 같은 길로 이어 붙는다.
 * 중국어 사진은 chi_sim 으로 먼저 읽고, 글자가 한글이나 로마자면 그 언어로 한 번 더 읽어
 * 더 정확한 글자를 남긴다(자동 재인식). 언어는 직접 고를 수도 있다.
 *
 * 책은 노션 '중국어 책 DB'(/.netlify/functions/zh-books)에 저장되고(책 언어는 페이지 아이콘으로),
 * 이 기기(localStorage)는 오프라인·로딩 중에 쓰는 캐시예요. 그래서 아이폰과 갤럭시 탭에서
 * 같은 책 목록을 봅니다. '공유'로 만든 링크나 내보낸 파일로도 다른 기기로 옮길 수 있어요.
 * 이 파일은 브라우저와 Node 테스트 양쪽에서 쓸 수 있게 순수 함수를 module.exports 로도 내보냅니다.
 */
(function (root) {
  'use strict';

  var API = '/.netlify/functions/zh-translate';
  var BOOKS_API = '/.netlify/functions/zh-books';
  var DICT_URL = 'data/zh-dict.json';
  /** 정적 판(GitHub Pages)에서도 노션 책 DB의 책이 바로 보이도록 미리 담아 둔 목록 */
  var BUNDLE_URL = 'data/books.json';
  var PINYIN_LIB = 'vendor/pinyin-pro.js';
  var OCR_LIB = 'vendor/tesseract/tesseract.min.js';
  var LS = {
    books: 'eunseo.books.v2',
    sent: 'eunseo.books.sent.v2',
    words: 'eunseo.books.words.v2',
    tips: 'eunseo.books.tips.v1',
    prefs: 'eunseo.books.prefs.v1',
    speed: 'eunseo.books.speed.v1',   // 책마다 고른 읽기 배속 { 책ID: 0.5|0.7|1 }
    /** 이 기기에서 지운 묶음 책(books.json) id — 다음에 열어도 다시 나타나지 않게 */
    bundleHidden: 'eunseo.books.bundle-hidden.v1',
    oldBooks: 'eunseo.zh.books.v1',
    oldSent: 'eunseo.zh.sent.v1',
    oldWords: 'eunseo.zh.words.v1',
    oldPrefs: 'eunseo.zh.prefs.v1'
  };
  var FILE_MODE = Boolean(root.location && root.location.protocol === 'file:');
  // 정적 호스팅(GitHub Pages) — 노션 책 DB(/.netlify/functions/zh-books)·번역 함수가 없는 주소.
  // 이때는 서버를 아예 부르지 않고 이 기기 저장소(localStorage)만 쓴다 → 콘솔 404 0건.
  var STATIC = Boolean(root.__STATIC_MODE__) || /(^|\.)github\.io$/i.test((root.location && root.location.hostname) || '');
  /** 정적 배포본에서 문장 뜻·영어 표현 번역을 하지 않는다는 안내 */
  function noTranslateNote() {
    return STATIC
      ? '이 주소(GitHub Pages 판)에서는 문장 뜻 번역을 하지 않아요'
      : '미리보기 파일에서는 문장 뜻을 불러오지 않아요.';
  }
  /** 페이지 기준 상대경로(vendor/…)를 절대 URL 로 — 서브패스(/multilingual/)에서도 같은 파일을 가리킨다 */
  function assetUrl(path) {
    var base = (root.document && root.document.baseURI) || (root.location && root.location.href) || '';
    try { return new URL(path, base).href; } catch (e) { return path; }
  }
  /** 이 기기에 담아 둔 본문을 다시 받아 오기까지의 시간 (노션에서 고친 글도 곧 반영되도록) */
  var TEXT_TTL_MS = 10 * 60 * 1000;
  var CJK = /[\u3400-\u9FFF\uF900-\uFAFF]/;
  var CJK_G = /[\u3400-\u9FFF\uF900-\uFAFF]/g;
  var ENDERS = '。！？!?；;…';
  var CLOSERS = '”’」』）)“';  // 사진 인식이 닫는 따옴표를 여는 따옴표로 읽는 경우가 많아 함께 붙인다
  var MAX_SENTENCE = 48;

  /** 언어 이름·목소리·OCR 언어·노션 페이지 아이콘 */
  var LANG_INFO = {
    ko: { label: '한글', emoji: '🇰🇷', voice: 'ko-KR', ocr: 'kor', icon: '🇰🇷', rate: 0.9 },
    en: { label: '영어', emoji: '🇬🇧', voice: 'en-US', ocr: 'eng', icon: '🇬🇧', rate: 0.88 },
    zh: { label: '중국어', emoji: '🇨🇳', voice: 'zh-CN', ocr: 'chi_sim', icon: '🇨🇳', rate: 0.82 },
    fr: { label: '프랑스어', emoji: '🇫🇷', voice: 'fr-FR', ocr: 'fra', icon: '🇫🇷', rate: 0.85 },
    es: { label: '스페인어', emoji: '🇪🇸', voice: 'es-ES', ocr: 'spa', icon: '🇪🇸', rate: 0.85 }
  };
  var LANG_ORDER = ['ko', 'en', 'zh', 'fr', 'es'];
  /** 예전에 저장한 중국어 책은 언어 표시가 없다 — 중국어로 읽는다 */
  var DEFAULT_LANG = 'zh';

  var state = {
    books: [],
    dict: null,
    libPromise: null,
    dictPromise: null,
    currentId: '',
    editingId: '',
    /** 편집기에서 고른 언어 — 'auto' 면 본문에서 알아낸다 */
    editorLang: 'auto',
    workers: {},
    workerPromise: null,
    ocrBusy: false,
    /** 여러 장을 읽는 중이면 { index: 지금 사진, total: 고른 사진 수 } — 진행률 문구에 쓴다 */
    ocrPage: null,
    showPinyin: true,
    sentCache: null,
    wordCache: null,
    tipCache: null,
    speakingAll: false,
    /** 노션 연결 상태 — { ok: true|false|null, at: 시각(ms), message: 안내 } */
    sync: { ok: null, at: 0, message: '' },
    syncing: false,
    syncPromise: null,
    /** 본문을 노션에서 받아 오는 중인 책 (id → Promise) */
    textBusy: {},
    /** data/books.json 을 받아 왔는지 · 담긴 책 수 · 받는 중인 Promise */
    bundleLoaded: false,
    bundleCount: 0,
    bundlePromise: null
  };

  /* ------------------------------------------------------------ utilities */
  function $(sel, el) { return (el || document).querySelector(sel); }
  function $$(sel, el) { return Array.prototype.slice.call((el || document).querySelectorAll(sel)); }

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function charset(str) { return Array.from(String(str == null ? '' : str)); }

  function isCJK(ch) { return CJK.test(ch); }

  function readLS(key, fallback) {
    try {
      var raw = root.localStorage.getItem(key);
      if (raw) return JSON.parse(raw);
    } catch (e) { /* 사생활 보호 모드 등 */ }
    return fallback;
  }

  function writeLS(key, value) {
    try { root.localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* 저장 공간 없음 */ }
  }

  function toast(message, isError) {
    var el = $('#toast');
    if (!el) return;
    el.textContent = message;
    el.className = 'toast' + (isError ? ' is-error' : '');
    el.hidden = false;
    window.clearTimeout(toast._timer);
    toast._timer = window.setTimeout(function () { el.hidden = true; }, 3200);
  }

  function todayISO() {
    var d = new Date();
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }

  function shortDate(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
    if (!m) return '';
    return Number(m[2]) + '월 ' + Number(m[3]) + '일';
  }

  /* ------------------------------------------------------- 언어 알아내기 */
  function langInfo(code) { return LANG_INFO[code] || LANG_INFO[DEFAULT_LANG]; }
  function langLabel(code) { return langInfo(code).label; }
  function voiceOf(code) { return langInfo(code).voice; }

  var FR_WORDS = (' le la les un une des du de et est dans pour avec je tu il elle nous vous ils elles ne pas que qui sur sous ' +
    'très ce cette ces mon ma mes ton ta tes son sa ses au aux en par mais ou donc parce quand comme plus moins tout tous ' +
    'bonjour merci salut oui non encore aussi bien ici là école classe maîtresse maître élève cahier livre histoire ' +
    'aujourd hui demain hier petit grande rouge bleu jaune vert blanc noir').split(' ');
  var EN_WORDS = (' the a an and is are was were be been am to of in on at by for with from it its you your he she they we i ' +
    'my me his her their there this that these those what when where why how not but so do does did can could will would ' +
    'have has had one two three hello thank thanks please sorry yes no good morning name school class teacher book story ' +
    'day today tomorrow yesterday little big red blue yellow green white black').split(' ');
  /** 스페인어에서 자주 나오는 낱말 — 프랑스어·영어와 겹치지 않는 것 위주로 골랐어요 */
  var ES_WORDS = (' el la los las una unas y pero porque qué quién cómo cuándo dónde cuánto muy más menos también tampoco hay ' +
    'es son está están estaba estaban era eran fue fueron tengo tiene tenemos tienen quiero quiere quería dijo dice ' +
    'mira miraba miró vio vamos voy iba puedo puede podemos hace hizo hacer hola adiós gracias buenos buenas días noches ' +
    'señor señora niño niña niños niñas casa escuela clase libro cuento amigo amiga amigos familia mamá papá madre padre ' +
    'hermano hermana abuelo abuela agua leche pan manzana flor árbol pájaro perro gato luna sol estrella cielo noche ' +
    'verano día mañana tarde hoy ayer pequeño pequeña grande rojo roja azul amarillo verde blanco negro jugar juego ' +
    'contento triste feliz entiendo comprendo necesito sé hablo vivo llamo llamas llamó tejado cola ojos despacio ' +
    'cierra cerró llena llenó brillaba movió preguntó dormir duerme dormían tierra pueblo ciudad parque').split(' ');

  /** 로마자 글에서 언어(영어/프랑스어/스페인어)를 가려냅니다 — 악센트·철자(’ 생략형)·기본 낱말·어미로 점수를 냅니다. */
  function latinScores(text) {
    var lower = ' ' + String(text || '').toLowerCase().replace(/[’‘]/g, "'") + ' ';
    var words = lower.match(/[a-zà-öø-ÿœæñ']+/g) || [];
    // 프랑스어에만 쓰는 악센트(à â ç è ê ë î ï ô ù û ÿ œ æ)
    var accents = (lower.match(/[àâçèêëîïôùûÿœæ]/g) || []).length;
    // 스페인어에만 쓰는 글자·부호(á í ó ú ñ ¿ ¡) — é·ü 는 프랑스어와 겹쳐 넣지 않았어요
    var esAccents = (lower.match(/[áíóúñ¿¡]/g) || []).length;
    var elisions = (lower.match(/(^|[^a-z])(l|d|j|qu|n|s|m|t|c)'/g) || []).length;
    function hits(list) {
      var n = 0;
      words.forEach(function (w) { if (list.indexOf(w) >= 0) n += 1; });
      return n;
    }
    var frWords = hits(FR_WORDS);
    var enWords = hits(EN_WORDS);
    var esWords = hits(ES_WORDS);
    var fr = accents * 2.2 + elisions * 1.4 + frWords * 1.0;
    var en = enWords * 1.0;
    // 스페인어다운 어미(-ción · -dad · -ito/-ita)도 점수에 더해요
    var es = esAccents * 2.4 + esWords * 1.0;
    es += (lower.match(/ci[oó]n(es)?\b/g) || []).length * 2;
    es += (lower.match(/\b[a-záéíóúñ]+dad(es)?\b/g) || []).length * 1.5;
    es += (lower.match(/\b[a-záéíóúñ]+(ito|ita|itos|itas)\b/g) || []).length * 1.2;
    return { fr: fr, en: en, es: es, words: words.length, accents: accents, elisions: elisions, esAccents: esAccents };
  }

  /**
   * 본문에서 언어를 알아냅니다.
   *   한글 글자 → ko, 한자 → zh, 로마자 → 악센트·생략형·기본 낱말·어미 점수로 fr / es / en
   * 돌려주는 값: { lang, confidence(0~1), scores, letters }
   */
  function detectLang(raw) {
    var text = String(raw == null ? '' : raw);
    var hangul = (text.match(/[가-힣ㄱ-ㅎㅏ-ㅣ]/g) || []).length;
    var han = (text.match(/[\u3400-\u9FFF\uF900-\uFAFF]/g) || []).length;
    var latin = (text.match(/[A-Za-zÀ-ÖØ-öø-ÿŒœÆæÑñ]/g) || []).length;
    var letters = hangul + han + latin;
    var scores = { ko: 0, en: 0, zh: 0, fr: 0, es: 0 };
    if (!letters) return { lang: '', confidence: 0, scores: scores, letters: 0 };
    scores.ko = hangul / letters;
    scores.zh = han / letters;
    if (latin > 0) {
      var ls = latinScores(text);
      scores.fr = ls.fr;
      scores.en = ls.en;
      scores.es = ls.es;
    }
    // 한글이 조금이라도 섞여 있으면 한국어 글이다 (영어 낱말이 섞인 한국어 문장 포함)
    if (scores.ko >= 0.12) {
      return { lang: 'ko', confidence: Math.min(1, 0.55 + scores.ko), scores: scores, letters: letters };
    }
    if (scores.zh >= 0.15) {
      return { lang: 'zh', confidence: Math.min(1, 0.55 + scores.zh), scores: scores, letters: letters };
    }
    if (latin === 0) {
      return { lang: '', confidence: 0, scores: scores, letters: letters };
    }
    // 로마자 글은 가장 점수가 높은 언어로 — 프랑스어·스페인어가 영어보다 높을 때만 그 언어
    var best = 'en';
    var ranked = ['fr', 'es'];
    for (var i = 0; i < ranked.length; i += 1) {
      if (scores[ranked[i]] > scores[best]) best = ranked[i];
    }
    var rest = ['en', 'fr', 'es'].filter(function (c) { return c !== best; });
    var second = Math.max(scores[rest[0]], scores[rest[1]]);
    var conf = scores[best] - second >= 2 ? 0.9 : (scores[best] > 0 ? 0.7 : 0.55);
    return { lang: best, confidence: conf, scores: scores, letters: letters };
  }

  function detectLangCode(text) {
    return detectLang(text).lang || DEFAULT_LANG;
  }

  /* --------------------------------------------------- OCR 결과 정리 */
  function normalizeText(raw, lang) {
    var code = lang || DEFAULT_LANG;
    var lines = String(raw == null ? '' : raw).replace(/\r\n?/g, '\n').split('\n');
    var out = [];
    lines.forEach(function (line) {
      var l = line.replace(/\u3000/g, ' ').trim();
      if (!l) { out.push(''); return; }
      if (code === 'zh') {
        // 한자 사이의 띄어쓰기(tesseract가 글자마다 넣는 공백)는 지운다
        var prev = null;
        var guard = 0;
        while (prev !== l && guard < 6) {
          prev = l;
          l = l.replace(/([\u3400-\u9FFF])\s+(?=[\u3400-\u9FFF])/g, '$1');
          guard += 1;
        }
        l = l.replace(/[ \t]{2,}/g, ' ');
        // 한자가 한 자도 없는 줄(병음·머리글 등)은 버린다
        if (!CJK.test(l)) return;
        // 한자에 붙은 반각 문장부호를 전각으로
        var map = { ',': '，', '?': '？', '!': '！', ';': '；', ':': '：' };
        l = l.replace(/([\u3400-\u9FFF])\s*([,?!;:])\s*/g, function (m, ch, p) { return ch + map[p]; });
        l = l.replace(/\s+([，。！？；：、”’」』）])/g, '$1');
        l = l.replace(/([“‘「『（])\s+/g, '$1');
      } else {
        // 한글·로마자 글이 없는 줄(그림 설명·점수 등)은 버린다
        if (!/[가-힣A-Za-zÀ-ÖØ-öø-ÿÑñ]/.test(l)) return;
        l = l.replace(/[ \t]{2,}/g, ' ');
        l = l.replace(/\s+([,.!?;:，。！？；：])/g, '$1');
      }
      out.push(l.trim());
    });
    return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  /** 사진에서 읽은 중국어 글자를 정리합니다(예전 이름 그대로). */
  function normalizeOcrText(raw) { return normalizeText(raw, 'zh'); }

  /** 사진에서 줄이 바뀐 문장을 다시 이어 붙인다 (한 문장이 두 줄에 걸친 경우) */
  function mergeWrappedLines(text, lang) {
    var code = lang || DEFAULT_LANG;
    var lines = String(text || '').split('\n');
    var out = [];
    lines.forEach(function (line) {
      var cur = line.trim();
      var prev = out.length ? out[out.length - 1] : '';
      var prevOpen = prev && !/[。！？!?；;，,、：:…]$/.test(prev) && !/[。！？!?]/.test(prev);
      if (code === 'zh') {
        if (cur && prevOpen && charset(prev).length >= 10) {
          out[out.length - 1] = prev + cur;
        } else {
          out.push(cur);
        }
        return;
      }
      if (code === 'ko') {
        // 한국어는 띄어쓰기로 이어 붙인다 — 짧은 제목 줄은 그대로 둔다
        if (cur && prevOpen && charset(prev).length >= 18 && !/^[·•\-–—‘“"']/.test(cur)) {
          out[out.length - 1] = prev + ' ' + cur;
        } else {
          out.push(cur);
        }
        return;
      }
      // 영어·프랑스어·스페인어 — 앞 줄이 끝나지 않았고 다음 줄이 소문자로 시작하면 이어 붙인다
      if (cur && prevOpen && /^[a-zà-öø-ÿœæñ]/.test(cur) && charset(prev).length >= 12) {
        out[out.length - 1] = prev + (/-$/.test(prev) ? '' : ' ') + cur;
      } else {
        out.push(cur);
      }
    });
    return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  /* ------------------------------------------------------- 문장 나누기 */
  var ABBREV = /(?:^|\s)(mr|mrs|ms|dr|st|no|vs|etc|e\.g|i\.e|prof|mt)\.$/i;

  function splitSentences(text, lang) {
    var raw = String(text || '').replace(/\r/g, '');
    var code = lang || detectLangCode(raw);
    if (code === 'zh') return splitChinese(raw);
    var out = [];
    raw.split('\n').forEach(function (line) {
      var t = line.trim();
      if (!t) return;
      var buf = '';
      var chars = charset(t);
      for (var i = 0; i < chars.length; i += 1) {
        var ch = chars[i];
        buf += ch;
        if ('.!?…'.indexOf(ch) < 0) continue;
        var next = chars[i + 1] || '';
        // 3.5 처럼 숫자 사이의 점, Mr. 같은 줄임말은 문장 끝이 아니다
        if (ch === '.' && /[0-9]/.test(chars[i - 1] || '') && /[0-9]/.test(next)) continue;
        if (ch === '.' && ABBREV.test(buf)) continue;
        // '1장.' '제1장.' 처럼 아주 짧은 머리말은 문장 끝으로 보지 않는다 (같은 줄 제목이 이어짐)
        if (ch === '.' && charset(buf.trim().replace(/\.$/, '')).length <= 4) continue;
        // 닫는 따옴표는 앞 문장에 붙인다
        while (i + 1 < chars.length && /[”’"')]』」]/.test(chars[i + 1])) {
          i += 1;
          buf += chars[i];
        }
        if (next && next !== ' ' && next !== '　' && code !== 'zh') {
          // 영어·프랑스어·스페인어는 문장부호 뒤에 띄어쓰기가 있어야 문장이 끝난 것으로 본다
          // (스페인어는 다음 문장이 ¿ ¡ 로 시작할 수도 있다)
          if (!/[가-힣]/.test(next) && !/[A-ZÀ-ÖØ-Þ¿¡“"«]/.test(next)) continue;
        }
        var t2 = buf.trim();
        if (t2) out.push(t2);
        buf = '';
      }
      if (buf.trim()) out.push(buf.trim());
    });
    return out;
  }

  function splitChinese(raw) {
    var chars = charset(raw);
    var sentences = [];
    var buf = '';
    var inQuote = false;

    function flush() {
      var t = buf.trim();
      buf = '';
      if (!t) return;
      // 너무 긴 문장은 쉼표에서 한 번 더 끊어 읽기 좋게
      if (charset(t.replace(/\s/g, '')).length > MAX_SENTENCE) {
        pushChunks(t);
      } else {
        sentences.push(t);
      }
    }
    function pushChunks(t) {
      var parts = [];
      var cur = '';
      charset(t).forEach(function (ch) {
        cur += ch;
        if (ch === '，' || ch === ',') { parts.push(cur); cur = ''; }
      });
      if (cur.trim()) parts.push(cur);
      // 두 조각씩 묶어 너무 잘게 나뉘지 않게
      var merged = [];
      parts.forEach(function (p) {
        var last = merged.length - 1;
        if (last >= 0 && charset(merged[last].replace(/\s/g, '')).length < 18) {
          merged[last] += p;
        } else {
          merged.push(p);
        }
      });
      // 쉼표가 하나도 없는 긴 문장은 글자 수로 끊는다
      var final = [];
      merged.forEach(function (m) {
        var cs = charset(m);
        while (cs.length > MAX_SENTENCE) {
          final.push(cs.slice(0, MAX_SENTENCE).join(''));
          cs = cs.slice(MAX_SENTENCE);
        }
        if (cs.length) final.push(cs.join(''));
      });
      final.forEach(function (m) { if (m.trim()) sentences.push(m.trim()); });
    }

    for (var i = 0; i < chars.length; i += 1) {
      var ch = chars[i];
      if (ch === '\n') { flush(); continue; }
      if (ch === '“' || ch === '「' || ch === '『') inQuote = true;
      if (ch === '”' || ch === '」' || ch === '』') inQuote = false;
      buf += ch;
      if (!inQuote && ENDERS.indexOf(ch) >= 0) {
        var j = i;
        while (j + 1 < chars.length && (ENDERS.indexOf(chars[j + 1]) >= 0 || CLOSERS.indexOf(chars[j + 1]) >= 0)) {
          j += 1;
        }
        // 닫는 따옴표 뒤에 “小熊问。”처럼 말한 사람이 이어지면 한 문장으로 본다
        var quoteEnd = /[”’」』）)“]/.test(chars[j]);  // 닫는 따옴표를 여는 따옴표로 잘못 읽은 경우 포함
        if (quoteEnd && j + 1 < chars.length && isCJK(chars[j + 1])) {
          for (var k = i + 1; k <= j; k += 1) buf += chars[k];
          i = j;
          continue;
        }
        for (var m = i + 1; m <= j; m += 1) buf += chars[m];
        i = j;
        flush();
      }
    }
    flush();
    return sentences;
  }

  /* ---------------------------------------------------------- 병음·병기 */
  function pinyinArray(text) {
    var P = root.pinyinPro;
    if (!P || typeof P.pinyin !== 'function') return null;
    try {
      var arr = P.pinyin(String(text || ''), { type: 'array', toneType: 'symbol' });
      return Array.isArray(arr) ? arr : null;
    } catch (e) {
      return null;
    }
  }

  function pinyinOf(text) {
    var arr = pinyinArray(text);
    if (arr && arr.length === charset(text).length) {
      return arr.join(' ').replace(/\s+/g, ' ').trim();
    }
    var P = root.pinyinPro;
    if (!P) return '';
    return String(P.pinyin(String(text || ''), { toneType: 'symbol' }) || '').trim();
  }

  function rubyHtml(text, pyArr) {
    var chars = charset(text);
    var py = pyArr && pyArr.length === chars.length ? pyArr : null;
    var out = '';
    var cell = '';   // 병음이 붙은 한자 + 바로 뒤 문장부호 = 한 칸
    function flush() {
      if (cell) { out += '<span class="zh-cell">' + cell + '</span>'; cell = ''; }
    }
    chars.forEach(function (ch, i) {
      if (isCJK(ch)) {
        flush();
        var p = py ? py[i] : '';
        cell = '<ruby><span class="hz">' + esc(ch) + '</span><rt>' + esc(p || ' ') + '</rt></ruby>';
      } else if (ch === ' ') {
        flush();
        out += '<span class="zh-gap"></span>';
      } else if (cell) {
        // 닫는 부호(。 , ” …)는 앞 글자에 붙여 둔다 — 부호만 다음 줄 맨 앞에 서지 않게
        cell += '<span class="zh-tail zh-punct">' + esc(ch) + '</span>';
      } else {
        out += '<span class="zh-ch is-punct"><span class="hz zh-punct">' + esc(ch) + '</span></span>';
      }
    });
    flush();
    return out;
  }

  /* ------------------------------------------------------- 낱말 나누기 */
  function dictLookup(word) {
    if (!state.dict) return null;
    return state.dict[word] || null;
  }

  function normPinyin(p) {
    return String(p || '').replace(/\s+/g, '').toLowerCase();
  }

  function glossOf(word, py) {
    var entries = dictLookup(word);
    if (!entries || !entries.length) return '';
    var want = normPinyin(py);
    for (var i = 0; i < entries.length; i += 1) {
      if (normPinyin(entries[i][0]) === want) return entries[i][1];
    }
    return entries[0][1] || '';
  }

  /** 사전에 있는 낱말로만 이루어졌다면 쪼개 준다 (예: 小房子 → 小 + 房子) */
  function splitByDict(word) {
    var chars = charset(word);
    if (chars.length < 2) return null;
    var out = [];
    var i = 0;
    while (i < chars.length) {
      var matched = '';
      for (var len = Math.min(4, chars.length - i); len >= 2; len -= 1) {
        var cand = chars.slice(i, i + len).join('');
        if (dictLookup(cand)) { matched = cand; break; }
      }
      if (matched) {
        out.push(matched);
        i += charset(matched).length;
      } else {
        out.push(chars[i]);
        i += 1;
      }
    }
    // 한 글자짜리가 섞여 있으면 쪼개는 의미가 없다
    var singles = out.filter(function (w) { return charset(w).length === 1; }).length;
    if (singles > Math.max(1, Math.floor(out.length / 2))) return null;
    return out.length > 1 ? out : null;
  }

  function rawSegments(sentence) {
    var words = null;
    if (root.Intl && typeof root.Intl.Segmenter === 'function') {
      try {
        var seg = new root.Intl.Segmenter('zh', { granularity: 'word' });
        words = Array.from(seg.segment(sentence)).map(function (s) {
          return { w: s.segment, word: Boolean(s.isWordLike) };
        });
      } catch (e) { words = null; }
    }
    if (!words) {
      words = charset(sentence).map(function (ch) {
        return { w: ch, word: isCJK(ch) };
      });
    }
    // 이웃한 한 글자 낱말이 사전에 있는 두 글자 낱말을 이루면 합친다 (森 + 林 → 森林)
    for (var i = 0; i < words.length - 1; i += 1) {
      var a = words[i];
      var b = words[i + 1];
      if (!a.word || !b.word) continue;
      var ca = charset(a.w);
      var cb = charset(b.w);
      if (ca.length !== 1 || cb.length !== 1) continue;
      var merged = a.w + b.w;
      if (dictLookup(merged)) {
        words.splice(i, 2, { w: merged, word: true });
        i -= 1;
      }
    }
    return words;
  }

  function wordTokens(sentence) {
    var chars = charset(sentence);
    var pyArr = pinyinArray(sentence);
    var aligned = pyArr && pyArr.length === chars.length ? pyArr : null;
    var offset = 0;

    function pyAt(start, len) {
      var piece = chars.slice(start, start + len).join('');
      if (aligned) {
        return aligned.slice(start, start + len).join(' ').replace(/\s+/g, ' ').trim();
      }
      return pinyinOf(piece);
    }

    var tokens = [];
    rawSegments(sentence).forEach(function (seg) {
      var w = seg.w;
      var len = charset(w).length;
      var py = pyAt(offset, len);
      offset += len;
      if (!seg.word || !CJK.test(w)) {
        tokens.push({ w: w, type: 'text' });
        return;
      }
      var whole = dictLookup(w) ? [w] : splitByDict(w);
      if (whole && whole.length > 1) {
        var syllables = py ? py.split(' ') : [];
        var cursor = 0;
        whole.forEach(function (part) {
          var plen = charset(part).length;
          var partPy = syllables.length === chars_of(whole).length
            ? syllables.slice(cursor, cursor + plen).join(' ')
            : pinyinOf(part);
          cursor += plen;
          pushWord(tokens, part, partPy);
        });
      } else {
        pushWord(tokens, w, py);
      }
    });
    return tokens;
  }

  function chars_of(list) {
    var out = [];
    list.forEach(function (w) { out = out.concat(charset(w)); });
    return out;
  }

  function pushWord(tokens, w, py) {
    var pronunciation = py || pinyinOf(w);
    var ko = glossOf(w, pronunciation);
    tokens.push({ w: w, py: pronunciation, ko: ko, known: Boolean(ko), type: 'word' });
  }

  /* ------------------------------------------------ 영어·프랑스어 낱말 나누기 */
  var EN_STOP = ('a an the and or but if then than that this these those there here is am are was were be been being ' +
    'do does did done have has had having to of in on at by for with from into over under about after before again ' +
    'very too also just only not no yes so as it its he she they them his her their our your my me us you i we ' +
    'will would can could should may might must shall let s t re ve ll d m').split(' ');
  var FR_STOP = ('le la les un une des du de d l et ou mais si alors que qui quoi dont où au aux en dans par pour avec ' +
    'sans sur sous vers chez ce cette ces cet mon ma mes ton ta tes son sa ses notre votre leur leurs je tu il elle on ' +
    'nous vous ils elles me te se ne pas plus moins très trop aussi bien encore ici là est sont était étaient être avoir ' +
    'a ai as ont avait avait fait fais je j ai c est n y qu').split(' ');
  var ES_STOP = ('el la los las un una unos unas de del al a en con por para sin sobre entre hasta desde y o pero porque que qué ' +
    'quien quién como cómo cuando cuándo donde dónde cuanto cuánto muy mas más menos también tampoco ya aún todavia todavía ' +
    'si sí no ni mi mis tu tus su sus nuestro nuestra nuestros nuestras me te se nos os le les lo la los las es son está están ' +
    'estaba estaban era eran fue fueron ser estar hay ha han había tenia tenía tiene tengo este esta estos estas ese esa esos ' +
    'esas esto eso aquel aquella allí aquí ahí nada algo alguien nadie cada cual otro otra otros otras todo toda todos todas ' +
    'mismo misma también solo sólo sólo cuando porque aunque mientras pues entonces').split(' ');

  function isStopWord(word, lang) {
    var w = String(word || '').toLowerCase().replace(/[’']/g, "'");
    var list = lang === 'fr' ? FR_STOP : (lang === 'es' ? ES_STOP : EN_STOP);
    if (list.indexOf(w) >= 0) return true;
    // 프랑스어 생략형 (l', d', j', qu', c' …) 은 뜻을 따로 달지 않는다
    if (lang === 'fr' && /^(l|d|j|qu|n|s|m|t|c|jusqu|lorsqu|puisqu)'/.test(w)) return true;
    if (lang === 'en' && /^(it|that|there)'s$/.test(w)) return true;
    return false;
  }

  /** 로마자 문장 → [{ w, type: 'word'|'text', ko }] (띄어쓰기·문장부호는 그대로 보여 준다)
   *  뜻을 다는 낱말은 한 문장에 maxWords 개까지만 — 아이가 한눈에 보는 ‘주요 단어’입니다. */
  function latinTokens(sentence, lang, maxWords) {
    var code = LANG_INFO[lang] && lang !== 'zh' && lang !== 'ko' ? lang : 'en';
    var limit = maxWords === undefined ? 6 : maxWords;
    var words = 0;
    var out = [];
    var re = /[A-Za-zÀ-ÖØ-öø-ÿŒœÆæÑñ]+(?:[’'-][A-Za-zÀ-ÖØ-öø-ÿŒœÆæÑñ]+)*|[^A-Za-zÀ-ÖØ-öø-ÿŒœÆæÑñ]+/g;
    var m;
    while ((m = re.exec(String(sentence || ''))) !== null) {
      var piece = m[0];
      if (!/[A-Za-zÀ-ÖØ-öø-ÿŒœÆæÑñ]/.test(piece)) {
        out.push({ w: piece, type: 'text' });
        continue;
      }
      var plain = piece.replace(/[’']/g, "'");
      var key = plain.toLowerCase();
      // 프랑스어 생략형(l’école, d’un)은 앞 조각만 글자로 두고 뒷 낱말을 따로 보여 준다
      var elision = code === 'fr' ? /^([ldjnsmtc]|qu|jusqu|lorsqu|puisqu)['’](.+)$/i.exec(piece) : null;
      if (elision) {
        out.push({ w: piece.slice(0, elision[1].length + 1), type: 'text' });
        var rest = elision[2];
        var restKey = rest.toLowerCase();
        out.push({
          w: rest,
          type: charset(rest).length < 3 || isStopWord(restKey, code) ? 'text' : 'word',
          key: restKey,
          ko: state.wordCache ? state.wordCache[code + ':' + restKey] || '' : ''
        });
        continue;
      }
      // 너무 짧거나 뜻을 따로 달 필요가 없는 낱말은 글자로만 보여 준다
      if (charset(plain).length < 3 || isStopWord(key, code)) {
        out.push({ w: piece, type: 'text' });
        continue;
      }
      if (limit && words >= limit) {
        out.push({ w: piece, type: 'text' });
        continue;
      }
      words += 1;
      var cached = state.wordCache ? state.wordCache[code + ':' + key] : '';
      out.push({ w: piece, type: 'word', key: key, ko: cached || (code === 'es' ? ES_GLOSSARY[key] || '' : '') });
    }
    return out;
  }

  /** 한국어 문장 → 어절 단위 [{ w, type, ko(쉬운 풀이) }] */
  function koTokens(sentence) {
    return String(sentence || '').split(/(\s+)/).filter(function (x) { return x !== ''; }).map(function (piece) {
      if (!piece.trim()) return { w: piece, type: 'text' };
      var clean = piece.replace(/^[“”‘’"'()\[\]{}·,.\u3001\u3002!?~…:;]+|[“”‘’"'()\[\]{}·,.\u3001\u3002!?~…:;]+$/g, '');
      var gloss = KO_GLOSSARY[clean] || '';
      var stem = clean.length > 2 ? clean.replace(/(은|는|이|가|을|를|에|에서|으로|로|와|과|도|만|의|게|고|면|서)$/, '') : '';
      if (!gloss && stem && KO_GLOSSARY[stem]) gloss = KO_GLOSSARY[stem];
      return { w: piece, type: gloss ? 'word' : 'text', key: clean, ko: gloss };
    });
  }

  /** 초2~3 학년이 책에서 만나는 어려운 낱말 풀이 (짧고 쉬운 말로) */
  var KO_GLOSSARY = {
    '간직하다': '소중히 마음속에 담아 두다',
    '근거': '생각이나 판단을 뒷받침하는 사실',
    '덧붙이다': '말이나 글에 더 보태다',
    '다녀오다': '잠깐 갔다가 돌아오다',
    '짐작': '자세히 알지 못해도 대강 생각함',
    '모둠': '여럿이 함께 하는 작은 무리',
    '발표': '여러 사람 앞에서 내 생각을 말함',
    '준비물': '무엇을 하려고 미리 챙기는 물건',
    '기록': '잊지 않도록 적어 둠',
    '정리': '어지러운 것을 가지런히 함',
    '의견': '어떤 일에 대한 자기 생각',
    '반대': '다른 사람 생각과 다르게 맞섬',
    '제안': '어떤 일을 하자고 내놓는 생각',
    '확인': '틀림없는지 다시 살펴봄',
    '숙제': '집에서 해 오기로 한 공부',
    '급식': '학교에서 점심으로 먹는 밥',
    '보건실': '아플 때 가서 쉬는 교실',
    '칭찬': '잘했다고 칭찬하는 말',
    '격려': '힘을 내라고 북돋아 줌',
    '양보': '내 차례나 자리를 남에게 넘겨 줌',
    '차례': '일이 되어 가는 순서',
    '규칙': '여럿이 지키기로 정한 약속',
    '약속': '서로 지키기로 정한 일',
    '기대': '좋은 일이 생기기를 바람',
    '실망': '바라던 일이 이루어지지 않아 속상함',
    '걱정': '안 좋은 일이 생길까 봐 마음이 놓이지 않음',
    '용기': '무섭거나 힘들어도 해 보려는 마음',
    '노력': '무엇을 이루려고 힘을 다함',
    '친절': '남을 따뜻하게 대해 줌',
    '배려': '남의 마음을 헤아려 잘 챙겨 줌',
    '관찰': '자세히 살펴봄',
    '실험': '알아보려고 직접 해 보는 일',
    '비교': '여럿을 견주어 살펴봄',
    '관심': '마음이 끌려 자꾸 살펴보게 됨',
    '경험': '직접 해 보거나 겪은 일',
    '상상': '머릿속으로 그려 보는 일',
    '표현': '생각이나 느낌을 겉으로 드러냄',
    '어휘': '어떤 사람이 알고 쓰는 낱말',
    '문단': '여러 문장이 모여 이루어진 한 덩어리',
    '제목': '글의 이름',
    '소중하다': '아주 귀하고 중요하다',
    '신기하다': '이상하고 재미있다',
    '뿌듯하다': '마음이 흐뭇하고 자랑스럽다',
    '서운하다': '조금 섭섭하고 아쉽다',
    '아쉽다': '모자라거나 지나가서 안타깝다',
    '조용히': '소리 없이 가만히',
    '스스로': '남의 힘을 빌리지 않고 제 힘으로',
    '함께': '같이, 더불어',
    '먼저': '차례에서 앞서서',
    '어느새': '알아차리지 못하는 사이에 벌써',
    '문득': '갑자기 마음에 떠오르는 모양',
    '가만히': '움직이지 않고 조용히',
    '살며시': '조용하고 조심스럽게',
    '반짝': '작은 빛이 잠깐 빛나는 모양',
    '두근두근': '마음이 설레거나 무서워서 뛰는 모양',
    '산들바람': '부드럽게 부는 바람',
    '양지': '햇볕이 잘 드는 자리',
    '웅성웅성': '여럿이 모여 조용히 떠드는 소리',
    '깔깔': '크게 웃는 소리',
    '반가이': '기쁘게 맞이하는 마음으로',
    '다짐': '마음속으로 굳게 정함',
    '고민': '어떻게 할지 마음속으로 걱정하며 생각함',
    '위로': '슬프거나 힘든 마음을 따뜻하게 감싸 줌',
    '원인': '어떤 일이 생기게 된 까닭',
    '결과': '어떤 일이 끝난 뒤에 생긴 일',
    '주인공': '이야기 속에서 가장 중요한 인물',
    '등장인물': '이야기에 나오는 사람들',
    '배경': '이야기가 일어난 때와 장소',
    '줄거리': '이야기의 핵심이 되는 내용',
    '교훈': '이야기를 통해 배우는 가르침'
  };

  /** 스페인어 그림책·리더스에 자주 나오는 낱말의 한국어 뜻 (정적 판에서도 바로 보이게 앱에 담아 둔다) */
  var ES_GLOSSARY = {
    'hola': '안녕', 'adios': '안녕히', 'adiós': '안녕히', 'gracias': '고마워', 'perdón': '미안해요', 'perdon': '미안해요',
    'favor': '부탁', 'sí': '응', 'si': '만약', 'no': '아니', 'agua': '물', 'leche': '우유', 'pan': '빵', 'manzana': '사과',
    'flor': '꽃', 'árbol': '나무', 'arbol': '나무', 'pájaro': '새', 'pajaro': '새', 'perro': '개', 'gato': '고양이', 'oso': '곰',
    'ratón': '쥐', 'raton': '쥐', 'conejo': '토끼', 'elefante': '코끼리', 'cebra': '얼룩말', 'pollo': '닭', 'monstruo': '괴물',
    'color': '색', 'colores': '색깔', 'día': '날', 'dia': '날', 'tarde': '오후', 'hoy': '오늘', 'ayer': '어제', 'ahora': '지금',
    'tiempo': '시간', 'juego': '놀이', 'pelota': '공', 'zapato': '신발', 'calcetín': '양말', 'botón': '단추', 'sombrero': '모자',
    'paraguas': '우산', 'ventana': '창문', 'puerta': '문', 'cama': '침대', 'mesa': '식탁', 'silla': '의자', 'mano': '손', 'pie': '발',
    'cabeza': '머리', 'boca': '입', 'nariz': '코', 'oreja': '귀', 'pelo': '머리카락', 'corazón': '마음', 'voz': '목소리',
    'palabra': '낱말', 'historia': '이야기', 'cuento': '동화', 'pregunta': '질문', 'respuesta': '대답', 'trabajo': '공부',
    'grupo': '모둠', 'ejemplo': '예', 'solución': '해결책', 'problema': '문제', 'idea': '생각', 'lugar': '장소', 'mundo': '세상',
    'país': '나라', 'ciudad': '도시', 'calle': '길', 'parque': '공원', 'jardín': '정원', 'tienda': '가게', 'tren': '기차',
    'coche': '자동차', 'barco': '배', 'avión': '비행기', 'camino': '길', 'puente': '다리', 'río': '강', 'lluvia': '비', 'nieve': '눈',
    'viento': '바람', 'nube': '구름', 'luz': '빛', 'sombra': '그림자', 'casa': '집', 'escuela': '학교', 'clase': '수업',
    'libro': '책', 'amigo': '친구', 'amiga': '친구', 'amigos': '친구들', 'familia': '가족', 'mamá': '엄마', 'papá': '아빠',
    'madre': '어머니', 'padre': '아버지', 'hermano': '형제', 'hermana': '자매', 'abuelo': '할아버지', 'abuela': '할머니',
    'niño': '아이', 'niña': '여자아이', 'niños': '아이들', 'niñas': '아이들', 'señor': '선생님', 'señora': '선생님',
    'sol': '해', 'mar': '바다', 'playa': '바닷가', 'montaña': '산', 'bosque': '숲', 'animal': '동물', 'comida': '음식',
    'fruta': '과일', 'sopa': '수프', 'queso': '치즈', 'huevo': '달걀', 'noche': '밤', 'verano': '여름', 'invierno': '겨울',
    'cielo': '하늘', 'estrella': '별', 'estrellita': '작은 별', 'estrellas': '별들', 'luna': '달', 'tierra': '땅',
    'tejado': '지붕', 'cola': '꼬리', 'ojos': '눈', 'ojo': '눈', 'feliz': '행복한', 'felices': '행복한', 'triste': '슬픈',
    'contento': '기쁜', 'cansado': '피곤한', 'grande': '큰', 'pequeño': '작은', 'pequeña': '작은', 'alto': '높은', 'bajo': '낮은',
    'largo': '긴', 'corto': '짧은', 'nuevo': '새로운', 'viejo': '오래된', 'bonito': '예쁜', 'feo': '못생긴', 'rápido': '빠른',
    'lento': '느린', 'frío': '추운', 'caliente': '뜨거운', 'dulce': '단', 'salado': '짠', 'suave': '부드러운', 'duro': '딱딱한',
    'limpio': '깨끗한', 'limpia': '깨끗한', 'sucio': '더러운', 'fácil': '쉬운', 'difícil': '어려운', 'rojo': '빨간', 'roja': '빨간', 'azul': '파란',
    'amarillo': '노란', 'verde': '초록', 'blanco': '흰', 'negro': '검은', 'gris': '회색', 'naranja': '주황', 'rosa': '분홍',
    'morado': '보라', 'morada': '보라', 'marrón': '갈색', 'bonita': '예쁜', 'bonitas': '예쁜', 'contenta': '기쁜', 'cansada': '피곤한', 'pequeñita': '작은', 'flores': '꽃들', 'árboles': '나무들', 'pájaros': '새들', 'gatos': '고양이들', 'perros': '개들', 'amigas': '친구들', 'primero': '첫 번째', 'último': '마지막', 'mucho': '많은', 'poco': '적은', 'otro': '다른',
    'otra': '다른', 'mismo': '같은', 'todo': '모두', 'todos': '모두', 'despacio': '천천히', 'bueno': '좋은',
    'buena': '좋은', 'malo': '나쁜', 'juntos': '함께', 'solo': '혼자', 'siempre': '언제나', 'nunca': '결코',
    'es': '~이다', 'son': '~이다', 'era': '~이었다', 'está': '있다', 'estaba': '있었다', 'hay': '있다', 'tiene': '가지고 있다',
    'tengo': '가지고 있다', 'quiero': '원해요', 'quiere': '원한다', 'quería': '원했다', 'puedo': '할 수 있어요', 'puede': '할 수 있다',
    'vamos': '가자', 'voy': '가요', 'va': '간다', 'viene': '온다', 'dice': '말한다', 'dijo': '말했다', 'mira': '본다',
    'miraba': '바라보고 있었다', 'miró': '바라보았다', 'vio': '보았다', 've': '본다', 'habla': '말한다', 'pregunta': '묻는다',
    'preguntó': '물었다', 'responde': '대답한다', 'come': '먹는다', 'bebe': '마신다', 'duerme': '잔다', 'dormir': '자다',
    'dormían': '자고 있었다', 'juega': '논다', 'jugar': '놀다', 'juegan': '논다', 'corre': '달린다', 'salta': '뛴다', 'canta': '노래한다',
    'baila': '춤춘다', 'lee': '읽는다', 'escribe': '쓴다', 'dibuja': '그린다', 'aprende': '배운다', 'sabe': '안다', 'piensa': '생각한다',
    'cree': '믿는다', 'ayuda': '돕는다', 'busca': '찾는다', 'encuentra': '찾는다', 'abre': '연다', 'cierra': '닫는다',
    'cerró': '감았다', 'empieza': '시작한다', 'termina': '끝난다', 'camina': '걷는다', 'sube': '올라간다', 'baja': '내려간다',
    'vive': '산다', 'trabaja': '공부한다', 'brillaba': '반짝였다', 'llamaba': '이름이 ~였다', 'llamó': '불렀다', 'movió': '움직였다',
    'llenó': '가득 찼다', 'mañana': '아침·내일', 'también': '또한', 'necesito': '필요해요', 'entiendo': '이해해요',
    'comprendo': '알아들어요', 'hablo': '말해요', 'vivo': '살아요', 'llamo': '이름이 ~예요', 'llamas': '이름이 ~야'
  };

  /* --------------------------------------------------------- 번역 캐시 */
  function loadCaches() {
    if (!state.sentCache) {
      state.sentCache = readLS(LS.sent, null) || readLS(LS.oldSent, {}) || {};
    }
    if (!state.wordCache) {
      state.wordCache = readLS(LS.words, null) || readLS(LS.oldWords, {}) || {};
    }
    if (!state.tipCache) state.tipCache = readLS(LS.tips, {}) || {};
  }

  function saveSentCache() { writeLS(LS.sent, state.sentCache); }
  function saveWordCache() { writeLS(LS.words, state.wordCache); }
  function saveTipCache() { writeLS(LS.tips, state.tipCache); }

  /**
   * 책에 함께 담아 둔 문장 뜻을 캐시에 심는다.
   * 스페인어 샘플 책처럼 정적 판(GitHub Pages)에 번역 함수가 없어도
   * 문장별 한국어 해석이 바로 보이게 하려고 books.json 에 `sentKo` 로 넣어 둔 값을 쓴다.
   *   - { "원문 문장": "한국어 뜻" } 또는 문장 순서와 같은 배열 둘 다 받는다
   */
  function seedSentenceMeanings(book) {
    if (!book || !book.sentKo) return;
    loadCaches();
    var map = book.sentKo;
    var sentences = splitSentences(book.text || '', bookLang(book));
    var changed = false;
    function put(key, value) {
      if (!key || !value) return;
      if (state.sentCache[key] !== value) {
        state.sentCache[key] = value;
        changed = true;
      }
    }
    if (Array.isArray(map)) {
      sentences.forEach(function (s, i) { put(s, map[i]); });
    } else {
      Object.keys(map).forEach(function (key) { put(key, map[key]); });
    }
    if (changed) saveSentCache();
  }

  function callTranslate(payload) {
    // 정적 판·파일 미리보기에서는 번역 함수가 없다 — 부르지 않고 조용히 넘긴다
    if (FILE_MODE || STATIC) return Promise.resolve(null);
    var body = JSON.stringify(payload);
    return fetch(API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: body
    })
      .then(function (res) { return res.json().catch(function () { return null; }); })
      .catch(function () { return null; });
  }

  /* -------------------------------------------------------------- 모델 */
  function loadPinyinLib() {
    if (root.pinyinPro && typeof root.pinyinPro.pinyin === 'function') return Promise.resolve(root.pinyinPro);
    if (state.libPromise) return state.libPromise;
    state.libPromise = new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = PINYIN_LIB;
      s.async = true;
      s.onload = function () {
        if (root.pinyinPro) resolve(root.pinyinPro);
        else reject(new Error('pinyin'));
      };
      s.onerror = function () { reject(new Error('pinyin-load')); };
      document.head.appendChild(s);
    });
    return state.libPromise;
  }

  function loadDict() {
    if (state.dict) return Promise.resolve(state.dict);
    if (state.dictPromise) return state.dictPromise;
    if (root.__ZH_DICT__) {
      state.dict = root.__ZH_DICT__.w || root.__ZH_DICT__;
      return Promise.resolve(state.dict);
    }
    state.dictPromise = fetch(DICT_URL, { cache: 'force-cache' })
      .then(function (res) { return res.json(); })
      .then(function (json) { state.dict = (json && json.w) || {}; return state.dict; })
      .catch(function () { state.dict = {}; return state.dict; });
    return state.dictPromise;
  }

  function loadOcrLib() {
    if (root.Tesseract) return Promise.resolve(root.Tesseract);
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = OCR_LIB;
      s.async = true;
      s.onload = function () {
        if (root.Tesseract) resolve(root.Tesseract);
        else reject(new Error('ocr'));
      };
      s.onerror = function () { reject(new Error('ocr-load')); };
      document.head.appendChild(s);
    });
  }

  /* ------------------------------------------------------------ 사진 읽기 */
  function loadImageElement(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () { resolve({ img: img, url: url }); };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('image')); };
      img.src = url;
    });
  }

  function prepareCanvas(file) {
    return loadImageElement(file).then(function (loaded) {
      var img = loaded.img;
      var maxSide = 1800;
      var longest = Math.max(img.naturalWidth, img.naturalHeight);
      var scale = longest > maxSide ? maxSide / longest : (longest < 1000 ? maxSide / longest : 1);
      var w = Math.max(1, Math.round(img.naturalWidth * scale));
      var h = Math.max(1, Math.round(img.naturalHeight * scale));
      var canvas = document.createElement('canvas');
      canvas.width = w; canvas.height = h;
      var ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(loaded.url);
      // 그레이스케일 + 대비 늘이기 — 사진이 어두워도 글자가 또렷해진다
      var data = ctx.getImageData(0, 0, w, h);
      var px = data.data;
      var gray = new Uint8ClampedArray(w * h);
      var min = 255, max = 0;
      for (var i = 0, p = 0; i < px.length; i += 4, p += 1) {
        var g = (px[i] * 0.299 + px[i + 1] * 0.587 + px[i + 2] * 0.114) | 0;
        gray[p] = g;
        if (g < min) min = g;
        if (g > max) max = g;
      }
      var range = Math.max(1, max - min);
      for (var j = 0, q = 0; j < px.length; j += 4, q += 1) {
        var v = ((gray[q] - min) * 255) / range;
        v = v < 0 ? 0 : v > 255 ? 255 : v;
        px[j] = px[j + 1] = px[j + 2] = v;
        px[j + 3] = 255;
      }
      ctx.putImageData(data, 0, 0);
      return canvas;
    });
  }

  function ocrStatus(text, isError) {
    var el = $('#zhOcrStatus');
    if (!el) return;
    if (!text) { el.hidden = true; el.textContent = ''; return; }
    el.hidden = false;
    el.textContent = text;
    el.className = 'zh-ocr-status' + (isError ? ' is-error' : '');
  }

  function statusFor(m) {
    var s = String(m.status || '');
    var pct = Math.round((m.progress || 0) * 100);
    var name = langLabel(state.ocrLang || DEFAULT_LANG);
    var size = state.ocrLang === 'zh' ? '약 20MB' : '약 2MB';
    if (s.indexOf('loading language') >= 0) return name + ' 글자 데이터를 받고 있어요 (처음 한 번만 · ' + size + ') ' + pct + '%';
    if (s.indexOf('loading tesseract') >= 0) return '읽기 엔진을 준비하고 있어요 ' + pct + '%';
    if (s.indexOf('initializing') >= 0) return '읽기 엔진을 켜고 있어요 ' + pct + '%';
    if (s.indexOf('recognizing') >= 0) return '사진에서 ' + name + ' 글자를 읽고 있어요 ' + pct + '%';
    return (s ? s : '준비하고 있어요') + ' ' + pct + '%';
  }

  /* 사진 여러 장 읽기 ------------------------------------------------------ */

  /** 여러 장을 읽는 동안 지금 몇 번째 사진인지 (엔진 진행률 문구에 함께 보여 준다) */
  function setOcrPage(index, total) {
    state.ocrPage = total > 1 ? { index: index, total: total } : null;
  }

  /** 진행 상태 문구 — 여러 장이면 '사진 2/5장 읽는 중…'을 앞에 붙인다 */
  function ocrProgress(index, total, detail) {
    var head = total > 1 ? '사진 ' + index + '/' + total + '장 읽는 중…' : '';
    var body = detail ? String(detail) : '';
    if (head && body) return head + ' (' + body + ')';
    if (head) return head;
    return body || '사진을 읽는 중…';
  }

  /** 본문칸에 페이지 글을 빈 줄 하나로 띄워 이어 붙인다 (페이지 구분 = 빈 줄) */
  function appendPageText(current, page) {
    var add = String(page == null ? '' : page).replace(/^\s+|\s+$/g, '');
    if (!add) return String(current == null ? '' : current);
    var base = String(current == null ? '' : current).replace(/\s+$/, '');
    return base ? base + '\n\n' + add : add;
  }

  /** 다 읽은 뒤 보여 줄 한 줄 요약 */
  function batchSummary(total, added, failed, confidence) {
    var conf = confidence ? ' (평균 인식 정확도 ' + Math.round(confidence) + '%)' : '';
    if (!total) return { text: '', isError: false };
    if (total === 1) {
      if (!added) return { text: '글자를 찾지 못했어요. 더 밝게, 글자가 크게 나오도록 다시 찍어 주세요.', isError: true };
      return { text: '읽었어요! 글자가 맞는지 한 번 봐 주세요.' + conf, isError: false };
    }
    if (!added) {
      return {
        text: '사진 ' + total + '장에서 글자를 찾지 못했어요. 더 밝게, 글자가 크게 나오도록 다시 찍어 주세요.',
        isError: true
      };
    }
    if (failed) {
      return {
        text: '사진 ' + total + '장 중 ' + added + '장을 읽었어요. ' + failed + '장은 글자를 찾지 못했어요. 그 페이지만 다시 찍으면 이어 붙여요.' + conf,
        isError: false
      };
    }
    return { text: '사진 ' + total + '장을 모두 읽었어요! 글자가 맞는지 한 번 봐 주세요.' + conf, isError: false };
  }

  /** 언어별 OCR 워커 — 한 번 만든 워커는 계속 씁니다(언어가 달라지면 그 언어 워커를 새로). */
  function ocrWorkerFor(lang) {
    var info = LANG_INFO[lang] || LANG_INFO[DEFAULT_LANG];
    var key = info.ocr;
    if (state.workers[key]) return Promise.resolve(state.workers[key]);
    if (!state.workerPromise) state.workerPromise = {};
    if (state.workerPromise[key]) return state.workerPromise[key];
    state.ocrLang = lang;
    state.workerPromise[key] = loadOcrLib().then(function (T) {
      return T.createWorker(key, 1, {
        workerPath: assetUrl('vendor/tesseract/worker.min.js'),
        corePath: assetUrl('vendor/tesseract/'),
        langPath: assetUrl('vendor/tesseract/lang'),
        logger: function (m) {
          // 엔진 진행률(%)은 지금 읽는 사진 순서와 함께 보여 준다
          var page = state.ocrPage;
          ocrStatus(page ? ocrProgress(page.index, page.total, statusFor(m)) : statusFor(m));
        }
      });
    }).then(function (w) {
      state.workers[key] = w;
      return w;
    });
    return state.workerPromise[key];
  }

  /** 사진 한 장 → { text, confidence, error, fatal } (실패해도 던지지 않고 다음 장으로 넘어간다) */
  function recognizePage(file, index, total, lang) {
    var code = LANG_INFO[lang] ? lang : DEFAULT_LANG;
    return prepareCanvas(file)
      .then(function (canvas) {
        var preview = $('#zhPreview');
        if (preview) {
          try { preview.src = canvas.toDataURL('image/jpeg', 0.7); preview.hidden = false; } catch (e) { /* 무시 */ }
        }
        ocrStatus(ocrProgress(index, total, '읽기 엔진을 불러오고 있어요…'));
        // 작업자(worker)를 만드는 동안에도 canvas 는 이 안에 그대로 둔다
        return ocrWorkerFor(code).then(function (worker) {
          ocrStatus(ocrProgress(index, total, '사진에서 ' + langLabel(code) + ' 글자를 읽고 있어요…'));
          return worker.recognize(canvas);
        });
      })
      .then(function (res) {
        var rawText = res && res.data ? res.data.text : '';
        return {
          text: mergeWrappedLines(normalizeText(rawText, code), code),
          lang: code,
          confidence: res && res.data && res.data.confidence ? res.data.confidence : 0,
          error: '',
          fatal: false
        };
      })
      .catch(function (err) {
        var name = String((err && err.message) || err);
        if (/ocr-load/.test(name)) {
          return {
            text: '',
            confidence: 0,
            error: '읽기 엔진을 불러오지 못했어요. 인터넷을 확인하거나 글자를 직접 붙여 넣어 주세요.',
            fatal: true
          };
        }
        if (/image/.test(name)) {
          return { text: '', confidence: 0, error: '사진을 열지 못했어요. 다른 사진으로 다시 해 보세요.', fatal: false };
        }
        return {
          text: '',
          confidence: 0,
          error: '사진을 읽지 못했어요. 글자를 직접 붙여 넣어 주세요. (' + name + ')',
          fatal: false
        };
      });
  }

  /**
   * 사진 한 장 — 언어를 스스로 정해 읽습니다.
   *   · 편집기에서 언어를 골랐으면 그 언어로 바로 읽습니다.
   *   · '자동'이면 중국어(chi_sim)로 먼저 읽고, 글자가 한글이나 로마자면 그 언어로 한 번 더 읽어
   *     더 나은 글자를 남깁니다(자동 재인식). 두 번째가 실패하면 첫 결과를 그대로 씁니다.
   */
  function recognizeSmartPage(file, index, total) {
    var chosen = state.editorLang && state.editorLang !== 'auto' ? state.editorLang : '';
    var first = chosen || DEFAULT_LANG;
    return recognizePage(file, index, total, first).then(function (res) {
      if (chosen || !res || res.fatal) return res;
      var got = String(res.text || '').replace(/\s/g, '').length;
      // ① 중국어로 읽었는데 글자가 거의 없으면 다른 언어로 차례로 다시 읽어 본다
      if (got < 4) {
        var others = ['eng', 'fra', 'kor'].map(function (ocr) {
          return LANG_ORDER.filter(function (code) { return LANG_INFO[code].ocr === ocr; })[0];
        });
        var found = null;
        var chain = Promise.resolve();
        others.forEach(function (code) {
          chain = chain.then(function () {
            if (found) return null;
            ocrStatus(ocrProgress(index, total, langLabel(code) + ' 글자로 다시 읽어 보고 있어요…'));
            return recognizePage(file, index, total, code)
              .then(function (r) {
                if (r && !r.fatal && String(r.text || '').replace(/\s/g, '').length >= 4) found = r;
              })
              .catch(function () {});
          });
        });
        return chain.then(function () {
          if (!found) return res;
          found.retried = true;
          // 그 글자가 또 다른 언어로 보이면 그 언어로 한 번 더 (예: eng 로 읽었는데 프랑스어)
          var det2 = detectLang(found.text);
          if (!det2.lang || det2.lang === found.lang) return found;
          ocrStatus(ocrProgress(index, total, '글자가 ' + langLabel(det2.lang) + '로 보여 그 언어로 다시 읽고 있어요…'));
          return recognizePage(file, index, total, det2.lang)
            .then(function (again) {
              if (!again || !again.text) return found;
              again.retried = true;
              return again;
            })
            .catch(function () { return found; });
        });
      }
      // ② 글자가 있으면 본문에서 언어를 알아내 그 언어로 한 번 더 (더 정확한 글자)
      var det = detectLang(res.text);
      if (!det.lang || det.lang === first) return res;
      ocrStatus(ocrProgress(index, total, '글자가 ' + langLabel(det.lang) + '로 보여 그 언어로 다시 읽고 있어요…'));
      return recognizePage(file, index, total, det.lang)
        .then(function (again) {
          if (!again || !again.text) return res;
          again.retried = true;
          return again;
        })
        .catch(function () { return res; });
    });
  }

  /**
   * 고른 사진들을 파일(고른) 순서대로 한 장씩 읽어 본문칸에 이어 붙인다.
   * 한 장만 골라도 같은 길로 지나가므로, 이어서 몇 번을 더 골라도 앞의 글에 이어 붙는다.
   */
  function recognizeFiles(fileList) {
    var files = Array.prototype.slice.call(fileList || []).filter(Boolean);
    if (!files.length) return Promise.resolve(0);
    if (state.ocrBusy) {
      toast('아직 사진을 읽고 있어요. 다 읽을 때까지 기다려 주세요.', true);
      return Promise.resolve(0);
    }
    if (FILE_MODE) {
      ocrStatus('미리보기 파일에서는 사진 읽기를 쓸 수 없어요. 배포된 앱에서 찍어 주세요.', true);
      return Promise.resolve(0);
    }
    if (STATIC) {
      ocrStatus('이 주소에서는 사진 읽기를 쓰지 않아요. 책 글을 붙여 넣어 주세요.', true);
      return Promise.resolve(0);
    }

    var total = files.length;
    state.ocrBusy = true;
    setCaptureDisabled(true);
    var added = 0;
    var failed = 0;
    var confidences = [];
    var fatalMessage = '';
    if (total > 1) ocrStatus('사진 ' + total + '장을 고른 순서대로 읽을게요…');

    var chain = Promise.resolve();
    files.forEach(function (file, i) {
      chain = chain.then(function () {
        if (fatalMessage) return null;
        var index = i + 1;
        setOcrPage(index, total);
        ocrStatus(ocrProgress(index, total, '사진을 준비하고 있어요…'));
        return recognizeSmartPage(file, index, total).then(function (result) {
          if (!result) return null;
          if (result.fatal) fatalMessage = result.error;
          if (!result.text) {
            failed += 1;
            if (total > 1 && !result.fatal) {
              ocrStatus(ocrProgress(index, total, '글자를 찾지 못했어요. 다음 사진으로 넘어갈게요.'), false);
            }
            return null;
          }
          added += 1;
          if (result.confidence) confidences.push(result.confidence);
          var ta = $('#zhText');
          if (ta) {
            ta.value = appendPageText(ta.value, result.text);
            ta.dispatchEvent(new Event('input'));
          }
          return null;
        });
      });
    });

    return chain.then(function () {
      state.ocrBusy = false;
      state.ocrPage = null;
      setCaptureDisabled(false);
      if (fatalMessage) {
        var kept = added ? ' 이미 읽은 ' + added + '장은 본문에 있어요.' : '';
        ocrStatus(fatalMessage + kept, true);
        return added;
      }
      var avg = confidences.length
        ? confidences.reduce(function (a, b) { return a + b; }, 0) / confidences.length
        : 0;
      var summary = batchSummary(total, added, failed, avg);
      ocrStatus(summary.text, summary.isError);
      return added;
    });
  }

  /** 사진 한 장 (예전 이름 그대로) */
  function recognize(file) { return recognizeFiles([file]); }

  function setCaptureDisabled(disabled) {
    ['#zhCamera', '#zhAlbum', '#zhManual'].forEach(function (sel) {
      var el = $(sel);
      if (el) el.disabled = disabled;
    });
    var label = $('#zhAlbum');
    if (label && label.closest('label')) label.closest('label').classList.toggle('is-busy', disabled);
  }

  /* ------------------------------------------------------------- 저장소 */
  function loadBooks() {
    var books = readLS(LS.books, null);
    if (!Array.isArray(books)) {
      // 예전 '중국어 읽기' 시절 책을 그대로 이어받는다(모두 중국어 책)
      var old = readLS(LS.oldBooks, []);
      books = Array.isArray(old) ? old : [];
      if (books.length) writeLS(LS.books, books);
    }
    if (!Array.isArray(books)) books = [];
    // 예전 버전에서 저장한 책은 본문이 이미 이 기기에 있으므로 textLoaded 로 표시해 둔다
    books.forEach(function (b) {
      if (!b) return;
      if (b.text && b.textLoaded === undefined) b.textLoaded = true;
      if (!b.lang) b.lang = b.text ? detectLangCode(b.text) : DEFAULT_LANG;
    });
    state.books = books;
  }

  /** 책의 언어 — 저장된 값이 없으면 본문에서 알아낸다(예전 책은 중국어). */
  function bookLang(book) {
    if (!book) return DEFAULT_LANG;
    if (book.lang && LANG_INFO[book.lang]) return book.lang;
    if (book.text) return detectLangCode(book.text);
    return DEFAULT_LANG;
  }

  function saveBooks() {
    // books.json 에서 담은 사본(bundleCopy)은 저장하지 않는다 — 다음에 열 때 책 파일에서 다시 담는다.
    // 이 기기에서 고친 책은 bundleCopy 가 false 라 여기에 남는다.
    writeLS(LS.books, state.books.filter(function (b) { return b && !b.bundleCopy; }));
  }

  function newId() { return 'bk-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6); }

  /** 노션 페이지 id 모양인지 (이 기기에만 있는 책은 'zh-…' 로 시작한다) */
  function isServerId(id) {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(id || ''));
  }

  function upsertBook(book) {
    var i = -1;
    for (var k = 0; k < state.books.length; k += 1) if (state.books[k].id === book.id) { i = k; break; }
    if (i >= 0) state.books[i] = book;
    else state.books.unshift(book);
    saveBooks();
  }

  function findBook(id) {
    for (var i = 0; i < state.books.length; i += 1) if (state.books[i].id === id) return state.books[i];
    return null;
  }

  function deleteBook(id) {
    var book = findBook(id);
    // 책 파일(books.json)에서 온 책은 지운 사실을 남겨, 다음에 열어도 다시 나타나지 않게 한다
    if (book && book.fromBundle) hideBundleBook(book.id);
    state.books = state.books.filter(function (b) { return b.id !== id; });
    saveBooks();
    // 지운 책의 배속도 함께 지운다
    var map = readSpeedMap();
    if (Object.prototype.hasOwnProperty.call(map, id)) {
      delete map[id];
      writeLS(LS.speed, map);
    }
  }

  /* ------------------------------------------- 책 파일(books.json, 정적 판) */
  /** 이 기기에서 지운 묶음 책 id 목록 */
  function bundleHiddenIds() {
    var ids = readLS(LS.bundleHidden, []);
    return Array.isArray(ids) ? ids : [];
  }

  function hideBundleBook(id) {
    if (!id) return;
    var ids = bundleHiddenIds();
    if (ids.indexOf(id) >= 0) return;
    ids.push(id);
    writeLS(LS.bundleHidden, ids);
  }

  /** 같은 책인지 보는 열쇠 — 제목의 띄어쓰기·문장부호를 지우고 소문자로 */
  function bundleTitleKey(title, lang) {
    var t = String(title || '').toLowerCase().replace(/[\s.,!?'"“”‘’·:;()\[\]{}<>~`…\-_/\\|]+/g, '');
    return t ? String(lang || '') + '|' + t : '';
  }

  /**
   * books.json 의 책과 이 기기에 저장된 책을 합친다.
   *  · 이 기기에서 고친 책(같은 id)은 그 내용을 그대로 둔다
   *  · 이 기기에만 있는(예전에 만든) 같은 제목·언어의 책이 있으면 겹쳐 보이지 않게 둘 다 살린다
   *  · 이 기기에서 지운 책은 다시 담지 않는다
   */
  function applyBundle(list) {
    if (!Array.isArray(list)) return 0;
    var hidden = {};
    bundleHiddenIds().forEach(function (id) { hidden[id] = true; });
    var byId = {};
    state.books.forEach(function (b) { if (b && b.id) byId[b.id] = b; });
    var localTitles = {};
    state.books.forEach(function (b) {
      if (!b || b.fromBundle) return;
      var key = bundleTitleKey(b.title, bookLang(b));
      if (key) localTitles[key] = true;
    });
    var seen = {};
    var fresh = [];
    var count = 0;
    list.forEach(function (raw) {
      if (!raw || !raw.id) return;
      var id = String(raw.id);
      if (hidden[id]) return;
      seen[id] = true;
      var local = byId[id];
      if (local) {
        local.fromBundle = true;
        count += 1;
        if (!local.bundleCopy) return;   // 이 기기에서 고친 책 — 손댄 내용을 지우지 않는다
        var text = String(raw.text == null ? local.text : raw.text);
        local.title = String(raw.title || local.title || '내 책');
        if (raw.lang && LANG_INFO[raw.lang]) local.lang = raw.lang;
        else if (!local.lang) local.lang = text ? detectLangCode(text) : DEFAULT_LANG;
        local.text = text;
        local.textLoaded = Boolean(text);
        local.sentences = text ? splitSentences(text, bookLang(local)).length : 0;
        local.createdAt = raw.createdAt || local.createdAt || '';
        local.updatedAt = raw.updatedAt || local.updatedAt || '';
        local.textAt = Date.now();
        return;
      }
      var body = String(raw.text || '');
      var lang = (raw.lang && LANG_INFO[raw.lang]) ? raw.lang : (body ? detectLangCode(body) : DEFAULT_LANG);
      var key2 = bundleTitleKey(raw.title, lang);
      if (key2 && localTitles[key2]) return;  // 이 기기에 같은 책이 이미 있다
      count += 1;
      fresh.push({
        id: id,
        title: String(raw.title || '내 책'),
        lang: lang,
        text: body,
        textLoaded: Boolean(body),
        sentences: body ? splitSentences(body, lang).length : 0,
        createdAt: raw.createdAt || '',
        updatedAt: raw.updatedAt || '',
        textAt: Date.now(),
        fromBundle: true,
        bundleCopy: true,
        // 책 파일에 문장 뜻을 함께 담아 두었으면 그대로 가져온다(스펙인어 샘플 책)
        sentKo: raw.sentKo || null
      });
    });
    // 책 파일에서 빠진 책(노션에서 지운 책)은 이 기기에 담아 둔 사본도 치운다
    state.books = state.books.filter(function (b) {
      return !(b && b.fromBundle && b.bundleCopy && !seen[b.id]);
    }).concat(fresh);
    state.bundleCount = count;
    state.bundleLoaded = true;
    if (typeof document !== 'undefined') renderLibrary();
    return count;
  }

  /** books.json 을 받아 온다 — 정적 판에서만, 한 번만. 실패해도 이 기기 책은 그대로 보여 준다. */
  function loadBundle() {
    if (!STATIC || FILE_MODE) return Promise.resolve(false);
    if (state.bundlePromise) return state.bundlePromise;
    if (typeof root.fetch !== 'function') return Promise.resolve(false);
    var job = root.fetch(assetUrl(BUNDLE_URL), { cache: 'no-store' })
      .then(function (res) {
        if (!res || !res.ok) throw new Error('books.json HTTP ' + (res && res.status));
        return res.json();
      })
      .then(function (json) {
        var list = Array.isArray(json) ? json : (json && Array.isArray(json.books) ? json.books : []);
        applyBundle(list);
        return list.length > 0;
      })
      .catch(function () {
        // 책 파일이 없거나 깨져도 앱은 이 기기에 있는 책으로 그대로 돈다
        state.bundleLoaded = true;
        if (typeof document !== 'undefined') renderLibrary();
        return false;
      });
    state.bundlePromise = job;
    return job;
  }

  /* --------------------------------------------------- 노션과 맞추기 */
  function canSync() {
    // 정적 호스팅·파일 미리보기에서는 노션 책 DB 함수가 없다
    if (STATIC || FILE_MODE) return false;
    return typeof root.fetch === 'function';
  }

  function apiJson(method, url, body) {
    var opts = { method: method, headers: { 'Content-Type': 'application/json' }, cache: 'no-store' };
    if (body !== undefined) opts.body = JSON.stringify(body);
    return root.fetch(url, opts).then(function (res) {
      return res.text().then(function (text) {
        var json = null;
        try { json = text ? JSON.parse(text) : null; } catch (e) { json = null; }
        if (!res.ok || !json || json.ok !== true) {
          var err = new Error((json && (json.message || json.code)) || ('HTTP ' + res.status));
          err.status = res.status;
          err.payload = json;
          throw err;
        }
        return json;
      });
    });
  }

  function clockOf(ms) {
    if (!ms) return '';
    var d = new Date(ms);
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return p(d.getHours()) + ':' + p(d.getMinutes());
  }

  function syncLabel() {
    if (!canSync()) {
      // 정적 판 — books.json 을 받는 동안과 받은 뒤를 알려 준다
      if (STATIC && !state.bundleLoaded && state.books.length) return '노션 책 목록을 불러오는 중…';
      return STATIC && state.bundleCount
        ? '함께 담아 둔 책 ' + state.bundleCount + '권(노션 책 DB + 샘플)을 보여 줘요'
        : '';
    }
    if (state.syncing) return '노션과 맞추는 중…';
    var s = state.sync || {};
    if (s.ok === true) return '노션과 연결됨 · 아이폰·갤럭시 탭에서 같은 목록' + (s.at ? ' · ' + clockOf(s.at) : '');
    if (s.ok === false) return '노션에 연결하지 못했어요. 이 기기에 저장된 책을 보여 줘요.';
    return '노션에서 책 목록을 불러오는 중…';
  }

  function renderSyncNote() {
    var note = $('#zhSyncNote');
    if (!note) return;
    var label = syncLabel();
    note.textContent = label;
    note.hidden = !label;
    note.className = 'form-note zh-sync-note' + (state.sync && state.sync.ok === false ? ' is-error' : '');
  }

  /** 서버 목록과 이 기기 캐시를 합친다. 이 기기에만 있는 책은 뒤에 남겨 두고 이어서 올린다. */
  function applyServerList(serverBooks) {
    var cached = {};
    state.books.forEach(function (b) { if (b && b.id) cached[b.id] = b; });
    var seen = {};
    var merged = (serverBooks || []).map(function (s) {
      seen[s.id] = true;
      var c = cached[s.id];
      // 노션에서 글이 바뀌었으면(다른 기기·노션에서 고침) 기기에 있던 본문은 버리고 다시 받는다.
      // 오래 전에 받은 본문도 다시 받아, 노션에서 손으로 고친 글이 이 기기에도 반영되게 한다.
      var sameTime = c && c.updatedAt && s.updatedAt && String(c.updatedAt) === String(s.updatedAt);
      var fresh = Boolean(c && c.textAt && Date.now() - c.textAt < TEXT_TTL_MS);
      var keepText = Boolean(c && c.textLoaded && (c.dirty || (sameTime && fresh)));
      return {
        id: s.id,
        title: s.title || (c && c.title) || '내 책',
        lang: (s.lang && LANG_INFO[s.lang] ? s.lang : (c && c.lang) || '') || '',
        text: keepText ? c.text : '',
        textLoaded: keepText,
        createdAt: (c && c.createdAt) || s.createdAt || '',
        updatedAt: s.updatedAt || (c && c.updatedAt) || '',
        fromNotion: true
      };
    });
    // 이 기기에만 있는 책만 노션으로 올린다(다른 기기에서 지운 책은 여기서 사라진다)
    var pending = state.books.filter(function (b) { return b && b.text && !seen[b.id] && !b.fromNotion; });
    state.books = merged.concat(pending);
    saveBooks();
    renderLibrary();
  }

  /** 이 기기에만 있는 책(예전에 만든 책·공유받은 책)을 노션에 올린다. */
  function pushPending() {
    var queue = state.books.filter(function (b) {
      if (!b || !b.text) return false;
      if (!isServerId(b.id)) return true;
      return Boolean(b.dirty);
    });
    if (!queue.length) return Promise.resolve(0);
    var done = 0;
    var chain = Promise.resolve();
    queue.slice(0, 30).forEach(function (book) {
      chain = chain.then(function () {
        var task = isServerId(book.id) ? patchRemote(book) : createRemote(book);
        return task.then(function () { done += 1; }).catch(function () { /* 다음에 또 시도한다 */ });
      });
    });
    return chain.then(function () {
      if (done) {
        renderLibrary();
        toast(done + '권을 노션에도 올렸어요. 다른 기기에서도 볼 수 있어요.');
      }
      return done;
    });
  }

  function createRemote(book) {
    return apiJson('POST', BOOKS_API, { title: book.title, text: book.text, lang: book.lang }).then(function (res) {
      var saved = res.book || {};
      var i = state.books.indexOf(book);
      var next = {
        id: saved.id,
        title: saved.title || book.title,
        lang: saved.lang || book.lang || DEFAULT_LANG,
        text: saved.text !== undefined ? saved.text : book.text,
        textLoaded: true,
        sentences: splitSentences(saved.text || book.text).length,
        createdAt: saved.createdAt || book.createdAt || new Date().toISOString(),
        updatedAt: saved.updatedAt || new Date().toISOString(),
        textAt: Date.now(),
        fromNotion: true
      };
      if (i >= 0) state.books[i] = next;
      else state.books.unshift(next);
      saveBooks();
      return next;
    });
  }

  function patchRemote(book) {
    return apiJson('PATCH', BOOKS_API, { id: book.id, title: book.title, text: book.text, lang: book.lang }).then(function (res) {
      var saved = res.book || {};
      book.title = saved.title || book.title;
      book.lang = saved.lang || book.lang || DEFAULT_LANG;
      book.updatedAt = saved.updatedAt || book.updatedAt;
      book.textAt = Date.now();
      book.dirty = false;
      book.fromNotion = true;
      saveBooks();
      return book;
    });
  }

  function deleteRemote(id) {
    return apiJson('DELETE', BOOKS_API + '?id=' + encodeURIComponent(id));
  }

  /** 책 본문이 아직 이 기기에 없으면 노션에서 받아 온다. */
  function ensureText(id) {
    var book = findBook(id);
    if (!book) return Promise.resolve(null);
    var fresh = Boolean(book.textLoaded && book.textAt && Date.now() - book.textAt < TEXT_TTL_MS);
    if (fresh) return Promise.resolve(book);
    if (!book.textLoaded && !isServerId(id)) return Promise.resolve(book);
    if (state.textBusy[id]) return state.textBusy[id];
    if (!canSync()) return Promise.resolve(book.textLoaded ? book : null);
    var job = apiJson('GET', BOOKS_API + '?id=' + encodeURIComponent(id)).then(function (res) {
      var b = findBook(id);
      if (!b || !res.book) return b || null;
      b.text = String(res.book.text || '');
      b.textLoaded = true;
      b.title = res.book.title || b.title;
      if (res.book.lang && LANG_INFO[res.book.lang]) b.lang = res.book.lang;
      b.sentences = splitSentences(b.text).length;
      b.createdAt = res.book.createdAt || b.createdAt;
      b.updatedAt = res.book.updatedAt || b.updatedAt;
      b.textAt = Date.now();
      saveBooks();
      return b;
    }).catch(function (err) {
      // 새로 받지 못해도 기기에 있는 본문이 있으면 그대로 읽을 수 있게 한다
      if (book.textLoaded) return book;
      throw err;
    });
    state.textBusy[id] = job;
    var clear = function () { delete state.textBusy[id]; };
    job.then(clear, clear);
    return job;
  }

  /** 목록에 보이는 책 몇 권의 본문을 미리 받아 미리보기·글자수를 채운다. */
  function prefetchTexts() {
    if (!canSync()) return;
    var now = Date.now();
    var targets = state.books
      .filter(function (b) {
        if (!b || !isServerId(b.id)) return false;
        if (!b.textLoaded) return true;
        return !b.textAt || now - b.textAt >= TEXT_TTL_MS;
      })
      .slice(0, 12);
    if (!targets.length) return;
    var chain = Promise.resolve();
    targets.forEach(function (b) {
      chain = chain.then(function () {
        return ensureText(b.id).then(function () {
          if (state.books.indexOf(b) >= 0) renderLibrary();
        }).catch(function () {});
      });
    });
  }

  /** 노션 목록을 불러와 이 기기 캐시와 합친다. 실패하면 이 기기 책을 그대로 보여 준다. */
  function refreshFromServer(opts) {
    if (!canSync()) return Promise.resolve(false);
    if (state.syncPromise) return state.syncPromise;
    state.syncing = true;
    renderSyncNote();
    var url = BOOKS_API + (opts && opts.refresh ? '?refresh=' + Date.now() : '');
    var job = apiJson('GET', url)
      .then(function (res) {
        if (res.source === 'local') {
          state.sync = { ok: false, at: Date.now(), message: res.warning || '' };
          return false;
        }
        applyServerList(res.books || []);
        state.sync = { ok: true, at: Date.now(), message: res.warning || '' };
        return pushPending().then(function () { return true; });
      })
      .catch(function (err) {
        state.sync = { ok: false, at: Date.now(), message: String((err && err.message) || err) };
        return false;
      })
      .then(function (out) {
        state.syncing = false;
        state.syncPromise = null;
        renderLibrary();
        prefetchTexts();
        return out;
      });
    state.syncPromise = job;
    return job;
  }

  /* --------------------------------------------------------- 화면(목록) */
  function langBadgeHtml(code) {
    var info = langInfo(code);
    return '<span class="zh-lang-badge lang-' + esc(code) + '">' + info.emoji + ' ' + esc(info.label) + '</span>';
  }

  function renderLibrary() {
    var box = $('#zhBooks');
    var count = $('#zhBookCount');
    if (count) count.textContent = state.books.length + '권';
    renderSyncNote();
    if (!box) return;
    if (!state.books.length) {
      if (STATIC && !state.bundleLoaded) {
        box.innerHTML = '<div class="empty">책 목록을 불러오는 중…</div>';
        return;
      }
      box.innerHTML = '<div class="empty"><b>아직 만든 책이 없어요.</b><br />' +
        (STATIC
          ? '책 글을 붙여 넣으면 발음과 뜻이 붙은 책이 돼요.'
          : '책 페이지를 한 장 찍으면 발음과 뜻이 붙은 책이 돼요.') +
        '</div>';
      return;
    }
    box.innerHTML = state.books.map(function (book) {
      var loaded = Boolean(book.textLoaded);
      var code = bookLang(book);
      var sentences = loaded ? (book.sentences || splitSentences(book.text, code).length) : 0;
      var preview = String(book.text || '').replace(/\s+/g, ' ').slice(0, 46);
      var sub = loaded
        ? sentences + '문장 · ' + String(book.text || '').length + '자 · ' + esc(shortDate(book.updatedAt || book.createdAt))
        : '노션에서 본문을 불러오는 중… · ' + esc(shortDate(book.updatedAt || book.createdAt));
      return (
        '<article class="zh-book' + (loaded ? '' : ' is-loading') + '" data-book="' + esc(book.id) + '">' +
        '<div class="zh-book-main">' +
        '<div class="zh-book-head">' + langBadgeHtml(code) + '<h3>' + esc(book.title) + '</h3></div>' +
        '<p class="zh-book-sub">' + sub + '</p>' +
        (loaded && preview ? '<p class="zh-book-preview">' + esc(preview) + '…</p>' : '') +
        '</div>' +
        '<div class="zh-book-actions">' +
        '<button type="button" class="mini-btn is-primary" data-open-book="' + esc(book.id) + '">읽기</button>' +
        '<button type="button" class="mini-btn" data-edit-book="' + esc(book.id) + '">고치기</button>' +
        '</div>' +
        '</article>'
      );
    }).join('');
  }

  /* --------------------------------------------------- 편집기의 언어 고르기 */
  function renderLangSeg() {
    var box = $('#zhLangSeg');
    if (!box) return;
    var options = [{ code: 'auto', label: '자동', emoji: '🔎' }].concat(LANG_ORDER.map(function (code) {
      return { code: code, label: langLabel(code), emoji: langInfo(code).emoji };
    }));
    box.innerHTML = options.map(function (o) {
      var on = state.editorLang === o.code;
      return '<button type="button" class="seg' + (on ? ' is-on' : '') + '" data-lang="' + o.code + '" role="radio" aria-checked="' + (on ? 'true' : 'false') + '">' +
        o.emoji + ' ' + esc(o.label) + '</button>';
    }).join('');
  }

  /** 본문칸 옆에 ‘지금 이 글은 ○○어로 보여요’ 힌트를 보여 준다. */
  function updateLangHint(forceText) {
    var hint = $('#zhTextLang');
    if (!hint) return;
    var ta = $('#zhText');
    var text = forceText !== undefined ? forceText : (ta ? ta.value : '');
    if (!String(text || '').trim()) { hint.hidden = true; hint.textContent = ''; return; }
    var det = detectLang(text);
    if (!det.lang) { hint.hidden = true; hint.textContent = ''; return; }
    var chosen = state.editorLang !== 'auto' ? state.editorLang : det.lang;
    hint.hidden = false;
    hint.textContent = (state.editorLang === 'auto' ? '알아낸 언어: ' : '고른 언어: ') + langLabel(chosen);
    hint.className = 'zh-lang-hint is-' + chosen;
  }

  /* ----------------------------------------------------------- 편집기 */
  function openEditor(book) {
    var ed = $('#zhEditor');
    if (!ed) return;
    // 노션에서 본문을 아직 받지 않은 책이면 먼저 받아 온다
    if (book && !book.textLoaded) {
      ocrStatus('노션에서 본문을 불러오는 중…');
      ensureText(book.id)
        .then(function (full) { if (full) openEditor(full); })
        .catch(function () { ocrStatus('이 책 본문을 불러오지 못했어요. 잠시 뒤 다시 열어 주세요.', true); });
      return;
    }
    state.editingId = book ? book.id : '';
    state.editorLang = book ? bookLang(book) : 'auto';
    ed.hidden = false;
    renderLangSeg();
    var title = $('#zhEditorTitle');
    if (title) title.textContent = book ? '책 고치기' : '새 책';
    var nameInput = $('#zhTitle');
    if (nameInput) nameInput.value = book ? book.title : '';
    var ta = $('#zhText');
    if (ta) ta.value = book ? book.text : '';
    updateLangHint(ta ? ta.value : '');
    var count = $('#zhTextCount');
    if (count) count.textContent = String(ta ? ta.value.length : 0);
    var note = $('#zhSaveNote');
    if (note) { note.textContent = ''; note.className = 'form-note'; }
    var save = $('#zhSave');
    if (save) save.textContent = book ? '고친 내용 저장하기' : '이 책 등록하기';
    var preview = $('#zhPreview');
    if (preview) { preview.hidden = true; preview.removeAttribute('src'); }
    ocrStatus('');
    ed.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function closeEditor() {
    var ed = $('#zhEditor');
    if (ed) ed.hidden = true;
    state.editingId = '';
    var ta = $('#zhText');
    if (ta) ta.value = '';
    var nameInput = $('#zhTitle');
    if (nameInput) nameInput.value = '';
    ocrStatus('');
  }

  function saveBookFromEditor() {
    var note = $('#zhSaveNote');
    var ta = $('#zhText');
    var nameInput = $('#zhTitle');
    var rawText = ta ? ta.value : '';
    // 언어를 먼저 정하고(자동이면 본문에서 알아내고) 그 언어에 맞게 글자를 정리한다
    var guessed = detectLang(rawText);
    var lang = state.editorLang && state.editorLang !== 'auto'
      ? state.editorLang
      : (guessed.lang || (state.editingId ? bookLang(findBook(state.editingId)) : DEFAULT_LANG));
    var text = mergeWrappedLines(normalizeText(rawText, lang), lang);
    if (!text) {
      if (note) { note.textContent = '책 본문을 먼저 넣어 주세요. 사진을 찍거나 책 글을 붙여 넣으면 돼요.'; note.className = 'form-note is-error'; }
      if (ta) ta.focus();
      return;
    }
    var sentences = splitSentences(text, lang);
    var title = (nameInput && nameInput.value.trim()) || (sentences[0] || '내 책').slice(0, 24);
    var existing = state.editingId ? findBook(state.editingId) : null;
    var now = new Date().toISOString();
    var book = {
      id: existing ? existing.id : newId(),
      title: title,
      lang: lang,
      text: text,
      sentences: sentences.length,
      createdAt: existing ? existing.createdAt : now,
      updatedAt: now,
      textLoaded: true,
      textAt: Date.now(),
      fromNotion: Boolean(existing && existing.fromNotion),
      // books.json 책을 고치면 그 책은 이 기기에 남는 사본이 된다(다음에 책 파일에서 덮어쓰지 않음)
      fromBundle: Boolean(existing && existing.fromBundle),
      bundleCopy: false
    };

    // 먼저 이 기기에 저장해 화면을 바로 띄우고, 이어서 노션에 올린다
    upsertBook(book);
    renderLibrary();
    closeEditor();
    openBook(book.id);

    if (!canSync()) {
      toast('‘' + title + '’ 책을 이 기기에 저장했어요');
      return;
    }
    var job = isServerId(book.id) ? patchRemote(book) : createRemote(book);
    job
      .then(function (saved) {
        if (saved && saved.id && saved.id !== book.id) {
          // 새 책은 노션 페이지 id 로 바뀌었다 — 열려 있는 책도 그 id 로 따라간다
          if (state.currentId === book.id) state.currentId = saved.id;
          if (state.editingId === book.id) state.editingId = saved.id;
          moveSpeed(book.id, saved.id);
          renderLibrary();
        }
        toast('‘' + title + '’을 ' + langLabel(lang) + ' 책으로 저장했어요 · 노션에도 기록했어요');
      })
      .catch(function (err) {
        book.dirty = true;
        saveBooks();
        renderLibrary();
        toast('노션에 저장하지 못했어요. 이 기기에 저장해 두었고 연결되면 다시 올려요. (' + ((err && err.message) || '연결 실패') + ')', true);
      });
  }

  /* ------------------------------------------------------------- 읽기 */
  function openBook(id) {
    var book = findBook(id);
    if (!book) return;
    if (book.textLoaded) {
      renderBook(book);
      // 오래 전에 받아 둔 본문이면 뒤에서 조용히 새로 받아 노션과 맞춘다
      if (isServerId(id) && (!book.textAt || Date.now() - book.textAt >= TEXT_TTL_MS)) {
        var before = String(book.text || '');
        ensureText(id)
          .then(function (fresh) {
            if (!fresh || state.currentId !== id) return;
            if (String(fresh.text || '') !== before) {
              renderBook(fresh);
              toast('노션에서 고친 내용을 새로 불러왔어요');
            }
            renderLibrary();
          })
          .catch(function () {});
      }
      return;
    }
    if (!book.textLoaded) {
      var loading = $('#zhReader');
      if (loading) loading.hidden = false;
      var h = $('#zhReaderTitle');
      if (h) h.textContent = book.title;
      var m = $('#zhReaderMeta');
      if (m) m.textContent = '';
      var b = $('#zhSentences');
      if (b) b.innerHTML = '<div class="empty">노션에서 본문을 불러오는 중…</div>';
      ensureText(id)
        .then(function (full) {
          if (full) { renderLibrary(); renderBook(full); }
          else if (b) b.innerHTML = '<div class="empty">이 책 본문을 불러오지 못했어요. 인터넷을 확인하고 다시 열어 주세요.</div>';
        })
        .catch(function () {
          if (b) b.innerHTML = '<div class="empty">이 책 본문을 불러오지 못했어요. 인터넷을 확인하고 다시 열어 주세요.</div>';
        });
      return;
    }
    renderBook(book);
  }

  function renderBook(book) {
    var id = book.id;
    var code = bookLang(book);
    state.currentId = id;
    state.currentLang = code;
    loadCaches();
    seedSentenceMeanings(book);
    renderSpeedChips();

    var reader = $('#zhReader');
    if (reader) reader.hidden = false;
    var titleEl = $('#zhReaderTitle');
    if (titleEl) titleEl.textContent = book.title;
    var badge = $('#zhReaderLang');
    if (badge) {
      badge.hidden = false;
      badge.className = 'badge-soft zh-lang-badge lang-' + code;
      badge.textContent = langInfo(code).emoji + ' ' + langLabel(code);
    }
    var meta = $('#zhReaderMeta');
    if (meta) {
      var n = splitSentences(book.text, code).length;
      meta.textContent = n + '문장 · ' + String(book.text).length + '자 · ' + shortDate(book.updatedAt || book.createdAt);
    }
    var toggle = $('#zhTogglePinyin');
    if (toggle) {
      toggle.hidden = code !== 'zh';
      toggle.textContent = state.showPinyin ? '병음 숨기기' : '병음 보기';
    }
    var box = $('#zhSentences');
    if (box) {
      box.innerHTML = '<div class="empty">' +
        (code === 'zh' ? '병음과 단어 뜻을 준비하고 있어요…' : '문장 뜻과 단어 뜻을 준비하고 있어요…') +
        '</div>';
    }
    if (reader && reader.scrollIntoView) reader.scrollIntoView({ behavior: 'smooth', block: 'start' });

    if (code === 'zh') {
      // 사전과 병음 라이브러리가 준비된 다음에 그린다 (안 그러면 낱말이 한 글자씩 쪼개진다)
      Promise.all([loadDict(), loadPinyinLib()])
        .catch(function () { return null; })
        .then(function () {
          if (state.currentId !== id) return;
          renderSentences(book);
          translateMissing(book);
        });
      return;
    }
    renderSentences(book);
    translateMissing(book);
  }

  function currentBook() { return state.currentId ? findBook(state.currentId) : null; }

  function renderSentences(book) {
    var code = bookLang(book);
    if (code === 'zh') return renderZhSentences(book);
    if (code === 'ko') return renderKoSentences(book);
    return renderLatinSentences(book, code);
  }

  /** 중국어 — 한자 위 병음 + 문장 뜻 + 낱말 카드 */
  function renderZhSentences(book) {
    var box = $('#zhSentences');
    if (!box) return;
    var sentences = splitSentences(book.text, 'zh');
    box.innerHTML = sentences.map(function (sent, idx) {
      var py = pinyinArray(sent);
      var tokens = wordTokens(sent);
      var known = state.sentCache ? state.sentCache[sent] : '';
      var chips = tokens.map(function (t) {
        if (t.type !== 'word') {
          return '<span class="zh-word-sep">' + esc(t.w.replace(/\s/g, '')) + '</span>';
        }
        var cached = state.wordCache ? state.wordCache[t.w] : '';
        var ko = t.ko || cached || '';
        return '<button type="button" class="zh-word' + (ko ? '' : ' is-unknown') + '"' +
          ' data-word="' + esc(t.w) + '" data-py="' + esc(t.py) + '" data-ko="' + esc(ko) + '" data-sent="' + idx + '">' +
          esc(t.w) + '</button>';
      }).join('');
      return (
        '<article class="zh-sentence" data-idx="' + idx + '">' +
        '<div class="zh-line-row">' +
        '<div class="zh-line">' +
        '<button type="button" class="say-btn line-say" data-book-speak="zh-CN" data-text="' + esc(sent) + '" aria-label="중국어로 듣기" title="이 문장 읽어 주기"><span class="say-ico" aria-hidden="true">🔊</span></button>' +
        rubyHtml(sent, py) + '</div>' +
        '</div>' +
        '<div class="zh-sentence-foot">' +
        '<p class="zh-ko" data-ko="' + idx + '">' + (known ? esc(known) : (FILE_MODE || STATIC ? noTranslateNote() : '뜻을 번역하고 있어요…')) + '</p>' +
        '</div>' +
        '<div class="zh-words">' + chips + '</div>' +
        '<div class="zh-word-detail" data-detail="' + idx + '" hidden></div>' +
        '</article>'
      );
    }).join('') || '<div class="empty">읽을 글이 없어요.</div>';

    box.classList.toggle('no-pinyin', !state.showPinyin);
  }

  /** 영어·프랑스어 — 문장 + 문장 뜻 + 주요 낱말 뜻 */
  function renderLatinSentences(book, code) {
    var box = $('#zhSentences');
    if (!box) return;
    var sentences = splitSentences(book.text, code);
    var voice = voiceOf(code);
    box.innerHTML = sentences.map(function (sent, idx) {
      var tokens = latinTokens(sent, code);
      var known = state.sentCache ? state.sentCache[sent] : '';
      var chips = tokens.map(function (t) {
        if (t.type !== 'word') return '<span class="zh-word-sep">' + esc(t.w) + '</span>';
        return '<button type="button" class="zh-word' + (t.ko ? '' : ' is-unknown') + '"' +
          ' data-word="' + esc(t.w) + '" data-key="' + esc(t.key) + '" data-lang="' + code + '"' +
          ' data-ko="' + esc(t.ko) + '" data-sent="' + idx + '">' + esc(t.w) + '</button>';
      }).join('');
      return (
        '<article class="zh-sentence tr-sentence" data-idx="' + idx + '" lang="' + voice + '">' +
        '<div class="tr-line-row">' +
        '<div class="tr-line">' +
        '<button type="button" class="say-btn line-say" data-book-speak="' + voice + '" data-text="' + esc(sent) + '" aria-label="' + esc(langLabel(code)) + '로 듣기" title="이 문장 읽어 주기"><span class="say-ico" aria-hidden="true">🔊</span></button>' +
        esc(sent) + '</div>' +
        '</div>' +
        '<div class="zh-sentence-foot">' +
        '<p class="zh-ko" data-ko="' + idx + '">' + (known ? esc(known) : (FILE_MODE || STATIC ? noTranslateNote() : '뜻을 번역하고 있어요…')) + '</p>' +
        '</div>' +
        (chips ? '<div class="zh-words">' + chips + '</div>' : '') +
        '<div class="zh-word-detail" data-detail="' + idx + '" hidden></div>' +
        '</article>'
      );
    }).join('') || '<div class="empty">읽을 글이 없어요.</div>';
    box.classList.remove('no-pinyin');
  }

  /** 한글 — 문장별 읽기 + 어려운 낱말 풀이 + 영어 표현 팁 */
  function renderKoSentences(book) {
    var box = $('#zhSentences');
    if (!box) return;
    var sentences = splitSentences(book.text, 'ko');
    box.innerHTML = sentences.map(function (sent, idx) {
      var tokens = koTokens(sent);
      var chips = tokens.map(function (t) {
        if (t.type !== 'word') return '<span class="zh-word-sep">' + esc(t.w) + '</span>';
        return '<button type="button" class="zh-word is-gloss" data-word="' + esc(t.key) + '"' +
          ' data-ko="' + esc(t.ko) + '" data-lang="ko" data-sent="' + idx + '">' + esc(t.w) + '</button>';
      }).join('');
      var tip = state.tipCache ? state.tipCache[sent] : '';
      return (
        '<article class="zh-sentence tr-sentence ko-sentence" data-idx="' + idx + '">' +
        '<div class="tr-line-row">' +
        '<div class="tr-line ko-line">' +
        '<button type="button" class="say-btn line-say" data-book-speak="ko-KR" data-text="' + esc(sent) + '" aria-label="한국어로 듣기" title="이 문장 읽어 주기"><span class="say-ico" aria-hidden="true">🔊</span></button>' +
        esc(sent) + '</div>' +
        '</div>' +
        '<div class="zh-sentence-foot">' +
        '<p class="ko-tip" data-tip="' + idx + '">' + (tip ? '🇬🇧 ' + esc(tip) : (FILE_MODE || STATIC ? '' : '영어 표현을 준비하고 있어요…')) + '</p>' +
        '</div>' +
        (chips ? '<div class="zh-words">' + chips + '</div>' : '') +
        '<div class="zh-word-detail" data-detail="' + idx + '" hidden></div>' +
        '</article>'
      );
    }).join('') || '<div class="empty">읽을 글이 없어요.</div>';
    box.classList.remove('no-pinyin');
  }

  function tipEls(idx) { return $$('[data-tip="' + idx + '"]'); }

  /** 문장 뜻·낱말 뜻·영어 표현을 채운다 (이미 아는 것은 기기에 있는 캐시에서) */
  function translateMissing(book) {
    if (FILE_MODE || STATIC) return;
    loadCaches();
    var code = bookLang(book);
    var sentences = splitSentences(book.text, code);

    if (code === 'ko') {
      var missingTip = sentences.filter(function (s) { return !state.tipCache[s]; });
      if (!missingTip.length) return;
      callTranslate({ src: 'ko', target: 'en', sentences: missingTip.slice(0, 12) }).then(function (res) {
        if (!res || !res.ok) {
          $$('.ko-tip').forEach(function (el) {
            if (el.textContent.indexOf('준비하고') >= 0) el.textContent = '영어 표현을 불러오지 못했어요. 문장을 소리 내어 읽어 보세요.';
          });
          return;
        }
        Object.keys(res.sentences || {}).forEach(function (ko) {
          state.tipCache[ko] = res.sentences[ko];
          $$('.ko-tip').forEach(function (el) {
            var idx = Number(el.getAttribute('data-tip'));
            if (sentences[idx] === ko) el.textContent = '🇬🇧 ' + res.sentences[ko];
          });
        });
        saveTipCache();
        retryLater(book, 'tip');
      });
      return;
    }

    // ① 문장 뜻을 먼저 — 한 번에 30문장까지만 물어보고, 남은 문장은 조금 뒤에 이어서
    var missingSent = sentences.filter(function (s) { return !state.sentCache[s]; });
    if (missingSent.length) {
      callTranslate({ src: code, sentences: missingSent.slice(0, 30) }).then(function (res) {
        if (!res || !res.ok) {
          markTranslateError(code);
          return;
        }
        Object.keys(res.sentences || {}).forEach(function (src) {
          state.sentCache[src] = res.sentences[src];
          $$('.zh-ko').forEach(function (el) {
            var idx = Number(el.getAttribute('data-ko'));
            if (sentences[idx] === src) {
              el.textContent = res.sentences[src];
              el.classList.remove('is-error');
            }
          });
        });
        saveSentCache();
        retryLater(book, 'sent');
      });
    }

    // ② 주요 낱말 뜻은 따로 (문장 뜻이 먼저 뜨도록)
    var missingWords = [];
    sentences.forEach(function (sent) {
      var tokens = code === 'zh' ? wordTokens(sent) : latinTokens(sent, code);
      tokens.forEach(function (t) {
        if (t.type !== 'word') return;
        if (code === 'zh') {
          if (!t.ko && !state.wordCache[t.w] && missingWords.indexOf(t.w) < 0) missingWords.push(t.w);
        } else if (!t.ko && !state.wordCache[code + ':' + t.key] && missingWords.indexOf(t.key) < 0) {
          missingWords.push(t.key);
        }
      });
    });
    if (missingWords.length) {
      window.setTimeout(function () {
        if (state.currentId !== book.id) return;
        callTranslate({ src: code, words: missingWords.slice(0, 60) }).then(function (res) {
          if (!res || !res.ok) return;
          Object.keys(res.words || {}).forEach(function (w) {
            state.wordCache[code === 'zh' ? w : code + ':' + w] = res.words[w];
            $$('.zh-word').forEach(function (chip) {
              var key = chip.getAttribute('data-key') || chip.getAttribute('data-word');
              if (key === w && !chip.getAttribute('data-ko')) {
                chip.setAttribute('data-ko', res.words[w]);
                chip.classList.remove('is-unknown');
              }
            });
          });
          saveWordCache();
        });
      }, 400);
    }
  }

  function markTranslateError(code) {
    $$('.zh-ko').forEach(function (el) {
      if (!el.textContent || el.textContent.indexOf('번역하고') >= 0) {
        el.textContent = code === 'zh'
          ? '뜻을 불러오지 못했어요. 병음과 단어 뜻으로 먼저 읽어 보세요.'
          : '뜻을 불러오지 못했어요. 낱말 뜻과 소리로 먼저 읽어 보세요.';
        el.classList.add('is-error');
      }
    });
  }

  /** 남은 문장이 있으면 한 번 더 (무료 번역이 잠깐 막힐 때가 있어요 — 책마다 두 번까지) */
  function retryLater(book, kind) {
    state.translateTry = state.translateTry || {};
    var key = book.id + ':' + kind;
    var tries = state.translateTry[key] || 0;
    if (tries >= 2) return;
    state.translateTry[key] = tries + 1;
    window.setTimeout(function () {
      if (state.currentId === book.id) translateMissing(book);
    }, 1400);
  }

  function showWordDetail(chip) {
    var sentIdx = chip.getAttribute('data-sent');
    var box = $('[data-detail="' + sentIdx + '"]');
    if (!box) return;
    var w = chip.getAttribute('data-word');
    var py = chip.getAttribute('data-py');
    var key = chip.getAttribute('data-key') || w;
    var code = chip.getAttribute('data-lang') || state.currentLang || DEFAULT_LANG;
    var cacheKey = code === 'zh' ? key : code + ':' + key;
    var ko = chip.getAttribute('data-ko') || (state.wordCache && state.wordCache[cacheKey]) || (code === 'es' ? ES_GLOSSARY[String(key).toLowerCase()] : '') || '';
    if (!box.hidden && box.getAttribute('data-word') === w) { box.hidden = true; return; }
    box.hidden = false;
    box.setAttribute('data-word', w);
    var missing = code === 'ko' ? '이 낱말은 풀이가 없어요. 소리 내어 읽어 보세요.' : '뜻을 아직 몰라요. 소리로 먼저 익혀 보세요.';
    box.innerHTML =
      '<span class="zh-wd-hz">' + esc(w) + '</span>' +
      (py ? '<span class="zh-wd-py">' + esc(py) + '</span>' : '') +
      '<span class="zh-wd-ko">' + (ko ? esc(ko) : missing) + '</span>' +
      '<button type="button" class="say-btn" data-book-speak="' + voiceOf(code) + '" data-text="' + esc(w) + '" aria-label="소리로 듣기">🔊</button>';
  }

  /* ----------------------------------------------------------- 읽기 속도 */
  /** 책마다 따로 고르는 배속 — 문장마다 두지 않고, 읽기 화면 위 칩 하나로 정한다 */
  var SPEEDS = [0.5, 0.7, 1];

  function readSpeedMap() {
    var map = readLS(LS.speed, {});
    return map && typeof map === 'object' ? map : {};
  }

  /** 이 책에 저장된 배속(없으면 1배) */
  function speedOf(id) {
    var v = Number(readSpeedMap()[id]);
    return SPEEDS.indexOf(v) >= 0 ? v : 1;
  }

  function setSpeed(id, value) {
    var v = Number(value);
    if (!id || SPEEDS.indexOf(v) < 0) return;
    var map = readSpeedMap();
    map[id] = v;
    writeLS(LS.speed, map);
    renderSpeedChips();
  }

  /** 노션에 새로 올리며 책 id 가 바뀌면 배속도 그 id 로 따라간다 */
  function moveSpeed(fromId, toId) {
    if (!fromId || !toId || fromId === toId) return;
    var map = readSpeedMap();
    if (!Object.prototype.hasOwnProperty.call(map, fromId)) return;
    if (!Object.prototype.hasOwnProperty.call(map, toId)) map[toId] = map[fromId];
    delete map[fromId];
    writeLS(LS.speed, map);
    renderSpeedChips();
  }

  function renderSpeedChips() {
    var box = $('#zhSpeed');
    if (!box) return;
    var val = state.currentId ? speedOf(state.currentId) : 1;
    $$('[data-read-speed]', box).forEach(function (btn) {
      var on = Number(btn.getAttribute('data-read-speed')) === val;
      btn.classList.toggle('is-on', on);
      btn.setAttribute('aria-checked', on ? 'true' : 'false');
    });
    box.setAttribute('aria-label', '이 책 읽기 속도 ' + val + '배속');
  }

  function speedRate(base) {
    return Math.max(0.1, Math.min(2, Number(base) || 1));
  }

  function codeOfVoice(voice) {
    var code = String(voice || '').slice(0, 2).toLowerCase();
    return LANG_INFO[code] ? code : (state.currentLang || DEFAULT_LANG);
  }

  /* ----------------------------------------------------- 재생 중 표시(손끝 피드백) */
  function clearLineSay() {
    var on = $$('.line-say.is-on');
    for (var i = 0; i < on.length; i += 1) on[i].classList.remove('is-on');
  }

  function markLineSay(btn) {
    clearLineSay();
    if (btn) btn.classList.add('is-on');
  }

  /** 문장·낱말 하나 읽어 주기 — 지금 열린 책의 배속을 쓴다 */
  function speakNow(text, voice, btn) {
    var synth = root.speechSynthesis;
    var Utter = root.SpeechSynthesisUtterance;
    if (!synth || typeof Utter !== 'function') { toast('이 브라우저에서는 소리로 읽어 주기를 쓸 수 없어요', true); return; }
    var book = currentBook();
    var code = codeOfVoice(voice);
    var rate = speedRate(langInfo(code).rate * (book ? speedOf(book.id) : 1));
    state.speakingAll = false;
    var allBtn = $('#zhReadAll');
    if (allBtn) allBtn.textContent = '🔊 전체 읽기';
    try {
      // 안드로이드 크롬에서 소리가 씹히지 않도록 공용 도우미(js/tts.js)에 맡긴다
      if (root.EunseoTTS && typeof root.EunseoTTS.speak === 'function') {
        var started = root.EunseoTTS.speak(text, voiceOf(code), rate, { onend: clearLineSay, onerror: clearLineSay });
        if (!started) { clearLineSay(); toast('읽을 글이 없어요', true); }
        else markLineSay(btn);
        return;
      }
      synth.cancel();
      var u = new Utter(String(text || ''));
      u.lang = voiceOf(code);
      u.rate = rate;
      var voices = synth.getVoices ? synth.getVoices() : [];
      for (var i = 0; i < voices.length; i += 1) {
        if (voices[i].lang && String(voices[i].lang).toLowerCase().indexOf(code) === 0) {
          u.voice = voices[i];
          break;
        }
      }
      u.onend = clearLineSay;
      u.onerror = clearLineSay;
      markLineSay(btn);
      synth.speak(u);
    } catch (err) {
      clearLineSay();
      toast('소리로 읽어 주지 못했어요', true);
    }
  }

  /* ----------------------------------------------------------- 읽어 주기 */
  function speakAll() {
    var synth = root.speechSynthesis;
    var Utter = root.SpeechSynthesisUtterance;
    var tts = root.EunseoTTS;
    if (!synth || typeof Utter !== 'function') { toast('이 브라우저에서는 읽어 주기를 쓸 수 없어요', true); return; }
    if (state.speakingAll) {
      if (tts && typeof tts.stop === 'function') tts.stop(); else synth.cancel();
      state.speakingAll = false;
      clearLineSay();
      var b = $('#zhReadAll');
      if (b) b.textContent = '🔊 전체 읽기';
      return;
    }
    var book = currentBook();
    if (!book) return;
    var code = bookLang(book);
    var sentences = splitSentences(book.text, code);
    if (!sentences.length) return;
    state.speakingAll = true;
    var btn = $('#zhReadAll');
    if (btn) btn.textContent = '⏹ 멈추기';
    var i = 0;
    var rate = speedRate(langInfo(code).rate * speedOf(book.id));
    function finish() {
      state.speakingAll = false;
      if (btn) btn.textContent = '🔊 전체 읽기';
    }
    function next() {
      if (!state.speakingAll || i >= sentences.length) {
        finish();
        return;
      }
      var onend = function () { i += 1; window.setTimeout(next, 220); };
      var onerror = function () { i += 1; window.setTimeout(next, 120); };
      if (tts && typeof tts.speak === 'function') {
        if (!tts.speak(sentences[i], voiceOf(code), rate, { onend: onend, onerror: onerror })) finish();
        return;
      }
      var u = new Utter(sentences[i]);
      u.lang = voiceOf(code);
      u.rate = rate;
      u.onend = onend;
      u.onerror = onerror;
      synth.speak(u);
    }
    if (tts && typeof tts.stop === 'function') tts.stop(); else synth.cancel();
    next();
  }

  /* ------------------------------------------------------- 공유·내보내기 */
  function b64urlEncode(str) {
    var bytes = new TextEncoder().encode(String(str));
    var bin = '';
    bytes.forEach(function (b) { bin += String.fromCharCode(b); });
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function b64urlDecode(str) {
    var s = String(str || '').replace(/-/g, '+').replace(/_/g, '/');
    while (s.length % 4) s += '=';
    var bin = atob(s);
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  function shareBook() {
    var book = currentBook();
    if (!book) return;
    var url = root.location.origin + root.location.pathname + '#book=' +
      b64urlEncode(JSON.stringify({ t: book.title, x: book.text, l: bookLang(book) }));
    if (navigator.share) {
      navigator.share({ title: book.title, text: '은서의 다국어 놀이터 — ' + book.title, url: url })
        .catch(function () { copyText(url); });
      return;
    }
    copyText(url);
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () {
        toast('공유 링크를 복사했어요. 다른 기기 브라우저에 붙여 넣으면 열려요.');
      }).catch(function () { window.prompt('이 링크를 복사해 주세요', text); });
    } else {
      window.prompt('이 링크를 복사해 주세요', text);
    }
  }

  function exportBooks() {
    // books.json 에서 담은 사본은 빼고 내보낸다 — 그 책은 이미 노션에 있어,
    // 파일을 Netlify 판에서 가져오면 노션에 같은 책이 또 생길 수 있다.
    var list = state.books.filter(function (b) { return b && !b.bundleCopy; });
    if (!list.length) { toast('내보낼 책이 없어요', true); return; }
    var blob = new Blob([JSON.stringify({ app: 'eunseo-books', version: 2, books: list }, null, 2)], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'eunseo-books-' + todayISO() + '.json';
    document.body.appendChild(a);
    a.click();
    window.setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
    toast('책 ' + list.length + '권을 파일로 내보냈어요');
  }

  function importBooks(file) {
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var json = JSON.parse(String(reader.result || '{}'));
        var list = Array.isArray(json) ? json : json.books;
        if (!Array.isArray(list)) throw new Error('format');
        var added = 0;
        list.forEach(function (b) {
          if (!b || !b.text) return;
          var exists = state.books.some(function (x) { return x.title === b.title && x.text === b.text; });
          if (exists) return;
          var importLang = LANG_INFO[b.lang] ? b.lang : detectLangCode(b.text);
          upsertBook({
            id: newId(),
            title: b.title || '내 책',
            lang: importLang,
            text: normalizeText(b.text, importLang),
            createdAt: b.createdAt || new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            textLoaded: true
          });
          added += 1;
        });
        renderLibrary();
        pushPending();
        toast(added ? added + '권을 가져왔어요' : '새로 가져올 책이 없어요');
      } catch (e) {
        toast('파일을 읽지 못했어요. 내보낸 JSON 파일인지 확인해 주세요.', true);
      }
    };
    reader.readAsText(file);
  }

  function importFromHash() {
    var hash = String(root.location.hash || '');
    var m = /(?:^#|&)(?:book|zh)=([^&]+)/.exec(hash);
    if (!m) return false;
    try {
      var data = JSON.parse(b64urlDecode(m[1]));
      if (!data || !data.x) return false;
      var lang = LANG_INFO[data.l] ? data.l : detectLangCode(data.x);
      var text = normalizeText(data.x, lang);
      var title = data.t || (splitSentences(text, lang)[0] || '내 책');
      var exists = state.books.some(function (b) { return b.title === title && b.text === text; });
      var id;
      if (exists) {
        id = exists.id;
      } else {
        id = newId();
        upsertBook({ id: id, title: title, lang: lang, text: text, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), textLoaded: true });
        pushPending();
        toast('공유받은 책 ‘' + title + '’을 저장했어요');
      }
      if (root.history && root.history.replaceState) {
        root.history.replaceState(null, '', root.location.pathname + root.location.search);
      }
      renderLibrary();
      if (root.__eunseoSwitchTab) root.__eunseoSwitchTab('zhread');
      openBook(id);
      return true;
    } catch (e) {
      return false;
    }
  }

  /* ------------------------------------------------------------- 이벤트 */
  function bindOnce() {
    var newBtn = $('#zhNewBook');
    if (newBtn) newBtn.addEventListener('click', function () { openEditor(null); });

    var closeBtn = $('#zhEditorClose');
    if (closeBtn) closeBtn.addEventListener('click', closeEditor);

    var saveBtn = $('#zhSave');
    if (saveBtn) saveBtn.addEventListener('click', saveBookFromEditor);

    var ta = $('#zhText');
    if (ta) {
      ta.addEventListener('input', function () {
        var c = $('#zhTextCount');
        if (c) c.textContent = String(ta.value.length);
        updateLangHint(ta.value);
      });
    }

    var langSeg = $('#zhLangSeg');
    if (langSeg) {
      langSeg.addEventListener('click', function (e) {
        var btn = e.target.closest('.seg');
        if (!btn) return;
        state.editorLang = btn.getAttribute('data-lang') || 'auto';
        renderLangSeg();
        updateLangHint();
        if (state.editorLang !== 'auto') toast('이 책은 ' + langLabel(state.editorLang) + ' 책으로 읽어요');
      });
    }

    var camera = $('#zhCamera');
    var cameraInput = $('#zhCameraInput');
    if (camera && cameraInput) {
      camera.addEventListener('click', function () { cameraInput.click(); });
      cameraInput.addEventListener('change', function () {
        // 찍은 사진은 한 장이지만, 앨범과 같은 길로 읽어 본문에 이어 붙인다
        var files = Array.prototype.slice.call(cameraInput.files || []);
        cameraInput.value = '';
        if (files.length) recognizeFiles(files);
      });
    }
    var album = $('#zhAlbum');
    if (album) {
      album.addEventListener('change', function () {
        // 여러 장을 한 번에 골라도 고른 순서대로 한 장씩 읽는다 (파일 목록은 바로 복사해 둔다)
        var files = Array.prototype.slice.call(album.files || []);
        album.value = '';
        if (files.length) recognizeFiles(files);
      });
    }
    var manual = $('#zhManual');
    if (manual) manual.addEventListener('click', function () {
      var t = $('#zhText');
      if (t) t.focus();
      ocrStatus('책 글을 붙여 넣고 ‘이 책 등록하기’를 눌러 주세요. 언어는 자동으로 알아내요.');
    });

    var box = $('#zhBooks');
    if (box) {
      box.addEventListener('click', function (e) {
        var open = e.target.closest('[data-open-book]');
        if (open) { openBook(open.getAttribute('data-open-book')); return; }
        var edit = e.target.closest('[data-edit-book]');
        if (edit) {
          var b = findBook(edit.getAttribute('data-edit-book'));
          if (b) openEditor(b);
        }
      });
    }

    var sentences = $('#zhSentences');
    if (sentences) {
      sentences.addEventListener('click', function (e) {
        var say = e.target.closest('[data-book-speak]');
        if (say) { speakNow(say.getAttribute('data-text'), say.getAttribute('data-book-speak'), say); return; }
        var chip = e.target.closest('.zh-word');
        if (chip) { showWordDetail(chip); return; }
      });
    }

    var speedBox = $('#zhSpeed');
    if (speedBox) {
      speedBox.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-read-speed]');
        if (!btn || !state.currentId) return;
        setSpeed(state.currentId, btn.getAttribute('data-read-speed'));
      });
    }

    var toggle = $('#zhTogglePinyin');
    if (toggle) toggle.addEventListener('click', function () {
      state.showPinyin = !state.showPinyin;
      var box2 = $('#zhSentences');
      if (box2) box2.classList.toggle('no-pinyin', !state.showPinyin);
      toggle.textContent = state.showPinyin ? '병음 숨기기' : '병음 보기';
      var prefs = readLS(LS.prefs, {}) || {};
      prefs.showPinyin = state.showPinyin;
      writeLS(LS.prefs, prefs);
    });

    var readAll = $('#zhReadAll');
    if (readAll) readAll.addEventListener('click', speakAll);

    var redetect = $('#zhRedetect');
    if (redetect) {
      redetect.addEventListener('click', function () {
        var book = currentBook();
        if (!book) return;
        var det = detectLang(book.text);
        if (!det.lang) { toast('글에서 언어를 알아내지 못했어요.', true); return; }
        if (det.lang === bookLang(book)) {
          toast('지금도 ' + langLabel(det.lang) + ' 책으로 읽고 있어요.');
          return;
        }
        book.lang = det.lang;
        book.sentences = splitSentences(book.text, det.lang).length;
        saveBooks();
        renderLibrary();
        renderBook(book);
        toast('이 책을 ' + langLabel(det.lang) + ' 책으로 다시 읽어요.');
        if (canSync() && isServerId(book.id)) {
          patchRemote(book).catch(function () { book.dirty = true; saveBooks(); });
        }
      });
    }

    var editBtn = $('#zhEditBook');
    if (editBtn) editBtn.addEventListener('click', function () {
      var b = currentBook();
      if (b) openEditor(b);
    });

    var share = $('#zhShareBook');
    if (share) share.addEventListener('click', shareBook);

    var del = $('#zhDeleteBook');
    if (del) del.addEventListener('click', function () {
      var b = currentBook();
      if (!b) return;
      if (!window.confirm(STATIC
        ? '‘' + b.title + '’ 책을 지울까요? 이 기기에서 지워지고, 되돌릴 수 없어요.'
        : '‘' + b.title + '’ 책을 지울까요? 노션에서도 함께 지워지고, 되돌릴 수 없어요.')) return;
      var backup = state.books.slice();
      var serverId = isServerId(b.id);
      deleteBook(b.id);
      state.currentId = '';
      var reader = $('#zhReader');
      if (reader) reader.hidden = true;
      renderLibrary();
      if (!serverId || !canSync()) { toast('책을 지웠어요'); return; }
      deleteRemote(b.id).then(function () {
        toast('책을 지웠어요 · 노션에서도 지웠어요');
      }).catch(function (err) {
        state.books = backup;
        saveBooks();
        renderLibrary();
        toast('노션에서 지우지 못해 책을 그대로 두었어요. (' + ((err && err.message) || '연결 실패') + ')', true);
      });
    });

    var closeBook = $('#zhCloseBook');
    if (closeBook) closeBook.addEventListener('click', function () {
      state.currentId = '';
      var reader = $('#zhReader');
      if (reader) reader.hidden = true;
      var list = $('#zhLibraryCard');
      if (list) list.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });

    var exp = $('#zhExport');
    if (exp) exp.addEventListener('click', exportBooks);

    var imp = $('#zhImport');
    if (imp) imp.addEventListener('change', function () {
      importBooks(imp.files && imp.files[0]);
      imp.value = '';
    });
  }

  /* ---------------------------------------------------------------- init */
  function init() {
    if (!document.getElementById('view-zhread')) return;
    loadBooks();
    var prefs = readLS(LS.prefs, null) || readLS(LS.oldPrefs, {}) || {};
    state.showPinyin = prefs.showPinyin !== false;
    bindOnce();
    renderLibrary();
    loadDict();
    loadPinyinLib().catch(function () {});
    // 아이폰·갤럭시 탭이 같은 목록을 보도록 노션에서 책 목록을 받아 온다
    refreshFromServer();
    // 정적 판 — 노션 책 DB의 책을 미리 담은 books.json 을 받아 이 기기 책과 합친다
    loadBundle();
    if (root.addEventListener) {
      root.addEventListener('online', function () { refreshFromServer({ refresh: true }); });
      root.addEventListener('focus', function () {
        if (!state.sync.at || Date.now() - state.sync.at > 60 * 1000) refreshFromServer();
      });
    }
    // 공유 링크로 열었으면 바로 그 책을, 아니면 마지막에 보던 책을 연다
    window.setTimeout(function () {
      if (importFromHash()) return;
      var last = readLS(LS.prefs, {}) || {};
      var opened = false;
      var openLast = function () {
        if (opened) return;
        opened = true;
        if (!last.lastBookId || !last.autoOpen) return;
        var found = findBook(last.lastBookId);
        if (found) openBook(found.id);
      };
      // 노션 목록(정적 판은 books.json)을 받은 뒤에 열어야 다른 기기에서 마지막으로 보던 책도 열린다
      var ready = STATIC ? loadBundle() : refreshFromServer();
      ready.then(openLast, openLast);
      window.setTimeout(openLast, 1500);
    }, 60);
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
  }

  var api = {
    state: state,
    LANG_INFO: LANG_INFO,
    KO_GLOSSARY: KO_GLOSSARY,
    langLabel: langLabel,
    voiceOf: voiceOf,
    detectLang: detectLang,
    detectLangCode: detectLangCode,
    latinScores: latinScores,
    normalizeText: normalizeText,
    normalizeOcrText: normalizeOcrText,
    mergeWrappedLines: mergeWrappedLines,
    splitSentences: splitSentences,
    latinTokens: latinTokens,
    koTokens: koTokens,
    bookLang: bookLang,
    renderLangSeg: renderLangSeg,
    updateLangHint: updateLangHint,
    ocrProgress: ocrProgress,
    appendPageText: appendPageText,
    batchSummary: batchSummary,
    recognize: recognize,
    recognizeFiles: recognizeFiles,
    pinyinOf: pinyinOf,
    pinyinArray: pinyinArray,
    rubyHtml: rubyHtml,
    wordTokens: wordTokens,
    glossOf: glossOf,
    splitByDict: splitByDict,
    b64urlEncode: b64urlEncode,
    b64urlDecode: b64urlDecode,
    openBook: openBook,
    loadBooks: loadBooks,
    saveBooks: saveBooks,
    deleteBook: deleteBook,
    findBook: findBook,
    refreshFromServer: refreshFromServer,
    loadBundle: loadBundle,
    applyBundle: applyBundle,
    ensureText: ensureText,
    isServerId: isServerId,
    init: init
  };
  root.ZhReader = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
