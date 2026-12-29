// Galactic War fork (GPL-3.0-or-later): ship hulls as flat boxes, for keeping ships apart in war battles.
//
// One measure of a hull for the starting layout (formation.js), the arrival test (arrivals.js) and the push
// (separation.js): the box of the model's collision meshes, else of what is drawn, with its own centre (a Super Star
// Destroyer's is 220 off its origin). Models run nose to tail along their Y axis, the nose at -Y, so a hull's length
// lies along its heading. Pure functions of the type and the pose: every peer gets the same.
import { db } from '../../gamedata.js';
import { getModelData } from '../../model.js';
import { collisionOf, drawnSolidOf } from '../collmesh.js';

/** The one place to tune how close hulls may be. */
export const SPACING = {
  gap: 250, // clear space between the hulls of ships placed at the start and of arriving ships (decision 420; 60 before)
  exclusion: 700 // an arrival's hull stays this far from an enemy structure, capital ship or mega ship: about a Star
  // Destroyer's length (642 in EaW, 764 in Remake)
};

const SLICES = 10;
const hulls = new WeakMap(), // type -> hull, once its model is loaded
  sliced = new WeakMap(); // and its slices

function visibleBox(model) {
  let out = null;
  for (const mesh of model.meshes) {
    const b = mesh.bbox;
    if (!b || mesh.hidden || mesh.collision || /^shadow|shield/i.test(mesh.name || '')) continue;
    if (!out) out = [...b];
    else for (let i = 0; i < 3; i++) (out[i] = Math.min(out[i], b[i])), (out[i + 3] = Math.max(out[i + 3], b[i + 3]));
  }
  return out;
}

/**
 * A type's hull: { ox, oy: its centre off the origin (forward, left), hl, hw: half its length and beam, lo, hi: its
 * height range from the origin }, or null without a model.
 */
export function hullOf(type) {
  if (hulls.has(type)) return hulls.get(type);
  const name = type.str('Space_Model_Name'),
    data = name && getModelData(name);
  if (!data?.meshes) return null; // not cached: the model may still load
  const b = collisionOf(data)?.box || visibleBox(data),
    k = type.num('Scale_Factor', 1) || 1,
    h = b && {
      ox: (-(b[1] + b[4]) / 2) * k,
      oy: ((b[0] + b[3]) / 2) * k,
      hl: ((b[4] - b[1]) / 2) * k,
      hw: ((b[3] - b[0]) / 2) * k,
      lo: b[2] * k,
      hi: b[5] * k
    },
    out = h && h.hl > 0 && h.hw > 0 ? h : null;
  hulls.set(type, out);
  return out;
}

/**
 * A long hull as SLICES boxes from stern to bow, each as wide as the ship is there (decision 453): a wedge fills half of its box, and
 * ships were kept out of the empty corners beside its bow. [{ ox, oy, hl, hw }] as hullOf has them, or null without a model.
 */
export function slicesOf(type) {
  if (sliced.has(type)) return sliced.get(type);
  const h = hullOf(type);
  if (!h) return null; // (nor kept: the model may still load)
  const data = getModelData(type.str('Space_Model_Name')),
    T = (collisionOf(data) || drawnSolidOf(data))?.T,
    k = type.num('Scale_Factor', 1) || 1,
    stern = h.ox - h.hl,
    long = (2 * h.hl) / SLICES,
    lo = Array(SLICES).fill(Infinity),
    hi = Array(SLICES).fill(-Infinity),
    see = (i, y) => ((lo[i] = Math.min(lo[i], y)), (hi[i] = Math.max(hi[i], y)));
  for (let i = 0; i + 8 < (T?.length || 0); i += 9)
    for (let e = 0; e < 3; e++) {
      // one edge of a triangle, cut where one slice ends and the next begins
      const p = i + e * 3,
        q = i + ((e + 1) % 3) * 3,
        a = (-T[p + 1] * k - stern) / long,
        b = (-T[q + 1] * k - stern) / long,
        ya = T[p] * k,
        yb = T[q] * k,
        first = Math.max(0, Math.min(SLICES - 1, Math.floor(Math.min(a, b)))),
        last = Math.max(0, Math.min(SLICES - 1, Math.floor(Math.max(a, b)))),
        at = s => (a === b ? ya : ya + (yb - ya) * Math.max(0, Math.min(1, (s - a) / (b - a))));
      for (let s = first; s <= last; s++) {
        see(s, at(Math.max(s, Math.min(a, b))));
        see(s, at(Math.min(s + 1, Math.max(a, b))));
      }
    }
  const out = [];
  for (let i = 0; i < SLICES; i++)
    if (hi[i] > lo[i]) out.push({ ox: stern + (i + 0.5) * long, oy: (lo[i] + hi[i]) / 2, hl: long / 2, hw: (hi[i] - lo[i]) / 2 });
  const all = out.length ? out : [h];
  sliced.set(type, all);
  return all;
}

/** How far a ship's hull reaches from its place in the direction (nx, ny). */
export function hullReach(u, nx, ny) {
  let most = 0;
  for (const h of slicesOf(u.type) || []) {
    const b = boxAt(h, 0, 0, u.heading || 0);
    most = Math.max(most, b.x * nx + b.y * ny + reachOf(b, nx, ny));
  }
  return most;
}

/** The hull of a type as it is placed: a squadron's is the box round its members. Never null. */
export function placedHull(type) {
  const members = type.has('Space_Model_Name') ? [] : type.list('Squadron_Units');
  if (!members.length) return hullOf(type) || { ox: 0, oy: 0, hl: 30, hw: 30, lo: -10, hi: 10 };
  const offsets = type.tuples('Squadron_Offsets').map(o => o.map(parseFloat));
  let x0 = Infinity,
    x1 = -Infinity,
    y0 = Infinity,
    y1 = -Infinity;
  members.forEach((n, i) => {
    const t = db.type(n),
      h = (t && hullOf(t)) || { ox: 0, oy: 0, hl: 15, hw: 15 },
      o = offsets[i] || [-(i * 30), (i % 2 ? 30 : -30) * i],
      x = (o[0] || 0) + h.ox,
      y = (o[1] || 0) + h.oy;
    x0 = Math.min(x0, x - h.hl);
    x1 = Math.max(x1, x + h.hl);
    y0 = Math.min(y0, y - h.hw);
    y1 = Math.max(y1, y + h.hw);
  });
  return { ox: (x0 + x1) / 2, oy: (y0 + y1) / 2, hl: (x1 - x0) / 2, hw: (y1 - y0) / 2, lo: -10, hi: 10 };
}

/** The hull's box on the map at a pose: { x, y: its centre, c, s: its heading, hl, hw }. */
export function boxAt(h, x, y, heading) {
  const c = Math.cos(heading),
    s = Math.sin(heading);
  return { x: x + c * h.ox - s * h.oy, y: y + s * h.ox + c * h.oy, c, s, hl: h.hl, hw: h.hw };
}

/** A unit's box where it is, or where its jump ends; null without a hull. */
export function unitBox(u) {
  const h = hullOf(u.type);
  if (!h) return null;
  const j = u.hyper;
  return j ? boxAt(h, j.tx, j.ty, j.h) : boxAt(h, u.x, u.y, u.heading || 0);
}

// half of box b's reach along the axis (x, y)
export const reachOf = (b, x, y) => b.hl * Math.abs(b.c * x + b.s * y) + b.hw * Math.abs(b.c * y - b.s * x);

/** Whether two boxes come within `gap` of each other (separating axes; at corners a little early). */
export function boxesMeet(a, b, gap = 0) {
  const dx = b.x - a.x,
    dy = b.y - a.y,
    far = Math.hypot(a.hl, a.hw) + Math.hypot(b.hl, b.hw) + gap;
  if (dx * dx + dy * dy >= far * far) return false;
  for (const o of [a, b])
    for (const [x, y] of [
      [o.c, o.s],
      [-o.s, o.c]
    ])
      if (Math.abs(dx * x + dy * y) >= reachOf(a, x, y) + reachOf(b, x, y) + gap) return false;
  return true;
}

/** Whether a box lies inside the map's bounds. */
export function boxInside(b, { min, max }) {
  const rx = reachOf(b, 1, 0),
    ry = reachOf(b, 0, 1);
  return b.x - rx >= min.x && b.x + rx <= max.x && b.y - ry >= min.y && b.y + ry <= max.y;
}

const isField = t => t.bool('Is_Asteroid_Field') || t.bool('Is_Nebula') || t.bool('Is_Ion_Storm');

/** A Death Star: it stands at its own marker, far off the fighting, and its model (22000 across in Remake) is scenery. */
export const isBackdrop = t => t.behaviors().has('TACTICAL_SUPER_WEAPON');

/** Whether a unit's hull takes up room: a ship or a structure, not a craft, a build pad, a field or a Death Star. */
export const takesRoom = u =>
  !u.dead && !u.isFighter && !(u.isPad && !u.isStation) && !u.retreatFlight && !isField(u.type) && !isBackdrop(u.type);
