// Galactic War fork (GPL-3.0-or-later): the Star Forge, the Rebels' answer to the Death Star (DESIGN.md §6 decision 198),
// and the CIS's once it has found it (470, cismissions.js).
//
// It is a factory, not a weapon that fires: it stays at Lehon, and while it stands every ship built there costs half and
// is ready in a fraction of the time (the mod's own values, which its orbital marker brings with it). From era 4 the
// Rebels steer for Lehon (goals.js), ready its station, save for the Star Forge as the Empire saves for the Death Star
// (superweapons.js), and once it stands place their ship orders there before anywhere else (spending.js).
import { db } from '../../../gamedata.js';
import { aiProductionBlock, aiTypeBlocked, productionCost, queueAIProduction } from '../../galacticproduction.js';
import { isHunter } from '../heroshipdata.js';
import { holdForge } from './cismissions.js';

const key = x => String(x || '').toUpperCase();
export const FORGE = {
  planet: 'Lehon_GC',
  sides: { REBELALLIANCE: 'R_Starforge', CIS: 'CIS_Starforge' }, // who saves for it; the others can still build one
  orders: 12, // ship orders a turn for its owner (ORDERS_PER_THINK, spending.js)
  // the ships it speeds up need these beside it
  yards: { REBELALLIANCE: ['GC_Shipyard1_RA', 'GC_Shipyard2_RA'], CIS: ['GC_Shipyard_CIS'] },
  queue: 16 // orders it takes at once (a yard takes QUEUE_DEPTH, spending.js)
};

/** The era each can build it from. The CIS: once it has found it, and holding Lehon finds it. PROVISIONAL */
export const FORGE_TECH = { REBELALLIANCE: 4, CIS: 3 };

const isForge = t => /^[A-Z]+_STARFORGE$/.test(key(t?.name));
/** Whether p has a working Star Forge of `owner`'s. */
export const hasForge = (p, owner) =>
  key(p?.name) === key(FORGE.planet) &&
  key(p.owner) === key(owner) &&
  !p.destroyed &&
  (p.orbitalStructures || []).some(u => !u.dead && isForge(u.type));

/** False for a ship the Star Forge at p does nothing for: it would hold up the ones it does. True anywhere else. */
export const forgeTakes = (g, p, owner, type) =>
  !hasForge(p, owner) || productionCost(g, p, owner, type) < type.num('Build_Cost_Credits', 0);

export function createStarForge(
  ai,
  { typeOf = n => db.type(n), typeBlocked = aiTypeBlocked, queue = queueAIProduction, blocks = aiProductionBlock } = {}
) {
  const g = ai.g,
    others = ai.superweaponReserve;
  /** What must stay saved for it this turn: as superweaponReserve, which it extends. */
  ai.superweaponReserve = (side, player, q, owned, research, at) => {
    const t = typeOf(FORGE.sides[key(side.faction)]);
    if (!t) return others?.(side, player, q, owned, research, at) || 0;
    const p = g.planets.find(x => key(x.name) === key(FORGE.planet));
    if (!p || p.destroyed || key(p.owner) !== key(side.faction) || (player.tech || 0) < FORGE_TECH[key(side.faction)]) {
      side.saving = null;
      return 0;
    }
    const log = e => ai.goalEvents.push({ time: Math.round(ai.time), faction: side.faction, ...e });
    if (hasForge(p, side.faction)) {
      if (side.saving?.id === 'starForge') side.saving = null;
      if (!side.forged) {
        side.forged = true;
        log({ event: 'star-forge', planet: p.name });
        ai.game?.warStarForge?.(p, side.faction);
        holdForge(ai); // (everybody knows of it now, the CIS too)
      }
      // the quickest first: a capital ship takes as long as a dozen frigates, and would hold them all up
      const jobs = p.production?.space;
      if (jobs?.length > 2 && jobs.every(j => j.ai)) {
        // but the hunter, which they would hold up for good
        const wait = j => (isHunter(j.type.name) ? -1 : j.total || 0);
        jobs.push(...jobs.splice(1).sort((a, b) => wait(a) - wait(b)));
      }
      // both shipyards beside it, one at a time
      const here = n => (p.orbitalStructures || []).some(u => !u.dead && key(u.type?.name) === key(n)),
        coming = Object.values(p.production || {}).some(l => l.some(j => /SHIPYARD/.test(key(j.type.name)))),
        yard = coming ? null : typeOf(FORGE.yards[key(side.faction)].find(n => typeOf(n) && !here(n)));
      if (yard && yard.num('Build_Cost_Credits', 0) <= player.credits - q.unpaid - research && !blocks(g, p.index, side.faction, yard)) {
        const job = queue(g, p.index, side.faction, yard);
        if (job) q.unpaid += job.cost;
      }
      return ai.hunterReserve?.(side, player, q, p, research) || 0; // then the superweapon hunter (hunter.js)
    }
    side.forged = false;
    if (typeBlocked(g, side.faction, t) || Object.values(p.production || {}).some(l => l.some(j => isForge(j.type)))) return 0;
    const cost = t.num('Build_Cost_Credits', 0),
      budget = () => player.credits - q.unpaid - research,
      blocked = ai.prepareSite(side, q, p, t, budget);
    if (side.saving?.id !== 'starForge') {
      side.saving = { id: 'starForge', since: ai.time, site: p.name };
      log({ event: 'superweapon-saving', weapon: t.name, site: p.name, cost });
    }
    side.saving.blocked = blocked || null;
    if (!blocked && cost <= budget()) {
      const job = queue(g, p.index, side.faction, t);
      if (job) {
        q.unpaid += job.cost;
        log({ event: 'superweapon-queued', weapon: t.name, site: p.name, saved: Math.round(ai.time - side.saving.since) });
        side.saving = null;
        return 0;
      }
    }
    return cost;
  };
}
