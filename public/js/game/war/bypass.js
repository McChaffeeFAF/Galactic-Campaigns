// Galactic War fork (GPL-3.0-or-later): past enemy worlds (DESIGN.md §4.1, decisions 32, 108, 235 and 471).
//
// The Rebels, the CIS and the Underworld are scattered over the galaxy, so their fleets can fly past enemy worlds to one of their own
// when no free route leads there. They never stop on the way, and never attack this way. The Rebels and the CIS pass for nothing; the
// Underworld pays a share of what its ships cost to build for every guarded world it passes. The Empire has to break through.
//
// fleets.js orderMove asks for the route when there is no other, for players and the Global AI alike. The fleet carries the
// worlds it may pass (`warRaid.past`, as a raid does), without a world to go back to: a beaten one retreats like any fleet.
import { commanderStates } from './commanders.js';
import { db } from '../../gamedata.js';
import { findPath } from '../fleets.js';
import { hostilePlace } from '../airoute.js';
import { adjustCredits } from '../galacticeconomy.js';
import { isWarGalaxy } from './wargalaxy.js';

/** Who may pass, and the share of its build cost a ship pays for each guarded world. The Underworld's is PROVISIONAL. */
export const BYPASS = { REBELALLIANCE: 0, CIS: 0, CRIMINALUNDERWORLD: 0.05 };
/** A guarded world weighs more than any detour, so a route passes as few as it can. */
const GUARDED = 1e7;

const key = x => String(x || '').toUpperCase();

export const mayBypass = (g, faction) => isWarGalaxy(g) && key(faction) in BYPASS;

/** One of the side's own worlds, the only kind it can fly past others to. */
export const bypassTarget = (g, faction, p) => {
  const planet = g.planets[p];
  return !!planet && !planet.destroyed && !planet.warPlaceholder && !planet.restricted && key(planet.owner) === key(faction);
};

/**
 * The route past enemy worlds to one of the side's own: { path, toll }, or null. `known` leaves out worlds a player hasn't found.
 * Ask only when no free route leads there.
 */
export function bypassRoute(g, fleet, to, { from = fleet.planet, known = null, rates = BYPASS, guarded = null } = {}) {
  if (!mayBypass(g, fleet.owner) || from < 0 || from === to || !bypassTarget(g, fleet.owner, to)) return null;
  const memo = new Map(),
    held =
      guarded ||
      (p => {
        if (!memo.has(p.index)) memo.set(p.index, hostilePlace(g, p, fleet.owner));
        return memo.get(p.index);
      });
  const path = findPath(g, from, to, null, (planet, last) => {
    if (planet.background || planet.warPlaceholder || planet.restricted || (known && !known(planet))) return null;
    return !last && held(planet) ? GUARDED : 0;
  });
  if (!path?.length) return null;
  return { path, ...costOf(g, fleet, path, held, rates) };
}

function costOf(g, fleet, path, held, rates) {
  const passed = path.slice(0, -1).filter(p => held(g.planets[p])).length,
    worth = fleet.units.reduce((n, u) => n + (u.dead ? 0 : (u.carries || u.type).num('Build_Cost_Credits', 0)), 0);
  return { passed, toll: Math.round(worth * (rates[key(fleet.owner)] || 0) * passed) };
}

/**
 * The same for a route that was chosen already: a player's order in a network game carries it, as each machine knows other worlds
 * and has to fly the same way (galacticnet.js). Null when it no longer leads there.
 */
export function passAlong(g, fleet, to, path, { rates = BYPASS } = {}) {
  if (!mayBypass(g, fleet.owner) || !bypassTarget(g, fleet.owner, to)) return null;
  if (path.some(p => g.planets[p].background || g.planets[p].warPlaceholder || g.planets[p].restricted)) return null;
  return { path: path.slice(), ...costOf(g, fleet, path, p => hostilePlace(g, p, fleet.owner), rates) };
}

/** What a player knows of the map (humanroute.js has the same rule). */
export const knownTo = g => {
  const seen = g.visibility?.planets;
  return seen ? p => !!seen[p.index]?.discovered : null;
};

/** Who pays for a fleet: the player whose ships are in it, from their own credits, else its faction. */
export function purse(g, fleet) {
  for (const own of commanderStates(g)) if (own.nids?.length && fleet.units.some(u => own.nids.includes(u.nid))) return own;
  return g.players.find(p => key(p.faction) === key(fleet.owner));
}

/**
 * A fleet on its way past enemy worlds whose destination was lost meanwhile: at the world it passes now (`at`), on to the nearest
 * of its side's own instead, for nothing more. fleets.js stepFleets asks at every hop. False when there is no other world.
 */
export function bypassAnew(g, fleet, at) {
  if (!fleet.warRaid || fleet.warRaid.from !== undefined || !mayBypass(g, fleet.owner) || bypassTarget(g, fleet.owner, fleet.dest))
    return false;
  for (const p of stepsFrom(g, at).keys()) {
    const path = p === at ? null : bypassRoute(g, fleet, p, { from: at })?.path;
    if (!path) continue;
    fleet.path = path;
    fleet.dest = p;
    fleet.warRaid = { past: path.slice(0, -1), home: fleet.warRaid.home };
    delete fleet.destinationSlot;
    return true;
  }
  return false;
}

/** Pays the toll, or returns false. It goes to nobody: bribes, forged papers and smugglers' fees. */
export function payToll(g, fleet, { toll, passed }) {
  const mine = purse(g, fleet),
    player = g.players.find(p => key(p.faction) === key(fleet.owner));
  if (!player || !(mine?.credits >= toll)) return false;
  if (toll > 0) mine === player ? adjustCredits(g, player.faction, -toll) : (mine.credits -= toll);
  const sum = ((g.warBypass ||= {})[player.faction] ||= { times: 0, ships: 0, worlds: 0, paid: 0 });
  sum.times++;
  sum.ships += fleet.units.length;
  sum.worlds += passed;
  sum.paid += toll;
  return true;
}

/** The worlds of the side's own that a player's fleet reaches this way, for the map (humanroute.js). */
export function addBypassReach(g, fleet, reach) {
  if (!mayBypass(g, fleet.owner)) return reach;
  const known = knownTo(g);
  for (const p of stepsFrom(g, fleet.planet, known).keys()) if (bypassTarget(g, fleet.owner, p)) reach.add(p);
  return reach;
}

/** Lanes from a world to every other, whoever holds those between. */
export function stepsFrom(g, from, known = null) {
  const d = new Map([[from, 0]]);
  for (const p of d.keys())
    for (const l of g.links[p] || []) {
      const planet = g.planets[l.to];
      if (!d.has(l.to) && !planet.warPlaceholder && !planet.restricted && !planet.background && (!known || known(planet)))
        d.set(l.to, d.get(p) + 1);
    }
  return d;
}
