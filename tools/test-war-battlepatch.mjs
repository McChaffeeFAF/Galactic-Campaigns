// Galactic War fork (GPL-3.0-or-later): small battle updates (war/battlepatch.js, DESIGN.md §6 decision 321).
// A made-up battle runs through upstream's own stream from a host with the codec to two pages, one of which misses updates.
// Checks: both hold exactly the host's rounded picture after every update; no number is further off than a step; what was more than
// nothing stays more than nothing; the updates are much smaller than upstream's; and a broken one is refused, not half applied.
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { BattlefrontStream } from '../public/js/game/battlefrontstream.js';
import { tacticalChanges } from '../public/js/game/spacepatch.js';
import { packTable, tidy, tidyEvent, unpackTable, warChanges, warCodec, warPatched } from '../public/js/game/war/battlepatch.js';
import { ABILITY, POINT, SHOT, UNIT } from '../public/js/game/spacerecord.js';

let seed = 5;
const rnd = (a = 0, b = 1) => a + (b - a) * ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);

// ---- a battle of 160 ships that turn, are hit, die and arrive, and shots that fly straight, turn and end ----
let nextId = 1,
  time = 0,
  ships = [],
  shots = [];
const looks = [
  { def: 'Red', speed: 90, width: 2, missile: false },
  { def: 'Green', speed: 60, width: 3, missile: false, fuse: 2 }
];
const ship = () => ({
  id: nextId++,
  x: rnd(-2e4, 2e4),
  y: rnd(-2e4, 2e4),
  h: rnd(-3, 3),
  health: 1,
  shield: 1,
  speed: rnd(0, 9),
  t: rnd(0, 60)
});
const step = () => {
  time += 1 / 15;
  if (rnd() < 0.3) ships.splice(Math.floor(rnd(0, ships.length)), 1);
  if (rnd() < 0.3) ships.push(ship());
  for (const s of ships) {
    s.h += rnd(-0.02, 0.02);
    s.x += Math.cos(s.h) * s.speed;
    s.y += Math.sin(s.h) * s.speed;
    s.t = Math.max(0, s.t - 1 / 15);
    if (rnd() < 0.2) s.health = rnd() < 0.05 ? 1e-7 : Math.max(0, s.health - 0.01);
  }
  shots = shots.filter(s => (s.age += 1 / 15) < 4);
  for (const s of shots) {
    if (s.turns) s.vx += rnd(-5, 5);
    for (const k of ['x', 'y', 'z']) s[k] += s['v' + k] / 15;
  }
  for (let i = 0; i < 15; i++)
    shots.push({
      id: nextId++,
      x: rnd(-9e3, 9e3),
      y: rnd(-9e3, 9e3),
      z: 0,
      vx: rnd(-90, 90),
      vy: rnd(-90, 90),
      vz: rnd(-9, 9),
      age: 0,
      turns: i < 2
    });
};
const f = Math.fround;
const picture = () => ({
  ids: [],
  units: ships.flatMap(s => [
    s.id,
    0,
    f(s.x),
    f(s.y),
    0,
    f(s.h),
    0,
    0,
    f(s.health),
    f(s.shield),
    f(s.speed),
    0,
    0,
    3,
    -1,
    s.id % 2 ? null : f(s.h)
  ]),
  shots: shots.flatMap(s => [s.id, f(s.x), f(s.y), f(s.z), f(s.vx), f(s.vy), f(s.vz), f(s.age), 0]),
  points: ships.flatMap(s => [0, 1, 2].flatMap(k => [s.id, k, 1, -1, f(s.health), f(k ? 0 : s.h), 0])),
  abilities: ships.flatMap(s => [s.id, 0, 0, 0, f(s.t)]),
  fresh: shots.map(s => ({ id: s.id, ...looks[s.id % 2], from: 7 })),
  props: ships.map(s => [s.id, 1, s.health < 0.9 ? 12.5 : -100]),
  spawns: ships.map(s => ({ wid: s.id, type: 'Ship' })),
  state: [time]
});
for (let i = 0; i < 160; i++) ships.push(ship());
for (let i = 0; i < 60; i++) step();

// ---- through the stream ----
const packets = [];
const host = new BattlefrontStream(
  {
    role: 'host',
    session: { on() {}, send: (peer, message) => packets.push([peer, message]) },
    peers: new Set([1, 2]),
    game: { speed: 1 }
  },
  { available: () => true, capture: picture }
);
host.stream.codec = warCodec;
const heard = [[], []];
const guests = [1, 2].map(
  peer =>
    new BattlefrontStream(
      { role: 'client', game: {}, peers: new Set(), session: { on() {}, send: (_, message) => host.receive(peer, message) } },
      { apply: (_, events) => heard[peer - 1].push(...events) }
    )
);
const UNITS = { units: UNIT, shots: SHOT, points: POINT, abilities: ABILITY };
let small = 0,
  old = 0,
  missed = 0,
  before = null;
try {
  for (const peer of [1, 2]) host.connect(peer);
  for (let n = 0; n < 90; n++) {
    step();
    host.stream.next = 0;
    host.publish([['fx', 'hit', [n, 1 / 3, [2 / 3, null, 'x']]]]);
    while ([...host.stream.publisher.connections.values()].some(c => c.sending)) await new Promise(r => setImmediate(r));
    // the second page's line is slow: what it was sent comes only every fifth time
    const late = n % 5 !== 4;
    for (const p of packets.splice(0)) {
      if (p[0] === 2 && late) {
        missed++;
        packets.push(p);
      } else guests[p[0] - 1].receive(0, p[1]);
    }
    await Promise.all(guests.map(g => g.stream.subscriber.queue));
    const now = JSON.parse(JSON.stringify(tidy(picture())));
    assert.deepEqual(guests[0].stream.subscriber.state.common.snapshot, now, `update ${n}`);
    if (!late) assert.ok(guests[1].stream.subscriber.state);
    if (before) {
      const c = (s, tick) => ({ tick, snapshot: s });
      small += gzipSync(JSON.stringify(warChanges(c(before.now, 1), c(now, 2)))).length;
      old += gzipSync(JSON.stringify(tacticalChanges(c(before.raw, 1), c(picture(), 2)))).length;
    }
    before = { now, raw: picture() };
  }
  assert.ok(missed > 50);
  // the slow page catches up to the same picture
  for (let n = 0; n < 4; n++) {
    for (const p of packets.splice(0)) guests[p[0] - 1].receive(0, p[1]);
    await Promise.all(guests.map(g => g.stream.subscriber.queue));
    host.stream.next = 0;
    host.publish([]);
    while ([...host.stream.publisher.connections.values()].some(c => c.sending)) await new Promise(r => setImmediate(r));
  }
  for (const p of packets.splice(0)) guests[p[0] - 1].receive(0, p[1]);
  await Promise.all(guests.map(g => g.stream.subscriber.queue));
  assert.deepEqual(guests[1].stream.subscriber.state.common.snapshot, JSON.parse(JSON.stringify(tidy(picture()))));
  for (const list of heard)
    assert.deepEqual(
      list.map(e => e[2][0]),
      Array.from({ length: 90 }, (_, i) => i),
      'every effect once, in order'
    );
  assert.deepEqual(heard[0][0][2].slice(1), [0.333, [0.667, null, 'x']]);
} finally {
  host.close();
  for (const g of guests) g.close();
}
assert.ok(small * 5 < old, `${small} against ${old} bytes`);
console.log(`ok   both pages hold the host's picture exactly; ${Math.round(old / 89)} -> ${Math.round(small / 89)} bytes an update`);

// ---- how far off a number may be ----
const raw = picture(),
  near = tidy(raw);
for (const [name, width] of Object.entries(UNITS))
  raw[name].forEach((v, i) => {
    const got = near[name][i];
    if (v === null) return assert.equal(got, null);
    assert.ok(Math.abs(got - v) <= 1 / 30, `${name} ${i % width}: ${v} became ${got}`);
    if (i % width === 0) assert.equal(got, v);
  });
{
  const row = [5, 0, 0, 0, 0, 0, 0, 0, 1e-9, 0, 0, 0, 0, 0, -1, NaN],
    [r] = [tidy({ units: row }).units];
  assert.ok(r[8] > 0, 'a ship with a breath of life is not shown dead');
  assert.equal(r[9], 0);
  assert.equal(r[15], null);
}
assert.deepEqual(tidyEvent(['hit', 1.23456, 7, null]), ['hit', 1.235, 7, null]);
console.log('ok   what is rounded stays within a step, and more than nothing stays so');

// ---- extremes and broken updates ----
{
  const row = (id, v) => [id, v, -v, 0, 0, 0, 0, 0, 1],
    a = tidy({ shots: [...row(2 ** 23, 4e4), ...row(3, -4e4), ...row(9, 0)] }).shots,
    b = tidy({ shots: [...row(9, 1), ...row(3, 4e4), ...row(11, 12.5)] }).shots; // (one gone, two changed places, one new)
  assert.deepEqual(unpackTable('shots', a, packTable('shots', a, b)), b);
  assert.deepEqual(unpackTable('shots', b, packTable('shots', b, [])), []);
  assert.equal(packTable('shots', a, a.slice()), null);
  const text = packTable('shots', a, b);
  for (const bad of [text.slice(0, -1), '', '\u0001' + text, 'oooooooooo']) assert.throws(() => unpackTable('shots', a, bad));
  assert.throws(() => unpackTable('shots', [], text), /not there/);
  const c = (s, tick) => ({ tick, snapshot: s });
  // numbers too large to add up exactly are no value, on both ends
  assert.equal(tidy({ abilities: [1, 0, 1, -1.6e14, 3] }).abilities[3], null);
  {
    const far = tidy({ shots: row(4, 1e9).map((v, i) => (i === 4 ? 1e10 : v)) }).shots,
      on = tidy({ shots: row(4, 2) }).shots;
    assert.deepEqual(unpackTable('shots', far, packTable('shots', far, on)), on);
    assert.throws(() => unpackTable('shots', far, 'o'.repeat(400) + '0'));
  }
  // a list that only says it is long
  for (const war of [{ fresh: [[], { length: 3e7 }] }, { fresh: [[], [1, 2]] }, { props: [{ length: 9 }, []] }])
    assert.throws(() => warPatched({ common: c(near, 1) }, { common: { tick: 2, war } }));
  assert.ok(warPatched({ common: c(near, 1) }, { common: warChanges(c(near, 1), c(near, 2)) }).common.snapshot.units);
}
console.log('ok   ships that change places, and broken updates');
