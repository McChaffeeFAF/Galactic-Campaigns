// Galactic War fork (GPL-3.0-or-later): what some heroes do for their side in a space battle (DESIGN.md §6 decision 440).
//
//   - General Kalani's Analysis: the longer the battle lasts, the more damage his side's ships near him do.
//   - Natasi Daala is Reckless: while the enemy has the larger fleet, her side's ships near her do more.
//   - Gilad Pellaeon's Orderly withdrawal: his side's retreat countdown runs faster (officertactics.js retreatPace).
//   - A hero with someone to settle with (heroshipdata.js FEUDS) does more damage to that ship (passives.js), and a computer-run one
//     goes for it when it is near.
//
// Each half second a short status on every ship it reaches, which lapses by itself (as commanderbattle.js aura). Deterministic: no
// random numbers, and nothing kept that isn't worked out again from the battle. Not in autoresolve. All of it can be seen
// (abilitystate.js), and its numbers are told beside the ship (herowords.js).
import { addStatus } from '../abilities.js';
import { ANALYSIS, FEUDS, heroOf, ORDERLY, RECKLESS } from './heroshipdata.js';
import { battleOdds } from './officerraids.js';
import { isFoe } from './passives.js';
import { strikeStates } from './forcestrike.js';
import { stormWinds } from './storm.js';
import { droidStates, markedBy } from './droids.js';
import { separatistBeat, separatistStates } from './separatists.js';

const STEP = 0.5;
const heroes = new WeakMap();
const heroName = u => {
  if (!u.type) return null;
  if (!heroes.has(u.type)) heroes.set(u.type, heroOf(u.type.name)?.hero || null);
  return heroes.get(u.type);
};
const about = u => !u.dead && !u.hyper && !u.retreatFlight;
const dist2 = (a, b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;

/** How much more damage Analysis is worth by now. */
export const analysis = time => Math.min(ANALYSIS.most, Math.floor(time / ANALYSIS.every + 1e-6) * ANALYSIS.step);

/** What a hero's aura gives now: { kind, damage, reach }, or null. */
function auraOf(w, u) {
  const hero = heroName(u);
  if (hero === 'kalani') {
    const damage = analysis(w.time);
    return damage > 0 ? { kind: 'GW_ANALYSIS', damage, reach: ANALYSIS.reach } : null;
  }
  if (hero === 'daala' && battleOdds(w, u.player.team) >= RECKLESS.odds)
    return { kind: 'GW_RECKLESS', damage: RECKLESS.damage, reach: RECKLESS.reach };
  return null;
}

/** Each step of a war's battle, from World.updateEnd. */
export function heroTick(w, dt = 0) {
  if (w.warStorms?.length) stormWinds(w, dt); // Teneniel Djo's (storm.js)
  const beat = Math.floor(w.time / STEP);
  if (w.warHeroBeat === beat) return;
  // (a battle's first beat, or a restored one's, mends nothing: what was due was done before it was saved)
  const secs = w.warHeroBeat === undefined ? 0 : STEP;
  w.warHeroBeat = beat;
  separatistBeat(w, secs);
  const auras = [];
  for (const u of w.units) {
    if (!heroName(u) || !about(u)) continue;
    const a = auraOf(w, u);
    if (a) auras.push({ ...a, u });
  }
  w.warHeroAuras = auras;
  for (const { u, kind, damage, reach } of auras)
    for (const o of w.units)
      if (!o.dead && !o.hyper && !o.isStation && o.player?.team === u.player.team && dist2(o, u) <= reach * reach)
        addStatus(w, o, { kind, source: null, dur: STEP * 2, damageDealt: 1 + damage });
}

/** How much faster a side's retreat countdown runs with Pellaeon in the battle. */
export const orderly = (w, player) =>
  player && w?.units?.some(u => heroName(u) === 'pellaeon' && !u.dead && u.player?.team === player.team) ? ORDERLY.pace : 1;

/** The players whose countdown runs. */
const leaving = w => [
  w.retreat?.active?.player,
  ...(w.warBattleAI?.withdrawals || []).filter(W => !W.done && W.left > 0).map(W => W.player)
];

/** For abilitystate.js: rows [ship, state, number, other ship]. The `says-` ones are words, not looks (herowords.js). */
export function heroStates(w, rows) {
  for (const { u, kind, damage, reach } of w.warHeroAuras || []) {
    if (!about(u)) continue;
    const state = kind === 'GW_ANALYSIS' ? 'analyst' : 'reckless';
    rows.push([u, state, reach, null], [u, 'says-' + state, Math.round(damage * 100), null]);
  }
  for (const u of w.units) {
    const hero = heroName(u);
    if (!hero || !about(u)) continue;
    if (hero === 'pellaeon' && leaving(w).some(p => p && p.team === u.player?.team))
      rows.push([u, 'orderly', 0, null], [u, 'says-orderly', ORDERLY.pace, null]);
    if (hero === 'kyp') strikeStates(w, u, rows);
    droidStates(w, u, rows);
    separatistStates(w, u, rows);
    const prey = foeNear(w, u, u.maxRange || 0);
    if (prey) rows.push([u, 'feud', 0, prey], [prey, 'mark', 0, null]);
  }
}

/** Whom a computer-run ship attacks: `target`, but for a hero whose foe is about as near as the guns reach. */
export function feudAim(w, u, target) {
  const mark = markedBy(u); // HK-47's (droids.js)
  if (mark && about(mark) && !mark.cloaked && (!w.canSee || w.canSee(u.player, mark.squad || mark))) return mark.squad || mark;
  return (FEUDS[heroName(u)]?.chase && foeNear(w, u, (u.maxRange || 0) * 1.5)) || target;
}

/** The nearest ship in reach that a hero has something to settle with, or null. */
function foeNear(w, u, reach) {
  if (!FEUDS[heroName(u)]) return null;
  let best = null;
  for (const o of w.units)
    if (about(o) && !o.cloaked && o.targetableUnit !== false && o.player?.team !== u.player?.team && isFoe(u.type, o.type))
      if (dist2(o, u) <= reach * reach && (!best || dist2(o, u) < dist2(best, u))) best = o;
  return best;
}
