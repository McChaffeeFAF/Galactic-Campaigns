// Galactic War fork (GPL-3.0-or-later): hyperspace arrivals and departures (war/hyperjump.js): they are told from what a battle
// fought elsewhere sends too, change nothing of the battle, are bounded, go away again, and "off" does nothing at all.
// Needs neither the game nor a mod.
//
//   node tools/test-war-hyperjump.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from '../public/vendor/three/build/three.module.js';
import { HYPER } from '../public/js/game/sim.js';
import { HyperJumps, hyperJumps, jumpTint } from '../public/js/game/war/hyperjump.js';
import { freeWarEffects } from '../public/js/game/war/shipdeath.js';
import { FX_NEEDS, setFxChoice, warFx } from '../public/js/game/war/fxlevel.js';

const camera = new THREE.PerspectiveCamera(45, 16 / 9, 5, 1e5);
camera.up.set(0, 0, 1);
camera.position.set(0, -4500, 4500);
camera.lookAt(0, 0, 0);
camera.updateMatrixWorld(true);
camera.updateProjectionMatrix();

let ids = 0;
function ship(r, { vong = false, fighter = false, x = 0, y = 0, heading = 0.4 } = {}) {
  const obj = new THREE.Group();
  obj.matrixAutoUpdate = false;
  const u = {
    id: ++ids,
    type: { name: vong ? 'War_Vong_Test' : 'Test' },
    model: { model: {}, box: new THREE.Box3(new THREE.Vector3(-r * 0.4, -r, -r * 0.2), new THREE.Vector3(r * 0.4, r, r * 0.2)) },
    obj,
    visualRadius: r,
    isFighter: fighter,
    isMobile: true,
    player: { id: 0 },
    proxies: [{ name: 'pe_engine', local: { x: -r * 0.9, y: 0, z: 0 } }],
    x,
    y,
    z: 0,
    heading,
    hyper: null
  };
  place(u);
  return u;
}
function place(u) {
  u.obj.position.set(u.x, u.y, u.z);
  u.obj.quaternion.setFromAxisAngle(new THREE.Vector3(0, 0, 1), u.heading + Math.PI / 2);
  u.obj.updateMatrix();
}
/** Ship `u` at frame `f` of a jump to (tx, ty), as sim.js has it, or as spacemirror.js makes it of what it is sent. */
function jumpAt(u, f, tx, ty, mirrored) {
  if (f >= HYPER.frames) {
    u.x = tx;
    u.y = ty;
    u.hyper = null;
    return place(u);
  }
  const i = Math.floor(f),
    left = HYPER.far - (HYPER.gone[i] + (HYPER.gone[i + 1] - HYPER.gone[i]) * (f - i));
  u.x = tx - Math.cos(u.heading) * left;
  u.y = ty - Math.sin(u.heading) * left;
  place(u);
  const shown = f >= HYPER.show,
    dark = shown ? 1 - (f - HYPER.show) / (HYPER.frames - HYPER.show) : 1;
  if (mirrored) u.hyper ||= { f: 0, tx: u.x, ty: u.y, h: u.heading };
  else u.hyper ||= { tx, ty, h: u.heading };
  Object.assign(u.hyper, { shown, dark }, mirrored ? null : { f });
}
const makeRenderer = () => ({ scene: new THREE.Scene(), post: { heat: true, heatScene: new THREE.Scene() } });
const sound = fx => {
  for (const b of [fx.light, fx.dark, fx.lens]) {
    for (const at of Object.values(b.geometry.attributes))
      for (let i = 0; i < b.n * at.itemSize; i++) assert.ok(Number.isFinite(at.array[i]));
    assert.ok(b.n <= b.most);
  }
  assert.ok(fx.lit <= 5 && fx.jumps.length <= 400);
};
const kinds = b => new Set(Array.from({ length: b.n }, (_, i) => b.look[i * 4]));
function frame(fx, units, dt = 1 / 60) {
  const seen = units.filter(u => !u.dead).map(u => (u.obj.visible = fx.see(u, dt)));
  fx.update(dt, camera);
  sound(fx);
  const drawn = units.map(u => u.obj.matrix.clone());
  fx.unbend();
  return { seen, drawn };
}

assert.equal(FX_NEEDS.arrivals, 1);
setFxChoice('off');
const off = makeRenderer();
assert.equal(hyperJumps(off), null);
assert.ok(!off.hyperJumps && !off.scene.children.length, 'off makes nothing');
const dim = ship(100);
jumpAt(dim, 60, 0, 0);
assert.equal(jumpTint(dim), null, "off keeps the game's own black");
setFxChoice('low');
assert.ok(warFx('arrivals'));

const renderer = makeRenderer(),
  fx = hyperJumps(renderer);
assert.ok(fx instanceof HyperJumps && hyperJumps(renderer) === fx);
// warmed up in the first frames, then nothing to draw while nobody jumps
frame(fx, []);
assert.ok(fx.light.i && fx.dark.i && fx.lens.i, 'each shader is drawn once ahead of time');
for (let i = 0; i < 5; i++) frame(fx, [ship(50)]);
assert.ok(!fx.light.i && !fx.dark.i && !fx.lens.i && !fx.jumps.length);

// an arrival: the same pictures here and in a battle fought elsewhere; the ship itself is left as it was
const told = [];
for (const mirrored of [false, true]) {
  const u = ship(380),
    all = new Set(),
    at = {};
  for (let f = 0; f < 160; f += 0.5) {
    jumpAt(u, f, 700, 0, mirrored);
    const before = JSON.stringify([u.x, u.y, u.z, u.heading, u.hyper, u.obj.matrix.elements]);
    const { drawn } = frame(fx, [u]);
    assert.equal(JSON.stringify([u.x, u.y, u.z, u.heading, u.hyper, u.obj.matrix.elements]), before, 'nothing of the ship is changed');
    if (f === 40) assert.ok(drawn[0].determinant() > u.obj.matrix.determinant() * 1.2, 'the hull is drawn out as it rushes in');
    if (f === 70) assert.ok(drawn[0].equals(u.obj.matrix));
    for (const k of kinds(fx.light)) all.add(k);
    if (f === 32 || f === 50 || f === 100) at[f] = [...kinds(fx.light)].sort().join();
    if (f > 45) assert.equal(kinds(fx.dark).size, 0);
  }
  assert.deepEqual([...all].sort(), [0, 1, 2, 3, 4, 5], 'pinpoint, streak, trails, flash, ripple, engines');
  assert.equal(at[32], '0', 'only the pinpoint before it is in sight');
  told.push(JSON.stringify(at));
  assert.equal(fx.jumps.length, 0, 'over');
}
assert.equal(told[0], told[1]);

// joined, or switched on, in the middle: it carries on from there
const late = ship(380);
jumpAt(late, 52, 0, 0, true);
frame(fx, [late]);
assert.ok(kinds(fx.light).has(3));
// paused: the picture stands still
const was = Array.from(fx.light.look.slice(0, fx.light.n * 4));
for (let i = 0; i < 20; i++) frame(fx, [late], 0);
assert.deepEqual(Array.from(fx.light.look.slice(0, fx.light.n * 4)), was);
// dies, or is taken away: its light fades by itself
late.dead = true;
frame(fx, [late]);
assert.equal(fx.jumps.length, 1);
for (let i = 0; i < 90; i++) frame(fx, [late]);
assert.equal(fx.jumps.length, 0);

// the Yuuzhan Vong: no blue light at all, a dent, and the ship is only seen once it is pushed out
const v = ship(440, { vong: true });
let hidden = 0;
for (let f = 0; f < 155; f += 0.5) {
  jumpAt(v, f, 0, 0);
  const { seen } = frame(fx, [v]);
  if (v.hyper?.shown && !seen[0]) hidden++;
  if (f === 41 || f === 50) assert.ok(kinds(fx.dark).has(6) && kinds(fx.lens).has(9));
  for (const k of kinds(fx.light)) assert.equal(k, 7);
}
assert.ok(hidden > 5 && hidden < 30);

// leaving: found from the leap alone, whether or not the ship is marked as withdrawing
for (const vong of [false, true]) {
  const u = ship(380, { vong });
  for (let i = 0; i < 60; i++) {
    u.x += Math.cos(u.heading) * 4; // (the last stretch before the leap, at 8.125 a step)
    u.y += Math.sin(u.heading) * 4;
    place(u);
    assert.ok(frame(fx, [u]).seen[0] && !fx.jumps.length, 'a ship under way is no departure');
  }
  let gone = false;
  for (let i = 0; i < 120; i++) {
    u.x += Math.cos(u.heading) * 250;
    u.y += Math.sin(u.heading) * 250;
    place(u);
    const { seen } = frame(fx, [u]);
    if (i === 2) assert.ok(vong ? kinds(fx.dark).has(6) : kinds(fx.light).has(1) && kinds(fx.light).has(3));
    if (gone) assert.ok(!seen[0], 'what has left is not seen again');
    gone ||= !seen[0];
  }
  assert.ok(gone);
  assert.equal(fx.light.n + fx.dark.n, 0);
  for (let i = 0; i < 3; i++) frame(fx, []);
  assert.equal(fx.jumps.length, 0);
}
// a ship pushed or turned about, or put elsewhere, has not left
const pushed = ship(380);
frame(fx, [pushed]);
pushed.y += 600;
frame(fx, [pushed]);
assert.equal(fx.jumps.length, 0);
// the battle moves on in whole steps, thirty a second: seen at any frame rate and speed, and for the longer leaps of some sides
for (const [rate, leap] of [
  [1 / 240, 500],
  [1 / 144, 500],
  [1 / 60, 500],
  [1 / 20, 500],
  [1 / 144, 2000],
  [1 / 15, 2000]
]) {
  const u = ship(380);
  let clock = 0,
    steps = 0,
    out = false;
  for (let i = 0; i < 1.5 / rate; i++) {
    clock += rate;
    for (; steps < Math.floor(clock * 30); steps++) (u.x += Math.cos(u.heading) * leap), (u.y += Math.sin(u.heading) * leap);
    place(u);
    const { seen } = frame(fx, [u], rate);
    if (out) assert.ok(!seen[0]);
    out ||= !seen[0];
  }
  assert.ok(out, `leaving at ${1 / rate} frames a second, ${leap} a step`);
  for (let i = 0; i < 3; i++) frame(fx, []);
}
// a living ship put elsewhere straight ahead (a story's script), or whose leaps end, is soon there again, as it was
for (const leaps of [1, 10]) {
  const u = ship(380);
  frame(fx, [u]);
  for (let i = 0; i < leaps; i++) {
    u.x += Math.cos(u.heading) * 500;
    u.y += Math.sin(u.heading) * 500;
    place(u);
    frame(fx, [u], 1 / 30);
  }
  const at = u.obj.matrix.clone();
  for (let i = 0; i < 30; i++) frame(fx, [u]);
  assert.ok(u.obj.visible && !u.warLeaving && !u.hyper && u.obj.matrix.equals(at) && !fx.known.has(u));
  assert.ok(!fx.jumps.length);
}
// an enemy flies through the fog and comes out farther on: it has not leapt
const foggy = ship(380);
for (let i = 0; i < 5; i++) frame(fx, [foggy]);
for (let i = 0; i < 90; i++) frame(fx, []);
foggy.x += Math.cos(foggy.heading) * 900;
foggy.y += Math.sin(foggy.heading) * 900;
place(foggy);
frame(fx, [foggy], 1 / 30);
assert.ok(!fx.jumps.length && !foggy.warLeaving && foggy.obj.visible, 'out of the fog is no jump');

// one that is hidden as it leaves, and shown again, has its own colours
const hid = ship(380);
frame(fx, [hid]);
for (let i = 0; i < 2; i++) {
  hid.x += Math.cos(hid.heading) * 500;
  hid.y += Math.sin(hid.heading) * 500;
  place(hid);
  frame(fx, [hid], 1 / 30);
}
assert.ok(hid.warLeaving > 0);
for (let i = 0; i < 90; i++) frame(fx, []);
assert.ok(!hid.warLeaving && !fx.known.has(hid));

// craft that leap out one by one, as a story's scripted withdrawal has them
const leaper = ship(8, { fighter: true });
for (let i = 0; i < 40; i++) {
  leaper.x += Math.cos(leaper.heading) * (i < 5 ? 8 : 500);
  leaper.y += Math.sin(leaper.heading) * (i < 5 ? 8 : 500);
  place(leaper);
  leaper.obj.visible = frame(fx, [leaper], 1 / 30).seen[0];
  if (i === 4) assert.equal(fx.jumps.length, 0);
  if (i === 6) assert.ok(kinds(fx.light).has(1));
}
assert.ok(!leaper.obj.visible);
for (let i = 0; i < 3; i++) frame(fx, []);
// craft hang still while their side withdraws: each flicks out
const craft = [0, 1, 2, 3].map(i => ship(8, { fighter: true, x: i * 40 }));
for (const c of craft) c.player = { id: 5 }; // (no ship of whose side has just left)
for (let i = 0; i < 60; i++) frame(fx, craft);
assert.equal(fx.jumps.length, 0, 'not without a withdrawal');
for (const c of craft) c.retreatFlight = true;
for (let i = 0; i < 120; i++) frame(fx, craft);
assert.ok(craft.every(c => !c.obj.visible));
for (let i = 0; i < 3; i++) frame(fx, []);

// a great fleet at once: bounded, and quick
const fleet = Array.from({ length: 40 }, (_, i) =>
    ship(60 + (i % 5) * 150, { x: (i % 8) * 700 - 2500, y: (i >> 3) * 700 - 1500, vong: i % 9 === 0 })
  ),
  squads = Array.from({ length: 500 }, (_, i) => ship(8, { fighter: true, x: (i % 25) * 60, y: (i / 25) * 50 })),
  goals = [...fleet, ...squads].map(u => [u, u.x, u.y]);
for (const list of [fleet, [...fleet, ...squads]]) {
  const took = [];
  for (let f = 20; f < 155; f += 0.5) {
    for (const [u, x, y] of goals) if (list.includes(u)) jumpAt(u, f, x, y);
    const from = performance.now();
    for (const u of list) u.obj.visible = fx.see(u, 1 / 60);
    fx.update(1 / 60, camera);
    fx.unbend();
    took.push(performance.now() - from);
    sound(fx);
  }
  took.sort((a, b) => a - b);
  console.log(
    `  ${list.length} at once: ${took[took.length >> 1].toFixed(2)} ms a frame, 95th ${took[(took.length * 0.95) | 0].toFixed(2)}`
  );
  assert.equal(fx.jumps.length, 0);
}

// lights go into free slots only
const lights = {
  boltAt: { value: Array.from({ length: 16 }, () => new THREE.Vector4()) },
  boltTint: { value: Array.from({ length: 16 }, () => new THREE.Vector4()) },
  boltN: { value: 0 }
};
const l = ship(380);
jumpAt(l, 47, 0, 0);
l.obj.visible = fx.see(l, 0);
fx.update(0, camera);
fx.shine(lights);
assert.equal(lights.boltN.value, 1);
lights.boltN.value = 16;
fx.shine(lights);
assert.equal(lights.boltN.value, 16);
fx.unbend();

// the two shaders draw the same kinds, and all of it is freed
const gpu = readFileSync(new URL('../public/js/game/war/hyperjumpgpu.js', import.meta.url), 'utf8');
for (let k = 0; k <= 8; k++) assert.ok(gpu.includes(`kind == ${k}`), 'WGSL kind ' + k);
assert.ok(fx.light.material.vertexShader.includes(/includes\('(.*?)'\)/.exec(gpu)[1]));
let freed = 0;
for (const b of [fx.light, fx.dark, fx.lens]) b.material.addEventListener('dispose', () => freed++);
freeWarEffects(renderer);
assert.equal(freed, 3);
assert.ok(!renderer.hyperJumps && !renderer.scene.children.length && !renderer.post.heatScene.children.length);
hyperJumps(renderer);
setFxChoice('off');
assert.equal(hyperJumps(renderer), null, 'switched off in the middle');
assert.ok(!renderer.scene.children.length);
setFxChoice('auto');
console.log('war hyper jumps: ok');
