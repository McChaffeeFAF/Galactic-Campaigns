// Galactic War fork (GPL-3.0-or-later): what the page of a hosted battle says of the way out (public/js/game/war/leaveline.js) and the
// kills it counts (war/netkills.js), DESIGN.md §6 decision 391.
//   node tools/test-war-leaveline.mjs
import assert from 'node:assert/strict';
import { holdersOf, leaveState, leaveText, markerAt } from '../public/js/game/war/leaveline.js';
import { hearKill, noteHit, tellKill } from '../public/js/game/war/netkills.js';

const mine = { id: 1 },
  foe = { id: 2 },
  natives = { id: 3, mapSide: true },
  well = (id, team, active, more) => ({ id, player: { team }, abilities: [{ active, def: { kind: 'INTERDICT' } }], ...more }),
  w = { time: 10, retreat: { start: 0 }, units: [] },
  player = { team: mine },
  state = (L, more) => leaveState({ w, player, L, after: 30, ...more });
assert.equal(state(null), null);
// asked: allowed in 20 s, then nothing but the ships themselves keeps it waiting
assert.deepEqual(state({ W: null }), { s: 'wait', left: 20, by: [] });
w.time = 40;
assert.deepEqual(state({ W: null }), { s: 'wait', left: 0, by: [] });
// wells hold: every running one that isn't one's own, the map's own too, since the retreat rules count that as well
w.units = [well(9, foe, true), well(4, natives, true), well(5, foe, false), well(6, mine, true), well(7, foe, true, { dead: true })];
assert.deepEqual(
  holdersOf(w, mine).map(u => u.id),
  [9, 4]
);
assert.deepEqual(state(null), { s: 'held', asked: false, left: 0, by: [4, 9] });
const held = state({ W: null });
assert.equal(held.asked, true);
assert.equal(
  leaveText(held, { name: 'Immobilizer', m: 1200 }),
  'Retreat held: gravity well of Immobilizer, 1200 m (and 1 more). Destroy it to jump out'
);
assert.match(leaveText(state(null), null), /^You can’t retreat: gravity well of an enemy ship/);
// begun: seconds, at the pace the officers give it, whatever holds others by then
assert.deepEqual(state({ W: { left: 299 } }), { s: 'go', left: 10, by: [] });
assert.equal(state({ W: { left: 300 } }, { pace: 2 }).left, 5);
assert.equal(leaveText(state({ W: { left: 90 } })), 'Retreating: your fleet jumps in 3 s');
assert.equal(state({ W: { left: 0 } }).s, 'out');
// the marker: on the ship, or at the edge on its side, also when it is behind the camera
assert.deepEqual(markerAt({ x: 500, y: 300 }, 1000, 600), { x: 500, y: 300, off: false });
assert.deepEqual(markerAt({ x: 5000, y: 300 }, 1000, 600), { x: 954, y: 300, off: true });
assert.deepEqual(markerAt({ x: 5000, y: 300, behind: true }, 1000, 600), { x: 46, y: 300, off: true });

// kills: the host tells every page; the page counts them by its own rules, its own loss never
const sent = [],
  net = {
    game: { setup: { warBattle: true } },
    peers: new Set([1, 2]),
    session: { send: (peer, m) => sent.push([peer, m]) },
    mirror: { byW: new Map() }
  },
  me = { id: 101 },
  victim = { id: 102 },
  died = [],
  shooter = { me, lastBy: new Map(), died: u => died.push([u, shooter.lastBy.get(u)]) };
net.mirror.byW.set(11, me).set(12, victim);
const hull = { id: 12 };
noteHit(net, hull, { id: 7 });
noteHit(net, hull, { id: 11 });
noteHit(net, hull, undefined);
tellKill(net, hull);
assert.deepEqual(
  sent.map(([p, m]) => [p, m.t, m.b]),
  [
    [1, 12, 11],
    [2, 12, 11]
  ]
);
assert.equal(hearKill(net, shooter, { k: 'ss-hit' }), false);
assert.ok(hearKill(net, shooter, { k: 'war-kill', t: 12, b: 11 }));
assert.deepEqual(died, [[victim, me]]);
shooter.lastBy.set(victim, me);
hearKill(net, shooter, { k: 'war-kill', t: 12, b: 0 });
assert.deepEqual(died[1], [victim, undefined], 'nobody’s kill is not the player’s');
hearKill(net, shooter, { k: 'war-kill', t: 11, b: 12 });
hearKill(net, shooter, { k: 'war-kill', t: 99, b: 12 });
assert.equal(died.length, 2);
console.log('PASS: war leave line');
