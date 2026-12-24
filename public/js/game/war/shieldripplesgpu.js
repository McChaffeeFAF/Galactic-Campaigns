// Galactic War fork (GPL-3.0-or-later): shieldripples.js's shader for the WebGPU renderer, which takes each effect in WGSL
// (gpu/programs.js). The WebGL one is in shieldripples.js: change both together.
import { families, simple } from '../../gpu/programs.js';

const code = () => `
struct VIn { @location(0) position: vec3f, @location(1) spot: vec4f, @location(2) egg: vec4f, @location(3) turn: vec4f, @location(4) ship: vec4f }
struct VOut { @builtin(position) pos: vec4f, @location(0) vUv: vec2f, @location(1) vLook: vec4f }
fn about(q: vec4f, v: vec3f) -> vec3f { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
@vertex fn vs(i: VIn) -> VOut {
  var o: VOut;
  let half2 = i.egg.xyz * i.egg.xyz; let n = normalize(i.spot.xyz / half2);
  let x = normalize(cross(select(vec3f(1.0, 0.0, 0.0), vec3f(0.0, 0.0, 1.0), abs(n.z) < 0.8), n)); let y = cross(n, x);
  var p = i.spot.xyz + (x * i.position.x + y * i.position.y) * i.spot.w;
  p /= length(p / i.egg.xyz);
  let view = P.view * vec4f(i.ship.xyz + about(i.turn, p), 1.0);
  let away = (P.view * vec4f(about(i.turn, normalize(p / half2)), 0.0)).xyz;
  o.vUv = i.position.xy;
  o.vLook = vec4f(-dot(away, normalize(view.xyz)), i.egg.w, floor(i.ship.w) / 100.0, fract(i.ship.w));
  var pos = P.proj * view;
  let near = P.proj * vec4f(view.xyz * (1.0 - min(0.3, i.spot.w * 0.95 / length(view.xyz))), 1.0);
  if (near.w > 0.0) { pos.z = near.z / near.w * pos.w; }
  o.pos = glDepth(pos);
  return o;
}
fn srHash(p: vec2f) -> f32 { var q = fract(p.xyx * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
fn srNoise(p: vec2f) -> f32 {
  let i = floor(p); var f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(srHash(i), srHash(i + vec2f(1.0, 0.0)), f.x), mix(srHash(i + vec2f(0.0, 1.0)), srHash(i + vec2f(1.0, 1.0)), f.x), f.y);
}
fn srRing(x: f32, w: f32) -> f32 { return exp(-x * x / (w * w)); }
@fragment fn fs(o: VOut) -> @location(0) vec4f {
  let r = length(o.vUv); let k = o.vLook.y; let own = o.vLook.w; let px = fwidth(r);
  if (r >= 1.0 || k >= 1.0) { discard; }
  let left = 1.0 - k; let front = 0.95 * (1.0 - left * left); let wide = max(0.017 + 0.03 * k, px * 1.1);
  let dir = o.vUv / max(r, 0.001);
  let ragged = srNoise(dir * 1.7 + own * 40.0); let shimmer = srNoise(o.vUv * 9.0 + own * 70.0 - dir * k * 5.0);
  let x = r - front - (ragged - 0.5) * 0.05 * k;
  let rings = srRing(x, wide) + 0.5 * srRing(x + 0.13 + 0.05 * k, wide * 1.2) + 0.25 * srRing(x + 0.27 + 0.09 * k, wide * 1.5);
  let film = (1.0 - smoothstep(-0.22, 0.0, x)) * exp(x * 3.2) * (0.35 + 0.9 * shimmer);
  let flash = exp(-r * r * 60.0) * max(0.0, 1.0 - k * 3.2);
  let edge = 1.0 - smoothstep(0.8, 1.0, r); let rim = mix(1.35, 0.75, abs(o.vLook.x)) * mix(0.2, 1.0, smoothstep(-0.25, 0.1, o.vLook.x));
  let fade = pow(left, 1.25) * edge * o.vLook.z;
  let line = rings * (0.55 + 0.75 * ragged) * rim * fade * sqrt((0.017 + 0.03 * k) / wide); let haze = film * 0.2 * rim * fade;
  let c = vec3f(0.3, 0.58, 1.0) * (line * 1.05 + haze) + vec3f(0.8, 0.93, 1.0) * (line * line * 0.7 + flash * 0.95 * o.vLook.z);
  return vec4f(c, clamp(line * 0.6 + haze * 0.45 + flash * 0.5, 0.0, 0.8));
}`;

families.push(
  simple({
    name: 'warShieldRipples',
    match: m => m.isShaderMaterial && m.vertexShader.includes('// war shield ripples'),
    vertex: () => [['position', 3, 0]],
    perInstance: [
      ['spot', 4, 1],
      ['egg', 4, 2],
      ['turn', 4, 3],
      ['ship', 4, 4]
    ],
    code
  })
);
