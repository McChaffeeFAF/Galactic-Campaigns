# Galactic War fork (GPL-3.0-or-later): the heavy missile of the Expanse's batteries, made from nothing (dreadnoughtdata.js SHOTS).
#
#   python tools/war-art/missile.py
#
# Writes public/war-art/WAR_MISSILE.ALO, .PNG and _L.PNG. Its head is the one that looks out of the batteries' cells
# (rebel_dreadnought.py, stock 'silo'): as thick, as long and in the same two colours. No game or mod data goes in; the trail it
# draws in flight is one the game has, by name. It flies towards -Y; one unit is one of the game's.
import math, os, struct

import numpy as np

import coral
from coral import bone_chunk, chunk, material, meshes_of, mini, save_png, text

NAME = 'WAR_MISSILE'
TRAIL = 'pp_projectile_missile_AP_heavy'
TAIL, SIDES = 24, 14
# (how far ahead of the tail, radius), and where the sheet's bands lie by the same measure: 0 to LONG
BODY = [(0, 3.4), (0, 4.6), (4, 5.2), (6, 5.8), (47, 5.8), (49, 5.2), (54.5, 3.6), (58, 1.6), (59, 0)]
LONG = 59
points, faces = [], []


def face(corners, uvs):
    """A flat polygon, its corners the way round that shows it."""
    c = np.array(corners, float)
    n = np.zeros(3)
    for a, b in zip(c, np.roll(c, -1, 0)):
        n += np.cross(a, b)
    n /= np.linalg.norm(n)
    first = len(points)
    points.extend((p, n, u) for p, u in zip(c, uvs))
    faces.extend((first, first + i, first + i + 1) for i in range(1, len(c) - 1))


def round_(rows):
    """A turned body, smooth around, with an edge wherever the profile turns sharply."""
    for (s0, r0), (s1, r1) in zip(rows, rows[1:]):
        lean = math.atan2(r0 - r1, s1 - s0)  # its normal, from straight out towards the head
        first = len(points)
        for i in range(SIDES + 1):
            a = math.tau * i / SIDES
            out = np.array([math.cos(a), 0, math.sin(a)])
            n = out * math.cos(lean) + np.array([0, -math.sin(lean), 0])
            for s, r in ((s0, r0), (s1, r1)):
                points.append((out * r + (0, TAIL - s, 0), n, (i / SIDES, 1 - s / LONG if s1 > s0 else 0.995)))
        for i in range(SIDES):
            q = first + 2 * i
            faces.extend(((q, q + 1, q + 3), (q, q + 3, q + 2)))


round_([(-0.5, 0), (0, 3.4)] + BODY[1:])
for k in range(4):  # its fins
    a = math.tau * (k + 0.5) / 4
    out, side = np.array([math.cos(a), 0, math.sin(a)]), np.array([-math.sin(a), 0, math.cos(a)])
    at = lambda s, r, w: out * r + side * w + (0, TAIL - s, 0)
    outline = [(1, 5), (0, 11.5), (6, 11.5), (15, 5)]
    uv = [(0.5, 1 - (20 + s * 0.4) / LONG) for s, _ in outline]
    for w in (-0.5, 0.5):
        ring = [at(s, r, w) for s, r in outline]
        face(ring if w > 0 else ring[::-1], uv if w > 0 else uv[::-1])
    for (p, q) in zip(outline, outline[1:]):
        face([at(*p, -0.5), at(*q, -0.5), at(*q, 0.5), at(*p, 0.5)], [(0.5, 1 - 3 / LONG)] * 4)


def arrays(pts):
    p, n, uv = (np.array([q[i] for q in pts], float) for i in range(3))
    t = np.cross(n, (0.0, 1.0, 0.0))
    t = np.where(np.linalg.norm(t, axis=1, keepdims=True) < 1e-3, (1.0, 0, 0), t)
    t /= np.linalg.norm(t, axis=1, keepdims=True)
    return p, n, t, np.cross(n, t), uv


def outward(f, p, n):
    """Triangles wound so that their front is where their normals look."""
    f = np.array(f)
    a, b, c = p[f[:, 0]], p[f[:, 1]], p[f[:, 2]]
    turned = (np.cross(b - a, c - a) * n[f].sum(1)).sum(1) < 0
    f[turned] = f[turned][:, [0, 2, 1]]
    return f[np.linalg.norm(np.cross(b - a, c - a), axis=1) > 1e-6]


# ---- its sheet: the head at the top. Pale armour with a few seams, the red head, a red band, a dark tail
H, W = 256, 128
s = (np.arange(H)[::-1, None] + 0.5) / H * LONG * np.ones((1, W))
u = (np.arange(W)[None] + 0.5) / W * np.ones((H, 1))
rgb = np.ones((H, W, 3)) * (0.74, 0.74, 0.72)
rgb *= 1 + 0.05 * np.sin(np.floor(s / 7.5) * 12.9 + np.floor(u * 4) * 78.2)[..., None]
rgb[(s > 49) | ((s > 33) & (s < 36))] = (0.38, 0.06, 0.05)
rgb[s < 6] = (0.2, 0.2, 0.22)
seam = (np.abs((s + 0.2) % 7.5 - 0.2) < 0.18) | ((np.abs((u * 4) % 1 - 0.5) < 0.03) & (s % 15 < 7.5))
rgb[seam & (s < 48) & (s > 6)] *= 0.55
save_png(NAME, rgb)
y, x = np.mgrid[0:64, 0:64] / 31.5 - 1
fall = np.clip(1 - np.hypot(x, y), 0, 1)
save_png(NAME + '_L', np.clip(np.stack([fall**1.6 * 1.3, fall**2.6, fall**4], -1), 0, 1))

data = arrays(points)
body = meshes_of('Missile', material('MeshGloss.fx', [
    ('Emissive', (0.0, 0.0, 0.0, 0.0)), ('Diffuse', (1.0, 1.0, 1.0, 0.0)), ('Specular', (0.6, 0.6, 0.6, 0.0)), ('Shininess', 32.0), ('BaseTexture', NAME + '.PNG')]),
    outward(faces, data[0], data[1]), data)
# the light of its engine: three cards through each other at the tail, seen from both sides
glow, gf = [], []
for ax, ay in (((1, 0, 0), (0, 0, 1)), ((1, 0, 0), (0, 1, 0)), ((0, 0, 1), (0, 1, 0))):
    ax, ay = np.array(ax, float), np.array(ay, float)
    q = len(glow)
    for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
        glow.append((ax * a * 11 + ay * b * 11 + (0, TAIL + 4, 0), np.cross(ax, ay), (a / 2 + 0.5, b / 2 + 0.5)))
    gf += [(q, q + 1, q + 2), (q, q + 2, q + 3), (q, q + 2, q + 1), (q, q + 3, q + 2)]
light = meshes_of('Glow', material('MeshAdditive.fx', [('BaseTexture', NAME + '_L.PNG'), ('UVScrollRate', (0.0, 0.0, 0.0, 0.0)), ('Color', (1.0, 1.0, 1.0, 0.0))]), np.array(gf), arrays(glow))
meshes = body + light
bones = [('Root', -1, np.eye(4)), (TRAIL, 0, np.array([[1, 0, 0, 0], [0, 0, 1, TAIL], [0, -1, 0, 0], [0, 0, 0, 1.0]]))]
u32 = lambda v: struct.pack('<I', v)
joins = chunk(0x601, mini(1, u32(len(meshes))) + mini(4, u32(1)))
for i in range(len(meshes)):
    joins += chunk(0x602, mini(2, u32(i)) + mini(3, u32(0)))
joins += chunk(0x603, mini(5, text(TRAIL)) + mini(6, u32(1)) + mini(7, u32(0)) + mini(8, u32(0)))
out = chunk(0x200, chunk(0x201, u32(len(bones)) + b'\0' * 124) + b''.join(bone_chunk(n, p, m[:3].tolist()) for n, p, m in bones), True)
out += b''.join(meshes) + chunk(0x600, joins, True)
with open(os.path.join(coral.OUT, NAME + '.ALO'), 'wb') as f:
    f.write(out)
