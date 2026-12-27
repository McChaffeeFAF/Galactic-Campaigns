// Galactic War fork (GPL-3.0-or-later): a battle that is won ends, and who comes late to it fights the next one (DESIGN.md §6 decision 426).
//
// At Kinyen, in the co-op war of 27 December 2026, the Rebels' structures and ships were gone after eight minutes, and one to fifteen
// ships at a time then kept twelve players' fleets there for twenty more. Once a computer's side has lost all its structures and
// its big ships, and has next to nothing left on the field for HOLD.after seconds, what it has not sent in yet stays in orbit: the galaxy has those
// ships back at once (war/seatbattles.mjs), and they face whoever wins. It doesn't change its mind when one more ship comes out of hyperspace.
// Never a side a player fights on, and only in a hosted war's battle: a battle on the player's own page takes nobody in.
import { CRAFT_BACK, holdsSide, isFixed } from './arrivals.js';
import { sideHeld } from './scout.js';

export const HOLD = {
  after: 15, // seconds of battle; PROVISIONAL
  few: CRAFT_BACK, // so many ships on the field are a fleet still
  odds: 3 // decision 428: with structures standing, so many enemy ships for each of its own (and at least so many). They still have to
  // be destroyed, or are given up as before (arrivals.js STATION_WAIT)
};
const big = u => u.sizeClass === 'CAPITAL' || u.sizeClass === 'SUPER';

/** Whether a player has ships in the battle on this side, here or on their way. */
const playersOwn = (w, team) =>
  sideHeld(w, team) ||
  team.players.some(
    p =>
      p.id >= 0 &&
      p.human &&
      !p.warLeft &&
      (p.reinforcements.length || [...w.units, ...(w.squads || [])].some(e => e.player === p && !e.dead))
  );

/** Looks at every side, a few times a second. Returns the teams that send nobody in any more since this look. */
export function beatenSides(w) {
  const S = (w.warWaves ||= { fought: new Set(), since: new Map(), held: new Set() }),
    all = w.units.filter(holdsSide), // (one still in hyperspace is on the field: it has come)
    out = [];
  for (const team of w.teams) {
    if (S.held.has(team)) continue;
    const own = all.filter(u => u.player.team === team),
      ships = own.filter(u => !isFixed(u)),
      foes = all.filter(u => u.player.team !== team && !isFixed(u)).length;
    if (ships.length >= HOLD.few || ships.some(big)) S.fought.add(team);
    const over =
      S.fought.has(team) &&
      ships.length < HOLD.few &&
      (own.length > ships.length ? foes >= HOLD.odds * Math.max(1, ships.length) : foes > ships.length) &&
      !playersOwn(w, team);
    // (one big ship that comes in meanwhile doesn't start the wait over, but it can't begin with one there)
    if (!over || (!S.since.has(team) && ships.some(big))) {
      if (!over) S.since.delete(team);
      continue;
    }
    if (!S.since.has(team)) S.since.set(team, w.time);
    if (w.time - S.since.get(team) < HOLD.after) continue;
    S.held.add(team);
    out.push(team);
  }
  return out;
}

/**
 * Takes what a side's computer players have in reserve out of the battle, as if it had never come: out of the player's reserve, the
 * battle's book and the side's list of ships (`side`: campaign.attacker and so on). Returns those ships' ids in the galaxy.
 */
export function sendBack(w, book, side, team) {
  const nids = [];
  for (const p of team.players) {
    if (!(p.id >= 0) || (p.human && !p.warLeft)) continue;
    const left = new Map();
    for (const e of p.aiPool || []) {
      const i = p.reinforcements.indexOf(e.type);
      if (i < 0) continue; // (called in already)
      p.reinforcements.splice(i, 1);
      left.set(e.type, (left.get(e.type) || 0) + 1);
    }
    p.aiPool = [];
    const back = new Set();
    // (as the battle's result has it: of several ships of a type the first ones in the book are those that still wait)
    book.waiting = book.waiting.filter(u => {
      if (u.pid !== p.id || !left.get(u.type)) return true;
      left.set(u.type, left.get(u.type) - 1);
      back.add(u.gid);
      if (Number.isInteger(u.nid)) nids.push(u.nid);
      return false;
    });
    side.units = side.units.filter(u => !back.has(u.gid));
  }
  return nids;
}
