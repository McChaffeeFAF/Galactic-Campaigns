// Galactic War fork (GPL-3.0-or-later): a Death Star that is shut in (DESIGN.md §6 decision 384).
//
// It only sails through its side's own space, to a world worth its shot where its odds are good. Built behind strong enemy worlds it
// had none, and stood there for the rest of the war (2026-12-26, at the Maw). Now its side opens the way: the worlds between it and
// the nearest larger part of its side's space, round strong defences rather than through them, are worth more than any goal and are
// attacked at slightly worse odds, and its commanders' mission is to take them. It helps: where its side's main fleets fight for
// a world beside it, it sails there too, and it may fire on any enemy's world that shuts it in, whoever's and however poor.
import { enemy } from '../../galacticrelation.js';
import { laneSealed } from '../centerpoint.js';
import { shroudOwns } from '../shroud.js';
import { ownReach } from './spending.js';

const key = x => String(x || '').toUpperCase();
/** PROVISIONAL. */
export const BREAKOUT = {
  pull: 8, // what a world on the way is worth beside its own weight
  odds: 0.05, // how much worse odds its side takes there
  block: 3, // worlds: a part of its side's space with fewer is no way out
  power: 50000, // defenders this strong count as one more lane
  look: 20 // galactic seconds between two looks at the map
};

/** The worlds to take, from the star at `from` to the nearest part of its side's space with `block` worlds or more: [index], or null. */
export function wayOut(g, faction, from, defence = () => 0, rules = BREAKOUT) {
  const own = p => key(p.owner) === key(faction) && !p.destroyed && !p.warPlaceholder && !p.background,
    parts = new Map(),
    wide = p => {
      if (!parts.has(p)) {
        const part = [...ownReach(g, faction, p).keys()].filter(q => own(g.planets[q]));
        for (const q of part) parts.set(q, part.length);
      }
      return parts.get(p) >= rules.block;
    };
  const cost = new Map([[from, 0]]),
    back = new Map(),
    done = new Set();
  for (;;) {
    let p = -1;
    for (const [q, c] of cost) if (!done.has(q) && (p < 0 || c < cost.get(p) || (c === cost.get(p) && q < p))) p = q;
    if (p < 0) return null;
    done.add(p);
    if (p !== from && own(g.planets[p]) && wide(p)) {
      const way = [];
      for (let q = p; q !== from; q = back.get(q)) if (enemy(faction, g.planets[q].owner)) way.unshift(q);
      return way.length ? way : null;
    }
    for (const l of g.links[p] || []) {
      const planet = g.planets[l.to];
      if (done.has(l.to) || planet.warPlaceholder || planet.background || planet.restricted || laneSealed(g, p, l.to)) continue;
      const c = cost.get(p) + 1 + (own(planet) || planet.destroyed ? 0 : defence(l.to) / rules.power);
      if (c < (cost.get(l.to) ?? Infinity)) cost.set(l.to, c), back.set(l.to, p);
    }
  }
}

/** Over what the goals say a world is worth, and what players are sent to do (missions.js). */
export function createBreakout(ai, rules = BREAKOUT) {
  const g = ai.g,
    worth = ai.goalBonus,
    goal = ai.goalWorlds,
    seen = new Map(); // faction -> { at, way }
  const shutIn = side => ai.fleetsOf(side, 'superweapon').find(f => f.shutIn >= 0 && !f.task);
  /** The worlds to take for a star of this side's that is shut in: a Set, or null. */
  const way = side => {
    const star = side?.fleets && shutIn(side);
    if (!star) return null;
    const k = key(side.faction),
      kept = seen.get(k);
    if (kept && kept.from === star.shutIn && ai.time - kept.at < rules.look) return kept.way;
    // (at each world itself: a fleet beside two of them would count for both)
    const found = wayOut(g, side.faction, star.shutIn, p => ai.fightTools?.defence(p, side.faction, { reach: 0 }) || 0, rules),
      out = found && new Set(found.filter(p => !shroudOwns(ai, p)));
    seen.set(k, { at: ai.time, from: star.shutIn, way: out?.size ? out : null });
    return seen.get(k).way;
  };
  const wanted = (side, p) => !!way(side)?.has(p) && enemy(side.faction, g.planets[p].owner);
  ai.goalBonus = (side, p) => (worth?.(side, p) || 0) + (wanted(side, p) ? rules.pull : 0);
  ai.breakoutOdds = (side, p) => (wanted(side, p) ? rules.odds : 0);
  ai.goalWorlds = side => {
    const out = way(side);
    return out ? { label: 'Open a way out for the Death Star', worlds: [...out], way: out } : goal?.(side) || null;
  };
  /**
   * The world beside a star that is shut in where it can fight now, with its side's ships that are there already: the likeliest one.
   * `mine` is its fleet's power, `dist` what it can reach, `chance(mine, theirs)` the odds and `need` those it asks for.
   */
  ai.breakoutTarget = (side, mine, dist, chance, need) => {
    let best = null;
    for (const [p, d] of dist) {
      const planet = g.planets[p];
      if (!d || planet.destroyed || planet.warPlaceholder || !enemy(side.faction, planet.owner) || shroudOwns(ai, p)) continue;
      const t = ai.fightTools,
        friends = t.view(side.faction).at.get(p)?.get(side.faction) || 0,
        odds = chance(mine + friends, t.defence(p, side.faction));
      if (odds >= need && (!best || odds > best.odds)) best = { p, hops: d, odds };
    }
    return best;
  };
}
