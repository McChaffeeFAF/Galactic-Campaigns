// Galactic War fork (GPL-3.0-or-later): the Rebels' superweapon hunter, a unique Viscount (DESIGN.md §6 decision 201).
//
// It destroys no worlds. Once the Star Forge stands the Rebels save for it as the Empire saves for a Death Star
// (starforge.js calls `ai.hunterReserve`), and build it there and nowhere else. There is one in a whole war (the engine's
// lifetime limit, typeoverlay.js): lost, it is gone for good.
//
// It leads a war fleet of its own (kind 'superweapon', so its escort is refilled as a Death Star's is) from the Star
// Forge. It goes for the worlds where enemy superweapons and mega ships are parked, superweapons first, and for a world of
// its own side a Death Star is on its way to (`warDoomed`), when its fleet has a superweapon strike's odds there. Between
// hunts it goes home for a new escort. It withdraws like any fleet when it is losing.
import { db } from '../../../gamedata.js';
import { aiTypeBlocked, productionCost, queueAIProduction } from '../../galacticproduction.js';
import { enemy, hidden } from '../../galacticrelation.js';
import { STATUS } from '../../airoute.js';
import { HUNTER } from '../heroshipdata.js';
import { ownReach } from './spending.js';
import { odds, RETREAT_ODDS, STRIKE_ODDS } from './fighting.js';
import { isMega } from './megaships.js';

const key = x => String(x || '').toUpperCase();
/** Escort population beside the ship itself. PROVISIONAL: a Death Star's. */
export const HUNTER_ESCORT = 150;
/** It sets out with half its escort, or after this long (galactic seconds). */
export const HUNTER_WAIT = 600;
/** A hunt given up when it isn't over by then. */
export const HUNT_PATIENCE = 1200;

const typeOf = u => u.carries || u.type;
/** What a ship is worth to the hunter: superweapons and Eclipses 3, mega ships 1, anything else 0. */
export const preyWorth = t =>
  !t ? 0 : t.categories().has('SUPER') || /^(Galaxy_Gun|Death_Star)|Eclipse/i.test(t.name) ? 3 : isMega(t) ? 1 : 0;

/** The worlds with something to hunt: planet index -> worth. A world of `faction`'s that a Death Star is coming for: 4. */
export function preyWorlds(g, faction, { foe = enemy, unseen = hidden } = {}) {
  const out = new Map();
  const add = (p, n) => n > (out.get(p) || 0) && out.set(p, n);
  for (const f of g.fleets) {
    if (f.leg || !(f.planet >= 0) || !foe(faction, f.owner) || unseen(f)) continue;
    for (const u of f.units) if (!u.dead) add(f.planet, preyWorth(typeOf(u)));
  }
  for (const p of g.planets) if (p.warDoomed && key(p.owner) === key(faction) && foe(faction, p.warDoomed)) add(p.index, 4);
  return out;
}

export function createHunter(
  ai,
  {
    type = n => db.type(n),
    typeBlocked = aiTypeBlocked,
    queue = queueAIProduction,
    cost: priceOf = productionCost,
    reach = ownReach,
    worlds = preyWorlds
  } = {}
) {
  const g = ai.g;
  const log = (side, e) => ai.goalEvents.push({ time: Math.round(ai.time), faction: side.faction, ...e });
  const huntersOf = side => ai.fleetsOf(side, 'superweapon').filter(f => f.weapon === 'hunter');
  const coming = (side, t) =>
    g.planets.some(p => Object.values(p.production || {}).some(l => l.some(q => q.type === t && key(q.owner) === key(side.faction))));

  /** What must stay saved for it this turn, with the Star Forge standing at p. */
  ai.hunterReserve = (side, player, q, p, research) => {
    const t = type(HUNTER.type);
    if (!t || key(side.faction) !== HUNTER.side || huntersOf(side).length || typeBlocked(g, side.faction, t)) {
      if (side.saving?.id === 'hunter') side.saving = null;
      return 0;
    }
    const cost = priceOf(g, p, side.faction, t),
      budget = () => player.credits - q.unpaid - research,
      blocked = ai.prepareSite(side, q, p, t, budget);
    if (side.saving?.id !== 'hunter') {
      side.saving = { id: 'hunter', since: ai.time, site: p.name };
      log(side, { event: 'superweapon-saving', weapon: t.name, site: p.name, cost });
    }
    side.saving.blocked = blocked || null;
    if (blocked || cost > budget()) return cost;
    const job = queue(g, p.index, side.faction, t);
    if (!job) return cost;
    const fleet = ai.newFleet(side, 'superweapon', p.index, {
      weapon: 'hunter',
      weaponType: t.name,
      cap: HUNTER_ESCORT + t.num('Population_Value', 0),
      split: ai.fleetsOf(side, 'main')[0]?.split
    });
    job.warFleet = fleet.id;
    q.unpaid += job.cost;
    log(side, { event: 'superweapon-queued', weapon: t.name, site: p.name, saved: Math.round(ai.time - side.saving.since) });
    side.saving = null;
    return 0;
  };

  /** What it would fight at p. */
  const foes = (side, p) => {
    const t = ai.fightTools;
    return key(g.planets[p].owner) === key(side.faction) ? t.attackers(p, side.faction) : t.defence(p, side.faction);
  };
  /** The nearest world of its side with a station and no enemies. */
  function shelter(side, from) {
    let best = null;
    const dist = reach(g, side.faction, from);
    for (const [p, d] of dist) {
      const planet = g.planets[p];
      if (p === from || key(planet.owner) !== key(side.faction) || !(planet.spaceLevel > 0) || ai.fightTools.attackers(p, side.faction) > 0)
        continue;
      if (best === null || d < dist.get(best)) best = p;
    }
    return best;
  }

  function hunt(side, fleet, ship, at) {
    if (ship.fleet.leg) return;
    const pos = ship.fleet.planet,
      t = ai.fightTools,
      mine = t.fleetPower(fleet, at),
      here = t.attackers(pos, side.faction) + (enemy(side.faction, g.planets[pos].owner) ? t.stationPower(pos) : 0);
    if (key(g.planets[fleet.home]?.owner) !== key(side.faction)) fleet.home = shelter(side, pos) ?? pos;
    if (here > 0 && odds(mine, here) < RETREAT_ODDS && fleet.task?.kind !== 'retreat') {
      const back = shelter(side, pos);
      if (back !== null && ai.moveFleet(side, fleet, back, at)) {
        fleet.home = back;
        fleet.task = { kind: 'retreat', target: back, since: ai.time };
        log(side, { event: 'superweapon-retreat', weapon: fleet.weaponType, from: g.planets[pos].name, to: g.planets[back].name });
        return;
      }
    }
    const prey = worlds(g, side.faction);
    if (fleet.task) {
      const { kind, target, since } = fleet.task,
        late = ai.time - since > HUNT_PATIENCE;
      if (
        kind === 'retreat'
          ? pos !== target && !late
          : prey.has(target) && !late && (pos === target || ai.moveFleet(side, fleet, target, at, STATUS.ENEMY_UNDEFENDED))
      )
        return;
      fleet.task = null; // home, or the hunt is over: spending.js brings it back to its base
      if (kind === 'retreat') return;
    }
    // ready: half the escort with it, or it has waited long enough
    fleet.readySince ??= ai.time;
    let escort = 0;
    for (const nid of fleet.members) {
      const w = at.get(nid);
      if (w && w !== ship && !w.fleet.leg && w.fleet.planet === pos) escort += typeOf(w.record).num('Population_Value', 0);
    }
    if (escort < HUNTER_ESCORT / 2 && ai.time - fleet.readySince < HUNTER_WAIT) return;
    const dist = reach(g, side.faction, pos);
    const best = [...prey]
      .filter(([p]) => dist.has(p) && !g.planets[p].warPlaceholder && odds(mine, foes(side, p)) >= STRIKE_ODDS)
      .sort((a, b) => b[1] - a[1] || dist.get(a[0]) - dist.get(b[0]) || a[0] - b[0])[0];
    if (!best) return;
    const [p] = best;
    if (p !== pos && !ai.moveFleet(side, fleet, p, at, STATUS.ENEMY_UNDEFENDED)) return;
    fleet.task = { kind: 'hunt', target: p, since: ai.time, from: pos };
    fleet.readySince = null;
    log(side, { event: 'hunt', weapon: fleet.weaponType, planet: g.planets[p].name, worth: best[1], hops: dist.get(p) });
  }

  return function hunter({ side, at }) {
    if (key(side.faction) !== HUNTER.side || !ai.fightTools) return;
    for (const fleet of huntersOf(side)) {
      const ship = [...fleet.members].map(n => at.get(n)).find(w => w && typeOf(w.record).name === fleet.weaponType);
      if (!ship) {
        if (coming(side, type(fleet.weaponType)) || fleet.pendingRecords?.length) continue;
        // lost for good, or its order never went through: the escort stays where it is, unclaimed
        side.fleets.delete(fleet.id);
        if (fleet.armed) {
          log(side, { event: 'superweapon-lost', weapon: fleet.weaponType });
          ai.game?.warHunter?.(null);
        }
        continue;
      }
      if (!fleet.armed) {
        fleet.armed = true;
        const planet = g.planets[ship.fleet.planet];
        log(side, { event: 'superweapon-built', weapon: fleet.weaponType, planet: planet?.name });
        ai.game?.warHunter?.(planet);
      }
      hunt(side, fleet, ship, at);
    }
  };
}
