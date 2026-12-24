// Galactic War fork (GPL-3.0-or-later): passive bonuses in war space battles, two of them abilities the engine runs only on land (sim.js
// damage; DESIGN.md §6 decision 200).
//
//   - Redirect_Blaster: the ship blocks or turns away this share of the blaster shots that hit it (the Viscount 25%,
//     Ackbar's cruiser, the Liberty and the Admonition 15%). Missiles, torpedoes and bombs get through.
//   - Find_Weakness: the ship does this much more damage to the large ships the ability names.
//
//   - The Rebels' superweapon hunter (decision 201) takes less damage, and does more to superweapons and mega ships.
//
// A ship takes hundreds of shots, so each hit is lowered by the share rather than some hits stopped: the same on
// average, and it draws no random number. Enhance_Defense isn't here: the mod leaves it switched off on its ships.
import { HUNTER, isHunter } from './heroshipdata.js';

const read = new WeakMap();
const none = Object.freeze({ block: 0, bonus: 0, on: null });

function passivesOf(type) {
  let p = read.get(type);
  if (p) return p;
  p = none;
  for (const a of type.sub('Abilities').flatMap(n => n.children)) {
    const tag = a.tag.toUpperCase();
    if (tag === 'REDIRECT_BLASTER_ABILITY')
      p = { ...p, block: Math.min(1, Math.max(p.block, a.num('Block_Chance', 0) + a.num('Redirect_Chance', 0))) };
    else if (tag === 'FIND_WEAKNESS_ABILITY')
      p = {
        ...p,
        bonus: a.num('Damage_Bonus_Percentage', 0),
        on: a
          .val('Applicable_Unit_Categories')
          .toUpperCase()
          .split(/[\s,|]+/)
          .filter(Boolean)
      };
  }
  read.set(type, p);
  return p;
}

const HEAVY_SHOT = /MISSILE|TORPEDO|ROCKET|BOMB/i;

/** What a hit on a `target` type from a ship of type `by` with the projectile `proj` is multiplied by. */
export function passiveHit(target, by, proj) {
  let k = 1;
  if (proj && !HEAVY_SHOT.test(proj.str('Projectile_Category') + ' ' + proj.name)) k -= passivesOf(target).block;
  if (isHunter(target.name)) k *= HUNTER.guard;
  if (by && isHunter(by.name)) {
    const cats = target.categories();
    if (cats.has('SUPER') || cats.has('DREADNOUGHT')) k *= HUNTER.prey;
  }
  const w = by ? passivesOf(by) : none;
  if (w.bonus) {
    const cats = target.categories();
    if (w.on.some(c => cats.has(c))) k *= 1 + w.bonus;
  }
  return k;
}
