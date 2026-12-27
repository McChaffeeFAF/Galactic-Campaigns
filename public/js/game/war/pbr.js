// Galactic War fork (GPL-3.0-or-later): physically based light on hulls (DESIGN.md §6 decision 395), WebGPU only: warFx('metal').
//
// The textures stay as they are. How rough a place is comes from its own gloss (the bump map's alpha), and whether it is bare metal or
// paint from its gloss and colour: shiny and grey is metal, coloured or in the faction's colour is paint. What lies on the plate
// (`diffuse`) keeps the game's light; only the highlight is replaced, and hulls mirror the sky and the planet, softer where rougher.
//   sky     six views of what is round the battle, side by side as in skyreflect.js
//   soft    the same, blurred for four roughnesses, one below the other; what the hulls read (skySoft in PBR_WGSL)
import * as THREE from '../../../vendor/three/build/three.module.js';
import { families, simple } from '../../gpu/programs.js';
import { env } from '../../gpu/env.js';
import { warFx } from './fxlevel.js';
import { SKY_FACE, SKY_FACES } from '../../skyreflect.js';

const N = 48,
  ROUGH = [0.2, 0.4, 0.65, 1];
const nothing = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
nothing.needsUpdate = true;
/** What hulls mirror, shared by all their materials (model.js). */
export const hullSky = { value: nothing };

/** How much of a bare plate is metal, by its texture: 0 is all paint. */
export const METAL = { usual: 0.8, by: [] };
export const hullMetal = texture => METAL.by.find(([name]) => name.test(texture || ''))?.[1] ?? METAL.usual;

const FACES = `
fn faceDir(i: i32, f: vec2f) -> vec3f {
  let q = f * 2.0 - 1.0; var F = vec3f(0.0); var U = vec3f(0.0, 0.0, 1.0);
  switch i { case 0: { F = vec3f(1.0, 0.0, 0.0); } case 1: { F = vec3f(-1.0, 0.0, 0.0); } case 2: { F = vec3f(0.0, 1.0, 0.0); } case 3: { F = vec3f(0.0, -1.0, 0.0); }
    case 4: { F = vec3f(0.0, 0.0, 1.0); U = vec3f(0.0, 1.0, 0.0); } default: { F = vec3f(0.0, 0.0, -1.0); U = vec3f(0.0, 1.0, 0.0); } }
  return normalize(F + q.x * cross(F, U) + q.y * U);
}`;
const FACE_OF = `
fn faceOf(r: vec3f) -> vec3f {
  let a = abs(r); var i = 0.0; var F = vec3f(0.0); var U = vec3f(0.0, 0.0, 1.0);
  if (a.x >= a.y && a.x >= a.z) { i = select(1.0, 0.0, r.x > 0.0); F = vec3f(sign(r.x), 0.0, 0.0); }
  else if (a.y >= a.z) { i = select(3.0, 2.0, r.y > 0.0); F = vec3f(0.0, sign(r.y), 0.0); }
  else { i = select(5.0, 4.0, r.z > 0.0); F = vec3f(0.0, 0.0, sign(r.z)); U = vec3f(0.0, 1.0, 0.0); }
  return vec3f(clamp(vec2f(dot(r, cross(F, U)), dot(r, U)) / max(dot(r, F), 1e-4) * 0.5 + 0.5, vec2f(0.0), vec2f(1.0)), i);
}`;

/** For modelCode (gpu/programs.js). */
export const PBR_WGSL = `
@group(1) @binding(6) var skyT: texture_2d<f32>;
@group(1) @binding(7) var skyS: sampler;
${FACE_OF}
fn softRow(f: vec3f, row: f32) -> vec3f {
  let at = (f.xy * ${N - 1}.0 + 0.5) / ${N}.0;
  return textureSampleLevel(skyT, skyS, vec2f((f.z + at.x) / 6.0, (row + at.y) / 4.0), 0.0).rgb;
}
fn skySoft(r: vec3f, rough: f32) -> vec3f {
  let f = faceOf(r);
  let x = select(select(2.0 + (rough - 0.65) / 0.35, 1.0 + (rough - 0.4) / 0.25, rough < 0.65), (rough - 0.2) / 0.2, rough < 0.4);
  let k = clamp(x, 0.0, 3.0); let c = mix(softRow(f, floor(k)), softRow(f, min(floor(k) + 1.0, 3.0)), fract(k));
  return pow(c, vec3f(2.2));
}
fn ggx(n: vec3f, v: vec3f, l: vec3f, rough: f32, f0: vec3f) -> vec3f {
  let nl = dot(n, l); if (nl <= 0.0) { return vec3f(0.0); }
  let h = normalize(l + v); let nh = max(dot(n, h), 0.0); let nv = max(dot(n, v), 0.02); let vh = max(dot(v, h), 0.0);
  let a = rough * rough; let a2 = a * a; let q = nh * nh * (a2 - 1.0) + 1.0; let k = (rough + 1.0) * (rough + 1.0) / 8.0;
  let vis = 1.0 / (4.0 * (nl * (1.0 - k) + k) * (nv * (1.0 - k) + k));
  return (f0 + (1.0 - f0) * pow(1.0 - vh, 5.0)) * a2 / max(q * q, 1e-5) * vis * nl;
}
fn hullLight(plate: vec3f, albedo: vec3f, paint: f32, gloss: f32, n: vec3f, bend: f32, v: vec3f, sun: f32) -> vec3f {
  let hi = max(albedo.r, max(albedo.g, albedo.b)); let lo = min(albedo.r, min(albedo.g, albedo.b));
  let grey = 1.0 - smoothstep(0.16, 0.45, (hi - lo) / max(hi, 0.02));
  // (Remake's hulls lie between 0.2 and 0.5: this is the whole range from chalk to polished)
  let shiny = smoothstep(0.12, 0.55, gloss);
  let metal = D.shininess * smoothstep(0.0, 0.7, shiny) * grey * (1.0 - paint);
  // (a surface that bends within one point of the picture is as good as rough: no sparkle far off)
  let rough = sqrt(clamp(pow(mix(0.72, 0.28, shiny), 2.0) + min(bend, 0.3), 0.05, 1.0));
  let f0 = mix(vec3f(0.04), clamp(pow(albedo * min(D.diffuse, vec3f(1.0)), vec3f(2.2)) * 1.5, vec3f(0.04), vec3f(0.56)), metal); // (steel, however pale its paint)
  var add = ggx(n, v, P.sunDir, rough, f0) * pow(P.sunSpecular, vec3f(2.2)) * sun;
  let wide = max(rough, 0.5);
  add += ggx(n, v, P.fillDir, wide, f0) * pow(P.fillColor, vec3f(2.2)) + ggx(n, v, P.fillDir2, wide, f0) * pow(P.fillColor2, vec3f(2.2));
  let nv = max(dot(n, v), 0.0); let r = rough * vec4f(-1.0, -0.0275, -0.572, 0.022) + vec4f(1.0, 0.0425, 1.04, -0.04);
  let ab = vec2f(-1.04, 1.04) * (min(r.x * r.x, exp2(-9.28 * nv)) * r.x + r.y) + r.zw;
  add += skySoft(reflect(-v, n), rough) * (f0 * ab.x + ab.y) * 3.0;
  // (pale plates in full sun stay below white, or nothing of their plating is left; only a glint goes beyond)
  let top = max(plate.r, max(plate.g, plate.b)); let over = max(top - 0.78, 0.0);
  let held = max(plate, vec3f(0.0)) * select(1.0, (0.78 + 0.16 * (1.0 - exp(-over / 0.3))) / max(top, 0.01), over > 0.0);
  let all = pow(pow(held, vec3f(2.2)) * (1.0 - 0.22 * metal) + add * D.specular, vec3f(1.0 / 2.2));
  // (the sun's glare too: what is on the plate shows through it)
  let peak = max(all.r, max(all.g, all.b)); let glare = max(peak - 0.82, 0.0);
  return all * select(1.0, (0.82 + 0.28 * (1.0 - exp(-glare / 0.8))) / max(peak, 0.01), glare > 0.0);
}`;

const FILTER = 'war pbr filter';
families.push(
  simple({
    name: 'pbrFilter',
    vertex: () => [
      ['position', 3, 0],
      ['uv', 2, 1]
    ],
    match: m => m.isShaderMaterial && m.fragmentShader === FILTER,
    textures: ['sky'],
    code: () => `
struct VIn { @location(0) position: vec3f, @location(1) uv: vec2f }
struct VOut { @builtin(position) pos: vec4f, @location(0) vUv: vec2f }
@vertex fn vs(i: VIn) -> VOut { var o: VOut; o.vUv = i.uv; o.pos = glDepth(vec4f(i.position.xy, 0.0, 1.0)); return o; }
${FACES}${FACE_OF}
@fragment fn fs(o: VOut) -> @location(0) vec4f {
  let at = o.vUv * vec2f(6.0, 4.0); let cell = min(floor(at), vec2f(5.0, 3.0));
  let n = faceDir(i32(cell.x), (floor(fract(at) * ${N}.0)) / ${N - 1}.0); let rough = array<f32, 4>(${ROUGH.map(x => x.toFixed(2)).join(', ')})[i32(cell.y)];
  let up = select(vec3f(0.0, 0.0, 1.0), vec3f(1.0, 0.0, 0.0), abs(n.z) > 0.9); let t = normalize(cross(up, n)); let b = cross(n, t);
  let a = rough * rough; var sum = vec3f(0.0); var w = 0.0;
  for (var i = 0u; i < 256u; i++) {
    let u = (f32(i) + 0.5) / 256.0; let phi = 6.2831853 * f32(reverseBits(i)) * 2.3283064e-10;
    let c = sqrt((1.0 - u) / (1.0 + (a * a - 1.0) * u)); let s = sqrt(1.0 - c * c);
    let h = t * cos(phi) * s + b * sin(phi) * s + n * c; let l = 2.0 * dot(n, h) * h - n; let nl = dot(n, l);
    if (nl > 0.0) { let f = faceOf(l); sum += pow(textureSampleLevel(skyT, skyS, vec2f((f.z + clamp(f.x, 0.004, 0.996)) / 6.0, f.y), 0.0).rgb, vec3f(2.2)) * nl; w += nl; }
  }
  return vec4f(pow(sum / max(w, 1e-4), vec3f(1.0 / 2.2)), 1.0);
}`
  })
);

let kit = null;
function target(w, h, depthBuffer) {
  const t = new THREE.WebGLRenderTarget(w, h, { depthBuffer });
  t.texture.minFilter = t.texture.magFilter = THREE.LinearFilter;
  t.texture.generateMipmaps = false;
  t.texture.colorSpace = THREE.NoColorSpace;
  return t;
}

/** Whether hulls get it in this frame; the programs are chosen by env.hullLight (gpu/programs.js), so only between this and hullLightDone. */
export function hullLightFor(view, r, world) {
  const on = !!world && r === view.gpu && !view.comparing && !view.groundView && warFx('metal');
  if (r === view.gpu && !!r.hullLit !== on) {
    r.hullLit = on;
    if (view.drawn > 60) r.syncPipelines = r.hullSwitch = true; // (at once, or the ships would be gone for a moment)
  }
  env.hullLight = on ? PBR_WGSL : null;
  if (on) look(view, r);
}
export function hullLightDone(r) {
  env.hullLight = null;
  if (r.hullSwitch) r.syncPipelines = r.hullSwitch = false;
}

const PATIENCE = 60; // looks at a sky whose pictures don't come
const coming = scenes => {
  let found = false;
  for (const s of scenes)
    s.traverse(o => {
      for (const m of [o.material].flat()) for (const u of Object.values(m?.uniforms || {})) if (u?.value?.userData?.pending) found = true;
    });
  return found;
};

/** What is round the battle, taken a few times in its first seconds, and until its pictures are there. */
function look(view, r) {
  const at = (view.hullSky ||= { left: 6, wait: 0, looks: 0 });
  if (at.left <= 0 || performance.now() < at.wait || !view.bgScene.children.length) return;
  if (++at.looks > PATIENCE || !coming([view.bgScene, ...view.scene.children.filter(o => o.userData.behind)])) at.left--;
  at.wait = performance.now() + 1500;
  if (!kit) {
    const m = new THREE.ShaderMaterial({
      vertexShader: '',
      fragmentShader: FILTER,
      uniforms: { sky: { value: null } },
      depthTest: false,
      depthWrite: false
    });
    kit = {
      sky: target(SKY_FACE * 6, SKY_FACE, true),
      soft: target(N * 6, N * 4, false),
      eye: new THREE.PerspectiveCamera(90, 1, 1, 1e7),
      behind: new THREE.Scene(),
      flat: new THREE.Scene()
    };
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), m);
    quad.frustumCulled = false;
    m.uniforms.sky.value = kit.sky.texture;
    kit.flat.add(quad);
    kit.behind.matrixWorldAutoUpdate = false;
  }
  const { sky, soft, eye, behind, flat } = kit,
    kept = r.getRenderTarget(),
    clears = r.autoClear;
  behind.children.length = 0;
  for (const o of view.scene.children)
    if (o.userData.behind && o.visible) {
      o.updateMatrixWorld();
      behind.children.push(o); // borrowed, as hullshade.js does
    }
  r.autoClear = false;
  sky.viewport.set(0, 0, SKY_FACE * 6, SKY_FACE);
  r.setRenderTarget(sky);
  r.clear();
  SKY_FACES.forEach(([fx, fy, fz, ux, uy, uz], i) => {
    eye.position.set(0, 0, 0);
    eye.up.set(ux, uy, uz);
    eye.lookAt(fx, fy, fz);
    eye.updateMatrixWorld(true);
    sky.viewport.set(i * SKY_FACE, 0, SKY_FACE, SKY_FACE);
    r.setRenderTarget(sky);
    r.render(view.bgScene, eye);
    if (behind.children.length) r.render(behind, eye);
  });
  sky.viewport.set(0, 0, SKY_FACE * 6, SKY_FACE);
  behind.children.length = 0;
  r.setRenderTarget(soft);
  r.clear();
  r.render(flat, eye);
  r.setRenderTarget(kept);
  r.autoClear = clears;
  hullSky.value = soft.texture;
}
