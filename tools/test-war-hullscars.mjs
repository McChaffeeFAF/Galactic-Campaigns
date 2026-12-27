// Galactic War fork (GPL-3.0-or-later): battle damage on hulls (war/hullscars.js, hullcut.js, hullfires.js, DESIGN.md §6 decision 286):
// a scar lies on the hull and not on the far side of it, comes only when a hit has told, one is cut a frame at most, there are only
// so many, and a ship that goes takes its own along or hands them to its wreck. Needs neither the game nor a mod.
//
//   node tools/test-war-hullscars.mjs
import assert from 'node:assert/strict';
import * as THREE from '../public/vendor/three/build/three.module.js';
import { HullFires } from '../public/js/game/war/hullfires.js';
import { Hull, MOST } from '../public/js/game/war/hullcut.js';
import { HullScars, SCARS } from '../public/js/game/war/hullscars.js';

const scene = new THREE.Scene(),
  camera = new THREE.PerspectiveCamera(45, 16 / 9, 1, 1e5);
camera.position.set(0, -1200, 900);
camera.lookAt(0, 0, 0);
camera.updateMatrixWorld(true);

// a ship: a flat box of many triangles, and a turret on it that turns
const plate = new THREE.BoxGeometry(200, 400, 12, 20, 40, 2),
  type = { name: 'Box' };
const ship = (x = 0, kind = type, scale = 1) => {
  const obj = new THREE.Group(),
    hull = new THREE.Mesh(plate, new THREE.MeshBasicMaterial()),
    turret = new THREE.Mesh(new THREE.BoxGeometry(30, 30, 30), new THREE.MeshBasicMaterial()),
    glass = new THREE.Mesh(plate, new THREE.MeshBasicMaterial({ transparent: true }));
  turret.position.z = 20;
  obj.add(hull, turret, glass);
  obj.position.x = x;
  obj.scale.setScalar(scale);
  scene.add(obj);
  const u = {
    x,
    y: 0,
    z: 0,
    type: kind,
    obj,
    scale,
    visualRadius: 200 * scale,
    health: 1000,
    maxHealth: 1000,
    turrets: [{ bone: turret }]
  };
  u.model = { box: new THREE.Box3(new THREE.Vector3(-100, -200, -6), new THREE.Vector3(100, 200, 6)) };
  u.hardpoints = [30, -60].map(y => ({
    destroyable: true,
    alive: true,
    health: 100,
    maxHealth: 100,
    worldPos: out => Object.assign(out, new THREE.Vector3(40, y, 8).multiplyScalar(scale).add(obj.position))
  }));
  return u;
};

// the cut: on the hull, whole, facing out, and only the near side of a thin plate
const hull = new Hull(ship());
while (!hull.grow(0.01));
assert.equal(hull.triangles, plate.index.count / 3, 'neither the turret nor what is see-through');
// nor what goes with a hard point, or comes when it is gone: a wound there would hang in the air
const armed = ship();
for (const [k, name] of [
  [0, 'part'],
  [1, 'decal']
]) {
  armed.hardpoints[k][name] = new THREE.Mesh(plate, new THREE.MeshBasicMaterial());
  armed.obj.add(armed.hardpoints[k][name]);
}
const bare = new Hull(armed);
while (!bare.grow(1));
assert.equal(bare.triangles, hull.triangles);
const at = {},
  position = new Float32Array(MOST * 3),
  place = new Float32Array(MOST * 3);
assert.equal(hull.nearest(10, 20, 500, 100, at), false, 'too far away');
assert.ok(hull.nearest(10, 20, 30, 100, at));
assert.ok(Math.abs(at.z - 6) < 1e-4 && at.nz > 0.99 && at.x === 10 && at.y === 20);
const n = hull.cut(at, 20, position, place, 0);
assert.ok(n > 0 && n % 3 === 0 && n <= MOST);
let area = 0;
for (let i = 0; i < n; i += 3) {
  const [a, b, c] = [0, 1, 2].map(k => new THREE.Vector3().fromArray(position, (i + k) * 3));
  for (const p of [a, b, c]) {
    assert.ok(Math.abs(p.z - 6) < 1e-3, 'on the near side of the plate');
    assert.ok(Math.abs(p.x - 10) <= 20.001 && Math.abs(p.y - 20) <= 20.001);
  }
  for (let k = 0; k < 9; k++) assert.ok(Math.abs(place[i * 3 + k]) <= 1.0001);
  const across = b.sub(a).cross(c.sub(a));
  assert.ok(across.z >= 0, 'it faces out');
  area += across.length() / 2;
}
assert.ok(area > Math.PI * 400 && area <= 1601, 'nothing of the round is missing: ' + area);
// over the edge of the plate it goes on down the side
assert.ok(hull.nearest(103, 0, 0, 100, at));
hull.cut(at, 20, position, place, 0);
assert.ok(position.subarray(0, 9).some(Number.isFinite));

// a hull with far more triangles in one place than a cut may have: the largest are taken
const fine = ship();
fine.obj.children[0].geometry = new THREE.BoxGeometry(200, 400, 12, 200, 400, 2);
// (ever larger along it: the largest are the last found at one end)
const grid = fine.obj.children[0].geometry.attributes.position;
for (let i = 0; i < grid.count; i++) grid.setY(i, (grid.getY(i) * Math.abs(grid.getY(i))) / 200);
const dense = new Hull(fine);
while (!dense.grow(5));
for (const y of [100, -100]) {
  assert.ok(dense.nearest(10, y, 30, 100, at));
  const m = dense.cut(at, 30, position, place, 0);
  assert.ok(m > 0 && m <= MOST && position.subarray(0, m * 3).every(Number.isFinite));
}

const fx = new HullScars(scene),
  u = ship(),
  units = [u];
const run = (seconds, dt = 1 / 60) => {
  for (let t = 0; t < seconds; t += dt) fx.update(dt, units, camera);
};
const scars = v => fx.ships.get(v)?.scars || [];
const sound = v => {
  const s = fx.ships.get(v);
  let from = 0;
  for (const o of [...s.scars].sort((a, b) => a.from - b.from)) {
    assert.equal(o.from, from);
    from += o.n;
  }
  assert.equal(from, s.n);
  assert.equal(s.mesh.geometry.drawRange.count, s.n);
  for (const a of Object.values(s.mesh.geometry.attributes))
    for (let i = 0; i < s.n * a.itemSize; i++) assert.ok(Number.isFinite(a.array[i]));
};
run(1);
fx.hit(u, 10, 20, 9);
run(0.5);
assert.equal(scars(u).length, 0, 'a hit that cost nothing leaves nothing');
u.health -= 30;
fx.hit(u, 10, 20, 9);
run(0.5);
assert.equal(scars(u).length, 1);
sound(u);
assert.equal(scene.children.filter(c => c.isMesh && c.material === fx.material).length, 1);

// it stands where the ship stands
u.obj.position.set(70, 5, 3);
u.obj.matrix.makeRotationZ(1).setPosition(70, 5, 3); // (as unitposes.js does between two steps: the quaternion stays behind)
const turned = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), 1);
fx.update(0.01, units, camera);
const { mesh } = fx.ships.get(u);
assert.ok(mesh.position.equals(u.obj.position) && mesh.quaternion.angleTo(turned) < 1e-3, 'turned as the ship is drawn');
{
  // ... and so do its fires, whose smoke is left astern: the bow looks along -y
  const fires = new HullFires(scene),
    from = { x: 60, y: 0, z: 6, nx: 0, ny: 0, nz: 1, r: 9, own: 0.3 },
    root = new THREE.Vector3(60, 0, 6).applyMatrix4(u.obj.matrix),
    astern = new THREE.Vector3(0, 1, 0).applyQuaternion(turned),
    far = camera.clone();
  far.position.set(0, 0, 3000);
  far.updateMatrixWorld(true);
  fires.begin(0.1, far);
  fires.vent(u.obj, from, 1, false, 200);
  const at = fires.geometry.attributes.position.array,
    middle = new THREE.Vector3();
  for (let i = 0; i < fires.n; i++) middle.add(new THREE.Vector3().fromArray(at, i * 3).divideScalar(fires.n));
  assert.ok(middle.distanceTo(root) < 60, 'it burns where the wound is drawn');
  assert.ok(middle.sub(root).dot(astern) > 0);
  fires.dispose();
}
u.obj.visible = false;
fx.update(0.01, units, camera);
assert.equal(mesh.visible, false);
u.obj.visible = true;
u.obj.position.set(0, 0, 0);
u.obj.updateMatrix();

// a hard point lost: a wound, once
u.hardpoints[0].alive = false;
u.hardpoints[0].health = 0;
run(1);
assert.equal(scars(u).filter(o => o.kind === 1).length, 1);
run(1);
assert.equal(scars(u).filter(o => o.kind === 1).length, 1);
u.hardpoints[1].crippled = true;
run(1);
assert.equal(scars(u).filter(o => o.kind === 1).length, 2, 'a crippled one too');

// under half its health it vents
assert.equal(fx.fires, null);
u.health = 100;
run(1);
assert.ok(fx.fires.n > 0);
u.health = 1000;
u.hardpoints[1].health = 100;
run(1);
assert.equal(fx.fires.n, 0);

// a hard point repaired: its wound is a cold scorch, that no fire comes from; a little of its health is not enough
const wounds = () => scars(u).filter(o => o.kind === 1).length;
u.hardpoints[1].health = 10;
u.hardpoints[1].crippled = false;
run(1);
assert.equal(wounds(), 2);
u.hardpoints[1].health = 100;
run(1);
assert.equal(wounds(), 1);
const cold = scars(u).find(o => o.mended);
assert.ok(cold && fx.time - cold.born > 60);
sound(u);

// one without hard points burns too, one that was badly hurt before it was first seen needs no new hit, and none does out of sight
const bare2 = ship(0, { name: 'Bare' }),
  saved = ship(0, { name: 'Saved' });
delete bare2.hardpoints;
bare2.health = saved.health = 100;
for (const h of saved.hardpoints) h.health = 5;
for (const v of [bare2, saved]) {
  units.splice(0, 1, v);
  run(3);
  assert.ok(scars(v).length > 0 && fx.ships.get(v).vents === 3, v.type.name);
  assert.ok(fx.fires.n > 0);
  v.obj.position.y = -9000;
  run(0.1);
  assert.equal(fx.fires.n, 0, 'behind the eye');
  v.dead = true;
  run(0.1);
}
units.splice(0, 1, u);

// however many hits: so many on a ship, one cut a frame, and no fault
let cuts = 0;
const cut = fx.cut.bind(fx);
fx.cut = (...a) => {
  cuts++;
  cut(...a);
};
for (let f = 0; f < 3000; f++) {
  u.health = 1000 - (f % 900);
  fx.of(u).health = 2;
  fx.hit(u, Math.sin(f) * 95, Math.cos(f * 1.7) * 190, 9);
  cuts = 0;
  fx.update(1 / 60, units, camera);
  assert.ok(cuts <= 1);
  assert.ok(scars(u).filter(o => o.ends > 1e8).length <= SCARS.ship);
}
sound(u);
run(4);
assert.ok(scars(u).length >= SCARS.ship - 2);

{
  // a fire keeps to its wound: hits round about move it a little at a time, it never leaps (the owner, 25 December 2026)
  const v = ship(0, type);
  units.push(v);
  v.health = v.maxHealth * 0.1;
  run(6);
  const s = fx.ships.get(v),
    at = () => new Map(s.burns.map(b => [b, [b.x, b.y, b.z]]));
  assert.ok(s.burns.length >= 2);
  let was = at(),
    farthest = 0,
    moved = 0;
  for (let f = 0; f < 600; f++) {
    if (f % 12 === 0) {
      const o = s.burns[(f / 12) % s.burns.length].scar;
      fx.queue.push({ u: v, x: o.x + Math.sin(f) * o.r * 0.6, y: o.y + Math.cos(f) * o.r * 0.6, z: o.z, r: o.r, kind: 0, age: 0 });
    }
    run(1 / 30);
    const now = at();
    for (const [b, p] of now) {
      const q = was.get(b);
      if (!q) assert.ok(b.heat < 0.1, 'a new one starts small');
      else farthest = Math.max(farthest, Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) / b.r);
    }
    for (const b of was.keys()) if (!now.has(b)) moved++;
    was = now;
  }
  assert.ok(farthest < 0.08, `a fire leapt ${farthest.toFixed(2)} of its size in one picture`);
  assert.ok(moved <= 3, `fires changed places ${moved} times`);
  units.splice(units.indexOf(v), 1);
  v.dead = true;
  run(1 / 30);
}

// the whole battle's: bounded too, and counted right
const fleet = Array.from({ length: 40 }, (_, i) => ship(i * 500, type, 1 + (i % 3) / 2));
units.push(...fleet);
for (let f = 0; f < 1500; f++) {
  const v = fleet[f % 40];
  fx.ask(v, v.x + Math.sin(f) * 95, Math.cos(f * 1.7) * 190, 9, 14, 0);
  run(1 / 30);
}
run(1);
assert.ok(fx.count <= SCARS.all && fx.count > SCARS.all * 0.8, String(fx.count));
let alive = 0;
for (const s of fx.ships.values()) alive += s.scars.filter(o => o.ends > 1e8).length;
assert.equal(alive, fx.count);
for (const v of fleet) sound(v);

// fighters show none
const small = ship(0, type, 0.05);
fx.hit(small, 0, 0, 1);
assert.equal(fx.known.has(small), false);

// a ship that goes takes them along; one with a wreck hands them over, till that goes
const [a, b] = fleet,
  before = fx.count,
  had = scars(a).filter(o => o.ends > 1e8).length,
  wreck = new THREE.Group();
a.dead = b.dead = true;
scene.add(wreck);
const theirs = fx.ships.get(b).mesh;
assert.equal(fx.handOver(b, wreck), true);
assert.equal(fx.handOver(small, wreck), false);
fx.update(0.01, units, camera);
assert.equal(fx.count, before - had);
assert.ok(!fx.ships.has(a) && theirs.parent === wreck && theirs.visible);
scene.remove(wreck);
fx.update(0.01, units, camera);
assert.equal(fx.given.length, 0);
assert.equal(theirs.parent, null);

fx.dispose();
assert.equal(fx.count, 0);
assert.equal(scene.children.filter(c => c.material === fx.material).length, 0);
console.log('war hull scars: ok');
