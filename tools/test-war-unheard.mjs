// Galactic War fork (GPL-3.0-or-later): a battle none of its players receives stands still (war/unheard.mjs, decision 447). No game data.
import assert from 'node:assert/strict';
import { MOST, QUIET, Unheard } from '../war/unheard.mjs';

const connections = new Map([
    [1, { sequence: 9, acknowledged: 8 }],
    [2, { sequence: 9, acknowledged: 8 }]
  ]),
  [a, b] = connections.values();
let peers = [1, 2];
const u = new Unheard(connections, () => peers);
const hear = c => (c.acknowledged = c.sequence++);
let now = 1000;
const pass = (ms, ...who) => {
  let held = 0;
  for (const end = now + ms; now < end; now += 100) {
    who.forEach(hear);
    if (u.holds(now)) held += 100;
  }
  return held;
};
assert.equal(pass(10000, a, b), 0, 'all hear it');
assert.equal(pass(10000, a), 0, "one player's bad line holds nobody");
assert.equal(pass(5000, b), 0, 'nor the other one');
pass(500, a, b);
assert.equal(pass(QUIET), 0);
assert.ok(pass(2000) >= 1900, 'nobody hears it: it waits');
assert.equal(pass(1000, a), 0, 'and goes on with the first who does');
assert.ok(pass(MOST + 20000) <= MOST + 100, 'never for ever');
let all = 0;
for (let i = 0; i < 20; i++)
  all += pass(500, a) + pass(20000); // 410 s in all
assert.ok(all < 90000, `a page that answers now and then can't freeze it: ${all}`);
assert.equal(pass(MOST * 10, a, b), 0);
assert.ok(pass(QUIET + 5000) >= 4000, 'after a good while it waits again');
assert.equal(pass(1000, a, b), 0);
// a page that is loading, or nobody at all
connections.set(3, { sequence: 4, acknowledged: 0 });
peers = [3];
assert.equal(pass(10000), 0);
peers = [];
assert.equal(pass(10000), 0);
console.log('PASS: a battle none of its players receives waits');
