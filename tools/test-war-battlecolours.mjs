// The sides' colours in a hosted war's battle (war/battlecolours.js, DESIGN.md §6 decision 361).
import assert from 'node:assert/strict';
import { db } from '../public/js/gamedata.js';
import { battleColour, lifted } from '../public/js/game/war/battlecolours.js';

const colours = { Empire: '175, 175, 175, 255', RebelAlliance: '185, 40, 39, 255', Mandalorians: '13, 51, 23, 255' };
db.faction = name => (colours[name] ? { str: () => colours[name] } : null);
const hosted = { campaign: { warControls: [] }, shooterNet: { spectator: true } };
assert.equal(battleColour(hosted, 'Empire'), '#afafaf');
assert.equal(battleColour(hosted, 'RebelAlliance'), '#b92827');
assert.equal(battleColour(hosted, 'Mandalorians'), '#29a048', 'a dark one is lifted, its hue kept');
assert.equal(battleColour(hosted, 'Nobody'), null);
assert.equal(battleColour({ campaign: {} }, 'Empire'), null, 'a war played alone keeps its own');
assert.equal(battleColour({ ...hosted, shooterNet: undefined }, 'Empire'), null);
assert.equal(lifted('#000000'), '#000000');
console.log('ok');
