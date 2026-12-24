// Galactic War fork (GPL-3.0-or-later): how a ship comes out of hyperspace, and goes back in (warFx('arrivals')). A
// pinpoint of light far behind it, a streak of its own hull rushing in, a flash and a broken ripple where it stops dead, its engines
// flaring and settling, blue light on its plates and on ships near by, and thin trails that fade behind it. Leaving is the reverse.
//
// The Yuuzhan Vong have no such engines: their dovin basals fold space. A dark dent opens, the light round it bends inwards, and the
// ship is pushed out of it, or drawn in.
//
// Pictures only. All of it is told from what a battle fought elsewhere (spacemirror.js) sends too: where a ship is, which way it
// heads and how dark the jump leaves it. So nothing is lost by a pause, another speed, or joining in the middle; and nothing in the
// battle reads any of it. A departure has no sign but the ship's own leap, so that is what is looked for.
import * as THREE from 'three';
import { HYPER } from '../sim.js';
import { Ribbons, clamp01, line, smooth } from './ribbons.js';
import { warFx } from './fxlevel.js';
import { vongShip } from './vongshots.js';

const MOST = 9000, // vertices of light
  JUMPS = 400,
  LAMPS = 5; // of model.js's lights at once
const [GLINT, STREAK, TRAIL, FLASH, RIPPLE, FLARE, DENT, PULL, LENS, SINK] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
const STOP = 45, // the frame of a jump in which the ship has stopped (sim.js HYPER)
  START = 25, // and that in which it begins to move
  SPAN = HYPER.frames - HYPER.show,
  RUSH = HYPER.far - HYPER.gone[HYPER.show], // how far it still has to go as it comes in sight
  REST = HYPER.far - HYPER.gone[STOP]; // and as it stops: it drifts on that far
const LEAP = 5000, // units a second no ship flies
  OUT = 34, // frames a departure is drawn
  AWAY = 7; // the frame of it in which the ship is gone from sight
const FLANKS = [-0.86, -0.3, 0.38, 0.8]; // where trails begin, in shares of its half beam
const TAIL = 5; // points of a streak

const vertexShader = `
attribute vec4 look; // war hyper jump (how hyperjumpgpu.js knows it): kind, strength, age or openness, a number of its own
varying vec2 vUv; varying vec4 vLook;
void main() { vUv = uv; vLook = look; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

const fragmentShader = `
uniform float time;
varying vec2 vUv; varying vec4 vLook;
float hash(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x * 7.13 + p.y * 3.7); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
void main() {
  float kind = floor(vLook.x + 0.5), power = vLook.y, k = vLook.z, own = fract(vLook.w), r = length(vUv), cool = 1.0 - k, a = 0.0;
  vec2 dir = vUv / max(r, 0.001), seed = vec2(own * 61.0, own * 23.0);
  vec3 c = vec3(0.0), blue = vec3(0.2, 0.44, 1.0), white = vec3(0.82, 0.92, 1.0);
  if (kind == 0.0) {
    float x = abs(vUv.x), y = abs(vUv.y), f = max(0.0, 1.0 - r);
    c = white * (exp(-r * r * 260.0) * 1.5 + exp(-y * 70.0) * pow(1.0 - x, 5.0) * 0.8 + exp(-x * 90.0) * pow(1.0 - y, 9.0) * 0.4) + blue * exp(-r * r * 16.0) * f * 0.5;
  } else if (kind == 1.0) {
    float v = vUv.y, x = vUv.x / (0.14 + 0.86 * v * v), side = max(0.0, 1.0 - x * x); // (its taper is here: a ribbon that widens kinks what is drawn on it)
    float n = noise(vec2(x * 9.0 + own * 40.0, v * 1.6 - k * 3.0)) * 0.6 + noise(vec2(x * 23.0 - own * 17.0, v * 2.3 - k * 5.0)) * 0.4;
    float lines = smoothstep(0.42, 0.85, n), end = 1.0 - smoothstep(0.86, 1.0, v), t = v * v * end;
    c = blue * side * t * (0.12 + 0.75 * lines) + white * (exp(-x * x * 60.0) * 0.5 + lines * lines * side * 0.55) * t * v;
    c *= cool * cool;
  } else if (kind == 2.0) {
    float x = vUv.x, v = vUv.y, n = noise(vec2(v * 7.0 + own * 50.0, own * 9.0 + k * 1.4)) * 0.65 + noise(vec2(v * 19.0 - own * 30.0, k * 2.0)) * 0.35;
    float whole = smoothstep(k * 0.75, k * 0.75 + 0.4, v) * (1.0 - smoothstep(0.93, 1.0, v));
    float w = 0.25 + 0.75 * v; c = mix(blue, white, 0.2 * cool) * exp(-x * x * 5.0 / (w * w)) * (1.0 - x * x) * whole * (0.15 + 0.85 * smoothstep(0.3 + k * 0.3, 0.62 + k * 0.3, n)) * cool * cool * 0.8;
  } else if (kind == 3.0) {
    if (r >= 1.0) discard;
    float rays = noise(dir * 3.1 + seed) * 0.6 + noise(dir * 8.0 - seed) * 0.4, f = 1.0 - r;
    c = white * exp(-r * r * (900.0 + 2200.0 * k)) * 1.3 * cool + mix(blue, white, 0.4) * exp(-r * 13.0) * (0.25 + 0.9 * noise(vUv * 6.0 + seed)) * cool * cool * 0.8 + mix(blue, white, 0.2) * exp(-r * (13.0 - 9.0 * rays)) * rays * f * cool * 0.55 + blue * exp(-r * 3.6) * f * f * cool * cool * 0.45;
  } else if (kind == 4.0) {
    if (r >= 1.0) discard;
    float bend = noise(dir * 1.5 + seed) * 0.7 + noise(dir * 4.0 - seed) * 0.3, at = 0.2 + 0.62 * (1.0 - cool * cool) + (bend - 0.5) * 0.3, d = (r - at) * (r > at ? 30.0 : 13.0);
    float there = smoothstep(0.34, 0.68, noise(dir * 1.7 + seed * 1.7 + 4.0) * 0.8 + noise(dir * 7.0 + seed) * 0.25);
    c = mix(blue, white, 0.2) * exp(-d * d) * there * (0.7 + 0.3 * noise(vUv * 14.0 - seed)) * cool * sqrt(cool) * (1.0 - smoothstep(0.85, 1.0, r)) * 0.5;
  } else if (kind == 5.0) {
    float f = max(0.0, 1.0 - r);
    c = white * exp(-r * r * 60.0) * 1.1 + blue * exp(-r * r * 9.0) * f * 0.75 + blue * exp(-abs(vUv.y) * 26.0) * pow(max(0.0, 1.0 - abs(vUv.x)), 3.0) * 0.3;
  } else if (kind == 6.0) {
    if (r >= 1.0) discard;
    // k: how far open; a throat with torn lips, its folds winding inwards
    float tw = log(r + 0.05) * 3.2 + time * 5.0, co = cos(tw), si = sin(tw);
    vec2 q = mat2(co, -si, si, co) * vUv;
    float n = noise(q * 3.4 + seed) * 0.62 + noise(q * 8.5 - seed) * 0.38, lip = 0.66 * k * (0.78 + 0.46 * noise(dir * 2.6 + seed + time * 0.8));
    float dark = 1.0 - smoothstep(lip * 0.62, max(lip, 0.001), r), d = (r - lip) * 5.0, folds = smoothstep(0.42, 0.8, n), out1 = exp(-max(0.0, r - lip) * 5.5) * (1.0 - r);
    c = (vec3(0.28, 0.018, 0.07) * exp(-d * d) * (0.05 + 1.05 * folds * folds) + vec3(0.17, 0.06, 0.5) * out1 * folds) * (1.0 - dark * 0.9) * k + vec3(0.12, 0.0, 0.05) * dark * folds * 0.6 * k;
    a = max(max(dark * 0.94, exp(-d * d) * 0.8), out1 * 0.8 * (0.45 + 0.55 * n)) * smoothstep(0.0, 0.25, k);
  } else if (kind == 7.0) {
    if (r >= 1.0) discard;
    // light drawn in: thin arcs that wind round and run to the middle
    float ang = atan(vUv.y, vUv.x) / 6.28318 + 0.07 * log(r + 0.06) + 0.5, lane = ang * 34.0, id = mod(floor(lane), 34.0), g = hash(vec2(id, own * 91.0));
    float run = fract(r * 1.1 + time * (0.9 + 0.9 * g) + g * 7.0), x = abs(fract(lane) - 0.5) * 2.0;
    c = mix(vec3(0.3, 0.16, 0.8), vec3(0.7, 0.09, 0.12), g * g) * pow(max(0.0, 1.0 - x), 3.0) * step(0.45, g) * pow(1.0 - run, 2.5) * smoothstep(0.1, 0.3, r) * pow(1.0 - r, 1.4) * 0.95 * k;
  } else {
    if (r >= 1.0) discard;
    vec2 push;
    if (kind == 8.0) {
      float bend = noise(dir * 1.5 + 7.0) * 0.7 + noise(dir * 4.0) * 0.3, d = (r - 0.2 - 0.62 * (1.0 - cool * cool) - (bend - 0.5) * 0.3) * 6.0;
      push = dir * d * exp(-d * d) * bend * cool * power * (1.0 - smoothstep(0.8, 1.0, r));
    } else push = (dir * 1.0 + vec2(-dir.y, dir.x) * 0.5) * exp(-r * 2.6) * (1.0 - r) * k * power;
    push = clamp(push / vec2(vLook.w, 1.0), -0.5, 0.5);
    float w = min(1.0, length(push) * 14.0);
    gl_FragColor = vec4((push + 0.5) * w, 0.0, w);
    return;
  }
  gl_FragColor = vec4(max(c, vec3(0.0)) * power, clamp(a * min(power, 1.0), 0.0, 1.0));
}`;

const _p = new THREE.Vector3(),
  _q = new THREE.Vector3(),
  _s = new THREE.Vector3(),
  _t = new THREE.Vector3(),
  _across = new THREE.Vector3(),
  _z = new THREE.Vector3(0, 0, 1),
  _sphere = new THREE.Sphere(),
  _frustum = new THREE.Frustum(),
  _pm = new THREE.Matrix4(),
  _tint = [0, 0, 0, 0],
  _path = line(TAIL);
let wide = 0;
const evenWidth = () => wide;

/** The frame of a jump (sim.js HYPER.frames) a ship in sight is in, told from how dark it is. */
const frameOf = u => HYPER.show + (1 - clamp01(u.hyper.dark ?? 1)) * SPAN;
const fall = (f, from, to) => 1 - smooth(clamp01((f - from) / (to - from)));

/**
 * What a jumping ship's hull is coloured with, [red, green, blue, how much], or null for the black of Browser Edition: it comes in as
 * light and has its own colours back soon after it stops. (One array for all: it is read at once.)
 */
export function jumpTint(u) {
  if (!warFx('arrivals')) return null;
  if (!u.hyper) {
    // leaving: it takes on the light it goes as
    const vong = vongShip(u);
    _tint[0] = vong ? 0.13 : 0.24;
    _tint[1] = vong ? 0.01 : 0.47;
    _tint[2] = vong ? 0.09 : 1;
    _tint[3] = (vong ? 0.9 : u.visualRadius > 1500 ? 0.32 : 0.5) * u.warLeaving;
    return _tint;
  }
  const f = u.hyper.shown ? frameOf(u) : HYPER.show;

  if (vongShip(u)) {
    _tint[0] = 0.13;
    _tint[1] = 0.01;
    _tint[2] = 0.09;
    _tint[3] = 0.95 * fall(f, STOP + 4, STOP + 38);
  } else {
    const rush = fall(f, STOP - 4, STOP + 5);
    _tint[0] = 0.1 + 0.2 * rush;
    _tint[1] = 0.27 + 0.27 * rush;
    _tint[2] = 0.82 + 0.18 * rush;
    _tint[3] = (0.44 * rush + 0.17 * fall(f, STOP, STOP + 28)) * (u.visualRadius > 1500 ? 0.7 : 1); // (so much of one colour would be a cut-out)
  }
  return _tint;
}

const sizes = new WeakMap(); // a model -> how long, wide and high it is, and where its engines are

/** Ship `u`'s measures at its own size: `fore` and `aft` of its middle, half its `beam`, its `mid` height, up to six `engines`. */
function sizeOf(u) {
  const model = u.model,
    key = model?.model || u.type;
  let s = sizes.get(key);
  if (s && s.of === (u.scale || 1)) return s;
  const k = u.scale || 1,
    b = model?.box,
    r = u.visualRadius || 20;
  s = b
    ? { fore: -b.min.y * k, aft: b.max.y * k, beam: ((b.max.x - b.min.x) / 2) * k, mid: ((b.max.z + b.min.z) / 2) * k }
    : { fore: r, aft: r, beam: r * 0.4, mid: 0 };
  s.of = k;
  if (!(s.fore + s.aft > 0) || !Number.isFinite(s.fore + s.aft + s.beam + s.mid))
    Object.assign(s, { fore: r, aft: r, beam: r * 0.4, mid: 0 });
  const at = [...(u.proxies || []).filter(p => /engine/i.test(p.name) && !p.damage && !p.turbo), ...(u.engineGlows || [])]
      .map(p => p.local)
      .filter(l => l && l.x < 0 && Number.isFinite(l.x + l.y + l.z)),
    n = Math.min(6, at.length);
  s.engines = [];
  for (let i = 0; i < n; i++) s.engines.push(at[n < 2 ? 0 : Math.round((i * (at.length - 1)) / (n - 1))]);
  if (!n) s.engines.push({ x: -s.aft * 0.96, y: 0, z: s.mid });
  sizes.set(key, s);
  return s;
}

export class HyperJumps {
  constructor(renderer) {
    this.renderer = renderer;
    const make = scene => new Ribbons(scene, MOST, vertexShader, fragmentShader);
    this.light = make(renderer.scene); // what only adds light may be brighter than white (hdr.js)
    this.light.material.blendDst = THREE.OneFactor;
    this.light.mesh.renderOrder = 8;
    this.dark = new Ribbons(renderer.scene, 1200, vertexShader, fragmentShader);
    this.lens = renderer.post?.heatScene ? new Ribbons(renderer.post.heatScene, 1200, vertexShader, fragmentShader) : null;
    this.known = new Map(); // a ship -> its jump
    this.jumps = [];
    this.spare = [];
    this.bent = []; // the matrices of hulls that are drawn out for this frame
    this.bends = 0;
    this.lamps = Array.from({ length: LAMPS }, () => ({ x: 0, y: 0, z: 0, reach: 0, power: 0, vong: false }));
    this.lit = 0;
    this.stamp = 0;
    this.left = new Map(); // a side -> when a ship of its own last left
    this.clock = 0;
    this.stats = { worst: 0 };
    this.warm = 3; // frames in which each shader draws something too small to see, so that none is made at the first arrival
  }

  // --- what render.js tells

  /** Every ship on the screen, each frame, before it is drawn. False if it is not to be seen: it has left, or is still folded in space. */
  see(u, dt) {
    if (u.hyper) return this.arriving(u, dt);
    const j = this.known.get(u);
    if (j && j.out) {
      j.still = Math.hypot(u.x - j.x, u.y - j.y) > 40 ? 0 : j.still + dt;
      this.touch(j, u, dt);
      if (j.leapt ? j.still > 0.3 && !u.retreatFlight : Math.hypot(u.x - j.ox, u.y - j.oy) > 3) {
        // it flies on after all, or was only put elsewhere (a story's script): what leaves leaps on until it is taken away
        this.drop(j);
        if (u.warAt) {
          u.warAt.x = u.x;
          u.warAt.y = u.y;
          u.warAt.still = 0;
        }
        return true;
      }
      u.warLeaving = clamp01(j.f / 3); // (jumpTint)
      return j.vong ? j.f < AWAY + 4 : j.f < AWAY;
    }
    if (j) this.touch(j, u, dt);
    if (dt > 0) {
      const was = (u.warAt ||= { x: u.x, y: u.y, still: 0, at: this.stamp });
      // out of sight since (fog, a story's script): where it was then says nothing of a leap
      if (this.stamp - was.at > 1) (was.x = u.x), (was.y = u.y), (was.still = 0);
      was.at = this.stamp;
      const dx = u.x - was.x,
        dy = u.y - was.y,
        far = Math.hypot(dx, dy);
      was.x = u.x;
      was.y = u.y;
      if (
        far > Math.max(120, LEAP * Math.min(dt, 0.18)) &&
        u.isMobile !== false &&
        dx * Math.cos(u.heading) + dy * Math.sin(u.heading) > far * 0.96
      )
        this.depart(u, u.x - dx, u.y - dy, true);
      else if (u.isFighter) {
        // squadrons don't leap as a player withdraws: they hang where they are until the battle is over
        was.still = far > 0.01 ? 0 : was.still + dt;
        const now = u.retreatFlight ? 1 : this.clock - (this.left.get(u.player?.id) ?? -99) < 4 ? 0.5 : 0;
        if (now && was.still > 0.35 + ((u.id * 7) % 23) * 0.045 && u.player?.id >= 0) this.depart(u, u.x, u.y, false);
      }
    }
    return true;
  }

  arriving(u, dt) {
    const h = u.hyper;
    u.warAt = undefined;
    let j = this.known.get(u);
    if (j?.out) {
      this.drop(j);
      j = null;
    }
    if (h.shown) {
      const f = frameOf(u);
      if (!j) {
        if (f > HYPER.frames - 8 || !(j = this.begin(u, false))) return true;
        j.f = f;
      }
      // between two steps of the battle it goes on by itself, but never away from it
      j.f = Math.min(f + 1, Math.max(f - 1, j.f + dt * 30));
      this.touch(j, u, 0);
      if (f >= STOP) this.goal(j, u.x, u.y, HYPER.far - HYPER.gone[Math.min(HYPER.frames, f | 0)]);
      return !j.vong || j.f >= STOP - 2;
    }
    // Not in sight yet. Here h.f is known; a battle fought elsewhere gives only the place, which began at h.tx
    const c = Math.cos(h.h),
      s = Math.sin(h.h),
      way = (u.x - h.tx) * c + (u.y - h.ty) * s;
    let f = h.f;
    if (!j) {
      if (!(j = this.begin(u, false))) return true;
      j.still = 0;
    }
    if (h.f > 0 || way < -1) this.goal(j, h.tx, h.ty, 0);
    else {
      if (way < 1) j.still += dt;
      f = way < 1 ? 0 : START + way / 750;
      if (j.still > 0.1) this.goal(j, h.tx, h.ty, HYPER.far);
    }
    j.f = Math.min(HYPER.show, f);
    this.touch(j, u, 0);
    return true;
  }

  begin(u, out) {
    if (this.jumps.length >= JUMPS) return null;
    const j = this.spare.pop() || {},
      s = sizeOf(u);
    j.u = u;
    j.out = out;
    j.f = j.lost = j.still = 0;
    j.sure = false;
    j.vong = vongShip(u);
    j.small = !!u.isFighter;
    j.size = s;
    j.r = Math.max(6, Math.min(u.visualRadius || 20, (s.fore + s.aft) * 0.6));
    j.own = ((u.id || 0) * 0.61803) % 1;
    j.seen = this.stamp;
    j.ox = u.x;
    j.oy = u.y;
    this.known.set(u, j);
    this.jumps.push(j);
    return j;
  }

  drop(j) {
    this.known.delete(j.u);
    j.u.warLeaving = 0;
    j.f = 1e9;
  }

  /** Where it ends up, `left` before that place now. */
  goal(j, x, y, left) {
    const h = j.u.hyper.h ?? j.u.heading;
    j.gx = x + Math.cos(h) * left;
    j.gy = y + Math.sin(h) * left;
    j.sure = true;
  }

  touch(j, u, dt) {
    j.seen = this.stamp;
    j.f += dt * 30;
    j.x = u.x;
    j.y = u.y;
    j.z = u.z || 0;
    j.c = Math.cos(u.heading);
    j.s = Math.sin(u.heading);
  }

  /** Ship `u` leaves from (x, y): by leaps, or (`leapt` false) out of a standing squadron. */
  depart(u, x, y, leapt) {
    if (!u.isFighter) this.left.set(u.player?.id, this.clock);
    const old = this.known.get(u);
    if (old) this.drop(old);
    const j = this.begin(u, true);
    if (!j) return;
    this.touch(j, u, 0);
    j.ox = x;
    j.oy = y;
    j.leapt = leapt;
  }

  // --- each frame

  /** After the ships have been told of (see) and before they are drawn. */
  update(dt, camera) {
    const from = performance.now(),
      { light, dark, lens } = this;
    this.clock += dt;
    this.lit = this.bends = 0;
    const idle = !this.jumps.length && !this.warm;
    if (idle && !light.i && !dark.i && !lens?.i) return void this.stamp++;
    light.begin(dt, camera);
    dark.begin(dt, camera);
    lens?.begin(dt, camera);
    this.warp = !!this.renderer.post?.heat && lens;
    this.wide = camera.aspect || 1;
    _frustum.setFromProjectionMatrix(_pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    let n = 0,
      busy = 0;
    for (const j of this.jumps) if (!j.out && !j.small && j.f > STOP - 6 && j.f < STOP + 12) busy++;
    this.crowd = 1 / (1 + 0.045 * Math.max(0, busy - 2)); // many flashes at once are each a little less
    for (const j of this.jumps) {
      if (j.seen !== this.stamp) {
        // dead, taken away or out of sight: the light it left goes on for a moment
        j.f += dt * 30;
        j.lost += dt;
      }
      if (j.f >= (j.out ? OUT : HYPER.frames) || j.lost > 1.2) {
        // (one that has left stays known, so that it is not seen again)
        if (j.out && j.f < 1e8 && j.seen === this.stamp) j.f = Math.min(j.f, 1e6);
        else {
          if (this.known.get(j.u) === j) this.known.delete(j.u);
          if (j.u) j.u.warLeaving = 0;
          j.u = j.size = null;
          this.spare.push(j);
          continue;
        }
      } else {
        const span = (j.size.fore + j.size.aft) * 2 + 500;
        _sphere.center.set(j.x, j.y, j.z);
        _sphere.radius = span + (j.out || j.f < STOP + 45 ? RUSH : 0);
        if (_frustum.intersectsSphere(_sphere)) {
          j.dim = Math.max(0, 1 - j.lost / 1.2);
          if (j.out) j.vong ? this.folding(j) : this.leaving(j);
          else j.vong ? this.unfolding(j) : this.coming(j);
        }
      }
      this.jumps[n++] = j;
    }
    this.jumps.length = n;
    if (this.warm) {
      this.warm--;
      camera
        .getWorldDirection(_p)
        .multiplyScalar(camera.near * 3 + 1)
        .add(light.cam);
      for (const b of [light, dark, lens]) b?.square(_p, 1e-5, FLASH, 0.01, 0, 0);
    }
    light.end();
    dark.end();
    lens?.end();
    this.stamp++;
    this.stats.worst = Math.max(this.stats.worst, performance.now() - from);
  }

  /** The place `x` before and `y` beside the middle of jump `j`'s ship, `z` above it. */
  at(out, j, x, y, z) {
    return out.set(j.x + j.c * x - j.s * y, j.y + j.s * x + j.c * y, j.z + z);
  }

  /** _across and _q: a plane across jump `j`'s way, half turned to the eye. */
  facing(p, j) {
    _s.subVectors(this.light.cam, p).normalize();
    const to = _s.x * j.c + _s.y * j.s < 0 ? -1 : 1;
    _t.set(j.c * to, j.s * to, 0)
      .addScaledVector(_s, 0.9)
      .normalize();
    _across.crossVectors(_z, _t).normalize();
    _q.crossVectors(_t, _across);
  }

  /** _across: `long` along jump `j`'s way, as the eye sees it from `p`; _s: `high` across that. */
  along(p, j, long, high) {
    _t.subVectors(this.light.cam, p).normalize();
    _across.set(j.c, j.s, 0);
    _across.addScaledVector(_t, -_across.dot(_t));
    const seen = _across.length();
    if (seen > 0.02) _across.divideScalar(seen);
    else _across.copy(this.light.right);
    _s.crossVectors(_t, _across).multiplyScalar(high);
    _across.multiplyScalar(high + (long - high) * seen);
  }

  nearer(p, by) {
    _s.subVectors(this.light.cam, p);
    return p.addScaledVector(_s, Math.min(0.4, by / (_s.length() || 1)));
  }

  /** `least`: as small as it gets from afar, as a share of the distance. */
  far(p, r, least) {
    return Math.max(r, this.light.cam.distanceTo(p) * least);
  }

  streak(from, to, w, power, age, own) {
    for (let i = 0; i < TAIL; i++) _path[i].lerpVectors(from, to, i / (TAIL - 1));
    wide = w;
    const n = this.light.n;
    this.light.ribbon(_path, TAIL, evenWidth, STREAK, power, own);
    this.age(this.light.n - n, age);
  }

  thread(from, to, w, power, age, own) {
    _path[0].copy(from);
    _path[1].copy(to);
    wide = this.far(to, w, 0.0008);
    const n = this.light.n;
    this.light.ribbon(_path, 2, evenWidth, TRAIL, power, own);
    this.age(this.light.n - n, age); // (none, when it was too faint or there was no room)
  }

  /** The last `n` vertices carry an age: their place along is in their uv already. */
  age(n, k) {
    const b = this.light;
    for (let i = Math.max(0, b.n - n); i < b.n; i++) b.look[i * 4 + 2] = k;
  }

  lamp(p, reach, power, vong) {
    if (this.lit >= LAMPS || !(power > 0.02)) return;
    const l = this.lamps[this.lit++];
    l.x = p.x;
    l.y = p.y;
    l.z = p.z;
    l.reach = reach;
    l.power = power;
    l.vong = vong;
  }

  coming(j) {
    const { f, size: s, r, dim, own, light } = this.pick(j);
    if (f < HYPER.show) {
      // the pinpoint, where it will come in sight
      const k = clamp01((f - HYPER.show + 11) / 11);
      if (!j.sure || !(k > 0)) return;
      _p.set(j.gx - j.c * RUSH, j.gy - j.s * RUSH, j.z);
      return light.square(_p, this.far(_p, r * 0.5, 0.012) * (0.4 + 0.6 * k) * (j.small ? 0.5 : 1), GLINT, k * k * dim, 0, own);
    }
    const i = Math.min(HYPER.frames, f | 0),
      left = HYPER.far - HYPER.gone[i],
      come = RUSH - left, // how far it has come since
      rush = f < STOP;
    // the light it comes as: from there to its stern, and gone soon after it has stopped
    const faded = clamp01((f - STOP + 2) / 11);
    if (faded < 1) {
      const long = Math.max(60, Math.min(come, j.small ? 900 : 2600));
      this.at(_p, j, (rush ? s.fore * 0.75 : 0) - long - s.aft * 0.5, 0, s.mid);
      this.at(_q, j, rush ? s.fore * 0.85 : -s.aft * 0.5 + (s.fore + s.aft) * 0.3 * (1 - faded), 0, s.mid);
      this.streak(_p, _q, this.far(_q, s.beam * (j.small ? 0.9 : 0.8), j.small ? 0.0022 : 0.0028), 0.95 * dim * this.crowd, faded, own);
    }
    if (rush) {
      this.bend(j, 1 + Math.min(5, (1.5 * this.pace(f)) / (s.fore + s.aft)));
      this.at(_p, j, s.fore, 0, s.mid);
      if (!j.small) light.square(_p, this.far(_p, r * 0.5, 0.009), GLINT, 0.4 * dim * this.crowd, 0, own);
      return;
    }
    const t = f - STOP;
    // thin trails from its flanks and engines
    const trail = clamp01(t / (j.small ? 24 : 50));
    if (trail < 1) {
      const back = Math.min(come, j.small ? 420 : 900 + r * 3),
        n = j.small ? 1 : 4;
      for (let k = 0; k < n; k++) {
        const y = j.small ? 0 : s.beam * FLANKS[k],
          x = -s.aft * (k === 1 || k === 2 ? 0.95 : 0.75),
          len = back * (0.35 + 0.65 * ((own * 7 + k * 0.37) % 1));
        this.at(_p, j, x - len, y, s.mid);
        this.at(_q, j, x, y, s.mid);
        this.thread(_p, _q, Math.min(14, r * 0.02 + 0.8), 0.95 * dim, trail, (own + k * 0.23) % 1);
      }
    }
    // the flash where it stops: at the bow, which was first, and over the hull
    const life = 7 + Math.min(6, r * 0.004),
      flash = t / life;
    if (flash < 1) {
      this.at(_p, j, s.fore * 0.3, 0, s.mid);
      const big = j.small ? r * 1.8 : r * (r > 1500 ? 0.62 : 1.25) + 25;
      this.nearer(_p, Math.min(r * 0.5, big * 0.4));
      const R = this.far(_p, big, j.small ? 0.008 : 0.02) * (0.7 + 0.5 * flash);
      // drawn out along the way it came
      this.along(_p, j, R * (j.small ? 1 : 1.9), R);
      light.square(_p, 1, FLASH, (j.small ? 0.8 : 1) * dim * this.crowd, flash, own, _across, _s);
    }
    if (!j.small) {
      const wave = t / (16 + Math.min(16, r * 0.012));
      if (wave < 1) {
        // the ripple stands across its way, half turned to the eye: no circle on the battle's own plane
        this.at(_p, j, s.fore * 0.5, 0, s.mid);
        this.facing(_p, j);
        const wideR = r * (r > 1500 ? 0.7 : 1.15) + 40;
        light.square(_p, wideR, RIPPLE, dim * this.crowd, wave, own, _across, _q);
        if (this.warp) this.lens.square(_p, wideR * 1.1, LENS, 0.32 * dim, wave, this.wide);
      }
      const lamp = fall(t, 1, 20) * dim;
      this.at(_p, j, s.fore * 0.3, 0, s.mid + r * 0.5 + 40);
      this.lamp(_p, r * 1.35 + 350, 1.25 * lamp, false);
    }
    // its engines: a flare, then a steady glow until its own take over
    const glow = (1.25 * fall(t, 2, 24) + 0.42 * fall(t, 60, HYPER.frames - STOP)) * clamp01((t + 1) / 3) * dim;
    if (glow > 0.02)
      for (const e of s.engines) {
        this.at(_p, j, e.x, e.y, e.z);
        const q = Math.max(4, Math.min(r, 1600) * (s.engines.length > 2 ? 0.17 : 0.24)) * (0.75 + 0.5 * fall(t, 2, 24));
        this.nearer(_p, q * 0.35);
        light.square(_p, this.far(_p, q, 0.0035), FLARE, Math.min(1, glow), 0, own);
      }
  }

  /** Units it moves in frame `f`. */
  pace(f) {
    const i = Math.min(HYPER.frames - 1, f | 0);
    return HYPER.gone[i + 1] - HYPER.gone[i];
  }

  pick(j) {
    j.light = this.light;
    return j;
  }

  leaving(j) {
    const { f, size: s, r, dim, own, light } = this.pick(j),
      away = Math.max(0, (j.x - j.ox) * j.c + (j.y - j.oy) * j.s);
    if (f < AWAY && !j.small) this.bend(j, 1 + Math.min(5, 700 / (s.fore + s.aft)));
    // the streak it goes as: from where it stood to where it is, then only its end, far off
    const k = clamp01((f - 3) / (j.small ? 8 : 15)),
      long = j.small ? 1500 * clamp01(f / 5) : Math.min(away, 7000),
      base = j.small ? 0 : away - long;
    if (k < 1 && long > 1) {
      this.at(_p, j, base - away - s.aft + long * k * 0.8, 0, s.mid);
      this.at(_q, j, base - away + s.fore + long, 0, s.mid);
      this.streak(_p, _q, this.far(_p, s.beam * 0.7, 0.0028) * (1 - 0.8 * k), (j.small ? 1 : 1.1) * dim, k, own);
      if (f < 12) light.square(_q, this.far(_q, r * 0.4, 0.011) * (j.small ? 0.5 : 1), GLINT, dim * fall(f, 5, 12), 0, own);
    }
    // and what stays behind: a small flash, and threads that fade
    const flash = f / 9;
    _t.set(j.ox + j.c * s.fore * 0.4, j.oy + j.s * s.fore * 0.4, j.z + s.mid);
    if (flash < 1)
      light.square(
        _t,
        this.far(_t, j.small ? r * 1.3 : r * (r > 1500 ? 0.4 : 0.75) + 15, j.small ? 0.006 : 0.013),
        FLASH,
        0.8 * dim,
        flash,
        own
      );
    if (j.small) return;
    this.nearer(_t, 0);
    _t.z += r * 0.5 + 30;
    this.lamp(_t, r * 1.8 + 300, fall(f, 0, 12) * dim, false);
    const rest = f / OUT;
    for (let i = 0; i < 3; i++) {
      const y = s.beam * (i - 1) * 0.7;
      _p.set(j.ox - j.s * y - j.c * s.aft, j.oy + j.c * y - j.s * s.aft, j.z + s.mid);
      _q.copy(_p);
      const len = Math.min(away, 700 + r * 2.5) * (0.6 + 0.4 * ((own * 5 + i * 0.41) % 1));
      _q.x += j.c * len;
      _q.y += j.s * len;
      if (len > 5) this.thread(_q, _p, Math.min(14, r * 0.02 + 0.8), 0.8 * dim, rest, (own + i * 0.31) % 1);
    }
  }

  /** A dent in space, seen at `p`, `open` 0 to 1. */
  dent(j, p, open) {
    const { dim, size: s, r, own } = j,
      R = (j.small ? r * 1.7 : Math.max(s.beam * 1.9, Math.min(r * 0.8, 900)) + 20) * (0.55 + 0.45 * open);
    if (!(open > 0.01)) return;
    this.facing(p, j);
    this.dark.square(p, R, DENT, dim, open, own, _across, _q);
    if (j.small) return;
    this.light.square(p, R * 1.9, PULL, 0.75 * dim, open, own, _across, _q);
    if (this.warp) this.lens.square(p, R * 1.8, SINK, 0.9 * dim, open, this.wide);
    _t.copy(p);
    _t.z += r * 0.4;
    this.lamp(_t, r * 1.8 + 200, 0.9 * open * dim, true);
  }

  unfolding(j) {
    const { f, size: s } = j;
    if (!j.sure || f < STOP - 16) return;
    // it opens before the ship is there, at the stern of where it will stop
    const open = smooth(clamp01((f - STOP + 16) / 14)) * fall(f, STOP + 12, STOP + 34);
    _p.set(j.gx - j.c * (REST + s.aft * 0.8), j.gy - j.s * (REST + s.aft * 0.8), j.z + s.mid);
    this.dent(j, _p, open);
    if (f >= STOP - 2 && f < STOP + 12) this.bend(j, 0.04 + 0.96 * smooth(clamp01((f - STOP + 2) / 13)), true);
  }

  folding(j) {
    const { f, size: s } = j,
      open = smooth(clamp01((f + 1) / 5)) * fall(f, AWAY + 3, OUT - 6);
    _p.set(j.ox + j.c * s.fore * 0.9, j.oy + j.s * s.fore * 0.9, j.z + s.mid);
    this.dent(j, _p, open);
    if (f < AWAY + 4 && !j.small) this.bend(j, Math.max(0.02, 1 - smooth(clamp01(f / (AWAY + 3)))), false, j.ox, j.oy);
  }

  // --- the hull itself, drawn longer or shorter for this frame only

  /** Its length times `k`: its bow stays where it is, or its stern. It may be drawn where it stood, at (x, y). */
  bend(j, k, stern = false, x = j.x, y = j.y) {
    const o = j.u.obj;
    if (j.seen !== this.stamp || !o?.visible) return;
    const b = (this.bent[this.bends++] ||= { o: null, was: new THREE.Matrix4() }),
      e = o.matrix.elements,
      by = stern ? (k - 1) * j.size.aft : (1 - k) * j.size.fore;
    b.o = o;
    b.was.copy(o.matrix);
    e[4] *= k; // (a model looks down its own -y)
    e[5] *= k;
    e[6] *= k;
    e[12] += x - j.x + j.c * by;
    e[13] += y - j.y + j.s * by;
  }

  /** Straight after the frame is drawn: the battle has its own back. */
  unbend() {
    for (let i = 0; i < this.bends; i++) {
      const b = this.bent[i];
      b.o.matrix.copy(b.was);
      b.o = null;
    }
    this.bends = 0;
  }

  /** The light it throws on hulls, in what is free of the lights that shots use (model.js boltLights). */
  shine(lights) {
    const at = lights.boltAt.value,
      tint = lights.boltTint.value;
    let n = Math.min(lights.boltN.value, at.length - this.lit);
    for (let i = 0; i < this.lit; i++, n++) {
      const l = this.lamps[i];
      at[n].set(l.x, l.y, l.z, l.reach);
      if (l.vong) tint[n].set(0.62, 0.1, 0.42, l.power);
      else tint[n].set(0.3, 0.55, 1, l.power);
    }
    if (this.lit) lights.boltN.value = n;
  }

  dispose() {
    this.unbend();
    for (const b of [this.light, this.dark, this.lens]) {
      if (!b) continue;
      b.mesh.parent?.remove(b.mesh);
      b.geometry.dispose();
      b.material.dispose();
    }
    for (const u of this.known.keys()) u.warLeaving = 0;
    this.known.clear();
    this.left.clear();
    this.jumps.length = this.spare.length = 0;
  }
}

/** A renderer's own, made in a battle's first frame, or null where the setting is off. */
export function hyperJumps(renderer) {
  const on = warFx('arrivals');
  if (on) return (renderer.hyperJumps ||= new HyperJumps(renderer));
  if (renderer.hyperJumps) {
    renderer.hyperJumps.dispose();
    renderer.hyperJumps = null;
  }
  return null;
}
