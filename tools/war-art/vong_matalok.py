# Galactic War fork (GPL-3.0-or-later): the Matalok, a cruiser of the Yuuzhan Vong, grown and painted from nothing (coral.py).
#
# A lump of old, cratered coral: a long tapering nose, broad shoulders aft that end in thorns, torn open along its flanks.
from vong_kit import *

RENTS = [([(118, 70, 40), (70, 20, 55), (40, -40, 45), (52, -95, 8)], (6, 11, 9, 4)), ([(-110, 100, 40), (-60, 62, 62), (-20, 82, 80), (24, 128, 66)], (5, 10, 11, 4)),
         ([(-62, -10, 48), (-40, -62, 42), (-44, -120, 4)], (4, 9, 4)), ([(0, -150, 30), (12, -110, 44), (2, -78, 50)], (3, 6, 3)),
         ([(0, -120, -60), (6, 0, -70), (0, 130, -66)], (16, 30, 14))]


def solid(p):
    q = p * C(1, 1, 1)
    q[:, 0] = np.abs(q[:, 0])
    d = limb(p, [(0, -178, -10), (0, -60, 2), (0, 60, 22), (0, 176, -4)], (20, 40, 55, 56, 30), 0.86)[0]
    d = union(d, union(limb(q, [(10, 26, 6), (78, 66, 2), (122, 112, -22)], (56, 40, 13), 0.62)[0], limb(q, [(20, 120, 6), (70, 124, -4), (122, 116, -22)], (44, 32, 12), 0.5)[0], 24), 36)
    d = union(d, limb(p, [(0, -20, 34), (0, 60, 52), (0, 140, 30)], (22, 34, 16))[0], 24)
    d = minus(d, ellipsoid(p, (0, 214, 2), (56, 42, 38)), 10)  # hollow round the organs that move it
    return d - 10 * noise(p, 58, 3) - 5.5 * noise(p, 26, 4) - 2.0 * noise(p, 12, 5)


def parts_of(p):
    return crust(p, solid(p), laid(solid, RENTS), 11)


def bare(p):
    a, _, c = parts_of(p)
    return np.minimum(a, c)


def look(ship, p, n, shadow, full):
    a, lip, c = parts_of(p)
    return coat(ship, p, n, shadow, full, a, lip, c, 0.9, C(1.0, 0.95, 0.87), dict(seed=140, hue=-0.03, grain=(1, 0.7, 1)), dict(seed=160))


def sketch(key='MATALOK'):
    s = Grown(key, __file__, 2048, 0.9, 5)
    s.bare, s.lo, s.hi, s.cell, s.reach = bare, (-160, -225, -85), (160, 225, 110), 3.0, 34.0
    return s


def pock(s, tries):
    """Old craters of every size, wherever nothing else grows."""
    rng = s.rng
    for i in range(tries):
        y = rng.uniform(-196, 172)
        r = 4.5 + 9 * rng.random() ** 2
        x = rng.uniform(-1, 1)
        try:
            q, n = s.flank(np.sign(x), y, rng.uniform(-14, 22)) if i % 3 == 2 else s.top(x * (34 if y < -60 else 112), y)
        except ValueError:  # past the end of it
            continue
        if s.clear(q, r * 1.35):
            s.seat(q, n, r, 2)


def build(key='MATALOK'):
    s = sketch(key)
    rng = s.rng
    for i, (x, y, k) in enumerate(((10, -128, 0.7), (-34, -36, 0.95), (30, 34, 1.2), (-70, 40, 0.8), (84, 92, 1.0), (-22, 136, 0.9))):
        q, n = s.top(x, y)
        s.basal(q, n, k)
    # empty craters, old and worn
    for x, y, r in ((-12, -92, 15), (22, -70, 9), (0, 0, 13), (56, 58, 17), (-38, 78, 13), (-96, 84, 12), (26, 96, 10), (-10, 62, 9), (34, 124, 8), (-14, -160, 9), (44, 0, 8)):
        q, n = s.top(x, y)
        if s.clear(q, r * 1.3):
            s.seat(q, n, r, 2)
    for x, y, z, r in ((1, -110, 4, 11), (-1, -76, 0, 12), (1, -10, 0, 13), (-1, 10, 2, 9), (1, 140, 4, 12), (-1, 150, 8, 10)):
        q, n = s.flank(x, y, z)
        s.seat(q, n, r, 2)
    s.later = lambda: pock(s, 95)
    for i, g in enumerate(pairs((-138, 4), (-36, 6), (128, 14))):
        s.gun(f'YKL_{i:02d}', *s.flank(*g), 0.75)
    for i, (x, y) in enumerate(((-30, -104), (30, -98), (-62, 8), (64, 16), (-58, 110), (22, 150))):
        s.gun(f'YKM_{i:02d}', *s.top(x, y), 1.0)
    for i, x in enumerate((-1, 1)):
        s.gun(f'YKH_{i:02d}', *s.flank(x, -62, -8), 1.6)
    q, n = s.under(0, 20)
    s.bone('Docking_Bay_00', q, (0, 0, -1), (0, 1, 0))
    for x, z, k in ((-15, 4, 1.3), (16, 2, 1.25), (0, 20, 1.35), (0, -12, 1.0), (-28, -8, 0.7), (30, -9, 0.75)):
        q, n = s.meet((x, 330, z - 2), (0, -1, 0))
        s.drive(q, n, k)
    s.bone('DB_Engines_B', (0, 208, 0), (0, 1, 0), (0, 0, 1))
    # the thorns its shoulders end in, and some along the back
    for x in (-1, 1):
        for y, z, way, k in ((66, -14, (1.0, 0.3, -0.75), 1.5), (92, -24, (0.9, 0.55, -0.7), 2.0), (112, -26, (0.6, 0.9, -0.65), 1.7), (84, -4, (1.1, 0.4, -0.1), 1.1), (122, -20, (0.2, 1.2, -0.4), 1.2)):
            q, n = s.flank(x, y, z)
            s.spike(q, n, V3(way[0] * x, way[1], way[2]), k)
        q, n = s.flank(x, -118, -14)
        s.spike(q, n, n + V3(0, -0.3, -0.6), 1.2)
    for x, y, k in ((0, -52, 1.1), (4, 20, 1.3), (-6, 100, 1.5), (0, 164, 1.2), (-56, 60, 0.9), (72, 40, 0.9)):
        q, n = s.top(x, y)
        s.spike(q, n, n + V3(0, 0.9, 0), k)
    for x in (-1, 1):
        for y in (-84, 0, 32, 138):
            q, n = s.flank(x, y, -24 if y > 0 else -20)
            s.fan(q, n, x)
    s.later()
    return s.grow(s.cell, s.lo, s.hi, 14000)


if __name__ == '__main__':
    main(build, ['MATALOK'])
