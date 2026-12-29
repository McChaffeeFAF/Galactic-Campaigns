// Galactic War fork (GPL-3.0-or-later): the Global AI's fighting (GLOBAL_AI_PLAN.md, slice 4).
//
// Decision 87, made more aggressive by decision 120, run each time a side thinks (after spending):
// - Odds are the chance to win against everything defending a planet: its station, the owner's
//   and its allies' ships there, and theirs within one jump. They come from strategic power, the
//   number autoresolve fights with, as A^2 / (A^2 + D^2): even forces are 50%, a third stronger
//   about 65%.
// - Main fleets attack when at least ATTACK_FULL (70%) full, choosing the best planet weight for
//   its distance where their odds reach ATTACK_ODDS (55%; two fleets together if one alone can't);
//   after a capture they hold until the new garrison is half size. If a side's main fleets find
//   nothing for STALEMATE_SECONDS (5 minutes), the odds they need drop STALEMATE_STEP (5 points)
//   every 5 minutes, to STALEMATE_FLOOR (45%) (the stalemate breaker).
// - Sector raids (decision 120): a free sector fleet, as full as a main fleet must be, may attack a
//   weak planet next to its sector at the same odds. Its sector is the side's planets within
//   GUARD_JUMPS of its base (the ones it defends), and "next to" is one lane from one of them.
//   It goes alone, never two to one planet, and returns to its base after a capture, a bounce or
//   STUCK_SECONDS. Raids don't reset the main fleets' stalemate breaker.
// - Defence: a planet under attack, or about to be, gets the nearest free sector fleet within two
//   jumps if that lifts the defenders' odds to 50%; a raiding sector fleet breaks off for it just
//   the same (once it is parked: a fleet in flight can't be recalled). Main fleets break off only
//   for the capital or a planet within one jump of them.
// - The capital (decision 436): as many main and sector fleets as it takes come to it, from RALLY_JUMPS away, and
//   those that hold, refit, raid, claim or are on their way to attack come too. They stay as long as it is attacked.
//   None go where all of them together would have less than RALLY_ODDS.
// - Live battles: every held battle (a conflict zone) this side is in is checked; if it's losing,
//   one free fleet within two jumps moves in, with a cool-down per battle. This answers battles
//   players start as well, and in a hosted war ones players are fighting in (decision 409).
// - Retreat: a fleet in a battle it's losing below 25% odds withdraws; one below 40% strength
//   returns to refit at the nearest planet of its side that can rebuild it, until ATTACK_FULL.
// - Strikes keep the old 65% (STRIKE_ODDS): Palpatine's from Coruscant (leaders.js) and the
//   superweapons'.
// - Claims (decision 127), last each think, so full fleets attack and raid first: an empty planet
//   (no ships of any side in orbit, no station, no held battle) owned by nobody, a neutral or an
//   enemy, within CLAIM_JUMPS (3) of the side's planets by its own reach, gets the nearest free
//   fleet with a ship at its base and the planet within CLAIM_FLEET_JUMPS: a sector fleet first,
//   else a main fleet without a task, however full. Nearest planets go first, then the heavier,
//   then by index. One claim per planet and one per fleet. The fleet returns to its base once the
//   planet is taken (the capture leaves a garrison to build, as any capture does), and gives up
//   at once if the claim turns impossible (bounced, someone else took it, ships or a station of
//   another side are there). One that hasn't taken it in CLAIM_SECONDS gives up and the planet is
//   skipped for CLAIM_SKIP_SECONDS. A claimer breaks off to defend as a raider does. Claims don't
//   reset the stalemate breaker.
import { boldWays, heroPull, wentBold } from './heroplans.js';
import { allEyes } from '../officersight.js';
import { db } from '../../../gamedata.js';
import { autoCombatant } from '../../galacticautoresolve.js';
import { allied, enemy, hidden } from '../../galacticrelation.js';
import { planetCreditValue } from '../../planetstats.js';
import { STATUS } from '../../airoute.js';
import { ownReach } from './spending.js';
import { escortTo } from '../officergalaxy.js';
import { reapEdge, reapLeft } from '../reaper.js';
import { needsRepairs } from '../repairs.js';
import { hullOf } from '../../shiprecords.js';
import { coopPartners } from '../coop.js';
import { shroudCaution, shroudRests, shroudShuns } from '../shroud.js';
import { crusadeOdds, crusadePartners } from '../crusade.js';

const key = x => String(x || '').toUpperCase();

export const ATTACK_FULL = 0.7;
export const ATTACK_ODDS = 0.55;
/** Decision 87's attack odds, kept for the superweapons' strikes, which decision 120 leaves alone. */
export const STRIKE_ODDS = 0.65;
export const STALEMATE_FLOOR = 0.45;
export const STALEMATE_STEP = 0.05;
export const STALEMATE_SECONDS = 300;
export const DEFEND_ODDS = 0.5;
export const DEFEND_JUMPS = 2;
/** How full a fleet parked at its base must be to go and defend. */
export const DEFEND_READY = 0.5;
/** PROVISIONAL (decision 436): how far fleets come to save the capital, and the odds all of them together need for it. */
export const RALLY_JUMPS = 5;
export const RALLY_ODDS = 0.35;
/** What a fleet may be at and still come to the capital, when it isn't in a fight there. */
const LEAVES_FOR_CAPITAL = ['hold', 'refit', 'raid', 'claim', 'attack', 'salvage', 'stalk'];
/** A sector fleet guards its side's planets this many jumps from its base (its defence range). */
export const GUARD_JUMPS = DEFEND_JUMPS;
/** An attack or raid that hasn't taken its planet by then is given up. */
export const STUCK_SECONDS = 900;
/**
 * The longest a fleet waits at a captured planet for its garrison. At 900 nearly every main fleet stood waiting and
 * the fronts froze in era 3.
 */
export const HOLD_SECONDS = 300;
export const RETREAT_ODDS = 0.25;
export const REFIT_STRENGTH = 0.4;
export const REINFORCE_COOLDOWN = 120;
export const MAIN_REACH = 5;
/** Decision 127: empty planets this many jumps from the side's planets are claimed. */
export const CLAIM_JUMPS = 3;
/** A claimer is sent only to a planet this many jumps from its base. */
export const CLAIM_FLEET_JUMPS = MAIN_REACH;
/** A claim not taken by then is given up, and its planet skipped for CLAIM_SKIP_SECONDS. */
export const CLAIM_SECONDS = 600;
export const CLAIM_SKIP_SECONDS = 900;

export const odds = (a, d) => (a <= 0 ? 0 : d <= 0 ? 1 : (a * a) / (a * a + d * d));

/** Decision 251: who keeps a main fleet at the capital. */
const GUARDS_HOME = ['SITH'];

/** The odds main fleets and raids need after `idle` seconds without a target, with a faction's temper. */
export function neededOdds(idle, temper = 0) {
  const steps = Math.floor(Math.max(0, idle) / STALEMATE_SECONDS);
  return Math.min(0.95, Math.max(STALEMATE_FLOOR + Math.min(0, temper), ATTACK_ODDS + temper - STALEMATE_STEP * steps));
}

/**
 * Planets a sector fleet based at `home` may raid, by hops from home: ones it may take, one lane
 * from a planet of its side within GUARD_JUMPS of home.
 */
export function raidReach(g, faction, home) {
  const reach = ownReach(g, faction, home),
    out = new Map();
  for (const [q, d] of reach) {
    if (d > GUARD_JUMPS || key(g.planets[q].owner) !== key(faction)) continue;
    for (const l of g.links[q] || []) if (reach.has(l.to)) out.set(l.to, reach.get(l.to));
  }
  for (const p of [...out.keys()]) {
    const planet = g.planets[p];
    if (planet.warPlaceholder || planet.destroyed || !takeable(faction, planet.owner)) out.delete(p);
  }
  return out;
}

const neutral = f => !!db.faction(f)?.bool('Is_Neutral');
/** A planet owner this side may take from: an enemy, or nobody's (neutral). */
const takeable = (side, owner) => enemy(side, owner) || neutral(owner);

export function createFighting(ai) {
  const g = ai.g;
  const tech = f => ai.player(f)?.tech || 0;
  const powerCache = new WeakMap();
  const recordPower = (u, owner) => {
    const t = u.carries || u.type;
    let row = powerCache.get(t);
    if (!row) powerCache.set(t, (row = new Map()));
    const lvl = tech(owner);
    if (!row.has(lvl)) {
      const c = autoCombatant(t, owner, { record: u.kept ? { ...u, kept: undefined } : u, tech: lvl });
      row.set(lvl, (c.power || 0) + (c.spawnPower || 0));
    }
    return row.get(lvl) * hullOf(u); // decision 369: a damaged ship is worth less
  };

  // power parked at each planet by owner, refreshed at most once a galactic second
  // (as `side` sees it: the officer's skills can hide part of their fleet from an enemy, war/officersight.js)
  const pictures = new Map();
  function view(side = null) {
    const eyes = allEyes(g, side),
      sees = eyes.map(e => `${e.factor}${e.silent}${eyes.length > 1 ? [...e.nids][0] : ''}`).join('|'),
      kept = pictures.get(sees);
    if (kept && kept.time === g.time) return kept;
    const quiet = [];
    const at = new Map();
    const inbound = new Map();
    for (const f of g.fleets) {
      if (hidden(f)) continue;
      let n = 0;
      let theirs = 0; // the part of an officer seen only from the planet itself
      const edge = reapEdge(f.units); // one with a Dark Reaper is worth more
      for (const u of f.units)
        if (!u.dead) {
          const w = recordPower(u, f.owner) * reapLeft(ai, u) * edge; // less what a Dark Reaper took
          const eye = eyes.find(e => e.nids.has(u.nid));
          if (eye?.silent) theirs += w * eye.factor;
          else n += w * (eye?.factor ?? 1);
        }
      if (!f.leg && theirs) {
        n += theirs;
        quiet.push([f.planet, f.owner, theirs]); // seen only from the planet itself
      }
      if (f.leg) {
        if (f.dest >= 0) {
          const m = inbound.get(f.dest) || new Map();
          m.set(f.owner, (m.get(f.owner) || 0) + n);
          inbound.set(f.dest, m);
        }
        continue;
      }
      if (f.planet < 0) continue;
      const m = at.get(f.planet) || new Map();
      m.set(f.owner, (m.get(f.owner) || 0) + n);
      at.set(f.planet, m);
    }
    const picture = { time: g.time, at, inbound, quiet };
    pictures.set(sees, picture);
    return picture;
  }
  const stationPower = p => {
    const planet = g.planets[p];
    if (!planet.station || !(planet.spaceLevel > 0)) return 0;
    const owner = planet.stationOwner || planet.owner;
    const c = autoCombatant(planet.station, owner, { station: true, tech: tech(owner) });
    let n = (c.power || 0) + (c.spawnPower || 0);
    for (const u of planet.orbitalStructures) if (!u.dead) n += recordPower(u, u.owner);
    return n;
  };
  /** What stands against `side` at planet p: the owner's station and ships, its allies', and theirs one jump out. */
  function defence(p, side, { reach = 1 } = {}) {
    const v = view(side),
      owner = g.planets[p].owner;
    const hostile = f => enemy(side, f) && (allied(f, owner) || key(f) === key(owner));
    let d = takeable(side, owner) ? stationPower(p) : 0;
    const add = (q, w) => {
      for (const [f, n] of v.at.get(q) || []) if (hostile(f) || (q === p && enemy(side, f))) d += n * w;
      if (q !== p) for (const [at, f, n] of v.quiet) if (at === q && hostile(f)) d -= n * w;
    };
    add(p, 1);
    if (reach > 0) for (const l of g.links[p] || []) add(l.to, 1);
    return d;
  }
  /** What fights for the planet's owner at p, counting everything parked there and coming. */
  function holders(p, owner) {
    const v = view();
    let n = stationPower(p);
    for (const [f, m] of v.at.get(p) || []) if (allied(f, owner)) n += m;
    for (const [f, m] of v.inbound.get(p) || []) if (allied(f, owner)) n += m;
    return n;
  }
  function attackers(p, owner) {
    const v = view(owner);
    let n = 0;
    for (const [f, m] of v.at.get(p) || []) if (enemy(owner, f)) n += m;
    for (const [f, m] of v.inbound.get(p) || []) if (enemy(owner, f)) n += m;
    return n;
  }

  const fleetPower = (fleet, at) => {
    let n = 0;
    const records = [];
    for (const nid of fleet.members) {
      const w = at.get(nid);
      if (!w) continue;
      n += recordPower(w.record, w.fleet.owner) * reapLeft(ai, w.record);
      records.push(w.record);
    }
    return n * reapEdge(records);
  };
  /**
   * Where a war fleet is: the planet holding most of it by population, or -1 while most of it is
   * in flight, or -3 when nothing is left. Stragglers (new builds still at the old base, a ship
   * or two on the way) don't count: a fleet that waited for every last ship to arrive would sit
   * on a finished task forever.
   */
  const position = (fleet, at) => {
    const where = ai.locate(fleet, at);
    if (!where.size) return -3;
    let best = -3,
      most = -1;
    for (const [p, list] of where) {
      const n = list.reduce((s, w) => s + (w.record.carries || w.record.type).num('Population_Value', 0), 0);
      if (n > most) (most = n), (best = p);
    }
    return best;
  };

  /** A planet's draft weight (DESIGN.md §4.2.1): economy, position and capitals. */
  function weight(p, side) {
    const planet = g.planets[p];
    const cv = planetCreditValue(planet) || 0;
    let w = cv >= 2500 ? 3 : cv >= 1000 ? 2 : cv >= 100 ? 1 : 0;
    w += (planet.warHoldings || 0) >= 1500 ? 1 : 0;
    const lanes = (g.links[p] || []).length;
    if (lanes >= 4) w += 1;
    if (lanes <= 1) w -= 1;
    if (planet.type.bool('Planet_Is_Mining_Colony')) w += 1;
    if (g.players.some(pl => pl.home === p && enemy(side.faction, pl.faction))) w += 2;
    if (ai.player(side.faction)?.home === p) w += 3;
    // slice 5: the side's current goal stage pulls toward its objectives (goals.js)
    w += ai.goalBonus?.(side, p) || 0;
    if (key(planet.owner) === 'VONG') w += 3; // decision 273: everyone's first enemy
    return Math.max(0.5, w + 1);
  }

  /** Planets a fleet at `from` can strike, by hops to get there (ownReach lists the edge too). */
  const frontier = (side, from) => ownReach(g, side.faction, from);
  const free = f => !f.task && !f.guard; // a superweapon site's guard stays there (decision 215)
  /** Population of a war fleet parked at planet p. */
  const parkedAt = (fleet, at, p) => {
    let n = 0;
    for (const nid of fleet.members) {
      const w = at.get(nid);
      if (w && !w.fleet.leg && w.fleet.planet === p) n += (w.record.carries || w.record.type).num('Population_Value', 0);
    }
    return n;
  };
  /** Decision 369: a badly damaged fleet stays where it is repaired. It still defends. */
  const hurt = (fleet, at) => {
    const units = [...fleet.members].map(nid => at.get(nid)).filter(w => w && !w.fleet.leg && w.fleet.planet === fleet.home);
    return !!units.length && needsRepairs(ai.game || { galaxy: g }, units.map(w => w.record), fleet.home, units[0].fleet.owner); // prettier-ignore
  };
  const readyAt = (fleet, at, share) => parkedAt(fleet, at, fleet.home) >= share * (fleet.cap || 1);
  const fill = (fleet, at) => ai.population(fleet, at) / (fleet.cap || 1);
  /** A raiding or claiming fleet breaks off to defend as a free one would, if it's still half strong. */
  const breaksOff = (fleet, at) => ['raid', 'claim'].includes(fleet.task?.kind) && fill(fleet, at) >= DEFEND_READY;
  /** Planets the side's fleets are already sent to claim. */
  const claimed = side =>
    new Set([...ai.fleetsOf(side, 'main'), ...ai.fleetsOf(side, 'sector')].filter(f => f.task?.kind === 'claim').map(f => f.task.target));

  function needed(side, p) {
    const owner = g.planets[p].owner,
      crusade = crusadeOdds(ai, side, p) ?? 0; // decision 438
    if (crusade === Infinity) return Infinity;
    // slice 5: a minor faction's temper moves the odds it needs (goals.js LEANS: Hapans higher, Mandalorians lower)
    const odds = neededOdds(ai.time - (side.lastAttack ?? 0), ai.temper?.(side, owner) ?? (ai.lean?.(side)?.attackOdds || 0));
    // decision 268: more careful of one another, however long they have waited, while there is something worse about
    return Math.min(0.95, odds + crusade + shroudCaution(ai, p) - (ai.breakoutOdds?.(side, p) || 0)); // (decision 384)
  }

  function attack(side, at) {
    const ready = ai.fleetsOf(side, 'main').filter(f => free(f) && readyAt(f, at, ATTACK_FULL) && !hurt(f, at));
    if (!ready.length) return;
    const raider = !!ai.lean?.(side)?.raider,
      claims = claimed(side),
      // decision 274: one main fleet, or a pair, to a world: four of them went to the same one
      sent = new Set(
        ai
          .fleetsOf(side, 'main')
          .filter(f => f.task?.kind === 'attack')
          .map(f => f.task.target)
      );
    for (const fleet of ready) {
      if (fleet.task) continue;
      const from = fleet.home,
        dist = frontier(side, from),
        mine = fleetPower(fleet, at),
        bold = boldWays(ai, side, fleet, at); // Lando Calrissian's (decision 441)
      let best = null;
      for (const [p, d] of [...dist, ...[...bold].map(([q, way]) => [q, way.length])]) {
        if (d === 0 || d > MAIN_REACH) continue;
        const planet = g.planets[p];
        if (planet.warPlaceholder || planet.destroyed || !takeable(side.faction, planet.owner) || claims.has(p) || sent.has(p)) continue;
        if (shroudRests(ai, side, p) || shroudShuns(ai, p)) continue;
        const def = defence(p, side.faction),
          need = needed(side, p);
        let score = weight(p, side) / (1 + 0.5 * d);
        const partners = [];
        let chance = odds(mine, def);
        if (chance < need) {
          // a second ready main fleet may join (and more of them against the side most players are on: coop.js)
          let all = mine;
          for (const o of ready) {
            if (o === fleet || o.task || !(frontier(side, o.home).get(p) <= MAIN_REACH)) continue;
            partners.push(o);
            all += fleetPower(o, at);
            chance = odds(all, def);
            if (chance >= need || partners.length >= Math.max(coopPartners(ai, side, planet.owner), crusadePartners(ai, side))) break;
          }
          if (chance < need) continue;
        }
        // raiders (the Mandalorians) also weigh how easily a planet falls
        if (raider) score *= chance;
        score *= heroPull(ai, fleet, at, p); // Lumiya's (decision 441)
        if (!best || score > best.score) best = { p, score, partners, chance };
      }
      if (!best) continue;
      for (const f of [fleet, ...best.partners]) {
        const way = f === fleet ? bold.get(best.p) : null;
        if (ai.moveFleet(side, f, best.p, at, STATUS.ENEMY_UNDEFENDED, way && ((a, b) => (a === from && b === best.p ? way : null)))) {
          if (way) wentBold(ai, side, way);
          f.task = { kind: 'attack', target: best.p, since: ai.time, from: f.home };
          side.attacks = (side.attacks || 0) + 1;
        }
      }
      sent.add(best.p);
      side.lastAttack = side.lastSent = ai.time;
    }
  }

  /** Sends one free fleet to planet p if it can tip the balance there; true if one went. */
  function send(side, at, p, kinds, jumps, goal, owner) {
    const dist = ownReach(g, side.faction, p);
    // the station fights for whoever holds the planet: beside a fleet that attacks it, it is one more enemy
    const station = enemy(owner, g.planets[p].stationOwner || g.planets[p].owner) ? stationPower(p) : 0;
    const enemyPower = attackers(p, owner) + station;
    const have = holders(p, owner) - station;
    if (odds(have, enemyPower) >= goal) return false;
    const options = kinds
      .flatMap(k => ai.fleetsOf(side, k))
      .filter(
        f =>
          ((free(f) && readyAt(f, at, DEFEND_READY)) || breaksOff(f, at)) && dist.has(f.home) && dist.get(f.home) <= jumps && f.home !== p
      )
      .sort((a, b) => dist.get(a.home) - dist.get(b.home));
    for (const f of options) {
      if (odds(have + fleetPower(f, at), enemyPower) < goal) continue;
      if (ai.moveFleet(side, f, p, at, STATUS.ENEMY_UNDEFENDED)) {
        f.task = { kind: 'defend', target: p, since: ai.time, from: f.home };
        side.defends = (side.defends || 0) + 1;
        return true;
      }
    }
    return false;
  }

  /** Decision 120: free sector fleets raid weak planets next to their sectors. */
  function raid(side, at) {
    const fleets = ai.fleetsOf(side, 'sector');
    const ready = fleets.filter(f => free(f) && readyAt(f, at, ATTACK_FULL) && !hurt(f, at));
    if (!ready.length) return;
    const raider = !!ai.lean?.(side)?.raider;
    const taken = new Set([...fleets.filter(f => f.task?.kind === 'raid').map(f => f.task.target), ...claimed(side)]);
    for (const fleet of ready) {
      const mine = fleetPower(fleet, at);
      let best = null;
      for (const [p, d] of raidReach(g, side.faction, fleet.home)) {
        if (taken.has(p) || shroudRests(ai, side, p) || shroudShuns(ai, p)) continue;
        const chance = odds(mine, defence(p, side.faction));
        if (chance < needed(side, p)) continue;
        let score = weight(p, side) / (1 + 0.5 * d);
        if (raider) score *= chance;
        if (!best || score > best.score) best = { p, score };
      }
      if (!best || !ai.moveFleet(side, fleet, best.p, at, STATUS.ENEMY_UNDEFENDED)) continue;
      fleet.task = { kind: 'raid', target: best.p, since: ai.time, from: fleet.home };
      taken.add(best.p);
      side.raids = (side.raids || 0) + 1;
      side.lastSent = ai.time;
    }
  }

  /**
   * Decision 278: sector fleets form at the best world of their side's space, its capital, and stayed there: two or three deep,
   * with nothing within reach to raid. One stays; a spare one moves its base to the border world it can best raid from. So does
   * one the border has moved away from. At most one each think.
   */
  function forward(side, at) {
    const fleets = ai.fleetsOf(side, 'sector'),
      capital = ai.player(side.faction)?.home,
      based = new Set(fleets.map(f => f.home));
    for (const [i, fleet] of fleets.entries()) {
      if (!free(fleet) || !readyAt(fleet, at, ATTACK_FULL) || hurt(fleet, at) || attackers(fleet.home, side.faction) > 0) continue;
      const spare = fleets.some((o, n) => n < i && o.home === fleet.home && parkedAt(o, at, o.home) > 0); // not one lost or away
      if (!spare && (fleet.home === capital || raidReach(g, side.faction, fleet.home).size)) continue;
      const mine = fleetPower(fleet, at);
      let best = null;
      for (const [p, d] of ownReach(g, side.faction, fleet.home)) {
        if (key(g.planets[p].owner) !== key(side.faction) || based.has(p)) continue;
        for (const { to } of g.links[p] || []) {
          const t = g.planets[to];
          if (t.warPlaceholder || t.destroyed || !takeable(side.faction, t.owner) || shroudRests(ai, side, to) || shroudShuns(ai, to))
            continue;
          if (odds(mine, defence(to, side.faction)) < needed(side, to)) continue;
          const score = weight(to, side) / (1 + 0.1 * d);
          if (!best || score > best.score || (score === best.score && p < best.p)) best = { p, score };
        }
      }
      if (!best || !ai.moveFleet(side, fleet, best.p, at)) continue;
      fleet.home = best.p;
      side.forwards = (side.forwards || 0) + 1;
      return;
    }
  }

  /** Ships or a station in orbit at p that aren't the side's or its allies' (an empty planet has none). */
  function occupied(p, side) {
    const planet = g.planets[p];
    if (planet.station && (planet.spaceLevel || 0) > 0 && !allied(planet.stationOwner || planet.owner, side.faction)) return true;
    for (const f of view().at.get(p)?.keys() || []) if (!allied(f, side.faction)) return true;
    return false;
  }
  /** An empty planet the side may claim: no ships of any side, no station, no battle, takeable. */
  function claimable(side, p) {
    const planet = g.planets[p];
    if (planet.warPlaceholder || planet.destroyed || planet.restricted || planet.background) return false;
    if (key(planet.owner) === key(side.faction) || !takeable(side.faction, planet.owner)) return false;
    if (planet.warDoomed && allied(side.faction, planet.warDoomed)) return false;
    if (planet.station && (planet.spaceLevel || 0) > 0) return false;
    if ((view().at.get(p)?.size || 0) > 0) return false;
    const zones = ai.game?.warZones?.zones;
    return !(zones && [...zones.values()].some(z => z.p === p));
  }

  /** Decision 127: free fleets claim empty planets near the side's territory. */
  function claim(side, at) {
    side.claimSkip ||= {};
    for (const p of Object.keys(side.claimSkip)) if (side.claimSkip[p] <= ai.time) delete side.claimSkip[p];
    // free fleets with a ship at their base, sector fleets first, each in id order
    const fleets = ['sector', 'main'].flatMap(k => ai.fleetsOf(side, k).filter(f => free(f) && parkedAt(f, at, f.home) > 0));
    if (!fleets.length) return;
    // the side's reach from each of its planets: hops from its territory
    const near = new Map();
    for (const planet of g.planets) {
      if (key(planet.owner) !== key(side.faction) || planet.warPlaceholder) continue;
      for (const [p, d] of ownReach(g, side.faction, planet.index)) if (d <= CLAIM_JUMPS && !(near.get(p) <= d)) near.set(p, d);
    }
    const busy = new Set();
    for (const f of [...ai.fleetsOf(side, 'main'), ...ai.fleetsOf(side, 'sector')]) if (f.task?.target >= 0) busy.add(f.task.target);
    const targets = [...near]
      .filter(([p]) => !busy.has(p) && !(side.claimSkip[p] > ai.time) && claimable(side, p))
      .map(([p, d]) => ({ p, d, w: weight(p, side) }))
      .sort((a, b) => a.d - b.d || b.w - a.w || a.p - b.p);
    const used = new Set();
    for (const { p } of targets) {
      let best = null;
      for (const kind of ['sector', 'main']) {
        for (const f of fleets) {
          if (f.kind !== kind || used.has(f)) continue;
          const d = ownReach(g, side.faction, f.home).get(p);
          if (d === undefined || d < 1 || d > CLAIM_FLEET_JUMPS) continue;
          if (!best || d < best.d) best = { f, d };
        }
        if (best) break;
      }
      if (!best || !ai.moveFleet(side, best.f, p, at, STATUS.ENEMY_UNDEFENDED)) continue;
      best.f.task = { kind: 'claim', target: p, since: ai.time, from: best.f.home, owner: g.planets[p].owner };
      used.add(best.f);
      side.claims = (side.claims || 0) + 1;
      if (used.size === fleets.length) break;
    }
  }

  /**
   * Decision 215: while a superweapon is saved for or built, one main fleet is based at its site (superweapons.js) and
   * stays there. A guard beaten back to refit hands over to another fleet. Decision 251: the Sith's weaker main fleet guards
   * their capital the same way, while another goes out.
   */
  function guard(side, at) {
    const mains = ai.fleetsOf(side, 'main');
    const capital = GUARDS_HOME.includes(key(side.faction)) ? ai.player(side.faction)?.home : undefined,
      atHome = g.planets[capital] && !g.planets[capital].destroyed && key(g.planets[capital].owner) === key(side.faction);
    const p = atHome
      ? mains.some(f => f.guard) || mains.filter(f => fleetPower(f, at) > 0).length > 1
        ? capital
        : -1
      : (ai.superweaponSite?.(side) ?? -1);
    for (const f of mains) if (f.guard && (p < 0 || f.task?.kind === 'refit' || !ownReach(g, side.faction, f.home).has(p))) delete f.guard;
    if (p < 0) return;
    let fleet = mains.find(f => f.guard);
    if (!fleet) {
      const here = f => f.home === p;
      fleet = mains
        .filter(f => (!f.task || (f.task.kind === 'hold' && here(f))) && fleetPower(f, at) > 0 && ownReach(g, side.faction, f.home).has(p))
        .sort((a, b) => here(b) - here(a) || (fleetPower(b, at) - fleetPower(a, at)) * (atHome ? -1 : 1))[0];
      if (!fleet) return;
      fleet.guard = true;
    }
    if (!fleet.task && fleet.home !== p) {
      fleet.home = p;
      ai.moveFleet(side, fleet, p, at);
    }
  }

  /** Decision 436: brings as many fleets to the capital as it takes, the nearest first. */
  function rally(side, at, p) {
    const enemyPower = attackers(p, side.faction),
      have = holders(p, side.faction);
    if (odds(have, enemyPower) >= DEFEND_ODDS) return;
    const dist = ownReach(g, side.faction, p),
      coming = [];
    let all = have;
    for (const f of [...ai.fleetsOf(side, 'main'), ...ai.fleetsOf(side, 'sector')]) {
      const pos = position(f, at);
      if (f.guard || pos < 0 || pos === p || !((dist.get(pos) ?? 99) <= RALLY_JUMPS)) continue;
      if (f.task && !LEAVES_FOR_CAPITAL.includes(f.task.kind)) continue;
      if (parkedAt(f, at, pos) < DEFEND_READY * (f.cap || 1) || attackers(pos, side.faction) > 0 || ai.game?.warZones?.at(pos)) continue;
      coming.push({ f, d: dist.get(pos) });
    }
    coming.sort((a, b) => a.d - b.d || a.f.id - b.f.id);
    const go = [];
    for (const { f } of coming) {
      go.push(f);
      all += fleetPower(f, at);
      if (odds(all, enemyPower) >= DEFEND_ODDS) break;
    }
    if (odds(all, enemyPower) < RALLY_ODDS) return; // (too few: they would only be lost with it)
    for (const f of go) {
      if (!ai.moveFleet(side, f, p, at, STATUS.ENEMY_UNDEFENDED)) continue;
      f.task = { kind: 'defend', target: p, since: ai.time, from: f.home };
      side.defends = (side.defends || 0) + 1;
    }
  }

  function defend(side, at) {
    const v = view();
    const capital = ai.player(side.faction)?.home,
      site = ai.superweaponSite?.(side) ?? -1,
      vital = p => p === capital || p === site;
    const threatened = new Set();
    for (const [p, m] of [...v.at, ...v.inbound])
      if (key(g.planets[p].owner) === key(side.faction) && [...m.keys()].some(f => enemy(side.faction, f))) threatened.add(p);
    if (threatened.has(capital)) rally(side, at, capital);
    for (const p of threatened) {
      if (p === capital) continue;
      if (send(side, at, p, ['sector'], DEFEND_JUMPS, DEFEND_ODDS, side.faction)) continue;
      // main fleets break off only for the capital, a superweapon's site or a planet next to them
      const near = ai
        .fleetsOf(side, 'main')
        .some(f => (free(f) || breaksOff(f, at)) && (vital(p) || (ownReach(g, side.faction, f.home).get(p) ?? 9) <= 1));
      if (near) send(side, at, p, ['main'], vital(p) ? DEFEND_JUMPS : 1, DEFEND_ODDS, side.faction);
    }
  }

  function reinforce(side, at) {
    const zones = ai.game.warZones;
    if (!zones) return;
    side.cooldown ||= {};
    for (const z of zones.zones.values()) {
      if (z.running && !ai.game.seats) continue; // a hosted battle takes in who comes late (decision 358), one on the player's own page doesn't
      const ours = [z.attacker, z.defender].find(f => allied(f, side.faction));
      if (!ours) continue;
      if ((side.cooldown[z.id] || 0) > ai.time) continue;
      if (send(side, at, z.p, ['sector', 'main'], DEFEND_JUMPS, DEFEND_ODDS, ours)) side.cooldown[z.id] = ai.time + REINFORCE_COOLDOWN;
    }
    for (const id of Object.keys(side.cooldown)) if (side.cooldown[id] <= ai.time) delete side.cooldown[id];
  }

  /** Moves tasks along: arrivals, holds after a capture, the way home, refits and retreats. */
  function progress(side, at) {
    const garrisonHalf = p => {
      const gar = ai.garrisonOf(side, p);
      return gar ? ai.population(gar, at) >= 0.5 * (gar.capNow || 0) : false;
    };
    for (const fleet of [...ai.fleetsOf(side, 'main'), ...ai.fleetsOf(side, 'sector')]) {
      const pos = position(fleet, at),
        t = fleet.task;
      if (pos === -3) {
        // nothing left: the fleet re-forms (spending.js puts it at the best shipyard)
        fleet.task = null;
        continue;
      }
      // a fleet in a battle it's losing badly withdraws
      // (one called by an officer stands or falls with them; starhunt.js weighs its fleets together)
      if (t?.kind === 'starhunt') continue;
      if (pos >= 0 && t?.kind !== 'escort') {
        const foe = attackers(pos, side.faction) + (takeable(side.faction, g.planets[pos].owner) ? stationPower(pos) : 0);
        // (at the capital they stand together, decision 436)
        const mine = pos === ai.player(side.faction)?.home ? holders(pos, side.faction) : fleetPower(fleet, at);
        if (foe > 0 && odds(mine, foe) < RETREAT_ODDS) {
          const back = refitYard(side, pos) ?? fleet.task?.from ?? fleet.home;
          if (back !== pos && ai.moveFleet(side, fleet, back, at)) {
            fleet.home = back;
            fleet.task = { kind: 'refit', target: back, since: ai.time };
            side.retreats = (side.retreats || 0) + 1;
            continue;
          }
        }
      }
      if (!t) {
        if (!fleet.guard && fill(fleet, at) < REFIT_STRENGTH && pos === fleet.home) {
          const yard = refitYard(side, pos);
          if (yard !== null && yard !== pos) {
            if (ai.moveFleet(side, fleet, yard, at)) fleet.home = yard;
          }
        }
        continue;
      }
      if (pos < 0) continue; // still on its way
      if (t.kind === 'attack') {
        if (pos !== t.target) {
          // turned back or bounced: home again
          fleet.task = null;
          continue;
        }
        if (key(g.planets[pos].owner) === key(side.faction)) {
          fleet.home = pos;
          fleet.task = { kind: 'hold', target: pos, since: ai.time };
        } else if (ai.time - t.since > STUCK_SECONDS) fleet.task = null; // stuck: give it up
        continue;
      }
      if (t.kind === 'raid') {
        // taken, bounced or stuck: back to its sector either way (it doesn't hold)
        const won = pos === t.target && key(g.planets[pos].owner) === key(side.faction);
        if (won || pos !== t.target || ai.time - t.since > STUCK_SECONDS) {
          const back = t.from ?? fleet.home;
          if (pos !== back) ai.moveFleet(side, fleet, back, at);
          fleet.task = null;
          if (won) side.raidsWon = (side.raidsWon || 0) + 1;
        }
        continue;
      }
      if (t.kind === 'claim') {
        // taken: home; turned impossible (bounced, someone else took it, others in orbit): home; stalled: home, and skip it a while
        const planet = g.planets[t.target];
        const won = key(planet.owner) === key(side.faction);
        const lost = !won && (pos !== t.target || key(planet.owner) !== key(t.owner) || occupied(t.target, side));
        const stalled = !won && !lost && ai.time - t.since > CLAIM_SECONDS;
        if (won || lost || stalled) {
          const back = t.from ?? fleet.home;
          if (pos !== back) ai.moveFleet(side, fleet, back, at);
          fleet.task = null;
          if (won) side.claimsWon = (side.claimsWon || 0) + 1;
          else side.claimsLost = (side.claimsLost || 0) + 1;
          if (stalled) (side.claimSkip ||= {})[t.target] = ai.time + CLAIM_SKIP_SECONDS;
        }
        continue;
      }
      if (t.kind === 'escort') {
        // called by an officer with Living Legend: it goes where they go, then home (war/officergalaxy.js)
        const to = escortTo(ai, t);
        if (to === null) {
          if (pos !== t.from) ai.moveFleet(side, fleet, t.from, at);
          fleet.task = null;
        } else if (pos !== to) ai.moveFleet(side, fleet, (t.target = to), at);
        continue;
      }
      if (t.kind === 'hold') {
        if (key(g.planets[pos].owner) !== key(side.faction) || garrisonHalf(pos) || ai.time - t.since > HOLD_SECONDS) fleet.task = null;
        continue;
      }
      if (t.kind === 'defend') {
        const threat = attackers(pos, side.faction) > 0;
        if (!threat || (ai.time - t.since > 600 && pos !== ai.player(side.faction)?.home)) {
          ai.moveFleet(side, fleet, t.from ?? fleet.home, at);
          fleet.task = null;
        }
        continue;
      }
      if (t.kind === 'refit') {
        if (pos === t.target && fill(fleet, at) >= ATTACK_FULL) fleet.task = null;
        else if (ai.time - t.since > 1800) fleet.task = null;
      }
    }
  }

  /** The nearest planet of the side, from p, that has a station to rebuild at. */
  function refitYard(side, p) {
    const dist = ownReach(g, side.faction, p);
    let best = null;
    for (const [q, d] of dist) {
      const planet = g.planets[q];
      if (key(planet.owner) !== key(side.faction) || !(planet.spaceLevel > 0)) continue;
      if (attackers(q, side.faction) > 0) continue;
      if (best === null || d < dist.get(best)) best = q;
    }
    return best;
  }

  // slice 5: the leader fleets (leaders.js) weigh battles with the same numbers
  ai.fightTools = { view, fleetPower, defence, attackers, holders, stationPower, position, recordPower };

  return function fight(ctx) {
    const { side, at } = ctx;
    if (['PIRATES', 'INDEPENDENTS'].includes(key(side.faction))) return;
    if (!ai.player(side.faction)) return;
    side.lastAttack ??= ai.time;
    progress(side, at);
    guard(side, at);
    reinforce(side, at);
    defend(side, at);
    attack(side, at);
    raid(side, at);
    forward(side, at);
    claim(side, at);
  };
}
