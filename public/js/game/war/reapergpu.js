// Galactic War fork (GPL-3.0-or-later): reaperfx.js's shader for the WebGPU renderer, which takes each effect in WGSL
// (gpu/programs.js). The WebGL one is in reaperfx.js: change both together.
import { families, simple } from '../../gpu/programs.js';

const code = () => `
struct VIn { @location(0) position: vec3f, @location(1) uv: vec2f, @location(2) look: vec4f }
struct VOut { @builtin(position) pos: vec4f, @location(0) vUv: vec2f, @location(1) vLook: vec4f }
@vertex fn vs(i: VIn) -> VOut { var o: VOut; o.vUv = i.uv; o.vLook = i.look; o.pos = glDepth(P.proj * D.modelView * vec4f(i.position, 1.0)); return o; }
fn rpHash(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453); }
fn rpMod(x: f32, y: f32) -> f32 { return x - y * floor(x / y); }
fn rpNoise(p: vec2f, around: f32) -> f32 {
  let i = floor(p); var f = fract(p); f = f * f * (3.0 - 2.0 * f);
  let a = rpMod(i.y, around); let b = rpMod(i.y + 1.0, around);
  return mix(mix(rpHash(vec2f(i.x, a)), rpHash(vec2f(i.x + 1.0, a)), f.x), mix(rpHash(vec2f(i.x, b)), rpHash(vec2f(i.x + 1.0, b)), f.x), f.y);
}
@fragment fn fs(v: VOut) -> @location(0) vec4f {
  let kind = v.vLook.x; let power = v.vLook.y; let along = v.vLook.z; let own = v.vLook.w; let x = abs(v.vUv.x); let r = length(v.vUv);
  let pink = vec3f(1.0, 0.16, 0.62); let deep = vec3f(0.42, 0.02, 0.26); let white = vec3f(1.0, 0.86, 0.95);
  var c = vec3f(0.0);
  if (kind < 0.5) {
    let run = (fract(v.vUv.y * 2.5 - D.time * 0.9 + own) - 0.5) * 7.0; let lump = exp(-run * run);
    let ends = smoothstep(0.0, 0.08, v.vUv.y) * (1.0 - smoothstep(0.94, 1.0, v.vUv.y));
    c = (pink * exp(-x * x * 5.0) * (0.35 + 0.5 * lump) * (1.0 - x) + white * exp(-x * x * 90.0) * (0.45 + 1.2 * lump)) * ends * power;
  } else if (kind < 1.5) {
    if (r >= 1.0) { discard; }
    let turn = atan2(v.vUv.y, v.vUv.x) * 0.15915494;
    let n = rpNoise(vec2f(r * 9.0 - own * 4.0, turn * 61.0), 61.0) * 0.6 + rpNoise(vec2f(r * 24.0 - own * 9.0, turn * 173.0), 173.0) * 0.4;
    let front = (1.0 - smoothstep(0.985, 1.0, r)) * exp(-(0.985 - min(r, 0.985)) * 70.0);
    let wake = pow(smoothstep(0.45, 0.985, r), 2.2) * (0.12 + 1.7 * n * n * n);
    c = (mix(pink, white, 0.55) * front * 1.5 + mix(deep, pink, r) * wake * 1.6) * power;
  } else {
    let fall = max(0.0, 1.0 - r);
    c = (pink * exp(-r * r * 9.0) * 0.8 + white * exp(-r * r * 60.0) * along) * fall * power;
  }
  return vec4f(max(c, vec3f(0.0)), 0.0);
}`;

families.push(
  simple({
    name: 'warReaper',
    match: m => m.isShaderMaterial && m.vertexShader.includes('attribute vec4 look; // war reaper'),
    params: [['time', 'f']],
    vertex: () => [
      ['position', 3, 0],
      ['uv', 2, 1],
      ['look', 4, 2]
    ],
    code
  })
);
