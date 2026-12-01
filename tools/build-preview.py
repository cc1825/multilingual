#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""eunseo-reading-app/public 의 HTML·CSS·JS·자료를 하나의 HTML 파일로 묶습니다.

사용:
  python3 tools/build-preview.py            # ../eunseo-reading-app-preview.html 생성
  python3 tools/build-preview.py out.html   # 경로 지정

만든 파일은 파일로 바로 열어도(file://) 3개 탭·필터·검색·영상/낭독 링크·기기 저장이
동작합니다. 노션 연결은 배포본에서만 동작합니다.
"""
import base64
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PUB = ROOT / 'public'


def main() -> None:
    out = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT.parent / 'eunseo-reading-app-preview.html'

    html = (PUB / 'index.html').read_text(encoding='utf-8')
    css = (PUB / 'css' / 'styles.css').read_text(encoding='utf-8')
    js = (PUB / 'js' / 'app.js').read_text(encoding='utf-8')
    tts_js = (PUB / 'js' / 'tts.js').read_text(encoding='utf-8')
    zh_js = (PUB / 'js' / 'zh-reader.js').read_text(encoding='utf-8')
    pinyin = (PUB / 'vendor' / 'pinyin-pro.js').read_text(encoding='utf-8')
    zh_dict = (PUB / 'data' / 'zh-dict.json').read_text(encoding='utf-8')
    json.loads(zh_dict)  # 형식 검사
    lib_text = (PUB / 'data' / 'library.json').read_text(encoding='utf-8')
    lib = json.loads(lib_text)  # 형식 검사
    icon180 = 'data:image/png;base64,' + base64.b64encode((PUB / 'icon-180.png').read_bytes()).decode('ascii')
    icon192 = 'data:image/png;base64,' + base64.b64encode((PUB / 'icon-192.png').read_bytes()).decode('ascii')

    data_js = json.dumps(lib, ensure_ascii=False, separators=(',', ':')).replace('</', '<\\/')
    zh_dict_js = zh_dict.replace('</', '<\\/')

    replacements = [
        ('<link rel="manifest" href="./manifest.webmanifest" />\n', ''),
        ('<link rel="apple-touch-icon" sizes="180x180" href="./icon-180.png" />', '<link rel="apple-touch-icon" sizes="180x180" href="%s" />' % icon180),
        ('<link rel="icon" type="image/png" sizes="192x192" href="./icon-192.png" />', '<link rel="icon" type="image/png" sizes="192x192" href="%s" />' % icon192),
        ('<link rel="icon" href="./icon.svg" type="image/svg+xml" />\n', ''),
        ('<link rel="stylesheet" href="./css/styles.css" />', '<style>\n' + css + '\n</style>'),
        (
            '<script src="js/tts.js" defer></script>',
            '<script>\n' + tts_js.replace('</script>', '<\\/script>') + '\n</script>',
        ),
        (
            '<script src="js/zh-reader.js" defer></script>',
            '<script>window.pinyinPro = window.pinyinPro || null;</script>\n<script>\n' + pinyin.replace('</script>', '<\\/script>') + '\n</script>\n'
            '<script>window.__ZH_DICT__ = ' + zh_dict_js + ';</script>\n'
            '<script>\n' + zh_js.replace('</script>', '<\\/script>') + '\n</script>',
        ),
        (
            '<script src="js/app.js" defer></script>',
            '<script>window.__LIB_DATA__ = ' + data_js + ';</script>\n<script>\n' + js.replace('</script>', '<\\/script>') + '\n</script>',
        ),
    ]
    for old, new in replacements:
        if old not in html:
            raise SystemExit('index.html 에서 찾지 못했습니다: ' + old[:60])
        html = html.replace(old, new)

    # 미리보기 표시(배포본과 헷갈리지 않게)
    html = html.replace(
        '<p id="todayLabel">오늘</p>',
        '<p id="todayLabel">오늘</p>',
    )
    html = html.replace(
        '</head>',
        '<meta name="pickle-preview" content="single-file preview" />\n</head>',
    )

    out.write_text(html, encoding='utf-8')
    size = out.stat().st_size / 1024
    print('wrote %s (%.1f KB, 자료 %d개)' % (out, size, len(lib['items'])))


if __name__ == '__main__':
    main()
