// Galactic War fork (GPL-3.0-or-later): the Underworld's kill bounty (decision 94).
//
// The Underworld earns a share of the build cost of every enemy ship or structure it destroys in
// a galactic battle (autoresolved or held as a conflict zone). Battles played out tactically pay
// through the tactical battle instead, so the story host reports those deaths unpaid and nothing
// is paid twice (galacticstory.js combatDeath).
import { db } from '../../gamedata.js';
import { adjustCredits } from '../galacticeconomy.js';

export const WAR_BOUNTY = { CRIMINALUNDERWORLD: 0.1 };

const key = x => String(x || '').toUpperCase();
const allied = (a, b) =>
  key(a) === key(b) ||
  !!db
    .faction(a)
    ?.list('Allies')
    .some(n => key(n) === key(b));

export function applyWarBounty(g, shares = WAR_BOUNTY) {
  g.warBountyPaid ||= {};
  g.onCombatDeath = (record, planet, owner, killer) => {
    const share = shares[key(killer)];
    if (!share || !record || allied(owner, killer)) return 0;
    const n = Math.round((record.carries || record.type)?.num('Build_Cost_Credits', 0) * share) || 0;
    if (n <= 0) return 0;
    adjustCredits(g, killer, n);
    g.warBountyPaid[killer] = (g.warBountyPaid[killer] || 0) + n;
    return n;
  };
}
