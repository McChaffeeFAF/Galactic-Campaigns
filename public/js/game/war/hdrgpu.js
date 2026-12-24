// Galactic War fork (GPL-3.0-or-later): the shaders of high dynamic range (hdr.js says what they are for).
import { families, simple } from '../../gpu/programs.js';
import { HDR_BRIGHT, HDR_COMBINE } from './hdr.js';

const VS = `
struct VIn { @location(0) position: vec3f, @location(1) uv: vec2f }
struct VOut { @builtin(position) pos: vec4f, @location(0) vUv: vec2f }
@vertex fn vs(i: VIn) -> VOut { var o: VOut; o.vUv = i.uv; o.pos = glDepth(vec4f(i.position.xy, 0.0, 1.0)); return o; }`;
const vertex = () => [
  ['position', 3, 0],
  ['uv', 2, 1]
];

families.push(
  simple({
    name: 'hdrBright',
    vertex,
    match: m => m.isShaderMaterial && m.fragmentShader === HDR_BRIGHT,
    textures: ['map'],
    params: [
      ['glowing', 'c3'],
      ['step1', 'v2'],
      ['pale', 'f'],
      ['gain', 'f']
    ],
    code: () => `${VS}
fn part(uv: vec2f) -> vec3f {
  let c = clamp(textureSampleLevel(mapT, mapS, uv, 0.0).rgb, vec3f(0.0), vec3f(D.glowing.z));
  let m = max(c.r, max(c.g, c.b)); let s = clamp(m - D.glowing.x + D.glowing.y, 0.0, 2.0 * D.glowing.y);
  let w = max(s * s / (4.0 * D.glowing.y), m - D.glowing.x) / max(m, 0.0001);
  var p = min(c, vec3f(1.0)); let q = p * p;
  if (dot(p, vec3f(0.299, 0.587, 0.114)) <= 0.9) { p = p * q * q; }
  return p * D.pale + c * w * D.gain / (1.0 + m * 0.25);
}
@fragment fn fs(v: VOut) -> @location(0) vec4f {
  let c = part(v.vUv + D.step1 * vec2f(-1.0, -1.0)) + part(v.vUv + D.step1 * vec2f(1.0, -1.0)) + part(v.vUv + D.step1 * vec2f(-1.0, 1.0)) + part(v.vUv + D.step1);
  return vec4f(c * 0.25, 1.0);
}`
  }),
  simple({
    name: 'hdrCombine',
    vertex,
    match: m => m.isShaderMaterial && m.fragmentShader === HDR_COMBINE,
    textures: ['scene', 'glow', 'wide', 'heat'],
    params: [
      ['texel', 'v2'],
      ['shoulder', 'f'],
      ['nearBy', 'f'],
      ['farOff', 'f'],
      ['haze', 'f']
    ],
    code: () => `${VS}
const L = vec3f(0.299, 0.587, 0.114);
fn tone(x: vec3f) -> vec3f {
  let c = max(x, vec3f(0.0));
  let m = max(c.r, max(c.g, c.b));
  if (m <= D.shoulder) { return c; }
  // each colour for itself, as a screen cuts them off: a shot keeps its white-hot core
  let r = 1.0 - D.shoulder; let t = select(D.shoulder + r * (1.0 - exp((D.shoulder - c) / r)), c, c <= vec3f(D.shoulder));
  return mix(t, vec3f(1.0), 1.0 - 1.0 / (1.0 + 0.25 * max(0.0, m - 1.3)));
}
fn at(uv: vec2f) -> vec3f { return tone(textureSampleLevel(sceneT, sceneS, uv, 0.0).rgb); }
fn smoothHdr(uv: vec2f) -> vec3f {
  let tx = D.texel;
  let nw = at(uv + vec2f(-1.0, -1.0) * tx); let ne = at(uv + vec2f(1.0, -1.0) * tx);
  let sw = at(uv + vec2f(-1.0, 1.0) * tx); let se = at(uv + vec2f(1.0, 1.0) * tx);
  let m = at(uv);
  let lnw = dot(nw, L); let lne = dot(ne, L); let lsw = dot(sw, L); let lse = dot(se, L); let lm = dot(m, L);
  let lo = min(lm, min(min(lnw, lne), min(lsw, lse))); let hi = max(lm, max(max(lnw, lne), max(lsw, lse)));
  var dir = vec2f(-((lnw + lne) - (lsw + lse)), (lnw + lsw) - (lne + lse));
  let reduce = max((lnw + lne + lsw + lse) * 0.03125, 0.0078125);
  dir = clamp(dir / (min(abs(dir.x), abs(dir.y)) + reduce), vec2f(-8.0), vec2f(8.0)) * tx;
  let a = 0.5 * (at(uv + dir * (1.0 / 3.0 - 0.5)) + at(uv + dir * (2.0 / 3.0 - 0.5)));
  let b = a * 0.5 + 0.25 * (at(uv - dir * 0.5) + at(uv + dir * 0.5));
  let lb = dot(b, L);
  return select(b, a, lb < lo || lb > hi);
}
@fragment fn fs(v: VOut) -> @location(0) vec4f {
  var uv = v.vUv;
  let hz = textureSampleLevel(heatT, heatS, v.vUv, 0.0).rg - 0.5;
  if (D.haze > 0.0) { uv += hz * step(0.006, max(abs(hz.x), abs(hz.y))) * D.haze; }
  var c = smoothHdr(uv);
  let g = tone(textureSampleLevel(glowT, glowS, v.vUv, 0.0).rgb * D.nearBy);
  let far = 1.0 - exp(-textureSampleLevel(wideT, wideS, v.vUv, 0.0).rgb * D.farOff);
  c += g * (1.0 - c);
  return vec4f(c + far * (1.0 - c), 1.0);
}`
  })
);
