// Galactic War fork (GPL-3.0-or-later): a war played alone, by a commander of another side than the campaign's own (decision 150). The
// computer goes on running that side: the first release left the Rebels and the Underworld with none when a player joined them.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { db } from '../public/js/gamedata.js';
import { GalacticGame } from '../public/js/game/galactic.js';
import { isHumanFaction } from '../public/js/game/galaxy.js';
import { sideJoined } from '../public/js/game/war/commanders.js';
import { WarAI } from '../public/js/game/war/ai/warai.js';

for (const f of ['Empire', 'RebelAlliance', 'CriminalUnderworld', 'CIS'])
  db.factions.set(f.toUpperCase(), { name: f, bool: k => k === 'Is_Debug_Switchable_To', list: () => [], str: () => '' });

const sidesAfter = (humans, faction) => {
  const g = { players: ['Empire', 'RebelAlliance', 'CriminalUnderworld', 'CIS'].map(f => ({ faction: f })), humans },
    game = { setup: {}, galaxy: g, me: 'Empire' };
  assert.ok(GalacticGame.prototype.switchSides.call(game, faction));
  assert.equal(game.me, faction);
  const ai = { g, sides: new Map() };
  WarAI.prototype.setupSides.call(ai);
  return { sides: [...ai.sides.keys()], human: isHumanFaction(g, faction) };
};
for (const f of ['RebelAlliance', 'CriminalUnderworld', 'CIS']) {
  const { sides, human } = sidesAfter([], f);
  assert.equal(sides.length, 4, `${f}: the computer runs every side`);
  assert.equal(human, false);
}
assert.deepEqual(
  sidesAfter(['EMPIRE'], 'CIS').sides,
  ['EMPIRE', 'REBELALLIANCE', 'CRIMINALUNDERWORLD'],
  'where a side is a player’s own, it moves with the player'
);

// Back from a battle, or from a save (reported on Alpha 1: after the first battle the Consortium's fleet could not be seen or moved): the
// galaxy's snapshot has no active side, so the map was the Empire's again.
const back = (commander, extra = {}) =>
  sideJoined({ players: [{ faction: 'Empire' }, { faction: 'CriminalUnderworld' }], ...extra, warSandbox: { commander } });
assert.equal(back({ faction: 'CRIMINALUNDERWORLD' }), 'CriminalUnderworld');
assert.equal(back(undefined), null, 'nobody has joined yet');
assert.equal(sideJoined({ players: [], warSeats: { a: { faction: 'Empire' } } }), null, 'a hosted war has no one side');
const src = readFileSync(new URL('../public/js/game/galactic.js', import.meta.url), 'utf8');
assert.ok(
  src.indexOf('g.active = sideJoined(g)') > 0 && src.indexOf('g.active = sideJoined(g)') < src.indexOf('this.me = this.warLink?.faction'),
  'before the page takes its side'
);
assert.ok(src.includes('!this.setup.restore?.warSandbox) {'), 'a saved war keeps its campaign');

console.log('PASS: a commander alone in a war has the computer’s side around them, whichever they join');
