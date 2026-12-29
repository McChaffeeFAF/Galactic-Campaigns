// Galactic War fork (GPL-3.0-or-later): what the heroes of decision 440 do in a battle (war/herobattle.js, passives.js). Needs the
// game and Remake.
//
//   node tools/test-war-herobattle.mjs
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { bootWar, gamePath } from '../war/headless.mjs';

const mod = process.env.SWR_REMAKE || 'C:/Program Files (x86)/Steam/steamapps/workshop/content/32470/3372762649';
try {
  gamePath();
  if (!existsSync(mod)) throw 0;
} catch {
  console.log('skipped: no game install or no Remake at', mod);
  process.exit(0);
}
await bootWar({ mod, seed: 7 });
const { db } = await import('../public/js/gamedata.js'),
  { ANALYSIS, FEUDS, ORDERLY, RECKLESS } = await import('../public/js/game/war/heroshipdata.js'),
  { analysis, feudAim, heroTick } = await import('../public/js/game/war/herobattle.js'),
  { heroWords } = await import('../public/js/game/war/herowords.js'),
  { passiveHit } = await import('../public/js/game/war/passives.js'),
  { retreatPace } = await import('../public/js/game/war/officertactics.js'),
  { abilityStates } = await import('../public/js/game/war/abilitystate.js'),
  { STATES } = await import('../public/js/game/war/abilityfamily.js'),
  THREE = await import('../public/vendor/three/build/three.module.js'),
  { World, Team, Player, modelsForType } = await import('../public/js/game/sim.js'),
  { preloadModels } = await import('../public/js/model.js'),
  { loadMap } = await import('../public/js/ted.js'),
  { seedSim } = await import('../public/js/game/simrandom.js');
const map = await loadMap('RM01_Space_Planet_Kuat.TED'),
  T = n => db.type(n),
  plain = T('Star_Destroyer'),
  models = new Set();
const names = ['War_Pellaeon_Chimaera', 'War_Daala_Gorgon', 'War_Gallandro_Widow', 'War_Bokatan_Kandosii', 'War_Kalani_Recusant'];
names.push('War_Kalani_Providence', 'War_Maul_Keldabe', 'Star_Destroyer');
for (const n of names) modelsForType(T(n), null, models, new Set());
await preloadModels([...models].filter(Boolean));
map.warScale = 2; // (a war's battle is known by it: war/entryareas.js)
const nothing = new Proxy({}, { get: () => () => {} });
function battle() {
  seedSim(5);
  const w = new World({ scene: new THREE.Scene(), fx: nothing, audio: nothing, map });
  w.modelOpts = { headless: true };
  w.artReady = () => true;
  w.onEvent = () => {};
  w.fog = false;
  const [a, b] = ['CIS', 'Empire'].map((n, i) => w.addPlayer(new Player(i, w.addTeam(new Team(i, n)), {})));
  return { w, a, b };
}
const run = (w, seconds) => {
    for (let i = 0; i < Math.round(seconds * 30); i++) w.update(1 / 30);
  },
  beat = w => ((w.warHeroBeat = -1), heroTick(w)),
  near = (x, y) => Math.abs(x - y) < 1e-9,
  has = (w, u, state) => abilityStates(w).find(r => r[0] === u && r[1] === state);

// ---- all of them can be put in a battle
{
  const { w, a } = battle();
  for (const [i, n] of names.entries()) {
    const u = w.spawn(T(n), a, i * 900, 0);
    assert.ok(u.maxHealth > 0 && u.maxRange > 0, n);
  }
}

// ---- General Kalani
assert.deepEqual([0, 29, 30, 60, 1e4].map(analysis), [0, 0, ANALYSIS.step, 2 * ANALYSIS.step, ANALYSIS.most]);
{
  const { w, a, b } = battle(),
    he = w.spawn(T('War_Kalani_Recusant'), a, 0, 0),
    by = w.spawn(plain, a, 1500, 0),
    far = w.spawn(plain, a, ANALYSIS.reach + 4000, 0),
    foe = w.spawn(plain, b, 0, 1500);
  for (const u of [he, by, far, foe]) (u.holdFire = true), u.setOrder({ kind: 'idle', held: true });
  run(w, 5);
  assert.equal(by.mods.damageDealt, 1, 'nothing yet');
  w.time = ANALYSIS.every * 3 + 1;
  run(w, 3);
  assert.ok(near(by.mods.damageDealt, 1 + 3 * ANALYSIS.step) && near(he.mods.damageDealt, 1 + 3 * ANALYSIS.step), 'it doesn’t pile up');
  assert.deepEqual([far.mods.damageDealt, foe.mods.damageDealt], [1, 1], 'only near him, and his own side');
  assert.equal(has(w, he, 'analyst')[2], ANALYSIS.reach);
  assert.equal(has(w, he, 'says-analyst')[2], 6);
  w.time = 5000;
  beat(w);
  assert.ok(near(by.mods.damageDealt, 1 + ANALYSIS.most), 'and no more than that');
  he.dead = true;
  run(w, 2);
  assert.equal(by.mods.damageDealt, 1, 'gone with him');
  assert.ok(!has(w, he, 'analyst'));
}

// ---- Natasi Daala
{
  const { w, a, b } = battle(),
    she = w.spawn(T('War_Daala_Gorgon'), b, 0, 0),
    by = w.spawn(plain, b, 1500, 0);
  const foes = [w.spawn(plain, a, 0, 9000)];
  beat(w);
  assert.equal(by.mods.damageDealt, 1, 'not with the larger fleet');
  for (let i = 0; i < 3; i++) foes.push(w.spawn(plain, a, 2000 * i, 9000));
  beat(w);
  assert.ok(near(by.mods.damageDealt, 1 + RECKLESS.damage) && near(she.mods.damageDealt, 1 + RECKLESS.damage));
  assert.ok(has(w, she, 'reckless') && has(w, she, 'says-reckless')[2] === 25);
  for (const f of foes) f.dead = true;
  w.time += 2;
  beat(w);
  assert.ok(!has(w, she, 'reckless'));
}

// ---- Gilad Pellaeon: both ways a side can withdraw ask retreatPace
{
  const { w, a, b } = battle(),
    he = w.spawn(T('War_Pellaeon_Chimaera'), b, 0, 0);
  assert.deepEqual([retreatPace(w, b, []), retreatPace(w, a, [])], [ORDERLY.pace, 1]);
  assert.ok(!has(w, he, 'orderly'));
  w.warBattleAI = { withdrawals: [{ player: b, left: 100 }] };
  assert.ok(has(w, he, 'orderly') && has(w, he, 'says-orderly'));
  w.warBattleAI = { withdrawals: [{ player: a, left: 100 }] };
  assert.ok(!has(w, he, 'orderly'), 'not when the enemy goes');
  w.warBattleAI = undefined;
  he.dead = true;
  assert.equal(retreatPace(w, b, []), 1);
}

// ---- Bo-Katan Kryze and Maul's ship
{
  const she = T('War_Bokatan_Kandosii'),
    maul = T('War_Maul_Keldabe');
  assert.ok(near(passiveHit(maul, she, null), FEUDS.bokatan.damage * passiveHit(maul, plain, null)));
  assert.ok(near(passiveHit(plain, she, null), passiveHit(plain, plain, null)), 'nobody else’s');
  assert.ok(near(passiveHit(she, maul, null), passiveHit(plain, maul, null)), 'nor his on hers');
  const { w, a, b } = battle(),
    u = w.spawn(she, a, 0, 0),
    first = w.spawn(plain, b, 500, 0),
    prey = w.spawn(maul, b, u.maxRange, 0);
  assert.equal(feudAim(w, u, first), prey, 'the computer has her go for him');
  assert.equal(feudAim(w, first, u), u);
  u.target = prey;
  assert.ok(has(w, u, 'feud')[3] === prey && has(w, prey, 'mark'));
  prey.x = u.maxRange * 4;
  assert.equal(feudAim(w, u, first), first, 'when he is near');
}

// ---- every look is one of ours; the words come once, and again when they grow
for (const s of ['analyst', 'analysed', 'reckless', 'bold', 'orderly', 'feud']) assert.ok(STATES[s]?.look, s);
{
  const said = [],
    view = { floatText: (x, y, z, text) => said.push(text) },
    u = { id: 1, x: 0, y: 0, z: 0, height: 5, obj: { visible: false } };
  heroWords(view, [[u, 'says-analyst', 2, null]]);
  assert.equal(said.length, 0, 'not of a ship nobody sees');
  u.obj.visible = true;
  for (const n of [2, 2, 4]) heroWords(view, [[u, 'says-analyst', n, null]]);
  assert.deepEqual(said, ['Analysis: 2% more damage', 'Analysis: 4% more damage']);
}
console.log('PASS: Kalani, Daala, Pellaeon and Bo-Katan do in a battle what their cards say, and it shows');
process.exit(0);
