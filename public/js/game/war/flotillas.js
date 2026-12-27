// Galactic War fork (GPL-3.0-or-later): corvettes and anti-fighter gunships are no fighters (DESIGN.md §6 decision 416).
//
// The mods build their corvettes and gunships in groups that move as fighters do, so Battlefront's limit on the fighters a side may have
// up counted them: beside full hangars no Tartan or Lancer could come in, and those are what a hero in a fighter is hunted with.
// In the war's battles they take room in the fleet, as any ship does, and no place of a fighter.
import { db } from '../../gamedata.js';
import { isWarMap } from './entryareas.js';

const kinds = new WeakMap();

/** Whether a ship type, or the craft its group is made of, is a corvette or a gunship built against fighters. */
export function flotilla(type) {
  if (!type) return false;
  if (!kinds.has(type)) {
    const [first] = type.list('Squadron_Units'),
      cats = ((first && db.type(first)) || type).categories();
    kinds.set(type, cats.has('CORVETTE') || cats.has('ESCORTCORVETTE') || (cats.has('GUNSHIP') && cats.has('ANTIFIGHTER')));
  }
  return kinds.get(type);
}

/** Whether a type takes none of its side's places for fighters in this battle. */
export const noFighter = (world, type) => isWarMap(world.map) && flotilla(type);
