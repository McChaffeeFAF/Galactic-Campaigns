// Galactic War fork (GPL-3.0-or-later): how many mega ships a faction may have at once (DESIGN.md §6 decision 392). The places are the
// faction's: its players' ships and the computer's take the same ones, from the order on, and a place is free again once the ship is
// lost, sold or traded in. At most half of a faction's players, rounded up, have one at a time. Heroes' own ships take no place.
// The most of each hull is also in the types themselves (typeoverlay.js MEGA_CAPS), so nothing can build past it.
import { isHeroType } from './factions.js';
import { MEGA_LIMIT, isMegaHull, isPrimaryMega } from './ai/megaships.js';
import { commanderStates } from './commanders.js';

const key = x => String(x || '').toUpperCase();

/** The hulls with places, and how many of each. */
export const MEGA_PLACES = [
  ['Executor', 1, /^Executor_Star_Dreadnought$/i],
  ['Viscount', 1, /^Viscount_Star_Defender/i],
  ['Expanse', 1, /^War_Expanse_Dreadnought/i],
  ['Consortium', 1, /^War_Consortium_Dreadnought/i],
  ['Vengeance', 1, /^War_Vengeance_Dreadnaught/i],
  ['Subjugator', 1, /^Subjugator_/i],
  ['Praetor', 2, /^Praetor_Battlecruiser/i],
  ['Mandator II', 2, /^Mandator_II_/i],
  ['Assertor', 2, /^Assertor_Super_Star_Destroyer/i]
].map(([name, most, is]) => ({ name, most, is }));

/** The place a hull takes, or null. */
export const megaPlace = t => (t && !isHeroType(t) && MEGA_PLACES.find(p => p.is.test(t.name))) || null;
/** Whether a hull counts for the players' half: anything with a place, and decision 38's two. */
const isLarge = t => !!t && (!!megaPlace(t) || (isMegaHull(t) && !isHeroType(t)));

/** How many of a faction's players may have one at a time. */
export const megaPlayers = players => Math.ceil(players / 2);

/**
 * A faction's mega ships: { places: { name: { held, by: [who] } }, players, most, holders: [id] }. `by` names the commanders and
 * says 'the computer' for the computer's. `mine`: the lane of an order (commander.js) by the commander's id.
 */
export function megaCensus(g, faction) {
  const side = key(faction),
    states = commanderStates(g).filter(s => key(s.faction) === side && s.flagship),
    owner = new Map(states.flatMap(s => (s.nids || []).map(n => [n, s]))),
    alone = !g.warSeats,
    places = {},
    holders = new Set();
  const add = (t, s, order) => {
    if (!isLarge(t)) return;
    if (s) holders.add(s.id ?? 'me');
    const place = megaPlace(t);
    if (!place) return;
    const p = (places[place.name] ||= { held: 0, by: [] });
    p.held++;
    p.by.push(`${s ? (alone ? 'you' : s.name || 'a commander') : 'the computer'}${order ? ' (on order)' : ''}`);
  };
  for (const f of g.fleets)
    if (key(f.owner) === side) for (const u of f.units) if (!u.dead) add(u.carries || u.type, owner.get(u.nid) || null, false);
  for (const p of g.planets)
    for (const q of p.production?.space || [])
      if (key(q.owner) === side && !q.refit)
        add(q.type, q.commander ? states.find(s => alone || String(q.lane || '').endsWith(':' + s.id)) || null : null, true);
  return { places, players: states.length, most: megaPlayers(states.length), holders: [...holders] };
}

/** Why a commander can't take a hull now, or null. `own`: the hull of theirs she replaces. */
export function megaBlock(census, id, type, own = null) {
  if (!census || !isLarge(type)) return null;
  const place = megaPlace(type),
    p = place && census.places[place.name];
  if (p && p.held - (megaPlace(own) === place ? 1 : 0) >= place.most)
    return `Your side may have ${place.most === 1 ? 'one' : place.most} ${place.name}${place.most === 1 ? '' : 's'}: ${p.by.join(' and ')}.`;
  const others = census.holders.filter(h => h !== (id ?? 'me')).length;
  if (others >= census.most)
    return `Half of your side's players may have a mega ship at a time, and ${others === 1 ? 'one has' : `${others} have`}. Donate to have the computer build one.`;
  return null;
}

/**
 * Decision 410: the computer's part of a faction with players: the places its players can't fill, at most half of them having one,
 * and never fewer than MEGA_LIMIT. `led`: a player flies the faction's flagship, so no place is kept for it. Null without players.
 * `types`: the hulls the faction can build.
 */
export function computerShare(g, faction, types) {
  const states = commanderStates(g).filter(s => key(s.faction) === key(faction) && s.flagship);
  if (!states.length) return null;
  const names = new Set(types.map(t => megaPlace(t)?.name).filter(Boolean)),
    all = MEGA_PLACES.reduce((n, p) => n + (names.has(p.name) ? p.most : 0), 0),
    theirs = new Set(states.flatMap(s => s.nids || []));
  const led =
    g.fleets.some(f => f.units.some(u => !u.dead && theirs.has(u.nid) && isPrimaryMega(faction, u.carries || u.type))) ||
    g.planets.some(p =>
      (p.production?.space || []).some(q => q.commander && key(q.owner) === key(faction) && isPrimaryMega(faction, q.type))
    );
  return { limit: Math.max(MEGA_LIMIT, all - megaPlayers(states.length)), led };
}

/** What a side's players are told of its places: one line. `types`: the hulls the side can build in this war. */
export function megaLine(census, types) {
  const names = new Set(types.map(t => megaPlace(t)?.name).filter(Boolean)),
    rows = MEGA_PLACES.filter(p => names.has(p.name)).map(p => {
      const at = census.places[p.name];
      return `${p.name} ${at?.held || 0} of ${p.most}${at ? ` (${at.by.join(', ')})` : ''}`;
    });
  if (!rows.length) return '';
  return `Your side's mega ships: ${rows.join(', ')}. Players with one: ${census.holders.length} of ${census.most} at a time.`;
}
