// Galactic War fork (GPL-3.0-or-later): the Dissident, the CIS's carrier and flak ship (war/cisfleet.js, decision 473): the owner's
// numbers, her parts on her model, her squadrons and card, what her flak fires at, who builds her, and the Sabaoth she takes the place of.
//
//   SWR_TEST_MOD=<Remake> node tools/test-war-dissident.mjs
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { bootWar } from '../war/headless.mjs';

const mod = process.env.SWR_TEST_MOD;
if (!mod || !existsSync(mod)) {
  console.log('skipped: no SWR_TEST_MOD');
  process.exit(0);
}
const { parseALO } = await import('../public/js/alo.js'),
  { CIS_FLEET, partsOf } = await import('../public/js/game/war/cisfleet.js'),
  { PART_PLACES } = await import('../public/js/game/war/partplaces.js'),
  { TURRET_CLEAR } = await import('../public/js/game/war/turretclear.js'),
  { warArt } = await import('../public/js/game/war/warart.js');
const NAME = 'War_Dissident_CIS',
  SABAOTH = 'Sabaoth_Destroyer_CIS',
  d = CIS_FLEET[NAME],
  parts = partsOf(d);

// ---- her model: a bone on the ship for every part, a turret for every gun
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
assert.ok(Math.abs(box[4] - box[1] - 2 * d.half[0]) < 20 && Math.abs(box[3] - box[0] - 2 * d.half[1]) < 20, `her size: ${box}`);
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
  assert.equal(bones.has(bone + '@0') && bones.has(bone + '@0B'), !!gun, `${bone} turns`);
  if (gun && !bone.endsWith('_L')) assert.ok(TURRET_CLEAR.WAR_DISSIDENT[bone + '@0'], `${bone}: how far it may turn`);
  if (gun) assert.ok(PART_PLACES.WAR_DISSIDENT[bone], `${bone}: where it is aimed at`);
}
assert.equal(model.bones.filter(b => /@0$/.test(b.name)).length, parts.filter(p => p.gun).length, 'every gun drawn is a part');

// ---- the ship
const war = await bootWar({ mod, seed: 7 }),
  g = war.galaxy,
  { db } = await import('../public/js/gamedata.js'),
  { aiProductionBlock, availableUnits, cancelProduction, setTechLevel, stepProduction } = await import(
    '../public/js/game/galacticproduction.js'
  ),
  { catalogue, drawHulls, hullRole, rankHulls, shipClass, stationTypes } = await import('../public/js/game/war/ai/spending.js'),
  { CAPTURED_HULLS } = await import('../public/js/game/war/typeoverlay.js'),
  { CIS_CAPTURED } = await import('../public/js/game/war/cisships.js'),
  { FLAGSHIPS } = await import('../public/js/game/war/commander.js'),
  { HERO_SHIPS } = await import('../public/js/game/war/heroshipdata.js'),
  { HIRED } = await import('../public/js/game/war/hired.js'),
  { independentShips } = await import('../public/js/game/war/independents.js'),
  { isMega, isSuperweapon } = await import('../public/js/game/war/ai/megaships.js'),
  { kingForces } = await import('../public/js/game/war/officerraids.js'),
  { placeStartingForce } = await import('../public/js/game/galaxy.js');
await war.step();
const T = n => db.type(n),
  V = T(NAME),
  old = T(SABAOTH),
  nums = (t, ...keys) => keys.map(k => t.num(k, NaN));
assert.ok(V && old);
assert.deepEqual(
  nums(
    V,
    'Tech_Level',
    'Population_Value',
    'Build_Cost_Credits',
    'Build_Time_Seconds',
    'Tactical_Health',
    'Shield_Points',
    'Shield_Refresh_Rate',
    'Max_Speed',
    'Max_Rate_Of_Turn'
  ),
  [4, 20, 10500, 70, 48000, 40000, 340, 3, 0.14],
  'the numbers the owner approved'
);
assert.equal(V.str('Armor_Type'), 'Armor_Starship_090');
assert.deepEqual(
  nums(V, 'Population_Value', 'Build_Cost_Credits', 'Build_Time_Seconds'),
  nums(old, 'Population_Value', 'Build_Cost_Credits', 'Build_Time_Seconds'),
  "the Sabaoth's room, price and time"
);
assert.deepEqual(
  ['Starting_Spawned_Units_Tech_0', 'Reserve_Spawned_Units_Tech_0'].map(k => V.tuples(k).map(([s, n]) => [s, +n])),
  [
    [
      ['Vulture_Droid_Squadron', 4],
      ['Tri_Fighter_Squadron', 1],
      ['Hyena_Droid_Squadron', 1]
    ],
    [
      ['Vulture_Droid_Squadron', 8],
      ['Tri_Fighter_Squadron', 3],
      ['Hyena_Droid_Squadron', 3]
    ]
  ]
);
assert.ok(!isMega(V) && V.raw('SFXEvent_Select')?.length && V.raw('SFXEvent_Engine_Idle_Loop')?.length, 'she is heard');
assert.equal(V.str('Death_Clone'), '', 'she breaks up as our ships do');

// ---- her parts and guns
const list = V.list('HardPoints').map(n => db.hardpoint(n)),
  count = re => list.filter(h => re.test(h.str('Type'))).length,
  health = list.reduce((n, h) => n + h.num('Health', 0), 0);
assert.deepEqual([count(/WEAPON/), count(/FIGHTER_BAY/), count(/ENGINE/), count(/SHIELD_GENERATOR/)], [29, 7, 3, 1]);
assert.equal(list.length, parts.length);
assert.ok(Math.abs(health - 48000) < 2000, `her parts stand ${health} together`);
// (a flak shell does its damage where it bursts)
const hurts = t => ['Projectile_Damage', 'Projectile_Blast_Area_Damage'].some(k => t?.num(k, 0) > 0);
for (const h of list) {
  assert.ok(h.bool('Is_Targetable') && h.bool('Is_Destroyable') && h.num('Health', 0) > 0, h.name);
  if (/WEAPON/.test(h.str('Type'))) assert.ok(hurts(T(h.str('Fire_Projectile_Type'))), h.name);
}

// ---- her card, in plain words
const card = V.list('Encyclopedia_Text')
  .map(id => db.t(id))
  .join('\n');
for (const s of [
  'shoots down fighters',
  'behind your line ships',
  '24 × Burst flak turret',
  '3 × Dual medium turbolaser turret',
  '2 × Dual medium ion turret',
  '4 Vulture droid squadrons (+8)',
  '1 Tri-fighter squadron (+3)',
  '1 Hyena bomber squadron (+3)'
])
  assert.ok(card.includes(s), `${s} in: ${card}`);
assert.ok(!/undefined|NaN|TEXT_/.test(card), card);
assert.equal(db.t(V.str('Text_ID')), 'Dissident-class carrier');

// ---- the CIS builds her from tech 4 on and no Sabaoth; the Underworld builds its own, and nobody else builds her
const planet = g.planets.find(p => p.name === 'Muunilinst_GC') || g.planets[0];
const at = (owner, yard, tech) => {
  setTechLevel(g, owner, tech);
  planet.owner = planet.stationOwner = owner;
  planet.orbitalStructures.length = 0;
  g.fleets.splice(0, g.fleets.length, ...g.fleets.filter(f => f.planet !== planet.index));
  placeStartingForce(planet, owner, stationTypes(owner).sort((a, b) => b.num('Base_Level', 0) - a.num('Base_Level', 0))[0], g.fleets);
  if (yard) placeStartingForce(planet, owner, T(yard), g.fleets);
  planet.spaceLevel = 5;
  return t => aiProductionBlock(g, planet.index, owner, t);
};
for (const [owner, yard] of [
  ['Empire', 'GC_Shipyard2_E'],
  ['RebelAlliance', 'GC_Shipyard2_RA'],
  ['CriminalUnderworld', 'GC_Shipyard2_CU']
])
  assert.ok(at(owner, yard, 5)(V), `not the ${owner}, at a world of the Separatists`);
assert.equal(at('CriminalUnderworld', 'GC_Shipyard2_CU', 4)(T('Sabaoth_Destroyer_CU')), null, 'the Underworld keeps its Sabaoth');
assert.ok(at('CIS', null, 4)(V), 'not without a yard');
assert.ok(at('CIS', 'GC_Shipyard_CIS', 3)(V), 'nor before tech 4');
for (const tech of [4, 5]) {
  const why = at('CIS', 'GC_Shipyard_CIS', tech);
  assert.equal(why(V), null);
  assert.ok(why(old), `no Sabaoth for the CIS at tech ${tech}`);
  const shown = availableUnits(g, planet.index, 'CIS', 'space');
  assert.ok(shown.includes(V) && !shown.some(t => /sabaoth/i.test(t.name)), 'what its yard offers');
}
for (const p of g.players)
  assert.equal(
    catalogue(p.faction).some(c => c.type === V),
    p.faction === 'CIS',
    `${p.faction}'s computer`
  );
// she counts for no more than the Sabaoth, her equal in a fleet, in a battle worked out, and for her price when ships are chosen
assert.equal(V.num('AI_Combat_Power'), old.num('AI_Combat_Power'), 'her rating');
assert.equal(V.num('War_AI_Build_Power'), 9800);
assert.equal(catalogue('CIS').find(c => c.type === V).power, 9800, 'the catalogue ranks her by it');
assert.ok(shipClass(V) === 'capital' && hullRole(V, 'capital') === 'carrier', `her role: ${hullRole(V, 'capital')}`);

// ---- of the ships of her role at tech 4 the computer draws her often, but not her alone
{
  const line = catalogue('CIS').filter(
      c =>
        c.cls === 'capital' &&
        !isMega(c.type) &&
        !isSuperweapon(c.type) &&
        c.type.num('Tech_Level') <= 4 &&
        hullRole(c.type, 'capital') === 'carrier' &&
        !c.type.list('Required_Planets').length // (what every yard of its builds)
    ),
    state = { seed: 4 },
    ranked = rankHulls(line, { cls: 'capital', have: { classPop: 0, roles: {}, hulls: new Map() }, classTarget: 100 }),
    drawn = {};
  assert.ok(!line.some(c => c.type === old));
  for (let i = 0; i < 1000; i++) {
    const n = drawHulls(ranked, { kind: 'main', taste: i * 7919, most: 100, state })[0].type.name;
    drawn[n] = (drawn[n] || 0) + 1;
  }
  console.log('of the carriers the computer draws', drawn);
  assert.ok(drawn[NAME] > 100 && drawn[NAME] < 600, `the computer's CIS draws her ${drawn[NAME]} times in 1000`);
}

// ---- no other way for the CIS to come by a Sabaoth, or for others to come by her
assert.ok(!JSON.stringify([CAPTURED_HULLS, CIS_CAPTURED, HIRED]).match(/Dissident|Sabaoth/), 'in no list of captured or hired ships');
assert.ok(!independentShips().some(t => t === V || t === old));
assert.ok(!g.fleets.some(f => f.owner === 'CIS' && f.units.some(u => (u.carries || u.type) === old)), 'none in its forces at the start');
for (const tech of [4, 5]) {
  const king = kingForces('CIS', tech, 400).types;
  assert.ok(king.includes(NAME) && !king.includes(SABAOTH), 'the reinforcements a commander calls');
}
const offered = Object.fromEntries(Object.entries(FLAGSHIPS).map(([f, rows]) => [f, rows.flatMap(([, names]) => names)]));
assert.deepEqual(FLAGSHIPS.CIS.find(([tech]) => tech === 4)[1], ['War_Intransigent_CIS', NAME]);
for (const [f, names] of Object.entries(offered)) {
  assert.equal(names.includes(NAME), f === 'CIS', f);
  assert.equal(
    names.some(n => /Sabaoth/.test(n)),
    f === 'CRIMINALUNDERWORLD',
    `${f}: a Sabaoth for a flagship`
  );
}
{
  // Ventress keeps hers, with what the ship had
  const hers = T('War_Ventress_Sabaoth');
  assert.ok(HERO_SHIPS.some(h => h.ships.includes(hers.name)));
  assert.deepEqual(
    nums(hers, 'Tactical_Health', 'Shield_Points', 'Population_Value'),
    nums(old, 'Tactical_Health', 'Shield_Points', 'Population_Value')
  );
}

// ---- a war saved before her: a Sabaoth the CIS has stays, and one on order is finished, or paid back when it is called off
{
  at('CIS', 'GC_Shipyard_CIS', 4);
  placeStartingForce(planet, 'CIS', old, g.fleets);
  const order = () => ({ type: old, owner: 'CIS', planet: planet.index, cost: 10500, total: 70, left: 5, ai: true, paid: 9750 }),
    ours = game => game.fleets.filter(f => f.owner === 'CIS' && f.planet === planet.index).flatMap(f => f.units).filter(u => !u.dead && u.type === old); // prettier-ignore
  planet.production.space.length = 0;
  planet.production.space.push(order());
  // (the save goes through text, as a file does, into a war of its own)
  let save = null;
  for (let i = 0; !save && i < 600; i++) if (!(save = war.save())) await war.step();
  assert.ok(save, 'the war can be saved');
  const text = JSON.stringify(save);
  assert.ok(text.includes(SABAOTH));
  assert.equal(ours(g).length, 1);
  const bought = [];
  for (let i = 0; i < 10; i++)
    bought.push(...stepProduction(g, 1, { pay: () => true, failed: () => bought.push('failed'), complete() {} }));
  assert.ok(
    bought.some(c => c.type === old) && !bought.includes('failed') && !planet.production.space.length,
    'the one on order is finished'
  );
  assert.equal(ours(g).length, 2, 'beside the one it had');
  const cis = g.players.find(p => p.faction === 'CIS'),
    q = order();
  cis.credits = 1000;
  planet.production.space.push(q);
  assert.ok(cancelProduction(g, planet.index, 'CIS', q));
  assert.ok(cis.credits > 1000, 'paid back');

  const later = await bootWar({ mod, restore: JSON.parse(text) }),
    world = later.galaxy.planets[planet.index],
    there = () => ours(later.galaxy).length;
  assert.equal(there(), 1, 'the Sabaoth of an old save is there');
  assert.equal(world.production.space.filter(o => o.type === old).length, 1, 'and so is the one on order');
  later.galaxy.players.find(o => o.faction === 'CIS').credits = 200000;
  const all = () => later.galaxy.fleets.flatMap(f => f.units).filter(u => !u.dead && (u.carries || u.type) === old).length;
  const before = all();
  for (let i = 0; i < 400 && world.production.space.some(o => o.type === old); i++) await later.step();
  assert.ok(!world.production.space.some(o => o.type === old) && all() === before + 1, `finished: ${before}, then ${all()}`);
}

// ---- in a battle
const Sim = await import('../public/js/game/sim.js'),
  THREE = await import('../public/vendor/three/build/three.module.js'),
  { preloadModels } = await import('../public/js/model.js'),
  { loadMap } = await import('../public/js/ted.js'),
  { seedSim } = await import('../public/js/game/simrandom.js'),
  { warHardpointsFor } = await import('../public/js/game/war/hardpoints.js'),
  rival = T('Star_Destroyer_II'),
  frigate = T('Nebulon_B_Frigate_RA') || T('Munificent_Frigate_CIS'),
  corvette = T('Foray_Corvette_E'),
  names = new Set();
assert.ok(frigate && corvette);
for (const t of [V, rival, frigate, corvette, T('TIE_Interceptor_Squadron')]) Sim.modelsForType(t, null, names, new Set());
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
const off = a => Math.abs(Math.atan2(Math.sin(a), Math.cos(a)));
{
  // which of her guns bear where; the flak on small craft and corvettes only
  const { w, put } = arena(),
    u = put(V, 0, 0, 0),
    bears = (re, foe) => u.hardpoints.filter(h => h.isWeapon && re.test(h.def.name) && w.canBear(u, h, foe)).length,
    round = [0, 45, 90, 135, 180].map(deg => {
      const foe = put(rival, 1, 1500 * Math.cos((deg * Math.PI) / 180), 1500 * Math.sin((deg * Math.PI) / 180)),
        n = bears(/MEDIUM/, foe);
      foe.dead = true;
      return n;
    });
  assert.deepEqual(round, [5, 5, 5, 5, 0], `medium guns that bear: ${round}`);
  assert.equal(u.hardpoints.length, parts.length);
}
/** The shots her guns fire in half a minute at one ship that lies there. */
const fires = t => {
  const { w, put } = arena(),
    u = put(V, 0, 0, 0),
    foe = put(t, 1, 700, 0),
    seen = { FLAK: 0, MEDIUM: 0 },
    them = new Set(w.units.filter(x => x.player === foe.player));
  for (const m of them) Object.assign(m, { holdFire: true, maxHealth: 1e8, health: 1e8 });
  u.setOrder({ kind: 'attack', target: [...them][0] });
  const fire = w.fireHardpoint.bind(w);
  w.fireHardpoint = (by, h, ...rest) => {
    const did = fire(by, h, ...rest);
    if (did && by === u && them.has(h.target)) seen[/FLAK/.test(h.def.name) ? 'FLAK' : 'MEDIUM']++;
    return did;
  };
  for (let i = 0; i < 30 * 30; i++) {
    for (const x of w.units) if (x.isFighter && !them.has(x)) x.dead = true; // (what either carries stays out of it)
    w.update(1 / 30);
  }
  return seen;
};
{
  const big = [rival, frigate].map(t => [t.name, fires(t)]),
    small = [T('TIE_Interceptor_Squadron'), corvette].map(t => [t.name, fires(t)]);
  console.log('shots in half a minute:', JSON.stringify([...big, ...small]));
  for (const [n, s] of big) assert.ok(!s.FLAK && s.MEDIUM, `no flak at ${n}, but her other guns`);
  for (const [n, s] of small) assert.ok(s.FLAK, `flak at ${n}`);
}
{
  // she goes where she is sent, bow first, and turns to it
  const { w, put } = arena(),
    u = put(V, 0, 0, 0);
  u.setOrder({ kind: 'move', x: 0, y: 3000 });
  let worst = 0,
    way = 0, // the furthest she turned to it (she comes about in an arc, as the Sabaoth and the Imperial do)
    px = u.x,
    py = u.y;
  for (let i = 0; i < 90 * 30; i++) {
    w.update(1 / 30);
    if (i % 30) continue;
    const dx = u.x - px,
      dy = u.y - py;
    if (Math.hypot(dx, dy) > 5) worst = Math.max(worst, off(Math.atan2(dy, dx) - u.heading));
    way = Math.max(way, u.heading);
    [px, py] = [u.x, u.y];
  }
  assert.ok(u.y > 2500 && Math.abs(u.x) < 200 && way > 1.5, `she is at ${u.x},${u.y}, turned to ${way}`);
  assert.ok(worst < 0.5, `she moves ${worst} off her bow`);
}
console.log(`PASS: the Dissident: ${parts.length} parts standing ${health} together`);
process.exit(0);
