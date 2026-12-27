// Galactic War fork (GPL-3.0-or-later): the Global AI's mega-ship limit (decision 112).
//
// A mega ship is a super star destroyer: a warship of Remake's DREADNOUGHT category (the Executor,
// Viscount, Subjugator, Praetor, Mandator II, Assertor, Arc Hammer). The Eclipses and the
// superweapons (the Death Stars, the Galaxy Gun) don't count; they are the Empire's to save for
// (decision 113). Heroes' own ships don't count either. Each AI side buys only while it has fewer than MEGA_LIMIT, and keeps a place
// for its faction's own flagship: until it has one, it holds at most one other mega ship.
// A side with players gets what is left of the faction's places when its players have all they may (decision 410).
// What players donate for comes on top (gifts.js), within the faction's places (war/megalimits.js, decision 392).
import { isHeroType } from '../factions.js';

const key = x => String(x || '').toUpperCase();

export const MEGA_LIMIT = 2;
/** Decision 234: one is ordered only while the side's fleets are no further below strength than this. PROVISIONAL. */
export const MEGA_SHORTFALL = 0.15;
/** Each faction's own flagship, by type name. Factions not listed have none: any two will do. */
export const PRIMARY_MEGA = {
  EMPIRE: /^Executor_Star_Dreadnought$/i,
  REBELALLIANCE: /^(Viscount_Star_Defender|War_Expanse_Dreadnought)/i,
  CRIMINALUNDERWORLD: /^(Subjugator_Zann|War_Consortium_Dreadnought)/i,
  CIS: /^Subjugator_CIS$/i
};
/** Not mega ships, though Remake files them as dreadnoughts. */
const NOT_MEGA = /^(Eclipse|Galaxy_Gun|Death_Star|War_Viscount_Hunter|War_Mass_Shadow|War_Dark_Reaper)/i;

/** The superweapons and the Eclipses: never ordinary fleet filler (their purchase is decision 113's). */
export const isSuperweapon = t => !!t && (t.categories().has('SUPER') || NOT_MEGA.test(t.name));
export const isMega = t => !!t && t.categories().has('DREADNOUGHT') && !NOT_MEGA.test(t.name);
/** Decision 38: the Assertor and the Lucrehulk Battleship count as mega ships whatever their category. */
/** Not mega ships for a commander: the Arc Hammer is a hero (decision 37), the rest are encounter and multiplayer variants. */
const NOT_MEGA_HULL = /^Arc_Hammer|(_Encounter|_MP|_Template)$/i;
const ALSO_MEGA = /^(Assertor_Super_Star_Destroyer|Lucrehulk_Battleship)/i;
/** The commander's mega-ship test (decision 172): the AI's list (isMega) plus decision 38's two. */
export const isMegaHull = t => (isMega(t) && !NOT_MEGA_HULL.test(t.name)) || (!!t && ALSO_MEGA.test(t.name) && !NOT_MEGA_HULL.test(t.name));
export const isPrimaryMega = (faction, t) => !!PRIMARY_MEGA[key(faction)]?.test(t.name);

/** The side's mega ships, built and queued: { total, primary }. */
export function megaCount(g, faction, at) {
  const out = { total: 0, primary: 0 };
  const add = t => {
    if (!isMega(t)) return;
    out.total++;
    if (isPrimaryMega(faction, t)) out.primary++;
  };
  // built ones; heroes' own flagships (Piett's Executor, Zann's Valor) are not the AI's to count
  for (const { record } of at.values()) {
    const t = record.carries || record.type;
    if (!isHeroType(t)) add(t);
  }
  for (const p of g.planets)
    for (const list of Object.values(p.production || {})) for (const q of list) if (q.ai && key(q.owner) === key(faction)) add(q.type);
  return out;
}

/** Whether the side may order one more of type t, given its count (`limit` and `led`: megalimits.js computerShare). */
export function megaAllowed(faction, t, count) {
  if (!isMega(t)) return true;
  const limit = count.limit ?? MEGA_LIMIT;
  if (count.total >= limit) return false;
  if (!PRIMARY_MEGA[key(faction)] || isPrimaryMega(faction, t)) return true;
  // a place stays open for the flagship until there is one, the computer's or a player's
  return count.primary > 0 || !!count.led || count.total < limit - 1;
}
