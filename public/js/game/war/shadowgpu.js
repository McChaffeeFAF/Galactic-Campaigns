// Galactic War fork (GPL-3.0-or-later): shadowfx.js's shader for the WebGPU renderer, which takes each effect in WGSL
// (gpu/programs.js). The WebGL one is in shadowfx.js: change both together.
import { families, simple } from '../../gpu/programs.js';

const code = () => `
struct VIn { @location(0) position: vec3f, @location(1) uv: vec2f, @location(2) look: vec4f }
struct VOut { @builtin(position) pos: vec4f, @location(0) vUv: vec2f, @location(1) vLook: vec4f }
@vertex fn vs(i: VIn) -> VOut { var o: VOut; o.vUv = i.uv; o.vLook = i.look; o.pos = glDepth(P.proj * D.modelView * vec4f(i.position, 1.0)); return o; }
const TURN = 0.15915494;
fn shHash(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453); }
fn shMod(x: f32, y: f32) -> f32 { return x - y * floor(x / y); }
fn shNoise(p: vec2f, around: f32) -> f32 {
  let i = floor(p); var f = fract(p); f = f * f * (3.0 - 2.0 * f);
  let a = shMod(i.y, around); let b = shMod(i.y + 1.0, around);
  return mix(mix(shHash(vec2f(i.x, a)), shHash(vec2f(i.x + 1.0, a)), f.x), mix(shHash(vec2f(i.x, b)), shHash(vec2f(i.x + 1.0, b)), f.x), f.y);
}
fn shSwirl(r: f32, turn: f32, speed: f32) -> f32 {
  var sum = 0.0;
  for (var j = 0; j < 2; j++) {
    let k = f32(j); let t = fract(D.time * 0.11 + k * 0.5); let w = 1.0 - abs(2.0 * t - 1.0);
    let a = turn + k * 0.37 + (t - 0.5) * speed / (0.12 + r * sqrt(r)) + 0.35 * log(r + 0.02);
    let n = shNoise(vec2f(r * 26.0 + k * 7.0, a * 9.0), 9.0) * 0.5 + shNoise(vec2f(r * 71.0, a * 23.0 + 3.0), 23.0) * 0.3 + shNoise(vec2f(r * 150.0, a * 61.0), 61.0) * 0.2;
    sum += n * w;
  }
  return sum;
}
@fragment fn fs(v: VOut) -> @location(0) vec4f {
  let kind = v.vLook.x; let power = v.vLook.y; let along = v.vLook.z; let own = v.vLook.w; let x = abs(v.vUv.x); let r = length(v.vUv);
  let px = fwidth(r);
  let violet = vec3f(0.42, 0.08, 1.0); let deep = vec3f(0.1, 0.02, 0.42); let white = vec3f(0.93, 0.86, 1.0); let rose = vec3f(1.0, 0.32, 0.85);
  let turn0 = atan2(v.vUv.y, v.vUv.x) * TURN;
  var c = vec3f(0.0); var a = 0.0;
  if (kind < 0.5) {
    c = (violet * exp(-x * x * 3.5) * 0.75 * (1.0 - x) + white * exp(-x * x * 150.0) * 1.6) * power;
  } else if (kind < 1.5) {
    let tail = v.vUv.y * v.vUv.y;
    c = (mix(violet, white, own) * exp(-x * x * 22.0) * 1.5 + violet * exp(-x * x * 5.0) * 0.4) * tail * power * (1.0 - x);
  } else if (kind < 2.5) {
    if (r >= 1.0) { discard; }
    let hole = along; let turn = turn0 + own; let q = clamp((r - hole) / (1.0 - hole), 0.0, 1.0);
    let n = shSwirl(r, turn, 0.55); let lit = pow(clamp(n * 1.8 - 0.45, 0.0, 1.0), 3.0);
    var body = smoothstep(0.0, 0.035, r - hole) * pow(1.0 - q, 2.8);
    let side = 1.0 + 0.55 * v.vUv.x / max(r, 0.05);
    let heat = mix(mix(white, rose, smoothstep(0.0, 0.12, q)), mix(violet, deep, smoothstep(0.25, 0.9, q)), smoothstep(0.05, 0.3, q));
    c = heat * body * (0.1 + 3.6 * lit) * side * power;
    a = clamp(body * 1.7, 0.0, 0.93) * (1.0 - 0.3 * lit) * min(power, 1.0);
    if (hole < 0.02) {
      body = (1.0 - smoothstep(0.1, 0.9, r)) * (0.85 + 0.15 * n);
      c = deep * body * 0.35 * power; a = clamp(body, 0.0, 0.85) * power;
    }
    var part = smoothstep(-0.05, 0.05, v.vUv.y); if (own < 5.0) { part = 1.0; } else if (own < 15.0) { part = 1.0 - part; }
    c *= part; a *= part;
  } else if (kind < 3.5) {
    if (r >= 1.0) { discard; }
    let s = r * 3.2; let up = 0.5 + 0.5 * v.vUv.y / max(r, 0.02);
    let e = (s - 1.035) * 32.0; let edge = exp(-e * e) * 1.4;
    var arch = smoothstep(1.02, 1.12, s) * exp(-(s - 1.08) * (5.5 - 2.6 * up)) * (0.25 + 1.1 * up * up);
    arch *= 0.45 + 1.1 * shNoise(vec2f(s * 9.0 - D.time * 0.6, (turn0 + D.time * 0.16) * 14.0), 14.0);
    let halo = exp(-(s - 1.0) * 2.1) * step(1.0, s) * (1.0 - r);
    c = (mix(white, rose, 0.3) * edge + mix(rose, violet, smoothstep(1.05, 1.5, s)) * arch * 1.5 + violet * halo * 0.3) * power;
    a = (1.0 - smoothstep(0.97, 1.03, s)) * min(1.0, power * 1.6);
    c *= smoothstep(0.96, 1.02, s);
  } else if (kind < 4.5) {
    if (r >= 1.0) { discard; }
    let n = shNoise(vec2f(r * 3.0 - own * 5.0, turn0 * 170.0), 170.0) * 0.65 + shNoise(vec2f(r * 7.0 - own * 8.0, turn0 * 47.0), 47.0) * 0.35;
    let front = (1.0 - smoothstep(0.985, 1.0, r)) * exp(-(0.985 - min(r, 0.985)) * 110.0);
    let wake = pow(smoothstep(along, 0.985, r), 1.4) * (0.08 + 1.8 * n * n * n) * step(r, 0.985);
    c = (mix(violet, white, 0.6) * front * 1.5 + mix(deep, violet, r) * wake * 1.8) * power;
  } else if (kind < 5.5) {
    let ray = pow(shNoise(vec2f(own * 9.0, turn0 * 38.0), 38.0), 5.0);
    let fall = max(0.0, 1.0 - r);
    let star = exp(-abs(v.vUv.y) * 90.0) * pow(max(0.0, 1.0 - x), 3.0);
    c = (white * exp(-r * r * 60.0) * 2.6 + rose * exp(-r * r * 22.0) * 0.8 + violet * (exp(-r * 5.0) * 0.9 + ray * exp(-r * 3.2) * 1.2) + mix(violet, white, 0.4) * star * along) * fall * power;
  } else if (kind < 6.5) {
    if (r >= 1.0) { discard; }
    let turn = turn0 + own; let l = log(r + 0.03);
    let rim = 1.0 - smoothstep(0.0, 0.0035 + px, abs(r - 0.985));
    let glow = exp(-abs(r - 0.985) * 55.0) * 0.35;
    let dash = smoothstep(0.42, 0.46, abs(fract(turn * 48.0 + D.time * 0.12) - 0.5) + 0.2) * (1.0 - smoothstep(0.008, 0.012 + px, abs(r - 0.955)));
    let arc = fract(turn * 4.0 - D.time * 0.05); let gate = smoothstep(0.5, 0.56, arc) * (1.0 - smoothstep(0.94, 1.0, arc)) * (1.0 - smoothstep(0.0, 0.004 + px, abs(r - 0.925)));
    let draw = pow(shNoise(vec2f(l * 7.0 + D.time * 1.1, (turn + 0.25 * l) * 30.0), 30.0), 4.0) * (1.0 - smoothstep(0.7, 1.0, r)) * r;
    let w = (r - fract(1.0 - along * 5.0)) * 26.0; let wave = exp(-w * w) * r * 0.3;
    c = (mix(violet, white, 0.35) * (rim * 1.1 + dash * 0.55 + gate * 0.6) + violet * (glow + wave) + violet * draw * (0.5 + along * 1.2)) * power;
    a = (1.0 - smoothstep(0.0, 0.4 + 0.3 * along, r)) * 0.8 * sqrt(along) * power;
  } else {
    let k = clamp(1.0 - r, 0.0, 1.0);
    c = (mix(violet, rose, own) * k * k + white * exp(-r * r * 40.0)) * power;
  }
  return vec4f(max(c, vec3f(0.0)), clamp(a, 0.0, 1.0));
}`;

// the lens, drawn into the distortion map: off-screen pictures are kept bottom row first here too,
// so the slope has the same sign as in GLSL
const lens = () => `
struct VIn { @location(0) position: vec3f, @location(1) uv: vec2f, @location(2) look: vec4f }
struct VOut { @builtin(position) pos: vec4f, @location(0) vUv: vec2f, @location(1) vLook: vec4f }
@vertex fn vs(i: VIn) -> VOut { var o: VOut; o.vUv = i.uv; o.vLook = i.look; o.pos = glDepth(P.proj * D.modelView * vec4f(i.position, 1.0)); return o; }
@fragment fn fs(v: VOut) -> @location(0) vec4f {
  let r = length(v.vUv); let power = v.vLook.y; let hole = v.vLook.z;
  var way = vec2f(dpdx(r), dpdy(r)); way = way / max(length(way), 1e-6);
  if (r >= 1.0) { discard; }
  var push: vec2f;
  if (hole > 0.0) {
    let s = r / hole; let k = smoothstep(1.15, 1.8, s) * pow(1.8 / max(s, 1.8), 1.6) * (1.0 - smoothstep(0.6, 1.0, r));
    push = (vec2f(-way.y, way.x) * 0.35 - way) * k * power;
  } else { let e = (r - 0.92) * 28.0; push = -way * exp(-e * e) * power; }
  push = clamp(push / vec2f(v.vLook.w, 1.0) / 0.035, vec2f(-0.5), vec2f(0.5));
  let w = min(1.0, length(push) * 14.0);
  return vec4f((push + 0.5) * w, 0.0, w);
}`;

families.push(
  simple({
    name: 'warLens',
    match: m => m.isShaderMaterial && m.vertexShader.includes('attribute vec4 look; // war lens'),
    params: [],
    vertex: () => [
      ['position', 3, 0],
      ['uv', 2, 1],
      ['look', 4, 2]
    ],
    code: lens
  }),
  simple({
    name: 'warMassShadow',
    match: m => m.isShaderMaterial && m.vertexShader.includes('attribute vec4 look; // war mass shadow'),
    params: [['time', 'f']],
    vertex: () => [
      ['position', 3, 0],
      ['uv', 2, 1],
      ['look', 4, 2]
    ],
    code
  })
);
