// Galactic War fork (GPL-3.0-or-later): the shroud's influence (DESIGN.md §6 decision 272), after the base game's corruption.
//
// Every world it takes is under its influence, from 1 down to 0. While any is left nobody can take that world, even with its orbit
// won: a hero strong in the Force must stay there, with the shroud's ships and station gone and no battle, until it is lifted. Left
// alone again before that, it comes back.
//
// Its home is veiled: no lane leads into it (centerpoint.js laneSealed, `g.warVeiled`) while it holds any other world, or could take one.
// Once the last is free the veil is down for a time, in which it reaches for nothing. It closes again when nobody is there.
//
// Deterministic. State: `ai.shroud.taint` by world, `ai.shroud.open` (until when the veil is down), saved with it.
import { isForceHero } from './shroud.js';

const key = x => String(x || '').toUpperCase();

/** PROVISIONAL, in galactic seconds. */
export const TAINT = {
  lifted: 120, // a hero needs this long to lift all of it
  returns: 360, // and it needs this long to come back in full
  open: 1200 // how long its home lies open once the last world is free
};

/** Whether its influence keeps a world from being taken. */
export const shroudBinds = (ai, p) => ai?.shroud?.taint?.[p] > 0;
export const shroudVeiled = ai => !!ai?.shroud?.holds && !(ai.time < (ai.shroud.open ?? 0));

/** The lanes into its home follow the veil: after each step, and after a save is loaded. */
export function drawVeil(ai) {
  if (shroudVeiled(ai)) ai.g.warVeiled = ai.shroud.home;
  else delete ai.g.warVeiled;
}

/** The side whose hero can lift it at a world now: its hero is there, and nothing of the shroud's is left. */
export function lifter(ai, p, lost, battle) {
  const g = ai.g,
    planet = g.planets[p],
    here = g.fleets.filter(f => !f.leg && f.planet === p && f.units.some(u => !u.dead));
  if (battle(p) || here.some(f => key(f.owner) === key(lost))) return null;
  if (planet.station && (planet.spaceLevel || 0) > 0 && key(planet.stationOwner || planet.owner) === key(lost)) return null;
  return here.find(f => f.units.some(u => !u.dead && isForceHero(u.carries || u.type)))?.owner ?? null;
}

/** Each step: heroes lift it where they are. `tell(what, p, by)` is the news. */
export function taintStep(ai, { lost, battle, tell }) {
  const s = ai.shroud,
    passed = Math.max(0, ai.time - (s.tainted ?? ai.time));
  s.tainted = ai.time;
  s.taint ||= {};
  for (const p of s.worlds) {
    if (!(s.taint[p] > 0)) continue;
    const by = lifter(ai, p, lost, battle);
    if (!by) {
      s.taint[p] = Math.min(1, s.taint[p] + passed / TAINT.returns);
      continue;
    }
    if (s.taint[p] === 1) tell('lifting', p, by);
    s.taint[p] = Math.max(0, s.taint[p] - passed / TAINT.lifted);
    if (!s.taint[p]) tell('lifted', p, by);
  }
  for (const p of Object.keys(s.taint)) if (!s.worlds.includes(+p)) delete s.taint[p];
}

/** The last world is free, or there is none it can take: its home lies open. */
export function openVeil(ai) {
  const s = ai.shroud;
  if (!shroudVeiled(ai)) return false;
  s.open = ai.time + TAINT.open;
  s.aim = null;
  return true;
}
