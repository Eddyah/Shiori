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
# Manga in an open book (the user's page, 2026-12-24), regression test 3:
# a strip of the facing page beyond the binding, with a bubble cut by the edge of
# the photo, and a menu on a wall whose words go down behind a bubble. The pages
# sink into the binding, as seen from a little below. Beside each page, a .txt:
# the bubbles, one per line, "!" for the facing page, "~" for the scenery.
def bubble(d, cx, y, cols, size=40, margin=52):
    font = ImageFont.truetype(FONT, size); n = max(map(len, cols)); pitch = size + 4
    w = len(cols) * (size + 14); top = y + margin
    d.ellipse((cx - w / 2 - 98 + margin, y, cx + w / 2 + 98 - margin, top + n * pitch + margin), fill=(255, 255, 255), outline=(20, 20, 20), width=4)
    for c, col in enumerate(cols):
        x = cx + w / 2 - (c + 1) * (size + 14) + 7
        for k, ch in enumerate(col): d.text((x, top + k * pitch), ch, font=font, fill=(15, 15, 15))
def panels(w, h, rows):
    img = Image.new('RGB', (w, h), (236, 232, 222)); d = ImageDraw.Draw(img)
    for y0, y1, cuts in rows:
        xs = [36] + cuts + [w - 36]
        for a, b in zip(xs, xs[1:]): d.rectangle((a + 8, y0, b - 8, y1), outline=(20, 20, 20), width=5)
    return img, d
def main_page(w, h):
    img, d = panels(w, h, [(50, 560, [w * 3 // 5]), (590, 1130, []), (1160, h - 60, [w // 2])]); lines = []
    def say(cx, y, *cols): bubble(d, cx, y, cols); lines.append(''.join(cols))
    say(w - 220, 90, '寂しいん', 'ですか'); say(200, 110, '最初は冷たい', '人だったのに')
    # The menu on the wall: a rail, slats, and words that the bubble hides.
    menu = ImageFont.truetype(FONT, 44); right = w // 2 + 8
    d.line((right, 1230, w - 44, 1230), fill=(30, 30, 30), width=4)
    for k, word in enumerate(['味噌ラーメン', '豚骨ラーメン', '五目ラーメン']):
        x = w - 165 - k * 58
        d.line((x + 51, 1230, x + 51, h - 64), fill=(60, 60, 60), width=3)
        for j, ch in enumerate(word): d.text((x, 1250 + j * 47), ch, font=menu, fill=(20, 20, 20))
    bubble(d, w - 230, 1344, ['今日麺食うの', '下手なんです'], margin=32); lines.append('今日麺食うの下手なんです')
    say(200, 1200, '昼間も麺', 'だったんだ'); say(w // 2, 640, '遊んでくれない', 'って落ち込んで')
    return img, lines + ['~味噌', '~豚骨', '~五目']
def openbook(name, binding, w=1440, h=1920):
    # The page aimed at is the wider one, on either side of the binding.
    import numpy as np
    page, lines = main_page(max(binding, w - binding), h); left = binding > w / 2
    other, d = panels(1000, h, [(70, 700, [420]), (730, 1250, [560]), (1280, h - 40, [])])
    edge = (lambda x: x) if left else (lambda x: 1000 - x)
    bubble(d, edge(96), 130, ['絶対夜は', '起きた時から']); bubble(d, edge(130), 800, ['そうやって', '逃げるんだ'])
    lines += ['!絶対夜は起きた時から', '!そうやって逃げるんだ']
    flat = np.concatenate([np.asarray(page), np.asarray(other)[:, :w - binding]] if left else [np.asarray(other)[:, 1000 - binding:], np.asarray(page)], axis=1).copy()
    flat[:, binding - 3:binding + 3] = 70
    img = np.full_like(flat, 90)
    for x in range(w):
        far = abs(x - binding); down = int(70 * np.exp(-far / 170)); shade = 1 - 0.35 * np.exp(-far / 26)
        img[down:, x] = flat[:h - down, x] * shade
    Image.fromarray(img).save(f'{out}/{name}.jpg', quality=90)
    with open(f'{out}/{name}.txt', 'w') as f: f.write('\n'.join(lines))
openbook('facing', 170); openbook('facingright', 1270); openbook('both', 620)
