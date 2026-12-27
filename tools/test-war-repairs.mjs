// Galactic War fork (GPL-3.0-or-later): lasting damage and repairs (war/repairs.js, DESIGN.md §6 decision 369). A ship leaves a hosted battle
// with its hull and its crippled parts, on the field from the start or out of the reserve, starts its next one so, and is repaired at a
// friendly world by the times agreed. Skipped without SWR_TEST_MOD.
//
//   SWR_TEST_MOD=<Remake> node tools/test-war-repairs.mjs
import assert from 'node:assert/strict';

const mod = process.env.SWR_TEST_MOD;
if (!mod) {
  console.log('PASS: war repairs (skipped: no SWR_TEST_MOD)');
  process.exit(0);
}
const { loadEngine, gamePath } = await import('../war/headless.mjs');
const { stageWarBattle, hostBattle } = await import('../war/battlehost.mjs');
const { spaceVictoryRelevant } = await import('../public/js/game/sim.js');
const { db, GalacticGame, startingGalaxy, data } = await loadEngine(gamePath(), mod);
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

const R = await import('../public/js/game/war/repairs.js');
const { takeKept } = await import('../public/js/game/shiprecords.js');
const { snapshotGalaxy, applyGalaxy } = await import('../public/js/game/galaxy.js');
const near = (a, b, e, what) => assert.ok(Math.abs(a - b) <= e, `${what}: ${a}, expected ${b}`);

const planet = galaxy.planets.find(p => !p.background && p.type.str('Space_Tactical_Map').trim());
const ISD = db.type('EU_Star_Destroyer_II'),
  PRAETOR =
    db.type('Praetor_Battlecruiser_E') || [...db.types.values()].find(t => /praetor/i.test(t.name) && t.num('Population_Value', 0) >= 70);
const stage = () =>
  stageWarBattle({
    game,
    db,
    planet,
    me: 'Empire',
    foe: 'RebelAlliance',
    mine: Array(9).fill(ISD),
    enemies: [db.type('Nebula_Star_Destroyer_RA')]
  });
game.shipRules = R.shipRulesOf(galaxy, null);
assert.ok(game.shipRules?.lastingDamage, 'a war galaxy has lasting damage');
assert.equal(R.shipRulesOf({}, null), null, 'any other is as it was');

const fight = async (setup, change) => {
  let result = null;
  const host = await hostBattle(setup, { seed: 5, port: 0, log() {}, realtime: false, onResult: r => (result = r) }),
    w = host.world;
  for (let i = 0; i < 300; i++) host.step(1);
  change(w, host);
  for (let i = 0; i < 900 && !result; i++) host.step(1);
  return result;
};
const ships = (w, faction) =>
  w.units.filter(u => !u.dead && u.isMobile && !u.isFighter && !u.squad && u.player.factionName === faction && u.type === ISD);

// ---- the first battle: one ship of the opening fleet and one from the reserve are damaged ----
const setup = await stage();
let field = 0;
const result = await fight(setup, (w, host) => {
  const mine = ships(w, 'Empire');
  field = mine.length;
  assert.ok(mine.length < 9 && mine.length > 1, `some wait in reserve (${mine.length} of 9 on the field)`);
  const [a, b] = mine,
    part = a.hardpoints.find(h => h.destroyable && h.kind === 'HARD_POINT_ENGINE') || a.hardpoints.find(h => h.destroyable);
  b.health = 0; // room for one of the reserve
  w.kill(b, null);
  w.recountPop();
  const had = new Set(mine);
  let late = null;
  for (let i = 0; i < 900 && !late; i++) {
    host.step(1);
    late = ships(w, 'Empire').find(u => !had.has(u) && !u.hyper);
  }
  assert.ok(late, 'a reserve ship came');
  for (const u of w.units) if (u.player.factionName === 'RebelAlliance' || /rebel/i.test(u.player.factionName || '')) w.kill(u, null);
  for (const q of w.squads) if (/rebel/i.test(q.player?.factionName || '')) q.dead = true;
  a.health = a.maxHealth * 0.4;
  part.health = 0;
  late.health = late.maxHealth * 0.6;
});
assert.ok(result?.kept, 'the result says how the ships are');
const { battleUnits } = await import('../public/js/game/battleunits.js');
const gids = battleUnits(galaxy, result.unitIds);
takeKept(galaxy, result, gids, game.shipRules);
const fleet = galaxy.fleets.find(f => f.planet === planet.index && f.owner === 'Empire'),
  alive = new Set(result.alive);
fleet.units = fleet.units.filter(u => alive.has(gids.get(u)));
const hurt = fleet.units.filter(u => u.kept).sort((a, b) => a.kept.hull - b.kept.hull);
assert.equal(fleet.units.length, 8);
assert.equal(hurt.length, 2, `two ships are damaged: ${hurt.map(u => u.kept.hull)}`);
near(hurt[0].kept.hull, 0.4, 0.06, 'the first');
near(hurt[1].kept.hull, 0.6, 0.06, 'the one from the reserve');
assert.equal(hurt[0].kept.points.filter(p => p === 0).length, 1, 'one part is crippled');

// ---- a save keeps it ----
const saved = JSON.parse(JSON.stringify(snapshotGalaxy(galaxy)));
applyGalaxy(galaxy, saved);
const again = galaxy.fleets.find(f => f.planet === planet.index && f.owner === 'Empire');
assert.deepEqual(again.units.find(u => u.nid === hurt[0].nid).kept, hurt[0].kept, 'through a save');

// ---- the next battle begins with it ----
galaxy.fleets.push({
  owner: 'RebelAlliance',
  planet: planet.index,
  leg: null,
  path: [],
  dest: -1,
  units: [{ type: db.type('Nebula_Star_Destroyer_RA'), owner: 'RebelAlliance', nid: 990001 }]
});
game.battle = { p: planet.index, attacker: 'RebelAlliance', defender: 'Empire', mode: 'space' };
const next = JSON.parse(JSON.stringify(game.battleSetup()));
const all = [...next.campaign.defender.units, ...next.campaign.attacker.units].filter(u => u.kept);
assert.equal(all.length, 2, 'the set-up says who is damaged');
const second = await hostBattle(next, { seed: 6, port: 0, log() {}, realtime: false });
const start = ships(second.world, 'Empire').map(u => ({ hull: u.health / u.maxHealth, crippled: u.hardpoints.filter(h => h.crippled).length, gone: u.hardpoints.filter(h => !h.alive).length, shield: u.shield / u.maxShield })); // prettier-ignore
const worst = start.sort((a, b) => a.hull - b.hull)[0];
near(worst.hull, hurt[0].kept.hull, 0.02, 'it starts with the hull it had');
assert.equal(worst.crippled, 1, 'and the crippled part, which is still there');
assert.equal(worst.gone, 0);
near(worst.shield, 1, 0.01, 'its shields are back');
game.battle = null;

// ---- repairs ----
const g = galaxy,
  f = again;
g.fleets = [f];
const wreck = type => ({ type, owner: 'Empire', nid: 990100, kept: { hull: 0.001, points: [0, 1] } });
planet.owner = 'Empire';
const time = (type, yard, { owner = 'Empire', zone = false } = {}) => {
  planet.owner = owner;
  planet.orbitalStructures = yard ? [{ type: db.type('GC_Shipyard1_E') || db.type('GC_Shipyard2_E'), owner }] : [];
  game.warZones = { zones: new Map(zone ? [[1, { p: planet.index }]] : []) };
  f.units = [wreck(type)];
  delete game.warRepairedAt;
  R.stepRepairs(game);
  const t0 = g.time;
  while (f.units[0].kept && g.time - t0 < 1000) {
    g.time += 1;
    R.stepRepairs(game);
  }
  return f.units[0].kept ? Infinity : g.time - t0;
};
const pop = t => t.num('Population_Value', 0);
near(time(ISD, true), 2 * pop(ISD), 6, 'an Imperial II at a shipyard');
near(time(ISD, false), 4 * pop(ISD), 6, '... and elsewhere');
assert.ok(PRAETOR, 'a Praetor');
near(time(PRAETOR, true), 2 * pop(PRAETOR), 6, 'a Praetor at a shipyard');
assert.equal(time(ISD, true, { owner: 'RebelAlliance' }), Infinity, 'not at an enemy world');
assert.equal(time(ISD, true, { zone: true }), Infinity, 'nor while there is a battle');
planet.owner = 'Empire';
game.warZones = { zones: new Map() };
f.units = [
  { type: ISD, owner: 'Empire', nid: 1, kept: { hull: 0.5 } },
  { type: ISD, owner: 'Empire', nid: 2 }
];
const shape = R.shapeOf(game, f.units, planet.index, 'Empire');
assert.deepEqual([shape.hull, shape.damaged, shape.place, shape.seconds], [0.75, 1, 'yard', pop(ISD)]);
assert.equal(R.needsRepairs(game, f.units, planet.index, 'Empire'), false);
f.units[1].kept = { hull: 0.6 };
assert.equal(R.needsRepairs(game, f.units, planet.index, 'Empire'), true, 'a computer fleet in this shape stays');
planet.owner = 'RebelAlliance';
assert.equal(R.needsRepairs(game, f.units, planet.index, 'Empire'), false, 'but not where nobody repairs it');
console.log(
  `PASS: war repairs: ${field} of 9 on the field, hulls ${hurt.map(u => u.kept.hull)} kept; an Imperial II ${2 * pop(ISD)} s at a yard, a Praetor ${2 * pop(PRAETOR)} s`
);
process.exit(0);
