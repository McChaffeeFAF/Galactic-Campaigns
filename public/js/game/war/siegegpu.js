// Galactic War fork (GPL-3.0-or-later): siegefx.js's shader for the WebGPU renderer, which takes each effect in WGSL
// (gpu/programs.js). The WebGL one is in siegefx.js: change both together.
import { families, simple } from '../../gpu/programs.js';

const code = () => `
struct VIn { @location(0) position: vec3f, @location(1) uv: vec2f, @location(2) look: vec4f }
struct VOut { @builtin(position) pos: vec4f, @location(0) vUv: vec2f, @location(1) vLook: vec4f }
@vertex fn vs(i: VIn) -> VOut { var o: VOut; o.vUv = i.uv; o.vLook = i.look; o.pos = glDepth(P.proj * D.modelView * vec4f(i.position, 1.0)); return o; }
const TURN = 0.15915494;
fn ssHash(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453); }
fn ssMod(x: f32, y: f32) -> f32 { return x - y * floor(x / y); }
fn ssNoise(p: vec2f, around: f32) -> f32 {
  let i = floor(p); var f = fract(p); f = f * f * (3.0 - 2.0 * f);
  let a = ssMod(i.y, around); let b = ssMod(i.y + 1.0, around);
  return mix(mix(ssHash(vec2f(i.x, a)), ssHash(vec2f(i.x + 1.0, a)), f.x), mix(ssHash(vec2f(i.x, b)), ssHash(vec2f(i.x + 1.0, b)), f.x), f.y);
}
@fragment fn fs(v: VOut) -> @location(0) vec4f {
  let uv = v.vUv; let kind = v.vLook.x; let power = v.vLook.y; let along = v.vLook.z; let own = v.vLook.w; let x = abs(uv.x); let r = length(uv);
  let turn = atan2(uv.y, uv.x) * TURN; let px = fwidth(r); // (derivatives may not be taken inside a branch)
  let hue = clamp(own, 0.0, 1.0); var a = 0.0;
  let tint = mix(vec3f(0.1, 0.38, 1.0), vec3f(1.0, 0.36, 0.05), hue); let hot = mix(vec3f(0.8, 0.92, 1.0), vec3f(1.0, 0.88, 0.66), hue); var c = vec3f(0.0);
  if (kind < 0.5) {
    c = (tint * exp(-x * x * 4.0) * 0.7 * (1.0 - x) + hot * exp(-x * x * 140.0) * 1.7) * power;
  } else if (kind < 1.5) {
    let v = uv.y; let torn = ssNoise(vec2f(uv.x * 2.2 + 9.0, v * 9.0 - D.time * 7.0), 1024.0);
    let body = exp(-x * x * mix(3.0, 9.0, v)) * (1.0 - x) * mix(1.0, 0.35 + 1.1 * torn, 1.0 - v);
    c = (tint * body * v * 1.3 + hot * exp(-x * x * 34.0) * v * v * v * 2.2) * power;
  } else if (kind < 2.5) {
    let fall = max(0.0, 1.0 - r);
    let star = (exp(-abs(uv.y) * 60.0) * pow(max(0.0, 1.0 - x), 3.0) + exp(-x * 90.0) * pow(max(0.0, 1.0 - abs(uv.y)), 4.0) * 0.5) * along;
    c = (hot * exp(-r * r * 55.0) * 2.4 + tint * (exp(-r * r * 12.0) * 0.8 + exp(-r * 4.5) * 0.35) + mix(tint, hot, 0.5) * star) * fall * power;
  } else if (kind < 3.5) {
    if (r >= 1.0) { discard; }
    let n = ssNoise(vec2f(r * 4.0 - along * 5.0, turn * 150.0), 150.0) * 0.6 + ssNoise(vec2f(r * 9.0 - along * 9.0, turn * 41.0), 41.0) * 0.4;
    let front = (1.0 - smoothstep(0.98, 1.0, r)) * exp(-(0.98 - min(r, 0.98)) * 60.0);
    let wake = pow(smoothstep(0.35, 0.98, r), 2.0) * (0.06 + 1.9 * n * n * n) * step(r, 0.98);
    c = (mix(tint, hot, 0.55) * front * 1.3 + tint * wake * 1.5) * power;
  } else if (kind < 4.5) {
    if (r >= 1.0) { discard; }
    let q = fract(turn * 4.0 + 0.5) - 0.5;
    let amber = vec3f(1.0, 0.5, 0.1); let red = vec3f(1.0, 0.13, 0.04); let hue2 = mix(amber, red, along);
    let rim = 1.0 - smoothstep(0.0, 0.004 + px, abs(r - 0.985));
    let glow = exp(-abs(r - 0.985) * 40.0) * 0.28;
    // the ring that closes on the middle, and the four marks of a gun sight
    let close = mix(0.95, 0.06, along); let ring = (1.0 - smoothstep(0.0, 0.004 + px, abs(r - close))) * smoothstep(0.1, 0.14, abs(fract(turn * 24.0) - 0.5));
    let arm = (1.0 - smoothstep(0.003 + px, 0.006 + 2.0 * px, abs(q) / 4.0 * 6.2831853 * r)) * smoothstep(0.74, 0.76, r) * step(r, 0.985);
    let cross = (1.0 - smoothstep(0.003 + px, 0.006 + 2.0 * px, min(x, abs(uv.y)))) * step(r, 0.07);
    let ticks = smoothstep(0.42, 0.46, abs(fract(turn * 72.0) - 0.5)) * smoothstep(0.945, 0.95, r) * step(r, 0.975);
    let sweep = pow(1.0 - fract(turn - D.time * 0.22), 9.0) * smoothstep(0.0, 0.9, r) * 0.22;
    let beat = 0.78 + 0.22 * sin(D.time * (5.0 + 14.0 * along));
    c = hue2 * (rim * 1.1 * beat + glow + ring * 0.8 + arm * 0.9 + cross * 1.2 + ticks * 0.45 + sweep) * power;
    a = (1.0 - smoothstep(0.86, 1.0, r)) * 0.16 * power;
  } else {
    if (r >= 1.0) { discard; }
    // a puff of the fireball: along, how far it has burnt down
    let n = ssNoise(vec2f(r * 3.0 - D.time * 0.35 + own * 17.0, (turn + own) * 7.0), 7.0) * 0.55 + ssNoise(vec2f(r * 7.0 - D.time * 0.6 + own * 5.0, (turn - own) * 19.0), 19.0) * 0.3 + ssNoise(vec2f(r * 15.0 + own * 31.0, turn * 43.0), 43.0) * 0.15;
    let shape = smoothstep(0.0, 0.5, 1.0 - r - (0.55 - 0.55 * n) * (0.35 + 0.65 * along) * 0.9);
    let heat = clamp((1.0 - along * 1.25) + (n - 0.5) * 1.1 - r * 0.35, 0.0, 1.0);
    var fire = mix(vec3f(0.5, 0.05, 0.01), vec3f(1.0, 0.4, 0.06), smoothstep(0.1, 0.5, heat));
    fire = mix(fire, vec3f(1.0, 0.87, 0.6), smoothstep(0.55, 0.95, heat));
    c = fire * shape * heat * heat * 2.4 * power;
    a = shape * clamp(1.15 - along, 0.0, 1.0) * 0.75 * min(1.0, power);
    c += vec3f(0.05, 0.042, 0.04) * a * smoothstep(0.2, 0.7, along); // smoke
  }
  return vec4f(max(c, vec3f(0.0)), clamp(a, 0.0, 1.0));
}`;

families.push(
  simple({
    name: 'warSiegeSalvo',
    match: m => m.isShaderMaterial && m.vertexShader.includes('attribute vec4 look; // war siege salvo'),
    params: [['time', 'f']],
    vertex: () => [
      ['position', 3, 0],
      ['uv', 2, 1],
      ['look', 4, 2]
    ],
    code
  })
);
