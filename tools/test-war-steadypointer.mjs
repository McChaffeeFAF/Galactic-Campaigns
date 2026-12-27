// Galactic War fork (GPL-3.0-or-later): the pointer over a ship stays still, and doesn't drop out between two ships (decision 415).
import assert from 'node:assert/strict';
import { Pointers } from '../public/js/game/pointers.js';
import { LINGERS, lingers, stillFrame } from '../public/js/game/war/steadypointer.js';

assert.equal(stillFrame('POINTER_SELECT', 4), 2);
assert.equal(stillFrame('POINTER_SELECT', 1), -1);
assert.equal(stillFrame('POINTER_ATTACK', 8), -1, 'the others move as they did');

const over = { name: 'POINTER_SELECT' };
assert.ok(lingers(over, 'POINTER_NORMAL', 1000));
assert.ok(lingers(over, 'POINTER_NORMAL', 1000 + LINGERS - 1));
assert.ok(!lingers(over, 'POINTER_SELECT', 1150), 'a ship under it again');
assert.ok(lingers(over, 'POINTER_NORMAL', 1300), 'and it waits anew');
assert.ok(!lingers(over, 'POINTER_NORMAL', 1300 + LINGERS));
assert.ok(!lingers(over, 'POINTER_ATTACK', 1000), 'an enemy under it shows at once');
assert.ok(!lingers({ name: 'POINTER_ATTACK' }, 'POINTER_NORMAL', 1000));

const shown = [],
  el = { style: { set cursor(c) { shown.push(c); } } }; // prettier-ignore
const pointers = new Pointers(el);
pointers.name = 'POINTER_SELECT';
pointers.show({ frames: ['a', 'b', 'c', 'd'], delay: 1 });
await new Promise(r => setTimeout(r, 30));
assert.deepEqual(shown, ['c']);
assert.equal(pointers.timer, null);
console.log('the pointer over a ship is steady');
