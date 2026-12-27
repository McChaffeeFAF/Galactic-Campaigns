// Galactic War fork (GPL-3.0-or-later): what a shot does to the shield it meets (DESIGN.md §6 decision 286): thin rings of light that
// spread from there over the shield's curve and are gone in half a second. A shield is taken to be curved as an egg
// round the ship, and to lie where the shot was stopped. The Yuuzhan Vong have no such shields: their voids do this
// (vongshots.js).
//
// All ripples are one draw call: one disc, drawn once for each with its place, its shield and its ship's pose, and bent over the
// shield by the shader below. Pictures only: it may use Math.random, and nothing in the battle reads it. render.js owns one of
// these and tells it of each hit on a shield.
import * as THREE from 'three';
import { shownTurn } from './shownpose.js';

export const RIPPLES = {
  all: 120,
  ship: 7, // on one ship at once
  gap: 0.06, // seconds between two on one ship
  life: 0.72,
  smallest: 24, // radius of the smallest ship that shows any
  faint: 10 // hits smaller than this (render.js's hit: 6 to 40) show on small ships only
};
const RINGS = 9,
  ROUND = 26;

const vertexShader = `
attribute vec4 spot; attribute vec4 egg; attribute vec4 turn; attribute vec4 ship; // war shield ripples (how shieldripplesgpu.js knows it)
varying vec2 vUv; varying vec4 vLook; // facing (below 0: away from the eye), age, strength, a number of its own
vec3 about(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
void main() {
  vec3 half2 = egg.xyz * egg.xyz, n = normalize(spot.xyz / half2);
  vec3 x = normalize(cross(abs(n.z) < 0.8 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0), n)), y = cross(n, x);
  vec3 p = spot.xyz + (x * position.x + y * position.y) * spot.w;
  p /= length(p / egg.xyz);
  vec4 view = viewMatrix * vec4(ship.xyz + about(turn, p), 1.0);
  vec3 away = (viewMatrix * vec4(about(turn, normalize(p / half2)), 0.0)).xyz;
  vUv = position.xy;
  vLook = vec4(-dot(away, normalize(view.xyz)), egg.w, floor(ship.w) / 100.0, fract(ship.w));
  gl_Position = projectionMatrix * view;
  // the hull may come through its shield there: seen as if somewhat nearer, but not through a whole ship
  vec4 near = projectionMatrix * vec4(view.xyz * (1.0 - min(0.3, spot.w * 0.95 / length(view.xyz))), 1.0);
  if (near.w > 0.0) gl_Position.z = near.z / near.w * gl_Position.w;
}`;

const fragmentShader = `
varying vec2 vUv; varying vec4 vLook;
float srHash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float srNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(srHash(i), srHash(i + vec2(1.0, 0.0)), f.x), mix(srHash(i + vec2(0.0, 1.0)), srHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float srRing(float x, float w) { return exp(-x * x / (w * w)); }
void main() {
  float r = length(vUv), k = vLook.y, own = vLook.w, px = fwidth(r);
  if (r >= 1.0 || k >= 1.0) discard;
  float left = 1.0 - k, front = 0.95 * (1.0 - left * left), wide = max(0.017 + 0.03 * k, px * 1.1);
  vec2 dir = vUv / max(r, 0.001);
  float ragged = srNoise(dir * 1.7 + own * 40.0), shimmer = srNoise(vUv * 9.0 + own * 70.0 - dir * k * 5.0);
  float x = r - front - (ragged - 0.5) * 0.05 * k;
  // the first ring sharp, two after it ever weaker, and a breath of light within them
  float rings = srRing(x, wide) + 0.5 * srRing(x + 0.13 + 0.05 * k, wide * 1.2) + 0.25 * srRing(x + 0.27 + 0.09 * k, wide * 1.5);
  float film = (1.0 - smoothstep(-0.22, 0.0, x)) * exp(x * 3.2) * (0.35 + 0.9 * shimmer);
  float flash = exp(-r * r * 60.0) * max(0.0, 1.0 - k * 3.2);
  float edge = 1.0 - smoothstep(0.8, 1.0, r), rim = mix(1.35, 0.75, abs(vLook.x)) * mix(0.2, 1.0, smoothstep(-0.25, 0.1, vLook.x));
  float fade = pow(left, 1.25) * edge * vLook.z;
  float line = rings * (0.55 + 0.75 * ragged) * rim * fade * sqrt((0.017 + 0.03 * k) / wide), haze = film * 0.2 * rim * fade;
  vec3 c = vec3(0.3, 0.58, 1.0) * (line * 1.05 + haze) + vec3(0.8, 0.93, 1.0) * (line * line * 0.7 + flash * 0.95 * vLook.z);
  gl_FragColor = vec4(c, clamp(line * 0.6 + haze * 0.45 + flash * 0.5, 0.0, 0.8));
}`;

const disc = () => {
  const at = [0, 0, 0],
    index = [];
  for (let i = 1; i <= RINGS; i++)
    for (let j = 0; j < ROUND; j++) {
      const a = (j / ROUND) * Math.PI * 2;
      // (the corners a little out, that the round of the shader is whole)
      const r = (i / RINGS) * (i === RINGS ? 1 / Math.cos(Math.PI / ROUND) : 1);
      at.push(Math.cos(a) * r, Math.sin(a) * r, 0);
      const k = 1 + (i - 1) * ROUND + j,
        l = 1 + (i - 1) * ROUND + ((j + 1) % ROUND);
      if (i === 1) index.push(0, k, l);
      else index.push(k - ROUND, k, l, k - ROUND, l, l - ROUND);
    }
  return [at, index];
};

const _p = new THREE.Vector3(),
  _q = new THREE.Quaternion(),
  _c = new THREE.Vector3();

export class ShieldRipples {
  constructor(scene) {
    this.list = [];
    this.ships = new WeakMap(); // a ship -> { egg, middle, last: when it last rippled }
    this.time = 1;
    const g = (this.geometry = new THREE.InstancedBufferGeometry()),
      [at, index] = disc();
    g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
    g.setIndex(index);
    this.sent = ['spot', 'egg', 'turn', 'ship'].map(name => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(RIPPLES.all * 4), 4);
      a.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(name, a);
      return a;
    });
    this.arrays = this.sent.map(a => a.array);
    g.instanceCount = 0;
    this.material = new THREE.ShaderMaterial({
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
    this.mesh.renderOrder = 4.5; // over the shield's own mesh
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  /** The egg a ship's shield is: half its length each way, in the ship's own space without its scale, and its middle. */
  shieldOf(u) {
    let s = this.ships.get(u);
    if (s) return s;
    const { min, max } = u.model.box,
      k = u.scale || 1;
    const egg = [(max.x - min.x) / 2, (max.y - min.y) / 2, (max.z - min.z) / 2].map(x => x * k * 1.04),
      most = Math.max(...egg);
    s = {
      egg: egg.map(x => Math.max(x, most * 0.45)),
      // (a ship's hull lies about the height it is held at; its box may reach far over that, to a bridge)
      middle: new THREE.Vector3((min.x + max.x) / 2, (min.y + max.y) / 2, Math.max(min.z, Math.min(max.z, 0))).multiplyScalar(k),
      last: -1,
      live: 0
    };
    this.ships.set(u, s);
    return s;
  }

  /** A shot is stopped by the shield of `u` at a place; `size`: how hard it hit, 6 to 40. */
  hit(u, x, y, z, size = 24) {
    if (!u || u.dead || u.isSquad || !u.model || !u.obj?.visible || !(u.visualRadius >= RIPPLES.smallest)) return;
    if (size < RIPPLES.faint && u.visualRadius > 90) return;
    const s = this.shieldOf(u);
    if (this.time - s.last < RIPPLES.gap || s.live >= RIPPLES.ship || this.list.length >= RIPPLES.all) return;
    s.last = this.time;
    _p.set(x, y, z ?? u.z)
      .sub(u.obj.position)
      .applyQuaternion(shownTurn(u.obj, _q).invert())
      .sub(s.middle);
    const off = _p.clone().add(s.middle),
      [a, b, c] = s.egg;
    let far = Math.hypot(_p.x / a, _p.y / b, _p.z / c);
    if (far < 0.05) {
      _p.set(0, 0, c);
      far = 1;
    }
    // it lies as the egg does that way out, but at the place itself: `off` from the egg to there
    _p.divideScalar(far);
    off.sub(_p);
    const hard = Math.min(1, Math.max(0, (size - 6) / 34));
    s.live++;
    this.list.push({
      u,
      s,
      x: _p.x,
      y: _p.y,
      z: _p.z,
      off,
      r: Math.min(4.3 * Math.sqrt(u.visualRadius), u.visualRadius * 0.75) * (0.7 + 0.45 * hard) * (0.9 + 0.2 * Math.random()),
      power: Math.round((0.6 + 0.4 * hard) * 100),
      own: Math.random() * 0.99,
      age: 0
    });
  }

  update(dt) {
    this.time += dt;
    const { list } = this;
    if (!list.length && !this.mesh.visible) return;
    const [at, egg, turn, ship] = this.arrays;
    let n = 0,
      kept = 0;
    for (const o of list) {
      o.age += dt;
      const { u, s } = o;
      if (o.age >= RIPPLES.life || u.dead || !u.obj?.parent) {
        s.live--;
        continue;
      }
      list[kept++] = o;
      if (!u.obj.visible || u.hyper) continue;
      const k = n++ * 4,
        q = shownTurn(u.obj, _q);
      at[k] = o.x;
      at[k + 1] = o.y;
      at[k + 2] = o.z;
      at[k + 3] = o.r;
      egg[k] = s.egg[0];
      egg[k + 1] = s.egg[1];
      egg[k + 2] = s.egg[2];
      egg[k + 3] = o.age / RIPPLES.life;
      turn[k] = q.x;
      turn[k + 1] = q.y;
      turn[k + 2] = q.z;
      turn[k + 3] = q.w;
      _c.copy(o.off).applyQuaternion(q).add(u.obj.position);
      ship[k] = _c.x;
      ship[k + 1] = _c.y;
      ship[k + 2] = _c.z;
      ship[k + 3] = o.power + o.own;
    }
    list.length = kept;
    this.geometry.instanceCount = n;
    this.mesh.visible = n > 0;
    if (!n) return;
    for (const a of this.sent) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, n * 4);
      a.needsUpdate = true;
    }
  }

  dispose() {
    this.mesh.removeFromParent();
    this.geometry.dispose();
    this.material.dispose();
    this.list.length = 0;
  }
}
