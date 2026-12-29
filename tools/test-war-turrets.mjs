// Galactic War fork (GPL-3.0-or-later): the guns of our own ships turn to what they fire at (war/gunturrets.js). First the
// models alone: every gun has its bones, stands where its hard point does, and runs into nothing however it is held. Then, with the
// game and Remake, in a battle: they come round at their speed, keep to their limits, fire from their barrels and go back to rest.
//
//   SWR_TEST_MOD=<Remake> node tools/test-war-turrets.mjs
import assert from 'node:assert/strict';
import { DREADNOUGHTS, DREADNOUGHT_TYPES, gunsOfPart } from '../public/js/game/war/dreadnoughtdata.js';
import { CARRIER_TURRETS, CARRIER_TYPES, carrierBones } from '../public/js/game/war/carrierdata.js';
import { CIS_FLEET, partsOf } from '../public/js/game/war/cisfleet.js';
import { SHADOW, shadowGun } from '../public/js/game/war/heroshipdata.js';
import { clearOf } from '../public/js/game/war/gunturrets.js';
import { gunsOf, readModel } from './war-art/turret_clearance.mjs';

const DEG = Math.PI / 180,
  sides = names => names.flatMap(n => [n + '_R', n + '_L']);
const FOES = [
  [600, 5200],
  [-600, -5200],
  [8200, 900]
];
// by the ship: its type, model, the kinds of its guns that turn and the hard points of each, and where an enemy stands: off one beam, off the other, and ahead
const ARMED = Object.entries(DREADNOUGHTS)
  .filter(([, d]) => d.turrets)
  .map(([name, d]) => [name, { ...d, type: DREADNOUGHT_TYPES.find(([, row]) => row === d)[0], foes: FOES }]);
assert.ok(ARMED.length, 'some have such guns');
for (const [i, side] of [
  [0, 'CIS'],
  [1, 'E']
])
  ARMED.push([
    `War_TF_Carrier (${side})`,
    {
      type: CARRIER_TYPES.find(t => t.endsWith('_' + side)),
      model: carrierBones()[0][i],
      turrets: CARRIER_TURRETS,
      parts: Object.fromEntries(Object.keys(CARRIER_TURRETS).map(n => [n, sides([n])])),
      foes: FOES.map(at => at.map(v => v * 0.2))
    }
  ]);
for (const [name, d] of Object.entries(CIS_FLEET)) {
  const turning = partsOf(d).filter(p => p.gun?.turret);
  ARMED.push([
    name,
    {
      type: name,
      model: d.model,
      turrets: Object.fromEntries(turning.map(p => [p.kind, p.gun.turret])),
      parts: d.parts,
      foes: FOES.map(at => at.map(v => v * 0.2))
    }
  ]);
}
// (its hard points go by the names of another ship's: `bones` says where each gun's is)
const fires = [1, 2, 3, 4, 5, 6, 7, 8].map(n => `HP_0${n}_FP_01`);
ARMED.push([
  SHADOW.type,
  {
    type: SHADOW.type,
    model: SHADOW.model.toUpperCase(),
    turrets: { guns: SHADOW.turret },
    parts: { guns: fires.map(shadowGun) },
    bones: Object.fromEntries(fires.map(f => [shadowGun(f), f])),
    foes: [
      [0, 1500],
      [0, -1500],
      [1700, 200]
    ]
  }
]);
for (const [name, d] of ARMED) {
  const model = readModel(new URL(`../public/war-art/${d.model}`, import.meta.url)),
    guns = new Map(gunsOf(model).map(g => [g.name, g]));
  let most = 0;
  const taken = new Set();
  for (const kind of Object.keys(d.turrets))
    for (const hp of d.parts[kind]) {
      const mine = gunsOfPart(d, kind, hp),
        own = guns.get(mine[0]);
      for (const n of mine) {
        assert.ok(guns.has(n) && !taken.has(n), `${n} is one part's gun alone`);
        taken.add(n);
        // its shots leave where the barrels drawn on it end
        const { barrels } = guns.get(n),
          [long, ...across] = d.turrets[kind].slice(1),
          tips = barrels.subs.flatMap(({ geometry: { nVerts, vertices } }) =>
            Array.from({ length: nVerts }, (_, i) => vertices.pos.slice(i * 3, i * 3 + 3))
          );
        if (DREADNOUGHTS[name])
          for (const x of across)
            assert.ok(
              Math.min(...tips.map(p => Math.hypot(p[0] - x, p[1] + long, p[2]))) < long * 0.1,
              `${n} has a barrel at ${x}, ${long} long`
            );
      }
      if (/~/.test(hp)) continue; // (a gun without a bone of a hard point's is where it is)
      const at = model.bones.find(b => b.name === (d.bones?.[hp] || hp)).matrix;
      assert.ok(own, `${hp} has a gun`);
      assert.ok(Math.hypot(at[3] - own.at.x, at[7] - own.at.y, at[11] - own.at.z) < own.reach * 1.8, `${hp} is where its gun is`);
    }
  for (const g of guns.values()) {
    assert.ok(
      Object.keys(d.turrets).some(k => d.parts[k].includes(g.name.replace(/[@~]\d+$/, ''))),
      `${g.name} belongs to a hard point`
    );
    const clear = clearOf(d.model, g.name);
    assert.ok(clear, `${g.name}: how far it may turn is known`);
    // (what follows fails too when the model was built again and turret_clearance.mjs wasn't run)
    const { from, step, lift } = clear;
    for (let i = 0; i < lift.length; i++) {
      const yaw = from + step * i;
      if (Math.abs(yaw) > 1e-6) assert.equal(g.held(yaw / DEG, lift[i] / DEG), null, `${g.name} turned ${Math.round(yaw / DEG)} is clear`);
      if (Math.abs(yaw) > 1e-6)
        assert.equal(g.held(yaw / DEG, Math.max(30, lift[i] / DEG)), null, `${g.name} turned ${Math.round(yaw / DEG)} may aim up`);
      // and halfway to the next
      if (i + 1 < lift.length && !(g.touching && Math.abs(yaw + step / 2) < step))
        assert.equal(
          g.held((yaw + step / 2) / DEG, (lift[i] + lift[i + 1]) / 2 / DEG),
          null,
          `${g.name} between ${Math.round(yaw / DEG)} and the next`
        );
      most = Math.max(most, lift[i] / DEG);
    }
  }
  console.log(`     ${name}: ${guns.size} guns turn, barrels raised up to ${Math.round(most)} degrees to clear the ship`);
}

const mod = process.env.SWR_TEST_MOD;
if (!mod) {
  console.log('PASS: war turrets (the models only: no SWR_TEST_MOD)');
  process.exit(0);
}
const { bootWar, gamePath } = await import('../war/headless.mjs');
await bootWar({ mod, seed: 7 });
const { db } = await import('../public/js/gamedata.js'),
  Sim = await import('../public/js/game/sim.js'),
  THREE = await import('../public/vendor/three/build/three.module.js'),
  { preloadModels } = await import('../public/js/model.js'),
  { loadMap } = await import('../public/js/ted.js'),
  { seedSim } = await import('../public/js/game/simrandom.js'),
  { WarHardpoints } = await import('../public/js/game/war/hardpoints.js'),
  archive = (await import('./megfs.mjs')).openGame(gamePath(), [mod]),
  SD = db.type('Star_Destroyer_IA') || db.type('Star_Destroyer'),
  names = new Set(),
  seen = new Set(),
  types = ARMED.map(([name, d]) => [db.type(d.type), d, name]);
for (const t of [SD, ...types.map(([t]) => t)]) Sim.modelsForType(t, null, names, seen);
await preloadModels([...names].filter(Boolean));
const map = await loadMap(
  [...archive.index.keys()]
    .filter(n => /MAPS.*_SPACE_.*\.TED$/i.test(n))
    .sort()[0]
    .split('\\')
    .pop()
);
const quiet = new Proxy(function () {}, { get: (o, k) => (k === Symbol.toPrimitive ? () => 0 : quiet), apply: () => undefined }),
  wrap = a => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));

for (const [type, d, name] of types) {
  const kinds = Object.keys(d.turrets),
    used = new Set();
  let turnedFar = 0,
    shots = 0;
  for (const [x, y] of d.foes) {
    Sim.resetEntityIds();
    seedSim(3);
    const w = new Sim.World({ scene: new THREE.Scene(), fx: quiet, audio: quiet, map });
    Object.assign(w, {
      modelOpts: { headless: true },
      artReady: () => true,
      onEvent() {},
      fog: false,
      skirmish: true,
      warHardpoints: new WarHardpoints()
    });
    const ps = ['Empire', 'Rebel'].map((f, i) => w.addPlayer(new Sim.Player(i, w.addTeam(new Sim.Team(i, f)), { credits: 0 }))),
      put = (t, p, px, py, h) => Object.assign(w.spawn(t, ps[p], px, py, h), { hyper: null }),
      u = put(type, 0, 0, 0, 0),
      foe = put(SD, 1, x, y, 0),
      held = u.hardpoints.filter(h => h.turretPivot);
    for (const s of w.units) if (s.isFighter) s.dead = true;
    foe.holdFire = true;
    foe.maxHealth = foe.health = 1e9;
    u.setOrder({ kind: 'idle' });
    for (const h of held)
      if (type.name === SHADOW.type) assert.ok(h.local.y * Math.sin(h.fireYaw) > 0, `${h.def.name} bears to its own side`);
    assert.equal(held.length, kinds.flatMap(k => d.parts[k]).length, `${name}: every hard point with guns holds them`);
    assert.ok(
      u.hardpoints.every(h => h.turret < 0),
      'its arcs go by Fire_Cone_Width as before'
    );
    const launch = w.launch.bind(w);
    let firing = null;
    const fire = w.fireHardpoint.bind(w);
    w.fireHardpoint = (unit, hp, ...rest) => ((firing = unit === u ? hp : null), fire(unit, hp, ...rest));
    w.launch = (proj, shooter, target, part, sx, sy, sz, ...rest) => {
      const pivot = shooter === u && firing?.turretPivot;
      if (pivot) {
        // it left the end of one of its barrels, as the gun is held now
        const s = unitPlace(u, sx, sy, sz),
          near = Math.min(
            ...pivot.guns.flatMap((g, i) => g.sides.map((_, b) => gap(g.muzzle(pivot.yawOf(i), pivot.pitchOf(i), b, u.scale, {}), s)))
          );
        assert.ok(near < 0.5, `${firing.def.name} fires from a barrel, not ${near} away`);
        shots++;
      }
      return launch(proj, shooter, target, part, sx, sy, sz, ...rest);
    };
    const before = held.map(h => h.turretPivot.yaw),
      aimed = held.map(() => []); // (guns turn first in a step, and only then choose anew)
    for (let i = 0; i < 40 * 30; i++) {
      w.update(1 / 30);
      u.x = u.y = 0;
      [foe.x, foe.y] = [x, y];
      held.forEach((h, k) => {
        const p = h.turretPivot,
          moved = Math.abs(p.yaw - before[k]);
        assert.ok(moved <= p.speed / 30 + 1e-9, `${h.def.name} turns no faster than it can`);
        // it looks at what it fires at from its own place, or can turn no further, or is on its way there
        const off = h.target && !h.target.dead && aimed[k][0] === h.target && aimed[k][1] === h.targetHp ? astray(u, h) : null,
          p0 = p.guns[0],
          near = DEG + p.speed / 30, // (what it follows moves on within the step, after the gun has turned)
          stopped = Math.min(p.yaw - p0.clear.from, p0.to - p.yaw) < 1e-6;
        if (off !== null) {
          assert.ok(off < near || stopped || moved > (p.speed / 30) * 0.99, `${h.def.name} looks ${Math.round(off / DEG)} degrees off`);
          if (off < near) {
            used.add(h.def.name);
            turnedFar = Math.max(turnedFar, Math.abs(p.yaw) / DEG);
          }
        }
        before[k] = p.yaw;
        aimed[k] = [h.target, h.targetHp];
        p.all.forEach((g, j) => {
          const yaw = p.yawOf(j);
          assert.ok(yaw >= g.clear.from - 1e-9 && yaw <= g.to + 1e-9, `${g.bone.name} keeps to its limits`);
          assert.ok(p.pitchOf(j) >= g.least(yaw) - 1e-9 && p.pitchOf(j) >= 0, `${g.bone.name} is level or up, and clear of the ship`);
        });
      });
    }
    for (let i = 0; i < 25 * 30; i++) {
      for (const s of w.units) if (s !== u) s.dead = true; // (and the fighters she launched)
      w.update(1 / 30);
    }
    assert.ok(
      held.every(h => Math.abs(h.turretPivot.yaw) < 1e-6 && Math.abs(h.turretPivot.pitch) < 1e-6),
      'without a target they go back to rest'
    );
    // what is drawn is what the battle holds: each gun once
    assert.equal(new Set(u.turrets.map(t => t.bone)).size, u.turrets.length);
    assert.equal(
      u.turrets.length,
      held.reduce((n, h) => n + h.turretPivot.all.length, 0)
    );
  }
  assert.ok(
    used.size === kinds.flatMap(k => d.parts[k]).length && shots > 100 && turnedFar > 45,
    `${name}: ${shots} shots, turned up to ${turnedFar}`
  );
  console.log(
    `     ${name}: all ${used.size} hard points aimed, turned up to ${Math.round(turnedFar)} degrees, ${shots} shots from the barrels`
  );
}

// A joined page is sent what the battle did (spacerecord.js, spacemirror.js): it must show each gun as the battle holds it.
const { SpaceRecorder } = await import('../public/js/game/spacerecord.js'),
  { keeper, hookBattle, stepRecord } = await import('../public/js/game/spacebattlehooks.js'),
  { SpaceMirror } = await import('../public/js/game/spacemirror.js');
for (const [type, d, name] of types) {
  const events = [],
    spawns = [],
    build = kept => {
      Sim.resetEntityIds();
      seedSim(3);
      const w = new Sim.World({
        scene: new THREE.Scene(),
        fx: kept ? keeper('fx', kept) : quiet,
        audio: kept ? keeper('audio', kept) : quiet,
        map
      });
      Object.assign(w, { modelOpts: { headless: true }, artReady: () => true, onEvent() {}, fog: false, skirmish: true });
      w.warHardpoints = new WarHardpoints();
      const ps = ['Empire', 'Rebel'].map((f, i) => w.addPlayer(new Sim.Player(i, w.addTeam(new Sim.Team(i, f)), { credits: 0 })));
      w.viewer = ps[0];
      const u = Object.assign(w.spawn(type, ps[0], 0, 0, 0), { hyper: null }),
        foe = Object.assign(w.spawn(SD, ps[1], ...d.foes[0], 0), { hyper: null });
      foe.maxHealth = foe.health = 1e9;
      return { w, u };
    },
    truth = build(events);
  events.length = 0;
  hookBattle(truth.w, events, spawns);
  const page = build(null),
    game = new Proxy({ world: page.w, advisor: undefined, lock: undefined, reveal: false }, { get: (t, k) => (k in t ? t[k] : quiet) }),
    mirror = SpaceMirror.headless(game),
    rec = new SpaceRecorder(truth.w);
  for (const e of [...page.w.units, ...page.w.squads, ...page.w.squads.flatMap(q => q.fighters)]) mirror.match(e.id, e);
  let turned = 0;
  for (let i = 0; i < 15 * 30; i++) {
    truth.w.update(1 / 30);
    mirror.apply(structuredClone(stepRecord(truth.w, rec, spawns, events).message));
    truth.u.turrets.forEach((t, k) => {
      const a = t.hp.turretPivot,
        b = page.u.turrets[k].hp.turretPivot;
      assert.ok(b.stepped && Math.abs(a.yaw - b.yaw) < 1e-4 && Math.abs(a.pitch - b.pitch) < 1e-4, `${t.bone.name} is held alike there`);
      turned = Math.max(turned, Math.abs(b.yaw) / DEG);
    });
  }
  assert.ok(turned > 45, `${name}: the page's guns turned, up to ${turned}`);
  console.log(`     ${name}: a joined page shows its ${page.u.turrets.length} guns turned as the battle does`);
}

/** How far to the side of its target the first gun of a hard point looks, seen along the axis it turns on (decks slope). */
function astray(u, h) {
  const p = h.turretPivot,
    g = p.guns[0],
    part = h.targetHp?.alive && h.targetHp.unit === h.target ? h.targetHp.worldPos({}) : h.target,
    there = unitPlace(u, part.x, part.y, part.z || 0),
    axis = new THREE.Vector3(0, 0, 1).applyQuaternion(g.way),
    looks = new THREE.Vector3(Math.sin(p.yaw), -Math.cos(p.yaw), 0).applyQuaternion(g.way),
    to = new THREE.Vector3(there.y, -there.x, there.z).divideScalar(u.scale).sub(g.at).projectOnPlane(axis);
  return looks.angleTo(to);
}

function unitPlace(u, x, y, z) {
  const c = Math.cos(u.heading),
    s = Math.sin(u.heading),
    a = x - u.x,
    b = y - u.y,
    roll = u.roll || 0,
    left = c * b - s * a,
    up = z - (u.z || 0);
  return { x: c * a + s * b, y: left * Math.cos(roll) - up * Math.sin(roll), z: left * Math.sin(roll) + up * Math.cos(roll) };
}
function gap(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}
console.log('PASS: war turrets');
process.exit(0);
