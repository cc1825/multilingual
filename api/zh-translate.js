'use strict';

/**
 * GET·POST /api/zh-translate  ·  /.netlify/functions/zh-translate   (vercel.json rewrite)
 *
 * 중국어 책 문장·낱말의 한국어 뜻(MyMemory → Google 순서).
 * 본체는 netlify/functions/zh-translate.js 와 같은 한 벌의 코드입니다.
 */

const { wrap } = require('./_bridge');

module.exports = wrap(require('../netlify/functions/zh-translate.js'));
