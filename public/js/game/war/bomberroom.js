// Galactic War fork (GPL-3.0-or-later): places for bombers under Battlefront's flight limit, in war battles
// (spacefleet.js ConquestFleet; DESIGN.md §6 decision 202).
//
// A side may have only so many fighters and bombers flying at once, and its carriers launch whichever squadron comes up,
// so fighters often took every place and replaced each other for the whole battle: some battles never saw a bomber. A
// share of the places is kept for bombers for as long as a carrier of the side has any left to launch.
import { db } from '../../gamedata.js';
import { isWarMap } from './entryareas.js';

/** The share of the flight limit kept for bombers: two fighters to a bomber, as the engine's own mix. PROVISIONAL. */
export const BOMBER_ROOM = { share: 1 / 3 };

const kinds = new WeakMap();
/** Whether a craft or squadron type is a bomber, by its own role. */
export function bomberType(type) {
  if (!type) return false;
  if (!kinds.has(type)) {
    const own = t => t.bool('Is_Bomber', false) || t.categories().has('BOMBER');
    kinds.set(
      type,
      own(type) ||
        type
          .list('Squadron_Units')
          .map(n => db.type(n))
          .some(t => t && own(t))
    );
  }
  return kinds.get(type);
}

/** How many of a team's free places a craft of `type` must leave to bombers. `size` counts the craft in a type. */
export function heldForBombers(world, team, type, limit, size) {
  if (!BOMBER_ROOM.share || !isWarMap(world.map) || bomberType(type)) return 0;
  let waiting = 0,
    flying = 0;
  for (const u of world.units) {
    if (u.dead || u.player.team !== team || u.player.id < 0) continue;
    if (u.isFighter) {
      if (bomberType(u.type)) flying++;
    } else if (u.garrison?.length && !u.noGarrison && u.hardpoints.some(h => h.kind === 'HARD_POINT_FIGHTER_BAY' && h.alive))
      for (const g of u.garrison)
        if (g.remaining !== 0 && g.live.length < g.want && bomberType(g.type)) waiting += (g.want - g.live.length) * size(g.type);
  }
  return Math.max(0, Math.min(waiting, Math.round(limit * BOMBER_ROOM.share) - flying));
}
