// Galactic War fork (GPL-3.0-or-later): the shroud (DESIGN.md §6 decisions 255 and 264): where it is, how strong it has
// grown, the worlds it holds and the one it reaches for. A surprise: until it wakes there is no state here at all, and nothing a
// player can see may hint at it. It wakes soon after Centerpoint Station is
// first damaged (decision 267), once in a war. What it takes, and how it is beaten, is in shroudwar.js.
//
// Deterministic, and no rolls. All state is the world's (`ai.shroud`, saved by warai.js), in galactic seconds.

const key = x => String(x || '').toUpperCase();

/** PROVISIONAL. */
export const SHROUD = {
  site: 'The_Maw_GC',
  least: 0.15, // its strength as it wakes, of 1
  tells: [0, 300, 720, 1200], // when the mission log says more of it, after it woke (omens.js)
  caution: 0.1, // how much better every side's odds must be to attack another while it is loose
  rest: 120, // and how long each side waits after one attack or raid on another before the next
  hunted: 900, // the computer sides leave its home to the players until this long after the last of the mission, then hunt it (ai/starhunt.js)
  lifts: 720, // and this long after it woke their heroes go for the worlds it holds
  wakes: 25, // this long after the station is damaged, so that the news of that is read first
  grown: 2700 // left alone this long, it is at its full strength
};

/** It wakes at its site, or does so again. Null without that world. */
export function wakeShroud(ai) {
  const home = ai.g.planets.find(p => key(p.name) === key(SHROUD.site));
  if (!home || home.destroyed) return null;
  return (ai.shroud = { home: home.index, woke: ai.time, since: ai.time, at: ai.time, worlds: [], aim: null });
}

/** 0 when there is none, else from `least` to 1. */
export const shroudStrength = ai =>
  ai?.shroud ? Math.min(1, SHROUD.least + ((1 - SHROUD.least) * Math.max(0, ai.time - ai.shroud.since)) / SHROUD.grown) : 0;

export const shroudHolds = (ai, p) => !!ai?.shroud && ai.shroud.worlds.includes(p);
/** The same, or its home once that has gone dark: what the map shows as its own. */
export const shroudOwns = (ai, p) => shroudHolds(ai, p) || (!!ai?.shroud?.holds && ai.shroud.home === p);

/** It reaches for a world, to be there in `seconds`. */
export function reachFor(ai, p, seconds) {
  ai.shroud.aim = { p, at: ai.time, until: ai.time + seconds };
}
/** How far along its way there it is, 0 to 1. */
export function shroudReach(ai) {
  const a = ai?.shroud?.aim;
  return a ? Math.min(1, Math.max(0, (ai.time - a.at) / Math.max(1, a.until - a.at))) : 0;
}

/** The ships of heroes strong in the Force, of any side. PROVISIONAL list. */
const FORCE = new Set(
  [
    'Luke_Skywalker_X_Wing',
    'Luke_XWing',
    'Black_Squadron', // Darth Vader
    'Black_Squadron_War_Anakin',
    'Palpatine',
    'War_Palpatine_Star_Destroyer',
    'War_Palpatine_Assertor',
    'War_Palpatine_Eclipse_II',
    'Mara_Jade_Z95_Headhunter',
    'Dying_Sun', // Darth Glovoc
    'Ravager', // Darth Nihilus
    'Ouroboros', // Silri
    'War_Maul_Kandosii', // Darth Maul
    'War_Maul_Keldabe',
    'War_Ventress_Sabaoth',
    'War_Ahsoka_Eta_2',
    'War_Teneniel_Battledragon',
    'War_Lumiya_Centurion',
    'War_Kyp_X_Wing'
  ].map(key)
);
export const isForceHero = type => FORCE.has(key(type?.name));

/** The sides it cannot feel, so it never reaches for what is theirs: the Vong are outside the Force, and the CIS's crews are droids (decision 463). */
const UNFELT = new Set(['VONG', 'CIS']);
export const shroudBlind = side => UNFELT.has(key(side));

/** What keeps it from a world: 'reaper' (in a Dark Reaper's aura, ai.reap), 'hero' (one of the Force is there), or null. */
export function shroudWard(ai, p) {
  if (ai.reap?.worlds?.[p]) return 'reaper';
  const there = f => !f.leg && f.planet === p && f.units.some(u => !u.dead && (isForceHero(u.type) || isForceHero(u.carries)));
  return ai.g.fleets?.some(there) ? 'hero' : null;
}

/** The station's first damage lets it out: once, however often that is repaired and damaged again. */
function stir(ai) {
  const s = ai.centerpoint;
  if (s?.free === undefined) return;
  if (s.woke === undefined) {
    if (ai.time < s.free + SHROUD.wakes) return;
    s.woke = ai.time;
    s.omen = 0;
    if (!ai.shroud) wakeShroud(ai);
  }
  if (!ai.shroud || s.omen >= SHROUD.tells.length || ai.time < s.woke + SHROUD.tells[s.omen]) return;
  ai.game?.warOmen?.(s.omen++);
}

/** Whether a side holds back from a world for now: it is loose, and the side sent a fleet at another not long ago. Never from its worlds. */
export const shroudRests = (ai, side, p) => ai.time < (side.lastSent ?? -Infinity) + SHROUD.rest && shroudCaution(ai, p) > 0;

/** When the computer sides begin to hunt it. */
export const shroudHunted = ai => (ai.centerpoint?.woke ?? 0) + SHROUD.tells.at(-1) + SHROUD.hunted;

/** Whether ordinary attacks leave a world alone: its home and what it holds, which only a hero can free. Not a capital it won in battle. */
export const shroudShuns = (ai, p) => shroudOwns(ai, p) && !ai.shroud.stormed?.includes(p);

/** Whether heroes yet to come are called by it (eraheroes.js): their side would have nobody to send. */
export const shroudCalls = ai => !!ai.shroud && ai.time >= (ai.centerpoint?.woke ?? Infinity) + SHROUD.lifts;

/** Something is loose that every side fears: this, or the Yuuzhan Vong (vong.js). */
const menaced = ai => !!ai?.shroud || (ai?.vong?.came !== undefined && ai.vong.over === undefined);
/** What every side adds to the odds it needs to attack a world (ai/fighting.js), while something is loose. Not against that. */
export const shroudCaution = (ai, p) =>
  menaced(ai) && p !== ai.shroud?.home && !shroudHolds(ai, p) && key(ai.g?.planets?.[p]?.owner) !== 'VONG' ? SHROUD.caution : 0;

/** Each step: while the world it reaches for is kept from it, it comes no nearer and grows no stronger. */
export function shroudStep(ai) {
  stir(ai);
  const s = ai.shroud;
  if (!s) return;
  const passed = Math.max(0, ai.time - s.at);
  s.at = ai.time;
  if (!s.aim) return;
  s.aim.held = shroudWard(ai, s.aim.p);
  if (!s.aim.held) return;
  s.since += passed;
  s.aim.at += passed;
  s.aim.until += passed;
}

/** How strongly it is felt at a world, 0 to 1: at its home and the worlds it holds, and faintly at the one it reaches for. */
export function shroudPresence(ai, p) {
  const s = ai?.shroud;
  if (!s) return 0;
  if (p === s.home || s.worlds.includes(p)) return 0.6 + 0.4 * shroudStrength(ai);
  return s.aim?.p === p ? 0.2 + 0.4 * shroudReach(ai) : 0;
}
/** A battle's set-up carries it, for the sky (shroudsky.js). */
export function shroudSetup(game, setup) {
  const p = setup?.campaign?.planet,
    felt = setup?.mode === 'space' && Number.isInteger(p) ? shroudPresence(game.ai, p) : 0;
  if (felt) setup.warShroud = felt;
  return setup;
}

/** It has taken a world. */
export function takeWorld(ai, p) {
  const s = ai.shroud;
  if (!s.worlds.includes(p)) s.worlds.push(p);
  if (s.aim?.p === p) s.aim = null;
}
/** A world is free of it again. */
export function freeWorld(ai, p) {
  if (ai.shroud) ai.shroud.worlds = ai.shroud.worlds.filter(x => x !== p);
}
/** Beaten, but not for good: back home, holding nothing, as weak as when it woke. */
export const shrinkBack = ai => ai.shroud && wakeShroud(ai);
