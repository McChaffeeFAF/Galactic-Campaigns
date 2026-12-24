// Galactic War fork (GPL-3.0-or-later): the opening white-out of a great blast is trimmed, and nothing else (war/softflash.js).
import assert from 'node:assert/strict';
import { FLASH, softFlash } from '../public/js/game/war/softflash.js';

const track = f => Float32Array.from({ length: 32 }, (_, i) => f(i));
const emitter = (size, colour, blend = 1) => ({ blend, tracks: [colour, colour, colour, colour, size, track(() => 0), track(() => 0)] });
const spike = emitter(
  track(i => (i < 4 ? 30000 - i * 5000 : 13000)),
  track(i => (i < 4 ? 127 : 40))
);
const ring = emitter(
  track(i => 100 + i * 300),
  track(() => 200)
); // a shock ring grows: it is no spike
const small = emitter(
  track(i => (i < 3 ? 2000 : 500)),
  track(() => 255)
);
const smoke = { ...spike, blend: 2 };
const def = { name: 'x', leave: true, emitters: [spike, ring, small, smoke] };
spike.trail = ring;
const before = structuredClone(def),
  soft = softFlash(def);

assert.deepEqual(def, before, "the mod's own effect is left alone");
assert.notEqual(soft, def);
assert.equal(softFlash(def), soft, 'worked out once');
const s = soft.emitters[0];
assert.ok(Math.max(...s.tracks[4]) <= 13000 * FLASH.over, 'the glow opens at about the size it settles to');
assert.ok(Math.max(...s.tracks[0]) <= 40 * FLASH.over, 'and at that brightness');
assert.deepEqual([...s.tracks[4].slice(4)], [...spike.tracks[4].slice(4)], 'what follows is as it was');
assert.equal(s.trail, soft.emitters[1], 'a trail still belongs to an emitter of the same effect');
for (const i of [1, 2, 3]) assert.deepEqual(soft.emitters[i].tracks, def.emitters[i].tracks, 'other emitters are untouched');
const plain = { emitters: [ring, small] };
assert.equal(softFlash(plain), plain, 'an effect without a spike is itself');
console.log('PASS war soft flash');
