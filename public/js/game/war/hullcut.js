// Galactic War fork (GPL-3.0-or-later): the triangles of a ship's drawn hull, and the piece of them round a place, for the scars
// that battle leaves on it (hullscars.js). The hull is read a little each frame (grow), and what is kept of it is only a box round
// every few triangles, so a cut looks at few of them. Everything is in the ship's own space, as its model stands at rest.
import * as THREE from 'three';

const CHUNK = 16; // triangles in a box
const FEW = 1200; // triangles of the hull in one cut: of more, the largest are kept
export const MOST = FEW * 21; // vertices one cut can give (a triangle cut to a cube has nine corners at most)

const _part = new THREE.Matrix4();

/**
 * The hull parts of a unit as it is drawn: see-through ones left out, and those that turn. So are those that go with a hard point, or
 * come where one went: a scar on them would hang in the air when they are gone, and all ships of a type share what is read here.
 */
function partsOf(unit) {
  const turning = new Set((unit.turrets || []).map(t => t.bone)),
    going = new Set((unit.hardpoints || []).flatMap(h => [h.destroyable ? h.part : null, h.decal])),
    parts = [];
  const walk = (node, matrix) => {
    if (!node.visible || going.has(node)) return;
    for (let b = node.userData.bone; b; b = b.parent) if (turning.has(b)) return;
    if (turning.has(node)) return;
    if (node.matrixAutoUpdate) node.updateMatrix();
    const m = new THREE.Matrix4().multiplyMatrices(matrix, node.matrix);
    if (node.isMesh) {
      const g = node.geometry,
        mat = node.material;
      if (mat?.transparent || !g?.index || g.attributes.skinIndex) return;
      parts.push({ pos: g.attributes.position.array, nrm: g.attributes.normal?.array || null, idx: g.index.array, m: m.elements });
    }
    for (const child of node.children) walk(child, m);
  };
  for (const child of unit.obj.children) walk(child, _part.identity());
  return parts;
}

// the triangles found for a cut, and the one being clipped
const MANY = 24000, // triangles looked at for one cut
  foundAt = new Int32Array(MANY * 2), // part, index
  foundBy = new Float32Array(MANY * 4), // size, the way it faces
  _t = new Float64Array(9),
  _n = new Float64Array(3),
  _at = new Float64Array(3);
let ringA = new Float64Array(3 * 16),
  ringB = new Float64Array(3 * 16);

export class Hull {
  constructor(unit) {
    this.parts = partsOf(unit);
    this.chunks = []; // part, first index
    this.boxes = [];
    this.part = this.next = 0;
    this.ready = !this.parts.length;
    this.triangles = 0;
  }

  /** Reads on for about `ms`. True once the whole hull is known. */
  grow(ms) {
    const until = performance.now() + ms;
    while (!this.ready) {
      const p = this.parts[this.part],
        end = Math.min(p.idx.length - (p.idx.length % 3), this.next + CHUNK * 3),
        m = p.m;
      let x0 = Infinity,
        y0 = Infinity,
        z0 = Infinity,
        x1 = -Infinity,
        y1 = -Infinity,
        z1 = -Infinity;
      for (let i = this.next; i < end; i++) {
        const k = p.idx[i] * 3,
          a = p.pos[k],
          b = p.pos[k + 1],
          c = p.pos[k + 2],
          x = m[0] * a + m[4] * b + m[8] * c + m[12],
          y = m[1] * a + m[5] * b + m[9] * c + m[13],
          z = m[2] * a + m[6] * b + m[10] * c + m[14];
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
        if (z < z0) z0 = z;
        if (z > z1) z1 = z;
      }
      if (end > this.next) {
        this.chunks.push(this.part, this.next, end);
        this.boxes.push(x0, y0, z0, x1, y1, z1);
        this.triangles += (end - this.next) / 3;
      }
      this.next = end;
      if (p.idx.length - end < 3) {
        this.next = 0;
        if (++this.part >= this.parts.length) {
          this.ready = true;
          this.boxes = Float32Array.from(this.boxes);
          this.chunks = Int32Array.from(this.chunks);
        }
      }
      if (performance.now() > until) break;
    }
    return this.ready;
  }

  /** Puts triangle `i` of a part in _t. */
  corners(p, i) {
    const { m, pos, idx } = p;
    for (let v = 0; v < 3; v++) {
      const k = idx[i + v] * 3,
        a = pos[k],
        b = pos[k + 1],
        c = pos[k + 2];
      _t[v * 3] = m[0] * a + m[4] * b + m[8] * c + m[12];
      _t[v * 3 + 1] = m[1] * a + m[5] * b + m[9] * c + m[13];
      _t[v * 3 + 2] = m[2] * a + m[6] * b + m[10] * c + m[14];
    }
  }

  /** Turns the triangle in _t so that its winding faces the way its corners' normals do; _n: that way. Gives its size. */
  face(p, i) {
    const ax = _t[3] - _t[0],
      ay = _t[4] - _t[1],
      az = _t[5] - _t[2],
      bx = _t[6] - _t[0],
      by = _t[7] - _t[1],
      bz = _t[8] - _t[2];
    let x = ay * bz - az * by,
      y = az * bx - ax * bz,
      z = ax * by - ay * bx;
    const size = Math.hypot(x, y, z) || 1e-12;
    if (p.nrm) {
      const { m, nrm, idx } = p;
      let a = 0,
        b = 0,
        c = 0;
      for (let v = 0; v < 3; v++) {
        const k = idx[i + v] * 3;
        a += nrm[k];
        b += nrm[k + 1];
        c += nrm[k + 2];
      }
      if (x * (m[0] * a + m[4] * b + m[8] * c) + y * (m[1] * a + m[5] * b + m[9] * c) + z * (m[2] * a + m[6] * b + m[10] * c) < 0) {
        x = -x;
        y = -y;
        z = -z;
        for (let k = 3; k < 6; k++) {
          const s = _t[k];
          _t[k] = _t[k + 3];
          _t[k + 3] = s;
        }
      }
    }
    _n[0] = x / size;
    _n[1] = y / size;
    _n[2] = z / size;
    return size / 2;
  }

  /** The place on the hull nearest to (x, y, z), into `out` with the way it faces; false when it is farther than `reach`. */
  nearest(x, y, z, reach, out) {
    const { boxes, chunks, parts } = this;
    let best = reach * reach,
      hit = false;
    // the nearest box first: most others are then too far to look into
    let first = -1,
      near = Infinity;
    const far = o => {
      const dx = Math.max(boxes[o] - x, 0, x - boxes[o + 3]),
        dy = Math.max(boxes[o + 1] - y, 0, y - boxes[o + 4]),
        dz = Math.max(boxes[o + 2] - z, 0, z - boxes[o + 5]);
      return dx * dx + dy * dy + dz * dz;
    };
    const look = c => {
      const p = parts[chunks[c * 3]];
      for (let i = chunks[c * 3 + 1]; i < chunks[c * 3 + 2]; i += 3) {
        this.corners(p, i);
        const d = closest(x, y, z);
        if (!(d < best) || !(this.face(p, i) > 1e-7)) continue;
        best = d;
        hit = true;
        out.x = _at[0];
        out.y = _at[1];
        out.z = _at[2];
        out.nx = _n[0];
        out.ny = _n[1];
        out.nz = _n[2];
      }
    };
    const count = chunks.length / 3;
    for (let c = 0; c < count; c++) {
      const d = far(c * 6);
      if (d < near) {
        near = d;
        first = c;
      }
    }
    if (first < 0 || near >= best) return false;
    look(first);
    for (let c = 0; c < count; c++) if (c !== first && far(c * 6) < best) look(c);
    return hit;
  }

  /**
   * Cuts what lies within `r` of place `at` (from nearest) and faces its way out of the hull. Writes corners to `position`, and to
   * `place` where each is from the middle, in radii; from vertex `from` on. Gives how many vertices, and turns `at` the way the
   * piece faces as a whole.
   */
  cut(at, r, position, place, from) {
    const work = this.cutting(at, r, position, place, from);
    for (;;) {
      const step = work.next();
      if (step.done) return step.value;
    }
  }

  /** The same a little at a time, that a frame can stop when it has done enough. One at once: they share their scratch room. */
  *cutting(at, r, position, place, from) {
    const { boxes, chunks, parts } = this,
      { x, y, z } = at;
    let sx = 0,
      sy = 0,
      sz = 0,
      n = 0,
      done = 0;
    for (let c = 0, o = 0; o < boxes.length; c += 3, o += 6) {
      if (boxes[o] > x + r || boxes[o + 3] < x - r || boxes[o + 1] > y + r || boxes[o + 4] < y - r) continue;
      if (boxes[o + 2] > z + r || boxes[o + 5] < z - r) continue;
      if (++done % 4 === 0) yield 0;
      const p = parts[chunks[c]];
      for (let i = chunks[c + 1]; i < chunks[c + 2]; i += 3) {
        this.corners(p, i);
        if (closest(x, y, z) > r * r) continue;
        const size = this.face(p, i);
        if (!(size > 1e-7)) continue;
        if (n >= MANY) break;
        const share = Math.min(size, r * r);
        foundAt[n * 2] = chunks[c];
        foundAt[n * 2 + 1] = i;
        foundBy[n * 4] = share;
        for (let j = 0; j < 3; j++) foundBy[n * 4 + 1 + j] = _n[j];
        n++;
        if (_n[0] * at.nx + _n[1] * at.ny + _n[2] * at.nz < 0.2) continue;
        sx += _n[0] * share;
        sy += _n[1] * share;
        sz += _n[2] * share;
      }
    }
    const l = Math.hypot(sx, sy, sz);
    if (l > 1e-9) {
      at.nx = sx / l;
      at.ny = sy / l;
      at.nz = sz / l;
    }
    // (the far side of a thin wing, and what is inside)
    yield 0;
    let kept = 0;
    for (let k = 0; k < n; k++) {
      const f = k * 4;
      if (foundBy[f + 1] * at.nx + foundBy[f + 2] * at.ny + foundBy[f + 3] * at.nz <= -0.2) continue;
      foundAt[kept * 2] = foundAt[k * 2];
      foundAt[kept * 2 + 1] = foundAt[k * 2 + 1];
      foundBy[kept++ * 4] = foundBy[f];
    }
    // too many: the smallest are left out
    let least = 0;
    if (kept > FEW) {
      yield 0;
      const sizes = new Float32Array(kept);
      for (let k = 0; k < kept; k++) sizes[k] = foundBy[k * 4];
      least = sizes.sort()[kept - FEW];
      yield 0;
    }
    let v = from,
      left = FEW;
    done = 0;
    for (let k = 0; k < kept; k++) {
      if (foundBy[k * 4] < least) continue;
      if (!left--) break;
      if (++done % 48 === 0) yield 0;
      const p = parts[foundAt[k * 2]],
        i = foundAt[k * 2 + 1];
      this.corners(p, i);
      this.face(p, i);
      const corners = clip(x, y, z, r);
      for (let e = 1; e + 1 < corners; e++) {
        for (const c of [0, e, e + 1])
          for (let j = 0; j < 3; j++) {
            place[v * 3 + j] = ringA[c * 3 + j];
            position[v * 3 + j] = ringA[c * 3 + j] * r + (j === 0 ? x : j === 1 ? y : z);
            if (j === 2) v++;
          }
      }
    }
    return v - from;
  }
}

/** Puts _t in ringA as places from (x, y, z) in radii, cut to the cube round it. How many corners are left. */
function clip(x, y, z, r) {
  let n = 3,
    whole = true;
  for (let v = 0; v < 3; v++) {
    ringA[v * 3] = (_t[v * 3] - x) / r;
    ringA[v * 3 + 1] = (_t[v * 3 + 1] - y) / r;
    ringA[v * 3 + 2] = (_t[v * 3 + 2] - z) / r;
    for (let j = 0; j < 3; j++) if (Math.abs(ringA[v * 3 + j]) > 1) whole = false;
  }
  if (whole) return 3;
  for (let j = 0; j < 3; j++)
    for (const side of [1, -1]) {
      let m = 0;
      for (let v = 0; v < n; v++) {
        const a = v * 3,
          b = ((v + 1) % n) * 3,
          da = 1 - side * ringA[a + j],
          db = 1 - side * ringA[b + j];
        if (da >= 0) {
          for (let k = 0; k < 3; k++) ringB[m * 3 + k] = ringA[a + k];
          m++;
        }
        if (da >= 0 !== db >= 0) {
          const t = da / (da - db);
          for (let k = 0; k < 3; k++) ringB[m * 3 + k] = ringA[a + k] + (ringA[b + k] - ringA[a + k]) * t;
          m++;
        }
      }
      [ringA, ringB] = [ringB, ringA];
      n = m;
      if (n < 3) return 0;
    }
  return n;
}

/** The place on the triangle in _t nearest to a point, into _at; how far it is, squared. (Ericson, Real-Time Collision Detection) */
function closest(px, py, pz) {
  const t = _t,
    abx = t[3] - t[0],
    aby = t[4] - t[1],
    abz = t[5] - t[2],
    acx = t[6] - t[0],
    acy = t[7] - t[1],
    acz = t[8] - t[2],
    apx = px - t[0],
    apy = py - t[1],
    apz = pz - t[2],
    d1 = abx * apx + aby * apy + abz * apz,
    d2 = acx * apx + acy * apy + acz * apz,
    d3 = d1 - (abx * abx + aby * aby + abz * abz),
    d4 = d2 - (acx * abx + acy * aby + acz * abz),
    d5 = d1 - (abx * acx + aby * acy + abz * acz),
    d6 = d2 - (acx * acx + acy * acy + acz * acz),
    va = d3 * d6 - d5 * d4,
    vb = d5 * d2 - d1 * d6,
    vc = d1 * d4 - d3 * d2;
  let v = 0,
    w = 0;
  if (d1 <= 0 && d2 <= 0);
  else if (d3 >= 0 && d4 <= d3) v = 1;
  else if (d6 >= 0 && d5 <= d6) w = 1;
  else if (vc <= 0 && d1 >= 0 && d3 <= 0) v = d1 / (d1 - d3);
  else if (vb <= 0 && d2 >= 0 && d6 <= 0) w = d2 / (d2 - d6);
  else if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    w = (d4 - d3) / (d4 - d3 + (d5 - d6));
    v = 1 - w;
  } else {
    const s = 1 / (va + vb + vc);
    v = vb * s;
    w = vc * s;
  }
  _at[0] = t[0] + abx * v + acx * w;
  _at[1] = t[1] + aby * v + acy * w;
  _at[2] = t[2] + abz * v + acz * w;
  return (_at[0] - px) ** 2 + (_at[1] - py) ** 2 + (_at[2] - pz) ** 2;
}
