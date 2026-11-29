#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""library.json → 노션 '자료 목록' 페이지 마크다운 생성

앱이 실시간으로 읽는 노션 페이지(기본 422b91ef-12f0-816f-a00f-febc924bff30)를
자료 파일에서 다시 만들 때 씁니다.

사용:
  python3 tools/build-notion-library-page.py                 # work/notion-library-page.md
  python3 tools/build-notion-library-page.py out.md          # 경로 지정

표의 머리글(제목·유형·언어 …)은 netlify/functions/library.js 의 열 이름 후보와
맞춰 두었습니다. 머리글을 바꾸면 함수의 ITEM_COLUMNS 도 같이 고쳐 주세요.
"""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LIB = ROOT / 'public' / 'data' / 'library.json'

LANG_LABEL = {'en': '영어', 'ko': '한글', 'zh': '중국어', 'fr': '프랑스어'}
TYPE_LABEL = {'book': '책', 'video': '영상'}


def cell(value):
    text = '' if value is None else str(value)
    return text.replace('\\', '\\\\').replace('|', '\\|').replace('\n', ' ').strip()


def link(label, url):
    if not url:
        return ''
    text = cell(label) or cell(url)
    return '[%s](%s)' % (text, url)


def minutes(seconds):
    try:
        sec = int(seconds or 0)
    except (TypeError, ValueError):
        return ''
    if not sec:
        return ''
    m = int(round(sec / 60.0))
    if m < 60:
        return '%d분' % m
    rest = m % 60
    return '%d시간%s' % (m // 60, (' %d분' % rest) if rest else '')


def media_label(item):
    """카드의 작은 설명줄 — 영상은 길이, 책은 낭독자와 길이."""
    if item['type'] == 'video':
        return minutes(item.get('seconds'))
    bits = []
    if item.get('readAloudChannel'):
        bits.append('낭독: ' + item['readAloudChannel'])
    mins = minutes(item.get('readAloudSeconds'))
    if mins:
        bits.append(mins)
    return ' · '.join(bits)


def read_label(item):
    if item.get('sourceLabel'):
        return item['sourceLabel']
    if item.get('free'):
        return '무료로 읽기'
    if item.get('platform'):
        return '무료 · ' + item['platform']
    return '사이트 열기'


def row_book(item):
    return [
        cell(item['title']),
        '책',
        LANG_LABEL[item['lang']],
        cell(item.get('stage')),
        cell(item.get('level')),
        cell(item.get('subtitle')),
        cell(item.get('note')),
        cell(item.get('tip')),
        link(media_label(item) or '🎧 낭독', item.get('readAloudUrl')),
        link(read_label(item), item.get('url')),
        link('도서관에서 찾기', item.get('readUrl')),
        link(item.get('bilibiliDirectNote') or '빌리빌리', item.get('bilibiliDirect')),
        cell(item.get('searchQ')),
    ]


def row_video(item):
    return [
        cell(item['title']),
        '영상',
        LANG_LABEL[item['lang']],
        cell(item.get('stage')),
        cell(item.get('level')),
        cell(item.get('channel') or item.get('subtitle')),
        cell(item.get('note')),
        cell(item.get('tip')),
        link(media_label(item) or '▶ 재생', item.get('url')),
        link(item.get('bilibiliDirectNote') or '빌리빌리', item.get('bilibiliDirect')),
        cell(item.get('searchQ')),
    ]


BOOK_HEAD = ['제목', '유형', '언어', '단계', '난이도', '저자·출판', '메모', '팁', '낭독 링크', '읽기 링크', '도서관 링크', '빌리빌리', '검색어']
VIDEO_HEAD = ['제목', '유형', '언어', '단계', '난이도', '채널', '메모', '팁', '재생 링크', '빌리빌리', '검색어']
SENTENCE_HEAD = ['번호', '상황', '중국어(간체)', '병음', '한국어 뜻']
WORD_HEAD = ['번호', '주제', '프랑스어', '쉬운 한글 발음', '한국어 뜻']


def table(head, rows):
    out = ['| ' + ' | '.join(head) + ' |']
    out.append('| ' + ' | '.join(['---'] * len(head)) + ' |')
    for r in rows:
        assert len(r) == len(head), (len(r), len(head), r[0])
        out.append('| ' + ' | '.join(r) + ' |')
    return '\n'.join(out)


def items_of(lib, lang, kind):
    rows = [i for i in lib['items'] if i['lang'] == lang and i['type'] == kind]
    return sorted(rows, key=lambda i: (int(i.get('tier') or 9), i['title'].lower()))


def language_section(lib, lang, guide, number):
    books = items_of(lib, lang, 'book')
    videos = items_of(lib, lang, 'video')
    counts = []
    if books:
        counts.append('책 %d권' % len(books))
    if videos:
        counts.append('영상 %d편' % len(videos))
    parts = ['# %d. %s — %s' % (number, LANG_LABEL[lang], ' · '.join(counts)), '', '> ' + guide, '']
    n = 1
    if books:
        parts += ['## %d-%d. 책 (%d권)' % (number, n, len(books)), '', table(BOOK_HEAD, [row_book(i) for i in books]), '']
        n += 1
    if videos:
        parts += ['## %d-%d. 영상 (%d편)' % (number, n, len(videos)), '', table(VIDEO_HEAD, [row_video(i) for i in videos]), '']
    return '\n'.join(parts)


GUIDE = {
    'en': 'Step 1(ORT 1~4 · Pre-A1)부터 Step 4(AR 4.5+ · Lexile 650L+ · B1)까지 네 단계로 나눴어요. 은서 기본값은 Step 3(ORT 10~12 · AR 2.5~4.5 · A2) — 흘려듣기 → 집중듣기 → 소리 내어 읽기 순서로 하루 25분.',
    'ko': 'Step 1(유아~7세 그림책)부터 Step 4(초4~6 장편·지식)까지 학년군으로 나눴어요. 은서 기본값은 Step 3(초2~3 동화·문고). 어려운 책 1권보다 쉬운 책 5~10권이 효과적이에요.',
    'zh': 'Step 1(YCT 이전·입문)부터 Step 4(HSK 4+)까지 나눴어요. 아래 Storybooks Canada 그림책은 페이지마다 중국어 낭독 오디오가 있고, 「학교에서 쓰는 중국어 문장 100선」을 앱에서 매일 3개씩 따라 읽어요. 은서 기본값은 Step 1.',
    'fr': 'Step 1(Pré-A1 입문·파닉스)부터 Step 4(A2+~B1 중급)까지 나눴어요. 학년이 아니라 읽기 단계로 보고, 하루 10분씩 알파벳·소리부터. 은서 기본값은 Step 1.',
}

TOP_QUOTE = ('🎯 2027년 2월 NACIS(민항) G3 입학 예정 — 은서 기본 레벨은 영어 Step 3(ORT 10~12 · AR 2.5~4.5 · A2), '
             '한글 Step 3(초2~3 동화·문고), 중국어 Step 1(YCT 이전·입문), 프랑스어 Step 1(Pré-A1 입문·파닉스). '
             '앱 오늘의 가이드에서 아이 이름과 언어별 Step을 바꾸면 그 레벨 자료를 먼저 추천해요.')

YCT_TABLE = """| 단계 | 시험 | 어휘 수 | 할 수 있는 것 | 대략 기간 (주 2회 기준) |
| --- | --- | --- | --- | --- |
| 왕초보 0 | YCT 이전 | 0–50 | 인사·숫자·가족 | 1–2개월 |
| YCT 1 | YCT 1급 | 80 | 자기소개, 색·동물·물건 | 6–12개월 |
| YCT 2 = HSK 1 | YCT 2급 · HSK 1급 | 150 | 일상 질문과 대답, 학교 물건 | 1–2년 |
| YCT 3 = HSK 2 | YCT 3급 · HSK 2급 | 300 | 간단한 대화, 짧은 글 읽기 | 2–3년 |
| YCT 4 = HSK 3 | YCT 4급 · HSK 3급 | 600 | 생활·공부 과제 대부분 | 3년+ |"""

CEFR_TABLE = """| 단계 | CEFR | 프랑스 학년 | 할 수 있는 것 | 대략 기간 |
| --- | --- | --- | --- | --- |
| 알파벳·소리 | Pre-A1 이전 | GS (5–6세) | 알파벳 이름과 소리, 인사 | 1–2개월 |
| 파닉스 입문 | Pre-A1 | GS 후반–CP 초 | 철자–소리 규칙, 두세 음절 단어 읽기 | 3–6개월 |
| 입문 읽기 | Pre-A1 | CP | 20–50단어 짧은 문장, 그림책 | 6–12개월 |
| 기초 회화 | A1 | CP–CE1 | 자기소개, 좋아하는 것, 짧은 대화 | 1–2년 |"""


def main():
    out_path = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT.parent / 'work' / 'notion-library-page.md'
    lib = json.loads(LIB.read_text(encoding='utf-8'))
    items = lib['items']
    counts = {k: len([i for i in items if i['lang'] == k]) for k in LANG_LABEL}
    types = {k: len([i for i in items if i['type'] == k]) for k in TYPE_LABEL}

    sites = lib['platforms']
    picks = []
    for site in sites:
        for pick in site.get('picks') or []:
            picks.append([cell(site['name']), cell(pick.get('name')), link('▶ 열기', pick.get('url')), cell(pick.get('note'))])

    blocks = []
    blocks.append(
        '<callout icon="🤖" color="blue_bg">\n'
        '이 페이지의 표가 앱(<b>은서의 다국어 놀이터</b>) 자료의 원본입니다. 행을 고치거나 더하고 지우면 '
        '앱이 <b>최대 5분 안에</b> 새 내용을 읽어 갑니다(<code>/.netlify/functions/library</code> → 이 페이지). '
        '앱이 자료로 읽는 표는 <b>① 제목·유형·언어</b>(책·영상), <b>② 사이트·언어</b>, <b>③ 사이트·작품</b>, '
        '<b>④ 상황·중국어·병음·한국어 뜻</b>(학교 문장), <b>⑤ 주제·프랑스어·한국어 뜻</b>(기초 단어) 다섯 가지이고, '
        '아래 단계 기준표처럼 다른 표는 무시합니다. \'단계\' 열은 <b>Step 1~4</b>로 적어 주세요 — 앱이 이 값으로 '
        '아이 맞춤 레벨(오늘의 가이드·라이브러리 필터)을 맞춥니다.\n'
        '</callout>'
    )
    blocks.append(
        '<callout icon="🧩" color="gray_bg">\n'
        '열 이름만 같으면 열 순서가 바뀌어도 됩니다. 링크는 셀에 걸린 주소를 그대로 쓰고, 셀에 적힌 글자는 '
        '카드의 작은 설명줄(예: <code>PBS KIDS · 27분</code>)로 보입니다. \'읽기 링크\'가 무료 사이트'
        '(Storyline Online·Storynory·FreeKidsBooks·Storybooks Canada·Pagine)면 앱이 <b>무료</b> 배지를 붙입니다. '
        '\'도서관 링크\'는 Open Library에서 실제 대출·열람이 확인된 책에만 적혀 있고, 비어 있으면 앱이 '
        '<b>도서관에서 찾기</b> 버튼을 그리지 않습니다.\n'
        '</callout>'
    )
    blocks.append(
        '<callout icon="⚖️" color="yellow_bg">\n'
        '단계는 국제·공인 기준으로만 표시합니다 — 영어 ORT·AR·Lexile·CEFR, 중국어 YCT·HSK, 프랑스어 CEFR, '
        '한글 학년군. 사려는 책은 ISBN으로 AR BookFinder에서 한 번 더 확인하세요'
        '(같은 책도 판본에 따라 ±0.3, ±50L 차이가 납니다).\n'
        '</callout>'
    )
    blocks.append('<table-of-contents />')
    blocks.append('> ' + TOP_QUOTE)
    for index, lang in enumerate(['en', 'ko', 'zh', 'fr']):
        blocks.append(language_section(lib, lang, GUIDE[lang], index + 1))

    # --- 학교 중국어 문장 100선
    sentences = lib.get('chineseSentences') or []
    blocks.append('# 5. 🏫 학교에서 쓰는 중국어 문장 %d선\n' % len(sentences))
    blocks.append(
        '<callout icon="🇨🇳" color="red_bg">\n'
        'NACIS 교실에서 바로 쓰는 표현 %d개예요. 앱 <b>오늘의 가이드</b>의 「오늘의 학교 중국어 3문장」 카드가 '
        '매일 3개씩 순서대로 보여 주고, <b>🔊 따라 읽기</b> 버튼을 누르면 병음과 함께 소리로 읽어 줍니다. '
        '상황(인사·교실·화장실·도움 요청·친구·급식·수업·기분·시간·하교)별로 묶여 있어요.\n'
        '</callout>' % len(sentences)
    )
    blocks.append(
        table(
            SENTENCE_HEAD,
            [[str(s['no']), cell(s['situation']), cell(s['zh']), cell(s['pinyin']), cell(s['ko'])] for s in sentences],
        )
    )

    # --- 프랑스어 기초 발음·단어
    words = lib.get('frenchWords') or []
    blocks.append('\n# 6. 🇫🇷 프랑스어 기초 발음·단어 %d개\n' % len(words))
    blocks.append(
        '<callout icon="🇫🇷" color="purple_bg">\n'
        '알파벳 이름과 소리(발음기초)부터 색깔·숫자·인사·동물·과일·음식까지 %d개예요. '
        '앱 <b>오늘의 가이드</b>의 「오늘의 프랑스어 4단어」 카드가 날마다 4개씩 보여 주고, '
        '<b>🔊 버튼</b>을 누리면 프랑스어 발음으로 읽어 줍니다.\n'
        '</callout>' % len(words)
    )
    blocks.append(
        table(
            WORD_HEAD,
            [[str(w['no']), cell(w['topic']), cell(w['fr']), cell(w['reading']), cell(w['ko'])] for w in words],
        )
    )

    blocks.append('\n# 7. 무료로 읽고 듣는 곳 — %d곳\n' % len(sites))
    blocks.append('가입 없이 바로 열리는 곳만 모았습니다. 작품 이름을 누르면 그 작품으로 바로 갑니다.\n')
    blocks.append(
        table(
            ['사이트', '언어', '무엇을 주나', '대상', '팁', '링크'],
            [[cell(s['name']), LANG_LABEL[s['lang']], cell(s.get('what')), cell(s.get('ages')), cell(s.get('tip')), link(s['name'], s.get('url'))] for s in sites],
        )
    )
    if picks:
        blocks.append('\n### 작품 바로가기 (%d개)\n' % len(picks))
        blocks.append(table(['사이트', '작품', '링크', '메모'], picks))

    blocks.append('\n# 8. 단계 기준표 — Step 1~4\n')
    blocks.append('자료의 \'단계\' 값이 어느 수준인지 확인할 때 보는 표입니다(앱은 이 표를 읽지 않습니다). '
                  '네 언어 모두 국제·공인 기준만 씁니다.\n')
    for lang_code, title in (('en', '8-1. 영어 — ORT · AR · Lexile · CEFR'), ('ko', '8-2. 한글 — 학년군'),
                             ('zh', '8-3. 중국어 — YCT · HSK'), ('fr', '8-4. 프랑스어 — CEFR')):
        blocks.append('## %s\n' % title)
        steps = lib['levels'][lang_code]['steps']
        blocks.append(
            table(
                ['단계', '공인 기준', '읽기 특징', '책', '영상'],
                [[s2['short'], cell(s2['standard']), cell(s2.get('detail')), str(s2.get('books', 0)), str(s2.get('videos', 0))] for s2 in steps],
            )
        )
        survey = lib['levels'][lang_code].get('survey') or {}
        if survey.get('options'):
            blocks.append('\n> **진단 질문** — %s\n' % cell(survey.get('question')))
            blocks.append(
                table(['선택', '→ 단계', '설명'],
                      [[str(idx + 1), opt.get('tier') and ('Step %d' % opt['tier']) or '', cell(opt.get('text'))]
                       for idx, opt in enumerate(survey['options'])])
            )
    blocks.append('\n> AR·Lexile은 대표 판본 기준 대략치예요. 아이마다 편차가 크니 "딱 맞는 단계"보다 한 단계 쉬운 책을 많이 읽는 쪽이 낫습니다.\n')
    blocks.append('## 8-5. 중국어 시험 안내\n')
    blocks.append(YCT_TABLE)
    blocks.append('\n> HSK는 2026년 7월부터 9단계로 개편되어 어휘 기준이 다를 수 있어요. 응시 전 chinesetest.cn에서 그해 기준을 확인하세요. 초등은 YCT로 시작해 HSK 3급으로 연결하는 길이 가장 무리 없습니다.\n')
    blocks.append('## 8-6. 프랑스어 읽기 단계 안내\n')
    blocks.append(CEFR_TABLE)

    blocks.append('\n# 9. 아이 맞춤 설정 (앱 화면)\n')
    blocks.append(
        '<callout icon="🎛" color="orange_bg">\n'
        '앱 오른쪽 위 <b>🔥 연속 배지 옆의 칩</b>(예: <code>👧 은서 · 맞춤</code>)을 누르면 아이 이름과 언어별 난이도를 바꿉니다. '
        '<b>설문으로 고르기</b>(언어마다 4지선다) 또는 <b>단계 직접 고르기</b>(Step 1~4 + 공인 기준) 두 가지이고, '
        '저장한 값은 그 기기의 <code>localStorage</code>에 남아 <b>제목·인사·오늘의 가이드 추천·라이브러리 레벨 필터</b>에 반영됩니다.\n'
        '</callout>'
    )
    for lang_code in ('en', 'ko', 'zh', 'fr'):
        lv = lib['levels'][lang_code]
        blocks.append('## %s — %s\n' % (LANG_LABEL[lang_code], cell(lv['survey'].get('question'))))
        blocks.append(
            table(
                ['선택', '설정되는 단계', '기준'],
                [[str(idx + 1), 'Step %d' % opt['tier'], cell(lv['steps'][opt['tier'] - 1]['standard'])]
                 for idx, opt in enumerate(lv['survey']['options'])],
            )
        )

    blocks.append('\n# 10. 독서 기록\n')
    blocks.append(
        '<callout icon="✍️" color="green_bg">\n'
        '읽은 책·영상 기록은 앱의 <b>독서 기록</b> 탭에서 저장하면 노션 DB '
        '[\'은서 독서 기록\'](https://www.notion.so/422b91ef12f0808694fbefddc4a764ce)에 행으로 쌓입니다. '
        '이 페이지가 아니라 그 DB에서 확인·수정하세요.\n'
        '</callout>'
    )

    blocks.append('\n# 참고 링크\n')
    blocks.append(
        '\n'.join(
            ['- [%s](%s) — %s' % (r['name'], r['url'], r.get('what') or '') for r in lib.get('references') or []]
        )
    )

    blocks.append('\n---\n')
    blocks.append(
        '마지막 갱신: %s · 자료 %d개(책 %d · 영상 %d, 영어 %d · 한글 %d · 중국어 %d · 프랑스어 %d) · 4개 언어 × Step 1~4 · '
        '학교 중국어 문장 %d개 · 프랑스어 기초 단어 %d개 · 큐컴버가 관리합니다.'
        % (
            lib['meta'].get('updated', ''),
            len(items),
            types['book'],
            types['video'],
            counts['en'],
            counts['ko'],
            counts['zh'],
            counts['fr'],
            len(sentences),
            len(words),
        )
    )

    # 이 페이지에 딸린 하위 페이지·DB — 지우지 않고 그대로 두기 위해 태그로 남깁니다
    blocks.append('\n# 하위 자료\n')
    blocks.append(
        '<callout icon="🗂" color="gray_bg">\n'
        '이 페이지에 딸린 기록 DB와 중국어 책 DB입니다. 앱의 <b>독서 기록</b> 탭과 <b>중국어 읽기</b> 탭이 직접 읽고 씁니다.\n'
        '</callout>'
    )
    blocks.append(
        '<database url="https://app.notion.com/p/422b91ef12f0808694fbefddc4a764ce" '
        'data-source-url="collection://422b91ef-12f0-803b-9c1a-000b508abc00" inline="false">\n'
        '은서 책 기록 db\n'
        '</database>'
    )
    blocks.append('<page url="https://app.notion.com/p/426b91ef12f080f58b3cf2fe3aa31ce8">\n중국어 책 DB\n</page>')

    text = '\n'.join(blocks).replace('\n\n\n', '\n\n')
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(text, encoding='utf-8')
    print('wrote %s (%.1f KB, 자료 %d개 · 사이트 %d곳 · 작품 %d개)' % (out_path, len(text.encode()) / 1024, len(items), len(sites), len(picks)))


if __name__ == '__main__':
    main()
