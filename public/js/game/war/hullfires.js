// Galactic War fork (GPL-3.0-or-later): the fire that badly hurt ships vent from the worst of their wounds (hullscars.js, DESIGN.md
// §6 decision 286): torn tongues of burning gas that come in gasps, their glow on the hull, and sparks; dark
// steam and a few embers from the living coral of the Yuuzhan Vong. All in one draw call (ribbons.js),
// and nothing of it is remembered from one frame to the next: each jet is what its number and the time make it.
import * as THREE from 'three';
import { Ribbons, line, smooth } from './ribbons.js';
import { ASTERN, shownTurn } from './shownpose.js';

const MOST = 12000; // vertices
const [JET, GLOW, SPARK, STEAM, SMOKE] = [0, 1, 2, 3, 4];
const POINTS = 9,
  TONGUES = 3,
  SPARKS = 6,
  EMBERS = 2;
// true to size a fire is a glowing dot from where battles are fought: from `near` on it is drawn larger, up to `most` times at `far`
const GROWN = { near: 600, far: 2200, most: 2.4, ship: 0.4 }; // (and never larger than that part of its ship's radius)

/** What glowing metal and burning gas look like at a heat of 0 to 1; hsHash and hsNoise in three dimensions. Of both shaders. */
export const hotNoise = `
float hsHash(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float hsNoise(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  vec2 e = vec2(1.0, 0.0);
  return mix(mix(mix(hsHash(i), hsHash(i + e.xyy), f.x), mix(hsHash(i + e.yxy), hsHash(i + e.xxy), f.x), f.y),
    mix(mix(hsHash(i + e.yyx), hsHash(i + e.xyx), f.x), mix(hsHash(i + e.yxx), hsHash(i + e.xxx), f.x), f.y), f.z);
}
vec3 hsHot(float t) {
  vec3 c = mix(vec3(0.0), vec3(0.3, 0.05, 0.012), smoothstep(0.06, 0.3, t));
  c = mix(c, vec3(0.92, 0.31, 0.05), smoothstep(0.26, 0.55, t));
  return mix(mix(c, vec3(1.0, 0.62, 0.16), smoothstep(0.52, 0.78, t)), vec3(1.0, 0.93, 0.72), smoothstep(0.76, 1.05, t));
}`;

const vertexShader = `
attribute vec4 look; // war hull fires (how hullscarsgpu.js knows it): kind, strength, along, a number of its own
varying vec2 vUv; varying vec4 vLook;
void main() { vUv = uv; vLook = look; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

const fragmentShader = `
uniform float time;
varying vec2 vUv; varying vec4 vLook;
${hotNoise}
void main() {
  float kind = floor(vLook.x + 0.5), power = vLook.y, v = vLook.z, own = vLook.w, a = 0.0, r = length(vUv), x = vUv.x;
  vec3 c = vec3(0.0);
  if (kind == 0.0) {
    // tongues of burning gas: whole at the root, eaten through farther out until only rags are left, that fly off
    float up = v * 4.6 - time * (4.2 + 1.5 * own), sway = (hsNoise(vec3(up * 0.9, own * 50.0, time * 0.7)) - 0.5) * (0.3 + 1.5 * v);
    float q = x + sway, n = hsNoise(vec3(q * 1.5, up * 1.5, own * 90.0 + time * 0.5)), f = hsNoise(vec3(q * 3.8, up * 3.4, own * 70.0 - time * 0.8));
    float rag = n * 0.58 + f * 0.42, m = (1.0 - q * q * 1.5) * (1.12 - 0.62 * v) - (0.6 - rag) * (0.9 + 4.6 * v);
    float body = smoothstep(0.1, 0.34, m) * smoothstep(0.0, 0.2, v - 0.05 * x * x) * (1.0 - smoothstep(0.72, 1.0, v)) * (1.0 - smoothstep(0.7, 1.0, abs(x)));
    c = hsHot(0.28 + min(m, 1.0) * (0.72 - 0.36 * v)) * body;
    a = body * (0.55 + 0.2 * v);
  } else if (kind == 3.0) {
    // what living coral breathes out where it is torn: dark steam, lit red at the root, and thin enough at its edges for light to come through
    float up = v * 1.5 - time * (0.42 + 0.2 * own), q = x + (hsNoise(vec3(up * 1.2, own * 50.0, time * 0.25)) - 0.5) * 1.2 * v;
    float n = hsNoise(vec3(q * 1.6, up * 2.2, own * 90.0 + time * 0.2)) * 0.6 + hsNoise(vec3(q * 4.0, up * 5.0, own * 70.0 - time * 0.3)) * 0.4;
    float m = smoothstep(0.1, 0.75, (1.0 - q * q) * 0.95 + (n - 0.55) * (0.9 + 1.3 * v)) * smoothstep(0.0, 0.2, v) * (1.0 - smoothstep(0.3, 1.0, v)) * (1.0 - smoothstep(0.65, 1.0, abs(x)));
    a = m * (0.45 + 0.55 * smoothstep(0.3, 0.7, n)) * 0.88;
    c = (vec3(0.075, 0.058, 0.058) * n + vec3(0.42, 0.075, 0.016) * exp(-v * 14.0) * n
      + vec3(0.43, 0.31, 0.14) * smoothstep(0.02, 0.3, m) * (1.0 - 0.8 * smoothstep(0.3, 1.0, m)) * (1.0 - 0.6 * v)) * a; // a sickly light on its edges
  } else if (kind == 4.0) {
    // smoke, that is only drawn from far off: it tells of a fire too small to be seen as one
    float up = v * 2.2 - time * (0.5 + 0.2 * own), n = hsNoise(vec3(x * 1.7, up * 1.6, own * 60.0 + time * 0.2)) * 0.65 + hsNoise(vec3(x * 4.0, up * 3.6, own * 30.0)) * 0.35;
    a = smoothstep(0.15, 0.7, 1.0 - x * x + (n - 0.6) * (1.0 + v)) * (1.0 - smoothstep(0.7, 1.0, abs(x))) * smoothstep(0.04, 0.25, v) * (1.0 - smoothstep(0.35, 1.0, v)) * 0.75;
    c = (vec3(0.05, 0.046, 0.044) * n + vec3(0.5, 0.13, 0.02) * exp(-v * 7.0) * n) * a;
  } else if (kind == 1.0) {
    if (r >= 1.0) discard;
    c = vec3(1.0, 0.3, 0.05) * exp(-r * r * 4.5) * (1.0 - r) * 0.55;
  } else {
    c = mix(vec3(1.0, 0.36, 0.06), vec3(1.0, 0.85, 0.55), v * v) * (1.0 - x * x) * v * 1.2;
  }
  gl_FragColor = vec4(c * power, clamp(a * power, 0.0, 1.0));
}`;

const _q = new THREE.Quaternion(),
  _o = new THREE.Vector3(),
  _n = new THREE.Vector3(),
  _d = new THREE.Vector3(),
  _x = new THREE.Vector3(),
  _y = new THREE.Vector3();
const some = x => {
  const s = Math.sin(x) * 43758.5453;
  return s - Math.floor(s);
};
const jetWidth = v => 0.34 + 1.25 * v * (1.2 - v),
  steamWidth = v => 0.4 + 1.5 * v;

export class HullFires extends Ribbons {
  constructor(scene) {
    super(scene, MOST, vertexShader, fragmentShader);
    this.path = line(POINTS);
    this.short = line(2);
    this.wide = 1;
    this.across = v => this.wide * jetWidth(v);
    this.spread = v => this.wide * steamWidth(v);
    this.thin = () => this.wide;
  }

  /** Fire from a scar at a place of `object`'s own space, for this frame: how strong, 0 to 1; steam if it is `flesh`; its ship's radius. */
  vent(object, scar, strength, flesh, size) {
    const s = object.scale.x || 1,
      own = scar.own,
      r = scar.r * s;
    shownTurn(object, _q);
    _o.set(scar.x, scar.y, scar.z).multiply(object.scale).applyQuaternion(_q).add(object.position);
    const far = this.cam.distanceTo(_o),
      t = this.time;
    if (r < far * 0.002) return; // (a point or two of the picture)
    _n.set(scar.nx, scar.ny, scar.nz).normalize().applyQuaternion(_q);
    // it gasps: some seconds of fire, and then less
    const gasp = smooth(
        Math.min(1, Math.max(0, 0.68 + 0.6 * Math.sin(t * (0.55 + 0.4 * own) + own * 60) + 0.25 * Math.sin(t * 2.7 + own * 90)))
      ),
      power = strength * (0.6 + 0.4 * gasp),
      away = smooth(Math.min(1, Math.max(0, (far - GROWN.near) / (GROWN.far - GROWN.near)))),
      grown = Math.max(1, Math.min(1 + (GROWN.most - 1) * away, (size * GROWN.ship) / r)),
      R = r * grown,
      tongues = flesh ? 1 : TONGUES;
    // two ways along the hull, for each tongue to lean its own way
    _x.set(Math.abs(_n.z) < 0.8 ? 0 : 1, 0, Math.abs(_n.z) < 0.8 ? 1 : 0)
      .cross(_n)
      .normalize();
    _y.crossVectors(_n, _x);
    if (!flesh && away > 0) {
      // smoke behind the flames, that the ship leaves astern
      _d.set(...ASTERN).applyQuaternion(_q);
      for (let i = 0; i < POINTS; i++) {
        const v = i / (POINTS - 1);
        this.path[i]
          .copy(_o)
          .addScaledVector(_n, R * (0.3 + 1.7 * v * (1.6 - 0.6 * v)))
          .addScaledVector(_d, R * 3.2 * v * v)
          .addScaledVector(_y, Math.sin(v * 4 - t * 0.8 + own * 30) * R * 0.3 * v);
      }
      this.wide = R * 0.5;
      this.ribbon(this.path, POINTS, this.spread, SMOKE, strength * away, own);
    }
    for (let j = 0; j < tongues; j++) {
      const me = some(own * 17 + j * 5.3),
        round = me * 6.3 + j * 2.1,
        // each leaps and falls back many times a second, never two together
        leap = flesh ? 1 : 0.62 + 0.3 * Math.sin(t * (7 + 5 * me) + me * 40) + 0.2 * Math.sin(t * (17 + 6 * me) + me * 90),
        long = flesh ? R * (3.4 + 1.6 * gasp) : R * (1.05 + 1.5 * gasp) * (j ? 0.75 : 1.1) * leap,
        lean = flesh ? 0.25 : 0.2 + 0.35 * me,
        curl = flesh ? 0.16 : 0.2;
      for (let i = 0; i < POINTS; i++) {
        const v = i / (POINTS - 1),
          // bends run up it, wider and wider
          a = Math.sin(v * 5.5 - t * (flesh ? 1.1 : 6.5 + 2 * me) + me * 30) * curl * v + lean * v * v * Math.cos(round + t * 0.35),
          b = Math.sin(v * 4.3 - t * (flesh ? 0.9 : 5.2 + 2 * me) + me * 70) * curl * v + lean * v * v * Math.sin(round + t * 0.35);
        this.path[i]
          .copy(_o)
          .addScaledVector(_n, long * v - r * 0.06)
          .addScaledVector(_x, a * long + (j ? Math.cos(round) * R * 0.24 : 0))
          .addScaledVector(_y, b * long + (j ? Math.sin(round) * R * 0.24 : 0));
      }
      this.wide = Math.min(R * (flesh ? 0.62 : j ? 0.42 : 0.56), long * 0.3); // (a short one as wide would fold)
      this.ribbon(
        this.path,
        POINTS,
        flesh ? this.spread : this.across,
        flesh ? STEAM : JET,
        flesh ? strength * (0.55 + 0.45 * gasp) : power,
        me
      );
    }
    _d.copy(_o).addScaledVector(_n, r * 0.22); // its light lies on the hull
    this.square(
      _d,
      r * 1.7 * (flesh ? 1 : 0.6 + 0.4 * grown),
      GLOW,
      flesh ? power * 0.22 : power * (0.75 + 0.25 * Math.sin(t * 11 + own * 50) * Math.sin(t * 6.1)),
      0,
      own,
      _x,
      _y
    );
    if (r < far * 0.006) return;
    for (let i = flesh ? SPARKS - EMBERS : 0; i < SPARKS; i++) {
      const round = t * (flesh ? 0.3 : 1) * (0.5 + 0.5 * some(i * 3.1 + own * 9)) + i * 0.37 + own * 5,
        k = round - Math.floor(round),
        q = Math.floor(round) * 7.7 + i * 1.9 + own * 31;
      if (some(q) > 0.35 + 0.5 * gasp) continue;
      _d.set(some(q + 1) - 0.5, some(q + 2) - 0.5, some(q + 3) - 0.5)
        .multiplyScalar(1.5)
        .add(_n)
        .multiplyScalar(r * (flesh ? 2.5 : 3 + 4 * some(q + 4)));
      this.short[0].copy(_o).addScaledVector(_d, Math.max(0, k - 0.05));
      this.short[1].copy(_o).addScaledVector(_d, k);
      this.wide = Math.max(r * 0.022, far * 0.0006);
      this.ribbon(this.short, 2, this.thin, SPARK, strength * (1 - k) * (flesh ? 0.45 : 1), own);
    }
  }

  dispose() {
    this.mesh.removeFromParent();
    this.geometry.dispose();
    this.material.dispose();
  }
}
