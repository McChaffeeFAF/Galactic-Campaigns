// Galactic War fork (GPL-3.0-or-later): how a side saves for a superweapon (DESIGN.md §6 decision 279).
//
// The Empire and the Rebels held back everything they had until they could pay for one in full, and built no ships for six to nine
// minutes at a time. In every test war their strength collapsed then, and the Consortium, which saves for nothing, took the
// galaxy. Now a share of the income is put aside and the rest still buys fleets: the weapon comes later. The Sith and the Dark Reaper's
// builders have always done this and count their own (massshadow.js, darkreaper.js, both created after this).
import { fiscalCycleSeconds, playerIncome } from '../../galacticeconomy.js';
import { unrestShare } from '../unrest.js';

/** PROVISIONAL. The share of the income put aside (0.6 at first: the Consortium still built four ships to their three). */
export const SAVED_SHARE = 0.35;
/** PROVISIONAL. The share a main side puts aside while another holds this many times its worlds (decision 282). */
export const BEHIND = { share: 0.2, by: 1.15 };
const MAIN = ['EMPIRE', 'REBELALLIANCE', 'CRIMINALUNDERWORLD'];
const key = x => String(x || '').toUpperCase();

/** What share of its income a side puts aside now: little while it is losing ground to another main side, which needs fleets first. */
export function savedShare(g, faction) {
  const held = new Map(MAIN.map(k => [k, 0])),
    mine = key(faction);
  if (!held.has(mine) || !g.planets) return SAVED_SHARE;
  for (const p of g.planets)
    if (held.has(key(p.owner)) && !p.destroyed && !p.warPlaceholder && !p.background) held.set(key(p.owner), held.get(key(p.owner)) + 1);
  const own = held.get(mine);
  return [...held].some(([k, n]) => k !== mine && n >= BEHIND.by * own) ? BEHIND.share : SAVED_SHARE;
}

/** What a side keeps back this turn of the `wanted` its superweapon needs. Kept in side.saving, which is saved with the war. */
export function putAside(ai, side, player, q, wanted, { income = playerIncome, cycle = fiscalCycleSeconds, lost = unrestShare } = {}) {
  const s = side.saving;
  if (!s || !(wanted > 0)) return wanted;
  const passed = Math.max(0, ai.time - (s.counted ?? s.since ?? ai.time)),
    paid = Math.max(0, income(ai.g, side.faction)) * (1 - lost(ai.g, side.faction)); // what it really gets (decision 280)
  s.counted = ai.time;
  s.wanted = wanted; // (what its players see, and give to: gifts.js)
  s.aside = Math.min(
    wanted,
    Math.max(0, player.credits - (q?.unpaid || 0)),
    (s.aside || 0) + (savedShare(ai.g, side.faction) * passed * paid) / cycle()
  );
  return s.aside;
}

/** The reserve asked for so far (superweapons.js, starforge.js) becomes a share of the income. */
export function createSaving(ai) {
  const all = ai.superweaponReserve;
  ai.superweaponReserve = (side, player, q, ...more) => putAside(ai, side, player, q, all(side, player, q, ...more) || 0);
}
