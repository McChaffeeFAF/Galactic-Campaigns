# Galactic War fork (GPL-3.0-or-later): what shots run into on a ship of ours: her hull as it is drawn, with fewer faces (DESIGN.md §6
# decision 418). Boxes and tubes set by hand left out the cannons' mouths and housings, and shots went through them.
import bmesh
import bpy
import numpy as np


def fitted(p, faces=36000, merge=1e-3):
    """Triangles `p` (n, 3, 3) with about `faces` left, in the same form."""
    c = bpy.data.meshes.new('hits')
    c.from_pydata(p.reshape(-1, 3).tolist(), [], np.arange(len(p) * 3).reshape(-1, 3).tolist())
    bm = bmesh.new()
    bm.from_mesh(c)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=merge)
    bm.to_mesh(c)
    bm.free()
    ob = bpy.data.objects.new('hits', c)
    bpy.context.scene.collection.objects.link(ob)
    m = ob.modifiers.new('fewer', 'DECIMATE')
    m.ratio, m.use_collapse_triangulate = min(1, faces / max(1, len(c.polygons))), True
    less = bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    less.calc_loop_triangles()
    at = np.array([v.co for v in less.vertices])
    q = at[np.array([t.vertices for t in less.loop_triangles])]
    bpy.data.objects.remove(ob)
    return q[np.linalg.norm(np.cross(q[:, 1] - q[:, 0], q[:, 2] - q[:, 0]), axis=1) > 1e-9]


def as_mesh(q):
    """Triangles as the scripts write a mesh: indices, then places, normals, two tangents and texture places (it is never drawn)."""
    at, i = np.unique(q.reshape(-1, 3).round(4), axis=0, return_inverse=True)
    m = len(at)
    return i.reshape(-1, 3), (at, *(np.tile(v, (m, 1)) for v in ((0, 0, 1.0), (1.0, 0, 0), (0, 1.0, 0))), np.zeros((m, 2)))


def swap(path, p, faces):
    """Puts a new shape for shots into a model that is built, without baking its textures again (ten minutes)."""
    import struct

    from coral import material, meshes_of
    data = open(path, 'rb').read()
    got = meshes_of('Collision', material('MeshCollision.fx', [('Color', (0.0, 0.0, 1.0, 0.5))]), *as_mesh(fitted(p, faces)), hidden=True, collision=True)
    out, at, n = b'', 0, 0
    while at < len(data):
        size = struct.unpack_from('<I', data, at + 4)[0] & 0x7FFFFFFF
        part = data[at:at + 8 + size]
        if struct.unpack_from('<I', part)[0] == 0x400 and b'Collision\0' in part[8:60]:
            part, n = b''.join(got), n + 1
        out, at = out + part, at + 8 + size
    assert n == 1 and len(got) == 1, (n, len(got))
    open(path, 'wb').write(out)


if __name__ == '__main__':  # blender -b --factory-startup --python hitshape.py -- <model.ALO> <its hull's triangles, float32> <faces>
    import os
    import sys
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    path, soup, faces = sys.argv[sys.argv.index('--') + 1:]
    swap(path, np.fromfile(soup, np.float32).reshape(-1, 3, 3).astype(float), int(faces))
