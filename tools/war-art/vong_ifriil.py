# Galactic War fork (GPL-3.0-or-later): the I'Friil Ma-Nat, a corvette of the Yuuzhan Vong, grown and painted from nothing (coral.py).
#
# A squat slug under smooth pale scutes: a beak before, petals behind round its drive, and one long lance of a spine beside it.
from vong_kit import *

#          where (x, y, z), and how wide, long
SCUTES = [(0, -168, 40, 44, 60), (66, -20, 50, 34, 52), (-64, 48, 52, 36, 54), (58, 118, 36, 34, 48), (2, 46, 80, 26, 44), (-20, 150, 56, 34, 44)]
RENTS = [([(30, -100, 80), (-10, -70, 80), (-40, -20, 80)], (3, 9, 3)), ([(20, 30, 80), (34, 70, 70), (20, 130, 70)], (3, 9, 3)), ([(-6, -70, -80), (8, 0, -80), (0, 70, -80)], (3, 8, 3))]


def solid(p):
    q = p * C(1, 1, 1)
    q[:, 0] = np.abs(q[:, 0])
    d = limb(p, [(0, -176, -8), (0, -80, 0), (0, 40, 2), (0, 140, 0)], (28, 62, 76, 58), 0.80)[0]
    d = union(d, ellipsoid(p, (0, 60, -6), (96, 92, 50)), 20)
    # petals round the drive
    for x, y, z, tx, tz in ((62, 130, 12, 74, 22), (40, 130, 44, 44, 64), (50, 134, -30, 60, -44)):
        d = union(d, limb(q, [(x * 0.7, y - 30, z * 0.7), (x, y + 20, z), (tx * 1.05, y + 84, tz * 1.05)], (24, 14, 0.5), 0.7)[0], 10)
    d = minus(d, ellipsoid(p, (0, 200, 0), (40, 34, 26)), 9)
    # the beak
    d = union(d, limb(p, [(0, -150, 14), (0, -196, 6), (0, -226, -10)], (34, 20, 3), 0.7)[0], 14)
    return d - 5 * noise(p, 56, 600) - 2.6 * noise(p, 24, 601) - 1.2 * noise(p, 11, 602)


def parts_of(p):
    d = solid(p)
    lip = np.full(len(p), -99.0, f32)
    for x, y, z, w, l in SCUTES:
        q = (p - C(x, y, z)) / C(w, l, 40)
        lip = np.maximum(lip, (1 - np.sqrt((np.abs(q) ** 2.2).sum(1))) * min(w, l))
    lip = lip + 5 * noise(p, 34, 603)
    b, tear, c = crust(p, d, laid(solid, RENTS), 9)
    return both(d - 4 * smooth(lip, -5, 10), -lip, 5), lip, b, tear, c


def bare(p):
    a, _, b, _, c = parts_of(p)
    return np.minimum(np.minimum(a, b), c)


def look(ship, p, n, shadow, full):
    a, lip, b, tear, c = parts_of(p)
    pale, rough = (a < b) & (a < c), (b <= a) & (b < c)
    def scute(i):  # smooth and close-grained, like old horn
        r = shell(p[i], lip[i] + 4, shadow[i], full, 1.0, seed=610, hue=0.05)
        _, s1, _ = cells(p[i], 6.5, 612)
        net_ = 1 - smooth(s1, 0.02, 0.2)
        if not full:
            return r * 0.45 - 0.7 * net_
        return r[0] * 0.45 - 0.7 * net_, r[1] * (1.12 - 0.35 * net_)[:, None], r[2] + 0.08, 0 * r[3]
    out = surfaces(ship, p, shadow, full, (
        (pale, scute),
        (rough, lambda i: shell(p[i], tear[i], shadow[i], full, 1.1, seed=620, hue=-0.10, grain=(1, 0.8, 1))),
        (~pale & ~rough, lambda i: flesh(p[i], shadow[i], full, 1.0, seed=630, glow=1.3))))
    if not full:
        return seated(ship, p, out[0], False)
    out[1] = np.where(rough[:, None], out[1] * C(1.0, 0.89, 0.76), out[1])
    return seated(ship, p, *(out[0], True, *out[1:]))


def sketch(key='IFRIIL'):
    s = Grown(key, __file__, 1024, 1.25, 12)
    s.scale = 0.25
    s.pink = s.part(mouth(7.0, 34, 0.30, 12), root_skin(1.2, base=C(0.40, 0.12, 0.12), tip=C(0.80, 0.42, 0.38), light=C(1.0, 0.35, 0.25), lit=0.5), 0.5)
    s.bare, s.lo, s.hi, s.cell, s.reach = bare, (-125, -240, -80), (125, 226, 100), 3.6, 36.0
    return s


def build(key='IFRIIL'):
    s = sketch(key)
    for i, (x, y, k) in enumerate(((-34, -52, 1.1), (30, 32, 1.0), (-8, 100, 0.9))):
        q, n = s.top(x, y)
        s.basal(q, n, k)
    q, n = s.flank(1, 56, 0)
    s.basal(q, n, 1.1)
    # three soft muzzles under the beak
    for i, (x, z, k) in enumerate(((-13, -20, 1.0), (13, -20, 1.0), (0, -30, 1.15))):
        q, n = s.meet((x, -400, z), (0, 1, 0))
        way = unit(V3(x * 0.012, -1, -0.10))
        s.put(s.pink, q - way * 6, way, k, i * 2.0)
        s.bone(f'YKL_{i:02d}', q + way * 28 * k, way, (0, 0, 1))
    for i, (x, y) in enumerate(((22, -126), (-20, 4), (52, 76), (-52, 104))):
        s.gun(f'YKL_{i + 3:02d}', *s.top(x, y), 1.0)
    for x, z, k in ((0, 2, 1.35), (-19, 11, 1.0), (19, 12, 1.0), (-14, -12, 0.9), (15, -11, 0.9)):
        q, n = s.meet((x, 400, z), (0, -1, 0))
        s.drive(q, n, k)
    s.bone('DB_Engines_B', (0, 206, 0), (0, 1, 0), (0, 0, 1))
    # the lance beside it
    q, n = s.flank(-1, -86, 2)
    way = unit(V3(-0.16, -1, 0.02))
    path = [q + V3(14, 0, 0) + way * t for t in np.linspace(-16, 226, 14)]
    s.bend(s.thorn, path, np.interp(np.linspace(0, 1, 14), (0, 0.10, 0.16, 0.3, 1), (15, 15, 11, 9, 0.6)), 9)
    s.seat(q + way * 8, n, 19)
    for x, y, z, k in ((1, 0, -24, 1.3), (1, 90, -28, 1.4), (-1, 70, -26, 1.3), (-1, 120, -20, 1.0)):
        q, n = s.flank(x, y, z)
        s.spike(q, n, n + V3(0, 0.6, -0.5), k)
    for x, y, k in ((0, -96, 1.0), (0, 60, 1.2), (-40, -120, 0.8)):
        q, n = s.top(x, y)
        s.spike(q, n, n + V3(0, 1.0, 0), k)
    for x in (-1, 1):
        for y in (-96, 30):
            q, n = s.flank(x, y, -30)
            s.fan(q, n, x)
    return s.grow(s.cell, s.lo, s.hi, 6500)


if __name__ == '__main__':
    main(build, ['IFRIIL'])
