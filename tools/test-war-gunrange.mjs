// Galactic War fork (GPL-3.0-or-later): ships and stations shoot further in a war battle (war/gunrange.js, decision 422).
//
//   node tools/test-war-gunrange.mjs
import assert from 'node:assert/strict';
import { T, battle } from './war-spacing-scene.mjs';
import { GUN_RANGE } from '../public/js/game/war/gunrange.js';

const ISD = T('Star_Destroyer'),
  VD = T('Victory_Destroyer'),
  STATION = T('Empire_Star_Base_3'),
  XW = T('Rebel_X-Wing_Squadron', 'X_Wing_Squadron', 'Y-Wing_Squadron', 'Y_Wing_Squadron');
const sides = [[ISD, VD, ...(XW ? [XW] : [])], [ISD, STATION].filter(Boolean)];
const guns = async (k, war = true) => {
  const was = GUN_RANGE.ships;
  GUN_RANGE.ships = k;
  const { w } = await battle({ sides, war });
  GUN_RANGE.ships = was;
  return w.units
    .filter(u => u.player.id >= 0 && u.hasWeapons)
    .map(u => ({
      name: u.type.name,
      craft: !!u.isFighter,
      far: [
        u.maxRange,
        u.engageRange,
        ...u.hardpoints.filter(h => h.isWeapon).map(h => h.range),
        ...(u.weapons || []).map(g => g?.range || 0)
      ]
    }));
};
const plain = await guns(1),
  long = await guns(GUN_RANGE.ships),
  same = (a, b, k) => a.far.length === b.far.length && a.far.every((x, i) => Math.abs(x * k - b.far[i]) < 1e-6 * (1 + x));
assert(GUN_RANGE.ships > 1);
assert(plain.length >= 3 && plain.length === long.length);
plain.forEach((p, i) => assert(same(p, long[i], p.craft ? 1 : GUN_RANGE.ships), `${p.name}: all its guns, or none of a craft's`));
assert(
  plain.some(p => !p.craft && p.far.length > 3),
  'with guns on its hard points'
);
const [a, b] = [await guns(1, false), await guns(GUN_RANGE.ships, false)];
a.forEach((p, i) => assert(same(p, b[i], 1), `${p.name}: as the mod has it outside the war`));
console.log(
  `PASS: war gun range: ${plain.length} units, ships and stations ${GUN_RANGE.ships} times as far, craft and other battles as before`
);
