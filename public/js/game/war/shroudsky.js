// Galactic War fork (GPL-3.0-or-later): the shroud in the sky of a battle (war/shroud.js, DESIGN.md §6 decision 265): two vast eyes in
// a cloud of dark smoke, far behind the field, watching. Scenery on the page only: the battle doesn't know of it and nothing can
// hit it. Each map has its own place for it, clear of its planets (skyspots.js). One square, drawn by the shader below.
// render.js owns one of these.
import * as THREE from 'three';
import { Ribbons, clamp01, smooth } from './ribbons.js';
import { isWarBattle } from './battlemap.js';
import { skySpot } from './skyspots.js';

const AWAY = 60000, // the camera sees 90,000 far
  SIZE = 19000,
  RAD = Math.PI / 180;

/** What this battle's sky holds: { spot, power } or null. `setup.warShroud` is set as the battle starts (galactic.js). */
export const shroudInSky = setup =>
  isWarBattle(setup) && setup.warShroud > 0 ? { spot: skySpot(setup.mapFile), power: setup.warShroud } : null;

const vertexShader = `
attribute vec4 look; // war shroud (how shroudskygpu.js knows it): -, strength, how far open its eyes are, -
varying vec2 vUv; varying vec4 vLook;
void main() { vUv = uv; vLook = look; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

const fragmentShader = `
uniform float time;
varying vec2 vUv; varying vec4 vLook;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), f.x), f.y);
}
float smoke(vec2 p) { return noise(p) * 0.5 + noise(p * 2.1 + 5.3) * 0.28 + noise(p * 4.3 + 1.7) * 0.15 + noise(p * 8.9 + 8.1) * 0.07; }
void main() {
  vec2 p = vUv; float r = length(p), power = vLook.y, open = vLook.z;
  if (r >= 1.0) discard;
  // the smoke, rolling slowly
  vec2 drift = vec2(time * 0.017, -time * 0.011);
  vec2 q = p + 0.3 * (vec2(smoke(p * 1.8 + drift), smoke(p * 1.8 - drift + 9.0)) - 0.5);
  float n = smoke(q * 3.4 + drift * 1.6);
  float d = (1.0 - smoothstep(0.2, 0.95, length(q * vec2(0.95, 1.15)) + (n - 0.5) * 0.9)) * (1.0 - smoothstep(0.8, 1.0, r));
  vec3 c = mix(vec3(0.006, 0.008, 0.012), vec3(0.1, 0.115, 0.095), smoothstep(0.42, 0.75, n) * (1.15 - d)) * d;
  float a = 0.9 * d;
  // the eyes: slanting down to the middle, and the light in them turning slowly after what it watches
  vec2 e = vec2(abs(p.x) - 0.215, p.y - 0.06);
  e = vec2(0.975 * e.x + 0.222 * e.y, -0.222 * e.x + 0.975 * e.y) / 0.135;
  float lid = 0.4 * max(0.0, 1.0 - e.x * e.x) * open, soft = 0.035 + fwidth(e.y);
  float eye = smoothstep(-soft, soft, lid - abs(e.y)) * step(abs(e.x), 1.0) * step(0.01, open);
  vec2 g = vec2(e.x - 0.16 * sin(time * 0.11) * sign(p.x), e.y - 0.05 * sin(time * 0.17));
  float light = exp(-dot(g, g) * 7.0), star = exp(-abs(g.x) * 26.0) + exp(-abs(g.y) * 30.0) * exp(-abs(g.x) * 2.5);
  float socket = exp(-dot(e * vec2(0.7, 1.1), e * vec2(0.7, 1.1)) * 1.1);
  c *= 1.0 - 0.85 * socket; a = max(a, 0.92 * socket * d);
  c += vec3(0.55, 0.68, 0.82) * exp(-dot(e * vec2(0.8, 1.9), e * vec2(0.8, 1.9)) * 1.6) * 0.2 * open;
  c = mix(c, vec3(0.42, 0.52, 0.62) * (0.45 + 0.9 * light) + vec3(0.95, 1.0, 1.05) * star * 0.8, eye);
  gl_FragColor = vec4(max(c, vec3(0.0)) * power, clamp(a, 0.0, 1.0) * power);
}`;

export class ShroudSky extends Ribbons {
  constructor(scene, { spot: [around, up], power }) {
    super(scene, 4, vertexShader, fragmentShader);
    this.mesh.renderOrder = -50; // behind every effect of the battle
    this.at = new THREE.Vector3(
      Math.cos(around * RAD) * Math.cos(up * RAD),
      Math.sin(around * RAD) * Math.cos(up * RAD),
      Math.sin(up * RAD)
    ).multiplyScalar(AWAY);
    this.power = power;
  }
  update(dt, camera) {
    this.begin(dt, camera);
    const t = this.time % 13, // a slow blink now and then
      open = 1 - smooth(clamp01(1 - Math.abs(t - 12.4) / 0.28));
    // it comes out of the dark over the battle's first seconds
    this.square(this.at, SIZE, 0, this.power * smooth(clamp01(this.time / 6)), open, 0);
    this.end();
  }
}
