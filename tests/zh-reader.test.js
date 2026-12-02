/**
 * tests/zh-reader.test.js — '중국어 읽기' 순수 함수 검사
 *   node tests/zh-reader.test.js
 * 네트워크·브라우저 없이 돌아갑니다(사전과 pinyin-pro는 저장소 안의 파일을 그대로 씁니다).
 */
'use strict';

const path = require('path');
const assert = require('assert');

global.pinyinPro = require(path.join(__dirname, '..', 'public', 'vendor', 'pinyin-pro.js'));
const Zh = require(path.join(__dirname, '..', 'public', 'js', 'zh-reader.js'));
const dictJson = require(path.join(__dirname, '..', 'public', 'data', 'zh-dict.json'));
Zh.state.dict = dictJson.w;

let passed = 0;
function check(name, fn) {
  try {
    fn();
    passed += 1;
    console.log('  ok  ' + name);
  } catch (err) {
    console.error('  FAIL ' + name);
    console.error('       ' + (err && err.message));
    process.exitCode = 1;
  }
}

console.log('zh-reader: 사전');
check('사전이 9,000낱말 이상이고 병음·뜻이 들어 있다', () => {
  const keys = Object.keys(dictJson.w);
  assert(keys.length > 9000, 'entries ' + keys.length);
  const forest = dictJson.w['森林'];
  assert(Array.isArray(forest) && forest[0].length === 2);
  assert.strictEqual(forest[0][1], '숲');
});

check('아이에게 부적절한 낱말이 사전에 없다', () => {
  ['阉人', '阴道口', '本罪'].forEach((w) => {
    assert.strictEqual(dictJson.w[w], undefined, w + ' 가 사전에 있습니다');
  });
});

console.log('zh-reader: OCR 글자 정리');
check('글자 사이 공백을 지운다', () => {
  assert.strictEqual(Zh.normalizeOcrText('小 熊 找 月 亮'), '小熊找月亮');
});

check('한자가 없는 줄(병음)은 버린다', () => {
  assert.strictEqual(Zh.normalizeOcrText('xiǎo xióng\n小熊'), '小熊');
});

check('반각 문장부호를 전각으로 바꾼다', () => {
  assert.strictEqual(Zh.normalizeOcrText('小熊,你好!'), '小熊，你好！');
});

check('줄이 바뀐 한 문장을 이어 붙인다', () => {
  const merged = Zh.mergeWrappedLines('晚上，小熊看见天上的月亮，觉得月亮又\n圆又亮。');
  assert.strictEqual(merged, '晚上，小熊看见天上的月亮，觉得月亮又圆又亮。');
});

check('제목 줄은 첫 문장과 붙이지 않는다', () => {
  const merged = Zh.mergeWrappedLines('小熊找月亮\n从前，有一只小熊，它住在大森林里。');
  assert.strictEqual(merged, '小熊找月亮\n从前，有一只小熊，它住在大森林里。');
});

check('문장부호로 끝난 줄은 붙이지 않는다', () => {
  const merged = Zh.mergeWrappedLines('“月亮，你愿意下来和我玩吗？“小熊问\n月亮不说话。');
  assert.strictEqual(merged, '“月亮，你愿意下来和我玩吗？“小熊问\n月亮不说话。');
});

console.log('zh-reader: 문장 나누기');
check('제목과 문장을 나눈다', () => {
  const list = Zh.splitSentences('小熊找月亮\n从前，有一只小熊，它住在大森林里。');
  assert.deepStrictEqual(list, ['小熊找月亮', '从前，有一只小熊，它住在大森林里。']);
});

check('따옴표 안의 물음표에서는 끊지 않고, 말한 사람까지 한 문장으로 묶는다', () => {
  const list = Zh.splitSentences('“月亮，你愿意下来和我玩吗？”小熊问。月亮不说话。');
  assert.deepStrictEqual(list, ['“月亮，你愿意下来和我玩吗？”小熊问。', '月亮不说话。']);
});

check('사진에서 닫는 따옴표를 여는 따옴표로 읽어도 한 문장으로 묶는다', () => {
  const list = Zh.splitSentences('月亮，你愿意下来和我玩吗？“小熊问\n月亮不说话，只把银色的光洒在草地上。');
  assert.strictEqual(list.length, 2);
  assert.strictEqual(list[0], '月亮，你愿意下来和我玩吗？“小熊问');
});

check('쉼표만 있는 줄은 문장을 새로 시작한다', () => {
  const list = Zh.splitSentences('小熊跟着月光走，走到了小河边，\n它抬头一看，月亮在水里笑呢。');
  assert.strictEqual(list.length, 2);
});

check('아주 긴 문장은 쉼표에서 두 토막으로 나눈다', () => {
  const long = '从前有一只非常可爱的小熊它住在大森林里每天早上都要去找蜂蜜吃然后回家和妈妈一起吃饭晚上还会数星星。';
  const list = Zh.splitSentences(long);
  assert(list.length >= 2, '한 문장으로 남았습니다');
  list.forEach((s) => assert(s.length > 0));
});

console.log('zh-reader: 병음');
check('한자 위 병음을 붙인다', () => {
  const html = Zh.rubyHtml('中国', Zh.pinyinArray('中国'));
  assert(html.indexOf('<span class="zh-cell"><ruby>') === 0, html);
  assert(/<rt>zhōng<\/rt>/.test(html), html);
  assert(/<rt>guó<\/rt>/.test(html), html);
});

check('한자 뒤 문장부호는 같은 칸에 붙여 줄바꿈으로 떨어지지 않는다', () => {
  const html = Zh.rubyHtml('祖国。', Zh.pinyinArray('祖国。'));
  assert.strictEqual((html.match(/<span class="zh-cell">/g) || []).length, 2, html);
  assert(/<\/ruby><span class="zh-tail zh-punct">。<\/span><\/span>$/.test(html), html);
});

check('문장 안에서 다의자 병음을 문맥에 맞게 읽는다', () => {
  assert.strictEqual(Zh.pinyinOf('长大'), 'zhǎng dà');
  assert.strictEqual(Zh.pinyinOf('银行'), 'yín háng');
});

check('문장부호에는 병음을 붙이지 않는다', () => {
  const html = Zh.rubyHtml('好。', Zh.pinyinArray('好。'));
  assert(html.indexOf('zh-punct') > 0);
  assert.strictEqual((html.match(/<ruby>/g) || []).length, 1);
});

console.log('zh-reader: 낱말');
check('사전에 있는 낱말은 병음과 뜻이 붙는다', () => {
  const tokens = Zh.wordTokens('小兔子在森林里迷路了。');
  const words = tokens.filter((t) => t.type === 'word').map((t) => t.w);
  assert(words.indexOf('森林') >= 0, words.join(','));
  const forest = tokens.find((t) => t.w === '森林');
  assert.strictEqual(forest.ko, '숲');
  assert.strictEqual(forest.py, 'sēn lín');
});

check('한 글자로 쪼개진 낱말을 사전에 맞춰 합친다', () => {
  const tokens = Zh.wordTokens('从前，有一只小熊。');
  const words = tokens.filter((t) => t.type === 'word').map((t) => t.w);
  assert(words.indexOf('一只') >= 0, words.join(','));
  assert(words.indexOf('小熊') >= 0, words.join(','));
});

check('문장 문맥의 병음으로 뜻을 고른다 (了 = le)', () => {
  const tokens = Zh.wordTokens('它住在了小房子里。');
  const le = tokens.find((t) => t.w === '了');
  assert(le, '了 가 없습니다');
  assert.strictEqual(le.py, 'le');
});

check('사전에 없는 낱말은 known=false 로 남겨 번역 대상이 된다', () => {
  const tokens = Zh.wordTokens('月光洒在草地上。');
  const unknown = tokens.filter((t) => t.type === 'word' && !t.known).map((t) => t.w);
  assert(unknown.length >= 1, '모두 아는 낱말로 처리됐습니다');
});

console.log('zh-reader: 사진 여러 장 이어 읽기');
check('여러 장 진행 문구에 지금 몇 번째 사진인지 보인다', () => {
  assert.strictEqual(Zh.ocrProgress(2, 5, ''), '사진 2/5장 읽는 중…');
  const withDetail = Zh.ocrProgress(2, 5, '사진에서 한자를 읽고 있어요…');
  assert(withDetail.indexOf('사진 2/5장 읽는 중…') === 0, withDetail);
  assert(withDetail.indexOf('한자를 읽고') > 0, withDetail);
});

check('한 장만 골랐을 때는 예전처럼 사진 순서를 붙이지 않는다', () => {
  assert.strictEqual(Zh.ocrProgress(1, 1, '사진을 준비하고 있어요…'), '사진을 준비하고 있어요…');
  assert.strictEqual(Zh.ocrProgress(1, 1, ''), '사진을 읽는 중…');
});

check('페이지 글을 빈 줄로 띄워 순서대로 이어 붙인다', () => {
  let text = '';
  text = Zh.appendPageText(text, '第一页。');
  text = Zh.appendPageText(text, '第二页。');
  text = Zh.appendPageText(text, '第三页。');
  assert.strictEqual(text, '第一页。\n\n第二页。\n\n第三页。');
});

check('빈 페이지는 건너뛰고 앞 글을 그대로 둔다', () => {
  assert.strictEqual(Zh.appendPageText('第一页。', '   '), '第一页。');
  assert.strictEqual(Zh.appendPageText('', '第二页。'), '第二页。');
  assert.strictEqual(Zh.appendPageText('', ''), '');
});

check('이어 붙인 본문이 문장 단위로 다시 나뉜다 (페이지 경계 유지)', () => {
  const text = Zh.appendPageText('小熊看着水里的月亮。', '月亮没有说话。');
  assert.deepStrictEqual(Zh.splitSentences(text), ['小熊看着水里的月亮。', '月亮没有说话。']);
});

check('여러 장 결과 요약이 읽은 장·못 읽은 장을 구분한다', () => {
  const all = Zh.batchSummary(3, 3, 0, 91);
  assert(/3장을 모두 읽었어요/.test(all.text), all.text);
  assert(all.text.indexOf('91%') > 0, all.text);
  assert.strictEqual(all.isError, false);

  const some = Zh.batchSummary(5, 4, 1, 0);
  assert(/5장 중 4장/.test(some.text), some.text);
  assert(/1장은 글자를 찾지 못했어요/.test(some.text), some.text);
  assert.strictEqual(some.isError, false);

  const none = Zh.batchSummary(5, 0, 5, 0);
  assert.strictEqual(none.isError, true);
  assert(/글자를 찾지 못했어요/.test(none.text), none.text);
});

check('샘플 책 小熊找月亮 은 6문장으로 나뉜다', () => {
  const sample = [
    '从前，森林里住着一只小熊。',
    '今天晚上，天上的月亮又大又圆。',
    '小熊看着水里的月亮，觉得它真可爱。',
    '“月亮，你能下来和我一起玩吗？”小熊问。',
    '月亮没有说话，只是把银色的光洒在草地上。',
    '小熊抬头一看，原来月亮正在水里微笑呢。'
  ].join('\n');
  assert.deepStrictEqual(Zh.splitSentences(sample), sample.split('\n'));
});

console.log('zh-reader: 사진 고르기 화면');
check('앨범 고르기 input 에 multiple 이 붙어 있다', () => {
  const html = require('fs').readFileSync(require('path').join(__dirname, '..', 'public', 'index.html'), 'utf8');
  const tag = /<input[^>]*id="zhAlbum"[^>]*>/.exec(html);
  assert(tag, 'zhAlbum input 을 찾지 못했습니다');
  assert(/\bmultiple\b/.test(tag[0]), tag[0]);
  assert(/accept="image\/\*"/.test(tag[0]), tag[0]);
});

check('여러 장을 고를 수 있다는 안내가 화면에 있다', () => {
  const html = require('fs').readFileSync(require('path').join(__dirname, '..', 'public', 'index.html'), 'utf8');
  assert(/여러 장/.test(html), '여러 장 안내 문구가 없습니다');
});

console.log('zh-reader: 공유 링크');
check('제목과 본문을 링크로 만들고 다시 읽는다', () => {
  const book = { t: '小熊找月亮', x: '从前，有一只小熊。' };
  const code = Zh.b64urlEncode(JSON.stringify(book));
  assert(/^[A-Za-z0-9_-]+$/.test(code), code);
  assert.deepStrictEqual(JSON.parse(Zh.b64urlDecode(code)), book);
});

console.log('zh-reader: 언어 자동 인식');
check('4개 언어를 각각 알아낸다 (ko · en · zh · fr)', () => {
  assert.strictEqual(Zh.detectLang('선생님, 안녕하세요. 오늘 날씨가 좋아요.').lang, 'ko');
  assert.strictEqual(Zh.detectLang('Tom woke up early and looked out of the window.').lang, 'en');
  assert.strictEqual(Zh.detectLang('从前，森林里住着一只小熊。').lang, 'zh');
  assert.strictEqual(Zh.detectLang('Je m’appelle Candy et j’ai huit ans.').lang, 'fr');
});

check('프랑스어는 악센트·생략형·기본 낱말로 갈라낸다', () => {
  assert.strictEqual(Zh.detectLang('L’école est très grande.').lang, 'fr');
  assert.strictEqual(Zh.detectLang('Ça va bien, merci beaucoup.').lang, 'fr');
  assert.strictEqual(Zh.detectLang('The school is very big.').lang, 'en');
});

check('한국어 문장에 영어 낱말이 섞여도 한국어로 본다', () => {
  assert.strictEqual(Zh.detectLang('오늘은 English 책을 읽었어요.').lang, 'ko');
});

check('글자가 없으면 빈 언어를 돌려준다', () => {
  assert.strictEqual(Zh.detectLang('123 456 !?').lang, '');
  assert.strictEqual(Zh.detectLang('').lang, '');
});

check('알아낸 언어의 신뢰도는 0과 1 사이', () => {
  const d = Zh.detectLang('Le petit chat mange du pain.');
  assert(d.confidence > 0 && d.confidence <= 1, String(d.confidence));
});

console.log('zh-reader: 언어별 문장 나누기');
check('영어는 마침표·물음표에서 나누고 줄임말·숫자는 붙여 둔다', () => {
  const list = Zh.splitSentences('Tom woke up early. He saw a cat! 3.5 miles away Mr. Kim ran.', 'en');
  assert.deepStrictEqual(list, ['Tom woke up early.', 'He saw a cat!', '3.5 miles away Mr. Kim ran.']);
});

check('프랑스어 문장도 나눈다', () => {
  const list = Zh.splitSentences('Le petit chat est là. Il mange du pain !', 'fr');
  assert.strictEqual(list.length, 2);
  assert.strictEqual(list[0], 'Le petit chat est là.');
});

check('한국어 문장은 마침표·느낌표·줄바꿈에서 나눈다', () => {
  const list = Zh.splitSentences('선생님, 안녕하세요. 오늘 날씨가 좋아요!\n같이 놀자.', 'ko');
  assert.deepStrictEqual(list, ['선생님, 안녕하세요.', '오늘 날씨가 좋아요!', '같이 놀자.']);
});

check('중국어 문장 나누기는 예전 그대로다', () => {
  const list = Zh.splitSentences('小熊找月亮\n从前，有一只小熊，它住在大森林里。');
  assert.deepStrictEqual(list, ['小熊找月亮', '从前，有一只小熊，它住在大森林里。']);
});

console.log('zh-reader: 언어별 낱말');
check('영어 낱말 — 뜻을 달 낱말만 word 로 남는다', () => {
  const tokens = Zh.latinTokens('The little cat sat on a mat.', 'en');
  const words = tokens.filter((t) => t.type === 'word').map((t) => t.w);
  assert.ok(words.indexOf('little') >= 0, words.join(','));
  assert.ok(words.indexOf('cat') >= 0, words.join(','));
  assert.ok(words.indexOf('The') < 0, '관사가 낱말로 남음');
  assert.ok(words.indexOf('on') < 0, '전치사가 낱말로 남음');
});

check('프랑스어 낱말 — 생략형(l’, d’)은 낱말로 세지 않는다', () => {
  const tokens = Zh.latinTokens('Le chat mange du pain à l’école.', 'fr');
  const words = tokens.filter((t) => t.type === 'word').map((t) => t.w);
  assert.ok(words.indexOf('chat') >= 0, words.join(','));
  assert.ok(words.indexOf('mange') >= 0, words.join(','));
  assert.ok(words.indexOf('école') >= 0, words.join(','));
  assert.ok(words.indexOf('Le') < 0, '관사가 낱말로 남음');
  assert.ok(words.indexOf('du') < 0, '부분관사가 낱말로 남음');
});

check('한국어 낱말 — 어려운 낱말에 쉬운 풀이가 붙는다', () => {
  const tokens = Zh.koTokens('모둠에서 제가 기록을 맡아도 될까요?');
  const glossed = tokens.filter((t) => t.type === 'word');
  const joined = glossed.map((t) => t.ko).join(' / ');
  assert.ok(/작은 무리|적어 둠/.test(joined), joined);
  assert.ok(glossed.length >= 2, String(glossed.length));
});

check('한국어 풀이 사전은 40낱말 이상이고 모두 쉬운 말이다', () => {
  const keys = Object.keys(Zh.KO_GLOSSARY);
  assert.ok(keys.length >= 40, String(keys.length));
  keys.forEach((k) => {
    assert.ok(Zh.KO_GLOSSARY[k].length >= 4, k);
    assert.ok(Zh.KO_GLOSSARY[k].length <= 40, k);
  });
});

console.log('zh-reader: 언어별 글자 정리');
check('영어 글은 로마자 줄을 남기고 숫자만 있는 줄은 버린다', () => {
  assert.strictEqual(Zh.normalizeText('Tom sat down.\n12\nHe ran.', 'en'), 'Tom sat down.\nHe ran.');
});

check('한국어 글은 한글 줄을 남긴다', () => {
  assert.strictEqual(Zh.normalizeText('은서가 웃었어요.\n12\n다시 읽었어요.', 'ko'), '은서가 웃었어요.\n다시 읽었어요.');
});

check('중국어 정리는 예전과 같다 (한자 사이 공백 제거)', () => {
  assert.strictEqual(Zh.normalizeText('小 熊 找 月 亮', 'zh'), '小熊找月亮');
});

check('영어 줄바꿈은 소문자로 이어질 때만 붙인다', () => {
  assert.strictEqual(Zh.mergeWrappedLines('The cat sat on\nthe mat.', 'en'), 'The cat sat on the mat.');
  assert.strictEqual(Zh.mergeWrappedLines('Chapter One\nThe cat sat.', 'en'), 'Chapter One\nThe cat sat.');
});

check('책 언어가 없으면 본문에서 알아낸다', () => {
  assert.strictEqual(Zh.bookLang({ text: 'Je suis un chat.' }), 'fr');
  assert.strictEqual(Zh.bookLang({ text: '동화가 시작됩니다.' }), 'ko');
  assert.strictEqual(Zh.bookLang({ text: '小熊找月亮。' }), 'zh');
  assert.strictEqual(Zh.bookLang({ lang: 'en', text: '小熊' }), 'en');
});

console.log('\n' + passed + '개 통과' + (process.exitCode ? ' · 실패 있음' : ''));
