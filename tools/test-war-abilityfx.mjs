// Galactic War fork (GPL-3.0-or-later): the effects of abilities (war/abilityfx.js). Each ability a ship may have is drawn, or says why
// not; it begins and ends with the ability; a page that only watches draws the same from what it is sent; at "off" nothing is drawn and
// the engine's own pictures come back; and all of it is two bounded draws. The rules need no game data; with Remake there (SWR_GAME,
// SWR_TEST_MOD), every ability of its ships is looked up too.
//
//   node tools/test-war-abilityfx.mjs
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import * as THREE from '../public/vendor/three/build/three.module.js';
import { AbilityFx, MOST, shapeOf } from '../public/js/game/war/abilityfx.js';
import { HUE, OFFICER, STATES, UNKNOWN, WHY, lookOf } from '../public/js/game/war/abilityfamily.js';
import { fitted, reach } from '../public/js/game/war/shellfit.js';
import { FORGET, abilityStates, leadReach, tellAbilityStates } from '../public/js/game/war/abilitystate.js';
import { ribbonFragment, ribbonWgsl, shellFragment, shellWgsl } from '../public/js/game/war/abilityfxshader.js';
import { FX_NEEDS, setFxChoice } from '../public/js/game/war/fxlevel.js';
import { allowed } from '../public/js/game/spaceauthority.js';
import { TREES } from '../public/js/game/war/skills.js';

const scene = new THREE.Scene(),
  camera = new THREE.PerspectiveCamera(50, 1.6, 1, 50000),
  fx = new AbilityFx(scene);
camera.position.set(0, -2500, 2500);
camera.lookAt(0, 0, 0);
camera.updateMatrixWorld();
const team = (id, t = id) => ({ id, team: t });
let ids = 0;
const def = (kind, more = {}) => ({
  kind,
  mods: new Map(Object.entries(more.mods || {})),
  duration: 30,
  recharge: 60,
  toggle: false,
  ...more,
  ...(more.mods && { mods: new Map(Object.entries(more.mods)) })
});
const ability = (kind, more) => ({ def: def(kind, more), active: false, timer: 0, cooldown: 0 });
const ship = (abilities = [], more = {}) => {
  const obj = new THREE.Group(),
    r = more.r || 300;
  scene.add(obj);
  obj.position.set(more.x || 0, 0, 0);
  obj.updateMatrix();
  const box = new THREE.Box3(new THREE.Vector3(-r / 3, -r, -r / 8), new THREE.Vector3(r / 3, r, r / 5));
  return {
    id: ++ids,
    x: more.x || 0,
    y: 0,
    z: 0,
    scale: 1,
    heading: 0,
    obj,
    model: { box },
    visualRadius: r,
    hitRadius: r / 2,
    isMobile: true,
    player: team(0),
    type: { name: 'Ship' + ids, behaviors: () => new Set() },
    statuses: [],
    engineGlows: [{ local: { x: -r, y: 0, z: 0 }, size: 1 }],
    hardpoints: [40, -40].map(y => ({ isWeapon: true, alive: true, health: 10, modes: 1, local: { x: r / 2, y, z: 10 } })),
    abilities,
    ...more
  };
};
const world = { units: [], beams: [], reveals: [], time: 100, viewer: team(0), viewFogged: () => false };
const step = (dt = 0.1, times = 1) => {
  for (let i = 0; i < times; i++) {
    world.time += dt;
    for (const b of world.beams) b.drawn = fx.beam(b, new THREE.Vector3(b.a.x, b.a.y, 0), new THREE.Vector3(b.b.x, b.b.y, 0));
    fx.update(dt, camera, world);
  }
};
const drawn = () => fx.shells.geometry.instanceCount + fx.light.geometry.drawRange.count;
const quiet = () => fx.light.mesh.visible === false || fx.light.geometry.drawRange.count === 0;

// ---- each look there is can be drawn, and each has an owner ----
const looks = new Set(Object.values(STATES).map(s => s.look));
for (const l of [
  ...looks,
  'engines',
  'foils',
  'guns',
  'salvo',
  'strike',
  'volley',
  'overload',
  'ammo',
  'shields',
  'barrier',
  'plates',
  'cloak',
  'leech',
  'tractor',
  'well',
  'flares',
  'hunt',
  'cast',
  'launch',
  'ionwave',
  'stun',
  'droids',
  'grip',
  'drained',
  'proton'
])
  assert.equal(typeof fx[l], 'function', `nothing draws ${l}`);
for (const { look, hue } of Object.values(STATES)) assert.ok(look && Object.values(HUE).includes(hue));
const actives = new Set();
JSON.stringify(TREES, (k, v) => {
  if (k === 'active' && v?.id) actives.add(v.id);
  return v;
});
assert.ok(actives.size >= 5);
for (const id of actives)
  assert.ok(
    OFFICER[id]?.every(s => STATES[s]),
    `an officer's ${id} has no look`
  );
assert.ok(
  Object.values(OFFICER)
    .flat()
    .every(s => STATES[s])
);

// ---- a shell fits its hull: all of a wedge lies inside, and it is slim at the bow and broad at the stern ----
{
  const at = [];
  for (let i = 0; i <= 40; i++) {
    const y = -1000 + i * 50,
      wide = (550 * i) / 40;
    at.push(wide, y, 0, -wide, y, 0, 0, y, (150 * i) / 40, 0, y, (-100 * i) / 40);
  }
  for (const x of [-120, 120]) for (const y of [800, 950]) at.push(x, y, 150, x, y, 420); // its tower
  const f = fitted(at);
  for (let i = 0; i < at.length; i += 3)
    assert.ok(reach(f, at[i] - f.x, (at[i + 1] - f.y) / f.long, at[i + 2] - f.z) <= 1, 'the hull comes through');
  assert.ok(f.wide[0] < 150 && f.wide[1] < 260 && f.wide[2] < 480 && f.wide[3] > f.wide[2], `a wedge: ${f.wide.map(Math.round)}`);
}

// ---- an ion hit is no shield: arcs on the hull, and no shell round the ship ----
{
  const hit = ship();
  world.units = [hit];
  step(0.1, 10); // (past the speck that readies both draws)
  let lit = 0;
  for (let i = 0; i < 30; i++) {
    hit.ionUntil = world.time + 5;
    step(0.1);
    assert.equal(fx.shells.geometry.instanceCount, 0, 'an ion hit draws a shell');
    if (!quiet()) lit++;
  }
  assert.ok(lit > 8, `arcs show in ${lit} of 30 looks`);
  hit.ionUntil = 0;
  step(0.1, 30);
  assert.ok(quiet());
  world.units = [];
}

// ---- a storm at a place (storm.js): its circle, then the storm, in the fog too, and gone soon after the last word of it ----
{
  world.units = [];
  world.viewFogged = () => true;
  for (const open of [false, true]) {
    fx.storm(500, 0, 1100, open, 0.5);
    step(0.1, 3);
    assert.ok(!quiet(), open ? 'the storm' : 'its mark');
    const at = fx.light.geometry.attributes.position?.array;
    if (at) assert.ok(at.subarray(0, 300).every(Number.isFinite));
    step(0.1, 10);
    assert.ok(quiet(), 'over');
  }
  world.viewFogged = () => false;
}

// ---- what an ability does decides, not what its kind is called ----
const look = (kind, mods, more) => lookOf(def(kind, { mods, ...more })).look;
assert.equal(look('TURBO', { SPEED_MULTIPLIER: 1.5 }), 'engines');
assert.equal(look('TURBO', { SPEED_MULTIPLIER: 1.5, WEAPON_DELAY_MULTIPLIER: 0.5 }), 'strike');
assert.equal(look('POWER_TO_WEAPONS', { WEAPON_DELAY_MULTIPLIER: 0.5 }), 'guns');
assert.equal(look('POWER_TO_WEAPONS', { TAKE_DAMAGE_MULTIPLIER: 0.4 }), 'plates');
assert.equal(look('SPOILER_LOCK', { TAKE_DAMAGE_MULTIPLIER: 0.25, SPEED_MULTIPLIER: 0.01 }), 'barrier');
assert.equal(look('SPOILER_LOCK', { SPEED_MULTIPLIER: 1.2 }, { toggle: true }), 'foils');
assert.equal(look('ROCKET_ATTACK', {}, { duration: 3 }), 'volley');
assert.equal(look('ROCKET_ATTACK', {}, { toggle: true }), 'ammo');
assert.ok(look('SOMETHING_NEW', {}), 'a kind not known here is still drawn');

// ---- it begins and ends with the ability ----
step(0.1, 5); // (its shaders are made ready)
assert.ok(quiet(), 'nothing on, nothing drawn');
for (const [kind, mods] of [
  ['TURBO', { SPEED_MULTIPLIER: 2 }],
  ['DEFEND', {}],
  ['FULL_SALVO', {}],
  ['INTERDICT', {}],
  ['STEALTH', {}],
  ['LEECH_SHIELDS', {}],
  ['SPELL_OF_STORM', {}],
  ['FORCE_STRIKE', {}],
  ['ASSASSINATION_PROTOCOL', {}],
  ['BOARDING_PARTY', {}],
  ['OVERRIDE', {}]
]) {
  const a = ability(kind, { mods }),
    u = ship([a]);
  world.units = [u];
  step(0.1, 3);
  assert.equal(drawn(), 0, `${kind} is not on yet`);
  a.active = true;
  a.timer = 30;
  step(0.1, 4);
  assert.ok(drawn() > 0, `${kind} is on`);
  // it stays, for as long as it works
  step(1, 20);
  assert.ok(drawn() > 0);
  u.obj.visible = false;
  step();
  assert.equal(drawn(), 0, `${kind} in the fog is not drawn`);
  u.obj.visible = true;
  step(0.1, 5);
  assert.ok(drawn() > 0);
  a.active = false;
  step(0.1, 8);
  assert.equal(drawn(), 0, `${kind} has ended`);
  assert.equal(fx.looks.length, 0);
  a.active = true;
  step(0.1, 4);
  u.dead = true;
  u.obj.removeFromParent();
  step(0.1, 2);
  assert.equal(fx.looks.length, 0, 'and goes with its ship');
}
// one of a moment is seen by its wait beginning; not when the page joins while it waits
for (const kind of ['FOW_REVEAL_PING', 'WEAKEN_ENEMY', 'BUZZ_DROIDS', 'HARMONIC_BOMB']) {
  const a = ability(kind, { duration: 0 }),
    u = ship([a]);
  a.cooldown = 40;
  world.units = [u];
  step(0.1, 3);
  assert.equal(drawn(), 0);
  a.cooldown = 0;
  step();
  a.cooldown = 60;
  step(0.1, 2);
  assert.ok(drawn() > 0, kind);
  a.cooldown = 50;
  step(0.5, 14);
  assert.equal(drawn(), 0, `${kind} is over`);
}
// a cloaked foe is given away by nothing
{
  const a = ability('STEALTH'),
    u = ship([a], { player: team(1), cloaked: true });
  a.active = true;
  world.units = [u];
  step(0.1, 5);
  assert.equal(drawn(), 0);
}

// ---- places and beams ----
world.units = [];
world.reveals = [{ team: 1, x: 0, y: 0, r: 500, until: world.time + 15 }];
step(0.1, 3);
assert.equal(drawn(), 0, 'what the other side has found is not told');
world.reveals = [{ team: 0, x: 0, y: 0, r: 500, until: world.time + 15 }];
step(0.1, 3);
assert.ok(drawn() > 0);
world.reveals = [];
step();
assert.equal(drawn(), 0);
assert.equal(fx.flash(0, 0, 0, 300, 0xff66cc), true);
assert.equal(fx.flash(0, 0, 0, 300, 0xffffff), false, 'the engine keeps its other flashes');
step();
assert.ok(drawn() > 0);
step(0.5, 6);
assert.equal(drawn(), 0);
fx.flash(0, 0, 0, 300, 0xff66cc);
world.viewFogged = () => true;
step();
assert.equal(drawn(), 0, 'nor one in the fog');
world.viewFogged = () => false;
step(1, 3);
{
  const pull = ability('TRACTOR_BEAM', { toggle: true }),
    drain = ability('LEECH_SHIELDS'),
    a = ship([pull, drain]),
    b = ship([], { x: 1500, player: team(1) });
  pull.active = drain.active = true;
  world.units = [a, b];
  world.beams = [
    { a, b, width: 30, color: [0, 0, 1], kind: 'tractor' },
    { a, b, width: 12, color: [0, 0, 1] },
    { a, b, width: 5, color: [1, 1, 1] }
  ];
  step(0.1, 3);
  assert.deepEqual(
    world.beams.map(x => x.drawn),
    [true, true, false],
    "other beams stay the engine's"
  );
  assert.ok(
    fx.looks.some(o => o.u === b && o.look === 'grip') && fx.looks.some(o => o.u === b && o.look === 'drained'),
    'both show on what they hold'
  );
  world.beams = [];
  world.units = [];
  a.dead = b.dead = true;
  step(0.1, 8);
}

// ---- what the battle tells of other ships ----
{
  assert.ok(allowed(['fx', 'abilityState', []]));
  const u = ship(),
    v = ship([], { x: 500 }),
    craft = ship([], { isFighter: true });
  const sent = [],
    w = { units: [u, v, craft], time: 0, fx: { abilityState: rows => sent.push(rows.map(r => [...r])) } };
  tellAbilityStates(w);
  assert.equal(sent.length, 0, 'a quiet battle says nothing');
  u.statuses = [{ kind: 'WEAKEN' }, { kind: 'CONCENTRATE' }, { kind: 'OTHER' }];
  craft.statuses = v.statuses = [{ kind: 'GW_AURA' }]; // (Brilliant Leadership is told to nobody else)
  w.time = 0.3;
  tellAbilityStates(w);
  assert.deepEqual(sent.at(-1), [
    [u, 'weak', 0, null],
    [u, 'mark', 0, null]
  ]);
  for (let i = 0; i < 40; i++) {
    w.time += 0.05;
    tellAbilityStates(w);
  }
  assert.ok(sent.length <= 3, `said again now and then, not each step (${sent.length})`);
  // the page draws it, for ships it sees, and it lapses if no word comes
  world.units = [u, v];
  fx.told(sent.at(-1));
  step(0.1, 4);
  assert.ok(fx.looks.some(o => o.look === 'weak') && fx.looks.some(o => o.look === 'mark'));
  for (const junk of [undefined, null, [], [[null, 'weak']], [[u, 'nonsense']], [[u]], 'x']) fx.told(junk);
  step(0.1, 8);
  assert.equal(drawn(), 0, 'what it does not know it passes over');
  fx.told(sent.at(-1));
  step(0.1, 4);
  step(0.5, FORGET * 2 + 4);
  assert.equal(drawn(), 0, 'silence ends it');
  u.statuses = [];
  w.time += 0.3;
  tellAbilityStates(w);
  assert.deepEqual(sent.at(-1), [], 'its end is told');
  const said = sent.length;
  w.time += 10;
  tellAbilityStates(w);
  assert.equal(sent.length, said);
  // all it says is known to the page
  const boom = ability('SUPER_LASER');
  boom.active = true;
  boom.data = { target: v, phase: 'charge' };
  u.abilities = [boom];
  for (const [, state] of abilityStates(w)) assert.ok(STATES[state]);
  assert.equal(abilityStates(w)[0][2], 0);
  boom.data.phase = 'fire';
  assert.deepEqual(abilityStates(w)[0].slice(1), ['beam', 1, v]);
  // an officer's help: told of the flagship, drawn on the ships it reaches
  {
    const wc = { ship: u, pid: 0, reach: 1000, leads: 0.1, led: [v], actives: [{ rally: {}, until: 5, ready: 9, every: 10 }] };
    const w2 = { units: [u, v, craft], time: 1, warCommander: wc },
      act = a => ((wc.actives[0] = { until: 5, ready: 9, every: 10, ...a }), abilityStates(w2));
    u.abilities = [];
    v.statuses = craft.statuses = [];
    assert.deepEqual(act({ rally: {} }), [[u, 'rallier', 1000, null]]);
    assert.deepEqual(act({ rally: { all: true } }), [[u, 'rallier', 0, null]]);
    assert.equal(act({ hull: 0.1, near: 0.5 })[0][1], 'mend');
    assert.equal(act({ refresh: 0.5, until: 0, ready: 10.5 })[0][1], 'supplier');
    assert.deepEqual(act({ refresh: 0.5, until: 0, ready: 5 }), [], 'long ago');
    // a jump: told of once the flagship is out of hyperspace again
    u.hyper = { f: 40 };
    assert.deepEqual(act({ jump: true, until: 0, ready: 9 }), [], 'still arriving');
    u.hyper = null;
    assert.equal(act({ jump: true, until: 0, ready: 6.5 })[0][1], 'jump', 'arrived, 4.5 s after the order');
    assert.deepEqual(act({ jump: true, until: 0, ready: 3 }), [], 'long ago');
    const shown = () =>
      fx.looks
        .filter(o => o.seen === fx.frame)
        .map(o => o.look + (o.u === u ? 0 : o.u === v ? 1 : 2))
        .sort()
        .join();
    const on = rows => (fx.told(rows), step(0.1, 2), shown());
    assert.equal(on([[u, 'rallier', 1000, null]]), 'rallier0,rally1');
    assert.equal(on([[u, 'rallier', 100, null]]), 'rallier0');
    assert.equal(on([[u, 'rallier', 0, null]]), 'rallier0,rally1');
    assert.equal(on([[u, 'mend', 0, null]]), 'mend0');
    assert.equal(on([[u, 'supplier', 0, null]]), 'supplier0,supply1');
    assert.equal(on([]), '');
    world.warLead = { ship: u, reach: 1000 };
    assert.equal(on([]), 'aura1,lead0', "the page's own leadership");
    world.warLead = null;
    world.warCommander = wc;
    assert.equal(on([]), 'aura1,lead0', 'and in a battle of its own');
    const own = world.viewer;
    world.viewer = { ...team(1) };
    assert.equal(on([]), '', "but never the other side's");
    world.viewer = own;
    world.warCommander = null;
    assert.equal(leadReach(wc), 1000);
    assert.equal(leadReach({ reach: 1000 }), 0);
    step(0.1, 8);
  }
  // every state can be drawn
  for (const state of Object.keys(STATES)) {
    fx.told([[u, state, 300, v]]);
    u.abilities = [];
    step(0.1, 3);
    assert.ok(drawn() > 0, state);
    fx.told([]);
    step(0.1, 8);
  }
}

// ---- its size is its own, and that of its model once it is there ----
{
  const u = ship([], { r: 2000 });
  u.visualRadius = 0;
  assert.equal(shapeOf(u), null);
  u.visualRadius = 2000;
  const s = shapeOf(u);
  assert.equal(shapeOf(u, s), s);
  u.visualRadius = 4000;
  assert.notEqual(shapeOf(u, s), s);
  assert.ok(shapeOf(ship([], { engineGlows: [] })).engines.length, 'a ship with no engine lights has engines');
}

// ---- a great battle: bounded ----
{
  const kinds = [
    ['TURBO', { SPEED_MULTIPLIER: 2 }],
    ['DEFEND', {}],
    ['FULL_SALVO', {}],
    ['SPOILER_LOCK', { TAKE_DAMAGE_MULTIPLIER: 0.2 }],
    ['INTERDICT', {}],
    ['SENSOR_JAMMING', {}]
  ];
  world.units = Array.from({ length: 400 }, (_, i) => {
    const [kind, mods] = kinds[i % kinds.length],
      a = ability(kind, { mods });
    a.active = true;
    return ship([a], { x: i * 10 });
  });
  step(0.05, 20);
  assert.ok(fx.looks.length <= MOST.looks && fx.shells.n <= MOST.shells && fx.light.n <= MOST.vertices);
  const t = performance.now();
  step(0.016, 100);
  console.log(`400 ships with an ability on: ${((performance.now() - t) / 100).toFixed(2)} ms a frame on this processor`);
  let meshes = 0;
  scene.traverse(o => (meshes += !!o.isMesh));
  assert.equal(meshes, 2, 'two draws, whatever is on');
}

// ---- off ----
assert.equal(FX_NEEDS.abilities, 1);
setFxChoice('off');
step(0.1, 2);
assert.equal(fx.light.mesh.visible, false);
assert.equal(fx.shells.mesh.visible, false);
assert.equal(fx.looks.length, 0);
assert.equal(fx.flash(0, 0, 0, 300, 0xff66cc), false, 'the engine draws its own again');
assert.equal(fx.beam({ a: world.units[0], b: world.units[1], kind: 'tractor' }, new THREE.Vector3(), new THREE.Vector3()), false);
assert.equal(fx.replaces(ability('SENSOR_JAMMING')), false);
setFxChoice('auto');
assert.equal(fx.replaces(ability('SENSOR_JAMMING')), true);
fx.dispose();
let left = 0;
scene.traverse(o => (left += !!o.isMesh));
assert.equal(left, 0, 'nothing is left behind');

// ---- one text for both renderers ----
for (const code of [ribbonWgsl(), shellWgsl()]) {
  assert.ok(!/\b(float|vec[234]) \w+ ?[=(,)]/.test(code), 'no GLSL is left in the WGSL');
  assert.ok(!/\bvec[234]\(/.test(code));
}
for (const code of [ribbonFragment, shellFragment]) assert.ok(!/\?/.test(code.replace(/\/\/.*/g, '')), 'no ?: (WGSL has none)');

// ---- the ships of Remake ----
const mod = process.env.SWR_TEST_MOD;
if (mod && existsSync(mod)) {
  const { bootWar } = await import('../war/headless.mjs'),
    { abilitiesOfSquadron, parseAbilities } = await import('../public/js/game/abilities.js');
  const { engine, sides } = await bootWar({ mod, holdSeconds: 0 }),
    ours = new Set(sides.map(s => s.toUpperCase())),
    found = {},
    unknown = {};
  for (const t of engine.db.types.values()) {
    const craft = /squadron/i.test(t.tag) && engine.db.type((t.str('Squadron_Units') || '').split(/[\s,]+/)[0]);
    if (
      !(craft || t.str('Space_Model_Name')) ||
      !(t.str('Affiliation') || '')
        .toUpperCase()
        .split(/[\s,]+/)
        .some(a => ours.has(a))
    )
      continue;
    for (const d of craft ? abilitiesOfSquadron(t, craft) : parseAbilities(t)) {
      const it = lookOf(d),
        { look } = it;
      if (it === UNKNOWN.on || it === UNKNOWN.once) (unknown[`${d.kind} (${d.label})`] ||= []).push(t.name);
      if (look) assert.equal(typeof AbilityFx.prototype[look], 'function', `${t.name}: ${d.kind} -> ${look}`);
      else assert.ok(WHY[d.kind], `${t.name}: ${d.kind} is not drawn, and nothing says why`);
      ((found[look || 'elsewhere'] ||= {})[d.kind] ||= new Set()).add(t.name);
    }
  }
  assert.deepEqual(unknown, {}, 'nothing says what these are');
  assert.ok(Object.keys(found).length > 12);
  for (const [look, kinds] of Object.entries(found))
    console.log(
      look.padEnd(11),
      Object.entries(kinds)
        .map(([k, s]) => `${k} ${s.size}`)
        .join(', ')
    );
} else console.log('(without Remake: its ships are not looked up)');
console.log('war ability fx: ok');
process.exit(0);
