// Galactic War fork (GPL-3.0-or-later): ships whose shots have no power of their own still know their strong side, and
// a destroyed world's debris reaches a joined page (decision 374).
//
//   SWR_TEST_MOD=<mod> node tools/test-war-facing.mjs
import assert from 'node:assert/strict';
import { gamePath, loadEngine } from '../war/headless.mjs';

await loadEngine(gamePath(), process.env.SWR_TEST_MOD);
const { World } = await import('../public/js/game/sim.js');
const { SeatLink } = await import('../public/js/game/war/seatlink.js');

// strong sides: front, left, right, back
const gun = (yaw, power, width = 80) => ({
  alive: true,
  kind: 'HARD_POINT_WEAPON_MISSILE',
  fireYaw: yaw,
  coneWidth: width,
  proj: { num: (k, d) => (k === 'AI_Combat_Power' ? power : d), bool: (k, d) => d }
});
const ship = (guns, power = 0) => ({ hardpoints: guns, type: { num: (k, d) => (k === 'AI_Combat_Power' ? power : d) } });
const sides = u => World.prototype.sideFirepower.call({}, u).map(v => Math.round(v * 100) / 100);
const bow = [gun(0, 0), gun(0, 0), gun(Math.PI / 2, 0), gun(-Math.PI / 2, 0)];
assert.deepEqual(sides(ship(bow, 4)), [2, 1, 1, 0], 'missiles without a power count alike');
assert.deepEqual(sides(ship(bow)), [0.5, 0.25, 0.25, 0], 'on a ship without one either');
assert.deepEqual(sides(ship([gun(0, 30), gun(Math.PI / 2, 10)], 400)).slice(0, 1), [300], 'those with a power count by it, as before');
assert.deepEqual(sides(ship([])), [0, 0, 0, 0]);

// debris: once a world, those already gone when the page came too
const shown = [],
  planets = [{ index: 0, destroyed: true }, { index: 1 }, { index: 2 }],
  link = { game: { galaxy: { planets }, planetDestroyed: async p => void shown.push(p.index) } },
  look = () => SeatLink.prototype.debris.call(link);
look();
planets[2].destroyed = true;
look();
look();
assert.deepEqual(shown, [0, 2]);

console.log('PASS: war facing: strong sides without a power of their own, debris on a joined page');
process.exit(0);
