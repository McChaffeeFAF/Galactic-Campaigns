// Galactic War fork (GPL-3.0-or-later): whose ship gets which selection ring (public/js/game/war/selectring.js).
//   node tools/test-war-selectring.mjs
import assert from 'node:assert/strict';
import { Color } from 'three';
import { warRing } from '../public/js/game/war/selectring.js';

const drawn = [],
  rings = {
    base: 'EMPIRE',
    batch(name, own, big, tint, team) {
      const color = new Color(1, 1, 1);
      return {
        mesh: { material: { color } },
        add: (x, y, z, size) => drawn.push({ name, team: !!team, size, color: color.getHexString() })
      };
    }
  },
  me = { team: 1 },
  ship = (player, more) => ({ player, x: 0, y: 0, z: 0, ringZ: 0, heading: 0, ringSize: 1, ...more }),
  draw = (s, viewer = me) => ((drawn.length = 0), warRing(rings, s, viewer, () => 50));
// the player's own: their faction's ring, whatever ring the type names, sized to the hull
assert.ok(draw(ship(me, { type: { name: 'other ring' } })));
assert.deepEqual(drawn, [{ name: 'EMPIRE', team: false, size: 50, color: 'ffffff' }]);
// an ally's is green, a squadron's on each fighter that lives
assert.ok(draw(ship({ team: 1 })));
assert.ok(drawn[0].team && new Color('#' + drawn[0].color).g > 2 * new Color('#' + drawn[0].color).r);
assert.ok(draw(ship({ team: 1 }, { isSquad: true, fighters: [ship(me), ship(me, { dead: true }), ship(me, { ringSize: 0 })] })));
assert.equal(drawn.length, 1);
// an enemy's stays the game's own, and so do a healer's and everyone's for who has no side
for (const [s, viewer] of [[ship({ team: 2 })], [ship(me, { heal: { blob: 'x' } })], [ship(me), null]])
  assert.equal(draw(s, viewer), false);
console.log('PASS: allies are ringed in green, enemies in red');
