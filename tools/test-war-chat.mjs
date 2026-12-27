// Galactic War fork (GPL-3.0-or-later): the chat window's channels and place (DESIGN.md decisions 337, 340). Headless, no game data.
import assert from 'node:assert/strict';
import { channelHere, chatPlace } from '../public/js/game/war/warchat.js';

assert.equal(channelHere('map', true), 'battle');
assert.equal(channelHere('battleFaction', false), 'mapFaction');
assert.equal(channelHere('faction', true), 'faction');

const page = [1000, 800];
assert.deepEqual(chatPlace({ right: 12, bottom: 140 }, 340, 280, ...page), { right: 12, bottom: 140 });
assert.deepEqual(chatPlace({ right: 900, bottom: 700 }, 340, 280, ...page), { right: 660, bottom: 520 }, 'never past the left or the top');
assert.deepEqual(chatPlace({ right: -9, bottom: -9 }, 340, 280, ...page), { right: 0, bottom: 0 });
// held by its top: closed or open, the bar stands at the same height
for (const h of [30, 280]) assert.equal(page[1] - h - chatPlace({ right: 0, top: 50 }, 340, h, ...page).bottom, 50);
assert.equal(chatPlace({ right: 0, top: 700 }, 340, 280, ...page).bottom, 0, 'no room below: it gives way');
console.log('ok');
