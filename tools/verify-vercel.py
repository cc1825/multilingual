#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
tools/verify-vercel.py — 배포본(또는 로컬 Vercel 판 서버)을 Chrome headless 로 열어 확인합니다.

  python3 tools/verify-vercel.py <BASE_URL> [출력폴더]

확인 항목
  · 페이지 200 · 콘솔 오류 0건 · 실패한 요청(>=400) 0건
  · 오늘의 코스 · 말하기 카드 4개 언어
  · 라이브러리: 노션 연동 표시 + 자료 개수
  · 내 책 읽기: 노션 책 목록 · 문장 🔊 오른쪽 정렬 · 배속 칩 0.5/0.7/1
  · 독서 기록: 최근 기록(노션) · 기록 폼
  · 사진 OCR: 앨범에서 고르기로 중국어 사진을 실제로 읽어 본문이 채워지는지
  · ?mode=static: 서버 함수를 한 번도 부르지 않는지 (GitHub Pages 판)

모바일(390×844) · 태블릿(1024×768) · 데스크톱(1440×900) 세 화면에서 돕니다.
스크린샷은 출력폴더에 남깁니다.
"""
import json
import os
import sys
import time
from playwright.sync_api import sync_playwright

BASE = (sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8080').rstrip('/')
OUT = sys.argv[2] if len(sys.argv) > 2 else '/workspace/browser/vercel-verify'
os.makedirs(OUT, exist_ok=True)

IMG = os.path.join(OUT, 'ocr-sample-zh.png')
results = []


def log(name, ok, detail=''):
    results.append((name, bool(ok), detail))
    print(('PASS ' if ok else 'FAIL ') + name + (' — ' + detail if detail else ''), flush=True)


def make_sample_image():
    """중국어 책 한 줄이 찍힌 사진을 만듭니다 (OCR 실사용 확인용)."""
    from PIL import Image, ImageDraw, ImageFont

    font_path = '/workspace/.cache/NotoSansSC.ttf'
    if not os.path.exists(font_path):
        font_path = '/usr/share/fonts/pickle-hwp/NotoSansCJKkr-Regular.otf'
    img = Image.new('RGB', (900, 300), 'white')
    d = ImageDraw.Draw(img)
    font = ImageFont.truetype(font_path, 46)
    d.text((50, 60), '小熊在森林里找到了月亮。', fill='black', font=font)
    d.text((50, 150), '月亮又大又亮。', fill='black', font=font)
    img.save(IMG)
    return IMG


def align_ok(page):
    """문장 줄의 🔊 버튼 오른쪽 끝 X 좌표가 모두 같은지."""
    boxes = page.eval_on_selector_all(
        '#zhSentences .line-say',
        "els => els.map(e => { const r = e.getBoundingClientRect(); return Math.round((r.left + r.width) * 10) / 10; })",
    )
    if not boxes:
        return False, '버튼 0개'
    spread = max(boxes) - min(boxes)
    return spread <= 1.0, '오른쪽 끝 X: %s (벌어짐 %.1fpx, 버튼 %d개)' % (
        sorted(set(boxes)), spread, len(boxes))


def run_viewport(p, name, width, height, check_ocr=False):
    browser = p.chromium.launch(args=['--no-sandbox', '--font-render-hinting=none'])
    ctx = browser.new_context(
        viewport={'width': width, 'height': height},
        device_scale_factor=2,
        locale='ko-KR',
        timezone_id='Asia/Shanghai',
        is_mobile=width < 600,
        has_touch=width < 600,
    )
    page = ctx.new_page()
    errors, bad = [], []
    page.on('console', lambda m: errors.append((m.type, m.text)) if m.type == 'error' else None)
    page.on('pageerror', lambda e: errors.append(('pageerror', str(e))))
    page.on('response', lambda r: bad.append((r.status, r.url)) if r.status >= 400 else None)

    res = page.goto(BASE + '/', wait_until='networkidle', timeout=90000)
    log('[%s] 페이지 200' % name, res and res.status == 200, 'status=%s' % (res.status if res else 'none'))
    log('[%s] 제목' % name, '다국어 놀이터' in page.title(), page.title())
    page.evaluate('localStorage.clear()')
    page.reload(wait_until='networkidle')
    page.wait_for_timeout(1500)
    page.screenshot(path=os.path.join(OUT, '%s-01-guide.png' % name), full_page=False)

    # ① 오늘의 코스 · 말하기 카드
    courses = page.locator('#guideCourses .course').count()
    log('[%s] 언어별 오늘의 코스' % name, courses > 0, '%d개' % courses)
    speak = page.locator('[data-speak-card]').count()
    log('[%s] 말하기 카드 4개 언어' % name, speak == 4, '%d개' % speak)

    # ② 라이브러리 (노션 자료)
    page.click('button[data-tab="library"]')
    page.wait_for_timeout(2500)
    count_text = page.inner_text('#resultCount')
    cards = page.locator('#libraryList .lib-card').count()
    log('[%s] 라이브러리 노션 연동' % name, '노션 연동' in count_text, count_text.replace('\n', ' '))
    log('[%s] 라이브러리 카드' % name, cards >= 200, '%d개' % cards)
    page.screenshot(path=os.path.join(OUT, '%s-02-library.png' % name), full_page=False)

    # ③ 내 책 읽기 (노션 책 DB)
    page.click('button[data-tab="zhread"]')
    page.wait_for_timeout(3000)
    books = page.locator('#zhBooks .zh-book').count()
    note = page.inner_text('#zhSyncNote') if page.locator('#zhSyncNote').count() else ''
    log('[%s] 내 책 목록(노션 5권)' % name, books == 5, '%d권 %s' % (books, note.replace('\n', ' ')[:60]))
    page.screenshot(path=os.path.join(OUT, '%s-03-books.png' % name), full_page=True)

    # 책 한 권 열기 → 문장·스피커 정렬·배속 칩
    page.locator('#zhBooks [data-open-book]').first.click()
    page.wait_for_timeout(2500)
    rows = page.locator('#zhSentences .zh-sentence').count()
    log('[%s] 책 문장 렌더' % name, rows > 0, '%d문장' % rows)
    chips = page.locator('#zhSpeed .speed-chip').count()
    labels = page.eval_on_selector_all('#zhSpeed .speed-chip', 'els => els.map(e => e.textContent.trim())')
    log('[%s] 책별 배속 칩 0.5·0.7·1' % name, chips == 3 and labels == ['0.5×', '0.7×', '1×'], str(labels))
    ok_al, detail = align_ok(page)
    log('[%s] 문장 🔊 오른쪽 끝 정렬' % name, ok_al, detail)
    # 배속 선택이 책 ID 별로 저장되는지
    page.locator('#zhSpeed .speed-chip[data-read-speed="0.7"]').click()
    page.wait_for_timeout(300)
    saved = page.evaluate("JSON.parse(localStorage.getItem('eunseo.books.speed.v1') || '{}')")
    log('[%s] 배속 저장(책 ID별)' % name, bool(saved) and 0.7 in [float(v) for v in saved.values()],
        json.dumps(saved, ensure_ascii=False)[:80])
    page.screenshot(path=os.path.join(OUT, '%s-04-reader.png' % name), full_page=False)

    # ④ 독서 기록 (노션 최근 기록)
    page.locator('#zhCloseBook').click()
    page.click('button[data-tab="log"]')
    page.wait_for_timeout(3000)
    recs = page.locator('#recentList li').count()
    log('[%s] 최근 기록(노션)' % name, recs >= 3, '%d건' % recs)
    log('[%s] 기록 폼' % name, page.locator('#logForm #fTitle').count() == 1)
    page.screenshot(path=os.path.join(OUT, '%s-05-log.png' % name), full_page=True)

    # ⑤ 사진 OCR — 편집기와 앨범 고르기
    page.click('button[data-tab="zhread"]')
    page.wait_for_timeout(600)
    page.locator('#zhNewBook').click()
    page.wait_for_timeout(600)
    editor = page.locator('#zhEditor').is_visible()
    album = page.locator('#zhAlbum').count()
    log('[%s] 사진 OCR 편집기·앨범' % name, editor and album == 1)
    page.screenshot(path=os.path.join(OUT, '%s-06-editor.png' % name), full_page=True)

    if check_ocr:
        page.set_input_files('#zhAlbum', make_sample_image())
        filled = ''
        deadline = time.time() + 150
        while time.time() < deadline:
            filled = page.input_value('#zhText')
            if len(filled.strip()) >= 6:
                break
            page.wait_for_timeout(2000)
        log('[%s] 사진 OCR이 글자를 읽어 본문에 채움' % name, len(filled.strip()) >= 6,
            filled.replace('\n', ' / ')[:80])
        page.screenshot(path=os.path.join(OUT, '%s-07-ocr.png' % name), full_page=True)

    log('[%s] 콘솔 오류 0건' % name, len(errors) == 0, str(errors[:3]))
    log('[%s] 실패한 요청 0건' % name, len(bad) == 0, str(bad[:3]))

    ctx.close()
    browser.close()


def run_static(p):
    """?mode=static — GitHub Pages 판: 서버 함수를 한 번도 부르지 않아야 한다."""
    browser = p.chromium.launch(args=['--no-sandbox'])
    ctx = browser.new_context(viewport={'width': 390, 'height': 844}, locale='ko-KR')
    page = ctx.new_page()
    calls, errors = [], []
    page.on('request', lambda r: calls.append(r.url) if ('/.netlify/functions/' in r.url or '/api/' in r.url) else None)
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(BASE + '/?mode=static', wait_until='networkidle', timeout=90000)
    page.wait_for_timeout(1500)
    html_class = page.evaluate("document.documentElement.className")
    page.click('button[data-tab="zhread"]')
    page.wait_for_timeout(1500)
    page.click('button[data-tab="log"]')
    page.wait_for_timeout(800)
    page.click('button[data-tab="library"]')
    page.wait_for_timeout(1500)
    cards = page.locator('#libraryList .lib-card').count()
    log('[정적판] static-mode 클래스', 'static-mode' in html_class, html_class)
    log('[정적판] 서버 함수 호출 0건', len(calls) == 0, str(calls[:3]))
    log('[정적판] 내장 자료로 카드 렌더', cards > 0, '%d개' % cards)
    page.screenshot(path=os.path.join(OUT, 'static-01-library.png'), full_page=False)
    ctx.close()
    browser.close()


with sync_playwright() as p:
    run_viewport(p, 'mobile', 390, 844, check_ocr=True)
    run_viewport(p, 'tablet', 1024, 768)
    run_viewport(p, 'desktop', 1440, 900)
    run_static(p)

failed = [r for r in results if not r[1]]
print('\n=== %d/%d 통과 ===' % (len(results) - len(failed), len(results)))
for name, ok, detail in failed:
    print('실패:', name, detail)
sys.exit(1 if failed else 0)
