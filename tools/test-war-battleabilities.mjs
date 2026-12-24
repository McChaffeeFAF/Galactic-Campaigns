// Galactic War fork (GPL-3.0-or-later): rocket and ammunition volleys run in space, and the war AI uses the abilities
// the engine's own AI passes over (decision 193). Needs no game data.
import assert from 'node:assert/strict';
import { ObjType } from '../public/js/gamedata.js';
import { parseXML } from '../public/js/xml.js';
import { parseAbilities, useAbility, tickAbilities } from '../public/js/game/abilities.js';
import { hardpointModes, modeAllows } from '../public/js/game/firemodes.js';
import { abilityRole, warUseAbilities } from '../public/js/game/war/battleabilities.js';

const type = abilities => {
  const t = new ObjType('SpaceUnit', 'Test');
  const xml = abilities.map(([kind, secs, ...mods]) => {
    const m = mods.map(x => `<Mod_Multiplier>${x}</Mod_Multiplier>`).join('');
    return `<Unit_Ability><Type>${kind}</Type><Recharge_Seconds>60</Recharge_Seconds><Expiration_Seconds>${secs}</Expiration_Seconds>${m}</Unit_Ability>`;
  });
  t.subs.set('unit_abilities_data', [
    parseXML(`<X><Unit_Abilities_Data>${xml.join('')}</Unit_Abilities_Data></X>`).children[0].children[0]
  ]);
  return t;
};
const def = (...a) => parseAbilities(type([a]))[0];
const gun = flags => ({
  isWeapon: true,
  alive: true,
  cooldown: 20,
  pulsesLeft: 0,
  modes: hardpointModes({ bool: (k, d) => flags[k] ?? d })
});
const world = { time: 0, campaign: null, marketOf: () => null, onEvent() {}, units: [], fx: {} };
const ship = (abilities, more = {}) => ({
  type: type(abilities),
  player: { id: 0, team: 0 },
  x: 0,
  y: 0,
  maxRange: 1000,
  health: 100,
  maxHealth: 100,
  shield: 100,
  maxShield: 100,
  mods: {},
  statuses: [],
  hardpoints: [],
  abilities: parseAbilities(type(abilities)).map(d => ({ def: d, active: false, timer: 0, cooldown: 0, data: null, acc: 0 })),
  ...more
});
const foe = x => ({ type: type([]), player: { id: 1, team: 1 }, x, y: 0, hitRadius: 0 });

// the volley runs, with its own guns loaded, for its time
const volley = gun({ Fire_When_In_Normal_Attack_Mode: false }),
  normal = gun({ Fire_When_In_Rocket_Attack_Mode: false });
const rogue = ship([['ROCKET_ATTACK', 10]], { hardpoints: [volley, normal] });
assert.equal(rogue.abilities.length, 1, 'ROCKET_ATTACK is kept');
assert.deepEqual([modeAllows(volley.modes, rogue.abilities), modeAllows(normal.modes, rogue.abilities)], [false, true]);
assert.equal(useAbility(world, rogue, 'ROCKET_ATTACK'), null);
assert.deepEqual([modeAllows(volley.modes, rogue.abilities), modeAllows(normal.modes, rogue.abilities)], [true, false]);
assert.deepEqual([volley.cooldown, normal.cooldown], [0, 20], 'only its own guns are loaded');
for (let i = 0; i < 11; i++) tickAbilities(world, rogue, 1);
assert.equal(rogue.abilities[0].active, false, 'over after its time');
assert.ok(rogue.abilities[0].cooldown > 50, 'and recharging');
assert.equal(def('ROCKET_ATTACK', 0).toggle, true, 'with no time it switches ammunition');

// what each is for
assert.equal(abilityRole(def('ROCKET_ATTACK', 10)), 'attack');
assert.equal(abilityRole(def('FULL_SALVO', 20)), 'attack');
assert.equal(abilityRole(def('POWER_TO_WEAPONS', 30, 'WEAPON_DELAY_MULTIPLIER, 0.5')), 'attack');
assert.equal(abilityRole(def('POWER_TO_WEAPONS', 20, 'TAKE_DAMAGE_MULTIPLIER, 0.4')), 'defend');
assert.equal(abilityRole(def('TURBO', 30, 'SPEED_MULTIPLIER, 2', 'WEAPON_DELAY_MULTIPLIER, 2')), 'speed');
for (const kept of [def('ROCKET_ATTACK', 0), def('HUNT', 0), def('SPOILER_LOCK', 0, 'SPEED_MULTIPLIER, 1.5')])
  assert.equal(abilityRole(kept), null);

// and when
const uses = (abilities, more) => {
  const u = ship(abilities, more);
  warUseAbilities(world, u);
  return u.abilities[0].active;
};
const salvo = [['FULL_SALVO', 20]],
  brace = [['INVULNERABILITY', 20, 'TAKE_DAMAGE_MULTIPLIER, 0']],
  turbo = [['TURBO', 30, 'SPEED_MULTIPLIER, 2', 'WEAPON_DELAY_MULTIPLIER, 2']];
assert.equal(uses(salvo, {}), false, 'no enemy, no salvo');
assert.equal(uses(salvo, { target: foe(900) }), true);
assert.equal(uses(salvo, { target: foe(1100) }), false, 'out of reach');
assert.equal(uses(salvo, { target: { ...foe(900), isFighter: true } }), false, 'not on craft');
assert.equal(uses(brace, { target: foe(900) }), false, 'unhurt');
assert.equal(uses(brace, { target: foe(900), shield: 40 }), true);
assert.equal(uses(turbo, { target: foe(1200) }), false, 'nearly there');
const runner = ship(turbo, { target: foe(5000) });
warUseAbilities(world, runner);
assert.equal(runner.abilities[0].active, true, 'far to go');
runner.target = foe(800);
warUseAbilities(world, runner);
assert.equal(runner.abilities[0].active, false, 'slowed guns come back on arrival');
console.log('PASS: war battle abilities: volleys run in space, and the war AI uses boosts, defences and speed');
