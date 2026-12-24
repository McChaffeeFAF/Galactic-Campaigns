// Galactic War fork (GPL-3.0-or-later): shipdeath.js's two shaders for the WebGPU renderer, which takes each effect in WGSL
// (gpu/programs.js). The WebGL ones are in shipdeath.js: change both together.
import { families, simple } from '../../gpu/programs.js';

const common = `
fn sdHot(t: f32) -> vec3f {
  let c = mix(vec3f(0.0), vec3f(0.46, 0.05, 0.01), smoothstep(0.0, 0.32, t));
  return mix(mix(c, vec3f(1.0, 0.36, 0.05), smoothstep(0.24, 0.6, t)), vec3f(1.0, 0.88, 0.62), smoothstep(0.6, 1.1, t));
}
fn sdBlood(t: f32) -> vec3f {
  let c = mix(vec3f(0.0), vec3f(0.34, 0.012, 0.045), smoothstep(0.0, 0.32, t));
  return mix(mix(c, vec3f(0.95, 0.16, 0.17), smoothstep(0.24, 0.62, t)), vec3f(1.0, 0.66, 0.55), smoothstep(0.7, 1.2, t));
}
fn sdGlow(t: f32, vong: bool) -> vec3f { if (vong) { return sdBlood(t); } return sdHot(t); }`;

const code = () => `
struct VIn { @location(0) position: vec3f, @location(1) uv: vec2f, @location(2) look: vec4f }
struct VOut { @builtin(position) pos: vec4f, @location(0) vUv: vec2f, @location(1) vLook: vec4f }
@vertex fn vs(i: VIn) -> VOut { var o: VOut; o.vUv = i.uv; o.vLook = i.look; o.pos = glDepth(P.proj * D.modelView * vec4f(i.position, 1.0)); return o; }
${common}
fn sdN(p: vec2f) -> vec4f { return textureSampleLevel(noiseT, noiseS, p, 0.0); }
@fragment fn fs(o: VOut) -> @location(0) vec4f {
  let uv = o.vUv; var kind = i32(floor(o.vLook.x + 0.5)); let power = o.vLook.y; let k = o.vLook.z; let own = fract(o.vLook.w);
  let r = length(uv); let cool = clamp(1.0 - k, 0.0, 1.0); let vong = kind > 15; if (vong) { kind = kind - 16; }
  let seed = vec2f(own * 7.31, own * 3.17); let time = D.time;
  var c = vec3f(0.0); var a = 0.0;
  if (kind == 0) {
    if (r >= 1.0) { discard; }
    let n1 = sdN(uv * 0.2 + seed + k * 0.05);
    let n2 = sdN(uv * (0.42 - 0.1 * k) + seed * 1.7 + (n1.rg - 0.5) * 0.35);
    let n = n1.r * 0.38 + n2.r * 0.36 + n2.b * 0.26;
    let edge = 1.0 - r * 0.95 + (n - 0.5) * 1.9 - k * k * 0.85;
    let m = smoothstep(0.04, select(0.5, 0.2, vong), edge) * (1.0 - smoothstep(0.72, 1.0, r));
    let t = (1.22 - 0.85 * r) * pow(cool, 1.5) * select(1.02, 0.9, vong) + (n2.r * 0.6 + n2.b * 0.4 - 0.5) * select(1.6, 1.9, vong) * (0.3 + 0.7 * cool);
    let lit = smoothstep(0.1, 0.75, t);
    c = sdGlow(t, vong) * m * min(1.0, cool * 3.0) + select(vec3f(0.05, 0.045, 0.043), vec3f(0.055, 0.03, 0.045), vong) * m * (1.0 - lit) * (0.5 + n) * min(1.0, cool * 1.6);
    a = m * mix(0.9, 0.62, lit) * min(1.0, cool * 1.6);
  } else if (kind == 1) {
    if (r >= 1.0) { discard; }
    let n1 = sdN(uv * 0.24 + seed + k * 0.03);
    let n = n1.r * 0.6 + sdN(uv * 0.55 + seed * 2.3 + (n1.rg - 0.5) * 0.25).r * 0.4;
    let m = smoothstep(0.1, 0.85, (1.0 - r) * 1.1 + (n - 0.5) * 1.5) * (1.0 - r * r) * smoothstep(0.0, 0.12, k) * cool;
    c = select(vec3f(0.062, 0.057, 0.054), vec3f(0.07, 0.05, 0.075), vong) * (0.5 + n) * m + sdGlow(0.5 * n, vong) * m * pow(cool, 14.0);
    a = m * 0.62;
  } else if (kind == 2) {
    let f = max(0.0, 1.0 - r); let g = exp(-r * r * 55.0 / (0.25 + 0.75 * cool)); let h = exp(-r * r * 7.0) * f;
    let warm = select(vec3f(1.0, 0.56, 0.24), vec3f(1.0, 0.25, 0.35), vong);
    c = (vec3f(1.0, 0.96, 0.88) * g * 1.7 + warm * h * 0.8) * cool * cool;
    a = g * cool * 0.8;
  } else if (kind == 9) {
    let f = max(0.0, 1.0 - r); let n = sdN(uv * 0.3 + seed).r;
    c = vec3f(1.0, 0.86, 0.66) * exp(-r * r * (16.0 + 14.0 * k)) * f * (0.55 + 0.9 * n) * pow(cool, 1.6) * 2.2;
  } else if (kind == 3) {
    if (r >= 1.0) { discard; }
    let n = sdN(uv / max(r, 0.01) * 0.7 + seed).r; let m = sdN(uv / max(r, 0.01) * 0.26 + seed * 2.0).g;
    let at = 0.88 + 0.13 * (m - 0.5) + 0.03 * (n - 0.5); let d = r - at; let some = smoothstep(0.38, 0.78, m);
    let line = exp(-d * d * select(1500.0, 8000.0, d > 0.0)) * (0.05 + 0.95 * some); let skirt = smoothstep(0.45, at, r) * step(r, at);
    c = (mix(vec3f(0.75, 0.86, 1.0), vec3f(1.0, 0.62, 0.32), k) * line * (0.2 + 0.6 * n) + vec3f(0.6, 0.45, 0.4) * pow(skirt, 5.0) * 0.2 * n * some) * pow(cool, 1.4);
  } else if (kind == 4) {
    let v = clamp(uv.y * 0.5 + 0.5, 0.0, 1.0); let m = (1.0 - uv.x * uv.x) * pow(v, 2.2) * (1.0 - smoothstep(0.94, 1.0, v));
    c = sdHot(0.45 + 0.75 * v * cool) * m * cool * 1.5;
  } else if (kind == 5) {
    let n1 = sdN(uv * 0.13 + seed);
    let edge = 0.78 - max(abs(uv.x + (n1.r - 0.5) * 0.9), abs(uv.y * 0.9 + uv.x * 0.35 * (own - 0.5) + (n1.g - 0.5) * 0.9));
    if (edge < 0.0) { discard; }
    let t = cool * cool * (0.35 + (n1.b - 0.4) * 1.7);
    a = min(1.0, cool * 5.0);
    c = (select(vec3f(0.13, 0.13, 0.135), vec3f(0.1, 0.075, 0.095), vong) * (0.35 + 1.1 * n1.a) + sdGlow(t, vong) * 1.1) * a;
  } else if (kind == 6) {
    let v = clamp(uv.y * 0.5 + 0.5, 0.0, 1.0); let head = 1.0 - smoothstep(0.86, 1.0, v + 0.1 * uv.x * uv.x);
    let n1 = sdN(vec2f(uv.x * 0.09 + own * 5.0, v * 0.75 - time * 0.35 + own * 9.0));
    let m = smoothstep(0.1, 0.75, (1.0 - uv.x * uv.x) * (0.45 + 0.65 * v) + (n1.r - 0.5) * 1.5) * smoothstep(0.0, 0.35, v) * (1.0 - uv.x * uv.x) * head;
    let t = (pow(v, 2.6) * 1.15 + (n1.b - 0.5) * 0.5) * (0.25 + 0.75 * cool);
    c = (sdGlow(t, vong) * 1.15 + vec3f(0.05, 0.046, 0.044) * (1.0 - smoothstep(0.1, 0.5, t))) * m * min(1.0, cool * 2.5);
    a = m * mix(0.6, 0.3, smoothstep(0.1, 0.6, t)) * min(1.0, cool * 2.5);
  } else if (kind == 7) {
    let v = clamp(uv.y * 0.5 + 0.5, 0.0, 1.0); let n = sdN(vec2f(uv.x * 0.1 + own * 3.0, own * 7.0 + time * 0.05)).r;
    let x = 1.0 - abs(uv.x); let m = x * x * pow(1.0 - v, 1.7) * smoothstep(0.0, 0.03, v) * sin(3.14159 * k) * (0.35 + 1.1 * n);
    c = select(vec3f(1.0, 0.74, 0.45), vec3f(1.0, 0.25, 0.35), vong) * m;
  } else {
    if (r >= 1.0) { discard; }
    let hole = 0.62 * (1.0 - k * k) * (0.86 + 0.5 * sdN(uv / max(r, 0.01) * 0.12 + seed + time * 0.03).g * smoothstep(0.0, 0.2, r)); let tw = log(r + 0.04) * 2.4 + time * 4.0; let co = cos(tw); let si = sin(tw);
    let n = sdN(vec2f(co * uv.x - si * uv.y, si * uv.x + co * uv.y) * 0.3 + seed).r; let off = (r - hole) * 22.0;
    let on = smoothstep(0.0, 0.25, k) * smoothstep(0.0, 0.12, cool); let ring = exp(-off * off) * (0.15 + 1.1 * n);
    let pull = exp(-max(0.0, r - hole) * 5.0) * (1.0 - r) * smoothstep(0.42, 0.75, n) * (0.1 + 0.9 * smoothstep(hole * 0.8, hole * 1.05 + 0.001, r));
    c = (vec3f(1.0, 0.4, 0.5) * ring * 0.42 + vec3f(0.5, 0.08, 0.3) * pull * 0.7) * on;
    a = max((1.0 - smoothstep(hole * 0.86, max(hole * 1.04, 0.001), r)) * 0.94, pull * 0.6) * on;
  }
  return vec4f(max(c, vec3f(0.0)) * power, clamp(a * min(power, 1.0), 0.0, 1.0));
}`;

const edge = () => `
struct VIn { @location(0) position: vec3f, @location(1) look: vec4f }
struct VOut { @builtin(position) pos: vec4f, @location(0) vAt: vec3f, @location(1) vLook: vec4f }
@vertex fn vs(i: VIn) -> VOut {
  var o: VOut; o.vAt = i.position; o.vLook = i.look;
  let wp = D.model * vec4f(i.position, 1.0);
  let near = wp.xyz + (P.cameraPosition - wp.xyz) * select(0.0, 0.0009, i.look.y < 0.5);
  o.pos = glDepth(P.proj * P.view * vec4f(near, 1.0));
  return o;
}
${common}
fn sdHash(at: vec3f) -> f32 { let p = fract(at * 0.3183099 + 0.1) * 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
fn sdNoise(x: vec3f) -> f32 {
  let i = floor(x); var f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(sdHash(i), sdHash(i + vec3f(1, 0, 0)), f.x), mix(sdHash(i + vec3f(0, 1, 0)), sdHash(i + vec3f(1, 1, 0)), f.x), f.y),
             mix(mix(sdHash(i + vec3f(0, 0, 1)), sdHash(i + vec3f(1, 0, 1)), f.x), mix(sdHash(i + vec3f(0, 1, 1)), sdHash(i + vec3f(1, 1, 1)), f.x), f.y), f.z);
}
fn sdVein(n: f32, p: f32) -> f32 { return pow(max(0.0, 1.0 - abs(2.0 * n - 1.0)), p); }
@fragment fn fs(o: VOut) -> @location(0) vec4f {
  if (D.fade > 0.0 && fract(52.9829189 * fract(dot(floor(o.pos.xy), vec2f(0.06711056, 0.00583715)))) < D.fade) { discard; }
  let q = o.vAt * o.vLook.w + 5.0; var c = vec3f(0.0); let heat = D.heat; let grown = D.grown > 0.5;
  let n = sdNoise(q * 24.0) * 0.6 + sdNoise(q * 61.0) * 0.4; var a = 1.0; let x = o.vLook.x;
  if (o.vLook.y < 0.5) {
    let reach = max(D.burn, 0.001); let soot = 1.0 - smoothstep(reach * 0.25, reach, x + (n - 0.5) * 0.75 * reach); var t = 0.0;
    if (grown) {
      let vein = sdVein(sdNoise(q * 19.0 + n * 1.3), 22.0) + 0.5 * sdVein(sdNoise(q * 52.0), 14.0);
      t = heat * (1.0 * exp(-x * 30.0) + 1.15 * vein * (1.0 - 0.45 * x) * (1.0 - smoothstep(reach * 0.5, reach, x + (n - 0.5) * 0.4)));
    } else {
      let lit = smoothstep(0.34, 0.72, sdNoise(q * 11.0));
      t = heat * (1.35 * (0.18 + lit) * exp(-x * (7.0 + 11.0 / (0.25 + reach)) - (n - 0.4) * 2.4) + sdVein(n, 5.0) * 0.75 * lit * exp(-x * 5.0 / reach));
    }
    a = max(soot * 0.9 * min(1.0, D.burn * 4.0), smoothstep(0.1, 0.5, t));
    c = sdGlow(t, grown) * smoothstep(0.02, 0.3, t) + vec3f(0.022, 0.02, 0.019) * a;
  } else if (o.vLook.y < 1.5) {
    let big = sdNoise(q * 13.0); var t = 0.0;
    if (grown) {
      t = heat * (0.2 + 0.95 * sdVein(sdNoise(q * 30.0), 4.0) + 0.7 * smoothstep(0.45, 0.8, big));
      c = vec3f(0.06, 0.032, 0.05) * (0.4 + n);
    } else {
      let row = o.vLook.z * 24.0; let deck = smoothstep(0.3, 0.42, abs(fract(row) - 0.5));
      let room = sdHash(vec3f(floor(row), floor(x * 15.0 + sdHash(vec3f(floor(row), 1.0, 2.0))), 3.0));
      t = heat * (0.05 + 0.85 * smoothstep(0.38, 0.75, big) * (0.45 + 0.75 * room) + 0.35 * room * room) * (1.0 - 0.6 * deck);
      c = vec3f(0.02, 0.019, 0.018) + vec3f(0.075, 0.072, 0.07) * deck * (0.4 + n) + vec3f(0.03) * room * n;
    }
    c += sdGlow(t + (n - 0.5) * 0.9 * min(1.0, heat), grown);
  } else {
    c = select(vec3f(0.06, 0.058, 0.057), vec3f(0.07, 0.045, 0.06), grown) * (0.4 + n) + sdGlow(heat * (0.1 + 0.7 * x * n * 1.6), grown);
  }
  return vec4f(c * D.seen, a * D.seen);
}`;

families.push(
  simple({
    name: 'warShipDeaths',
    match: m => m.isShaderMaterial && m.vertexShader.includes('attribute vec4 look; // war ship deaths'),
    params: [['time', 'f']],
    textures: ['noise'],
    vertex: () => [
      ['position', 3, 0],
      ['uv', 2, 1],
      ['look', 4, 2]
    ],
    code
  }),
  simple({
    name: 'warShipBreak',
    match: m => m.isShaderMaterial && m.vertexShader.includes('attribute vec4 look; // war ship break'),
    params: ['heat', 'burn', 'grown', 'fade', 'seen'].map(name => [name, 'f']),
    vertex: () => [
      ['position', 3, 0],
      ['look', 4, 1]
    ],
    code: edge
  })
);
