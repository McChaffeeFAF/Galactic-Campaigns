// Galactic War fork (GPL-3.0-or-later): the commander's description box (DESIGN.md decision 168). Headless, no game data.
import assert from 'node:assert/strict';
import { tipForRecord, tipForEntity, tipKey, tipLine } from '../public/js/game/war/commanderhover.js';
import { defaultPortrait } from '../public/js/game/war/avatar.js';
import { RANK_TITLES, RANKS } from '../public/js/game/war/commanderkit.js';

const state = { name: 'Vex', faction: 'EMPIRE', xp: RANKS[3], avatar: null };
const commander = { state, name: 'Vex', isFlagship: r => r?.nid === 7 };

// galaxy: the flagship record gets the avatar and rank, any other record nothing
const t = tipForRecord(commander, { nid: 7 });
assert.equal(t.rank, RANK_TITLES[3]);
assert.equal(t.face, defaultPortrait('EMPIRE', 'Vex'), 'no avatar set: the default portrait, not the ship');
assert.equal(tipLine(t), 'Rear Admiral Vex');
assert.equal(tipForRecord(commander, { nid: 8 }), null);
assert.equal(tipForRecord(null, { nid: 7 }), null);

// a rank-up changes the key, so the open box redraws
const before = tipKey(t);
state.xp = RANKS[5];
assert.notEqual(tipKey(tipForRecord(commander, { nid: 7 })), before);
assert.equal(tipForRecord(commander, { nid: 7 }).rank, 'Admiral');

// battle: only the hero entity, from the battle data (rank rides the set-up)
const wc = { name: 'Vex', faction: 'EMPIRE', avatar: null, rank: 1 };
assert.equal(tipForEntity(wc, { warHero: true }).rank, 'Captain');
assert.equal(tipForEntity(wc, { squad: { warHero: true } }).rank, 'Captain');
assert.equal(tipForEntity(wc, { type: 'x' }), null);
assert.equal(tipForEntity(null, { warHero: true }), null);
assert.equal(tipForEntity({ ...wc, rank: undefined }, { warHero: true }).rank, 'Commander', 'a set-up without a rank shows the first');
assert.equal(tipKey(null), '');
console.log('ok');
