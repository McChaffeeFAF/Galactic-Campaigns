// Galactic War fork (GPL-3.0-or-later): the ripples on shields (war/shieldripples.js, DESIGN.md §6 decision 286): each lies where the
// shot was stopped and goes with its ship, small craft and faint hits show none, and all are one bounded draw. Needs no game.
//
//   node tools/test-war-ripples.mjs
import assert from 'node:assert/strict';
import * as THREE from '../public/vendor/three/build/three.module.js';
import { RIPPLES, ShieldRipples } from '../public/js/game/war/shieldripples.js';

const scene = new THREE.Scene(),
  fx = new ShieldRipples(scene);
const ship = (r = 380, x = 0) => {
  const obj = new THREE.Group();
  scene.add(obj);
  obj.position.set(x, 0, 0);
  obj.quaternion.setFromAxisAngle(new THREE.Vector3(0, 0, 1), 0.7);
  const box = new THREE.Box3(new THREE.Vector3(-r / 2, -r, -r / 8), new THREE.Vector3(r / 2, r, r / 3));
  return { x, y: 0, z: 0, scale: 1, visualRadius: r, obj, model: { box } };
};

// where the shader puts the middle of a ripple
const middle = i => {
  const [at, , turn, where] = fx.arrays,
    k = i * 4;
  return new THREE.Vector3(at[k], at[k + 1], at[k + 2])
    .applyQuaternion(new THREE.Quaternion(turn[k], turn[k + 1], turn[k + 2], turn[k + 3]))
    .add(new THREE.Vector3(where[k], where[k + 1], where[k + 2]));
};
const u = ship();
fx.update(0.1);
assert.equal(fx.mesh.visible, false);
for (const p of [new THREE.Vector3(90, 40, 60), new THREE.Vector3(-200, 30, 5), new THREE.Vector3(0, 0, 0)]) {
  fx.update(1);
  fx.hit(u, p.x, p.y, p.z, 40);
  fx.update(0.01);
  assert.equal(fx.geometry.instanceCount, 1);
  assert.ok(middle(0).distanceTo(p) < 0.01, 'it starts where the shot was stopped');
}
// it goes on with the ship as that moves and turns
u.obj.position.x += 50;
fx.update(0.01);
assert.ok(Math.abs(middle(0).x - 50) < 0.01);

// it is gone in its time, and leaves nothing to draw
fx.update(RIPPLES.life);
assert.equal(fx.geometry.instanceCount, 0);
assert.equal(fx.mesh.visible, false);

// none on fighters, on what is not seen, or from a faint hit on a great ship
const none = (v, size) => {
  fx.update(1);
  fx.hit(v, 0, 0, 10, size);
  assert.equal(fx.list.length, 0);
};
none(ship(10), 40);
none(u, 7);
u.obj.visible = false;
none(u, 40);
u.obj.visible = true;
none(null, 40);
none({ ...u, dead: true }, 40);

// a storm of hits: bounded on each ship and in all, and every number sound
const many = Array.from({ length: 60 }, (_, i) => ship(200 + i, i * 900));
let worst = 0;
for (let f = 0; f < 200; f++) {
  for (const v of many) for (let i = 0; i < 6; i++) fx.hit(v, v.obj.position.x + i * 9, f, 30, 10 + i * 5);
  const t = performance.now();
  fx.update(1 / 60);
  worst = Math.max(worst, performance.now() - t);
  assert.ok(fx.list.length <= RIPPLES.all);
  for (const v of many) assert.ok(fx.list.filter(o => o.u === v).length <= RIPPLES.ship);
  for (const a of fx.arrays) for (let i = 0; i < fx.geometry.instanceCount * 4; i++) assert.ok(Number.isFinite(a[i]));
}
assert.ok(fx.list.length > RIPPLES.all / 2);
// a ship that goes takes its ripples along
for (const v of many) v.obj.removeFromParent();
fx.update(0.001);
assert.equal(fx.list.length, 0);
fx.dispose();
assert.ok(!scene.children.includes(fx.mesh));
console.log(`war ripples: ok (${RIPPLES.all} at once: ${worst.toFixed(2)} ms at worst)`);
