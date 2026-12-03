'use strict';

/**
 * GET·POST /api/notion-log  ·  /.netlify/functions/notion-log   (vercel.json rewrite)
 *
 * 노션 '은서 책 기록 db' 읽기·저장.
 * 본체는 netlify/functions/notion-log.js 와 같은 한 벌의 코드입니다.
 */

const { wrap } = require('./_bridge');

module.exports = wrap(require('../netlify/functions/notion-log.js'));
