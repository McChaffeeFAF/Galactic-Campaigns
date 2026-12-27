// Galactic War fork (GPL-3.0-or-later): how a large ship dies (warFx('deaths')). Explosions run along its
// hull towards the place where it will break, light comes out of the seams, then it goes up in one last blast: a white-hot core, a thin
// shock ring and burning fragments. A ship that the mod gives a break-up of its own keeps that, with all of this round it; any other
// is cut in two or three (shipcut.js), and the pieces drift apart, their torn edges cooling, for the better part of a minute.
//
// The Yuuzhan Vong's ships are grown, not built: their coral cracks and shines from inside, no sparks fly, and instead of the ring the
// dovin basals' last void closes over the ship.
//
// Pictures only: render.js tells of each death (the simulation's own fx call, which battles fought elsewhere send too) and nothing in
// the battle reads any of it. Explosions, smoke, ring and fragments of all ships are one draw call; a wreck is a few more.
import * as THREE from 'three';
import { db } from '../../gamedata.js';
import { animName, getALA } from '../../ala.js';
import { buildModel, getModelData } from '../../model.js';
import { extraFxOn } from '../extrafx.js';
import { sizeClass } from '../sim.js';
import { Ribbons, clamp01 } from './ribbons.js';
import { cutHull, hullParts, hullSpots, seedOf, seeded, without } from './shipcut.js';
import { isMegaType } from './battleai.js';
import { breakUp } from './breakup.js';
import { warFx } from './fxlevel.js';
import { shownTurn } from './shownpose.js';

const MOST = 9000; // vertices
const PUFFS = 1500,
  CROWD = 700, // puffs past which wrecks smoke less
  WRECKS = 8,
  DYING = 14, // explosions told at once
  HELD = 200, // explosions of the mod's that wait
  KEPT = 10; // types whose cut hull is kept
const BUDGET = 1.6, // ms a frame for cutting ahead of time
  HURRY = 2.2; // and for a ship that is dying already
const PREPARE = 0.33; // of its hull left
const LIFE = 50,
  FADE = 9;
const LARGE = new Set(['FRIGATE', 'DESTROYER', 'CAPITAL', 'DREADNOUGHT', 'SUPER']),
  SMALL = /FIGHTER|BOMBER|CORVETTE|GUNSHIP|INTERCEPTOR/;
const VONG = /^War_Vong_/i,
  VONG_KIND = 16;
const [FIRE, SMOKE, CORE, RING, SPARK, CHUNK, TRAIL, RAY, VOID, HEART] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];

/** How a unit dies here: { seconds, vong, mega, cuts, booms }, or null for one that dies as it always has. */
export function deathPlan(u) {
  if (!u || u.isFighter || u.isSquad || u.squad || u.isStation || u.isPad || u.isMobile === false) return null;
  const type = u.type,
    r = u.visualRadius || 0,
    known = plans.get(type);
  // (kept with the size it was made for: a ship that comes in before its model has loaded has next to none yet)
  if (known && known.r === r) return known.plan;
  let plan;
  const cats = type.categories?.() || new Set(),
    large = [...cats].some(c => LARGE.has(c)) || LARGE.has(sizeClass(type));
  if (!large || [...cats].some(c => SMALL.test(c) && !/^ANTI/.test(c)) || r < 42) plan = null;
  else {
    const mega = isMegaType(type) || r > 1000,
      full = clamp01((r - 60) / 240);
    plan = {
      mega,
      vong: VONG.test(type.name),
      seconds: mega ? 5 : 1.35 + 1.75 * full,
      cuts: mega || r > 200 ? 2 : 1,
      booms: mega ? 40 : Math.round(8 + 14 * full)
    };
  }
  plans.set(type, { r, plan });
  return plan;
}
const plans = new WeakMap();

const common = `
vec3 hot(float t) {
  vec3 c = mix(vec3(0.0), vec3(0.46, 0.05, 0.01), smoothstep(0.0, 0.32, t));
  return mix(mix(c, vec3(1.0, 0.36, 0.05), smoothstep(0.24, 0.6, t)), vec3(1.0, 0.88, 0.62), smoothstep(0.6, 1.1, t));
}
vec3 blood(float t) {
  vec3 c = mix(vec3(0.0), vec3(0.34, 0.012, 0.045), smoothstep(0.0, 0.32, t));
  return mix(mix(c, vec3(0.95, 0.16, 0.17), smoothstep(0.24, 0.62, t)), vec3(1.0, 0.66, 0.55), smoothstep(0.7, 1.2, t));
}`;

const vertexShader = `
attribute vec4 look; // war ship deaths (how shipdeathgpu.js knows it): kind, strength, age or place along, a number of its own
varying vec2 vUv; varying vec4 vLook;
void main() { vUv = uv; vLook = look; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

const fragmentShader = `
uniform float time;
uniform sampler2D noise;
varying vec2 vUv; varying vec4 vLook;
${common}
void main() {
  float kind = floor(vLook.x + 0.5), power = vLook.y, k = vLook.z, own = fract(vLook.w), r = length(vUv), cool = 1.0 - k, a = 0.0;
  bool vong = kind > 15.5;
  if (vong) kind -= 16.0;
  vec2 seed = vec2(own * 7.31, own * 3.17);
  vec3 c = vec3(0.0);
  if (kind == 0.0) {
    if (r >= 1.0) discard;
    vec4 n1 = textureLod(noise, vUv * 0.2 + seed + k * 0.05, 0.0);
    vec4 n2 = textureLod(noise, vUv * (0.42 - 0.1 * k) + seed * 1.7 + (n1.rg - 0.5) * 0.35, 0.0);
    float n = n1.r * 0.38 + n2.r * 0.36 + n2.b * 0.26;
    float edge = 1.0 - r * 0.95 + (n - 0.5) * 1.9 - k * k * 0.85;
    float m = smoothstep(0.04, vong ? 0.2 : 0.5, edge) * (1.0 - smoothstep(0.72, 1.0, r));
    float t = (1.22 - 0.85 * r) * pow(cool, 1.5) * (vong ? 0.9 : 1.02) + (n2.r * 0.6 + n2.b * 0.4 - 0.5) * (vong ? 1.9 : 1.6) * (0.3 + 0.7 * cool);
    float lit = smoothstep(0.1, 0.75, t);
    c = (vong ? blood(t) : hot(t)) * m * min(1.0, cool * 3.0) + (vong ? vec3(0.055, 0.03, 0.045) : vec3(0.05, 0.045, 0.043)) * m * (1.0 - lit) * (0.5 + n) * min(1.0, cool * 1.6);
    a = m * mix(0.9, 0.62, lit) * min(1.0, cool * 1.6);
  } else if (kind == 1.0) {
    if (r >= 1.0) discard;
    vec4 n1 = textureLod(noise, vUv * 0.24 + seed + k * 0.03, 0.0);
    float n = n1.r * 0.6 + textureLod(noise, vUv * 0.55 + seed * 2.3 + (n1.rg - 0.5) * 0.25, 0.0).r * 0.4;
    float m = smoothstep(0.1, 0.85, (1.0 - r) * 1.1 + (n - 0.5) * 1.5) * (1.0 - r * r) * smoothstep(0.0, 0.12, k) * cool;
    c = (vong ? vec3(0.07, 0.05, 0.075) : vec3(0.062, 0.057, 0.054)) * (0.5 + n) * m + (vong ? blood(0.5 * n) : hot(0.5 * n)) * m * pow(cool, 14.0);
    a = m * 0.62;
  } else if (kind == 2.0) {
    float f = max(0.0, 1.0 - r), g = exp(-r * r * 55.0 / (0.25 + 0.75 * cool)), h = exp(-r * r * 7.0) * f;
    vec3 warm = vong ? vec3(1.0, 0.25, 0.35) : vec3(1.0, 0.56, 0.24);
    c = (vec3(1.0, 0.96, 0.88) * g * 1.7 + warm * h * 0.8) * cool * cool;
    a = g * cool * 0.8;
  } else if (kind == 9.0) {
    float f = max(0.0, 1.0 - r), n = textureLod(noise, vUv * 0.3 + seed, 0.0).r;
    c = vec3(1.0, 0.86, 0.66) * exp(-r * r * (16.0 + 14.0 * k)) * f * (0.55 + 0.9 * n) * pow(cool, 1.6) * 2.2;
  } else if (kind == 3.0) {
    if (r >= 1.0) discard;
    float n = textureLod(noise, vUv / max(r, 0.01) * 0.7 + seed, 0.0).r, m = textureLod(noise, vUv / max(r, 0.01) * 0.26 + seed * 2.0, 0.0).g;
    float at = 0.88 + 0.13 * (m - 0.5) + 0.03 * (n - 0.5), d = r - at, some = smoothstep(0.38, 0.78, m);
    float line = exp(-d * d * (d > 0.0 ? 8000.0 : 1500.0)) * (0.05 + 0.95 * some), skirt = smoothstep(0.45, at, r) * step(r, at);
    c = (mix(vec3(0.75, 0.86, 1.0), vec3(1.0, 0.62, 0.32), k) * line * (0.2 + 0.6 * n) + vec3(0.6, 0.45, 0.4) * pow(skirt, 5.0) * 0.2 * n * some) * pow(cool, 1.4);
    a = 0.0;
  } else if (kind == 4.0) {
    float v = vUv.y * 0.5 + 0.5, m = (1.0 - vUv.x * vUv.x) * pow(v, 2.2) * (1.0 - smoothstep(0.94, 1.0, v));
    c = hot(0.45 + 0.75 * v * cool) * m * cool * 1.5;
    a = 0.0;
  } else if (kind == 5.0) {
    vec4 n1 = textureLod(noise, vUv * 0.13 + seed, 0.0);
    float edge = 0.78 - max(abs(vUv.x + (n1.r - 0.5) * 0.9), abs(vUv.y * 0.9 + vUv.x * 0.35 * (own - 0.5) + (n1.g - 0.5) * 0.9));
    if (edge < 0.0) discard;
    float t = cool * cool * (0.35 + (n1.b - 0.4) * 1.7);
    c = (vong ? vec3(0.1, 0.075, 0.095) : vec3(0.13, 0.13, 0.135)) * (0.35 + 1.1 * n1.a) + (vong ? blood(t) : hot(t)) * 1.1;
    a = min(1.0, cool * 5.0);
    c *= a;
  } else if (kind == 6.0) {
    float v = vUv.y * 0.5 + 0.5, head = 1.0 - smoothstep(0.86, 1.0, v + 0.1 * vUv.x * vUv.x);
    vec4 n1 = textureLod(noise, vec2(vUv.x * 0.09 + own * 5.0, v * 0.75 - time * 0.35 + own * 9.0), 0.0);
    float m = smoothstep(0.1, 0.75, (1.0 - vUv.x * vUv.x) * (0.45 + 0.65 * v) + (n1.r - 0.5) * 1.5) * smoothstep(0.0, 0.35, v) * (1.0 - vUv.x * vUv.x) * head;
    float t = (pow(v, 2.6) * 1.15 + (n1.b - 0.5) * 0.5) * (0.25 + 0.75 * cool);
    c = ((vong ? blood(t) : hot(t)) * 1.15 + vec3(0.05, 0.046, 0.044) * (1.0 - smoothstep(0.1, 0.5, t))) * m * min(1.0, cool * 2.5);
    a = m * mix(0.6, 0.3, smoothstep(0.1, 0.6, t)) * min(1.0, cool * 2.5);
  } else if (kind == 7.0) {
    float v = vUv.y * 0.5 + 0.5, n = textureLod(noise, vec2(vUv.x * 0.1 + own * 3.0, own * 7.0 + time * 0.05), 0.0).r;
    float x = 1.0 - abs(vUv.x), m = x * x * pow(1.0 - v, 1.7) * smoothstep(0.0, 0.03, v) * sin(3.14159 * k) * (0.35 + 1.1 * n);
    c = (vong ? vec3(1.0, 0.25, 0.35) : vec3(1.0, 0.74, 0.45)) * m;
    a = 0.0;
  } else {
    if (r >= 1.0) discard;
    float hole = 0.62 * (1.0 - k * k) * (0.86 + 0.5 * textureLod(noise, vUv / max(r, 0.01) * 0.12 + seed + time * 0.03, 0.0).g * smoothstep(0.0, 0.2, r)), tw = log(r + 0.04) * 2.4 + time * 4.0, co = cos(tw), si = sin(tw);
    float n = textureLod(noise, vec2(co * vUv.x - si * vUv.y, si * vUv.x + co * vUv.y) * 0.3 + seed, 0.0).r;
    float on = smoothstep(0.0, 0.25, k) * smoothstep(0.0, 0.12, cool), ring = exp(-pow((r - hole) * 22.0, 2.0)) * (0.15 + 1.1 * n);
    float pull = exp(-max(0.0, r - hole) * 5.0) * (1.0 - r) * smoothstep(0.42, 0.75, n) * (0.1 + 0.9 * smoothstep(hole * 0.8, hole * 1.05 + 0.001, r));
    c = (vec3(1.0, 0.4, 0.5) * ring * 0.42 + vec3(0.5, 0.08, 0.3) * pull * 0.7) * on;
    a = max((1.0 - smoothstep(hole * 0.86, max(hole * 1.04, 0.001), r)) * 0.94, pull * 0.6) * on;
  }
  gl_FragColor = vec4(max(c, vec3(0.0)) * power, clamp(a * min(power, 1.0), 0.0, 1.0));
}`;

const edgeVertex = `
attribute vec4 look; // war ship break (how shipdeathgpu.js knows it): how far from the break, what it is, its row, one over the length
varying vec3 vAt; varying vec4 vLook;
void main() {
  vAt = position; vLook = look;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  wp.xyz += (cameraPosition - wp.xyz) * (look.y < 0.5 ? 0.0009 : 0.0);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;
const edgeFragment = `
uniform float heat, burn, grown, fade, seen;
varying vec3 vAt; varying vec4 vLook;
${common}
float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
void main() {
  if (fade > 0.0 && fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715)))) < fade) discard;
  vec3 q = vAt * vLook.w + 5.0, c = vec3(0.0);
  float n = noise(q * 24.0) * 0.6 + noise(q * 61.0) * 0.4, a = 1.0, x = vLook.x;
  if (vLook.y < 0.5) {
    float reach = max(burn, 0.001), soot = 1.0 - smoothstep(reach * 0.25, reach, x + (n - 0.5) * 0.75 * reach), t;
    if (grown > 0.5) {
      float vein = pow(1.0 - abs(2.0 * noise(q * 19.0 + n * 1.3) - 1.0), 22.0) + 0.5 * pow(1.0 - abs(2.0 * noise(q * 52.0) - 1.0), 14.0);
      t = heat * (1.0 * exp(-x * 30.0) + 1.15 * vein * (1.0 - 0.45 * x) * (1.0 - smoothstep(reach * 0.5, reach, x + (n - 0.5) * 0.4)));
    } else {
      float vein = pow(1.0 - abs(2.0 * n - 1.0), 5.0);
      float lit = smoothstep(0.34, 0.72, noise(q * 11.0));
      t = heat * (1.35 * (0.18 + lit) * exp(-x * (7.0 + 11.0 / (0.25 + reach)) - (n - 0.4) * 2.4) + vein * 0.75 * lit * exp(-x * 5.0 / reach));
    }
    c = (grown > 0.5 ? blood(t) : hot(t)) * smoothstep(0.02, 0.3, t);
    a = max(soot * 0.9 * min(1.0, burn * 4.0), smoothstep(0.1, 0.5, t));
    c += vec3(0.022, 0.02, 0.019) * a;
  } else if (vLook.y < 1.5) {
    float big = noise(q * 13.0), t;
    if (grown > 0.5) {
      float vein = pow(1.0 - abs(2.0 * noise(q * 30.0) - 1.0), 4.0);
      t = heat * (0.2 + 0.95 * vein + 0.7 * smoothstep(0.45, 0.8, big));
      c = vec3(0.06, 0.032, 0.05) * (0.4 + n);
    } else {
      float row = vLook.z * 24.0, deck = smoothstep(0.3, 0.42, abs(fract(row) - 0.5)), room = hash(vec3(floor(row), floor(x * 15.0 + hash(vec3(floor(row), 1.0, 2.0))), 3.0));
      t = heat * (0.05 + 0.85 * smoothstep(0.38, 0.75, big) * (0.45 + 0.75 * room) + 0.35 * room * room) * (1.0 - 0.6 * deck);
      c = vec3(0.02, 0.019, 0.018) + vec3(0.075, 0.072, 0.07) * deck * (0.4 + n) + vec3(0.03) * room * n;
    }
    t += (n - 0.5) * 0.9 * min(1.0, heat);
    c += grown > 0.5 ? blood(t) : hot(t);
  } else {
    float t = heat * (0.1 + 0.7 * x * n * 1.6);
    c = (grown > 0.5 ? vec3(0.07, 0.045, 0.06) : vec3(0.06, 0.058, 0.057)) * (0.4 + n) + (grown > 0.5 ? blood(t) : hot(t));
  }
  a *= seen;
  gl_FragColor = vec4(c * seen, a);
}`;

/** Four kinds of noise that tile, for the fireballs; in slices, for it is some 260,000 sums. */
function* noiseTexture(due) {
  const S = 128,
    data = new Uint8Array(S * S * 4),
    rand = seeded(20261224),
    grids = [4, 8, 16, 32, 64].map(n => ({ n, v: Float32Array.from({ length: n * n * 2 }, rand) }));
  const at = ({ n, v }, x, y, w) => {
    const X = (x / S) * n,
      Y = (y / S) * n,
      i = Math.floor(X),
      j = Math.floor(Y),
      s = (X - i) * (X - i) * (3 - 2 * (X - i)),
      t = (Y - j) * (Y - j) * (3 - 2 * (Y - j)),
      g = (a, b) => v[((b % n) * n + (a % n)) * 2 + w];
    return (g(i, j) * (1 - s) + g(i + 1, j) * s) * (1 - t) + (g(i, j + 1) * (1 - s) + g(i + 1, j + 1) * s) * t;
  };
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      let r = 0,
        g = 0,
        b = 0,
        w = 0.5;
      for (const grid of grids) {
        const n = at(grid, x, y, 0),
          m = at(grid, x, y, 1);
        r += n * w;
        g += m * w;
        b += (1 - Math.abs(2 * m - 1)) * w;
        w *= 0.55;
      }
      const o = (y * S + x) * 4;
      data[o] = 255 * clamp01((r / 1.05 - 0.5) * 1.7 + 0.5);
      data[o + 1] = 255 * clamp01((g / 1.05 - 0.5) * 1.7 + 0.5);
      data[o + 2] = 255 * clamp01(((b / 1.05) ** 2 - 0.3) * 1.6 + 0.4);
      data[o + 3] = 255 * at(grids[4], x, y, 1);
    }
    if (due()) yield;
  }
  return data;
}

const _p = new THREE.Vector3(),
  _q = new THREE.Vector3(),
  _way = new THREE.Vector3(),
  _x = new THREE.Vector3(),
  _y = new THREE.Vector3(),
  _z = new THREE.Vector3(),
  _turn = new THREE.Quaternion(),
  _m = new THREE.Matrix4();
const NO_TINT = new THREE.Vector4(1, 1, 1, 0),
  BONES = new Float32Array(24 * 16);
for (let i = 0; i < 24; i++) for (let k = 0; k < 4; k++) BONES[i * 16 + k * 5] = 1;

// what a wreck's hull is drawn with: the ships' own materials, darker, and dissolving at the end
function wear() {
  const w = this.userData.wreck,
    U = this.material.uniforms;
  if (!U) return;
  if (U.tint) U.tint.value = w.tint;
  if (U.dissolve) U.dissolve.value = w.fade;
  if (U.boneMatrices) U.boneMatrices.value = BONES;
  this.material.uniformsNeedUpdate = true;
}
function unwear() {
  const U = this.material.uniforms;
  if (!U) return;
  if (U.tint) U.tint.value = NO_TINT;
  if (U.dissolve) U.dissolve.value = 0;
  this.material.uniformsNeedUpdate = true;
}
function warm() {
  const w = this.userData.wreck,
    U = this.material.uniforms;
  U.heat.value = w.heat;
  U.burn.value = w.burn;
  U.grown.value = w.vong ? 1 : 0;
  U.fade.value = w.fade;
  U.seen.value = w.seen;
  this.material.uniformsNeedUpdate = true;
}

export class ShipDeaths extends Ribbons {
  constructor(renderer) {
    super(renderer.scene, MOST, vertexShader, fragmentShader);
    this.renderer = renderer;
    this.scene = renderer.scene;
    this.noise = new THREE.DataTexture(new Uint8Array(128 * 128 * 4).fill(128), 128, 128, THREE.RGBAFormat);
    this.noise.wrapS = this.noise.wrapT = THREE.RepeatWrapping;
    this.noise.minFilter = this.noise.magFilter = THREE.LinearFilter;
    this.noise.needsUpdate = true;
    this.material.uniforms.noise = { value: this.noise };
    this.edges = new THREE.ShaderMaterial({
      uniforms: { heat: { value: 0 }, burn: { value: 0 }, grown: { value: 0 }, fade: { value: 0 }, seen: { value: 1 } },
      vertexShader: edgeVertex,
      fragmentShader: edgeFragment,
      transparent: true,
      depthWrite: true,
      side: THREE.DoubleSide,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor
    });
    // the hearts of the blasts, true light: it adds and hides nothing, so high dynamic range lets it be brighter than white
    this.hearts = new Ribbons(renderer.scene, 200, vertexShader, fragmentShader);
    this.hearts.material.uniforms.noise = this.material.uniforms.noise;
    this.hearts.material.blendDst = THREE.OneFactor;
    this.hearts.mesh.renderOrder = 8;
    this.puffs = [];
    this.spare = [];
    this.dying = [];
    this.wrecks = [];
    this.fading = []; // the mod's own wrecks
    this.held = [];
    this.uncut = new Set();
    this.cut = new Map(); // a type's name -> { state, hull, used }
    this.jobs = [];
    this.shown = [];
    this.look3 = 0;
    this.rand = seeded(77);
    this.until = 0;
    this.stats = { worst: 0, worstCut: 0, worstDeath: 0, cuts: 0, dropped: 0, missed: 0 };
    this.due = () => performance.now() >= this.until;
    this.jobs.push({ gen: this.dress() });
  }

  *dress() {
    const data = yield* noiseTexture(this.due);
    this.noise.image.data.set(data);
    this.noise.needsUpdate = true;
    // both shaders are made ready now, not in the frame of the first death
    const flat = new THREE.BufferGeometry();
    flat.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
    flat.setAttribute('look', new THREE.BufferAttribute(new Float32Array(12), 4));
    flat.setIndex(new THREE.BufferAttribute(new Uint16Array([0, 1, 2]), 1));
    const mesh = new THREE.Mesh(flat, this.edges);
    mesh.onBeforeRender = warm;
    mesh.userData.wreck = { heat: 0, burn: 0, vong: false, fade: 0, seen: 0 };
    mesh.frustumCulled = false;
    this.ready(mesh);
    this.ready(this.mesh);
    this.ready(this.hearts.mesh);
    yield;
    this.show(mesh, flat);
  }

  ready(mesh) {
    const r = this.renderer.renderer;
    try {
      r?.compileAsync?.(mesh, this.renderer.camera, this.scene)?.catch?.(() => {});
    } catch {}
  }

  /** Draws `mesh` for one frame where it can't be seen, so that its shape is on the graphics card before it is needed. */
  show(mesh, done = null) {
    mesh.scale.setScalar(1e-5);
    mesh.position.copy(this.cam);
    this.scene.add(mesh);
    this.shown.push({ mesh, done, frames: 2 });
  }

  // --- what render.js tells

  /** An explosion of the mod's. True if it is held back for a moment: it may be that of a ship which dies here in its own way. */
  hold(x, y, z, size, big, file) {
    if (this.letGo || size < 40 || this.held.length >= HELD) return false;
    this.held.push([x, y, z, size, big, file]);
    return true;
  }

  release() {
    if (!this.held.length) return;
    const held = this.held;
    this.held = [];
    this.letGo = true;
    try {
      for (const h of held) this.renderer.explosion(...h);
    } finally {
      this.letGo = false;
    }
  }

  clock = 0; // seconds of battle: `time` is the shaders', and starts again every 1000 s

  /** A ship dies. True if all of it is drawn here; else the mod's own break-up of the ship follows (`joined`). */
  die(...how) {
    // (the simulation is in the middle of its step: nothing that goes wrong here may stop it)
    try {
      return this.breakApart(...how);
    } catch (e) {
      console.warn('a ship died the old way', e);
      return false;
    }
  }

  breakApart(u, cloneName, spin, vx, vy, vz, size) {
    const plan = !spin && u.obj?.visible && this.dying.length < DYING && deathPlan(u);
    if (!plan) return false;
    const from = performance.now(),
      all = hullParts(u.obj, u.hardpoints),
      parts = all.filter(p => !p.lost);
    if (!parts.length) return false; // nothing to break: the mod's blast has it
    const type = (cloneName && db.type(cloneName)) || u.type,
      file = type.str('Space_Model_Name'),
      own = !!(file && getModelData(file) && getALA(animName(file, 'DIE'))) && this.renderer.clones.length < 24;
    this.drop(u, size);
    u.syncObj();
    const r = u.visualRadius,
      scale = u.obj.scale.x || 1,
      rand = seeded(seedOf(u.type.name) + (u.id | 0) * 7919);
    const d = {
      ...plan,
      r,
      size,
      scale,
      rand,
      age: 0,
      next: 0,
      own,
      place: null, // whose place its points are in
      slow: clamp01((r - 60) / 900),
      vx,
      vy,
      vz,
      wreck: null,
      type: u.type,
      later: false,
      sound: this.hush(u)
    };
    // the points of its hull that explode, its hard points among them, from both ends towards the middle
    const spots = hullSpots(u.obj, parts, plan.booms * 3, rand);
    _m.copy(u.obj.matrix).invert();
    for (const hp of u.hardpoints || []) {
      if (spots.length > plan.booms * 30) break;
      hp.worldPos(_p);
      _p.applyMatrix4(_m);
      if (Number.isFinite(_p.x + _p.y + _p.z)) spots.push(_p.x, _p.y, _p.z, 0, 0, 1);
    }
    this.plot(d, spots);
    const holder = new THREE.Group();
    holder.position.copy(u.obj.position);
    shownTurn(u.obj, holder.quaternion);
    holder.scale.copy(u.obj.scale);
    holder.updateMatrixWorld(true);
    d.place = holder;
    this.dying.push(d);
    if (!own) {
      this.wreckOf(d, u, holder, all);
      if (this.renderer.gloryCamera && type.str('Glory_Cinematics')) this.renderer.gloryCamera.begin(type, holder);
    }
    this.stats.worstDeath = Math.max(this.stats.worstDeath, performance.now() - from);
    return !own;
  }

  /** The mod's own blast of the ship is not shown. (A battle fought elsewhere tells where it was a moment before or after.) */
  drop(u, size) {
    let best = -1,
      least = Math.max(60, u.visualRadius);
    this.held.forEach((h, i) => {
      const far = Math.hypot(h[0] - u.x, h[1] - u.y, h[2] - u.z);
      if (h[3] === size && far < least) {
        least = far;
        best = i;
      }
    });
    if (best < 0) return void this.stats.missed++;
    this.held.splice(best, 1);
    this.stats.dropped++;
  }

  /** The mod's break-up of the ship that has just died. */
  joined(clone) {
    try {
      if (warFx('deaths')) this.join(clone);
    } catch (e) {
      console.warn('a wreck burns as the mod has it', e);
    }
  }

  join(clone) {
    const d = this.dying[this.dying.length - 1];
    if (!d?.own || d.clone || d.age !== 0) return;
    d.clone = clone;
    d.place = clone.holder;
    clone.holder.updateMatrixWorld(true);
    const { main, end, bursts } = breakUp(clone),
      over = Math.min(end, clone.limit);
    d.later = main > d.seconds + 2 && main < clone.limit; // the hull gives long after: that is the moment, not ours
    this.fading.push({
      clone,
      d,
      main: d.later ? main : d.seconds,
      told: !d.later,
      end: end < clone.limit ? end : Infinity, // it goes in a blast of the mod's
      over,
      ended: !(end < clone.limit) || end - main < 2,
      bursts,
      wreck: { tint: new THREE.Vector4(0.02, 0.018, 0.017, 0), fade: 0 },
      due: 0,
      next: d.seconds + 1.5,
      on: false
    });
  }

  plot(d, spots) {
    const n = spots.length / 6;
    let lo = Infinity,
      hi = -Infinity,
      ax = 0;
    const span = [0, 1].map(k => {
      let a = Infinity,
        b = -Infinity;
      for (let i = 0; i < n; i++) {
        a = Math.min(a, spots[i * 6 + k]);
        b = Math.max(b, spots[i * 6 + k]);
      }
      return [a, b];
    });
    if (n) {
      ax = span[0][1] - span[0][0] >= span[1][1] - span[1][0] ? 0 : 1;
      [lo, hi] = span[ax];
    }
    d.ax = ax;
    d.lo = lo;
    d.hi = hi;
    d.booming = [];
    const used = new Uint8Array(n);
    for (let i = 0; i < d.booms && n; i++) {
      const f = i / d.booms,
        end = i % 2 ? 1 - 0.46 * f : 0.46 * f,
        want = lo + (hi - lo) * (i % 5 === 4 ? d.rand() : end);
      let best = 0,
        least = Infinity;
      for (let j = 0; j < n; j++) {
        const cost = Math.abs(spots[j * 6 + ax] - want) + (used[j] ? hi - lo : 0) + d.rand() * (hi - lo) * 0.06;
        if (cost < least) {
          least = cost;
          best = j;
        }
      }
      used[best] = 1;
      d.booming.push({
        at: d.seconds * 0.97 * f ** 0.72,
        size: d.r * (0.055 + 0.1 * f * f) * (0.7 + 0.7 * d.rand()) + 2.5,
        p: spots.slice(best * 6, best * 6 + 6)
      });
    }
  }

  // --- cutting ahead of time

  /** Looks for large ships that are nearly gone, and has their hulls cut. */
  foresee(world) {
    if ((this.look3 = (this.look3 + 1) % 20) !== 0) return;
    for (const u of world.units) {
      if (u.dead || u.isFighter || !u.obj || u.hyper) continue;
      const plan = deathPlan(u);
      // (a mega ship's hull at once: there are few, and theirs takes longest)
      if (!plan || !(plan.mega || u.health < u.maxHealth * PREPARE)) continue;
      const entry = this.cut.get(u.type.name);
      if (entry) entry.used = this.clock;
      else if (!this.uncut.has(u.type.name) && !this.breaksItself(u)) {
        const parts = hullParts(u.obj, u.hardpoints);
        // (none yet: its model is still to come, and must not count as a hull that can't be cut)
        if (parts.length && this.room(60)) this.order(u, plan, parts);
      }
    }
  }

  /** True if the mod has a break-up for it (any of its clones: which one it is, only the battle knows). */
  breaksItself(u) {
    const all = u.type.list('Death_Clone');
    for (let i = 1; i < all.length; i += 2) {
      const file = db.type(all[i])?.str('Space_Model_Name');
      if (file && getALA(animName(file, 'DIE'))) return true;
    }
    return !!getALA(animName(u.type.str('Space_Model_Name') || '', 'DIE'));
  }

  /** Makes room for one more type's hull: that of the type unused for longest goes, if for `idle` seconds. */
  room(idle = 0) {
    if (this.cut.size < KEPT) return true;
    let old = null;
    for (const [name, e] of this.cut)
      if (e.state === 'ready' && this.clock - e.used >= idle && (!old || e.used < old[1].used) && !this.wrecks.some(w => w.entry === e))
        old = [name, e];
    if (!old) return false;
    this.free(old[1].hull);
    this.cut.delete(old[0]);
    return true;
  }

  /** A hull that can't be cut: not tried again. */
  giveUp(entry) {
    entry.state = 'none';
    this.uncut.add(entry.name);
    if (this.cut.get(entry.name) === entry) this.cut.delete(entry.name);
  }

  order(u, plan, parts = null) {
    this.room();
    const entry = { name: u.type.name, state: 'cutting', hull: null, used: this.clock, parts: parts || hullParts(u.obj, u.hardpoints) };
    this.cut.set(u.type.name, entry);
    const seed = seedOf(u.type.name);
    this.jobs.push({ entry, gen: this.make(entry, u.obj, plan, seed) });
    return entry;
  }

  *make(entry, obj, plan, seed) {
    const materials = entry.parts.map(p => p.material),
      hull = yield* cutHull(obj, entry.parts, { cuts: plan.cuts, seed, vong: plan.vong, due: this.due });
    if (!hull || hull.pieces.length < 2) {
      if (hull) this.free(hull);
      this.giveUp(entry);
      return;
    }
    entry.materials = materials;
    entry.keys = entry.parts.map(p => p.key);
    entry.hull = hull;
    entry.parts = null;
    const seen = new Set();
    for (const P of hull.pieces) {
      for (const { geometry, part } of P.meshes) {
        const mesh = this.hullMesh(geometry, materials[part], { tint: NO_TINT, fade: 0 });
        mesh.frustumCulled = false;
        if (!seen.has(materials[part])) {
          seen.add(materials[part]);
          this.ready(mesh);
          yield;
        }
        this.show(mesh);
        yield;
      }
      if (P.edge) {
        const mesh = new THREE.Mesh(P.edge, this.edges);
        mesh.onBeforeRender = warm;
        mesh.userData.wreck = { heat: 0, burn: 0, vong: false, fade: 0, seen: 0 };
        mesh.frustumCulled = false;
        this.show(mesh);
        yield;
      }
    }
    entry.state = 'ready';
    this.stats.cuts++;
  }

  hullMesh(geometry, material, wreck) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.userData.wreck = wreck;
    mesh.onBeforeRender = wear;
    mesh.onAfterRender = unwear;
    return mesh;
  }

  free(hull) {
    for (const P of hull.pieces) {
      for (const m of P.meshes) m.geometry.dispose();
      P.edge?.dispose();
    }
  }

  work() {
    const hurry = this.dying.some(d => d.wreck && !d.wreck.hull);
    const from = performance.now();
    this.until = from + (hurry ? HURRY : BUDGET);
    // (one step a frame is enough where a job waits for a frame to be drawn)
    if (this.jobs.length) {
      const job = this.jobs[0];
      let done = true;
      try {
        done = job.gen.next().done;
      } catch (e) {
        console.warn('a hull could not be cut', e);
        if (job.entry) this.giveUp(job.entry);
      }
      if (done) this.jobs.shift();
    }
    this.stats.worstCut = Math.max(this.stats.worstCut, performance.now() - from);
  }

  // --- wrecks

  wreckOf(d, u, holder, parts) {
    let entry = this.cut.get(u.type.name);
    if (!entry) entry = this.uncut.has(u.type.name) ? { state: 'none' } : this.order(u, d, parts);
    entry.used = this.clock;
    const job = this.jobs.findIndex(j => j.entry === entry);
    if (job > 0) this.jobs.unshift(...this.jobs.splice(job, 1)); // before those that are only foreseen
    const w = {
      entry,
      hull: null,
      holder,
      pieces: [],
      stand: null,
      vong: d.vong,
      r: d.r,
      rand: d.rand,
      tint: new THREE.Vector4(0.02, 0.02, 0.025, 0),
      heat: 0,
      burn: 0,
      fade: 0,
      seen: 1,
      age: -1, // since it broke
      limit: LIFE * (0.9 + 0.2 * d.rand()),
      vx: d.vx,
      vy: d.vy,
      vz: d.vz,
      slow: d.slow,
      emit: 0,
      materials: new Map(parts.map(p => [p.key, p.material])),
      lost: new Set(parts.filter(p => p.lost).map(p => p.key)),
      own: [] // shapes that only this wreck has
    };
    d.wreck = w;
    this.scene.add(holder);
    this.wrecks.push(w);
    let live = 0;
    for (let i = this.wrecks.length - 1; i >= 0; i--)
      if (++live > WRECKS) this.wrecks[i].limit = Math.min(this.wrecks[i].limit, Math.max(0, this.wrecks[i].age) + FADE);
    if (entry.state !== 'ready') {
      // the whole hull stands in until the pieces are cut
      const data = getModelData(u.type.str('Space_Model_Name'));
      if (data) {
        const inst = buildModel(data, { teamColor: u.player && u.player.id >= 0 ? u.player.color : null });
        for (const [name, part] of inst.meshByName) if (/LIGHT|WINDOW|ENGINE|GLOW|SHIELD/.test(name)) part.visible = false;
        w.stand = inst.root;
        holder.add(w.stand);
      }
    } else this.assemble(w);
  }

  assemble(w) {
    const { entry } = w,
      hull = (w.hull = entry.hull);
    entry.used = this.clock;
    if (w.stand) w.holder.remove(w.stand);
    w.stand = null;
    const lost = new Set(entry.keys.flatMap((key, i) => (w.lost.has(key) ? [i] : [])));
    for (const P of hull.pieces) {
      const group = new THREE.Group(),
        inner = new THREE.Group();
      group.position.copy(P.centre);
      inner.position.copy(P.centre).negate();
      group.add(inner);
      for (const m of P.meshes) {
        let { geometry } = m;
        if (lost.size && m.runs?.some(r => lost.has(r[0]))) {
          geometry = without(m, lost);
          if (!geometry) continue;
          w.own.push(geometry);
        }
        inner.add(this.hullMesh(geometry, w.materials.get(entry.keys[m.part]) || entry.materials[m.part], w));
      }
      if (P.edge) {
        const mesh = new THREE.Mesh(P.edge, this.edges);
        mesh.userData.wreck = w;
        mesh.onBeforeRender = warm;
        mesh.renderOrder = 1;
        inner.add(mesh);
      }
      w.holder.add(group);
      w.pieces.push({ group, inner, P, v: new THREE.Vector3(), axis: new THREE.Vector3(), rate: 0, due: 0, mouth: mouthOf(P.rims) });
    }
  }

  /** The hull parts: which way each piece goes, and how it tumbles. */
  part(w) {
    w.age = 0;
    if (!w.hull) return;
    const { ax, len, pieces } = w.hull,
      mid = (pieces.length - 1) / 2,
      rand = w.rand,
      quick = 1 - 0.62 * w.slow;
    w.pieces.forEach((q, i) => {
      const way = mid ? (i - mid) / mid : 0,
        speed = len * 0.055 * quick * (0.55 + 0.45 * clamp01(w.r / 150)); // a frigate's halves stay near each other
      q.v.set((rand() - 0.5) * speed * 0.8, (rand() - 0.5) * speed * 0.8, (rand() - 0.5) * speed * 1.1);
      q.v.setComponent(ax, way * speed * (0.8 + 0.4 * rand()));
      q.axis.set(rand() - 0.5, rand() - 0.5, (rand() - 0.5) * 1.4);
      q.axis.setComponent(ax, (rand() - 0.5) * 0.7);
      q.axis.normalize();
      q.rate = (0.05 + 0.05 * rand()) * quick * (way ? 1 : 0.5);
    });
  }

  drift(w, dt) {
    if (w.age >= 0) w.age += dt;
    const left = Math.exp(-Math.max(0, w.age) / 14),
      h = w.holder.position;
    h.x += w.vx * left * dt;
    h.y += w.vy * left * dt;
    h.z += w.vz * left * dt;
    if (w.age < 0) return true;
    const t = w.age;
    // it is thrown apart, then goes on slowly
    const push = Math.exp(-t / 3.5) + 0.2;
    for (const q of w.pieces) {
      q.group.position.addScaledVector(q.v, push * dt);
      q.group.quaternion.premultiply(_turn.setFromAxisAngle(q.axis, q.rate * Math.min(1, t / 1.5) * dt));
    }
    h.z -= 0.012 * w.r * clamp01(t / 30) * dt;
    // (a small ship's breaks are small: they glow longer, or nobody would see them)
    w.heat = 0.6 * Math.exp(-t / 5) + 0.42 * Math.exp(-t / 26) + 0.45 * (1 - clamp01(w.r / 150)) * clamp01((20 - t) / 8);
    w.burn = Math.min(1, 0.4 + t * 0.4);
    w.tint.w = 0.42 * clamp01(t / 5);
    const end = w.limit - t;
    if (end < FADE) {
      const k = clamp01(1 - end / FADE);
      w.tint.w = Math.max(w.tint.w, darken(k));
      w.fade = dissolve(k);
      w.heat *= 1 - clamp01(k * 2);
    }
    if (dt > 0 && end > FADE) this.smoulder(w, dt);
    return end > 0;
  }

  /** Fire and smoke out of the torn ends. */
  smoulder(w, dt) {
    const t = w.age,
      quiet = this.puffs.length > CROWD ? 0.35 : 1,
      blaze = Math.exp(-t / 4.5),
      rate = (5 + 15 * blaze) * (1 + 0.8 * w.slow) * (t < 34 ? 1 : 0.35) * quiet;
    for (const q of w.pieces) {
      const R = q.P.rims,
        n = R.length / 6;
      if (!n) continue;
      const mouth = q.mouth * w.holder.scale.x;
      q.inner.updateWorldMatrix(true, false);
      const E = q.inner.matrixWorld;
      for (q.due += rate * dt; q.due >= 1; q.due--) {
        const o = Math.floor(this.rand() * n) * 6;
        _p.set(R[o], R[o + 1], R[o + 2]).applyMatrix4(E);
        _way.set(R[o + 3], R[o + 4], R[o + 5]).transformDirection(E);
        const fire = this.rand() < 0.45 + 0.3 * blaze,
          s = Math.min(w.r * 0.12, Math.max(mouth, w.r * 0.22) * (fire ? 0.16 + 0.24 * blaze : 0.5)) * (0.5 + 0.9 * this.rand()),
          v = w.r * (0.02 + 0.03 * this.rand());
        this.puff(
          fire ? FIRE : SMOKE,
          _p,
          s * 0.55,
          s * (fire ? 1.5 : 2.6),
          (fire ? 0.6 + 0.5 * blaze : 3.6) * (0.7 + 0.6 * this.rand()) * (1 + w.slow),
          how(_way.x * v + w.vx * 0.3, _way.y * v + w.vy * 0.3, _way.z * v, w.vong, fire ? 0.5 + 0.4 * blaze : 0.7)
        );
      }
    }
  }

  // --- explosions

  puff(
    kind,
    p,
    from,
    to,
    life,
    { vx = 0, vy = 0, vz = 0, power = 1, vong = false, drag = 0.7, delay = 0, tail = 0, spin = 0, near = 0.5, axes = null } = NONE
  ) {
    if (this.puffs.length >= PUFFS) {
      if (kind !== CORE && kind !== RING && kind !== VOID && kind !== HEART) return null;
      // a blast is not left out for want of room: some smoke goes
      const i = Math.max(
        0,
        this.puffs.findIndex(f => f.base === SMOKE || f.base === CHUNK)
      );
      this.spare.push(this.puffs[i]);
      this.puffs.splice(i, 1);
    }
    const f = this.spare.pop() || { x: 0, y: 0, z: 0 };
    f.kind = kind + (vong ? VONG_KIND : 0);
    f.base = kind;
    f.x = p.x;
    f.y = p.y;
    f.z = p.z;
    f.from = from;
    f.to = to;
    f.life = life;
    f.age = -delay;
    f.vx = vx;
    f.vy = vy;
    f.vz = vz;
    f.power = power;
    f.drag = drag;
    f.tail = tail;
    f.turn = this.rand() * 6.283;
    f.spin = spin || (this.rand() - 0.5) * 0.35;
    f.own = this.rand() * 0.999;
    f.near = near;
    f.axes = axes;
    this.puffs.push(f);
    return f;
  }

  light(p, r) {
    if (!extraFxOn() || !Number.isFinite(p.x + p.y + p.z + r)) return;
    const list = (this.renderer.blasts ||= []);
    list.push({ x: p.x, y: p.y, z: p.z, r, until: performance.now() + 380 });
    if (list.length > 12) list.shift();
  }

  toss(out, by) {
    const rand = this.rand,
      a = rand() * 6.283,
      z = rand() * 2 - 1,
      s = Math.sqrt(1 - z * z);
    return out.set(Math.cos(a) * s * by, Math.sin(a) * s * by, z * by);
  }

  /** One explosion of the chain at `p` (in the world), with `n` the way out of the hull. */
  boom(d, p, n, s) {
    const { vong } = d,
      rand = this.rand,
      long = (0.75 + 0.7 * d.slow) * (0.85 + 0.3 * rand());
    this.puff(CORE, p, s * 1.6, s * 2.4, 0.22 + 0.12 * d.slow, how(0, 0, 0, vong, 1, 0.7, 0, 0, 0, 0.8));
    for (let i = 0, many = 4 + (s > d.r * 0.1 ? 2 : 0); i < many; i++) {
      const v = this.toss(_way, s * 0.9);
      v.addScaledVector(n, s * (0.5 + 1.5 * rand()));
      this.puff(
        FIRE,
        _q.copy(p).addScaledVector(v, 0.22),
        s * (0.35 + 0.3 * rand()),
        s * (0.85 + 0.7 * rand()),
        long * (0.6 + 0.6 * rand()),
        how(d.vx + v.x, d.vy + v.y, d.vz + v.z, vong, 1, 2, i * 0.035)
      );
    }
    if (rand() < 0.6)
      this.puff(
        SMOKE,
        p,
        s * 0.7,
        s * 2,
        long * 3,
        how(d.vx + n.x * s * 0.3, d.vy + n.y * s * 0.3, d.vz + n.z * s * 0.3, vong, 0.8, 0.7, 0.35)
      );
    this.throwBits(d, p, n, s, vong ? 3 : 7);
    this.light(p, Math.max(160, s * 6));
  }

  /** Sparks off a metal hull; slow gobs of molten coral off a Yuuzhan Vong one. */
  throwBits(d, p, n, s, many) {
    const rand = this.rand;
    for (let i = 0; i < many; i++) {
      const v = this.toss(_way, 1).addScaledVector(n, 0.7),
        speed = s * (d.vong ? 0.8 + 1.4 * rand() : 2.2 + 4.5 * rand()) * (1 - 0.35 * d.slow);
      const x = d.vx + v.x * speed,
        y = d.vy + v.y * speed,
        z = d.vz + v.z * speed;
      if (d.vong)
        this.puff(CHUNK, p, s * 0.09 * (0.5 + rand()), s * 0.05, 1.3 + 1.2 * rand(), how(x, y, z, true, 1, 0.5, 0, 0, 2 * (rand() - 0.5)));
      else this.puff(SPARK, p, s * 0.022 + 0.35, s * 0.012, 0.5 + 0.7 * rand(), how(x, y, z, false, 1, 1.1, 0, 0.14));
    }
  }

  /** Where a blast is loudest: the seams of the hull, or the middle of it. */
  seams(d) {
    const breaks = d.wreck?.hull?.breaks;
    if (breaks) return breaks.map(p => p.clone().applyMatrix4(d.place.matrixWorld));
    return (d.cuts === 2 ? [0.36, 0.64] : [0.5]).map(f => {
      const v = new THREE.Vector3();
      v.setComponent(d.ax, d.lo + (d.hi - d.lo) * f);
      return v.applyMatrix4(d.place.matrixWorld);
    });
  }

  /** A blast at `at`, of `part` of the ship's full one; the one in which it goes has the ring, or the void. */
  last(d, at, part = 1, ring = true) {
    const { vong, rand, slow } = d,
      r = d.r * part,
      place = d.place.matrixWorld,
      long = (1 + 1.1 * slow) * (0.6 + 0.4 * part),
      middle = new THREE.Vector3();
    for (const p of at) middle.addScaledVector(p, 1 / at.length);
    const reach = Math.max(0.25, ((d.hi - d.lo) * d.scale) / 2),
      along = new THREE.Vector3().setComponent(d.ax, 1).transformDirection(place),
      mx = d.vx * 0.6,
      my = d.vy * 0.6,
      mz = d.vz * 0.6,
      two = at.length > 1;
    at.forEach((p, i) => {
      const late = i * 0.22;
      if (!vong) this.puff(CORE, p, r * 0.6, r * 0.9, 0.42 * long, how(mx, my, mz, false, two ? 0.9 : 1.05, 0.7, late, 0, 0, 0.9));
      if (!vong) this.puff(HEART, p, r * 0.3, r * 0.42, 0.5 * long, how(mx, my, mz, false, 1, 0.7, late, 0, 0, 1.1));
      for (let j = 0; j < 8; j++) {
        const v = this.toss(_way, r * (0.16 + 0.34 * rand()));
        v.addScaledVector(along, -0.45 * v.dot(along)); // out of the break, more than along the ship
        this.puff(
          FIRE,
          _q.copy(p).addScaledVector(v, 0.35),
          r * (0.08 + 0.08 * rand()),
          r * (0.18 + 0.16 * rand()),
          long * (0.9 + 1.1 * rand()),
          how(mx + v.x, my + v.y, mz + v.z, vong, 1, 1.5 / long, late + 0.05 * rand(), 0, 0, 0.4)
        );
      }
      for (let j = 0; j < 5; j++) {
        const v = this.toss(_way, r * 0.12);
        this.puff(
          SMOKE,
          _q.copy(p).addScaledVector(v, 1.2),
          r * 0.2,
          r * (0.4 + 0.25 * rand()),
          long * (4 + 3 * rand()),
          how(v.x * 0.5, v.y * 0.5, v.z * 0.5, vong, 0.7, 0.4, 0.5 * long + late)
        );
      }
      this.throwBits(d, p, NOWAY, r * 0.24, vong ? 8 : 26);
      this.light(p, r * 3);
    });
    if (ring && vong) this.puff(VOID, middle, reach * 1.1, reach * 0.85, 1.1 * long, how(0, 0, 0, false, 1, 0.7, 0, 0, 1e-6, 1));
    else if (ring) {
      const tilt = new THREE.Vector3((rand() - 0.5) * 0.7, (rand() - 0.5) * 0.7, 1).normalize(),
        x = new THREE.Vector3(1, 0, 0).cross(tilt).normalize(),
        f = this.puff(RING, middle, r * 0.3, r * (d.mega ? 2 : 2.6), 0.9 * long, how(0, 0, 0, false, 1, 0.7, 0, 0, 0, 0));
      if (f) f.axes = [x, new THREE.Vector3().crossVectors(tilt, x)];
    }
    // burning fragments, and the cold bits that hang about
    const many = Math.round((d.mega ? 26 : 7 + 12 * clamp01((d.r - 60) / 240)) * (vong ? 0.7 : 1) * part * (ring ? 1 : 0.5));
    for (let i = 0; i < many; i++) {
      const v = this.toss(_way, r * (0.3 + 0.65 * rand()) * (1 - 0.4 * slow)),
        s = r * (0.012 + 0.02 * rand() * rand()) * (vong ? 1.5 : 1),
        life = long * (2.6 + 2.6 * rand());
      v.z *= 0.7;
      _q.copy(at[i % at.length]).addScaledVector(v, 0.1);
      const x = mx + v.x,
        y = my + v.y,
        z = mz + v.z;
      this.puff(TRAIL, _q, s * 1.5, s * 0.8, life, how(x, y, z, vong, 1, 0.22, 0, 0.55 * long, 0, 0));
      this.puff(CHUNK, _q, s, s * 0.8, life * 1.05, how(x, y, z, vong, 1, 0.22, 0, 0, 3 * (rand() - 0.5), 0));
    }
    for (let i = 0; i < many * 2; i++) {
      const v = this.toss(_way, r * (0.03 + 0.14 * rand()));
      _q.copy(middle)
        .addScaledVector(along, (rand() * 2 - 1) * reach * 0.7)
        .addScaledVector(v, 0.8);
      this.puff(
        CHUNK,
        _q,
        r * (0.004 + 0.011 * rand()),
        r * 0.007,
        14 + 16 * rand(),
        how(mx * 0.5 + v.x, my * 0.5 + v.y, v.z, vong, 1, 0.12, 0, 0, 1.4 * (rand() - 0.5), 0)
      );
    }
    if (ring) this.sound(d.sound, middle.x, middle.y); // the great blast alone, or a ship dies aloud two or three times
    const rig = this.renderer.rig;
    if (rig && d.r > 110)
      rig.shake = Math.min(
        40,
        (rig.shake || 0) + d.size * 0.05 * part * Math.min(1, 2500 / (Math.hypot(middle.x - rig.x, middle.y - rig.y) + 1))
      );
  }

  sound(name, x, y) {
    if (name) this.world?.audio?.play?.(name, x, y);
  }

  /** The great blast's sound waits for the blast: the battle asked for it a moment ago, and it has not begun. */
  hush(u) {
    const name =
        u.type.str('Death_SFXEvent_Start_Die') || (u.visualRadius > 120 ? 'Unit_Star_Destroyer_Death_SFX' : 'Unit_Fighter_Death_SFX'),
      audio = this.world?.audio,
      going = audio?.instances?.get?.(db.sfx?.get(name.trim().toUpperCase())?.name);
    for (const s of going || [])
      if (!s.source && Math.hypot(s.x - u.x, s.y - u.y) < u.visualRadius) {
        audio.stopInstance(s);
        break;
      }
    this.sound('Unit_Fighter_Death_SFX', u.x, u.y);
    return name;
  }

  /** Light out of the seams before the hull gives. */
  leak(d, dt) {
    const w = d.wreck,
      k = clamp01((d.age / d.seconds - 0.35) / 0.65);
    if (w) {
      const flick = 0.75 + 0.25 * Math.sin(d.age * 31) * Math.sin(d.age * 17.3);
      w.heat = 1.25 * k * flick;
      w.burn = (d.vong ? 0.85 : 0.3) * k;
      w.seen = clamp01(k * 4);
    }
    if (!(dt > 0) || k <= 0) return;
    d.rays = (d.rays || 0) + dt * (3 + 13 * k) * (d.mega ? 1.6 : 1);
    for (; d.rays >= 1; d.rays--) {
      const R = w?.hull && w.pieces[Math.floor(this.rand() * w.pieces.length)].P.rims;
      let p = null;
      if (R?.length) {
        const o = Math.floor((this.rand() * R.length) / 6) * 6;
        p = _p.set(R[o], R[o + 1], R[o + 2]);
      } else {
        const b = d.booming[Math.floor(this.rand() * d.booming.length)];
        if (!b) return;
        p = _p.set(b.p[0], b.p[1], b.p[2]);
      }
      // straight out from the middle of the ship, across its length
      _way.copy(p).setComponent(d.ax, 0).normalize();
      if (!(_way.lengthSq() > 0.1)) _way.set(0, 0, 1);
      _way.setComponent(d.ax, (this.rand() - 0.5) * 0.5);
      p.applyMatrix4(d.place.matrixWorld);
      _way.transformDirection(d.place.matrixWorld);
      const long = d.r * (0.25 + 0.5 * this.rand()) * (0.4 + 0.6 * k);
      this.puff(
        RAY,
        p,
        d.r * (0.02 + 0.045 * this.rand()),
        d.r * 0.05,
        0.25 + 0.45 * this.rand(),
        how(_way.x * long, _way.y * long, _way.z * long, d.vong, 0.35 + 0.5 * k, 0.7, 0, 1, 0, 0)
      );
    }
  }

  step(d, dt) {
    d.age += dt;
    const w = d.wreck;
    if (w && !w.hull && w.entry.state === 'ready') this.assemble(w);
    d.place.updateMatrixWorld();
    while (d.next < d.booming.length && d.booming[d.next].at <= d.age) {
      const b = d.booming[d.next++];
      _p.set(b.p[0], b.p[1], b.p[2]).applyMatrix4(d.place.matrixWorld);
      _z.set(b.p[3], b.p[4], b.p[5]).transformDirection(d.place.matrixWorld);
      this.boom(d, new THREE.Vector3().copy(_p), new THREE.Vector3().copy(_z), b.size);
    }
    if (d.age < d.seconds) {
      this.leak(d, dt);
      return true;
    }
    // (the hull is still being cut: it holds a moment longer)
    if (w && !w.hull && w.entry.state !== 'none' && d.age < d.seconds + 2.5) return true;
    this.last(d, this.seams(d), d.later ? 0.55 : 1, !d.later);
    if (w) {
      w.seen = 1;
      if (w.stand) w.holder.remove(w.stand);
      w.stand = null;
      this.part(w);
      if (!w.hull) w.limit = 0;
    }
    return false;
  }

  // --- each frame

  /** One death's or wreck's step: if it goes wrong only that one ends. */
  safely(it, step, dt) {
    try {
      return step.call(this, it, dt);
    } catch (e) {
      console.warn('a ship death was cut short', e);
      if (it.wreck?.holder) it.wreck.limit = 0;
      if (it.wreck && it.wreck.age < 0) it.wreck.age = 0;
      return false;
    }
  }

  dropWreck(w) {
    this.scene.remove(w.holder);
    for (const g of w.own) g.dispose();
    w.own.length = 0;
  }

  update(dt, camera, world) {
    this.clock += dt;
    this.release();
    const from = performance.now(),
      on = warFx('deaths');
    if (!on && !this.dying.length && !this.wrecks.length && !this.puffs.length && !this.fading.length) {
      // switched off, and the last of it is over
      this.dispose();
      this.renderer.shipDeaths = null;
      return;
    }
    this.world = world;
    this.begin(dt, camera);
    this.hearts.begin(dt, camera);
    if (world && on) this.foresee(world);
    for (let i = this.shown.length; i--; ) {
      const s = this.shown[i];
      if (--s.frames > 0) continue;
      this.scene.remove(s.mesh);
      s.done?.dispose();
      this.shown.splice(i, 1);
    }
    if (this.jobs.length) this.work();
    let n = 0;
    for (const d of this.dying) if (this.safely(d, this.step, dt)) this.dying[n++] = d;
    this.dying.length = n;
    n = 0;
    for (const w of this.wrecks) {
      if (this.safely(w, this.drift, dt)) this.wrecks[n++] = w;
      else this.dropWreck(w);
    }
    this.wrecks.length = n;
    if (this.fading.length) this.scorch(dt);
    this.drawPuffs(dt);
    this.end();
    this.hearts.end();
    this.stats.worst = Math.max(this.stats.worst, performance.now() - from);
  }

  /** The mod's own wrecks: they burn and blacken till the hull gives, and what does not go in a blast of the mod's goes gently. */
  scorch(dt) {
    let n = 0;
    for (const f of this.fading) if (this.safely(f, this.scorched, dt)) this.fading[n++] = f;
    this.fading.length = n;
  }
  scorched(f, dt) {
    const c = f.clone,
      t = c.age,
      { d, wreck } = f;
    if (t >= c.limit || !this.renderer.clones.includes(c)) return false;
    if (!f.on) this.wearClone(f);
    const k = clamp01((t - d.seconds) / Math.max(1, Math.min(24, f.main - d.seconds)));
    if (!f.told && t >= f.main) {
      f.told = true;
      this.last(d, this.burstsOf(f));
    }
    if (!f.ended && t >= f.end) {
      f.ended = true;
      this.last(d, this.seams(d), 0.8, false);
    }
    wreck.tint.w = f.told ? 0.78 : 0.7 * k;
    const left = c.limit - t;
    if (f.end === Infinity && left < FADE) {
      const q = clamp01(1 - left / FADE);
      if (!f.dim) {
        f.dim = true;
        for (const p of c.proxies) p.sys?.stop?.();
        c.holder.traverse(o => {
          if (o.isMesh && o.material?.uniforms?.tint && o.material.transparent) o.visible = false;
        });
      }
      wreck.tint.w = Math.max(wreck.tint.w, darken(q));
      wreck.fade = dissolve(q);
    } else if (dt > 0 && t > d.seconds && t < Math.min(f.main, f.over) && !f.told) this.burn(f, k, dt);
    return true;
  }

  wearClone(f) {
    f.on = true;
    f.clone.holder.traverse(o => {
      if (!o.isMesh || !o.material?.uniforms?.tint || o.material.transparent) return;
      const before = o.onBeforeRender,
        after = o.onAfterRender;
      o.userData.wreck = f.wreck;
      o.onBeforeRender = function (...a) {
        before.apply(this, a);
        const own = this.material.uniforms.boneMatrices?.value;
        wear.call(this);
        if (own) this.material.uniforms.boneMatrices.value = own;
      };
      o.onAfterRender = function (...a) {
        unwear.call(this);
        after.apply(this, a);
      };
    });
  }

  /** Where the mod's own effects go off as the hull gives. */
  burstsOf(f) {
    const at = f.bursts.slice(0, 2).map(i => f.clone.inst.proxies[i].bone.getWorldPosition(new THREE.Vector3()));
    return at.length ? at : this.seams(f.d);
  }

  /** Fires along a hull that has not given yet, and now and then an explosion, more of them towards the end. */
  burn(f, k, dt) {
    const { d } = f,
      B = d.booming;
    if (!B.length) return;
    d.place.updateMatrixWorld();
    const place = d.place.matrixWorld,
      haste = clamp01(1 - (f.main - f.clone.age) / 5);
    for (f.due += dt * (4 + 5 * k + 9 * haste) * (this.puffs.length > CROWD ? 0.4 : 1); f.due >= 1; f.due--) {
      const b = B[Math.floor(this.rand() * B.length)],
        fire = this.rand() < 0.62,
        s = d.r * (0.02 + 0.035 * this.rand()) * (0.7 + 0.5 * k);
      _p.set(b.p[0], b.p[1], b.p[2]).applyMatrix4(place);
      _way.set(b.p[3], b.p[4], b.p[5]).transformDirection(place);
      const v = d.r * 0.035;
      this.puff(
        fire ? FIRE : SMOKE,
        _p,
        s * 0.6,
        s * (fire ? 1.7 : 3),
        (fire ? 1.1 : 3.6) * (0.7 + 0.6 * this.rand()),
        how(_way.x * v, _way.y * v, _way.z * v + v * 0.3, d.vong, fire ? 0.75 : 0.7)
      );
    }
    if (f.clone.age < f.next) return;
    f.next = f.clone.age + (1.4 + 2.6 * this.rand()) * (1 - 0.8 * haste);
    const b = B[Math.floor(this.rand() * B.length)];
    _p.set(b.p[0], b.p[1], b.p[2]).applyMatrix4(place);
    _z.set(b.p[3], b.p[4], b.p[5]).transformDirection(place);
    this.boom(d, new THREE.Vector3().copy(_p), new THREE.Vector3().copy(_z), d.r * (0.04 + 0.05 * this.rand() + 0.05 * haste));
  }

  drawPuffs(dt) {
    let n = 0;
    const list = this.puffs;
    for (let i = 0; i < list.length; i++) {
      const f = list[i];
      f.age += dt;
      if (f.age >= f.life) {
        this.spare.push(f);
        continue;
      }
      list[n++] = f;
      if (f.age < 0) continue;
      const slow = Math.exp(-dt * f.drag);
      if (f.base !== RAY) {
        f.x += f.vx * dt;
        f.y += f.vy * dt;
        f.z += f.vz * dt;
        f.vx *= slow;
        f.vy *= slow;
        f.vz *= slow;
      }
    }
    list.length = n;
    // what darkens first, what shines last
    this.hearts.cam = this.cam;
    for (const pass of ORDER) for (let i = 0; i < n; i++) if (list[i].age >= 0 && pass[list[i].base]) this.drawPuff(list[i]);
  }

  drawPuff(f) {
    const k = f.age / f.life,
      grow = f.base === RING ? 1 - (1 - k) ** 1.7 : f.base === FIRE || f.base === SMOKE ? 1 - (1 - k) ** 2.4 : k,
      r = f.from + (f.to - f.from) * grow;
    _p.set(f.x, f.y, f.z);
    if (f.tail) {
      const life = f.base === RAY ? 1 : Math.min(f.tail, f.age);
      _y.set(f.vx, f.vy, f.vz).multiplyScalar(life / 2);
      _p.addScaledVector(_y, f.base === RAY ? 1 : -1);
      _z.subVectors(this.cam, _p);
      _x.crossVectors(_y, _z);
      const across = _x.length();
      if (!(across > 0)) return;
      const wide = Math.max(r, f.base === SPARK ? _z.length() * 0.0005 : 0);
      _x.multiplyScalar(wide / across);
      return this.square(_p, 1, f.kind, f.power, k, f.own, _x, _y);
    }
    if (f.axes) return this.square(_p, r, f.kind, f.power, k, f.own, f.axes[0], f.axes[1]);
    if (f.near) {
      _z.subVectors(this.cam, _p);
      _p.addScaledVector(_z, Math.min(0.4, (r * f.near) / (_z.length() || 1)));
    }
    const a = f.turn + f.spin * f.age,
      c = Math.cos(a),
      s = Math.sin(a);
    _x.copy(this.right).multiplyScalar(c).addScaledVector(this.up, s);
    _y.copy(this.up).multiplyScalar(c).addScaledVector(this.right, -s);
    (f.base === HEART ? this.hearts : this).square(_p, r, f.kind, f.power, k, f.own, _x, _y);
  }

  /** Everything that is going on is over (a new battle, or a test). */
  clear() {
    for (const w of this.wrecks) this.dropWreck(w);
    for (const s of this.shown) this.scene.remove(s.mesh);
    this.wrecks.length = this.dying.length = this.puffs.length = this.held.length = this.fading.length = this.shown.length = 0;
  }

  dispose() {
    this.clear();
    this.jobs.length = 0;
    for (const e of this.cut.values()) if (e.hull) this.free(e.hull);
    this.cut.clear();
    this.scene.remove(this.mesh, this.hearts.mesh);
    this.hearts.geometry.dispose();
    this.hearts.material.dispose();
    this.geometry.dispose();
    this.material.dispose();
    this.edges.dispose();
    this.noise.dispose();
  }
}
/** How wide the openings of a piece are. */
function mouthOf(rims) {
  let most = 0;
  for (let i = 6; i < rims.length; i += 6)
    if (rims[i + 3] === rims[3] && rims[i + 4] === rims[4])
      most = Math.max(most, Math.hypot(rims[i] - rims[0], rims[i + 1] - rims[1], rims[i + 2] - rims[2]));
  return most / 2;
}
// how a puff goes, one object for all: it is read at once
const _how = {};
function how(vx, vy, vz, vong, power = 1, drag = 0.7, delay = 0, tail = 0, spin = 0, near = 0.5) {
  _how.vx = vx;
  _how.vy = vy;
  _how.vz = vz;
  _how.vong = vong;
  _how.power = power;
  _how.drag = drag;
  _how.delay = delay;
  _how.tail = tail;
  _how.spin = spin;
  _how.near = near;
  return _how;
}
// a wreck goes black before it goes: what is dark hides the grain it dissolves in
const darken = k => 0.42 + 0.53 * clamp01(k / 0.55),
  dissolve = k => clamp01((k - 0.55) / 0.45) * 1.02;
const NONE = {},
  NOWAY = new THREE.Vector3(),
  ORDER = [
    { [SMOKE]: 1, [CHUNK]: 1 },
    { [FIRE]: 1, [TRAIL]: 1 },
    { [CORE]: 1, [RING]: 1, [SPARK]: 1, [RAY]: 1, [HEART]: 1 },
    { [VOID]: 1 } // it swallows all of that
  ];

/** Frees what the fork's own effects of a renderer hold (Renderer.dispose). */
export function freeWarEffects(renderer) {
  for (const k of ['devours', 'massShadows', 'sieges', 'reapers', 'vongShots', 'watcher', 'shipDeaths', 'hyperJumps', 'abilityLooks']) {
    letGo(renderer[k]);
    renderer[k] = null;
  }
}
function letGo(fx) {
  if (!fx) return;
  if (fx.dispose) return fx.dispose();
  for (const v of new Set(Object.values(fx))) {
    if (v instanceof Ribbons)
      letGo(v); // (an effect that has a second mesh)
    else if (v?.isMesh) {
      v.parent?.remove(v);
      v.geometry.dispose();
      for (const m of [v.material].flat()) m.dispose();
    }
  }
}
