// Galactic War fork (GPL-3.0-or-later): the Global AI's spending (GLOBAL_AI_PLAN.md, slice 3).
//
// One behaviour, run each time a side thinks (warai.js):
// 1. Research, once the war pace's time gate for the next level is open (decision 88), ahead of
//    everything else (decision 64). A faction more than one level behind the leader pays 25% less.
// 2. War fleets are formed (main and sector fleets; garrisons on every planet held), then refilled
//    in order: leader, main, sector, garrisons (decision 86). Garrisons are only looked at when
//    their planet's turn in the five-minute cycle comes round.
// 3. Each refill picks the ship class furthest below the fleet's preset split (decision 85), then
//    the role within that class furthest below its target (decision 125, ROLE_TARGETS): fighters
//    are interceptors or bombers, line ships escorts (anti-fighter) or frigates (anti-ship), and
//    capitals line capitals or carriers. Roles come from the game's own data: a hull's weights in
//    the autoresolve counter table against small craft and against ships, body and hangar
//    together, and for capitals the share of their power in their hangar.
// 4. Among the affordable, buildable hulls of that role, it takes the one scoring best: strength
//    per population times how well it counters the enemies near the fleet's home (the counter
//    table against the enemy ships and stations within MIX_HOPS, or the whole galaxy's when
//    none are near). No hull may be more than HULL_CAP of its class in the fleet; a hull over it
//    is skipped while any other can be built. Sector fleets and garrisons sometimes take a lesser
//    hull instead. The ship is built at the side's capable planet nearest the fleet and flies out.
// Pirates and the Independent Forces keep garrisons only (decision 89).
import { FORGE, forgeTakes, hasForge } from './starforge.js';
import { db } from '../../../gamedata.js';
import { forceKind } from '../../galaxy.js';
import { strategicCategories, strategicPower } from '../../galacticforces.js';
import { contrastWeight } from '../../galacticautoresolve.js';
import { enemy, hidden } from '../../galacticrelation.js';
import { planetCreditValue } from '../../planetstats.js';
import { playerIncome } from '../../galacticeconomy.js';
import { aiTypeBlocked, aiProductionBlock, queueAIProduction, techAdvance } from '../../galacticproduction.js';
import { isHeroType } from '../factions.js';
import { REBEL_BASES } from '../rebelcapitals.js';
import { mayBypass, stepsFrom } from '../bypass.js';
import { hostilePlace } from '../../airoute.js';
import { createOrbitals } from './orbitals.js';

import { MEGA_SHORTFALL, isMega, isPrimaryMega, isSuperweapon, megaAllowed, megaCount } from './megaships.js';

const key = x => String(x || '').toUpperCase();

/** Shares of a fleet's population by class: fighters, line (corvettes and frigates), capitals. */
export const PRESETS = {
  fighterScreen: { fighter: 0.55, line: 0.3, capital: 0.15 },
  balanced: { fighter: 0.25, line: 0.4, capital: 0.35 },
  lineOfBattle: { fighter: 0.1, line: 0.25, capital: 0.65 },
  garrison: { fighter: 0.2, line: 0.6, capital: 0.2 }
};
const CLASSES = ['fighter', 'line', 'capital'];
const blend = (a, b, w) => Object.fromEntries(CLASSES.map(c => [c, a[c] * (1 - w) + b[c] * w]));

/**
 * Main-fleet splits per side. Majors field one of each preset, pulled toward their lean; minor
 * factions stay near Balanced, one leaning lighter and one heavier (decision 85).
 */
const LEAN = { EMPIRE: 'lineOfBattle', REBELALLIANCE: 'fighterScreen', CRIMINALUNDERWORLD: 'balanced' };
const LEAN_WEIGHT = 0.3;
const MINOR_DRIFT = 0.3;
export function mainSplits(faction, major) {
  if (key(faction) === 'SITH') return [PRESETS.lineOfBattle]; // decision 244: their squadrons are weak for their population
  if (!major)
    return [blend(PRESETS.balanced, PRESETS.fighterScreen, MINOR_DRIFT), blend(PRESETS.balanced, PRESETS.lineOfBattle, MINOR_DRIFT)];
  const lean = PRESETS[LEAN[key(faction)] || 'balanced'];
  return ['fighterScreen', 'balanced', 'lineOfBattle'].map(p => blend(PRESETS[p], lean, LEAN_WEIGHT));
}

/** How many fleets of each kind a side forms (decisions 61 and 63; the leader fleet is slice 5). */
export const FLEET_COUNTS = { major: { main: 4, sector: 4 }, minor: { main: 3, sector: 3 } };
/** Decision 237: the Mandalorians' crusade has a fourth main fleet. Decision 244: the poor Sith fill two, not three that stand half empty. */
const MORE_FLEETS = { MANDALORIANS: { main: 4 }, SITH: { main: 2 } };
/** Decision 242: a side cut in two bases its main fleets at these worlds in turn, while it holds them, not all at its capital. */
export const MAIN_SEATS = { REBELALLIANCE: REBEL_BASES };

/** Garrison size: 20 population, +15 per tech level, +up to 30 by planet value, at most 100. */
export const garrisonCap = (tech, value) => Math.min(100, Math.round(20 + 15 * tech + 30 * Math.max(0, Math.min(1, value))));

/** Chance a sector fleet or garrison takes an older hull, and how far down the list it may go. */
export const OLD_HULL_CHANCE = 0.3;
const OLD_HULL_DEPTH = 4;
/** At most this many items waiting in one planet's queue before the AI builds elsewhere. */
const QUEUE_DEPTH = 3;
/**
 * New ships a side queues each time it thinks: at least 4, and squadrons and small ships up to this population (decision 274: a
 * side that buys cheap squadrons ran into a limit of four ships nearly every time, and never came to its stations and yards).
 */
const ORDERS_PER_THINK = 4;
const POP_PER_THINK = 60;
const MOST_PER_THINK = 12;
/** Decision 274: a class this far over its share of a fleet waits, while a hull of the class it lacks costs under this many payments. */
const OVER_SHARE = 0.1;
/** Decision 275: a side with this many worlds or fewer keeps the raise for being short of money while it saves for a superweapon. */
const FEW_WORLDS = 6;
const WORTH_WAITING = 3;
/** Station orders a side places per think, of each kind (first stations, upgrades). */
const STATIONS_PER_THINK = 2;

/**
 * A hull's class. Squadrons are fighters, except Remake's corvettes, which the engine fields as
 * one-ship squadrons: decision 85 counts corvettes with the frigates, as line ships.
 */
const SMALL_CRAFT = ['FIGHTER', 'INTERCEPTOR', 'BOMBER', 'GUNSHIP'];
export function shipClass(t) {
  if (forceKind(t) === 'squadron') {
    const s = strategicCategories(t);
    return (s.has('CORVETTE') || s.has('ESCORTCORVETTE')) && !SMALL_CRAFT.some(x => s.has(x)) ? 'line' : 'fighter';
  }
  const c = t.categories();
  return ['CAPITAL', 'DREADNOUGHT', 'CRUISER', 'BATTLECRUISER'].some(x => c.has(x)) ? 'capital' : 'line';
}
const power = t => strategicPower(t) || t.num('Build_Cost_Credits', 0);

/**
 * Decision 125: each class's roles and their target shares of the class's population.
 * PROVISIONAL: tune in soaks. A role with no hull the side can build this time is left out and
 * the others share its target.
 */
export const ROLE_TARGETS = {
  fighter: { interceptor: 0.5, bomber: 0.5 },
  line: { escort: 0.4, frigate: 0.6 },
  capital: { line: 0.75, carrier: 0.25 }
};
/** No single hull more than this share of its class in one fleet (decision 125). */
export const HULL_CAP = 0.4;
/** A capital with at least this share of its power in its hangar is a carrier. PROVISIONAL. */
export const CARRIER_SHARE = 0.15;
/** Enemies within this many hyperlane hops of a fleet's home are the ones it builds against. PROVISIONAL. */
export const MIX_HOPS = 2;
/** How strongly the counter match weighs against strength per population in a hull's score. PROVISIONAL. */
export const COUNTER_WEIGHT = 2;
/** Hulls below this share of their role's best strength per population are left out (freighters). PROVISIONAL. */
export const STRENGTH_FLOOR = 0.25;
// the counter table's rows for small craft and for ships, which tell a hull's role
const SMALL_ROWS = SMALL_CRAFT,
  SHIP_ROWS = ['CORVETTE', 'FRIGATE', 'DESTROYER', 'CAPITAL'];

/** The squadrons a hull carries, first and in reserve, at the highest tech that lists any. */
function hangar(t) {
  const out = [];
  for (const prefix of ['Starting_Spawned_Units_Tech_', 'Reserve_Spawned_Units_Tech_'])
    for (let i = 5; i >= 0; i--) {
      const v = t.list(prefix + i);
      if (!v.length) continue;
      for (let j = 0; j + 1 < v.length; j += 2) {
        const s = db.type(v[j].trim());
        if (s && +v[j + 1] > 0) out.push({ type: s, count: +v[j + 1] });
      }
      break;
    }
  return out;
}

const profiles = new WeakMap();
/**
 * How a hull fights: its body's and its hangar's power, and its weight in the counter table
 * against each row, the two weighted by power. Cached per hull and table.
 */
export function hullProfile(t, contrast) {
  let byTable = profiles.get(t);
  if (!byTable) profiles.set(t, (byTable = new WeakMap()));
  const table = contrast || EMPTY;
  if (byTable.has(table)) return byTable.get(table);
  const body = strategicPower(t) || power(t);
  const parts = [{ type: t, power: body }, ...hangar(t).map(s => ({ type: s.type, power: strategicPower(s.type) * s.count }))];
  const total = parts.reduce((n, p) => n + p.power, 0) || 1;
  const vs = new Map();
  for (const [row, list] of table) vs.set(row, parts.reduce((n, p) => n + p.power * contrastWeight(p.type, list), 0) / total);
  const mean = rows => {
    const have = rows.filter(r => vs.has(r));
    return have.length ? have.reduce((n, r) => n + vs.get(r), 0) / have.length : NaN;
  };
  const out = { vs, small: mean(SMALL_ROWS), ship: mean(SHIP_ROWS), carried: (total - body) / total };
  byTable.set(table, out);
  return out;
}
const EMPTY = new Map();

/**
 * A hull's role in its class (decision 125), from the counter table: better against small craft
 * than ships makes an interceptor or an escort, else a bomber or a frigate; a capital is a
 * carrier when CARRIER_SHARE of its power or more is in its hangar. Without a table, its categories.
 */
export function hullRole(t, cls, contrast) {
  const p = hullProfile(t, contrast);
  if (cls === 'capital') return p.carried >= CARRIER_SHARE ? 'carrier' : 'line';
  let screen;
  if (Number.isFinite(p.small) && Number.isFinite(p.ship)) screen = p.small >= p.ship;
  else {
    const c = strategicCategories(t);
    screen =
      cls === 'fighter' ? !c.has('BOMBER') && !c.has('GUNSHIP') : c.has('CORVETTE') || c.has('ESCORTCORVETTE') || c.has('ANTIFIGHTER');
  }
  return cls === 'fighter' ? (screen ? 'interceptor' : 'bomber') : screen ? 'escort' : 'frigate';
}

const rows = new WeakMap();
/** The counter-table row a unit falls in: the first whose categories it has, as autoresolve buckets it. */
export function contrastRow(t, contrast) {
  if (!contrast?.size) return null;
  let byTable = rows.get(t);
  if (!byTable) rows.set(t, (byTable = new WeakMap()));
  if (byTable.has(contrast)) return byTable.get(contrast);
  const cats = strategicCategories(t);
  let row = null;
  for (const k of contrast.keys())
    if (k.split(/[\s,|]+/).some(n => cats.has(key(n)))) {
      row = k;
      break;
    }
  byTable.set(contrast, row);
  return row;
}

/** How well a hull counters an enemy mix (row -> power): its counter weights, weighted by the mix. */
export function counterScore(t, contrast, mix) {
  if (!mix?.size || !contrast?.size) return 1;
  const p = hullProfile(t, contrast);
  let n = 0,
    total = 0;
  for (const [row, pw] of mix) {
    n += pw * (p.vs.get(row) || 0);
    total += pw;
  }
  return total > 0 ? n / total : 1;
}

/**
 * The hulls of one class a fleet may take, in the order to try them (decision 125). `options` are
 * the catalogue entries it can afford and build; `have` is what the fleet holds and has queued:
 * class population, population by role and by hull name. Roles come furthest below target first;
 * within a role, by score. A hull already in the fleet that would go over HULL_CAP of the class
 * (counted against the larger of its population now and its target) is put after every hull
 * that doesn't, so it's taken only when nothing else can be. The first copy of a hull never is.
 * Returns { list, first }: the order, and how many lead it (the preferred role's hulls in the cap).
 */
export function rankHulls(options, { cls, contrast = null, mix = null, have, classTarget = 0, targets = ROLE_TARGETS[cls] }) {
  if (!options.length) return { list: [], first: 0 };
  const byRole = new Map();
  for (const s of options) {
    const r = hullRole(s.type, cls, contrast);
    (byRole.get(r) || byRole.set(r, []).get(r)).push(s);
  }
  // only the roles it can build this time share the class
  const roles = Object.keys(targets).filter(r => byRole.has(r));
  for (const r of byRole.keys()) if (!roles.includes(r)) roles.push(r);
  const sum = roles.reduce((n, r) => n + (targets[r] || 0), 0) || 1;
  const pop = have.classPop || 0;
  const gap = r => (have.roles?.[r] || 0) - ((targets[r] || 0) / sum) * pop;
  roles.sort((a, b) => gap(a) - gap(b) || (targets[b] || 0) - (targets[a] || 0));
  const over = s => {
    const held = have.hulls?.get(s.type.name) || 0;
    return held > 0 && held + s.pop > HULL_CAP * Math.max(pop + s.pop, classTarget);
  };
  const tiers = [[], [], []];
  roles.forEach((r, i) => {
    const list = byRole.get(r);
    const perPop = s => (s.power || 0) / Math.max(1, s.pop);
    const best = Math.max(...list.map(perPop)) || 1;
    const strong = list.filter(s => perPop(s) >= STRENGTH_FLOOR * best);
    const counters = new Map(strong.map(s => [s, counterScore(s.type, contrast, mix)]));
    const top = Math.max(...counters.values()) || 1;
    const score = s => (perPop(s) / best) * (counters.get(s) / top) ** COUNTER_WEIGHT;
    // ties keep catalogue order (strongest first): Array.prototype.sort is stable
    const ranked = strong.slice().sort((a, b) => score(b) - score(a));
    for (const s of ranked) tiers[over(s) ? 2 : i === 0 ? 0 : 1].push(s);
  });
  return { list: tiers.flat(), first: tiers[0].length || tiers[1].length || tiers[2].length };
}

const stationsByFaction = new Map();
/** The space stations a faction may build, by level. The engine picks the one level that fits. */
export function stationTypes(faction) {
  const k = key(faction);
  if (!stationsByFaction.has(k))
    stationsByFaction.set(
      k,
      [...db.types.values()]
        .filter(
          t => forceKind(t) === 'station' && t.num('Build_Cost_Credits', 0) > 0 && t.list('Affiliation').some(a => key(a.trim()) === k)
        )
        .sort((a, b) => a.num('Base_Level', 0) - b.num('Base_Level', 0))
    );
  return stationsByFaction.get(k);
}

const catalogues = new Map();
/** The ships a faction may ever build for its fleets: no heroes, no research, no structures. */
export function catalogue(faction) {
  const k = key(faction);
  if (!catalogues.has(k))
    catalogues.set(
      k,
      [...db.types.values()]
        .filter(
          t =>
            ['starship', 'squadron'].includes(forceKind(t)) &&
            !/^(SpecialStructure|MiscObject)$/i.test(t.tag) &&
            !/_ORBITAL_DUMMY$/i.test(t.name) &&
            t.num('Build_Cost_Credits', 0) > 0 &&
            t.num('Population_Value', 0) > 0 &&
            techAdvance(t) === 0 &&
            t.list('Affiliation').some(a => key(a.trim()) === k) &&
            !isHeroType(t)
        )
        .map(t => ({ type: t, cls: shipClass(t), pop: t.num('Population_Value', 0), power: power(t) }))
        .sort((a, b) => b.power - a.power)
    );
  return catalogues.get(k);
}

/** Hop distances from a planet over the hyperlanes. */
export function hops(g, from) {
  const d = new Map([[from, 0]]),
    queue = [from];
  while (queue.length) {
    const p = queue.shift();
    for (const l of g.links[p] || []) if (!d.has(l.to)) d.set(l.to, d.get(p) + 1), queue.push(l.to);
  }
  return d;
}

/**
 * Hop distances from a planet as far as the side's fleets can go without a fight: through its
 * own planets and any planet with no hostile station or enemy ships in orbit, which is what the
 * engine's AI routing lets them cross (airoute.js, ENEMY_UNDEFENDED). A hostile planet on the
 * edge is listed, as somewhere to strike, but not gone through. Cached per galactic moment.
 */
let reachMemo = { time: NaN, g: null, orbit: null, out: new Map() };
export function ownReach(g, faction, from) {
  if (reachMemo.time !== g.time || reachMemo.g !== g) {
    const orbit = new Map();
    for (const f of g.fleets) {
      if (f.leg) continue;
      (orbit.get(f.planet) || orbit.set(f.planet, []).get(f.planet)).push(f);
    }
    reachMemo = { time: g.time, g, orbit, out: new Map() };
  }
  const id = key(faction) + ':' + from;
  if (reachMemo.out.has(id)) return reachMemo.out.get(id);
  const blocked = p => {
    const planet = g.planets[p];
    // a destroyed planet is an asteroid field: a waypoint like any other (decision 116)
    if (planet.warPlaceholder || planet.restricted) return true;
    return key(planet.owner) !== key(faction) && hostilePlace(g, planet, faction, reachMemo.orbit);
  };
  const d = new Map([[from, 0]]),
    queue = [from];
  while (queue.length) {
    const p = queue.shift();
    if (p !== from && blocked(p)) continue;
    for (const l of g.links[p] || []) {
      if (d.has(l.to) || g.planets[l.to].warPlaceholder) continue;
      d.set(l.to, d.get(p) + 1);
      queue.push(l.to);
    }
  }
  reachMemo.out.set(id, d);
  return d;
}

/** A seeded random number generator whose state is saved with the AI. */
export function nextRandom(state) {
  let t = (state.seed = (state.seed + 0x6d2b79f5) >>> 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/**
 * The catalogue entries of one class a fleet could take now: they fit its room, the side may
 * build them, they're no superweapon (superweapons.js builds those) and the mega-ship limit allows
 * them; and of those, the ones it can afford. `pricey`: one it can't afford even with the saving.
 */
export function hullOptions(list, { cls, room, budget, unsaved = budget, faction, mega, blocked = () => false }) {
  const fits = list.filter(
    s => s.cls === cls && s.pop <= room && !blocked(s.type) && !isSuperweapon(s.type) && megaAllowed(faction, s.type, mega)
  );
  return {
    options: fits.filter(s => s.type.num('Build_Cost_Credits', 0) <= budget),
    pricey: fits.some(s => s.type.num('Build_Cost_Credits', 0) > unsaved),
    dear: fits.filter(s => s.type.num('Build_Cost_Credits', 0) > unsaved)
  };
}

/** Adds a queued hull to a fleet's orders in the side's queue summary. */
function coming(q, fleetId, type) {
  const f = q.byFleet.get(fleetId) || { pop: 0, types: new Map() };
  const pop = type.num('Population_Value', 0);
  f.pop += pop;
  f.types.set(type, (f.types.get(type) || 0) + pop);
  q.byFleet.set(fleetId, f);
}

/**
 * Which of the first `first` ranked hulls a fleet takes: the best, except that a sector fleet or
 * garrison now and then takes a lesser one (OLD_HULL_CHANCE, within OLD_HULL_DEPTH). Draws from
 * the AI's saved seed, so every peer picks the same.
 */
export function lesserPick(kind, first, state) {
  if (kind === 'main' || kind === 'leader' || !(nextRandom(state) < OLD_HULL_CHANCE)) return 0;
  return Math.floor(nextRandom(state) * Math.min(OLD_HULL_DEPTH, first));
}

export function createSpending(ai, { pace = 'evening' } = {}) {
  const g = ai.g;
  const orbitals = createOrbitals(ai);
  ai.pace = pace;
  ai.random ||= { seed: 0x9e3779b9 };
  const maxValue = Math.max(1, ...g.planets.map(p => planetCreditValue(p) || 0));
  // an asteroid field earns nothing (decision 116)
  const value = p => (p.destroyed ? 0 : planetCreditValue(p) || 0) / maxValue;
  const garrisonOnly = side => ['PIRATES', 'INDEPENDENTS'].includes(key(side.faction));
  const major = side => ['EMPIRE', 'REBELALLIANCE', 'CRIMINALUNDERWORLD'].includes(key(side.faction));

  /** The side's queued AI production: unpaid cost and pop per war fleet. */
  function queued(side) {
    const out = { unpaid: 0, byFleet: new Map(), byPlanet: new Map() };
    for (const p of g.planets)
      for (const list of Object.values(p.production || {}))
        for (const q of list) {
          if (!q.ai || key(q.owner) !== key(side.faction)) continue;
          out.unpaid += Math.max(0, q.cost - (q.paid || 0));
          out.byPlanet.set(p.index, (out.byPlanet.get(p.index) || 0) + 1);
          if (Number.isInteger(q.warFleet)) coming(out, q.warFleet, q.type);
        }
    return out;
  }

  /**
   * Space stations (decision 17: only the Global AI builds infrastructure). A planet without one
   * can't build or research and has nothing to hold its orbit, and a captured planet never has
   * one (§4.4: the station falls first). `founding` builds first stations, ahead of the fleets,
   * so every planet becomes a yard; otherwise it upgrades, capital first, with what's left.
   */
  function stations(side, player, q, owned, reserve, founding, most = STATIONS_PER_THINK) {
    const capital = player.home;
    const budget = () => player.credits - q.unpaid - reserve;
    const list = owned
      .filter(p => (founding ? !(p.station && p.spaceLevel > 0) : p.station && p.spaceLevel > 0))
      .sort((a, b) => (a.index === capital ? -1 : b.index === capital ? 1 : 0) || value(b) - value(a));
    let built = 0;
    for (const p of list) {
      if (built >= most) break;
      const s = stationTypes(side.faction).find(t => !aiTypeBlocked(g, side.faction, t) && !aiProductionBlock(g, p.index, side.faction, t));
      if (!s || s.num('Build_Cost_Credits', 0) > budget()) continue;
      const job = queueAIProduction(g, p.index, side.faction, s);
      if (!job) continue;
      q.unpaid += job.cost;
      q.byPlanet.set(p.index, (q.byPlanet.get(p.index) || 0) + 1);
      side.stations = (side.stations || 0) + 1;
      built++;
    }
  }

  /** Forms the side's fleets: a garrison on every planet it holds, main and sector fleets at shipyards. */
  function form(side, owned) {
    for (const p of owned) if (!ai.garrisonOf(side, p.index)) ai.newFleet(side, 'garrison', p.index);
    for (const f of ai.fleetsOf(side, 'garrison')) f.split ||= PRESETS.garrison;
    if (garrisonOnly(side) || !owned.length) return;
    // The side's space splits into islands: planets its fleets can reach one another between
    // without a fight. Main fleets are based on the capital's island (or the largest); sector
    // fleets spread over the others, so every island's shipyards build for a fleet that guards it.
    const capital = ai.player(side.faction)?.home;
    const rank = (a, b) =>
      (a.index === capital ? -1 : b.index === capital ? 1 : 0) || (b.spaceLevel || 0) - (a.spaceLevel || 0) || value(b) - value(a);
    const islands = [],
      placed = new Set();
    for (const p of owned.slice().sort(rank)) {
      if (placed.has(p.index)) continue;
      const r = ownReach(g, side.faction, p.index);
      const island = owned.filter(q => r.has(q.index) && !placed.has(q.index)).sort(rank);
      for (const q of island) placed.add(q.index);
      islands.push(island);
    }
    const main = islands.find(i => i.some(p => p.index === capital)) || islands.slice().sort((a, b) => b.length - a.length)[0];
    const others = islands.filter(i => i !== main).sort((a, b) => b.length - a.length);
    const seats = (MAIN_SEATS[key(side.faction)] || [])
      .map(n => islands.find(l => l.some(p => p.name === n))?.find(p => p.name === n))
      .filter(Boolean);
    // where main fleet i forms, and the worlds it may wait at with no ships yet
    const mainSeat = i => (seats.length > 1 ? seats[i % seats.length] : main[0]),
      mainIsland = i => (seats.length > 1 ? islands.find(l => l.includes(mainSeat(i))) : main);
    const sectorIsland = i => (others.length ? [...others, main][i % (others.length + 1)] : main);
    const counts = { ...FLEET_COUNTS[major(side) ? 'major' : 'minor'], ...MORE_FLEETS[key(side.faction)] };
    const splits = mainSplits(side.faction, major(side));
    for (const kind of ['main', 'sector']) {
      const have = ai.fleetsOf(side, kind);
      for (let i = have.length; i < counts[kind]; i++)
        ai.newFleet(side, kind, (kind === 'main' ? mainSeat(i) : sectorIsland(i)[0]).index, {
          split: kind === 'main' ? splits[i % splits.length] : PRESETS.balanced
        });
    }
    // a fleet whose base is lost re-forms: a main fleet on the main island, a sector fleet on its own
    const held = p => key(g.planets[p]?.owner) === key(side.faction);
    ai.fleetsOf(side, 'main').forEach((f, i) => {
      if (!f.task && (!held(f.home) || (!f.members.size && !mainIsland(i).some(p => p.index === f.home)))) f.home = mainSeat(i).index;
    });
    ai.fleetsOf(side, 'sector').forEach((f, i) => {
      if (!f.task && !held(f.home)) f.home = sectorIsland(i)[0].index;
    });
  }

  /**
   * What a war fleet has and has coming: population by class, by role within each class and by
   * hull (decision 125).
   */
  function makeup(fleet, at, q) {
    const cls = { fighter: 0, line: 0, capital: 0 },
      roles = { fighter: {}, line: {}, capital: {} },
      hulls = new Map();
    let pop = 0;
    const add = (t, n) => {
      const c = shipClass(t),
        r = hullRole(t, c, ai.plans?.autoContrast);
      cls[c] += n;
      roles[c][r] = (roles[c][r] || 0) + n;
      hulls.set(t.name, (hulls.get(t.name) || 0) + n);
      pop += n;
    };
    for (const nid of fleet.members) {
      const w = at.get(nid);
      if (!w) continue;
      const t = w.record.carries || w.record.type;
      add(t, t.num('Population_Value', 0));
    }
    for (const [t, n] of q.byFleet.get(fleet.id)?.types || []) add(t, n);
    return { pop, cls, roles, hulls };
  }

  /**
   * The enemy ships and stations near a fleet's home, by counter-table row (power summed): those
   * within MIX_HOPS hops, or every enemy's when none are near. One look at the galaxy per think.
   */
  let mixMemo = { time: NaN, faction: null, at: null, all: null, near: new Map() };
  function enemyMix(side, home) {
    const contrast = ai.plans?.autoContrast;
    if (!contrast?.size) return null;
    if (mixMemo.time !== g.time || mixMemo.faction !== key(side.faction) || mixMemo.g !== g) {
      const at = new Map(),
        all = new Map();
      const put = (p, t, n) => {
        const row = contrastRow(t, contrast);
        if (!row || !(n > 0)) return;
        const m = at.get(p) || at.set(p, new Map()).get(p);
        m.set(row, (m.get(row) || 0) + n);
        all.set(row, (all.get(row) || 0) + n);
      };
      for (const f of g.fleets) {
        if (!enemy(side.faction, f.owner) || hidden(f)) continue;
        const p = f.leg ? f.dest : f.planet;
        if (!(p >= 0)) continue;
        for (const u of f.units) {
          if (u.dead) continue;
          const t = u.carries || u.type;
          if (['starship', 'squadron'].includes(forceKind(t))) put(p, t, strategicPower(t));
        }
      }
      for (const planet of g.planets)
        if (planet.station && planet.spaceLevel > 0 && enemy(side.faction, planet.stationOwner || planet.owner))
          put(planet.index, planet.station, strategicPower(planet.station));
      mixMemo = { time: g.time, g, faction: key(side.faction), at, all, near: new Map() };
    }
    if (mixMemo.near.has(home)) return mixMemo.near.get(home);
    const near = new Map();
    for (const [p, d] of hops(g, home)) {
      if (d > MIX_HOPS) continue;
      for (const [row, n] of mixMemo.at.get(p) || []) near.set(row, (near.get(row) || 0) + n);
    }
    const out = near.size ? near : mixMemo.all;
    mixMemo.near.set(home, out);
    return out;
  }

  /** Queues one ship for a fleet, or returns false. */
  function refill(side, player, fleet, at, q, owned, reserve) {
    const cap = fleet.kind === 'garrison' ? garrisonCap(player.tech || 1, value(g.planets[fleet.home])) : fleet.cap;
    const have = makeup(fleet, at, q);
    const { pop, cls } = have;
    const room = cap - pop;
    if (room <= 0) return false;
    const budget = player.credits - q.unpaid - reserve;
    // money held back for a superweapon (q.saving, superweapons.js) is not a stall: no income boost pays for it, except for a
    // side with few worlds, which would be left without the help it needs most (decision 275)
    const unsaved = owned.length <= FEW_WORLDS ? budget : budget + (q.saving || 0);
    if (budget <= 0) {
      if (unsaved <= 0) side.stalled = true;
      return false;
    }
    let pricey = false,
      waits = false;
    const order = CLASSES.slice().sort((a, b) => cls[a] - fleet.split[a] * cap - (cls[b] - fleet.split[b] * cap));
    const dist = ownReach(g, side.faction, fleet.home);
    // only yards the new ship can fly from: its own planets reached without a fight
    // (or, for the sides that may, past enemy worlds: decision 108, war/bypass.js)
    const far = mayBypass(g, side.faction) && key(g.planets[fleet.home]?.owner) === key(side.faction) ? stepsFrom(g, fleet.home) : null;
    const away = p => dist.get(p) ?? 1000 + far.get(p);
    const yards = owned
      .filter(
        p =>
          (dist.has(p.index) || far?.has(p.index)) &&
          (q.byPlanet.get(p.index) || 0) < (hasForge(p, side.faction) ? FORGE.queue : QUEUE_DEPTH)
      )
      .sort((a, b) => hasForge(b, side.faction) - hasForge(a, side.faction) || away(a.index) - away(b.index));
    // a hull too dear for now that one of these yards could build: a mega ship is no reason to be short of money (decision 274)
    const buildable = list =>
      list.filter(
        s =>
          !isMega(s.type) && yards.some(p => forgeTakes(g, p, side.faction, s.type) && !aiProductionBlock(g, p.index, side.faction, s.type))
      );
    for (const c of order) {
      if (waits && cls[c] >= (fleet.split[c] + OVER_SHARE) * cap) continue;
      q.mega ??= megaCount(g, side.faction, at);
      const { options, dear } = hullOptions(catalogue(side.faction), {
        cls: c,
        room,
        budget,
        unsaved,
        faction: side.faction,
        mega: q.mega,
        blocked: t => aiTypeBlocked(g, side.faction, t)
      });
      const soon = buildable(dear);
      if (soon.length) pricey = true;
      if (!options.length) {
        if (cls[c] < fleet.split[c] * cap) {
          const wait = WORTH_WAITING * (q.income ??= playerIncome(g, side.faction));
          if (soon.some(s => s.type.num('Build_Cost_Credits', 0) - unsaved <= wait)) waits = true;
        }
        continue;
      }
      // decision 125: the role furthest below target, the hull that best counters the enemies near
      const { list, first } = rankHulls(options, {
        cls: c,
        contrast: ai.plans?.autoContrast,
        mix: enemyMix(side, fleet.home),
        have: { classPop: cls[c], roles: have.roles[c], hulls: have.hulls },
        classTarget: fleet.split[c] * cap
      });
      if (!list.length) continue;
      const pick = lesserPick(fleet.kind, first, ai.random);
      for (const s of [list[pick], ...list.filter((_, i) => i !== pick)]) {
        const at2 = yards.find(p => forgeTakes(g, p, side.faction, s.type) && !aiProductionBlock(g, p.index, side.faction, s.type));
        if (!at2) continue;
        const job = queueAIProduction(g, at2.index, side.faction, s.type);
        if (!job) continue;
        job.warFleet = fleet.id;
        if (isMega(s.type)) {
          q.mega.total++;
          if (isPrimaryMega(side.faction, s.type)) q.mega.primary++;
        }
        q.unpaid += job.cost;
        q.byPlanet.set(at2.index, (q.byPlanet.get(at2.index) || 0) + 1);
        coming(q, fleet.id, s.type);
        side.ordered = (side.ordered || 0) + 1;
        q.sent = (q.sent || 0) + s.pop;
        return true;
      }
    }
    if (pricey) side.stalled = true;
    return false;
  }

  /**
   * Decision 234: a mega ship from a surplus. A fleet kept full never has the room for one, so none was ever built: it joins
   * a main fleet over its cap, which then takes no more ships until its losses have made that good.
   */
  function flagship(side, player, at, q, owned, reserve) {
    if (!((side.shortfall ?? 1) <= MEGA_SHORTFALL)) return false;
    q.mega ??= megaCount(g, side.faction, at);
    const budget = player.credits - q.unpaid - reserve;
    const hulls = catalogue(side.faction)
      .filter(
        s =>
          isMega(s.type) &&
          megaAllowed(side.faction, s.type, q.mega) &&
          s.type.num('Build_Cost_Credits', 0) <= budget &&
          !aiTypeBlocked(g, side.faction, s.type)
      )
      .sort((a, b) => isPrimaryMega(side.faction, b.type) - isPrimaryMega(side.faction, a.type) || b.power - a.power);
    if (!hulls.length) return false;
    for (const fleet of ai.fleetsOf(side, 'main')) {
      if ([...makeup(fleet, at, q).hulls.keys()].some(n => isMega(db.type(n)))) continue;
      const dist = ownReach(g, side.faction, fleet.home),
        yards = owned.filter(p => dist.has(p.index)).sort((a, b) => dist.get(a.index) - dist.get(b.index));
      for (const { type } of hulls) {
        const yard = yards.find(p => forgeTakes(g, p, side.faction, type) && !aiProductionBlock(g, p.index, side.faction, type)),
          job = yard && queueAIProduction(g, yard.index, side.faction, type);
        if (!job) continue;
        job.warFleet = fleet.id;
        q.mega.total++;
        if (isPrimaryMega(side.faction, type)) q.mega.primary++;
        q.unpaid += job.cost;
        q.byPlanet.set(yard.index, (q.byPlanet.get(yard.index) || 0) + 1);
        coming(q, fleet.id, type);
        ai.goalEvents?.push({ time: Math.round(ai.time), faction: side.faction, event: 'mega-ship', target: type.name, planet: yard.name });
        return true;
      }
    }
    return false;
  }

  /**
   * How far the side's fleets are below strength, 0 (full) to 1 (empty), counting what's being
   * built. Every fleet counts, garrisons included, whether or not it was looked at this time.
   */
  function shortfall(side, player, at, q) {
    let want = 0,
      have = 0;
    for (const f of side.fleets.values()) {
      if (!f.split) continue;
      const cap = f.kind === 'garrison' ? garrisonCap(player.tech || 1, value(g.planets[f.home])) : f.cap;
      f.capNow = cap;
      want += cap;
      have += Math.min(cap, makeup(f, at, q).pop);
    }
    return want > 0 ? 1 - have / want : 0;
  }

  /**
   * Ships that aren't where their fleet is (new builds, mostly) fly to it. Garrisons stay put. A
   * fleet out on a task (an attack, a defence, a hold) is left where it is (fighting.js).
   */
  function gather(side, at) {
    for (const fleet of side.fleets.values()) {
      if (fleet.task && fleet.task.kind !== 'refit') continue;
      const where = ai.locate(fleet, at);
      if ([...where.keys()].some(p => p >= 0 && p !== fleet.home)) ai.moveFleet(side, fleet, fleet.home, at);
    }
  }

  return function spend(ctx) {
    const { side, at } = ctx;
    const player = ai.player(side.faction);
    if (!player) return;
    const owned = g.planets.filter(p => key(p.owner) === key(side.faction) && !p.warPlaceholder);
    form(side, owned);
    const q = queued(side);
    // no research: tech comes with the shared era (goals.js, decision 180)
    let reserve = 0;
    // the Empire's superweapons (superweapons.js, decision 113): their sites are readied first, then their cost is held back from the fleets until it can be paid
    q.saving = garrisonOnly(side) ? 0 : ai.superweaponReserve?.(side, player, q, owned, reserve, at) || 0;
    reserve += q.saving;
    let orders = 0;
    side.stalled = false;
    if (!garrisonOnly(side)) {
      stations(side, player, q, owned, reserve, true);
      // a planet's first shipyard comes before the ships that need it (war/ai/orbitals.js)
      orbitals(side, player, q, owned, reserve, true);
    }
    // the Star Forge takes in far more orders than a yard (starforge.js)
    const most = side.forged ? FORGE.orders : ORDERS_PER_THINK,
      full = () => orders >= most && (side.forged || (q.sent || 0) >= POP_PER_THINK || orders >= MOST_PER_THINK);
    const turn = f => f.kind !== 'garrison' || g.planets[f.home]?.index % ctx.buckets === ctx.garrisonBucket;
    // the garrison where a superweapon is saved for is paid for ahead of the saving (decision 215)
    const site = q.saving ? (ai.superweaponSite?.(side) ?? -1) : -1;
    const held = f => (f.kind === 'garrison' && f.home === site ? reserve - q.saving : reserve);
    // a superweapon's escort comes after the leader's (superweapons.js; PROVISIONAL order)
    for (const kind of ['leader', 'superweapon', 'main', 'sector', 'garrison'])
      for (const fleet of ai.fleetsOf(side, kind)) {
        if (full()) break;
        if (!fleet.split || !turn(fleet)) continue;
        if (fleet.kind === 'garrison' && key(g.planets[fleet.home]?.owner) !== key(side.faction)) continue;
        // a fleet takes several ships in one go when it's far below strength
        while (!full() && refill(side, player, fleet, at, q, owned, held(fleet))) orders++;
      }
    // with what the fleets left. A side that could have ordered still more ships upgrades one thing at a time
    if (!garrisonOnly(side)) {
      if (!full()) flagship(side, player, at, q, owned, reserve);
      stations(side, player, q, owned, reserve, false, full() ? 1 : undefined);
      orbitals(side, player, q, owned, reserve, false, full() ? 1 : undefined);
    }
    gather(side, at);
    side.shortfall = garrisonOnly(side) ? 0 : shortfall(side, player, at, q);
  };
}
