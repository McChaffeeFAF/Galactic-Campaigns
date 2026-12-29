// Galactic War fork (GPL-3.0-or-later): ships keep moving while they fight (DESIGN.md §6 decision 197).
//
// The engine flies an attacking ship to its firing distance and parks it there. In a war battle it goes on slowly
// instead: each leg is a point further around its target, flown by the ship's ordinary route, so what other ships
// predict of it, its banking and the hull push (separation.js) all hold. The next leg is given before the last one
// ends, so it doesn't stop between them.
//
// A ship whose sides fire about as well as its bow circles its target, strong side in. One that has to face its target
// (`sideFirepower`, sim.js) works its way in slowly, bow on, then swings out and
// comes in again from another side. Dreadnoughts barely move, and mega ships are steered by helm.js, not here.
//
// Pure arithmetic on the ship's own state, without random draws: every peer gets the same.

import { mega } from './helm.js';
import { boxAt, hullOf, hullReach, slicesOf } from './hulls.js';

/** The one place to tune it; `on: false` parks ships as the engine does. */
export const DRIFT = {
  on: true,
  pace: 0.45, // share of its speed a ship circles at,
  heavyPace: 0.2, // a dreadnought's,
  creep: 0.2, // and a bow-on ship's way in
  swing: 1.1, // radians around the target it then swings out by; 0 holds it there
  side: 0.7, // a side with this share of the bow's firepower is good enough to circle on
  leg: 0.9, // radians around the target per leg
  near: 0.72, // the ring it keeps to, as shares of its firing distance (decision 420: further out, so there is room on it; 0.55 to 0.8 before)
  far: 0.92,
  big: 0.7, // the rings around a mega ship, as a share of the others: there is room all round her (decision 453)
  most: 0.98, // further out only where a mega ship's hull is in the way
  turnOver: 0.5, // the next leg starts once this share of the leg is left
  edge: 300, // and none goes this near the map's edge
  room: 450 // clear space a ship looks for between its hull and any other where it heads next (decision 420); 0: it takes the next place
};

const HEAVY = new Set(['DREADNOUGHT', 'SUPER']);
const heavy = u => (u.warHeavy ??= HEAVY.has(u.sizeClass) || u.type.categories().has('DREADNOUGHT'));

const inside = (w, p) =>
  p.x > w.min.x + DRIFT.edge && p.x < w.max.x - DRIFT.edge && p.y > w.min.y + DRIFT.edge && p.y < w.max.y - DRIFT.edge;

/** Whether a place is clear of the mega ships there: a course doesn't go around them, so none may end in one. */
function clear(w, u, p) {
  for (const o of w.solid || []) {
    if (o === u || o.dead || o.hyper || !mega(o)) continue;
    const own = hullOf(u.type)?.hl || 0;
    for (const h of slicesOf(o.type) || []) {
      const b = boxAt(h, o.x, o.y, o.heading || 0),
        dx = p.x - b.x,
        dy = p.y - b.y;
      if (Math.abs(dx * b.c + dy * b.s) < b.hl + own && Math.abs(dy * b.c - dx * b.s) < b.hw + own) return false;
    }
  }
  return true;
}

/** The nearest place on a bearing from `t`, from `ring` outward, that is on the map and clear; null if none is in reach. */
function placeAt(w, u, t, b, ring, range) {
  // (what a mega ship's size adds to the firing distance is an average of her length and beam: off her side it is less, decision 453)
  const D = u.warDrift,
    near = D?.guns && mega(t) ? DRIFT.big * Math.min(1, (D.guns + hullReach(t, Math.cos(b), Math.sin(b))) / range) : 1;
  ring *= near;
  for (let r = ring; r <= Math.max(ring, range * DRIFT.most); r += range * 0.1) {
    const p = { x: t.x + Math.cos(b) * r, y: t.y + Math.sin(b) * r };
    if (inside(w, p) && clear(w, u, p)) return p;
  }
  return null;
}

/** How crowded a place is for a ship: nothing with DRIFT.room clear around its hull, 1 for each hull right beside it there. */
function crowd(w, u, p) {
  const own = hullOf(u.type)?.hl || 0;
  let n = 0;
  for (const o of w.solid || []) {
    if (o === u || o.dead || o.isFighter || o.retreatFlight) continue;
    const h = hullOf(o.type);
    if (!h) continue;
    // (where it is, and where it is heading in its own fight)
    const D = o.warDrift,
      gap = (x, y) => Math.hypot(x - p.x, y - p.y) - own - h.hl,
      near = Math.min(gap(o.x, o.y), D && D.t === o.order?.target && (D.len || D.out) ? gap(D.x, D.y) : Infinity);
    if (near < DRIFT.room) n += 1 - Math.max(0, near) / DRIFT.room;
  }
  return n;
}

// The turns around the target and the rings (shares of its firing distance) a ship chooses its next place from.
const LEGS = [1, 0.65, 1.4],
  RINGS = [0.72, 0.82, 0.92];

/** The emptiest place around `t` for a ship on bearing `a` from it; the usual one if that is empty. Null if none is on the map. */
function roomiest(w, u, t, a, dir, leg, ring, range) {
  let best = null,
    least = Infinity;
  for (const d of [dir, -dir])
    for (const k of LEGS)
      for (const r of [ring, ...RINGS.map(x => x * range)]) {
        const p = placeAt(w, u, t, a + d * leg * k, r, range);
        if (!p) continue;
        const n = crowd(w, u, p) + (d === dir ? 0 : 0.6) + (k === 1 ? 0 : 0.05) + (r === ring ? 0 : 0.05);
        if (n < least) {
          least = n;
          best = { x: p.x, y: p.y, dir: d, ring: Math.hypot(p.x - t.x, p.y - t.y) };
        }
        if (!n) return best;
      }
  return best;
}

/**
 * Where a ship in firing distance of `t` heads now, with its `pace`; null to stay put. `range` is that distance from the middle of
 * `t`, `guns` without what its size adds.
 */
export function warDrift(w, u, t, range, guns = range) {
  if (!DRIFT.on || u.isFighter || u.squad || u.isSquad || u.isStructure || u.isStation || u.retreatFlight || !u.engineAlive()) return null;
  const S = u.sides || (u.sides = w.sideFirepower(u)),
    dx = u.x - t.x,
    dy = u.y - t.y,
    far = Math.hypot(dx, dy) || 1,
    D = u.warDrift?.t === t ? u.warDrift : (u.warDrift = { t, dir: 0, x: 0, y: 0, len: 0 });
  D.guns = guns;
  if (Math.max(S[1], S[2]) < DRIFT.side * S[0]) {
    // in to the near ring bow on, then a swing out to the far ring, a new side of the target each time
    const reach = mega(t) && hullReach(t, dx / far, dy / far),
      stop = Math.max(
        (reach ? Math.min(range, guns + reach) * DRIFT.big : range) * DRIFT.near,
        reach ? Math.min(range * DRIFT.most - 60, reach + (hullOf(u.type)?.hl || 0) + 60) : 0 // (clear of a mega ship's hull)
      );
    if (D.out && (Math.hypot(D.x - u.x, D.y - u.y) < 80 || far > range * DRIFT.far)) D.out = false;
    if (D.out) return D;
    if (far <= stop + 60) {
      if (!DRIFT.swing) return null;
      D.dir ||= Math.cos(u.heading) * dy - Math.sin(u.heading) * dx < 0 ? 1 : -1;
      if (DRIFT.room) {
        const p = roomiest(w, u, t, Math.atan2(dy, dx), D.dir, DRIFT.swing, range * DRIFT.far, range);
        if (!p) return null;
        Object.assign(D, { x: p.x, y: p.y, dir: p.dir, out: true, pace: heavy(u) ? DRIFT.heavyPace : DRIFT.pace });
        return D;
      }
      for (let i = 0; i < 2; i++, D.dir = -D.dir) {
        const p = placeAt(w, u, t, Math.atan2(dy, dx) + D.dir * DRIFT.swing, range * DRIFT.far, range);
        if (!p) continue;
        D.x = p.x;
        D.y = p.y;
        D.out = true;
        D.pace = heavy(u) ? DRIFT.heavyPace : DRIFT.pace;
        return D;
      }
      return null;
    }
    D.x = t.x + (dx / far) * stop;
    D.y = t.y + (dy / far) * stop;
    D.pace = heavy(u) ? DRIFT.creep / 2 : DRIFT.creep;
    return D;
  }
  // it circles with its stronger side in; with two alike, the way it is already heading
  if (!D.dir) {
    const cross = Math.cos(u.heading) * dy - Math.sin(u.heading) * dx;
    D.dir = S[1] > S[2] * 1.1 ? 1 : S[2] > S[1] * 1.1 ? -1 : cross < 0 ? 1 : -1;
  }
  D.pace = heavy(u) ? DRIFT.heavyPace : DRIFT.pace;
  const left = Math.hypot(D.x - u.x, D.y - u.y),
    off = Math.abs(Math.hypot(D.x - t.x, D.y - t.y) - D.ring) > range * 0.2;
  if (D.len && left > D.len * DRIFT.turnOver && left < D.len * 1.5 && !off) return D;
  D.ring = Math.min(range * DRIFT.far, Math.max(range * DRIFT.near, far));
  const a = Math.atan2(dy, dx);
  if (DRIFT.room) {
    const p = roomiest(w, u, t, a, D.dir, DRIFT.leg, D.ring, range);
    if (p) return Object.assign(D, p, { len: Math.hypot(p.x - u.x, p.y - u.y) });
    D.len = 0;
    return null;
  }
  for (let i = 0; i < 2; i++) {
    const p = placeAt(w, u, t, a + D.dir * DRIFT.leg, D.ring, range);
    if (p) {
      D.x = p.x;
      D.y = p.y;
      D.len = Math.hypot(p.x - u.x, p.y - u.y);
      return D;
    }
    D.dir = -D.dir;
  }
  D.len = 0;
  return null;
}
