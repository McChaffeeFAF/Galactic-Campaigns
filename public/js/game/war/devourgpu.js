// Galactic War fork (GPL-3.0-or-later): devourfx.js's shader for the WebGPU renderer, which takes each effect in WGSL
// (gpu/programs.js). The WebGL one is in devourfx.js: change both together.
import { families, simple } from '../../gpu/programs.js';

const code = () => `
struct VIn { @location(0) position: vec3f, @location(1) uv: vec2f, @location(2) look: vec4f }
struct VOut { @builtin(position) pos: vec4f, @location(0) vUv: vec2f, @location(1) vLook: vec4f }
@vertex fn vs(i: VIn) -> VOut { var o: VOut; o.vUv = i.uv; o.vLook = i.look; o.pos = glDepth(P.proj * D.modelView * vec4f(i.position, 1.0)); return o; }
fn devourHash(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(41.3, 289.1))) * 43758.5453); }
fn devourNoise(p: vec2f) -> f32 {
  let i = floor(p); var f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(devourHash(i), devourHash(i + vec2f(1.0, 0.0)), f.x), mix(devourHash(i + vec2f(0.0, 1.0)), devourHash(i + vec2f(1.0, 1.0)), f.x), f.y);
}
fn devourMod(x: f32, y: f32) -> f32 { return x - y * floor(x / y); }
fn devourRing(p: vec2f, around: f32) -> f32 {
  let i = floor(p); var f = fract(p); f = f * f * (3.0 - 2.0 * f);
  let a = devourMod(i.x, around); let b = devourMod(i.x + 1.0, around);
  return mix(mix(devourHash(vec2f(a, i.y)), devourHash(vec2f(b, i.y)), f.x), mix(devourHash(vec2f(a, i.y + 1.0)), devourHash(vec2f(b, i.y + 1.0)), f.x), f.y);
}
@fragment fn fs(v: VOut) -> @location(0) vec4f {
  let kind = v.vLook.x; let power = v.vLook.y; let along = v.vLook.z; let own = v.vLook.w; let x = abs(v.vUv.x);
  let crimson = vec3f(1.0, 0.045, 0.09); let violet = vec3f(0.3, 0.02, 0.3); let pale = vec3f(1.0, 0.86, 0.8);
  let blood = vec3f(0.85, 0.02, 0.06); let cold = vec3f(0.7, 0.88, 1.0);
  var c = vec3f(0.0); var a = 0.0;
  if (kind < 0.5) {
    c = (crimson * exp(-x * x * 9.0) * 0.8 + pale * exp(-x * x * 130.0) * 1.5) * power;
  } else if (kind < 1.5) {
    let side = step(0.0, v.vUv.x) * 5.0; let n = devourNoise(vec2f(along * 9.0 - D.time * 5.0, own * 17.0));
    let flow = 0.2 + 2.0 * n * n;
    let e0 = 0.14 + 0.2 * devourNoise(vec2f(along * 22.0 - D.time * 3.0, own * 31.0 + side)); let e = (x - e0) * 15.0;
    let edge = exp(-e * e) * (0.12 + smoothstep(0.25, 0.6, devourNoise(vec2f(along * 40.0 - D.time * 7.0, own * 9.0 + side))));
    let halo = exp(-x * 4.2) * (1.0 - x) * smoothstep(e0 - 0.04, e0 + 0.1, x);
    c = (blood * edge * 1.9 + mix(violet, blood, along) * halo * 0.6) * flow * power;
    a = (1.0 - smoothstep(e0 - 0.06, e0 + 0.02, x)) * 0.95 * min(1.0, power * 1.2);
  } else if (kind < 2.5) {
    let tail = v.vUv.y * v.vUv.y * (1.0 - smoothstep(0.85, 1.0, v.vUv.y));
    c = (cold * exp(-x * x * 9.0) * 0.8 + mix(cold, violet, 0.6) * exp(-x * x * 4.0) * 0.35) * tail * power * (1.0 - x);
  } else if (kind < 3.5) {
    let r = length(v.vUv); let turn = atan2(v.vUv.y, v.vUv.x) * 1.9098593; let wind = 5.0 * log(r + 0.05);
    let arms = devourRing(vec2f(turn + wind + D.time * 2.2, r * 5.0 - D.time * 1.3 + own), 12.0) * 0.6
      + devourRing(vec2f(turn * 4.0 + wind * 4.0 + D.time * 5.0, r * 11.0 - D.time * 2.0), 48.0) * 0.4;
    let ring = smoothstep(0.24, 0.36, r) * (1.0 - smoothstep(0.4, 1.0, r));
    let l = (r - 0.3) * 20.0; let lip = exp(-l * l) * 1.1;
    c = (mix(blood, violet * 0.6, clamp(r, 0.0, 1.0)) * ring * (0.15 + 3.8 * arms * arms * arms) + blood * lip) * (0.6 + 0.8 * along) * power;
    a = (1.0 - smoothstep(0.3, 0.85, r)) * 0.97 * min(1.0, power);
  } else {
    let r = length(v.vUv); let k = max(0.0, 1.0 - r);
    c = (blood * k * k * 1.2 + pale * exp(-r * r * 40.0) * along) * power;
  }
  return vec4f(c, clamp(a, 0.0, 1.0));
}`;

families.push(
  simple({
    name: 'warDevour',
    match: m => m.isShaderMaterial && m.vertexShader.includes('attribute vec4 look; // war devour'),
    params: [['time', 'f']],
    vertex: () => [
      ['position', 3, 0],
      ['uv', 2, 1],
      ['look', 4, 2]
    ],
    code
  })
);
