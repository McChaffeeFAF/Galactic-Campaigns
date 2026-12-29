// Galactic War fork (GPL-3.0-or-later): the war's economy settings (decision 83).
//
// The war is space only (decision 2), so nothing is built on the ground: no ground structures, no
// ground units. Remake's income leans on ground buildings (palaces, trade hubs, industry), and
// for the Rebels and the Underworld it is nearly all of it: most of their worlds have no base
// value. So every planet held earns a flat holdings income in their place (decision 93), set by
// Remake's own class for the planet (homeworld, sector, system), less what any ground building
// still standing there already earns. A multiplier on base income couldn't do this: a planet worth
// nothing stays worth nothing. Population is one global value instead
// of Trieron's population levels: players are held to their 150-population fleet and the AI to
// its fleet caps (decisions 61 and 62), so the cap is never what holds anyone back.

import { MAIN_FACTIONS } from './mains.js';

/** The galactic population cap for every faction. */
export const WAR_POPULATION = 10000;

/**
 * Multiplier on everything a planet earns: holdings, base value and structure bonuses. 0.75 since
 * players will do much of the fighting and the AI needn't out-earn its fleet caps (decision 98).
 */
export const WAR_INCOME_MULTIPLIER = 0.75;

/**
 * Holdings income per planet class, per payment: about what Remake's starting buildings earn on
 * such a world (a homeworld's palace, an outpost and its trade and industry). Tune in soaks.
 */
export const WAR_HOLDINGS = { homeworld: 3000, sector: 1500, system: 1000, other: 500 };

/** The factions whose capital earns the homeworld rate (decision 96; the poor Sith's too, 251). */
export const CAPITAL_FACTIONS = [...MAIN_FACTIONS, 'Sith'];

const homesOf = g =>
  new Set(g.players.filter(pl => CAPITAL_FACTIONS.some(f => f.toUpperCase() === String(pl.faction).toUpperCase())).map(pl => pl.home));

/**
 * Each think: the homeworld rate goes where the capitals are now, and a world that is none any more has its own class's again, whoever holds
 * it. `g.warRates`: the worlds whose rate changed since this war was loaded, for the pages of a hosted one (seatwire.js).
 */
export function followCapitals(g, holdings = WAR_HOLDINGS) {
  const capitals = homesOf(g);
  for (const p of g.planets) {
    if (p.warClassHoldings === undefined || p.warPlaceholder) continue;
    const rate = capitals.has(p.index) ? holdings.homeworld : p.warClassHoldings;
    if (p.warHoldings !== rate) (g.warRates ||= {})[p.index] = p.warHoldings = rate;
  }
}

/**
 * Sets each planet's holdings income. The homeworld rate goes to the major factions' capitals and the Sith's
 * (each player's home: Coruscant, Yavin, Ryloth and Dromund Kaas at the start), not to Remake's own homeworld
 * list, which names Tatooine for the Underworld (decision 96). Every other planet takes Remake's
 * class for it, read with the story host's perception equations (Is_GC_Sector, Is_GC_System).
 * Run on every boot; followCapitals keeps up with a capital that moves. Returns the count per class.
 */
export function classifyPlanets(game, holdings = WAR_HOLDINGS, Reason) {
  const g = game.galaxy,
    story = game.story,
    count = {};
  let ask = () => 0;
  if (story?.brain && Reason) {
    const viewer = story.player(g.players[0]?.faction);
    const reason = new Reason(story.brain);
    reason.see = (variable, params, target) => story.perception(variable, params, viewer, target);
    ask = (name, p) => (story.brain.eq.has(name) ? reason.fn(name, { key: p.index, planet: p }) : 0);
  }
  const capitals = homesOf(g);
  for (const p of g.planets) {
    const own = p.warPlaceholder ? null : ask('IS_GC_SECTOR', p) === 1 ? 'sector' : ask('IS_GC_SYSTEM', p) === 1 ? 'system' : 'other',
      cls = own && capitals.has(p.index) ? 'homeworld' : own;
    p.warHoldings = cls ? holdings[cls] : 0;
    p.warClassHoldings = own ? holdings[own] : 0; // (without a capital there)
    if (cls) count[cls] = (count[cls] || 0) + 1;
  }
  return count;
}

export function applyWarEconomy(g, { population = WAR_POPULATION, incomeMultiplier = WAR_INCOME_MULTIPLIER } = {}) {
  g.popCapOverride = population;
  g.warIncomeMult = incomeMultiplier;
  g.warNoGround = true;
  // Tech comes from research only (DESIGN.md §4.2.1, decision 64): Remake's story rewards that set
  // a tech level (battle-won tech) are ignored. They set a fixed level, which can also lower it.
  g.warResearchOnlyTech = true;
  // anything already waiting in a ground queue is dropped (never paid for by a human here)
  for (const p of g.planets) if (p.production?.ground?.length) p.production.ground = [];
}
