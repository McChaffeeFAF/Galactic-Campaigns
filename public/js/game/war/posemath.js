// Galactic War fork (GPL-3.0-or-later): the trigonometry of a unit's pose, worked out once for each pose.
//
// The simulation places every hardpoint, muzzle and firing arc from its ship's heading, pitch and roll, and asked for
// their sines and cosines again for each: about a sixth of a big battle's step went there. Here a unit keeps the last
// ones beside the angles they were made from. The angles themselves are the key, so nothing has to say when a ship
// turned, and the numbers are the same to the last bit as working them out afresh (tools/test-war-posemath.mjs).

// Where a unit keeps its pose's numbers and a hardpoint its arc's edges: symbols, so that what walks an object's fields
// (a saved battle, the page's copy of a battle worker's, a comparison of two) never meets them.
export const POSE = Symbol('pose'),
  EDGES = Symbol('edges');

class PoseMath {
  constructor() {
    this.heading = NaN;
    this.cosHeading = 1;
    this.sinHeading = 0;
    this.pitch = NaN;
    this.cosPitch = 1;
    this.sinPitch = 0;
    this.roll = NaN;
    this.cosRoll = 1;
    this.sinRoll = 0;
  }
}

/**
 * The sines and cosines of a unit's heading, pitch and roll as they are now. Good until the unit turns. A unit has a
 * `POSE` field from the start (sim.js Unit); anything else that is placed like a unit gets one of its own here.
 */
export function poseMath(unit) {
  const pose = unit[POSE] || (unit[POSE] = new PoseMath()),
    heading = unit.heading,
    pitch = unit.pitch || 0,
    roll = unit.roll || 0;
  if (heading !== pose.heading) {
    pose.heading = heading;
    pose.cosHeading = Math.cos(heading);
    pose.sinHeading = Math.sin(heading);
  } else if (heading === 0) pose.sinHeading = heading; // 0 and -0 are equal as keys, and their sines are not the same
  if (pitch !== pose.pitch) {
    pose.pitch = pitch;
    pose.cosPitch = Math.cos(pitch);
    pose.sinPitch = Math.sin(pitch);
  }
  if (roll !== pose.roll) {
    pose.roll = roll;
    pose.cosRoll = Math.cos(roll);
    pose.sinRoll = Math.sin(roll);
  }
  return pose;
}

// How far an estimate must be from a cone's edge to be believed. The estimates below are good to about 1e-15; the
// slow answer decides anything nearer the edge than this.
const NEAR = 1e-6,
  TINY = 1e-100; // below this a length has lost its digits

/** What insideCone and underCone need to know of a cone's half angle (radians). */
export const coneEdge = half => ({ half, cos: half < Math.PI ? Math.cos(half) : -2, sin: half < Math.PI / 2 ? Math.sin(half) : 2 });

/**
 * Whether the direction (x, y) lies within the cone's half angle of the x axis: 1 yes, 0 no, -1 too near the edge to
 * say without the angle itself. Never disagrees with Math.abs(Math.atan2(y, x)) <= half.
 */
export function insideCone(cone, x, y) {
  const length = Math.sqrt(x * x + y * y);
  if (!(length > TINY)) return -1;
  if (x > (cone.cos + NEAR) * length) return 1;
  return x < (cone.cos - NEAR) * length ? 0 : -1;
}

/** The same for a height above the ground plane: Math.abs(Math.atan2(z, Math.hypot(x, y))) <= half. */
export function underCone(cone, x, y, z) {
  const length = Math.sqrt(x * x + y * y + z * z),
    height = z < 0 ? -z : z;
  if (!(length > TINY)) return -1;
  if (height < (cone.sin - NEAR) * length) return 1;
  return height > (cone.sin + NEAR) * length ? 0 : -1;
}
