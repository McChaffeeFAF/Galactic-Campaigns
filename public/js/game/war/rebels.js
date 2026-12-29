// Galactic War fork (GPL-3.0-or-later): Popular Discontent, the Rebels' income (decision 95).
//
// The Rebels start on poor worlds and grow on the galaxy's unrest: every income payment, they
// receive a share of what the Empire, the Underworld (Zann's Consortium) and the CIS were just paid as
// their regular planet income. The bigger the powers they fight, the more the Rebels earn. Only
// regular income counts: not the stall curve, bounties or story grants. A winning rebellion has
// no discontent to feed on: while the Rebels' own regular income matches or passes the largest of
// theirs, nothing is paid.
import { adjustCredits } from '../galacticeconomy.js';

export const POPULAR_DISCONTENT = { to: 'RebelAlliance', from: ['Empire', 'CriminalUnderworld', 'CIS'], share: 0.1 };

const key = x => String(x || '').toUpperCase();

/** Pays Popular Discontent for one round of income payments ([{ owner, amount }]). Returns it. */
export function popularDiscontent(g, payments, { to, from, share } = POPULAR_DISCONTENT) {
  if (!g.players.some(p => key(p.faction) === key(to))) return 0;
  const sources = new Set(from.map(key));
  const paid = new Map();
  for (const pay of payments || []) if (pay.amount > 0) paid.set(key(pay.owner), (paid.get(key(pay.owner)) || 0) + pay.amount);
  const largest = Math.max(0, ...[...sources].map(s => paid.get(s) || 0));
  g.warDiscontentOff = (paid.get(key(to)) || 0) >= largest;
  if (g.warDiscontentOff) return 0;
  let n = 0;
  for (const s of sources) n += (paid.get(s) || 0) * share;
  if (n <= 0) return 0;
  adjustCredits(g, to, n);
  g.warDiscontentPaid = (g.warDiscontentPaid || 0) + n;
  return n;
}
