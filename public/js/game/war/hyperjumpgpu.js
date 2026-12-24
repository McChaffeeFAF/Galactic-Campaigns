// Galactic War fork (GPL-3.0-or-later): hyperjump.js's shader for the WebGPU renderer, which takes each effect in WGSL
// (gpu/programs.js). The WebGL one is in hyperjump.js: change both together.
import { families, simple } from '../../gpu/programs.js';

const code = () => `
struct VIn { @location(0) position: vec3f, @location(1) uv: vec2f, @location(2) look: vec4f }
struct VOut { @builtin(position) pos: vec4f, @location(0) vUv: vec2f, @location(1) vLook: vec4f }
@vertex fn vs(i: VIn) -> VOut { var o: VOut; o.vUv = i.uv; o.vLook = i.look; o.pos = glDepth(P.proj * D.modelView * vec4f(i.position, 1.0)); return o; }
fn hjHash(q: vec2f) -> f32 { var p = fract(q * vec2f(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x * 7.13 + p.y * 3.7); }
fn hjN(p: vec2f) -> f32 {
  let i = floor(p); var f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hjHash(i), hjHash(i + vec2f(1.0, 0.0)), f.x), mix(hjHash(i + vec2f(0.0, 1.0)), hjHash(i + vec2f(1.0, 1.0)), f.x), f.y);
}
@fragment fn fs(o: VOut) -> @location(0) vec4f {
  let uv = o.vUv; let kind = i32(floor(o.vLook.x + 0.5)); let power = o.vLook.y; let k = o.vLook.z; let own = fract(o.vLook.w);
  let r = length(uv); let cool = 1.0 - k; var a = 0.0;
  let dir = uv / max(r, 0.001); let seed = vec2f(own * 61.0, own * 23.0);
  var c = vec3f(0.0); let blue = vec3f(0.2, 0.44, 1.0); let white = vec3f(0.82, 0.92, 1.0);
  if (kind == 0) {
    let x = abs(uv.x); let y = abs(uv.y); let f = max(0.0, 1.0 - r);
    c = white * (exp(-r * r * 260.0) * 1.5 + exp(-y * 70.0) * pow(max(0.0, 1.0 - x), 5.0) * 0.8 + exp(-x * 90.0) * pow(max(0.0, 1.0 - y), 9.0) * 0.4) + blue * exp(-r * r * 16.0) * f * 0.5;
  } else if (kind == 1) {
    let v = uv.y; let x = uv.x / (0.14 + 0.86 * v * v); let side = max(0.0, 1.0 - x * x);
    let n = hjN(vec2f(x * 9.0 + own * 40.0, v * 1.6 - k * 3.0)) * 0.6 + hjN(vec2f(x * 23.0 - own * 17.0, v * 2.3 - k * 5.0)) * 0.4;
    let lines = smoothstep(0.42, 0.85, n); let end = 1.0 - smoothstep(0.86, 1.0, v); let t = v * v * end;
    c = blue * side * t * (0.12 + 0.75 * lines) + white * (exp(-x * x * 60.0) * 0.5 + lines * lines * side * 0.55) * t * v;
    c *= cool * cool;
  } else if (kind == 2) {
    let x = uv.x; let v = uv.y; let n = hjN(vec2f(v * 7.0 + own * 50.0, own * 9.0 + k * 1.4)) * 0.65 + hjN(vec2f(v * 19.0 - own * 30.0, k * 2.0)) * 0.35;
    let whole = smoothstep(k * 0.75, k * 0.75 + 0.4, v) * (1.0 - smoothstep(0.93, 1.0, v));
    let w = 0.25 + 0.75 * v; c = mix(blue, white, 0.2 * cool) * exp(-x * x * 5.0 / (w * w)) * (1.0 - x * x) * whole * (0.15 + 0.85 * smoothstep(0.3 + k * 0.3, 0.62 + k * 0.3, n)) * cool * cool * 0.8;
  } else if (kind == 3) {
    if (r >= 1.0) { discard; }
    let rays = hjN(dir * 3.1 + seed) * 0.6 + hjN(dir * 8.0 - seed) * 0.4; let f = 1.0 - r;
    c = white * exp(-r * r * (900.0 + 2200.0 * k)) * 1.3 * cool + mix(blue, white, 0.4) * exp(-r * 13.0) * (0.25 + 0.9 * hjN(uv * 6.0 + seed)) * cool * cool * 0.8 + mix(blue, white, 0.2) * exp(-r * (13.0 - 9.0 * rays)) * rays * f * cool * 0.55 + blue * exp(-r * 3.6) * f * f * cool * cool * 0.45;
  } else if (kind == 4) {
    if (r >= 1.0) { discard; }
    let bend = hjN(dir * 1.5 + seed) * 0.7 + hjN(dir * 4.0 - seed) * 0.3; let at = 0.2 + 0.62 * (1.0 - cool * cool) + (bend - 0.5) * 0.3; let d = (r - at) * select(13.0, 30.0, r > at);
    let there = smoothstep(0.34, 0.68, hjN(dir * 1.7 + seed * 1.7 + 4.0) * 0.8 + hjN(dir * 7.0 + seed) * 0.25);
    c = mix(blue, white, 0.2) * exp(-d * d) * there * (0.7 + 0.3 * hjN(uv * 14.0 - seed)) * cool * sqrt(max(cool, 0.0)) * (1.0 - smoothstep(0.85, 1.0, r)) * 0.5;
  } else if (kind == 5) {
    let f = max(0.0, 1.0 - r);
    c = white * exp(-r * r * 60.0) * 1.1 + blue * exp(-r * r * 9.0) * f * 0.75 + blue * exp(-abs(uv.y) * 26.0) * pow(max(0.0, 1.0 - abs(uv.x)), 3.0) * 0.3;
  } else if (kind == 6) {
    if (r >= 1.0) { discard; }
    let tw = log(r + 0.05) * 3.2 + D.time * 5.0; let co = cos(tw); let si = sin(tw);
    let q = vec2f(co * uv.x + si * uv.y, -si * uv.x + co * uv.y);
    let n = hjN(q * 3.4 + seed) * 0.62 + hjN(q * 8.5 - seed) * 0.38; let lip = 0.66 * k * (0.78 + 0.46 * hjN(dir * 2.6 + seed + D.time * 0.8));
    let dark = 1.0 - smoothstep(lip * 0.62, max(lip, 0.001), r); let d = (r - lip) * 5.0; let folds = smoothstep(0.42, 0.8, n); let out1 = exp(-max(0.0, r - lip) * 5.5) * (1.0 - r);
    c = (vec3f(0.28, 0.018, 0.07) * exp(-d * d) * (0.05 + 1.05 * folds * folds) + vec3f(0.17, 0.06, 0.5) * out1 * folds) * (1.0 - dark * 0.9) * k + vec3f(0.12, 0.0, 0.05) * dark * folds * 0.6 * k;
    a = max(max(dark * 0.94, exp(-d * d) * 0.8), out1 * 0.8 * (0.45 + 0.55 * n)) * smoothstep(0.0, 0.25, k);
  } else if (kind == 7) {
    if (r >= 1.0) { discard; }
    let ang = atan2(uv.y, uv.x) / 6.28318 + 0.07 * log(r + 0.06) + 0.5; let lane = ang * 34.0; let id = glMod(floor(lane), 34.0); let g = hjHash(vec2f(id, own * 91.0));
    let run = fract(r * 1.1 + D.time * (0.9 + 0.9 * g) + g * 7.0); let x = abs(fract(lane) - 0.5) * 2.0;
    c = mix(vec3f(0.3, 0.16, 0.8), vec3f(0.7, 0.09, 0.12), g * g) * pow(max(0.0, 1.0 - x), 3.0) * step(0.45, g) * pow(1.0 - run, 2.5) * smoothstep(0.1, 0.3, r) * pow(1.0 - r, 1.4) * 0.95 * k;
  } else {
    if (r >= 1.0) { discard; }
    var push: vec2f;
    if (kind == 8) {
      let bend = hjN(dir * 1.5 + 7.0) * 0.7 + hjN(dir * 4.0) * 0.3; let d = (r - 0.2 - 0.62 * (1.0 - cool * cool) - (bend - 0.5) * 0.3) * 6.0;
      push = dir * d * exp(-d * d) * bend * cool * power * (1.0 - smoothstep(0.8, 1.0, r));
    } else { push = (dir * 1.0 + vec2f(-dir.y, dir.x) * 0.5) * exp(-r * 2.6) * (1.0 - r) * k * power; }
    push = clamp(push / vec2f(o.vLook.w, 1.0), vec2f(-0.5), vec2f(0.5));
    let w = min(1.0, length(push) * 14.0);
    return vec4f((push + 0.5) * w, 0.0, w);
  }
  return vec4f(max(c, vec3f(0.0)) * power, clamp(a * min(power, 1.0), 0.0, 1.0));
}`;

families.push(
  simple({
    name: 'warHyperJump',
    match: m => m.isShaderMaterial && m.vertexShader.includes('attribute vec4 look; // war hyper jump'),
    params: [['time', 'f']],
    vertex: () => [
      ['position', 3, 0],
      ['uv', 2, 1],
      ['look', 4, 2]
    ],
    code
  })
);
