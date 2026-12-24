# Galactic War fork (GPL-3.0-or-later): the small craft of the Yuuzhan Vong, grown and painted from nothing (coral.py): the
# coralskipper, the coral bomber and the slayer. Scores of them fly at once, so each is a few hundred faces under a small sheet.
from vong_kit import *

OCHRE, EMBERS, PLUM = C(1.10, 0.74, 0.40), C(1.05, 0.42, 0.26), C(0.90, 0.72, 1.02)


def skipper(p, broad=0.0):
    """A wedge of coral: a narrow nose, a swollen belly aft, a curved fin along each flank."""
    q = p * C(1, 1, 1)
    q[:, 0] = np.abs(q[:, 0])
    d = limb(p, [(0, -140, -6), (0, -60, 0), (0, 40, 6), (0, 112, 4)], (18, 31, 53, 40), 0.80)[0]
    d = union(d, limb(p, [(0, 80, 18), (0, 130, 20), (0, 164, 12)], (36, 27, 15), 0.7)[0], 18)
    if broad:  # the bomber's shoulders
        d = union(d, limb(q, [(34, 20, 2), (66, 66, -2), (58, 118, -8)], (24, 26, 13), 0.7)[0], 16)
    fin = limb(q, [(30, -72, 8), (62 + broad, -14, 20), (76 + broad, 52, 14), (58 + broad, 112, -10)], (3, 8, 9, 3), 0.62)[0]
    d = union(d, fin, 6)
    d = minus(d, ellipsoid(p, (0, 158, -22), (31, 36, 24)), 6)
    return d - 4.5 * noise(p, 40, 800) - 2.4 * noise(p, 18, 801)


def bomber(p):
    return skipper(p, 9.0)


def slayer(p):
    """A swept drop between two arms that reach ahead."""
    q = p * C(1, 1, 1)
    q[:, 0] = np.abs(q[:, 0])
    d = limb(p, [(0, -132, 2), (0, -60, 16), (0, 40, 14), (0, 160, 2)], (22, 60, 48, 15), 0.72)[0]
    d = union(d, limb(p, [(0, -84, 40), (0, 10, 60), (0, 120, 26)], (5, 9, 4))[0], 14)  # its spine
    d = union(d, limb(q, [(30, 40, 0), (128, 46, 2), (136, -36, -4), (112, -152, -6)], (54, 44, 35, 12), 0.74)[0], 24)
    d = union(d, limb(q, [(156, 74, 4), (166, 6, 2), (140, -96, -3)], (3, 8, 3))[0], 9)
    d = minus(d, ellipsoid(q, (92, 92, 0), (24, 22, 17)), 6)
    return d - 5 * noise(p, 44, 810) - 2.4 * noise(p, 18, 811)


#       the shape, the glass: (where, how large), its tints from the nose aft, the scale it is written at, its box
KINDS = {
    'SKIPPER': dict(f=skipper, glass=((0, -4, 38), (27, 40, 22)), nose=(OCHRE, -150, -60), tint=PLUM, scale=0.1, box=((-92, -176, -56), (92, 192, 70))),
    'BOMBER': dict(f=bomber, glass=((0, -4, 38), (27, 40, 22)), nose=(EMBERS, -150, -60), tint=C(0.72, 0.74, 0.96), scale=0.1, box=((-104, -176, -56), (104, 192, 70))),
    'SLAYER': dict(f=slayer, glass=((124, 8, 26), (26, 44, 22)), nose=(EMBERS, -168, -112), tint=C(0.98, 0.95, 0.88), scale=0.124, box=((-190, -186, -60), (190, 196, 80))),
}
KIND = KINDS['SKIPPER']


def pod_skin(p, s, a, full):
    """A seed: pale skin over something red, with dark veins."""
    _, split, _ = cells(p + 2 * noise(p, 9, 830)[:, None], 13, 831)
    vein = 1 - smooth(split, 0.03, 0.16)
    soft = fbm(p, 9, 832, 3)
    if not full:
        return 1.1 * vein + 0.8 * soft
    col = mix(np.broadcast_to(C(0.56, 0.31, 0.27), p.shape), C(0.42, 0.13, 0.12), smooth(soft + 0.6 * (s - 0.5), -0.2, 0.5))
    return 1.1 * vein + 0.8 * soft, mix(col, C(0.09, 0.025, 0.035), vein * 0.85), 0.22 + 0 * s, (np.clip(soft, 0, 1) * (1 - vein) * 0.12)[:, None] * C(1.0, 0.22, 0.16)


def bare(p):
    return KIND['f'](p)


def look(ship, p, n, shadow, full):
    d = 60 + 0 * p[:, 0]
    r = shell(p, d, shadow, full, 1.5, seed=820, hue=0.0, grain=(1, 0.4, 1))
    c, size = KIND['glass']
    q = p * C(1, 1, 1)
    if c[0]:
        q[:, 0] = np.abs(q[:, 0])
    pane = ellipsoid(q, c, size)
    in_ = smooth(pane, 1.5, -1.5) * (n[:, 2] > 0.05)
    _, split, _ = cells(p, 19, 822)
    web = np.maximum(1 - smooth(split, 0.05, 0.16), smooth(pane, -5, -1))
    rel = (r[0] if full else r) * (1 - in_) + in_ * 2.2 * web
    if not full:
        return seated(ship, p, rel, False, k=2.0)
    tip, a, b = KIND['nose']
    warm = smooth(p[:, 1] + 24 * noise(p, 40, 823), b, a)
    col = r[1] * 1.12 * mix(np.broadcast_to(KIND['tint'], p.shape), tip, warm)
    fin = smooth(KIND['f'](p + n * 9), 10.5, 13.0)  # what stands out from the hull is worn to horn
    col = mix(col, (C(0.44, 0.25, 0.12) if KIND is not KINDS['SLAYER'] else BONE * 0.8) * (0.4 + 0.6 * shadow)[:, None], fin * (1 - warm) * 0.65)
    col = mix(col, mix(np.broadcast_to(C(0.012, 0.010, 0.020), p.shape), C(0.34, 0.26, 0.40), web), in_)
    glow = (in_ * (1 - web) * smooth(noise(p, 26, 826), 0.0, 0.7) * 0.5)[:, None] * VIOLET + (in_ * web * 0.10)[:, None] * VIOLET
    return seated(ship, p, rel, True, col, r[2] + in_ * (1 - web) * 0.6, glow, k=2.0)


def sketch(key='SKIPPER'):
    global KIND
    KIND = KINDS[key]
    s = Ship('WAR_VONG_' + key, 1024)
    s.key, s.file, s.bare, s.scale, s.plain = key, os.path.abspath(__file__), bare, KIND['scale'], 260
    s.lo, s.hi = KIND['box']
    s.cell, s.reach = 5.0, 44.0
    s.horn = s.part(turned([(0, 0, 0), (0, 0.8, 10), (0, 2.6, 20), (0, 5.5, 30), (0, 6.2, 32), (0, 4.0, 25)], (8.0, 5.0, 3.9, 5.0, 3.0, 0.05), 7), root_skin(1.3, base=C(0.16, 0.085, 0.055), tip=C(0.42, 0.21, 0.12), lit=0.9), 1.5)
    s.organ = s.part(dome(20, 20, 12, 5), organ_skin(1.6, light=C(0.72, 0.16, 0.95) if key == 'SLAYER' else VIOLET, hot=1.3), 1.3)
    if key == 'BOMBER':
        s.stalk = s.part(turned(np.stack([np.zeros(10), np.zeros(10), np.linspace(0, 340, 10)], 1), np.linspace(9, 5, 10), 6), root_skin(2.0, base=C(0.20, 0.075, 0.095), tip=C(0.36, 0.17, 0.19), lit=0), 0.8)
        t = np.linspace(0, math.pi, 6)
        s.pod = s.part(turned(np.stack([0 * t, 0 * t, 24 - 26 * np.cos(t)], 1), 21 * np.sin(t) + 0.05, 8), pod_skin, 1.3)
    return s


def build(key='SKIPPER'):
    s = sketch(key)

    def horn_(name, at, way, size):
        way = unit(V3(*way))
        q, n = s.meet(np.array(at) + way * 200, -way)
        s.put(s.horn, q - way * 7, way, size, s.rng.uniform(0, 6))
        s.seat(q, way, 8 * size)
        if name:
            s.bone(name, q + way * 26 * size, way, (0, 0, 1))
    if key == 'SLAYER':
        for i, x in enumerate((-1, 1)):
            horn_(f'YKL_{i:02d}', (x * 116, -140, -4), (0, -1, 0), 1.15)
            horn_(None, (x * 126, -132, 2), (x * 0.45, -1, 0.05), 0.8)
            horn_(None, (x * 106, -132, -6), (-x * 0.45, -1, -0.1), 0.8)
            s.put(s.organ, (x * 92, 74, 0), (0, 1, 0), 0.92)
        horn_('YKH_00', (0, -120, 2), (0, -1, 0), 1.2)
        q, n = s.meet((0, 96, -200), (0, 0, 1))
        s.put(s.organ, q - n * 9, unit(n + V3(0, 0.8, 0)), 0.85)
        s.lamp('TAIL', (0, 110, -20), 34)
        s.bone('DB_Engines_B', (0, 150, 0), (0, 1, 0), (0, 0, 1))
    else:
        many = ((0, 0, 1.25), (-0.55, 0.12, 0.95), (0.55, 0.05, 0.95), (0.1, 0.6, 0.8), (-0.1, -0.6, 0.8))
        for i, (x, z, k) in enumerate(many):
            k *= (1.0, 0.85, 1.1, 1.0, 0.9)[i]
            name = (f'muzzleA_{i:02d}' if i < 2 else None) if key == 'SKIPPER' else (f'MuzzleA_{i:02d}' if i < 3 else None)
            horn_(name, (x * 16, -140, -6 + z * 14), (x * 0.7, -1, z * 0.7), k)
        s.put(s.organ, (0, 128, -14), (0, 1, -0.25), 1.15)
        s.lamp('TAIL', (0, 172, -14), 34)
        s.bone('DB_Engines_B', (0, 172, -12), (0, 1, 0), (0, 0, 1))
        if key == 'BOMBER':
            for x in (-1, 1):  # two stalks of seeds that it drags behind
                q, n = s.meet((x * 40, 300, 8), (0, -1, 0))
                s.seat(q, V3(0, 1, 0), 11)
                path = bezier([q - V3(0, 14, 0), q + V3(x * 34, 70, 22), q + V3(-x * 6, 200, -26), q + V3(x * 44, 330, 16)], 11)
                s.bend(s.stalk, path, np.concatenate([[14, 10], np.linspace(8, 4.5, 9)]), 6)
                for j, (m, k) in enumerate(((2, 0.7), (4, 0.9), (5, 0.75), (7, 1.0), (8, 0.8), (10, 1.1))):
                    a = j * 2.4 + x
                    way = unit(V3(math.cos(a), 0.15, math.sin(a))) if j < 5 else unit(path[-1] - path[-2])
                    s.put(s.pod, path[m] + way * 1.5, way, k, j)
    return s.grow(s.cell, s.lo, s.hi, 1000 if key == 'SLAYER' else 760, see=False)


if __name__ == '__main__':
    main(build, list(KINDS))
