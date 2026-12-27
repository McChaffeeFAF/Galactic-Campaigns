// Galactic War fork (GPL-3.0-or-later): what battle does to a ship's hull (DESIGN.md §6 decision 286). Where fire tells, a molten
// scar cools to a black scorch that stays; a hard point lost leaves a greater wound that goes on burning inside; and badly hurt ships
// vent fire from the worst of them.
//
// A scar is a piece of the ship's own hull (hullcut.js), cut out once and drawn again just over itself by the shader below, which
// knows each point's place round the middle of the scar and when it was made, so nothing is sent while it cools. All scars of a ship
// are one mesh, that stands where the ship does. Pictures only: it may use Math.random, and nothing in the battle reads it.
// render.js owns one of these, tells it of each hit on a hull, and it sees for itself which hard points are gone, so a battle fought
// elsewhere shows them too.
import * as THREE from 'three';
import { lighting } from '../../model.js';
import { Hull, MOST } from './hullcut.js';
import { HullFires, hotNoise } from './hullfires.js';
import { vongShip } from './vongshots.js';
import { shownTurn } from './shownpose.js';

export const SCARS = {
  ship: 12, // on one ship
  all: 250,
  need: 0.008, // of all its hull and parts, lost since its last scar, to leave the next
  wait: 0.12, // seconds between two looks at one ship
  look: 0.25, // seconds in which every ship's hard points are looked at once
  smallest: 24, // radius of the smallest ship that shows any: a corvette does, fighters don't
  read: 0.6, // ms a frame for reading a hull never seen before
  vents: [0.5, 0.35, 0.2], // under these parts of its health a ship vents from one wound, two, three
  mended: 0.25, // of its health back, and a hard point's wound burns no more
  fade: 2.5, // seconds in which a scar makes way for a newer one
  catch: 1.5, // seconds in which a fire takes hold, or goes out
  creep: 1.2 // how fast a fire follows its wound where that has moved, a second
};
const [SHOT, WOUND] = [0, 1];
const NEVER = 1e9;

const vertexShader = `
attribute vec3 place; attribute vec4 look; // war hull scars (how hullscarsgpu.js knows it): when it was made, a number of its own, kind, when it goes
varying vec3 vPlace; varying vec4 vLook; varying vec3 vView; varying vec3 vInto;
void main() {
  vPlace = place; vLook = look;
  vec4 p = modelViewMatrix * vec4(position, 1.0);
  vView = p.xyz;
  vInto = p.xyz * mat3(modelViewMatrix); // the way the eye looks, in the ship's own space
  p.xyz *= 0.9994; // towards the eye, where it covers the very same of the picture, just over the hull
  gl_Position = projectionMatrix * p;
}`;

const fragmentShader = `
uniform float time; uniform float seen; uniform float flesh; uniform vec3 sunDir; uniform vec3 sunColor;
varying vec3 vPlace; varying vec4 vLook; varying vec3 vView; varying vec3 vInto;
${hotNoise}
float hsSquare(float x) { return x * x; }
void main() {
  float far = length(vPlace), wide = fwidth(far); // how much of it one point of the picture covers
  vec3 dx = dFdx(vView), dy = dFdy(vView); float whole = length(dx) / max(length(dFdx(vPlace)), 0.00001);
  if (far >= 1.0) discard;
  float age = max(time - vLook.x, 0.0), own = vLook.y, wound = vLook.z, stays = clamp((vLook.w - time) / ${SCARS.fade.toFixed(1)}, 0.0, 1.0) * seen;
  vec3 seed = vec3(own * 37.0, own * 91.0, own * 17.0);
  float broad = hsNoise(vPlace * 2.6 + seed), fine = hsNoise(vPlace * 7.0 + seed.zxy), grit = hsNoise(vPlace * 19.0 + seed.yzx), dust = hsNoise(vPlace * 47.0 + seed.zyx);
  float arms = hsNoise(vPlace / max(far, 0.001) * 3.1 + seed.yxz); // soot is thrown outwards in streaks
  float d = far + (broad - 0.5) * 0.52 + (fine - 0.5) * 0.3 + (grit - 0.5) * 0.14 + (dust - 0.5) * 0.06;
  float rim = 1.0 - smoothstep(0.78, 1.0, far);
  // three rings: a pit melted or torn out, plate burnt black with a hard edge, and thin soot over the plate round that
  float hole = mix(0.2, 0.36, wound), pit = 1.0 - smoothstep(hole - 0.03, hole + 0.03 + wide, d);
  float burnt = 1.0 - smoothstep(hole + 0.16, hole + 0.27 + wide, d + (dust - 0.5) * 0.12);
  float soot = (1.0 - smoothstep(0.25, 0.95, far + (arms - 0.5) * 0.5 + (broad - 0.5) * 0.25 + (fine - 0.5) * 0.3 + (grit - 0.5) * 0.16)) * rim;
  float cover = 1.0 - (1.0 - soot * (0.5 + 0.35 * grit)) * (1.0 - burnt * rim * (0.62 + 0.3 * grit)) * (1.0 - pit * 0.85);
  // the lip thrown up round the pit catches the sun, by how the ground there leans
  vec3 n = normalize(cross(dx, dy)); if (dot(n, vView) > 0.0) n = -n;
  vec3 rx = cross(dy, n), ry = cross(n, dx); float det = dot(dx, rx);
  float ground = (exp(-hsSquare((d - hole - 0.07) * 13.0)) * (0.5 + 0.7 * grit) - pit * 0.9 + burnt * 0.25 * dust) * 0.085 * whole;
  vec3 lean = (dFdx(ground) * rx + dFdy(ground) * ry) * sign(det), bent = normalize(abs(det) * n - lean + n * 0.000001);
  vec3 sunny = normalize((viewMatrix * vec4(sunDir, 0.0)).xyz);
  float sun = dot(bent, sunny) - max(dot(n, sunny), 0.0), detail = 1.0 - smoothstep(0.03, 0.12, wide);
  vec3 metal = sunColor * vec3(0.5, 0.46, 0.43) * clamp(sun, 0.0, 1.0) * burnt * (1.0 - pit * 0.7) * rim * detail;
  cover = max(cover, clamp(-sun, 0.0, 1.0) * burnt * detail * 0.9);
  if (flesh > 0.5) {
    // living coral: skin torn open over wet dark meat, that bleeds, glows dully from within, and clots from its edge inwards
    vec3 dir = vPlace / max(far, 0.35);
    float strand = 1.0 - abs(2.0 * hsNoise(dir * 1.9 + vPlace * 3.4 + (broad - 0.5) * 2.2 + seed.zxy) - 1.0), knot = 1.0 - abs(2.0 * fine - 1.0);
    float torn = far + (broad - 0.5) * 0.75 + (strand - 0.6) * 0.3 + (fine - 0.5) * 0.22 + (grit - 0.5) * 0.1;
    float open = mix(0.46, 0.58, wound), gape = 1.0 - smoothstep(open - 0.05, open + 0.03 + wide, torn), flap = exp(-hsSquare((torn - open - 0.06) * 11.0));
    float clot = smoothstep(0.0, 1.0, (age - 2.0 + (torn / open - 0.6) * 5.0 + (broad - 0.5) * 7.0) / 14.0), wet = 1.0 - 0.86 * clot;
    float bled = (1.0 - smoothstep(0.3, 0.98, far + (arms - 0.5) * 0.55 + (fine - 0.5) * 0.35 + (broad - 0.5) * 0.4)) * rim;
    float dry = smoothstep(0.74, 0.95, knot) * clot; // where the scab has cracked
    float rise = (flap * (0.7 + 0.6 * strand) + gape * (0.5 * knot + 0.35 * grit - 1.0) + clot * (gape * (0.5 * broad + 0.35 * dust + 1.0 - 1.1 * dry) + 0.6 * flap)) * 0.11 * whole;
    vec3 slope = (dFdx(rise) * rx + dFdy(rise) * ry) * sign(det), skin = normalize(abs(det) * n - slope + n * 0.000001), eye = normalize(-vView);
    float day = max(dot(skin, sunny), 0.0), gleam = max(dot(skin, normalize(sunny + eye)), 0.0), edge = 1.0 - max(dot(skin, eye), 0.0);
    vec3 meat = mix(vec3(0.045, 0.005, 0.009), vec3(0.29, 0.024, 0.032), clamp(strand * 0.75 + knot * 0.45 - 0.25, 0.0, 1.0));
    meat = mix(meat, vec3(0.27, 0.06, 0.052), flap * 0.6);
    meat = mix(meat, mix(vec3(0.022, 0.009, 0.009), vec3(0.3, 0.115, 0.08), clamp(grit * 0.6 + dust * 0.35 + 0.35 * flap - 0.2, 0.0, 1.0)), clot);
    meat *= (1.0 - 0.8 * dry * gape) * (1.0 - 0.5 * clot * flap);
    vec3 body = meat * (sunColor * day * 0.75 + vec3(0.3, 0.27, 0.27));
    body += (sunColor * (pow(gleam, 46.0) * 0.5 + pow(gleam, 9.0) * 0.05) + vec3(0.11, 0.07, 0.08) * edge * edge * edge) * wet * detail * (0.4 + 0.6 * strand);
    // the magma that is its blood: deep in the wound between the strands, and last in the cracks of the scab
    float ooze = exp(-age / mix(6.0, 8.0, wound)), beat = 0.8 + 0.2 * sin(time * (1.1 + 0.5 * own) + own * 40.0);
    float seep = smoothstep(0.35, 0.95, 1.0 - torn / open + (0.6 - strand) * 0.7 + (fine - 0.5) * 0.5) * ooze * beat;
    float split = smoothstep(0.8, 0.98, knot) * gape * (0.05 + 0.3 * ooze) * beat;
    vec3 magma = mix(vec3(0.27, 0.036, 0.008), vec3(0.78, 0.235, 0.035), smoothstep(0.3, 1.0, seep)) * (seep * 0.8 + split);
    float whole2 = 1.0 - (1.0 - clamp(gape + flap * 0.8 * rim, 0.0, 1.0) * 0.97) * (1.0 - bled * (0.5 + 0.35 * fine));
    vec3 stain = mix(vec3(0.07, 0.007, 0.01), vec3(0.016, 0.009, 0.008), clot) * (0.35 + 0.65 * max(dot(n, sunny), 0.0));
    float inner = clamp(gape + flap * 0.8, 0.0, 1.0);
    gl_FragColor = vec4((mix(stain, body, inner) * whole2 + magma * rim + vec3(0.3, 0.05, 0.012) * exp(-far * far * 7.0) * ooze * 0.16 * rim) * stays, whole2 * stays);
    return;
  }
  // heat: white in the middle, gone first at the edge; a crust closes over it and glows on in its cracks
  float cool = 0.66 * exp(-age / mix(5.0, 7.0, wound)) + 0.34 * exp(-age / mix(15.0, 20.0, wound));
  float crack = 1.0 - abs(2.0 * fine - 1.0), vein = smoothstep(0.66, 0.97, crack * 0.82 + 0.22 * grit), crust = smoothstep(0.6, 11.0, age);
  float heat = (1.22 - d * mix(2.3, 1.75, wound)) * cool * (1.0 - crust * 0.62 * (1.0 - vein));
  float breath = 0.55 + 0.45 * sin(time * (0.7 + own) + own * 40.0 + broad * 9.0);
  heat = max(heat, vein * pit * breath * 0.24);
  if (wound > 0.5) {
    // what still burns within the hull, seen through the hole: farther back than its edge, behind the ribs of the decks
    vec3 deep = vPlace + normalize(vInto) * 0.45;
    float fire = hsNoise(deep * 4.0 + seed + vec3(0.0, time * 0.6, time * 0.4)) * 0.65 + hsNoise(deep * 9.0 - seed + vec3(time * 0.9, 0.0, 0.0)) * 0.35;
    float ribs = smoothstep(0.1, 0.22, abs(fract(deep.z * 3.6 + own) - 0.5)) * smoothstep(0.05, 0.12, abs(fract((deep.x + deep.y) * 2.1 + own * 7.0) - 0.5));
    float within = smoothstep(0.34, 0.8, fire) * mix(0.25, 1.0, ribs) * (0.3 + 0.36 * exp(-age / 25.0));
    float lip = exp(-hsSquare((d - hole) * 22.0)) * (0.16 + 0.5 * exp(-age / 11.0)) * (0.4 + 0.9 * fine);
    heat = mix(max(heat, lip), max(heat * (1.0 - crust), max(within, lip)), pit);
  }
  vec3 hot = hsHot(heat) * (1.0 + 0.35 * smoothstep(0.6, 1.0, heat));
  vec3 lit = vec3(1.0, 0.26, 0.04) * exp(-far * far * 5.0) * rim * (0.45 * cool * cool + 0.06 * wound * breath);
  float melt = smoothstep(0.1, 0.4, heat);
  gl_FragColor = vec4((hot + lit + metal * (1.0 - melt)) * stays, max(cover, melt * 0.92) * stays);
}`;

const _p = new THREE.Vector3(),
  _q = new THREE.Quaternion(),
  _size = new THREE.Vector3(),
  _w = { x: 0, y: 0, z: 0 },
  _seen = new THREE.Frustum(),
  _view = new THREE.Matrix4(),
  _ball = new THREE.Sphere();

const blending = {
  transparent: true,
  depthWrite: false,
  blending: THREE.CustomBlending,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.OneMinusSrcAlphaFactor,
  blendSrcAlpha: THREE.ZeroFactor,
  blendDstAlpha: THREE.OneFactor
};

/** All that a ship has: its hull and the parts that can be lost. */
function healthOf(u) {
  let now = Math.max(0, u.health),
    most = u.maxHealth || 1;
  for (const h of u.hardpoints || [])
    if (h.destroyable) {
      now += Math.max(0, h.health);
      most += h.maxHealth;
    }
  return now / most;
}
const gone = h => h.destroyable && (!h.alive || h.crippled);

export class HullScars {
  constructor(scene) {
    this.scene = scene;
    this.time = 1;
    this.hulls = new WeakMap(); // a type of ship -> its Hull
    this.ships = new Map(); // a ship -> its scars
    this.given = []; // scars that go on with the wreck of their ship
    this.queue = []; // scars to be cut, one a frame
    this.count = 0;
    this.turn = 0;
    this.known = new WeakMap(); // a ship -> { health, look, lost: its hard points already seen gone }
    this.position = null; // (one cut's room, made at the first)
    this.fires = null; // (made at the first that burns)
    this.material = new THREE.ShaderMaterial({
      uniforms: { time: { value: 0 }, seen: { value: 1 }, flesh: { value: 0 }, sunDir: lighting.sunDir, sunColor: lighting.sunColor },
      vertexShader,
      fragmentShader,
      ...blending
    });
  }

  /** Whether a ship shows scars at all. */
  scarred(u) {
    return !!u && !u.dead && !u.isSquad && !!u.obj && !!u.model && u.visualRadius >= SCARS.smallest;
  }

  of(u) {
    let k = this.known.get(u);
    if (!k) this.known.set(u, (k = { health: healthOf(u), look: 0, lost: null }));
    return k;
  }

  /** A shot has hit the hull of `u` at a place. */
  hit(u, x, y, z) {
    if (!this.scarred(u) || !u.obj.visible) return;
    const k = this.of(u);
    if (this.time < k.look) return;
    k.look = this.time + SCARS.wait;
    const now = healthOf(u),
      lost = (k.health = Math.max(k.health, now)) - now;
    if (lost < SCARS.need) return;
    k.health = now;
    this.ask(u, x, y, z, 1.15 * Math.sqrt(u.visualRadius) * Math.min(1.5, 0.75 + (lost / SCARS.need) * 0.2), SHOT);
  }

  /** Has a scar cut at a place in the battle, when its turn comes; `r`: how far it reaches; `part`: the hard point lost there. */
  ask(u, x, y, z, r, kind, age = 0, part = null) {
    if (this.queue.length >= 40)
      this.queue.splice(
        Math.max(
          0,
          this.queue.findIndex(q => q.kind === SHOT)
        ),
        1
      );
    if (vongShip(u)) r *= 1.5; // (flesh tears wider than plate)
    const o = u.obj,
      s = o.scale.x || 1;
    _p.set(x, y, z).sub(o.position).applyQuaternion(shownTurn(o, _q).invert()).divideScalar(s);
    this.queue.push({ u, x: _p.x, y: _p.y, z: _p.z, r: r / s, kind, age, part });
  }

  /** Looks at some ships each frame for hard points newly gone; those gone before it first looked are long cold. */
  watch(units, dt) {
    const n = units.length;
    if (!n) return;
    for (let i = Math.min(n, Math.ceil((n * dt) / SCARS.look)); i--; ) {
      const u = units[(this.turn = (this.turn + 1) % n)];
      if (!this.scarred(u)) continue;
      const k = this.of(u),
        s = this.ships.get(u),
        parts = u.hardpoints || [],
        share = healthOf(u);
      let vents = 0;
      while (vents < SCARS.vents.length && share < SCARS.vents[vents]) vents++;
      if (s) {
        s.vents = vents;
      }
      if (!k.lost) {
        k.lost = new Set();
        k.from = this.time;
        // badly hurt before it was first seen, as in a battle that was saved: old scars, for its fires to come from
        if (vents) this.old(u, vents - parts.filter(gone).length);
      }
      for (const h of parts) {
        if (!gone(h)) {
          // (not at the first spark of life: one under fire while it is mended would go in and out)
          if (k.lost.has(h) && h.health >= h.maxHealth * SCARS.mended) {
            k.lost.delete(h);
            this.mend(u, h);
          }
          continue;
        }
        if (k.lost.has(h)) continue;
        k.lost.add(h);
        h.worldPos(_w);
        this.ask(u, _w.x, _w.y, _w.z, 1.75 * Math.sqrt(u.visualRadius), WOUND, k.from === this.time ? 90 : 0, h);
      }
    }
  }

  /** Cold scars at `n` places of a ship: where its hard points are, or anywhere on it if it has none. */
  old(u, n) {
    const { min, max } = u.model.box,
      whole = (u.hardpoints || []).filter(h => !gone(h) && h.worldPos);
    for (let i = 0; i < n; i++) {
      if (whole.length) whole.splice(Math.floor(Math.random() * whole.length), 1)[0].worldPos(_w);
      else {
        _p.set(0.25 + 0.5 * Math.random(), 0.25 + 0.5 * Math.random(), 0.75)
          .multiply(_size.subVectors(max, min))
          .add(min);
        Object.assign(_w, _p.multiply(u.obj.scale).applyQuaternion(shownTurn(u.obj, _q)).add(u.obj.position));
      }
      this.ask(u, _w.x, _w.y, _w.z, 1.4 * Math.sqrt(u.visualRadius), SHOT, 90);
    }
  }

  /** A hard point is whole again: its wound burns no more, and only the scorch stays. */
  mend(u, part) {
    this.queue = this.queue.filter(q => q.part !== part);
    const s = this.ships.get(u);
    for (const o of s?.scars || []) {
      if (!o.parts.includes(part)) continue;
      o.parts = o.parts.filter(h => h !== part);
      if (o.parts.length) continue;
      o.mended = true;
      this.set(s, o, 2, (o.kind = SHOT));
      this.set(s, o, 0, Math.min(o.born, this.time - 90));
    }
  }

  update(dt, units, camera) {
    this.time += dt;
    this.material.uniforms.time.value = this.time;
    if (units) this.watch(units, dt);
    if (this.queue.length) this.work();
    this.fires?.begin(dt, camera);
    _seen.setFromProjectionMatrix(_view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (const s of this.ships.values()) {
      const u = s.u;
      if (u.dead || !u.obj?.parent) {
        this.free(s);
        this.ships.delete(u);
        continue;
      }
      const on = u.obj.visible && !u.hyper && s.n > 0;
      if (s.mesh.visible !== on) s.mesh.visible = on;
      if (on) {
        s.mesh.position.copy(u.obj.position);
        shownTurn(u.obj, s.mesh.quaternion);
        s.mesh.scale.copy(u.obj.scale);
        const w = u.haze ? u.haze.color.w : 0;
        s.seen = w < -1 ? Math.max(0, 2 + w) : 1;
        if ((s.vents || s.burns.length) && _seen.intersectsSphere(_ball.set(s.mesh.position, u.visualRadius * 2))) {
          this.burn(s, dt);
          for (const b of s.burns) this.vent(s, b, camera);
        }
      }
    }
    this.fires?.end();
    for (let i = this.given.length; i--; ) {
      const s = this.given[i];
      let top = s.mesh;
      while (top.parent) top = top.parent;
      if (top === this.scene) continue;
      this.free(s);
      this.given.splice(i, 1);
    }
  }

  /**
   * Which wounds a ship burns from: the worst (kept first in the list) when a fire starts, and that one for as long as it is there. A
   * wound under fire is cut anew at every hit, a little farther on and larger each time, and two of a size take turns at being the worse:
   * a fire that went by the list alone would leap about the hull.
   */
  burn(s, dt) {
    const { burns } = s,
      going = o => o.mended || o.ends !== NEVER || !s.scars.includes(o);
    for (const b of burns) {
      while (b.scar.heir) b.scar = b.scar.heir;
      b.out ||= going(b.scar);
    }
    let some = burns.filter(b => !b.out).length;
    for (let i = burns.length; some > s.vents && i--; )
      if (!burns[i].out) {
        burns[i].out = true;
        some--;
      }
    for (const o of s.scars) {
      if (some >= s.vents) break;
      if (going(o) || burns.some(b => b.scar === o)) continue;
      burns.push({ scar: o, x: o.x, y: o.y, z: o.z, nx: o.nx, ny: o.ny, nz: o.nz, r: o.r, own: o.own, heat: 0, out: false });
      some++;
    }
    const near = 1 - Math.exp(-dt * SCARS.creep);
    for (let i = burns.length; i--; ) {
      const b = burns[i];
      b.heat = Math.min(1, b.heat + ((b.out ? -1 : 1) * dt) / SCARS.catch);
      if (b.heat <= 0 && b.out) {
        burns.splice(i, 1);
        continue;
      }
      b.heat = Math.max(0, b.heat);
      for (const k of ['x', 'y', 'z', 'nx', 'ny', 'nz', 'r']) b[k] += (b.scar[k] - b[k]) * near;
    }
  }

  vent(s, b, camera) {
    if (!this.fires) {
      this.fires = new HullFires(this.scene);
      this.fires.begin(0, camera);
    }
    this.fires.vent(s.u.obj, b, s.seen * b.heat, s.flesh, s.u.visualRadius);
  }

  /** One thing a frame, for about SCARS.read ms: reads on in a hull, finds where a scar lies, or cuts on at one. */
  work() {
    const q = this.queue[0];
    if (!this.scarred(q.u)) return void this.queue.shift();
    let hull = this.hulls.get(q.u.type);
    if (!hull) this.hulls.set(q.u.type, (hull = new Hull(q.u)));
    if (!hull.ready) return void hull.grow(SCARS.read);
    if (!q.at) {
      // where on the hull it is, this frame; the cut, the next
      const size = (q.u.visualRadius || 100) / (q.u.obj.scale.x || 1);
      q.at = { x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0 };
      if (!hull.nearest(q.x, q.y, q.z, q.r + size * 0.3, q.at)) this.queue.shift();
      return;
    }
    if (!q.cut && !this.begin(hull, q)) return void this.queue.shift();
    const until = performance.now() + SCARS.read;
    for (;;) {
      const step = q.cut.next();
      if (step.done) {
        this.queue.shift();
        return void this.cut(q, step.value);
      }
      if (performance.now() > until) return;
    }
  }

  /** Begins to cut a scar; false when an older one does for it. */
  begin(hull, q) {
    const { at } = q,
      s = this.ships.get(q.u);
    let { r, kind } = q;
    if (s) {
      // on an older scar: that one grows, and glows again
      const old = s.scars.find(o => o.ends === NEVER && Math.hypot(o.x - at.x, o.y - at.y, o.z - at.z) < o.r * 0.7);
      if (old) {
        if (old.kind === WOUND && kind === SHOT) return void this.set(s, old, 0, Math.max(old.born, this.time - 5));
        r = Math.min(Math.hypot(old.r, r * 0.6), r * 1.7);
        if (kind === SHOT && old.r >= r * 0.97) {
          old.mended = false;
          return void this.set(s, old, 0, this.time);
        }
        kind = Math.max(kind, old.kind);
        q.old = old;
      }
    }
    q.r = r;
    q.kind = kind;
    this.position ||= new Float32Array(MOST * 3);
    this.place ||= new Float32Array(MOST * 3);
    q.cut = hull.cutting(at, r, this.position, this.place, 0);
    return true;
  }

  /** A scar is cut: `n` corners. */
  cut(q, n) {
    if (!n) return;
    const { at, r, kind } = q,
      born = this.time - q.age;
    const parts = [...(q.old?.parts || []), q.part].filter(Boolean);
    let s = this.ships.get(q.u);
    if (s && q.old) this.drop(s, q.old);
    if (!s) this.ships.set(q.u, (s = this.open(q.u)));
    if (s.flesh) this.flatten(at, n);
    this.makeWay(s);
    const scar = {
      x: at.x,
      y: at.y,
      z: at.z,
      nx: at.nx,
      ny: at.ny,
      nz: at.nz,
      r,
      kind,
      born,
      own: q.old?.own ?? Math.random(),
      ends: NEVER,
      parts,
      mended: false
    };
    if (q.old) q.old.heir = scar;
    this.add(s, n, scar);
  }

  /** A wound in flesh keeps to the skin it lies in: what stands up from that, a spine beside it, counts as farther from its middle. */
  flatten({ nx, ny, nz }, n) {
    const p = this.place;
    for (let i = 0; i < n * 3; i += 3) {
      const up = (p[i] * nx + p[i + 1] * ny + p[i + 2] * nz) * 1.2;
      p[i] += nx * up;
      p[i + 1] += ny * up;
      p[i + 2] += nz * up;
    }
  }

  open(u) {
    const s = { u, flesh: vongShip(u), scars: [], n: 0, room: 0, seen: 1, vents: 0, burns: [], mesh: null },
      mesh = (s.mesh = new THREE.Mesh(new THREE.BufferGeometry(), this.material)),
      { seen, flesh } = this.material.uniforms;
    mesh.renderOrder = 2.5; // over the lights of the hull, that go out there
    mesh.onBeforeRender = () => {
      seen.value = s.seen;
      flesh.value = s.flesh ? 1 : 0;
      this.material.uniformsNeedUpdate = true;
    };
    this.scene.add(mesh);
    return s;
  }

  /** The one that is missed least goes, on a ship that has too many, or in the whole battle. */
  makeWay(s) {
    const least = (ships, most, count) => {
      if (count < most) return;
      let worst = Infinity,
        ship = null,
        scar = null;
      for (const t of ships)
        for (const o of t.scars) {
          if (o.ends !== NEVER) continue;
          const worth = o.r * Math.sqrt(t.u.obj?.scale.x || 1) * (o.kind === WOUND ? 2 : 1) * Math.exp(-(this.time - o.born) / 120);
          if (worth >= worst) continue;
          worst = worth;
          ship = t;
          scar = o;
        }
      if (scar) {
        this.set(ship, scar, 3, this.time + SCARS.fade);
        scar.ends = this.time + SCARS.fade;
        this.count--;
      }
    };
    for (const o of [...s.scars]) if (o.ends < this.time) this.drop(s, o);
    least([s], SCARS.ship, s.scars.filter(o => o.ends === NEVER).length);
    least(this.ships.values(), SCARS.all, this.count);
  }

  /** Writes one number of a scar's look: 0 when it was made, 2 its kind, 3 when it goes. */
  set(s, scar, which, value) {
    if (which === 0) scar.born = value;
    const a = s.mesh.geometry.attributes.look;
    for (let i = scar.from; i < scar.from + scar.n; i++) a.array[i * 4 + which] = value;
    this.send(s, a);
  }

  /** All that is in use is sent: a mesh that was out of sight has not had the last change yet. */
  send(s, a) {
    a.clearUpdateRanges();
    a.addUpdateRange(0, s.n * a.itemSize);
    a.needsUpdate = true;
  }

  add(s, n, scar) {
    if (s.n + n > s.room) this.widen(s, s.n + n);
    const { position, place, look } = s.mesh.geometry.attributes;
    position.array.set(this.position.subarray(0, n * 3), s.n * 3);
    place.array.set(this.place.subarray(0, n * 3), s.n * 3);
    for (let i = s.n; i < s.n + n; i++) {
      look.array[i * 4] = scar.born;
      look.array[i * 4 + 1] = scar.own;
      look.array[i * 4 + 2] = scar.kind;
      look.array[i * 4 + 3] = scar.ends;
    }
    scar.from = s.n;
    scar.n = n;
    s.scars.push(scar);
    s.scars.sort((a, b) => b.r * (1 + b.kind) - a.r * (1 + a.kind));
    s.n += n;
    this.count++;
    this.changed(s);
  }

  changed(s) {
    const g = s.mesh.geometry;
    g.setDrawRange(0, s.n);
    for (const name of ['position', 'place', 'look']) this.send(s, g.attributes[name]);
  }

  /** More room, with some to spare: a new geometry, as neither renderer can make a buffer longer. */
  widen(s, need) {
    const old = s.mesh.geometry,
      g = new THREE.BufferGeometry();
    s.room = Math.ceil((need * 1.6) / 300) * 300;
    for (const [name, size] of [
      ['position', 3],
      ['place', 3],
      ['look', 4]
    ]) {
      const a = new THREE.BufferAttribute(new Float32Array(s.room * size), size);
      a.setUsage(THREE.DynamicDrawUsage);
      if (old.attributes[name]) a.array.set(old.attributes[name].array.subarray(0, s.n * size));
      g.setAttribute(name, a);
    }
    const box = s.u.model.drawBox || s.u.model.box;
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Math.max(1, box.min.length(), box.max.length(), s.u.visualRadius * 1.5));
    old.dispose();
    s.mesh.geometry = g;
  }

  drop(s, scar) {
    const at = s.scars.indexOf(scar);
    if (at < 0) return;
    const g = s.mesh.geometry;
    for (const name of ['position', 'place', 'look']) {
      const a = g.attributes[name];
      a.array.copyWithin(scar.from * a.itemSize, (scar.from + scar.n) * a.itemSize, s.n * a.itemSize);
    }
    s.scars.splice(at, 1);
    s.n -= scar.n;
    if (scar.ends === NEVER) this.count--;
    for (const o of s.scars) if (o.from > scar.from) o.from -= scar.n;
    this.changed(s);
  }

  free(s) {
    s.mesh.removeFromParent();
    s.mesh.geometry.dispose();
    for (const o of s.scars) if (o.ends === NEVER) this.count--;
    s.scars.length = 0;
  }

  /**
   * Ship `u` is gone, and `holder` stands in its place (its own space, as u.obj's: the wreck render.js's deathClone makes): its scars
   * go on with that, until it leaves the scene. False if it had none.
   */
  handOver(u, holder) {
    const s = this.ships.get(u);
    if (!s) return false;
    this.ships.delete(u);
    s.mesh.position.set(0, 0, 0);
    s.mesh.quaternion.identity();
    s.mesh.scale.set(1, 1, 1);
    s.mesh.visible = true;
    s.seen = 1;
    holder.add(s.mesh);
    this.given.push(s);
    return true;
  }

  dispose() {
    for (const s of [...this.ships.values(), ...this.given]) this.free(s);
    this.ships.clear();
    this.given.length = this.queue.length = 0;
    this.material.dispose();
    this.fires?.dispose();
    this.fires = null;
  }
}
