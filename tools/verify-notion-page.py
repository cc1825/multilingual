#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""노션 페이지 마크다운 ↔ library.json 대조 검사

build-notion-library-page.py 로 만든 페이지가 자료를 빠짐없이 담고 있는지,
표 구조가 함수(netlify/functions/library.js)가 읽을 수 있는 모양인지 확인합니다.

사용:
  python3 tools/verify-notion-page.py work/notion-library-page.md
"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LIB = ROOT / 'public' / 'data' / 'library.json'

LANG = {'영어': 'en', '한글': 'ko', '중국어': 'zh', '프랑스어': 'fr'}
TYPE = {'책': 'book', '영상': 'video'}

LINK_RE = re.compile(r'^\[([^\]]*)\]\((https?://[^)]+)\)$')


def norm(text):
    return re.sub(r'[\s()\[\]{}:·・/\\*_`]', '', text).lower()


def split_row(line):
    cells, buf, depth = [], '', 0
    i = 0
    while i < len(line):
        ch = line[i]
        if ch == '\\' and i + 1 < len(line):
            buf += line[i + 1]
            i += 2
            continue
        if ch == '[':
            depth += 1
        elif ch == ']':
            depth = max(0, depth - 1)
        if ch == '|' and depth == 0:
            cells.append(buf.strip())
            buf = ''
        else:
            buf += ch
        i += 1
    cells.append(buf.strip())
    if cells and cells[0] == '':
        cells = cells[1:]
    if cells and cells[-1] == '':
        cells = cells[:-1]
    return cells


def parse_tables(md):
    """마크다운 표를 (머리글, [행]) 목록으로. 코드블록 안의 | 는 무시."""
    lines = md.split('\n')
    tables = []
    i = 0
    while i < len(lines):
        line = lines[i]
        if line.startswith('|') and i + 1 < len(lines) and re.match(r'^\|[\s:|-]+\|$', lines[i + 1].strip()):
            head = split_row(line)
            rows = []
            i += 2
            while i < len(lines) and lines[i].startswith('|'):
                rows.append(split_row(lines[i])[:len(head)])
                i += 1
            tables.append((head, rows))
            continue
        i += 1
    return tables


def key_map(head):
    return {norm(h): idx for idx, h in enumerate(head)}


def find(km, *names):
    for name in names:
        key = norm(name)
        if key in km:
            return km[key]
    return None


def cell(row, idx):
    if idx is None or idx >= len(row):
        return ''
    return row[idx]


def link_of(value):
    m = LINK_RE.match(value.strip())
    if m:
        return m.group(1), m.group(2)
    if value.strip().startswith('http'):
        return value.strip(), value.strip()
    return '', ''


def main():
    path = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT.parent / 'work' / 'notion-library-page.md'
    md = path.read_text(encoding='utf-8')
    lib = json.loads(LIB.read_text(encoding='utf-8'))
    want = {(i['title'], i['lang']): i for i in lib['items']}

    got = {}
    site_rows = []
    picks = 0
    sent_rows = []
    word_rows = []
    kinds = {'items': 0, 'sites': 0, 'picks': 0, 'sentences': 0, 'words': 0, 'other': 0}
    for head, rows in parse_tables(md):
        km = key_map(head)
        has = lambda name: norm(name) in km
        if all(k in km for k in ('제목', '유형', '언어')):
            kinds['items'] += 1
            for row in rows:
                title = cell(row, km['제목']).strip()
                lang = LANG.get(cell(row, km['언어']).strip())
                typee = TYPE.get(cell(row, km['유형']).strip())
                if not (title and lang and typee):
                    continue
                media = cell(row, find(km, '재생 링크', '낭독 링크'))
                read = cell(row, find(km, '읽기 링크'))
                library = cell(row, find(km, '도서관 링크'))
                bili = cell(row, find(km, '빌리빌리'))
                media_label, media_url = link_of(media)
                read_label, read_url = link_of(read)
                library_label, library_url = link_of(library)
                bili_label, bili_url = link_of(bili)
                got[(title, lang)] = {
                    'type': typee,
                    'stage': cell(row, find(km, '단계')),
                    'level': cell(row, find(km, '난이도')),
                    'subtitle': cell(row, find(km, '저자·출판', '채널')),
                    'note': cell(row, find(km, '메모')),
                    'tip': cell(row, find(km, '팁')),
                    'mediaUrl': media_url,
                    'mediaLabel': media_label,
                    'readUrl': read_url,
                    'readLabel': read_label,
                    'libraryUrl': library_url,
                    'libraryLabel': library_label,
                    'biliUrl': bili_url,
                    'biliLabel': bili_label,
                    'searchQ': cell(row, find(km, '검색어')),
                }
        elif has('상황') and has('병음'):
            kinds['sentences'] += 1
            for row in rows:
                sent_rows.append({
                    'situation': cell(row, find(km, '상황')),
                    'zh': cell(row, find(km, '중국어(간체)', '중국어')),
                    'pinyin': cell(row, find(km, '병음')),
                    'ko': cell(row, find(km, '한국어 뜻', '한국어')),
                })
        elif has('주제') and has('프랑스어'):
            kinds['words'] += 1
            for row in rows:
                word_rows.append({
                    'topic': cell(row, find(km, '주제')),
                    'fr': cell(row, find(km, '프랑스어')),
                    'reading': cell(row, find(km, '쉬운 한글 발음', '한글 발음')),
                    'ko': cell(row, find(km, '한국어 뜻', '한국어')),
                })
        elif '사이트' in km and '작품' in km:
            kinds['picks'] += 1
            picks += len(rows)
        elif '사이트' in km and '언어' in km:
            kinds['sites'] += 1
            site_rows.extend(rows)
        else:
            kinds['other'] += 1

    problems = []
    missing = [k for k in want if k not in got]
    extra = [k for k in got if k not in want]
    if missing:
        problems.append('페이지에 없는 자료 %d개: %s' % (len(missing), missing[:5]))
    if extra:
        problems.append('자료 파일에 없는 행 %d개: %s' % (len(extra), extra[:5]))

    for key, item in want.items():
        row = got.get(key)
        if not row:
            continue
        if row['type'] != item['type']:
            problems.append('%s 유형 %s≠%s' % (key[0], row['type'], item['type']))
        for field in ('stage', 'level', 'note', 'tip'):
            if (item.get(field) or '').strip() != row[field].strip():
                problems.append('%s %s: %r ≠ %r' % (key[0], field, item.get(field), row[field]))
        want_sub = (item.get('channel') or item.get('subtitle')) if item['type'] == 'video' else item.get('subtitle')
        if (want_sub or '').strip() != row['subtitle'].strip():
            problems.append('%s subtitle: %r ≠ %r' % (key[0], want_sub, row['subtitle']))
        if item['type'] == 'book':
            if (item.get('readAloudUrl') or '') != row['mediaUrl']:
                problems.append('%s 낭독 링크 %r ≠ %r' % (key[0], item.get('readAloudUrl'), row['mediaUrl']))
            if (item.get('url') or '') != row['readUrl']:
                problems.append('%s 읽기 링크 %r ≠ %r' % (key[0], item.get('url'), row['readUrl']))
            if (item.get('readUrl') or '') != row['libraryUrl']:
                problems.append('%s 도서관 링크 %r ≠ %r' % (key[0], item.get('readUrl'), row['libraryUrl']))
        else:
            if (item.get('url') or '') != row['mediaUrl']:
                problems.append('%s 재생 링크 %r ≠ %r' % (key[0], item.get('url'), row['mediaUrl']))
        if (item.get('bilibiliDirect') or '') != row['biliUrl']:
            problems.append('%s 빌리빌리 %r ≠ %r' % (key[0], item.get('bilibiliDirect'), row['biliUrl']))
        if (item.get('searchQ') or '').strip() != row['searchQ'].strip():
            problems.append('%s 검색어 %r ≠ %r' % (key[0], item.get('searchQ'), row['searchQ']))

    print('표 종류:', kinds)
    print('자료 %d/%d · 사이트 행 %d · 작품 행 %d · 문장 %d · 단어 %d' %
          (len(got), len(want), len(site_rows), picks, len(sent_rows), len(word_rows)))

    sentences = lib.get('chineseSentences') or []
    words = lib.get('frenchWords') or []
    if len(sent_rows) != len(sentences):
        problems.append('중국어 문장 %d행 ≠ 파일 %d개' % (len(sent_rows), len(sentences)))
    for i, (row, src) in enumerate(zip(sent_rows, sentences)):
        for field in ('situation', 'zh', 'pinyin', 'ko'):
            if row[field].strip() != (src[field] or '').strip():
                problems.append('문장 %d %s: %r ≠ %r' % (i + 1, field, row[field], src[field]))
    if len(word_rows) != len(words):
        problems.append('프랑스어 단어 %d행 ≠ 파일 %d개' % (len(word_rows), len(words)))
    for i, (row, src) in enumerate(zip(word_rows, words)):
        for field in ('topic', 'fr', 'reading', 'ko'):
            if row[field].strip() != (src[field] or '').strip():
                problems.append('단어 %d %s: %r ≠ %r' % (i + 1, field, row[field], src[field]))
    if len(got) != len(want) or problems:
        print('✗ 문제 %d건' % len(problems))
        for p in problems[:25]:
            print('  -', p)
        sys.exit(1)
    print('✓ 페이지 = library.json (제목·언어·유형·단계·난이도·저자·메모·팁·링크·도서관링크·빌리빌리·검색어 전부 일치)')


if __name__ == '__main__':
    main()
