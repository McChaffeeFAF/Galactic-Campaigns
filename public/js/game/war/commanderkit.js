// Galactic War fork (GPL-3.0-or-later): the commander's growth (DESIGN.md §4.3.1, decisions 130 and 142 to 149).
//
// One tunable table for each way a commander grows, all provisional:
//   - module slots by the flagship's population (SLOT_RULE, decision 145), filled from MODULES (decisions 144, 146);
//   - ranks from battles fought (XP, RANKS, decision 212), each giving one perk picked from PERKS (decision 147) and skill
//     points (SKILL_POINTS) for the skill trees (skills.js);
//   - the aura comes with the Brilliant Leadership tree (skills.js); only its radius is here.
// Everything here is plain data or works on g.warSandbox.commander, so the galaxy, the battle set-up and the tests share
// it. The battle side (applying the effects in the sim) is war/commanderbattle.js.

import { skillEffects } from './skills.js';

const key = x => String(x || '').toUpperCase();
const pop = t => t?.num?.('Population_Value', 0) || 0;

// ---- module slots (decision 145) ----------------------------------------------------------------------------------

/**
 * Provisional: slots by the hull's population, [minimum population, slots]. The flagship lists (decision 100) run from
 * 11 to 25 population: the small medium hulls (Victory, MC75, Recusant II) get 2, the line hulls 3, the biggest 4.
 */
export const SLOT_RULE = [
  [0, 2],
  [16, 3],
  [21, 4]
];
export function moduleSlots(type) {
  const n = pop(type);
  let slots = SLOT_RULE[0][1];
  for (const [min, s] of SLOT_RULE) if (n >= min) slots = s;
  return slots;
}

// ---- modules (decisions 144 and 146) ------------------------------------------------------------------------------

export const MODULE_KINDS = ['Defence', 'Offence', 'Mobility', 'Command'];

/**
 * Provisional, the one table of module values. Effects (all on the flagship unless said):
 *   defense: share of damage taken away; shieldRegen: shield recharge factor; pd: damage factor taken from fighters,
 *   bombers, missiles and torpedoes; damage: added damage share; range: added weapon range share; aim: fire spread
 *   factor (lower is more accurate); ion: added damage share against a target whose shields are up; speed and turn:
 *   factors; sight: added sensor range share; hyper: galaxy travel speed factor of the commander's fleet; hangar: one
 *   squadron of the faction's fighter joins each battle; relay: aura radius factor.
 */
export const MODULES = {
  armour: { kind: 'Defence', name: 'Armour plating', cost: 6000, text: 'Takes 15% less damage', effect: { defense: 0.15 } },
  shields: { kind: 'Defence', name: 'Shield booster', cost: 5000, text: 'Shields recharge 50% faster', effect: { shieldRegen: 1.5 } },
  pointDefence: {
    kind: 'Defence',
    name: 'Point defence',
    cost: 5000,
    text: '40% less damage from fighters, bombers and missiles',
    effect: { pd: 0.6 }
  },
  turbolasers: { kind: 'Offence', name: 'Extra turbolaser battery', cost: 7000, text: '15% more damage', effect: { damage: 0.15 } },
  targeting: {
    kind: 'Offence',
    name: 'Targeting computer',
    cost: 6000,
    text: '10% more range, 30% tighter fire',
    effect: { range: 0.1, aim: 0.7 }
  },
  ion: { kind: 'Offence', name: 'Ion cannons', cost: 6000, text: '30% more damage while the target has shields', effect: { ion: 0.3 } },
  engines: {
    kind: 'Mobility',
    name: 'Engine overcharge',
    cost: 4000,
    text: '20% faster, turns 20% faster',
    effect: { speed: 1.2, turn: 1.2 }
  },
  hyperdrive: {
    kind: 'Mobility',
    name: 'Tuned hyperdrive',
    cost: 4000,
    text: 'The fleet travels the galaxy 25% faster',
    effect: { hyper: 1.25 }
  },
  hangar: {
    kind: 'Command',
    name: 'Hangar expansion',
    cost: 8000,
    text: "A squadron of the faction's fighter joins each battle",
    effect: { hangar: 1 }
  },
  relay: {
    kind: 'Command',
    name: 'Command relay',
    cost: 5000,
    text: "Brilliant Leadership's aura reaches 50% further",
    effect: { relay: 1.5 }
  },
  sensors: { kind: 'Command', name: 'Sensor suite', cost: 3000, text: 'Sees 50% further in battle', effect: { sight: 0.5 } }
};

// ---- fleet refits (decision 331) ----------------------------------------------------------------------------------

/**
 * PROVISIONAL. What the commander's own credits buy for the whole fleet, at a yard, grade by grade: every ship and squadron
 * they own, now and later, has it in the battles their flagship is in. `step` is what a grade adds; `costs` the grades' prices.
 */
export const REFITS = {
  armour: { name: 'Reinforced hulls', step: 0.03, text: n => `Your fleet takes ${n}% less damage on its hulls` },
  shields: { name: 'Layered shields', step: 0.03, text: n => `Your fleet takes ${n}% less damage on its shields` },
  guns: { name: 'Refitted batteries', step: 0.03, text: n => `Your fleet does ${n}% more damage` }
};
export const REFIT_COSTS = [15000, 30000, 60000, 120000, 240000];
export const refitGrade = (s, id) => Math.max(0, Math.min(REFIT_COSTS.length, s?.refits?.[id] | 0));
/** Whether a mission's free refit (ai/missions.js) pays for the next grade: one of the first three. */
export const freeRefit = (s, id) => s?.freeRefits > 0 && refitGrade(s, id) < 3;
export const refitCost = (s, id) => {
  const full = REFIT_COSTS[refitGrade(s, id)];
  if (freeRefit(s, id)) return 0;
  return full === undefined ? null : Math.round(full * (1 - (skillEffects(s).refitCost || 0)));
};
export const refitText = (id, grade) => REFITS[id].text(Math.round(grade * REFITS[id].step * 100));
/** What the refits do in a battle: { armour, shields, guns } as shares, or null without any. */
export function refitEffects(s) {
  const e = Object.fromEntries(Object.entries(REFITS).map(([id, r]) => [id, refitGrade(s, id) * r.step]));
  return Object.values(e).some(v => v > 0) ? e : null;
}

// ---- ranks and perks (decision 147) -------------------------------------------------------------------------------

/** Decision 212: experience for a battle won, and for one lost in which the commander's ships did damage. */
export const XP = { won: 100, lost: 33, settled: 50 }; // (settled: a win of theirs that nobody commanded, decision 334)
/**
 * Decision 212: the experience each rank needs, for about 2, 5, 9, 14, 20, 28 and 40 battles with three won in four (85
 * experience a battle on average). Rank 0 is where a commander starts, the last is the top.
 */
export const RANKS = [0, 170, 420, 760, 1200, 1700, 2400, 3400];
/** Skill points in total at each rank (PLAN.md §4). */
export const SKILL_POINTS = [1, 3, 4, 6, 7, 9, 10, 12];
export const RANK_TITLES = ['Commander', 'Captain', 'Commodore', 'Rear Admiral', 'Vice Admiral', 'Admiral', 'Fleet Admiral', 'Warlord'];
const TOP_TITLES = { EMPIRE: 'Moff', REBELALLIANCE: 'Alliance High Command', CIS: 'Supreme Commander' };
/** A rank's title; the top one is the faction's own. */
export function rankTitle(rank, faction) {
  const r = Math.max(0, Math.min(RANK_TITLES.length - 1, rank | 0));
  return (r === RANK_TITLES.length - 1 && TOP_TITLES[key(faction)]) || RANK_TITLES[r];
}
/** The experience of a save from before decision 212 is by RANKS_BEFORE: it keeps its rank. */
const RANKS_BEFORE = [0, 300, 800, 1600, 3000, 5000];
const XP_RULE = 2;

/** Provisional. Each rank gained lets the player pick one perk they don't have. */
export const PERKS = {
  allowance: { name: 'Fleet budget', text: '20% more credits every payday', effect: { allowance: 1.2 } },
  respawn: { name: 'Fast recovery', text: 'Respawn after the fleet is lost in half the time', effect: { respawn: 0.5 } },
  modules: { name: 'Yard contacts', text: 'Modules cost 25% less', effect: { moduleCost: 0.75 } },
  swap: { name: 'Trade-in broker', text: 'Flagship swaps cost 20% less', effect: { swapCost: 0.8 } },
  crew: { name: 'Veteran crew', text: 'The flagship takes 10% less damage', effect: { defense: 0.1 } },
  presence: { name: 'Commanding presence', text: "Brilliant Leadership's aura reaches 25% further", effect: { relay: 1.25 } }
};

// ---- the aura -----------------------------------------------------------------------------------------------------

/**
 * Provisional: how far Brilliant Leadership's aura reaches from the flagship (skills.js), in battle map units; war maps are
 * spread out twice (war/battlemap.js). It replaced the aura that came with ranks (decisions 148 and 149) in decision 222.
 */
export const AURA_RADIUS = 3000;

export function rankFor(xp) {
  let r = 0;
  for (let i = 0; i < RANKS.length; i++) if ((xp || 0) >= RANKS[i]) r = i;
  return r;
}

// ---- the commander's record -----------------------------------------------------------------------------------------

/** Fills in what an older save's commander lacks. Returns the state. */
export function upgradeState(s) {
  s.modules ||= [];
  if (s.xpRule !== XP_RULE) {
    if (s.xp) s.xp = RANKS[RANKS_BEFORE.reduce((r, x, i) => (s.xp >= x ? i : r), 0)];
    s.xpRule = XP_RULE;
  }
  s.xp ||= 0;
  s.skills ||= {}; // the skill trees (skills.js)
  s.perks ||= [];
  s.refits ||= {};
  delete s.megaGrow; // (the cap that grew with a mega flagship is gone, decision 323)
  s.stats ||= { battles: 0, won: 0, damage: 0 };
  return s;
}
export const rankOf = s => rankFor(s?.xp);
/** The commander's skill points in total, spent or not. */
export const skillPoints = s => SKILL_POINTS[rankOf(s)];
/** Decision 172: the top rank (the last of RANKS) unlocks mega ships. */
export const TOP_RANK = RANKS.length - 1;
export const atTopRank = s => rankOf(s) >= TOP_RANK;
/** Decision 173: whether a mega ship needs the top rank (decision 172); off for now, so the faction's tech and a yard are enough. */
export const MEGA_NEEDS_TOP_RANK = false;
/** Perk picks owed: one per rank gained, less those taken, while there are perks left. (One for the aura needs its tree.) */
export const perksOwed = s => {
  const taken = s?.perks || [],
    left = Object.entries(PERKS).filter(([id, p]) => !taken.includes(id) && (!p.effect.relay || s?.skills?.leadership?.length));
  return Math.max(0, Math.min(rankOf(s) - taken.length, left.length));
};

const perkEffect = (s, k, fallback = 1) => (s?.perks || []).reduce((v, p) => v * (PERKS[p]?.effect[k] ?? 1), fallback);
export const allowanceFactor = s => perkEffect(s, 'allowance') * (1 + skillEffects(s).income);
export const respawnFactor = s => perkEffect(s, 'respawn');
export const moduleCostFactor = s => perkEffect(s, 'moduleCost') * (1 - skillEffects(s).yardCost);
export const swapCostFactor = s => perkEffect(s, 'swapCost') * (1 - skillEffects(s).yardCost);
export const moduleCost = (s, id) => Math.round((MODULES[id]?.cost || 0) * moduleCostFactor(s));

/** The flagship's combined effects: its fitted modules and the perks that act on it. */
export function flagshipEffects(s) {
  const e = {
    defense: 0,
    shieldRegen: 1,
    pd: 1,
    damage: 0,
    range: 0,
    aim: 1,
    ion: 0,
    speed: 1,
    turn: 1,
    sight: 0,
    hyper: 1,
    hangar: 0,
    relay: 1
  };
  const take = fx => {
    for (const [k, v] of Object.entries(fx || {}))
      if (k in e) e[k] = ['shieldRegen', 'pd', 'aim', 'speed', 'turn', 'hyper', 'relay'].includes(k) ? e[k] * v : e[k] + v;
  };
  for (const id of s?.modules || []) if (id) take(MODULES[id]?.effect);
  for (const p of s?.perks || []) {
    const fx = PERKS[p]?.effect || {};
    take({ ...(fx.defense ? { defense: fx.defense } : {}), ...(fx.relay ? { relay: fx.relay } : {}) });
  }
  return e;
}

/** The fleet's galaxy travel factor: the tuned hyperdrive while the flagship lives, and the officer's skills. */
export function hyperFactor(s) {
  return (s?.flagshipNid && s.nids?.includes(s.flagshipNid) ? flagshipEffects(s).hyper : 1) * (1 + skillEffects(s).travel);
}

/**
 * Battle experience from a war battle's result (r.warCommander, war/commanderbattle.js). Written to the galaxy's
 * commander state directly: the galaxy rebuilt after a battle exists before the Commander does (galactic.js).
 */
export function takeBattleXP(s, r, time = null) {
  const wc = r?.warCommander;
  if (!s || !wc) return 0;
  upgradeState(s);
  const gained = wc.won ? XP.won : wc.damage > 0 ? XP.lost : 0;
  s.xp += gained;
  s.stats.battles++;
  s.foughtAt = { p: r.planet, t: time }; // (officergalaxy.js officerBattle: the officer was in this one)
  if (wc.won) s.stats.won++;
  s.credits += wc.prize || 0; // Prize money (Raider)
  s.stats.damage += Math.round(wc.damage || 0);
  return gained;
}

/** Decision 429: the side of a commander whose fleet was lost in a battle has won it after all: they have a winner's experience, less what they got (`had`). */
export function wonAfterAll(s, had = 0) {
  if (!s) return;
  s.xp += Math.max(0, XP.won - had);
  s.stats.won++;
}

/** The faction's fighter for the hangar expansion: its cheapest space squadron at its tech, or null. */
export function factionFighter(catalogueList, tech) {
  let best = null;
  for (const c of catalogueList || []) {
    const t = c.type;
    if (!t.has?.('Squadron_Units') || t.num('Tech_Level', 0) > tech) continue;
    if (!best || t.num('Build_Cost_Credits', 0) < best.num('Build_Cost_Credits', 0)) best = t;
  }
  return best;
}

export const sameFaction = (a, b) => key(a) === key(b);
