// Galactic War fork (GPL-3.0-or-later): what the war's events share (DESIGN.md §6 decisions 438, 450 and 451): keeping them apart, and
// ships that come from nowhere and leave the same way.
//
// The Katana Fleet (katana.js) and the Malevolence (malevolence.js) each happen once in a war at most, and never within APART of one
// another, of the Vong's arrival or of the Mandalorian Crusade. Whichever comes first makes the others wait. All of it is read from
// the events' own states: { began, over } for these two.
//
// Imports neither the events nor the Vong, so that all of them can ask it.
import { STATUS } from '../airoute.js';
import { placeStartingForce, stampIds } from '../galaxy.js';
import { ATTACK_FULL, ATTACK_ODDS } from './ai/fighting.js';
import { lanes } from './ai/starhunt.js';

const key = x => String(x || '').toUpperCase();

/** Galactic seconds between two of them. */
export const APART = 1200;

const recent = (ai, t) => t !== undefined && ai.time - t < APART;
/** Whether each event is on its way, going on, or was a short time ago. */
const NEAR = {
  // (they stay for good: only their arrival counts)
  vong: (ai, s) => (s.came === undefined ? s.due !== undefined : recent(ai, s.came)),
  crusade: (ai, s) => (s.over === undefined ? s.due !== undefined : recent(ai, s.over)),
  katana: (ai, s) => (s.over === undefined ? s.began !== undefined : recent(ai, s.over)),
  malevolence: (ai, s) => (s.over === undefined ? s.began !== undefined : recent(ai, s.over))
};
const near = (ai, id) => !!ai?.[id] && NEAR[id](ai, ai[id]);

/** Whether nothing is in the way of event `me`. */
export const eventsClear = (ai, me) => !Object.keys(NEAR).some(id => id !== me && near(ai, id));
/** The Vong and the Crusade wait for these two. */
export const eventsHold = ai => near(ai, 'katana') || near(ai, 'malevolence');

export const usable = (g, p) =>
  p && !p.destroyed && !p.warPlaceholder && !p.restricted && !p.background && p.index !== g.warSealed && p.index !== g.warVeiled;

/** Puts a ship of `owner`'s at a world; returns the records that came of it. */
export function bringShip(g, owner, planet, type) {
  const there = () => g.fleets.filter(f => f.planet === planet.index && !f.leg && key(f.owner) === key(owner)).flatMap(f => f.units),
    before = new Set(there());
  placeStartingForce(planet, owner, type, g.fleets);
  const fresh = there().filter(u => !before.has(u));
  stampIds(g);
  return fresh;
}

/** The engine is told of the ships that came to a world: the story, the map, and whoever they meet there. */
export function announceShips(ai, owner, planet) {
  const { g, game } = ai,
    here = () => g.fleets.filter(f => !f.leg && f.planet === planet.index && key(f.owner) === key(owner));
  if (game?.story) game.story.objectCache = null;
  for (const f of here()) game?.story?.fleetEntered?.(f, planet);
  game?.mergeFleets?.();
  for (const f of here()) game?.battles?.arrive?.(f, planet.index);
  ai.invalidate?.();
}

/** Whether a war fleet can leave the galaxy now: all of it parked, and not in a battle. */
export const canLeave = (ai, groups) => !groups.some(([p]) => p < 0 || ai.game?.warZones?.at(p));

/** Takes ships out of the galaxy, and out of `fleet`. */
export function removeShips(ai, gone, fleet = null) {
  const g = ai.g;
  for (const u of gone) fleet?.members.delete(u.nid);
  for (const f of g.fleets) if (f.units.some(u => gone.has(u))) f.units = f.units.filter(u => !gone.has(u));
  g.fleets = g.fleets.filter(f => f.units.length);
  if (gone.size) ai.game?.syncFleetViews?.();
}

/**
 * A computer side sends one fleet out for an event: free, or resting at a world it took, near enough by the lanes, at least as full as
 * for an attack and with its odds (`chance`). None while the side's capital is attacked, nor within `rest` seconds of the last.
 */
export function sendOne(ai, side, at, { kind, p, reach, chance, rest }) {
  const g = ai.g,
    t = ai.fightTools,
    { home } = ai.player(side.faction) || {},
    way = (from, to) => lanes(g, from, to);
  if ((side.cooldown?.[kind] || 0) > ai.time || (g.planets[home] && t.attackers(home, side.faction) > 0)) return null;
  const free = [...ai.fleetsOf(side, 'sector'), ...ai.fleetsOf(side, 'main')]
    .filter(f => (!f.task || (f.task.kind === 'hold' && !t.attackers(f.home, side.faction))) && !f.guard)
    .map(f => ({ f, d: f.home === p ? 0 : (way(f.home, p)?.length ?? 99) }))
    .filter(({ f, d }) => {
      const here = ai.locate(f, at).get(f.home) || [],
        pop = here.reduce((n, w) => n + (w.record.carries || w.record.type).num('Population_Value', 0), 0);
      return d <= reach && pop >= ATTACK_FULL * f.cap && chance(f) >= ATTACK_ODDS;
    })
    .sort((a, b) => a.d - b.d || a.f.id - b.f.id);
  for (const { f } of free) {
    if (f.home !== p && !ai.moveFleet(side, f, p, at, STATUS.ENEMY_UNDEFENDED, way)) continue;
    f.task = { kind, target: p, since: ai.time, from: f.home };
    (side.cooldown ||= {})[kind] = ai.time + rest;
    ai.goalEvents?.push({ time: Math.round(ai.time), faction: side.faction, event: kind + '-sent', target: g.planets[p].name });
    return f;
  }
  return null;
}

/** A fleet that was out for an event goes back to its base, past whoever holds the worlds between; without one it may use, to the capital. */
export function flyHome(ai, side, at, fleet) {
  const g = ai.g,
    { kind } = fleet.task,
    ours = p => key(g.planets[p]?.owner) === key(side.faction);
  if (!ours(fleet.home)) {
    const p = ai.player(side.faction)?.home;
    if (!ours(p)) return void (fleet.task = null);
    fleet.home = p;
  }
  const away = [...ai.locate(fleet, at).keys()].filter(p => p !== fleet.home);
  if (!away.length) return void (fleet.task = null);
  if (fleet.task.stage !== 'home') fleet.task = { kind, stage: 'home', target: fleet.home, since: ai.time };
  else if (ai.time - fleet.task.since > 900) return void (fleet.task = null);
  ai.moveFleet(side, fleet, fleet.home, at, STATUS.ENEMY_UNDEFENDED, (a, b) => lanes(g, a, b));
}
