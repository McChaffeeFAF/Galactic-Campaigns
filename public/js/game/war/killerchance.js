// Galactic War fork (GPL-3.0-or-later): how surely a superweapon falls in autoresolve (DESIGN.md §6 decision 236).
//
// The engine's rule: a side with a superweapon wins whatever it meets, unless the other has a ship that can kill one; then the
// battle goes by strength, and the superweapon is lost with it. One such hero settled every fight, so no Death Star lasted. In
// the war that ship finds its chance half the time. With a player in the battle, any player on any side, it always does, as in the
// engine.
import { isWarGalaxy } from './wargalaxy.js';
import { commanderNids } from './commanders.js';

/** The chance, one roll for a whole battle however many sides fight it. */
export const KILLER_CHANCE = 0.5;

/**
 * Whether any player is in the battle at p, whichever side they are on: one who joined it, or whose own ships are there. Playing
 * one of the factions doesn't count. The server's players join through the zone; the browser's commander is known by their ships.
 */
export function playerPresent(game, p) {
  const g = game.galaxy;
  if (game.warZones?.at?.(p)?.players?.length) return true;
  const nids = commanderNids(g);
  return nids.size > 0 && g.fleets.some(f => f.planet === p && !f.leg && f.units.some(u => !u.dead && nids.has(u.nid)));
}

/** For resolveAutoBattle's `killerHits`: rolls when first asked, from the battles' own seeded random, and keeps the answer. */
export function killerHits(game, p, random, chance = KILLER_CHANCE) {
  if (!isWarGalaxy(game.galaxy) || playerPresent(game, p)) return null;
  let hit = null;
  return () => (hit ??= random.index(1000) < chance * 1000);
}
