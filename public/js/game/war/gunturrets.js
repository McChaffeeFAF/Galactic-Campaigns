// Galactic War fork (GPL-3.0-or-later): the guns of our own dreadnoughts turn to what they fire at (dreadnoughtdata.js).
//
// The mod's ships hang a gun's model on each hard point and the engine turns that. Ours have their guns in the ship's own model, each
// on a bone of its own: all of a kind are the same shape to the byte, which the engine keeps, and draws, once (model.js makeGeometry).
// So the guns are there wherever the ship is shown, and the hard points' own bones, and with them ranges and arcs, stay as they were.
//
// Bones: `<hard point>@0`, `@1`, ... are the guns that fire, `<hard point>~0`, ... lighter ones close by that only turn along;
// each has its barrels on `<the same>B`. A gun looks along its bone's -Y with +Z up; its barrels lift about their bone's X.
//
// A lighter one can also be a hard point of its own (dreadnoughtdata.js): that names its guns (War_Turret_Guns), and the one they stand
// beside, whose they would be by their name, leaves them alone (War_Turret_Apart). Without a bone of its own it is where its gun is.
//
// A hard point is held by its first gun: the battle turns that (Unit.turnTurretHardpoints) from where it stands, not from the ship's
// middle, and sends its angles to the pages as it does those of the mod's turrets. The others go by it. How far each may turn, and
// how high its barrels must be there to clear what stands round it, is in turretclear.js. The turrets don't decide who is fired at.
import * as THREE from '../../../vendor/three/build/three.module.js'; // (a worker reads this too)
import { TURRET_CLEAR } from './turretclear.js';

const DEG = Math.PI / 180,
  EVEN = 0.02; // guns that rest within this of each other turn by the same angle
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const wrap = a => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));

/** { from, step, lift: [] } in radians: how far a gun may turn, and how high its barrels must be there; a port gun's is its twin's. */
export function clearOf(file, name) {
  const ship =
    TURRET_CLEAR[
      String(file)
        .replace(/\.\w+$/, '')
        .toUpperCase()
    ];
  if (!ship) return null;
  const own = ship[name],
    row = own || ship[name.replace(/_L(?=[@~])/, '_R')];
  if (!row) return null;
  const [from, step, ...lift] = row,
    rad = lift.map(v => v * DEG);
  return own
    ? { from: from * DEG, step: step * DEG, lift: rad }
    : { from: -(from + step * (lift.length - 1)) * DEG, step: step * DEG, lift: rad.reverse() };
}

/** One gun: where it stands, how far it turns, and where its barrels end. Places and ways are the ship's model's. */
class Gun {
  constructor(unit, bone, barrels, clear, def) {
    const m = unit.modelMatrix(bone, new THREE.Matrix4()),
      at = new THREE.Vector3(),
      turn = new THREE.Quaternion(),
      size = new THREE.Vector3();
    m.decompose(at, turn, size);
    this.bone = bone;
    this.barrels = barrels;
    this.at = at;
    this.size = size.x;
    this.way = turn;
    this.back = turn.clone().invert();
    const e = m.elements;
    this.facing = Math.atan2(-e[4], e[5]); // which way it rests (-Y), as the battle counts: 0 ahead, a quarter turn to the left
    this.over = e[10] >= 0 ? 1 : -1; // on a deck, or under one
    const rest = barrels.userData.rest;
    this.seat = rest.p;
    // (its barrels may lie a little up or down at rest)
    this.tilt = new THREE.Vector3(0, -1, 0).applyQuaternion(rest.q).z;
    this.tilt = Math.asin(clamp(this.tilt, -1, 1));
    this.clear = clear || { from: 0, step: 1, lift: [0] };
    this.to = this.clear.from + this.clear.step * (this.clear.lift.length - 1);
    this.up = def.num('War_Turret_Up', 30) * DEG;
    const [long, ...sides] = def.list('War_Turret_Muzzles').map(Number);
    this.long = long;
    this.sides = sides;
  }

  turned(yaw) {
    return clamp(yaw, this.clear.from, this.to);
  }

  /** How far the barrels must be up from their rest when it is turned so far. */
  least(yaw) {
    const { from, step, lift } = this.clear,
      k = clamp((yaw - from) / step, 0, lift.length - 1),
      i = Math.min(lift.length - 1, Math.floor(k));
    return lift[i] + ((lift[i + 1] ?? lift[i]) - lift[i]) * (k - i);
  }

  lifted(pitch, yaw) {
    const least = this.least(yaw);
    return clamp(pitch, least, Math.max(least, this.up));
  }

  /** What to turn and lift by to look at a place given from the ship's middle, ahead, left and up. */
  aim(ahead, left, up, out) {
    const p = _v.set(left, -ahead, up).sub(this.at).applyQuaternion(this.back);
    out.yaw = this.turned(Math.atan2(p.x, -p.y));
    out.pitch = this.lifted(Math.atan2(p.z, Math.max(1, Math.hypot(p.x, p.y))) - this.tilt, out.yaw);
    return out;
  }

  /** Where a barrel ends as the gun is held, from the ship's middle: { x: ahead, y: left, z: up }. */
  muzzle(yaw, pitch, barrel, scale, out) {
    const a = this.tilt + pitch;
    _v.set(this.sides[barrel % this.sides.length], -this.long * Math.cos(a), this.long * Math.sin(a)).add(this.seat);
    const c = Math.cos(yaw),
      s = Math.sin(yaw),
      x = _v.x * c - _v.y * s,
      y = _v.x * s + _v.y * c;
    _v.set(x, y, _v.z).multiplyScalar(this.size).applyQuaternion(this.way).add(this.at);
    out.x = -_v.y * scale;
    out.y = _v.x * scale;
    out.z = _v.z * scale;
    return out;
  }
}
const _v = new THREE.Vector3(),
  _aim = { yaw: 0, pitch: 0 },
  _at = { x: 0, y: 0, z: 0 };

/** What holds a hard point's guns (Hardpoint.turretPivot). */
class GunPivot {
  constructor(unit, hp, guns, alongside) {
    this.unit = unit;
    this.hp = hp;
    this.guns = guns;
    this.all = [...guns, ...alongside];
    this.speed = hp.def.num('War_Turret_Speed', 12) * DEG;
    this.yaw = this.pitch = 0;
    this.stepped = false;
    this.shot = 0;
  }

  /** A step of the battle: toward what the hard point fires at, or back to rest. (`unitIn` is sim.js's: this can't import it.) */
  turn(dt, unitIn) {
    const { unit: u, hp } = this,
      gun = this.guns[0],
      target = hp.alive && hp.target && !hp.target.dead ? hp.target : null;
    _aim.yaw = _aim.pitch = 0;
    if (target) {
      const part = hp.targetHp?.alive && hp.targetHp.unit === target ? hp.targetHp.worldPos(_at) : target;
      unitIn(u, part.x - u.x, part.y - u.y, (part.z || 0) - (u.z || 0), _at);
      gun.aim(_at.x / u.scale, _at.y / u.scale, _at.z / u.scale, _aim);
    }
    const most = this.speed * dt;
    this.yaw += clamp(_aim.yaw - this.yaw, -most, most);
    this.pitch = Math.max(gun.least(this.yaw), this.pitch + clamp(_aim.pitch - this.pitch, -most, most));
    this.stepped = true;
  }

  /** How gun `i` of them all is turned now: each looks where the first does, as far as it can. */
  yawOf(i) {
    if (!i) return this.yaw;
    const [lead] = this.guns,
      gun = this.all[i],
      apart = wrap(lead.facing - gun.facing);
    // one that rests another way comes round as the first leaves its rest
    const more = Math.abs(apart) < EVEN ? 0 : apart * Math.min(1, Math.abs(this.yaw) / 0.35);
    return gun.turned(gun.over * (lead.over * this.yaw + more));
  }

  pitchOf(i) {
    const gun = this.all[i];
    return i ? gun.lifted(gun.over === this.guns[0].over ? this.pitch : 0, this.yawOf(i)) : this.pitch;
  }

  /** Where the next shot leaves it: from one barrel after another, gun by gun. */
  muzzle(out) {
    const n = this.guns.length,
      i = this.shot % n,
      barrel = Math.floor(this.shot / n);
    this.shot = (this.shot + 1) % (n * this.guns[0].sides.length);
    return this.guns[i].muzzle(this.yawOf(i), this.pitchOf(i), barrel, this.unit.scale, out);
  }
}

/** A hard point looks along its bone's X, a gun along its -Y: one that has only its gun's bone looks where that does. */
function lookAlong(hp) {
  const f = hp.frame;
  if (!f) return;
  hp.frame = { ...f, xx: -f.yx, xy: -f.yy, xz: -f.yz, yx: f.xx, yy: f.xy, yz: f.xz };
  hp.facing = hp.fireYaw = Math.atan2(hp.frame.xy, hp.frame.xx);
  hp.fireLocal = hp.fireLocal.map(p => ({ ...p, ax: hp.frame.xx, ay: hp.frame.xy, az: hp.frame.xz }));
}

/** Finds the guns of a hard point as it is fitted to its ship (Unit.attachHardpoint). */
export function fitGuns(unit, hp) {
  const { def } = hp,
    { model } = unit;
  if (!model || !def.str('War_Turret_Muzzles')) return;
  const base = def.str('War_Turret_Bone') || def.str('Fire_Bone_A'), // (named where the hard point's own bones go by another ship's names)
    file = unit.type.str('Space_Model_Name'),
    named = def.list('War_Turret_Guns'),
    apart = def.list('War_Turret_Apart'),
    gunAt = name => {
      const bone = model.bone(name),
        barrels = bone && model.bone(name + 'B');
      return barrels ? new Gun(unit, bone, barrels, clearOf(file, name), def) : null;
    },
    find = mark => {
      const found = [];
      for (let i = 0; model.bone(base + mark + i + 'B'); i++) if (!apart.includes(base + mark + i)) found.push(gunAt(base + mark + i));
      return found.filter(Boolean);
    };
  const guns = named.length ? named.map(gunAt).filter(Boolean) : find('@');
  if (!guns.length) return;
  if (/[@~]\d+$/.test(def.str('Fire_Bone_A'))) lookAlong(hp);
  hp.turretPivot = new GunPivot(unit, hp, guns, find('~'));
  unit.hasTurretHardpoints = true;
}

const SIDE = new THREE.Vector3(-1, 0, 0);
/** What the renderer turns (Unit.turrets, GameRenderer.aimTurrets): one for each gun, held as its hard point holds it. */
export function drawnGuns(unit) {
  const all = [];
  for (const hp of unit.hardpoints) {
    const pivot = hp.turretPivot;
    if (!(pivot instanceof GunPivot)) continue;
    pivot.all.forEach((gun, i) => {
      const held = {
        get stepped() {
          return pivot.stepped;
        },
        get yaw() {
          return pivot.yawOf(i);
        },
        get pitch() {
          return pivot.pitchOf(i);
        }
      };
      all.push({
        inst: unit.model,
        bone: gun.bone,
        rest: gun.bone.quaternion.clone(),
        yaw: 0,
        hp: { alive: false, target: null, turretPivot: held },
        speed: pivot.speed,
        tilt: gun.barrels,
        tiltRest: gun.barrels.quaternion.clone(),
        axis: SIDE,
        pitch: 0,
        yawLimit: Math.PI,
        pitchLimit: Math.PI / 2
      });
    });
  }
  return all;
}

/** Whether a bone or a drawn part of our ships is one of a gun's: it moves on its own, and casts a shadow small as it is. */
export function ofGun(node) {
  for (let o = node; o; o = o.parent) if (/[@~]\d+B?$/.test((o.userData.bone || o).name || '')) return true;
  return false;
}
