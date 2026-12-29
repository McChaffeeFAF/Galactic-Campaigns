// Galactic War fork (GPL-3.0-or-later): gives the leaders and admirals the ships of the current era (decisions 55 and
// 187; the table is in heroshipdata.js).
//
// Looked at on every AI think, never as a one-off when an era begins, so it also covers what Remake's story places
// later, a hero who comes back from a loss, and wars saved before this. For each hero:
//   - the ship becomes the era's, the same record, wherever the fleet is parked and no battle is held there;
//   - there is only ever one: a second copy (the story places some heroes an era after ours, and brings lost ones back
//     by the old ship's name) is taken off;
//   - one who is missing arrives at the capital: FIRST_SECONDS after their era allows it, or once Remake's own waiting
//     time has passed since the loss. The story can't be left to do that, as it only watches for the old ships.
// `ai.heroShips` (saved): { seen: [heroes met], gone: { hero: time first missed }, prize: [heroes],
// reborn?: hero }.
import { db } from '../../gamedata.js';
import { placeStartingForce } from '../galaxy.js';
import { arrivalPlanet } from './eraheroes.js';
import { namedMember } from './herotype.js';
import { HEAVY_POWER, HERO_BACK, HERO_SHIPS, heroOf } from './heroshipdata.js';

const key = x => String(x || '').toUpperCase();
const typeOf = u => u.carries || u.type;

/** A hero not met yet is given this long to be placed by Remake's story, which picks their planet. */
export const FIRST_SECONDS = 30;

/** How long a hero the mod's story brings back is gone (storyplots.js), by the ship; `remake`: the story's own wait. */
export function heroWait(name, remake, find = n => db.type(n)) {
  const h = heroOf(name);
  if (h) return h.back;
  const type = find(name);
  if (!type) return remake;
  const flown = namedMember(type) || type,
    is = (...names) => names.some(n => flown.categories().has(n));
  if (is('DREADNOUGHT') || flown.num('AI_Combat_Power', 0) >= HEAVY_POWER) return HERO_BACK.heavy;
  return is('CAPITAL', 'DESTROYER', 'BATTLECRUISER', 'BATTLESHIP') ? HERO_BACK.warship : HERO_BACK.light;
}

/** The ship a hero should have now, by name, or null while their era hasn't come. */
export function shipFor(h, level, prize = false) {
  if (prize && h.prize) return h.prize.ship;
  return h.ships[Math.min(h.ships.length, Math.max(1, level)) - 1];
}

export function tendHeroShips(ai, { find = n => db.type(n), place = placeStartingForce } = {}) {
  const g = ai.g,
    level = ai.era?.level || 1,
    now = ai.time || 0,
    state = (ai.heroShips ||= { seen: [], gone: {}, prize: [] }),
    fighting = f => !!ai.game?.warZones?.zones?.has('p' + f.planet);
  // every copy of every hero, and those the engine already has waiting to return
  const here = new Map(HERO_SHIPS.map(h => [h, []])),
    waiting = new Map(),
    strays = []; // of a hero nobody else may have (IG-88, whom the mod gives the Underworld)
  for (const f of g.fleets)
    for (const u of f.units) {
      const h = heroOf(typeOf(u)?.name);
      if (h && !u.dead && key(f.owner) === key(h.faction)) here.get(h).push({ f, u });
      else if (h?.only && !u.dead) strays.push({ f, u });
    }
  for (const p of g.planets)
    for (const e of p.killedHeroes || []) {
      const h = heroOf(e.type);
      if (h && key(e.owner) === key(h.faction)) waiting.set(h, e);
      else if (h?.only) p.killedHeroes = p.killedHeroes.filter(o => o !== e);
    }
  let changed = false;
  for (const { f, u } of strays) {
    if (fighting(f)) continue;
    f.units.splice(f.units.indexOf(u), 1);
    if (!f.units.length) g.fleets.splice(g.fleets.indexOf(f), 1);
    changed = true;
  }
  const note = (h, event, target) => ai.goalEvents?.push({ time: Math.round(now), faction: h.faction, event, target });
  for (const h of HERO_SHIPS) {
    // dead for good: any copy goes, and nothing brings them back
    if (h.ends && ai.ending?.[h.ends] !== undefined) {
      for (const { f, u } of here.get(h)) {
        if (fighting(f)) continue;
        f.units.splice(f.units.indexOf(u), 1);
        if (!f.units.length) g.fleets.splice(g.fleets.indexOf(f), 1);
        changed = true;
      }
      for (const p of g.planets) if (p.killedHeroes) p.killedHeroes = p.killedHeroes.filter(e => heroOf(e.type) !== h);
      delete state.gone[h.hero];
      continue;
    }
    if (h.prize?.when) {
      const kept = ai.ending?.[h.prize.unless] !== undefined;
      if (ai.ending?.[h.prize.when] !== undefined && !kept && !state.prize.includes(h.hero)) {
        state.prize.push(h.hero);
        if (h.prize.reborn) state.reborn = h.hero;
      }
    } else if (h.prize && level >= h.prize.from && !state.prize.includes(h.hero)) {
      const world = g.planets.find(p => key(p.name) === key(h.prize.world));
      if (world && !world.destroyed && key(world.owner) === key(h.faction)) state.prize.push(h.hero);
    }
    const type = find(shipFor(h, level, state.prize.includes(h.hero))),
      copies = here.get(h);
    if (!type) continue; // not their era yet, or a mod without this ship
    // reborn: the old self is gone with whatever ship carried it, and the new one is at their world at once
    if (state.reborn === h.hero) {
      if (copies.some(c => fighting(c.f))) continue;
      const world = g.planets.find(p => key(p.name) === key(h.prize.reborn)),
        at = world && !world.destroyed && key(world.owner) === key(h.faction) ? world : arrivalPlanet(g, h.faction, true);
      if (!at) continue;
      for (const { f, u } of copies) {
        f.units.splice(f.units.indexOf(u), 1);
        if (!f.units.length) g.fleets.splice(g.fleets.indexOf(f), 1);
      }
      for (const p of g.planets) if (p.killedHeroes) p.killedHeroes = p.killedHeroes.filter(e => heroOf(e.type) !== h);
      changed = true;
      if (!place(at, h.faction, type, g.fleets)) continue;
      delete state.reborn;
      delete state.gone[h.hero];
      note(h, 'reborn', `${type.name} at ${at.name}`);
      continue;
    }
    // the one kept: already in the era's ship, else the first
    copies.sort((a, b) => (typeOf(b.u) === type) - (typeOf(a.u) === type));
    const [kept, ...spare] = copies;
    for (const { f, u } of spare) {
      if (fighting(f)) continue;
      f.units.splice(f.units.indexOf(u), 1);
      if (!f.units.length) g.fleets.splice(g.fleets.indexOf(f), 1);
      changed = true;
    }
    if (kept) {
      if (!state.seen.includes(h.hero)) state.seen.push(h.hero);
      delete state.gone[h.hero];
      const { f, u } = kept;
      if (typeOf(u) === type || f.leg || !(f.planet >= 0) || fighting(f)) continue;
      note(h, 'hero-ship', `${typeOf(u).name} to ${type.name}`);
      u.type = type;
      delete u.carries;
      changed = true;
      continue;
    }
    const due = waiting.get(h);
    if (due) {
      due.type = type.name; // returns by the engine's own clock (galacticherorespawn.js)
      delete state.gone[h.hero];
      continue;
    }
    const since = (state.gone[h.hero] ??= now);
    if (now - since < (state.seen.includes(h.hero) ? h.back : FIRST_SECONDS)) continue;
    const at = arrivalPlanet(g, h.faction, true);
    if (!at || !place(at, h.faction, type, g.fleets)) continue;
    if (!state.seen.includes(h.hero)) state.seen.push(h.hero);
    delete state.gone[h.hero];
    note(h, 'hero', `${type.name} at ${at.name}`);
    changed = true;
  }
  if (changed) {
    if (ai.game?.story) ai.game.story.objectCache = null;
    ai.invalidate?.();
    ai.game?.syncFleetViews?.();
  }
}
