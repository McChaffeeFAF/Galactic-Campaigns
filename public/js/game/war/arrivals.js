// Galactic War fork (GPL-3.0-or-later): where a ship may come out of hyperspace in a war battle (sim.js cantReinforce).
//
// Upstream's test looks at a lane ahead of the arrival and skips ships still in hyperspace, but a jump lasts 5 s and a
// reserve ship is called every 0.6 s, so ships came out on top of each other. In a war battle an arrival's hull must
// be clear of every ship and structure, one still jumping counted where it will come out, and it must stay
// SPACING.exclusion away from an enemy structure, capital ship or mega ship. It holds for the player's own call-ins
// and for the AI's and the Battlefront reserve alike.
import { isWarMap } from './entryareas.js';
import { SPACING, boxAt, boxesMeet, placedHull, takesRoom, unitBox } from './hulls.js';

/** An area whose every spot is taken is tried again from its middle once the search is this far out. */
const SEARCH_REACH = 6000;

const guarded = u =>
  u.isStation || u.isStructure || u.sizeClass === 'CAPITAL' || u.sizeClass === 'SUPER' || u.type.categories().has('DREADNOUGHT');

/** Why a type can't arrive at a spot of a war battle, or null (always null in any other battle). */
export function warArrivalBlocked(w, player, type, x, y, heading) {
  if (!type || !isWarMap(w.map)) return null;
  const b = boxAt(placedHull(type), x, y, heading);
  for (const u of w.units) {
    if (!takesRoom(u)) continue;
    const o = unitBox(u);
    if (!o) continue;
    const foe = u.player.id >= 0 && u.player.team !== player.team && guarded(u);
    if (!boxesMeet(b, o, foe ? SPACING.exclusion : SPACING.gap)) continue;
    if (!foe) return 'Something is in the way of the arrival';
    return u.isMobile && !u.isStation ? 'Too close to an enemy capital ship' : 'Too close to an enemy structure';
  }
  return null;
}

/** After a failed try (sim.js reinforceStep): start over from the area's middle rather than search ever farther out. */
export function warSearchAgain(w, st) {
  if (!isWarMap(w.map) || st.r <= SEARCH_REACH) return;
  st.r = 0;
  st.warJitter = undefined;
}
