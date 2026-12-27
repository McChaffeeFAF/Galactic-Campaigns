// Galactic War fork (GPL-3.0-or-later): which way a ship is drawn (DESIGN.md §6 decision 413).
//
// Between two steps of a battle the engine writes a ship's pose straight into its matrix (unitposes.js) and leaves its quaternion as it
// was, for speed. What is drawn on a ship by its quaternion would stay behind while the ship turns, and hang beside its hull.
import * as THREE from 'three';

const _turn = new THREE.Matrix4();

/** The turn `object` (a unit's own, at the top of the scene) is drawn with, into `out`. */
export const shownTurn = (object, out) => out.setFromRotationMatrix(_turn.extractRotation(object.matrix));

/** Astern in a ship's own space: its bow looks along -y (unit.syncObj turns it by its heading and a quarter). */
export const ASTERN = Object.freeze([0, 1, 0]);
