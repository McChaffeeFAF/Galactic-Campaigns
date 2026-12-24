// Galactic War fork (GPL-3.0-or-later): the look of Darth Nihilus's Devour (devour.js; DESIGN.md §6 decision 253). All of it is
// drawn by the shader below, without a texture:
//
//   - arcs: small, white-hot lightning crawling over the victim's hull, more of it as the crew die;
//   - streams: black lightning with crimson edges, torn out of the hull and bending into the Ravager's bridge, with branches;
//   - wisps: the crew, cold and pale, drawn along the streams;
//   - a dark vortex at the bridge, where it all goes in; it closes on the last of them with one red pulse.
//
// Every piece is a camera-facing ribbon in one mesh (ribbons.js), so a feeding costs one draw call. Pictures only: it may use
// Math.random, and nothing in the battle reads it. render.js owns one of these and calls update once a frame.
import * as THREE from 'three';
import { Ribbons, clamp01, jagged, kink, line, rnd, shake, smooth } from './ribbons.js';

const LOOK = {
  streams: 7,
  streamSteps: 41,
  branches: 2, // to a stream
  branchSteps: 12,
  arcs: 18,
  arcSteps: 9,
  wisps: 70,
  wispSteps: 10,
  crackle: 0.065, // seconds between two shapes of a bolt
  fade: 1.3, // seconds to fade once it is over
  hull: 90, // places on the hull it can come out of
  bands: 6, // spread evenly over this many parts of its length
  drawIn: 0.5, // at the end: seconds for the streams to leave the hull,
  close: 0.4, // for the vortex to shrink,
  pulse: 0.25 // and for the last pulse
};
const [ARC, STREAM, WISP, VORTEX, SPOT] = [0, 1, 2, 3, 4];
const MOST = 16000; // vertices

const vertexShader = `
attribute vec4 look; // war devour (how devourgpu.js knows it): kind, strength, place along, a number of its own
varying vec2 vUv; varying vec4 vLook;
void main() { vUv = uv; vLook = look; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

// Colour is added; alpha takes away what is behind, which is what lets lightning be black.
const fragmentShader = `
uniform float time;
varying vec2 vUv; varying vec4 vLook;
float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
// noise that closes on itself after "around" steps of x: no seam where the angle starts again
float ringNoise(vec2 p, float around) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  float a = mod(i.x, around), b = mod(i.x + 1.0, around);
  return mix(mix(hash(vec2(a, i.y)), hash(vec2(b, i.y)), f.x), mix(hash(vec2(a, i.y + 1.0)), hash(vec2(b, i.y + 1.0)), f.x), f.y);
}
void main() {
  float kind = vLook.x, power = vLook.y, along = vLook.z, own = vLook.w, x = abs(vUv.x);
  vec3 crimson = vec3(1.0, 0.045, 0.09), blood = vec3(0.85, 0.02, 0.06), violet = vec3(0.3, 0.02, 0.3), pale = vec3(1.0, 0.86, 0.8), cold = vec3(0.7, 0.88, 1.0), c = vec3(0.0); float a = 0.0;
  if (kind < 0.5) {
    c = (crimson * exp(-x * x * 9.0) * 0.8 + pale * exp(-x * x * 130.0) * 1.5) * power;
  } else if (kind < 1.5) {
    // black, with an edge that wanders and breaks up, each side on its own
    float side = step(0.0, vUv.x) * 5.0, n = noise(vec2(along * 9.0 - time * 5.0, own * 17.0));
    float flow = 0.2 + 2.0 * n * n;
    float e0 = 0.14 + 0.2 * noise(vec2(along * 22.0 - time * 3.0, own * 31.0 + side));
    float edge = exp(-pow((x - e0) * 15.0, 2.0)) * (0.12 + smoothstep(0.25, 0.6, noise(vec2(along * 40.0 - time * 7.0, own * 9.0 + side))));
    float halo = exp(-x * 4.2) * (1.0 - x) * smoothstep(e0 - 0.04, e0 + 0.1, x);
    c = (blood * edge * 1.9 + mix(violet, blood, along) * halo * 0.6) * flow * power;
    a = (1.0 - smoothstep(e0 - 0.06, e0 + 0.02, x)) * 0.95 * min(1.0, power * 1.2);
  } else if (kind < 2.5) {
    float tail = vUv.y * vUv.y * (1.0 - smoothstep(0.85, 1.0, vUv.y));
    c = (cold * exp(-x * x * 9.0) * 0.8 + mix(cold, violet, 0.6) * exp(-x * x * 4.0) * 0.35) * tail * power * (1.0 - x);
  } else if (kind < 3.5) {
    float r = length(vUv), turn = atan(vUv.y, vUv.x) * 1.9098593, wind = 5.0 * log(r + 0.05);
    float arms = ringNoise(vec2(turn + wind + time * 2.2, r * 5.0 - time * 1.3 + own), 12.0) * 0.6
      + ringNoise(vec2(turn * 4.0 + wind * 4.0 + time * 5.0, r * 11.0 - time * 2.0), 48.0) * 0.4;
    float ring = smoothstep(0.24, 0.36, r) * (1.0 - smoothstep(0.4, 1.0, r));
    float lip = exp(-pow((r - 0.3) * 20.0, 2.0)) * 1.1;
    c = (mix(blood, violet * 0.6, clamp(r, 0.0, 1.0)) * ring * (0.15 + 3.8 * arms * arms * arms) + blood * lip) * (0.6 + 0.8 * along) * power;
    a = (1.0 - smoothstep(0.3, 0.85, r)) * 0.97 * min(1.0, power);
  } else {
    float r = length(vUv), k = max(0.0, 1.0 - r);
    c = (blood * k * k * 1.2 + pale * exp(-r * r * 40.0) * along) * power;
  }
  gl_FragColor = vec4(c, clamp(a, 0.0, 1.0));
}`;

const [_p, _q, _side, _along, _n, _m, _v] = Array.from({ length: 7 }, () => new THREE.Vector3());
const _box = new THREE.Box3(),
  _inverse = new THREE.Matrix4();

/** Places spread over a ship's hull, with the way out from each, in the ship's own space. */
function hullPlaces(u, count) {
  const out = [];
  let hull = null,
    most = 0;
  u.obj.updateWorldMatrix(true, true);
  u.obj.traverse(o => {
    const n =
      o.isMesh && !/shield|collision|glow|blast|light|window|shadow/i.test(o.name) ? o.geometry?.attributes.position?.count || 0 : 0;
    if (n > most) [hull, most] = [o, n];
  });
  if (!hull) return out;
  const at = hull.geometry.attributes.position;
  _inverse.copy(u.obj.matrixWorld).invert().multiply(hull.matrixWorld);
  _box.makeEmpty();
  const some = Array.from({ length: count * 8 }, () => {
    const p = new THREE.Vector3().fromBufferAttribute(at, (Math.random() * at.count) | 0).applyMatrix4(_inverse);
    _box.expandByPoint(p);
    return p;
  });
  // out from the ship's long axis, mostly up: where the camera looks from
  _box.getCenter(_m);
  _box.getSize(_n);
  const long = _n.x > _n.y ? 'x' : 'y';
  // the same number from each part of its length: a model has most of its corners at the stern
  const room = new Array(LOOK.bands).fill(Math.ceil(count / LOOK.bands));
  for (const p of some) {
    const band = Math.min(LOOK.bands - 1, Math.max(0, Math.floor(((p[long] - _box.min[long]) / (_n[long] || 1)) * LOOK.bands)));
    if (room[band]-- > 0) out.push({ p, out: new THREE.Vector3() });
  }
  for (const h of out) {
    h.out.subVectors(h.p, _m);
    h.out[long] *= 0.25;
    h.out.z = Math.abs(h.out.z) + _n.z * 0.3;
    h.out.normalize();
  }
  return out;
}

/** The middle of the Ravager's bridge, in the space of the mesh it is: the bone it hangs on stands at the ship's own middle. */
function mouthOf(by) {
  let mesh = null;
  by.model?.meshByName?.get?.('RAVAGER_BRIDGE')?.traverse?.(o => {
    if (o.isMesh && !mesh) mesh = o;
  });
  if (!mesh) return null;
  if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
  return { mesh, at: mesh.geometry.boundingBox.getCenter(new THREE.Vector3()) };
}

export class DevourFx extends Ribbons {
  constructor(scene) {
    super(scene, MOST, vertexShader, fragmentShader);
    this.feeds = new Map(); // victim -> its feeding
  }

  /** The crew of `u` are being devoured by `by`; level 0 to 1 is how many are gone. Level 0: it got away. */
  feed(u, by, level) {
    let f = this.feeds.get(u);
    if (!(level > 0) || !by) {
      if (f) f.over = true;
      return;
    }
    if (!f) {
      if (!u.obj?.visible || !by.obj) return;
      const hull = hullPlaces(u, LOOK.hull);
      if (hull.length < 8) return;
      this.feeds.set(u, (f = this.start(u, by, hull)));
    }
    f.want = level;
    f.over = false;
  }

  /** The last of them: everything left in the ship goes at once. */
  finish(u) {
    const f = this.feeds.get(u);
    if (!f) return;
    f.over = f.last = true;
    f.now = 1;
    f.done = 0;
    for (const w of f.wisps) if (w.at < 0) w.at = -Math.random() * 0.25;
  }

  start(u, by, hull) {
    const any = () => hull[(Math.random() * hull.length) | 0];
    const size = Math.max(40, u.visualRadius || u.hitRadius || 100);
    const streams = Array.from({ length: LOOK.streams }, (_, i) => ({
      from: any(),
      lift: rnd(0.35, 0.9),
      lean: rnd(-0.35, 0.35),
      own: Math.random(),
      from01: i / LOOK.streams, // the feeding starts with one stream and ends with all
      until: rnd(0.8, 2.2),
      age: 0,
      crackle: Math.random() * LOOK.crackle,
      jag: jagged(LOOK.streamSteps),
      path: line(LOOK.streamSteps),
      calm: line(LOOK.streamSteps), // the same way without the kinks, for the crew
      branches: Array.from({ length: LOOK.branches }, () => ({ at: 0.3, way: new THREE.Vector3(), jag: jagged(LOOK.branchSteps) }))
    }));
    return {
      u,
      by,
      hull,
      size,
      any,
      streams,
      mouth: mouthOf(by),
      arcs: Array.from({ length: LOOK.arcs }, () => ({ a: null, b: null, left: 0, of: 1, jag: jagged(LOOK.arcSteps), crackle: 0 })),
      wisps: Array.from({ length: LOOK.wisps }, () => ({
        at: -rnd(0, 1.6),
        pace: rnd(0.45, 0.8),
        s: 0,
        off: rnd(0, 6.28),
        wide: rnd(0.4, 1)
      })),
      now: 0,
      want: 0,
      over: false,
      last: false
    };
  }

  update(dt, camera) {
    this.begin(dt, camera);
    for (const [u, f] of this.feeds) {
      if (!f.by.obj || f.by.dead || (u.dead && !f.last)) f.over = true;
      f.now += f.over ? -dt / LOOK.fade : Math.min(dt * 1.2, Math.max(-dt, f.want - f.now));
      if (f.over && f.now <= 0) this.feeds.delete(u);
      else if (u.obj && f.by.obj && (u.dead || u.obj.visible)) this.draw(f, dt);
    }
    this.end();
  }

  draw(f, dt) {
    const { u, size } = f,
      hull = u.obj.matrixWorld,
      strength = f.last ? 1 : Math.min(1, f.over ? f.now * 1.6 : 0.45 + f.now),
      crowd = f.over ? 1 : 0.3 + 0.7 * f.now;
    const eater = f.by.visualRadius || size;
    if (f.mouth) _m.copy(f.mouth.at).applyMatrix4(f.mouth.mesh.matrixWorld);
    if (!f.mouth || !Number.isFinite(_m.x) || _m.distanceTo(f.by.obj.position) > eater * 1.2) _m.copy(f.by.obj.position);
    _m.z += eater * 0.04;
    // the end: the streams leave the hull, the vortex closes, one pulse
    if (f.last) f.done += dt;
    const left = f.last ? smooth(clamp01(f.done / LOOK.drawIn)) : 0,
      shut = f.last ? smooth(clamp01((f.done - LOOK.drawIn) / LOOK.close)) : 0,
      pulse = f.last ? (f.done - LOOK.drawIn - LOOK.close) / LOOK.pulse : 0;
    // small lightning over the hull
    f.arcs.forEach((a, i) => {
      if (i / f.arcs.length > crowd || (f.last && (!a.a || left >= 1))) return;
      if ((a.left -= dt) <= 0) {
        if (f.over) return (a.a = null);
        a.a = f.any();
        // to a near place, so that it follows the hull
        a.b = null;
        for (let n = 0; n < 8; n++) {
          const h = f.any();
          if (h !== a.a && (!a.b || h.p.distanceToSquared(a.a.p) < a.b.p.distanceToSquared(a.a.p))) a.b = h;
        }
        a.of = a.left = rnd(0.12, 0.45);
      }
      if ((a.crackle -= dt) <= 0) {
        a.crackle = LOOK.crackle * 0.7;
        shake(a.jag);
      }
      if (!a.a || !a.b) return;
      _p.copy(a.a.p).applyMatrix4(hull);
      _q.copy(a.b.p).applyMatrix4(hull);
      const long = _p.distanceTo(_q);
      _n.addVectors(a.a.out, a.b.out).transformDirection(hull);
      a.path ||= line(a.jag.length);
      a.path.forEach((p, k) => {
        const t = k / (a.path.length - 1),
          mid = Math.sin(Math.PI * t);
        p.lerpVectors(_p, _q, t)
          .addScaledVector(_n, size * 0.02 + mid * long * 0.22)
          .addScaledVector(a.jag[k], mid * long * 0.13);
      });
      const flicker = rnd(0.6, 1) * Math.min(1, (a.left / a.of) * 2.5);
      this.ribbon(a.path, a.path.length, t => size * 0.028 * (0.35 + Math.sin(Math.PI * t)), ARC, strength * flicker * (1 - left), 0);
    });
    // the streams, from the hull up and over into the bridge
    f.streams.forEach((s, i) => {
      if ((s.until -= dt) <= 0 && !f.over) {
        s.until = rnd(0.8, 2.2);
        s.from = f.any();
        s.lift = rnd(0.35, 0.9);
        s.lean = rnd(-0.35, 0.35);
        s.age = 0;
      }
      s.age += dt;
      s.power = Math.min(1, Math.max(0, (crowd - s.from01) * 6)) * strength * (f.over ? 1 : Math.min(1, s.until * 6, s.age * 7));
      const turn = (s.crackle -= dt) <= 0;
      if (turn) {
        s.crackle = LOOK.crackle * rnd(0.7, 1.5);
        shake(s.jag);
      }
      _p.copy(s.from.p).applyMatrix4(hull);
      _n.copy(s.from.out).transformDirection(hull);
      const long = _p.distanceTo(_m);
      _along.subVectors(_m, _p);
      _side.set(-_along.y, _along.x, 0).normalize();
      _q.copy(_p)
        .addScaledVector(_n, size * 0.7 * s.lift)
        .addScaledVector(_along, 0.35)
        .addScaledVector(_side, long * 0.18 * s.lean);
      _q.z += long * 0.16 * s.lift;
      s.path.forEach((p, k) => {
        const t = left + (1 - left) * (k / (s.path.length - 1)),
          r = 1 - t,
          // the streams wind round one another
          braid = (i / LOOK.streams) * 6.28 + this.time * 0.6 + t * 4,
          loose = Math.pow(Math.sin(Math.PI * Math.min(1, t * 1.04)), 0.7) || 0,
          sway = Math.sin(t * 9 - this.time * 5 + s.own * 6.28) * long * 0.018;
        p.set(0, 0, 0)
          .addScaledVector(_p, r * r)
          .addScaledVector(_q, 2 * r * t)
          .addScaledVector(_m, t * t);
        p.addScaledVector(_side, loose * (sway + Math.cos(braid) * long * 0.04));
        p.z += loose * (sway + Math.sin(braid) * long * 0.04);
        s.calm[k].copy(p);
        const jolt = loose * long * (1 - left);
        kink(p, s.jag, k, 5, jolt * 0.038, jolt * 0.006);
      });
      const wide = size * (0.055 + 0.04 * f.now);
      if (left >= 1) return;
      // thick and thin along the way, and to a point at both ends
      const thick = t => {
        const at = t * (s.jag.length - 1),
          a = Math.floor(at / 5) * 5,
          b = Math.min(s.jag.length - 1, a + 5);
        return 1 + 0.4 * (s.jag[a].x + (s.jag[b].x - s.jag[a].x) * ((at - a) / 5));
      };
      this.ribbon(
        s.path,
        s.path.length,
        t => wide * 1.1 * Math.pow(Math.max(0, Math.sin(Math.PI * t)), 0.6) * thick(t),
        STREAM,
        s.power,
        s.own
      );
      if (!left) this.square(_p.addScaledVector(_n, size * 0.02), size * 0.09, SPOT, s.power * rnd(0.6, 1), 0.7, 0);
      for (const b of s.branches) {
        if (turn && Math.random() < 0.35) {
          b.at = rnd(0.08, 0.75);
          b.way.set(rnd(-1, 1), rnd(-1, 1), rnd(-0.3, 1)).normalize();
          shake(b.jag);
        }
        const k = Math.floor(b.at * (s.path.length - 2)),
          reach = size * 0.3;
        _v.subVectors(s.path[k + 1], s.path[k])
          .normalize()
          .add(b.way)
          .normalize();
        b.path ||= line(b.jag.length);
        b.path.forEach((p, j) => {
          const t = j / (b.path.length - 1);
          p.copy(s.path[k])
            .addScaledVector(_v, t * reach)
            .addScaledVector(b.jag[j], t * reach * 0.13);
        });
        this.ribbon(b.path, b.path.length, t => size * 0.024 * (1.1 - t), ARC, s.power * 0.7, 0);
      }
    });
    // the crew
    f.wisps.forEach((w, i) => {
      if (i / f.wisps.length > crowd) return;
      w.at += dt * w.pace * (w.at < 0 ? 1 : 0.55 + w.at * 1.5);
      if (w.at > 1.08) {
        if (f.over && !f.last) return;
        w.at = f.over ? 2 : -rnd(0, 0.5);
        w.s = (Math.random() * f.streams.length) | 0;
        w.off = rnd(0, 6.28);
      }
      if (w.at < 0 || w.at > 1.08) return;
      const s = f.streams[w.s];
      w.path ||= line(LOOK.wispSteps);
      w.path.forEach((p, k) => {
        const t = Math.max(0, Math.min(1, w.at - (1 - k / (w.path.length - 1)) * (0.16 + 0.2 * w.at))),
          x = t * (s.path.length - 1),
          j = Math.min(s.path.length - 2, Math.floor(x)),
          round = w.off + t * 7,
          far = size * 0.2 * w.wide * Math.sin(Math.PI * smooth(t));
        p.lerpVectors(s.calm[j], s.calm[j + 1], x - j)
          .addScaledVector(this.right, Math.cos(round) * far)
          .addScaledVector(this.up, Math.sin(round) * far);
      });
      this.ribbon(
        w.path,
        w.path.length,
        t => size * 0.03 * (0.15 + t) * (1 - 0.8 * smooth(clamp01((t - 0.8) / 0.2))),
        WISP,
        strength * (1 - shut) * Math.min(1, w.at * 8) * (0.35 + 0.65 * w.wide),
        0
      );
    });
    // where it goes
    const open = f.last ? 1 : f.now;
    if (pulse < 1)
      this.square(
        _m,
        eater * (0.2 + 0.12 * open) * (1 + 0.04 * Math.sin(this.time * 7)) * (1 - 0.7 * shut),
        VORTEX,
        strength * (1 - clamp01(pulse)),
        open,
        1
      );
    if (pulse > 0 && pulse < 1) this.square(_m, eater * (0.15 + 0.6 * pulse), SPOT, 2.2 * (1 - pulse), 1, 0);
  }
}
