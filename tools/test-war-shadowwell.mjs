// Galactic War fork (GPL-3.0-or-later): the Mass Shadow Generator's weapon in battle (war/shadowwell.js, decision 254). The rules
// need no game data; with Remake there, the ship itself is checked too.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { ObjType } from '../public/js/gamedata.js';
import { parseXML } from '../public/js/xml.js';
import { aiUseAbilities, parseAbilities, refreshMods, tickAbilities, useAbility } from '../public/js/game/abilities.js';
import { warUseAbilities } from '../public/js/game/war/battleabilities.js';
import { pullShips, shadowHurt, shadowLeast, shadowSpot } from '../public/js/game/war/shadowwell.js';
import { MASS_SHADOW as W, SHADOW } from '../public/js/game/war/heroshipdata.js';

const xml = `<X><Unit_Abilities_Data><Unit_Ability><Type>${W.kind}</Type><Recharge_Seconds>${W.recharge}</Recharge_Seconds>
  <Expiration_Seconds>${W.charge + W.hold}</Expiration_Seconds><Effective_Radius>${W.range}</Effective_Radius><Disable_Movement>Yes</Disable_Movement></Unit_Ability></Unit_Abilities_Data></X>`;
const type = (name, pop, cats = 'Frigate') => {
  const t = new ObjType('SpaceUnit', name);
  t.props.set('population_value', [String(pop)]);
  t.props.set('categorymask', [cats]);
  return t;
};
const carrier = type(SHADOW.type, 11);
carrier.subs.set('unit_abilities_data', [parseXML(xml).children[0].children[0]]);
const unit = (t, x, team, more = {}) => ({
  type: t,
  player: { id: team, team },
  x,
  y: 0,
  z: 0,
  hitRadius: 50,
  isMobile: true,
  maxRange: 1000,
  health: 1000,
  maxHealth: 1000,
  shield: 500,
  maxShield: 500,
  speed: 0,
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
    dead: [],
    blamed: [],
    fx: { massShadow: (u, x, y, r, stage, k) => w.seen.push([stage, k]) },
    audio: { play() {} },
    damage(t, n, o) {
      assert.equal(o.shields, false);
      w.blamed.push([t.type.name, o.attacker]);
      if ((t.health -= n) > 0) return;
      if (t.cannotDie) return void (t.health = Math.max(1, t.health));
      t.dead = true;
      w.dead.push(t.type.name);
    }
  };
  w.step = seconds => {
    for (let i = 0; i < Math.round(seconds * 10); i++) {
      w.time += 0.1;
      for (const u of units) if (!u.dead) tickAbilities(w, u, 0.1);
      pullShips(w, 0.1);
    }
  };
  return w;
}
const at = x => ({ x, y: 0 });

// where it may be aimed
{
  const u = unit(carrier, 0, 0),
    w = stage(u);
  assert.deepEqual([u.abilities[0].def.target, u.abilities[0].def.range, u.abilities[0].def.label], ['point', W.range, 'Mass Shadow']);
  assert.equal(useAbility(w, u, W.kind, true, at(W.range + 100)), 'Out of range');
  assert.equal(useAbility(w, u, W.kind, true, at(shadowLeast(u) - 10)), 'Too close', 'it cannot catch itself');
  assert.ok(shadowLeast(u) > W.radius);
  assert.equal(useAbility(w, u, W.kind), 'Select a location');
}

// marked, then slowed and dragged in, then crushed: worst in the middle, whichever side it is on
{
  const u = unit(carrier, 0, 0),
    X = 2500,
    middle = unit(type('Cruiser', 60, 'Capital'), X + 60, 1),
    edge = unit(type('Battleship', 90, 'Capital'), X + W.radius - 60, 1),
    clear = unit(type('Frigate', 9), X + W.radius + 80, 1),
    own = unit(type('Harrower', 40, 'Capital'), X - 500, 0),
    craft = unit(type('Interceptor', 0), X, 1, { y: 900, isFighter: true }),
    station = unit(type('Station', 100, 'SpaceStructure'), X, 1, { y: 700, isMobile: false, isStation: true }),
    mega = unit(type('Executor_Star_Dreadnought', 200, 'Dreadnought'), X - 40, 1),
    player = unit(type('Bayonet', 30, 'Capital'), X + 20, 1, { warHero: true }),
    w = stage(u, middle, edge, clear, own, craft, station, mega, player);
  assert.ok(!useAbility(w, u, W.kind, true, at(X)));
  assert.equal(u.mods.speed, 0, 'it holds still');
  w.step(W.charge - 0.3);
  assert.ok(w.seen.length && w.seen.every(s => s[0] === 1), 'the place is marked while it charges');
  assert.ok(edge.x === X + W.radius - 60 && middle.health === 1000, 'and nothing else happens yet');
  assert.ok(useAbility(w, u, W.kind, true, at(X + 900)), 'the place cannot be moved');
  w.step(W.hold / 2);
  assert.ok(edge.mods.speed < 0.5 && edge.x < X + W.radius - 90, `slowed and dragged: ${edge.x}`);
  assert.ok(900 - craft.y > (X + W.radius - 60 - edge.x) * 1.5, 'fighters are dragged harder');
  assert.equal(station.y, 700, 'a station stays put');
  assert.equal(clear.x, X + W.radius + 80);
  assert.ok(middle.health === 1000);
  w.step(W.hold / 2 + 0.6);
  assert.ok(w.dead.includes('Cruiser'), 'a healthy capital ship in the middle is crushed');
  assert.ok(!edge.dead && edge.health < 800 && edge.health > 250, `one near the edge survives: ${edge.health}`);
  assert.ok(own.health < 700, 'its own side is hurt like any other');
  assert.ok(!station.dead && station.health < 800);
  assert.equal(clear.health, 1000);
  for (const t of [mega, player])
    assert.ok(!t.dead && t.health >= t.maxHealth * W.spare && t.health < 300 && !t.cannotDie, `${t.type.name} hurt, never lost`);
  assert.equal(w.blamed.find(b => b[0] === 'Harrower')[1], null, 'nobody is credited with their own side’s losses');
  assert.equal(w.blamed.find(b => b[0] === 'Battleship')[1], u.player);
  assert.equal(u.health, 1000);
  assert.ok(!u.abilities[0].active && u.abilities[0].cooldown > W.recharge - 2);
  w.step(1);
  refreshMods(edge);
  assert.equal(edge.mods.speed, 1, 'let go');
}
assert.ok(shadowHurt({ isMobile: true }, 0) > 1 && shadowHurt({ isMobile: true }, W.radius) === 0);

// stopped before the end: the ship is lost, or its gravity well crippled
for (const stop of [u => (u.dead = true), u => (u.hardpoints[0].crippled = true)]) {
  const u = unit(carrier, 0, 0, { hardpoints: [{ kind: 'HARD_POINT_GRAVITY_WELL', alive: true, crippled: false }] }),
    foe = unit(type('Cruiser', 60, 'Capital'), 2500, 1),
    w = stage(u, foe);
  assert.ok(!useAbility(w, u, W.kind, true, at(2500)));
  w.step(W.charge + 2);
  stop(u);
  w.step(W.hold + 2);
  assert.ok(foe.health === 1000 && !w.seen.some(s => s[0] === 3));
}

// the computer: where the enemy is thick, not where its own ships are, not on a lone small ship, and never by chance
{
  const u = unit(carrier, 0, 0),
    a = unit(type('A', 30, 'Capital'), 2000, 1),
    b = unit(type('B', 30, 'Capital'), 2300, 1),
    lone = unit(type('C', 40, 'Capital'), 2000, 1, { y: -2600 }),
    w = stage(u, a, b, lone);
  u.target = a;
  aiUseAbilities(w, u);
  assert.ok(!u.abilities[0].active, 'the engine’s own computer player leaves it alone');
  assert.equal(shadowSpot(w, u).y, 0, 'two ships together rather than one larger');
  w.units.push(unit(type('Own', 30, 'Capital'), 2100, 0), unit(type('Own2', 30, 'Capital'), 2200, 0));
  assert.equal(shadowSpot(w, u).y, -2600, 'not on top of its own');
  warUseAbilities(w, u);
  assert.ok(u.abilities[0].active);
  assert.equal(shadowSpot(stage(u, unit(type('D', 5), 2000, 1)), u), null);
}

// the same in the engine's own world, with the mod's ships: hull points, squadrons, kills, saved battles
async function inTheEngine(db, archive) {
  const THREE = await import('../public/vendor/three/build/three.module.js');
  const S = await import('../public/js/game/sim.js');
  const { loadMap } = await import('../public/js/ted.js');
  const { preloadModels } = await import('../public/js/model.js');
  const { seedSim } = await import('../public/js/game/simrandom.js');
  const { WarHardpoints } = await import('../public/js/game/war/hardpoints.js');
  const { snapshot, restore } = await import('../public/js/game/savegame.js');
  const { DEVOUR } = await import('../public/js/game/war/heroshipdata.js');
  const { devourable } = await import('../public/js/game/war/devour.js');
  const T = n => db.type(n),
    [SD, FRIGATE, MEGA, CRAFT] = ['Star_Destroyer_IA', 'Arquitens_IA', 'Lucrehulk_Battleship_wScript', 'Z95_Squadron_GSM_IN'].map(T),
    RAVAGER = [...db.types.values()].find(t => parseAbilities(t).some(d => d.kind === DEVOUR.kind)),
    names = new Set(),
    seen = new Set();
  assert.ok(SD && FRIGATE && MEGA && CRAFT && RAVAGER);
  for (const t of [T(SHADOW.type), RAVAGER, SD, FRIGATE, MEGA, CRAFT]) S.modelsForType(t, null, names, seen);
  await preloadModels([...names].filter(Boolean));
  const file = [...archive.index.keys()].filter(n => /MAPS.*_SPACE_.*\.TED$/i.test(n)).sort()[0],
    map = await loadMap(file.split('\\').pop());
  const quiet = new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => 0 : quiet), apply: () => undefined });
  const battle = () => {
    S.resetEntityIds();
    seedSim(3);
    const w = new S.World({ scene: new THREE.Scene(), fx: quiet, audio: quiet, map });
    w.modelOpts = { headless: true };
    w.artReady = () => true;
    w.onEvent = () => {};
    w.fog = false;
    w.skirmish = true;
    w.warHardpoints = new WarHardpoints();
    const ps = ['Sith', 'Rebel'].map((f, i) => w.addPlayer(new S.Player(i, w.addTeam(new S.Team(i, f)), { credits: 0 }))),
      put = (t, p, x, y) => {
        const u = w.spawn(t, ps[p], x, y, 0);
        for (const m of u.isSquad ? u.fighters : [u]) Object.assign(m, { holdFire: true, hyper: null });
        return u;
      },
      run = secs => {
        for (let n = Math.round(secs * 30); n > 0; n--) w.update(1 / 30);
      };
    return { w, ps, put, run };
  };
  const all = W.charge + W.hold,
    spot = { x: 0, y: 0 },
    share = u => u.health / u.maxHealth,
    shot = u => u.abilityState(W.kind);

  // hull points and all: the share it should be, and a spared ship stops at its floor, even if hurt again
  {
    const { w, ps, put, run } = battle(),
      u = put(T(SHADOW.type), 0, -2500, 0),
      crushed = put(SD, 1, 0, 300),
      flown = put(SD, 1, 0, -300),
      mega = put(MEGA, 1, 300, 600),
      weak = put(MEGA, 1, -300, -700),
      edge = put(SD, 1, 1050, 0),
      wing = put(CRAFT, 1, 700, -600);
    flown.pilot = { shipStep() {}, hpTarget: () => null };
    weak.health = weak.maxHealth * 0.03;
    ps[0].adjust = { damage: 0.5 }; // a computer player on an easy setting
    assert.ok(!w.useAbility(u, W.kind, true, spot));
    run(W.charge + 1);
    assert.ok(Math.abs(shot(u).timer - W.hold + 1) < 0.1, 'the button counts down');
    const far = Math.hypot(wing.fighters[0].x, wing.fighters[0].y);
    run(W.hold - 1.2);
    assert.ok(Math.hypot(wing.fighters[0].x, wing.fighters[0].y) < far - 100, 'a real squadron is dragged in');
    const want = shadowHurt(edge, Math.hypot(edge.x, edge.y));
    run(0.4);
    assert.ok(crushed.dead && !flown.dead && !mega.dead && !weak.dead);
    assert.ok(Math.abs(1 - share(edge) - want) < 0.02, `the share it should be, on any setting: ${1 - share(edge)} of ${want}`);
    assert.ok(Math.abs(share(flown) - W.spare) < 0.001, 'a ship a player is flying is spared');
    assert.ok(share(weak) > 0.029 && !flown.cannotDie);
    assert.ok(!devourable(w, flown));
    assert.equal(ps[0].stats.killed > 0, true);
    shot(u).cooldown = 0;
    const left = share(flown);
    assert.ok(!w.useAbility(u, W.kind, true, spot));
    run(all + 0.5);
    assert.ok(!flown.dead && !mega.dead && !weak.dead && share(flown) >= left * 0.99, 'nor by a second one');
  }

  // stopped while it charges, and two at once
  {
    const { w, put, run } = battle(),
      u = put(T(SHADOW.type), 0, -2500, 0),
      foe = put(SD, 1, 0, 0);
    w.useAbility(u, W.kind, true, spot);
    run(W.charge / 2);
    w.kill(u, null);
    run(all);
    assert.equal(share(foe), 1);
    const pair = [put(T(SHADOW.type), 0, -2500, 0), put(T(SHADOW.type), 1, 2500, 0)];
    for (const c of pair) assert.ok(!w.useAbility(c, W.kind, true, spot));
    run(W.charge + 2);
    assert.equal(foe.statuses.filter(s => s.kind === W.kind).length, 1, 'two slow a ship no more than one');
  }

  // a battle saved in the middle of a shot goes on with it
  {
    const from = battle(),
      setup = { mapFile: 'x', teamFactions: ['Sith', 'Rebel'], players: [0, 1].map(i => ({ human: !i, team: i })) },
      u = from.put(T(SHADOW.type), 0, -2500, 0),
      foe = from.put(SD, 1, 0, 0),
      r = from.put(RAVAGER, 0, 3000, 3000),
      prey = from.put(SD, 1, 3000, 3700);
    assert.ok(!from.w.useAbility(u, W.kind, true, spot));
    from.run(all - 5);
    assert.ok(!from.w.useAbility(r, DEVOUR.kind, true, prey));
    from.run(2);
    const rig = { x: 0, y: 0, dist: 1, yaw: 0, pitch: 0 },
      game = { world: from.w, renderer: { rig }, map, setup, human: from.ps[0], speed: 1, ui: { selection: [], groups: new Map() } },
      save = JSON.parse(JSON.stringify(snapshot(game, 'mid-shot'))),
      again = () => {
        const to = battle();
        restore({ world: to.w }, save);
        const of = t => to.w.units.filter(x => x.type === t);
        for (const x of to.w.units) x.holdFire = true;
        return { ...to, u: of(T(SHADOW.type))[0], r: of(RAVAGER)[0], foe: of(SD)[0], prey: of(SD)[1] };
      },
      to = again();
    assert.ok(shot(to.u).active && to.r.abilityState(DEVOUR.kind).active, 'both still under way');
    assert.equal(to.u.mods.speed, 0, 'and it holds still');
    to.run(2.5);
    assert.ok(!to.foe.dead && !to.prey.dead);
    to.run(1);
    assert.ok(to.foe.dead && shot(to.u).cooldown > W.recharge - 2, 'it collapses when it would have');
    to.run(DEVOUR.seconds);
    assert.ok(to.prey.dead, 'he feeds to the end');
    // a save from before this was kept: no free second shot
    for (const e of save.battle.entities) for (const a of e.ab || []) delete a.shot;
    const old = again();
    assert.ok(!shot(old.u).active && shot(old.u).cooldown > W.recharge - 1);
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
  const [ship, hull] = [db.type(SHADOW.type), db.type(SHADOW.hull)];
  for (const [k, by] of [
    ['Scale_Factor', SHADOW.scale],
    ['Tactical_Health', SHADOW.tough],
    ['Shield_Points', SHADOW.tough],
    ['AI_Combat_Power', SHADOW.tough]
  ])
    assert.equal(ship.num(k), Math.round(hull.num(k) * by * 100) / 100, k);
  assert.deepEqual([ship.num('Population_Value'), ship.str('Armor_Type')], [SHADOW.pop, SHADOW.armor]);
  const parts = t => t.list('HardPoints').map(n => db.hardpoint(n));
  assert.equal(parts(ship).length, parts(hull).length);
  parts(ship).forEach((p, i) => {
    const from = parts(hull)[i];
    assert.equal(p.str('Attachment_Bone'), from.str('Attachment_Bone'));
    if (from.num('Health', 0) > 1) assert.ok(p.num('Health') > from.num('Health') * 2, p.name);
    if (from.has('Fire_Min_Recharge_Seconds')) assert.ok(p.num('Fire_Min_Recharge_Seconds') < from.num('Fire_Min_Recharge_Seconds'));
    assert.ok(!from.name.startsWith('War_'), 'the Interdictor keeps its own');
  });
  const kinds = t => parseAbilities(t).map(d => d.kind);
  assert.deepEqual(kinds(ship), [...kinds(hull), W.kind]);
  assert.ok(!kinds(hull).includes(W.kind));
  await inTheEngine(db, archive);
}
console.log(
  'PASS: war shadow well: aimed, marked, drags in, crushes the middle, takes no sides, spares heroes; stopped with its ship' +
    (game ? '; on the ship; in the engine: exact, stopped, two at once, saved mid-shot' : '')
);
process.exit(0);
