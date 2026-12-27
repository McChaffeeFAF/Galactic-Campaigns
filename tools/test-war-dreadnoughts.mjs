// Galactic War fork (GPL-3.0-or-later): our own super star destroyers (war/dreadnoughtdata.js, decision 310): their models and what
// sits on them, the owner's numbers, who builds them where, and what their guns do in a battle. Needs the game and Remake.
//
//   node tools/test-war-dreadnoughts.mjs
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const mod =
  process.env.SWR_TEST_MOD || process.env.SWR_REMAKE || 'C:/Program Files (x86)/Steam/steamapps/workshop/content/32470/3372762649';
const { bootWar, gamePath } = await import('../war/headless.mjs');
try {
  gamePath();
  if (!existsSync(mod)) throw 0;
} catch {
  console.log('skipped: no game install or no Remake at', mod);
  process.exit(0);
}
const { parseALO, preloadModels } = await import('../public/js/alo.js').then(async a => ({
  ...a,
  ...(await import('../public/js/model.js'))
}));
const { DREADNOUGHTS, DREADNOUGHT_TYPES, addDreadnoughts } = await import('../public/js/game/war/dreadnoughtdata.js');
const { MEGA_CAPS } = await import('../public/js/game/war/typeoverlay.js');
const { isMega, isMegaHull, isPrimaryMega, megaAllowed } = await import('../public/js/game/war/ai/megaships.js');
const { warArt } = await import('../public/js/game/war/warart.js');

// ---- the models: whole, no heavier than the mod's own, a bone on the ship for every part, each part once a side
const file = (folder, name) => {
  const at = warArt(`Data/Art/${folder}/${name}`);
  assert.ok(at, `${name} comes from our own folder`);
  const b = readFileSync(new URL(at));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
};
for (const [name, d] of Object.entries(DREADNOUGHTS)) {
  const model = parseALO(file('Models', d.model)),
    count = m => m.subs.reduce((n, s) => n + s.geometry.nPrims, 0),
    drawn = model.meshes.filter(m => /^(Hull|Lights)/.test(m.name)).reduce((n, m) => n + count(m), 0),
    hit = model.meshes.find(m => m.name === 'Collision');
  assert.ok(drawn > 20000 && drawn < 200000, `${name}: ${drawn} triangles`);
  assert.ok(hit.hidden && count(hit) < 40000, name);
  for (const end of ['.DDS', '_B.DDS', '_L.PNG']) assert.ok(file('Textures', d.model.replace('.ALO', end)).byteLength > 1000, end);
  for (const n of [d.card, d.radar[0]]) assert.ok(file('Textures', n).byteLength > 500, n);
  const [min, max] = [[...hit.bbox].slice(0, 3), [...hit.bbox].slice(3)];
  assert.ok(Math.abs(max[1] - min[1] - 2 * d.half[0]) < 170 && Math.abs(max[0] - min[0] - 2 * d.half[1]) < 150, `${name}'s size`);
  const bones = new Map(model.bones.map(b => [b.name, b])),
    parts = Object.values(d.parts).flat();
  assert.equal(new Set(parts).size, parts.length);
  for (const n of parts) {
    const at = [3, 7, 11].map(i => bones.get(n)?.matrix[i]);
    assert.ok(
      at.every((v, i) => v > min[i] - 60 && v < max[i] + 60),
      `${n} at ${at}`
    );
    if (n.endsWith('_R')) assert.ok(parts.includes(n.slice(0, -1) + 'L'), n);
  }
}

// ---- the ships
const war = await bootWar({ mod, seed: 7 }),
  g = war.galaxy,
  { db } = await import('../public/js/gamedata.js'),
  { aiProductionBlock, setTechLevel } = await import('../public/js/game/galacticproduction.js'),
  { stationTypes, catalogue } = await import('../public/js/game/war/ai/spending.js'),
  { placeStartingForce } = await import('../public/js/game/galaxy.js');
await war.step();
const num = (t, ...keys) => keys.map(k => t.num(k, NaN));
const V = db.type('War_Vengeance_Dreadnaught_E');
assert.deepEqual(
  num(V, 'Tech_Level', 'Build_Cost_Credits', 'Tactical_Health', 'Shield_Points', 'Population_Value'),
  [4, 800000, 355000, 225000, 90],
  "the owner's numbers"
);
for (const [name, d, side] of DREADNOUGHT_TYPES) {
  const t = db.type(name);
  assert.ok(t, name);
  assert.ok(isMega(t) && isMegaHull(t), `${name} is a mega ship`);
  assert.equal(t.num('Build_Limit_Current_Per_Player', 0), MEGA_CAPS[name].Build_Limit_Current_Per_Player);
  assert.ok(t.num('Build_Limit_Lifetime_Per_Player', -1) < 0, name);
  assert.deepEqual(t.list('Affiliation'), [side.faction]);
  assert.ok(db.text.has(t.str('Text_ID').toUpperCase()), `${name} has a name`);
  const parts = t.list('HardPoints').map(n => db.hardpoint(n));
  assert.equal(parts.length, Object.values(d.parts).flat().length);
  assert.ok(parts.every(h => h?.num('Health', 0) > 0));
  for (const h of parts)
    if (/WEAPON_(?!SPECIAL)/.test(h.str('Type')))
      assert.ok(db.type(h.str('Fire_Projectile_Type'))?.num('Projectile_Damage', 0) > 0, h.name);
  for (const list of ['Starting_Spawned_Units_Tech_0', 'Reserve_Spawned_Units_Tech_0'])
    for (const [squad, n] of t.tuples(list)) assert.ok(db.type(squad)?.list('Squadron_Units').length && +n > 0, squad);
  assert.ok(t.raw('SFXEvent_Select')?.length && t.raw('SFXEvent_Engine_Idle_Loop')?.length, `${name} is heard`);
}
const before = db.types.size;
addDreadnoughts(db, null);
assert.equal(db.types.size, before, 'read again, nothing is made twice');

// ---- who builds them where, and the computer's choice
const planet = g.planets.find(p => p.name === 'Kuat_GC') || g.planets[0];
const block = (owner, yard, ship, tech) => {
  setTechLevel(g, owner, tech);
  planet.owner = planet.stationOwner = owner;
  planet.orbitalStructures.length = 0;
  g.fleets.splice(0, g.fleets.length, ...g.fleets.filter(f => f.planet !== planet.index));
  placeStartingForce(planet, owner, stationTypes(owner).sort((a, b) => b.num('Base_Level', 0) - a.num('Base_Level', 0))[0], g.fleets);
  if (yard) placeStartingForce(planet, owner, db.type(yard), g.fleets);
  planet.spaceLevel = 5;
  return aiProductionBlock(g, planet.index, owner, db.type(ship));
};
for (const [name, d, { faction }, code] of DREADNOUGHT_TYPES) {
  if (!g.players.some(p => p.faction === faction)) continue;
  const yard = `GC_Shipyard2_${code}`;
  assert.equal(block(faction, yard, name, d.tech), null, `${faction} builds it at a capital yard`);
  assert.ok(block(faction, null, name, d.tech), 'not without one');
  assert.ok(block(faction, yard, name, d.tech - 1), 'nor before its tech level');
  assert.ok(
    catalogue(faction).some(c => c.type === db.type(name)),
    `${faction}'s computer player knows it`
  );
}
assert.ok(!isPrimaryMega('Empire', V) && megaAllowed('Empire', V, { total: 0, primary: 0 }));
assert.ok(!megaAllowed('Empire', V, { total: 1, primary: 0 }), "a place stays open for the Empire's Executor");

// ---- in a battle: her guns between the Praetor's and the Executor's, each side covering its own, and a ship that can be worn down
{
  const Sim = await import('../public/js/game/sim.js'),
    THREE = await import('../public/vendor/three/build/three.module.js'),
    archive = (await import('./megfs.mjs')).openGame(gamePath(), [mod]),
    { loadMap } = await import('../public/js/ted.js'),
    { seedSim } = await import('../public/js/game/simrandom.js'),
    { WarHardpoints } = await import('../public/js/game/war/hardpoints.js');
  const names = new Set(),
    seen = new Set(),
    SD = db.type('Star_Destroyer_IA') || db.type('Star_Destroyer');
  const fleet = [
    'Praetor_Battlecruiser_E',
    'War_Vengeance_Dreadnaught_E',
    'Executor_Star_Dreadnought',
    'War_Consortium_Dreadnought_CU',
    'War_Expanse_Dreadnought_RA',
    'Viscount_Star_Defender_RA',
    'Subjugator_Zann_CU'
  ].map(n => db.type(n));
  for (const x of [...fleet, SD]) Sim.modelsForType(x, null, names, seen);
  await preloadModels([...names].filter(Boolean));
  const map = await loadMap(
    [...archive.index.keys()]
      .filter(n => /MAPS.*_SPACE_.*\.TED$/i.test(n))
      .sort()[0]
      .split('\\')
      .pop()
  );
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
      warHardpoints: new WarHardpoints()
    });
    const ps = ['Empire', 'Rebel'].map((f, i) => w.addPlayer(new Sim.Player(i, w.addTeam(new Sim.Team(i, f)), { credits: 0 })));
    return { w, put: (x, p, px, py, h = 0) => Object.assign(w.spawn(x, ps[p], px, py, h), { hyper: null }) };
  };
  /** What a ship does in a minute to one that lies still, off its bow or its beam. */
  const punch = (type, x, y) => {
    const { w, put } = arena(),
      u = put(type, 0, x ? -2800 : 0, 0),
      foe = put(SD, 1, x, y);
    foe.holdFire = true;
    foe.maxHealth = foe.health = 1e8;
    foe.shield = foe.maxShield = 0;
    for (const s of w.units) if (s.isFighter) s.dead = true;
    u.setOrder({ kind: 'idle' });
    for (let i = 0; i < 60 * 30; i++) w.update(1 / 30);
    return Math.round((1e8 - foe.health) / 60);
  };
  const beam = fleet.map(t => punch(t, 0, 3400)),
    bow = fleet.map(t => punch(t, 3400, 0));
  console.log(
    `     damage a second (Praetor, Vengeance, Executor, Consortium, Expanse, Viscount, Subjugator): off the beam ${beam.join(', ')}; ahead ${bow.join(', ')}`
  );
  assert.ok(beam[1] > beam[0] && beam[1] < beam[2], 'between the two');

  const { w, put } = arena(),
    u = put(fleet[1], 0, 0, 0),
    right = u.hardpoints.find(h => h.def.name.endsWith('BOW_04_R')),
    left = u.hardpoints.find(h => h.def.name.endsWith('BOW_04_L'));
  assert.ok(Math.sin(right.facing) * Math.sin(left.facing) < 0, 'its batteries look to their own side');
  w.update(1 / 30);
  const full = u.warHardpoints ?? w.warHardpoints.speed(u);
  for (const h of u.hardpoints) if (h.kind === 'HARD_POINT_ENGINE') h.health = 0;
  assert.ok(w.warHardpoints.speed(u) < full, 'shot-out engines slow it');

  {
    // the Consortium's own weapon, on her own cannons: the computer fires it, and it is lost with them
    const { siegeBlocked, siegeGun, siegeLeast } = await import('../public/js/game/war/siegesalvo.js'),
      { SIEGE_SALVO } = await import('../public/js/game/war/heroshipdata.js'),
      { useAbility } = await import('../public/js/game/abilities.js');
    const { w, put } = arena(),
      u = put(fleet[3], 0, -2800, 0),
      foe = put(SD, 1, 3400, 0);
    assert.ok(siegeGun(u, 0) && siegeGun(u, 1) && siegeGun(u, 0) !== siegeGun(u, 1), 'both cannons are found');
    assert.ok(siegeLeast(u) < SIEGE_SALVO.range - 1500, `it reaches well past her bow: from ${Math.round(siegeLeast(u))}`);
    for (const s of w.units) if (s.isFighter) s.dead = true;
    foe.holdFire = true;
    foe.maxHealth = foe.health = 1e6;
    for (const h of u.hardpoints) if (h.weapon || /WEAPON_(?!SPECIAL)/.test(h.kind)) h.health = 0;
    assert.ok(useAbility(w, u, SIEGE_SALVO.kind, true, { x: foe.x, y: foe.y }) !== false);
    for (let i = 0; i < 15 * 30; i++) {
      foe.x = 3400; // (under way it would be out of the circle by then)
      foe.y = 0;
      w.update(1 / 30);
    }
    assert.ok(foe.health < 1e6 - 30000, `the slug lands: ${Math.round(1e6 - foe.health)}`);
    for (const i of [0, 1]) siegeGun(u, i).alive = false;
    assert.ok(siegeBlocked(u), 'no cannons, no salvo');
    // in his fifth era Tyber Zann has the same
    const his = put(db.type('War_Tyber_Zann_Consortium'), 0, 0, 3000);
    assert.ok(his.abilities.some(a => a.def.kind === SIEGE_SALVO.kind) && siegeGun(his, 1), "and Zann's");
  }
}
console.log('ok   super star destroyers of our own');
process.exit(0);
