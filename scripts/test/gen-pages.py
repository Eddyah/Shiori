# Japanese pages generated for the regression tests (never the user's photos
# in the repo). Usage: python3 gen-pages.py <folder>
# Font: IPAGothic (package fonts-ipafont-gothic) or a path in $JP_FONT.
import os, sys, random
from PIL import Image, ImageDraw, ImageFont
out = sys.argv[1] if len(sys.argv) > 1 else '/tmp/synth'
os.makedirs(out, exist_ok=True)
FONT = os.environ.get('JP_FONT', '/usr/share/fonts/truetype/ipafont-gothic/ipag.ttf')
sents = ["今日は朝から雨が降っていた。", "駅まで歩く途中で、古い本屋に寄ってみた。", "店の奥には誰もいなかった。",
         "棚の上に小さな箱が置いてあった。", "「これは何ですか」と私は聞いた。", "答えはなかったが、窓の外で猫が鳴いた。",
         "家に帰って箱を開けると、中には手紙が入っていた。", "読み終わるまでに一時間もかかった。"]
def text(seed, n=30):
    random.seed(seed); return ''.join(random.choice(sents) for _ in range(n))
def vertical(w, h, name, seed, size=40, step=80):
    font = ImageFont.truetype(FONT, size); img = Image.new('RGB', (w, h), (245, 240, 228)); d = ImageDraw.Draw(img)
    t = text(seed, 200); x = w - 120; i = 0
    while x > 80:
        y = 140
        while y < h - 160 and i < len(t):
            d.text((x, y), t[i], font=font, fill=(25, 25, 25)); y += size + 4; i += 1
        x -= step
    img.save(f'{out}/{name}', quality=90); return img
def horizontal(w, h, name, seed, size=40, lead=70):
    font = ImageFont.truetype(FONT, size); img = Image.new('RGB', (w, h), (250, 250, 250)); d = ImageDraw.Draw(img)
    t = text(seed, 200); y = 160; i = 0; per = (w - 160) // (size + 2)
    while y < h - 160 and i < len(t):
        d.text((80, y), t[i:i + per], font=font, fill=(20, 20, 20)); i += per; y += lead
    img.save(f'{out}/{name}', quality=90); return img
def manga(w, h, name, seed):
    # Panels and oval bubbles with 2 or 3 vertical columns each.
    random.seed(seed); font = ImageFont.truetype(FONT, 34)
    img = Image.new('RGB', (w, h), (240, 238, 232)); d = ImageDraw.Draw(img)
    for (x0, y0, x1, y1) in [(60, 60, w // 2 - 20, h // 2 - 20), (w // 2 + 20, 60, w - 60, h // 2 - 20), (60, h // 2 + 20, w - 60, h - 60)]:
        d.rectangle((x0, y0, x1, y1), outline=(0, 0, 0), width=5)
        bx, by = x0 + 60, y0 + 50
        cols = random.choice([2, 3]); bw, bh = cols * 48 + 60, 330
        d.ellipse((bx, by, bx + bw, by + bh), fill=(255, 255, 255), outline=(0, 0, 0), width=4)
        s = random.choice(sents)
        for c in range(cols):
            x = bx + bw - 60 - c * 48
            for k, ch in enumerate(s[c * 7:(c + 1) * 7]):
                d.text((x, by + 40 + k * 38), ch, font=font, fill=(0, 0, 0))
    img.save(f'{out}/{name}', quality=90)
vertical(1440, 1920, 'v1.jpg', 1); vertical(1440, 1920, 'v2.jpg', 2)
horizontal(1080, 1920, 'h1.jpg', 3); horizontal(1920, 1440, 'h2.jpg', 4)
# Dense A4 page (the case that crashed): small characters, long lines.
horizontal(1440, 1920, 'a4dense.jpg', 5, size=22, lead=34)
vertical(1920, 1440, 'a4vert.jpg', 6, size=24, step=40)
# Tilted pages: uniformly (to straighten) by 4 and 5 degrees.
Image.open(f'{out}/v1.jpg').rotate(-5, fillcolor=(40, 40, 40)).save(f'{out}/v1_cw5.jpg', quality=90)
Image.open(f'{out}/h1.jpg').rotate(4, fillcolor=(40, 40, 40)).save(f'{out}/h1_ccw4.jpg', quality=90)
manga(1440, 1920, 'manga1.jpg', 7); manga(1440, 1920, 'manga2.jpg', 8)
# Bubbles packed close together, staggered (the right one higher): the old
# number at the top right corner of a bubble hid the top of its neighbour
# (user's manga page, 2026-12-20). Regression test 7.
def packed(w, h, name, seed):
    rnd = random.Random(seed)
    img = Image.new('RGB', (w, h), (250, 250, 248)); d = ImageDraw.Draw(img)
    font = ImageFont.truetype(FONT, 34)
    lines = [text(seed * 10 + k, 6) for k in range(40)]
    li = 0
    for row in range(3):
        y = 120 + row * 590
        x = w - 120
        for k in range(4):
            cols = 2
            bw = cols * 44 + 50
            by = y + (k % 2) * 70
            d.ellipse((x - bw, by, x, by + 360), outline=(0, 0, 0), width=3)
            for c in range(cols):
                cx = x - 52 - c * 44
                for j, ch in enumerate(lines[li][:7]):
                    d.text((cx, by + 50 + j * 40), ch, font=font, fill=(0, 0, 0))
                li += 1
            x -= bw - 30
    img.save(f'{out}/{name}', quality=90)
packed(1440, 1920, 'packed.jpg', 9)
# Two short, widely spaced columns: furigana fit on the page, so a kanji can
# be tapped to open the word sheet (scripts/test/sheets.cjs).
img = Image.new('RGB', (1080, 1440), 'white'); d = ImageDraw.Draw(img); f48 = ImageFont.truetype(FONT, 48)
for x, col in ((800, '今日は学校へ行く'), (500, '駅前で友達に会った')):
    for k, ch in enumerate(col): d.text((x, 300 + k * 56), ch, font=f48, fill='black')
img.save(f'{out}/sparse.jpg', quality=92)
# Novel pages photographed at an angle: columns that fan out, each leaning by
# another angle (scripts/test/slanted.cjs). `facing`: two columns of the facing
# page (隣頁…, never in the text) behind the binding. The printed columns are
# written beside, one per line.
def slanted(name, seed, quad, facing=False, size=42, step=76, w=1440, h=1920):
    font = ImageFont.truetype(FONT, size); img = Image.new('RGB', (w, h), (238, 233, 220)); d = ImageDraw.Draw(img)
    def column(x, t):
        for k, ch in enumerate(t): d.text((x, 170 + k * (size + 3)), ch, font=font, fill=(35, 32, 30))
    n = 34; last = 378 if facing else 130; count = (w - 140 - last) // step + 1
    t = text(seed, 200); cols = [t[k * n:(k + 1) * n] for k in range(count)]
    for k, c in enumerate(cols): column(last + step * (count - 1 - k), c)
    if facing:
        d.line((345, 0, 345, h), fill=(70, 62, 55), width=7)
        for x in (345 - size - 30, 345 - size - 30 - step): column(x, ('隣頁文字別頁不読' * 9)[:n])
    # quad: the corners of the photo on the page (top left, bottom left, bottom right, top right).
    img.transform((w, h), Image.QUAD, [v for c in quad for v in c], Image.BICUBIC, fillcolor=(60, 55, 50)).save(f'{out}/{name}.jpg', quality=88)
    open(f'{out}/{name}.txt', 'w').write('\n'.join(cols))
slanted('slant1', 11, [(-60, -20), (60, 1940), (1400, 1940), (1520, -20)])
slanted('slant2', 12, [(90, -20), (-70, 1940), (1500, 1900), (1380, 20)])
slanted('slantbook', 13, [(-40, -10), (70, 1930), (1400, 1930), (1500, -10)], facing=True)
print('pages written to', out)
