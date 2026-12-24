# Galactic War fork (GPL-3.0-or-later): the Yuuzhan Vong worldship, grown and painted from nothing.
#
#   blender -b --factory-startup --python tools/war-art/worldship.py        (or plain python with numpy: nothing of Blender is used)
#
# Writes public/war-art/WAR_WORLDSHIP.ALO (the game's model format, which public/js/alo.js reads) and its textures. No game or
# mod data goes in: the shapes are the numbers below. The bow is at -Y, up is +Z, one unit is one of the game's.
#
# It is grown rather than built. The body is a solid described by a distance (BODY), skinned with a net. Shell plates are laid
# on it like scales, tips aft and outward, each bent to the body under it; pits, maws, guns and spines take their places first.
# A ship this size can't have a texel of its own for every unit, so the sheet holds pieces that are used many times, each at
# about two and a half texels to a unit: a square of bare coral that repeats, six plates, a crater's collar, an organ, and so
# on. No two plates are the same shape. What glows is laid over the hull a second time, with a colour at each corner that says
# how strongly: near the organs and along the veins that join them.
#
# SHEET=1024 makes a small sheet for a quick look.
import math, os, struct, sys, time, zlib
import numpy as np

OUT = os.environ.get('SHIP_OUT') or os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'public', 'war-art')
NAME = 'WAR_WORLDSHIP'
SIZE = int(os.environ.get('SHEET', 4096))
K = SIZE / 4096  # the sheet is laid out in dots of the full size
rng = np.random.default_rng(1138)
T0 = time.time()
say = lambda *a: print('SHIP', f'{time.time() - T0:5.1f}s', *a, flush=True)
V3 = lambda *a: np.array(a, float)
unit = lambda v: v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)
smooth = lambda x, a, b: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
VIOLET, EMBER = V3(0.50, 0.17, 1.0), V3(1.0, 0.36, 0.07)

# ==== the body ==================================================================================================
def bezier(pts, n):
    p = np.array(pts, float)
    t = np.linspace(0, 1, n)[:, None]
    p = p[None].repeat(n, 0)
    while p.shape[1] > 1:
        p = p[:, :-1] * (1 - t[..., None]) + p[:, 1:] * t[..., None]
    return p[:, 0]


class Arm:
    """A limb: a bent tube, flattened, that thins toward its end."""

    def __init__(self, pts, r0, r1, flat=0.55, n=11, power=0.9, plated=True):
        self.at, self.flat, self.plated = bezier(pts, n), flat, plated
        t = np.linspace(0, 1, n)
        self.r = r1 + (r0 - r1) * (1 - t**1.25) ** power

    def __call__(self, p):
        """Distance, and how far along."""
        q = p * (1, 1, 1 / self.flat)
        c = self.at * (1, 1, 1 / self.flat)
        best, where = np.full(len(p), 1e9), np.zeros(len(p))
        for i in range(len(c) - 1):
            ab, o = c[i + 1] - c[i], q - c[i]
            t = np.clip(o @ ab / (ab @ ab), 0, 1)
            o -= t[:, None] * ab
            d = np.sqrt(np.einsum('ij,ij->i', o, o)) - (self.r[i] * (1 - t) + self.r[i + 1] * t)
            near = d < best
            best, where = np.where(near, d, best), np.where(near, (i + t) / (len(c) - 1), where)
        return best * 0.75, where


ARMS = [  # all but the two prongs of the bow turn one way, as a shell's whorls do; no two are alike
    Arm([(215, -690, -10), (406, -916, 25), (430, -1150, 20), (378, -1402, -60)], 165, 21, 0.5),  # the prongs of the bow
    Arm([(-215, -690, -10), (-425, -842, 25), (-406, -1066, 20), (-312, -1300, -50)], 165, 21, 0.5),
    Arm([(430, -330, 10), (954, -636, 60), (1474, -168, 80), (1068, 711, -90)], 235, 21, 0.36, 15),
    Arm([(-480, -60, 10), (-1040, 56, 60), (-1342, -486, 70), (-813, -1085, -60)], 235, 21, 0.36, 15),
    Arm([(480, 200, 0), (983, 243, 70), (1096, 767, 60), (680, 1244, -90)], 225, 21, 0.38, 13),
    Arm([(-480, 330, 0), (-907, 598, 60), (-1257, 393, 70), (-1257, -37, 20)], 225, 60, 0.38),  # broken off
    Arm([(380, 590, 0), (605, 916, 60), (529, 1328, 50), (85, 1393, -80)], 190, 21, 0.42),
    Arm([(-330, 580, 0), (-529, 1057, 60), (-954, 1150, 50), (-1219, 673, -60)], 210, 21, 0.42),
]
CORE, HEAD = (V3(0, 60, -10), (740, 780, 330), 205), (V3(0, -620, -10), (370, 460, 185), 140)

SHELF = (V3(0, 160, -58), (1050, 1030, 48))


def ellipsoid(p, c, r, below=None):
    q = p - c
    r = np.broadcast_to(np.array(r, float), q.shape).copy()
    if below:
        r[q[:, 2] < 0, 2] = below
    a, b = np.linalg.norm(q / r, axis=1), np.linalg.norm(q / (r * r), axis=1)
    return a * (a - 1) / np.maximum(b, 1e-9)


def blend(a, b, k):
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1)
    return b + (a - b) * h - k * h * (1 - h)


def hash3(i):
    h = np.sin(i[..., 0] * 127.1 + i[..., 1] * 311.7 + i[..., 2] * 74.7) * 43758.5453
    return h - np.floor(h)


def noise(p, size, seed=0.0):
    q = p / size + seed * 17.3
    i = np.floor(q)
    f = q - i
    f = f * f * (3 - 2 * f)
    r = 0
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                w = (f[:, 0] if dx else 1 - f[:, 0]) * (f[:, 1] if dy else 1 - f[:, 1]) * (f[:, 2] if dz else 1 - f[:, 2])
                r = r + hash3(i + (dx, dy, dz)) * w
    return r


def BODY(p):
    """How far a point is outside the ship, about: before anything is cut into it."""
    p = np.asarray(p, float)
    d = ellipsoid(p, *CORE)
    d = blend(d, ellipsoid(p, *HEAD), 180)
    d = blend(d, ellipsoid(p, V3(0, 740, -20), (250, 310, 160), 120), 150)
    for a in ARMS:
        d = blend(d, a(p)[0], 70)
    # a thin shelf between the limbs, broken all round: what is left of a whole disc
    flat = p * (1, 1, 0)
    torn = 1 + 0.62 * (noise(flat, 210, 5) - 0.42) + 0.22 * (noise(flat, 70, 6) - 0.5)
    q = (p - SHELF[0])
    stern = 0.5 * np.exp(-((p[:, 0] / 280) ** 2)) * smooth(p[:, 1], 500, 900)  # nothing stands behind the engine
    q[:, :2] *= (np.clip(torn, 0.86, 1.28) + stern)[:, None]
    d = blend(d, ellipsoid(q, V3(0, 0, 0), SHELF[1]) * 0.8, 60)
    return d + 46 * (noise(p, 270) - 0.5) + 24 * (noise(p, 105, 1) - 0.5)


def slope(p, f=BODY, e=2.0):
    n = np.stack([f(p + o) - f(p - o) for o in np.eye(3) * e], -1) / (2 * e)
    return n


def settle(p, f=BODY, steps=5):
    """The nearest place on the surface, about, and the way out of it."""
    p = np.array(p, float)
    for _ in range(steps):
        g = slope(p, f)
        p -= (f(p) / np.maximum((g * g).sum(1), 0.05))[:, None] * g * 0.95
    return p, unit(slope(p, f, 6.0))


def drops(xy, up=1):
    """The surface straight above (or below) places on the chart."""
    xy = np.asarray(xy, float)
    p = np.concatenate([xy, np.full((len(xy), 1), 420.0 * up)], 1)
    for _ in range(70):
        d = BODY(p)
        p[:, 2] -= up * np.maximum(d, 0.02) * 0.85
        if d.max() < 0.5 or np.abs(p[:, 2]).min() > 900:
            break
    return settle(p, steps=2)


def drop(x, y, up=1):
    p, n = drops([[x, y]], up)
    return p[0], n[0]


def shine_in(frm, way):
    """The surface met from outside, going `way`."""
    p, way = np.array(frm, float)[None], unit(np.array(way, float))
    for _ in range(90):
        d = BODY(p)[0]
        p = p + way * max(d, 0.02) * 0.85
        if d < 0.5:
            break
    p, n = settle(p, steps=2)
    return p[0], n[0]


def frame(n, toward):
    """x, y, z: z is `n`, y lies as near `toward` as it can."""
    y = unit(np.array(toward, float) - n * np.dot(toward, n))
    return np.stack([np.cross(y, n), y, n])


# ==== the places of things =======================================================================================
AFT, FORE = V3(0, 1, 0), V3(0, -1, 0)


class Pit:
    """A hole in the hull: its middle, its frame, its half width and half height, how deep."""

    def __init__(self, name, at, n, a, b, deep, kind, toward=FORE):
        self.name, self.p, self.n, self.a, self.b, self.deep, self.kind = name, at, n, a, b, deep, kind
        self.f = frame(n, toward)
        self.r = max(a, b)


def top(name, x, y, a, deep, kind, up=1, b=None):
    p, n = drop(x, y, up)
    return Pit(name, p, n, a, b or a, deep, kind)


PITS = [
    top('HP_Yammosk', 0, 170, 170, 105, 'brain'),
    top('DB_00', -345, -270, 92, 88, 'basal'),
    top('DB_01', 330, -340, 80, 78, 'basal'),
    top('DB_02', -385, 420, 86, 82, 'basal'),
    top('DB_03', 400, 380, 98, 90, 'basal'),
    top('DB_04', -270, -60, 105, 85, 'basal', -1),
    top('DB_05', 280, 320, 95, 80, 'basal', -1),
]
for name, frm, way, a, b, deep, tow in (
    ('Docking_Bay_00', (0, -1600, -20), (0, 1, 0), 165, 74, 200, (0, 0, 1)),
    ('Docking_Bay_01', (1035, 0, 22), (-1, 0.03, 0), 125, 50, 150, (0, 0, 1)),
    ('Docking_Bay_02', (-930, 190, 22), (1, -0.03, 0), 125, 50, 150, (0, 0, 1)),
    ('Docking_Bay_03', (0, -420, -900), (0, 0, 1), 150, 74, 130, (0, -1, 0)),
):
    assert BODY(np.array([frm]))[0] > 0, name
    p, n = shine_in(frm, way)
    PITS.append(Pit(name, p, unit(n * 0.5 - unit(V3(*way)) * 0.5), a, b, deep, 'maw', tow))
p, n = shine_in((0, 1700, -20), (0, -1, 0))
PITS.append(Pit('DB_Engines_B', p, unit(n + V3(0, 1.5, 0)), 150, 88, 80, 'engine', (0, 0, 1)))
for i, t in ((2, 0.36), (3, 0.40), (7, 0.36)):  # lesser organs on the shoulders of the limbs, that look outward; no bones
    a = ARMS[i]
    k = int(t * (len(a.at) - 1))
    tan = unit(a.at[k + 1] - a.at[k])
    out = unit(np.cross(tan, V3(0, 0, 1)))
    out = unit(out * np.sign(out @ (a.at[k] - V3(0, 100, 0))) + V3(0, 0, 0.62))
    p, n = shine_in(a.at[k] + out * 420, -out)
    PITS.append(Pit('', p, unit(n + out * 0.6), 66, 58, 50, 'basal', AFT))
PIT = {p.name: p for p in PITS}


def carved(p):
    """The body with the pits cut into it."""
    d = BODY(p)
    for c in PITS:
        q = (p - c.p) @ c.f.T / (c.a * 1.04, c.b * 1.04, c.deep * 1.12)
        k = np.linalg.norm(q, axis=1)
        d = np.maximum(d, (1 - k) * min(c.a, c.b, c.deep))
    return d


# guns: (chart x, y, above or below)
LIMB = lambda i, t: tuple(ARMS[i].at[int(t * (len(ARMS[i].at) - 1))][:2]) + (1,)
HEAVY = [(-190, -590, 1), (205, -640, 1), LIMB(3, 0.15), LIMB(2, 0.15), (-170, 600, 1), (185, 640, 1), (-560, 150, 1), (590, 110, 1), (-230, -520, -1), (330, -230, -1), (-420, 300, -1), (100, 560, -1)]
MID = [(-80, -790, 1), (95, -480, 1), (-150, -140, 1), (225, -60, 1), LIMB(3, 0.45), LIMB(2, 0.45), LIMB(5, 0.45), LIMB(4, 0.45), LIMB(7, 0.5), LIMB(6, 0.5), (480, 60, -1), (-120, 230, -1)]
RACK = [(-190, -370, 1), (130, -230, 1), (-250, 330, 1), (235, 480, 1), (110, -40, -1), (-460, 40, -1)]
GUNS = []
for kind, rows in (('YKH', HEAVY), ('YKM', MID), ('RS', RACK)):
    for i, (x, y, up) in enumerate(rows):
        p, n = drop(x, y, up)
        assert abs(p[2]) < 500, (kind, i, 'has no hull under it')
        out = unit(V3(x, min(y * 0.6 - 420, -0.25 * abs(x)), 0))  # outward, and to the front
        GUNS.append((f'{kind}_{i:02d}', kind, p, n, out))

# veins: from the brain to the organs, and out along the limbs
def vein(points, up=1):
    q = bezier(points, 26)
    return drops(q, up)[0]


def limb(i, t0, t1, start, up=1):
    """Out along the middle of a limb, from an organ."""
    c = ARMS[i].at[:, :2]
    t = np.linspace(t0, t1, 24) * (len(c) - 1)
    at = np.stack([np.interp(t, np.arange(len(c)), c[:, k]) for k in (0, 1)], 1)
    lead = np.linspace(start, at[0], 9)[:-1]
    return drops(np.concatenate([lead, at]), up)[0]


VEINS = [
    vein([(-60, -20), (-120, -200), (-220, -160), (-270, -220)]),
    vein([(70, -20), (120, -190), (200, -350), (260, -310)]),
    vein([(-160, 240), (-240, 360), (-260, 300), (-320, 380)]),
    vein([(160, 210), (240, 170), (300, 310), (330, 350)]),
    vein([(0, -20), (30, -380), (-40, -580), (10, -900)]),
    vein([(-20, 370), (30, 500), (-30, 700), (10, 880)]),
    limb(2, 0.04, 0.80, (330, -340)), limb(3, 0.04, 0.80, (-345, -270)), limb(4, 0.05, 0.78, (400, 380)), limb(5, 0.05, 0.85, (-385, 420)),
    limb(6, 0.0, 0.75, (150, 560)), limb(7, 0.0, 0.75, (-160, 570)),
    vein([(-190, -110), (-60, 60), (100, 140), (220, 260)], -1),
    vein([(-240, -170), (-140, -290), (-100, -330), (-60, -370)], -1),
    limb(5, 0.0, 0.7, (-270, -60), -1), limb(4, 0.0, 0.7, (280, 320), -1),
]
VEINS = [v[(np.linalg.norm(v[:, None] - np.array([c.p for c in PITS]), axis=-1) - np.array([c.r * 1.22 for c in PITS])).min(1) > 0] for v in VEINS]
assert all(len(v) > 3 and np.abs(v[:, 2]).max() < 500 for v in VEINS), 'a vein leaves the ship'
VEIN_PTS = np.concatenate(VEINS)
say('places')

# ==== the mesh, as it grows ========================================================================================
REG = {  # where on the sheet each piece lies: x, y, width, height
    'ground': (0, 0, 2048, 2048),
    'plate0': (2048, 0, 1024, 1024), 'plate1': (3072, 0, 1024, 1024), 'plate2': (2048, 1024, 1024, 1024),
    'plate3': (3072, 1024, 1024, 1024), 'plate4': (0, 2048, 1024, 1024), 'plate5': (1024, 2048, 1024, 1024),
    'flesh': (2048, 2048, 1024, 1024), 'brain': (3072, 2048, 1024, 1024), 'collar': (0, 3072, 2048, 512),
    'spine': (0, 3584, 1024, 512), 'throat': (1024, 3584, 1024, 512), 'organ': (2048, 3072, 1024, 1024),
    'branch': (3072, 3072, 256, 1024), 'vein': (3328, 3072, 256, 1024), 'skirt': (3584, 3072, 512, 1024),
}
GUT = 64  # the ground goes on past its edge by this much
DENSE = 2.5
TILE = (2048 - 2 * GUT) / DENSE
P_, UV_, GL_, F_, G_ = [], [], [], [], []
count = group = 0


def put(p, uv, f, glow=None):
    """Corners, their places on the sheet (dots), triangles, and how they glow."""
    global count, group
    P_.append(np.asarray(p, float))
    UV_.append(np.asarray(uv, float) / 4096)
    GL_.append(np.zeros((len(p), 3)) if glow is None else np.asarray(glow, float))
    F_.append(np.asarray(f, int) + count)
    G_.append(np.full(len(p), group))
    count += len(p)


def new_part():
    global group
    group += 1


def grid(p, region, u, v, out, glow=None):
    """A net of points (rows by columns) on a piece of the sheet; `out`: a way it should look, for each point or for all."""
    a, b = p.shape[:2]
    x, y, w, h = REG[region]
    pad = 3
    uv = np.stack([x + pad + np.clip(u, 0, 1) * (w - 2 * pad), y + pad + np.clip(v, 0, 1) * (h - 2 * pad)], -1)
    i = np.arange(a * b).reshape(a, b)
    q = np.stack([i[:-1, :-1], i[1:, :-1], i[1:, 1:], i[:-1, 1:]], -1).reshape(-1, 4)
    f = np.concatenate([q[:, [0, 1, 2]], q[:, [0, 2, 3]]])
    flat = p.reshape(-1, 3)
    n = np.cross(flat[f[:, 1]] - flat[f[:, 0]], flat[f[:, 2]] - flat[f[:, 0]])
    f, n = f[np.linalg.norm(n, axis=1) > 1e-3], n[np.linalg.norm(n, axis=1) > 1e-3]
    o = np.broadcast_to(out, p.shape).reshape(-1, 3)[f].mean(1)
    if (n * o).sum() < 0:
        f = f[:, ::-1]
    put(flat, uv.reshape(-1, 2), f, None if glow is None else np.broadcast_to(glow, p.shape).reshape(-1, 3))


# ---- the pits, their collars and what sits in them --------------------------------------------------------------
def ring_noise(n, seed, rough=(1, 0.6, 0.4)):
    a = np.linspace(0, 2 * math.pi, n + 1)
    r = np.random.default_rng(seed)
    s = sum(k * np.cos((i * 2 + 2 + r.integers(0, 2)) * a + r.uniform(0, 6.3)) for i, k in enumerate(rough))
    return s / sum(rough)


def spike(base, way, bend, length, r, sides=8, rings=6, glow=None, flat=1.0, region='spine'):
    """A thorn: from `base` along `way`, turning toward `bend`."""
    new_part()
    t = np.linspace(0, 1, rings + 1)
    way, bend = unit(np.array(way, float)), np.array(bend, float)
    c = base + (way * t[:, None] + bend * (t**2)[:, None] * 0.5) * length
    tan = unit(way + bend * t[:, None])
    s = unit(np.cross(tan, way + V3(0.13, 0.31, 0.52)))
    e = np.cross(s, tan)
    rad = r * (1 - t) ** 0.8 * (1 + 0.12 * np.sin(t * 19 + r))
    rad[-1] = 0
    for half in (0, 1):
        a = np.linspace(0, math.pi, sides // 2 + 1) + half * math.pi
        p = c[:, None] + rad[:, None, None] * (np.cos(a)[None, :, None] * s[:, None] * flat + np.sin(a)[None, :, None] * e[:, None])
        u = np.broadcast_to(t[:, None], p.shape[:2])
        v = np.broadcast_to(np.linspace(0, 1, len(a))[None] if not half else np.linspace(1, 0, len(a))[None], p.shape[:2])
        grid(p, region, u, v, p - c[:, None] + 1e-3 * tan[:, None], glow)


def dome(c, f, r, h, region, rings=9, seg=24, bump=0.06, glow=None, seed=0, under=0.35, cleft=0.0):
    """A swelling: a dome with a little of its underside."""
    new_part()
    th = np.linspace(0, math.pi * (0.5 + under * 0.5), rings + 1)
    a = np.linspace(0, 2 * math.pi, seg + 1)
    wob = 1 + bump * ring_noise(seg, seed)[None] * np.sin(th)[:, None]
    x, y, z = np.sin(th)[:, None] * np.cos(a) * wob, np.sin(th)[:, None] * np.sin(a) * wob, np.cos(th)[:, None] * np.ones_like(a)
    if cleft:
        wave = 0.05 * np.sin(y * 7)
        z = z * (1 - cleft * np.exp(-(((x + wave) / 0.12) ** 2))) * (1 + 0.05 * np.sin(x * 15 + 2 * np.sin(y * 6)) * np.cos(y * 13 + x * 4))
    p = c + r * x[..., None] * f[0] + r * y[..., None] * f[1] + h * z[..., None] * f[2]
    k = (th / th[-1])[:, None] * 0.49
    grid(p, region, 0.5 + k * np.cos(a), 0.5 + k * np.sin(a), p - c, glow)


def around(pit, prof, region, seg, reps, wob=0.0, tooth=0.0, teeth=0, seed=0, glow=None, hug=True):
    """Turned about a pit's middle, stretched to its shape. prof: (share of its radius, height, place down the sheet)."""
    new_part()
    a = np.linspace(0, 2 * math.pi, seg + 1)
    n1 = ring_noise(seg, seed + 5)
    jag = np.abs(((a / (2 * math.pi) * teeth) % 1) - 0.5) * 2 if teeth else a * 0
    jag = (1 - jag) ** 1.6 * (0.6 + 0.4 * ring_noise(seg, seed + 9, (1, 1, 1)))
    rows = []
    for k, h, _ in prof:
        rr = k * (1 + wob * n1 * (0.3 + 0.7 * min(k, 1)))
        q = pit.p + (rr * pit.a * np.cos(a))[:, None] * pit.f[0] + (rr * pit.b * np.sin(a))[:, None] * pit.f[1]
        lift = h * (1 + 0.25 * n1) + tooth * jag * max(0, 1 - abs(k - 1.06) / 0.1)
        if hug and k > 0.93:
            q, n = settle(q)
            q = q + n * lift[:, None]
        else:
            edge, n = settle(pit.p + (0.96 * pit.a * np.cos(a))[:, None] * pit.f[0] + (0.96 * pit.b * np.sin(a))[:, None] * pit.f[1])
            base = ((edge - pit.p) @ pit.n) * smooth(k, 0.2, 1.0)
            q = q + pit.n * (base + h)[:, None]
        rows.append(q)
    p = np.stack(rows)  # rows go outward or inward, columns round
    vv = np.array([v for _, _, v in prof])
    each = seg // reps
    out = pit.n if region == 'collar' else pit.n * 0.4 + unit(pit.p - p + 1e-3)
    for i in range(reps):
        s = slice(i * each, (i + 1) * each + 1)
        u = np.broadcast_to(np.linspace(0, 1, each + 1), (len(prof), each + 1))
        o = np.broadcast_to(out, p.shape)[:, s]
        g = None if glow is None else np.array([glow(k) for k, _, _ in prof])[:, None] * np.ones((1, each + 1, 1))
        grid(p[:, s], region, u, np.broadcast_to(vv[:, None], u.shape), o, g)


for i, c in enumerate(PITS):
    s = min(c.a, c.b)
    big = c.kind == 'brain'
    collar = [(1.62 if not big else 1.42, -9, 1.0), (1.38 if not big else 1.28, 0.10 * s, 0.8), (1.18, 0.20 * s, 0.6), (1.07, 0.27 * s, 0.42), (1.0, 0.20 * s, 0.22), (0.95, 0.02 * s, 0.05)]
    seg = 24 if not c.name else 40 if not big and c.kind != 'maw' else 56
    around(c, collar, 'collar', seg, 1 if seg == 24 else 2 if seg == 40 else 4, 0.07, 0.24 * s, seg // 4, i * 7)
    lit = {'basal': VIOLET * 0.9, 'brain': VIOLET * 0.8, 'maw': VIOLET * 0.75 + EMBER * 0.12, 'engine': VIOLET * 1.3}[c.kind]
    d = c.deep
    wall = [(0.965, 0.10 * s, 0.0), (0.93, -0.15 * d, 0.18), (0.86, -0.4 * d, 0.4), (0.72, -0.7 * d, 0.62), (0.45, -0.92 * d, 0.84), (0.0, -1.0 * d, 1.0)]
    around(c, wall, 'throat', seg, 2 if seg == 24 else 4 if seg == 40 else 7, 0.07, seed=i * 7, glow=lambda k: lit * smooth(1 - k, 0.0, 0.5), hug=False)
    r = np.random.default_rng(40 + i)
    if c.kind == 'basal':
        g = VIOLET * 0.9
        dome(c.p - c.n * 0.62 * d, c.f, s * 0.60, s * 0.66, 'organ', *((9, 24) if c.name else (7, 16)), 0.08, g, i)
        for j in range(5 if c.name else 3):
            a = i * 1.7 + j * 1.0 + r.uniform(-0.35, 0.35)
            rr = (0.36, 0.13, 0.26, 0.17, 0.21)[j] * s * r.uniform(0.85, 1.15)
            dome(c.p + (c.f[0] * math.cos(a) + c.f[1] * math.sin(a)) * s * r.uniform(0.58, 0.74) - c.n * (0.52 * d - rr * 0.4), c.f, rr, rr, 'organ', 5, 10 if c.name else 9, 0.05, g, i + j)
    if c.kind == 'engine':
        for j, (x, y, k) in enumerate(((0, 0.05, 0.62), (-0.52, 0.12, 0.45), (0.52, 0.1, 0.45), (-0.27, -0.42, 0.33), (0.28, -0.42, 0.33), (-0.26, 0.55, 0.28), (0.27, 0.55, 0.28), (-0.78, -0.12, 0.25), (0.78, -0.12, 0.25))):
            rr = k * c.b
            dome(c.p + c.f[0] * x * c.a + c.f[1] * y * c.b - c.n * (d * 0.35 - 14), c.f, rr, rr * 1.15, 'organ', 6, 16, 0.05, VIOLET * 1.35, i + j)
    if c.kind == 'brain':
        dome(c.p - c.n * 0.55 * d, c.f, s * 0.80, s * 0.92, 'brain', 16, 44, 0.05, V3(0.52, 0.22, 1.0) * 0.95, 3, cleft=0.17)
        for j in range(11):  # what holds it down
            a = (j + 0.5) / 11 * 2 * math.pi + r.uniform(-0.08, 0.08)
            o = c.f[0] * math.cos(a) + c.f[1] * math.sin(a)
            b, n = settle([c.p + o * c.a * 1.12])
            spike(b[0] - n[0] * 14, n[0] * 1.0 + o * 0.35, -o * 1.75 - c.n * 0.35, s * r.uniform(0.95, 1.2), s * 0.125, 8, 8)
    if c.kind == 'maw':
        m = 26 if c.name == 'Docking_Bay_00' else 18
        for j in range(m):
            a = (j + r.uniform(0.3, 0.7)) / m * 2 * math.pi
            o = c.f[0] * math.cos(a) * c.a + c.f[1] * math.sin(a) * c.b
            b, n = settle([c.p + o * 1.03])
            long_ = s * r.uniform(0.5, 1.0) * (0.6 + 0.6 * abs(math.sin(a)))
            spike(b[0] - n[0] * 6, c.n * 1.0 - unit(o) * 0.25, -unit(o) * 0.95, long_, s * 0.13, 6, 4)
say('pits', count)


# ---- guns: horns of coral with an ember down the bore -------------------------------------------------------------
BONES = [(n, 0 if i else -1, np.eye(4)[:3]) for i, n in enumerate(('Root', 'Hull', 'Collision', 'Lights'))]


def bone(name, at, fore, up):
    """A gun's bone looks along its own -Y, its +Z off the hull."""
    y = -unit(np.array(fore, float))
    z = unit(np.array(up, float) - y * np.dot(up, y))
    BONES.append((name, 0, np.stack([np.cross(y, z), y, z, np.array(at, float)], 1)))


def horn(base, n, way, long_, r, bore=0.46, seg=16, glow=EMBER * 0.9, seed=0):
    """A stubby horn: rises off the hull and bends along `way`; returns its mouth and the way it looks."""
    new_part()
    t = np.array([0, 0.13, 0.32, 0.55, 0.84, 1.0, 0.97, 0.82, 0.6])
    k = np.array([2.4, 1.85, 1.42, 1.36, 0.95, 1.06, bore * 1.18, bore * 0.8, 0.02])
    vv = np.array([1.0, 0.8, 0.62, 0.45, 0.33, 0.22, 0.1, 0.05, 0.0])
    c = base + (n * (t * 0.95)[:, None] + way * (0.75 * t**1.7)[:, None]) * long_
    tan = unit(n * 0.95 + way * (0.75 * 1.7 * t**0.7)[:, None])
    s = unit(np.cross(tan, V3(*way) + n * 0.01))
    e = np.cross(s, tan)
    a = np.linspace(0, 2 * math.pi, seg + 1)
    k = k[:, None] * (1 + 0.16 * ring_noise(seg, seed)[None] * np.linspace(1.5, 0.7, 9)[:, None])
    p = c[:, None] + r * k[..., None] * (np.cos(a)[None, :, None] * s[:, None] + np.sin(a)[None, :, None] * e[:, None])
    p[5] += tan[5] * (r * 0.55 * ring_noise(seg, seed + 3, (0.4, 0.8, 1.0)))[:, None]  # no mouth is cut straight
    u = np.broadcast_to((seed * 0.37 % 0.6) + 0.3 * (1 - np.abs(np.linspace(-1, 1, seg + 1))), p.shape[:2])  # there and back, so its ends meet
    v = np.broadcast_to(vv[:, None], p.shape[:2])
    o = p - c[:, None] + tan[:, None] * 1e-2
    grid(p[:6], 'flesh', u[:6], v[:6], o[:6])
    grid(p[5:7], 'flesh', u[5:7], v[5:7], tan[5:7, None] * np.ones((1, seg + 1, 1)))
    vb = np.array([0.35, 0.7, 1.0])[:, None] * np.ones((1, seg + 1))
    grid(p[6:], 'throat', u[6:], vb, -o[6:] + tan[6:, None] * r * 0.5, np.array([0.5, 1.0, 1.6])[:, None, None] * glow)
    return c[5], tan[5]


for i, (name, kind, p, n, out) in enumerate(GUNS):
    r = np.random.default_rng(300 + i)
    way = unit(out - n * np.dot(out, n))
    if kind == 'RS':
        f = frame(n, way)
        for j in range(7):
            a = j * math.pi / 3
            o = (f[0] * math.cos(a) + f[1] * math.sin(a)) * (40 if j < 6 else 0)
            b, m = settle([p + o])
            at, look = horn(b[0] - m[0] * 6, m[0], way * 0.5, 34 + r.uniform(-6, 8) + (8 if j == 6 else 0), 11, 0.6, 8, EMBER * 0.85, i + j)
        bone(name, p + n * 44, unit(n * 0.5 + way), n)
        continue
    L, R = (104, 27) if kind == 'YKH' else (64, 17)
    at, look = horn(p - n * 10, n, way, L, R, 0.60, 16 if kind == 'YKH' else 12, EMBER * 0.95, i)
    for j in range(5 if kind == 'YKH' else 3):  # thorns at its foot
        a = j * 2 * math.pi / (5 if kind == 'YKH' else 3) + 0.7
        o = frame(n, way)[0] * math.cos(a) + frame(n, way)[1] * math.sin(a)
        b, m = settle([p + o * R * 1.9])
        spike(b[0] - m[0] * 5, m[0] + o * 0.7, -o * 0.5, L * r.uniform(0.4, 0.65), R * 0.34, 6, 4)
    bone(name, at + look * 2, way * 0.9 + look * 0.4, n)
for c in PITS:
    if not c.name:
        continue
    if c.kind == 'basal':
        bone(c.name, c.p + c.n * 6, unit(V3(c.p[0], c.p[1] * 0.6 - 420, 0)), c.n)
    elif c.kind == 'maw':
        bone(c.name, c.p + c.n * 20, c.n, c.f[1])
    elif c.kind == 'engine':
        BONES.append((c.name, 0, np.concatenate([np.eye(3), (c.p + c.n * 10)[:, None]], 1)))
    else:
        bone(c.name, c.p + c.n * (0.92 * c.a - 0.55 * c.deep), FORE, c.n)
say('guns', count)

# ---- shell plates --------------------------------------------------------------------------------------------------
KEEP = np.array([[*c.p, c.r * 1.12] for c in PITS] + [[*p, {'YKH': 58, 'YKM': 36, 'RS': 62}[k]] for _, k, p, n, o in GUNS])


def flow(p, n):
    """Which way the plates' tips point: aft and outward, along a limb where there is one."""
    d = np.stack([p[:, 0] * 0.0011, 0.62 + np.maximum(p[:, 1] - 100, -500) * 0.0007, p[:, 2] * 0], 1)
    d[:, 1] = np.maximum(d[:, 1], 0.32)
    core = np.minimum(ellipsoid(p, *CORE), ellipsoid(p, *HEAD))
    size = np.interp(-core, [-60, 60], [0, 1]) * 0
    size += 1.0
    near = np.full(len(p), 1e9)
    for a in ARMS:
        dist, t = a(p)
        i = np.clip(t * (len(a.at) - 1), 0, len(a.at) - 1.001)
        k = i.astype(int)
        tan = unit(a.at[k + 1] - a.at[k])
        on = (dist < near) & (core > 10)
        w = smooth(core, 10, 130)[:, None]
        d = np.where(on[:, None], unit(d) * (1 - w) + tan * w, d)
        rad = a.r[k]
        size = np.where(on, 1 + (np.clip(rad / 150, 0.26, 1.0) - 1) * w[:, 0], size)
        near = np.where(on, dist, near)
    d = d - n * (d * n).sum(1)[:, None]
    return unit(d), size


chart = []  # where plates may stand
q = np.stack([rng.uniform(-1400, 1400, 52000), rng.uniform(-1430, 1430, 52000), rng.choice([-260, 330], 52000, p=[0.36, 0.64])], 1)
flat = q * (1, 1, 0)
inside = BODY(flat + (0, 0, 10)) < -6
q = q[inside]
z = q[:, 2].copy()
sgn = np.sign(z)
w = np.stack([q[:, 0], q[:, 1], sgn * 420], 1)
for _ in range(60):
    w[:, 2] -= sgn * np.maximum(BODY(w), 0) * 0.8
w, wn = settle(w, steps=2)
wd, ws = flow(w, wn)
bald = noise(w * (1, 1, 0.5), 330, 7)  # some of the hull has lost its shell
big = np.where(wn[:, 2] > 0, 1.0, 1.25)
PLATES = []
taken_p, taken_d, taken_n, taken_s = np.zeros((0, 3)), np.zeros((0, 3)), np.zeros((0, 3)), np.zeros(0)
why = [0] * 5
for i in range(len(w)):
    s = ws[i] * big[i] * (1.25 + 0.30 * hash3(w[i] * 0.013) if i < len(w) * 0.03 else 0.62 + 0.42 * hash3(w[i] * 0.013))
    if i < len(w) * 0.03 and (ws[i] < 0.9 or wn[i][2] < 0.2):
        continue
    L, W = 215 * s, 205 * s
    mid = w[i] + wd[i] * L * 0.42
    if (np.linalg.norm(KEEP[:, :3] - mid, axis=1) < KEEP[:, 3] + W * 0.22).any() or (np.linalg.norm(KEEP[:, :3] - w[i] - wd[i] * L * 0.95, axis=1) < KEEP[:, 3] + 6).any():
        why[0] += 1
        continue
    if bald[i] > 0.70 and ws[i] > 0.8:
        why[1] += 1
        continue
    if np.linalg.norm(VEIN_PTS - mid, axis=1).min() < W * 0.24 + 17:
        why[2] += 1
        continue
    if len(taken_p):
        o = taken_p - w[i]
        near = (taken_n @ wn[i]) > 0.1
        side = np.cross(wn[i], wd[i])
        m = (s + taken_s) / 2 * 210
        if (near & (((o @ wd[i]) / (m * 0.50)) ** 2 + ((o @ side) / (m * 0.68)) ** 2 + ((o @ wn[i]) / (m * 0.6)) ** 2 < 1)).any():
            why[3] += 1
            continue
    PLATES.append((w[i], wd[i], wn[i], L, W))
    taken_p, taken_d, taken_n, taken_s = np.vstack([taken_p, w[i]]), np.vstack([taken_d, wd[i]]), np.vstack([taken_n, wn[i]]), np.append(taken_s, s)
say('plates', len(PLATES), 'of', len(w), 'turned down', why)

S = np.array([-1, -0.84, -0.66, -0.55, -0.42, -0.22, -0.07, 0, 0.07, 0.22, 0.42, 0.55, 0.66, 0.84, 1.0])
SHAPES = [  # how long a plate is across its width: one thorn, three, a broken edge
    lambda s: 1 - 0.42 * np.abs(s) ** 1.7 + 0.30 * np.maximum(0, 1 - np.abs(s) / 0.24) ** 1.5,
    lambda s: 0.95 - 0.36 * np.abs(s) ** 1.9 + 0.26 * np.maximum(0, 1 - np.abs(s) / 0.22) ** 1.4 + 0.17 * np.maximum(0, 1 - np.abs(np.abs(s) - 0.55) / 0.14),
    lambda s: 0.92 - 0.40 * np.abs(s) ** 2.2 + 0.12 * np.maximum(0, 1 - np.abs(s + 0.2) / 0.3) - 0.10 * np.maximum(0, 1 - np.abs(s - 0.42) / 0.16),
]
COVER = []
for i, (p, d, n, L, W) in enumerate(PLATES):
    r = np.random.default_rng(1000 + i)
    side = np.cross(n, d)
    fine = int(L > 120) + int(L > 240) - int(n[2] < -0.2)  # fewer points where they are small, or below, where few look
    nv = (4, 4, 5, 7)[fine + 1]
    ss = S[[[0, 3, 7, 11, 14], [0, 2, 4, 7, 10, 12, 14], [0, 2, 3, 4, 5, 7, 9, 10, 11, 12, 14], range(15)][fine + 1]]
    v = np.linspace(0, 1, nv + 1) ** 0.92
    kind = r.choice(3, p=[0.45, 0.33, 0.22])
    long_ = SHAPES[kind](ss) + r.normal(0, 0.028, len(ss)) * (np.abs(ss) > 0.05)
    x = ss[None] * (0.80 + 0.36 * v - 0.26 * v**2)[:, None] * W * 0.56
    y = v[:, None] * long_[None] * L
    q = p + x[..., None] * side + y[..., None] * d
    q, m = settle(q.reshape(-1, 3), steps=4)
    q, m = q.reshape(*x.shape, 3), unit(m.reshape(*x.shape, 3) * 0.7 + n * 0.3)
    if np.linalg.norm(q - (p + x[..., None] * side + y[..., None] * d), axis=-1).max() > L * 0.8 or (m @ n).min() < -0.25 or np.linalg.norm(np.diff(q, axis=1), axis=-1).max() > W * 0.42 or (np.linalg.norm(q[2:].reshape(-1, 1, 3) - KEEP[None, :len(PITS), :3], axis=-1) < KEEP[None, :len(PITS), 3] * 1.06).any():
        continue  # it would hang over nothing
    lift = L * r.uniform(0.14, 0.21)
    a = np.abs(ss)[None]
    h = -12 * min(1, L / 200) + lift * v[:, None] ** 1.35 + (1 - a) ** 1.6 * L * 0.085 * np.sin(np.minimum(v * 1.5, 1.57))[:, None]
    h = h + (long_ - (1 - 0.42 * np.abs(ss) ** 1.7))[None].clip(0) * v[:, None] ** 4 * L * 0.42  # thorns turn up
    h = h + L * 0.02 * (noise(q.reshape(-1, 3), L * 0.22, i % 7).reshape(x.shape) - 0.5) * 2.0
    e = q + m * h[..., None]
    shade_ = noise(p[None], 520, 11)[0] * 7.5 - 0.9 + r.normal(0, 0.9) + (2.2 if n[2] < -0.2 else 0)  # dark and pale plates keep together; below, where little light comes, the pale
    face = 'plate%d' % (3, 0, 5, 1, 4, 2)[int(np.clip(shade_, 0, 5))]
    u = np.broadcast_to((ss + 1) / 2, x.shape)
    if r.random() < 0.5:
        u = 1 - u
    vv = np.broadcast_to(v[:, None], x.shape)
    near = np.linalg.norm(KEEP[:len(PITS), None, None, :3] - e[None], axis=-1) - KEEP[:len(PITS), 3][:, None, None]  # the organs' light in its cracks
    g = np.clip(1 - near.min(0) / 300, 0, 1) ** 1.6
    vn = np.clip(1 - np.linalg.norm(VEIN_PTS[None, None] - e[:, :, None], axis=-1).min(-1) / 110, 0, 1) ** 1.5 * 0.6
    ember = 1.0 if r.random() < 0.25 else 0.0
    new_part()
    grid(e, face, u, vv, m, np.maximum(g, vn)[..., None] * VIOLET + ember * 0.6 * V3(1.0, 0.42, 0.08) * ((1 - vv) * np.clip(1 - 4 * np.maximum(g, vn), 0, 1))[..., None])
    new_part()  # its thick edge, and back under it
    th = L * 0.10
    e1 = e[-1] - m[-1] * th - d * L * 0.015
    e2 = e[nv - 2] - m[nv - 2] * th * 1.25  # near enough to the edge that it can't come out through the top
    uu = np.broadcast_to((ss + 1) / 2, (3, len(ss)))
    grid(np.stack([e[-1], e1, e2]), 'skirt', uu, np.array([0, 0.18, 1.0])[:, None] * np.ones((1, len(ss))), np.stack([d * 1.0 + n * 0, d - n * 0.2, -n + d * 0.3])[:, None] * np.ones((1, len(ss), 1)))
    COVER.append((p, d, side, n, L, W))
say('plates done', count)

# ---- spines: a crest down the back, thorns along the limbs ------------------------------------------------------------
r = np.random.default_rng(77)
for y in (-960, -890, -815, -735, -650, -560, -465, -365, -260, -155, 425, 500, 575, 650, 725, 800, 870):
    for x in (-46, 46) if y < -200 else (0,):
        p, n = drop(x + r.uniform(-14, 14), y + r.uniform(-20, 20))
        if (np.linalg.norm(KEEP[:, :3] - p, axis=1) < KEEP[:, 3]).any():
            continue
        s = np.interp(y, [-960, -400, -155, 425, 870], [0.30, 0.8, 1.0, 0.95, 0.35]) * r.uniform(0.75, 1.2)
        spike(p - n * 14, n + V3(np.sign(x) * 0.22, 0.25, 0), V3(0, 1.25, -0.12), 205 * s, 25 * s, 8, 7, flat=0.62)
for a in ARMS:
    for t in np.arange(0.22, 0.95, 0.06):
        i = t * (len(a.at) - 1)
        k = min(int(i), len(a.at) - 2)
        c, tan = a.at[k] + (a.at[k + 1] - a.at[k]) * (i - k), unit(a.at[k + 1] - a.at[k])
        out = unit(np.cross(tan, V3(0, 0, 1)))
        out *= np.sign(out @ (c - V3(0, 100, 0)) + 1e-6)
        rad = np.interp(i, np.arange(len(a.r)), a.r)
        for sgn_, prob in ((1, 0.72), (-1, 0.22)):
            if r.random() > prob:
                continue
            p, n = shine_in(c + out * sgn_ * (rad + 160), -out * sgn_)
            if (np.linalg.norm(KEEP[:, :3] - p, axis=1) < KEEP[:, 3]).any() or np.linalg.norm(p - c) > rad * 1.6 + 14:
                continue
            s = (0.30 + 0.62 * rad / 150) * r.choice([0.45, 0.7, 1.0, 1.5], p=[0.3, 0.3, 0.27, 0.13])
            spike(p - n * 12, out * sgn_ + tan * 0.55 + V3(0, 0, r.uniform(-0.15, 0.35)), tan * 1.1 - V3(0, 0, 0.25), 165 * s, 21 * s, 6, 4, flat=1.0)
for a in ARMS:
    if a.r[-1] > 30:
        continue
    k = int(len(a.at) * 0.84)
    tan = unit(a.at[-1] - a.at[k])
    turn = unit(a.at[-1] - a.at[-2]) - unit(a.at[k] - a.at[k - 1])
    spike(a.at[k], tan, turn * 1.2 - V3(0, 0, 0.2), np.linalg.norm(a.at[-1] - a.at[k]) + 95, max(a.r[k] * 0.80, 36), 10, 9, flat=1.1)
say('spines', count)

# ---- veins: roots that lie on the hull, lit along the seam -------------------------------------------------------------
for i, path in enumerate(VEINS):
    at = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))])
    n = int(at[-1] / 21) + 2
    t = np.linspace(0, at[-1], n)
    c = np.stack([np.interp(t, at, path[:, k]) for k in range(3)], 1)
    wob = np.stack([np.sin(t / 47 + i) * 8 + np.sin(t / 110 + 2 * i) * 13, np.cos(t / 53 + i) * 9, t * 0], 1)
    c, m = settle(c + wob)
    for k in range(2):
        c[1:-1] = (c[:-2] + 2 * c[1:-1] + c[2:]) / 4
    tan = unit(np.gradient(c, axis=0))
    s = unit(np.cross(tan, m))
    rad = np.interp(np.linspace(0, 1, n), [0, 0.08, 0.7, 1], [5, 19, 13, 3]) * (1 + 0.16 * np.sin(t / 33 + i))
    for off, k, cols in ((0, 1.0, 7), (1, 0.42, 4), (-1, 0.5, 4)):  # the vein and two thin ones that wind beside it
        new_part()
        cc = c + s * (off * (36 + 14 * np.sin(t / 71 + i + off)))[:, None]
        cc, mm = settle(cc, steps=2) if off else (c, m)
        a = np.linspace(-0.25, math.pi + 0.25, cols)
        p = cc[:, None] + (rad * k)[:, None, None] * (np.cos(a)[None, :, None] * s[:, None] * 1.25 + np.sin(a)[None, :, None] * mm[:, None] * 0.95) + (mm * np.interp(np.linspace(0, 1, n), [0, 0.07, 0.9, 1], [-22, 1, 1, -14])[:, None])[:, None]
        reps = max(1, round(at[-1] / 260))
        fade = np.interp(np.linspace(0, 1, n), [0, 0.06, 0.6, 1], [0.3, 1, 0.8, 0.2]) * (0.85 if off == 0 else 0.6)
        for j in range(reps):
            sl = slice(j * (n - 1) // reps, (j + 1) * (n - 1) // reps + 1)
            m_ = sl.stop - sl.start
            grid(p[sl], 'vein', np.linspace(0, 1, cols)[None] * np.ones((m_, 1)), np.linspace(0, 1, m_)[:, None] * np.ones((1, cols)), mm[sl, None] * np.ones((1, cols, 1)), fade[sl, None, None] * VIOLET)

# ---- branches of living coral, ember at the tips: a few, in the shelter of the limbs --------------------------------------
def branch(p, way, up, long_, r_, depth):
    b = unit(np.random.default_rng(int(abs(p @ V3(3, 5, 7)) * 10) % 99991).normal(size=3)) * 0.5
    spike(p, way, b + up * 0.35, long_, r_, 6, 5, EMBER * 0.55, region='branch')
    if depth:
        for k, sg in ((0.35, 1), (0.6, -1), (0.8, 1)):
            q = p + unit(way) * long_ * k + (b + up * 0.35) * (k * k * 0.5 * long_)
            branch(q, unit(way) + np.cross(unit(way), up) * sg * 0.9, up, long_ * (0.62 - 0.2 * k), r_ * 0.6, depth - 1)


for x, y, z in ((800, 20, 0), (-800, 30, 0), (640, 620, 0), (-660, 640, 0), (440, -760, 0), (-430, -740, 0), (90, 1080, 0), (-120, 1080, 0)):
    c = V3(x, y, 0)
    for j in range(2):
        q = c + V3(rng.uniform(-60, 60), rng.uniform(-40, 40), 0)
        g, m = settle([q], steps=9)
        if m[0][2] ** 2 > 0.85 or (np.linalg.norm(KEEP[:, :3] - g[0], axis=1) < KEEP[:, 3]).any():
            continue
        branch(g[0] - m[0] * 4, m[0] + V3(0, 0.35, 0), V3(0, 0, 1), rng.uniform(70, 105), 7.5, 1)
say('veins and branches', count)
# ---- barnacles: small, in crowds, and so they tell how large the rest is
q = np.stack([rng.uniform(-1250, 1250, 260), rng.uniform(-1250, 1250, 260)], 1)
q = q[BODY(np.concatenate([q, np.full((260, 1), 10.0)], 1)) < -25]
for up in (1, -1):
    ps, ns = drops(q[::1 if up > 0 else 3], up)
    for p, n in zip(ps[:24], ns):
        if abs(p[2]) > 500 or (np.linalg.norm(KEEP[:, :3] - p, axis=1) < KEEP[:, 3]).any():
            continue
        f = frame(n, V3(0.3, 1, 0.2))
        m = rng.integers(3, 7)
        o = p + rng.normal(0, 21, (m, 1)) * f[0] + rng.normal(0, 21, (m, 1)) * f[1]
        o, ons = settle(o, steps=2)
        for c, on in zip(o, ons):
            R = rng.uniform(5, 13)
            if (np.linalg.norm(KEEP[:, :3] - c, axis=1) < KEEP[:, 3]).any():
                continue  # nothing grows over an open mouth
            g = frame(on + rng.normal(0, 0.18, 3), V3(1, 0.2, 0.1))
            g[2] = unit(g[2])
            a = np.linspace(0, 2 * math.pi, 7)
            ring = np.cos(a)[:, None] * g[0] + np.sin(a)[:, None] * g[1]
            new_part()
            tall = R * rng.uniform(1.0, 1.9)
            pp = np.stack([c + ring * R * 2.1 - on * 10, c + on * tall + ring * R * 0.62, c + on * (tall - R * 0.7) + ring * R * 0.05])
            grid(pp, 'collar', np.linspace(0, 0.25, 7)[None] * np.ones((3, 1)), np.array([0.95, 0.60, 0.02])[:, None] * np.ones((1, 7)), np.stack([ring, ring + on, on * np.ones_like(ring)]))
say('barnacles', count)

# ==== the bare coral: a net over the carved body ===============================================================================
def net(f, cell, lo, hi):
    """Surface nets: one point in each cell the surface passes through, joined into quads."""
    ax = [np.arange(l, h + cell, cell) for l, h in zip(lo, hi)]
    shape = tuple(len(a) for a in ax)
    d = np.empty(shape, np.float32)
    X, Y = np.meshgrid(ax[0], ax[1], indexing='ij')
    for k, z_ in enumerate(ax[2]):
        d[:, :, k] = f(np.stack([X.ravel(), Y.ravel(), np.full(X.size, z_)], 1)).reshape(X.shape)
    neg = d < 0
    n = tuple(s - 1 for s in shape)
    tot, num = np.zeros((*n, 3), np.float32), np.zeros(n, np.int16)
    cor = lambda o: tuple(slice(o[a], o[a] + n[a]) for a in range(3))
    for axis in range(3):
        for o1 in (0, 1):
            for o2 in (0, 1):
                o = [o1, o2]
                o.insert(axis, 0)
                o_ = list(o)
                o_[axis] = 1
                a, b = d[cor(o)], d[cor(o_)]
                x = (a < 0) != (b < 0)
                t = np.where(x, a / np.where(x, a - b, 1), 0)
                at = np.zeros((*n, 3), np.float32) + np.array(o, np.float32)
                at[..., axis] = t
                tot += at * x[..., None]
                num += x
    has = num > 0
    idx = np.full(n, -1)
    idx[has] = np.arange(has.sum())
    p = (np.argwhere(has) + tot[has] / num[has][:, None]) * cell + np.array(lo)
    quads = []
    for axis in range(3):
        u, v_ = [a for a in range(3) if a != axis]
        a, b = np.moveaxis(neg, axis, 0)[:-1], np.moveaxis(neg, axis, 0)[1:]
        x = np.argwhere(a != b)
        x = x[(x[:, 1:] > 0).all(1) & (x[:, 1] < shape[u] - 1) & (x[:, 2] < shape[v_] - 1)]
        out_ = a[tuple(x.T)]
        ids = []
        for du, dv in ((1, 1), (0, 1), (0, 0), (1, 0)):
            c = np.empty_like(x)
            c[:, axis], c[:, u], c[:, v_] = x[:, 0], x[:, 1] - du, x[:, 2] - dv
            ids.append(idx[tuple(c.T)])
        qd = np.stack(ids, 1)
        flip = out_ if axis != 1 else ~out_
        qd[~flip] = qd[~flip][:, ::-1]
        quads.append(qd)
    return p, np.concatenate(quads)


CELL = 27.0
g, quads = net(carved, CELL, (-1440, -1500, -330), (1440, 1500, 420))
gn = np.empty_like(g)
for part in np.array_split(np.arange(len(g)), 8):
    g[part], gn[part] = settle(g[part], carved, 2)
smoothn = unit(slope(g, BODY, 10.0))
label = np.arange(len(g))
for _ in range(400):
    low = label[quads].min(1)
    new = label.copy()
    np.minimum.at(new, quads.ravel(), np.repeat(low, 4))
    new = new[new]
    if (new == label).all():
        break
    label = new
main = np.bincount(label[quads[:, 0]]).argmax()
quads = quads[label[quads[:, 0]] == main]
say('net', len(g), len(quads))
# craters and folds
r = np.random.default_rng(5)
c_at = g[r.choice(len(g), 900, replace=False)]
c_r = 26 + 48 * r.random(900) ** 2.6
ok, picked = np.ones(900, bool), []
for i in np.argsort(-c_r):
    if (np.linalg.norm(KEEP[:, :3] - c_at[i], axis=1) > KEEP[:, 3] + c_r[i] * 0.7).all() and all(np.linalg.norm(c_at[i] - c_at[j]) > (c_r[i] + c_r[j]) * 1.0 for j in picked) and np.linalg.norm(VEIN_PTS - c_at[i], axis=1).min() > c_r[i] + 22:
        picked.append(i)
fold = 1 - np.abs(noise(g, 74, 3) * 2 - 1)
up = 17 * (noise(g, 120, 2) - 0.5) + 15 * (fold**3 - 0.35) + 8 * (noise(g, 38, 4) - 0.5)
hollow = np.zeros(len(g))
for i in picked:
    t = np.linalg.norm(g - c_at[i], axis=1) / c_r[i]
    near = t < 2.2
    tt = t[near]
    up[near] = up[near] * (0.4 + 0.6 * smooth(tt, 0.9, 1.8)) + c_r[i] * (0.20 * np.exp(-(((tt - 1.0) / 0.24) ** 2)) - 0.42 * (1 - smooth(tt, 0.35, 1.0)))
    hollow[near] = np.maximum(hollow[near], 1 - smooth(tt, 0.4, 0.95))
far = np.min(np.linalg.norm((g[:, None] - KEEP[None, :, :3]), axis=-1) - KEEP[None, :, 3], axis=1)
up *= smooth(far, -10, 40) * 0.9 + 0.1
g += gn * up[:, None]
# what the plates hide goes
hid = np.zeros(len(g), bool)
for p, d, side, n, L, W in COVER:
    o = g - p
    x, y, z_ = o @ side, o @ d, o @ n
    hid |= (np.abs(x) < W * 0.40) & (y > L * 0.04) & (y < L * 0.50) & (np.abs(z_) < L * 0.3) & (gn @ n > 0.3)
quads = quads[~hid[quads].all(1)]
# inside a pit's mouth its own wall stands
inpit, deep = np.zeros(len(g), bool), np.zeros(len(g), bool)
for c in PITS:
    q = (g - c.p) @ c.f.T / (c.a * 0.99, c.b * 0.99, c.deep * 1.3)
    inpit |= np.linalg.norm(q, axis=1) < 1
    deep |= np.linalg.norm(q, axis=1) < 0.86
quads = quads[~(inpit[quads].all(1) | deep[quads].any(1))]
light_ = np.clip(1 - np.min(np.linalg.norm(g[:, None] - KEEP[None, :len(PITS), :3], axis=-1) - KEEP[None, :len(PITS), 3], axis=1) / 240, 0, 1) ** 1.4
vn = np.empty(len(g))
for part in np.array_split(np.arange(len(g)), 16):
    vn[part] = np.linalg.norm(g[part][:, None] - VEIN_PTS[None], axis=-1).min(1)
light_ = np.maximum(light_, np.clip(1 - vn / 95, 0, 1) ** 1.3 * 0.8)
hot = smooth(noise(g, 150, 9), 0.74, 0.88) * (light_ < 0.02)
glow = light_[:, None] * VIOLET + (hot * 0.7)[:, None] * EMBER + (hollow * 0.6 * (noise(g, 160, 6) > 0.66))[:, None] * VIOLET
# each face is painted from the side it looks to
co = g[quads]
fnorm = unit(smoothn[quads].mean(1))
own = unit(np.cross(co[:, 2] - co[:, 0], co[:, 3] - co[:, 1]))
fnorm = unit(fnorm + 0.9 * own * np.sign((own * fnorm).sum(1))[:, None])
axis = np.where(np.abs(fnorm[:, 2]) > 0.60, 2, np.where(np.abs(fnorm[:, 0]) > np.abs(fnorm[:, 1]), 0, 1))
co = g[quads]
uvw = np.where((axis == 2)[:, None, None], co[..., [0, 1]], np.where((axis == 0)[:, None, None], co[..., [1, 2]], co[..., [0, 2]]))
cellid = np.floor(uvw.min(1) / TILE + 1e-6)
loc = (uvw - cellid[:, None] * TILE) * DENSE + GUT
loc = np.clip(loc, 1, 2047)
key = np.concatenate([quads.reshape(-1, 1), np.repeat(axis, 4)[:, None], np.repeat(cellid, 4, 0)], 1).astype(np.int64)
_, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
inv = inv.reshape(-1, 4)
vi = quads.reshape(-1)[first]
new_part()
short = np.linalg.norm(co[:, 0] - co[:, 2], axis=1) < np.linalg.norm(co[:, 1] - co[:, 3], axis=1)
tri = np.concatenate([inv[short][:, [0, 1, 2]], inv[short][:, [0, 2, 3]], inv[~short][:, [0, 1, 3]], inv[~short][:, [1, 2, 3]]])
put(g[vi], loc.reshape(-1, 2)[first], tri, glow[vi])
say('ground', len(first), 'corners', len(tri), 'triangles; whole', count)

P, UV, GL, F, G = np.concatenate(P_), np.concatenate(UV_), np.concatenate(GL_), np.concatenate(F_), np.concatenate(G_)
lo, hi = P[np.unique(F)].min(0), P[np.unique(F)].max(0)
say('size', (hi - lo).round(), 'from', lo.round(), 'to', hi.round())


def shade(P, UV, F, G):
    """Smooth normals within each part, and the sheet's own two ways across the surface."""
    a, b, c = P[F[:, 0]], P[F[:, 1]], P[F[:, 2]]
    fn = np.cross(b - a, c - a)
    key = np.concatenate([np.round(P * 20), G[:, None]], 1).astype(np.int64)
    _, inv = np.unique(key, axis=0, return_inverse=True)
    inv = inv.ravel()
    N = np.zeros((inv.max() + 1, 3))
    for k in range(3):
        np.add.at(N, inv[F[:, k]], fn)
    N = unit(N[inv])
    d1, d2 = b - a, c - a
    u1, u2 = UV[F[:, 1]] - UV[F[:, 0]], UV[F[:, 2]] - UV[F[:, 0]]
    det = u1[:, 0] * u2[:, 1] - u2[:, 0] * u1[:, 1]
    det = np.where(np.abs(det) < 1e-12, np.inf, det)[:, None]
    T, B = np.zeros_like(P), np.zeros_like(P)
    w = np.linalg.norm(fn, axis=1)[:, None]
    ft, fb = unit((d1 * u2[:, 1:] - d2 * u1[:, 1:]) / det) * w, unit((d2 * u1[:, :1] - d1 * u2[:, :1]) / det) * w
    for k in range(3):
        np.add.at(T, F[:, k], ft)
        np.add.at(B, F[:, k], fb)
    T = unit(T - N * (T * N).sum(1)[:, None])
    B = B - N * (B * N).sum(1)[:, None]
    B = unit(B - T * (B * T).sum(1)[:, None])
    return N, T, B


N, T, B = shade(P, UV, F, G)

# ==== the sheet ================================================================================================================
def lattice(w, h, cx, cy, seed):
    """Smooth noise over w by h dots, cx by cy waves; it repeats at the edges."""
    r = np.random.default_rng(seed)
    a = r.uniform(0, 2 * math.pi, (cy, cx))
    gx, gy = np.cos(a), np.sin(a)
    x, y = (np.arange(w) + 0.5) * cx / w, (np.arange(h) + 0.5) * cy / h
    return lambda dx=0.0, dy=0.0: perlin(x[None] + dx, y[:, None] + dy, gx, gy)


def perlin(x, y, gx, gy):
    x, y = np.broadcast_arrays(x, y)
    xi, yi = np.floor(x), np.floor(y)
    fx, fy = (x - xi).astype(np.float32), (y - yi).astype(np.float32)
    xi, yi = xi.astype(int) % gx.shape[1], yi.astype(int) % gx.shape[0]
    x1, y1 = (xi + 1) % gx.shape[1], (yi + 1) % gx.shape[0]
    u, v = fx * fx * fx * (fx * (fx * 6 - 15) + 10), fy * fy * fy * (fy * (fy * 6 - 15) + 10)
    dot = lambda i, j, ax, ay: gx[j, i] * ax + gy[j, i] * ay
    a = dot(xi, yi, fx, fy) * (1 - u) + dot(x1, yi, fx - 1, fy) * u
    b = dot(xi, y1, fx, fy - 1) * (1 - u) + dot(x1, y1, fx - 1, fy - 1) * u
    return ((a * (1 - v) + b * v) * 1.5).astype(np.float32)


def fbm(w, h, cx, cy, seed, octaves=5, gain=0.5, dx=0.0, dy=0.0):
    s, k, t = 0, 1.0, 0
    for i in range(octaves):
        if cx * 2**i > w / 2 or cy * 2**i > h / 2:
            break
        s, t = s + k * lattice(w, h, cx * 2**i, cy * 2**i, seed + i)(dx * 2**i, dy * 2**i), t + k
        k *= gain
    return s / t


def cells(w, h, cx, cy, seed, dx=0.0, dy=0.0, jitter=0.9):
    """The distance to the nearest seed and to the next (in cells), and a number for whose it is; it repeats."""
    r = np.random.default_rng(seed)
    px, py, who = r.uniform(0.5 - jitter / 2, 0.5 + jitter / 2, (cy, cx)), r.uniform(0.5 - jitter / 2, 0.5 + jitter / 2, (cy, cx)), r.random((cy, cx))
    x, y = np.broadcast_arrays((np.arange(w) + 0.5)[None] * cx / w + dx, (np.arange(h) + 0.5)[:, None] * cy / h + dy)
    xi, yi = np.floor(x).astype(int), np.floor(y).astype(int)
    f1, f2, own = np.full(x.shape, 9, np.float32), np.full(x.shape, 9, np.float32), np.zeros(x.shape, np.float32)
    for j in (-1, 0, 1):
        for i in (-1, 0, 1):
            a, b = (xi + i) % cx, (yi + j) % cy
            d = np.hypot(xi + i + px[b, a] - x, yi + j + py[b, a] - y).astype(np.float32)
            near = d < f1
            f2 = np.where(near, f1, np.minimum(f2, d))
            own = np.where(near, who[b, a], own)
            f1 = np.where(near, d, f1)
    return f1, f2, own


def blur(a, s, wrap=True):
    """A soft picture of it; edges repeat, or are held."""
    if s < 0.3:
        return a
    n = 0 if wrap else int(s * 3) + 1
    b = np.pad(a, n, 'edge') if n else a
    fy, fx = np.fft.fftfreq(b.shape[0])[:, None], np.fft.rfftfreq(b.shape[1])[None]
    b = np.fft.irfft2(np.fft.rfft2(b) * np.exp(-2 * (math.pi * s) ** 2 * (fx * fx + fy * fy)), b.shape)
    return (b[n:-n, n:-n] if n else b).astype(np.float32)


mix = lambda a, b, t: a + (b - a) * np.clip(t, 0, 1)[..., None]
C = lambda *a: np.array(a, np.float32)
DEEPC, DARKC, MIDC, PALEC, BONEC = C(0.028, 0.026, 0.029), C(0.086, 0.083, 0.084), C(0.184, 0.175, 0.168), C(0.312, 0.298, 0.278), C(0.46, 0.43, 0.385)
UMBER, SLATE = C(0.185, 0.140, 0.100), C(0.150, 0.150, 0.175)


def coral(h, tone, wrap, w, hh, seed, crack=None, cavity=1.0):
    """Colour from relief: dark in what lies low, pale and worn on what stands up; with stains."""
    s = w / 1024
    wide, near, fine = h - blur(h, 26 * s, wrap), h - blur(h, 7 * s, wrap), h - blur(h, 2.2 * s, wrap)
    lit = 0.46 + tone * 0.34 + wide * 0.10 + near * 0.13 + fine * 0.13
    col = mix(mix(np.broadcast_to(DARKC, (*h.shape, 3)), MIDC, lit * 2.2), PALEC, lit * 2.0 - 0.98)
    col = mix(col, BONEC, np.clip(near * 0.5 + fine * 0.8 - 0.62, 0, 0.35))
    col = mix(col, DEEPC, np.clip(-near * 0.60 - fine * 0.45 - wide * 0.10 - 0.14, 0, 0.85) * cavity)
    a, b = fbm(w, hh, 4, 4 * hh // w or 1, seed + 50, 5), fbm(w, hh, 7, 7 * hh // w or 1, seed + 60, 5)
    col = col * (1 + (UMBER / UMBER.mean() - 1) * (np.clip(a * 1.6, 0, 0.26))[..., None])  # brown stains
    col = col * (1 + (SLATE / SLATE.mean() - 1) * (np.clip(b * 2.4, 0, 0.8))[..., None])
    # as light as the rest of the fleet
    return np.clip(col * 1.45 * (1 + 0.10 * fbm(w, hh, 64, max(1, 64 * hh // w), seed + 70, 3))[..., None], 0, 0.9)


def polyps(w, h, n, seed, mask, dx=0, dy=0):
    """Clusters of small mouths, each with a rim."""
    f1, f2, who = cells(w, h, n, max(1, n * h // w), seed, dx, dy)
    size = 0.12 + 0.30 * who ** 1.5
    on = smooth(mask + who * 0.30, 0.16, 0.34)
    t = f1 / size
    return on * (0.75 * np.exp(-(((t - 1.0) / 0.30) ** 2)) - 1.35 * (1 - smooth(t, 0.25, 0.85))), on * (1 - smooth(t, 0.3, 0.8))


def paint_ground(w, h):
    a, b = fbm(w, h, 5, 5, 11, 4) * 0.9, fbm(w, h, 5, 5, 15, 4) * 0.9
    base0 = fbm(w, h, 5, 5, 35, 4)
    f1, f2, who = cells(w, h, 8, 8, 21, a * 1.6, b * 1.6)
    split = f2 - f1
    crack = (1 - smooth(split, 0.008, 0.055)) * smooth(base0, -0.28, 0.10)
    g1, g2, _ = cells(w, h, 21, 21, 25, a * 3, b * 3)
    fine = 1 - smooth(g2 - g1, 0.02, 0.12)
    base = fbm(w, h, 4, 4, 31, 6, 0.55)
    fold = 1 - np.abs(lattice(w, h, 26, 26, 41)(a * 5, b * 5)) * 2.6  # the winding ridges of brain coral
    where = smooth(fbm(w, h, 6, 6, 45, 3), -0.05, 0.16)
    m = fbm(w, h, 5, 5, 51, 4)
    p1, hole1 = polyps(w, h, 58, 61, m, a, b)
    p2, hole2 = polyps(w, h, 120, 65, -m + 0.02, a * 2, b * 2)
    grit = fbm(w, h, 110, 110, 71, 3)
    H = base * 2.6 + fold * 0.75 * where + p1 * 0.95 + p2 * 0.55 + grit * 0.9 - crack * 1.9 - fine * 0.7 * (1 - where) + (who - 0.5) * 0.8 * smooth(split, 0.03, 0.2)
    col = coral(H - p1 * 0.62 - p2 * 0.30, (who - 0.5) * 0.45 + base * 1.0 - 0.12, True, w, h, 81)
    lively = np.clip(base + 0.45, 0, 1)
    glow = (1 - smooth(split, 0.0, 0.030)) * lively + 0.35 * (1 - smooth(g2 - g1, 0.0, 0.035)) * lively**2
    pin = hole2 * (cells(w, h, 120, 120, 65, a * 2, b * 2)[2] > 0.80)  # small lights, as far as they are seen at all
    glow = glow + blur(glow, 7 * w / 2048) * 0.45 + pin * 1.0
    col = col * (0.80 * (1 - 0.6 * np.clip(crack, 0, 1)))[..., None]
    gloss = 0.13 + 0.10 * np.clip(H * 0.3, -0.5, 1)
    return col, H * 4.2, gloss, glow


def paint_plate(k):
    def fn(w, h):
        x, y = (np.arange(w) + 0.5)[None] / w * 2 - 1, (np.arange(h) + 0.5)[:, None] / h  # across, and root to tip
        sd = 100 * k
        a, b = fbm(w, h, 4, 4, sd + 1, 5), fbm(w, h, 4, 4, sd + 6, 5)
        run = fbm(w, h, 18, 4, sd + 11, 5, 0.6, a * 4.5, b * 1.5)  # fibres that run to the tip
        rings = np.sin((y * (1 - 0.30 * np.abs(x) ** 1.6) * (11 + k) + a * 1.5) * 2 * math.pi)
        rings = np.sign(rings) * np.abs(rings) ** 0.6
        base = fbm(w, h, 3, 3, sd + 21, 6, 0.55)
        ribs = np.sum([np.exp(-((((x - c * (0.45 + 0.75 * y)) + a * 0.09) / 0.045) ** 2)) for c in ((-0.62, -0.3, 0, 0.3, 0.62) if k % 2 else (-0.45, 0, 0.45))], 0) * smooth(y, 0.05, 0.35)
        f1, f2, who = cells(w, h, 5, 5, sd + 31, a * 2.0, b * 2.0)
        split = f2 - f1
        old = smooth(fbm(w, h, 3, 3, sd + 41, 3), -0.10, 0.12)
        crack = (1 - smooth(split, 0.01, 0.075)) * old
        m = fbm(w, h, 4, 4, sd + 51, 4) + (0.05 if k in (1, 4) else -0.09)
        p1, hole1 = polyps(w, h, 26, sd + 61, m - 0.06, a, b)
        p2, _ = polyps(w, h, 48, sd + 65, -m - 0.05, a, b)
        grit = fbm(w, h, 70, 70, sd + 71, 3)
        edge = smooth(y + a * 0.10, 0.80, 1.0)
        H = base * 2.2 + run * 0.7 + rings * 0.36 + ribs * 1.0 + p1 * 1.1 + p2 * 0.7 + grit * 1.1 - crack * 2.4
        side = smooth(np.abs(x) + b * 0.06, 0.88, 1.0)
        tone = (-0.34, 0.02, 0.34, -0.60, 0.16, -0.18)[k] + base * 0.75 + (who - 0.5) * 0.25 + 0.50 * edge ** 2 + 0.22 * side + 0.22 * np.clip(ribs, 0, 1) * smooth(y, 0.3, 0.9)
        col = coral(H - p1 * 0.68 - p2 * 0.35, tone, False, w, h, sd + 81)
        col = col * (0.92, 1.15, 1.36, 0.76, 1.24, 1.0)[k]
        root = smooth(y + a * 0.12, 0.0, 0.42)  # the plate before it stands over its root
        col = col * (0.34 + 0.66 * root)[..., None] * (1 - 0.6 * crack)[..., None]
        col = mix(col, BONEC, np.clip(edge ** 4 * 0.55 + grit * 0.4 * edge, 0, 0.6))
        glow = (1 - smooth(split, 0.0, 0.026)) * old
        glow = (glow + blur(glow, 8 * w / 1024, False) * 0.5) * (1 - edge)
        return col, H * 4.2, 0.12 + 0.12 * np.clip(H * 0.25 + 0.4 * edge, -0.4, 1), glow
    return fn


def paint_flesh(w, h):
    """A gun: coral full of small mouths, with rounded swellings and no grain along it; from the bore (above) to its foot."""
    y = (np.arange(h) + 0.5)[:, None] / h
    a, b = fbm(w, h, 5, 5, 901, 4), fbm(w, h, 5, 5, 905, 4)
    f1, f2, who = cells(w, h, 13, 13, 911, a * 1.8, b * 1.8)
    lumps = 1 - smooth(f1, 0.05, 0.75)
    m = fbm(w, h, 6, 6, 915, 4)
    p1, _ = polyps(w, h, 30, 921, m + 0.12, a, b)
    p2, _ = polyps(w, h, 62, 925, -m + 0.08, a, b)
    grit = fbm(w, h, 80, 80, 931, 3)
    H = lumps * 1.5 + p1 * 1.2 + p2 * 0.8 + grit * 0.9 + fbm(w, h, 4, 4, 935, 5) * 1.6
    lip = np.exp(-(((y - 0.27) / 0.07) ** 2))
    col = coral(H - p1 * 0.4, -0.10 + 0.30 * lip + a * 0.5 + (who - 0.5) * 0.25, True, w, h, 941)
    col = mix(col, C(0.055, 0.030, 0.032), (1 - smooth(y, 0.12, 0.24)) * 0.92)
    return col * (0.60 + 0.40 * smooth(1 - y, 0.0, 0.25))[..., None], H * 3.6, 0.13 + a * 0, a * 0


def polar(w, h):
    x, y = (np.arange(w) + 0.5)[None] / w * 2 - 1, (np.arange(h) + 0.5)[:, None] / h * 2 - 1
    return np.hypot(x, y), np.arctan2(y, x)


def paint_brain(w, h):
    r, t = polar(w, h)
    a, b = fbm(w, h, 4, 4, 1001, 5), fbm(w, h, 4, 4, 1007, 5)
    fold = np.abs(lattice(w, h, 13, 13, 1011)(a * 3.4, b * 3.4)) * 2.4 + 0.25 * np.abs(lattice(w, h, 29, 29, 1015)(a * 5, b * 5))
    lobes = np.clip(fold, 0, 1) ** 0.55  # folds, with narrow valleys between them
    vein_ = 1 - smooth(np.abs(lattice(w, h, 7, 7, 1021)(a * 3, b * 3)), 0.0, 0.05)
    mid = 1 - smooth(np.abs((np.arange(w) + 0.5)[None] / w * 2 - 1 + a * 0.12), 0.0, 0.07)  # two halves
    H = lobes * 3.6 + a * 1.2 - mid * 3
    col = mix(np.broadcast_to(C(0.055, 0.022, 0.075), (h, w, 3)), C(0.235, 0.110, 0.235), lobes * 1.1 - 0.1)
    col = mix(col, C(0.33, 0.21, 0.36), np.clip(lobes - 0.72 + a * 0.5, 0, 0.5))
    col = col * (1 - 0.5 * smooth(r, 0.62, 1.0))[..., None]
    val = (1 - smooth(lobes, 0.12, 0.62)) + mid
    glow = np.clip((1 - smooth(lobes, 0.12, 0.50)) * 0.55 + vein_ * 0.25 + mid * 0.12, 0, 1) + blur(val, 14 * w / 1024, False) * 0.18
    return col * 0.85, H * 3.4, 0.10 + 0.08 * lobes, glow * (1 - 0.35 * smooth(r, 0.5, 0.95))


def paint_collar(w, h):
    """Round the pit across, from the lip (above) down to where it joins the hull (below)."""
    y = (np.arange(h) + 0.5)[:, None] / h
    a, b = fbm(w, h, 8, 2, 1101, 5), fbm(w, h, 8, 2, 1107, 5)
    run = fbm(w, h, 40, 4, 1111, 5, 0.6, a * 5, b * 2)
    ribs = np.abs(lattice(w, h, 22, 1, 1121)(a * 1.4, 0)) * 2.2
    m = fbm(w, h, 12, 3, 1131, 4)
    p1, hole = polyps(w, h, 40, 1141, m, a, b)
    grit = fbm(w, h, 140, 35, 1151, 3)
    rings = np.sin((y * 9 + a * 1.6) * 2 * math.pi)
    H = run * 0.8 + ribs * 1.2 + p1 * 1.5 + grit * 0.9 + rings * 0.22 + a
    lip = np.exp(-(((y - 0.42 + a * 0.10) / 0.12) ** 2))
    col = coral(H, -0.12 + 0.40 * lip + a * 0.5 + 0.10 * ribs, True, w, h, 1161)
    inner = 1 - smooth(y, 0.06, 0.34)
    col = mix(col, C(0.050, 0.030, 0.062), inner * 0.9)
    col = mix(col, BONEC, np.clip(lip * run * 1.4, 0, 0.45))
    col = col * (0.62 + 0.38 * smooth(1 - y, 0.0, 0.16))[..., None]
    crack = 1 - smooth(np.abs(run + a * 0.4), 0.0, 0.03)
    return col, H * 2.2, 0.14 + 0.2 * inner, crack * 0.0 + inner * 0


def paint_spine(w, h):
    """A thorn: base at the left, tip at the right."""
    x, y = (np.arange(w) + 0.5)[None] / w, (np.arange(h) + 0.5)[:, None] / h
    a = fbm(w, h, 4, 2, 1201, 5)
    run = fbm(w, h, 3, 20, 1205, 6, 0.6, 0, a * 2.5)
    rings = np.sin((x ** 0.8 * 17 + a * 1.4) * 2 * math.pi)
    grit = fbm(w, h, 60, 30, 1211, 3)
    H = run * 2.6 + rings * 0.42 * (1 - x) + grit * 0.4 + a
    col = coral(H, -0.30 + 0.85 * x**1.6 + a * 0.5, False, w, h, 1221)
    col = mix(col, BONEC, np.clip(smooth(x, 0.55, 1.0) * 0.75 + run * 0.4 * x, 0, 0.8))
    return col * (0.40 + 0.60 * smooth(x, 0.0, 0.22))[..., None], H * 2.0, 0.16 + 0.22 * x + a * 0, a * 0


def paint_throat(w, h):
    """A pit's wall: its lip above, its floor below."""
    y = (np.arange(h) + 0.5)[:, None] / h
    a = fbm(w, h, 6, 3, 1301, 5)
    folds = np.sin((y ** 0.8 * 8 + a * 1.3) * 2 * math.pi)
    run = fbm(w, h, 34, 3, 1311, 5, 0.6, a * 3, 0)
    H = folds * 1.0 + run * 1.6 + a
    lit = 0.45 + H * 0.16
    col = mix(np.broadcast_to(C(0.030, 0.020, 0.036), (h, w, 3)), C(0.150, 0.098, 0.130), lit)
    col = mix(col, MIDC * 0.75, (1 - smooth(y, 0.0, 0.20)) * 0.8)
    vein_ = 1 - smooth(np.abs(run + 0.12 * folds), 0.0, 0.10)
    glow = (0.10 + 0.50 * vein_ + 0.22 * np.clip(-folds, 0, 1)) * smooth(y, 0.10, 0.60)
    return col, H * 2.2, 0.45 + run * 0.2, glow


def paint_organ(w, h):
    """A dovin basal, from above: fibres that run down it from the crown."""
    r, t = polar(w, h)
    a = fbm(w, h, 4, 4, 1401, 5)
    n = lattice(64, 64, 1, 1, 0)
    fib = np.zeros_like(r)
    q = np.random.default_rng(1405)
    for i, f in enumerate((17, 29, 47, 71)):
        fib = fib + np.cos(f * t + q.uniform(0, 6.3) + a * (3 + i) + 2.2 * r * (1 if i % 2 else -1)) / (1 + 0.45 * i)
    fib = fib / 2.6 * smooth(r, 0.02, 0.35)
    f1, f2, who = cells(w, h, 30, 30, 1411, a * 1.5, a)
    H = fib * 1.6 + a * 1.4 - (1 - smooth(f2 - f1, 0.02, 0.16)) * 0.6
    crown = np.exp(-((r / 0.38) ** 2))
    col = mix(np.broadcast_to(C(0.040, 0.012, 0.075), (h, w, 3)), C(0.170, 0.050, 0.300), 0.42 + fib * 0.5 + a * 0.5)
    col = mix(col, C(0.33, 0.14, 0.50), np.clip(fib * 0.6 + crown * 0.35 - 0.25, 0, 0.55))
    col = col * (1 - 0.62 * smooth(r, 0.55, 1.0))[..., None]
    glow = (np.clip(fib, 0, 1) ** 1.5 * 0.34 + 0.06 + 0.36 * crown) * (1 - 0.7 * smooth(r, 0.45, 0.95))
    return col, H * 3.4, 0.20 + 0.1 * fib, glow


def paint_branch(w, h):
    """Living coral: along it to the right in the picture's height. Rust, going to ember at the tip."""
    x, y = (np.arange(w) + 0.5)[None] / w, (np.arange(h) + 0.5)[:, None] / h
    a = fbm(w, h, 2, 8, 1501, 5)
    H = a * 2 + fbm(w, h, 16, 64, 1505, 3)
    col = mix(np.broadcast_to(C(0.135, 0.085, 0.060), (h, w, 3)), C(0.42, 0.185, 0.075), x * 0.95 + a * 0.6)
    return col, H * 2, 0.2 + a * 0, np.clip(x * 1.5 - 0.75, 0, 1) * (0.7 + a) + 0 * y


def paint_vein(w, h):
    """A root on the hull: its sides at the edges, the lit seam along its back."""
    x, y = (np.arange(w) + 0.5)[None] / w * 2 - 1, (np.arange(h) + 0.5)[:, None] / h
    a, b = fbm(w, h, 1, 4, 1601, 5), fbm(w, h, 2, 9, 1611, 5)
    run = fbm(w, h, 10, 5, 1621, 5, 0.6, a * 2, 0)
    c = np.abs(x + a * 0.55)
    seam = 0.9 * np.exp(-((c / 0.085) ** 2)) * smooth(b, -0.22, 0.16)
    H = run * 2.4 - seam * 2.0 + b * 2 + fbm(w, h, 18, 72, 1625, 3)
    col = coral(H, -0.25 + a * 0.4, False, w, h, 1631) * (0.45 + 0.55 * smooth(1 - np.abs(x), 0.0, 0.5))[..., None]
    col = mix(col, C(0.10, 0.045, 0.15), np.exp(-((c / 0.3) ** 2)) * 0.7)
    glow = seam + 0.20 * np.exp(-((c / 0.27) ** 2)) * (0.5 + np.clip(b + 0.3, 0, 1))
    return col, H * 2.8, 0.13 + seam * 0.1, glow


def paint_skirt(w, h):
    """The thick edge of a plate (above), and its ribbed underside."""
    x, y = (np.arange(w) + 0.5)[None] / w, (np.arange(h) + 0.5)[:, None] / h
    a = fbm(w, h, 4, 4, 1701, 5)
    ribs = np.sin((x * 21 + a * 1.1) * 2 * math.pi)
    grit = fbm(w, h, 24, 48, 1711, 4)
    H = ribs * 0.22 + grit * 2.2 + a * 1.6
    col = coral(H, -0.10 + 0.5 * (1 - smooth(y, 0.0, 0.16)) + a * 0.3, False, w, h, 1721)
    col = col * (1 + (UMBER / UMBER.mean() - 1) * 0.35) * (1 - 0.80 * smooth(y, 0.14, 0.55))[..., None]
    return col, H * 1.8, 0.10 + a * 0, a * 0


PAINT = {'ground': paint_ground, 'flesh': paint_flesh, 'brain': paint_brain, 'collar': paint_collar, 'spine': paint_spine, 'throat': paint_throat,
         'organ': paint_organ, 'branch': paint_branch, 'vein': paint_vein, 'skirt': paint_skirt, **{f'plate{k}': paint_plate(k) for k in range(6)}}
if os.environ.get('SHAPE_ONLY'):
    PAINT = {}
col, nrm, light = np.zeros((SIZE, SIZE, 4), np.float32), np.zeros((SIZE, SIZE, 4), np.float32), np.zeros((SIZE, SIZE, 1), np.float32)
nrm[..., :3] = (0.5, 0.5, 1)
for name, fn in PAINT.items():
    x, y, w, h = (int(v * K) for v in REG[name])
    gut = int(GUT * K) if name == 'ground' else 0
    c, H, gl, lit = fn(w - 2 * gut, h - 2 * gut)
    wrap = name in ('ground', 'collar', 'throat')
    if gut:
        pad = lambda a: np.pad(a, [(gut, gut), (gut, gut)] + [(0, 0)] * (a.ndim - 2), 'wrap')
        c, H, gl, lit = pad(c), pad(H), pad(np.broadcast_to(gl, H.shape)), pad(lit)
    if wrap and not gut:
        dx = (np.roll(H, -1, 1) - np.roll(H, 1, 1)) / 2
    else:
        dx = np.gradient(H, axis=1)
    dy = np.gradient(H, axis=0)
    flat = 0.62 * w / (REG[name][2])  # the same slopes whatever the sheet's size
    n = np.stack([-dx * flat, -dy * flat, np.ones_like(dx)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    s = slice(y, y + h), slice(x, x + w)
    col[s][..., :3] = c
    nrm[s] = np.concatenate([n * 0.5 + 0.5, np.broadcast_to(np.clip(gl, 0.02, 1), H.shape)[..., None]], -1)
    light[s] = np.clip(np.broadcast_to(lit, H.shape), 0, 1.2)[..., None]
    say(name, 'mean', c.mean((0, 1)).round(3), 'slope', round(float(np.abs(dx).mean() * flat), 2), 'glow', round(float(np.mean(lit)), 3))


def halve(a):
    return (a[::2, ::2] + a[1::2, ::2] + a[::2, 1::2] + a[1::2, 1::2]) / 4



def bc3(a):
    """DXT5 blocks of an RGBA picture (floats from 0 to 1): the two colours along the block's longest spread, refined once."""
    h, w = a.shape[:2]
    b = a.reshape(h // 4, 4, w // 4, 4, 4).swapaxes(1, 2).reshape(-1, 16, 4)
    done = []
    for part in np.array_split(b, max(1, len(b) // 65536)):
        c = part[..., :3] * 255
        m = c.mean(1, keepdims=True)
        d_ = c - m
        ax = np.ptp(c, axis=1) + 1e-3
        cov = np.einsum('nij,nik->njk', d_, d_)
        for _ in range(4):
            ax = np.einsum('njk,nk->nj', cov, ax)
            ax /= np.maximum(np.linalg.norm(ax, axis=1, keepdims=True), 1e-6)
        t = np.einsum('nij,nj->ni', d_, ax)
        e0, e1 = m[:, 0] + ax * t.max(1)[:, None], m[:, 0] + ax * t.min(1)[:, None]

        def pack(e):
            q_ = np.clip(np.rint(e / 255 * np.array([31, 63, 31])), 0, [31, 63, 31]).astype(np.uint32)
            return q_, (q_[:, 0] << 11 | q_[:, 1] << 5 | q_[:, 2])

        def choose(p0, p1):
            u0, u1 = p0 * 255 / np.array([31, 63, 31]), p1 * 255 / np.array([31, 63, 31])
            pal = np.stack([u0, u1, (2 * u0 + u1) / 3, (u0 + 2 * u1) / 3], 1)
            return ((c[:, :, None] - pal[:, None]) ** 2).sum(-1).argmin(-1)

        p0, _ = pack(e0)
        p1, _ = pack(e1)
        ix = choose(p0, p1)
        wt = np.array([1, 0, 2 / 3, 1 / 3])[ix]
        aa, bb, ab = (wt**2).sum(1), ((1 - wt) ** 2).sum(1), (wt * (1 - wt)).sum(1)
        det = aa * bb - ab * ab
        ok = det > 1e-3
        ca, cb = (wt[..., None] * c).sum(1), ((1 - wt)[..., None] * c).sum(1)
        dd = np.where(ok, det, 1)[:, None]
        e0 = np.where(ok[:, None], (ca * bb[:, None] - cb * ab[:, None]) / dd, e0)
        e1 = np.where(ok[:, None], (cb * aa[:, None] - ca * ab[:, None]) / dd, e1)
        p0, c0 = pack(e0)
        p1, c1 = pack(e1)
        sw = c0 < c1
        p0, p1 = np.where(sw[:, None], p1, p0), np.where(sw[:, None], p0, p1)
        c0, c1 = np.where(sw, c1, c0), np.where(sw, c0, c1)
        ix = np.where((c0 == c1)[:, None], 0, choose(p0, p1)).astype(np.uint64)
        colour = c0.astype(np.uint64) | c1.astype(np.uint64) << np.uint64(16) | (ix << (np.arange(16, dtype=np.uint64) * np.uint64(2))).sum(1, dtype=np.uint64) << np.uint64(32)
        al = np.clip(np.rint(part[..., 3] * 255), 0, 255)
        a0, a1 = al.max(1), al.min(1)
        span = np.maximum(a0 - a1, 1)[:, None]
        s = np.rint((a0[:, None] - al) / span * 7).astype(int)  # 0 is the high end, 7 the low
        ai = np.where((a0 == a1)[:, None], 0, np.array([0, 2, 3, 4, 5, 6, 7, 1])[s]).astype(np.uint64)
        alpha = a0.astype(np.uint64) | a1.astype(np.uint64) << np.uint64(8) | (ai << (np.arange(16, dtype=np.uint64) * np.uint64(3))).sum(1, dtype=np.uint64) << np.uint64(16)
        done.append(np.stack([alpha, colour], 1))
    return np.concatenate(done).astype('<u8').tobytes()


def save_dds(name, a, normal=False):
    levels, n_, size = b'', 0, a.shape[0]
    while a.shape[0] >= 4:
        levels += bc3(np.clip(a, 0, 1))
        n_ += 1
        if a.shape[0] == 4:
            break
        a = halve(a)
        if normal:
            v = a[..., :3] * 2 - 1
            a = np.concatenate([v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-6) * 0.5 + 0.5, a[..., 3:]], -1)
    head = struct.pack('<4s7I44x', b'DDS ', 124, 0xA1007, size, size, size * size, 0, n_) + struct.pack('<2I4s5I', 32, 4, b'DXT5', 0, 0, 0, 0, 0) + struct.pack('<5I', 0x401008, 0, 0, 0, 0)
    with open(os.path.join(OUT, name + '.DDS'), 'wb') as f:
        f.write(head + levels)
    say(name + '.DDS', size, n_, 'levels', (len(head) + len(levels)) // 1024, 'KB')


def save_png(name, rgb):
    a = np.rint(np.clip(rgb, 0, 1) * 255).astype(np.int16)
    h, w = a.shape[:2]
    up = np.diff(a, axis=0, prepend=np.zeros((1, w, 3), np.int16))
    rows = np.concatenate([np.full((h, 1), 2, np.uint8), (up & 255).astype(np.uint8).reshape(h, -1)], 1)
    part = lambda k, d: struct.pack('>I', len(d)) + k + d + struct.pack('>I', zlib.crc32(k + d))
    data = b'\x89PNG\r\n\x1a\n' + part(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) + part(b'IDAT', zlib.compress(rows.tobytes(), 9)) + part(b'IEND', b'')
    with open(os.path.join(OUT, name + '.PNG'), 'wb') as f:
        f.write(data)
    say(name + '.PNG', w, len(data) // 1024, 'KB')


if PAINT:
    save_dds(NAME, col)
    save_dds(NAME + '_B', nrm, True)
    save_png(NAME + '_L', np.repeat(halve(light), 3, 2))

# ==== the model file ==============================================================================================================
def chunk(kind, data, box=False):
    return struct.pack('<II', kind, len(data) | (0x80000000 if box else 0)) + data


text = lambda s: s.encode('ascii') + b'\0'
mini = lambda kind, data: struct.pack('<BB', kind, len(data)) + data


def bone_chunk(name, parent, m):
    return chunk(0x202, chunk(0x203, text(name)) + chunk(0x206, struct.pack('<iII12f', parent, 1, 0, *[float(v) for row in m for v in row])), True)


def material(shader, params):
    out_ = chunk(0x10101, text(shader))
    for name, val in params:
        if isinstance(val, str):
            kind, data = 0x10105, text(val)
        elif isinstance(val, tuple):
            kind, data = 0x10106, struct.pack('<4f', *val)
        else:
            kind, data = 0x10103, struct.pack('<f', val)
        out_ += chunk(kind, mini(1, text(name)) + mini(2, data))
    return chunk(0x10100, out_, True)


total = [0, 0]


def meshes_of(name, mat_, f, colour=None, lift=0.0, hidden=False, collision=False, data=None):
    """As many meshes as it takes to keep each under the format's limit of corners; near faces go together."""
    p, n, t, b, uv = data or (P, N, T, B, UV)
    parts = [f]
    done = []
    while parts:
        q = parts.pop()
        use, idx = np.unique(q, return_inverse=True)
        if len(use) > 65000:
            c = p[q].mean(1)
            ax = int(np.argmax(np.ptp(c, axis=0)))
            half = c[:, ax] < np.median(c[:, ax])
            parts += [q[half], q[~half]]
            continue
        v = np.zeros((len(use), 32), '<f4')
        v[:, 0:3], v[:, 3:6], v[:, 6:8], v[:, 14:17], v[:, 17:20] = p[use] + n[use] * lift, n[use], uv[use], t[use], b[use]
        v[:, 20:24] = 1
        if colour is not None:
            v[:, 20:23] = colour[use]
        v[:, 28] = 1
        g_ = chunk(0x10001, struct.pack('<II', len(v), len(q)) + b'\0' * 120)
        g_ += chunk(0x10002, text('alD3dVertNU2U3U3' + ('C' if colour is not None else ''))) + chunk(0x10005, v.tobytes()) + chunk(0x10004, idx.reshape(-1, 3).astype('<u2').tobytes())
        info = struct.pack('<I6fIII', 1, *v[:, :3].min(0), *v[:, :3].max(0), 0, int(hidden), int(collision)) + b'\0' * 88
        nm = name if not done else f'{name}_{len(done) + 1}'
        done.append(chunk(0x400, chunk(0x401, text(nm)) + chunk(0x402, info) + mat_ + chunk(0x10000, g_, True), True))
        total[0] += len(v)
        total[1] += len(q)
        say('mesh', nm, len(v), 'corners', len(q), 'triangles')
    return done


skin = material('MeshBumpColorize.fx', [
    ('Emissive', (0.0, 0.0, 0.0, 0.0)), ('Diffuse', (1.0, 1.0, 1.0, 0.0)), ('Specular', (1.0, 1.0, 1.0, 0.0)), ('Shininess', 32.0),
    ('Colorization', (1.0, 1.0, 1.0, 1.0)), ('UVOffset', (0.0, 0.0, 0.0, 0.0)), ('BaseTexture', NAME + '.DDS'), ('NormalTexture', NAME + '_B.DDS')])
lamps = material('MeshAdditiveVColor.fx', [('BaseTexture', NAME + '_L.PNG'), ('UVScrollRate', (0.0, 0.0, 0.0, 0.0)), ('Color', (1.0, 1.0, 1.0, 0.0))])
UNLIT = np.array([(UV[:, 0] * 4096 >= x) & (UV[:, 0] * 4096 <= x + w) & (UV[:, 1] * 4096 >= y) & (UV[:, 1] * 4096 <= y + h) for x, y, w, h in (REG['collar'], REG['spine'], REG['skirt'])]).any(0)
bright = np.where(UNLIT, 0, GL.max(1))
sky = light[..., 0]  # where the sheet has light at all, in squares of 1/256 of it
s = SIZE // 256
sky = np.maximum.reduceat(np.maximum.reduceat(sky, np.arange(0, SIZE, s), 0), np.arange(0, SIZE, s), 1)
sky = np.max([np.roll(sky, (i, j), (0, 1)) for i in (-1, 0, 1) for j in (-1, 0, 1)], 0)
uvf = np.concatenate([UV[F], UV[F].mean(1, keepdims=True), (UV[F] + np.roll(UV[F], 1, 1)) / 2], 1)
at = np.clip((uvf * 256).astype(int), 0, 255)
mid_ = UV[F].mean(1) * 4096
ox, oy, ow, oh = REG['organ']  # an organ is lit all over: a cut in its light would show
organ = (mid_[:, 0] > ox) & (mid_[:, 0] < ox + ow) & (mid_[:, 1] > oy) & (mid_[:, 1] < oy + oh)
lit_f = F[(bright[F].max(1) * sky[at[..., 1], at[..., 0]].max(1) > 0.40) | organ]
bare, bq = net(BODY, 74.0, (-1540, -1620, -400), (1540, 1620, 460))  # what shots and ships run into
bt = np.concatenate([bq[:, [0, 1, 2]], bq[:, [0, 2, 3]]])
z0 = np.zeros((len(bare), 2))
bn, _, _ = shade(bare, z0, bt, np.zeros(len(bare)))
plain = (bare, bn, bn[:, [1, 2, 0]], bn[:, [2, 0, 1]], z0)
MESH = [(1, m) for m in meshes_of('Hull', skin, F)]
if len(lit_f):
    MESH += [(3, m) for m in meshes_of('Lights', lamps, lit_f, GL, 0.4)]
MESH += [(2, m) for m in meshes_of('Collision', material('MeshCollision.fx', [('Color', (0.0, 0.0, 1.0, 0.5))]), bt, hidden=True, collision=True, data=plain)]
# never drawn: that there is one tells the game the hull may shade itself (model.js), as the mod's ships do
MESH += [(1, m) for m in meshes_of('Shadow', material('MeshShadowVolume.fx', [('DebugColor', (0.0, 1.0, 1.0, 1.0))]), bt, data=plain)]
joins = chunk(0x601, mini(1, struct.pack('<I', len(MESH))) + mini(4, struct.pack('<I', 0)))
for i, (b_, _) in enumerate(MESH):
    joins += chunk(0x602, mini(2, struct.pack('<I', i)) + mini(3, struct.pack('<I', b_)))
data = chunk(0x200, chunk(0x201, struct.pack('<I', len(BONES)) + b'\0' * 124) + b''.join(bone_chunk(*b) for b in BONES), True)
data += b''.join(m for _, m in MESH) + chunk(0x600, joins, True)
with open(os.path.join(OUT, NAME + '.ALO'), 'wb') as f:
    f.write(data)
say(NAME + '.ALO', len(data) // 1024, 'KB', total[0], 'corners', total[1], 'triangles; seen', len(F), 'hull and', len(lit_f), 'of light')
if os.environ.get('LIST'):
    for name, _, m in sorted(BONES[4:]):
        print(f'BONE {name:16s} at {m[0][3]:7.0f}{m[1][3]:7.0f}{m[2][3]:7.0f}   looks {-m[0][1]:6.2f}{-m[1][1]:6.2f}{-m[2][1]:6.2f}   up {m[0][2]:6.2f}{m[1][2]:6.2f}{m[2][2]:6.2f}')
