# Galactic War fork (GPL-3.0-or-later): what the Separatist ships' models have in common (decision 462).
#
# A ship's script builds half of her (x >= 0) from numbers with the helpers here and in cis_destroyer.py (borrowed by name), then calls
# half_ship(), clay() or unwrap() + bake_maps(), textures() and write_model() in turn. The Intransigent's script came first and does all
# of this by itself; it is left as it was reviewed. cis_carrier.py shows how a ship uses this.
#
# Conventions: bow at -Y, up +Z, one unit is one of the game's. Guns and droids are built once, far above the ship (STAMPS), and stand
# where the lists GUNS and DROIDS say. pen.fine: how much of the sheet a part gets for its size; pen.gun: which stamp a part belongs to;
# pen.zone: a number of the ship's own by which her paint tells her parts apart.
import ast, math, os, random, struct, sys
from types import SimpleNamespace

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.dont_write_bytecode = True  # Blender's Python would leave a __pycache__ here
import bpy, bmesh
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree
import coral
from coral import bone_chunk, chunk, material, mini, save_dds, save_png

SIZE = int(os.environ.get('SHEET', 2048))
OUT = coral.OUT
D = math.radians
say = lambda *a: print('SHIP', *a, flush=True)
text = coral.text


def borrow(file, *names):
    """Functions of another ship's script by name, without running the script (it would build that ship)."""
    tree = ast.parse(open(os.path.join(HERE, file), encoding='utf-8').read())
    want = [n for n in tree.body if getattr(n, 'name', None) in names]
    assert len(want) == len(names), (file, names)
    exec(compile(ast.Module(want, []), file, 'exec'), globals())


# what a face is painted as: tan armour, blue-grey armour, the frames, the works, the inner hull, bare metal, engine metal, glass,
# engine fire, the soft light behind an engine (which only shines), and the bare ribs
TAN, BLUE, STEEL, WORKS, CORE, METAL, NOZZLE, GLASS, FIRE, FLARE, RIB = range(11)
fn = lambda c: c if callable(c) else (lambda y: c)

borrow('dark_reaper.py', 'curve', 'loft', 'box', 'turn', 'tube', 'Sheet', 'plating', 'machinery', 'hash2', 'noise', 'corners', 'geometry', 'mesh')
borrow('cis_destroyer.py', 'Surf', 'Body', 'lens', 'plate', 'band', 'works', 'fin', 'tear', 'blister', 'louvres', 'lip', 'stadium')
pen = SimpleNamespace(fine=1.0, gun=0, zone=0)
STAMPS, BREECH, LONG = {}, {}, {}  # by kind: (its number, the next is its barrels'; where it is built), where the barrels lift, how long they are
AWAY = 2000.0
LIFT = 0.25  # the lit skin floats so far off the hull: with less it flickers from far away
GUNS, DROIDS, FLAMES = [], [], []  # (name, kind, place, up, how far it is turned from ahead when it rests, toward its own side); places; (x, z, half width, half height, y)
FLIP = Matrix.Scale(-1, 4, (1, 0, 0))

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
V_, F_ = [], []  # the half ship: corners, faces, and what is known of each face
KNOWN_ = {k: [] for k in ('paint', 'shade', 'fine', 'gun', 'zone')}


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
    known = dict(paint=paint, shade=random.random(), fine=pen.fine, gun=pen.gun, zone=pen.zone)
    for f in bm.faces:
        F_.append([n + v.index for v in f.verts])
        for k, v in known.items():
            KNOWN_[k].append(v)
    bm.free()


def standing(at, up=1, size=1.0, turned=0.0):
    """Where a gun stands, upright or hanging, and turned about by so many radians: half a turn looks astern, a quarter to +X."""
    return Matrix.Translation(at) @ Matrix.Rotation(turned, 4, 'Z') @ (Matrix.Rotation(math.pi, 4, 'Y') if up < 0 else Matrix.Identity(4)) @ Matrix.Scale(size, 4)


def disc(paint, ring):
    """One flat face that looks astern."""
    bm = bmesh.new()
    bm.faces.new([bm.verts.new(v) for v in ring])
    bm.normal_update()
    if list(bm.faces)[0].normal.y < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
    add(bm, paint, 0, False)


def fire(x, y, z, a, b, n, p, mouth):
    """An engine's fire at y, and its soft light in the mouth itself, at `mouth`."""
    disc(FIRE, stadium(x, y, z, a, b, n, p))
    FLAMES.append((x, z, a, b, y))
    disc(FLARE, stadium(x, mouth, z, a * 1.7, b * 1.7, 16, 2))


def face_values(name):
    a = np.empty(len(me.polygons), dtype=np.float32)
    me.attributes[name].data.foreach_get('value', a)
    return a


def half_ship():
    """One half, cut clean at the middle; what can't be seen from anywhere goes."""
    global me, half, pf, gun_f, zone_f
    me = bpy.data.meshes.new('half')
    me.from_pydata(V_, [], F_)
    for n, v in KNOWN_.items():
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
        elif abs(n.x) > 0.9 and max(abs(v.co.x) for v in f.verts) < 0.05:  # a wall in the middle, between the halves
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
    pf, gun_f, zone_f = (np.rint(face_values(n)).astype(int) for n in ('paint', 'gun', 'zone'))
    count = lambda k: int((gun_f == k).sum())
    whole = 2 * (count(0) - int((pf == FLARE).sum())) + sum((count(STAMPS[g[1]][0]) + count(STAMPS[g[1]][0] + 1)) * (2 if g[2][0] else 1) for g in GUNS) + 2 * len(DROIDS) * count(STAMPS['droid'][0])
    say('whole', whole, 'triangles;', len(gone) * 2, 'hidden ones dropped;', sum(2 if g[2][0] else 1 for g in GUNS), 'guns', len(DROIDS) * 2, 'droids of', count(STAMPS['droid'][0]))


def clay(folder, VIEWS, far=1500):
    """The bare shape, without its paint. A view: name, the way to the camera, up in the picture, how wide it sees (0: with perspective, less:
    a near one), the shape of the picture, the sun, the middle."""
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
        for s in (Matrix.Identity(4), FLIP) if at.translation.x or m is shown else (Matrix.Identity(4),):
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
    for name, way, up, wide, tall, light, mid in VIEWS:
        if want and name not in want:
            continue
        way, mid = Vector(way).normalized(), Vector(mid)
        right = Vector(up).cross(way).normalized()
        m = Matrix((right, way.cross(right), way)).transposed().to_4x4()
        m.translation = mid + way * (3000 if wide > 0 else far if not wide else -wide * 2.1)
        cam.matrix_world = m
        cam.data.type = 'ORTHO' if wide > 0 else 'PERSP'
        if wide > 0:
            cam.data.ortho_scale = wide
        else:
            cam.data.angle = D(27)
        sun.rotation_euler = Vector(light).to_track_quat('Z', 'Y').to_euler()
        fill.rotation_euler = Vector((-light[0], -light[1] - 0.4, 0.3)).to_track_quat('Z', 'Y').to_euler()
        scene.render.resolution_x, scene.render.resolution_y = WIDTH, int(WIDTH * tall)
        scene.render.filepath = os.path.join(folder, os.environ.get('SHAPE_NAME', '') + f'raw_{name}.png')
        bpy.ops.render.render(write_still=True)


def uvs():
    a = np.empty(len(me.loops) * 2, dtype=np.float32)
    me.uv_layers.active.data.foreach_get('uv', a)
    return a.reshape(-1, 2)


def unwrap():
    """The texture sheet: every part at its size."""
    global PPU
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
    say(f'sheet {flat.sum() * 100:.0f}% used, texels to a unit: {PPU:.2f} on top, {fit(pf == RIB):.2f} on the ribs, {fit(dim):.2f} on the works, {fit(fine > 1.6):.2f} on the emblems')


SC, Q = 1.0, 16  # what Sheet.look asks for: a drawing's unit is one of the ship's; and its dots to a unit


def bake_maps():
    """What each texel is, where it lies and how much light reaches it."""
    global full, at_, paint, pos, nrm, shade, stamp, zone, occ, tight, ridge, round_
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

    geo = nodes.new('ShaderNodeNewGeometry')
    attrs = {}
    for n in ('paint', 'shade', 'gun', 'zone'):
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
    zone = np.rint(only(bake(attrs['zone'].outputs['Fac'], 1))[:, 0]).astype(np.int8)
    occ = np.clip(only(bake(ambient(22), 20))[:, 0], 0, 1)
    tight = np.clip(only(bake(ambient(3.0), 20))[:, 0], 0, 1)
    ridge = 1 - np.clip(only(bake(ambient(0.8, True), 20))[:, 0], 0, 1)
    round_ = only(bake(soft.outputs['Normal'], 16, 'NORMAL'))[:, :3] * 2 - 1
    round_[:, 1] *= -1  # rows run down
    say('baked', len(at_), 'texels')
    for kind, (k, x0) in STAMPS.items():  # what is built far off is drawn as if it stood at the middle
        pos[(stamp == k) | (stamp == k + 1)] -= np.array([x0, 0, AWAY], np.float32)


# ---- the paint of the line --------------------------------------------------------------------------------------------------------
BASE = np.array([[0.785, 0.749, 0.694], [0.350, 0.397, 0.462], [0.245, 0.248, 0.256], [0.150, 0.148, 0.148], [0.085, 0.085, 0.092], [0.270, 0.268, 0.268], [0.235, 0.232, 0.235], [0.03, 0.035, 0.045], [0.02, 0.02, 0.02], [0, 0, 0], [0.545, 0.523, 0.486]])
# 0 the armour as it is, 1 navy, 2 a shade of it darker, 3 white, 4 pale sand
DYES = np.array([[0, 0, 0], [0.105, 0.140, 0.275], [0.60, 0.54, 0.45], [0.90, 0.88, 0.83], [0.86, 0.80, 0.69]])
SHINE = np.array([0.44, 0.50, 0.32, 0.16, 0.10, 0.60, 0.58, 0.95, 0, 0, 0.32])
WARM, COOL = np.array([1.0, 0.90, 0.70]), np.array([0.62, 0.82, 1.0])


class Canvas:
    """Some places on the sheet: where each lies on the ship, what it is, and what is painted there."""

    def __init__(self, pos, known):
        self.pos, (self.X, self.Y, self.Z) = pos, pos.T
        self.paint, self.nrm, self.shade, self.stamp, self.zone, self.occ, self.tight, self.ridge = known
        self.here = self.stamp == 0
        self.above = self.nrm[:, 2] > 0
        self.side = np.where(np.abs(self.nrm[:, 2]) > 0.55, 2, np.where(np.abs(self.nrm[:, 0]) > 0.6, 0, 1))
        self.skin = np.isin(self.paint, (TAN, BLUE))
        self.deck = self.here & self.skin & (self.side == 2)
        self.dye = np.zeros(len(pos), np.int8)
        self.sign = np.zeros(len(pos))
        self.glow = np.zeros((len(pos), 3))
        self.lit = np.zeros(len(pos), bool)

    def line(self, d, wide=0.36, deep=0.16, dark=0.5, where=True):
        """A cut seam where d is nought."""
        on = where & (np.abs(d) < wide / 2 + 0.4 / PPU)
        self.height, self.tone, self.rim = np.where(on, -deep, self.height), np.where(on, np.minimum(self.tone, dark), self.tone), np.where(on, 0, self.rim)

    def smooth(self, where):
        """No plates drawn there."""
        self.height, self.tone, self.rim = np.where(where, 0, self.height), np.where(where, 1, self.tone), np.where(where, 0, self.rim)

    def lay(self, which, where):
        self.dye = np.where(where, which, self.dye)

    def emblem(self, field, x, y, half, border):
        """The Separatists' sign, white on a navy field with a border, its edge a soft one. `half`: half its width."""
        dx, dy = self.X - x, self.Y - y
        inside = field & (np.abs(dx) < border) & (np.abs(dy) < border)
        self.lay(1, inside)
        self.smooth(inside)
        self.line(np.maximum(np.abs(dx), np.abs(dy)) - border, 0.5, 0.16, 0.5, field)
        ang, far = np.arctan2(dy, dx), np.hypot(dx, dy)
        hexed = far * np.cos((ang + math.pi / 6) % (math.pi / 3) - math.pi / 6) / half
        spoke = np.abs(np.sin((ang * 3 + math.pi / 2) % math.pi - math.pi / 2)) * far / 3 / half
        self.sign = np.maximum(self.sign, inside * np.clip(0.5 + np.minimum(np.minimum(1 - hexed, hexed - 0.36), spoke - 0.075) * half / 0.8, 0, 1))


def painter(ship):
    """Colour, light, gloss and height at places on the sheet. `ship`: great, small, deep (the drawings its plates come from),
    lanes(c) (where on them each place lies: U, V, and which take the great one), marks(c), lights(c), soot(c) (how black), hot (y behind
    which engine metal glows)."""
    known = (paint, nrm, shade, stamp, zone, occ, tight, ridge)

    def painted(pos):  # some at a time: the whole sheet at once takes gigabytes
        parts = [part(Canvas(pos[i:i + 250000], [v[i:i + 250000] for v in known])) for i in range(0, len(pos), 250000)]
        return [np.concatenate(v) for v in zip(*parts)]

    def part(c):
        pos, paint, nrm, skin, here, stamp = c.pos, c.paint, c.nrm, c.skin, c.here, c.stamp
        U, V, broad = ship.lanes(c)
        works_ = np.isin(paint, (WORKS, CORE))
        pick = lambda name: np.where(works_, ship.deep.look(name, U / 0.9, V / 0.9), np.where(broad, ship.great.look(name, U, V), ship.small.look(name, U, V)))
        c.height, c.tone, c.rim, lamp = (pick(n) for n in ('height', 'tone', 'rim', 'lamp'))
        c.smooth(np.isin(paint, (NOZZLE, GLASS, FIRE, FLARE)) | (stamp > 0))
        frame = np.isin(paint, (STEEL, METAL, RIB))
        c.height, c.tone, c.rim = np.where(frame, c.height * 0.4, c.height), np.where(frame, 1 + (c.tone - 1) * 0.5, c.tone), np.where(frame, c.rim * 0.4, c.rim)
        ship.marks(c)
        tone, rim, dye = c.tone, c.rim, c.dye

        # the colours
        cloud = noise(pos, 0.014) * 0.45 + noise(pos, 0.04) * 0.3 + noise(pos, 0.12) * 0.25
        fleck = noise(pos, 0.6) * 0.6 + noise(pos, 1.6) * 0.4
        trail = noise(pos * np.array([1.0, 0.05, 0.6]), 0.30)  # dirt is drawn aft
        col = BASE[np.clip(paint, 0, 10)]
        face = nrm[:, 2] * np.where(c.Z > -2, 1, -1) > 0.5  # a rib's outer face is painted, its flanks and back are bare
        col = np.where(((paint == RIB) & ~face)[:, None], BASE[STEEL] * 0.9, col)
        lean = noise(np.stack([np.floor(U / 13), np.floor(V / 17), c.shade * 40], -1) * 7.7, 1.0)  # some plates lean warm, some cold
        col = np.where(skin[:, None], col * (1 + (lean - 0.5)[:, None] * np.array([0.05, 0.015, -0.035])), col)
        own = hash2(np.floor(c.shade * 977), c.shade * 0, 3)  # each slab its own shade
        col = np.where((here & skin)[:, None], col * (0.995 + 0.065 * (own - 0.5))[:, None], col)
        wear = np.clip(cloud * 2.4 - 0.75, 0, 1)
        chipped = np.clip((noise(pos, 0.5) * 0.4 + fleck * 0.6) * 8 - 5.9 + wear * 0.4 + 0.5 * np.clip(rim, 0, 1) * (fleck > 0.56), 0, 1) * 0.75
        plain = col
        col = np.where((dye > 0)[:, None], DYES[dye] * (1 - chipped[:, None]) + col * chipped[:, None], col)
        col += (DYES[3] * (1 - chipped[:, None]) + plain * chipped[:, None] - col) * c.sign[:, None]
        patch = np.clip((noise(pos, 0.15) * 0.55 + fleck * 0.45) * 5.2 - 2.75, 0, 1) * np.clip(cloud * 2.6 - 0.7, 0.15, 1)
        stain = np.clip((noise(pos + 31, 0.06) * 0.6 + noise(pos + 5, 0.33) * 0.4) * 4.2 - 2.3, 0, 1)
        k = tone * (0.90 + 0.13 * cloud + 0.06 * patch - 0.09 * stain) * (0.92 + 0.16 * trail) * (0.94 + 0.12 * fleck)
        solid_ = np.isin(paint, (TAN, BLUE, STEEL, METAL, NOZZLE, RIB))
        bare = np.clip(c.ridge * 2.2 - 0.35, 0, 0.55) * solid_ * (0.35 + 0.65 * fleck)  # worn edges show the metal
        rimlight = 0.5 * rim * (0.12 + 0.40 * np.clip(wear * 0.8 + fleck * 0.8 - 0.2, 0, 1))
        k = k * (1 + rimlight + 0.30 * bare)
        worn = np.clip(bare * 1.5 - 0.75 + 0.5 * wear, 0, 1) * skin
        col = col * (1 - worn[:, None] * 0.6) + np.array([0.60, 0.59, 0.57]) * worn[:, None] * 0.6
        grit = np.clip((1 - c.tight) * 1.3, 0, 1)
        dark = np.where(here, 0.42 + 0.58 * c.occ, 0.6 + 0.4 * c.occ)
        col = col * k[:, None] * dark[:, None] * (1 - 0.38 * grit)[:, None]
        old = np.clip(noise(pos * np.array([1, 0.04, 0.5]) + 9, 0.19) * 2 - 0.95, 0, 1) * (0.4 + 0.6 * stain)
        col = col * (1 - np.array([0.13, 0.17, 0.21]) * old[:, None])
        streak = np.clip(noise(pos * np.array([1.0, 0.03, 0.5]) + 17, 0.8) * 0.6 + noise(pos * np.array([1.0, 0.045, 0.5]) + 3, 0.36) * 0.4 - 0.52, 0, 1) * 3.2
        streak = np.clip(streak, 0, 1) * (0.5 + 0.5 * np.clip(cloud * 2.2 - 0.6, 0, 1)) * (c.side == 2) * here
        col = col * (1 - np.array([0.27, 0.32, 0.37]) * streak[:, None])
        upright = np.clip(1.25 - 1.5 * np.abs(nrm[:, 2]), 0, 1) * solid_  # a wall can face the sun squarely where a deck only catches it aslant
        col = col * (1 - 0.20 * upright)[:, None]
        soot = here * ship.soot(c, trail)
        for _, kind, (x, y, z), _, _ in GUNS:
            soot = np.maximum(soot, here * np.clip(1.6 - np.hypot(c.X - x, c.Y - y) / 9, 0, 1) * (np.abs(c.Z - z) < 12) * 0.38)
        for kind, (n, _) in STAMPS.items():  # a gun's muzzles are black
            if kind in LONG:
                soot = np.maximum(soot, (stamp == n + 1) * np.clip((-c.Y - LONG[kind] * 0.65) / 6, 0, 1) * 0.8)
        col = col * (1 - 0.55 * soot * solid_)[:, None]
        col = col * np.where(here & (nrm[:, 2] < -0.25) & solid_, 1.18, 1.0)[:, None]  # little light reaches below

        # light: lamps in the works, windows, and the drives
        c.glow += (lamp * (paint == WORKS) * 0.55)[:, None] * WARM
        ship.lights(c)
        glow = c.glow
        col = np.where(c.lit[:, None], col * 0.25, col)
        heat, halo = np.zeros(len(pos)), np.zeros(len(pos))
        for x, z, a, b, y in FLAMES:
            q = np.hypot((c.X - x) / a, (c.Z - z) / b)
            heat = np.maximum(heat, np.clip(1.15 - 0.75 * q**2.4, 0, 1) * (q < 1.1) * (np.abs(c.Y - y) < 40))
            halo = np.where((np.abs(c.X - x) < a * 1.72) & (np.abs(c.Z - z) < b * 1.72) & (np.abs(c.Y - y) < 25) & (paint == FLARE), np.maximum(halo, np.clip(1 - q / 1.7, 0, 1)), halo)
        flame = (np.array([0.20, 0.46, 1.0]) * (1 - heat[:, None] ** 1.6) + np.array([0.86, 0.95, 1.0]) * heat[:, None] ** 1.6) * (0.55 + 0.45 * heat[:, None])
        glow = np.where((paint == FIRE)[:, None], flame, glow)
        inner = (paint == NOZZLE) & here & (c.Y > ship.hot)
        glow = glow + (inner * np.clip(heat * 1.3, 0, 1) * np.where(nrm[:, 1] > 0.5, 0.0, 0.26))[:, None] * np.array([0.30, 0.58, 1.0])
        glow = np.where((paint == FLARE)[:, None], (halo**1.6 * 0.62)[:, None] * np.array([0.30, 0.56, 1.0]), glow)
        gloss = SHINE[np.clip(paint, 0, 10)] * (0.45 + 0.8 * cloud + 0.55 * patch - 0.35 * stain) * np.clip(tone, 0.5, 1.15) * (1 - 0.6 * grit) * (1 - 0.5 * old) * (1 - 0.35 * streak) * (1 - 0.45 * upright) + 0.35 * rimlight + 0.28 * bare
        gloss = np.where(np.isin(paint, (FIRE, FLARE)), 0, gloss * (1 - 0.6 * soot))
        return [v.astype(np.float32) for v in (col, glow, gloss, c.height + 0.014 * fleck)]
    return painted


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


def textures(name, painted):
    """Writes the colours, the bumps with the gloss, and the light. `painted`: colour, light, gloss and height at these places."""
    global full, light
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
    soft = np.where(round_[:, 2:] > 0.2, round_, np.array([0, 0, 1.0]))
    n = np.stack([n[:, 0] + soft[:, 0], n[:, 1] + soft[:, 1], n[:, 2] * np.maximum(soft[:, 2], 0.2)], -1)
    n = np.where(np.isin(paint, (FIRE, FLARE))[:, None], np.array([0, 0, 1.0]), n)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    say('colour', [round(float(c), 3) for c in col[paint != FLARE].mean(0)], 'on sand', [round(float(c), 3) for c in col[(paint == TAN) & (nrm[:, 2] > 0.6)].mean(0)])

    save_dds(name, spread(sheet(np.concatenate([col, np.zeros((len(col), 1))], -1))))
    norm_ = sheet(np.concatenate([n * 0.5 + 0.5, gloss[:, None]], -1))
    norm_[~full] = (0.5, 0.5, 1, 0)
    save_dds(name + '_B', spread(norm_), True)
    del norm_
    # at half the size: each texel only from what the ship uses of it, or the light of thin pieces frays at their edges
    light, use = sheet(glow), full[..., None].astype(np.float32)
    half_light, use = coral.halve(light * use), coral.halve(use)
    full = use[..., 0] > 0
    save_png(name + '_L', spread(half_light / np.maximum(use, 1e-3), 3))


# ---- the model file ---------------------------------------------------------------------------------------------------------------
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
        k, x0 = STAMPS['droid']
        r, i = corners(me, gun_f == k)
        for p in DROIDS:
            idx.append(i + sum(map(len, rows)))
            rows.append(moved(r, p @ Matrix.Translation((-x0, 0, -AWAY))))
    rows, idx = np.concatenate(rows), np.concatenate(idx)
    return geometry(rows if sign > 0 else moved(rows, FLIP), idx if sign > 0 else idx[:, [0, 2, 1]], [Matrix.Identity(4)])


AIM = Matrix.Rotation(-math.pi / 2, 4, 'Z')  # the game reads where a gun points from its hard point's X; ours are built looking along -Y


def lump(bm, rings):
    """Part of the shape for shots: a closed skin through rings of points."""
    vs = [[bm.verts.new(p) for p in r] for r in rings]
    m = len(rings[0])
    for a, b in zip(vs, vs[1:]):
        for i in range(m):
            bm.faces.new((a[i], a[(i + 1) % m], b[(i + 1) % m], b[i]))
    bm.faces.new(vs[0])
    bm.faces.new(list(reversed(vs[-1])))


def write_model(name, places, hull_shape):
    """`places`: the bones of parts that aren't guns that turn (name, matrix). `hull_shape(bm)` draws what shots run into.
    A gun on the middle line (x = 0) stands there once; every other one has a twin: <name>_R and <name>_L."""
    BONES = [(n, 0 if i else -1, Matrix.Identity(4)) for i, n in enumerate(('Root', 'Hull', 'Collision', 'Lights'))]
    bright = light.max(-1)
    t = uvs().reshape(-1, 3, 2) * (SIZE, -SIZE) + (0, SIZE)
    lo_, hi_ = np.floor(t.min(1)).astype(int), np.ceil(t.max(1)).astype(int) + 1
    glows = np.array([(bright[b:d, a:c] > 0.03).any() for (a, b), (c, d) in zip(np.clip(lo_, 0, SIZE - 1), hi_)]) | (pf == FLARE)
    shapes = {}
    for kind in LONG:
        k, x0 = STAMPS[kind]
        o = Vector((x0, 0, AWAY))
        shapes[kind] = [(lambda r, i: geometry(moved(r, Matrix.Translation(-q)), i, [Matrix.Identity(4)]))(*corners(me, gun_f == g)) for g, q in ((k, o), (k + 1, o + Vector(BREECH[kind])))]
    armed = []
    for gun, kind, (x, y, z), up, turned in GUNS:
        for s, sx in (('_R', 1), ('_L', -1)) if x else (('', 1),):
            at = standing((sx * x, y, z), up, 1, sx * turned)
            BONES.append((gun + s, 0, at @ Matrix.Translation((0, BREECH[kind][1] - LONG[kind], BREECH[kind][2])) @ AIM))
            BONES.append((gun + s + '@0', 0, at))
            BONES.append((gun + s + '@0B', len(BONES) - 1, Matrix.Translation(BREECH[kind])))
            armed += [(len(BONES) - 2, 'Turret', shapes[kind][0]), (len(BONES) - 1, 'Barrels', shapes[kind][1])]
    BONES += [(n, 0, m) for n, m in places]
    bm = bmesh.new()
    hull_shape(bm)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    cm = bpy.data.meshes.new('c')
    bm.to_mesh(cm)
    bm.free()
    cm.uv_layers.new(name='uv')
    shape = geometry(*corners(cm, np.ones(len(cm.polygons), bool)), [Matrix.Identity(4)])
    skin = material('MeshBumpColorize.fx', [
        ('Emissive', (0.0, 0.0, 0.0, 0.0)), ('Diffuse', (1.0, 1.0, 1.0, 0.0)), ('Specular', (1.0, 1.0, 1.0, 0.0)), ('Shininess', 32.0),
        ('Colorization', (1.0, 1.0, 1.0, 1.0)), ('UVOffset', (0.0, 0.0, 0.0, 0.0)), ('BaseTexture', name + '.DDS'), ('NormalTexture', name + '_B.DDS')])
    lamps = material('MeshAdditive.fx', [('BaseTexture', name + '_L.PNG'), ('UVScrollRate', (0.0, 0.0, 0.0, 0.0)), ('Color', (1.0, 1.0, 1.0, 0.0))])
    hull_f = (gun_f == 0) & (pf != FLARE)
    meshes = [(1, mesh('Hull', side_of_her(hull_f, 1, 0, True), skin)), (1, mesh('Hull_2', side_of_her(hull_f, -1, 0, True), skin))]
    meshes += [(3, mesh('Lights', side_of_her(glows & (gun_f == 0), 1, LIFT), lamps)), (3, mesh('Lights_2', side_of_her(glows & (gun_f == 0), -1, LIFT), lamps))]
    meshes += [(2, mesh('Collision', shape, material('MeshCollision.fx', [('Color', (0.0, 0.0, 1.0, 0.5))]), True, True)),
               # never drawn: that there is one tells the game the hull may shade itself (model.js), as the mod's ships do
               (1, mesh('Shadow', shape, material('MeshShadowVolume.fx', [('DebugColor', (0.0, 1.0, 1.0, 1.0))])))]
    meshes += [(b, mesh(n, g, skin)) for b, n, g in armed]
    joins = chunk(0x601, mini(1, struct.pack('<I', len(meshes))) + mini(4, struct.pack('<I', 0)))
    for i, (b, _) in enumerate(meshes):
        joins += chunk(0x602, mini(2, struct.pack('<I', i)) + mini(3, struct.pack('<I', b)))
    data = chunk(0x200, chunk(0x201, struct.pack('<I', len(BONES)) + b'\0' * 124) + b''.join(bone_chunk(n, p, [list(r) for r in m[:3]]) for n, p, m in BONES), True)
    data += b''.join(m for _, m in meshes) + chunk(0x600, joins, True)
    with open(os.path.join(OUT, name + '.ALO'), 'wb') as f:
        f.write(data)
    say(name + '.ALO', len(data) // 1024, 'KB; bones', ' '.join(b[0] for b in BONES[4:]))
