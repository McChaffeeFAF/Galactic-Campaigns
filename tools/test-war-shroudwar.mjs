// Galactic War fork (GPL-3.0-or-later): what the shroud takes, and how it is beaten (war/shroudwar.js, decision 270). Needs the game
// and Remake.
//
//   node tools/test-war-shroudwar.mjs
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
const war = await bootWar({ mod, seed: 7 }),
  { db } = await import('../public/js/gamedata.js'),
  { SHROUD, shroudShuns, shroudStep, wakeShroud } = await import('../public/js/game/war/shroud.js'),
  { LOST, SHROUD_WAR, fall, getsAway, nextWorld, shroudWarStep, swallow } = await import('../public/js/game/war/shroudwar.js'),
  { hostile, warBattleTeams } = await import('../public/js/game/war/multiside.js'),
  { TAINT, shroudBinds, shroudVeiled } = await import('../public/js/game/war/shroudtaint.js'),
  { laneSealed } = await import('../public/js/game/war/centerpoint.js'),
  { stepCapture, capture, captor } = await import('../public/js/game/war/capture.js'),
  { stampIds } = await import('../public/js/game/galaxy.js'),
  { STORM, nextSeat, seats } = await import('../public/js/game/war/shroudstorm.js');

for (let i = 0; i < 20; i++) await war.step();
const { game, galaxy: g } = war,
  ai = game.ai,
  news = [];
game.warShroud = (what, planet, d) => news.push([what, planet.name, d?.by]);
const none = ai.snapshot(),
  key = x => x.toUpperCase(),
  at = name => g.planets.find(p => p.name === name),
  maw = at(SHROUD.site),
  parked = (p, owner) => g.fleets.filter(f => !f.leg && f.planet === p.index && key(f.owner) === key(owner)).flatMap(f => f.units),
  ship = (p, owner, name) => {
    const u = { type: db.type(name) };
    assert.ok(u.type, name);
    g.fleets.push({ owner, units: [u], planet: p.index, pos: null, path: [], dest: -1, leg: null, slot: 0 });
    stampIds(g);
    return u;
  };
/** Everything of the galaxy but its own two steps stands still. */
const pass = seconds => {
  for (let t = 0; t < seconds; t += 5) {
    ai.time += 5;
    shroudStep(ai);
    shroudWarStep(ai);
  }
};

// nobody's side, and everyone's enemy, both ways round
assert.ok(!g.players.some(p => key(p.faction) === key(LOST)));
for (const p of g.players) assert.ok(hostile(LOST, p.faction) && hostile(p.faction, LOST), p.faction);
assert.ok(hostile(LOST, 'Independents'));
assert.ok(!g.planets.some(p => p.owner === LOST) && !g.fleets.some(f => f.owner === LOST), 'nothing of it before it wakes');
pass(100);
assert.ok(!g.planets.some(p => p.owner === LOST));

// ---- its home goes dark: ordinary ships turn, heroes and mega ships get away -------------------------------------------
const line = ship(maw, 'Empire', 'Nebulon_B_Frigate_RA'),
  vader = ship(maw, 'Empire', 'Black_Squadron'),
  droids = ship(maw, 'CIS', 'Munificent_Frigate_CIS');
assert.ok(getsAway(ai, vader) && !getsAway(ai, line));
wakeShroud(ai);
pass(SHROUD_WAR.home - 10);
assert.equal(maw.owner, 'Empire');
pass(15);
assert.equal(maw.owner, LOST);
assert.ok(parked(maw, LOST).includes(line) && !parked(maw, LOST).includes(vader));
assert.ok(!parked(maw, 'Empire').includes(vader), 'he left');
// (decision 463: it cannot feel droids)
assert.ok(!parked(maw, LOST).includes(droids) && g.fleets.some(f => f.owner === 'CIS' && f.units.includes(droids)), 'the droids too');
assert.equal(maw.station ? maw.stationOwner : LOST, LOST);
assert.deepEqual(news.pop(), ['fell', maw.name, undefined]);

// ---- the lost ships gather there, to a limit; then the next world -------------------------------------------------------
const pop = units => units.reduce((n, u) => n + u.type.num('Population_Value', 0), 0);
const before = parked(maw, LOST).length;
assert.ok(pop(parked(maw, LOST)) > SHROUD_WAR.guard[0] - 10, 'the first of them at once');
g.fleets = g.fleets.filter(f => !g.links[maw.index].some(l => l.to === f.planet) || !f.units.some(u => getsAway(ai, u)));
const aim = nextWorld(ai);
assert.ok(g.links[maw.index].some(l => l.to === aim) && !g.players.some(p => p.home === aim));
const aimOwner = g.planets[aim].owner;
g.planets[aim].owner = 'CIS';
assert.notEqual(nextWorld(ai), aim, 'never a world of the CIS');
g.planets[aim].owner = aimOwner;
pass(SHROUD_WAR.rest + SHROUD_WAR.reach[0] + 60);
assert.ok(parked(maw, LOST).length > before && pop(parked(maw, LOST)) <= SHROUD_WAR.guard[1]);
assert.equal(g.planets[aim].owner, LOST);
assert.deepEqual(ai.shroud.worlds, [aim]);
const world = g.planets[aim],
  former = ai.shroud.from[aim];
assert.ok(former && former !== LOST);

// while it holds a world no lane leads into its home, and computer sides' ships that were on their way turn
const beside = g.links[maw.index][0].to;
assert.ok(shroudVeiled(ai) && laneSealed(g, beside, maw.index) && !laneSealed(g, maw.index, beside));
const late = ship(maw, 'Empire', 'Nebulon_B_Frigate_RA'),
  luke = ship(maw, 'RebelAlliance', 'Luke_Skywalker_X_Wing');
game.commander = { owns: u => u === luke };
assert.equal(swallow(ai), 0, 'not where a player is');
game.commander = undefined;
assert.equal(swallow(ai), 1);
assert.ok(parked(maw, LOST).includes(late) && !parked(maw, 'RebelAlliance').includes(luke));
assert.ok(shroudShuns(ai, maw.index) && shroudShuns(ai, aim) && !shroudShuns(ai, g.players[0].home));

// a save keeps all of it
const copy = JSON.parse(JSON.stringify(ai.snapshot())).shroud;
assert.deepEqual(copy, JSON.parse(JSON.stringify(ai.shroud)));

// ---- a world is taken from it once a hero has lifted its influence ------------------------------------------------------
const clear = p => {
  g.fleets = g.fleets.filter(f => f.leg || f.planet !== p.index);
  p.station = null;
  p.stationOwner = null;
  p.spaceLevel = 0;
};
assert.equal(warBattleTeams(g, maw.index, 'RebelAlliance', LOST)[1].lead, LOST);
clear(world);
ship(world, 'RebelAlliance', 'Nebulon_B_Frigate_RA');
assert.equal(captor(g, world.index), 'RebelAlliance');
// (each time as after a won battle: a world nobody fought for is claimed first, test-war-claim.mjs)
const look = () => ((g.warNextCapture = 0), (world.warFought = g.time), stepCapture(game), world.owner);
assert.equal(look(), LOST, 'its orbit is won, and it cannot be taken');
const hero = ship(world, 'RebelAlliance', 'Luke_Skywalker_X_Wing');
pass(TAINT.lifted / 2);
const half = ai.shroud.taint[world.index];
assert.ok(half > 0.4 && half < 0.6 && look() === LOST, String(half));
assert.deepEqual(news.at(-1), ['lifting', world.name, 'RebelAlliance']);
hero.dead = true;
pass(30);
assert.ok(ai.shroud.taint[world.index] > half, 'without the hero it comes back');
hero.dead = false;
const theirs = ship(world, LOST, 'Nebulon_B_Frigate_RA');
const held = ai.shroud.taint[world.index];
pass(30);
assert.ok(ai.shroud.taint[world.index] > held, 'and while it still has a ship there');
theirs.dead = true;
pass(TAINT.lifted + 10);
assert.ok(!shroudBinds(ai, world.index));
assert.deepEqual(news.at(-1), ['lifted', world.name, 'RebelAlliance']);
assert.equal(look(), 'RebelAlliance');
assert.ok(shroudVeiled(ai));
pass(5);
assert.deepEqual(ai.shroud.worlds, []);
assert.deepEqual(news.slice(-2), [
  ['freed', world.name, 'RebelAlliance'],
  ['open', maw.name, undefined]
]);

// ---- its home lies open for a time, and it reaches for nothing meanwhile -------------------------------------------------
assert.ok(!shroudVeiled(ai) && !laneSealed(g, beside, maw.index));
const comes = ship(maw, 'Empire', 'Nebulon_B_Frigate_RA');
assert.equal(swallow(ai), 0, 'they fight there now');
pass(TAINT.open + 60);
assert.ok(!shroudVeiled(ai) && !ai.shroud.aim, 'open while anybody is there');
comes.dead = true;
g.fleets = g.fleets.filter(f => !f.units.includes(comes));
pass(60);
assert.ok(shroudVeiled(ai) && laneSealed(g, beside, maw.index));
assert.deepEqual(news.at(-1), ['closed', maw.name, undefined]);

// ---- a capital never goes dark: lost ships gather beside it and attack (shroudstorm.js) ----------------------------------
const rebels = g.players.find(p => key(p.faction) === 'REBELALLIANCE'),
  [yavin, hoth] = ['Yavin_GC', 'Hoth_GC'].map(at);
for (const p of g.players) assert.ok(seats(g).has(p.home), p.faction);
assert.ok(rebels.home === yavin.index && hoth.owner === 'RebelAlliance' && seats(g).has(hoth.index), 'both of the Rebels');
const lone = {
  players: [{ faction: 'Sith', home: 0 }],
  planets: ['Empire', 'Sith', 'Empire'].map((owner, index) => ({ owner, index, name: '' + index }))
};
assert.deepEqual([...seats(lone)], [0, 1], "a side's last world too");
const near = g.links[hoth.index].map(l => g.planets[l.to]).find(p => !p.warPlaceholder && !p.destroyed && !seats(g).has(p.index)),
  whose = near.owner,
  kept = g.fleets;
g.fleets = g.fleets.filter(f => ![near.index, hoth.index].includes(f.planet));
fall(ai, near.index);
assert.equal(hoth.owner, 'RebelAlliance');
ai.shroud.storms = 0;
const guard = ship(hoth, 'RebelAlliance', 'Luke_Skywalker_X_Wing');
assert.ok(nextSeat(ai, LOST)?.to !== hoth.index, 'a hero there keeps her ships away as well');
guard.dead = true;
g.fleets = g.fleets.filter(f => !f.units.includes(guard));
assert.deepEqual(nextSeat(ai, LOST), { from: near.index, to: hoth.index });
const hothOwner = hoth.owner,
  cis = g.players.find(p => key(p.faction) === 'CIS'),
  cisHome = cis.home;
Object.assign(hoth, { owner: 'CIS' });
cis.home = hoth.index;
assert.ok(seats(g).has(hoth.index) && nextSeat(ai, LOST)?.to !== hoth.index, 'nor the capital of the CIS');
Object.assign(hoth, { owner: hothOwner });
cis.home = cisHome;
hoth.station = null;
hoth.spaceLevel = 0;
for (let i = 0; i < 3; i++) ship(hoth, 'RebelAlliance', 'MC80_Star_Cruiser_RA'); // too much for the first of them
ai.invalidate?.();
pass(5);
assert.deepEqual([news.at(-1), ai.shroud.muster?.to], [['musters', hoth.name, undefined], hoth.index]);
assert.ok(pop(parked(near, LOST)) >= STORM.first - 5);
const mustered = JSON.parse(JSON.stringify(ai.snapshot())).shroud;
assert.deepEqual(mustered, JSON.parse(JSON.stringify(ai.shroud)), 'and a save keeps it');
clear(hoth);
ai.invalidate?.();
ai.g.time += 5; // the picture of who is where is kept for a second
pass(STORM.every + 5);
assert.ok(ai.shroud.muster, 'not at once: there is time to answer');
pass(STORM.warning);
assert.deepEqual(news.at(-1), ['strikes', hoth.name, undefined]);
const force = g.fleets.find(f => f.leg && f.owner === LOST);
assert.ok(force && force.dest === hoth.index && !parked(near, LOST).length && !ai.shroud.muster);
Object.assign(force, { leg: null, planet: hoth.index, path: [], dest: -1, pos: null });
g.warNextCapture = 0;
stepCapture(game);
assert.equal(hoth.owner, LOST);
pass(5);
assert.deepEqual(news.at(-1), ['stormed', hoth.name, undefined]);
assert.ok(!shroudBinds(ai, hoth.index) && !shroudShuns(ai, hoth.index) && shroudShuns(ai, near.index), 'any fleet can win it back');
clear(hoth);
ship(hoth, 'CIS', 'Munificent_Frigate_CIS');
hoth.warFought = g.time;
g.warNextCapture = 0;
stepCapture(game);
assert.equal(hoth.owner, 'CIS');
pass(5);
assert.deepEqual(ai.shroud.stormed, []);
// once more, to see whose it is when she is gone
clear(hoth);
hoth.owner = LOST;
pass(5);
assert.deepEqual(
  [ai.shroud.stormed, ai.shroud.from[hoth.index]],
  [[hoth.index], 'CIS'],
  'the last to hold it, whoever that was as her ships left'
);
hoth.owner = 'RebelAlliance';
near.owner = whose;
g.fleets = kept;
clear(near);
ai.shroud.taint = {};
pass(5);
assert.deepEqual(ai.shroud.worlds, []);
ai.shroud.open = 0;
// a world that became a side's capital while it was reached for is let go
ai.shroud.aim = { p: hoth.index, since: ai.time, until: ai.time };
pass(5);
assert.ok(hoth.owner === 'RebelAlliance' && ai.shroud.aim?.p !== hoth.index);
ai.shroud.aim = null;

// ---- without a hero it is only driven back; its other worlds wake as whose they were -------------------------------------
world.owner = former;
fall(ai, world.index);
clear(world);
const [turned, born] = ['Nebulon_B_Frigate_RA', 'MC80_Star_Cruiser_RA'].map(t => ship(world, LOST, t));
stampIds(g);
(ai.shroud.born ||= []).push(born.nid);
clear(maw);
ship(maw, 'RebelAlliance', 'Nebulon_B_Frigate_RA');
capture(game, maw.index, 'RebelAlliance');
pass(5);
assert.deepEqual(news.at(-1), ['back', maw.name, 'RebelAlliance']);
assert.ok(ai.shroud && !ai.shroud.holds && ai.shroud.worlds.length === 0);
assert.equal(world.owner, former);
assert.ok(parked(world, former).includes(turned), 'with the ships that had turned');
assert.ok(!g.fleets.some(f => f.units.includes(born)), 'but not the lost ships that gathered there');
assert.ok(!g.fleets.some(f => f.owner === LOST) && !g.planets.some(p => p.owner === LOST));
// it comes again
pass(SHROUD_WAR.home + 10);
assert.equal(maw.owner, LOST);

// ---- with one, it is gone for good ---------------------------------------------------------------------------------------
clear(maw);
ship(maw, 'RebelAlliance', 'Luke_Skywalker_X_Wing');
capture(game, maw.index, 'RebelAlliance');
pass(5);
assert.deepEqual(news.at(-1), ['beaten', maw.name, 'RebelAlliance']);
assert.equal(ai.shroud, undefined);
assert.equal(ai.centerpoint.beaten.by, 'RebelAlliance');
ai.centerpoint.free = 0;
ai.centerpoint.woke = 0;
pass(2000);
assert.equal(ai.shroud, undefined, 'and stays so');
assert.ok(!g.planets.some(p => p.owner === LOST));
ai.restore(none);
console.log(
  'ok: it takes worlds and their ships, gathers a guard, is held by its influence until a hero lifts it, is driven back, and is beaten by a hero strong in the Force'
);
process.exit(0);
