// Galactic War fork (GPL-3.0-or-later): Centerpoint Station (DESIGN.md §6 decisions 255 and 262).
//
// It hangs at Corellia and belongs to whoever holds the world. From era 3 it works, with one recharge for two powers:
//   - it seizes a fleet: after a warning, one enemy fleet still at the world aimed at is at Corellia, facing what is there;
//   - it seals a world: every lane to and from one planet is closed for a few minutes. A fleet already on its last lane arrives,
//     one further off stops a world short, and nobody leaves, except the beaten side of a battle.
// Every battle over Corellia from then on may damage it: 5% in the first, 10 points more in each after (decision 382). That ends its powers
// (`dark`) until it is repaired (decision 267): the side that holds Corellia pays, a part at a time, and starts again if the world
// changes hands. Repaired, it is as new, and the chance starts from 5%. `free` is when it was first damaged, and stays.
//
// In battle it is scenery only: there is nothing to shoot at.
//
// Deterministic: the rolls come from the AI's saved seed. All state is the world's (`ai.centerpoint`, saved by warai.js), and
// the closed world is also on the galaxy (`g.warSealed`), where the lanes are read.
import { adjustCredits } from '../galacticeconomy.js';
import { isWarGalaxy } from './wargalaxy.js';

const key = x => String(x || '').toUpperCase();

/** PROVISIONAL, but for the site, the era and the roll. Galactic seconds. */
export const CENTERPOINT = {
  site: 'Corellia_GC',
  era: 3,
  first: 0.05,
  step: 0.1,
  every: 600,
  warning: 60,
  sealed: 180,
  repair: { parts: 10, cost: 4000, every: 60 } // each part's cost in credits, and the time it takes
};
const C = CENTERPOINT;

const sites = new WeakMap(); // asked for every world the AI weighs
export function centerpointSite(g) {
  let at = sites.get(g);
  if (at === undefined || g.planets[at] === undefined) sites.set(g, (at = g.planets.findIndex(p => key(p.name) === key(C.site))));
  return g.planets[at] || null;
}
export const isCenterpointSite = (g, p) => key(g.planets[p]?.name) === key(C.site);
export const centerpointState = ai => (ai.centerpoint ||= { battles: 0, next: 0 });

/** 'dormant', 'active' or 'damaged'; null without it (another map, or Corellia destroyed). */
export function centerpointCondition(ai) {
  const site = isWarGalaxy(ai.g) && centerpointSite(ai.g);
  if (!site || site.destroyed || site.warPlaceholder) return null;
  if (ai.centerpoint?.dark) return 'damaged';
  return (ai.g.warEra || 0) >= C.era ? 'active' : 'dormant';
}

/** The chance the next battle over Corellia damages it. */
export const centerpointRisk = ai => Math.min(1, C.first + C.step * (ai.centerpoint?.battles || 0));

// ---- the lanes --------------------------------------------------------------------------------------------------------

/** Whether the lane from one world to another is closed: by the station, or into the shroud's home (shroudtaint.js). Asked at every step of every route. */
export const laneSealed = (g, a, b) =>
  (g.warSealed !== undefined && (g.warSealed === a || g.warSealed === b)) || (g.warVeiled !== undefined && g.warVeiled === b);

export function seal(ai, p, by) {
  const s = centerpointState(ai);
  s.seal = { p, by, until: ai.time + C.sealed };
  s.next = ai.time + C.every;
  ai.g.warSealed = p;
}
function unseal(ai) {
  const s = ai.centerpoint;
  if (!s?.seal) return null;
  const p = s.seal.p;
  s.seal = null;
  delete ai.g.warSealed;
  return p;
}

// ---- seizing a fleet ---------------------------------------------------------------------------------------------------

/** Brings what is left at the world of the ships aimed at (`nids`) to Corellia. Returns how many came. */
export function seize(ai, { p, owner, nids }) {
  const g = ai.g,
    site = centerpointSite(g),
    want = new Set(nids),
    came = [];
  for (const f of g.fleets) {
    if (f.leg || f.planet !== p || key(f.owner) !== key(owner)) continue;
    const taken = f.units.filter(u => !u.dead && want.has(u.nid));
    if (!taken.length) continue;
    const left = f.units.filter(u => !taken.includes(u));
    came.push({ f, taken, left });
  }
  if (!came.length) return 0;
  // each fleet comes as its own, so that a commander's stays apart from the AI's
  const fleets = came.map(({ f, taken, left }) => {
    if (left.length) {
      f.units = left;
      f = { owner: f.owner, units: taken, pos: null, path: [], dest: -1, leg: null, slot: f.slot };
      g.fleets.push(f);
    }
    f.planet = site.index;
    return f;
  });
  // from here as any arrival (galactic.js, where it steps the fleets)
  const game = ai.game;
  if (game?.story) game.story.objectCache = null;
  for (const f of fleets) game?.story?.fleetEntered?.(f, site);
  game?.mergeFleets?.();
  for (const f of fleets) game?.battles?.arrive?.(f, site.index);
  ai.invalidate?.();
  return came.reduce((n, { taken }) => n + taken.length, 0);
}

// ---- damage ------------------------------------------------------------------------------------------------------------

/** A space battle is over at p (galacticbattles.js, multiside.js, galactic.js: once each). True when it broke the station. */
export function centerpointBattle(game, p, random) {
  const ai = game?.ai;
  if (!ai?.g || !isWarGalaxy(ai.g) || !isCenterpointSite(ai.g, p) || centerpointCondition(ai) !== 'active') return false;
  const s = centerpointState(ai),
    chance = centerpointRisk(ai);
  s.battles++;
  const hit = (random || (() => ai.roll()))() < chance;
  ai.goalEvents.push({
    time: Math.round(ai.time),
    faction: ai.g.planets[p].owner,
    weapon: 'Centerpoint',
    event: hit ? 'superweapon-broken' : 'superweapon-shaken',
    battle: s.battles,
    chance: +chance.toFixed(2)
  });
  if (hit) {
    s.free ??= ai.time;
    s.dark = true;
    s.repair = null;
    s.aim = null;
    unseal(ai);
  }
  game.warCenterpoint?.(hit ? 'broken' : 'shaken', ai.g.planets[p], { risk: centerpointRisk(ai) });
  return hit;
}

/** These hold garrisons only, and repair nothing. */
const IDLE = ['PIRATES', 'INDEPENDENTS', 'NEUTRAL', 'HOSTILE'];

/** Each step while it is damaged: the side that holds Corellia pays for the next part of the work, once it can. */
function repairStep(ai, s, site) {
  const { parts, cost, every } = C.repair;
  if (!site || site.destroyed) return;
  if (s.repair && key(s.repair.by) !== key(site.owner)) s.repair = null;
  if (IDLE.includes(key(site.owner))) return;
  if (s.repair && ai.time < s.repair.next) return;
  if (s.repair?.paid >= parts) {
    s.dark = false;
    s.repair = null;
    s.battles = 0;
    s.next = ai.time;
    ai.goalEvents.push({ time: Math.round(ai.time), faction: site.owner, weapon: 'Centerpoint', event: 'superweapon-repaired' });
    ai.game?.warCenterpoint?.('repaired', site, { by: site.owner });
    return;
  }
  const player = ai.g.players?.find(p => key(p.faction) === key(site.owner));
  if (!player || player.credits < cost) return;
  adjustCredits(ai.g, player.faction, -cost);
  if (!s.repair) ai.game?.warCenterpoint?.('repairing', site, { by: site.owner });
  s.repair = { by: site.owner, paid: (s.repair?.paid || 0) + 1, next: ai.time + every };
}

/** Each step: the seal runs out, and an aim ends when the world it was made from is no longer that side's. */
export function centerpointStep(ai) {
  const s = ai.centerpoint;
  if (!s) return;
  const site = centerpointSite(ai.g);
  if (s.dark) repairStep(ai, s, site);
  if (s.seal && (ai.time >= s.seal.until || site?.destroyed)) {
    const p = unseal(ai);
    ai.game?.warCenterpoint?.('open', ai.g.planets[p]);
  }
  if (s.aim && (site?.destroyed || key(site?.owner) !== key(s.aim.by))) {
    const p = s.aim.p;
    s.aim = null;
    ai.game?.warCenterpoint?.('foiled', ai.g.planets[p]);
  }
}

/** After a save is loaded. */
export function restoreCenterpoint(ai, saved) {
  ai.centerpoint = saved && structuredClone(saved);
  // (a save from before it could be repaired)
  if (ai.centerpoint?.free !== undefined) ai.centerpoint.dark ??= true;
  delete ai.g.warSealed;
  if (ai.centerpoint?.seal) ai.g.warSealed = ai.centerpoint.seal.p;
}
