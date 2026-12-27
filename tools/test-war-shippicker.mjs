// Galactic War fork (GPL-3.0-or-later): the flagship picker's groups (war/shippicker.js). Needs no game.
import assert from 'node:assert/strict';
import { goodAgainst, groupShips, shipGroup } from '../public/js/game/war/shippicker.js';

const ship = (name, pop, cls, mask = '') => ({
  name,
  num: (k, d) => (k === 'Population_Value' ? pop : d),
  str: k => (k === 'CategoryMask' ? mask : ''),
  list: () => (cls ? [cls] : undefined),
  bool: () => false,
  categories: () => new Set(mask.toUpperCase().split(' | '))
});
const both = ship('Both', 20, 'TEXT_CLASS_CARRIER_BATTLESHIP'),
  cruiser = ship('Cruiser', 14, 'TEXT_CLASS_BATTLECRUISER', 'Capital | AntiFighter'),
  missile = ship('Missile', 11, 'TEXT_CLASS_MISSILE_DESTROYER'),
  big = ship('Big', 25, 'TEXT_CLASS_BATTLESHIP', 'Capital | AntiCapital'),
  small = ship('Small', 21, 'TEXT_CLASS_HEAVY_BATTLESHIP');
assert.equal(shipGroup(both), 'carrier');
assert.equal(shipGroup(cruiser), 'battlecruiser');
assert.equal(shipGroup(missile), 'destroyer');
assert.equal(shipGroup(big), 'battleship');
// without a class that says it: by size
assert.deepEqual(
  [11, 14, 22].map(pop => shipGroup(ship('x', pop))),
  ['destroyer', 'battlecruiser', 'battleship']
);
assert.equal(goodAgainst(cruiser), 'fighters');
assert.equal(goodAgainst(big), 'capital ships');
assert.equal(goodAgainst(missile), '');

const options = [big, both, small, missile, cruiser].map(type => ({ type })),
  groups = groupShips(options);
assert.deepEqual(
  groups.map(g => g.id),
  ['destroyer', 'battlecruiser', 'carrier', 'battleship']
);
assert.deepEqual(
  groups.at(-1).ships.map(o => o.type.name),
  ['Small', 'Big'],
  'smallest first'
);
assert.equal(
  groups.reduce((n, g) => n + g.ships.length, 0),
  options.length,
  'every ship is in one group'
);
console.log('ok');
