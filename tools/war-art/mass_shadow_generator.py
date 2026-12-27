# Galactic War fork (GPL-3.0-or-later): the Mass Shadow Generator's carrier, modelled and painted from nothing (decision 252).
#
#   blender -b --factory-startup --python tools/war-art/mass_shadow_generator.py
#
# Writes public/war-art/WAR_MASS_SHADOW_GENERATOR.ALO (the game's model format, which public/js/alo.js reads) and its
# textures. No game or mod data goes in: the shapes are the numbers below. The bones have the names the hull's hard points
# ask for. The bow is at -Y, up is +Z.
#
# Only the right half (x >= 0) is built, unwrapped and painted; the left is its mirror image and shares its texels.
# Its guns turn (public/js/game/war/gunturrets.js), on bones of their own, with one shape that all share. Whenever the model was built again, run
# node tools/war-art/turret_clearance.mjs, which works out how far each may turn, and node tools/test-war-turrets.mjs.
#
# SHAPE_ONLY=<folder> renders the bare shape there and stops; SHIP_OUT=<folder> writes the files there.
import math, os, random, struct, sys
import bpy, bmesh
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

OUT = os.environ.get('SHIP_OUT') or os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'public', 'war-art')
NAME = 'WAR_MASS_SHADOW_GENERATOR'
SIZE = 2048
random.seed(252)
rng = np.random.default_rng(252)

# what a face is painted as: armour, the dark works under it, the cut edge between, bare metal, engine metal, a window band,
# the core, engine fire, the violet conduit, team colour
HULL, DEEP, EDGE, METAL, NOZZLE, BAND, GLOW, FIRE, POWER, TEAM = range(10)
CORE = Vector((0, -62, 2))

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
parts = []


# ---- the hull as a surface --------------------------------------------------------------------------
def curve(table):
    """A smooth line through (y, value) points that never overshoots them (monotone cubic)."""
    xs, ys = np.array(table, dtype=float).T
    h, d = np.diff(xs), np.diff(ys) / np.diff(xs)
    m = np.zeros_like(xs)
    m[0], m[-1] = d[0], d[-1]
    for i in range(1, len(xs) - 1):
        if d[i - 1] * d[i] > 0:
            a, b = 2 * h[i] + h[i - 1], h[i] + 2 * h[i - 1]
            m[i] = (a + b) / (a / d[i - 1] + b / d[i])

    def at(x):
        x = np.clip(x, xs[0], xs[-1])
        i = np.clip(np.searchsorted(xs, x, side='right') - 1, 0, len(xs) - 2)
        t = (x - xs[i]) / h[i]
        return (2 * t**3 - 3 * t**2 + 1) * ys[i] + (t**3 - 2 * t**2 + t) * h[i] * m[i] + (3 * t**2 - 2 * t**3) * ys[i + 1] + (t**3 - t**2) * h[i] * m[i + 1]

    return at


STERN, BOW = 157, -196
wide = curve([(-196, 8.2), (-170, 21), (-124, 40.5), (-58, 54), (0, 59), (40, 61), (100, 61.5), (140, 58), (157, 53)])
crown = curve([(-196, 2.0), (-170, 7), (-124, 11.5), (-62, 16), (-20, 20), (40, 24.5), (100, 26), (140, 23.5), (157, 20)])
keel = curve([(-196, -1.8), (-170, -4.5), (-124, -8.5), (-62, -12.5), (-20, -15.5), (40, -18.5), (90, -19), (140, -16), (157, -13)])
lip = lambda y: np.minimum(4.2, 0.27 * crown(y))  # where the upper shell ends, and the lower begins
sill = lambda y: -np.minimum(1.8, 0.2 * -keel(y))


def top(x, y):
    return lip(y) + (crown(y) - lip(y)) * (1 - np.minimum(np.abs(x) / wide(y), 1) ** 2.3)


def low(x, y):
    return sill(y) + (keel(y) - sill(y)) * (1 - np.minimum(np.abs(x) / wide(y), 1) ** 2.1)


def normal(f, x, y, up):
    e = 0.05
    n = np.stack([-(f(x + e, y) - f(x - e, y)) / (2 * e), -(f(x, y + e) - f(x, y - e)) / (2 * e), np.ones_like(x)], -1) * up
    return n / np.linalg.norm(n, axis=-1, keepdims=True)


# the slot between the prongs: a round bay for the core, then a gap that closes at the bow
SLOT = [(30 * math.sin(a), -62 + 30 * math.cos(a)) for a in np.linspace(0, math.pi / 2, 13)]
SLOT += [(29.6, -76), (27.6, -94), (22.6, -124), (16.8, -148), (10.6, -170), (5.6, -188), (3.8, -200)]


# ---- making parts ------------------------------------------------------------------------------------
def add(bm, paint, bevel=0.0, fix=True, cull=True):
    if fix:
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new('p')
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new('p', me)
    scene.collection.objects.link(ob)
    if bevel:
        m = ob.modifiers.new('b', 'BEVEL')
        m.width, m.segments, m.limit_method, m.angle_limit = bevel, 1, 'ANGLE', math.radians(28)
        bake_modifiers(ob)
        me = ob.data
    for n, v in (('paint', paint), ('shade', random.random())):
        a = me.attributes.new(n, 'FLOAT', 'FACE')
        a.data.foreach_set('value', [v] * len(me.polygons))
    parts.append(ob)
    return ob


def bake_modifiers(ob):
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    for m in list(ob.modifiers):
        bpy.ops.object.modifier_apply(modifier=m.name)
    ob.select_set(False)


def rings(bm, rs):
    """Skin through rings of points (each the same count), closed at both ends."""
    vs = [[bm.verts.new([float(c) for c in p]) for p in r] for r in rs]
    n = len(rs[0])
    for a, b in zip(vs, vs[1:]):
        for i in range(n):
            bm.faces.new((a[i], a[(i + 1) % n], b[(i + 1) % n], b[i]))
    bm.faces.new(vs[0])
    bm.faces.new(list(reversed(vs[-1])))


def loft(rs, paint, bevel=0.0):
    bm = bmesh.new()
    rings(bm, rs)
    return add(bm, paint, bevel)


def slab(outline, z0, z1, paint, inset=0.0, bevel=0.25):
    """A plate over a right-half outline of (x, y) points, from z0 to z1; its top is drawn in by `inset`."""
    full = list(outline) + [(-x, y) for x, y in reversed(outline) if x > 0]
    cy = sum(p[1] for p in full) / len(full)
    mx, my = max(p[0] for p in full), max(abs(p[1] - cy) for p in full)
    kx, ky = 1 - inset / mx, 1 - inset / my
    return loft([[(x, y, z0) for x, y in full], [(x * kx, cy + (y - cy) * ky, z1) for x, y in full]], paint, bevel)


def box(c, s, paint, rot=None, bevel=0.2, taper=1.0, slope=0.0):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts:
        k = taper if v.co.z > 0 else 1
        v.co = Vector((v.co.x * s[0] * k, v.co.y * s[1] * k + (slope if v.co.z > 0 else 0), v.co.z * s[2]))
    bmesh.ops.transform(bm, matrix=Matrix.Translation(c) @ (rot.to_4x4() if rot else Matrix.Identity(4)), verts=bm.verts)
    return add(bm, paint, bevel)


def turn(profile, centre, axis, paint, seg=24, closed=False):
    """Turned about `axis` through `centre`: profile is (radius, along) points; a radius of 0 is a pole."""
    q = Vector((0, 0, 1)).rotation_difference(Vector(axis)).to_matrix()
    bm = bmesh.new()
    rows = []
    for r, h in profile:
        n = seg if r else 1
        rows.append([bm.verts.new(Vector(centre) + q @ Vector((r * math.cos(a), r * math.sin(a), h))) for a in (2 * math.pi * (i + 0.5) / seg for i in range(n))])
    pairs = list(zip(rows, rows[1:])) + ([(rows[-1], rows[0])] if closed else [])
    for a, b in pairs:
        for i in range(seg):
            j = (i + 1) % seg
            q_ = [a[i % len(a)], a[j % len(a)], b[j % len(b)], b[i % len(b)]]
            bm.faces.new(list(dict.fromkeys(q_)))
    return add(bm, paint)


def on(x, y, lift=0.0, side=1):
    """A point on the hull and the turn that lays a part flat there."""
    f = top if side > 0 else low
    n = Vector(normal(f, np.array(float(x)), np.array(float(y)), side).tolist())
    return Vector((x, y, float(f(x, y)))) + n * lift, Vector((0, 0, 1)).rotation_difference(n).to_matrix()


# ---- the hull: a half shell, with the works cut into it ----------------------------------------------
rows = sorted(set([STERN, 150] + list(np.linspace(140, -180, 33)) + [-188, BOW]), reverse=True)
TT = (0, 0.16, 0.31, 0.45, 0.58, 0.70, 0.81, 0.91, 1.0)
shell = []
for y in rows:
    w = float(wide(y))
    r = [(-4, y, top(4, y))] + [(t * w, y, top(t * w, y)) for t in TT]
    r += [(t * w - (0.0 if t < 1 else min(1.0, w * 0.05)), y, low(t * w, y)) for t in reversed(TT)] + [(-4, y, low(4, y))]
    shell.append(r)
hull = loft(shell, HULL)
parts.clear()
cutters = []


def cutter(rs):
    bm = bmesh.new()
    rings(bm, rs)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if bm.calc_volume(signed=True) < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
    me = bpy.data.meshes.new('c')
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new('c', me)
    scene.collection.objects.link(ob)
    cutters.append(ob)


def stations(path, every, step, seed, plain=False):
    """Along a line of (x, y, half width): points, their sideways direction, and left and right reach, with small square jogs."""
    r = random.Random(seed)
    p = [Vector(q[:2]) for q in path]
    seg = [(b - a).length for a, b in zip(p, p[1:])]
    total = sum(seg)
    marks = {0.0: 1, total: 1}
    d = 0
    for s in seg[:-1]:
        d += s
        marks[d] = 1
    left = right = 0.0
    out, jogs = [], []
    d = r.uniform(0.5, 0.9) * every
    while not plain and d < total - every * 0.5:
        if min(abs(d - m) for m in marks) > 2.2:
            jogs.append(d)
        d += r.uniform(0.7, 1.3) * every
    seq = sorted([(m, 0) for m in marks] + [(j, 1) for j in jogs])

    def place(s):
        i = 0
        while i < len(seg) - 1 and s > seg[i] + 1e-6:
            s -= seg[i]
            i += 1
        k = min(1, s / seg[i])
        along = (p[i + 1] - p[i]).normalized()
        if k > 0.999 and i + 1 < len(seg):
            along = (along + (p[i + 2] - p[i + 1]).normalized()).normalized()
        hw = path[i][2] + (path[i + 1][2] - path[i][2]) * k
        return p[i].lerp(p[i + 1], k), Vector((-along.y, along.x)), hw

    for s, jog in seq:
        if jog:
            c, n, hw = place(s - step * 0.5)
            out.append((c, n, hw + left, hw + right))
            if r.random() < 0.5:
                left = step - left if r.random() < 0.8 else left
            else:
                right = step - right
            c, n, hw = place(s + step * 0.5)
            out.append((c, n, hw + left, hw + right))
        else:
            c, n, hw = place(s)
            out.append((c, n, hw + left, hw + right))
    return out


trenches = []


def trench(path, depth, side=1, every=11, step=1.0, seed=1, plain=False, fill=1.0):
    f = top if side > 0 else low
    st = stations(path, every, step, seed, plain)
    rs = []
    for c, n, a, b in st:
        l, r = c + n * a, c - n * b
        rs.append([(l.x, l.y, f(l.x, l.y) + 9 * side), (r.x, r.y, f(r.x, r.y) + 9 * side), (r.x, r.y, f(r.x, r.y) - depth * side), (c.x, c.y, f(c.x, c.y) - depth * side), (l.x, l.y, f(l.x, l.y) - depth * side)])
    cutter(rs)
    trenches.append((st, depth, side, fill))


# the slot, and a gallery cut into its walls
cutter([[(x, y, z) for x, y in [(-9, SLOT[0][1])] + SLOT + [(-9, -200)]] for z in (-40, 40)])
gallery = []
for i, (x, y) in enumerate(SLOT[:-2]):
    a, b = Vector(SLOT[max(i - 1, 0)]), Vector(SLOT[i + 1])
    t = (b - a).normalized()
    n = Vector((-t.y, t.x)) if i else Vector((0, 1))
    if n.dot(Vector((x, y)) - Vector((0, -62 if y > -62 else y))) < 0:
        n = -n
    hi, lo = float(top(x, y)), float(low(x, y))
    room = min(3.2, 0.24 * (float(wide(y)) - x)) if y < -62 else 3.2
    mid, half = (hi + lo) / 2, (hi - lo) * 0.21
    p, q = Vector((x, y)) - n * 5, Vector((x, y)) + n * room
    gallery.append([(p.x, p.y, mid + half), (q.x, q.y, mid + half), (q.x, q.y, mid - half), (p.x, p.y, mid - half)])
gallery.insert(0, [(-9, y, z) for _, y, z in gallery[0]])
cutter(gallery)

# the waterline: a dark gap all round between the upper and lower shell, wide at the stern
# (its lips run smoothly, and it is cut in from where the shells really end, so nothing in it shows past the armour)
def at_height(f, y, z):
    """How far out a shell is at a height."""
    a, b = 0.0, float(wide(y))
    for _ in range(30):
        m = (a + b) / 2
        a, b = (m, b) if (float(f(m, y)) - z) * (1 if f is top else -1) > 0 else (a, m)
    return a


def gap(y):
    """The gap's upper and lower height, how far out the shells are there, and how far out its back wall is."""
    s = min(1.0, max(0.0, (y - 20) / 110))
    s, k = s * s * (3 - 2 * s), min(1, float(wide(y)) / 45)
    hi, lo = float(lip(y)) + (0.4 + 1.5 * s) * k, float(sill(y)) - (0.4 + 1.9 * s) * k
    edge = min(at_height(top, y, hi), at_height(low, y, lo))
    slot = float(np.interp(-y, [-q for _, q in SLOT[12:]], [q for q, _ in SLOT[12:]])) if y < -62 else 0
    return hi, lo, edge, edge - min(3.4, 0.27 * (edge - slot))


belt = []
for y in [170] + list(np.linspace(157, -186, 50)):
    hi, lo, edge, wall = gap(min(y, 157))
    out = float(wide(y)) + 9
    belt.append([(wall, y, hi), (out, y, hi), (out, y, lo), (wall, y, lo)])
cutter(belt)

# the works on top: a V from the tower's flanks to the core, a chevron across the hull, the spine's own channel
trench([(0, 46, 6.6), (0, 6, 5.6), (0, -27, 4.6)], 3.2, plain=True, seed=2, fill=0.0)
trench([(67, 56, 2.7), (43, 40, 2.4), (18, 27, 2.0)], 2.6, seed=4, every=10, step=1.4)
trench([(33, 133, 3.4), (30, 100, 3.6), (23.5, 66, 3.2), (17, 36, 2.8), (13.2, 8, 2.3), (12, -15, 1.7)], 3.0, seed=3, every=13, step=1.7)
trench([(67, 122, 2.3), (47, 116, 2.2), (31, 113, 2.0)], 2.5, seed=6, every=9)
trench([(60, -76, 1.9), (42, -88, 1.8), (24, -96, 1.6)], 2.3, seed=7, every=8, step=0.8)
trench([(33, -140, 1.2), (25, -149, 1.1), (12, -153, 1.0)], 1.5, seed=8, every=30)
# and below
trench([(0, 128, 6.0), (0, 58, 4.6)], 2.6, -1, seed=12, plain=True)
trench([(0, 8, 4.0), (0, -27, 3.4)], 2.4, -1, seed=13, plain=True)
trench([(67, 84, 2.8), (40, 66, 2.5), (3, 52, 2.2)], 2.9, -1, seed=14)
trench([(67, 6, 2.4), (42, -6, 2.2), (3, -14, 2.0)], 2.2, -1, seed=15)
trench([(60, -92, 1.8), (42, -102, 1.7), (24, -108, 1.6)], 2.0, -1, seed=16, every=8, step=0.8)
trench([(37, 126, 2.4), (34, 100, 2.6), (31, 76, 2.2)], 2.2, -1, seed=17)
# the hangar
cutter([[(-9, 12, z), (8, 12, z), (10, 18, z), (10, 42, z), (8, 48, z), (-9, 48, z)] for z in (-30, -11)])

# the engine bay, sunk under the hull's own edge
bay = []
for y in (143, 170):
    ts = np.linspace(0, 47, 9)
    bay.append([(-9, y, top(9, 150) - 3)] + [(x, y, top(x, 150) - 3 - 0.0 * x) for x in ts] + [(x, y, low(x, 150) + 3) for x in reversed(ts)] + [(-9, y, low(9, 150) + 3)])
cutter(bay)



def loose(me):
    b = bmesh.new()
    b.from_mesh(me)
    n = sum(not e.is_manifold for e in b.edges)
    b.free()
    return n


def mend(me):
    b = bmesh.new()
    b.from_mesh(me)
    bmesh.ops.triangulate(b, faces=b.faces)
    bmesh.ops.remove_doubles(b, verts=b.verts, dist=2e-3)
    bmesh.ops.dissolve_degenerate(b, dist=1e-3, edges=b.edges)
    bmesh.ops.holes_fill(b, edges=[e for e in b.edges if e.is_boundary], sides=8)
    bmesh.ops.triangulate(b, faces=b.faces)
    b.to_mesh(me)
    b.free()


def sound(me, before):
    """Whether a cut only took something away: now and then the solver turns one inside out."""
    p = np.empty(len(me.vertices) * 3, dtype=np.float32)
    me.vertices.foreach_get('co', p)
    x, y, z = p.reshape(-1, 3).astype(float).T
    return loose(me) == 0 and len(me.polygons) > 50 and len(x) != before and (z < top(x, y) + 0.3).all() and (z > low(x, y) - 0.3).all() and (np.abs(x) < wide(y) + 0.3).all()


for i, c in enumerate(cutters):
    keep = hull.data.copy()
    for t in range(12):  # a cutter moved by a hair cuts where the first failed
        c.location = [0.017 * t * k for k in (0.6, 1.0, -0.8)]
        m = hull.modifiers.new('cut', 'BOOLEAN')
        m.operation, m.object, m.solver = 'DIFFERENCE', c, ('EXACT', 'MANIFOLD')[t % 2]
        bake_modifiers(hull)
        mend(hull.data)
        if sound(hull.data, len(keep.vertices)):
            break
        hull.data = keep.copy()
    else:
        raise SystemExit(f'SHIP cutter {i} failed')
    if t:
        print('SHIP cutter', i, 'took', t + 1, 'tries')
    bpy.data.objects.remove(c)
bm = bmesh.new()
bm.from_mesh(hull.data)
bmesh.ops.dissolve_degenerate(bm, dist=0.01, edges=bm.edges)
bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.012)
bmesh.ops.triangulate(bm, faces=bm.faces)
bm.to_mesh(hull.data)
bm.free()
me = hull.data
for n in ('paint', 'shade'):
    if n in me.attributes:
        me.attributes.remove(me.attributes[n])
c = np.array([p.center for p in me.polygons])
nz = np.array([p.normal for p in me.polygons])
up = (np.abs(c[:, 2] - top(c[:, 0], c[:, 1])) < 0.45) & (nz[:, 2] > 0.35)
dn = (np.abs(c[:, 2] - low(c[:, 0], c[:, 1])) < 0.45) & (nz[:, 2] < -0.35)
steep = np.abs(nz[:, 2]) < 0.6
inner = (c[:, 2] < top(c[:, 0], c[:, 1]) - 2.9) & (c[:, 2] > low(c[:, 0], c[:, 1]) + 2.9)
pt = np.where(up | dn, HULL, np.where(steep & ~inner, EDGE, DEEP)).astype(float)
me.attributes.new('paint', 'FLOAT', 'FACE').data.foreach_set('value', pt)
me.attributes.new('shade', 'FLOAT', 'FACE').data.foreach_set('value', np.full(len(pt), 0.5))
print('SHIP shell', len(pt), 'triangles: outer', int((up | dn).sum()))
parts.append(hull)


# ---- the works in the trenches -----------------------------------------------------------------------
def works():
    r = random.Random(31)
    for st, depth, side, fill in trenches:
        if not fill:
            continue
        f = top if side > 0 else low
        for (c0, n0, a0, b0), (c1, n1, a1, b1) in zip(st, st[1:]):
            long = (c1 - c0).length
            for _ in range(int(long * (a0 + b0) / 13 * fill + r.random())):
                k = r.random()
                c, n = c0.lerp(c1, k), n0.lerp(n1, k).normalized()
                q = c + n * r.uniform(-0.8 * b0, 0.8 * a0)
                if q.x < 1 or q.x > gap(q.y)[3] - 1.5 or (q.y < -30 and q.x < 27):
                    continue
                s = (r.uniform(0.7, 2.6), r.uniform(1.0, 4.2), r.uniform(0.5, depth * 0.62))
                rot = Matrix.Rotation(math.atan2(n.y, n.x), 3, 'Z')
                box((q.x, q.y, float(f(q.x, q.y)) - side * (depth - s[2] / 2 + 0.1)), s, DEEP if r.random() < 0.7 else METAL, rot, 0, 0.9)


works()

# the power line down the spine, in its channel, between two rails
line = [(46, 2.3), (6, 2.3), (-27, 2.3)]
for i in range(9):
    y = 41 - i * 7.6
    z = float(top(0, y)) - 1.7
    turn([(2.0, 0), (2.0, 7.7)], (0, y + 3.8, z), (0, -1, 0), POWER, 10)
    turn([(1.6, -0.9), (2.9, -0.9), (2.9, 0.9), (1.6, 0.9)], (0, y, z), (0, 1, 0), METAL, 10)
rail = lambda s: [(x + dx, y, float(top(x + dx, y)) + dz) for dx, dz in ((0, -1), (0.35, 1.5), (1.9, 1.5), (2.3, -1)) for x, y in (s,)]
loft([rail(s) for s in ((6.9, 47), (6.3, 26), (5.9, 6), (5.4, -10), (5.0, -25))], HULL, 0.2)

# a collar round the bay
loft([[(p.x, p.y, float(top(q.x, q.y)) - 1.5), (p.x, p.y, float(top(q.x, q.y)) + 0.9), (q.x, q.y, float(top(q.x, q.y)) + 0.9), (q.x + (q.x - p.x) * 0.3, q.y + (q.y - p.y) * 0.3, float(top(q.x, q.y)) - 1)]
      for p, q in ((Vector((30.2 * math.sin(a), -62 + 30.2 * math.cos(a))), Vector((33 * math.sin(a), -62 + 33 * math.cos(a)))) for a in np.linspace(0.2, 1.75, 14))], METAL, 0.15)

# ---- the tower ---------------------------------------------------------------------------------------
slab([(0, 40), (5, 48), (8, 58), (17, 74), (20.5, 92), (20.5, 128), (15, 140), (0, 140)], 21, 28.2, HULL, 1.6, 0.3)
slab([(0, 56), (4, 60), (12, 80), (14.5, 96), (14.5, 126), (10, 135), (0, 135)], 27, 30.8, HULL, 0.9, 0.3)


def deck(z, out=0.0):
    k = (z - 24) / 32
    f, b, w = 66 + 38 * k, 136 + 2 * k, 10.2 - 3.6 * k
    return [(x, y, z) for x, y in ((2.6 + out * 0.5, f - out), (w * 0.8 + out, f + 9), (w + out, f + 20 - 6 * k), (w + out, b - 8), (w * 0.62 + out, b + out), (-3, b + out), (-3, f - out))]


zs = [24, 31.5, 38, 44, 49.5]
for i, (a, b) in enumerate(zip(zs, zs[1:])):
    if i:
        loft([deck(a - 0.2, -0.9), deck(a + 1.3, -0.9)], BAND)
    loft([deck(a + (1.2 if i else 0), 0.35 - 0.1 * i), deck(b, 0.1 - 0.1 * i)], HULL, 0.22)
# the plate down its front
loft([[(-3, y, z - 3), (-3, y - 0.9, z + 0.6), (h, y - 0.9, z + 0.6), (h + 0.5, y, z - 3)] for y, z, h in ((57, 26, 3.6), (66.5, 27.5, 3.6), (99, 53.5, 2.4), (108, 55, 2.2))], METAL, 0.2)
# rails, channels and hatches on it
lean = Matrix.Rotation(math.atan2(27, 34), 3, 'X')
r_ = random.Random(77)
for y, z in ((62 + 38 * t, 27.5 + 27 * t * 0.99) for t in np.linspace(0.16, 0.95, 9)):
    c = Vector((0, y - 0.6, z - 1.2 + 0.2))
    box(c + Vector((1.5, 0, 0)), (r_.uniform(0.7, 1.3), r_.uniform(1.6, 3.4), 1.6), r_.choice((METAL, HULL, DEEP)), lean, 0)
    box(c, (1.0, 5.2, 1.0), DEEP, lean, 0)
loft([[(2.3 - k, y - dy, z + dz) for dy, dz in ((-1, -1), (0.6, 0.9))] + [(3.5 - k, y - dy, z + dz) for dy, dz in ((0.6, 0.9), (-1, -1))] for y, z, k in ((66, 27.4, 0), (98.6, 53.2, 1.15))], HULL)
# the bridge
head = lambda y0, w, y1: [(0, y0), (w * 0.55, y0 + 1.2), (w, y0 + 8), (w, y1 - 5), (w * 0.75, y1), (0, y1)]
slab(head(100, 9.2, 140), 49.3, 51.8, HULL, -0.5, 0.25)
slab(head(101.4, 8.4, 138.6), 51.6, 53.4, BAND, 0, 0)
slab(head(100, 9.4, 140), 53.2, 56.4, HULL, 1.2, 0.3)
slab(head(108, 6.0, 134), 56.2, 58.6, HULL, 0.9, 0.25)
box((0, 126, 59.4), (5, 9, 2), METAL, None, 0.2, 0.8)
box((3.2, 114, 59.0), (1.6, 5, 1.2), METAL, None, 0.1, 0.8)
for x, y, h in ((0, 131, 12), (2.6, 128, 8.5)):
    box((x, y, 59 + h / 2), (0.32, 0.32, h), METAL, None, 0, 0.5)
# its vanes: two thin plates with a lit gap between
for z0, z1, out, paint in ((41.6, 43.2, 0, HULL), (43.1, 44.5, -0.9, BAND), (44.4, 46.2, 0, HULL)):
    loft([[(x, f - out, z0 + dz), (x, b + out, z0 + dz), (x, b + out, z1 + dz), (x, f - out, z1 + dz)] for x, f, b, dz in ((4, 97, 131, 0), (8.5, 101, 131, 0), (25 + out, 119, 133, 1.6))], paint, 0.2 if paint == HULL else 0)
box((25.4, 126.2, 45.4), (0.9, 13.8, 4.8), HULL, None, 0.2)
box((22.4, 124.6, 47.6), (1.3, 14.6, 0.34), TEAM, Matrix.Rotation(-0.105, 3, 'Y'), 0)
# low deckhouses beside it, and vents abaft
for x, y, sx, sy, h in ((43.5, 98, 11, 20, 2.6), (43.5, 99, 7, 12, 4.4), (20, 147.5, 14, 8, 2.2), (46, 135, 9, 10, 2.0)):
    p, q = on(x, y)
    box(p + q @ Vector((0, 0, h / 2 - 0.6)), (sx, sy, h + 1.2), HULL, q, 0.3, 0.84)
p, q = on(43.5, 98)
for i in range(4):
    box(p + q @ Vector((0, -3.6 + i * 2.4, 4.6)), (4.6, 1.0, 1.0), METAL, q, 0)

# ---- the weapon ---------------------------------------------------------------------------------------
# a heavy ring that faces the bow, on trunnions in the prongs and struts from the hull
turn([(20.8, -2.6), (22.2, -4.2), (25.2, -4.2), (26.9, -2.4), (26.9, -0.9), (26.2, -0.6), (26.2, 0.6), (26.9, 0.9), (26.9, 2.4), (25.2, 4.2), (22.2, 4.2), (20.8, 2.6)], CORE, (0, 1, 0), METAL, 44)
turn([(20.9, -2.7), (20.5, -1.0), (20.5, 1.0), (20.9, 2.7)], CORE, (0, 1, 0), POWER, 44)
turn([(26.35, -0.7), (26.6, 0), (26.35, 0.7)], CORE, (0, 1, 0), TEAM, 44)
for i in range(4):  # the claws that hold the well open
    a = math.pi / 8 + i * math.pi / 4 - math.pi / 2
    d = Vector((math.cos(a), 0, math.sin(a)))
    box(CORE + d * 18.6, (3.4, 5.0, 5.2), METAL, Vector((0, 0, 1)).rotation_difference(-d).to_matrix(), 0.3, 0.45)
    box(CORE + d * 24.6, (7.5, 9.6, 5.4), HULL, Vector((0, 0, 1)).rotation_difference(d).to_matrix(), 0.4, 0.85)
turn([(4.6, 0), (4.6, 2.4), (3.7, 2.6), (3.7, 6)], CORE + Vector((25.5, 0, 0)), (1, 0, 0), METAL, 18)
box((31.6, -62, 1.6), (5.6, 23, 13), METAL, None, 0.8)
box((30.2, -62, 1.6), (4.4, 13, 9.4), HULL, None, 0.6)
arm = lambda y, z, h, w: [(-3, y, z + h), (w * 0.6, y, z + h), (w, y, z + h * 0.35), (w, y, z - h * 0.6), (w * 0.6, y, z - h), (-3, y, z - h)]
loft([arm(-14, 16.8, 4.2, 4.4), arm(-30, 18.6, 4.8, 3.8), arm(-42, 22.4, 4.0, 2.8), arm(-53, 25.6, 3.0, 2.2), arm(-60, 27.2, 2.1, 2.0), arm(-66.2, 27.5, 1.3, 1.7)], HULL, 0.35)
loft([arm(-14, -11, 4.2, 4.4), arm(-30, -13.2, 4.6, 3.8), arm(-42, -17.4, 3.9, 2.8), arm(-53, -21.4, 2.9, 2.2), arm(-60, -23.4, 2.1, 2.0), arm(-66.2, -23.8, 1.3, 1.7)], HULL, 0.35)
# what feeds it, out of the bay's back wall
turn([(9.5, 0), (9.5, 2), (7.8, 2.6), (7.8, 5), (6.4, 5.6), (6.4, 9), (5.0, 9.6), (3.4, 14), (1.2, 14.4), (0, 14.4)], (0, -30, 2), (0, -1, 0), METAL, 20)
turn([(6.6, 6.6), (6.6, 7.8)], (0, -30, 2), (0, -1, 0), POWER, 20)
bm = bmesh.new()
bmesh.ops.create_uvsphere(bm, u_segments=36, v_segments=20, radius=12.5)
bmesh.ops.translate(bm, vec=CORE, verts=bm.verts)
add(bm, GLOW)
# machinery in the gallery round the bay
r_ = random.Random(8)
for a in np.linspace(0.42, 1.36, 8):
    d = Vector((math.sin(a), math.cos(a), 0))
    s = (r_.uniform(2.2, 4.2), 2.4, r_.uniform(3, 6.5))
    box(Vector((0, -62, 1.8)) + d * 31.6, s, METAL if r_.random() < 0.6 else DEEP, Vector((0, 1, 0)).rotation_difference(d).to_matrix(), 0.2)
for x, y in ((28.8, -100), (26.4, -110), (24.6, -119), (21.6, -133), (18.6, -145)):
    k = (float(top(x, y)) - float(low(x, y)))
    box((x + 1.4, y, (float(top(x, y)) + float(low(x, y))) / 2), (2.0, r_.uniform(4, 7), k * 0.3), METAL, Matrix.Rotation(-0.2, 3, 'Z'), 0.2)

# ---- engines, sunk in the stern -------------------------------------------------------------------------
def engine(x, z, r, y=157.5, fire=True):
    k = r / 11
    turn([(0.80 * r, -20), (0.86 * r, -20), (0.86 * r, -13.5 * k), (0.95 * r, -13 * k), (0.95 * r, -7.5 * k), (1.03 * r, -7 * k), (1.03 * r, -0.7), (r, 0), (0.93 * r, 0), (0.86 * r, -2.4 * k), (0.76 * r, -8 * k)]
         + ([] if fire else [(0, -8 * k)]), (x, y, z), (0, 1, 0), NOZZLE, 28 if r > 5 else 16)
    if fire:
        turn([(0.765 * r, -8 * k), (0.68 * r, -5.6 * k), (0.5 * r, -3.7 * k), (0.26 * r, -2.7 * k), (0, -2.4 * k)], (x, y, z), (0, 1, 0), FIRE, 28)


engine(0, 3, 11.4)
engine(32, 2.6, 8.8, 155.5)
for z in (8.4, -3.4):
    engine(17.2, z, 3.3, 153.5, False)
for x, z in ((8, 13.6), (24.4, -5.5), (43, 6.4), (43, -2.2)):
    box((x, 146.5, z), (4.6, 9, 3.0), DEEP, None, 0.2)

# ---- the guns: where, and which hard point's bones go there (the numbers are the hull's own, HP_01 to HP_08) ----
GUNS = [
    ('HP_01', 40, 70, 1.35), ('HP_02', -40, 70, 1.35), ('HP_03', 42.5, -58, 1.0), ('HP_04', -42.5, -58, 1.0),
    ('HP_05', 36, 14, 1.0), ('HP_06', -36, 14, 1.0), ('HP_07', 33, -124, 0.8), ('HP_08', -33, -124, 0.8),
]
GUNS = [(n, x, y, float(top(x, y)), k) for n, x, y, k in GUNS]
# They turn on the block they stand on: `GUN_1_R@0` for HP_01, `GUN_1_L@0` for HP_02 across from it, and so on. The faces of each one's
# housing are marked with its own odd number, those of its barrels with the next.
MIDDLE = Vector((0, 0.9, 1.0))  # where the housing turns, and from there where the barrels lift, as they lie: a little up
BREECH = Matrix.Translation((0, -2.3, 0.35)) @ Matrix.Rotation(-math.atan(0.03), 4, 'X')
STANDS = []


def mark(ob, k):
    ob.data.attributes.new('gun', 'INT', 'FACE').data.foreach_set('value', [k] * len(ob.data.polygons))


for n, x, y, z, k in GUNS:
    if x < 0:
        continue
    p, q = on(x, y)
    box(p + q @ Vector((0, 0, 0.2 * k)), (7.4 * k, 10 * k, 1.6 * k), METAL, q, 0.3, 0.92)
    STANDS.append((Matrix.Translation(p) @ q.to_4x4() @ Matrix.Scale(k, 4) @ Matrix.Translation(MIDDLE), k))
    mark(box(p + q @ Vector((0, 0.9 * k, 1.35 * k)), (4.6 * k, 5.6 * k, 1.5 * k), HULL, q, 0.25, 0.78), 2 * len(STANDS) - 1)
    for s in (1, -1):
        c = p + q @ Vector((s * 1.05 * k, -1.4 * k, 1.35 * k))
        mark(turn([(0.36 * k, 0), (0.36 * k, 2.2 * k), (0.26 * k, 2.3 * k), (0.26 * k, 6 * k), (0, 6 * k)], c, q @ Vector((0, -1, 0.03)), METAL, 6), 2 * len(STANDS))

# pipes and boxes in the waterline gap
r_ = random.Random(21)
y = 150.0
while y > -165:
    hi, lo, edge, wall = gap(y)
    s = r_.uniform(2.5, 8)
    turned = math.atan2(gap(y + 3)[2] - gap(y - 3)[2], 6)
    h = (hi - lo) * r_.uniform(0.25, 0.7)
    d = (edge - wall) * r_.uniform(0.35, 0.72)
    box((wall + d / 2 - 0.3, y, r_.uniform(lo + h / 2, hi - h / 2)), (d + 0.6, s, h), METAL if r_.random() < 0.35 else DEEP, Matrix.Rotation(-turned, 3, 'Z'), 0)
    y -= s + r_.uniform(0.6, 9)

# below: the hangar's lamps
box((0, 45.6, -13), (12, 1.2, 1.2), BAND, None, 0)
box((0, 96, float(low(0, 96)) + 1.6), (7, 40, 3.2), METAL, None, 0.4, 0.8)

# ---- one half, without what can't be seen --------------------------------------------------------------
bpy.ops.object.select_all(action='DESELECT')
for o in parts:
    o.select_set(True)
bpy.context.view_layer.objects.active = parts[0]
bpy.ops.object.join()
ship = bpy.context.view_layer.objects.active
bm = bmesh.new()
bm.from_mesh(ship.data)
bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], dist=1e-4, plane_co=(0, 0, 0), plane_no=(1, 0, 0), clear_inner=True)
bmesh.ops.triangulate(bm, faces=bm.faces)
for v in bm.verts:
    if abs(v.co.x) < 2e-3:
        v.co.x = 0
vs = [v.co.copy() for v in bm.verts]
bm.verts.index_update()
fs = [[v.index for v in f.verts] for f in bm.faces]
n_ = len(vs)
solid = BVHTree.FromPolygons(vs + [Vector((-v.x, v.y, v.z)) for v in vs], fs + [[i + n_ for i in reversed(f)] for f in fs])
RAYS = [Vector(d).normalized() for d in ((1, 0.13, 0.21), (-1, 0.17, -0.11), (0.09, 1, 0.23), (-0.12, -1, 0.08), (0.19, 0.07, 1), (-0.05, 0.14, -1), (0.7, 0.6, 0.65), (-0.6, -0.7, 0.62))]


def buried(p, n):
    inside = seen = 0
    for d in RAYS:
        if d.dot(n) < 0.1:
            continue
        hit = solid.ray_cast(p, d)
        if hit[0] is None:
            return False
        seen += 1
        inside += hit[1].dot(d) > 0
    return inside >= 0.7 * seen


gone = []
for f in bm.faces:
    c, n = f.calc_center_median(), f.normal
    if all(buried(c.lerp(q, 0.86) + n * 0.02, n) for q in [c] + [v.co for v in f.verts]):
        gone.append(f)
bmesh.ops.delete(bm, geom=gone, context='FACES')
bm.to_mesh(ship.data)
bm.free()
me = ship.data
print('SHIP half', len(me.polygons), 'triangles;', len(gone), 'buried ones dropped')

# ---- shading: the shell's own curve, everything else by the angle between faces ----------------------------
me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
me.set_sharp_from_angle(angle=math.radians(35))
N = np.empty(len(me.loops) * 3, dtype=np.float32)
me.corner_normals.foreach_get('vector', N)
N = N.reshape(-1, 3).astype(float)
P = np.empty(len(me.vertices) * 3, dtype=np.float32)
me.vertices.foreach_get('co', P)
P = P.reshape(-1, 3).astype(float)
lv = np.empty(len(me.loops), dtype=np.int32)
me.loops.foreach_get('vertex_index', lv)
pf = np.empty(len(me.polygons), dtype=np.float32)
me.attributes['paint'].data.foreach_get('value', pf)
C = np.array([p.center for p in me.polygons])
Nf = np.array([p.normal for p in me.polygons])
UP = (pf == HULL) & (np.abs(C[:, 2] - top(C[:, 0], C[:, 1])) < 0.45) & (Nf[:, 2] > 0.35) & (C[:, 1] < STERN)
DN = (pf == HULL) & (np.abs(C[:, 2] - low(C[:, 0], C[:, 1])) < 0.45) & (Nf[:, 2] < -0.35)
for faces, f, s in ((UP, top, 1), (DN, low, -1)):
    ls = np.repeat(faces, 3)
    N[ls] = normal(f, P[lv[ls], 0], P[lv[ls], 1], s)
mid = (np.abs(P[lv, 0]) < 1e-4) & (np.abs(N[:, 0]) < 0.35)
N[mid, 0] = 0
N /= np.linalg.norm(N, axis=1, keepdims=True)
me.normals_split_custom_set(N.tolist())
left = ship.copy()  # stands in for the other half when light and shade are worked out
left.data = me.copy()
left.matrix_world = Matrix.Diagonal((-1, 1, 1, 1))
scene.collection.objects.link(left)

scene.render.engine = 'CYCLES'
try:
    prefs = bpy.context.preferences.addons['cycles'].preferences
    prefs.compute_device_type = 'OPTIX'
    prefs.get_devices()
    for d in prefs.devices:
        d.use = d.type == 'OPTIX'
    scene.cycles.device = 'GPU'
except Exception as e:
    print('SHIP on the processor', e)

if os.environ.get('SHAPE_ONLY'):
    w = bpy.data.worlds.new('w')
    scene.world = w
    w.use_nodes = True
    w.node_tree.nodes['Background'].inputs[0].default_value = (0.05, 0.06, 0.09, 1)
    sun = bpy.data.objects.new('s', bpy.data.lights.new('s', 'SUN'))
    sun.data.energy, sun.data.angle = 3.2, 0.02
    sun.rotation_euler = Vector((0.55, 0.35, 0.75)).to_track_quat('Z', 'Y').to_euler()
    scene.collection.objects.link(sun)
    cam = bpy.data.objects.new('c', bpy.data.cameras.new('c'))
    scene.collection.objects.link(cam)
    scene.camera = cam
    cam.data.clip_end = 5000
    mt = bpy.data.materials.new('clay')
    mt.use_nodes = True
    b = mt.node_tree.nodes['Principled BSDF']
    at = mt.node_tree.nodes.new('ShaderNodeAttribute')
    at.attribute_name = 'paint'
    ramp = mt.node_tree.nodes.new('ShaderNodeValToRGB')
    ramp.color_ramp.interpolation = 'CONSTANT'
    tones = {HULL: (0.42, 0.43, 0.47), DEEP: (0.07, 0.07, 0.09), EDGE: (0.25, 0.26, 0.29), METAL: (0.2, 0.2, 0.22), NOZZLE: (0.25, 0.24, 0.24), BAND: (0.03, 0.03, 0.03), GLOW: (0.2, 0.05, 0.4), FIRE: (0.9, 0.85, 0.8), POWER: (0.35, 0.12, 0.6), TEAM: (0.5, 0.1, 0.1)}
    e = ramp.color_ramp.elements
    while len(e) > 1:
        e.remove(e[-1])
    e[0].position, e[0].color = 0, (*tones[0], 1)
    for k in range(1, 10):
        e.new((k - 0.5) / 10).color = (*tones[k], 1)
    dv = mt.node_tree.nodes.new('ShaderNodeMath')
    dv.operation = 'DIVIDE'
    dv.inputs[1].default_value = 10
    L = mt.node_tree.links
    L.new(at.outputs['Fac'], dv.inputs[0])
    L.new(dv.outputs[0], ramp.inputs[0])
    L.new(ramp.outputs[0], b.inputs['Base Color'])
    b.inputs['Roughness'].default_value = 0.6
    for o in (ship, left):
        o.data.materials.clear()
        o.data.materials.append(mt)
    scene.view_settings.view_transform = 'Standard'
    scene.cycles.samples = 24
    scene.cycles.use_denoising = True
    scene.render.resolution_x, scene.render.resolution_y = 1600, 1000
    for name, d, dist, fov, at_ in (('whole', (-0.55, -0.75, 0.55), 660, 30, (0, -20, 8)), ('top', (0.001, 0, 1), 1150, 18.5, (0, -20, 0)), ('side', (-1, 0, 0.04), 1150, 18.5, (0, -20, 12)),
                                    ('rear', (0.45, 1, 0.32), 330, 30, (0, 110, 15)), ('core', (-0.5, -0.7, 0.55), 190, 30, (0, -62, 2)), ('tower', (-0.75, -0.6, 0.3), 230, 30, (0, 100, 36)), ('below', (-0.55, -0.7, -0.6), 660, 30, (0, -20, 0)), ('hull', (-0.5, -0.55, 0.67), 190, 30, (34, 45, 20))):
        d = Vector(d).normalized()
        cam.location = Vector(at_) + d * dist
        q = (d).to_track_quat('Z', 'Y')
        cam.rotation_euler = q.to_euler() if name != 'top' else (0, 0, math.pi / 2)
        cam.data.angle = math.radians(fov)
        scene.render.filepath = os.path.join(os.environ['SHAPE_ONLY'], name + '.png')
        bpy.ops.render.render(write_still=True)
    sys.exit()

# ---- the texture sheet: the shell laid out along its own curve, the rest by the way it faces ---------------
if not me.uv_layers:
    me.uv_layers.new(name='uv')
bpy.ops.object.select_all(action='DESELECT')
bpy.context.view_layer.objects.active = ship
ship.select_set(True)
shellf = UP | DN
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_mode(type='FACE')
bpy.ops.mesh.select_all(action='DESELECT')
bpy.ops.object.mode_set(mode='OBJECT')
dim = np.isin(np.rint(pf), (DEEP, BAND, FIRE, GLOW)) | ((C[:, 1] > 139) & (np.rint(pf) == NOZZLE))  # dark or plain: fewer texels will do
for some in (dim, ~dim & ~shellf):
    me.polygons.foreach_set('select', some.tolist())
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(48), island_margin=0.001, area_weight=0.0, correct_aspect=True)
    bpy.ops.object.mode_set(mode='OBJECT')
uv = np.empty(len(me.loops) * 2, dtype=np.float32)
me.uv_layers.active.data.foreach_get('uv', uv)
uv = uv.reshape(-1, 2)


def across(f, x, y):
    """How far x is from the keel line, walked over the hull."""
    s, k = 0.0, 24
    for i in range(k):
        a, b = x * i / k, x * (i + 1) / k
        s = s + np.hypot(b - a, f(b, y) - f(a, y))
    return s


for faces, f, dx in ((UP, top, 0.0), (DN, low, 1.2)):
    ls = np.repeat(faces, 3)
    uv[ls, 0] = across(f, P[lv[ls], 0], P[lv[ls], 1]) / 400 * (1 if f is top else -1) + dx
    uv[ls, 1] = P[lv[ls], 1] / 400 + 0.5
me.uv_layers.active.data.foreach_set('uv', uv.ravel())
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.select_all(action='SELECT')
bpy.ops.uv.average_islands_scale()
bpy.ops.object.mode_set(mode='OBJECT')
uv = np.empty(len(me.loops) * 2, dtype=np.float32)
me.uv_layers.active.data.foreach_get('uv', uv)
uv = uv.reshape(-1, 2) * np.where(np.repeat(dim, 3), 0.62, np.where(np.repeat(DN, 3), 0.86, 1.0))[:, None]
me.uv_layers.active.data.foreach_set('uv', uv.astype(np.float32).ravel())
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.uv.select_all(action='SELECT')
bpy.ops.uv.pack_islands(rotate=True, rotate_method='CARDINAL', scale=True, margin_method='FRACTION', margin=0.0012, shape_method='CONCAVE')
bpy.ops.object.mode_set(mode='OBJECT')
me.uv_layers.active.data.foreach_get('uv', uv_ := np.empty(len(me.loops) * 2, dtype=np.float32))
t = uv_.reshape(-1, 3, 2)
flat = 0.5 * np.abs((t[:, 1, 0] - t[:, 0, 0]) * (t[:, 2, 1] - t[:, 0, 1]) - (t[:, 2, 0] - t[:, 0, 0]) * (t[:, 1, 1] - t[:, 0, 1]))
area = np.array([p.area for p in me.polygons])
PPU = math.sqrt(flat[UP].sum() * SIZE * SIZE / area[UP].sum())
print(f'SHIP sheet {flat.sum() * 100:.0f}% used, {PPU:.2f} texels to a unit on top, half area {area.sum():.0f}')

# ---- what each texel is ------------------------------------------------------------------------------------
scene.render.bake.margin = 3
scene.render.bake.margin_type = 'EXTEND'
mat = bpy.data.materials.new('m')
mat.use_nodes = True
for o in (ship, left):
    o.data.materials.clear()
ship.data.materials.append(mat)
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
    n.inputs['Distance'].default_value, n.samples, n.inside = distance, 16, inside
    return n.outputs['AO']


geo = nodes.new('ShaderNodeNewGeometry')
attrs = {}
for n in ('paint', 'shade'):
    attrs[n] = nodes.new('ShaderNodeAttribute')
    attrs[n].attribute_name = n
soft = nodes.new('ShaderNodeBevel')
soft.samples = 8
soft.inputs['Radius'].default_value = 0.32
pos = bake(geo.outputs['Position'], 1)[..., :3]
nrm = bake(geo.outputs['True Normal'], 1)[..., :3]
flags = bake(attrs['paint'].outputs['Fac'], 1)
paint = np.rint(flags[..., 0]).astype(int)
full = flags[..., 3] > 0.5
shade = bake(attrs['shade'].outputs['Fac'], 1)[..., 0]
occ = np.clip(bake(ambient(7), 40)[..., 0], 0, 1)
tight = np.clip(bake(ambient(1.6), 32)[..., 0], 0, 1)
ridge = 1 - np.clip(bake(ambient(0.45, True), 32)[..., 0], 0, 1)  # high along outer edges
round_ = bake(soft.outputs['Normal'], 24, 'NORMAL')[..., :3] * 2 - 1
round_[..., 1] *= -1  # rows run down
X, Y, Z = pos[..., 0], pos[..., 1], pos[..., 2]
side = np.argmax(np.abs(nrm) + np.array([0, 0, 0.12]), axis=-1)


# ---- the plate drawings, made large and then looked up -----------------------------------------------------
Q = 16  # dots to a unit


class Sheet:
    def __init__(self, w, h):
        self.w, self.h = w, h
        self.height = np.zeros((int(h * Q), int(w * Q)), np.float32)
        self.tone = np.ones_like(self.height)
        self.rim = np.zeros_like(self.height)
        self.lamp = np.zeros_like(self.height)

    def cut(self, x0, y0, x1, y1):
        return slice(max(0, int(round(y0 * Q))), max(0, int(round(y1 * Q)))), slice(max(0, int(round(x0 * Q))), max(0, int(round(x1 * Q))))

    def groove(self, x0, y0, x1, y1, g, deep=0.24, dark=0.62, rim=0.3):
        """The line round a plate, and the worn edge just inside it."""
        for a in ((x0, y0, x1, y0 + g), (x0, y1 - g, x1, y1), (x0, y0, x0 + g, y1), (x1 - g, y0, x1, y1)):
            c = self.cut(*a)
            self.height[c] = -deep
            self.tone[c] = np.minimum(self.tone[c], dark)
            self.rim[c] = 0
        if rim:
            for a in ((x0 + g, y0 + g, x1 - g, y0 + g + rim), (x0 + g, y1 - g - rim, x1 - g, y1 - g), (x0 + g, y0 + g, x0 + g + rim, y1 - g), (x1 - g - rim, y0 + g, x1 - g, y1 - g)):
                self.rim[self.cut(*a)] = 1

    def raised(self, x0, y0, x1, y1, h, tone=1.0):
        c = self.cut(x0, y0, x1, y1)
        self.height[c] = h
        self.tone[c] = tone
        self.rim[c] = 0
        e = 0.13
        for a in ((x0, y0, x1, y0 + e), (x0, y1 - e, x1, y1), (x0, y0, x0 + e, y1), (x1 - e, y0, x1, y1)):
            self.rim[self.cut(*a)] = 0.8

    def look(self, name, u, v):
        a = getattr(self, name)
        k = 4 if name == 'height' else 3  # one texel of the ship's sheet covers about three dots
        b = np.cumsum(np.cumsum(np.pad(a, ((k, k), (k, k)), 'wrap').astype(np.float64), 0), 1)
        b = (b[k:, k:] - b[:-k, k:] - b[k:, :-k] + b[:-k, :-k])[: a.shape[0], : a.shape[1]] / (k * k)
        return b[np.floor(v * Q).astype(int) % a.shape[0], np.floor(u * Q).astype(int) % a.shape[1]].astype(np.float32)


def plating(w, h, seed, big=(20, 11), small=(8, 5), fuss=1.0):
    """Armour: split and split again, never into a regular grid; a few plates carry fittings or finer panels."""
    s, r = Sheet(w, h), random.Random(seed)
    snap = lambda v: round(v * 2) / 2

    def leaf(x0, y0, x1, y1):
        dx, dy = x1 - x0, y1 - y0
        tone = max(0.72, min(1.22, r.gauss(1, 0.085)))
        if r.random() < 0.13:
            tone *= 0.76
        s.tone[s.cut(x0, y0, x1, y1)] = tone
        s.groove(x0, y0, x1, y1, 0.2)
        k = r.random() / fuss
        if k < 0.13 and dx > 4 and dy > 4:  # finer panels
            nx, ny = max(1, round(dx / r.uniform(2.2, 4))), max(1, round(dy / r.uniform(1.8, 3.4)))
            for i in range(nx):
                for j in range(ny):
                    a, b = x0 + 0.6 + (dx - 1.2) * i / nx, y0 + 0.6 + (dy - 1.2) * j / ny
                    if r.random() < 0.85:
                        s.tone[s.cut(a, b, a + (dx - 1.2) / nx, b + (dy - 1.2) / ny)] = tone * r.uniform(0.82, 1.12)
                        s.groove(a, b, a + (dx - 1.2) / nx, b + (dy - 1.2) / ny, 0.09, 0.14, 0.7, 0.12)
        elif k < 0.33 and dx > 3 and dy > 3:  # hatches and housings
            for _ in range(r.randint(1, 3)):
                a, b = r.uniform(0.8, 2.6), r.uniform(0.7, 2.2)
                px, py = r.uniform(x0 + 0.8, x1 - 0.8 - a), r.uniform(y0 + 0.8, y1 - 0.8 - b)
                if px > x0 + 0.5 and py > y0 + 0.5:
                    s.raised(px, py, px + a, py + b, 0.22, tone * r.uniform(0.7, 1.1))
        elif k < 0.40 and dy > 4:  # a row of vents
            m = int((dx - 1.6) / 0.7)
            b = r.uniform(1, min(3, dy - 2))
            py = r.uniform(y0 + 0.8, y1 - 0.8 - b)
            for i in range(min(m, 9)):
                c = s.cut(x0 + 0.8 + i * 0.7, py, x0 + 1.15 + i * 0.7, py + b)
                s.height[c], s.tone[c] = -0.2, 0.5
        elif k < 0.52:  # one more line across it
            if dx > dy:
                m = snap(r.uniform(x0 + dx * 0.25, x1 - dx * 0.25))
                c = s.cut(m - 0.09, y0 + 0.2, m + 0.09, y1 - 0.2)
            else:
                m = snap(r.uniform(y0 + dy * 0.25, y1 - dy * 0.25))
                c = s.cut(x0 + 0.2, m - 0.09, x1 - 0.2, m + 0.09)
            s.height[c], s.tone[c] = -0.15, tone * 0.7
        elif k < 0.60 and min(dx, dy) > 4:  # a clipped corner
            m = r.uniform(1.6, min(dx, dy) * 0.6)
            for t in np.arange(0, m, 0.05):
                c = s.cut(x0 + t - 0.12, y0 + m - t - 0.12, x0 + t + 0.12, y0 + m - t + 0.12)
                s.height[c], s.tone[c] = -0.2, tone * 0.65

    def split(x0, y0, x1, y1, d):
        dx, dy = x1 - x0, y1 - y0
        fits = dy <= big[0] and dx <= big[1]
        if (fits and r.random() < 0.72) or (dx < small[1] * 1.6 and dy < small[0] * 1.6):
            return leaf(x0, y0, x1, y1)
        if dy / small[0] > dx / small[1]:
            m = snap(y0 + dy * r.uniform(0.32, 0.68))
            split(x0, y0, x1, m, d + 1)
            split(x0, m, x1, y1, d + 1)
        else:
            m = snap(x0 + dx * r.uniform(0.32, 0.68))
            split(x0, y0, m, y1, d + 1)
            split(m, y0, x1, y1, d + 1)

    split(0, 0, w, h, 0)
    return s


def machinery(w, h, seed):
    """What lies under the armour: blocks on blocks, pipes, and lamps in broken rows."""
    s, r = Sheet(w, h), random.Random(seed)
    s.tone[:] = 0.75
    for size, count in ((6, w * h // 14), (3, w * h // 4), (1.4, w * h // 2)):
        for _ in range(int(count)):
            a, b = r.uniform(0.3, 1) * size, r.uniform(0.3, 1) * size
            if r.random() < 0.5:
                a, b = a * 1.7, b * 0.5
            x, y = r.uniform(0, w - a), r.uniform(0, h - b)
            s.raised(x, y, x + a, y + b, r.uniform(0, 0.55), r.uniform(0.5, 1.45))
            s.rim[s.cut(x, y, x + a, y + b)] *= 0.55
    for _ in range(int(w * h / 26)):
        x, y, n = r.uniform(0, w - 9), r.uniform(0, h - 1), r.randint(3, 11)
        for i in range(n):
            if r.random() < 0.72:
                s.lamp[s.cut(x + i * 0.62, y, x + i * 0.62 + 0.36, y + 0.42)] = r.uniform(0.45, 1)
    return s


armour, belly, small, deep = plating(64, 360, 4), plating(64, 360, 9), plating(96, 96, 14, (9, 8), (3.4, 3), 1.5), machinery(72, 72, 5)


def hash2(a, b, k):
    h = np.sin(a * 127.1 + b * 311.7 + k * 74.7) * 43758.5453
    return h - np.floor(h)


def noise(p, scale):
    q = p * scale
    i = np.floor(q)
    f = q - i
    f = f * f * (3 - 2 * f)
    r = 0
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                a = i + np.array([dx, dy, dz])
                h = np.sin(a[..., 0] * 127.1 + a[..., 1] * 311.7 + a[..., 2] * 74.7) * 43758.5453
                w = np.where(dx, f[..., 0], 1 - f[..., 0]) * np.where(dy, f[..., 1], 1 - f[..., 1]) * np.where(dz, f[..., 2], 1 - f[..., 2])
                r = r + (h - np.floor(h)) * w
    return r


# the shell's plates run with its outline; elsewhere they lie on the side a face looks to
over = (paint == HULL) & (np.abs(Z - top(X, Y)) < 0.5) & (nrm[..., 2] > 0.35)
under = (paint == HULL) & (np.abs(Z - low(X, Y)) < 0.5) & (nrm[..., 2] < -0.35)
U = np.where(over | under, np.minimum(X / wide(Y), 0.999) * 63.9, np.where(side == 0, Y + 200, X))
V = np.where(over | under, Y + 200, np.where(side == 2, Y + 200, Z + 40))
swap = side == 0
is_deep = np.isin(paint, (DEEP, BAND))


def pick(name):
    a = small.look(name, U, V)
    a = np.where(over, armour.look(name, U, V), np.where(under, belly.look(name, U, V), a))
    return np.where(is_deep, deep.look(name, U, V), a)


height, tone, rim, lamp = (pick(n) for n in ('height', 'tone', 'rim', 'lamp'))
smooth = np.isin(paint, (GLOW, FIRE, POWER, NOZZLE, TEAM))
height, tone, rim = np.where(smooth, 0, height), np.where(smooth, 1, tone), np.where(smooth, 0, rim)
edge = paint == EDGE  # a cut plate's edge: layers, no plating
height, tone, rim = np.where(edge, np.where((Z * 1.6) % 1 < 0.2, -0.12, 0), height), np.where(edge, np.where((Z * 1.6) % 1 < 0.2, 0.7, 1), tone), np.where(edge, 0, rim)

# engine metal: turned bands and brushed streaks
band = np.floor(Y * 0.9)
tone = np.where(paint == NOZZLE, 0.85 + 0.3 * hash2(band, band * 0, 3) + 0.25 * (noise(pos * np.array([1, 0.08, 1]), 2.2) - 0.5), tone)

cloud = noise(pos, 0.055) * 0.55 + noise(pos, 0.15) * 0.3 + noise(pos, 0.5) * 0.15
fleck = noise(pos, 0.9) * 0.6 + noise(pos, 2.4) * 0.4
streak = noise(pos * np.array([1.0, 0.08, 1.0]), 0.5)
BASE = np.array([[0.405, 0.42, 0.465], [0.15, 0.155, 0.175], [0.27, 0.275, 0.30], [0.315, 0.32, 0.345], [0.40, 0.40, 0.415], [0.05, 0.05, 0.058], [0.02, 0.01, 0.04], [0.02, 0.02, 0.02], [0.09, 0.05, 0.12], [0.62, 0.62, 0.64]])
col = BASE[np.clip(paint, 0, 9)]
wear = np.clip(cloud * 2.4 - 0.75, 0, 1)  # where the finish has gone: brighter, patchier
patch = np.clip((noise(pos, 0.21) * 0.55 + fleck * 0.45) * 5.2 - 2.75, 0, 1) * np.clip(cloud * 2.6 - 0.7, 0.15, 1)  # scoured metal
stain = np.clip((noise(pos + 31, 0.13) * 0.6 + noise(pos + 5, 0.7) * 0.4) * 4.2 - 2.35, 0, 1)
k = tone * (0.74 + 0.40 * cloud + 0.20 * patch - 0.20 * stain) * (0.93 + 0.14 * streak) * (0.95 + 0.10 * fleck) * (0.95 + 0.10 * shade)
rimlight = rim * (0.16 + 0.44 * np.clip(wear * 0.8 + fleck * 0.8 - 0.2, 0, 1))
sharp = np.clip(ridge * 2.2 - 0.35, 0, 1) * np.isin(paint, (HULL, METAL, NOZZLE, EDGE, TEAM)) * (0.45 + 0.55 * fleck)
k = k * (1 + rimlight + 0.55 * sharp)
grit = np.clip((1 - tight) * 1.3, 0, 1)
col = col * k[..., None] * (0.36 + 0.64 * occ)[..., None] * (1 - 0.38 * grit)[..., None]
# dirt gathers beside the trenches and streams aft of them
col = col * (1 - 0.22 * np.clip(noise(pos * np.array([1, 0.12, 1]), 0.32) * 2 - 1.1, 0, 1))[..., None]

team = np.where(paint == TEAM, 0.95, 0.0) * np.clip(1.1 - sharp * 1.2, 0, 1) * np.clip(0.55 + 0.7 * cloud, 0, 1)

# light: only down in the works, in the deck gaps, and from the weapon
glow = np.zeros_like(col)
PALE = np.array([1.0, 0.92, 0.76])
glow += (lamp * (paint == DEEP) * np.where(Y > 141, 0.12, 0.85) * np.where(np.hypot(X, Y + 62) < 38, 0.5, 1))[..., None] * PALE
along = np.where(side == 1, X, Y)
cell, run = np.floor(along / 0.62), np.floor(along / 5.0)
fu, fv = (along / 0.62) % 1, (Z / 0.75) % 1
rows_ = np.floor(Z / 0.75)
panes = (paint == BAND) & (side != 2) & (fu > 0.24) & (fu < 0.80) & (fv > 0.22) & (fv < 0.80)
panes &= (hash2(run, rows_, 5) > 0.42) & (hash2(cell, rows_, 7) > 0.30)
glow += panes[..., None] * PALE * (0.45 + 0.55 * hash2(cell, rows_, 6))[..., None]
VIOLET = np.array([0.60, 0.24, 1.0])
to_core = np.array(CORE) - pos
far = np.linalg.norm(to_core, axis=-1)
facing = np.clip((nrm * to_core).sum(-1) / np.maximum(far, 1e-3), 0, 1)
wash = facing * np.clip(1 - (far - 13) / 32, 0, 1) ** 1.6 * (0.35 + 0.65 * occ) * ~np.isin(paint, (GLOW, POWER, FIRE))
glow += wash[..., None] * VIOLET * 0.34
power = (paint == POWER) * np.where(far < 24, 0.95, 0.5 + 0.35 * (np.abs((Y / 1.9) % 1 - 0.5) < 0.3))
glow += power[..., None] * VIOLET
d = to_core / 12.5
bands = noise(np.stack([d[..., 0] * 0.8, d[..., 1] * 0.8, d[..., 2] * 5.0], -1) + 7, 1.5)
curl = noise(d * 1.0 + 3 + bands[..., None], 2.4)
lens = np.abs(d[..., 2] + 0.12 * (curl - 0.5))  # brightest round its waist, black at the poles
well = np.clip(1.15 - lens * 1.5, 0, 1) ** 1.5 * (0.25 + 0.95 * np.clip(bands * 2.2 - 0.6, 0, 1)) + 0.30 * np.clip(curl * 2.4 - 1.4, 0, 1) + 0.03
glow = np.where((paint == GLOW)[..., None], np.stack([0.60 * well + 0.35 * np.clip(well - 0.6, 0, 1), 0.20 * well + 0.55 * np.clip(well - 0.6, 0, 1), 1.0 * well], -1), glow)
ex, ez = np.where(X > 16, X - 32, X), np.where(X > 16, Z - 2.6, Z - 3)
rr = np.hypot(ex, ez) / np.where(X > 16, 8.8, 11.4) / 0.765
heat = np.clip(1.12 - 0.55 * rr**2.4, 0, 1)
glow = np.where((paint == FIRE)[..., None], np.stack([heat, heat**1.25 * 0.97, heat**1.7 * 0.95], -1), glow)
throat = (paint == NOZZLE) & (nrm[..., 1] > -0.3) & (occ < 0.75) & (Y > 138) & (np.abs(X - 17.2) > 4.5)
glow += (throat * np.clip(1.1 - rr, 0, 0.5))[..., None] * np.array([1.0, 0.75, 0.5]) * 0.5

# relief: the drawings' height, then the rounded edges of the shape itself
same = full & np.roll(full, 1, 0) & np.roll(full, -1, 0) & np.roll(full, 1, 1) & np.roll(full, -1, 1)
height = height + 0.018 * fleck
dx = np.where(same, (np.roll(height, -1, 1) - np.roll(height, 1, 1)) * 0.5 * PPU, 0)
dy = np.where(same, (np.roll(height, -1, 0) - np.roll(height, 1, 0)) * 0.5 * PPU, 0)
n = np.stack([-dx * 0.8, -dy * 0.8, np.ones_like(dx)], -1)
n /= np.linalg.norm(n, axis=-1, keepdims=True)
round_ = np.where(full[..., None] & (round_[..., 2:] > 0.2), round_, np.array([0, 0, 1.0]))
n = np.stack([n[..., 0] + round_[..., 0], n[..., 1] + round_[..., 1], n[..., 2] * np.maximum(round_[..., 2], 0.2)], -1)
n = np.where(np.isin(paint, (GLOW, FIRE))[..., None], np.array([0, 0, 1.0]), n)
n /= np.linalg.norm(n, axis=-1, keepdims=True)
SHINE = np.array([0.36, 0.14, 0.26, 0.42, 0.50, 0.60, 0.12, 0.0, 0.5, 0.35])
gloss = SHINE[np.clip(paint, 0, 9)] * (0.45 + 0.8 * cloud + 0.55 * patch - 0.35 * stain) * np.clip(tone, 0.5, 1.15) * (1 - 0.6 * grit) + 0.5 * rimlight + 0.30 * sharp
gloss = np.where(paint == FIRE, 0, gloss)


# spare corners of the sheet hold the plain violets of the halo round the core (rim, below)
used = full.copy()
for s in range(3):
    used |= np.roll(used, 1, 0) | np.roll(used, -1, 0) | np.roll(used, 1, 1) | np.roll(used, -1, 1)
ii = np.cumsum(np.cumsum(np.pad(used, ((1, 0), (1, 0))).astype(np.int64), 0), 1)
free = np.argwhere(ii[12:, 12:] - ii[:-12, 12:] - ii[12:, :-12] + ii[:-12, :-12] == 0)
HALO = []
for radius, level in ((12.9, 0.30), (13.2, 0.22), (13.6, 0.17), (14.1, 0.13), (14.7, 0.10), (15.4, 0.08), (16.2, 0.06), (17.1, 0.045), (18.1, 0.03), (19.2, 0.02)):
    r, c = free[0]
    free = free[np.abs(free - free[0]).max(1) >= 12]
    glow[r : r + 12, c : c + 12] = VIOLET * level
    HALO.append((radius, ((c + 6) / SIZE, 1 - (r + 6) / SIZE)))


def save(name, rgb, alpha=None):
    a = np.ones((SIZE, SIZE, 4), dtype=np.float32)
    a[..., :3] = np.clip(rgb, 0, 1)
    if alpha is not None:
        a[..., 3] = np.clip(alpha, 0, 1)
    a = np.rint(a * 255) / 255
    img = bpy.data.images.new(name, SIZE, SIZE, alpha=alpha is not None)
    img.colorspace_settings.name = 'Non-Color'
    img.alpha_mode = 'CHANNEL_PACKED'
    img.pixels.foreach_set(a[::-1].ravel())
    img.filepath_raw = os.path.join(OUT, name + '.PNG')
    img.file_format = 'PNG'
    scene.render.image_settings.compression = 100
    img.save()
    print('SHIP', name, os.path.getsize(img.filepath_raw) // 1024, 'KB')


print('SHIP colour', [round(float(c), 3) for c in col[full].mean(0)], 'team', round(float((team[full] > 0.1).mean()), 4))
save(NAME, col, team)
save(NAME + '_B', n * 0.5 + 0.5, gloss)
save(NAME + '_L', glow)

# ---- the model file -------------------------------------------------------------------------------------
def chunk(kind, data, box=False):
    return struct.pack('<II', kind, len(data) | (0x80000000 if box else 0)) + data


def text(s):
    return s.encode('ascii') + b'\0'


def mini(kind, data):
    return struct.pack('<BB', kind, len(data)) + data


BONES = [('Root', -1, (0, 0, 0)), ('Hull', 0, (0, 0, 0)), ('Collision', 0, (0, 0, 0)), ('Lights', 0, (0, 0, 0)), ('Shield', 0, (0, 0, 0))]
for n_, x, y, z, k_ in GUNS:
    # (a fire point's X is the way its arc looks: outward, as on the ship whose names these are)
    out_ = lambda *at: Matrix.Translation(at) @ Matrix.Diagonal((-1, -1, 1, 1)) if x < 0 else at
    BONES += [(n_, 0, (x, y, z + 1.4)), (n_ + '_FP_01', 0, out_(x + 1.05 * k_, y - 8 * k_, z + 1.8 * k_)), (n_ + '_FP_02', 0, out_(x - 1.05 * k_, y - 8 * k_, z + 1.8 * k_))]
BONES += [
    ('HP_Shield_Generator', 0, (0, 120, 60)), ('HP_Hangar', 0, (0, 30, -18)), ('HP_Gravity_Well', 0, tuple(CORE)),
    ('PE_Sith_Interdictor_L', 0, (0, 156, 3)), ('PE_Sith_Interdictor_S', 0, (32, 154, 2.6)), ('PE_Sith_Interdictor_S', 0, (-32, 154, 2.6)),
]


def bone(name, parent, at):
    m = [v for row in at[:3] for v in row] if isinstance(at, Matrix) else (1, 0, 0, at[0], 0, 1, 0, at[1], 0, 0, 1, at[2])
    return chunk(0x202, chunk(0x203, text(name)) + chunk(0x206, struct.pack('<iII12f', parent, 1, 0, *m)), True)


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


def geometry(me, both=False, some=None, frame=None):
    """Corners with the same position, normal and texture point are one vertex. `both` adds the mirror image. `some`: only those faces; `frame`: as they lie there."""
    me.calc_loop_triangles()
    me.calc_tangents() if me.uv_layers else None
    uv = me.uv_layers.active.data if me.uv_layers else None
    seen, verts, idx = {}, [], []
    for t in me.loop_triangles:
        if some is not None and not some[t.polygon_index]:
            continue
        for li in t.loops:
            l = me.loops[li]
            p, nn = me.vertices[l.vertex_index].co, l.normal
            tu = (uv[li].uv.x, 1 - uv[li].uv.y) if uv else (0, 0)
            key = (l.vertex_index, round(nn.x, 3), round(nn.y, 3), round(nn.z, 3), round(tu[0], 5), round(tu[1], 5))
            i = seen.get(key)
            if i is None:
                i = seen[key] = len(verts)
                tan = l.tangent if uv else Vector((1, 0, 0))
                b = -l.bitangent if uv else Vector((0, 1, 0))  # the texture's v runs down
                verts.append((p.copy(), nn.copy(), tu, tan.copy(), b.copy()))
            idx.append(i)
    if frame:
        back = frame.inverted()
        way = back.to_3x3()
        verts = [(back @ p, (way @ nn).normalized(), tu, (way @ tan).normalized(), (way @ b).normalized()) for p, nn, tu, tan, b in verts]
    if both:
        flip = lambda v: Vector((-v.x, v.y, v.z))
        k = len(verts)
        verts += [(flip(p), flip(nn), tu, flip(tan), flip(b)) for p, nn, tu, tan, b in verts]
        idx += [i + k for a, b, c in zip(idx[::3], idx[1::3], idx[2::3]) for i in (a, c, b)]
    verts = [struct.pack('<3f3f2f6f3f3f4f4I', *p, *nn, *tu, *([0.0] * 6), *tan, *b, 1, 1, 1, 1, 0, 0, 0, 0) + struct.pack('<4f', 1, 0, 0, 0) for p, nn, tu, tan, b in verts]
    assert len(verts) < 65536, len(verts)
    assert len(verts[0]) == 128, len(verts[0])
    g = chunk(0x10001, struct.pack('<II', len(verts), len(idx) // 3) + b'\0' * 120)
    g += chunk(0x10002, text('alD3dVertNU2U3U3')) + chunk(0x10005, b''.join(verts)) + chunk(0x10004, struct.pack('<%dH' % len(idx), *idx))
    print('SHIP mesh', len(verts), 'corners', len(idx) // 3, 'triangles')
    return chunk(0x10000, g, True)


def mesh(name, me, mat_, hidden=False, collision=False, both=False, some=None, frame=None):
    c = np.array([v.co for v in me.vertices])
    if some is not None:
        c = c[sorted({v for p in me.polygons if some[p.index] for v in p.vertices})]
    if frame:
        c = np.array([frame.inverted() @ Vector(v) for v in c])
    if both:
        c = np.concatenate([c, c * (-1, 1, 1)])
    info = struct.pack('<I6fIII', 1, *c.min(0), *c.max(0), 0, int(hidden), int(collision)) + b'\0' * 88
    return chunk(0x400, chunk(0x401, text(name)) + chunk(0x402, info) + mat_ + geometry(me, both, some, frame), True)


# lights: only the faces that have any, a hair above the hull
def light_mesh():
    me = ship.data.copy()
    bm = bmesh.new()
    bm.from_mesh(me)
    uvl = bm.loops.layers.uv.active
    bright = glow.max(-1)
    drop = []
    guns = bm.faces.layers.int['gun']
    for f in bm.faces:
        if f[guns]:
            drop.append(f)
            continue
        us = [(l[uvl].uv.x * SIZE, (1 - l[uvl].uv.y) * SIZE) for l in f.loops]
        x0, x1 = int(min(p[0] for p in us)), int(max(p[0] for p in us)) + 1
        y0, y1 = int(min(p[1] for p in us)), int(max(p[1] for p in us)) + 1
        if not (bright[y0:y1, x0:x1] > 0.015).any():
            drop.append(f)
    bmesh.ops.delete(bm, geom=drop, context='FACES')
    bm.to_mesh(me)
    bm.free()
    for vt in me.vertices:
        vt.co = vt.co + vt.normal * 0.05
    return me


def halo():
    """Shells round the core, inside out: only their far side is drawn, and the core hides all of it but a ring."""
    bm = bmesh.new()
    uvl = bm.loops.layers.uv.new('uv')
    for radius, at in HALO:
        old = set(bm.faces)
        bmesh.ops.create_uvsphere(bm, u_segments=32, v_segments=16, radius=radius, matrix=Matrix.Translation(CORE))
        for f in set(bm.faces) - old:
            f.normal_flip()
            f.smooth = True
            for l in f.loops:
                l[uvl].uv = at
    bmesh.ops.triangulate(bm, faces=bm.faces)
    me = bpy.data.meshes.new('halo')
    bm.to_mesh(me)
    bm.free()
    return me


def plain(sections_fn):
    bm = bmesh.new()
    sections_fn(bm)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    me = bpy.data.meshes.new('c')
    bm.to_mesh(me)
    bm.free()
    return me


def hull_shape(bm):
    """What shots and ships run into: the big pieces without their fittings."""
    def lump(rings):
        vs = [[bm.verts.new(p) for p in r] for r in rings]
        m = len(rings[0])
        for a, b in zip(vs, vs[1:]):
            for i in range(m):
                bm.faces.new((a[i], a[(i + 1) % m], b[(i + 1) % m], b[i]))
        bm.faces.new(vs[0])
        bm.faces.new(list(reversed(vs[-1])))

    for s in (1, -1):  # each side of the shell, cut back to the slot forward of the bay
        rs = []
        for y in (156, 140, 100, 40, 0, -30, -62, -96, -124, -150, -172, -194):
            w = float(wide(y))
            i = 0 if y >= -30 else float(np.interp(-y, [62, 96, 124, 150, 172, 200], [30, 27.3, 22.6, 16.4, 10, 4]))
            ts = [i + (w - i) * t for t in (0, 0.3, 0.6, 0.85, 1)]
            rs.append([(s * x, y, float(top(x, y))) for x in ts] + [(s * x, y, float(low(x, y))) for x in reversed(ts)])
        lump(rs)
    lump([[(x, y, z) for x, y in ((4, f), (w, f + 14), (w, b), (-w, b), (-w, f + 14), (-4, f))] for z, f, b, w in ((22, 62, 138, 12), (50, 100, 139, 8), (58, 104, 138, 7))])
    lump([[(x, y, z) for x, y in ((24, 119), (24, 133), (-24, 133), (-24, 119))] for z in (42, 47)])
    bmesh.ops.create_icosphere(bm, subdivisions=2, radius=27, matrix=Matrix.Translation(CORE))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)


def bubble(bm):
    bmesh.ops.create_icosphere(bm, subdivisions=3, radius=1, matrix=Matrix.Translation((0, -18, 14)) @ Matrix.Diagonal((80, 205, 62, 1)))


turning = np.empty(len(ship.data.polygons), dtype=np.int32)
ship.data.attributes['gun'].data.foreach_get('value', turning)
skin = material('MeshBumpColorize.fx', [
        ('Emissive', (0.0, 0.0, 0.0, 0.0)), ('Diffuse', (1.0, 1.0, 1.0, 0.0)), ('Specular', (1.0, 1.0, 1.0, 0.0)), ('Shininess', 32.0),
        ('Colorization', (0.75, 0.08, 0.08, 1.0)), ('UVOffset', (0.0, 0.0, 0.0, 0.0)), ('BaseTexture', NAME + '.PNG'), ('NormalTexture', NAME + '_B.PNG')])
meshes = [
    (1, mesh('Hull', ship.data, skin, both=True, some=turning == 0)),
    (2, mesh('Collision', plain(hull_shape), material('MeshCollision.fx', [('Color', (0.0, 0.0, 1.0, 0.5))]), True, True)),
    (3, mesh('Lights', light_mesh(), material('MeshAdditive.fx', [
        ('BaseTexture', NAME + '_L.PNG'), ('UVScrollRate', (0.0, 0.0, 0.0, 0.0)), ('Color', (1.0, 1.0, 1.0, 0.0))]), both=True)),
    # never drawn: that there is one tells the game the hull may shade itself (model.js), as the mod's ships do
    (1, mesh('Shadow', plain(hull_shape), material('MeshShadowVolume.fx', [('DebugColor', (0.0, 1.0, 1.0, 1.0))]))),
    (1, mesh('Core_Halo', halo(), material('MeshAdditive.fx', [
        ('BaseTexture', NAME + '_L.PNG'), ('UVScrollRate', (0.0, 0.0, 0.0, 0.0)), ('Color', (1.0, 1.0, 1.0, 0.0))]))),
    (4, mesh('Shield', plain(bubble), material('MeshShield.fx', [
        ('Color', (0.35, 0.12, 0.45, 1.0)), ('EdgeBrightness', 0.5), ('BaseUVScale', 20.0), ('WaveUVScale', 1.0), ('DistortUVScale', 1.0),
        ('BaseUVScrollRate', 1.0), ('WaveUVScrollRate', 1.0), ('DistortUVScrollRate', 1.0),
        ('BaseTexture', 'None'), ('WaveTexture', 'None'), ('DistortionTexture', 'None')]), True)),
]

def gun(i):
    """The housing and the barrels of one stand's gun, each about where it moves."""
    return [mesh(n, ship.data, skin, some=turning == 2 * i + k, frame=STANDS[i][0] @ at)
            for n, k, at in (('Turret', 1, Matrix.Identity(4)), ('Barrels', 2, BREECH))]


# one shape for the two large guns and one for the six others, whose plates are darker
large, small = gun(0), gun(2)
flip = Matrix.Diagonal((-1, 1, 1, 1))
for i, (m, k) in enumerate(STANDS):
    house, barrels = small if i else large
    for side_, at in (('R', m), ('L', flip @ m @ flip)):
        BONES += [(f'GUN_{i + 1}_{side_}@0', 0, at), (f'GUN_{i + 1}_{side_}@0B', len(BONES), BREECH)]
        meshes += [(len(BONES) - 2, house), (len(BONES) - 1, barrels)]
names = [b[0] for b in BONES]
joins = chunk(0x601, mini(1, struct.pack('<I', len(meshes))) + mini(4, struct.pack('<I', 3)))
for i, (b, _) in enumerate(meshes):
    joins += chunk(0x602, mini(2, struct.pack('<I', i)) + mini(3, struct.pack('<I', b)))
for i, b in enumerate(names):
    if b.startswith('PE_'):
        joins += chunk(0x603, mini(5, text(b.lower())) + mini(6, struct.pack('<I', i)) + mini(7, struct.pack('<I', 0)))
data = chunk(0x200, chunk(0x201, struct.pack('<I', len(BONES)) + b'\0' * 124) + b''.join(bone(*b) for b in BONES), True)
data += b''.join(m for _, m in meshes) + chunk(0x600, joins, True)
path = os.path.join(OUT, NAME + '.ALO')
with open(path, 'wb') as f:
    f.write(data)
print('SHIP', NAME + '.ALO', len(data) // 1024, 'KB')
