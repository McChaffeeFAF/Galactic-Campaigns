// Galactic War fork (GPL-3.0-or-later): how mega ships are steered in a war battle (DESIGN.md §6).
//
// The engine plots a course for a ship and flies it to the letter. That suits a Star Destroyer. A ship of 3000 to 9000 turns at
// under one degree a second, so the plotter found no way to most places near it: it wove about, went at half speed, sat turning
// on the spot for four minutes, or was put on a new heading from one step to the next. It also measured everything from the
// ship's middle, and drift.js brought it to its firing distance with the bow already through its target.
//
// A mega ship plots no course here. Every step it turns towards where it is going, gathering and losing way in both speed and turn,
// and is never faster than it can still make the turn at. It goes around stations and other mega ships in legs, keeps
// its whole hull on the map, and fights from where its bow is clear of its target: one that fights bow on holds there and
// turns with its target, one with strong sides circles it.
//
// Deterministic: from the state of the battle alone, without random draws or the clock.
import { boxAt, boxesMeet, hullOf, reachOf, unitBox } from './hulls.js';

/** The one place to tune it. PROVISIONAL. */
export const HELM = {
  on: true,
  turn: (2 * Math.PI) / 180, // rad/s a mega ship turns at least at, while nothing slows its turning
  swing: 3, // seconds until it turns at its full rate
  gather: 0.35, // share of its acceleration it gathers and loses way with
  astern: 0.15, // share of its speed it keeps while where it is going lies abeam or behind
  near: 60, // it has arrived this close to where it was going
  clear: 250, // space between its hull and what it goes around
  gap: 120, // and between its bow and what it fights
  look: 2, // seconds between two looks at the way ahead
  wait: 12, // seconds it waits for another ship to clear its way
  again: 5, // and so long after its way was clear it would wait anew
  stuck: 30, // an order to go somewhere ends when it has come no nearer for this long
  around: 9000, // how far around a place that is taken it looks for another
  ring: 0.55, // the nearest it fights from, as a share of its firing distance, if its hull is clear there
  far: 0.88, // from where one that circles begins to,
  most: 0.97, // and the furthest, for hulls so long that they would touch at less
  side: 0.7, // it circles if a side has this share of its bow's firepower
  circle: 0.2, // share of its speed it circles at
  off: (2 * Math.PI) / 180, // it turns to its target once that is this far off (a few degrees cost it guns whose arcs meet over its bow)
  true: (0.3 * Math.PI) / 180, // until it is this near
  abeam: 1.75, // radians off its bow up to which it leaves a ship alone that its bow would run into as it turned
  turning: 2500, // what a radian to turn counts as in distance when the computer picks its target
  edge: 100 // space between its hull and the edge of the map
};

const TAU = Math.PI * 2,
  wrap = a => a - TAU * Math.round(a / TAU),
  clamp = (x, a, b) => (x < a ? a : x > b ? b : x),
  dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y),
  MEGA = 8; // the flight layer of mega ships

/** Whether a ship is one of the mega ships: 1600 to 9000 long. */
export const mega = u => (u.layer & MEGA) !== 0 && !u.isStructure && !u.isStation && !u.isFighter && !u.isSquad;

/** Whether a ship is steered here. `world.warHardpoints` marks a war battle's rules. */
export const helmed = (w, u) => HELM.on && mega(u) && u.isMobile && !!w.warHardpoints && !u.retreatFlight && !!hullOf(u.type);

const stateOf = u =>
  (u.helm ||= {
    om: 0,
    side: 0,
    order: null,
    to: null,
    way: null,
    look: 0,
    fight: null,
    turning: false,
    waited: 0,
    clear: 0,
    best: Infinity,
    since: 0
  });

/** What a mega ship has to keep clear of: structures and other mega ships. */
const big = (w, u) => w.solid.filter(o => o !== u && !o.dead && !o.hyper && !o.isFighter && (o.isStation || o.isStructure || mega(o)));

/** The place a hull can be put down at: all of it on the map. */
function onMap(w, h, x, y, heading) {
  const b = boxAt(h, 0, 0, heading),
    rx = reachOf(b, 1, 0) + HELM.edge,
    ry = reachOf(b, 0, 1) + HELM.edge,
    fit = (v, min, max, r) => (max - min > 2 * r ? clamp(v, min + r, max - r) : (min + max) / 2);
  return { x: fit(x + b.x, w.min.x, w.max.x, rx) - b.x, y: fit(y + b.y, w.min.y, w.max.y, ry) - b.y };
}

/**
 * Whether a hull can lie at `p`: clear of stations, of mega ships that lie still, and of the places where others are going to. Of two
 * that make for places too near each other, the later one (by id) looks for another.
 */
function roomAt(w, u, h, p, heading) {
  const b = boxAt(h, p.x, p.y, heading),
    meets = m => !!m && boxesMeet(b, m, HELM.clear / 2);
  return !big(w, u).some(o => {
    // (one that slows on its way keeps the place it is going to: or the later one would take it, and have to leave it again)
    const to = (o.order?.kind === 'move' || o.order?.kind === 'attackmove') && o.id < u.id ? o.helm?.to : null;
    return (to && meets(boxAt(hullOf(o.type), to.x, to.y, to.heading))) || (o.speed <= 5 && meets(unitBox(o)));
  });
}

/** A place to lie at: the whole hull on the map, on the heading it comes there on, unless the order gives one. */
function placeAt(w, u, h, x, y, face) {
  const heading = face ?? Math.atan2(y - u.y, x - u.x);
  return { ...onMap(w, h, x, y, heading), heading };
}

/** Where an order to go somewhere ends: there, or at the nearest place around that is free, those on its own side first. */
function destination(w, u, goal, face) {
  const h = hullOf(u.type),
    first = placeAt(w, u, h, goal.x, goal.y, face),
    way = Math.atan2(goal.y - u.y, goal.x - u.x),
    step = h.hw / 2;
  if (roomAt(w, u, h, first, first.heading)) return first;
  for (let r = step; r < HELM.around; r += step)
    for (let k = 0; k < 16; k++) {
      const a = way + Math.PI + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (Math.PI / 8),
        p = placeAt(w, u, h, goal.x + Math.cos(a) * r, goal.y + Math.sin(a) * r, face);
      if (roomAt(w, u, h, p, p.heading)) return { ...p, beside: true };
    }
  return first;
}

/** The next point on the way to `to`: the place itself, or a corner around what lies between. */
function wayTo(w, u, to, h, target) {
  const paths = w.paths,
    lane = h.hw + HELM.clear,
    list = [],
    add = (x, y, r) => {
      // (one it is beside, or that lies where it is going, only counts as far as that leaves room)
      const hard = Math.min(r, Math.hypot(u.x - x, u.y - y) - 1, Math.hypot(to.x - x, to.y - y) - 1);
      if (hard > 0) list.push({ x, y, hard, padded: hard });
    };
  for (const o of big(w, u)) {
    const b = o !== target && unitBox(o);
    if (!b) continue;
    // a long hull is a row of circles
    const n = Math.max(1, Math.ceil(b.hl / Math.max(200, b.hw)));
    for (let i = 0; i < n; i++) {
      const s = n > 1 ? (-1 + (2 * i + 1) / n) * b.hl : 0;
      add(b.x + b.c * s, b.y + b.s * s, Math.hypot(b.hw, b.hl / n) + lane);
    }
  }
  for (const f of paths.hazardsFor?.(u) || []) add(f.x, f.y, f.r + h.hw);
  if (paths.detourClear(list, u.x, u.y, to.x, to.y, false)) return null;
  const way = paths.coarseWay(paths.detourGrid(u, list), u.x, u.y, to.x, to.y);
  return way?.reached ? paths.pulledWay(way.points, list).slice(1) : null;
}

/**
 * Whether a ship has to give way: another hull lies where it would come to a stop. One that `circles` stops for any, its target too,
 * and doesn't push on into one it touches: it fights as well where it is.
 */
function blocked(w, u, h, room, target, circles) {
  const now = boxAt(h, u.x, u.y, u.heading),
    then = { ...now, x: now.x + now.c * room, y: now.y + now.s * room };
  return big(w, u).some(o => {
    if (o === target && !circles) return false;
    const b = unitBox(o);
    if (!b || !boxesMeet(then, b)) return false;
    if (circles) return (b.x - now.x) * now.c + (b.y - now.y) * now.s > 0;
    if (boxesMeet(now, b)) return false;
    return !(o.speed > 5) || o.id < u.id; // (of two that meet, the later one waits)
  });
}

/** How far another's hull reaches from its place towards (-nx, -ny). */
function hullTowards(t, nx, ny) {
  const b = unitBox(t);
  return b ? reachOf(b, nx, ny) + (b.x - t.x) * -nx + (b.y - t.y) * -ny : t.hitRadius || 0;
}

/**
 * How a mega ship fights `t`, `range` its firing distance between their middles: { goal, stopAt, pace } to fly, or { face } to hold
 * and turn to it, or { face, want, pace } to circle it on the heading `want`.
 */
export function helmFight(w, u, t, range) {
  const H = stateOf(u),
    h = hullOf(u.type),
    b = unitBox(t),
    d = dist(u, t) || 1,
    nx = (t.x - u.x) / d,
    ny = (t.y - u.y) / d,
    its = hullTowards(t, nx, ny),
    S = u.sides || (u.sides = w.sideFirepower(u)),
    round = Math.max(S[1], S[2]) >= HELM.side * S[0],
    reach = (round ? h.hw + Math.abs(h.oy) : h.hl + h.ox) + its + HELM.gap,
    most = range * HELM.most,
    stop = clamp(reach, range * HELM.ring, most),
    // one that circles comes up bow first too, and has to begin its turn before the bow is in the other
    begin = Math.min(most, Math.max(range * HELM.far, h.hl + h.ox + its + HELM.clear * 3));
  if (H.fight?.t !== t) H.fight = { t, near: false, round: false, dir: 0 };
  const F = H.fight;
  // it closes in, and closes in again once the other has drawn away from it
  if (d <= stop + HELM.near) F.near = true;
  else if (d > Math.min(range, stop * 1.15)) F.near = false;
  if (d <= begin) F.round = true;
  else if (d > range) F.round = false;
  if (!(round ? F.round : F.near)) return { goal: t, stopAt: stop, pace: 1, face: null };
  if (!round) {
    // so close, turning its bow to the other would only push that along ahead of it: its side guns have it meanwhile
    const off = wrap(Math.atan2(ny, nx) - u.heading),
      sweeps = b && d < stop * 0.7 && Math.abs(off) < HELM.abeam && boxesMeet(boxAt(h, u.x, u.y, u.heading + Math.sign(off) * 0.06), b, 20);
    return { goal: null, stopAt: 0, pace: 1, face: sweeps ? null : t };
  }
  if (!F.dir) {
    const left = nx * -Math.sin(u.heading) + ny * Math.cos(u.heading); // > 0: it lies to port
    F.dir = S[1] > S[2] * 1.1 ? 1 : S[2] > S[1] * 1.1 ? -1 : left >= 0 ? 1 : -1;
  }
  // along the ring, side on, edging in or out to it: the nearer, the more of its guns reach
  const own = boxAt(h, 0, 0, u.heading),
    ring = Math.max(stop, Math.min(begin, reachOf(own, nx, ny) + own.x * nx + own.y * ny + its + HELM.gap)),
    lean = clamp((d - ring) / (range * 0.15), -0.6, 0.6),
    want = Math.atan2(ny, nx) - F.dir * (Math.PI / 2 - lean),
    ahead = boxAt(h, u.x + Math.cos(u.heading) * 600, u.y + Math.sin(u.heading) * 600, u.heading),
    rx = reachOf(ahead, 1, 0),
    ry = reachOf(ahead, 0, 1),
    inside = ahead.x - rx > w.min.x && ahead.x + rx < w.max.x && ahead.y - ry > w.min.y && ahead.y + ry < w.max.y;
  // at the edge of the map it stops, its side still to the other
  return { goal: null, stopAt: 0, pace: inside && Math.abs(wrap(want - u.heading)) < 0.6 ? HELM.circle : 0, face: t, want };
}

/** One step of a mega ship (sim.js flyShip): its heading, speed and place. */
export function steerMega(w, u, dt, goal, stopAt, face, hold, plan) {
  const H = stateOf(u),
    h = hullOf(u.type),
    ord = u.order,
    top = u.cruise,
    foe = plan ? H.fight.t : ord.target, // what it closes in on is not in its way
    moving = (ord.kind === 'move' || ord.kind === 'attackmove') && goal === ord;
  if (u.route) u.route = null;
  w.paths.forget?.(u.id);
  if (H.order !== ord) {
    H.order = ord;
    H.to = H.way = null;
    H.look = 0;
    H.waited = H.clear = H.since = 0;
    H.best = Infinity;
  }
  if (!moving) {
    // (a fight on the way: what it closed in on says nothing about the way after it)
    H.best = Infinity;
    H.since = 0;
  }
  let want = null,
    speed = 0;
  // (what slows its turning, crippled engines or a mass shadow, slows this alike: hardpoints.js composeTurn)
  const rate = u.turnRate * Math.max(1, HELM.turn / ((u.warBaseTurn > 0 && u.warBaseTurn) || u.turnRate || 1)),
    slow = u.deceleration * HELM.gather;
  if (goal && !(top > 0)) goal = null;
  // what it follows or guards it leaves room for its bow
  const by = moving || plan ? null : goal?.type ? goal : ord.kind === 'guard' ? ord.target : null;
  if (goal && by && !by.dead) {
    const d = dist(u, by) || 1;
    stopAt = Math.max(stopAt, h.hl + h.ox + hullTowards(by, (by.x - u.x) / d, (by.y - u.y) / d) + HELM.gap);
  }
  let left = 0;
  if (goal) {
    const looks = w.time >= H.look;
    // (something may lie by now where it is going; or where it was sent has come free, while it still has a way to go)
    const freed = () => {
      if (!H.to.beside || dist(u, H.to) < h.hl) return false;
      const p = placeAt(w, u, h, ord.x, ord.y, ord.face);
      return roomAt(w, u, h, p, p.heading);
    };
    if (moving && (!H.to || (looks && (!roomAt(w, u, h, H.to, H.to.heading) || freed())))) {
      const other = destination(w, u, ord, ord.face);
      if (H.to && dist(other, H.to) > HELM.near) H.best = Infinity;
      H.to = other;
    }
    const to = moving ? H.to : goal;
    if (looks) {
      H.look = w.time + HELM.look;
      H.way = wayTo(w, u, to, h, foe);
    }
    while (H.way?.length > 1 && dist(u, H.way[0]) < h.hw) H.way.shift();
    const next = H.way?.[0] || to,
      last = !(H.way?.length > 1),
      d = dist(u, next);
    left = dist(u, to) - (moving ? 0 : stopAt);
    // it may turn for a minute first: nearer counts in the turn as well as the way
    const togo = left + Math.abs(wrap(Math.atan2(next.y - u.y, next.x - u.x) - u.heading)) * HELM.turning;
    if (togo < H.best - 20) {
      H.best = togo;
      H.since = 0;
    } else H.since += dt;
    if (ord.kind === 'guard' && u.speed < 1 && left < h.hl / 2)
      goal = null; // (a guard's place moves about: it needn't follow each step)
    else if (left > (moving ? HELM.near : 0) && !(moving && !(H.way?.length > 1) && H.since > HELM.stuck)) {
      want = Math.atan2(next.y - u.y, next.x - u.x);
      const err = Math.abs(wrap(want - u.heading)),
        turnIn = err < Math.PI / 2 ? d / (2 * Math.max(Math.sin(err), 1e-3)) : d / 2; // the circle that still leads there
      speed = Math.min(top, 0.85 * rate * turnIn, Math.sqrt(1.7 * slow * (last ? left : left + d)));
      speed = Math.min(speed, top * Math.max(HELM.astern, Math.cos(err)));
      if (moving && err > 1 && left < h.hw) speed = 0; // so near, it turns first
      if (!moving && err > HELM.off) speed = Math.min(speed, (left * rate) / err); // and faces what it closes in on before it is there
      const room = (u.speed * u.speed) / (2 * slow) + HELM.clear;
      if (speed > 0) {
        if (blocked(w, u, h, room, foe)) {
          H.clear = 0;
          if (H.waited < HELM.wait) {
            speed = 0;
            if (u.speed < 1) H.waited += dt;
          }
        } else if ((H.clear += dt) > HELM.again) H.waited = 0;
      }
    } else if (moving && u.speed < 0.15 * u.maxSpeed) {
      u.speed = 0;
      u.going = false;
      w.arrived(u);
      return;
    }
  } else if (plan?.want !== undefined) {
    want = plan.want;
    speed = plan.pace && !blocked(w, u, h, (u.speed * u.speed) / (2 * slow) + HELM.clear, null, true) ? top : 0;
  } else if (face) {
    // (its middle, not the part it aims at: that is up to 8 degrees off on a long ship, and half the bow's guns lost)
    const at = Math.atan2(face.y - u.y, face.x - u.x),
      err = Math.abs(wrap(at - u.heading));
    if (err > HELM.off) H.turning = true;
    else if (err < HELM.true) H.turning = false;
    if (H.turning) want = at;
  } else if (ord.kind === 'idle' && ord.face !== undefined && Math.abs(wrap(ord.face - u.heading)) > 0.005) want = ord.face;
  if (hold) speed = Math.min(u.speed, top);

  // the turn: it gathers and loses way like the ship. Close to straight astern it keeps to the side it began on.
  const swing = rate / HELM.swing;
  let om = 0;
  if (want !== null) {
    let err = wrap(want - u.heading);
    if (Math.abs(err) > 2.6 && H.side && Math.sign(err) !== H.side) err += H.side * TAU;
    H.side = Math.sign(err);
    om = Math.sign(err) * Math.min(rate, Math.sqrt(1.6 * swing * Math.abs(err)), Math.abs(err) / dt);
  } else H.side = 0;
  H.om += clamp(om - H.om, -swing * dt, swing * dt);
  if (Math.abs(om) < 1e-9 && Math.abs(H.om) < swing * dt) H.om = 0;
  const turn = H.om * dt;
  u.heading = wrap(u.heading + turn);
  u.tip = undefined;
  u.turnVel = 0;
  u.speed += clamp(speed - u.speed, -(top > 0 ? slow : u.baseDeceleration * HELM.gather) * dt, u.accel * HELM.gather * dt);
  u.going = u.speed > 1 || !!goal;
  if (u.speed > 0.01) {
    u.x += Math.cos(u.heading) * u.speed * dt;
    u.y += Math.sin(u.heading) * u.speed * dt;
  }
  u.x = clamp(u.x, w.min.x, w.max.x);
  u.y = clamp(u.y, w.min.y, w.max.y);
  return { turn, rate };
}

/**
 * Whom a mega ship under computer command attacks: the ship it is fighting, while that lives among its side's `enemies` (groups of
 * ships) and is in reach; else, of the group it goes for (`c`), the one that is nearest with the turn to it counted in. The nearest
 * alone changed with every step of a melee, and the ship began to turn anew each time. Null for any other ship, and for a prize.
 */
export function megaAim(u, c, enemies) {
  if (!mega(u) || c.prize) return null;
  const t = u.order?.kind === 'attack' ? u.order.target : null,
    costOf = o => dist(u, o) + Math.abs(wrap(Math.atan2(o.y - u.y, o.x - u.x) - (u.heading || 0))) * HELM.turning;
  if (t && !t.dead && dist(u, t) <= (u.engageRange || 0) + (t.hitRadius || 0) && enemies.some(C => C.ships.includes(t))) return t;
  let best = null,
    least = Infinity;
  for (const o of c.C.ships) {
    const cost = costOf(o) * (o === t ? 0.7 : 1); // (nor does it change its mind on the way for a little)
    if (cost < least || (cost === least && o.id < best.id)) {
      least = cost;
      best = o;
    }
  }
  return best;
}
