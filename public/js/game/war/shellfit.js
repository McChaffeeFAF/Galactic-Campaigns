// Galactic War fork (GPL-3.0-or-later): the shape of the shells that abilities draw round a ship (abilityfx.js; DESIGN.md §6 decision 434).
//
// An egg leaves the corners of a wedge outside and stands far off its deck. So a shell follows the hull: at four stations from bow to
// stern, how wide the hull is, how far it goes up and how far down, straight between them, closed round at both ends. `reach` here and
// `shellPlace` in abilityfxshader.js are the same shape: change both together. Pictures only: nothing in the battle reads it.
import { collisionOf, drawnSolidOf } from '../collmesh.js';

const MARGIN = 1.07, // the shell stands this much off the hull
  LONG = 1.08,
  THIN = 0.07, // and is nowhere thinner than this part of the ship's half length
  POINTS = 1200; // looked at

/** How far round a shell still is at `y`, from -1 at the bow to 1 at the stern. */
export const roundAt = y => Math.pow(Math.max(0, 1 - Math.pow(Math.abs(y), 6)), 1 / 6);
/** A row's value at `y`, between its four stations. */
export function between4(row, y) {
  const s = Math.min(2.99999, Math.max(0, (y * 0.5 + 0.5) * 3)),
    i = Math.floor(s);
  return row[i] + (row[i + 1] - row[i]) * (s - i);
}
/** Where a point lies: below 1 inside the shell, above 1 outside. In the shell's own ways: x aside, y astern (-1 to 1), z up. */
export function reach(fit, x, y, z) {
  const e = roundAt(y);
  if (e < 1e-3) return Infinity;
  return Math.hypot(x / between4(fit.wide, y), z / between4(z > 0 ? fit.up : fit.down, y)) / e;
}

const fits = new WeakMap(); // model -> fit, in the model's own measure

/** Whether a model's fit is there already: the first time it takes some 30 ms. */
export const fitKnown = model => fits.has(model);

/** { x, y, z: the middle, long: half its length, wide, up, down: four of each, bow first } of a model; null without a mesh. */
export function fitOf(model) {
  if (fits.has(model)) return fits.get(model);
  // (tests hand over models without a mesh)
  const T = model.meshes?.length && model.bones ? (collisionOf(model) || drawnSolidOf(model))?.T : null,
    out = T?.length ? fitted(T) : null;
  fits.set(model, out);
  return out;
}

export function fitted(T) {
  const lo = [Infinity, Infinity, Infinity],
    hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < T.length; i++) {
    const k = i % 3;
    if (T[i] < lo[k]) lo[k] = T[i];
    if (T[i] > hi[k]) hi[k] = T[i];
  }
  const long = ((hi[1] - lo[1]) / 2) * LONG,
    x = (lo[0] + hi[0]) / 2,
    y = (lo[1] + hi[1]) / 2,
    half = (hi[0] - lo[0]) / 2;
  if (!(long > 0) || !(half > 0)) return null;
  const step = Math.max(1, Math.floor(T.length / 3 / POINTS)) * 3,
    P = [];
  let sum = 0,
    n = 0;
  for (let i = 0; i < T.length; i += step) {
    P.push([T[i] - x, (T[i + 1] - y) / long, T[i + 2]]);
    if (Math.abs(T[i] - x) > half * 0.8) (sum += T[i + 2]), n++;
  }
  // (from the middle outwards: what the broad part needs is there before the ends are looked at)
  P.sort((p, q) => Math.abs(p[1]) - Math.abs(q[1]));
  // Its middle is as high as the hull is widest, for a wedge with a tower; half way up, for one whose wings hang down. The tightest is best.
  const mid = (lo[2] + hi[2]) / 2,
    edge = n ? sum / n : mid,
    bulk = f => f.wide.reduce((all, w, i) => all + w * (f.up[i] + f.down[i]), 0);
  const fit = [edge, (edge + mid) / 2, mid].map(z => fitAt(P, z, long)).reduce((a, b) => (bulk(b) < bulk(a) ? b : a));
  shrink(P, fit, long * THIN);
  for (const a of [fit.wide, fit.up, fit.down]) for (let i = 0; i < 4; i++) a[i] *= MARGIN;
  return { x, y, long, ...fit };
}

/** The rows about points [x aside, y from -1 to 1, z] with the middle at the height z. */
function fitAt(points, z, long) {
  const P = points.map(([a, b, c]) => [a, b, c - z]),
    least = long * THIN,
    row = () => [least, least, least, least],
    fit = { z, wide: row(), up: row(), down: row() };
  // Each row is raised, by the least that will do, wherever the hull comes through: at the two stations about that place, the nearer one
  // more. So a bow stays as slim as it is.
  const raise = (row, y, v) => {
    const s = Math.min(2.99999, Math.max(0, (y * 0.5 + 0.5) * 3)),
      i = Math.floor(s),
      far = s - i,
      near = 1 - far,
      more = v - (row[i] * near + row[i + 1] * far);
    if (!(more > 0)) return;
    const k = more / (near * near + far * far);
    row[i] += near * k;
    row[i + 1] += far * k;
  };
  for (const [px, py, pz] of P) {
    const e = Math.max(0.5, roundAt(py));
    raise(fit.wide, py, Math.abs(px) / e);
    raise(pz > 0 ? fit.up : fit.down, py, Math.abs(pz) / e);
  }
  // what is both wide and high there may still stand out at a corner: of the two, only that is raised which it nearly fills already
  for (let pass = 0; pass < 3; pass++)
    for (const [px, py, pz] of P) {
      const e = Math.max(0.5, roundAt(py)),
        tall = pz > 0 ? fit.up : fit.down,
        a = Math.abs(px) / e / between4(fit.wide, py),
        b = Math.abs(pz) / e / between4(tall, py);
      if (a * a + b * b <= 1) continue;
      if (a > b) raise(fit.wide, py, Math.abs(px) / e / Math.sqrt(1 - Math.min(0.5, b * b)));
      else raise(tall, py, Math.abs(pz) / e / Math.sqrt(1 - Math.min(0.5, a * a)));
    }
  return fit;
}

/** Lets the ends out and then draws each station in for as long as nothing comes through: the two within first, as they count for most. */
function shrink(points, fit, least) {
  const rows = [fit.wide, fit.up, fit.down];
  for (const row of rows) {
    row[0] *= 2;
    row[3] *= 2;
  }
  // (only what the shell may come to touch, and not what stands out at the very ends)
  const P = points
    .map(([a, b, c]) => [a, b, c - fit.z])
    .filter(([a, b, c]) => {
      const r = reach(fit, a, b, c);
      return r > 0.25 && r <= 1.001;
    });
  for (const stations of [
    [1, 2],
    [0, 3]
  ]) {
    const open = rows.flatMap(row => stations.map(i => ({ row, i })));
    while (open.length)
      for (let k = open.length - 1; k >= 0; k--) {
        const { row, i } = open[k],
          was = row[i];
        row[i] = Math.max(least, was * 0.95);
        if (row[i] < was && P.every(([a, b, c]) => reach(fit, a, b, c) <= 1.001)) continue;
        row[i] = was;
        open.splice(k, 1);
      }
  }
}

/** The fit of a thing with no mesh to look at: half its length, beam and height. */
export function boxFit(x, y, z, long, wide, high) {
  const row = v => [v * 0.75, v, v, v * 0.75];
  return { x, y, z, long: long * 1.1, wide: row(wide * 1.2), up: row(high * 1.2), down: row(high * 1.2) };
}
