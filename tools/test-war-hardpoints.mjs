// Galactic War fork (GPL-3.0-or-later): the hardpoint rework (war/hardpoints.js, DESIGN.md §4.5, decisions 33 and
// 161), stepped headless in a real space World. A part at 0 HP stays and can be targeted, and its weapon fires at 0.25
// of the rate (0.625 at half health); shield regeneration, speed and turn follow the generators, engines and hull,
// the lower factor winning; repairs bring crippled parts back; a ship that dies with its hardpoints still dies; with
// the layer off, parts are destroyed as upstream; and two runs hash the same, also when the layer's notes are cleared
// mid-battle as a restored battle would have them. Vanilla EaW by default; `--mod <Remake>` or SWR_TEST_MOD runs it
// on Remake's hulls (picked by their hardpoints, not by name).
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { openGame } from './megfs.mjs';

let gameDir = fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url));
for (let up = new URL('../../../', import.meta.url); !existsSync(gameDir) && up.pathname.split('/').length > 3; up = new URL('../', up))
  gameDir = fileURLToPath(new URL('Star Wars Empire at War', up));
const at = process.argv.indexOf('--mod');
const MOD = (at > 0 && process.argv[at + 1]) || process.env.SWR_TEST_MOD || null;
const archive = openGame(gameDir, MOD ? [MOD] : []);
globalThis.fetch = async input => {
  const path = String(input);
  if (path.startsWith('api/find?q=')) {
    const re = new RegExp(decodeURIComponent(path.slice(11)), 'i');
    return Response.json([...archive.index.keys()].filter(n => re.test(n)));
  }
  const key = archive.resolve(decodeURIComponent(path.replace(/^asset\//, '').split('?')[0]));
  return key ? new Response(new Uint8Array(archive.read(key))) : new Response(null, { status: 404 });
};
const THREE = await import('../public/vendor/three/build/three.module.js');
const { db, loadGameData } = await import('../public/js/gamedata.js');
await loadGameData();
const S = await import('../public/js/game/sim.js');
const { loadMap } = await import('../public/js/ted.js');
const { preloadModels } = await import('../public/js/model.js');
const { seedSim, simRandomDraws } = await import('../public/js/game/simrandom.js');
const { WarHardpoints, warHardpointsFor, hardpointCurve, HARDPOINT_RULES } = await import('../public/js/game/war/hardpoints.js');

const DT = 1 / 30;
const near = (a, b, why, eps = 1e-6) => assert(Math.abs(a - b) <= eps, `${why}: ${a} vs ${b}`);

// ---- the curve and the switch -------------------------------------------------------------------------------------
near(hardpointCurve(0), 0.25, 'the floor at 0 HP');
near(hardpointCurve(0.5), 0.625, 'half health');
near(hardpointCurve(1), 1, 'full health');
near(hardpointCurve(-3), 0.25, 'never below the floor');
near(hardpointCurve(0.5, 2), 0.25 + 0.75 * 0.25, 'k bends the curve');
assert.equal(HARDPOINT_RULES.floor, 0.25);
assert.deepEqual(HARDPOINT_RULES.k, { fire: 1, shield: 1, speed: 1, turn: 1 }, 'decision 161: k = 1 for every stat');
assert.equal(HARDPOINT_RULES.combine, 'lower', 'decision 161: the lower factor wins');
assert.equal(warHardpointsFor({}), null, 'off outside a war battle');
assert.equal(warHardpointsFor({ campaign: { galaxy: {} } }), null, 'off in an ordinary campaign battle');
assert(warHardpointsFor({ warBattle: true }) instanceof WarHardpoints, 'on in a war battle');
assert(warHardpointsFor({ campaign: { galaxy: { warSandbox: {} } } }), 'on in a war sandbox battle');
assert.equal(warHardpointsFor({ warBattle: true }, { ...HARDPOINT_RULES, on: false }), null, 'the switch turns it off');

// ---- hulls, picked by their hardpoints ------------------------------------------------------------------------------
const defs = t =>
  t
    .list('HardPoints')
    .map(n => db.hardpoint(n))
    .filter(Boolean);
const kinds = t => defs(t).map(d => d.str('Type').toUpperCase());
const armed = t => defs(t).some(d => db.type(d.str('Fire_Projectile_Type')) && d.bool('Is_Destroyable', true));
const ships = [...db.types.values()].filter(
  t => ['FRIGATE', 'CAPITAL'].some(c => t.categories().has(c)) && t.num('Max_Speed', 0) > 0 && t.num('Max_Rate_Of_Turn', 0) > 0 && armed(t)
);
const FULL = ships.find(
  t => kinds(t).includes('HARD_POINT_ENGINE') && kinds(t).includes('HARD_POINT_SHIELD_GENERATOR') && t.num('Shield_Points', 0) > 0
);
const BARE = ships.find(t => !kinds(t).includes('HARD_POINT_ENGINE') && t !== FULL);
assert(FULL && BARE, 'a hull with engine and shield hardpoints, and an armed hull without engine hardpoints');
console.log(`     hulls: ${FULL.name} (engines, generators), ${BARE.name} (no engines)${MOD ? ' on the mod' : ''}`);

const maps = [...archive.index.keys()].filter(n => /\.TED$/i.test(n) && /MAPS/i.test(n) && /_SPACE_/i.test(n));
const map = await loadMap(maps[0].split(String.fromCharCode(92)).pop());
{
  const names = new Set(),
    seen = new Set();
  for (const t of [FULL, BARE]) S.modelsForType(t, null, names, seen);
  await preloadModels([...names].filter(Boolean));
}
const nothing = new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => 0 : nothing), apply: () => undefined });

function battle(on, seed = 3) {
  S.resetEntityIds();
  seedSim(seed);
  const w = new S.World({ scene: new THREE.Scene(), fx: nothing, audio: nothing, map });
  w.modelOpts = { headless: true };
  w.artReady = () => true;
  w.onEvent = () => {};
  w.fog = false;
  w.skirmish = true;
  w.warHardpoints = on ? new WarHardpoints() : null;
  const ps = ['Empire', 'Rebel'].map((f, i) => w.addPlayer(new S.Player(i, w.addTeam(new S.Team(i, f)), { credits: 0 })));
  const run = secs => {
    for (let n = Math.round(secs / DT); n > 0; n--) w.update(DT);
  };
  return { w, ps, run };
}
const destroyables = u => u.hardpoints.filter(h => h.destroyable);
const weapons = u => u.hardpoints.filter(h => h.isWeapon && h.destroyable);
const zero = (w, u, h) => w.damage(u, h.health * 20 + 1e5, { hp: h, shields: false, damageType: 'Damage_Default' });

// ---- a crippled part stays, can be targeted, and its hits go into the hull -----------------------------------------
{
  const { w, ps } = battle(true);
  const u = w.spawn(BARE, ps[1], 0, 0, 0),
    h = weapons(u)[0];
  u.shield = 0;
  zero(w, u, h);
  assert(!u.dead, 'one part at 0 does not kill the ship');
  assert.equal(h.health, 0);
  assert(h.alive && h.crippled, 'the part is crippled, not destroyed');
  assert(u.hardpoints.includes(h), 'and stays on the ship');
  assert(h.targetable, 'still targetable');
  h.worldPos((h._p = {}));
  assert.equal(w.nearestHardpoint(u, h._p.x, h._p.y, h._p.z), h, 'the nearest-part pick still finds it');
  assert.notEqual(w.pickHardpoint(u, h._p.x, h._p.y), h, 'auto targeting prefers a part that is not crippled');
  const hull = u.health;
  w.damage(u, 50, { hp: h, shields: false, damageType: 'Damage_Default' });
  assert(u.health < hull, 'a hit on the crippled part goes into the hull');
  assert.equal(h.health, 0);
  const { w: w0, ps: p0 } = battle(false);
  const v = w0.spawn(BARE, p0[1], 0, 0, 0),
    g = weapons(v)[0];
  v.shield = 0;
  zero(w0, v, g);
  assert(!g.alive && !g.crippled, 'switched off, the part is destroyed as upstream');
}

// ---- weapons fire at the curve of their own health ------------------------------------------------------------------
function shots(frac) {
  const { w, ps, run } = battle(true);
  const a = w.spawn(BARE, ps[0], 0, 0, 0),
    b = w.spawn(FULL, ps[1], 700, 0, Math.PI);
  for (const u of [a, b]) {
    u.invulnerable = true;
    u.setOrder({ kind: 'idle' });
  }
  b.holdFire = true;
  for (const h of weapons(a)) {
    h.rechargeMin = h.rechargeMax = 3;
    h.pulses = 1;
    h.health = h.maxHealth * frac;
  }
  const times = new Map(),
    fire = w.fireHardpoint.bind(w);
  w.fireHardpoint = (u, hp, cone) => {
    const ok = fire(u, hp, cone);
    if (ok && u === a) times.set(hp, [...(times.get(hp) || []), w.time]);
    return ok;
  };
  run(150);
  assert(
    weapons(a).every(h => h.alive && (frac > 0 || h.crippled)),
    'the parts stay (crippled at 0)'
  );
  // the shortest time between one part's shots: its recharge (longer gaps wait for the target to come into its arc)
  let sum = 0,
    parts = 0;
  for (const t of times.values()) {
    let low = Infinity;
    for (let i = 1; i < t.length; i++) low = Math.min(low, t[i] - t[i - 1]);
    if (low < Infinity) {
      sum += low;
      parts++;
    }
  }
  assert(parts > 0, 'the armed hull fires');
  return 1 / (sum / parts);
}
{
  const full = shots(1),
    crippled = shots(0),
    half = shots(0.5);
  console.log(
    `     shots a second per part at a 3 s recharge: full ${full.toFixed(4)}, half ${half.toFixed(4)}, crippled ${crippled.toFixed(4)}`
  );
  near(crippled / full, 0.25, 'a crippled weapon fires at 0.25 of the rate', 0.01);
  near(half / full, 0.625, 'a weapon at half health fires at 0.625 of the rate', 0.01);
}

// ---- shields, engines and the hull ----------------------------------------------------------------------------------
function regen(frac, hull = 1) {
  const { w, ps, run } = battle(true);
  const u = w.spawn(FULL, ps[0], 0, 0, 0);
  for (const h of u.hardpoints) if (h.kind === 'HARD_POINT_SHIELD_GENERATOR') h.health = h.maxHealth * frac;
  u.health = u.maxHealth * hull;
  u.shield = 0;
  u.shieldDownTimer = 0;
  u.energy = null;
  run(0.2);
  const s0 = u.shield;
  run(12);
  return u.shield - s0;
}
{
  const full = regen(1),
    off = regen(0),
    half = regen(0.5),
    hurt = regen(1, 0.5);
  assert(full > 0, 'shields regenerate');
  near(off / full, 0.25, 'crippled generators regenerate at 0.25', 0.02);
  near(half / full, 0.625, 'generators at half health regenerate at 0.625', 0.02);
  near(hurt / full, 0.625, 'the hull at half limits regeneration too', 0.02);
}
{
  const { w, ps, run } = battle(true);
  const a = w.spawn(FULL, ps[0], 0, 0, 0),
    b = w.spawn(BARE, ps[0], 0, 2000, 0),
    baseA = a.turnRate,
    baseB = b.turnRate;
  run(0.1);
  near(a.mods.speed, 1, 'a whole ship keeps its speed');
  near(a.turnRate, baseA, 'and its turn rate');
  const engines = a.hardpoints.filter(h => h.kind === 'HARD_POINT_ENGINE');
  for (const h of engines) zero(w, a, h);
  assert(
    engines.every(h => h.crippled),
    'the engines are crippled, not destroyed'
  );
  assert(a.engineAlive(), 'so the engine still counts as running');
  run(0.1);
  const hullA = w.warHardpoints.curve(a.health / a.maxHealth, 'speed');
  near(a.mods.speed, Math.min(0.25, hullA), 'crippled engines: speed at 0.25');
  near(a.turnRate / baseA, Math.min(0.25, hullA), 'and turn rate at 0.25');
  a.setOrder({ kind: 'move', x: 4000, y: 0 });
  run(0.2);
  near(a.cruise / (a.maxSpeed * a.bonus.speed * w.pursuit(a)), 0.25, 'the ship cruises at a quarter of its top speed', 1e-3);
  // a hull without engine hardpoints slows with its hull
  b.health = b.maxHealth * 0.5;
  run(0.1);
  const fb = w.warHardpoints.curve(b.health / b.maxHealth, 'speed');
  assert(fb < 0.7, 'the hull is down');
  near(b.mods.speed, fb, 'the hull factor sets the speed of a ship without engine hardpoints');
  near(b.turnRate / baseB, fb, 'and its turn rate');
  // where both apply the lower one wins
  for (const h of engines) h.health = h.maxHealth;
  a.health = a.maxHealth * 0.3;
  run(0.1);
  const fh = w.warHardpoints.curve(a.health / a.maxHealth, 'speed'),
    fe = w.warHardpoints.system(a, 'HARD_POINT_NONE', 'speed');
  near(fe, fh, 'no parts of a kind: the hull alone');
  near(a.mods.speed, Math.min(fh, w.warHardpoints.speed(a)), 'the lower of engines and hull');
  assert(a.mods.speed <= fh + 1e-9, 'a full engine does not lift a broken hull');
  // repairs bring crippled parts back with the hull
  const c = w.spawn(FULL, ps[0], 3000, 0, 0),
    hc = weapons(c)[0];
  c.shield = 0;
  zero(w, c, hc);
  assert(hc.crippled);
  const before = c.health;
  assert(w.mend(c, c.maxHealth * 0.2), 'a ship with a crippled part takes a repair');
  assert(hc.health > 0 && !hc.crippled, 'the crippled part recovers');
  assert(c.health >= before, 'with the hull');
  assert(c.healShare() < 1 || c.health === c.maxHealth, 'heal stations see the damage');
}

// ---- a ship that dies with its hardpoints still dies --------------------------------------------------------------
{
  const { w, ps } = battle(true);
  const u = w.spawn(FULL, ps[1], 0, 0, 0);
  u.shield = 0;
  assert(u.hpDies !== undefined);
  for (const h of destroyables(u)) if (!u.dead) zero(w, u, h);
  if (u.hpDies) assert(u.dead, 'with every part crippled, the ship is lost');
  const v = w.spawn(BARE, ps[1], 2000, 0, 0);
  v.shield = 0;
  for (let i = 0; i < 400 && !v.dead; i++)
    w.damage(v, v.maxHealth / 20, { hp: weapons(v)[0], shields: false, damageType: 'Damage_Default' });
  assert(v.dead, 'hitting a crippled part again and again sinks the hull');
}

// ---- determinism ---------------------------------------------------------------------------------------------------
function fight(on, forget = false) {
  const { w, ps, run } = battle(on, 11);
  const us = [];
  for (let i = 0; i < 3; i++) {
    us.push(w.spawn(FULL, ps[0], -400, i * 400, 0));
    us.push(w.spawn(FULL, ps[1], 400, i * 400, Math.PI));
  }
  run(25);
  if (forget)
    for (const u of w.units) {
      // what a battle restored from a snapshot starts with: none of the layer's notes
      delete u.warHpSpeed;
      delete u.warHpTurn;
      if (u.warBaseTurn !== undefined) u.turnRate = u.warBaseTurn;
      delete u.warBaseTurn;
    }
  run(25);
  let h = 0;
  const mix = v => {
    h = (Math.imul(h ^ Math.round(v * 1000), 2654435761) + 1) >>> 0;
  };
  for (const u of us) {
    mix(u.x);
    mix(u.y);
    mix(u.heading);
    mix(u.health);
    mix(u.dead ? 1 : 0);
    for (const p of u.hardpoints) {
      mix(p.health);
      mix(p.alive ? 1 : 0);
    }
  }
  return {
    h,
    draws: simRandomDraws(),
    crippled: us.reduce((n, u) => n + (u.dead ? 0 : u.hardpoints.filter(p => p.crippled).length), 0),
    lost: us.reduce((n, u) => n + (u.dead ? 0 : u.hardpoints.filter(p => !p.alive).length), 0),
    dead: us.filter(u => u.dead).length
  };
}
{
  const a = fight(true),
    b = fight(true),
    c = fight(true, true),
    off = fight(false);
  console.log(
    `     war fight: ${a.dead} ships lost, ${a.crippled} parts crippled on the rest, ${a.lost} destroyed; upstream: ${off.dead} lost, ${off.lost} parts destroyed`
  );
  assert.deepEqual(a, b, 'two runs with the rework give the same battle');
  assert.deepEqual(a, c, 'and so does one whose layer notes were cleared mid-battle, as after a restore');
  assert.equal(a.lost, 0, 'no part of a living ship is destroyed in a war battle');
  assert(off.lost > 0 || off.crippled === 0, 'upstream destroys parts');
  assert.equal(off.crippled, 0, 'nothing is crippled with the rework off');
}
console.log('war hardpoints ok');
