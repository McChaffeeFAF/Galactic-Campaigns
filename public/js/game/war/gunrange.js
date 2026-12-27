// Galactic War fork (GPL-3.0-or-later): ships and stations shoot further in a war battle (DESIGN.md §6 decision 422).
//
// The war's maps are twice as wide as upstream's (decision 123), its fleets larger. With longer guns ships ring a target further
// out, so there is room on the ring (drift.js). Everything that shoots keeps its place beside the others: one factor for all, but
// not for fighters and bombers, which close in anyway.
import { isWarMap } from './entryareas.js';

/** PROVISIONAL. The one place to tune it; 1 leaves the ranges as the mod has them. */
export const GUN_RANGE = { ships: 1.25 };

/** Lengthens a unit's guns, and the distance it fights from, once they are set up (sim.js). */
export function lengthen(u, map) {
  const k = GUN_RANGE.ships;
  u.warReach = 1;
  if (k === 1 || u.isFighter || !u.hasWeapons || !isWarMap(map)) return;
  u.warReach = k;
  u.attackRange *= k;
  for (const h of u.hardpoints) h.range *= k;
  for (const g of u.weapons || []) if (g) g.range *= k;
  u.maxRange *= k;
  u.engageRange *= k;
}
