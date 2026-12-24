// Galactic War fork (GPL-3.0-or-later): the battle graphics setting (war/fxlevel.js).
//
//   node tools/test-war-fxlevel.mjs
import assert from 'node:assert/strict';
import { FX_NEEDS, FxGovernor, GOVERNOR, fxChoice, fxLevel, setFxChoice, warFx } from '../public/js/game/war/fxlevel.js';

const run = (g, seconds, ms, work, cap = 0) => {
  let steps = 0;
  for (let t = 0; t < seconds * 1000; t += ms) steps += g.frame(ms, work, cap);
  return steps;
};
assert.equal(fxChoice(), 'auto');
assert.ok(Object.keys(FX_NEEDS).every(warFx), 'auto starts at the top');
setFxChoice('off');
assert.ok(!Object.keys(FX_NEEDS).some(warFx), 'off draws none');
assert.equal(run(new FxGovernor(), 60, 50, 5), 0, 'a choice is kept, however slow');
setFxChoice('nonsense');
assert.equal(fxChoice(), 'auto');
assert.equal(run(new FxGovernor(), 60, 12, 6), 0, 'fast enough');
assert.equal(run(new FxGovernor(), 60, 40, 36), 0, 'the processor is what is slow');
assert.equal(run(new FxGovernor(), GOVERNOR.settle - 1, 40, 5), 0, 'not in the first seconds');
assert.equal(run(new FxGovernor(), 120, 40, 5), 2);
assert.equal(fxLevel(), 1, 'never below low');
assert.ok(warFx('damage') && !warFx('hdr') && !warFx('contact'));
new FxGovernor();
assert.equal(fxLevel(), 3, 'the next battle starts at the top again');
assert.equal(run(new FxGovernor(), 60, 33.4, 5, 30), 0, 'thirty frames is what the player asked for');
assert.equal(run(new FxGovernor(), 60, 60, 5, 30), 2);
setFxChoice('auto');
assert.equal(fxLevel(), 3);
console.log('war fx level: ok');
