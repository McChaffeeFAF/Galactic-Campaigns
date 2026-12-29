// Galactic War fork (GPL-3.0-or-later): the hard points of our own ships are where their guns and engines are (war/partplace.js).
// First the models alone: public/js/game/war/partplaces.js is what tools/war-art/part_places.mjs makes of them now, each gun's place
// is on its housing and each other part's on the ship. Then, with the game and Remake, in a battle: that is where a hard point is marked,
// aimed at and hit, on every one of our ships, while what a gun reaches is still measured from where it was.
//
//   SWR_TEST_MOD=<Remake> node tools/test-war-partplaces.mjs
import assert from 'node:assert/strict';
import * as THREE from '../public/vendor/three/build/three.module.js';
import { PART_PLACES } from '../public/js/game/war/partplaces.js';
import { NEAR, OPENING, gunsOf, nearest, placesOf, shipFiles, shipModel, walled } from './war-art/part_places.mjs';

const ships = new Map(shipFiles().map(f => [f.replace(/\.ALO$/i, '').toUpperCase(), shipModel(f)]));
let guns = 0;
for (const [name, ship] of ships) {
  const now = placesOf(ship);
  assert.deepEqual(PART_PLACES[name] || {}, now, `${name}: partplaces.js is up to date (node tools/war-art/part_places.mjs)`);
  for (const [bone, at] of Object.entries(now)) {
    const p = new THREE.Vector3(...at),
      turrets = bone.includes('~') ? [{ name: bone }] : gunsOf(ship, bone);
    if (!turrets.length) {
      assert(nearest(p, ship.drawn).d < 0.5, `${name} ${bone}: on the ship`);
      continue;
    }
    guns++;
    assert(Math.min(...turrets.map(g => nearest(p, ship.housing(g.name)).d)) < 0.5, `${name} ${bone}: on a gun`);
  }
}
assert(guns > 60, `the guns of our ships were looked at (${guns})`);
console.log(`PASS: war part places: ${guns} guns' places are on their housings, the other parts' on the ship`);

if (!process.env.SWR_TEST_MOD) {
  console.log('SKIP: war part places in a battle: needs SWR_TEST_MOD');
  process.exit(0);
}
const { T, battle, arrive, db, mapNames } = await import('./war-spacing-scene.mjs');
const { warHardpointsFor } = await import('../public/js/game/war/hardpoints.js');
const seen = new Set();
let checked = 0,
  worst = 0;
for (const type of db.types.values()) {
  const name = type
      .str('Space_Model_Name')
      .replace(/\.\w+$/, '')
      .toUpperCase(),
    ship = ships.get(name);
  if (!ship || seen.has(name) || !type.list('HardPoints').length) continue;
  seen.add(name);
  const g = await battle({ sides: [[type], [T('Star_Destroyer')]], map: mapNames[0], cap: 999 }),
    { w } = g,
    u = g.book.entity.get('g0');
  if (!u?.hardpoints?.length) continue; // (a squadron's craft)
  arrive(w);
  w.warHardpoints = warHardpointsFor(g.setup);
  Object.assign(u, { x: 300, y: -200, z: 40, heading: 0.7, roll: 0 });
  u.syncObj();
  const back = p => {
    // from the battle to the model
    const c = Math.cos(u.heading),
      s = Math.sin(u.heading),
      dx = p.x - u.x,
      dy = p.y - u.y;
    return new THREE.Vector3(-s * dx + c * dy, -(c * dx + s * dy), p.z - u.z).divideScalar(u.scale);
  };
  for (const hp of u.hardpoints) {
    const turret = hp.def.str('War_Turret_Muzzles') && (hp.def.str('War_Turret_Bone') || hp.def.str('Fire_Bone_A')),
      bone = hp.def.str('Attachment_Bone'),
      p = back(hp.worldPos({ x: 0, y: 0, z: 0 }));
    if (!turret && !ship.bone(bone)) continue; // (a part of another ship's that this model has no bone for)
    const guns = /~/.test(turret) ? hp.def.list('War_Turret_Guns').map(n => ({ name: n })) : turret && gunsOf(ship, turret);
    const d = turret ? Math.min(...guns.map(x => nearest(p, ship.housing(x.name)).d)) : nearest(p, ship.drawn).d;
    if (!turret && OPENING.test(bone) && walled(p, ship.drawn, d)) continue; // in the middle of its opening
    worst = Math.max(worst, d / ship.long);
    assert(
      d <= (turret ? 0.003 : NEAR + 0.001) * ship.long,
      `${type.name} ${hp.def.name}: ${d.toFixed(1)} from ${turret ? 'its gun' : 'the ship'}`
    );
    if (turret) {
      const end = new THREE.Vector3().setFromMatrixPosition(ship.bone(bone));
      assert(back(hp.gunPos({ x: 0, y: 0, z: 0 })).distanceTo(end) < 0.5, `${hp.def.name}: its reach is measured from its bone`);
    }
    checked++;
  }
}
assert(seen.size >= 15 && checked > 100, `our ships were all looked at (${seen.size} ships, ${checked} parts)`);
console.log(
  `PASS: war part places: in a battle ${checked} parts of ${seen.size} ships are where they are seen (${(worst * 100).toFixed(2)}% at worst)`
);
process.exit(0);
