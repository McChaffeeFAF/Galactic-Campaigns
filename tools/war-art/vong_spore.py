# Galactic War fork (GPL-3.0-or-later): the Spore Ship of the Yuuzhan Vong, grown and painted from nothing (coral.py).
#
# A broad crab's back in three laps, with sacs of spores along its brow and beneath it, on rows of heavy claws.
from vong_kit import *


def solid(p):
    y = p[:, 1]
    w = shape(y, (-235, 60), (-200, 120), (-120, 172), (-20, 168), (80, 118), (170, 58), (240, 20))
    h = shape(y, (-235, 26), (-200, 52), (-110, 82), (-10, 90), (90, 70), (170, 44), (240, 14))
    z = p[:, 2] + 12 - 14 * smooth(y, 60, 240)
    lo = np.where(z > 0, h, h * 0.42)
    a, b = p[:, 0] / w, z / lo
    q = np.sqrt(a * a + b * b + 1e-9)
    d = (q - 1) * q / np.sqrt((a / w) ** 2 + (b / lo) ** 2 + 1e-12) * 0.9
    return both(d, np.maximum(-226 - y, y - 226), 12)


def shape(y, *k):
    return sum(np.interp(y + d, [a for a, _ in k], [b for _, b in k]) for d in (-22, 0, 22)).astype(f32) / 3


def base(p):
    return solid(p) - 5 * noise(p, 70, 400) - 2.5 * noise(p, 28, 401)


def parts_of(p):
    d = base(p)
    u = p[:, 1] + 232 + 0.0016 * p[:, 0] ** 2 + 7 * noise(p, 60, 402)
    up = smooth(p[:, 2], -26, -6)
    a, lip = terrace(d, u, 122.0, 17.0 * up)
    rim = p[:, 2] + 30 + 5 * noise(p, 40, 403) + 8 * smooth(p[:, 1], 100, -200)  # open beneath
    return both(a, -rim * 0.9, 7), np.minimum(lip, rim + 14), union(d + 13, ellipsoid(p, (0, -34, -36), (112, 150, 34)), 16) + 3 * noise(p, 25, 404)


def bare(p):
    a, _, c = parts_of(p)
    return np.minimum(a, c)


def look(ship, p, n, shadow, full):
    a, lip, c = parts_of(p)
    r = coat(ship, p, n, shadow, full, a, lip, c, 1.1, C(0.92, 0.90, 0.70), dict(seed=410, hue=-0.04, grain=(1, 0.5, 1)), dict(seed=420, light=SICK, glow=1.1), base)
    # under each lap, a comb of little ribs
    comb = np.abs(np.sin(p[:, 0] * math.pi / 8.5)) ** 0.6 * smooth(lip, 66, 108) * smooth(p[:, 2], 0, 14) * (a < c)
    if not full:
        return r + 4.2 * comb
    return r[0] + 4.2 * comb, r[1] * (1 - 0.55 * smooth(lip, 94, 110) * smooth(p[:, 2], 0, 14) * (1 - comb) * (a < c))[:, None], r[2], r[3]


def sketch(key='SPORE'):
    s = Grown(key, __file__, 1024, 1.2, 10)
    s.scale = 0.27
    s.sac = s.part(dome(13, 15, 12), organ_skin(1.0, light=SICK, dark=C(0.11, 0.24, 0.025), hot=1.9), 1.1)
    t = np.linspace(0.25, math.pi, 10)
    s.bag = s.part(turned(np.stack([0 * t, 0 * t, 11 - 15 * np.cos(t)], 1), 14 * np.sin(t) + 0.05, 12), organ_skin(1.0, light=SICK, dark=C(0.11, 0.24, 0.025), hot=1.6), 1.1)
    s.leg = s.part(turned(np.stack([np.zeros(10), np.zeros(10), np.linspace(0, 150, 10)], 1), np.linspace(15, 2, 10), 8), thorn_skin(2.4, base=MID * C(0.92, 0.90, 0.72), tip=PALE * C(0.95, 0.88, 0.70)), 1.0)
    s.bare, s.lo, s.hi, s.cell, s.reach = bare, (-215, -262, -85), (215, 262, 125), 4.2, 44.0
    return s


def build(key='SPORE'):
    s = sketch(key)
    rng = s.rng
    for i, (x, y, k) in enumerate(((-86, -128, 1.0), (52, -30, 1.2), (-44, 74, 1.0))):
        q, n = s.top(x, y)
        s.basal(q, n, k)
    for x, y, k in ((74, -140, 1.3), (-70, -34, 1.5), (30, 96, 1.0), (-8, -120, 0.9)):  # sacs in craters
        q, n = s.top(x, y)
        s.put(s.sac, q - n * 9 * k, n, k * 1.1, rng.uniform(0, 6))
        s.seat(q, n, 17 * k, 1)
        s.lamp('SAC', q + n * 4, 13 * k)
    for x in np.linspace(-1, 1, 10):  # and a row along the brow
        q, n = s.meet((x * 118, -400, -4 - 8 * abs(x)), (0, 1, 0))
        s.lamp('SAC', q + n * 5, 12)
        s.put(s.sac, q - n * 4, unit(n + V3(0, 0, -0.15)), rng.uniform(0.75, 1.15), rng.uniform(0, 6))
    for x, y, k in ((-52, -104, 1.7), (44, -112, 1.5), (0, -66, 1.9), (-58, -40, 1.6), (58, -44, 1.7), (-26, 4, 1.8), (32, 12, 1.6), (-4, 54, 1.5), (0, -140, 1.2), (-52, 34, 1.1), (56, 38, 1.0)):
        q, n = s.under(x, y)
        s.put(s.bag, q - n * 2, n, (k * 1.1, k * 1.1, k * 1.0), rng.uniform(0, 6))
    for i, x in enumerate((-1, 1)):
        q, n = s.meet((x * 40, -400, 14), (0, 1, 0))
        s.gun(f'SL_{i:02d}', q, n, 1.5)
    for x, z, k in ((0, 8, 1.3), (-20, 0, 1.0), (21, 1, 1.0), (0, -8, 0.8)):
        q, n = s.meet((x, 400, z), (0, -1, 0))
        s.drive(q, n, k)
    s.bone('DB_Engines_B', (0, 240, 4), (0, 1, 0), (0, 0, 1))
    for x in (-1, 1):  # its claws
        for y, k in ((-110, 2.7), (-56, 2.5), (0, 2.2), (54, 1.8), (104, 1.4), (150, 1.1)):
            q, n = s.flank(x, y, -10)
            k = k / 2.7
            path = bezier([q - n * 14, q + V3(x * 34, 4, 12) * k, q + V3(x * 74, 26, -6) * k, q + V3(x * 88, 70, -74) * k], 11)
            s.bend(s.leg, path, np.interp(np.linspace(0, 1, 11), (0, 0.35, 0.5, 0.75, 1), (19, 14, 16, 9, 0.6)) * k, 8)
            s.seat(q, n, 20 * k)
    q, n = s.meet((0, 400, 14), (0, -1, 0))
    s.put(s.thorn, q - V3(0, 10, 0), (0, 1, 0.45), 2.4)  # the horn of its tail
    for x, y, k in ((0, 128, 1.5), (0, 176, 1.3), (-110, -70, 1.0), (112, -60, 1.0)):
        q, n = s.top(x, y)
        s.spike(q, n, n + V3(0, 1.1, 0), k)
    return s.grow(s.cell, s.lo, s.hi, 7000)


if __name__ == '__main__':
    main(build, ['SPORE'])
