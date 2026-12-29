// Galactic War fork (GPL-3.0-or-later): the rest turn on a side that is winning (DESIGN.md §6 decision 277).
//
// The idea: more aggression "towards clearly winning factions". When one side holds a good part of the map and clearly
// more than the next, every other side wants its worlds more, and is slower against everyone else for as long as it borders the
// leader. (Attacking it at lower odds was tried: the fleets they lost made it stronger.) It changes who is attacked, not how strong anyone is, so a war can still be won.
//
// A side that has no way to the leader leaves alone those who do (decision 436): on 27 December 2026 the CIS, with lanes only to the
// Empire and the Rebels, fought the leader's war for it. It needs much better odds (`spare`) to attack a side that borders the leader.
//
// Worked out afresh from who holds what, so there is nothing to save.
import { borders } from './goals.js';

const key = x => String(x || '').toUpperCase();
/** PROVISIONAL. The share of the worlds that sides hold, and how much more than the next side, that make a leader; and what the others do then. */
export const RUNAWAY = { era: 2, share: 0.28, lead: 1.25, pull: 3, odds: 0, others: 0.15, spare: 0.3 };
const NOT_A_SIDE = new Set(['', 'NEUTRAL', 'INDEPENDENTS', 'PIRATES', 'HOSTILE', 'VONG']);

/** The side that is winning, in capitals, or null. */
export function runaway(g, rules = RUNAWAY) {
  const held = new Map();
  let all = 0;
  for (const p of g.planets) {
    if (p.destroyed || p.warPlaceholder || p.background) continue;
    const k = key(p.owner);
    if (NOT_A_SIDE.has(k)) continue; // dozens of worlds belong to nobody who fights for the galaxy
    all++;
    held.set(k, (held.get(k) || 0) + 1);
  }
  const [first, second] = [...held].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  return first && first[1] >= rules.share * all && first[1] >= rules.lead * (second?.[1] || 0) ? first[0] : null;
}

/** Adds it to what goals.js says a world is worth (`goalBonus`) and to the odds a side needs (`temper`). */
export function createRunaway(ai, rules = RUNAWAY) {
  const g = ai.g,
    worth = ai.goalBonus,
    temper = ai.temper;
  let at = -1,
    leader = null;
  const near = new Map();
  const winning = () => {
    if (at !== ai.time) {
      at = ai.time;
      near.clear();
      leader = (ai.era?.level || 1) >= rules.era ? runaway(g, rules) : null;
    }
    return leader;
  };
  ai.goalBonus = (side, p) => {
    const who = winning(),
      w = worth?.(side, p) || 0;
    return who && who !== key(side.faction) && key(g.planets[p].owner) === who ? w + rules.pull : w;
  };
  ai.temper = (side, owner) => {
    const who = winning(),
      t = temper?.(side, owner) || 0,
      k = key(side.faction);
    if (!who || who === k) return t;
    if (key(owner) === who) return Math.min(t, 0) + rules.odds;
    const beside = (f, name) => {
      if (!near.has(f)) near.set(f, borders(g, name, who));
      return near.get(f);
    };
    if (beside(k, side.faction)) return t + rules.others;
    return !NOT_A_SIDE.has(key(owner)) && beside(key(owner), owner) ? t + rules.spare : t;
  };
}
