// Galactic War fork (GPL-3.0-or-later): the Rebels' superweapon hunter (war/ai/hunter.js, decision 201), with stand-ins
// for the engine.
//
//   node tools/test-war-hunter.mjs
import assert from 'node:assert/strict';
import { createHunter, preyWorlds, preyWorth, HUNTER_WAIT } from '../public/js/game/war/ai/hunter.js';
import { HUNTER, isHunter } from '../public/js/game/war/heroshipdata.js';
import { isSuperweapon, isMega } from '../public/js/game/war/ai/megaships.js';
import { passiveHit } from '../public/js/game/war/passives.js';
import { specialCombatant } from '../public/js/game/galacticautoresolve.js';

const type = (name, cats = [], nums = {}) => ({
  name,
  categories: () => new Set(cats),
  ownCategories: () => new Set(cats),
  num: (k, d) => nums[k] ?? d,
  list: () => [],
  bool: () => false,
  sub: () => []
});
const ship = type(HUNTER.type, ['DREADNOUGHT'], { Population_Value: 100 }),
  star = type('Death_Star_II', ['SUPER']),
  executor = type('Executor_Star_Dreadnought', ['DREADNOUGHT']),
  frigate = type('Nebulon_B_Frigate', ['FRIGATE'], { Population_Value: 80 });

// what it is: never fleet filler or a commander's to buy, a superweapon killer though it is no squadron
assert.ok(isSuperweapon(ship) && !isMega(ship) && isHunter(HUNTER.type));
assert.equal(specialCombatant({ original: ship }).killer, true, 'autoresolve lets it kill a Death Star');
assert.equal(specialCombatant({ original: executor }).killer, false);
assert.equal(passiveHit(executor, ship, null), HUNTER.prey);
assert.equal(passiveHit(star, ship, null), HUNTER.prey);
assert.equal(passiveHit(frigate, ship, null), 1, 'only against superweapons and mega ships');
assert.equal(passiveHit(ship, executor, null), HUNTER.guard);

// what it hunts
assert.deepEqual([star, type('War_Palpatine_Eclipse_II', ['DREADNOUGHT']), executor, frigate].map(preyWorth), [3, 3, 1, 0]);
const planet = (index, owner) => ({ index, name: `P${index}`, owner, spaceLevel: 1, production: { space: [] } });
const planets = [planet(0, 'RebelAlliance'), planet(1, 'RebelAlliance'), planet(2, 'Empire'), planet(3, 'Empire')];
const g = { planets, fleets: [] };
const foe = (a, b) => a !== b,
  unseen = () => false;
g.fleets = [
  { owner: 'Empire', planet: 2, leg: null, units: [{ type: executor }] },
  { owner: 'Empire', planet: 3, leg: null, units: [{ type: star }, { type: executor }] },
  { owner: 'Empire', planet: 1, leg: {}, units: [{ type: star }] },
  { owner: 'RebelAlliance', planet: 0, leg: null, units: [{ type: ship }] }
];
planets[1].warDoomed = 'Empire';
assert.deepEqual(
  [...preyWorlds(g, 'RebelAlliance', { foe, unseen })],
  [
    [2, 1],
    [3, 3],
    [1, 4]
  ],
  'parked superweapons and mega ships, and its own world a Death Star is coming for'
);
delete planets[1].warDoomed;

// saved for, ordered once, launched, sent, called home, and lost for good
const side = { faction: 'RebelAlliance', fleets: new Map() },
  player = { credits: 100000 },
  events = [],
  said = [],
  moves = [];
let limit = false,
  prey = new Map(),
  power = 100,
  blocked = null;
const at = new Map();
const ai = {
  g,
  time: 0,
  goalEvents: events,
  game: { warHunter: p => said.push(p ? p.name : 'lost') },
  prepareSite: () => blocked,
  fleetsOf: (s, kind) => [...s.fleets.values()].filter(f => f.kind === kind),
  newFleet(s, kind, home, extra) {
    const f = { id: 1, kind, home, members: new Set(), ...extra };
    s.fleets.set(1, f);
    return f;
  },
  moveFleet(s, f, to) {
    moves.push(to);
    at.get(7).fleet.planet = to;
    return 1;
  },
  fightTools: { fleetPower: () => 100, attackers: () => 0, defence: () => power, stationPower: () => 0 }
};
const think = createHunter(ai, {
  type: () => ship,
  typeBlocked: () => limit,
  cost: () => 500000,
  queue: (_, p, f, t) => {
    const job = { type: t, owner: f, cost: 500000 };
    planets[p].production.space.push(job);
    return job;
  },
  reach: () =>
    new Map([
      [0, 0],
      [1, 1],
      [2, 1],
      [3, 2]
    ]),
  worlds: () => prey
});
const reserve = () => ai.hunterReserve(side, player, { unpaid: 0 }, planets[0], 0);
assert.equal(ai.hunterReserve({ faction: 'Empire', fleets: new Map() }, player, { unpaid: 0 }, planets[0], 0), 0, 'the Rebels alone');
assert.equal(reserve(), 500000, 'it saves');
player.credits = 600000;
blocked = 'a shipyard first';
assert.equal(reserve(), 500000);
assert.equal(planets[0].production.space.length, 0);
blocked = null;
assert.equal(reserve(), 0);
assert.equal(reserve(), 0);
assert.equal(planets[0].production.space.length, 1, 'ordered once');
const fleet = side.fleets.get(1);
think({ side, at });
assert.ok(side.fleets.has(1), 'its fleet waits for it');

planets[0].production.space = [];
at.set(7, { record: { type: ship }, fleet: { planet: 0, leg: null } });
fleet.members.add(7);
prey = new Map([
  [2, 1],
  [3, 3]
]);
think({ side, at });
assert.deepEqual(said, ['P0'], 'everyone hears of it');
assert.equal(moves.length, 0, 'it waits for an escort');
ai.time = HUNTER_WAIT + 1;
power = 1000;
think({ side, at });
assert.equal(moves.length, 0, 'not against such odds');
power = 10;
think({ side, at });
assert.deepEqual(moves, [3], 'the superweapon before the nearer mega ship');
assert.equal(fleet.task.kind, 'hunt');
think({ side, at });
assert.equal(fleet.task.target, 3, 'it stays while its prey is there');
prey = new Map();
think({ side, at });
assert.equal(fleet.task, null, 'then it is free to go home');
at.clear();
limit = true; // the engine's lifetime limit: one was built
think({ side, at });
assert.equal(side.fleets.size, 0);
assert.deepEqual(said, ['P0', 'lost']);
assert.equal(reserve(), 0, 'never another');
console.log('PASS: war hunter: a superweapon killer, saved for and built once, hunts superweapons first, lost for good');
