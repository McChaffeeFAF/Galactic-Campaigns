// Galactic War fork (GPL-3.0-or-later): what the shroud does to the war, and how it is beaten (DESIGN.md §6 decision 270).
//
// It is a side with no player: nobody runs it, builds for it or is paid by its worlds, like the Independent Forces. It has no
// ships of its own. Everything it fights with is somebody's:
//   - some minutes after it wakes the world at its home goes dark, and then others, one lane at a time. It takes the most weakly held
//     world beside its own, and the ordinary ships and the station there turn, and defend that world for it. The ships of
//     heroes and players, mega ships and superweapons get away (devour.js beyondReach), and so do all of a side it cannot feel. What keeps it from a world is in
//     shroud.js. A capital, or a side's last world, never goes dark: shroudstorm.js has its ships attack those;
//     While its home is veiled (shroudtaint.js) computer sides' ships that come there turn too;
//   - at its home the wrecks of long lost ships gather, more of them the longer it is left alone.
// Its worlds, and its home, can only be taken once its influence is lifted (shroudtaint.js). A world taken from it is free. When its home is taken by a side with a hero strong in the Force there, it is gone for good:
// the worlds it still holds wake, and go back to those they were taken from with their ships. Without such a hero it only draws
// back: the worlds wake just the same, and it begins again from nothing.
//
// Deterministic, and no rolls. All state is in `ai.shroud`, saved by warai.js, in galactic seconds.
import { commanded } from './commanders.js';
import { db } from '../../gamedata.js';
import { adjustCredits } from '../galacticeconomy.js';
import { changeController } from '../galacticpolitics.js';
import { placeStartingForce } from '../galaxy.js';
import { laneSealed } from './centerpoint.js';
import { beyondReach } from './devour.js';
import { WAR_INDEPENDENTS } from './factions.js';
import { independentShips } from './independents.js';
import { isForceHero, reachFor, shroudBlind, shroudStrength, shroudWard, takeWorld, wakeShroud } from './shroud.js';
import { seats, stormStep, stormed, whose } from './shroudstorm.js';
import { drawVeil, openVeil, shroudVeiled, taintStep } from './shroudtaint.js';

const key = x => String(x || '').toUpperCase();
const typeOf = u => u.carries || u.type;
const popOf = u => typeOf(u).num?.('Population_Value', 0) || 0;

/** The mod's own faction that is everyone's enemy and nobody's side. Nothing else on the galaxy map uses it. */
export const LOST = 'Hostile';

/** PROVISIONAL. Galactic seconds and population; a pair runs from when it is weakest to its full strength. */
export const SHROUD_WAR = {
  home: 300, // from its waking, or its return, to when its home goes dark
  rest: 150, // between two worlds
  reach: [300, 150], // how long it takes to reach the next one
  worlds: [3, 12], // the most it holds beside its home
  guard: [120, 400], // the ships at its home
  gathers: 90 // one of those comes this often
};
const W = SHROUD_WAR;
const between = ([a, b], ai) => a + (b - a) * shroudStrength(ai);
const isLost = p => key(p?.owner) === key(LOST);
const parked = (g, p) => g.fleets.filter(f => !f.leg && f.planet === p);
const news = (ai, what, planet, detail) => ai.game?.warShroud?.(what, planet, detail);
const log = (ai, event, planet, more) =>
  ai.goalEvents?.push({ time: Math.round(ai.time), faction: LOST, event: 'shroud-' + event, planet: planet?.name, ...more });

/** Whether a ship is beyond it: heroes', players', mega ships and superweapons. */
export const getsAway = (ai, u) => beyondReach(null, { type: typeOf(u) }) || commanded(ai.game, u);

// ---- taking a world ----------------------------------------------------------------------------------------------------

/** The ordinary ships at a world, by population: what would turn. */
export const wouldTurn = (ai, p) =>
  parked(ai.g, p).reduce(
    (n, f) => n + (shroudBlind(f.owner) ? [] : f.units).reduce((m, u) => m + (u.dead || getsAway(ai, u) ? 0 : popOf(u)), 0),
    0
  );

/** The next world: beside one of its own, free to take, and the most weakly held. Null when there is none. */
export function nextWorld(ai) {
  const g = ai.g,
    s = ai.shroud,
    capitals = seats(g);
  let best = null;
  for (const from of [s.home, ...s.worlds])
    for (const { to } of g.links[from] || []) {
      const p = g.planets[to];
      if (!p || isLost(p) || p.destroyed || p.warPlaceholder || p.restricted || p.background) continue;
      if (shroudBlind(p.owner)) continue;
      if (to === s.home || capitals.has(to) || laneSealed(g, from, to) || shroudWard(ai, to)) continue;
      const holds = wouldTurn(ai, to) + 40 * (p.station ? p.spaceLevel || 0 : 0);
      if (!best || holds < best.holds || (holds === best.holds && to < best.to)) best = { to, holds };
    }
  return best?.to ?? null;
}

/** Everything of `from`'s at a world, or of everyone's, becomes `to`'s. Ships that get away are left as they are. */
export function turn(ai, p, to, from = null) {
  const g = ai.g,
    planet = g.planets[p],
    theirs = o => !from || key(o) === key(from),
    turned = [];
  for (const f of parked(g, p)) {
    if (!theirs(f.owner) || key(f.owner) === key(to)) continue;
    const go = f.units.filter(u => !u.dead && (from || !(shroudBlind(f.owner) || getsAway(ai, u))));
    f.units = f.units.filter(u => !go.includes(u));
    for (const u of go) {
      if (u.owner) u.owner = to;
      delete u.raiding;
      turned.push(u);
    }
  }
  g.fleets = g.fleets.filter(f => f.units.length);
  if (turned.length) g.fleets.push({ owner: to, units: turned, planet: p, pos: null, path: [], dest: -1, leg: null, slot: 0 });
  if (planet.station && theirs(planet.stationOwner || planet.owner)) planet.stationOwner = to;
  for (const list of ['garrison', 'groundStructures', 'orbitalStructures'])
    for (const u of planet[list] || []) if (theirs(u.owner)) u.owner = to;
  return turned.length;
}

export function changeHands(ai, p, to) {
  const planet = ai.g.planets[p],
    former = planet.owner;
  changeController(planet, to, ai.g);
  ai.game?.story?.planetCaptured?.(planet, former);
  ai.captured?.(planet, former, to);
}

/** A world goes dark. */
export function fall(ai, p) {
  const g = ai.g,
    s = ai.shroud,
    planet = g.planets[p],
    former = planet.owner;
  // what was being built there ends, and what was paid for it is given back (commander.js does so for a player's own orders)
  for (const list of Object.values(planet.production || {}))
    for (let i = list.length - 1; i >= 0; i--) {
      const q = list[i];
      if (q.commander) continue;
      if (q.paid) adjustCredits(g, q.owner, q.paid, true);
      list.splice(i, 1);
    }
  const ships = turn(ai, p, LOST);
  for (const owner of new Set(parked(g, p).map(f => f.owner))) if (key(owner) !== key(LOST)) ai.game?.battles?.retreat?.(p, owner);
  (s.from ||= {})[p] = former;
  if (p === s.home) {
    s.holds = s.fought = true;
    // the first of the lost ships are there at once
    for (let more = 60; more > 0 && gather(ai, { atOnce: W.guard[0] }); more--);
  } else {
    takeWorld(ai, p);
    (s.taint ||= {})[p] = 1;
  }
  s.next = ai.time + W.rest;
  changeHands(ai, p, LOST);
  log(ai, 'took', planet, { from: former, ships });
  news(ai, 'fell', planet, { from: former, ships });
}

/** The worlds it still holds wake: each goes back, with what is there, to the side it was taken from, if that is still in the war. */
function wakeWorlds(ai) {
  const g = ai.g,
    born = new Set(ai.shroud.born);
  // the lost ships that gathered beside a capital were never anybody's: gone before the worlds are given back
  if (born.size) {
    for (const f of g.fleets) if (key(f.owner) === key(LOST)) for (const u of f.units) if (born.has(u.nid)) u.dead = true;
    for (const f of g.fleets) if (f.units.some(u => born.has(u.nid))) f.units = f.units.filter(u => !u.dead);
    g.fleets = g.fleets.filter(f => f.units.length);
  }
  for (const planet of g.planets) {
    if (!isLost(planet)) continue;
    const was = ai.shroud.from?.[planet.index],
      still = was && (!db.faction(was)?.bool('Is_Playable') || g.players.some(p => key(p.faction) === key(was))),
      to = still ? was : WAR_INDEPENDENTS;
    turn(ai, planet.index, to, LOST);
    changeHands(ai, planet.index, to);
  }
  // the lost ships, and any still on their way somewhere, are gone
  for (const f of g.fleets) if (key(f.owner) === key(LOST)) for (const u of f.units) u.dead = true;
  g.fleets = g.fleets.filter(f => key(f.owner) !== key(LOST));
  if (ai.game?.story) ai.game.story.objectCache = null;
  ai.invalidate?.();
}

// ---- its home ----------------------------------------------------------------------------------------------------------

/** One more of the lost ships comes to its home, while there is room for it. Which one goes by their number: the same in every copy of the war. */
export function gather(ai, { ships = null, place = placeStartingForce, atOnce = 0 } = {}) {
  const g = ai.g,
    s = ai.shroud;
  if (!atOnce && ai.time < (s.guard ?? 0)) return null; // called every step: nothing is looked up before this
  ships ||= independentShips();
  if (!ships.length) return null;
  s.guard = ai.time + W.gathers;
  const room =
      (atOnce || between(W.guard, ai)) -
      parked(g, s.home).reduce((n, f) => n + (key(f.owner) === key(LOST) ? f.units.reduce((m, u) => m + popOf(u), 0) : 0), 0),
    fit = ships.filter(t => popOf({ type: t }) <= room);
  if (!fit.length) return null;
  s.gathered = (s.gathered || 0) + 1;
  const type = fit[(s.gathered * 7) % fit.length];
  place(g.planets[s.home], LOST, type, g.fleets);
  return type;
}

/**
 * While its home is veiled, ships that come there turn as those there did: fleets that were on their way as it went dark. Not where a player's own ships are, or a battle a player is in or that is being fought.
 */
export function swallow(ai) {
  const g = ai.g,
    s = ai.shroud;
  if (!shroudVeiled(ai)) return 0;
  const zone = ai.game?.warZones?.at?.(s.home),
    here = parked(g, s.home).filter(f => key(f.owner) !== key(LOST));
  if (!here.length || zone?.running || zone?.players?.length || here.some(f => f.units.some(u => commanded(ai.game, u)))) return 0;
  const ships = turn(ai, s.home, LOST);
  for (const owner of new Set(here.map(f => f.owner))) ai.game?.battles?.retreat?.(s.home, owner);
  if (ships) log(ai, 'swallowed', g.planets[s.home], { from: here[0].owner, ships });
  ai.invalidate?.();
  return ships;
}

const heroAt = (ai, p, side) =>
  ai.g.fleets.some(f => !f.leg && f.planet === p && key(f.owner) === key(side) && f.units.some(u => !u.dead && isForceHero(typeOf(u))));

/** Its home was taken from it: gone for good, or only driven back. */
function beatenAt(ai, home) {
  const s = ai.shroud,
    by = home.owner,
    forGood = home.destroyed || heroAt(ai, s.home, by);
  if (!forGood && !s.holds) return false; // driven back already, and still weak
  wakeWorlds(ai);
  log(ai, forGood ? 'beaten' : 'driven-back', home, { by });
  if (forGood) {
    ai.shroud = undefined;
    (ai.centerpoint ||= { battles: 0, next: 0 }).beaten = { at: ai.time, by };
  } else {
    wakeShroud(ai);
    ai.shroud.fought = true;
  }
  news(ai, forGood ? 'beaten' : 'back', home, { by });
  return true;
}

/** Each step, after shroudStep. */
export function shroudWarStep(ai) {
  step(ai);
  drawVeil(ai);
}
function step(ai) {
  const s = ai.shroud;
  if (!s) return;
  const g = ai.g,
    home = g.planets[s.home],
    battle = p => !!ai.game?.warZones?.at?.(p) || ai.game?.battle?.p === p || ai.game?.pendingBattle?.battle?.p === p;
  if (home.destroyed || (s.fought && !isLost(home))) {
    if (beatenAt(ai, home)) return;
  }
  // worlds taken from it, and any its ships took on the way
  const had = s.worlds.length,
    open = () => openVeil(ai) && news(ai, 'open', home);
  taintStep(ai, { lost: LOST, battle, tell: (what, p, by) => (log(ai, what, g.planets[p], { by }), news(ai, what, g.planets[p], { by })) });
  const now = g.planets.filter(p => isLost(p) && !p.destroyed && p.index !== s.home).map(p => p.index);
  for (const p of s.worlds)
    if (!now.includes(p))
      log(ai, 'lost', g.planets[p], { by: g.planets[p].owner }), news(ai, 'freed', g.planets[p], { by: g.planets[p].owner });
  stormed(ai, now, p => (log(ai, 'stormed', g.planets[p], { from: s.from?.[p] }), news(ai, 'stormed', g.planets[p])));
  s.worlds = now;
  if (!s.holds) {
    if (ai.time >= (s.woke ?? s.since) + W.home && !battle(s.home)) fall(ai, s.home);
    return;
  }
  gather(ai);
  if (had && !now.length) open();
  whose(ai, LOST);
  if (!shroudVeiled(ai)) {
    // it stays open while anybody is there
    if (s.open - ai.time < 30 && (battle(s.home) || parked(g, s.home).some(f => key(f.owner) !== key(LOST)))) s.open = ai.time + 30;
    s.next = s.open + W.rest;
    s.lay = true;
    return;
  }
  if (s.lay) {
    s.lay = false;
    news(ai, 'closed', home);
  }
  if (ai.game?.battle?.p !== s.home) swallow(ai);
  stormStep(ai, {
    lost: LOST,
    battle,
    place: placeStartingForce,
    tell: (what, p, more) => (log(ai, what, g.planets[p], more), news(ai, what, g.planets[p]))
  });
  if (s.aim) {
    const p = g.planets[s.aim.p];
    // (it may have become a capital, or its side's last world, since it was chosen)
    if (isLost(p) || p.destroyed || seats(g).has(p.index)) s.aim = null;
    else if (s.aim.held && !now.length)
      open(); // kept from the only world it could take
    else if (ai.time >= s.aim.until && !s.aim.held && !battle(s.aim.p)) fall(ai, s.aim.p);
    return;
  }
  if (ai.time < (s.next ?? 0) || s.worlds.length >= Math.floor(between(W.worlds, ai))) return;
  const p = nextWorld(ai);
  if (p === null && !now.length) open();
  else if (p === null) s.next = ai.time + W.rest;
  else reachFor(ai, p, between(W.reach, ai));
}
