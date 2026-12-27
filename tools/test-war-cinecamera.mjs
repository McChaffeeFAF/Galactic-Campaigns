// Galactic War fork (GPL-3.0-or-later): the cinematic camera moves smoothly while the battle's clock goes in steps (cinematic.js).
import assert from 'node:assert/strict';
import { Cinematic } from '../public/js/game/cinematic.js';

/** Runs the camera's clock at 60 pictures a second while the battle's goes `rate` times a second; returns the steps it took. */
function run({ rate, speed = 1, seconds = 10, stopAt = Infinity }) {
  const game = { world: { time: 100 }, speed },
    cam = Object.assign(Object.create(Cinematic.prototype), { game, lastTime: 100 }),
    steps = [];
  for (let i = 1; i <= seconds * 60; i++) {
    const t = Math.min(i / 60, stopAt);
    game.world.time = 100 + (Math.floor(t * rate + 1e-9) / rate) * speed;
    steps.push(cam.elapsed(game.world.time, 1 / 60));
  }
  return { steps, off: cam.lastTime - game.world.time, cam };
}
for (const [rate, speed] of [
  [15, 1],
  [30, 1],
  [15, 2],
  [4, 1]
]) {
  const { steps, off } = run({ rate, speed }),
    even = speed / 60;
  assert.ok(
    steps.every(x => Math.abs(x - even) < even * 0.6),
    `${rate} a second at speed ${speed}: even steps`
  );
  assert.ok(Math.abs(off) < 0.3 * speed, 'and it keeps to the battle');
}
// it stops with the battle, and is there at once after a leap
const { steps, cam } = run({ rate: 15, stopAt: 5 });
assert.equal(steps.at(-1), 0);
assert.ok(Math.abs(cam.elapsed(400, 1 / 60) - 295) < 1);
assert.equal(cam.lastTime, 400);
cam.game.paused = true;
assert.equal(cam.elapsed(400.1, 1 / 60), 0);
console.log('ok');
