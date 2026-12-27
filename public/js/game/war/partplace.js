// Galactic War fork (GPL-3.0-or-later): a hard point of our own ships is where its gun, engine or bay is (DESIGN.md §6).
//
// Our guns are part of the ship's model, and the bone of their hard point is the end of the barrels as they rest (gunturrets.js). The
// engine marks, aims at, hits and burns a hard point where that bone is, so all of it was up to 92 units beside the gun, over open hull
// or beside the ship, and stayed there while the gun turned away. Its place is on the gun now (partplaces.js); what the gun
// itself reaches and how far it turns are still measured from the bone, and its shots leave from its barrels.
import { PART_PLACES } from './partplaces.js';

/** Called as a hard point is fitted to its ship (sim.js Unit.attachHardpoint), once its bones are known. */
export function placePart(unit, hp) {
  const { def } = hp,
    ship =
      PART_PLACES[
        unit.type
          .str('Space_Model_Name')
          .replace(/\.\w+$/, '')
          .toUpperCase()
      ];
  if (!ship) return;
  const gun = def.str('War_Turret_Muzzles') && (def.str('War_Turret_Bone') || def.str('Fire_Bone_A')),
    at = ship[(gun || def.str('Attachment_Bone')).toUpperCase()];
  if (!at) return;
  hp.gunLocal = hp.local;
  // (a model lies nose first along -Y, a ship along +X: Unit.localOf)
  hp.local = { ...hp.local, x: -at[1] * unit.scale, y: at[0] * unit.scale, z: at[2] * unit.scale };
}
