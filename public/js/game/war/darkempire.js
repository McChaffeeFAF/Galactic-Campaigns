// Galactic War fork (GPL-3.0-or-later): the Dark Empire (DESIGN.md §4.2.1 step 6, decisions 70 to 72, 115 and 195).
//
// The Empire's second Death Star is lost, and the Emperor with it (he travels with it, war/ai/leaders.js). From then on,
// for good:
//   - Palpatine is reborn at Byss on the Eclipse II, at once (war/heroships.js, which reads `ai.ending.dark`);
//   - the capital is Byss, whenever the Empire holds it; until then it stays where it was;
//   - the Empire saves for the Galaxy Gun at Byss and fires it (war/ai/superweapons.js `ai.darkEmpire`);
//   - its goal is the whole galaxy (war/ai/goals.js), and it goes by its new name.
// `ai.ending.dark` is the galactic time it began, kept in saves. The Yuuzhan Vong, whom it also calls (decision 70),
// aren't in yet; they can look at it.
import { db } from '../../gamedata.js';

const key = x => String(x || '').toUpperCase();
const EMPIRE = 'EMPIRE';
const STAR = 'DEATH_STAR_II';
const NAME = 'Dark Empire';
export const THRONE = 'Byss_GC';

/** Whether the Empire has built its second Death Star and lost it. */
export function secondStarLost(g) {
  const player = g.players.find(p => key(p.faction) === EMPIRE);
  if (!Object.entries(player?.builtCounts || {}).some(([n, c]) => key(n) === STAR && c > 0)) return false;
  return !g.fleets.some(f => f.units.some(u => !u.dead && key((u.carries || u.type)?.name) === STAR));
}

let oldName = null;
/** Shows the Empire under its new name, or gives it its own back (another war on the same page). */
export function nameEmpire(dark, data = db) {
  const id = key(data.faction?.('Empire')?.str('Text_ID')).trim();
  if (!id || !data.text) return;
  if (dark && data.text.get(id) !== NAME) {
    oldName = data.text.get(id) ?? null;
    data.text.set(id, NAME);
  } else if (!dark && oldName !== null && data.text.get(id) === NAME) data.text.set(id, oldName);
}

/** Each think. */
export function tendDarkEmpire(ai, { rename = nameEmpire } = {}) {
  const g = ai.g,
    s = (ai.ending ||= {});
  if (s.dark === undefined) {
    if (!secondStarLost(g)) return;
    s.dark = ai.time;
    rename(true);
    ai.goalEvents?.push({ time: Math.round(ai.time), faction: 'Empire', event: 'dark-empire', target: THRONE });
    ai.game?.warDarkEmpire?.();
  }
  const player = g.players.find(p => key(p.faction) === EMPIRE),
    throne = g.planets.find(p => p.name === THRONE);
  if (player && throne && !throne.destroyed && key(throne.owner) === EMPIRE) player.home = throne.index;
}
