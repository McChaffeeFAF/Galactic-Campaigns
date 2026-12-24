// Galactic War fork (GPL-3.0-or-later): vongshots.js's shader for the WebGPU renderer, which takes each effect in WGSL
// (gpu/programs.js). The WebGL one is in vongshots.js: change both together.
import { families, simple } from '../../gpu/programs.js';

const code = () => `
struct VIn { @location(0) position: vec3f, @location(1) uv: vec2f, @location(2) look: vec4f }
struct VOut { @builtin(position) pos: vec4f, @location(0) vUv: vec2f, @location(1) vLook: vec4f }
@vertex fn vs(i: VIn) -> VOut { var o: VOut; o.vUv = i.uv; o.vLook = i.look; o.pos = glDepth(P.proj * D.modelView * vec4f(i.position, 1.0)); return o; }
fn vsHash(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453); }
fn vsNoise(p: vec2f) -> f32 {
  let i = floor(p); var f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(vsHash(i), vsHash(i + vec2f(1.0, 0.0)), f.x), mix(vsHash(i + vec2f(0.0, 1.0)), vsHash(i + vec2f(1.0, 1.0)), f.x), f.y);
}
fn vsMolten(t: f32) -> vec3f {
  let c = mix(vec3f(0.105, 0.066, 0.052), vec3f(0.8, 0.09, 0.01), smoothstep(0.05, 0.38, t));
  return mix(mix(c, vec3f(1.0, 0.44, 0.05), smoothstep(0.32, 0.66, t)), vec3f(1.0, 0.9, 0.58), smoothstep(0.62, 1.0, t));
}
fn vsSpore(t: f32) -> vec3f {
  let c = mix(vec3f(0.07, 0.075, 0.03), vec3f(0.2, 0.25, 0.03), smoothstep(0.05, 0.38, t));
  return mix(mix(c, vec3f(0.58, 0.66, 0.07), smoothstep(0.32, 0.66, t)), vec3f(0.86, 0.92, 0.42), smoothstep(0.62, 1.0, t));
}
fn vsSkin(t: f32, green: bool) -> vec3f { if (green) { return vsSpore(t); } return vsMolten(t); }
@fragment fn fs(o: VOut) -> @location(0) vec4f {
  let uv = o.vUv; let kind = i32(floor(o.vLook.x + 0.5)); let power = o.vLook.y; let k = o.vLook.z; let own = fract(o.vLook.w); let grain = floor(o.vLook.w);
  let r = length(uv); let time = D.time; let green = kind == 3 || kind == 6 || kind == 8 || kind == 9 || kind == 10;
  let dir = uv / max(r, 0.001); let seed = vec2f(own * 61.0, own * 23.0); let cool = 1.0 - k;
  var c = vec3f(0.0); var a = 0.0;
  if (kind == 0 || kind == 6) {
    let q = uv * (2.2 + 0.45 * grain) + seed + vec2f(0.0, time * 2.6);
    let n = vsNoise(q) * 0.62 + vsNoise(q * 2.3 + 7.0) * 0.38;
    let edge = 0.6 + 0.24 * (vsNoise(dir * 1.9 + seed + time * 1.7) - 0.5); let d = r / edge;
    let body = 1.0 - smoothstep(0.86, 1.0, d); let vein = smoothstep(0.76, 1.0, 1.0 - abs(2.0 * n - 1.0));
    let heat = mix(1.02 - 0.62 * d * d + (n - 0.5) * 0.9, vein * (1.05 - 0.3 * d) * (0.55 + 0.6 * vsNoise(q * 0.55 - 3.0)) + 0.1 * n + 0.22 * smoothstep(0.7, 1.0, d), smoothstep(0.0, 0.75, k));
    let air = select(vec3f(1.0, 0.27, 0.03), vec3f(0.3, 0.4, 0.04), green);
    c = vsSkin(heat, green) * body * 1.25 + air * exp(-r * r * 3.4) * max(0.0, 1.0 - r) * (1.0 - body * 0.75) * 1.1;
    a = body;
  } else if (kind == 1 || kind == 8) {
    let x = uv.x; let v = max(uv.y, 0.0);
    let n = vsNoise(vec2f(x * 1.7 + own * 40.0, v * k + time * 9.0)) * 0.6 + vsNoise(vec2f(x * 4.0 - own * 17.0, v * k * 2.6 + time * 15.0)) * 0.4;
    let m = (1.0 - x * x) * pow(v, 1.3) * 1.1 + (n - 0.55) * (1.25 - v * 0.7);
    let t = smoothstep(0.08, 0.95, m) * smoothstep(0.0, 0.12, v) * (1.0 - x * x);
    c = vsSkin(t * 0.95, green) * t * 1.3;
    a = t * 0.55;
  } else if (kind == 2 || kind == 3) {
    if (r >= 1.0) { discard; }
    let q = uv * 1.8 + seed;
    let n = vsNoise(q + k * 1.2) * 0.6 + vsNoise(q * 2.4 - k * 2.0) * 0.4;
    let m = smoothstep(0.12, 0.75, (1.0 - r) * 0.95 + (n - 0.5) * 0.9) * (1.0 - r * r);
    if (green) {
      let dots = smoothstep(0.8, 0.94, vsNoise(uv * 9.0 + seed + k * 3.0));
      c = vec3f(0.22, 0.28, 0.06) * m * cool * 0.55 + vec3f(0.72, 0.8, 0.2) * dots * m * cool * 1.5;
      a = m * cool * 0.3;
    } else {
      c = vsMolten(0.35 + 0.5 * n) * m * pow(max(cool, 0.0), 11.0) * 1.2 + vec3f(0.105, 0.092, 0.085) * (0.5 + n) * m * cool * 0.7;
      a = m * cool * 0.55;
    }
  } else if (kind == 4 || kind == 9) {
    if (r >= 1.0) { discard; }
    let open = 1.0 - cool * cool * cool;
    let q = uv / (0.35 + 0.65 * open); let bent = q * 3.0 + seed + 1.5 * vec2f(vsNoise(q * 2.2 + seed), vsNoise(q * 2.2 - seed));
    let n = vsNoise(bent) * 0.5 + vsNoise(bent * 2.3 + 5.0) * 0.32 + vsNoise(bent * 5.1 - 9.0) * 0.18; let far = length(q);
    let arms = vsNoise(dir * 2.2 + seed) * 0.6 + vsNoise(dir * 5.0 - seed) * 0.4; let d = far / (0.3 + 0.6 * arms);
    var body = smoothstep(0.0, 0.17, 1.0 - d + (n - 0.5) * 1.6) * smoothstep(open * 1.35 - 0.95, open * 1.35 - 0.45, d + (n - 0.5) * 0.9);
    let drops = smoothstep(0.7, 0.92, vsNoise(q * 8.0 + seed * 1.7) * 0.8 + n * 0.32) * smoothstep(0.25, 0.5, far) * (1.0 - smoothstep(0.7, 0.98, far)) * step(0.12, k);
    body = max(body, drops) * (1.0 - smoothstep(0.86, 1.0, r));
    let heat = cool * 0.9 + (n - 0.5) * 1.7 - 0.45 * d + drops * (0.9 * drops - 0.5 * far);
    let air = select(vec3f(1.0, 0.36, 0.06), vec3f(0.36, 0.46, 0.06), green);
    c = vsSkin(heat, green) * body * 1.08 * min(1.0, cool * 2.2) + air * exp(-r * r * 7.0) * (1.0 - r) * pow(max(cool, 0.0), 4.0) * 0.75;
    a = body * min(1.0, cool * 2.2) * 0.92;
  } else if (kind == 5) {
    if (r >= 1.0) { discard; }
    let s = smoothstep(0.0, 0.18, k) * (1.0 - smoothstep(0.55, 1.0, k)); let hole = 0.4 * s;
    let twist = log(r + 0.05) * 2.6 + time * (3.5 + 3.0 * own) + own * 40.0; let co = cos(twist); let si = sin(twist);
    let n = vsNoise(vec2f(co * uv.x + si * uv.y, co * uv.y - si * uv.x) * 4.5 + seed); let arm = smoothstep(0.3, 0.8, n);
    let off = (r - hole) * 13.0; let ring = exp(-off * off) * (0.25 + 0.9 * arm);
    let pull = exp(-max(0.0, r - hole) * 3.4) * (1.0 - r) * (0.12 + 1.3 * arm);
    let dark = 1.0 - smoothstep(hole * 0.55, max(hole * 1.05, 0.0001), r);
    c = (vec3f(0.78, 0.62, 1.0) * ring + vec3f(0.36, 0.1, 0.95) * pull * 1.3) * (1.0 - dark) * s;
    a = max(dark, exp(-max(0.0, r - hole) * 4.0) * (1.0 - r) * 0.75) * smoothstep(0.0, 0.06, s);
  } else {
    if (r >= 1.0) { discard; }
    // out of the bore along its uv's y: a cone of spit, torn towards its front, with flecks thrown ahead
    let v = uv.y * 0.5 + 0.5; let open = 1.0 - cool * cool; let x = uv.x / (0.16 + 0.62 * v); let n = vsNoise(vec2f(uv.x * 5.0, uv.y * 3.2 - k * 5.0) + seed);
    let cone = smoothstep(0.0, 0.3, (1.0 - x * x) + (n - 0.62) * 1.5) * smoothstep(0.0, 0.05, v) * (1.0 - smoothstep(0.35 * open + 0.1, 0.35 * open + 0.6, v));
    let flecks = smoothstep(0.8, 0.88, vsNoise(vec2f(uv.x * 9.0, uv.y * 7.0 - k * 9.0) + seed * 1.7)) * max(0.0, 1.0 - x * x) * (1.0 - v) * step(0.1, k) * 2.0;
    let heat = cool * 0.75 + (n - 0.5) * 0.9 + 0.2 * (1.0 - v); let bore = exp(-(uv.x * uv.x + (uv.y + 0.85) * (uv.y + 0.85)) * 9.0) * cool * cool;
    let body = max(cone, min(1.0, flecks)) * min(1.0, cool * 1.8) * (1.0 - smoothstep(0.85, 1.0, r));
    c = vsSkin(min(heat, 0.8), green) * body * 1.12 + select(vec3f(1.0, 0.5, 0.14), vec3f(0.5, 0.62, 0.1), green) * bore * 1.05 * (1.0 - smoothstep(0.8, 1.0, r));
    a = body * 0.6;
  }
  return vec4f(max(c, vec3f(0.0)) * power, clamp(a * power, 0.0, 1.0));
}`;

families.push(
  simple({
    name: 'warVongShots',
    match: m => m.isShaderMaterial && m.vertexShader.includes('attribute vec4 look; // war vong shots'),
    params: [['time', 'f']],
    vertex: () => [
      ['position', 3, 0],
      ['uv', 2, 1],
      ['look', 4, 2]
    ],
    code
  })
);
