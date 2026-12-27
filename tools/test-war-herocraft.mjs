// Galactic War fork (GPL-3.0-or-later): fighter and corvette heroes as a serious threat (war/herocraft.js).
import assert from 'node:assert/strict';
import { applyHeroCraft, craftOf, FIGHTER_SHARE, HERO_CRAFT, HERO_TIERS, heroGuard } from '../public/js/game/war/herocraft.js';
import { ObjType } from '../public/js/gamedata.js';
import { bonusSourceDefs, bonusTypeFits, MOD, SPACE } from '../public/js/game/combatmods.js';

const types = new Map(),
  db = { types, type: n => types.get(String(n).toLowerCase()) };
const make = (name, props) => {
  const t = new ObjType('UniqueUnit', name);
  for (const [k, v] of Object.entries({ CategoryMask: 'Fighter', ...props })) t.props.set(k.toLowerCase(), [String(v)]);
  types.set(name.toLowerCase(), t);
  return t;
};
const stats = { Tactical_Health: 100, Shield_Points: 50, AI_Combat_Power: 10 };
const luke = make('Luke_Skywalker_X_Wing', stats),
  xwing = make('X_Wing', stats),
  rogue1 = make('Rogue_1', stats),
  rogue2 = make('Rogue_2', { ...stats, Shield_Points: 0 }),
  rogues = make('Rogue_Squadron', { Squadron_Units: 'Rogue_1, Rogue_2, Rogue_2, X_Wing' });
make('X_Wing_Squadron', { Squadron_Units: 'X_Wing' });

assert.deepEqual(applyHeroCraft(db).sort(), ['Luke_Skywalker_X_Wing', 'Rogue_1', 'Rogue_2']);
const ace = HERO_TIERS.ace;
assert.equal(luke.num('Tactical_Health'), 100 * ace.health);
assert.equal(luke.num('Shield_Points'), 50 * ace.health);
assert.equal(Math.round(luke.num('AI_Combat_Power')), ace.power, 'autoresolve and the AI weigh him by what he can do');
assert.equal(rogue2.num('Shield_Points'), 0, 'no shields stay no shields');
assert.equal(xwing.num('Tactical_Health'), 100, 'a craft ordinary squadrons fly keeps its values');
assert.deepEqual(
  craftOf(db, rogues).map(t => t.name),
  ['Rogue_1', 'Rogue_2', 'X_Wing']
);

// the guns: a combat bonus on the hero's own craft and nobody else's
const [guns] = bonusSourceDefs(luke, SPACE);
assert.deepEqual(guns.mods, [[MOD.DAMAGE, ace.damage - 1]]);
assert.equal(guns.self, true, 'applies to the hero');
assert.ok(bonusTypeFits(guns, luke));
assert.ok(!bonusTypeFits(guns, xwing) && !bonusTypeFits(guns, rogue1), 'not to the rest of the fleet');

// hard to get rid of without the ships for it (decision 191)
const capital = make('Capital', { ...stats, CategoryMask: 'Capital' }),
  hunter = make('Hunter', { ...stats, CategoryMask: 'Gunship | AntiFighter' });
assert.equal(heroGuard(luke, capital), ace.guard, 'a capital ship barely hurts him');
assert.equal(heroGuard(luke, xwing), FIGHTER_SHARE, 'ordinary fighters do some harm');
assert.equal(heroGuard(luke, make('Bomber', { ...stats, CategoryMask: 'Bomber | AntiCapital' })), ace.guard, 'bombers barely');
assert.equal(heroGuard(luke, hunter), ace.counter, 'a ship built to hunt fighters does');
assert.equal(heroGuard(luke, rogue1), ace.counter, 'and so does another hero');
assert.equal(heroGuard(xwing, capital), 1, 'nobody else is guarded');
assert.equal(heroGuard(luke, null), 1);

assert.deepEqual(applyHeroCraft(db), [], 'once only');
assert.equal(luke.num('Tactical_Health'), 100 * ace.health);
for (const [name, h] of Object.entries(HERO_CRAFT)) assert.ok(HERO_TIERS[h.tier] && (!h.lead || HERO_TIERS[h.lead]), name);
console.log('PASS: war hero craft: hull, shields, guns and weight of the fighter and corvette heroes, once, nobody else changed');
