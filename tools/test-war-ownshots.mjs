// Galactic War fork (GPL-3.0-or-later): the shots of a player's own craft on their page (public/js/game/war/ownshots.js).
//   node tools/test-war-ownshots.mjs
import assert from 'node:assert/strict';
import { drawnHere, isCopy } from '../public/js/game/war/ownshots.js';

let id = 0;
const net = {},
  shot = name => ({ id: ++id, def: { name } });
// a big ship's batteries: the host fires them, and the page has drawn nothing
const battery = shot('Turbolaser');
assert.equal(isCopy(net, battery, 0), false);
// what the page drew itself comes back once for each, and stays left out
drawnHere(net, 'Laser', 1000);
drawnHere(net, 'Laser', 1010);
const back = [shot('Laser'), shot('Laser'), shot('Laser')];
assert.deepEqual(
  back.map(p => isCopy(net, p, 1100)),
  [true, true, false]
);
assert.equal(isCopy(net, back[0], 9000), true, 'settled the first time');
assert.equal(isCopy(net, battery, 9000), false);
// the same shot in two updates is one
drawnHere(net, 'Laser', 1500);
drawnHere(net, 'Laser', 1510);
const twice = shot('Laser');
assert.ok(isCopy(net, twice, 1550) && isCopy(net, { ...twice }, 1551) && isCopy(net, shot('Laser'), 1552));
// of another type, and one the host never sent
drawnHere(net, 'Laser', 2000);
assert.equal(isCopy(net, shot('Turbolaser'), 2050), false);
assert.equal(isCopy(net, shot('Laser'), 6000), false, 'refused by the host: the next one is no copy of it');
console.log('PASS: a player sees what their own ship fires');
