// Galactic War fork (GPL-3.0-or-later): what two heroes change in where their main fleet attacks (DESIGN.md §6 decision 441; fighting.js).
//
//   - Lando Calrissian's Bold manoeuvre: once in eight minutes his fleet can fly past one world held by an enemy, as a Raid does, to
//     attack one behind it. Any odds it needs are the usual ones. `ai.bold` (saved) is when he can next.
//   - Lumiya hunts Luke Skywalker: her fleet wants the world he is at much more than another, at the usual odds.
import { hostilePlace } from '../../airoute.js';
import { laneSealed } from '../centerpoint.js';
import { BOLD, HUNTS_LUKE, isHeroShip } from '../heroshipdata.js';
import { isFoe } from '../passives.js';

const typeOf = u => u.carries || u.type;
const carries = (fleet, at, hero) => [...fleet.members].map(n => at.get(n)).find(w => w && isHeroShip(typeOf(w.record)?.name, hero));

/** The worlds his fleet can attack past exactly one enemy world: a map of world to the way there. Empty for any other fleet. */
export function boldWays(ai, side, fleet, at) {
  const out = new Map(),
    he = ai.time >= (ai.bold ?? 0) && carries(fleet, at, 'lando');
  if (!he || he.fleet.leg || he.fleet.planet !== fleet.home) return out;
  const g = ai.g,
    held = p =>
      String(g.planets[p].owner).toUpperCase() !== String(side.faction).toUpperCase() && hostilePlace(g, g.planets[p], side.faction),
    ways = [new Map([[fleet.home, []]]), new Map()]; // to a world with none passed, and with one
  const queue = [[fleet.home, 0]];
  while (queue.length) {
    const [p, passed] = queue.shift(),
      way = ways[passed].get(p),
      // out of a held world he has passed it
      next = passed + (p !== fleet.home && held(p) ? 1 : 0);
    if (next > 1) continue;
    for (const { to } of g.links[p] || []) {
      const planet = g.planets[to];
      if (ways[next].has(to) || ways[0].has(to) || laneSealed(g, p, to)) continue;
      if (planet.warPlaceholder || planet.restricted || planet.background) continue;
      ways[next].set(to, [...way, to]);
      queue.push([to, next]);
    }
  }
  for (const [p, way] of ways[1]) if (!ways[0].has(p)) out.set(p, way);
  return out;
}

/** He has gone, that way. */
export function wentBold(ai, side, way) {
  ai.bold = ai.time + BOLD.every;
  const g = ai.g,
    past = way.slice(0, -1).find(p => g.planets[p].owner !== side.faction && hostilePlace(g, g.planets[p], side.faction)) ?? way[0];
  ai.goalEvents?.push({ time: Math.round(ai.time), faction: side.faction, event: 'bold', target: g.planets[way.at(-1)].name });
  ai.game?.warBold?.(g.planets[past], g.planets[way.at(-1)]);
}

/** How much more a fleet wants world p for the hero in it. */
export function heroPull(ai, fleet, at, p) {
  const she = carries(fleet, at, 'lumiya');
  if (!she) return 1;
  const there = ai.g.fleets.some(f => !f.leg && f.planet === p && f.units.some(u => !u.dead && isFoe(typeOf(she.record), typeOf(u))));
  return there ? HUNTS_LUKE : 1;
}
