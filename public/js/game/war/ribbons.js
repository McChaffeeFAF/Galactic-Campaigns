// Galactic War fork (GPL-3.0-or-later): one mesh of camera-facing ribbons and flat squares, filled anew each frame, for the war's
// drawn weapon effects (devourfx.js, shadowfx.js): a whole effect in one draw call. Each vertex carries `look`: what kind of thing it
// is, its strength, its place along the ribbon and a number of its own; the shader draws each kind.
//
// The colour is added and alpha takes away what is behind, so a kind can be light, dark or both.
import * as THREE from 'three';

export const rnd = (a, b) => a + Math.random() * (b - a);
export const smooth = x => x * x * (3 - 2 * x);
export const clamp01 = x => Math.max(0, Math.min(1, x));
export const jagged = steps => Array.from({ length: steps }, () => new THREE.Vector3(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)));
export const shake = jag => {
  for (const j of jag) j.set(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1));
};
/** Adds a bolt's bend at point `i` to `p`: a slow kink over every `every` points, and a small one of its own. */
export function kink(p, jag, i, every, slow, fast) {
  const a = Math.floor(i / every) * every,
    b = Math.min(jag.length - 1, a + every),
    t = (i - a) / every;
  return p
    .addScaledVector(jag[a], slow * (1 - t))
    .addScaledVector(jag[b], slow * t)
    .addScaledVector(jag[i], fast);
}
export const line = steps => Array.from({ length: steps }, () => new THREE.Vector3());

const _side = new THREE.Vector3(),
  _along = new THREE.Vector3(),
  _at = new THREE.Vector3(),
  _back = new THREE.Vector3(),
  _on = new THREE.Vector3();

export class Ribbons {
  constructor(scene, most, vertexShader, fragmentShader) {
    this.most = most;
    this.time = 0;
    this.n = this.i = 0;
    this.cam = new THREE.Vector3();
    this.right = new THREE.Vector3();
    this.up = new THREE.Vector3();
    const g = (this.geometry = new THREE.BufferGeometry());
    const put = (name, size) => {
      const a = new THREE.BufferAttribute(new Float32Array(most * size), size);
      a.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(name, a);
      return a.array;
    };
    this.position = put('position', 3);
    this.uv = put('uv', 2);
    this.look = put('look', 4);
    this.index = new THREE.BufferAttribute(new Uint16Array(most * 3), 1);
    this.index.setUsage(THREE.DynamicDrawUsage);
    g.setIndex(this.index);
    this.material = new THREE.ShaderMaterial({
      uniforms: { time: { value: 0 } },
      vertexShader,
      fragmentShader,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor
    });
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 7;
    scene.add(this.mesh);
  }

  begin(dt, camera) {
    this.time = (this.time + dt) % 1000;
    this.material.uniforms.time.value = this.time;
    this.n = this.i = 0;
    camera.getWorldPosition(this.cam);
    this.right.setFromMatrixColumn(camera.matrixWorld, 0);
    this.up.setFromMatrixColumn(camera.matrixWorld, 1);
  }

  end() {
    this.geometry.setDrawRange(0, this.i);
    this.mesh.visible = this.i > 0;
    if (!this.i) return;
    // only the vertices of this frame are sent, not the whole of the buffers
    for (const name of ['position', 'uv', 'look']) {
      const a = this.geometry.attributes[name];
      a.clearUpdateRanges();
      a.addUpdateRange(0, this.n * a.itemSize);
      a.needsUpdate = true;
    }
    this.index.clearUpdateRanges();
    this.index.addUpdateRange(0, this.i);
    this.index.needsUpdate = true;
  }

  /** A ribbon through the first `count` points, `width(0..1)` to either side of the middle. */
  ribbon(points, count, width, kind, power, own) {
    if (this.n + count * 2 > this.most || !(power > 0.01)) return;
    for (let i = 0; i < count; i++) {
      const p = points[i],
        v = i / (count - 1),
        k = this.n++,
        l = this.n++;
      _along.subVectors(points[Math.min(count - 1, i + 1)], points[Math.max(0, i - 1)]);
      _side.subVectors(this.cam, p).cross(_along);
      // narrower at a sharp bend, where a wide ribbon would fold over itself
      let bend = 1;
      if (i && i < count - 1) {
        _back.subVectors(p, points[i - 1]);
        _on.subVectors(points[i + 1], p);
        bend = Math.max(0.35, _back.dot(_on) / (Math.sqrt(_back.lengthSq() * _on.lengthSq()) || 1));
      }
      _side.multiplyScalar((width(v) * bend) / (_side.length() || 1));
      this.vertex(k, _at.addVectors(p, _side), 1, v, kind, power, v, own);
      this.vertex(l, _at.subVectors(p, _side), -1, v, kind, power, v, own);
      if (i) this.quad(k - 2, l - 2, k, l);
    }
  }

  /** A square of half-size `r` round `p`, across `x` and `y`; `from`: where its uv starts up the y axis (0 for the far half only). */
  square(p, r, kind, power, along, own, x = this.right, y = this.up, from = -1, to = 1) {
    if (this.n + 4 > this.most || !(power > 0.005) || !(r > 0)) return;
    const k = this.n;
    this.n += 4;
    let j = 0;
    for (const v of [from, to])
      for (const u of [-1, 1])
        this.vertex(
          k + j++,
          _at
            .copy(p)
            .addScaledVector(x, u * r)
            .addScaledVector(y, v * r),
          u,
          v,
          kind,
          power,
          along,
          own
        );
    this.quad(k, k + 1, k + 2, k + 3);
  }

  vertex(k, p, ux, uy, kind, power, along, own) {
    this.position[k * 3] = p.x;
    this.position[k * 3 + 1] = p.y;
    this.position[k * 3 + 2] = p.z;
    this.uv[k * 2] = ux;
    this.uv[k * 2 + 1] = uy;
    const o = k * 4;
    this.look[o] = kind;
    this.look[o + 1] = power;
    this.look[o + 2] = along;
    this.look[o + 3] = own;
  }

  quad(a, b, c, d) {
    const x = this.index.array;
    x[this.i++] = a;
    x[this.i++] = b;
    x[this.i++] = c;
    x[this.i++] = c;
    x[this.i++] = b;
    x[this.i++] = d;
  }
}
