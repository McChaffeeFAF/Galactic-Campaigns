// Galactic War fork (GPL-3.0-or-later): Redirect_Blaster and Find_Weakness in space (war/passives.js, decision 200).
//
//   node tools/test-war-passives.mjs
import assert from 'node:assert/strict';
import { passiveHit } from '../public/js/game/war/passives.js';

const ability = (tag, v) => ({ tag, val: k => v[k] || '', num: (k, d) => v[k] ?? d });
const type = (cats, ...abilities) => ({ categories: () => new Set(cats), sub: () => [{ children: abilities }] });
const shot = (name, cat = '') => ({ name, str: () => cat });
const plain = type(['CAPITAL']),
  viscount = type(['DREADNOUGHT'], ability('Redirect_Blaster_Ability', { Block_Chance: 0.25, Redirect_Chance: 0 })),
  liberty = type(['CAPITAL'], ability('Redirect_Blaster_Ability', { Block_Chance: 0, Redirect_Chance: 0.15 })),
  spy = type(
    ['FRIGATE'],
    ability('Find_Weakness_Ability', { Damage_Bonus_Percentage: 1, Applicable_Unit_Categories: 'Frigate | Capital' })
  );
const laser = shot('Proj_Ship_Turbolaser_Green');

assert.equal(passiveHit(plain, plain, laser), 1);
assert.equal(passiveHit(viscount, plain, laser), 0.75);
assert.equal(passiveHit(liberty, plain, laser), 0.85);
assert.equal(passiveHit(viscount, plain, shot('Proj_Proton_Torpedo')), 1, 'torpedoes get through');
assert.equal(passiveHit(viscount, plain, shot('X', 'MISSILE')), 1);
assert.equal(passiveHit(viscount, plain, null), 1, 'only shots');
assert.equal(passiveHit(plain, spy, laser), 2);
assert.equal(passiveHit(type(['FIGHTER']), spy, laser), 1, 'only the ships it names');
assert.equal(passiveHit(plain, null, laser), 1);
console.log('PASS: war passives: blasters turned away, weaknesses found');
