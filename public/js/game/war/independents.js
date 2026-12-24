// Galactic War fork (GPL-3.0-or-later): the Independent Forces' garrisons on a new war (DESIGN.md decision 176).
//
// Remake gives its Independents worlds and a roster of their own (the `_ID` hulls) but no starting ships, and folding
// factions or changing their starts (factions.js, starts.js) hands over more empty worlds. On a new war every real
// planet left without a ship or a station gets a garrison from that roster, about the size of the Pirates' (most of
// theirs hold 30 to 60 population). Neutral worlds join the Independents. Like the Maw's base (mawbase.js) it runs on
// the Global AI's first think, after Remake's script has placed the campaign's own forces; saves have them already.
import { db } from '../../gamedata.js';
import { placeStartingForce } from '../galaxy.js';
import { WAR_INDEPENDENTS } from './factions.js';

const key = x => String(x || '').toUpperCase();

/** The garrisons' population: from `least`, by up to `spread` more. */
export const GARRISON = { least: 30, spread: 30, capitals: 1 };

/** The faction's own line warships: buildable, one capital class or frigate class each. In name order. */
export const independentShips = (faction = WAR_INDEPENDENTS) =>
  [...db.types.values()]
    .filter(
      t =>
        t.list('Affiliation').some(a => key(a) === key(faction)) &&
        /Frigate|Capital/i.test(t.str('CategoryMask')) &&
        t.num('Population_Value', 0) > 0 &&
        t.num('Build_Cost_Credits', 0) > 0
    )
    .sort((a, b) => (a.name < b.name ? -1 : 1));

// a small seeded generator: the same planet gets the same garrison on every machine
const dice = seed => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** Garrisons every real planet with nothing in orbit. Returns [{ planet, ships, population }]. */
export function garrisonIndependents(
  g,
  { faction = WAR_INDEPENDENTS, ships = independentShips(faction), place = placeStartingForce, sizes = GARRISON } = {}
) {
  const out = [];
  if (!ships.length) return out;
  const pop = t => t.num('Population_Value', 0),
    capital = t => /Capital/i.test(t.str('CategoryMask')),
    held = new Set(g.players.map(p => key(p.faction))),
    defended = new Set();
  // Remake's script markers (a unit that removes itself) hold nothing
  for (const f of g.fleets) if (!f.leg && f.units.some(u => pop(u.type) > 0)) defended.add(f.planet);
  for (const p of g.planets) {
    if (p.warPlaceholder || p.destroyed || p.background || p.restricted || !g.links?.[p.index]?.length) continue;
    if (key(p.owner) !== key(faction) && held.has(key(p.owner))) continue;
    if (defended.has(p.index) || p.station) continue;
    const roll = dice(p.index * 7919 + 17),
      goal = sizes.least + roll() * sizes.spread,
      placed = [];
    let total = 0,
      capitals = 0;
    p.owner = faction;
    p.politicalOwner = undefined;
    for (;;) {
      const fit = ships.filter(t => total + pop(t) <= goal && (!capital(t) || capitals < sizes.capitals));
      if (!fit.length) break;
      const t = fit[Math.floor(roll() * fit.length)];
      place(p, faction, t, g.fleets);
      placed.push(t.name);
      total += pop(t);
      if (capital(t)) capitals++;
    }
    out.push({ planet: p.name, ships: placed, population: total });
  }
  return out;
}
