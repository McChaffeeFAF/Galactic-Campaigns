// Galactic War fork (GPL-3.0-or-later): cuts a large ship's hull into two or three pieces for its death (shipdeath.js). As
// hullbreak.js, which Browser Edition breaks its falling ships with, it cuts the triangles where the hull parts and closes each
// opening row by row; but a warship here has up to half a million of them and dies in the middle of a battle, so this one is a
// generator, worked a few milliseconds a frame, whose result is kept for the type, joins the parts of a material into one mesh a
// piece, and breaks along a jagged line.
//
// Each piece also gets one mesh of its own for shipdeath.js's shader: the plating near the break again (to be burnt and to
// glow), the torn decks that fill the opening, and girders that stick out of it.
import * as THREE from 'three';
import { ofGun } from './gunturrets.js';

const BINS = 48;
const CHUNK = 30000; // vertices a mesh: small enough that sending one to the graphics card isn't felt
const LEFT_OUT = /SHIELD|LIGHT|WINDOW|ENGINE|GLOW|BLAST|DECAL|COLLISION|GIRDER|_ALT[1-9]/i;
const KIND = { plating: 0, decks: 1, girder: 2 };

/** Numbers from 0 to 1, the same for the same seed. */
export function seeded(seed) {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function seedOf(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

/**
 * The solid parts of a ship's hull, in an order that is the same for every ship of its type: [{ mesh, geometry, material, key, lost,
 * loose }]. `lost`: this ship has it no more (a turret shot away); `loose`: it could lose it, for it is one of its `hardpoints`.
 */
export function hullParts(obj, hardpoints = null) {
  const out = [],
    times = new Map(),
    turrets = new Set((hardpoints || []).map(hp => hp.part).filter(Boolean));
  let gunSkin = null; // the guns in her own model (gunturrets.js) have one skin: known as one, they are cut into one mesh
  const walk = (o, own, lost, loose, name) => {
    if (LEFT_OUT.test(o.name || '') || o.userData.hiddenByDefault) return;
    if (own && !o.visible) lost = true;
    if (turrets.has(o)) loose = true;
    name = o.name || name;
    const m = o.material;
    if (o.isMesh && o.geometry?.index && m && !m.transparent && !m.userData?.additive && !m.userData?.alpha && m.uniforms) {
      const n = times.get(name) || 0;
      times.set(name, n + 1);
      const material = ofGun(o) ? (gunSkin ||= m) : m;
      out.push({ mesh: o, geometry: o.geometry, material, key: name + '/' + n, lost, loose });
    }
    for (const c of o.children) walk(c, true, lost, loose, name);
  };
  walk(obj, false, false, false, '');
  return out;
}

const _m = new THREE.Matrix4(),
  _n = new THREE.Matrix3(),
  _v = new THREE.Vector3();
/** Where a part stands in the ship's own space. */
export function placeIn(obj, mesh, out = new THREE.Matrix4()) {
  out.identity();
  for (let o = mesh; o && o !== obj; o = o.parent) {
    if (o.matrixAutoUpdate) o.updateMatrix();
    out.premultiply(o.matrix);
  }
  return out;
}

const cell = (x, y, s) => {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + s;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 2147483648 - 1;
};
/** Straight between the corners of a grid, so that the break has corners too. */
function jag(x, y, s) {
  const i = Math.floor(x),
    j = Math.floor(y),
    u = x - i,
    v = y - j;
  return (cell(i, j, s) * (1 - u) + cell(i + 1, j, s) * u) * (1 - v) + (cell(i, j + 1, s) * (1 - u) + cell(i + 1, j + 1, s) * u) * v;
}

class Pile {
  constructor(size, vertices, corners) {
    this.size = size;
    this.data = new Float32Array(size * vertices);
    this.index = new Uint32Array(corners);
    this.n = this.i = 0;
  }
  room(vertices, corners) {
    if ((this.n + vertices) * this.size > this.data.length) {
      const d = new Float32Array(Math.ceil(this.data.length * 1.6) + vertices * this.size);
      d.set(this.data.subarray(0, this.n * this.size));
      this.data = d;
    }
    if (this.i + corners > this.index.length) {
      const d = new Uint32Array(Math.ceil(this.index.length * 1.6) + corners);
      d.set(this.index.subarray(0, this.i));
      this.index = d;
    }
  }
}

/** What is known of the hull once it has been looked over: where it is thin, and so where it breaks. */
function chooseCuts(shape, bins, count, rand, vong) {
  const { ax, bx, cx, lo, hi } = shape,
    len = hi[ax] - lo[ax];
  const section = i => Math.max(1e-6, bins[i * 5 + 2] - bins[i * 5 + 1]) * Math.max(1e-6, bins[i * 5 + 4] - bins[i * 5 + 3]);
  const spots =
    count === 1
      ? [[0.5, 0.17]]
      : [
          [0.34, 0.09],
          [0.66, 0.09]
        ];
  return spots.map(([mid, reach], k) => {
    let best = Math.round(mid * BINS),
      least = Infinity;
    for (let i = Math.floor((mid - reach) * BINS); i <= Math.ceil((mid + reach) * BINS); i++) {
      if (!(bins[i * 5 + 2] > bins[i * 5 + 1])) continue;
      const cost = section(i) * (0.85 + 0.3 * rand()) * (1 + Math.abs((i + 0.5) / BINS - mid));
      if (cost < least) {
        least = cost;
        best = i;
      }
    }
    const o = best * 5,
      wide = Math.max(bins[o + 2] - bins[o + 1], len * 0.02),
      high = Math.max(bins[o + 4] - bins[o + 3], len * 0.02);
    return {
      at: lo[ax] + ((best + 0.5) / BINS) * len,
      b: (bins[o + 1] + bins[o + 2]) / 2 || (lo[bx] + hi[bx]) / 2,
      c: (bins[o + 3] + bins[o + 4]) / 2 || (lo[cx] + hi[cx]) / 2,
      tb: (rand() - 0.5) * 0.55,
      tc: (rand() - 0.5) * 0.5,
      rough: Math.min(len * (vong ? 0.045 : 0.035), Math.max(wide, high) * 0.2),
      grain: 6 / Math.max(wide, high),
      seed: (rand() * 1e6) | 0,
      k
    };
  });
}

/**
 * Cuts the hull `parts` (hullParts) of `obj`. A generator: it yields whenever `due()` says that its time is up, and returns
 * { len, lo, hi, ax, pieces: [{ centre, meshes: [{ geometry, part }], edge, rims: [point and way out, six numbers each] }] }.
 */
export function* cutHull(obj, parts, { cuts: count = 1, seed = 1, vong = false, due = () => false } = {}) {
  const rand = seeded(seed),
    lo = [Infinity, Infinity, Infinity],
    hi = [-Infinity, -Infinity, -Infinity];
  // the parts in the ship's space: every attribute of a vertex in a row, its place first
  const baked = [];
  for (let p = 0; p < parts.length; p++) {
    const { mesh, geometry, material } = parts[p],
      names = Object.keys(geometry.attributes).filter(k => k !== 'position' && k !== 'instanceTint');
    names.unshift('position');
    const sizes = names.map(k => geometry.attributes[k].itemSize),
      size = sizes.reduce((a, b) => a + b, 0),
      n = geometry.attributes.position.count,
      data = new Float32Array(n * size),
      m = placeIn(obj, mesh, new THREE.Matrix4());
    _n.getNormalMatrix(m);
    const e = m.elements,
      f = _n.elements.slice();
    let at = 0;
    for (let a = 0; a < names.length; a++) {
      const attr = geometry.attributes[names[a]],
        w = sizes[a],
        from = attr.array,
        plain = !attr.isInterleavedBufferAttribute && !attr.normalized,
        turn = w === 3 && /^(normal|tangent|binormal)$/.test(names[a]);
      for (let i = 0; i < n; i++) {
        const o = i * size + at;
        for (let k = 0; k < w; k++) data[o + k] = plain ? from[i * w + k] : attr.getComponent(i, k);
        if (a === 0 || turn) {
          const x = data[o],
            y = data[o + 1],
            z = data[o + 2];
          for (let k = 0; k < 3; k++)
            data[o + k] =
              a === 0
                ? e[k] * x + e[4 + k] * y + e[8 + k] * z + e[12 + k]
                : names[a] === 'normal'
                  ? f[k] * x + f[3 + k] * y + f[6 + k] * z
                  : e[k] * x + e[4 + k] * y + e[8 + k] * z;
          if (a === 0)
            for (let k = 0; k < 3; k++) {
              if (data[o + k] < lo[k]) lo[k] = data[o + k];
              if (data[o + k] > hi[k]) hi[k] = data[o + k];
            }
        }
        if ((i & 255) === 255 && due()) yield;
      }
      at += w;
    }
    baked.push({
      data,
      size,
      n,
      names,
      sizes,
      index: geometry.index.array,
      material,
      part: p,
      loose: !!parts[p].loose,
      flip: m.determinant() < 0
    });
    if (due()) yield;
  }
  if (!baked.length || !(hi[0] > lo[0])) return null;
  const ax = hi[0] - lo[0] >= hi[1] - lo[1] ? 0 : 1,
    bx = 1 - ax,
    cx = 2,
    len = hi[ax] - lo[ax],
    shape = { ax, bx, cx, lo, hi };
  // how wide and high it is along its length
  const bins = new Float64Array(BINS * 5);
  for (let i = 0; i < BINS; i++) bins.set([0, Infinity, -Infinity, Infinity, -Infinity], i * 5);
  for (const { data, size, n } of baked)
    for (let i = 0; i < n; i++) {
      const o = i * size,
        b = Math.max(0, Math.min(BINS - 1, Math.floor(((data[o + ax] - lo[ax]) / len) * BINS))) * 5,
        y = data[o + bx],
        z = data[o + cx];
      if (y < bins[b + 1]) bins[b + 1] = y;
      if (y > bins[b + 2]) bins[b + 2] = y;
      if (z < bins[b + 3]) bins[b + 3] = z;
      if (z > bins[b + 4]) bins[b + 4] = z;
      if ((i & 511) === 511 && due()) yield;
    }
  const cuts = chooseCuts(shape, bins, count, rand, vong),
    torn = (s, b, c) =>
      s.rough * (jag(b * s.grain, c * s.grain, s.seed) + 0.45 * jag(b * s.grain * 3.1 + 9, c * s.grain * 3.1, s.seed + 5)),
    plane = (s, b, c) => s.at + s.tb * (b - s.b) + s.tc * (c - s.c),
    // how far past a cut a point is, along the ship
    past = (s, d, o) => {
      const far = d[o + ax] - plane(s, d[o + bx], d[o + cx]);
      // (the break's teeth grow flatter away from it, so that this has no steps)
      return Math.abs(far) > s.rough * 4 ? far : far - torn(s, d[o + bx], d[o + cx]) * (1 - Math.abs(far) / (s.rough * 4));
    },
    // where the break runs, off its plane
    line = (s, b, c) => {
      const t = torn(s, b, c);
      return t / (1 + Math.abs(t) / (s.rough * 4));
    };
  const band = len * (vong ? 0.24 : 0.085),
    fine = len * 0.02;
  const pieces = Array.from({ length: count + 1 }, () => ({
    piles: new Map(),
    done: [],
    edge: new Pile(7, 6000, 12000),
    min: [Infinity, Infinity, Infinity],
    max: [-Infinity, -Infinity, -Infinity]
  }));
  const sections = cuts.map(() => []);
  const newPile = (P, b) => {
    const key = b.material.uuid + b.names.join() + b.sizes.join() + b.loose;
    let q = P.piles.get(key);
    if (q && q.n > CHUNK) {
      P.done.push(q);
      q = null;
    }
    if (!q) {
      q = new Pile(b.size, 4000, 12000);
      Object.assign(q, { names: b.names, sizes: b.sizes, part: b.part, runs: b.loose ? [] : null });
      P.piles.set(key, q);
    }
    return q;
  };
  const edgeCorner = (P, d, o, near, s) => {
    const E = P.edge;
    E.room(1, 1);
    const q = E.n * 7;
    E.data[q] = d[o];
    E.data[q + 1] = d[o + 1];
    E.data[q + 2] = d[o + 2];
    E.data[q + 3] = near;
    E.data[q + 4] = KIND.plating;
    E.data[q + 5] = s;
    E.data[q + 6] = 1 / len;
    E.index[E.i++] = E.n++;
  };
  // a loose triangle's vertices, for cutting: a stack of rows, reused
  let work = new Float32Array(0);
  for (const b of baked) {
    const { data, size, n, index, flip } = b,
      far = cuts.map(() => new Float32Array(n)),
      side = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < cuts.length; k++) {
        const d = past(cuts[k], data, i * size);
        far[k][i] = d;
        if (d > 0) side[i]++;
      }
      if ((i & 255) === 255 && due()) yield;
    }
    const piles = pieces.map(P => newPile(P, b)),
      // where a part that a ship may have lost starts and ends in the mesh, so that it can be left out
      starts = b.loose && piles.map(q => [q, q.n, q.i]),
      maps = pieces.map(() => new Int32Array(n).fill(-1));
    if (work.length < size * 64) work = new Float32Array(size * 64);
    const loose = (p, o) => {
      // a vertex made by cutting, on piece p
      const q = piles[p];
      q.room(1, 1);
      q.data.set(work.subarray(o, o + size), q.n * size);
      q.index[q.i++] = q.n++;
    };
    const blend = (to, i, j, t) => {
      for (let k = 0; k < size; k++) work[to + k] = work[i + k] + (work[j + k] - work[i + k]) * t;
    };
    const longest = (i, j) => Math.hypot(work[i] - work[j], work[i + 1] - work[j + 1], work[i + 2] - work[j + 2]);
    // cuts the triangle at rows i, j, k of the stack; `top` is the first free row
    const cut = (i, j, k, top, depth) => {
      let near = null,
        least = Infinity;
      for (const s of cuts) {
        const a = past(s, work, i),
          c = past(s, work, j),
          d = past(s, work, k),
          m = a > 0 !== c > 0 || a > 0 !== d > 0 ? 0 : Math.min(Math.abs(a), Math.abs(c), Math.abs(d));
        if (m < least) {
          least = m;
          near = [s, a, c, d];
        }
      }
      const [s, a, c, d] = near,
        ab = longest(i, j),
        bc = longest(j, k),
        ca = longest(k, i),
        most = Math.max(ab, bc, ca);
      if (depth < 9 && most > fine && least < Math.max(s.rough, most * 0.5)) {
        const m = top,
          up = top + size;
        if (most === ab) {
          blend(m, i, j, 0.5);
          cut(i, m, k, up, depth + 1);
          cut(m, j, k, up, depth + 1);
        } else if (most === bc) {
          blend(m, j, k, 0.5);
          cut(i, j, m, up, depth + 1);
          cut(i, m, k, up, depth + 1);
        } else {
          blend(m, k, i, 0.5);
          cut(i, j, m, up, depth + 1);
          cut(m, j, k, up, depth + 1);
        }
        return;
      }
      const put = (p, x, y, z, dx, dy, dz) => {
        for (const [o, w] of [
          [x, dx],
          [y, dy],
          [z, dz]
        ]) {
          loose(p, o);
          if (Math.min(Math.abs(dx), Math.abs(dy), Math.abs(dz)) < band) edgeCorner(pieces[p], work, o, Math.abs(w) / band, p);
        }
      };
      const base = s.k,
        A = a > 0,
        C = c > 0,
        D = d > 0;
      if (A === C && C === D) return put(base + (A ? 1 : 0), i, j, k, a, c, d);
      // the corner that is alone on its side first
      let [x, y, z, dx, dy, dz] = A !== C && A !== D ? [i, j, k, a, c, d] : C !== D && C !== A ? [j, k, i, c, d, a] : [k, i, j, d, a, c];
      const u = top,
        v = top + size;
      blend(u, x, y, dx / (dx - dy));
      blend(v, x, z, dx / (dx - dz));
      const one = base + (dx > 0 ? 1 : 0),
        two = base + (dx > 0 ? 0 : 1);
      sections[s.k].push(work[u + bx], work[u + cx], work[v + bx], work[v + cx]);
      put(one, x, u, v, dx, 0, 0);
      put(two, u, y, z, 0, dy, dz);
      put(two, u, z, v, 0, dz, 0);
    };
    for (let t = 0; t + 2 < index.length; t += 3) {
      if ((t & 127) < 3 && due()) yield;
      const i = index[t],
        j = index[t + (flip ? 2 : 1)],
        k = index[t + (flip ? 1 : 2)],
        p = side[i];
      let close = p !== side[j] || p !== side[k],
        glows = false;
      for (let c = 0; c < cuts.length; c++) {
        const F = far[c],
          m = Math.min(Math.abs(F[i]), Math.abs(F[j]), Math.abs(F[k]));
        if (m < band) glows = true;
        if (m < fine && Math.max(Math.abs(F[i] - F[j]), Math.abs(F[j] - F[k]), Math.abs(F[k] - F[i])) > fine * 3) close = true;
      }
      if (!close) {
        const q = piles[p],
          map = maps[p];
        q.room(3, 3);
        for (const v of [i, j, k]) {
          if (map[v] < 0) {
            q.data.set(data.subarray(v * size, v * size + size), q.n * size);
            map[v] = q.n++;
          }
          q.index[q.i++] = map[v];
        }
        if (glows)
          for (const v of [i, j, k]) {
            let near = Infinity;
            for (let c = 0; c < cuts.length; c++) near = Math.min(near, Math.abs(far[c][v]));
            edgeCorner(pieces[p], data, v * size, near / band, p);
          }
        if (q.n > CHUNK && !b.loose) {
          piles[p] = newPile(pieces[p], b);
          map.fill(-1);
        }
      } else {
        [i, j, k].forEach((v, r) => work.set(data.subarray(v * size, v * size + size), r * size));
        cut(0, size, size * 2, size * 3, 0);
      }
    }
    if (starts) for (const [q, n0, i0] of starts) if (q.i > i0) q.runs.push([b.part, n0, q.n, i0, q.i]);
    b.data = null;
    if (due()) yield;
  }
  // the openings
  const rims = pieces.map(() => []);
  for (const s of cuts) {
    yield* fillOpening(sections[s.k], s, { ax, bx, cx, len, plane, line, rand, vong, due, low: pieces[s.k], high: pieces[s.k + 1] });
    const S = sections[s.k];
    for (let i = 0; i < 28 && S.length; i++) {
      const o = Math.floor(rand() * (S.length / 4)) * 4,
        q = [0, 0, 0];
      q[bx] = S[o] * 0.9 + s.b * 0.1;
      q[cx] = S[o + 1] * 0.9 + s.c * 0.1;
      q[ax] = plane(s, q[bx], q[cx]);
      const way = [0, 0, 0];
      way[ax] = 1;
      rims[s.k].push(...q, ...way);
      way[ax] = -1;
      rims[s.k + 1].push(...q, ...way);
    }
    if (due()) yield;
  }
  const out = { len, lo, hi, ax, cuts: cuts.map(s => (s.at - lo[ax]) / len), breaks: [], pieces: [] };
  for (const s of cuts) {
    const at = new THREE.Vector3();
    at.setComponent(ax, s.at).setComponent(bx, s.b).setComponent(cx, s.c);
    out.breaks.push(at);
  }
  for (let p = 0; p < pieces.length; p++) {
    const P = pieces[p],
      meshes = [];
    for (const q of [...P.done, ...P.piles.values()]) {
      if (!q.i) continue;
      const geometry = new THREE.BufferGeometry(),
        box = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
      let at = 0;
      for (let a = 0; a < q.names.length; a++) {
        const w = q.sizes[a],
          to = new Float32Array(q.n * w);
        for (let i = 0, o = at; i < q.n; i++, o += q.size) {
          for (let k = 0; k < w; k++) to[i * w + k] = q.data[o + k];
          if (a === 0)
            for (let k = 0; k < 3; k++) {
              if (to[i * w + k] < box.min[k]) box.min[k] = to[i * w + k];
              if (to[i * w + k] > box.max[k]) box.max[k] = to[i * w + k];
            }
          if ((i & 1023) === 1023 && due()) yield;
        }
        geometry.setAttribute(q.names[a], new THREE.BufferAttribute(to, w));
        at += w;
      }
      const index = q.n > 65535 ? new Uint32Array(q.i) : new Uint16Array(q.i);
      index.set(q.index.subarray(0, q.i));
      geometry.setIndex(new THREE.BufferAttribute(index, 1));
      bound(geometry, box);
      for (let k = 0; k < 3; k++) {
        P.min[k] = Math.min(P.min[k], box.min[k]);
        P.max[k] = Math.max(P.max[k], box.max[k]);
      }
      meshes.push({ geometry, part: q.part, runs: q.runs });
      if (due()) yield;
    }
    const E = P.edge;
    let edge = null;
    if (E.i) {
      edge = new THREE.BufferGeometry();
      const position = new Float32Array(E.n * 3),
        look = new Float32Array(E.n * 4);
      for (let i = 0; i < E.n; i++) {
        position.set(E.data.subarray(i * 7, i * 7 + 3), i * 3);
        look.set(E.data.subarray(i * 7 + 3, i * 7 + 7), i * 4);
        if ((i & 511) === 511 && due()) yield;
      }
      edge.setAttribute('position', new THREE.BufferAttribute(position, 3));
      edge.setAttribute('look', new THREE.BufferAttribute(look, 4));
      edge.setIndex(new THREE.BufferAttribute(E.n > 65535 ? E.index.slice(0, E.i) : new Uint16Array(E.index.subarray(0, E.i)), 1));
      bound(edge, P);
    }
    if (meshes.length)
      out.pieces.push({
        centre: new THREE.Vector3(...P.min.map((v, k) => (v + P.max[k]) / 2)),
        meshes,
        edge,
        rims: rims[p]
      });
    if (due()) yield;
  }
  return out;
}

/** The turrets' mesh of a piece without those in `lost`; null if none is left. */
export function without({ geometry, runs }, lost) {
  const kept = runs.filter(r => !lost.has(r[0]));
  if (!kept.length) return null;
  const out = new THREE.BufferGeometry(),
    many = kept.reduce((n, r) => n + r[2] - r[1], 0),
    index = new Uint32Array(kept.reduce((n, r) => n + r[4] - r[3], 0));
  for (const [name, a] of Object.entries(geometry.attributes)) {
    const to = new Float32Array(many * a.itemSize);
    let n = 0;
    for (const [, from, end] of kept) {
      to.set(a.array.subarray(from * a.itemSize, end * a.itemSize), n * a.itemSize);
      n += end - from;
    }
    out.setAttribute(name, new THREE.BufferAttribute(to, a.itemSize));
  }
  let n = 0,
    i = 0;
  for (const [, from, end, i0, i1] of kept) {
    for (let k = i0; k < i1; k++) index[i++] = geometry.index.array[k] - from + n;
    n += end - from;
  }
  out.setIndex(new THREE.BufferAttribute(index, 1));
  out.boundingBox = geometry.boundingBox;
  out.boundingSphere = geometry.boundingSphere;
  return out;
}

function bound(geometry, { min, max }) {
  geometry.boundingBox = new THREE.Box3(new THREE.Vector3(...min), new THREE.Vector3(...max));
  geometry.boundingSphere = geometry.boundingBox.getBoundingSphere(new THREE.Sphere());
  geometry.boundingSphere.radius *= 1.05; // (what sticks out of the opening)
}

// The torn decks across an opening, and girders. As hullbreak.js's caps: row by row between the outermost points of the section, but
// not over a gap that the columns show, and sunk into the piece away from its rim.
function* fillOpening(S, s, { ax, bx, cx, len, plane, line, rand, vong, due, low, high }) {
  let b0 = Infinity,
    b1 = -Infinity,
    c0 = Infinity,
    c1 = -Infinity;
  for (let i = 0; i < S.length; i += 2) {
    b0 = Math.min(b0, S[i]);
    b1 = Math.max(b1, S[i]);
    c0 = Math.min(c0, S[i + 1]);
    c1 = Math.max(c1, S[i + 1]);
  }
  const wide = b1 - b0,
    high_ = c1 - c0;
  if (!(wide > 0) || !(high_ > 0)) return;
  const span = Math.max(wide, high_),
    rows = Math.max(8, Math.min(34, Math.round((40 * high_) / span))),
    cols = Math.max(8, Math.min(44, Math.round((44 * wide) / span))),
    left = new Float32Array(rows + 1).fill(Infinity),
    right = new Float32Array(rows + 1).fill(-Infinity),
    foot = new Float32Array(cols + 1).fill(Infinity),
    head = new Float32Array(cols + 1).fill(-Infinity);
  for (let i = 0; i < S.length; i += 4) {
    if ((i & 255) === 0 && due()) yield;
    const steps = 1 + Math.ceil(Math.max((Math.abs(S[i + 2] - S[i]) / wide) * cols, (Math.abs(S[i + 3] - S[i + 1]) / high_) * rows) * 2);
    for (let q = 0; q <= steps; q++) {
      const b = S[i] + ((S[i + 2] - S[i]) * q) / steps,
        c = S[i + 1] + ((S[i + 3] - S[i + 1]) * q) / steps,
        r = Math.round(((c - c0) / high_) * rows),
        l = Math.round(((b - b0) / wide) * cols);
      left[r] = Math.min(left[r], b);
      right[r] = Math.max(right[r], b);
      foot[l] = Math.min(foot[l], c);
      head[l] = Math.max(head[l], c);
    }
  }
  const good = r => r >= 0 && r <= rows && right[r] > left[r];
  const at = [0, 0, 0];
  for (const [P, into] of [
    [low, -1],
    [high, 1]
  ]) {
    const E = P.edge,
      put = (b, c, sunk, kind, x, y) => {
        E.room(1, 1);
        at[bx] = b;
        at[cx] = c;
        at[ax] = plane(s, b, c) + line(s, b, c) + into * sunk;
        E.data.set([at[0], at[1], at[2], x, kind, y, 1 / len], E.n * 7);
        return E.n++;
      };
    const ids = [];
    for (let r = 0; r <= rows; r++) {
      if (due()) yield;
      for (let l = 0; l <= cols; l++) {
        if (!good(r)) {
          ids.push(-1);
          continue;
        }
        const c = c0 + (r / rows) * high_,
          b = left[r] + ((right[r] - left[r]) * l) / cols,
          rim = l === 0 || l === cols || !good(r - 1) || !good(r + 1),
          deep = rim ? 0.001 : 0.012 + 0.05 * rand() * rand() + 0.02 * (r % 3 === 0 ? 0 : 1);
        ids.push(put(b, c, Math.min(deep * len, span * 0.3), KIND.decks, (b - b0) / span, (c - c0) / span));
      }
    }
    for (let r = 0; r < rows; r++) {
      if (due()) yield;
      for (let l = 0; l < cols; l++) {
        const q = r * (cols + 1) + l,
          four = [ids[q], ids[q + 1], ids[q + cols + 1], ids[q + cols + 2]];
        if (four.some(v => v < 0)) continue;
        const b = (E.data[four[0] * 7 + bx] + E.data[four[3] * 7 + bx]) / 2,
          c = (E.data[four[0] * 7 + cx] + E.data[four[3] * 7 + cx]) / 2,
          n = Math.max(0, Math.min(cols, Math.round(((b - b0) / wide) * cols)));
        if (head[n] > foot[n] && (c < foot[n] - high_ / rows || c > head[n] + high_ / rows)) continue;
        E.room(0, 6);
        for (const v of [0, 1, 2, 2, 1, 3]) E.index[E.i++] = four[v];
      }
    }
    for (let g = 0; g < (vong ? 9 : 22); g++) {
      const r = 1 + Math.floor(rand() * (rows - 1));
      if (!good(r)) continue;
      const c = c0 + (r / rows) * high_,
        b = left[r] + (right[r] - left[r]) * (0.06 + 0.88 * rand()),
        long = Math.min(len * (0.015 + 0.05 * rand()), span * 0.35),
        thick = (vong ? 0.012 : 0.0035) * len * (0.5 + rand()),
        lean = (rand() - 0.5) * long * 0.9,
        rise = (rand() - 0.5) * long * 0.9;
      for (const turn of [0, 1]) {
        const db = turn ? 0 : thick,
          dc = turn ? thick : 0,
          q = [
            put(b - db, c - dc, len * 0.02, KIND.girder, 0, g),
            put(b + db, c + dc, len * 0.02, KIND.girder, 0, g),
            put(b + lean - db * 0.4, c + rise - dc * 0.4, -long, KIND.girder, 1, g),
            put(b + lean + db * 0.4, c + rise + dc * 0.4, -long, KIND.girder, 1, g)
          ];
        E.room(0, 6);
        for (const v of [0, 1, 2, 2, 1, 3]) E.index[E.i++] = q[v];
      }
    }
  }
}

/** Points on the hull and the way out of it there, for the chain of explosions: six numbers each, in the ship's space. */
export function hullSpots(obj, parts, count, rand) {
  const out = [];
  let all = 0;
  for (const p of parts) all += p.geometry.index.count;
  for (let i = 0; i < count && all; i++) {
    let pick = rand() * all,
      p = parts[0];
    for (p of parts) if ((pick -= p.geometry.index.count) <= 0) break;
    const v = p.geometry.index.array[Math.floor(rand() * p.geometry.index.count)],
      { position, normal } = p.geometry.attributes;
    placeIn(obj, p.mesh, _m);
    _v.fromBufferAttribute(position, v).applyMatrix4(_m);
    out.push(_v.x, _v.y, _v.z);
    if (normal) _v.fromBufferAttribute(normal, v).transformDirection(_m);
    else _v.set(0, 0, 1);
    out.push(_v.x, _v.y, _v.z);
  }
  return out;
}
