// Galactic War fork (GPL-3.0-or-later): mercenary fleets a commander hires (DESIGN.md §6 decision 461).
//
// For a large sum a fleet of the Underworld's ships comes to the commander's fleet, goes wherever that goes and fights beside it, led by
// the computer. It takes none of the commander's population. When its time is up it leaves the galaxy, once it is out of battle.
//
// It is a war fleet of a kind of its own ('hired'), so nothing else gives it orders, refills it or counts it among the side's fleets
// (ai/fighting.js, ai/spending.js). It is saved with them (warai.js). Deterministic, in galactic seconds.
import { db } from '../../gamedata.js';
import { commandersOf } from './commanders.js';
import { officerPlanet } from './officergalaxy.js';
import { announceShips, bringShip, canLeave, removeShips } from './warevents.js';

const key = x => String(x || '').toUpperCase();

/** PROVISIONAL, all of it. Seconds; `most`: how many a side may have at a time. */
export const HIRE = { cost: 150000, stays: 600, every: 1200, most: 2, step: 2 };

/** What comes, by the side's tech: about 94 population. */
export const HIRED = [
  {
    tech: 1,
    ships: [
      ['Privateer_Battlecruiser_CU', 2],
      ['Recusant_Destroyer_II_CU', 1],
      ['Vengeance_Destroyer_CU', 2],
      ['Barabbula_Frigate_CU', 2],
      ['Interceptor_IV_Corvette_CU', 2]
    ]
  },
  {
    tech: 4,
    ships: [
      ['Aggressor_Destroyer_CU', 2],
      ['Privateer_Battlecruiser_CU', 1],
      ['Ordnance_Destroyer_CU', 2],
      ['Barabbula_Frigate_CU', 1],
      ['Interceptor_IV_Corvette_CU', 1]
    ]
  }
];
export const hiredShips = tech =>
  HIRED.findLast(r => r.tech <= Math.max(1, tech || 1)).ships.flatMap(([n, many]) => {
    const t = db.type(n);
    return t ? Array(many).fill(t) : [];
  });

const sideOf = c => c.game.ai?.sides?.get?.(key(c.faction));
/** How many mercenary fleets a commander's side has now. */
export const hiredCount = c => [...(sideOf(c)?.fleets.values() || [])].filter(f => f.kind === 'hired').length;

/** Why no fleet can be hired now, or null. */
export function hireBlock(c) {
  const f = c.fleet(),
    { g } = c;
  if (!f) return 'You have no fleet.';
  if (f.leg || f.planet < 0) return 'Your fleet is in transit.';
  if (key(g.planets[f.planet]?.owner) !== key(c.faction)) return 'Your fleet must be at a world of your faction.';
  if (c.game.warZones?.at(f.planet)) return 'Your fleet is in a battle.';
  if (c.hiredFleets() >= HIRE.most) return `Your side has ${HIRE.most} already.`;
  if (!(c.state.credits >= HIRE.cost)) return `Costs ${HIRE.cost.toLocaleString('en-US')} credits`;
  return null;
}

/** Pays, and brings them. False when it can't be. */
export function hire(c) {
  const { ai } = c.game,
    side = sideOf(c);
  if (hireBlock(c) || !side) return false;
  const p = c.g.planets[c.fleet().planet],
    records = hiredShips(c.player()?.tech).flatMap(t => bringShip(c.g, side.faction, p, t));
  if (!records.length) return false;
  c.state.credits -= HIRE.cost;
  const fleet = ai.newFleet(side, 'hired', p.index, { by: c.state.id ?? null, until: ai.time + HIRE.stays });
  for (const u of records) fleet.members.add(u.nid);
  fleet.cap = ai.population(fleet, ai.index(side));
  fleet.task = { kind: 'hired', target: p.index, since: ai.time };
  c.state.hired = c.g.time + HIRE.stays; // (what the panel counts down)
  announceShips(ai, side.faction, p);
  return true;
}

/** Each step (warai.js): they follow, and leave when their time is up. */
export function hiredStep(ai) {
  if (ai.time < (ai.hiredNext || 0)) return;
  ai.hiredNext = ai.time + HIRE.step;
  for (const side of ai.sides.values())
    for (const fleet of [...side.fleets.values()].filter(f => f.kind === 'hired')) {
      const at = ai.index(side),
        groups = [...ai.locate(fleet, at)],
        c = commandersOf(ai.game).find(o => (o.state.id ?? null) === fleet.by);
      if (groups.length && c && ai.time < fleet.until) {
        const to = officerPlanet(c);
        if (to >= 0 && groups.some(([p]) => p >= 0 && p !== to)) ai.moveFleet(side, fleet, to, at);
        continue;
      }
      if (!canLeave(ai, groups)) continue;
      removeShips(ai, new Set(groups.flatMap(([, list]) => list.map(w => w.record))), fleet);
      side.fleets.delete(fleet.id);
      if (c) delete c.state.hired;
    }
}
