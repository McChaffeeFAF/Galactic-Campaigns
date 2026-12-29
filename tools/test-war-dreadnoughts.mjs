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
const { DREADNOUGHTS, DREADNOUGHT_TYPES, addDreadnoughts, gunsOfPart, partsNow } = await import('../public/js/game/war/dreadnoughtdata.js');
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
    if (/_R(?=$|~)/.test(n)) assert.ok(parts.includes(n.replace(/_R(?=$|~)/, '_L')), n);
  }
  for (const [kind, list] of Object.entries(d.parts)) {
    const side = s => list.filter(n => new RegExp(`_${s}(?=$|~)`).test(n)).length;
    assert.equal(side('R'), side('L'), `${name}: as many ${kind} to port as to starboard`);
    if (d.turrets[kind]) for (const n of list) for (const gun of gunsOfPart(d, kind, n)) assert.ok(bones.has(gun), gun);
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
// ---- as many parts as the mod's own have, each about as strong (decision 455); all told what they stood and did before that
const damageOf = h => {
  const shots = h.num('Fire_Pulse_Count', 1);
  return (
    (shots * db.type(h.str('Fire_Projectile_Type')).num('Projectile_Damage', 0)) /
    ((h.num('Fire_Min_Recharge_Seconds', 0) + h.num('Fire_Max_Recharge_Seconds', 0)) / 2 +
      (shots - 1) * h.num('Fire_Pulse_Delay_Seconds', 0))
  );
};
// parts, their health together, guns, damage a second of those and how much of it is ions; the last three numbers are of before; the weapons she is known for
for (const [name, parts, guns, health, damage, ion, known] of [
  ['War_Vengeance_Dreadnaught_E', 85, 76, 134500, 12389, 2149, { SIEGE_GREEN: [8, 480] }],
  ['War_Expanse_Dreadnought_RA', 91, 66, 174500, 8665, 2149, { MISSILE_SILO: [16, 223] }],
  ['War_Consortium_Dreadnought_CU', 74, 56, 167000, 6324, 0, { MASS_DRIVER: [6, 273] }]
]) {
  const all = db
      .type(name)
      .list('HardPoints')
      .map(n => db.hardpoint(n)),
    armed = all.filter(h => h.str('Fire_Projectile_Type')),
    sum = (list, f) => list.reduce((n, h) => n + f(h), 0),
    close = (is, was, what) => assert.ok(Math.abs(is - was) <= was * 0.03, `${name}: ${what} ${is}, ${was} before`),
    stands = sum(all, h => h.num('Health', 0)),
    shot = h => h.str('Fire_Projectile_Type').toUpperCase();
  assert.deepEqual([all.length, armed.length], [parts, guns], name);
  assert.ok(all.every(h => h.bool('Is_Targetable') && h.bool('Is_Destroyable')));
  assert.equal(new Set(all.map(h => h.str('Collision_Mesh').toUpperCase())).size, parts, `${name}: a hit on one part is no other's`);
  close(stands, health, 'health');
  assert.ok(stands / parts > 1500 && stands / parts < 2500, `${name}: ${stands / parts} each`);
  close(sum(armed, damageOf), damage, 'damage');
  close(
    sum(
      armed.filter(h => /ION_CANNON/.test(shot(h))),
      damageOf
    ),
    ion,
    'ion damage'
  );
  for (const h of armed) {
    const own = Object.keys(known).find(k => shot(h).includes(k));
    if (own) assert.ok(Math.abs(damageOf(h) - known[own][1]) < 1, `${h.name} hits as hard as it did`);
    else assert.ok(damageOf(h) < 200, `${h.name}: ${damageOf(h)}`);
  }
  for (const [k, [n]] of Object.entries(known)) assert.equal(armed.filter(h => shot(h).includes(k)).length, n, k);
  // her card counts them all, each kind of gun once
  const card = db
      .type(name)
      .list('Encyclopedia_Text')
      .map(id => db.text.get(id.toUpperCase()) || ''),
    lines = card.map(l => /^(\d+) × (.*)$/.exec(l)).filter(Boolean);
  assert.equal(
    lines.reduce((n, l) => n + +l[1], 0),
    guns,
    lines.map(l => l[0]).join('; ')
  );
  assert.equal(new Set(lines.map(l => l[2])).size, lines.length);
}
{
  // a save from before then: a crippled part still is, the guns that went along with it too, and what is new of a kind is as that was
  const E = db.type('War_Tyber_Zann_Consortium'),
    d = DREADNOUGHTS.War_Consortium_Dreadnought,
    old = Object.values(d.was).flatMap(([bones]) => bones),
    now = Object.values(d.parts).flat(),
    list = old.map(b => (b === 'TURBO_10_R' || b === 'HP_ENGINE_01_L' ? 0 : b === 'HP_SHIELD_R' ? 0.4 : 1)),
    at = Object.fromEntries(partsNow(E, list).map((v, i) => [now[i], v]));
  assert.equal(old.length, 36);
  assert.equal(E.list('HardPoints').length, now.length, 'his has them too');
  assert.deepEqual(
    [at.TURBO_10_R, at['TURBO_10_R~3'], at.TURBO_10_L, at['TURBO_10_L~3'], at.HP_ENGINE_01_L, at.HP_ENGINE_03_L, at.HP_SHIELD_R],
    [0, 0, 1, 1, 0, 0.75, 0.4]
  );
  assert.equal(partsNow(E, partsNow(E, list)).length, now.length);
  // a battle saved midway counts in health, not in shares
  const half = partsNow(E, [6250, ...Array(35).fill(1500)], i => 100 + i);
  assert.deepEqual([half[0], half[1], half[2]], [50, 12.12, 51]);
  // of parts that stand half as much again, as in the game; and a part that was shot off is still gone, with the guns that went along
  const more = partsNow(E, [9375, 9375, ...Array(34).fill(-1)], () => 100, 1.5);
  assert.deepEqual([more[0], more[1]], [50, 50]);
  assert.equal(more[now.indexOf('TURBO_10_R~3')], -1);
  assert.equal(partsNow(db.type('Star_Destroyer_II'), list), list, "nobody else's list is touched");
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
  // (off the beam she and the Executor are level: which of them leads by a few in a hundred is the seed's, so what both do ahead counts too)
  assert.ok(beam[1] > beam[0] && beam[1] < beam[2] * 1.1 && beam[1] + bow[1] < beam[2] + bow[2], 'between the two');
  {
    // the same through the battle's own door, for one of the ships of before: 35 parts, two of them crippled
    const { damageAsBefore, damageOf: kept } = await import('../public/js/game/shiprecords.js'),
      { w, put } = arena(),
      u = put(fleet[1], 0, 0, 0),
      points = Array(35).fill(1);
    points[0] = points[30] = 0; // the first bow battery and her middle engine
    damageAsBefore(w, u, { hull: 0.8, points });
    const out = u.hardpoints.filter(h => h.crippled).map(h => h.def.name.replace(/^War_Vengeance_Dreadnaught_/, ''));
    assert.deepEqual(out, ['HP_TURBOLASER_BOW_01_R', 'HP_TURBOLASER_BOW_01_R~0', 'HP_ENGINE_CENTRE']);
    assert.equal(kept(u).points.length, u.hardpoints.length);
    // an engine less costs its share of what engines do, no more
    const [all, less] = [0, 1].map(n => {
      const v = put(fleet[1], 0, 0, 6000);
      v.hardpoints.filter(h => h.kind === 'HARD_POINT_ENGINE').forEach((h, i) => i < n && (h.health = 0));
      return w.warHardpoints.speed(v);
    });
    assert.ok(Math.abs(all - less - (0.75 * all) / 7) < 1e-9, `${all} to ${less}`);
  }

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
