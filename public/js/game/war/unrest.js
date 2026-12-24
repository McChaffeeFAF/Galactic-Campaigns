// Galactic War fork (GPL-3.0-or-later): unrest in a main faction that has grown large (DESIGN.md §6 decision 280).
//
// Nothing in the rules pushed back on size: the side that filled its quiet corner of the map first had the most income, so the most
// ships, so the most worlds. Now each world past the FROM-th is worth SHARE less to a main faction, and what it loses reaches the
// main factions that are well behind it, in equal parts: smugglers, defectors and rebels live on it. With nobody well behind,
// nothing is lost. Only regular planet income counts, as for the Rebels' Popular Discontent (rebels.js), which is paid as before.
import { adjustCredits } from '../galacticeconomy.js';

/** PROVISIONAL. */
export const UNREST = { sides: ['EMPIRE', 'REBELALLIANCE', 'CRIMINALUNDERWORLD'], from: 20, share: 0.9, behind: 0.75 };
const key = x => String(x || '').toUpperCase();

/** The share of its income a faction loses now, and the players it goes to. */
function owed(g, faction, { sides, from, share, behind } = UNREST) {
  const s = key(faction),
    nothing = { part: 0, to: [] };
  if (!sides.includes(s)) return nothing;
  const worlds = new Map();
  for (const p of g.planets)
    if (!p.destroyed && !p.warPlaceholder && !p.background) worlds.set(key(p.owner), (worlds.get(key(p.owner)) || 0) + 1);
  const n = worlds.get(s) || 0;
  if (n <= from) return nothing;
  // one with no world left is out of the war
  const to = g.players.filter(p => key(p.faction) !== s && sides.includes(key(p.faction)) && worlds.get(key(p.faction)) < behind * n);
  return to.length ? { part: (share * (n - from)) / n, to } : nothing;
}
export const unrestShare = (g, faction) => owed(g, faction).part;

/** Moves the money for one round of income payments ([{ owner, amount }]). Returns [{ from, to, amount }]. */
export function unrest(g, payments, rules = UNREST) {
  const moved = [];
  for (const s of rules.sides) {
    const payer = g.players.find(p => key(p.faction) === s);
    if (!payer) continue;
    const paid = (payments || []).reduce((n, pay) => n + (key(pay.owner) === s && pay.amount > 0 ? pay.amount : 0), 0),
      { part, to } = owed(g, s, rules);
    for (const p of to) {
      const before = p.credits,
        due = (paid * part) / to.length;
      adjustCredits(g, p.faction, due);
      const amount = Math.min(due, p.credits - before); // one whose treasury is full takes nothing
      if (!(amount > 0)) continue;
      adjustCredits(g, payer.faction, -amount);
      moved.push({ from: s, to: key(p.faction), amount });
    }
  }
  return moved;
}
