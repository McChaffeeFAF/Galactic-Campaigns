// Galactic War fork (GPL-3.0-or-later): the Sith's Mass Shadow Generator (DESIGN.md §6 decision 252).
//
// The weapon of Malachor V, carried by an Interdictor. From era 2 (decision 258) the Sith set aside a share of their income for one and build
// it at Malachor V, nowhere else. It travels with a main fleet. Parked one lane from a large enemy fleet it leaves that fleet
// and deploys: everyone is told where it is aimed, and a minute later most ordinary ships there are crushed and the space
// station with them. The planet stays. The generator is spent, and the next can't be deployed for a while.
//
// Three ways out: leave within the minute, destroy the carrier before it fires, or take Malachor V.
//
// All state is the side's own (`side.shadow`, saved by warai.js), as the ship itself is gone after the shot.
import { db } from '../../../gamedata.js';
import { aiTypeBlocked, productionCost, queueAIProduction } from '../../galacticproduction.js';
import { fiscalCycleSeconds, playerIncome } from '../../galacticeconomy.js';
import { enemy } from '../../galacticrelation.js';
import { nextRandom } from './spending.js';
import { SHADOW } from '../heroshipdata.js';
import { crushable, crush } from './galaxygun.js';

const key = x => String(x || '').toUpperCase();
const typeOf = u => u.carries || u.type;

/** PROVISIONAL, all of it. The share of the side's income set aside for one: never all of it, they are a small side. */
export const SHADOW_SAVING = 0.5;
/** Galactic seconds from the announcement to the shot. */
export const SHADOW_WARNING = 60;
/** From one shot to the next deployment. */
export const SHADOW_EVERY = 1200;
/** The least population of ordinary ships worth one: about its own price in ships. */
export const SHADOW_LEAST = 150;
/** The share of the ordinary ships' population it crushes, and the station levels (all of them). */
export const SHADOW_SHARE = 0.75;
export const SHADOW_LEVELS = 5;
/** How long it waits for a battle at either end to finish before it packs up, and before it tries again. */
export const SHADOW_PATIENCE = 180;
/** Never worth it: they attack no one. */
const LEFT_ALONE = ['PIRATES', 'INDEPENDENTS', 'NEUTRAL'];

/** The worlds one lane from `from` worth a shot, best first: [{ p, pop, owners }]. */
export function shadowTargets(g, from, faction, { foe = enemy, busy = () => false, least = SHADOW_LEAST } = {}) {
  const out = [];
  for (const p of new Set((g.links[from] || []).map(l => l.to))) {
    if (g.planets[p].warPlaceholder || busy(p)) continue;
    const owners = [...new Set(g.fleets.filter(f => f.planet === p && !f.leg).map(f => f.owner))].filter(
      o => foe(faction, o) && !LEFT_ALONE.includes(key(o))
    );
    const pop = owners.reduce((n, o) => n + crushable(g, p, o), 0);
    if (pop >= least) out.push({ p, pop, owners });
  }
  return out.sort((a, b) => b.pop - a.pop || a.p - b.p);
}

export function createMassShadow(
  ai,
  {
    type = n => db.type(n),
    typeBlocked = aiTypeBlocked,
    queue = queueAIProduction,
    cost: priceOf = productionCost,
    income = playerIncome,
    cycle = fiscalCycleSeconds,
    foe = enemy,
    land = crush
  } = {}
) {
  const g = ai.g,
    others = ai.superweaponReserve,
    mine = side => key(side.faction) === SHADOW.side,
    log = (side, e) => ai.goalEvents.push({ time: Math.round(ai.time), faction: side.faction, weapon: SHADOW.type, ...e }),
    busy = p => !!ai.game?.warZones?.at(p),
    random = () => nextRandom((ai.random ||= { seed: 0x9e3779b9 }));

  /** The carrier, wherever it is: { u, f } or null. */
  const carrier = side => {
    for (const f of g.fleets)
      if (key(f.owner) === key(side.faction)) for (const u of f.units) if (!u.dead && typeOf(u).name === SHADOW.type) return { u, f };
    return null;
  };
  const ordered = side =>
    g.planets.some(p =>
      Object.values(p.production || {}).some(l => l.some(j => j.type.name === SHADOW.type && key(j.owner) === key(side.faction)))
    );
  /** The main fleet it travels with: not the one that stays at the capital (decision 251). */
  const mainOf = side => {
    const mains = ai.fleetsOf(side, 'main');
    return mains.find(f => !f.guard) || mains[0] || null;
  };

  /** What must stay saved this turn: as superweaponReserve, which it extends. */
  ai.superweaponReserve = (side, player, q, owned, research, at) => {
    if (!mine(side)) return others?.(side, player, q, owned, research, at) || 0;
    const s = (side.shadow ||= {}),
      passed = Math.max(0, ai.time - (s.counted ?? ai.time));
    s.counted = ai.time;
    const t = type(SHADOW.type),
      site = g.planets.find(p => key(p.name) === key(SHADOW.site));
    if (!t || !site || site.destroyed || key(site.owner) !== key(side.faction) || typeBlocked(g, side.faction, t)) {
      s.saved = 0;
      side.saving = null;
      return 0;
    }
    if (carrier(side) || ordered(side)) return 0;
    const cost = priceOf(g, site.index, side.faction, t);
    if (side.saving?.id !== 'massShadow') {
      side.saving = { id: 'massShadow', since: ai.time, site: site.name };
      log(side, { event: 'superweapon-saving', site: site.name, cost });
    }
    s.saved = Math.min(
      cost,
      Math.max(0, player.credits),
      (s.saved || 0) + (SHADOW_SAVING * passed * Math.max(0, income(g, side.faction))) / cycle()
    );
    const budget = () => player.credits - q.unpaid - research;
    // the site is readied from the fleets' share; what is put by stays put by
    const blocked = ai.prepareSite(side, q, site, t, () => budget() - s.saved);
    side.saving.blocked = blocked || null;
    if (blocked || s.saved < cost || budget() < cost) return s.saved;
    const job = queue(g, site.index, side.faction, t);
    if (!job) return s.saved;
    const fleet = mainOf(side);
    if (fleet) job.warFleet = fleet.id;
    q.unpaid += job.cost;
    log(side, { event: 'superweapon-queued', site: site.name, saved: Math.round(ai.time - side.saving.since) });
    side.saving = null;
    s.saved = 0;
    return 0;
  };

  const holderOf = (side, nid) => [...side.fleets.values()].find(f => f.members.has(nid)) || null;
  const deployed = side => ai.fleetsOf(side, 'superweapon').find(f => f.weapon === 'massShadow') || null;
  /** Back with a main fleet; spending.js brings it to that fleet's base. */
  function rejoin(side, nid) {
    const main = mainOf(side),
      now = holderOf(side, nid);
    if (!main || now === main) return;
    now?.members.delete(nid);
    main.members.add(nid);
  }
  function packUp(side, s, nid, why) {
    const aim = s.aim;
    s.aim = null;
    s.next = Math.max(s.next || 0, ai.time + SHADOW_PATIENCE);
    if (nid !== undefined) rejoin(side, nid);
    const own = deployed(side);
    if (own) side.fleets.delete(own.id);
    log(side, { event: 'superweapon-foiled', planet: g.planets[aim.p].name, why });
    ai.game?.warMassShadow?.('foiled', g.planets[aim.p]);
  }

  return function massShadow({ side }) {
    if (!mine(side)) return;
    const s = (side.shadow ||= {}),
      ship = carrier(side);
    if (!ship) {
      if (s.aim) packUp(side, s, undefined, 'lost');
      if (s.built) {
        s.built = false;
        log(side, { event: 'superweapon-lost' });
      }
      return;
    }
    const { u, f } = ship,
      nid = u.nid,
      pos = f.leg ? -1 : f.planet;
    if (!s.built) {
      s.built = true;
      log(side, { event: 'superweapon-built', planet: g.planets[pos]?.name });
      if (g.planets[pos]) ai.game?.warMassShadow?.('built', g.planets[pos]);
    }
    if (!s.aim) {
      const holder = holderOf(side, nid);
      if (!['main', 'superweapon'].includes(holder?.kind)) rejoin(side, nid);
      if (pos < 0 || busy(pos) || ai.time < (s.next || 0)) return;
      const best = shadowTargets(g, pos, side.faction, { foe, busy })[0];
      if (!best) return;
      // it stays in this orbit while the fleet it came with goes about its own orders
      holderOf(side, nid)?.members.delete(nid);
      const own = ai.newFleet(side, 'superweapon', pos, {
        weapon: 'massShadow',
        weaponType: SHADOW.type,
        cap: typeOf(u).num('Population_Value', 0),
        split: null
      });
      own.members.add(nid);
      s.aim = { p: best.p, from: pos, at: ai.time + SHADOW_WARNING };
      log(side, { event: 'superweapon-aim', kind: 'fleet', planet: g.planets[best.p].name, from: g.planets[pos].name, pop: best.pop });
      ai.game?.warMassShadow?.('aim', g.planets[best.p], { from: g.planets[pos], seconds: SHADOW_WARNING });
      return;
    }
    const { p, from, at: due } = s.aim;
    if (pos !== from) return packUp(side, s, nid, 'moved');
    if (ai.time < due) return;
    // a battle at either end is fought out first
    if (busy(pos) || busy(p)) {
      if (ai.time > due + SHADOW_PATIENCE) packUp(side, s, nid, 'battle');
      return;
    }
    u.dead = true; // spent
    f.units = f.units.filter(x => x !== u);
    g.fleets = g.fleets.filter(x => x.units.length);
    const own = deployed(side);
    if (own) side.fleets.delete(own.id);
    s.aim = null;
    s.built = false;
    s.next = ai.time + SHADOW_EVERY;
    const planet = g.planets[p],
      there = [...new Set(g.fleets.filter(x => x.planet === p && !x.leg).map(x => x.owner))].filter(o => foe(side.faction, o)),
      out = land(ai.game, g, p, there, random, {
        by: side.faction,
        share: SHADOW_SHARE,
        levels: foe(side.faction, planet.stationOwner || planet.owner) ? SHADOW_LEVELS : 0
      });
    log(side, {
      event: out.ships || out.levels ? 'superweapon-hit' : 'superweapon-missed',
      planet: planet.name,
      owner: planet.owner,
      ...out
    });
    ai.game?.warMassShadow?.('fired', planet, out);
  };
}
