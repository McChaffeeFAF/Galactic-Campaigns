// Galactic War fork (GPL-3.0-or-later): the Raider tree (docs/galactic-war/SKILLS.md).
//
// Galaxy map: Raid (past one enemy world to the one behind it), Bounty Hunters and Saboteurs; officergalaxy.js lists the first two
// with the officer's other abilities. Battle: Raider King's reinforcements, and how big each side is (Slippery, Underdog, Hard
// target), which officertactics.js reads on every hit. The battle side draws from the sim's own random numbers.
import { commanderStates, controlsOf } from './commanders.js';
import { db } from '../../gamedata.js';
import { orderMove } from '../fleets.js';
import { enemy } from '../galacticrelation.js';
import { scheduleHeroRespawn } from '../galacticherorespawn.js';
import { simRandom } from '../simrandom.js';
import { isHeroType } from './factions.js';
import { heroOf, isLeaderShip } from './heroshipdata.js';
import { isMega, isMegaHull, isSuperweapon } from './ai/megaships.js';
import { catalogue, nextRandom } from './ai/spending.js';
import { arrivalPlanet } from './eraheroes.js';
import { within } from './officersight.js';
import { laneSealed } from './centerpoint.js';

const key = x => String(x || '').toUpperCase();
const typeOf = u => u.carries || u.type;
const popOf = t => t.num('Population_Value', 0);

/** PROVISIONAL numbers. */
export const RAID = { every: 600 };
export const BOUNTY = {
  cost: 10000,
  every: 900,
  jumps: 2,
  chance: 0.6,
  guarded: 0.4, // at their capital, or with a large fleet:
  large: 100, // population
  away: 600, // out of the war
  safe: 1800 // after a failure
};
export const SABOTAGE = { seconds: 300, jumps: 1 };
export const KING = { every: 300, share: 0.15, behind: 1500 };

/** Vader, Luke Skywalker, Rogue Squadron and Boba Fett: never for bounty hunters, as faction leaders. */
const MAJOR = new Set(['BLACK_SQUADRON', 'BLACK_SQUADRON_WAR_ANAKIN', 'LUKE_SKYWALKER_X_WING', 'ROGUE_SQUADRON', 'BOBA_FETT_SLAVE_I']);
const isMinorHero = t =>
  isHeroType(t) && !MAJOR.has(key(t.name)) && !isLeaderShip(t.name) && !isMega(t) && !isMegaHull(t) && !isSuperweapon(t);

// ---- Raid -------------------------------------------------------------------------------------------------------------

/** The worlds a raid can strike from planet `at`: [{ target, past }], each behind one enemy world and not beside `at` itself. */
export function raidTargets(g, faction, at) {
  const out = new Map(),
    foe = p => p && !p.destroyed && !p.background && !p.warPlaceholder && p.owner && enemy(faction, p.owner);
  if (!(at >= 0)) return [];
  const next = new Set((g.links[at] || []).map(l => l.to));
  for (const past of next)
    if (foe(g.planets[past]) && !laneSealed(g, at, past))
      for (const { to } of g.links[past] || [])
        if (to !== at && !laneSealed(g, past, to) && !next.has(to) && !out.has(to) && foe(g.planets[to])) out.set(to, { target: to, past });
  return [...out.values()];
}

/** Sends the officer's fleet on a raid. The fleet carries { past, from }: fleets.js lets it by, fleetretreat.js sends it back. */
export function startRaid(c, target) {
  const f = c.fleet(),
    r = raidTargets(c.g, c.faction, f?.leg ? -1 : f?.planet).find(o => o.target === target);
  if (!r) return false;
  const from = f.planet;
  if (!orderMove(c.g, f, target, null, null, { human: true, free: true, path: [r.past, target] })) return false;
  f.warRaid = { past: r.past, from };
  return true;
}

/** Where a beaten raid goes: back past the world it skipped to where it came from, if that is still its side's; else null. */
export function raidHome(g, fleet) {
  const from = g.planets[fleet.warRaid?.from];
  return from && !from.destroyed && from.index !== g.warSealed && from.index !== fleet.planet && key(from.owner) === key(fleet.owner)
    ? from
    : null;
}

// ---- Bounty Hunters ----------------------------------------------------------------------------------------------------

/** The heroes they could go for: [{ target: the record's id, name, planet, chance, block }]. */
export function bounties(c) {
  const { g } = c,
    f = c.fleet(),
    at = f ? (f.leg ? f.leg.a : f.planet) : -1,
    out = [];
  if (at < 0) return out;
  const reach = within(g, at, BOUNTY.jumps);
  for (const e of g.fleets) {
    if (e.leg || !reach.has(e.planet) || !enemy(c.faction, e.owner) || c.game.warZones?.at(e.planet)) continue;
    const home = arrivalPlanet(g, e.owner),
      guard = g.fleets
        .filter(o => o.planet === e.planet && !o.leg && key(o.owner) === key(e.owner))
        .reduce((n, o) => n + o.units.reduce((m, u) => m + (u.dead ? 0 : popOf(typeOf(u))), 0), 0);
    for (const u of e.units) {
      const t = typeOf(u);
      if (u.dead || !Number.isInteger(u.nid) || !isMinorHero(t)) continue;
      const safe = (c.state.safe?.[heroOf(t.name)?.hero || t.name] || 0) - g.time;
      out.push({
        target: u.nid,
        name: db.t?.(t.str('Text_ID')) || t.name,
        planet: e.planet,
        chance: home?.index === e.planet || guard - popOf(t) >= BOUNTY.large ? BOUNTY.guarded : BOUNTY.chance,
        block: safe > 0 ? `Warned, safe for ${Math.ceil(safe / 60)} minutes` : null
      });
    }
  }
  return out;
}

/** Hires them. Returns what happened, to show; null when it can't be done. */
export function hunt(c, nid) {
  const { g } = c,
    b = bounties(c).find(o => o.target === nid && !o.block);
  if (!b || c.state.credits < BOUNTY.cost) return null;
  c.state.credits -= BOUNTY.cost;
  const f = g.fleets.find(q => q.units.some(u => u.nid === nid)),
    u = f.units.find(q => q.nid === nid),
    t = typeOf(u),
    ai = c.game.ai;
  if (nextRandom((ai.random ||= { seed: 0x9e3779b9 })) >= b.chance) {
    c.state.safe = { ...(c.state.safe || {}), [heroOf(t.name)?.hero || t.name]: g.time + BOUNTY.safe };
    return `The bounty hunters failed. ${b.name} is on guard now.`;
  }
  // (they come back by the engine's own clock, nearest to the planet that holds the entry: their capital)
  const home = arrivalPlanet(g, f.owner) || g.planets[f.planet];
  scheduleHeroRespawn(c.game, u, home, f.owner, c.faction, BOUNTY.away, true);
  if (!home.killedHeroes?.some(e => key(e.type) === key(t.name) && key(e.owner) === key(f.owner))) {
    c.state.credits += BOUNTY.cost; // (one the engine wouldn't bring back is left alone)
    return null;
  }
  f.units = f.units.filter(q => q !== u);
  g.fleets = g.fleets.filter(q => q.units.length);
  if (c.game.story) c.game.story.objectCache = null;
  ai.invalidate?.();
  return `${b.name} is out of the war for ${BOUNTY.away / 60} minutes.`;
}

// ---- Saboteurs ---------------------------------------------------------------------------------------------------------

/** After a win at an enemy world: the enemy's shipyards there and next to it build slower for a while. */
export function sabotage(g, s, planet, share) {
  s.sabotage = { until: g.time + SABOTAGE.seconds, share, planets: [...within(g, planet.index, SABOTAGE.jumps)] };
}
/** How fast an owner's orders at a planet go on (galacticproduction.js). */
export function sabotagePace(g, p, owner) {
  let pace = 1;
  for (const s of commanderStates(g)) {
    const b = s.sabotage;
    if (b && g.time < b.until && b.planets.includes(p.index) && enemy(s.faction, owner)) pace = Math.min(pace, 1 - b.share);
  }
  return pace;
}

// ---- the battle --------------------------------------------------------------------------------------------------------

/** Raider King's data for the battle set-up: the size of a group, and the faction's ships it is drawn from. */
export function kingForces(faction, tech, fleetPop, buildable = null) {
  const pop = Math.max(1, Math.round(fleetPop * KING.share));
  const fit = catalogue(faction)
      .map(c => c.type)
      .filter(t => popOf(t) <= pop && t.num('Tech_Level', 0) <= tech && !isMega(t) && !isMegaHull(t) && !isSuperweapon(t)),
    // what one of its worlds could build now; a faction with no yard left still has old ships to send
    now = buildable ? fit.filter(buildable) : fit;
  return { pop, types: (now.length ? now : fit).map(t => t.name) };
}

/** How many times as big the enemy's force is as the officer's side, by population, the waiting ships included. */
export function battleOdds(w, team) {
  let ours = 0,
    theirs = 0;
  const add = (p, n) => {
    if (!p || p.id < 0) return;
    if (p.team === team) ours += n;
    else theirs += n;
  };
  for (const u of w.units) if (!u.dead && !u.squad && !u.isStation && u.isMobile) add(u.player, popOf(u.type));
  for (const q of w.squads || []) if (!q.dead && !q.carrier) add(q.player, popOf(q.type));
  for (const p of w.players) for (const t of p.reinforcements || []) add(p, popOf(t));
  return ours > 0 ? theirs / ours : 1;
}

/**
 * Raider King: every five minutes a random group arrives behind the flagship, for the AI beside the officer when there is one. They
 * take no room from the side's population, and as they have no place in the galaxy's fleets they are gone when the battle ends.
 * `place(w, u, x, y, heading)` finds a clear spot (officertactics.js).
 */
export function kingTick(w, wc, place) {
  const s = wc.ship,
    { king } = wc;
  if (!wc.skills?.king || !king?.types?.length || !s || s.hyper || w.retreatState?.player?.id === wc.pid) return;
  if (w.time - (wc.startAt ?? w.time) < KING.every * ((wc.kingCalls || 0) + 1)) return;
  wc.kingCalls = (wc.kingCalls || 0) + 1;
  const p = w.players.find(q => q.id === controlsOf(w).find(c => Object.values(c.seats).includes(wc.pid))?.ai) || s.player,
    types = king.types.map(n => db.type(n)).filter(Boolean);
  let room = king.pop,
    n = 0;
  while (room > 0 && n < 12) {
    const fit = types.filter(t => popOf(t) <= room);
    if (!fit.length) break;
    const t = fit[Math.floor(simRandom() * fit.length)],
      at = place(
        w,
        { player: p, type: t },
        s.x - Math.cos(s.heading) * KING.behind + (n % 3) * 500 - 500,
        s.y - Math.sin(s.heading) * KING.behind + Math.floor(n / 3) * 500,
        s.heading
      );
    n++;
    room -= popOf(t);
    const e = at && w.spawn(t, p, at.x, at.y, s.heading, { hyperspace: true });
    if (!e) continue;
    e.pop = 0;
    e.warExtra = true;
  }
  if (w.viewer === s.player) w.fx.floatText?.(s.x, s.y, s.z + (s.height || 0), 'Reinforcements are arriving');
}
