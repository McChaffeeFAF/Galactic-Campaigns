// Galactic War fork (GPL-3.0-or-later): how large ships die (war/shipdeath.js and war/shipcut.js): which
// ships, how their hulls are cut, that all of it is bounded and goes away again, and that the setting "off" does nothing at all.
// Needs neither the game nor a mod.
//
//   node tools/test-war-shipdeath.mjs
import assert from 'node:assert/strict';
import * as THREE from '../public/vendor/three/build/three.module.js';
import { cutHull, hullParts, seedOf, seeded } from '../public/js/game/war/shipcut.js';
import { ShipDeaths, deathPlan, freeWarEffects } from '../public/js/game/war/shipdeath.js';
import { setFxChoice, warFx } from '../public/js/game/war/fxlevel.js';

const type = (name, ...cats) => ({ name, categories: () => new Set(cats), str: () => '', list: () => [] });
const T = {
  frigate: type('Test_Frigate', 'FRIGATE'),
  capital: type('Test_Capital', 'CAPITAL'),
  mega: type('Test_Dreadnought', 'DREADNOUGHT'),
  vong: type('War_Vong_Test', 'CAPITAL'),
  corvette: type('Test_Corvette', 'CORVETTE')
};
const material = () => new THREE.ShaderMaterial({ uniforms: { tint: { value: new THREE.Vector4(1, 1, 1, 0) }, dissolve: { value: 0 } } });
let ids = 0;
function ship(t, r, x = 0) {
  const obj = new THREE.Group();
  const hull = new THREE.Mesh(new THREE.BoxGeometry(2 * r, r * 0.5, r * 0.3, 60, 8, 8), material()),
    tower = new THREE.Mesh(new THREE.BoxGeometry(r * 0.2, r * 0.2, r * 0.3, 4, 4, 4), material()),
    glow = new THREE.Mesh(new THREE.BoxGeometry(r, r, r), material());
  tower.position.set(-r * 0.6, 0, r * 0.25);
  glow.name = 'SHIELD';
  obj.add(hull, tower, glow);
  obj.position.set(x, 0, 0);
  obj.updateMatrixWorld(true);
  return {
    id: ++ids,
    type: t,
    obj,
    visualRadius: r,
    x,
    y: 0,
    z: 0,
    health: 100,
    maxHealth: 100,
    hardpoints: [],
    player: null,
    syncObj() {}
  };
}

// which ships, and for how long
assert.equal(deathPlan(ship(T.corvette, 60)), null);
assert.equal(deathPlan(ship(type('Test_Boat', 'FRIGATE'), 30)), null, 'too small');
for (const no of ['isFighter', 'isSquad', 'isStation', 'isPad']) assert.equal(deathPlan({ ...ship(T.capital, 300), [no]: true }), null, no);
// decision 423: a type first met before its model has loaded (next to no size yet) is asked about again once it has one
{
  const late = ship(type('Test_Late', 'DREADNOUGHT'), 1600),
    full = late.visualRadius;
  late.visualRadius = 20;
  assert.equal(deathPlan(late), null, 'no size yet');
  late.visualRadius = full;
  assert.ok(deathPlan(late), 'its model has come: it breaks up like any other');
  assert.equal(deathPlan(late), deathPlan(late), 'and the answer is kept');
}
const plans = { frigate: 63, capital: 384, mega: 4500, vong: 443 };
for (const k in plans) plans[k] = deathPlan(ship(T[k], plans[k]));
assert.ok(plans.frigate.seconds < plans.capital.seconds && plans.capital.seconds < plans.mega.seconds);
assert.ok(plans.frigate.cuts === 1 && plans.capital.cuts === 2 && plans.vong.vong && !plans.capital.vong);

// a hull is cut whole: nothing is lost, each piece keeps to its side, and the same ship breaks the same way
const u = ship(T.capital, 384),
  parts = hullParts(u.obj);
assert.equal(parts.length, 2, 'the shield is no hull');
const before = parts.map(p => Array.from(p.geometry.attributes.position.array));
const area = (g, m = new THREE.Matrix4()) => {
  const at = g.attributes.position,
    v = [0, 1, 2].map(() => new THREE.Vector3());
  let sum = 0;
  for (let i = 0; i < g.index.count; i += 3) {
    v.forEach((p, k) => p.fromBufferAttribute(at, g.index.getX(i + k)).applyMatrix4(m));
    sum += v[1].sub(v[0]).cross(v[2].sub(v[0])).length() / 2;
  }
  return sum;
};
function cut(vong, cuts, slices) {
  let left = 0,
    steps = 0;
  const g = cutHull(u.obj, parts, { cuts, seed: seedOf('x'), vong, due: () => slices && ++left % 3 === 0 });
  for (;;) {
    const { done, value } = g.next();
    if (done) return { hull: value, steps };
    steps++;
  }
}
const whole = parts.reduce((n, p) => n + area(p.geometry), 0);
for (const vong of [false, true])
  for (const cuts of [1, 2]) {
    const { hull } = cut(vong, cuts, false),
      again = cut(vong, cuts, true);
    assert.equal(hull.pieces.length, cuts + 1);
    assert.ok(again.steps > 20, 'worked in slices');
    const sum = hull.pieces.reduce((n, P) => n + P.meshes.reduce((k, m) => k + area(m.geometry), 0), 0);
    assert.ok(Math.abs(sum / whole - 1) < 0.002, `the plating is all there (${sum / whole})`);
    let last = -Infinity;
    hull.pieces.forEach((P, i) => {
      assert.ok(P.centre.getComponent(hull.ax) > last);
      last = P.centre.getComponent(hull.ax);
      assert.ok(P.edge && P.edge.index.count > 0 && P.rims.length > 0);
      for (const g of [P.edge, ...P.meshes.map(m => m.geometry)]) {
        for (const a of Object.values(g.attributes)) assert.ok(a.array.every(Number.isFinite));
        assert.ok(g.index.array.every(v => v < g.attributes.position.count));
      }
      P.meshes.forEach((m, k) =>
        assert.deepEqual(m.geometry.attributes.position.array, again.hull.pieces[i].meshes[k].geometry.attributes.position.array)
      );
    });
  }
parts.forEach((p, i) => assert.deepEqual(Array.from(p.geometry.attributes.position.array), before[i], 'the ship itself is not touched'));
const [a, b] = [seeded(5), seeded(5)];
for (let i = 0; i < 50; i++) assert.equal(a(), b());

// the effect, with a renderer that only listens
const camera = new THREE.PerspectiveCamera(45, 16 / 9, 1, 1e5);
camera.position.set(0, -2500, 2000);
camera.lookAt(0, 0, 0);
camera.updateMatrixWorld(true);
const told = [],
  renderer = { scene: new THREE.Scene(), camera, clones: [], renderer: null, explosion: (...x) => told.push(x) },
  fx = (renderer.shipDeaths = new ShipDeaths(renderer)),
  world = { units: [] };
const sound = () => {
  const { position, uv, look } = fx.geometry.attributes;
  for (const at of [position, uv, look]) for (let i = 0; i < fx.n * at.itemSize; i++) assert.ok(Number.isFinite(at.array[i]));
  assert.ok(fx.n <= fx.most && fx.puffs.length <= 1500 && fx.dying.length <= 14);
};
const run = (seconds, dt = 1 / 30) => {
  for (let t = 0; t < seconds; t += dt) fx.update(dt, camera, world);
  sound();
};
setFxChoice('high');
assert.ok(warFx('deaths'));
run(3);
assert.equal(fx.jobs.length, 0, 'made ready');
assert.equal(fx.n, 0);

// an explosion that is no ship's comes through, a frame later; a small one at once
assert.equal(fx.hold(9, 9, 9, 100, true, 'x'), true);
assert.equal(fx.hold(9, 9, 9, 10, false, 'x'), false);
fx.update(1 / 30, camera, world);
assert.deepEqual(told, [[9, 9, 9, 100, true, 'x']]);

// a ship that is nearly gone is cut ahead of time, an unhurt one is not
const hurt = ship(T.frigate, 63),
  well = ship(T.capital, 384);
hurt.health = 20;
world.units.push(hurt, well);
run(4);
assert.equal(fx.cut.get('Test_Frigate').state, 'ready');
assert.ok(!fx.cut.has('Test_Capital'));

// it dies: the mod's blast is dropped, the hull stands, breaks, drifts and goes
const children = renderer.scene.children.length,
  heard = [];
world.audio = { play: name => heard.push(name) };
world.units.length = told.length = 0;
fx.hold(hurt.x + 3, hurt.y - 2, hurt.z, 100, true, 'x'); // (told of from another thread: not quite where it stands)
assert.equal(fx.die(hurt, '', false, 5, 0, 0, 100), true);
run(1);
assert.ok(!told.length && fx.wrecks[0].age < 0 && fx.wrecks[0].pieces.length === 2 && fx.n > 0);
const [p, q] = fx.wrecks[0].pieces.map(x => x.group.position),
  apart = p.distanceTo(q);
run(12);
assert.ok(p.distanceTo(q) > apart + 5, 'the pieces part');
const paused = p.clone();
for (let i = 0; i < 30; i++) fx.update(0, camera, world);
assert.ok(p.equals(paused), 'a paused battle stands still');
run(60);
assert.ok(!fx.wrecks.length && !fx.puffs.length && fx.n === 0 && !fx.mesh.visible);
assert.equal(renderer.scene.children.length, children);
assert.equal(heard.length, 2, 'a first small blast, then its death, once'); // (a ship this small uses the same sound for both)
assert.ok(fx.clock > 60);
delete world.audio;
const was = heard.length;
fx.die(hurt, '', false, 0, 0, 0, 100);
world.audio = { play: name => heard.push(name) };
fx.last(fx.dying[0], fx.seams(fx.dying[0]), 0.8, false);
assert.equal(heard.length, was, 'a lesser blast is not a second death');
delete world.audio;
fx.clear();

// whatever goes wrong as a ship dies, the simulation goes on
assert.equal(fx.die(null, '', false, 0, 0, 0, 100), false);
assert.doesNotThrow(() => fx.joined(undefined));

// left to the mod: small ships, and those that spin away
assert.equal(fx.die(ship(T.corvette, 60), '', false, 0, 0, 0, 60), false);
assert.equal(fx.die(ship(T.capital, 384), '', true, 0, 0, 0, 60), false);

// far more than a battle loses, none foreseen: bounded, and all of it goes
for (let i = 0; i < 40; i++) {
  fx.die(ship([T.capital, T.vong, T.mega, T.frigate][i % 4], [384, 443, 4500, 63][i % 4], i * 500), '', false, 0, 0, 0, 100);
  run(0.3);
}
run(12);
assert.ok(fx.wrecks.filter(w => w.age < w.limit).length <= 9, String(fx.wrecks.length));
run(80);
assert.ok(!fx.wrecks.length && !fx.dying.length && !fx.puffs.length);

// one death that goes wrong ends alone, and the others go on
const warn = console.warn;
console.warn = () => {};
const bad = ship(T.frigate, 63),
  good = ship(T.frigate, 63, 900);
fx.die(bad, '', false, 0, 0, 0, 100);
fx.die(good, '', false, 0, 0, 0, 100);
fx.dying[0].booming = null;
run(3);
console.warn = warn;
assert.equal(fx.wrecks.length, 1);
assert.ok(fx.wrecks[0].age > 0);
fx.clear();
// and so does an explosion: the ones after it are not held for ever
fx.hold(0, 0, 0, 100, true, 'x');
renderer.explosion = () => {
  throw new Error('no such effect');
};
assert.throws(() => fx.release());
assert.ok(!fx.letGo && !fx.held.length);
renderer.explosion = (...x) => told.push(x);

// nothing solid to break: the mod's blast is let through
const empty = ship(T.capital, 384);
for (const o of empty.obj.children) o.visible = false;
told.length = 0;
fx.hold(0, 0, 0, 100, true, 'x');
assert.equal(fx.die(empty, '', false, 0, 0, 0, 100), false);
fx.update(1 / 30, camera, world);
assert.equal(told.length, 1);

// a ship breaks without the turrets it had lost and in its own colours, whichever ship of its type was cut
const armed = lost => {
  const u = ship(type('Test_Armed', 'CAPITAL'), 384);
  u.type = armedType;
  const guns = [-0.8, 0.1].map((x, i) => {
    const part = new THREE.Group();
    part.name = 'HP_' + i;
    part.add(new THREE.Mesh(new THREE.BoxGeometry(20, 20, 20, 2, 2, 2), u.obj.children[1].material));
    part.position.set(x * 384, 0, 90);
    part.visible = !lost.includes(i);
    u.obj.add(part);
    return { part, worldPos: v => v.set(0, 0, 0) };
  });
  u.hardpoints = guns;
  return u;
};
const armedType = type('Test_Armed', 'CAPITAL');
const corners = w =>
  w.pieces.reduce((n, q) => n + q.inner.children.reduce((k, m) => k + (m.material === fx.edges ? 0 : m.geometry.index.count), 0), 0);
const counts = [[0], [], [0, 1]].map(lost => {
  const u = armed(lost);
  fx.die(u, '', false, 0, 0, 0, 100);
  run(6);
  const w = fx.wrecks[fx.wrecks.length - 1],
    own = new Set(u.obj.children.flatMap(o => [o, ...o.children]).map(o => o.material));
  for (const q of w.pieces) for (const m of q.inner.children) assert.ok(m.material === fx.edges || own.has(m.material));
  return corners(w);
});
assert.ok(counts[1] > counts[0] && counts[0] > counts[2], String(counts));
fx.clear();

// the cut hulls: those in use stay, the one unused for longest goes, and what can't be cut is not tried again
fx.cut.clear();
for (let i = 0; i < 10; i++)
  fx.cut.set('T' + i, { name: 'T' + i, state: 'ready', used: fx.clock - 100 + ((i + 5) % 10), hull: { pieces: [] } });
assert.equal(fx.room(1000), false);
assert.equal(fx.room(), true);
assert.ok(!fx.cut.has('T5') && fx.cut.size === 9);
const odd = fx.order(ship(type('Test_Odd', 'CAPITAL'), 384), deathPlan(ship(T.capital, 384)));
fx.giveUp(odd);
fx.jobs.length = 0;
assert.ok(!fx.cut.has('Test_Odd') && fx.uncut.has('Test_Odd'));
fx.cut.clear();

// however much is going on, a blast has its core and ring
const o = new THREE.Vector3();
while (fx.puff(1, o, 1, 2, 5));
assert.equal(fx.puff(0, o, 1, 2, 5), null);
assert.ok(fx.puff(2, o, 1, 2, 5) && fx.puff(3, o, 1, 2, 5) && fx.puffs.length === 1500);
fx.clear();

// switched off: the mod's wrecks are left as they are, and all of it is freed; so too with the renderer
const watch = f => {
  const all = [f.geometry, f.material, f.edges, f.noise, f.hearts.geometry, f.hearts.material];
  for (const e of f.cut.values()) for (const P of e.hull?.pieces || []) all.push(P.edge, ...P.meshes.map(m => m.geometry));
  const gone = new Set();
  for (const x of all) x.addEventListener('dispose', () => gone.add(x));
  return () => {
    assert.equal(gone.size, all.length);
    assert.equal(renderer.shipDeaths, null);
    assert.equal(renderer.scene.children.length, 0);
  };
};
let freed = watch(fx);
setFxChoice('off');
fx.joined({ limit: 50, age: 0, holder: new THREE.Group(), proxies: [] });
assert.equal(fx.fading.length, 0);
fx.update(1 / 30, camera, world);
freed();
setFxChoice('auto');
const next = (renderer.shipDeaths = new ShipDeaths(renderer));
world.units.push(hurt);
for (let i = 0; i < 200; i++) next.update(1 / 30, camera, world);
assert.equal(next.cut.size, 1);
freed = watch(next);
freeWarEffects(renderer);
freed();
console.log('war ship deaths: ok');
