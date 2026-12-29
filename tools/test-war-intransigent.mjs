// Galactic War fork (GPL-3.0-or-later): the Intransigent, the Separatist Star Destroyer (war/cisfleet.js, decision 466): the owner's
// numbers, her card, her parts on her model, which way her guns bear, who builds her and who doesn't, and N-K Necrosis in her.
//
//   SWR_TEST_MOD=<Remake> node tools/test-war-intransigent.mjs
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { bootWar, gamePath } from '../war/headless.mjs';

const mod = process.env.SWR_TEST_MOD;
if (!mod || !existsSync(mod)) {
  console.log('skipped: no SWR_TEST_MOD');
  process.exit(0);
}
const { parseALO } = await import('../public/js/alo.js'),
  { CIS_FLEET, addCisFleet, cisPart, partsOf } = await import('../public/js/game/war/cisfleet.js'),
  { PART_PLACES } = await import('../public/js/game/war/partplaces.js'),
  { TURRET_CLEAR } = await import('../public/js/game/war/turretclear.js'),
  { warArt } = await import('../public/js/game/war/warart.js');
const NAME = 'War_Intransigent_CIS',
  d = CIS_FLEET[NAME],
  parts = partsOf(d);

// ---- her model: a bone on the ship for every part, a turret for every gun that turns
const file = (folder, name) => {
  const at = warArt(`Data/Art/${folder}/${name}`);
  assert.ok(at, `${name} comes from our own folder`);
  const b = readFileSync(new URL(at));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
};
const model = parseALO(file('Models', d.model)),
  bones = new Map(model.bones.map(b => [b.name, b])),
  box = [...model.meshes.find(m => m.name === 'Collision').bbox];
for (const n of [d.card, d.radar[0]]) assert.ok(file('Textures', n).byteLength > 500, n);
assert.ok(Math.abs(box[4] - box[1] - 2 * d.half[0]) < 60 && Math.abs(box[3] - box[0] - 2 * d.half[1]) < 40, `her size: ${box}`);
assert.equal(new Set(parts.map(p => p.bone)).size, parts.length);
for (const { bone, gun } of parts) {
  const at = [3, 7, 11].map(i => bones.get(bone)?.matrix[i]);
  assert.ok(
    at.every((v, i) => v > box[i] - 40 && v < box[i + 3] + 40),
    `${bone} at ${at}`
  );
  if (bone.endsWith('_R'))
    assert.ok(
      parts.some(p => p.bone === bone.slice(0, -1) + 'L'),
      bone
    );
  assert.equal(bones.has(bone + '@0') && bones.has(bone + '@0B'), !!gun?.turret, `${bone} turns`);
  if (gun?.turret && bone.endsWith('_R')) assert.ok(TURRET_CLEAR.WAR_INTRANSIGENT[bone + '@0'], `${bone}: how far it may turn`);
  if (gun?.turret) assert.ok(PART_PLACES.WAR_INTRANSIGENT[bone], `${bone}: where it is aimed at`);
}
// every gun drawn on her is a part
assert.equal(model.bones.filter(b => /@0$/.test(b.name)).length, parts.filter(p => p.gun?.turret).length);

// ---- the ship
const war = await bootWar({ mod, seed: 7 }),
  g = war.galaxy,
  { db } = await import('../public/js/gamedata.js'),
  { aiProductionBlock, setTechLevel } = await import('../public/js/game/galacticproduction.js'),
  { catalogue, drawHulls, hullRole, rankHulls, shipClass, stationTypes } = await import('../public/js/game/war/ai/spending.js'),
  { CAPTURED_HULLS } = await import('../public/js/game/war/typeoverlay.js'),
  { HIRED } = await import('../public/js/game/war/hired.js'),
  { independentShips } = await import('../public/js/game/war/independents.js'),
  { HERO_SHIPS, heroOf } = await import('../public/js/game/war/heroshipdata.js'),
  { isMega, isSuperweapon } = await import('../public/js/game/war/ai/megaships.js'),
  { placeStartingForce } = await import('../public/js/game/galaxy.js');
await war.step();
const T = n => db.type(n),
  V = T(NAME),
  rival = T('Star_Destroyer_II'),
  nums = (t, ...keys) => keys.map(k => t.num(k, NaN));
assert.ok(V);
assert.deepEqual(
  nums(
    V,
    'Tech_Level',
    'Population_Value',
    'Build_Cost_Credits',
    'Build_Time_Seconds',
    'Tactical_Health',
    'Shield_Points',
    'Shield_Refresh_Rate'
  ),
  [4, 25, 13000, 95, 85000, 48000, 400],
  "the owner's numbers"
);
assert.deepEqual([...nums(V, 'Max_Speed', 'Max_Rate_Of_Turn'), V.str('Armor_Type')], [2.5, 0.09, 'Armor_Starship_110']);
assert.equal(V.num('Build_Time_Seconds'), rival.num('Build_Time_Seconds'));
assert.ok(V.num('AI_Combat_Power') <= rival.num('AI_Combat_Power') && V.num('AI_Combat_Power') > 12000);
assert.deepEqual(
  ['Starting_Spawned_Units_Tech_0', 'Reserve_Spawned_Units_Tech_0'].map(k => V.tuples(k).map(([s, n]) => [s, +n])),
  [
    [
      ['Vulture_Droid_Squadron', 2],
      ['Hyena_Droid_Squadron', 1]
    ],
    [
      ['Vulture_Droid_Squadron', 6],
      ['Hyena_Droid_Squadron', 3]
    ]
  ]
);
assert.ok(!isMega(V) && V.raw('SFXEvent_Select')?.length && V.raw('SFXEvent_Engine_Idle_Loop')?.length, 'she is heard');
assert.equal(V.str('Death_Clone'), '', 'she breaks up as our ships do');

// ---- her parts: about as much together as her hull; her guns
const list = V.list('HardPoints').map(n => db.hardpoint(n));
assert.equal(list.length, parts.length);
const health = list.reduce((n, h) => n + h.num('Health', 0), 0);
assert.ok(Math.abs(health - 85000) < 3000, `her parts stand ${health} together`);
for (const h of list) {
  assert.ok(h.bool('Is_Targetable') && h.bool('Is_Destroyable') && h.num('Health', 0) > 0, h.name);
  if (/WEAPON/.test(h.str('Type'))) assert.ok(T(h.str('Fire_Projectile_Type'))?.num('Projectile_Damage', 0) > 0, h.name);
}
const count = re => list.filter(h => re.test(h.str('Type'))).length;
assert.deepEqual([count(/WEAPON/), count(/FIGHTER_BAY/), count(/ENGINE/), count(/SHIELD_GENERATOR/)], [32, 5, 5, 1]);

// ---- her card, in plain words
const card = V.list('Encyclopedia_Text')
  .map(id => db.t(id))
  .join('\n');
for (const s of [
  'Strong ahead',
  'weak at the flanks',
  'beside or behind her',
  '18 × Flak turret',
  '2 × Fixed heavy ion lance',
  '2 Vulture droid squadrons (+6)',
  '1 Hyena bomber squadron (+3)'
])
  assert.ok(card.includes(s), `${s} in: ${card}`);
assert.ok(!/undefined|NaN|TEXT_/.test(card), card);
assert.equal(db.t(V.str('Text_ID')), 'Intransigent-class Star Destroyer');

// ---- made once
const before = db.types.size;
addCisFleet(db, null);
assert.equal(db.types.size, before);

// ---- the CIS builds her at its yards from tech 4 on, and nobody else ever
const planet = g.planets.find(p => p.name === 'Muunilinst_GC') || g.planets[0];
const block = (owner, yard, tech) => {
  setTechLevel(g, owner, tech);
  planet.owner = planet.stationOwner = owner;
  planet.orbitalStructures.length = 0;
  g.fleets.splice(0, g.fleets.length, ...g.fleets.filter(f => f.planet !== planet.index));
  placeStartingForce(planet, owner, stationTypes(owner).sort((a, b) => b.num('Base_Level', 0) - a.num('Base_Level', 0))[0], g.fleets);
  if (yard) placeStartingForce(planet, owner, T(yard), g.fleets);
  planet.spaceLevel = 5;
  return aiProductionBlock(g, planet.index, owner, V);
};
assert.equal(block('CIS', 'GC_Shipyard_CIS', 4), null);
assert.ok(block('CIS', null, 4), 'not without a yard');
assert.ok(block('CIS', 'GC_Shipyard_CIS', 3), 'nor before tech 4');
for (const [owner, yard] of [
  ['Empire', 'GC_Shipyard2_E'],
  ['RebelAlliance', 'GC_Shipyard2_RA'],
  ['CriminalUnderworld', 'GC_Shipyard2_CU']
])
  assert.ok(block(owner, yard, 5), `not the ${owner}, at a world of the Separatists`);
for (const p of g.players)
  assert.equal(
    catalogue(p.faction).some(c => c.type === V),
    p.faction === 'CIS',
    `${p.faction}'s computer`
  );
assert.ok(shipClass(V) === 'capital' && ['line', 'carrier'].includes(hullRole(V, 'capital')));
{
  // of the CIS's line ships at tech 4 it draws her often, but never her alone (decision 467)
  const line = catalogue('CIS').filter(
      c =>
        c.cls === 'capital' &&
        !isMega(c.type) &&
        !isSuperweapon(c.type) &&
        c.type.num('Tech_Level') <= 4 &&
        hullRole(c.type, 'capital') === 'line'
    ),
    state = { seed: 4 },
    ranked = rankHulls(line, { cls: 'capital', have: { classPop: 0, roles: {}, hulls: new Map() }, classTarget: 100 });
  let hers = 0;
  for (let i = 0; i < 1000; i++) if (drawHulls(ranked, { kind: 'main', taste: i * 7919, most: 100, state })[0].type.name === NAME) hers++;
  assert.ok(hers > 100 && hers < 500, `the computer's CIS draws her ${hers} times in 1000`);
}
assert.ok(!JSON.stringify([CAPTURED_HULLS, HIRED]).includes('Intransigent'), 'in no list of captured or hired ships');
assert.ok(!independentShips().includes(V));
assert.deepEqual(
  [...db.types.values()]
    .filter(t => /intransigent/i.test(t.name))
    .map(t => t.name)
    .sort(),
  [NAME, 'War_Necrosis_Intransigent']
);

// her flak leaves the big ships alone (the mod's does too)
for (const { bone } of partsOf(CIS_FLEET[NAME]).filter(p => p.kind === 'flak'))
  assert.ok(db.hardpoints.get(cisPart(NAME, bone).toUpperCase()).list('Fire_Category_Restrictions').includes('Capital'), bone);
{
  // a save from when the CIS stopped at tech 3: it catches up with the era on the first think
  const cis = g.players.find(p => p.faction === 'CIS'),
    { ai } = war.game;
  while (!ai.era) await war.step();
  const old = { level: ai.era.level, war: g.warEra, tech: cis.tech };
  ai.era.level = 5;
  cis.tech = 3;
  for (let i = 0; i < 400 && cis.tech < cis.maxTech; i++) await war.step();
  assert.equal(cis.tech, 5);
  ai.era.level = old.level;
  g.warEra = old.war;
  for (const p of g.players) p.tech = Math.min(p.tech, p === cis ? old.tech : p.tech);
}

// ---- N-K Necrosis: the Providence in era 3, her from era 4 on
{
  const row = HERO_SHIPS.find(h => h.hero === 'necrosis'),
    N = T('War_Necrosis_Intransigent');
  assert.deepEqual(row.ships, [null, null, 'War_Necrosis_Providence', 'War_Necrosis_Intransigent', 'War_Necrosis_Intransigent']);
  assert.equal(heroOf(N.name), row);
  assert.deepEqual(nums(N, 'Tactical_Health', 'Shield_Points', 'Population_Value', 'Tech_Level'), [85000, 48000, 25, 99]);
  assert.ok(N.bool('Is_Named_Hero') && N.str('Icon_Name') === 'i_button_CIS_Grievous2.tga' && N.str('Space_Model_Name') === d.model);
  assert.equal(db.t(N.str('Text_ID')), 'N-K Necrosis');
  const says = t =>
    t
      .list('Encyclopedia_Text')
      .map(id => db.t(id))
      .join(' ');
  assert.equal(says(N), says(T('War_Necrosis_Providence')), 'the same words on either ship');
  assert.deepEqual(
    N.sub('Unit_Abilities_Data')[0].children.length,
    1 + (T('War_Necrosis_Intransigent').parent.sub('Unit_Abilities_Data')[0]?.children.length || 0)
  );
}

// ---- in a battle: strong ahead, weak at the flanks, next to nothing behind; and she turns her bow to what she fights
const Sim = await import('../public/js/game/sim.js'),
  THREE = await import('../public/vendor/three/build/three.module.js'),
  { preloadModels } = await import('../public/js/model.js'),
  { loadMap } = await import('../public/js/ted.js'),
  { seedSim } = await import('../public/js/game/simrandom.js'),
  { warHardpointsFor } = await import('../public/js/game/war/hardpoints.js'),
  names = new Set();
for (const t of [V, rival]) Sim.modelsForType(t, null, names, new Set());
await preloadModels([...names].filter(Boolean));
const map = await loadMap('RM01_Space_Planet_Kuat.TED');
const quiet = new Proxy(function () {}, { get: (o, k) => (k === Symbol.toPrimitive ? () => 0 : quiet), apply: () => undefined });
const arena = () => {
  Sim.resetEntityIds();
  seedSim(3);
  const w = new Sim.World({ scene: new THREE.Scene(), fx: quiet, audio: quiet, map });
  Object.assign(w, {
    modelOpts: { headless: true },
    artReady: () => true,
    onEvent() {},
    fog: false,
    skirmish: true,
    warHardpoints: warHardpointsFor({ warBattle: true })
  });
  const ps = ['CIS', 'Empire'].map((f, i) => w.addPlayer(new Sim.Player(i, w.addTeam(new Sim.Team(i, f)), { credits: 0 })));
  return { w, put: (t, p, x, y, h = 0) => Object.assign(w.spawn(t, ps[p], x, y, h), { hyper: null }) };
};
{
  const { w, put } = arena(),
    u = put(V, 0, 0, 0),
    bearing = [0, 45, 90, 135, 180].map(deg => {
      const foe = put(rival, 1, 1500 * Math.cos((deg * Math.PI) / 180), 1500 * Math.sin((deg * Math.PI) / 180));
      const heavy = u.hardpoints.filter(h => h.isWeapon && !/FLAK/.test(h.def.name) && w.canBear(u, h, foe)).length;
      foe.dead = true;
      return heavy;
    });
  assert.ok(bearing[0] === 14 && bearing[1] >= 12 && bearing[2] > 0 && bearing[2] <= 6, `heavy guns that bear: ${bearing}`);
  assert.deepEqual(bearing.slice(3), [0, 0], `heavy guns that bear: ${bearing}`);
  assert.equal(u.hardpoints.length, parts.length);
  const S = w.sideFirepower(u);
  assert.ok(S[0] > 1.5 * Math.max(...S.slice(1)), `her strong side is her bow: ${S}`);
}
{
  const { w, put } = arena(),
    u = put(V, 0, 0, 0),
    foe = put(rival, 1, 0, 1700);
  foe.holdFire = true;
  foe.maxHealth = foe.health = 1e8;
  u.setOrder({ kind: 'attack', target: foe });
  for (let i = 0; i < 90 * 30; i++) w.update(1 / 30);
  const off = Math.atan2(foe.y - u.y, foe.x - u.x) - u.heading;
  assert.ok(Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) < 0.2, `she looks ${off} off what she attacks`);
}
console.log(`PASS: the Intransigent: ${parts.length} parts standing ${health} together`);
process.exit(0);
