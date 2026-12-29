// Galactic War fork (GPL-3.0-or-later): the effects of abilities for the WebGPU renderer, which takes each effect in WGSL
// (gpu/programs.js). How they look is in abilityfxshader.js, for both renderers.
import { families, simple } from '../../gpu/programs.js';
import { RIBBON_MARK, SHELL_MARK, fitWgsl, ribbonWgsl, shellWgsl } from './abilityfxshader.js';

const ribbonCode = () => `
struct VIn { @location(0) position: vec3f, @location(1) uv: vec2f, @location(2) look: vec4f }
struct VOut { @builtin(position) pos: vec4f, @location(0) vUv: vec2f, @location(1) vLook: vec4f }
@vertex fn vs(i: VIn) -> VOut { var o: VOut; o.vUv = i.uv; o.vLook = i.look; o.pos = glDepth(P.proj * D.modelView * vec4f(i.position, 1.0)); return o; }
${ribbonWgsl()}
@fragment fn fs(v: VOut) -> @location(0) vec4f { let px = fwidth(length(v.vUv)); return ribbonLook(v.vUv, v.vLook, D.time, px); }`;

const shellCode = () => `
struct VIn { @location(0) position: vec3f, @location(1) spot: vec4f, @location(2) egg: vec4f, @location(3) turn: vec4f, @location(4) what: vec4f, @location(5) shade: vec4f, @location(6) wide: vec4f, @location(7) tall: vec4f }
struct VOut { @builtin(position) pos: vec4f, @location(0) vP: vec3f, @location(1) vAt: vec3f, @location(2) vFace: f32, @location(3) vWhat: vec4f, @location(4) vShade: vec4f }
fn about(q: vec4f, v: vec3f) -> vec3f { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
${fitWgsl()}
@vertex fn vs(i: VIn) -> VOut {
  var o: VOut;
  let p = normalize(i.position); let at = shellPlace(p, i.egg, i.wide, i.tall);
  let view = P.view * vec4f(i.spot.xyz + about(i.turn, at), 1.0);
  let away = (P.view * vec4f(about(i.turn, shellNormal(p, i.egg, i.wide, i.tall)), 0.0)).xyz;
  o.vP = i.position; o.vAt = at / i.egg.w; o.vWhat = i.what; o.vShade = i.shade;
  o.vFace = dot(normalize(away), -normalize(view.xyz));
  o.pos = glDepth(P.proj * view);
  return o;
}
${shellWgsl()}
@fragment fn fs(v: VOut) -> @location(0) vec4f { let px = length(fwidth(v.vAt)); return shellLook(normalize(v.vP), v.vAt, v.vFace, v.vWhat, v.vShade, D.time, px); }`;

families.push(
  simple({
    name: 'warAbilityRibbons',
    match: m => m.isShaderMaterial && m.vertexShader.includes(RIBBON_MARK),
    params: [['time', 'f']],
    vertex: () => [
      ['position', 3, 0],
      ['uv', 2, 1],
      ['look', 4, 2]
    ],
    code: ribbonCode
  }),
  simple({
    name: 'warAbilityShells',
    match: m => m.isShaderMaterial && m.vertexShader.includes(SHELL_MARK),
    params: [['time', 'f']],
    vertex: () => [['position', 3, 0]],
    perInstance: [
      ['spot', 4, 1],
      ['egg', 4, 2],
      ['turn', 4, 3],
      ['what', 4, 4],
      ['shade', 4, 5],
      ['wide', 4, 6],
      ['tall', 4, 7]
    ],
    code: shellCode
  })
);
