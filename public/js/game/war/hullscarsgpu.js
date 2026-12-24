// Galactic War fork (GPL-3.0-or-later): hullscars.js's and hullfires.js's shaders for the WebGPU renderer, which takes each effect in WGSL
// (gpu/programs.js). The WebGL ones are in those files: change both together.
import { families, simple } from '../../gpu/programs.js';
import { SCARS } from './hullscars.js';

const hotNoise = `
fn hsHash(p0: vec3f) -> f32 { var p = fract(p0 * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
fn hsNoise(p: vec3f) -> f32 {
  let i = floor(p); var f = fract(p); f = f * f * (3.0 - 2.0 * f);
  let e = vec2f(1.0, 0.0);
  return mix(mix(mix(hsHash(i), hsHash(i + e.xyy), f.x), mix(hsHash(i + e.yxy), hsHash(i + e.xxy), f.x), f.y),
    mix(mix(hsHash(i + e.yyx), hsHash(i + e.xyx), f.x), mix(hsHash(i + e.yxx), hsHash(i + e.xxx), f.x), f.y), f.z);
}
fn hsHot(t: f32) -> vec3f {
  var c = mix(vec3f(0.0), vec3f(0.3, 0.05, 0.012), smoothstep(0.06, 0.3, t));
  c = mix(c, vec3f(0.92, 0.31, 0.05), smoothstep(0.26, 0.55, t));
  return mix(mix(c, vec3f(1.0, 0.62, 0.16), smoothstep(0.52, 0.78, t)), vec3f(1.0, 0.93, 0.72), smoothstep(0.76, 1.05, t));
}`;

const scars = () => `
struct VIn { @location(0) position: vec3f, @location(1) place: vec3f, @location(2) look: vec4f }
struct VOut { @builtin(position) pos: vec4f, @location(0) vPlace: vec3f, @location(1) vLook: vec4f, @location(2) vView: vec3f, @location(3) vInto: vec3f }
@vertex fn vs(i: VIn) -> VOut {
  var o: VOut; o.vPlace = i.place; o.vLook = i.look;
  let p = D.modelView * vec4f(i.position, 1.0);
  o.vView = p.xyz;
  o.vInto = p.xyz * mat3x3f(D.modelView[0].xyz, D.modelView[1].xyz, D.modelView[2].xyz);
  o.pos = glDepth(P.proj * vec4f(p.xyz * 0.9994, 1.0));
  return o;
}
fn hsSquare(x: f32) -> f32 { return x * x; }
${hotNoise}
@fragment fn fs(o: VOut) -> @location(0) vec4f {
  let at = o.vPlace;
  let far = length(at); let wide = fwidth(far); // how much of it one point of the picture covers
  let dx = dpdx(o.vView); let dy = dpdy(o.vView); let whole = length(dx) / max(length(dpdx(at)), 0.00001);
  if (far >= 1.0) { discard; }
  let age = max(D.time - o.vLook.x, 0.0); let own = o.vLook.y; let wound = o.vLook.z; let stays = clamp((o.vLook.w - D.time) / ${SCARS.fade.toFixed(1)}, 0.0, 1.0) * D.seen;
  let seed = vec3f(own * 37.0, own * 91.0, own * 17.0);
  let broad = hsNoise(at * 2.6 + seed); let fine = hsNoise(at * 7.0 + seed.zxy); let grit = hsNoise(at * 19.0 + seed.yzx); let dust = hsNoise(at * 47.0 + seed.zyx);
  let arms = hsNoise(at / max(far, 0.001) * 3.1 + seed.yxz); // soot is thrown outwards in streaks
  let d = far + (broad - 0.5) * 0.52 + (fine - 0.5) * 0.3 + (grit - 0.5) * 0.14 + (dust - 0.5) * 0.06;
  let rim = 1.0 - smoothstep(0.78, 1.0, far);
  // three rings: a pit melted or torn out, plate burnt black with a hard edge, and thin soot over the plate round that
  let hole = mix(0.2, 0.36, wound); let pit = 1.0 - smoothstep(hole - 0.03, hole + 0.03 + wide, d);
  let burnt = 1.0 - smoothstep(hole + 0.16, hole + 0.27 + wide, d + (dust - 0.5) * 0.12);
  let soot = (1.0 - smoothstep(0.25, 0.95, far + (arms - 0.5) * 0.5 + (broad - 0.5) * 0.25 + (fine - 0.5) * 0.3 + (grit - 0.5) * 0.16)) * rim;
  var cover = 1.0 - (1.0 - soot * (0.5 + 0.35 * grit)) * (1.0 - burnt * rim * (0.62 + 0.3 * grit)) * (1.0 - pit * 0.85);
  // the lip thrown up round the pit catches the sun, by how the ground there leans
  var n = normalize(cross(dx, dy)); if (dot(n, o.vView) > 0.0) { n = -n; }
  let rx = cross(dy, n); let ry = cross(n, dx); let det = dot(dx, rx);
  let ground = (exp(-hsSquare((d - hole - 0.07) * 13.0)) * (0.5 + 0.7 * grit) - pit * 0.9 + burnt * 0.25 * dust) * 0.085 * whole;
  let lean = (dpdx(ground) * rx + dpdy(ground) * ry) * sign(det); let bent = normalize(abs(det) * n - lean + n * 0.000001);
  let sunny = normalize((P.view * vec4f(P.sunDir, 0.0)).xyz);
  let sun = dot(bent, sunny) - max(dot(n, sunny), 0.0); let detail = 1.0 - smoothstep(0.03, 0.12, wide);
  let metal = P.sunColor * vec3f(0.5, 0.46, 0.43) * clamp(sun, 0.0, 1.0) * burnt * (1.0 - pit * 0.7) * rim * detail;
  cover = max(cover, clamp(-sun, 0.0, 1.0) * burnt * detail * 0.9);
  if (D.flesh > 0.5) {
    // living coral: skin torn open over wet dark meat, that bleeds, glows dully from within, and clots from its edge inwards
    let dir = at / max(far, 0.35);
    let strand = 1.0 - abs(2.0 * hsNoise(dir * 1.9 + at * 3.4 + (broad - 0.5) * 2.2 + seed.zxy) - 1.0); let knot = 1.0 - abs(2.0 * fine - 1.0);
    let torn = far + (broad - 0.5) * 0.75 + (strand - 0.6) * 0.3 + (fine - 0.5) * 0.22 + (grit - 0.5) * 0.1;
    let open = mix(0.46, 0.58, wound); let gape = 1.0 - smoothstep(open - 0.05, open + 0.03 + wide, torn); let flap = exp(-hsSquare((torn - open - 0.06) * 11.0));
    let clot = smoothstep(0.0, 1.0, (age - 2.0 + (torn / open - 0.6) * 5.0 + (broad - 0.5) * 7.0) / 14.0); let wet = 1.0 - 0.86 * clot;
    let bled = (1.0 - smoothstep(0.3, 0.98, far + (arms - 0.5) * 0.55 + (fine - 0.5) * 0.35 + (broad - 0.5) * 0.4)) * rim;
    let dry = smoothstep(0.74, 0.95, knot) * clot; // where the scab has cracked
    let rise = (flap * (0.7 + 0.6 * strand) + gape * (0.5 * knot + 0.35 * grit - 1.0) + clot * (gape * (0.5 * broad + 0.35 * dust + 1.0 - 1.1 * dry) + 0.6 * flap)) * 0.11 * whole;
    let slope = (dpdx(rise) * rx + dpdy(rise) * ry) * sign(det); let skin = normalize(abs(det) * n - slope + n * 0.000001); let eye = normalize(-o.vView);
    let day = max(dot(skin, sunny), 0.0); let gleam = max(dot(skin, normalize(sunny + eye)), 0.0); let edge = 1.0 - max(dot(skin, eye), 0.0);
    var meat = mix(vec3f(0.045, 0.005, 0.009), vec3f(0.29, 0.024, 0.032), clamp(strand * 0.75 + knot * 0.45 - 0.25, 0.0, 1.0));
    meat = mix(meat, vec3f(0.27, 0.06, 0.052), flap * 0.6);
    meat = mix(meat, mix(vec3f(0.022, 0.009, 0.009), vec3f(0.3, 0.115, 0.08), clamp(grit * 0.6 + dust * 0.35 + 0.35 * flap - 0.2, 0.0, 1.0)), clot);
    meat *= (1.0 - 0.8 * dry * gape) * (1.0 - 0.5 * clot * flap);
    var body = meat * (P.sunColor * day * 0.75 + vec3f(0.3, 0.27, 0.27));
    body += (P.sunColor * (pow(gleam, 46.0) * 0.5 + pow(gleam, 9.0) * 0.05) + vec3f(0.11, 0.07, 0.08) * edge * edge * edge) * wet * detail * (0.4 + 0.6 * strand);
    // the magma that is its blood: deep in the wound between the strands, and last in the cracks of the scab
    let ooze = exp(-age / mix(6.0, 8.0, wound)); let beat = 0.8 + 0.2 * sin(D.time * (1.1 + 0.5 * own) + own * 40.0);
    let seep = smoothstep(0.35, 0.95, 1.0 - torn / open + (0.6 - strand) * 0.7 + (fine - 0.5) * 0.5) * ooze * beat;
    let split = smoothstep(0.8, 0.98, knot) * gape * (0.05 + 0.3 * ooze) * beat;
    let magma = mix(vec3f(0.27, 0.036, 0.008), vec3f(0.78, 0.235, 0.035), smoothstep(0.3, 1.0, seep)) * (seep * 0.8 + split);
    let whole2 = 1.0 - (1.0 - clamp(gape + flap * 0.8 * rim, 0.0, 1.0) * 0.97) * (1.0 - bled * (0.5 + 0.35 * fine));
    let stain = mix(vec3f(0.07, 0.007, 0.01), vec3f(0.016, 0.009, 0.008), clot) * (0.35 + 0.65 * max(dot(n, sunny), 0.0));
    let inner = clamp(gape + flap * 0.8, 0.0, 1.0);
    return vec4f((mix(stain, body, inner) * whole2 + magma * rim + vec3f(0.3, 0.05, 0.012) * exp(-far * far * 7.0) * ooze * 0.16 * rim) * stays, whole2 * stays);
  }
  // heat: white in the middle, gone first at the edge; a crust closes over it and glows on in its cracks
  let cool = 0.66 * exp(-age / mix(5.0, 7.0, wound)) + 0.34 * exp(-age / mix(15.0, 20.0, wound));
  let crack = 1.0 - abs(2.0 * fine - 1.0); let vein = smoothstep(0.66, 0.97, crack * 0.82 + 0.22 * grit); let crust = smoothstep(0.6, 11.0, age);
  var heat = (1.22 - d * mix(2.3, 1.75, wound)) * cool * (1.0 - crust * 0.62 * (1.0 - vein));
  let breath = 0.55 + 0.45 * sin(D.time * (0.7 + own) + own * 40.0 + broad * 9.0);
  heat = max(heat, vein * pit * breath * 0.24);
  if (wound > 0.5) {
    // what still burns within the hull, seen through the hole: farther back than its edge, behind the ribs of the decks
    let deep = at + normalize(o.vInto) * 0.45;
    let fire = hsNoise(deep * 4.0 + seed + vec3f(0.0, D.time * 0.6, D.time * 0.4)) * 0.65 + hsNoise(deep * 9.0 - seed + vec3f(D.time * 0.9, 0.0, 0.0)) * 0.35;
    let ribs = smoothstep(0.1, 0.22, abs(fract(deep.z * 3.6 + own) - 0.5)) * smoothstep(0.05, 0.12, abs(fract((deep.x + deep.y) * 2.1 + own * 7.0) - 0.5));
    let within = smoothstep(0.34, 0.8, fire) * mix(0.25, 1.0, ribs) * (0.3 + 0.36 * exp(-age / 25.0));
    let lip = exp(-hsSquare((d - hole) * 22.0)) * (0.16 + 0.5 * exp(-age / 11.0)) * (0.4 + 0.9 * fine);
    heat = mix(max(heat, lip), max(heat * (1.0 - crust), max(within, lip)), pit);
  }
  let hot = hsHot(heat) * (1.0 + 0.35 * smoothstep(0.6, 1.0, heat));
  let lit = vec3f(1.0, 0.26, 0.04) * exp(-far * far * 5.0) * rim * (0.45 * cool * cool + 0.06 * wound * breath);
  let melt = smoothstep(0.1, 0.4, heat);
  return vec4f((hot + lit + metal * (1.0 - melt)) * stays, max(cover, melt * 0.92) * stays);
}`;

const fires = () => `
struct VIn { @location(0) position: vec3f, @location(1) uv: vec2f, @location(2) look: vec4f }
struct VOut { @builtin(position) pos: vec4f, @location(0) vUv: vec2f, @location(1) vLook: vec4f }
@vertex fn vs(i: VIn) -> VOut { var o: VOut; o.vUv = i.uv; o.vLook = i.look; o.pos = glDepth(P.proj * D.modelView * vec4f(i.position, 1.0)); return o; }
${hotNoise}
@fragment fn fs(o: VOut) -> @location(0) vec4f {
  let kind = i32(floor(o.vLook.x + 0.5)); let power = o.vLook.y; let v = o.vLook.z; let own = o.vLook.w; let r = length(o.vUv); let x = o.vUv.x; let time = D.time;
  var c = vec3f(0.0); var a = 0.0;
  if (kind == 0) {
    // tongues of burning gas: whole at the root, eaten through farther out until only rags are left, that fly off
    let up = v * 4.6 - time * (4.2 + 1.5 * own); let sway = (hsNoise(vec3f(up * 0.9, own * 50.0, time * 0.7)) - 0.5) * (0.3 + 1.5 * v);
    let q = x + sway; let n = hsNoise(vec3f(q * 1.5, up * 1.5, own * 90.0 + time * 0.5)); let f = hsNoise(vec3f(q * 3.8, up * 3.4, own * 70.0 - time * 0.8));
    let rag = n * 0.58 + f * 0.42; let m = (1.0 - q * q * 1.5) * (1.12 - 0.62 * v) - (0.6 - rag) * (0.9 + 4.6 * v);
    let body = smoothstep(0.1, 0.34, m) * smoothstep(0.0, 0.2, v - 0.05 * x * x) * (1.0 - smoothstep(0.72, 1.0, v)) * (1.0 - smoothstep(0.7, 1.0, abs(x)));
    c = hsHot(0.28 + min(m, 1.0) * (0.72 - 0.36 * v)) * body;
    a = body * (0.55 + 0.2 * v);
  } else if (kind == 3) {
    // what living coral breathes out where it is torn: dark steam, lit red at the root, and thin enough at its edges for light to come through
    let up = v * 1.5 - time * (0.42 + 0.2 * own); let q = x + (hsNoise(vec3f(up * 1.2, own * 50.0, time * 0.25)) - 0.5) * 1.2 * v;
    let n = hsNoise(vec3f(q * 1.6, up * 2.2, own * 90.0 + time * 0.2)) * 0.6 + hsNoise(vec3f(q * 4.0, up * 5.0, own * 70.0 - time * 0.3)) * 0.4;
    let m = smoothstep(0.1, 0.75, (1.0 - q * q) * 0.95 + (n - 0.55) * (0.9 + 1.3 * v)) * smoothstep(0.0, 0.2, v) * (1.0 - smoothstep(0.3, 1.0, v)) * (1.0 - smoothstep(0.65, 1.0, abs(x)));
    a = m * (0.45 + 0.55 * smoothstep(0.3, 0.7, n)) * 0.88;
    c = (vec3f(0.075, 0.058, 0.058) * n + vec3f(0.42, 0.075, 0.016) * exp(-v * 14.0) * n
      + vec3f(0.43, 0.31, 0.14) * smoothstep(0.02, 0.3, m) * (1.0 - 0.8 * smoothstep(0.3, 1.0, m)) * (1.0 - 0.6 * v)) * a; // a sickly light on its edges
  } else if (kind == 4) {
    // smoke, that is only drawn from far off: it tells of a fire too small to be seen as one
    let up = v * 2.2 - time * (0.5 + 0.2 * own); let n = hsNoise(vec3f(x * 1.7, up * 1.6, own * 60.0 + time * 0.2)) * 0.65 + hsNoise(vec3f(x * 4.0, up * 3.6, own * 30.0)) * 0.35;
    a = smoothstep(0.15, 0.7, 1.0 - x * x + (n - 0.6) * (1.0 + v)) * (1.0 - smoothstep(0.7, 1.0, abs(x))) * smoothstep(0.04, 0.25, v) * (1.0 - smoothstep(0.35, 1.0, v)) * 0.75;
    c = (vec3f(0.05, 0.046, 0.044) * n + vec3f(0.5, 0.13, 0.02) * exp(-v * 7.0) * n) * a;
  } else if (kind == 1) {
    if (r >= 1.0) { discard; }
    c = vec3f(1.0, 0.3, 0.05) * exp(-r * r * 4.5) * (1.0 - r) * 0.55;
  } else {
    c = mix(vec3f(1.0, 0.36, 0.06), vec3f(1.0, 0.85, 0.55), v * v) * (1.0 - x * x) * v * 1.2;
  }
  return vec4f(c * power, clamp(a * power, 0.0, 1.0));
}`;

families.push(
  simple({
    name: 'warHullScars',
    match: m => m.isShaderMaterial && m.vertexShader.includes('attribute vec4 look; // war hull scars'),
    params: [
      ['time', 'f'],
      ['seen', 'f'],
      ['flesh', 'f']
    ],
    vertex: () => [
      ['position', 3, 0],
      ['place', 3, 1],
      ['look', 4, 2]
    ],
    code: scars
  }),
  simple({
    name: 'warHullFires',
    match: m => m.isShaderMaterial && m.vertexShader.includes('attribute vec4 look; // war hull fires'),
    params: [['time', 'f']],
    vertex: () => [
      ['position', 3, 0],
      ['uv', 2, 1],
      ['look', 4, 2]
    ],
    code: fires
  })
);
