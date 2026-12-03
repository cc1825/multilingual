'use strict';

/**
 * GET·POST·PATCH·DELETE /api/zh-books  ·  /.netlify/functions/zh-books   (vercel.json rewrite)
 *
 * 노션 '중국어 책 DB'(앱 📖 내 책 읽기) 조회·등록·수정·보관.
 * 본체는 netlify/functions/zh-books.js 와 같은 한 벌의 코드입니다.
 */

const { wrap } = require('./_bridge');

module.exports = wrap(require('../netlify/functions/zh-books.js'));
