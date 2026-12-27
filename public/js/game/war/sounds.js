// Galactic War fork (GPL-3.0-or-later): which galactic event sounds a war game plays (decision 162).
//
// The war galaxy is busy, so the player hears only the galaxy sounds about the planet their commander's fleet is at (or
// the one it is heading to while in transit) and about their own build lane (war/lanes.js, commander.js COMMANDER_LANE).
// Battles elsewhere, other factions' builds, other players' and the AI's arrivals and the story's stingers and speech are
// muted. UI clicks and music do not come through here. galactic.js asks galacticEventSound() at each galactic event site.
import { COMMANDER_LANE } from './commander.js';

/** The planets the commander's fleets are at, or heading to when in transit. */
export function commanderPlanets(game) {
  const out = new Set();
  for (const f of game.commander?.fleets?.() || []) {
    const p = f.leg ? f.leg.b : f.planet;
    if (Number.isInteger(p) && p >= 0) out.add(p);
  }
  return out;
}

/**
 * Whether a galactic event sound is heard. `ev` says what the event is about: `{ planet }` for a place,
 * `{ lane }` for a build order (its lane id, undefined for the Global AI's), anything else (story, hero respawn) is muted.
 * Outside a war game everything is heard.
 */
export function warSoundAllowed(game, ev = {}) {
  if (!game?.galaxy?.warSandbox) return true;
  if ('lane' in ev) return ev.lane === (game.commander?.lane ?? COMMANDER_LANE);
  if (Number.isInteger(ev.planet)) return commanderPlanets(game).has(ev.planet);
  return false;
}
