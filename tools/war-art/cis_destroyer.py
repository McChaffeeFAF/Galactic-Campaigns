# Galactic War fork (GPL-3.0-or-later): the Intransigent, a Separatist Star Destroyer, modelled and painted from nothing (decision 462).
#
#   blender -b --factory-startup -t 4 --python tools/war-art/cis_destroyer.py
#
# Writes public/war-art/WAR_INTRANSIGENT.ALO (the game's model format, which public/js/alo.js reads) and its textures. No game or
# mod data goes in: the shapes are the numbers below. The bow is at -Y, up is +Z, one unit is one of the game's, and she is as long
# as the game's Imperial Star Destroyer (763 units, decision 256) without her guns and fins.
#
# One low, bowed shell in the shape of a wedge, its bow split into two prongs that carry the heavy guns. The shell covers her back; on
# the flanks it stops short, and bare ribs run from it out to a rim and back below, with droid fighters racked between them. The rim
# is a beam of its own and runs on into the stern's corners, so that a larger sister can carry it round as a ring.
#
# A dark inner hull is drawn in from curved surfaces (Body), and plates of armour, frames and machinery are laid on those. Half the
# ship (x >= 0) is built, unwrapped and painted, and stands there twice. Guns and droids are built once, far above the ship (STAMPS),
# and stand where the lists say.
#
# Her guns turn (public/js/game/war/gunturrets.js), on bones of their own. Whenever the model was built again, run
# node tools/war-art/turret_clearance.mjs public/war-art/WAR_INTRANSIGENT.ALO, which tells how far each may turn.
#
# SHAPE_ONLY=<folder> renders the bare shape there and stops (SHAPE_VIEWS=<names> fewer, SAMPLES=<n>, WIDE=<pixels>); SHIP_OUT=<folder>
# writes the files there; SHEET=<n> a smaller sheet.
import ast, math, os, random, struct, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.dont_write_bytecode = True  # Blender's Python would leave a __pycache__ here
import bpy, bmesh
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree
import coral
from coral import bone_chunk, chunk, material, mini, save_dds, save_png

NAME = 'WAR_INTRANSIGENT'
SIZE = int(os.environ.get('SHEET', 2048))
OUT = coral.OUT
D = math.radians
random.seed(462)
say = lambda *a: print('SHIP', *a, flush=True)


def borrow(file, *names):
    """Functions of another ship's script by name, without running the script (it would build that ship)."""
    tree = ast.parse(open(os.path.join(HERE, file), encoding='utf-8').read())
    want = [n for n in tree.body if getattr(n, 'name', None) in names]
    assert len(want) == len(names), (file, names)
    exec(compile(ast.Module(want, []), file, 'exec'), globals())


borrow('dark_reaper.py', 'curve', 'loft', 'box', 'turn', 'tube', 'Sheet', 'plating', 'machinery', 'hash2', 'noise', 'corners', 'geometry', 'mesh')
text = coral.text

# what a face is painted as: sand armour, blue-grey armour, the frames, the works, the inner hull, bare metal, engine metal, the
# bridge's glass, engine fire, the soft light behind an engine (which only shines), and the bare ribs. Blue-grey
# is kept for what means something: the prongs' gun decks, the stern's vents and the fins' panels
TAN, BLUE, STEEL, WORKS, CORE, METAL, NOZZLE, GLASS, FIRE, FLARE, RIB = range(11)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
V_, F_, PAINT_, SHADE_, FINE_, GUN_ = [], [], [], [], [], []  # the half ship: corners, faces, and what is known of each face
FINE = 1.0  # how much of the sheet a part gets for its size
GUN = 0  # what it is a part of, when it is built once and stands in many places (STAMPS)


def add(bm, paint, bevel=0.0, fix=True):
    if fix:
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if bevel:
        bm.normal_update()
        sharp = [e for e in bm.edges if len(e.link_faces) == 2 and e.calc_face_angle(0) > D(28)]
        bmesh.ops.bevel(bm, geom=sharp, offset=bevel, segments=1, affect='EDGES', profile=0.5, clamp_overlap=True)
    n = len(V_)
    bm.verts.index_update()
    V_.extend(tuple(v.co) for v in bm.verts)
    shade = random.random()
    for f in bm.faces:
        F_.append([n + v.index for v in f.verts])
        PAINT_.append(paint)
        SHADE_.append(shade)
        FINE_.append(FINE)
        GUN_.append(GUN)
    bm.free()


fn = lambda c: c if callable(c) else (lambda y: c)


# ---- surfaces to build on ---------------------------------------------------------------------------------------------------
class Surf:
    """A surface over (y, t); `ref` says which way is out."""

    def __init__(self, f, ref):
        self.f, self.ref = f, Vector(ref)

    def n(self, y, t):
        t = min(max(t, 0.002), 0.998)
        a = self.f(y + 0.5, t) - self.f(y - 0.5, t)
        b = self.f(y, t + 0.002) - self.f(y, t - 0.002)
        n = a.cross(b).normalized()
        return n if n.dot(self.ref) >= 0 else -n

    def at(self, y, t, h=0.0):
        return self.f(y, t) + self.n(y, t) * h

    def wide(self, y):
        """How long it is from t = 0 to 1."""
        ps = [self.f(y, i / 8) for i in range(9)]
        return max(1e-3, sum((b - a).length for a, b in zip(ps, ps[1:])))

    def frame(self, y, t):
        n = self.n(y, t)
        a = (self.f(y + 0.5, t) - self.f(y - 0.5, t)).normalized()
        return Matrix((a.cross(n), a, n)).transposed()


class Body:
    """A hull between an inner and an outer line, each a function of y, with a rim at height ze: zt high above it, zb deep below.
    prof(y, u) is how much of that height it has at u of the way out."""

    def __init__(self, xi, xo, ze, rim, zt, zb, prof, prof_low=None):
        self.xi, self.xo, self.ze, self.rim, self.zt, self.zb = map(fn, (xi, xo, ze, rim, zt, zb))
        self.prof, self.low_ = prof, prof_low or prof
        X = lambda y, u: float(self.xi(y) + (self.xo(y) - self.xi(y)) * u)
        zt_ = lambda y, u: float(self.ze(y) + self.rim(y) + self.zt(y) * prof(y, u))
        zl_ = lambda y, u: float(self.ze(y) - self.rim(y) - self.zb(y) * self.low_(y, u))
        self.X, self.Zt, self.Zl = X, zt_, zl_
        self.top = Surf(lambda y, t: Vector((X(y, t), y, zt_(y, t))), (0, 0, 1))
        self.low = Surf(lambda y, t: Vector((X(y, t), y, zl_(y, t))), (0, 0, -1))
        self.edge = Surf(lambda y, t: Vector((X(y, 1), y, zl_(y, 1) + (zt_(y, 1) - zl_(y, 1)) * t)), (1, 0, 0))
        self.inn = Surf(lambda y, t: Vector((X(y, 0), y, zl_(y, 0) + (zt_(y, 0) - zl_(y, 0)) * t)), (-1, 0, 0))

    def ring(self, y, d=0.0, out=0.0, n=16):
        """A section, drawn in by d all round, and by `out` more at its outer side."""
        a, b = float(self.xi(y)), float(self.xo(y))
        a_ = a + d if a > 0.5 else -1
        b_ = max(b - d - out, a_ + 2)
        us = [i / n for i in range(n + 1)]
        ze, r = float(self.ze(y)), max(1.0, float(self.rim(y)) - d * 0.5)
        up, dn = [], []
        for u in us:
            x = a_ + (b_ - a_) * u
            q = min(max((x - a) / (b - a), 0), 1)
            up.append((x, y, max(self.Zt(y, q) - d, ze + r)))
            dn.append((x, y, min(self.Zl(y, q) + d, ze - r)))
        return up + dn[::-1]

    def core(self, ys, d=7.0, out=0.0, paint=CORE):
        out = fn(out)
        loft([self.ring(y, d, float(out(y)), 9) for y in ys], paint)


def lens(uc, k=0.8, a=2.0, b=1.0):
    """Highest at uc; from there it falls to the outer rim, and by k of its height to the inner side."""
    uc, k = fn(uc), fn(k)

    def f(y, u):
        c = float(uc(y))
        if u >= c:
            return max(0.0, 1 - ((u - c) / (1 - c)) ** a) ** b
        return max(0.0, 1 - float(k(y)) * ((c - u) / c) ** a) ** b
    return f


# ---- what goes on them ------------------------------------------------------------------------------------------------------
def plate(S, y0, y1, t0, t1, h=0.0, deep=8.0, gap=2.4, bevel=1.4, slant=0.0, tone=TAN, step=34, nt=None):
    """A slab of armour on a surface. `slant` sets its outer side astern of its inner one; two numbers: ahead and
    astern."""
    s0, s1 = slant if isinstance(slant, tuple) else (slant, slant)
    t0, t1 = fn(t0), fn(t1)
    ya, yb = y0 + gap / 2, y1 - gap / 2
    ys = [ya, ya + bevel] + list(np.linspace(ya + bevel, yb - bevel, max(2, int((yb - ya) / step) + 2)))[1:-1] + [yb - bevel, yb]
    grid = []
    m = None
    sl = lambda y: s0 + (s1 - s0) * (y - ya) / (yb - ya)
    for i, y in enumerate(ys):
        w = S.wide(y)
        lo, hi = float(t0(y)) + gap / 2 / w, float(t1(y)) - gap / 2 / w
        if m is None:
            m = nt or max(2, min(9, int((hi - lo) * w / 11) + 2))
        b = min(bevel / w, (hi - lo) * 0.3)
        ts = [lo] + list(np.linspace(lo + b, hi - b, m)) + [hi]
        grid.append([S.at(y + sl(y) * (t - 0.5), t, h - (bevel if i in (0, len(ys) - 1) or j in (0, len(ts) - 1) else 0)) for j, t in enumerate(ts)])
        if i in (0, len(ys) - 1):
            foot = [S.at(y + sl(y) * (t - 0.5), t, -deep) for t in ts]
            grid.insert(0 if i == 0 else len(grid), foot)
        else:
            grid[-1] = (S.at(y + sl(y) * (lo - 0.5), lo, -deep), grid[-1], S.at(y + sl(y) * (hi - 0.5), hi, -deep))
    bm = bmesh.new()
    rows = []
    for r in grid:
        if isinstance(r, tuple):
            rows.append([bm.verts.new(r[0])] + [bm.verts.new(p) for p in r[1]] + [bm.verts.new(r[2])])
        else:
            v = [bm.verts.new(p) for p in r]
            rows.append([None] + v + [None])
    # (the feet at the four corners belong to the first and last rows)
    rows[0][0], rows[0][-1] = rows[0][1], rows[0][-2]
    rows[-1][0], rows[-1][-1] = rows[-1][1], rows[-1][-2]
    rows[1][0], rows[1][-1] = rows[0][1], rows[0][-2]
    rows[-2][0], rows[-2][-1] = rows[-1][1], rows[-1][-2]
    for a, b in zip(rows, rows[1:]):
        for j in range(len(a) - 1):
            vs = list(dict.fromkeys((a[j], b[j], b[j + 1], a[j + 1])))
            if len(vs) > 2:
                try:
                    bm.faces.new(vs)
                except ValueError:
                    pass
    bm.normal_update()  # an open skin: its middle says which way is out
    bm.faces.ensure_lookup_table()
    y, t = (y0 + y1) / 2, float(t0((y0 + y1) / 2) + t1((y0 + y1) / 2)) / 2
    p, n = S.at(y + sl(y) * (t - 0.5), t, h), S.n(y, t)
    if min(bm.faces, key=lambda f: (f.calc_center_median() - p).length).normal.dot(n) < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
    add(bm, tone, 0, False)


def band(ps, ns, wide, deep, tone=STEEL, h=0.0):
    """A frame: a bar of this width (along the ship) bent through points, its outer face at h along each normal."""
    loft([[p + n * h + Vector((0, -wide / 2, 0)), p + n * h + Vector((0, wide / 2, 0)), p - n * deep + Vector((0, wide / 2, 0)), p - n * deep + Vector((0, -wide / 2, 0))] for p, n in zip(ps, ns)], tone)


def works(S, y0, y1, t0, t1, seed, floor=7.0, high=5.5, full=1.0, size=1.0, pipes=2):
    """Machinery on the inner hull between plates."""
    q = random.Random(seed)
    t0, t1 = fn(t0), fn(t1)
    w = S.wide((y0 + y1) / 2) * abs(float(t1((y0 + y1) / 2)) - float(t0((y0 + y1) / 2)))
    for _ in range(int((y1 - y0) * w / 190 * full / size**2)):
        sx, sy, sz = q.uniform(3, 8) * size, q.uniform(5, 18) * size, q.uniform(0.35, 1) * high
        if q.random() < 0.3:
            sx, sy = sy, sx
        sx, sy = min(sx, w * 0.8), min(sy, (y1 - y0) * 0.7)
        y = q.uniform(y0 + sy / 2, y1 - sy / 2)
        ww = S.wide(y)
        a, b = float(t0(y)) + sx / 2 / ww, float(t1(y)) - sx / 2 / ww
        t = q.uniform(a, b) if b > a else (a + b) / 2
        box(S.at(y, t, -floor + sz / 2 - 0.8), (sx, sy, sz + 1.6), q.choice((WORKS, WORKS, METAL, STEEL)), S.frame(y, t), 0, q.choice((1, 0.8)))
    for i in range(pipes):
        t_ = (i + 0.5) / pipes + q.uniform(-0.1, 0.1)
        pts = [S.at(y, float(t0(y)) + (float(t1(y)) - float(t0(y))) * t_, -floor + high * 0.75) for y in np.linspace(y0 + 1, y1 - 1, 7)]
        r = q.uniform(0.9, 1.5) * size
        loft([[p + Vector((r * math.cos(a), 0, r * math.sin(a))) for a in np.linspace(0, 2 * math.pi, 7)[:-1]] for p in pts], METAL)


def fin(st, tone=TAN, comb=(0.12, 0.9), pod=None, cheek=(0.1, 0.62), rungs=9, split=None):
    """A tall fin. `st`: (x, leading y, trailing y, z, thickness) from root to tip. Its blade stops at 70% of the chord; behind that an
    open comb of rungs runs to a spar. A cheek of armour lies on each side. `split`: the gap lies there instead, with a second blade behind."""
    st = [np.array(s, float) for s in st]
    along = np.linspace(0, 1, len(st))
    at = lambda v: np.array([np.interp(v, along, [s[i] for s in st]) for i in range(5)])
    d = st[-1] - st[0]
    span = Vector((d[0], 0, d[3])).normalized()
    nrm = Vector((span.z, 0, -span.x))
    P = lambda s, c, o: Vector((s[0], s[1] + (s[2] - s[1]) * c, s[3])) + nrm * o
    B = split[0] if split else 0.70
    sec = ((0.0, 0.10), (0.05, 0.42), (0.26, 0.98), (0.46, 0.94), (B, 0.9)) if split else ((0.0, 0.10), (0.05, 0.42), (0.26, 0.98), (0.55, 0.9), (B, 0.62))
    vs = np.linspace(0, 1, max(8, len(st) * 3))
    loft([[P(s, c, w * s[4] / 2) for c, w in sec] + [P(s, c, -w * s[4] / 2) for c, w in reversed(sec)] for s in map(at, vs)], tone)
    for sgn in (-1, 1):  # cheeks, in two lengths
        for a, b in ((cheek[0], cheek[0] + (cheek[1] - cheek[0]) * 0.52), (cheek[0] + (cheek[1] - cheek[0]) * 0.56, cheek[1])):
            loft([[P(s, c, sgn * (w * s[4] / 2 + o)) for c, w, o in ((0.14, 0.62, -1), (0.17, 0.72, 1.5), (0.27, 0.98, 1.5), (0.5, 0.92, 1.5), (0.53, 0.91, -1))] for s in map(at, np.linspace(a, b, 4))], BLUE)
    if split:
        c_ = split[1]
        loft([[P(s, c, w * s[4] / 2) for c, w in ((c_, 0.86), (0.93, 0.5), (1.0, 0.12))] + [P(s, c, -w * s[4] / 2) for c, w in ((1.0, 0.12), (0.93, 0.5), (c_, 0.86))] for s in map(at, np.linspace(0, 0.9, 8))], tone)
    # the comb: a spar at the trailing edge, rungs to it, and a web set back between them
    c0, c1 = comb
    if not split:
        loft([[P(s, c, o * s[4]) for c, o in ((0.93, -0.18), (0.93, 0.18), (1.0, 0.1), (1.0, -0.1))] for s in map(at, np.linspace(c0 * 0.4, min(1, c1 + 0.08), 8))], STEEL)
    for i in range(rungs):
        v = c0 + (c1 - c0) * i / (rungs - 1)
        s, e = at(v - 0.011), at(v + 0.011)
        loft([[P(s, c, -0.17 * s[4]), P(s, c, 0.17 * s[4]), P(e, c, 0.17 * e[4]), P(e, c, -0.17 * e[4])] for c in (B - 0.05, split[1] + 0.05 if split else 0.95)], STEEL)
    if pod:  # what the top carries: a long sensor pod lying along the ship
        r, fore, aft = pod
        s = at(1)
        c = Vector((s[0], 0, s[3]))
        way = 1 if d[3] > 0 else -1
        turn([(0, 0), (r * 0.45, r * 0.4), (r * 0.8, r * 1.6), (r, fore * 0.55), (r, fore * 0.9), (r * 0.86, fore * 0.94), (r * 0.86, fore + aft * 0.2), (r, fore + aft * 0.24), (r * 0.95, fore + aft * 0.7), (r * 0.6, fore + aft), (0, fore + aft)],
             c + Vector((0, s[1] - fore * 0.55, 0)), (0, 1, 0), BLUE, 14)
        y0 = s[1] - fore * 0.55
        for j, (dy, l) in enumerate(((fore * 0.5, 26), (fore * 0.9, 17), (fore + aft * 0.6, 21))):
            tube(c + Vector((0, y0 + dy, way * r * 0.6)), c + Vector((0, y0 + dy + 3, way * (r + l))), 0.8, METAL, 6, 0.35)
        tube(c + Vector((0, y0 + 2, 0)), c + Vector((0, y0 - 24, 0)), 0.9, METAL, 6, 0.4)


def tear(wide, y0, y1, widest=0.36, n=36, p=2.0):
    """A drop-shaped outline, blunt ahead."""
    r = []
    for i in range(n):
        a = 2 * math.pi * (i + 0.5) / n
        c, s = math.cos(a), math.sin(a)
        ym = y0 + (y1 - y0) * widest
        v = abs(s) ** (2 / p) * (1 if s > 0 else -1)
        w = abs(c) ** (1.0 if s < 0 else 1.35) * (1 if c > 0 else -1)
        r.append((wide * w, ym + (y1 - ym if v > 0 else ym - y0) * v))
    return r


def blister(wide, y0, y1, z, high, widest=0.36):
    """The command blister: a low drop of armour with a dark window band under its brow."""
    o = tear(wide, y0, y1, widest)
    cy = y0 + (y1 - y0) * widest
    ring = lambda s, h: [(x * s, cy + (y - cy) * s, z + high * h) for x, y in o]
    loft([ring(s, h) for s, h in ((1.30, -0.5), (1.26, -0.08), (1.06, 0.16))], STEEL)
    loft([ring(s, h) for s, h in ((1.0, 0.1), (0.98, 0.40), (0.94, 0.46))], TAN)
    loft([ring(s, h) for s, h in ((0.88, 0.42), (0.85, 0.62))], GLASS)
    loft([ring(s, h) for s, h in ((0.93, 0.58), (0.92, 0.66), (0.83, 0.80), (0.66, 0.92), (0.42, 0.99), (0.15, 1.02))], TAN)
    for i in range(0, len(o), 2):  # mullions
        x, y = o[i]
        a, b = Vector((x * 0.89, cy + (y - cy) * 0.89, z + high * 0.44)), Vector((x * 0.87, cy + (y - cy) * 0.87, z + high * 0.6))
        tube(a, b, 0.55, STEEL, 4)


def louvres(S, y0, y1, t0, t1, n, h=0.0):
    """A dark well in a raised frame with slats across it."""
    plate(S, y0, y1, t0, t1, h + 2.5, 4, tone=STEEL, bevel=1.4, nt=3)
    t0, t1 = fn(t0), fn(t1)
    lo, hi = (lambda y: t0(y) + 0.1 * (t1(y) - t0(y))), (lambda y: t1(y) - 0.1 * (t1(y) - t0(y)))
    plate(S, y0 + 4, y1 - 4, lo, hi, h + 2.9, 3, tone=CORE, bevel=0.3, nt=3)
    for i in range(n):
        y = y0 + 4 + (y1 - y0 - 8) * (i + 0.5) / n
        us = np.linspace(lo(y), hi(y), 4)
        band([S.at(y, u) for u in us], [S.n(y, u) for u in us], (y1 - y0) / n * 0.42, 2, TAN, h + 5.2)


def lip(B, y, long_=8.0, d=0.0, grow=0.0, tone=STEEL, inset=6.0):
    """The frame round a transom: a rim standing astern of the armour, and the plate it surrounds set back within it."""
    a, b = B.ring(y, d), B.ring(y, d + inset)
    s = Vector((0, long_, 0))
    A0, A1 = [Vector(p) for p in a], [Vector(p) + s for p in a]
    B1, B0 = [Vector(p) + s for p in b], [Vector(p) + s * 0.1 for p in b]
    loft([A0, A1, B1, B0], tone)


def stadium(x, y, z, a, b, n=28, p=3.4):
    """A long round-cornered ring across the ship."""
    r = []
    for i in range(n):
        t = 2 * math.pi * (i + 0.5) / n
        c, s = math.cos(t), math.sin(t)
        r.append((x + a * abs(c) ** (2 / p) * (1 if c > 0 else -1), y, z + b * abs(s) ** (2 / p) * (1 if s > 0 else -1)))
    return r


# ---- the hull's surfaces ----------------------------------------------------------------------------------------------------
H = Body(curve([(-381, 53), (-350, 46), (-200, 38), (-100, 30), (-66, 15), (-52, 0), (360, 0)]),
         curve([(-381, 63), (-340, 82), (-200, 124), (0, 172), (160, 203), (280, 218), (346, 203), (360, 197)]),
         -2, curve([(-381, 1.5), (-200, 3.5), (0, 6), (360, 7)]),
         curve([(-381, 4), (-330, 13), (-180, 27), (-40, 42), (120, 55), (260, 56), (360, 42)]),
         curve([(-381, 4), (-330, 10), (-180, 21), (-40, 30), (120, 40), (260, 41), (360, 32)]),
         lens(curve([(-381, 0.42), (-170, 0.42), (-52, 0.12), (-20, 0.001), (360, 0.001)]), curve([(-381, 0.7), (-170, 0.7), (-60, 0.2), (-30, 0), (360, 0)])))
T = lambda x: (lambda y: (x - float(H.xi(y))) / float(H.xo(y) - H.xi(y)))  # a line at so many units from the middle
BAYS = [(-134, -10), (26, 208)]  # the open flanks
brim = lambda y: float(np.interp(y, (-134, -60, 26, 208), (0.62, 0.555, 0.49, 0.48)))  # where the shell stops there
RIM = 19.0  # how wide the rim's beam is
rim_in = lambda y: 1 - RIM / float(H.xo(y) - H.xi(y))
slot = lambda y: 17 / float(H.xo(y))  # half the trench on her back
zero = lambda y: 0.0
GUNS, DROIDS, FLAMES = [], [], []  # (name, kind, place, up, whether it looks astern), places, (x, z, half width, half height, y)
AWAY = 2000.0
LONG_DROID = 25.2
HUNG = Matrix.Rotation(math.pi / 2, 4, 'Z') @ Matrix.Scale(1.15, 4)  # how the droids lie in their racks, and how large


def prongs():
    """Each a leaf either side of a raised gun deck."""
    global FINE
    for S in (H.top, H.low):
        ys, k = [-380, -318, -240, -166, -64], 0
        for a, b in zip(ys, ys[1:]):
            plate(S, a, b, 0.02, 0.28, 1.0 * (k % 2), slant=8, tone=TAN)
            k += 1
        for i, (a, b) in enumerate(((-380, -330), (-330, -262), (-262, -200), (-200, -136))):
            plate(S, a, b, 0.68, 0.99, 1.0 * (i % 2), slant=(16, 16 if i < 3 else 0), tone=TAN)
    for a, b in ((-314, -246), (-236, -172)):  # a second skin on the outer leaves
        plate(H.top, a, b, 0.74, 0.92, 4, 5, slant=14, tone=TAN, bevel=1.8)
        plate(H.low, a, b, 0.74, 0.92, 3.5, 5, slant=14, tone=TAN, bevel=1.8)
    plate(H.top, -352, -98, 0.31, 0.65, 4.5, tone=BLUE, bevel=2.2, step=24)
    plate(H.top, -376, -355, 0.31, 0.65, 0)
    for a, b in ((-376, -290), (-287, -200), (-197, -98)):
        plate(H.low, a, b, 0.31, 0.65, 2, tone=TAN)
    FINE = 0.6
    for y in np.arange(-370, -100, 14):
        for t in (0.297, 0.665):
            box(H.top.at(y, t, -4), (3.4, 6, 5), WORKS, H.top.frame(y, t))
    FINE = 1.0
    c = H.top.f(-374, 0.5).x  # a lance in each one's tip
    tube((c, -362, -2), (c, -380, -2), 3.4, STEEL, 10)
    tube((c, -374, -2), (c, -400, -2), 1.7, METAL, 8)
    turn([(2.5, -4), (2.5, 0), (0.9, 0), (0, -1.5)], (c, -399, -2), (0, -1, 0), METAL, 8)
    # the walls of the gap, a gallery of works between two rows of plates
    for a, b in ((-372, -300), (-296, -224), (-220, -150), (-146, -78)):
        plate(H.inn, a, b, 0.58, 1.0, 0, 6, step=34, tone=TAN)
        plate(H.inn, a + 3, b - 3, 0.0, 0.42, 0, 6, step=34)
        FINE = 0.6
        works(H.inn, a, b, 0.42, 0.58, int(-a), 6, 5, 1.3, 0.8, 1)
        FINE = 1.0


ARCH = (-76.0, -58.0)  # where the keystone of the cleft meets the walls, and where it stands in the middle


def arch(x):
    """The line of the keystone's wall: an even arch over the cleft's own, which runs to a point."""
    return ARCH[0] + (ARCH[1] - ARCH[0]) * math.sqrt(max(0.0, 1 - 0.94 * (x / float(H.xi(ARCH[0]))) ** 2))


def keystone():
    """One curved block in the throat of the cleft, from wall to wall: it carries the blister's collar, and has a gallery in its face that
    looks out between the prongs."""
    global FINE
    way, wide = arch, float(H.xi(ARCH[0]))
    at = wide * np.sin(np.linspace(-0.16, 1, 14) * math.pi / 2)

    def sweep(rows, paint, xs_=at):
        """A shape (how far out into the gap, how high) carried along the wall; `rows` gives it for each place from 0 to 1."""
        rings = []
        for x in xs_:
            d = 0.4
            n = Vector((way(x + d) - way(x - d), -2 * d, 0)).normalized()  # out of the wall, into the gap
            rings.append([Vector((x, way(x), z)) + n * o for o, z in rows(min(abs(x) / wide, 1))])
        loft(rings, paint)
    hi, lo = H.Zt(-50, 0) + 1.6, H.Zl(-52, 0) - 1.0
    sweep(lambda s: [(-4, lo), (4.2 - 3.4 * s * s, lo), (6 - 3.4 * s * s, lo + 2.5), (6 - 3.4 * s * s, hi - 3), (3.6 - 3.4 * s * s, hi), (-26 * (1 - s) ** 0.7 - 5, hi), (-26 * (1 - s) ** 0.7 - 5, hi - 8), (-4, hi - 9)], TAN)
    m = (hi + lo) / 2 + 3
    near = at[at < wide * 0.8]
    FINE = 1.4
    for z, h in ((m + 9.5, 2.0), (m - 9.5, 2.0)):  # brow and sill
        sweep(lambda s: [(4, z - h), (9.4, z - h * 0.6), (9.4, z + h * 0.6), (4, z + h)], TAN, near)
    sweep(lambda s: [(4, m - 8.5), (6.5, m - 8.5), (6.5, m + 8.5), (4, m + 8.5)], CORE, near)
    sweep(lambda s: [(5, m - 1.8), (7.2, m - 2.4), (7.2, m + 2.4), (5, m + 1.8)], GLASS, near * 0.97)
    for x in near[2::2]:
        d = 0.4
        n = Vector((way(x + d) - way(x - d), -2 * d, 0)).normalized()
        box(Vector((x, way(x), m)) + n * 7.0, (1.5, 3.4, 18), STEEL, Matrix.Rotation(math.atan2(n.x, -n.y), 3, 'Z'))
    FINE = 1.0


def shell():
    """The carapace: long leaves swept back from the trench, the outer column out of step with the inner one."""
    global FINE
    for k, (S, in_) in enumerate(((H.top, slot), (H.low, zero))):
        ys = [-50 if k else -61, 44, 130, 216, 347]
        for i, (a, b) in enumerate(zip(ys, ys[1:])):
            if k and i in (1, 2):
                continue  # (the hangar)
            plate(S, a, b, in_, 0.315, 0, 9, slant=(0 if i == 0 else 30, 0 if i == 3 else 30))
        ys = [-97, -26, 58, 142, 214, 347]
        for i, (a, b) in enumerate(zip(ys, ys[1:])):
            plate(S, a, b, 0.31 if i == 0 else 0.33, brim if i < 4 else 0.50, 1.2 * (i % 2), 9, slant=(0 if i == 0 else 28, 0 if i > 2 else 28), tone=TAN)
        # its brim: a thick lip along the open flank
        for a, b in BAYS:
            n = 2 if b - a < 150 else 3
            for i in range(n):
                y0, y1 = a + (b - a) * i / n, a + (b - a) * (i + 1) / n
                plate(S, y0, y1, lambda y: brim(y) - 6.5 / float(H.xo(y) - H.xi(y)), lambda y: brim(y) + 3.5 / float(H.xo(y) - H.xi(y)), 3.2, 11, tone=TAN, bevel=1.6, nt=2, step=60)
    # a second and a third layer along the trench, stepping down astern
    for a, b, h in ((-6, 92, 9), (97, 182, 7), (187, 256, 5)):
        plate(H.top, a, b, lambda y: slot(y) + 0.02, 0.285, h, 8, slant=(8 if a == -6 else 24, 24), tone=TAN, bevel=2.4)
        if h > 5:
            plate(H.top, a + 10, b - 14, lambda y: slot(y) + 0.045, 0.21, h + 5, 4, slant=20, tone=TAN, bevel=2.2)
            plate(H.top, a + 14, b - 20, 0.225, 0.262, h + 2.5, 4, slant=20, tone=STEEL, bevel=1.2, nt=2)
        else:
            louvres(H.top, a + 8, b - 8, lambda y: slot(y) + 0.045, 0.25, 6, h)
    # behind it the engine deck: a stepped hood over each inner drive, ribbed, and a crossing bar
    plate(H.top, 266, 343, lambda y: slot(y) + 0.02, 0.30, 7, 8, tone=TAN, bevel=2.6)
    plate(H.top, 284, 345, lambda y: slot(y) + 0.05, 0.265, 13, 5, tone=TAN, bevel=2.4)
    for i in range(6):
        plate(H.top, 290 + i * 8.6, 294.6 + i * 8.6, lambda y: slot(y) + 0.075, 0.24, 15.4, 3, tone=STEEL, bevel=0.8, nt=2, gap=0)
    # the outer column's own steps: a pad under each flak gun and long fairings between
    for a, b in ((-14, 40), (72, 126), (156, 206)):
        plate(H.top, a, b, 0.355, 0.442, 4.5, 5, slant=16, tone=TAN, bevel=2)
    # the trench: works, cross frames, two great pipes
    FINE = 0.7
    works(H.top, 40, 344, 0.0, slot, 9, 7, 7, 1.0, 1.3, 2)
    for y in np.arange(64, 336, 25):
        p = H.top.f(y, 0.0)
        box((0, y, p.z - 3), (35, 4.4, 7), STEEL, None, 0.6)
    FINE = 1.3
    blister(22, -46, 52, H.Zt(0, 0) + 2, 22)
    FINE = 1.0


def flanks():
    """Between the shell and the rim: ribs, racks and droids; one can look straight through."""
    global FINE
    wall = Surf(lambda y, t: Vector((H.X(y, brim(y)) - 2.6, y, H.Zl(y, brim(y)) + 6 + (H.Zt(y, brim(y)) - H.Zl(y, brim(y)) - 12) * t)), (1, 0, 0))
    for (a, b), n in zip(BAYS, (6, 9)):
        # the shell's inner wall: machinery with a gallery along it
        FINE = 0.6
        for t0, t1, s in ((0.03, 0.42, 1), (0.60, 0.97, 2)):
            works(wall, a + 2, b - 2, t0, t1, int(b) + s, 1.5, 5, 0.75, 1.3, 1)
        plate(wall, a + 2, b - 2, 0.45, 0.57, 3.6, 4, tone=STEEL, bevel=0.8, nt=2, step=60)
        FINE = 0.8
        for i in range(n + 1):  # the ribs, every third one heavier
            y = a + 4 + (b - a - 8) * i / n
            big = i % 3 == 0
            u0 = brim(y) - 0.03
            us = [u0 + (rim_in(y) + 0.003 - u0) * j / 6 for j in range(7)]
            for S in (H.top, H.low):
                ps = [S.f(y + 10 * (u - u0), u) for u in us]
                band(ps, [S.n(y, u) for u in us], 10 if big else 5.4 if S is H.low else 4, 11.5 if big else 8.5 if S is H.low else 5, RIB, 2.2 if big else 0.4)
            if big and 0 < i < n:  # a post down inside every heavy one
                u = (u0 + rim_in(y)) / 2
                p, q = H.top.at(y + 10 * (u - u0), u, -8), H.low.at(y + 10 * (u - u0), u, -8)
                tube(p, q, 1.7, METAL, 6)
        # the racks: across the space between each two ribs a row of droids, a little under their outer faces and along their curve,
        # noses to the rim, lying on dark rails
        def rack(y, u, deep):
            y += 10 * (u - brim(y) + 0.03)  # (the ribs lean aft as they run out)
            return H.top.f(y, u) - H.top.n(y, u) * deep
        for i in range(n):
            y = a + 4 + (b - a - 8) * (i + 0.5) / n + (1.6 if i % 3 == 0 else -1.6 if i % 3 == 2 else 0)  # in the middle of the space
            u0, u1 = brim(y), rim_in(y)
            long_ = (rack(y, u1, 0) - rack(y, u0, 0)).length
            room = long_ - 8  # clear of the brim and the rim
            m = int(room / (LONG_DROID + 0.3)) if long_ > 36 else 0
            if n == 6:  # (the brim over this one runs aslant: in one row it leaves room for one only)
                m = 1 if i == 4 else m
                room = m * (LONG_DROID + 0.3)
            for k in range(m):
                u, d = u0 + (u1 - u0) * (long_ - (2 if n == 6 else 3) - room * (1 - (k + 0.5) / m)) / long_, 0.02
                out = (rack(y, u + d, 0) - rack(y, u - d, 0)).normalized()
                up = H.top.n(y, u)
                up = (up - out * up.dot(out)).normalized()
                DROIDS.append(Matrix.Translation(rack(y, u, 5.6)) @ Matrix((out, up.cross(out), up)).transposed().to_4x4() @ HUNG)
        for k in (0.18, 0.5, 0.82) if n == 9 else (0.25, 0.75):
            loft([[rack(y, brim(y) + (rim_in(y) - brim(y)) * k, 9.6) + Vector((c, 0, d)) for c, d in ((-1.6, -0.9), (1.6, -0.9), (1.6, 0.9), (-1.6, 0.9))] for y in np.linspace(a, b, 8)], CORE)
        FINE = 1.0
    # the rim: a beam in the hull's own outline, plated in lengths
    def beam(y):
        us = (rim_in(y), (1 + rim_in(y)) / 2, 1.0)
        return [H.top.at(y, u, -1.6) for u in us] + [H.low.at(y, u, -1.6) for u in us[::-1]]
    loft([beam(y) for y in np.linspace(-140, 214, 20)], CORE)
    ys = [-136, -92, -48, -6, 22, 68, 114, 160, 210]
    for a, b in zip(ys, ys[1:]):
        if a == -6:
            continue
        for S in (H.top, H.low):
            plate(S, a, b, rim_in, 0.998, 0.6, 5, tone=TAN, bevel=1.4, nt=2, step=60)
        plate(H.edge, a, b, 0.0, 0.40, 0.4, 5, tone=TAN, bevel=0.7, nt=2, step=60)
        plate(H.edge, a, b, 0.60, 1.0, 0.4, 5, tone=TAN, bevel=0.7, nt=2, step=60)
    # the buttress between the bays: a solid arm out to the rim
    for S in (H.top, H.low):
        plate(S, -12, 28, 0.54, 0.998, 3, 11, slant=8, tone=TAN, bevel=2)
        plate(S, -5, 21, 0.60, 0.90, 6.5, 5, slant=8, tone=TAN, bevel=2)
    plate(H.edge, -11, 31, 0, 1, 3, 10, bevel=1.2)
    for a, b in ((-380, -330), (-326, -262), (-258, -200), (-196, -136), (214, 280), (280, 345)):
        plate(H.edge, a, b, 0, 1, 0.5, 10, bevel=1, tone=TAN)


def corners_():
    """The stern's corners: a great plate for the emblem, a drum of three vents behind it, and a deep cut between them and the shell."""
    global FINE
    for S in (H.top, H.low):
        plate(S, 210, 347, 0.545, 0.997, 0.6, 10, slant=(6, 0))
        FINE = 0.6
        works(S, 214, 344, 0.503, 0.54, 71, 7, 6, 1.6, 0.8, 1)
        FINE = 1.0
    FINE = 1.7  # the emblem is seen from near
    plate(H.top, 222, 286, 0.61, 0.955, 5.5, 5, slant=(8, 0), tone=TAN, bevel=2.4)
    FINE = 1.0
    plate(H.top, 292, 341, 0.61, 0.93, 4, 5, tone=BLUE, bevel=2.4)
    for u in (0.675, 0.77, 0.865):
        c, n = H.top.at(316, u, 4), H.top.n(316, u)
        turn([(9.6, -2), (9.6, 2.2), (8.4, 3.2), (7.2, 3.2), (6.6, 0.6), (0, 0.6)], c, n, STEEL, 16)
        turn([(3.0, 0), (3.0, 2.6), (2.2, 3.2), (0, 3.2)], c, n, METAL, 10)
    plate(H.low, 226, 338, 0.62, 0.94, 5, 5, slant=(8, 0), tone=TAN, bevel=2.4)
    for y in (238, 262, 286, 310):  # outlets along the rim
        plate(H.edge, y, y + 15, 0.2, 0.8, 2.4, 4, tone=STEEL, bevel=0.8, nt=2)


def belly():
    """A long hangar in her keel, framed, between two docking rails; a keel plate ahead of it, two turned domes astern."""
    global FINE
    FINE = 0.8
    deep = Surf(lambda y, t: Vector((0.30 * float(H.xo(y)) * t, y, H.Zl(y, 0.30 * t) + 7)), (0, 0, -1))
    works(deep, 62, 200, 0.05, 0.62, 5, 0, 5, 0.7, 1.4, 2)
    for y in (62, 84, 106, 128, 150, 172, 194):
        us = (0.0, 0.10, 0.20, 0.32)
        band([H.low.f(y, u) for u in us], [H.low.n(y, max(u, 0.01)) for u in us], 7 if y in (62, 128, 194) else 4, 7, STEEL, 0.6)
    FINE = 1.0
    plate(H.low, 44, 62, 0.0, 0.325, 1.5, 9, tone=TAN)
    plate(H.low, 198, 232, 0.0, 0.325, 1.5, 9, tone=TAN)
    for a, b in ((58, 128), (131, 201)):
        plate(H.low, a, b, 0.215, 0.32, 5, 9, tone=TAN, bevel=1.8)
        plate(H.low, a + 8, b - 8, 0.24, 0.295, 8.5, 5, tone=STEEL, bevel=1.4, nt=2)
    plate(H.low, -40, 40, 0.05, 0.27, 6, 8, slant=(8, 0), tone=TAN, bevel=2.4)
    plate(H.low, -24, 28, 0.09, 0.21, 11, 6, slant=(6, 0), tone=TAN, bevel=2.2)
    plate(H.low, 240, 338, 0.05, 0.28, 5, 8, tone=TAN, bevel=2.4)
    c = H.low.at(286, 0.165, 5)
    turn([(20, -3), (20, 1.5), (18.5, 3), (15, 3), (14, 1.2), (12.5, 1.2), (11.5, 4.5), (8, 7), (4, 8), (0, 8.2)], c, (0, 0, -1), STEEL, 24)
    for a, b in ((-14, 44), (74, 130), (160, 204)):
        plate(H.low, a, b, 0.355, 0.44, 4, 5, slant=14, tone=TAN, bevel=2)


def drives():
    """Five drives of three kinds in one transom: a great round one, a wide one either side, and a cluster of three outboard."""
    global FINE
    lip(H, 346, 15, 1, inset=8, tone=TAN)
    y = 366.0
    # the great one: a stepped barrel with staves, a deep throat, eight vanes round a cone
    r, l = 30.0, 34.0
    turn([(r * 0.80, -l), (r * 1.02, -l + 3), (r * 1.02, -l * 0.45), (r * 0.92, -l * 0.38), (r * 0.92, -l * 0.12), (r * 0.98, 0), (r * 1.05, l * 0.38), (r, l * 0.44), (r * 0.90, l * 0.42), (r * 0.78, l * 0.05), (r * 0.70, -l * 0.25)], (0, y, 3), (0, 1, 0), NOZZLE, 32, True)
    for i in range(14):
        a = 2 * math.pi * (i + 0.5) / 14
        box((math.cos(a) * r, y + 1, 3 + math.sin(a) * r), (5.6, l * 0.46, 2.6), STEEL, Matrix.Rotation(-(a - math.pi / 2), 3, 'Y'), 0.3)
    turn([(r * 0.30, -l * 0.3), (r * 0.27, -l * 0.02), (r * 0.15, l * 0.15), (0, l * 0.18)], (0, y, 3), (0, 1, 0), NOZZLE, 14)
    for i in range(8):
        a = 2 * math.pi * (i + 0.5) / 8
        box((math.cos(a) * r * 0.48, y - l * 0.12, 3 + math.sin(a) * r * 0.48), (1.6, l * 0.2, r * 0.46), NOZZLE, Matrix.Rotation(-(a - math.pi / 2), 3, 'Y'))
    fire(0, y - l * 0.24, 3, r * 0.76, r * 0.76, 24, 2)
    # the wide ones: a flat mouth with two hoods and upright slats
    x, a, b = 66.0, 26.0, 16.5
    loft([stadium(x, y + d, 1.5, a * k, b * q) for d, k, q in ((-26, 0.9, 0.9), (-24, 1.03, 1.05), (-11, 1.03, 1.05), (-10, 0.93, 0.92), (-4, 0.93, 0.92), (-3, 1.0, 1.0), (9, 1.05, 1.06), (11, 1.0, 1.0), (10.6, 0.92, 0.88), (-6, 0.86, 0.80))], NOZZLE)
    for s in (-1, 1):
        box((x, y + 5, 1.5 + s * b * 1.06), (a * 1.35, 12, 4), STEEL, None, 1.0)
    fire(x, y - 5.6, 1.5, a * 0.84, b * 0.77, 20, 3.4)
    for i in range(6):
        box((x + (i - 2.5) * 7.2, y - 1.5, 1.5), (1.7, 9, b * 1.62), NOZZLE)
    # the clusters: three small tubes in a frame
    for x, z, r in ((111, 9.5, 8.2), (111, -8.5, 8.2), (129, 0.5, 7.4)):
        turn([(r * 0.7, -22), (r * 1.1, -20), (r * 1.1, -8), (r * 0.94, -7), (r * 0.94, 2), (r * 1.06, 3), (r * 1.06, 7), (r * 0.86, 7), (r * 0.72, -4)], (x, y, z), (0, 1, 0), NOZZLE, 16, True)
        fire(x, y - 3.8, z, r * 0.74, r * 0.74, 14, 2)
    box((114, y - 9, 0.5), (32, 5, 40), STEEL, None, 1.4)
    FINE = 0.8
    for x, h in ((33.5, 60), (97, 44), (143, 24)):
        box((x, 358, 0), (4, 10, h), STEEL, None, 0.6)
    for x in (152, 163, 174):
        box((x, 357, -1.5), (7, 9, 15 - (x - 152) * 0.35), WORKS, None, 1)
    FINE = 1.0


def fire(x, y, z, a, b, n, p):
    bm = bmesh.new()
    bm.faces.new([bm.verts.new(v) for v in stadium(x, y, z, a, b, n, p)])
    bm.normal_update()
    if list(bm.faces)[0].normal.y < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
    add(bm, FIRE, 0, False)
    out = 366 + {24: 14.6, 20: 10.6, 14: 6.6}[n] + 0.7  # its soft light lies in the mouth itself
    FLAMES.append((x, z, a, b, y))
    bm = bmesh.new()
    bm.faces.new([bm.verts.new(v) for v in stadium(x, out, z, a * 1.7, b * 1.7, 16, 2)])
    bm.normal_update()
    if list(bm.faces)[0].normal.y < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
    add(bm, FLARE, 0, False)


def fins():
    up = H.Zt(290, 96 / float(H.xo(290))) - 14
    fin([(96, 206, 344, up, 18), (112, 232, 346, 62, 16), (130, 268, 352, 104, 13), (144, 306, 366, 148, 11), (151, 338, 384, 190, 9), (152, 366, 404, 226, 7)], pod=(6, 32, 28), rungs=12, cheek=(0.08, 0.5))
    plate(H.top, 200, 343, T(82), T(113), 9, 4, tone=TAN, bevel=3)
    down = H.Zl(280, 0.45)
    fin([(96, 236, 330, down + 12, 13), (106, 262, 338, -62, 11), (122, 310, 358, -112, 7)], rungs=6)
    plate(H.low, 226, 338, T(84), T(112), 7, 4, tone=TAN, bevel=3)


# ---- what is built once and stands in many places ------------------------------------------------------------------------------
STAMPS = {'heavy': (1, 500), 'flak': (3, 700), 'droid': (5, 900)}  # its number (its barrels the next), and where it is built
BREECH = {'heavy': (0, -5.0, 3.9), 'flak': (0, -1.6, 2.7)}
LONG = {'heavy': 31.0, 'flak': 9.0}


def stamps():
    global GUN, FINE
    FINE = 1.5
    for kind, (k, x0) in STAMPS.items():
        o = Vector((x0, 0, AWAY))
        q = lambda a, b, c: o + Vector((a, b, c))
        GUN = k
        if kind == 'heavy':  # a round-backed house cut flat ahead, two long barrels
            plan = [(-5.6, -7.0), (5.6, -7.0), (7.2, -2.0), (6.6, 4.5), (3.4, 8.0), (-3.4, 8.0), (-6.6, 4.5), (-7.2, -2.0)]
            loft([[q(a * s, b * s + f, c) for a, b in plan] for c, s, f in ((0.15, 0.98, 0), (4.4, 1.0, 0), (6.6, 0.84, 0.8), (7.6, 0.5, 1.6))], TAN)
            box(q(0, 3.2, 7.4), (4.4, 5.0, 1.6), BLUE, None, 0.4)
            for s in (-1, 1):
                box(q(s * 6.9, 0.5, 3.0), (1.6, 6.0, 3.0), STEEL, None, 0.4)
            GUN = k + 1
            b = Vector(BREECH[kind]) + o
            for s in (-3.2, 3.2):
                turn([(1.9, -0.5), (1.9, 8.5), (1.1, 9.2), (0.95, 26), (1.45, 26.4), (1.45, 31), (0.7, 31), (0, 29.5)], b + Vector((s, 0, 0)), (0, -1, 0), METAL, 8)
        elif kind == 'flak':  # a low drum with a cheek each side and four short barrels
            turn([(4.6, 0.1), (4.6, 1.6), (3.8, 3.6), (2.0, 4.7), (0, 4.9)], o, (0, 0, 1), TAN, 12)
            for s in (-1, 1):
                box(q(s * 3.9, -0.6, 2.6), (1.4, 5.4, 3.0), BLUE, None, 0.4)
            GUN = k + 1
            b = Vector(BREECH[kind]) + o
            for s in (-1.5, 1.5):
                for z in (-0.65, 0.75):
                    turn([(0.75, -1), (0.75, 4.2), (0.42, 4.6), (0.42, 9), (0, 9)], b + Vector((s, 0, z)), (0, -1, 0), METAL, 6)
        else:  # a droid fighter folded up: two pale blades laid back along its flanks like a beetle's wings, its head out ahead of them
            FINE = 1.0
            for s in (-1, 1):
                rows = []
                for y, w, c in ((-4.5, 1.4, 0.9), (-1.0, 2.3, 2.4), (5.0, 2.7, 2.7), (12.5, 1.5, 0.7)):
                    m = q(s * w, y, 0.6)
                    d, e = Vector((s * 0.86, 0, -0.51)), Vector((s * 0.51, 0, 0.86))
                    rows.append([m + d * c, m + e * 0.55, m - d * c * 0.8, m - e * 0.55])
                loft(rows, TAN)
            loft([[q(a * w, y, -0.4 + c * h) for a, c in ((-1, 0), (-0.6, 0.9), (0.6, 0.9), (1, 0), (0, -0.9))] for y, w, h in ((-9.4, 0.8, 0.6), (-7.4, 2.2, 1.5), (-3.6, 1.9, 1.6), (0.5, 1.0, 1.0))], BLUE)
            box(q(0, 2.0, 1.8), (1.6, 6.5, 2.0), METAL)
    GUN, FINE = 0, 1.0


def seat(name, kind, S, y, t, h, up=1, foot=3.5, astern=False):
    """A gun stands upright on the hull there, on a round foot of its own (which doesn't turn)."""
    p = S.at(y, t, h)
    r = 8.6 if kind == 'heavy' else 5.6
    z = p.z + up * foot
    turn([(r * 1.06, -foot - 4), (r * 1.06, -0.9), (r * 0.92, 0), (0, 0)], (p.x, p.y, z), (0, 0, up), STEEL, 16)
    GUNS.append((name, kind, (p.x, p.y, z), up, astern))


def arm():
    for i, y in enumerate((-312, -252, -192, -130)):
        seat(f'HP_PRONG_{i + 1}', 'heavy', H.top, y, 0.48, 4.5, 1, 1.6)
    for i, y in enumerate((-236, -146)):
        seat(f'HP_PRONG_{i + 5}', 'heavy', H.low, y, 0.48, 2, -1, 1.6)
    seat('HP_FLAK_1', 'flak', H.top, 8, 0.75, 6.5)  # on the buttress
    seat('HP_FLAK_2', 'flak', H.low, 8, 0.75, 6.5, -1)
    seat('HP_FLAK_3', 'flak', H.top, 14, 0.398, 4.5)  # along the shell
    seat('HP_FLAK_4', 'flak', H.top, 100, 0.398, 4.5)
    seat('HP_FLAK_5', 'flak', H.top, 178, 0.398, 4.5)
    seat('HP_FLAK_6', 'flak', H.top, 114, 0.952, 0.6, 1, 2.2)  # on the rim
    seat('HP_FLAK_7', 'flak', H.low, 160, 0.952, 0.6, -1, 2.2)
    seat('HP_FLAK_8', 'flak', H.low, 14, 0.398, 4, -1)
    seat('HP_FLAK_9', 'flak', H.top, 336, 0.95, 0.6, 1, 2.2, True)  # and the one that looks after her stern


edge_ys = [y + d for a, b in BAYS for y in (a, b) for d in (-0.4, 0.4)]
into = lambda y: (1 - brim(y)) * float(H.xo(y) - H.xi(y)) - 4 if any(a < y < b for a, b in BAYS) else 3
H.core(sorted([*np.linspace(-376, 356, 46), *edge_ys]), 7, into)
prongs()
keystone()
shell()
flanks()
corners_()
belly()
drives()
fins()
arm()
stamps()

# ---- one half, cut clean at the middle; what can't be seen from anywhere goes ------------------------------------------------------
FLIP = Matrix.Scale(-1, 4, (1, 0, 0))
me = bpy.data.meshes.new('half')
me.from_pydata(V_, [], F_)
for n, v in (('paint', PAINT_), ('shade', SHADE_), ('fine', FINE_), ('gun', GUN_)):
    me.attributes.new(n, 'FLOAT', 'FACE').data.foreach_set('value', v)
bm = bmesh.new()
bm.from_mesh(me)
bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], dist=1e-4, plane_co=(0, 0, 0), plane_no=(1, 0, 0), clear_inner=True)
bmesh.ops.triangulate(bm, faces=bm.faces, quad_method='BEAUTY', ngon_method='BEAUTY')
bmesh.ops.dissolve_degenerate(bm, dist=1e-3, edges=bm.edges)
bm.normal_update()
paint_l, gun_l = bm.faces.layers.float['paint'], bm.faces.layers.float['gun']
bm.verts.index_update()
solid = [f for f in bm.faces if f[paint_l] != FLARE]
vs = [v.co.copy() for v in bm.verts]
fs = [[v.index for v in f.verts] for f in solid]
tree = BVHTree.FromPolygons(vs + [FLIP @ v for v in vs], fs + [[i + len(vs) for i in f] for f in fs])
RAYS = []
for i in range(80):
    z = 1 - 2 * (i + 0.5) / 80
    t = i * 2.399963
    RAYS.append(Vector((math.sqrt(1 - z * z) * math.cos(t), math.sqrt(1 - z * z) * math.sin(t), z)))
seen = lambda p, n: any(d.dot(n) > 0.03 and tree.ray_cast(p, d)[0] is None for d in RAYS)
gone = []
for f in solid:
    n = f.normal
    a_, b_, c_ = (v.co for v in f.verts)
    m = min(7, 2 + int(math.sqrt(f.calc_area()) / 4))  # the larger the face, the more places on it are tried
    tried = [((i + 0.33) / m, (j + 0.33) / m) for i in range(m) for j in range(m - i)] + [(0.03, 0.03), (0.94, 0.03), (0.03, 0.94), (0.48, 0.03), (0.03, 0.48), (0.48, 0.49)]
    if not any(seen(a_ + (b_ - a_) * u + (c_ - a_) * v + n * 0.05, n) for u, v in tried):
        gone.append(f)
bmesh.ops.delete(bm, geom=gone, context='FACES')
bm.to_mesh(me)
bm.free()
me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
me.set_sharp_from_angle(angle=D(30))
# the two halves meet in the middle: what is cut there is as smooth as if she were one piece
ns = np.empty(len(me.loops) * 3, np.float32)
me.corner_normals.foreach_get('vector', ns)
ns = ns.reshape(-1, 3)
co, vi = np.empty(len(me.vertices) * 3, np.float32), np.empty(len(me.loops), np.int32)
me.vertices.foreach_get('co', co)
me.loops.foreach_get('vertex_index', vi)
ns[(np.abs(co.reshape(-1, 3)[vi, 0]) < 1e-3) & (np.abs(ns[:, 0]) < 0.5), 0] = 0
me.normals_split_custom_set((ns / np.linalg.norm(ns, axis=1, keepdims=True)).tolist())
half = bpy.data.objects.new('half', me)
scene.collection.objects.link(half)


def face_values(name):
    a = np.empty(len(me.polygons), dtype=np.float32)
    me.attributes[name].data.foreach_get('value', a)
    return a


pf, gun_f = (np.rint(face_values(n)).astype(int) for n in ('paint', 'gun'))
count = lambda k: int((gun_f == k).sum())
whole = 2 * (count(0) - int((pf == FLARE).sum()) + sum(count(STAMPS[g[1]][0]) + count(STAMPS[g[1]][0] + 1) for g in GUNS) + len(DROIDS) * count(5))
say('whole', whole, 'triangles;', len(gone) * 2, 'hidden ones dropped;', len(GUNS) * 2, 'guns', len(DROIDS) * 2, 'droids of', count(5))


def standing(at, up=1, size=1.0, astern=False):
    return Matrix.Translation(at) @ Matrix.Rotation(math.pi if astern else 0, 4, 'Z') @ (Matrix.Rotation(math.pi, 4, 'Y') if up < 0 else Matrix.Identity(4)) @ Matrix.Scale(size, 4)


if os.environ.get('SHAPE_ONLY'):
    TONES = [0.46, 0.36, 0.26, 0.16, 0.07, 0.22, 0.24, 0.02, 0.9, 0, 0.36]
    me.attributes.new('tone', 'FLOAT', 'FACE').data.foreach_set('value', np.array(TONES, np.float32)[pf])

    def part(keep, move):
        b = bmesh.new()
        b.from_mesh(me)
        bmesh.ops.delete(b, geom=[f for f, k in zip(list(b.faces), keep) if not k], context='FACES')
        m = bpy.data.meshes.new('part')
        bmesh.ops.transform(b, matrix=move, verts=b.verts)
        b.to_mesh(m)
        b.free()
        return m
    shown = part((gun_f == 0) & (pf != FLARE), Matrix.Identity(4))
    copies = [(shown, Matrix.Identity(4))]
    for kind, (k, x0) in STAMPS.items():
        m = part((gun_f == k) | (gun_f == k + 1) & (kind != 'droid'), Matrix.Translation((-x0, 0, -AWAY)))
        copies += [(m, standing(p, up, 1, a)) for _, g, p, up, a in GUNS if g == kind] if kind != 'droid' else [(m, p) for p in DROIDS]
    half.hide_render = True
    for m, at in copies:
        for s in (Matrix.Identity(4), FLIP):
            ob = bpy.data.objects.new('o', m)
            ob.matrix_world = s @ at
            scene.collection.objects.link(ob)
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = int(os.environ.get('SAMPLES', 40))
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 3
    scene.render.film_transparent = True
    scene.render.image_settings.color_mode = 'RGBA'
    scene.view_settings.view_transform = 'Standard'
    world = bpy.data.worlds.new('w')
    scene.world = world
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs[0].default_value = (0.23, 0.26, 0.31, 1)
    sun = bpy.data.objects.new('s', bpy.data.lights.new('s', 'SUN'))
    sun.data.energy, sun.data.angle = 3.0, 0.03
    scene.collection.objects.link(sun)
    fill = bpy.data.objects.new('f', bpy.data.lights.new('f', 'SUN'))
    fill.data.energy, fill.data.angle = 0.5, 0.5
    scene.collection.objects.link(fill)
    cam = bpy.data.objects.new('c', bpy.data.cameras.new('c'))
    scene.collection.objects.link(cam)
    scene.camera = cam
    cam.data.clip_end = 20000
    mt = bpy.data.materials.new('clay')
    mt.use_nodes = True
    nt = mt.node_tree
    at = nt.nodes.new('ShaderNodeAttribute')
    at.attribute_name = 'tone'
    b = nt.nodes['Principled BSDF']
    nt.links.new(at.outputs['Fac'], b.inputs['Base Color'])
    b.inputs['Roughness'].default_value = 0.62
    for m in {m.name: m for m, _ in copies}.values():
        m.materials.append(mt)
    WIDTH = int(os.environ.get('WIDE', 1200))
    want = os.environ['SHAPE_VIEWS'].split(',') if os.environ.get('SHAPE_VIEWS') else None
    # name, the way to the camera, up in the picture, how wide it sees (0: with perspective), the shape of the picture, the sun, the middle
    VIEWS = [('quarter', (-0.62, -0.86, 0.56), (0, 0, 1), 0, 0.72, (-0.75, 0.05, 0.75), (0, 14, 62)),
             ('top', (0, 0, 1), (1, 0, 0), 850, 0.62, (-0.55, 0.45, 0.62), (0, 0, 0)),
             ('side', (-1, 0, 0), (0, 0, 1), 850, 0.57, (-0.6, -0.4, 0.75), (0, 0, 48)),
             ('rear', (0, 1, 0), (0, 0, 1), 640, 0.76, (0.5, 0.7, 0.6), (0, 0, 48)),
             ('stern', (-0.7, 0.9, 0.5), (0, 0, 1), 0, 0.70, (-0.75, 0.5, 0.75), (0, 40, 30)),
             ('close', (-0.55, -0.6, 0.55), (0, 0, 1), -340, 0.70, (-0.75, 0.05, 0.75), (-95, -60, 10)),
             ('flank', (-0.8, 0.25, 0.55), (0, 0, 1), -380, 0.70, (-0.75, 0.05, 0.75), (-120, 170, 0)),
             ('below', (-0.6, -0.7, -0.6), (0, 0, 1), 0, 0.70, (-0.6, -0.5, -0.4), (0, 0, 0))]
    for name, way, up, wide, tall, light, mid in VIEWS:
        if want and name not in want:
            continue
        way, mid = Vector(way).normalized(), Vector(mid)
        right = Vector(up).cross(way).normalized()
        m = Matrix((right, way.cross(right), way)).transposed().to_4x4()
        m.translation = mid + way * (3000 if wide > 0 else 1870 if not wide else -wide * 2.1)
        cam.matrix_world = m
        cam.data.type = 'ORTHO' if wide > 0 else 'PERSP'
        if wide > 0:
            cam.data.ortho_scale = wide
        else:
            cam.data.angle = D(27)
        sun.rotation_euler = Vector(light).to_track_quat('Z', 'Y').to_euler()
        fill.rotation_euler = Vector((-light[0], -light[1] - 0.4, 0.3)).to_track_quat('Z', 'Y').to_euler()
        scene.render.resolution_x, scene.render.resolution_y = WIDTH, int(WIDTH * tall)
        scene.render.filepath = os.path.join(os.environ['SHAPE_ONLY'], f'raw_{name}.png')
        bpy.ops.render.render(write_still=True)
    sys.exit()

# ---- the texture sheet ---------------------------------------------------------------------------------------------------------
ship = half
other = bpy.data.objects.new('other', me.copy())  # the other half: it only shades the one that is painted
other.matrix_world = FLIP
scene.collection.objects.link(other)
for ob in (other,):  # (the light behind the engines shades nothing)
    b = bmesh.new()
    b.from_mesh(ob.data)
    bmesh.ops.delete(b, geom=[f for f, k in zip(list(b.faces), pf) if k == FLARE], context='FACES')
    b.to_mesh(ob.data)
    b.free()
scene.render.engine = 'CYCLES'
scene.cycles.device = 'CPU'
me.uv_layers.new(name='uv')
bpy.ops.object.select_all(action='DESELECT')
bpy.context.view_layer.objects.active = ship
ship.select_set(True)
dim = np.isin(pf, (WORKS, CORE, STEEL, METAL, NOZZLE, FIRE)) & (gun_f == 0)
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_mode(type='FACE')
bpy.ops.object.mode_set(mode='OBJECT')
for some in (dim, ~dim):
    me.polygons.foreach_set('select', some.tolist())
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.uv.smart_project(angle_limit=D(64), island_margin=0.0002, area_weight=0.0, correct_aspect=True)
    bpy.ops.object.mode_set(mode='OBJECT')
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.select_all(action='SELECT')
bpy.ops.uv.average_islands_scale()
bpy.ops.object.mode_set(mode='OBJECT')


def uvs():
    a = np.empty(len(me.loops) * 2, dtype=np.float32)
    me.uv_layers.active.data.foreach_get('uv', a)
    return a.reshape(-1, 2)


fine = face_values('fine')
N_ = np.array([p.normal for p in me.polygons])
k = fine * np.select([pf == CORE, pf == FLARE, dim], [0.42, 0.2, 0.85], 1.0)
k = k * np.where((N_[:, 2] < -0.3) & (gun_f == 0) & ~dim, 0.76, 1.0)  # what looks down is seldom seen
me.uv_layers.active.data.foreach_set('uv', (uvs() * np.repeat(k, 3)[:, None]).astype(np.float32).ravel())
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.uv.select_all(action='SELECT')
bpy.ops.uv.pack_islands(rotate=True, rotate_method='ANY', scale=True, margin_method='FRACTION', margin=0.0007, shape_method='CONCAVE')
bpy.ops.object.mode_set(mode='OBJECT')
t = uvs().reshape(-1, 3, 2)
flat = 0.5 * np.abs((t[:, 1, 0] - t[:, 0, 0]) * (t[:, 2, 1] - t[:, 0, 1]) - (t[:, 2, 0] - t[:, 0, 0]) * (t[:, 1, 1] - t[:, 0, 1]))
area = np.array([p.area for p in me.polygons])
main = ~dim & (fine == 1) & (N_[:, 2] > 0.3) & (pf != FLARE)
PPU = math.sqrt(flat[main].sum() * SIZE * SIZE / area[main].sum())
fit = lambda some: math.sqrt(flat[some].sum() * SIZE * SIZE / area[some].sum())
say(f'sheet {flat.sum() * 100:.0f}% used, texels to a unit: {PPU:.2f} on top, {fit(pf == RIB):.2f} on the ribs, {fit(dim):.2f} on the works, {fit(fine == 1.7):.2f} on the emblems')

# ---- what each texel is -----------------------------------------------------------------------------------------------------------
scene.render.bake.margin = 4
scene.render.bake.margin_type = 'EXTEND'
mat = bpy.data.materials.new('m')
mat.use_nodes = True
me.materials.clear()
me.materials.append(mat)
nodes, links = mat.node_tree.nodes, mat.node_tree.links
nodes.clear()
out = nodes.new('ShaderNodeOutputMaterial')
emit = nodes.new('ShaderNodeEmission')
cloth = nodes.new('ShaderNodeBsdfDiffuse')
target = nodes.new('ShaderNodeTexImage')
nodes.active = target


def bake(source, samples, kind='EMIT'):
    img = bpy.data.images.new('b', SIZE, SIZE, float_buffer=True, alpha=True)
    img.colorspace_settings.name = 'Non-Color'
    img.generated_color = (0, 0, 0, 0)
    target.image = img
    links.new((emit if kind == 'EMIT' else cloth).outputs[0], out.inputs[0])
    links.new(source, emit.inputs[0] if kind == 'EMIT' else cloth.inputs['Normal'])
    scene.cycles.samples = samples
    bpy.ops.object.bake(type=kind, use_clear=True)
    a = np.empty(SIZE * SIZE * 4, dtype=np.float32)
    img.pixels.foreach_get(a)
    bpy.data.images.remove(img)
    return a.reshape(SIZE, SIZE, 4)[::-1]  # top row first, as the game's textures


def ambient(distance, inside=False):
    n = nodes.new('ShaderNodeAmbientOcclusion')
    n.inputs['Distance'].default_value, n.samples, n.inside = distance, 8, inside
    return n.outputs['AO']


SC = 1.0  # what Sheet.look asks for: a drawing's unit is one of the ship's
geo = nodes.new('ShaderNodeNewGeometry')
attrs = {}
for n in ('paint', 'shade', 'gun'):
    attrs[n] = nodes.new('ShaderNodeAttribute')
    attrs[n].attribute_name = n
soft = nodes.new('ShaderNodeBevel')
soft.samples = 6
soft.inputs['Radius'].default_value = 0.45
flags = bake(attrs['paint'].outputs['Fac'], 1)
full = flags[..., 3] > 0.5
at_ = np.flatnonzero(full.ravel())  # everything below is worked out only where the sheet holds something
only = lambda a: a.reshape(SIZE * SIZE, -1)[at_]
paint = np.rint(only(flags)[:, 0]).astype(np.int8)
pos = only(bake(geo.outputs['Position'], 1))[:, :3]
nrm = only(bake(geo.outputs['True Normal'], 1))[:, :3]
shade = only(bake(attrs['shade'].outputs['Fac'], 1))[:, 0]
stamp = np.rint(only(bake(attrs['gun'].outputs['Fac'], 1))[:, 0]).astype(np.int8)
occ = np.clip(only(bake(ambient(22), 20))[:, 0], 0, 1)
tight = np.clip(only(bake(ambient(3.0), 20))[:, 0], 0, 1)
ridge = 1 - np.clip(only(bake(ambient(0.8, True), 20))[:, 0], 0, 1)
round_ = only(bake(soft.outputs['Normal'], 16, 'NORMAL'))[:, :3] * 2 - 1
round_[:, 1] *= -1  # rows run down
say('baked', len(at_), 'texels')
for kind, (k, x0) in STAMPS.items():  # what is built far off is drawn as if it stood at the middle
    pos[(stamp == k) | (stamp == k + 1)] -= np.array([x0, 0, AWAY], np.float32)

# ---- the drawings the plates come from: great plates for the shell, smaller ones for its steps, and the works --------------------------
Q = 16  # dots to a unit
great = plating(160, 240, 21, (46, 24), (17, 9), 0.55, 0.34, 0.16, 0.60, 0.22)
small = plating(160, 160, 33, (18, 13), (6.5, 5), 1.2, 0.26, 0.14, 0.66, 0.18)
deep = machinery(72, 72, 5)
EMBLEM = (0.785, 254.0, 21.0)  # how far out on the stern's corner, how far aft, and half its width
CORNER = Vector((H.X(EMBLEM[1], EMBLEM[0]), EMBLEM[1], 0))
FLAKS = [(p[0], p[1], p[2]) for _, k, p, _, _ in GUNS if k == 'flak']
HEAVY = [(p[0], p[1], p[2]) for _, k, p, _, _ in GUNS if k == 'heavy']
yy = np.linspace(-400, 420, 1641)
XI, XO, BR = (np.array([f(y) for y in yy], np.float32) for f in (lambda y: float(H.xi(y)), lambda y: float(H.xo(y)), brim))


KNOWN = (paint, nrm, shade, stamp, occ, tight, ridge)


def painted(pos):
    """Colour, light, gloss and height at these places, some at a time: the whole sheet at once takes gigabytes."""
    parts = [painted_part(pos[i:i + 250000], *(v[i:i + 250000] for v in KNOWN)) for i in range(0, len(pos), 250000)]
    return [np.concatenate(v) for v in zip(*parts)]


def painted_part(pos, paint, nrm, shade, stamp, occ, tight, ridge):
    X, Y, Z = pos.T
    here = stamp == 0
    xi, xo = np.interp(Y, yy, XI), np.interp(Y, yy, XO)
    u_ = np.where(here, (X - xi) / np.maximum(xo - xi, 1), 0)  # how far out it lies, from the gap or the keel to the rim
    above = nrm[:, 2] > 0
    side = np.where(np.abs(nrm[:, 2]) > 0.55, 2, np.where(np.abs(nrm[:, 0]) > 0.6, 0, 1))
    skin = np.isin(paint, (TAN, BLUE))
    deck = here & skin & (side == 2)
    # the drawings lie along her lines: across the shell by how far out a place is, so that plates narrow toward the bow as she does
    lane = np.where(Y < -60, 34 + u_ * 78, u_ * 190)
    off = np.floor(shade * 97) * 1.37
    U = np.where(deck, lane + off * 0.5 + 40 * ~above, np.where(side == 0, Y, X) + 300 + off)
    V = np.where(deck, Y + 500 + off * 3.1, np.where(side == 2, Y, Z) + 300 + off * 2.3)
    works_ = np.isin(paint, (WORKS, CORE))
    broad = deck & (shade > 0.35)
    pick = lambda name: np.where(works_, deep.look(name, U / 0.9, V / 0.9), np.where(broad, great.look(name, U, V), small.look(name, U, V)))
    height, tone, rim, lamp = (pick(n) for n in ('height', 'tone', 'rim', 'lamp'))
    plain = np.isin(paint, (NOZZLE, GLASS, FIRE, FLARE)) | (stamp > 0)
    height, tone, rim = np.where(plain, 0, height), np.where(plain, 1, tone), np.where(plain, 0, rim)
    frame = np.isin(paint, (STEEL, METAL, RIB))
    height, tone, rim = np.where(frame, height * 0.4, height), np.where(frame, 1 + (tone - 1) * 0.5, tone), np.where(frame, rim * 0.4, rim)
    dome = here & skin & (X < 27) & (np.abs(Y - 3) < 56) & (Z > H.Zt(0, 0) + 3)  # the blister is one smooth shell with a few seams
    height, tone, rim = np.where(dome, 0, height), np.where(dome, 1, tone), np.where(dome, 0, rim)

    def line(d, wide=0.36, deep_=0.16, dark=0.5, where=True):
        """A cut seam where d is nought."""
        nonlocal height, tone, rim
        on_ = where & (np.abs(d) < wide / 2 + 0.4 / PPU)
        height, tone, rim = np.where(on_, -deep_, height), np.where(on_, np.minimum(tone, dark), tone), np.where(on_, 0, rim)

    for y in (-26, -8, 12, 32):
        line(Y - y, 0.4, 0.14, 0.55, dome)
    line(X - 8, 0.4, 0.14, 0.55, dome & (Y > -26))

    # ---- markings. 0 the armour as it is, 1 dark blue, 2 a shade of it darker, 3 white, 4 pale sand ------------------------------
    dye = np.zeros(len(X), np.int8)

    def lay(which, where):
        nonlocal dye
        dye = np.where(where, which, dye)

    top_, low_ = deck & above, deck & ~above
    # chevrons that follow her wedge: across the prongs' outer leaves and the rim, the same two everywhere
    slope = Y - 0.55 * (X - xi)
    for y0, w in ((-282, 11), (-266, 3)):
        lay(1, here & skin & (paint == TAN) & (u_ > 0.67) & (np.abs(slope - y0 + 26) < w / 2))
    lay(1, here & skin & (paint == TAN) & (u_ < 0.29) & (Y < -90) & (np.abs(Y + 212) < 5))
    lay(1, here & skin & (paint == TAN) & (u_ < 0.29) & (Y < -90) & (np.abs(Y + 202) < 1.4))
    for y0, w in ((92, 13), (108, 3.2)):
        lay(1, here & skin & (paint == TAN) & (u_ > 0.88) & (np.abs(Y - y0) < w / 2))
    # a stripe along the raised brim over each open flank, and one across the engine deck
    d_brim = X - (xi + (xo - xi) * np.interp(Y, yy, BR)) + 1.4
    lay(1, deck & (((Y > -58) & (Y < -14)) | ((Y > 30) & (Y < 204))) & (np.abs(d_brim) < 1.5))
    lay(1, top_ & (paint == TAN) & (Y > 262) & (Y < 270) & (u_ < 0.31))
    lay(1, dome & (X < 3.4) & (Y > -14))
    lay(1, dome & (np.abs(X - 5.6) < 0.7) & (Y > -14))
    # the stern's corners: a dark field with the emblem, and a border
    far_ = X - CORNER.x, Y - CORNER.y
    field = top_ & (u_ > 0.60) & (Y > 220) & (Y < 288)
    lay(1, field & (np.abs(far_[1]) < 27.5) & (np.abs(far_[0]) < 27))
    line(np.maximum(np.abs(far_[1]) - 27.5, np.abs(far_[0]) - 27), 0.5, 0.16, 0.5, field)
    ang, far = np.arctan2(far_[1], far_[0]), np.hypot(*far_)
    hexed = far * np.cos((ang + math.pi / 6) % (math.pi / 3) - math.pi / 6) / EMBLEM[2]
    spoke = np.abs(np.sin((ang * 3 + math.pi / 2) % math.pi - math.pi / 2)) * far / 3 / EMBLEM[2]
    sign = field * np.clip(0.5 + np.minimum(np.minimum(1 - hexed, hexed - 0.36), spoke - 0.075) * EMBLEM[2] / 0.8, 0, 1)  # its edge a soft one
    height, rim = np.where(field & (np.abs(far_[1]) < 27) & (np.abs(far_[0]) < 26.5), 0, height), np.where(field & (hexed < 1.2), 0, rim)
    tone = np.where(field & (np.abs(far_[1]) < 27) & (np.abs(far_[0]) < 26.5), 1, tone)
    lay(1, here & skin & (side != 2) & (u_ > 0.97) & (Y > 214) & (((Y - 214) / 66) % 1 < 0.10))
    # the fins: a dark tip, two bars under it
    high = here & skin & (Z > 78) & (Y > 200)
    fz = Z + 0.18 * (Y - 300)
    lay(1, high & (fz > 192))
    lay(1, high & (np.abs(fz - 182) < 3.4))
    lay(1, high & (np.abs(fz - 173) < 1.2))
    under_fin = here & skin & (Z < -60) & (Y > 230)
    lay(1, under_fin & (Z < -98))
    lay(1, under_fin & (np.abs(Z + 91) < 1.6))
    # the belly: bars either side of the hangar's mouth
    lay(1, low_ & (Y > 199) & (Y < 214) & (u_ < 0.32) & (((X + Y) / 9) % 1 < 0.5))
    lay(1, low_ & (Y > 47) & (Y < 60) & (u_ < 0.32) & (((X - Y) / 9) % 1 < 0.5))
    # the guns: a bar across each house; the droids: a dark tip on each blade
    lay(1, (stamp == 1) & (paint == TAN) & (np.abs(Y + 1.5) < 1.1))
    lay(1, (stamp == 5) & (paint == TAN) & (Y > 9.8))
    lay(4, (stamp == 5) & (paint == TAN) & (Y <= 9.8))

    # ---- the colours ------------------------------------------------------------------------------------------------------------
    cloud = noise(pos, 0.014) * 0.45 + noise(pos, 0.04) * 0.3 + noise(pos, 0.12) * 0.25
    fleck = noise(pos, 0.6) * 0.6 + noise(pos, 1.6) * 0.4
    trail = noise(pos * np.array([1.0, 0.05, 0.6]), 0.30)  # dirt is drawn aft
    BASE = np.array([[0.785, 0.749, 0.694], [0.350, 0.397, 0.462], [0.245, 0.248, 0.256], [0.150, 0.148, 0.148], [0.085, 0.085, 0.092], [0.270, 0.268, 0.268], [0.235, 0.232, 0.235], [0.03, 0.035, 0.045], [0.02, 0.02, 0.02], [0, 0, 0], [0.545, 0.523, 0.486]])
    DYES = np.array([[0, 0, 0], [0.105, 0.140, 0.275], [0.60, 0.54, 0.45], [0.90, 0.88, 0.83], [0.86, 0.80, 0.69]])
    col = BASE[np.clip(paint, 0, 10)]
    face = nrm[:, 2] * np.where(Z > -2, 1, -1) > 0.5  # a rib's outer face is painted, its flanks and back are bare
    col = np.where(((paint == RIB) & ~face)[:, None], BASE[STEEL] * 0.9, col)
    lean = noise(np.stack([np.floor(U / 13), np.floor(V / 17), shade * 40], -1) * 7.7, 1.0)  # some plates lean warm, some cold
    col = np.where(skin[:, None], col * (1 + (lean - 0.5)[:, None] * np.array([0.05, 0.015, -0.035])), col)
    # each slab its own shade, and now and then a leaf that was changed
    own = hash2(np.floor(shade * 977), shade * 0, 3)
    col = np.where((here & skin)[:, None], col * (0.995 + 0.065 * (own - 0.5))[:, None], col)
    wear = np.clip(cloud * 2.4 - 0.75, 0, 1)
    chipped = np.clip((noise(pos, 0.5) * 0.4 + fleck * 0.6) * 8 - 5.9 + wear * 0.4 + 0.5 * np.clip(rim, 0, 1) * (fleck > 0.56), 0, 1) * 0.75
    bare = col
    col = np.where((dye > 0)[:, None], DYES[dye] * (1 - chipped[:, None]) + col * chipped[:, None], col)
    col += (DYES[3] * (1 - chipped[:, None]) + bare * chipped[:, None] - col) * sign[:, None]
    patch = np.clip((noise(pos, 0.15) * 0.55 + fleck * 0.45) * 5.2 - 2.75, 0, 1) * np.clip(cloud * 2.6 - 0.7, 0.15, 1)
    stain = np.clip((noise(pos + 31, 0.06) * 0.6 + noise(pos + 5, 0.33) * 0.4) * 4.2 - 2.3, 0, 1)
    k = tone * (0.90 + 0.13 * cloud + 0.06 * patch - 0.09 * stain) * (0.92 + 0.16 * trail) * (0.94 + 0.12 * fleck)
    solid_ = np.isin(paint, (TAN, BLUE, STEEL, METAL, NOZZLE, RIB))
    bare = np.clip(ridge * 2.2 - 0.35, 0, 1) * solid_ * (0.35 + 0.65 * fleck)  # worn edges show the metal
    rimlight = 0.5 * rim * (0.12 + 0.40 * np.clip(wear * 0.8 + fleck * 0.8 - 0.2, 0, 1))
    k = k * (1 + rimlight + 0.30 * bare)
    worn = np.clip(bare * 1.5 - 0.75 + 0.5 * wear, 0, 1) * skin
    col = col * (1 - worn[:, None] * 0.6) + np.array([0.60, 0.59, 0.57]) * worn[:, None] * 0.6
    grit = np.clip((1 - tight) * 1.3, 0, 1)
    dark = np.where(here, 0.42 + 0.58 * occ, 0.6 + 0.4 * occ)
    col = col * k[:, None] * dark[:, None] * (1 - 0.38 * grit)[:, None]
    old = np.clip(noise(pos * np.array([1, 0.04, 0.5]) + 9, 0.19) * 2 - 0.95, 0, 1) * (0.4 + 0.6 * stain)
    col = col * (1 - np.array([0.13, 0.17, 0.21]) * old[:, None])
    streak = np.clip(noise(pos * np.array([1.0, 0.03, 0.5]) + 17, 0.8) * 0.6 + noise(pos * np.array([1.0, 0.045, 0.5]) + 3, 0.36) * 0.4 - 0.52, 0, 1) * 3.2
    streak = np.clip(streak, 0, 1) * (0.5 + 0.5 * np.clip(cloud * 2.2 - 0.6, 0, 1)) * (side == 2) * here
    col = col * (1 - np.array([0.27, 0.32, 0.37]) * streak[:, None])
    upright = np.clip(1.25 - 1.5 * np.abs(nrm[:, 2]), 0, 1) * solid_  # a wall can face the sun squarely where a deck only catches it aslant
    col = col * (1 - 0.20 * upright)[:, None]
    # soot: round the drives, about the guns' feet and ahead of the heavy ones
    soot = np.clip((Y - 318) / 44, 0, 1) ** 1.6 * (0.45 + 0.55 * trail) * here * (Z < 75)
    for x, y, z in HEAVY:
        soot = np.maximum(soot, here * np.exp(-(((X - x) / 7) ** 2 + ((Y - y + 27) / 17) ** 2)) * (np.abs(Z - z) < 14) * (0.35 + 0.5 * fleck))
    for x, y, z in HEAVY + FLAKS:
        soot = np.maximum(soot, here * np.clip(1.6 - np.hypot(X - x, Y - y) / 9, 0, 1) * (np.abs(Z - z) < 12) * 0.38)
    muzzle = np.isin(stamp, (2, 4)) * np.clip((-Y - np.where(stamp == 2, 20, 6)) / 6, 0, 1)
    col = col * (1 - 0.55 * np.maximum(soot, muzzle * 0.8) * solid_)[:, None]
    under = here & (nrm[:, 2] < -0.25) & solid_
    col = col * np.where(under, 1.18, 1.0)[:, None]  # little light reaches below

    # ---- light: windows, lamps in the works, the bridge, and the drives -----------------------------------------------------------
    WARM, COOL = np.array([1.0, 0.90, 0.70]), np.array([0.62, 0.82, 1.0])
    glow = (lamp * (paint == WORKS) * 0.55)[:, None] * WARM
    along = np.where(side == 0, Y, X)
    cell, run, rows_ = np.floor(along / 1.5), np.floor(along / 12), np.floor(Z / 2.1)
    fu, fv = (along / 1.5) % 1, (Z / 2.1) % 1
    pane = (fu > 0.2) & (fu < 0.8) & (fv > 0.24) & (fv < 0.76)
    seam = here & (paint == CORE) & (u_ > 0.93)  # a broken row of windows runs along the rim, in the seam between its plates
    lit = seam & (np.abs(Z + 2) < 1.0) & (fu > 0.15) & (fu < 0.75) & (hash2(run, rows_ * 0, 5) > 0.30) & (hash2(cell, rows_ * 0, 7) > 0.25)
    gallery = here & (paint == STEEL) & (nrm[:, 0] > 0.7) & (u_ > 0.4) & (u_ < 0.75) & (Y > -134) & (Y < 208)
    lit |= gallery & (fu > 0.2) & (fu < 0.8) & (np.abs(Z - np.where(Y > 0, 3.0, 2.0)) < 1.1) & (hash2(run, rows_ * 0, 9) > 0.35)
    walls = here & skin & (side != 2) & (occ > 0.3) & (dye == 0) & (Z > -30) & (Z < 74) & pane
    lit |= walls & (rows_ % 4 == 0) & (hash2(run, rows_, 15) > 0.66) & (hash2(cell, rows_, 17) > 0.35)
    # small ones on the broad plates, in short rows along a seam: how large she is
    cu, cv = np.floor(Y / 1.7), np.floor(lane / 11)
    spots = deck & (dye == 0) & (np.abs(lane - cv * 11 - 5.5) < 0.40) & (np.abs(Y / 1.7 - cu - 0.5) < 0.30) & (hash2(np.floor(Y / 17), cv + 40 * above, 21) > 0.87) & (hash2(cu, cv, 23) > 0.3)
    lit |= spots
    glow += lit[:, None] * WARM * (0.5 + 0.5 * hash2(cell, rows_, 6))[:, None]
    view = here & (paint == GLASS)
    ang_ = np.arctan2(X, -(Y + 10)) * 14
    ang_ = np.where(Y < -55, X / 3.1, ang_)  # (the gallery in the throat is all lit)
    glow += (view * ((ang_ % 1) > 0.22) * ((hash2(np.floor(ang_), ang_ * 0, 5) > 0.16) | (Y < -55)) * 0.9)[:, None] * np.array([1.0, 0.86, 0.60])
    # the hangar's works are lit from within
    bay = here & np.isin(paint, (WORKS, CORE)) & (nrm[:, 2] < -0.3) & (Y > 60) & (Y < 202) & (u_ < 0.33)
    glow += (bay * (0.10 + 0.22 * tone))[:, None] * COOL
    col = np.where(lit[:, None], col * 0.25, col)
    heat = np.zeros(len(X))
    BLUE_, WHITE = np.array([0.20, 0.46, 1.0]), np.array([0.86, 0.95, 1.0])
    halo = np.zeros(len(X))
    for x, z, a, b, y in FLAMES:
        q = np.hypot((X - x) / a, (Z - z) / b)
        heat = np.maximum(heat, np.clip(1.15 - 0.75 * q**2.4, 0, 1) * (q < 1.1))
        halo = np.where((np.abs(X - x) < a * 1.72) & (np.abs(Z - z) < b * 1.72) & (np.abs(Y - y) < 25) & (paint == FLARE), np.maximum(halo, np.clip(1 - q / 1.7, 0, 1)), halo)
    flame = (BLUE_ * (1 - heat[:, None] ** 1.6) + WHITE * heat[:, None] ** 1.6) * (0.55 + 0.45 * heat[:, None])
    glow = np.where((paint == FIRE)[:, None], flame, glow)
    inner = (paint == NOZZLE) & here & (Y > 352)
    glow += (inner * np.clip(heat * 1.3, 0, 1) * np.where(nrm[:, 1] > 0.5, 0.0, 0.26))[:, None] * np.array([0.30, 0.58, 1.0])
    glow = np.where((paint == FLARE)[:, None], (halo**1.6 * 0.62)[:, None] * np.array([0.30, 0.56, 1.0]), glow)
    SHINE = np.array([0.44, 0.50, 0.32, 0.16, 0.10, 0.60, 0.58, 0.95, 0, 0, 0.32])
    gloss = SHINE[np.clip(paint, 0, 10)] * (0.45 + 0.8 * cloud + 0.55 * patch - 0.35 * stain) * np.clip(tone, 0.5, 1.15) * (1 - 0.6 * grit) * (1 - 0.5 * old) * (1 - 0.35 * streak) * (1 - 0.45 * upright) + 0.35 * rimlight + 0.28 * bare
    gloss = np.where(np.isin(paint, (FIRE, FLARE)), 0, gloss * (1 - 0.6 * soot))
    return [v.astype(np.float32) for v in (col, glow, gloss, height + 0.014 * fleck)]


# ---- back on the sheet ----------------------------------------------------------------------------------------------------------
def sheet(v):
    v = np.asarray(v, np.float32).reshape(len(at_), -1)
    a = np.zeros((SIZE * SIZE, v.shape[1]), np.float32)
    a[at_] = v
    return a.reshape(SIZE, SIZE, -1)


def spread(a, times=6):
    """Colours run on past the edge of each piece, so nothing dark creeps in when it is seen from far off."""
    have = full.copy()
    for _ in range(times):
        for ax, s in ((0, 1), (0, -1), (1, 1), (1, -1)):
            new = np.roll(have, s, ax) & ~have
            a[new] = np.roll(a, s, ax)[new]
            have |= new
    return a


same = full & np.roll(full, 1, 0) & np.roll(full, -1, 0) & np.roll(full, 1, 1) & np.roll(full, -1, 1)
# the colours are the mean of four places within each texel, or every painted edge would be a staircase
ps = sheet(pos)
step = [np.where(same[..., None], (np.roll(ps, -1, a) - np.roll(ps, 1, a)) * 0.5, 0).reshape(-1, 3)[at_] for a in (1, 0)]
step = [np.where(np.linalg.norm(s, axis=1, keepdims=True) > 3 / PPU, 0, s) for s in step]
del ps
height = painted(pos)[3]
col, glow, gloss = 0, 0, 0
for a, b in ((-0.375, -0.125), (0.125, -0.375), (0.375, 0.125), (-0.125, 0.375)):
    more = painted(pos + step[0] * a + step[1] * b)
    col, glow, gloss = (v + m.astype(np.float32) * 0.25 for v, m in zip((col, glow, gloss), more))
    del more
hs = sheet(height)[..., 0]
dx = np.where(same, (np.roll(hs, -1, 1) - np.roll(hs, 1, 1)) * 0.5 * PPU, 0).ravel()[at_]
dy = np.where(same, (np.roll(hs, -1, 0) - np.roll(hs, 1, 0)) * 0.5 * PPU, 0).ravel()[at_]
n = np.stack([-dx * 0.9, -dy * 0.9, np.ones_like(dx)], -1)
n /= np.linalg.norm(n, axis=-1, keepdims=True)
round_ = np.where(round_[:, 2:] > 0.2, round_, np.array([0, 0, 1.0]))
n = np.stack([n[:, 0] + round_[:, 0], n[:, 1] + round_[:, 1], n[:, 2] * np.maximum(round_[:, 2], 0.2)], -1)
n = np.where(np.isin(paint, (FIRE, FLARE))[:, None], np.array([0, 0, 1.0]), n)
n /= np.linalg.norm(n, axis=-1, keepdims=True)
say('colour', [round(float(c), 3) for c in col[paint != FLARE].mean(0)], 'on sand', [round(float(c), 3) for c in col[(paint == TAN) & (nrm[:, 2] > 0.6)].mean(0)])

save_dds(NAME, spread(sheet(np.concatenate([col, np.zeros((len(col), 1))], -1))))
norm_ = sheet(np.concatenate([n * 0.5 + 0.5, gloss[:, None]], -1))
norm_[~full] = (0.5, 0.5, 1, 0)
save_dds(NAME + '_B', spread(norm_), True)
del norm_
# at half the size: each texel only from what the ship uses of it, or the light of thin pieces frays at their edges
light, use = sheet(glow), full[..., None].astype(np.float32)
half_light, use = coral.halve(light * use), coral.halve(use)
full = use[..., 0] > 0
save_png(NAME + '_L', spread(half_light / np.maximum(use, 1e-3), 3))

# ---- the model file ---------------------------------------------------------------------------------------------------------------
BONES = [(n, 0 if i else -1, Matrix.Identity(4)) for i, n in enumerate(('Root', 'Hull', 'Collision', 'Lights'))]
at_f = np.arange(len(me.polygons))
bright = light.max(-1)
t = uvs().reshape(-1, 3, 2) * (SIZE, -SIZE) + (0, SIZE)
lo_, hi_ = np.floor(t.min(1)).astype(int), np.ceil(t.max(1)).astype(int) + 1
glows = np.array([(bright[b:d, a:c] > 0.03).any() for (a, b), (c, d) in zip(np.clip(lo_, 0, SIZE - 1), hi_)]) | (pf == FLARE)


def moved(rows, m):
    """Corners as they lie after this move (which keeps shapes: a turn, a mirror, one size for all ways)."""
    a, r = np.array(m), rows.copy()
    r[:, :3] = rows[:, :3] @ a[:3, :3].T + a[:3, 3]
    k = abs(np.linalg.det(a[:3, :3])) ** (1 / 3)
    for c in (3, 8, 11):
        r[:, c:c + 3] = rows[:, c:c + 3] @ a[:3, :3].T / k
    return r


def side_of_her(faces, sign, lift=0.0, droids=False):
    """One side of the ship, with its droids."""
    rows, idx = corners(me, faces, lift)
    rows, idx = [rows], [idx]
    if droids:
        r, i = corners(me, gun_f == STAMPS['droid'][0])
        for p in DROIDS:
            idx.append(i + sum(map(len, rows)))
            rows.append(moved(r, p @ Matrix.Translation((-STAMPS['droid'][1], 0, -AWAY))))
    rows, idx = np.concatenate(rows), np.concatenate(idx)
    return geometry(rows if sign > 0 else moved(rows, FLIP), idx if sign > 0 else idx[:, [0, 2, 1]], [Matrix.Identity(4)])


place = lambda name, at, up=1: BONES.append((name, 0, standing(at, up)))
AIM = Matrix.Rotation(-math.pi / 2, 4, 'Z')  # the game reads where a gun points from its hard point's X; ours are built looking along -Y
shapes = {}
for kind in ('heavy', 'flak'):
    k, x0 = STAMPS[kind]
    o = Vector((x0, 0, AWAY))
    shapes[kind] = [(lambda r, i: geometry(moved(r, Matrix.Translation(-q)), i, [Matrix.Identity(4)]))(*corners(me, gun_f == g)) for g, q in ((k, o), (k + 1, o + Vector(BREECH[kind])))]
armed = []
for name, kind, (x, y, z), up, astern in GUNS:
    for s, sx in (('_R', 1), ('_L', -1)):
        at = standing((sx * x, y, z), up, 1, astern)
        BONES.append((name + s, 0, at @ Matrix.Translation((0, BREECH[kind][1] - LONG[kind], BREECH[kind][2])) @ AIM))
        BONES.append((name + s + '@0', 0, at))
        BONES.append((name + s + '@0B', len(BONES) - 1, Matrix.Translation(BREECH[kind])))
        armed += [(len(BONES) - 2, 'Turret', shapes[kind][0]), (len(BONES) - 1, 'Barrels', shapes[kind][1])]
for s, sx in (('_R', 1), ('_L', -1)):
    BONES.append(('HP_LANCE' + s, 0, Matrix.Translation((sx * float(H.top.f(-374, 0.5).x), -402, -2)) @ AIM))
    for i, y in enumerate((-72, 117)):
        place(f'HP_BAY_{i + 1}{s}', (sx * H.X(y, (brim(y) + rim_in(y)) / 2), y, -2))
    place('HP_ENGINE_2' + s, (sx * 66, 378, 1.5))
    place('HP_ENGINE_3' + s, (sx * 116, 374, 0.5))
place('HP_ENGINE_1', (0, 382, 3))
place('HP_HANGAR', (0, 131, H.Zl(131, 0) - 2), -1)
place('HP_SHIELD', (0, 200, H.Zt(200, 0)))
place('HP_BRIDGE', (0, 0, H.Zt(0, 0) + 24))


def hull_shape(bm):
    """What shots and ships run into: the prongs, the shell, the rim and the fins, without their fittings."""
    def lump(rings):
        vs = [[bm.verts.new(p) for p in r] for r in rings]
        m = len(rings[0])
        for a, b in zip(vs, vs[1:]):
            for i in range(m):
                bm.faces.new((a[i], a[(i + 1) % m], b[(i + 1) % m], b[i]))
        bm.faces.new(vs[0])
        bm.faces.new(list(reversed(vs[-1])))

    for sx in (1, -1):
        rows = []
        for y in (-380, -330, -200, -90, ARCH[0], -52, 0, 100, 210, 280, 352):
            q = [(H.X(y, u), y, H.Zt(y, u) + 3) for u in (0, 0.3, 0.6, 0.85, 1)] + [(H.X(y, u), y, H.Zl(y, u) - 3) for u in (1, 0.85, 0.6, 0.3, 0)]
            rows.append([(sx * x, y_, z) for x, y_, z in q])
        lump(rows)
        lump([[(sx * (x - w), a, z), (sx * (x - w), b, z), (sx * (x + w), b, z), (sx * (x + w), a, z)] for x, a, b, z, w in ((98, 210, 344, 40, 8), (130, 270, 354, 104, 6), (152, 366, 404, 228, 4))])
        lump([[(sx * (x - w), a, z), (sx * (x - w), b, z), (sx * (x + w), b, z), (sx * (x + w), a, z)] for x, a, b, z, w in ((97, 238, 330, -26, 6), (122, 310, 358, -112, 4))])
    wide = float(H.xi(ARCH[0]))  # the keystone in the throat of the cleft
    face = [(wide * k, arch(wide * k) - 6 + 3.4 * k * k) for k in (-1, -0.75, -0.4, 0, 0.4, 0.75, 1)]
    lump([[(x, y, z) for x, y in face + [(wide, -50), (-wide, -50)]] for z in (H.Zl(-52, 0) - 1, H.Zt(-50, 0) + 1.6)])
    lump([[(x * k, 3 + (y - 3) * k, z) for x, y in tear(25, -48, 54, n=10)] for k, z in ((1, H.Zt(0, 0) - 2), (0.95, H.Zt(0, 0) + 15), (0.5, H.Zt(0, 0) + 24))])
    lump([[(-150, y, -20), (-150, y, 20), (-40, y, 34), (40, y, 34), (150, y, 20), (150, y, -20), (40, y, -28), (-40, y, -28)] for y in (350, 376)])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)


bm = bmesh.new()
hull_shape(bm)
bmesh.ops.triangulate(bm, faces=bm.faces)
cm = bpy.data.meshes.new('c')
bm.to_mesh(cm)
bm.free()
cm.uv_layers.new(name='uv')
shape = geometry(*corners(cm, np.ones(len(cm.polygons), bool)), [Matrix.Identity(4)])
skin = material('MeshBumpColorize.fx', [
    ('Emissive', (0.0, 0.0, 0.0, 0.0)), ('Diffuse', (1.0, 1.0, 1.0, 0.0)), ('Specular', (1.0, 1.0, 1.0, 0.0)), ('Shininess', 32.0),
    ('Colorization', (1.0, 1.0, 1.0, 1.0)), ('UVOffset', (0.0, 0.0, 0.0, 0.0)), ('BaseTexture', NAME + '.DDS'), ('NormalTexture', NAME + '_B.DDS')])
lamps = material('MeshAdditive.fx', [('BaseTexture', NAME + '_L.PNG'), ('UVScrollRate', (0.0, 0.0, 0.0, 0.0)), ('Color', (1.0, 1.0, 1.0, 0.0))])
hull_f = (gun_f == 0) & (pf != FLARE)
meshes = [(1, mesh('Hull', side_of_her(hull_f, 1, 0, True), skin)), (1, mesh('Hull_2', side_of_her(hull_f, -1, 0, True), skin))]
meshes += [(3, mesh('Lights', side_of_her(glows & (gun_f == 0), 1, 0.25), lamps)), (3, mesh('Lights_2', side_of_her(glows & (gun_f == 0), -1, 0.25), lamps))]
meshes += [(2, mesh('Collision', shape, material('MeshCollision.fx', [('Color', (0.0, 0.0, 1.0, 0.5))]), True, True)),
           # never drawn: that there is one tells the game the hull may shade itself (model.js), as the mod's ships do
           (1, mesh('Shadow', shape, material('MeshShadowVolume.fx', [('DebugColor', (0.0, 1.0, 1.0, 1.0))])))]
meshes += [(b, mesh(n, g, skin)) for b, n, g in armed]
joins = chunk(0x601, mini(1, struct.pack('<I', len(meshes))) + mini(4, struct.pack('<I', 0)))
for i, (b, _) in enumerate(meshes):
    joins += chunk(0x602, mini(2, struct.pack('<I', i)) + mini(3, struct.pack('<I', b)))
data = chunk(0x200, chunk(0x201, struct.pack('<I', len(BONES)) + b'\0' * 124) + b''.join(bone_chunk(n, p, [list(r) for r in m[:3]]) for n, p, m in BONES), True)
data += b''.join(m for _, m in meshes) + chunk(0x600, joins, True)
with open(os.path.join(OUT, NAME + '.ALO'), 'wb') as f:
    f.write(data)
say(NAME + '.ALO', len(data) // 1024, 'KB; bones', ' '.join(b[0] for b in BONES[4:]))
