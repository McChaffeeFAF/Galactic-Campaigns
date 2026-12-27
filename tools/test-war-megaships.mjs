// Galactic War fork (GPL-3.0-or-later): the Global AI's mega-ship limit (war/ai/megaships.js).
import assert from 'node:assert/strict';
import { isMega, isSuperweapon, megaAllowed, megaCount, MEGA_LIMIT } from '../public/js/game/war/ai/megaships.js';

const T = (name, cats) => ({ name, categories: () => new Set(cats), bool: () => false, list: () => [], num: () => 0 });
const EXECUTOR = T('Executor_Star_Dreadnought', ['DREADNOUGHT']),
  PRAETOR = T('Praetor_Battlecruiser_E', ['DREADNOUGHT']),
  ASSERTOR = T('Assertor_Super_Star_Destroyer', ['DREADNOUGHT']),
  ECLIPSE = T('Eclipse_Star_Dreadnought', ['DREADNOUGHT']),
  GUN = T('Galaxy_Gun_E', ['DREADNOUGHT']),
  DEATH_STAR = T('Death_Star_II', ['SUPER']),
  ISD = T('Star_Destroyer', ['CAPITAL']),
  SUBJUGATOR = T('Subjugator_E', ['DREADNOUGHT']);

assert.equal(MEGA_LIMIT, 2);
assert.ok(isMega(EXECUTOR) && isMega(ASSERTOR) && isMega(PRAETOR));
assert.ok(
  !isMega(ECLIPSE) && !isMega(GUN) && !isMega(DEATH_STAR) && !isMega(ISD),
  'Eclipses, superweapons and ordinary ships are not mega ships'
);
assert.ok(isSuperweapon(ECLIPSE) && isSuperweapon(GUN) && isSuperweapon(DEATH_STAR) && !isSuperweapon(EXECUTOR));

// the Empire: a place stays open for the Executor
assert.ok(megaAllowed('Empire', PRAETOR, { total: 0, primary: 0 }), 'a first mega ship of any kind');
assert.ok(!megaAllowed('Empire', ASSERTOR, { total: 1, primary: 0 }), 'no second one but the Executor');
assert.ok(megaAllowed('Empire', EXECUTOR, { total: 1, primary: 0 }), 'the Executor takes the place kept for it');
assert.ok(megaAllowed('Empire', ASSERTOR, { total: 1, primary: 1 }), 'with the Executor in, any second one');
assert.ok(!megaAllowed('Empire', EXECUTOR, { total: 2, primary: 1 }), 'never more than two');
assert.ok(megaAllowed('Empire', ISD, { total: 2, primary: 2 }), 'ordinary ships are never limited');
assert.ok(megaAllowed('Empire', ECLIPSE, { total: 2, primary: 1 }), 'the Eclipse does not count');
// a side with players (decision 410): its own limit, and no place kept for a flagship a player flies
assert.ok(
  megaAllowed('Empire', ASSERTOR, { total: 4, primary: 1, limit: 6 }) &&
    !megaAllowed('Empire', ASSERTOR, { total: 6, primary: 1, limit: 6 })
);
assert.ok(
  !megaAllowed('Empire', ASSERTOR, { total: 5, primary: 0, limit: 6 }) &&
    megaAllowed('Empire', ASSERTOR, { total: 1, primary: 0, led: true })
);
// a faction with no flagship of its own: any two
assert.ok(megaAllowed('Mandalorians', SUBJUGATOR, { total: 1, primary: 0 }));
assert.ok(!megaAllowed('Mandalorians', SUBJUGATOR, { total: 2, primary: 0 }));

// counting: built ones (not heroes) and queued AI orders
const hero = { ...T('Piett_Executor', ['DREADNOUGHT', 'HERO']), bool: k => k === 'Is_Named_Hero' };
const at = new Map([
  [1, { record: { type: EXECUTOR } }],
  [2, { record: { type: hero } }],
  [3, { record: { type: ISD } }]
]);
const g = {
  planets: [
    {
      production: {
        space: [
          { ai: true, owner: 'Empire', type: PRAETOR },
          { owner: 'Empire', type: ASSERTOR }
        ]
      }
    }
  ]
};
assert.deepEqual(
  megaCount(g, 'Empire', at),
  { total: 2, primary: 1 },
  'the Executor and the queued Praetor; not Piett, not a player order'
);
console.log('PASS: war mega ships: two per AI side, a place kept for the flagship, Eclipses and superweapons apart');
