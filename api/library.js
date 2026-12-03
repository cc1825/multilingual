'use strict';

/**
 * GET /api/library  ·  GET /.netlify/functions/library   (vercel.json rewrite)
 *
 * 노션 '자료 목록' 페이지를 읽어 앱의 자료 JSON 을 돌려줍니다.
 * 본체는 netlify/functions/library.js 와 같은 한 벌의 코드입니다.
 */

const { wrap } = require('./_bridge');

module.exports = wrap(require('../netlify/functions/library.js'));
