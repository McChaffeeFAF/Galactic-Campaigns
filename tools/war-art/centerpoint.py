# Galactic War fork (GPL-3.0-or-later): Centerpoint Station, modelled and painted from nothing (decision 262).
#
#   blender -b --factory-startup --python tools/war-art/centerpoint.py
#
# Writes public/war-art/WAR_CENTERPOINT.ALO (the game's model format, which public/js/alo.js reads) and its textures. No game or mod
# data goes in: the shapes are the numbers below. The long axis is Z; one unit is about 50 metres of the station, and it is seen
# from far off only, in the sky over Corellia.
#
# A smooth ball with a belt of windows round its middle, open at both poles, where two stout necks stand in their sockets, each with a
# drum and a cone: both ends are alike. A quarter of it is made and stands there four times, turned; what is there once is made apart.
# SHAPE_ONLY=<folder> renders the bare shape there and stops.
import math, os, random, struct, sys
import bpy, bmesh
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'public', 'war-art')
NAME = 'WAR_CENTERPOINT'
SIZE = int(os.environ.get('SHEET', 2048))
random.seed(262)

# what a face is painted as: armour, darker armour, the works under it, bare metal, engine metal, a window band, light
HULL, DARK, DEEP, METAL, NOZZLE, BAND, GLOW = range(7)
PAINTS = 7
D = math.radians
END = D(90)
R = 1000.0

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
groups = {'wedge': [], 'one': []}
parts = groups['wedge']


# ---- the ball and the shafts as surfaces: a place is (kind, along, angle) --------------------------------------
def spot(kind, s, a, lift=0.0):
    """On the ball `s` is the latitude in degrees; on a shaft the height, `kind` being its radius."""
    if kind == 'ball':
        r, z = (R + lift) * math.cos(D(s)), (R + lift) * math.sin(D(s))
    else:
        r, z = kind + lift, s
    return Vector((r * math.cos(a), r * math.sin(a), z))


def frame(kind, s, a):
    """The turn that lays a part flat there: x round, y toward the north, z off the surface."""
    n = (spot(kind, s, a, 1) - spot(kind, s, a)).normalized()
    x = Vector((-math.sin(a), math.cos(a), 0))
    return Matrix((x, n.cross(x), n)).transposed()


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


def shell(kind, s0, s1, a0, a1, h, deep, paint, bevel=3.0, gap=5.0):
    """A slab that follows the surface, between two latitudes (or heights) and two angles, `h` off it and `deep` thick."""
    ball = kind == 'ball'
    r = R * math.cos(D((s0 + s1) / 2)) if ball else kind
    ds, da = math.degrees(gap / 2 / R) if ball else gap / 2, gap / 2 / r
    bs, ba = math.degrees(bevel / R) if ball else bevel, bevel / r
    s0, s1, a0, a1 = s0 + ds, s1 - ds, a0 + da, a1 - da
    n = max(1, round(math.degrees(a1 - a0) / (7.5 if ball else 15)))
    m = max(1, round((s1 - s0) / 7.5)) if ball else 1
    ss, an = [s0] + list(np.linspace(s0 + bs, s1 - bs, m + 1)) + [s1], [a0] + list(np.linspace(a0 + ba, a1 - ba, n + 1)) + [a1]
    bm = bmesh.new()
    rows = [[bm.verts.new(spot(kind, s, a, h - (bevel if i in (0, m + 2) or j in (0, n + 2) else 0))) for j, a in enumerate(an)] for i, s in enumerate(ss)]
    for p, q in zip(rows, rows[1:]):
        for j in range(n + 2):
            bm.faces.new((p[j], p[j + 1], q[j + 1], q[j]))
    edge = [(i, 0) for i in range(m + 3)] + [(m + 2, j) for j in range(1, n + 3)] + [(i, n + 2) for i in range(m + 1, -1, -1)] + [(0, j) for j in range(n + 1, 0, -1)]
    feet = [bm.verts.new(spot(kind, ss[i], an[j], h - deep)) for i, j in edge]
    for k in range(len(edge)):
        (i, j), (i2, j2) = edge[k], edge[(k + 1) % len(edge)]
        bm.faces.new((rows[i][j], rows[i2][j2], feet[(k + 1) % len(edge)], feet[k]))
    bm.normal_update()
    bm.faces.ensure_lookup_table()
    mid = bm.faces[(m + 2) // 2 * (n + 2) + (n + 2) // 2]
    if mid.normal.dot(spot(kind, (s0 + s1) / 2, (a0 + a1) / 2, 1) - spot(kind, (s0 + s1) / 2, (a0 + a1) / 2)) < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
    return add(bm, paint, 0, False)


def floor(kind, s0, s1, lift, paint, n=20, m=1):
    """An open skin under the slabs, a quarter round."""
    bm = bmesh.new()
    rows = [[bm.verts.new(spot(kind, s, a, lift)) for a in np.linspace(0, END, n + 1)] for s in np.linspace(s0, s1, m + 1)]
    for p, q in zip(rows, rows[1:]):
        for j in range(n):
            bm.faces.new((p[j], p[j + 1], q[j + 1], q[j]))
    return add(bm, paint, 0, False)


def ring(profile, paint, n=20):
    """A solid ring round the axis, a quarter of it: (r, z) points, seen from outside."""
    bm = bmesh.new()
    vs = [[bm.verts.new((r * math.cos(a), r * math.sin(a), z)) for r, z in profile] for a in np.linspace(0, END, n + 1)]
    k = len(profile)
    for p, q in zip(vs, vs[1:]):
        for i in range(k):
            bm.faces.new((p[i], q[i], q[(i + 1) % k], p[(i + 1) % k]))
    bm.normal_update()
    # the outermost face looks out
    f = max(bm.faces, key=lambda f: math.hypot(*f.calc_center_median()[:2]))
    c = f.calc_center_median()
    if f.normal.dot(Vector((c.x, c.y, 0))) < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
    return add(bm, paint, 0, False)


def on(kind, s, a, size, paint, lift=0.0, bevel=0.0, taper=1.0, spin=0.0):
    """A block standing on the surface: size is (round, along, high)."""
    q = frame(kind, s, a) @ Matrix.Rotation(spin, 3, 'Z')
    return box(spot(kind, s, a, lift + size[2] / 2), size, paint, q, bevel, taper)


rnd = random.Random(26)
pick = lambda *v: rnd.choice(v)


def cut_up(a, b, least, most):
    """Uneven steps from a to b."""
    out = [a]
    while b - out[-1] > most:
        out.append(out[-1] + rnd.uniform(least, most))
    if b - out[-1] < least * 0.6 and len(out) > 1:
        out.pop()
    return out + [b]


def clutter(kind, s0, s1, a0, a1, base, n, big=60, tall=26):
    """Housings, domes, tanks and towers on a slab."""
    global FINE
    ball = kind == 'ball'
    for _ in range(n):
        w, l = rnd.uniform(0.25, 1) * big, rnd.uniform(0.25, 1) * big
        s, a = rnd.uniform(s0, s1), rnd.uniform(a0, a1)
        r = R * math.cos(D(s)) if ball else kind
        ds, da = math.degrees(l / 2 / R) if ball else l / 2, w / 2 / r
        if s - ds < s0 or s + ds > s1 or a - da < a0 or a + da > a1:
            continue
        h = rnd.uniform(0.25, 1) * tall
        FINE = 0.8
        k = rnd.random()
        q = frame(kind, s, a)
        p = spot(kind, s, a, base)
        n_ = q.col[2]
        if k < 0.58:
            on(kind, s, a, (w, l, h + 3), pick(HULL, HULL, DARK, METAL), base - 3, 1.5, rnd.uniform(0.8, 1))
            if rnd.random() < 0.45:
                on(kind, s, a, (w * 0.5, l * 0.55, h * 0.8), pick(HULL, DARK, METAL), base + h, 1.2)
        elif k < 0.72:
            turn([(min(w, l) / 2, -3), (min(w, l) / 2, h * 0.5), (min(w, l) * 0.38, h * 0.8), (0, h)], p, n_, pick(HULL, METAL), 9)
        elif k < 0.86:
            m = q.col[0] if rnd.random() < 0.5 else q.col[1]
            tube(p + n_ * 6 - m * w / 2, p + n_ * 6 + m * w / 2, 8, METAL, 6)
        else:
            tube(p, p + n_ * rnd.uniform(14, 34), 2.5, METAL, 4, 1.2)
        FINE = 1.0


# ---- the ball -------------------------------------------------------------------------------------------------
UNDER = 30  # from the armour's face to the works under it
MOUTH = 61  # the latitude where the sockets of the two shafts open
RIM = R * math.cos(D(MOUTH))
FINE = 0.6
floor('ball', -MOUTH, MOUTH, -UNDER, DEEP, 16, 20)
FINE = 1.0


def plate(profile, a0, a1, deep, paint, gap=3.0, bevel=2.0):
    """A slab of a turned shape: `profile` is (radius, height) points from south to north, between two angles."""
    pr = [Vector((r, 0, z)) for r, z in profile]
    out_ = []
    for i, p in enumerate(pr):
        d_ = (pr[min(i + 1, len(pr) - 1)] - pr[max(i - 1, 0)]).normalized()
        out_.append(Vector((d_.z, 0, -d_.x)))
    first, last = (pr[1] - pr[0]).normalized(), (pr[-1] - pr[-2]).normalized()
    pr[0], pr[-1] = pr[0] + first * gap / 2, pr[-1] - last * gap / 2
    pr = [pr[0], pr[0] + first * bevel] + pr[1:-1] + [pr[-1] - last * bevel, pr[-1]]
    out_ = [out_[0], out_[0]] + out_[1:-1] + [out_[-1], out_[-1]]
    n = max(1, round(math.degrees(a1 - a0) / 6))
    k = len(pr) - 1

    def at(i, a, lift):
        p = pr[i] + out_[i] * lift
        return (p.x * math.cos(a), p.x * math.sin(a), p.z)

    bm = bmesh.new()
    rows, an_ = [], []
    for i, p in enumerate(pr):
        ga, ba = gap / 2 / max(p.x, 40), bevel / max(p.x, 40)
        an = [a0 + ga] + list(np.linspace(a0 + ga + ba, a1 - ga - ba, n + 1)) + [a1 - ga]
        an_.append(an)
        rows.append([bm.verts.new(at(i, a, -bevel if i in (0, k) or j in (0, n + 2) else 0)) for j, a in enumerate(an)])
    for p, q in zip(rows, rows[1:]):
        for j in range(n + 2):
            bm.faces.new((p[j], p[j + 1], q[j + 1], q[j]))
    edge = [(0, j) for j in range(n + 2)] + [(i, n + 2) for i in range(k)] + [(k, j) for j in range(n + 2, 0, -1)] + [(i, 0) for i in range(k, 0, -1)]
    feet = [bm.verts.new(at(i, an_[i][j], -deep)) for i, j in edge]
    for e in range(len(edge)):
        (i, j), (i2, j2) = edge[e], edge[(e + 1) % len(edge)]
        bm.faces.new((rows[i2][j2], rows[i][j], feet[e], feet[(e + 1) % len(edge)]))
    return add(bm, paint, 0, False)


# smooth armour in broad courses, its joints hardly to be seen
COURSES = [(16, 28), (28, 40), (40, 51), (51, MOUTH)]
COURSES = [(-b, -a) for a, b in reversed(COURSES)] + COURSES
for n_, (s0, s1) in enumerate(COURSES):
    cuts = [0, *sorted(END * (k + rnd.uniform(0.3, 0.7)) / 3 for k in range(3)), END]
    for a0, a1 in zip(cuts, cuts[1:]):
        shell('ball', s0, s1, a0, a1, 0, UNDER + 2, HULL, 1, 0.8)
# long thin strakes lying round it, a hand high
for _ in range(150):
    s = rnd.uniform(17, 58) * pick(1, -1)
    w = rnd.uniform(40, 170) / (R * math.cos(D(s)))
    a = rnd.uniform(0, END - w)
    if any(s - 0.7 < e < s + 1.5 for _, e in COURSES):
        continue
    shell('ball', s, s + rnd.uniform(0.35, 0.8), a, a + w, 3, 6, pick(HULL, HULL, DARK), 1, 0)

# the belt round its middle: a step out of the ball, with three rows of windows sunk in it
STEP = 26
ROWS = (7.2, 0, -7.2)  # the middles of the rows of windows
for s0, s1 in ((13.4, 16), (-16, -13.4)):
    shell('ball', s0, s1, 0, END, 10, 44, DARK, 2, 0.1)
lands = [(13.4, ROWS[0] + 1.25), (ROWS[0] - 1.25, ROWS[1] + 1.25), (ROWS[1] - 1.25, ROWS[2] + 1.25), (ROWS[2] - 1.25, -13.4)]
for k, (hi, lo) in enumerate(lands):
    cuts = [END * i / 4 for i in range(5)]
    for a0, a1 in zip(cuts, cuts[1:]):
        shell('ball', lo, hi, a0, a1, STEP, STEP + UNDER, HULL, 4, 1.5)
    if hi - lo > 4:  # a groove down the middle of the broad ones
        mid = (hi + lo) / 2
        for i in range(10):
            on('ball', mid, D(9 * (i + 0.5)), (rnd.uniform(50, 120), 9, 6), pick(DARK, HULL), STEP - 1, 1)
for s in ROWS:
    floor('ball', s - 1.4, s + 1.4, STEP - 13, BAND, 24, 2)
    for i in range(7):  # posts between the lights
        on('ball', s, D(90 * (i + 0.5) / 7.5 + 3), (7, 48, 14), HULL, STEP - 14, 1)
clutter('ball', 47, 60, 0, END, 0, 8, 60, 10)
clutter('ball', -60, -47, 0, END, 0, 8, 60, 10)


# ---- the sockets and the necks that stand in them -------------------------------------------------------------------
NECK = 318
for up in (1, -1):
    flip = lambda pr: [(r, z * up) for r, z in pr]
    span = lambda z0, z1: (z0, z1) if up > 0 else (-z1, -z0)
    zr = R * math.sin(D(MOUTH))
    ring(flip([(RIM + 16, zr - 4), (RIM + 6, zr + 12), (RIM - 22, zr + 10), (RIM - 34, zr - 14), (RIM - 34, zr - 60), (RIM + 16, zr - 40)]), HULL, 28)
    # the hole: its wall, dark, and its floor
    ring(flip([(RIM - 16, zr - 40), (RIM - 16, zr - 330), (RIM + 40, zr - 330), (RIM + 40, zr - 40)]), DARK, 28)
    ring(flip([(RIM, zr - 300), (NECK - 40, zr - 300), (NECK - 40, zr - 330), (RIM, zr - 330)]), DEEP, 28)
    for i in range(4):  # great buttresses across the gap, leaning out
        a = D(90 * (i + 0.5) / 4)
        d_ = Vector((math.cos(a), math.sin(a), 0))
        t_ = Vector((-d_.y, d_.x, 0))
        w = 15 if i % 2 else 24
        loft([[d_ * r + t_ * v + Vector((0, 0, z * up)) for r, v in ((r0, -w), (r1, -w), (r1, w), (r0, w))] for z, r0, r1 in ((zr - 290, NECK - 20, RIM - 10), (zr - 70, NECK - 20, RIM - 12), (zr + 40, NECK - 20, RIM - 70), (zr + 110, NECK - 20, NECK + 16))], HULL if i % 2 else DARK, 4)
    for i in range(5):
        a = D(90 * (i + rnd.uniform(0.25, 0.75)) / 5)
        tube(spot(RIM - 40, (zr - 280) * up, a), spot(NECK + 10, (zr - rnd.uniform(20, 160)) * up, a + 0.05), 7, METAL, 7)
    # the neck: works behind broken plates, held by collars
    lo, hi = span(zr - 300, 1310)
    FINE = 0.6
    floor(NECK, lo, hi, -26, DEEP, 16, 1)
    FINE = 1.0
    for z0, z1 in ((zr - 300, 905), (905, 1010), (1064, 1160), (1160, 1240)):
        cuts = cut_up(0, END, 0.2, 0.5)
        for a0, a1 in zip(cuts, cuts[1:]):
            l0, l1 = span(z0, z1)
            if rnd.random() < 0.3:
                clutter(NECK, l0, l1, a0, a1, -26, 6, 70, 24)
                continue
            shell(NECK, l0, l1, a0, a1, pick(0, 0, 8, -10), 34, pick(HULL, HULL, DARK), 2.5, 4)
    ring(flip([(NECK + 34, 1016), (NECK + 34, 1052), (NECK + 24, 1062), (NECK - 20, 1062), (NECK - 20, 1006), (NECK + 24, 1006)]), HULL, 28)
    ring(flip([(NECK + 30, 1244), (NECK + 30, 1262), (NECK - 20, 1262), (NECK - 20, 1236), (NECK + 22, 1236)]), DARK, 28)
    for i in range(6):  # clamps over the collar
        l0, l1 = span(1000, 1070)
        on(NECK, (l0 + l1) / 2, D(90 * (i + 0.5) / 6), (26, 86, 48), DARK if i % 2 else HULL, 0, 3, 0.85)
    for a in (D(20), D(26), D(68)):
        p = spot(NECK, 0, a, 16)
        l0, l1 = span(zr - 200, 1290)
        tube((p.x, p.y, l0), (p.x, p.y, l1), 8, METAL, 8)

# ---- the two ends, alike: a drum with two rows of windows, and a cone -------------------------------------------------
DRUM = 425
GORES = 6
gore = lambda i: (END * i / GORES, END * (i + 1) / GORES)
for up in (1, -1):
    flip = lambda pr: [(r, z * up) for r, z in pr][::up]
    span = lambda z0, z1: (z0, z1) if up > 0 else (-z1, -z0)
    for i in range(GORES):
        a0, a1 = gore(i)
        plate(flip([(NECK + 8, 1262), (NECK + 50, 1286), (DRUM - 14, 1372), (DRUM, 1400)]), a0, a1, 30, HULL if i % 3 else DARK)
        plate(flip([(DRUM, 1400), (DRUM + 3, 1462), (DRUM + 3, 1530)]), a0, a1, 34, HULL)
        cone = [(DRUM - 2, 1628), (DRUM - 16, 1720), (DRUM - 48, 1830), (DRUM - 100, 1950), (DRUM - 172, 2080), (DRUM - 258, 2200), (DRUM - 352, 2305)]
        for c0, c1 in ((0, 2), (2, 4), (4, 6)):
            plate(flip(cone[c0:c1 + 1]), a0, a1, 26, pick(HULL, HULL, HULL, DARK), 3.5, 2)
    floor(DRUM, *span(1526, 1632), -12, BAND, 24, 1)
    ring(flip([(DRUM + 4, 1586), (DRUM + 4, 1574), (DRUM - 16, 1574), (DRUM - 16, 1586)]), HULL, 28)
    ring(flip([(DRUM + 14, 1540), (DRUM + 14, 1522), (DRUM - 18, 1522), (DRUM - 18, 1540)]), HULL, 28)
    ring(flip([(DRUM + 10, 1640), (DRUM + 10, 1624), (DRUM - 18, 1620), (DRUM - 18, 1640)]), HULL, 28)
    ring(flip([(DRUM + 12, 1408), (DRUM + 12, 1394), (DRUM - 18, 1394), (DRUM - 18, 1408)]), DARK, 28)
    clutter(DRUM, *span(1412, 1516), 0, END, 2, 10, 56, 12)

# ---- what is there once ------------------------------------------------------------------------------------------
parts = groups['one']
for up in (1, -1):  # the tips of the cones
    turn([(80, 2296), (80, 2318), (62, 2330), (52, 2352), (24, 2366), (0, 2370)], (0, 0, 0), (0, 0, up), HULL, 32)
    turn([(30, 2360), (30, 2388), (22, 2396), (0, 2396)], (0, 0, 0), (0, 0, up), METAL, 20)
# a few blocks and hatches on the smooth ball, no two alike: (latitude, angle, round, along, high)
for s, a, w, l, h in ((52, 0.7, 120, 80, 16), (24, 2.1, 90, 60, 12), (38, 3.5, 150, 50, 14), (20, 4.6, 70, 90, 12), (50, 5.3, 80, 90, 20), (-22, 0.4, 90, 60, 14), (-34, 2.9, 130, 60, 14), (-52, 1.6, 120, 60, 18), (-47, 4.0, 90, 70, 22), (-26, 5.4, 60, 110, 12)):
    on('ball', s, a, (w, l, h + 10), pick(HULL, DARK), -10, 3, 0.94)
    on('ball', s, a, (w * 0.6, l * 0.5, h * 0.6), pick(HULL, METAL), h - 1, 2, 0.9)
parts = groups['wedge']



# ---- the quarter, cut where it meets the next ----------------------------------------------------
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


wedge = join(groups['wedge'], [(0, 1, 0), (1, 0, 0)], 'wedge')
one = join(groups['one'], [], 'one')
TURNS = [Matrix.Rotation(D(90 * k), 4, 'Z') for k in range(4)]
ONCE = [Matrix.Identity(4)]


# what can't be seen from anywhere goes
def solid():
    vs, fs, own = [], [], []
    for ob, ms in ((wedge, TURNS), (one, ONCE)):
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


for ob in (wedge, one):
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    gone = []
    for f in bm.faces:
        c, n = f.calc_center_median(), f.normal
        a_, b_, c_ = (v.co for v in f.verts)
        m = min(6, 3 + int(math.sqrt(f.calc_area()) / 22))  # the larger the face, the more places on it are tried
        if not any(seen(a_ + (b_ - a_) * ((i + 0.33) / (m + 0.0)) + (c_ - a_) * ((j + 0.33) / (m + 0.0)) + n * 0.06, n) for i in range(m) for j in range(m - i)):
            gone.append(f)
    bmesh.ops.delete(bm, geom=gone, context='FACES')
    bm.to_mesh(ob.data)
    bm.free()
    me = ob.data
    me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
    me.set_sharp_from_angle(angle=D(32))
    print('SHIP', ob.name, len(me.polygons), 'triangles;', len(gone), 'hidden ones dropped')
print('SHIP whole', len(wedge.data.polygons) * 4 + len(one.data.polygons), 'triangles')
others = []  # the rest of the ship: seen in pictures, and shading the parts that are painted
for ob, ms in ((wedge, TURNS), (one, ONCE)):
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
    w = bpy.data.worlds.new('w')
    scene.world = w
    w.use_nodes = True
    w.node_tree.nodes['Background'].inputs[0].default_value = (0.05, 0.06, 0.09, 1)
    sun = bpy.data.objects.new('s', bpy.data.lights.new('s', 'SUN'))
    sun.data.energy, sun.data.angle = 3.2, 0.02
    sun.rotation_euler = Vector((0.35, -0.75, 0.55)).to_track_quat('Z', 'Y').to_euler()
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
    tones = {HULL: (0.5, 0.5, 0.52), DARK: (0.27, 0.27, 0.28), DEEP: (0.09, 0.085, 0.08), METAL: (0.19, 0.18, 0.17), NOZZLE: (0.25, 0.24, 0.24), BAND: (0.03, 0.03, 0.03), GLOW: (0.4, 0.75, 1.0)}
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
    for o in (wedge, one):
        o.data.materials.clear()
        o.data.materials.append(mt)
    scene.view_settings.view_transform = 'Standard'
    scene.cycles.samples = 24
    scene.cycles.use_denoising = True
    W = int(os.environ.get('SHAPE_WIDTH', 1600))
    scene.render.resolution_x, scene.render.resolution_y = W, int(W * 0.625)
    only = os.environ.get('SHAPE_VIEWS', '').split(',') if os.environ.get('SHAPE_VIEWS') else None
    for name, d, dist, fov, at_ in (('like', (0.45, -0.85, 0.35), 7600, 34, (0, 0, 0)), ('whole', (-0.6, -0.8, 0.12), 7600, 34, (0, 0, 0)), ('north', (0.5, -0.8, 0.6), 3000, 32, (0, 0, 1400)), ('south', (-0.5, -0.7, -0.6), 3400, 32, (0, 0, -1300))):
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
wedge_n = len(wedge.data.polygons)
for o in others:  # these keep their own copy: the quarter is joined next, where it stands
    o.data = o.data.copy()
bpy.ops.object.select_all(action='DESELECT')
wedge.select_set(True)
one.select_set(True)
bpy.context.view_layer.objects.active = wedge
bpy.ops.object.join()
ship = wedge
me = ship.data
pf = np.empty(len(me.polygons), dtype=np.float32)
me.attributes['paint'].data.foreach_get('value', pf)
pf = np.rint(pf).astype(int)
C = np.array([p.center for p in me.polygons])
Nf = np.array([p.normal for p in me.polygons])
if not me.uv_layers:
    me.uv_layers.new(name='uv')
bpy.ops.object.select_all(action='DESELECT')
bpy.context.view_layer.objects.active = ship
ship.select_set(True)
dim = np.isin(pf, (DEEP, BAND, GLOW))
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


SC = 5.0  # the drawings are made small and laid on this much larger
geo = nodes.new('ShaderNodeNewGeometry')
attrs = {}
for n in ('paint', 'shade'):
    attrs[n] = nodes.new('ShaderNodeAttribute')
    attrs[n].attribute_name = n
soft = nodes.new('ShaderNodeBevel')
soft.samples = 8
soft.inputs['Radius'].default_value = 2.5
flags = bake(attrs['paint'].outputs['Fac'], 1)
full = flags[..., 3] > 0.5
at_ = np.flatnonzero(full.ravel())  # everything below is worked out only where the sheet holds something
only = lambda a: a.reshape(SIZE * SIZE, -1)[at_]
paint = np.rint(only(flags)[:, 0]).astype(np.int8)
pos = only(bake(geo.outputs['Position'], 1))[:, :3]
nrm = only(bake(geo.outputs['True Normal'], 1))[:, :3]
shade = only(bake(attrs['shade'].outputs['Fac'], 1))[:, 0]
occ = np.clip(only(bake(ambient(80), 32))[:, 0], 0, 1)
tight = np.clip(only(bake(ambient(14), 24))[:, 0], 0, 1)
ridge = 1 - np.clip(only(bake(ambient(3.0, True), 24))[:, 0], 0, 1)
round_ = only(bake(soft.outputs['Normal'], 24, 'NORMAL'))[:, :3] * 2 - 1
round_[:, 1] *= -1  # rows run down
print('SHIP baked', len(at_), 'texels')
X, Y, Z = pos.T
R_, ANG = np.hypot(X, Y), np.arctan2(Y, X)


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
        tone = max(0.80, min(1.14, r.gauss(1, 0.05)))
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


armour, small, deep = plating(200, 320, 4, (4.5, 15), (2, 5), 1.0, 0.3, 0.2, 0.62, 0.3), plating(160, 160, 14, (17, 12), (7, 5), 1.1, 0.26, 0.13, 0.74, 0.2), machinery(72, 72, 5)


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


# the drawings run round and along: on the ball each band by its own middle, on the shafts by their radius
far_ = np.sqrt(X * X + Y * Y + Z * Z)
ball = (np.abs(far_ - R) < 60) & (R_ > 470)
lat = np.degrees(np.arcsin(np.clip(Z / far_, -1, 1)))
EDGES = np.array([-90, -51, -40, -28, -14, 0, 14, 28, 40, 51, 90.0])
b_ = np.clip(np.searchsorted(EDGES, lat) - 1, 0, 9)
turn_r = np.where(ball, R * np.cos(np.radians((EDGES[b_] + EDGES[b_ + 1]) / 2)), 390)
ROUND, ALONG = ANG * turn_r, np.where(ball, np.radians(lat) * R, Z)
HIGH = np.where(ball, far_ - R, R_)
e_out = np.where(ball[:, None], pos / far_[:, None], np.stack([X, Y, X * 0], -1) / np.maximum(R_, 1)[:, None])
e_round = np.stack([-Y, X, X * 0], -1) / np.maximum(R_, 1)[:, None]
n_out, n_round = (nrm * e_out).sum(1), (nrm * e_round).sum(1)
lay = n_out > 0.6
side = np.where(np.abs(n_out) > 0.6, 0, np.where(np.abs(n_round) > 0.7, 1, 2))  # a face, an end, or a long side
cap = ~ball & (np.abs(nrm[:, 2]) > 0.7)
U = np.where(side == 1, ALONG, ROUND) / SC + 400
V = np.where(side == 0, ALONG, np.where(cap, R_, HIGH)) / SC + 400
is_deep = np.isin(paint, (DEEP, BAND))


def pick(name):
    return np.where(is_deep, deep.look(name, U, V), np.where(lay, armour.look(name, U, V), small.look(name, U, V)))


height, tone, rim, lamp = (pick(n) for n in ('height', 'tone', 'rim', 'lamp'))
smooth = np.isin(paint, (GLOW, NOZZLE))
height, tone, rim = np.where(smooth, 0, height), np.where(smooth, 1, tone), np.where(smooth, 0, rim)
sp = pos / SC
band = np.floor(sp[:, 1] * 0.9)
tone = np.where(paint == NOZZLE, 0.85 + 0.3 * hash2(band, band * 0, 3) + 0.25 * (noise(sp * np.array([1, 0.08, 1]), 2.2) - 0.5), tone)

cloud = noise(sp, 0.022) * 0.45 + noise(sp, 0.06) * 0.3 + noise(sp, 0.17) * 0.25
fleck = noise(sp, 0.9) * 0.6 + noise(sp, 2.4) * 0.4
run_ = np.stack([ROUND / SC, ALONG / SC, HIGH / SC], -1)
calm = lambda v: v
streak = noise(run_ * np.array([1.0, 0.07, 0.3]), 0.5)
BASE = np.array([[0.60, 0.60, 0.597], [0.43, 0.428, 0.424], [0.20, 0.196, 0.19], [0.35, 0.335, 0.315], [0.44, 0.44, 0.45], [0.05, 0.05, 0.055], [0.02, 0.03, 0.04]])
col = BASE[np.clip(paint, 0, PAINTS - 1)].copy()
# built by many hands over many ages: districts a shade apart
quarter = noise(pos, 0.0042) * 0.6 + noise(pos + 700, 0.011) * 0.4
warm_, cool_ = np.clip(quarter * 5 - 2.75, 0, 1), np.clip(2.0 - quarter * 5, 0, 1)
armoured = np.isin(paint, (HULL, DARK))
col = np.where(armoured[:, None], col * (1 + warm_[:, None] * np.array([0.00, -0.015, -0.035]) + cool_[:, None] * np.array([-0.07, -0.04, -0.01])), col)
odd = armoured & (shade > 0.94)  # a slab here and there a little browner
col = np.where(odd[:, None], col * np.array([0.90, 0.85, 0.80]), col)
wear = np.clip(cloud * 2.4 - 0.75, 0, 1)
patch = np.clip((noise(sp, 0.21) * 0.55 + fleck * 0.45) * 5.2 - 2.75, 0, 1) * np.clip(cloud * 2.6 - 0.7, 0.15, 1)
stain = calm(np.clip((noise(sp + 31, 0.09) * 0.6 + noise(sp + 5, 0.5) * 0.4) * 4.2 - 2.3, 0, 1))
k = tone * (0.80 + 0.20 * cloud + 0.09 * patch - 0.13 * stain) * (0.93 + 0.14 * streak) * (0.95 + 0.10 * fleck) * (0.88 + 0.20 * ((shade * 7.3) % 1))
rimlight = 0.55 * rim * (0.14 + 0.40 * np.clip(wear * 0.8 + fleck * 0.8 - 0.2, 0, 1))
sharp = np.clip(ridge * 2.2 - 0.35, 0, 1) * np.isin(paint, (HULL, DARK, METAL, NOZZLE)) * (0.45 + 0.55 * fleck)
k = k * (1 + rimlight + 0.36 * sharp)
grit = np.clip((1 - tight) * 1.3, 0, 1)
col = col * k[:, None] * (0.55 + 0.45 * occ)[:, None] * (1 - 0.36 * grit)[:, None]
old = np.clip(noise(run_ * np.array([1, 0.06, 0.3]) + 9, 0.30) * 2 - 0.95, 0, 1) * (0.5 + 0.5 * stain)  # a hundred thousand years of it
col = col * (1 - np.array([0.12, 0.13, 0.15]) * old[:, None])
team = np.zeros(len(at_), np.float32)

# ---- light: lamps down in the works, and the windows ------------------------------
PALE = np.array([1.0, 0.90, 0.72])
glow = (lamp * (paint == DEEP) * 0.45)[:, None] * PALE
# the windows: three rows round the ball and two round the northern drum, each of two lines, all but a few of them lit
deg = np.degrees(ANG) % 360
belt_ = np.rint(lat / 7.2)  # which of the three
off_ = lat - belt_ * 7.2
fu, fv = np.where(ball, deg / 1.5, deg / 3.75) % 1, np.where(ball, off_, Z / 17.5) % 1
cell, rows_ = np.floor(np.where(ball, deg / 1.5, deg / 3.75)), np.floor(np.where(ball, off_ + belt_ * 10, Z / 17.5))
pane = (fu > 0.12) & (fu < 0.88) & (fv > 0.14) & (fv < 0.86) & (paint == BAND) & lay & (~ball | (np.abs(off_) < 1))
lit = pane & (hash2(cell, rows_, 7) > 0.06)
glow += lit[:, None] * np.array([0.96, 1.0, 0.98]) * (0.72 + 0.28 * hash2(cell, rows_, 6))[:, None]
# and here and there a few small ones on the necks and drums
rows_, cell = np.floor(np.where(side == 0, ALONG, HIGH) / 8), np.floor(np.where(side == 1, ALONG, ROUND) / 7)
fu, fv = (np.where(side == 1, ALONG, ROUND) / 7) % 1, (np.where(side == 0, ALONG, HIGH) / 8) % 1
some = (fu > 0.2) & (fu < 0.75) & (fv > 0.2) & (fv < 0.7) & armoured & ~ball & ~cap & (np.abs(Z) < 2150)
glow += (some & (hash2(np.floor(cell / 7), rows_, 25) > 0.93) & (hash2(cell, rows_, 27) > 0.4))[:, None] * PALE * 0.8

glow = np.where((paint == GLOW)[:, None], np.array([0.62, 0.60, 0.52]), glow)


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
n = np.stack([-dx * 0.6, -dy * 0.6, np.ones_like(dx)], -1)
n /= np.linalg.norm(n, axis=-1, keepdims=True)
round_ = np.where(round_[:, 2:] > 0.2, round_, np.array([0, 0, 1.0]))
n = np.stack([n[:, 0] + round_[:, 0], n[:, 1] + round_[:, 1], n[:, 2] * np.maximum(round_[:, 2], 0.2)], -1)
n = np.where((paint == GLOW)[:, None], np.array([0, 0, 1.0]), n)
n /= np.linalg.norm(n, axis=-1, keepdims=True)
SHINE = np.array([0.30, 0.22, 0.12, 0.38, 0.50, 0.50, 0.0])
gloss = SHINE[np.clip(paint, 0, PAINTS - 1)] * (0.45 + 0.8 * cloud + 0.55 * patch - 0.35 * stain) * np.clip(tone, 0.5, 1.15) * (1 - 0.6 * grit) * (1 - 0.5 * old) + 0.5 * rimlight + 0.30 * sharp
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
light = sheet(glow)
save_png(NAME + '_L', spread(light.copy(), 3))

# ---- the model file ---------------------------------------------------------------------------------------------
def chunk(kind, data, box=False):
    return struct.pack('<II', kind, len(data) | (0x80000000 if box else 0)) + data


def text(s):
    return s.encode('ascii') + b'\0'


def mini(kind, data):
    return struct.pack('<BB', kind, len(data)) + data


BONES = [(n, 0 if i else -1, Matrix.Identity(4)) for i, n in enumerate(('Root', 'Hull', 'Lights'))]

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
    if not faces.any():
        return []
    rows, idx = corners(me, faces, lift)
    each = min(len(places), 65535 // len(rows))
    return [geometry(rows, idx, places[i:i + each]) for i in range(0, len(places), each)]


at_f = np.arange(len(me.polygons))
wedge_f, one_f = at_f < wedge_n, at_f >= wedge_n
bright = light.max(-1)
t = uvs().reshape(-1, 3, 2) * (SIZE, -SIZE) + (0, SIZE)
lo_, hi_ = np.floor(t.min(1)).astype(int), np.ceil(t.max(1)).astype(int) + 1
glows = np.array([(bright[b:d, a:c] > 0.02).any() for (a, b), (c, d) in zip(np.clip(lo_, 0, SIZE - 1), hi_)])


skin = material('MeshBumpColorize.fx', [
    ('Emissive', (0.0, 0.0, 0.0, 0.0)), ('Diffuse', (1.0, 1.0, 1.0, 0.0)), ('Specular', (1.0, 1.0, 1.0, 0.0)), ('Shininess', 32.0),
    ('Colorization', (0.75, 0.08, 0.08, 1.0)), ('UVOffset', (0.0, 0.0, 0.0, 0.0)), ('BaseTexture', NAME + '.DDS'), ('NormalTexture', NAME + '_B.DDS')])
lamps = material('MeshAdditive.fx', [('BaseTexture', NAME + '_L.PNG'), ('UVScrollRate', (0.0, 0.0, 0.0, 0.0)), ('Color', (2.0, 2.0, 2.0, 0.0))])
meshes = [(1, mesh('Hull' if not i else 'Hull_%d' % (i + 1), g, skin)) for i, g in enumerate(pieces(wedge_f, TURNS) + pieces(one_f, ONCE))]
meshes += [(2, mesh('Lights' if not i else 'Lights_%d' % (i + 1), g, lamps)) for i, g in enumerate(pieces(wedge_f & glows, TURNS, 2.5) + pieces(one_f & glows, ONCE, 2.5))]
joins = chunk(0x601, mini(1, struct.pack('<I', len(meshes))) + mini(4, struct.pack('<I', 0)))
for i, (b, _) in enumerate(meshes):
    joins += chunk(0x602, mini(2, struct.pack('<I', i)) + mini(3, struct.pack('<I', b)))
data = chunk(0x200, chunk(0x201, struct.pack('<I', len(BONES)) + b'\0' * 124) + b''.join(bone(*b) for b in BONES), True)
data += b''.join(m for _, m in meshes) + chunk(0x600, joins, True)
with open(os.path.join(OUT, NAME + '.ALO'), 'wb') as f:
    f.write(data)
print('SHIP', NAME + '.ALO', len(data) // 1024, 'KB')
