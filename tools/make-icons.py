#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""캔디 앱 아이콘(PNG 3종 + SVG)을 만듭니다.

원본 그림 `tools/icon-source.png`(캔디 일러스트, 크림색 배경)에서
배경을 정확히 #FFF5EC 로 바꾸고, 가운데 정렬·여백을 맞춘 뒤
public/icon-180.png · icon-192.png · icon-512.png · icon.svg 를 다시 씁니다.
icon.svg 는 같은 그림을 그대로 담아(512px PNG 임베드) 어느 크기에서도
같은 캔디가 보이게 합니다.

사용:
  python3 tools/make-icons.py
"""
import base64
import io
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
PUB = ROOT / 'public'
SRC = Path(__file__).resolve().parent / 'icon-source.png'

BG = (255, 245, 236)          # #FFF5EC
CANDY_WIDTH = 0.80            # 아이콘 한 변에서 사탕이 차지하는 비율
SATURATION = 1.14             # 홈 화면에서 흐려 보이지 않게 아주 살짝 진하게
CONTRAST = 1.04


def largest_box(mask):
    """가장 큰 덩어리(사탕 본체)의 경계 상자. 반짝이는 따로 떨어져 있어 제외됩니다."""
    from collections import deque

    small = mask[::2, ::2]
    h, w = small.shape
    seen = np.zeros_like(small, dtype=bool)
    best, best_area = None, 0
    for sy in range(h):
        for sx in range(w):
            if not small[sy, sx] or seen[sy, sx]:
                continue
            q = deque([(sy, sx)])
            seen[sy, sx] = True
            xs, ys, n = [], [], 0
            while q:
                y, x = q.popleft()
                n += 1
                xs.append(x)
                ys.append(y)
                for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    ny, nx = y + dy, x + dx
                    if 0 <= ny < h and 0 <= nx < w and small[ny, nx] and not seen[ny, nx]:
                        seen[ny, nx] = True
                        q.append((ny, nx))
            if n > best_area:
                best_area = n
                best = (min(xs) * 2, min(ys) * 2, max(xs) * 2 + 2, max(ys) * 2 + 2)
    if best is None:
        raise SystemExit('사탕을 찾지 못했습니다.')
    return best


def load_cutout():
    """배경을 #FFF5EC 로 바꾼 사탕 그림과 사탕 본체 경계 상자를 돌려줍니다.

    원본 배경은 거의 균일해서(편차 ±1) 배경색과 일치하는 픽셀만 바꿉니다.
    사탕 속 밝은 줄무늬는 배경보다 밝아 해당되지 않으므로 그대로 남습니다.
    """
    im = Image.open(SRC).convert('RGB')
    a = np.asarray(im).astype(np.int16)

    border = np.concatenate([a[0, :, :], a[-1, :, :], a[:, 0, :], a[:, -1, :]])
    bg = np.median(border, axis=0)
    is_bg = np.abs(a - bg).max(axis=2) <= 8

    out = a.astype(np.uint8).copy()
    out[is_bg] = BG
    cut = Image.fromarray(out, 'RGB')

    # 사탕 본체 경계: 가장 큰 덩어리 기준(반짝이는 따로 떨어져 있어 제외)
    box = largest_box(~is_bg)
    return cut, box


def compose(size=512):
    cut, (x0, y0, x1, y1) = load_cutout()
    cw, ch = x1 - x0, y1 - y0
    target = size * CANDY_WIDTH
    scale = target / cw

    canvas = Image.new('RGB', (size * 4, size * 4), BG)  # 4배로 작업 후 축소
    s = scale * 4
    w, h = int(round(cut.width * s)), int(round(cut.height * s))
    scaled = cut.resize((w, h), Image.LANCZOS)

    cx, cy = (x0 + x1) / 2 * s, (y0 + y1) / 2 * s
    off = (int(round(size * 2 - cx)), int(round(size * 2 - cy)))
    canvas.paste(scaled, off)

    # 경계 밖으로 나간 부분은 잘라냅니다
    if off[0] < 0 or off[1] < 0:
        raise SystemExit('사탕이 캔버스를 벗어났습니다. CANDY_WIDTH를 줄이세요.')
    return canvas


SVG_TEMPLATE = '''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512" role="img" aria-label="\uc740\uc11c\uc758 \ub2e4\uad6d\uc5b4 \ub180\uc774\ud130 \uce94\ub514 \uc544\uc774\ucf58">
  <rect width="512" height="512" fill="#FFF5EC"/>
  <image x="0" y="0" width="512" height="512" preserveAspectRatio="xMidYMid meet" href="data:image/png;base64,{b64}"/>
</svg>
'''


def write_svg(img512):
    buf = io.BytesIO()
    img512.convert('RGB').quantize(colors=128, method=Image.MEDIANCUT).save(
        buf, format='PNG', optimize=True)
    b64 = base64.b64encode(buf.getvalue()).decode('ascii')
    path = PUB / 'icon.svg'
    path.write_text(SVG_TEMPLATE.format(b64=b64), encoding='utf-8')
    print('wrote', path, '%.1f KB' % (path.stat().st_size / 1024))


def punch(img):
    """채도·대비를 살짝 올려 작은 아이콘에서도 선명하게. 배경 크림색은 그대로 둡니다."""
    from PIL import ImageEnhance

    out = ImageEnhance.Color(img).enhance(SATURATION)
    out = ImageEnhance.Contrast(out).enhance(CONTRAST)
    a = np.asarray(img).astype(np.int16)
    b = np.asarray(out).astype(np.uint8).copy()
    b[np.abs(a - np.array(BG)).max(axis=2) <= 2] = BG
    return Image.fromarray(b, 'RGB')


def main():
    big = punch(compose(512))
    for size, name in ((180, 'icon-180.png'), (192, 'icon-192.png'), (512, 'icon-512.png')):
        img = big.resize((size, size), Image.LANCZOS)
        img.save(PUB / name, optimize=True)
        print('wrote', PUB / name, size)
    write_svg(big.resize((512, 512), Image.LANCZOS))


if __name__ == '__main__':
    main()
