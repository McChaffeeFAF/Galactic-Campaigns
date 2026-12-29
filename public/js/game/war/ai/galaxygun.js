// Galactic War fork (GPL-3.0-or-later): what the Galaxy Gun shoots at and what a shot does (DESIGN.md §6 decision 233).
//
// It reaches the whole galaxy, whoever holds the space between, so most shots are at stations and fleets. A world is destroyed
// only now and then: one shot in four may be aimed at one, and never within GUN_WORLD_EVERY of the last it destroyed.
// Two dice-like rolls from the AI's saved seed: what to shoot at, and how well it hits.
//   - a station loses a level, or two; below the first it is gone;
//   - a fleet loses ships worth a share of its population. (The galaxy keeps no damage on a ship: it is there or lost.) Heroes,
//     mega ships, superweapons and a player's flagship are never among them. A fleet that has left by then is missed;
//   - a world is destroyed, unless ships are in its orbit.
// superweapons.js aims, warns and times the shots.
import { commandersOf } from '../commanders.js';
import { db } from '../../../gamedata.js';
import { hidden } from '../../galacticrelation.js';
import { destroyPlanet } from '../../planetdestruction.js';
import { refundUpgrade } from '../../galacticsabotage.js';
import { isHeroType } from '../factions.js';
import { heroOf } from '../heroshipdata.js';
import { isMega, isMegaHull, isSuperweapon } from './megaships.js';

const key = x => String(x || '').toUpperCase();
const typeOf = u => u.carries || u.type;
const popOf = u => typeOf(u).num('Population_Value', 0);

/** PROVISIONAL, all of it. Whose it shoots at. */
export const GUN_FOES = ['REBELALLIANCE', 'CRIMINALUNDERWORLD', 'CIS'];
/** The chance a shot is aimed at a world, when it may be; the rest are even between stations and fleets. */
export const GUN_WORLD = 0.25;
/** Galactic seconds from one world destroyed to the next that may be aimed at. */
export const GUN_WORLD_EVERY = 3600;
/** Galactic seconds a shot is on its way. */
export const GUN_FLIGHT = 60;
/** The least population in orbit worth a shot. */
export const GUN_FLEET = 20;
/** By the roll of a die, 1 to 6: the station levels lost, and the share of a fleet's population. */
export const GUN_LEVELS = [0, 1, 1, 1, 1, 2];
export const GUN_SHARE = [0, 0, 0.1, 0.1, 0.2, 0.35];

const live = (g, p, owner) =>
  g.fleets.filter(f => f.planet === p && !f.leg && key(f.owner) === key(owner) && !hidden(f)).flatMap(f => f.units.filter(u => !u.dead));

/** What there is to shoot at: { station: [{ p, owner, weight }], fleet: [...] }. `busy(p)`: a battle is on there. */
export function gunTargets(g, busy = () => false) {
  const out = { station: [], fleet: [] };
  for (const planet of g.planets) {
    const p = planet.index;
    if (planet.warPlaceholder || planet.background || busy(p)) continue;
    const owner = planet.stationOwner || planet.owner;
    if (planet.station && !planet.destroyed && planet.spaceLevel > 0 && GUN_FOES.includes(key(owner)))
      out.station.push({ p, owner, weight: planet.spaceLevel });
    for (const foe of new Set(g.fleets.filter(f => f.planet === p && !f.leg && GUN_FOES.includes(key(f.owner))).map(f => f.owner))) {
      const pop = live(g, p, foe).reduce((n, u) => n + popOf(u), 0);
      if (pop >= GUN_FLEET) out.fleet.push({ p, owner: foe, weight: pop });
    }
  }
  return out;
}

/** Aims a shot: { kind, p, owner }, or null. `world()` gives the best world to destroy; `worlds`: whether it may be one now. */
export function gunAim(g, random, { world, worlds, busy }) {
  const lists = gunTargets(g, busy),
    best = worlds && random() < GUN_WORLD ? world() : null;
  if (best) return { kind: 'world', p: best.p, owner: g.planets[best.p].owner };
  const first = random() < 0.5 ? 'station' : 'fleet',
    kind = lists[first].length ? first : first === 'station' ? 'fleet' : 'station',
    list = lists[kind];
  if (!list.length) return null;
  let left = random() * list.reduce((n, t) => n + t.weight, 0);
  const t = list.find(x => (left -= x.weight) < 0) || list.at(-1);
  return { kind, p: t.p, owner: t.owner };
}

/** Whether a target announced is still there to be shot at. Ships may leave: that is their way out, and the shot is spent. */
export function gunStands(g, aim) {
  const planet = g.planets[aim.p];
  if (aim.kind === 'fleet') return true;
  if (planet.destroyed) return false;
  if (aim.kind === 'station') return planet.spaceLevel > 0 && key(planet.stationOwner || planet.owner) === key(aim.owner);
  return key(planet.owner) === key(aim.owner);
}

const safe = (u, flagships) => {
  const t = typeOf(u);
  return isHeroType(t) || !!heroOf(t.name) || isMega(t) || isMegaHull(t) || isSuperweapon(t) || !!flagships?.has(u.nid);
};

function hitStation(game, planet, levels, by, type) {
  let lost = 0;
  while (lost < levels && planet.station && planet.spaceLevel > 0) {
    const old = planet.station,
      next = type(old.str('Prev_Level_Base').trim()) || null;
    refundUpgrade(game, planet, old);
    game.story?.stationChanged?.(planet, old, next, by);
    planet.station = next;
    planet.spaceLevel = next ? Math.min(5, next.num('Base_Level', 0)) : 0;
    if (!next) planet.stationOwner = null;
    lost++;
  }
  return lost;
}

function hitFleet(game, g, shot, share, random, of = null) {
  const flagships = new Set(commandersOf(game).map(c => c.state?.flagshipNid)),
    all = live(g, shot.p, shot.owner),
    ships = all.filter(u => !safe(u, flagships)).sort((a, b) => a.nid - b.nid);
  let left = share * (of === 'ordinary' ? ships : all).reduce((n, u) => n + popOf(u), 0);
  if (!(share > 0) || !ships.length) return 0;
  const lost = new Set();
  const pool = [...ships];
  while (pool.length) {
    const [u] = pool.splice(Math.floor(random() * pool.length), 1);
    if (popOf(u) > left) continue;
    left -= popOf(u);
    lost.add(u);
  }
  // a hit is a hit: at the least its smallest ship
  if (!lost.size) lost.add(ships.reduce((a, b) => (popOf(b) < popOf(a) ? b : a)));
  for (const u of lost) u.dead = true;
  for (const f of g.fleets) f.units = f.units.filter(u => !lost.has(u));
  g.fleets = g.fleets.filter(f => f.units.length);
  if (game.story) game.story.objectCache = null;
  return lost.size;
}

/** The population of `owner`'s ordinary ships at p, the ones a shot can take (the Mass Shadow Generator's measure). */
export const crushable = (g, p, owner) =>
  live(g, p, owner)
    .filter(u => !safe(u, undefined))
    .reduce((n, u) => n + popOf(u), 0);

/**
 * The Mass Shadow Generator's shot (massshadow.js, decision 252): `share` of the ordinary ships of each of `owners` at p,
 * and `levels` of the station's. The same ships are safe from it. Returns { ships, levels } lost.
 */
export function crush(game, g, p, owners, random, { by, share, levels, type = n => db.type(n) }) {
  const out = { ships: 0, levels: hitStation(game || {}, g.planets[p], levels, by, type) };
  for (const owner of owners) out.ships += hitFleet(game || {}, g, { p, owner }, share, random, 'ordinary');
  if (out.ships || out.levels) {
    game?.battles?.dirty?.add(p);
    game?.ai?.invalidate?.();
  }
  return out;
}

/**
 * The shot lands. Returns { hit, lost }: levels, ships, or 1 for a world. `held`: ships are in the world's orbit.
 * `die` is 1 to 6, for the report.
 */
export function gunLands(game, g, shot, random, { by, held = false, destroy = destroyPlanet, type = n => db.type(n) } = {}) {
  const planet = g.planets[shot.p];
  if (!gunStands(g, shot)) return { hit: false, lost: 0, die: 0 };
  if (shot.kind === 'world') {
    const hit = !held && !!destroy(game, planet);
    return { hit, lost: +hit, die: 0 };
  }
  const face = Math.min(5, Math.floor(random() * 6)),
    lost =
      shot.kind === 'station' ? hitStation(game, planet, GUN_LEVELS[face], by, type) : hitFleet(game, g, shot, GUN_SHARE[face], random);
  if (lost) {
    game.battles?.dirty?.add(shot.p);
    game.ai?.invalidate?.();
  }
  return { hit: lost > 0, lost, die: face + 1 };
}
