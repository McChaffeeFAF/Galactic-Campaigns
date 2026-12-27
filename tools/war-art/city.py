# Galactic War fork (GPL-3.0-or-later): the city on the Executor's back, of our own (public/war-art/WAR_PLATING_CITY*.DDS), worn by the
# parts that war/hulltone.js names. Drawn from nothing but the numbers below; no texture of the game's or a mod's is read.
#
#   python tools/war-art/city.py [folder]      (numpy only; a folder: write there, with a PNG of each to look at)
#
# The hull round it is one smooth grey. This is its opposite: blocks of many heights and tones, longer along the ship (down the square)
# than across, with dark streets between them, roofs built over in turn, and rows of lit windows beside the streets.
import random

import numpy as np

from squares import SIZE, at, blur, inside, noise, save

r = random.Random(1977)
height = np.zeros((SIZE, SIZE), np.float32)
tone, polish = np.full((SIZE, SIZE), 0.46, np.float32), np.full((SIZE, SIZE), 0.16, np.float32)
rim, lit = np.zeros((SIZE, SIZE), np.float32), np.zeros((SIZE, SIZE), np.float32)


def box(x, y, w, h, base, lift, own, gloss):
    """A block that stands `lift` over `base`, light along its upper edges."""
    c, d = at(x, y, w, h), inside(w, h)
    height[c] = base + lift * np.clip(d / 2.2, 0, 1)
    tone[c] = own
    polish[c] = gloss
    rim[c] = np.clip(1 - np.abs(d - 2.0), 0, 1) * min(1, 0.25 + lift * 0.5)


def roof(x, y, w, h, top, own, gloss):
    """What stands on a block: smaller blocks, ribs, sunk yards."""
    if min(w, h) < 16:
        return
    for _ in range(r.randint(1, 2 + w * h // 2600)):
        bw, bh = max(6, int(w * r.uniform(0.15, 0.6))), max(8, int(h * r.uniform(0.12, 0.6)))
        if bw > w - 8 or bh > h - 8:
            continue
        bx, by = x + r.randint(4, w - bw - 4), y + r.randint(4, h - bh - 4)
        what = r.random()
        if what < 0.62:
            box(bx, by, bw, bh, top, r.uniform(0.3, 1.0), own * r.uniform(0.9, 1.1), gloss + r.uniform(-0.05, 0.08))
        elif what < 0.82:  # ribs across it
            for i in range(0, bh - 3, 6):
                c = at(bx, by + i, bw, 3)
                height[c] = top + 0.55
                tone[c] = own * 1.08
                c = at(bx, by + i + 3, bw, 3)
                height[c] = top - 0.2
                tone[c] = own * 0.6
        else:  # a yard
            c, d = at(bx, by, bw, bh), inside(bw, bh)
            height[c] = top - 0.8 * np.clip(d / 2, 0, 1)
            tone[c] = own * 0.7
            polish[c] = 0.18


def windows(x, y, w, h):
    """Rows of lit windows along a block's long sides."""
    for side in (3, w - 5):
        if r.random() < 0.5:
            i = r.randint(4, 14)
            while i < h - 8:
                run = r.randint(3, 11)
                for k in range(run):
                    if i + k * 4 < h - 6 and r.random() < 0.8:
                        lit[at(x + side, y + i + k * 4, 2, 2)] = r.uniform(0.55, 1)
                i += run * 4 + r.randint(8, 50)


def cut(x, y, w, h, near, level):
    """Ground cut in two again and again, until it is a block."""
    if h > 260 or w > 90 or (h > 60 and r.random() < 0.72) or (w > 36 and r.random() < 0.6):
        down = h > 60 and (h > w * 2.4 or w < 40 or r.random() < 0.35)
        share, group, step = r.uniform(0.3, 0.7), near * r.uniform(0.9, 1.1), level + r.uniform(-0.35, 0.35)
        if down:
            a = int(h * share)
            cut(x, y, w, a, group, step)
            cut(x, y + a, w, h - a, near, level)
        else:
            a = max(12, min(w - 12, int(w * share)))
            cut(x, y, a, h, group, step)
            cut(x + a, y, w - a, h, near, level)
        return
    street = r.choice((1, 1, 1, 2, 2, 4))
    x, y, w, h = x + street, y + street, w - 2 * street, h - 2 * street
    if w < 5 or h < 5:
        return
    kind = r.random()
    own = min(1.12, near * r.choice((0.8, 0.88, 0.94, 1.0, 1.0, 1.04)) * r.uniform(0.95, 1.05))
    if kind < 0.05:
        return  # (left open)
    lift, gloss = max(0.5, 1.5 + level + r.gauss(0, 0.4)), min(0.5, max(0.14, 0.30 + r.gauss(0, 0.07)))
    box(x, y, w, h, 0, lift, own, gloss)
    roof(x, y, w, h, lift, own, gloss)
    windows(x, y, w, h)


# districts, each with a tone and a height of its own, so that the city isn't one grey from afar
x = 0
while x < SIZE:
    w = min(r.choice((128, 192, 256)), SIZE - x)
    y = r.randint(0, SIZE - 1)
    end = y + SIZE
    while y < end:
        h = r.randint(260, 620)
        h = end - y if end - y - h < 200 else h
        cut(x, y, w, h, r.uniform(0.70, 0.98), r.uniform(-0.7, 0.9))
        y += h
    x += w

# light that doesn't reach the ground between them, grime, worn edges
deep = np.clip(blur(height, 7) - height, 0, 2) * 0.30 + np.clip(blur(height, 24) - height, 0, 2) * 0.22
clouds, grain = noise(240, 150) * 0.6 + noise(60, 44) * 0.4, noise(3, 3)
light = tone * (1 - np.clip(deep, 0, 0.72)) * (1 + 0.16 * (clouds - 0.5)) * (1 + 0.05 * (grain - 0.5)) * (1 + 0.22 * rim * clouds)
light *= 0.56 / light.mean()
warm = (clouds - 0.5) * 0.03
colour = np.stack([light * (1 + warm), light, light * (1.01 - warm)], -1)
colour = colour * (1 - lit[..., None]) + np.array([1.0, 0.95, 0.82]) * lit[..., None]
gloss = np.clip(polish * (0.8 + 0.4 * clouds) * (1 - 0.5 * np.clip(deep, 0, 1)) + 0.12 * rim, 0.05, 0.6)

high = blur(height, 1)
dx, dy = (np.roll(high, -1, 1) - np.roll(high, 1, 1)) * 0.75, (np.roll(high, -1, 0) - np.roll(high, 1, 0)) * 0.75
normal = np.stack([-dx, dy, np.ones_like(dx)], -1)
normal /= np.linalg.norm(normal, axis=-1, keepdims=True)
print('CITY tone %.3f +- %.3f, gloss %.3f, windows %.4f' % (light.mean(), light.std(), gloss.mean(), (lit > 0).mean()))

save('WAR_PLATING_CITY', np.concatenate([colour, np.zeros((SIZE, SIZE, 1))], -1))
save('WAR_PLATING_CITY_B', np.concatenate([normal * 0.5 + 0.5, gloss[..., None]], -1), True)
