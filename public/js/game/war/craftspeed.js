// Galactic War fork (GPL-3.0-or-later): fighter and bomber speed in war battles (DESIGN.md §6 decision 170).
//
// Craft "should be able to keep up and be significantly faster than most capital ships". On Remake a
// craft's Max_Speed is about 1.25 times a capital ship's (median 3.75 to 3), and Battlefront paced every craft at
// 0.6 of it (spacefleet.js PACE.speed), which left a TIE fighter (72) slower than a Star Destroyer (75). In a war
// battle, in both modes, a craft flies at the larger of `mult` times its own top speed and `floor` times the median
// capital ship's, and Battlefront's pace is `pace` (1: none), for the AI's craft and the player's own alike.
// With `turn`, the turn rate rises by the same factor, so a craft keeps its turn circle (wider circles had bombers
// overshoot their runs). A bolt from one craft at another flies `bolts` times as fast (decision 417): at the old speed a quick craft had
// turned out of its way before it came. Not for a craft a person flies, nor at one. Transports and landing craft (Max_Speed below `transport`) keep their speed. Off a war
// battle nothing changes.
import { db } from '../../gamedata.js';
import { isWarBattle } from './battlemap.js';

const flown = u => !!(u.pilot || u.squad?.pilot);

/** The one place to tune it. */
export const WAR_CRAFT_SPEED = { pace: 1, mult: 1.25, floor: 1.5, transport: 1, turn: true, bolts: 2 };

const BIG = new Set(['CAPITAL', 'SUPER']);
let cap = null,
  capOf = null;

/** The median Max_Speed of the loaded capital and super capital ship types (cached per type table). */
export function capitalSpeed(sizeClass) {
  if (capOf === db.types && cap !== null) return cap;
  const v = [];
  for (const t of db.types.values()) {
    const s = t.num('Max_Speed', 0);
    if (s > 0 && BIG.has(sizeClass(t))) v.push(s);
  }
  v.sort((a, b) => a - b);
  capOf = db.types;
  cap = v.length ? v[Math.floor(v.length / 2)] : 0;
  return cap;
}

/** How much faster a craft type flies in a war battle (1 for a transport). */
export function craftSpeedFactor(type, sizeClass, rules = WAR_CRAFT_SPEED) {
  const raw = type.num('Max_Speed', 0);
  if (!(raw >= rules.transport)) return 1;
  return Math.max(rules.mult, (rules.floor * capitalSpeed(sizeClass)) / raw);
}

/**
 * A war battle's craft speed rules for the world (world.warCraft), or null off a war battle. `top` gives a new
 * craft's top speed (sim.js Unit); `pace` is Battlefront's craft pace (spacefleet.js).
 */
export function warCraftSpeedFor(setup, sizeClass, rules = WAR_CRAFT_SPEED) {
  if (!isWarBattle(setup)) return null;
  const k = type => craftSpeedFactor(type, sizeClass, rules);
  const bolts = (from, at) => (from?.isFighter && at?.isFighter && !flown(from) && !flown(at) ? rules.bolts : 1);
  return { bolts, pace: rules.pace, top: (type, base) => base * k(type), turn: rules.turn ? (type, base) => base * k(type) : null };
}
