# Galactic War fork (GPL-3.0-or-later): the Suuv Ban D'krid, a frigate of the Yuuzhan Vong, grown and painted from nothing (coral.py).
#
# A blunt, heavy hull of brown coral with a split bow, under thick pale plates whose faces are honeycombs.
from vong_kit import *

# pale plates: where (x, y, z: from there it is brought onto the hull), and how wide, long and thick
PLATES = [(34, -138, 70, 44, 52, 12), (-44, -120, 66, 40, 58, 12), (72, -120, -4, 26, 56, 32), (-76, -112, -12, 26, 54, 28), (0, -166, -48, 58, 34, 20), (-4, -44, 82, 32, 40, 10),
          (66, -30, 48, 26, 44, 20), (-74, -20, 44, 24, 46, 20), (28, 34, 84, 40, 34, 10), (-40, 58, 72, 34, 44, 12), (84, 46, 6, 20, 38, 28), (-88, 60, 0, 20, 36, 26), (0, 138, 44, 52, 48, 16), (62, 108, 24, 26, 36, 22)]

RENTS = [([(108, 30, 34), (60, 6, 60), (0, -10, 70), (-60, 14, 60), (-108, 20, 30)], (5, 8, 10, 8, 5)), ([(-20, 96, 66), (20, 84, 70), (80, 74, 40)], (5, 9, 5)), ([(0, -90, -70), (0, 60, -74)], (20, 32)), ([(4, -92, 74), (0, -140, 68)], (7, 4))]


def solid(p):
    q = (p - C(0, -2, 0)) / C(88, 188, 63)
    q = q * (1 + 0.16 * smooth(p[:, 1], 40, 190))[:, None]
    r = (np.abs(q) ** 3.0).sum(1) ** (1 / 3)
    d = (r - 1) * 62
    d = union(d, ellipsoid(p, (0, 20, -4), (112, 74, 44)), 30)
    split = limb(p, [(-120, -190, -14), (0, -150, -18), (120, -190, -12)], (9, 12, 9))[0]
    d = minus(d, split + 2 * noise(p, 20, 33), 9)
    d = minus(d, ellipsoid(p, (0, 200, -4), (56, 34, 26)), 9)  # hollow round the organs that move it
    return d - 7 * noise(p, 62, 30) - 3.5 * noise(p, 27, 31)


def plates(p, d):
    """The pale plates, as a swelling of the hull inside worn outlines."""
    lip = np.full(len(p), -99.0, f32)
    for x, y, z, w, l, t in PLATES:
        q = (p - C(x, y, z)) / C(w, l, 40)
        lip = np.maximum(lip, (1 - np.sqrt((np.abs(q) ** 2.4).sum(1))) * min(w, l))
    lip = lip + 11 * noise(p, 40, 34) + 2.5 * noise(p, 10, 35)
    return both(d - 5.5 * smooth(lip, -5, 12), -lip, 5), lip


def parts_of(p):
    d = solid(p)
    a, lip = plates(p, d)
    b, tear, c = crust(p, d, laid(solid, RENTS), 9)
    return a, lip, b, tear, c


def bare(p):
    a, _, b, _, c = parts_of(p)
    return np.minimum(np.minimum(a, b), c)


def comb(p, k=12.0):
    """Honeycomb: how deep a pit is at each place."""
    _, split, who = cells(p + 2 * noise(p, 14, 36)[:, None], k, 37, 0.9)
    return smooth(split, 0.06, 0.40), who


def look(ship, p, n, shadow, full):
    a, lip, b, tear, c = parts_of(p)
    pale = (a < b) & (a < c)
    brown = ~pale & (b < c)
    deep, who = comb(p)
    def plate(i):
        r = shell(p[i], lip[i] + 60, shadow[i], full, 0.9, seed=170, hue=0.26)
        pit = deep[i] * smooth(lip[i], 0, 6)
        if not full:
            return r * 0.6 - 3.0 * pit
        col = mix(r[1], r[1] * C(0.50, 0.46, 0.44), pit * 0.8)
        return r[0] * 0.6 - 3.0 * pit, mix(col, BONE, (1 - pit) * 0.42 * smooth(lip[i], 0, 8)), r[2], r[3] * 0
    out = surfaces(ship, p, shadow, full, (
        (pale, plate),
        (brown, lambda i: shell(p[i], tear[i], shadow[i], full, 0.9, seed=180, hue=-0.17, grain=(1, 1, 1))),
        (~pale & ~brown, lambda i: flesh(p[i], shadow[i], full, 0.9, seed=190, glow=1.3))))
    if not full:
        return seated(ship, p, out[0], False)
    out[1] = np.where(brown[:, None], out[1] * C(1.0, 0.86, 0.72), out[1])
    return seated(ship, p, *(out[0], True, *out[1:]))


def sketch(key='DKRID'):
    s = Grown(key, __file__, 2048, 0.9, 6)
    s.bare, s.lo, s.hi, s.cell, s.reach = bare, (-150, -222, -105), (150, 205, 120), 3.0, 34.0
    return s


def build(key='DKRID'):
    s = sketch(key)
    for i, (x, y, k) in enumerate(((0, -88, 0.95), (48, 0, 1.0), (-30, 8, 0.8), (-6, 92, 1.05), (-78, 20, 0.7))):
        q, n = s.top(x, y)
        s.basal(q, n, k)
    for x, y, z in ((1, 12, -2), (-1, -52, 2)):
        q, n = s.flank(x, y, z)
        s.basal(q, n, 1.15)
    for i, (x, y, z) in enumerate(((-1, -176, 20), (1, -176, 18), (-1, -70, 26), (1, -72, 24), (-1, 100, 20), (1, 88, -14), (-1, 124, -10))):
        s.gun(f'YKL_{i:02d}', *s.flank(x, y, z), 0.8)
    for i, (x, y) in enumerate(((-22, -156), (22, -100), (-50, -74), (60, -62), (-14, 40), (30, 78))):
        s.gun(f'YKM_{i:02d}', *s.top(x, y), 1.1)
    q, n = s.under(0, 0)
    s.bone('Docking_Bay_00', q, (0, 0, -1), (0, 1, 0))
    for x, z, k in ((-24, 0, 1.3), (24, -2, 1.25), (0, 14, 1.4), (0, -16, 1.1), (-42, -16, 0.8), (42, -18, 0.8)):
        q, n = s.meet((x, 330, z), (0, -1, 0))
        s.drive(q, n, k)
    for x in (-74, -52, -30, -10, 12, 32, 54, 76):  # fangs in the split of its bow
        for way in (-1, 1):
            try:
                q, n = s.meet((x + 5 * way, -158 + abs(x) * 0.10, -16), (0, 0, way))
            except ValueError:
                continue
            s.put(s.thorn, q + V3(0, 0, 3 * way), unit(V3(x * 0.002, -0.75, -way)), s.rng.uniform(0.6, 0.9), s.rng.uniform(0, 6))
    s.bone('DB_Engines_B', (0, 186, 0), (0, 1, 0), (0, 0, 1))
    for x in (-1, 1):  # great thorns, low and aft
        for y, z, way, k in ((4, -30, (1.0, 0.25, -0.75), 1.9), (36, -34, (0.95, 0.5, -0.8), 2.3), (68, -30, (0.8, 0.8, -0.7), 2.0), (100, -32, (0.6, 0.9, -0.7), 1.5), (114, -26, (0.4, 1.0, -0.6), 1.3)):
            q, n = s.flank(x, y, z)
            s.spike(q, n, V3(way[0] * x, way[1], way[2]), k)
        for y in (-60, 20, 84, 104):
            q, n = s.flank(x, y, -38)
            s.fan(q, n, x)
    for x, y, k in ((56, -164, 1.0), (-62, -160, 1.0), (6, 118, 1.5), (0, 144, 1.3), (-66, 92, 1.0), (62, 24, 1.0)):
        q, n = s.top(x, y)
        s.spike(q, n, n + V3(0, 0.9, 0), k)
    return s.grow(s.cell, s.lo, s.hi, 14000)


if __name__ == '__main__':
    main(build, ['DKRID'])
