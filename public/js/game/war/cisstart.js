// Galactic War fork (GPL-3.0-or-later): the CIS's two bases on a new war (DESIGN.md §6 decision 471): what each has at
// least, and its ships shared out over both.
//
// starts.js gives it the worlds, and Remake's script puts ships, a station and a yard at each as it does for every side, by its dice:
// Mustafar could start without a station worth the name, and one base with twice the ships of the other. Like the Maw's base
// (mawbase.js) this runs on the Global AI's first think, after that script; saves have it all already.
import { db } from '../../gamedata.js';
import { placeStartingForce } from '../galaxy.js';
import { commanderStates } from './commanders.js';
import { CIS_BASES } from './rebelcapitals.js';
import { CIS_NORTH, CIS_SOUTH } from './starts.js';
import { stationTypes } from './ai/spending.js';

const key = x => String(x || '').toUpperCase();
const CIS = 'CIS';
/** What each of its worlds has at least: its station's level, and beside it. The capitals as the Rebels' Hoth. PROVISIONAL */
export const CIS_SITES = {
  capital: { level: 2, beside: [['GC_Shipyard_CIS'], ['GC_Naval_Outpost_CIS', 'GC_Cannon_Command_CIS']] },
  other: { level: 1, beside: [['GC_Shipyard_CIS']] }
};

const held = (g, names) => names.map(n => g.planets.find(p => p.name === n && !p.destroyed && key(p.owner) === CIS)).filter(Boolean);

/** Builds what is missing there, the first of each group of `beside`. Returns { world: [what was placed] }. */
export function raiseCisBases(g, { sites = CIS_SITES, stations = stationTypes, find = n => db.type(n), place = placeStartingForce } = {}) {
  const out = {};
  for (const p of held(g, [...CIS_NORTH, ...CIS_SOUTH])) {
    const { level, beside } = CIS_BASES.includes(p.name) ? sites.capital : sites.other,
      station = p.station && p.spaceLevel >= level ? null : stations(CIS).find(s => s.num('Base_Level', 0) === level),
      there = n => (p.orbitalStructures || []).some(u => !u.dead && key(u.type?.name) === key(n)),
      list = [station, ...beside.filter(any => !any.some(there)).map(any => find(any[0]))].filter(Boolean);
    for (const t of list) place(p, CIS, t, g.fleets);
    if (list.length) out[p.name] = list.map(t => t.name);
  }
  return out;
}

const typeOf = u => u.carries || u.type;
const pop = f => f.units.reduce((n, u) => n + (u.dead ? 0 : typeOf(u).num('Population_Value', 0)), 0);
const isHero = f => f.units.some(u => typeOf(u).bool('Is_Named_Hero'));

/** Shares its fleets out over both bases, heroes in turn, then the ships so that both have about as much. Returns [north, south] population. */
export function splitCis(g) {
  const bases = [held(g, CIS_NORTH), held(g, CIS_SOUTH)];
  if (bases.some(b => !b.length)) return null;
  const players = new Set(commanderStates(g).flatMap(s => s.nids || [])), // (a player's ships stay with them)
    fleets = g.fleets.filter(f => !f.leg && key(f.owner) === CIS && pop(f) > 0 && !f.units.some(u => players.has(u.nid))),
    base = f => bases.findIndex(b => b.some(p => p.index === f.planet)),
    order = fleets
      .map(f => ({ f, n: pop(f), hero: isHero(f), name: typeOf(f.units[0]).name }))
      .sort((a, b) => b.hero - a.hero || b.n - a.n || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)),
    total = [0, 0],
    heroes = [0, 0],
    load = new Map(bases.flat().map(p => [p.index, 0]));
  for (const { f, n, hero } of order) {
    const now = base(f),
      count = hero ? heroes : total,
      to = count[0] === count[1] ? Math.max(0, now) : count[0] < count[1] ? 0 : 1;
    heroes[to] += hero ? 1 : 0;
    total[to] += n;
    // (where it is if that is the right base and not yet full; the capital has twice the share of another world)
    const share = p => load.get(p.index) / (p === bases[to][0] ? 2 : 1),
      at = bases[to].reduce((a, p) => (share(p) < share(a) ? p : a));
    load.set(at.index, load.get(at.index) + n);
    if (at.index !== f.planet) Object.assign(f, { planet: at.index, pos: null, path: [], dest: -1, leg: null });
  }
  return total;
}
