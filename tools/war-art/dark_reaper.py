# Galactic War fork (GPL-3.0-or-later): the Dark Reaper, modelled and painted from nothing (decision 256).
#
#   blender -b --factory-startup --python tools/war-art/dark_reaper.py
#
# Writes public/war-art/WAR_DARK_REAPER.ALO (the game's model format, which public/js/alo.js reads) and its textures. No game
# or mod data goes in: the shapes are the numbers below. The bow is at -Y, up is +Z, one unit is one of the game's.
#
# A saucer: an eighth of it (from 0 to 45 degrees) is built, unwrapped and painted, and stands there eight times, turned and
# mirrored; the four channels lie on the diagonals. The bridge at the bow and the engines astern are halves, mirrored once.
# SHAPE_ONLY=<folder> renders the bare shape there and stops.
import math, os, random, struct, sys
import bpy, bmesh
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'public', 'war-art')
NAME = 'WAR_DARK_REAPER'
SIZE = int(os.environ.get('SHEET', 4096))  # smaller for a quick look
random.seed(256)

# what a face is painted as: armour, darker armour, the works under it, bare metal, engine metal, a window band, the
# harvester's light, engine fire, team colour
HULL, DARK, DEEP, METAL, NOZZLE, BAND, GLOW, FIRE, TEAM = range(9)
PAINTS = 9
D = math.radians
END = D(45)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
groups = {'wedge': [], 'half': [], 'one': []}
parts = groups['wedge']


# ---- the dome and what lies under it, as profiles --------------------------------------------------------
def curve(table):
    """A smooth line through (x, value) points that never overshoots them (monotone cubic)."""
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


top = curve([(100, 318), (165, 305), (240, 284), (330, 251), (440, 203), (560, 139), (660, 79), (740, 30), (790, 6)])
low = curve([(430, -112), (540, -96), (640, -78), (720, -60), (790, -42)])


def spot(f, r, a, lift=0.0):
    """The point on a profile at radius r and angle a, `lift` out along the surface's own normal."""
    e = 0.5
    s = float(f(r + e) - f(r - e)) / (2 * e)
    up = 1 if f is top else -1
    k = up / math.hypot(1, s)
    rr, z = r - s * k * lift, float(f(r)) + k * lift
    return Vector((rr * math.cos(a), rr * math.sin(a), z))


def frame(f, r, a):
    """The turn that lays a part flat there: x outward, y round, z off the surface."""
    n = (spot(f, r, a, 1) - spot(f, r, a)).normalized()
    y = Vector((-math.sin(a), math.cos(a), 0))
    return Matrix((y.cross(n), y, n)).transposed()


FINE = 1.0  # how much of the texture sheet a part gets for its size: less for small things and dark places


# ---- making parts ------------------------------------------------------------------------------------
def add(bm, paint, bevel=0.0, fix=True):
    if fix:
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new('p')
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new('p', me)
    scene.collection.objects.link(ob)
    if bevel:
        m = ob.modifiers.new('b', 'BEVEL')
        m.width, m.segments, m.limit_method, m.angle_limit = bevel, 1, 'ANGLE', D(28)
        bpy.context.view_layer.objects.active = ob
        ob.select_set(True)
        bpy.ops.object.modifier_apply(modifier='b')
        ob.select_set(False)
        me = ob.data
    for n, v in (('paint', paint), ('shade', random.random()), ('fine', FINE)):
        me.attributes.new(n, 'FLOAT', 'FACE').data.foreach_set('value', [v] * len(me.polygons))
    parts.append(ob)
    return ob


def loft(rs, paint, bevel=0.0):
    """Skin through rings of points (each the same count), closed at both ends."""
    bm = bmesh.new()
    vs = [[bm.verts.new([float(c) for c in p]) for p in r] for r in rs]
    n = len(rs[0])
    for a, b in zip(vs, vs[1:]):
        for i in range(n):
            bm.faces.new((a[i], a[(i + 1) % n], b[(i + 1) % n], b[i]))
    bm.faces.new(vs[0])
    bm.faces.new(list(reversed(vs[-1])))
    return add(bm, paint, bevel)


def box(c, s, paint, rot=None, bevel=0.0, taper=1.0, slope=0.0):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts:
        k = taper if v.co.z > 0 else 1
        v.co = Vector((v.co.x * s[0] * k + (slope if v.co.z > 0 else 0), v.co.y * s[1] * k, v.co.z * s[2]))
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
    for a, b in list(zip(rows, rows[1:])) + ([(rows[-1], rows[0])] if closed else []):
        for i in range(seg):
            j = (i + 1) % seg
            bm.faces.new(list(dict.fromkeys([a[i % len(a)], a[j % len(a)], b[j % len(b)], b[i % len(b)]])))
    return add(bm, paint)


def tube(a, b, r, paint, seg=8, r2=None):
    a, b = Vector(a), Vector(b)
    return turn([(0, 0), (r, 0), (r2 or r, (b - a).length), (0, (b - a).length)], a, b - a, paint, seg)


def sweep(profile, paint, a0=0.0, a1=END, n=12, outward=None):
    """A profile of (r, z) points swept round the axis; an open skin. `outward` is the way its first face should look."""
    bm = bmesh.new()
    vs = [[bm.verts.new((r * math.cos(a), r * math.sin(a), z)) for r, z in profile] for a in np.linspace(a0, a1, n + 1)]
    for p, q in zip(vs, vs[1:]):
        for i in range(len(profile) - 1):
            bm.faces.new((p[i], p[i + 1], q[i + 1], q[i]))
    bm.normal_update()
    f = bm.faces[0] if not bm.faces.ensure_lookup_table() else None
    if outward and f.normal.dot(Vector((outward[0], 0, outward[1]))) < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
    return add(bm, paint, 0, False)


THICK = 15.0  # from the armour's face down to the works' floor


def plate(f, r0, r1, a0, a1, paint=HULL, h=0.0, gap=1.6, bevel=1.8, deep=THICK + 1, step=46, keep0=False, keep1=False):
    """A slab of armour that follows the surface, between two radii and two angles (numbers, or functions of the radius).
    keep0, keep1: that side runs on to its mirror image, so it has no edge there."""
    a0_, a1_ = (x if callable(x) else (lambda r, x=x: x) for x in (a0, a1))
    r0, r1 = r0 + gap / 2, r1 - gap / 2
    rs = [r0, r0 + bevel] + list(np.linspace(r0 + bevel, r1 - bevel, max(2, int((r1 - r0) / step) + 2)))[1:-1] + [r1 - bevel, r1]
    n = max(1, round(math.degrees(a1_(r1) - a0_(r1)) / 3.75))
    grid = []
    for i, r in enumerate(rs):
        lo, hi = a0_(r) + (0 if keep0 else gap / 2 / r), a1_(r) - (0 if keep1 else gap / 2 / r)
        b = bevel / r
        an = ([] if keep0 else [lo]) + list(np.linspace(lo + (0 if keep0 else b), hi - (0 if keep1 else b), n + 1)) + ([] if keep1 else [hi])
        row = []
        for j, a in enumerate(an):
            edge = i in (0, len(rs) - 1) or (j == 0 and not keep0) or (j == len(an) - 1 and not keep1)
            row.append(spot(f, r, a, h - (bevel if edge else 0)))
        grid.append(row)
        if i in (0, len(rs) - 1):
            grid.insert(0 if i == 0 else len(grid), [spot(f, r, a, -deep) for a in an])
    bm = bmesh.new()
    vs = [[bm.verts.new(p) for p in row] for row in grid]
    m = len(vs[0])
    for p, q in zip(vs, vs[1:]):
        for j in range(m - 1):
            bm.faces.new((p[j], q[j], q[j + 1], p[j + 1]))
    for side, on in ((0, not keep0), (m - 1, not keep1)):  # down the sides
        if on:
            r_ = [rs[i] for i in range(len(rs))]
            feet = [vs[0][side]] + [bm.verts.new(spot(f, r, (a0_(r) + gap / 2 / r) if side == 0 else (a1_(r) - gap / 2 / r), -deep)) for r in r_[1:-1]] + [vs[-1][side]]
            up = [vs[i + 1][side] for i in range(len(rs))]
            for i in range(len(rs) - 1):
                bm.faces.new((feet[i], feet[i + 1], up[i + 1], up[i]) if side == 0 else (feet[i + 1], feet[i], up[i], up[i + 1]))
    bm.normal_update()
    bm.faces.ensure_lookup_table()
    mid = bm.faces[(len(vs) // 2 - 1) * (m - 1) + (m - 1) // 2]  # one in the middle of the slab's face
    if mid.normal.z * (1 if f is top else -1) < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
    return add(bm, paint, 0, False)


def works(f, r0, r1, a0, a1, seed, full=1.0, high=0.9, size=1.0):
    """What the armour leaves bare: blocks, ducts and pipes on the floor under it."""
    global FINE
    was, FINE = FINE, 0.42
    q = random.Random(seed)
    a0_, a1_ = (x if callable(x) else (lambda r, x=x: x) for x in (a0, a1))
    mid = (r0 + r1) / 2
    wide_ = mid * (a1_(mid) - a0_(mid))
    for _ in range(max(1, round((r1 - r0) * wide_ * 0.00013 * full))):  # tanks and housings that show from afar
        l, rad = q.uniform(48, 78), min(q.uniform(8, 12), (r1 - r0) * 0.2)
        r = q.uniform(r0 + rad + 3, r1 - rad - 3)
        l = min(l, r * (a1_(r) - a0_(r)) * 0.6)
        a = q.uniform(a0_(r) + (l / 2 + 3) / r, a1_(r) - (l / 2 + 3) / r)
        c, m = spot(f, r, a, -THICK + rad * 0.7), frame(f, r, a)
        turn([(0, -l / 2), (rad * 0.6, -l / 2), (rad, -l / 2 + 4), (rad, -6), (rad * 1.1, -6), (rad * 1.1, 6), (rad, 6), (rad, l / 2 - 4), (rad * 0.6, l / 2), (0, l / 2)], c, m @ Vector((0, 1, 0)), q.choice((DARK, METAL)), 10)
    for big, share in ((1.15, 0.0015), (0.6, 0.0026)):
        for _ in range(int((r1 - r0) * wide_ * share * full / size**2)):
            r = q.uniform(r0 + 3, r1 - 3)
            sx, sy, sz = (q.uniform(9, 26) * big * size, q.uniform(12, 40) * big * size, THICK * q.uniform(0.25, high))
            if q.random() < 0.35:
                sx, sy = sy, sx
            sx, sy = min(sx, (r1 - r0) * 0.8), min(sy, r * (a1_(r) - a0_(r)) * 0.6)
            r = min(max(r, r0 + sx / 2 + 1), r1 - sx / 2 - 1)
            a = q.uniform(a0_(r) + (sy / 2 + 1) / r, a1_(r) - (sy / 2 + 1) / r)
            box(spot(f, r, a, -THICK + sz / 2 - 1), (sx, sy, sz + 2), q.choice((DEEP, DEEP, METAL, DARK)), frame(f, r, a), 0, q.choice((1, 0.86)))
    for _ in range(max(1, int((r1 - r0) / 26 * full))):  # pipes that run round
        r, rad = q.uniform(r0 + 5, r1 - 5), q.uniform(1.6, 3.2)
        lo, hi = a0_(r) + 1 / r, a1_(r) - 1 / r
        u, v = sorted((q.uniform(lo, hi), q.uniform(lo, hi)))
        if v - u < 0.05:
            u, v = lo, hi
        an = np.linspace(u, v, max(2, int(math.degrees(v - u) / 5) + 1))
        fr = [(spot(f, r, a, -THICK * 0.35), frame(f, r, a)) for a in an]
        loft([[c + m @ Vector((rad * math.cos(t), 0, rad * math.sin(t))) for t in np.linspace(0, 2 * math.pi, 7)[:-1]] for c, m in fr], METAL)
    FINE = was


# ---- the dome's channels, on the diagonals ----------------------------------------------------------------
CH0, CH1 = 196, 716
half_w = lambda r: 13 + 27 * (r - CH0) / (CH1 - CH0)  # half as wide as the channel is there
rail_w = lambda r: 13 + 17 * (r - CH0) / (CH1 - CH0)
inner = lambda r: END - math.asin(min(1, half_w(r) / r))
outer = lambda r: END - math.asin(min(1, (half_w(r) + rail_w(r)) / r))
A = lambda deg: D(deg)

# the floor under the armour, in small pieces, so that what the armour covers can go
FINE = 0.62
sweep([(r, float(top(r)) - THICK) for r in np.linspace(168, 742, 30)], DEEP, n=24, outward=(0.3, 1))
sweep([(r, float(low(r)) + THICK) for r in np.linspace(500, 742, 12)], DEEP, n=24, outward=(0, -1))
FINE = 1.0

# the crown: petals, two and a half to an eighth, tall and pale
for a0, a1, k0 in ((0, 9, True), (9, 21, False), (21, 33, False)):
    plate(top, 172, 296, A(a0), A(a1), HULL, 5 if a0 != 9 else 2, keep0=k0)
plate(top, 172, 296, A(33), outer, HULL, 3)
# a shadowed ring of ribs under the petals
works(top, 296, 326, 0.0, outer, 5, 1.2)
for i in range(13):
    a = D(1.3 + i * 2.7)
    if a < outer(311) - 0.03:
        box(spot(top, 311, a, -6), (28, 5, 15), METAL, frame(top, 311, a), 0, 0.9)
# the smooth shoulder
for a0, a1, h, p, k0 in ((0, 14, 0, HULL, True), (14, 25.5, 3, DARK, False)):
    plate(top, 328, 424, A(a0), A(a1), p, h, keep0=k0)
plate(top, 328, 376, A(25.5), outer, HULL, 0)
plate(top, 376, 424, A(25.5), outer, DARK, -2)
# the broken bands: armour and bare works by turns
plate(top, 424, 500, A(0), A(8), HULL, 2, keep0=True)
works(top, 424, 500, A(8), A(23), 11)
plate(top, 424, 462, A(23), outer, HULL, 0)
works(top, 462, 500, A(23), outer, 12)
plate(top, 500, 528, A(0), A(17), DARK, 0, keep0=True)
works(top, 500, 588, A(17), A(29), 13)
works(top, 528, 588, 0.0, A(17), 14)
plate(top, 500, 588, A(29), outer, HULL, 3)
for a in (17, 29):  # what frames them
    box(spot(top, 544, A(a), -3), (88, 5, 17), METAL, frame(top, 544, A(a)), 0.8)
box(spot(top, 462, A(8), -3), (76, 5, 17), METAL, frame(top, 462, A(8)), 0.8)
box(spot(top, 462, A(23), -3), (76, 5, 17), METAL, frame(top, 462, A(23)), 0.8)
# the great lower plates
for a0, a1, h, k0 in ((0, 11.25, 4, True), (11.25, 22.5, 2, False), (22.5, 32, 4, False)):
    plate(top, 590, 718, A(a0), A(a1), HULL, h, keep0=k0)
plate(top, 590, 718, A(32), outer, HULL, 1)

# a channel: two rails that part toward the rim, a foot between them, works and the harvester's conduit within
for lo, hi, h in ((outer, inner, 11),):
    plate(top, CH0 - 6, CH1 + 12, lo, hi, HULL, h, gap=0.0, bevel=2.2, deep=26, step=80)
plate(top, 664, CH1 + 12, inner, END, HULL, 9, gap=0.0, bevel=2.2, deep=26, keep1=True)
plate(top, 602, 664, inner, END, DARK, 1, gap=0.0, bevel=2.2, deep=26, keep1=True)
FINE = 0.6
q = random.Random(3)
r = CH0 + 6
while r < 596:
    s = q.uniform(7, 18)
    w = half_w(r)
    a = END - (w * 0.68) / r
    box(spot(top, r + s / 2, a, -8), (s, w * 0.5, q.uniform(8, 17)), q.choice((METAL, DEEP, DARK)), frame(top, r + s / 2, a), 0, 0.9)
    r += s + q.uniform(2, 9)
rs = np.linspace(CH0 - 20, 604, 9)  # the conduit, tapering up to the crown
loft([[spot(top, r, END) + frame(top, r, END) @ Vector((0, (3.4 + 3.6 * i / 8) * math.cos(t), -2 + (3.4 + 3.6 * i / 8) * math.sin(t))) for t in np.linspace(0, 2 * math.pi, 11)[:-1]] for i, r in enumerate(rs)], GLOW)
for r in np.arange(224, 600, 34):  # clamps over it
    w = half_w(r)
    box(spot(top, r, END, -3), (5, w * 1.7, 9), METAL, frame(top, r, END), 0.6)
FINE = 0.8

# the crown's collar, its teeth, and the shaft down to the harvester
sweep([(178, 286), (176, 318), (170, 326), (140, 334), (130, 332), (124, 322), (122, 250)], DARK, n=12, outward=(1, 0))
for i in range(6):
    a = D(3.75 + i * 7.5)
    m = Matrix.Rotation(a, 3, 'Z')
    box(m @ Vector((157, 0, 331)), (40, 11, 9), HULL if i % 2 == 0 else METAL, m @ Matrix.Rotation(D(13), 3, 'Y'), 1.0, 0.86)
sweep([(122, 250), (116, 240), (116, 226), (104, 220), (104, 196), (90, 190), (90, 150)], DEEP, n=12, outward=(-1, 0))
for a in (11.25, 33.75):  # claws that hold it
    m = Matrix.Rotation(D(a), 3, 'Z')
    prof = [(134, 338, 12), (112, 352, 10), (86, 350, 7.5), (64, 334, 5), (52, 312, 1.6)]
    rr = []
    for i, (x, z, w) in enumerate(prof):
        p0, p1 = prof[max(0, i - 1)], prof[min(len(prof) - 1, i + 1)]
        t = Vector((p1[0] - p0[0], 0, p1[1] - p0[1])).normalized()
        n = Vector((-t.z, 0, t.x))
        c = Vector((x, 0, z))
        rr.append([m @ (c + n * (u * w * 0.8) + Vector((0, v * w * 0.55, 0))) for u, v in ((-1, 0.6), (0, 1), (1, 0.5), (1, -0.5), (0, -1), (-1, -0.6))])
    loft(rr, METAL)
# the harvester's heart, down the shaft
parts = groups['one']  # the heart and the mouth stand once, so that what turns in them turns one way
turn([(90, 176), (72, 196), (50, 211), (26, 219), (0, 222)], (0, 0, 0), (0, 0, 1), GLOW, 48)
parts = groups['wedge']
for z, r_ in ((206, 78), (222, 46)):
    sweep([(r_ + 5, z - 6), (r_ + 5, z + 4), (r_ - 5, z + 4), (r_ - 5, z - 6)], METAL, n=9, outward=(1, 0))

FINE = 0.7
# ---- the rim ----------------------------------------------------------------------------------------------
sweep([(720, 34), (724, 46), (738, 42), (742, 24), (770, 14)], DARK, n=12, outward=(0, 1))
sweep([(770, 14), (786, 2), (788, -10), (784, -24), (770, -34)], DEEP, n=32, outward=(1, 0))
sweep([(770, -34), (752, -40), (744, -52), (724, -62), (716, -52)], DARK, n=12, outward=(0, -1))
for i in range(24):  # teeth under the lower plates
    a = D((i + 0.5) * 45 / 24)
    m = Matrix.Rotation(a, 3, 'Z')
    box(m @ Vector((749, 0, 25)), (17, 9.5, 13), METAL if i % 4 else HULL, m @ Matrix.Rotation(D(24), 3, 'Y'), 0, 0.85)
for i in range(8):  # its outer armour, in blocks; one an eighth is a port
    if i == 5:
        continue
    a = D((i + 0.5) * 45 / 8)
    m = Matrix.Rotation(a, 3, 'Z')
    loft([[m @ Vector((x, y * k, z)) for x, z, k in ((768, 17, 0.98), (789, 7, 1), (797, -9, 1), (791, -28, 1), (768, -39, 0.98))] for y in (-35 if i % 2 else -33, 35 if i % 2 else 33)], DARK if i % 2 else HULL, 1.2)
m = Matrix.Rotation(D(5.5 * 45 / 8), 3, 'Z')
for y in (-29, 29):
    box(m @ Vector((782, y, -10)), (34, 11, 52), HULL, m, 1.6)
box(m @ Vector((784, 0, 11)), (26, 50, 10), DARK, m, 1.2)
box(m @ Vector((784, 0, -31)), (30, 50, 9), DARK, m, 1.2)
box(m @ Vector((788, 0, -10)), (3, 44, 30), BAND, m)
for y in (-12, 0, 12):
    box(m @ Vector((791, y, -10)), (6, 3, 30), METAL, m)

FINE = 0.62
# ---- below ------------------------------------------------------------------------------------------------
for a0, a1, h, p, k0, k1 in ((0, 11.25, 2, HULL, True, False), (11.25, 22.5, 0, DARK, False, False), (22.5, 33.75, 2, HULL, False, False), (33.75, 45, 0, DARK, False, True)):
    plate(low, 640, 720, A(a0), A(a1), p, h, keep0=k0, keep1=k1)
works(low, 556, 640, 0.0, A(15), 21)
plate(low, 556, 640, A(15), A(30), DARK, 0)
works(low, 556, 640, A(30), END, 22)
# the drum, its buttresses and the lit decks between them
sweep([(560, -80), (556, -98), (548, -104), (536, -112), (536, -128), (528, -130), (528, -148), (520, -152), (512, -178), (498, -196), (470, -204)], DEEP, n=12, outward=(1, 0))
sweep([(538.5, -114), (538.5, -121)], BAND, n=12, outward=(1, 0))
sweep([(530.5, -134), (530.5, -142)], BAND, n=12, outward=(1, 0))
for a in (5.625, 16.875, 28.125, 39.375):
    m = Matrix.Rotation(D(a), 3, 'Z')
    loft([[m @ Vector((x, y * k, z)) for x, z, k in ((540, -88, 1), (580, -86, 1), (578, -104, 1), (560, -168, 0.86), (520, -204, 0.72), (486, -208, 0.7), (490, -190, 0.7))] for y in (-21, 21)], DARK, 1.6)
    box(m @ Vector((574, 0, -128)), (9, 15, 44), METAL, m @ Matrix.Rotation(D(-15), 3, 'Y'), 0.8)
# its floor
floor_z = lambda r: -204 - (470 - r) * 0.055
bottom = curve([(150, floor_z(150)), (300, floor_z(300)), (500, floor_z(500))])
FLOOR = low


def under(r0, r1, a0, a1, paint, h=0.0, **k):
    global low
    keep, low = low, bottom
    try:
        return plate(bottom, r0, r1, A(a0), A(a1), paint, h, **k)
    finally:
        low = keep


sweep([(r, float(bottom(r)) + THICK) for r in np.linspace(196, 480, 14)], DEEP, n=16, outward=(0, -1))
for a0, a1, h, p, k0, k1 in ((0, 15, 2, HULL, True, False), (15, 30, 0, DARK, False, False), (30, 45, 2, HULL, False, True)):
    under(372, 478, a0, a1, p, h, keep0=k0, keep1=k1)
works(bottom, 330, 372, 0.0, END, 23)
for a0, a1, h, p, k0, k1 in ((0, 22.5, 0, DARK, True, False), (22.5, 45, 2, HULL, False, True)):
    under(214, 330, a0, a1, p, h, keep0=k0, keep1=k1)
# the harvest's feed lines: bars of light on the diagonals, housed and clamped
for r0, r1 in ((230, 316), (386, 440)):
    r = (r0 + r1) / 2
    box(spot(bottom, r, END - 9 / r, 1), (r1 - r0 + 10, 5, 11), METAL, frame(bottom, r, END - 9 / r), 0.8)
    for r_ in (r0 - 3, r1 + 3):
        box(spot(bottom, r_, END, 1), (6, 22, 11), METAL, frame(bottom, r_, END), 0.8)
    for r_ in np.arange(r0 + 27, r1 - 12, 27):
        box(spot(bottom, r_, END, 2.5), (4, 20, 6), DARK, frame(bottom, r_, END), 0.6)
# the harvester's mouth: a dish, claws and a spire
sweep([(214, -212), (212, -232), (204, -238), (186, -238), (176, -230), (172, -208), (160, -194), (140, -186), (112, -180)], METAL, n=12, outward=(0, -1))
parts = groups['one']
turn([(112, 182), (84, 187), (44, 190), (0, 191)], (0, 0, 0), (0, 0, -1), GLOW, 48)
parts = groups['wedge']
sweep([(168, -207), (163, -200), (157, -196)], GLOW, n=12, outward=(0, -1))
for a in (11.25, 33.75):
    m = Matrix.Rotation(D(a), 3, 'Z')
    loft([[m @ Vector((x + u * w, v * w * 0.6, z)) for u, v in ((1, 0), (0, 1), (-1, 0), (0, -1))] for x, z, w in ((192, -228, 15), (184, -262, 13), (158, -296, 9), (128, -316, 5), (104, -322, 1.5))], METAL)
turn([(0, -168), (17, -168), (15, -204), (11, -210), (10, -262), (16, -268), (15, -278), (7, -286), (5, -376), (0, -396)], (0, 0, 0), (0, 0, 1), METAL, 16)

FINE = 0.7
# ---- needles and pylons -----------------------------------------------------------------------------------
for a, length, dip in ((13.5, 236, 7), (37, 286, 11)):
    d = Vector((math.cos(D(a)) * math.cos(D(dip)), math.sin(D(a)) * math.cos(D(dip)), -math.sin(D(dip))))
    p = Vector((780 * math.cos(D(a)), 780 * math.sin(D(a)), -14))
    turn([(0, -8), (13, -8), (13, 20), (9, 25), (6, 30), (5, length * 0.5), (7.5, length * 0.51), (7.5, length * 0.57), (4.2, length * 0.59), (1.4, length), (0, length + 3)], p, d, METAL, 8)
m = Matrix.Rotation(D(22.5), 3, 'Z')
P = lambda x, y, z: m @ Vector((x, y, z))
# a scythe: one long bow from a raked top to a point that hooks in below, with the light it drinks along its inner edge
bow = curve([(-352, 792), (-300, 826), (-230, 853), (-160, 868), (-90, 880), (-20, 898), (45, 924), (104, 956)])


def sec(z, l, w):
    x, lean_ = float(bow(z)), float(bow(z + 1) - bow(z - 1)) / 2
    return [P(x + u, v * w, z - u * lean_) for u, v in ((-l, 0.1), (-l * 0.5, 0.6), (l * 0.4, 0.85), (l * 0.52, 1.4), (l * 0.94, 1.2), (l * 0.94, -1.2), (l * 0.52, -1.4), (l * 0.4, -0.85), (-l * 0.5, -0.6), (-l, -0.1))]


loft([sec(z, l, w) for z, l, w in ((-352, 2, 0.8), (-318, 11, 3.2), (-270, 19, 6), (-215, 25, 8.5), (-160, 28, 10.5), (-100, 28, 11), (-40, 24, 9.5), (20, 18, 7), (66, 11, 4.4), (104, 2, 0.8))], HULL, 0.9)
def edge(z):
    """Where the blade's inner edge stands at this height: its sections lean with the bow."""
    p = z
    for _ in range(6):
        l = float(np.interp(p, [-352, -318, -270, -215, -160, -100, -40, 20, 66, 104], [2, 11, 19, 25, 28, 28, 24, 18, 11, 2]))
        p = z - l * float(bow(p + 1) - bow(p - 1)) / 2
    return float(bow(p)) - l


EDGE = ((-4.5, -0.9), (0, -3.6), (6, -5), (6, 5), (0, 3.6), (-4.5, 0.9))  # a hot edge ground into the blade, running out at both ends
for zs in (((-306, 0.1), (-282, 0.75), (-256, 1), (-215, 1), (-196, 0.8), (-183, 0.4)), ((-79, 0.4), (-66, 0.8), (-40, 1), (-10, 1), (20, 0.9), (44, 0.65), (66, 0.1))):
    loft([[P(edge(z) + 6 - (6 - u) * k, v * k, z) for u, v in EDGE] for z, k in zs], GLOW)
# what grips it, and its guns
loft([[P(x, y, z) for x, y in ((838, -9), (850, -17), (884, -19), (905, -10), (905, 10), (884, 19), (850, 17), (838, 9))] for z in (-146, -104)], DARK, 2.4)
for y in (-6.5, 6.5):
    turn([(0, 0), (4.4, 0), (4.4, 12), (2.8, 14), (2.5, 44), (3.3, 45), (3.3, 50), (1.6, 50), (1.6, 46), (0, 46)], P(900, y, -126), m @ Vector((1, 0, -0.05)), METAL, 8)
for z in (-178, -84):
    loft([[P(float(bow(z)) + x, y, z + dz) for x, y in ((-24, -12), (24, -12), (27, 0), (24, 12), (-24, 12), (-27, 0))] for dz in (-4, 4)], METAL, 0.8)
# the arm that carries it
loft([[P(x, y * w, z + h * s) for y, s in ((-1, -1), (-1, 0.5), (-0.6, 1), (0.6, 1), (1, 0.5), (1, -1))] for x, z, w, h in ((700, -76, 27, 13), (764, -88, 20, 12), (826, -106, 13, 10), (872, -113, 11, 9))], DARK, 1.4)
for y in (-13, 13):
    tube(P(690, y * 1.7, -78), P(852, y * 0.7, -138), 4.0, METAL, 8)
box(P(706, 0, -80), (60, 70, 22), METAL, m, 1.6, 0.86)

FINE = 0.8
# gun platforms: each a level base on the slope
PADS = [(660, 15.6, 0.44), (660, 17.9, 0.44), (556, 36.6, 0.62), (636, 15.7, 0.31), (636, 17.8, 0.31)]
SMALL = [(694, a) for a in (25.6, 26.9, 28.2, 29.5)] + [(612, a) for a in (31.0, 32.4)] + [(268, a) for a in (14, 31)]  # little guns that are part of the hull
for r, a, k in PADS:
    m_ = Matrix.Rotation(D(a), 3, 'Z')
    lift = 10 * k  # the base has to clear the slope
    turn([(21 * k, -16), (21 * k, lift - 3), (19 * k, lift - 1), (15 * k, lift - 1), (15 * k, lift + 1), (0, lift + 1)], m_ @ Vector((r, 0, float(top(r)))), (0, 0, 1), DARK, 16)
for r, a in SMALL:
    m_ = Matrix.Rotation(D(a), 3, 'Z')
    at = m_ @ Vector((r, 0, float(top(r)) + 3))
    turn([(5.2, -8), (5.2, 1.5), (4.2, 2.5), (0, 2.5)], at, (0, 0, 1), METAL, 10)
    box(at + Vector((0, 0, 4.4)), (7, 5.6, 4.2), HULL, m_, 0.8)
    for y in (-1.5, 1.5):
        tube(at + m_ @ Vector((3, y, 4.8)), at + m_ @ Vector((11.5, y, 5.6)), 0.55, METAL, 5)
for a0, a1, r0, r1 in ((14.4, 19.1, 624, 674), (24.8, 30.3, 684, 704)):  # a raised plate under each battery
    plate(top, r0, r1, A(a0), A(a1), DARK, 6, gap=0)

FINE = 0.9
# ---- the bow (x >= 0): a causeway from the works to a prow past the rim, and the bridge low on it -------------
parts = groups['half']
over = lambda y, h: float(top(min(-y, 742))) + h
loft([[(x, y, z) for x, z in ((-6, t), (w * 0.74, t), (w, t - 12), (w, b), (-6, b))] for y, w, t, b in
      ((-500, 66, over(-500, 14), 60), (-600, 66, over(-600, 15), 30), (-700, 64, over(-700, 17), 0), (-760, 60, 44, -34), (-812, 52, 24, -40), (-850, 34, 4, -34), (-868, 20, -8, -26))], HULL, 2.6)
loft([[(x, y, z) for x, z in ((-6, t), (w, t), (w + 3, t - 10), (-6, t - 10))] for y, w, t in ((-690, 9, over(-690, 22)), (-760, 8, 48), (-812, 7, 27), (-846, 4, 8))], METAL, 1.0)
for y in (-712, -738, -764, -790):  # ribs across it
    z = float(np.interp(-y, [690, 760, 812], [over(-690, 17), 44, 24]))
    box((24, y, z - 1), (14, 9, 4), METAL, None, 0.6)
loft([[(x, y, z) for x, z in ((-6, t), (w, t), (w, b), (-6, b))] for y, w, t, b in ((-700, 46, -34, -58), (-790, 38, -36, -54), (-838, 18, -32, -40))], DARK, 1.6)


def deck(front, back, paint, bevel=1.4):
    """A deck of the bridge as a wedge, lower outline then upper: (half width, y of its face, y of its back, z at the face, z behind)."""
    o = lambda w, y0, y1, z0, z1: [(-6, y0, z0), (w * 0.42, y0, z0), (w, y0 + w * 0.75, z0 + (z1 - z0) * 0.3), (w, y1, z1), (-6, y1, z1)]
    return loft([o(*front), o(*back)], paint, bevel)


deck((56, -692, -512, 62, 150), (45, -650, -518, 136, 176), DARK)
deck((42, -640, -522, 134, 172), (38, -632, -524, 156, 184), HULL)
deck((34, -628, -526, 154, 182), (34, -628, -526, 160, 188), BAND, 0)
deck((40, -636, -524, 159, 187), (33, -616, -528, 172, 197), HULL)
deck((20, -604, -536, 170, 194), (20, -604, -536, 175, 199), BAND, 0)
deck((24, -608, -534, 174, 198), (19, -594, -540, 184, 206), DARK)
box((0, -556, 208), (9, 20, 16), METAL, None, 0.8, 0.8)
for x, y, h in ((0, -556, 112), (7, -548, 66), (14, -560, 40)):
    tube((x, y, 200), (x, y, 204 + h), 1.3, METAL, 6, 0.4)
for y in (-606, -584, -562):
    box((50, y, 146 + (y + 606) * 0.2), (9, 9, 16), METAL, None, 0.8)
deck((62, -704, -506, 50, 146), (60, -700, -508, 62, 152), METAL)  # the collar it sits in

FINE = 0.6
# ---- the engines astern (x >= 0): a housing that breaks the rim, held by the drum's own ribs --------------------
hexa = lambda w, t, b: ((-6, t), (w * 0.62, t), (w * 0.9, t - (t - b) * 0.2), (w, (t + b) / 2), (w * 0.9, b + (t - b) * 0.2), (w * 0.62, b), (-6, b))
STEPS = (over(-622, 16), over(-622, 16) - 32, over(-622, 16) - 64)  # how high its three terraces stand
print('SHIP terraces', STEPS)
loft([[(x, y, z) for x, z in hexa(w, t, b)] for y, w, t, b in ((520, 130, -78, -160), (600, 158, -60, -186), (700, 170, -44, -196), (800, 172, -36, -194), (866, 164, -44, -182))], DARK, 2.4)
loft([[(x, y, z) for x, z in ((-6, t), (w * 0.8, t), (w, t - 14), (w, b), (-6, b))] for y, w, t, b in ((596, 96, over(-596, 8), 0), (612, 122, STEPS[0] - 4, -14), (622, 128, STEPS[0], -20), (670, 146, STEPS[0], -44), (673, 147, STEPS[1], -46), (764, 157, STEPS[1], -50), (767, 157, STEPS[2], -50), (850, 154, STEPS[2], -50), (872, 150, STEPS[2] - 16, -50))], HULL, 2.0)
for y0, y1, t0 in ((675, 692, STEPS[1]), (769, 786, STEPS[2])):  # dark cuts at the foot of each step
    t1 = t0
    loft([[(x, y, z) for x, z in ((-6, t + 3), (104, t + 3), (116, t - 8), (-6, t - 8))] for y, t in ((y0, t0), (y1, t1))], DEEP, 0)
loft([[(x, y, z) for x, z in ((112, t + 7), (134, t + 5), (146, t - 6), (146, t - 24), (112, t - 24))] for y, t in ((640, STEPS[0] - 2), (668, STEPS[0] - 2), (680, STEPS[1] + 2), (760, STEPS[1] + 2), (772, STEPS[2] + 2), (850, STEPS[2] + 2))], DARK, 2.0)  # shoulders
for x in (34, 78):
    loft([[(x + u, y, z + v) for u, v in ((-9, 0), (-6, 9), (6, 9), (9, 0))] for y, z in ((698, STEPS[1] - 1), (758, STEPS[1] - 1))], METAL, 1)
    loft([[(x + u, y, z + v) for u, v in ((-9, 0), (-6, 9), (6, 9), (9, 0))] for y, z in ((792, STEPS[2] - 1), (850, STEPS[2] - 1))], METAL, 1)
for y, k in ((616, 0.96), (688, 1.0), (760, 1.02), (832, 1.0)):  # ribs round it
    loft([[(x * k, y + d, z) for x, z in ((176, -58), (186, -118), (176, -178), (118, -212), (-6, -214), (-6, -196), (108, -194), (160, -166), (166, -118), (160, -66))] for d in (-9, 9)], DARK, 1.6)


def engine(x, z, r, y):
    turn([(0.80 * r, -60), (1.16 * r, -60), (1.16 * r, -22), (1.06 * r, -20), (1.06 * r, -8), (1.13 * r, -6), (1.13 * r, 16), (1.05 * r, 18), (0.97 * r, 18), (0.93 * r, 4), (0.88 * r, 4), (0.86 * r, -12), (0.81 * r, -12), (0.79 * r, -30), (0.76 * r, -30), (0.75 * r, -44)], (x, y, z), (0, 1, 0), NOZZLE, 32)
    turn([(0.755 * r, -44), (0.6 * r, -38), (0.3 * r, -33), (0, -32)], (x, y, z), (0, 1, 0), FIRE, 32)


ENGINES = ((0, -116, 58, 916), (112, -116, 36, 914))
for e in ENGINES:
    engine(*e)
for x, z, sx, sz in ((68, -66, 26, 20), (68, -166, 26, 20), (150, -80, 14, 18), (150, -152, 14, 18), (112, -66, 40, 10), (112, -168, 40, 10)):
    box((x, 866, z), (sx, 26, sz), METAL, None, 1.4)

# ---- one eighth and one half, cut at their mirror planes ----------------------------------------------------
def join(obs, planes, name):
    bpy.ops.object.select_all(action='DESELECT')
    for o in obs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]
    bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    ob.name = name
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    for no in planes:
        bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], dist=1e-3, plane_co=(0, 0, 0), plane_no=no, clear_inner=True)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bmesh.ops.dissolve_degenerate(bm, dist=1e-3, edges=bm.edges)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.to_mesh(ob.data)
    bm.free()
    return ob


wedge = join(groups['wedge'], [(0, 1, 0), (math.sin(END), -math.cos(END), 0)], 'wedge')
half = join(groups['half'], [(1, 0, 0)], 'half')
one = join(groups['one'], [], 'one')
FLIP = Matrix.Diagonal((1, -1, 1, 1))
TURNS = [Matrix.Rotation(D(90 * k), 4, 'Z') @ f for k in range(4) for f in (Matrix.Identity(4), FLIP)]
SIDES = [Matrix.Identity(4), Matrix.Diagonal((-1, 1, 1, 1))]
ONCE = [Matrix.Identity(4)]


# what can't be seen from anywhere goes
def solid():
    vs, fs, own = [], [], []
    for ob, ms in ((wedge, TURNS), (half, SIDES), (one, ONCE)):
        for i, m in enumerate(ms):
            k = len(vs)
            vs += [m @ v.co for v in ob.data.vertices]
            fs += [[j + k for j in p.vertices] for p in ob.data.polygons]
    return BVHTree.FromPolygons(vs, fs)


tree = solid()
RAYS = []
for i in range(72):
    z = 1 - 2 * (i + 0.5) / 72
    t = i * 2.399963
    RAYS.append(Vector((math.sqrt(1 - z * z) * math.cos(t), math.sqrt(1 - z * z) * math.sin(t), z)))


def seen(p, n):
    return any(d.dot(n) > 0.03 and tree.ray_cast(p, d)[0] is None for d in RAYS)


for ob in (wedge, half, one):
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    gone = []
    for f in bm.faces:
        c, n = f.calc_center_median(), f.normal
        a_, b_, c_ = (v.co for v in f.verts)
        m = min(9, 3 + int(math.sqrt(f.calc_area()) / 7))  # the larger the face, the more places on it are tried
        if not any(seen(a_ + (b_ - a_) * ((i + 0.33) / (m + 0.0)) + (c_ - a_) * ((j + 0.33) / (m + 0.0)) + n * 0.06, n) for i in range(m) for j in range(m - i)):
            gone.append(f)
    bmesh.ops.delete(bm, geom=gone, context='FACES')
    bm.to_mesh(ob.data)
    bm.free()
    me = ob.data
    me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
    me.set_sharp_from_angle(angle=D(32))
    print('SHIP', ob.name, len(me.polygons), 'triangles;', len(gone), 'hidden ones dropped')
print('SHIP whole', len(wedge.data.polygons) * 8 + len(half.data.polygons) * 2 + len(one.data.polygons), 'triangles')
others = []  # the rest of the ship: seen in pictures, and shading the parts that are painted
for ob, ms in ((wedge, TURNS), (half, SIDES), (one, ONCE)):
    for m in ms[1:]:
        o = bpy.data.objects.new(ob.name + '_', ob.data)
        o.matrix_world = m
        scene.collection.objects.link(o)
        others.append(o)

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
    # the eighth stands bow-on along +X; pictures are of the whole ship
    w = bpy.data.worlds.new('w')
    scene.world = w
    w.use_nodes = True
    w.node_tree.nodes['Background'].inputs[0].default_value = (0.05, 0.06, 0.09, 1)
    sun = bpy.data.objects.new('s', bpy.data.lights.new('s', 'SUN'))
    sun.data.energy, sun.data.angle = 3.2, 0.02
    sun.rotation_euler = Vector((0.55, -0.55, 0.62)).to_track_quat('Z', 'Y').to_euler()
    scene.collection.objects.link(sun)
    cam = bpy.data.objects.new('c', bpy.data.cameras.new('c'))
    scene.collection.objects.link(cam)
    scene.camera = cam
    cam.data.clip_end = 50000
    mt = bpy.data.materials.new('clay')
    mt.use_nodes = True
    b = mt.node_tree.nodes['Principled BSDF']
    at = mt.node_tree.nodes.new('ShaderNodeAttribute')
    at.attribute_name = 'paint'
    ramp = mt.node_tree.nodes.new('ShaderNodeValToRGB')
    ramp.color_ramp.interpolation = 'CONSTANT'
    tones = {HULL: (0.5, 0.5, 0.52), DARK: (0.27, 0.27, 0.28), DEEP: (0.09, 0.085, 0.08), METAL: (0.19, 0.18, 0.17), NOZZLE: (0.25, 0.24, 0.24), BAND: (0.03, 0.03, 0.03), GLOW: (0.25, 0.8, 0.35), FIRE: (0.9, 0.85, 0.8), TEAM: (0.5, 0.1, 0.1)}
    e = ramp.color_ramp.elements
    while len(e) > 1:
        e.remove(e[-1])
    e[0].position, e[0].color = 0, (*tones[0], 1)
    for k in range(1, PAINTS):
        e.new((k - 0.5) / 10).color = (*tones[k], 1)
    dv = mt.node_tree.nodes.new('ShaderNodeMath')
    dv.operation = 'DIVIDE'
    dv.inputs[1].default_value = 10
    L = mt.node_tree.links
    L.new(at.outputs['Fac'], dv.inputs[0])
    L.new(dv.outputs[0], ramp.inputs[0])
    L.new(ramp.outputs[0], b.inputs['Base Color'])
    b.inputs['Roughness'].default_value = 0.6
    for o in (wedge, half, one):
        o.data.materials.clear()
        o.data.materials.append(mt)
    scene.view_settings.view_transform = 'Standard'
    scene.cycles.samples = 24
    scene.cycles.use_denoising = True
    W = int(os.environ.get('SHAPE_WIDTH', 1600))
    scene.render.resolution_x, scene.render.resolution_y = W, int(W * 0.625)
    only = os.environ.get('SHAPE_VIEWS', '').split(',') if os.environ.get('SHAPE_VIEWS') else None
    for name, d, dist, fov, at_ in (('whole', (-0.42, -0.85, 0.42), 4100, 30, (0, 0, 0)), ('top', (0, -0.001, 1), 6400, 30, (0, 0, 0)), ('side', (-1, 0, 0.03), 4000, 28, (0, 0, 10)), ('front', (0, -1, 0.1), 4000, 28, (0, 0, 10)),
                                    ('rear', (0.4, 1, 0.12), 3800, 30, (0, 0, 0)), ('below', (-0.5, -0.8, -0.55), 4000, 30, (0, 0, -30)), ('crown', (-0.2, -0.75, 0.75), 1250, 30, (0, 0, 280)), ('bridge', (-0.6, -0.85, 0.5), 1000, 30, (0, -660, 90)),
                                    ('rim', (-0.75, -0.75, 0.3), 1100, 30, (-560, -560, -30)), ('engines', (0.5, 1, -0.05), 1100, 30, (0, 840, -90)), ('mouth', (-0.4, -0.6, -0.75), 1300, 30, (0, 0, -230)), ('hull', (-0.9, -0.45, 0.6), 1100, 30, (-480, -120, 130))):
        if only and name not in only:
            continue
        d = Vector(d).normalized()
        cam.location = Vector(at_) + d * dist
        cam.rotation_euler = d.to_track_quat('Z', 'Y').to_euler() if name != 'top' else (0, 0, 0)
        cam.data.angle = D(fov)
        scene.render.filepath = os.path.join(os.environ['SHAPE_ONLY'], name + '.png')
        bpy.ops.render.render(write_still=True)
    sys.exit()

# ---- the texture sheet --------------------------------------------------------------------------------------
wedge_n, half_n = len(wedge.data.polygons), len(half.data.polygons)
for o in others:  # these keep their own copy: the eighth and the half are joined next, where they stand
    o.data = o.data.copy()
bpy.ops.object.select_all(action='DESELECT')
wedge.select_set(True)
half.select_set(True)
bpy.context.view_layer.objects.active = wedge
bpy.ops.object.join()
one.select_set(True)
bpy.ops.object.join()
ship = wedge
me = ship.data
pf = np.empty(len(me.polygons), dtype=np.float32)
me.attributes['paint'].data.foreach_get('value', pf)
pf = np.rint(pf).astype(int)
C = np.array([p.center for p in me.polygons])
Nf = np.array([p.normal for p in me.polygons])
is_half = (np.arange(len(pf)) >= wedge_n) & (np.arange(len(pf)) < wedge_n + half_n)
assert (pf[wedge_n + half_n:] == GLOW).all()
if not me.uv_layers:
    me.uv_layers.new(name='uv')
bpy.ops.object.select_all(action='DESELECT')
bpy.context.view_layer.objects.active = ship
ship.select_set(True)
dim = np.isin(pf, (DEEP, BAND, FIRE, GLOW))
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_mode(type='FACE')
bpy.ops.object.mode_set(mode='OBJECT')
for some in (dim, ~dim):
    me.polygons.foreach_set('select', some.tolist())
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.uv.smart_project(angle_limit=D(50), island_margin=0.0002, area_weight=0.0, correct_aspect=True)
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


fine = np.empty(len(me.polygons), dtype=np.float32)
me.attributes['fine'].data.foreach_get('value', fine)
k = fine * np.where(dim, 0.6, 1.0)
me.uv_layers.active.data.foreach_set('uv', (uvs() * np.repeat(k, 3)[:, None]).astype(np.float32).ravel())
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.uv.select_all(action='SELECT')
bpy.ops.uv.pack_islands(rotate=True, rotate_method='CARDINAL', scale=True, margin_method='FRACTION', margin=0.0011, shape_method='CONCAVE')
bpy.ops.object.mode_set(mode='OBJECT')
t = uvs().reshape(-1, 3, 2)
flat = 0.5 * np.abs((t[:, 1, 0] - t[:, 0, 0]) * (t[:, 2, 1] - t[:, 0, 1]) - (t[:, 2, 0] - t[:, 0, 0]) * (t[:, 1, 1] - t[:, 0, 1]))
area = np.array([p.area for p in me.polygons])
main = ~dim & (fine > 0.95)
PPU = math.sqrt(flat[main].sum() * SIZE * SIZE / area[main].sum())
for f_ in sorted(set(np.round(fine.astype(float), 2))):
    w_ = np.abs(fine - f_) < 0.01
    print(f'SHIP share {f_}: {area[w_].sum():.0f} units, {flat[w_].sum() / flat.sum() * 100:.0f}% of what is used')
print(f'SHIP sheet {flat.sum() * 100:.0f}% used, {PPU:.2f} texels to a unit on top, area painted {area.sum():.0f}')

# ---- what each texel is ---------------------------------------------------------------------------------------
scene.render.bake.margin = 4
scene.render.bake.margin_type = 'EXTEND'
mat = bpy.data.materials.new('m')
mat.use_nodes = True
ship.data.materials.clear()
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


SC = 1.25  # the drawings are made small and laid on this much larger
geo = nodes.new('ShaderNodeNewGeometry')
attrs = {}
for n in ('paint', 'shade'):
    attrs[n] = nodes.new('ShaderNodeAttribute')
    attrs[n].attribute_name = n
soft = nodes.new('ShaderNodeBevel')
soft.samples = 8
soft.inputs['Radius'].default_value = 0.7
flags = bake(attrs['paint'].outputs['Fac'], 1)
full = flags[..., 3] > 0.5
at_ = np.flatnonzero(full.ravel())  # everything below is worked out only where the sheet holds something
only = lambda a: a.reshape(SIZE * SIZE, -1)[at_]
paint = np.rint(only(flags)[:, 0]).astype(np.int8)
pos = only(bake(geo.outputs['Position'], 1))[:, :3]
nrm = only(bake(geo.outputs['True Normal'], 1))[:, :3]
shade = only(bake(attrs['shade'].outputs['Fac'], 1))[:, 0]
occ = np.clip(only(bake(ambient(26), 40))[:, 0], 0, 1)
tight = np.clip(only(bake(ambient(4), 32))[:, 0], 0, 1)
ridge = 1 - np.clip(only(bake(ambient(1.0, True), 32))[:, 0], 0, 1)
round_ = only(bake(soft.outputs['Normal'], 24, 'NORMAL'))[:, :3] * 2 - 1
round_[:, 1] *= -1  # rows run down
print('SHIP baked', len(at_), 'texels')
X, Y, Z = pos.T
R_, ANG = np.hypot(X, Y), np.arctan2(Y, X)
isH = (np.abs(ANG) > END + 0.02) | (ANG < -0.02)  # the bridge and the engines


# ---- the plate drawings, made large and then looked up ----------------------------------------------------------
Q = 16  # dots to a (small) unit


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
        e = 0.16
        for a in ((x0, y0, x1, y0 + e), (x0, y1 - e, x1, y1), (x0, y0, x0 + e, y1), (x1 - e, y0, x1, y1)):
            self.rim[self.cut(*a)] = 0.8

    def look(self, name, u, v):
        a = getattr(self, name)
        k = max(1, round(Q / (PPU * SC))) + (name == 'height')
        b = np.cumsum(np.cumsum(np.pad(a, ((k, k), (k, k)), 'wrap').astype(np.float64), 0), 1)
        b = (b[k:, k:] - b[:-k, k:] - b[k:, :-k] + b[:-k, :-k])[: a.shape[0], : a.shape[1]] / (k * k)
        return b[np.floor(v * Q).astype(int) % a.shape[0], np.floor(u * Q).astype(int) % a.shape[1]].astype(np.float32)


def plating(w, h, seed, big=(20, 11), small=(8, 5), fuss=1.0, line=0.2, deep=0.24, dark=0.62, worn=0.3):
    """Armour: split and split again, never into a regular grid; a few plates carry fittings or finer panels."""
    s, r = Sheet(w, h), random.Random(seed)
    snap = lambda v: round(v * 2) / 2

    def leaf(x0, y0, x1, y1):
        dx, dy = x1 - x0, y1 - y0
        tone = max(0.76, min(1.18, r.gauss(1, 0.07)))
        if r.random() < 0.11:
            tone *= 0.78
        s.tone[s.cut(x0, y0, x1, y1)] = tone
        s.groove(x0, y0, x1, y1, line, deep, dark, worn)
        k = r.random() / fuss
        if k < 0.13 and dx > 4 and dy > 4:  # finer panels
            nx, ny = max(1, round(dx / r.uniform(2.2, 4))), max(1, round(dy / r.uniform(1.8, 3.4)))
            for i in range(nx):
                for j in range(ny):
                    a, b = x0 + 0.6 + (dx - 1.2) * i / nx, y0 + 0.6 + (dy - 1.2) * j / ny
                    if r.random() < 0.85:
                        s.tone[s.cut(a, b, a + (dx - 1.2) / nx, b + (dy - 1.2) / ny)] = tone * r.uniform(0.82, 1.12)
                        s.groove(a, b, a + (dx - 1.2) / nx, b + (dy - 1.2) / ny, 0.11, 0.14, 0.7, 0.12)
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
                c = s.cut(m - 0.1, y0 + 0.2, m + 0.1, y1 - 0.2)
            else:
                m = snap(r.uniform(y0 + dy * 0.25, y1 - dy * 0.25))
                c = s.cut(x0 + 0.2, m - 0.1, x1 - 0.2, m + 0.1)
            s.height[c], s.tone[c] = -0.15, tone * 0.7

    def split(x0, y0, x1, y1):
        dx, dy = x1 - x0, y1 - y0
        fits = dy <= big[0] and dx <= big[1]
        if (fits and r.random() < 0.72) or (dx < small[1] * 1.6 and dy < small[0] * 1.6):
            return leaf(x0, y0, x1, y1)
        if dy / small[0] > dx / small[1]:
            m = snap(y0 + dy * r.uniform(0.32, 0.68))
            split(x0, y0, x1, m)
            split(x0, m, x1, y1)
        else:
            m = snap(x0 + dx * r.uniform(0.32, 0.68))
            split(x0, y0, m, y1)
            split(m, y0, x1, y1)

    split(0, 0, w, h)
    return s


def machinery(w, h, seed):
    """What lies under the armour: blocks on blocks, pipes, and lamps in broken rows."""
    s, r = Sheet(w, h), random.Random(seed)
    s.tone[:] = 0.75
    for size, count in ((9, w * h // 22), (5, w * h // 9), (2.8, w * h // 7)):
        for _ in range(int(count)):
            a, b = r.uniform(0.3, 1) * size, r.uniform(0.3, 1) * size
            if r.random() < 0.5:
                a, b = a * 1.7, b * 0.5
            x, y = r.uniform(0, w - a), r.uniform(0, h - b)
            s.raised(x, y, x + a, y + b, r.uniform(0, 0.5), r.uniform(0.6, 1.3))
            s.rim[s.cut(x, y, x + a, y + b)] *= 0.55
    for _ in range(int(w * h / 30)):
        x, y, n = r.uniform(0, w - 9), r.uniform(0, h - 1), r.randint(2, 7)
        for i in range(n):
            if r.random() < 0.72:
                s.lamp[s.cut(x + i * 1.0, y, x + i * 1.0 + 0.52, y + 0.6)] = r.uniform(0.45, 1)
    return s


def glyphs(n, seed):
    """A line of cut signs of our own making: a few strokes each on a 4 by 6 grid, 5 units wide, 7 high."""
    s, r = Sheet(n * 5, 9), random.Random(seed)
    for i in range(n):
        at, seen_ = (r.randint(0, 3), r.randint(0, 5)), set()
        for _ in range(r.randint(4, 7)):
            to = r.choice([(at[0], r.randint(0, 5)), (r.randint(0, 3), at[1]), (min(3, at[0] + 1), max(0, at[1] - 1)), (max(0, at[0] - 1), min(5, at[1] + 2))])
            for t in np.linspace(0, 1, 60):
                x, y = i * 5 + 0.8 + at[0] + (to[0] - at[0]) * t, 1.4 + 1.15 * (at[1] + (to[1] - at[1]) * t)
                s.lamp[s.cut(x - 0.2, y - 0.2, x + 0.2, y + 0.2)] = 1
            at = to
    return s


armour, small, deep, signs = plating(200, 320, 4, (15, 9.5), (6, 4), 1.0, 0.3, 0.2, 0.66, 0.3), plating(160, 160, 14, (17, 12), (7, 5), 1.1, 0.26, 0.13, 0.74, 0.2), machinery(72, 72, 5), glyphs(48, 7)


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
                h = np.sin((i[:, 0] + dx) * 127.1 + (i[:, 1] + dy) * 311.7 + (i[:, 2] + dz) * 74.7) * 43758.5453
                w = (f[:, 0] if dx else 1 - f[:, 0]) * (f[:, 1] if dy else 1 - f[:, 1]) * (f[:, 2] if dz else 1 - f[:, 2])
                r = r + (h - np.floor(h)) * w
    return r.astype(np.float32)


# on the disc the drawings run round and outward, each ring by its own middle; elsewhere they lie on the side a face looks to
RINGS = np.array([0, 172, 296, 328, 424, 500, 590, 720, 745, 2000.0])
mid_r = np.interp(np.searchsorted(RINGS, R_) - 0.5, np.arange(len(RINGS)), RINGS)
mid_r = np.where(R_ > 745, 780, np.where(R_ < 172, 150, mid_r))
lay = ~isH & (np.abs(nrm[:, 2]) > 0.6) & (R_ > 125) & (R_ < 742)
out_x, out_y = X / np.maximum(R_, 1), Y / np.maximum(R_, 1)
rad_n = nrm[:, 0] * out_x + nrm[:, 1] * out_y  # how far a face looks outward
side = np.where(np.abs(nrm[:, 2]) > 0.62, 2, np.where(np.abs(np.where(isH, nrm[:, 0], rad_n)) > 0.62, 0, 1))
ROUND = np.where(isH, X, ANG * mid_r)
OUTW = np.where(isH, Y, R_)
# a blade's plates follow its bow
PX, PY = R_ * np.cos(ANG - D(22.5)), R_ * np.sin(ANG - D(22.5))
blade = ~isH & (np.abs(PY) < 16) & (np.abs(PX - bow(Z)) < 34) & (PX > 780)
U = np.where(blade, np.where(np.abs(rad_n) > 0.62, PY, PX - bow(Z)), np.where(side == 1, np.where(isH, X, R_), np.where(side == 0, np.where(isH, Y, ROUND), ROUND))) / SC + 100
V = np.where(blade, Z + 400, np.where(side == 2, OUTW, Z + 400)) / SC
is_deep = np.isin(paint, (DEEP, BAND))


def pick(name):
    return np.where(is_deep, deep.look(name, U / 1.7, V / 1.7), np.where(lay, armour.look(name, U, V), small.look(name, U, V)))


height, tone, rim, lamp = (pick(n) for n in ('height', 'tone', 'rim', 'lamp'))
smooth = np.isin(paint, (GLOW, FIRE, NOZZLE, TEAM))
height, tone, rim = np.where(smooth, 0, height), np.where(smooth, 1, tone), np.where(smooth, 0, rim)
sp = pos / SC
band = np.floor(sp[:, 1] * 0.9)
tone = np.where(paint == NOZZLE, 0.85 + 0.3 * hash2(band, band * 0, 3) + 0.25 * (noise(sp * np.array([1, 0.08, 1]), 2.2) - 0.5), tone)

# cut signs: on the dark ring round the shoulder and on the collar
sign = np.zeros(len(at_), np.float32)
for r0, r1, ok in ((378, 422, ~isH & (paint == DARK) & (nrm[:, 2] > 0.6)), (500, 528, ~isH & (paint == DARK) & (nrm[:, 2] > 0.6))):
    here = ok & (R_ > r0 + 3) & (R_ < r1 - 3)
    v = (r1 - 3 - R_) / (r1 - r0 - 6) * 9
    u = ANG * (r0 + r1) / 2 / (r1 - r0 - 6) * 9
    sign = np.where(here, signs.look('lamp', u, np.clip(v, 0, 8.99)), sign)
height = height - 0.3 * sign

cloud = noise(sp, 0.022) * 0.45 + noise(sp, 0.06) * 0.3 + noise(sp, 0.17) * 0.25
fleck = noise(sp, 0.9) * 0.6 + noise(sp, 2.4) * 0.4
run_ = np.stack([ROUND / SC, OUTW / SC, sp[:, 2]], -1)  # round, outward, up: dirt runs down the dome
# where two mirrored eighths meet, blotches fade out, or each would have its twin beside it
seam = np.clip(np.where(isH, np.abs(X), R_ * np.sin(np.clip(np.minimum(ANG, END - ANG), 0, 1))) / 80, 0, 1)
seam = seam * seam * (3 - 2 * seam)
calm = lambda v: v.mean() + (v - v.mean()) * seam
cloud = calm(cloud)
streak = noise(run_ * np.array([1.0, 0.07, 0.3]), 0.5)
BASE = np.array([[0.445, 0.452, 0.470], [0.265, 0.255, 0.250], [0.150, 0.138, 0.125], [0.330, 0.315, 0.295], [0.40, 0.39, 0.385], [0.05, 0.05, 0.05], [0.02, 0.04, 0.02], [0.02, 0.02, 0.02], [0.62, 0.62, 0.64]])
col = BASE[np.clip(paint, 0, PAINTS - 1)]
below = (nrm[:, 2] < -0.25) & ~isH & (R_ < 742)
col = np.where((below & (paint == DARK))[:, None], col * 0.45 + BASE[HULL] * 0.55 * 0.92, col)  # below, the two armours are nearly one
wear = np.clip(cloud * 2.4 - 0.75, 0, 1)
patch = np.clip((noise(sp, 0.21) * 0.55 + fleck * 0.45) * 5.2 - 2.75, 0, 1) * np.clip(cloud * 2.6 - 0.7, 0.15, 1)
stain = calm(np.clip((noise(sp + 31, 0.09) * 0.6 + noise(sp + 5, 0.5) * 0.4) * 4.2 - 2.3, 0, 1))
k = tone * (0.80 + 0.20 * cloud + 0.09 * patch - 0.13 * stain) * (0.93 + 0.14 * streak) * (0.95 + 0.10 * fleck) * (0.90 + 0.20 * shade)
rimlight = 0.55 * rim * (0.14 + 0.40 * np.clip(wear * 0.8 + fleck * 0.8 - 0.2, 0, 1))
sharp = np.clip(ridge * 2.2 - 0.35, 0, 1) * np.isin(paint, (HULL, DARK, METAL, NOZZLE, TEAM)) * (0.45 + 0.55 * fleck)
k = k * (1 + rimlight + 0.36 * sharp)
grit = np.clip((1 - tight) * 1.3, 0, 1)
col = col * k[:, None] * (0.34 + 0.66 * occ)[:, None] * (1 - 0.36 * grit)[:, None]
old = np.clip(noise(run_ * np.array([1, 0.06, 0.3]) + 9, 0.30) * 2 - 0.95, 0, 1) * (0.5 + 0.5 * stain) * (0.4 + 0.6 * seam)  # five thousand years of it, brown
col = col * (1 - np.array([0.20, 0.27, 0.36]) * old[:, None])
col = col * (1 - 0.55 * sign)[:, None]
col = col * np.where((nrm[:, 2] < -0.25) & np.isin(paint, (HULL, DARK, METAL)), 1.4, 1.0)[:, None]  # little light reaches below
team = np.where(paint == TEAM, 0.95, 0.0) * np.clip(1.1 - sharp * 1.2, 0, 1) * np.clip(0.55 + 0.7 * cloud, 0, 1)

# ---- light: lamps down in the works, windows, engine fire, and the harvester's ------------------------------------
on_floor = below & (nrm[:, 2] < -0.7) & np.isin(paint, (HULL, DARK))
def lamps(r, every, long_, wide_):
    """A ring of lamps on the underside: how far inside one a texel lies, and how near."""
    a = (ANG / D(every)) % 1 - 0.5
    there = hash2(np.floor(ANG / D(every)), r, 21)  # some are out, the rest unequal
    dx, dy = np.abs(a * D(every) * R_), np.abs(R_ - r)
    edge = np.maximum(dx - long_ / 2, dy - wide_ / 2)
    return (on_floor & (edge < 0)) * (there > 0.34) * (0.35 + 0.6 * there), on_floor * (there > 0.34) * np.clip(1 - np.maximum(edge, 0) / 20, 0, 1) ** 2, on_floor & (edge > 0) & (edge < 2)
LAMPS = [lamps(462, 5, 8, 3.6), lamps(655, 3.75, 9, 4)]
vein_far = R_ * np.sin(np.clip(END - ANG, 0, 1))
vein_on = on_floor & ((R_ > 230) & (R_ < 316) | (R_ > 386) & (R_ < 440))
vein, vein_rim = vein_on & (vein_far < 6), vein_on & (vein_far >= 6) & (vein_far < 10)
frame_ = vein_rim | LAMPS[0][2] | LAMPS[1][2]
col = np.where(frame_[:, None], col * 0.35, col)
REAPING = np.array([1.0, 0.20, 0.68])  # bright pink, as its beams are in the Clone Wars game
PALE = np.array([1.0, 0.92, 0.76])
glow = np.zeros_like(col)
glow += (lamp * (paint == DEEP) * 0.8)[:, None] * PALE
for inside, near_, _ in LAMPS:
    glow += (inside + (inside == 0) * near_ * 0.10)[:, None] * PALE
glow += (vein * (0.62 + 0.3 * noise(np.stack([OUTW, Z, X * 0], -1), 0.045)))[:, None] * REAPING
glow += (on_floor & ~vein & vein_on)[:, None] * (np.clip(1 - vein_far / 40, 0, 1) ** 2 * 0.2)[:, None] * REAPING
along = np.where(isH, np.where(side == 1, X, Y), ANG * R_) / SC
high_ = Z / SC
cell, run = np.floor(along / 0.72), np.floor(along / 5.8)
fu, fv = (along / 0.72) % 1, (high_ / 0.95) % 1
rows_ = np.floor(high_ / 0.95)
pane = (side != 2) & (fu > 0.24) & (fu < 0.80) & (fv > 0.22) & (fv < 0.80)
lit = pane & (paint == BAND) & (hash2(run, rows_, 5) > 0.35) & (hash2(cell, rows_, 7) > 0.28)
home = pane & (isH & (Z > 60) & np.isin(paint, (HULL, DARK)) | ~isH & (R_ > 766) & (R_ < 800) & (np.abs(Z) < 26) & (paint == HULL))
lit |= home & (hash2(run, rows_, 15) > 0.72) & (hash2(cell, rows_, 17) > 0.45) & (rows_ % 2 == 0)
glow += lit[:, None] * PALE * (0.45 + 0.55 * hash2(cell, rows_, 6))[:, None]

# how strongly each light falls on what stands near it
off = R_ * np.sin(np.clip(END - ANG, 0, 1))  # from the channel's middle
in_channel = ~isH & (R_ > 170) & (R_ < 640) & (off < np.interp(R_, [CH0, CH1], [13, 40]) + 3) & (Z > 0)
wash = in_channel * np.clip(1 - np.maximum(off - 6, 0) / 34, 0, 1) ** 2 * 0.24 * np.clip((650 - R_) / 60, 0, 1)


def near(c, inner_, reach, power):
    to = np.array(c) - pos
    far = np.linalg.norm(to, axis=1)
    return np.clip((nrm * to).sum(1) / np.maximum(far, 1e-3), 0, 1) ** 0.6 * np.clip(1 - (far - inner_) / reach, 0, 1) ** 1.7 * power


fang = (paint == METAL) & ~isH & (Z < -240) & (R_ > 40) & (R_ < 212)  # thin and turned every way: lit, they looked like glass
wash = np.maximum(wash, (R_ < 172) * (Z > 100) * near((0, 0, 205), 70, 150, 0.8))
wash = np.maximum(wash, (R_ < 215) * (Z < -165) * near((0, 0, -200), 80, 150, 0.62) * np.where(fang, 0.22, 1))
edge_x = np.interp(Z, np.arange(-330, 80, 10), [edge(z) for z in range(-330, 80, 10)])
wash = np.maximum(wash, (~isH & (PX > 800) & ((Z > -304) & (Z < -178) | (Z > -84) & (Z < 60))) * np.clip(1 - np.abs(PX - edge_x) / 16, 0, 1) * 0.3)
wash = wash * (0.35 + 0.65 * occ) * ~np.isin(paint, (GLOW, FIRE, BAND))
glow += wash[:, None] * REAPING
glow += (sign * 0.55 * (0.4 + 0.6 * cloud))[:, None] * REAPING
# the light itself: slow bands along the conduits, a slow whirl in the heart and the mouth
turn_ = ANG + 2.1 * np.log(R_ + 9)  # arms winding in, the same way all round
arm = lambda n_, at_, sharp_: (0.5 + 0.5 * np.cos(n_ * turn_ + at_ + 0.9 * np.sin(R_ * 0.09))) ** sharp_
whirl = np.clip(0.62 * arm(3, 0, 2.2) + 0.38 * arm(5, 1.3, 3) + 0.22 * arm(11, 0.4, 2) * np.clip(R_ / 60, 0, 1), 0, 1)
core_ = (R_ < 172)
w = np.where(core_, np.clip(1.15 - R_ / np.where(Z > 0, 105, 210), 0, 1) * np.where(R_ < 115, np.where(Z > 0, 0.62, 0.46) + 0.72 * whirl, 0.86) * (1 + 0.35 * np.clip(1 - R_ / 40, 0, 1)), 0.62 + 0.32 * noise(np.stack([OUTW, Z, X * 0], -1), 0.045))
held = np.abs((R_ - 224 + 17) % 34 - 17)  # under its clamps the conduit is dark: a row of bars
w = np.where(~core_ & (Z > 0) & (R_ < 612), w * (0.22 + 0.9 * np.clip((held - 4) / 3, 0, 1)), w)
w = np.where((paint == GLOW) & (PX > 780) & ~isH, np.clip(w, 0.7, 0.84), w)  # the scythes' edges
hot = np.clip(w - 0.62, 0, 1)
glow = np.where((paint == GLOW)[:, None], np.stack([REAPING[0] * w + 0.2 * hot, REAPING[1] * w + 1.1 * hot, REAPING[2] * w + 0.6 * hot], -1), glow)
ex, ez, er = np.where(X > 60, X - 112, X), Z + 116, np.where(X > 60, 36, 58)
rr = np.hypot(ex, ez) / er / 0.765
heat = np.clip(1.10 - 0.74 * rr**1.6, 0, 1)
glow = np.where((paint == FIRE)[:, None], np.stack([heat, heat**2.3 * 0.90, heat**1.35 * 0.96], -1), glow)
throat = (paint == NOZZLE) & (occ < 0.8) & (Y > 840) & (rr < 1.35)
glow += (throat * np.clip(1.5 - rr, 0, 0.5))[:, None] * np.array([1.0, 0.42, 0.78]) * 0.5


# ---- back on the sheet --------------------------------------------------------------------------------------------
def sheet(v):
    v = np.asarray(v, np.float32).reshape(len(at_), -1)
    a = np.zeros((SIZE * SIZE, v.shape[1]), np.float32)
    a[at_] = v
    return a.reshape(SIZE, SIZE, -1)


same = full & np.roll(full, 1, 0) & np.roll(full, -1, 0) & np.roll(full, 1, 1) & np.roll(full, -1, 1)
H = sheet(height + 0.018 * fleck)[..., 0]
S_ = PPU * SC
dx = np.where(same, (np.roll(H, -1, 1) - np.roll(H, 1, 1)) * 0.5 * S_, 0).ravel()[at_]
dy = np.where(same, (np.roll(H, -1, 0) - np.roll(H, 1, 0)) * 0.5 * S_, 0).ravel()[at_]
n = np.stack([-dx * 0.8, -dy * 0.8, np.ones_like(dx)], -1)
n /= np.linalg.norm(n, axis=-1, keepdims=True)
round_ = np.where(round_[:, 2:] > 0.2, round_, np.array([0, 0, 1.0]))
n = np.stack([n[:, 0] + round_[:, 0], n[:, 1] + round_[:, 1], n[:, 2] * np.maximum(round_[:, 2], 0.2)], -1)
n = np.where(np.isin(paint, (GLOW, FIRE))[:, None], np.array([0, 0, 1.0]), n)
n /= np.linalg.norm(n, axis=-1, keepdims=True)
SHINE = np.array([0.36, 0.26, 0.14, 0.42, 0.50, 0.60, 0.12, 0.0, 0.35])
gloss = SHINE[np.clip(paint, 0, PAINTS - 1)] * (0.45 + 0.8 * cloud + 0.55 * patch - 0.35 * stain) * np.clip(tone, 0.5, 1.15) * (1 - 0.6 * grit) * (1 - 0.5 * old) + 0.5 * rimlight + 0.30 * sharp
gloss = np.where(paint == FIRE, 0, np.where(fang, gloss * 0.35, gloss))
print('SHIP colour', [round(float(c), 3) for c in col.mean(0)], 'on armour', [round(float(c), 3) for c in col[(paint == HULL) & lay].mean(0)])


def spread(a, times=6):
    """Colours run on past the edge of each piece, so nothing dark creeps in when it is seen from far off."""
    have = full.copy()
    for _ in range(times):
        for ax, s in ((0, 1), (0, -1), (1, 1), (1, -1)):
            new = np.roll(have, s, ax) & ~have
            a[new] = np.roll(a, s, ax)[new]
            have |= new
    return a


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
    levels, n_ = b'', 0
    size = a.shape[0]
    first = a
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
    print('SHIP', name + '.DDS', size, n_, 'levels', (len(head) + len(levels)) // 1024, 'KB')
    return first


def save_png(name, rgb):
    size = rgb.shape[0]
    a = np.ones((size, size, 4), dtype=np.float32)
    a[..., :3] = np.rint(np.clip(rgb, 0, 1) * 255) / 255
    img = bpy.data.images.new(name, size, size, alpha=False)
    img.colorspace_settings.name = 'Non-Color'
    img.pixels.foreach_set(a[::-1].ravel())
    img.filepath_raw = os.path.join(OUT, name + '.PNG')
    img.file_format = 'PNG'
    scene.render.image_settings.compression = 100
    img.save()
    print('SHIP', name, os.path.getsize(img.filepath_raw) // 1024, 'KB')


save_dds(NAME, spread(sheet(np.concatenate([col, team[:, None]], -1))))
norm_ = sheet(np.concatenate([n * 0.5 + 0.5, gloss[:, None]], -1))
norm_[~full] = (0.5, 0.5, 1, 0)
save_dds(NAME + '_B', spread(norm_), True)
# at half the size: each texel only from what the ship uses of it, or the light of thin pieces frays at their edges
light, use = sheet(glow), full[..., None].astype(np.float32)
half_light, use = halve(light * use), halve(use)
full = use[..., 0] > 0
save_png(NAME + '_L', spread(half_light / np.maximum(use, 1e-3), 3))

# ---- the model file ---------------------------------------------------------------------------------------------
def chunk(kind, data, box=False):
    return struct.pack('<II', kind, len(data) | (0x80000000 if box else 0)) + data


def text(s):
    return s.encode('ascii') + b'\0'


def mini(kind, data):
    return struct.pack('<BB', kind, len(data)) + data


BONES = [(n, 0 if i else -1, Matrix.Identity(4)) for i, n in enumerate(('Root', 'Hull', 'Collision', 'Lights', 'Shield'))]

# the guns are the Harrower's own turret models, which its hard points hang on bones of these names; a turret looks along -Y
HEAVY = ['HP_TA_B_11', 'HP_TA_B_12', 'HP_TA_B_10', 'HP_TA_B_13', 'HP_TA_B_09', 'HP_TA_S_16', 'HP_TA_S_07']
MID = ['HP_TA_B_%02d' % i for i in (14, 20, 16, 18, 8, 3, 6, 1, 21, 15, 19, 17, 4, 7, 2, 5)]
LIGHT = ['HP_TA_S_%02d' % i for i in (22, 20, 10, 11, 15, 13, 4, 1, 18, 6, 21, 19, 8, 9, 14, 12, 2, 3, 17, 5)]


def gun(name, at, size):
    a = math.atan2(at[1], at[0])
    BONES.append((name, 0, Matrix.Translation(at) @ Matrix.Rotation(a + math.pi / 2, 4, 'Z') @ Matrix.Scale(size, 4)))


def pads(which):
    r, a, k = PADS[which]
    return [m @ Vector((r * math.cos(D(a)), r * math.sin(D(a)), float(top(r)) + 10 * k + 1)) for m in TURNS]


heavy_at = sorted(pads(2), key=lambda p: p.y)
mid_at = [p for two in zip(pads(0), pads(1)) for p in two]
light_at = [p for two in zip(pads(3), pads(4)) for p in two] + [heavy_at.pop(), Vector((0, -544, 217)), Vector((28, -528, 199)), Vector((-28, -528, 199))]
for names_, places, size in ((HEAVY, heavy_at, 1.3), (MID, [p - Vector((0, 0, 4.1 * 1.05)) for p in mid_at], 1.05), (LIGHT, light_at, 1.3)):
    assert len(names_) == len(places), (len(names_), len(places))
    for n_, p in zip(names_, places):
        gun(n_, p, size)
port = D(5.5 * 45 / 8)
for i, n_ in enumerate(('HP_Hangar_01', 'HP_Hangar_03', 'HP_Hangar_04', 'HP_Hangar_05', 'HP_Hangar_06', 'HP_Hangar_07', 'HP_Hangar_08')):
    a = (2 * math.pi / 8) * i + (port if i % 2 == 0 else D(45) - port)
    BONES.append((n_, 0, Matrix.Translation((806 * math.cos(a), 806 * math.sin(a), -10)) @ Matrix.Rotation(a + math.pi / 2, 4, 'Z')))
BONES += [('HP_Engines_01', 0, Matrix.Translation((112, 900, -116))), ('HP_Engines_02', 0, Matrix.Translation((-112, 900, -116)))]
BONES += [('HP_Harvester', 0, Matrix.Translation((0, 0, 230))), ('HP_Mouth', 0, Matrix.Translation((0, 0, -210)))]


def bone(name, parent, m):
    return chunk(0x202, chunk(0x203, text(name)) + chunk(0x206, struct.pack('<iII12f', parent, 1, 0, *[v for row in m[:3] for v in row])), True)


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


def corners(me, faces, lift=0.0):
    """Position, normal, texture point and tangents of each different corner, and which of them each triangle has."""
    me.calc_tangents()
    n_ = len(me.loops)
    get = lambda src, what, k: (lambda a: (src.foreach_get(what, a), a.reshape(-1, k))[1])(np.empty(len(src) * k, dtype=np.float32))
    vi = np.empty(n_, dtype=np.int32)
    me.loops.foreach_get('vertex_index', vi)
    p, nn, tan, bi = get(me.vertices, 'co', 3)[vi], get(me.loops, 'normal', 3), get(me.loops, 'tangent', 3), -get(me.loops, 'bitangent', 3)
    uv = get(me.uv_layers.active.data, 'uv', 2) * (1, -1) + (0, 1)  # the texture's v runs down
    ls = np.flatnonzero(np.repeat(faces, 3))
    rows = np.concatenate([p + nn * lift, nn, uv, tan, bi], 1)[ls]
    _, first, inv = np.unique(np.round(np.concatenate([vi[ls, None], rows[:, 3:6] * 500, rows[:, 6:8] * 60000], 1)).astype(np.int64), axis=0, return_index=True, return_inverse=True)
    return rows[first], inv.reshape(-1, 3)


def geometry(rows, idx, places):
    vs, fs = [], []
    for k, m in enumerate(places):
        r = np.array(m.to_3x3())
        v = rows.copy()
        for c in (0, 3, 8, 11):
            v[:, c:c + 3] = rows[:, c:c + 3] @ r.T
        vs.append(v)
        fs.append((idx if np.linalg.det(r) > 0 else idx[:, [0, 2, 1]]) + k * len(rows))
    v, f = np.concatenate(vs).astype('<f4'), np.concatenate(fs)
    assert len(v) < 65536, len(v)
    full_ = np.zeros((len(v), 32), '<f4')
    full_[:, 0:8] = v[:, 0:8]
    full_[:, 14:20] = v[:, 8:14]
    full_[:, 20:24] = 1
    full_[:, 28] = 1
    g = chunk(0x10001, struct.pack('<II', len(v), len(f)) + b'\0' * 120)
    g += chunk(0x10002, text('alD3dVertNU2U3U3')) + chunk(0x10005, full_.tobytes()) + chunk(0x10004, f.astype('<u2').tobytes())
    print('SHIP mesh', len(v), 'corners', len(f), 'triangles')
    return chunk(0x10000, g, True), v[:, :3].min(0), v[:, :3].max(0)


def mesh(name, geo_, mat_, hidden=False, collision=False):
    g, lo, hi = geo_
    info = struct.pack('<I6fIII', 1, *lo, *hi, 0, int(hidden), int(collision)) + b'\0' * 88
    return chunk(0x400, chunk(0x401, text(name)) + chunk(0x402, info) + mat_ + g, True)


def pieces(faces, places, lift=0.0):
    """As many meshes as it takes to keep each under the format's limit of corners."""
    rows, idx = corners(me, faces, lift)
    each = min(len(places), 65535 // len(rows))
    return [geometry(rows, idx, places[i:i + each]) for i in range(0, len(places), each)]


at_f = np.arange(len(me.polygons))
wedge_f, half_f, one_f = at_f < wedge_n, (at_f >= wedge_n) & (at_f < wedge_n + half_n), at_f >= wedge_n + half_n
bright = light.max(-1)
t = uvs().reshape(-1, 3, 2) * (SIZE, -SIZE) + (0, SIZE)
lo_, hi_ = np.floor(t.min(1)).astype(int), np.ceil(t.max(1)).astype(int) + 1
glows = np.array([(bright[b:d, a:c] > 0.02).any() for (a, b), (c, d) in zip(np.clip(lo_, 0, SIZE - 1), hi_)])


def plain(fn):
    bm = bmesh.new()
    fn(bm)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    m = bpy.data.meshes.new('c')
    bm.to_mesh(m)
    bm.free()
    m.uv_layers.new(name='uv')
    rows, idx = corners(m, np.ones(len(m.polygons), bool))
    return geometry(rows, idx, [Matrix.Identity(4)])


def hull_shape(bm):
    """What shots and ships run into: the disc, the drum, the scythes, the bridge and the engines, without their fittings."""
    def lump(rings, cap=True):
        vs = [[bm.verts.new(p) for p in r] for r in rings]
        m = len(rings[0])
        for a, b in zip(vs, vs[1:]):
            for i in range(m):
                bm.faces.new((a[i], a[(i + 1) % m], b[(i + 1) % m], b[i]))
        bm.faces.new(vs[0])
        bm.faces.new(list(reversed(vs[-1])))

    ring = lambda r, z: [(r * math.cos(a), r * math.sin(a), z) for a in np.linspace(0, 2 * math.pi, 33)[:-1]]
    lump([ring(r, z) for r, z in ((110, 240), (125, 334), (178, 326))] + [ring(r, float(top(r))) for r in (180, 300, 440, 580, 680, 745)] + [ring(r, z) for r, z in ((790, 4), (797, -10), (770, -40), (720, -60), (578, -90), (520, -204), (200, -236), (150, -200))])
    for k in range(8):
        a = Matrix.Rotation(D(22.5 + 45 * k), 3, 'Z')
        lump([[a @ Vector((float(bow(z)) + u, v, z)) for u, v in ((-l, -w_), (l, -w_), (l, w_), (-l, w_))] for z, l, w_ in ((-340, 4, 2), (-220, 25, 9), (-125, 33, 18), (-30, 24, 9), (98, 3, 2))])
        lump([[a @ Vector((x, y * w_, z + h * s)) for y, s in ((-1, -1), (-1, 1), (1, 1), (1, -1))] for x, z, w_, h in ((690, -76, 26, 14), (850, -110, 12, 11))])
    lump([[(x, y, z) for x, z in ((-w_, b), (-w_, t_), (w_, t_), (w_, b))] for y, w_, t_, b in ((-505, 50, 190, 60), (-600, 50, 184, 30), (-690, 60, 92, 0), (-812, 52, 26, -40), (-866, 20, -8, -28))])
    lump([[(x, y, z) for x, z in ((-w_, b), (-w_, t_), (w_, t_), (w_, b))] for y, w_, t_, b in ((540, 130, -70, -170), (650, 165, 100, -205), (800, 178, 40, -205), (905, 160, -20, -175))])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)


def bubble(bm):
    bmesh.ops.create_icosphere(bm, subdivisions=4, radius=1, matrix=Matrix.Translation((0, 0, -10)) @ Matrix.Diagonal((1090, 1090, 470, 1)))


skin = material('MeshBumpColorize.fx', [
    ('Emissive', (0.0, 0.0, 0.0, 0.0)), ('Diffuse', (1.0, 1.0, 1.0, 0.0)), ('Specular', (1.0, 1.0, 1.0, 0.0)), ('Shininess', 32.0),
    ('Colorization', (0.75, 0.08, 0.08, 1.0)), ('UVOffset', (0.0, 0.0, 0.0, 0.0)), ('BaseTexture', NAME + '.DDS'), ('NormalTexture', NAME + '_B.DDS')])
lamps = material('MeshAdditive.fx', [('BaseTexture', NAME + '_L.PNG'), ('UVScrollRate', (0.0, 0.0, 0.0, 0.0)), ('Color', (1.0, 1.0, 1.0, 0.0))])
meshes = [(1, mesh('Hull' if not i else 'Hull_%d' % (i + 1), g, skin)) for i, g in enumerate(pieces(wedge_f, TURNS) + pieces(half_f, SIDES) + pieces(one_f, ONCE))]
meshes += [(3, mesh('Lights' if not i else 'Lights_%d' % (i + 1), g, lamps)) for i, g in enumerate(pieces(wedge_f & glows, TURNS, 0.12) + pieces(half_f & glows, SIDES, 0.12) + pieces(one_f, ONCE, 0.12))]
meshes += [
    (2, mesh('Collision', plain(hull_shape), material('MeshCollision.fx', [('Color', (0.0, 0.0, 1.0, 0.5))]), True, True)),
    # never drawn: that there is one tells the game the hull may shade itself (model.js), as the mod's ships do
    (1, mesh('Shadow', plain(hull_shape), material('MeshShadowVolume.fx', [('DebugColor', (0.0, 1.0, 1.0, 1.0))]))),
    (4, mesh('Shield', plain(bubble), material('MeshShield.fx', [
        ('Color', (0.45, 0.12, 0.32, 1.0)), ('EdgeBrightness', 0.5), ('BaseUVScale', 20.0), ('WaveUVScale', 1.0), ('DistortUVScale', 1.0),
        ('BaseUVScrollRate', 1.0), ('WaveUVScrollRate', 1.0), ('DistortUVScrollRate', 1.0),
        ('BaseTexture', 'None'), ('WaveTexture', 'None'), ('DistortionTexture', 'None')]), True)),
]
joins = chunk(0x601, mini(1, struct.pack('<I', len(meshes))) + mini(4, struct.pack('<I', 0)))
for i, (b, _) in enumerate(meshes):
    joins += chunk(0x602, mini(2, struct.pack('<I', i)) + mini(3, struct.pack('<I', b)))
data = chunk(0x200, chunk(0x201, struct.pack('<I', len(BONES)) + b'\0' * 124) + b''.join(bone(*b) for b in BONES), True)
data += b''.join(m for _, m in meshes) + chunk(0x600, joins, True)
with open(os.path.join(OUT, NAME + '.ALO'), 'wb') as f:
    f.write(data)
print('SHIP', NAME + '.ALO', len(data) // 1024, 'KB')
