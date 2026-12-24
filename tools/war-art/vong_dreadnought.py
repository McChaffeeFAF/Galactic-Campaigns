# Galactic War fork (GPL-3.0-or-later): the great dreadnought of the Yuuzhan Vong, grown and painted from nothing (coral.py).
#
# A mountain of black slag plates that still burns inside, on a paler belly that reaches out before it in a forked jaw.
from vong_kit import *

RENTS = [((40, -210, 240), 26, 40), ((-70, -120, 240), 30, 38), ((60, -20, 240), 34, 56), ((-90, 60, 240), 26, 34), ((20, 130, 240), 40, 32), ((96, 170, 240), 24, 40), ((-40, 250, 240), 24, 44), ((44, 330, 200), 16, 30),
         ((-130, -40, 200), 22, 44), ((140, 60, 200), 22, 36), ((-124, 170, 200), 20, 34), ((-20, -300, 200), 20, 32), ((110, -130, 200), 18, 40), ((-10, 40, 240), 14, 24), ((150, -40, 200), 15, 34), ((-64, -240, 200), 13, 28), ((-96, 280, 200), 14, 32), ((86, 270, 200), 13, 28), ((0, 410, 200), 12, 24)]

shape = lambda y, *k: sum(np.interp(y + d, [a for a, _ in k], [b for _, b in k]) for d in (-30, 0, 30)).astype(f32) / 3
wide = lambda y: shape(y, (-420, 20), (-380, 78), (-290, 134), (-150, 180), (0, 196), (150, 180), (300, 126), (420, 72), (530, 8))
high = lambda y: shape(y, (-420, 16), (-380, 62), (-290, 124), (-150, 178), (0, 200), (150, 180), (300, 124), (420, 70), (530, 10))


def parts_of(p):
    """The slag above, with the way to its plates' lips and to its rents, what burns under it, and the belly."""
    y = p[:, 1]
    w, h = wide(y), high(y)
    z = p[:, 2] + 18 - 0.02 * y
    lo = np.where(z > 0, h, h * 0.42)
    a, b = p[:, 0] / w, z / lo
    q = np.sqrt(a * a + b * b + 1e-9)
    u = q / np.sqrt((a / w) ** 2 + (b / lo) ** 2 + 1e-12)
    d = (q - 1) * u * 0.88
    v = np.arctan2(p[:, 0], z) / (2 * math.pi)
    o = p * C(1, 1, 1)
    o[:, 0] = np.abs(o[:, 0])
    # its bow runs out into a flat fork, under the same plates
    jaw = limb(o, [(66, -190, -20), (112, -370, -58), (104, -480, -64), (76, -575, -56)], (112, 74, 40, 7), 0.58)[0]
    d = union(both(d, -376 - y, 30), jaw, 44)
    lumps = 9 * noise(p, 90, 60) + 6 * noise(p, 40, 61) + 3 * noise(p, 18, 62)
    warp = 16 * noise(p, 100, 63)
    slag, lip = scales(d - lumps, y + 500 + warp + 34 * np.cos(v * 2 * math.pi), v * 10 + 0.02 * warp, 74.0, 23.0, 0.6)
    # there they lap straight across it
    fore = smooth(y, -300, -372)
    lapped, edge = terrace(d - lumps, 800 + y + warp + 0.35 * o[:, 0], 62.0, 15.0 - 12 * smooth(y, -440, -540))
    slag, lip = slag + (lapped - slag) * fore, np.where(fore > 0.5, edge, lip)
    tear = np.full(len(p), 200.0, f32)
    for c, rx, ry in RENTS:
        k = np.sqrt(((p[:, 0] - c[0]) / rx) ** 2 + ((y - c[1]) / ry) ** 2)
        tear = np.minimum(tear, np.where(z > 0, (k - 1) * min(rx, ry), 200))
    tear = tear + 19 * noise(p, 38, 64) + 9 * noise(p, 15, 65)
    hem = (0.29 + 0.14 * smooth(y, -190, -320) - np.abs(v)) * 6.28 * 120 + 14 * noise(p, 60, 66)
    slag = both(both(slag, -tear, 6), -hem, 9)
    ends = np.maximum(-640 - y, y - 512) + 12 * noise(p, 40, 70)
    slag = both(slag, ends, 9)
    fire = both(d - lumps + 17, ends + 14, 9)
    # the belly, and the jaw that forks from it
    belly = ellipsoid(p, (0, -60, -58), (128, 330, 84))
    belly = union(belly, jaw + 7, 40)
    belly = belly - 11 * noise(p, 70, 67) - 6 * noise(p, 28, 68) - 3 * noise(p, 12, 69)
    return slag, np.minimum(lip, np.minimum(tear, hem)), tear, fire, belly


def bare(p):
    a, _, _, b, c = parts_of(p)
    return np.minimum(np.minimum(a, b), c)


def look(ship, p, n, shadow, full):
    slag, lip, tear, fire, belly = parts_of(p)
    top = (slag <= fire) & (slag <= belly)
    hot = ~top & (fire <= belly) & (tear < 6)
    under = ~top & ~hot
    def burn(i):
        q = p[i]
        w = noise(q, 26, 220) * 7
        _, s1, _ = cells(q + w[:, None], 24, 221)
        _, s2, _ = cells(q + w[:, None], 10, 222)
        vein = np.maximum(1 - smooth(s1, 0.02, 0.20), 0.6 * (1 - smooth(s2, 0.02, 0.16)))
        rel = -3.5 * vein + 1.5 * fbm(q, 9, 223, 3)
        if not full:
            return rel
        heat = np.clip(vein * 1.0 + 0.20 * smooth(noise(q, 30, 224), -0.2, 0.6), 0, 1)
        lit = heat[:, None] ** 1.3 * C(1.0, 0.30, 0.05) + (np.clip(vein - 0.7, 0, 1) * 1.2)[:, None] * C(0.6, 0.45, 0.12)
        return rel, mix(np.broadcast_to(C(0.055, 0.030, 0.026), q.shape), C(0.22, 0.06, 0.03), vein), 0.05 + 0 * w, lit
    out = surfaces(ship, p, shadow, full, (
        (top, lambda i: shell(p[i], lip[i], shadow[i], full, 1.5, seed=230, hue=-0.30, grain=(1, 0.5, 1), light=EMBER, steep=0.9 * smooth(p[i, 1], 250, 380))),
        (hot, burn),
        (under, lambda i: shell(p[i], 60 + 0 * lip[i], shadow[i], full, 1.5, seed=240, hue=-0.04, grain=(1, 0.6, 1)))))
    if not full:
        return seated(ship, p, out[0], False, k=1.5)
    slagged = under * np.maximum(smooth(n[:, 2] + 0.5 * noise(p, 40, 226), -0.35, 0.25), smooth(p[:, 1], -60, -420) * 0.4) * smooth(p[:, 1] + 40 * noise(p, 60, 225), -40, -190)
    out[1] = out[1] * (1 - 0.62 * slagged)[:, None]
    # scorched round the rents
    char = top * smooth(tear, 34, 2)
    out[1] = np.where(top[:, None], out[1] * C(0.62, 0.60, 0.62), out[1])
    out[1] = out[1] * (1 - 0.72 * char)[:, None]
    out[3] = out[3] + (top * smooth(tear, 9, 0) * smooth(fire, 13, 0) * 0.5)[:, None] * EMBER
    return seated(ship, p, *(out[0], True, *out[1:]), k=1.5)


def sketch(key='DREADNOUGHT'):
    s = Grown(key, __file__, 2048, 1.5, 8)
    s.bare, s.lo, s.hi, s.cell, s.reach = bare, (-250, -610, -180), (250, 560, 240), 6.0, 70.0
    return s


def build(key='DREADNOUGHT'):
    s = sketch(key)
    for i, (x, y, z, k) in enumerate(((1, -330, -70, 1.0), (-1, -300, -66, 1.2), (1, -120, -92, 1.2), (-1, -60, -90, 1.3), (1, 60, -86, 1.1), (-1, 120, -80, 1.0))):
        q, n = s.flank(x, y, z)
        s.basal(q, n, k)
    for c, rx, ry in RENTS:
        s.lamp('CRACK', s.top(c[0], c[1])[0], min(rx, ry))
    for i, (x, y) in enumerate(((0, -250), (-60, -200), (84, -70), (-34, -40), (-140, 20), (110, 20), (60, 190), (-70, 200), (0, 390))):
        s.gun(f'YKL_{i:02d}', *s.top(x, y), 0.9)
    for i, g in enumerate(pairs((-280, 6), (-170, 10), (-60, 14), (110, 14), (230, 10))):
        s.gun(f'YKM_{i:02d}', *s.flank(*g), 1.2)
    for i, g in enumerate(pairs((-220, 60), (10, 80), (160, 60))):
        s.gun(f'YKH_{i:02d}', *s.flank(*g), 1.6)
    for i, x in enumerate((-1, 1)):  # the two that the jaw carries
        q, n = s.top(x * 104, -440)
        s.gun(f'YKH_{6 + i:02d}', q, n, 1.7, (0, -1.6, 0))
    for i, g in enumerate(pairs((-130, 100), (-20, 130), (80, 120), (290, 50))):
        s.gun(f'RS_{i:02d}', *s.flank(*g), 1.1)
    for i, y in enumerate((-210, -90, 30, 150)):
        q, n = s.under(0, y)
        s.bone(f'Docking_Bay_{i:02d}', q, (0, 0, -1), (0, 1, 0))
    for x, y, k in ((0, 250, 1.6), (-50, 220, 1.4), (50, 224, 1.4), (-24, 300, 1.2), (28, 296, 1.2), (0, 350, 1.0)):
        q, n = s.under(x, y)
        s.drive(q, n, k)
    s.bone('DB_Engines_L', (0, 300, -60), (0, 1, 0), (0, 0, 1))
    for y in (-330, -240, -150, -60, 40, 130, 220, 310):
        for x in (-0.42, 0.05, 0.46):
            q, n = s.top(x * float(wide(np.array([y]))[0]) + s.rng.uniform(-8, 8), y + s.rng.uniform(-14, 14))
            size = s.rng.uniform(1.0, 1.7)
            if parts_of(np.array([q], f32))[2][0] < 20:  # nothing grows out of the fire
                continue
            s.spike(q, n, n + V3(0, 1.2, 0), size)
    for x, y, r in ((-40, 300, 17), (52, 340, 21), (-62, 366, 15), (6, 440, 16), (70, 250, 14), (-96, 236, 18), (30, 402, 11), (-30, 418, 12), (-120, -330, 13), (96, -350, 15), (60, -290, 12)):
        q, n = s.top(x, y)  # old craters fore and aft
        if s.clear(q, r * 1.3) and parts_of(np.array([q], f32))[2][0] > 24:
            s.seat(q, n, r, 2)
    for x in (-1, 1):  # claws under the belly
        for y, k in ((-110, 1.3), (-60, 1.6), (-10, 1.8), (40, 1.8), (90, 1.7), (140, 1.5), (190, 1.2)):
            q, n = s.under(x * 74, y)
            s.spike(q, n, V3(x * 0.5, 1.0, -0.9), k)
        for y in (-200, -110, 0, 90, 180, 260):
            q, n = s.flank(x, y, -64)
            s.fan(q, n, x)
    return s.grow(s.cell, s.lo, s.hi, 24000)


if __name__ == '__main__':
    main(build, ['DREADNOUGHT'])
