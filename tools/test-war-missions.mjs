// Galactic War fork (GPL-3.0-or-later): missions for a side's commanders (public/js/game/war/ai/missions.js, decision 381), in a
// hosted war. Needs the game and Remake.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
const { bootWar, gamePath } = await import('../war/headless.mjs');
const mod = process.env.SWR_REMAKE || 'C:/Program Files (x86)/Steam/steamapps/workshop/content/32470/3372762649';
let installed = existsSync(mod);
try {
  gamePath();
} catch {
  installed = false;
}
if (!installed) {
  console.log('skipped: no game install or no Remake at', mod);
  process.exit(0);
}
const { WarSeats } = await import('../war/warseats.mjs');
const { createMissions, MISSIONS, missionWords, noteFight } = await import('../public/js/game/war/ai/missions.js');
const { refitCost } = await import('../public/js/game/war/commanderkit.js');
const war = await bootWar({ mod }),
  { game, galaxy: g } = war,
  { ai } = game,
  seats = new WarSeats(war, { on() {}, send() {}, admit() {}, kick() {}, admitted: new Set() });
const run = async n => {
  for (const end = g.time + n; g.time < end; ) await war.step();
};
await run(12);
assert.ok(![...ai.sides.values()].some(s => s.missions), 'none in a war nobody plays');
const sit = (id, faction, type) => {
  assert.ok(seats.order(id, { c: 'place', faction, type, name: id }), id);
  return game.seats.get(id);
};
const A = sit('ann', 'Empire', 'Victory_Destroyer'),
  B = sit('bob', 'Empire', 'Victory_Destroyer'),
  R = sit('rea', 'RebelAlliance', 'MC75_Cruiser_RA');
await run(12);
const side = ai.sides.get('EMPIRE'),
  s = side.missions,
  think = createMissions(ai), // (looked at by hand from here on: nothing else in the war moves)
  step = (n = 10) => ((ai.time += n), think({ side })),
  only = m => (s.list = [{ id: 99, who: {}, xp: 80, era: ai.era.level, ...m }]),
  has = () => s.list.some(m => m.id === 99),
  news = what => seats.events.filter(e => e.args[0] === 'warMission' && e.args[1] === what);

// two of the era's to begin with, out of the side's goals, told to its own players only
assert.deepEqual(s.list.map(m => m.kind).sort(), ['take', 'win']);
const take = s.list.find(m => m.kind === 'take'),
  world = g.planets[take.p];
assert.notEqual(world.owner, 'Empire');
assert.ok(
  g.links[world.index].some(l => g.planets[l.to].owner === 'Empire'),
  'beside its own'
);
assert.ok(news('new').length >= 2);
for (const e of news('new')) assert.ok(e.to.every(id => game.seats.get(id).faction === e.args[2].faction));
assert.equal(A.missions().length, 2);
assert.ok(!JSON.stringify(A.missions()).includes('who'));
for (const m of [...A.missions(), ...R.missions()]) assert.ok(missionWords(g, m).title);

// taking it pays who fought for it, and nobody else
const owner = world.owner,
  [xpA, xpB] = [A.state.xp || 0, B.state.xp || 0];
noteFight(g, A.state, world.index, true, [owner]);
step();
assert.equal(A.missions().find(m => m.kind === 'take').part, 1);
world.owner = 'Empire';
step();
assert.equal(A.state.xp - xpA, MISSIONS.xp.take);
assert.equal(B.state.xp || 0, xpB);
assert.deepEqual(news('done').at(-1).args[2].names, ['ann']);
assert.ok(
  s.list.every(m => m.p !== world.index),
  'on to the next'
);
// the computer took one alone: another, without a word
const done = news('done').length,
  next = s.list.find(m => m.kind === 'take');
if (next) {
  const was = g.planets[next.p].owner;
  g.planets[next.p].owner = 'Empire';
  step();
  assert.equal(news('done').length, done);
  assert.ok(!s.list.includes(next));
  g.planets[next.p].owner = was;
}
world.owner = owner;

// two commanders in one battle won one battle
only({ kind: 'win', need: 2, have: 0, foe: null });
g.time += 1;
for (const c of [A, B]) noteFight(g, c.state, 3, true, ['PIRATES']);
step();
assert.equal(s.list.find(m => m.id === 99).have, 1);
g.time += 1;
noteFight(g, A.state, 3, false, ['PIRATES']);
step();
assert.ok(has(), 'a lost one does not count');
g.time += 1;
noteFight(g, A.state, 3, true, ['PIRATES']);
step();
assert.ok(!has());
assert.equal(B.state.xp - xpB, 80, 'both had a part');

// a patrol counts the time spent there
const home = A.fleet().planet;
only({ kind: 'patrol', p: home, until: ai.time + 900, bonus: 'refit' });
B.fleet().planet = g.planets.find(p => p.owner === 'Empire' && p.index !== home).index;
const cost = refitCost(A.state, 'guns');
for (let i = 0; i < 13; i++) step();
assert.ok(!has());
assert.equal(A.state.freeRefits, 1);
assert.ok(!B.state.freeRefits);
assert.ok(cost > 0);
assert.equal(refitCost(A.state, 'guns'), 0, 'the next grade is free');
A.state.refits = { guns: 3 };
assert.ok(refitCost(A.state, 'guns') > 0, 'but no high one');
A.state.refits = {};

// a courier: there first, then here
const other = B.fleet().planet;
only({ kind: 'courier', p: home, from: other, until: ai.time + 900, bonus: 'swift' });
step();
assert.ok(has(), 'being at the end of it is not enough');
A.fleet().planet = other;
step();
A.fleet().planet = home;
step();
assert.ok(!has());
assert.ok(A.state.swift > g.time);
// both stops made between two looks count (three players went unpaid on 2026-12-26), in the right order only
A.state.swift = 0;
only({ kind: 'courier', p: home, from: other, until: ai.time + 900, bonus: 'swift' });
A.fleet().planet = home;
game.battles.arrive(A.fleet(), home);
game.battles.arrive(A.fleet(), other);
A.fleet().leg = { to: 0 };
step();
assert.ok(has(), 'the wrong way round');
delete A.fleet().leg;
only({ kind: 'courier', p: home, from: other, until: ai.time + 900, bonus: 'swift' });
for (const p of [other, home, take.p]) game.battles.arrive(A.fleet(), p);
A.fleet().planet = take.p;
step();
assert.ok(!has(), 'there and away again');
assert.ok(A.state.swift > g.time);
assert.ok(!A.state.calls);
A.fleet().planet = home;

// a ship for the fleet
const ships = A.state.nids.length;
only({ kind: 'raid', p: g.planets.find(p => p.owner === 'RebelAlliance').index, until: ai.time + 900, bonus: 'escort' });
noteFight(g, A.state, s.list[0].p, true, ['RebelAlliance']);
step();
assert.equal(A.state.nids.length, ships + 1);
assert.ok(A.population() <= A.popCap());

// a hunt, whoever it is after
only({ kind: 'hunt', p: home, target: R.state.flagshipNid, name: 'Commander rea', until: ai.time + 900 });
step();
assert.ok(has());
const at = s.list.find(m => m.id === 99).p;
for (const f of g.fleets) for (const u of f.units) if (u.nid === R.state.flagshipNid) u.dead = true;
noteFight(g, A.state, at, true, ['RebelAlliance']);
step();
assert.ok(!has());
assert.equal(news('done').at(-1).args[2].name, 'Commander rea');

// time runs out; and the random ones do come, with something besides experience
only({ kind: 'patrol', p: other, until: ai.time + 5, bonus: 'refit' });
B.fleet().planet = home;
step();
assert.ok(!has());
assert.ok(news('late').length);
const kinds = new Set();
for (let i = 0; i < 40; i++) {
  s.next = 0;
  s.list = [];
  step();
  const m = s.list.find(m => m.until && m.bonus);
  assert.ok(m, 'there is always something to do');
  assert.ok(missionWords(g, m).text);
  assert.notEqual(m.p, g.warSealed);
  kinds.add(m.kind);
}
assert.ok(kinds.size >= 3, [...kinds].join());
// saved and loaded
const saved = JSON.parse(JSON.stringify(ai.snapshot()));
side.missions = undefined;
ai.restore(saved);
assert.ok(ai.sides.get('EMPIRE').missions.list.length >= 1);
console.log('ok: missions out of the era’s goals, and random ones:', [...kinds].join(', '));
