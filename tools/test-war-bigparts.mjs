// Galactic War fork (GPL-3.0-or-later): the parts of the Praetor, Mandator II, Executor and Subjugator in war battles (war/bigparts.js,
// DESIGN.md §6 decisions 343 and 345). With stand-ins, then on Remake's own data in a hosted battle: parts all over the ship, hit and crippled there, and as much health in
// all as before. The second half is skipped without SWR_TEST_MOD.
//
//   SWR_TEST_MOD=<Remake> node tools/test-war-bigparts.mjs
import assert from 'node:assert/strict';
import { applyBigParts, applyHeroParts, FROM_HULL } from '../public/js/game/war/bigparts.js';

assert.deepEqual(applyBigParts({ hardpoints: new Map(), types: new Map() }), [], 'nothing before the hard points are loaded');
const mod = process.env.SWR_TEST_MOD;
if (!mod) {
  console.log('PASS: war big parts (stand-ins only: no SWR_TEST_MOD)');
  process.exit(0);
}
const { loadEngine, gamePath } = await import('../war/headless.mjs');
const { stageWarBattle, hostBattle } = await import('../war/battlehost.mjs');
const { applyWarHulls } = await import('../public/js/game/war/typeoverlay.js');
const { db, GalacticGame, startingGalaxy, data } = await loadEngine(gamePath(), mod);
applyWarHulls(db); // the war's own hulls first (decision 366), as in a battle
// decision 411: on the mini-map none is drawn longer than the longest, the Executor
for (const [n, size] of Object.entries({
  Viscount_Star_Defender_RA: 0.27,
  War_Viscount_Hunter: 0.27,
  Subjugator_CIS: 0.22,
  Subjugator_Zann: 0.22
}))
  if (db.type(n)) assert.deepEqual(db.type(n).vec('Radar_Icon_Size'), [size, size], n);
const SHIPS = [
    'Praetor_Battlecruiser_E',
    'Mandator_II_E',
    'Executor_Star_Dreadnought_GE',
    'Subjugator_E',
    'Viscount_Star_Defender_RA',
    'Eclipse_Star_Dreadnought_GE'
  ].map(n => db.type(n)),
  before = SHIPS.map(t => t.num('Tactical_Health', 0));
for (const t of SHIPS)
  assert.ok(
    t.list('HardPoints').every(n => !db.hardpoint(n).bool('Is_Targetable', true)),
    `${t.name}: the mod has none to aim at`
  );
// whoever else has such parts: the heroes' own
const sharing = [...db.types.values()].filter(t =>
    /^HP_(Praetor|Mandator|Executor|Subjugator|VSD|Eclipse)_/i.test(t.list('HardPoints')[0] || '')
  ),
  whole = new Map(sharing.map(t => [t, t.num('Tactical_Health', 0)]));

const campaign = [...data.campaigns.values()].find(c => c.list('Locations').length > 20 && !/sandbox/i.test(c.name)),
  galaxy = startingGalaxy(data, campaign);
galaxy.warSandbox = {};
galaxy.warNoGround = true;
for (const p of galaxy.players) if (p.faction === 'Empire') p.ai = 'SandboxHuman';
const game = Object.setPrototypeOf(
  {
    galaxy,
    me: 'Empire',
    setup: { difficulty: 'medium' },
    data,
    story: null,
    victory: { superweaponBattle() {}, tacticalDeaths() {} },
    battles: { retreat() {} },
    autoResolveFor: () => ({ allowed: true }),
    battleStoryPlots: () => [],
    galacticPerceptions: () => ({}),
    viewSnap: () => ({}),
    view: { x: 0, y: 0 },
    cam: { pull: 0 }
  },
  GalacticGame.prototype
);
// decision 373: heroes' ships have the parts of the same hull without them, and lose none of their own hull for it
{
  const heroes = ['Chimaera', 'Home_One', 'Tyber_Zann_The_Merciless', 'Liberation_RA'].map(n => db.type(n)),
    aimed = t => t.list('HardPoints').filter(n => db.hardpoint(n).bool('Is_Targetable', true)),
    hulls = heroes.map(t => t.num('Tactical_Health', 0)),
    usual = aimed(db.type('Venator_Star_Destroyer_E') || db.type('Aspiration')).length;
  assert.deepEqual(
    heroes.map(t => aimed(t).length),
    [0, 0, 0, 0],
    'the mod has none to aim at'
  );
  const mended = applyHeroParts(db);
  assert.ok(mended.length > 50 && !mended.some(n => /Slayer/.test(n)), 'ships, not craft');
  assert.deepEqual(
    heroes.map(t => aimed(t).length),
    [21, 28, 26, 10],
    `(a plain Venator had ${usual})`
  );
  assert.deepEqual(
    heroes.map(t => t.num('Tactical_Health', 0)),
    hulls
  );
  assert.deepEqual(applyHeroParts(db), [], 'once');
}
const VALIANT = db.type('Valiant_Star_Destroyer_E'),
  MC80 = db.type('MC80_Star_Cruiser_RA');
const setup = await stageWarBattle({
  game,
  db,
  planet: galaxy.planets.find(p => !p.background && p.type.str('Space_Tactical_Map').trim()),
  me: 'Empire',
  foe: 'RebelAlliance',
  mine: [VALIANT],
  allies: SHIPS,
  enemies: Array(16).fill(MC80)
});
setup.popCap = 2000;
const host = await hostBattle(JSON.parse(JSON.stringify(setup)), { seed: 4, port: 0, log() {}, realtime: false }),
  w = host.world;
w.fog = false;
const count = {};
const parts = [];
SHIPS.forEach((t, i) => {
  const u = w.units.find(x => x.type.name === t.name),
    own = u.hardpoints.filter(h => h.targetable),
    scale = u.maxHealth / t.num('Tactical_Health', 0),
    all = u.maxHealth + FROM_HULL * own.reduce((n, h) => n + h.maxHealth, 0);
  parts.push(...own);
  count[t.name] = own.length;
  assert.ok(own.every(h => h.destroyable && h.maxHealth >= 800 * scale));
  assert.ok(Math.abs(all / (before[i] * scale) - 1) < 1e-6, `${t.name} as tough as before in all: ${all} of ${before[i] * scale}`);
  assert.ok(u.maxHealth > 0.6 * before[i] * scale, `${t.name}: most of it still the hull`);
  for (const h of own) assert.ok(h.def.str('Tooltip_Text') && db.t(h.def.str('Tooltip_Text')), h.def.name);
  const y = own.filter(h => h.isWeapon).map(h => h.local.y),
    port = y.filter(v => v > 1).length,
    starboard = y.filter(v => v < -1).length;
  assert.ok(Math.min(port, starboard) >= 0.3 * y.length, `${t.name}: guns on both sides, ${port} and ${starboard}`);
});
assert.deepEqual(Object.values(count), [87, 70, 93, 82, 73, 74], JSON.stringify(count));
for (const [t, hull] of whole) {
  if (!hull) continue; // Kuat's, a picture in its orbit
  const own = t
    .list('HardPoints')
    .reduce((n, h) => n + (db.hardpoint(h)?.bool('Is_Targetable', true) ? db.hardpoint(h).num('Health', 0) : 0), 0);
  assert.equal(t.num('Tactical_Health', 0) + own * FROM_HULL, hull, `${t.name} in all`);
}

// fought: guns find the parts, and one that is shot out is crippled and stays
for (let s = 0; s < 240 * 30 && !host.game.over && !parts.some(h => h.crippled); s++) host.step(1);
const hurt = parts.filter(h => h.health < h.maxHealth).length;
assert.ok(hurt > 0, 'parts are hit');
const part = parts.find(h => h.crippled);
assert.ok(part && part.alive && part.targetable, 'and crippled, not lost');
// allies' repairs see to her while any part is hurt, her hull whole or not
{
  const u = w.units.find(x => x.type.name === SHIPS[0].name),
    h = parts.find(h => h.unit === u && h.crippled) || u.hardpoints.find(h => h.targetable);
  [u.health, h.health] = [u.maxHealth, 0];
  assert.ok(u.healShare() < 1, 'a crippled part asks for repairs');
}
// what it takes to destroy one: by its hull alone, and part by part. (Counted as it lands, armour and all.)
const share = {};
SHIPS.forEach((t, i) => {
  const kill = byParts => {
    const u = w.spawn(t, w.units.find(x => x.type.name === t.name).player, 0, 0, 0),
      own = u.hardpoints.filter(h => h.targetable),
      full = before[i] * (u.maxHealth / t.num('Tactical_Health', 0));
    u.shield = 0;
    let taken = 0;
    for (let n = 0; !u.dead && n < 5000; n++) {
      const hp = byParts ? (own.filter(h => !h.crippled)[(n * 7) % Math.max(1, own.filter(h => !h.crippled).length)] ?? null) : null,
        amount = full / 1000;
      const armour = w.applyDamage(u, amount, { hp: hp && { unit: u, route: hp }, shields: false, x: u.x, y: u.y, z: 0 });
      if (!u.dead) w.pullPools(u);
      taken += amount * (armour ?? 1);
    }
    assert.ok(u.dead, `${t.name} can be destroyed`);
    return taken / full;
  };
  const hull = kill(false),
    parts = kill(true);
  share[t.name] = [hull, parts].map(x => Math.round(x * 100));
  assert.ok(hull > 0.75 && parts < 1.3, `${t.name}: ${hull} by its hull, ${parts} by its parts`);
  assert.ok(Math.abs((hull + parts) / 2 - 1) < 0.1, `${t.name}: as tough as before, between the two: ${(hull + parts) / 2}`);
});
console.log('to destroy one, in % of the fire it took before (hull alone, part by part):', JSON.stringify(share));
console.log(`PASS: war big parts: ${Object.values(count).join(', ')} on the six, ${hurt} hit, one crippled after ${Math.round(w.time)} s`);
process.exit(0);
