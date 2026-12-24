# Galactic War fork (GPL-3.0-or-later): the Vua'spar, the interdictor of the Yuuzhan Vong, grown and painted from nothing (coral.py).
#
# Two horned shells, mouth to mouth, that all but close on the great dovin basal between them: what drags ships out of hyperspace.
from vong_kit import *

WAIST = -28.0


PROFILE = ((0, 0.02), (0.08, 0.26), (0.25, 0.60), (0.45, 0.86), (0.66, 1.0), (0.82, 0.93), (0.94, 0.70), (1.0, 0.56), (1.2, 0.5))


def horn(p, tip, mouth_, w, h, low):
    """A shell from its tip to its waist: the outside, along it (0 at the tip, 1 at the waist), and the way round (0 to 1)."""
    t = np.clip((p[:, 1] - tip) / (mouth_ - tip), 0, 1.15)
    r = sum(np.interp(t + e, [a for a, _ in PROFILE], [b for _, b in PROFILE]) for e in (-0.05, 0, 0.05)).astype(f32) / 3
    tall = r + (1 - r) * 0.35 * smooth(t, 0.7, 1.0)  # it narrows more than it sinks
    z = p[:, 2] + 6 - 10 * t
    high = np.where(z > 0, h, low)
    a, b = p[:, 0] / (w * r), z / (high * tall)
    q = np.sqrt(a * a + b * b + 1e-9)
    u = q / np.sqrt((a / (w * r)) ** 2 + (b / (high * tall)) ** 2 + 1e-12)
    return (q - 1) * u * 0.8, t, np.arctan2(p[:, 0], z) / (2 * math.pi), z


SHELLS = [(-226, WAIST - 25, 88, 66, 46, 1), (242, WAIST + 25, 108, 78, 50, -1)]


def base(p):
    return np.minimum(*(horn(p, *k[:5])[0] for k in SHELLS))


def parts_of(p):
    """Each shell with the way to the tips of its scales, its ribbed skirt, and the living inside."""
    out = []
    y = p[:, 1]
    core = np.full(len(p), 99.0, f32)
    for i, (tip, mouth_, w, h, low, way) in enumerate(SHELLS):
        d, t, v, z = horn(p, tip, mouth_, w, h, low)
        warp = 4 * noise(p, 46, 50 + i)
        # its rim: at the waist, and all along underneath
        edge = np.minimum((mouth_ - y) * way + 5 * np.cos(v * 6 * math.pi), z + low * (0.30 + 0.35 * smooth(t, 0.55, 0.05)) + 3 * np.sin(y / 17)) + 2 * noise(p, 18, 54)
        skirt = smooth(edge, 23, 17)
        u = (y - tip) * way + warp
        scaled, lip = scales(d, 400 - u, v * 11 + 0.03 * warp, 42.0, 10.0, 1.1, 27.0)
        s = d - (d - scaled) * (1 - skirt) * smooth(t, 0.02, 0.22) - 2.0 * noise(p, 30, 52)
        hem = z + low * (0.30 + 0.35 * smooth(t, 0.55, 0.05))
        ribs = np.abs(np.sin(math.pi * np.where((mouth_ - y) * way < hem, 44 * np.abs(v), y / 9.5) + 0.4 * noise(p, 20, 53))) ** 0.7
        s = s - (3.0 * ribs + 4 * smooth(edge, 20, 0)) * skirt
        s = both(s, -edge, 4)
        s = np.maximum(s, np.minimum(-(d + 9), 55 - edge))  # hollow behind its rim
        out.append((s, np.minimum(lip, edge + 3), skirt, ribs))
        core = np.minimum(core, np.maximum(d + 15 + 4 * noise(p, 30, 55), 4 - (mouth_ - y) * way))
    core = union(core, ellipsoid(p, (0, WAIST, 4), (54, 46, 45)), 12)
    return out, core


def bare(p):
    out, core = parts_of(p)
    return np.minimum(np.minimum(out[0][0], out[1][0]), core)


def look(ship, p, n, shadow, full):
    out, core = parts_of(p)
    a = out[0][0] < out[1][0]
    d, lip, skirt, ribs = (np.where(a, x, y) for x, y in zip(*out))
    r = coat(ship, p, n, shadow, full, d, lip, core, 0.9, None, dict(seed=200, hue=-0.12, worn=1.5, grain=(1, 0.3, 1)), dict(seed=210, glow=1.6), base)
    if not full:
        return r
    rel, col, gloss, lit = r
    on = (d < core) * skirt
    col = mix(col, mix(np.broadcast_to(C(0.075, 0.050, 0.045), p.shape), C(0.36, 0.235, 0.165), ribs * 1.3 - 0.3) * (0.3 + 0.7 * shadow)[:, None], on * 0.85)
    return rel, col, gloss, lit * (1 - on)[:, None]


def sketch(key='VUASPAR'):
    s = Grown(key, __file__, 2048, 0.9, 7)
    s.great = s.part(dome(38, 34, 26, 10), organ_skin(1.35, hot=1.35), 1.0)
    s.bare, s.lo, s.hi, s.cell, s.reach = bare, (-130, -240, -80), (130, 256, 110), 3.0, 34.0
    return s


def build(key='VUASPAR'):
    s = sketch(key)
    # the great basal: lobes that swell out all round the waist
    for x, z, k in ((0.35, 1, 1.05), (-0.75, 0.75, 0.95), (1, 0.1, 1.0), (-1, -0.2, 1.05), (0.6, -0.9, 0.9), (-0.45, -1, 0.85)):
        q, n = s.meet((x * 200, WAIST + 4 * x, z * 200 - 4), (-x, 0, -z))
        s.put(s.great, q - n * 7, n, 1.15 * k * s.rng.uniform(0.9, 1.1, 3), s.rng.uniform(0, 6))
    s.lamp('BASAL', (0, WAIST, 10), 58)
    # horns at both tips
    s.put(s.thorn, (0, -198, -5), (0, -1, -0.05), 2.1)
    s.put(s.thorn, (0, 208, -3), (0, 1, 0.12), 2.6)
    for i, g in enumerate(pairs((-150, 0), (96, 4))):
        s.gun(f'YKL_{i:02d}', *s.flank(*g), 0.85)
    for i, (x, y) in enumerate(((-34, -110), (36, -104), (-44, 66), (46, 72))):
        s.gun(f'YKM_{i:02d}', *s.top(x, y), 1.1)
    s.gun('YKH_00', *s.top(0, -156), 1.5)
    for i, x in enumerate((-1, 1)):
        s.gun(f'RS_{i:02d}', *s.top(x * 26, 140), 1.1)
    q, n = s.under(0, 70)
    s.bone('Docking_Bay_00', q, (0, 0, -1), (0, 1, 0))
    for x, y, k in ((0, 172, 0.95), (-18, 152, 0.8), (18, 154, 0.8)):
        q, n = s.under(x, y)
        s.drive(q, n, k)
    s.bone('DB_Engines_B', (0, 180, -24), (0, 1, 0), (0, 0, 1))
    for x, y, k in ((0, -70, 1.3), (0, 24, 1.5), (0, 104, 1.3), (-50, 30, 1.0), (52, 26, 1.0), (-42, -64, 1.0), (40, -62, 1.0)):
        q, n = s.top(x, y)
        s.spike(q, n, n + V3(0, 1.0, 0), k)
    return s.grow(s.cell, s.lo, s.hi, 19000)


if __name__ == '__main__':
    main(build, ['VUASPAR'])
