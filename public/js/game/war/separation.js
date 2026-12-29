// Galactic War fork (GPL-3.0-or-later): ships that touch in a war battle push each other apart (sim.js updateEnd).
//
// Each step, two ships whose hulls overlap (hulls.js boxes, and their heights) are moved apart a little, aside where
// they run into each other, the lighter one the more: a mega ship hardly moves for a frigate. Only x and y
// change, never a ship's speed or heading, and a push never takes back more than half of a ship's way in a step, so
// nothing is stopped by it: the piloted ship too (it passes through ships, decision 132, and this is what it feels).
// A structure pushes ships off but stays where it is; the piloted ship has its own test for those.
//
// A ship on a planned route is put on its course again every step (sim.js advanceRoute), so the push moves the course
// itself: the flight's points shift with the ship and drift back once it is clear. The route is kept, no new one is
// asked for, and what other ships predict from the flight stays right. An idle ship's post moves along.
//
// Two ships of one side that fight also keep some space between them (decision 420): from `space` apart they are eased aside,
// slowly, long before they touch. A small ship asks for less of it, its own length. Not the piloted ship. A mega ship
// isn't moved by it, the others make room for her. Never two enemies: a ship would push its target across the map.
//
// A mega ship is measured slice by slice (decision 453): ships come right up to a wedge's sides, not only to the box around it.
//
// Pure arithmetic on the ships in id order, without random draws: every peer gets the same.
import { mega } from './helm.js';
import { boxAt, boxInside, hullOf, reachOf, slicesOf } from './hulls.js';

/** The one place to tune it. */
export const PUSH = {
  gap: 10, // ships are pushed until their hulls are this far apart
  rest: 25, // and a pushed course drifts back only once nothing is within this
  rate: 2, // the push closes this share of the overlap a second,
  seconds: 3, // but takes at least this long to part two ships side by side in the same place
  along: 15, // pushing two ships back from where they are heading counts this much dearer than aside: they slide past
  mega: 40, // a mega ship is pushed at most this fast, a second: one slid aside at hundreds looks weightless
  keep: 0.5, // a push takes back at most this share of a ship's own way
  back: 0.15, // a pushed course drifts back this share of the way a second,
  backMax: 10, // at most this fast
  space: 300, // space between the hulls of two ships of one side that fight or are on their way to; 0: none
  easy: 14 // seconds it takes at least to part them by their own beams
};

const FIGHTS = new Set(['attack', 'attackmove', 'guard']);
const moves = u => u.isMobile && !u.isStructure && !u.isStation && !u.suspended && !u.diving;

/** Moves a ship aside with its planned course, so that its route isn't lost. */
export function shift(w, u, dx, dy) {
  const x = Math.min(w.max.x, Math.max(w.min.x, u.x + dx)),
    y = Math.min(w.max.y, Math.max(w.min.y, u.y + dy));
  dx = x - u.x;
  dy = y - u.y;
  if (!dx && !dy) return;
  u.x = x;
  u.y = y;
  if (u.home && u.homeOf === u.order) u.home = { x: u.home.x + dx, y: u.home.y + dy };
  const flight = u.route?.flight;
  if (flight) {
    for (const k of flight.keys) {
      k.x += dx;
      k.y += dy;
    }
    if (flight.coast) {
      flight.coast.x += dx;
      flight.coast.y += dy;
    }
    const p = (flight.warPush ||= { x: 0, y: 0 });
    p.x += dx;
    p.y += dy;
  }
  u.syncObj();
}

/** One step of the push, after every ship has moved. */
export function separateShips(w, dt) {
  const list = [];
  for (const u of w.solid) {
    if (u.dead || u.hyper || u.isFighter || u.retreatFlight) continue;
    const h = hullOf(u.type);
    if (!h) continue;
    const b = boxAt(h, u.x, u.y, u.heading || 0),
      z = u.z || 0;
    b.u = u;
    b.r = Math.hypot(h.hl, h.hw);
    b.lo = z + h.lo;
    b.hi = z + h.hi;
    b.mass = h.hl * h.hw * (h.hi - h.lo);
    b.free = moves(u);
    b.going = b.free && u.speed > 1;
    b.v = b.going ? u.speed : 0;
    b.vx = b.c * b.v;
    b.vy = b.s * b.v;
    b.px = b.py = b.cap = 0;
    b.near = false;
    b.fights = b.free && !u.pilot && ((!!u.target && !u.target.dead) || FIGHTS.has(u.order?.kind));
    b.big = b.fights && mega(u);
    b.parts = mega(u) ? slicesOf(u.type) : null;
    b.at = null;
    list.push(b);
  }
  list.sort((a, b) => a.u.id - b.u.id);
  for (let i = 0; i < list.length; i++)
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i],
        b = list[j];
      if (!a.free && !b.free) continue;
      const dx = b.x - a.x,
        dy = b.y - a.y,
        space =
          a.fights && b.fights && !(a.big && b.big) && a.u.player?.team === b.u.player?.team ? Math.min(PUSH.space, 2 * a.hl, 2 * b.hl) : 0,
        far = a.r + b.r + Math.max(PUSH.rest, space + PUSH.rest - PUSH.gap);
      if (dx * dx + dy * dy >= far * far || a.lo >= b.hi || b.lo >= a.hi) continue;
      if ((a.u.pilot && !b.free) || (b.u.pilot && !a.free)) continue;
      // (two mega ships by their boxes: slice against slice, two that cross would find no way apart)
      if (!a.parts !== !b.parts) touchParts(a, b, dt, space);
      else touch(a, b, dx, dy, dt, space);
    }
  for (const b of list) {
    const u = b.u;
    if (b.px || b.py) push(w, b, dt);
    else if (!b.near && u.route?.flight?.warPush) drift(w, u, dt);
  }
}

const partsOf = b =>
  !b.parts
    ? [b]
    : (b.at ||= b.parts.map((h, i, all) =>
        Object.assign(boxAt(h, b.u.x, b.u.y, b.u.heading || 0), { astern: i === 0, ahead: i === all.length - 1, part: true })
      ));

/** The room between two boxes, less than 0 where they overlap (separating axes). */
function room(a, b) {
  const dx = b.x - a.x,
    dy = b.y - a.y;
  let most = -Infinity;
  for (let k = 0; k < 4; k++) {
    const o = k < 2 ? a : b,
      x = k % 2 ? -o.s : o.c,
      y = k % 2 ? o.c : o.s;
    most = Math.max(most, Math.abs(dx * x + dy * y) - reachOf(a, x, y) - reachOf(b, x, y));
  }
  return most;
}

/** touch() for a mega ship: by the two slices that are nearest each other, or overlap the most. */
function touchParts(a, b, dt, space) {
  let A = null,
    B = null,
    least = Infinity;
  for (const p of partsOf(a))
    for (const q of partsOf(b)) {
      const r = room(p, q);
      if (r < least) {
        least = r;
        A = p;
        B = q;
      }
    }
  touch(a, b, B.x - A.x, B.y - A.y, dt, space, A, B);
}

/** Whether a push along (x, y), from a to b, would only take a ship from one slice of a mega ship into the next. */
const inward = (p, x, y) => {
  const along = p.part ? p.c * x + p.s * y : 0;
  return Math.abs(along) > 0.7 && !(along > 0 ? p.ahead : p.astern);
};

function touch(a, b, dx, dy, dt, space = 0, A = a, B = b) {
  // each one's share of the push, the lighter one's the larger
  let ka = !a.free ? 0 : !b.free ? 1 : b.mass / (a.mass + b.mass);
  const vx = b.vx - a.vx,
    vy = b.vy - a.vy,
    v = a.v + b.v,
    gap = Math.max(PUSH.gap, space),
    rest = gap + PUSH.rest - PUSH.gap;
  let most = -Infinity, // how far the hulls overlap where they do least (as the space between them)
    best = Infinity,
    clear = false, // the hulls are far enough apart along some axis already
    nx = 0,
    ny = 0,
    deep = 0;
  for (let k = 0; k < 4; k++) {
    const o = k < 2 ? A : B,
      x = k % 2 ? -o.s : o.c,
      y = k % 2 ? o.c : o.s,
      d = dx * x + dy * y,
      way = d < 0 ? -1 : 1, // from a to b; two ships on the very same line part by their order
      over = reachOf(A, x, y) + reachOf(B, x, y) - Math.abs(d);
    if (over <= -rest) return;
    if (over <= -gap) clear = true;
    most = Math.max(most, -over);
    if (inward(A, x * way, y * way) || inward(B, -x * way, -y * way)) continue;
    const cost = (over + rest) * (1 + (v > 0 ? (PUSH.along * Math.max(0, -way * (vx * x + vy * y))) / v : 0));
    if (cost >= best) continue;
    best = cost;
    deep = over + gap;
    nx = x * way;
    ny = y * way;
  }
  a.near = b.near = true;
  if (clear || best === Infinity) return;
  const eased = most >= PUSH.gap, // they don't touch
    cap = ((a.hw + b.hw) / (eased ? PUSH.easy : PUSH.seconds)) * dt,
    step = Math.min(cap, deep * PUSH.rate * dt);
  if (eased && a.big) ka = 0;
  if (eased && b.big) ka = 1;
  a.px -= nx * step * ka;
  a.py -= ny * step * ka;
  b.px += nx * step * (1 - ka);
  b.py += ny * step * (1 - ka);
  a.cap = Math.max(a.cap, cap);
  b.cap = Math.max(b.cap, cap);
}

function push(w, b, dt) {
  const u = b.u;
  let { px, py } = b;
  // several ships at once push no harder than one
  const n = Math.hypot(px, py);
  if (n > b.cap) {
    px *= b.cap / n;
    py *= b.cap / n;
  }
  const most = Math.hypot(px, py),
    slow = PUSH.mega * dt;
  if (most > slow && mega(u)) {
    px *= slow / most;
    py *= slow / most;
  }
  if (b.going) {
    const along = px * b.c + py * b.s,
      most = PUSH.keep * u.speed * dt;
    if (along < -most) {
      px -= (along + most) * b.c;
      py -= (along + most) * b.s;
    }
  }
  // nor is a mega ship pushed off the map: only its middle would stop at the edge
  if (mega(u) && boxInside(b, w) && !boxInside({ ...b, x: b.x + px, y: b.y + py }, w)) return;
  shift(w, u, px, py);
}

function drift(w, u, dt) {
  const p = u.route.flight.warPush,
    n = Math.hypot(p.x, p.y);
  if (n < 0.5) return;
  const k = Math.min(PUSH.back * dt, (PUSH.backMax * dt) / n);
  shift(w, u, -p.x * k, -p.y * k);
}
