// Galactic War fork (GPL-3.0-or-later): what the scene's own depth tells about its light (DESIGN.md §6 decision 286), WebGPU only.
//
// Between a frame's hulls and its lights the renderer (gpu/renderer.js softSplit) has the depth of every hull, and a picture of the
// hulls, the planet and the sky without the lights (the planet is drawn with the sky, see drawBehind). From the two, at half size:
//   contact      hollows, trenches and the foot of a tower get less light than an open plate
//   reflections  a hull's edges and slopes catch the colour of the planet and sky round it
//   haze         what is far away sinks a little into that colour
// Lights, shots and glows are drawn afterwards and stay as bright as they are.
import * as THREE from 'three';
import { warFx } from './fxlevel.js';

const FULL = `
@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  return vec4f(p * 2.0 - 1.0, 0.0, 1.0);
}`;
const UNIFORMS = `
struct U { size: vec2f, half: vec2f, lens: vec2f, near: f32, far: f32, contact: f32, shine: f32, haze: f32, spare: f32 }
@group(0) @binding(0) var<uniform> u: U;
fn away(d: f32) -> f32 { return u.near * u.far / (u.far - d * (u.far - u.near)); }
fn place(px: vec2f, z: f32) -> vec3f { let n = px / u.size * vec2f(2.0, -2.0) + vec2f(-1.0, 1.0); return vec3f(n / u.lens * z, -z); }`;

// what is all round, small and soft
const SKY = `${FULL}
@group(0) @binding(0) var t: texture_2d<f32>; @group(0) @binding(1) var s: sampler;
@fragment fn fs(@builtin(position) p: vec4f) -> @location(0) vec4f {
  let size = SIZE; var c = vec3f(0.0);
  for (var i = 0; i < 16; i++) {
    let o = vec2f(f32(i % 4), f32(i / 4)) / 3.0 - 0.5;
    c += min(textureSampleLevel(t, s, (p.xy + o * REACH) / size, 0.0).rgb, vec3f(1.2));
  }
  return vec4f(c / 16.0, 1.0);
}`;

// how open each place is to the light (x), how far away (y) and which way it faces (zw)
const OPEN = `${FULL}${UNIFORMS}
@group(0) @binding(1) var dT: texture_2d<f32>;
fn at(px: vec2f) -> vec3f { let c = clamp(vec2i(px), vec2i(0), vec2i(u.size) - 1); return place(vec2f(c) + 0.5, away(textureLoad(dT, c, 0).r)); }
@fragment fn fs(@builtin(position) p: vec4f) -> @location(0) vec4f {
  let px = floor(p.xy) * 2.0 + 0.5; let raw = textureLoad(dT, vec2i(px), 0).r;
  if (raw >= 0.99999) { return vec4f(1.0, 60000.0, 0.0, 0.0); }
  let c = at(px);
  let r = at(px + vec2f(1.0, 0.0)) - c; let l = c - at(px - vec2f(1.0, 0.0)); let d = at(px + vec2f(0.0, 1.0)) - c; let t = c - at(px - vec2f(0.0, 1.0));
  var n = normalize(cross(select(d, t, abs(t.z) < abs(d.z)), select(r, l, abs(l.z) < abs(r.z))));
  if (dot(n, c) > 0.0) { n = -n; }
  let z = -c.z; let reach = clamp(z * 0.013, 5.0, 25.0); let far = reach / z * u.lens.y * u.size.y * 0.5;
  // far ships are too small for it: their whole hull would only go dark
  let keep = 1.0 - smoothstep(2500.0, 6000.0, z); if (keep <= 0.0) { return vec4f(1.0, z, n.xy); }
  // a turn of its own for each of 4 by 4 pixels, which the blur then evens out
  let q = vec2i(p.xy) % 4; let turn = f32((q.x * 4 + q.y * 7 + ((q.x ^ q.y) & 1) * 5) % 16) / 16.0;
  var shut = 0.0;
  for (var i = 0; i < 12; i++) {
    let k = (f32(i) + 0.5 + turn * 0.5) / 12.5; let a = f32(i) * 2.399963 + turn * 6.2832;
    let v = at(px + vec2f(cos(a), sin(a)) * max(k * far, 1.5)) - c; let vv = dot(v, v);
    shut += max(0.0, dot(v, n) - 0.001 * z) / (sqrt(vv) + 0.02 * reach) * max(0.0, 1.0 - vv / (reach * reach));
  }
  return vec4f(mix(1.0, max(0.5, 1.0 - shut / 12.0 * 4.2), keep), z, n.xy);
}`;

const EVEN = `${FULL}
@group(0) @binding(0) var t: texture_2d<f32>;
@fragment fn fs(@builtin(position) p: vec4f) -> @location(0) vec4f {
  let c = vec2i(p.xy); let m = textureLoad(t, c, 0); let top = vec2i(textureDimensions(t)) - 1;
  if (m.y > 59000.0) { return m; }
  var s = 0.0; var w = 0.0; var n = vec2f(0.0);
  for (var y = -2; y < 2; y++) { for (var x = -2; x < 2; x++) {
    let q = textureLoad(t, clamp(c + vec2i(x, y), vec2i(0), top), 0); let k = max(0.0, 1.0 - abs(q.y - m.y) / (m.y * 0.007 + 2.0)) + 0.0001;
    s += q.x * k; n += q.zw * k; w += k;
  } }
  return vec4f(s / w, m.y, n / w);
}`;

// The picture gets rgb added and is multiplied by a.
const LAY = `${FULL}${UNIFORMS}
@group(0) @binding(1) var dT: texture_2d<f32>; @group(0) @binding(2) var oT: texture_2d<f32>;
@group(0) @binding(3) var skyT: texture_2d<f32>; @group(0) @binding(4) var skyS: sampler;
@fragment fn fs(@builtin(position) p: vec4f) -> @location(0) vec4f {
  let raw = textureLoad(dT, vec2i(p.xy), 0).r;
  if (raw >= 0.99999) { discard; }
  let z = away(raw); let h = p.xy * 0.5 - 0.5; let b = vec2i(floor(h)); let f = fract(h); let top = vec2i(u.half) - 1;
  var s = vec3f(0.0); var w = 0.0;
  for (var i = 0; i < 4; i++) {
    let o = vec2i(i & 1, i >> 1u); let q = textureLoad(oT, clamp(b + o, vec2i(0), top), 0); let e = mix(1.0 - f, f, vec2f(o));
    let k = (e.x * e.y + 0.001) * (max(0.0, 1.0 - abs(q.y - z) / (z * 0.01 + 2.0)) + 0.0002);
    s += q.xzw * k; w += k;
  }
  s /= w;
  let n = vec3f(s.yz, sqrt(max(0.0, 1.0 - dot(s.yz, s.yz)))); let v = normalize(-place(p.xy, z)); let uv = p.xy / u.size;
  let open = mix(1.0, s.x, u.contact);
  let edge = pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 2.2); let r = reflect(-v, n);
  let round = textureSampleLevel(skyT, skyS, uv + n.xy * vec2f(0.2, -0.2), 0.0).rgb;
  let seen = textureSampleLevel(skyT, skyS, uv + r.xy * vec2f(0.32, -0.32), 0.0).rgb;
  let fog = u.haze * (1.0 - exp(-max(0.0, z - 2600.0) / 9000.0));
  let shine = min((round * 0.05 + seen * edge * 0.9) * u.shine * open, vec3f(0.14)); // (less than war/hdr.js lets glow, on the whitest hull)
  return vec4f(shine * (1.0 - fog) + round * fog, open * (1.0 - fog));
}`;

const SKY_SIZE = [48, 27];

/** How strong each is. */
export const HULL_SHADE = { contact: 0.6, shine: 1.1, haze: 0.35 };

/** The renderer's own, set for this frame, or null when nothing of it is wanted. */
export function hullShadeFor(renderer, offscreen) {
  const s = (renderer.hullShade ||= new HullShade());
  s.contact = warFx('contact') ? HULL_SHADE.contact : 0;
  s.shine = warFx('reflections') && !warFx('metal') ? HULL_SHADE.shine : 0; // (pbr.js's hulls mirror what is there)
  s.haze = warFx('haze') ? HULL_SHADE.haze : 0;
  return offscreen && !renderer.comparing && s.wanted ? s : null;
}

export class HullShade {
  constructor() {
    this.contact = 0;
    this.shine = 0;
    this.haze = 0;
    this.behind = new THREE.Scene(); // borrows the scenery below the battle for one pass: no child is ever added
    this.behind.matrixWorldAutoUpdate = false;
  }

  /** The planet and all else below the battle goes to the sky: first and without its depth, so nothing here touches it. */
  drawBehind(r, scene, camera) {
    const list = this.behind.children;
    list.length = 0;
    for (const o of scene.children)
      if (o.userData.behind && o.visible) {
        o.updateMatrixWorld();
        list.push(o);
      }
    if (!list.length) return;
    r.render(this.behind, camera);
    r.clearDepth();
  }

  hideBehind() {
    for (const o of this.behind.children) o.visible = false;
  }

  showBehind() {
    for (const o of this.behind.children) o.visible = true;
    this.behind.children.length = 0;
  }

  get wanted() {
    return this.contact > 0 || this.shine > 0 || this.haze > 0;
  }

  /** The renderer's half of it: `T` the target being drawn (resolved, without its lights), `depth` { view, gen } of its hulls. */
  draw(gpu, T, depth, camera) {
    const d = gpu.device;
    if (this.device !== d) this.make(d);
    if (!this.at || this.at.w !== T.w || this.at.h !== T.h || this.at.gen !== depth.gen || this.at.color !== T.color)
      this.size(gpu, T, depth);
    const e = camera.projectionMatrix.elements,
      { at } = this;
    this.values.set([T.w, T.h, at.hw, at.hh, e[0], e[5], camera.near, camera.far, this.contact, this.shine, this.haze, 0]);
    d.queue.writeBuffer(this.uniforms, 0, this.values);
    const pass = (view, pipe, group) => {
      const p = gpu.encoder.beginRenderPass({ colorAttachments: [{ view, loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] }] });
      p.setPipeline(pipe);
      p.setBindGroup(0, group);
      p.draw(3);
      p.end();
    };
    pass(at.skyA, this.skySmall, at.gSkyA);
    pass(at.skyB, this.skySoft, at.gSkyB);
    pass(at.openA, this.open, at.gOpen);
    pass(at.openB, this.even, at.gEven);
  }

  /** Into the pass that carries on with the lights. */
  lay(pass, T) {
    const key = T.format + T.samples;
    let pipe = this.lays.get(key);
    if (!pipe)
      this.lays.set(
        key,
        (pipe = this.device.createRenderPipeline({
          layout: 'auto',
          vertex: { module: this.layModule, entryPoint: 'vs' },
          fragment: {
            module: this.layModule,
            entryPoint: 'fs',
            targets: [
              {
                format: T.format,
                blend: { color: { srcFactor: 'one', dstFactor: 'src-alpha' }, alpha: { srcFactor: 'zero', dstFactor: 'one' } }
              }
            ]
          },
          primitive: { topology: 'triangle-list' },
          depthStencil: { format: T.depthFormat, depthWriteEnabled: false, depthCompare: 'always' },
          multisample: { count: T.samples }
        }))
      );
    if (this.at.layPipe !== pipe) {
      this.at.layPipe = pipe;
      this.at.gLay = this.group(pipe, [{ buffer: this.uniforms }, this.at.depth, this.at.openB, this.at.skyB, this.smooth]);
    }
    pass.setPipeline(pipe);
    pass.setBindGroup(0, this.at.gLay);
    pass.draw(3);
  }

  make(d) {
    this.device = d;
    this.at = null;
    this.lays = new Map();
    this.values = new Float32Array(12);
    this.uniforms = d.createBuffer({ size: 48, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.smooth = d.createSampler({ magFilter: 'linear', minFilter: 'linear' });
    const pipe = code => {
      const module = d.createShaderModule({ code });
      return d.createRenderPipeline({
        layout: 'auto',
        vertex: { module, entryPoint: 'vs' },
        fragment: { module, entryPoint: 'fs', targets: [{ format: 'rgba16float' }] },
        primitive: { topology: 'triangle-list' }
      });
    };
    const small = `vec2f(${SKY_SIZE.map(x => x + '.0').join(', ')})`;
    this.skySmall = pipe(SKY.replace('SIZE', small).replace('REACH', '1.5'));
    this.skySoft = pipe(SKY.replace('SIZE', small).replace('REACH', '9.0'));
    this.open = pipe(OPEN);
    this.even = pipe(EVEN);
    this.layModule = d.createShaderModule({ code: LAY });
  }

  group(pipe, resources) {
    return this.device.createBindGroup({
      layout: pipe.getBindGroupLayout(0),
      entries: resources.map((resource, binding) => ({ binding, resource }))
    });
  }

  size(gpu, T, depth) {
    gpu.later(...(this.at?.textures || []));
    const hw = Math.ceil(T.w / 2),
      hh = Math.ceil(T.h / 2),
      textures = [],
      make = (w, h) => {
        const t = this.device.createTexture({
          size: [w, h],
          format: 'rgba16float',
          usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING
        });
        textures.push(t);
        return t.createView();
      };
    const at = (this.at = { w: T.w, h: T.h, hw, hh, gen: depth.gen, color: T.color, depth: depth.view, textures });
    at.skyA = make(...SKY_SIZE);
    at.skyB = make(...SKY_SIZE);
    at.openA = make(hw, hh);
    at.openB = make(hw, hh);
    at.gSkyA = this.group(this.skySmall, [T.resolve || T.colorView, this.smooth]);
    at.gSkyB = this.group(this.skySoft, [at.skyA, this.smooth]);
    at.gOpen = this.group(this.open, [{ buffer: this.uniforms }, depth.view]);
    at.gEven = this.group(this.even, [at.openA]);
  }

  dispose() {
    for (const t of this.at?.textures || []) t.destroy();
    this.uniforms?.destroy();
    this.device = this.at = null;
  }
}
