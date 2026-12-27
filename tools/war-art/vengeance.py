# Galactic War fork (GPL-3.0-or-later): the Vengeance, a black-armoured Star Dreadnaught, modelled and painted from nothing.
#
#   blender -b --factory-startup -t 6 --python tools/war-art/vengeance.py
#
# Writes public/war-art/WAR_VENGEANCE.ALO (the game's model format, which public/js/alo.js reads) and its textures. No game or
# mod data goes in: the shapes are the numbers below. The bow is at -Y, up is +Z, one unit is one of the game's.
#
# She is twelve Star Destroyers long. One drawing of the whole of her on one sheet would leave less than a texel to a unit, so her
# sheet is a kit instead: tiles of armour, of dark plates and of machinery, long strips for whatever has an edge (walls, brims, slots
# with windows, ribs, nozzles), and a few discs. Broad faces are cut into cells, each with a tile of its own, turned about at random,
# and a wall takes its strip from foot to lip, dark below and worn above. That gives 2.2 texels to a unit everywhere.
# Half the ship (x >= 0) is built and stands there twice; the machinery in her trench and round the middle engine is built whole, so that
# no two sides of it are alike.
#
# Her guns turn (public/js/game/war/gunturrets.js): bones of their own, with one shape that all of a kind share. Whenever the model was
# built again, run node tools/war-art/turret_clearance.mjs, which works out how far each may turn, and node tools/test-war-turrets.mjs.
#
# Her card is cards.py's card(cut(...), 1.4, 0.6) of a picture taken from 60 degrees to port of the bow and 48 up.
#
# SHAPE_ONLY=<folder> renders the bare shape there and stops (SHAPE_CAMS=<json> gives it more views, SHAPE_VIEWS=<names> fewer);
# SHIP_OUT=<folder> writes the files there; SHEET=<n> a smaller sheet; MODEL_ONLY=1 leaves the textures as they are.
import ast, json, math, os, random, struct, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.dont_write_bytecode = True  # Blender's Python would leave a __pycache__ here
import bpy, bmesh
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree
import coral
from coral import bone_chunk, chunk, material, mini, save_dds, save_png, text

NAME = 'WAR_VENGEANCE'
FULL = 4096  # the sheet the places below are given on
SIZE = int(os.environ.get('SHEET', FULL))
OUT = coral.OUT
D = math.radians
random.seed(1031)
say = lambda *a: print('SHIP', *a, flush=True)


def borrow(file, *names):
    """Functions of another ship's script by name, without running the script (it would build that ship)."""
    tree = ast.parse(open(os.path.join(HERE, file), encoding='utf-8').read())
    want = [n for n in tree.body if getattr(n, 'name', None) in names]
    assert len(want) == len(names), (file, names)
    exec(compile(ast.Module(want, []), file, 'exec'), globals())


borrow('dark_reaper.py', 'corners', 'geometry', 'mesh')
borrow('tf_carrier.py', 'inset', 'ring_way')

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

# ---- the sheet: where each drawing lies --------------------------------------------------------------------------------------
PX = 2.2  # texels to a unit
CELL = (440.0, 200.0)  # what a tile covers, in units; it runs on past that on every side, for the smaller copies of the sheet
TW, TH = 1024, 512
PADX, PADY = (TW - CELL[0] * PX) / 2, (TH - CELL[1] * PX) / 2
row = lambda y, xs: [(x, y, TW, TH) for x in xs]
ALL = (0, 1024, 2048, 3072)
TILES = {
    'armour': row(0, ALL),
    'pale': row(512, ALL),  # the same, for what lies uppermost
    'dark': row(1024, ALL),
    'deep': row(1536, ALL) + row(3584, (3072,)),
    'under': row(2048, (0, 1024)),
    'metal': row(2048, (2048, 3072)),
    'roof': row(3584, (2048,)),
}
STRIPS, y_ = {}, 2560
for n_, h_ in (('edge', 64), ('wall', 96), ('slot', 144), ('block', 128), ('works', 112), ('rib', 80), ('nozzle', 112), ('inner', 96), ('lip', 48), ('glass', 48), ('metal_', 96)):
    STRIPS[n_] = (y_, h_)
    y_ += h_
assert y_ == 3584
DISCS = {'fire': (0, 3584, 512), 'flare': (512, 3584, 512), 'hatch': (1024, 3584, 512), 'gunmetal': (1536, 3584, 512)}
KINDS = list(TILES) + list(STRIPS) + list(DISCS)
KIND = {k: i for i, k in enumerate(KINDS)}

parts, flares = [], []
lone = []  # what stands once, and isn't doubled
once = False  # whether what is being built goes there


class Part:
    """A piece being built, face by face, each with the drawing it takes. Faces are given turning left as seen from outside."""

    def __init__(self, along=(0, 1, 0)):
        self.bm = bmesh.new()
        self.uv = self.bm.loops.layers.uv.new('uv')
        self.kind = self.bm.faces.layers.int.new('kind')
        self.along = Vector(along).normalized()
        self.free = []  # faces that still want a tile

    def v(self, p):
        return self.bm.verts.new([float(c) for c in p])

    def tile(self, vs, kind):
        f = self.bm.faces.new(vs)
        f[self.kind] = KIND[kind]
        self.free.append(f)
        return f

    def strip(self, vs, kind, at):
        """A face of a strip: for each corner how far along it lies, in units of the strip's own drawing, and how high from 0 to 1."""
        f = self.bm.faces.new(vs)
        f[self.kind] = KIND[kind]
        y0, h = STRIPS[kind]
        for l, (s, t) in zip(f.loops, at):
            l[self.uv].uv = (s * PX / FULL, 1 - (y0 + 3 + (1 - t) * (h - 6)) / FULL)
        return f

    def disc(self, vs, kind, at):
        f = self.bm.faces.new(vs)
        f[self.kind] = KIND[kind]
        x0, y0, w = DISCS[kind]
        for l, (a, b) in zip(f.loops, at):
            l[self.uv].uv = ((x0 + w / 2 + a * (w / 2 - 6)) / FULL, 1 - (y0 + w / 2 - b * (w / 2 - 6)) / FULL)
        return f

    def axes(self, f):
        n = f.normal
        if abs(n.z) > 0.55:
            u = (self.along - n * self.along.dot(n)).normalized()
        else:
            u = Vector((0, 0, 1)).cross(n).normalized()
        return u, n.cross(u)

    def lay(self, f, u, v, s0, t0, kind, q):
        """The tile for one cell, its corner at s0, t0: which of them and which way round is chance."""
        x0, y0, _, _ = q.choice(TILES[kind])
        fu, fv = q.random() < 0.5, q.random() < 0.5
        for l in f.loops:
            s, t = l.vert.co.dot(u) - s0, l.vert.co.dot(v) - t0
            s, t = (CELL[0] - s if fu else s), (CELL[1] - t if fv else t)
            l[self.uv].uv = ((x0 + PADX + s * PX) / FULL, 1 - (y0 + PADY + t * PX) / FULL)

    def cells(self, f):
        """A broad face is cut into cells, the rows out of step with each other."""
        kind = KINDS[f[self.kind]]
        u, v = self.axes(f)
        ss, ts = [w.co.dot(u) for w in f.verts], [w.co.dot(v) for w in f.verts]
        q = random
        if max(ss) - min(ss) < CELL[0] and max(ts) - min(ts) < CELL[1]:
            self.lay(f, u, v, min(ss) - q.uniform(0, CELL[0] - max(ss) + min(ss)), min(ts) - q.uniform(0, CELL[1] - max(ts) + min(ts)), kind, q)
            return

        def cut(fs, axis, at):
            fs = [g for g in fs if g.is_valid]
            geom = list({e for g in fs for e in g.edges}) + list({w for g in fs for w in g.verts}) + fs
            r = bmesh.ops.bisect_plane(self.bm, geom=geom, dist=1e-3, plane_co=axis * at, plane_no=axis)
            return list({g for g in [*fs, *r['geom']] if isinstance(g, bmesh.types.BMFace) and g.is_valid})

        t0 = min(ts) - q.uniform(0, 1) * CELL[1] * 0.7
        rows, t = [f], t0 + CELL[1]
        while t < max(ts) - 4:
            rows = cut(rows, v, t)
            t += CELL[1]
        mid = lambda g, axis: g.calc_center_median().dot(axis)
        by = {}
        for g in rows:
            by.setdefault(int((mid(g, v) - t0) // CELL[1]), []).append(g)
        for k, fs in sorted(by.items()):
            s0 = min(ss) - q.uniform(0, 1) * CELL[0]
            s = s0 + CELL[0]
            while s < max(ss):
                fs = cut(fs, u, s)
                s += CELL[0]
            picks = {}
            for g in sorted(fs, key=lambda g: mid(g, u)):
                c = int((mid(g, u) - s0) // CELL[0])
                picks.setdefault(c, q.random())
                self.lay(g, u, v, s0 + c * CELL[0], t0 + k * CELL[1], kind, random.Random(picks[c]))

    def done(self, flare=False):
        self.bm.normal_update()
        for f in self.free:
            self.cells(f)
        me = bpy.data.meshes.new('p')
        self.bm.to_mesh(me)
        self.bm.free()
        ob = bpy.data.objects.new('p', me)
        scene.collection.objects.link(ob)
        (flares if flare else lone if once else parts).append(ob)
        return ob


fn = lambda z: z if callable(z) else (lambda x, y: z)
STRIP_H = {k: (h - 6) / PX for k, (_, h) in STRIPS.items()}


def fits(kind, high):
    """How much faster than the ship a strip's drawing runs along a wall this high, so that it keeps its shape."""
    return min(3.0, max(0.3, STRIP_H[kind] / max(high, 1)))


def part_of(kind, high):
    """For a wall with windows, lower than its strip's drawing: how fast that runs and where it starts, so that it is cut, not squeezed."""
    if kind in ('slot', 'block', 'works') and high < STRIP_H[kind]:
        return 1.0, 1 - max(high, 1) / STRIP_H[kind]
    return fits(kind, high), 0


def storeys(rows, bands, path):
    """A wall much higher than its strip's drawing takes it several times over, one above the other, so that a deck stays a deck."""
    rows, bands, i = list(rows), list(bands), 0
    while i < len(bands):
        (d0, z0), (d1, z1) = rows[i], rows[i + 1]
        z0, z1 = fn(z0), fn(z1)
        m = math.ceil(sum(abs(z1(*c) - z0(*c)) for c in path) / len(path) / STRIP_H[bands[i]] - 0.1) if bands[i] in ('slot', 'block', 'works') else 1
        if m > 1:
            mix = lambda a, b, t: (lambda x, y: fn(a)(x, y) * (1 - t) + fn(b)(x, y) * t)
            rows[i + 1:i + 1] = [(mix(d0, d1, k / m) if callable(d0) or callable(d1) else d0 + (d1 - d0) * k / m, mix(z0, z1, k / m)) for k in range(1, m)]
            bands[i:i + 1] = [bands[i]] * m
        i += max(m, 1)
    return rows, bands


def stack(outline, rows, bands, top=None, bottom=None, along=(0, 1, 0)):
    """A solid drawn up from its outline: `rows` are (drawn in by, height) from one end to the other, the heights numbers or functions
    of the place, `bands` the strips (or tiles) between them. Rows that go down build it hanging."""
    o = [tuple(p) for p in outline]
    if ring_way(o) < 0:
        o.reverse()
    n = len(o)
    rows, bands = storeys(rows, bands, o)
    p = Part(along)
    rings = []
    for d, z in rows:
        z = fn(z)
        rings.append([(x, y, z(x, y)) for x, y in (inset(o, [d] * n) if d else o)])
    mean = [sum(q[2] for q in r) / n for r in rings]
    down = mean[-1] < mean[0]
    vs = [[p.v(c) for c in r] for r in rings]
    s = [0.0]
    for a, b in zip(o, o[1:] + o[:1]):
        s.append(s[-1] + math.dist(a, b))
    start = random.uniform(0, 1800)
    turned = (lambda *c: list(reversed(c))) if down else (lambda *c: list(c))
    for k, band in enumerate(bands):
        a, b = vs[k], vs[k + 1]
        high = sum(math.dist(x, y) for x, y in zip(rings[k], rings[k + 1])) / n
        for i in range(n):
            j = (i + 1) % n
            face = turned(a[i], a[j], b[j], b[i])
            if band in TILES:
                p.tile(face, band)
                continue
            q, t0 = part_of(band, high)
            p.strip(face, band, turned((start + s[i] * q, t0), (start + s[i + 1] * q, t0), (start + s[i + 1] * q, 1), (start + s[i] * q, 1)))
    if top:
        p.tile(turned(*vs[-1]), top)
    if bottom:
        p.tile(turned(*reversed(vs[0])), bottom)
    return p.done()


def slab(outline, z0, z1, top='armour', wall='wall', frame=18.0, bevel=3.0, along=(0, 1, 0), bottom=None):
    """Armour: a wall, a worn edge, a border round its face, and the face."""
    hi = fn(z1)
    rows, bands = [(0, z0), (0, lambda x, y: hi(x, y) - bevel), (bevel, hi)], [wall, 'edge']
    if frame:
        rows.append((bevel + frame, hi))
        bands = [wall, 'lip', 'edge']
    return stack(outline, rows, bands, top, bottom, along)


def rect(x0, y0, x1, y1):
    return [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]


def block(x0, y0, x1, y1, z0, z1, top='deep', wall='block', turn_=0.0, taper=0.0):
    """A plain housing."""
    c, s, mx, my = math.cos(turn_), math.sin(turn_), (x0 + x1) / 2, (y0 + y1) / 2
    o = [(mx + (x - mx) * c - (y - my) * s, my + (x - mx) * s + (y - my) * c) for x, y in rect(x0, y0, x1, y1)]
    return stack(o, [(0, z0), (taper, z1)], [wall], top)


def turned(profile, bands, centre, axis, seg=24, disc=None, flare=False):
    """Turned about `axis`: (radius, along) points and the strip between each pair; `disc` closes the last ring."""
    q = Vector((0, 0, 1)).rotation_difference(Vector(axis)).to_matrix()
    p = Part()
    ring = lambda r, h: [Vector(centre) + q @ Vector((r * math.cos(a), r * math.sin(a), h)) for a in (2 * math.pi * (i + 0.5) / seg for i in range(seg))]
    vs = [[p.v(c) for c in ring(r, h)] for r, h in profile]
    start = random.uniform(0, 1800)
    for k, band in enumerate(bands):
        (r0, h0), (r1, h1) = profile[k], profile[k + 1]
        wide = 0 if band in TILES else 2 * math.pi * max(r0, r1) / seg * fits(band, math.hypot(r1 - r0, h1 - h0))
        for i in range(seg):
            j = (i + 1) % seg
            if band in TILES:
                p.tile((vs[k][i], vs[k][j], vs[k + 1][j], vs[k + 1][i]), band)
                continue
            p.strip((vs[k][i], vs[k][j], vs[k + 1][j], vs[k + 1][i]), band, ((start + i * wide, 0), (start + i * wide + wide, 0), (start + i * wide + wide, 1), (start + i * wide, 1)))
    if disc:
        p.disc(vs[-1], disc, [(math.cos(2 * math.pi * (i + 0.5) / seg), math.sin(2 * math.pi * (i + 0.5) / seg)) for i in range(seg)])
    return p.done(flare)


def loft(rings, kinds, ends=(None, None), along=(0, 1, 0)):
    """Skin through rings of points, looking outward; `kinds` has the drawing of each side of a ring."""
    p = Part(along)
    vs = [[p.v(c) for c in r] for r in rings]
    n = len(rings[0])
    s = 0.0
    for k, (a, b) in enumerate(zip(vs, vs[1:])):
        step = (Vector(rings[k + 1][0]) - Vector(rings[k][0])).length
        for i in range(n):
            j = (i + 1) % n
            face = (a[i], a[j], b[j], b[i])
            if kinds[i] in TILES:
                p.tile(face, kinds[i])
            elif kinds[i]:
                q = fits(kinds[i], (Vector(rings[k][i]) - Vector(rings[k][j])).length)
                up = rings[k][j][2] > rings[k][i][2]
                lo, hi = (0, 1) if up else (1, 0)
                p.strip(face, kinds[i], ((s * q, lo), (s * q, hi), ((s + step) * q, hi), ((s + step) * q, lo)))
        s += step
    p.bm.normal_update()
    mid = [sum((Vector(c) for c in r), Vector()) / n for r in rings]
    if sum(f.normal.dot(f.calc_center_median() - min(mid, key=lambda m: (m - f.calc_center_median()).length)) * f.calc_area() for f in p.bm.faces) < 0:
        bmesh.ops.reverse_faces(p.bm, faces=p.bm.faces)
        vs = [r[::-1] for r in vs]
    for e, r in zip(ends, (list(reversed(vs[0])), vs[-1])):
        if e:
            p.tile(r, e)
    return p.done()


sparks = []


def shine():
    """Builds the single lights gathered so far: small bright squares, for what has to be seen from far off."""
    p = Part()
    for x, y, z, w in sparks:
        p.disc([p.v((x + a * w / 2, y + b * w / 2, z)) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))], 'fire', [(a * 0.14, b * 0.14) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
    sparks.clear()
    return p.done()


def pipe(a, b, r, seg=6, kind='metal_'):
    a, b = Vector(a), Vector(b)
    L = (b - a).length
    return turned([(r, 0), (r, L)], [kind], a, b - a, seg)


# ---- the bow: a wedge of two brims with a lit slot between them ------------------------------------------------------------------
TIP, REAR = -4500.0, 1000.0
share = lambda y: (y - TIP) / (REAR - TIP)
wide = lambda y: 30 + 1180 * share(y)
deck = lambda x, y: 20 + 223 * share(y) - 0.163 * x  # one plane from the point to the rear corner and the trench
TRENCH = -1500.0  # where the trench begins
edge_of = lambda y: float(np.interp(y, (TRENCH, -800, REAR), (62, 132, 240)))  # half its width
inner = lambda y: float(np.interp(y, (-4450, TRENCH, -800, REAR), (18, 112, 196, 312)))  # where the armour plates begin beside it
floor = lambda x, y: float(np.interp(y, (TRENCH, REAR), (38, 76)))
low_edge = lambda y: -20 - 55 * share(y)
KEEL = 0.42  # below, a broad middle face and one to each side
low_mid = lambda y: -(22 + 215 * share(y))
low_keel = lambda y: -(25 + 238 * share(y))


def low(x, y):
    w = wide(y)
    return float(np.interp(x, (0, KEEL * w, w), (low_keel(y), low_mid(y), low_edge(y))))


stations = [TIP, -4300, -4000, -3600, -3200, -2800, -2400, -2000, -1600, -1200, -800, -400, 0, 350, 700, REAR]
rim = [(wide(y), y) for y in stations]
STEPS = ((930, REAR), (540, REAR + 84), (240, REAR + 164))  # her stern edge goes back in two steps: how far in each runs, and where it lies
across = [(930, REAR), (892, REAR + 84), (540, REAR + 84), (502, REAR + 164), (240, REAR + 164)]
p = Part()
top_ = [p.v((-200, TIP, 20))] + [p.v((x, y, deck(x, y))) for x, y in rim + across]
top_ += [p.v((edge_of(y), y, deck(edge_of(y), y))) for y in (REAR, 700, 350, 0, -400, -800, -1200, TRENCH)] + [p.v((-200, TRENCH, deck(0, TRENCH)))]
p.tile(top_, 'dark')
p.done()


def ledge(path, rows, bands, out):
    """A wall that follows an open path: `rows` are (drawn in by, height) as functions of the place, from the top down."""
    n = len(path)
    rows, bands = storeys(rows, bands, path)
    p = Part()
    move = []
    for i in range(n):
        a, b = Vector(path[max(0, i - 1)]), Vector(path[min(n - 1, i + 1)])
        d0 = (Vector(path[i]) - a).normalized() if i else None
        d1 = (b - Vector(path[i])).normalized() if i < n - 1 else None
        ns = [Vector((-d.y, d.x)) for d in (d0, d1) if d]
        m = sum(ns, Vector((0, 0)))
        move.append(m / max(0.5, m.dot(ns[0])) if len(ns) > 1 else ns[0])
    rings = []
    for d, z in rows:
        r = []
        for (x, y), m in zip(path, move):
            k = d(x, y) if callable(d) else d
            r.append((x + m.x * k, y + m.y * k, z(x, y)))
        rings.append(r)
    vs = [[p.v(c) for c in r] for r in rings]
    s = [0.0]
    for a, b in zip(path, path[1:]):
        s.append(s[-1] + math.dist(a, b))
    for k, band in enumerate(bands):
        run = random.uniform(0, 1500)
        for i in range(n - 1):
            high = (math.dist(rings[k][i], rings[k + 1][i]) + math.dist(rings[k][i + 1], rings[k + 1][i + 1])) / 2
            face = (vs[k + 1][i], vs[k + 1][i + 1], vs[k][i + 1], vs[k][i])
            if band in TILES:
                p.tile(face, band)
                continue
            q, t0 = part_of(band, high)
            q *= s[i + 1] - s[i]
            p.strip(face, band, ((run, t0), (run + q, t0), (run + q, 1), (run, 1)))
            run += q
    return p.done()


brim = lambda x, y: 9 + 17 * share(y)
back = lambda x, y: 12 + 26 * share(y)
for path, wall in ((rim, 'slot'), ([(wide(REAR), REAR)] + across, 'block')):
    ledge(path, [(0, deck), (0, lambda x, y: deck(x, y) - brim(x, y)), (back, lambda x, y: deck(x, y) - brim(x, y)), (back, lambda x, y: low(x, y) + brim(x, y)), (0, lambda x, y: low(x, y) + brim(x, y)), (0, low)],
          ['wall', 'works', wall, 'works', 'wall'], 1)
p = Part()  # her point
w0 = wide(TIP)
p.tile([p.v(c) for c in ((w0, TIP, low(w0, TIP)), (w0, TIP, deck(w0, TIP)), (0, TIP, 20), (0, TIP, low_keel(TIP)))][::-1], 'dark')
p.done()
# the trench's walls and its end
ledge([(edge_of(y), y) for y in (REAR + 164, REAR, 700, 350, 0, -400, -800, -1200, TRENCH)] + [(-60, TRENCH)], [(0, lambda x, y: deck(max(x, 0), y)), (0, lambda x, y: deck(max(x, 0), y) - 16), (9, lambda x, y: deck(max(x, 0), y) - 16), (9, floor)], ['wall', 'works', 'block'], 1)

# below: plates over a dark floor, their gaps the seams; the middle ones hold the hangar
BAY = (92, 250, 800)
under = lambda a, b, d=0: lambda x, y: low(max(x, 0), y) - d
seams = [TIP, -3300, -2150, -1050, -150, REAR]
for y0, y1 in zip(seams, seams[1:]):
    f0, f1 = (lambda y: KEEL * wide(y)), wide
    g = 9 * share(y1) + 2
    if y1 < REAR:
        stack([(-200, y0 + g), (f0(y0) - g, y0 + g), (f0(y1) - g, y1 - g), (-200, y1 - g)], [(0, under(0, 0, -9)), (0, under(0, 0, 5)), (3, under(0, 0, 9))], ['works', 'under'], 'under')
    else:
        x, b0, b1 = BAY
        stack([(-200, y0 + g), (f0(y0) - g, y0 + g), (f0(y1) - g, y1 - 4), (-200, y1 - 4), (-200, b1), (x, b1), (x, b0), (-200, b0)], [(0, under(0, 0, -9)), (0, under(0, 0, 5)), (3, under(0, 0, 9))], ['works', 'under'], 'under')
    stack([(f0(y0) + g, y0 + g), (f1(y0) - 2 * g, y0 + g), (f1(y1) - 2 * g, y1 - g), (f0(y1) + g, y1 - g)], [(0, under(0, 0, -9)), (0, under(0, 0, 5)), (3, under(0, 0, 9))], ['works', 'under'], 'under')
p = Part()
for ya, yb in zip(seams, seams[1:]):
    for f0, f1 in (((lambda y: 0), (lambda y: KEEL * wide(y))), ((lambda y: KEEL * wide(y)), wide)):
        if yb == REAR and f0(0) == 0:  # round the bay
            x, b0, b1 = BAY
            for o in ([(0, ya), (0, b0), (x, b0), (f1(b0), b0), (f1(ya), ya)], [(x, b0), (x, b1), (f1(b1), b1), (f1(b0), b0)], [(0, b1), (0, yb), (f1(yb), yb), (f1(b1), b1), (x, b1)]):
                p.tile([p.v((x_, y_, low(x_, y_))) for x_, y_ in o], 'dark')
            continue
        p.tile([p.v((x, y, low(x, y))) for x, y in ((f0(ya), ya), (f0(yb), yb), (f1(yb), yb), (f1(ya), ya))], 'dark')
e = REAR + 164
for o in ([(0, REAR), (0, e), (KEEL * wide(e), e), (KEEL * wide(REAR), REAR)], [(KEEL * wide(REAR), REAR), (KEEL * wide(e), e)] + [(x + 0.01, y) for x, y in across[2::-1]]):  # and under the steps
    p.tile([p.v((x_, y_, low(x_, y_))) for x_, y_ in o], 'dark')
p.done()
x, b0, b1 = BAY
z = low_keel((b0 + b1) / 2)
stack(rect(-200, b0 - 8, x + 8, b1 + 8), [(0, z - 2), (0, z + 92)], ['slot'])  # the bay's walls, seen from inside
parts[-1].data.flip_normals()
stack(rect(-200, b0 - 8, x + 8, b1 + 8), [(0, z + 93), (0, z + 90)], ['works'], 'deep')
for i in range(4):  # racks across it
    y = b0 + 80 + i * 130
    stack(rect(-200, y - 8, x + 6, y + 8), [(0, z + 90), (0, z + 40)], ['works'], 'dark')
for o in (rect(x + 4, b0 - 26, x + 26, b1 + 26), rect(-200, b0 - 26, x + 3, b0 - 4), rect(-200, b1 + 4, x + 3, b1 + 26)):  # and a raised rim
    stack(o, [(0, under(0, 0, 0)), (0, under(0, 0, 12)), (8, under(0, 0, 18))], ['works', 'under'], 'dark')
for o in ([(-200, -4150), (5, -4150), (60, -1500), (64, BAY[1] - 28), (-200, BAY[1] - 28)], [(-200, BAY[2] + 28), (66, BAY[2] + 28), (66, 985), (-200, 985)]):  # a low keel, before the bay and behind it
    stack(o, [(0, under(0, 0, 0)), (0, under(0, 0, 16)), (5, under(0, 0, 20))], ['works', 'under'], 'under')

# ---- the bow's armour: great plates laid like shingles, each standing clear of the next one astern ---------------------------------
outer = lambda y: wide(y) - 16 - 104 * share(y)
PLATES = [(-4440, -2720, 9, 40), (-2720, -1330, 18, 62), (-1330, 420, 22, 76), (420, 955, 26, 52)]
JOG = 120  # the seams step forward halfway across


def joint(y, gap, way):
    """The seam between two plates from the inside outward."""
    a, b = inner(y) + 4, outer(y - JOG)
    k0, k1 = a + (b - a) * 0.40, a + (b - a) * 0.40 + JOG * 0.8
    if way < 0:
        return [(a, y - gap), (k0 - gap * 0.4, y - gap), (k1 - gap * 0.4, y - JOG - gap), (b, y - JOG - gap)]
    return [(a, y + gap), (k0 + gap * 0.4, y + gap), (k1 + gap * 0.4, y - JOG + gap), (b, y - JOG + gap)]


faces_of = []  # (outline, height of the face): where fittings go
for i, (y0, y1, h0, h1) in enumerate(PLATES):
    front = [(inner(y0), y0), (outer(y0), y0)] if i == 0 else joint(y0, 7, 1)
    rear = [(inner(REAR), REAR + 126), (476, REAR + 126), (516, REAR + 46), (868, REAR + 46), (908, REAR - 38), (outer(y1), REAR - 38)] if i == len(PLATES) - 1 else joint(y1, 7, -1)
    face = lambda x, y, a=y0 - JOG, b=y1, h0=h0, h1=h1: deck(x, y) + h0 + (h1 - h0) * (y - a) / (b - a)
    o = front + rear[::-1]
    slab(o, lambda x, y: deck(x, y) - 2, face, frame=10 + 5 * i)
    faces_of.append((o, face))
    if 0 < i < 3:  # and a second, smaller one upon it
        a, b = (lambda y: inner(y) + 58 + 16 * i), (lambda y: outer(y) - 52 - 22 * i)
        u, v = y0 + 96 + 20 * i, y1 - JOG - 70 - 24 * i
        k = a(v) + (b(v) - a(v)) * 0.36
        o2 = [(a(u), u), (b(u), u), (b(v), v), (k + 90, v), (k, v + 90), (a(v + 90), v + 90)]
        up = lambda x, y, face=face: face(x, y) + 26
        slab(o2, lambda x, y, face=face: face(x, y) - 1, up, 'pale', frame=12)
        faces_of[-1] = (o2, up)
    if i in (0, 1):  # a small bay in the plate, lit from its rim
        y, x = (-3060, 210) if i == 0 else (-1930, 330)
        well = [(x - 34, y - 40), (x + 20, y - 40), (x + 44, y - 16), (x + 44, y + 44), (x - 34, y + 44)]
        z = faces_of[-1][1]
        stack(inset(well, [-12] * 5), [(0, lambda x, y, z=z: z(x, y) - 2), (0, lambda x, y, z=z: z(x, y) + 11), (10, lambda x, y, z=z: z(x, y) + 11), (11, lambda x, y, z=z: z(x, y) + 1)], ['wall', 'edge', 'glass'], 'deep')
# ledges beside the trench, a rail along its edge, and a spine ahead of it
for a, b, o0, o1, h in ((TRENCH - 60, REAR - 6, 10, 30, 13), (TRENCH - 60, REAR - 6, 36, 43, 6)):
    ys = (a, TRENCH, -800, b)
    e = lambda y: edge_of(max(y, TRENCH))
    slab([(e(y) + o0, y) for y in ys] + [(e(y) + o1, y) for y in ys[::-1]], lambda x, y: deck(x, y) - 2, lambda x, y, h=h: deck(x, y) + h, 'dark', 'rib', 0, 2.5)
spine = lambda y: float(np.interp(y, (-4380, TRENCH - 70), (6, 50)))
slab([(-200, -4380), (6, -4380), (50, TRENCH - 70), (-200, TRENCH - 70)], 0, lambda x, y: deck(0, y) + 9, 'dark', 'rib', 0, 3)
slab([(-200, -4100), (4, -4100), (20, TRENCH - 200), (-200, TRENCH - 200)], 0, lambda x, y: deck(0, y) + 21, 'armour', 'rib', 0, 3)
slab([(-200, TRENCH - 190), (44, TRENCH - 190), (58, TRENCH - 20), (-200, TRENCH - 20)], 0, lambda x, y: deck(0, y) + 30, 'dark', 'block', 8, 3)

# ---- the neck: a deck that falls away from the trench, terraces of plates down its sides, five ribs -----------------------------------
NECK0, NECK1 = 960.0, 2560.0
RAIL = (238, 286)
fall = lambda x, y=0: 190 - 0.16 * (x - 206)
loft([[(286, y, 186), (286, y, 76), (-200, y, 76), (-200, y, -258), (500, y, -240), (700, y, -150), (780, y, -90), (780, y, fall(780) - 24)] for y in (NECK0, 1500, 2040, NECK1)],
     ['deep', 'deep', None, 'under', 'under', 'deep', 'deep', 'dark'], ('deep', 'deep'))
q = random.Random(12)
waist = lambda y: 70 if y < 1390 else -30 if y < 1700 else -130 if y < 2080 else -50  # her sides go in by steps, and out again
TERRACES = [(430, 4, 8), (590, -4, 22), (735, -11, 34), (895, -20, 18), (965, -42, 26)]  # how far out, how high over the deck, how much the edge wanders
for reach, up, wander in TERRACES:
    y = NECK0 + 46
    while y < 2470:
        long_ = q.uniform(120, 300)
        y1 = min(y + long_, 2480)
        if 2480 - y1 < 90:
            y1 = 2480
        x1 = reach + q.uniform(-wander, wander) + (waist(y) if reach > 900 else 0 if reach > 800 else waist(y) * 0.5 if reach > 700 else 0)
        slab(rect(288, y, x1, y1 - 3), lambda x, y, u=up: fall(x) + u - 34, lambda x, y, u=up: fall(x) + u, 'dark', 'wall', 8 if long_ > 160 else 0, 2.5)
        y = y1
RIBS = [(1312 + 216 * i) for i in range(5)]
RIB_IN, RIB_OUT = 294, 862  # the ribs stand square to her middle line
for y in RIBS:  # long low beams, just under the rail's top at their heads, falling gently till they lie level with the deck, narrower all the way
    rs = []
    for x, z1 in ((RIB_IN, 218), (800, 98), (RIB_OUT, 81)):
        t = (x - RIB_IN) / (RIB_OUT - RIB_IN)
        z0, a, b = fall(x) - 40, 45 - 32 * t, 35 - 27 * t
        rs.append([(x, y - a, z0), (x, y - b - 2.5, z1 - 4), (x, y - b, z1), (x, y + b, z1), (x, y + b + 2.5, z1 - 4), (x, y + a, z0)])
    loft(rs, ['armour', 'lip', 'armour', 'lip', 'armour', None], ('armour', 'armour'), (1, 0, 0))
slab([(RAIL[0], 1168), (RAIL[1], 1168), (RAIL[1], 2500), (RAIL[0], 2500)], 70, lambda x, y: 222 - 0.004 * (y - 1000), 'armour', 'block', 0, 4)
# what hangs on her sides under the terraces: lit blocks, never two alike
for y0, y1 in ((1140, 1290), (1310, 1480), (1500, 1800), (1830, 2010), (2030, 2330), (2350, 2470)):
    x1, z1, z0 = 965 + waist(y0 + 60) + q.uniform(-50, 12), q.uniform(-16, 12), q.uniform(-125, -60)
    block(700, y0, x1, y1, z0, z1, 'dark', 'slot')
    stack(rect(700, y0, x1, y1), [(0, z0 + 1), (12, z0 - 14)], ['works'], 'dark')
    block(745, y0 + 30, x1 - q.uniform(20, 60), y1 - 24, max(-148, z0 - q.uniform(40, 80)), z0, 'dark', 'works')
    if q.random() < 0.7:
        block(x1 - 8, y0 + 24, x1 + q.uniform(12, 26), y1 - q.uniform(20, 60), z0 + 22, z1 - 26, 'dark', 'block')

# ---- the wings -------------------------------------------------------------------------------------------------------------
FOLD = 1010.0
roof_in = lambda x, y=0: 214 - 0.055 * (x - 185)
roof_out = lambda x, y=0: roof_in(FOLD) - 30 - 0.2 * (x - FOLD)
TIP_X = 1960.0
thick = lambda x: float(np.interp(x, (185, FOLD, TIP_X), (132, 124, 104)))
CURVE = [(716, 4235), (708, 4000), (690, 3700), (650, 3400), (585, 3080), (500, 2830), (400, 2630), (300, 2486), (262, 2440)]  # her inner edge, from the stern forward
lead = lambda x: 2310 + 0.13 * (x - 186)  # front and back edges all but straight across, the tip straight along her: a slab with hard corners
aft = lambda x: 4235 - 0.05 * (x - 716)


def wing(o, roof, name):
    side = lambda k: lambda x, y: roof(x) - k * thick(x)
    stack(o, [(6, side(1.0)), (0, side(0.93)), (0, side(0.66)), (9, side(0.64)), (9, side(0.34)), (0, side(0.32)), (0, side(0.03)), (4, side(0.0)), (30, roof)],
          ['works', 'wall', 'works', 'slot', 'works', 'wall', 'lip', 'edge'], 'armour', 'under', (1, -0.12, 0))


INNER = [(262, lead(262)), (FOLD, lead(FOLD)), (FOLD, aft(FOLD)), (716, 4235)] + CURVE[1:]
wing(INNER, roof_in, 'in')
OUTER = [(FOLD - 12, lead(FOLD - 12)), (TIP_X, lead(TIP_X)), (TIP_X, aft(TIP_X)), (FOLD - 12, aft(FOLD - 12))]
wing(OUTER, roof_out, 'out')
# a collar round the joint, from the front edge to the back one
stack([(FOLD - 32, lead(FOLD - 32) - 16), (FOLD + 32, lead(FOLD + 32) - 16), (FOLD + 32, aft(FOLD + 32) + 16), (FOLD - 32, aft(FOLD - 32) + 16)], [(5, -2), (0, 4), (0, 180), (4, 184), (14, 184)], ['edge', 'wall', 'lip', 'edge'], 'armour', 'under')
# raised panels, their sides beside the wing's own: a long thick one inboard, a broad one outboard, a smaller one on each
A_ = [(440, lead(440) + 100), (920, lead(920) + 100), (920, aft(920) - 100), (790, aft(790) - 100), (772, 3700), (734, 3400), (668, 3080), (580, 2830)]
slab(A_, lambda x, y: roof_in(x) - 2, lambda x, y: roof_in(x) + 36, 'armour', frame=20, along=(1, -0.12, 0), bevel=5)
A2 = [(640, lead(640) + 185), (862, lead(862) + 185), (862, aft(862) - 300), (838, aft(838) - 300), (822, 3560), (782, 3250), (722, 2930)]
slab(A2, lambda x, y: roof_in(x) + 30, lambda x, y: roof_in(x) + 54, 'pale', frame=12, along=(1, -0.12, 0))
quad = lambda x0, x1, a, b: [(x0, lead(x0) + a), (x1, lead(x1) + a), (x1, aft(x1) - b), (x0, aft(x0) - b)]
B_, C_ = quad(1100, TIP_X - 105, 105, 105), quad(1200, TIP_X - 330, 225, 360)
slab(B_, lambda x, y: roof_out(x) - 2, lambda x, y: roof_out(x) + 26, 'armour', frame=20, along=(1, -0.12, 0), bevel=5)
slab(C_, lambda x, y: roof_out(x) + 20, lambda x, y: roof_out(x) + 44, 'pale', frame=16, along=(1, -0.12, 0), bevel=4)
slab(quad(1244, 1398, 270, 800), lambda x, y: roof_out(x) + 42, lambda x, y: roof_out(x) + 58, 'armour', frame=8, along=(1, -0.12, 0))
slab(quad(1432, 1588, 640, 410), lambda x, y: roof_out(x) + 42, lambda x, y: roof_out(x) + 62, 'armour', frame=8, along=(1, -0.12, 0))
for x, y, a, b, h, roof, up in ((1300, 3990, 80, 130, 9, roof_out, 26), (1480, 3960, 120, 60, 16, roof_out, 26), (1620, 4000, 50, 100, 9, roof_out, 26), (1320, 3560, 90, 110, 9, roof_out, 44), (1300, 3730, 50, 50, 18, roof_out, 44),
                                (1500, 2800, 110, 80, 9, roof_out, 44), (1545, 2960, 60, 44, 20, roof_out, 44), (1145, 2760, 44, 120, 12, roof_out, 26), (1150, 3420, 40, 170, 9, roof_out, 26), (770, 2690, 70, 90, 9, roof_in, 54), (806, 2900, 50, 50, 16, roof_in, 54)):
    top_ = lambda u, v, roof=roof, up=up: roof(u) + up
    o = rect(x - a / 2, y - b / 2, x + a / 2, y + b / 2)
    if h == 9:  # a hatch, sunk in its frame
        stack(o, [(0, lambda u, v: top_(u, v) - 2), (0, lambda u, v: top_(u, v) + 10), (7, lambda u, v: top_(u, v) + 10), (8, lambda u, v: top_(u, v) + 2)], ['wall', 'edge', 'wall'], 'metal')
    else:  # a housing with a smaller one on it
        slab(o, lambda u, v: top_(u, v) - 2, lambda u, v: top_(u, v) + h, 'dark', 'wall', 0, 3)
        slab(rect(x - a / 4, y - b / 3, x + a / 3, y + b / 5), lambda u, v: top_(u, v) + h - 2, lambda u, v: top_(u, v) + h + 8, 'metal', 'metal_', 0, 2)
faces_of += [(A2, lambda x, y: roof_in(x) + 54), (C_, lambda x, y: roof_out(x) + 44)]
# below, plates on each with dark bands sunk between them
bandy = lambda x0, x1, a, b, n: [[(x0, y(x0, t0) + 14), (x1, y(x1, t0) + 14), (x1, y(x1, t1) - 14), (x0, y(x0, t1) - 14)] for y in [lambda x, t: lead(x) + a + (aft(x) - b - lead(x) - a) * t] for t0, t1 in ((i / n, (i + 1) / n) for i in range(n))]
for x0, x1, a, b, n, roof in ((770, 985, 110, 170, 2, roof_in), (1052, TIP_X - 90, 90, 90, 3, roof_out)):
    under_ = lambda x, y, roof=roof: roof(x) - thick(x)
    whole = bandy(x0 + 8, x1 - 8, a + 8, b + 8, 1)[0]
    stack(whole, [(0, lambda x, y: under_(x, y) + 2), (0, lambda x, y: under_(x, y) - 2)], ['works'], 'deep')
    for o in bandy(x0, x1, a, b, n):
        stack(o, [(0, lambda x, y: under_(x, y) + 2), (0, lambda x, y: under_(x, y) - 14), (4, lambda x, y: under_(x, y) - 18)], ['works', 'under'], 'under', None, (1, 0, 0))

# ---- the stern: the engine deck between the wings, and the block under them that holds the engines -----------------------------------
gap = lambda y: float(np.interp(y, [c[1] for c in CURVE[::-1]], [c[0] for c in CURVE[::-1]]))
FLOOR = 34.0
stack([(-200, 2380), (640, 2380), (700, 2700), (735, 4120), (600, 4160), (-200, 4160)], [(0, -262), (0, -150), (0, FLOOR)], ['works', 'block'], 'deep', 'under')
stack([(-200, 2500), (560, 2500), (640, 2640), (640, 3700), (-200, 3700)], [(0, -240), (0, -288), (26, -300)], ['slot', 'works'], 'under')  # a cradle below
stack([(690, 2620), (1060, 2680), (1190, 2800), (1190, 3740), (1120, 3820), (690, 3870)], [(0, 60), (0, -120), (24, -178), (30, -190)], ['block', 'works', 'works'], 'under')
for y0, y1, x0, x1, z0, z1 in ((2760, 3000, 1150, 1215, -90, 40), (3060, 3500, 1150, 1228, -130, 10), (3500, 3780, 720, 1010, -160, 50), (4060, 4205, 60, 330, -40, 44), (4060, 4190, 380, 560, -20, 60), (4100, 4215, 120, 250, 10, 70)):
    block(x0, y0, x1, y1, z0, z1, 'dark', 'slot')

ENGINES = [('CENTRE', 0, 8, 196, 4470), ('MID', 318, -40, 92, 4330), ('MAIN', 640, -112, 160, 4390), ('SMALL_A', 868, -58, 46, 4320), ('SMALL_B', 880, -168, 46, 4305), ('OUTER', 1056, -98, 108, 4310)]


def clamps(x, z, r, y0, y1, n, h):
    """Housings set round a nozzle."""
    for i in range(n):
        a = 2 * math.pi * (i + 0.5) / n
        o, t = Vector((math.cos(a), 0, math.sin(a))), Vector((-math.sin(a), 0, math.cos(a)))
        w = r * 0.16
        rs = [[Vector((x, y, z)) + o * u + t * v for u, v in ((r - 3, -w), (r + h, -w * 0.7), (r + h, w * 0.7), (r - 3, w))] for y in (y0, y1)]
        loft(rs, ['metal_', 'dark', 'metal_', None], ('metal', 'metal'))


def engine(x, z, r, y, back_):
    seg = 40 if r > 150 else 28 if r > 80 else 16
    pr = [(0.9, -back_), (1.12, -back_ + 10 / r), (1.24, -back_ + 0.25), (1.24, -back_ + 0.95), (1.08, -back_ + 1.05)]
    ba = ['works', 'nozzle', 'nozzle', 'works']
    if back_ > 3.4:
        pr += [(1.08, -2.35), (1.17, -2.28), (1.17, -1.95), (1.06, -1.88)]
        ba += ['nozzle', 'lip', 'metal_', 'works']
    pr += [(1.06, -1.32), (1.15, -1.25), (1.2, -0.62), (1.13, -0.56), (1.17, -0.08), (1.14, 0.0), (1.02, 0.0), (0.97, -0.10), (0.74, -0.85)]
    ba += ['metal_', 'lip', 'nozzle', 'works', 'nozzle', 'edge', 'metal_', 'edge', 'inner']
    turned([(a * r, b * r) for a, b in pr], ba, (x, y, z), (0, 1, 0), seg, 'fire')
    turned([(1.02 * r * 1.75, 0.16 * r)], [], (x, y, z), (0, 1, 0), 24, 'flare', True)
    if r > 80:  # a fairing where it leaves the hull
        arc = [D(195 + 15 * i) for i in range(11)]
        loft([[(x + k * r * math.cos(a), y + b * r, z + k * r * math.sin(a)) for a in arc] for k, b in ((0.6, -back_ - 1.9), (1.31, -back_ - 0.1), (1.31, 0.25 - back_), (1.2, 0.3 - back_))], ['under'] * 10 + [None])
    clamps(x, z, 1.08 * r, y - 1.9 * r, y - 1.3 * r, 12 if r > 80 else 8, 0.13 * r)
    clamps(x, z, 1.24 * r, y + (0.3 - back_) * r, y + (0.9 - back_) * r, 10 if r > 80 else 6, 0.10 * r)


for name, x, z, r, y in ENGINES[1:]:
    engine(x, z, r, y, 5.2 if r > 80 else 6.5)
# the long round nacelle down the middle of the deck, swelling to the great nozzle
x, z, r, y = ENGINES[0][1:]
N, NB = [(30, 2820), (92, 2826), (100, 2840)], ['works', 'edge']
for y0 in (2840, 2960, 3080, 3200):  # four drums with waists between them
    N += [(122, y0 + 8), (126, y0 + 18), (126, y0 + 84), (122, y0 + 94), (102, y0 + 100), (102, y0 + 120)]
    NB += ['works', 'edge', 'nozzle', 'edge', 'works', 'works']
N += [(118, 3326), (118, 3338), (110, 3342), (110, 3470), (118, 3474), (118, 3490), (110, 3494), (110, 3640), (120, 3646), (120, 3690), (84, 3696), (84, 3790), (150, 3798)]  # a plain barrel, and a gap in it
NB += ['edge', 'metal_', 'works', 'nozzle', 'works', 'metal_', 'works', 'nozzle', 'works', 'metal_', 'works', 'works', 'works']
N += [(188, 3806), (196, 3818), (196, 3900), (188, 3904), (188, 3924), (198, 3928), (198, 4050), (190, 4054), (190, 4076), (200, 4080), (200, 4210), (192, 4214), (192, 4234), (202, 4238), (202, 4360), (194, 4364), (194, 4380), (204, 4384), (204, 4470), (170, 4470), (164, 4455), (146, 4290)]  # and the great drum, cut off flat
NB += ['nozzle', 'edge', 'nozzle', 'works', 'works', 'works', 'nozzle', 'works', 'works', 'works', 'nozzle', 'works', 'works', 'works', 'nozzle', 'works', 'works', 'works', 'nozzle', 'nozzle', 'edge', 'inner']
assert len(NB) == len(N) - 1, (len(N), len(NB))
turned([(a, b - y) for a, b in N], NB, (x, y, z + 40), (0, 1, 0), 40, 'fire')
ENGINES[0] = ('CENTRE', 0, z + 40, r, y)
turned([(350, 30)], [], (0, y, z + 40), (0, 1, 0), 32, 'flare', True)
clamps(0, z + 40, 196, 3826, 3892, 14, 14)
clamps(0, z + 40, 200, 4096, 4196, 10, 12)
for a in range(20, 341, 40):  # rods across the gap
    pipe((104 * math.cos(D(a)), 3688, z + 40 + 104 * math.sin(D(a))), (112 * math.cos(D(a)), 3806, z + 40 + 112 * math.sin(D(a))), 8, 6)
for y_, w in ((2950, 160), (3190, 160), (3480, 150), (3860, 236), (4080, 240)):  # what it lies in
    stack(rect(-200, y_ - 26, w, y_ + 26), [(0, FLOOR - 4), (14, FLOOR + (10 if w < 200 else -10))], ['works'], 'dark')


# ---- the works: a city of blocks ---------------------------------------------------------------------------------------------
def city(y0, y1, x0, x1, base, limit, seed, size=(26, 95), free=lambda x, y: True, pale=0.18):
    """Rows of blocks with alleys between them, from x0(y) to x1(y), up to `limit` over the floor; the taller stand in groups."""
    q = random.Random(seed)
    y = y0
    while y < y1 - 12:
        dy = min(q.uniform(*size) * 1.25, y1 - y)
        a, b = max(x0(y), x0(y + dy)), min(x1(y), x1(y + dy))
        x = a
        while x < b - 7:
            dx = min(q.uniform(*size), b - x)
            if b - x - dx < 12:
                dx = b - x
            cx, cy = x + dx / 2, y + dy / 2
            if free(cx, cy):
                z = base(cx, cy)
                top_ = limit(cx, cy)
                near = 0.5 + 0.5 * math.sin(cy * 0.012 + seed) * math.cos(cx * 0.021 + seed * 2)
                h = max(9, (top_ - z) * min(1, q.uniform(0.12, 0.62) + 0.42 * near * q.random()))
                g = q.uniform(1.5, 5)
                xa = -40 if x <= 0 and x0 is zero else x + g
                kind = 'dark' if q.random() < pale else q.choice(('deep', 'deep', 'metal'))
                wall = q.choice(('block', 'block', 'block', 'works'))
                block(xa, y + g, x + dx - g, y + dy - g, z - 2, z + h, kind, wall, 0, q.choice((0, 0, 0, 3)))
                if q.random() < 0.85:
                    for k in range(min(4, int((dy - 2 * g) / 6.5))):
                        sparks.append((x + dx - g - 4, y + g + 4 + 6.5 * k, z + h + 1.5, 3.2))
                wx, wy = x + dx - g - (max(xa, 0) if x0 is zero else xa), dy - 2 * g
                for _ in range(q.choice((0, 1, 1, 2, 3))):  # and on its roof
                    a_, b_ = wx * q.uniform(0.15, 0.55), wy * q.uniform(0.15, 0.6)
                    u, v = (max(xa, 0) if x0 is zero else xa) + q.uniform(0.04, 0.96) * (wx - a_), y + g + q.uniform(0.04, 0.96) * (wy - b_)
                    hh = min(q.uniform(4, 22), max(4, top_ + 8 - z - h))
                    block(u, v, u + a_, v + b_, z + h - 1, z + h + hh, q.choice(('deep', 'metal', 'dark')), 'works')
            x += dx
        y += dy
        if q.random() < 0.3:
            y += q.uniform(4, 14)


zero = lambda y: 0
halls = []


def hall(x0, y0, x1, y1, h, q, base=None):
    """Three or four storeys, each drawn in from the one below on one side or two, with plant upon its roof."""
    halls.append((x0, y0, x1, y1))
    base = FLOOR if base is None else base
    z, a, b, c, d = base - 4, x0, y0, x1, y1
    n, side_ = q.choice((2, 3, 3, 4)), q.random() < 0.5
    for i in range(n):
        z1 = base + h * (i + 1) / n
        slab(rect(a, b, c, d), z, z1, q.choice(('dark', 'metal', 'dark', 'deep')) if i < n - 1 else q.choice(('dark', 'metal', 'roof')), q.choice(('block', 'block', 'slot')), 0, 2)
        e, f = (c - a), (d - b)
        for _ in range(3):  # housings on each step
            u, v = q.uniform(0.1, 0.34) * e, q.uniform(0.06, 0.2) * f
            x, y = q.uniform(a + 2, c - u - 2), q.uniform(b + 2, d - v - 2)
            block(x, y, x + u, y + v, z1 - 2, z1 + q.uniform(6, 18), q.choice(('deep', 'metal', 'dark')), q.choice(('works', 'block', 'metal_')))
        for k in range(min(int(((c - a) if side_ else (d - b)) / 6.5) - 2, q.randint(6, 18))):  # a row of lights along the edge of its roof
            if q.random() < 0.85:
                sparks.append((a + 7 + 6.5 * k, b + 6, z1 + 1.5, 3.4) if side_ else (c - 6, b + 7 + 6.5 * k, z1 + 1.5, 3.4))
        side_ = not side_
        z = z1 - 2
        a, c = a + q.choice((0, 0.1, 0.22)) * e, c - q.choice((0, 0.1, 0.22)) * e
        b, d = b + q.choice((0.04, 0.1, 0.26)) * f, d - q.choice((0.04, 0.1, 0.26)) * f


# the trench, from wall to wall: great blocks first, no two alike and none in the middle by rule, then the small works round them
once = True
q = random.Random(57)
for x0, y0, x1, y1, h in ((-70, -1180, 6, -1010, 66), (12, -900, 92, -640, 84), (-118, -560, -20, -330, 78), (-40, -190, 128, -60, 92), (-176, 60, -58, 330, 96), (24, 210, 84, 520, 118), (-130, 470, -10, 600, 84), (70, 640, 206, 830, 100), (-210, 760, -96, 1010, 112), (-60, 900, 40, 1130, 88), (110, 1080, 222, 1300, 116), (-226, 1210, -70, 1370, 104), (-40, 1440, 90, 1690, 112), (-222, 1500, -120, 1700, 90)):
    hall(x0, y0, x1, y1, h, q, floor(0, y0))
for x, y, k in ((-60, -760, 34), (118, 60, 40), (150, 960, 46), (-20, 1300, 40), (165, 1560, 52)):  # a few drums
    z = floor(0, y)
    turned([(k, z - 4), (k, z + 40), (k * 0.86, z + 44), (k * 0.86, z + 66), (k * 0.5, z + 74)], ['block', 'works', 'block', 'works'], (x, y, 0), (0, 0, 1), 16, 'hatch')
    halls.append((x - k, y - k, x + k, y + k))
for y, b in ((-420, 40), (690, 54)):  # and two bridges from wall to wall, with a house on each
    x, z = edge_of(y) + 34, deck(edge_of(y), y)
    slab(rect(-x, y - b / 2, x, y + b / 2), z - 34, z + 16, 'dark', 'block', 0, 3)
    slab(rect(-x * 0.62, y - b * 0.8, -x * 0.1, y + b * 0.8), z - 40, z + 34, 'metal', 'block', 0, 3)
    for sx in (-1, 1):
        slab(rect(sx * x - 26, y - b, sx * x + 26, y + b), z - 20, z + 26, 'dark', 'block', 0, 3)
nook = lambda x, y: not any(a - 4 < x < c + 4 and b - 5 < y < d + 5 for a, b, c, d in halls)
city(TRENCH + 14, NECK0 + 200, lambda y: 12 - edge_of(y), lambda y: edge_of(y) - 12, floor, lambda x, y: deck(abs(x), y) - 40 - 0.1 * abs(x), 3, (12, 50), nook)
city(NECK0 + 202, 1720, lambda y: 3 - RAIL[0], lambda y: RAIL[0] - 3, lambda x, y: 76, lambda x, y: 180, 4, (13, 56), nook)
shine()
once = False
# the bay: long rows of stepped halls with lit walls beside the barrel, alleys between them, and low works in the alleys
side_of = lambda y: 146 if y < 3770 else 222  # where the barrel's cradle ends
once = True
for side in (1, -1):  # each side of the barrel for itself
    q, first = random.Random(19 if side > 0 else 88), len(lone)
    halls.clear()
    for k in range(2):  # tanks half sunk in the deck
        x, y0, n, k_ = (330, 3520, 330, 40) if (k == 0) == (side > 0) else (500, 3640, 260, 32)
        turned([(k_ * 0.6, 0), (k_, 14), (k_, n * 0.3), (k_ * 1.12, n * 0.3 + 2), (k_ * 1.12, n * 0.3 + 18), (k_, n * 0.3 + 20), (k_, n * 0.7), (k_ * 1.12, n * 0.7 + 2), (k_ * 1.12, n * 0.7 + 18), (k_, n * 0.7 + 20), (k_, n - 14), (k_ * 0.6, n)],
               ['metal_', 'nozzle', 'lip', 'metal_', 'lip', 'nozzle', 'lip', 'metal_', 'lip', 'nozzle', 'metal_'], (x, y0, FLOOR + 46), (0, 1, 0), 18, 'gunmetal')
        halls.append((x - k_ * 1.15, y0, x + k_ * 1.15, y0 + n))
    for number_, wide_, long_, high_ in ((3, (150, 205), (300, 430), (105, 150)), (6, (95, 145), (160, 260), (70, 125)), (30, (44, 74), (60, 150), (34, 84))):
        got = 0
        for _ in range(500):  # the great halls first, then what still finds room beside them
            if got == number_:
                break
            a, b = q.uniform(*wide_), q.uniform(*long_)
            y = q.uniform(2720, 4124 - b)
            x0, x1 = max(side_of(y), side_of(y + b)) if y + b > 2790 else 60, min(gap(y), gap(y + b)) - 20
            if x1 - x0 < a:
                continue
            x = q.uniform(x0, x1 - a)
            if any(x < c + 11 and x + a > u - 11 and y < d + 11 and y + b > v - 11 for u, v, c, d in halls):
                continue
            hall(x, y, x + a, y + b, q.uniform(*high_), q)
            got += 1
    for y, z, r in ((2975, 104, 13), (3330, 118, 20), (3364, 98, 9), (3905, 112, 17)) if side > 0 else ((3120, 110, 17), (3480, 100, 11), (3800, 120, 21), (4040, 96, 10)):  # mains across to the wings
        pipe((90, y, FLOOR + z), (gap(y) + 8, y, FLOOR + z), r, 12, 'nozzle')
        for x in (gap(y) * 0.45, gap(y) * 0.75):  # and what they rest on
            block(x - 9, y - r - 5, x + 9, y + r + 5, FLOOR - 2, FLOOR + z + 4, 'dark', 'works')
    nacelle = lambda x, y: (y < 2790 or x > side_of(y)) and not any(a - 5 < x < c + 5 and b - 6 < y < d + 6 for a, b, c, d in halls)
    city(2640, 4120, lambda y: 4, lambda y: gap(y) - 14, lambda x, y: FLOOR, lambda x, y: 78, 6 + side, (16, 46), nacelle, 0.24)
    shine()
    if side < 0:
        for ob in lone[first:]:
            ob.data.transform(Matrix.Diagonal((-1, 1, 1, 1)))
            ob.data.flip_normals()
once = False
q = random.Random(9)
for _ in range(5):  # ducts along the deck and the trench
    y = q.uniform(2700, 3700)
    x = q.uniform(150, max(160, gap(y) - 60))
    if x < gap(y) - 30:
        z = FLOOR + q.uniform(40, 96)
        pipe((x, y, z), (x, y + q.uniform(140, 420), z), q.uniform(4, 9), 6)
for _ in range(20):
    y = q.uniform(TRENCH + 40, 800)
    x = q.uniform(8, edge_of(y) - 24)
    pipe((x, y, deck(x, y) - q.uniform(40, 70)), (x, y + q.uniform(120, 360), deck(x, y) - q.uniform(40, 70)), q.uniform(3, 6), 6)
q = random.Random(23)
y = TRENCH + 20
while y < 2300:  # buttresses down the trench's walls
    b, d = q.uniform(8, 26), q.uniform(4, 13)
    if y < NECK0 - 30:
        x, z1, z0 = edge_of(y + b) + 9, deck(edge_of(y), y) - 18, floor(0, y)
    else:
        x, z1, z0 = RAIL[0], 206, 78
    z1 -= q.choice((0, 0, 22, 45))
    if not NECK0 - 30 <= y < NECK0 + 50 and not 1700 < y < 2300:
        block(x - d, y, x + 3, y + b, z0, z1, q.choice(('dark', 'deep')), q.choice(('block', 'works')))
    y += b + q.uniform(10, 60)
y = -3900
while y < 940:  # what stands in the slot round the bow
    b = q.uniform(16, 60) * (0.5 + 0.5 * share(y))
    d = back(0, y)
    z0, z1 = low_edge(y) + brim(0, y), deck(wide(y), y) - brim(0, y)
    m = y + b / 2
    x = wide(m) - d + q.uniform(-2, d * 0.42)
    if z1 - z0 > 8:
        k = q.choice((0.45, 0.7, 1.0))
        block(x - 12, y, x + 2, y + b, z0, z0 + (z1 - z0) * k, 'dark', q.choice(('slot', 'block', 'works')), -math.atan(1180 / 5500))
    y += b + q.uniform(8, 70)
for a, b in zip(CURVE, CURVE[1:]):  # housings along the wings' inner edges, over the deck
    n = Vector((b[1] - a[1], a[0] - b[0])).normalized()
    for t in (0.16, 0.5, 0.84):
        if q.random() < 0.8:
            x, y = a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t
            w, l, z = q.uniform(10, 26), q.uniform(24, 70), roof_in(x)
            block(x - w, y - l / 2, x + 8, y + l / 2, z - 128, z - q.choice((44, 60, 84)), 'dark', 'block', math.atan2(a[0] - b[0], b[1] - a[1]) * -1 + (math.pi if b[1] < a[1] else 0))
for x, y0, y1, w in ((956, 2540, 4150, 5), (1064, 2560, 4140, 5)):  # conduits on the wings
    roof = roof_in if x < FOLD else roof_out
    while y0 < y1:
        l = min(q.uniform(90, 330), y1 - y0)
        slab(rect(x - w, y0, x + w, y0 + l - 9), lambda u, v: roof(u) - 1, lambda u, v, h=q.uniform(5, 9): roof(u) + h, 'metal', 'metal_', 0, 1.5)
        y0 += l
q2 = random.Random(5)
for i in range(230):  # lockers and pipes on the neck's terraces
    x, y = q2.uniform(310, 880), q2.uniform(1160, 2330)
    reach = [t for t in TERRACES if x < t[0] - t[2] - 12 and not any(u[0] - u[2] - 12 <= x < u[0] + u[2] + 12 for u in TERRACES)]
    if not reach or any(abs(y - ry) < 74 for ry in RIBS) and x < RIB_OUT + 20:
        continue
    z, a, b = fall(x) + reach[0][1], q2.uniform(7, 24), q2.uniform(9, 40)
    slab(rect(x - a / 2, y - b / 2, x + a / 2, y + b / 2), lambda u, v: z - 6, lambda u, v, h=q2.uniform(5, 14): z + h, q2.choice(('metal', 'dark', 'deep')), 'metal_', 0, 1.5)
for i in range(46):  # machinery round the engines' roots, under the wings and across the stern
    x = q2.uniform(20, 1140)
    if x < 690:
        y, z = 4160, q2.uniform(-235, 10)
        a, c, d = q2.uniform(18, 70), q2.uniform(12, 50), q2.uniform(10, 46)
        block(x, y - 6, x + a, y + d, z, min(z + c, 26), q2.choice(('dark', 'deep')), q2.choice(('slot', 'block', 'works')))
    else:
        y, z = 3700, q2.uniform(-168, 0)
        a, c, d = q2.uniform(18, 60), q2.uniform(12, 50), q2.uniform(20, 120)
        block(x, y - 60, min(x + a, 1180), y + d, z, z + c, q2.choice(('dark', 'deep')), q2.choice(('slot', 'block', 'works')))
for x, y, h in ((250, 2800, 150), (276, 2818, 110), (470, 3250, 120), (560, 3700, 95), (210, 3640, 130), (90, 2560, 170)):  # masts
    pipe((x, y, 100), (x, y, 110 + h), 2.2, 5)

# ---- the command block, low on the middle line at the neck's end -------------------------------------------------------------------
stack([(-200, 1735), (228, 1735), (228, 2520), (-200, 2520)], [(0, 74), (0, 196)], ['block'], 'dark')
slab([(-200, 1760), (190, 1760), (214, 1800), (214, 2300), (-200, 2300)], 190, 226, 'roof', 'works', 10, 3, (1, 0, 0))
for i in range(7):  # ribs over its roof
    slab(rect(-200, 1800 + i * 62, 198, 1822 + i * 62), 222, 238 + 2 * i, 'metal', 'works', 0, 2, (1, 0, 0))
slab([(-200, 2235), (96, 2235), (132, 2265), (132, 2420), (108, 2440), (-200, 2440)], 215, 262, 'dark', 'block', 8, 3)
stack([(-200, 2262), (92, 2262), (120, 2286), (120, 2410), (100, 2424), (-200, 2424)], [(0, 262), (-5, 272), (-5, 286), (2, 292), (4, 296)], ['wall', 'glass', 'edge', 'edge'], 'armour')
slab([(-200, 2300), (54, 2300), (68, 2316), (68, 2396), (-200, 2396)], 294, 318, 'dark', 'glass', 6, 2)
slab(rect(-200, 2326, 24, 2376), 316, 334, 'metal', 'works', 0, 2)
for x, y, h in ((0, 2350, 60), (40, 2372, 44), (52, 2330, 26)):
    pipe((x, y, 316), (x, y, 334 + h), 2.0, 5)
for x0, x1 in ((70, 286),):  # arms from it to the rails, and a platform astern of it with an open well
    slab([(x0, 2380), (x1, 2400), (x1, 2520), (x0, 2540)], 180, 232, 'armour', 'block', 9, 3)
slab([(-200, 2560), (60, 2560), (84, 2500), (286, 2500), (286, 2600), (236, 2700), (-200, 2700)], 60, 224, 'armour', 'block', 10, 3)
slab([(-200, 2600), (62, 2600), (62, 2668), (-200, 2668)], 222, 236, 'metal', 'works', 0, 2)

# ---- guns and fittings ------------------------------------------------------------------------------------------------------
BONES = [(n, 0 if i else -1, Matrix.Identity(4)) for i, n in enumerate(('Root', 'Hull', 'Collision', 'Lights'))]
GUNS = []


def place(name, at, heading=0.0, up=1):
    """A bone; what hangs on it looks along -Y, turned by `heading`."""
    # the game reads where a gun points from its bone's X; ours are drawn pointing to -Y
    m = Matrix.Translation(at) @ Matrix.Rotation(heading - math.pi / 2, 4, 'Z')
    BONES.append((name, 0, m @ Matrix.Rotation(math.pi, 4, 'Y') if up < 0 else m))


def housing(x, y, z, heading, k):
    """A gun without its barrels; gives where a place on it lies: ahead, aside, up."""
    d = Vector((math.sin(heading), -math.cos(heading), 0))
    s = Vector((-d.y, d.x, 0))
    turned([(15 * k, -6 * k), (15 * k, 4 * k), (12.5 * k, 6.5 * k), (1, 6.6 * k)], ['works', 'edge', 'metal_'], (x, y, z), (0, 0, 1), 12)
    c = Vector((x, y, z))
    at = lambda a, b, h: c + d * (a * k) + s * (b * k) + Vector((0, 0, h * k))
    p = Part()
    lo, hi = [(-11, -10.5), (11, -8.5), (11, 8.5), (-11, 10.5)], [(-8, -8.5), (5, -7.5), (5, 7.5), (-8, 8.5)]
    vs = [[p.v(at(a, b, h)) for a, b in r] for r, h in ((lo, 6), (lo, 10), (hi, 16))]
    for u, v, kind in ((vs[0], vs[1], 'metal_'), (vs[1], vs[2], 'edge')):
        for i in range(4):
            j = (i + 1) % 4
            p.strip((u[i], u[j], v[j], v[i]), kind, ((i * 20, 0), (i * 20 + 20, 0), (i * 20 + 20, 1), (i * 20, 1)))
    p.tile(vs[-1], 'dark')
    p.done()
    return at


# Her guns turn (war/gunturrets.js), so they aren't part of her hull: each is a bone, `<hard point>@0` for the one that fires and
# `<hard point>~0`, ... for lighter ones close by, with one of two shapes on it that all of a kind share. They are built in their places all
# the same: what they hide of the hull is left out of it.
TURN = []  # name, place, heading, size, barrels, tilt


def gun(x, y, z, heading, k, name=None, barrels=3, tilt=0.06, along=None):
    """A battery: a round mount, a low house and long barrels. `heading` is where it looks, 0 ahead and pi/2 to starboard.
    `name` is its hard point's; `along` that of the one it turns along with."""
    built = len(parts)
    at = housing(x, y, z, heading, k)
    for i in range(barrels):
        b = (i - (barrels - 1) / 2) * 5.2
        pipe(at(8, b, 10.5), at(46, b, 10.5 + 38 * tilt), 1.5 * k, 5)
    if name:
        GUNS.append(name)
        place(name + '_R', at(46, 0, 13), heading)
        place(name + '_L', (-at(46, 0, 13).x, *at(46, 0, 13)[1:]), -heading)
    if name or along:
        n = f'~{sum(t[0].startswith(along + "_R~") for t in TURN)}' if along else '@0'
        for s_, sx in (('_R', 1), ('_L', -1)):
            TURN.append(((name or along) + s_ + n, (sx * x, y, z), sx * heading, k, barrels, tilt))
        for ob in parts[built:]:  # known by a mark on its faces
            ob.data.attributes.new('gun', 'INT', 'FACE').data.foreach_set('value', [1] * len(ob.data.polygons))


OUTWARD = math.pi / 2
for i, y in enumerate((-3000, -2350, -1750, -1180, -640, -130, 340, 790)):  # turbolasers along the bow's edges
    x = wide(y) - 14 - 34 * share(y)
    gun(x, y, deck(x, y) + 2, OUTWARD - 0.2, 1.0 + 0.95 * share(y), 'HP_TURBOLASER_BOW_%02d' % (i + 1))
for i, y in enumerate((-3400, -2680, -2050, -1460, -910, -380, 110, 570)):  # lighter ones between them
    x = wide(y) - 10 - 24 * share(y)
    gun(x, y, deck(x, y) + 1, OUTWARD - 0.2, 0.7 + 0.5 * share(y), None, 2, along='HP_TURBOLASER_BOW_%02d' % (i + 1))
for i, y in enumerate((2810, 3190, 3570, 3950)):  # and along the wings' tips
    x = TIP_X - 46
    gun(x, y, roof_out(x) + 1, OUTWARD, 1.75, 'HP_TURBOLASER_WING_%02d' % (i + 1), 3, -0.12)
for i, (x, y) in enumerate(((1300, lead(1300) + 52), (1660, lead(1660) + 52))):
    gun(x, y, roof_out(x) + 1, 0.5, 1.5, None, 2, along='HP_ION_03')
for i in range(6):  # a row along each wing, and lighter ones on her root
    x = 1745
    gun(x, 2770 + 235 * i, roof_out(x) + 27, OUTWARD, 1.7, None, 2, -0.1, along='HP_TURBOLASER_WING_%02d' % (1, 1, 2, 3, 3, 4)[i])
    if i < 4:
        gun(891, 2720 + 370 * i, roof_in(891) + 37, OUTWARD, 1.05, None, 2, along='HP_TURBOLASER_WING_%02d' % (i + 1))
for i, y in enumerate(RIBS):  # ion cannons between the ribs' heads, over the trench
    block(RAIL[1] + 8, y - 124, RAIL[1] + 60, y - 76, 170, fall(240) + 34, 'dark', 'wall', 0, 4)
    gun(RAIL[1] + 34, y - 100, fall(240) + 40, 0.25, 1.35, 'HP_ION_%02d' % (i // 2 + 1) if i in (0, 2, 4) else None, 2, along=None if i in (0, 2, 4) else 'HP_ION_%02d' % (i // 2 + 1))
for y in (-1420, -300, 640):  # and a few beside the trench
    x = edge_of(y) + 20
    gun(x, y, deck(x, y) + 13, 0.1, 0.8, None, 2, along='HP_ION_01' if y < 640 else None)  # (the last stands against a wall: it can't turn)
gun(182, 2560, 224, math.pi - 0.3, 1.2, None, 2)


def within(o, x, y):
    """How deep inside an outline (counter-clockwise, near enough convex) a place lies."""
    o = o if ring_way(o) > 0 else o[::-1]
    return min(((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])) / max(1e-6, math.dist(a, b)) for a, b in zip(o, o[1:] + o[:1]))


q = random.Random(77)
for o, face in faces_of:  # lockers, vents and domes on the armour: small, low, few, and in ranks
    xs, ys = [c[0] for c in o], [c[1] for c in o]
    for i in range(int((max(ys) - min(ys)) / 150)):
        for j in range(int((max(xs) - min(xs)) / 118) + 1):
            x, y = min(xs) + 60 + 118 * j + (59 if i % 2 else 0) + q.uniform(-9, 9), min(ys) + 80 + 150 * i + q.uniform(-12, 12)
            if q.random() < 0.68 or within(o, x, y) < 42:
                continue
            z, k = face(x, y), q.random()
            if k < 0.72:  # a bar across her
                a, b = q.uniform(26, 46), q.uniform(7, 11)
                slab(rect(x - a / 2, y - b / 2, x + a / 2, y + b / 2), lambda u, v: face(u, v) - 2, lambda u, v, h=q.uniform(4, 7): face(u, v) + h, 'metal', 'metal_', 0, 1.2)
            elif k < 0.93:
                a = q.uniform(15, 22)
                slab(rect(x - a / 2, y - a / 2, x + a / 2, y + a / 2), lambda u, v: face(u, v) - 2, lambda u, v, h=q.uniform(8, 14): face(u, v) + h, 'dark', 'metal_', 0, 2)
            else:
                turned([(12, -2), (12, 4), (9, 7)], ['metal_', 'edge'], (x, y, z), (0, 0, 1), 12, 'hatch')
q = random.Random(15)
for o, face in faces_of:  # single lights round the plates' borders
    o = o if ring_way(o) > 0 else o[::-1]
    o = inset(o, [17] * len(o))
    for a, b in zip(o, o[1:] + o[:1]):
        n, k = math.dist(a, b), 30.0
        while k < n - 40:
            for i in range(q.choice((1, 1, 2, 3))):
                x, y = (a[j] + (b[j] - a[j]) * (k + 12 * i) / n for j in (0, 1))
                sparks.append((x, y, face(x, y) + 1.8, 3.6))
            k += q.uniform(70, 190)
shine()
q = random.Random(41)
y = -4200
while y < 930:  # blocks that break the line of the bow's edge, on both brims
    long_ = q.uniform(50, 190) * (0.45 + 0.55 * share(y))
    out_ = q.uniform(4, 15) * (0.4 + 0.6 * share(y))
    y1 = min(y + long_, 975)
    z_ = deck if q.random() < 0.6 else (lambda x, y: low(wide(y), y) + brim(x, y))
    slab([(wide(y) - 40, y), (wide(y) + out_, y), (wide(y1) + out_, y1), (wide(y1) - 40, y1)], lambda x, y, z_=z_: z_(min(x, wide(y)), y) - brim(x, y) - 3, lambda x, y, z_=z_: z_(min(x, wide(y)), y) + 3, 'dark', 'metal_', 0, 2)
    y = y1 + q.uniform(60, 260) * (0.5 + 0.5 * share(y))
say(len(parts), 'parts')
# last, what stands in the open sides: the bow's square-cut corners, the wings' edges, the neck's flanks
q = random.Random(61)
for (a, y), (b, _) in zip(((wide(REAR) - 40, REAR),) + ((880, REAR + 84), (490, REAR + 164)), STEPS):  # a row of tall housings in each step
    x = b + 14
    while x < a - 40:
        w = min(q.uniform(46, 120), a - 14 - x)
        z0, z1 = low(x + w, REAR) + 27, deck(x + w, REAR) - 27
        k = q.choice((0.55, 0.75, 1))
        block(x, y - 46, x + w, y - 40 + q.choice((8, 16, 24)), z0, z0 + (z1 - z0) * k, 'dark', 'block')
        x += w + q.uniform(6, 26)
for o, roof in ((OUTER[:-1], roof_out), ([(FOLD, aft(FOLD)), (716, 4235)], roof_in)):  # nothing bright: these face the light
    for a, b in zip(o, o[1:]):
        d = Vector(b) - Vector(a)
        n, s_ = Vector((d.y, -d.x)).normalized(), 14.0
        while s_ < d.length - 30:
            l = min(q.uniform(12, 64), d.length - s_ - 12, 24 if abs(d.x) > 0.3 * d.length else 99)  # short where the wing slopes
            m = Vector(a) + d.normalized() * (s_ + l / 2) - n * 9
            z, k = roof(m.x) - 0.63 * thick(m.x), q.choice((0.5, 0.8, 1.0))
            w = q.uniform(3, 11)
            block(m.x - l / 2, m.y - w, m.x + l / 2, m.y + w, z, z + 0.28 * thick(m.x) * k, 'deep', q.choice(('block', 'works')), math.atan2(d.y, d.x))
            s_ += l + q.uniform(8, 60)
y = 1050
while y < 2420:  # pods and trunks low along the neck
    l = q.uniform(24, 90)
    z = q.uniform(-80, -20)
    w = q.uniform(8, 30)
    block(730, y, 966 + waist(y + l / 2) + w, y + l, z, z + q.uniform(14, 44), q.choice(('dark', 'metal')), q.choice(('block', 'slot', 'metal_')), 0, 2)
    if q.random() < 0.5:
        pipe((968 + waist(y + l / 2) + w * 0.5, y - 40, z + 8), (968 + waist(y + l / 2) + w * 0.5, y + l + 50, z + 8), q.uniform(4, 8), 8)
    y += l + q.uniform(10, 50)
for i in range(16):  # lockers on the ledge beside the trench
    y = TRENCH + 90 + i * 146
    if y < REAR - 40:
        x = edge_of(y) + 20
        block(x - 7, y, x + 7, y + q.uniform(24, 60), deck(x, y) + 8, deck(x, y) + q.uniform(20, 27), 'dark', 'block', -math.atan(0.03), 1.5)

# ---- one half, cut at the middle; what can't be seen from anywhere goes ----------------------------------------------
def join(obs, name, cut=True):
    bpy.ops.object.select_all(action='DESELECT')
    for o in obs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]
    bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    ob.name = name
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    if cut:
        bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], dist=1e-3, plane_co=(0, 0, 0), plane_no=(1, 0, 0), clear_inner=True)
    for v in bm.verts:
        if cut and v.co.x < 0.02:
            v.co.x = 0  # both halves meet without a gap
    bmesh.ops.dissolve_degenerate(bm, dist=5e-3, edges=bm.edges)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.to_mesh(ob.data)
    bm.free()
    return ob


half, flare, single = join(parts, 'half'), join(flares, 'flare'), join(lone, 'single', False)
FLIP = Matrix.Diagonal((-1, 1, 1, 1))
SIDES = [Matrix.Identity(4), FLIP]
vs, fs = [], []
for m, ob in ((SIDES[0], half), (FLIP, half), (SIDES[0], single)):
    k = len(vs)
    vs += [m @ v.co for v in ob.data.vertices]
    fs += [[j + k for j in p.vertices] for p in ob.data.polygons]
tree = BVHTree.FromPolygons(vs, fs)
RAYS = []
for i in range(64):
    z = 1 - 2 * (i + 0.5) / 64
    t = i * 2.399963
    RAYS.append(Vector((math.sqrt(1 - z * z) * math.cos(t), math.sqrt(1 - z * z) * math.sin(t), z)))
RAYS.sort(key=lambda d: -d.z)  # most of her looks up
seen = lambda p, n: any(d.dot(n) > 0.03 and tree.ray_cast(p, d)[0] is None for d in RAYS)


def cull(ob):
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    gone = []
    for f in bm.faces:
        n = f.normal
        a_, b_, c_ = (v.co for v in f.verts)
        m = min(40, 2 + int(max(e.calc_length() for e in f.edges) / 24))  # the longer the face, the more places on it are tried
        c = f.calc_center_median()
        if any(seen(v.co + (c - v.co) * k + n * 0.25, n) for v in f.verts for k in (0.03, 0.12)):
            continue
        if not any(seen(a_ + (b_ - a_) * ((i + 0.33) / m) + (c_ - a_) * ((j + 0.33) / m) + n * 0.25, n) for i in range(m) for j in range(m - i)):
            gone.append(f)
    bmesh.ops.delete(bm, geom=gone, context='FACES')
    bm.to_mesh(ob.data)
    bm.free()
    return len(gone)


gone = cull(half) * 2 + cull(single)
for ob in (half, flare, single):
    ob.data.polygons.foreach_set('use_smooth', [True] * len(ob.data.polygons))
    ob.data.set_sharp_from_angle(angle=D(32))
say('whole', len(half.data.polygons) * 2 + len(single.data.polygons), 'triangles;', gone, 'hidden ones dropped')


def kinds_of(me):
    a = np.empty(len(me.polygons), dtype=np.int32)
    me.attributes['kind'].data.foreach_get('value', a)
    return a


if os.environ.get('SHAPE_ONLY'):
    TONES = dict(armour=0.34, pale=0.4, dark=0.20, deep=0.05, under=0.27, metal=0.16, roof=0.2, edge=0.42, wall=0.28, slot=0.05, block=0.07, works=0.06, rib=0.3, nozzle=0.2, inner=0.4, lip=0.5, glass=0.6, metal_=0.17, fire=0.9, flare=0, hatch=0.2, gunmetal=0.2)
    other = bpy.data.objects.new('other', half.data)
    other.matrix_world = FLIP
    scene.collection.objects.link(other)
    flare.hide_render = True
    for ob in (half, single):
        tone = ob.data.attributes.new('tone', 'FLOAT', 'FACE')
        tone.data.foreach_set('value', np.array([TONES[k] for k in KINDS])[kinds_of(ob.data)])
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    w_ = bpy.data.worlds.new('w')
    scene.world = w_
    w_.use_nodes = True
    w_.node_tree.nodes['Background'].inputs[0].default_value = (0.13, 0.14, 0.17, 1)
    sun = bpy.data.objects.new('s', bpy.data.lights.new('s', 'SUN'))
    sun.data.energy, sun.data.angle = 3.6, 0.02
    sun.rotation_euler = Vector((0.55, -0.35, 0.62)).to_track_quat('Z', 'Y').to_euler()
    scene.collection.objects.link(sun)
    cam = bpy.data.objects.new('c', bpy.data.cameras.new('c'))
    scene.collection.objects.link(cam)
    scene.camera = cam
    cam.data.clip_start, cam.data.clip_end = 10, 200000
    mt = bpy.data.materials.new('clay')
    mt.use_nodes = True
    at = mt.node_tree.nodes.new('ShaderNodeAttribute')
    at.attribute_name = 'tone'
    b = mt.node_tree.nodes['Principled BSDF']
    mt.node_tree.links.new(at.outputs['Fac'], b.inputs['Base Color'])
    b.inputs['Roughness'].default_value = 0.6
    half.data.materials.clear()
    half.data.materials.append(mt)
    scene.view_settings.view_transform = 'Standard'
    scene.cycles.samples = 12
    scene.cycles.use_denoising = True
    want = os.environ['SHAPE_VIEWS'].split(',') if os.environ.get('SHAPE_VIEWS') else None
    views = [(n, tuple(Vector(at_) + Vector(d).normalized() * dist), at_, 28) for n, d, dist, at_ in (
        ('tq', (-0.6, -0.8, 0.45), 16000, (0, 0, 0)), ('top', (0, -0.001, 1), 19500, (0, 0, 0)), ('side', (-1, 0, 0), 19000, (0, 0, 0)), ('rear', (0, 1, 0.12), 11000, (0, 0, 0)), ('below', (-0.35, 0.6, -0.6), 13000, (0, 0, 0)),
        ('neck', (-0.55, 0.7, 0.6), 4200, (0, 1500, 100)), ('stern', (-0.45, 0.9, 0.5), 5200, (0, 3300, 0)), ('engines', (0.35, 1, -0.25), 5200, (0, 4000, 0)), ('bow', (-0.6, -0.5, 0.5), 5200, (300, -500, 0)))]
    views += [tuple(v) for v in json.load(open(os.environ['SHAPE_CAMS']))] if os.environ.get('SHAPE_CAMS') else []
    for name, at_, look, angle in views:
        if want and name not in want:
            continue
        cam.location = at_
        cam.rotation_euler = (0, 0, 0) if name == 'top' else (Vector(at_) - Vector(look)).to_track_quat('Z', 'Y').to_euler()
        if name == 'top':  # lying on her side, to fill the picture
            cam.rotation_euler = (0, 0, D(90))
        cam.data.angle = D(angle)
        scene.render.resolution_x, scene.render.resolution_y = 1600, 900
        scene.render.filepath = os.path.join(os.environ['SHAPE_ONLY'], name + '.png')
        bpy.ops.render.render(write_still=True)
    sys.exit()

# ---- the sheet's drawings ------------------------------------------------------------------------------------------------
class Ink:
    """The whole sheet, drawn at its full size: what stands out, how light, how bare the edges, how glossy, and what shines."""

    def __init__(self):
        self.height, self.rim = (np.zeros((FULL, FULL), np.float32) for _ in range(2))
        self.tone, self.gloss = (np.ones((FULL, FULL), np.float32) for _ in range(2))
        self.col, self.lamp = (np.zeros((FULL, FULL, 3), np.float32) for _ in range(2))


ink = Ink()


def value_noise(h, w, cy, cx, rng):
    """Smooth noise on cells of cy by cx texels that meets itself at the sides."""
    ny, nx = max(1, round(h / cy)), max(1, round(w / cx))
    g = rng.random((ny, nx)).astype(np.float32)
    y, x = np.arange(h) * ny / h, np.arange(w) * nx / w
    y0, x0 = y.astype(int), x.astype(int)
    fy, fx = y - y0, x - x0
    fy, fx = (f * f * (3 - 2 * f) for f in (fy, fx))
    a, b = g[y0 % ny], g[(y0 + 1) % ny]
    a, b = (r[:, x0 % nx] * (1 - fx) + r[:, (x0 + 1) % nx] * fx for r in (a, b))
    return (a * (1 - fy[:, None]) + b * fy[:, None]).astype(np.float32)


class Field:
    """One drawing on the sheet, in units from its corner. A strip runs round: what leaves it on the right comes in on the left."""

    def __init__(self, x, y, w, h, seed, base, gloss=0.5, wrap=False):
        self.x, self.y, self.w, self.h, self.wrap = x, y, w, h, wrap
        self.r, self.rng = random.Random(seed), np.random.default_rng(seed)
        self.at = (slice(y, y + h), slice(x, x + w))
        ink.col[self.at] = base
        ink.gloss[self.at] = gloss

    W = property(lambda s: s.w / PX)
    H = property(lambda s: s.h / PX)

    def cuts(self, x0, y0, x1, y1):
        """The texels of a box given in units."""
        a, b = int(round(x0 * PX)), max(int(round(x0 * PX)) + 1, int(round(x1 * PX)))
        c, d = max(0, int(round(y0 * PX))), min(self.h, max(int(round(y0 * PX)) + 1, int(round(y1 * PX))))
        if d <= c:
            return
        rows = slice(self.y + c, self.y + d)
        if self.wrap:
            for k in (-self.w, 0, self.w):
                u, v = max(0, a + k), min(self.w, b + k)
                if v > u:
                    yield rows, slice(self.x + u, self.x + v)
        else:
            a, b = max(0, a), min(self.w, b)
            if b > a:
                yield rows, slice(self.x + a, self.x + b)

    def fill(self, box, height=None, tone=None, rim=None, gloss=None, times=None):
        for c in self.cuts(*box):
            if height is not None:
                ink.height[c] = height
            if tone is not None:
                ink.tone[c] = tone
            if times is not None:
                ink.tone[c] *= times
            if rim is not None:
                ink.rim[c] = rim
            if gloss is not None:
                ink.gloss[c] = gloss

    def groove(self, x0, y0, x1, y1, g=1.0, deep=0.55, dark=0.5, worn=0.5):
        """A seam round a plate and the worn edge just inside it."""
        e = 0.45
        for b in ((x0 + g, y0 + g, x1 - g, y0 + g + e), (x0 + g, y0 + g, x0 + g + e, y1 - g), (x0 + g, y1 - g - e, x1 - g, y1 - g), (x1 - g - e, y0 + g, x1 - g, y1 - g)):
            self.fill(b, rim=worn)
        for b in ((x0, y0, x1, y0 + g), (x0, y1 - g, x1, y1), (x0, y0, x0 + g, y1), (x1 - g, y0, x1, y1)):
            self.fill(b, -deep, dark, 0)

    def raised(self, x0, y0, x1, y1, h, tone=1.0, worn=0.8):
        self.fill((x0 - 0.9, y0 - 0.9, x1 + 0.9, y1 + 0.9), times=0.62)  # its own shadow round its foot
        self.fill((x0, y0, x1, y1), h, tone, 0)
        e = 0.5
        for b in ((x0, y0, x1, y0 + e), (x0, y0, x0 + e, y1), (x0, y1 - e, x1, y1), (x1 - e, y0, x1, y1)):
            self.fill(b, rim=worn)

    def line(self, pts, wide=1.0, deep=0.5, dark=0.5, pale=0.6):
        """A cut through these points, with a light lower lip."""
        P = np.array(pts) * PX
        a, b = np.floor(P.min(0) - 6).astype(int), np.ceil(P.max(0) + 6).astype(int)
        a, b = np.maximum(a, 0), np.minimum(b, (self.w, self.h))
        if (b <= a).any():
            return
        X, Y = np.meshgrid(np.arange(a[0], b[0]) + 0.5, np.arange(a[1], b[1]) + 0.5)
        dist_, low_ = np.full(X.shape, 99.0), np.full(X.shape, 99.0)
        for p, q in zip(P, P[1:]):
            d = q - p
            for k, off in ((0, 0), (1, wide * PX * 0.95)):
                t = np.clip(((X - p[0]) * d[0] + (Y - off - p[1]) * d[1]) / max(1e-6, d @ d), 0, 1)
                f = np.hypot(X - p[0] - t * d[0], Y - off - p[1] - t * d[1])
                if k:
                    low_ = np.minimum(low_, f)
                else:
                    dist_ = np.minimum(dist_, f)
        on, lip = (np.clip(wide * PX / 2 + 0.5 - f, 0, 1) for f in (dist_, low_))
        c = (slice(self.y + a[1], self.y + b[1]), slice(self.x + a[0], self.x + b[0]))
        ink.rim[c] = np.maximum(ink.rim[c], lip * pale) * (1 - on)
        ink.height[c] = ink.height[c] * (1 - on) - deep * on
        ink.tone[c] *= 1 - on * (1 - dark)

    def lamps(self, x, y, n, rows=1, chance=0.75, power=1.0):
        """A row of small windows, each one or two texels of the light map and set square on them, so that they stay crisp."""
        x, y = (round(v * PX / 2) * 2 for v in (x, y))
        for j in range(rows):
            for i in range(n):
                if self.r.random() < chance:
                    k = power * self.r.uniform(0.8, 1.6)
                    hue = (0.42, 0.72, 1.0) if self.r.random() < 0.5 else (0.86, 0.94, 1.0)
                    u, v = x + i * 6, y + j * 12
                    for c in self.cuts(u / PX, v / PX, (u + (4 if self.r.random() < 0.2 else 2)) / PX, (v + 2) / PX):
                        ink.lamp[c] = [k * v for v in hue]
                        ink.tone[c] = 0.4

    def spill(self, much):
        """The light the windows throw about them."""
        b = ink.lamp[self.at].copy()
        for s_ in (1, 2, 4, 7):
            for ax in (0, 1):
                b = (b + np.roll(b, s_, ax) + np.roll(b, -s_, ax)) / 3
        ink.lamp[self.at] += b * much * np.array([0.6, 0.85, 1.0], np.float32)

    def age(self, cloud=0.10, streak=0.10, fleck=0.08, chips=0.55, shine=0.76):
        """What years do: clouds, streaks along the plates, grain, and bare metal at the edges."""
        h, w, rng = self.h, self.w, self.rng
        c = value_noise(h, w, 150, 260, rng) * 0.5 + value_noise(h, w, 60, 90, rng) * 0.3 + value_noise(h, w, 22, 30, rng) * 0.2
        s = value_noise(h, w, 5, 210, rng) * 0.6 + value_noise(h, w, 2.4, 90, rng) * 0.4
        f = value_noise(h, w, 2, 2, rng) * 0.6 + value_noise(h, w, 5, 5, rng) * 0.4
        t = ink.tone[self.at] * (1 + cloud * (c - 0.5) * 2) * (1 - streak * np.clip(s * 2.2 - 1.0, 0, 1)) * (1 + fleck * (f - 0.5) * 2)
        wear = np.clip(c * 1.6 + f * 1.1 - 0.75, 0.12, 1)
        rim = ink.rim[self.at] * wear
        ink.tone[self.at] = t * (1 + chips * rim)
        ink.gloss[self.at] = np.clip(ink.gloss[self.at] * (1 - shine / 2 + shine * c) * np.clip(ink.tone[self.at], 0.35, 1.25) + 0.35 * rim, 0, 1)
        ink.height[self.at] += 0.035 * f


# her colours: black armour as metal has it, never quite black: plates, darker plates, the works, and what lies below
ARMOUR, PALE, DARK, DEEP, UNDER, METAL = (np.array(c) for c in ((0.218, 0.227, 0.252), (0.282, 0.293, 0.322), (0.148, 0.155, 0.176), (0.070, 0.075, 0.088), (0.178, 0.185, 0.206), (0.180, 0.187, 0.205)))


def plating(F, big, small_, box, fuss=1.0, spread_=0.075, deep=0.55, lines=5, bars=8, soft=0.5, fine=False):
    """Armour: split and split again into long plates; some carry finer ones, lids or vents; cut lines run on across them."""
    r = F.r
    base = r.gauss(1, 0.02)
    X0, Y0, X1, Y1 = box

    def leaf(x0, y0, x1, y1):
        dx, dy = x1 - x0, y1 - y0
        tone = base * max(0.8, min(1.2, r.gauss(1, spread_))) * ((0.94 if fine else 0.84) if r.random() < 0.7 * spread_ else 1)
        # the outermost plates run on past the tile's edge, for the smaller copies of the sheet
        a, b, c, d = (-99 if x0 <= X0 + 0.1 else x0), (-99 if y0 <= Y0 + 0.1 else y0), (F.W + 99 if x1 >= X1 - 0.1 else x1), (F.H + 99 if y1 >= Y1 - 0.1 else y1)
        F.fill((a, b, c, d), 0, tone, 0)
        F.groove(a, b, c, d, 0.95, deep, soft, 0.55)
        if fine:  # a second, finer layer that only shows from near by
            nx, ny = max(1, round(dx / r.uniform(17, 30))), max(1, round(dy / r.uniform(9, 15)))
            for i in range(nx):
                for j in range(ny):
                    u, v = x0 + 1 + (dx - 2) * i / nx, y0 + 1 + (dy - 2) * j / ny
                    F.fill((u, v, u + (dx - 2) / nx, v + (dy - 2) / ny), tone=tone * r.uniform(0.975, 1.025))
                    if i:
                        F.fill((u, v, u + 0.5, v + (dy - 2) / ny), -0.14, tone * 0.86)
                    if j:
                        F.fill((u, v, u + (dx - 2) / nx, v + 0.5), -0.14, tone * 0.86)
        k = r.random() / fuss
        if k < 0.13 and dx > 14 and dy > 8:
            nx, ny = max(1, round(dx / r.uniform(9, 16))), max(1, round(dy / r.uniform(5, 9)))
            for i in range(nx):
                for j in range(ny):
                    if r.random() < 0.85:
                        u, v = x0 + 1.4 + (dx - 2.8) * i / nx, y0 + 1.4 + (dy - 2.8) * j / ny
                        F.fill((u, v, u + (dx - 2.8) / nx, v + (dy - 2.8) / ny), tone=tone * r.uniform(0.82, 1.1))
                        F.groove(u, v, u + (dx - 2.8) / nx, v + (dy - 2.8) / ny, 0.5, 0.25, 0.66, 0.25)
        elif k < 0.32 and dx > 12 and dy > 7:
            for _ in range(r.randint(1, 3)):
                a, b = r.uniform(3, 9), r.uniform(2, 5)
                u, v = r.uniform(x0 + 2, max(x0 + 2, x1 - 2 - a)), r.uniform(y0 + 2, max(y0 + 2, y1 - 2 - b))
                F.raised(u, v, u + a, v + b, 0.7, tone * r.uniform(0.75, 1.12), 0.5)
        elif k < 0.40 and dy > 7 and dx > 16:
            b = r.uniform(3, min(7, dy - 3))
            v, u = r.uniform(y0 + 1.6, y1 - 1.6 - b), r.uniform(x0 + 2, x0 + dx * 0.4)
            for i in range(min(9, int((x1 - 2 - u) / 1.9))):
                F.fill((u + i * 1.9, v, u + i * 1.9 + 0.95, v + b), -0.5, 0.45, 0)
        elif k < 0.55:
            v = r.uniform(y0 + dy * 0.25, y1 - dy * 0.25)
            F.fill((x0 + 1, v, x1 - 1, v + 0.5), -0.3, tone * 0.66)

    def split(x0, y0, x1, y1):
        dx, dy = x1 - x0, y1 - y0
        if (dx <= big[0] and dy <= big[1] and r.random() < 0.7) or (dx < small_[0] * 1.6 and dy < small_[1] * 1.6):
            return leaf(x0, y0, x1, y1)
        snap = lambda v: round(v * PX) / PX
        if dx / small_[0] > dy / small_[1]:
            m = snap(x0 + dx * r.uniform(0.3, 0.7))
            split(x0, y0, m, y1)
            split(m, y0, x1, y1)
        else:
            m = snap(y0 + dy * r.uniform(0.32, 0.68))
            split(x0, y0, x1, m)
            split(x0, m, x1, y1)

    split(*box)
    for _ in range(lines):  # lines that run along, step aside and run on
        x, y = r.uniform(X0 + 8, X1 - 120), r.uniform(Y0 + 14, Y1 - 14)
        pts = [(x, y)]
        for _ in range(r.randint(2, 4)):
            x += r.uniform(24, 80)
            pts.append((x, y))
            d = r.uniform(5, 13) * r.choice((-1, 1))
            if not Y0 + 6 < y + d < Y1 - 6:
                d = -d
            x, y = x + abs(d), y + d
            pts.append((x, y))
        pts = [p for p in pts if p[0] < X1 - 4]
        if len(pts) > 1:
            F.line(pts, 1.0, 0.5, 0.5, 0.75)
    for _ in range(bars):  # and small bars that catch the light
        a, b = r.uniform(8, 26), r.uniform(1.4, 2.6)
        if r.random() < 0.25:
            a, b = b, a * 0.6
        x, y = r.uniform(X0 + 3, X1 - 3 - a), r.uniform(Y0 + 3, Y1 - 3 - b)
        F.raised(x, y, x + a, y + b, 1.0, base * r.choice((0.7, 1.2, 1.7)), 1.6)


def works(F, dense=1.0, lit=1.0, tones=(0.55, 1.5)):
    """Machinery seen from above: blocks on blocks, ducts, and windows in broken rows."""
    r, A = F.r, F.W * F.H
    F.fill((0, 0, F.W, F.H), -1.2, 0.55, 0)
    for size, count, h0 in ((46, 0.7e-3, 0.6), (24, 2.6e-3, 1.3), (12, 6.5e-3, 1.9), (6, 1.1e-2, 2.3)):
        for _ in range(int(A * count * dense)):
            a, b = r.uniform(0.35, 1) * size, r.uniform(0.3, 1) * size * 0.8
            x, y = r.uniform(-4, F.W - a * 0.7), r.uniform(-4, F.H - b * 0.7)
            F.raised(x, y, x + a, y + b, h0 * r.uniform(0.3, 1.1), r.uniform(*tones), 0.8)
    for _ in range(int(A * 7e-4 * dense)):
        a, y, x, b = r.uniform(30, 130), r.uniform(2, F.H - 8), r.uniform(-10, F.W - 40), r.uniform(1.4, 3.2)
        for i, (h, t) in enumerate(((1.4, 0.8), (2.6, 1.35), (1.4, 0.7))):
            F.fill((x, y + i * b / 3, x + a, y + (i + 1) * b / 3), h, t, 0.3 * (i == 1))
    for _ in range(int(A * 4.2e-3 * lit)):
        F.lamps(r.uniform(3, F.W - 26), r.uniform(3, F.H - 9), r.randint(3, 10), rows=r.choice((1, 1, 1, 2)), chance=0.7)


def foot(F, dark, lip=0.0, power=1.0):
    """A wall's light: dark at its foot, whole at its lip."""
    t = np.linspace(1, 0, F.h, dtype=np.float32)[:, None]
    ink.tone[F.at] *= dark + (1 - dark) * np.clip(t * 1.25, 0, 1) ** power + lip * np.clip(1 - (1 - t) * F.h / 7, 0, 1)


def draw():
    inside = (PADX / PX, PADY / PX, PADX / PX + CELL[0], PADY / PX + CELL[1])
    for k, (name, base) in enumerate((('armour', ARMOUR), ('pale', PALE))):
        for i, (x, y, w, h) in enumerate(TILES[name]):
            F = Field(x, y, w, h, 100 + 20 * k + i, base, 0.44)
            plating(F, *(((190, 84), (72, 34)) if i % 2 == 0 else ((140, 60), (52, 24))), inside, (0.2, 0.35, 0.25, 0.4)[i % 4], 0.014, 0.3, lines=3, bars=7, soft=0.78, fine=True)
            F.age(0.04, 0.05, 0.07, 0.55, 0.3)
    for i, (x, y, w, h) in enumerate(TILES['dark']):
        F = Field(x, y, w, h, 200 + i, DARK, 0.32)
        plating(F, (170, 70), (60, 26), inside, 0.4, 0.02, 0.4, lines=4, bars=5, soft=0.72, fine=True)
        F.age(0.05, 0.08, 0.08, 0.55, 0.3)
    for i, (x, y, w, h) in enumerate(TILES['deep']):
        F = Field(x, y, w, h, 300 + i, DEEP, 0.24)
        works(F, 1.0, 1.0 if i < 4 else 0.35)
        F.spill(2.6)
        F.age(0.2, 0.1)
    for i, (x, y, w, h) in enumerate(TILES['under']):
        F = Field(x, y, w, h, 400 + i, UNDER, 0.45)
        plating(F, (260, 100), (90, 30), inside, 0.03, 0.014, 0.35, lines=5, bars=0, soft=0.7, fine=True)
        F.age(0.09, 0.12)
    for i, (x, y, w, h) in enumerate(TILES['metal']):
        F = Field(x, y, w, h, 500 + i, METAL, 0.34)
        plating(F, (60, 22), (15, 7), inside, 1.8, 0.12, 0.6, lines=3, bars=18)
        F.age(0.12, 0.1)
    x, y, w, h = TILES['roof'][0]
    F = Field(x, y, w, h, 600, DARK * 1.1, 0.55)
    F.fill((0, 0, F.W, F.H), 0, 0.9, 0)
    for i in range(int(F.W / 7.5)):  # slats
        F.raised(i * 7.5, -9, i * 7.5 + 5.2, F.H + 9, 1.6, F.r.uniform(0.85, 1.15), 0.7)
    for i in range(9):
        F.fill((-9, 14 + i * 25, F.W + 9, 17 + i * 25), -0.8, 0.4, 0)
    F.age()

    strip = lambda n, seed, base, gloss=0.5: Field(0, STRIPS[n][0], FULL, STRIPS[n][1], seed, base, gloss, True)

    def bays(F, sizes):
        """Lengths along a strip that fill it once round."""
        x, got = 0.0, []
        while x < F.W - sizes[1] * 1.3:
            a = F.r.uniform(*sizes)
            got.append((x, x + a))
            x += a
        return got + [(x, F.W)]

    F = strip('edge', 700, ARMOUR * 0.98, 0.5)  # the border round a plate's face: its outer edge is at the foot of the strip
    H = F.H
    for a, b in bays(F, (26, 90)):
        F.fill((a, 0, b, H), 0, F.r.gauss(1.04, 0.05), 0)
        F.fill((a, 0, a + 0.9, H), -0.5, 0.55, 0)
        if F.r.random() < 0.3:
            F.raised(a + 5, H * 0.4, a + F.r.uniform(9, 20), H * 0.62, 0.8, 0.8)
    F.fill((0, 0, F.W, 2.6), -0.9, 0.42, 0)  # the seam on its inner side
    F.fill((0, 2.6, F.W, 3.4), rim=1.2)
    F.fill((0, H - 5.4, F.W, H - 4.4), -0.4, 0.62, 0)
    F.fill((0, H - 4.4, F.W, H), rim=0.55)
    F.age(0.16)

    F = strip('wall', 701, ARMOUR * 0.92, 0.5)
    H = F.H
    for a, b in bays(F, (14, 60)):
        F.fill((a, 0, b, H), 0, F.r.gauss(0.95, 0.07), 0)
        F.fill((a, H * 0.2, a + 0.9, H), -0.6, 0.5, 0)
        k = F.r.random()
        if k < 0.35:
            F.raised(a + 3, H * 0.36, b - 3, H * 0.66, 0.9, F.r.uniform(0.75, 1.1))
        elif k < 0.55:
            for i in range(int((b - a - 5) / 2.4)):
                F.fill((a + 3 + i * 2.4, H * 0.4, a + 4.2 + i * 2.4, H * 0.7), -0.7, 0.4, 0)
    F.fill((0, H * 0.17, F.W, H * 0.17 + 1.3), -0.8, 0.42, 0)
    F.fill((0, H * 0.78, F.W, H * 0.78 + 1.0), -0.6, 0.5, 0)
    F.fill((0, 0, F.W, 1.4), rim=1.0)
    foot(F, 0.55)
    F.age(0.2, 0.05)

    for n, seed, lit in (('slot', 702, 0.55), ('block', 703, 0.8), ('works', 704, 0.0)):
        F = strip(n, seed, DEEP * (1.35 if n == 'slot' else 1.7 if n == 'block' else 1.5), 0.4)
        H, r = F.H, F.r
        if n == 'block':
            for a, b in bays(F, (9, 34)):
                t = r.uniform(0.7, 1.25)
                F.fill((a, 0, b, H), 0, t, 0)
                F.fill((a, 0, a + 0.9, H), -0.9, 0.5, 0)
                for _ in range(r.randint(0, 3)):
                    v = r.uniform(4, H - 12)
                    F.raised(a + 2, v, max(a + 5, b - r.uniform(2, 8)), v + r.uniform(2, 9), 1.1, t * r.uniform(0.7, 1.35))
            for v in (0.24, 0.56, 0.8):
                F.fill((0, H * v, F.W, H * v + 1.2), -0.9, 0.45, 0)
        else:
            works(F, 1.7, 0, (0.6, 1.4))
            for v in ((0.33, 0.66) if n == 'slot' else (0.5,)):
                F.fill((0, H * v, F.W, H * v + 2.2), 2.2, 1.35, 0.5)
        v = 5.5
        while lit and v < H - 9:  # deck over deck, long rows of windows with dark between
            x = r.uniform(0, 20)
            while x < F.W - 12:
                k = r.uniform(14, 75)
                if r.random() < lit:
                    F.lamps(x, v, int(k * PX / 6), chance=0.72)
                x += k + r.uniform(4, 22)
            v += 5.4545
        if lit:
            F.spill(1.8)
        F.fill((0, 0, F.W, 1.3), 0.6, 1.3, 1.0)
        foot(F, 0.35)
        if n == 'slot':  # its brim shades it from above as well
            ink.tone[F.at] *= np.clip(np.linspace(0.45, 1.9, F.h, dtype=np.float32), 0, 1)[:, None]
        F.age(0.2, 0.05)

    F = strip('rib', 705, ARMOUR * 0.84, 0.16)  # long laminations
    H, y = F.H, 0.0
    while y < H:
        b = F.r.uniform(3, 7)
        F.fill((0, y, F.W, y + b), F.r.choice((0, 0.6, 1.2)), F.r.uniform(0.85, 1.12), 0)
        F.fill((0, y, F.W, y + 0.5), rim=0.9)
        F.fill((0, y + b - 0.9, F.W, y + b), -0.7, 0.45, 0)
        y += b
    for a, b in bays(F, (40, 160)):
        F.fill((a, 0, a + 0.9, H), -0.6, 0.55, 0)
    foot(F, 0.75)
    ink.rim[F.at] *= 0.6
    F.age(0.15)

    for n, seed, base, gloss in (('nozzle', 706, METAL * 1.0, 0.62), ('metal_', 707, METAL * 0.95, 0.36)):
        F = strip(n, seed, base, gloss)
        H, r = F.H, F.r
        for a, b in bays(F, (10, 26) if n == 'nozzle' else (6, 40)):
            t = r.gauss(1, 0.09)
            F.fill((a, 0, b, H), 0, t, 0)
            F.fill((a, 0, a + 0.9, H), -0.7, 0.5, 0)
            if r.random() < 0.4:
                F.raised(a + 2.5, H * 0.3, b - 2, H * r.uniform(0.45, 0.8), 0.9, t * r.uniform(0.7, 1.15))
        for v in (0.12, 0.86):
            F.fill((0, H * v, F.W, H * v + 1.3), -0.7, 0.45, 0)
        F.age(0.22, 0.05)

    F = strip('inner', 708, METAL * 0.8, 0.4)  # inside a nozzle: the lip is at the foot of the strip, the fire at its top
    for a, b in bays(F, (7, 9)):
        F.fill((a, 0, a + 1.3, F.H), 0.8, 1.12, 0.2)
    F.age(0.1, 0.0)
    t = np.linspace(1, 0, F.h, dtype=np.float32)[:, None, None]
    ink.lamp[F.at] = (np.array([0.26, 0.52, 1.0]) * t**0.75 * 0.62) * (0.72 + 0.28 * ink.tone[F.at] / ink.tone[F.at].max())[..., None]
    ink.col[F.at] *= 1 - 0.95 * t**0.7  # deep inside only the fire shows, or its edge would

    F = strip('lip', 709, ARMOUR * 1.75, 0.8)  # worn edges
    for a, b in bays(F, (20, 120)):
        F.fill((a, 0, b, F.H), 0, F.r.uniform(0.82, 1.1), 0.3)
        F.fill((a, 0, a + 0.8, F.H), -0.3, 0.55, 0)
    F.age(0.4, 0.3, 0.2, 0.4)
    F = strip('glass', 710, DARK, 0.6)
    F.fill((0, 0, F.W, F.H), 0, 0.8, 0)
    F.fill((0, F.H * 0.26, F.W, F.H * 0.76), -0.6, 0.3, 0, 0.9)
    for v in (0.32, 0.56):
        F.lamps(0, F.H * v, int(F.w / 6), chance=0.82)
    F.spill(0.8)
    F.age(0.1, 0.0)

    u = np.linspace(-1, 1, 512, dtype=np.float32)
    X, Y = np.meshgrid(u, u)
    R, A = np.hypot(X, Y) / 0.977, np.arctan2(Y, X)
    x, y, w = DISCS['fire']
    c = (slice(y, y + w), slice(x, x + w))
    heat = np.clip(1 - R**1.35, 0, 1) * (0.975 + 0.025 * np.cos(A * 24) * np.clip(R * 1.4 - 0.4, 0, 1))
    ink.col[c], ink.gloss[c] = 0.02, 0  # white only at the very middle, and at the rim the colour of the nozzle's wall there
    ink.lamp[c] = np.array([0.16, 0.32, 0.61]) * (1 - heat[..., None]) + np.array([0.76, 0.87, 0.97]) * heat[..., None]
    ink.lamp[c] *= (R < 0.992)[..., None]  # its rim lies under the nozzle's own light: the two together would draw a ring
    x, y, w = DISCS['flare']
    c = (slice(y, y + w), slice(x, x + w))
    ink.col[c], ink.gloss[c] = 0, 0
    ink.lamp[c] = (np.clip(1 - R, 0, 1) ** 1.8 * 0.45)[..., None] * np.array([0.36, 0.61, 1.0])
    for n in ('hatch', 'gunmetal'):
        x, y, w = DISCS[n]
        F = Field(x, y, w, w, 800, METAL * 0.8, 0.22)
        ink.tone[F.at] = 0.85 + 0.25 * (R < 0.62) - 0.4 * (np.abs(R - 0.64) < 0.03) - 0.35 * (np.abs(R - 0.9) < 0.02) - 0.3 * ((np.abs((A / (math.pi / 4)) % 1 - 0.5) * R < 0.02) & (R > 0.64))
        ink.height[F.at] = 2.0 * (R < 0.62)
        F.age()


def smaller(a):
    while a.shape[0] > SIZE:
        a = coral.halve(a)
    return a


if not os.environ.get('MODEL_ONLY'):
    draw()
    h = ink.height
    dx, dy = ((np.roll(h, -1, a) - np.roll(h, 1, a)) * 0.5 * PX for a in (1, 0))
    n = np.stack([-dx * 0.62, -dy * 0.62, np.ones_like(dx)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    col = np.clip(ink.col * ink.tone[..., None], 0, 1)
    x, y, w, _ = TILES['armour'][0]
    say('colour on armour', [round(float(c), 3) for c in col[y:y + 512, :].mean((0, 1))])
    save_dds(NAME, smaller(np.concatenate([col, np.zeros_like(col[..., :1])], -1)))
    save_dds(NAME + '_B', smaller(np.concatenate([n * 0.5 + 0.5, np.clip(ink.gloss, 0, 1)[..., None]], -1)), True)
    save_png(NAME + '_L', coral.halve(smaller(ink.lamp)))

# ---- the model file -------------------------------------------------------------------------------------------------------
place('HP_BRIDGE', (0, 2350, 290))
place('HP_SHIELD_GENERATOR', (0, 1960, 240))
place('HP_ENGINE_CENTRE', (0, ENGINES[0][4], ENGINES[0][2]))
for name, x, z, r, y in ENGINES[1:]:
    if not name.startswith('SMALL'):
        place(f'HP_ENGINE_{name}_R', (x, y, z))
        place(f'HP_ENGINE_{name}_L', (-x, y, z))
place('HP_HANGAR', (0, (BAY[1] + BAY[2]) / 2, low_keel(500) + 30), 0, -1)
place('HP_TRACTOR_BEAM', (0, -1010, low_keel(-1010) - 12), 0, -1)
NAMES = [b[0] for b in BONES]
assert len(set(NAMES)) == len(NAMES)

flare_from = len(half.data.polygons)  # the soft light behind the engines only shines
bpy.ops.object.select_all(action='DESELECT')
half.select_set(True)
flare.select_set(True)
bpy.context.view_layer.objects.active = half
bpy.ops.object.join()
me = half.data
kind = kinds_of(me)
GLOWS = [KIND[k] for k in ('deep', 'slot', 'block', 'inner', 'glass', 'fire', 'flare')]
sk = kinds_of(single.data)
ALONE = [Matrix.Identity(4)]
at_f = np.arange(len(me.polygons))
CORE = (('fire', 146, 4290.0), ('flare', 350, 4500.0))  # see core()
middle = np.isin(kind, [KIND['fire'], KIND['flare']]) & np.array([min(abs(p.center[1] - c[2]) for c in CORE) < 0.4 for p in me.polygons])


def core():
    """The middle engine's fire and its soft light, whole: cut down the middle like the rest, the cut shows as a hair across the light."""
    p = Part()
    _, x, z, r, y = ENGINES[0]
    for name, r, y in CORE:
        t = [2 * math.pi * (i + 0.5) / 36 for i in range(36)]
        p.disc([p.v((x - r * math.cos(a), y + 0.6, z + r * math.sin(a))) for a in t], name, [(math.cos(a), math.sin(a)) for a in t])
    ob = p.done(True)
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.normal_update()
    assert all(f.normal.y > 0.9 for f in bm.faces)
    bm.to_mesh(ob.data)
    bm.free()
    return geometry(*corners(ob.data, np.ones(len(ob.data.polygons), bool)), [Matrix.Identity(4)])


def pieces(me, faces, lift=0.0, sides=SIDES):
    """All of her, from bow to stern in as many lengths as keep each under the format's limit of corners."""
    out_, order = [], np.flatnonzero(faces)[np.argsort(np.array([p.center[1] for p in me.polygons])[faces], kind='stable')]
    n_ = 1
    while True:
        lots = np.array_split(order, n_)
        got = []
        for lot in lots:
            m = np.zeros(len(me.polygons), bool)
            m[lot] = True
            r_, i_ = corners(me, m, lift)
            if len(sides) > 1:
                r_[np.abs(r_[:, 0]) < 0.3, 0] = 0  # no gap down the middle, lifted or not
            got.append((r_, i_))
        if max(len(r) for r, _ in got) * len(sides) < 65000:
            return [geometry(r, i, sides) for r, i in got]
        n_ += 1


def hull_shape(bm):
    """What shots and ships run into: the bow, the neck, the wings, the engine block and the engines, without their fittings."""
    def lump(rings):
        for sx in (1, -1):
            vs = [[bm.verts.new((sx * x, y, z)) for x, y, z in r] for r in rings]
            m = len(rings[0])
            for a, b in zip(vs, vs[1:]):
                for i in range(m):
                    bm.faces.new((a[i], a[(i + 1) % m], b[(i + 1) % m], b[i]))
            bm.faces.new(vs[0])
            bm.faces.new(list(reversed(vs[-1])))

    lump([[(0, y, deck(0, y) - 40 * share(y)), (inner(y), y, deck(inner(y), y) + 30 * share(y)), (wide(y), y, deck(wide(y), y) + 6), (wide(y), y, low_edge(y)), (KEEL * wide(y), y, low_mid(y)), (0, y, low_keel(y))] for y in (TIP, -3000, TRENCH, -200, REAR)])
    lump([[(0, y, 200), (280, y, 224), (950, y, 50), (950, y, -80), (500, y, -240), (0, y, -258)] for y in (REAR, 1700, 2420)])
    lump([[(0, y, z), (100, y, z), (130, y, 210), (0, y, 210)] for y, z in ((2260, 300), (2430, 300))])
    lump([[(x, a, roof(x)), (x, b, roof(x)), (x, b, roof(x) - thick(x)), (x, a, roof(x) - thick(x))] for x, a, b, roof in ((262, 2322, 2440, roof_in), (400, 2340, 2630, roof_in), (600, 2370, 3150, roof_in), (720, 2385, 4230, roof_in), (FOLD, 2420, 4215, roof_in), (TIP_X, lead(TIP_X), aft(TIP_X), roof_out))])
    lump([[(0, y, 90), (640, y, 90), (720, y, -120), (720, y, -262), (0, y, -290)] for y in (2430, 3000, 4160)])
    lump([[(700, y, 60), (1180, y, 40), (1180, y, -140), (700, y, -190)] for y in (2650, 3740)])
    for name, x, z, r, y in ENGINES:
        if not name.startswith('SMALL'):
            ring = lambda y, k: [(max(0, x + 1.18 * r * k * math.cos(a)) if x == 0 else x + 1.18 * r * k * math.cos(a), y, z + 1.18 * r * k * math.sin(a)) for a in (np.linspace(-math.pi / 2, math.pi / 2, 7) if x == 0 else np.linspace(0, 2 * math.pi, 11)[:-1])]
            lump([ring(y - 1.9 * r, 0.96), ring(y - 1.2 * r, 1), ring(y, 1)])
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
lamps_ = material('MeshAdditive.fx', [('BaseTexture', NAME + '_L.PNG'), ('UVScrollRate', (0.0, 0.0, 0.0, 0.0)), ('Color', (1.0, 1.0, 1.0, 0.0))])
number = lambda n, i: n if not i else f'{n}_{i + 1}'


def shared(build):
    """A gun's part as all of its kind have it, at size 1: drawn at a usual one, that its plates are no coarser than the hull's."""
    global parts
    keep, parts = parts, []
    build(1.5)
    ob, parts = join(parts, 'gun', False), keep
    ob.data.polygons.foreach_set('use_smooth', [True] * len(ob.data.polygons))
    ob.data.set_sharp_from_angle(angle=D(32))
    r_, i_ = corners(ob.data, np.ones(len(ob.data.polygons), bool))
    r_[:, :3] /= 1.5
    return geometry(r_, i_, [Matrix.Identity(4)])


BREECH = (0, -4, 10.5)  # where the barrels lift
turning = np.empty(len(me.polygons), dtype=np.int32)
me.attributes['gun'].data.foreach_get('value', turning)
turning = turning > 0
house_ = shared(lambda k: housing(0, 0, 0, 0, k))
barrels_ = {n: shared(lambda k: [pipe(((i - (n - 1) / 2) * 5.2 * k, -4 * k, 0), ((i - (n - 1) / 2) * 5.2 * k, -42 * k, 0), 1.5 * k, 5) for i in range(n)]) for n in (2, 3)}
armed = []
for name, at_, heading, k, n, tilt in TURN:
    BONES.append((name, 0, Matrix.Translation(at_) @ Matrix.Rotation(heading, 4, 'Z') @ Matrix.Scale(k, 4)))
    BONES.append((name + 'B', len(BONES) - 1, Matrix.Translation(BREECH) @ Matrix.Rotation(-math.atan(tilt), 4, 'X')))
    armed += [(len(BONES) - 2, mesh('Turret', house_, skin)), (len(BONES) - 1, mesh('Barrels', barrels_[n], skin))]
say(len(TURN), 'guns that turn')
meshes = [(1, mesh(number('Hull', i), g, skin)) for i, g in enumerate(pieces(me, (at_f < flare_from) & ~turning) + pieces(single.data, sk >= 0, 0.0, ALONE))]
meshes += [(3, mesh(number('Lights', i), g, lamps_)) for i, g in enumerate(pieces(me, np.isin(kind, GLOWS) & ~middle & ~turning, 0.6) + pieces(single.data, np.isin(sk, GLOWS), 0.6, ALONE) + [core()])]
meshes += [
    (2, mesh('Collision', shape, material('MeshCollision.fx', [('Color', (0.0, 0.0, 1.0, 0.5))]), True, True)),
    # never drawn: that there is one tells the game the hull may shade itself (model.js), as the mod's ships do
    (1, mesh('Shadow', shape, material('MeshShadowVolume.fx', [('DebugColor', (0.0, 1.0, 1.0, 1.0))]))),
]
meshes += armed
joins = chunk(0x601, mini(1, struct.pack('<I', len(meshes))) + mini(4, struct.pack('<I', 0)))
for i, (b, _) in enumerate(meshes):
    joins += chunk(0x602, mini(2, struct.pack('<I', i)) + mini(3, struct.pack('<I', b)))
data = chunk(0x200, chunk(0x201, struct.pack('<I', len(BONES)) + b'\0' * 124) + b''.join(bone_chunk(n, p, [list(r) for r in m[:3]]) for n, p, m in BONES), True)
data += b''.join(m for _, m in meshes) + chunk(0x600, joins, True)
with open(os.path.join(OUT, NAME + '.ALO'), 'wb') as f:
    f.write(data)
say(NAME + '.ALO', len(data) // 1024, 'KB; bones', ' '.join(NAMES[4:]))
