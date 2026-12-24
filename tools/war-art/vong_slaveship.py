# Galactic War fork (GPL-3.0-or-later): the slaveship of the Yuuzhan Vong, grown and painted from nothing (coral.py).
#
# A great blood-red egg in four laps with a round mouth, that drags a sheaf of long pale spines and feels ahead with others.
from vong_kit import *

RENTS = [([(-60, -330, 200), (-20, -250, 240), (40, -210, 240)], (6, 20, 6)), ([(120, -60, 200), (90, 20, 220), (30, 70, 240)], (6, 22, 6)), ([(-170, -90, 120), (-190, 0, 100), (-150, 90, 140)], (6, 22, 6)),
         ([(230, -230, 20), (250, -140, 40), (240, -40, 0)], (6, 20, 6)), ([(0, -300, -200), (0, 0, -240), (0, 220, -200)], (14, 44, 16))]


def egg(p):
    y = p[:, 1] + 90
    t = y / np.where(y < 0, 400, 470)
    q = np.sqrt((p[:, 0] / 262) ** 2 + (p[:, 2] / 178) ** 2 + np.abs(t) ** 2.5 + 1e-9)
    d = (q - 1) * 178
    return d - 11 * noise(p, 130, 700) - 6 * noise(p, 54, 701) - 2.6 * noise(p, 24, 702)


def parts_of(p):
    d = egg(p)
    u = p[:, 1] + 640 + 26 * noise(p, 130, 703) + 9 * noise(p, 40, 704)
    a, lip = terrace(d, u, 190.0, 25.0)
    a = minus(a, limb(p, [(0, -560, 10), (0, -440, 10)], (74, 58), 0.85)[0] + 6 * noise(p, 30, 705), 30)  # the mouth
    b, tear, c = crust(p, a, laid(egg, RENTS), 15, 1.6)
    # behind, bare bone shows where the last lap ends
    core = np.maximum(d + 16, p[:, 1] - 352 + 0.0012 * (p[:, 0] ** 2 + p[:, 2] ** 2))
    core = minus(core, limb(p, [(0, -560, 10), (0, -390, 10), (0, -300, 10)], (60, 50, 30), 0.85)[0] + 5 * noise(p, 24, 706), 10)
    hem = 268 - 26 * np.cos(np.arctan2(p[:, 0], p[:, 2]) * 7) - p[:, 1] + 12 * noise(p, 40, 707)
    return both(b, -hem, 9), np.minimum(np.minimum(lip, tear), hem), np.minimum(c, core), core


def bare(p):
    a, _, c, _ = parts_of(p)
    return np.minimum(a, c)


def look(ship, p, n, shadow, full):
    a, lip, c, core = parts_of(p)
    r = coat(ship, p, n, shadow, full, a, lip, c, 1.9, C(0.70, 0.235, 0.215), dict(seed=710, hue=0.0, grain=(1, 0.4, 1), light=EMBER), dict(seed=720, glow=1.4), egg)
    if full:  # flesh at the foot of its laps, never black
        r = list(r)
        r[1] = np.maximum(r[1], C(0.060, 0.016, 0.016) * (0.4 + 0.6 * shadow)[:, None])
    tail = ((c <= a) & (p[:, 1] > 215)).astype(f32)
    b = shell(p, 60 + 0 * lip, shadow, full, 1.8, seed=730, hue=0.06, grain=(1, 0.3, 1))
    if not full:
        return np.where(tail > 0, b, r)
    return np.where(tail > 0, b[0], r[0]), np.where(tail[:, None] > 0, b[1] * C(1.0, 0.95, 0.78), r[1]), np.where(tail > 0, b[2], r[2]), r[3] * np.where(tail > 0, 0.25, 1)[:, None]


def sketch(key='SLAVESHIP'):
    s = Grown(key, __file__, 2048, 1.8, 13)
    s.spine = s.part(turned(np.stack([np.zeros(12), np.zeros(12), np.linspace(0, 400, 12)], 1), np.linspace(11, 8, 12), 8), thorn_skin(2.6, base=PALE * C(1, 0.95, 0.8), tip=BONE * C(1, 0.95, 0.8)), 0.8)
    t = np.linspace(0, math.pi, 7)
    s.bulb = s.part(turned(np.stack([0 * t, 0 * t, 20 - 26 * np.cos(t)], 1), 13 * np.sin(t) ** 0.8 + 0.05, 9), root_skin(1.8, base=C(0.30, 0.10, 0.09), tip=C(0.62, 0.34, 0.26), lit=0.3), 1.2)
    s.bare, s.lo, s.hi, s.cell, s.reach = bare, (-310, -540, -225), (310, 400, 225), 6.4, 80.0
    return s


def build(key='SLAVESHIP'):
    s = sketch(key)
    rng = s.rng
    for i, (x, y, k) in enumerate(((-70, -170, 1.3), (96, -250, 1.1), (30, -20, 1.5), (-120, 60, 1.2), (110, 130, 1.1))):
        q, n = s.top(x, y)
        s.basal(q, n, k)
    # the sheaf behind: spines that lie along the hull and run far past it
    def spine(q, n, ends, r, sides=8, num=14):
        way = unit(n * 0.4 + V3(0, np.sign(ends[1] - q[1]), 0))
        path = bezier([q - n * 26, q + n * 34 + way * 30, V3(ends[0] * 0.92 + q[0] * 0.08, (q[1] + ends[1]) / 2, ends[2] * 0.92), ends], num)
        path = path + noise(np.array(path, f32), 60, 740)[:, None] * V3(3, 0, 3)
        s.seat(q, n, r * 1.9)
        return path
    for i, a in enumerate(np.linspace(0, 2 * math.pi, 17)[:-1] + 0.17):
        x, z = math.sin(a), math.cos(a)
        y = (40, 190, 118)[i % 3]
        q, n = s.meet((x * 500, y, z * 400), (-x, 0, -z * 0.8))
        k = rng.uniform(0.92, 1.08)
        path = spine(q, n, V3(x * 262 * k, rng.uniform(720, 985), z * 170 * k), 13)
        s.bend(s.spine, path, 17 * (1 - np.linspace(0, 1, 14) ** 1.1) + 0.8, 7)
    for i in range(7):  # and out of the bone itself
        a = i * 2.4
        q, n = s.meet((math.sin(a) * 26 * math.sqrt(i) * 2, 700, math.cos(a) * 17 * math.sqrt(i) * 2), (0, -1, 0))
        path = spine(q, n, V3(q[0] * 1.2, rng.uniform(700, 900), q[2] * 1.2), 11)
        s.bend(s.spine, path, 11 * (1 - np.linspace(0, 1, 14) ** 1.5) + 0.8, 6)
    # the feelers ahead: each a pipe with a mouth, and what the ship fights with
    for i, a in enumerate((0.5, -0.6, 1.25, -1.3, 1.9, -1.9, 2.6, -2.5, 0.0, 3.14)):
        x, z = math.sin(a), math.cos(a)
        q, n = s.meet((x * 500, -150 - 30 * (i % 3), z * 400), (-x, 0, -z * 0.8))
        tip = V3(x * 275, (-790, -720, -640, -600, -700, -660, -610, -650, -590, -620)[i], z * 175)
        path = spine(q, n, tip, 13)
        s.bend(s.spine, path, np.interp(np.linspace(0, 1, 14), (0, 0.15, 0.5, 1), (20, 13.5, 9.5, 5.5)), 8)
        way = unit(path[-1] - path[-2])
        s.put(s.bulb, tip - way * 4, way, rng.uniform(0.85, 1.1), rng.uniform(0, 6))
        s.bone(f'BE_{i:02d}', tip + way * 44, way, (0, 0, 1))
    for x, z, k in ((-60, 30, 1.5), (64, 26, 1.5), (0, 62, 1.6), (-4, -48, 1.5), (-100, -20, 1.0), (104, -24, 1.0)):
        q, n = s.meet((x, 700, z), (0, -1, 0))
        s.drive(q, n, k)
    s.bone('DB_05', (0, 380, 0), (0, 1, 0), (0, 0, 1))
    s.bone('DB_Engines_B', (0, 392, 0), (0, 1, 0), (0, 0, 1))
    for a in np.linspace(0, 2 * math.pi, 13)[:-1]:  # teeth round the mouth
        q, n = s.meet((math.sin(a) * 72, -700, 10 + math.cos(a) * 62), (0, 1, 0))
        s.put(s.thorn, q + V3(0, 6, 0), unit(V3(-math.sin(a) * 0.55, -1, -math.cos(a) * 0.55)), rng.uniform(0.8, 1.15), rng.uniform(0, 6))
    return s.grow(s.cell, s.lo, s.hi, 17000)


if __name__ == '__main__':
    main(build, ['SLAVESHIP'])
