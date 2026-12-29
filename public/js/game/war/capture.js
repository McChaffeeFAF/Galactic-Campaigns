// Galactic War fork (GPL-3.0-or-later): taking a planet from space (§4.4, Q-CAPTURE).
//
// The engine changes a planet's owner only through a ground invasion, and the war has no ground
// forces. In the war a planet is taken by **winning the space battle and destroying the enemy's
// station**: once a hostile side holds the orbit alone (no ships of the owner or its allies, no
// station of theirs, no battle waiting there), the planet is theirs. The capture goes through the
// engine's own steps, as its raid does for an undefended planet: the station and the defenders'
// ground forces and buildings go, control changes, and the story hears of it.
//
// Decision 443: a world that nobody fought for is claimed first. Its taker must hold the orbit alone for CLAIM_HOLD seconds; the claim
// is planet.warClaim ({ by, since }), which rides in the galaxy's snapshot, so every page and save has it (sandboxzones.js draws it).
// It is lost as soon as the taker leaves or anyone comes to fight for the world. One won in a battle changes hands at once, as before.
import { db } from '../../gamedata.js';
import { applyInvasionResult } from '../invasion.js';
import { allied, enemy, hidden } from '../galacticrelation.js';
import { shroudBinds } from './shroudtaint.js';

/** How often the orbit of every planet is looked at, in galactic seconds. */
export const CAPTURE_CHECK_SECONDS = 2;
/** How long a world nobody fought for has to be held before it is the taker's. */
export const CLAIM_HOLD = 60;
/** A battle this short a time ago was fought for the world. */
export const FOUGHT_SECONDS = 20;

const key = x => String(x || '').toUpperCase();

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
  // (who has a claim going keeps it when an ally comes)
  const taker = sides.find(s => key(s) === key(planet.warClaim?.by)) || sides[0];
  if (here.every(f => f.units.every(u => u.dead || u.nid === g.warRaider)) && g.warRaider !== undefined) return null; // it raids, and holds nothing (malevolence.js)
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

/** The seconds until a claim is through, or null when the world isn't being claimed. */
export const claimLeft = (g, planet) => (planet?.warClaim ? Math.max(0, planet.warClaim.since + CLAIM_HOLD - (g.time || 0)) : null);

/** Whether `taker` may have the world now: it was fought for, or has been held long enough. Else its claim begins or goes on. */
function claimed(g, planet, taker) {
  const now = g.time || 0,
    ago = at => now - (at ?? -Infinity) <= FOUGHT_SECONDS;
  // (the mod's Hostile side has no players to answer: its worlds fall as they did)
  if (key(taker) === 'HOSTILE' || ago(planet.lastSpaceConflict) || ago(planet.warFought)) return true;
  if (key(planet.warClaim?.by) !== key(taker)) planet.warClaim = { by: taker, since: now };
  return claimLeft(g, planet) <= 0;
}

/** Runs the capture check every CAPTURE_CHECK_SECONDS. Returns the planets taken this call. */
export function stepCapture(game, zones = null) {
  const g = game.galaxy;
  if ((g.time || 0) < (g.warNextCapture || 0)) return 0;
  g.warNextCapture = (g.time || 0) + CAPTURE_CHECK_SECONDS;
  let n = 0;
  // (a zone alone is no battle: it closes again when one side leaves without a shot)
  for (const z of zones?.zones.values() || [])
    if ((z.running || z.players?.length) && g.planets[z.p]) g.planets[z.p].warFought = g.time || 0;
  const parked = new Set(g.fleets.filter(f => !f.leg && f.planet >= 0).map(f => f.planet));
  for (const planet of g.planets) if (planet.warClaim && !parked.has(planet.index)) delete planet.warClaim;
  for (const p of parked) {
    if (shroudBinds(game.ai, p)) {
      delete g.planets[p]?.warClaim;
      continue; // decision 272: a hero must lift that first
    }
    const taker = captor(g, p, zones),
      planet = g.planets[p];
    if (taker && !claimed(g, planet, taker)) continue;
    delete planet?.warClaim;
    if (taker && capture(game, p, taker)) n++;
  }
  return n;
}
