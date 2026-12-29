// Galactic War fork (GPL-3.0-or-later): what abilities look like while they work (warFx('abilities'); the owner, 2026-12-27: "We want to
// make sure all abilities have easily visible effects for while they're either working or active").
//
// Families, so that a player learns them once: engines burn long, shields and armour close over the ship, guns glow and flare, control
// (tractor beams, gravity wells, jamming) reaches out from the ship, an officer's help lies round the ships it helps, and what an enemy
// did to a ship is drawn on that ship. Which ability is what: abilityfamily.js.
//
// All of it is told from what every page of a battle has: which abilities are on, how long they still wait, the beams, the reveals, and
// what the battle says of other ships (abilitystate.js). So it is the same on a joined page and a spectator's, and nothing is lost by
// joining in the middle. Two draws in all: ribbons and squares in one mesh, and the shells round ships, one ball drawn many times.
//
// Pictures only: it may use Math.random, and nothing in the battle reads it. render.js owns one of these.
import * as THREE from 'three';
import { Ribbons, clamp01, line, rnd } from './ribbons.js';
import { warFx } from './fxlevel.js';
import { HUE, STATES, lookOf } from './abilityfamily.js';
import { FORGET, leadOf, reached } from './abilitystate.js';
import * as S from './abilityfxshader.js';
import { boardedParts } from './droids.js';
import { THEATRE } from './heroshipdata.js';
import { boxFit, fitKnown, fitOf } from './shellfit.js';

/** Bounds: whatever happens, no more than this is drawn. */
export const MOST = {
  vertices: 26000,
  shells: 160,
  lesser: 64,
  craft: 90,
  looks: 260,
  puffs: 700,
  engines: 8,
  guns: 22,
  places: 24,
  beams: 40
};
const FADE = { in: 0.3, out: 0.45 }; // seconds
/** Looks of a moment: how long they are drawn, in seconds. */
const BRIEF = { cast: 1.1, launch: 1.5, ionwave: 5 };
const LESSER = new Set([S.STUN, S.RALLY, S.HOOP]);
/** (A battle station is so large that a beam in proportion would light up the whole battle.) */
const lanceWidth = radius => between(radius * 0.045, 18, 180);
const FAINT = new Set(['foils', 'ammo', 'hunt', 'aura', 'lead']); // on for a whole battle: quiet, and the first to give way
const PIXEL = 0.0016; // the least a light is, as a share of how far off it is
const RISE = 0.6; // a wait has begun anew when it jumps to this share of the ability's own

const V = () => new THREE.Vector3();
const [_a, _b, _c, _d, _e, _f] = Array.from({ length: 6 }, V);
const FLAT_X = new THREE.Vector3(1, 0, 0),
  FLAT_Y = new THREE.Vector3(0, 1, 0);
const _turn = new THREE.Matrix4(),
  _q = new THREE.Quaternion();
const between = (x, a, b) => Math.max(a, Math.min(b, x));
/** A steady number from 0 to 1 for two others. */
const chance = (a, b) => {
  const x = Math.sin(a * 127.1 + b * 311.7 + 74.7) * 43758.5453;
  return x - Math.floor(x);
};

/** A ship as it is drawn now: its place and its three ways, from the matrix (shownpose.js says why not from the quaternion). */
class Pose {
  constructor() {
    this.at = V();
    this.fore = V();
    this.left = V();
    this.up = V();
    this.turn = new THREE.Quaternion();
  }
  of(u) {
    const e = u.obj.matrix.elements,
      k = 1 / (Math.hypot(e[0], e[1], e[2]) || 1);
    this.left.set(e[0] * k, e[1] * k, e[2] * k);
    this.fore.set(-e[4] * k, -e[5] * k, -e[6] * k);
    this.up.set(e[8] * k, e[9] * k, e[10] * k);
    this.at.set(e[12], e[13], e[14]);
    this.turn.copy(_q.setFromRotationMatrix(_turn.extractRotation(u.obj.matrix)));
    return this;
  }
  /** The place `x` ahead of the ship's middle, `y` to its left and `z` above it. */
  put(out, x, y, z) {
    return out.copy(this.at).addScaledVector(this.fore, x).addScaledVector(this.left, y).addScaledVector(this.up, z);
  }
}

/**
 * What of a ship's hull the effects need, in units of the map and in the ship's own ways (ahead, left, up). Of this ship and not of its
 * type, and made anew when it changes: before its model has loaded it has next to no size.
 */
export function shapeOf(u, had = null) {
  const box = u.model?.box,
    n = (u.hardpoints?.length || 0) * 100 + (u.engineGlows?.length || 0) * 10 + (u.proxies?.length || 0);
  if (!box || !(u.visualRadius > 0) || !(box.max.y > box.min.y)) return null;
  if (had && had.r === u.visualRadius && had.box === box && had.n === n) return had;
  const k = u.scale || 1,
    long = Math.max(3, ((box.max.y - box.min.y) / 2) * k),
    wide = Math.max(2, ((box.max.x - box.min.x) / 2) * k),
    high = Math.max(1.5, ((box.max.z - box.min.z) / 2) * k),
    size = Math.max(long, wide);
  const s = {
    r: u.visualRadius,
    box,
    n,
    long,
    wide,
    high,
    size,
    x: (-(box.max.y + box.min.y) / 2) * k,
    y: ((box.max.x + box.min.x) / 2) * k,
    z: ((box.max.z + box.min.z) / 2) * k,
    craft: !!(u.isFighter || u.squad),
    cell: between(size * 0.13, 3, 170),
    lamp: between(size * 0.085, 3, 110)
  };
  s.model = u.model.model || null; // (a ship holds a model as it is posed, and that what was loaded)
  s.k = k;
  s.shell = null; // made when it is first drawn (Shells.add)
  s.engines = enginesOf(u, s);
  s.guns = gunsOf(u, s);
  return s;
}

/** The shell round it, as the shader takes it: { x, y, z: its middle, high: its greatest height, long, wide, tall, round: about it }. */
function shellOf(s) {
  const fit = !s.craft && s.model && fitOf(s.model),
    f = fit || boxFit(s.y, -s.x, s.z, s.long, s.wide, s.high),
    m = fit ? s.k : 1,
    high = Math.max(...f.up, ...f.down);
  return {
    x: -f.y * m,
    y: f.x * m,
    z: f.z * m,
    high: high * m,
    long: f.long * m,
    wide: f.wide.map(v => v * m),
    tall: f.up.map((v, i) => Math.round((v / high) * 1023) + Math.min(1, f.down[i] / high) * 0.999),
    round: Math.PI * (Math.max(...f.wide) + high * 0.6) * m
  };
}

function enginesOf(u, s) {
  const all = [],
    add = (l, w) => {
      if (!l || all.some(e => Math.abs(e.y - l.y) + Math.abs(e.z - l.z) < s.size * 0.045)) return;
      all.push({ x: l.x, y: l.y, z: l.z, w });
    },
    usual = between(s.size * (s.craft ? 0.12 : 0.06), 2, 110);
  for (const g of u.engineGlows || []) add(g.local, between(usual * (g.size || 1), 2, 130));
  for (const p of u.proxies || []) if (/engine|^pt?e_/i.test(p.name) && !p.damage) add(p.local, usual);
  // (a mod may hang a light anywhere: an engine is in the after half)
  let out = all.filter(e => e.x < s.x);
  if (!out.length) {
    const x = s.x - s.long * 0.94,
      y = s.wide * 0.34;
    out = s.craft || s.wide < 12 ? [{ x, y: s.y, z: s.z, w: usual }] : [-1, 0, 1].map(k => ({ x, y: s.y + k * y, z: s.z, w: usual }));
  }
  out.sort((a, b) => b.w - a.w);
  return spread(out, MOST.engines);
}

function gunsOf(u, s) {
  const guns = [];
  for (const h of u.hardpoints || []) {
    const l = h.isWeapon && h.local;
    // `own`: it fires only while a volley is on (the engine's modes)
    if (l && (l.x || l.y || l.z)) guns.push({ x: l.x, y: l.y, z: l.z, hp: h, own: !(h.modes & 1) });
  }
  if (!guns.length) for (const k of [-1, 1]) guns.push({ x: s.x + s.long * 0.45, y: s.y + k * s.wide * 0.45, z: s.z, hp: null, own: true });
  guns.sort((a, b) => b.x - a.x);
  const out = spread(guns, MOST.guns);
  // (a volley's own launchers are not lost to the sharing out)
  for (const g of guns) if (g.own && !out.includes(g) && out.length < MOST.guns + 6) out.push(g);
  return out;
}
const spread = (list, most) =>
  list.length <= most ? list : Array.from({ length: most }, (_, i) => list[Math.floor((i * list.length) / most)]);

function ball(across, down) {
  const at = [],
    index = [];
  // the poles are bow and stern, where a grid may run together
  for (let j = 0; j <= down; j++)
    for (let i = 0; i <= across; i++) {
      const a = (i / across) * Math.PI * 2,
        b = (j / down) * Math.PI;
      at.push(Math.sin(b) * Math.sin(a), -Math.cos(b), Math.sin(b) * Math.cos(a));
    }
  for (let j = 0; j < down; j++)
    for (let i = 0; i < across; i++) {
      const k = j * (across + 1) + i,
        l = k + across + 1;
      index.push(k, l, k + 1, k + 1, l, l + 1);
    }
  return [at, index];
}

/** The shells round ships: one ball, drawn once for each. */
class Shells {
  constructor(scene, most) {
    this.most = most;
    this.n = 0;
    this.busy = 0;
    const g = (this.geometry = new THREE.InstancedBufferGeometry()),
      [at, index] = ball(40, 24);
    g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
    g.setIndex(index);
    this.sent = ['spot', 'egg', 'turn', 'what', 'shade', 'wide', 'tall'].map(name => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(most * 4), 4);
      a.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(name, a);
      return a;
    });
    this.arrays = this.sent.map(a => a.array);
    g.instanceCount = 0;
    this.material = new THREE.ShaderMaterial({
      uniforms: { time: { value: 0 } },
      vertexShader: S.shellVertex,
      fragmentShader: S.shellFragment,
      transparent: true,
      depthWrite: false,
      side: THREE.FrontSide,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor
    });
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4.6;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  /** A shell of `kind` round the ship in `pose`; `grow`: how much wider than its shield. */
  add(pose, s, kind, power, age, hue, own, grow = 1) {
    if (this.n >= this.most || !(power > 0.01)) return;
    // what was done to ships, or helps them all, never takes the place of what a ship does itself
    if (LESSER.has(kind) && this.lesser++ >= MOST.lesser) return;
    // (nor do craft take the place of ships)
    if (s.craft && this.craft++ >= MOST.craft) return;
    if (!s.shell) {
      // one hull measured at a time, that a fleet that raises its shields at once is no jolt
      const now = performance.now(),
        slow = !s.craft && s.model && !fitKnown(s.model);
      if (slow && now < this.busy) return;
      s.shell = shellOf(s);
      if (slow) this.busy = now + 120;
    }
    const k = this.n++ * 4,
      [spot, egg, turn, what, shade, wide, tall] = this.arrays,
      f = s.shell;
    pose.put(_f, f.x, f.y, f.z);
    spot[k] = _f.x;
    spot[k + 1] = _f.y;
    spot[k + 2] = _f.z;
    spot[k + 3] = 1;
    egg[k] = f.high * grow;
    egg[k + 1] = f.long * grow;
    egg[k + 2] = 0;
    egg[k + 3] = s.cell;
    turn[k] = pose.turn.x;
    turn[k + 1] = pose.turn.y;
    turn[k + 2] = pose.turn.z;
    turn[k + 3] = pose.turn.w;
    what[k] = kind;
    what[k + 1] = power;
    what[k + 2] = Math.max(6, Math.round(f.round / s.cell)); // cells round it, whole ones
    what[k + 3] = 0;
    shade[k] = Math.min(age, 60);
    shade[k + 1] = hue;
    shade[k + 2] = own;
    shade[k + 3] = 0;
    for (let i = 0; i < 4; i++) {
      wide[k + i] = f.wide[i] * grow;
      tall[k + i] = f.tall[i];
    }
  }

  end(time) {
    this.geometry.instanceCount = this.n;
    this.mesh.visible = this.n > 0;
    if (!this.n) return;
    this.material.uniforms.time.value = time;
    for (const a of this.sent) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, this.n * 4);
      a.needsUpdate = true;
    }
  }

  dispose() {
    this.mesh.removeFromParent();
    this.geometry.dispose();
    this.material.dispose();
  }
}

export class AbilityFx {
  constructor(scene) {
    this.light = new Ribbons(scene, MOST.vertices, S.ribbonVertex, S.ribbonFragment);
    this.shells = new Shells(scene, MOST.shells);
    this.clock = 0;
    this.frame = 0;
    this.warm = 3; // frames in which both shaders draw something too small to see, so that none is made in mid-battle
    this.looks = []; // what is drawn: { u, look, hue, k: how far it has come up, age, ... }
    this.spare = [];
    this.of = new Map(); // a ship -> its looks
    this.shapes = new WeakMap();
    this.waits = new WeakMap(); // an ability -> the wait it had
    this.rows = [];
    this.heard = -99;
    this.places = []; // pings and weakened areas: { x, y, r, look, hue, age, last }
    this.beams = Array.from({ length: MOST.beams }, () => ({ kind: '', a: null, b: null, from: V(), to: V() }));
    this.nBeams = 0;
    this.puffs = Array.from({ length: MOST.puffs }, () => ({ at: V(), way: V(), age: 1, life: 0, size: 1, hue: 0, drag: 0 }));
    this.nextPuff = 0;
    this.livePuffs = 0;
    this.pose = new Pose();
    this.path = line(12);
    this.stats = { worst: 0, last: 0, looks: 0 };
    this.hidden = true;
    this.help = (u, state) => u.obj?.visible && this.has(u, STATES[state].look, STATES[state].hue);
    this.lead1 = (u, reach) => {
      if (u.hyper || !u.obj?.visible) return;
      this.has(u, 'lead', STATES.lead.hue, reach);
      reached(this.world, u, 'lead', reach, this.help);
    };
  }

  /** What the battle says of ships (abilitystate.js); it holds until the next word. */
  told(rows) {
    this.rows = Array.isArray(rows) ? rows.filter(r => r?.[0] && STATES[r[1]]) : [];
    this.fresh = true;
  }

  /**
   * One of the battle's beams (render.js); true when it is drawn here. Told each frame, before `update`.
   */
  beam(b, from, to) {
    if (!this.on) return false;
    const kind =
      b.kind === 'tractor' || b.kind === 'superlaser'
        ? b.kind
        : b.a?.abilities?.some(st => st.active && st.def.kind === 'LEECH_SHIELDS') && b.width === 12
          ? 'leech'
          : b.width === 14 && b.a?.abilities?.some(st => st.active && st.def.kind === 'ENERGY_WEAPON')
            ? 'proton'
            : b.width === 6 && b.color?.[1] === 1 && b.a?.abilities?.some(st => st.def.kind === 'CORRUPT_SYSTEMS')
              ? 'hack'
              : '';
    if (!kind || this.nBeams >= MOST.beams) return false;
    const o = this.beams[this.nBeams++];
    o.kind = kind;
    o.a = b.a;
    o.b = b.b;
    o.from.copy(from);
    o.to.copy(to);
    return true;
  }

  get on() {
    return warFx('abilities');
  }

  /** A storm at a place (storm.js), told four times a second: the circle that closes before it, or the storm itself. */
  storm(x, y, r, open, k) {
    let p = this.places.find(q => q.look === 'storm' && q.x === x && q.y === y);
    if (!p && this.places.length < MOST.places) this.places.push((p = { x, y, r, look: 'storm', hue: HUE.ion, age: 0, last: 0, key: '' }));
    if (p) Object.assign(p, { open, k, last: p.age + 0.7 });
  }

  /** Whether the mod's particle for an ability gives way to ours. */
  replaces(st) {
    return this.on && !!st && !st.def.skill && lookOf(st.def).look === 'flares';
  }

  /** The engine's own flash for an ability, which it draws as one white ball. True when it is drawn here instead. */
  flash(x, y, z, size, color) {
    if (!this.on) return false;
    if (color === 0x66ccff || color === 0xfff0a0 || color === 0xff5533) return true; // a ping, a charge let go, a self-destruct: drawn from their state
    if (color !== 0xff66cc) return false;
    if (this.places.length < MOST.places) this.places.push({ x, y, r: size, look: 'field', hue: HUE.magenta, age: 0, last: 2.2, key: '' });
    return true;
  }

  /** How many looks there may be for one more of this kind: craft, and what is on all battle long, leave some for the ships. */
  room(u, look) {
    return FAINT.has(look) ? MOST.looks * 0.6 : u.isFighter || u.squad ? MOST.looks * 0.7 : MOST.looks;
  }
  /** Whether a ship's shield is drawn here (render.js: else the engine's own is). */
  shields(u) {
    return this.on && (this.of.has(u) || this.looks.length < this.room(u, ''));
  }

  /** `u` has this look in this frame. */
  has(u, look, hue, value = 0, other = null, min = 1) {
    let list = this.of.get(u),
      o = null;
    if (list) for (const x of list) if (x.look === look) o = x;
    if (!o) {
      if (this.looks.length >= this.room(u, look)) return null;
      if (!list) this.of.set(u, (list = []));
      o = this.spare.pop() || {};
      o.u = u;
      o.look = look;
      o.k = o.age = o.seed = 0;
      o.stage = 0;
      o.own = Math.random() * 0.98;
      o.last = BRIEF[look] || 0;
      list.push(o);
      this.looks.push(o);
    }
    o.hue = hue;
    o.value = value;
    o.other = other;
    o.min = min;
    o.seen = this.frame;
    return o;
  }

  update(dt, camera, world) {
    if (!warFx('abilities') || !world) return this.hide();
    const t0 = performance.now();
    this.hidden = false;
    this.frame++;
    this.clock += dt;
    this.world = world;
    this.scan(world);
    const { light, shells } = this;
    light.begin(dt, camera);
    shells.n = shells.lesser = shells.craft = 0;
    this.draw(dt);
    this.drawPlaces(dt, world);
    this.drawBeams();
    this.nBeams = 0;
    this.drawPuffs(dt);
    if (this.warm > 0) {
      this.warm--;
      camera
        .getWorldDirection(_a)
        .multiplyScalar(camera.near * 3 + 1)
        .add(light.cam);
      light.square(_a, 1e-5, S.GLOW, 0.01, 0, 0);
      this.pose.at.copy(_a);
      shells.add(this.pose, SPECK, S.FLOW, 0.02, 0, 0, 0);
    }
    light.end();
    shells.end(light.time);
    this.stats.last = performance.now() - t0;
    if (this.stats.last > this.stats.worst) this.stats.worst = this.stats.last;
    this.stats.looks = this.looks.length;
  }

  hide() {
    this.nBeams = 0;
    if (this.hidden) return;
    this.hidden = true;
    for (const o of this.looks) this.drop(o);
    this.looks.length = this.places.length = 0;
    this.of.clear();
    for (const p of this.puffs) p.life = 0;
    this.light.mesh.visible = this.shells.mesh.visible = false;
  }

  drop(o) {
    o.u = o.other = o.def = null;
    if (this.spare.length < MOST.looks) this.spare.push(o);
  }

  // ---- what is on ----

  scan(world) {
    const viewer = world.viewer;
    for (const u of world.units) {
      if (u.dead || u.hyper || !u.obj?.visible) continue;
      const list = u.abilities;
      if (list?.length)
        for (const st of list) {
          const def = st.def;
          if (def.skill) continue; // (a mode's own abilities: abilitylooks.js)
          const { look, hue } = lookOf(def);
          if (!look) continue;
          if (BRIEF[look] || !(def.toggle || def.duration > 0)) {
            // of a moment: its wait has just begun
            const was = this.waits.get(st),
              now = st.cooldown || 0;
            this.waits.set(st, now);
            if (was !== undefined && now > was + 0.5 && now >= def.recharge * RISE * 0.5 && this.leads(u)) {
              const o = this.has(u, look, hue);
              if (o) o.def = def;
            }
            continue;
          }
          if (!st.active) continue;
          // one mark for a squadron, but every craft's own engines and shields
          if (u.squad && (look === 'hunt' || look === 'flares') && !this.leads(u)) continue;
          if (look === 'cloak' && viewer && !this.shows(u, viewer)) continue;
          const o = this.has(u, look, hue, def.duration > 0 && Number.isFinite(def.duration) ? st.timer : -1);
          if (o) (o.span = def.duration), (o.def = def);
        }
      if (u.ionUntil > world.time + 0.3 && !u.isFighter && !u.squad) this.has(u, 'stun', HUE.ion);
      if (isSwarm(u)) this.has(u, 'droids', u.heals ? HUE.green : HUE.ion, reachOf(u));
    }
    if (this.fresh) this.heard = world.time;
    this.fresh = false;
    if (world.time - this.heard > FORGET || world.time < this.heard - 1) this.rows.length = 0;
    for (const [u, state, value, other] of this.rows) {
      if (u.dead || u.hyper || !u.obj?.visible) continue;
      const { look, hue } = STATES[state];
      this.has(u, look, hue, value, other || null);
      reached(world, u, state, value, this.help);
    }
    leadOf(world, this.lead1);
    for (let i = 0; i < this.nBeams; i++) {
      const { kind, b } = this.beams[i];
      if (!b?.obj?.visible) continue;
      if (kind === 'tractor') this.has(b, 'grip', HUE.blue);
      else if (kind === 'leech') this.has(b, 'drained', HUE.blue, 0, this.beams[i].a);
    }
    for (const r of world.reveals || []) {
      const left = r.until - world.time;
      if (!(left > 0 && left < 16) || r.playerOnly !== undefined || !(r.r > 0)) continue;
      if (viewer && r.team !== viewer.team) continue;
      let p = null;
      for (const q of this.places) if (q.look === 'ping' && q.x === r.x && q.y === r.y && q.until === r.until) p = q;
      if (!p && this.places.length < MOST.places)
        this.places.push(
          (p = { x: r.x, y: r.y, r: r.r, look: 'ping', hue: HUE.cyan, until: r.until, age: Math.max(0, 15 - left), last: 0 })
        );
      if (p) p.seen = this.frame;
    }
  }

  leads(u) {
    return !u.squad || u.squad.fighters?.[0] === u;
  }
  shows(u, viewer) {
    return u.player?.team === viewer.team || !u.cloaked;
  }

  // ---- drawing ----

  draw(dt) {
    const { looks } = this;
    let kept = 0;
    for (const o of looks) {
      const { u } = o;
      o.age += dt;
      const brief = o.last > 0,
        on = brief ? o.age < o.last : o.seen === this.frame,
        gone = u.dead || !u.obj?.parent;
      o.k = clamp01(o.k + (on ? dt / FADE.in : -dt / FADE.out));
      if (gone || (!on && (o.k <= 0 || brief))) {
        const list = this.of.get(u);
        if (list) {
          const i = list.indexOf(o);
          if (i >= 0) list.splice(i, 1);
          if (!list.length) this.of.delete(u);
        }
        this.drop(o);
        continue;
      }
      looks[kept++] = o;
      if (!u.obj.visible || u.hyper) continue;
      const had = this.shapes.get(u),
        s = shapeOf(u, had);
      if (!s) continue;
      if (s !== had) this.shapes.set(u, s);
      this.pose.of(u);
      const far = this.light.cam.distanceTo(this.pose.at);
      // a craft far off is a dot, and so is what it wears
      if (s.craft && far > 9000) continue;
      this.far = far;
      this[o.look]?.(o, s, o.k * o.k * (3 - 2 * o.k), dt);
    }
    looks.length = kept;
  }

  /** A width for a ribbon of about `w`, and never thinner than can be seen from here. */
  thin(w) {
    return THIN[between(Math.round(Math.max(w, this.far * PIXEL * 1.5)), 1, 120)];
  }

  /** A light at a place on the ship, never smaller than can be seen, and before the hull it sits on. */
  lamp(x, y, z, r, hue, power, star = 0) {
    this.pose.put(_a, x, y, z);
    this.glow(_a, r, hue, power, star);
  }
  glow(p, r, hue, power, star = 0) {
    _d.subVectors(this.light.cam, p);
    const far = _d.length() || 1,
      size = Math.max(r, far * PIXEL * 3.2);
    _e.copy(p).addScaledVector(_d, Math.min(0.2, (size * 0.7) / far));
    this.light.square(_e, size, S.GLOW, power, star, hue);
  }

  plumes(o, s, power, length, hue, wide = 1) {
    const { pose, path, light } = this,
      surge = Math.exp(-o.age * 2.4);
    for (let i = 0; i < s.engines.length; i++) {
      const e = s.engines[i],
        flick = 0.93 + 0.07 * Math.sin(this.clock * 31 + i * 2.1 + o.own * 40),
        w = Math.max(e.w * wide, this.far * PIXEL * (s.craft && s.size < 20 ? 2.4 : 3.6)) * (1 + surge * 0.6),
        l = Math.max(length, this.far * (s.size < 20 ? 0.028 : 0.05)) * (0.55 + 0.45 * power) * (1 + surge * 0.7) * flick;
      for (let k = 0; k < 5; k++) pose.put(path[k], e.x - (l * k) / 4, e.y, e.z);
      this.wide = w;
      light.ribbon(path, 5, PLUME_WIDTH[between(Math.round(w), 1, 150)], S.PLUME, power * 1.15, hue + chance(i, o.own) * 0.98);
      this.lamp(e.x - w * 0.3, e.y, e.z, w * (2.6 + surge * 2), hue, power * (0.75 + surge * 0.8), 0.5 + surge);
    }
  }

  engines(o, s, k) {
    this.plumes(o, s, k, between(s.long * (s.craft ? 2.4 : 1.1), 34, 1200), o.hue, s.craft ? 1.25 : 1.15);
    if (s.craft) return;
    // light that streams past the hull
    const { pose, path, light } = this;
    for (let i = 0; i < 8; i++) {
      const t = (this.clock * 0.85 + i * 0.137 + o.own) % 1,
        side = i % 2 ? 1 : -1,
        x = s.x + s.long * (1.15 - 2.7 * t),
        y = s.y + side * s.wide * (1.04 + 0.16 * chance(i, 3)),
        z = s.z + s.high * (chance(i, 5) - 0.3);
      pose.put(path[0], x, y, z);
      pose.put(path[1], x - s.long * 0.42, y, z);
      light.ribbon(path, 2, this.thin(s.lamp * 0.16), S.BEAM, k * Math.sin(Math.PI * t) * 0.55, o.hue + 0.3);
    }
    if (o.age < 1.6) this.shells.add(pose, s, S.HOOP, k * (1 - o.age / 1.6), o.age * 0.9, o.hue, o.own);
  }

  /** S-foils locked for speed, for as long as the pilot likes: thin threads from the wing tips. */
  foils(o, s, k) {
    if (this.far > 3500) return;
    const { pose, path, light } = this;
    for (const side of [-1, 1]) {
      pose.put(path[0], s.x - s.long * 0.5, s.y + side * s.wide * 0.9, s.z);
      pose.put(path[1], s.x - s.long * 3.4, s.y + side * s.wide * 0.9, s.z);
      light.ribbon(path, 2, this.thin(1), S.PLUME, k * 0.5, o.hue + 0.2);
    }
  }

  gunLit(g) {
    return !g.hp || (g.hp.alive && !(g.hp.health <= 0));
  }

  guns(o, s, k, dt, hue = o.hue) {
    const { pose, path, light } = this,
      many = s.guns.length;
    for (let i = 0; i < many; i++) {
      const g = s.guns[i];
      if (!this.gunLit(g)) continue;
      const beat = 0.72 + 0.28 * Math.sin(this.clock * 7 + i * 1.7);
      this.lamp(g.x, g.y, g.z, s.lamp * (s.craft ? 2.2 : 1.7), hue, k * beat * 1.25, 0.6);
    }
    if (s.craft) return;
    // power runs from the reactor to the guns
    for (let i = 0; i < Math.min(8, many); i++) {
      const g = s.guns[Math.floor(((i + 0.5) * many) / Math.min(8, many))];
      if (!this.gunLit(g)) continue;
      const x = s.x - s.long * 0.45,
        z = s.z + s.high * 0.6,
        lift = s.high * 0.35 + s.size * 0.05;
      for (let j = 0; j < 7; j++) {
        const t = j / 6;
        pose.put(path[j], x + (g.x - x) * t, s.y + (g.y - s.y) * t, z + (g.z - z) * t + lift * Math.sin(Math.PI * t));
      }
      light.ribbon(path, 7, this.thin(s.lamp * 0.2), S.STREAM, k * 1.2, hue + chance(i, o.own) * 0.98);
    }
  }

  /** Each gun in turn, from bow to stern, and a fin of light out from it. */
  salvo(o, s, k, dt, hue = o.hue) {
    const { pose, path, light } = this,
      many = s.guns.length;
    for (let i = 0; i < many; i++) {
      const g = s.guns[i];
      if (!this.gunLit(g)) continue;
      const t = (this.clock * 1.15 - (i / many) * 0.85 + o.own + 10) % 1,
        flare = Math.exp(-t * 5),
        side = g.y - s.y < 0 ? -1 : 1;
      this.lamp(g.x, g.y, g.z, s.lamp * (1.2 + flare * 2), hue, k * (0.6 + flare * 1.3), 0.4 + flare);
      if (s.craft) continue;
      const mid = Math.abs(g.y - s.y) < s.wide * 0.1,
        far = s.size * 0.42 * (0.5 + flare);
      pose.put(path[0], g.x, g.y, g.z);
      pose.put(path[1], g.x + (mid ? far : far * 0.25), g.y + (mid ? 0 : side * far), g.z);
      light.ribbon(path, 2, this.thin(s.lamp * 0.6), S.FIN, k * (0.45 + flare * 1.3), hue + 0.4);
    }
  }

  strike(o, s, k, dt) {
    this.plumes(o, s, k, between(s.long * (s.craft ? 2 : 0.9), 30, 1000), HUE.gold, 1.15);
    this.guns(o, s, k, dt, HUE.gold);
  }

  broadside(o, s, k, dt) {
    this.salvo(o, s, k, dt);
    this.guns(o, s, k * 0.7, dt, HUE.gold);
    if (o.age < 1.4) this.ring(s, o.age / 1.4, s.size * 2.1, o.hue, 1.1);
  }

  /** A ring that runs out from the ship on the plane it flies in. */
  ring(s, t, r, hue, power) {
    if (t >= 1) return;
    const out = 1 - (1 - t) * (1 - t);
    this.pose.put(_a, s.x, s.y, s.z);
    this.light.square(_a, Math.max(1, Math.max(r, this.far * 0.05) * out), S.WAVE, power * (1 - t) * 1.2, t, hue + 0.37, FLAT_X, FLAT_Y);
  }

  /** A volley of rockets: its launchers flare, and rings leave them. */
  volley(o, s, k) {
    const { light } = this,
      some = s.guns.some(g => g.own && this.gunLit(g));
    for (let i = 0; i < s.guns.length; i++) {
      const g = s.guns[i];
      if ((some && !g.own) || !this.gunLit(g)) continue;
      const t = (this.clock * 2.4 + chance(i, 7)) % 1;
      this.lamp(g.x, g.y, g.z, s.lamp * 3.4, o.hue, k * (1.3 + 0.4 * Math.sin(this.clock * 23 + i)), 0.9);
      this.pose.put(_a, g.x, g.y, g.z);
      light.square(_a, s.lamp * (1 + 6.5 * t), S.WAVE, k * (1 - t) * 1.8, t, HUE.red + chance(i, 2) * 0.9);
    }
    if (!s.craft && o.age < 0.9) this.ring(s, o.age / 0.9, s.size * 1.6, o.hue, 1.5);
  }

  /** A charge gathers in the guns, is let go, and they burn white. */
  overload(o, s, k) {
    const { pose, path, light } = this,
      charge = Math.max(0.1, (o.span || 5) - 3), // (abilities.js: a BLAST lasts its charge and three seconds)
      t = o.value >= 0 ? clamp01((o.span - o.value) / charge) : clamp01(o.age / charge),
      many = Math.min(s.guns.length, 10);
    if (t >= 1 && !o.stage) {
      o.stage = 1;
      o.seed = o.age;
    }
    const after = o.stage ? o.age - o.seed : -1;
    for (let i = 0; i < many; i++) {
      const g = s.guns[Math.floor((i * s.guns.length) / many)];
      if (!this.gunLit(g)) continue;
      if (after >= 0) {
        this.lamp(g.x, g.y, g.z, s.lamp * (1.6 + 2.6 * Math.exp(-after * 4)), HUE.gold, k * (1 + 0.8 * Math.exp(-after * 4)), 1);
        continue;
      }
      this.lamp(g.x, g.y, g.z, s.lamp * (1 + 2.4 * t * t), o.hue, k * (0.6 + t), 0.3 + t);
      // motes drawn in from all round
      for (let j = 0; j < 2; j++) {
        const p = (this.clock * (0.9 + t) + chance(i, j)) % 1,
          a = chance(i * 3 + j, Math.floor(this.clock * (0.9 + t) + chance(i, j))) * 6.283,
          far = s.lamp * 7 * (1 - p),
          back = Math.min(far + s.lamp * 2.4, s.lamp * 7);
        pose.put(path[0], g.x + Math.cos(a) * back, g.y + Math.sin(a) * back, g.z + back * 0.4);
        pose.put(path[1], g.x + Math.cos(a) * far, g.y + Math.sin(a) * far, g.z + far * 0.4);
        light.ribbon(path, 2, this.thin(s.lamp * 0.24), S.BEAM, k * p * (0.7 + 0.8 * t), o.hue + 0.5);
      }
    }
    if (after >= 0 && after < 0.9) this.ring(s, after / 0.9, s.size * 1.9, HUE.gold, 1.5);
  }

  ammo(o, s, k) {
    if (this.far > 2500 && s.craft) return;
    const up = Math.exp(-o.age * 1.5);
    for (let i = 0; i < s.guns.length; i++) {
      const g = s.guns[i];
      if (this.gunLit(g)) this.lamp(g.x, g.y, g.z, s.lamp * (0.5 + up * 1.4), o.hue, k * (0.35 + up), up);
    }
  }

  shields(o, s, k) {
    this.shells.add(this.pose, s, S.FLOW, k, o.age, o.hue, o.own);
  }
  barrier(o, s, k) {
    this.shells.add(this.pose, s, S.WALL, k, o.age, o.hue, o.own, 1.06);
  }
  plates(o, s, k) {
    this.shells.add(this.pose, s, S.PLATES, k, o.age, o.hue, o.own, 0.98);
  }
  cloak(o, s, k) {
    this.shells.add(this.pose, s, S.CLOAK, k, o.age, o.hue, o.own);
  }
  weak(o, s, k) {
    this.shells.add(this.pose, s, S.CRACK, k, o.age, o.hue, o.own);
  }
  hack(o, s, k) {
    this.shells.add(this.pose, s, S.GLITCH, k, o.age, o.hue, o.own);
  }
  /**
   * Ion hits: small arcs that jump about the hull, near its guns. No shell: nearly every ship is hit by ions at some time, and it
   * looked like a shield round all of them (the owner, 2026-12-27).
   */
  stun(o, s, k) {
    if (this.far > 14000) return;
    const { pose, path, light } = this,
      many = Math.min(5, 2 + Math.floor(s.size / 250)),
      reach = between(s.size * 0.09, 6, 90);
    for (let i = 0; i < many; i++) {
      const beat = this.clock * 7 + chance(i, o.own) * 9,
        tick = Math.floor(beat),
        left = 1 - (beat - tick);
      if (chance(i * 5 + 1, tick) < 0.3) continue; // (dark between two)
      const g = s.guns[Math.floor(chance(i * 5 + 2, tick) * s.guns.length)],
        a = chance(i * 5 + 3, tick) * 6.283,
        z = g.z + s.lamp * 0.5;
      for (let j = 0; j < 6; j++) {
        const t = j / 5 - 0.5,
          off = (chance(i * 31 + j, tick) - 0.5) * reach * 0.55;
        pose.put(path[j], g.x + Math.cos(a) * reach * 2 * t - Math.sin(a) * off, g.y + Math.sin(a) * reach * 2 * t + Math.cos(a) * off, z);
      }
      light.ribbon(path, 6, this.thin(s.lamp * 0.13), S.BEAM, k * left * 1.7, o.hue + 0.5);
    }
  }
  buzz(o, s, k) {
    this.shells.add(this.pose, s, S.STUN, k * 0.8, o.age, o.hue, o.own, 0.95);
  }
  /**
   * A field over a part of the battle: a ring on the plane, and six thin arches that turn slowly over it, with nothing between them, so that
   * the ships inside stay clear to see and nobody takes it for a ship's own shield. It turns from teal to gold to red as it weakens, its
   * arches fall away one by one, and it flares when it is hit.
   */
  theatre(o, s, k) {
    const { path, light } = this,
      left = clamp01(o.value / 100),
      R = THEATRE.radius,
      hue = left > 0.5 ? o.hue : left > 0.25 ? HUE.gold : HUE.red;
    if (o.had > o.value) o.hit = this.clock;
    o.had = o.value;
    const flare = Math.exp(-(this.clock - (o.hit ?? -9)) * 3),
      power = k * (0.45 + 0.7 * flare),
      many = Math.max(2, Math.ceil(left * 6));
    _b.set(this.pose.at.x, this.pose.at.y, 0);
    light.square(_b, R, S.PING, k * (0.55 + 0.5 * flare), 1, hue, FLAT_X, FLAT_Y);
    if (flare > 0.05) light.square(_b, R, S.WAVE, k * flare * 0.7, 1 - flare, hue + 0.4, FLAT_X, FLAT_Y);
    if (o.age < 1.2) light.square(_b, R * (o.age / 1.2), S.WAVE, k * 1.4 * (1 - o.age / 1.2), o.age / 1.2, hue + 0.2, FLAT_X, FLAT_Y);
    const up = clamp01(o.age / 1.2); // the arches rise from the ring
    for (let i = 0; i < many; i++) {
      const a = (i / many) * Math.PI + this.clock * 0.07;
      for (let half = 0; half < 2; half++) {
        for (let j = 0; j < 8; j++) {
          const b = (j / 7) * (Math.PI / 2) * up,
            c = Math.cos(b) * R * (half ? -1 : 1);
          path[j].set(_b.x + Math.cos(a) * c, _b.y + Math.sin(a) * c, Math.sin(b) * R * 0.42);
        }
        light.ribbon(path, 8, this.thin(9), S.BEAM, power, hue + 0.3);
      }
    }
  }
  /** Droids aboard: fire and sparks at each hard point they hold, and a ring that runs out from it. */
  breach(o, s, k, dt) {
    const { light } = this,
      r = between(s.size * 0.12, 9, 130);
    o.seed -= dt;
    const spark = o.seed <= 0 && o.seen === this.frame && this.far < 12000;
    if (spark) o.seed = 0.05;
    const parts = boardedParts(o.u, o.value);
    if (!parts.length) parts.push({ local: s }); // (a page that doesn't know the part: the ship's middle)
    for (const { local: l } of parts) {
      const t = (this.clock * 0.9 + o.own) % 1;
      this.lamp(l.x, l.y, l.z, r * 1.3, HUE.red, k * (0.8 + 0.5 * Math.sin(this.clock * 19)), 0.8);
      this.pose.put(_a, l.x, l.y, l.z);
      light.square(_a, Math.max(r * (1 + 2.5 * t), this.far * 0.02 * t), S.WAVE, k * (1 - t) * 1.8, t, o.hue + 0.3);
      if (!spark) continue;
      const p = this.puff(rnd(0.3, 0.8), r * rnd(0.15, 0.35), o.hue, 2);
      this.pose.put(p.at, l.x, l.y, l.z);
      p.way.copy(this.pose.up).multiplyScalar(r * rnd(0.6, 2));
      p.way.x += rnd(-1, 1) * r;
      p.way.y += rnd(-1, 1) * r;
    }
  }
  drained(o, s, k) {
    this.shells.add(this.pose, s, S.DRAIN, k, o.age, o.hue, o.own);
  }
  grip(o, s, k) {
    this.shells.add(this.pose, s, S.HOOP, k * 0.8, o.age * 1.3, o.hue, o.own);
  }
  leech(o, s, k) {
    this.shells.add(this.pose, s, S.FLOW, k * 0.75, o.age, o.hue, o.own);
  }

  /** The ship that holds another: its projectors (the beam: drawBeams). */
  tractor(o, s, k) {
    for (const side of [-1, 1]) this.lamp(s.x + s.long * 0.7, s.y + side * s.wide * 0.35, s.z, s.lamp * 1.3, o.hue, k * 0.9, 0.5);
    if (!s.craft && o.age < 1.4) this.shells.add(this.pose, s, S.HOOP, k * (1 - o.age / 1.4), o.age, o.hue, o.own);
  }
  proton(o, s, k) {
    this.lamp(s.x + s.long * 0.95, s.y, s.z, s.lamp * (2.2 + 0.5 * Math.sin(this.clock * 17)), o.hue, k * 1.2, 1);
  }

  well(o, s, k) {
    const r = between(s.size * 2.5, 320, 2600);
    this.pose.put(_a, s.x, s.y, 0);
    _a.z = this.pose.at.z - s.high * 0.4;
    this.light.square(_a, r * (0.75 + 0.25 * k), S.WELL, k, 0, o.hue + o.own, FLAT_X, FLAT_Y);
    // the field stands over the disc as a few arcs that lean in
    const { path, light } = this;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * 6.2832 + this.clock * 0.22,
        t = (this.clock * 0.45 + i * 0.37) % 1;
      for (let j = 0; j < 7; j++) {
        const v = j / 6,
          far = r * 0.93 * (1 - v);
        path[j].set(_a.x + Math.cos(a + v * 0.9) * far, _a.y + Math.sin(a + v * 0.9) * far, _a.z + r * 0.2 * Math.sin(Math.PI * v));
      }
      light.ribbon(path, 7, this.thin(r * 0.008), S.STREAM, k * (0.5 + 0.4 * Math.sin(Math.PI * t)), o.hue + chance(i, 1) * 0.9);
    }
    this.lamp(s.x, s.y, s.z + s.high, s.lamp * 2.4, o.hue, k * 0.8, 0.5);
  }

  flares(o, s, k, dt) {
    if (this.far > 7000) return;
    o.seed -= dt;
    if (o.seed > 0 || o.seen !== this.frame) return;
    o.seed = 0.07;
    const fly = o.u.squad?.fighters || [o.u],
      from = fly[Math.floor(Math.random() * Math.min(4, fly.length))];
    if (!from || from.dead || !from.obj?.visible) return;
    this.pose.of(from);
    const p = this.puff(rnd(0.9, 1.7), Math.max(5, s.size * 0.55), HUE.gold, 1.3);
    this.pose.put(p.at, -s.long, 0, 0);
    p.way
      .copy(this.pose.fore)
      .multiplyScalar(-rnd(10, 40))
      .addScaledVector(this.pose.left, (Math.random() < 0.5 ? -1 : 1) * rnd(40, 120))
      .addScaledVector(this.pose.up, rnd(-70, 20));
    p.trail = 1;
  }

  hunt(o, s, k) {
    const first = Math.exp(-o.age * 1.6),
      r = Math.max(s.size * 2.1, this.far * 0.007) * (1 + first * 0.8);
    this.pose.put(_a, 0, 0, 0);
    this.light.square(_a, r, S.MARK, k * (0.16 + first * 0.9), 0, o.hue);
  }

  mark(o, s, k) {
    const near = clamp01(o.age / 0.5),
      r = Math.max(s.size * 1.5, this.far * 0.02) * (1.7 - 0.7 * near * (2 - near));
    this.pose.put(_a, s.x, s.y, s.z);
    _d.subVectors(this.light.cam, _a);
    _a.addScaledVector(_d, Math.min(0.4, (s.size * 0.9) / (_d.length() || 1)));
    this.light.square(_a, r, S.MARK, k * 1.25, near, o.hue);
  }

  lame(o, s, k, dt) {
    for (const e of s.engines) this.lamp(e.x, e.y, e.z, e.w * 1.8, HUE.red, k * (Math.random() < 0.4 ? 0.9 : 0.15), 0.8);
    this.spark(o, s, dt, 0.09, HUE.gold, true);
  }

  // ---- an officer's help ----

  lead(o, s, k) {
    if (!(o.value > 0)) return;
    this.pose.put(_a, 0, 0, 0);
    this.light.square(_a, o.value, S.AURA, k * 0.55, 0, o.hue, FLAT_X, FLAT_Y);
  }
  aura(o, s, k) {
    // two small chevrons over the stern: this ship is in reach
    if (this.far > 9000) return;
    this.pose.put(_a, s.x - s.long * 0.5, s.y, s.z + s.high);
    this.glowSquare(_a, between(s.size * 0.09, 7, 46), S.CHEVRON, k * (0.42 + 0.12 * Math.sin(this.clock * 2)), o.hue);
  }
  glowSquare(p, r, kind, power, hue) {
    this.light.square(p, Math.max(r, this.far * PIXEL * 3), kind, power, 0, hue + 0.2);
  }
  rallier(o, s, k) {
    const far = o.value > 0 ? o.value : 7000;
    if (o.age < 2.4) this.ring(s, o.age / 2.4, far, o.hue, 1.5);
    this.rally(o, s, k);
  }
  rally(o, s, k) {
    this.shells.add(this.pose, s, S.RALLY, k * 0.95, o.age, o.hue, o.own, 1.04);
    for (let i = 0; i < 3; i++) {
      const t = (this.clock * 0.55 + i / 3 + o.own) % 1;
      this.pose.put(_a, s.x, s.y, s.z + s.high);
      _a.addScaledVector(this.light.up, s.size * (0.25 + 0.75 * t));
      this.glowSquare(_a, between(s.size * 0.17, 10, 110), S.CHEVRON, k * Math.sin(Math.PI * t) * 1.1, o.hue);
    }
  }
  mend(o, s, k, dt) {
    this.shells.add(this.pose, s, S.HOOP, k * 1.15, o.age, o.hue, o.own);
    this.spark(o, s, dt, 0.035, HUE.green, false);
  }
  aid(o, s, k, dt) {
    this.shells.add(this.pose, s, S.HOOP, k * 0.7, o.age, o.hue, o.own);
    this.spark(o, s, dt, 0.12, HUE.green, false);
  }
  supplier(o, s, k, dt) {
    if (o.age < 2) this.ring(s, o.age / 2, 3200, o.hue, 1.4);
    this.supply(o, s, k, dt);
  }
  supply(o, s, k) {
    this.shells.add(this.pose, s, S.HOOP, k, o.age * 1.6, HUE.gold, o.own);
    const { path, light } = this;
    for (let i = 0; i < 7; i++) {
      // crates of light come down to the hangars
      const t = (this.clock * 0.9 + chance(i, o.own)) % 1,
        x = s.x + s.long * (chance(i, 1) * 1.4 - 0.7),
        y = s.y + s.wide * (chance(i, 2) - 0.5),
        z = s.z + s.high + s.size * 0.9 * (1 - t);
      this.pose.put(path[0], x, y, z);
      this.pose.put(path[1], x, y, z + s.size * 0.2);
      light.ribbon(path, 2, this.thin(s.lamp * 0.2), S.PLUME, k * Math.sin(Math.PI * t), HUE.green + 0.4);
    }
  }
  jump(o, s, k) {
    if (o.age < 1.6) this.ring(s, o.age / 1.6, s.size * 3, o.hue, 1.5);
    this.shells.add(this.pose, s, S.HOOP, k * Math.max(0, 1 - o.age / 2.4), o.age * 1.8, o.hue, o.own);
  }

  /** Droids at work in a place: what is mended there. */
  droids(o, s, k, dt) {
    const r = between(o.value || 300, 60, 1500);
    this.pose.put(_a, 0, 0, 0);
    this.light.square(_a, r, S.PING, k * 0.55, 1, o.hue + 0.2, FLAT_X, FLAT_Y);
    o.seed -= dt;
    if (o.seed > 0) return;
    o.seed = 0.06;
    const p = this.puff(rnd(0.7, 1.4), rnd(5, 11), o.hue, 1),
      a = rnd(0, 6.283),
      far = r * Math.sqrt(Math.random()) * 0.8;
    p.at.set(_a.x + Math.cos(a) * far, _a.y + Math.sin(a) * far, _a.z + rnd(-40, 60));
    p.way.set(rnd(-12, 12), rnd(-12, 12), rnd(15, 50));
  }

  // ---- of a moment ----

  cast(o, s) {
    const t = o.age / o.last;
    this.ring(s, t, s.size * 2.4, o.hue, 1.3);
    this.shells.add(this.pose, s, S.HOOP, (1 - t) * 0.8, o.age * 2, o.hue, o.own);
  }
  launch(o, s) {
    const t = o.age / o.last,
      { path, light } = this;
    this.ring(s, Math.min(1, t * 1.6), s.size * 1.8, o.hue, 1.1);
    const many = s.craft ? 6 : 16,
      out = s.size * (0.3 + 1.9 * (1 - (1 - t) * (1 - t)));
    for (let i = 0; i < many; i++) {
      const a = (i / many) * 6.2832,
        c = Math.cos(a),
        q = Math.sin(a),
        back = Math.max(s.size * 0.3, out - s.size * 0.5);
      this.pose.put(path[0], s.x + c * back, s.y + q * back, s.z + s.high * (0.4 + t));
      this.pose.put(path[1], s.x + c * out, s.y + q * out, s.z + s.high * (0.4 + t));
      light.ribbon(path, 2, this.thin(s.lamp * 0.24), S.BEAM, (1 - t) * 0.9, o.hue + 0.3);
      this.glow(path[1], s.lamp * 0.8, o.hue, (1 - t) * 0.9, 0.6);
    }
  }
  /** The Subjugator's ions: a front that crosses the battle. */
  ionwave(o, s) {
    const t = o.age / o.last,
      { path, light } = this,
      // (the mod's reaches far past the map: drawn no farther than a battle is looked at)
      reach = Math.min(o.def?.blast?.num('Projectile_Blast_Area_Range', 0) || s.size * 5, 11000),
      r = s.size + reach * t;
    this.pose.put(_a, s.x, s.y, s.z);
    _b.copy(_a);
    light.square(_b, r / 0.94, S.WAVE, 1.7 * Math.pow(1 - t, 0.8), t, o.hue + 0.3, FLAT_X, FLAT_Y);
    if (o.age < 1.2) this.glow(_b, s.size * (0.6 + o.age), o.hue, 1.5 * (1 - o.age / 1.2), 1);
    const tick = Math.floor(this.clock * 14);
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * 6.2832 + chance(i, tick) * 0.2;
      for (let j = 0; j < 8; j++) {
        const v = a + (j / 7) * 0.26,
          far = r * (1 + (chance(i * 9 + j, tick) - 0.5) * 0.05);
        path[j].set(_b.x + Math.cos(v) * far, _b.y + Math.sin(v) * far, _b.z + (chance(i * 7 + j, tick + 3) - 0.5) * r * 0.05);
      }
      light.ribbon(path, 8, this.thin(3 + r * 0.0018), S.BEAM, (1 - t) * chance(i, tick + 1) * 1.4, o.hue + 0.6);
    }
  }

  // ---- places, beams, sparks ----

  drawPlaces(dt, world) {
    let kept = 0;
    for (const p of this.places) {
      p.age += dt;
      if (p.look === 'ping' ? p.seen !== this.frame : p.age >= p.last) continue;
      this.places[kept++] = p;
      if (p.look === 'ping') {
        const run = clamp01(p.age / 2.2),
          left = clamp01((p.until - world.time) / 1.5);
        _a.set(p.x, p.y, 0);
        this.light.square(_a, p.r, S.PING, (run < 1 ? 1.15 : 0.5) * left, run, p.hue, FLAT_X, FLAT_Y);
        continue;
      }
      // a storm is marked for everyone, in the fog too
      if (p.look === 'storm') {
        this.drawStorm(p);
        continue;
      }
      // (a place in the fog stays there)
      if (world.viewFogged?.(p.x, p.y)) continue;
      const t = p.age / p.last;
      _a.set(p.x, p.y, 0);
      this.light.square(_a, p.r * Math.min(1, 0.2 + 2.2 * t), S.WAVE, 1.5 * (1 - t), t, p.hue + 0.6, FLAT_X, FLAT_Y);
      this.light.square(_a, p.r, S.PING, 0.8 * (1 - t), 1, p.hue, FLAT_X, FLAT_Y);
    }
    this.places.length = kept;
  }

  drawStorm(p) {
    const { light, path } = this;
    _b.set(p.x, p.y, 0);
    light.square(_b, p.r, S.PING, p.open ? 0.9 : 0.6 + 0.9 * p.k, 1, p.hue, FLAT_X, FLAT_Y); // its edge, all the time
    if (!p.open) {
      light.square(_b, p.r * (1 - 0.9 * p.k), S.PING, 1.1, 1, HUE.violet, FLAT_X, FLAT_Y); // and one that closes on the middle
      return;
    }
    const run = (this.clock * 0.45) % 1;
    light.square(_b, p.r, S.WAVE, 1.1 * (1 - run), run, HUE.violet + 0.4, FLAT_X, FLAT_Y);
    // lightning from cloud to cloud, a new set ten times a second
    const tick = Math.floor(this.clock * 10);
    for (let i = 0; i < 16; i++) {
      const a = chance(i, tick) * 6.2832,
        b = a + 0.7 + chance(i + 31, tick) * 1.6,
        from = p.r * Math.sqrt(chance(i + 57, tick)) * 0.95,
        to = p.r * Math.sqrt(chance(i + 83, tick)) * 0.95,
        high = (chance(i + 11, tick) - 0.4) * p.r * 0.35;
      for (let j = 0; j < 8; j++) {
        const t = j / 7,
          rough = Math.sin(Math.PI * t) * p.r * 0.12;
        path[j].set(
          p.x + Math.cos(a) * from * (1 - t) + Math.cos(b) * to * t + (chance(i * 9 + j, tick) - 0.5) * rough,
          p.y + Math.sin(a) * from * (1 - t) + Math.sin(b) * to * t + (chance(i * 7 + j, tick + 3) - 0.5) * rough,
          high + (chance(i * 5 + j, tick + 7) - 0.5) * rough
        );
      }
      light.ribbon(path, 8, this.thin(4 + p.r * 0.004), S.BEAM, 0.4 + chance(i, tick + 1), p.hue + 0.6);
    }
  }

  /** How far a ship's look has come up, for its beam. */
  up(u, look) {
    const list = this.of.get(u);
    if (list) for (const o of list) if (o.look === look) return o.k;
    return 1;
  }

  drawBeams() {
    const { path, light } = this;
    for (let i = 0; i < this.nBeams; i++) {
      const { kind, a, b, from, to } = this.beams[i];
      if (a.obj && !a.obj.visible) continue;
      const long = from.distanceTo(to),
        size = b.visualRadius || b.hitRadius || 60,
        near = a.visualRadius || 60;
      if (!(long > 1)) continue;
      this.far = light.cam.distanceTo(_a.lerpVectors(from, to, 0.5));
      const lamp = between(near * 0.07, 6, 80);
      if (kind === 'tractor') {
        const k = this.up(a, 'tractor');
        for (let j = 0; j < 6; j++) path[j].lerpVectors(from, to, j / 5);
        CONE.from = Math.max(3, lamp * 0.6, this.far * PIXEL * 2);
        CONE.to = Math.max(between(size * 1.05, 12, 700), this.far * PIXEL * 5);
        light.ribbon(path, 6, cone, S.GRIP, k * 0.95, HUE.blue + 0.3);
        this.setAlong(12, between(long / (size * 0.9 + 40), 3, 26));
        this.glow(from, lamp * 1.6, HUE.blue, k, 0.7);
      } else if (kind === 'leech') {
        const k = this.up(a, 'leech');
        for (let n = 0; n < 5; n++) {
          const turn = n * 1.2566 + this.clock * 0.9;
          for (let j = 0; j < 12; j++) {
            const t = j / 11,
              wide = Math.sin(Math.PI * t) * Math.min(size * 0.4, long * 0.16),
              w = turn + t * 5;
            path[j].lerpVectors(to, from, t);
            path[j].x += Math.cos(w) * wide;
            path[j].y += Math.sin(w) * wide;
            path[j].z += Math.sin(w * 1.3) * wide * 0.7;
          }
          light.ribbon(path, 12, this.thin(lamp * 0.5), S.STREAM, k, HUE.blue + n * 0.19);
          this.setAlong(24, between(long / 260, 2, 14));
        }
        this.glow(from, lamp * 2.4, HUE.blue, k * 1.1, 0.8);
        this.glow(to, lamp * 1.8, HUE.ion, k * 0.8, 0.5);
      } else if (kind === 'superlaser') this.lance(from, to, lanceWidth(near), size, 1);
      else {
        // a proton beam, or a slicer's way in
        const hue = HUE.green,
          tick = Math.floor(this.clock * 18),
          wild = kind === 'hack' ? Math.min(60, long * 0.05) : 0;
        for (let j = 0; j < 12; j++) {
          path[j].lerpVectors(from, to, j / 11);
          if (wild && j && j < 11) path[j].z += (chance(j, tick) - 0.5) * wild * 2;
          if (wild && j && j < 11) path[j].x += (chance(j, tick + 5) - 0.5) * wild;
        }
        light.ribbon(path, 12, this.thin(lamp * (wild ? 0.35 : 0.8)), S.BEAM, 1.3, hue + 0.2);
        this.glow(from, lamp * 2, hue, 1, 0.6);
        this.glow(to, lamp * 3, hue, 1.1, 1);
      }
    }
  }

  /** (A stream's packets and a cone's rings are as many as its length needs, not one for each ribbon's place.) */
  setAlong(vertices, along) {
    const { look, n } = this.light;
    for (let i = n - vertices; i < n; i++) if (i >= 0) look[i * 4 + 2] = along;
  }

  lance(from, to, wide, size, power) {
    const { path, light } = this,
      beat = 1 + 0.09 * Math.sin(this.clock * 40);
    for (let j = 0; j < 8; j++) path[j].lerpVectors(from, to, j / 7);
    LANCE.wide = wide * 2.6 * beat;
    light.ribbon(path, 8, lance, S.BEAM, 1.5 * power, HUE.green + 0.1);
    LANCE.wide = wide * beat;
    light.ribbon(path, 8, lance, S.BEAM, 1.6 * power, HUE.white + 0.6);
    this.glow(from, wide * 6, HUE.green, 1.4 * power, 1);
    this.glow(to, Math.max(wide * 9, size * 0.5), HUE.green, 1.5 * power, 1);
    this.glow(to, wide * 4, HUE.white, 1.4 * power, 0);
  }

  /** While it charges, light gathers in the muzzle; a station with no beam of the mod's fires ours. */
  superlaser(o, s, k) {
    const { path, light } = this,
      bone = this.muzzle(o.u, s, _c),
      size = between(s.size * 0.05, 14, 260),
      target = o.other;
    if (target?.obj && o.value === 1 && !this.beamOf(o.u)) {
      _b.set(target.x, target.y, target.z || 0);
      this.lance(bone, _b, lanceWidth(o.u.visualRadius || 60), target.visualRadius || 60, k);
      return;
    }
    if (this.beamOf(o.u)) return;
    const t = clamp01(o.age / Math.max(2, (o.span || 8) * 0.7));
    this.glow(bone, size * (1 + 2.4 * t), HUE.green, k * (0.5 + t), t);
    this.pose.of(o.u);
    for (let i = 0; i < 12; i++) {
      const p = (this.clock * (0.6 + t) + chance(i, 4)) % 1,
        a = (i / 12) * 6.2832 + this.clock * 0.3,
        far = size * 9 * (1 - p);
      path[0]
        .copy(bone)
        .addScaledVector(this.pose.left, Math.cos(a) * (far + size * 2))
        .addScaledVector(this.pose.up, Math.sin(a) * (far + size * 2))
        .addScaledVector(this.pose.fore, far * 0.5);
      path[1]
        .copy(bone)
        .addScaledVector(this.pose.left, Math.cos(a) * far)
        .addScaledVector(this.pose.up, Math.sin(a) * far)
        .addScaledVector(this.pose.fore, far * 0.3);
      light.ribbon(path, 2, this.thin(size * 0.12), S.BEAM, k * p * (0.3 + 0.8 * t), HUE.green + 0.4);
    }
  }
  beamOf(u) {
    for (let i = 0; i < this.nBeams; i++) if (this.beams[i].a === u && this.beams[i].kind === 'superlaser') return true;
    return false;
  }
  muzzle(u, s, out) {
    const name = u.abilities
        ?.find(st => st.def.kind === 'SUPER_LASER')
        ?.def.spec?.val('Owner_Particle_Bone_Name')
        .trim()
        .split(/[\s,]+/)[0],
      bone = name && u.model?.bone?.(name);
    if (bone && u.localOf) {
      const l = (s.muzzle ||= u.localOf(bone));
      return this.pose.put(out, l.x, l.y, l.z);
    }
    return this.pose.put(out, s.x + s.long * 0.9, s.y, s.z);
  }

  puff(life, size, hue, drag) {
    const p = this.puffs[this.nextPuff];
    this.nextPuff = (this.nextPuff + 1) % MOST.puffs;
    p.age = 0;
    p.life = life;
    p.size = size;
    p.hue = hue;
    p.drag = drag;
    p.trail = 0;
    return p;
  }

  /** Sparks on the hull, one each `every` seconds; `aft`: at the engines. */
  spark(o, s, dt, every, hue, aft) {
    if (this.far > 12000 || o.seen !== this.frame) return;
    o.seed -= dt;
    for (let n = 0; o.seed <= 0 && n < 4; n++) {
      o.seed += every;
      const p = this.puff(rnd(0.35, 0.9), s.lamp * rnd(0.5, 1), hue, 2),
        g = aft ? s.engines[Math.floor(Math.random() * s.engines.length)] : s.guns[Math.floor(Math.random() * s.guns.length)],
        off = s.size * 0.12;
      this.pose.put(p.at, g.x + rnd(-off, off), g.y + rnd(-off, off) * 0.6, g.z + s.high * 0.1);
      p.way.copy(this.pose.up).multiplyScalar(s.size * rnd(0.1, 0.5));
      p.way.x += rnd(-1, 1) * s.size * 0.15;
      p.way.y += rnd(-1, 1) * s.size * 0.15;
    }
    if (o.seed < 0) o.seed = 0;
  }

  drawPuffs(dt) {
    const { path, light } = this;
    for (const p of this.puffs) {
      if (p.age >= p.life) continue;
      p.age += dt;
      p.at.addScaledVector(p.way, dt);
      p.way.multiplyScalar(Math.max(0, 1 - p.drag * dt));
      const left = 1 - p.age / p.life;
      if (left <= 0) continue;
      this.glow(p.at, p.size * (0.6 + 0.5 * left), p.hue, left * (0.8 + 0.4 * Math.random()), left);
      if (!p.trail) continue;
      path[0].copy(p.at);
      path[1].copy(p.at).addScaledVector(p.way, -0.35);
      light.ribbon(path, 2, this.thin(p.size * 0.3), S.PLUME, left * 0.7, p.hue + 0.5);
    }
  }

  dispose() {
    this.light.mesh.removeFromParent();
    this.light.geometry.dispose();
    this.light.material.dispose();
    this.shells.dispose();
    this.looks.length = this.places.length = this.rows.length = 0;
    this.of.clear();
  }
}

/** The mod's droids and pods: units that stay where they were let go. */
const swarms = new WeakMap();
function isSwarm(u) {
  let is = swarms.get(u.type);
  if (is === undefined) swarms.set(u.type, (is = !!u.type.behaviors?.().has('BUZZ_DROIDS')));
  return is;
}
const reachOf = u => {
  let r = 0;
  for (const h of u.heals || []) r = Math.max(r, h.range || 0);
  return r;
};

// widths along a ribbon, made once: ribbons ask for a function
const THIN = Array.from({ length: 121 }, (_, w) => () => w);
const PLUME_WIDTH = Array.from({ length: 151 }, (_, w) => v => w * (1.15 - 0.55 * v));
const CONE = { from: 1, to: 1 },
  cone = v => CONE.from + (CONE.to - CONE.from) * v;
const LANCE = { wide: 1 },
  lance = () => LANCE.wide;
const TINY = [1e-5, 1e-5, 1e-5, 1e-5],
  SPECK = { shell: { x: 0, y: 0, z: 0, high: 1e-5, long: 1e-5, wide: TINY, tall: TINY, round: 1 }, cell: 1 };
