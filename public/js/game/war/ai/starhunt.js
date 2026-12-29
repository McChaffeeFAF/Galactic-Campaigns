// Galactic War fork (GPL-3.0-or-later): the answer to a Death Star that has fired (DESIGN.md §6 decision 229).
//
// Once one has destroyed a world, the Rebels hunt it, and the Underworld and the CIS do if the last world it fired on, or the one it is
// after, is theirs. A side needs a unit that can kill it (the mod's `Is_Super_Weapon_Killer`): without one autoresolve gives the
// superweapon's side the battle whatever the odds, so without one nothing is sent.
//
// Its two strongest main fleets, whatever they were doing, gather with that unit at the strongest one's base. They set out together
// for the star where it is parked, or the world it is on its way to, when their odds there are good enough, and each world it has
// destroyed makes them take worse ones. All of it flies past the worlds on the way as a Raid does (up to HUNT_REACH lanes to the star, and HUNT_JUMPS
// to gather or go home): on the
// AI's usual routes, through its own space, no hunt ever reached one. They give up when the time runs out, the unit is lost or they are
// losing; the star's own fleet may also withdraw (superweapons.js), and they follow it only from a new odds check.
// Decision 272: before that, their heroes go for the worlds it holds the same way, each side for the one nearest its capital, and stay
// until its influence is lifted.
// Decision 270: some time after the last of its mission is known, every side hunts the shroud at its home the same way, with a hero strong in the
// Force in the killer's place, and the odds they take fall with each HUNT_PATIENCE it is left alone.
// It all lives in the fleets' tasks, so it is saved with them. fighting.js leaves these fleets alone.
import { specialCombatant } from '../../galacticautoresolve.js';
import { enemy } from '../../galacticrelation.js';
import { laneSealed } from '../centerpoint.js';
import { isForceHero, SHROUD, shroudHunted } from '../shroud.js';
import { shroudBinds, shroudVeiled } from '../shroudtaint.js';
import { odds, ATTACK_ODDS, RETREAT_ODDS } from './fighting.js';

const key = x => String(x || '').toUpperCase();
/** Who hunts it, and whether only for their own worlds. */
export const STAR_HUNTERS = { REBELALLIANCE: { own: false }, CRIMINALUNDERWORLD: { own: true }, CIS: { own: true } };
const STARS = ['deathStar', 'deathStar2'];
/** PROVISIONAL. The odds needed fall by STEP with each world after the first, down to FLOOR. */
export const HUNT_STEP = 0.05;
export const HUNT_FLOOR = 0.35;
export const HUNT_FLEETS = 2;
/** The share of the fleets' power that must be together, with the killer, before they leave. */
export const HUNT_TOGETHER = 0.7;
/** Galactic seconds: to gather and wait for a chance, to be out, and between two hunts. */
export const HUNT_MUSTER = 900;
export const HUNT_OUT = 900;
export const HUNT_REST = 300;
/** Lanes: from where they gather to the star, so that only fleets near it answer; and to gather, or go home. */
export const HUNT_REACH = 6;
export const HUNT_JUMPS = 12;
/** Galactic seconds: how long the shroud is left alone for each HUNT_STEP. */
export const HUNT_PATIENCE = 300;
/** Orders a fleet keeps: an officer's call, and a refit after a beating. */
const KEEPS = ['escort', 'refit', 'starhunt'];

/** The fewest lanes from one world to another, whoever holds those between: a list of worlds, or null. */
export function lanes(g, from, to, most = HUNT_JUMPS) {
  const back = new Map([[from, -1]]);
  let row = [from];
  for (let n = 0; n < most && row.length && !back.has(to); n++) {
    const next = [];
    for (const p of row)
      for (const l of g.links[p] || []) {
        const planet = g.planets[l.to];
        if (back.has(l.to) || laneSealed(g, p, l.to) || planet.warPlaceholder || planet.restricted || planet.background) continue;
        back.set(l.to, p);
        next.push(l.to);
      }
    row = next;
  }
  if (from === to || !back.has(to)) return null;
  const path = [];
  for (let p = to; p !== from; p = back.get(p)) path.unshift(p);
  return path;
}

export const huntOdds = fired => Math.max(HUNT_FLOOR, ATTACK_ODDS - HUNT_STEP * Math.max(0, fired - 1));
const typeOf = u => u.carries || u.type;

export function createStarHunt(ai, { route = lanes, isKiller = u => specialCombatant({ original: typeOf(u) }).killer, foe = enemy } = {}) {
  const g = ai.g,
    way = (from, to) => route(g, from, to),
    near = (from, to) => from === to || !!way(from, to),
    inReach = (from, to) => from === to || route(g, from, to, HUNT_REACH)?.length <= HUNT_REACH,
    send = (side, f, to, at) => ai.moveFleet(side, f, to, at, undefined, way);
  const log = (side, event, more) => {
    ai.goalEvents?.push({ time: Math.round(ai.time), faction: side.faction, event, ...more });
    if (ai.goalEvents?.length > 200) ai.goalEvents.shift();
  };

  /** The world of the shroud's that a side goes for: the one it is on its way to, else the nearest its capital. */
  function heldWorld(side, s) {
    const now = ai.fleetsOf(side, 'main').find(f => f.task?.kind === 'starhunt' && f.task.stage === 'out')?.task.target;
    if (shroudBinds(ai, now)) return now;
    const home = g.players?.find(p => key(p.faction) === key(side.faction))?.home,
      far = p => (home === undefined ? 0 : (route(g, home, p, 40)?.length ?? 99));
    return s.worlds
      .filter(p => !s.stormed?.includes(p)) // any fleet can win those back
      .map(p => ({ p, d: far(p) }))
      .sort((a, b) => a.d - b.d || a.p - b.p)[0]?.p;
  }

  /** The shroud as prey, at a world it holds, or at its home once that lies open: its ships there are counted where the odds are. */
  function shroud(side) {
    const s = ai.shroud,
      woke = ai.centerpoint?.woke;
    if (!s?.holds || woke === undefined) return null;
    if (shroudVeiled(ai)) {
      const p = ai.time >= woke + SHROUD.lifts ? heldWorld(side, s) : undefined;
      if (p === undefined) return null;
      const since = ai.time - woke - SHROUD.lifts;
      return { shroud: true, fired: 1 + Math.floor(since / HUNT_PATIENCE), power: ai.fightTools.attackers(p, side.faction), p };
    }
    const known = shroudHunted(ai);
    if (ai.time < known) return null;
    return {
      shroud: true,
      fired: 1 + Math.floor(Math.max(0, ai.time - known) / HUNT_PATIENCE),
      power: ai.fightTools.attackers(s.home, side.faction),
      p: s.home
    };
  }
  /** What a side hunts: a Death Star first. */
  const quarry = side => prey(side) || shroud(side);
  const kills = (star, u) => (star.shroud ? isForceHero(typeOf(u)) : isKiller(u));

  /** The Death Star that has fired, if this side answers it: { fleet, fired, power, p } with p where to meet it, or -1. */
  function prey(side) {
    if (!STAR_HUNTERS[key(side.faction)]) return null;
    const { own } = STAR_HUNTERS[key(side.faction)];
    for (const s of ai.sides.values()) {
      if (!foe(side.faction, s.faction)) continue;
      for (const fleet of ai.fleetsOf(s, 'superweapon')) {
        if (!STARS.includes(fleet.weapon) || !fleet.armed || !fleet.fired) continue;
        const strike = fleet.task?.kind === 'strike' ? g.planets[fleet.task.target] : null;
        if (own && key(fleet.firedOwner) !== key(side.faction) && key(strike?.owner) !== key(side.faction)) continue;
        const at = ai.index(s),
          star = [...fleet.members].map(n => at.get(n)).find(w => w && typeOf(w.record).name === fleet.weaponType);
        if (!star) continue;
        return {
          fleet,
          fired: fleet.fired,
          power: ai.fightTools.fleetPower(fleet, at),
          p: strike ? strike.index : star.fleet.leg ? -1 : star.fleet.planet
        };
      }
    }
    return null;
  }

  const parked = (at, p) => new Map([...at].filter(([, w]) => !w.fleet.leg && w.fleet.planet === p));
  const powerOf = (fleets, at) => fleets.reduce((n, f) => n + ai.fightTools.fleetPower(f, at), 0);
  /** The odds at p for the group whose ships are in `mine` (a map of records), the star included even on its way there. */
  function chance(side, star, p, fleets, mine) {
    const t = ai.fightTools,
      owner = g.planets[p].owner,
      ours = key(owner) === key(side.faction);
    const theirs = Math.max(star.power, t.attackers(p, side.faction)) + (foe(side.faction, owner) ? t.stationPower(p) : 0);
    return odds(powerOf(fleets, mine) + (ours ? t.stationPower(p) : 0), theirs);
  }

  /** Out of enemy space, where the usual routes may not reach. A group in a battle can't go yet: it is asked again. */
  function goHome(side, at, f) {
    const away = new Set(
      [...f.members]
        .map(n => at.get(n)?.fleet)
        .filter(x => x && !x.leg && x.planet !== f.home && near(x.planet, f.home))
        .map(x => x.planet)
    );
    const sent = send(side, f, f.home, at);
    f.task =
      away.size > sent
        ? { kind: 'starhunt', stage: 'home', target: f.home, since: f.task.stage === 'home' ? f.task.since : ai.time }
        : null;
    if (f.task && ai.time - f.task.since > HUNT_OUT) f.task = null;
  }

  function giveUp(side, at, fleets, why) {
    for (const f of fleets) goHome(side, at, f);
    (side.cooldown ||= {}).starhunt = ai.time + HUNT_REST;
    log(side, 'starhunt-over', { target: why });
  }

  function begin(side, at, star) {
    side.cooldown ||= {};
    if (side.cooldown.starhunt > ai.time) return;
    const no = why => {
      side.cooldown.starhunt = ai.time + HUNT_REST;
      if (!star.shroud) log(side, 'starhunt-none', { target: why, fired: star.fired });
    };
    const holder = nid => [...side.fleets.values()].find(f => f.members.has(nid));
    const killers = [...at]
      .filter(
        ([nid, w]) =>
          !w.fleet.leg &&
          kills(star, w.record) &&
          !ai.game?.warZones?.at(w.fleet.planet) &&
          !KEEPS.includes(holder(nid)?.task?.kind) &&
          !['leader', 'superweapon'].includes(holder(nid)?.kind)
      )
      .sort((a, b) => a[0] - b[0]);
    if (!killers.length) return no('no killer');
    if (star.p < 0) return; // on its way somewhere: wait and see where
    const free = ai
      .fleetsOf(side, 'main')
      .filter(f => !f.guard && !KEEPS.includes(f.task?.kind) && key(g.planets[f.home].owner) === key(side.faction) && powerOf([f], at) > 0)
      .sort((a, b) => powerOf([b], at) - powerOf([a], at) || a.id - b.id);
    const close = free.filter(f => inReach(f.home, star.p));
    if (free.length && !close.length) return; // out of reach: they stay at their work until it comes nearer
    for (const lead of close) {
      const killer = killers.find(([nid]) => lead.members.has(nid)) || killers.find(([, w]) => near(w.fleet.planet, lead.home));
      if (!killer) continue;
      const fleets = [lead, ...free.filter(f => f !== lead && near(f.home, lead.home))].slice(0, HUNT_FLEETS);
      if (odds(powerOf(fleets, at), star.power) < huntOdds(star.fired)) return no('too strong');
      const [nid, w] = killer;
      if (!fleets.some(f => f.members.has(nid))) {
        holder(nid)?.members.delete(nid);
        lead.members.add(nid);
      }
      for (const f of fleets) {
        f.task = { kind: 'starhunt', stage: 'muster', target: lead.home, base: lead.home, killer: nid, since: ai.time, from: f.home };
        send(side, f, lead.home, at);
      }
      side.starhunts = (side.starhunts || 0) + 1;
      return log(side, 'starhunt', {
        target: g.planets[lead.home].name,
        killer: typeOf(w.record).name,
        fleets: fleets.length,
        fired: star.fired
      });
    }
    no(free.length ? 'killer cut off' : 'no fleet');
  }

  function go(side, at, star, fleets) {
    const { stage, killer, base, since } = fleets[0].task,
      k = at.get(killer);
    if (!star) return giveUp(side, at, fleets, 'no star');
    if (!k) return giveUp(side, at, fleets, 'killer lost');
    if (!kills(star, k.record)) return giveUp(side, at, fleets, 'another prey');
    const late = ai.time - since > (stage === 'muster' ? HUNT_MUSTER : HUNT_OUT);
    if (k.fleet.leg) return late && stage === 'muster' ? giveUp(side, at, fleets, 'too late') : undefined;
    const pos = k.fleet.planet,
      here = parked(at, pos);
    if (ai.game?.warZones?.at(pos)) return; // in a battle: it stands until that is over
    if (late) return giveUp(side, at, fleets, 'too late');
    const { p } = star;
    if (stage === 'out' && p === pos) {
      if (chance(side, star, pos, fleets, here) < RETREAT_ODDS) giveUp(side, at, fleets, 'losing');
      return;
    }
    if (stage === 'muster') {
      // stragglers and the killer to the meeting place
      for (const f of fleets) send(side, f, base, at);
      if (pos !== base || powerOf(fleets, here) < HUNT_TOGETHER * powerOf(fleets, at)) return;
    }
    if (p < 0 || p === pos || !inReach(pos, p)) return; // no way to it yet
    const c = chance(side, star, p, fleets, here);
    if (c < huntOdds(star.fired)) return;
    let sent = 0;
    for (const f of fleets) sent += send(side, f, p, here);
    if (!sent) return;
    // a chase from one world to the next is the same hunt: its time runs on
    for (const f of fleets) Object.assign(f.task, { stage: 'out', target: p, since: stage === 'out' && !star.shroud ? since : ai.time });
    log(side, 'starhunt-out', { planet: g.planets[p].name, odds: +c.toFixed(2), killer: typeOf(k.record).name });
  }

  return function starhunt({ side, at }) {
    if (!ai.fightTools) return;
    const all = ai.fleetsOf(side, 'main').filter(f => f.task?.kind === 'starhunt'),
      fleets = all.filter(f => f.task.stage !== 'home'),
      star = quarry(side);
    for (const f of all) if (f.task.stage === 'home') goHome(side, at, f);
    if (fleets.length) go(side, at, star, fleets);
    else if (star) begin(side, at, star);
  };
}
