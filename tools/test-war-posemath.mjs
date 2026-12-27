// Galactic War fork (GPL-3.0-or-later): the kept trigonometry of a unit's pose (war/posemath.js) is the same, to the
// last bit, as working it out afresh, whatever turned the unit in between; and the quick cone answers never disagree
// with the angles they stand in for. No game data.
import assert from 'node:assert/strict';
import '../public/js/detmath.js';
const { poseMath, coneEdge, insideCone, underCone } = await import('../public/js/game/war/posemath.js');
const { placeOnUnit } = await import('../public/js/game/sim.js');

let seed = 77;
const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296,
  same = (a, b, what) => assert(Object.is(a, b), `${what}: ${a} is not ${b}`);

// ---- the pose: every way an angle can change, zeros of both signs, not yet set, not a number ----
const unit = { x: 10, y: -20, z: 5, heading: 0, pitch: undefined, roll: undefined };
const angles = [0, -0, 1e-9, Math.PI, -Math.PI, Math.PI / 2, 7, -40, NaN, undefined];
for (let i = 0; i < 20000; i++) {
  const pick = () => (rnd() < 0.3 ? angles[Math.floor(rnd() * angles.length)] : (rnd() - 0.5) * 8);
  if (rnd() < 0.6) unit.heading = pick();
  if (rnd() < 0.4) unit.pitch = pick();
  if (rnd() < 0.4) unit.roll = pick();
  const pose = poseMath(unit),
    pitch = unit.pitch || 0,
    roll = unit.roll || 0;
  same(pose.cosHeading, Math.cos(unit.heading), 'cosine of the heading');
  same(pose.sinHeading, Math.sin(unit.heading), 'sine of the heading');
  same(pose.cosPitch, Math.cos(pitch), 'cosine of the pitch');
  assert(pose.sinPitch === Math.sin(pitch), 'sine of the pitch');
  same(pose.cosRoll, Math.cos(roll), 'cosine of the roll');
  assert(pose.sinRoll === Math.sin(roll), 'sine of the roll');
}
console.log('ok   a pose follows its angles');

// ---- a point on a unit, against the sums written out ----
const plain = (u, f, l, up, h) => {
  const r = u.roll || 0,
    p = u.pitch || 0;
  if (r) [l, up] = [l * Math.cos(r) + up * Math.sin(r), up * Math.cos(r) - l * Math.sin(r)];
  if (p) [f, up] = [f * Math.cos(p) - up * Math.sin(p), f * Math.sin(p) + up * Math.cos(p)];
  const c = Math.cos(h),
    s = Math.sin(h);
  return [u.x + c * f - s * l, u.y + s * f + c * l, (u.z || 0) + up];
};
for (let i = 0; i < 20000; i++) {
  const u = { x: rnd() * 1e4, y: rnd() * 1e4, z: 0, heading: 0, pitch: 0, roll: 0 };
  for (let turn = 0; turn < 3; turn++) {
    if (rnd() < 0.7) u.heading = (rnd() - 0.5) * 7;
    if (rnd() < 0.5) u.pitch = rnd() - 0.5;
    if (rnd() < 0.5) u.roll = rnd() - 0.5;
    const f = rnd() * 300 - 150,
      l = rnd() * 300 - 150,
      up = rnd() * 90 - 45,
      h = rnd() < 0.3 ? rnd() * 6 : u.heading, // a turret's own heading
      out = placeOnUnit(u, f, l, up, {}, h);
    plain(u, f, l, up, h).forEach((v, k) => same(out['xyz'[k]], v, 'a point on a unit'));
  }
}
console.log('ok   points on a unit are where they were');

// ---- the cones: directions anywhere, and right at the edge ----
let told = 0,
  asked = 0;
for (let i = 0; i < 400000; i++) {
  const half = rnd() < 0.2 ? [0, Math.PI / 2, Math.PI, 180 * (Math.PI / 180), 90 * (Math.PI / 180)][Math.floor(rnd() * 5)] : rnd() * 3.3,
    edge = coneEdge(half),
    at = rnd() < 0.5 ? (rnd() - 0.5) * 6.4 : (rnd() < 0.5 ? half : -half) + (rnd() - 0.5) * 10 ** -Math.floor(rnd() * 16),
    size = 10 ** (rnd() * 8 - 3),
    x = rnd() < 0.02 ? 0 : Math.cos(at) * size,
    y = rnd() < 0.02 ? 0 : Math.sin(at) * size,
    z = (rnd() - 0.5) * size * (rnd() < 0.5 ? 1 : 1e-6),
    quick = insideCone(edge, x, y),
    high = underCone(edge, x, z, y);
  if (quick >= 0) assert.equal(quick === 1, Math.abs(Math.atan2(y, x)) <= half, `cone ${half}: (${x}, ${y})`);
  if (high >= 0) assert.equal(high === 1, Math.abs(Math.atan2(y, Math.hypot(x, z))) <= half, `height ${half}: (${x}, ${z}, ${y})`);
  told += quick >= 0;
  asked++;
}
assert.equal(insideCone(coneEdge(1), 0, 0), -1, 'no direction at all is left to the angle');
assert.equal(insideCone(coneEdge(1), NaN, 1), -1);
assert(told > asked * 0.5, 'most directions are told quickly');
console.log('ok   the cones agree with the angles');
{
  const unit = { heading: 1, pitch: 0, roll: 0 };
  poseMath(unit);
  assert.deepEqual(Object.keys(unit), ['heading', 'pitch', 'roll'], "what walks a ship's fields does not meet the kept numbers");
}
console.log('PASS: war posemath');
process.exit(0);
