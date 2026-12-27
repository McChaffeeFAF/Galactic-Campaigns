// Galactic War fork (GPL-3.0-or-later): bolts between craft keep up with the craft's speed in a war battle (decision 417).
import assert from 'node:assert/strict';
import { WAR_CRAFT_SPEED, warCraftSpeedFor } from '../public/js/game/war/craftspeed.js';

const { bolts } = warCraftSpeedFor({ warBattle: true, map: { warScale: 2 }, campaign: { war: true } }, () => 'FIGHTER') || {};
assert.ok(bolts, 'a war battle');
const craft = { isFighter: true },
  ship = { isFighter: false },
  person = { isFighter: true, pilot: {} },
  theirs = { isFighter: true, squad: { pilot: {} } };
assert.equal(bolts(craft, craft), WAR_CRAFT_SPEED.bolts);
for (const pair of [[craft, ship], [ship, craft], [person, craft], [craft, person], [craft, theirs], [null, craft]]) assert.equal(bolts(...pair), 1); // prettier-ignore
assert.equal(
  warCraftSpeedFor({}, () => 'FIGHTER'),
  null,
  'nowhere else'
);
console.log('bolts between craft fly faster in a war battle');
