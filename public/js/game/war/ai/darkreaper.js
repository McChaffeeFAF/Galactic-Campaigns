// Galactic War fork (GPL-3.0-or-later): how the war's computer factions come by a Dark Reaper (DESIGN.md §6 decision 256).
//
// Whoever of the five holds Raxus from era 2 sets aside a share of its income for one, builds it there and sends it out with a
// main fleet, whose own movements then carry its aura to the front (war/reaper.js). Those who don't hold Raxus want it more.
// One superweapon at a time: while a side saves for another, what it put by for this one waits.
import { db } from '../../../gamedata.js';
import { aiTypeBlocked, productionCost, queueAIProduction } from '../../galacticproduction.js';
import { fiscalCycleSeconds, playerIncome } from '../../galacticeconomy.js';
import { REAPER } from '../heroshipdata.js';
import { isReaper } from '../reaper.js';

const key = x => String(x || '').toUpperCase();
const typeOf = u => u.carries || u.type;
const SIDES = REAPER.sides.map(key);

/** PROVISIONAL. The share of the side's income set aside for one. */
export const REAPER_SAVING = 0.4;
/** What Raxus is worth to a side that could build one there, beside its goals (goals.js goalBonus). */
export const RAXUS_BONUS = 2;

export function createDarkReaper(
  ai,
  {
    type = n => db.type(n),
    typeBlocked = aiTypeBlocked,
    queue = queueAIProduction,
    cost: priceOf = productionCost,
    income = playerIncome,
    cycle = fiscalCycleSeconds
  } = {}
) {
  const g = ai.g,
    others = ai.superweaponReserve,
    lure = ai.goalBonus,
    site = g.planets.find(p => key(p.name) === key(REAPER.site)),
    can = side => SIDES.includes(key(side.faction)),
    log = (side, e) => ai.goalEvents.push({ time: Math.round(ai.time), faction: side.faction, weapon: REAPER.type, ...e });

  const ship = side => {
    for (const f of g.fleets)
      if (key(f.owner) === key(side.faction)) for (const u of f.units) if (!u.dead && isReaper(typeOf(u))) return { u, f };
    return null;
  };
  const ordered = side =>
    g.planets.some(p => Object.values(p.production || {}).some(l => l.some(j => isReaper(j.type) && key(j.owner) === key(side.faction))));
  const mainOf = side => {
    const mains = ai.fleetsOf(side, 'main');
    return mains.find(f => !f.guard) || mains[0] || null;
  };

  ai.goalBonus = (side, p) => {
    const w = lure?.(side, p) || 0;
    if (!site || p !== site.index || !can(side) || site.destroyed || key(site.owner) === key(side.faction)) return w;
    return (g.warEra || 0) >= REAPER.era && !ship(side) ? w + RAXUS_BONUS : w;
  };

  /** What must stay saved this turn: as superweaponReserve, which it extends. */
  ai.superweaponReserve = (side, player, q, owned, research, at) => {
    const held = others?.(side, player, q, owned, research, at) || 0;
    if (!can(side)) return held;
    const s = (side.reaper ||= {}),
      passed = Math.max(0, ai.time - (s.counted ?? ai.time)),
      t = type(REAPER.type);
    s.counted = ai.time;
    if (!t || !site || site.destroyed || key(site.owner) !== key(side.faction) || typeBlocked(g, side.faction, t)) {
      s.saved = 0;
      s.since = undefined;
      return held;
    }
    if (ship(side) || ordered(side)) return held;
    if (side.saving) return held + (s.saved || 0);
    const cost = priceOf(g, site.index, side.faction, t);
    Object.assign(s, { cost, site: site.name }); // (gifts.js)
    if (s.since === undefined) {
      s.since = ai.time;
      log(side, { event: 'superweapon-saving', site: site.name, cost });
    }
    s.saved = Math.min(
      cost,
      Math.max(0, player.credits),
      (s.saved || 0) + (REAPER_SAVING * passed * Math.max(0, income(g, side.faction))) / cycle()
    );
    const budget = () => player.credits - q.unpaid - research - held,
      blocked = ai.prepareSite(side, q, site, t, () => budget() - s.saved);
    if (blocked || s.saved < cost || budget() < cost) return held + s.saved;
    const job = queue(g, site.index, side.faction, t);
    if (!job) return held + s.saved;
    const fleet = mainOf(side);
    if (fleet) job.warFleet = fleet.id;
    q.unpaid += job.cost;
    log(side, { event: 'superweapon-queued', site: site.name, saved: Math.round(ai.time - s.since) });
    s.saved = 0;
    s.since = undefined;
    return held;
  };

  return function darkReaper({ side }) {
    if (!can(side)) return;
    const s = (side.reaper ||= {}),
      now = ship(side);
    if (!now) {
      if (s.built) {
        s.built = false;
        log(side, { event: 'superweapon-lost' });
        ai.game?.warReaper?.('lost', null, side.faction);
      }
      return;
    }
    if (!s.built) {
      s.built = true;
      const p = g.planets[now.f.planet];
      log(side, { event: 'superweapon-built', planet: p?.name });
      if (p) ai.game?.warReaper?.('built', p, side.faction);
    }
    // always with a main fleet: a garrison's would never leave
    const main = mainOf(side),
      holder = [...side.fleets.values()].find(f => f.members.has(now.u.nid));
    if (main && holder?.kind !== 'main' && Number.isInteger(now.u.nid)) {
      holder?.members.delete(now.u.nid);
      main.members.add(now.u.nid);
    }
  };
}
