// Galactic War fork (GPL-3.0-or-later): how the Yuuzhan Vong's weapons look in battle (DESIGN.md §6 decision 284). A yaret-kor
// spits molten rock, not light: each shot is a lump of it, crusted and turning, with a tail that tears off behind; magma missiles
// are nearly all crust and smoke; spores are green and shed more spores. They leave the bore with a spurt and burst where they
// hit. And where a dovin basal swallows a shot meant for their ship, a small dark void opens and closes.
//
// All of it is drawn by the shader below, without a texture, in one draw call. Pictures only: it may use Math.random, and nothing in
// the battle reads it. render.js owns one of these, and tells it of each shot in flight, each hit and each hit on a shield; hits are
// told by the name of the particle (vongdata.js), so a battle fought elsewhere shows them too.
import * as THREE from 'three';
import { Ribbons, clamp01, line, rnd } from './ribbons.js';

const MOST = 24000; // vertices
const PUFFS = 2000,
  CROWD = 900, // puffs past which new ones live ever shorter: a thinner trail, not a broken one
  BURSTS = 260,
  VOIDS = 70;
const [HEAD, TAIL, SMOKE, SPORES, BURST, VOID, POD, SPURT, WISP, POP, SQUIRT] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const POINTS = 7; // of a missile's tail
const FADE = 0.25; // seconds a missile's tail remembers

// `size`: half as wide as the lump; `seen`: how large it stays from afar, against the others; `tail`: how many times its size that is
// long; `crust`: 0 all molten, 1 all rock; `grain`: how fine its crust is, more on a larger lump; `every`: units flown from one puff
// to the next, which stay `linger` as long as others'; `burst`: how wide it bursts; `spurt`: how wide it leaves the bore
const LOOKS = {
  SPIT: { size: 3.6, seen: 0.35, tail: 13, crust: 0.1, grain: 1, burst: 11 },
  LIGHT: { size: 4.6, seen: 0.8, tail: 12, crust: 0.08, grain: 1, burst: 17, spurt: 15 },
  MEDIUM: { size: 9, seen: 1.15, tail: 8, crust: 0.3, grain: 2, burst: 34, spurt: 28 },
  HEAVY: { size: 14.5, seen: 1.65, tail: 6.5, crust: 0.6, grain: 4, burst: 56, spurt: 36, every: 15, linger: 0.55 },
  SIEGE: { size: 28, seen: 2.5, tail: 5.5, crust: 0.68, grain: 7, burst: 125, spurt: 76, every: 20, linger: 0.8 },
  GOB: { size: 8.5, seen: 1.2, tail: 3.5, crust: 0.75, grain: 3, burst: 38, spurt: 13, every: 9, linger: 0.7 },
  MAGMA: { size: 13, seen: 1.5, tail: 4, crust: 1, grain: 4, burst: 62, spurt: 32, every: 9, bends: true },
  SPORE: { size: 11, seen: 1.4, tail: 5, crust: 0.6, grain: 4, burst: 66, spurt: 30, every: 13, bends: true, green: true }
};
const SHOT = /^War_Proj_Vong_(\w+)$/i,
  SPLASH = /^WAR_SPLASH_VONG_(\w+)$/i,
  SHIP = /^War_Vong_/i;

const looks = new Map(); // a name -> its look, or null
const named = (name, pattern) => {
  let l = looks.get(name);
  if (l === undefined) looks.set(name, (l = LOOKS[pattern.exec(name)?.[1].toUpperCase()] || null));
  return l;
};
export const vongShotLook = def => named(def.name, SHOT);
export const vongSplashLook = file => (file ? named(file, SPLASH) : null);
export const vongShip = unit => SHIP.test(unit?.type?.name || '');

const vertexShader = `
attribute vec4 look; // war vong shots (how vongshotsgpu.js knows it): kind, strength, crust, age or length, a number of its own
varying vec2 vUv; varying vec4 vLook;
void main() { vUv = uv; vLook = look; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

const fragmentShader = `
uniform float time;
varying vec2 vUv; varying vec4 vLook;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
vec3 molten(float t) {
  vec3 c = mix(vec3(0.105, 0.066, 0.052), vec3(0.8, 0.09, 0.01), smoothstep(0.05, 0.38, t));
  return mix(mix(c, vec3(1.0, 0.44, 0.05), smoothstep(0.32, 0.66, t)), vec3(1.0, 0.9, 0.58), smoothstep(0.62, 1.0, t));
}
vec3 spore(float t) {
  vec3 c = mix(vec3(0.07, 0.075, 0.03), vec3(0.2, 0.25, 0.03), smoothstep(0.05, 0.38, t));
  return mix(mix(c, vec3(0.58, 0.66, 0.07), smoothstep(0.32, 0.66, t)), vec3(0.86, 0.92, 0.42), smoothstep(0.62, 1.0, t));
}
void main() {
  float kind = floor(vLook.x + 0.5), power = vLook.y, k = vLook.z, own = fract(vLook.w), grain = floor(vLook.w), r = length(vUv), a = 0.0;
  bool green = kind == 3.0 || kind == 6.0 || kind == 8.0 || kind == 9.0 || kind == 10.0;
  vec2 dir = vUv / max(r, 0.001), seed = vec2(own * 61.0, own * 23.0);
  vec3 c = vec3(0.0);
  if (kind == 0.0 || kind == 6.0) {
    vec2 q = vUv * (2.2 + 0.45 * grain) + seed + vec2(0.0, time * 2.6);
    float n = noise(q) * 0.62 + noise(q * 2.3 + 7.0) * 0.38;
    float edge = 0.6 + 0.24 * (noise(dir * 1.9 + seed + time * 1.7) - 0.5), d = r / edge;
    float body = 1.0 - smoothstep(0.86, 1.0, d), vein = smoothstep(0.76, 1.0, 1.0 - abs(2.0 * n - 1.0));
    float heat = mix(1.02 - 0.62 * d * d + (n - 0.5) * 0.9, vein * (1.05 - 0.3 * d) * (0.55 + 0.6 * noise(q * 0.55 - 3.0)) + 0.1 * n + 0.22 * smoothstep(0.7, 1.0, d), smoothstep(0.0, 0.75, k));
    vec3 skin = green ? spore(heat) : molten(heat), air = green ? vec3(0.3, 0.4, 0.04) : vec3(1.0, 0.27, 0.03);
    c = skin * body * 1.25 + air * exp(-r * r * 3.4) * max(0.0, 1.0 - r) * (1.0 - body * 0.75) * 1.1;
    a = body;
  } else if (kind == 1.0 || kind == 8.0) {
    float x = vUv.x, v = max(vUv.y, 0.0);
    float n = noise(vec2(x * 1.7 + own * 40.0, v * k + time * 9.0)) * 0.6 + noise(vec2(x * 4.0 - own * 17.0, v * k * 2.6 + time * 15.0)) * 0.4;
    float m = (1.0 - x * x) * pow(v, 1.3) * 1.1 + (n - 0.55) * (1.25 - v * 0.7), t = smoothstep(0.08, 0.95, m) * smoothstep(0.0, 0.12, v) * (1.0 - x * x);
    c = (green ? spore(t * 0.95) : molten(t * 0.95)) * t * 1.3;
    a = t * 0.55;
  } else if (kind == 2.0 || kind == 3.0) {
    if (r >= 1.0) discard;
    vec2 q = vUv * 1.8 + seed;
    float n = noise(q + k * 1.2) * 0.6 + noise(q * 2.4 - k * 2.0) * 0.4, m = smoothstep(0.12, 0.75, (1.0 - r) * 0.95 + (n - 0.5) * 0.9) * (1.0 - r * r);
    float cool = 1.0 - k;
    if (green) {
      float dots = smoothstep(0.8, 0.94, noise(vUv * 9.0 + seed + k * 3.0));
      c = vec3(0.22, 0.28, 0.06) * m * cool * 0.55 + vec3(0.72, 0.8, 0.2) * dots * m * cool * 1.5;
      a = m * cool * 0.3;
    } else {
      c = molten(0.35 + 0.5 * n) * m * pow(cool, 11.0) * 1.2 + vec3(0.105, 0.092, 0.085) * (0.5 + n) * m * cool * 0.7;
      a = m * cool * 0.55;
    }
  } else if (kind == 4.0 || kind == 9.0) {
    if (r >= 1.0) discard;
    float open = 1.0 - pow(1.0 - k, 3.0), cool = 1.0 - k;
    vec2 q = vUv / (0.35 + 0.65 * open), bent = q * 3.0 + seed + 1.5 * vec2(noise(q * 2.2 + seed), noise(q * 2.2 - seed));
    float n = noise(bent) * 0.5 + noise(bent * 2.3 + 5.0) * 0.32 + noise(bent * 5.1 - 9.0) * 0.18, far = length(q);
    float arms = noise(dir * 2.2 + seed) * 0.6 + noise(dir * 5.0 - seed) * 0.4, d = far / (0.3 + 0.6 * arms);
    float body = smoothstep(0.0, 0.17, 1.0 - d + (n - 0.5) * 1.6) * smoothstep(open * 1.35 - 0.95, open * 1.35 - 0.45, d + (n - 0.5) * 0.9);
    float drops = smoothstep(0.7, 0.92, noise(q * 8.0 + seed * 1.7) * 0.8 + n * 0.32) * smoothstep(0.25, 0.5, far) * (1.0 - smoothstep(0.7, 0.98, far)) * step(0.12, k);
    body = max(body, drops) * (1.0 - smoothstep(0.86, 1.0, r));
    float heat = cool * 0.9 + (n - 0.5) * 1.7 - 0.45 * d + drops * (0.9 * drops - 0.5 * far);
    vec3 air = green ? vec3(0.36, 0.46, 0.06) : vec3(1.0, 0.36, 0.06);
    c = (green ? spore(heat) : molten(heat)) * body * 1.08 * min(1.0, cool * 2.2) + air * exp(-r * r * 7.0) * (1.0 - r) * pow(cool, 4.0) * 0.75;
    a = body * min(1.0, cool * 2.2) * 0.92;
  } else if (kind == 5.0) {
    if (r >= 1.0) discard;
    float s = smoothstep(0.0, 0.18, k) * (1.0 - smoothstep(0.55, 1.0, k)), hole = 0.4 * s;
    float twist = log(r + 0.05) * 2.6 + time * (3.5 + 3.0 * own) + own * 40.0, n = noise(mat2(cos(twist), -sin(twist), sin(twist), cos(twist)) * vUv * 4.5 + seed);
    float arm = smoothstep(0.3, 0.8, n), ring = exp(-pow((r - hole) * 13.0, 2.0)) * (0.25 + 0.9 * arm), pull = exp(-max(0.0, r - hole) * 3.4) * (1.0 - r) * (0.12 + 1.3 * arm);
    float dark = 1.0 - smoothstep(hole * 0.55, max(hole * 1.05, 0.0001), r);
    c = (vec3(0.78, 0.62, 1.0) * ring + vec3(0.36, 0.1, 0.95) * pull * 1.3) * (1.0 - dark) * s;
    a = max(dark, exp(-max(0.0, r - hole) * 4.0) * (1.0 - r) * 0.75) * smoothstep(0.0, 0.06, s);
  } else {
    if (r >= 1.0) discard;
    // out of the bore along its uv's y: a cone of spit, torn towards its front, with flecks thrown ahead
    float cool = 1.0 - k, v = vUv.y * 0.5 + 0.5, open = 1.0 - cool * cool, x = vUv.x / (0.16 + 0.62 * v), n = noise(vec2(vUv.x * 5.0, vUv.y * 3.2 - k * 5.0) + seed);
    float cone = smoothstep(0.0, 0.3, (1.0 - x * x) + (n - 0.62) * 1.5) * smoothstep(0.0, 0.05, v) * (1.0 - smoothstep(0.35 * open + 0.1, 0.35 * open + 0.6, v));
    float flecks = smoothstep(0.8, 0.88, noise(vec2(vUv.x * 9.0, vUv.y * 7.0 - k * 9.0) + seed * 1.7)) * max(0.0, 1.0 - x * x) * (1.0 - v) * step(0.1, k) * 2.0;
    float heat = cool * 0.75 + (n - 0.5) * 0.9 + 0.2 * (1.0 - v), bore = exp(-(vUv.x * vUv.x + (vUv.y + 0.85) * (vUv.y + 0.85)) * 9.0) * cool * cool;
    float body = max(cone, min(1.0, flecks)) * min(1.0, cool * 1.8) * (1.0 - smoothstep(0.85, 1.0, r));
    c = (green ? spore(min(heat, 0.8)) : molten(min(heat, 0.8))) * body * 1.12 + (green ? vec3(0.5, 0.62, 0.1) : vec3(1.0, 0.5, 0.14)) * bore * 1.05 * (1.0 - smoothstep(0.8, 1.0, r));
    a = body * 0.6;
  }
  gl_FragColor = vec4(max(c, vec3(0.0)) * power, clamp(a * power, 0.0, 1.0));
}`;

const _p = new THREE.Vector3(),
  _v = new THREE.Vector3(),
  _x = new THREE.Vector3(),
  _y = new THREE.Vector3(),
  _z = new THREE.Vector3();

export class VongShots extends Ribbons {
  constructor(scene) {
    super(scene, MOST, vertexShader, fragmentShader);
    this.known = new WeakMap(); // a shot -> what is kept of it
    this.flying = [];
    this.puffs = [];
    this.bursts = [];
    this.voids = [];
    this.short = line(3);
    this.swallowed = new WeakMap(); // a ship -> when a void last opened on it
  }

  /** A shot in flight, told once a frame. False if it is not theirs. */
  shot(p) {
    const look = vongShotLook(p.def);
    if (!look) return false;
    let s = this.known.get(p);
    if (!s) {
      this.known.set(p, (s = { p, look, own: look.grain + Math.random() * 0.999, flown: 0, x: p.x, y: p.y, z: p.z, path: null }));
      s.at = new THREE.Vector3(p.x, p.y, p.z);
      if (look.spurt && p.age < 0.2) this.burst(p.x, p.y, p.z, look.spurt, look.green ? SQUIRT : SPURT, 0.34, [p.vx, p.vy, p.vz]);
    }
    this.flying.push(s);
    return true;
  }

  /** A shot of `look` hits at a place; on a shield it bursts smaller. */
  splash(look, x, y, z, shield = false) {
    const r = look.burst * (shield ? 0.75 : 1) * rnd(0.85, 1.15);
    this.burst(x, y, z, r, look.green ? POP : BURST, 0.3 + r * 0.004);
    if (shield || r < 24) return;
    for (let i = Math.min(7, (2 + r / 18) | 0); i--; )
      this.puff(x, y, z, r * rnd(0.16, 0.4), look.green, rnd(0.5, 1.1), [rnd(-1, 1) * r, rnd(-1, 1) * r, rnd(-0.2, 1) * r]);
  }

  /** A basal of ship `u` swallows a shot. */
  swallow(u, x, y, z) {
    if (this.time - (this.swallowed.get(u) ?? -1) < 0.07 && this.time >= this.swallowed.get(u)) return;
    this.swallowed.set(u, this.time);
    if (this.voids.length >= VOIDS) this.voids.shift();
    this.voids.push({
      u,
      x: x - u.x,
      y: y - u.y,
      z: z - (u.z || 0),
      r: Math.min(75, 14 + (u.visualRadius || 20) * 0.13, 1 + (u.visualRadius || 20) * 0.35) * rnd(0.75, 1.2),
      age: 0,
      own: Math.random()
    });
  }

  /** `way`: what it is thrown along, or it bursts to all sides. */
  burst(x, y, z, r, kind, life, way = null) {
    if (this.bursts.length >= BURSTS) this.bursts.shift();
    this.bursts.push({ x, y, z, r, kind, life, way, age: 0, own: Math.random() * 0.999 });
  }

  puff(x, y, z, r, green, life, [vx, vy, vz] = [rnd(-9, 9), rnd(-9, 9), rnd(-9, 9)]) {
    if (this.puffs.length >= PUFFS) this.puffs.shift();
    life *= Math.max(0.35, 1 - Math.max(0, this.puffs.length - CROWD) / 1100);
    this.puffs.push({ x, y, z, vx, vy, vz, r, green, life, age: 0, own: Math.random() });
  }

  update(dt, camera) {
    this.begin(dt, camera);
    this.sift(this.puffs, dt, (f, k) => {
      const slow = Math.exp(-dt * 1.6);
      f.x += f.vx * dt;
      f.y += f.vy * dt;
      f.z += f.vz * dt;
      f.vx *= slow;
      f.vy *= slow;
      f.vz *= slow;
      this.square(_p.set(f.x, f.y, f.z), f.r * (0.7 + 1.5 * k), f.green ? SPORES : SMOKE, 1, k, f.own);
    });
    for (const s of this.flying) this.fly(s, dt);
    this.flying.length = 0;
    this.sift(
      this.voids,
      dt,
      (v, k) => {
        if (v.u.obj && !v.u.obj.visible) return;
        this.nearer(_p.set(v.u.x + v.x, v.u.y + v.y, (v.u.z || 0) + v.z), v.r * 0.5);
        this.square(_p, v.r, VOID, 1, k, v.own);
      },
      0.55
    );
    this.sift(this.bursts, dt, (b, k) => {
      _p.set(b.x, b.y, b.z);
      if (b.way) {
        const speed = Math.hypot(...b.way) || 1;
        this.along(_p, b.way[0] / speed, b.way[1] / speed, b.way[2] / speed);
        this.nearer(_p.addScaledVector(_y, b.r * 0.85), b.r * 0.3); // (its foot in the bore)
        return this.square(_p, b.r, b.kind, 1, k, b.own, _x, _y);
      }
      this.nearer(_p, b.r * 0.45);
      this.square(_p, b.r, b.kind, 1, k, b.own);
    });
    this.end();
  }

  /** Ages each of a list by `dt`, draws those that live on and drops the rest. */
  sift(list, dt, draw, life) {
    let n = 0;
    for (const o of list) {
      o.age += dt;
      const k = o.age / (o.life || life);
      if (k >= 1) continue;
      draw(o, k);
      list[n++] = o;
    }
    list.length = n;
  }

  /** Moves a place towards the eye, or half of what is drawn there would be inside the hull. */
  nearer(p, by) {
    _v.subVectors(this.cam, p);
    p.addScaledVector(_v, Math.min(0.5, by / (_v.length() || 1)));
  }

  /** Turns _y along a direction as the eye sees it from there, and _x across it; how much of it is seen, 0 to 1. */
  along(p, x, y, z) {
    _z.subVectors(this.cam, p).normalize();
    _y.set(x, y, z);
    _y.addScaledVector(_z, -_y.dot(_z));
    const side = _y.length();
    if (side > 0.02) _y.divideScalar(side);
    else _y.copy(this.up);
    _x.crossVectors(_y, _z);
    return side;
  }

  fly(s, dt) {
    const { p, look } = s,
      speed = Math.hypot(p.vx, p.vy, p.vz) || 1,
      moved = Math.hypot(p.x - s.x, p.y - s.y, p.z - s.z);
    s.flown += moved;
    if (look.every && moved > 0) {
      s.due = (s.due ?? look.every) - moved;
      for (let i = 0; s.due <= 0 && i < 9; i++) {
        const back = clamp01(-s.due / moved);
        this.puff(
          p.x + (s.x - p.x) * back,
          p.y + (s.y - p.y) * back,
          p.z + (s.z - p.z) * back,
          look.size * rnd(0.45, 1.15),
          look.green,
          rnd(0.6, 1.1) * (look.linger || 1)
        );
        s.due += look.every;
      }
      if (s.due <= 0) s.due = look.every;
    }
    s.x = p.x;
    s.y = p.y;
    s.z = p.z;
    _p.set(p.x, p.y, p.z);
    const far = this.cam.distanceTo(_p) || 1,
      size = Math.max(look.size, far * 0.0019 * look.seen), // (afar, still a spark, and the great ones greater)
      long = Math.min(look.tail * size, s.at.distanceTo(_p));
    const side = this.along(_p, p.vx / speed, p.vy / speed, p.vz / speed); // the lump: drawn out along its way as it is seen
    _y.multiplyScalar(1 + 0.35 * side);
    if (long > size * 0.5) {
      let path = this.short;
      if (look.bends) path = this.trail(s, dt, long, speed);
      else for (let i = 0; i < 3; i++) this.behind(path[i], p, speed, long * (1 - i / 2));
      this.ribbon(path, path.length, v => size * (0.25 + 0.62 * v), look.green ? WISP : TAIL, 1, look.tail * 0.9, s.own);
    }
    this.square(_p, size * 1.7, look.green ? POD : HEAD, 1, look.crust, s.own, _x, _y);
  }

  behind(out, p, speed, far) {
    return out.set(p.x - (p.vx / speed) * far, p.y - (p.vy / speed) * far, p.z - (p.vz / speed) * far);
  }

  /** Where a missile has been, for a tail that bends as it turns. */
  trail(s, dt, long, speed) {
    const { p } = s,
      path = (s.path ||= Array.from({ length: POINTS }, (_, i) =>
        this.behind(new THREE.Vector3(), p, speed, long * (1 - i / (POINTS - 1)))
      ));
    path[POINTS - 1].set(p.x, p.y, p.z);
    s.tick = (s.tick || 0) + dt;
    if (s.tick >= FADE / (POINTS - 1)) {
      s.tick = 0;
      const first = path.shift();
      path.splice(POINTS - 2, 0, first.set(p.x, p.y, p.z));
    }
    return path;
  }

  /** As Ribbons.ribbon, but `length` goes to the shader in place of the way along, which its uv has too. */
  ribbon(points, count, width, kind, power, length, own) {
    const from = this.n;
    super.ribbon(points, count, width, kind, power, own);
    for (let i = from; i < this.n; i++) this.look[i * 4 + 2] = length;
  }
}
