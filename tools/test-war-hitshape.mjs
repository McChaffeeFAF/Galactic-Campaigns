// Galactic War fork (GPL-3.0-or-later): shots meet the hull of the Consortium's Star Dreadnought wherever it is drawn (decision 418).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseALO } from '../public/js/alo.js';
import { collisionOf, meshHit } from '../public/js/game/collmesh.js';

const file = readFileSync(new URL('../public/war-art/WAR_ZANN_DREADNOUGHT.ALO', import.meta.url)),
  model = parseALO(file.buffer.slice(file.byteOffset, file.byteOffset + file.length)),
  shape = collisionOf(model),
  hull = [];
for (const m of model.meshes)
  if (/^Hull/.test(m.name))
    for (const { geometry: g } of m.subs)
      for (let i = 0; i < g.indices.length; i += 3)
        hull.push([0, 1, 2].map(k => [...g.vertices.pos.slice(g.indices[i + k] * 3, g.indices[i + k] * 3 + 3)]));
const all = hull.flat(),
  span = [0, 1, 2].map(k => all.reduce((a, p) => [Math.min(a[0], p[k]), Math.max(a[1], p[k])], [1e9, -1e9])),
  long = span[1][1] - span[1][0];
assert.ok(shape.T.length / 9 < 40000, 'and it stays light');

// a shot straight at the middle of a plate, from a little off it to well behind it: none may come out on the other side
let met = 0,
  shots = 0,
  bow = 0,
  bowShots = 0;
for (let i = 0; i < hull.length; i += 7) {
  const [a, b, c] = hull[i],
    u = b.map((v, k) => v - a[k]),
    w = c.map((v, k) => v - a[k]),
    n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]],
    len = Math.hypot(...n);
  if (len < (long * 0.004) ** 2) continue; // rails and masts
  const at = a.map((v, k) => (v + b[k] + c[k]) / 3),
    d = n.map(v => (v / len) * long * 0.01),
    hit = meshHit(shape, ...at.map((v, k) => v + d[k]), ...d.map(v => -6 * v)) >= 0;
  shots++;
  met += hit;
  if (at[1] < span[1][0] + long * 0.6) bowShots++, (bow += hit);
}
console.log(
  `${shots} shots at her plates, ${((100 * met) / shots).toFixed(1)}% met; at the cannons and the bow ${bowShots}, ${((100 * bow) / bowShots).toFixed(1)}%`
);
assert.ok(shots > 1000 && met / shots > 0.99 && bow / bowShots > 0.99);
