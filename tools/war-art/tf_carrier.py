# Galactic War fork (GPL-3.0-or-later): a Trade Federation droid carrier, modelled and painted from nothing.
#
#   blender -b --factory-startup -t 6 --python tools/war-art/tf_carrier.py
#
# Writes public/war-art/WAR_TF_CARRIER.ALO (the game's model format, which public/js/alo.js reads) and its textures. No game or
# mod data goes in: the shapes are the numbers below. The bow is at -Y, up is +Z, one unit is one of the game's.
#
# Two long pairs of wings, one ahead of the other, tied by a short body with a foot under it. A wing is one slab-sided solid drawn
# up from its outline; what is on it is a handful of large shapes, and its panels are on the sheet. Half the ship (x >= 0) is built,
# unwrapped and painted, and stands there twice. A few places on the decks (PATCHES) have two drawings on the sheet: with the
# emblem and without, or one for each side. So there are two model files with one set of textures: the CIS's own ship, and
# WAR_TF_CARRIER_PLAIN without its emblem for whoever else flies it.
#
# Its guns turn (public/js/game/war/gunturrets.js), on bones of their own. Whenever the model was built again, run
# node tools/war-art/turret_clearance.mjs, which works out how far each may turn, and node tools/test-war-turrets.mjs.
#
# (Those at the wings' tips don't: their pod is built against the wing.)
#
# SHAPE_ONLY=<folder> renders the bare shape there and stops (SHAPE_CAMS=<json> gives it more views); SHIP_OUT=<folder> writes the
# files there; SHEET=<n> a smaller sheet.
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

NAME = 'WAR_TF_CARRIER'
SIZE = int(os.environ.get('SHEET', 2048))
OUT = coral.OUT
random.seed(1138)
D = math.radians
say = lambda *a: print('SHIP', *a, flush=True)


def borrow(file, *names):
    """Functions of another ship's script by name, without running the script (it would build that ship)."""
    tree = ast.parse(open(os.path.join(HERE, file), encoding='utf-8').read())
    want = [n for n in tree.body if getattr(n, 'name', None) in names]
    assert len(want) == len(names), (file, names)
    exec(compile(ast.Module(want, []), file, 'exec'), globals())


borrow('dark_reaper.py', 'loft', 'box', 'turn', 'tube', 'Sheet', 'plating', 'machinery', 'hash2', 'noise', 'corners', 'geometry', 'mesh')

# what a face is painted as: pale armour, navy, grey, the works, bare metal, engine metal, a window band, engine fire, and the soft
# light behind an engine (which only shines)
PALE, NAVY, GREY, DEEP, METAL, NOZZLE, BAND, FIRE, FLARE = range(9)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
parts, flares = [], []
FINE = 1.0  # how much of the sheet a part gets for its size
ZONE = 0  # whose drawing its panels follow: 0 the hull's, 1 the forward wing's, 2 the after wing's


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
        m.width, m.segments, m.limit_method, m.angle_limit = bevel, 2, 'ANGLE', D(28)
        bpy.context.view_layer.objects.active = ob
        ob.select_set(True)
        bpy.ops.object.modifier_apply(modifier='b')
        ob.select_set(False)
        me = ob.data
    for n, v in (('paint', paint), ('shade', random.random()), ('fine', FINE), ('zone', ZONE)):
        me.attributes.new(n, 'FLOAT', 'FACE').data.foreach_set('value', [v] * len(me.polygons))
    if 'only' not in me.attributes:
        me.attributes.new('only', 'FLOAT', 'FACE')
    (flares if paint == FLARE else parts).append(ob)
    return ob


def ring_way(o):
    return sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(o, o[1:] + o[:1]))


def inset(o, d):
    """An outline (counter-clockwise) drawn in, each corner by its own distance."""
    out, n = [], len(o)
    for i in range(n):
        p, q, r = (np.array(o[j % n][:2], float) for j in (i - 1, i, i + 1))
        a, b = (q - p) / np.linalg.norm(q - p), (r - q) / np.linalg.norm(r - q)
        na, nb = np.array((-a[1], a[0])), np.array((-b[1], b[0]))
        m = na + nb
        out.append(tuple(q + m * (d[i] / max(0.5, m @ na))))
    return out


def slab(outline, z0, z1, paint, bevel=1.0, steps=1):
    """Armour with this outline: from its floor (a height, or a function of the place) up to its face, the upper edge rounded."""
    o = [tuple(p) for p in outline]
    if ring_way(o) < 0:
        o.reverse()
    lo = z0 if callable(z0) else (lambda x, y: z0)
    hi = z1 if callable(z1) else (lambda x, y: z1)
    rows = [[(x, y, lo(x, y)) for x, y in o]]
    for i in range(steps + 1):
        a = math.pi / 2 * i / steps
        rows.append([(x, y, hi(x, y) - bevel * (1 - math.sin(a))) for x, y in inset(o, [bevel * (1 - math.cos(a))] * len(o))])
    bm = bmesh.new()
    vs = [[bm.verts.new(p) for p in r] for r in rows]
    n = len(o)
    fs = [bm.faces.new((a[i], a[(i + 1) % n], b[(i + 1) % n], b[i])) for a, b in zip(vs, vs[1:]) for i in range(n)]
    fs.append(bm.faces.new(vs[-1]))
    bm.normal_update()
    if fs[-1].normal.z < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
    return add(bm, paint, 0, False)


def rect(x0, y0, x1, y1, cut=0.0):
    if not cut:
        return [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]
    c = cut
    return [(x0 + c, y0), (x1 - c, y0), (x1, y0 + c), (x1, y1 - c), (x1 - c, y1), (x0 + c, y1), (x0, y1 - c), (x0, y0 + c)]


# ---- the wings --------------------------------------------------------------------------------------------------
class Wing:
    """Its outer edge (forward on the forward pair, aft on the after) runs straight, then round to the tip; its inner edge steps out
    at STEP. `turned` is -1 for the after pair, which is the forward one looking the other way."""

    def __init__(self, zone, turned, outer, inner, wider, curve, tip, z, k):
        self.zone, self.turned, self.outer, self.inner, self.wider, self.curve, self.tip, self.z0, self.k = zone, turned, outer, inner, wider, curve, tip, z, k

    def mid(self, x):
        return self.z0 + self.k * x

    def half(self, x):
        return 5.7

    def out(self, x):
        """The outer edge's y."""
        y = self.outer[0] + self.outer[1] * np.minimum(x, self.curve)
        t = np.clip((x - self.curve) / (self.tip[0] - self.curve), 0, 1)
        return self.tip[1] + (y - self.tip[1]) * np.sqrt(np.maximum(1 - t**2.1, 0))

    def inn(self, x):
        """The inner edge's y."""
        return self.inner[0] + self.inner[1] * x - self.turned * -self.wider * np.clip((x - STEP) / 3.2, 0, 1)

    def outline(self, root):
        """From the root outward along the outer edge and back along the inner."""
        o = [(x, float(self.out(x))) for x in (root[0], 62, 84, 106, 128, 146, self.curve)]
        n = 18
        for i in range(1, n):
            x = self.curve + (self.tip[0] - self.curve) * math.sin(math.pi / 2 * i / n) ** (1 / 1.05)
            o.append((x, float(self.out(x))))
        s = self.turned
        ty = float(self.inn(self.tip[0]))
        o += [self.tip, (self.tip[0] - 0.5, ty - s * 3.0), (self.tip[0] - 2.0, ty - s * 1.0), (self.tip[0] - 5.0, ty)]
        o += [(x, float(self.inn(x))) for x in (178, 156, STEP + 9)]
        a, b = float(self.inn(STEP + 3.2)), float(self.inn(STEP))
        o += [(STEP + 4.2, a), (STEP + 2.2, a + (b - a) * 0.22), (STEP + 0.6, a + (b - a) * 0.8), (STEP - 1.4, b)]
        o += [(x, float(self.inn(x))) for x in (100, 80, root[1])]
        return o


STEP = 121
MIDDLE = 42  # the pictures below count from the bridge; in the file the ship turns about this y
FORE = Wing(1, 1, (-53.0, 0.125), (12.6, -0.02), 3.4, 158, (200, 6.0), 0.0, 0.012)
AFT = Wing(2, -1, (119.5, -0.045), (72.6, -0.03), 3.4, 156, (198, 72.0), 0.6, 0.014)
SIGN = 139.5, 14.6  # the emblem: how far out, and half its width
mid_y = lambda w, x: float(w.out(x) + w.inn(x)) / 2
# places on the upper decks with two drawings: x0, x1, y0, y1; 1 with the emblem or without, 3 one for each side of the ship
PATCHES = {w: [(SIGN[0] - 15.2, SIGN[0] + 15.2, mid_y(w, SIGN[0]) - 17.6, mid_y(w, SIGN[0]) + 17.6, 1), r] for w, r in ((FORE, (95, 113, -24, -8, 3)), (AFT, (68, 87, 82, 102, 3)))}


def wing(w, root, bevel=1.7, k=3):
    """Flat above and below with an upright wall round it, its corners rounded by a sixth of the thickness."""
    global ZONE
    ZONE = w.zone
    o = w.outline(root)
    if ring_way(o) < 0:
        o.reverse()
    n = len(o)
    bm = bmesh.new()
    only = bm.faces.layers.float.new('only')

    def ring(a, side):
        return [bm.verts.new((x, y, w.mid(x) + side * (w.half(x) - bevel * (1 - math.sin(a))))) for x, y in inset(o, [bevel * (1 - math.cos(a))] * n)]

    rows = [ring(math.pi / 2 * i / k, -1) for i in range(k, -1, -1)] + [ring(math.pi / 2 * i / k, 1) for i in range(k + 1)]
    for a, b in zip(rows, rows[1:]):
        for i in range(n):
            bm.faces.new((a[i], a[(i + 1) % n], b[(i + 1) % n], b[i]))
    bm.faces.new(list(reversed(rows[0])))
    deck = [bm.faces.new(rows[-1])]
    for x0, x1, y0, y1, kind in PATCHES[w]:
        for co, no in (((x0, 0, 0), (1, 0, 0)), ((x1, 0, 0), (1, 0, 0)), ((0, y0, 0), (0, 1, 0)), ((0, y1, 0), (0, 1, 0))):
            i = 0 if no[0] else 1
            f = next(f for f in deck if all(min(v.co[j] for v in f.verts) < c < max(v.co[j] for v in f.verts) for j, c in enumerate(((x0 + x1) / 2, (y0 + y1) / 2))))
            if min(v.co[i] for v in f.verts) > co[i] - 1e-3 or max(v.co[i] for v in f.verts) < co[i] + 1e-3:
                continue
            r = bmesh.ops.bisect_plane(bm, geom=[f] + f.edges[:] + f.verts[:], dist=1e-4, plane_co=co, plane_no=no)
            deck = list({*[f for f in deck if f.is_valid], *[f for f in r['geom'] if isinstance(f, bmesh.types.BMFace)]})
        f = next(f for f in deck if all(a - 0.01 < v.co[j] < b + 0.01 for v in f.verts for j, (a, b) in enumerate(((x0, x1), (y0, y1)))))
        f[only] = kind
    bm.normal_update()
    ob = add(bm, PALE, 0, False)
    ZONE = 0
    return ob


wings = {FORE: [wing(FORE, (46, 46))], AFT: [wing(AFT, (16, 40))]}


def section(x, y0, y1, zt, zb, r0, r1, slant=0.0, n=4):
    """A closed section across a wing's root: y0 its forward edge, y1 its after, each with rounded corners."""
    p = []
    for cy, cz, r, a0 in ((y0 + r0, zt - r0, r0, 90), (y0 + r0 + slant, zb + r0, r0, 180), (y1 - r1, zb + r1, r1, 270), (y1 - r1, zt - r1, r1, 0)):
        p += [(x, cy + r * math.cos(D(a0 + 90 * i / n)), cz + r * math.sin(D(a0 + 90 * i / n))) for i in range(n + 1)]
    return p


# where they meet the body they grow deep, below more than above
F, A = FORE, AFT
ROOT_F = (93, 0.2, -9, 6.4, -5.0, 1.8), (91.5, 0.8, -7.5, 7.1, -5.9, 2.0), (70, 0.9, -1.5, 7.6, -7.0, 2.2), (46, 1.0, 0.7, 8.1, -8.1, 2.4), (22, 1.1, 0.8, 8.7, -9.2, 2.4), (6.4, 1.1, 0.8, 8.9, -9.7, 2.4), (4.6, 0.2, 0, 8.1, -8.9, 2.0)
ROOT_A = (64, -1.0, -6, 7.0, -4.8, 2.0), (62.5, 0.2, -4, 7.6, -5.8, 2.2), (44, 0.8, 0.3, 7.9, -8.0, 2.4), (20, 0.9, 0.8, 8.3, -10.0, 2.4), (-4, 0.9, 0.8, 8.5, -10.4, 2.4)
ZONE = 1
wings[F].append(loft([section(x, float(F.out(x)) - g, float(F.inn(x)) + g2, zt, zb, r, 2.0) for x, g, g2, zt, zb, r in ROOT_F], PALE))
ZONE = 2
wings[A].append(loft([section(x, float(A.inn(x)) - g, float(A.out(x)) + g2, zt, zb, 2.0, r) for x, g, g2, zt, zb, r in ROOT_A], PALE))
ZONE = 0


def deck_z(w, x):
    """The height of a wing's upper deck, its root with it."""
    root = sorted((r[0], r[3]) for r in (ROOT_F if w is FORE else ROOT_A))
    return np.maximum(np.interp(x, *zip(*root), right=0), w.mid(x) + w.half(x))


# the hull's nose: two boxes under the forward roots, with the works in the gap between them
loft([section(x, float(F.out(x)) - 0.4 + i, 2.5 - i * 2, -6, zb + i, 3.4, 3.4) for x, zb, i in ((21.5, -17.0, 1.6), (19.5, -19.2, 0.3), (7.0, -19.8, 0.2), (5.0, -18.6, 1.0))], PALE)

# the launch slots: long dark mouths cut into the edges
def slot(w, edge, way, x0, x1, dz=0.0, high=0.9, deep=2.6):
    global ZONE, FINE
    ZONE, FINE = w.zone, 1.3
    at = lambda x, d, h: (x, float(edge(x)) + way * d, w.mid(x) + dz + h)
    tool = loft([[at(x, -deep, -high), at(x, 2, -high), at(x, 2, high), at(x, -deep, high)] for x in np.linspace(x0, x1, 6)], DEEP)
    parts.remove(tool)
    for ob in wings[w]:
        m = ob.modifiers.new('slot', 'BOOLEAN')
        m.operation, m.solver, m.object = 'DIFFERENCE', 'EXACT', tool
        bpy.context.view_layer.objects.active = ob
        bpy.ops.object.modifier_apply(modifier='slot')
    bpy.data.objects.remove(tool)
    ZONE, FINE = 0, 1.0


SLOTS = [(FORE, FORE.out, -1, 97, 156, 1.0), (AFT, AFT.inn, -1, 67, 117, 1.0), (FORE, lambda x: FORE.out(x) - 0.9, -1, 58, 88, 2.6)]
for s_ in SLOTS:
    slot(*s_)

# ---- on the wings: raised plates, turrets, the two upright fins, the bridge ------------------------------------------------------
# a thick plate on each forward root, its face level where the deck falls away from it, and a low step astern of it
plate = [(43, -45.0), (77, -40.6), (73, -9.5), (47, -14.5)]
slab(plate, lambda x, y: deck_z(FORE, x) - 1.5, 10.3, PALE, 0.4)
slab([(47.5, -14.0), (72, -9.0), (52, 4.0)], lambda x, y: deck_z(FORE, x) - 1.5, lambda x, y: deck_z(FORE, x) + 0.8, PALE, 0.25)
# and one on each after root
ZONE = 2
slab([(19, 77.5), (43, 75.8), (57, 85), (53, 108), (21, 111)], lambda x, y: deck_z(AFT, x) - 1.5, lambda x, y: deck_z(AFT, x) + 1.9, PALE, 0.4)
ZONE = 0
TURRET = (29, -34.5, 8.5)
# the guns that turn: a mark on the faces of each one's housing (k) and of its barrels (k + 1), and (bone, k, where it stands, up, where
# its barrels lift from there)
TURN = []


def mark(obs, k, above=-1e9):
    for ob in obs:
        ob.data.attributes.new('gun', 'FLOAT', 'FACE').data.foreach_set('value', [k if p.center.z > above else 0 for p in ob.data.polygons])


def barrels(x, y, z, gap, r, length, paint=METAL):
    for dx in (-gap / 2, gap / 2):
        turn([(r * 1.9, 0), (r * 1.9, length * 0.26), (r, length * 0.32), (r * 0.9, length), (0, length)], (x + dx, y, z), (0, -1, 0), paint, 6)


x, y, z = TURRET
FINE = 1.2
built = len(parts)
turn([(10.6, -3), (10.4, 0.5), (8.4, 0.9), (8.2, 1.7), (9.8, 2.3), (10.3, 3.4), (9.9, 4.5), (8.6, 5.3), (6.8, 5.7), (0, 6.2)], TURRET, (0, 0, 1), PALE, 36)
turn([(3.6, 5.6), (3.4, 6.7), (0, 6.9)], TURRET, (0, 0, 1), GREY, 14)
box((x, y - 9.6, z + 3.2), (6.4, 4.6, 2.6), GREY, None, 0.5)
mark(parts[built:], 1, z + 1.7)  # (the ring under its neck stays)
built = len(parts)
barrels(x, y - 11, z + 3.4, 3.0, 0.42, 11)
mark(parts[built:], 2)
TURN.append(('LL_TURRET', 1, TURRET, 1, (0, -11, 3.4)))
fin = [(-51.5, 3), (-51.5, 13.6), (-50.6, 14.6)] + [(-43.6 + 4.6 * math.sin(D(a)), 10.0 + 4.6 * math.cos(D(a))) for a in range(0, 91, 15)] + [(-39, 3)]
loft([[(x_, y_, z_) for y_, z_ in fin] for x_ in (5.6, 9.6)], PALE, 0.7)  # one upright fin each side of the gap
FINE = 1.0


def egg(y0, y1, wide, high, z, paint, n=16, m=9, nose=0.5, sharp=1.35, sit=0.0):
    """Half an egg lying on a deck, blunt ahead and drawn to a point astern."""
    rs = []
    for i in range(n + 1):
        t = 0.5 - 0.5 * math.cos(math.pi * i / n)
        t = min(max(t, 0.004), 0.996)
        w_ = (math.sqrt(1 - ((0.36 - t) / 0.36) ** 2) ** nose if t < 0.36 else (1 - ((t - 0.36) / 0.64) ** 1.7) ** sharp)
        w_ = max(w_, 0.02)
        rs.append([(-0.5, y0 + (y1 - y0) * t, z - 1)] + [(wide * w_ * math.sin(math.pi / 2 * j / m), y0 + (y1 - y0) * t, z + sit + high * w_**0.9 * math.cos(math.pi / 2 * j / m) ** 0.9) for j in range(m + 1)] + [(wide * w_, y0 + (y1 - y0) * t, z - 1)])
    return loft(rs, paint)


slab([(-6, -39), (4, -39), (9.6, -30), (10.4, 2), (8, 26), (-6, 26)], 6, 11.2, GREY, 0.8)
FINE = 1.3
egg(-35.5, 27, 7.7, 7.3, 11.0, PALE, sit=1.0, nose=0.85)
FINE = 1.0
# ---- the body between the pairs: a spine, ribbed walls, and the hull that hangs from it ------------------------------------------
slab([(-6, 20), (9.5, 20), (12, 26), (12, 47), (9.5, 50), (9.5, 107), (7, 110), (-6, 110)], 0, lambda x, y: 11.4 - max(0, y - 60) * 0.035, PALE, 0.9)
slab([(-6, 30), (6.5, 30), (6.5, 45), (-6, 45)], 10, 12.6, GREY, 0.5)
for x0, x1 in ((2.0, 3.6), (5.0, 6.6)):  # long ribs down it, astern of a round hatch
    slab(rect(x0, 63, x1, 94), 9, lambda x, y: 12.3 - max(0, y - 60) * 0.035, GREY, 0.3)
slab(rect(-6, 97, 7.4, 106, 0.8), 9, 10.9, GREY, 0.3)
turn([(5.6, -1), (5.6, 0.9), (4.9, 1.3), (4.3, 0.9), (4.1, 0.1), (0, 0.1)], (0, 56, 11.2), (0, 0, 1), METAL, 20)
box((0, 37, 1), (25.4, 80, 14), DEEP)  # the walls, and bars along them
for i, z in enumerate((6.8, 3.6, 0.4, -2.8)):
    box((12.7, 38, z), (2.6 + 0.5 * i, 66, 1.7), GREY if i % 2 else PALE, None, 0.35)


def around(z, wide, y0, y1, p=3.0, belly=0.5, n=36):
    """A closed ring round the hanging hull at this height; `belly` is where along it, it is widest."""
    r = []
    for i in range(n):
        a = 2 * math.pi * (i + 0.5) / n
        c, s = math.cos(a), math.sin(a)
        u, v = abs(c) ** (2 / p) * (1 if c > 0 else -1), abs(s) ** (2 / p) * (1 if s > 0 else -1)
        ym = y0 + (y1 - y0) * belly
        r.append((wide * u, ym + (y1 - ym if v > 0 else ym - y0) * v, z))
    return r


FINE = 1.0
loft([around(-1.5, 14.6, 3, 99, 7), around(-9, 15.4, 1.6, 97, 6.5), around(-17, 15.4, 0.6, 92, 6), around(-24, 15.0, -0.4, 86.5, 5.5), around(-29.5, 15.2, -2.6, 81.5, 4.8), around(-33.5, 16.4, -7.5, 77, 4.0, 0.52), around(-36.6, 18.4, -14.5, 73, 3.2, 0.54),
      around(-38.8, 20.3, -22, 70, 2.7, 0.55), around(-40.2, 21.4, -26.5, 68.4, 2.45, 0.56), around(-41.6, 21.6, -28, 67.6, 2.4, 0.56), around(-42.8, 21.2, -27.4, 67, 2.4, 0.56)], PALE)
loft([around(-42.4, 20.4, -26.4, 66, 2.4, 0.56), around(-44.2, 19.8, -25.4, 65, 2.4, 0.56)], METAL)
# under the foot: a dark well with ribs and the works in it
FINE = 0.7
loft([around(-44.0, 17.6, -21, 61, 2.4, 0.56), around(-44.9, 17.0, -20, 60, 2.4, 0.56)], METAL)
for k in (0.97, 0.60):  # a rim and one within it, long plates down the middle, and thin ribs between
    ro, ri = (around(-46.0 - 0.5 * (k < 0.9), 17.4 * q, 20 - 41 * q, 20 + 40.5 * q, 2.4, 0.56, 36) for q in (k, k - 0.07))
    bm = bmesh.new()
    vs = [[bm.verts.new((x, y, z)) for x, y, z in ring_] for ring_ in ([(x, y, -44.4) for x, y, _ in ro], ro, ri, [(x, y, -44.4) for x, y, _ in ri])]
    for a, b in zip(vs, vs[1:]):
        for i in range(36):
            bm.faces.new((a[i], a[(i + 1) % 36], b[(i + 1) % 36], b[i]))
    bm.normal_update()
    if min(bm.faces, key=lambda f: f.calc_center_median().z).normal.z > 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
    add(bm, METAL, 0, False)
for y0, y1, wd, p in ((-15, 4, 3.4, GREY), (5, 25, 5.0, METAL), (26, 40, 4.0, GREY), (41, 53, 2.6, METAL)):
    box((0, (y0 + y1) / 2, -45.8), (wd * 2, y1 - y0, 2.6), p, None, 0.6)
for i in range(17):
    y = -13 + i * 4.3
    wd = 16.4 * (1 - abs((y - 22) / 42) ** 2.4) ** (1 / 2.4)
    box((wd / 2, y, -44.9), (wd, 0.9, 1.3), GREY if i % 2 else METAL)
r = random.Random(5)
for i in range(12):
    y = -4 + i * 4.6
    box((r.uniform(11.5, 14) * (1 - abs((y - 22) / 46) ** 2.4) ** 0.42, y, -45.0), (r.uniform(2.0, 4), r.uniform(2.5, 7), r.uniform(1.4, 2.4)), r.choice((METAL, GREY, GREY)), None, 0.3)
FINE = 1.0
# on its sides: a long housing with an open mouth, a fin, and a brow over the foot
turn([(0, 0), (2.4, 0.3), (3.9, 1.8), (4.3, 4), (4.3, 31), (4.6, 31.2), (4.6, 35), (3.7, 35), (3.4, 32.5), (0, 32.5)], (14.4, 53, -14.6), (0, -1, 0), PALE, 16)
turn([(3.5, 0), (0, 0.01)], (14.4, 20.3, -14.6), (0, -1, 0), DEEP, 16)
loft([[(x_, y_ + d, z_) for x_, y_, d in ((14, y, -1.6 * k), (14 + 3.4 * k, y, -0.9 * k), (14 + 3.4 * k, y, 0.9 * k), (14, y, 1.6 * k))] for z_, y, k in ((-14.5, 51, 0.7), (-17, 50.6, 1), (-29, 49, 0.8), (-32, 48.6, 0.3))], PALE)
rs = []
for i in range(11):
    t = -1 + 2 * i / 10
    k = max(0.05, math.sqrt(1 - t * t))
    rs.append([(13.6 + 9.2 * k**0.5 * math.sin(math.pi / 2 * j / 5), 27 + 27 * t, -39.5 + 9.4 * k * math.cos(math.pi / 2 * j / 5)) for j in range(6)] + [(13, 27 + 27 * t, -40)])
loft(rs, PALE)
# the works in the gap of the nose
FINE = 0.7
box((0, -14, -3), (11.5, 66, 20), DEEP)
for i in range(6):
    box((0, -47.6 + (i % 2) * 0.8, -11.5 + i * 3.6), (9.6, 2.2, 1.5), METAL if i % 2 else GREY)
for i in range(7):
    box((0, -41 + i * 6.4, -13.6), (10, 2.0, 2.4), METAL if i % 2 else GREY)
tube((2.4, -46, -14.2), (2.4, -4, -14.2), 0.9, METAL, 6)
turn([(3.4, 0), (3.2, 1.2), (2.0, 1.6), (0, 1.0)], (0, -28, -14.6), (0, 0, -1), GREY, 14)
FINE = 1.0
# flat-sided housings under the after pair's outer edge
pod = [(16, 101), (24, 96), (50, 97.5), (61, 105), (60, 113), (50, 121.5), (25, 123), (16, 117)]
loft([[(x_, y_, z_) for x_, y_ in inset(pod, [d] * 8)] for d, z_ in ((5.5, -15.6), (4.6, -16.0), (1.0, -10.2), (0, -9.4), (0, -5.0), (2.5, -3.0))], PALE)
loft([[(x_, y_, z_) for x_, y_ in inset(pod, [9.5] * 8)] for z_ in (-17.0, -15)], GREY)

# ---- the engines: a long box each side, stepped on top, with a slatted mouth ----------------------------------------------------
EX, EZ, EW, EH, EY = 16.8, -2.4, 8.4, 5.4, 137.0  # middle, half its width and height, and where it ends
FINE = 1.1


def shell(y, k, x_=0.0):
    w_, h_ = EW * k, EH * k
    return [(EX + u * w_, y, EZ + v * h_) for u, v in ((-1, -0.82), (-0.8, -1), (0.8, -1), (1, -0.82), (1, 0.5), (0.86, 0.72), (0.18, 0.72), (0.08, 1.12), (-0.72, 1.12), (-0.8, 1.0), (-1, 0.72))]


loft([shell(104, 0.9), shell(113, 1), shell(126, 1), shell(126.4, 0.95), shell(127.6, 0.95), shell(128, 1.02), shell(EY, 1.02)], GREY)
box((EX, EY - 0.2, EZ - 0.2), (EW * 1.8, 1.4, EH * 1.55), NOZZLE)
bm = bmesh.new()
bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=1)
for v in bm.verts:
    v.co = Vector((EX + v.co.x * EW * 0.82, EY + 0.56, EZ - 0.2 + v.co.y * EH * 0.68))
bm.normal_update()
if list(bm.faces)[0].normal.y < 0:
    bmesh.ops.reverse_faces(bm, faces=bm.faces)
add(bm, FIRE, 0, False)
for i in range(5):
    box((EX, EY + 0.9, EZ - 0.2 + (i - 2) * EH * 0.29), (EW * 1.72, 1.6, 0.62), NOZZLE)
for s in (-1, 1):
    box((EX + s * EW * 0.9, EY + 0.6, EZ - 0.2), (1.0, 2.2, EH * 1.6), NOZZLE)
turn([(EH * 2.6, 0), (EH * 1.3, 0.02), (0, 0.04)], (EX, EY + 5, EZ), (0, 1, 0), FLARE, 20)
FINE = 0.8
box((6, 119, -2), (6, 8, 6), METAL, None, 0.6)
FINE = 1.0

# ---- at the forward pair's tips: a small fairing with twin guns --------------------------------------------------------------------
TX, TY = 192.5, 5.0
FINE = 1.2
for v in (1, -1):
    zt = FORE.mid(TX)
    rs = []
    for i in range(9):
        t = i / 8
        k = max(0.08, math.sin(math.pi * (0.06 + 0.88 * t))) ** 0.7
        rs.append([(TX + 0.5 + 4.6 * k * math.cos(a), TY - 6 + 14 * t, zt + v * (4.9 + 2.2 * k * math.sin(a))) for a in (math.pi * j / 6 for j in range(7))])
    loft(rs, PALE)
box((TX + 6.2, TY + 0.5, FORE.mid(TX)), (5, 9, 5), GREY, None, 1.0)
barrels(TX + 7.0, TY - 4, FORE.mid(TX) + 0.4, 2.0, 0.36, 12)
FINE = 1.0
GUNS = [('LL_TURRET', (TURRET[0], TURRET[1] - 23, TURRET[2] + 3.4), 1), ('LL_TIP', (TX + 7.0, TY - 17, FORE.mid(TX) + 0.4), 1)]


def low_gun(name, x, y, z, up):
    """A flat round mount with two short guns."""
    global FINE
    FINE = 1.0
    k = 2 * len(TURN) + 1
    mark([turn([(3.6, -1), (3.6, 0.8), (2.9, 1.7), (0, 2.2)], (x, y, z), (0, 0, up), GREY, 14)], k)
    built = len(parts)
    barrels(x, y - 2.2, z + up * 1.1, 1.5, 0.3, 6)
    mark(parts[built:], k + 1)
    TURN.append((name, k, (x, y, z), up, (0, -2.2, 1.1)))
    GUNS.append((name, (x, y - 9, z + up * 1.1), up))


low_gun('LL_AFT', 113, 93, AFT.mid(113) + AFT.half(113), 1)
low_gun('LL_UNDER', 150, 86, AFT.mid(150) - AFT.half(150), -1)
say(len(parts), 'parts')


# ---- one half, cut at the middle; what can't be seen from anywhere goes ----------------------------------------------
def join(obs, name):
    bpy.ops.object.select_all(action='DESELECT')
    for o in obs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]
    bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    ob.name = name
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], dist=1e-3, plane_co=(0, 0, 0), plane_no=(1, 0, 0), clear_inner=True)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bmesh.ops.dissolve_degenerate(bm, dist=1e-3, edges=bm.edges)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.to_mesh(ob.data)
    bm.free()
    return ob


half, flare = join(parts, 'half'), join(flares, 'flare')
FLIP = Matrix.Diagonal((-1, 1, 1, 1))
SIDES = [Matrix.Identity(4), FLIP]
vs, fs = [], []
for m in SIDES:
    k = len(vs)
    vs += [m @ v.co for v in half.data.vertices]
    fs += [[j + k for j in p.vertices] for p in half.data.polygons]
tree = BVHTree.FromPolygons(vs, fs)
RAYS = []
for i in range(80):
    z = 1 - 2 * (i + 0.5) / 80
    t = i * 2.399963
    RAYS.append(Vector((math.sqrt(1 - z * z) * math.cos(t), math.sqrt(1 - z * z) * math.sin(t), z)))
seen = lambda p, n: any(d.dot(n) > 0.03 and tree.ray_cast(p, d)[0] is None for d in RAYS)
bm = bmesh.new()
bm.from_mesh(half.data)
gone = []
for f in bm.faces:
    n = f.normal
    a_, b_, c_ = (v.co for v in f.verts)
    m = min(9, 3 + int(math.sqrt(f.calc_area()) / 3))  # the larger the face, the more places on it are tried
    if not any(seen(a_ + (b_ - a_) * ((i + 0.33) / m) + (c_ - a_) * ((j + 0.33) / m) + n * 0.05, n) for i in range(m) for j in range(m - i)):
        gone.append(f)
bmesh.ops.delete(bm, geom=gone, context='FACES')
# the second drawing of each patch hangs far above the ship until it is painted: without the emblem, and for the port side
AWAY = 1000
only = bm.faces.layers.float['only']
for kind in (1, 3):
    twins = bmesh.ops.duplicate(bm, geom=[f for f in bm.faces if round(f[only]) == kind])['geom']
    for v in twins:
        if isinstance(v, bmesh.types.BMVert):
            v.co.z += AWAY * (1 if kind == 1 else 2)
        elif isinstance(v, bmesh.types.BMFace):
            v[only] = kind + 1
bm.to_mesh(half.data)
bm.free()
for ob in (half, flare):
    ob.data.polygons.foreach_set('use_smooth', [True] * len(ob.data.polygons))
    ob.data.set_sharp_from_angle(angle=D(32))
bpy.context.view_layer.objects.active = half  # flat armour stays flat to its edge: large faces decide how a corner is lit
half.modifiers.new('n', 'WEIGHTED_NORMAL').keep_sharp = True
bpy.ops.object.modifier_apply(modifier='n')
say('whole', len(half.data.polygons) * 2, 'triangles;', len(gone) * 2, 'hidden ones dropped')
other = bpy.data.objects.new('other', half.data)  # the other half: seen in pictures, and shading the one that is painted
other.matrix_world = FLIP
scene.collection.objects.link(other)
flare.hide_render = True
scene.render.engine = 'CYCLES'
scene.cycles.device = 'CPU'

if os.environ.get('SHAPE_ONLY'):
    w_ = bpy.data.worlds.new('w')
    scene.world = w_
    w_.use_nodes = True
    w_.node_tree.nodes['Background'].inputs[0].default_value = (0.06, 0.07, 0.1, 1)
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
    b = nt.nodes['Principled BSDF']
    at = nt.nodes.new('ShaderNodeAttribute')
    at.attribute_name = 'paint'
    ramp = nt.nodes.new('ShaderNodeValToRGB')
    ramp.color_ramp.interpolation = 'CONSTANT'
    tones = [(0.42, 0.41, 0.40), (0.05, 0.07, 0.17), (0.27, 0.27, 0.27), (0.03, 0.03, 0.035), (0.13, 0.13, 0.135), (0.10, 0.10, 0.11), (0.3, 0.4, 0.3), (0.2, 0.5, 1), (0.2, 0.4, 1)]
    e = ramp.color_ramp.elements
    while len(e) > 1:
        e.remove(e[-1])
    e[0].position, e[0].color = 0, (*tones[0], 1)
    for k in range(1, 9):
        e.new((k - 0.5) / 9).color = (*tones[k], 1)
    dv = nt.nodes.new('ShaderNodeMath')
    dv.operation = 'DIVIDE'
    dv.inputs[1].default_value = 9
    nt.links.new(at.outputs['Fac'], dv.inputs[0])
    nt.links.new(dv.outputs[0], ramp.inputs[0])
    nt.links.new(ramp.outputs[0], b.inputs['Base Color'])
    b.inputs['Roughness'].default_value = 0.6
    half.data.materials.clear()
    half.data.materials.append(mt)
    scene.view_settings.view_transform = 'Standard'
    scene.cycles.samples = 12
    scene.cycles.use_denoising = True
    scene.render.resolution_x, scene.render.resolution_y = 1100, 720
    only = os.environ.get('SHAPE_VIEWS', '').split(',') if os.environ.get('SHAPE_VIEWS') else None
    views = [(n, Vector(at) + Vector(d).normalized() * dist, -Vector(d).normalized(), None, 28, (0, 0), (1100, 720)) for n, d, dist, at in (
        ('tq', (-0.6, -0.8, 0.5), 860, (0, 40, 0)), ('top', (0, -0.001, 1), 900, (0, 40, 0)), ('front', (0, -1, 0.0), 860, (0, 0, -5)), ('side', (-1, 0, 0), 520, (0, 40, -10)), ('rear', (0.35, 1, 0.3), 760, (0, 40, 0)),
        ('below', (-0.3, -0.5, -1), 860, (0, 40, 0)), ('centre', (-0.5, -0.8, 0.6), 270, (0, 15, 0)), ('foot', (-0.8, -0.7, -0.45), 280, (0, 30, -10)))]
    views += [tuple(v) for v in json.load(open(os.environ['SHAPE_CAMS']))] if os.environ.get('SHAPE_CAMS') else []
    for name, at, ahead, across, angle, shift, size in views:
        if only and name not in only:
            continue
        ahead = Vector(ahead)
        cam.location = at
        cam.rotation_euler = Matrix((Vector(across), Vector(across).cross(ahead), -ahead)).transposed().to_euler() if across else (0, 0, 0) if name == 'top' else (-ahead).to_track_quat('Z', 'Y').to_euler()
        cam.data.angle = D(angle)
        cam.data.shift_x, cam.data.shift_y = shift
        scene.render.resolution_x, scene.render.resolution_y = size
        scene.render.filepath = os.path.join(os.environ['SHAPE_ONLY'], name + '.png')
        bpy.ops.render.render(write_still=True)
    sys.exit()

# ---- the texture sheet ------------------------------------------------------------------------------------------------
half_n = len(half.data.polygons)
other.data = half.data.copy()  # it keeps its own: the flares are joined to the half next
bpy.ops.object.select_all(action='DESELECT')
half.select_set(True)
flare.hide_render = False
flare.select_set(True)
bpy.context.view_layer.objects.active = half
bpy.ops.object.join()
ship = half
me = ship.data


def face_values(name):
    a = np.empty(len(me.polygons), dtype=np.float32)
    me.attributes[name].data.foreach_get('value', a)
    return a


pf, only_f = (np.rint(face_values(n)).astype(int) for n in ('paint', 'only'))
assert (pf[half_n:] == FLARE).all() and (pf[:half_n] != FLARE).all()
if not me.uv_layers:
    me.uv_layers.new(name='uv')
bpy.ops.object.select_all(action='DESELECT')
bpy.context.view_layer.objects.active = ship
ship.select_set(True)
dim = np.isin(pf, (DEEP, BAND, FIRE))
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_mode(type='FACE')
bpy.ops.object.mode_set(mode='OBJECT')
for some in (dim, ~dim):
    me.polygons.foreach_set('select', some.tolist())
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.uv.smart_project(angle_limit=D(40), island_margin=0.0002, area_weight=0.0, correct_aspect=True)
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
C_ = np.array([p.center for p in me.polygons])
N_ = np.array([p.normal for p in me.polygons])
k = fine * np.where(dim, 0.62, 1.0) * np.where(pf == FLARE, 0.35, 1.0)
k = k * np.where((N_[:, 2] < -0.3) & (pf != FLARE), 0.8, 1.0)  # what looks down is seldom seen
me.uv_layers.active.data.foreach_set('uv', (uvs() * np.repeat(k, 3)[:, None]).astype(np.float32).ravel())
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.uv.select_all(action='SELECT')
bpy.ops.uv.pack_islands(rotate=True, rotate_method='CARDINAL', scale=True, margin_method='FRACTION', margin=0.0009, shape_method='CONCAVE')
bpy.ops.object.mode_set(mode='OBJECT')
t = uvs().reshape(-1, 3, 2)
flat = 0.5 * np.abs((t[:, 1, 0] - t[:, 0, 0]) * (t[:, 2, 1] - t[:, 0, 1]) - (t[:, 2, 0] - t[:, 0, 0]) * (t[:, 1, 1] - t[:, 0, 1]))
area = np.array([p.area for p in me.polygons])
main = ~dim & (fine > 0.95) & (N_[:, 2] > -0.3)
PPU = math.sqrt(flat[main].sum() * SIZE * SIZE / area[main].sum())
say(f'sheet {flat.sum() * 100:.0f}% used, {PPU:.2f} texels to a unit on top')

# ---- what each texel is -------------------------------------------------------------------------------------------------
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
    n.inputs['Distance'].default_value, n.samples, n.inside = distance, 8, inside
    return n.outputs['AO']


SC = 1.0  # what Sheet.look asks for: a drawing's unit is one of the ship's
geo = nodes.new('ShaderNodeNewGeometry')
attrs = {}
for n in ('paint', 'shade', 'zone'):
    attrs[n] = nodes.new('ShaderNodeAttribute')
    attrs[n].attribute_name = n
soft = nodes.new('ShaderNodeBevel')
soft.samples = 6
soft.inputs['Radius'].default_value = 0.35
flags = bake(attrs['paint'].outputs['Fac'], 1)
full = flags[..., 3] > 0.5
at_ = np.flatnonzero(full.ravel())  # everything below is worked out only where the sheet holds something
only = lambda a: a.reshape(SIZE * SIZE, -1)[at_]
paint = np.rint(only(flags)[:, 0]).astype(np.int8)
pos = only(bake(geo.outputs['Position'], 1))[:, :3]
twin = np.clip(np.floor(pos[:, 2] / AWAY + 0.5), 0, 2).astype(int)  # 1 the patches without the emblem, 2 the port side's
pos[:, 2] -= twin * AWAY
nrm = only(bake(geo.outputs['True Normal'], 1))[:, :3]
shade = only(bake(attrs['shade'].outputs['Fac'], 1))[:, 0]
zone = np.rint(only(bake(attrs['zone'].outputs['Fac'], 1))[:, 0]).astype(int)
occ = np.clip(only(bake(ambient(16), 24))[:, 0], 0, 1)
tight = np.clip(only(bake(ambient(2.2), 20))[:, 0], 0, 1)
ridge = 1 - np.clip(only(bake(ambient(0.6, True), 20))[:, 0], 0, 1)
round_ = only(bake(soft.outputs['Normal'], 16, 'NORMAL'))[:, :3] * 2 - 1
round_[:, 1] *= -1  # rows run down
say('baked', len(at_), 'texels')

# ---- the drawings the plates come from: long plates for the wings, smaller ones for the hull ---------------------------------
Q = 16  # dots to a unit
armour = plating(208, 104, 21, (9, 30), (5.0, 13), 1.1, 0.21, 0.13, 0.66, 0.16)
calm = plating(208, 104, 47, (20, 58), (11, 26), 0.4, 0.24, 0.13, 0.62, 0.16)  # two fifths of the decks: great plain sheets
small = plating(120, 120, 33, (11, 15), (4.5, 5.5), 1.4, 0.2, 0.13, 0.70, 0.14)
deep = machinery(72, 72, 5)


def round_edge(w):
    """How far along the wing's outer edge, by x and y together: past the curve x alone stands still."""
    x = np.linspace(-10, w.tip[0], 4000)
    y = np.append(w.out(x), w.inn(w.tip[0]))
    x = np.append(x, w.tip[0])
    return x + w.turned * y, np.append(0, np.cumsum(np.hypot(np.diff(x), np.diff(y)))) - 10


EDGE = {w.zone: round_edge(w) for w in (FORE, AFT)}
PLATE = np.array(plate, float)


BAYS = np.array([26, 60, 92, 120, 158])


def calm_at(x, v, above):
    """Whether this part of a wing is laid in great sheets: by the bays the seams below divide it into."""
    return hash2(np.digitize(x, BAYS) * 1.0 + (v > 0.5) * 9, zone * 1.0 + 3 * above, 23) < 0.42


def painted(pos):
    """Colour, light, gloss and height of the ship at these places."""
    X, Y, Z = pos.T
    # ---- what is painted on the wings: distances from their edges, not from the ship's middle -----------------------------------
    winged = zone > 0
    dO, dI, H_, capx = np.full_like(X, 99), np.full_like(X, 99), np.zeros_like(X), np.full_like(X, 999)
    for w in (FORE, AFT):
        m = zone == w.zone
        dO = np.where(m, (Y - w.out(X)) * w.turned, dO)
        dI = np.where(m, (w.inn(X) - Y) * w.turned, dI)
        H_ = np.where(m, Z - w.mid(X), H_)
        capx = np.where(m, np.interp(Y, (-40, -21, 5, 12), (169.6, 169.6, 189.5, 194)) if w is FORE else np.interp(Y, (66, 70, 84, 112), (193, 190, 174, 161)), capx)
    flat_ = np.abs(nrm[:, 2]) > 0.93
    S = np.select([zone == w.zone for w in (FORE, AFT)], [np.interp(X + w.turned * Y, *EDGE[w.zone]) for w in (FORE, AFT)], X)
    S = np.where((np.abs(nrm[:, 0]) > 0.7) & (X < 150), Y, np.where(dO < dI, S, X + 77))  # a root's end and the step face outboard
    above = nrm[:, 2] > 0
    SKIN = np.isin(paint, (PALE,))
    deck = winged & SKIN & (nrm[:, 2] ** 2 > 0.5)  # what looks up or down of a wing, its rounded edge with it
    edge = winged & SKIN & ~deck

    # ---- plate drawings: long plates along the wings, smaller ones on the hull ---------------------------------------------------
    side = np.where(np.abs(nrm[:, 2]) > 0.6, 2, np.where(np.abs(nrm[:, 0]) > 0.6, 0, 1))
    off = np.floor(shade * 97) * 1.37
    wing_v = np.where(above, 0, 52) + np.where(zone == 2, 26, 0)
    U = np.where(deck, X + (twin == 2) * 57, np.where(winged & SKIN, S + 40, np.where(side == 0, Y, X) + 300 + off))
    V = np.where(deck, 200 + wing_v + dO + (twin == 2) * 31, np.where(winged & SKIN, 300 + H_ * 1.0, np.where(side == 2, Y, Z) + 300 + off * 2.3))
    is_deep = paint == DEEP
    sheets = calm_at(X, dO / np.maximum(dO + dI, 1), above) & deck
    pick = lambda name: np.where(is_deep, deep.look(name, U / 0.8, V / 0.8), np.where(sheets, calm.look(name, U, V), np.where(deck, armour.look(name, U, V), small.look(name, U, V))))
    height, tone, rim, lamp = (pick(n) for n in ('height', 'tone', 'rim', 'lamp'))


    def line(d, wide=0.24, deep_=0.16, dark=0.55, where=True):
        """A cut seam where d is nought."""
        nonlocal height, tone, rim
        on_ = where & (np.abs(d) < wide / 2 + 0.5 / PPU)
        height, tone, rim = np.where(on_, -deep_, height), np.where(on_, np.minimum(tone, dark), tone), np.where(on_, 0, rim)


    # the outer third of a wing is a few great plates: only the seams drawn below, and a shade of its own for each
    outer = deck & (X > 133)
    plate_ = np.where(X < 158, 0, np.where(X > capx, 1, np.where(dO < dI, 2, 3)))
    height, rim, tone = np.where(outer, 0, height), np.where(outer, 0, rim), np.where(outer, 0.97 + 0.09 * hash2(plate_ * 1.0, zone * 1.0 + 3 * above, 41), tone)
    line(dO - dI, 0.26, 0.17, 0.55, outer & (X > 158) & (X < capx - 9))

    # the rounded edges: short plates, a seam above and below, no plates of the flat
    height, rim, tone = np.where(edge, height * 0.6, height), np.where(edge, rim * 0.4, rim), np.where(edge, 1 + (tone - 1) * 0.6, tone)
    rib = np.floor(S / 7.9 + hash2(np.floor(S / 31), X * 0, 4) * 3)
    tone = np.where(edge, tone * (0.90 + 0.17 * hash2(rib, zone * 1.0, 8)), tone)
    line(((S / 7.9 + hash2(np.floor(S / 31), X * 0, 4) * 3) % 1 - 0.5) * 7.9, 0.16, 0.10, 0.74, edge & (hash2(rib, zone * 1.0, 18) > 0.45))
    line(dO - 3.9, 0.26, 0.18, 0.5, deck & (X > 66))
    line(dI - 2.6, 0.24, 0.16, 0.55, deck & (X > 66))

    # ---- colours: pale and navy, as the fleet it flies with. 0 the armour as it is, 1 navy, 2 grey, 3 white, 4 olive -----------------
    dye = np.zeros(len(X), np.int8)
    field = deck & (dO > 4.6) & (dI > 3.4)
    open_ = X < capx - 9


    def lay(which, where):
        nonlocal dye
        dye = np.where(where, which, dye)


    bays = BAYS
    broad = above & (X > 121) & (X < 158)  # where the emblem's band crosses
    bay_ = np.digitize(X, bays)
    in_bay = np.min([np.abs(X - b) for b in bays], 0)
    v_ = np.where(winged, dO / np.maximum(dO + dI, 1), 0)
    # fields let into each bay, a shade darker, framed by a seam; below there are two abreast, as long as the bay
    fields = field & open_ & (in_bay > 2.0) & (X > 28) & (X < 160) & (v_ > 0.17) & (v_ < 0.90)
    cross = np.where(above, 0.40 + 0.22 * hash2(bay_, zone * 1.0, 31), 0.52)
    gap_v = np.abs(v_ - cross) * 48
    keep = fields & (gap_v > 1.1) & (~above | (hash2(bay_ + (v_ > cross) * 9, zone * 1.0, 12) > 0.40))
    lay(2, keep)
    for b in bays:
        line(X - b, 0.3, 0.2, 0.5, deck & (dO > 3.9))
    fields = fields & ~broad
    lay(0, broad)
    line(gap_v - 1.0, 0.22, 0.14, 0.6, fields)
    line(in_bay - 1.9, 0.22, 0.14, 0.6, fields)
    # long strips let in along the wing
    fore, aft = zone == 1, zone == 2
    strip = (np.abs(dI - 6.2) < 1.25) & (X > 62) & (X < 118) | (np.abs(dI - 9.2) < 0.55) & (X > 62) & (X < 105)
    strip |= (np.abs(dO - 9.2) < 1.1) & (X > 141) & (X < 166) | aft & (np.abs(dO - 9.4) < 1.2) & (X > 74) & (X < 118)
    strip &= ~broad
    lay(1, field & open_ & strip)
    line(np.abs(dI - 6.2) - 1.3, 0.2, 0.12, 0.6, field & (X > 62) & (X < 118))
    # a band across each wing: below at its step, above as wide as the fleet's six-sided sign on it
    wide0, wide1 = np.where(above, SIGN[0] - SIGN[1] - 1.6, 121.8), np.where(above, SIGN[0] + SIGN[1] + 1.6, 129.0)
    lay(0, field & ~above & (X > 120) & (X < 133))
    cy = np.where(fore, mid_y(FORE, SIGN[0]), mid_y(AFT, SIGN[0]))
    framed = (np.abs(X - SIGN[0]) < 15.3) & (np.abs(Y - cy) < 17.7)  # above, the band is just the patch that has two drawings
    lay(1, field & (X > wide0) & (X < wide1) & (~above | framed))
    lay(1, field & ~above & (X > wide1 + 1.5) & (X < wide1 + 3.0))
    for e in (wide0, wide1):
        line(X - e, 0.24, 0.16, 0.55, field & ~above)
    px_, py_ = X - SIGN[0], Y - cy
    ang, far = np.arctan2(py_, px_), np.hypot(px_, py_)
    hexed = far * np.cos((ang + math.pi / 6) % (math.pi / 3) - math.pi / 6) / SIGN[1]
    spoke = np.abs(np.sin((ang * 3 + math.pi / 2) % math.pi - math.pi / 2)) * far / 3 / SIGN[1]
    on_band = winged & deck & above & framed
    sign = on_band & (twin == 0) & (hexed < 1)
    lay(3, sign & (hexed > 0.36) & (spoke > 0.075))
    lay(1, sign & ((hexed <= 0.36) | (spoke <= 0.075)))
    # without the emblem: hull plates there, and one navy stripe across the wing with a thin one beside it
    bare_ = on_band & (twin == 1)
    lay(0, bare_)
    lay(1, bare_ & (np.abs(px_) < 4.6))
    lay(1, bare_ & (np.abs(px_ - 6.6) < 0.6))
    line(np.abs(px_) - 9.8, 0.24, 0.16, 0.55, bare_)
    # dark grilles on the after pair, a few
    lay(4, aft & deck & above & (X > 92) & (X < 107) & (v_ > 0.36) & (v_ < 0.68) & (((X - 92) / 4.6) % 1 < 0.52))
    lay(4, fore & deck & ~above & (X > 94) & (X < 117) & (v_ > 0.60) & (v_ < 0.84) & (((X - 94) / 4.6) % 1 < 0.52))
    # the caps at the tips, edged pale, and chevrons drawn after their inner side
    rim_d = np.minimum.reduce([X - capx, dO - 2.6, dI - 2.4, np.where(fore, np.hypot(X - TX, Y - TY) - 9.5, 99)])
    cap = deck & (rim_d > 0)
    lay(0, deck & (X > capx - 9))
    lay(1, cap)
    lay(3, cap & (rim_d < 0.75))  # a thin white rim
    to_cap = capx - X
    lay(1, deck & (dO > 4.6) & (dI > 3.4) & (to_cap > 4.6) & (to_cap < 6.6))
    lay(2, deck & (dO > 4.6) & (dI > 3.4) & (to_cap > 2.4) & (to_cap < 3.6))
    line(to_cap, 0.35, 0.22, 0.5, deck & (dO > 2.6) & (dI > 2.4))
    line(to_cap - 8.6, 0.24, 0.16, 0.55, deck & (dO > 3.9))
    # the hull: a band round the foot's brow, stripes down the hanging hull, the turrets' rings and the bridge's back
    skin0 = (zone == 0) & SKIN
    lay(1, skin0 & (Z < -35.8) & (Z > -39.2) & (Y > -30))
    lay(1, skin0 & (Z < -3) & (Z > -33) & (np.abs(Y - 66) < 3.0) & (X > 9))
    lay(1, skin0 & (Z < -3) & (Z > -33) & (np.abs(Y - 72) < 0.9) & (X > 9))
    tr = np.hypot(X - TURRET[0], Y - TURRET[1])
    on_turret = skin0 & (tr < 11) & (Z > TURRET[2] + 1)
    lay(1, on_turret & (tr > 6.9) & (tr < 8.5))
    line(((np.arctan2(Y - TURRET[1], X - TURRET[0]) / (math.pi / 4)) % 1 - 0.5) * tr * math.pi / 4, 0.2, 0.14, 0.6, on_turret & (tr > 3.8))
    bridge = skin0 & (Z > 12) & (X < 10.5) & (Y > -36) & (Y < 27.5)
    lay(1, bridge & (X < 2.1) & (Y > -12))
    lay(1, bridge & (np.abs(X - 3.4) < 0.5) & (Y > -12) & (Y < 14))
    lay(1, skin0 & (Y > 86) & (Y < 91) & (Z > 8) & (X > 7))
    lay(1, (paint == GREY) & (np.abs(Y - 118) < 3.2) & (X > EX - EW - 1) & (Z > -9))
    inside = np.ones(len(X), bool)
    for (x0, y0), (x1, y1) in zip(PLATE, np.roll(PLATE, -1, 0)):
        inside &= (x1 - x0) * (Y - y0) - (y1 - y0) * (X - x0) > 0
    raised = SKIN & (zone == 0) & inside & (Z > 10) & flat_
    lay(1, raised & (np.abs(Y - (-20 + (X - 47) * 0.12)) < 2.0))
    lay(1, raised & (np.abs(Y - (-15.8 + (X - 47) * 0.12)) < 0.6))
    lay(0, winged & SKIN & (X < 26))
    lay(1, winged & SKIN & fore & above & (np.abs(X - 17.4) < 0.9) & (Y > -30) & flat_)
    lay(1, winged & SKIN & ~above & (X > 9) & (X < 22) & (np.abs(dI - 9) < 2.4) & flat_)
    # what only one side has: a hatch to starboard, three bars and a dark well to port; it breaks the mirror
    for w in (FORE, AFT):
        x0, x1, y0, y1, _ = PATCHES[w][1]
        here = deck & above & (zone == w.zone) & (X > x0) & (X < x1) & (Y > y0) & (Y < y1)
        px_, py_ = (X - x0) / (x1 - x0), (Y - y0) / (y1 - y0)
        lay(0, here)
        line(np.minimum.reduce([X - x0, x1 - X, Y - y0, y1 - Y]) - 0.5, 0.26, 0.16, 0.5, here)
        port = here & (twin == 2)
        lay(1, port & (px_ > 0.14) & (px_ < 0.62) & (np.abs((py_ - 0.14) / 0.17 % 1 - 0.3) < 0.3) & (py_ > 0.14) & (py_ < 0.62))
        well = port & (np.abs(px_ - 0.8) < 0.09) & (np.abs(py_ - 0.45) < 0.30)
        lay(4, well)
        star = here & (twin == 0)
        lay(2, star & (np.abs(px_ - 0.4) < 0.24) & (np.abs(py_ - 0.5) < 0.32))
        line(np.maximum(np.abs(px_ - 0.4) / 0.24, np.abs(py_ - 0.5) / 0.32) * 5 - 5, 0.4, 0.2, 0.45, star)
        line(px_ * 19 - 0.4 * 19, 0.24, 0.16, 0.5, star & (np.abs(py_ - 0.5) < 0.32))
        lay(4, star & (np.abs(px_ - 0.82) < 0.07) & (np.abs(py_ - 0.3) < 0.12))
    # grilles let into the forward roots' faces, and a pale plate beside each
    face = fore & SKIN & (nrm[:, 1] < -0.6)
    grille = face & (X > 27) & (X < 33) & (Z > -4.5) & (Z < 3.5)
    tone = np.where(grille, np.where((Z / 0.7) % 1 < 0.5, 0.18, 0.55), tone)
    plain_ = np.isin(paint, (FIRE, NOZZLE, FLARE, BAND)) | grille
    height, tone, rim = np.where(plain_, 0, height), np.where(plain_ & ~grille, 1, tone), np.where(plain_, 0, rim)
    smooth_ = np.isin(paint, (METAL,)) | bridge
    height, rim, tone = np.where(smooth_, height * 0.6, height), np.where(smooth_, rim * 0.5, rim), np.where(smooth_, 1 + (tone - 1) * 0.6, tone)

    tone = np.where(winged & deck, tone, 1 + (tone - 1) * np.where(is_deep, 1, 0.72))
    cloud = noise(pos, 0.02) * 0.45 + noise(pos, 0.055) * 0.3 + noise(pos, 0.16) * 0.25
    fleck = noise(pos, 0.8) * 0.6 + noise(pos, 2.1) * 0.4
    trail_ = noise(pos * np.array([1.0, 0.06, 0.6]), 0.42)  # dirt is drawn aft
    BASE = np.array([[0.880, 0.845, 0.812], [0.105, 0.137, 0.262], [0.520, 0.502, 0.485], [0.115, 0.112, 0.112], [0.300, 0.297, 0.292], [0.255, 0.255, 0.262], [0.05, 0.05, 0.055], [0.02, 0.02, 0.02], [0, 0, 0]])
    DYES = np.array([[0, 0, 0], [0.105, 0.137, 0.262], [0.690, 0.660, 0.632], [0.90, 0.90, 0.89], [0.190, 0.192, 0.198]])
    col = BASE[np.clip(paint, 0, 8)]
    # no two plates of one grey: some lean warm, some cold
    lean = noise(np.stack([np.floor(U / 9), np.floor(V / 5), zone * 1.0], -1) * 7.7, 1.0)
    pale = SKIN | (paint == GREY)
    col = np.where(pale[:, None], col * (1 + (lean - 0.5)[:, None] * np.array([0.10, 0.05, -0.02])), col)
    wear = np.clip(cloud * 2.4 - 0.75, 0, 1)
    chipped = np.clip((noise(pos, 0.7) * 0.4 + fleck * 0.6) * 8 - 6.0 + wear * 0.4 + 0.5 * np.clip(rim, 0, 1) * (fleck > 0.56), 0, 1) * 0.7
    painted = (dye > 0) & (dye != 2)
    col = np.where((dye > 0)[:, None], DYES[dye] * (1 - (chipped * painted)[:, None]) + col * (chipped * painted)[:, None], col)
    patch = np.clip((noise(pos, 0.20) * 0.55 + fleck * 0.45) * 5.2 - 2.75, 0, 1) * np.clip(cloud * 2.6 - 0.7, 0.15, 1)
    stain = np.clip((noise(pos + 31, 0.08) * 0.6 + noise(pos + 5, 0.45) * 0.4) * 4.2 - 2.3, 0, 1)
    k = tone * (0.89 + 0.13 * cloud + 0.06 * patch - 0.09 * stain) * (0.92 + 0.16 * trail_) * (0.94 + 0.12 * fleck) * np.where(winged, 1, 0.93 + 0.14 * shade)
    rimlight = 0.5 * rim * (0.14 + 0.40 * np.clip(wear * 0.8 + fleck * 0.8 - 0.2, 0, 1))
    solid_ = np.isin(paint, (PALE, NAVY, GREY, METAL, NOZZLE))
    sharp = np.clip(ridge * 2.2 - 0.35, 0, 1) * solid_ * (0.40 + 0.60 * fleck)
    k = k * (1 + rimlight + 0.34 * sharp)
    grit = np.clip((1 - tight) * 1.3, 0, 1)
    col = col * k[:, None] * (0.48 + 0.52 * occ)[:, None] * (1 - 0.36 * grit)[:, None]
    old = np.clip(noise(pos * np.array([1, 0.05, 0.5]) + 9, 0.26) * 2 - 0.95, 0, 1) * (0.4 + 0.6 * stain)
    col = col * (1 - np.array([0.12, 0.15, 0.18]) * old[:, None])
    # wear in streaks, fore and aft, each beginning at a seam
    streak = np.clip(noise(pos * np.array([1.0, 0.035, 0.5]) + 17, 1.15) * 0.6 + noise(pos * np.array([1.0, 0.05, 0.5]) + 3, 0.5) * 0.4 - 0.52, 0, 1) * 3.2
    streak = np.clip(streak, 0, 1) * (0.5 + 0.5 * np.clip(cloud * 2.2 - 0.6, 0, 1)) * (np.abs(nrm[:, 2]) > 0.6)
    col = col * (1 - np.array([0.30, 0.335, 0.365]) * streak[:, None])
    upright = np.clip(1.25 - 1.5 * np.abs(nrm[:, 2]), 0, 1) * solid_  # a wall can face the sun squarely where a deck only catches it aslant
    col = col * (1 - 0.24 * upright)[:, None]
    foot = (zone == 0) & (Z < -42)  # little light finds the foot's works
    col = col * np.where(foot, np.where(paint == METAL, 2.5, 1.55), 1.0)[:, None]
    near_mouth = np.clip((Y - EY + 11) / 11, 0, 1) * (np.abs(X - EX) < EW + 3) * (Y > 100)  # scorched toward the engines' mouths
    col = col * (1 - 0.5 * near_mouth * (0.5 + 0.5 * trail_) * np.isin(paint, (PALE, GREY, METAL)))[:, None]
    col = col * np.where((nrm[:, 2] < -0.25) & solid_, 1.08, 1.0)[:, None]  # little light reaches below

    under = deck & ~above
    col = col * np.where(under, 1.15, 1.0)[:, None]

    # ---- light: windows, lamps in the works and in the launch slots, and the drives -----------------------------------------------
    WARM = np.array([1.0, 0.92, 0.76])
    glow = np.zeros_like(col)
    mouth = winged & is_deep & (nrm[:, 2] ** 2 < 0.5)
    glow += (lamp * is_deep * ~mouth * 0.55)[:, None] * WARM
    glow += (mouth * ((X / 1.6) % 1 < 0.4) * (np.abs(H_ - np.where((X < 90) & fore, 2.6, 1.0)) < 0.3) * (hash2(np.floor(X / 1.6), zone * 1.0, 3) > 0.62) * 0.45)[:, None] * WARM
    # below, short rows of windows along both edges of a wing, and what they light of the plates beside them
    rim_ = np.minimum(dO - 5.4, dI - 4.2)
    row_, port_ = np.floor(X / 13), np.where(dO < dI, 1.0, 2.0)
    here = under & (X > 14) & (X < 176) & (hash2(row_, zone * 1.0 + 5 * port_, 61) > 0.45)
    in_row = np.abs((X / 13) % 1 - 0.5) * 13
    glow += (here * (in_row < 4.2) * (np.abs(rim_) < 0.42) * (np.abs((X / 1.7) % 1 - 0.5) < 0.32) * 0.95)[:, None] * WARM
    glow += (here * np.exp(-((rim_ / 9.0) ** 2) - (in_row / 6.0) ** 2) * 0.42)[:, None] * col * WARM
    along = np.where(side == 0, Y, X)
    cell, run, rows_ = np.floor(along / 0.95), np.floor(along / 7.5), np.floor(Z / 1.35)
    fu, fv = (along / 0.95) % 1, (Z / 1.35) % 1
    pane = (nrm[:, 2] < 0.8) & (fu > 0.22) & (fu < 0.80) & (fv > 0.24) & (fv < 0.78)
    home = pane & SKIN & (occ > 0.35) & (dye == 0) & (skin0 | (winged & (X < 40))) & (Z > -30)
    lit = home & (rows_ % 6 == 0) & (hash2(run, rows_, 15) > 0.72) & (hash2(cell, rows_, 17) > 0.40)
    a_ = np.arctan2(X, -(Y + 20)) * 9.0  # the bridge's windows run round its nose, in two rows
    view = bridge & (Y < -19) & (((Z > 14.2) & (Z < 15.3)) | ((Z > 16.0) & (Z < 16.8)))
    pane_b = view & ((a_ % 1) > 0.16)
    lit |= pane_b & (hash2(np.floor(a_), np.floor(Z / 1.7), 5) > 0.18)
    col = np.where((winged & is_deep)[:, None], col * 0.55, col)
    col = np.where((view | lit)[:, None], col * 0.25, col)
    glow += lit[:, None] * WARM * (0.45 + 0.55 * hash2(cell, rows_, 6))[:, None]
    BLUE, WHITE = np.array([0.20, 0.46, 1.0]), np.array([0.86, 0.95, 1.0])
    eu, ev = np.abs(X - EX) / EW, np.abs(Z - EZ + 0.2) / EH
    heat = np.clip(1.15 - 0.75 * np.maximum(eu, ev * 1.1) ** 2.4, 0, 1)
    fire = (BLUE * (1 - heat[:, None] ** 1.6) + WHITE * heat[:, None] ** 1.6) * (0.55 + 0.45 * heat[:, None])
    glow = np.where((paint == FIRE)[:, None], fire, glow)
    glow += ((paint == NOZZLE) * np.clip(1.1 - np.maximum(eu, ev), 0, 1) * 0.40)[:, None] * np.array([0.30, 0.58, 1.0])
    halo = np.clip(1 - np.hypot(X - EX, (Z - EZ) * 1.25) / (EH * 2.6), 0, 1)
    glow = np.where((paint == FLARE)[:, None], (halo**1.7 * 0.8)[:, None] * np.array([0.30, 0.56, 1.0]), glow)
    SHINE = np.array([0.58, 0.60, 0.50, 0.12, 0.55, 0.55, 0.60, 0, 0])
    gloss = SHINE[np.clip(paint, 0, 8)] * (0.45 + 0.8 * cloud + 0.55 * patch - 0.35 * stain) * np.clip(tone, 0.5, 1.15) * (1 - 0.6 * grit) * (1 - 0.5 * old) * (1 - 0.35 * streak) * (1 - 0.45 * upright) + 0.35 * rimlight + 0.25 * sharp
    gloss = np.where(np.isin(paint, (FIRE, FLARE)), 0, gloss)
    return col, glow, gloss, height + 0.014 * fleck, SKIN & (dye == 0) & (nrm[:, 2] > 0.6)


# ---- back on the sheet ------------------------------------------------------------------------------------------------------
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
col, glow, gloss, height, bare = painted(pos)
for i, (a, b) in enumerate(((-0.375, -0.125), (0.125, -0.375), (0.375, 0.125), (-0.125, 0.375))):
    more = painted(pos + step[0] * a + step[1] * b)
    if i == 0:
        col, glow, gloss = (v * 0.25 for v in more[:3])
    else:
        col, glow, gloss = (v + m * 0.25 for v, m in zip((col, glow, gloss), more))
hs = sheet(height)[..., 0]
dx = np.where(same, (np.roll(hs, -1, 1) - np.roll(hs, 1, 1)) * 0.5 * PPU, 0).ravel()[at_]
dy = np.where(same, (np.roll(hs, -1, 0) - np.roll(hs, 1, 0)) * 0.5 * PPU, 0).ravel()[at_]
n = np.stack([-dx * 0.9, -dy * 0.9, np.ones_like(dx)], -1)
n /= np.linalg.norm(n, axis=-1, keepdims=True)
round_ = np.where(round_[:, 2:] > 0.2, round_, np.array([0, 0, 1.0]))
n = np.stack([n[:, 0] + round_[:, 0], n[:, 1] + round_[:, 1], n[:, 2] * np.maximum(round_[:, 2], 0.2)], -1)
n = np.where(np.isin(paint, (FIRE, FLARE))[:, None], np.array([0, 0, 1.0]), n)
n /= np.linalg.norm(n, axis=-1, keepdims=True)
say('colour', [round(float(c), 3) for c in col[paint != FLARE].mean(0)], 'on pale', [round(float(c), 3) for c in col[bare].mean(0)])

save_dds(NAME, spread(sheet(np.concatenate([col, np.zeros((len(col), 1))], -1))))
norm_ = sheet(np.concatenate([n * 0.5 + 0.5, gloss[:, None]], -1))
norm_[~full] = (0.5, 0.5, 1, 0)
save_dds(NAME + '_B', spread(norm_), True)
# at half the size: each texel only from what the ship uses of it, or the light of thin pieces frays at their edges
light, use = sheet(glow), full[..., None].astype(np.float32)
half_light, use = coral.halve(light * use), coral.halve(use)
full = use[..., 0] > 0
save_png(NAME + '_L', spread(half_light / np.maximum(use, 1e-3), 3))

# ---- the model file -----------------------------------------------------------------------------------------------------------
BONES = [(n, 0 if i else -1, Matrix.Identity(4)) for i, n in enumerate(('Root', 'Hull', 'Collision', 'Lights'))]
place = lambda name, at, up=1: BONES.append((name, 0, Matrix.Translation(Vector(at) - Vector((0, MIDDLE, 0))) @ (Matrix.Rotation(math.pi, 4, 'Y') if up < 0 else Matrix.Identity(4))))
for name, (x, y, z), up in GUNS:
    place(name + '_R', (x, y, z), up)
    place(name + '_L', (-x, y, z), up)
for key, w, edge_, x in (('FORE', FORE, FORE.out, 126), ('AFT', AFT, AFT.inn, 92)):  # the launch slots: where the squadrons come out
    for s, sx in (('R', 1), ('L', -1)):
        place(f'BAY_{key}_{s}', (sx * x, float(edge_(x)) - 1, w.mid(x)))
place('HP_ENGINES', (0, EY + 1, EZ))
place('HP_SHIELD', (0, 56, 12))


def pieces(faces, sign, lift=0.0):
    """Both sides of the ship; of the patches, those with the emblem (`sign` 1) or without (2), and each side its own."""
    rows, idx = [], []
    for m, own in zip(SIDES, (3, 4)):
        r, i = corners(me, faces & np.isin(only_f, (0, sign, own)), lift)
        r[:, 2] -= np.floor(r[:, 2] / AWAY + 0.5) * AWAY
        r[:, 1] -= MIDDLE
        for c in (0, 3, 8, 11):
            r[:, c:c + 3] = r[:, c:c + 3] @ np.array(m.to_3x3()).T
        idx.append((i if own == 3 else i[:, [0, 2, 1]]) + sum(map(len, rows)))
        rows.append(r)
    return geometry(np.concatenate(rows), np.concatenate(idx), [Matrix.Identity(4)])


gun_f = np.rint(face_values('gun')).astype(int)


def of_a_gun(k, m):
    """The faces marked `k` as they lie in the frame `m`: both sides of the ship have the same shape."""
    r, i = corners(me, gun_f == k)
    back = np.array(m.inverted())
    r[:, :3] = r[:, :3] @ back[:3, :3].T + back[:3, 3]
    for c in (3, 8, 11):
        r[:, c:c + 3] = r[:, c:c + 3] @ back[:3, :3].T
    return geometry(r, i, [Matrix.Identity(4)])


armed = []
for name, k, at, up, breech in TURN:
    stand = Matrix.Translation(at) @ (Matrix.Rotation(math.pi, 4, 'Y') if up < 0 else Matrix.Identity(4))
    house, barrel = of_a_gun(k, stand), of_a_gun(k + 1, stand @ Matrix.Translation(breech))
    for s, sx in (('_R', 1), ('_L', -1)):
        place(name + s + '@0', (sx * at[0], at[1], at[2]), up)
        BONES.append((name + s + '@0B', len(BONES) - 1, Matrix.Translation(breech)))
        armed += [(len(BONES) - 2, 'Turret', house), (len(BONES) - 1, 'Barrels', barrel)]
at_f = np.arange(len(me.polygons))
bright = light.max(-1)
t = uvs().reshape(-1, 3, 2) * (SIZE, -SIZE) + (0, SIZE)
lo_, hi_ = np.floor(t.min(1)).astype(int), np.ceil(t.max(1)).astype(int) + 1
glows = np.array([(bright[b:d, a:c] > 0.03).any() for (a, b), (c, d) in zip(np.clip(lo_, 0, SIZE - 1), hi_)]) | (pf == FLARE)


def hull_shape(bm):
    """What shots and ships run into: the wings, their roots, the hull under them and the engines, without their fittings."""
    def lump(rings):
        vs = [[bm.verts.new(p) for p in r] for r in rings]
        m = len(rings[0])
        for a, b in zip(vs, vs[1:]):
            for i in range(m):
                bm.faces.new((a[i], a[(i + 1) % m], b[(i + 1) % m], b[i]))
        bm.faces.new(vs[0])
        bm.faces.new(list(reversed(vs[-1])))

    for w in (FORE, AFT):
        for sx in (1, -1):
            rows = []
            for x, up, down in ((0, 9.2, -10.2), (44, 8.4, -8.2), (90, 7.3, -5.6), (124, 7.6, -4.1), (158, 8.1, -3.7), (182, 8.4, -3.4), (198.5, 8.5, -3.2)):
                a, b = sorted((float(w.out(x)), float(w.inn(x))))
                rows.append([(sx * x, a, down + 2.5), (sx * x, a, up - 2.5), (sx * x, a + 4, up), (sx * x, b - 4, up), (sx * x, b, up - 2.5), (sx * x, b, down + 2.5), (sx * x, b - 4, down), (sx * x, a + 4, down)])
            lump(rows)
    lump([[(-11, y, z), (-11, y, 6), (11, y, 6), (11, y, z)] for y, z in ((-52, -19), (3, -19))])
    lump([[(-13, y, -4), (-10, y, t_), (10, y, t_), (13, y, -4)] for y, t_ in ((-36, 12), (-24, 20), (-2, 19), (26, 12), (110, 10))])
    lump([around(z, wd, a, b, p, 0.54, 12) for z, wd, a, b, p in ((-1, 15, 2, 99, 6), (-28, 15.4, -2, 84, 5), (-40, 21.6, -27, 68.5, 2.5), (-46, 20, -25, 65, 2.4))])
    for sx in (1, -1):
        lump([[(sx * (EX + u * EW), y, EZ + v * EH) for u, v in ((-1, -1), (-1, 1.1), (1, 1.1), (1, -1))] for y in (104, EY + 1.5)])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)


bm = bmesh.new()
hull_shape(bm)
bmesh.ops.triangulate(bm, faces=bm.faces)
cm = bpy.data.meshes.new('c')
bm.to_mesh(cm)
bm.free()
cm.uv_layers.new(name='uv')
cr, ci = corners(cm, np.ones(len(cm.polygons), bool))
cr[:, 1] -= MIDDLE
shape = geometry(cr, ci, [Matrix.Identity(4)])
skin = material('MeshBumpColorize.fx', [
    ('Emissive', (0.0, 0.0, 0.0, 0.0)), ('Diffuse', (1.0, 1.0, 1.0, 0.0)), ('Specular', (1.0, 1.0, 1.0, 0.0)), ('Shininess', 32.0),
    ('Colorization', (1.0, 1.0, 1.0, 1.0)), ('UVOffset', (0.0, 0.0, 0.0, 0.0)), ('BaseTexture', NAME + '.DDS'), ('NormalTexture', NAME + '_B.DDS')])
lamps = material('MeshAdditive.fx', [('BaseTexture', NAME + '_L.PNG'), ('UVScrollRate', (0.0, 0.0, 0.0, 0.0)), ('Color', (1.0, 1.0, 1.0, 0.0))])
say(len(armed) // 2, 'guns that turn; lit faces on them', int((glows & (gun_f > 0)).sum()))
for file, sign in ((NAME, 1), (NAME + '_PLAIN', 2)):
    meshes = [
        (1, mesh('Hull', pieces((at_f < half_n) & (gun_f == 0), sign), skin)),
        (3, mesh('Lights', pieces(glows & (gun_f == 0), sign, 0.08), lamps)),
        (2, mesh('Collision', shape, material('MeshCollision.fx', [('Color', (0.0, 0.0, 1.0, 0.5))]), True, True)),
        # never drawn: that there is one tells the game the hull may shade itself (model.js), as the mod's ships do
        (1, mesh('Shadow', shape, material('MeshShadowVolume.fx', [('DebugColor', (0.0, 1.0, 1.0, 1.0))]))),
    ]
    meshes += [(b, mesh(n, g, skin)) for b, n, g in armed]
    joins = chunk(0x601, mini(1, struct.pack('<I', len(meshes))) + mini(4, struct.pack('<I', 0)))
    for i, (b, _) in enumerate(meshes):
        joins += chunk(0x602, mini(2, struct.pack('<I', i)) + mini(3, struct.pack('<I', b)))
    data = chunk(0x200, chunk(0x201, struct.pack('<I', len(BONES)) + b'\0' * 124) + b''.join(bone_chunk(n, p, [list(r) for r in m[:3]]) for n, p, m in BONES), True)
    data += b''.join(m for _, m in meshes) + chunk(0x600, joins, True)
    with open(os.path.join(OUT, file + '.ALO'), 'wb') as f:
        f.write(data)
    say(file + '.ALO', len(data) // 1024, 'KB; bones', ' '.join(b[0] for b in BONES[4:]))
