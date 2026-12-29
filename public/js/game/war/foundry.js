// Galactic War fork (GPL-3.0-or-later): a restarted foundry of the CIS (DESIGN.md §6 decision 470): after the mission of that name
// (ai/cismissions.js) the ships ordered at one of its yards are built faster for a while. By itself, as production reads it (coop.js).
import { forceKind } from '../galaxy.js';
import { isSuperweapon } from './ai/megaships.js';

const key = x => String(x || '').toUpperCase();
/** PROVISIONAL */
export const FOUNDRY = { faster: 0.25, seconds: 600 };

/** How much faster order `q` at world `p` is built. `g.warFoundry`: { p, until } or null. */
export function foundryPace(g, q, p) {
  const f = g.warFoundry;
  if (!f || !p || p.index !== f.p || g.time >= f.until || key(q.owner) !== 'CIS' || key(p.owner) !== 'CIS') return 1;
  return ['starship', 'squadron'].includes(forceKind(q.type)) && !isSuperweapon(q.type) ? 1 + FOUNDRY.faster : 1;
}
