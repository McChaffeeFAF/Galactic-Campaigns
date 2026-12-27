// Galactic War fork (GPL-3.0-or-later): a ship on a plotted course never faces backwards for a moment (spaceflight.js, war/pace.js).
// Needs no game files. Run: node tools/test-war-route-turns.mjs
import assert from 'node:assert/strict';
import { startFlight, playFlight } from '../public/js/game/spaceflight.js';
import { keepPace } from '../public/js/game/war/pace.js';

const FRAME = 1 / 30,
  RAD = Math.PI / 180,
  turned = (a, b) => Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a)));

/** Flies a course and gives the sharpest turn in one step, in degrees. `scale(t)`: the share of its speed the ship has. */
function fly(unit, pts, scale = null) {
  const world = { time: 10, warHardpoints: true, paths: { changedLayers: 0 } },
    route = (unit.route = { pts, plannedAt: 10 });
  startFlight(unit, route, world.time, { rots: 16, idleSpeed: 0 });
  let sharpest = 0,
    steps = 0;
  for (let on = true; on && steps < 3000; steps++) {
    if (scale) keepPace(world, unit, scale(world.time - 10), FRAME);
    const h = unit.heading;
    on = playFlight(route.flight, world.time, unit);
    sharpest = Math.max(sharpest, turned(h, unit.heading) / RAD);
    world.time += FRAME;
  }
  return { sharpest, steps, keys: route.flight.keys };
}
const ship = (heading, speed) => ({
  ...{ x: 0, y: 0, heading, speed, cruise: 120, maxSpeed: 120, layer: 4 },
  ...{ accel: 30, deceleration: 30, baseAcceleration: 30, baseDeceleration: 30 }
});
// a bend of so many degrees flown at `speed`, then straight on to a stop
function bend(deg, speed, radius) {
  const a = deg * RAD,
    x = radius * Math.sin(a),
    y = radius * (1 - Math.cos(a)),
    t = 10 + (radius * a) / speed,
    far = 6 * speed;
  return [
    { x, y, h: a, speed, t, turnStep: a + 0.01 },
    { x: x + Math.cos(a) * far, y: y + Math.sin(a) * far, h: a, speed, t: t + far / speed }
  ];
}

// The way through a bend is longer than the straight line, and a ship a little slower or faster than the course speeds up or brakes
// within the first or last few units of it
for (const deg of [22.5, 45])
  for (const speed of [40, 90])
    for (const off of [-3, -1, -0.1, 0, 0.1, 1, 3]) {
      const { sharpest } = fly(ship(0, speed + off), bend(deg, speed, 500));
      assert.ok(sharpest < 3, `a ${deg} degree bend at ${speed}, ${off} off: ${sharpest.toFixed(1)} degrees in one step`);
    }

// On a straight course the change of speed is still flown as one
{
  const { keys, sharpest } = fly(ship(0, 20), [
    { x: 1200, y: 0, h: 0, speed: 80, t: 10 + 60 / 30 + (1200 - 100) / 80, turnStep: 0.4 },
    { x: 2000, y: 0, h: 0, speed: 80, t: 35.75 }
  ]);
  assert.ok(keys.length > 3 && sharpest < 0.1, 'a ship gets up to speed within the first leg');
}

// Slowed again and again on the way, it still ends its course facing the way it flew, and doesn't wait at its end
{
  const { sharpest, steps, keys } = fly(ship(0, 90), bend(45, 90, 500), t => (Math.floor(t) % 2 ? 0.5 : 1));
  assert.ok(sharpest < 3, `slowed on the way: ${sharpest.toFixed(1)} degrees in one step`);
  assert.ok(
    steps <= Math.ceil(keys.at(-1).t * 30) + 2,
    `it is done when its course is: ${steps} steps for ${(keys.at(-1).t * 30).toFixed(1)}`
  );
}
console.log('ok: ships on a course never face backwards for a moment');
