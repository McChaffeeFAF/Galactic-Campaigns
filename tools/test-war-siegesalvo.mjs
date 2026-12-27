// Galactic War fork (GPL-3.0-or-later): the Siege Salvo (war/siegesalvo.js, decision 311). The rules need no game data; with Remake
// there, the same is tried in the engine's own world, on a stand-in made here.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { ObjType } from '../public/js/gamedata.js';
import { parseXML } from '../public/js/xml.js';
import { aiUseAbilities, parseAbilities, refreshMods, tickAbilities, useAbility } from '../public/js/game/abilities.js';
import { warUseAbilities } from '../public/js/game/war/battleabilities.js';
import { siegeHurt, siegeLeast, siegeShells, siegeSpot, SIEGE_TIME } from '../public/js/game/war/siegesalvo.js';
import { SIEGE_SALVO as S } from '../public/js/game/war/heroshipdata.js';
import { allowed } from '../public/js/game/spaceauthority.js';

const xml = `<X><Unit_Abilities_Data><Unit_Ability><Type>${S.kind}</Type><Recharge_Seconds>${S.recharge}</Recharge_Seconds>
  <Expiration_Seconds>${Math.ceil(SIEGE_TIME)}</Expiration_Seconds><Effective_Radius>${S.range}</Effective_Radius></Unit_Ability></Unit_Abilities_Data></X>`;
const ability = () => parseXML(xml).children[0].children[0];
const type = (name, pop, cats = 'Frigate') => {
  const t = new ObjType('SpaceUnit', name);
  t.props.set('population_value', [String(pop)]);
  t.props.set('categorymask', [cats]);
  return t;
};
const dread = type('Dread', 90, 'Dreadnought');
dread.subs.set('unit_abilities_data', [ability()]);
const gun = name => ({ kind: 'HARD_POINT_WEAPON_SPECIAL', def: { name }, alive: true, crippled: false });
const guns = () => S.parts.map(gun);
const unit = (t, x, team, more = {}) => ({
  type: t,
  player: { id: team, team },
  x,
  y: 0,
  z: 0,
  hitRadius: 50,
  isMobile: true,
  maxRange: 1000,
  health: 1e5,
  maxHealth: 1e5,
  shield: 5e4,
  maxShield: 5e4,
  speed: 0,
  turnRate: 1,
  heading: 0,
  mods: {},
  statuses: [],
  hardpoints: [],
  syncObj() {},
  abilities: parseAbilities(t).map(d => ({ def: d, active: false, timer: 0, cooldown: 0, data: null, acc: 0 })),
  ...more
});
function stage(...units) {
  const w = {
    time: 0,
    campaign: null,
    min: { x: -1e5, y: -1e5 },
    max: { x: 1e5, y: 1e5 },
    marketOf: () => null,
    onEvent() {},
    units,
    seen: [],
    fx: { siegeSalvo: (u, x, y, r, what) => w.seen.at(-1) !== what && w.seen.push(what) },
    audio: { play() {} },
    damage(t, n, o) {
      assert.notEqual(o.shields, false, 'the slug meets shields');
      (t.blame ||= []).push(o.attacker);
      const held = Math.min(t.shield, n);
      t.shield -= held;
      if ((t.health -= n - held) > 0) return;
      if (t.cannotDie) return void (t.health = Math.max(1, t.health));
      t.dead = true;
    }
  };
  w.step = seconds => {
    for (let i = 0; i < Math.round(seconds * 10); i++) {
      w.time += 0.1;
      for (const u of units)
        if (!u.dead) {
          tickAbilities(w, u, 0.1);
          u.statuses = u.statuses.filter(s => s.until > w.time);
          refreshMods(u);
        }
      siegeShells(w, 0.1);
    }
  };
  return w;
}
const at = (x, y = 0) => ({ x, y });
const near = (a, b, by = 1) => Math.abs(a - b) < by;

// where it may be aimed
{
  const u = unit(dread, 0, 0, { hardpoints: guns() }),
    w = stage(u);
  assert.deepEqual([u.abilities[0].def.target, u.abilities[0].def.range, u.abilities[0].def.label], ['point', S.range, 'Siege Salvo']);
  assert.equal(useAbility(w, u, S.kind, true, at(S.range + 50)), 'Out of range');
  assert.equal(useAbility(w, u, S.kind, true, at(siegeLeast(u) - 10)), 'Too close');
  assert.equal(useAbility(w, u, S.kind), 'Select a location');
  for (const h of u.hardpoints) h.alive = false;
  assert.equal(useAbility(w, u, S.kind, true, at(3000)), 'The bow cannons are destroyed');
  assert.ok(allowed(['fx', 'siegeSalvo', []]), 'clients of a hosted battle are shown it');
}

// the whole of it: shields first, then the hull, whichever side; and the ship may go where it likes meanwhile
{
  const X = 3000,
    u = unit(dread, 0, 0, { hardpoints: guns() }),
    middle = unit(type('A', 30, 'Capital'), X, 1),
    edge = unit(type('B', 30, 'Capital'), X, 1, { y: S.radius + 45 }),
    clear = unit(type('C', 30, 'Capital'), X, 1, { y: S.radius + 55 }),
    own = unit(type('D', 30, 'Capital'), X + 60, 0),
    late = unit(type('E', 30, 'Capital'), X, 1, { y: 5000 }),
    station = unit(type('Station', 100, 'SpaceStructure'), X, 1, { y: -30, isMobile: false, isStation: true }),
    mega = unit(type('Executor_Star_Dreadnought', 200, 'Dreadnought'), X - 40, 1, { health: 2e4, shield: 1e5, maxShield: 1e5 }),
    player = unit(type('Bayonet', 30, 'Capital'), X + 20, 1, { warHero: true, health: 9e3 }),
    craft = unit(type('Wing', 0), X, 1, { isFighter: true, health: 100, shield: 0 }),
    w = stage(u, middle, edge, clear, own, late, station, mega, player, craft);
  assert.ok(!useAbility(w, u, S.kind, true, at(X)));
  w.step(0.3);
  assert.ok(near(u.mods.speed, S.speed, 0.01) && near(u.turnRate, S.turn, 0.01), 'slower, not stopped');
  useAbility(w, u, S.kind, false);
  assert.ok(u.abilities[0].active, 'a second press does not call it off');
  assert.equal(u.tip, undefined, 'its bow is on it');
  w.step(S.charge - 1);
  // drifted out of reach, and turned away: the shot goes where it was aimed all the same
  Object.assign(u, { x: -1500, y: 800, heading: 2.5 });
  assert.ok(middle.health === 1e5 && middle.shield === 5e4 && w.seen.every(s => s === 'charge'), 'nothing happens while it charges');
  w.step(1 + S.flight + 0.2);
  assert.ok(u.tip !== undefined, 'and brings its bow round, with nowhere else to go');
  assert.deepEqual([middle.shield, edge.shield, own.shield, clear.shield], [0, 0, 0, 5e4]);
  assert.deepEqual([station.shield, mega.shield, player.shield], [2.5e4, 5e4, 2.5e4], 'stations and those it spares keep half');
  assert.ok(middle.health === 1e5 && !craft.dead, 'ions leave hulls alone');
  late.y = 0; // it comes in between the shells
  w.step(S.apart);
  assert.deepEqual(
    w.seen.filter(x => x !== 'charge'),
    ['ion', 'ionhit', 'slug', 'slughit']
  );
  assert.ok(near(1e5 - middle.health, S.hull), `${middle.health}`);
  assert.ok(near(1e5 - edge.health, S.hull * S.edge, 400), `${edge.health}`);
  assert.ok(late.shield < 6e3 && late.health === 1e5, 'its shields were up');
  assert.ok(own.health < 7e4 && craft.dead);
  assert.ok(near(1e5 - station.health, S.hull * S.station - 2.5e4), 'stations take half as much again');
  assert.equal(clear.health, 1e5);
  assert.ok(mega.health === 2e4 && !mega.dead, 'its shields held');
  assert.ok(!player.dead && player.health >= 5e3 * 0.99 && !player.cannotDie, 'hurt, never lost');
  assert.deepEqual([own.blame[0], middle.blame[0]], [null, u.player]);
  assert.equal(u.health, 1e5);
  w.step(0.7);
  assert.ok(!u.abilities[0].active && u.abilities[0].cooldown > S.recharge - 2);
  assert.deepEqual([u.mods.speed, u.turnRate], [1, 1]);
  assert.ok(w.seen.lastIndexOf('charge') < w.seen.indexOf('slug'), 'the mark goes with the slug');
}
assert.ok(siegeHurt({ isMobile: true }, 0) === S.hull && siegeHurt({ isMobile: true }, S.radius) === 0);

// a ship a player flies is not turned for them
{
  const u = unit(dread, 0, 0, { heading: 2, pilot: {} }),
    w = stage(u);
  assert.ok(!useAbility(w, u, S.kind, true, at(3000)), 'a ship without such parts may fire');
  w.step(1);
  assert.ok(u.tip === undefined && near(u.mods.speed, S.speed, 0.01));
}

// a cannon shot out, both, and the ship lost: before a shell is away, and after
for (const [when, what, seen] of [
  [3, u => (u.hardpoints[0].alive = false), [0, 1]],
  [3, u => (u.hardpoints[1].crippled = true), [1, 0]],
  [3, u => u.hardpoints.forEach(h => (h.alive = false)), [0, 0]],
  [3, u => (u.dead = true), [0, 0]],
  [S.charge + 0.5, u => (u.dead = true), [1, 0]],
  [S.charge + S.apart + 0.5, u => (u.dead = true), [1, 1]]
]) {
  const u = unit(dread, 0, 0, { hardpoints: guns() }),
    foe = unit(type('A', 30, 'Capital'), 3000, 1),
    w = stage(u, foe);
  useAbility(w, u, S.kind, true, at(3000));
  w.step(when);
  what(u);
  w.step(SIEGE_TIME);
  assert.deepEqual([+w.seen.includes('ionhit'), +w.seen.includes('slughit')], seen, `${when}: ${what}`);
  if (!u.dead) assert.ok(!u.abilities[0].active, 'over');
}

// the computer
{
  const u = unit(dread, 0, 0, { hardpoints: guns() }),
    a = unit(type('A', 20, 'Capital'), 2000, 1),
    b = unit(type('B', 20, 'Capital'), 2300, 1),
    lone = unit(type('C', 25, 'Capital'), 2000, 1, { y: -2600 }),
    w = stage(u, a, b, lone);
  u.target = a;
  aiUseAbilities(w, u);
  assert.ok(!u.abilities[0].active);
  assert.equal(siegeSpot(w, u).y, 0, 'two together rather than one larger');
  w.units.push(unit(type('Own', 30, 'Capital'), 2100, 0));
  assert.equal(siegeSpot(w, u), null, 'not on top of its own, nor on one ship it would only scratch');
  w.units.push(unit(type('Base', 100, 'SpaceStructure'), 0, 1, { y: 4000, isStation: true, isMobile: false }));
  assert.equal(siegeSpot(w, u).y, 4000, 'a station');
  const twin = unit(dread, -300, 0, { hardpoints: guns() });
  w.units.push(twin);
  warUseAbilities(w, u);
  assert.ok(u.abilities[0].active);
  assert.equal(siegeSpot(w, twin), null, 'a second ship does not fire at the same place');
}

async function inTheEngine(db, archive) {
  const THREE = await import('../public/vendor/three/build/three.module.js');
  const Sim = await import('../public/js/game/sim.js');
  const { loadMap } = await import('../public/js/ted.js');
  const { preloadModels } = await import('../public/js/model.js');
  const { seedSim } = await import('../public/js/game/simrandom.js');
  const { WarHardpoints } = await import('../public/js/game/war/hardpoints.js');
  const { snapshot, restore } = await import('../public/js/game/savegame.js');
  // the stand-in: a ship with such cannons, by other names, and the ability
  const hull = db.type('Aggressor_Destroyer_CU'),
    t = new ObjType(hull.tag, 'War_Test_Siege');
  t.parent = hull;
  t.subs.set('unit_abilities_data', [ability()]);
  const parts = hull.list('HardPoints').map(n => {
    const from = db.hardpoint(n),
      which = /_MD_IP$/i.test(n) ? 0 : /_MD_AP$/i.test(n) ? 1 : -1;
    if (which < 0) return n;
    const h = new ObjType(from.tag, S.parts[which]);
    h.parent = from;
    db.hardpoints.set(h.name.toUpperCase(), h);
    return h.name;
  });
  assert.equal(parts.filter(n => S.parts.includes(n)).length, 2);
  t.props.set('hardpoints', [parts.join(', ')]);
  db.types.set('WAR_TEST_SIEGE', t);
  assert.equal(db.type('War_Test_Siege'), t);
  const SD = db.type('Star_Destroyer_IA'),
    names = new Set(),
    seen = new Set();
  for (const x of [t, SD]) Sim.modelsForType(x, null, names, seen);
  await preloadModels([...names].filter(Boolean));
  const file = [...archive.index.keys()].filter(n => /MAPS.*_SPACE_.*\.TED$/i.test(n)).sort()[0],
    map = await loadMap(file.split('\\').pop());
  const quiet = new Proxy(function () {}, { get: (o, k) => (k === Symbol.toPrimitive ? () => 0 : quiet), apply: () => undefined });
  const battle = () => {
    Sim.resetEntityIds();
    seedSim(3);
    const w = new Sim.World({ scene: new THREE.Scene(), fx: quiet, audio: quiet, map });
    w.modelOpts = { headless: true };
    w.artReady = () => true;
    w.onEvent = () => {};
    w.fog = false;
    w.skirmish = true;
    w.warHardpoints = new WarHardpoints();
    const ps = ['Underworld', 'Empire'].map((f, i) => w.addPlayer(new Sim.Player(i, w.addTeam(new Sim.Team(i, f)), { credits: 0 })));
    return {
      w,
      ps,
      put(x, p, px, py) {
        const u = w.spawn(x, ps[p], px, py, 0);
        return Object.assign(u, { holdFire: true, hyper: null });
      },
      run(secs) {
        for (let n = Math.round(secs * 30); n > 0; n--) w.update(1 / 30);
      }
    };
  };
  const shot = u => u.abilityState(S.kind);

  // under way: it keeps going, slower, and hits what is there; the ship a player flies is spared
  {
    const { w, put, run } = battle(),
      u = put(t, 0, -3000, 0),
      twin = put(t, 0, -3000, 2500),
      foe = put(SD, 1, 0, 0),
      flown = put(SD, 1, 0, 450);
    flown.pilot = { shipStep() {}, hpTarget: () => null };
    flown.health = 2000;
    for (const x of [u, twin]) x.setOrder({ kind: 'move', x: 2500, y: x.y - 1200 });
    run(8);
    const [ux, tx] = [u.x, twin.x];
    assert.ok(!w.useAbility(u, S.kind, true, { x: 0, y: 0 }));
    run(S.charge - 1);
    const [went, free] = [u.x - ux, twin.x - tx];
    assert.ok(went > free * 0.3 && went < free * 0.8, `${went} of ${free}: slower, not stopped`);
    assert.ok(foe.shield > 0 && foe.health === foe.maxHealth);
    const heldHull = foe.health;
    run(1 + S.flight + 0.1);
    assert.ok(foe.shield < foe.maxShield * 0.05 && foe.health === heldHull, `ions: ${foe.shield}`);
    run(S.apart);
    const lost = heldHull - foe.health;
    assert.ok(!foe.dead && lost > S.hull * 0.85 && lost <= S.hull * 1.01, `the slug: ${lost}`);
    assert.ok(!flown.dead && flown.health > 0);
    run(4);
    assert.ok(u.speed > (free / (S.charge - 1)) * 0.9, `and back to its own speed: ${u.speed}`);
    console.log(`     engine: a Star Destroyer in the middle loses its shields and ${Math.round(lost)} hull of ${foe.maxHealth}`);
  }

  // what is drawn of it never touches the battle's dice, whatever barrels the cannon has
  {
    const { SiegeFx } = await import('../public/js/game/war/siegefx.js');
    const { simRandomState } = await import('../public/js/game/simrandom.js');
    const { w, put, run } = battle(),
      u = put(t, 0, -3000, 0),
      foe = put(SD, 1, 0, 0),
      fx = new SiegeFx(new THREE.Scene()),
      cam = new THREE.PerspectiveCamera(60, 1, 1, 1e5),
      draw = secs => {
        for (let i = 0; i < secs * 30; i++) fx.update(1 / 30, cam, w.units);
      };
    run(0.5);
    cam.position.set(0, -2000, 2000);
    cam.lookAt(0, 0, 0);
    cam.updateMatrixWorld();
    for (const h of u.hardpoints) if (h.fireLocal?.[0]) h.fireLocal = [h.fireLocal[0], { x: 1, y: 2, z: 3 }];
    const dice = simRandomState();
    for (const [what, k] of [
      ['charge', 0.9],
      ['ion', S.flight],
      ['ionhit', 1],
      ['slug', S.flight],
      ['slughit', 1]
    ]) {
      fx.show(u, foe.x, foe.y, S.radius, what, k);
      draw(0.4);
      assert.ok(fx.n > 0 && fx.position.subarray(0, fx.n * 3).every(Number.isFinite), what);
    }
    draw(8);
    assert.ok(fx.n === 0 && !fx.salvos.size, 'and nothing of it stays');
    assert.deepEqual(simRandomState(), dice);
  }

  // with no orders it turns its bow on the place by itself
  {
    const { w, put, run } = battle(),
      u = put(t, 0, -3000, 0);
    put(SD, 1, 3000, 3000);
    u.setOrder({ kind: 'idle' });
    const h = u.heading;
    assert.ok(!w.useAbility(u, S.kind, true, { x: -3000, y: 3000 }));
    run(S.charge);
    assert.ok(Math.abs(u.heading - h) > 0.05, `turned ${u.heading - h}`);
  }

  // a whole fleet under way slowed at once: it slows by that much, and no more ships stall than in one that isn't slowed; and a
  // move order given just before or after the change is flown at the right speed too
  {
    const { addStatus } = await import('../public/js/game/abilities.js');
    const fleet = async share => {
      const { w, put, run } = battle();
      await w.paths.deterministic();
      const ships = Array.from({ length: 40 }, (_, i) => put(SD, 0, -6000 + (i % 8) * 700, -2500 + Math.floor(i / 8) * 900));
      for (const u of ships) u.setOrder({ kind: 'move', x: 9000, y: u.y });
      run(8);
      const before = ships.map(u => u.speed),
        stalled = new Set(),
        sum = () => ships.reduce((n, u) => n + u.speed, 0),
        from = sum();
      if (share < 1) for (const u of ships) addStatus(w, u, { kind: 'TEST', source: null, dur: 5, speed: share });
      for (let i = 0; i < 90; i++) {
        w.update(1 / 30);
        ships.forEach((u, k) => u.speed < before[k] * share * 0.5 && stalled.add(k));
      }
      return { stalled: stalled.size, share: sum() / from };
    };
    const free = await fleet(1),
      slow = await fleet(0.7);
    assert.ok(slow.stalled <= free.stalled + 2, `stalled ${slow.stalled}, against ${free.stalled}`);
    assert.ok(near(slow.share / free.share, 0.7, 0.1), `${slow.share} of its speed, against ${free.share}`);

    for (const gap of [0, 1, 5, 30]) {
      const { w, put, run } = battle(),
        u = put(SD, 0, -6000, 0);
      await w.paths.deterministic();
      run(1);
      u.setOrder({ kind: 'move', x: 9000, y: 0 });
      for (let i = 0; i < gap; i++) w.update(1 / 30);
      addStatus(w, u, { kind: 'TEST', source: null, dur: 8, speed: 0.5 });
      run(7);
      assert.ok(near(u.speed, u.maxSpeed / 2, 2), `ordered ${gap} steps before: ${u.speed} of ${u.maxSpeed}`);
      if (gap) run(1 - gap / 30);
      u.setOrder({ kind: 'move', x: 9000, y: 500 });
      run(8);
      assert.ok(near(u.speed, u.maxSpeed, 2), `and back: ${u.speed} of ${u.maxSpeed}`);
    }
  }

  // a battle saved between the two shells, and with one on its way, goes on with it: each lands once, when it would have, even
  // if its ship or its cannon is lost
  const [between, ion, slug] = [S.charge + S.flight + 0.4, S.charge + 0.5, S.charge + S.apart + 0.5];
  for (const [when, lost] of [[between], [ion], [slug], [slug, 'ship'], [slug, 'cannon']]) {
    const from = battle(),
      setup = { mapFile: 'x', teamFactions: ['Underworld', 'Empire'], players: [0, 1].map(i => ({ human: !i, team: i })) },
      u = from.put(t, 0, -3000, 0);
    from.put(SD, 1, 0, 0);
    assert.ok(!from.w.useAbility(u, S.kind, true, { x: 0, y: 0 }));
    from.run(when);
    if (lost === 'cannon') u.hardpoints.find(h => h.def.name === S.parts[1]).health = 0;
    if (lost === 'ship') from.w.kill(u, null);
    const rig = { x: 0, y: 0, dist: 1, yaw: 0, pitch: 0 },
      game = { world: from.w, renderer: { rig }, map, setup, human: from.ps[0], speed: 1, ui: { selection: [], groups: new Map() } },
      save = JSON.parse(JSON.stringify(snapshot(game, 'mid-shot'))),
      to = battle();
    restore({ world: to.w }, save);
    for (const x of to.w.units) x.holdFire = true;
    const of = x => to.w.units.find(y => y.type === x),
      foe = of(SD);
    assert.ok((lost === 'ship' || shot(of(t)).active) && foe.health === foe.maxHealth);
    to.run(SIEGE_TIME - when - 0.1);
    assert.equal(foe.health, foe.maxHealth, 'not early');
    to.run(0.2);
    const hurt = foe.maxHealth - foe.health;
    assert.ok(hurt > S.hull * 0.85 && hurt <= S.hull * 1.01, `saved at ${when} ${lost}: ${hurt}`);
    to.run(S.apart + S.flight);
    assert.ok(foe.maxHealth - foe.health <= hurt + 1, 'once');
    if (lost !== 'ship') assert.ok(!shot(of(t)).active && shot(of(t)).cooldown > S.recharge - 5);
  }
}

const mod = process.env.SWR_REMAKE || 'C:/Program Files (x86)/Steam/steamapps/workshop/content/32470/3372762649';
const { loadEngine, gamePath } = await import('../war/headless.mjs');
let game = existsSync(mod);
try {
  gamePath();
} catch {
  game = false;
}
if (game) {
  const { archive } = await loadEngine(gamePath(), mod);
  const { db } = await import('../public/js/gamedata.js');
  for (const n of Object.values(S.sounds)) assert.ok(db.sfx.has(n.toUpperCase()), `the sound ${n}`);
  await inTheEngine(db, archive);
}
console.log('ok   Siege Salvo');
process.exit(0);
