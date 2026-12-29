// Galactic War fork (GPL-3.0-or-later): the Empire's superweapons (decisions 42, 43, 70, 71, 76, 113, 116).
//
// Building (decision 113): once a superweapon is available (its tech reached, its site held, its
// phase come), the Empire saves for it. The saving is a reserve held back from the fleets, as
// research's is (spending.js calls `ai.superweaponReserve`), but the site is readied first with
// what research leaves: the star base level and the special structures the mod's data asks for
// (`Required_Star_Base_Level`, `Required_Special_Structures`). Once the site is ready and the
// whole cost is in hand, the superweapon is queued there and only there (decision 76):
//   - the Death Star at the Maw, or Byss without it (decision 216), from its tech level (4, war/typeoverlay.js);
//   - the Death Star II at Byss or Endor, once the first Death Star is destroyed (§4.2.1 step 5);
//   - the Galaxy Gun at Byss, in the Dark Empire phase only (decision 71; `ai.darkEmpire`).
// Only the Global AI builds them (decision 42): refills skip them (megaships.js) and the sandbox
// commander refuses them (war/commander.js).
//
// Using (decision 70, §4.2.1 step 4): a superweapon is its own war fleet (kind 'superweapon') with
// an escort refilled like any fleet's. It doesn't join a main fleet: main fleets come and go on
// their own tasks (attack, hold, refit), and a Death Star tied to one would be dragged to targets
// it has no use for, or left behind when the fleet re-forms. Its own fleet goes only where there
// is a planet worth destroying, so its escort is there to win that orbit.
//   - A Death Star picks an enemy planet worth destroying (economic or with a shipyard; Rebel ones
//     before the Underworld's, §4.2.1 steps 3 and 4) that it can reach and whose orbit its fleet can
//     win (the same odds as an attack, fighting.js). There it waits for the orbit to clear and fires
//     with the engine's own ability path (abilityslots.js `activateSlot`). Then it picks the next.
//     While it is on its way the planet is marked `warDoomed`, so the space capture (war/capture.js)
//     doesn't take it first: an Imperial planet can't be fired on.
//   - It withdraws like any fleet when its odds fall below fighting.js's RETREAT_ODDS (decision 43:
//     it dies only when the attackers win outright and it hasn't left).
//   - The Galaxy Gun stays at Byss and reaches the whole galaxy: mostly stations and fleets, now and then a world
//     (galaxygun.js, decision 233). It builds its projectile (`GG_Bullet_E`, which Remake builds only with the gun in orbit),
//     announces a target, fires GUN_WARNING later, and waits GUN_EVERY from shot to shot. Ships in a world's orbit save it.
//
// A destroyed planet is an asteroid field (decision 116): the engine gives it to whoever holds its
// orbit (galacticpolitics.js `presenceController`); the war's routing passes through it (airoute.js
// hook, spending.js ownReach) and it is never an objective or a source of income.
import { db } from '../../../gamedata.js';
import { planetCreditValue } from '../../planetstats.js';
import { aiTypeBlocked, aiProductionBlock, queueAIProduction } from '../../galacticproduction.js';
import { slotFor, activateSlot } from '../../abilityslots.js';
import { allied, hidden } from '../../galacticrelation.js';
import { forceKind } from '../../galaxy.js';
import { STATUS } from '../../airoute.js';
import { applyWarTypes, DARK_EMPIRE_TYPES } from '../typeoverlay.js';
import { nextRandom, ownReach, stationTypes } from './spending.js';
import { gunAim, gunLands, gunStands, GUN_FLIGHT, GUN_WORLD_EVERY } from './galaxygun.js';
import { odds, STRIKE_ODDS, RETREAT_ODDS } from './fighting.js';
import { isHeroShip } from '../heroshipdata.js';

const key = x => String(x || '').toUpperCase();

/** Escort population beside the superweapon itself. PROVISIONAL: the leaders' escort (decision 90). */
export const SUPERWEAPON_ESCORT = 150;
/**
 * The first Death Star's own escort (decision 227): the second also has Palpatine's fleet with it (leaders.js), so this one has
 * Tarkin and more ships. PROVISIONAL numbers.
 */
export const STAR_ESCORT = 250;
/**
 * The superweapons, in the order the Empire comes to them. `escort`: population beside it. `ready`: the share of it that must be
 * there before it sets out, and `least`: the share that will do after ESCORT_WAIT. `regroup`: short of that away from a station
 * of its own, it goes back to one. `commander`: the hero aboard, who dies with it (`turns`: or, by VADER_TURNS, joins the Rebels).
 */
export const SUPERWEAPONS = [
  {
    id: 'deathStar',
    type: 'Death_Star',
    sites: ['The_Maw_GC', 'Byss_GC'],
    escort: STAR_ESCORT,
    ready: 0.75,
    least: 0.5,
    regroup: true,
    commander: 'tarkin',
    phase: 'empire',
    once: true
  },
  {
    id: 'deathStar2',
    type: 'Death_Star_II',
    sites: ['Byss_GC', 'Endor_GC'],
    escort: SUPERWEAPON_ESCORT,
    ready: 0.5,
    least: 0,
    commander: 'vader',
    turns: true,
    phase: 'empire',
    after: 'deathStar',
    once: true
  },
  { id: 'galaxyGun', type: 'Galaxy_Gun_E', sites: ['Byss_GC'], escort: 0, phase: 'darkEmpire', stays: true }
];
/** Decision 231: the chance Vader outlives the second Death Star as a hero of the Rebels. PROVISIONAL. */
export const VADER_TURNS = 0.25;
export const GUN_SHOT = 'GG_Bullet_E';
/** Who builds them: the Empire only. */
export const SUPERWEAPON_SIDE = 'EMPIRE';
/** Whose planets a superweapon fires on, first to last (§4.2.1 steps 3 and 4). PROVISIONAL: no others. */
export const TARGET_ORDER = ['REBELALLIANCE', 'CRIMINALUNDERWORLD', 'CIS'];
/** A planet worth destroying earns at least this a cycle, or has a shipyard. */
export const WORTH_CREDITS = 1000;
/** How long a built superweapon waits for its full escort (galactic seconds). PROVISIONAL. */
export const ESCORT_WAIT = 600;
/** A strike given up when the orbit never clears for this long. */
export const STRIKE_PATIENCE = 1200;
/** Galactic seconds from one shot of the Galaxy Gun to the next, and the warning before each (decision 196). */
export const GUN_EVERY = 600;
export const GUN_WARNING = 120;
/** How deep the site's own prerequisites are followed (a heavy yard needing a light one, and so on). */
const PREP_DEPTH = 3;

const tokens = raw =>
  (raw || [])
    .join(',')
    .split(',')
    .map(group =>
      group
        .split('|')
        .map(n => n.trim())
        .filter(Boolean)
    )
    .filter(g => g.length);

/** The engine calls this module makes, replaceable in tests. */
export const ENGINE = {
  type: name => db.type(name),
  typeBlocked: aiTypeBlocked,
  productionBlock: aiProductionBlock,
  queue: queueAIProduction,
  stations: stationTypes,
  isStation: t => forceKind(t) === 'station',
  slotFor,
  activate: activateSlot,
  gunLands,
  darkTypes: () => applyWarTypes(db, DARK_EMPIRE_TYPES)
};

/**
 * What stands between the side and a superweapon: 'available' (to save for), or why not
 * ('side', 'phase', 'order', 'tech', 'site', 'built', 'queued'). Pure: `status` gives each
 * superweapon's { alive, queued, built } and `site` the site the side holds (or null).
 */
export function gate(w, { faction, darkEmpire, tech, typeTech, typeBlocked, status, site }) {
  if (key(faction) !== SUPERWEAPON_SIDE) return 'side';
  if ((w.phase === 'darkEmpire') !== !!darkEmpire) return 'phase';
  if (w.after) {
    const first = status[w.after] || {};
    // the Death Star II comes only once the first is destroyed: built, and neither alive nor queued
    if (!(first.built && !first.alive && !first.queued)) return 'order';
  }
  const own = status[w.id] || {};
  // each Death Star is built once (§4.2.1 steps 3 and 5; Remake's lifetime limit says the same)
  if (own.alive || (w.once && own.built)) return 'built';
  if (own.queued) return 'queued';
  if ((tech || 0) < typeTech || typeBlocked) return 'tech';
  if (!site) return 'site';
  return 'available';
}

/** The planet's worth as a target, or 0: economic (WORTH_CREDITS) or with a shipyard. */
export function targetWorth(planet) {
  if (!planet || planet.destroyed || planet.background || planet.warPlaceholder) return 0;
  const credits = planetCreditValue(planet) || 0;
  const yard = (planet.orbitalStructures || []).some(u => !u.dead && /SHIPYARD/i.test(u.type?.name || ''));
  if (credits < WORTH_CREDITS && !yard) return 0;
  return credits + (yard ? WORTH_CREDITS : 0);
}

/**
 * The best target from `from`: the first owner in TARGET_ORDER with any target, then the best
 * worth for the distance. `dist` is a Map planet -> hops; `can(p)` says whether the planet's orbit
 * can be won or is already clear. Returns { p, worth, hops } or null.
 */
export function pickTarget(g, faction, dist, can, { range = Infinity } = {}) {
  for (const owner of TARGET_ORDER) {
    let best = null;
    for (const [p, d] of dist) {
      if (d === 0 || d > range) continue;
      const planet = g.planets[p];
      if (key(planet.owner) !== owner) continue;
      const worth = targetWorth(planet);
      if (!worth || !can(p)) continue;
      const score = worth / (1 + 0.5 * d);
      if (!best || score > best.score || (score === best.score && p < best.p)) best = { p, worth, hops: d, score };
    }
    if (best) return best;
  }
  return null;
}

export function createSuperweapons(ai, { engine = ENGINE } = {}) {
  const g = ai.g;
  // The Dark Empire phase (decisions 70 and 71), begun by war/darkempire.js.
  ai.darkEmpire ||= () => ai.ending?.dark !== undefined;
  let darkTypes = false;
  const byName = new Map(g.planets.map(p => [key(p.name), p]));
  const typeOf = w => engine.type(w.type);
  const log = (side, what) => {
    ai.goalEvents?.push({ time: Math.round(ai.time), faction: side.faction, ...what });
    if (ai.goalEvents?.length > 200) ai.goalEvents.shift();
  };
  /** Whether the side is in the Dark Empire phase; its type values are set the first time it is. */
  const darkPhase = side => {
    const dark = !!ai.darkEmpire(side);
    if (dark && !darkTypes) {
      engine.darkTypes();
      darkTypes = true;
    }
    return dark;
  };
  const held = (side, p) => !!p && key(p.owner) === key(side.faction) && !p.destroyed && !p.warPlaceholder;

  /** Every job of the side's of this type in any queue. */
  const jobsOf = (side, t) => {
    const out = [];
    for (const p of g.planets)
      for (const list of Object.values(p.production || {}))
        for (const q of list) if (q.type === t && key(q.owner) === key(side.faction)) out.push({ q, p });
    return out;
  };
  const recordType = r => r.carries || r.type;

  /** Each superweapon's { alive, queued, built } for the side. */
  function status(side, player, at) {
    const out = {};
    for (const w of SUPERWEAPONS) {
      const t = typeOf(w);
      if (!t) continue;
      let alive = false;
      for (const { record } of at.values()) if (recordType(record) === t) alive = true;
      out[w.id] = { alive, queued: jobsOf(side, t).length > 0, built: (player.builtCounts?.[t.name] || 0) > 0 };
    }
    return out;
  }

  /** Where the side would build w: the site it is already saving for while it holds it, else the first it holds (decision 216). */
  const siteOf = (side, w) => {
    const sites = w.sites.map(n => byName.get(key(n))).filter(p => held(side, p));
    return (side.saving?.id === w.id && sites.find(p => p.name === side.saving.site)) || sites[0] || null;
  };

  /**
   * Readies the site for type t with what `budget()` allows: the next station level, then each
   * special structure group with none of its alternatives there. Returns the reason it isn't ready
   * yet, or null once the engine would build t there.
   */
  function prepare(side, q, site, t, budget, depth = 0) {
    const why = engine.productionBlock(g, site.index, side.faction, t);
    if (!why || depth >= PREP_DEPTH) return why;
    const queuedHere = test => Object.values(site.production || {}).some(list => list.some(j => test(j.type)));
    const level = t.num('Required_Star_Base_Level', 0);
    if ((site.spaceLevel || 0) < level) {
      if (queuedHere(engine.isStation)) return why;
      const next = engine
        .stations(side.faction)
        .find(
          s =>
            s.num('Base_Level', 0) > (site.spaceLevel || 0) &&
            !engine.typeBlocked(g, side.faction, s) &&
            !engine.productionBlock(g, site.index, side.faction, s)
        );
      if (next && next.num('Build_Cost_Credits', 0) <= budget()) {
        const job = engine.queue(g, site.index, side.faction, next);
        if (job) {
          q.unpaid += job.cost;
          log(side, { event: 'superweapon-site', planet: site.name, build: next.name });
        }
      }
      return why;
    }
    for (const group of tokens(t.raw('Required_Special_Structures'))) {
      const names = group.map(key);
      const there = (site.orbitalStructures || []).some(u => !u.dead && names.includes(key(u.type?.name)));
      if (there || queuedHere(x => names.includes(key(x.name)))) continue;
      const s = group
        .map(n => engine.type(n))
        .find(x => x && x.list('Affiliation').some(a => key(a.trim()) === key(side.faction)) && !engine.typeBlocked(g, side.faction, x));
      if (!s) continue;
      if (engine.productionBlock(g, site.index, side.faction, s)) {
        prepare(side, q, site, s, budget, depth + 1);
        continue;
      }
      if (s.num('Build_Cost_Credits', 0) > budget()) continue;
      const job = engine.queue(g, site.index, side.faction, s);
      if (job) {
        q.unpaid += job.cost;
        log(side, { event: 'superweapon-site', planet: site.name, build: s.name });
      }
    }
    return engine.productionBlock(g, site.index, side.faction, t);
  }

  /**
   * Called by spending.js after research: readies the site and queues the superweapon once it can
   * be paid in full, and returns what must stay saved for it (0 if nothing is being saved for).
   */
  ai.superweaponReserve = (side, player, q, owned, researchReserve, at = ai.index(side)) => {
    if (key(side.faction) !== SUPERWEAPON_SIDE) return 0;
    const dark = darkPhase(side);
    const st = status(side, player, at);
    for (const w of SUPERWEAPONS) {
      const t = typeOf(w);
      if (!t) continue;
      const site = siteOf(side, w);
      const why = gate(w, {
        faction: side.faction,
        darkEmpire: dark,
        tech: player.tech,
        typeTech: t.num('Tech_Level', 0),
        typeBlocked: engine.typeBlocked(g, side.faction, t),
        status: st,
        site
      });
      if (why !== 'available') continue;
      const cost = t.num('Build_Cost_Credits', 0);
      const budget = () => player.credits - q.unpaid - researchReserve;
      const blocked = prepare(side, q, site, t, budget);
      const saving = (side.saving ||= {});
      if (saving.id !== w.id) {
        side.saving = { id: w.id, since: ai.time, site: site.name };
        log(side, { event: 'superweapon-saving', weapon: t.name, site: site.name, cost });
      } else if (saving.site !== site.name) {
        saving.site = site.name; // the old site fell: the saving goes on for the backup
        log(side, { event: 'superweapon-moved', weapon: t.name, site: site.name });
      }
      side.saving.blocked = blocked || null;
      if (!blocked && cost <= budget()) {
        const job = engine.queue(g, site.index, side.faction, t);
        if (job) {
          const fleet = ai.newFleet(side, 'superweapon', site.index, {
            weapon: w.id,
            weaponType: t.name,
            cap: w.escort + t.num('Population_Value', 0),
            split: w.escort ? ai.fleetsOf(side, 'main')[0]?.split : null
          });
          job.warFleet = fleet.id;
          job.warSuperweapon = w.id;
          q.unpaid += job.cost;
          log(side, { event: 'superweapon-queued', weapon: t.name, site: site.name, saved: Math.round(ai.time - side.saving.since) });
          side.saving = null;
          return 0;
        }
      }
      return cost;
    }
    side.saving = null;
    return 0;
  };

  /**
   * The planet a superweapon is being built at or saved for, or -1: a main fleet guards it and its garrison is paid for
   * ahead of the saving (decision 215, fighting.js and spending.js).
   */
  ai.superweaponSite = side => {
    if (key(side.faction) !== SUPERWEAPON_SIDE) return -1;
    const building = g.planets.find(
      p =>
        held(side, p) &&
        Object.values(p.production || {}).some(list => list.some(j => j.warSuperweapon && key(j.owner) === key(side.faction)))
    );
    if (building) return building.index;
    if (!SUPERWEAPONS.some(w => w.id === side.saving?.id)) {
      // built, and waiting for its escort (decision 227)
      const waiting = ai.fleetsOf(side, 'superweapon').find(f => f.gathering && held(side, g.planets[f.home]));
      return waiting ? waiting.home : -1;
    }
    const site = byName.get(key(side.saving.site));
    return held(side, site) ? site.index : -1;
  };

  ai.prepareSite = prepare; // the Star Forge's site is readied the same way (starforge.js)

  // ---- using them ----------------------------------------------------------------------------

  const tools = () => ai.fightTools;
  /** Where a record is parked: planet index, or -1 in flight / -3 gone. */
  const whereIs = (at, nid) => {
    const w = at.get(nid);
    if (!w) return -3;
    return w.fleet.leg ? -1 : w.fleet.planet;
  };
  const weaponOf = (fleet, at) => {
    for (const nid of fleet.members) {
      const w = at.get(nid);
      if (w && recordType(w.record).name === fleet.weaponType) return { nid, ...w };
    }
    return null;
  };
  /** Non-allied, visible ships in orbit of p (what keeps a planet from being fired on). */
  const contested = (side, p) =>
    g.fleets.some(f => f.planet === p && !f.leg && !allied(side.faction, f.owner) && !hidden(f) && f.units.some(u => !u.dead));
  const foeAt = (side, p) => {
    const t = tools();
    const owner = g.planets[p].owner;
    return t.attackers(p, side.faction) + (allied(side.faction, owner) ? 0 : t.stationPower(p));
  };
  const clearDoom = fleet => {
    const p = fleet.task?.target;
    if (Number.isInteger(p) && g.planets[p]?.warDoomed) delete g.planets[p].warDoomed;
  };
  /** The nearest planet of the side with a station and no enemies there, from p. */
  function shelter(side, p) {
    const dist = ownReach(g, side.faction, p);
    let best = null;
    for (const [q, d] of dist) {
      const planet = g.planets[q];
      if (q === p || key(planet.owner) !== key(side.faction) || !(planet.spaceLevel > 0)) continue;
      if (tools().attackers(q, side.faction) > 0) continue;
      if (best === null || d < dist.get(best)) best = q;
    }
    return best;
  }

  /**
   * Decisions 227 and 230: the hero who goes with it is aboard from the day it is built, wherever they were, lost ships of
   * theirs included; one lost beside it later comes back to it. Not while either is in a battle, or it is in flight.
   */
  function command(side, fleet, w, weapon, at) {
    fleet.commanderNid = null;
    if (!w.commander) return;
    const busy = p => !!ai.game?.warZones?.at(p),
      its = u => isHeroShip(recordType(u).name, w.commander),
      // (as it is now: an earlier move this think may have put it in another fleet than `at` names)
      star = g.fleets.find(f => f.units.includes(weapon.record)) || weapon.fleet;
    const found = [...at].find(([, x]) => its(x.record));
    if (!found) {
      if (fleet.boarded || star.leg) return;
      // lost before it was built: back at once (heroships.js), and aboard on the next look
      for (const p of g.planets) if (p.killedHeroes) p.killedHeroes = p.killedHeroes.filter(e => !isHeroShip(e.type, w.commander));
      if (ai.heroShips) ai.heroShips.gone[w.commander] = -1e9;
      return;
    }
    const [nid, x] = found;
    if (star.leg || (x.fleet !== star && (busy(star.planet) || (!x.fleet.leg && busy(x.fleet.planet))))) {
      if (fleet.members.has(nid)) fleet.commanderNid = nid;
      return;
    }
    for (const f of side.fleets.values()) if (f !== fleet) f.members.delete(nid);
    fleet.members.add(nid);
    fleet.commanderNid = nid; // (heroes.js leaves him be)
    if (x.fleet.leg || x.fleet.planet !== star.planet) {
      // (where the record is now: an earlier move this think may have taken it out of the fleet `at` names)
      const from = g.fleets.find(f => f.units.includes(x.record));
      if (!from) return;
      from.units = from.units.filter(u => u !== x.record);
      if (!from.units.length) g.fleets.splice(g.fleets.indexOf(from), 1);
      star.units.push(x.record);
      at.set(nid, { record: x.record, fleet: star });
      if (ai.game?.story) ai.game.story.objectCache = null;
      ai.invalidate?.();
      ai.game?.syncFleetViews?.();
    }
    if (!fleet.boarded) {
      fleet.boarded = true;
      log(side, { event: 'with the Death Star', target: recordType(x.record).name });
    }
  }

  /** A Death Star's turn: retreat, strike, fire, pick the next target. */
  function deathStar(side, fleet, weapon, all, w) {
    const t = tools();
    // (each time, in flight too: a save doesn't keep the mark)
    if (fleet.task?.kind === 'strike' && !g.planets[fleet.task.target].destroyed) g.planets[fleet.task.target].warDoomed = side.faction;
    delete fleet.shutIn;
    const pos = whereIs(all, weapon.nid);
    if (pos < 0) return; // in flight
    // only what is with it fights and flies with it; the rest catches up at its base (spending.js gather)
    const at = new Map([...all].filter(([nid, x]) => fleet.members.has(nid) && !x.fleet.leg && x.fleet.planet === pos));
    const mine = t.fleetPower(fleet, at);
    // losing: withdraw like any fleet (decision 43)
    const foe = foeAt(side, pos);
    if (foe > 0 && odds(mine, foe) < RETREAT_ODDS && fleet.task?.kind !== 'retreat') {
      const back = shelter(side, pos);
      if (back !== null && ai.moveFleet(side, fleet, back, at)) {
        clearDoom(fleet);
        fleet.home = back;
        fleet.task = { kind: 'retreat', target: back, since: ai.time };
        side.superweaponRetreats = (side.superweaponRetreats || 0) + 1;
        log(side, { event: 'superweapon-retreat', weapon: fleet.weaponType, from: g.planets[pos].name, to: g.planets[back].name });
        return;
      }
    }
    const task = fleet.task;
    if (task?.kind === 'retreat' || task?.kind === 'regroup') {
      if (pos === task.target || ai.time - task.since > STRIKE_PATIENCE) fleet.task = null;
      return;
    }
    if (task?.kind === 'strike') {
      const planet = g.planets[task.target];
      if (planet.destroyed || allied(side.faction, planet.owner)) {
        clearDoom(fleet);
        fleet.task = null;
      } else if (pos === task.target) {
        planet.warDoomed = side.faction;
        const slot = engine.slotFor(ai.game, weapon.record, planet, side.faction);
        if (slot?.code === 6 && engine.activate(ai.game, weapon.record, planet, side.faction)) {
          delete planet.warDoomed;
          side.planetsDestroyed = (side.planetsDestroyed || 0) + 1;
          log(side, { event: 'superweapon-fired', weapon: fleet.weaponType, planet: planet.name, owner: task.owner });
          fleet.fired = (fleet.fired || 0) + 1; // what sets the others after it (starhunt.js)
          fleet.firedOwner = task.owner;
          fleet.home = pos;
          fleet.task = null;
        } else if (ai.time - task.since > STRIKE_PATIENCE) {
          clearDoom(fleet);
          fleet.task = null;
        }
        return;
      } else {
        planet.warDoomed = side.faction;
        // caught in a battle on the way: no fleet can leave one, so it goes on once that is over
        if (ai.game?.warZones?.at(pos)) return;
        // parked somewhere else (bounced, or stopped on the way): go on, or give it up
        if (ai.time - task.since > STRIKE_PATIENCE || !ai.moveFleet(side, fleet, task.target, at, STATUS.ENEMY_UNDEFENDED)) {
          clearDoom(fleet);
          fleet.task = null;
        }
        return;
      }
    }
    if (fleet.task) return;
    // ready: enough of the escort with it, or it has waited long enough for a smaller one
    fleet.readySince ??= ai.time;
    let escort = 0;
    for (const nid of fleet.members) {
      if (nid === weapon.nid || whereIs(at, nid) !== pos) continue;
      escort += recordType(at.get(nid).record).num('Population_Value', 0);
    }
    const escortCap = Math.max(0, (fleet.cap || 0) - recordType(weapon.record).num('Population_Value', 0));
    const late = ai.time - fleet.readySince >= ESCORT_WAIT;
    fleet.gathering = escort < (late ? w.least : w.ready) * escortCap;
    if (fleet.gathering) {
      if (!w.regroup) return;
      const here = g.planets[pos],
        // (a world it destroyed will do, as for shelter(): it flew between two of those without end)
        safe = key(here.owner) === key(side.faction) && here.spaceLevel > 0 && !(t.attackers(pos, side.faction) > 0);
      if (safe) {
        fleet.home = pos; // new ships come to it here (its base may have been lost, and it driven from there: they went on waiting for that)
        return;
      }
      const back = shelter(side, pos);
      if (back !== null) {
        if (!ai.moveFleet(side, fleet, back, at)) return;
        fleet.home = back;
        fleet.readySince = null;
        fleet.task = { kind: 'regroup', target: back, since: ai.time };
        log(side, { event: 'superweapon-regroup', weapon: fleet.weaponType, from: here.name, to: g.planets[back].name });
        return;
      }
      if (!late) return; // (nowhere to go: it makes do with what it has)
      fleet.gathering = false;
    }
    const dist = ownReach(g, side.faction, pos);
    const best =
      pickTarget(g, side.faction, dist, p => odds(mine, t.defence(p, side.faction)) >= STRIKE_ODDS) ||
      ai.breakoutTarget?.(side, mine, dist, odds, STRIKE_ODDS);
    if (!best) {
      fleet.shutIn = pos; // its side opens a way (breakout.js, decision 384)
      return;
    }
    if (!ai.moveFleet(side, fleet, best.p, at, STATUS.ENEMY_UNDEFENDED)) return;
    const planet = g.planets[best.p];
    planet.warDoomed = side.faction;
    fleet.task = { kind: 'strike', target: best.p, owner: planet.owner, since: ai.time, from: pos };
    fleet.readySince = null;
    log(side, { event: 'superweapon-strike', weapon: fleet.weaponType, planet: planet.name, owner: planet.owner, hops: best.hops });
  }

  /** The Galaxy Gun's turn (decisions 196 and 233): it aims, warns, fires, and the shot lands (galaxygun.js). */
  function galaxyGun(side, fleet, weapon, at, player, q) {
    const pos = whereIs(at, weapon.nid);
    if (pos < 0) return;
    const random = () => nextRandom((ai.random ||= { seed: 0x9e3779b9 })),
      busy = p => !!ai.game?.warZones?.at(p),
      report = (event, shot, more) => log(side, { event, weapon: GUN_SHOT, kind: shot.kind, planet: g.planets[shot.p].name, ...more });
    // on its way: it lands on what is there then. A battle there is fought out first
    const flying = fleet.flying;
    if (flying && ai.time >= flying.at && (flying.kind === 'world' || !busy(flying.p))) {
      fleet.flying = null;
      const out = engine.gunLands(ai.game, g, flying, random, { by: side.faction, held: contested(side, flying.p) });
      if (flying.kind === 'world' && out.hit) {
        side.planetsDestroyed = (side.planetsDestroyed || 0) + 1;
        fleet.nextWorld = ai.time + GUN_WORLD_EVERY;
      }
      report(out.hit ? 'superweapon-hit' : 'superweapon-missed', flying, { lost: out.lost, die: out.die });
      ai.game?.warGunLanded?.(g.planets[flying.p], flying.kind, out);
    }
    if (pos !== fleet.home) {
      ai.moveFleet(side, fleet, fleet.home, at);
      return;
    }
    const shot = engine.type(GUN_SHOT);
    if (!shot) return;
    // projectiles: companies in transports, which the AI's index of ships leaves out
    let ready = null;
    for (const f of g.fleets)
      if (key(f.owner) === key(side.faction) && !f.leg) for (const u of f.units) if (!u.dead && recordType(u) === shot) ready ||= { f, u };
    if (!ready) {
      if (jobsOf(side, shot).length || engine.typeBlocked(g, side.faction, shot)) return;
      if (shot.num('Build_Cost_Credits', 0) > player.credits - q.unpaid) return;
      const job = engine.queue(g, pos, side.faction, shot);
      if (job) q.unpaid += job.cost;
      return;
    }
    if (fleet.flying || ai.time < (fleet.nextShot || 0) - GUN_WARNING) return;
    // ships in a world's orbit by now save it (the engine's own rule); a target gone or in a battle is given up too
    const aim = fleet.aim && { kind: 'world', ...fleet.aim };
    if (aim && (!gunStands(g, aim) || busy(aim.p) || (aim.kind === 'world' && contested(side, aim.p)))) {
      report('superweapon-foiled', aim);
      fleet.aim = null;
    }
    if (!fleet.aim) {
      const next = gunAim(g, random, {
        busy,
        worlds: ai.time >= (fleet.nextWorld || 0),
        world: () => pickTarget(g, side.faction, farFrom(pos), p => !contested(side, p) && !busy(p))
      });
      if (!next) return;
      fleet.aim = { ...next, at: ai.time + GUN_WARNING };
      report('superweapon-aim', next);
      ai.game?.warGunAimed?.(g.planets[next.p], GUN_WARNING, next.kind);
      return;
    }
    if (ai.time < aim.at) return;
    ready.u.dead = true; // spent
    ready.f.units = ready.f.units.filter(u => u !== ready.u);
    g.fleets = g.fleets.filter(f => f.units.length);
    fleet.aim = null;
    fleet.nextShot = ai.time + GUN_EVERY;
    fleet.flying = { kind: aim.kind, p: aim.p, owner: aim.owner, at: ai.time + GUN_FLIGHT };
    report('superweapon-shot', aim);
    ai.game?.warGunFired?.(g.planets[aim.p], aim.kind);
  }

  /** Lanes from a world to every other, whoever holds them. */
  function farFrom(from) {
    const d = new Map([[from, 0]]);
    for (const p of d.keys())
      for (const l of g.links[p] || []) if (!d.has(l.to) && !g.planets[l.to].warPlaceholder) d.set(l.to, d.get(p) + 1);
    return d;
  }

  return function superweapons({ side, at }) {
    if (key(side.faction) !== SUPERWEAPON_SIDE || !tools()) return;
    const player = ai.player(side.faction);
    if (!player) return;
    let q = null;
    for (const fleet of ai.fleetsOf(side, 'superweapon')) {
      const weapon = weaponOf(fleet, at);
      if (!weapon) {
        const t = engine.type(fleet.weaponType);
        const coming = t && jobsOf(side, t).length > 0;
        if (!coming && !fleet.pendingRecords?.length) {
          // lost, or its order never went through: the escort stays where it is, unclaimed
          clearDoom(fleet);
          side.fleets.delete(fleet.id);
          if (fleet.armed) {
            log(side, { event: 'superweapon-lost', weapon: fleet.weaponType });
            // decision 230: its commander dies with it, for good (heroships.js)
            const lost = SUPERWEAPONS.find(x => x.id === fleet.weapon);
            if (lost?.commander) {
              const s = (ai.ending ||= {}),
                rebels = g.planets.some(p => key(p.owner) === 'REBELALLIANCE' && !p.destroyed && !p.warPlaceholder);
              s[lost.commander] = ai.time;
              if (lost.turns && rebels && nextRandom((ai.random ||= { seed: 0x9e3779b9 })) < VADER_TURNS) {
                s.redeemed = ai.time;
                log(side, { event: 'superweapon-redeemed', target: lost.commander });
              }
              ai.game?.warStarLost?.(lost.commander, s.redeemed !== undefined);
            }
          }
        }
        continue;
      }
      if (!fleet.armed) {
        fleet.armed = true;
        log(side, { event: 'superweapon-built', weapon: fleet.weaponType, planet: g.planets[whereIs(at, weapon.nid)]?.name });
      }
      const w = SUPERWEAPONS.find(x => x.id === fleet.weapon);
      if (w) command(side, fleet, w, weapon, at);
      if (w?.stays) {
        if (!darkPhase(side)) continue;
        q ||= { unpaid: unpaidOf(side) };
        galaxyGun(side, fleet, weapon, at, player, q);
      } else if (w) {
        fleet.cap = w.escort + recordType(weapon.record).num('Population_Value', 0); // (a war begun before 227)
        deathStar(side, fleet, weapon, at, w);
      }
    }
  };

  function unpaidOf(side) {
    let n = 0;
    for (const p of g.planets)
      for (const list of Object.values(p.production || {}))
        for (const q of list) if (q.ai && key(q.owner) === key(side.faction)) n += Math.max(0, q.cost - (q.paid || 0));
    return n;
  }
}
