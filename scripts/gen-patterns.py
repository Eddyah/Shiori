#!/usr/bin/env python3
"""Writes the patterns of the app's look (src/assets/patterns/*.svg).

Traditional motifs, one seamless tile each: asanoha (screen headers, quiz
banner) and one per JLPT level for the bookmark of the kanji sheet: yagasuri
(N5), seigaiha (N4), shippo (N3), hishi (N2), kikko (N1). label*.svg are the
paper labels of the buttons. They are used as CSS masks, so their colour comes
from the style sheet. washi-*.svg are tiles of paper fibres drawn on the
backgrounds, for a cream and for a sumi paper;
washi-launch.svg, for the launch screen, has longer, straighter ones.

Drawn from geometry and a fixed random seed: same output at each run.
Usage: python3 scripts/gen-patterns.py
"""
import math
import os
import random

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'src', 'assets', 'patterns')
S3 = math.sqrt(3)


def n(x):
    return f'{x:.1f}'.rstrip('0').rstrip('.') if abs(x) >= 0.05 else '0'


def line(pts, close=False):
    return 'M' + 'L'.join(f'{n(x)} {n(y)}' for x, y in pts) + ('Z' if close else '')


def write(name, w, h, body):
    svg = f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w:.4g} {h:.5g}" width="{w:.4g}" height="{h:.5g}">{body}</svg>\n'
    with open(os.path.join(OUT, name + '.svg'), 'w') as f:
        f.write(svg)
    print(name, len(svg))


def stroked(d, width):
    return f'<path fill="none" stroke="#000" stroke-width="{width}" stroke-linejoin="round" stroke-linecap="round" d="{d}"/>'


def asanoha():
    # Triangles whose corners are joined to their centre. Drawn at 4 times
    # the unit, so that one decimal is enough.
    a, h, d = 96, 48 * S3, ''
    for r in (-1, 0, 1, 2):
        for c in (-1, 0, 1):
            x, y = c * a + (r % 2) * a / 2, r * h
            for t in ([(x, y), (x + a, y), (x + a / 2, y + h)], [(x + a / 2, y + h), (x + a, y), (x + 1.5 * a, y + h)]):
                g = (sum(p[0] for p in t) / 3, sum(p[1] for p in t) / 3)
                d += line(t, True) + ''.join(line([p, g]) for p in t)
    write('asanoha', a, 2 * h, stroked(d, 4.4))


def labels():
    # A Japanese paper label, corners curving inwards. Not tiles: stretched as
    # border masks (-webkit-mask-box-image, slices of 20) over the buttons.
    def edge(i, r, s=60):
        a, b = i, s - i
        c = [(b, a + r), (b - r, b), (a, b - r), (a + r, a)]
        go = ['H' + n(b - r), 'V' + n(b - r), 'H' + n(a + r), 'V' + n(a + r)]
        return f'M{n(a + r)} {n(a)}' + ''.join(f'{g}A{r} {r} 0 0 0 {n(x)} {n(y)}' for g, (x, y) in zip(go, c)) + 'Z'
    write('label', 60, 60, f'<path d="{edge(0, 7)}"/>')
    write('label-lines', 60, 60, f'<g fill="none" stroke="#000"><path stroke-width="1.1" d="{edge(3.5, 7)}"/><path stroke-width=".6" d="{edge(6, 7)}"/></g>')
    write('label-edge', 60, 60, f'<path fill="none" stroke="#000" stroke-width="1.3" d="{edge(0.8, 6)}"/>')


def seigaiha():
    # Rows of scales, each hidden by the ones in front of it.
    d = ''
    for cx, cy in [(x * 20, y * 10) for y in range(-1, 5) for x in range(-1, 4) if (x + y) % 2 == 0]:
        front = [(cx - 20, cy + 10), (cx + 20, cy + 10), (cx, cy + 20)]
        for r in (19.3, 14, 8.7, 3.5):
            run = []
            for i in range(31):
                t = math.pi + math.pi * i / 30
                p = (cx + r * math.cos(t), cy + r * math.sin(t))
                if all(math.dist(p, c) >= 19.7 for c in front):
                    run.append(p)
                    continue
                if len(run) > 1:
                    d += line(run)
                run = []
            if len(run) > 1:
                d += line(run)
    write('seigaiha', 40, 20, stroked(d, 1.5))


def shippo():
    c = ''.join(f'<circle cx="{x}" cy="{y}" r="12"/>' for x, y in [(0, 0), (24, 0), (0, 24), (24, 24), (12, 12)])
    write('shippo', 24, 24, f'<g fill="none" stroke="#000" stroke-width="1.3">{c}</g>')


def hishi():
    d = ''.join(line([(12, 8 - 8 * k), (12 + 12 * k, 8), (12, 8 + 8 * k), (12 - 12 * k, 8)], True) for k in (1, 0.5))
    d += ''.join(line([(x, y - 4), (x + 6, y), (x, y + 4), (x - 6, y)], True) for x in (0, 24) for y in (0, 16))
    write('hishi', 24, 16, stroked(d, 1.2))


def kikko():
    s, d = 10, ''
    w, h = S3 * s, 3 * s
    for cx, cy in [(0, 0), (w, 0), (w / 2, 1.5 * s), (0, h), (w, h)]:
        for k in (1, 0.52):
            d += line([(cx + k * s * math.sin(math.pi / 3 * i), cy + k * s * math.cos(math.pi / 3 * i)) for i in range(6)], True)
    write('kikko', w, h, stroked(d, 1.2))


def yagasuri():
    d = ''.join(f'M1 {y + 8}L9 {y}V{y + 13}L1 {y + 21}ZM11 {y + 12}L19 {y + 20}V{y + 33}L11 {y + 25}Z' for y in (-24, 0, 24))
    write('yagasuri', 20, 24, f'<path d="{d}"/>')


def wrapped(pts, size):
    # A curve, repeated where it goes over an edge of the tile.
    xs, ys, d = [p[0] for p in pts], [p[1] for p in pts], ''
    for ox in (-size, 0, size):
        for oy in (-size, 0, size):
            if max(xs) + ox < -1 or min(xs) + ox > size + 1 or max(ys) + oy < -1 or min(ys) + oy > size + 1:
                continue
            q = [(p[0] + ox, p[1] + oy) for p in pts]
            d += f'M{n(q[0][0])} {n(q[0][1])}'
            for i in range(1, len(q) - 1):
                d += f'Q{n(q[i][0])} {n(q[i][1])} {n((q[i][0] + q[i + 1][0]) / 2)} {n((q[i][1] + q[i + 1][1]) / 2)}'
    return d


def washi(name, colour, strongest, seed, count=150):
    # Curved fibres that go on from one tile to the next, in 3 strengths.
    random.seed(seed)
    size, by = 320, ['', '', '']
    for _ in range(count):
        x, y, a = random.random() * size, random.random() * size, random.random() * 2 * math.pi
        bend, pts = random.uniform(-0.3, 0.3), []
        for _ in range(random.randint(3, 13)):
            pts.append((x, y))
            x, y = x + 7 * math.cos(a), y + 7 * math.sin(a)
            a += bend + random.uniform(-0.18, 0.18)
        k = random.randrange(3)
        by[k] += wrapped(pts, size)
    body = ''.join(f'<path stroke-opacity="{strongest * f:.3f}" stroke-width="{w}" d="{d}"/>' for d, f, w in zip(by, (0.4, 0.7, 1), (0.9, 0.6, 0.5)))
    write(name, size, size, f'<g fill="none" stroke="{colour}" stroke-linecap="round">{body}</g>')


def kozo(name, colour, strongest, seed):
    # Launch screen: fine mulberry fibres that mostly lie one way, a few long
    # ones over them and flecks of bark (chosen on 2026-12-22 from videos).
    random.seed(seed)
    size, body = 480, ''
    for count, lo, hi, bend, w, f in ((190, 3, 6, 0.1, 0.45, 0.45), (70, 6, 13, 0.06, 0.6, 0.8), (16, 14, 26, 0.035, 0.8, 1)):
        d = ''
        for _ in range(count):
            x, y = random.random() * size, random.random() * size
            a = random.gauss(0.5, 0.75) + random.choice((0, math.pi))
            b, pts = random.uniform(-bend, bend), []
            for _ in range(random.randint(lo, hi)):
                pts.append((x, y))
                x, y = x + 8 * math.cos(a), y + 8 * math.sin(a)
                a += b + random.uniform(-0.05, 0.05)
            d += wrapped(pts, size)
        body += f'<path stroke-opacity="{strongest * f:.3f}" stroke-width="{w}" d="{d}"/>'
    spots = [(random.uniform(5, size - 5), random.uniform(5, size - 5)) for _ in range(46)]
    d = ''.join(f'M{n(x)} {n(y)}l{n(random.uniform(-4, 4))} {n(random.uniform(-4, 4))}' for x, y in spots)
    body += f'<path stroke-opacity="{strongest * 1.1:.3f}" stroke-width="1.3" d="{d}"/>'
    write(name, size, size, f'<g fill="none" stroke="{colour}" stroke-linecap="round">{body}</g>')


os.makedirs(OUT, exist_ok=True)
asanoha()
seigaiha()
shippo()
hishi()
kikko()
yagasuri()
labels()
washi('washi-cream', '#785c34', 0.26, 7)
washi('washi-sumi', '#ede6d6', 0.1, 3)
kozo('washi-launch', '#ede6d6', 0.22, 5)
