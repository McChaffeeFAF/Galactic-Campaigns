// Galactic War fork (GPL-3.0-or-later): the hunt for a Death Star that has fired (war/ai/starhunt.js, decision 229), with
// stand-ins for the engine.
import assert from 'node:assert/strict';
import {
  createStarHunt,
  huntOdds,
  lanes,
  HUNT_JUMPS,
  HUNT_REACH,
  HUNT_FLOOR,
  HUNT_MUSTER,
  HUNT_REST
} from '../public/js/game/war/ai/starhunt.js';
import { loneKiller, warKillers } from '../public/js/game/war/heroshipdata.js';

const type = (name, killer = false) => ({
  name,
  bool: k => killer && k === 'Is_Super_Weapon_Killer',
  list: () => [],
  num: () => 1,
  categories: () => new Set()
});
assert.equal(loneKiller(type('Luke', true)), false, 'outside a war, the engine’s own rule');
warKillers(true);
assert.equal(loneKiller(type('Luke', true)), true, 'in a war a lone hero ship can kill it too');
assert.equal(loneKiller(type('Frigate')), false);
assert(huntOdds(1) === 0.55 && huntOdds(3) < huntOdds(2) && huntOdds(50) === HUNT_FLOOR, 'each world makes them bolder');

{
  // 0-1-2-3-...: past whatever is on the way, but not through a placeholder, nor for ever
  const n = HUNT_JUMPS + 2,
    planets = Array.from({ length: n + 1 }, () => ({}));
  const links = planets.map((_, i) => [i - 1, i + 1].filter(q => q >= 0 && q <= n).map(to => ({ to })));
  const g = { planets, links };
  assert.deepEqual(lanes(g, 0, 3), [1, 2, 3]);
  assert.equal(lanes(g, 0, 0), null);
  assert.equal(lanes(g, 0, HUNT_JUMPS).length, HUNT_JUMPS);
  assert.equal(lanes(g, 0, HUNT_JUMPS + 1), null, 'too far');
  planets[2].warPlaceholder = true;
  assert.equal(lanes(g, 0, 3), null);
}

/** Worlds: 0 and 1 the hunters', 2 where the star is. Ships: 1 and 2 main fleets of 100 power each, 3 the killer in a garrison. */
function war({ faction = 'RebelAlliance', killer = true, starPower = 100, fired = 1, firedOwner = 'RebelAlliance', far = () => 1 } = {}) {
  const planets = [faction, faction, 'Empire'].map((owner, index) => ({ index, owner, name: `P${index}` }));
  const ship = (name, p, power) => ({ record: { type: type(name, name === 'Luke'), power }, fleet: { planet: p, leg: null } });
  const mine = new Map([[1, ship('Cruiser', 0, 100)], [2, ship('Cruiser', 1, 100)], ...(killer ? [[3, ship('Luke', 1, 0)]] : [])]);
  const theirs = new Map([[9, ship('Death_Star', 2, starPower)]]);
  const main = (id, home) => [id, { id, kind: 'main', home, cap: 1, members: new Set([id]) }];
  const side = { faction, fleets: new Map([main(1, 0), main(2, 1), [3, { id: 3, kind: 'garrison', home: 1, members: new Set([3]) }]]) };
  const starFleet = {
    id: 1,
    kind: 'superweapon',
    weapon: 'deathStar',
    weaponType: 'Death_Star',
    armed: true,
    fired,
    firedOwner,
    members: new Set([9])
  };
  const empire = { faction: 'Empire', fleets: new Map([[1, starFleet]]) };
  const ai = {
    g: { planets },
    time: 0,
    goalEvents: [],
    game: {},
    sides: new Map([
      ['A', side],
      ['B', empire]
    ]),
    index: s => (s === side ? mine : theirs),
    fleetsOf: (s, kind) => [...s.fleets.values()].filter(f => f.kind === kind),
    population: f => f.members.size,
    moveFleet(s, f, to, at) {
      let n = 0;
      for (const nid of f.members) {
        const w = at.get(nid);
        if (w && w.fleet.planet !== to) (w.fleet.planet = to), n++;
      }
      return n;
    },
    fightTools: {
      fleetPower: (f, at) => [...f.members].reduce((n, nid) => n + (at.get(nid)?.record.power || 0), 0),
      attackers: () => 0,
      stationPower: () => 0
    }
  };
  const act = createStarHunt(ai, {
    route: (g, from, to, most = HUNT_JUMPS) => (from === to || far(to) > most ? null : [...Array(far(to) - 1).fill(0), to]),
    isKiller: u => u.type.bool('Is_Super_Weapon_Killer'),
    foe: (a, b) => a !== b
  });
  const think = (t = 10) => ((ai.time += t), act({ side, at: mine }));
  return {
    ai,
    side,
    mine,
    starFleet,
    think,
    last: () => ai.goalEvents.at(-1) || {},
    where: () => [...mine.values()].map(w => w.fleet.planet)
  };
}
{
  const w = war();
  w.think();
  assert.equal(w.last().event, 'starhunt');
  assert.deepEqual([w.last().fleets, w.last().killer], [2, 'Luke']);
  assert(w.side.fleets.get(1).members.has(3) && !w.side.fleets.get(3).members.has(3), 'the killer joins the first fleet');
  assert.deepEqual(w.where(), [0, 0, 0], 'they gather');
  w.think();
  assert.deepEqual([w.last().event, w.last().planet, w.where().join()], ['starhunt-out', 'P2', '2,2,2']);
  w.think();
  assert.equal(w.ai.goalEvents.length, 2, 'there: the battle is the galaxy’s');
  w.starFleet.members.clear();
  w.think();
  assert.deepEqual([w.last().event, w.last().target], ['starhunt-over', 'no star']);
  assert([...w.side.fleets.values()].every(f => !f.task));
}
{
  let w = war({ fired: 0 });
  w.think();
  assert.equal(w.ai.goalEvents.length, 0, 'not before its first shot');
  w = war({ killer: false });
  w.think();
  assert.deepEqual([w.last().event, w.last().target], ['starhunt-none', 'no killer']);
  w.think();
  assert.equal(w.ai.goalEvents.length, 1, 'and it looks again only later');
  w.think(HUNT_REST);
  assert.equal(w.ai.goalEvents.length, 2);
  w = war({ starPower: 220 });
  w.think();
  assert.equal(w.last().target, 'too strong');
  w = war({ starPower: 220, fired: 4 });
  w.think();
  assert.equal(w.last().event, 'starhunt', 'a fourth world lost: they take the risk');
  w = war({ faction: 'CriminalUnderworld' });
  w.think();
  assert.equal(w.ai.goalEvents.length, 0, 'the Underworld leaves it to the Rebels');
  w = war({ faction: 'CriminalUnderworld', firedOwner: 'CriminalUnderworld' });
  w.think();
  assert.equal(w.last().event, 'starhunt', 'until it is their world');
}
{
  // it is in flight, with nowhere known to meet it: none is called; those gathered wait, then go home
  const w = war();
  w.ai.index(null).get(9).fleet.leg = {};
  w.think();
  assert.equal(w.ai.goalEvents.length, 0);
  w.ai.index(null).get(9).fleet.leg = null;
  w.think();
  w.ai.index(null).get(9).fleet.leg = {};
  w.think();
  assert.equal(w.last().event, 'starhunt');
  w.starFleet.task = { kind: 'strike', target: 1 };
  w.ai.fightTools.attackers = () => 1000;
  w.think();
  assert.equal(w.last().event, 'starhunt', 'not against those odds');
  w.think(HUNT_MUSTER);
  assert.equal(w.last().target, 'too late');
  // the killer lost on the way
  const v = war();
  v.think();
  v.mine.delete(3);
  v.think();
  assert.equal(v.last().target, 'killer lost');
}
{
  // called home while a battle holds them: they stay on the task, and go when it lets them
  const w = war();
  w.think();
  w.think();
  const move = w.ai.moveFleet;
  w.ai.moveFleet = () => 0;
  w.starFleet.members.clear();
  w.think();
  assert.equal(w.side.fleets.get(1).task?.stage, 'home');
  w.ai.moveFleet = move;
  w.think();
  assert([...w.side.fleets.values()].every(f => !f.task));
  assert.deepEqual(w.where(), [0, 1, 0]);
}
{
  // decision 232: only from near it; farther off they stay at their work, with no wait once it comes nearer
  let away = HUNT_REACH + 1;
  const w = war({ far: p => (p === 2 ? away : 1) });
  w.side.fleets.get(1).task = { kind: 'attack' };
  w.think();
  assert.equal(w.ai.goalEvents.length, 0);
  assert.equal(w.side.fleets.get(1).task.kind, 'attack');
  away = HUNT_REACH;
  w.think();
  assert.equal(w.last().event, 'starhunt');
  away++;
  w.think();
  assert.equal(w.last().event, 'starhunt', 'it moved off while they gathered: they don’t follow');
  away--;
  w.think();
  assert.equal(w.last().event, 'starhunt-out');
  // the way home may be longer
  away = 1;
  w.starFleet.members.clear();
  w.think();
  assert.deepEqual(w.where(), [0, 1, 0]);
}
{
  // fleets with orders are called off them; one refitting or on guard is not
  const w = war({ starPower: 80 });
  w.side.fleets.get(1).task = { kind: 'attack' };
  w.side.fleets.get(2).task = { kind: 'refit' };
  w.think();
  assert.deepEqual([w.last().event, w.last().fleets], ['starhunt', 1]);
}
console.log('PASS: war starhunt');
