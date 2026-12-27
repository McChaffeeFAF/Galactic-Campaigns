# Galactic War fork (GPL-3.0-or-later): plating of our own for the Star Destroyers' hulls (public/war-art/WAR_PLATING_HULL*.DDS),
# worn by the ships that war/hulltone.js names. Drawn from nothing but the numbers below; no texture of the game's or a mod's is read.
#
#   python tools/war-art/plating.py [--fine] [folder]      (numpy only; a folder: write there, with a PNG of each to look at)
#
# One square that meets itself on all sides, three sizes of plate deep:
#   slabs   armour laid at different heights, so that light catches their edges from afar
#   plates  each slab cut into plates, every plate with its own tone and, more than that, its own polish: that is what hulls lit
#           as metal (war/pbr.js) live on
#   works   hatches, vents, lifted panels, rows of bolts
# The colour's alpha stays 0: there it means the faction's colour. The relief's alpha is the gloss.
import random
import sys

import numpy as np

from squares import SIZE, at, blur, inside, noise, save

CELL = 32 if '--fine' in sys.argv else 64  # slabs lie on a grid of these
CELLS = SIZE // CELL
FINE = '--fine' in sys.argv  # the Executor's: smaller plates that hardly differ, none standing out

r = random.Random(1138)
height, rim, shade = (np.zeros((SIZE, SIZE), np.float32) for _ in range(3))
tone, polish = np.ones((SIZE, SIZE), np.float32), np.full((SIZE, SIZE), 0.36, np.float32)
hue = np.zeros((SIZE, SIZE), np.float32)  # below 0 cooler, above warmer


# ---- slabs: boxes that fill the grid, none so long that a line runs across the whole square -----------------------------------------
taken = np.zeros((CELLS, CELLS), bool)
slabs = []
order = [(x, y) for x in range(CELLS) for y in range(CELLS)]
r.shuffle(order)
for least in (6, 3, 1):
    for x, y in order:
        if taken[y, x]:
            continue
        long, short = r.randint(6, 14), r.randint(2, 5)
        w, h = (long, short) if r.random() < 0.72 else (short, long)
        while w * h >= least and taken[np.ix_(np.arange(y, y + h) % CELLS, np.arange(x, x + w) % CELLS)].any():
            if w > h:
                w -= 1
            else:
                h -= 1
        if w * h < max(1, least):
            continue
        taken[np.ix_(np.arange(y, y + h) % CELLS, np.arange(x, x + w) % CELLS)] = True
        slabs.append((x * CELL, y * CELL, w * CELL, h * CELL))
print('PLATING', len(slabs), 'slabs')


def plate(x, y, w, h, base, near, gloss_near):
    """One plate: a seam round it, a worn edge inside the seam, a tone and a polish of its own."""
    c, d = at(x, y, w, h), inside(w, h)
    kind = r.uniform(0.08, 0.95) if FINE else r.random()
    own = near + r.gauss(0, 0.012 if FINE else 0.017) + (-0.10 if kind < 0.02 else -0.05 if kind < 0.08 else 0.035 if kind > 0.95 else 0)
    seam = np.clip(1.6 - d, 0, 1)
    height[c] = base + r.uniform(-0.05, 0.05) - 0.34 * seam
    tone[c] = own * (1 - 0.15 * seam)
    hue[c] = r.gauss(0, 0.5)
    polish[c] = np.clip(gloss_near + r.gauss(0, 0.022 if FINE else 0.07) + (0.10 if kind < 0.02 else 0), 0.13, 0.56) * (1 - 0.5 * seam)
    rim[c] = np.clip(1 - np.abs(d - 2.4), 0, 1) * 0.35


def works(x, y, w, h, base):
    """What is set on a plate now and then."""
    what = r.random() * (3 if FINE else 1)
    if min(w, h) < 26:
        return
    if what < 0.10:  # a lifted panel
        a, b = r.uniform(0.35, 0.7), r.uniform(0.35, 0.7)
        pw, ph = int(w * a), int(h * b)
        px, py = x + int((w - pw) * r.random()), y + int((h - ph) * r.random())
        shade[at(px - 3, py - 3, pw + 6, ph + 6)] += 0.13
        d = inside(pw, ph)
        c = at(px, py, pw, ph)
        height[c] = base + 0.5 * np.clip(d / 2.5, 0, 1)
        tone[c] *= r.uniform(0.95, 1.05)
        shade[c] = 0
        rim[c] = np.clip(1 - np.abs(d - 1.5), 0, 1) * 0.8
    elif what < 0.13:  # a sunk hatch
        s = r.choice((12, 14, 18))
        px, py = x + r.randint(5, max(5, w - s - 5)), y + r.randint(5, max(5, h - s - 5))
        if w > s + 10 and h > s + 10:
            d = inside(s, s, (4,) * 4)
            c = at(px, py, s, s)
            on = np.clip(d, 0, 1)
            height[c] = height[c] * (1 - on) + on * (base - 0.5 * np.clip(3 - np.abs(d - 3), 0, 1) - 0.1)
            tone[c] *= 1 - on * 0.20
            polish[c] = polish[c] * (1 - on) + on * 0.24
    elif what < 0.18:  # a vent: slits side by side
        n, long = r.randint(4, 8), int(min(w, h) * r.uniform(0.35, 0.6))
        px, py = x + r.randint(5, 12), y + r.randint(5, 12)
        upright = w >= h
        for i in range(n):
            q = i * 6
            if q + 12 > (w if upright else h) - 10:
                break
            c = at(px + q, py, 3, long) if upright else at(px, py + q, long, 3)
            height[c] = base - 0.65
            tone[c] *= 0.70
            polish[c] = 0.15
    elif what < 0.27:  # bolts along an edge
        for i in range(8, w - 8, 12):
            c = at(x + i, y + 6, 2, 2)
            height[c] = base + 0.35
            rim[c] = 0.7


def cut(x, y, w, h, base, near, gloss_near):
    """A box cut in two again and again, until it is a plate."""
    long, short = max(w, h), min(w, h)
    if long > 210 or (long > 40 and short > 11 and r.random() < (0.93 if long > 120 else 0.66)):
        share = r.choice((0.33, 0.4, 0.5, 0.5, 0.6, 0.67)) + r.uniform(-0.04, 0.04)
        group, shine_ = near + r.gauss(0, 0.012), gloss_near + r.gauss(0, 0.008 if FINE else 0.03)
        if (w >= h) == (r.random() < 0.60 or short < 34):  # (as often as not along its length: plates are longer than they are wide)
            a = min(w - 9, max(9, int(w * share)))
            cut(x, y, a, h, base, group, shine_)
            cut(x + a, y, w - a, h, base, near, gloss_near)
        else:
            a = min(h - 9, max(9, int(h * share)))
            cut(x, y, w, a, base, group, shine_)
            cut(x, y + a, w, h - a, base, near, gloss_near)
        return
    plate(x, y, w, h, base, near, gloss_near)
    works(x, y, w, h, base)


for x, y, w, h in slabs:
    bold = r.choice((0.06, 0.06, 0.06, 0.10, 0.10, 0.22) if FINE else (0.10, 0.10, 0.10, 0.10, 0.35, 0.35, 0.60, 1.0))  # most slabs only differ in how they are cut; a few stand out
    lift = 2.0 * bold * r.uniform(0.6, 1.0)
    near, gloss_near = 1 + r.gauss(0, 0.022), 0.36 + r.gauss(0, 0.012 if FINE else 0.05)
    cut(x, y, w, h, lift, near, gloss_near)
    corners = tuple(r.choice((0, 0, 0, 14, 24)) for _ in range(4)) if min(w, h) > 100 and bold > 0.3 else (0,) * 4
    c, d = at(x, y, w, h), inside(w, h, corners)
    gap = np.clip(1.4 + 1.6 * bold - d, 0, 1)  # the joint round a slab: dark and deep
    slope = np.clip((d - 3.0) / 4.0, 0, 1)
    height[c] = np.where(d < 7.5, lift * slope + (height[c] - lift) * slope, height[c]) * (1 - gap) - (0.35 + 0.35 * bold) * gap
    tone[c] *= 1 - (0.16 + 0.24 * bold) * gap
    polish[c] *= 1 - 0.55 * gap
    rim[c] = np.maximum(rim[c] * (d > 8), np.clip(1.5 - np.abs(d - 6.8), 0, 1) * (0.15 + 0.65 * bold))

# ---- years: dust that gathers beside whatever stands higher, clouds, scuffs, bare metal at the edges ----------------------------------
beside = np.clip(blur(height, 9) - height, 0, 1) * 0.6 + np.clip(blur(height, 26) - height, 0, 1) * 0.35
clouds = noise(300, 420) * 0.45 + noise(120, 150) * 0.33 + noise(44, 60) * 0.22
grain = noise(2, 2) * 0.55 + noise(5, 5) * 0.45
scuffs = np.clip((noise(3, 80) * 0.5 + noise(90, 3) * 0.5) * 2.4 - 1.45, 0, 1)
wear = np.clip(clouds * 1.7 + grain * 0.9 - 0.75, 0.1, 1) * rim

light = tone * (1 - 0.40 * beside) * (1 - np.clip(shade, 0, 0.3)) * (1 + 0.11 * (clouds - 0.5)) * (1 + 0.045 * (grain - 0.5)) * (1 - 0.05 * scuffs)
light = light * (1 + 0.16 * wear)
MEAN = 0.70  # a little darker than white paint, so that the sun has somewhere to go
light *= MEAN / light.mean()
warm = hue * 0.008 + (noise(260, 260) - 0.5) * 0.016 + beside * 0.02
colour = np.stack([light * (1 + warm), light * (1 + warm * 0.35), light * (1.012 - warm)], -1)

gloss = polish * (0.80 + 0.40 * clouds) * (1 - 0.45 * beside) * (0.94 + 0.12 * grain) + 0.16 * wear - 0.08 * scuffs
gloss = np.clip(gloss, 0.06, 0.62)

high = blur(height, 1) * 1.0 + 0.012 * grain
dx = (np.roll(high, -1, 1) - np.roll(high, 1, 1)) * 0.62
dy = (np.roll(high, -1, 0) - np.roll(high, 1, 0)) * 0.62
normal = np.stack([-dx, dy, np.ones_like(dx)], -1)
normal /= np.linalg.norm(normal, axis=-1, keepdims=True)
print('PLATING tone %.3f +- %.3f, gloss %.3f +- %.3f' % (light.mean(), light.std(), gloss.mean(), gloss.std()))


NAME = 'WAR_PLATING_FINE' if FINE else 'WAR_PLATING_HULL'
save(NAME, np.concatenate([colour, np.zeros((SIZE, SIZE, 1))], -1))
save(NAME + '_B', np.concatenate([normal * 0.5 + 0.5, gloss[..., None]], -1), True)
