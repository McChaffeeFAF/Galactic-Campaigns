// Galactic War fork (GPL-3.0-or-later): ships keep moving while they fight (war/drift.js, decision 197).
//
//   node tools/test-war-drift.mjs
import assert from 'node:assert/strict';
import { DRIFT, warDrift } from '../public/js/game/war/drift.js';

const world = { min: { x: -5000, y: -5000 }, max: { x: 5000, y: 5000 }, sideFirepower: u => u.guns };
const ship = (guns, more = {}) => ({
  x: 1000,
  y: 0,
  heading: Math.PI,
  sizeClass: 'CAPITAL',
  type: { categories: () => new Set(more.categories || []), str: () => '' },
  engineAlive: () => true,
  guns,
  ...more
});
const target = { x: 0, y: 0 };
const RANGE = 1200;
const away = p => Math.hypot(p.x - target.x, p.y - target.y);
/** Flies the ship straight at each point it is given, and returns how far from the target it has been. */
const fly = (w, u, steps = 400, t = target) => {
  const seen = [];
  for (let i = 0; i < steps; i++) {
    const to = warDrift(w, u, t, RANGE);
    if (!to) break;
    const d = Math.hypot(to.x - u.x, to.y - u.y) || 1,
      go = Math.min(d, 20);
    u.heading = Math.atan2(to.y - u.y, to.x - u.x);
    u.x += ((to.x - u.x) / d) * go;
    u.y += ((to.y - u.y) / d) * go;
    seen.push({ d: away(u), a: Math.atan2(u.y, u.x), x: u.x, y: u.y });
  }
  return seen;
};

// a broadside ship circles, never leaves its firing distance and never stops
{
  const u = ship([50, 10, 100, 0]),
    seen = fly(world, u);
  assert.equal(seen.length, 400, 'it always has somewhere to go');
  assert.ok(
    seen.every(p => p.d < RANGE && p.d > RANGE * 0.5),
    'on its ring'
  );
  assert.equal(u.warDrift.dir, -1, 'its stronger side in');
  assert.ok(new Set(seen.map(p => Math.round(p.a))).size >= 6, 'all the way round');
}
// a bow-on ship goes in, swings out, and comes in again
{
  const seen = fly(world, ship([100, 0, 0, 0])),
    ds = seen.map(p => p.d);
  assert.equal(seen.length, 400);
  assert.ok(Math.min(...ds) < RANGE * (DRIFT.near + 0.07) && Math.max(...ds.slice(60)) > RANGE * (DRIFT.far - 0.08), 'in and out');
  assert.ok(Math.max(...ds) < RANGE, 'always in firing distance');
}
// near the map's edge it turns back
{
  const t = { x: 4600, y: 0 },
    seen = fly(world, ship([50, 100, 100, 0], { x: 4000 }), 400, t);
  assert.ok(seen.every(p => p.x <= 5000 - DRIFT.edge + 1));
}
// a dreadnought is slower; craft, stations and dead engines stay out of it, and so does the switch
{
  const pace = more => warDrift(world, ship([50, 100, 100, 0], more), target, RANGE)?.pace;
  assert.ok(pace({ categories: ['DREADNOUGHT'] }) < pace());
  for (const more of [{ isFighter: true }, { squad: {} }, { isStation: true }, { retreatFlight: {} }, { engineAlive: () => false }])
    assert.equal(pace(more), undefined);
  DRIFT.on = false;
  assert.equal(pace(), undefined);
  DRIFT.on = true;
}
console.log('PASS: war drift: broadsides circle, bow-on ships go in and out, inside the map, dreadnoughts slowly');
