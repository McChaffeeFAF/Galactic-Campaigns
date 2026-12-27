// Galactic War fork (GPL-3.0-or-later): the look of the Siege Salvo (siegesalvo.js; DESIGN.md §6 decision 311). All of it is drawn
// by the shader below, without a texture:
//
//   - charging: a gunner's circle on the place, as wide as the blast, that closes as the shot comes near; light gathers in the
//     muzzles, blue in the upper and orange in the lower;
//   - the ion shell: a blue bolt with lightning round it; where it lands a blue wave runs out and lightning plays over the ships;
//   - the slug: a white-hot shell with a long tail of fire; where it lands a flash, a fireball, a shock ring and burning pieces.
//
// Pictures only: it may use Math.random, and nothing in the battle reads it. render.js owns one of these.
import * as THREE from 'three';
import { siegeGun } from './siegesalvo.js';
import { SIEGE_SALVO } from './heroshipdata.js';
import { lensShader, lensVertex } from './shadowfx.js';
import { Ribbons, clamp01, jagged, kink, line, rnd, shake, smooth } from './ribbons.js';

const LOOK = {
  motes: 18, // drawn into each muzzle
  trail: 14,
  arcs: 34, // lightning after the ion shell
  arcSteps: 13,
  ionLasts: 2.6,
  slugLasts: 5,
  puffs: 26, // of the fireball
  embers: 60,
  streaks: 26, // burning pieces with tails
  lost: 0.9 // no word from the battle for this long: the ship was stopped
};
const [BOLT, TRAIL, GLOW, RING, MARK, FIRE] = [0, 1, 2, 3, 4, 5];
const ION = 0, // also the hue the shader takes: 0 blue, 1 fire
  SLUG = 1;
const MOST = 12000; // vertices

const vertexShader = `
attribute vec4 look; // war siege salvo (how siegegpu.js knows it): kind, strength, place along, a number of its own
varying vec2 vUv; varying vec4 vLook;
void main() { vUv = uv; vLook = look; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

const fragmentShader = `
uniform float time;
varying vec2 vUv; varying vec4 vLook;
const float TURN = 0.15915494;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p, float around) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  float a = mod(i.y, around), b = mod(i.y + 1.0, around);
  return mix(mix(hash(vec2(i.x, a)), hash(vec2(i.x + 1.0, a)), f.x), mix(hash(vec2(i.x, b)), hash(vec2(i.x + 1.0, b)), f.x), f.y);
}
void main() {
  float kind = vLook.x, power = vLook.y, along = vLook.z, own = vLook.w, x = abs(vUv.x), r = length(vUv);
  float hue = clamp(own, 0.0, 1.0), a = 0.0;
  vec3 tint = mix(vec3(0.1, 0.38, 1.0), vec3(1.0, 0.36, 0.05), hue), hot = mix(vec3(0.8, 0.92, 1.0), vec3(1.0, 0.88, 0.66), hue), c = vec3(0.0);
  if (kind < 0.5) {
    c = (tint * exp(-x * x * 4.0) * 0.7 * (1.0 - x) + hot * exp(-x * x * 140.0) * 1.7) * power;
  } else if (kind < 1.5) {
    float v = vUv.y, torn = noise(vec2(vUv.x * 2.2 + 9.0, v * 9.0 - time * 7.0), 1024.0);
    float body = exp(-x * x * mix(3.0, 9.0, v)) * (1.0 - x) * mix(1.0, 0.35 + 1.1 * torn, 1.0 - v);
    c = (tint * body * v * 1.3 + hot * exp(-x * x * 34.0) * v * v * v * 2.2) * power;
  } else if (kind < 2.5) {
    float fall = max(0.0, 1.0 - r);
    float star = (exp(-abs(vUv.y) * 60.0) * pow(max(0.0, 1.0 - x), 3.0) + exp(-x * 90.0) * pow(max(0.0, 1.0 - abs(vUv.y)), 4.0) * 0.5) * along;
    c = (hot * exp(-r * r * 55.0) * 2.4 + tint * (exp(-r * r * 12.0) * 0.8 + exp(-r * 4.5) * 0.35) + mix(tint, hot, 0.5) * star) * fall * power;
  } else if (kind < 3.5) {
    if (r >= 1.0) discard;
    float turn = atan(vUv.y, vUv.x) * TURN;
    float n = noise(vec2(r * 4.0 - along * 5.0, turn * 150.0), 150.0) * 0.6 + noise(vec2(r * 9.0 - along * 9.0, turn * 41.0), 41.0) * 0.4;
    float front = (1.0 - smoothstep(0.98, 1.0, r)) * exp(-(0.98 - min(r, 0.98)) * 60.0);
    float wake = pow(smoothstep(0.35, 0.98, r), 2.0) * (0.06 + 1.9 * n * n * n) * step(r, 0.98);
    c = (mix(tint, hot, 0.55) * front * 1.3 + tint * wake * 1.5) * power;
  } else if (kind < 4.5) {
    if (r >= 1.0) discard;
    float turn = atan(vUv.y, vUv.x) * TURN, px = fwidth(r), q = fract(turn * 4.0 + 0.5) - 0.5;
    vec3 amber = vec3(1.0, 0.5, 0.1), red = vec3(1.0, 0.13, 0.04), hue2 = mix(amber, red, along);
    float rim = 1.0 - smoothstep(0.0, 0.004 + px, abs(r - 0.985));
    float glow = exp(-abs(r - 0.985) * 40.0) * 0.28;
    // the ring that closes on the middle, and the four marks of a gun sight
    float close = mix(0.95, 0.06, along), ring = (1.0 - smoothstep(0.0, 0.004 + px, abs(r - close))) * smoothstep(0.1, 0.14, abs(fract(turn * 24.0) - 0.5));
    float arm = (1.0 - smoothstep(0.003 + px, 0.006 + 2.0 * px, abs(q) / 4.0 * 6.2831853 * r)) * smoothstep(0.74, 0.76, r) * step(r, 0.985);
    float cross = (1.0 - smoothstep(0.003 + px, 0.006 + 2.0 * px, min(x, abs(vUv.y)))) * step(r, 0.07);
    float ticks = smoothstep(0.42, 0.46, abs(fract(turn * 72.0) - 0.5)) * smoothstep(0.945, 0.95, r) * step(r, 0.975);
    float sweep = pow(1.0 - fract(turn - time * 0.22), 9.0) * smoothstep(0.0, 0.9, r) * 0.22;
    float beat = 0.78 + 0.22 * sin(time * (5.0 + 14.0 * along));
    c = hue2 * (rim * 1.1 * beat + glow + ring * 0.8 + arm * 0.9 + cross * 1.2 + ticks * 0.45 + sweep) * power;
    a = (1.0 - smoothstep(0.86, 1.0, r)) * 0.16 * power;
  } else {
    if (r >= 1.0) discard;
    // a puff of the fireball: along, how far it has burnt down
    float turn = atan(vUv.y, vUv.x) * TURN;
    float n = noise(vec2(r * 3.0 - time * 0.35 + own * 17.0, (turn + own) * 7.0), 7.0) * 0.55 + noise(vec2(r * 7.0 - time * 0.6 + own * 5.0, (turn - own) * 19.0), 19.0) * 0.3 + noise(vec2(r * 15.0 + own * 31.0, turn * 43.0), 43.0) * 0.15;
    float shape = smoothstep(0.0, 0.5, 1.0 - r - (0.55 - 0.55 * n) * (0.35 + 0.65 * along) * 0.9);
    float heat = clamp((1.0 - along * 1.25) + (n - 0.5) * 1.1 - r * 0.35, 0.0, 1.0);
    vec3 fire = mix(vec3(0.5, 0.05, 0.01), vec3(1.0, 0.4, 0.06), smoothstep(0.1, 0.5, heat));
    fire = mix(fire, vec3(1.0, 0.87, 0.6), smoothstep(0.55, 0.95, heat));
    c = fire * shape * heat * heat * 2.4 * power;
    a = shape * clamp(1.15 - along, 0.0, 1.0) * 0.75 * min(1.0, power);
    c += vec3(0.05, 0.042, 0.04) * a * smoothstep(0.2, 0.7, along); // smoke
  }
  gl_FragColor = vec4(max(c, vec3(0.0)), clamp(a, 0.0, 1.0));
}`;

const _p = new THREE.Vector3(),
  _q = new THREE.Vector3(),
  _v = new THREE.Vector3(),
  _n = new THREE.Vector3(),
  FLAT_X = new THREE.Vector3(1, 0, 0),
  FLAT_Y = new THREE.Vector3(0, 1, 0);

/** Where a shell leaves the ship: its cannon, or the bow of a ship without one. */
function muzzle(u, shell, out) {
  const gun = siegeGun(u, shell);
  if (gun?.worldPos) {
    // its first barrel alone: between two the engine rolls the battle's own dice, which no picture may touch
    const barrel = gun.fireLocal?.[0];
    return barrel && u.world?.firePoint
      ? u.world.firePoint(u, Object.create(gun, { fireLocal: { value: [barrel] } }), out)
      : gun.worldPos(out);
  }
  const far = (u.halfLen || u.visualRadius || u.hitRadius || 100) * 0.95;
  return out.set(u.x + Math.cos(u.heading || 0) * far, u.y + Math.sin(u.heading || 0) * far, (u.z || 0) + (shell === ION ? 20 : -20));
}
const lives = (u, shell) => {
  const gun = siegeGun(u, shell);
  return !gun || (gun.alive && !gun.crippled);
};

export class SiegeFx extends Ribbons {
  constructor(scene, heatScene) {
    super(scene, MOST, vertexShader, fragmentShader);
    this.lens = heatScene ? new Ribbons(heatScene, 64, lensVertex, lensShader) : null;
    this.salvos = new Map(); // the ship that fires -> what is drawn of it
    this.shells = []; // on their way
    this.hits = [];
    this.flashes = []; // at the muzzles
    this.aim = null; // where the player is about to aim: { x, y, r, ok }
  }

  /** What the battle says: `what` is 'charge' (four times a second, `k` how far along), 'ion', 'slug' (`k` their flight), 'ionhit' or 'slughit'. */
  show(u, x, y, r, what, k) {
    if (!u && !what.endsWith('hit')) return;
    if (what === 'charge') {
      let f = this.salvos.get(u);
      if (!f) this.salvos.set(u, (f = this.start(u, x, y, r, k)));
      f.quiet = 0;
      f.said = k;
      return;
    }
    const shell = what.startsWith('ion') ? ION : SLUG;
    if (what === 'ion' || what === 'slug') {
      const from = muzzle(u, shell, new THREE.Vector3());
      this.shells.push({
        shell,
        from,
        at: new THREE.Vector3(x, y, 0),
        t: 0,
        flight: Math.max(0.1, k),
        r,
        jag: jagged(9),
        arc: line(9),
        trail: line(LOOK.trail)
      });
      this.flashes.push({ shell, u, t: 0, size: this.size(u) });
      const f = this.salvos.get(u);
      if (f) f.gone[shell] = 1;
      return;
    }
    this.hits.push(shell === ION ? this.ionHit(x, y, r) : this.slugHit(x, y, r));
  }

  size(u) {
    return Math.max(24, Math.min(150, (u.visualRadius || u.hitRadius || 300) * 0.11));
  }

  start(u, x, y, r, k) {
    return {
      u,
      at: new THREE.Vector3(x, y, 0),
      r,
      k,
      said: k,
      quiet: 0,
      power: 0,
      gone: [0, 0],
      motes: [ION, SLUG].flatMap(shell =>
        Array.from({ length: LOOK.motes }, () => ({ shell, at: -rnd(0, 1), way: new THREE.Vector3(), path: line(5) }))
      )
    };
  }

  ionHit(x, y, r) {
    return {
      shell: ION,
      at: new THREE.Vector3(x, y, 0),
      r,
      t: 0,
      own: Math.random(),
      ships: null,
      arcs: Array.from({ length: LOOK.arcs }, () => ({
        crackle: 0,
        on: false,
        jag: jagged(LOOK.arcSteps),
        path: line(LOOK.arcSteps),
        wide: 1
      }))
    };
  }

  slugHit(x, y, r) {
    const way = flat => new THREE.Vector3(rnd(-1, 1), rnd(-1, 1), rnd(-flat, flat)).normalize();
    return {
      shell: SLUG,
      at: new THREE.Vector3(x, y, 0),
      r,
      t: 0,
      own: Math.random(),
      puffs: Array.from({ length: LOOK.puffs }, (_, i) => ({
        way: way(0.5),
        far: i < 5 ? rnd(0, 0.12) : rnd(0.15, 0.62),
        size: i < 5 ? rnd(0.3, 0.42) : rnd(0.12, 0.27),
        late: i < 5 ? 0 : rnd(0, 0.22),
        life: rnd(0.72, 1),
        own: Math.random()
      })),
      embers: Array.from({ length: LOOK.embers }, () => ({
        way: way(0.4),
        far: rnd(0.3, 1.35),
        size: rnd(0.004, 0.012),
        life: rnd(0.4, 1)
      })),
      streaks: Array.from({ length: LOOK.streaks }, () => ({
        way: way(0.35),
        far: rnd(0.55, 1.5),
        life: rnd(0.35, 0.8),
        wide: rnd(0.012, 0.026),
        path: line(6)
      }))
    };
  }

  update(dt, camera, units) {
    this.begin(dt, camera);
    this.lens?.begin(dt, camera);
    this.tall = camera.projectionMatrix.elements[5];
    this.shape = this.tall / camera.projectionMatrix.elements[0];
    for (const [u, f] of this.salvos) {
      f.quiet += dt;
      const on = f.quiet < LOOK.lost && !u.dead && !f.gone[SLUG];
      f.power = Math.max(0, Math.min(1, f.power + (on ? dt * 3 : -dt * 1.6)));
      if (!on && f.power <= 0) {
        this.salvos.delete(u);
        continue;
      }
      f.k += Math.max(-dt, Math.min(dt * 0.35, f.said - f.k)); // it is told four times a second: glide between
      this.mark(f);
      if (u.obj?.visible !== false && !u.dead)
        for (const shell of [ION, SLUG]) if (!f.gone[shell] && lives(u, shell)) this.gather(f, shell, dt);
    }
    this.flashes = this.flashes.filter(s => (s.t += dt) < 0.9 && this.flash(s));
    this.shells = this.shells.filter(s => (s.t += dt) < s.flight + 0.35 && this.fly(s, dt));
    this.hits = this.hits.filter(
      h => (h.t += dt) < (h.shell === ION ? LOOK.ionLasts : LOOK.slugLasts) && this[h.shell === ION ? 'ions' : 'blast'](h, dt, units)
    );
    if (this.aim) {
      _p.set(this.aim.x, this.aim.y, 0);
      this.square(_p, this.aim.r, MARK, this.aim.ok ? 0.85 : 0.25, 0, 0, FLAT_X, FLAT_Y);
    }
    this.end();
    this.lens?.end();
  }

  mark(f) {
    this.square(f.at, f.r, MARK, smooth(f.power) * (0.75 + 0.45 * f.k), clamp01(f.k), 0, FLAT_X, FLAT_Y);
  }

  /** Light gathers in a muzzle. */
  gather(f, shell, dt) {
    const size = this.size(f.u),
      k = clamp01(f.k),
      p = f.power;
    muzzle(f.u, shell, _p);
    const hum = 0.88 + 0.12 * Math.sin(this.time * (12 + 26 * k) + shell * 2);
    this.square(_p, size * (1.2 + 2.6 * k * k), GLOW, p * hum * (0.12 + 1.0 * k * k), k * k, shell);
    for (const m of f.motes) {
      if (m.shell !== shell) continue;
      m.at += dt * (0.7 + 1.5 * k);
      if (m.at > 1) m.at = -rnd(0, 0.5);
      if (m.at < 0) {
        m.way.set(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).normalize();
        continue;
      }
      m.path.forEach((q, i) => {
        const t = Math.max(0, m.at - (1 - i / 4) * 0.18);
        q.copy(_p).addScaledVector(m.way, size * (2 + 3 * k) * (1 - t) * (1 - 0.4 * t));
      });
      this.ribbon(m.path, 5, t => size * 0.045 * (0.3 + t), TRAIL, p * Math.min(1, m.at * 5) * (0.3 + 0.8 * k), shell);
    }
  }

  flash(s) {
    muzzle(s.u, s.shell, _p);
    const fade = Math.exp(-s.t * (s.shell === ION ? 7 : 5));
    this.square(_p, s.size * (5 + 9 * Math.min(1, s.t * 6)), GLOW, fade * 1.7, 1, s.shell);
    return true;
  }

  /** A shell on its way; its tail runs into the place after it has landed. */
  fly(s, dt) {
    const far = s.from.distanceTo(s.at),
      head = clamp01(s.t / s.flight),
      wide = s.r * (s.shell === ION ? 0.052 : 0.062),
      tail = Math.min(0.6, (s.shell === ION ? 900 : 1700) / Math.max(1, far)),
      fade = 1 - clamp01((s.t - s.flight) / 0.35),
      end = clamp01(s.t / s.flight - tail);
    s.trail.forEach((q, i) => q.lerpVectors(s.from, s.at, end + ((head - end) * i) / (LOOK.trail - 1)));
    this.ribbon(s.trail, LOOK.trail, t => wide * (0.25 + 0.75 * t), TRAIL, fade * 1.3, s.shell);
    if (s.t >= s.flight) return true;
    _p.lerpVectors(s.from, s.at, head);
    this.square(_p, wide * (s.shell === ION ? 4.6 : 3.8), GLOW, 1.15, 0.5, s.shell);
    if (s.shell === ION) {
      if ((s.crackle = (s.crackle || 0) - dt) <= 0) {
        s.crackle = 0.05;
        shake(s.jag);
      }
      const from = clamp01(head - tail * 0.8);
      s.arc.forEach((q, i) => {
        q.lerpVectors(s.from, s.at, from + ((head - from) * i) / 8);
        kink(q, s.jag, i, 3, wide * 1.6, wide * 0.5);
      });
      this.ribbon(s.arc, 9, () => wide * 0.34, BOLT, 0.9, ION);
    }
    return true;
  }

  /** The ion shell has landed: a wave, and lightning over whatever is there. */
  ions(h, dt, units) {
    const t = h.t,
      left = 1 - t / LOOK.ionLasts,
      out = 1 - Math.pow(1 - Math.min(1, t / 0.7), 3);
    if (!h.ships)
      h.ships = (units || [])
        .filter(u => !u.dead && !u.isFighter && Math.hypot(u.x - h.at.x, u.y - h.at.y) - (u.hitRadius || 0) < h.r)
        .slice(0, 12);
    this.square(h.at, h.r * 0.9 * (0.5 + 0.5 * out), GLOW, Math.exp(-t * 5) * 1.6, 1, ION);
    if (t < 1.1) this.square(h.at, h.r * 1.04 * out, RING, Math.pow(1 - t / 1.1, 1.5) * 1.3, h.own + t * 0.4, ION, FLAT_X, FLAT_Y);
    if (t < 0.7) this.lens?.square(h.at, h.r * 1.1 * out, 0, 0.008 * (1 - t / 0.7), 0, this.shape, FLAT_X, FLAT_Y);
    h.arcs.forEach((b, i) => {
      if ((b.crackle -= dt) <= 0) {
        b.crackle = rnd(0.04, 0.13);
        b.on = Math.random() < 0.3 + 0.6 * left;
        shake(b.jag);
        const s = h.ships.length && i % 4 ? h.ships[i % h.ships.length] : null;
        // over a ship's hull, or across the open
        if (s) {
          const l = s.halfLen || s.visualRadius || 60,
            w = s.halfWid || l * 0.4,
            c = Math.cos(s.heading || 0),
            n = Math.sin(s.heading || 0),
            spot = to => {
              const ox = rnd(-0.9, 0.9) * l,
                oy = rnd(-0.9, 0.9) * w;
              return to.set(s.x + c * ox - n * oy, s.y + n * ox + c * oy, (s.z || 0) + rnd(0.2, 0.9) * (s.height || w * 0.5));
            };
          spot(_p);
          spot(_q);
          b.wide = Math.max(4, Math.min(13, l * 0.022));
        } else {
          const a = rnd(0, 6.283),
            e = a + rnd(-0.7, 0.7),
            f = h.r * rnd(0.1, 0.9),
            g = h.r * rnd(0.2, 0.95);
          _p.set(h.at.x + Math.cos(a) * f, h.at.y + Math.sin(a) * f, rnd(-0.05, 0.08) * h.r);
          _q.set(h.at.x + Math.cos(e) * g, h.at.y + Math.sin(e) * g, rnd(-0.05, 0.08) * h.r);
          b.wide = h.r * 0.009;
          if (t > 0.9) b.on = false;
        }
        const long = _p.distanceTo(_q);
        b.path.forEach((q, j) => {
          const v = j / (LOOK.arcSteps - 1);
          kink(q.lerpVectors(_p, _q, v), b.jag, j, 4, long * 0.11 * Math.min(1, v * 5, (1 - v) * 5), long * 0.03);
        });
      }
      if (b.on) this.ribbon(b.path, LOOK.arcSteps, () => b.wide, BOLT, smooth(clamp01(left * 1.4)) * 1.1, ION);
    });
    return true;
  }

  /** The slug has landed. */
  blast(h) {
    const t = h.t,
      out = 1 - Math.pow(1 - Math.min(1, t / 0.95), 3);
    // the ring runs out under the fire
    if (t < 1.5) this.square(h.at, h.r * 1.12 * out, RING, Math.pow(1 - t / 1.5, 1.5) * 1.5, h.own + t * 0.3, SLUG, FLAT_X, FLAT_Y);
    if (t < 0.95) this.lens?.square(h.at, h.r * 1.2 * out, 0, 0.018 * (1 - t / 0.95), 0, this.shape, FLAT_X, FLAT_Y);
    for (const p of h.puffs) {
      const age = (t - p.late) / (LOOK.slugLasts * 0.85 * p.life);
      if (age <= 0 || age >= 1) continue;
      _q.copy(h.at).addScaledVector(p.way, h.r * p.far * (1 - Math.exp(-(t - p.late) * 3.2)));
      this.square(
        _q,
        h.r * p.size * (0.45 + 0.75 * (1 - Math.exp(-(t - p.late) * 3))),
        FIRE,
        Math.min(1, (t - p.late) * 14) * (1 - age * age),
        Math.pow(age, 0.55),
        p.own
      );
    }
    for (const s of h.streaks) {
      const age = t / (1.9 * s.life);
      if (age >= 1) continue;
      s.path.forEach((q, i) => {
        const at = Math.max(0, t - (1 - i / 5) * 0.16);
        q.copy(h.at).addScaledVector(s.way, h.r * s.far * (1 - Math.exp(-at * 2.4)));
      });
      this.ribbon(s.path, 6, v => h.r * s.wide * (0.2 + 0.8 * v), TRAIL, (1 - age) * 1.8, SLUG);
    }
    for (const e of h.embers) {
      const age = t / (LOOK.slugLasts * e.life);
      if (age >= 1) continue;
      _q.copy(h.at).addScaledVector(e.way, h.r * e.far * (1 - Math.exp(-t * 1.5)));
      this.square(_q, h.r * e.size * 2.6, GLOW, (1 - age) * (0.7 + 0.3 * Math.sin(this.time * 17 + e.far * 40)), 0, SLUG);
    }
    this.square(h.at, h.r * (0.8 + 0.9 * Math.min(1, t * 5)), GLOW, Math.exp(-t * 4.2) * 2.6 * Math.min(1, t * 30 + 0.4), 1, SLUG);
    return true;
  }
}
