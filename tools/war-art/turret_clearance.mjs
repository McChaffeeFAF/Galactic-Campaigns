// Galactic War fork (GPL-3.0-or-later): how far each gun of our ships may turn, worked out from their models.
//
//   node tools/war-art/turret_clearance.mjs [<model.ALO> ...]
//
// Run it when a model with guns that turn (war/gunturrets.js) was built again. Without a model it reads those in public/war-art/
// and writes public/js/game/war/turretclear.js; with some it only tells what it finds. Every five degrees each gun's barrels and
// housing are held against the hull and the guns beside it, its barrels raised until nothing is in their way.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseALO } from '../../public/js/alo.js';
import * as THREE from '../../public/vendor/three/build/three.module.js';

const DEG = Math.PI / 180;
export const STEP = 5,
  FARTHEST = 150,
  HIGHEST_AIM = 30; // as high as they aim (War_Turret_Up)

// by a bone of the ship: up to where her guns are round, in their own size (what lies below turns without moving), and how many degrees
// their barrels may be raised to clear something: beyond that they stop. Where guns stand close beside each other it takes more.
const SHIPS = [
  ['HP_TURBOLASER_BOW_01_R@0', 5.9, 20],
  ['HP_TURBO_1_R@0', 9.1, 36],
  ['TURBO_01_R@0', -0.1, 36],
  ['LL_TURRET_R@0', 1.75, 36],
  ['GUN_1_R@0', 0.05, 36]
];
const art = new URL('../../public/war-art/', import.meta.url);
export function readModel(at) {
  const b = readFileSync(at);
  return parseALO(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
}

/** The triangles of a mesh, nine numbers each, moved by `m`. */
function soup(mesh, m, out = []) {
  const v = new THREE.Vector3();
  for (const { geometry: g } of mesh.subs)
    for (const i of g.indices) {
      v.fromArray(g.vertices.pos, i * 3).applyMatrix4(m);
      out.push(v.x, v.y, v.z);
    }
  return out;
}

/** The different edges of a mesh, six numbers each; of a housing only those above the ring it turns on. */
function edges(mesh, above = -Infinity) {
  const out = [],
    seen = new Set();
  for (const { geometry: g } of mesh.subs)
    for (let t = 0; t < g.indices.length; t += 3)
      for (let k = 0; k < 3; k++) {
        const a = [0, 1, 2].map(j => g.vertices.pos[g.indices[t + k] * 3 + j]),
          b = [0, 1, 2].map(j => g.vertices.pos[g.indices[t + ((k + 1) % 3)] * 3 + j]);
        if (a[2] < above || b[2] < above) continue;
        const key = [a, b]
          .map(p => p.map(x => x.toFixed(2)).join())
          .sort()
          .join('|');
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(a, b);
      }
  return out;
}

/** Whether a piece of line crosses a triangle of the list, and which. */
function crossed(list, a, b, spared) {
  const dx = b.x - a.x,
    dy = b.y - a.y,
    dz = b.z - a.z;
  for (let i = 0; i < list.length; i += 9) {
    const x0 = list[i],
      y0 = list[i + 1],
      z0 = list[i + 2],
      e1x = list[i + 3] - x0,
      e1y = list[i + 4] - y0,
      e1z = list[i + 5] - z0,
      e2x = list[i + 6] - x0,
      e2y = list[i + 7] - y0,
      e2z = list[i + 8] - z0,
      px = dy * e2z - dz * e2y,
      py = dz * e2x - dx * e2z,
      pz = dx * e2y - dy * e2x,
      det = e1x * px + e1y * py + e1z * pz;
    if (Math.abs(det) < 1e-9) continue;
    const tx = a.x - x0,
      ty = a.y - y0,
      tz = a.z - z0,
      u = (tx * px + ty * py + tz * pz) / det;
    if (u < 0 || u > 1) continue;
    const qx = ty * e1z - tz * e1y,
      qy = tz * e1x - tx * e1z,
      qz = tx * e1y - ty * e1x,
      v = (dx * qx + dy * qy + dz * qz) / det;
    if (v < 0 || u + v > 1) continue;
    const t = (e2x * qx + e2y * qy + e2z * qz) / det;
    if (t >= 0 && t <= 1 && !spared?.has(i)) return i;
  }
  return -1;
}

const matrix = b => new THREE.Matrix4().set(...b.matrix.slice(0, 12), 0, 0, 0, 1);
const turn = a => new THREE.Matrix4().makeRotationZ(a);
const lift = a => new THREE.Matrix4().makeRotationX(-a);

/** The guns of a model: `held(yaw, pitch)` gives what of the ship one would run into so, or null. In degrees. */
export function gunsOf(model) {
  const [, above, highest] = SHIPS.find(([has]) => model.bones.some(b => b.name === has)) || [null, 0, 20];
  const at = new Map(model.bones.map((b, i) => [b.name, i])),
    on = new Map();
  for (const m of model.meshes) on.set(m.bone, [...(on.get(m.bone) || []), m]);
  const hull = [];
  for (const m of model.meshes)
    if (!m.hidden && !/^(Lights|Shadow|Collision|Shield)/i.test(m.name) && !/[@~]\d+B?$/.test(model.bones[m.bone]?.name))
      soup(m, matrix(model.bones[m.bone]), hull); // (her still parts hang on bones that don't move them)
  const guns = [];
  for (const [name, i] of at) {
    if (!/[@~]\d+$/.test(name)) continue;
    const j = at.get(name + 'B'),
      base = matrix(model.bones[i]),
      seat = matrix(model.bones[j]),
      size = new THREE.Vector3().setFromMatrixScale(base).x,
      house = on.get(i)[0],
      barrels = on.get(j)[0],
      reach =
        size *
        [house, barrels].reduce(
          (n, m) =>
            Math.max(
              n,
              ...m.subs.flatMap(s =>
                Array.from({ length: s.geometry.nVerts }, (_, k) => Math.hypot(...s.geometry.vertices.pos.slice(k * 3, k * 3 + 3)))
              )
            ),
          0
        );
    guns.push({ name, base, seat, size, house, barrels, reach: reach * 1.2, at: new THREE.Vector3().setFromMatrixPosition(base) });
  }
  // a battery: guns of one hard point that stand side by side and look the same way turn as one
  const way = g => new THREE.Vector3(0, -1, 0).transformDirection(g.base),
    side = g => g.name.replace(/\d+$/, '');
  for (const gun of guns) {
    gun.row = [gun];
    for (const g of gun.row)
      for (const m of guns)
        if (!gun.row.includes(m) && side(m) === side(gun) && way(m).dot(way(gun)) > 0.998 && m.at.distanceTo(g.at) < gun.reach * 2)
          gun.row.push(m);
  }
  for (const gun of guns) {
    const { at: o } = gun,
      near = [];
    for (let t = 0; t < hull.length; t += 9) {
      let out = false;
      for (let k = 0; k < 3 && !out; k++) {
        const c = o.getComponent(k);
        out =
          Math.min(hull[t + k], hull[t + 3 + k], hull[t + 6 + k]) > c + gun.reach ||
          Math.max(hull[t + k], hull[t + 3 + k], hull[t + 6 + k]) < c - gun.reach;
      }
      if (!out) for (let k = 0; k < 9; k++) near.push(hull[t + k]);
    }
    const mates = guns.filter(g => g !== gun && g.at.distanceTo(o) < gun.reach + g.reach);
    const shape = [
      [edges(gun.house, above), new THREE.Matrix4()],
      [edges(gun.barrels), gun.seat]
    ];
    const run = (yaw, pitch, list, spared, all) => {
      const a = new THREE.Vector3(),
        b = new THREE.Vector3();
      for (const [lines, own] of shape) {
        const m = gun.base
          .clone()
          .multiply(turn(yaw * DEG))
          .multiply(own);
        if (own === gun.seat) m.multiply(lift(pitch * DEG));
        for (let k = 0; k < lines.length; k += 2) {
          a.fromArray(lines[k]).applyMatrix4(m);
          b.fromArray(lines[k + 1]).applyMatrix4(m);
          for (;;) {
            const hit = crossed(list, a, b, spared);
            if (hit < 0) break;
            if (!all) return true;
            spared.add(hit);
          }
        }
      }
      return false;
    };
    const touching = new Set(); // what it stands in as it rests
    run(0, 0, near, touching, true);
    gun.touching = touching.size;
    gun.highest = highest;
    gun.held = (yaw, pitch) => {
      if (run(yaw, pitch, near)) return 'hull';
      for (const g of mates) {
        const along = gun.row.includes(g),
          w = g.base.clone().multiply(turn(along ? yaw * DEG : 0)),
          list = soup(g.house, w);
        soup(
          g.barrels,
          w
            .clone()
            .multiply(g.seat)
            .multiply(lift(along ? pitch * DEG : 0)),
          list
        );
        if (run(yaw, pitch, list)) return g.name;
      }
      return null;
    };
  }
  return guns;
}

/** [from, step, lifts...] in degrees: how far a gun may turn, and how high its barrels must be there. The same for all of its battery
 * and for their twins to port: her two sides aren't quite each other's mirror image. */
export function clearance(gun, guns) {
  if (gun.clearance) return gun.clearance;
  const twins = gun.row.map(g => twinOf(guns, g)).filter(Boolean),
    held = (yaw, pitch) => gun.row.some(g => g.held(yaw, pitch)) || twins.some(g => g.held(-yaw, pitch)),
    touching = [...gun.row, ...twins].some(g => g.touching),
    least = new Map([[0, 0]]), // at rest as it was built
    n = FARTHEST / STEP;
  for (const way of [1, -1])
    for (let i = 1; i <= n; i++) {
      const yaw = i * way * STEP;
      let p = 0;
      while (p <= gun.highest && (held(yaw, p) || held(yaw, Math.max(p, HIGHEST_AIM)))) p++;
      if (p > gun.highest) break;
      least.set(i * way, p && p < gun.highest && !held(yaw, p + 1) ? p + 1 : p);
    }
  // Between two of these angles its barrels are between the two heights: where that isn't enough, higher at both.
  let from = Math.min(...least.keys()),
    to = Math.max(...least.keys());
  for (let again = true; again; ) {
    again = false;
    for (let i = from; i < to; i++) {
      const a = least.get(i),
        b = least.get(i + 1);
      // (one that touches the ship as it rests comes free of it in its first few degrees)
      if ((!i || i === -1) && touching) continue;
      if (![0.25, 0.5, 0.75].some(t => held((i + t) * STEP, a + (b - a) * t))) continue;
      again = true;
      const up = k => k && least.get(k) < gun.highest && least.set(k, least.get(k) + 1);
      if ([up(i), up(i + 1)].some(Boolean)) continue;
      if (i >= 0) to = i;
      else from = i + 1;
      break;
    }
  }
  const lifts = [];
  for (let i = from; i <= to; i++) lifts.push(least.get(i));
  const found = [from * STEP, STEP, ...lifts];
  for (const g of gun.row) g.clearance = found;
  return found;
}
const twinOf = (guns, gun) => guns.find(g => g !== gun && g.name === gun.name.replace(/_R(?=[@~])/, '_L'));

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const asked = process.argv.slice(2),
    files = asked.length
      ? asked.map(f => pathToFileURL(f))
      : readdirSync(art)
          .filter(f => /(DREADNOUGHT|VENGEANCE|INTRANSIGENT|DISSIDENT|TF_CARRIER|TF_CARRIER_PLAIN|MASS_SHADOW_GENERATOR)\.ALO/.test(f))
          .map(f => new URL(f, art)),
    all = {};
  for (const file of files) {
    const both = gunsOf(readModel(file)),
      guns = both.filter(g => !/_L[@~]/.test(g.name));
    if (!guns.length) continue;
    const rows = (all[file.pathname.split('/').pop().replace('.ALO', '')] = {});
    for (const g of guns) {
      const row = (rows[g.name] = clearance(g, both)),
        [from, step, ...lifts] = row;
      console.log(
        g.name.padEnd(28),
        `${from} to ${from + step * (lifts.length - 1)}`.padEnd(12),
        'raised up to',
        Math.max(...lifts),
        lifts.join(' '),
        g.touching,
        `row of ${g.row.length}`
      );
    }
  }
  if (!asked.length)
    writeFileSync(
      new URL('../../public/js/game/war/turretclear.js', import.meta.url),
      `// Galactic War fork (GPL-3.0-or-later): how far the guns of our ships turn. Written by tools/war-art/turret_clearance.mjs.
//
// For each gun on the _R side, in degrees from its rest: how far to one side it may turn, the step, and for each step from there on to the
// other side how high its barrels must be to clear the hull and the guns beside it (gunturrets.js clearOf).
/* prettier-ignore */
export const TURRET_CLEAR = {
${Object.entries(all)
  .map(
    ([ship, rows]) =>
      `  ${ship}: {\n${Object.entries(rows)
        .map(([n, r]) => `    '${n}': [${r.join(', ')}]`)
        .join(',\n')}\n  }`
  )
  .join(',\n')}
};
`
    );
}
