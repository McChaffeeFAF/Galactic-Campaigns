// Galactic War fork (GPL-3.0-or-later): passive bonuses in war space battles, two of them abilities the engine runs only on land (sim.js
// damage; DESIGN.md §6 decision 200).
//
//   - Redirect_Blaster: the ship blocks or turns away this share of the blaster shots that hit it (the Viscount 25%,
//     Ackbar's cruiser, the Liberty and the Admonition 15%). Missiles, torpedoes and bombs get through.
//   - Find_Weakness: the ship does this much more damage to the large ships the ability names.
//
//   - A bomber's torpedoes, missiles and bombs do more to ships and stations (decision 344): under Battlefront's flight limit each
//     squadron flies one craft at a time, which carries a single craft's load. Heroes keep their own figures (herocraft.js).
//   - The Rebels' superweapon hunter (decision 201) takes less damage, and does more to superweapons and mega ships.
//
// A ship takes hundreds of shots, so each hit is lowered by the share rather than some hits stopped: the same on
// average, and it draws no random number. Enhance_Defense isn't here: the mod leaves it switched off on its ships.
import { bomberType } from './bomberroom.js';
import { isHeroCraft } from './herocraft.js';
import { FEUDS, heroOf, HUNTER, isHunter } from './heroshipdata.js';

/** What a bomber's warhead does to a ship or station, times the mod's. PROVISIONAL. */
export const BOMBER_WARHEAD = { damage: 3 };
const CRAFT = ['FIGHTER', 'INTERCEPTOR', 'BOMBER', 'GUNSHIP', 'TRANSPORT'];
const bombers = new WeakMap();
function bombs(by) {
  if (!bombers.has(by)) bombers.set(by, by.behaviors().has('FIGHTER_LOCOMOTOR') && bomberType(by));
  return bombers.get(by) && !isHeroCraft(by);
}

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

/** Whether `target` is the ship of the one hero that the hero on `by` is after (heroshipdata.js FEUDS). */
export function isFoe(by, target) {
  const f = FEUDS[heroOf(by?.name)?.hero];
  return !!f && (heroOf(target?.name)?.hero === f.hero || !!f.types?.includes(target?.name));
}

const HEAVY_SHOT = /MISSILE|TORPEDO|ROCKET|BOMB/i;

/** What a hit on a `target` type from a ship of type `by` with the projectile `proj` is multiplied by. */
export function passiveHit(target, by, proj) {
  let k = 1;
  if (proj) {
    if (!HEAVY_SHOT.test(proj.str('Projectile_Category') + ' ' + proj.name)) k -= passivesOf(target).block;
    else if (by && bombs(by)) {
      const cats = target.categories();
      if (!CRAFT.some(c => cats.has(c))) k *= BOMBER_WARHEAD.damage;
    }
  }
  if (isHunter(target.name)) k *= HUNTER.guard;
  if (by && isHunter(by.name)) {
    const cats = target.categories();
    if (cats.has('SUPER') || cats.has('DREADNOUGHT')) k *= HUNTER.prey;
  }
  if (by && isFoe(by, target)) k *= FEUDS[heroOf(by.name).hero].damage; // decision 440
  const w = by ? passivesOf(by) : none;
  if (w.bonus) {
    const cats = target.categories();
    if (w.on.some(c => cats.has(c))) k *= 1 + w.bonus;
  }
  return k;
}
