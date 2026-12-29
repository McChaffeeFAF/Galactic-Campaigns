// Galactic War fork (GPL-3.0-or-later): where the parts of our ships that turn or burn are aimed at, worked out from their models.
//
//   node tools/war-art/part_places.mjs
//
// Run it when a model in public/war-art/ was built again. It writes public/js/game/war/partplaces.js. A gun's hard point is the bone at
// the end of its barrels, as they rest: that is where its range and arc are measured from, but not where anyone looks for it. Its place
// is on top of the gun's housing, over the middle it turns on; of several guns, the middle one's. A lighter gun beside them has one too,
// by its own name: it can be a hard point of its own. Any other part whose bone hangs off
// the ship (an engine's behind it, a living gun's over its lump) is put on the nearest of what is drawn there. A bay, a cannon's
// mouth or a gravity well with walls around it stays in the middle of its opening.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseALO } from '../../public/js/alo.js';
import * as THREE from '../../public/vendor/three/build/three.module.js';

/** The bones of parts that are openings, and of the others with a place of their own. */
export const OPENING = /HANGAR|BAY_|^DB_\d|GRAVITY_WELL|^CANNON_/i,
  PART = /^(HP|DB)_ENGINE|^(YK[A-Z]|SL|RS|BE)_\d+$|^LL_TIP_[RL]$/i;
/** A part this share of her length from what is drawn is still where it belongs. */
export const NEAR = 0.004;
const art = new URL('../../public/war-art/', import.meta.url),
  GUN = /[@~]\d+B?$/;

/** A model of ours: its bones where they stand on the ship, and the triangles of its meshes (nine numbers each). */
export function shipModel(name) {
  const b = readFileSync(new URL(name, art)),
    model = parseALO(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)),
    at = [];
  model.bones.forEach((bone, i) => {
    const m = new THREE.Matrix4().set(...[...bone.matrix].slice(0, 12), 0, 0, 0, 1);
    at[i] = at[bone.parent] ? at[bone.parent].clone().multiply(m) : m;
  });
  const v = new THREE.Vector3(),
    soup = mesh => {
      const out = [];
      for (const { geometry: g } of mesh.subs)
        for (const i of g.indices) {
          v.fromArray(g.vertices.pos, i * 3).applyMatrix4(at[mesh.bone]);
          out.push(v.x, v.y, v.z);
        }
      return out;
    },
    boneOf = mesh => model.bones[mesh.bone]?.name || '',
    drawn = model.meshes.filter(m => !m.hidden && !GUN.test(boneOf(m)) && !/^(Shadow|Collision|Shield)/i.test(m.name)).flatMap(soup),
    index = new Map(model.bones.map((bone, i) => [bone.name.toUpperCase(), i]));
  let min = Infinity,
    max = -Infinity;
  for (let i = 1; i < drawn.length; i += 3) {
    min = Math.min(min, drawn[i]);
    max = Math.max(max, drawn[i]);
  }
  return {
    names: model.bones.map(bone => bone.name),
    drawn,
    long: max - min,
    bone: n => at[index.get(n.toUpperCase())] || null,
    housing: n => model.meshes.filter(m => boneOf(m).toUpperCase() === n.toUpperCase()).flatMap(soup)
  };
}

const place = m => new THREE.Vector3().setFromMatrixPosition(m),
  corners = (t, i) => [0, 3, 6].map(k => new THREE.Vector3().fromArray(t, i + k));

/** The nearest place on a list of triangles, and how far it is. */
export function nearest(p, tris) {
  const t = new THREE.Triangle(),
    q = new THREE.Vector3(),
    at = new THREE.Vector3();
  let d = Infinity;
  for (let i = 0; i < tris.length; i += 9) {
    t.set(...corners(tris, i));
    t.closestPointToPoint(p, q);
    const n = q.distanceTo(p);
    if (n < d) {
      d = n;
      at.copy(q);
    }
  }
  return { at, d };
}

/** The guns of a hard point: the middles they turn on. */
export function gunsOf(ship, name) {
  const out = [];
  for (let i = 0, m; (m = ship.bone(`${name}@${i}`)); i++) out.push({ name: `${name}@${i}`, m, at: place(m) });
  return out;
}

/** The top of a gun's housing, straight over its middle. */
function topOf(ship, gun) {
  const up = new THREE.Vector3(0, 0, 1).transformDirection(gun.m),
    tris = ship.housing(gun.name),
    size = 1000 * gun.m.getMaxScaleOnAxis(),
    ray = new THREE.Ray(gun.at.clone().addScaledVector(up, size), up.clone().negate()),
    hit = new THREE.Vector3();
  let best = null;
  for (let i = 0; i < tris.length; i += 9)
    if (ray.intersectTriangle(...corners(tris, i), false, hit)) {
      const d = hit.distanceTo(ray.origin);
      if (!best || d < best.d) best = { d, at: hit.clone() };
    }
  return best?.at || nearest(gun.at, tris).at;
}

/** Whether a place has walls around it: looking out of it 26 ways, how many meet the ship before long (`near`: how far the nearest is). */
export function walled(p, tris, near) {
  const list = [],
    hit = new THREE.Vector3();
  for (let i = 0; i < tris.length; i += 9) list.push(corners(tris, i));
  let n = 0;
  for (let k = 0; k < 27; k++) {
    if (k === 13) continue;
    const ray = new THREE.Ray(p, new THREE.Vector3((k % 3) - 1, (((k / 3) | 0) % 3) - 1, ((k / 9) | 0) - 1).normalize());
    if (list.some(t => ray.intersectTriangle(...t, false, hit) && hit.distanceTo(p) < 6 * near)) n++;
  }
  return n >= 15;
}

/** { bone: [x, y, z] } of a model: what is somewhere else than its bone. */
export function placesOf(ship) {
  const out = {};
  for (const n of ship.names) {
    if (/@0$/.test(n)) {
      const name = n.slice(0, -2),
        guns = gunsOf(ship, name),
        middle = guns.reduce((v, g) => v.add(g.at), new THREE.Vector3()).multiplyScalar(1 / guns.length),
        far = g => Math.round(g.at.distanceTo(middle)); // (of two, the first: the one that leads)
      out[name] = topOf(
        ship,
        guns.reduce((a, b) => (far(b) < far(a) ? b : a))
      );
    } else if (/~\d+$/.test(n)) out[n] = topOf(ship, { name: n, m: ship.bone(n), at: place(ship.bone(n)) });
    else if (PART.test(n) || (OPENING.test(n) && !/[@~]/.test(n))) {
      const p = place(ship.bone(n)),
        near = nearest(p, ship.drawn);
      if (near.d > NEAR * ship.long && !(OPENING.test(n) && walled(p, ship.drawn, near.d))) out[n] = near.at;
    }
  }
  return Object.fromEntries(Object.entries(out).map(([k, p]) => [k.toUpperCase(), p.toArray().map(x => +x.toFixed(1) || 0)]));
}

export const shipFiles = () => readdirSync(art).filter(n => /\.ALO$/i.test(n));

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const rows = [];
  for (const file of shipFiles()) {
    const places = Object.entries(placesOf(shipModel(file)));
    if (!places.length) continue;
    rows.push(
      `  ${file.replace(/\.ALO$/i, '').toUpperCase()}: {\n` +
        places.map(([k, p]) => `    ${/~/.test(k) ? `'${k}'` : k}: [${p.join(', ')}]`).join(',\n') +
        '\n  }'
    );
    console.log(file, places.length);
  }
  writeFileSync(
    new URL('../../public/js/game/war/partplaces.js', import.meta.url),
    `// Galactic War fork (GPL-3.0-or-later): where the guns and engines of our ships are aimed at. Written by tools/war-art/part_places.mjs.
//
// In each model's own measure: a gun by the bone its barrels end at, on top of its housing; another part whose bone hangs off
// the ship, on the ship (partplace.js). What isn't here is at its bone.
/* prettier-ignore */
export const PART_PLACES = {
${rows.join(',\n')}
};
`
  );
}
