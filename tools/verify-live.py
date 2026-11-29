#!/usr/bin/env python3
"""배포본(또는 드래프트)을 Chrome headless 로 열어 새 기능을 확인합니다."""
import json
import sys
import time

from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'https://6b0b1c13352d5722207efb54--candy-playground.netlify.app'
OUT = '/workspace/downloads'
errors = []
results = []


def log(name, ok, detail=''):
    results.append((name, ok, detail))
    print(('PASS ' if ok else 'FAIL ') + name + (' — ' + detail if detail else ''))


with sync_playwright() as p:
    browser = p.chromium.launch(args=['--no-sandbox', '--font-render-hinting=none'])
    ctx = browser.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2,
                              locale='ko-KR', timezone_id='Asia/Shanghai')
    page = ctx.new_page()
    page.on('console', lambda m: errors.append((m.type, m.text)) if m.type in ('error', 'warning') else None)
    page.on('pageerror', lambda e: errors.append(('pageerror', str(e))))

    page.goto(BASE + '/', wait_until='networkidle', timeout=60000)
    page.wait_for_timeout(1200)

    # 저장된 맞춤 설정이 없도록 비운 뒤 새로 고침
    page.evaluate("localStorage.clear()")
    page.reload(wait_until='networkidle')
    page.wait_for_timeout(1500)

    # ---------- ① 말하기 카드 4개 언어 + 칩 ----------
    cards = page.locator('[data-speak-card]')
    langs = [cards.nth(i).get_attribute('data-speak-card') for i in range(cards.count())]
    log('말하기 카드 4개 언어', sorted(langs) == ['en', 'fr', 'ko', 'zh'], str(langs))
    log('제목 "매일 5분 — 말하기 카드"', '매일 5분 — 말하기 카드' in page.inner_text('.speak-head'), page.inner_text('.speak-head h2'))
    chips = page.locator('#speakChips .speak-chip')
    log('언어 칩 4개 (한·영·중·프)', chips.count() == 4 and all(chips.nth(i).inner_text().strip()[-1] in '한영중프' for i in range(4)),
        ' / '.join(chips.nth(i).inner_text() for i in range(4)))

    # 칩 토글 → 카드 사라짐 → localStorage 저장
    zh_chip = page.locator('#speakChips [data-speak-toggle="zh"]')
    zh_chip.click()
    page.wait_for_timeout(400)
    log('중 칩을 끄면 중국어 카드가 사라진다', page.locator('[data-speak-card="zh"]').count() == 0)
    saved = page.evaluate("JSON.parse(localStorage.getItem('eunseo.speaking.v1'))")
    log('칩 상태가 localStorage 에 저장된다', saved and saved['on']['zh'] is False, json.dumps(saved, ensure_ascii=False) if saved else '')
    page.reload(wait_until='networkidle')
    page.wait_for_timeout(1200)
    log('새로 고쳐도 꺼진 채로 남는다', page.locator('[data-speak-card="zh"]').count() == 0)
    page.locator('#speakChips [data-speak-toggle="zh"]').click()
    page.wait_for_timeout(400)
    log('다시 켜면 중국어 카드가 돌아온다', page.locator('[data-speak-card="zh"]').count() == 1)

    # 중국어 🔊 한 줄 확인 (버튼이 문장 오른쪽, 같은 높이)
    item = page.locator('[data-speak-card="zh"] .speak-item').first
    btn = item.locator('.say-btn').first
    txt = item.locator('.si-text').first
    b = btn.bounding_box()
    t = txt.bounding_box()
    same_row = b and t and b['x'] > t['x'] and abs(b['y'] - t['y']) < 40
    log('중국어 🔊 가 글자 오른쪽 한 줄', bool(same_row),
        'btn=%s text=%s' % (None if not b else (round(b['x']), round(b['y'])), None if not t else (round(t['x']), round(t['y']))))
    log('중국어 버튼에 한글 이름이 없다', btn.inner_text().strip() == '🔊', btn.inner_text().strip())
    log('중국어 카드에 병음이 보인다', item.locator('.si-reading').count() == 1 and len(item.locator('.si-reading').inner_text()) > 2,
        item.locator('.si-reading').first.inner_text() if item.locator('.si-reading').count() else '')

    # ---------- ② 스텝별 오늘의 코스 할 일 ----------
    courses = page.locator('#guideCourses .course')
    log('언어별 오늘의 코스 4개', courses.count() == 4, str(courses.count()))
    first_task = page.locator('#guideCourses .step .step-text').first
    page.locator('#guideCourses .step').first.click()
    page.wait_for_timeout(300)
    checked = page.locator('#guideCourses .step input[type=checkbox]').first.is_checked()
    log('코스 할 일을 체크할 수 있다', checked)
    task_text = first_task.inner_text()[:20]
    page.reload(wait_until='networkidle')
    page.wait_for_timeout(1400)
    saved_checks = page.evaluate("JSON.parse(localStorage.getItem('eunseo.checks.v1') || '{}')")
    day = list(saved_checks.values())[0] if saved_checks else {}
    log('체크한 할 일이 새로 고쳐도 남는다', any(k.startswith('ct:') for k in day.keys()), str(list(day.keys())[:3]))
    log('오늘 미션 숫자가 12개 할 일과 맞는다', '/12' in page.inner_text('#guideHero'), page.inner_text('#guideHero').replace('\n', ' ')[:80])
    page.screenshot(path=OUT + '/v7-guide-390.png', full_page=True)

    # 태블릿(가로) 레이아웃
    page.set_viewport_size({'width': 1024, 'height': 768})
    page.wait_for_timeout(600)
    page.screenshot(path=OUT + '/v7-guide-1024.png')
    page.set_viewport_size({'width': 390, 'height': 844})
    page.wait_for_timeout(400)

    # ---------- ③ 내 책 읽기 ----------
    tab_names = page.locator('.tabbar .tab').all_inner_texts()
    log('탭 이름이 "내 책 읽기"', any('내 책 읽기' in n for n in tab_names), ' / '.join(n.replace('\n', ' ') for n in tab_names))
    page.locator('.tabbar [data-tab="zhread"]').click()
    page.wait_for_timeout(2500)
    log('탭 제목 "내 책 읽기"', '내 책 읽기' in page.inner_text('.zh-intro'))
    page.screenshot(path=OUT + '/v7-books-list-390.png', full_page=True)

    # 책 목록 언어 배지
    badges = page.locator('#zhBooks .zh-lang-badge').all_inner_texts()
    log('책 카드에 언어 배지', len(badges) >= 5 and any('한글' in b for b in badges) and any('영어' in b for b in badges)
        and any('중국어' in b for b in badges) and any('프랑스어' in b for b in badges), ' / '.join(b.strip() for b in badges))

    def open_book(title):
        page.locator('#zhBooks .zh-book', has_text=title).first.locator('[data-open-book]').click()
        page.wait_for_timeout(6500)
        return page.locator('#zhReader')

    # 영어 책
    reader = open_book('The Lost Kitten')
    en_sent = page.locator('#zhSentences .tr-sentence').count()
    en_ko = page.locator('#zhSentences .zh-ko').first.inner_text()
    en_words = page.locator('#zhSentences .zh-word').count()
    btn_lang = page.locator('#zhSentences .say-btn').first.get_attribute('data-speak')
    log('영어 책: 문장별 화면 + en-US 🔊', en_sent > 5 and btn_lang == 'en-US', 'sentences=%d words=%d btn=%s' % (en_sent, en_words, btn_lang))
    log('영어 책: 문장 뜻이 보인다', len(en_ko) > 1 and '번역하고' not in en_ko, en_ko[:40])
    log('영어 책: 주요 단어 칩', en_words > 3, str(en_words))
    log('영어 책 언어 배지', '영어' in page.inner_text('#zhReaderLang'), page.inner_text('#zhReaderLang'))
    page.screenshot(path=OUT + '/v7-book-en-390.png')

    # 프랑스어 책
    page.locator('#zhCloseBook').click()
    page.wait_for_timeout(500)
    reader = open_book('Le chat de Mina')
    fr_sent = page.locator('#zhSentences .tr-sentence').count()
    fr_btn = page.locator('#zhSentences .say-btn').first.get_attribute('data-speak')
    fr_ko = page.locator('#zhSentences .zh-ko').first.inner_text()
    log('프랑스어 책: 문장별 화면 + fr-FR 🔊', fr_sent > 10 and fr_btn == 'fr-FR', 'sentences=%d btn=%s' % (fr_sent, fr_btn))
    log('프랑스어 책: 문장 뜻', len(fr_ko) > 1 and '번역하고' not in fr_ko, fr_ko[:40])
    page.screenshot(path=OUT + '/v7-book-fr-390.png')

    # 한글 책
    page.locator('#zhCloseBook').click()
    page.wait_for_timeout(500)
    reader = open_book('달빛 우체국')
    ko_sent = page.locator('#zhSentences .ko-sentence').count()
    ko_btn = page.locator('#zhSentences .say-btn').first.get_attribute('data-speak')
    ko_tip = page.locator('#zhSentences .ko-tip').first.inner_text()
    ko_words = page.locator('#zhSentences .zh-word').count()
    log('한글 책: 문장별 읽기 + ko-KR 🔊', ko_sent > 10 and ko_btn == 'ko-KR', 'sentences=%d btn=%s' % (ko_sent, ko_btn))
    log('한글 책: 영어 표현 팁', len(ko_tip.strip()) > 2 and '준비하고' not in ko_tip, ko_tip[:40])
    log('한글 책에는 병음 숨기기 버튼이 없다', not page.locator('#zhTogglePinyin').is_visible())
    log('한글 책: 어려운 낱말 풀이 칩', ko_words > 0, str(ko_words))
    page.screenshot(path=OUT + '/v7-book-ko-390.png')

    # 중국어 책 (기존)
    page.locator('#zhCloseBook').click()
    page.wait_for_timeout(500)
    reader = open_book('小熊找月亮')
    ruby = page.locator('#zhSentences ruby').count()
    zh_btn = page.locator('#zhSentences .say-btn').first.get_attribute('data-speak')
    log('중국어 책: 병음(ruby) + zh-CN 🔊', ruby > 5 and zh_btn == 'zh-CN', 'ruby=%d btn=%s' % (ruby, zh_btn))
    page.screenshot(path=OUT + '/v7-book-zh-390.png')

    # ---------- ④ 언어 자동 인식 (직접 붙여넣기) ----------
    page.locator('#zhCloseBook').click()
    page.wait_for_timeout(400)
    page.locator('#zhNewBook').click()
    page.wait_for_timeout(400)
    samples = [
        ('프랑스어', "Le petit chat est dans la maison. Il aime le lait."),
        ('영어', "The little cat is in the house. She likes milk very much."),
        ('한글', "작은 고양이가 집에 있어요. 우유를 아주 좋아해요."),
        ('중국어', "小猫在家里。它很喜欢喝牛奶。"),
    ]
    for label, text in samples:
        page.fill('#zhText', text)
        page.wait_for_timeout(400)
        hint = page.inner_text('#zhTextLang') if page.locator('#zhTextLang').is_visible() else ''
        log('언어 자동 인식 — ' + label, label in hint, hint)

    # 언어를 직접 고를 수도 있다 (고른 언어가 힌트에 나온다)
    page.fill('#zhText', "Le petit chat est dans la maison.")
    page.locator('#zhLangSeg .seg[data-lang="en"]').click()
    page.wait_for_timeout(300)
    log('언어를 직접 고르면 힌트가 바뀐다', '고른 언어: 영어' in page.inner_text('#zhTextLang'), page.inner_text('#zhTextLang'))
    page.screenshot(path=OUT + '/v7-autodetect-390.png')
    page.locator('#zhLangSeg .seg[data-lang="auto"]').click()
    page.locator('#zhEditorClose').click()
    page.wait_for_timeout(300)

    # ---------- 콘솔 오류 ----------
    real = [e for e in errors if e[0] in ('error', 'pageerror')]
    log('콘솔 오류 0건', len(real) == 0, json.dumps(real[:5], ensure_ascii=False))

    browser.close()

bad = [r for r in results if not r[1]]
print('\n' + str(len(results) - len(bad)) + '/' + str(len(results)) + ' 통과')
if bad:
    print('실패: ' + ', '.join(b[0] for b in bad))
sys.exit(1 if bad else 0)
