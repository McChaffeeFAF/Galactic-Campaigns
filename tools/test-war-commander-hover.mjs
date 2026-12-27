// Galactic War fork (GPL-3.0-or-later): the commander's description box (DESIGN.md decision 168). Headless, no game data.
import assert from 'node:assert/strict';
import {
  playersAmong,
  playersLeading,
  playerHeroes,
  tipForRecord,
  tipForEntity,
  portraitFit,
  roleLine,
  tipKey,
  tipLine
} from '../public/js/game/war/commanderhover.js';
import { defaultPortrait } from '../public/js/game/war/avatar.js';
import { RANK_TITLES, RANKS } from '../public/js/game/war/commanderkit.js';

const state = { name: 'Vex', faction: 'EMPIRE', xp: RANKS[3], avatar: null };
const commander = { state, name: 'Vex', isFlagship: r => r?.nid === 7 };

// galaxy: the flagship record gets the avatar and rank, any other record nothing
const t = tipForRecord(commander, { nid: 7 });
assert.equal(t.rank, RANK_TITLES[3]);
assert.equal(t.face, defaultPortrait('EMPIRE', 'Vex'), 'no avatar set: the default portrait, not the ship');
assert.equal(tipLine(t), 'Rear Admiral Vex');
assert.equal(tipLine({ ...t, name: 'Commander' }), 'Rear Admiral', 'no name given: the rank alone');
{
  // whose portraits mark a pane: everyone's with a ship in it; in the planet view one each, at the flagship
  const a = { id: 'a', flagship: 1 },
    b = { id: 'b', flagship: 3 },
    g = {
      warOthers: new Map([
        [1, a],
        [2, a],
        [3, b]
      ])
    };
  assert.deepEqual(playersAmong(g, [{ nid: 9 }, { nid: 2 }, { nid: 1 }, { nid: 3 }]), [a, b]);
  assert.deepEqual(playersLeading(g, [{ nid: 9 }, { nid: 2 }, { nid: 3 }]), [b]);
  assert.deepEqual(playersAmong(g, [{ nid: 1, dead: true }, { nid: 9 }]), []);
  assert.deepEqual(playersLeading({}, [{ nid: 1 }]), [], 'a war of one player');
}
assert.equal(roleLine(t, 'Venator'), 'Fleet Commander - Venator');
assert.equal(roleLine(t, 'Venator', 24), 'Fleet Commander - Venator', 'two lines fit');
assert.equal(
  roleLine(t, 'Procursator Battlecruiser', 24),
  'Procursator Battlecruiser',
  "three don't: the first would slide under the title"
);
for (const faction of ['Empire', 'RebelAlliance', 'CriminalUnderworld'])
  assert(tipForEntity({ name: 'Vex', faction }, { warHero: true }).about, `${faction} has a story for a commander who wrote none`);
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

// a hero's portrait makes room for the population number, a ship's picture and a box without a number don't change
assert(portraitFit({}, t, 20).scale < 1);
assert.equal(portraitFit({}, t, 0).scale, 1);
assert.equal(portraitFit({ bool: () => false }, null, 20).scale, 1);
console.log('ok');

// decision 339: a hosted war's players in the hero row
{
  const ship = (nid, name = 'ship') => ({ nid, type: { name } }),
    ally = { id: 1, name: 'Ada', faction: 'Empire', nids: [11, 12], flagship: 12, rank: 3 },
    enemy = { id: 2, name: 'Bo', faction: 'RebelAlliance', nids: [21], flagship: 21, rank: 0 },
    gone = { id: 3, name: 'Cy', faction: 'Empire', nids: [31], flagship: 31, rank: 0 },
    others = [ally, enemy, gone].flatMap(p => p.nids.map(n => [n, p])),
    galaxy = {
      warOthers: new Map(others),
      fleets: [
        { planet: 4, units: [ship(11), ship(99)] },
        { planet: 5, leg: { b: 6 }, units: [ship(12, 'flag')] },
        { planet: 8, units: [ship(21)] }
      ]
    },
    names = g => playerHeroes({ galaxy: g, me: 'EMPIRE' }).map(h => h.commander.name);
  assert.deepEqual(names(galaxy), ['Ada'], "your own side's players who have a fleet, never an enemy");
  const [ada] = playerHeroes({ galaxy, me: 'EMPIRE' });
  assert.deepEqual([ada.type.name, ada.e.planet, ada.commander.rank], ['flag', 6, RANK_TITLES[3]], 'at the flagship, where she is going');
  assert.deepEqual(names({ ...galaxy, observer: true }), ['Ada', 'Bo'], 'who watches sees every side');
  galaxy.fleets[1].units[0].dead = true;
  assert.equal(playerHeroes({ galaxy, me: 'EMPIRE' })[0].e.planet, 4, 'the flagship lost: what is left of the fleet');
  assert.deepEqual(playerHeroes({ galaxy: { fleets: [] }, me: 'EMPIRE' }), [], 'a war played alone has none');
}
