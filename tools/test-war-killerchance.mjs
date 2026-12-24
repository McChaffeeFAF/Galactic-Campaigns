// Galactic War fork (GPL-3.0-or-later): how surely a superweapon falls in autoresolve (war/killerchance.js, decision 236).
// Stand-in types, no game install.
import assert from 'node:assert/strict';
import { db, ObjType } from '../public/js/gamedata.js';
import { autoCombatant, resolveAutoBattle } from '../public/js/game/galacticautoresolve.js';
import { GalacticRandom } from '../public/js/game/galacticrandom.js';
import { KILLER_CHANCE, killerHits, playerPresent } from '../public/js/game/war/killerchance.js';
import { warKillers } from '../public/js/game/war/heroshipdata.js';
import { resolveMultiSide } from '../public/js/game/war/multiside.js';

const make = (tag, name, values) => {
  const t = new ObjType(tag, name);
  for (const [k, v] of Object.entries(values)) t.props.set(k.toLowerCase(), [String(v)]);
  db.types.set(name.toUpperCase(), t);
  return t;
};
db.constants = new ObjType('GameConstants', 'GameConstants');
for (const n of ['Empire', 'RebelAlliance', 'CriminalUnderworld']) {
  const f = new ObjType('Faction', n);
  f.props.set('is_playable', ['Yes']);
  db.factions.set(n.toUpperCase(), f);
}
const STAR = make('SpaceUnit', 'Death_Star', { CategoryMask: 'Super | Capital', AI_Combat_Power: 1000 }),
  SHIP = make('SpaceUnit', 'Cruiser', { CategoryMask: 'Capital', AI_Combat_Power: 9000 }),
  LUKE = make('SpaceUnit', 'Luke', { CategoryMask: 'Fighter', AI_Combat_Power: 100, Is_Super_Weapon_Killer: 'Yes' });
warKillers(true);
const side = (owner, ...types) => types.map(t => autoCombatant(t, owner, { record: { type: t }, space: true }));

const galaxy = (more = {}) => ({ warNoGround: true, planets: [], fleets: [], ...more });
const KINDS = ['CAPITAL', 'FIGHTER', 'SUPER'],
  contrast = new Map(KINDS.map(k => [k, { types: new Map(), kinds: new Map(KINDS.map(x => [x, 1])) }]));
/** How often the Rebels' killer and cruisers bring the star down, over many seeds. */
function falls(game, rebels = [LUKE, SHIP, SHIP]) {
  let n = 0;
  for (let seed = 1; seed <= 400; seed++) {
    const random = new GalacticRandom(seed * 7919);
    const r = resolveAutoBattle(side('RebelAlliance', ...rebels), side('Empire', STAR), contrast, {
      galacticRandom: random,
      killerHits: killerHits(game, 3, random)
    });
    assert.equal(!!r.superweaponDestroyed, r.winner === 0, 'the star falls when its side loses, and only then');
    n += r.winner === 0;
  }
  return n / 400;
}
{
  const share = falls({ galaxy: galaxy() });
  assert.ok(Math.abs(share - KILLER_CHANCE) < 0.08, `about half the time: ${share}`);
  assert.equal(falls({ galaxy: galaxy() }, [SHIP, SHIP]), 0, 'never without a killer');
  // a player's own ships there, or one who joined: certain, as in the engine
  const mine = { planet: 3, units: [{ nid: 7 }] },
    sandbox = { warSandbox: { commander: { nids: [7] } } };
  assert.equal(falls({ galaxy: galaxy({ ...sandbox, fleets: [mine] }) }), 1);
  // whoever they are, on either side, one or many
  for (const players of [['a Rebel'], ['an Imperial'], ['one', 'two', 'three']])
    assert.equal(falls({ galaxy: galaxy(), warZones: { at: () => ({ players }) } }), 1);
  // but not for playing that faction, with the fleet elsewhere, on its way, or lost
  for (const f of [
    { ...mine, planet: 4 },
    { ...mine, leg: {} },
    { ...mine, units: [{ nid: 7, dead: true }] }
  ])
    assert.equal(playerPresent({ galaxy: galaxy({ ...sandbox, fleets: [f] }) }, 3), false);
  // outside the war the engine's rule stands
  assert.equal(killerHits({ galaxy: { fleets: [] } }, 3, new GalacticRandom(1)), null);
}
{
  // several sides: one roll for the battle, however many killers come
  let rolls = 0,
    fell = 0;
  for (let seed = 1; seed <= 200; seed++) {
    const random = new GalacticRandom(seed * 104729),
      hits = killerHits({ galaxy: galaxy() }, 3, { index: n => (rolls++, random.index(n)) });
    const r = resolveMultiSide(
      [side('CriminalUnderworld', LUKE, SHIP), side('Empire', STAR), side('RebelAlliance', LUKE, SHIP, SHIP)],
      contrast,
      { galacticRandom: random, killerHits: hits }
    );
    fell += r.superweaponDestroyed;
  }
  assert.equal(rolls, 200);
  assert.ok(Math.abs(fell / 200 - KILLER_CHANCE) < 0.12, `about half the time: ${fell / 200}`);
}
console.log('war killer chance: ok');
