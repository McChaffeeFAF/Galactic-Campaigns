# Galactic War fork (GPL-3.0-or-later): the advanced scout of the Yuuzhan Vong, grown and painted from nothing (coral.py).
#
# A long red fish with webbed blades for fins: three great pairs, and rows of small ones down to its forked tail.
from vong_kit import *

#      root, middle, tip; radii
FINS = [((26, -66, -4), (92, -30, -16), (150, 34, -34), 34), ((26, -22, -2), (84, 20, -14), (134, 88, -30), 30), ((24, 26, 0), (68, 66, -10), (106, 126, -24), 25),
        ((18, 82, 2), (36, 100, 2), (58, 134, 2), 14), ((16, 116, 4), (32, 134, 5), (52, 166, 6), 13), ((14, 148, 4), (28, 166, 6), (45, 196, 8), 12), ((8, 186, 2), (18, 208, 4), (38, 250, 6), 13)]
BACK = [((0, 40, 26), (0, 62, 46), (0, 96, 72), 15), ((0, 84, 20), (0, 104, 40), (0, 136, 62), 14), ((0, 126, 14), (0, 146, 32), (0, 176, 52), 12), ((0, 166, 8), (0, 184, 22), (0, 212, 40), 10)]
RENTS = [([(16, -170, 60), (30, -120, 60), (20, -60, 60)], (3, 8, 3)), ([(-50, -30, 40), (-34, 20, 50), (-24, 70, 50)], (3, 8, 3)), ([(0, -130, -60), (3, -96, -60), (0, -60, -60)], (2, 8, 2)), ([(60, -120, 0), (62, -80, 4), (52, -40, 24)], (3, 7, 3))]


def trunk(p):
    d = limb(p, [(0, -206, 0), (0, -110, 4), (0, 10, 4), (0, 120, 2), (0, 216, 2)], (32, 52, 46, 27, 10), 0.86)[0]
    return d - 5 * noise(p, 44, 500) - 2.4 * noise(p, 18, 501)


def solid(p):
    d = trunk(p)
    q = p * C(1, 1, 1)
    q[:, 0] = np.abs(q[:, 0])
    web = np.full(len(p), 99.0, f32)
    for a, b, c, r in FINS:
        web = np.minimum(web, limb(q, [a, b, c], (r, r * 0.6, 5.5), 0.30)[0])
    s = p[:, [2, 1, 0]]
    for a, b, c, r in BACK:
        web = np.minimum(web, limb(s, [a[::-1], b[::-1], c[::-1]], (r, r * 0.6, 5.0), 0.34)[0])
    gape = ellipsoid(p, (0, -236, -8), (36, 30, 4.5))
    return minus(union(d, web, 12), gape, 5), web - d


def whole(p):
    return solid(p)[0]


def parts_of(p):
    d, web = solid(p)
    return (*crust(p, d, laid(whole, RENTS), 8), web)


def bare(p):
    a, _, c, _ = parts_of(p)
    return np.minimum(a, c)


def look(ship, p, n, shadow, full):
    a, lip, c, web = parts_of(p)
    r = coat(ship, p, n, shadow, full, a, lip, c, 0.95, C(0.80, 0.37, 0.31), dict(seed=510, hue=-0.03, grain=(1, 0.35, 1), light=EMBER), dict(seed=520, glow=1.4))
    # the fins: a web of raised veins over dark skin
    fin = smooth(web, 2, -24)
    _, split, _ = cells(p + 2 * noise(p, 12, 505)[:, None], 8, 506)
    vein = 1 - smooth(split, 0.02, 0.17)
    if not full:
        return r * (1 - 0.6 * fin) + 1.1 * vein * fin
    col = mix(np.broadcast_to(C(0.130, 0.056, 0.048), p.shape), C(0.34, 0.145, 0.105), vein) * (0.45 + 0.55 * shadow)[:, None]
    return r[0] * (1 - 0.6 * fin) + 1.1 * vein * fin, mix(r[1], col, fin * 0.85), r[2] + 0.12 * fin, r[3] * (1 - fin)[:, None]


def sketch(key='SCOUT'):
    s = Grown(key, __file__, 1024, 1.0, 11)
    s.scale = 0.5
    s.bare, s.lo, s.hi, s.cell, s.reach = bare, (-175, -262, -70), (175, 272, 98), 3.4, 36.0
    return s


def build(key='SCOUT'):
    s = sketch(key)
    for i, (x, y, k) in enumerate(((10, -148, 0.95), (-14, -62, 1.3), (12, 14, 1.0), (0, 40, 0.7))):
        q, n = s.top(x, y)
        s.basal(q, n, k)
    q, n = s.flank(1, -116, 2)
    s.basal(q, n, 1.0)
    for i, g in enumerate(pairs((-196, 8), (-140, 14), (56, 10))):
        s.gun(f'YKL_{i:02d}', *s.flank(*g), 0.85)
    for i, x in enumerate((-1, 1)):
        q, n = s.meet((x * 20, -400, 12), (0, 1, 0))
        s.gun(f'YKM_{i:02d}', q, n, 1.2)
    q, n = s.under(0, -96)
    s.bone('SPAWN_00', q, (0, 0, -1), (0, 1, 0))
    for x, k in ((-6, 0.42), (6, 0.42), (0, 0.5)):
        q, n = s.meet((x, 400, 4 + 6 * (x == 0)), (0, -1, 0))
        s.drive(q, n, k)
    s.bone('DB_Engines_B', (0, 228, 4), (0, 1, 0), (0, 0, 1))
    for x, y, k in ((-12, -178, 0.8), (14, -104, 0.9), (-6, -20, 1.0)):
        q, n = s.top(x, y)
        s.spike(q, n, n + V3(0, 1.1, 0), k)
    for x in (-1, 1):  # barbels at the mouth
        for y, z in ((-216, -10), (-190, -20)):
            q, n = s.flank(x, y, z)
            s.fan(q, n, x)
    return s.grow(s.cell, s.lo, s.hi, 9000)


if __name__ == '__main__':
    main(build, ['SCOUT'])
