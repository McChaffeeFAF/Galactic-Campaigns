// Galactic War fork (GPL-3.0-or-later): the Global AI's fighting (public/js/game/war/ai/fighting.js),
// decisions 87, 120 and 127, with stand-in types and a stand-in Global AI. No game data.
import assert from 'node:assert/strict';
import {
  createFighting,
  neededOdds,
  raidReach,
  odds,
  ATTACK_FULL,
  ATTACK_ODDS,
  STRIKE_ODDS,
  STALEMATE_FLOOR,
  STALEMATE_STEP,
  STALEMATE_SECONDS,
  GUARD_JUMPS,
  CLAIM_JUMPS,
  CLAIM_SECONDS,
  CLAIM_SKIP_SECONDS
} from '../public/js/game/war/ai/fighting.js';
import { setDiplomacy } from '../public/js/game/galacticrelation.js';
import { db } from '../public/js/gamedata.js';

const sides = ['EMPIRE', 'REBELALLIANCE'];
setDiplomacy(Object.fromEntries(sides.flatMap(a => sides.filter(b => b !== a).map(b => [a + '|' + b, 1]))));

const T = (name, v = {}) => ({
  name,
  num: (k, d = 0) => (k in v ? v[k] : d),
  list: () => [],
  bool: () => false,
  str: () => '',
  sub: () => []
});
// a stand-in neutral faction (nobody's planets), the only faction data these tests have
db.factions.set('NEUTRAL', { name: 'Neutral', bool: k => k === 'Is_Neutral', list: () => [], str: () => '', num: (k, d = 0) => d });
// one hull: 10 population, 10 power
const HULL = T('Hull', { Population_Value: 10, AI_Combat_Power: 10 });
const PLANET_TYPE = T('Planet');
const STATION = T('Station', { AI_Combat_Power: 1000 });

// 0 - 1 - 2 - 3 - 4, and 2 - 5 - 6. The Empire holds 0, 1, 2 and 5; the Rebels 3, 4 and 6.
// 4 and 6 have stations, so they aren't empty planets to claim (decision 127) unless a test says so.
const LANES = [
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 4],
  [2, 5],
  [5, 6]
];
function galaxy() {
  const planets = Array.from({ length: 7 }, (_, index) => ({
    index,
    name: 'P' + index,
    owner: [0, 1, 2, 5].includes(index) ? 'Empire' : 'RebelAlliance',
    type: PLANET_TYPE,
    statCreditValue: 1000,
    orbitalStructures: [],
    ...([4, 6].includes(index) ? { station: STATION, spaceLevel: 1 } : {})
  }));
  const links = planets.map(() => []);
  for (const [a, b] of LANES) links[a].push({ to: b, cost: 1 }), links[b].push({ to: a, cost: 1 });
  return {
    planets,
    links,
    fleets: [],
    players: [
      { faction: 'Empire', home: 0, tech: 0 },
      { faction: 'RebelAlliance', home: 4, tech: 0 }
    ],
    time: 0
  };
}

/** Adds a planet of `owner` with lanes to the planets listed; returns its index. */
function addPlanet(g, owner, ...to) {
  const index = g.planets.length;
  g.planets.push({ index, name: 'P' + index, owner, type: PLANET_TYPE, statCreditValue: 1000, orbitalStructures: [] });
  g.links.push([]);
  for (const b of to) g.links[index].push({ to: b, cost: 1 }), g.links[b].push({ to: index, cost: 1 });
  return index;
}

let nextNid = 1;
/** An engine fleet of `n` hulls parked at planet p. */
function park(g, owner, p, n) {
  const f = {
    owner,
    planet: p,
    leg: null,
    dest: -1,
    units: Array.from({ length: n }, () => ({ nid: nextNid++, type: HULL, dead: false }))
  };
  g.fleets.push(f);
  return f;
}

/** A stand-in Global AI over the galaxy: moving a war fleet teleports its engine fleets. */
function stand(g) {
  const side = { faction: 'Empire', fleets: new Map() };
  const ai = {
    g,
    time: 0,
    nextId: 1,
    moves: [],
    game: { warZones: null },
    player: f => g.players.find(p => p.faction.toUpperCase() === String(f).toUpperCase()) || null,
    newFleet(s, kind, home, extra = {}) {
      const f = { id: this.nextId++, kind, home, cap: 100, members: new Set(), ...extra };
      s.fleets.set(f.id, f);
      return f;
    },
    fleetsOf: (s, kind) => [...s.fleets.values()].filter(f => f.kind === kind),
    garrisonOf: () => null,
    locate(fleet, at) {
      const by = new Map();
      for (const nid of fleet.members) {
        const w = at.get(nid);
        if (!w) continue;
        const p = w.fleet.leg ? -1 : w.fleet.planet;
        if (!by.has(p)) by.set(p, []);
        by.get(p).push(w);
      }
      return by;
    },
    population(fleet, at) {
      let n = 0;
      for (const nid of fleet.members) if (at.has(nid)) n += at.get(nid).record.type.num('Population_Value', 0);
      return n;
    },
    moveFleet(s, fleet, to, at) {
      let sent = 0;
      for (const [p, group] of this.locate(fleet, at)) {
        if (p < 0 || p === to) continue;
        for (const ef of new Set(group.map(w => w.fleet))) ef.planet = to;
        sent++;
      }
      if (sent) this.moves.push([fleet.kind, to]);
      return sent;
    }
  };
  const index = () => {
    const at = new Map();
    for (const f of g.fleets) if (f.owner === side.faction) for (const u of f.units) at.set(u.nid, { record: u, fleet: f });
    return at;
  };
  const fight = createFighting(ai);
  // a galactic second passes between thinks, so fighting's picture of the map is fresh each time
  const think = (dt = 1) => {
    ai.time += dt;
    g.time += dt;
    fight({ side, at: index() });
  };
  return { ai, side, think };
}
/** A sector fleet of n hulls (cap 100) parked at its base. */
function sectorFleet(g, ai, side, home, n = 10) {
  const ef = park(g, 'Empire', home, n);
  const fleet = ai.newFleet(side, 'sector', home);
  for (const u of ef.units) fleet.members.add(u.nid);
  return { fleet, ef };
}

{
  // decision 120's thresholds, and the stalemate breaker's steps
  assert.equal(ATTACK_FULL, 0.7);
  assert.equal(ATTACK_ODDS, 0.55);
  assert.equal(STALEMATE_SECONDS, 300);
  assert.equal(STALEMATE_STEP, 0.05);
  assert.equal(STALEMATE_FLOOR, 0.45);
  assert.equal(STRIKE_ODDS, 0.65, 'the superweapons keep decision 87 odds');
  const near = (a, b) => Math.abs(a - b) < 1e-9;
  assert.ok(near(neededOdds(0), 0.55), 'no idle time: 55%');
  assert.ok(near(neededOdds(299), 0.55), 'not yet 5 minutes');
  assert.ok(near(neededOdds(300), 0.5), 'after 5 minutes: 50%');
  assert.ok(near(neededOdds(600), 0.45), 'after 10 minutes: 45%');
  assert.ok(near(neededOdds(36000), 0.45), 'never below the floor');
  assert.ok(near(neededOdds(0, 0.1), 0.65), "a faction's temper still moves it");
}

{
  // a sector fleet's raid reach: one lane past the planets it guards, and no further
  const g = galaxy();
  const reach = raidReach(g, 'Empire', 0);
  assert.equal(GUARD_JUMPS, 2);
  assert.deepEqual([...reach.keys()].sort(), [3], 'from 0 it guards 0, 1 and 2: only 3 is next to them');
  assert.ok(!reach.has(4), '4 is two jumps past its sector');
  assert.ok(!reach.has(6), '6 is next to 5, but 5 is three jumps out, beyond what it guards');
  assert.deepEqual([...raidReach(g, 'Empire', 1).keys()].sort(), [3, 6], 'from 1 it guards 5 too, so 6 is next to its sector');
}

{
  // decision 278: two sector fleets at one base with nothing they can raid: the spare one moves to the border world it can raid from
  const g = galaxy();
  const { ai, side, think } = stand(g);
  const first = sectorFleet(g, ai, side, 0, 10).fleet,
    spare = sectorFleet(g, ai, side, 0, 10).fleet;
  Object.assign(g.planets[6], { station: null, spaceLevel: 0 });
  park(g, 'RebelAlliance', 3, 30); // far too strong
  park(g, 'RebelAlliance', 6, 5); // weak, but out of reach from 0
  think();
  assert.equal(first.home, 0, 'one stays');
  assert.equal(spare.home, 5, 'the other bases itself beside 6');
  assert.deepEqual(ai.moves, [['sector', 5]]);
  think();
  assert.equal(spare.task?.kind, 'raid', 'and raids from there');
  assert.equal(spare.task.target, 6);
  assert.equal(first.home, 0);
}

{
  // a raid happens: a full sector fleet takes on a weak planet next to its sector, then returns home after the capture
  const g = galaxy();
  const { ai, side, think } = stand(g);
  const { fleet } = sectorFleet(g, ai, side, 0, 10); // 100 power
  const rebels = park(g, 'RebelAlliance', 3, 6); // 60 power: 74% odds
  think();
  assert.equal(fleet.task?.kind, 'raid', 'it raids');
  assert.equal(fleet.task.target, 3);
  assert.equal(fleet.task.from, 0);
  assert.deepEqual(ai.moves, [['sector', 3]]);
  assert.equal(side.raids, 1);
  assert.equal(side.lastAttack, 1, "a raid doesn't reset the main fleets' stalemate breaker");
  // the fight goes on: it stays
  think();
  assert.equal(fleet.task?.kind, 'raid', 'it stays while the fight goes on');
  // the planet falls: it goes home and doesn't hold
  g.fleets.splice(g.fleets.indexOf(rebels), 1);
  g.planets[3].owner = 'Empire';
  think();
  assert.ok(!fleet.task, 'its raid is over');
  assert.equal(fleet.home, 0, 'its base is unchanged');
  assert.deepEqual(ai.moves.at(-1), ['sector', 0], 'it returns home');
  assert.equal(side.raidsWon, 1);
}

{
  // poor odds: no raid, until the stalemate breaker lowers the odds needed
  const g = galaxy();
  const { ai, side, think } = stand(g);
  const { fleet } = sectorFleet(g, ai, side, 0, 10); // 100 power
  park(g, 'RebelAlliance', 3, 10); // 100 power: 50%
  think();
  assert.ok(!fleet.task, '50% is below 55%: no raid');
  think(STALEMATE_SECONDS);
  assert.equal(fleet.task?.kind, 'raid', 'after 5 minutes it needs 50%: it raids');
}

{
  // an under-strength sector fleet doesn't raid
  const g = galaxy();
  const { ai, side, think } = stand(g);
  const { fleet } = sectorFleet(g, ai, side, 0, 6); // 60% full
  park(g, 'RebelAlliance', 3, 1);
  think();
  assert.ok(!fleet.task, 'below 70% full: no raid');
}

{
  // decision 436: everyone who can comes to the capital together, also from a hold or a refit and from further away
  const main = (g, ai, side, home, n, task) => {
    const ef = park(g, 'Empire', home, n),
      fleet = ai.newFleet(side, 'main', home, { task });
    for (const u of ef.units) fleet.members.add(u.nid);
    return fleet;
  };
  const war = foes => {
    const g = galaxy(),
      { ai, side, think } = stand(g);
    const a = main(g, ai, side, 1, 8, { kind: 'hold', target: 1, since: 0 }),
      b = main(g, ai, side, 5, 8, { kind: 'refit', target: 5, since: 0 });
    const threat = park(g, 'RebelAlliance', 0, foes);
    think();
    return { g, ai, think, a, b, threat };
  };
  const { g, think, a, b, threat } = war(14);
  assert.deepEqual(
    [a.task?.kind, a.task?.target, b.task?.kind, b.task?.target],
    ['defend', 0, 'defend', 0],
    'both come, though neither is enough alone'
  );
  think(700);
  assert.deepEqual([a.task?.kind, b.task?.kind], ['defend', 'defend'], 'and stay for as long as it is attacked');
  g.fleets.splice(g.fleets.indexOf(threat), 1);
  think();
  assert.ok(![a, b].some(f => f.task?.kind === 'defend'), 'then they are free again');
  const few = war(7);
  assert.ok(few.a.task?.target === 0 && few.b.task?.kind !== 'defend', 'no more than it takes');
  const lost = war(60);
  assert.ok(![lost.a, lost.b].some(f => f.task?.kind === 'defend'), 'and none where all of them would be lost with it');
}

{
  // a raid breaks off to defend a planet of its sector, and goes home once the threat is gone
  const g = galaxy();
  const { ai, side, think } = stand(g);
  const { fleet } = sectorFleet(g, ai, side, 0, 10);
  const defenders = park(g, 'RebelAlliance', 3, 3);
  think();
  assert.equal(fleet.task?.kind, 'raid');
  // an enemy fleet arrives at 1, which the raider guards
  const threat = park(g, 'RebelAlliance', 1, 5);
  think();
  assert.equal(fleet.task?.kind, 'defend', 'it breaks off to defend');
  assert.equal(fleet.task.target, 1);
  assert.equal(fleet.task.from, 0, 'and will return to its base');
  assert.deepEqual(ai.moves.at(-1), ['sector', 1]);
  assert.equal(side.defends, 1);
  // the threat is beaten: home
  g.fleets.splice(g.fleets.indexOf(threat), 1);
  g.fleets.splice(g.fleets.indexOf(defenders), 1);
  think();
  assert.deepEqual(
    ai.moves.slice(1),
    [
      ['sector', 1],
      ['sector', 0],
      ['sector', 3]
    ],
    'it returns to its base, then, free again, raids anew'
  );
  assert.equal(side.raids, 2);
}

{
  // decision 409: an attack that is losing gets a sector fleet, in a hosted war also while a player is fighting there
  const go = (running, seats, station = false) => {
    const g = galaxy();
    const { ai, side, think } = stand(g);
    const { fleet } = sectorFleet(g, ai, side, 1, 6); // (not full enough to raid)
    park(g, 'Empire', 3, station ? 15 : 10);
    park(g, 'RebelAlliance', 3, station ? 12 : 14);
    if (station) Object.assign(g.planets[3], { station: T('Outpost', { AI_Combat_Power: 80 }), spaceLevel: 1 });
    const zone = { id: 'z', p: 3, attacker: 'Empire', defender: 'RebelAlliance', ...(running && { running: { nids: [] } }) };
    ai.game.warZones = { zones: new Map([[zone.id, zone]]), at: p => (p === 3 ? zone : null) };
    if (seats) ai.game.seats = new Map();
    think();
    return fleet.task?.kind === 'defend' && fleet.task.target === 3;
  };
  assert.equal(go(false, false), true, 'a battle that waits');
  assert.equal(go(true, true), true, 'one being fought in a hosted war');
  assert.equal(go(true, false), false, "one on the player's own page takes nobody in");
  assert.equal(go(true, true, true), true, "the enemy's station counts against the attack, not for it");
}

{
  // a sector fleet doesn't raid beyond one jump of its sector, however weak the planet
  const g = galaxy();
  const { ai, side, think } = stand(g);
  const { fleet } = sectorFleet(g, ai, side, 0, 10);
  park(g, 'RebelAlliance', 3, 30); // 3 is too strong; 4 and 6 are empty but out of reach
  think();
  assert.ok(!fleet.task, 'nothing next to its sector it can take: no raid');
  assert.deepEqual(ai.moves, []);
}

{
  // two sector fleets never raid the same planet
  const g = galaxy();
  const { ai, side, think } = stand(g);
  const a = sectorFleet(g, ai, side, 0, 10).fleet,
    b = sectorFleet(g, ai, side, 0, 10).fleet;
  think();
  assert.equal(a.task?.kind, 'raid');
  assert.ok(!b.task, 'only one planet in reach, and it is taken');
}

// ---- decision 127: claims ----------------------------------------------------------------------

{
  // an empty neutral planet in reach is claimed by a sector fleet that isn't full, which returns home after the capture
  const g = galaxy();
  const n = addPlanet(g, 'Neutral', 1);
  const { ai, side, think } = stand(g);
  const { fleet } = sectorFleet(g, ai, side, 0, 5); // 50% full: too few to raid
  park(g, 'RebelAlliance', 3, 30); // 3 is too strong to raid
  think();
  assert.equal(fleet.task?.kind, 'claim', 'it claims the empty planet');
  assert.equal(fleet.task.target, n);
  assert.equal(fleet.task.from, 0);
  assert.deepEqual(ai.moves, [['sector', n]]);
  assert.equal(side.claims, 1);
  assert.equal(side.lastAttack, 1, "a claim doesn't reset the stalemate breaker");
  think();
  assert.equal(fleet.task?.kind, 'claim', 'it waits in orbit for the capture');
  // the capture (war/capture.js): the planet is the Empire's, and the fleet goes home
  g.planets[n].owner = 'Empire';
  think();
  assert.ok(!fleet.task, 'its claim is over');
  assert.equal(fleet.home, 0, 'its base is unchanged');
  assert.deepEqual(ai.moves.at(-1), ['sector', 0], 'it returns home');
  assert.equal(side.claimsWon, 1);
}

{
  // an empty enemy planet is claimed too; a main fleet without a task goes when no sector fleet can
  const g = galaxy();
  const e = addPlanet(g, 'RebelAlliance', 1);
  const { ai, side, think } = stand(g);
  park(g, 'RebelAlliance', 3, 30);
  const ef = park(g, 'Empire', 0, 3);
  const main = ai.newFleet(side, 'main', 0);
  for (const u of ef.units) main.members.add(u.nid);
  const empty = ai.newFleet(side, 'sector', 0); // no ships yet: it can't go
  think();
  assert.ok(!empty.task, 'a sector fleet without ships stays');
  assert.equal(main.task?.kind, 'claim', 'the main fleet claims it, however empty it is');
  assert.equal(main.task.target, e);
}

{
  // one claim per planet, and one planet per fleet
  const g = galaxy();
  const a = addPlanet(g, 'Neutral', 1),
    b = addPlanet(g, 'Neutral', 1);
  const { ai, side, think } = stand(g);
  park(g, 'RebelAlliance', 3, 30);
  const f1 = sectorFleet(g, ai, side, 0, 5).fleet,
    f2 = sectorFleet(g, ai, side, 0, 5).fleet,
    f3 = sectorFleet(g, ai, side, 0, 5).fleet;
  think();
  assert.deepEqual(
    [f1, f2, f3].map(f => f.task?.target ?? null),
    [a, b, null],
    'two planets, two claims: the third fleet stays'
  );
  think();
  assert.ok(!f3.task, 'still no second claim on either planet');
  assert.equal(side.claims, 2);
}

{
  // nothing beyond CLAIM_JUMPS of the side's planets
  assert.equal(CLAIM_JUMPS, 3);
  const g = galaxy();
  // 1 - 7 - 8 - 9 - 10, all neutral; 7, 8 and 9 have neutral ships in orbit (passable, not empty)
  const p7 = addPlanet(g, 'Neutral', 1),
    p8 = addPlanet(g, 'Neutral', p7),
    p9 = addPlanet(g, 'Neutral', p8),
    p10 = addPlanet(g, 'Neutral', p9);
  park(g, 'Neutral', p7, 1);
  park(g, 'Neutral', p8, 1);
  const ninth = park(g, 'Neutral', p9, 1);
  const { ai, side, think } = stand(g);
  park(g, 'RebelAlliance', 3, 30);
  const { fleet } = sectorFleet(g, ai, side, 0, 5);
  think();
  assert.ok(!fleet.task, 'the only empty planet is 4 jumps out: no claim');
  assert.deepEqual(ai.moves, []);
  g.fleets.splice(g.fleets.indexOf(ninth), 1);
  think();
  assert.equal(fleet.task?.target, p9, '3 jumps out is in reach');
  assert.ok(p10 > p9);
}

{
  // defence comes first: a claimer breaks off to defend its sector, then goes home
  const g = galaxy();
  const n = addPlanet(g, 'Neutral', 1);
  const { ai, side, think } = stand(g);
  const rebels = park(g, 'RebelAlliance', 3, 30);
  const { fleet } = sectorFleet(g, ai, side, 0, 6); // 60%: half strong, so it may defend
  think();
  assert.equal(fleet.task?.kind, 'claim');
  const threat = park(g, 'RebelAlliance', 1, 5);
  think();
  assert.equal(fleet.task?.kind, 'defend', 'it breaks off to defend');
  assert.equal(fleet.task.target, 1);
  assert.equal(fleet.task.from, 0);
  g.fleets.splice(g.fleets.indexOf(threat), 1);
  g.fleets.splice(g.fleets.indexOf(rebels), 1);
  park(g, 'RebelAlliance', 3, 30);
  think();
  assert.deepEqual(ai.moves.slice(0, 3), [
    ['sector', n],
    ['sector', 1],
    ['sector', 0]
  ]);
}

{
  // a claim that turns impossible is given up; one that stalls is given up and its planet skipped a while
  const g = galaxy();
  const n = addPlanet(g, 'Neutral', 1);
  const { ai, side, think } = stand(g);
  park(g, 'RebelAlliance', 3, 30);
  const { fleet } = sectorFleet(g, ai, side, 0, 5);
  think();
  assert.equal(fleet.task?.kind, 'claim');
  // another side's ships arrive: it goes home
  const others = park(g, 'RebelAlliance', n, 1);
  think();
  assert.notEqual(fleet.task?.kind, 'claim', 'defenders arrived: given up');
  assert.deepEqual(ai.moves.at(-1), ['sector', 0]);
  assert.equal(side.claimsLost, 1);
  g.fleets.splice(g.fleets.indexOf(others), 1);
  think();
  assert.equal(fleet.task?.kind, 'claim', 'empty again: claimed again');
  // nothing takes it (a capture that never happens): it gives up and skips the planet
  think(CLAIM_SECONDS + 1);
  assert.ok(!fleet.task, 'stalled: given up');
  assert.equal(side.claimsLost, 2);
  assert.ok(side.claimSkip[n] > ai.time, 'the planet is skipped');
  think();
  assert.ok(!fleet.task, 'not claimed while skipped');
  think(CLAIM_SKIP_SECONDS);
  assert.equal(fleet.task?.kind, 'claim', 'claimed again once the skip is over');
}

{
  // odds sanity for the numbers above
  assert.ok(odds(100, 60) >= ATTACK_ODDS && odds(100, 100) < ATTACK_ODDS);
}

{
  // decision 215: a superweapon's site is guarded by one main fleet, which stays while the saving or building lasts
  const g = galaxy();
  const { ai, side, think } = stand(g);
  const main = (home, n) => {
    const f = ai.newFleet(side, 'main', home);
    for (const u of park(g, 'Empire', home, n).units) f.members.add(u.nid);
    return f;
  };
  const small = main(0, 7),
    big = main(1, 10);
  park(g, 'RebelAlliance', 3, 1); // an easy target for both
  let site = 5;
  ai.superweaponSite = () => site;
  think();
  assert.ok(big.guard && !small.guard, 'the strongest free main fleet guards the site');
  assert.equal(big.home, 5, 'it is based there');
  assert.equal(small.task?.kind, 'attack', 'the other fleet still attacks');
  for (let i = 0; i < 5; i++) think(300);
  assert.ok(big.guard && !big.task && big.home === 5, "it doesn't leave for an easy target");
  // beaten back to refit, it hands over
  small.task = null;
  big.task = { kind: 'refit', target: 0, since: ai.time };
  for (const f of g.fleets) if (f.owner === 'Empire' && f.units.some(u => big.members.has(u.nid))) f.planet = 0;
  for (const f of g.fleets) if (f.owner === 'Empire' && f.units.some(u => big.members.has(u.nid))) f.units.splice(5);
  for (const nid of [...big.members].slice(5)) big.members.delete(nid);
  think();
  assert.ok(!big.guard && small.guard && small.home === 5, 'another main fleet takes over');
  // the weapon is done or the site lost
  site = -1;
  think();
  assert.ok(!small.guard, 'the guard is released');
}

{
  // decision 251: the Sith's weaker main fleet keeps their capital, and the stronger goes out
  setDiplomacy({ 'SITH|REBELALLIANCE': 1, 'REBELALLIANCE|SITH': 1 });
  const g = galaxy();
  for (const p of g.planets) if (p.owner === 'Empire') p.owner = 'Sith';
  g.players[0].faction = 'Sith';
  const { ai, side, think } = stand(g);
  side.faction = 'Sith';
  const main = (home, n) => {
    const f = ai.newFleet(side, 'main', home);
    for (const u of park(g, 'Sith', home, n).units) f.members.add(u.nid);
    return f;
  };
  const big = main(1, 10);
  park(g, 'RebelAlliance', 3, 1);
  think();
  assert.ok(!big.guard, 'their only fleet is not tied down');
  big.task = null;
  const small = main(1, 7);
  think();
  assert.ok(small.guard && !big.guard && small.home === 0, 'the weaker one is based at the capital');
  for (let i = 0; i < 5; i++) think(300);
  assert.ok(small.guard && !small.task && small.home === 0, 'and stays');
  assert.ok(
    ai.moves.some(([, to]) => to === 3),
    'the other attacks'
  );
  for (const f of g.fleets) f.units = f.units.filter(u => !big.members.has(u.nid));
  think();
  assert.ok(small.guard, 'it stays when the other is lost');
  g.planets[0].owner = 'RebelAlliance';
  think();
  assert.ok(!small.guard, 'the capital lost, it is free');
}

console.log('war fighting ok');
