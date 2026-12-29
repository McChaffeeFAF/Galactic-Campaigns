// Galactic War fork (GPL-3.0-or-later): the officer's skills on the galaxy map (public/js/game/war/officergalaxy.js,
// docs/galactic-war/SKILLS.md), with stand-in types, a stand-in map and the Global AI's own fighting. No game data.
import assert from 'node:assert/strict';
import { createFighting } from '../public/js/game/war/ai/fighting.js';
import {
  CALL,
  RUSH_EVERY,
  officerPowers,
  raidDrops,
  useOfficerPower,
  gather,
  joinWay,
  officerDeath,
  officerBattle
} from '../public/js/game/war/officergalaxy.js';
import { autoCombatant } from '../public/js/game/galacticautoresolve.js';
import { skillEffects } from '../public/js/game/war/skills.js';
import { within, officerSight, enemyMoves, chartedWorlds, enemyForces, officerEyes } from '../public/js/game/war/officersight.js';
import { stepFleets, orderMove } from '../public/js/game/fleets.js';
import { retreatOrbit } from '../public/js/game/fleetretreat.js';
import { BOUNTY, sabotagePace } from '../public/js/game/war/officerraids.js';
import { nextRandom } from '../public/js/game/war/ai/spending.js';
import { VIS } from '../public/js/game/galacticfog.js';
import { setDiplomacy } from '../public/js/game/galacticrelation.js';
import { db } from '../public/js/gamedata.js';

const sides = ['EMPIRE', 'REBELALLIANCE', 'CRIMINALUNDERWORLD'];
setDiplomacy(Object.fromEntries(sides.flatMap(a => sides.filter(b => b !== a).map(b => [a + '|' + b, 1]))));
const T = (name, v = {}) => ({
  name,
  num: (k, d = 0) => (k in v ? v[k] : d),
  list: k => (k === 'Behavior' ? ['DUMMY_STARSHIP'] : []),
  bool: k => !!v[k],
  str: () => '',
  sub: () => [],
  tag: 'SpaceUnit',
  categories: () => new Set()
});
db.constants ??= T('Constants');
db.factions.set('NEUTRAL', { name: 'Neutral', bool: k => k === 'Is_Neutral', list: () => [], str: () => '', num: (k, d = 0) => d });
const HULL = T('Hull', {
    Hyperspace_Speed: 1,
    Hyperspace: 1,
    Max_Speed: 1,
    Population_Value: 10,
    AI_Combat_Power: 10,
    Build_Cost_Credits: 1000
  }),
  STATION = T('Station', { AI_Combat_Power: 1000 }),
  PLANET = T('Planet');

let nextNid = 1;
/** A line of planets 0 - 1 - ... - 7: the Empire holds 0 to 3, the Rebels the rest, all with stations. */
function war() {
  const planets = Array.from({ length: 8 }, (_, index) => ({
    index,
    name: 'P' + index,
    owner: index < 4 ? 'Empire' : 'RebelAlliance',
    type: PLANET,
    statCreditValue: 1000,
    orbitalStructures: [],
    groundStructures: [],
    garrison: [],
    production: { space: [], ground: [] },
    station: STATION,
    spaceLevel: 1
  }));
  const g = {
    planets,
    links: planets.map((_, i) => [i - 1, i + 1].filter(j => j >= 0 && j < 8).map(to => ({ to, cost: 1 }))),
    fleets: [],
    routes: [],
    players: [
      { faction: 'Empire', home: 0, tech: 1 },
      { faction: 'RebelAlliance', home: 7, tech: 1 }
    ],
    time: 0
  };
  const park = (owner, p, n) => {
    const f = {
      owner,
      planet: p,
      leg: null,
      dest: -1,
      units: Array.from({ length: n }, () => ({ nid: nextNid++, type: HULL, dead: false }))
    };
    g.fleets.push(f);
    return f;
  };
  const side = { faction: 'Empire', fleets: new Map() },
    mine = park('Empire', 2, 5),
    owned = new Set(mine.units);
  const game = { galaxy: g, warZones: null };
  const c = { game, g, faction: 'Empire', state: {}, fleet: () => mine, owns: u => owned.has(u), skillFx: () => skillEffects(c.state) };
  const ai = (game.ai = {
    g,
    game,
    time: 0,
    sides: new Map([['EMPIRE', side]]),
    player: f => g.players.find(p => p.faction.toUpperCase() === String(f).toUpperCase()) || null,
    fleetsOf: (s, kind) => [...s.fleets.values()].filter(f => f.kind === kind),
    garrisonOf: () => null,
    index() {
      const at = new Map();
      for (const f of g.fleets)
        if (f.owner === 'Empire') for (const u of f.units) if (!owned.has(u)) at.set(u.nid, { record: u, fleet: f });
      return at;
    },
    locate(fleet, at) {
      const by = new Map();
      for (const nid of fleet.members) {
        const w = at.get(nid);
        if (w) by.set(w.fleet.planet, [...(by.get(w.fleet.planet) || []), w]);
      }
      return by;
    },
    population: (fleet, at) => [...fleet.members].reduce((n, nid) => n + (at.has(nid) ? 10 : 0), 0),
    moveFleet(s, fleet, to, at) {
      let sent = 0;
      for (const [p, group] of this.locate(fleet, at))
        if (p !== to) for (const f of new Set(group.map(w => w.fleet))) (f.planet = to), sent++;
      return sent;
    }
  });
  game.commander = c;
  const fight = createFighting(ai);
  const fleet = (kind, home, n) => {
    const ef = park('Empire', home, n),
      f = { id: nextNid++, kind, home, cap: 100, members: new Set(ef.units.map(u => u.nid)) };
    side.fleets.set(f.id, f);
    return { f, ef };
  };
  const think = (dt = 10) => {
    ai.time += dt;
    g.time += dt;
    fight({ side, at: ai.index() });
  };
  return { g, c, ai, side, mine, park, fleet, think };
}
const full = tree => ({ [tree]: Array(9).fill(0) });

{
  // Living Legend: a friendly AI fleet joins the officer, follows, and goes home
  const w = war();
  assert.deepEqual(officerPowers(w.c), [], 'no skill, no ability');
  w.c.state.skills = full('leadership');
  const call = () => officerPowers(w.c).find(o => o.id === 'call');
  assert.equal(call().block, 'No fleet can come now.');
  const { f, ef } = w.fleet('sector', 0, 10);
  assert.equal(call().block, 'No fleet can come now.', 'the last fleet at the capital stays');
  const second = w.fleet('main', 0, 8);
  assert.equal(call().block, null, 'one of two may go');
  assert(useOfficerPower(w.c, 'call'));
  const gone = f.task ? { f, ef } : second;
  assert.equal(gone.f.task.kind, 'escort');
  assert.equal(gone.ef.planet, 2, 'it comes to the officer');
  assert.match(call().block, /^Ready in 20 minutes$/);
  assert(!useOfficerPower(w.c, 'call'), 'not again yet');
  w.mine.planet = 3;
  w.think();
  assert.equal(gone.ef.planet, 3, 'and follows');
  w.mine.leg = { a: 3, b: 4 };
  w.mine.dest = 4;
  w.think();
  assert.equal(gone.ef.planet, 4, 'into an attack too');
  Object.assign(w.mine, { leg: null, dest: -1, planet: 3 });
  for (let t = 0; t < CALL.stays; t += 10) w.think();
  assert.equal(gone.ef.planet, 0, 'and goes home');
  assert.notEqual(gone.f.task?.kind, 'escort');
  w.g.time = CALL.every + 1;
  assert.equal(officerPowers(w.c)[0].block?.startsWith('Ready in') ?? false, false, 'ready again in 20 minutes');
  // not from a battle or a superweapon's guard
  const v = war();
  v.c.state.skills = full('leadership');
  const one = v.fleet('main', 1, 10);
  one.f.guard = true;
  assert.equal(officerPowers(v.c)[0].block, 'No fleet can come now.');
  one.f.guard = false;
  v.c.game.warZones = { at: p => p === 1 };
  assert.equal(officerPowers(v.c)[0].block, 'No fleet can come now.');
  v.c.game.warZones = { at: () => null };
  assert.equal(officerPowers(v.c)[0].block, null);
  console.log('ok   Living Legend calls a fleet, which follows the officer and goes home');
}
{
  // Forward depot: how far, and a finished ship flies to the fleet and joins it
  const w = war();
  assert.deepEqual([...within(w.g, 2, 1)].sort(), [1, 2, 3]);
  assert.deepEqual([...within(w.g, 0, 3)].sort(), [0, 1, 2, 3]);
  w.g.planets.forEach((p, i) => (p.pos = [i * 100, 0, 0]));
  const fresh = w.park('Empire', 1, 1),
    apart = w.park('Empire', 1, 1);
  w.c.state.coming = [fresh.units[0].nid];
  gather(w.c);
  const u = fresh.units[0] || w.g.fleets.at(-1).units[0],
    of = () => w.g.fleets.find(f => f.units.includes(u));
  assert.equal(of().dest, 2, 'it sets out');
  Object.assign(of(), { leg: null, planet: 2, dest: -1, path: [] });
  gather(w.c);
  assert.equal(of(), w.mine, 'and joins');
  assert.deepEqual(w.c.state.coming, []);
  assert.equal(apart.planet, 1, 'a ship parked apart stays');
  // decision 445: with enemy worlds in the way the Rebels' fly past them for nothing; one that has to pay, or can't pass, waits
  for (const [side, goes] of [
    ['RebelAlliance', true],
    ['Empire', false],
    ['CriminalUnderworld', false]
  ]) {
    const v = war(),
      foe = side === 'Empire' ? 'RebelAlliance' : 'Empire';
    v.g.planets.forEach((p, i) => Object.assign(p, { pos: [i * 100, 0, 0], owner: i === 1 ? foe : side }));
    v.g.warNoGround = true;
    v.g.players.forEach(p => (p.credits = 9999));
    v.c.faction = v.mine.owner = side;
    const late = v.park(side, 0, 1),
      ship = late.units[0];
    v.park(foe, 1, 3);
    v.c.state.coming = [ship.nid];
    assert.equal(!!joinWay(v.c, 0, [ship]), goes, side);
    gather(v.c);
    assert.equal(!!v.g.fleets.find(f => f.units.includes(ship)).leg, goes, side);
  }
  console.log('ok   Forward depot sends a finished ship to the fleet');
}
{
  // Master of Logistics: the longest order of the officer's own, at once
  const w = war();
  w.c.lane = 'me';
  w.c.state.skills = full('logistics');
  const rush = () => officerPowers(w.c).find(o => o.id === 'rush');
  assert.equal(rush().block, 'You have no ship on order.');
  const order = (lane, left) => ({ lane, type: HULL, left, total: left });
  const list = (w.g.planets[2].production.space = [order(undefined, 900), order('me', 10), order('me', 300)]),
    long = list[2];
  assert(useOfficerPower(w.c, 'rush'));
  assert.deepEqual([list[0].left, list[1].left, long.left], [900, 10, 0], "never the AI's");
  assert.equal(w.c.state.powers.rush, RUSH_EVERY);
  assert(!useOfficerPower(w.c, 'rush'));
  console.log('ok   Master of Logistics finishes an order');
}
{
  // War salvage and Insurance
  const w = war(),
    ship = (n = {}) => ({ nid: nextNid++, type: T('Ship', { Build_Cost_Credits: 1000, ...n }), dead: false });
  w.g.warSandbox = {
    commander: {
      faction: 'Empire',
      skills: { logistics: [0, 0, 0, 0, 0, 0, 0, 0] },
      credits: 0,
      nids: w.mine.units.map(u => u.nid),
      flagshipNid: w.mine.units[0].nid
    }
  };
  const s = w.g.warSandbox.commander,
    here = w.g.planets[2];
  officerDeath(w.g, ship(), here, 'RebelAlliance');
  officerDeath(w.g, ship(), here, 'RebelAlliance');
  officerDeath(w.g, ship(), here, 'Empire');
  officerBattle(w.g, here);
  assert.equal(s.credits, 200, '10% of two enemy ships, nothing for an ally');
  officerDeath(w.g, ship(), w.g.planets[5], 'RebelAlliance');
  officerBattle(w.g, w.g.planets[5]);
  assert.equal(s.credits, 200, 'nothing from a battle elsewhere');
  s.skills = { logistics: [0, 0, 0, 0, 0, 0, 0, 1] };
  officerDeath(w.g, w.mine.units[1], here, 'Empire');
  officerDeath(w.g, w.mine.units[0], here, 'Empire');
  officerBattle(w.g, here);
  assert.equal(s.credits, 450, '25% of a lost ship; the flagship comes back by itself');
  officerBattle(w.g, here);
  assert.equal(s.credits, 450, 'paid once');
  console.log('ok   War salvage and Insurance');
}
{
  // Adept Tactician on the map: sight, charts, intercepts and the Battle Plan
  const w = war(),
    s = (w.g.warSandbox = { commander: w.c.state }).commander;
  Object.assign(s, { faction: 'Empire', nids: w.mine.units.map(u => u.nid), skills: {} });
  w.g.planets.forEach((p, i) => (p.pos = [i * 100, 0, 0]));
  assert.equal(officerSight(w.g, 'Empire'), null, 'nothing without the skills');
  s.skills = { tactician: [0, 0] };
  assert.equal(officerSight(w.g, 'RebelAlliance'), null, 'only for the officer');
  const fleets = i => !!((officerSight(w.g, 'Empire').masks.get(i) || 0) & VIS.FLEET_CONTENTS);
  assert.deepEqual([4, 5, 6].map(fleets), [true, true, false], 'Scout network: two jumps past the border');
  s.skills = { tactician: [0, 1] };
  assert.equal(fleets(4), false);
  w.g.planets[5].production.space.push({ type: HULL });
  assert.deepEqual(
    chartedWorlds(w.g, s).map(x => [x.planet, x.station, x.building.length]),
    [
      [4, 1, 0],
      [5, 1, 1]
    ],
    'Star charts: three jumps from the fleet'
  );
  const foe = w.park('RebelAlliance', 5, 3);
  Object.assign(foe, { planet: -1, pos: [500, 0, 0], path: [4, 3], dest: 3, leg: { a: 5, b: 4, to: [400, 0, 0], speed: 1 } });
  assert.deepEqual(enemyMoves(w.g, s), [], 'not without Intercepts');
  s.skills = { tactician: [0, 1, 0, 0, 0] };
  const [m] = enemyMoves(w.g, s);
  assert.deepEqual([m.to, m.ships, Math.round(m.seconds * 30)], [3, 3, 200], 'where to, how many, when');
  Object.assign(foe, { planet: 2, leg: null });
  const [force] = enemyForces(w.g, 2, 'Empire');
  assert.deepEqual([force.owner, force.pop, force.ships[0][1]], ['RebelAlliance', 30, 3]);
  assert.equal(force.aiPop, 30, "none of them a commander's");
  // False signals: the enemy AI counts half the fleet until it has fought it
  s.skills = {};
  const t = w.ai.fightTools,
    seen = () => ((w.g.time += 1), t.attackers(4, 'RebelAlliance'));
  w.mine.planet = 4;
  const real = seen();
  assert(real > 0);
  s.skills = { tactician: [0, 1, 0, 0, 1] };
  assert(Math.abs(seen() / real - 0.5) < 1e-9, 'half');
  assert.equal(t.holders(4, 'Empire') >= real, true, 'its own side knows');
  officerBattle(w.g, w.g.planets[4], ['Empire', 'RebelAlliance']);
  assert.deepEqual(s.known, ['REBELALLIANCE']);
  assert.equal(officerEyes(w.g, 'RebelAlliance'), null);
  assert.equal(seen(), real, 'all of it once they have fought');
  console.log('ok   Adept Tactician on the map: sight, charts, intercepts, the enemy force and False signals');
}
{
  // Raider on the map: Raid, Bounty Hunters, Saboteurs, Plunder and Silent running
  const w = war(),
    s = (w.g.warSandbox = { commander: w.c.state }).commander,
    power = id => officerPowers(w.c).find(o => o.id === id);
  Object.assign(s, { faction: 'Empire', nids: w.mine.units.map(u => u.nid), skills: {}, credits: 0 });
  w.g.planets.forEach((p, i) => (p.pos = [i * 100, 0, 0]));
  w.g.fleets.filter(f => f !== w.mine).forEach(f => (f.units.length = 0));
  w.g.fleets = [w.mine];
  // worlds 0 to 3 are the Empire's; 4 to 7 the Rebels'
  w.mine.planet = 3;
  s.skills = { raider: [0, 0, 0, 0, 0, 0] };
  // the base game's Raid slot, for the officer's own fleet alone (decision 226)
  assert.deepEqual(
    [...raidDrops(w.c, w.mine)],
    power('raid').choices.map(q => q.target)
  );
  assert.equal(raidDrops(w.c, { ...w.mine }).size + raidDrops(null, w.mine).size, 0);
  assert.deepEqual(
    power('raid').choices.map(q => q.target),
    [5],
    'the world behind the next one'
  );
  assert(!useOfficerPower(w.c, 'raid', 6), 'not two behind');
  assert(!useOfficerPower(w.c, 'raid'), 'nor without a world');
  assert.equal(power('raid').block, null, 'and neither costs the wait');
  assert(useOfficerPower(w.c, 'raid', 5));
  assert.deepEqual([w.mine.dest, w.mine.path, w.mine.warRaid], [5, [4, 5], { past: 4, from: 3 }]);
  assert.match(power('raid').block, /^Ready in 10 minutes$/);
  assert.equal(raidDrops(w.c, w.mine).size, 0, 'no Raid slots while it waits');
  const at = [];
  for (let i = 0; i < 4000 && w.mine.leg; i++) stepFleets(w.g, 1, (f, p) => at.push(p));
  assert.deepEqual([w.mine.planet, at], [5, [5]], 'past the station at 4');
  retreatOrbit(w.g, 5, 'Empire');
  assert.deepEqual([w.mine.dest, w.mine.warRaid], [3, undefined], 'back past the world it skipped');
  for (let i = 0; i < 4000 && w.mine.leg; i++) stepFleets(w.g, 1);
  assert.equal(w.mine.planet, 3);
  // an ordinary order stops at the first enemy world
  assert(orderMove(w.g, w.mine, 5, null, null, { human: true, free: true, path: [4, 5] }));
  for (let i = 0; i < 4000 && w.mine.leg; i++) stepFleets(w.g, 1);
  assert.equal(w.mine.planet, 4);
  Object.assign(w.mine, { planet: 3, path: [], dest: -1 });

  // Bounty Hunters
  s.skills = { raider: [0, 0, 0, 0, 1] };
  const hero = (name, planet) => {
    const f = w.park('RebelAlliance', planet, 1),
      t = Object.create(HULL, { name: { value: name }, bool: { value: k => k === 'Is_Named_Hero' } });
    f.units[0].type = t;
    return f;
  };
  assert.match(power('bounty').block, /10,000/);
  s.credits = 30000;
  assert.equal(power('bounty').block, 'No minor enemy hero within two jumps.');
  hero('Luke_Skywalker_X_Wing', 4);
  hero('Kyle_Katarn_Moldy_Crow', 7);
  assert.equal(power('bounty').block, 'No minor enemy hero within two jumps.', 'never a major one, or one far off');
  const kyle = hero('Outrider', 5),
    nid = kyle.units[0].nid;
  assert.deepEqual(
    power('bounty').choices.map(q => [q.target, /60% chance/.test(q.name)]),
    [[nid, true]]
  );
  const guard = w.park('RebelAlliance', 5, 10);
  assert.match(power('bounty').choices[0].name, /40% chance/, 'with a large fleet');
  w.g.fleets = w.g.fleets.filter(f => f !== guard);
  const seedFor = win => {
    for (let seed = 1; ; seed++) if (nextRandom({ seed }) < 0.4 === win) return seed;
  };
  w.ai.random = { seed: seedFor(false) };
  while (nextRandom({ ...w.ai.random }) < 0.6) w.ai.random.seed++;
  assert(useOfficerPower(w.c, 'bounty', nid));
  assert.equal(s.credits, 20000);
  assert.match(s.report, /failed/);
  w.g.time += BOUNTY.every + 1;
  assert.match(power('bounty').choices[0].block, /safe for 15 minutes/, 'on guard for 30 minutes');
  assert(!useOfficerPower(w.c, 'bounty', nid));
  assert.equal(s.credits, 20000, 'and nothing is paid');
  w.g.time += BOUNTY.safe;
  w.ai.random = { seed: seedFor(true) };
  db.constants ||= { num: (k, d) => d };
  assert(useOfficerPower(w.c, 'bounty', nid));
  assert(!w.g.fleets.includes(kyle), 'gone');
  const [back] = w.g.planets[7].killedHeroes;
  assert.deepEqual([back.type, back.dueFrame - back.startFrame], ['Outrider', BOUNTY.away * 30], 'back at their capital in 10 minutes');

  // Saboteurs and Plunder, after a win at an enemy world
  s.skills = { raider: [1, 1, 0, 0, 0] };
  s.credits = 0;
  Object.assign(w.g.planets[4], { warHoldings: 1000 });
  const both = ['Empire', 'RebelAlliance'],
    end = winner => (s.tally = { p: 4, sunk: 0, lost: 0, there: true }) && officerBattle(w.g, w.g.planets[4], both, winner);
  {
    // decision 334: experience for a win nobody commanded, by what was beaten, and only with a ship of one's own in it
    const at = s.xp || 0,
      row = (owner, nid) => {
        const type = T('Frigate', { Population_Value: 9 }); // (rows as autoresolve makes them)
        return autoCombatant(type, owner, { record: { type, nid } });
      },
      foe = n => Array.from({ length: n }, () => row('RebelAlliance')),
      settled = (mine, foes, winner = 0) =>
        (s.tally = { p: 4, sunk: 0, lost: 0, there: true }) && officerBattle(w.g, w.g.planets[4], both, winner, [mine, foes]),
      own = [row('Empire', s.nids[0])],
      each = 9;
    const { skills } = s;
    s.skills = {}; // (no Saboteurs yet)
    settled(foe(1), foe(9));
    assert.equal(s.xp || 0, at, 'none of theirs was in it');
    settled(own, foe(2));
    assert.equal(s.xp, at + 2 * each);
    settled(own, foe(50));
    assert.equal(s.xp, at + 2 * each + 50, 'no more than that');
    settled(own, foe(2), 1);
    assert.equal(s.xp, at + 2 * each + 50, 'nothing for a defeat');
    s.skills = skills;
    s.credits = 0;
  }
  end(1);
  assert.equal(s.credits, 0, 'nothing for a defeat');
  assert.equal(sabotagePace(w.g, w.g.planets[4], 'RebelAlliance'), 1);
  end(0);
  assert(s.credits > 0, 'Plunder');
  assert.deepEqual(
    [3, 4, 5, 6].map(p => sabotagePace(w.g, w.g.planets[p], 'RebelAlliance')),
    [0.75, 0.75, 0.75, 1],
    'there and one jump around'
  );
  assert.equal(sabotagePace(w.g, w.g.planets[3], 'Empire'), 1, 'never our own');
  w.g.time += 301;
  assert.equal(sabotagePace(w.g, w.g.planets[4], 'RebelAlliance'), 1, 'for 5 minutes');
  {
    // Silent running: seen at its own planet, not from the next one or on the way
    const t = w.ai.fightTools,
      f = w.mine,
      power = () => ((w.g.time += 1), [t.defence(4, 'RebelAlliance'), t.defence(3, 'RebelAlliance'), t.attackers(4, 'RebelAlliance')]),
      with_ = (skills, where) => ((s.skills = skills), Object.assign(f, where), power());
    const next = { planet: 3, leg: null, dest: -1 },
      quiet = { raider: [1, 1] };
    w.g.planets[4].owner = 'Empire'; // a world of ours beside the fleet's, which the Rebels would attack
    const seen = with_({}, next),
      hid = with_(quiet, next);
    assert(seen[0] > hid[0], 'the next world looks weaker');
    assert.equal(seen[1], hid[1], 'its own does not');
    w.g.planets[4].owner = 'RebelAlliance';
    const way = { planet: -1, leg: { a: 3, b: 4 }, dest: 4 };
    assert(with_({}, way)[2] > 0, 'an attack under way is seen');
    assert.equal(with_(quiet, way)[2], 0, 'not a silent one');
    assert(with_(quiet, { planet: 4, leg: null, dest: -1 })[2] > 0, 'until it arrives');
    Object.assign(f, next);
  }
  assert.equal(officerEyes(w.g, 'Empire'), null);
  console.log('ok   Raider on the map: Raid, Bounty Hunters, Saboteurs, Plunder and Silent running');
}
console.log("PASS: the officer's skills on the galaxy map");
