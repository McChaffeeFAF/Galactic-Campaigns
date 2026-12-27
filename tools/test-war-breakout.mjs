// Galactic War fork (GPL-3.0-or-later): a Death Star that is shut in (public/js/game/war/ai/breakout.js, decision 384), with a stand-in
// galaxy. No game data.
import assert from 'node:assert/strict';
import { BREAKOUT, createBreakout, wayOut } from '../public/js/game/war/ai/breakout.js';
import { setDiplomacy } from '../public/js/game/galacticrelation.js';

const sides = ['EMPIRE', 'REBELALLIANCE', 'MANDALORIANS'];
setDiplomacy(Object.fromEntries(sides.flatMap(a => sides.filter(b => b !== a).map(b => [a + '|' + b, 1]))));

// 0 the star; 1 - 2 the short way and 3 - 4 - 5 the long one to the Empire's space 6 - 7 - 8; 9 a lone world of the Empire's beside 0's
// neighbour 3
const LANES = [[0, 1], [1, 2], [2, 6], [0, 3], [3, 4], [4, 5], [5, 7], [6, 7], [7, 8], [3, 9]]; // prettier-ignore
const OWNERS = ['Empire', 'Mandalorians', 'RebelAlliance', 'Mandalorians', 'Mandalorians', 'RebelAlliance', 'Empire', 'Empire', 'Empire', 'Empire']; // prettier-ignore
const planets = OWNERS.map((owner, index) => ({ index, name: 'P' + index, owner, station: {}, spaceLevel: 1, orbitalStructures: [] })),
  links = planets.map(() => []);
for (const [a, b] of LANES) links[a].push({ to: b, cost: 1 }), links[b].push({ to: a, cost: 1 });
const g = { planets, links, fleets: [], players: [], time: 0 };

assert.deepEqual(wayOut(g, 'Empire', 0), [1, 2], 'the shortest way to its own space, and not to a lone world');
assert.deepEqual(
  wayOut(g, 'Empire', 0, p => (p === 1 ? 4 * BREAKOUT.power : 0)),
  [3, 4, 5],
  'round a strong defence'
);
assert.equal(wayOut(g, 'Empire', 6), null, 'one that isn’t shut in needs none');

const star = { kind: 'superweapon', shutIn: 0, task: null },
  side = { faction: 'Empire', fleets: new Map([[1, star]]) },
  rebels = { faction: 'RebelAlliance', fleets: new Map() },
  there = new Map(),
  ai = {
    g,
    time: 0,
    goalBonus: () => 1,
    goalWorlds: () => ({ label: 'another', worlds: [5], way: new Set() }),
    fleetsOf: (s, kind) => [...s.fleets.values()].filter(f => f.kind === kind),
    fightTools: { defence: p => (p === 1 ? 100 : 1000), view: () => ({ at: there }) }
  };
createBreakout(ai);
assert.deepEqual([1, 2, 3].map(p => ai.goalBonus(side, p)), [1 + BREAKOUT.pull, 1 + BREAKOUT.pull, 1]); // prettier-ignore
assert.deepEqual([ai.breakoutOdds(side, 1), ai.breakoutOdds(side, 3)], [BREAKOUT.odds, 0]);
assert.deepEqual(ai.goalWorlds(side).worlds, [1, 2], 'its commanders are sent there');
assert.equal(ai.goalBonus(rebels, 1), 1, 'nobody else is');
assert.equal(ai.goalWorlds(rebels).label, 'another');

// it goes where it can win: alone nowhere, and with a main fleet at the first world there
const dist = new Map([[0, 0], [1, 1], [3, 1]]), // prettier-ignore
  chance = (a, b) => a / (a + b);
assert.equal(ai.breakoutTarget(side, 50, dist, chance, 0.65), null);
there.set(1, new Map([['Empire', 200]]));
assert.equal(ai.breakoutTarget(side, 50, dist, chance, 0.65).p, 1);

// out again, or on its way: the goals are what they were
delete star.shutIn;
assert.equal(ai.goalBonus(side, 1), 1);
assert.equal(ai.goalWorlds(side).label, 'another');
console.log('ok: a Death Star that is shut in is broken out');
