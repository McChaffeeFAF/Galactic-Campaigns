// Galactic War fork (GPL-3.0-or-later): Lehon's and Dromund Kaas's starting star bases (war/mawbase.js, decisions 245 and 251), on stand-ins.
import assert from 'node:assert/strict';
import { KAAS_LEVEL, raiseKaas, trimLehon } from '../public/js/game/war/mawbase.js';

const base = n => ({ name: 'Base_' + n, str: () => (n > 1 ? 'Base_' + (n - 1) : ''), num: () => n });
const typeOf = n => (n ? base(+n.slice(5)) : null);
const map = (owner, level) => ({ planets: [{ name: 'Lehon_GC', owner, station: level ? base(level) : null, spaceLevel: level }] });
for (const [owner, level, want] of [
  ['Pirates', 3, 2],
  ['Independents', 4, 2],
  ['Pirates', 1, 1],
  ['Pirates', 0, 0],
  ['RebelAlliance', 3, 3]
]) {
  const g = map(owner, level);
  assert.equal(trimLehon(g, { typeOf }), level - want);
  assert.equal(g.planets[0].spaceLevel, want, owner);
  if (want) assert.equal(g.planets[0].station.name, 'Base_' + want);
}
assert.equal(trimLehon({ planets: [] }, { typeOf }), 0, 'no Lehon on the map');

for (const [owner, level, want] of [
  ['Sith', 2, KAAS_LEVEL],
  ['Sith', 4, 4],
  ['CSA', 2, 2]
]) {
  const p = { name: 'Kaas_GC', owner, spaceLevel: level };
  raiseKaas({ planets: [p] }, { stations: () => [1, 2, 3, 4].map(base), place: (at, _, s) => (at.spaceLevel = s.num('Base_Level')) });
  assert.equal(p.spaceLevel, want, `${owner} ${level}`);
}
console.log('war lehon and kaas: ok');
