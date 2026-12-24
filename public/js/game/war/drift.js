// Galactic War fork (GPL-3.0-or-later): ships keep moving while they fight (DESIGN.md §6 decision 197).
//
// The engine flies an attacking ship to its firing distance and parks it there. In a war battle it goes on slowly
// instead: each leg is a point further around its target, flown by the ship's ordinary route, so what other ships
// predict of it, its banking and the hull push (separation.js) all hold. The next leg is given before the last one
// ends, so it doesn't stop between them.
//
// A ship whose sides fire about as well as its bow circles its target, strong side in. One that has to face its target
// (`sideFirepower`, sim.js) works its way in slowly, bow on, then swings out and
// comes in again from another side. Dreadnoughts barely move.
//
// Pure arithmetic on the ship's own state, without random draws: every peer gets the same.

/** The one place to tune it; `on: false` parks ships as the engine does. */
export const DRIFT = {
  on: true,
  pace: 0.45, // share of its speed a ship circles at,
  heavyPace: 0.2, // a dreadnought's,
  creep: 0.2, // and a bow-on ship's way in
  swing: 1.1, // radians around the target it then swings out by; 0 holds it there
  side: 0.7, // a side with this share of the bow's firepower is good enough to circle on
  leg: 0.9, // radians around the target per leg
  near: 0.55, // the ring it keeps to, as shares of its firing distance
  far: 0.8,
  turnOver: 0.5, // the next leg starts once this share of the leg is left
  edge: 300 // and none goes this near the map's edge
};

const HEAVY = new Set(['DREADNOUGHT', 'SUPER']);
const heavy = u => (u.warHeavy ??= HEAVY.has(u.sizeClass) || u.type.categories().has('DREADNOUGHT'));

const inside = (w, p) =>
  p.x > w.min.x + DRIFT.edge && p.x < w.max.x - DRIFT.edge && p.y > w.min.y + DRIFT.edge && p.y < w.max.y - DRIFT.edge;

/** Where a ship in firing distance of `t` (`range`, hull to hull) heads now, with its `pace`; null to stay put. */
export function warDrift(w, u, t, range) {
  if (!DRIFT.on || u.isFighter || u.squad || u.isSquad || u.isStructure || u.isStation || u.retreatFlight || !u.engineAlive()) return null;
  const S = u.sides || (u.sides = w.sideFirepower(u)),
    dx = u.x - t.x,
    dy = u.y - t.y,
    far = Math.hypot(dx, dy) || 1,
    D = u.warDrift?.t === t ? u.warDrift : (u.warDrift = { t, dir: 0, x: 0, y: 0, len: 0 });
  if (Math.max(S[1], S[2]) < DRIFT.side * S[0]) {
    // in to the near ring bow on, then a swing out to the far ring, a new side of the target each time
    const stop = range * DRIFT.near;
    if (D.out && (Math.hypot(D.x - u.x, D.y - u.y) < 80 || far > range * DRIFT.far)) D.out = false;
    if (D.out) return D;
    if (far <= stop + 60) {
      if (!DRIFT.swing) return null;
      D.dir ||= Math.cos(u.heading) * dy - Math.sin(u.heading) * dx < 0 ? 1 : -1;
      for (let i = 0; i < 2; i++, D.dir = -D.dir) {
        const b = Math.atan2(dy, dx) + D.dir * DRIFT.swing,
          p = { x: t.x + Math.cos(b) * range * DRIFT.far, y: t.y + Math.sin(b) * range * DRIFT.far };
        if (!inside(w, p)) continue;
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
  for (let i = 0; i < 2; i++) {
    const b = a + D.dir * DRIFT.leg,
      p = { x: t.x + Math.cos(b) * D.ring, y: t.y + Math.sin(b) * D.ring };
    if (inside(w, p)) {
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
