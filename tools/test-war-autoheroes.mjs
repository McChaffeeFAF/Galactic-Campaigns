// Galactic War fork (GPL-3.0-or-later): our heroes' bonuses in battles settled without being fought (war/autoheroes.js, decision 449). No game data.
import assert from 'node:assert/strict';
import { heroRosters } from '../public/js/game/war/autoheroes.js';
import { AMBUSH, ANALYSIS, DARKSABER, RECKLESS } from '../public/js/game/war/heroshipdata.js';

const c = (name, power = 1000) => ({ original: { name }, type: { name }, power, spawnPower: 0 }),
  gain = (...rosters) => {
    const all = rosters.map(r => r.map(x => (Array.isArray(x) ? c(...x) : c(x))));
    heroRosters(all);
    return all.map(r => r.map(x => +(x.warDrain ?? 1).toFixed(4)));
  };
const half = x => +(1 + x / 2).toFixed(4);

assert.deepEqual(gain(['Star_Destroyer'], ['Nebulon_B']), [[1], [1]]);
// Maul: the Consortium's Mandalorian ships, and no others
assert.deepEqual(gain(['War_Maul_Keldabe', 'Kandosii_U', 'Vengeance'], ['Star_Destroyer']), [
  [1 + DARKSABER.damage, 1 + DARKSABER.damage, 1],
  [1]
]);
// Bo-Katan and Lumiya: only with their foe there, on another side
assert.deepEqual(gain(['War_Bokatan_Kandosii', 'Kandosii_M'], ['Star_Destroyer']), [[1, 1], [1]]);
assert.deepEqual(gain(['War_Bokatan_Kandosii', 'Kandosii_M'], ['War_Maul_Kandosii'])[0], [1.5, 1]);
assert.deepEqual(gain(['War_Lumiya_Centurion', 'Luke_Skywalker_X_Wing'], ['Star_Destroyer'])[0], [1, 1]);
assert.deepEqual(gain(['War_Lumiya_Centurion'], ['Luke_Skywalker_X_Wing'])[0], [2]);
// Kalani for all of his side; Daala for hers when it is the weaker one, against all the others together
assert.deepEqual(gain(['War_Kalani_Recusant', 'Munificent'], ['Star_Destroyer']), [[half(ANALYSIS.most), half(ANALYSIS.most)], [1]]);
assert.deepEqual(gain(['War_Daala_Gorgon', 'Star_Destroyer'], [['MC80', 2000]])[0], [1, 1]);
assert.deepEqual(gain(['War_Daala_Gorgon', 'Star_Destroyer'], [['MC80', 1300]], [['Keldabe', 1300]])[0], [
  half(RECKLESS.damage),
  half(RECKLESS.damage)
]);
assert.ok(gain([AMBUSH.type], ['X'])[0][0] > 1.05);
// on top of what a Dark Reaper leaves
const drained = [{ ...c('Kandosii_U'), warDrain: 0.8 }, c('War_Maul_Kandosii')];
heroRosters([drained, [c('X')]]);
assert.ok(Math.abs(drained[0].warDrain - 0.8 * (1 + DARKSABER.damage)) < 1e-9);
console.log('PASS: heroes count in battles that are not fought');
