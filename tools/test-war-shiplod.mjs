// Galactic War fork: the lighter ship shapes drawn from afar (war/lightshape.js, war/shiplod.js; DESIGN.md §6 decision 319).
import assert from 'node:assert/strict';
import { lighten, lighterCopies, WORTH } from '../public/js/game/war/lightshape.js';
import * as THREE from '../public/vendor/three/build/three.module.js';
import { ShipLod, shadowShape, LEAST_SEEN, MOST_MOVED } from '../public/js/game/war/shiplod.js';

// a ball of 102,400 triangles, 50 from middle to skin
function ball(rows, columns, r) {
  const position = [],
    normal = [],
    uv = [],
    index = [];
  for (let i = 0; i <= rows; i++)
    for (let j = 0; j <= columns; j++) {
      const a = (Math.PI * i) / rows,
        b = (2 * Math.PI * j) / columns,
        p = [Math.sin(a) * Math.cos(b), Math.sin(a) * Math.sin(b), Math.cos(a)];
      normal.push(...p);
      position.push(...p.map(v => v * r));
      uv.push(j / columns, i / rows);
    }
  for (let i = 0; i < rows; i++)
    for (let j = 0; j < columns; j++) {
      const q = i * (columns + 1) + j;
      index.push(q, q + columns + 1, q + 1, q + 1, q + columns + 1, q + columns + 2);
    }
  return {
    index: new Uint32Array(index),
    position: new Float32Array(position),
    others: [
      { name: 'normal', array: new Float32Array(normal), size: 3 },
      { name: 'uv', array: new Float32Array(uv), size: 2 }
    ]
  };
}

const shape = ball(160, 320, 50),
  copies = lighterCopies(shape, 50);
assert.ok(copies.length >= 2, 'a detailed shape gets several lighter copies');
let last = shape.index.length;
for (const c of copies) {
  assert.ok(c.index.length <= last * WORTH, 'each is well lighter than the one before');
  last = c.index.length;
  const corners = c.position.length / 3;
  assert.ok(Math.max(...c.index) < corners, 'its triangles use its own corners');
  assert.equal(c.others.find(o => o.name === 'uv').array.length, corners * 2);
  // no corner further from the ball than its cell's diagonal
  for (let i = 0; i < corners; i++) {
    const far = Math.abs(Math.hypot(c.position[i * 3], c.position[i * 3 + 1], c.position[i * 3 + 2]) - 50);
    assert.ok(far <= c.cell * Math.sqrt(3), 'no corner leaves its cell');
  }
  // closed as before: every edge between two places is walked both ways
  const place = i => [0, 1, 2].map(k => c.position[i * 3 + k]).join(),
    edges = new Map();
  for (let i = 0; i < c.index.length; i += 3)
    for (let k = 0; k < 3; k++) {
      const a = place(c.index[i + k]),
        b = place(c.index[i + ((k + 1) % 3)]);
      edges.set(a + '|' + b, 1);
    }
  let open = 0;
  for (const e of edges.keys()) if (!edges.has(e.split('|').reverse().join('|'))) open++;
  assert.equal(open, 0, 'no holes open');
}
assert.equal(shape.index.length, 307200, 'the shape itself is left alone');
assert.equal(lighten({ ...ball(4, 6, 1) }, 100).index.length, 0, 'a shape within one cell has nothing left');

// the choice by size on screen
const geometry = new THREE.BufferGeometry();
geometry.setAttribute('position', new THREE.BufferAttribute(shape.position, 3));
for (const o of shape.others) geometry.setAttribute(o.name, new THREE.BufferAttribute(o.array, o.size));
geometry.setIndex(new THREE.BufferAttribute(shape.index, 1));
geometry.computeBoundingSphere();
const made = [],
  lod = new ShipLod({ poolFor: mesh => (made.push(mesh), { src: mesh.geometry, mat: mesh.material }) }),
  pool = { src: geometry, mat: new THREE.MeshBasicMaterial(), order: 0 },
  camera = new THREE.PerspectiveCamera(45, 1, 1, 1e6),
  one = new THREE.Matrix4().elements,
  at = far => {
    lod.frame(camera, { domElement: { height: 1000 } });
    lod.unit({ x: far, y: 0, z: 0, visualRadius: 0 }, one);
    return lod.pick(pool);
  };
lod.on = true;
assert.equal(at(200), pool, 'near: the full shape');
assert.equal(at(1e6), null, 'smaller than a pixel: not drawn');
const list = [1, 4].map(cell => ({ cell, geometry: new THREE.BufferGeometry() }));
pool.heavy = { list };
pool.twins = [];
const perPixel = 500 / Math.tan(Math.PI / 8);
assert.equal(at(perPixel * 0.9), pool, 'a corner would move more than a pixel');
assert.equal(at(perPixel * 1.1 * MOST_MOVED).src, list[0].geometry);
assert.equal(at(perPixel * 4.4).src, list[1].geometry);
at(perPixel * 4.4);
assert.equal(made.length, 2, 'a batch is made once');
lod.on = false;
assert.equal(at(1e6), pool, 'off: always the full shape');

// shadows: by the shadow map's texels
const mesh = new THREE.Mesh(geometry),
  sun = half => new THREE.OrthographicCamera(-half, half, half, -half, 1, 2);
assert.equal(shadowShape(mesh, sun(100), 2048), geometry);
assert.equal(shadowShape(mesh, sun((50 * 1024) / LEAST_SEEN + 1e5), 2048), null);
console.log('ok');
