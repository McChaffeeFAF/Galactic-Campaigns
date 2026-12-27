// Galactic War fork (GPL-3.0-or-later): Redirect_Blaster and Find_Weakness in space (war/passives.js, decision 200).
//
//   node tools/test-war-passives.mjs
import assert from 'node:assert/strict';
import { BOMBER_WARHEAD, passiveHit } from '../public/js/game/war/passives.js';

const ability = (tag, v) => ({ tag, val: k => v[k] || '', num: (k, d) => v[k] ?? d });
const type = (cats, ...abilities) => ({
  categories: () => new Set(cats),
  behaviors: () => new Set(/FIGHTER|BOMBER/.test(cats[0]) ? ['FIGHTER_LOCOMOTOR'] : []),
  bool: (k, d) => d,
  list: () => [],
  sub: () => [{ children: abilities }]
});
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
// a bomber's load on a ship (decision 344)
const bomber = type(['BOMBER']),
  torpedo = shot('Proj_Proton_Torpedo');
assert.equal(passiveHit(plain, bomber, torpedo), BOMBER_WARHEAD.damage);
assert.equal(passiveHit(viscount, bomber, torpedo), BOMBER_WARHEAD.damage);
assert.equal(passiveHit(plain, bomber, laser), 1, 'not its guns');
assert.equal(passiveHit(type(['FIGHTER']), bomber, torpedo), 1, 'not on craft');
assert.equal(passiveHit(type(['GUNSHIP']), bomber, torpedo), 1, 'nor on gunships');
assert.equal(passiveHit(plain, type(['FIGHTER']), torpedo), 1, "not a fighter's");
assert.equal(passiveHit(plain, type(['CAPITAL', 'BOMBER']), torpedo), 1, "not a ship's");
console.log('PASS: war passives: blasters turned away, weaknesses found, bombers heavy');
