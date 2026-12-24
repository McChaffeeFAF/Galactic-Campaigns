// Galactic War fork (GPL-3.0-or-later): war battle maps at 4 times the area (war/battlemap.js, decision 123).
//
//   node tools/test-war-battlemap.mjs [--mod <Remake folder>]
//
// The transform part needs no game data. With the game installed it also loads real space maps (the mod's with
// --mod), checks a war battle's map is twice as wide and deep with its objects spread and a normal battle's is
// unchanged, routes a capital ship corner to corner on the bigger map, and times the largest grid sized from the
// bounds (the fog view grid) before and after.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const { WAR_MAP_SCALE, isWarBattle, scaleBattleMap, warBattleMap } = await import('../public/js/game/war/battlemap.js');

// --- the transform, on a made-up map ---
assert.equal(WAR_MAP_SCALE, 2);
const fake = {
  min: [-6000, -5000],
  max: [6000, 5000],
  playMin: [-5000, -4000],
  playMax: [5000, 4000],
  terrain: null,
  environment: { name: 'x' },
  objects: [
    { type: { name: 'ASTEROID' }, pos: [1000, -2000, 150], rot: [0, 0, 90], scale: 1.5 },
    { type: { name: 'TEAM_00_SPAWN_POINT_MARKER' }, pos: [-4000, 3000, 0], rot: [0, 0, 0], scale: 1 }
  ]
};
const before = JSON.stringify(fake);
const big = scaleBattleMap(fake);
assert.equal(JSON.stringify(fake), before, 'the parsed map is left as loaded');
assert.deepEqual(big.min, [-12000, -10000]);
assert.deepEqual(big.max, [12000, 10000]);
assert.deepEqual(big.playMin, [-10000, -8000]);
assert.deepEqual(big.playMax, [10000, 8000]);
assert.deepEqual(big.objects[0].pos, [2000, -4000, 150], 'x and y spread, height stays');
assert.deepEqual(big.objects[1].pos, [-8000, 6000, 0]);
assert.equal(big.objects[0].scale, 1.5, 'objects keep their own size');
assert.deepEqual(big.objects[0].rot, [0, 0, 90], 'and their facing');
assert.equal(big.objects[0].type, fake.objects[0].type, 'and their type');
assert.equal(big.environment, fake.environment);
const area = m => (m.playMax[0] - m.playMin[0]) * (m.playMax[1] - m.playMin[1]);
assert.equal(area(big), 4 * area(fake), '4 times the area');
assert.equal(scaleBattleMap(big), big, 'a scaled map is not scaled again');
const land = { ...fake, terrain: { size: 2 } };
assert.equal(scaleBattleMap(land), land, 'a land map is never scaled');
assert.equal(isWarBattle(null), false);
assert.equal(isWarBattle({ mapFile: 'x.ted' }), false, 'a skirmish is no war battle');
assert.equal(isWarBattle({ campaign: { galaxy: { planets: [] } } }), false, 'a campaign battle is no war battle');
assert.equal(isWarBattle({ campaign: { galaxy: { warSandbox: { pace: 'evening' } } } }), true, 'the war sandbox');
assert.equal(isWarBattle({ warBattle: true }), true, 'a war battle set up elsewhere');
assert.equal(warBattleMap(fake, { mapFile: 'x.ted' }), fake, 'a normal battle keeps the map');
assert.deepEqual(warBattleMap(fake, { warBattle: true }).playMax, [10000, 8000]);
console.log('transform: ok');

// --- real maps ---
const arg = name => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : null;
};
const mod = arg('--mod') || process.env.SWR_TEST_MOD || null;
let gameDir = process.env.SWR_GAME || fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url));
for (let up = new URL('../../../', import.meta.url); !existsSync(gameDir) && up.pathname.split('/').length > 3; up = new URL('../', up))
  gameDir = fileURLToPath(new URL('Star Wars Empire at War', up));
if (!existsSync(gameDir) || (mod && !existsSync(mod))) {
  console.log('SKIP: real maps: no game install' + (mod ? ' or mod' : ''));
  process.exit(0);
}
const { openGame } = await import('./megfs.mjs');
const archive = openGame(gameDir, mod ? [mod] : []);
globalThis.fetch = async input => {
  const path = String(input);
  if (path.startsWith('api/find?q=')) {
    const re = new RegExp(decodeURIComponent(path.slice(11)), 'i');
    return new Response(JSON.stringify([...archive.index.keys()].filter(n => re.test(n))));
  }
  const key = archive.resolve(decodeURIComponent(path.replace(/^asset\//, '').split('?')[0])),
    bytes = key && archive.read(key);
  return new Response(bytes ? new Uint8Array(bytes) : null, { status: bytes ? 200 : 404 });
};
const { db, loadGameData } = await import('../public/js/gamedata.js');
await loadGameData();
const { loadMap } = await import('../public/js/ted.js');
const { startingGalaxy, loadCampaignData, snapshotGalaxy } = await import('../public/js/game/galaxy.js');
const S = await import('../public/js/game/sim.js');
const { Pathfinder, layerMask } = await import('../public/js/game/pathfind.js');
const { PathCore, searchBudget } = await import('../public/js/game/pathcore.js');

// the flag a real battle carries: the war sandbox's galaxy snapshot (galactic.js sets warSandbox, galaxy.js keeps it)
{
  const data = await loadCampaignData();
  const campaign =
    ['GALACTICCONQUEST_GRAND_EMPIRE', 'FULLLARGE_ERA_3_EMPIRE', 'SANDBOX_EQUAL_FOOTING_REBEL']
      .map(n => data.campaigns.get(n))
      .find(Boolean) || [...data.campaigns.values()][0];
  const plain = startingGalaxy(data, campaign),
    war = startingGalaxy(data, campaign);
  war.warSandbox = { pace: 'evening' };
  assert.equal(isWarBattle({ mode: 'space', campaign: { galaxy: snapshotGalaxy(plain) } }), false, 'a campaign galaxy is no war');
  assert.equal(isWarBattle({ mode: 'space', campaign: { galaxy: snapshotGalaxy(war) } }), true, 'a war sandbox galaxy is');
  // the battle thread gets the setup through JSON (spaceprobe.js battleSnapshot)
  assert.equal(
    isWarBattle(JSON.parse(JSON.stringify({ campaign: { galaxy: snapshotGalaxy(war) } }))),
    true,
    'and keeps it in the battle thread'
  );
  console.log('flag: ok (' + campaign.name + ')');
}

const BACKSLASH = String.fromCharCode(92);
const names = [...archive.index.keys()]
  .filter(n => n.includes(BACKSLASH + 'MAPS' + BACKSLASH) && /SPACE[^\\]*\.TED$/.test(n) && (!mod || archive.resolve(n)))
  .map(n => n.split(BACKSLASH).pop());
const maps = [];
for (const name of names) {
  const m = await loadMap(name).catch(() => null);
  if (m?.objects && m.playMin && !m.terrain) maps.push(m);
}
assert(maps.length, 'a real space map');
maps.sort((a, b) => area(b) - area(a));
const map = maps[0];
const warSetup = { mode: 'space', mapFile: map.file, campaign: { galaxy: { warSandbox: { pace: 'evening' } } } };
const skirmish = { mode: 'space', mapFile: map.file, players: [] };
const warMap = warBattleMap(map, warSetup),
  normal = warBattleMap(map, skirmish);
assert.equal(normal, map, 'a normal battle plays the map as loaded');
const fresh = await loadMap(map.file);
assert.deepEqual([fresh.playMin, fresh.playMax], [map.playMin, map.playMax], 'loading it again gives the same size');
assert.equal(warMap.playMax[0] - warMap.playMin[0], 2 * (map.playMax[0] - map.playMin[0]), 'twice as wide');
assert.equal(warMap.playMax[1] - warMap.playMin[1], 2 * (map.playMax[1] - map.playMin[1]), 'twice as deep');
assert.equal(warMap.objects.length, map.objects.length);
map.objects.forEach((o, i) => {
  const w = warMap.objects[i];
  // planets and moons this far out keep their place: twice as far, the camera would not draw them
  const by = Math.hypot(o.pos[0], o.pos[1]) >= 40000 ? 1 : 2;
  assert.deepEqual(w.pos, [o.pos[0] * by, o.pos[1] * by, o.pos[2]], 'every object near enough spreads: ' + o.type.name);
  assert.equal(w.type, o.type);
});
// the world reads its bounds from the map (sim.js), and the camera, radar, orders and grids read the world's
const worldOf = m => new S.World({ scene: { add() {}, remove() {} }, fx: null, audio: null, map: m });
let w0 = null,
  w1 = null;
try {
  w0 = worldOf(map);
  w1 = worldOf(warMap);
} catch (e) {
  console.log('(no World in Node here: ' + e.message + ')');
}
if (w0 && w1) {
  assert.deepEqual(
    [w0.min, w0.max],
    [
      { x: map.playMin[0], y: map.playMin[1] },
      { x: map.playMax[0], y: map.playMax[1] }
    ]
  );
  assert.deepEqual(
    [w1.min, w1.max],
    [
      { x: warMap.playMin[0], y: warMap.playMin[1] },
      { x: warMap.playMax[0], y: warMap.playMax[1] }
    ]
  );
}
const markers = m => m.objects.filter(o => /MARKER|POSITION/i.test(o.type.name)).length;
console.log(
  `map ${map.file} (${maps.length} space maps${mod ? ', mod' : ''}): play ${map.playMin}..${map.playMax} -> ${warMap.playMin}..${warMap.playMax}, ` +
    `${map.objects.length} objects, ${markers(map)} markers`
);

// timing: the largest grid sized from the bounds is the fog view grid (sim.js viewGrid, DesiredSpaceFOWCellSize)
const fowCell = db.constants.num('DesiredSpaceFOWCellSize', 100);
const timeGrid = m => {
  const host = { fowCell, min: { x: m.playMin[0], y: m.playMin[1] }, max: { x: m.playMax[0], y: m.playMax[1] }, viewCells: null };
  const runs = 200,
    t = performance.now();
  for (let i = 0; i < runs; i++) {
    host.viewCells = null;
    S.World.prototype.viewGrid.call(host);
  }
  const g = host.viewCells;
  return { cells: g.w * g.h, mb: (g.w * g.h * 8) / 1048576, ms: (performance.now() - t) / runs };
};
const g0 = timeGrid(map),
  g1 = timeGrid(warMap);
const fogTex = m =>
  Math.round((m.playMax[0] - m.playMin[0]) / Math.max(25, fowCell)) * Math.round((m.playMax[1] - m.playMin[1]) / Math.max(25, fowCell));
console.log(
  `fog view grid: ${g0.cells} cells ${g0.mb.toFixed(2)} MB ${g0.ms.toFixed(3)} ms -> ${g1.cells} cells ${g1.mb.toFixed(2)} MB ${g1.ms.toFixed(3)} ms; ` +
    `fog texture ${fogTex(map)} -> ${fogTex(warMap)} texels`
);
assert(g1.cells >= 3.5 * g0.cells && g1.cells <= 4.5 * g0.cells, 'the fog grid follows the bounds');

// a capital ship still finds its way across the bigger map with the engine's search budget
{
  const LOGIC_FPS = 30,
    DEG = Math.PI / 180,
    speed = db.constants.num('Object_Max_Speed_Multiplier_Space', 1);
  const ships = [...db.types.values()].filter(
    t => t.tag === 'SpaceUnit' && (layerMask(t) & 4) === layerMask(t) && t.num('Max_Speed', 0) > 0
  );
  const type = ships.find(t => /star_destroyer/i.test(t.name) && !/template|generic/i.test(t.name)) || ships[0];
  assert(type, 'a capital ship');
  const len = Math.max(300, type.num('Custom_Hard_XExtent', 0) * (type.num('Scale_Factor', 1) || 1)),
    wid = Math.max(120, type.num('Custom_Hard_YExtent', 0) * (type.num('Scale_Factor', 1) || 1));
  const fieldsOf = m =>
    m.objects
      .filter(o => o.type.bool('Is_Asteroid_Field'))
      .map(o => ({
        x: o.pos[0],
        y: o.pos[1],
        r: o.type.num('Space_Obstacle_Radius', 0) * o.type.num('Scale_Factor', 1) * (o.scale || 1),
        asteroid: true,
        ion: false
      }))
      .filter(f => f.r > 0);
  const wasm = (
    await WebAssembly.instantiate(readFileSync(new URL('../public/js/game/pathsearch.wasm', import.meta.url)), {
      env: { now: () => performance.now(), cos: Math.cos, sin: Math.sin, atan2: Math.atan2, acos: Math.acos }
    })
  ).instance;
  const route = (m, fx, fy, tx, ty) => {
    const world = {
      time: 0,
      min: { x: m.playMin[0], y: m.playMin[1] },
      max: { x: m.playMax[0], y: m.playMax[1] },
      fields: fieldsOf(m),
      hazardous: (f, u) => f.asteroid && u.asteroidDamage
    };
    const K = new Pathfinder({ ...world }).K,
      core = new PathCore(world, K, 50);
    core.wasm = { ex: wasm.exports, mem: wasm.exports.memory };
    core.expBudget = searchBudget(K);
    const at = (a, b) => [world.min.x + (world.max.x - world.min.x) * a, world.min.y + (world.max.y - world.min.y) * b];
    const [x, y] = at(fx, fy),
      [gx, gy] = at(tx, ty);
    const ship = {
      id: 5,
      x,
      y,
      heading: Math.atan2(gy - y, gx - x),
      speed: 0,
      maxSpeed: type.num('Max_Speed', 0) * LOGIC_FPS * speed,
      turnRate: type.num('Max_Rate_Of_Turn', 1) * LOGIC_FPS * DEG * speed,
      accel: type.num('OverrideAcceleration', 0) * LOGIC_FPS * LOGIC_FPS * speed || 20,
      radius: len,
      layer: layerMask(type),
      pathExt: { ax: len, sd: wid, r: Math.max(len, wid) },
      asteroidDamage: true,
      shielded: false
    };
    const t = performance.now(),
      r = core.find(ship, gx, gy),
      ms = performance.now() - t;
    // null: the straight line is clear; an empty route: no way found
    const end = r && r.length ? r[r.length - 1] : null;
    return {
      ok: !r || !!end,
      direct: !r,
      near: end ? Math.hypot(end.x - gx, end.y - gy) : 0,
      ms,
      states: core.statesUsed || 0,
      partial: !!end?.partial
    };
  };
  // on the largest map and on the one with the most asteroid fields
  const busiest = maps.map(m => [m, fieldsOf(m).length]).sort((a, b) => b[1] - a[1])[0][0];
  const cases = [
    ['normal ' + map.file, map],
    ['war ' + map.file, warMap],
    ...(busiest !== map
      ? [
          [`normal ${busiest.file} (${fieldsOf(busiest).length} fields)`, busiest],
          ['war ' + busiest.file, warBattleMap(busiest, warSetup)]
        ]
      : [])
  ];
  for (const [label, m] of cases)
    for (const c of [
      [0.1, 0.1, 0.9, 0.9],
      [0.9, 0.1, 0.1, 0.9],
      [0.1, 0.5, 0.9, 0.5]
    ]) {
      const r = route(m, ...c);
      console.log(
        `route ${label} ${c.join(',')}: ${r.direct ? 'direct' : r.ok ? 'found' : 'none'}${r.partial ? ' (partial)' : ''}, ends ${Math.round(r.near)} from goal, ${r.states} states, ${r.ms.toFixed(1)} ms`
      );
      if (label.startsWith('war')) assert(r.ok, 'a route across the war map');
    }
}
console.log('ok');
