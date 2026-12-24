// Galactic War fork (GPL-3.0-or-later): pazaak's rules, opponent and money (war/pazaak.js, decision 228).
import assert from 'node:assert/strict';
import * as P from '../public/js/game/war/pazaak.js';

const seeded = seed => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
/** A set laid out by hand. */
const laid = (mine, theirs, more = {}) =>
  Object.assign(P.newMatch(seeded(1)), { table: [mine, theirs], turn: 0, played: false, stood: [false, false], ...more });

{
  let m = laid([10, 9], [10, 8], { stood: [false, true] });
  P.endTurn(m, true);
  assert.deepEqual([m.result, m.sets], [0, [1, 0]], '19 beats 18');
  m = laid([10, 8], [10, 9], { stood: [false, true] });
  P.endTurn(m, true);
  assert.equal(m.result, 1);
  m = laid([10, 8], [9, 9], { stood: [false, true] });
  P.endTurn(m, true);
  assert.deepEqual([m.result, m.sets], [-1, [0, 0]], 'a tie counts for nobody');
  m = laid([10, 9, 3], [2]);
  P.endTurn(m);
  assert.equal(m.result, 1, 'over 20 loses');
  m = laid([10, 9, 3], [2], { hands: [[{ n: 2, kind: '±' }], []] });
  assert(P.playCard(m, 0, true) && P.total(m, 0) === 20 && m.hands[0].length === 0);
  assert.equal(P.playCard(m, 0), false, 'one side card a turn');
  P.endTurn(m);
  assert(m.stood[0] && m.turn === 1, '20 stands by itself');
  m = laid([1, 1, 1, 1, 2, 2, 2, 2, 3], [10]);
  P.endTurn(m);
  assert.equal(m.result, 0, 'nine cards without going over');
  m = laid([5], [10, 8], { stood: [false, true] });
  P.endTurn(m);
  assert(m.turn === 0 && m.table[0].length === 2, 'the other side stood: draw again');
  m = laid([10, 10], [5], { sets: [2, 2], stood: [false, false] });
  m.stood[1] = true;
  P.endTurn(m);
  assert.equal(m.winner, 0, 'three sets win the match');
  console.log('ok   pazaak: the rules');
}
{
  // whole matches always end, by legal play, and the house is worth playing against
  const run = (seed, mine) => {
    const m = P.newMatch(seeded(seed));
    for (let i = 0; m.winner === null; i++) {
      assert(i < 5000, 'a match ends');
      if (m.result !== null) P.newSet(m);
      const mv = m.turn ? P.houseMove(m) : mine(m);
      if (mv.card >= 0) assert(P.playCard(m, mv.card, mv.minus));
      P.endTurn(m, mv.stand);
    }
    return m.winner;
  };
  const rate = (mine, n = 6000) => {
    let won = 0;
    for (let i = 0; i < n; i++) won += run(i, mine) === 0;
    return won / n;
  };
  const even = rate(P.houseMove),
    simple = rate(m => ({ card: -1, stand: P.total(m, 0) >= 17 }));
  console.log(
    `     won against the house: its own play ${(even * 100).toFixed(1)}%, never using a side card ${(simple * 100).toFixed(1)}%`
  );
  assert(Math.abs(even - 0.5) < 0.03, 'neither seat has the edge');
  assert(simple < 0.35, 'side cards matter');
  console.log('ok   pazaak: whole matches');
}
{
  const s = { credits: 60000 },
    { purse, refill, cut } = P.TABLE;
  assert.equal(P.maxStake(s, 0), purse, 'no more than the house could pay');
  assert.equal(P.stake(s, purse + 1, 0), false);
  assert.equal(P.stake(s, 0, 0) || P.stake(s, -5, 0), false);
  assert(P.stake(s, 10000, 0));
  assert.equal(s.credits, 50000, 'on the table: leaving now loses it');
  assert.equal(P.payOut(s, 10000, 0), 10000 * (1 - cut));
  assert.deepEqual([s.credits, s.pazaak.won, s.pazaak.lost, s.pazaak.net], [69500, 1, 0, 9500]);
  assert.equal(P.account(s, 0).purse, purse - 9500);
  assert.equal(P.account(s, refill / 10).purse, purse - 4500, 'the purse fills up with time');
  assert.equal(P.account(s, refill).purse, purse, 'and no further');
  P.stake(s, 40000, refill);
  assert.equal(s.pazaak.purse, purse + 40000, 'what they lose can be won back');
  assert.equal(P.account(s, refill * 9).purse, purse + 40000);
  assert.equal(P.maxStake({ credits: 0 }, 0), 0);
  assert.equal(typeof P.reputation(s.pazaak), 'string');
  assert.deepEqual(JSON.parse(JSON.stringify(s)), s, 'saves');
  console.log('ok   pazaak: the money');
}
console.log('PASS: war pazaak');
