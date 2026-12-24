// Galactic War fork (GPL-3.0-or-later): the Yuuzhan Vong fleet's own models (tools/war-art/vong_*.py): each has every bone its
// weapons, bays and engines sit at, its sheets and its card, a size a battle can bear, and lights (war/vongfx.js) where they belong.
// Needs neither the game nor a mod.
//
//   node tools/test-war-vong-look.mjs
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import * as THREE from '../public/vendor/three/build/three.module.js';
import { parseALO } from '../public/js/alo.js';
import { parseDDS } from '../public/js/dds.js';
import { buildModel } from '../public/js/model.js';
import { warArt } from '../public/js/game/war/warart.js';
import { WAR_ICONS } from '../public/js/game/war/warcards.js';
import { vongGlow, vongLights } from '../public/js/game/war/vongfx.js';
import { vongBones } from '../public/js/game/war/vongdata.js';

const read = (kind, name) => {
  const url = warArt(`Data/Art/${kind}/${name}`);
  assert.ok(url && existsSync(new URL(url)), name);
  const b = readFileSync(new URL(url));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
};
const FIGHTERS = /_(SKIPPER|BOMBER|SLAYER)\./;
const fleet = vongBones().filter(([m]) => /^WAR_VONG_/.test(m));
assert.equal(fleet.length, 14);
const shown = new Map();
for (const [file, bones] of fleet) {
  const model = parseALO(read('Models', file)),
    has = new Set(model.bones.map(b => b.name.toUpperCase()));
  assert.equal(has.size, model.bones.length, file + ': two bones of one name');
  for (const b of bones) assert.ok(has.has(b.toUpperCase()), `${file}: no bone ${b}`);
  const drawn = model.meshes.filter(m => !m.collision && !m.hidden),
    faces = drawn.reduce((n, m) => n + m.subs.reduce((k, s) => k + s.geometry.indices.length / 3, 0), 0);
  assert.ok(faces < (FIGHTERS.test(file) ? 4500 : 75000), `${file}: ${faces} triangles`);
  assert.ok(
    model.meshes.some(m => m.collision),
    file + ' can be hit'
  );
  const stem = file.replace(/\.ALO$/, '');
  for (const s of ['.DDS', '_B.DDS']) {
    const dds = parseDDS(read('Textures', stem + s));
    assert.ok(dds.compressed && dds.width <= 2048 && dds.mipmaps.length > 4, stem + s);
  }
  read('Textures', stem + '_L.PNG');
  const card = stem.replace('WAR_', 'WAR_CARD_') + '.PNG';
  assert.equal(WAR_ICONS[card], 50, card);
  read('Textures', card);

  // its lights: a ship's on its drive and its basals, a fighter's a dot at its tail, all of them on the ship
  const lights = vongLights(model),
    built = buildModel(model, { headless: true }),
    seen = [];
  if (FIGHTERS.test(file)) assert.ok(lights.craft && !lights.length, file);
  else assert.ok(lights.filter(l => l.look.engine).length >= 3 && lights.some(l => !l.look.engine), file);
  const obj = new THREE.Group();
  obj.position.set(1000, 500, 0);
  obj.scale.setScalar(1.2);
  obj.updateMatrix();
  const u = { id: 7, model: built, obj, scale: 1.2, speed: 1, maxSpeed: 2, hyper: null, anim: null, engineAlive: () => true };
  const batch = { count: 0, add: (...a) => (batch.count++, seen.push(a)) };
  assert.equal(vongGlow(u, batch, 3, { position: new THREE.Vector3(0, 0, 9000) }), true);
  assert.ok(seen.length && seen.length <= 40 && seen.every(a => a.every(Number.isFinite)), file);
  const long = built.box.max.y - built.box.min.y;
  for (const a of seen) assert.ok(Math.hypot(a[0] - 1000, a[1] - 500) < long * 1.2, file + ': a light off the ship');
  const engine = FIGHTERS.test(file) ? seen[0] : seen[seen.length - 1];
  if (FIGHTERS.test(file)) assert.ok(engine[1] > 500, file + ' is lit at its tail');
  assert.equal(vongGlow({ ...u, hyper: {} }, { add: assert.fail }, 3, null), true, 'dark while it arrives');
  shown.set(stem, lights);
}
assert.ok(shown.get('WAR_VONG_SPORE').filter(l => l.look.rgb[1] > 0.8).length >= 8, 'the sacs');
assert.ok(shown.get('WAR_VONG_DREADNOUGHT').filter(l => l.look.rgb[0] === 1).length >= 8, 'the rents');
assert.equal(
  vongGlow({ model: { model: { bones: [{ name: 'DB_Engines_B' }] } } }, null, 3, null),
  false,
  'another ship keeps its own engine lights'
);
console.log('war vong look OK');
