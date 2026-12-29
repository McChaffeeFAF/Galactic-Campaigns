// Galactic War fork (GPL-3.0-or-later): what a side sees on the galaxy map besides what the engine's fog gives it: its officer's skills
// (officersight.js), and for the Rebels the enemy fleets near Ahsoka Tano, "Fulcrum" (decision 439).
//
// Worked out from the galaxy alone, so a page of a hosted war sees the same from its own copy as the host does.
import { FULCRUM, isHeroShip } from './heroshipdata.js';
import { officerSight, within } from './officersight.js';
import { VIS } from '../galacticfog.js';

const key = x => String(x || '').toUpperCase();
const SIDE = 'REBELALLIANCE';

/** Where she is: her world, or the one she left while she flies; -1 when she isn't on the map. */
export function fulcrumAt(g) {
  for (const f of g.fleets)
    if (key(f.owner) === SIDE && f.units.some(u => !u.dead && isHeroShip((u.carries || u.type)?.name, 'ahsoka')))
      return f.leg ? f.leg.a : f.planet;
  return -1;
}

/** { masks: planet -> VIS bits, moving: the planets whose fleets under way are seen } for a side, or null. */
export function warSight(g, viewer) {
  const officer = officerSight(g, viewer);
  if (key(viewer) !== SIDE || !g.links) return officer;
  const at = fulcrumAt(g);
  if (at < 0) return officer;
  // (visibleTransit asks for each fleet in turn: worked out again only when something has changed)
  const had = g.warFulcrum;
  if (had && had.at === at && had.officer === officer && had.links === g.links) return had.sight;
  const masks = new Map(officer?.masks),
    moving = new Set(officer?.moving);
  for (const p of within(g, at, FULCRUM.jumps)) {
    masks.set(p, (masks.get(p) || 0) | VIS.FLEET_CONTENTS);
    moving.add(p);
  }
  const sight = { masks, moving };
  // (not enumerable, so no save carries it)
  Object.defineProperty(g, 'warFulcrum', {
    value: { at, officer, links: g.links, sight },
    configurable: true,
    enumerable: false,
    writable: true
  });
  return sight;
}
