// Galactic War fork (GPL-3.0-or-later): ships drawn with as many triangles as their size on screen can show (DESIGN.md §6 decision 319).
//
// The mod's ships come in one weight, and in a big battle half of all triangles went into ships under 15 pixels wide. Each
// batch of ship parts (instances.js) gets lighter twins, worked out from the loaded model by a worker and kept in memory
// only. A part is drawn with the lightest whose corners moved by no more than about a pixel, and not at all when it is
// smaller than one itself. Display only: rules, picking and hull scars know the full shape alone.
// play.html?...&nolod turns it off.
import * as THREE from 'three';

const ON = !(typeof location !== 'undefined' && new URLSearchParams(location.search).has('nolod'));
/** Pixels a corner may move, and the radius in pixels under which a part isn't drawn. */
export const MOST_MOVED = 1;
export const LEAST_SEEN = 0.4;
/** Batches of fewer triangles gain nothing from a lighter copy. */
export const LEAST_TRIANGLES = 200;

let worker = null,
  next = 0;
const waiting = new Map();
function ask(shape, radius) {
  if (typeof Worker === 'undefined') return Promise.resolve([]);
  if (!worker) {
    worker = new Worker(new URL('./shapeworker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => {
      waiting.get(data.id)?.(data.copies);
      waiting.delete(data.id);
    };
    // without the worker every ship stays as it is
    worker.onerror = e => {
      console.warn('lighter ship shapes are off:', e.message);
      for (const done of waiting.values()) done([]);
      waiting.clear();
    };
  }
  return new Promise(done => {
    waiting.set(++next, done);
    worker.postMessage({ id: next, shape, radius });
  });
}

const copies = new WeakMap();
/** The lighter copies of a shape, asked for once however many batches share it: { list } filled in when they are ready. */
function copiesOf(geometry) {
  let known = copies.get(geometry);
  if (known) return known;
  copies.set(geometry, (known = { list: [] }));
  const { position, ...rest } = geometry.attributes,
    others = Object.entries(rest).map(([name, a]) => ({ name, array: a.array, size: a.itemSize }));
  const shape = { index: geometry.index.array, position: position.array, others };
  ask(shape, geometry.boundingSphere.radius).then(made => {
    known.list = made.map(c => {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(c.position, 3));
      for (const o of c.others) geo.setAttribute(o.name, new THREE.BufferAttribute(o.array, o.size, rest[o.name].normalized));
      geo.setIndex(new THREE.BufferAttribute(c.index, 1));
      geo.boundingSphere = geometry.boundingSphere;
      geo.boundingBox = geometry.boundingBox;
      return { cell: c.cell, geometry: geo };
    });
  });
  return known;
}

/** The shape a ship's part casts its shadow with: the lightest whose corners moved by no more than a texel, null for less than one. */
export function shadowShape(mesh, camera, size) {
  const geometry = mesh.geometry;
  if (!ON || shadowShape.off || !camera.isOrthographicCamera || !geometry.boundingSphere || mesh.isSkinnedMesh) return geometry;
  const e = mesh.matrixWorld.elements,
    texels =
      (Math.max(Math.hypot(e[0], e[1], e[2]), Math.hypot(e[4], e[5], e[6]), Math.hypot(e[8], e[9], e[10])) * size) /
      (camera.right - camera.left);
  if (!(texels > 0)) return geometry;
  if (geometry.boundingSphere.radius * texels < LEAST_SEEN) return null;
  if (geometry.index?.count >= LEAST_TRIANGLES * 3 && plain(geometry)) {
    const { list } = copiesOf(geometry);
    for (let i = list.length - 1; i >= 0; i--) if (list[i].cell * texels <= MOST_MOVED) return list[i].geometry;
  }
  return geometry;
}

const plain = g =>
  !!g.index && !g.groups.length && Object.values(g.attributes).every(a => a.isBufferAttribute && !a.isInstancedBufferAttribute);

export class ShipLod {
  constructor(instances) {
    this.instances = instances;
    this.on = ON;
    this.perPixel = 0;
    this.scale = 0;
    this.spared = 0;
  }

  /** Once a frame: how large things are on this screen. */
  frame(camera, renderer) {
    const height = renderer?.domElement?.height || 0;
    this.spared = 0;
    this.perPixel = this.on && camera.isPerspectiveCamera && height > 0 ? height / 2 / Math.tan((camera.fov * Math.PI) / 360) : 0;
    const e = camera.matrixWorld.elements;
    this.x = e[12];
    this.y = e[13];
    this.z = e[14];
  }

  /** Before a unit's parts: the pixels one unit of its model covers, at the end of it nearest the camera. */
  unit(u, world) {
    if (!this.perPixel) return void (this.scale = 0);
    const far = Math.hypot(u.x - this.x, u.y - this.y, (u.z || 0) - this.z) - (u.visualRadius || 50);
    this.scale =
      far > 1 ? (this.perPixel / far) * Math.max(Math.hypot(world[0], world[1], world[2]), Math.hypot(world[8], world[9], world[10])) : 0;
  }

  /** Once per unit: the size its parts have in it, as a bone may scale them. */
  placed(parts) {
    for (const { pool, local } of parts) {
      if (!pool) continue;
      const m = local.elements,
        s = Math.max(Math.hypot(m[0], m[1], m[2]), Math.hypot(m[4], m[5], m[6]), Math.hypot(m[8], m[9], m[10]));
      if (s > (pool.partScale || 0)) pool.partScale = s;
    }
  }

  /** The batch to draw a part of this one in, or null for one too small to see. */
  pick(pool) {
    if (!this.scale || pool.skinned) return pool;
    const pixels = this.scale * (pool.partScale || 1);
    if ((pool.src.boundingSphere?.radius ?? Infinity) * pixels < LEAST_SEEN) {
      this.spared++;
      return null;
    }
    if (pool.heavy === undefined) {
      pool.heavy =
        !pool.mat.transparent && plain(pool.src) && pool.src.boundingSphere && pool.src.index.count >= LEAST_TRIANGLES * 3
          ? copiesOf(pool.src)
          : null;
      pool.twins = [];
    }
    const list = pool.heavy?.list;
    if (!list) return pool;
    for (let i = list.length - 1; i >= 0; i--)
      if (list[i].cell * pixels <= MOST_MOVED)
        return (pool.twins[i] ||= this.instances.poolFor({ material: pool.mat, geometry: list[i].geometry, renderOrder: pool.order }));
    return pool;
  }
}
