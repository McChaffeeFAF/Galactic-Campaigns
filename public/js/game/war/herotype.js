// Galactic War fork (GPL-3.0-or-later): the named hero inside a hero's container type (decision 164).
//
// A hero can ride in a group: a HeroCompany lists it in Company_Units, but Vader's `Black_Squadron` is a Squadron whose
// Squadron_Units are eight Black TIE Fighters and then `TIE_Advanced`, the named hero. The group itself is not named, and
// its first member is a fighter, so the galactic hero row and the respawn list (which looked at Company_Units, or the
// first member) never saw him. This finds the named member in either list.
import { db } from '../../gamedata.js';

/** The named hero among a type's Company_Units and Squadron_Units, or null. */
export function namedMember(type) {
  if (!type?.list) return null;
  return [...type.list('Company_Units'), ...type.list('Squadron_Units')].map(n => db.type(n)).find(m => m?.bool('Is_Named_Hero')) || null;
}
