// Galactic War fork (GPL-3.0-or-later): places for bombers under Battlefront's flight limit, in war battles
// (spacefleet.js ConquestFleet; DESIGN.md §6 decision 202).
//
// A side may have only so many fighters and bombers flying at once, and its carriers launch whichever squadron comes up,
// so fighters often took every place and replaced each other for the whole battle: some battles never saw a bomber. A
// share of the places is kept for bombers for as long as a carrier of the side has any left to launch.
//
// The commanders in a battle share the limit with the allied AI (decision 307). Its base and carriers could fill every
// place before a commander's carrier launched once, so a share is kept for the commanders' carriers the same way.
import { db } from '../../gamedata.js';
import { isWarMap } from './entryareas.js';
import { controlsOf } from './commanders.js';
import { flotilla } from './flotillas.js';

/** The share of the flight limit kept for bombers: two fighters to a bomber, as the engine's own mix. PROVISIONAL. */
export const BOMBER_ROOM = { share: 1 / 3 };
/** The share of the flight limit kept for the commanders' own carriers beside an allied AI. PROVISIONAL. */
export const COMMANDER_ROOM = { share: 1 / 3 };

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

// The craft a team's carriers still have to launch, up to its share less those flying; `counts` picks whose and which.
function held(world, team, limit, size, share, counts) {
  let waiting = 0,
    flying = 0;
  for (const u of world.units) {
    if (u.dead || u.player.team !== team || u.player.id < 0) continue;
    if (u.isFighter) {
      if (!flotilla(u.type) && counts(u.player, u.type)) flying++;
    } else if (u.garrison?.length && !u.noGarrison && u.hardpoints.some(h => h.kind === 'HARD_POINT_FIGHTER_BAY' && h.alive))
      for (const g of u.garrison)
        if (g.remaining !== 0 && g.live.length < g.want && counts(u.player, g.type)) waiting += (g.want - g.live.length) * size(g.type);
  }
  return Math.max(0, Math.min(waiting, Math.round(limit * share) - flying));
}

/** How many of a team's free places a craft of `type` must leave to bombers. `size` counts the craft in a type. */
export function heldForBombers(world, team, type, limit, size) {
  if (!BOMBER_ROOM.share || !isWarMap(world.map) || bomberType(type)) return 0;
  return held(world, team, limit, size, BOMBER_ROOM.share, (_, t) => bomberType(t));
}

/**
 * How many of a team's free places a craft of `type` of `player` must leave free: the bombers' and, for the allied AI's
 * craft, the commanders'. A commander's own craft leave none while the commanders have less than their share up.
 */
export function heldPlaces(world, team, player, type, limit, size) {
  const bombers = heldForBombers(world, team, type, limit, size),
    controls = controlsOf(world).filter(c => c.team === team.id);
  if (!COMMANDER_ROOM.share || !controls.length || !isWarMap(world.map)) return bombers;
  const seats = controls.flatMap(c => Object.values(c.seats)),
    own = held(world, team, limit, size, COMMANDER_ROOM.share, p => seats.includes(p.id));
  if (player && seats.includes(player.id)) return own > 0 ? 0 : bombers;
  return Math.max(bombers, own);
}
