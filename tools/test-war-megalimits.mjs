// Galactic War fork (GPL-3.0-or-later): a faction's places for mega ships, its players' and the computer's together, and at most half
// of its players with one (war/megalimits.js, DESIGN.md decision 392).
import assert from 'node:assert/strict';
import { MEGA_PLACES, computerShare, megaBlock, megaCensus, megaLine, megaPlace, megaPlayers } from '../public/js/game/war/megalimits.js';

const T = (name, hero = false, cats = ['DREADNOUGHT']) => ({
  name,
  categories: () => new Set(cats),
  bool: k => hero && k === 'Is_Named_Hero',
  list: () => [],
  num: () => 0
});
const EXEC = T('Executor_Star_Dreadnought'),
  PRAETOR = T('Praetor_Battlecruiser_E'),
  VENGEANCE = T('War_Vengeance_Dreadnaught_E'),
  ISD = T('Star_Destroyer', false, ['CAPITAL']),
  PIETT = T('Piett_Executor', true);

assert.deepEqual(Object.fromEntries(MEGA_PLACES.map(p => [p.name, p.most])), {
  Executor: 1,
  Viscount: 1,
  Expanse: 1,
  Consortium: 1,
  Vengeance: 1,
  Subjugator: 1,
  Praetor: 2,
  'Mandator II': 2,
  Assertor: 2
});
for (const [n, place] of [
  ['Mandator_II_TR', 'Mandator II'],
  ['Subjugator_CIS', 'Subjugator'],
  ['Subjugator_Zann_CU', 'Subjugator'],
  ['Assertor_Super_Star_Destroyer', 'Assertor'],
  ['War_Vengeance_Dreadnaught_CU', 'Vengeance']
])
  assert.equal(megaPlace(T(n))?.name, place);
for (const t of [ISD, T('War_Viscount_Hunter'), T('Eclipse_Star_Dreadnought')]) assert.equal(megaPlace(t), null, t.name);
assert.equal(megaPlace(T('Executor_Star_Dreadnought', true)), null, "a hero's own ship takes no place");
assert.deepEqual([0, 1, 2, 3, 4, 5, 6].map(megaPlayers), [0, 1, 1, 2, 2, 3, 3], 'half, rounded up');

const seat = (id, nids, faction = 'Empire') => [id, { id, name: id.toUpperCase(), faction, flagship: 'x', nids }],
  ship = (nid, type, more = {}) => ({ nid, type, ...more });
const g = {
  warSeats: Object.fromEntries([
    seat('a', [1, 2]),
    seat('b', [3]),
    seat('c', [4]),
    seat('r', [9], 'RebelAlliance'),
    ['new', { id: 'new', faction: 'Empire' }]
  ]),
  fleets: [
    {
      owner: 'Empire',
      units: [ship(1, PRAETOR), ship(2, ISD), ship(3, ISD), ship(4, ISD), ship(5, VENGEANCE), ship(6, PIETT), ship(7, EXEC, { dead: true })]
    },
    { owner: 'RebelAlliance', units: [ship(9, T('Praetor_Battlecruiser_R'))] }
  ],
  planets: [{ production: { space: [] } }]
};
const now = () => megaCensus(g, 'Empire');
assert.equal(now().players, 3, 'who has not begun is not counted');
assert.equal(now().most, 2);
assert.deepEqual(now().holders, ['a']);
assert.deepEqual(now().places, { Praetor: { held: 1, by: ['A'] }, Vengeance: { held: 1, by: ['the computer'] } });

assert.equal(megaBlock(now(), 'b', PRAETOR), null, 'the second of two Praetors');
assert.equal(megaBlock(now(), 'b', EXEC), null, 'Piett and a lost ship leave the place free');
assert.match(megaBlock(now(), 'b', VENGEANCE), /one Vengeance: the computer/, 'the computer has it');
assert.equal(megaBlock(now(), 'b', ISD), null);

// decision 410: the computer may build what the players can't
{
  const hulls = [
      'Executor_Star_Dreadnought',
      'War_Vengeance_Dreadnaught_E',
      'Praetor_Battlecruiser_E',
      'Mandator_II_E',
      'Assertor_Super_Star_Destroyer'
    ].map(n => T(n)),
    share = (n, more = {}) => {
      const seats = Object.fromEntries(Array.from({ length: n }, (_, i) => seat('p' + i, [100 + i])));
      return computerShare({ warSeats: seats, fleets: [], planets: [], ...more }, 'Empire', hulls);
    };
  assert.equal(share(0), null, 'without players: as before');
  assert.deepEqual(
    [1, 4, 8, 12, 16].map(n => share(n).limit),
    [7, 6, 4, 2, 2],
    'of eight places, never fewer than two'
  );
  assert.equal(share(4).led, false);
  assert.equal(share(4, { fleets: [{ owner: 'Empire', units: [ship(101, EXEC)] }] }).led, true, 'a player flies the Executor');
  assert.equal(share(4, { fleets: [{ owner: 'Empire', units: [ship(5, EXEC)] }] }).led, false, "the computer's own is counted already");
  assert.equal(
    share(4, { planets: [{ production: { space: [{ owner: 'Empire', type: EXEC, commander: true }] } }] }).led,
    true,
    'or has it on order'
  );
}

// an order takes its place, and counts for its commander
g.planets[0].production.space.push({ owner: 'Empire', type: EXEC, commander: true, lane: 'commander:b' });
assert.deepEqual(now().holders, ['a', 'b']);
assert.match(megaBlock(now(), 'c', EXEC), /one Executor: B \(on order\)/);
assert.match(megaBlock(now(), 'c', PRAETOR), /Half of your side's players/, 'two of three have one');
assert.equal(megaBlock(now(), 'a', T('Mandator_II_E'), PRAETOR), null, 'who has one may trade her for another');
assert.equal(megaBlock(now(), 'a', T('Praetor_Battlecruiser_E'), PRAETOR), null, 'her own place comes free');
assert.match(
  megaLine(now(), [EXEC, PRAETOR, VENGEANCE, ISD]),
  /Executor 1 of 1 \(B \(on order\)\), Vengeance 1 of 1 \(the computer\), Praetor 1 of 2 \(A\)\. Players with one: 2 of 2/
);
g.fleets[0].units[0].dead = true;
assert.deepEqual(now().holders, ['b'], 'free again once she is lost');

// alone in the war
const solo = {
  warSandbox: { commander: { faction: 'Empire', flagship: 'x', nids: [1] } },
  fleets: [{ owner: 'Empire', units: [ship(1, ISD)] }],
  planets: g.planets.map(() => ({ production: { space: [] } }))
};
assert.equal(megaBlock(megaCensus(solo, 'Empire'), undefined, EXEC), null, 'one player alone may have one');
solo.fleets[0].units[0].type = EXEC;
assert.deepEqual(megaCensus(solo, 'Empire').places.Executor, { held: 1, by: ['you'] });
assert.equal(megaBlock(megaCensus(solo, 'Empire'), undefined, PRAETOR, EXEC), null);
console.log("PASS: mega ship limits: a faction's places shared by players and computer, half of its players, heroes apart");
