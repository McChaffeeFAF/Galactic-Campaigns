// Galactic War fork (GPL-3.0-or-later): a ship is drawn where its parts are (war/steadyhull.js, decision 412): its hull is no turret,
// and no clip of an older model of it is played. With the game and Remake.
//
//   SWR_TEST_MOD=<Remake> node tools/test-war-steadyhull.mjs
import assert from 'node:assert/strict';

const mod = process.env.SWR_TEST_MOD;
if (!mod) {
  console.log('skipped: needs SWR_TEST_MOD (Remake)');
  process.exit(0);
}
const { loadEngine, gamePath } = await import('../war/headless.mjs');
const { db } = await loadEngine(gamePath(), mod);
const { preloadModels, getModelData, buildModel } = await import('../public/js/model.js');
const { loadALA } = await import('../public/js/ala.js');
const { hullIsTurret, clipOfAnother } = await import('../public/js/game/war/steadyhull.js');

const turrets = {
    Viscount_Star_Defender_RA: true,
    Subjugator_CIS: true,
    Deathstrike: true,
    Hammerhead_Frigate_Template: true,
    Death_Star_II: false, // left alone
    Satellite_Ion: false
  },
  clips = {
    'EU_Broadside_Cruiser IDLE': true,
    'EU_Broadside_Cruiser ATTACK': true,
    'EU_Broadside_Cruiser DEPLOY': false, // (made for the model it has)
    'Admiral_Akbar_IN DEPLOY': false, // (two bones named Hull)
    'Trident_Corvette_Unit IDLE': false
  },
  names = [...Object.keys(turrets), ...Object.keys(clips).map(n => n.split(' ')[0])],
  file = n => db.type(n).str('Space_Model_Name');
await preloadModels(names.map(file));
const shipOf = n => ({ type: db.type(n), isFighter: false, isMobile: !/Satellite/.test(n) }),
  model = n => buildModel(getModelData(file(n)), { headless: true });

for (const [n, is] of Object.entries(turrets)) {
  const type = db.type(n),
    inst = model(n),
    bones = ['Turret_Bone_Name', 'Barrel_Bone_Name'].map(k => inst.bone(type.str(k))).filter(Boolean);
  if (is) assert.ok(bones.length, `${n} has the bones`);
  assert.equal(hullIsTurret(shipOf(n), inst, ...bones), is, n);
}
for (const [row, is] of Object.entries(clips)) {
  const [n, kind] = row.split(' '),
    clip = await loadALA(`${file(n).replace(/\.alo$/i, '')}_${kind}_00.ALA`);
  assert.ok(clip?.tracks?.length, `${row}: there is one`);
  assert.equal(clipOfAnother(shipOf(n), model(n), clip), is, row);
  assert.equal(clipOfAnother({ ...shipOf(n), isFighter: true }, model(n), clip), false, 'craft are left alone');
}
console.log('ok: hulls stay with their parts');
process.exit(0);
