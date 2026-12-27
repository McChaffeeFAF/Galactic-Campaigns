# Galactic War fork (GPL-3.0-or-later): a New Republic star dreadnought, modelled and painted from nothing.
#
#   blender -b --factory-startup -t 6 --python tools/war-art/rebel_dreadnought.py
#
# Writes public/war-art/WAR_REBEL_DREADNOUGHT.ALO (the game's model format, which public/js/alo.js reads) and its textures. No game
# or mod data goes in: the shapes are the numbers below. The bow is at -Y, up is +Z, one unit is one of the game's.
#
# A much larger sister of the Nebula class in the same manner of building: a hard dagger that steps out twice on its way aft, each
# step an open bay of machinery with a hangar's mouth; two decks on it with zigzag edges, a trench of works under each; banks of
# heavy missiles in wells down the middle, a canyon of towers behind them, a stepped bridge well aft, all engines in the stern.
#
# Half the ship (x >= 0) is built, unwrapped and painted, and stands there twice. What it has many of (guns, blocks of the works,
# towers, engines) is a STOCK piece: built and painted once, and set down in many places.
#
# Her guns turn (public/js/game/war/gunturrets.js): bones of their own, with one shape that all of a kind share. Whenever the model was
# built again, run node tools/war-art/turret_clearance.mjs, which works out how far each may turn, and node tools/test-war-turrets.mjs.
#
# SHAPE_ONLY=<folder> renders the bare shape there and stops (SHAPE_VIEWS=<names> only those views); SHIP_OUT=<folder> writes the
# files there; SHEET=<n> a smaller sheet; CHECK=1 only tells what stands on nothing (LOOSE) or in a wall (TIGHT).
#
#   python tools/war-art/rebel_dreadnought.py radar <folder>
#
# makes her mark on the minimap, as cards.py makes the others, from two pictures of the finished model straight from above with the
# bow to the right: radar_rebel_w.png on white, radar_rebel_k.png on black.
import ast, math, os, random, struct, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.dont_write_bytecode = True  # Blender's Python would leave a __pycache__ here

if sys.argv[1:2] == ['radar']:  # needs no Blender
    from pathlib import Path

    import cards
    import numpy as np

    mark = cards.radar(np.rot90(cards.cut(Path(sys.argv[2]), 'radar_rebel')), 1.0)
    mark.save(os.path.join(HERE, '..', '..', 'public', 'war-art', 'WAR_RADAR_REBEL_DREADNOUGHT.PNG'))
    sys.exit()

import bpy, bmesh
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree
import coral
from coral import bone_chunk, chunk, material, meshes_of, mini, save_dds, save_png

NAME = 'WAR_REBEL_DREADNOUGHT'
SIZE = int(os.environ.get('SHEET', 4096))
OUT = coral.OUT
random.seed(1977)
D = math.radians
say = lambda *a: print('SHIP', *a, flush=True)


def borrow(file, *names):
    """Functions of another ship's script by name, without running the script (it would build that ship)."""
    tree = ast.parse(open(os.path.join(HERE, file), encoding='utf-8').read())
    want = [n for n in tree.body if getattr(n, 'name', None) in names]
    assert len(want) == len(names), (file, names)
    exec(compile(ast.Module(want, []), file, 'exec'), globals())


borrow('dark_reaper.py', 'loft', 'box', 'turn', 'tube', 'Sheet', 'plating', 'machinery', 'hash2', 'noise')
borrow('tf_carrier.py', 'ring_way', 'inset')

# what a face is painted as: pale armour, red armour, grey, the works, bare metal, engine metal, a hangar's lit inside, engine fire,
# and the soft light behind an engine (which only shines)
PALE, RED, GREY, DEEP, METAL, NOZZLE, HANGAR, FIRE, FLARE = range(9)
# whose drawing a face follows: the hull's, the two decks', the citadel's, the belly's, the keel's; 0 the rest
REST, HULL, LOWER, UPPER, CITADEL, BELLY, KEEL = range(7)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
half_parts = []
parts = half_parts
FINE = 1.0  # how much of the sheet a part gets for its size
ZONE = REST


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
    for n, v in (('paint', paint), ('shade', random.random()), ('fine', FINE), ('zone', ZONE), ('stock', -1)):
        me.attributes.new(n, 'FLOAT', 'FACE').data.foreach_set('value', [v] * len(me.polygons))
    parts.append(ob)
    return ob


def line(*points):
    """A line of straight pieces through (y, value) points, for numbers and arrays."""
    ys, vs = zip(*points)
    return lambda y: np.interp(y, ys, vs)


# ---- the lines of the hull -----------------------------------------------------------------------------------------------
BOW, STERN = -4262, 3640
WIDE = line((-4262, 0.8), (-1950, 520), (745, 962), (2640, 1345), (2860, 1345), (3230, 1200), (3780, 1000))
RIDGE = line((-4262, 1.2), (-1700, 226), (1000, 370), (2500, 385), (3780, 325))  # heights down the middle and along the edge
EDGE = line((-4262, 0.8), (-3300, 30), (-1900, 64), (1400, 100), (2600, 120), (3780, 160))
LIP = line((-4262, 0), (-3200, 0), (-3190, -26), (-1900, -66), (1400, -100), (2600, -96), (3780, -80))  # the lower shell's upper edge
LOWEDGE = line((-4262, -0.8), (-1900, -100), (1400, -160), (2600, -160), (3230, -185))
BELLY_Z = line((-4262, -1.2), (-1700, -200), (1000, -320), (2000, -335), (3230, -330))
out_at = lambda x, y: np.clip(np.asarray(x) / WIDE(y), 0, 1)
CAP = line((-4262, 0.5), (-3900, 34), (3780, 34))  # half the width of the flat along the hull's spine
hull_z = lambda x, y: EDGE(y) + (RIDGE(y) - EDGE(y)) * (1 - np.clip((np.asarray(x) - CAP(y)) / (WIDE(y) - CAP(y)), 0, 1))
belly_z = lambda x, y: LOWEDGE(y) + (BELLY_Z(y) - LOWEDGE(y)) * (1 - out_at(x, y))
lower_z = lambda x, y: RIDGE(y) + 108 - 0.86 * (RIDGE(y) - EDGE(y)) * out_at(x, y)  # each deck is flatter than the one below
upper_z = lambda x, y: RIDGE(y) + 212 - 0.5 * (RIDGE(y) - EDGE(y)) * out_at(x, y)
citadel_z = lambda x, y: RIDGE(y) + 294 - 0.10 * np.asarray(x)
M = -60  # outlines run on past the middle; the half is cut there

HULL_O = [(M, BOW), (0.8, BOW), (520, -1950), (428, -1850), (556, -1190), (662, -1090), (822, -140), (735, -40), (858, 660), (962, 745), (1345, 2640), (1345, 2860), (1200, 3230), (M, 3230)]
CANYON = [(M, 1730), (262, 1730), (242, 1000), (166, 60), (M, 60)]  # between the decks, down the middle
LOWER_O = [(M, -1900), (66, -1900), (178, -1560), (300, -1400), (346, -900), (590, -590), (664, -130), (576, 60), (640, 560), (930, 1440), (990, 1540), (1060, 2260), (950, 2400), (985, 3230), (900, 3560), (420, 3640), (300, 3500), (M, 3500)]
UPPER_O = [(M, -780), (58, -780), (160, -480), (288, -340), (322, 80), (470, 350), (430, 850), (640, 1460), (770, 1660), (770, 2230), (600, 2350), (545, 2740), (230, 2990), (M, 2990)]
CITADEL_O = [(M, 1760), (150, 1760), (290, 1990), (360, 2090), (360, 2440), (270, 2620), (200, 2720), (M, 2720)]
SECTIONS = (-3500, -2700, -1900, -1200, -520, 160, 840, 1430, 2060, 2560, 3130)  # where the sheet's pieces are cut


def solid(outline, lo, hi, paint, top=6.0, foot=0.0, step=120):
    """A solid with this outline between two surfaces, its upper (and lower) edge cut off."""
    o = [tuple(map(float, p)) for p in outline]
    if ring_way(o) < 0:
        o.reverse()
    lo, hi = (f if callable(f) else (lambda x, y, f=f: f) for f in (lo, hi))
    thin = (lambda y: float(np.clip(WIDE(y) / 70, 0.02, 1))) if min(y for _, y in o) < BOW + 5 else (lambda y: 1.0)  # finer toward the point
    less = lambda d: inset(o, [d * thin(y) for _, y in o])
    rows = [(less(foot), lambda x, y: lo(x, y))] if foot else []
    rows += [(o, lambda x, y: lo(x, y) + foot * thin(y)), (o, lambda x, y: hi(x, y) - top * thin(y)), (less(top), hi)]
    bm = bmesh.new()
    vs = [[bm.verts.new((x, y, k)) for x, y in r] for k, (r, _) in enumerate(rows)]
    n = len(o)
    for a, b in zip(vs, vs[1:]):
        for i in range(n):
            bm.faces.new((a[i], a[(i + 1) % n], b[(i + 1) % n], b[i]))
    bm.faces.new(vs[-1])
    bm.faces.new(list(reversed(vs[0])))
    (x0, x1), (y0, y1) = ((min(p[i] for p in o), max(p[i] for p in o)) for i in (0, 1))
    cuts = [((0, y, 0), (0, 1, 0)) for y in sorted({*np.arange(math.ceil(y0 / step) * step, y1, step), *[s for s in SECTIONS if y0 < s < y1]})]
    cuts += [((x, 0, 0), (1, 0, 0)) for x in range(0, 1400, 120) if x0 < x < x1]
    if y0 < BOW + 5:  # the edges of the flat spine, and the end of the side trench
        cuts += [((34, 0, 0), (1, 0, 0)), ((34, -3900, 0), Vector((362, -33.5, 0)).normalized())] + [((0, y, 0), (0, 1, 0)) for y in (-3900, -3200, -3190)]
    for co, no in cuts:
        bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], dist=1e-2, plane_co=co, plane_no=no)
    for v in bm.verts:
        k = min(int(v.co.z + 1e-4), len(rows) - 2)  # a cut can cross the slant between two rows: such a point lies between them
        low, high = (float(rows[j][1](max(v.co.x, 0), v.co.y)) for j in (k, k + 1))
        v.co.z = low + (high - low) * (v.co.z - k)
    return add(bm, paint, 0, False)


def inside(o, x, y):
    n, hit = len(o), False
    for (x0, y0), (x1, y1) in zip(o, o[1:] + o[:1]):
        if (y0 > y) != (y1 > y) and x < (x1 - x0) * (y - y0) / (y1 - y0) + x0:
            hit = not hit
    return hit


def off_edge(o, x, y):
    """How far from the outline (without the piece along the middle), for numbers and arrays."""
    best = np.full(np.shape(x), 1e9)
    for (x0, y0), (x1, y1) in zip(o, o[1:] + o[:1]):
        if x0 <= 0 and x1 <= 0:
            continue
        dx, dy = x1 - x0, y1 - y0
        t = np.clip(((x - x0) * dx + (y - y0) * dy) / (dx * dx + dy * dy), 0, 1)
        best = np.minimum(best, np.hypot(x - x0 - dx * t, y - y0 - dy * t))
    return best


# ---- the stock ----------------------------------------------------------------------------------------------------------
STOCK, WHERE, ONCE = [], {}, {}  # the pieces; where each stands on this half (and mirrored), and what stands on the middle line


class stock:
    """`with stock(name):` builds one; its foot is at z = 0."""

    def __init__(self, name):
        self.name = name

    def __enter__(self):
        global parts, ZONE
        self.was, self.parts, ZONE = ZONE, [], REST
        parts = self.parts

    def __exit__(self, *_):
        global parts, ZONE
        STOCK.append((self.name, self.parts))
        WHERE[self.name], ONCE[self.name] = [], []
        parts, ZONE = half_parts, self.was


def block(c, s, paint, bevel=0.0, taper=1.0):
    """A box without its underside: c is the middle of its foot."""
    ob = box((c[0], c[1], c[2] + s[2] / 2), s, paint, None, bevel, taper)
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.normal.z < -0.9], context='FACES')
    bm.to_mesh(ob.data)
    bm.free()
    return ob


def shelf(c, s, paint):
    """A box on a wall, without the side it is fixed by."""
    ob = box(c, s, paint)
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.normal.x < -0.9], context='FACES')
    bm.to_mesh(ob.data)
    bm.free()
    return ob


q = random.Random(7)
tones = lambda *w: q.choices((PALE, GREY, METAL, DEEP), w)[0]
WORKS, TOWERS, TILES = 9, 12, 7
# a length of the works in a trench: x out of the wall, 130 along y, 60 high
for i in range(WORKS):
    with stock(f'works{i}'):
        FINE = 1.6
        y, tall = -65, q.uniform(32, 42)
        shelf((9, y + 5, 26), (18, 10, 52), GREY)  # a pier, then broad housings much of a height
        y += 11
        while y < 60:
            w = q.uniform(26, 62)
            w = 65 - y if y + w > 46 else w
            h, d = tall + q.uniform(-9, 5), q.uniform(10, 21)
            shelf((d / 2, y + w / 2, 5 + h / 2), (d, w - 1.5, h), tones(2, 9, 3, 0))
            if q.random() < 0.7:
                shelf((d + 3, y + w * q.uniform(0.35, 0.65), q.uniform(14, 30)), (7, w * q.uniform(0.3, 0.7), q.uniform(5, 12)), tones(2, 5, 3, 1))
            y += w
        shelf((13, 0, 53), (26, 131, 7), GREY)  # a duct along the top, and a pipe
        shelf((9, 0, q.uniform(6, 10)), (17, 131, 4), METAL)
# a block of the canyon's city, 120 square: split into a few buildings of very different size
def lots(x0, y0, x1, y1, n):
    if n < 2:
        return [(x0, y0, x1, y1)]
    k, cutat = n // 2, q.uniform(0.32, 0.68)
    if (x1 - x0) > (y1 - y0) * q.uniform(0.7, 1.4):
        m = x0 + (x1 - x0) * cutat
        return lots(x0, y0, m, y1, k) + lots(m, y0, x1, y1, n - k)
    m = y0 + (y1 - y0) * cutat
    return lots(x0, y0, x1, m, k) + lots(x0, m, x1, y1, n - k)


for i in range(TOWERS):
    with stock(f'tower{i}'):
        FINE = 1.35
        block((0, 0, 0), (120, 120, 6), METAL)
        for n, (x0, y0, x1, y1) in enumerate(lots(-58, -60, 58, 60, (2, 6, 4, 3, 7, 5)[i % 6])):
            w, l = x1 - x0 - 5, y1 - y0 - 5
            h = q.uniform(20, 46) if w * l > 2500 else q.uniform(14, 82)
            a, b = (x0 + x1) / 2, (y0 + y1) / 2
            block((a, b, 4), (w, l, h), tones(3, 7, 3, 0), 0, q.choice((1, 1, 0.92)))
            if n < 5:
                block((a + w * q.uniform(-0.15, 0.15), b + l * q.uniform(-0.15, 0.15), 4 + h), (w * q.uniform(0.3, 0.6), l * q.uniform(0.3, 0.7), q.uniform(4, 12)), tones(3, 5, 2, 0))
# small plates laid on the armour
PLATES = ((16, 40, 4), (28, 44, 3), (12, 62, 4), (36, 24, 4), (20, 30, 5), (48, 76, 3), (9, 30, 6))
for i, (w, l, h) in enumerate(PLATES):
    with stock(f'tile{i}'):
        FINE = 1.3
        block((0, 0, -3), (w, l, h + 3), GREY if i == 6 else PALE)
        if i in (1, 5):
            block((w * 0.12, -l * 0.15, h), (w * 0.4, l * 0.4, 3), GREY)


def barrels(xs, y, z, r, length, seg=8, rise=0.0, paint=METAL):
    for x in xs:
        turn([(r * 1.9, 0), (r * 1.9, length * 0.22), (r * 1.25, length * 0.25), (r, length * 0.55), (r, length * 0.9), (r * 1.35, length * 0.905), (r * 1.35, length), (r * 0.7, length), (0, length * 0.97)], (x, y, z), (0, -1, rise), paint, seg)


def house(rows, paint, bevel=2.0):
    """A turret's armour: sections across it (y, half width at the foot, and at the top, foot, top)."""
    return loft([[(-a, y, z0), (a, y, z0), (a, y, z0 + (z1 - z0) * 0.45), (b, y, z1), (-b, y, z1), (-a, y, z0 + (z1 - z0) * 0.45)] for y, a, b, z0, z1 in rows], paint, bevel)


def low_gun(r, k, long_, fat, paint=PALE):
    """A low turret: a flat twelve-sided base let into the deck, a faceted wedge of armour, two short thick barrels in their mantlets."""
    turn([(r, -34), (r, 5), (r - 5, 9), (0, 9)], (0, 0, 0), (0, 0, 1), GREY, 12)
    house([(-50 * k, 25 * k, 19 * k, 10, 9 + 10 * k), (-30 * k, 45 * k, 29 * k, 8, 9 + 21 * k), (16 * k, 50 * k, 36 * k, 8, 9 + 27 * k), (46 * k, 42 * k, 32 * k, 8, 9 + 25 * k), (56 * k, 34 * k, 26 * k, 12, 9 + 19 * k)], paint, 0)
    box((0, 14 * k, 9 + 27 * k), (34 * k, 40 * k, 6 * k), GREY)
    box((0, 62 * k, 9 + 11 * k), (46 * k, 14 * k, 14 * k), METAL)
    for s in (-1, 1):
        box((s * 46 * k, 14 * k, 9 + 10 * k), (12 * k, 40 * k, 11 * k), GREY)
        box((s * 17 * k, -48 * k, 9 + 11 * k), (19 * k, 24 * k, 14 * k), GREY)
        turn([(fat * 1.35, 0), (fat * 1.35, long_ * 0.34), (fat, long_ * 0.38), (fat, long_ * 0.84), (fat * 1.25, long_ * 0.86), (fat * 1.25, long_), (fat * 0.7, long_), (0, long_ * 0.93)], (s * 17 * k, -58 * k, 9 + 11 * k), (0, -1, 0.04), METAL, 8)


with stock('silo'):  # a heavy missile battery, raised out of the deck between its open doors: eight cells, the missiles' heads out of them
    FINE = 1.5
    LEAN = Matrix.Rotation(D(24), 3, 'X')  # its face looks up and ahead
    block((0, 4, -6), (124, 104, 11), GREY, 0, 0.97)
    loft([[(-50, y, 0), (50, y, 0), (50, y, h * 0.55), (43, y, h), (-43, y, h), (-50, y, h * 0.55)] for y, h in ((-43, 9), (-37, 15), (37, 48), (48, 45), (54, 24))], PALE, 1.5)
    face = lambda x, v, up=0.0: Vector((x, 0, 31.5)) + LEAN @ Vector((0, v, up))
    for s in (-1, 1):  # its doors, folded out to either side
        r = Matrix.Rotation(s * D(38), 3, 'Y')
        box(Vector((s * 64, 4, 17)), (5, 84, 32), PALE, r)
        box(Vector((s * 66.5, 4, 18)), (4, 60, 14), RED, r)
        for y in (-24, 32):
            box((s * 54, y, 9), (12, 9, 8), METAL)
    for x in (-31, -10.4, 10.4, 31):
        for v in (-17, 17):
            box(face(x, v, 1.2), (17.5, 28, 6), GREY, LEAN)
            box(face(x, v, 2.6), (14, 23.5, 4.4), DEEP, LEAN)
            turn([(5.8, 0), (5.8, 7), (5.2, 9)], face(x, v, 3), LEAN @ Vector((0, 0, 1)), PALE, 10)
            turn([(5.2, 9), (3.6, 14.5), (1.6, 18), (0, 19)], face(x, v, 3), LEAN @ Vector((0, 0, 1)), RED, 10)
    box(Vector((0, 51, 30)), (56, 12, 22), GREY)
    for x in (-18, 0, 18):
        box(Vector((x, 57, 30)), (10, 4, 16), METAL)
with stock('gun'):  # a turbolaser turret for the shoulders and the decks
    FINE = 1.5
    low_gun(40, 0.72, 46, 4.6)
with stock('ion'):  # an ion cannon: one short fat barrel with rings, in a squared housing
    FINE = 1.7
    turn([(44, -34), (44, 5), (39, 9), (0, 9)], (0, 0, 0), (0, 0, 1), GREY, 12)
    house([(-30, 24, 18, 9, 24), (-10, 34, 24, 8, 36), (28, 34, 26, 8, 36), (42, 24, 18, 10, 26)], PALE, 0)
    box((0, 12, 36), (24, 28, 6), GREY)
    turn([(15, 0), (15, 14), (10, 17), (10, 30), (14, 32), (14, 39), (10, 41), (10, 50), (13, 52), (13, 60), (7, 60), (0, 54)], (0, -26, 22), (0, -1, 0), METAL, 10)
with stock('battery'):  # a small twin gun; they stand in rows
    FINE = 1.6
    block((0, 2, -4), (34, 38, 9), PALE, 0, 0.9)
    block((0, 3, 5), (25, 28, 13), PALE, 0, 0.72)
    for x in (-5, 5):
        box((x, -20, 13), (4.8, 24, 4.8), METAL)
with stock('tubes'):  # missile tubes: a sloped box with eight mouths
    FINE = 1.7
    loft([[(-34, y, -6), (34, y, -6), (34, y, h), (-34, y, h)] for y, h in ((-34, 12), (-22, 32), (44, 36), (58, 8))], PALE, 2)
    for x in (-23, -8, 8, 23):
        for n in range(2):
            box((x, -31.5 + n * 5.4, 11 + n * 9.6), (11, 7, 7), DEEP)
    box((0, 26, 36), (40, 24, 5), RED)
with stock('hangar'):  # a mouth in a frame: x out of the wall, y along it, its middle at the height of its foot
    FINE = 1.5
    ring = lambda x, w, h, c=22: [(x, a, b) for a, b in ((-w + c, -h), (w - c, -h), (w, -h + c), (w, h - c), (w - c, h), (-w + c, h), (-w, h - c), (-w, -h + c))]
    bm = bmesh.new()
    rows = [[bm.verts.new(p) for p in r] for r in (ring(-40, 136, 60), ring(52, 136, 60), ring(60, 128, 52), ring(60, 108, 38, 14), ring(-20, 104, 35, 12))]
    for a, b in zip(rows, rows[1:]):
        for i in range(8):
            bm.faces.new((a[i], a[(i + 1) % 8], b[(i + 1) % 8], b[i]))
    bm.normal_update()
    if [f for f in bm.faces if f.calc_center_median().z > 55][0].normal.z < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
    add(bm, PALE, 0, False)
    box((-20, 0, 0), (8, 214, 76), HANGAR)
    for s in (-1, 1):
        box((62, s * 118, 0), (14, 12, 60), GREY, None, 2)
        box((20, s * 150, -6), (62, 34, 84), GREY, None, 5)
    for y in (-60, 0, 60):  # what holds its roof, and what stands in it
        box((14, y, 33), (72, 5, 6), METAL)
    box((58, 0, 56), (22, 150, 9), GREY, None, 2)
    box((10, -36, -31), (26, 34, 10), GREY)
    box((2, 44, -30), (20, 26, 14), METAL)
with stock('vents'):  # three ribs over an edge
    FINE = 1.3
    block((0, 0, -5), (70, 92, 8), GREY, 0, 0.94)
    for y in (-28, 0, 28):
        loft([[(-28, y + a, 0), (14, y + a, 0), (30, y + a, 5), (20, y + a, 13), (-14, y + a, 13)] for a in (-8, 8)], PALE)
with stock('nozzle'):  # an engine's mouth, 100 its radius: along y; its fire lies deep inside, behind a cross of vanes
    FINE = 1.3
    turn([(86, -150), (92, -140), (92, -108), (100, -90), (104, -20), (100, 44), (94, 50), (88, 46), (82, 0), (72, -52), (71, -84)], (0, 0, 0), (0, 1, 0), NOZZLE, 26)
    for i in range(12):  # slats round it
        a = 2 * math.pi * i / 12
        r = Matrix.Rotation(a, 3, 'Y')
        box(r @ Vector((0, -28, 103)), (24, 100, 8), GREY if i % 2 else METAL, r)
    bm = bmesh.new()  # one flat face: a dish of many would show its edges in the light laid over it
    bm.faces.new([bm.verts.new((74 * math.sin(a), -80, 74 * math.cos(a))) for a in (2 * math.pi * i / 26 for i in range(26))])
    bm.normal_update()
    if [f.normal.y for f in bm.faces][0] < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
    add(bm, FIRE, 0, False)
    turn([(20, -80), (17, -36), (9, -22), (0, -18)], (0, 0, 0), (0, 1, 0), NOZZLE, 12)
    for i in range(8):
        r = Matrix.Rotation(2 * math.pi * (i + 0.5) / 8, 3, 'Y')
        box(r @ Vector((0, -44, 47)), (3.5, 14, 66), NOZZLE, r)
    bm = bmesh.new()
    vs = [bm.verts.new((210 * math.cos(a), 56, 210 * math.sin(a))) for a in (2 * math.pi * i / 20 for i in range(20))]
    bm.faces.new(vs)
    bm.normal_update()
    if [f.normal.y for f in bm.faces][0] < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
    FINE = 0.4
    add(bm, FLARE, 0, False)
with stock('port'):  # a round port let into a wall: a thin frame, a red ring, and a dark bore behind it: along x
    FINE = 2.4
    turn([(18, -1), (18, 3), (15.8, 3.6)], (0, 0, 0), (1, 0, 0), PALE, 14)
    turn([(15.8, 3.6), (14.5, 5), (10.8, 5), (9.4, 1.2)], (0, 0, 0), (1, 0, 0), RED, 14)
    turn([(9.4, 1.2), (0, 1.2)], (0, 0, 0), (1, 0, 0), GREY, 14)
with stock('strake'):  # a raised plate on a wall: along y
    FINE = 2.4
    shelf((0, 0, 0), (5, 84, 13), PALE)
with stock('dish'):  # a tractor beam's emitter
    FINE = 1.3
    turn([(40, -8), (40, 8), (32, 14), (30, 10), (12, 2), (0, 2)], (0, 0, 0), (0, 0, 1), GREY, 18)
    turn([(8, 0), (6, 22), (0, 26)], (0, 0, 0), (0, 0, 1), METAL, 10)
FINE = 1.0
say('stock', ' '.join(n for n, _ in STOCK))


def put(name, at, z=(0, 0, 1), spin=0.0, size=(1, 1, 1), middle=False):
    """Sets a piece down: its foot at `at`, its own z along `z`, turned about that."""
    n = Vector(z).normalized()
    y = Vector((0, 1, 0)) - n * n.y
    y.normalize()
    m = Matrix((y.cross(n), y, n)).transposed().to_4x4()
    size = (size,) * 3 if isinstance(size, (int, float)) else size
    m = Matrix.Translation(at) @ m @ Matrix.Rotation(spin, 4, 'Z') @ Matrix.Diagonal((*size, 1))
    (ONCE if middle else WHERE)[name].append(m)
    return m


def on(f, x, y, lift=0.0):
    """The place on a surface, and which way is up there."""
    e = 5.0
    gx, gy = float(f(x + e, y) - f(max(x - e, 0), y)) / (e + min(x, e)), float(f(x, y + e) - f(x, y - e)) / (2 * e)
    n = Vector((-gx, -gy, 1)).normalized()
    if f is belly_z:
        n = -n
    return Vector((x, y, float(f(x, y)))) + n * lift, n


r = random.Random(11)


def trench(outline, z0, z1, wide=1.0, open_=False, canyon=False, high=78):
    """The works along a wall: a length of them after the other, all the way round but not across the middle."""
    o = list(outline)
    if ring_way(o) < 0 and not open_:
        o.reverse()
    last = None
    for (x0, y0), (x1, y1) in zip(o, o[1:] + ([] if open_ else o[:1])):
        if x0 <= 0 and x1 <= 0:
            continue
        if x0 < 0:
            x0, y0 = 0, y0 + (y1 - y0) * -x0 / (x1 - x0)
        if x1 < 0:
            x1, y1 = 0, y1 + (y0 - y1) * -x1 / (x0 - x1)
        if canyon and max(x0, x1) < 290 and min(y0, y1) > 0 and max(y0, y1) < 1800:
            continue  # the canyon's floor hides these
        t = Vector((x1 - x0, y1 - y0, 0))
        out = Vector((t.y, -t.x, 0)).normalized()
        n = max(1, round(t.length / 160))
        for i in range(n):
            p = Vector((x0, y0, 0)) + t * (i + 0.5) / n
            a, b = float(z0(p.x, p.y) if callable(z0) else z0), float(z1(p.x, p.y) if callable(z1) else z1)
            m = Matrix((out, Vector((0, 0, 1)).cross(out), Vector((0, 0, 1)))).transposed().to_4x4()
            if b - a < 20:
                continue  # toward the point the two shells meet
            rows = max(1, round((b - a) / high))
            for j in range(rows):
                k = r.choice([k for k in range(WORKS) if k != last])
                last = k
                WHERE[f'works{k}'].append(Matrix.Translation((p.x, p.y, a + (b - a) * j / rows)) @ m @ Matrix.Diagonal((wide, t.length / n / 130, (b - a) / rows / 60, 1)))


# ---- the hull: an upper and a lower shell, and the works between them ------------------------------------------------------------
def drawn_in(o, most):
    """An outline drawn in, less where the ship is narrow."""
    way = ring_way(o) > 0
    p = o if way else o[::-1]
    p = inset(p, [0.0 if x <= 0 else min(most, 0.35 * float(WIDE(y))) for x, y in p])
    return p if way else p[::-1]


ZONE, FINE = HULL, 1.3
solid(HULL_O, 0, hull_z, PALE, 9)
BOTTOM_O = HULL_O[:2] + [(float(WIDE(-3190)), -3190)] + [p for p in HULL_O[2:] if p[1] < 2900] + [(1215, 3150), (M, 3150)]
ZONE, FINE = BELLY, 0.75
solid(drawn_in(BOTTOM_O, 14), belly_z, lambda x, y: LIP(y), PALE, 5, 10)
ZONE, FINE = REST, 0.5
core = drawn_in(BOTTOM_O, 58)
slim = lambda y: 4 * float(np.clip(WIDE(y) / 120, 0.05, 1))  # it must stay inside the armour to the very point
solid(core, lambda x, y: LIP(y) - slim(y), lambda x, y: slim(y), DEEP, 1)
trench(core, lambda x, y: LIP(y), 2, 1.0)
FINE = 1.0
# the stern: a wall of works from side to side, which the engines come out of
solid([(M, 3130), (1150, 3130), (1130, 3246), (M, 3246)], lambda x, y: belly_z(x, y) + 26, lambda x, y: hull_z(x, min(y, 3230)) - 50, METAL, 1)
trench([(1150, 3136), (1130, 3246), (M, 3246)], lambda x, y: belly_z(x, y) + 28, lambda x, y: hull_z(x, y) - 52, 1.3, True, high=120)
FINE = 1.0

# the two open bays each side: a hangar's mouth ahead, the works two deep astern of it
BAYS = ((-1850, -1190, 428, 556), (-40, 660, 735, 858))
for y0, y1, x0, x1 in BAYS:
    t = Vector((x1 - x0, y1 - y0, 0)).normalized()
    out = Vector((t.y, -t.x, 0))
    a = math.atan2(out.y, out.x)
    at = lambda y, d, z: Vector((x0 + (x1 - x0) * (y - y0) / (y1 - y0), y, z)) + out * d
    WHERE['hangar'].append(Matrix.Translation(at(y0 + 170, 24, -16)) @ Matrix.Rotation(a, 4, 'Z'))
    n = round((y1 - y0 - 330) / 131)
    each = (y1 - y0 - 330) / n
    for j in range(n):
        y = y0 + 328 + each * (j + 0.5)
        for z, h, d in ((-99, 1.33, 6), (-19, 1.32, 16)):
            WHERE[f'works{r.randrange(WORKS)}'].append(Matrix.Translation(at(y, d, z)) @ Matrix.Rotation(a, 4, 'Z') @ Matrix.Diagonal((1.7, each / 131 * 1.02, h, 1)))
    loft([[at(y, d, z) for d, z in ((-30, -100), (22, -100), (22, 60), (-30, 60))] for y in (y0 + 330, y1 - 4)], DEEP)
# blocks of red wrap the shoulders' edge
for y0, y1 in ((1590, 1750), (2030, 2190)):
    a, b = float(WIDE(y0)), float(WIDE(y1))
    solid([(a - 112, y0), (a + 9, y0), (b + 9, y1), (b - 100, y1)], -34, lambda x, y: hull_z(x, y) + 9, RED, 9, 12)

# ---- the decks ------------------------------------------------------------------------------------------------------------
def deck(zone, outline, floor, top, thick, back, wide=1.0):
    """A thick plate that stands on a wall set back from its edge, with the works along the wall."""
    global ZONE, FINE
    ZONE, FINE = zone, 1.0
    solid(outline, lambda x, y: top(x, y) - thick, top, PALE, 8)
    ZONE, FINE = REST, 0.5
    o = outline if ring_way(outline) > 0 else outline[::-1]
    wall = inset(o, [0.0 if x <= 0 else back for x, y in o])
    solid(wall, floor, lambda x, y: top(x, y) - thick + 3, DEEP, 1)
    trench(wall, floor, lambda x, y: top(x, y) - thick, wide, False, zone == LOWER)
    FINE = 1.0


with_canyon = lambda o, c: o + c
deck(LOWER, with_canyon(LOWER_O, [(M, 1700), *[(x - 14, y) for x, y in CANYON[1:4]], (M, 74)]), lambda x, y: hull_z(x, y) - 6, lower_z, 50, 34)
deck(UPPER, with_canyon(UPPER_O, CANYON), lambda x, y: lower_z(x, y) - 6, upper_z, 52, 34)
deck(CITADEL, CITADEL_O, lambda x, y: upper_z(x, y) - 6, citadel_z, 46, 28, 0.9)

# ---- the canyon: towers down the middle, highest toward the bridge -------------------------------------------------------------
canyon_z = lambda x, y: RIDGE(y) + 92 - 0.4 * np.asarray(x)
ZONE, FINE = REST, 0.5
solid([(M, 40), (190, 40), (280, 1740), (M, 1740)], hull_z, lambda x, y: canyon_z(x, y) + 2, METAL, 1)
ZONE, FINE = REST, 1.1
for y0, y1, w, h in ((330, 560, 44, 118), (800, 900, 70, 104), (1130, 1400, 50, 146)):  # great housings among them
    solid([(M, y0), (w * 0.6, y0), (w, y0 + 40), (w, y1), (M, y1)], canyon_z, lambda x, y: canyon_z(0, y) + h, PALE, 8)
    solid([(M, y0 + 60), (w * 0.45, y0 + 60), (w * 0.45, y1 - 30), (M, y1 - 30)], canyon_z, lambda x, y: canyon_z(0, y) + h + 16, RED if y0 == 800 else GREY, 5)
FINE = 1.0
y, n = 122, 0
while y < 1700:
    tall = float(np.interp(y, (60, 500, 1100, 1500, 1700), (0.9, 1.05, 1.15, 1.3, 1.1)))
    room = float(np.interp(y, (60, 1000, 1730), (166, 242, 262)))
    k = r.choice((2, 5, 8, 11)) if n % 2 else r.randrange(TOWERS)
    ONCE[f'tower{k}'].append(Matrix.Translation((0, y, canyon_z(0, y))) @ Matrix.Rotation(math.pi * r.randrange(2), 4, 'Z') @ Matrix.Diagonal((1, 1, tall * r.uniform(1.0, 1.25), 1)))
    for i in range(1, 3):
        if 120 * i - 60 < room:
            k = r.randrange(TOWERS)
            WHERE[f'tower{k}'].append(Matrix.Translation((120 * i, y + (0, 34, 0)[i], canyon_z(120 * i, y) - 10)) @ Matrix.Rotation(math.pi * r.randrange(2), 4, 'Z') @ Matrix.Diagonal((1, 1, tall * r.uniform(0.7, 1.0), 1)))
    y, n = y + 121, n + 1
for x, y0, y1, h in ((58, 180, 760, 62), (72, 180, 760, 54), (64, 960, 1620, 70), (132, 420, 1080, 48), (178, 1180, 1700, 58)):  # long pipes through it
    tube((x, y0, float(canyon_z(x, y0)) + h), (x + (y1 - y0) * 0.02, y1, float(canyon_z(x, y1)) + h), 5.5, GREY if h > 55 else METAL, 6)
for y, w in ((270, 26), (700, 58), (1500, 34)):  # and bridges across it
    x = float(np.interp(y, (60, 1000, 1730), (166, 242, 262)))
    z = float(canyon_z(0, y)) + 84
    box((x / 2 - 10, y, z), (x + 60, w, 16), PALE if w > 50 else GREY, None, 3)
    box((x / 2 - 10, y, z + 10), (x + 40, w * 0.4, 8), GREY)
for y0, y1, f in ((-880, -820, lower_z), (-2010, -1920, hull_z)):  # and a little of it at the foot of the next deck
    for y in np.arange(y0, y1, 92):
        ONCE[f'tower{r.randrange(TOWERS)}'].append(Matrix.Translation((0, y, f(0, y) - 4)) @ Matrix.Diagonal((0.9, 0.75, 0.42, 1)))

# ---- the bridge: terraces, a neck that leans back, and a wide flat command deck with a point forward ----------------------------------
ZONE, FINE = CITADEL, 1.2
top = lambda y: float(citadel_z(0, y))
FOOT = top(2400)
HEAD = FOOT + 118  # where the command deck begins
SMALL = 0.5  # the head's own drawing is made at twice its size
about = lambda pts, k: [(x if x < 0 else x * k, 2390 + (y - 2390) * k) for x, y in pts]
solid([(M, 1960), (60, 1960), (140, 2080), (190, 2160), (190, 2540), (140, 2610), (M, 2610)], lambda x, y: citadel_z(x, y) - 8, FOOT + 24, PALE, 5)
ZONE, FINE = REST, 0.6
tier = about([(M, 2075), (118, 2075), (188, 2165), (188, 2545), (128, 2600), (M, 2600)], 0.62)
solid(tier, FOOT + 20, FOOT + 48, DEEP, 1)
trench(tier, FOOT + 23, FOOT + 46, 0.45)
ZONE, FINE = CITADEL, 1.8
solid(about([(M, 2040), (126, 2040), (206, 2145), (206, 2562), (140, 2622), (M, 2622)], 0.62), FOOT + 46, FOOT + 62, PALE, 4)
loft([[(-8, a, FOOT + h), (w * 0.7, a, FOOT + h), (w, a + 20, FOOT + h), (w, b, FOOT + h), (-8, b, FOOT + h)] for h, w, a, b in ((58, 54, 2296, 2484), (121, 37, 2358, 2456))], PALE, 0)
solid(about([(M, 2300), (134, 2300), (152, 2330), (152, 2540), (134, 2566), (M, 2566)], 0.52), FOOT + 58, FOOT + 76, GREY, 3)
for y in (2368, 2403, 2438):  # ribs up the neck
    loft([[(x0 - 8, y + a, FOOT + h), (x0 + 4, y + a, FOOT + h), (x0 + 4, y + a + 11, FOOT + h), (x0 - 8, y + a + 11, FOOT + h)] for h, x0, a in ((72, 51, 0), (119, 38, -3))], GREY, 0)
PLAN = about([(M, 2205), (34, 2205), (226, 2318), (246, 2356), (246, 2436), (150, 2496), (M, 2496)], SMALL)
layer = lambda *rows: loft([[(x, y, HEAD + h * SMALL) for x, y in inset(PLAN, [d * SMALL] * len(PLAN))] for d, h in rows], PALE, 0)
FINE = 3.2
layer((44, 0), (0, 24), (0, 33), (3, 35))
FINE = 6.0
layer((6, 34), (13, 52))  # the band its windows are in
FINE = 3.2
layer((7, 51), (6, 53), (8, 60), (34, 70), (36, 70.2))
solid(about([(M, 2278), (30, 2278), (92, 2330), (92, 2440), (60, 2466), (M, 2466)], SMALL), HEAD + 35, HEAD + 44, PALE, 2.5)
box((0, 2395, HEAD + 48), (37, 43, 10), GREY, None, 1.5)
tube((0, 2400, HEAD + 50), (0, 2400, HEAD + 79), 1.6, METAL, 6, 0.8)
box((0, 2400, HEAD + 67), (27, 3, 2), METAL)
GLOBE = Vector((84, 2395, HEAD + 55))
turn([(9, 34), (7, 42), (6, 47), (0, 47)], (GLOBE.x, GLOBE.y, HEAD), (0, 0, 1), GREY, 8)
turn([(0, -11)] + [(11 * math.cos(D(a)), 11 * math.sin(D(a))) for a in (-60, -30, 0, 30, 60)] + [(0, 11)], GLOBE, (0, 0, 1), PALE, 10)
ZONE, FINE = REST, 1.0

# ---- large things on the decks -----------------------------------------------------------------------------------------------
PORTS = []
for (x0, y0), (x1, y1), f, n, u, size in (  # round ports in red rings along the edges of the decks, in short rows
        ((640, 1460), (770, 1660), upper_z, 3, 0.5, 0.9), ((770, 1660), (770, 2230), upper_z, 4, 0.5, 0.9), ((430, 850), (640, 1460), upper_z, 3, 0.35, 0.9), ((990, 1540), (1060, 2260), lower_z, 4, 0.86, 0.9),
        ((640, 560), (930, 1440), lower_z, 3, 0.2, 0.9), ((360, 2090), (360, 2440), citadel_z, 4, 0.5, 0.85), ((346, -900), (590, -590), lower_z, 3, 0.55, 0.85)):
    t = Vector((x1 - x0, y1 - y0, 0))
    a = math.atan2(-t.x, t.y)
    for i in range(n):
        p = Vector((x0, y0, 0)) + t * u + t.normalized() * (i - (n - 1) / 2) * 46 * size
        PORTS.append((p.x, p.y))
        WHERE['port'].append(Matrix.Translation((p.x, p.y, float(f(p.x, p.y)) - 28)) @ Matrix.Rotation(a, 4, 'Z') @ Matrix.Scale(size, 4))

t = Vector((520 - 0.8, -1950 - BOW, 0)).normalized()
a = math.atan2(-t.x, t.y)
some = random.Random(5)
for k, y in enumerate(np.arange(-2990, -1990, 104)):  # raised plates along the side of the bow, on both shells, of many lengths
    x, long_ = float(WIDE(y)), some.choice((0.45, 0.6, 0.8, 1.0, 1.15))
    room = float(EDGE(y)) - 33  # the blank strip under the windows
    if room > 9:
        WHERE['strake'].append(Matrix.Translation((x, y, room / 2 + 0.5)) @ Matrix.Rotation(a, 4, 'Z') @ Matrix.Diagonal((1, long_, min(1, (room - 3) / 13), 1)))
    long_ = some.choice((0.45, 0.6, 0.8, 1.0, 1.15))
    WHERE['strake'].append(Matrix.Translation((x - 14 / t.y, y + 52, float(LIP(y) + LOWEDGE(y)) / 2 + 1)) @ Matrix.Rotation(a, 4, 'Z') @ Matrix.Diagonal((1, long_, 0.95, 1)))

KEEP = []  # where no small plates go: x, y, how far
SLABS = []  # the raised blocks no gun may run into


def on_deck(outline, f, h, paint=PALE, bevel=6, zone=REST, fine=1.0):
    """A raised block with this outline, level with the deck under it."""
    global ZONE, FINE
    ZONE, FINE = zone, fine
    solid(outline, lambda x, y: f(x, y) - 5, lambda x, y: f(x, y) + h, paint, min(bevel, h * 0.8))
    xs, ys = zip(*outline)
    KEEP.append((min(xs), max(xs), min(ys), max(ys)))
    if h > 10 and len(outline) > 4 or h > 17:
        SLABS.append((outline, f))
    ZONE, FINE = REST, 1.0


PANEL = [(800, 1690), (948, 1790), (985, 2065), (800, 2150)]  # the red panels on the shoulders: paint, flush with the deck
KEEP.append((790, 1000, 1680, 2160))
on_deck([(300, 3080), (560, 2860), (610, 2860), (590, 3180), (420, 3340), (300, 3340)], lower_z, 18)
on_deck([(360, 3110), (540, 2960), (530, 3130), (400, 3270), (360, 3270)], lambda x, y: lower_z(x, y) + 18, 16, GREY)
on_deck([(500, 1700), (700, 1760), (700, 2140), (500, 2200)], upper_z, 24)  # housings each side of the citadel
on_deck([(540, 1800), (660, 1830), (660, 2060), (540, 2090)], lambda x, y: upper_z(x, y) + 24, 20, GREY)
on_deck([(318, 520), (392, 560), (372, 840), (430, 1200), (330, 1200), (300, 900)], upper_z, 22)
on_deck([(330, 1290), (470, 1290), (560, 1560), (340, 1560)], upper_z, 30)
on_deck([(410, -180), (590, -180), (575, -60), (520, 10), (410, 10)], lower_z, 18)
on_deck([(520, 210), (560, 210), (590, 520), (540, 520)], lower_z, 26, GREY)
on_deck([(690, 1310), (845, 1310), (880, 1400), (780, 1420), (690, 1400)], lower_z, 20)
on_deck([(700, 2620), (800, 2560), (790, 3180), (690, 3200)], lower_z, 20)
on_deck([(440, 3400), (820, 3360), (800, 3480), (460, 3560)], lower_z, 14)
on_deck([(M, 2960), (110, 2960), (110, 3380), (80, 3430), (M, 3430)], lower_z, 34)
on_deck([(M, 3010), (50, 3010), (50, 3340), (M, 3340)], lambda x, y: lower_z(x, y) + 34, 18, GREY)
on_deck([(430, -1050), (560, -960), (590, -800), (470, -870)], hull_z, 14)
# the missile batteries: three banks down the middle, each in a well with a low coaming, the next deck's above the last one's
BONES_AT = []
# Her guns turn (public/js/game/war/gunturrets.js), so they aren't part of her hull: (bone, kind, place). A bone is `<hard point>@0`, and
# `@1` where two fire together, or `<hard point>~0`, ... for one without a hard point that turns along with another's.
TURN = []
ALONG = {6: 5, 8: 2, 10: 3, 11: 7, 12: 7, 13: 4, 14: 9, 15: 3, 16: 1, 17: 1, 18: 2}  # which of the turbolasers those go with


def higher(m, by):
    return Matrix.Translation(m.col[2].to_3d().normalized() * by) @ m


def turns(name, kind, m):
    m = higher(m, {'HP_ION_2': 6, 'HP_TURBO_18': 10}.get(name, 0))  # these two stood in what is beside them
    n = int(name.split('_')[-1])
    if name.startswith('HP_TURBO') and n in ALONG:
        lead = f'HP_TURBO_{ALONG[n]}_R~'
        TURN.append((lead + str(sum(t[0].startswith(lead) for t in TURN)), kind, m))
    else:
        TURN.append((name + '_R@0', kind, m))


OVER = {hull_z: (HULL_O, [LOWER_O]), lower_z: (LOWER_O + CANYON, [UPPER_O]), upper_z: (UPPER_O + CANYON, [CITADEL_O])}


def gun(kind, name, x, y, f, spin, size=1.0, lift=1.0):
    p, n = on(f, x, y, lift)
    m = put(kind, p, n, D(spin), size)
    r = {'gun': 42, 'ion': 46, 'tubes': 50}[kind] * size
    KEEP.append((x - r - 12, x + r + 12, y - r - 12, y + r + 12))
    o, over = OVER[f]
    room = min([float(off_edge(o, x, y))] + [-1 if inside(v, x, y) else float(off_edge(v, x, y)) for v in over])
    if room < r + 8 or not inside(o, x, y):
        say('EDGE', kind, (x, y), 'room', round(room), 'of', round(r + 8))
    for block, g in SLABS:
        if g is f and any(inside(block, x + (r + 4) * k * math.cos(a), y + (r + 4) * k * math.sin(a)) for a in np.arange(0, math.tau, 0.2) for k in (0.3, 0.6, 1)):
            say('EDGE', kind, (x, y), 'runs into the block at', block[0])
    if name and kind != 'tubes':
        turns(name, kind, m)
    if name:
        BONES_AT.append((name + '_R', m @ Vector((0, {'gun': -90, 'ion': -88, 'tubes': -36}[kind], 21)), -m.col[1].to_3d() + m.col[2].to_3d() * (0.35 if kind == 'tubes' else 0), m.col[2].to_3d()))  # missiles leave upward, over what stands ahead
    return m


count = 0
for ys, f in (((-2850, -2726, -2602), hull_z), ((-1405, -1281, -1157), lower_z), ((-255, -131), upper_z)):  # one to a place, right across the well
    x0, x1, y0, y1 = 43, 185, ys[0] - 84, ys[-1] + 50
    on_deck([(x0, y0), (x1, y0), (x1, y1), (x0, y1)], f, 3, METAL, 1)
    for a, b, c, d, h in ((x0 - 8, x0 + 2, y0, y1, 12), (x1 - 2, x1 + 8, y0, y1, 12), (x0 - 8, x1 + 8, y0 - 11, y0, 7), (x0 - 8, x1 + 8, y1, y1 + 11, 15)):
        on_deck([(a, c), (b, c), (b, d), (a, d)], f, h, PALE, 2)
    for y in ys:
        count += 1
        p, up = on(f, (x0 + x1) / 2, y - 16, 4)
        m = put('silo', p, up)
        # (they leave upward, over what stands ahead)
        BONES_AT.append((f'HP_SILO_{count}_R', m @ Vector((0, -8, 52)), -m.col[1].to_3d() + m.col[2].to_3d() * 0.7, m.col[2].to_3d()))

# ---- guns -----------------------------------------------------------------------------------------------------------------------
for i, (x, y, f, spin) in enumerate(((880, 1490, lower_z, 40), (1150, 2560, hull_z, 70), (975, 1240, hull_z, 35), (470, -260, lower_z, 25), (610, 2230, upper_z, 75), (652, 1655, upper_z, 40), (440, -1230, hull_z, 25), (700, 3300, lower_z, 85), (560, 620, lower_z, 30), (800, 1240, lower_z, 40))):
    gun('gun', f'HP_TURBO_{i + 1}', x, y, f, spin, 1.0 if i < 4 else 0.9)
for i, (x, y, f, spin) in enumerate(((290, 215, upper_z, 25), (450, -560, lower_z, 25), (262, -1030, lower_z, 15))):
    gun('ion', f'HP_ION_{i + 1}', x, y, f, spin, 0.82)
for i, (x, y, f) in enumerate(((620, 1100, lower_z), (850, 2480, lower_z), (300, -2230, hull_z), (250, -640, lower_z))):
    gun('tubes', f'HP_MISSILE_{i + 1}', x, y, f, 12, 0.75)
ROWS = [((178, -3130), (272, -2710), 7, hull_z), ((325, -2470), (418, -2060), 7, hull_z), ((620, -820), (715, -260), 9, hull_z), ((890, 840), (945, 1110), 5, hull_z), ((340, -790), (465, -640), 3, lower_z), ((590, 740), (700, 970), 5, lower_z), ((1105, 1790), (1142, 1990), 4, hull_z), ((890, 2620), (890, 3180), 9, lower_z), ((515, 2420), (480, 2700), 5, upper_z), ((222, -300), (258, 40), 5, upper_z)]
for k, ((x0, y0), (x1, y1), n, f) in enumerate(ROWS):
    a = math.atan2(x1 - x0, y1 - y0)
    w, n = 19, round(n * 1.3)
    c = Vector((math.cos(a), -math.sin(a), 0)) * w
    t = Vector((math.sin(a), math.cos(a), 0)) * 27
    p0, p1 = Vector((x0, y0, 0)) - t, Vector((x1, y1, 0)) + t
    on_deck([tuple((p0 - c)[:2]), tuple((p0 + c)[:2]), tuple((p1 + c)[:2]), tuple((p1 - c)[:2])], f, 7, GREY, 3)
    for i in range(n):
        u = i / max(1, n - 1)
        p, up = on(f, x0 + (x1 - x0) * u, y0 + (y1 - y0) * u, 10)
        put('battery', p, up, D(62) - a, 0.78)
    BONES_AT.append((f'HP_BATTERY_{k + 1}_R', on(f, (x0 + x1) / 2 + 40, (y0 + y1) / 2, 26)[0], Vector((math.sin(D(62)), -math.cos(D(62)), 0)), Vector((0, 0, 1))))
for i, (x, y) in enumerate(((170, -2820), (330, -2010), (590, -960), (510, 190), (930, 960), (430, 1330), (930, 2100), (900, 2820))):  # and some below, let well into the armour
    p, n = on(belly_z, x, y, -4)
    m = put('gun', p, n, D(0 if i in (3, 6) else -35), 0.9)  # these two fire along the gap between two plates
    turns(f'HP_TURBO_{i + 11}', 'gun', m)
    BONES_AT.append((f'HP_TURBO_{i + 11}_R', m @ Vector((0, -90, 21)), -m.col[1].to_3d(), m.col[2].to_3d()))
# ribs over the hull's edge, in pairs
for x, y in ((0, -2620), (0, -2540)):
    x = float(WIDE(y)) - 60
    p, n = on(hull_z, x, y, 0)
    put('vents', p, n, 0, 1.0)
    KEEP.append((x - 50, x + 50, y - 60, y + 60))
ZONE, FINE = BELLY, 0.9


BELOW = []  # no small plate runs into these


def belly_deck(outline, h=46, thick=17):
    """A terrace below, as the decks are above: a plate held off the hull, with the works along its wall."""
    global ZONE, FINE
    BELOW.append(outline)
    foot = lambda x, y: belly_z(x, y) - h + thick
    solid(outline, lambda x, y: belly_z(x, y) - h, foot, PALE, 1, 7)
    ZONE, FINE = REST, 0.5
    o = outline if ring_way(outline) > 0 else outline[::-1]
    wall = inset(o, [17] * len(o))
    solid(wall, lambda x, y: foot(x, y) - 3, lambda x, y: belly_z(x, y) + 5, DEEP, 1)
    trench(wall, foot, belly_z, 0.55)
    ZONE, FINE = BELLY, 0.9


def under_belly(outline, h, paint=PALE):
    xs, ys = zip(*outline)
    solid(outline, lambda x, y: belly_z(x, y) - h, lambda x, y: belly_z(x, y) + 5, paint, 1, min(8, h * 0.6))


under_belly([(M, -2620), (170, -2620), (215, -2500), (240, -2060), (190, -1960), (M, -1960)], 30)  # about two great bays that open downward
for y in (-2450, -2140):
    ONCE['hangar'].append(Matrix.Translation((0, y, float(belly_z(0, y)) - 26)) @ Matrix(((0, 1, 0, 0), (0, 0, 1, 0), (1, 0, 0, 0), (0, 0, 0, 1))).transposed().inverted() @ Matrix.Diagonal((0.5, 1.25, 1.7, 1)))
under_belly([(300, -1650), (400, -1500), (520, -900), (380, -900), (300, -1200)], 16)
belly_deck([(560, -780), (680, -300), (700, 200), (560, 100)])
under_belly([(585, -560), (640, -300), (652, 90), (585, 40)], 56, GREY)
under_belly([(400, 300), (520, 300), (560, 900), (420, 1000)], 22, GREY)
under_belly([(660, 400), (760, 700), (840, 1050), (680, 1050)], 14)
under_belly([(60, -3500), (90, -3500), (170, -2960), (60, -2960)], 9)
under_belly([(900, 1150), (1010, 1230), (1130, 1900), (1130, 2500), (1010, 2560), (1010, 1900)], 16)  # the shoulders' own plating
belly_deck([(620, 1250), (800, 1300), (840, 2000), (800, 2500), (620, 2560), (560, 1900)])
under_belly([(660, 1420), (760, 1440), (780, 2380), (660, 2420)], 56, GREY)
under_belly([(330, 1500), (450, 1560), (450, 2700), (330, 2780)], 14)
under_belly([(M, 2860), (170, 2860), (260, 2950), (260, 3080), (M, 3080)], 18)
under_belly([(560, 2700), (980, 2660), (1080, 2760), (1040, 3060), (560, 3080)], 14)
under_belly([(250, -900), (330, -760), (360, 0), (270, 200), (250, 200)], 12, GREY)
ZONE, FINE = REST, 1.0
for x, y0, y1, h, f in ((720, 1480, 2380, 56, 0.9), (470, 380, 920, 22, 0.7), (415, -1420, -930, 16, 0.6)):  # and works let into some of it
    for y in np.arange(y0 + 60 * f, y1 - 40 * f, 122 * f):
        p, n = on(belly_z, x, y, h - 4)
        put(f'tower{r.randrange(TOWERS)}', p, n, 0, (0.8 * f, f, 0.34))
for x, y in ((285, -2550),):
    put('dish', *on(belly_z, x, y, 0), 0, 1.3)
BONES_AT.append(('HP_TRACTOR_R', on(belly_z, 285, -2550, 40)[0], Vector((0, -1, 0)), Vector((0, 0, -1))))

# ---- below: the keel, the engines ---------------------------------------------------------------------------------------------
ZONE, FINE = KEEL, 0.85
MID = line((-1700, -215), (900, -405), (2500, -440))  # the line of works along the keel
DEEPEST = line((-1700, -230), (2350, -610), (2800, -625))
KW = line((-1700, 24), (-900, 120), (600, 200), (2700, 225))


def keel(y, a, b, wa, wb, slant=0.0):
    """A section of it between two heights, `slant` further aft for each unit up."""
    return [(M, y + slant * a, a), (wa, y + slant * a, a), (wa, y + slant * (a * 0.9 + b * 0.1), a * 0.9 + b * 0.1), (wb, y + slant * b, b), (M, y + slant * b, b)]


GAP = line((-1200, 5), (-250, 32), (2700, 32))  # half the height of the works along it
KY = (-1700, -1200, -520, 160, 840, 1430, 2060, 2560)
loft([keel(y, float(BELLY_Z(y)) + 40, float(MID(y) + GAP(y)) - 12, float(KW(y)), float(KW(y)) * 0.94, 0.5 if y == 2560 else 0) for y in KY], PALE, 5)
loft([keel(y, min(float(MID(y) - GAP(y)) + 12, float(MID(y)) - 2), float(DEEPEST(y)), float(KW(y)) * 0.95, float(KW(y)) * 0.34, 0.5 if y == 2560 else 0) for y in KY[1:]], PALE, 5)
ZONE, FINE = REST, 0.5
for y0 in (-60, 420, 900, 1380, 1860):
    loft([keel(y, float(MID(y)) - 27, float(DEEPEST(y)) - 7, float(KW(y)) * 0.95 + 7, float(KW(y)) * 0.34 + 5) for y in (y0 - 17, y0 + 17)], GREY, 2)
for y0, y1 in ((10, 350), (490, 830), (970, 1310), (1450, 1790)):
    loft([keel(y, float(DEEPEST(y)) + 6, float(DEEPEST(y)) - 5, float(KW(y)) * 0.22, float(KW(y)) * 0.20) for y in (y0, y1)], GREY, 1)
    for y in np.arange(y0 + 55, y1 - 20, 77):
        put(f'tower{r.randrange(TOWERS)}', (0, y, float(DEEPEST(y)) - 6.5), (0, float(DEEPEST(y + 5) - DEEPEST(y - 5)) / 10, -1), 0, (0.4, 0.58, 0.14), True)
loft([keel(y, float(MID(y) + GAP(y)), float(MID(y) - GAP(y)) if y > -1200 else float(MID(y)) - 2, float(KW(y)) * 0.80, float(KW(y)) * 0.80, 0.5 if y == 2560 else 0) for y in KY[1:]], DEEP)
for y in np.arange(-213, 2230, 131):
    if abs(y - 520) > 190:
        x, z = float(KW(y)) * 0.80, float(MID(y))
        WHERE[f'works{r.randrange(WORKS)}'].append(Matrix.Translation((x, y, z - 21)) @ Matrix.Rotation(-0.03, 4, 'Z') @ Matrix.Diagonal((1.1, 1.01, 0.70, 1)))
x, z = float(KW(520)) * 0.86, float(MID(520))
WHERE['hangar'].append(Matrix.Translation((x, 520, z)) @ Matrix.Diagonal((0.9, 1, 0.95, 1)))
WHERE['hangar'].append(Matrix.Translation((float(WIDE(1890)) - 40, 1890, -50)) @ Matrix.Rotation(-0.2, 4, 'Z') @ Matrix.Diagonal((0.9, 1.0, 0.95, 1)))
ZONE, FINE = LOWER, 0.8
under = lambda x, y: hull_z(x, y) - 26
solid([(M, 3150), (950, 3150), (958, 3230), (878, 3530), (430, 3606), (312, 3470), (M, 3470)], under, lambda x, y: hull_z(x, y) + 4, PALE, 1, 8)  # the fantail's underside
ZONE, FINE = REST, 1.0
belly_n = 0
while belly_n < 80:  # small plates below as well
    x, y = r.uniform(230, 1300), r.uniform(-2900, 2900)
    if x < float(WIDE(y)) - 130 and inside(HULL_O, x + 60, y) and not any(inside(o, x, y) or off_edge(o, x, y) < 60 for o in BELOW):
        put(f'tile{r.randrange(TILES)}', *on(belly_z, round(x / 40) * 40, round(y / 56) * 56, 0), 0, (1, r.uniform(0.8, 1.6), 1.2))
        belly_n += 1
for h in WHERE['hangar']:  # nothing of the works stands in a hangar's mouth
    back = h.inverted()
    for i in range(WORKS):
        WHERE[f'works{i}'] = [m for m in WHERE[f'works{i}'] if not (lambda v: abs(v.y) < 196 and abs(v.z + 28) < 90 and abs(v.x) < 90)(back @ m.translation)]
ENGINES = []


def engine(x, y, z, size):
    (WHERE if x else ONCE)['nozzle'].append(Matrix.Translation((x, y, z)) @ Matrix.Scale(size, 4))
    ENGINES.append((x, y, z, size))


for x, y, z, size in ((0, 3510, -70, 2.0), (455, 3500, -70, 1.9), (870, 3450, -55, 1.6), (230, 3390, 150, 0.95), (665, 3370, 118, 0.75), (230, 3390, -270, 0.8), (665, 3370, -245, 0.7)):
    engine(x, y, z, size)  # one bank: a great row, small ones between them above and below
FINE = 1.0

# ---- small plates on the armour, in drifts ------------------------------------------------------------------------------------
free = lambda x, y, m: not any(a - m < x < b + m and c - m < y < d + m for a, b, c, d in KEEP)
DECKS = [(HULL_O, hull_z, 13, [LOWER_O]), (LOWER_O + CANYON, lower_z, 14, [UPPER_O]), (UPPER_O + CANYON, upper_z, 7, [CITADEL_O])]
count, groups = 0, []
for o, f, many, over in DECKS:
    y0, y1 = min(p[1] for p in o), max(p[1] for p in o)
    made = tries = 0
    while made < many and tries < 6000:
        tries += 1
        cx, cy = r.uniform(0, max(p[0] for p in o)), r.uniform(y0, y1)
        k, s = r.choice((0, 2, 3, 4, 6)), r.uniform(0.6, 0.75)
        w, l = PLATES[k][0] * s, PLATES[k][1] * s
        nx, ny = r.choice(((2, 3), (3, 2), (2, 4), (1, 4), (3, 3)))
        at_xy = [(cx + (i - (nx - 1) / 2) * (w + 8), cy + (j - (ny - 1) / 2) * (l + 8)) for i in range(nx) for j in range(ny)]
        good = lambda x, y: x > 60 and y > -3300 and inside(o, x, y) and off_edge(o, x, y) > (96 if o is HULL_O else 48) and not any(inside(v, x, y) or off_edge(v, x, y) < 40 for v in over) and free(x, y, 30)
        if any(math.hypot(cx - a, cy - b) < 260 for a, b in groups) or not all(good(x, y) for x, y in at_xy):
            continue
        for x, y in at_xy:
            put(f'tile{k}', *on(f, x, y, 0), 0, (s, s, 0.9))
        groups.append((cx, cy))
        made, count = made + 1, count + len(at_xy)
say(len(half_parts), 'parts;', count, 'small plates')


# ---- one half, cut at the middle; what can't be seen from anywhere goes ----------------------------------------------
def join(obs, name, cut=True):
    bpy.ops.object.select_all(action='DESELECT')
    for o in obs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    if len(obs) > 1:
        bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    ob.name = name
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    geom = lambda: bm.verts[:] + bm.edges[:] + bm.faces[:]
    if cut:
        bmesh.ops.bisect_plane(bm, geom=geom(), dist=1e-2, plane_co=(0, 0, 0), plane_no=(1, 0, 0), clear_inner=True)
        for y in SECTIONS:
            bmesh.ops.bisect_plane(bm, geom=geom(), dist=1e-2, plane_co=(0, y, 0), plane_no=(0, 1, 0))
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bmesh.ops.dissolve_degenerate(bm, dist=1e-2, edges=bm.edges)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.to_mesh(ob.data)
    bm.free()
    return ob


half = join(half_parts, 'half')
STOCK = [(n, join(p, n, False)) for n, p in STOCK]
FLIP = Matrix.Diagonal((-1, 1, 1, 1))
SIDES = [Matrix.Identity(4), FLIP]
vs, fs = [], []
for m in SIDES:
    k = len(vs)
    vs += [m @ v.co for v in half.data.vertices]
    fs += [[j + k for j in p.vertices] for p in half.data.polygons]
tree = BVHTree.FromPolygons(vs, fs)
# whatever stands on the armour has armour under all of its foot: a small plate that hasn't is left out, anything else is told of
for n, o in STOCK:
    if n.startswith(('tile', 'gun', 'ion', 'battery', 'tubes', 'dish', 'vents', 'silo')):
        low = min(v.co.z for v in o.data.vertices)
        foot = [Vector((v.co.x, v.co.y, 0)) * 0.96 for v in o.data.vertices if v.co.z < low + 2]
        stands = lambda m: all(tree.ray_cast(m @ (v + Vector((0, 0, 14))), -(m.to_3x3() @ Vector((0, 0, 1))).normalized(), 46)[0] for v in foot)
        loose = [m for m in WHERE[n] if not stands(m)]
        if n.startswith('tile'):
            WHERE[n] = [m for m in WHERE[n] if m not in loose]
        for m in loose:
            say('LOOSE', n, [round(c) for c in m.translation])
        for m in [] if n.startswith('tile') else WHERE[n]:  # nor does it stand in a wall: level ways out from it, above its foot
            wide = max(math.hypot(v.co.x, v.co.y) for v in o.data.vertices if v.co.y > -45) + 4
            size = m.to_scale().x
            for i in range(24):
                a = i * math.pi / 12
                hit = tree.ray_cast(m @ Vector((0, 0, 20)), (m.to_3x3() @ Vector((math.cos(a), math.sin(a), 0))).normalized(), wide * size)
                if hit[0]:
                    say('TIGHT', n, [round(c) for c in m.translation], round(hit[3]), 'of', round(wide * size), 'at', i * 15)
                    break
if os.environ.get('CHECK'):
    sys.exit()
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
    m = min(9, 3 + int(math.sqrt(f.calc_area()) / 30))  # the larger the face, the more places on it are tried
    places = [((i + 0.33) / m, (j + 0.33) / m) for i in range(m) for j in range(m - i)]
    places += [p_ for u in (0.02, 0.15, 0.32, 0.5, 0.68, 0.85, 0.97) for p_ in ((u, 0.01), (0.01, u), (u * 0.98, 0.99 - u * 0.98))]  # and along its sides, where a sliver may show
    if not any(seen(a_ + (b_ - a_) * u + (c_ - a_) * v + n * 0.5, n) for u, v in places):
        gone.append(f)
bmesh.ops.delete(bm, geom=gone, context='FACES')
bm.to_mesh(half.data)
bm.free()
for ob in [half] + [o for _, o in STOCK]:
    ob.data.polygons.foreach_set('use_smooth', [True] * len(ob.data.polygons))
    ob.data.set_sharp_from_angle(angle=D(9 if ob.name in ('silo', 'gun', 'ion', 'battery', 'tubes') else 32))  # a turret is all facets
    bpy.context.view_layer.objects.active = ob  # flat armour stays flat to its edge: large faces decide how a corner is lit
    if ob is half:  # the spine's flat is one plane with an edge on each side
        co = [v.co for v in ob.data.vertices]
        for e in ob.data.edges:
            if all(co[v].y < -1800 and abs(co[v].x - CAP(co[v].y)) < 0.3 and abs(co[v].z - hull_z(co[v].x, co[v].y)) < 1 for v in e.vertices):
                e.use_edge_sharp = True
    ob.modifiers.new('n', 'WEIGHTED_NORMAL').keep_sharp = True
    bpy.ops.object.modifier_apply(modifier='n')
total = len(half.data.polygons) * 2
for n, o in STOCK:
    c = len(WHERE[n]) * 2 + len(ONCE[n])
    total += len(o.data.polygons) * c
    say('  ', n, len(o.data.polygons), 'x', c)
say('whole', total, 'triangles;', len(half.data.polygons), 'in the half;', len(gone), 'hidden ones dropped')

# the rest of the ship: seen in pictures, and shading what is painted. A stock piece itself lies far off, on a floor of its own
AWAY = 20000
shown = [bpy.data.objects.new('other', half.data)]
shown[0].matrix_world = FLIP
for n, o in STOCK:
    for m in [s @ m for m in WHERE[n] for s in SIDES] + ONCE[n]:
        c = bpy.data.objects.new('c', o.data)
        c.matrix_world = m
        shown.append(c)
for c in shown:
    scene.collection.objects.link(c)
scene.render.engine = 'CYCLES'
scene.cycles.device = 'CPU'

if os.environ.get('SHAPE_ONLY'):
    for _, o in STOCK:
        o.hide_render = True
    w_ = bpy.data.worlds.new('w')
    scene.world = w_
    w_.use_nodes = True
    w_.node_tree.nodes['Background'].inputs[0].default_value = (0.10, 0.11, 0.14, 1)
    sun = bpy.data.objects.new('s', bpy.data.lights.new('s', 'SUN'))
    sun.data.energy, sun.data.angle = 3.2, 0.02
    sun.rotation_euler = Vector((-0.75, -0.25, 0.80)).to_track_quat('Z', 'Y').to_euler()
    scene.collection.objects.link(sun)
    cam = bpy.data.objects.new('c', bpy.data.cameras.new('c'))
    scene.collection.objects.link(cam)
    scene.camera = cam
    cam.data.clip_start, cam.data.clip_end, cam.data.angle = 10, 90000, D(24)
    mt = bpy.data.materials.new('clay')
    mt.use_nodes = True
    nt = mt.node_tree
    b = nt.nodes['Principled BSDF']
    at = nt.nodes.new('ShaderNodeAttribute')
    at.attribute_name = 'paint'
    ramp = nt.nodes.new('ShaderNodeValToRGB')
    ramp.color_ramp.interpolation = 'CONSTANT'
    clay = [(0.46, 0.46, 0.45), (0.30, 0.03, 0.03), (0.27, 0.27, 0.28), (0.05, 0.05, 0.055), (0.16, 0.16, 0.17), (0.10, 0.10, 0.11), (0.35, 0.5, 0.7), (0.5, 0.7, 1), (0.2, 0.4, 1)]
    e = ramp.color_ramp.elements
    while len(e) > 1:
        e.remove(e[-1])
    e[0].position, e[0].color = 0, (*clay[0], 1)
    for k in range(1, 9):
        e.new((k - 0.5) / 9).color = (*clay[k], 1)
    dv = nt.nodes.new('ShaderNodeMath')
    dv.operation = 'DIVIDE'
    dv.inputs[1].default_value = 9
    nt.links.new(at.outputs['Fac'], dv.inputs[0])
    nt.links.new(dv.outputs[0], ramp.inputs[0])
    nt.links.new(ramp.outputs[0], b.inputs['Base Color'])
    b.inputs['Roughness'].default_value = 0.6
    for o in [half] + [o for _, o in STOCK]:
        o.data.materials.append(mt)
        if o is not half:  # the engines' soft light is not of the shape
            bm = bmesh.new()
            bm.from_mesh(o.data)
            pl = bm.faces.layers.float['paint']
            bmesh.ops.delete(bm, geom=[f for f in bm.faces if round(f[pl]) == FLARE], context='FACES')
            bm.to_mesh(o.data)
            bm.free()
    scene.view_settings.view_transform = 'Standard'
    scene.cycles.samples = 16
    scene.cycles.use_denoising = True
    wanted = os.environ.get('SHAPE_VIEWS', '').split(',') if os.environ.get('SHAPE_VIEWS') else None
    for name, d, dist, at, size in (
        ('tq', (-0.62, -0.75, 0.42), 16000, (0, -350, 0), (1600, 900)), ('top', (0, -0.001, 1), 20500, (0, -230, 0), (1800, 640)), ('side', (-1, 0, 0), 20500, (0, -230, -150), (1800, 380)), ('rear', (-0.55, 0.8, 0.3), 13500, (0, 500, -50), (1600, 900)),
        ('below', (-0.5, 0.35, -0.75), 14500, (0, 0, 0), (1600, 900)), ('front', (-0.1, -1, 0.12), 13500, (0, 0, 0), (1600, 500)), ('decks', (-0.55, -0.7, 0.5), 4600, (0, 1700, 450), (1600, 900)), ('mid', (-0.75, -0.6, 0.45), 4300, (300, -700, 200), (1600, 900)), ('stern', (-0.4, 0.9, -0.1), 6200, (0, 2900, -50), (1600, 900)), ('nose', (-0.5, -0.75, 0.42), 3600, (0, -3500, 0), (1600, 900)), ('bridge', (-0.6, -0.72, 0.3), 2300, (0, 2300, 780), (1600, 900)), ('under', (-0.6, -0.5, -0.62), 5200, (0, 700, -250), (1600, 900)), ('silo', (-0.55, -0.7, 0.55), 900, (114, -2720, 200), (1600, 900)), ('guns', (-0.6, -0.65, 0.42), 2600, (0, -1200, 330), (1600, 900))):
        if wanted and name not in wanted:
            continue
        d = Vector(d).normalized()
        cam.location = Vector(at) + d * dist
        cam.rotation_euler = (0, 0, -math.pi / 2) if name == 'top' else d.to_track_quat('Z', 'Y').to_euler()
        scene.render.resolution_x, scene.render.resolution_y = size
        scene.render.filepath = os.path.join(os.environ['SHAPE_ONLY'], name + '.png')
        bpy.ops.render.render(write_still=True)
    sys.exit()

# ---- the texture sheet ------------------------------------------------------------------------------------------------
# the half and one of each stock piece become one mesh. Each piece stands on a floor (or before a wall) of its own, far from the
# rest, and the engines' soft light further still, so that it shades nothing
for c in shown:  # these keep the meshes as they are now, without that light
    c.data = c.data.copy() if c.data.users > 1 and c.name.startswith('other') else c.data
bare_data = {}
for c in shown[1:]:
    if c.data.name not in bare_data:
        d = c.data.copy()
        bm = bmesh.new()
        bm.from_mesh(d)
        pl = bm.faces.layers.float['paint']
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if round(f[pl]) == FLARE], context='FACES')
        bm.to_mesh(d)
        bm.free()
        bare_data[c.data.name] = d
    c.data = bare_data[c.data.name]
place_of = lambda k: np.array([k * 900.0, 0.0, AWAY])
HIGHER = 6000
bpy.ops.object.select_all(action='DESELECT')
for k, (n, o) in enumerate(STOCK):
    o.data = o.data.copy()
    co = np.empty(len(o.data.vertices) * 3, np.float32)
    o.data.vertices.foreach_get('co', co)
    co = co.reshape(-1, 3) + place_of(k)
    for p in o.data.polygons:
        if round(o.data.attributes['paint'].data[p.index].value) == FLARE:
            for v in p.vertices:
                co[v, 2] = o.data.vertices[v].co.z + AWAY + HIGHER
    o.data.vertices.foreach_set('co', co.astype(np.float32).ravel())
    o.data.attributes['stock'].data.foreach_set('value', [k] * len(o.data.polygons))
    if n != 'nozzle':
        wall = n.startswith(('works', 'port', 'strake')) or n == 'hangar'
        bpy.ops.mesh.primitive_plane_add(size=700, location=place_of(k) + (np.array([1.0, 0, 0]) if wall else 0), rotation=(0, math.pi / 2 if wall else 0, 0))
half.select_set(True)
for o in scene.objects:
    o.select_set(o is half or any(o is s for _, s in STOCK))
bpy.context.view_layer.objects.active = half
bpy.ops.object.join()
ship = half
me = ship.data
nf = len(me.polygons)


def face_values(name):
    a = np.empty(nf, dtype=np.float32)
    me.attributes[name].data.foreach_get('value', a)
    return a


pf, zf, sf = (np.rint(face_values(n)).astype(int) for n in ('paint', 'zone', 'stock'))
fine = face_values('fine')
if not me.uv_layers:
    me.uv_layers.new(name='uv')
bpy.ops.object.select_all(action='DESELECT')
bpy.context.view_layer.objects.active = ship
ship.select_set(True)
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_mode(type='FACE')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=D(40), island_margin=0.0002, area_weight=0.0, correct_aspect=True)
bpy.ops.object.mode_set(mode='OBJECT')
# the rims of both shells are laid out by themselves, each strip square on: among the rest they come out aslant and squeezed
C_ = np.array([p.center for p in me.polygons])
N_ = np.array([p.normal for p in me.polygons])
rim_f = np.zeros(nf, bool)
m = (sf < 0) & np.isin(zf, (HULL, BELLY)) & (np.abs(N_[:, 2]) < 0.94)
rim_f[m] = (off_edge(HULL_O, C_[m, 0], C_[m, 1]) < 26) & ((zf[m] == BELLY) | (C_[m, 1] < -1190))
me.polygons.foreach_set('select', rim_f)
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.uv.smart_project(angle_limit=D(12), island_margin=0.0002, area_weight=0.0, correct_aspect=True)
bpy.ops.object.mode_set(mode='OBJECT')


def uvs():
    a = np.empty(len(me.loops) * 2, dtype=np.float32)
    me.uv_layers.active.data.foreach_get('uv', a)
    return a.reshape(-1, 2)


def set_uvs(a):
    me.uv_layers.active.data.foreach_set('uv', a.astype(np.float32).ravel())


area = np.array([p.area for p in me.polygons])
# each piece as large as it is on the ship: the projection's own scale differs from group to group
t = uvs().reshape(-1, 3, 2)
flat_of = lambda t: 0.5 * np.abs((t[:, 1, 0] - t[:, 0, 0]) * (t[:, 2, 1] - t[:, 0, 1]) - (t[:, 2, 0] - t[:, 0, 0]) * (t[:, 1, 1] - t[:, 0, 1]))
part_of = np.where(sf < 0, np.digitize(C_[:, 1], SECTIONS), 0)  # the hull comes apart at SECTIONS, or no piece would fit
set_uvs(uvs() + np.repeat(part_of, 3)[:, None] * np.array([7.0, 0]))
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.uv.select_all(action='SELECT')
bpy.ops.uv.average_islands_scale()
bpy.ops.object.mode_set(mode='OBJECT')
k = fine * np.where(pf == DEEP, 0.6, 1.0) * np.where(pf == FLARE, 0.5, 1.0) * np.where(pf == HANGAR, 0.8, 1.0)
k = k * np.where((N_[:, 2] < -0.3) & (sf < 0), 0.85, 1.0)  # what looks down is seldom seen
DENSE = 2.1  # the bow's side is seen from close by
k = k * np.where(rim_f | ((sf < 0) & np.isin(zf, (HULL, BELLY)) & (np.abs(N_[:, 2]) < 0.35) & (C_[:, 1] < -1190)), DENSE, 1.0)
set_uvs(uvs() * np.repeat(k, 3)[:, None])
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.uv.select_all(action='SELECT')
bpy.ops.uv.pack_islands(rotate=True, rotate_method='CARDINAL', scale=True, margin_method='FRACTION', margin=0.0004, shape_method='CONCAVE')
bpy.ops.object.mode_set(mode='OBJECT')
flat = flat_of(uvs().reshape(-1, 3, 2))
main = (sf < 0) & (zf == HULL)
PPU = math.sqrt(flat[main].sum() * SIZE * SIZE / area[main].sum())
say(f'sheet {flat.sum() * 100:.0f}% used, {PPU:.2f} texels to a unit on the hull')

# ---- what each texel is -------------------------------------------------------------------------------------------------
scene.render.bake.margin = 3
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


def ambient(distance, within=False):
    n = nodes.new('ShaderNodeAmbientOcclusion')
    n.inputs['Distance'].default_value, n.samples, n.inside = distance, 8, within
    return n.outputs['AO']


SC = 5.0  # what Sheet.look asks for: a drawing's unit is five of the ship's
geo = nodes.new('ShaderNodeNewGeometry')
attrs = {}
for n in ('paint', 'shade', 'zone', 'stock'):
    attrs[n] = nodes.new('ShaderNodeAttribute')
    attrs[n].attribute_name = n
both = nodes.new('ShaderNodeCombineXYZ')  # three numbers in one picture
for i, n in enumerate(('shade', 'zone', 'stock')):
    links.new(attrs[n].outputs['Fac'], both.inputs[i])
soft = nodes.new('ShaderNodeBevel')
soft.samples = 6
soft.inputs['Radius'].default_value = 2.2
flags = bake(attrs['paint'].outputs['Fac'], 1)
full = flags[..., 3] > 0.5
at_ = np.flatnonzero(full.ravel())  # everything below is worked out only where the sheet holds something
only = lambda a: a.reshape(SIZE * SIZE, -1)[at_]
paint = np.rint(only(flags)[:, 0]).astype(np.int8)
three = only(bake(both.outputs[0], 1))
shade, zone, kind = three[:, 0].copy(), np.rint(three[:, 1]).astype(np.int32), np.rint(three[:, 2]).astype(np.int32)
del flags, three
pos = only(bake(geo.outputs['Position'], 1))[:, :3].astype(np.float32)
pos[kind >= 0] -= (kind[kind >= 0, None] * np.array([900.0, 0, 0]) + np.array([0, 0, AWAY])).astype(np.float32)
pos[paint == FLARE, 2] -= HIGHER
nrm = only(bake(geo.outputs['True Normal'], 1))[:, :3].copy()
occ = np.clip(only(bake(ambient(170), 20))[:, 0], 0, 1)
tight = np.clip(only(bake(ambient(24), 16))[:, 0], 0, 1)
ridge = 1 - np.clip(only(bake(ambient(4, True), 16))[:, 0], 0, 1)
round_ = only(bake(soft.outputs['Normal'], 12, 'NORMAL'))[:, :3] * 2 - 1
round_[:, 1] *= -1  # rows run down
say('baked', len(at_), 'texels')

# ---- the drawings the plates come from ------------------------------------------------------------------------------------------
Q = 16  # dots to a unit
armour = plating(300, 130, 21, (6.5, 20), (3.2, 8), 1.5, 0.24, 0.12, 0.70, 0.0)
great = plating(130, 80, 47, (9, 22), (4, 9), 1e-9, 0.05, 0.2, 0.50, 0.05)  # looked up ten times as large: whole districts
small = plating(120, 120, 33, (8, 11), (3, 4.5), 1.8, 0.24, 0.10, 0.74, 0.04)
deep = machinery(72, 72, 5)
OUTLINES = {HULL: (HULL_O, hull_z), LOWER: (LOWER_O + CANYON, lower_z), UPPER: (UPPER_O + CANYON, upper_z), CITADEL: (CITADEL_O, citadel_z), BELLY: (HULL_O, belly_z)}
NAMES = [n for n, _ in STOCK]
sort_of = lambda *start: np.array([n.startswith(start) for n in NAMES] + [False])


def painted(i, pos):
    """Colour, light, gloss and height of the ship at these places; `i` says which texels they belong to."""
    P, zn, kd, nr, sh, oc, tg, rg = paint[i], zone[i], kind[i], nrm[i], shade[i], occ[i], tight[i], ridge[i]
    X, Y, Z = pos.T
    own = kd >= 0
    is_ = lambda *start: sort_of(*start)[kd]
    is_deep = P == DEEP
    ARM = np.isin(P, (PALE, RED))
    solid_ = np.isin(P, (PALE, RED, GREY, METAL, NOZZLE))
    up = np.abs(nr[:, 2]) > 0.6
    decks = np.isin(zn, (HULL, LOWER, UPPER, CITADEL)) & (nr[:, 2] > 0.6)
    below = (zn == BELLY) & (nr[:, 2] < -0.6)
    # how far in from its own deck's edge, and how far down from its face
    d, down = np.full(len(X), 999.0, np.float32), np.full(len(X), 999.0, np.float32)
    for z, (o, f) in OUTLINES.items():
        m = zn == z
        if m.any():
            d[m] = off_edge(o, X[m], Y[m])
            down[m] = np.abs(f(X[m], Y[m]) - Z[m])
    flank = np.isin(zn, (HULL, LOWER, UPPER, CITADEL)) & ~up  # the edge of a deck
    band = (zn == BELLY) & (np.abs(nr[:, 2]) >= 0.35) & (np.abs(nr[:, 2]) < 0.94) & (d < 26)  # the cut-off edges of the lower shell
    below &= ~band
    # ---- plates: long ones fore and aft on the decks, smaller ones on whatever else --------------------------------------------
    h_ = np.maximum(np.hypot(nr[:, 0], nr[:, 1]), 1e-6)
    along = np.where(np.abs(nr[:, 0]) > 0.35, Y / np.maximum(np.abs(nr[:, 0]) / h_, 0.35), X)
    off = np.floor(sh * 97) * 5.3
    barrel = is_('nozzle')
    turn_ = np.arctan2(X, Z) * 100
    U = np.where(barrel, Y + off, np.where(up, Y, along) + off * own + zn * 137)
    V = np.where(barrel, turn_, np.where(up, X, Z) + off * 2.1 * own + zn * 61)
    fine_ = np.where(own, 2.2, np.where(decks | below, 5.0, 3.4))
    big_ = decks | below | (zn == KEEL) | (~own & (zn == REST) & up & ARM)  # the slabs on the decks too
    names = ('height', 'tone', 'rim')
    look = lambda s, n, k: s.look(n, U / k, V / k)
    height, tone, rim = (np.where(is_deep, look(deep, n, 3.0), np.where(big_, look(armour, n, fine_), look(small, n, fine_))) for n in names)
    lamp = look(deep, 'lamp', 3.0) * is_deep
    # the districts: a shade for each, and a broad seam between them
    g_t, g_h = look(great, 'tone', 40.0), look(great, 'height', 40.0)
    tone = np.where(big_, tone * (1 + (g_t - 1) * 0.7), tone)
    cutline = big_ & (g_h < -0.05) & (Y > -3650)
    height, tone, rim = np.where(cutline, -0.22, height), np.where(cutline, np.minimum(tone, 0.66), tone), np.where(cutline, 0, rim)

    def line(e, wide=2.2, deep_=0.3, dark=0.5, where=True):
        """A cut seam where e is nought."""
        nonlocal height, tone, rim
        on_ = where & (np.abs(e) < wide / 2 + 0.3 / PPU)
        height, tone, rim = np.where(on_, -deep_, height), np.where(on_, np.minimum(tone, dark), tone), np.where(on_, 0, rim)

    # the cut-off edge of a deck is one plain strip: seams run across it only at the ribs
    chamfer = ((np.isin(zn, (HULL, LOWER, UPPER, CITADEL)) & (d < 12)) | (~own & (zn == REST) & ARM)) & (nr[:, 2] > 0.35) & (nr[:, 2] < 0.94)
    height, tone, rim = np.where(chamfer, 0, height), np.where(chamfer, 1, tone), np.where(chamfer, 0, rim)
    side = ((flank & (zn == HULL) & (Y < -1190)) | ((zn == BELLY) & (np.abs(nr[:, 2]) < 0.35) & (d < 20))) & (Y > -3500)
    brow = np.floor(along / 74 + 0.5 * np.floor(Z / 17))
    line((along / 74 + 0.5 * np.floor(Z / 17)) % 1 * 74 - 1, 1.3, 0.3, 0.45, side)  # crisp plates along the bow's side
    line(Z % 17 - 1, 1.3, 0.3, 0.45, side & ~(flank & (down > 8) & (down < 31)))  # none through the windows
    tone = np.where(side, tone * (0.90 + 0.16 * hash2(brow, np.floor(Z / 17), 31)), tone)
    # the cut-off edges and the border of the deck above them: plates of their own that follow the edge, nothing drawn aslant
    border = (zn == HULL) & (nr[:, 2] > 0.35) & (d < 26) & (Y < -1190)
    for where_, long_ in ((band, 74), (border, 37)):
        step_ = np.where(where_ & border, Y, along) / long_ + 0.5 * border * (d < 12)
        height, rim = np.where(where_, 0, height), np.where(where_, 0, rim)
        tone = np.where(where_, 0.93 + 0.10 * hash2(np.floor(step_), zn * 1.0, 37), tone)
        line(step_ % 1 * long_ - 1, 1.5, 0.3, 0.5, where_ & (Y > -3500))
    prow = flank & (Y < -3500)  # the last of the edge is too thin for plates
    height, tone, rim = np.where(prow, 0, height), np.where(prow, 1, tone), np.where(prow, 0, rim)
    line(d - 26, 2.4, 0.3, 0.5, (decks & ~chamfer) | below)
    share = X / WIDE(Y)  # long seams below that run together at the point, and some straight across, as a hull is put together
    tone = np.where(below & (share > 0.60) & (share < 0.80), tone * 0.86, tone)  # a darker strake between the first two
    for u in (0.80, 0.60, 0.36):
        line(X - u * WIDE(Y), 2.8, 0.3, 0.48, below & (Y > -3300))
    line((Y / 420 % 1 - 0.5) * 420, 2.8, 0.3, 0.48, below & (share < 0.80) & (Y > -3300))
    foot = (zn == KEEL) & (Z < MID(Y) - 20)
    line((Y / 160 % 1 - 0.5) * 160, 2.6, 0.3, 0.45, foot)
    line(X - 0.6 * KW(Y), 2.6, 0.3, 0.45, foot)
    tone = np.where(foot, tone * np.where(X > 0.6 * KW(Y), 0.84, 0.94) * (0.95 + 0.1 * hash2(np.floor(Y / 160 + 0.5), np.floor(X / (0.6 * KW(Y) + 1)), 6)), tone)
    line(down - 30, 1.8, 0.25, 0.6, flank & ~prow)
    rib = (along / 58 + hash2(np.floor(along / 460), zn * 1.0, 4) * 3) % 1
    line((rib - 0.5) * 58, 1.6, 0.2, 0.66, flank & ~prow & ~border)
    # ---- what is painted: 0 the armour as it is, 1 red, 2 the bluish plates, 3 a darker grey ------------------------------------------
    dye = np.zeros(len(X), np.int8)

    def lay(which, where):
        nonlocal dye
        dye = np.where(where, which, dye)

    field = (decks | below) & ARM & (d > 34)
    for a, b, kk, most in ((150, 70, 1, 0.55), (75, 35, 2, 0.30)):  # a few cooler plates in ragged fields
        ca, cb = np.floor(Y / a + 0.37 * np.floor(X / b)), np.floor(X / b)
        where_ = np.stack([ca * a, cb * b, zn * 900.0 + kk * 0], -1)
        drift = noise(where_, 0.0052) * 0.7 + noise(where_ + 77, 0.013) * 0.3
        lay(2, field & (drift > 0.60 + 0.02 * kk) & (hash2(ca, cb, 9 + kk) < most))
    lay(3, below & ARM & (hash2(np.floor(Y / 84), np.floor(X / 52), 41) > 0.955) & (d > 214))
    lay(3, field & (hash2(np.floor(Y / 26), np.floor(X / 17), zn * 3 + 2) > 0.994))
    # red: the bow and the stripe down it, bands along the edges that turn inboard, the noses of the decks
    hull = (zn == HULL) & decks
    lay(1, hull & (X < line_cap(Y)))
    line(X - line_cap(Y), 2.0, 0.3, 0.5, hull)
    for y0, y1 in ((-4262, -1960), (-1080, -170), (790, 1560), (2230, 2840)):  # a long thin stripe down each edge
        lay(1, hull & (d > 30) & (d < 56) & (Y > y0) & (Y < y1))
        line(np.where(np.abs(d - 43) < 20, np.abs(d - 43) - 13, 99), 2.0, 0.2, 0.55, hull & (Y > y0) & (Y < y1) & (X > line_cap(Y) + 1))
    lay(1, (zn == LOWER) & decks & (((Y < -1790) & (d > 12)) | ((d > 36) & (d < 84) & (Y > 2790) & (Y < 3230))))
    e = np.full(len(X), 999.0, np.float32)
    for (x0, y0), (x1, y1) in zip(PANEL, PANEL[1:] + PANEL[:1]):
        e = np.minimum(e, ((y1 - y0) * -(X - x0) + (x1 - x0) * (Y - y0)) / math.hypot(x1 - x0, y1 - y0))
    lay(1, (zn == LOWER) & decks & (e > 0))
    line(e, 2.4, 0.3, 0.45, (zn == LOWER) & decks)
    line(e - 12, 1.6, 0.2, 0.6, (zn == LOWER) & decks)
    lay(1, (zn == UPPER) & decks & (((Y < -690) & (d > 12)) | ((d > 34) & (d < 62) & (Y > 380) & (Y < 830) & (X > 380))))
    for y0, y1 in ((-1080, -170), (790, 1560), (2230, 2840)):  # the edge stripes come back below
        lay(1, below & (d > 40) & (d < 62) & (Y > y0) & (Y < y1))
    lay(1, (zn == BELLY) & below & (X < 22) & (Y < -2650))
    lay(1, (zn == KEEL) & (Y > 2130) & (Y < 2210) & (np.abs(Z - MID(Y)) > 40))
    lay(1, (zn == KEEL) & (Y > 2226) & (Y < 2238) & (np.abs(Z - MID(Y)) > 40))
    lay(0, ~ARM)
    # ---- the paint's own look -----------------------------------------------------------------------------------------------------------
    tone = np.where(is_deep, tone, 1 + (tone - 1) * np.where(tone < 0.62, 1.0, np.where(big_, 0.5, 0.6)))
    cloud = noise(pos, 0.0022) * 0.45 + noise(pos, 0.006) * 0.3 + noise(pos, 0.017) * 0.25
    fleck = noise(pos, 0.11) * 0.6 + noise(pos, 0.31) * 0.4
    trail = noise(pos * np.array([1.0, 0.06, 0.6]), 0.05)  # dirt is drawn aft
    BASE = np.array([[0.675, 0.674, 0.660], [0.305, 0.056, 0.050], [0.450, 0.452, 0.450], [0.195, 0.195, 0.200], [0.320, 0.320, 0.325], [0.255, 0.255, 0.262], [0.42, 0.46, 0.52], [0.02, 0.02, 0.02], [0, 0, 0]])
    DYES = np.array([[0, 0, 0], [0.305, 0.056, 0.050], [0.592, 0.596, 0.596], [0.44, 0.45, 0.47]])
    col = BASE[np.clip(P, 0, 8)]
    lean = hash2(np.floor(U / 150), np.floor(V / 90), zn * 1.0)
    col = np.where(ARM[:, None], col * (1 + (lean - 0.5)[:, None] * np.array([0.02, 0.01, -0.01])), col)
    wear = np.clip(cloud * 2.4 - 0.75, 0, 1)
    chipped = np.clip((noise(pos, 0.09) * 0.4 + fleck * 0.6) * 8 - 5.6 + wear * 0.4 + 0.5 * np.clip(rim, 0, 1) * (fleck > 0.56), 0, 1) * 0.3
    col = np.where((dye > 0)[:, None], DYES[dye] * (1 - (chipped * (dye == 1))[:, None]) + col * (chipped * (dye == 1))[:, None], col)
    patch = np.clip((noise(pos, 0.022) * 0.55 + fleck * 0.45) * 5.2 - 2.75, 0, 1) * np.clip(cloud * 2.6 - 0.7, 0.15, 1)
    stain = np.clip((noise(pos + 310, 0.009) * 0.6 + noise(pos + 50, 0.05) * 0.4) * 4.2 - 2.3, 0, 1)
    k = tone * (0.96 + 0.05 * cloud + 0.02 * patch - 0.04 * stain) * (0.98 + 0.04 * trail) * (0.98 + 0.04 * fleck) * np.where(own, 0.90 + 0.20 * sh, 1)
    rimlight = 0.5 * rim * (0.14 + 0.40 * np.clip(wear * 0.8 + fleck * 0.8 - 0.2, 0, 1))
    sharp = np.clip(rg * 2.2 - 0.35, 0, 1) * solid_ * (0.40 + 0.60 * fleck)
    k = k * (1 + rimlight + 0.30 * sharp)
    grit = np.clip((1 - tg) * 1.3, 0, 1)
    col = col * k[:, None] * (0.42 + 0.58 * oc)[:, None] * (1 - 0.38 * grit)[:, None]
    streak = np.clip(noise(pos * np.array([1.0, 0.035, 0.5]) + 170, 0.12) * 0.6 + noise(pos * np.array([1.0, 0.05, 0.5]) + 30, 0.05) * 0.4 - 0.52, 0, 1) * 3.0
    streak = np.clip(streak, 0, 1) * (0.4 + 0.6 * np.clip(cloud * 2.2 - 0.6, 0, 1)) * (nr[:, 2] > 0.6) * ~own
    col = col * (1 - np.array([0.13, 0.14, 0.145]) * streak[:, None])
    upright = np.clip(1.25 - 1.5 * np.abs(nr[:, 2]), 0, 1) * solid_  # a wall can face the sun squarely where a deck only catches it aslant
    col = col * (1 - 0.12 * upright)[:, None]
    col = col * np.where(is_('tile') & (P == PALE), 0.86, 1.0)[:, None]
    col = col * np.where(chamfer, 0.72, 1.0)[:, None]  # it faces the sun squarely, and would be a white line
    col = col * np.where(is_('works', 'tower') & (P == PALE), 0.80, 1.0)[:, None]  # the works lie in the shade of the decks
    hot = barrel & (Y > 60)  # scorched toward an engine's mouth
    under = (nr[:, 2] < -0.25) & solid_ & ~own
    bevel = (zn == BELLY) & ~own & (nr[:, 2] < -0.35) & (nr[:, 2] > -0.94)
    col = col * np.where(bevel, 0.88, np.where(under, 1.07, 1.0))[:, None]  # little light reaches below
    port = is_('port')
    col = np.where((port & (P == RED))[:, None], col * np.array([1.8, 1.2, 1.2]), col)  # bright enough to be seen from far off
    col = np.where((port & (P == GREY))[:, None], 0.028, col)
    col = col * np.where(port & (P == PALE), 0.70, np.where(is_('strake'), 0.86, 1.0))[:, None]  # no brighter than the wall
    # ---- light: windows, lamps in the works, hangars, engines -------------------------------------------------------------------------
    WARM, COOL = np.array([1.0, 0.92, 0.76]), np.array([0.80, 0.92, 1.0])
    glow = (lamp * 0.55)[:, None] * WARM
    lit = np.zeros(len(X), bool)

    def windows(where, u, v, wide, high, run, share, seed):
        """Rows of them: cells `wide` by `high`, in runs, this share of them lit."""
        nonlocal lit, col
        cu, cv = np.floor(u / wide), np.floor(v / high)
        pane = where & (np.abs(u / wide % 1 - 0.5) < 0.27) & (np.abs(v / high % 1 - 0.5) < 0.25)
        there = pane & (hash2(np.floor(u / wide / run), cv, seed) > 0.4)
        on_ = there & (hash2(cu, cv + sh * 40 * own, seed + 1) < share)
        col = np.where(there[:, None], col * 0.35, col)
        lit |= on_

    plainly = ARM | (P == GREY)
    clear = np.ones(len(X), bool)  # no window looks out from under a port
    for x, y in PORTS:
        clear &= ((X - x) ** 2 + (Y - y) ** 2 > 24**2) | (zn == HULL)
    windows(flank & clear & ~prow & (d < 3) & (down > 11) & (down < 29), along, down - 11, 7.0, 6.0, 14, 0.75, 3)
    windows((zn == BELLY) & ~up & (d > 62) & (down > 31) & (down < 43), along, down - 31, 7.0, 6.0, 12, 0.75, 7)
    windows(np.isin(zn, (CITADEL, KEEL)) & ~up & (np.floor(Z / 9) % 5 < 2) & (P == PALE) & (Y > 1860) & (Z < HEAD - 4), along, Z, 8.0, 9.0, 8, 0.7, 5)
    windows((zn == KEEL) & ~up & (np.floor(Z / 9) % 9 < 1) & (P == PALE), along, Z, 11.0, 9.0, 8, 0.8, 6)
    windows(is_('tower') & plainly & (nr[:, 2] < 0.5) & (Z > 9), np.where(np.abs(nr[:, 0]) > 0.5, Y, X), Z, 6.5, 7.5, 4, 0.55, 11)
    windows(is_('works') & plainly & (nr[:, 0] > 0.5), Y, Z, 7.0, 7.5, 5, 0.6, 13)
    # the bridge's own, in one band all round it
    zb = (Z - HEAD) / SMALL
    view = (zn == CITADEL) & (P == PALE) & (Y > 2190) & (Y < 2500) & (zb > 36.5) & (zb < 49.5) & (np.abs(nr[:, 2]) < 0.7)
    face = np.where(np.abs(nr[:, 1]) > np.abs(nr[:, 0]), X, Y)
    lit |= view & ((face / 4.2) % 1 > 0.2) & (np.abs(zb - 43) < 4.6) & (hash2(np.floor(face / 4.2), nr[:, 0] * 0, 5) > 0.08)
    col = np.where(view[:, None], col * 0.22, col)
    strip = is_('works') & (P == GREY) & (nr[:, 0] > 0.5) & (np.abs(Z - 53) < 1.6) & (hash2(np.floor(Y / 26), kd * 1.0, 21) > 0.3)  # a run of lamps along the duct
    glow += (strip * 0.95)[:, None] * WARM
    glow += lit[:, None] * np.where((hash2(np.floor(U / 60), np.floor(V / 40), 8) > 0.75)[:, None], COOL, WARM) * (0.6 + 0.4 * hash2(np.floor(U / 8), np.floor(V / 8), 6))[:, None]
    glow = np.where(port[:, None], 0, glow)
    # small lamps on the decks
    lampy = (decks | below) & (hash2(np.floor(Y / 13), np.floor(X / 13), zn * 1.0 + 3) > 0.9935) & (np.hypot(Y % 13 - 6.5, X % 13 - 6.5) < 1.7)
    glow += (lampy * 0.8)[:, None] * WARM
    row = below & (np.minimum(np.abs(X - 0.80 * WIDE(Y) + 9), np.abs(X - 0.60 * WIDE(Y) - 9)) < 2.6) & (Y > -3200) & (np.abs(Y / 42 % 1 - 0.5) < 0.065) & (hash2(np.floor(Y / 336), np.floor(share / 0.7), 12) > 0.35)  # and in rows along the seams below
    glow += (row * 0.95)[:, None] * WARM
    # the hangars
    bay = P == HANGAR
    strips = (np.abs(Y / 17 % 1 - 0.5) < 0.14) & (np.abs(Z) < 27) | (np.abs(Z - 24) < 2.5)
    glow = np.where(bay[:, None], np.array([0.30, 0.46, 0.72]) * (0.55 + 0.35 * np.clip(Z / 38 + 0.5, 0, 1))[:, None] + strips[:, None] * np.array([0.45, 0.42, 0.30]), glow)
    lip = is_('hangar') & (P != HANGAR) & (np.abs(Y) < 109) & (np.abs(Z) < 40)
    glow += (lip * np.clip(1 - (X + 20) / 80, 0, 1) * 0.42)[:, None] * np.array([0.42, 0.60, 0.90])
    # the engines
    BLUE, WHITE = np.array([0.24, 0.48, 1.0]), np.array([0.90, 0.96, 1.0])
    far = np.hypot(X, Z)
    heat = np.clip(1.12 - (far / 78) ** 3 * 0.75, 0, 1)[:, None]
    glow = np.where((P == FIRE)[:, None], (BLUE * (1 - heat**1.5) + WHITE * heat**1.5) * 0.74, glow)
    within = is_('nozzle') & (P == NOZZLE) & (far < 97) & (Y > -84)
    glow += (within * np.clip(0.45 - Y / 110, 0, 1) * np.where(far < 69 + np.clip(Y + 52, 0, 60) * 0.16, 0.08, 0.45))[:, None] * np.array([0.42, 0.66, 1.0])
    halo = np.clip(1 - far / 208, 0, 1)
    glow = np.where((P == FLARE)[:, None], (halo**2.0 * 0.29)[:, None] * np.array([0.34, 0.58, 1.0]), glow)
    SHINE = np.array([0.30, 0.34, 0.30, 0.12, 0.50, 0.50, 0.2, 0, 0])
    gloss = SHINE[np.clip(P, 0, 8)] * (0.75 + 0.35 * cloud + 0.2 * patch - 0.2 * stain) * np.clip(tone, 0.5, 1.15) * (1 - 0.6 * grit) * (1 - 0.35 * streak) * (1 - 0.35 * upright) + 0.3 * rimlight + 0.2 * sharp
    gloss = np.where(np.isin(P, (FIRE, FLARE)), 0, gloss)
    return col.astype(np.float32), glow.astype(np.float32), gloss.astype(np.float32), (height * fine_ + 0.05 * fleck).astype(np.float32)


line_cap = line((-4262, 1), (-3900, 34), (-1880, 34), (-1879, 0))  # half the width of the red from the point to the first deck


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
step = [np.where(np.linalg.norm(s, axis=1, keepdims=True) > 4 / PPU, 0, s) for s in step]
del ps
n = len(at_)
col, glow, gloss, height = np.zeros((n, 3), np.float32), np.zeros((n, 3), np.float32), np.zeros(n, np.float32), np.zeros(n, np.float32)
for s in range(0, n, 1 << 20):  # a part of the sheet at a time
    i = slice(s, s + (1 << 20))
    for a, b in ((-0.375, -0.125), (0.125, -0.375), (0.375, 0.125), (-0.125, 0.375)):
        for to, more in zip((col, glow, gloss, height), painted(i, pos[i] + step[0][i] * a + step[1][i] * b)):
            to[i] += more * 0.25
hs = sheet(height)[..., 0]
m = (kind < 0) & np.isin(zone, (HULL, BELLY)) & (np.abs(nrm[:, 2]) < 0.94)
m[m] = ((off_edge(HULL_O, pos[m, 0], pos[m, 1]) < 26) & ((zone[m] == BELLY) | (pos[m, 1] < -1190))) | ((np.abs(nrm[m, 2]) < 0.35) & (pos[m, 1] < -1190))
own_ppu = PPU * np.where(kind >= 0, 1.4, 1.0) * np.where(m, DENSE, 1.0)
dx = np.where(same, (np.roll(hs, -1, 1) - np.roll(hs, 1, 1)) * 0.5, 0).ravel()[at_] * own_ppu
dy = np.where(same, (np.roll(hs, -1, 0) - np.roll(hs, 1, 0)) * 0.5, 0).ravel()[at_] * own_ppu
n = np.stack([-dx * 0.7, -dy * 0.7, np.ones_like(dx)], -1)
n /= np.linalg.norm(n, axis=-1, keepdims=True)
round_ = np.where(round_[:, 2:] > 0.2, round_, np.array([0, 0, 1.0]))
n = np.stack([n[:, 0] + round_[:, 0], n[:, 1] + round_[:, 1], n[:, 2] * np.maximum(round_[:, 2], 0.2)], -1)
n = np.where(np.isin(paint, (FIRE, FLARE))[:, None], np.array([0, 0, 1.0]), n)
n /= np.linalg.norm(n, axis=-1, keepdims=True)
say('colour on the decks', [round(float(c), 3) for c in col[(zone > 0) & (zone < 5) & (nrm[:, 2] > 0.6)].mean(0)])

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
MIDDLE = -235  # in the file the ship turns about this y
BONES = [(n, 0 if i else -1, Matrix.Identity(4)) for i, n in enumerate(('Root', 'Hull', 'Collision', 'Lights'))]


def place(name, at, ahead=None, up=(0, 0, 1)):
    """A bone there, and one on the other side for what the ship has two of. The game fires a gun along its bone's x: `ahead`."""
    for n, s in ((name, 1), (name[:-1] + 'L', -1))[: 2 if name.endswith('_R') else 1]:
        m = Matrix.Identity(3)
        if ahead:
            x = Vector((ahead[0] * s, ahead[1], ahead[2])).normalized()
            z = Vector((up[0] * s, up[1], up[2]))
            z = (z - x * x.dot(z)).normalized()
            m = Matrix((x, z.cross(x), z)).transposed()
        BONES.append((n, 0, Matrix.Translation(Vector((at[0] * s, at[1] - MIDDLE, at[2]))) @ m.to_4x4()))


for name, at, ahead, up in BONES_AT:
    place(name, at, ahead, up)
for i, m in enumerate(WHERE['hangar']):
    place(f'HP_HANGAR_{i + 1}_R', m @ Vector((90, 0, 0)), m.col[0].to_3d())
for i, m in enumerate(ONCE['hangar']):
    place(f'HP_HANGAR_{len(WHERE["hangar"]) + i + 1}', m @ Vector((90, 0, 0)), (0, -1, 0), (0, 0, -1))
for i, (x, y, z, size) in enumerate(ENGINES):
    place(f'HP_ENGINE_{i + 1}' + ('_R' if x else ''), (x, y + 20 * size, z))
place('HP_ENGINES', (0, 3560, -60))
place('HP_BRIDGE', (0, 2292, HEAD + 22))
place('HP_SHIELD_R', GLOBE)


def corner_rows(faces, lift=0.0):
    """Position, normal, tangents and texture point of each corner of these faces."""
    n_ = len(me.loops)
    get = lambda src, what, k: (lambda a: (src.foreach_get(what, a), a.reshape(-1, k))[1])(np.empty(len(src) * k, dtype=np.float32))
    vi = np.empty(n_, dtype=np.int32)
    me.loops.foreach_get('vertex_index', vi)
    p, nn, tan, bi = get(me.vertices, 'co', 3)[vi], get(me.loops, 'normal', 3), get(me.loops, 'tangent', 3), -get(me.loops, 'bitangent', 3)
    uv = get(me.uv_layers.active.data, 'uv', 2) * (1, -1) + (0, 1)  # the texture's v runs down
    return vi, p + nn * lift, nn, tan, bi, uv


def pieces(faces, lift=0.0):
    """The whole ship from these faces: the half and its mirror image, and every stock piece in all its places."""
    vi, p, nn, tan, bi, uv = corner_rows(faces, lift)
    got, base = [[], [], [], [], []], 0
    tris = []
    for k in range(-1, len(STOCK)):
        ls = np.flatnonzero(np.repeat(faces & (sf == k), 3))
        if not len(ls):
            continue
        q_ = p[ls].astype(np.float64)
        if k >= 0:
            q_ -= place_of(k)
            q_[np.repeat(pf == FLARE, 3)[ls], 2] -= HIGHER
        key = np.round(np.concatenate([vi[ls, None], nn[ls] * 500, uv[ls] * 60000], 1)).astype(np.int64)
        _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
        inv = inv.reshape(-1, 3)
        rows = [a[first] for a in (q_, nn[ls], tan[ls], bi[ls], uv[ls])]
        for m in [s @ m for m in (WHERE[NAMES[k]] if k >= 0 else [Matrix.Identity(4)]) for s in SIDES] + (ONCE[NAMES[k]] if k >= 0 else []):
            a = np.array(m)
            r3, to = a[:3, :3], a[:3, 3] - (0, MIDDLE, 0)
            unit = lambda v: v / np.maximum(np.linalg.norm(v, axis=1, keepdims=True), 1e-9)
            for g, v in zip(got, (rows[0] @ r3.T + to, unit(rows[1] @ np.linalg.inv(r3)), unit(rows[2] @ r3.T), unit(rows[3] @ r3.T), rows[4])):
                g.append(v)
            tris.append((inv if np.linalg.det(r3) > 0 else inv[:, [0, 2, 1]]) + base)
            base += len(first)
    return np.concatenate(tris), [np.concatenate(g) for g in got]


me.calc_tangents()
BREECH = {'gun': (0, -24.5, 16.92), 'ion': (0, -25, 22)}  # where the barrels of each kind lift
RISE = {'gun': 0.04, 'ion': 0}
SEAT = {n: Matrix.Translation(at) @ Matrix.Rotation(-math.atan(RISE[n]), 4, 'X') for n, at in BREECH.items()}
turning = np.isin(sf, [NAMES.index(n) for n in SEAT])


def of_a_gun(name):
    """A gun's house, and its barrels with their mantlets as they lie on their seat: one shape for all of its kind."""
    k = NAMES.index(name)
    vi, p, nn, tan, bi, uv = corner_rows(None)
    mine = np.flatnonzero(sf == k)
    tri = vi.reshape(-1, 3)[mine]
    lump = np.arange(len(me.vertices))  # what hangs together
    while True:
        least = lump[tri].min(1)
        was = lump.copy()
        np.minimum.at(lump, tri.ravel(), np.repeat(least, 3))
        if (was == lump).all():
            break
    y = p[:, 1].reshape(-1, 3)[mine].max(1) - place_of(k)[1]
    back = np.full(len(lump), -np.inf)
    np.maximum.at(back, lump[tri[:, 0]], y)
    fore = back[lump[tri[:, 0]]] < -25
    got = []
    for faces, seat in ((mine[~fore], Matrix.Identity(4)), (mine[fore], SEAT[name].inverted())):
        ls = (faces[:, None] * 3 + (0, 1, 2)).ravel()
        a = np.array(seat)
        r3 = a[:3, :3]
        key = np.round(np.concatenate([vi[ls, None], nn[ls] * 500, uv[ls] * 60000], 1)).astype(np.int64)
        _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
        c = ls[first]
        got.append((inv.reshape(-1, 3), [(p[c].astype(np.float64) - place_of(k)) @ r3.T + a[:3, 3], nn[c] @ r3.T, tan[c] @ r3.T, bi[c] @ r3.T, uv[c]]))
    say('a', name, len(got[0][0]), 'triangles and its barrels', len(got[1][0]), 'glowing', int((glows & (sf == k)).sum()))
    return got


bright = light.max(-1)
t = uvs().reshape(-1, 3, 2) * (SIZE, -SIZE) + (0, SIZE)
lo_, hi_ = np.floor(t.min(1)).astype(int), np.ceil(t.max(1)).astype(int) + 1
glows = np.array([(bright[b:d, a:c] > 0.12).any() for (a, b), (c, d) in zip(np.clip(lo_, 0, SIZE - 1), hi_)]) | (pf == FLARE)


def hull_shape(bm):
    """What shots and ships run into: the hull, the decks, the keel and the engines, without their fittings."""
    def lump(rings):
        vs = [[bm.verts.new((x, y - MIDDLE, z)) for x, y, z in r] for r in rings]
        m = len(rings[0])
        for a, b in zip(vs, vs[1:]):
            for i in range(m):
                bm.faces.new((a[i], a[(i + 1) % m], b[(i + 1) % m], b[i]))
        bm.faces.new(vs[0])
        bm.faces.new(list(reversed(vs[-1])))

    def across(y, w, rows):
        """A closed section: (share of the half width, height) from the middle of its top round to the middle of its foot."""
        return [(w * u, y, z) for u, z in rows] + [(-w * u, y, z) for u, z in reversed(rows) if u > 0]

    f = float
    rows = []
    for y in (-4262, -3100, -1950, -1100, -140, 660, 1250, 2100, 2640, 2860, 3230):
        w = {660: 890}.get(y, f(WIDE(y)))
        rows.append(across(y, w, [(0, f(RIDGE(y))), (1, f(EDGE(y))), (1, f(LOWEDGE(y))), (0, f(BELLY_Z(y)))]))
    lump(rows)
    for o, f_, h in ((LOWER_O, lower_z, 150), (UPPER_O, upper_z, 160), (CITADEL_O, citadel_z, 140)):
        half_ = [p for p in o if p[0] > 0]
        rows = []
        for x, y in half_:
            if not rows or y > rows[-1][0][1] + 1:
                rows.append(across(y, x, [(0, f(f_(0, y))), (1, f(f_(x, y))), (1, f(f_(x, y)) - h), (0, f(f_(0, y)) - h)]))
        lump(rows)
    lump([across(y, f(KW(y)), [(0.1, f(BELLY_Z(y))), (1, f(BELLY_Z(y))), (0.4, f(DEEPEST(y))), (0.1, f(DEEPEST(y)))]) for y in (-1680, -520, 1000, 2350, 2700)])
    lump([[(x, y, z) for x, z in ((-w, -200), (-w, 170), (w, 170), (w, -200), (0, -330))] for y, w in ((3200, 1050), (3580, 1000))])  # the engines
    lump([[(x, y, z) for x, z in ((-w, FOOT), (-w, HEAD), (w, HEAD), (w, FOOT))] for y, w in ((2240, 80), (2300, 120), (2520, 120))])
    lump([[(x, y, z) for x, z in ((-w, HEAD), (-w, HEAD + 44), (w, HEAD + 44), (w, HEAD))] for y, w in ((2297, 17), (2365, 123), (2415, 123), (2443, 75))])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)


bm = bmesh.new()
hull_shape(bm)
bmesh.ops.triangulate(bm, faces=bm.faces)
bm.normal_update()
cf = np.array([[v.index for v in f.verts] for f in bm.faces])
bm.verts.index_update()
cf = np.array([[v.index for v in f.verts] for f in bm.faces])
cp, cn = np.array([v.co for v in bm.verts]), np.array([v.normal for v in bm.verts])
bm.free()
shape = cf, (cp, cn, np.zeros_like(cp) + (1, 0, 0), np.zeros_like(cp) + (0, 1, 0), np.zeros((len(cp), 2)))
skin = material('MeshBumpColorize.fx', [
    ('Emissive', (0.0, 0.0, 0.0, 0.0)), ('Diffuse', (1.0, 1.0, 1.0, 0.0)), ('Specular', (1.0, 1.0, 1.0, 0.0)), ('Shininess', 32.0),
    ('Colorization', (1.0, 1.0, 1.0, 1.0)), ('UVOffset', (0.0, 0.0, 0.0, 0.0)), ('BaseTexture', NAME + '.DDS'), ('NormalTexture', NAME + '_B.DDS')])
lamps = material('MeshAdditive.fx', [('BaseTexture', NAME + '_L.PNG'), ('UVScrollRate', (0.0, 0.0, 0.0, 0.0)), ('Color', (1.0, 1.0, 1.0, 0.0))])
meshes = [(1, m) for m in meshes_of('Hull', skin, *pieces((pf != FLARE) & ~turning))]
meshes += [(3, m) for m in meshes_of('Lights', lamps, *pieces(glows & ~turning, 1.0))]
meshes += [(2, m) for m in meshes_of('Collision', material('MeshCollision.fx', [('Color', (0.0, 0.0, 1.0, 0.5))]), *shape, hidden=True, collision=True)]
# never drawn: that there is one tells the game the hull may shade itself (model.js), as the mod's ships do
meshes += [(1, m) for m in meshes_of('Shadow', material('MeshShadowVolume.fx', [('DebugColor', (0.0, 1.0, 1.0, 1.0))]), *shape)]
guns = {n: [meshes_of(part, skin, *shape_)[0] for part, shape_ in zip(('Turret', 'Barrels'), of_a_gun(n))] for n in SEAT}
flip = Matrix.Diagonal((-1, 1, 1, 1))
for name, kind, m in TURN:
    for n, m_ in ((name, m), (name.replace('_R', '_L'), flip @ m @ flip)):
        BONES.append((n, 0, Matrix.Translation((0, -MIDDLE, 0)) @ m_))
        BONES.append((n + 'B', len(BONES) - 1, SEAT[kind]))
        meshes += [(len(BONES) - 2, guns[kind][0]), (len(BONES) - 1, guns[kind][1])]
say(2 * len(TURN), 'guns that turn')
joins = chunk(0x601, mini(1, struct.pack('<I', len(meshes))) + mini(4, struct.pack('<I', 0)))
for i, (b, _) in enumerate(meshes):
    joins += chunk(0x602, mini(2, struct.pack('<I', i)) + mini(3, struct.pack('<I', b)))
data = chunk(0x200, chunk(0x201, struct.pack('<I', len(BONES)) + b'\0' * 124) + b''.join(bone_chunk(n, p, [list(r_) for r_ in m[:3]]) for n, p, m in BONES), True)
data += b''.join(m for _, m in meshes) + chunk(0x600, joins, True)
with open(os.path.join(OUT, NAME + '.ALO'), 'wb') as f:
    f.write(data)
say(NAME + '.ALO', len(data) // 1024, 'KB; bones', ' '.join(b[0] for b in BONES[4:]))
