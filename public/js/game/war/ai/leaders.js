// Galactic War fork (GPL-3.0-or-later): the faction leaders (GLOBAL_AI_PLAN.md, slice 5).
//
// Each major faction's leader travels in a leader fleet: the leader's own ship and an escort of
// 150 population built to the faction's lean, refilled before any other fleet and never split
// from the leader (decisions 58, 59, 90). How each one fights:
// - Palpatine stays at Coruscant. When an enemy fleet parks one jump away, or attacks (is at or
//   on its way to) an Imperial world one jump away, he strikes it with any main fleet parked at
//   Coruscant if their odds are good, then returns (decision 107). With no such fleet about he takes an enemy
//   world one jump away at the same odds, with one main fleet from Coruscant, which stays to hold it (decision 365).
//   Once the second Death Star is built he and his escort travel with it instead (decision 58), and die with it
//   (war/darkempire.js).
// - Mon Mothma stays at the Rebel capital, and joins a battle within two jumps when her fleet
//   turns the odds the Rebels' way, when the Rebels' odds there are close (up to 65%), or when
//   Palpatine is in it and the odds with her reach RETREAT_ODDS (so she never joins a battle she
//   would at once withdraw from).
// - Tyber Zann is aggressive: he joins battles of the Underworld's within four jumps where the odds
//   with him are at least even, choosing among them partly at random (the AI's seeded numbers, so
//   a save replays it). When the front is further out than that, he moves up: he bases his fleet at the Underworld's own world
//   nearest a battle it can win, and comes back when the capital is attacked or the world is lost (decision 362). In a hosted war
//   he also joins a battle that is being fought already, as any ship that comes late does (decision 358).
// - General Kalani leads the CIS (decision 469) as Mon Mothma leads the Rebels: at the capital, and out to a battle within two jumps
//   that he turns or that is close. His Analysis is worth more the longer a battle lasts, which a close one does.
// - On any outing, a leader whose side's odds at the battle fall below RETREAT_ODDS goes home, as
//   other fleets retreat.
// Battles to join are the war's conflict zones (war/conflictzones.js), held on the server and in the
// browser sandbox alike (war/sandboxzones.js).
//
// A leader who dies leaves the escort as it is; when the story brings the leader back, the new
// ship rejoins the fleet.
import { allied, enemy } from '../../galacticrelation.js';
import { isHeroShip } from '../heroshipdata.js';
import { ownReach, nextRandom } from './spending.js';
import { shroudCaution, shroudRests, shroudShuns } from '../shroud.js';
import { odds, STRIKE_ODDS, DEFEND_JUMPS, RETREAT_ODDS } from './fighting.js';

const key = x => String(x || '').toUpperCase();

/** Each faction's leader (heroshipdata.js, whatever ship the era gives them), and how they fight. */
export const LEADERS = {
  EMPIRE: { hero: 'palpatine', temper: 'strike' },
  REBELALLIANCE: { hero: 'mothma', temper: 'support' },
  CRIMINALUNDERWORLD: { hero: 'zann', temper: 'aggressive' },
  CIS: { hero: 'kalani', temper: 'support' }
};
/** Population of the escort besides the leader's ship (decision 90). */
export const ESCORT_POP = 150;
/** Chance Zann takes a given battle within reach, each time the Underworld thinks. */
export const ZANN_TAKES = 0.5;
/** Zann looks for battles this many jumps out. */
export const ZANN_JUMPS = 4;
/** Zann joins only where the Underworld's odds with him are at least this. */
export const ZANN_ODDS = 0.5;
/** Mon Mothma joins a battle she would win while the Rebels' odds there without her are at most this. */
export const MOTHMA_CLOSE_ODDS = 0.65;
/** Mon Mothma joins where the Rebels' odds with her reach this. */
const MOTHMA_ODDS = 0.5;
/** A leader's outing ends after this long (galactic seconds) if the fight never comes. */
const OUTING_SECONDS = 600;

const popOf = r => (r.carries || r.type).num('Population_Value', 0);

export function createLeaders(ai) {
  const g = ai.g;

  /** The side's leader record and its fleet, forming or re-forming the fleet as needed. */
  function ensure(side, at) {
    const spec = LEADERS[key(side.faction)];
    if (!spec) return null;
    let leader = null;
    for (const [nid, w] of at) if (isHeroShip((w.record.carries || w.record.type).name, spec.hero)) leader = { nid, ...w };
    let fleet = ai.fleetsOf(side, 'leader')[0] || null;
    if (!leader) return fleet ? { fleet, leader: null } : null;
    if (!fleet) {
      const home = ai.player(side.faction)?.home ?? leader.fleet.planet;
      fleet = ai.newFleet(side, 'leader', home);
    }
    // built to the faction's lean, as its first main fleet is; at the capital, wherever it is now
    fleet.split ||= ai.fleetsOf(side, 'main')[0]?.split;
    if (!fleet.task) fleet.home = based(side, fleet) ?? ai.player(side.faction)?.home ?? fleet.home;
    fleet.leaderNid = leader.nid;
    fleet.cap = ESCORT_POP + popOf(leader.record);
    // the leader belongs to the leader fleet alone
    for (const other of side.fleets.values()) if (other !== fleet) other.members.delete(leader.nid);
    fleet.members.add(leader.nid);
    return { fleet, leader };
  }

  /** The world a leader has moved up to, while it is theirs, can be reached from the capital, and that isn't attacked; else null. */
  function based(side, fleet) {
    if (fleet.base === undefined) return null;
    const capital = ai.player(side.faction)?.home;
    if (
      key(g.planets[fleet.base]?.owner) === key(side.faction) &&
      (capital === undefined ||
        (ownReach(g, side.faction, capital).has(fleet.base) && !(ai.fightTools.attackers(capital, side.faction) > 0)))
    )
      return fleet.base;
    delete fleet.base;
    return null;
  }

  const t = () => ai.fightTools;
  const pos = (fleet, at) => t().position(fleet, at);

  /** Palpatine: strike an enemy fleet one jump from Coruscant, with the main fleets there. */
  function strike(side, at, fleet) {
    const home = fleet.home,
      v = t().view(side.faction);
    let best = null;
    if (t().attackers(home, side.faction) > 0) return; // Coruscant itself comes first
    for (const l of g.links[home] || []) {
      const ownerName = g.planets[l.to].owner,
        owner = key(ownerName);
      // an enemy fleet attacking an Imperial world: there or on its way (inbound counts)
      const attack = allied(ownerName, side.faction) ? t().attackers(l.to, side.faction) : 0;
      // a fleet that has come there: not the planet's own garrison
      const foes = [...(v.at.get(l.to) || [])].filter(([f]) => enemy(side.faction, f) && key(f) !== owner);
      if (!foes.length && !(attack > 0)) continue;
      const def = Math.max(t().defence(l.to, side.faction, { reach: 0 }), attack);
      if (!best || def < best.def) best = { p: l.to, def };
    }
    if (!best) return take(side, at, fleet);
    const mains = ai.fleetsOf(side, 'main').filter(f => !f.task && pos(f, at) === home);
    const mine = t().fleetPower(fleet, at) + mains.reduce((n, f) => n + t().fleetPower(f, at), 0);
    if (odds(mine, best.def) < STRIKE_ODDS) return;
    if (!ai.moveFleet(side, fleet, best.p, at)) return;
    fleet.task = { kind: 'strike', target: best.p, since: ai.time, from: home };
    for (const f of mains) if (ai.moveFleet(side, f, best.p, at)) f.task = { kind: 'defend', target: best.p, since: ai.time, from: home };
    log(side, { event: 'strike', target: g.planets[best.p].name });
  }

  /**
   * Decision 365: Palpatine takes the enemy world beside Coruscant that he can win most surely. One main fleet parked there
   * comes along and holds it afterwards, as after any attack of its own; the others stay with Coruscant.
   */
  function take(side, at, fleet) {
    const home = fleet.home,
      main = ai.fleetsOf(side, 'main').find(f => !f.task && pos(f, at) === home),
      mine = t().fleetPower(fleet, at) + (main ? t().fleetPower(main, at) : 0);
    let best = null;
    for (const { to } of g.links[home] || []) {
      const p = g.planets[to];
      if (p.warPlaceholder || p.destroyed || !enemy(side.faction, p.owner) || shroudRests(ai, side, to) || shroudShuns(ai, to)) continue;
      const def = t().defence(to, side.faction, { reach: 0 });
      // (more careful while something is loose that every side fears, as other fleets are)
      if (odds(mine, def) >= STRIKE_ODDS + shroudCaution(ai, to) && (!best || def < best.def)) best = { p: to, def };
    }
    if (!best || !ai.moveFleet(side, fleet, best.p, at)) return;
    fleet.task = { kind: 'take', target: best.p, since: ai.time, from: home };
    if (main && ai.moveFleet(side, main, best.p, at)) main.task = { kind: 'attack', target: best.p, since: ai.time, from: home };
    log(side, { event: 'leader takes', target: g.planets[best.p].name });
  }

  /** The conflict zones a leader within `jumps` could join, with its side's odds there with and without it. */
  function zonesNear(side, at, fleet, jumps = DEFEND_JUMPS) {
    const zones = ai.game.warZones;
    if (!zones) return [];
    const here = pos(fleet, at);
    if (here < 0) return [];
    const reach = ownReach(g, side.faction, here),
      v = t().view(side.faction),
      leaderPow = t().fleetPower(fleet, at),
      out = [];
    for (const z of zones.zones.values()) {
      if (z.running && !ai.game.seats) continue; // (as fighting.js reinforce; a hosted battle takes who comes late)
      if (![z.attacker, z.defender].some(f => key(f) === key(side.faction))) continue;
      if ((reach.get(z.p) ?? 99) > jumps || z.p === here) continue;
      const { ours, theirs } = sides(side, z.p, v);
      out.push({ z, jumps: reach.get(z.p), without: odds(ours, theirs), with: odds(ours + leaderPow, theirs) });
    }
    return out;
  }

  /** Power at planet p for this side and its allies, and against it (with the station if not ours). */
  function sides(side, p, v = t().view(side.faction)) {
    let ours = 0,
      theirs = 0;
    for (const [f, n] of v.at.get(p) || []) {
      if (allied(f, side.faction)) ours += n;
      else theirs += n;
    }
    if (key(g.planets[p].owner) !== key(side.faction)) theirs += t().stationPower(p);
    return { ours, theirs };
  }

  function join(side, at, fleet, z) {
    if (!ai.moveFleet(side, fleet, z.p, at)) return false;
    fleet.task = { kind: 'join', target: z.p, since: ai.time, from: fleet.home };
    log(side, { event: 'join', target: g.planets[z.p].name });
    return true;
  }

  /** Mon Mothma joins a battle she would turn or that is close, or one Palpatine is in. */
  function support(side, at, fleet) {
    for (const { z, without, with: w } of zonesNear(side, at, fleet)) {
      const palpatine = g.fleets.some(
        f => f.planet === z.p && !f.leg && f.units.some(u => isHeroShip((u.carries || u.type).name, 'palpatine'))
      );
      if ((without <= MOTHMA_CLOSE_ODDS && w >= MOTHMA_ODDS) || (palpatine && w >= RETREAT_ODDS)) if (join(side, at, fleet, z)) return;
    }
  }

  /** Tyber Zann takes battles within reach where the odds with him are even or better, each by a coin flip. */
  function aggressive(side, at, fleet) {
    const near = zonesNear(side, at, fleet, ZANN_JUMPS);
    for (const { z, with: w } of near) {
      if (w < ZANN_ODDS) continue;
      if (nextRandom(ai.random) < ZANN_TAKES && join(side, at, fleet, z)) return;
    }
    if (!near.length) moveUp(side, at, fleet);
  }

  /** Bases a leader with no battle in reach at their side's quiet world nearest one further out that they could win. */
  function moveUp(side, at, fleet) {
    const capital = ai.player(side.faction)?.home;
    if (capital !== undefined && t().attackers(capital, side.faction) > 0) return;
    const reach = ownReach(g, side.faction, fleet.home);
    const far = zonesNear(side, at, fleet, Infinity)
      .filter(x => x.with >= ZANN_ODDS)
      .sort((a, b) => a.jumps - b.jumps || a.z.p - b.z.p);
    for (const { z } of far) {
      const beside = (g.links[z.p] || [])
        .map(l => l.to)
        .filter(
          p => p !== fleet.home && reach.has(p) && key(g.planets[p].owner) === key(side.faction) && !(t().attackers(p, side.faction) > 0)
        )
        .sort((a, b) => reach.get(a) - reach.get(b) || a - b);
      for (const p of beside) {
        if (!ai.moveFleet(side, fleet, p, at)) continue;
        fleet.base = fleet.home = p;
        log(side, { event: 'leader moves up', target: g.planets[p].name });
        return;
      }
    }
  }

  /** An outing ends when the fight is over (or never came), or is lost: the fleet goes home. */
  function progress(side, at, fleet) {
    const task = fleet.task,
      here = pos(fleet, at);
    if (!task || here < 0) return;
    // losing badly: the leader withdraws, as other fleets do (the side's odds, as when joining)
    if (here !== task.from) {
      const { ours, theirs } = sides(side, here);
      const foe = Math.max(theirs, t().attackers(here, side.faction));
      if (foe > 0 && odds(ours, foe) < RETREAT_ODDS && ai.moveFleet(side, fleet, task.from, at)) {
        fleet.task = null;
        log(side, { event: 'leader retreat', target: g.planets[here].name });
        return;
      }
    }
    // (a world he came to take may have a station and no ships; he goes home once it is theirs, or Coruscant is attacked)
    const fighting =
      task.kind === 'take'
        ? key(g.planets[here].owner) !== key(side.faction) && !(t().attackers(task.from, side.faction) > 0)
        : t().attackers(here, side.faction) > 0;
    if (here === task.target && fighting && ai.time - task.since < OUTING_SECONDS) return;
    if (here !== task.from) ai.moveFleet(side, fleet, task.from, at);
    fleet.task = null;
  }

  const log = (side, what) => {
    ai.goalEvents?.push({ time: Math.round(ai.time), faction: side.faction, ...what });
    if (ai.goalEvents?.length > 200) ai.goalEvents.shift();
  };

  return function lead({ side, at }) {
    if (!ai.fightTools) return;
    const found = ensure(side, at);
    if (!found?.leader) return;
    const { fleet } = found;
    if (fleet.task) return progress(side, at, fleet);
    const star = ai.fleetsOf(side, 'superweapon').find(f => f.weapon === 'deathStar2' && f.armed);
    if (star) {
      const there = pos(star, at),
        here = pos(fleet, at);
      if (there < 0 || here < 0) return;
      fleet.home = there;
      if (here !== there && ai.moveFleet(side, fleet, there, at))
        log(side, { event: 'with the Death Star', target: g.planets[there].name });
      return;
    }
    if (pos(fleet, at) !== fleet.home) return;
    if (fleet.home === ai.player(side.faction)?.home && t().attackers(fleet.home, side.faction) > 0) return; // the capital first (decision 436)
    const temper = LEADERS[key(side.faction)].temper;
    if (temper === 'strike') strike(side, at, fleet);
    else if (temper === 'support') support(side, at, fleet);
    else aggressive(side, at, fleet);
  };
}
