// Galactic War fork (GPL-3.0-or-later): a ship under way keeps to what slows it (DESIGN.md §6 decision 311). The engine flies a
// plotted course at the speed it was plotted for, so crippled engines, a mass shadow or a charging Siege Salvo made no
// difference to a ship until its next order. In a war battle the ship keeps its course and flies it slower or faster.
//
// The course isn't plotted anew: in the middle of a fleet the planner would have a ship stop and wait for room, and a whole fleet
// slowed at once would come to a halt. The path stays as it is; only its times are stretched, no faster than the ship brakes or
// speeds up. Deterministic.
const FRAMES = 30, // spaceflight.js: a course's times count from its first step
  CHANGE = 0.03, // smaller changes wait: each one has the other ships' look-ahead worked out anew
  LEAST = 0.05;

/** Called with the share of its speed a ship has now (sim.js updateUnit), before it flies on. pathfind.js notes it on each course. */
export function keepPace(world, u, scale, dt) {
  if (!world.warHardpoints) return;
  u.warPace = scale;
  const r = u.route,
    f = r?.flight;
  if (!(scale > 0) || !r) return;
  r.warPace ??= scale;
  if (!f || r.paused) return;
  const was = Math.max(LEAST, r.warPace),
    want = Math.max(LEAST, scale);
  if (!r.warPacing && Math.abs(want - was) <= CHANGE * was) return;
  const step = ((want < was ? u.baseDeceleration || u.baseAcceleration * 1.5 : u.baseAcceleration) * dt) / Math.max(1, u.maxSpeed),
    now = want < was ? Math.max(want, was - step) : Math.min(want, was + step);
  r.warPace = now;
  r.warPacing = now !== want;
  stretch(world, r, f, was / now);
  world.paths.changedLayers |= u.layer;
}

/** What is left of a course takes `k` times as long, from where the ship is now. */
function stretch(world, r, f, k) {
  const at = Math.round(world.time * FRAMES) - f.start - 1, // the step it flew last
    from = at / FRAMES,
    later = t => from + (t - from) * k;
  // times and speeds change together, so the curve between two points stays the same
  for (const key of f.keys) {
    key.t = later(key.t);
    key.speed /= k;
  }
  // (from the last point's time: stretching the count itself rounded it up each time, and the ship waited at its end)
  f.finish = Math.max(at + 1, Math.ceil(f.keys[f.keys.length - 1].t * FRAMES - 1e-8));
  f.coast = null;
  const start = r.plannedAt ?? 0;
  for (const p of r.pts || []) {
    if (p.t !== undefined) p.t = start + later(p.t - start);
    if (p.speed) p.speed /= k;
  }
}
