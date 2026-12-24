// Galactic War fork (GPL-3.0-or-later): Darth Nihilus's Devour (war/devour.js, decision 253). The rules need no game data;
// with Remake there, his ship is checked too.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { ObjType } from '../public/js/gamedata.js';
import { parseXML } from '../public/js/xml.js';
import { parseAbilities, tickAbilities, useAbility } from '../public/js/game/abilities.js';
import { warUseAbilities } from '../public/js/game/war/battleabilities.js';
import { devourPrey } from '../public/js/game/war/devour.js';
import { DEVOUR } from '../public/js/game/war/heroshipdata.js';

const xml = `<X><Unit_Abilities_Data><Unit_Ability><Type>DEVOUR</Type><Recharge_Seconds>${DEVOUR.recharge}</Recharge_Seconds>
  <Expiration_Seconds>${DEVOUR.seconds}</Expiration_Seconds><GUI_Activated_Ability_Name>War_Devour</GUI_Activated_Ability_Name></Unit_Ability></Unit_Abilities_Data>
  <Abilities><War_Devour_Ability Name="War_Devour"><Activation_Max_Range>${DEVOUR.range}</Activation_Max_Range><Activation_Chance>0</Activation_Chance></War_Devour_Ability></Abilities></X>`;
const type = (name, pop, cats = 'Frigate') => {
  const t = new ObjType('SpaceUnit', name);
  t.props.set('population_value', [String(pop)]);
  t.props.set('categorymask', [cats]);
  return t;
};
const hungry = type('Ravager', 20, 'Capital');
const [data, specs] = parseXML(xml).children[0].children;
hungry.subs.set('unit_abilities_data', [data]);
hungry.subs.set('abilities', [specs]);
const unit = (t, x, team, more = {}) => ({
  type: t,
  player: { id: team, team },
  x,
  y: 0,
  z: 0,
  hitRadius: 0,
  isMobile: true,
  maxRange: 1000,
  health: 100,
  maxHealth: 1000,
  shield: 0,
  maxShield: 500,
  mods: {},
  statuses: [],
  hardpoints: [],
  abilities: parseAbilities(t).map(d => ({ def: d, active: false, timer: 0, cooldown: 0, data: null, acc: 0 })),
  ...more
});
const killed = [],
  dim = {};
const world = {
  time: 0,
  campaign: null,
  marketOf: () => null,
  onEvent() {},
  units: [],
  fx: { unitDim: (u, level) => (dim[u.type.name] = level) },
  beam() {},
  kill(u) {
    u.dead = true;
    killed.push(u.type.name);
  }
};
const step = (u, seconds) => {
  for (let i = 0; i < seconds * 10; i++) {
    world.time += 0.1;
    tickAbilities(world, u, 0.1);
  }
};
const nihilus = unit(hungry, 0, 0);
assert.deepEqual(
  [nihilus.abilities[0].def.target, nihilus.abilities[0].def.range, nihilus.abilities[0].def.label],
  ['unit', DEVOUR.range, 'Devour']
);
const small = unit(type('Corvette', 5), 200, 1),
  big = unit(type('Cruiser', 60, 'Capital'), 900, 1),
  far = unit(type('Battleship', 90, 'Capital'), 9000, 1),
  mega = unit(type('Executor_Star_Dreadnought', 200, 'Dreadnought'), 400, 1),
  station = unit(type('Station', 100, 'SpaceStructure'), 300, 1, { isMobile: false }),
  officer = unit(type('Valiant', 80, 'Capital'), 300, 1),
  another = unit(type('Bayonet', 85, 'Capital'), 350, 1, { warHero: true }),
  hero = unit(type('Tyber_Zann_The_Merciless', 95, 'Capital'), 250, 1),
  friend = unit(type('Harrower', 90, 'Capital'), 100, 0);
world.units = [nihilus, small, big, far, mega, station, officer, another, hero, friend];
world.warCommander = { ship: officer };
assert.equal(devourPrey(world, nihilus, DEVOUR.range), big, 'the largest ordinary enemy ship in reach');
for (const [t, why] of [
  [mega, 'a mega ship'],
  [officer, 'a player’s flagship'],
  [another, 'another player’s flagship'],
  [hero, 'a hero'],
  [station, 'a station'],
  [friend, 'a friend'],
  [far, 'out of range']
])
  assert.ok(useAbility(world, nihilus, DEVOUR.kind, true, t), `never ${why}`);

// fed on: slower and weaker by the second, then lost, and he is healed
warUseAbilities(world, nihilus);
assert.ok(nihilus.abilities[0].active);
step(nihilus, DEVOUR.seconds / 2);
assert.ok(!big.dead && big.mods.speed < 0.6 && big.mods.weaponDelay > 3, JSON.stringify(big.mods));
const hull = nihilus.health;
step(nihilus, DEVOUR.seconds / 2 + 0.3);
assert.deepEqual(killed, ['Cruiser']);
assert.ok(big.warDevoured && dim.Cruiser > 0.95, 'gone dark, and left adrift whole');
assert.equal(nihilus.health, hull + 1000 * DEVOUR.heal);
assert.ok(!nihilus.abilities[0].active && nihilus.abilities[0].cooldown > DEVOUR.recharge - 2, 'then he waits');
warUseAbilities(world, nihilus);
assert.ok(!nihilus.abilities[0].active);

// a ship that gets away is saved, and gets its own back
nihilus.abilities[0].cooldown = 0;
warUseAbilities(world, nihilus);
step(nihilus, 6);
assert.ok(small.mods.speed < 0.6);
small.x = DEVOUR.range * 1.3;
step(nihilus, 0.2);
assert.ok(!nihilus.abilities[0].active && !small.dead);
world.time += 1;
tickAbilities(world, small, 0.1);
assert.deepEqual([small.mods.speed, small.mods.weaponDelay], [1, 1]);
assert.ok(dim.Corvette === 0 && !small.warDevoured, 'its lights come back on');

const mod = process.env.SWR_REMAKE || 'C:/Program Files (x86)/Steam/steamapps/workshop/content/32470/3372762649';
const { loadEngine, gamePath } = await import('../war/headless.mjs');
let game = existsSync(mod);
try {
  gamePath();
} catch {
  game = false;
}
if (game) {
  await loadEngine(gamePath(), mod);
  const { db } = await import('../public/js/gamedata.js');
  const kinds = parseAbilities(db.type(DEVOUR.type)).map(d => d.kind);
  assert.ok(kinds.includes('DEVOUR') && kinds.includes('LEECH_SHIELDS') && kinds.length > 2, `his others are kept: ${kinds}`);
  assert.ok(!parseAbilities(db.type('Centurion_Battlecruiser')).some(d => d.kind === 'DEVOUR'), 'his ship alone');
}
console.log(
  'PASS: war devour: largest ordinary ship in reach, drained, lost, healed; saved out of range' + (game ? '; on the Ravager' : '')
);
process.exit(0);
