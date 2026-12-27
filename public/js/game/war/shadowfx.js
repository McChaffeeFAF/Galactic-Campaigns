// Galactic War fork (GPL-3.0-or-later): the look of the Mass Shadow Generator's weapon in battle (shadowwell.js; DESIGN.md §6
// decision 254). All of it is drawn by the shader below, without a texture:
//
//   - charging: light and lightning gather at the ship's core, and the place is marked: a thin violet circle, as wide as the
//     mass shadow will be, with a seed of darkness in the middle that grows;
//   - open: a black hole, which bends the light round it (the lens: see SHADOW_LENS). Its shadow and the bright ring round it, a wheel of torn matter lit from within, the far side of that
//     wheel bent up over the top, and streams of dust and air drawn off every ship inside;
//   - collapse: everything rushes in, then the flash, two rings racing out along the plane, lightning, and embers.
//
// Pictures only: it may use Math.random, and nothing in the battle reads it. render.js owns one of these.
import * as THREE from 'three';
import { unitDim } from './emptyhull.js';
import { Ribbons, clamp01, jagged, kink, line, rnd, shake, smooth } from './ribbons.js';

const LOOK = {
  hole: 0.15, // the black hole's size, to the mass shadow's
  wheel: 0.72, // and the wheel's
  infall: 110,
  infallSteps: 20,
  torn: 64, // streams off the ships inside
  tornSteps: 9,
  tornShips: 16,
  bolts: 16,
  boltSteps: 25,
  forks: 2, // to a bolt
  forkSteps: 8,
  coreBolts: 9,
  coreSteps: 13,
  tether: 3, // pulses from the ship to the place
  tetherSteps: 16,
  motes: 26, // drawn into the ship's core
  crackle: 0.06,
  rush: 0.07, // the last share of its time open, in which it falls in on itself: about half a second
  after: 3.2, // seconds from the flash until the last embers are gone
  lost: 0.9, // no word from the battle for this long: the ship was stopped
  fade: 0.7
};
const CORE = [0, -62, 2]; // where the core sits in the ship's model (tools/war-art/mass_shadow_generator.py), and how large it is
const CORE_SIZE = 13;
const [BOLT, STREAK, WHEEL, HOLE, RING, FLASH, MARK, EMBER] = [0, 1, 2, 3, 4, 5, 6, 7];
const MOST = 16000; // vertices
const HAZE = 0.035; // post.js: how far the strongest push moves the picture, as a share of the screen

const vertexShader = `
attribute vec4 look; // war mass shadow (how shadowgpu.js knows it): kind, strength, place along, a number of its own
varying vec2 vUv; varying vec4 vLook;
void main() { vUv = uv; vLook = look; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

const fragmentShader = `
uniform float time;
varying vec2 vUv; varying vec4 vLook;
const float TURN = 0.15915494;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
// noise that closes on itself after "around" steps of y: no seam where the angle starts again
float noise(vec2 p, float around) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  float a = mod(i.y, around), b = mod(i.y + 1.0, around);
  return mix(mix(hash(vec2(i.x, a)), hash(vec2(i.x + 1.0, a)), f.x), mix(hash(vec2(i.x, b)), hash(vec2(i.x + 1.0, b)), f.x), f.y);
}
// matter going round, the inner parts faster: two copies wound up and faded in turn, so that it never winds up for good
float swirl(float r, float turn, float speed) {
  float sum = 0.0;
  for (int k = 0; k < 2; k++) {
    float t = fract(time * 0.11 + float(k) * 0.5), w = 1.0 - abs(2.0 * t - 1.0);
    float a = turn + float(k) * 0.37 + (t - 0.5) * speed / (0.12 + r * sqrt(r)) + 0.35 * log(r + 0.02);
    float n = noise(vec2(r * 26.0 + float(k) * 7.0, a * 9.0), 9.0) * 0.5 + noise(vec2(r * 71.0, a * 23.0 + 3.0), 23.0) * 0.3 + noise(vec2(r * 150.0, a * 61.0), 61.0) * 0.2;
    sum += n * w;
  }
  return sum;
}
void main() {
  float kind = vLook.x, power = vLook.y, along = vLook.z, own = vLook.w, x = abs(vUv.x), r = length(vUv);
  vec3 violet = vec3(0.42, 0.08, 1.0), deep = vec3(0.1, 0.02, 0.42), white = vec3(0.93, 0.86, 1.0), rose = vec3(1.0, 0.32, 0.85), c = vec3(0.0);
  float a = 0.0;
  if (kind < 0.5) {
    c = (violet * exp(-x * x * 3.5) * 0.75 * (1.0 - x) + white * exp(-x * x * 150.0) * 1.6) * power;
  } else if (kind < 1.5) {
    float tail = vUv.y * vUv.y;
    c = (mix(violet, white, own) * exp(-x * x * 22.0) * 1.5 + violet * exp(-x * x * 5.0) * 0.4) * tail * power * (1.0 - x);
  } else if (kind < 2.5) {
    if (r >= 1.0) discard;
    float hole = along, turn = atan(vUv.y, vUv.x) * TURN + own, q = clamp((r - hole) / (1.0 - hole), 0.0, 1.0);
    float n = swirl(r, turn, 0.55), lit = pow(clamp(n * 1.8 - 0.45, 0.0, 1.0), 3.0);
    float body = smoothstep(0.0, 0.035, r - hole) * pow(1.0 - q, 2.8);
    // the side turning toward the eye is brighter
    float side = 1.0 + 0.55 * vUv.x / max(r, 0.05);
    vec3 heat = mix(mix(white, rose, smoothstep(0.0, 0.12, q)), mix(violet, deep, smoothstep(0.25, 0.9, q)), smoothstep(0.05, 0.3, q));
    c = heat * body * (0.1 + 3.6 * lit) * side * power;
    a = clamp(body * 1.7, 0.0, 0.93) * (1.0 - 0.3 * lit) * min(power, 1.0);
    if (hole < 0.02) { // what is left after the collapse: a bruise of shadow
      body = (1.0 - smoothstep(0.1, 0.9, r)) * (0.85 + 0.15 * n);
      c = deep * body * 0.35 * power; a = clamp(body, 0.0, 0.85) * power;
    }
    // drawn in halves, before and after the hole: each fades into the other where they meet
    float part = own < 5.0 ? 1.0 : smoothstep(-0.05, 0.05, vUv.y); if (own > 5.0 && own < 15.0) part = 1.0 - part;
    c *= part; a *= part;
  } else if (kind < 3.5) {
    float s = r * 3.2, turn = atan(vUv.y, vUv.x) * TURN;
    if (r >= 1.0) discard;
    float up = 0.5 + 0.5 * vUv.y / max(r, 0.02);
    float edge = exp(-pow((s - 1.035) * 32.0, 2.0)) * 1.4;
    float arch = smoothstep(1.02, 1.12, s) * exp(-(s - 1.08) * (5.5 - 2.6 * up)) * (0.25 + 1.1 * up * up);
    arch *= 0.45 + 1.1 * noise(vec2(s * 9.0 - time * 0.6, (turn + time * 0.16) * 14.0), 14.0);
    float halo = exp(-(s - 1.0) * 2.1) * step(1.0, s) * (1.0 - r);
    c = (mix(white, rose, 0.3) * edge + mix(rose, violet, smoothstep(1.05, 1.5, s)) * arch * 1.5 + violet * halo * 0.3) * power;
    a = (1.0 - smoothstep(0.97, 1.03, s)) * min(1.0, power * 1.6);
    c *= smoothstep(0.96, 1.02, s);
  } else if (kind < 4.5) {
    if (r >= 1.0) discard;
    float turn = atan(vUv.y, vUv.x) * TURN;
    float n = noise(vec2(r * 3.0 - own * 5.0, turn * 170.0), 170.0) * 0.65 + noise(vec2(r * 7.0 - own * 8.0, turn * 47.0), 47.0) * 0.35;
    float front = (1.0 - smoothstep(0.985, 1.0, r)) * exp(-(0.985 - min(r, 0.985)) * 110.0);
    float wake = pow(smoothstep(along, 0.985, r), 1.4) * (0.08 + 1.8 * n * n * n) * step(r, 0.985);
    c = (mix(violet, white, 0.6) * front * 1.5 + mix(deep, violet, r) * wake * 1.8) * power;
  } else if (kind < 5.5) {
    float ray = pow(noise(vec2(own * 9.0, (atan(vUv.y, vUv.x) * TURN) * 38.0), 38.0), 5.0);
    float fall = max(0.0, 1.0 - r);
    float star = exp(-abs(vUv.y) * 90.0) * pow(max(0.0, 1.0 - x), 3.0);
    c = (white * exp(-r * r * 60.0) * 2.6 + rose * exp(-r * r * 22.0) * 0.8 + violet * (exp(-r * 5.0) * 0.9 + ray * exp(-r * 3.2) * 1.2) + mix(violet, white, 0.4) * star * along) * fall * power;
  } else if (kind < 6.5) {
    if (r >= 1.0) discard;
    float turn = atan(vUv.y, vUv.x) * TURN + own;
    float px = fwidth(r), rim = 1.0 - smoothstep(0.0, 0.0035 + px, abs(r - 0.985));
    float glow = exp(-abs(r - 0.985) * 55.0) * 0.35;
    float dash = smoothstep(0.42, 0.46, abs(fract(turn * 48.0 + time * 0.12) - 0.5) + 0.2) * (1.0 - smoothstep(0.008, 0.012 + px, abs(r - 0.955)));
    float arc = fract(turn * 4.0 - time * 0.05), gate = smoothstep(0.5, 0.56, arc) * (1.0 - smoothstep(0.94, 1.0, arc)) * (1.0 - smoothstep(0.0, 0.004 + px, abs(r - 0.925)));
    float draw = pow(noise(vec2(log(r + 0.03) * 7.0 + time * 1.1, (turn + 0.25 * log(r + 0.03)) * 30.0), 30.0), 4.0) * (1.0 - smoothstep(0.7, 1.0, r)) * r;
    float wave = exp(-pow((r - fract(1.0 - along * 5.0)) * 26.0, 2.0)) * r * 0.3;
    c = (mix(violet, white, 0.35) * (rim * 1.1 + dash * 0.55 + gate * 0.6) + violet * (glow + wave) + violet * draw * (0.5 + along * 1.2)) * power;
    a = (1.0 - smoothstep(0.0, 0.4 + 0.3 * along, r)) * 0.8 * sqrt(along) * power;
  } else {
    float k = clamp(1.0 - r, 0.0, 1.0);
    c = (mix(violet, rose, own) * k * k + white * exp(-r * r * 40.0)) * power;
  }
  gl_FragColor = vec4(max(c, vec3(0.0)), clamp(a, 0.0, 1.0));
}`;

// The lens (SHADOW_LENS): drawn into post.js's distortion map, where red and green say which way the picture is pushed. Round the
// hole what lies behind it is drawn round and in; the flash sends one wave out. strength: how far, to the screen's height; along:
// the hole's size in the square, 0 for the wave; the last number is the screen's shape.
export const lensShader = `
varying vec2 vUv; varying vec4 vLook;
void main() {
  float r = length(vUv), power = vLook.y, hole = vLook.z;
  vec2 way = vec2(dFdx(r), dFdy(r)); way /= max(length(way), 1e-6);
  if (r >= 1.0) discard;
  vec2 push;
  if (hole > 0.0) {
    float s = r / hole, k = smoothstep(1.15, 1.8, s) * pow(1.8 / max(s, 1.8), 1.6) * (1.0 - smoothstep(0.6, 1.0, r));
    push = (vec2(-way.y, way.x) * 0.35 - way) * k * power;
  } else push = -way * exp(-pow((r - 0.92) * 28.0, 2.0)) * power;
  push = clamp(push / vec2(vLook.w, 1.0) / ${HAZE}, -0.5, 0.5);
  float w = min(1.0, length(push) * 14.0);
  gl_FragColor = vec4((push + 0.5) * w, 0.0, w);
}`;
export const lensVertex = vertexShader.replace('war mass shadow', 'war lens');

const [_p, _q, _n, _m, _v, _core, _far, _x, _y] = Array.from({ length: 9 }, () => new THREE.Vector3());
const FLAT_X = new THREE.Vector3(1, 0, 0),
  FLAT_Y = new THREE.Vector3(0, 1, 0);

export class ShadowFx extends Ribbons {
  constructor(scene, heatScene) {
    super(scene, MOST, vertexShader, fragmentShader);
    this.lens = heatScene ? new Ribbons(heatScene, 64, lensVertex, lensShader) : null;
    this.wells = new Map(); // the ship that fires -> its mass shadow
    this.done = []; // those that have collapsed: the ship may fire again before the embers are gone
    this.aim = null; // where the player is about to put one: { x, y, r, ok }
  }

  /** What the battle says, four times a second. stage 1: charging, 2: open, 3: collapses; `k`: how far along it is. */
  show(u, x, y, r, stage, k) {
    let f = this.wells.get(u);
    if (stage === 3) {
      this.wells.delete(u);
      f ||= this.start(u, x, y, r);
      this.light(f);
      f.stage = 3;
      f.clock = 0;
      this.done.push(f);
      return;
    }
    if (!f || f.over) this.wells.set(u, (f = this.start(u, x, y, r)));
    f.pace = Math.max(0, Math.min(0.5, (k - (f.said ?? k)) / Math.max(0.05, f.quiet || 0.25)));
    if (f.stage !== stage) {
      f.k = k;
      f.pace = stage === 1 ? 1 / 12 : 1 / 8;
      f.stage = stage;
    } else if (Math.abs(f.k - k) > 0.08) f.k = k;
    f.said = k;
    f.quiet = 0;
  }

  start(u, x, y, r) {
    return {
      u,
      at: new THREE.Vector3(x, y, 0),
      r,
      stage: 0,
      k: 0,
      pace: 0,
      quiet: 0,
      open: 0, // how open it is drawn, 0 to 1
      gone: 1, // 1 until it is stopped, then down to 0
      over: false,
      clock: 0,
      infall: Array.from({ length: LOOK.infall }, () => ({
        at: -rnd(0, 1),
        pace: rnd(0.35, 0.75),
        turn: rnd(0, 6.283),
        from: rnd(0.45, 1),
        rise: rnd(-0.22, 0.3),
        wind: rnd(2.2, 4.2),
        hot: Math.random() ** 3,
        path: line(LOOK.infallSteps)
      })),
      torn: Array.from({ length: LOOK.torn }, () => ({
        at: -rnd(0, 1),
        pace: rnd(0.5, 0.95),
        ship: null,
        a: new THREE.Vector3(),
        bend: rnd(0.15, 0.45),
        path: line(LOOK.tornSteps)
      })),
      bolts: Array.from({ length: LOOK.bolts }, (_, i) => ({
        turn: ((i + rnd(-0.3, 0.3)) / LOOK.bolts) * 6.283,
        rise: rnd(-0.15, 0.4),
        long: rnd(0.25, 0.7),
        crackle: 0,
        jag: jagged(LOOK.boltSteps),
        path: line(LOOK.boltSteps),
        forks: Array.from({ length: LOOK.forks }, () => ({
          at: rnd(0.2, 0.7),
          way: new THREE.Vector3(rnd(-1, 1), rnd(-1, 1), rnd(-0.3, 0.6)).normalize(),
          jag: jagged(LOOK.forkSteps),
          path: line(LOOK.forkSteps)
        }))
      })),
      coreBolts: Array.from({ length: LOOK.coreBolts }, () => ({
        way: new THREE.Vector3(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).normalize(),
        crackle: Math.random() * 0.1,
        jag: jagged(LOOK.coreSteps),
        path: line(LOOK.coreSteps)
      })),
      motes: Array.from({ length: LOOK.motes }, () => ({
        at: -rnd(0, 1),
        way: new THREE.Vector3(rnd(-1, 1), rnd(-1, 1), rnd(-0.4, 1)).normalize(),
        path: line(5)
      })),
      tether: Array.from({ length: LOOK.tether }, (_, i) => ({ at: i / LOOK.tether, path: line(LOOK.tetherSteps) })),
      thread: line(LOOK.tetherSteps),
      dimmed: new Set(), // ships in its shadow
      embers: Array.from({ length: 40 }, () => ({
        way: new THREE.Vector3(rnd(-1, 1), rnd(-1, 1), rnd(-0.35, 0.35)).normalize(),
        far: rnd(0.15, 1.1),
        size: rnd(0.01, 0.024),
        hot: Math.random(),
        life: rnd(0.45, 1)
      })),
      seed: Math.random()
    };
  }

  update(dt, camera, units) {
    this.begin(dt, camera);
    this.lens?.begin(dt, camera);
    this.tall = camera.projectionMatrix.elements[5];
    this.shape = this.tall / camera.projectionMatrix.elements[0];
    // the plane's own axes, turned so that y runs away from the eye: the near half of a wheel is its lower half
    for (const [u, f] of this.wells) {
      f.quiet += dt;
      f.k = Math.min(1, f.k + f.pace * dt);
      if (f.quiet > LOOK.lost || u.dead) f.over = true;
      if (f.over && (f.gone -= dt / LOOK.fade) <= 0) {
        this.wells.delete(u);
        this.light(f);
        continue;
      }
      f.open += Math.max(-dt * 2, Math.min(dt * 0.9, (f.stage === 2 ? 1 : 0) - f.open));
      this.axes(f);
      const power = smooth(clamp01(f.gone));
      if (u.obj?.visible && !u.dead) {
        this.core(f, dt, power);
        this.tie(f, dt, power);
      }
      this.mark(f, power);
      const rush = f.stage === 2 ? smooth(clamp01((f.k - 1 + LOOK.rush) / LOOK.rush)) : 0;
      this.well(f, dt, power * (1 + 0.8 * rush), 1 - 0.95 * rush);
      this.streams(f, dt, power, units);
    }
    for (let i = this.done.length; i--; ) {
      const f = this.done[i];
      if ((f.clock += dt) > LOOK.after) this.done.splice(i, 1);
      else {
        this.axes(f);
        this.collapse(f, dt);
      }
    }
    const aim = this.aim;
    if (aim) {
      _p.set(aim.x, aim.y, 0);
      this.square(_p, aim.r, MARK, aim.ok ? 0.8 : 0.25, 0, 0, FLAT_X, FLAT_Y);
    }
    this.end();
    this.lens?.end();
  }

  /** The ships it darkened have their light back. */
  light(f) {
    for (const t of f.dimmed) unitDim(t, 0);
    f.dimmed.clear();
  }

  /** How large `r` is at the mass shadow, to the screen's height. */
  seen(f, r) {
    return (r * this.tall) / 2 / Math.max(1, this.cam.distanceTo(f.at));
  }

  axes(f) {
    _y.set(f.at.x - this.cam.x, f.at.y - this.cam.y, 0);
    if (_y.lengthSq() < 1) _y.set(0, 1, 0);
    _y.normalize();
    _x.set(_y.y, -_y.x, 0);
    f.yaw = Math.atan2(_x.y, _x.x) / 6.2831853;
  }

  /** Where it is drawn from: the ship's core. */
  core(f, dt, power) {
    const u = f.u,
      size = CORE_SIZE * (u.scale || 1),
      k = f.stage === 1 ? f.k : 1,
      hum = 0.85 + 0.15 * Math.sin(this.time * (9 + 14 * k));
    _core.set(...CORE).applyMatrix4(u.obj.matrixWorld);
    this.square(_core, size * (3 + 9 * k * k), FLASH, (0.16 + 0.75 * k * k) * hum * power, k, f.seed + Math.floor(this.time * 12));
    for (const b of f.coreBolts) {
      if ((b.crackle -= dt) <= 0) {
        b.crackle = rnd(0.04, 0.14);
        shake(b.jag);
        b.way.set(rnd(-1, 1), rnd(-1, 1), rnd(-0.6, 1)).normalize();
        b.on = Math.random() < 0.25 + 0.7 * k;
      }
      if (!b.on) continue;
      const long = size * (2.1 + 3.6 * k);
      b.path.forEach((p, i) => {
        const t = i / (b.path.length - 1);
        p.copy(_core).addScaledVector(b.way, size * 0.85 + long * t);
        kink(p, b.jag, i, 4, long * 0.13 * Math.min(1, t * 4), long * 0.03);
      });
      this.ribbon(b.path, b.path.length, t => size * 0.17 * (1.15 - t), BOLT, power * (0.35 + 0.75 * k), 0);
    }
    for (const m of f.motes) {
      m.at += dt * (0.5 + 1.3 * k);
      if (m.at > 1) {
        m.at = -rnd(0, 0.5);
        m.way.set(rnd(-1, 1), rnd(-1, 1), rnd(-0.4, 1)).normalize();
      }
      if (m.at < 0) continue;
      const far = size * (6 + 8 * k);
      _n.set(-m.way.y, m.way.x, 0);
      m.path.forEach((p, i) => {
        const t = Math.max(0, m.at - (1 - i / 4) * 0.16),
          left = (1 - t) * (1 - t * 0.4);
        p.copy(_core)
          .addScaledVector(m.way, far * left)
          .addScaledVector(_n, far * 0.5 * t * left);
      });
      this.ribbon(m.path, 5, t => size * 0.1 * (0.3 + t), STREAK, power * Math.min(1, m.at * 5) * (0.4 + k), 0.6);
    }
  }

  /** A thread from the ship to the circle, with pulses running along it: who does this. */
  tie(f, dt, power) {
    const k = f.stage === 1 ? 0.5 + 0.4 * f.k : 0.7;
    _v.subVectors(f.at, _core);
    _v.multiplyScalar(1 - Math.min(0.9, f.r / (_v.length() || 1)));
    const long = _v.length();
    _n.set(-_v.y, _v.x, 0).normalize();
    f.thread.forEach((p, j) => {
      const t = j / (f.thread.length - 1);
      p.copy(_core).addScaledVector(_v, t);
      p.z += long * 0.05 * Math.sin(Math.PI * t);
    });
    this.ribbon(f.thread, f.thread.length, () => f.r * 0.007, BOLT, power * k * (0.5 + 0.1 * Math.sin(this.time * 13)), 0);
    f.tether.forEach((s, i) => {
      s.at = (s.at + dt / 2.4) % 1;
      s.path.forEach((p, j) => {
        const t = clamp01(s.at * 1.3 - (1 - j / (s.path.length - 1)) * 0.3),
          turn = t * 15 + i * 2.1;
        p.copy(_core)
          .addScaledVector(_v, t)
          .addScaledVector(_n, Math.sin(turn) * long * 0.012 * Math.sin(Math.PI * t));
        p.z += Math.cos(turn) * long * 0.012 * Math.sin(Math.PI * t) + long * 0.05 * Math.sin(Math.PI * t);
      });
      this.ribbon(s.path, s.path.length, t => f.r * 0.009 * (0.3 + t), STREAK, power * k * Math.min(1, s.at * 6, (1 - s.at) * 8), 0.35);
    });
  }

  /** The circle that tells everyone where, from the first moment. */
  mark(f, power) {
    const k = f.stage === 1 ? f.k : 1,
      appear = f.stage === 1 ? smooth(clamp01(f.k * 9)) : 1;
    _p.copy(f.at);
    this.square(_p, f.r, MARK, power * appear * (0.75 + 0.35 * k), k, f.yaw, _x, _y);
  }

  /** The black hole: the wheel's far half, the hole over it, and the wheel's near half over the hole. */
  well(f, dt, power, squeeze) {
    const seed = f.stage === 1 ? 0.08 * smooth(clamp01(f.k * 6)) + 0.2 * smooth(clamp01((f.k - 0.1) / 0.9)) : 0.28 + 0.72 * smooth(f.open),
      grow = seed * squeeze * (1 + 0.02 * Math.sin(this.time * 11));
    if (!(grow > 0.01)) return;
    const hole = f.r * LOOK.hole * grow,
      wheel = f.r * LOOK.wheel * seed * Math.sqrt(squeeze),
      p = power * (0.5 + 0.7 * seed);
    _p.copy(f.at);
    const inner = (hole * 1.12) / wheel;
    // what falls in on the far side lies behind the hole, the rest in front of it
    this.infall(f, dt, hole, squeeze, p);
    for (const s of f.infall) if (s.drawn && s.behind) this.fall(f, s, p);
    this.square(_p, wheel, WHEEL, p, inner, f.yaw + 20, _x, _y, -0.06, 1);
    this.square(_p, hole * 3.2, HOLE, p, 0, 0);
    this.square(_p, wheel, WHEEL, p, inner, f.yaw + 10, _x, _y, -1, 0.06);
    for (const s of f.infall) if (s.drawn && !s.behind) this.fall(f, s, p);
    const tall = this.seen(f, hole);
    this.lens?.square(_p, hole * 5, 0, Math.min(0.42 * tall, 0.024) * power, 0.2, this.shape);
  }

  fall(f, s, p) {
    const power = p * 0.8 * Math.min(1, s.at * 5, Math.max(0, (1.1 - s.at) * 6));
    this.ribbon(s.path, s.path.length, t => f.r * 0.0045 * (0.25 + t), STREAK, power, s.hot);
  }

  infall(f, dt, hole, squeeze) {
    const n = f.stage === 1 ? f.k * f.k * 0.35 : 0.35 + 0.65 * f.open;
    f.infall.forEach((s, i) => {
      s.drawn = false;
      if (i / f.infall.length > n) return;
      s.at += dt * s.pace * (0.5 + 0.7 * f.open + 3 * (1 - squeeze));
      if (s.at > 1.1) {
        s.at = -rnd(0, 0.3);
        s.turn = rnd(0, 6.283);
      }
      if (s.at < 0) return;
      s.path.forEach((q, j) => {
        const t = clamp01(s.at - (1 - j / (s.path.length - 1)) * (0.22 + 0.25 * s.at)),
          left = Math.pow(1 - t, 0.62),
          far = hole * 1.15 + (f.r * s.from - hole * 1.15) * left, // it ends at the edge, never across the dark
          turn = s.turn + s.wind * (1 / Math.sqrt(0.3 + left) - 0.87);
        q.set(f.at.x + Math.cos(turn) * far, f.at.y + Math.sin(turn) * far, f.at.z + f.r * s.rise * left * left * left);
      });
      const head = s.path.at(-1);
      s.behind = (head.x - f.at.x) * _y.x + (head.y - f.at.y) * _y.y > 0;
      s.drawn = true;
    });
  }

  /** Dust, air and light drawn off the ships inside. */
  streams(f, dt, power, units) {
    if (f.stage !== 2 || !units) return;
    const near = (f.near ||= []);
    if ((f.look = (f.look || 0) - dt) <= 0) {
      f.look = 0.3;
      near.length = 0;
      for (const t of units)
        if (
          !t.dead &&
          !t.isFighter &&
          t !== f.u &&
          t.obj?.visible &&
          Math.hypot(t.x - f.at.x, t.y - f.at.y) < f.r * 1.05 &&
          near.length < LOOK.tornShips
        )
          near.push(t);
      // the nearer the middle, the less light reaches them; a ship Darth Nihilus feeds on is dark already
      const dark = f.r * LOOK.hole * 3.5;
      for (const t of near) {
        const d = Math.hypot(t.x - f.at.x, t.y - f.at.y);
        if (t.warDim?.want > 0 && !f.dimmed.has(t)) continue;
        if (d >= dark && !f.dimmed.has(t)) continue;
        f.dimmed.add(t);
        unitDim(t, 0.6 * clamp01(1.3 * (1 - d / dark)));
      }
    }
    if (!near.length) return;
    const most = Math.min(f.torn.length, near.length * 10);
    for (let i = 0; i < most; i++) {
      const s = f.torn[i];
      s.at += dt * s.pace;
      if (s.at > 1.05 || (s.at >= 0 && !s.ship)) {
        s.at = -rnd(0, 0.35);
        s.ship = null;
      }
      if (s.at < 0) continue;
      if (!s.ship) {
        s.ship = near[(Math.random() * near.length) | 0];
        const t = s.ship,
          l = t.halfLen || t.visualRadius || 60,
          w = t.halfWid || l * 0.4,
          c = Math.cos(t.heading || 0),
          h = Math.sin(t.heading || 0),
          ox = rnd(-0.8, 0.8) * l,
          oy = rnd(-0.7, 0.7) * w;
        s.a.set(t.x + c * ox - h * oy, t.y + h * ox + c * oy, (t.z || 0) + rnd(0, 0.7) * (t.height || w * 0.5));
        s.wide = Math.max(5, Math.min(16, l * 0.03));
      }
      _v.subVectors(f.at, s.a);
      const long = _v.length();
      _n.set(-_v.y, _v.x, 0).multiplyScalar(s.bend);
      s.path.forEach((q, j) => {
        const t = clamp01(s.at - (1 - j / (s.path.length - 1)) * (0.12 + 0.3 * s.at)),
          e = t * t * (1.6 - 0.6 * t);
        q.copy(s.a)
          .addScaledVector(_v, e)
          .addScaledVector(_n, Math.sin(Math.PI * e) * 0.5);
        q.z += Math.sin(Math.PI * e) * long * 0.05;
      });
      this.ribbon(s.path, s.path.length, t => s.wide * (0.35 + 0.65 * t), STREAK, power * f.open * Math.min(1, s.at * 6) * 1.1, 0.75);
    }
  }

  collapse(f, dt) {
    const t = f.clock,
      _at = _far.copy(f.at);
    // the circle goes as the first ring overtakes it; under the flash, for it darkens its middle
    if (t < 0.4) this.mark(f, 1 - t / 0.4);
    // the flash
    const flash = Math.exp(-t * 3.4);
    this.square(_at, f.r * (0.55 + 0.75 * Math.min(1, t * 5)), FLASH, flash * 2.4 * Math.min(1, t * 30 + 0.4), 1, f.seed);
    // the rings
    const out = 1 - Math.pow(1 - Math.min(1, t / 1.15), 3);
    if (t < 1.5) this.square(_at, f.r * 1.28 * out, RING, Math.pow(1 - t / 1.5, 1.6), 0.8, f.seed + t, _x, _y);
    if (t < 1.1) this.lens?.square(_at, f.r * 1.36 * out, 0, 0.016 * (1 - t / 1.1), 0, this.shape, _x, _y);
    const late = t - 0.16;
    if (late > 0 && late < 1.7)
      this.square(
        _at,
        f.r * 0.85 * (1 - Math.pow(1 - Math.min(1, late / 1.5), 3)),
        RING,
        Math.pow(1 - late / 1.7, 1.6) * 0.6,
        0.8,
        f.seed + 3 + t,
        _x,
        _y
      );
    // lightning out of the middle
    const spark = 1 - t / 0.75;
    if (spark > 0)
      for (const b of f.bolts) {
        if ((b.crackle -= dt) <= 0) {
          b.crackle = LOOK.crackle * rnd(0.6, 1.4);
          shake(b.jag);
          b.turn += rnd(-0.12, 0.12);
          b.on = Math.random() < 0.45;
          for (const o of b.forks) {
            o.at = rnd(0.2, 0.7);
            shake(o.jag);
            o.way.set(rnd(-1, 1), rnd(-1, 1), rnd(-0.3, 0.6)).normalize();
          }
        }
        if (!b.on) continue;
        const long = f.r * b.long * (0.4 + 0.6 * Math.min(1, t * 4));
        _v.set(Math.cos(b.turn), Math.sin(b.turn), b.rise);
        b.path.forEach((p, i) => {
          const s = i / (b.path.length - 1);
          kink(p.copy(_at).addScaledVector(_v, long * s), b.jag, i, 4, long * 0.09 * Math.min(1, s * 5), long * 0.02);
        });
        this.ribbon(b.path, b.path.length, s => f.r * 0.034 * Math.pow(1.02 - s, 1.5), BOLT, spark * 1.3, 0);
        for (const o of b.forks) {
          const root = b.path[Math.floor(o.at * (b.path.length - 1))],
            far = long * 0.35;
          _n.copy(_v).normalize().add(o.way).normalize();
          o.path.forEach((p, i) => {
            const s = i / (o.path.length - 1);
            p.copy(root)
              .addScaledVector(_n, far * s)
              .addScaledVector(o.jag[i], far * 0.07 * Math.min(1, s * 4));
          });
          this.ribbon(o.path, o.path.length, s => f.r * 0.016 * Math.pow(1.02 - s, 1.2), BOLT, spark * 0.65, 0);
        }
      }
    // what is left of it, blown out and dying
    for (const e of f.embers) {
      const life = t / (LOOK.after * e.life);
      if (life >= 1) continue;
      _q.copy(_at).addScaledVector(e.way, f.r * e.far * (1 - Math.exp(-t * 2.1)));
      this.square(_q, f.r * e.size * (1 + life), EMBER, (1 - life) * (1 - life) * 1.2, 0, e.hot);
    }
    // a bruise of shadow where it was
    const haze = 1 - t / LOOK.after;
    this.square(_at, f.r * (0.4 + 0.35 * out), WHEEL, Math.min(1, haze * 1.7) * smooth(clamp01((t - 0.6) / 0.5)), 0.01, f.yaw, _x, _y);
  }
}
