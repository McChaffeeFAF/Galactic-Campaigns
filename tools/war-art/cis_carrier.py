# Galactic War fork (GPL-3.0-or-later): the Dissident, a Separatist carrier and flak ship, modelled and painted from nothing (decisions
# 462 and 473).
#
#   blender -b --factory-startup -t 4 --python tools/war-art/cis_carrier.py
#
# Writes public/war-art/WAR_DISSIDENT.ALO (the game's model format, which public/js/alo.js reads) and its textures. No game or mod data
# goes in: the shapes are the numbers below. The bow is at -Y, up is +Z, one unit is one of the game's; her hull is 570 units,
# about 1,195 m by the measure of the Intransigent (763 units, 1,600 m), and she is 590 over all, from the nose to the fins' last tips.
#
# One slim closed hull, long and smooth as the old Separatist ships were: it swells before the shoulders, tapers to a closed round nose and
# has a keel below; their mast stands on its back; from its shoulders two arms sweep
# back. Each arm is armour and flak along its outer edge and open racks of droids along its inner one. Two hangars open astern where the
# arms leave the shoulders, into the space between arms and hull, and two gantries cross that space on each side: they carry droids
# between the racks and the hull. A third hangar lies in her belly.
#
# The surfaces are Bodies (cis_destroyer.py): P the slim hull, R the root (both shoulders), A an arm; armour, frames and machinery lie on
# them. Half the ship (x >= 0) is built and stands there twice. How a ship is put together is in cis_kit.py.
#
# Whenever the model was built again, run turret_clearance.mjs and part_places.mjs (both in this folder).
#
# SHAPE_ONLY=<folder> renders the bare shape there and stops (SHAPE_VIEWS=<names> fewer, SAMPLES=<n>, WIDE=<pixels>); SHIP_OUT=<folder>
# writes the files there; SHEET=<n> a smaller sheet.
import math, os, random, sys
from types import SimpleNamespace

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.dont_write_bytecode = True
import cis_kit as K
from cis_kit import *

NAME = 'WAR_DISSIDENT'
random.seed(473)
OTHER, PROW, ROOT, ARM, GANTRY, FIN, MAST, SPINE, BAY, DOME, SIGN = range(11)  # pen.zone

# ---- the hull's surfaces ----------------------------------------------------------------------------------------------------
BOW = -286
P = Body(0, curve([(-286, 7.4), (-279, 10.6), (-266, 14.2), (-250, 17.4), (-225, 21.8), (-195, 25.6), (-165, 26.6), (-135, 25.0), (-108, 23.0), (-80, 23.6), (-20, 26), (60, 25), (130, 27), (200, 32), (245, 31), (262, 28)]), 0, 1.5,
         curve([(-286, 6.0), (-278, 8.4), (-262, 11.2), (-235, 14.8), (-195, 18.8), (-165, 19.6), (-130, 18.4), (-100, 18.4), (0, 22), (100, 22), (200, 28), (245, 27), (262, 24)]),
         curve([(-286, 6.2), (-278, 9.6), (-262, 14.4), (-235, 20.6), (-200, 25.6), (-170, 26.2), (-135, 21.8), (-110, 19), (0, 20), (100, 20), (200, 25), (245, 24), (262, 21)]),
         lens(0.001, 0, 2.0, 0.52), lens(0.001, 0, 1.7, 0.62))

xo = curve([(-104, 25), (-88, 45), (-52, 74), (0, 105), (70, 136), (150, 157), (225, 165), (268, 162), (284, 155)])
xi = curve([(24, 58), (60, 72.5), (90, 82.5), (150, 100.5), (220, 114.5), (250, 121), (284, 133)])
rim = curve([(-104, 1.5), (26, 2.4), (284, 3)])
high = curve([(-104, 17), (-40, 23), (26, 22.5), (80, 20.5), (160, 17), (250, 14), (284, 9)])
low = curve([(-104, 15), (-40, 19), (26, 18), (80, 16), (160, 13.5), (250, 11), (284, 7)])
R = Body(0, xo, 0, rim, high, low, lens(0.001, 0, 2.0, 0.7))


def arm_shape(y, u):
    """The root's own section where the arm leaves it, a blade's further aft."""
    x = float(xi(y) + (xo(y) - xi(y)) * u)
    s = min(max((y - 26) / 70, 0), 1)
    s = s * s * (3 - 2 * s)
    root = max(0.0, 1 - (x / float(xo(y))) ** 2) ** 0.7
    return root * (1 - s) + s * lens(0.45, 0.78, 2, 0.7)(y, u)


A = Body(xi, xo, 0, rim, high, low, arm_shape)
RACKS = (34.0, 238.0)
wide = lambda y: float(xo(y) - xi(y))
OPEN = 28.5  # how far the racks reach in from the inner edge
cut = lambda y: OPEN / wide(y)
across = lambda x: (lambda y: (x - float(A.xi(y))) / wide(y))  # a line at so many units from the middle, on the arm
root_u = lambda x: (lambda y: x / float(xo(y)))
q_in = lambda y: float(A.X(y, cut(y))) - 3
Q = Body(q_in, xo, 0, rim, high, low, lambda y, u: arm_shape(y, (q_in(y) + (float(xo(y)) - q_in(y)) * u - float(xi(y))) / wide(y)))  # the armoured half
MID = -0.08  # (a slab across the middle line: it is cut there, and has no seam)
MOUTH = (28.0, 59.0, -9.5, 11.5)  # a hangar's mouth: from, to, floor, roof
DEEP = -22.0  # and how far forward it goes


_m, _f, _g = P.Zt(140, 0), A.Zt(225, 0.6), A.Zl(225, 0.6)
MAST_AT = [(0, 127, 155, _m - 2, 6), (0, 137, 158, _m + 34, 4.6), (0, 149, 164, _m + 78, 3.5), (0, 157, 168, _m + 110, 2.8)]
FIN_UP = [(149, 182, 274, _f - 8, 12), (152.5, 198, 277, 38, 10), (159, 226, 286, 84, 8), (164.5, 254, 299, 128, 5.5)]
FIN_DOWN = [(149, 200, 268, _g + 7, 10), (153, 216, 274, -36, 8), (159, 240, 288, -66, 5)]
for _side in ('top', 'low'):  # round the slim hull a place is told by its angle: 0 on her back, 1 at the seam along her side
    setattr(P, _side, Surf((lambda f: lambda y, t: f(y, math.sin(t * math.pi / 2)))(getattr(P, _side).f), getattr(P, _side).ref))


def prow():
    """The slim closed hull ahead of the shoulders."""
    pen.zone = PROW
    cols = (MID, 0.30, 0.64, 1.0)
    P.core([*np.linspace(BOW + 0.6, BOW + 30, 9), *np.linspace(BOW + 40, 258, 30)], 4.5)
    ys = [-259, -212, -160, -112, -70]
    for i, (a, b) in enumerate(zip(ys, ys[1:])):
        for j, (c, d) in enumerate(zip(cols, cols[1:])):
            for S in (P.top, P.low):
                plate(S, a, b, c, d, 0.9 * ((i + j) % 2), 7, slant=(0 if i == 0 else 9, 9), step=26)
    # its tip: one cast piece, closed and round, with a shallow dome for a face, and four small ports behind it
    pen.fine = 1.3
    for S in (P.top, P.low):
        plate(S, BOW, -260, MID, 1.0, 0.9, 5, gap=0.6, bevel=0.5, step=5, nt=12)
        plate(S, -274, -262, 0.42, 0.68, 2.0, 4, tone=STEEL, bevel=0.7, step=6, nt=4)
        plate(S, -272, -264, 0.47, 0.63, 2.3, 3, tone=GLASS, bevel=0.2, step=6, nt=4)
        plate(S, -280, -259, MID, 0.24, 2.4, 4, bevel=1.2, step=5, nt=4)
    plate(P.edge, BOW, -260, 0, 1, 0.8, 4, gap=0.6, bevel=0.2, step=5, nt=2)
    turn([(7.6, -283.5), (8.1, -285.6), (7.5, -287.6), (6.3, -289.4), (5.0, -290.5), (4.3, -290.8), (3.2, -291.2), (1.7, -291.5), (0, -291.6)], (0, 0, 0), (0, 1, 0), TAN, 32)
    pen.fine = 1.0
    for a, b in ((-256, -226), (-224, -208)):  # a second skin behind it
        plate(P.top, a, b, MID, 0.276, 3.2, 5, bevel=1.8, step=12)
    plate(P.low, -256, -204, MID, 0.234, 3.0, 5, bevel=1.8, step=12)
    plate(P.low, -254, -208, MID, 0.10, 5.6, 6, bevel=1.6, step=9)  # her keel, ahead of the gun below and behind it
    plate(P.low, -160, -74, MID, 0.10, 6.4, 6, bevel=1.6, step=12)
    # a gun deck on its back and one below, for the medium guns
    plate(P.top, -206, -122, MID, 0.333, 3.6, 6, tone=BLUE, bevel=2.0, step=16)
    plate(P.low, -202, -164, MID, 0.319, 3.0, 6, tone=BLUE, bevel=2.0, step=16)
    pen.zone = OTHER


def shoulders():
    """The root of both arms: one low bowed plate over the hull, the bridge on it, a hangar's mouth in its after edge each side."""
    pen.zone = ROOT
    x0, x1, z0, z1 = MOUTH
    R.core([*np.linspace(-101, DEEP - 3, 10)], 6)
    ys = np.linspace(DEEP - 3, 24, 6)

    def halves(y, s):  # its core past there: over the hangar and under it
        us = np.linspace(0, 1, 10)
        S = R.top if s > 0 else R.low
        skin_ = [S.f(y, u) - Vector((0, 0, s * 6)) for u in us]
        skin_ = [Vector((min(p.x, float(xo(y)) - 6), y, p.z if s * p.z > 1 else s)) for p in skin_]
        roof = z1 if s > 0 else z0
        return skin_ + [Vector((float(xo(y)) - 6, y, 0)), Vector((x1, y, 0)), Vector((x1, y, roof)), Vector((x0, y, roof)), Vector((x0, y, 0)), Vector((0, y, 0))]
    for s in (1, -1):
        loft([halves(y, s) for y in ys], CORE)
    ys = [-103, -66, -28, 25]
    cols = (MID, 0.33, 0.66)
    for i, (a, b) in enumerate(zip(ys, ys[1:])):
        for j, (c, d) in enumerate(zip(cols, (*cols[1:], 1.0))):
            for S in (R.top, R.low):
                if S is R.low and j == 0 and i > 0:
                    continue  # (the belly hangar)
                plate(S, a, b, c, d, 0.9 * ((i + j) % 2), 7, slant=(0 if i == 0 else 10, 0 if i == 2 else 10), step=14)
    for a, b in ((-101, -66), (-64, -28), (-26, 25)):
        plate(R.edge, a, b, 0, 1, 0.4, 6, bevel=0.8, nt=2)
    # a slab for the emblem on each shoulder
    pen.fine, pen.zone = 1.7, SIGN
    plate(R.top, -36, 6, root_u(33), root_u(71), 4, 6, bevel=2.2, step=12)
    pen.fine, pen.zone = 1.0, ROOT
    plate(R.low, -38, 6, root_u(35), root_u(64), 3.4, 6, bevel=2.2, step=12)
    # the brow and the sill of the hangar's mouth, and its jambs
    for S, h in ((R.top, 3.0), (R.low, 2.4)):
        plate(S, 11, 27, root_u(24), root_u(66), h, 8, bevel=1.8, step=12)
    for x in (x0 - 2.6, x1 + 2.6):
        box((x, 23.5, (z0 + z1) / 2), (5, 8, z1 - z0 + 4), TAN, None, 1.0)
    box(((x0 + x1) / 2, 24, z1 + 1.6), (x1 - x0 + 8, 7, 3.6), STEEL, None, 0.8)
    box(((x0 + x1) / 2, 24, z0 - 1.6), (x1 - x0 + 8, 8, 3.6), STEEL, None, 0.8)
    for S, B in ((R.top, A.top), (R.low, A.low)):  # a collar where the arm leaves the root
        plate(S, 13, 26, root_u(66), 0.985, 3.0, 8, gap=0.4, bevel=1.4, step=12)
        plate(B, 26, 35, across(66), 0.985, 3.0, 8, gap=0.4, bevel=1.4, step=12)
    # inside it: walls with machinery, rails under its roof, droids ready to go
    pen.zone, pen.fine = BAY, 0.9
    c = [(x0, z0), (x1, z0), (x1, z1), (x0, z1)]
    bm = bmesh.new()
    v = [[bm.verts.new((x, y, z)) for x, z in c] for y in (24, DEEP)]
    for i in range(4):
        bm.faces.new((v[0][i], v[0][(i + 1) % 4], v[1][(i + 1) % 4], v[1][i]))
    bm.faces.new(v[1])
    bm.normal_update()
    mid = Vector(((x0 + x1) / 2, 0, (z0 + z1) / 2))
    if list(bm.faces)[0].normal.dot(mid - list(bm.faces)[0].calc_center_median()) < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
    add(bm, WORKS, 0, False)
    wall = Surf(lambda y, t: Vector((x0 + (x1 - x0) * t, DEEP + 0.5, z0 + (z1 - z0) * (y + 20) / 40)), (0, 1, 0))
    works(wall, -18, 18, 0.05, 0.95, 91, 0.6, 3.2, 0.8, 0.9, 1)
    plate(wall, -15, 11, 0.32, 0.68, 2.4, 2, tone=STEEL, bevel=0.8, nt=2, step=30)
    plate(wall, -13, 9, 0.36, 0.64, 3.0, 2, bevel=0.6, nt=2, step=30)
    plate(Surf(lambda y, t: Vector((x0 + (x1 - x0) * t, y, z0)), (0, 0, 1)), DEEP + 1, 24, 0.02, 0.98, 0.7, 0.6, gap=0.2, tone=STEEL, bevel=0.2, nt=2, step=60)  # its deck
    for y in (-14, -4, 6, 16):
        for x in (x0 + 0.8, x1 - 0.8):
            box((x, y, (z0 + z1) / 2), (2.4, 3, z1 - z0 - 1), STEEL)
        box(((x0 + x1) / 2, y, z1 - 0.9), (x1 - x0 - 1, 3, 2.2), STEEL)
    for x in (36.2, 43.5, 50.8):
        box((x, 1, z1 - 2.6), (1.4, 42, 1.4), METAL)
    pen.fine = 1.0
    for x in (36.2, 50.8):
        for y in (13.5,):
            DROIDS.append(Matrix.Translation((x, y, 0.4)) @ Matrix.Rotation(math.pi, 4, 'Z'))
            for d in (-4.5, 2.5):  # they hang from a clamp on a rail
                box((x, y + d, 5.2), (1.4, 1.6, 7.6), METAL)
            box((x, y - 1, 8.8), (2.2, 11, 1.6), STEEL)
    # the bridge
    pen.zone, pen.fine = DOME, 1.3
    blister(14, -99, -40, R.Zt(-70, 0) + 1.4, 14)
    pen.fine = 1.0
    # long steps down her back behind it
    pen.zone = SPINE
    for S, h in ((R.top, 5.5), (R.top, 9.5)):
        plate(S, -34 if h < 6 else -28, 26 if h < 6 else 20, MID, 0.215 if h < 6 else 0.15, h, 6, bevel=2.2, step=14)
    pen.zone = OTHER


def mast():
    """The old ships' mast: one slim raked blade with yards across it, and a cluster of aerials for a top."""
    st = [np.array(s, float) for s in MAST_AT]
    at = lambda v: [float(np.interp(v, np.linspace(0, 1, len(st)), [s[i] for s in st])) for i in range(1, 5)]

    def ring(v, o=0.0, a=0.0, b=1.0):
        y0, y1, z, w = at(v)
        w = w / 2 + o
        return [Vector((x * w, y0 + (y1 - y0) * (a + (b - a) * c) + (o if c > 0.5 else -o), z)) for x, c in ((0.12, 0), (0.8, 0.14), (1, 0.4), (0.8, 0.8), (0.3, 1), (-0.3, 1), (-0.8, 0.8), (-1, 0.4), (-0.8, 0.14), (-0.12, 0))]
    loft([ring(v) for v in np.linspace(0, 1, 9)], TAN)
    for v in (0.34, 0.62, 0.985):  # collars
        loft([ring(v + d, 0.8) for d in (-0.014, 0.014)], STEEL)
    loft([ring(v, 0.45, 0.56, 0.86) for v in np.linspace(0.06, 0.31, 4)], STEEL)  # a cable's trunk up its flank
    for v, l in ((0.36, 9), (0.64, 12)):  # yards
        y0, y1, z, _ = at(v)
        y = y0 + (y1 - y0) * 0.45
        tube(Vector((0, y, z)), Vector((l, y + 2.5, z + 1.2)), 0.85, METAL, 6, 0.5)
        tube(Vector((l * 0.92, y + 2.3, z - 3)), Vector((l * 0.92, y + 2.3, z + 6)), 0.45, METAL, 5, 0.7)
    y0, y1, z, _ = at(1)
    y = (y0 + y1) / 2
    box((0, y, z + 1.4), (5, 12, 2.6), STEEL, None, 0.7)
    for x, dy, l, r in ((0, -4.5, 30, 0.85), (0, 5, 21, 0.7), (2.2, 0.5, 25, 0.6)):  # the cluster
        tube(Vector((x, y + dy, z + 2)), Vector((x * 1.6, y + dy + 1.5, z + l)), r, METAL, 6, 0.35)
    tube(Vector((0, y - 6, z + 1.6)), Vector((0, y - 24, z + 1.2)), 0.7, METAL, 6, 0.4)
    c = Vector((0, y - 1, z + 11))  # a small dish among them, looking ahead
    turn([(0.8, 1.6), (3.4, 0.4), (4.4, -1.2), (4.0, -1.2), (2.6, -0.1), (0, 0.4)], c, (0, 1, 0), TAN, 14)


def spine():
    """The hull behind the shoulders: long smooth leaves, the mast, a shield's dome, the engine's block."""
    pen.zone = SPINE
    ys = [22, 80, 140, 200, 260]
    cols = (MID, 0.30, 0.64, 1.0)
    for i, (a, b) in enumerate(zip(ys, ys[1:])):
        for j, (c, d) in enumerate(zip(cols, cols[1:])):
            for S in (P.top, P.low):
                plate(S, a, b, c, d, 0.9 * ((i + j) % 2), 7, slant=(0 if i == 0 else 10, 0 if i == 3 else 10), step=24)
    plate(P.top, 24, 100, MID, 0.304, 4.0, 6, bevel=2.2, step=20)
    plate(P.low, 60, 190, MID, 0.29, 3.6, 6, bevel=2.2, step=20)
    plate(P.low, 72, 176, MID, 0.141, 7.4, 5, bevel=2.0, step=20)  # her keel
    c = Vector((0, 74, P.Zt(74, 0) + 3.8))  # the shield's dome
    turn([(11.4, -3), (11.4, 1.6), (10.2, 2.8), (9.2, 2.8)], c, (0, 0, 1), STEEL, 24)
    turn([(9.4, 0), (9.0, 2.6), (7.2, 4.6), (4.0, 5.8), (0, 6.2)], c, (0, 0, 1), TAN, 24)
    for i in range(4):  # eight ribs hold it down
        a = math.pi * i / 4
        band([c + Vector((math.cos(a) * r_, math.sin(a) * r_, z_)) for r_, z_ in ((10, 1.4), (8.6, 3.4), (5.6, 5.4), (0.01, 6.3))], [Vector((math.cos(a) * n_, math.sin(a) * n_, 1)).normalized() for n_ in (2, 1, 0.4, 0)], 1.5, 1.4, STEEL, 0.5)
        band([c + Vector((-math.cos(a) * r_, -math.sin(a) * r_, z_)) for r_, z_ in ((10, 1.4), (8.6, 3.4), (5.6, 5.4), (0.01, 6.3))], [Vector((-math.cos(a) * n_, -math.sin(a) * n_, 1)).normalized() for n_ in (2, 1, 0.4, 0)], 1.5, 1.4, STEEL, 0.5)
    louvres(P.top, 200, 246, 0.154, 0.459, 6, 0.6)
    plate(P.top, 186, 252, MID, 0.109, 5.5, 6, tone=STEEL, bevel=1.6, nt=2, step=22)
    # the old ships' mast
    pen.zone = MAST
    plate(P.top, 112, 170, MID, 0.221, 6.0, 6, bevel=2.4, step=20)
    mast()
    pen.zone = SPINE
    # her stern
    y = 270.0
    lip(P, 257, 9, 0.5, inset=5, tone=TAN)
    r, l, z = 22.0, 26.0, 1.0
    turn([(r * 0.80, -l), (r * 0.98, -l + 3), (r * 0.98, -l * 0.45), (r * 0.92, -l * 0.38), (r * 0.92, -l * 0.12), (r * 0.98, 0), (r * 1.05, l * 0.38), (r, l * 0.44), (r * 0.90, l * 0.42), (r * 0.78, l * 0.05), (r * 0.70, -l * 0.25)], (0, y, z), (0, 1, 0), NOZZLE, 32, True)
    for i in range(12):
        a = 2 * math.pi * (i + 0.5) / 12
        box((math.cos(a) * r, y + 1, z + math.sin(a) * r), (4.6, l * 0.46, 2.2), STEEL, Matrix.Rotation(-(a - math.pi / 2), 3, 'Y'), 0.3)
    turn([(r * 0.30, -l * 0.3), (r * 0.27, -l * 0.02), (r * 0.15, l * 0.15), (0, l * 0.18)], (0, y, z), (0, 1, 0), NOZZLE, 14)
    for i in range(8):
        a = 2 * math.pi * (i + 0.5) / 8
        box((math.cos(a) * r * 0.48, y - l * 0.12, z + math.sin(a) * r * 0.48), (1.4, l * 0.2, r * 0.46), NOZZLE, Matrix.Rotation(-(a - math.pi / 2), 3, 'Y'))
    fire(0, y - l * 0.24, z, r * 0.76, r * 0.76, 24, 2, y + l * 0.44 + 0.7)
    pen.zone = OTHER


def belly():
    """The third hangar: a long framed well in her belly, between the shoulders."""
    pen.zone, pen.fine = BAY, 0.8
    u1 = lambda y: 24 / float(xo(y))
    deep_ = Surf(lambda y, t: Vector((22 * t, y, R.Zl(y, 22 * t / float(xo(y))) + 3.4)), (0, 0, -1))  # below the slim hull's own core
    plate(deep_, -62, 22, MID, 1, 0.3, 2.5, tone=STEEL, bevel=0.3, step=14)
    works(deep_, -58, 16, 0.05, 0.92, 5, 0.6, 3.4, 0.7, 1.4, 2)
    for y in (-60, -45, -30, -15, 0, 16):
        us = np.linspace(0, u1(y), 5)
        band([R.low.f(y, u) for u in us], [R.low.n(y, max(u, 0.01)) for u in us], 7 if y in (-60, 16) else 3.6, 6.5, STEEL, 0.6)
    pen.zone, pen.fine = ROOT, 1.0
    plate(R.low, -70, -56, MID, 0.36, 1.8, 8, nt=4)
    plate(R.low, 12, 26, MID, 0.30, 1.6, 8, nt=4)
    for a, b in ((-64, -22), (-20, 24)):
        plate(R.low, a, b, root_u(20), lambda y: max(30, 0.33 * float(xo(y)) + 1.5) / float(xo(y)), 3.6, 8, bevel=1.8, step=12)
    pen.zone = OTHER


def arm():
    """Armour and flak along the outer edge, open racks along the inner one."""
    pen.zone = ARM
    Q.core([25, *np.linspace(34, 236, 22), 238], 5)
    A.core([238, 246, 256, 266, 280], 5)
    ys = [27, 68, 108, 148, 190, 238]
    for i, (a, b) in enumerate(zip(ys, ys[1:])):
        for S in (A.top, A.low):
            sl = (0 if i == 0 else 8, 0 if i == 4 else 8)
            plate(S, a, b, cut, 0.79, 0.9 * (i % 2), 8, slant=sl, step=20)
            plate(S, a, b, 0.79, 1.0, 0.9 * (i % 2 == 0), 6, slant=sl, step=20)
        plate(A.edge, a, b, 0, 1, 0.3, 5, bevel=0.8, nt=2, step=20)
    for S in (A.top, A.low):  # the tip, which carries the fin and an engine
        plate(S, 239, 282, 0.0, 0.34, 0.6, 7, step=12)
        plate(S, 239, 282, 0.34, 0.80, 0, 7, step=12)
        plate(S, 239, 282, 0.80, 1.0, 0.6, 6, step=12)
    plate(A.edge, 239, 282, 0, 1, 0.3, 5, bevel=0.8, nt=2, step=12)
    plate(A.inn, 239, 282, 0, 1, 0.3, 5, bevel=0.8, nt=2, step=12)
    # the racks: slim ribs from the armour round the inner edge and back
    pen.fine = 0.8
    n = 13
    y0, y1 = RACKS
    at = lambda i: y0 + (y1 - y0) * i / n
    for i in range(n + 1):
        y, big = at(i), i in (0, 4, 8, n)
        us = np.linspace(cut(y), 0.03, 6)
        for S in (A.top, A.low):
            top_ = S is A.top
            band([S.f(y, u) for u in us], [S.n(y, max(u, 0.05)) for u in us], 5.4 if big else 3.2 if top_ else 3.5, 9 if big else 4.5 if top_ else 6, RIB, 1.8 if big else 0.4)
        p, q = A.top.f(y, 0.03), A.low.f(y, 0.03)  # round the inner edge
        box(((p.x + q.x) / 2 - 0.2, y, (p.z + q.z) / 2), (5 if big else 3.6, 5.4 if big else 3.5, p.z - q.z + (3 if big else 0)), RIB, None, 0.5)
        if big and 0 < i < n:
            u = cut(y) * 0.52
            tube(A.top.at(y, u, -6), A.low.at(y, u, -6), 1.5, METAL, 6)
    # rails along the inner edge, above and below
    for S, s in ((A.top, 1), (A.low, -1)):
        loft([[S.f(y, 0.03) + Vector((a, 0, b * s)) for a, b in ((-1.8, -2.6), (-1.8, 0.8), (2.2, 0.8), (2.2, -2.6))] for y in np.linspace(y0 - 2, y1 + 2, 26)], TAN)

    def rack(S, y, u, deep_):
        return S.f(y, u) - S.n(y, u) * deep_
    for S, lift, slide in ((A.top, 3.6, {0: 0.7, 3: -0.4, 4: 0.6, 7: -0.5, 8: 0.5, 12: -0.5}), (A.low, 5.0, {0: 0.6, 3: -0.3, 4: 0.5, 7: -0.35, 8: 0.5, 12: -0.35})):  # clear of the broad ribs
        for i in range(n):
            y = (at(i) + at(i + 1)) / 2 + slide.get(i, 0)
            u = 13.4 / wide(y)
            out = (rack(S, y, u - 0.04, 0) - rack(S, y, u + 0.04, 0)).normalized()  # noses to the inner edge
            up = S.n(y, u)
            up = (up - out * up.dot(out)).normalized()
            DROIDS.append(Matrix.Translation(rack(S, y, u, lift)) @ Matrix((out, up.cross(out), up)).transposed().to_4x4() @ Matrix.Rotation(math.pi / 2, 4, 'Z'))
        for x in (7.5, 19):  # what they lie on
            loft([[rack(S, y, x / wide(y), lift + 4.0) + Vector((c, 0, d)) for c, d in ((-1.3, -0.8), (1.3, -0.8), (1.3, 0.8), (-1.3, 0.8))] for y in np.linspace(y0, y1, 14)], CORE)
    # the armour's inner wall behind them, with a lit gallery
    wall = Surf(lambda y, t: Vector((float(A.X(y, cut(y))) + 1.2, y, A.Zl(y, cut(y)) + 5 + (A.Zt(y, cut(y)) - A.Zl(y, cut(y)) - 10) * t)), (-1, 0, 0))
    pen.fine = 0.6
    works(wall, y0 + 2, y1 - 2, 0.03, 0.36, 81, 1.2, 4, 0.8, 1.0, 1)
    works(wall, y0 + 2, y1 - 2, 0.64, 0.97, 82, 1.2, 4, 0.8, 1.0, 1)
    plate(wall, y0 + 2, y1 - 2, 0.40, 0.60, 3.0, 4, tone=STEEL, bevel=0.6, nt=2, step=30)
    pen.fine = 1.0
    # the gun decks, stepped, above and below
    for S in (A.top, A.low):
        for a, b in ((40, 116), (124, 176)) if S is A.top else ((40, 104), (116, 176)):
            plate(S, a, b, lambda y: cut(y) + 5 / wide(y), lambda y: 1 - 4.5 / wide(y), 3.6, 5, tone=BLUE, bevel=2.0, step=16)
    # the engine in the tip
    x, z, y, r = 143.5, 0.8, 288.0, 9.0
    lip(A, 279, 7, 0.4, inset=3.4, tone=TAN)
    turn([(r * 0.7, -16), (r * 1.06, -14), (r * 1.06, -7), (r * 0.94, -6), (r * 0.94, 1), (r * 1.06, 2), (r * 1.06, 6), (r * 0.86, 6), (r * 0.72, -4)], (x, y, z), (0, 1, 0), NOZZLE, 20, True)
    turn([(r * 0.28, -5), (r * 0.24, 0), (0, 3)], (x, y, z), (0, 1, 0), NOZZLE, 10)
    fire(x, y - 3.8, z, r * 0.74, r * 0.74, 14, 2, y + 6.7)
    # fins
    pen.zone = FIN
    fin(FIN_UP, pod=(4.4, 24, 20), rungs=11, cheek=(0.12, 0.56))
    plate(A.top, 180, 276, across(142), across(157), 4, 5, bevel=2.2, step=16)
    fin(FIN_DOWN, rungs=6)
    plate(A.low, 196, 270, across(146.5), across(157), 3.4, 5, bevel=2.2, step=16)
    pen.zone = OTHER


GANTRIES = ((122.0, 23.0), (190.0, 20.0))  # where each leaves the hull, and how broad it is
SKEW = 12.0  # how far aft it has run at the arm


def gantries():
    """Between the hull and each arm's racks: two plated beams with a conveyor between them, droids on it."""
    for yc, w in GANTRIES:
        pen.zone = GANTRY
        x0 = float(P.xo(yc)) - 5
        x1 = float(xi(yc + SKEW)) + 3
        at = lambda s, o=0.0, z=0.0: Vector((x0 + (x1 - x0) * s, yc + SKEW * s + o, 2.0 + 2.2 * math.sin(math.pi * s) + z))
        for sgn in (-1, 1):
            o = sgn * (w / 2 - 2.2)
            loft([[at(s, o + a, b) for a, b in ((-1.6, -5.4), (1.6, -5.4), (1.6, 5.0), (-1.6, 5.0))] for s in np.linspace(0, 1, 8)], STEEL)
            for i in range(3):  # its armour, in three lengths
                a, b = 0.03 + i * 0.316, 0.03 + (i + 1) * 0.316 - 0.02
                loft([[at(s, o + u, v) for u, v in ((-2.7, -6.6), (2.7, -6.6), (2.7, 6.4), (-2.7, 6.4))] for s in np.linspace(a, b, 4)], TAN, 0.9)
        length = (at(1) - at(0)).length
        pen.fine = 0.8
        n = int(length / 9)
        for i in range(n + 1):  # cross bars under the conveyor
            s = 0.05 + 0.9 * i / n
            loft([[at(s + d, o, z) for o, z in ((-w / 2 + 3, -4.6), (w / 2 - 3, -4.6), (w / 2 - 3, -2.4), (-w / 2 + 3, -2.4))] for d in (-0.014, 0.014)], STEEL)
        for o in (-2.6, 2.6):
            loft([[at(s, o + a, b) for a, b in ((-0.8, -2.6), (0.8, -2.6), (0.8, -1.2), (-0.8, -1.2))] for s in np.linspace(0.02, 0.98, 8)], METAL)
        pen.fine = 1.0
        m = int((length - 14) / 23)
        way = (at(0.6) - at(0.4)).normalized()
        for k in range(m):
            s = (length / 2 + 2 + (k - (m - 1) / 2) * 23.0) / length  # (clear of the housing at the hull)
            up = Vector((0, 0, 1))
            side = up.cross(way).normalized()
            DROIDS.append(Matrix.Translation(at(s, 0, 1.6)) @ Matrix((way, side, way.cross(side))).transposed().to_4x4() @ Matrix.Rotation(math.pi / 2, 4, 'Z'))
        # where it meets the hull and the arm
        turn_ = Matrix.Rotation(math.atan2(SKEW, x1 - x0), 3, 'Z')
        box(at(0.045), (9, w + 9, 17), TAN, turn_, 1.6)
        box(at(0.955, 0, -1.4), (8, w + 7, 15), TAN, turn_, 1.6)
        pen.zone = OTHER


def stamps():
    """The guns and the droid, each built once."""
    STAMPS.update(medium=(1, 500), flak=(3, 700), droid=(5, 900))
    BREECH.update(medium=(0, -3.6, 3.0), flak=(0, -1.6, 2.7))
    LONG.update(medium=21.0, flak=9.0)
    pen.fine = 1.5
    for kind, (k, x0) in STAMPS.items():
        o = Vector((x0, 0, AWAY))
        q = lambda a, b, c: o + Vector((a, b, c))
        pen.gun = k
        if kind == 'medium':  # a round-shouldered turret with two barrels
            turn([(5.8, 0.1), (5.8, 1.4), (5.2, 3.6), (3.4, 5.4), (0, 6.0)], o, (0, 0, 1), TAN, 14)
            box(q(0, -3.4, 2.9), (6.6, 4.2, 4.0), TAN, None, 0.6)
            box(q(0, 2.6, 4.6), (3.4, 4.0, 2.2), BLUE, None, 0.4)
            pen.gun = k + 1
            b = Vector(BREECH[kind]) + o
            for s in (-1.9, 1.9):
                turn([(1.25, -0.5), (1.25, 5.5), (0.75, 6.0), (0.62, 17.6), (0.98, 18.0), (0.98, 21), (0.45, 21), (0, 20)], b + Vector((s, 0, 0)), (0, -1, 0), METAL, 8)
        elif kind == 'flak':  # a low drum with a cheek each side and four short barrels
            turn([(4.6, 0.1), (4.6, 1.6), (3.8, 3.6), (2.0, 4.7), (0, 4.9)], o, (0, 0, 1), TAN, 12)
            for s in (-1, 1):
                box(q(s * 3.9, -0.6, 2.6), (1.4, 5.4, 3.0), BLUE, None, 0.4)
            pen.gun = k + 1
            b = Vector(BREECH[kind]) + o
            for s in (-1.5, 1.5):
                for z in (-0.65, 0.75):
                    turn([(0.75, -1), (0.75, 4.2), (0.42, 4.6), (0.42, 9), (0, 9)], b + Vector((s, 0, z)), (0, -1, 0), METAL, 6)
        else:  # a droid fighter folded up: two pale blades laid back along its flanks, its head out ahead of them
            pen.fine = 1.0
            for s in (-1, 1):
                rows = []
                for y, w, c in ((-4.5, 1.4, 0.9), (-1.0, 2.3, 2.4), (5.0, 2.7, 2.7), (12.5, 1.5, 0.7)):
                    m = q(s * w, y, 0.6)
                    d, e = Vector((s * 0.86, 0, -0.51)), Vector((s * 0.51, 0, 0.86))
                    rows.append([m + d * c, m + e * 0.55, m - d * c * 0.8, m - e * 0.55])
                loft(rows, TAN)
            loft([[q(a * w, y, -0.4 + c * h) for a, c in ((-1, 0), (-0.6, 0.9), (0.6, 0.9), (1, 0), (0, -0.9))] for y, w, h in ((-9.4, 0.8, 0.6), (-7.4, 2.2, 1.5), (-3.6, 1.9, 1.6), (0.5, 1.0, 1.0))], BLUE)
            box(q(0, 2.0, 1.8), (1.6, 6.5, 2.0), METAL)
    pen.gun, pen.fine = 0, 1.0


def seat(name, kind, S, y, t, h, up=1, foot=1.8, turned=0.0, tone=TAN):
    """A gun stands upright on the hull there, on a low round foot of armour with a dark ring in it (which don't turn)."""
    p = S.at(y, t, h)
    x = 0.0 if t == 0 else p.x
    r = 6.0 if kind == 'medium' else 4.8
    z = p.z + up * foot
    turn([(r * 1.36, -foot - 5), (r * 1.26, -1.5), (r * 1.12, -0.9), (r * 1.0, -0.9)], (x, p.y, z), (0, 0, up), tone, 20)
    turn([(r * 1.04, -1.4), (r * 1.04, -0.5), (r * 0.96, 0), (0, 0)], (x, p.y, z), (0, 0, up), STEEL, 20)
    GUNS.append((name, kind, (x, p.y, z), up, turned))


def armament():
    seat('HP_MEDIUM_1', 'medium', P.top, -192, 0, 3.6, tone=BLUE)
    seat('HP_MEDIUM_2', 'medium', P.top, -144, 0, 3.6, 1, 4.6, tone=BLUE)
    seat('HP_MEDIUM_3', 'medium', R.top, -62, 0.70, 0.6, 1, 2.6)  # on the shoulders
    seat('HP_MEDIUM_4', 'medium', P.low, -184, 0, 3.0, -1, tone=BLUE)
    mid = lambda y, k=0.5: cut(y) + (5 + (wide(y) - OPEN - 9.5) * k) / wide(y)
    n = 0
    for S, up, ys in ((A.top, 1, (52, 78, 104, 136, 164)), (A.low, -1, (52, 92, 128, 164))):
        for y in ys:
            n += 1
            seat(f'HP_FLAK_{n}', 'flak', S, y, mid(y), 3.6, up, 2.7, math.radians(70), BLUE)  # at rest they look outboard
    seat('HP_FLAK_10', 'flak', R.top, -14, 0.84, 0.8)
    seat('HP_FLAK_11', 'flak', R.low, -20, 0.86, 0.8, -1)
    seat('HP_FLAK_12', 'flak', P.top, 219, 0, 5.5, 1, 1.6, math.pi)
    seat('HP_FLAK_13', 'flak', P.low, 216, 0, 0.9, -1, 1.8, math.pi)


prow()
shoulders()
spine()
belly()
arm()
gantries()
armament()
stamps()
half_ship()

if os.environ.get('SHAPE_ONLY'):
    clay(os.environ['SHAPE_ONLY'], [
        ('quarter', (-0.62, -0.86, 0.62), (0, 0, 1), 0, 0.72, (-0.75, 0.05, 0.75), (0, 0, 32)),
        ('top', (0, 0, 1), (1, 0, 0), 640, 0.62, (-0.55, 0.45, 0.62), (0, 0, 0)),
        ('side', (-1, 0, 0), (0, 0, 1), 640, 0.5, (-0.6, -0.4, 0.75), (0, 0, 30)),
        ('game', (-0.43, -0.43, 0.79), (0, 0, 1), 640, 0.9, (-0.55, 0.3, 0.75), (0, 0, 20)),
        ('nose', (-0.62, -0.86, 0.45), (0, 0, 1), -230, 0.6, (-0.75, 0.05, 0.75), (0, -210, 0)),
        ('chin', (-0.62, -0.86, -0.45), (0, 0, 1), -230, 0.6, (-0.75, -0.3, -0.4), (0, -210, 0)),
        ('stern', (-0.7, 0.9, 0.5), (0, 0, 1), 0, 0.72, (-0.75, 0.5, 0.75), (0, 20, 25)),
        ('mouth', (-0.12, 0.8, 0.55), (0, 0, 1), -260, 0.7, (-0.4, 0.7, 0.75), (-60, 80, 0)),
        ('racks', (0.35, 0.3, 0.75), (0, 0, 1), -300, 0.7, (-0.3, 0.3, 0.9), (-100, 130, 0)),
        ('below', (-0.6, -0.7, -0.6), (0, 0, 1), 0, 0.72, (-0.6, -0.5, -0.4), (0, 0, 0))], 1450)
    sys.exit()

unwrap()
bake_maps()

# ---- her paint: pale tan, blue-grey on gun decks and fins, navy stripes, white signs on navy ---------------------------------------
EMBLEM = (52.0, -15.0, 14.2, 17.4)  # its middle, half its width, half the field's
yy = np.linspace(-300, 310, 1221)
XI, XO, CUT = (np.array([f(y) for y in yy], np.float32) for f in (lambda y: float(xi(y)), lambda y: float(xo(y)), lambda y: float(A.X(y, cut(y)))))


def lanes(c):
    """Where on the drawings each place lies: along her lines, so that seams run with the hull."""
    off = np.floor(c.shade * 97) * 1.37
    arm_ = c.zone == ARM
    lane = np.where(arm_, c.X - np.interp(c.Y, yy, XI), c.X)
    U = np.where(c.deck, lane + off * 0.5 + 40 * ~c.above, np.where(c.side == 0, c.Y, c.X) + 300 + off)
    V = np.where(c.deck, c.Y + 500 + off * 3.1, np.where(c.side == 2, c.Y, c.Z) + 300 + off * 2.3)
    return U, V, c.deck & (c.zone == ROOT) & (c.shade > 0.3)


def marks(c):
    X, Y, Z, zone = c.X, c.Y, c.Z, c.zone
    tan = c.here & c.skin & (c.paint == TAN)
    c.smooth(c.here & (zone == DOME) & c.skin)
    decks(c)
    face = c.here & (zone == PROW) & (Y < -286.5)  # the dome: no plates on it, paler than the cap: a hollow or dark one looks like a gun's mouth
    c.smooth(face)
    c.tone = np.where(face, 0.70 + 0.12 * (np.hypot(X, Z) < 4.0), c.tone)
    for y in (-88, -74, -60):
        c.line(Y - y, 0.36, 0.12, 0.6, c.here & (zone == DOME) & c.skin)
    out = X / np.maximum(np.interp(Y, yy, XO), 1)
    # two bars right round the prow and round the stern, the first broad and the second fine; the same pair on the arms and the shoulders
    for z_, y0, w in ((PROW, -240, 8), (PROW, -231.5, 1.8), (SPINE, 181, 7), (SPINE, 188.8, 1.8)):
        c.lay(1, tan & (zone == z_) & (np.abs(Y - y0) < w / 2))
    slope = Y - 0.45 * (X - np.interp(Y, yy, XO))
    for y0, w in ((-46, 9), (-36, 2.2)):
        c.lay(1, tan & (zone == ROOT) & (out > 0.70) & (np.abs(slope - y0) < w / 2))
    for y0, w in ((112, 8), (120, 2), (246, 9), (255, 2)):
        c.lay(1, tan & (zone == ARM) & (X > np.interp(Y, yy, CUT) - 1) & (np.abs(Y - y0) < w / 2))
    c.lay(1, c.deck & (zone == ARM) & (Y > 40) & (Y < 236) & (np.abs(X - np.interp(Y, yy, CUT) - 1.6) < 0.8))  # along the armour over the racks
    c.lay(1, c.deck & c.above & (zone == ROOT) & (Y > -30) & (Y < 9) & (np.abs(X - 28.5) < 0.8))
    # warning bars at the hangars' mouths
    c.lay(1, tan & (zone == ROOT) & (Y > 18.5) & (X > 27) & (X < 63) & (np.abs(Z) > 12) & (((X + Y) / 7) % 1 < 0.5))
    c.lay(1, c.deck & ~c.above & (zone == ROOT) & (X < 19) & (((Y > 13.5) & (Y < 23)) | ((Y > -65) & (Y < -57.5))) & (((X + Y) / 7) % 1 < 0.5))
    # the gantries: a band about the middle, bars where they reach the racks
    c.lay(1, tan & (zone == GANTRY) & (np.abs(X - np.interp(Y, yy, XI) + 9) < 5.5) & (((X + Y) / 5) % 1 < 0.5))
    c.lay(1, tan & (zone == GANTRY) & (np.abs(X - 33) < 1.6))
    # the dome's stripe
    c.lay(1, tan & (zone == DOME) & ((X < 2.6) | (np.abs(X - 4.5) < 0.6)) & (Y > -80))
    c.emblem(c.deck & c.above & (zone == SIGN), *EMBLEM)
    # fins: a dark tip, two bars under it
    fz = Z + 0.18 * (Y - 270)
    high_, tip = c.here & c.skin & (zone == FIN) & (Z > 0), 104.0
    c.lay(1, high_ & (fz > tip))
    c.lay(1, high_ & (np.abs(fz - tip + 7) < 2.4))
    c.lay(1, high_ & (np.abs(fz - tip + 12.5) < 0.9))
    c.lay(1, c.here & c.skin & (zone == MAST) & (np.abs(Z - 66) < 1.6))  # (one ring round the mast, no more)
    under = c.here & c.skin & (zone == FIN) & (Z < -20)
    c.lay(1, under & (Z < -56))
    c.lay(1, under & (np.abs(Z + 51) < 1.4))
    # a bar across each gun's house; the droids' pale blades with a dark tip
    c.lay(1, (c.stamp == 1) & (c.paint == TAN) & (np.abs(Y - 0.6) < 0.9))
    c.lay(1, (c.stamp == 5) & (c.paint == TAN) & (Y > 9.8))
    c.lay(4, (c.stamp == 5) & (c.paint == TAN) & (Y <= 9.8))


def decks(c):
    """The hangars' decks are flat and bare: two lines to run along, bars across, and nothing else."""
    X, Y = c.X, c.Y
    bay = c.here & (c.zone == BAY) & (c.paint == STEEL)
    floor = bay & (c.nrm[:, 2] > 0.7) & (np.abs(c.Z - MOUTH[2]) < 2)
    c.smooth(floor)
    side = np.minimum(np.abs(X - 36.2), np.abs(X - 50.8))
    c.lay(3, floor & (np.abs(side - 3.4) < 0.35) & (Y < 21))
    c.lay(4, floor & (side < 0.3) & ((Y / 3.2) % 1 < 0.55) & (Y < 21))
    c.lay(4, floor & (np.abs(Y - 21.6) < 0.6))
    c.smooth(c.here & (c.zone == BAY) & (c.paint == WORKS) & (c.nrm[:, 1] > 0.7) & (c.Y < DEEP + 3))  # and the wall behind them
    well = c.here & (c.zone == BAY) & (c.nrm[:, 2] < -0.7) & (c.Z > -17)
    c.smooth(well)


def soot(c, trail):
    """Round the drives."""
    main = np.clip((c.Y - 238) / 34, 0, 1) ** 1.6 * (c.X < 40) * (c.Z < 40)
    tips = np.clip((c.Y - 262) / 22, 0, 1) ** 1.6 * (c.X > 100) * (np.abs(c.Z) < 20)
    return np.maximum(main, tips * 0.8) * (0.45 + 0.55 * trail)


def lights(c):
    X, Y, Z, zone, paint_ = c.X, c.Y, c.Z, c.zone, c.paint
    along = np.where(c.side == 0, Y, X)
    cell, run, rows = np.floor(along / 1.5), np.floor(along / 12), np.floor(Z / 2.1)
    fu, fv = (along / 1.5) % 1, (Z / 2.1) % 1
    pane = (fu > 0.2) & (fu < 0.8) & (fv > 0.24) & (fv < 0.76)
    # a broken row of windows in the seam that runs round the slim hull
    c.lit |= c.here & (paint_ == CORE) & np.isin(zone, (PROW, SPINE)) & (np.abs(Z) < 0.8) & (c.side == 0) & (fu > 0.15) & (fu < 0.75) & (hash2(run, rows * 0, 5) > 0.35) & (hash2(cell, rows * 0, 7) > 0.25)
    # the gallery behind the racks
    c.lit |= c.here & (paint_ == STEEL) & (zone == ARM) & (c.nrm[:, 0] < -0.6) & (np.abs(Z - 1.5) < 1.0) & (fu > 0.2) & (fu < 0.8) & (hash2(run, rows * 0, 9) > 0.3)
    walls = c.here & c.skin & (c.side != 2) & (c.occ > 0.3) & (c.dye == 0) & np.isin(zone, (ROOT, ARM, PROW, SPINE, GANTRY)) & pane
    c.lit |= walls & (rows % 3 == 0) & (hash2(run, rows, 15) > 0.60) & (hash2(cell, rows, 17) > 0.35)
    c.lit |= c.here & c.skin & (zone == FIN) & (c.side == 0) & (Z > 24) & (Z < 90) & pane & (rows % 5 == 0) & (hash2(run, rows, 25) > 0.6) & (hash2(cell, rows, 27) > 0.4) & (c.dye == 0)
    # small ones on the broad plates, in short rows along a seam: how large she is
    cu, cv = np.floor(Y / 1.7), np.floor(X / 9)
    c.lit |= c.deck & (c.dye == 0) & (zone != SIGN) & (zone != DOME) & (np.abs(X - cv * 9 - 4.5) < 0.38) & (np.abs(Y / 1.7 - cu - 0.5) < 0.30) & (hash2(np.floor(Y / 17), cv + 40 * c.above, 21) > 0.86) & (hash2(cu, cv, 23) > 0.3)
    c.glow += c.lit[:, None] * WARM * (0.5 + 0.5 * hash2(cell, rows, 6))[:, None]
    # the bridge's windows, and a dim amber in the ports of her bow
    view = c.here & (paint_ == GLASS) & (zone == DOME)
    a = np.arctan2(X, -(Y + 78)) * 12
    c.glow += (view * ((a % 1) > 0.22) * (hash2(np.floor(a), a * 0, 5) > 0.16) * 0.9)[:, None] * np.array([1.0, 0.86, 0.60])
    eye = c.here & (paint_ == GLASS) & (zone == PROW)
    c.glow += (eye * (0.10 + 0.10 * hash2(np.floor(Y / 1.6), X * 0, 8)))[:, None] * np.array([1.0, 0.62, 0.24])
    # the hangars are lit from within, dimly
    inside = c.here & (zone == BAY) & np.isin(paint_, (WORKS, CORE, STEEL))
    back = (paint_ != STEEL) & (c.nrm[:, 1] > 0.7) & (Y < DEEP + 3) & (Z > -13)
    c.glow += (inside * np.where((paint_ == STEEL) | back, 0.035, 0.05 + 0.08 * np.where(Z > -13, np.clip((26 - Y) / 40, 0.25, 1), 0.7)))[:, None] * COOL


textures(NAME, painter(SimpleNamespace(
    great=plating(160, 160, 21, (32, 18), (13, 8), 0.7, 0.32, 0.15, 0.62, 0.2), small=plating(160, 160, 33, (16, 12), (6, 4.6), 1.1, 0.24, 0.13, 0.68, 0.17), deep=machinery(72, 72, 5),
    lanes=lanes, marks=marks, lights=lights, soot=soot, hot=250)))


# ---- the model file ---------------------------------------------------------------------------------------------------------------
def hull_shape(bm):
    """What shots run into: hull, shoulders, arms, gantries, fins and mast. The space between arms and hull stays open."""
    for sx in (1, -1):
        side = lambda ring: [(sx * x, y, z) for x, y, z in ring]
        lump(bm, [side(A.ring(y, -2.2, 0, 8)) for y in (22, 40, 70, 110, 150, 190, 230, 260, 284)])
        for S, up, a, b in ((A.top, 1, 40, 116), (A.top, 1, 124, 176), (A.low, -1, 40, 104), (A.low, -1, 116, 176)):  # the gun decks
            rows = []
            for y in np.linspace(a, b, 4):
                us = np.linspace(cut(y) + 5 / wide(y), 1 - 4.5 / wide(y), 4)
                rows.append([tuple(S.f(y, u) - Vector((0, 0, up * 5))) for u in us] + [tuple(S.f(y, u) + Vector((0, 0, up * 4.4))) for u in us[::-1]])
            lump(bm, [side(q) for q in rows])
        for yc, w in GANTRIES:
            a, b = float(P.xo(yc)) - 5, float(xi(yc + SKEW)) + 3
            lump(bm, [side([(a + (b - a) * s, yc + SKEW * s + o, 2 + 2.2 * math.sin(math.pi * s) + z) for o, z in ((-w / 2 - 1, -7.5), (w / 2 + 1, -7.5), (w / 2 + 1, 7.5), (-w / 2 - 1, 7.5))]) for s in (0, 0.5, 1)])
        for st, pod in ((FIN_UP, (4.4, 24, 20)), (FIN_DOWN, None)):
            blade(bm, st, pod, sx)
        lump(bm, [[(sx * 143.5 + 10.5 * math.cos(t), y, 0.8 + 10.5 * math.sin(t)) for t in np.linspace(0, 2 * math.pi, 9)[:-1]] for y in (278, 294.5)])
    both = lambda B, y, n, d=-2.2: (lambda r: r[1:n + 1] + r[n + 1:-1] + [(-x, y_, z) for x, y_, z in reversed(r[1:n + 1] + r[n + 1:-1])])(B.ring(y, d, 0, n))
    trim = lambda ring, y: [(x - math.copysign(2.0, x) if abs(x) > 0.8 * float(P.xo(y)) else x, y_, z) for x, y_, z in ring]  # her side has a deep seam
    lump(bm, [[(r * math.cos(t), y, r * math.sin(t)) for t in np.linspace(0, 2 * math.pi, 13)[:-1]] for y, r in ((-284, 8.4), (-287.6, 7.6), (-290.6, 4.8), (-291.5, 2.0))])
    for a, b in ((-253, -209), (-159, -75)):  # her keel
        lump(bm, [[(x, y, P.low.f(y, 0).z + d) for x, d in ((-3.4, 5), (3.4, 5), (3.4, -5), (2, -6.2), (-2, -6.2), (-3.4, -5))] for y in np.linspace(a, b, 5)])
    lump(bm, [trim(both(P, y, 6, d), y) for y, d in ((-286, -1.2), (-280, -1.8), (-256, -3.2), (-212, -3.4), (-206, -3.0), (-190, -2.4), (-165, -2.2), (-135, -2.6), (-120, -3.6), (-116, -2.4), (-60, -2.4), (20, -3.4), (80, -3.6), (130, -3.6), (190, -3.6), (245, -2.4), (268, -2.4))])
    lump(bm, [both(R, y, 8) for y in (-103, -88, -66, -40, -10, 12, 28)])
    lump(bm, [[(23.6 * math.cos(t), y, 1 + 23.6 * math.sin(t)) for t in np.linspace(0, 2 * math.pi, 13)[:-1]] for y in (262, 282)])
    for up, y0, y1, u, h in ((1, -36, 27, 0.20, 6.2), (1, -29, 21, 0.14, 10.2), (-1, 72, 176, 0, 8), (1, 112, 170, 0, 6.6), (1, 186, 252, 0, 6.2)):  # the steps on her back, her keel
        B = R if u else P
        rows = []
        for y in np.linspace(y0, y1, 4):
            w = u * float(xo(y)) if u else 6.5 if up < 0 else 9 if y1 < 200 else 5.5
            z = (B.top if up > 0 else B.low).f(y, 0).z
            rows.append([(-w, y, z - up * 6), (w, y, z - up * 6), (w, y, z + up * (h - 1)), (w - 2, y, z + up * h), (2 - w, y, z + up * h), (-w, y, z + up * (h - 1))])
        lump(bm, rows)
    for sx in (1, -1):  # the vents on her after back
        lump(bm, [[(sx * q.x, q.y, q.z) for q in [P.top.at(y, t, -4) for t in (0.13, 0.3, 0.47)] + [P.top.at(y, t, 5) for t in (0.47, 0.3, 0.13)]] for y in (200, 223, 246)])
    for _, kind, (x, y, z), up, _ in GUNS:  # the guns' feet
        k = 7.4 if kind == 'medium' else 6.0
        for sx in (1, -1) if x else (1,):
            lump(bm, [[(sx * x + k * math.cos(t), y + k * math.sin(t), z + d) for t in np.linspace(0, 2 * math.pi, 9)[:-1]] for d in sorted((-6 * up, 0.0))])
    blade(bm, MAST_AT, None, 1)
    zt = R.Zt(-70, 0)
    lump(bm, [[(x * k, -76 + (y + 76) * k, z) for x, y in tear(17, -103, -37, n=12)] for k, z in ((1, zt - 2), (0.95, zt + 9), (0.55, zt + 15.6))])
    lump(bm, [[(11.5 * k * math.cos(t), 74 + 11.5 * k * math.sin(t), P.Zt(74, 0) + z) for t in np.linspace(0, 2 * math.pi, 9)[:-1]] for k, z in ((1, 0), (0.94, 7), (0.45, 10.8))])


def blade(bm, st, pod, sx):
    """A fin with its comb, and the pod on top."""
    (xa, *_, za, _), (xb, *_, zb, _) = st[0], st[-1]
    n = Vector((zb - za, 0, -(xb - xa))).normalized()
    lump(bm, [[(sx * (x + n.x * o), y0 + (y1 - y0) * c, z + n.z * o) for c, o in ((0, 0.6), (0.24, t / 2 + 1.2), (0.7, t / 3 + 1), (1, 1.2), (1, -1.2), (0.7, -t / 3 - 1), (0.24, -t / 2 - 1.2), (0, -0.6))] for x, y0, y1, z, t in st])
    if pod:
        r, fore, aft = pod
        x, y0, _, z, _ = st[-1]
        y0 -= fore * 0.55
        lump(bm, [[(sx * x + (r + 0.4) * k * math.cos(t), y0 + d, z + (r + 0.4) * k * math.sin(t)) for t in np.linspace(0, 2 * math.pi, 9)[:-1]] for d, k in ((0, 0.3), (r * 1.6, 0.9), (fore * 0.5, 1), (fore + aft * 0.7, 1), (fore + aft, 0.65))])


at = lambda name, p, up=1: (name, standing(p, up))
places = [at('HP_ENGINE_1', (0, 288, 1)), at('HP_HANGAR_2', (0, -22, R.Zl(-22, 0) - 2), -1), at('HP_SHIELD', (0, 74, P.Zt(74, 0) + 10)), at('HP_BRIDGE', (0, -76, R.Zt(-70, 0) + 16))]
for s, sx in (('_R', 1), ('_L', -1)):
    places += [at('HP_HANGAR_1' + s, (sx * (MOUTH[0] + MOUTH[1]) / 2, 27, 1)), at('HP_ENGINE_2' + s, (sx * 143.5, 300, 0.8))]
    places += [at(f'HP_BAY_{i + 1}{s}', (sx * (float(xi(y)) + 13), y, 0)) for i, y in enumerate((82, 190))]
write_model(NAME, places, hull_shape)
