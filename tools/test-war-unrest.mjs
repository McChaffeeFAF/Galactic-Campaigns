// A large main faction loses some income to those well behind it (public/js/game/war/unrest.js, decision 280). Made-up data.
import assert from 'node:assert/strict';
import { db } from '../public/js/gamedata.js';
import { unrest, UNREST } from '../public/js/game/war/unrest.js';

db.constants = { num: (k, d) => d };
const war = held => ({
  planets: Object.entries(held).flatMap(([owner, n]) => Array.from({ length: n }, () => ({ owner }))),
  players: Object.keys(held).map(faction => ({ faction, credits: 1000 }))
});
const pay = (...rows) => rows.map(([owner, amount]) => ({ owner, amount }));
const money = (g, f) => Math.round(g.players.find(p => p.faction === f).credits);
const { from, share } = UNREST;

let g = war({ Empire: from * 2, RebelAlliance: 10, CriminalUnderworld: 12, CSA: 5 });
unrest(g, pay(['Empire', 1000], ['RebelAlliance', 100], ['CSA', 100]));
const lost = (1000 * share) / 2; // half its worlds are past the limit
assert.equal(money(g, 'Empire'), 1000 - lost);
assert.equal(money(g, 'RebelAlliance'), 1000 + lost / 2);
assert.equal(money(g, 'CriminalUnderworld'), 1000 + lost / 2);
assert.equal(money(g, 'CSA'), 1000, 'a minor faction gets none');

g = war({ Empire: from + 5, RebelAlliance: from + 3, CriminalUnderworld: from + 2 });
assert.deepEqual(unrest(g, pay(['Empire', 1000])), [], 'nobody is well behind');
g = war({ Empire: from, RebelAlliance: 5 });
assert.deepEqual(unrest(g, pay(['Empire', 1000])), [], 'not yet large');
g = war({ CSA: from * 2, RebelAlliance: 5 });
assert.deepEqual(unrest(g, pay(['CSA', 1000])), [], 'only the main factions');
g = war({ Empire: from * 2, RebelAlliance: 0 });
assert.deepEqual(unrest(g, pay(['Empire', 1000])), [], 'nor for one that is gone');
console.log('ok: a large main faction loses income to those well behind it');
