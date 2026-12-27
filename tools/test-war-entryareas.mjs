// Galactic War fork (GPL-3.0-or-later): an entry area for each faction in a war battle (war/entryareas.js, decision 124).
//
//   node tools/test-war-entryareas.mjs [--mod <Remake folder>]
//
// The placement part needs no game data: made-up maps with 2, 3 and 4 factions. With the game installed (the mod's
// maps with --mod or SWR_TEST_MOD) it also runs real placement (placeCampaignBattle) and real reinforcements
// (reinforceStep) headless on real space maps, spread out as a war battle's, and checks a normal battle is unchanged.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const E = await import('../public/js/game/war/entryareas.js');
const { scaleBattleMap, WAR_MAP_SCALE } = await import('../public/js/game/war/battlemap.js');
const { seedSim, simRandomDraws } = await import('../public/js/game/simrandom.js');

// (a ship still in hyperspace counts where it drops out: sim.js startHyperspace)
const where = u => (u.hyper && Number.isFinite(u.hyper.tx) ? { x: u.hyper.tx, y: u.hyper.ty } : u);
const dist = (a, b) => Math.hypot(where(a).x - where(b).x, where(a).y - where(b).y);
const gap = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

const show = areas => areas.map(x => `${x.faction}@${Math.round(x.x)},${Math.round(x.y)} (${x.from})`).join('  ');
const starts = [],
  enemyGaps = [];
// The checks every layout must pass. `teams` as the world's: [{ factionName, players: [{ id, factionName }] }].
function check(label, areas, { teams, defenderTeam, bounds, station }) {
  const diag = Math.hypot(bounds.max.x - bounds.min.x, bounds.max.y - bounds.min.y);
  const factions = E.battleFactions(teams);
  assert.equal(areas.length, factions.length, label + ': one area per faction');
  assert.equal(new Set(areas.map(a => a.faction)).size, areas.length, label + ': each faction once');
  // distinct: no two areas overlap
  for (let i = 0; i < areas.length; i++)
    for (let j = i + 1; j < areas.length; j++)
      assert(
        dist(areas[i], areas[j]) > areas[i].r * 2,
        `${label}: ${areas[i].faction} and ${areas[j].faction} are apart (${Math.round(dist(areas[i], areas[j]))}): ` + show(areas)
      );
  // inside the playable bounds
  for (const a of areas)
    assert(a.x > bounds.min.x && a.x < bounds.max.x && a.y > bounds.min.y && a.y < bounds.max.y, label + ': inside the bounds');
  // the defender's is by its station
  const def = areas.find(a => a.defender);
  assert(def && def.team === defenderTeam, label + ': the defender has an area');
  if (station)
    assert(
      dist(def, station) <= E.AREA.byStation * diag + 1,
      `${label}: the defender's area is by its station (${Math.round(dist(def, station))})`
    );
  // allies adjacent: round the defender, each team's areas are one run
  const order = areas
    .filter(a => !a.defender)
    .sort((a, b) => Math.atan2(a.y - def.y, a.x - def.x) - Math.atan2(b.y - def.y, b.x - def.x))
    .map(a => a.team);
  const runs = order.filter((t, i) => t !== order[(i + order.length - 1) % order.length]).length || 1;
  assert.equal(runs, new Set(order).size === 1 ? 1 : new Set(order).size, `${label}: allies sit next to each other (${order})`);
  // decision 325: enemies start about AREA.close from the defender, nearer only where the map is small
  const enemies = areas.filter(a => a.team !== defenderTeam);
  if (enemies.length) {
    const near = Math.min(...enemies.map(a => dist(a, def)));
    assert(near <= E.AREA.close * 1.15, `${label}: the nearest enemy is close (${Math.round(near)}): ` + show(areas));
    starts.push(near);
  }
  for (const a of areas) for (const b of areas) if (a.team !== b.team) enemyGaps.push([dist(a, b), label, diag]);
  // each faces an enemy area
  for (const a of areas) {
    const foes = areas.filter(b => b.team !== a.team);
    if (!foes.length) continue;
    const near = foes.reduce((x, y) => (dist(a, x) <= dist(a, y) ? x : y));
    assert(gap(a.heading, Math.atan2(near.y - a.y, near.x - a.x)) < 1e-6, label + ': faces the nearest enemy area');
  }
}

// ---- made-up maps ------------------------------------------------------------------------------------------------
const P = (id, f) => ({ id, factionName: f });
const team = (f, ...extra) => ({ factionName: f, players: [P(0, f), ...extra.map(x => P(1, x))], spawnPoints: [] });
const fakeMap = {
  playMin: [-8000, -8000],
  playMax: [8000, 8000],
  objects: [
    { type: { name: 'Attacker Entry Position' }, pos: [6000, 5000, 0], rot: [0, 0, 0] },
    { type: { name: 'Attacker Entry Position' }, pos: [6400, 5300, 0], rot: [0, 0, 0] },
    { type: { name: 'Mercenary_Entry_Marker' }, pos: [5000, -6500, 0], rot: [0, 0, 0] },
    { type: { name: 'Defending Forces Position' }, pos: [-4500, -3000, 0], rot: [0, 0, 0] },
    { type: { name: 'Space Station Position' }, pos: [-5500, -3500, 0], rot: [0, 0, 0] }
  ]
};
{
  const map = scaleBattleMap(fakeMap),
    bounds = { min: { x: map.playMin[0], y: map.playMin[1] }, max: { x: map.playMax[0], y: map.playMax[1] } },
    defend = { x: map.objects[3].pos[0], y: map.objects[3].pos[1] },
    station = { x: map.objects[4].pos[0], y: map.objects[4].pos[1] };
  assert(E.isWarMap(map) && !E.isWarMap(fakeMap), 'a war map is known by its scale');
  assert.equal(E.warScaleOf(map), WAR_MAP_SCALE);
  const layouts = {
    '2 factions': [team('REBEL'), team('EMPIRE')],
    '2 factions, player and AI part': [team('REBEL'), team('EMPIRE', 'EMPIRE')],
    '3 factions, 2 v 1': [team('REBEL', 'UNDERWORLD'), team('EMPIRE')],
    '3 factions, defender with an ally': [team('REBEL'), team('EMPIRE', 'PIRATES')],
    '3 factions, 3 teams': [team('REBEL'), team('EMPIRE'), team('UNDERWORLD')],
    '4 factions, 2 v 2': [team('REBEL', 'UNDERWORLD'), team('EMPIRE', 'PIRATES')],
    '4 factions, 3 v 1': [team('REBEL', 'UNDERWORLD', 'HUTTS'), team('EMPIRE')],
    '4 factions, 4 teams': [team('REBEL'), team('EMPIRE'), team('UNDERWORLD'), team('PIRATES')]
  };
  for (const [label, teams] of Object.entries(layouts)) {
    const args = { map, bounds, teams, defenderTeam: 1, defend, station };
    const draws = simRandomDraws();
    const a = E.warEntryAreas(args);
    assert.equal(simRandomDraws(), draws, label + ': placement draws no random numbers');
    assert.deepEqual(E.warEntryAreas(args), a, label + ': the same areas every time');
    check(label, a, args);
    console.log(`ok   ${label}: ` + show(a));
  }
  // the primary attacker takes the map's own entry markers, as a cluster
  const two = E.warEntryAreas({ map, bounds, teams: layouts['2 factions'], defenderTeam: 1, defend, station });
  assert.equal(two.find(a => a.faction === 'REBEL').from, 'marker:ATTACKER ENTRY POSITION');
  assert.equal(two.find(a => a.faction === 'EMPIRE').from, 'defend');
  // a faction's two players share its area, and the team's spawn point is it
  const t2 = [team('REBEL'), team('EMPIRE', 'EMPIRE')];
  E.applyWarEntryAreas(t2, E.warEntryAreas({ map, bounds, teams: t2, defenderTeam: 1, defend, station }));
  assert.equal(t2[1].players[0].spawn, t2[1].players[1].spawn, 'the player and the AI part share one area');
  assert.equal(t2[1].players[0].spawn, t2[1].spawnPoints[0]);
  // a station far from the defenders' marker: the area goes by the station
  const far = { x: 12000, y: 12000 };
  const s = E.warEntryAreas({ map, bounds, teams: layouts['2 factions'], defenderTeam: 1, defend, station: far });
  assert.equal(s.find(a => a.defender).from, 'station');
  check('station off the marker', s, { teams: layouts['2 factions'], defenderTeam: 1, bounds, station: far });
  // a map with no markers: every area is computed on the ring
  const bare = { playMin: [-20000, -12000], playMax: [20000, 12000], objects: [], warScale: 2 },
    bb = { min: { x: -20000, y: -12000 }, max: { x: 20000, y: 12000 } };
  for (const teams of [layouts['3 factions, 3 teams'], layouts['4 factions, 2 v 2'], layouts['4 factions, 4 teams']]) {
    const a = E.warEntryAreas({ map: bare, bounds: bb, teams, defenderTeam: 1, defend: null, station: null });
    assert(a.filter(x => !x.defender).every(x => x.from === 'ring'));
    check('no markers', a, { teams, defenderTeam: 1, bounds: bb, station: null });
  }
  // the arrival spread: seeded, once per arrival, and none outside a war battle
  const w = { map, min: bounds.min, max: bounds.max },
    p = { spawn: { x: 1000, y: 2000, heading: 0.5 } },
    st = {};
  seedSim(5);
  const a1 = E.warArrivalAt(w, p, { x: 0, y: 0 }, st),
    a2 = E.warArrivalAt(w, p, { x: 0, y: 0 }, st);
  assert.deepEqual(a1, a2, 'one draw per arrival');
  assert(dist(a1, p.spawn) <= E.AREA.jitter * WAR_MAP_SCALE + 1e-9, 'spread within the jitter, scaled to the map');
  seedSim(5);
  assert.deepEqual(E.warArrivalAt(w, p, { x: 0, y: 0 }, {}), a1, 'the same seed, the same arrival');
  const plainW = { map: fakeMap },
    at = { x: 3, y: 4 },
    d0 = simRandomDraws();
  assert.equal(E.warArrivalAt(plainW, p, at, {}), at, 'a normal battle keeps its arrival point');
  assert.equal(E.warDirectorEntry(plainW, { players: [p] }), null);
  assert.equal(simRandomDraws(), d0, 'and draws nothing');
  console.log('ok   arrivals: seeded spread, normal battles untouched');
}

// ---- real maps -----------------------------------------------------------------------------------------------------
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
    return Response.json([...archive.index.keys()].filter(n => re.test(n)));
  }
  const key = archive.resolve(decodeURIComponent(path.replace(/^asset\//, '').split('?')[0])),
    bytes = key && archive.read(key);
  return new Response(bytes ? new Uint8Array(bytes) : null, { status: bytes ? 200 : 404 });
};
const THREE = await import('../public/vendor/three/build/three.module.js');
const { db, loadGameData } = await import('../public/js/gamedata.js');
await loadGameData();
const { loadMap } = await import('../public/js/ted.js');
const S = await import('../public/js/game/sim.js');
const { placeCampaignBattle, markers } = await import('../public/js/game/campaignbattle.js');
const { preloadModels } = await import('../public/js/model.js');

const pickType = (names, test) => names.map(n => db.type(n)).find(Boolean) || [...db.types.values()].find(test);
const ship = pickType(
  ['Star_Destroyer', 'Victory_Destroyer', 'Calamari_Cruiser', 'Nebulon_B_Frigate'],
  t => t.tag === 'SpaceUnit' && t.behaviors().has('STARSHIP_LOCOMOTOR') && t.num('Max_Speed', 0) > 0 && !/hero|template/i.test(t.name)
);
const base =
  [...db.types.values()].find(t => String(t.tag).toLowerCase() === 'starbase' && /empire/i.test(t.name)) ||
  [...db.types.values()].find(t => String(t.tag).toLowerCase() === 'starbase');
assert(ship && base, 'a ship and a station type');
{
  const names = new Set(),
    seen = new Set();
  for (const t of [ship, base]) S.modelsForType(t, null, names, seen);
  await preloadModels([...names].filter(Boolean));
}
const factionNames = ['REBEL', 'EMPIRE', 'UNDERWORLD', 'PIRATES', 'HUTTS', 'CIS'].filter(n => db.faction(n));
const anyFaction = [...db.factions.values()]
  .map(f => f.name.toUpperCase())
  .filter(n => !factionNames.includes(n) && !db.faction(n).bool('Is_Neutral'));
const F = [...factionNames, ...anyFaction].slice(0, 4);
assert.equal(F.length, 4, 'four factions');
const [F0, F1, F2, F3] = F;

const BACKSLASH = String.fromCharCode(92);
const mapNames = [...archive.index.keys()]
  .filter(
    n =>
      n.includes(BACKSLASH + 'MAPS' + BACKSLASH) &&
      n.split(BACKSLASH).pop().includes('SPACE') &&
      n.endsWith('.TED') &&
      (!mod || archive.resolve(n))
  )
  .map(n => n.split(BACKSLASH).pop())
  .sort();
const maps = [];
for (const name of mapNames) {
  const m = await loadMap(name).catch(() => null);
  if (!m?.objects || m.terrain || !m.playMin) continue;
  if (
    markers(m, 'Attacker Entry Position').length &&
    markers(m, 'Defending Forces Position').length &&
    markers(m, 'Space Station Position').length
  )
    maps.push(m);
}
assert(maps.length, 'real space maps with entry, defender and station markers');
// a spread of them, the same every run
const chosen = maps.filter((m, i) => i % Math.max(1, Math.floor(maps.length / 12)) === 0).slice(0, 12);

const nothing = new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => 0 : nothing), apply: () => undefined });
const roster = (n, tag) => Array.from({ length: n }, (_, i) => ({ gid: tag + i, type: ship }));
// A battle on `map`: teams as [[faction, ...], ...] (each team's first is its own; a repeated faction is the AI part);
// team 0 attacks, team 1 defends with a station.
function battle(map, layout) {
  S.resetEntityIds();
  seedSim(11);
  const w = new S.World({ scene: new THREE.Scene(), fx: nothing, audio: nothing, map });
  w.modelOpts = { headless: true };
  w.artReady = () => true;
  w.fog = false;
  w.campaign = true;
  w.onEvent = () => {};
  const teams = layout.map((fs, i) => w.addTeam(new S.Team(i, fs[0])));
  layout.forEach((fs, i) =>
    fs.forEach((f, j) => w.addPlayer(new S.Player(w.players.length, teams[i], { human: i === 0 && j === 0, credits: 0, faction: f })))
  );
  for (const p of w.players) p.popCap = 1000;
  const cb = {
    attacker: { team: 0, units: roster(2, 'a') },
    defender: { team: 1, units: roster(2, 'd'), station: base.name, orbital: [] }
  };
  const book = placeCampaignBattle(w, map, teams, cb);
  return { w, teams, cb, book };
}
// Brings one reinforcement in for `p` at `at` the way the battle AI does (aiplans.js reinforceWait).
function reinforce(w, p, at) {
  p.reinforcements.push(ship);
  const pool = [{ type: ship, owner: null }],
    st = { r: 0 };
  for (let i = 0; i < 40; i++) {
    const e = w.reinforceStep(p, pool, at, st);
    if (e) return e;
  }
  return null;
}

const LAYOUTS = {
  2: [[F0], [F1, F1]],
  '3 (2 v 1)': [
    [F0, F2],
    [F1, F1]
  ],
  '3 (3 teams)': [[F0], [F1, F1], [F2]],
  '4 (2 v 2)': [
    [F0, F2],
    [F1, F3]
  ],
  '4 (4 teams)': [[F0], [F1], [F2], [F3]]
};
const from = new Map();
for (const map of chosen) {
  const warMap = scaleBattleMap(map);
  for (const [label, layout] of Object.entries(LAYOUTS)) {
    const L = `${map.file || map.name} ${label}`;
    const { w, teams, book } = battle(warMap, layout);
    const areas = w.warEntryAreas;
    assert(areas, L + ': a war battle has entry areas');
    check(L, areas, { teams, defenderTeam: 1, bounds: w, station: book.station });
    for (const a of areas) from.set(a.from, (from.get(a.from) || 0) + 1);
    // the starting ships are in their faction's area
    for (const u of w.units) {
      if (u.dead || u.isStation || u.player.id < 0 || !u.isMobile) continue;
      const a = E.areaOf(areas, u.player);
      assert(dist(u, a) <= a.r, `${L}: ${u.player.factionName}'s starting ship is in its area (${Math.round(dist(u, a))})`);
    }
    // reinforcements arrive in their own faction's area, wherever the AI asks for them
    for (const p of w.players) {
      if (p.id < 0 || p.team.mapSide) continue;
      const e = reinforce(w, p, { x: 0, y: 0 });
      assert(e, `${L}: ${p.factionName} brings in a reinforcement`);
      const a = E.areaOf(areas, p),
        nearest = areas.reduce((x, y) => (dist(e, x) <= dist(e, y) ? x : y));
      assert.equal(nearest, a, `${L}: ${p.factionName}'s reinforcement arrives in its own area`);
      assert(dist(e, a) <= a.r + 2000, `${L}: within its area (${Math.round(dist(e, a))})`);
      assert(gap(e.hyper?.h ?? e.heading, a.heading) < 1e-6, `${L}: facing the enemy`);
    }
    // the same battle again lands everything in the same places (lockstep)
    const again = battle(warMap, layout);
    assert.deepEqual(again.w.warEntryAreas, areas, L + ': the same areas on every peer');
    assert.deepEqual(
      again.w.units.map(u => [Math.round(where(u).x), Math.round(where(u).y)]),
      w.units.slice(0, again.w.units.length).map(u => [Math.round(where(u).x), Math.round(where(u).y)]),
      L + ': and the same start'
    );
  }
}
console.log(
  `ok   ${chosen.length} real maps${mod ? ' (mod)' : ''} x ${Object.keys(LAYOUTS).length} layouts: areas from ` +
    [...from].map(([k, v]) => `${k} ${v}`).join(', ')
);

starts.sort((a, b) => a - b);
enemyGaps.sort((a, b) => a[0] - b[0]);
console.log(
  `ok   enemies start ${Math.round(starts[0])} to ${Math.round(starts.at(-1))} from the defender, half of them within ${Math.round(starts[starts.length >> 1])}; ` +
    `the closest two enemies ${Math.round(enemyGaps[0][0])} apart (${enemyGaps[0][1]})`
);
assert(enemyGaps[0][0] > 6000, 'no two enemies start on top of each other');

// a normal campaign battle on the same maps is unchanged: no areas, the map's entry and defender markers, no draws
for (const map of chosen.slice(0, 4)) {
  const { w, teams, book, cb } = battle(map, LAYOUTS[2]);
  assert.equal(w.warEntryAreas, undefined, 'a normal battle has no entry areas');
  for (const p of w.players) assert.equal(p.spawn, undefined, 'and no player spawn');
  const defend = markers(map, 'Defending Forces Position')[0],
    entry = markers(map, 'Attacker Entry Position').sort((a, b) => dist(a, defend) - dist(b, defend))[0];
  assert.deepEqual([book.anchors[0].x, book.anchors[0].y], [entry.x, entry.y], 'the attacker enters at the marker nearest the defenders');
  assert.deepEqual([book.anchors[1].x, book.anchors[1].y], [defend.x, defend.y], 'the defenders stand at their marker');
  assert.deepEqual([teams[0].spawnPoints[0].x, teams[1].spawnPoints[0].x], [entry.x, defend.x], 'the old spawn points');
  const p = w.players.find(q => q.team === teams[cb.attacker.team]),
    at = { x: defend.x + 500, y: defend.y };
  const before = simRandomDraws(),
    e = reinforce(w, p, at),
    used = simRandomDraws() - before;
  assert(e && dist(e, at) < 3000, 'a reinforcement arrives where the AI asked');
  // the same arrival on the war map draws exactly one more number: the spread
  const war = battle(scaleBattleMap(map), LAYOUTS[2]),
    wp = war.w.players.find(q => q.team === war.teams[0]);
  const b2 = simRandomDraws();
  reinforce(war.w, wp, { x: at.x * 2, y: at.y * 2 });
  assert.equal(simRandomDraws() - b2, used + 1, 'a normal battle makes no extra draws');
}
console.log('ok   normal battles are unchanged');
