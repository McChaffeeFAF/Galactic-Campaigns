// Galactic War fork (GPL-3.0-or-later): a small war space battle for the ship-spacing tests (test-war-spacing.mjs,
// test-war-arrivals.mjs): the game's data, a planet's space map spread out for the war, a team per side and
// placeCampaignBattle, without the galaxy. EaW Remake with --mod <path> or SWR_TEST_MOD, else vanilla. Headless.
import { fileURLToPath } from 'node:url';
import { existsSync, readFileSync } from 'node:fs';
import { openGame } from './megfs.mjs';

let gameDir = fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url));
for (let up = new URL('../../../', import.meta.url); !existsSync(gameDir) && up.pathname.split('/').length > 3; up = new URL('../', up))
  gameDir = fileURLToPath(new URL('Star Wars Empire at War', up));
const modArg = process.argv.indexOf('--mod');
export const MOD = (modArg > 0 && process.argv[modArg + 1]) || process.env.SWR_TEST_MOD || null;
const archive = openGame(gameDir, MOD ? [MOD] : []);
globalThis.fetch = async input => {
  const path = String(input);
  if (path.startsWith('file:')) return new Response(readFileSync(fileURLToPath(path.split('?')[0]))); // our own ships' files
  if (path.startsWith('api/find?q=')) {
    const re = new RegExp(decodeURIComponent(path.slice(11)), 'i');
    return Response.json([...archive.index.keys()].filter(n => re.test(n)));
  }
  const key = archive.resolve(decodeURIComponent(path.replace(/^asset\//, '').split('?')[0]));
  return key ? new Response(new Uint8Array(archive.read(key))) : new Response(null, { status: 404 });
};
const THREE = await import('../public/vendor/three/build/three.module.js');
export const { db, loadGameData } = await import('../public/js/gamedata.js');
await loadGameData();
export const S = await import('../public/js/game/sim.js');
const { preloadModels } = await import('../public/js/model.js');
const { loadMap } = await import('../public/js/ted.js');
const { seedSim } = await import('../public/js/game/simrandom.js');
const { placeCampaignBattle } = await import('../public/js/game/campaignbattle.js');
const { ConquestFleet } = await import('../public/js/game/spacefleet.js');
const { warBattleMap } = await import('../public/js/game/war/battlemap.js');
export const { stateHash } = await import('../public/js/game/netgame.js');

export const T = (...names) => names.map(n => db.type(n)).find(Boolean);
export const TICK = 1 / 30;
const nothing = new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => 0 : nothing), apply: () => undefined });
const FACTIONS = ['Rebel', 'Empire', 'Underworld'];
export const mapNames = [
  ...new Set(
    [...db.types.values()]
      .map(t => t.str('Space_Tactical_Map').trim())
      .filter(n => n && archive.resolve('data/art/maps/' + n.toLowerCase()))
  )
].sort();

/** A battle: sides = [attacker, defender, a third side...], each a list of types (or { type, faction }). */
export async function battle({ sides, station = null, war = true, map = mapNames[0], seed = 5, fleet = false, cap = 0 } = {}) {
  const names = new Set(),
    seen = new Set();
  for (const u of sides.flat()) S.modelsForType(u.type || u, null, names, seen);
  if (station) S.modelsForType(station, null, names, seen);
  await preloadModels([...names].filter(Boolean));
  let gid = 0;
  const units = list => list.map(u => ({ type: u.type || u, gid: 'g' + gid++, ...(u.faction ? { faction: u.faction } : {}) }));
  const [a, d, ...rest] = sides;
  const cb = {
    attacker: { team: 0, units: units(a) },
    defender: { team: 1, units: units(d), ...(station ? { station: station.name } : {}) },
    ...(rest.length ? { warSides: rest.map((list, i) => ({ team: i + 2, faction: FACTIONS[i + 2], units: units(list) })) } : {})
  };
  const setup = { mode: 'space', campaign: cb, ...(war ? { warBattle: true } : {}) },
    m = warBattleMap(await loadMap(map), setup);
  S.resetEntityIds();
  seedSim(seed);
  const w = new S.World({ scene: new THREE.Scene(), fx: nothing, audio: nothing, map: m });
  w.modelOpts = { headless: true };
  w.artReady = () => true;
  w.fog = false;
  w.campaign = true;
  const teams = sides.map((_, i) => w.addTeam(new S.Team(i, FACTIONS[i])));
  teams.forEach((t, i) => w.addPlayer(new S.Player(i, t, { human: false, credits: 0, faction: FACTIONS[i] })));
  let id = teams.length;
  sides.forEach((list, i) => {
    for (const f of new Set(list.map(u => u.faction).filter(f => f && f !== FACTIONS[i])))
      w.addPlayer(new S.Player(id++, teams[i], { human: false, credits: 0, faction: f }));
  });
  if (fleet) w.conquestFleet = new ConquestFleet(w);
  if (cap) for (const p of w.players) p.popCapFixed = p.popCap = cap; // every ship on the field at once
  const book = placeCampaignBattle(w, m, teams, cb);
  await w.paths.deterministic();
  return { w, book, cb, teams, setup };
}

/** Runs a battle, calling each side's reserve every 0.6 s as Battlefront's director does (spacefleet.js step). */
export function run(b, seconds, each = null) {
  let fillAt = b.w.time;
  for (let i = 0; i < seconds * 30; i++) {
    b.w.update(TICK);
    if (b.w.conquestFleet && b.w.time - fillAt >= 0.6) {
      fillAt = b.w.time;
      for (const t of b.w.teams) if (!t.mapSide) b.w.conquestFleet.fill(t, b.book.anchors[t.id]);
    }
    if (each?.(i) === false) break;
  }
}

/** Takes the ships out of hyperspace where they arrive. */
export function arrive(w) {
  for (const u of w.units)
    if (u.hyper) {
      u.x = u.hyper.tx;
      u.y = u.hyper.ty;
      u.hyper = null;
    }
  for (const s of w.squads) s.hyper = 0;
}
