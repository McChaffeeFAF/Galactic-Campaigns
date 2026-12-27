// Galactic War fork (GPL-3.0-or-later): the Global AI's orbital structures (decision 97).
//
// Every planet the AI holds gets the orbital structures that suit it, from what Remake lets that
// faction build there. The engine already rules out what can't go on a planet (the planet lists
// of refineries and gas stations, one-per-planet limits, slots, the station level, prerequisites),
// so this only scores what is legal:
//
//   - shipyards first, as nearly every warship needs one; the heavy yard where it pays (the
//     capital, major worlds, or planets with unique hulls of their own);
//   - a structure that unlocks hulls only this planet can build (Kuat's, Fondor's) gets a bonus;
//   - research facilities once per faction, where they unlock hulls;
//   - defences where a planet is exposed (next to an enemy) or matters (the capital, major worlds);
//   - income structures where the planet allows them, safe planets ahead of the frontier.
//
// Structures that only come through upgrade chains (tech 99: Golans, supply stations, the
// defence grid, garrisons, housing) never pass the engine's type check, so they're never picked.

import { db } from '../../../gamedata.js';
import { forceKind } from '../../galaxy.js';
import { aiTypeBlocked, aiProductionBlock, queueAIProduction } from '../../galacticproduction.js';
import { enemy } from '../../galacticrelation.js';
import { catalogue } from './spending.js';

const key = x => String(x || '').toUpperCase();
/** Sides that defend and never attack (decision 89): a planet next to one isn't exposed. */
const PASSIVE = new Set(['PIRATES', 'INDEPENDENTS']);
const tokens = (t, field) =>
  (t.raw(field) || [])
    .join(' ')
    .split(/[\s,|]+/)
    .map(key)
    .filter(Boolean);

/** Orbital orders a side places per think. */
export const ORBITALS_PER_THINK = 2;
/** Scores at or above this are built ahead of the fleets (a planet's first shipyard). */
export const ORBITAL_URGENT = 90;
/** Scores below this aren't worth a slot. */
const ORBITAL_FLOOR = 30;

const SCORE = {
  shipyard: 100,
  heavyShipyard: 85,
  firstHeavyShipyard: 95, // decision 274: before the fleets, while the side has no yard for its capital ships
  heavyShipyardMinor: 35,
  uniqueHulls: 30,
  research: 70,
  defenceExposed: 55,
  defenceCapital: 50,
  defenceMajor: 40,
  cannonCapital: 45,
  cannonMajor: 35,
  income: 40,
  incomeExposed: 25
};

const roleOf = t => {
  const n = key(t.name);
  if (/SHIPYARD/.test(n)) return /SHIPYARD2/.test(n) ? 'heavy' : 'yard';
  if (/RESEARCH/.test(n)) return 'research';
  if (/NAVAL_OUTPOST/.test(n)) return 'outpost';
  if (/CANNON/.test(n)) return 'cannon';
  // the income ability sits on the dummy Remake places for the structure, so go by name
  if (/GAS_EXTRACTION|ORE_REFINERY|TRADE_PORT/.test(n)) return 'income';
  if (/STARFORGE/.test(n)) return 'yard';
  return null;
};

/** A heavy yard of the side's own kind: another's builds none of its capital ships. */
export const ownHeavy = (p, faction) =>
  (p.orbitalStructures || []).some(
    u => !u.dead && u.type && roleOf(u.type) === 'heavy' && u.type.list('Affiliation').some(a => key(a.trim()) === key(faction))
  );

const typesByFaction = new Map();
/** The orbital structures a faction may build on this map, each with the hulls it unlocks. */
function structures(g, faction) {
  const k = key(faction);
  if (typesByFaction.has(k)) return typesByFaction.get(k);
  const onMap = new Set(g.planets.map(p => key(p.type.name)));
  const ships = catalogue(faction);
  const list = [...db.types.values()]
    .filter(t => {
      if (forceKind(t) !== 'orbital structure' || t.num('Build_Cost_Credits', 0) <= 1) return false;
      if (!t.list('Affiliation').some(a => key(a.trim()) === k)) return false;
      if (/DUMMY|SPAWNER|^DELETE_|DOWNGRADE|^UPGRADE_/i.test(t.name)) return false;
      // this campaign's structures (GC_), or one tied to a planet on this map (the Star Forge)
      const planets = tokens(t, 'Required_Planets');
      return /^GC_/i.test(t.name) || (planets.length && planets.some(n => onMap.has(n)));
    })
    .map(t => {
      const name = key(t.name);
      const unlocks = ships.filter(s => tokens(s.type, 'Required_Special_Structures').includes(name));
      return { type: t, role: roleOf(t), unlocks, unique: unlocks.filter(s => tokens(s.type, 'Required_Planets').length) };
    })
    .filter(s => s.role);
  typesByFaction.set(k, list);
  return list;
}

/** The orbital planner for one side, used by spending.js. */
export function createOrbitals(ai) {
  const g = ai.g;

  const exposed = (side, p) =>
    (g.links[p.index] || []).some(l => {
      const o = g.planets[l.to].owner;
      return !g.planets[l.to].warPlaceholder && !PASSIVE.has(key(o)) && key(o) !== key(side.faction) && enemy(side.faction, o);
    });

  /** The planet already has (or is building) a structure in this role, in any faction's variant. */
  const hasRole = (p, role) =>
    (p.orbitalStructures || []).some(u => u.type && roleOf(u.type) === role) ||
    Object.values(p.production || {}).some(list => list.some(j => forceKind(j.type) === 'orbital structure' && roleOf(j.type) === role));

  /** The side has a heavy yard of its own, or one coming. */
  const heavyAnywhere = side =>
    g.planets.some(
      p =>
        key(p.owner) === key(side.faction) &&
        (ownHeavy(p, side.faction) ||
          Object.values(p.production || {}).some(list =>
            list.some(j => forceKind(j.type) === 'orbital structure' && roleOf(j.type) === 'heavy')
          ))
    );

  /** The faction already has (or is building) a structure of this role somewhere. */
  const anywhere = (side, role) => g.planets.some(p => key(p.owner) === key(side.faction) && hasRole(p, role));

  /** How much this structure is worth on planet p for the side, or 0. */
  function score(side, player, p, s, first) {
    const capital = p.index === player.home,
      major = (p.warHoldings || 0) >= 1500,
      danger = exposed(side, p);
    const uniqueHere = s.unique.some(u => tokens(u.type, 'Required_Planets').includes(key(p.type.name)));
    let n = 0;
    switch (s.role) {
      case 'yard':
        n = s.unlocks.length || uniqueHere ? SCORE.shipyard : 0;
        break;
      case 'heavy':
        // a minor world's heavy yard comes after its income structures, which need the same slots
        n = capital || major || uniqueHere ? SCORE.heavyShipyard : SCORE.heavyShipyardMinor;
        if (first) n = SCORE.firstHeavyShipyard + (p.spaceLevel || 0) / 10;
        break;
      case 'research':
        n = s.unlocks.length && !anywhere(side, 'research') ? SCORE.research : 0;
        break;
      case 'outpost':
        n = danger ? SCORE.defenceExposed : capital ? SCORE.defenceCapital : major ? SCORE.defenceMajor : 0;
        break;
      case 'cannon':
        n = capital ? SCORE.cannonCapital : major && danger ? SCORE.cannonMajor : 0;
        break;
      case 'income':
        n = danger ? SCORE.incomeExposed : SCORE.income;
        break;
    }
    if (n && uniqueHere) n += SCORE.uniqueHulls;
    return n;
  }

  /**
   * Places up to ORBITALS_PER_THINK orders, best score first, one per planet, within the budget.
   * `urgent` places only those at or above ORBITAL_URGENT (shipyards, ahead of the fleets);
   * otherwise only those below it, with what the fleets left.
   */
  function orbitals(side, player, q, owned, reserve, urgent, most = ORBITALS_PER_THINK) {
    const budget = () => player.credits - q.unpaid - reserve;
    const picks = [],
      first = !heavyAnywhere(side); // only one of them comes first
    for (const p of owned) {
      if (!(p.station && p.spaceLevel > 0)) continue;
      // one structure at a time per planet: its space queue is shared with the ships
      if (Object.values(p.production || {}).some(list => list.some(j => forceKind(j.type) === 'orbital structure'))) continue;
      let best = null;
      for (const s of structures(g, side.faction)) {
        // one of each role a planet (income structures stack up to the engine's per-planet limit)
        if (s.role !== 'income' && hasRole(p, s.role) && !(s.role === 'heavy' && !ownHeavy(p, side.faction))) continue;
        const n = score(side, player, p, s, first);
        if (n < ORBITAL_FLOOR || urgent !== n >= ORBITAL_URGENT) continue;
        if (best && n <= best.n) continue;
        if (aiTypeBlocked(g, side.faction, s.type) || aiProductionBlock(g, p.index, side.faction, s.type)) continue;
        best = { p, s, n };
      }
      if (best) picks.push(best);
    }
    picks.sort((a, b) => b.n - a.n || (a.p.index === player.home ? -1 : b.p.index === player.home ? 1 : 0));
    let placed = 0,
      heavy = false;
    for (const { p, s } of picks) {
      if (placed >= most) break;
      if (urgent && s.role === 'heavy' && heavy) continue;
      if (s.type.num('Build_Cost_Credits', 0) > budget()) continue;
      const job = queueAIProduction(g, p.index, side.faction, s.type);
      if (!job) continue;
      heavy ||= s.role === 'heavy';
      q.unpaid += job.cost;
      q.byPlanet.set(p.index, (q.byPlanet.get(p.index) || 0) + 1);
      side.orbitals = (side.orbitals || 0) + 1;
      placed++;
    }
    return placed;
  }
  /** The cheapest defence world p could get and hasn't: what its players' gifts pay for (gifts.js). */
  orbitals.defence = (side, p) =>
    !(p.station && p.spaceLevel > 0)
      ? null
      : structures(g, side.faction)
          .filter(
            s =>
              ['outpost', 'cannon'].includes(s.role) &&
              !hasRole(p, s.role) &&
              !aiTypeBlocked(g, side.faction, s.type) &&
              !aiProductionBlock(g, p.index, side.faction, s.type)
          )
          .map(s => s.type)
          .sort((a, b) => a.num('Build_Cost_Credits', 0) - b.num('Build_Cost_Credits', 0))[0] || null;
  return orbitals;
}
