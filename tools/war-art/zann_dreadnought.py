# Galactic War fork (GPL-3.0-or-later): a star dreadnought for the Underworld, modelled and painted from nothing.
#
#   blender -b --factory-startup -t 4 --python tools/war-art/zann_dreadnought.py
#
# Writes public/war-art/WAR_ZANN_DREADNOUGHT.ALO (the game's model format, which public/js/alo.js reads) and its textures. No game
# or mod data goes in: the shapes are the numbers below. The bow is at -Y, up is +Z. It is drawn at a tenth of its size (one unit
# here is ten of the game's, UP), so that seams, guns and windows have sizes one can think in.
#
# A long hull of two armour halves with a trench between them; in the trench two cannons as long as the bow, one above the other,
# gripped by three bands; wings that hook forward, a forked tail, engines round an open reactor. Half the ship (x >= 0) is built and
# stands there twice. Its armour is laid plate by plate (clad): every plate is a solid of its own height with a real gap round it, so
# it stays sharp however near one comes, and the sheet only has to hold what is on a plate. What is there many times (KITS: guns,
# clamps, the works in the edges and the trench, engines) is made once, has one place on the sheet, and is set out by `place`.
#
# Her guns turn (public/js/game/war/gunturrets.js): bones of their own, with one shape that all of a kind share. Whenever the model was
# built again, run node tools/war-art/turret_clearance.mjs, which works out how far each may turn, and node tools/test-war-turrets.mjs.
#
# SHAPE_ONLY=<folder> renders the bare shape there and stops (SHAPE_VIEWS=<names> only some views); SHIP_OUT=<folder> writes the
# files there; SHEET=<n> a smaller sheet.
import ast, math, os, random, struct, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.dont_write_bytecode = True  # Blender's Python would leave a __pycache__ here
import bpy, bmesh
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree
from mathutils.geometry import tessellate_polygon
import coral
import hitshape  # noqa: E402
from coral import bone_chunk, chunk, material, mini, save_dds, save_png, text

NAME = 'WAR_ZANN_DREADNOUGHT'
SIZE = int(os.environ.get('SHEET', 4096))
OUT = coral.OUT
UP = 10.0  # the game's units to one of these
D = math.radians
T0 = time.time()
say = lambda *a: print('SHIP', f'{time.time() - T0:6.1f}s', *a, flush=True)
rnd = random.Random(1997)


def borrow(file, *names):
    """Functions of another ship's script by name, without running the script (it would build that ship)."""
    tree = ast.parse(open(os.path.join(HERE, file), encoding='utf-8').read())
    want = [n for n in tree.body if getattr(n, 'name', None) in names]
    assert len(want) == len(names), (file, names)
    exec(compile(ast.Module(want, []), file, 'exec'), globals())


borrow('dark_reaper.py', 'Sheet', 'plating', 'machinery', 'hash2', 'noise', 'corners')

# what a face is painted as: armour, the pale edge armour, dark fittings, the works, bare metal, engine metal, a wall of windows, an
# opening full of amber light, engine fire, and the light behind an engine (which only shines)
HULL, PALE, DARK, DEEP, METAL, NOZZLE, BAND, GOLD, FIRE, FLARE = range(10)
# a face that has no place of its own on the sheet: the sides of plates share one strip of worn metal, what is under them one dark spot
OWN, STRIP, VOID = range(3)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


# ---- making parts: triangles with what they are, gathered for the ship itself or for one of the kits ------------------------------------
class Heap:
    def __init__(self):
        self.p, self.paint, self.shade, self.fine, self.kind, self.at, self.piece, self.n = [], [], [], [], [], [], [], 0


SHIP = Heap()
KITS, PLACES = {}, {}
heap = SHIP
FINE = 1.0  # how much of the sheet a part gets for its size


class kit:
    """Within `with kit(name):` parts go into that kit, drawn round the origin."""

    def __init__(self, name):
        self.name = name

    def __enter__(self):
        global heap
        KITS[self.name], PLACES[self.name] = Heap(), []
        heap = KITS[self.name]

    def __exit__(self, *_):
        global heap
        heap = SHIP


def place(name, at, x=(1, 0, 0), up=(0, 0, 1), scale=1.0):
    """Sets a kit down: `x` where its own x goes, `up` where its z goes."""
    z = Vector(up).normalized()
    y = z.cross(Vector(x)).normalized()
    m = Matrix((y.cross(z), y, z)).transposed().to_4x4()
    s = scale if isinstance(scale, tuple) else (scale,) * 3
    PLACES[name].append(Matrix.Translation(at) @ m @ Matrix.Diagonal((*s, 1)))


def piece(faces, paint, shade=None, kind=OWN, more=False):
    """Faces (lists of points, outward by the right hand) as one part, within which edges can be soft; `more` goes on with the last."""
    h = heap
    if not more:
        h.n += 1
    shade = rnd.random() if shade is None else shade
    for i, f in enumerate(faces):
        pts = [Vector(q) for q in f]
        k = kind[i] if isinstance(kind, list) else kind
        c = paint[i] if isinstance(paint, list) else paint
        if len(pts) == 3:
            tris = [(0, 1, 2)]
        elif len(pts) == 4 and k != VOID:
            tris = [(0, 1, 2), (0, 2, 3)]
        else:
            n = Vector((0, 0, 0))
            for a, b in zip(pts, pts[1:] + pts[:1]):
                n += a.cross(b)
            tris = []
            for t in tessellate_polygon([pts]):
                a, b, c_ = (pts[j] for j in t)
                tris.append(t if (b - a).cross(c_ - a).dot(n) > 0 else t[::-1])
        long_ = (pts[1] - pts[0]).length
        u0 = h.n * 0.618 % 1 * max(0, 30 - long_)
        for t in tris:
            a, b, c_ = (pts[j] for j in t)
            if (b - a).cross(c_ - a).length < 1e-7:
                continue
            h.p.append((tuple(a), tuple(b), tuple(c_)))
            h.paint.append(c), h.shade.append(shade), h.fine.append(FINE), h.kind.append(k), h.piece.append(h.n)
            # on the strip: along it by the length of the edge, across it from the foot (0) to the lip (1)
            h.at.append(tuple(((u0 + (min(long_, 30) if j in (1, 2) else 0)) / 30, float(j > 1)) for j in t) if k == STRIP else ((0, 0),) * 3)


FLAT = lambda u, v, h: (u, v, h)


def on(f):
    """The frame of a deck whose height is f(x, y); `under` looks down."""
    return lambda u, v, h: (u, v, f(u, v) + h)


def under(f):
    return lambda u, v, h: (u, v, f(u, v) - h)


def hand(P, o):
    """Whether a frame is right-handed there."""
    u, v = o[0]
    a = Vector(P(u, v, 0))
    return (Vector(P(u + 0.1, v, 0)) - a).cross(Vector(P(u, v + 0.1, 0)) - a).dot(Vector(P(u, v, 0.1)) - a) > 0


def ring_way(o):
    return sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(o, o[1:] + o[:1]))


def ccw(o):
    o = [tuple(map(float, p[:2])) for p in o]
    return o if ring_way(o) > 0 else o[::-1]


def inset(o, d):
    """An outline (counter-clockwise) drawn in; at a sharp tip less than elsewhere, so edges run out to a point there."""
    out, n = [], len(o)
    for i in range(n):
        p, q, r = (np.array(o[j % n], float) for j in (i - 1, i, i + 1))
        a, b = (q - p) / max(np.linalg.norm(q - p), 1e-6), (r - q) / max(np.linalg.norm(r - q), 1e-6)
        na, nb = np.array((-a[1], a[0])), np.array((-b[1], b[0]))
        m = na + nb
        out.append(tuple(q + m * (d / max(0.5, m @ na))))
    return out


def prism(P, o, h0, h1, paint, ch=0.0, side=None, sides=OWN, foot=False, shade=None, slope=0.0):
    """A solid on an outline from h0 to h1 (heights, or functions of the place), its upper edge cut off by `ch`; `slope` draws its walls in."""
    o = ccw(o)
    f0, f1 = ((h if callable(h) else (lambda u, v, h=h: h)) for h in (h0, h1))
    rows = [[P(u, v, f0(u, v)) for u, v in o]]
    top = inset(o, slope) if slope else o
    if ch:
        rows.append([P(u, v, f1(u, v) - ch) for u, v in top])
        top = inset(top, ch)
    rows.append([P(u, v, f1(u, v)) for u, v in top])
    n, side = len(o), paint if side is None else side
    fs, c, k = [], [], []
    for j, (a, b) in enumerate(zip(rows, rows[1:])):
        for i in range(n):
            fs.append([a[i], a[(i + 1) % n], b[(i + 1) % n], b[i]])
            c.append(side if j == 0 else paint), k.append(sides if j == 0 else OWN)
    fs.append(rows[-1]), c.append(paint), k.append(OWN)
    if foot:
        fs.append(rows[0][::-1]), c.append(side), k.append(OWN)
    if not hand(P, o):
        fs = [([f[1], f[0], f[3], f[2]] if q == STRIP else f[::-1]) for f, q in zip(fs, k)]
    piece(fs, c, shade, k)


def rect(x0, y0, x1, y1, cut=0.0):
    if not cut:
        return [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]
    c = cut
    return [(x0 + c, y0), (x1 - c, y0), (x1, y0 + c), (x1, y1 - c), (x1 - c, y1), (x0 + c, y1), (x0, y1 - c), (x0, y0 + c)]


def box(x0, y0, z0, x1, y1, z1, paint, ch=0.0, **k):
    prism(FLAT, rect(x0, y0, x1, y1), z0, z1, paint, ch, **k)


def turn(profile, centre, axis, paint, seg=24, paints=None, start=0.5):
    """Turned about `axis` through `centre`: profile is (radius, along) points, outward on the right going along; 0 is a pole."""
    q = Vector((0, 0, 1)).rotation_difference(Vector(axis)).to_matrix()
    c = Vector(centre)
    rows = []
    for r, h in profile:
        rows.append([c + q @ Vector((r * math.cos(a), r * math.sin(a), h)) for a in (2 * math.pi * (i + start) / seg for i in range(seg))] if r else [c + q @ Vector((0, 0, h))] * seg)
    fs, cs = [], []
    for j, (a, b) in enumerate(zip(rows, rows[1:])):
        for i in range(seg):
            k = (i + 1) % seg
            f = [a[i], a[k], b[k], b[i]]
            if not profile[j][0]:
                f = [a[i], b[k], b[i]]
            elif not profile[j + 1][0]:
                f = [a[i], a[k], b[i]]
            fs.append(f), cs.append(paints[j] if paints else paint)
    piece(fs, cs)


def tube(a, b, r, paint, seg=6, r2=None):
    a, b = Vector(a), Vector(b)
    turn([(r, 0), (r if r2 is None else r2, (b - a).length), (0, (b - a).length)], a, b - a, paint, seg)


def sweep(path, wide, thick, paint, ch, y, up=1, shade=None):
    """A strap across the ship at `y`: along a path of (x, z) points, `thick` deep, both its edges cut off."""
    n = []
    pts = [Vector((x, z)) for x, z in path]
    for i in range(len(pts)):
        d = [(pts[j + 1] - pts[j]).normalized() for j in (i - 1, i) if 0 <= j < len(pts) - 1]
        ns = [Vector((-q.y, q.x)) * up for q in d]
        m = sum(ns, Vector((0, 0)))
        n.append(m / max(m.dot(ns[0]), 0.4))
    prof = [(-wide / 2, -thick), (-wide / 2, -ch), (-wide / 2 + ch, 0), (wide / 2 - ch, 0), (wide / 2, -ch), (wide / 2, -thick)]
    rows = [[(p.x + m.x * h, y + v, p.y + m.y * h) for v, h in prof] for p, m in zip(pts, n)]
    fs = [[a[i], b[i], b[i + 1], a[i + 1]] for a, b in zip(rows, rows[1:]) for i in range(5)]
    fs += [rows[0], rows[-1][::-1]]
    if up < 0:
        fs = [f[::-1] for f in fs]
    piece(fs, paint, shade)


# ---- armour, plate by plate -------------------------------------------------------------------------------------------------------
GAP = 0.34


def cells(o, long_, wide, cuts=(), holes=(), seed=1, kink=0.10, bays=False):
    """An outline cut and cut again, never into a regular grid; first along `cuts` (point, normal). `long_` goes with v."""
    r = random.Random(seed)
    bm = bmesh.new()
    first = bm.faces.new([bm.verts.new((*p, 0)) for p in ccw(o)])

    def cut(f, co, no):
        got = bmesh.ops.bisect_plane(bm, geom=[f] + f.edges[:] + f.verts[:], dist=1e-5, plane_co=(*co, 0), plane_no=(*no, 0))
        fs = {g for g in got['geom'] if isinstance(g, bmesh.types.BMFace)}
        return sorted(fs | ({f} if f.is_valid else set()), key=lambda g: tuple(round(c, 4) for c in g.calc_center_median()))  # in a fixed order, or no two builds are alike

    fs = [first]
    for co, no in cuts:
        fs = [g for f in fs for g in cut(f, co, no)]
    if bays:  # first between the holes, so that the lines round one don't run through the next
        q = sorted(holes, key=lambda h: h[1])
        for a, b in zip(q, q[1:]):
            fs = [g for f in fs for g in cut(f, (0, (a[3] + b[1]) / 2), (0, 1))]
    for x0, y0, x1, y1 in holes:
        for co, no in (((x0, 0), (1, 0)), ((x1, 0), (1, 0)), ((0, y0), (0, 1)), ((0, y1), (0, 1))):
            near = lambda f: min(v.co.x for v in f.verts) < x1 and max(v.co.x for v in f.verts) > x0 and min(v.co.y for v in f.verts) < y1 and max(v.co.y for v in f.verts) > y0
            fs = [g for f in fs for g in (cut(f, co, no) if near(f) else [f])]
    done = []
    while fs:
        f = fs.pop()
        if not f.is_valid or f.calc_area() < 0.05:
            continue
        c = f.calc_center_median()
        if any(x0 < c.x < x1 and y0 < c.y < y1 for x0, y0, x1, y1 in holes):
            continue
        us, vs = [v.co.x for v in f.verts], [v.co.y for v in f.verts]
        du, dv = max(us) - min(us), max(vs) - min(vs)
        k = r.uniform(0.62, 1.5)
        if du > wide * k or dv > long_ * k:
            t = r.uniform(0.34, 0.66)
            got = cut(f, (min(us) + du * t, 0), (1, 0)) if du / wide > dv / long_ else cut(f, (0, min(vs) + dv * t), (0, 1))
            if len(got) > 1:
                fs += got
                continue
        if r.random() < kink and len(f.verts) == 4 and du > 3 and dv > 3:  # a corner cut off aslant
            s = r.uniform(0.3, 0.5) * min(du, dv)
            sx, sy = r.choice((-1, 1)), r.choice((-1, 1))
            done += cut(f, ((max(us) if sx > 0 else min(us)) - sx * s, max(vs) if sy > 0 else min(vs)), (sx, sy))
            continue
        done.append(f)
    out = [[(v.co.x, v.co.y) for v in f.verts] for f in done if f.is_valid]
    bm.free()
    return [ccw(q) for q in out]


PLATES = []  # every plate that lies flat: its outline from above, and whether it looks up


def clad(P, o, long_, wide, cuts=(), holes=(), level=None, rough=0.55, seed=1, paint=HULL, floor=-0.9, deep=4.0, fill='WELL', gap=GAP, kink=0.10, bays=False):
    """Armour on a surface: plates of differing heights with gaps between, over a dark floor. `holes` are left open, with the works in them."""
    global FINE
    r = random.Random(seed * 7 + 3)
    right = hand(P, ccw(o))
    long_, wide, rough = long_ * 1.5, wide * 1.4, rough * 0.55  # large flat plates, so the hull is one crisp shape; the finer joints are drawn on them
    for c in cells(o, long_, wide, cuts, holes, seed, kink, bays):
        m = np.mean(c, 0)
        piece([[P(u, v, floor) for u, v in (c if right else c[::-1])]], DEEP, 0.5, VOID)
        q = inset(c, gap / 2)
        if ring_way(q) < 0.25 or ring_way(q) > ring_way(c):
            continue
        h = (level(*m) if level else 0) + r.choice((0, 0, 0, 0.5, 1)) * rough * r.uniform(0.5, 1)
        prism(P, q, floor, h, paint(*m) if callable(paint) else paint, 0, HULL, STRIP)
        top = [P(u, v, h)[:2] for u, v in q]
        if abs(ring_way(top)) > 0.5:
            PLATES.append((np.array(top), P(0, 0, 1)[2] > P(0, 0, 0)[2]))
    for i, (x0, y0, x1, y1) in enumerate(holes):
        lv = level((x0 + x1) / 2, (y0 + y1) / 2) if level else 0
        c = min(1.6, (x1 - x0) * 0.3, (y1 - y0) * 0.3)
        w = rect(x0, y0, x1, y1)
        walls = [[P(*a, -deep), P(*b, -deep), P(*b, lv), P(*a, lv)] for a, b in zip(w[1:] + w[:1], w)]
        piece(walls if right else [[f[1], f[0], f[3], f[2]] for f in walls], DARK, None, STRIP)
        piece([[P(*a, -deep) for a in (w if right else w[::-1])]], DEEP, 0.5, VOID)
        for a, (sx, sy) in zip(w, ((1, 1), (-1, 1), (-1, -1), (1, -1))):  # its corners are cut off
            prism(P, [a, (a[0] + sx * c, a[1]), (a[0], a[1] + sy * c)], -0.9, lv, paint(*a) if callable(paint) else paint, 0, HULL, STRIP)
        a, b, d_ = Vector(P((x0 + x1) / 2, (y0 + y1) / 2, -deep)), Vector(P((x0 + x1) / 2, y1, -deep)), Vector(P((x0 + x1) / 2, (y0 + y1) / 2, 0))
        n = max(1, round((y1 - y0) / (x1 - x0) / 1.6))
        for j in range(n):  # the works, lying along the hole
            v = y0 + (y1 - y0) * (j + 0.5) / n
            place(fill + 'ABC'[(i + j) % 3], P((x0 + x1) / 2, v, -deep), b - a, d_ - a, ((y1 - y0) / n / 16, (x1 - x0) / 10, deep / 4))


class Edge:
    """Along part of an outline: places by length on it, drawn in by some distance."""

    def __init__(self, o, first, last, closed=False):
        n = len(o)
        self.o, self.i = o, [k % n for k in range(first, (last if last > first else last + n) + 1)]

    def line(self, d):
        q = inset(self.o, d)
        return np.array([q[i] for i in self.i])


def rails(o, spans, f, sign, step=17.0, paint=PALE, seed=1, rail=2.7, high=2.7):
    """The slab's armoured rim: one strip from end to end, its outer edge cut off."""
    r = random.Random(seed)
    prof = ((rail, 0.5), (1.1, 0.5), (0.0, -0.7), (0.0, -high), (rail + 0.3, -high))
    for first, last in spans:
        e = Edge(o, first, last)
        ls = [e.line(d) if d else np.array([o[i] for i in e.i]) for d, _ in prof]
        seg = np.linalg.norm(np.diff(ls[2], axis=0), axis=1)
        s = np.append(0, np.cumsum(seg))
        n = max(1, round(s[-1] / step))
        marks = [0] + [s[-1] * (i + r.uniform(-0.22, 0.22)) / n for i in range(1, n)] + [s[-1]]
        for a, b in zip(marks, marks[1:]):
            at = [a] + [q for q in s if a + 1e-4 < q < b - 1e-4] + [b]
            rows = [[(np.interp(t, s, l[:, 0]), np.interp(t, s, l[:, 1])) for l in ls] for t in at]
            rows = [[(x, y, f(x, y) + sign * h) for (x, y), (_, h) in zip(row, prof)] for row in rows]
            fs, cs = [], []
            for p, q in zip(rows, rows[1:]):
                for i in range(4):
                    fs.append([p[i], p[i + 1], q[i + 1], q[i]])
                    cs.append(paint if i < 2 else HULL if i == 2 else DARK)
            piece(fs if sign > 0 else [g[::-1] for g in fs], cs)


LIT = []  # the great openings: no works in front of them


def on_edge(o, first, last, share, top, bot, name, long_, high, back=2.2):
    """One kit set in a slab's rim, some way along part of it."""
    l = Edge(o, first, last).line(back)
    s = np.append(0, np.cumsum(np.linalg.norm(np.diff(l, axis=0), axis=1)))
    at = lambda t: np.array([np.interp(t, s, l[:, j]) for j in (0, 1)])
    a, b = at(s[-1] * share - long_ / 2), at(s[-1] * share + long_ / 2)
    m, d = (a + b) / 2, b - a
    place(name, (*m, (top(*m) + bot(*m)) / 2), (-d[0], -d[1], 0), (0, 0, 1), (long_ / 16, 1, (top(*m) - bot(*m) - high) / 9))
    LIT.append((*m, long_ / 2 + 0.5))


def works(o, spans, top, bot, long_=16.0, seed=1, back=3.0, lift=2.3, names='ABCD', rows=1):
    """The machinery that shows between the rims, all along an edge: lengths of it set in the recess, and a dark wall behind."""
    r = random.Random(seed)
    for first, last in spans:
        e = Edge(o, first, last)
        l = e.line(back)
        for a, b in zip(l, l[1:]):
            piece([[(*a, bot(*a)), (*b, bot(*b)), (*b, top(*b)), (*a, top(*a))]], DEEP, 0.5, VOID)
        s = np.append(0, np.cumsum(np.linalg.norm(np.diff(l, axis=0), axis=1)))
        n = max(1, round(s[-1] / long_))
        at = lambda t: np.array([np.interp(t, s, l[:, j]) for j in (0, 1)])
        was = None
        for i in range(n):
            a, b = at(s[-1] * i / n), at(s[-1] * (i + 1) / n)
            m, d = (a + b) / 2, b - a
            z1, z0 = top(*m) - lift, bot(*m) + lift
            if z1 - z0 < 0.8 or any(math.hypot(m[0] - x, m[1] - y) < w for x, y, w in LIT):
                continue
            for j in range(rows):
                k = r.choice([q for q in names if q != was])
                was = k
                h = (z1 - z0) / rows
                slope = (top(*b) + bot(*b) - top(*a) - bot(*a)) / 2
                place('EDGE' + k, (*m, z0 + h * (j + 0.5)), (-d[0], -d[1], -slope), (0, 0, 1), (np.linalg.norm(d) / 16 * 1.01, 1, h / 9))


# ---- what is there many times ---------------------------------------------------------------------------------------------------------
def apart(h, i):
    """A height near `h` that no other of nine in a row has: tops at one height flicker where they cross."""
    return max(1, round(h / 0.63)) * 0.63 + (i % 9) * 0.07


def litter(r, x0, y0, x1, y1, count, low, high, big=(1.2, 4.5), small=(0.8, 2.2), paints=(METAL, DARK, DARK, METAL), z=0.0):
    """Housings and boxes strewn over a floor, the longer ones lying along x."""
    for i in range(count):
        a, b = r.uniform(*big), r.uniform(*small)
        x, y = r.uniform(x0, x1 - a), r.uniform(y0, y1 - b)
        h = apart(r.uniform(low, high), i)
        box(x, y, z, x + a, y + b, z + h, r.choice(paints), min(0.22, h * 0.3) if r.random() < 0.25 else 0)


WALL = lambda u, v, h: (u, h, v)  # a wall's frame: along, up, out


SLATS = 0


def slat(x0, z0, x1, z1, out, paint, ch=0.18, **k):
    """A bar on a wall, standing out by `out`."""
    global SLATS
    SLATS += 1
    prism(WALL, rect(x0, z0, x1, z1), 0.0, apart(out, SLATS) if out >= 0.6 else out, paint, ch, **k)


# the works in the rims: 16 long, 9 high, standing out up to 3. Long bars, posts, strips of windows, housings
FINE = 1.0
for name_, seed in (('EDGEA', 1), ('EDGEB', 2), ('EDGEC', 3), ('EDGED', 4)):
    with kit(name_):
        r = random.Random(seed)
        FINE = 0.8
        piece([[WALL(u, v, 0.12) for u, v in rect(-8, -4.5, 8, 4.5)][::-1]], DEEP)
        FINE = 1.0
        zs = [-3.6, -1.7, 0.6, 2.6]
        r.shuffle(zs)
        for z, d in zip(zs[:3], (1.0, 0.7, 1.3)):  # rows of windows, each its own depth
            x = r.uniform(-7.8, -5)
            slat(x, z, min(7.9, x + r.uniform(7, 13)), z + r.uniform(1.0, 1.5), d, BAND, 0)
        x = r.uniform(-7.4, -3)
        slat(x, zs[3], x + r.uniform(7, 10), zs[3] + 1.2, r.uniform(1.7, 2.3), DARK, 0)
        if seed % 2:
            x = r.uniform(-6, 5)
            slat(x, -4.5, x + 0.8, 4.5, 2.0, DARK, 0)
        for _ in range(3):
            a, b = r.uniform(1.4, 3.0), r.uniform(0.6, 1.3)
            x, z = r.uniform(-7.8, 7.8 - a), r.uniform(-4.3, 4.3 - b)
            slat(x, z, x + a, z + b, r.uniform(0.8, 1.9), r.choice((METAL, DARK, DARK)), 0)

with kit('GOLDBAY'):  # a great lit opening in a rim, posts across it
    FINE = 1.3
    prism(WALL, rect(-8, -4.5, 8, 4.5), -0.2, 0.05, GOLD)
    FINE = 1.0
    for z0, z1 in ((-4.5, -3.3), (3.3, 4.5)):
        slat(-8, z0, 8, z1, 2.4, DARK, 0.3)
    for x in (-8, 7.1):
        slat(x, -4.5, x + 0.9, 4.5, 2.6, DARK, 0.25)
    for x in (-4.6, -1.3, 2.4, 5.0):
        slat(x, -3.3, x + 0.42, 3.3, 1.5, METAL, 0)
    slat(-7.2, -0.5, 7.2, 0.1, 1.0, METAL, 0)
    litter_ = random.Random(3)
    for _ in range(8):
        x, z = litter_.uniform(-7, 5.5), litter_.uniform(-3, 1.8)
        slat(x, z, x + litter_.uniform(0.6, 1.6), z + litter_.uniform(0.5, 1.2), litter_.uniform(0.3, 0.9), DARK, 0)

for name_, seed in (('WELLA', 11), ('WELLB', 12), ('WELLC', 13)):  # what shows in an opening of the armour: 16 by 10, 4 deep
    with kit(name_):
        r = random.Random(seed)
        FINE = 0.9
        box(-8, -5, -0.2, 8, 5, 0.12, DEEP)
        FINE = 1.0
        y = r.uniform(-3.6, 1.2)
        box(-7.8, y, 0, 7.8 if seed % 2 else 3.5, y + 2.0, 2.4, BAND)
        litter(r, -8, -5, 8, 5, 5, 0.7, 2.4)
        for x in ((-3.4, 2.4), (-5.6, 4.8), (0.4,))[seed - 11]:
            box(x, -5, 0, x + 1.3, 5, 3.3, DARK)
        y = 3.4 if y < -1 else -3.8  # a pipe, with a bend in it
        tube((-8, y, 2.1), (1.5, y, 2.1), 0.55, METAL, 5)
        tube((1.1, y, 2.1), (3.6, y - math.copysign(2.4, y), 1.7), 0.55, METAL, 5)

for name_, seed in (('MACHA', 21), ('MACHB', 22), ('MACHC', 23), ('MACHD', 24)):  # the trench's floor: 16 by 14, up to 6 high
    with kit(name_):
        r = random.Random(seed)
        FINE = 0.9
        box(-8, -7, -0.3, 8, 7, 0.0, DEEP)
        FINE = 1.0
        litter(r, -8, -7, 8, 7, 9, 1.4, 4.0, (2.4, 5.6), (1.1, 2.4))
        litter(r, -8, -7, 8, 7, 13, 0.8, 4.8, (0.8, 2.6), (0.5, 1.3))
        x, y = r.uniform(-7, 0), r.uniform(-6, 3)
        box(x, y, 0, x + 6.4, y + 1.7, 5.9, BAND, 0.2)
        x, y = r.uniform(-6, 3), r.uniform(-6, 3)
        prism(FLAT, rect(x - 1.7, y - 1.7, x + 1.7, y + 1.7, 0.6), 0, 4.0, METAL, 0.4, slope=0.4)
        for y in (-5.5, 4.6):
            tube((-8, y, 3.0), (8, y, 3.0), 0.6, METAL, 6)
        if seed % 2:
            tube((3.4, -7, 3.9), (3.4, 7, 3.9), 0.5, METAL, 6)

with kit('CLIP'):  # a wedge hung over a plate's edge: out along y
    prof = [(-0.8, 2.6), (1.0, 2.6), (2.0, 1.4), (2.0, -0.6), (0.4, -2.6), (-0.8, -2.6)]
    a, b = [(-2.6, y, z) for y, z in prof], [(2.6, y, z) for y, z in prof]
    b2, a2 = [(x - (1.0 if z < 0 else 0), y, z) for x, y, z in b], [(x + (1.0 if z < 0 else 0), y, z) for x, y, z in a]
    piece([[a2[i + 1], a2[i], b2[i], b2[i + 1]] for i in range(5)] + [a2, b2[::-1]], DARK)

with kit('GUN'):  # the small guns that are everywhere: a slanted housing flat on the deck, the barrels along -y
    FINE = 1.3
    prism(FLAT, [(-0.8, -0.9), (0.8, -0.9), (0.95, 1.1), (-0.95, 1.1)], -0.6, 0.85, METAL, slope=0.25)
    for x in (-0.3, 0.3):
        box(x - 0.1, -2.1, 0.3, x + 0.1, -0.6, 0.5, METAL)

with kit('TURRET'):  # one gun of a battery: a low slanted housing seated flat in the deck, a mantlet, two square barrels
    FINE = 1.3
    prism(FLAT, [(-1.7, -1.7), (1.7, -1.7), (2.2, 0.2), (1.6, 2.5), (-1.6, 2.5), (-2.2, 0.2)], -0.8, 1.35, METAL, 0.25, slope=0.45)
    box(-1.15, -2.3, 0.1, 1.15, -1.1, 0.95, DARK)
    for x in (-0.6, 0.6):
        box(x - 0.17, -5.6, 0.4, x + 0.17, -2.2, 0.72, METAL)

with kit('DRIVER'):  # a mass driver: one long square barrel in a sledge
    FINE = 1.3
    prism(FLAT, rect(-1.7, -2.4, 1.7, 3.4, 0.7), -0.8, 0.9, DARK, 0.3)
    prism(FLAT, rect(-1.0, -4.6, 1.0, 2.8), 0.9, 2.1, METAL, 0.3, foot=True)
    prism(FLAT, rect(-0.42, -9.0, 0.42, -4.4), 1.1, 1.9, DARK, 0.15, foot=True)
    for y in (-8.7, -7.0, -5.4):
        prism(FLAT, rect(-0.62, y, 0.62, y + 0.5), 0.95, 2.05, METAL, 0.1, foot=True)

with kit('TUBES'):  # missile tubes, two rows of four, aslant in their box
    FINE = 1.3
    prism(FLAT, rect(-3.6, -2.6, 3.6, 3.0, 0.6), -0.8, 2.2, DARK, 0.5, slope=0.4)
    for i in range(4):
        for y in (-1.1, 0.9):
            turn([(0.62, 0), (0.62, 0.45), (0.45, 0.45), (0.4, -0.3), (0, -0.3)], (-2.25 + 1.5 * i, y, 2.15), (0, 0, 1), METAL, 6, [METAL, METAL, DEEP, DEEP])

with kit('CHUTE'):  # a long dark hatch lying on a deck, forked at one end
    FINE = 1.1
    prism(FLAT, [(-2.0, -4.6), (-0.9, -4.6), (-0.7, -2.8), (0.7, -2.8), (0.9, -4.6), (2.0, -4.6), (2.0, 4.4), (-2.0, 4.4)], -0.8, 0.75, DARK, 0.25)
    prism(FLAT, rect(-1.2, -1.8, 1.2, 3.6, 0.3), 0.7, 1.05, METAL, 0.12)

with kit('FIN'):  # a slab leaning against a flank: its foot out along y, its head at the wall
    prof = [(-0.6, 11.0), (0.9, 11.0), (8.6, 1.4), (8.0, -0.6), (5.6, -0.6)]
    a, b = [(-1.5, y, z) for y, z in prof], [(1.5, y, z) for y, z in prof]
    piece([[a[(i + 1) % 5], a[i], b[i], b[(i + 1) % 5]] for i in range(5)] + [a, b[::-1]], DARK)

with kit('LOUVRE'):  # long blades one over another on a flank: 20 long, 12 high
    slat(-10, 0, 10, 12, 0.4, DEEP, 0)
    for i in range(6):
        slat(-9.6 + i * 0.7, 0.5 + i * 1.95, 9.2 - i * 0.2, 1.6 + i * 1.95, 2.8 - i * 0.16, DARK, 0.25)

with kit('RIBS'):  # a slanted shield housing over a comb of leaning ribs, against a wall
    FINE = 1.2
    slat(-9.5, -7.5, 9.5, 5.5, 0.5, DEEP, 0)
    prism(WALL, rect(-5.4, -3.6, 5.4, 6.4, 1.6), 0.3, 3.4, METAL, 0.4, slope=1.5)
    prism(WALL, rect(-2.6, -1.0, 2.6, 3.8, 0.8), 3.3, 4.2, DARK, 0.3)
    for i, x in enumerate((-7.6, -4.6, 0, 4.6, 7.6)):
        top_ = 5.8 if not x else -1.4
        prof = [(0.3, top_), (5.0 if not x else 1.6, top_ - 0.3), (4.8 if not x else 3.0, -3.6), (2.6, -7.5), (0.3, -7.5)]
        a, b = [(x - 0.8, y, z) for y, z in prof], [(x + 0.8, y, z) for y, z in prof]
        piece([[a[j + 1], a[j], b[j], b[j + 1]] for j in range(4)] + [a, b[::-1]], DARK)
        box(x - 0.55, 1.2, top_ - 0.4, x + 0.55, 2.2, top_ + 0.12, BAND)

with kit('DOME'):  # a shield generator: a low slanted housing, a ring of lights in its wall
    FINE = 1.4
    prism(FLAT, rect(-3.3, -3.9, 3.3, 3.9, 0.5), -0.6, 0.7, DARK)
    prism(FLAT, rect(-2.9, -3.5, 2.9, 3.5, 0.4), 0.7, 1.35, BAND)
    prism(FLAT, rect(-3.2, -3.8, 3.2, 3.8, 0.5), 1.3, 2.7, METAL, 0.35, foot=True, slope=0.9)

with kit('MAST'):  # a sloped housing with a long aerial, and lesser ones
    FINE = 1.3
    prof = [(-3.0, 0), (-2.4, 2.4), (0.5, 2.8), (5.0, 0)]
    a, b = [(-0.8, y, z) for y, z in prof], [(0.8, y, z) for y, z in prof]
    piece([[a[i + 1], a[i], b[i], b[i + 1]] for i in range(3)] + [a, b[::-1]], DARK)
    tube((0, 0.2, 2.2), (0, 9.5, 7.5), 0.20, METAL, 5, 0.07)
    tube((-0.5, -1.6, 2.2), (-0.9, 1.6, 7.2), 0.13, METAL, 4, 0.05)
    tube((0.5, -1.6, 2.2), (0.9, 0.4, 6.0), 0.13, METAL, 4, 0.05)

with kit('AERIAL'):  # a tripod and a rod
    FINE = 1.2
    turn([(1.4, -0.4), (1.2, 0.6), (0, 0.9)], (0, 0, 0), (0, 0, 1), DARK, 8)
    for a_ in range(3):
        tube((1.0 * math.cos(a_ * 2.09), 1.0 * math.sin(a_ * 2.09), 0.2), (0, 0, 3.2), 0.14, METAL, 4)
    tube((0, 0.8, 0.4), (0, 3.4, 6.4), 0.10, METAL, 4, 0.04)

with kit('POD'):  # a casemate with two very long guns: along -y, hung on a wall by its x = 0 side
    FINE = 1.1
    prism(FLAT, [(-1, -8), (2.4, -8), (4.6, -5.5), (4.6, 7), (2.6, 12), (-1, 12)], -2.6, 2.6, HULL, 0.9, foot=True)
    prism(FLAT, rect(0.4, -9.4, 3.4, -7.4), -1.5, 1.5, DARK, 0.3, foot=True)
    for z in (-0.75, 0.75):
        turn([(0.42, 0), (0.42, 5), (0.28, 5.3), (0.26, 15), (0.36, 15), (0.36, 16), (0, 16)], (1.9, -9, z), (0, -1, 0), METAL, 7)
    for y in (-4, 2, 7.5):
        box(-1, y, -3.1, 5.0 if y < 7 else 4.4, y + 1.4, 3.1, DARK, 0.3, foot=True)

with kit('HATCH'):  # a low housing on a plate
    FINE = 1.1
    prism(FLAT, rect(-1.6, -2.4, 1.6, 2.4, 0.5), -0.8, 0.55, HULL, 0.2)
    prism(FLAT, rect(-0.9, -1.6, 0.9, 0.6), 0.5, 0.85, DARK, 0.12)

with kit('VENT'):  # a grille of slats in a frame
    FINE = 1.1
    prism(FLAT, rect(-2.2, -3.4, 2.2, 3.4, 0.5), -0.8, 0.4, DARK)
    for i in range(4):
        box(-1.7, -2.8 + i * 1.5, 0.3, 1.7, -2.0 + i * 1.5, 0.8, METAL)

with kit('BAYMOUTH'):  # a hangar's mouth on a wall, 26 wide and 9 high: frame, lit depth, doors half drawn
    FINE = 0.9
    prism(WALL, rect(-13, -4.5, 13, 4.5, 2), -0.2, 0.1, GOLD)
    FINE = 1.0
    o_, i_ = rect(-14.6, -6, 14.6, 6, 3.0), rect(-12.2, -3.8, 12.2, 3.8, 1.8)
    for p_, q_, s_, t_ in zip(o_, o_[1:] + o_[:1], i_, i_[1:] + i_[:1]):
        prism(WALL, [p_, q_, t_, s_], 0, 3.0, DARK, 0.35)
    for x in (-12, 8.2):
        slat(x, -4, x + 3.8, 4, 1.0, METAL, 0.2)
    for x in (-5.6, 0, 5.6):
        slat(x - 0.25, -4, x + 0.25, 4, 0.6, METAL, 0)

with kit('ENGINE'):  # its mouth at y = 0 and of radius 7.4, its root 52 ahead of it
    FINE = 0.9
    turn([(9.2, 0), (9.2, 12), (10.0, 12.6), (10.0, 29), (10.8, 29.6), (10.8, 33), (9.7, 33.6), (9.7, 37.4), (9.0, 38), (7.9, 46.5), (8.3, 47), (8.3, 49.4), (7.5, 49.8), (7.1, 47.6), (6.9, 46.2)], (0, -50, 0), (0, 1, 0), NOZZLE, 20)
    turn([(6.9, 0), (0, 0.2)], (0, -3.8, 0), (0, 1, 0), FIRE, 20)
    for i in range(14):  # petals round the cone, bars down the drum
        a_ = 2 * math.pi * i / 14
        c_, s_ = math.cos(a_), math.sin(a_)
        P_ = lambda u, v, h, c_=c_, s_=s_: ((9.0 - (v + 12) * 0.129 + h) * c_ - u * s_, v, (9.0 - (v + 12) * 0.129 + h) * s_ + u * c_)
        prism(P_, [(-1.35, -11.6), (1.35, -11.6), (1.1, -4.2), (-1.1, -4.2)], -0.5, 0.45, METAL if i % 3 else PALE)
        Q_ = lambda u, v, h, c_=c_, s_=s_: ((10 + h) * c_ - u * s_, v, (10 + h) * s_ + u * c_)
        prism(Q_, [(-0.8, -36), (0.8, -36), (0.8, -22.4), (-0.8, -22.4)], -0.5, 0.55, DARK)
    turn([(4.0, 0), (3.4, 1.8), (0, 2.8)], (0, -8.6, 0), (0, 1, 0), NOZZLE, 14)

with kit('FLARE'):  # the light behind it: a plume and a halo
    FINE = 0.5
    turn([(7.9, -0.4), (8.4, 7), (8.9, 17), (8.6, 30), (7.0, 47)], (0, 0, 0), (0, 1, 0), FLARE, 20)
    turn([(12.5, 0), (0, 0.02)], (0, 1.2, 0), (0, 1, 0), FLARE, 20)

for name_ in ('IONLIGHT', 'SLUGLIGHT'):  # and what shines out of the two cannons, along -y
    with kit(name_):
        FINE = 0.5
        turn([(7.4, -6), (8.6, 4), (7.2, 14), (4.0, 26)], (0, 0, 0), (0, -1, 0), FLARE, 16)
        turn([(17.0, 0), (0, 0.02)], (0, -0.6, 0), (0, -1, 0), FLARE, 16)

FINE = 1.0

# ---- the bow: two armour halves ----------------------------------------------------------------------------------------------------------
ebb = lambda y: max(0.0, (-290 - y) / 82)  # how far the plates have thinned toward their tip
bow_top = lambda x, y: 7.0 + (y + 385) * 0.0150 - 0.085 * x - 4.3 * ebb(y)
bow_low = lambda x, y: -6.0 - (y + 385) * 0.0075 + 0.035 * x + 3.2 * ebb(y)
BOW = [(9.6, -372), (13.5, -372), (38.0, -184), (46.3, -120), (62.5, 4), (66, 30), (70, 47), (78, 58), (90, 66), (92, 82), (72, 100), (48, 106), (37.5, 92), (36.0, 78), (28.0, 18), (25.0, 12), (13.0, -210), (9.6, -290)]
BOW_IN = [(12.4, -345), (14.0, -345)] + inset(BOW, 3.0)[2:17] + [(12.4, -290)]  # where a plate has room for more than its rims
trench = lambda y: np.interp(y, (-290, -210, 12, 18, 78, 92), (9.6, 13.0, 25.0, 28.0, 36.0, 37.5))
bow_out = lambda y: np.interp(y, (-372, 4, 30), (13.5, 62.5, 66))
STRAKE = lambda y: trench(y) + (bow_out(y) - trench(y)) * 0.46  # the inner half of a plate lies higher
SEATS = [(-22, 17.0), (-122, 15.0), (-218, 13.0)]  # the bands: where, and how wide


def bow_level(x, y):
    return 1.9 if x < STRAKE(y) and -300 < y < 60 else 0.0


a_, b_ = (float(STRAKE(-300)), -300), (float(STRAKE(4)), 4)
lean = lambda a, b: (a, (b[1] - a[1], a[0] - b[0]))
holes = [(30.5, -178, 35.0, -158), (49.0, -14, 55.0, 10)]
clad(on(bow_top), BOW_IN, 10.5, 5.6, [lean(a_, b_), ((0, -300), (0, 1)), ((0, 60), (0, 1))], holes, bow_level, 0.6, 5)
clad(under(bow_low), BOW_IN, 15, 8, (), [(30, -110, 37, -84), (44, -20, 52, 8)], None, 0.6, 6)
OUTER, INNER = [(1, 9)], [(12, 17)]
ALONG = [(12, 18)]  # the inner rim, on past the housing to the plates' tip
rails(BOW, OUTER, bow_top, 1, 21, PALE, 1)
rails(BOW, OUTER, bow_low, -1, 21, HULL, 1)
rails(BOW, ALONG, bow_top, 1, 24, HULL, 2)
rails(BOW, ALONG, bow_low, -1, 30, HULL, 3)
on_edge(BOW, 2, 5, 0.66, bow_top, bow_low, 'GOLDBAY', 26, 5.6)
on_edge(BOW, 2, 5, 0.18, bow_top, bow_low, 'GOLDBAY', 18, 5.6)
works(BOW, OUTER, bow_top, bow_low, 16, 11)
works(BOW, INNER, bow_top, bow_low, 17, 12)



# ---- the two cannons in their long housing ---------------------------------------------------------------------------------------------
roof = lambda y: np.interp(y, (-292, -120, 0, 86), (22.0, 28.0, 31.0, 31.0))  # its upper face
keel = lambda y: np.interp(y, (-292, -120, 40), (-23.0, -31.4, -35.5))  # and its lower
SX, SW, KX = 6.0, 9.2, 10.6  # half its width on top, at the shoulder, and of the lower one
Y0, Y1 = -292, 86
sw = lambda y: np.interp(y, (Y0, -130), (8.2, SW))  # both draw in toward the bow
kx = lambda y: np.interp(y, (Y0, -130), (8.8, KX))


def plank(rows, step, paint, seed, gap=0.4, over=0.0):
    """A long face between two lines (functions of y, each giving x and z), in lengths."""
    r = random.Random(seed)
    y = rows[0]
    while y < rows[1] - 1:
        e = min(rows[1], y + step * r.uniform(0.6, 1.4))
        e = rows[1] if rows[1] - e < step * 0.4 else e
        a, b = rows[2], rows[3]
        f = [a(y + gap / 2), a(e - gap / 2), b(e - gap / 2), b(y + gap / 2)]
        piece([[(x, q, z) for (x, z), q in zip(f, (y + gap / 2, e - gap / 2, e - gap / 2, y + gap / 2))]], paint)
        y = e


# the upper: a dark core, its sides and top laid in plates, long openings between the bands
A = [[(x, y, z) for x, z in ((sw(y) - 3.6, -2.5), (sw(y) - 3.6, roof(y) - 5.5), (sw(y) - 0.9, roof(y) - 4.2), (SX - 0.2, roof(y) - 0.9), (0, roof(y) - 0.9))] for y in (Y0, Y1)]
piece([[A[0][i], A[1][i], A[1][i + 1], A[0][i + 1]] for i in range(4)], DEEP, 0.5, VOID)
side = lambda u, v, h: (sw(u) + h, u, v)
wells = [(-256, 9.5, -232, 15.5), (-200, 8.5, -166, 16.5), (-158, 10.0, -136, 17.5), (-108, 9.5, -72, 18.5), (-62, 11.5, -38, 19.5)]


def turned(P):
    """A frame with its two directions changed over, so that long plates lie along the other one."""
    return lambda u, v, h: P(v, u, h)


flip = lambda o: [(b, a) for a, b in o]
hole = lambda hs: [(z0, y0, z1, y1) for y0, z0, y1, z1 in hs]
clad(turned(side), flip([(Y0, -2.5), (Y1, -2.5), (Y1, roof(Y1) - 3.7), (Y0, roof(Y0) - 3.7)]), 12, 6.5, [((0, 12), (0, 1)), ((13, 12), (1, 0))], hole(wells), None, 0.45, 7, deep=3.0, bays=True)
plank((Y0, Y1, lambda y: (sw(y), roof(y) - 3.5), lambda y: (SX, roof(y))), 10, HULL, 8)
clad(on(lambda x, y: roof(y)), rect(0, Y0, SX, Y1), 12, 6, [((1.5, 0), (1, 0)), ((5.3, 0), (1, 0))], (), lambda x, y: -0.75 if x < 1.5 else 0, 0.2, 9)
y = Y0 + 6
while y < Y1 - 12:  # the twin rails along the top
    e = y + rnd.choice((11, 14, 17))
    prism(on(lambda x, y: roof(y)), rect(1.9, y, 4.9, min(e, Y1 - 3) - 0.5), -0.5, 1.8, HULL, 0.55, DARK)
    y = e
for i in range(37):  # and small works in the channel between them
    y = Y0 + 12 + i * 9.6
    box(-0.1, y, roof(y) - 1, 1.1, y + rnd.uniform(2, 6), roof(y) + rnd.uniform(0.3, 1.3), rnd.choice((DARK, METAL)), 0.15)
# the lower one
low_side = lambda u, v, h: (kx(u) + h, u, v)
A = [[(x, y, z) for x, z in ((0, keel(y) + 0.9), (6.6, keel(y) + 0.9), (kx(y) - 0.9, keel(y) + 4.9), (kx(y) - 4, keel(y) + 6), (kx(y) - 4, -4.6), (0, -4.6))] for y in (Y0, 60)]
piece([[A[0][i], A[1][i], A[1][i + 1], A[0][i + 1]] for i in range(5)], DEEP, 0.5, VOID)
wells = [(-256, -12.5, -230, -7.5), (-198, -17.5, -164, -9), (-156, -14.0, -134, -8), (-104, -20, -68, -9.5), (-60, -14.5, -36, -8.5), (-8, -22, 26, -10)]
clad(turned(low_side), flip([(Y0, -4.8), (Y0, keel(Y0) + 4.6), (60, keel(60) + 4.6), (60, -4.8)]), 14 / 1.5, 7.5 / 1.4, (), hole(wells), None, 0.5, 17, deep=3.4, bays=True)
plank((Y0, 60, lambda y: (6.8, keel(y)), lambda y: (kx(y), keel(y) + 4.4)), 17, HULL, 18)
clad(under(lambda x, y: keel(y)), rect(0, Y0, 6.8, 60), 13, 7, [((2.2, 0), (1, 0))], (), lambda x, y: 0.8 if x < 2.2 else 0, 0.3, 19)
for y in range(-272, 84, 26):  # wedges over the edges of both, as if they held them shut
    if all(abs(y - s) > 13 for s, _ in SEATS):
        place('CLIP', (sw(y), y, -1.6), (0, -1, 0), (0, 0, 1), (0.9, 0.8, 0.85))
        place('CLIP', (kx(y + 11), y + 11, -5.0), (0, 1, 0), (0, 0, -1), (0.9, 0.8, 0.85))

# the cannons themselves run far out of it, band after band round them: above the ion gun, eight-sided and with four long
# prongs, below and further back the slug thrower, six-sided, in three jaws. Both bores stand open
UPZ, LOZ = 10.8, -11.8
spread_ = lambda y: 2.4 * np.clip((y + 376) / 90, 0, 1)  # toward the housing the two barrels stand further apart
prism(FLAT, [(-0.1, -366), (9.8, -366), (9.8, -286), (-0.1, -286)], lambda x, y: LOZ + 8.5 - spread_(y), lambda x, y: UPZ - 8.3 + spread_(y), HULL, 0)  # what lies between them
for z, edge in ((UPZ, ((0, -2.4), (9.0, -2.4), (9.0, 18.8), (6.4, 22.9), (0, 22.9))), (LOZ, ((0, -4.6), (9.6, -4.6), (9.6, -19.2), (7.0, -23.9), (0, -23.9)))):
    prism(lambda u, v, h: (u, Y0 - h, v), list(edge), -2.5, 1.6, DARK, 0.8)  # the frame they leave the housing by
    s = 1 if z > 0 else -1
    tip = -378 if s > 0 else -372
    a = Vector((0, -286, z + s * spread_(-286)))
    turn([(8.3, 0), (8.3, (Vector((0, tip, z)) - a).length)], a, Vector((0, tip, z)) - a, HULL, 8)  # plated like the hull behind it
    prism(lambda u, v, h, z=z, s=s: (u, v, z + s * (8.0 + spread_(v) + h)), rect(-3.3, tip, 3.3, -290), -1.5, 0.7, HULL, 0.4)
    prism(lambda u, v, h, z=z, s=s: (u, v, z + s * (8.0 + spread_(v) + h)), rect(2.2, tip, 3.2, -290), 0.5, 1.15, PALE, 0.2, HULL)  # the rim's trim goes on along it
    for i in range(6 if s > 0 else 5):
        y = -303 - 13.6 * i
        zb = z + s * float(spread_(y))
        turn([(7.8, -1.9), (8.8, -1.9), (9.2, -1.5), (9.2, 1.5), (8.8, 1.9), (7.8, 1.9)], (0, y, zb), (0, 1, 0), DARK, 8)
        prism(lambda u, v, h, z=zb, s=s: (u, v, z + s * (8.8 + h)), rect(-3.9, y - 1.8, 3.9, y + 1.8), -1.8, 1.2, DARK, 0.45)
        for a_ in (45, -45):
            c_, s_ = math.cos(D(a_)), math.sin(D(a_))
            P_ = lambda u, v, h, c_=c_, s_=s_, z=zb: ((8.2 + h) * c_ - u * s_, v, z + (8.2 + h) * s_ + u * c_)
            prism(P_, rect(-1.6, y - 1.2, 1.6, y + 1.2), -0.2, 1.1, DARK, 0.3)
for z, y0_ in ((UPZ, -376), (LOZ, -366)):  # one family: a plated bell with two charcoal rings, a deep open bore, four plated claws round it
    turn([(8.3, 0), (9.4, 3), (9.4, 6), (10.0, 6.6), (10.0, 9), (9.4, 9.6), (9.4, 18.6), (10.0, 19.2), (10.0, 21.4), (9.4, 22), (9.4, 25.4), (9.1, 26), (8.3, 26), (8.0, 19), (7.6, 11), (5.2, 10), (5.2, 6), (0, 6)], (0, y0_, z), (0, -1, 0), METAL, 8,
         [HULL, HULL, DARK, DARK, DARK, HULL, DARK, DARK, DARK, METAL, PALE, METAL, DARK, GOLD, DARK, GOLD, GOLD])
    for a_ in (45, -45):
        c_, s_ = math.cos(D(a_)), math.sin(D(a_))
        a, m, e = y0_ - 12, y0_ - 27, y0_ - 46
        P_ = lambda u, v, h, c_=c_, s_=s_, z=z, m=m: ((8.6 - max(0, m - v) * 0.10 + h) * c_ - u * s_, v, z + (8.6 - max(0, m - v) * 0.10 + h) * s_ + u * c_)
        prism(P_, [(-2.3, a), (-2.3, m), (-0.5, e), (0.5, e), (2.3, m), (2.3, a)], -0.9, 1.8, HULL, 0.5, DARK, foot=True)
        prism(P_, rect(-2.6, m + 1.5, 2.6, m + 4.5), -0.6, 2.3, DARK, 0.4)
        prism(P_, rect(-0.45, a - 1.5, 0.45, m + 5.5), 1.6, 2.15, METAL, 0.15)
# and between them both plates run on as one blade, to a point ahead of everything
rows = [[(0, y, t), (max(0.0, x - 2.4), y, t), (x, y, 0.5 * (t + b) + 0.25), (x, y, 0.5 * (t + b) - 0.25), (max(0.0, x - 2.4), y, b), (0, y, b)] for y, x, t, b in ((-366, 13.8, 2.1, -3.1), (-377, 12.4, 1.0, -2.0), (-394, 9.7, 0.8, -1.9), (-424, 5.4, 0.6, -1.7), (-452, 0.3, -0.35, -0.75))]
piece([[a[i], b[i], b[i + 1], a[i + 1]] for a, b in zip(rows, rows[1:]) for i in range(5)] + [rows[-1]], [HULL, PALE, HULL, HULL, HULL] * 4 + [PALE])
prism(FLAT, [(8.0, -362), (14.9, -362), (14.2, -378), (12.6, -382), (8.0, -380)], -3.7, 2.7, HULL, 0.6, foot=True)  # the block where plates and blade meet,
root = lambda u, v, h: (14.9 + (u + 362) * 0.044 + h, u, v)  # its flank with a lit slot between two straps, grilles above and below
prism(root, rect(-375, -0.9, -365.5, 0.1), -0.3, 0.15, BAND)
for y in (-376.6, -365.0):
    prism(root, rect(y, -3.3, y + 1.7, 2.3), -0.5, 0.7, DARK, 0.25)
for y in np.arange(-374, -366, 1.6):
    for v in (-2.6, 0.8):
        prism(root, rect(y, v, y + 0.8, v + 1.0), -0.3, 0.35, METAL)
prism(FLAT, rect(10.6, -377, 13.0, -365, 0.5), 2.5, 3.1, DARK, 0.2)
for y in (-375.5, -372.5, -369.5):
    prism(FLAT, rect(11.0, y, 12.6, y + 1.9), 2.9, 3.4, METAL, 0.15)

for x, z in ((16, 4.0), (30, 4.0)):  # works at its after end, under the wing's edge
    place('MACHB' if x < 20 else 'MACHD', (x, 112, z), (0, 1, 0), (0, 0, 1), (1.0, 0.95, 0.8))

# ---- the trench's floor -------------------------------------------------------------------------------------------------------------------
y, i = -288.0, 0
while y < 104:
    long_ = 15 + (i % 3) * 2
    w = float(trench(min(92, y + long_ / 2))) + 1.5 - SW
    n = max(1, round(w / 13))
    for j in range(n):
        wide = w / n
        place('MACH' + 'ABCD'[(i * 3 + j) % 4], (SW - 0.5 + wide * (j + 0.5), y + long_ / 2, -4.2 - 0.4 * (j % 2)), (0, 1 if (i + j) % 2 else -1, 0), (0, 0, 1), (long_ / 16, wide / 14, 1.0 + 0.45 * ((i + j) % 2)))
    y += long_
    i += 1
piece([[(SW - 1, -290, -4.5), (12, -290, -4.5), (45, 108, -4.5), (SW - 1, 108, -4.5)]], DEEP, 0.5, VOID)

# ---- the three bands --------------------------------------------------------------------------------------------------------------------------
for y, w in SEATS:
    s = float(trench(y)) + 3.4
    t, k, d = float(roof(y)) + 6.4, float(keel(y)) - 4.6, float(bow_top(s, y))
    o = float(bow_low(s, y))
    path = [(0, t), (7.8, t), (SW + 4.4, t - 5.0), (s - 0.6, d + 8.0), (s + 3.4, d + 5.0), (s + 4.4, d - 0.5)]
    sweep(path, w, 4.6, DARK, 1.3, y)
    low = [(0, k), (7.8, k), (KX + 4.2, k + 5.6), (KX + 4.2, o - 7.6), (s + 1.0, o - 4.0), (s + 2.0, o + 0.5)]
    sweep(low, w, 4.4, DARK, 1.3, y, -1)
    for line, up in ((path, 1), (low, -1)):  # a broad plate down the middle of each length, and clasps that reach over both its edges
        for (x0, z0), (x1, z1), m in zip(line, line[1:], (1, 1, 1, 1, 0)):
            a, b = Vector((x0, z0)), Vector((x1, z1))
            q = (b - a).normalized()
            P_ = lambda u, v, h, a=a, q=q, y=y, up=up: (a.x + q.x * u - q.y * h * up, y + v, a.y + q.y * u + q.x * h * up)
            for i in range(m):
                l0, l1 = (b - a).length * i / m + 0.5, (b - a).length * (i + 1) / m - 0.5
                l0 = l0 if x0 else -0.1
                if l1 - l0 < 1.5:
                    continue
                prism(P_, rect(l0, -w * 0.27, l1, w * 0.27), -0.4, 0.9, DARK, 0.35)
                if not x0 or l1 - l0 > 7:  # one pair on the crown, one half way down
                    c0, c1 = (-0.1, 5.0) if not x0 else (l0 + (l1 - l0) * 0.34, l0 + (l1 - l0) * 0.66)
                    for v0, v1 in ((-w * 0.58, -w * 0.20), (w * 0.20, w * 0.58)):
                        prism(P_, rect(c0, v0, c1, v1), -3.4, 1.7, DARK, 0.55)
    prism(on(bow_top), rect(s - 2.0, y - w * 0.66, s + 8.5, y + w * 0.66, 1.8), -0.5, 3.8, DARK, 0.9)  # their feet, and a ledge on each
    prism(on(bow_top), rect(s + 6.8, y - w * 0.40, s + 11.6, y + w * 0.40, 0.9), -0.5, 3.0, DARK, 0.5)
    prism(under(bow_low), rect(s - 2.6, y - w * 0.66, s + 7.0, y + w * 0.66, 1.8), -0.5, 3.0, DARK, 0.9)

# ---- the wings and the tail ------------------------------------------------------------------------------------------------------------------
wing_top = lambda x, y: 24.0 - 0.15 * x - 0.05 * max(0, y - 176)
wing_low = lambda x, y: 8.5 - 0.105 * x + 0.004 * max(0, y - 176)
WING = [(10, 122), (20, 119)] + [(33, 113.5), (46, 107), (58.5, 98.5), (69.5, 88), (79, 75.5), (87.5, 62.5), (95.5, 45), (103.5, 8)]
WING += [(109.5, 37), (114, 60), (116, 88), (114.5, 123), (110.5, 132), (100.5, 163), (94.5, 145.5), (86, 154), (77.5, 166), (74.5, 176), (73, 281), (57.5, 209), (19.8, 384), (19, 176), (10, 172)]
W_LEAD, W_OUT = (1, 9), (9, 15)
W_ALL = [W_LEAD, W_OUT, (15, 20), (20, 22), (22, 23)]
WING_IN = inset(WING, 3.0)
crest = [(43, 147), (45, 134), (52, 124), (62, 114), (72, 102), (79, 90), (84.5, 80), (86.5, 84), (81, 98), (73, 111), (63, 122), (54, 132), (49, 148)]


def wing_level(x, y):
    if x > 88 and 40 < y < 122:
        return 1.5  # a cap on the horn
    if 24 < x < 58 and 176 < y:
        return 1.3 if x < 23 + (384 - y) * 0.085 else 0.0
    return 0.0


cuts = [((0, 176), (0, 1)), ((88, 0), (1, 0)), lean((23 + (384 - 176) * 0.085, 176), (23 + 100 * 0.085, 284))]
holes = [(60, 128, 65.5, 152), (28, 196, 33.5, 222), (90, 84, 95, 106), (62, 184, 66.5, 204)]
clad(on(wing_top), WING_IN, 9.5, 6.0, cuts, holes, wing_level, 0.6, 31)
clad(under(wing_low), WING_IN, 14, 8, [((0, 176), (0, 1))], [(84, 92, 91, 116), (60, 150, 67, 176)], None, 0.6, 32)
rails(WING, W_ALL, wing_top, 1, 20, PALE, 33)
rails(WING, W_ALL, wing_low, -1, 20, HULL, 34)
on_edge(WING, 9, 13, 0.62, wing_top, wing_low, 'GOLDBAY', 34, 5.4)
on_edge(WING, 1, 9, 0.52, wing_top, wing_low, 'GOLDBAY', 20, 6.4)
works(WING, W_ALL, wing_top, wing_low, 15, 35)
# a raised blade swept out along each wing, from the command block to the horn
on_wing = on(wing_top)
prism(on_wing, crest, -0.6, 3.9, HULL, 1.1, HULL)
clad(lambda u, v, h: on_wing(u, v, h + 4.4), inset(ccw(crest), 1.5), 9, 8, (), (), None, 0.3, 36, HULL, -0.8)

# ---- the command block: a plinth in steps on the middle line and a long bar across the ship ---------------------------------------------------
P_ROOT = [(0, 66), (7.5, 66), (12.0, 80), (15.5, 100), (17.5, 122), (16.0, 144), (18.5, 174), (15.0, 198), (10, 208), (0, 208)]


def tier(o, z0, z1, seed, win=0.0, ch=1.2, plates=(8, 5), slope=0.0, rail=0.0):
    """A step of the block: its walls (windows on them where win is given), and its deck in plates."""
    global FINE
    FINE = 1.15
    prism(FLAT, o, z0, z1 - 0.1, HULL, 0, HULL if not win else BAND, slope=slope)
    q = inset(ccw(o), slope)
    n = len(q)
    for i in range(n):  # its upper edge, plate by plate
        a, b = np.array(q[i]), np.array(q[(i + 1) % n])
        if a[0] < 0.01 and b[0] < 0.01:
            continue
        m = max(1, round(np.linalg.norm(b - a) / 11))
        i0, i1 = np.array(inset(q, 2.2)[i]), np.array(inset(q, 2.2)[(i + 1) % n])
        if (i1 - i0) @ (b - a) <= 0:  # a step's narrow end
            i0 = i1 = (i0 + i1) / 2
        t_ = (b - a) / np.linalg.norm(b - a)
        out = np.array((t_[1], -t_[0])) * 0.9
        for j in range(m):
            g = 0.18 / max(np.linalg.norm(b - a), 1)
            s0, s1 = j / m + g, (j + 1) / m - g
            c = [a + (b - a) * s0 + out, a + (b - a) * s1 + out, i0 + (i1 - i0) * s1, i0 + (i1 - i0) * s0]
            c = [(max(0, float(x)), float(y)) for x, y in c]
            prism(FLAT, c, z1 - 2.0, z1 + 0.1, HULL, 0.45, HULL, foot=True)
    clad(lambda u, v, h: (u, v, z1 + h), [(max(0, x), y) for x, y in inset(q, 2.3)], plates[0] / 1.5, plates[1] / 1.4, (), (), None, 0.4, seed)
    FINE = 1.0


tier(P_ROOT, 14, 31.0, 41, slope=1.6)
for i in range(1, 8):  # its walls: plates below, a strip of works under the edge
    (xa, ya), (xb, yb) = P_ROOT[i], P_ROOT[i + 1]
    d = Vector((xb - xa, yb - ya, 0))
    l, d = d.length, d.normalized()
    P_ = lambda u, v, h, xa=xa, ya=ya, d=d: (xa + d.x * v + d.y * (h - (u - 14) * 0.1), ya + d.y * v - d.x * (h - (u - 14) * 0.1), u)
    clad(P_, [(14.2, 0.2), (25.4, 0.2), (25.4, l - 0.2), (14.2, l - 0.2)], 8, 5.5, (), (), lambda u, v: 0.7, 0.5, 400 + i, floor=0.12, gap=0.5)
works(P_ROOT, [(1, 8)], lambda x, y: 29.4, lambda x, y: 25.4, 9, 48, back=1.2, lift=0.0)
STEP1 = [(0, 80), (4.0, 80), (9.0, 96), (11.6, 120), (11.0, 146), (11.6, 172), (8.0, 194), (0, 196)]
tier(STEP1, 30, 36.5, 42, 1)
works(STEP1, [(1, 6)], lambda x, y: 35.0, lambda x, y: 31.4, 8, 49, back=0.0, lift=0.0)
STEP2 = [(0, 98), (3.2, 98), (6.8, 108), (7.8, 124), (6.4, 140), (6.4, 158), (3.4, 164), (0, 164)]
tier(STEP2, 35.5, 41.5, 43, 1, plates=(6, 4))
STEP3 = [(0, 107), (3.6, 107), (6.2, 114), (6.2, 132), (4.0, 138), (0, 138)]
tier(STEP3, 40.5, 46.0, 44, 1, plates=(5, 3.5))
prism(FLAT, [(-0.1, 111), (3.0, 111), (4.4, 116), (4.4, 124), (3, 127), (-0.1, 127)], 45.5, 48.4, BAND, 0, BAND)  # the bridge itself, under a brow
prism(FLAT, [(-0.1, 109.4), (3.6, 109.4), (5.4, 115.4), (5.4, 125), (3.6, 128.4), (-0.1, 128.4)], 48.3, 49.9, DARK, 0.6, foot=True)
box(-0.1, 113, 49.8, 1.6, 124, 51.6, METAL, 0.4)
box(2.0, 117, 49.8, 3.8, 121, 50.8, DARK, 0.25)
bar_top = lambda x, y: 37.6 - 0.12 * x
BAR = [(0, 150), (43, 151.5), (49, 155.5), (50.5, 161), (49, 166.5), (43, 170.5), (0, 172)]
prism(FLAT, BAR, lambda x, y: wing_top(x, y) - 1, lambda x, y: bar_top(x, y) - 0.9, DEEP, 0, DEEP, slope=1.4)
works(BAR, [(0, 6)], lambda x, y: bar_top(x, y) - 2.4, lambda x, y: wing_top(x, y) + 4.2, 8, 47, back=0.8, lift=0.0)
clad(on(bar_top), [(11.9, 154.5)] + inset(BAR, 5.0)[1:-1] + [(11.9, 167.5)], 6.5, 6.5, (), (), None, 0.5, 45)
for x0 in np.arange(11.9, 41, 6.02):  # its upper edges, and a skirt of plates at its foot
    for (y0_, y1_, s) in ((151.0, 155.0, 1), (171.0, 167.0, -1)):
        prism(on(bar_top), [(x0 + 0.2, y0_), (x0 + 5.8, y0_), (x0 + 5.8, y1_ - 0.4 * s), (x0 + 0.2, y1_ - 0.4 * s)], -2.6, 0.5, HULL, 0.6, HULL, foot=True)
        prism(on(lambda x, y: wing_top(x, y)), [(x0 + 0.2, y0_ - 1.6 * s), (x0 + 5.8, y0_ - 1.6 * s), (x0 + 5.8, y1_), (x0 + 0.2, y1_)], -0.8, 4.4, HULL, 1.0)
prism(on(bar_top), [(42.2, 151.4), (49.6, 155), (51.2, 161), (49.6, 167), (42.2, 170.6), (44.8, 165), (45.8, 161), (44.8, 157)], -2.6, 0.7, HULL, 0.7, HULL, foot=True)
for x0, w in ((14.4, 3.6), (25.6, 3.2), (36.8, 3.2)):  # straps over it
    for a, b in ((149.4, 156.5), (165.5, 172.6)):
        prism(on(bar_top), rect(x0, a, x0 + w, b), -13.5, 1.6, DARK, 0.9)
    prism(on(bar_top), rect(x0 + 0.4, 156.8, x0 + w - 0.4, 165.2), -1, 0.9, DARK, 0.3)
place('DOME', (21.8, 161, bar_top(21.8, 0) + 0.8), scale=1.05)
place('DOME', (32.8, 161, bar_top(32.8, 0) + 0.8), scale=0.9)
place('DOME', (0, 148, 41.9), scale=0.9)
place('DOME', (43.0, 161, bar_top(43, 0) + 0.8), scale=0.7)
place('MAST', (2.9, 134, 46.2), scale=0.9)
place('MAST', (0, 174, 36.8), scale=1.6)
place('AERIAL', (6.6, 176, 37), scale=0.8)
place('AERIAL', (8.8, 100, 36.8), scale=0.8)
for i in range(5):  # leaning fins on the block's flank, and blades aft of the bar
    y = 103 + i * 8.4
    x = float(np.interp(y, (100, 122, 146), (14.4, 16.4, 15.2)))
    place('FIN', (x, y, wing_top(x, y) - 0.2), (0, -1, 0), (0, 0, 1), (0.95, 0.95, 0.72))
place('LOUVRE', (16.4, 185.5, wing_top(17, 185) - 0.4), (0.15, -1, 0), (0, 0, 1), (0.95, 0.8, 0.55))
for y, s in ((48, 0.9), (4, 0.66)):  # shield housings and ribs on the housing's flank, in the trench
    place('RIBS', (SW + 0.2, y, 9.5 if s > 0.8 else 8.5), (0, -1, 0), (0, 0, 1), (s, 0.8, s))
place('LOUVRE', (SW + 0.2, 71, 3.4), (0, -1, 0), (0, 0, 1), (0.6, 0.7, 1.35))

# ---- the reactor: a long ribbed barrel lying open between the tail's spikes ----------------------------------------------------------------------
RZ, RR = 6.0, 10.6
pts, inks = [(RR + 1.0, 196)], []
y, i = 196.0, 0
while y < 334:
    k = 1.0 - 0.0016 * (y - 196)
    long_ = (9.5, 7.0, 8.5)[i % 3]
    for r_, d, c in ((1.10, long_ * 0.36, NOZZLE), (0.91, 0.5, METAL), (0.90, long_ * 0.12, GOLD), (0.97, 0.3, METAL), (0.97, long_ * 0.36 + 0.3, METAL), (0.90, 0.3, DARK), (0.90, 0.8, GOLD if i % 2 else DARK), (1.10, 0.3, METAL)):
        y += d
        pts.append((RR * k * r_, y)), inks.append(c)
    i += 1
RY = y
pts += [(RR * k * 0.96, y + 2), (RR * k * 0.96, y + 7), (RR * k * 0.72, y + 11), (RR * k * 0.66, y + 11), (RR * k * 0.60, y + 7.5), (0, y + 8.5)]
inks += [METAL, NOZZLE, METAL, PALE, DARK, FIRE]
FINE = 1.1
turn(pts, (0, 0, RZ), (0, 1, 0), METAL, 26, inks)
for i in range(12):  # conduits along it, and clasps
    a_ = 2 * math.pi * (i + 0.5) / 12
    c_, s_ = math.cos(a_), math.sin(a_)
    if c_ < -0.01:
        continue
    P_ = lambda u, v, h, c_=c_, s_=s_: ((RR * (1 - 0.0016 * (v - 196)) * 1.05 + h) * c_ - u * s_, v, RZ + (RR * (1 - 0.0016 * (v - 196)) * 1.05 + h) * s_ + u * c_)
    r = random.Random(i)
    y = 200 + r.uniform(0, 14)
    while y < RY - 14:
        e = min(RY - 4, y + r.uniform(14, 40))
        prism(P_, rect(-0.5, y, 0.5, e), -0.8, r.uniform(0.7, 1.5), r.choice((DARK, METAL)), 0.18)
        if r.random() < 0.7:
            q = r.uniform(y, e - 5)
            prism(P_, rect(-1.5, q, 1.5, q + 4.4, 0.5), -0.8, 1.9, DARK, 0.4)
        y = e + r.uniform(3, 12)
FINE = 1.0
prism(FLAT, [(0, 204), (13, 204), (15.5, 214), (12, 224), (0, 224)], -8, 19.6, DARK, 1.2, foot=True)  # its collar, plated on top
clad(lambda u, v, h: (u, v, 20.0 + h), [(0, 205.6), (11.6, 205.6), (13.6, 214), (10.8, 222.4), (0, 222.4)], 4.5, 3.6, (), (), None, 0.6, 77, floor=-0.3)
for y in (208.2, 218.6):
    box(-0.1, y, 19.8, 12.2, y + 1.3, 21.2, DARK, 0.3)
for y in (246, 286):  # frames that tie the spikes to it
    prism(lambda u, v, h, y=y: (u, y + v, RZ + h), rect(7.5, -2.2, 22, 2.2), -2.4, 2.0, DARK, 0.6, foot=True)
    prism(lambda u, v, h, y=y: (u, y + v, RZ + h), rect(9.0, -3.4, 13.2, 3.4), -3.6, 3.2, METAL, 0.6, foot=True)

# ---- below: a storey of lit machinery hung under the wings, a belly plate under that, and the second cannon's keel ---------------------------------
store = [(0, 40), (9, 40), (21, 62), (35, 88), (38, 112), (36, 150), (38, 168), (32, 196), (22, 206), (0, 206)]
BZ = -21.0
s_top, s_low = (lambda x, y: min(5.5, wing_low(x, y) + 0.5)), (lambda x, y: BZ + 0.6)
prism(FLAT, store, BZ - 1, -6, DEEP, 0, DEEP, sides=VOID)
prism(FLAT, [(0, 104), (37, 104), (36, 150), (38, 168), (32, 196), (22, 206), (0, 206)], -7, 4, DEEP, 0, DEEP, sides=VOID)
works([(x, y) for x, y in store], [(1, 8)], s_top, s_low, 18, 51, back=0.0, lift=0.4, rows=3)
BELLY = [(0, 36), (13, 36), (27, 56), (42, 82), (45.5, 96), (45.5, 114), (41.5, 119), (41.5, 144), (45.5, 149), (45.5, 170), (38, 196), (27, 211), (0, 211)]
b_top, b_low = (lambda x, y: BZ + 1.8), (lambda x, y: BZ - 3.6 - 0.10 * max(0, 46 - x))
clad(on(b_top), inset(BELLY, 3.0), 15, 9, (), (), None, 0.4, 52)
clad(under(b_low), [(12, 40.5)] + inset(BELLY, 3.0)[2:11] + [(12, 207)], 11, 7, (), [(30, 88, 36, 108), (29, 152, 35, 172)], None, 0.6, 53)
rails(BELLY, [(1, 11)], b_low, -1, 19, HULL, 54, high=2.6)
rails(BELLY, [(1, 11)], b_top, 1, 19, HULL, 55, high=2.6)
for x, y, d in ((37.5, 98, (0, -1, 0)), (37.2, 158, (0, -1, 0))):  # the hangars, looking out over the plate
    place('BAYMOUTH', (x - 0.6, y, -7.2), d, (0, 0, 1), (0.86, 1.0, 1.0))
for x, y in ((24.5, 66.5), (38.0, 126), (37, 186)):  # pillars from wing to plate
    prism(FLAT, rect(x - 2.2, y - 2.6, x + 3.2, y + 2.6, 1), BZ + 1, 4.5, DARK, 0)
# the keel
KEEL = [(0, 20), (7.5, 20), (13.5, 40), (15.0, 60), (15.0, 176), (11, 206), (0, 214)]
kz = lambda x, y: -50.0 + 0.16 * max(0, 52 - y) + 0.13 * max(0, y - 150)
prism(FLAT, inset(KEEL, 4.0), -12, lambda x, y: kz(x, y) + 4.0, DEEP, 0, DEEP, sides=VOID)
k_side = lambda u, v, h: (15.0 + h, u, v)
clad(turned(k_side), flip([(60, BZ - 5), (60, -45.2), (150, -45.2), (176, -41.8), (176, BZ - 5)]), 13, 6, (), hole([(70, -39, 96, -31), (138, -38, 166, -30)]), None, 0.5, 56, deep=3)
for (xa, ya), (xb, yb), s in ((KEEL[1], KEEL[2], 1), (KEEL[2], KEEL[3], 2), (KEEL[4], KEEL[5], 3), (KEEL[5], KEEL[6], 4)):
    d = Vector((xb - xa, yb - ya, 0))
    l, d = d.length, d.normalized()
    P_ = lambda u, v, h, xa=xa, ya=ya, d=d: (xa + d.x * v + d.y * h, ya + d.y * v - d.x * h, u)
    z = lambda t: float(kz(0, ya + (yb - ya) * t)) + 4.4
    clad(P_, [(z(0), 0), (z(1), l), (-13, l), (-13, 0)], 12, 6, (), (), None, 0.5, 60 + s)
plank((60, 176, lambda y: (11, kz(0, y)), lambda y: (15.0, kz(0, y) + 4.6)), 14, HULL, 65)
A = [[(x, y, z) for x, z in ((11, kz(0, y) + 0.8), (14.2, kz(0, y) + 4.8))] for y in (58, 178)]
piece([[A[0][0], A[1][0], A[1][1], A[0][1]]], DEEP, 0.5, VOID)
clad(under(lambda x, y: kz(x, y)), [(0, 24), (4, 24), (10, 42), (11, 60), (11, 176), (7.6, 200), (0, 208)], 10, 5.5, [((0, 52), (0, 1)), ((0, 150), (0, 1))], [(1.2, 96, 7.6, 124)], None, 0.7, 66)
foot_ = [(0, 24), (4, 24), (10, 42), (11, 60), (11, 176), (7.6, 200), (0, 208)]
for i in (0, 1, 2, 4, 5):  # and the slant between its sides and its floor, fore and aft
    (xa, ya), (xb, yb), (xc, yc), (xd, yd) = KEEL[i], KEEL[i + 1], foot_[i], foot_[i + 1]
    for lo_, ch_, c_, k_ in ((0.9, 4.9, DEEP, VOID), (0.0, 4.4, HULL, OWN)):
        q = [(xc, yc, kz(xc, yc) + lo_), (xd, yd, kz(xd, yd) + lo_), (xb, yb, kz(xb, yb) + ch_), (xa, ya, kz(xa, ya) + ch_)]
        q = [(max(0, x - 0.5 * (k_ == VOID)), y, z) for x, y, z in q]
        piece([q], c_, 0.5 if k_ == VOID else None, k_)
clad(lambda u, v, h: (u, 20 - h, v), [(0, float(kz(0, 20)) + 4.6), (7.4, float(kz(0, 20)) + 4.6), (7.4, -26), (0, -26)], 6, 5, (), (), None, 0.4, 69)
for y in (64, 86, 132, 172):  # straps round its lower edge
    prism(lambda u, v, h: (15.0 + h, u, v), rect(y - 2, kz(0, y) + 2.5, y + 2, -24), -1, 1.6, DARK, 0.5)
    prism(under(lambda x, y: kz(x, y)), rect(3, y - 2, 15.8, y + 2), -4, 1.6, DARK, 1.0)
place('POD', (16.0, 126, -37), scale=(1.0, 1.0, 1.0))
place('POD', (15.8, 74, -35), scale=(0.7, 0.8, 0.8))
place('AERIAL', (6, 140, kz(0, 140) - 0.6), (1, 0, 0), (0, 0, -1), 1.3)
place('AERIAL', (9, 58, kz(0, 58) - 0.6), (1, 0, 0), (0, 0, -1), 1.0)
place('MAST', (0, 160, kz(0, 160) - 0.5), (1, 0, 0), (0, 0, -1), 1.3)
turn([(5.4, -1), (5.4, 1.6), (4.8, 2.2), (4.0, 2.2), (3.6, 1.0), (2.0, 1.0), (1.4, 2.6), (0, 3.2)], (0, 82, kz(0, 82) - 0.3), (0, 0, -1), METAL, 20, [DARK, METAL, PALE, METAL, DEEP, METAL, METAL])  # the tractor beam's eye

# ---- the engines: four a side under wing and tail, round the reactor -------------------------------------------------------------------------------
ENGINES = [((31.0, 316, -9.5), 1.32), ((57.0, 277, -6.2), 0.98), ((13.4, 292, -31.5), 1.12), ((77.0, 243, -4.6), 0.62)]
for at_, k in ENGINES:
    place('ENGINE', at_, scale=(k, k * 1.25, k))
    place('FLARE', at_, scale=k)
place('FLARE', (0, RY + 11.0, RZ), scale=0.74)
place('IONLIGHT', (0, -402, UPZ))
place('SLUGLIGHT', (0, -392, LOZ))
for o_, z_, sd in (([(0, 192), (26, 190), (46, 184), (49, 200), (44, 216), (24, 226), (0, 230)], -20.5, 71), ([(44, 186), (62, 178), (80, 175), (82, 188), (72, 202), (46, 214)], -13.5, 73)):
    n_ = len(o_)  # what they are set in: two blocks, the outer one shallower, plated below, works all round
    prism(FLAT, o_, z_ + 0.9, 3.6, DARK, 0, DARK, foot=True, sides=VOID)
    clad(under(lambda x, y, z_=z_: z_), inset(ccw(o_), 0.4), 9, 7, (), (), None, 0.6, sd, DARK)
    works(ccw(o_), [(1, n_ - 1)] if not o_[0][0] else [(0, n_)], lambda x, y: 3.6, lambda x, y, z_=z_: z_ + 0.4, 12, sd, back=0.0, lift=0.4, rows=2 if o_[0][0] == 0 else 1)
prism(FLAT, [(0, 206), (20, 206), (23, 222), (18, 236), (0, 240)], -42, -18, DARK, 1.0, foot=True)
works([(0, 240.3), (18, 236.3), (23.2, 222), (20.2, 206)][::-1], [(0, 3)], lambda x, y: -19, lambda x, y: -41.5, 13, 72, back=0.0, lift=0.4, rows=2)
for (x, y, z), k in ENGINES:  # yokes round their drums
    y0_ = y - 34 * k * 1.25
    turn([(10.2 * k, 0), (12.6 * k, 0), (12.6 * k, 6 * k), (10.2 * k, 6 * k)], (x, y0_, z), (0, 1, 0), DARK, 12, start=0.0)
for x, z0, z1, y, w in ((31, 2.0, 9.5, 266, 5), (57, 1.0, 8, 228, 4), (13.4, -20, -8, 246, 4.5)):  # and struts that carry them
    prism(FLAT, [(x - w, y - 9), (x + w, y - 9), (x + w, y + 7), (x - w, y + 7)], z0, z1, DARK, 0)
# slanted frames from the tail's spikes down past the engines
for y, x0, x1 in ((236, 25.0, 45.0),):
    path = [(x1 + 1, 7.5), (x1 + 0.5, -9), (x1 - 9, -24), (13, -45.5), (0, -46.5)]
    sweep(path[::-1], 8, 3.0, DARK, 0.9, y, -1)

# ---- guns and fittings on the decks ----------------------------------------------------------------------------------------------------------------
HARD = []
# The guns of the batteries turn (public/js/game/war/gunturrets.js), so they aren't part of her hull: (bone, kit, which of its places).
# A bone is `<hard point>@0`, `@1`, ... for those that fire, or `<hard point>~0`, ... in a battery that only turns along with another's.
TURN = []
WEDGED = ('TURBO_03',)  # it stands between plates and can't turn
HIGHER = {'TURBO_05': 0.7, 'TURBO_14': 0.25}  # without this these couldn't turn at all for what is beside them
LEAD = {'TURBO_05': 'TURBO_06', 'TURBO_07': 'TURBO_08', 'TURBO_09': 'TURBO_10', 'TURBO_11': 'TURBO_10', 'TURBO_12': 'TURBO_10',
        'TURBO_13': 'TURBO_14', 'TURBO_15': 'TURBO_14', 'DRIVER_01': 'DRIVER_02', 'DRIVER_05': 'DRIVER_03', 'DRIVER_06': 'DRIVER_03',
        'LOWER_01': 'TURBO_01', 'LOWER_02': 'TURBO_04', 'LOWER_03': 'TURBO_06', 'LOWER_04': 'TURBO_10', 'LOWER_05': 'TURBO_10', 'LOWER_06': 'TURBO_10',
        'LOWER_07': 'TURBO_14', 'LOWER_08': 'TURBO_14', 'LOWER_09': 'TURBO_08'}


def mount(name, kit_, x, y, f, up=1, k=1.0, lift=0.0, reach=6.0, high=1.3, bow=False, row=(0,)):
    """A battery on a deck (guns of it at `row` along the ship), and the bone over its muzzles, clear of its neighbours, whose x is where they look: aside, or to the bow."""
    e = 0.5
    for d in row:
        v = y + d
        n = Vector((-(f(x + e, v) - f(x - e, v)) / (2 * e), -(f(x, v + e) - f(x, v - e)) / (2 * e), 1)) * up
        place(kit_, (x, v, f(x, v) + up * lift), (up, 0, 0) if bow else (0, up, 0), n, k)
        if kit_ in ('TURRET', 'DRIVER') and name not in WEDGED:
            lead = f'{LEAD[name]}_R~' if name in LEAD else f'{name}_R@'
            TURN.append((lead + str(sum(t[0].startswith(lead) for t in TURN)), kit_, len(PLACES[kit_]) - 1, HIGHER.get(name, 0)))
    z = f(x, y) + up * (lift + high * k)
    HARD.append((name, (x, y - reach * k, z) if bow else (x + reach * k, y, z), up, bow))


ROW = (-4.6, 0, 4.6)
taken = []
for i, (x, y) in enumerate([(24, -192), (31, -148), (33.5, -99), (42, -99), (44, -20), (33, 16), (46, 36), (60, 36)]):
    mount(f'TURBO_{i + 1:02d}', 'TURRET', x, y, bow_top, 1, 0.8, 1.9 if bow_level(x, y) else 0.2, 6, 2.4, row=ROW)
    taken.append((x, y, 7.5))
for i, (x, y) in enumerate([(70, 140), (83, 118), (94.5, 66), (97, 120), (54, 188), (39, 212), (66, 222)]):
    mount(f'TURBO_{i + 9:02d}', 'TURRET', x, y, wing_top, 1, 0.8, wing_level(x, y) + 0.2, 6, 2.4, row=ROW)
    taken.append((x, y, 7.5))
for i, (x, y) in enumerate([(26.5, -242), (38.5, -138), (56.5, 22), (70.5, 72)]):
    if i < 3:
        mount(f'DRIVER_{i + 1:02d}', 'DRIVER', x - 4 if not i else x, y, bow_top, 1, 0.8, 1.9 if bow_level(x, y) else 0.2, 9.4, 1.5, bow=True, row=(0,))
        taken.append((x - 4 if not i else x, y, 7))
for i, (x, y, f, lv, up_) in enumerate([(90, 132, wing_top, 0.2, 3.6), (67, 66, bow_top, 0.2, 1.8), (76.5, 68.5, bow_top, 0.2, 1.8)]):  # each with a clear run ahead
    mount(f'DRIVER_{i + 4:02d}', 'DRIVER', x, y, f, 1, 0.8, lv, 9.4, up_, bow=True, row=(0,))
    taken.append((x, y, 7))
for i, (x, y, f, lv) in enumerate([(54.5, 52, bow_top, 0.2), (72, 152, wing_top, 0.2)]):
    mount(f'MISSILES_{i + 1:02d}', 'TUBES', x, y, f, 1, 0.9, lv, 0, 3.2)
    taken.append((x, y, 7.5))
for i, (x, y, f) in enumerate([(27, -196, bow_low), (44, -60, bow_low), (54, 24, bow_low), (92, 130, wing_low), (96, 100, wing_low), (104, 118, wing_low), (30, 130, b_low), (22, 178, b_low), (28, 74, b_low)]):
    mount(f'LOWER_{i + 1:02d}', 'TURRET', x, y, f, -1, 0.8, 0.2, 6, 4.2 if i in (3, 4) else 2.4, row=ROW)  # those two fire past the rim of the horn
r = random.Random(88)
for x, y, f, lv, a_ in ((76, 128, wing_top, 0, -0.5), (48, 228, wing_top, 0, 0.2)):
    place('CHUTE', (x, y, f(x, y) + lv + 0.1), (math.cos(a_), math.sin(a_), f(x + math.cos(a_), y) - f(x, y)), (0.12, 0, 1), 1.0)
    taken.append((x, y, 5))


def inside(o, x, y):
    c = False
    for (x0, y0), (x1, y1) in zip(o, o[1:] + o[:1]):
        if (y0 > y) != (y1 > y) and x < (x1 - x0) * (y - y0) / (y1 - y0) + x0:
            c = not c
    return c


def groups(f, level, up, *where):
    """Small guns in rows of three or four with a grille or a hatch behind them, only at these places: the plates between stay clear."""
    for i, (x, y, n) in enumerate(where):
        for j in range(n + 1):
            x1, y1 = (x, y + (j - (n - 1) / 2) * 3.9) if j < n else (x - 5.2, y)
            z = f(x1, y1) + up * ((level(x1, y1) if level else 0) + 0.3)
            slope = -(f(x1 + 1, y1) - f(x1, y1)) * up
            if j < n:
                place('GUN', (x1, y1, z), (0, up, 0), (slope, 0, up), 1.05)
            else:
                place('VENT' if i % 2 else 'HATCH', (x1, y1, z), (up, 0, f(x1 + 1, y1) - f(x1, y1) if up > 0 else -(f(x1 + 1, y1) - f(x1, y1))), (slope, 0, up), 0.9)


groups(bow_top, bow_level, 1, (20.5, -262, 3), (31, -176, 3), (38, -118, 3), (51.5, -27, 4), (40, 52, 4))
groups(wing_top, wing_level, 1, (73, 116, 4), (62, 166, 4), (84, 142, 3), (42, 186, 4), (33, 236, 4), (29, 284, 3), (68, 244, 3))
groups(bow_low, None, -1, (24, -240, 3), (37, -132, 4), (50, -28, 3))
groups(wing_low, None, -1, (70, 128, 4), (78, 108, 3), (30, 262, 3))
say('ship', len(SHIP.p), 'triangles;', 'kits', ' '.join(f'{k}:{len(KITS[k].p)}x{len(PLACES[k])}' for k in KITS))


# ---- one half, whole; what can't be seen from anywhere goes ----------------------------------------------------------------------------------------
class Tris:
    """Triangles as arrays: places, what each is, and which one of the drawn triangles (`src`) it is a copy of."""

    def __init__(self, heap, src):
        self.p = np.array(heap.p, np.float64).reshape(-1, 3, 3)
        self.paint, self.kind, self.piece = (np.array(a, int) for a in (heap.paint, heap.kind, heap.piece))
        self.shade, self.fine, self.at = (np.array(a, np.float32) for a in (heap.shade, heap.fine, heap.at))
        self.at = self.at.reshape(-1, 3, 2)
        self.src = src + np.arange(len(self.p))
        self.whole = self.p  # as it was before it was cut at the middle

    def take(self, some):
        t = object.__new__(Tris)
        for k, v in self.__dict__.items():
            setattr(t, k, v[some])
        return t

    def moved(self, m):
        t = self.take(slice(None))
        a = np.array(m)
        t.p = t.whole = t.p @ a[:3, :3].T + a[:3, 3]
        return t


def together(ts):
    t, n = object.__new__(Tris), 0
    ps = []
    for q in ts:
        ps.append(q.piece + n)
        n += int(q.piece.max()) + 1 if len(q.piece) else 0
    for k in ts[0].__dict__:
        setattr(t, k, np.concatenate(ps if k == 'piece' else [getattr(q, k) for q in ts]))
    return t


def halved(t):
    """Cut at the middle: what crosses it is clipped there, so the two halves meet."""
    x = t.p[:, :, 0]
    t = t.take(x.max(1) > 1e-4)
    t.p = t.p.copy()
    t.p[:, :, 0] = np.maximum(t.p[:, :, 0], 0)
    e = np.linalg.norm(np.cross(t.p[:, 1] - t.p[:, 0], t.p[:, 2] - t.p[:, 0]), axis=1)
    q = np.rint(t.p * 2000).astype(np.int64)  # as finely as as_mesh joins corners: no two of one face may fall together, and no face lie twice
    apart = (q != np.roll(q, 1, 1)).any(2).all(1)
    key = np.concatenate([t.piece[:, None], np.sort(q[..., 0] * 1000003 + q[..., 1] * 10007 + q[..., 2], 1)], 1)
    once = np.zeros(len(q), bool)
    once[np.unique(key, axis=0, return_index=True)[1]] = True
    return t.take((e > 1e-7) & apart & once)


# dark floors where one could look straight through the ship: they hang between what lies round them, inside of it
with kit('CAPS'):
    fore = [(39, 92, -4.7), (44, 94, -4.6), (50.5, 98, -2.0), (56, 95, -2.0), (62.5, 96.5, -2.0)]  # the trench's after corner: up from the bow's plate to the wing's
    aft = [(39, 110.5, -4.7), (44, 110.5, 4.6), (50.5, 107, 4.4), (56, 102.5, 3.9), (62.5, 101.5, 3.2)]
    for a, b, c, d in zip(fore, fore[1:], aft[1:], aft):
        piece([[a, b, c], [a, c, d]], DEEP, 0.5, VOID)
    piece([[(11.6, -356.5, 0), (14.4, -356.5, 0), (14.4, -344, 0), (11.6, -344, 0)]], DEEP, 0.5, VOID)  # beside the root of the blade
    piece([[(51.6, -54, 6.2), (53.8, -54, 6.2), (55.3, -34.5, 6.2), (53.4, -34.5, 6.2)]], DEEP, 0.5, VOID)  # behind a great opening in the bow's edge
PLACES['CAPS'] = [Matrix.Identity(4)]

drawn, n_ = [Tris(SHIP, 0)], len(SHIP.p)
for name_ in KITS:
    drawn.append(Tris(KITS[name_], n_))
    n_ += len(KITS[name_].p)
half = together([drawn[0]] + [t.moved(m) for name_, t in zip(KITS, drawn[1:]) for m in PLACES[name_]])
SOURCES = n_
half = halved(half)
say(len(half.p), 'triangles in a half')
FLIP = np.diag((-1.0, 1, 1))
solid = half.take(half.paint != FLARE)
vs = np.concatenate([solid.p, (solid.p @ FLIP)[:, ::-1]]).reshape(-1, 3)
tree = BVHTree.FromPolygons([tuple(v) for v in vs], [(i, i + 1, i + 2) for i in range(0, len(vs), 3)])
RAYS = []
for i in range(64):
    z = 1 - 2 * (i + 0.5) / 64
    RAYS.append(Vector((math.sqrt(1 - z * z) * math.cos(i * 2.399963), math.sqrt(1 - z * z) * math.sin(i * 2.399963), z)))


def seen(p, n, ways=1):
    for d in RAYS:
        if d.dot(n) > 0.04 and tree.ray_cast(p, d)[0] is None:
            ways -= 1
            if not ways:
                return True
    return False


stay = np.ones(len(half.p), bool)
nor = np.cross(half.p[:, 1] - half.p[:, 0], half.p[:, 2] - half.p[:, 0])
size_ = np.linalg.norm(nor, axis=1)
nor /= size_[:, None]
for i in np.flatnonzero((half.kind != VOID) & (half.paint != FLARE)):
    a, b, c = half.p[i]
    n = nor[i]
    m = min(6, 2 + int(math.sqrt(size_[i]) / 2.5))  # the larger the face, the more places on it are tried
    nv = Vector(n)
    stay[i] = any(seen(Vector(a + (b - a) * ((j + 0.33) / m) + (c - a) * ((k + 0.33) / m) + n * 0.01), nv, 5 if half.kind[i] == STRIP else 1) for j in range(m) for k in range(m - j))
# one small plate on the bow, in a deep joint, had lost its walls and stood in a black frame
mid_ = half.p.mean(1)
stay |= (half.kind == STRIP) & (nor[:, 1] < -0.7) & (mid_[:, 0] > 30.3) & (mid_[:, 0] < 33.2) & (mid_[:, 1] > -61) & (mid_[:, 1] < -50) & (mid_[:, 2] > 7)
half = half.take(stay)
say('whole', len(half.p) * 2, 'triangles;', int((~stay).sum()) * 2, 'hidden ones dropped')


def settle(t, near=0.05, off=0.10, rounds=24):
    """Where a face lies in or just off that of another part and looks the same way, the two flicker: the smaller part moves clear by a hair."""
    r, first = random.Random(5), t.p
    for turn_ in range(rounds):
        n = np.cross(t.p[:, 1] - t.p[:, 0], t.p[:, 2] - t.p[:, 0])
        big = np.linalg.norm(n, axis=1)
        n /= big[:, None]
        part = np.bincount(t.piece, big)
        mid = np.full(len(part), np.inf)
        np.minimum.at(mid, t.piece, t.p[:, :, 0].min(1))
        tree_ = BVHTree.FromPolygons([tuple(v) for v in t.p.reshape(-1, 3)], [(i, i + 1, i + 2) for i in range(0, len(t.p) * 3, 3)])
        push, count = {}, 0
        stride = [r.uniform(1, 1 + min(turn_, 8) * 0.25) for _ in part]  # one between two others would go to and fro for ever, were its steps all alike
        for i in np.flatnonzero((t.paint != FLARE) & (big > 0.1)):
            (a, b, c), nv, m = t.p[i], Vector(n[i]), min(9, 3 + int(math.sqrt(big[i])))
            for j, k in ((j, k) for j in range(m) for k in range(m - j)):
                p = Vector(a + (b - a) * ((j + 0.33) / m) + (c - a) * ((k + 0.33) / m))
                q, left = p - nv * near, 2 * near
                for _ in range(6):
                    hit = tree_.ray_cast(q, nv, left)
                    if hit[0] is None:
                        break
                    f, q, left = hit[2], hit[0] + nv * 1e-4, left - hit[3] - 1e-4
                    one_, two = t.piece[i], t.piece[f]
                    if one_ != two and n[f] @ n[i] > 0.995 and t.paint[f] != FLARE and not (t.kind[f] == t.kind[i] == VOID):
                        d = (hit[0] - p).dot(nv)  # how far that one stands out over this one
                        small = min((one_, two), key=lambda q_: (part[q_], q_))
                        d = d if small == two else -d
                        way = 1 if d > 1e-4 or abs(d) <= 1e-4 and turn_ < 3 else -1
                        go = n[i] * way * (off * stride[small] - abs(d))
                        if mid[small] < 0.01:
                            go = go * (0, 1, 1)  # it is cut at the middle, and has to stay there
                        count += 1
                        if np.linalg.norm(go) > np.linalg.norm(push.get(small, (0, 0, 0))):
                            push[small] = go
                    if left <= 0:
                        break
        say('  level with one another:', count, 'places,', len(push), 'parts to move')
        if not push:
            break
        by = np.zeros((len(part), 3))
        for k, go in push.items():
            by[k] = go
        t.p, t.whole = t.p + by[t.piece][:, None], t.whole + by[t.piece][:, None]
    say('  moved by at most', round(float(np.abs(t.p - first).max()), 2))
    return t


loose = half.src < SOURCES - len(KITS['CAPS'].p)  # all but the dark floors, which lie inside of it
done_ = settle(half.take(loose))
half.p, half.whole = half.p.copy(), half.whole.copy()
half.p[loose], half.whole[loose] = done_.p, done_.whole


def as_mesh(t, name, values=('paint', 'shade', 'fine', 'piece')):
    """The triangles as a mesh: corners of one part joined, sharp where it bends, large faces deciding how a corner is lit."""
    key = np.concatenate([np.repeat(t.piece, 3)[:, None], np.rint(t.p.reshape(-1, 3) * 2000).astype(np.int64)], 1)
    _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
    inv = inv.reshape(-1)
    me = bpy.data.meshes.new(name)
    me.vertices.add(len(first))
    me.vertices.foreach_set('co', t.p.reshape(-1, 3)[first].astype(np.float32).ravel())
    me.loops.add(len(inv))
    me.loops.foreach_set('vertex_index', inv.astype(np.int32))
    me.polygons.add(len(t.p))
    me.polygons.foreach_set('loop_start', np.arange(0, len(inv), 3, dtype=np.int32))
    me.update(calc_edges=True)
    assert not me.validate(verbose=True), 'a face was not sound'
    for v in values:
        me.attributes.new(v, 'FLOAT', 'FACE').data.foreach_set('value', np.asarray(getattr(t, v), np.float32))
    me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
    me.set_sharp_from_angle(angle=D(33))
    ob = bpy.data.objects.new(name, me)
    scene.collection.objects.link(ob)
    bpy.ops.object.select_all(action='DESELECT')
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    ob.modifiers.new('n', 'WEIGHTED_NORMAL').keep_sharp = True
    bpy.ops.object.modifier_apply(modifier='n')
    return ob


scene.render.engine = 'CYCLES'
scene.cycles.device = 'CPU'

if os.environ.get('SHAPE_ONLY'):
    a = as_mesh(half.take(half.paint != FLARE), 'half')
    b = bpy.data.objects.new('other', a.data)
    b.matrix_world = Matrix.Diagonal((-1, 1, 1, 1))
    scene.collection.objects.link(b)
    w_ = bpy.data.worlds.new('w')
    scene.world = w_
    w_.use_nodes = True
    w_.node_tree.nodes['Background'].inputs[0].default_value = (0.16, 0.17, 0.2, 1)
    sun = bpy.data.objects.new('s', bpy.data.lights.new('s', 'SUN'))
    sun.data.energy, sun.data.angle = 3.4, 0.02
    sun.rotation_euler = Vector((0.55, -0.45, 0.62)).to_track_quat('Z', 'Y').to_euler()
    scene.collection.objects.link(sun)
    cam = bpy.data.objects.new('c', bpy.data.cameras.new('c'))
    scene.collection.objects.link(cam)
    scene.camera = cam
    cam.data.clip_end = 50000
    mt = bpy.data.materials.new('clay')
    mt.use_nodes = True
    nt = mt.node_tree
    at_ = nt.nodes.new('ShaderNodeAttribute')
    at_.attribute_name = 'paint'
    ramp = nt.nodes.new('ShaderNodeValToRGB')
    ramp.color_ramp.interpolation = 'CONSTANT'
    tones = [(0.26, 0.22, 0.195), (0.45, 0.42, 0.39), (0.09, 0.085, 0.085), (0.03, 0.03, 0.033), (0.13, 0.125, 0.12), (0.08, 0.08, 0.085), (0.16, 0.13, 0.09), (0.9, 0.55, 0.15), (0.6, 0.3, 0.95), (0, 0, 0)]
    e = ramp.color_ramp.elements
    while len(e) > 1:
        e.remove(e[-1])
    e[0].position, e[0].color = 0, (*tones[0], 1)
    for k in range(1, 10):
        e.new((k - 0.5) / 10).color = (*tones[k], 1)
    dv = nt.nodes.new('ShaderNodeMath')
    dv.operation = 'DIVIDE'
    dv.inputs[1].default_value = 10
    nt.links.new(at_.outputs['Fac'], dv.inputs[0])
    nt.links.new(dv.outputs[0], ramp.inputs[0])
    nt.links.new(ramp.outputs[0], nt.nodes['Principled BSDF'].inputs['Base Color'])
    nt.nodes['Principled BSDF'].inputs['Roughness'].default_value = 0.6
    a.data.materials.append(mt)
    scene.view_settings.view_transform = 'Standard'
    scene.cycles.samples = 10
    scene.cycles.use_denoising = True
    scene.render.resolution_x, scene.render.resolution_y = 1920, 1080
    want = os.environ.get('SHAPE_VIEWS', '').split(',') if os.environ.get('SHAPE_VIEWS') else None
    for name, d, dist, at, angle in (
        ('bow3', (0.62, -0.78, 0.42), 1250, (0, 20, 0), 32), ('top', (0, -0.001, 1), 1560, (0, 0, 0), 30), ('stern3', (-0.55, 0.8, 0.42), 1000, (0, 60, 0), 34), ('side', (-1, 0, 0), 1500, (0, 0, 0), 30), ('below', (-0.5, -0.45, -0.75), 1250, (0, 20, 0), 32),
        ('rear', (0.3, 1, 0.12), 760, (0, 200, 0), 30), ('front', (0.25, -1, 0.12), 560, (0, -300, 0), 25), ('block', (-0.6, -0.75, 0.5), 260, (0, 125, 25), 40), ('trench', (-0.45, -0.6, 0.6), 230, (10, 10, 10), 40),
        ('muzzle', (-0.75, -0.75, 0.25), 120, (0, -370, 0), 45), ('bands', (-1, -0.35, 0.25), 200, (0, -120, 0), 45), ('belly', (-0.8, -0.35, -0.55), 300, (0, 120, -25), 40), ('stern', (-0.45, 0.85, 0.05), 300, (10, 260, -10), 45)):
        if want and name not in want:
            continue
        cam.location = Vector(at) + Vector(d).normalized() * dist
        cam.rotation_euler = (0, 0, -math.pi / 2) if name == 'top' else Vector(d).to_track_quat('Z', 'Y').to_euler()
        cam.data.angle = D(angle)
        scene.render.filepath = os.path.join(os.environ['SHAPE_ONLY'], name + '.png')
        bpy.ops.render.render(write_still=True)
    sys.exit()

# ---- what gets a place on the sheet: the ship's own faces, and one of each kit -------------------------------------------------------------------------
HOME = lambda i: np.array((2000.0 + 90 * i, 0, 0))  # where each kit lies while it is painted
MID = {name_: HOME(i) for i, name_ in enumerate(KITS)}
used = np.zeros(SOURCES + 1, bool)
used[half.src] = True
mine = half.take((half.src < len(SHIP.p)) & (half.kind == OWN))
homes = []
for name_, t in zip(KITS, drawn[1:]):
    t = t.take(used[t.src] & (t.kind == OWN))
    t.p = t.p + MID[name_]
    homes.append(t)
# the strip all plates' sides share, and the dark spot
extra = Heap()
heap, keep_ = extra, heap
piece([[(0, 3000, 0), (30, 3000, 0), (30, 3001.4, 0), (0, 3001.4, 0)]], HULL, 0.5)
piece([[(40, 3000, 0), (41, 3000, 0), (41, 3001, 0), (40, 3001, 0)]], DEEP, 0.5)
heap = keep_
extra = Tris(extra, SOURCES)
one = together([mine] + homes + [extra])
say(len(one.p), 'triangles on the sheet;', len(half.p), 'in a half')
ship = as_mesh(one, 'ship')
me = ship.data
# what else stands there and takes light from them: the kits set down, the plates' sides, the other half; and a floor under each kit
rest = half.take(((half.src >= len(SHIP.p)) | (half.kind != OWN)) & (half.paint != FLARE))
far = half.take(half.paint != FLARE)
far = far.moved(np.diag((-1.0, 1, 1, 1)))
far.p = far.p[:, ::-1]
floors = Heap()
heap = floors
for name_ in ('GUN', 'TURRET', 'DRIVER', 'TUBES', 'CHUTE', 'HATCH', 'VENT', 'DOME', 'MAST', 'AERIAL'):
    x = MID[name_][0]
    piece([[(x - 20, -20, -0.02), (x + 20, -20, -0.02), (x + 20, 20, -0.02), (x - 20, 20, -0.02)]], HULL)
for name_ in ('FIN', 'RIBS', 'LOUVRE'):
    x = MID[name_][0]
    piece([[(x + 20, -0.02, -20), (x - 20, -0.02, -20), (x - 20, -0.02, 20), (x + 20, -0.02, 20)]], HULL)
heap = keep_
for t, n in ((rest, 'rest'), (far, 'far'), (Tris(floors, 0), 'floors')):
    as_mesh(t, n, ())

pf, fine = one.paint, one.fine
N_ = np.cross(one.p[:, 1] - one.p[:, 0], one.p[:, 2] - one.p[:, 0])
area = np.linalg.norm(N_, axis=1) / 2
N_ /= 2 * area[:, None]
kitted = one.p[:, :, 0].mean(1) > 1500
ground = np.isin(pf, (DEEP, GOLD, FIRE)) & (one.src < SOURCES)
me.uv_layers.new(name='uv')
bpy.ops.object.select_all(action='DESELECT')
bpy.context.view_layer.objects.active = ship
ship.select_set(True)
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_mode(type='FACE')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=D(40), island_margin=0.0, area_weight=0.0, correct_aspect=True)
bpy.ops.uv.select_all(action='SELECT')
bpy.ops.uv.average_islands_scale()
bpy.ops.object.mode_set(mode='OBJECT')


def uvs():
    a = np.empty(len(me.loops) * 2, dtype=np.float32)
    me.uv_layers.active.data.foreach_get('uv', a)
    return a.reshape(-1, 2)


k = fine * np.where(ground, 0.75, 1.0) * np.where(pf == FLARE, 0.35, 1.0)
# room on the sheet by how much a camera sees of a piece: from above all of it, from below hardly any, nothing of what others hide
SKY = [(d, 1.0 if d.z > 0.15 else 0.55 if d.z > -0.2 else 0.18) for d in RAYS]
most = sum(w * max(0, d.z) for d, w in SKY)
view = np.zeros(len(one.p))
for i in np.flatnonzero(~kitted):
    n_, c_ = Vector(N_[i]), Vector(one.p[i].mean(0) + N_[i] * 0.02)
    view[i] = sum(w * d.dot(n_) for d, w in SKY if d.dot(n_) > 0.04 and tree.ray_cast(c_, d)[0] is None) / most
_, which = np.unique(one.piece, return_inverse=True)
which = which.reshape(-1)
view = (np.bincount(which, view * area) / np.maximum(np.bincount(which, area), 1e-9))[which]
k = k * np.where(kitted, 1.6, 0.42 + 1.05 * np.clip(view, 0, 1))
me.uv_layers.active.data.foreach_set('uv', (uvs() * np.repeat(k, 3)[:, None]).astype(np.float32).ravel())
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.uv.select_all(action='SELECT')
bpy.ops.uv.pack_islands(rotate=True, rotate_method='CARDINAL', scale=True, margin_method='FRACTION', margin=0.00045, shape_method='CONCAVE')
bpy.ops.object.mode_set(mode='OBJECT')
t = uvs().reshape(-1, 3, 2)
flat = 0.5 * np.abs((t[:, 1, 0] - t[:, 0, 0]) * (t[:, 2, 1] - t[:, 0, 1]) - (t[:, 2, 0] - t[:, 0, 0]) * (t[:, 1, 1] - t[:, 0, 1]))
main = ~kitted & (pf == HULL) & (N_[:, 2] > 0.8) & (one.src < SOURCES)
PPU = math.sqrt(flat[main].sum() * SIZE * SIZE / area[main].sum())
for nm_, m_ in (('decks', main), ('other hull', ~kitted & ~main), ('kits', kitted)):
    say(f'  {nm_}: {flat[m_].sum() * 100:.0f}%')
say(f'sheet {flat.sum() * 100:.0f}% used, {PPU:.2f} texels to a unit on top')

# ---- what each texel is -------------------------------------------------------------------------------------------------
scene.render.bake.margin = 3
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
for n in ('paint', 'shade', 'piece'):
    attrs[n] = nodes.new('ShaderNodeAttribute')
    attrs[n].attribute_name = n
soft = nodes.new('ShaderNodeBevel')
soft.samples = 6
soft.inputs['Radius'].default_value = 0.16
flags = bake(attrs['paint'].outputs['Fac'], 1)
full = flags[..., 3] > 0.5
at_ = np.flatnonzero(full.ravel())  # everything below is worked out only where the sheet holds something
only = lambda a: a.reshape(SIZE * SIZE, -1)[at_].copy()
paint_ = np.rint(only(flags)[:, 0]).astype(np.int8)
del flags
pos_ = only(bake(geo.outputs['Position'], 1))[:, :3]
nrm_ = only(bake(geo.outputs['True Normal'], 1))[:, :3]
shade_ = only(bake(attrs['shade'].outputs['Fac'], 1))[:, 0]
occ_ = np.clip(only(bake(ambient(13), 16))[:, 0], 0, 1)
tight_ = np.clip(only(bake(ambient(1.8), 16))[:, 0], 0, 1)
ridge_ = 1 - np.clip(only(bake(ambient(0.3, True), 12))[:, 0], 0, 1)
round_ = only(bake(soft.outputs['Normal'], 12, 'NORMAL'))[:, :3] * 2 - 1
round_[:, 1] *= -1  # rows run down
say('baked', len(at_), 'texels')

# ---- the drawings on the plates: finer panels, hatches, lines; and the works -----------------------------------------------------------------------
Q = 16  # dots to a unit
panels = plating(120, 120, 33, (5.5, 9), (2.6, 3.6), 1.1, 0.13, 0.10, 0.70, 0.13)
tiny = plating(96, 96, 57, (3.0, 5), (1.4, 2.0), 1.6, 0.125, 0.08, 0.74, 0.12)
deep = machinery(72, 72, 5)


def chevron(x, y, half, rise, w, X, Y):
    """The same for a chevron with its point at (x, y), its arms going back `rise` over `half` its width."""
    d = ((Y - y) - np.abs(X - x) * rise / half) * half / math.hypot(half, rise)
    return np.minimum(w - np.abs(d), half - np.abs(X - x))


def stroke(x0, y0, x1, y1, w0, w1, X, Y):
    """How far inside a stroke with slanted ends a place lies; its width goes from w0 to w1."""
    dx, dy = x1 - x0, y1 - y0
    l = math.hypot(dx, dy)
    t = ((X - x0) * dx + (Y - y0) * dy) / l
    d = (X - x0) * dy / l - (Y - y0) * dx / l
    w = np.interp(t / l, (0, 1), (w0, w1))
    return np.minimum.reduce([w - np.abs(d), t - d * 0.8, l - t + d * 0.8])


def marks(X, Y):
    """What is painted on the ship, in a dull teal: two broad chevrons on each half of the bow, two more below, two blades along each horn."""
    upper = np.full(np.shape(X), -9.0)
    for y0 in (-62.5, -45.25):  # where the plates cut them into the fewest pieces
        upper = np.maximum(upper, chevron(39.5, y0, 9.4, 9.0, 3.3, X, Y))
    for x0, y0, x1, y1, w0, w1 in ((110.6, 118, 107.2, 40, 1.6, 2.5), (105.4, 112, 101.8, 54, 1.2, 1.8)):
        upper = np.maximum(upper, stroke(x0, y0, x1, y1, w0, w1, X, Y))
    return upper, np.maximum(chevron(28.5, -179.5, 7.6, 9.5, 2.0, X, Y), chevron(28.5, -168.5, 7.6, 9.5, 2.0, X, Y))


def within(o, X, Y):
    """How far inside an outline a place lies; outside it, less than nothing."""
    far, odd = np.full(np.shape(X), np.inf), np.zeros(np.shape(X), bool)
    for (x0, y0), (x1, y1) in zip(o, np.roll(o, -1, 0)):
        dx, dy = x1 - x0, y1 - y0
        t = np.clip(((X - x0) * dx + (Y - y0) * dy) / max(dx * dx + dy * dy, 1e-9), 0, 1)
        far = np.minimum(far, np.hypot(X - x0 - t * dx, Y - y0 - t * dy))
        if y0 != y1:
            odd ^= ((y0 > Y) != (y1 > Y)) & (X < (x1 - x0) * (Y - y0) / (y1 - y0) + x0)
    return np.where(odd, far, -far)


# each plate was painted by itself: the paint stops short of its edges, and a plate that would get only a sliver has none
SHY = 0.18
INKED = []
for o_, up_ in PLATES:
    gx, gy = np.meshgrid(np.arange(o_[:, 0].min(), o_[:, 0].max(), 0.2), np.arange(o_[:, 1].min(), o_[:, 1].max(), 0.2))
    if not gx.size:
        continue
    room = within(o_, gx, gy) - SHY
    ink = (np.minimum(marks(gx, gy)[0 if up_ else 1], room) > 0).sum()
    if ink * 0.04 > 0.8 and (not up_ or o_[:, 1].mean() > 0 or ink >= 0.25 * (room > 0).sum()):  # on the bow, no less than a quarter of a plate
        INKED.append((o_, up_))
say(len(INKED), 'plates with paint on them')


def painted(pos, nrm, paint, shade, occ, tight, ridge):
    """Colour, light, gloss and height of the ship at these places."""
    X, Y, Z = pos.T
    is_kit, is_strip = X > 1500, Y > 2500
    who = np.where(is_kit, np.floor((X - 1955) / 90), -1)
    lx = np.where(is_kit, X - 2000 - who * 90, X)
    ax, ay, az = np.abs(nrm).T
    side = np.where(az > 0.6, 2, np.where(ax > ay, 0, 1))  # which way it looks: aside, along, up
    off = np.floor(shade * 97) * 1.37
    U = np.where(side == 0, Y, X) + off
    V = np.where(side == 2, Y, Z) + off * 2.3
    U, V = np.where(side == 2, V, U), np.where(side == 2, U, V)  # long panels lie fore and aft
    is_deep, skin = np.isin(paint, (DEEP,)), paint == HULL
    pale = paint == PALE
    close = skin & ~is_kit
    crown = close & (X < 9.6) & (Y < 90) & (nrm[:, 2] > 0.2)  # along the spine smaller panels, or its narrow rails show only a few huge ones
    fine_ = np.where(crown, 1.5, 1.0)
    pick = lambda name: np.where(is_deep, deep.look(name, U / 0.55, V / 0.55), np.where(close, panels.look(name, U * fine_, V * fine_), tiny.look(name, U, V)))
    height, tone, rim, lamp = (pick(n) for n in ('height', 'tone', 'rim', 'lamp'))
    # a fifth of the plates are one plain sheet, and rounded metal carries only rings
    plain_ = (close & (shade * 7.3 % 1 < 0.2)) | is_strip | np.isin(paint, (FIRE, FLARE, GOLD, BAND)) | (np.isin(paint, (METAL, DARK)) & is_kit)
    height, tone, rim = np.where(plain_, height * 0.15, height), np.where(plain_, 1 + (tone - 1) * 0.35, tone), np.where(plain_, rim * 0.1, rim)

    # what is rounded, dark or a rim keeps only faint joints: with every panel drawn it looked like a wall of bricks
    faint = np.where(pale & ~plain_, 0.10, np.where(np.isin(paint, (DARK, NOZZLE, METAL)) & ~plain_, 0.16, 1.0))
    height, tone, rim = height * faint, 1 + (tone - 1) * faint, rim * faint
    # raised seams across the plates, bright along their backs, with a slanted kink in them
    a_, b_ = U / 11.0, V / 7.0
    ca, cb = np.floor(a_), np.floor(b_)
    fa, fb = (a_ - ca) * 11.0, (b_ - cb) * 7.0
    h1, h2, h3 = hash2(ca, cb, 41), hash2(ca, cb, 42), hash2(ca, cb, 43)
    fb = np.where(h3 > 0.5, 7.0 - fb, fb)
    bend = 1.4 + 1.3 * h3
    way = 1.6 + 2.2 * h2 + np.clip(fa - 3.0 - 3.0 * h1, 0, bend)
    slant = (fa > 3.0 + 3.0 * h1) & (fa < 3.0 + 3.0 * h1 + bend)
    away = np.abs(fb - way) * np.where(slant, 0.707, 1.0)
    seam = np.clip((0.13 - away) * PPU + 0.5, 0, 1) * (fa > 0.8) * (fa < 10.2) * (h1 * 5.7 % 1 > 0.45) * (close & ~crown) * ~is_strip
    height = height + 0.07 * seam

    # black and steel: plates of a plain grey, their rims bright, and all that carries them near black
    BASE = np.array([[0.293, 0.288, 0.282], [0.408, 0.404, 0.399], [0.136, 0.134, 0.133], [0.104, 0.103, 0.102], [0.190, 0.188, 0.187], [0.146, 0.145, 0.144], [0.110, 0.109, 0.108], [0.07, 0.065, 0.06], [0.02, 0.015, 0.03], [0, 0, 0]])
    col = BASE[np.clip(paint, 0, 9)]
    # no two plates of one shade, but all near the mean: the seams tell them apart
    s1, s2 = shade * 31.7 % 1, shade * 57.3 % 1
    own = 0.955 + 0.09 * shade
    own = np.where(skin & (s1 < 0.08), own * 0.92, own)
    plate_ = close & ~is_strip
    own = np.where(plate_ & (s1 > 0.94), own * 0.66, np.where(plate_ & (s1 > 0.84), own * 1.09, own))  # a few plates of the black, some of brighter steel
    col = col * own[:, None]
    col = np.where((skin & (s2 < 0.12))[:, None], col * np.array([0.98, 0.995, 1.0]), col)

    # ---- the paint, plate by plate ---------------------------------------------------------------------------------------------------------------
    flat_ = (skin | pale) & ~is_kit & ~is_strip
    mark = np.full(len(X), -9.0)
    if flat_.any():
        over, below = marks(X, Y)
        for o_, up_ in INKED:
            m = np.flatnonzero(flat_ & ((nrm[:, 2] > 0.75) if up_ else (nrm[:, 2] < -0.75)) & (X > o_[:, 0].min()) & (X < o_[:, 0].max()) & (Y > o_[:, 1].min()) & (Y < o_[:, 1].max()))
            if len(m):
                mark[m] = np.maximum(mark[m], np.minimum((over if up_ else below)[m], within(o_, X[m], Y[m]) - SHY))
    fleck = noise(pos, 1.3) * 0.6 + noise(pos, 3.1) * 0.4
    cloud = noise(pos, 0.03) * 0.45 + noise(pos, 0.085) * 0.3 + noise(pos, 0.24) * 0.25
    chipped = np.clip((noise(pos, 0.9) * 0.45 + fleck * 0.55) * 7 - 4.2 + 0.6 * np.clip(rim, 0, 1), 0, 1)
    teal = flat_ * np.clip(mark * PPU, 0, 1) * (1 - 0.25 * chipped)
    col = col * (1 - teal[:, None]) + np.array([0.066, 0.186, 0.188]) * (0.95 + 0.1 * shade[:, None]) * teal[:, None]

    # ---- age: dirt drawn aft, stains, bright worn edges -------------------------------------------------------------------------------------------
    solid_ = ~np.isin(paint, (FIRE, FLARE, GOLD))
    col = np.where((solid_ & ~is_kit & ~is_strip)[:, None], col * np.interp(Y, (-300, -220), (0.93, 1.0))[:, None], col)  # so much of the bow faces the light that it looked paler than the rest
    floor_ = np.isin(who, [list(KITS).index('MACH' + c) for c in 'ABCD'])
    col = np.where(floor_[:, None], col * 1.45, col)  # or the trench is one black band from afar
    wear = np.clip(cloud * 2.4 - 0.75, 0, 1)
    stain = np.clip((noise(pos + 31, 0.12) * 0.6 + noise(pos + 5, 0.6) * 0.4) * 4.2 - 2.3, 0, 1)
    patch = np.clip((noise(pos, 0.33) * 0.55 + fleck * 0.45) * 5.2 - 2.75, 0, 1)
    k = (1 + (tone - 1) * np.where(is_deep, 0.45, 0.55)) * (0.93 + 0.10 * cloud + 0.03 * patch - 0.08 * stain) * (0.95 + 0.10 * fleck)
    edge = np.clip(ridge * 2.4 - 0.25, 0, 1) * solid_ * (0.45 + 0.55 * fleck)
    seams = rim * (0.10 + 0.34 * np.clip(wear + fleck - 0.45, 0, 1))
    k = k * (1 + 0.30 * seam + seams + np.where(skin | pale, 0.26, 0.34) * edge)
    grit = np.clip((1 - tight) * 1.25, 0, 1)
    dim = np.where(is_deep, 0.45, 1.0)  # deep places are dark enough as it is
    col = col * k[:, None] * (1 - 0.50 * dim * (1 - occ))[:, None] * (1 - 0.42 * dim * grit)[:, None]
    streak = np.clip(noise(pos * np.array([1.0, 0.045, 0.5]) + 17, 1.2) * 0.6 + noise(pos * np.array([1.0, 0.06, 0.5]) + 3, 0.5) * 0.4 - 0.50, 0, 1) * 3.2
    streak = np.clip(streak, 0, 1) * (0.45 + 0.55 * wear) * (az > 0.6) * (skin | pale)
    col = col * (1 - 0.145 * streak[:, None])
    drip = np.clip(noise(pos * np.array([1.0, 1.0, 0.07]) + 11, 0.9) * 2.6 - 1.45, 0, 1) * (az < 0.5) * (skin | pale)
    col = col * (1 - 0.12 * drip)[:, None]
    marble = np.clip(noise(pos, 0.5) * 0.5 + noise(pos, 1.5) * 0.5, 0, 1)
    col = np.where(pale[:, None], col * (0.97 + 0.06 * marble)[:, None], col)
    col = np.where(is_strip[:, None], np.where((Y > 3000.85)[:, None], col * 1.12, col * 0.62), col)  # the foot of a plate's side is dark, its lip worn
    spot_ = (Y > 2999) & (X > 38) & (X < 42)  # the dark spot, in a grey that the packed file can hold: another came out green
    col = np.where(spot_[:, None], np.array([2 / 31, 4 / 63, 2 / 31]), col)
    burnt = np.clip((Y - 236) / 60, 0, 1) * (np.abs(Z) < 40) * (nrm[:, 2] < 0.2) * ~is_kit * ~is_strip
    col = col * (1 - 0.30 * burnt * solid_)[:, None]
    col = col * np.where(((nrm[:, 2] < -0.3) & solid_ & ~is_kit)[:, None], 1.08, 1.0)  # little light reaches below

    # ---- light: windows by rows, lamps in the works, the great openings, the drives ----------------------------------------------------------------------
    AMBER, WHITE, RED = np.array([1.0, 0.66, 0.30]), np.array([0.96, 0.93, 0.80]), np.array([0.95, 0.16, 0.10])
    glow = np.zeros_like(col)
    along = np.where(side == 2, np.where(is_kit, X, Y), np.where(side == 0, Y, X))
    across = np.where(side == 2, np.where(is_kit, Y, X), Z)
    pu, pv = 0.36, 0.42
    cell, row = np.floor(along / pu), np.floor(across / pv)
    fu, fv = along / pu - cell, across / pv - row
    pane = (fu > 0.2) & (fu < 0.80) & (fv > 0.22) & (fv < 0.80)
    run = np.floor(along / 2.2)
    rich = np.isin(who, [i for i, n_ in enumerate(KITS) if n_[:4] in ('EDGE', 'MACH')])  # more of them along the flanks and in the trench
    lit = pane & (paint == BAND) & (hash2(cell, row + who * 7, 17) > np.where(rich, 0.50, 0.64) + 0.40 * hash2(run, row, 23))
    hue = hash2(cell, row, 6)
    ink = np.where((hue > 0.80)[:, None], RED, np.where((hue > 0.16)[:, None], WHITE, AMBER))
    col = np.where((lit | (pane & (paint == BAND)))[:, None], col * 0.45, col)
    glow += lit[:, None] * ink * (0.55 + 0.45 * hash2(cell, row, 8))[:, None]
    glow += (teal * 0.075)[:, None] * np.array([0.0, 1.0, 0.98])  # the paint itself shines, only just
    fire = np.clip(noise(pos, 0.42) * 0.6 + noise(pos, 1.1) * 0.4, 0, 1)
    lattice = np.clip(deep.look('tone', U / 0.4, V / 0.4) * 1.3 - 0.55, 0.12, 1)
    gun = (paint == GOLD) & ~is_kit & (Y < -330)  # down the bores: blue-white above, amber below, fading toward the mouth
    rad = np.hypot(X, Z - np.where(Z > 0, UPZ, LOZ))
    well = np.where(ay > 0.7, 0.30 + 0.9 * np.exp(-((rad / 2.6) ** 2)) + 0.5 * np.exp(-(((rad - 4.2) / 0.35) ** 2)), 0.62 * np.clip((Y + np.where(Z > 0, 396, 386)) / 9, 0, 1) ** 1.3 + 0.05)
    glow += ((paint == GOLD) & ~gun)[:, None] * (np.clip(fire * 2.2 - 0.72, 0.05, 0.8) * lattice)[:, None] * np.array([1.0, 0.62, 0.30])
    glow = np.where(gun[:, None], np.where((Z > 0)[:, None], np.array([0.62, 0.84, 1.0]), np.array([1.0, 0.60, 0.20])) * well[:, None], glow)
    # the engines' own violet: white-hot at the middle of the disc, and what it lights of the nozzle
    VIOLET, CORE = np.array([0.52, 0.34, 0.86]), np.array([1.0, 0.96, 1.0])
    e_ = who == list(KITS).index('ENGINE')
    turn_ = np.where(is_kit, np.arctan2(Z, lx), np.arctan2(Z - RZ, X))
    rad = np.where(e_, np.hypot(lx, Z) / 6.9, np.hypot(X, Z - RZ) / (RR * 0.47))
    rays = np.clip(noise(np.stack([np.cos(turn_) * 5, np.sin(turn_) * 5, rad * 0.8], -1) + 60, 1.0) * 2.4 - 0.75, 0, 1)
    ring = np.exp(-((rad - 0.80) / 0.055) ** 2)
    heat = np.clip(np.exp(-((rad / 0.24) ** 2)) + 0.55 * rays * np.clip(1 - rad / 0.85, 0, 1) ** 0.7 + 0.95 * ring, 0, 1)
    glow = np.where((paint == FIRE)[:, None], (VIOLET * (0.55 + 0.35 * rays[:, None])) * (1 - heat[:, None]) + CORE * heat[:, None], glow)
    inner = e_ & (paint == NOZZLE) & (np.hypot(lx, Z) < 7.35) & (Y > -4.5)
    glow += (inner * np.clip(1.0 - (Y + 4) / 4.5, 0, 1) * 0.6)[:, None] * VIOLET
    disc = np.abs(nrm[:, 1]) > 0.9
    rad = np.hypot(lx, Z)
    streaks = np.clip(noise(np.stack([np.cos(turn_) * 6, np.sin(turn_) * 6, Y * 0.06], -1) + 40, 1.0) * 0.6 + noise(np.stack([np.cos(turn_) * 13, np.sin(turn_) * 13, Y * 0.09], -1) + 20, 1.0) * 0.4, 0, 1)
    streaks = np.clip(streaks * 3.2 - 1.0, 0.10, 1.15)
    plume = np.clip(1 - (Y + 0.6) / 46, 0, 1) ** 1.9 * 0.62 * streaks + 0.30 * np.exp(-np.clip(Y + 0.4, 0, None) / 1.1)
    f_ = who == list(KITS).index('FLARE')
    glow = np.where((f_ & (paint == FLARE))[:, None], np.where(disc, np.clip(1 - rad / 12.5, 0, 1) ** 2 * 0.55, plume)[:, None] * np.array([0.66, 0.46, 1.0]), glow)
    for name_, ink_ in (('IONLIGHT', (0.55, 0.78, 1.0)), ('SLUGLIGHT', (1.0, 0.56, 0.18))):
        f_ = (who == list(KITS).index(name_)) & (paint == FLARE)
        glow = np.where(f_[:, None], np.where(disc, np.clip(1 - rad / 17, 0, 1) ** 1.7 * 0.58, np.clip(1 - (6 - Y) / 32, 0, 1) ** 1.6 * 0.32)[:, None] * np.array(ink_), glow)
    SHINE = np.array([0.12, 0.15, 0.12, 0.05, 0.22, 0.20, 0.12, 0, 0, 0])
    gloss = SHINE[np.clip(paint, 0, 9)] * (0.5 + 0.8 * cloud + 0.4 * patch - 0.35 * stain) * np.clip(tone, 0.5, 1.15) * (1 - 0.6 * grit) * (1 - 0.4 * streak) + 0.10 * edge * solid_
    return col, glow, gloss, height + 0.010 * fleck, close & (nrm[:, 2] > 0.75)


# ---- back on the sheet ------------------------------------------------------------------------------------------------------
def sheet(v):
    v = np.asarray(v, np.float32).reshape(len(at_), -1)
    a = np.zeros((SIZE * SIZE, v.shape[1]), np.float32)
    a[at_] = v
    return a.reshape(SIZE, SIZE, -1)


def spread(a, times=5):
    """Colours run on past the edge of each piece, so nothing dark creeps in when it is seen from far off."""
    have = full.copy()
    for _ in range(times):
        for ax, s in ((0, 1), (0, -1), (1, 1), (1, -1)):
            new = np.roll(have, s, ax) & ~have
            a[new] = np.roll(a, s, ax)[new]
            have |= new
    return a


same = full & np.roll(full, 1, 0) & np.roll(full, -1, 0) & np.roll(full, 1, 1) & np.roll(full, -1, 1)
ps = sheet(pos_)
step = [np.where(same[..., None], (np.roll(ps, -1, a) - np.roll(ps, 1, a)) * 0.5, 0).reshape(-1, 3)[at_] for a in (1, 0)]
step = [np.where(np.linalg.norm(s, axis=1, keepdims=True) > 4 / PPU, 0, s) for s in step]
del ps
col, glow, gloss, height, bare = np.empty((len(at_), 3), np.float32), np.empty((len(at_), 3), np.float32), np.empty(len(at_), np.float32), np.empty(len(at_), np.float32), np.empty(len(at_), bool)
for i in range(0, len(at_), 1 << 19):  # a part at a time: the whole sheet at once wants more memory than there is
    c = slice(i, i + (1 << 19))
    what = nrm_[c], paint_[c], shade_[c], occ_[c], tight_[c], ridge_[c]
    # the colours are the mean of places within each texel, or every painted edge would be a staircase
    many = [painted(pos_[c] + step[0][c] * a + step[1][c] * b, *what) for a, b in ((-0.25, -0.12), (0.25, 0.12), (0.12, -0.25), (-0.12, 0.25))]
    col[c], glow[c], gloss[c], height[c] = (sum(m[j] for m in many) / 4 for j in range(4))
    bare[c] = many[0][4]
hs = sheet(height)[..., 0]
dx = np.where(same, (np.roll(hs, -1, 1) - np.roll(hs, 1, 1)) * 0.5 * PPU, 0).ravel()[at_]
dy = np.where(same, (np.roll(hs, -1, 0) - np.roll(hs, 1, 0)) * 0.5 * PPU, 0).ravel()[at_]
round_ = np.where(round_[:, 2:] > 0.2, round_, np.array([0, 0, 1.0], np.float32))
n = np.stack([-dx + round_[:, 0], -dy + round_[:, 1], np.maximum(round_[:, 2], 0.2)], -1)
n = np.where(np.isin(paint_, (FIRE, FLARE))[:, None], np.array([0, 0, 1.0]), n)
n /= np.linalg.norm(n, axis=-1, keepdims=True)
say('colour', [round(float(c), 3) for c in col[paint_ != FLARE].mean(0)], 'on the decks', [round(float(c), 3) for c in col[bare].mean(0)])

save_dds(NAME, spread(sheet(np.concatenate([col, np.zeros((len(col), 1), np.float32)], -1))))
norm_ = sheet(np.concatenate([n * 0.5 + 0.5, gloss[:, None]], -1))
norm_[~full] = (0.5, 0.5, 1, 0)
save_dds(NAME + '_B', spread(norm_), True)
del norm_
# at half the size: each texel only from what the ship uses of it, or the light of thin pieces frays at their edges
light, use = sheet(glow), full[..., None].astype(np.float32)
bright = light.max(-1)
half_light, use = coral.halve(light * use), coral.halve(use)
full = use[..., 0] > 0
save_png(NAME + '_L', spread(half_light / np.maximum(use, 1e-3), 3))

# ---- the model file: every triangle finds its place on the sheet ---------------------------------------------------------------------------------------
own_uv = np.zeros((SOURCES + len(extra.p), 3, 2), np.float32)
own_uv[one.src] = uvs().reshape(-1, 3, 2)
uv = own_uv[half.src].copy()
strip = own_uv[SOURCES]  # (0, 0), (1, 0), (1, 1) of the strip; what a plate's side takes of it
w = half.at.astype(np.float64)
m = half.kind == STRIP
uv[m] = strip[0] + (strip[1] - strip[0]) * w[m][..., :1] + (strip[2] - strip[1]) * (0.06 + 0.88 * w[m][..., 1:])
spot = own_uv[SOURCES + 2]
uv[half.kind == VOID] = spot.mean(0) + (spot - spot.mean(0)) * 0.4
# a kit that crosses the middle was cut there: its corners moved along the triangle, and so does what they show
m = np.flatnonzero((half.src >= len(SHIP.p)) & (half.kind == OWN) & (np.abs(half.p - half.whole).max((1, 2)) > 1e-6))
a, e1, e2 = half.whole[m, 0], half.whole[m, 1] - half.whole[m, 0], half.whole[m, 2] - half.whole[m, 0]
d11, d12, d22 = (e1 * e1).sum(1), (e1 * e2).sum(1), (e2 * e2).sum(1)
old = uv[m].copy()
for j in range(3):
    q = half.p[m, j] - a
    q1, q2 = (q * e1).sum(1), (q * e2).sum(1)
    det = np.maximum(d11 * d22 - d12 * d12, 1e-12)
    s_, t_ = np.clip((d22 * q1 - d12 * q2) / det, 0, 1), np.clip((d11 * q2 - d12 * q1) / det, 0, 1)
    uv[m, j] = old[:, 0] + (old[:, 1] - old[:, 0]) * s_[:, None] + (old[:, 2] - old[:, 0]) * t_[:, None]
model = as_mesh(half, 'model', ()).data
model.uv_layers.new(name='uv').data.foreach_set('uv', uv.astype(np.float32).ravel())
rows, idx = corners(model, np.ones(len(half.p), bool))
bad = ~np.isfinite(rows)
rows[bad] = 0
rows[:, :3] *= UP


def both(some, rows=rows, idx=idx):
    """These faces on both sides of the ship, as coral.meshes_of wants them."""
    q = idx[some]
    flip_ = rows.copy()
    for c in (0, 3, 8, 11):
        flip_[:, c] *= -1
    r = np.concatenate([rows, flip_])
    return np.concatenate([q, q[:, [0, 2, 1]] + len(rows)]), (r[:, :3], r[:, 3:6], r[:, 8:11], r[:, 11:14], r[:, 6:8])


t = uv * (SIZE, -SIZE) + (0, SIZE)
lo_, hi_ = np.clip(np.floor(t.min(1)).astype(int), 0, SIZE - 1), np.ceil(t.max(1)).astype(int) + 1
painted_ = (light[..., 1] > 0.03) & (light[..., 0] < 0.25 * light[..., 1])  # the teal
glows = np.array([(bright[b:d, a:c] > 0.2).any() or painted_[b:d, a:c].any() for (a, b), (c, d) in zip(lo_, hi_)]) & (half.kind == OWN) | (half.paint == FLARE)

# the lights lie a little off the hull. Where another plate is close above, only half as high as that one, or they would shine through it
LIFT = 1.2
rise = np.full(len(half.p), LIFT)
cover = BVHTree.FromPolygons([tuple(v) for v in half.p.reshape(-1, 3)], [(i, i + 1, i + 2) for i in range(0, len(half.p) * 3, 3)])
face_n = np.cross(half.p[:, 1] - half.p[:, 0], half.p[:, 2] - half.p[:, 0])
face_a = np.linalg.norm(face_n, axis=1)
face_n /= np.maximum(face_a, 1e-12)[:, None]
for i in np.flatnonzero(glows & (half.paint != FLARE)):
    (a, b, c), nv, m = half.p[i], Vector(face_n[i]), min(14, 5 + int(2 * math.sqrt(face_a[i])))
    for j, k in ((j, k) for j in range(m) for k in range(m - j)):
        p = Vector(a + (b - a) * ((j + 0.33) / m) + (c - a) * ((k + 0.33) / m))
        q, top = p + nv * 0.01, (LIFT + 0.5) / UP
        for _ in range(4):
            hit = cover.ray_cast(q, nv, top - (q - p).dot(nv))
            if hit[0] is None:
                break
            if face_n[hit[2]] @ face_n[i] > 0.97:
                rise[i] = min(rise[i], (hit[0] - p).dot(nv) * UP / 2)
                break
            q = hit[0] + nv * 1e-4
low_ = np.flatnonzero(rise < LIFT)
say(len(low_) * 2, 'lights lowered under what covers them, the lowest to', round(float(rise.min()), 2))
under = rows[idx[low_]].reshape(-1, rows.shape[1])
under[:, :3] += under[:, 3:6] * np.repeat(rise[low_] - LIFT, 3)[:, None]
lamp_idx = idx.copy()
lamp_idx[low_] = len(rows) + np.arange(len(low_) * 3).reshape(-1, 3)
lamp_rows = np.concatenate([rows, under])

BONES = [(n, 0 if i else -1, Matrix.Identity(4)) for i, n in enumerate(('Root', 'Hull', 'Collision', 'Lights', 'Shield'))]


def frame(ahead, up):
    """A bone's turn: the game fires along a bone's own x and centres the arc on it, its z away from the deck."""
    x, z = Vector(ahead), Vector((0, 0, up))
    return Matrix((x, z.cross(x), z)).transposed().to_4x4()


BOW_ = (0, -1, 0)
bone = lambda name, at, up=1, ahead=(1, 0, 0): BONES.append((name, 0, Matrix.Translation(Vector(at) * UP) @ frame(ahead, up)))
bone('CANNON_UPPER', (0, -426, UPZ), 1, BOW_)
bone('CANNON_LOWER', (0, -414, LOZ), 1, BOW_)
for name, (x, y, z), up, bow in HARD:
    bone(name + '_R', (x, y, z), up, BOW_ if bow else (1, 0, 0))
    bone(name + '_L', (-x, y, z), up, BOW_ if bow else (-1, 0, 0))
for s, sx in (('R', 1), ('L', -1)):
    bone('HP_SHIELD_' + s, (sx * 21.8, 161, 38.5), 1, (sx, 0, 0))
    bone('BAY_FORE_' + s, (sx * 41, 98, -7.2), 1, (sx, 0, 0))
    bone('BAY_AFT_' + s, (sx * 41, 158, -7.2), 1, (sx, 0, 0))
    x, y = LIT[2][0] + 3.2, LIT[2][1]  # just outside the great opening in the horn's edge
    bone('BAY_WING_' + s, (sx * x, y, (wing_top(x, y) + wing_low(x, y)) / 2), 1, (sx, 0, 0))
    for i, ((x, y, z), k) in enumerate(ENGINES):
        bone(f'HP_ENGINE_{i + 1:02d}_{s}', (sx * x, y, z), 1, (0, 1, 0))
bone('HP_REACTOR', (0, 270, RZ + RR))
bone('HP_TRACTOR', (0, 82, kz(0, 82) - 3.5), -1, BOW_)
bone('HP_BRIDGE', (0, 111, 47), 1, BOW_)


BREECH = {'TURRET': (0, -1.1, 0.56), 'DRIVER': (0, 2.0, 1.5)}  # where the barrels of each kind lift
drawn_of = dict(zip(KITS, drawn[1:]))
turning = np.zeros(len(half.p), bool)  # the faces of those that turn


def of_a_gun(name):
    """A gun's housing, and its barrels from where they lift: one shape for all of its kind."""
    t = drawn_of[name]
    low = np.full(t.piece.max() + 1, np.inf)
    np.minimum.at(low, t.piece, t.p[..., 2].min(1))
    foot = low[t.piece] < -0.5  # its housing is let into the deck
    up = np.cross(t.p[:, 1] - t.p[:, 0], t.p[:, 2] - t.p[:, 0])[:, 2] > 0
    got = []
    for some, at in ((foot & (used[t.src] | up), (0, 0, 0)), (~foot, BREECH[name])):
        q = t.take(some)
        q.p = q.p - np.array(at)
        q.p[..., 2][q.p[..., 2] < -0.7] = -2.0  # its foot goes deeper into the deck, that nothing shows under it as it turns
        uv_ = own_uv[q.src].copy()
        hid = ~used[q.src]  # what nobody saw while the barrels lay on it has no place on the sheet
        uv_[hid] = spot.mean(0) + (spot - spot.mean(0)) * 0.4
        c = as_mesh(q, name.lower(), ()).data
        c.uv_layers.new(name='uv').data.foreach_set('uv', uv_.astype(np.float32).ravel())
        r, i = corners(c, np.ones(len(q.p), bool))
        r[~np.isfinite(r)] = 0
        got.append((i, (r[:, :3], r[:, 3:6], r[:, 8:11], r[:, 11:14], r[:, 6:8])))
        say('  of a', name, len(q.p), 'triangles,', int(hid.sum()), 'hidden at rest; strip', int((q.kind == STRIP).sum()))
    return got


def stood(name, m):
    """The place `m` of a gun as it was settled (settle) among what lies round it; its faces are marked as turning."""
    t = drawn_of[name].moved(m)
    mine = np.flatnonzero(np.isin(half.src, t.src))
    off = half.p[mine] - t.p[half.src[mine] - t.src[0]]
    near = np.abs(off).max((1, 2)) < 1.0
    turning[mine[near]] = True
    by = np.median(off[near].reshape(-1, 3), 0) if near.any() else np.zeros(3)
    return Matrix.Translation(by) @ m, float(np.abs(by).max())


stands, most = [], 0
for name, kind, i, more in TURN:
    m_, by = stood(kind, PLACES[kind][i])
    most = max(most, by)
    stands.append((name, kind, Matrix.Translation(m_.col[2].to_3d().normalized() * more) @ m_))


def plain(fn):
    bm = bmesh.new()
    fn(bm)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    c = bpy.data.meshes.new('c')
    bm.to_mesh(c)
    bm.free()
    c.uv_layers.new(name='uv')
    r, i = corners(c, np.ones(len(c.polygons), bool))
    r[~np.isfinite(r)] = 0
    return i, (r[:, :3] * UP, r[:, 3:6], r[:, 8:11], r[:, 11:14], r[:, 6:8])


def hull_shape(bm):
    """The hull in short (never drawn): the bow's plates, the cannons' housing, wings, block, keel, engines, without their fittings."""
    def lump(rings):
        vs = [[bm.verts.new(p) for p in r] for r in rings]
        m = len(rings[0])
        for a, b in zip(vs, vs[1:]):
            for i in range(m):
                bm.faces.new((a[i], a[(i + 1) % m], b[(i + 1) % m], b[i]))
        bm.faces.new(vs[0])
        bm.faces.new(list(reversed(vs[-1])))

    lump([[(-SW, y, keel(y) + 3), (-SW, y, roof(y) - 2), (-SX, y, roof(y) + 1), (SX, y, roof(y) + 1), (SW, y, roof(y) - 2), (SW, y, keel(y) + 3), (SX, y, keel(y)), (-SX, y, keel(y))] for y in (Y0, -120, 0, 90)])
    for z, y in ((UPZ, -404), (LOZ, -394)):
        lump([[(9.0 * math.cos(a), v, z + 9.0 * math.sin(a)) for a in np.linspace(0, 2 * math.pi, 9)[:-1]] for v in (y, Y0)])
    lump([[(-w, y, -2.2), (-w, y, 1.4), (w, y, 1.4), (w, y, -2.2)] for y, w in ((-450, 0.6), (-370, 13.2), (-300, 13.2))])
    for s in (1, -1):
        for o, f, g in ((BOW, bow_top, bow_low), (WING, wing_top, wing_low), (BELLY, b_top, b_low)):
            lump([[(s * x, y, h(x, y) + d) for x, y in o] for h, d in ((g, -0.6), (f, 0.6))])
        for (x, y, z), k in ENGINES:
            lump([[(s * x + 10.4 * k * math.cos(a), v, z + 10.4 * k * math.sin(a)) for a in np.linspace(0, 2 * math.pi, 11)[:-1]] for v in (y - 60 * k, y)])
    lump([[(x, y, z) for x, y in [(-x, y) for x, y in P_ROOT[1:9]][::-1] + P_ROOT[1:9]] for z in (12, 31)])
    lump([[(x, y, z) for x, y in [(-x, y) for x, y in STEP1[1:7]][::-1] + STEP1[1:7]] for z in (31, 42)])
    lump([[(x, y, z) for x, y in ((-49, 151), (49, 151), (49, 171), (-49, 171))] for z in (14, 35)])
    lump([[(x, y, z) for x, y in ((-6, 110), (6, 110), (6, 135), (-6, 135))] for z in (41, 50)])
    lump([[(x, y, kz(0, y) if low_ else BZ) for x, y in ((-15, 40), (15, 40), (15, 180), (-15, 180))] for low_ in (1, 0)])
    lump([[(RR * math.cos(a), v, RZ + RR * math.sin(a)) for a in np.linspace(0, 2 * math.pi, 13)[:-1]] for v in (200, RY + 10)])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)


skin = material('MeshBumpColorize.fx', [
    ('Emissive', (0.0, 0.0, 0.0, 0.0)), ('Diffuse', (1.0, 1.0, 1.0, 0.0)), ('Specular', (1.0, 1.0, 1.0, 0.0)), ('Shininess', 32.0),
    ('Colorization', (1.0, 1.0, 1.0, 1.0)), ('UVOffset', (0.0, 0.0, 0.0, 0.0)), ('BaseTexture', NAME + '.DDS'), ('NormalTexture', NAME + '_B.DDS')])
lamps = material('MeshAdditive.fx', [('BaseTexture', NAME + '_L.PNG'), ('UVScrollRate', (0.0, 0.0, 0.0, 0.0)), ('Color', (1.0, 1.0, 1.0, 0.0))])
meshes = [(1, m_) for m_ in coral.meshes_of('Hull', skin, *both((half.paint != FLARE) & ~turning))]
meshes += [(3, m_) for m_ in coral.meshes_of('Lights', lamps, *both(glows & ~turning, lamp_rows, lamp_idx), lift=LIFT)]
bubble = lambda bm: bmesh.ops.create_icosphere(bm, subdivisions=4, radius=1, matrix=Matrix.Translation((0, -20, -2)) @ Matrix.Diagonal((130, 446, 66, 1)))
body = plain(hull_shape)
# what shots and ships run into: the hull as it is drawn, without the guns that turn and the engines' flares
hits = hitshape.fitted(half.p[(half.paint != FLARE) & ~turning] * UP, 18000)
hits = hitshape.as_mesh(np.concatenate([hits, hits[:, ::-1] * (-1, 1, 1)]))
say(len(hits[0]), 'faces for shots to run into')
meshes += [(2, m_) for m_ in coral.meshes_of('Collision', material('MeshCollision.fx', [('Color', (0.0, 0.0, 1.0, 0.5))]), *hits, hidden=True, collision=True)]
meshes += [
           # never drawn: that there is one tells the game the hull may shade itself (model.js), as the mod's ships do
           (1, coral.meshes_of('Shadow', material('MeshShadowVolume.fx', [('DebugColor', (0.0, 1.0, 1.0, 1.0))]), *body)[0]),
           (4, coral.meshes_of('Shield', material('MeshShield.fx', [
               ('Color', (0.42, 0.22, 0.62, 1.0)), ('EdgeBrightness', 0.5), ('BaseUVScale', 20.0), ('WaveUVScale', 1.0), ('DistortUVScale', 1.0),
               ('BaseUVScrollRate', 1.0), ('WaveUVScrollRate', 1.0), ('DistortUVScrollRate', 1.0),
               ('BaseTexture', 'None'), ('WaveTexture', 'None'), ('DistortionTexture', 'None')]), *plain(bubble), hidden=True)[0])]
guns = {n: [coral.meshes_of(part, skin, *shape_)[0] for part, shape_ in zip(('Turret', 'Barrels'), of_a_gun(n))] for n in BREECH}
flip = Matrix.Diagonal((-1, 1, 1, 1))
for name, kind, m_ in stands:
    for n, q in ((name, m_), (name.replace('_R', '_L'), flip @ m_ @ flip)):
        BONES.append((n, 0, Matrix.Scale(UP, 4) @ q))
        BONES.append((n + 'B', len(BONES) - 1, Matrix.Translation(BREECH[kind])))
        meshes += [(len(BONES) - 2, guns[kind][0]), (len(BONES) - 1, guns[kind][1])]
say(2 * len(TURN), 'guns that turn; settled by at most', round(most, 3), '; their lights', int((glows & turning).sum()))
joins = chunk(0x601, mini(1, struct.pack('<I', len(meshes))) + mini(4, struct.pack('<I', 0)))
for i, (b, _) in enumerate(meshes):
    joins += chunk(0x602, mini(2, struct.pack('<I', i)) + mini(3, struct.pack('<I', b)))
data = chunk(0x200, chunk(0x201, struct.pack('<I', len(BONES)) + b'\0' * 124) + b''.join(bone_chunk(n, p, [list(r) for r in m_[:3]]) for n, p, m_ in BONES), True)
data += b''.join(m_ for _, m_ in meshes) + chunk(0x600, joins, True)
with open(os.path.join(OUT, NAME + '.ALO'), 'wb') as f:
    f.write(data)
say(NAME + '.ALO', len(data) // 1024, 'KB; bones', ' '.join(b[0] for b in BONES[5:]))
