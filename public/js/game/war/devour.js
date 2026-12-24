// Galactic War fork (GPL-3.0-or-later): Darth Nihilus's Devour, on his ship the Ravager (DESIGN.md §6 decision 253).
//
// He feeds on a ship's crew. It is a superlaser in what it does and nothing like one to look at: no shot is fired. Over ten
// seconds the ship slows, its guns fall silent and it goes dark, and then nobody is left aboard: it is destroyed, whatever
// shields and hull it had. He is healed by it. The ship is saved if it gets out of his reach, or he is destroyed, in that
// time; then he has fed on nothing.
//
// Only ordinary warships: heroes' ships, a player's flagship, mega ships and superweapons are beyond him, and fighters,
// transports and stations aren't worth his hunger. The ability is added to the mod's ship in heroshipdata.js.
//
// Deterministic: no random numbers.
import { addStatus, inRange } from '../abilities.js';
import { DEVOUR, heroOf } from './heroshipdata.js';
import { isMega, isMegaHull, isSuperweapon } from './ai/megaships.js';
import { isHeroType } from './factions.js';

const popOf = t => t.num('Population_Value', 0);

/** Heroes' ships, any ship a player commands from or flies, mega ships and superweapons: no single weapon ends one (also shadowwell.js). */
export function beyondReach(world, t) {
  const type = t.type;
  return !!(
    isHeroType(type) ||
    heroOf(type.name) ||
    isMega(type) ||
    isMegaHull(type) ||
    isSuperweapon(type) ||
    t.warHero || // a ship a player commands from
    t.pilot || // or is flying
    world?.warCommander?.ship === t ||
    t.cannotDie
  );
}

/** Whether he may feed on this ship. */
export function devourable(world, t) {
  const type = t?.type;
  if (!type || t.dead || t.hyper || t.isFighter || t.squad || !t.isMobile || !(popOf(type) > 0)) return false;
  return !beyondReach(world, t);
}

/** What a computer-run Nihilus feeds on: the largest ship in reach, the nearest of those; or null. */
export function devourPrey(world, u, range) {
  let best = null,
    pop = 0,
    near = 0;
  for (const t of world.units) {
    if (!(t.player?.id >= 0) || t.player.team === u.player.team || !devourable(world, t) || !inRange(u, t, range)) continue;
    const n = popOf(t.type),
      d = (t.x - u.x) ** 2 + (t.y - u.y) ** 2;
    if (!best || n > pop || (n === pop && d < near)) [best, pop, near] = [t, n, d];
  }
  return best;
}

/** A step of it. Returns true once it is over, fed or not. */
export function devourStep(world, u, st, target, dt) {
  const d = st.data,
    { seconds, slack, heal } = DEVOUR;
  st.timer = Math.max(0, seconds - d.t); // for the button
  // saved too if a player takes the helm in time
  if (!target || target.dead || target.hyper || beyondReach(world, target) || !inRange(u, target, st.def.range * slack)) return true;
  const gone = Math.min(1, d.t / seconds);
  // the crew go one by one: four times a second
  if ((d.pulse = (d.pulse || 0) - dt) <= 0) {
    d.pulse = 0.25;
    world.fx.unitDim?.(target, gone, u);
    addStatus(world, target, {
      kind: 'DEVOURED',
      source: u,
      dur: 0.6,
      speed: 1 - gone,
      weaponDelay: 1 + 6 * gone,
      damageDealt: 1 - 0.8 * gone
    });
  }
  if (d.t < seconds) return false;
  target.warDevoured = true;
  world.kill(target, u.player);
  if (!target.dead) target.warDevoured = undefined;
  else {
    u.health = Math.min(u.maxHealth, u.health + u.maxHealth * heal);
    u.shield = Math.min(u.maxShield, u.shield + u.maxShield * heal);
    world.fx.unitFlash?.(u, [0.8, 0.05, 0.1], 1.5);
  }
  return true;
}
