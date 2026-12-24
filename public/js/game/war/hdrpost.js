// Galactic War fork (GPL-3.0-or-later): the passes of hdr.js in place of post.js's own, for a PostFX that draws in high dynamic range.
import * as THREE from 'three';
import { HDR, HDR_BRIGHT, HDR_COMBINE } from './hdr.js';

const VERT = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const v2 = () => ({ value: new THREE.Vector2() });

export class HdrPost {
  constructor(post) {
    this.post = post;
    const make = (fragmentShader, uniforms) =>
      new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false });
    this.bright = make(HDR_BRIGHT, {
      map: { value: null },
      glowing: { value: new THREE.Vector3(HDR.from, HDR.knee, HDR.most) },
      step1: v2(),
      pale: { value: 1 },
      gain: { value: 1 }
    });
    this.mix = make(HDR_COMBINE, {
      scene: { value: null },
      glow: { value: null },
      wide: { value: null },
      heat: { value: null },
      texel: v2(),
      shoulder: { value: HDR.shoulder },
      nearBy: { value: 0 },
      farOff: { value: 0 },
      haze: { value: 0 }
    });
  }

  addTargets(targets, rt, W, H) {
    const type = THREE.HalfFloatType;
    for (const k of ['a1', 'a2']) targets[k] = rt(W >> 2, H >> 2, { type });
    for (const k of ['b1', 'b2']) targets[k] = rt(W >> 4, H >> 4, { type });
  }

  /** The glow, and the material that puts all together. */
  combine(t) {
    const { post, bright, mix } = this,
      u = mix.uniforms;
    if (post.bloom) {
      this.glowing(t.scene, t.a1, 1, HDR.near);
      this.glowing(t.a1, t.b1, 0, 1); // only what outshines white reaches far
      this.soften(t.a1, t.a2, [0.125, 0.375, 0.625, 0.875]); // (as post.js does)
      this.soften(t.b1, t.b2, [0.5, 1.5, 2.5, 4.5]);
    }
    u.scene.value = t.scene.texture;
    u.glow.value = t.a1.texture;
    u.wide.value = t.b1.texture;
    u.heat.value = t.heat.texture;
    u.texel.value.set(1 / t.scene.width, 1 / t.scene.height);
    u.nearBy.value = post.bloom ? post.strength : 0;
    u.farOff.value = post.bloom ? HDR.wide : 0;
    u.haze.value = post.heat ? 0.035 : 0;
    return mix;
  }

  /** What glows of `from`, into `to`: `pale` of what post.js lets glow, `gain` of what is brighter than white. */
  glowing(from, to, pale, gain) {
    const u = this.bright.uniforms;
    u.map.value = from.texture;
    u.step1.value.set(1 / from.width, 1 / from.height);
    u.pale.value = pale;
    u.gain.value = gain;
    this.post.pass(this.bright, to);
  }

  /** Blurs `a` by way of `b`, wider each time; an odd number of steps ends in `b`. */
  soften(a, b, steps) {
    const { mBlur } = this.post,
      from = a;
    for (const s of steps) {
      mBlur.uniforms.map.value = a.texture;
      mBlur.uniforms.offset.value.set(s / from.width, s / from.height);
      this.post.pass(mBlur, b);
      [a, b] = [b, a];
    }
  }

  dispose() {
    this.bright.dispose();
    this.mix.dispose();
  }
}
