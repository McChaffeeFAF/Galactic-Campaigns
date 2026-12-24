// Galactic War fork (GPL-3.0-or-later): taking a planet from space (§4.4, Q-CAPTURE).
//
// The engine changes a planet's owner only through a ground invasion, and the war has no ground
// forces. In the war a planet is taken by **winning the space battle and destroying the enemy's
// station**: once a hostile side holds the orbit alone (no ships of the owner or its allies, no
// station of theirs, no battle waiting there), the planet is theirs. The capture goes through the
// engine's own steps, as its raid does for an undefended planet: the station and the defenders'
// ground forces and buildings go, control changes, and the story hears of it.
import { db } from '../../gamedata.js';
import { applyInvasionResult } from '../invasion.js';
import { enemy, hidden } from '../galacticrelation.js';
import { shroudBinds } from './shroudtaint.js';

/** How often the orbit of every planet is looked at, in galactic seconds. */
export const CAPTURE_CHECK_SECONDS = 2;

const key = x => String(x || '').toUpperCase();
const allied = (a, b) =>
  key(a) === key(b) ||
  !!db
    .faction(a)
    ?.list('Allies')
    .some(n => key(n) === key(b));

/** The one hostile side holding a planet's orbit alone, or null. */
export function captor(g, p, zones = null) {
  const planet = g.planets[p];
  if (!planet || planet.warPlaceholder || planet.destroyed) return null;
  if (zones && [...zones.zones.values()].some(z => z.p === p)) return null;
  const owner = planet.owner;
  // a planet a superweapon of the side is about to destroy isn't taken first (war/ai/superweapons.js)
  const doomedBy = planet.warDoomed;
  const here = g.fleets.filter(f => f.planet === p && !f.leg && f.units.some(u => !u.dead) && !hidden(f));
  if (!here.length) return null;
  if (here.some(f => allied(f.owner, owner))) return null;
  const sides = [...new Set(here.map(f => f.owner))];
  const taker = sides[0];
  // more than one side in orbit: only if they're all on one side, and the first takes it
  if (sides.some(s => !allied(s, taker))) return null;
  if (doomedBy && allied(taker, doomedBy)) return null;
  if (!enemy(taker, owner) && !db.faction(owner)?.bool('Is_Neutral')) return null;
  if (planet.station && (planet.spaceLevel || 0) > 0 && !allied(planet.stationOwner || owner, taker)) return null;
  return taker;
}

export function capture(game, p, taker) {
  const g = game.galaxy,
    planet = g.planets[p],
    former = planet.owner;
  game.story?.captureBaseCleanup?.(planet, taker);
  applyInvasionResult(g, { mode: 'land', planet: p, sides: [taker, former], participants: [], alive: [], winner: 'attacker' });
  if (key(planet.owner) !== key(taker)) return false;
  game.ai?.invalidate?.();
  game.story?.planetCaptured?.(planet, former);
  g.warCaptures = (g.warCaptures || 0) + 1;
  game.ai?.captured?.(planet, former, taker);
  return true;
}

/** Runs the capture check every CAPTURE_CHECK_SECONDS. Returns the planets taken this call. */
export function stepCapture(game, zones = null) {
  const g = game.galaxy;
  if ((g.time || 0) < (g.warNextCapture || 0)) return 0;
  g.warNextCapture = (g.time || 0) + CAPTURE_CHECK_SECONDS;
  let n = 0;
  const parked = new Set(g.fleets.filter(f => !f.leg && f.planet >= 0).map(f => f.planet));
  for (const p of parked) {
    if (shroudBinds(game.ai, p)) continue; // decision 272: a hero must lift that first
    const taker = captor(g, p, zones);
    if (taker && capture(game, p, taker)) n++;
  }
  return n;
}
