// Galactic War fork (GPL-3.0-or-later): the rings of selected ships in a war battle (the page only).
import { Color } from 'three';

const ALLY_RING = new Color(0x4fd36b); // as allies are marked elsewhere in a battle
/**
 * Draws a selected ship's ring (render.js updateSelection), true when done. The game marks whatever is not the player's own with its
 * "invalid move" ring, a red warning, and Remake gives some ships another faction's ring. In a war battle an ally's ring is green and
 * the player's own is their faction's; an enemy's stays red.
 */
export function warRing(rings, s, me, sizeFor = u => u.ringSize) {
  const own = s.player === me;
  if (!me || (!own && s.player.team !== me.team) || (own && s.heal?.blob)) return false;
  const b = own ? rings.batch(rings.base, true) : rings.batch(rings.base, true, false, ALLY_RING, true);
  if (!b) return false;
  if (!own) b.mesh.material.color.copy(ALLY_RING); // (a masked ring's material starts out white)
  for (const u of s.isSquad ? s.fighters : [s])
    if (!u.dead && u.ringSize > 0) b.add(u.x, u.y, u.z + u.ringZ, s.isSquad ? u.ringSize : sizeFor(u), u.heading);
  return true;
}
