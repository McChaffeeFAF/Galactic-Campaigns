// Galactic War fork (GPL-3.0-or-later): the look of the Dark Reaper's harvest in battle (reaper.js; DESIGN.md §6 decision 256):
// bright pink streams drawn off each ship it drains into its core, the core's glow, and the shockwave racing out along the
// plane. All of it is drawn by the shader below, without a texture.
//
// Pictures only: it may use Math.random, and nothing in the battle reads it. render.js owns one of these.
import * as THREE from 'three';
import { heardFeeding } from './warsounds.js';
import { Ribbons, clamp01, jagged, kink, line, rnd, shake, smooth } from './ribbons.js';
import { shownTurn } from './shownpose.js';

const LOOK = { ships: 14, streams: 3, steps: 22, crackle: 0.08, quiet: 1.3, fade: 0.8, bolts: 14, boltSteps: 9 };
const CORE = [0, 0, 230]; // the harvester in the ship's model (tools/war-art/dark_reaper.py HP_Harvester), and how large it is
const CORE_SIZE = 190;
const OVER = 210; // the crown stands this far above the core: the streams come in over it, and drop
const [STREAM, WAVE, GLOW] = [0, 1, 2];
const MOST = 9000; // vertices

const vertexShader = `
attribute vec4 look; // war reaper (how reapergpu.js knows it): kind, strength, place along, a number of its own
varying vec2 vUv; varying vec4 vLook;
void main() { vUv = uv; vLook = look; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

const fragmentShader = `
uniform float time;
varying vec2 vUv; varying vec4 vLook;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p, float around) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  float a = mod(i.y, around), b = mod(i.y + 1.0, around);
  return mix(mix(hash(vec2(i.x, a)), hash(vec2(i.x + 1.0, a)), f.x), mix(hash(vec2(i.x, b)), hash(vec2(i.x + 1.0, b)), f.x), f.y);
}
void main() {
  float kind = vLook.x, power = vLook.y, along = vLook.z, own = vLook.w, x = abs(vUv.x), r = length(vUv);
  vec3 pink = vec3(1.0, 0.16, 0.62), deep = vec3(0.42, 0.02, 0.26), white = vec3(1.0, 0.86, 0.95), c = vec3(0.0);
  float a = 0.0;
  if (kind < 0.5) {
    float run = fract(vUv.y * 2.5 - time * 0.9 + own), lump = exp(-pow((run - 0.5) * 7.0, 2.0));
    float ends = smoothstep(0.0, 0.08, vUv.y) * (1.0 - smoothstep(0.94, 1.0, vUv.y));
    c = (pink * exp(-x * x * 5.0) * (0.35 + 0.5 * lump) * (1.0 - x) + white * exp(-x * x * 90.0) * (0.45 + 1.2 * lump)) * ends * power;
  } else if (kind < 1.5) {
    if (r >= 1.0) discard;
    float turn = atan(vUv.y, vUv.x) * 0.15915494;
    float n = noise(vec2(r * 9.0 - own * 4.0, turn * 61.0), 61.0) * 0.6 + noise(vec2(r * 24.0 - own * 9.0, turn * 173.0), 173.0) * 0.4;
    float front = (1.0 - smoothstep(0.985, 1.0, r)) * exp(-(0.985 - min(r, 0.985)) * 70.0);
    float wake = pow(smoothstep(0.45, 0.985, r), 2.2) * (0.12 + 1.7 * n * n * n);
    c = (mix(pink, white, 0.55) * front * 1.5 + mix(deep, pink, r) * wake * 1.6) * power;
  } else {
    float fall = max(0.0, 1.0 - r);
    c = (pink * exp(-r * r * 9.0) * 0.8 + white * exp(-r * r * 60.0) * along) * fall * power;
  }
  gl_FragColor = vec4(max(c, vec3(0.0)), clamp(a, 0.0, 1.0));
}`;

const _turn = new THREE.Quaternion(),
  _p = new THREE.Vector3(),
  _q = new THREE.Vector3(),
  _m = new THREE.Vector3(),
  _side = new THREE.Vector3(),
  FLAT_X = new THREE.Vector3(1, 0, 0),
  FLAT_Y = new THREE.Vector3(0, 1, 0);

export class ReaperFx extends Ribbons {
  constructor(scene) {
    super(scene, MOST, vertexShader, fragmentShader);
    this.fed = new Map(); // ship -> its streams
    this.waves = [];
    this.cores = new Map(); // the Reaper -> how strongly its core glows
  }

  /** `u` is being drained by `by`; level 0 to 1. Said twice a second, for as long as it lasts. */
  reap(u, by, level) {
    if (by) heardFeeding(by);
    let f = this.fed.get(u);
    if (!f) {
      if (this.fed.size >= LOOK.ships || !u?.obj) return;
      f = { u, now: 0, streams: Array.from({ length: LOOK.streams }, () => this.stream()) };
      this.fed.set(u, f);
    }
    f.by = by;
    f.level = level;
    f.quiet = 0;
  }

  /** The shockwave leaves `by`: `r` far, in `seconds`. */
  wave(by, r, seconds) {
    if (!by?.obj) return;
    this.waves.push({
      by,
      r,
      seconds,
      age: 0,
      own: Math.random(),
      at: this.core(by, new THREE.Vector3()),
      bolts: Array.from({ length: LOOK.bolts }, () => ({
        turn: rnd(0, 6.283),
        rise: rnd(-0.15, 0.25),
        jag: jagged(LOOK.boltSteps),
        path: line(LOOK.boltSteps)
      }))
    });
  }

  stream() {
    return {
      off: new THREE.Vector3(rnd(-0.6, 0.6), rnd(-0.6, 0.6), rnd(0, 0.15)),
      bend: rnd(-0.22, 0.22),
      rise: rnd(0.08, 0.24),
      own: Math.random(),
      crackle: 0,
      jag: jagged(LOOK.steps),
      path: line(LOOK.steps)
    };
  }

  core(by, out) {
    by.obj.updateWorldMatrix(true, false);
    return out
      .set(...CORE)
      .multiplyScalar(by.scale || 1)
      .applyQuaternion(shownTurn(by.obj, _turn))
      .add(by.obj.position);
  }

  update(dt, camera) {
    this.begin(dt, camera);
    this.cores.clear();
    for (const [u, f] of this.fed) {
      f.quiet += dt;
      const over = f.quiet > LOOK.quiet || u.dead || f.by.dead || !f.by.obj;
      f.now = clamp01(f.now + (over ? -dt : dt) / LOOK.fade);
      if ((over && f.now <= 0) || !u.obj || !f.by.obj) this.fed.delete(u);
      else if (u.obj.visible && f.by.obj.visible) this.draw(f, dt);
    }
    for (const [by, k] of this.cores)
      this.square(this.core(by, _m), CORE_SIZE * (1.5 + 0.12 * Math.sin(this.time * 5)), GLOW, 0.35 + 0.5 * k, k, 0);
    for (let i = this.waves.length; i--; ) this.pulse(this.waves[i], dt) || this.waves.splice(i, 1);
    this.end();
  }

  draw(f, dt) {
    const { u, by } = f,
      size = u.visualRadius || u.hitRadius || 100,
      power = smooth(f.now) * (0.45 + 0.55 * f.level);
    this.core(by, _m);
    this.cores.set(by, Math.max(this.cores.get(by) || 0, power));
    for (const s of f.streams) {
      if ((s.crackle -= dt) <= 0) {
        s.crackle = LOOK.crackle * rnd(0.7, 1.4);
        shake(s.jag);
      }
      _p.copy(s.off)
        .multiplyScalar(size * 0.7)
        .add(u.obj.position);
      const long = _p.distanceTo(_m);
      _side.set(-(_m.y - _p.y), _m.x - _p.x, 0).normalize();
      const over = OVER * (by.scale || 1),
        drop = Math.min(0.12, (over * 1.2) / long); // the last of the way, straight down into the core
      _q.lerpVectors(_p, _m, 0.62).addScaledVector(_side, long * s.bend);
      _q.z = Math.max(_p.z, _m.z + over) + long * s.rise;
      s.path.forEach((p, k) => {
        const way = k / (LOOK.steps - 1),
          t = Math.min(1, way / (1 - drop)),
          v = 1 - t,
          loose = Math.sin(Math.PI * t);
        p.set(0, 0, 0)
          .addScaledVector(_p, v * v)
          .addScaledVector(_q, 2 * v * t)
          .addScaledVector(_m, t * t);
        p.z += over * t * t * (1 - Math.max(0, (way - 1 + drop) / drop));
        kink(p, s.jag, k, 5, loose * long * 0.02, loose * long * 0.003);
      });
      const wide = Math.min(46, 14 + size * 0.045);
      this.ribbon(s.path, s.path.length, t => wide * (0.5 + 0.9 * Math.sin(Math.PI * t)), STREAM, power, s.own);
    }
  }

  pulse(w, dt) {
    w.age += dt;
    const k = w.age / w.seconds;
    if (k >= 1.25 || !w.by.obj) return false;
    const r = w.r * Math.min(1.12, k),
      power = 1.25 * (1 - smooth(clamp01((k - 0.45) / 0.8)));
    _p.copy(w.at).setZ(0);
    this.square(_p, r, WAVE, power, 0, w.own + k * 0.4, FLAT_X, FLAT_Y);
    if (k < 0.35) this.square(w.at, CORE_SIZE * (2 + 4 * k), GLOW, 1.6 * (1 - k / 0.35), 1, 0);
    for (const b of w.bolts) {
      const from = r * 0.72;
      shake(b.jag);
      b.path.forEach((p, i) => {
        const t = i / (LOOK.boltSteps - 1),
          far = from + (r - from) * t;
        p.set(_p.x + Math.cos(b.turn) * far, _p.y + Math.sin(b.turn) * far, w.at.z * (1 - k) + b.rise * r * 0.2 * t);
        kink(p, b.jag, i, 3, r * 0.03, r * 0.008);
      });
      this.ribbon(b.path, b.path.length, t => 9 * Math.sin(Math.PI * t) + 1, STREAM, power * rnd(0.4, 1), b.turn);
    }
    return true;
  }
}
