// Galactic War fork (GPL-3.0-or-later): corvettes and anti-fighter gunships take no fighter's place in a war battle (decision 416).
import assert from 'node:assert/strict';
import { db } from '../public/js/gamedata.js';
import { ConquestFleet } from '../public/js/game/spacefleet.js';
import { flotilla } from '../public/js/game/war/flotillas.js';

const type = (name, cats, craft = []) => ({
  name,
  has: k => k === 'Squadron_Units' && craft.length > 0,
  bool: () => false,
  str: () => '',
  sub: () => [],
  num: (k, d) => d,
  categories: () => new Set(cats),
  behaviors: () => new Set(craft.length ? ['DUMMY_SPACE_FIGHTER_SQUADRON'] : ['FIGHTER_LOCOMOTOR']),
  list: k => (k === 'Squadron_Units' ? craft : [])
});
const parts = {
  tartan: type('tartan', ['GUNSHIP', 'ANTIFIGHTER']),
  lancer: type('lancer', ['ESCORTCORVETTE']),
  xb: type('xb', ['GUNSHIP', 'ANTICAPITAL']),
  tie: type('tie', ['INTERCEPTOR'])
};
db.type = n => parts[n] || null;
const group = (n, many) => type(n + 's', [], Array(many).fill(n));
const [tartans, lancers, xbs, ties] = [group('tartan', 4), group('lancer', 2), group('xb', 6), group('tie', 12)];
assert.deepEqual([tartans, lancers, xbs, ties, parts.tartan, parts.tie, null].map(flotilla), [
  true,
  true,
  false,
  false,
  true,
  false,
  false
]);

const team = { id: 1 },
  player = { id: 1, team },
  up = (t, n) => Array.from({ length: n }, () => ({ isFighter: true, dead: false, player, type: t, hardpoints: [] })),
  fleet = (map, ...units) => new ConquestFleet({ map, units: units.flat(), forceRules: { limit: () => 50 } });
const full = fleet({ warScale: 2 }, up(parts.tie, 50), up(parts.lancer, 8));
assert.equal(full.room(team), 0, 'the Lancers there take no place');
assert.ok(!full.blocked(player, tartans) && !full.blocked(player, lancers), 'they come in beside full hangars');
assert.ok(full.blocked(player, ties) && full.blocked(player, xbs), 'fighters and bombers wait');
assert.equal(full.classify(tartans).count, 4, 'and still count as ships in reserve');
const over = fleet({ warScale: 2 }, up(parts.tie, 60));
assert.equal(over.roomFor(team, lancers, player), Infinity, 'nor is one that was let in then left out of the battle (World.spawn)');
assert.ok(over.roomFor(team, ties, player) <= 0);
const plain = fleet({}, up(parts.tie, 50));
assert.ok(plain.blocked(player, tartans), 'outside the war as before');
console.log('corvettes and anti-fighter gunships take no place of a fighter');
