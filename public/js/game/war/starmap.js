// Galactic War fork (GPL-3.0-or-later): the Death Stars on the galaxy map (DESIGN.md §6 decision 393). The game's marker for a fleet with
// one is a ball cut short, meant to be seen from one side; in the war it is the battle station's own model, smaller than a world, its
// dish turned to the player.
import * as THREE from 'three';
import { isWarGalaxy } from './wargalaxy.js';

const STAR = /^Death_Star(_II)?$/i,
  SIZE = 2.7, // its radius on the map; a world's is about 3.7
  TO_PLAYER = new THREE.Vector3(0.35, -0.75, 0.56).normalize();

/** The model of a fleet on the map, by its ships: a Death Star's own in a war, else what the game says; undefined for the common one. */
export function fleetModel(g, f) {
  const star = isWarGalaxy(g) && f.units.find(u => STAR.test(u.type.name));
  return (star && star.type.str('Space_Model_Name')) || f.units.map(u => u.type.str('Galactic_Fleet_Override_Model_Name')).find(Boolean);
}
/** Whether a fleet's model is a Death Star's own. */
export const isStarModel = (g, f, file) =>
  isWarGalaxy(g) && f.units.some(u => STAR.test(u.type.name) && u.type.str('Space_Model_Name') === file);

/** Sets a Death Star's model up for the map: its size, and which way it always faces. */
export function dressStar(inst) {
  inst.root.scale.setScalar(SIZE / (inst.radius || 1));
  // the dish: a part of its own in one model, where the superlaser comes from in the other
  inst.root.updateMatrixWorld(true);
  const at = new THREE.Vector3(),
    dish = [...inst.meshByName.values()].find(m => /dish/i.test(m.name || '')) || null,
    muzzle = inst.bones.find(b => /muzzle/i.test(b.name || ''));
  if (dish) new THREE.Box3().setFromObject(dish).getCenter(at);
  else if (muzzle) muzzle.getWorldPosition(at);
  if (at.lengthSq() > 0) inst.facing = new THREE.Quaternion().setFromUnitVectors(at.normalize(), TO_PLAYER);
}
