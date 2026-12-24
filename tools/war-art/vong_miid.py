# Galactic War fork (GPL-3.0-or-later): the Miid Ro'ik, a warship of the Yuuzhan Vong, grown and painted from nothing (coral.py).
#
#   python tools/war-art/vong_miid.py            writes public/war-art/WAR_VONG_MIID.ALO and its sheet
#   SHEET=1024 SHIP_OUT=<folder> python ...      a quick look
#
# A long grub of dark sinew under five great shells. Each shell starts beneath the one before it and flares at its aft lip,
# so there is a gap to look into; the last one hangs over the stern as a hood above the organs that move the ship.
from vong_kit import *

BOW, STERN = -272.0, 232.0
#        starts, lip, how far out at its start and at its lip, its lip's lobes and their turn
SHELLS = [(-400, -176, 0.90, 1.11, 3.2, 0.3), (-164, -68, 0.89, 1.115, 4.1, 1.1), (-55, 50, 0.89, 1.11, 3.7, 0.2), (63, 158, 0.89, 1.115, 3.3, 0.8), (171, 298, 0.89, 1.16, 2.4, 0.5)]
CORE = 0.80
# its kinds. `bare_`: how far the shells have drawn apart along the back; `rough`, `tint`: of the shells
KINDS = {
    'MIID': dict(bare_=-14, rough=0, tint=(1, 1, 1)),
    'MIIDASSAULT': dict(bare_=38, rough=4.5, tint=(0.62, 0.60, 0.60)),
    'MIIDBASAL': dict(bare_=-14, rough=0, tint=(1.16, 1.24, 1.36)),
}
KIND = KINDS['MIID']
LANCE = [(-52, -20, 6), (-92, -74, 26), (-104, -150, 14), (-102, -250, 4), (-100, -345, 0)], (27, 19, 11, 9, 10)


knots = lambda y, *k: np.interp(y, [a for a, _ in k], [b for _, b in k]).astype(f32)


def soft(y, *k):
    """The curve through the knots, without corners."""
    return sum(knots(y + d, *k) * w for d, w in ((-24, 0.2), (-10, 0.3), (10, 0.3), (24, 0.2)))


TIP = -286.0
nose = lambda y: np.sqrt(np.clip(1 - (1 - np.clip((y - TIP) / 62, 0, 1)) ** 2, 1e-4, 1))  # a blunt bow, closed round
wide = lambda y: nose(y) * soft(y, (-300, 46), (-262, 52), (-215, 66), (-140, 80), (-50, 90), (40, 89), (120, 77), (190, 58), (240, 40), (290, 15), (330, 4))
high = lambda y: nose(y) * soft(y, (-300, 32), (-262, 37), (-215, 45), (-140, 64), (-40, 76), (50, 77), (130, 68), (200, 54), (250, 38), (290, 14), (330, 4))
deep = lambda y: nose(y) * soft(y, (-300, 22), (-262, 25), (-215, 31), (-140, 40), (-40, 47), (50, 47), (130, 41), (200, 31), (250, 24), (290, 12), (330, 4))
mid = lambda y: soft(y, (-300, -20), (-215, -10), (-100, 0), (80, 0), (180, 5), (260, 10), (330, 4))


def ring(p):
    """Where a point is on the hull's round: how far out (1 is the full shell), the way round (0 up, 1 down), and a unit's worth."""
    y = p[:, 1]
    w, c = wide(y), mid(y)
    z = p[:, 2] - c
    h = np.where(z > 0, high(y), deep(y))
    a, b = p[:, 0] / w, z / h
    n = 2.15
    r = (np.abs(a) ** n + np.abs(b) ** n + 1e-9) ** (1 / n)
    g = np.sqrt(np.abs(a) ** (2 * n - 2) / w**2 + np.abs(b) ** (2 * n - 2) / h**2) / r ** (n - 1)
    turn = np.arctan2(np.abs(p[:, 0]), z * 1.25) / math.pi
    return r, turn, 1 / np.maximum(g, 1e-4)


def lips(p, i, turn):
    """How far a point is ahead of shell i's ragged edge, and of the edge without its teeth, which the rings of growth follow."""
    a, b, _, _, teeth, ph = SHELLS[i]
    t = turn * teeth + ph + 0.55 * noise(p * C(1, 0.3, 1), 70, i)
    f = t - np.floor(t)
    lobe = 1 - np.abs(2 * f - 1) ** 1.25 + 0.22 * noise(p, 17, i + 80)  # worn lobes, notches between
    plain = b - sweep(i, turn) + 3 * noise(p, 40, i + 40) - p[:, 1]
    lobes = (19 if i < 4 else 14) * (lobe - 0.62)
    return plain + lobes, plain + lobes * smooth(plain, 48, 4)


sweep = lambda i, turn: (44 if i < 4 else 108) * smooth(turn, 0.08, 0.60)  # the hood is cut away at its sides
gap = lambda turn: KIND['bare_'] + (max(28, KIND['bare_'] + 4) - KIND['bare_']) * smooth(turn, 0.05, 0.22)  # one shell covers the next along the back, and leaves it bare on the flanks


def parts_of(p):
    """The distance to the core and to each shell, each with the way to its lip."""
    r, turn, u = ring(p)
    y = p[:, 1]
    lumps = 3.2 * noise(p, 52, 90) + 1.6 * noise(p, 23, 91)
    if KIND['rough']:
        lumps = lumps + KIND['rough'] * (np.abs(noise(p, 30, 93)) * 2 - 0.7) + 0.5 * KIND['rough'] * noise(p, 12, 94)
    bow = TIP - y
    wave = np.abs(np.sin((y + 9 * noise(p, 60, 92) + 0.16 * np.abs(p[:, 0])) * math.pi / 30))
    ribs = 7.5 * wave**0.6 * smooth(turn, 0.56, 0.72) + 6 * bump(p[:, 0], 0, 9) * smooth(turn, 0.75, 0.95)
    core = (r - CORE) * u + lumps * 0.6 - ribs
    core = np.maximum(core, bow)
    core = both(core, y - STERN + 0.0022 * p[:, 0] ** 2 - 12, 9)
    # the stern is hollow round the organs, the bow has a mouth
    core = minus(core, ellipsoid(p, (0, STERN + 10, 16), (46, 44, 26)), 8)
    gape = ellipsoid(p, (0, BOW - 10, -24), (44, 58, 6.5))
    core = minus(core, gape, 4)
    out = [(core, None)]
    for i, (a, b, s0, s1, _, _) in enumerate(SHELLS):
        t = np.clip((y - a) / (b - a), 0, 1.15)
        s = s0 + (s1 - s0) * t**1.7
        keel = 3.2 * bump(p[:, 0], 0, 11) * smooth(turn, 0.2, 0.0) * smooth(t, 0.1, 0.7)
        face = (r - s) * u + lumps - keel
        lip, rings = lips(p, i, turn)
        thick = 8.0 + 4.0 * smooth(lip, 2, 26)
        d = both(np.maximum(face, bow), -lip * 0.85, 5.0)
        d = np.maximum(d, np.minimum(-(face + thick), (36 if i < 4 else 130) - lip))  # hollow under its lip
        if i:
            d = both(d, (SHELLS[i - 1][1] - sweep(i - 1, turn) + gap(turn) + 5 * noise(p, 30, i + 60) - y) * 0.85, 6.0)
        # the shells do not reach round: their lower edge hangs free over the belly
        hem = 0.60 + 0.045 * noise(p * C(1, 1, 0.4), 38, i + 70) - 0.05 * smooth(y, 150, 270) - 0.05 * smooth(y, -200, -280)
        d = both(d, (turn - hem) * 105, 4.0)
        d = minus(d, gape, 4) if i == 0 else d
        out.append((d, rings))
    if KIND is KINDS['MIIDASSAULT']:  # the lance that breaks a ship open, along one side
        d, t = limb(p, *LANCE, 1.0, 9)
        d = d + 2.5 * noise(p, 22, 95) + 1.2 * noise(p, 9, 96) - 5 * bump(p[:, 1], -196, 9) - 4 * bump(p[:, 1], -285, 7)
        turned_ = p[:, 1] + 0.5 * (p[:, 0] + 100) + 3 * noise(p, 24, 97)  # ridges wind round it
        d = d - 2.6 * np.abs(np.sin(turned_ * math.pi / 17)) ** 0.6 * smooth(p[:, 1], -60, -90)
        out.append((d, 60 + 0 * d))
    return out, turn


def bare(p):
    ds, _ = parts_of(p)
    d = ds[0][0]
    for s, _ in ds[1:]:
        d = np.minimum(d, s)
    return d


def look(ship, p, n, shadow, full):
    ds, turn = parts_of(p)
    d = np.stack([x for x, _ in ds])
    top = d[1:].argmin(0)
    lip = np.take_along_axis(np.stack([x for _, x in ds[1:]]), top[None], 0)[0]
    on = d[0] - d[1:].min(0) > 0
    under = smooth(n[:, 2] * 0.6 + (1 - turn) * 1.0, 0.10, 0.45) if full else 0
    out = surfaces(ship, p, shadow, full, (
        (on, lambda i: shell(p[i], lip[i], shadow[i], full, 1.0, 0.04 - 0.03 * (top[i] % 2), seed=5, steep=np.maximum(smooth(np.abs(n[i, 1]), 0.35, 0.75), 0.55 * smooth(p[i, 1], 170, 215)))),
        (~on, lambda i: flesh(p[i], shadow[i], full, 1.0, glow=1.3))))
    if not full:
        return seated(ship, p, out[0], False)
    out[1] = np.where(on[:, None], out[1] * C(*KIND['tint']), out[1])
    # blood has run down from the shells to the roots
    red = smooth(turn + 0.10 * noise(p, 30, 200) + 0.05 * noise(p, 9, 201), 0.55, 0.64) * on
    out[1] = mix(out[1], out[1] * C(1.10, 0.50, 0.42), red * 0.8)
    return seated(ship, p, *(out[0], True, *out[1:]))


def sketch(key='MIID'):
    global KIND
    KIND = KINDS[key]
    s = Grown(key, __file__, 2048)
    s.bare = bare
    s.lo, s.hi, s.cell, s.reach = (-128, -318 if key != 'MIIDASSAULT' else -365, -72), (128, 318, 112), 3.2, 40.0
    return s


def build(key='MIID'):
    """Guns, thorns, organs, roots and the places the game looks for; then the hull grows round them."""
    s = sketch(key)
    rng = s.rng
    middle = lambda y: float(mid(np.array([y], f32))[0])
    at = lambda x, y, z: s.flank(x, y, middle(y) + z)

    # the organs that shield it, sunk in craters: everything else keeps clear of them
    organs = ((-243, -12, 0.75), (-143, -30, 0.95), (-24, 40, 1.12), (88, -34, 0.8), (208, -8, 0.65))
    if key == 'MIIDASSAULT':
        organs = ((-200, 14, 0.8), (-112, -34, 0.9), (4, 34, 0.9), (112, 20, 1.0), (206, -10, 0.7))
    if key == 'MIIDBASAL':
        organs = ((-232, 6, 0.8), (-206, -34, 0.7), (-122, 34, 1.5), (-150, -34, 0.95), (-96, -30, 0.8), (-20, -46, 1.6), (6, 22, 1.0), (-28, 26, 0.75), (92, 40, 1.45), (116, -28, 1.0), (84, -14, 0.7), (212, 6, 0.95), (190, -26, 0.6))
    for i, (y, x, k) in enumerate(organs):
        q, n = s.top(x, y)
        s.basal(q + n * 7 * k * (key == 'MIIDBASAL' and k > 1.2), n, k)  # its great ones swell out of the shell

    # thorns: a row along the back and a pair behind, before each lip
    for i, (a, b, *_) in enumerate(SHELLS):
        for x in () if key == 'MIIDBASAL' else (-1, 0, 1) if i < 4 else (0, ):
            q, n = s.top(x * (30 + 4 * i), b - 30 - 8 * abs(x) - 14 * (i == 4))
            s.spike(q, n, n + V3(0, 1.5, 0.1), (1.4 if x == 0 else 0.95) * (1 + 0.10 * i) * rng.uniform(0.9, 1.1), 3 if i < 4 else 6)

    if key == 'MIIDASSAULT':
        for y, x, k in ((-118, -100, 0.9), (-168, -103, 0.8), (-222, -102, 0.75), (-268, -102, 0.6)):  # barbs along the lance
            q, n = s.top(x, y)
            s.spike(q, n, n + V3(-0.4, 0.9, 0), k)
        for i, g in zip((*range(12), 13, 14), pairs((-222, 20), (-140, 25), (-104, 0), (-30, 25), (20, 4), (80, 26), (110, 0))):
            s.gun(f'YKM_{i:02d}', *at(*g), 1.0)
        for i, g in enumerate(((1, -238, 3), (-1, -236, 3), (1, -4, 8))):
            s.gun(f'YKH_{i:02d}', *at(*g), 1.5)
        for i, (x, y) in enumerate(((0, -176), (-26, -106), (26, -20), (-20, 40), (8, 150))):
            s.gun(f'YKL_{i:02d}', *s.top(x, y), 0.8)
        for i, (x, y) in enumerate(((-24, -30), (24, 82))):
            s.gun(f'RS_{i + 1:02d}', *s.top(x, y), 1.1)
        q, n = s.meet((-100, -420, 0), (0, 1, 0))
        s.gun('YKA_00', q, n, 1.25, (0, -1, 0))
    else:
        for i, g in enumerate(pairs((-222, 20), (-150, 25), (-44, 25), (76, 26), (170, 28))):  # high on the flanks
            s.gun(f'YKM_{i:02d}', *at(*g), 0.95)
        for i, g in enumerate(pairs((-238, 3), (-126, -3), (-14, -4))):  # the great ones
            s.gun(f'YKH_{i:02d}', *at(*g), 1.45)
        for i, g in enumerate(pairs((58, 2), (4, 30), (108, 5))):
            s.gun(f'YKL_{i:02d}', *at(*g), 0.7)
        for i, (x, y) in () if key == 'MIIDBASAL' else enumerate(((25, -128), (-25, -14), (24, 92))):  # along the back
            s.gun(f'RS_{i:02d}', *s.top(x, y), 1.1)
    for i, y in enumerate((-85, 35)):
        q, n = s.meet((0, y, -300), (0, 0, 1))
        s.bone(f'Docking_Bay_{i:02d}', q, (0, 0, -1), (0, 1, 0))
    # and those that move it
    for x, z, k in ((-25, 14, 1.25), (25, 15, 1.2), (0, 25, 1.45), (-12, 2, 1.0), (14, 1, 0.95), (-35, 2, 0.7), (36, 3, 0.75)):
        q, n = s.meet((x, STERN + 16, z - 4), (0, -1, 0))
        s.drive(q, n, k)
    s.bone('DB_Engines_B', (0, STERN - 8, 8), (0, 1, 0), (0, 0, 1))
    # fangs round the mouth
    for x in (-34, -23, -12, 12, 23, 34):
        for z, k in ((60, 0.55), (-90, 0.6)) if abs(x) < 30 else ((60, 0.5), ):
            q, n = s.meet((x, TIP - 60, -24 + (9 if z > 0 else -9)), (0, 1, 0))
            s.put(s.thorn, q + V3(0, 3, 0), unit(V3(x * 0.006, -0.9, -0.75 if z > 0 else 0.7)), k, rng.uniform(0, 6))

    # living coral, in fans that grow from under the shells' hem
    for x in (-1, 1):
        for y in (-190, -150, -78, -36, 38, 82, 138, 172):
            y = y + rng.uniform(-12, 12)
            q, n = s.meet((x * 300, y, middle(y) - 0.62 * float(deep(np.array([y], f32))[0])), (-x, 0, 0))
            s.fan(q, n, x)
    return s.grow(s.cell, s.lo, s.hi, 17000)


if __name__ == '__main__':
    main(build, list(KINDS))
