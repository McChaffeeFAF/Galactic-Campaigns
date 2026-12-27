// Galactic War fork (GPL-3.0-or-later): the route search that remembers what just failed (war/failedsearch.js, and the
// second try skipped in pathcore.js findOnce) finds the same routes and counts the same states as one that does not.
// A search on a clock remembers nothing, so one with an hour to spare is the plain search. No game data.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import '../public/js/detmath.js';
const { PathCore, searchBudget } = await import('../public/js/game/pathcore.js');

const K = {
  idleSpeed: 0,
  maxExp: 3500,
  coef: 0.66,
  minObs: 15,
  xy: 300,
  rots: 24,
  tries: 6,
  expGrow: 1.7,
  rotInc: 0.5,
  fwdInc: 0.5,
  occR: 1.2,
  staticBonus: 0,
  waitCost: 0.8,
  waitDist: 20,
  slowK: 0.2,
  cutK: 0.25,
  offMap: 20,
  trackingInterval: 3,
  horizon: 135,
  alignK: 0.6,
  matchFace: (10 * Math.PI) / 180,
  pen180: 1.5
};
const env = { now: () => performance.now(), cos: Math.cos, sin: Math.sin, atan2: Math.atan2, acos: Math.acos },
  bytes = readFileSync(new URL('../public/js/game/pathsearch.wasm', import.meta.url)),
  SCELL = (await import('../public/js/game/pathcore.js')).SCELL;
let seed = 5;
const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296,
  between = (a, b) => a + rnd() * (b - a);

async function core(world, clock, wasm) {
  const c = new PathCore(world, K, 50);
  if (wasm) {
    const { exports } = (await WebAssembly.instantiate(bytes, { env })).instance;
    c.wasm = { ex: exports, mem: exports.memory };
  }
  c.searchMs = clock ? 3600000 : Infinity;
  let searches = 0;
  const search = c.search;
  c.search = function (...a) {
    searches++;
    return search.apply(this, a);
  };
  return { c, count: () => searches };
}
const world = { time: 0, min: { x: -9000, y: -9000 }, max: { x: 9000, y: 9000 }, fields: [], hazardous: () => false };
const ship = (id, ax) => ({ id, layer: 4, pathExt: { ax, sd: ax * 0.5, r: ax } });

// Ships at rest around the goal or the start, and ships under way across the line between.
function scene() {
  const still = [],
    tracks = [],
    goal = { x: between(2500, 6000), y: between(-3000, 3000) },
    crowd = Math.floor(rnd() * 16),
    ring = rnd() < 0.5 ? goal : { x: -4000, y: 0 };
  for (let i = 0; i < crowd; i++) {
    const a = (i / crowd) * Math.PI * 2 + rnd() * 0.3,
      far = between(700, 1100),
      o = ship(100 + i, between(250, 420)),
      h = rnd() * 6;
    still.push({
      o,
      x: ring.x + Math.cos(a) * far,
      y: ring.y + Math.sin(a) * far,
      dx: Math.cos(h),
      dy: Math.sin(h),
      ext: o.pathExt,
      layer: 4,
      structure: rnd() < 0.2
    });
  }
  for (let i = 0, n = Math.floor(rnd() * 14); i < n; i++) {
    const o = ship(200 + i, between(250, 500)),
      x = between(-4500, 5000),
      y = between(-2500, 2500),
      h = rnd() * Math.PI * 2,
      v = rnd() < 0.4 ? 3 : between(20, 90),
      t = 200,
      xs = [x, x + Math.cos(h) * v * t],
      ys = [y, y + Math.sin(h) * v * t],
      r = o.pathExt.r;
    tracks.push({
      o,
      ext: o.pathExt,
      layer: 4,
      ts: [0, t],
      xs,
      ys,
      directions: null,
      minx: Math.min(...xs) - r,
      maxx: Math.max(...xs) + r,
      miny: Math.min(...ys) - r,
      maxy: Math.max(...ys) + r,
      hx: Math.cos(h),
      hy: Math.sin(h)
    });
  }
  return {
    still,
    tracks,
    goal,
    face: rnd() < 0.3 ? rnd() * 6 - 3 : undefined,
    budget: rnd() < 0.3 ? Math.floor(between(2000, 60000)) : searchBudget(K)
  };
}
const load = (c, s) => {
  c.still = s.still;
  c.tracks = s.tracks;
  c.expBudget = s.budget;
  c.cells = new Map();
  for (const e of s.still)
    for (let ix = Math.floor((e.x - e.ext.r) / SCELL); ix <= Math.floor((e.x + e.ext.r) / SCELL); ix++)
      for (let iy = Math.floor((e.y - e.ext.r) / SCELL); iy <= Math.floor((e.y + e.ext.r) / SCELL); iy++) {
        const k = ix * 65536 + iy;
        if (!c.cells.has(k)) c.cells.set(k, []);
        c.cells.get(k).push(e);
      }
};

for (const wasm of [true, false]) {
  const quick = await core(world, false, wasm),
    plain = await core(world, true, wasm);
  let remembered = 0,
    failed = 0,
    detours = 0;
  for (let i = 0; i < (wasm ? 400 : 60); i++) {
    const s = scene(),
      pose = { id: 1, layer: 4, x: -4000, y: 0, heading: between(-3, 3), speed: rnd() < 0.5 ? 0 : 60, maxSpeed: 60, turnRate: between(0.1, 0.5), accel: 30, deceleration: 40, radius: 300, pathExt: { ax: 300, sd: 150, r: 300 } }, // prettier-ignore
      answers = [quick, plain].map(({ c }) => {
        load(c, s);
        const route = c.find({ ...pose }, s.goal.x, s.goal.y, s.face);
        return { route, states: c.statesUsed };
      }),
      hits = quick.c.failedSearch;
    assert.deepEqual(answers[0], answers[1], `scene ${i}: the same route and the same count of states`);
    assert(!hits.open && !hits.unit, 'forgotten once the route is done');
    if (answers[0].route && !answers[0].route.length) failed++;
    if (answers[0].route?.at(-1)?.detour) detours++;
  }
  remembered = plain.count() - quick.count();
  assert(remembered > plain.count() * 0.1, `searches are saved: ${quick.count()} of ${plain.count()}`);
  assert(detours > 3, 'some routes are detours');
  console.log(
    `ok   ${wasm ? 'compiled' : 'plain JavaScript'} search: ${quick.count()} searches for ${plain.count()}, ${detours} detours, ${failed} with no way`
  );
}
console.log('PASS: war failedsearch');
process.exit(0);
