// Galactic War fork (GPL-3.0-or-later): help for the computer's factions while the players crowd onto one side.
//
// The owner: "in the event that we have player mostly playing on one faction, can we loosen fleet rules, up battle population and
// provide a slight eco for AI factions without players?"
//
// How crowded it is: the players of the fullest side, less those of the next one, less `slack`, over `span`. So players spread evenly
// (6 and 6, 5 and 5 and 2) and a war played alone are 0, and then nothing here does anything. A faction with no players gets that
// much help; one with a few gets less, down to none at half the fullest side's (11 against 1: most of it). Only enemies of the crowded side get
// any, and not those that hold no fleets to send or have rules of their own (OUTSIDE).
//
// What the help is: a share more income, faster yards for fleet ships, a few more main fleets and then larger main and sector fleets once every fleet has its usual size, more fleets together against
// the crowded side, some more wish for its worlds and less for one another's, and a higher cap in battle for each of its commanders there (battlecontrol.js swarmCap).
//
// Players who are gone count for `away` seconds more, and the help moves slowly (`pace`), so a lost connection changes next to nothing.
// The state is ai.coop, saved with the AI: { seen: { commander: ai.time }, against, shares: { FACTION: 0 to 1 } }. No dice, no clock.
import { commanderStates } from './commanders.js';
import { adjustCredits } from '../galacticeconomy.js';
import { enemy } from '../galacticrelation.js';
import { isSuperweapon } from './ai/megaships.js';
import { foundryPace } from './foundry.js';

/** PROVISIONAL, all of it. Everything but `on` and the seconds is what a faction with the full help gets. */
export const COOP = {
  on: true,
  slack: 1, // players more than the next side that change nothing
  span: 10, // players beyond that for the full help
  income: 0.15, // more of each regular payment
  yards: 1, // how much faster its yards finish ships for its fleets (its money is mostly held up in their queues)
  fleets: 0.5, // more population in a main or sector fleet
  mains: 0.75, // more main fleets, as a share of the usual number: 3 beside a main faction's 4, 2 beside a small one's 3
  partners: 2, // more main fleets that may join one attack, beside the usual pair
  pull: 2, // what a world of the crowded side is worth more (beside a weight of 1 to 10)
  others: 0.1, // better odds it wants before it attacks another faction that is helped (without this the help went into their wars)
  battle: 100, // population in battle for each of its commanders there after the first
  most: 650, // ... and the most a side may have there (what the host can run)
  away: 180, // seconds a player who left still counts
  pace: 300 // seconds from no help to all of it
};

const key = x => String(x || '').toUpperCase();
/** Garrisons only, or with rules of their own for how many players they face. */
const OUTSIDE = new Set(['', 'NEUTRAL', 'INDEPENDENTS', 'PIRATES', 'HOSTILE', 'VONG']);
const clamp = x => Math.max(0, Math.min(1, x));

/** How crowded one side is, from { FACTION: players }: { against: the side or null, level: 0 to 1, most: its players }. */
export function crowding(counts, rules = COOP) {
  const [first, second] = Object.entries(counts).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)),
    level = first ? clamp((first[1] - (second?.[1] || 0) - rules.slack) / rules.span) : 0;
  return { against: level > 0 ? first[0] : null, level, most: first?.[1] || 0 };
}

/** The help a faction with `players` of its own gets: all of the level without any, none from half the fullest side's on. */
export const helpFor = ({ level, most }, players) => (most > 0 ? level * clamp(1 - (2 * players) / most) : 0);

/** Players by faction now. `g.warHere`: who is connected to a hosted war (warseats.mjs); elsewhere every commander is here. */
function countPlayers(ai, state, rules) {
  const counts = {},
    seen = {};
  for (const s of commanderStates(ai.g)) {
    const id = s.id ?? 'me';
    seen[id] = !ai.g.warHere || ai.g.warHere.has(id) ? ai.time : state.seen[id];
    if (seen[id] === undefined || ai.time - seen[id] > rules.away) delete seen[id];
    else counts[key(s.faction)] = (counts[key(s.faction)] || 0) + 1;
  }
  state.seen = seen;
  return counts;
}

/** Follows who plays where. Called each step; it looks once a second. */
export function coopStep(ai, dt, rules = COOP) {
  if (!rules.on) return void (ai.coop = undefined);
  if (Math.floor(ai.time) === Math.floor(ai.time - dt)) return;
  const state = (ai.coop ||= { seen: {}, against: null, shares: {} }),
    counts = countPlayers(ai, state, rules),
    now = crowding(counts, rules),
    move = Math.max(1, dt) / rules.pace,
    shares = {};
  if (now.against) state.against = now.against;
  for (const { faction } of ai.g.players) {
    const k = key(faction);
    if (OUTSIDE.has(k) || k === state.against || !state.against || !enemy(faction, state.against)) continue;
    const want = now.against ? helpFor(now, counts[k] || 0) : 0,
      had = state.shares[k] || 0,
      share = had < want ? Math.min(want, had + move) : Math.max(want, had - move);
    if (share > 0) shares[k] = share;
  }
  state.shares = shares;
  if (!now.against && !Object.keys(shares).length) state.against = null;
  coopYards(ai);
}

/** How fast each helped faction's yards work, where production reads it (galacticproduction.js). Set anew from the shares, also after a load. */
export function coopYards(ai) {
  const rows = Object.keys((COOP.on && ai.coop?.shares) || {}).map(k => [k, 1 + COOP.yards * coopShare(ai, k)]);
  ai.g.warYards = rows.length ? Object.fromEntries(rows) : null;
}
/** ... for one order: the computer's ships for its fleets only, no stations, no superweapons, nothing of a player's. And a restarted foundry of the CIS's at `p` (foundry.js). */
export const yardPace = (g, q, p) =>
  ((g.warYards && q.ai && Number.isInteger(q.warFleet) && !isSuperweapon(q.type) && g.warYards[key(q.owner)]) || 1) * foundryPace(g, q, p);

/** The help a faction gets now, 0 to 1. */
export const coopShare = (ai, faction) => (COOP.on && ai?.coop?.shares[key(faction)]) || 0;

/** What a faction earns on top, out of its regular payments alone: the raise for stalled production (warai.js) comes on the same base, not on this. */
export function coopIncome(ai, payments) {
  for (const pay of payments || []) {
    const extra = pay.amount > 0 ? pay.amount * COOP.income * coopShare(ai, pay.owner) : 0;
    if (!(extra > 0)) continue;
    adjustCredits(ai.g, pay.owner, extra);
    const side = ai.sides.get(key(pay.owner));
    if (side) side.helped = (side.helped || 0) + extra;
  }
}

/** How many times its usual size a main or sector fleet may grow to. How full it is, is still told by the usual size: no fleet waits for this. */
export const coopGrowth = (ai, side) => 1 + COOP.fleets * coopShare(ai, side.faction);
/** How many main fleets a side keeps beside its usual `count`: one more for every few players more on the crowded side. */
export const coopMains = (ai, side, count) => Math.round(count * COOP.mains * coopShare(ai, side.faction));
/** How many fleets may join the first in an attack on a world of `owner`'s. */
export const coopPartners = (ai, side, owner) =>
  1 + (key(owner) === ai.coop?.against ? Math.round(COOP.partners * coopShare(ai, side.faction)) : 0);
/** What a world of the crowded side's is worth more, over what the goals say, and the odds wanted against the others who are helped. */
export function createCoop(ai) {
  const worth = ai.goalBonus,
    temper = ai.temper;
  ai.temper = (side, owner) => {
    const t = temper?.(side, owner) || 0,
      both = Math.min(coopShare(ai, side.faction), coopShare(ai, owner));
    return both > 0 ? t + COOP.others * both : t;
  };
  ai.goalBonus = (side, p) => {
    const w = worth?.(side, p) || 0,
      share = coopShare(ai, side.faction);
    return share > 0 && key(ai.g.planets[p].owner) === ai.coop.against ? w + COOP.pull * share : w;
  };
}

/** What a battle has to know of it, in its set-up, or null: { against, shares }. */
export const coopBattle = ai =>
  COOP.on && ai?.coop?.against && Object.keys(ai.coop.shares).length ? { against: ai.coop.against, shares: { ...ai.coop.shares } } : null;

/**
 * A computer side's cap in battle: `cap` and more for each of the crowded side's `foes` there after the first. `sides`: how many
 * computer sides with a raised cap are in the battle, which share what the host can run.
 */
export function coopCap(coop, faction, cap, foes, sides = 1) {
  const share = coop?.shares[key(faction)] || 0;
  if (!(share > 0) || !(foes > 1)) return cap;
  return Math.max(cap, Math.round(cap + Math.min(share * COOP.battle * (foes - 1), (COOP.most - cap) / Math.max(1, sides))));
}
