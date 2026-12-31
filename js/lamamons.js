/* ✨ 라마몬스 이야기책 선반 — 8개국어 움직이는 그림책 (v43)
 *
 * 라이브러리 맨 위의 `✨ 라마몬스 이야기책` 카드는 이 파일이 필터에 맞춰 보였다 숨겼다 한다.
 * 카드를 누르면 같은 사이트의 ./lamamons-book1.html 로 이동한다(같은 탭 → 브라우저 뒤로가기나
 * 그림책 안의 `← 놀이터` 버튼으로 이 화면에 그대로 돌아온다).
 * 기존 책·교과서·원음·드라이브 동기화 코드는 건드리지 않는다.
 */
(function () {
  'use strict';

  // 그림책에 들어 있는 8개 언어 — 이 중 하나를 고르면 선반을 보여 준다 (일본어는 라이브러리 언어 탭엔 없고 페어링 읽기 전용).
  var LANGS = ['ko', 'en', 'zh', 'es', 'fr', 'de', 'ru', 'ja'];
  // 검색어에 걸리는 낱말 (한·영·중·스·프·독·러·일 + 기타)
  var HAY = [
    '라마몬스', 'lamamons', 'lamamon', '찌릿', 'jjirit', '8개국어', '그림책', '움직이는', '이야기책',
    '拉玛蒙斯', '滋滋', 'ラマモンス', 'ピリちゃん', 'ламамонс', 'искорка',
    'chispita', 'éclair', 'eclair', 'blitzchen', 'manyi', 'byeonbyeoni'
  ];

  function stateOf() {
    return (window.__eunseo && window.__eunseo.state) || null;
  }

  function renderShelf(filters) {
    var box = document.getElementById('lamaShelf');
    if (!box) return;
    var st = stateOf();
    var f = filters || {
      lang: st ? (st.langFilter || 'all') : 'all',
      type: st ? (st.typeFilter || 'all') : 'all',
      stage: st ? (st.stageFilter || 'all') : 'all',
      q: st ? (st.q || '') : ''
    };
    var langOk = !f.lang || f.lang === 'all' || LANGS.indexOf(f.lang) >= 0;
    var typeOk = !f.type || f.type === 'all' || f.type === 'book';
    var stage = String(f.stage || 'all');
    var stageOk = stage === 'all';
    var q = String(f.q || '').trim().toLowerCase();
    var qOk = !q || HAY.some(function (w) { return w.indexOf(q) >= 0 || q.indexOf(w) >= 0; });
    box.hidden = !(langOk && typeOk && stageOk && qOk);
  }

  window.LamamonsShelf = { renderShelf: renderShelf };
})();
