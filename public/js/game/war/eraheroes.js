// Galactic War fork (GPL-3.0-or-later): heroes who join their faction in a later era (DESIGN.md decision 183).
//
// Remake's grand map gives the Rebels Leia, Luke, Han and Chewbacca and Rogue Squadron from the start. In a new war they
// are taken off the map until their era begins (war/ai/goals.js), then arrive at the capital, or at the richest world
// left if it has fallen. Those still to come are kept in `ai.eraHeroes`, saved with the AI; a war begun before this has
// no such list and keeps the heroes it has. Once a hero has arrived, deaths and returns are Remake's own.
import { db } from '../../gamedata.js';
import { placeStartingForce } from '../galaxy.js';
import { hostile } from './multiside.js';
import { shroudCalls } from './shroud.js';

const key = x => String(x || '').toUpperCase();

/** Each hero's faction, ship on the map and the era they arrive in. */
export const ERA_HEROES = [
  { faction: 'RebelAlliance', type: 'Tantive_IV', from: 3 }, // Leia
  { faction: 'RebelAlliance', type: 'Luke_Skywalker_X_Wing', from: 4, called: true }, // Luke, Red 5; sooner if the shroud is loose (decision 272)
  { faction: 'RebelAlliance', type: 'Millennium_Falcon', from: 4 }, // Han and Chewbacca
  { faction: 'RebelAlliance', type: 'Rogue_Squadron', from: 5 }
];

/** A new war: every hero of the list is still to come. */
export const heroesToCome = () => ERA_HEROES.map(h => h.type);

/** A faction's seat: its capital while it holds it, else its richest world. With `quiet`, of the worlds with no enemy in orbit, if any. */
export function arrivalPlanet(g, faction, quiet = false) {
  if (quiet) {
    const foes = new Set(g.fleets.filter(f => !f.leg && f.units.length && hostile(faction, f.owner)).map(f => f.planet)),
      at = arrivalPlanet({ ...g, planets: g.planets.map(p => (foes.has(p.index) ? null : p)) }, faction);
    if (at) return at;
  }
  const mine = p => p && !p.destroyed && !p.background && !p.warPlaceholder && key(p.owner) === key(faction);
  const home = g.planets[g.players.find(p => key(p.faction) === key(faction))?.home];
  if (mine(home)) return home;
  return g.planets.filter(mine).sort((a, b) => b.type.num('Planet_Credit_Value', 0) - a.type.num('Planet_Credit_Value', 0))[0];
}

/** Each AI think: keeps the heroes still to come off the map, and brings in those whose era has begun. Returns arrivals. */
export function tendEraHeroes(ai, { find = n => db.type(n), place = placeStartingForce } = {}) {
  if (!ai.eraHeroes?.length) return [];
  const g = ai.g,
    level = ai.era?.level || 1,
    arrived = [];
  const waiting = new Map(ERA_HEROES.filter(h => ai.eraHeroes.includes(h.type)).map(h => [key(h.type), h]));
  let changed = false;
  for (const [k, h] of waiting) {
    if (level < h.from && !(h.called && shroudCalls(ai))) continue;
    const at = arrivalPlanet(g, h.faction, true),
      type = find(h.type);
    if (!type) waiting.delete(k); // not in this version of the mod
    if (!at || !type) continue;
    place(at, h.faction, type, g.fleets);
    waiting.delete(k);
    arrived.push(h.type);
    ai.goalEvents?.push({ time: Math.round(ai.time), faction: h.faction, event: 'hero', target: `${h.type} at ${at.name}` });
  }
  // the story may place one a moment after the start, so this looks every time
  for (let i = g.fleets.length - 1; i >= 0; i--) {
    const f = g.fleets[i],
      left = f.units.filter(u => !waiting.has(key((u.carries || u.type)?.name)));
    if (left.length === f.units.length) continue;
    changed = true;
    f.units.splice(0, f.units.length, ...left);
    if (!left.length) g.fleets.splice(i, 1);
  }
  ai.eraHeroes = [...waiting.values()].map(h => h.type);
  if (changed || arrived.length) ai.game?.syncFleetViews?.();
  return arrived;
}
