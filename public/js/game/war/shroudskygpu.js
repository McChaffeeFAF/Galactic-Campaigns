// Galactic War fork (GPL-3.0-or-later): shroudsky.js's shader for the WebGPU renderer, which takes each effect in WGSL
// (gpu/programs.js). The WebGL one is in shroudsky.js: change both together.
import { families, simple } from '../../gpu/programs.js';

const code = () => `
struct VIn { @location(0) position: vec3f, @location(1) uv: vec2f, @location(2) look: vec4f }
struct VOut { @builtin(position) pos: vec4f, @location(0) vUv: vec2f, @location(1) vLook: vec4f }
@vertex fn vs(i: VIn) -> VOut { var o: VOut; o.vUv = i.uv; o.vLook = i.look; o.pos = glDepth(P.proj * D.modelView * vec4f(i.position, 1.0)); return o; }
fn skHash(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453); }
fn skNoise(p: vec2f) -> f32 {
  let i = floor(p); var f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(skHash(i), skHash(i + vec2f(1.0, 0.0)), f.x), mix(skHash(i + vec2f(0.0, 1.0)), skHash(i + vec2f(1.0)), f.x), f.y);
}
fn skSmoke(p: vec2f) -> f32 { return skNoise(p) * 0.5 + skNoise(p * 2.1 + vec2f(5.3)) * 0.28 + skNoise(p * 4.3 + vec2f(1.7)) * 0.15 + skNoise(p * 8.9 + vec2f(8.1)) * 0.07; }
@fragment fn fs(v: VOut) -> @location(0) vec4f {
  let p = v.vUv; let r = length(p); let power = v.vLook.y; let open = v.vLook.z;
  var e = vec2f(abs(p.x) - 0.215, p.y - 0.06);
  e = vec2f(0.975 * e.x + 0.222 * e.y, -0.222 * e.x + 0.975 * e.y) / 0.135;
  let soft = 0.035 + fwidth(e.y);
  if (r >= 1.0) { discard; }
  let drift = vec2f(D.time * 0.017, -D.time * 0.011);
  let q = p + 0.3 * (vec2f(skSmoke(p * 1.8 + drift), skSmoke(p * 1.8 - drift + vec2f(9.0))) - vec2f(0.5));
  let n = skSmoke(q * 3.4 + drift * 1.6);
  let d = (1.0 - smoothstep(0.2, 0.95, length(q * vec2f(0.95, 1.15)) + (n - 0.5) * 0.9)) * (1.0 - smoothstep(0.8, 1.0, r));
  var c = mix(vec3f(0.006, 0.008, 0.012), vec3f(0.1, 0.115, 0.095), smoothstep(0.42, 0.75, n) * (1.15 - d)) * d;
  var a = 0.9 * d;
  let lid = 0.4 * max(0.0, 1.0 - e.x * e.x) * open;
  let eye = smoothstep(-soft, soft, lid - abs(e.y)) * step(abs(e.x), 1.0) * step(0.01, open);
  let g = vec2f(e.x - 0.16 * sin(D.time * 0.11) * sign(p.x), e.y - 0.05 * sin(D.time * 0.17));
  let light = exp(-dot(g, g) * 7.0); let star = exp(-abs(g.x) * 26.0) + exp(-abs(g.y) * 30.0) * exp(-abs(g.x) * 2.5);
  let s = e * vec2f(0.7, 1.1); let socket = exp(-dot(s, s) * 1.1);
  c *= 1.0 - 0.85 * socket; a = max(a, 0.92 * socket * d);
  let h = e * vec2f(0.8, 1.9);
  c += vec3f(0.55, 0.68, 0.82) * exp(-dot(h, h) * 1.6) * 0.2 * open;
  c = mix(c, vec3f(0.42, 0.52, 0.62) * (0.45 + 0.9 * light) + vec3f(0.95, 1.0, 1.05) * star * 0.8, eye);
  return vec4f(max(c, vec3f(0.0)) * power, clamp(a, 0.0, 1.0) * power);
}`;

families.push(
  simple({
    name: 'warShroud',
    match: m => m.isShaderMaterial && m.vertexShader.includes('attribute vec4 look; // war shroud'),
    params: [['time', 'f']],
    vertex: () => [
      ['position', 3, 0],
      ['uv', 2, 1],
      ['look', 4, 2]
    ],
    code
  })
);
