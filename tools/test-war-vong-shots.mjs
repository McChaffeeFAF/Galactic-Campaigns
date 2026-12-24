// Galactic War fork (GPL-3.0-or-later): how the Yuuzhan Vong's weapons look (war/vongshots.js, DESIGN.md §6 decision 284): every
// shot of theirs has a look and names a burst it can draw, nobody else's shots are touched, and the whole is one bounded draw.
// Needs neither the game nor a mod.
//
//   node tools/test-war-vong-shots.mjs
import assert from 'node:assert/strict';
import * as THREE from '../public/vendor/three/build/three.module.js';
import { addVong } from '../public/js/game/war/vongdata.js';
import { VongShots, vongShip, vongShotLook, vongSplashLook } from '../public/js/game/war/vongshots.js';

// the shots as the game's types get them, from a mod that has just what vongdata.js builds on
class Type {
  constructor(tag, name) {
    Object.assign(this, { tag, name, props: new Map() });
  }
  str(key) {
    return this.props.get(key.toLowerCase())?.[0] ?? this.parent?.str(key) ?? '';
  }
  num(key, or = 0) {
    return parseFloat(this.str(key)) || or;
  }
  list(key) {
    return this.str(key)
      .split(/[\s,|]+/)
      .filter(Boolean);
  }
  val(key) {
    return this.str(key);
  }
}
const types = new Map(),
  db = {
    type: n => types.get(String(n).toUpperCase()),
    addType: t => types.set(t.name.toUpperCase(), t),
    hardpoints: new Map(),
    text: new Map(),
    factions: new Map()
  };
for (const n of 'Light Medium Heavy Heavy_Weak'.split(' ')) db.addType(new Type('Projectile', 'Proj_Plasma_' + n));
for (const n of ['Proj_Magma_Missile', 'Proj_Spore_Missile']) db.addType(new Type('Projectile', n));
for (const n of 'Capital_Base Spacecraft_Base Super_Base Frigate_Base Corvette_Base'.split(' ')) db.addType(new Type('SpaceUnit', n));
try {
  addVong(db, Type);
} catch (e) {
  if (!types.has('WAR_PROJ_VONG_GOB')) throw e; // (the ships after the shots want more of the mod than this)
}
const shots = [...types.values()].filter(t => /^War_Proj_Vong_/.test(t.name));
assert.equal(shots.length, 8);
for (const def of shots) {
  const look = vongShotLook(def);
  assert.ok(look, def.name + ' has a look');
  for (const key of ['Object_Detonation', 'Object_Armor_Reduced_Detonation', 'Absorbed_By_Shields']) {
    const burst = db.type(def.str(`Projectile_${key}_Particle`));
    assert.equal(vongSplashLook(burst?.str('Space_Model_Name')), look, `${def.name}: ${key}`);
  }
}
assert.equal(vongShotLook({ name: 'Proj_Plasma_Light' }), null);
assert.equal(vongSplashLook('P_EXPLOSION.ALO'), null);
assert.equal(vongSplashLook(''), null);
assert.ok(vongShip({ type: { name: 'War_Vong_Matalok' } }) && !vongShip({ type: { name: 'Star_Destroyer' } }) && !vongShip(null));

const scene = new THREE.Scene(),
  camera = new THREE.PerspectiveCamera(45, 16 / 9, 1, 1e5),
  fx = new VongShots(scene);
camera.position.set(0, -2000, 1500);
camera.lookAt(0, 0, 0);
camera.updateMatrixWorld(true);
const sound = () => {
  const { position, uv, look } = fx.geometry.attributes;
  for (const a of [position, uv, look]) for (let i = 0; i < fx.n * a.itemSize; i++) assert.ok(Number.isFinite(a.array[i]));
  assert.ok(fx.n <= fx.most && fx.i === fx.geometry.drawRange.count);
};
const shot = (def, i, v = [900, 0, 0]) => ({ def, x: i * 10, y: 0, z: 0, vx: v[0], vy: v[1], vz: v[2], age: 0.01 });
assert.equal(fx.shot({ def: { name: 'Proj_Plasma_Light' } }), false);

// each kind flies, straight at the eye too, is drawn while it is told of, and gone once it is not
for (const def of shots)
  for (const v of [
    [900, 0, 0],
    [0, -720, 540],
    [0, 0, 0]
  ]) {
    const p = shot(def, 0, v);
    for (let f = 0; f < 40; f++) {
      p.x += v[0] / 60;
      p.y += v[1] / 60;
      p.z += v[2] / 60;
      p.age += 1 / 60;
      assert.equal(fx.shot(p), true);
      fx.update(1 / 60, camera);
      sound();
      assert.ok(fx.n >= 4, def.name);
    }
    for (let f = 0; f < 90; f++) fx.update(1 / 60, camera);
    assert.equal(fx.n, 0, def.name + ' is gone');
    assert.equal(fx.mesh.visible, false);
  }

// a paused battle: nothing ages, nothing is shed
const still = shot(
  shots.find(d => /Magma/.test(d.name)),
  3
);
fx.shot(still);
fx.update(0, camera);
const shed = fx.puffs.length;
for (let f = 0; f < 50; f++) {
  fx.shot(still);
  fx.update(0, camera);
}
assert.equal(fx.puffs.length, shed);

// a swarm beyond any battle's: bounded, and no fault
const ship = { id: 1, x: 0, y: 0, z: 0, visualRadius: 400, type: { name: 'War_Vong_Matalok' } },
  many = Array.from({ length: 2500 }, (_, i) => shot(shots[i % 8], i));
let worst = 0;
for (let f = 0; f < 60; f++) {
  for (const p of many) {
    p.x += 15;
    p.age += 1 / 60;
    fx.shot(p);
  }
  for (let i = 0; i < 40; i++) {
    fx.splash(vongShotLook(shots[i % 8]), i, 0, 0, i % 2 === 0);
    fx.swallow(ship, i, 0, 0);
  }
  const t = performance.now();
  fx.update(1 / 60, camera);
  worst = Math.max(worst, performance.now() - t);
  sound();
}
assert.ok(fx.puffs.length <= 2000 && fx.bursts.length <= 260 && fx.voids.length <= 70);
console.log(`war vong shots: ok (2,500 shots at once: ${worst.toFixed(1)} ms at worst)`);
