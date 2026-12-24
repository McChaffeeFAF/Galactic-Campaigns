// Galactic War fork (GPL-3.0-or-later): the Maw's star base on a new war (decision 117), and Lehon's (decision 245).
//
// The Empire builds the Death Star at the Maw (decision 76), and the mod asks for a star base of a
// given level there (`Required_Star_Base_Level`). On a new war the Empire's Maw starts with a star
// base of that level, so the Death Star waits only on its tech and its cost. The station is placed
// with the engine's own placement (galaxy.js `placeStartingForce`), as a campaign's starting
// station is. A save already has it: warsetup.js runs this on new wars only.
import { db } from '../../gamedata.js';
import { placeStartingForce } from '../galaxy.js';
import { stationTypes } from './ai/spending.js';

const key = x => String(x || '').toUpperCase();
const family = name => key(name).replace(/_?\d+$/, '');

/**
 * Raises the Maw's star base to the Death Star's level if the Empire holds it. Returns
 * { planet, level, from, station } (station null when nothing was needed), or null.
 */
export function applyMawStarBase(
  g,
  {
    planet = 'The_Maw_GC',
    weapon = 'Death_Star',
    faction = 'Empire',
    typeOf = n => db.type(n),
    stations = stationTypes,
    place = placeStartingForce
  } = {}
) {
  const p = g.planets.find(x => key(x.name) === key(planet));
  const t = typeOf(weapon);
  if (!p || !t || key(p.owner) !== key(faction) || p.destroyed) return null;
  const level = t.num('Required_Star_Base_Level', 0);
  const from = p.spaceLevel || 0;
  if (from >= level) return { planet: p.name, level, from, station: null };
  // the station of that level in the same line as the one there now (Star_Base_2 -> Star_Base_3)
  const options = stations(faction).filter(s => s.num('Base_Level', 0) === level);
  const station =
    (p.station && options.find(s => family(s.name) === family(p.station.name))) ||
    options.find(s => /STAR_?BASE/.test(key(s.name))) ||
    options[0];
  if (!station) return null;
  place(p, faction, station, g.fleets);
  return { planet: p.name, level, from, station: station.name };
}

/** Decision 251: the star base the Sith's capital starts with, which the CSA next door otherwise takes. */
export const KAAS_LEVEL = 3;
/** Raises the Sith's Dromund Kaas to it on a new war. Returns the station's name, or null when nothing was needed. */
export function raiseKaas(g, { level = KAAS_LEVEL, stations = stationTypes, place = placeStartingForce } = {}) {
  const p = g.planets.find(x => key(x.name) === 'KAAS_GC');
  if (!p || p.destroyed || key(p.owner) !== 'SITH' || (p.spaceLevel || 0) >= level) return null;
  const station = stations('Sith').find(s => s.num('Base_Level', 0) === level);
  if (!station) return null;
  place(p, 'Sith', station, g.fleets);
  return station.name;
}

/** Decision 245: Lehon's star base starts no higher than this, unless a main or minor faction holds it. */
export const LEHON_LEVEL = 2;
/** Lowers a Pirate or Independent Lehon's star base to `level` on a new war. Returns the levels taken off. */
export function trimLehon(g, { level = LEHON_LEVEL, typeOf = n => db.type(n), from = ['PIRATES', 'INDEPENDENTS'] } = {}) {
  const p = g.planets.find(x => key(x.name) === 'LEHON_GC');
  let off = 0;
  while (p?.station && from.includes(key(p.owner)) && (p.spaceLevel || 0) > level) {
    const next = typeOf(p.station.str('Prev_Level_Base').trim());
    if (!next) break;
    p.station = next;
    p.spaceLevel = next.num('Base_Level', 0);
    off++;
  }
  return off;
}
