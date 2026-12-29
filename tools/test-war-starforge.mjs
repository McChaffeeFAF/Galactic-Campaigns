// Galactic War fork (GPL-3.0-or-later): the Star Forge (war/ai/starforge.js, decision 198), with stand-ins for the engine.
//
//   node tools/test-war-starforge.mjs
import assert from 'node:assert/strict';
import { FORGE, createStarForge, hasForge } from '../public/js/game/war/ai/starforge.js';

const type = (name, cost) => ({ name, num: (k, d) => (k === 'Build_Cost_Credits' ? cost : d) });
const TYPES = Object.fromEntries([type('R_Starforge', 750000), ...FORGE.yards.REBELALLIANCE.map(n => type(n, 5000))].map(t => [t.name, t]));
const lehon = { name: FORGE.planet, index: 0, owner: 'Pirates', orbitalStructures: [], production: { space: [] } };
const rebels = { faction: 'RebelAlliance' },
  player = { tech: 4, credits: 100000 },
  said = [];
let blocked = null;
const ai = {
  g: { planets: [lehon] },
  time: 0,
  goalEvents: [],
  chains: {},
  game: { warStarForge: p => said.push(p.name) },
  prepareSite: () => blocked,
  superweaponReserve: side => (side.faction === 'Empire' ? 42 : 0)
};
createStarForge(ai, {
  typeOf: n => TYPES[n],
  typeBlocked: () => false,
  blocks: () => null,
  queue: (g, i, f, t) => {
    const job = { type: t, cost: t.num('Build_Cost_Credits', 0), total: 60, ai: true };
    lehon.production.space.push(job);
    return job;
  }
});
const reserve = (side = rebels) => ai.superweaponReserve(side, player, { unpaid: 0 }, [], 0);

assert.equal(reserve({ faction: 'Empire' }), 42, 'the Empire’s own superweapons as before');
assert.equal(reserve(), 0, 'nothing to save for without Lehon');
lehon.owner = 'RebelAlliance';
player.tech = 3;
assert.equal(reserve(), 0, 'nor before era 4');
player.tech = 4;
assert.equal(reserve(), 750000, 'it saves');
blocked = 'Requires a starbase';
player.credits = 800000;
assert.equal(reserve(), 750000);
assert.equal(lehon.production.space.length, 0, 'the site comes first');
blocked = null;
assert.equal(reserve(), 0);
assert.deepEqual(
  lehon.production.space.map(j => j.type.name),
  ['R_Starforge'],
  'ordered once it can be paid in full'
);
reserve();
assert.equal(lehon.production.space.length, 1, 'once');

// built: announced once, both shipyards beside it one at a time, the quickest ships first
lehon.production.space = [];
lehon.orbitalStructures = [{ type: TYPES.R_Starforge }];
assert.ok(hasForge(lehon, 'RebelAlliance') && !hasForge(lehon, 'Empire'));
reserve();
reserve();
assert.deepEqual(said, [FORGE.planet]);
assert.deepEqual(
  lehon.production.space.map(j => j.type.name),
  [FORGE.yards.REBELALLIANCE[0]]
);
lehon.orbitalStructures.push(...FORGE.yards.REBELALLIANCE.map(n => ({ type: TYPES[n] })));
const job = (name, total, more) => ({ type: type(name, 1), total, ai: true, ...more });
lehon.production.space = [job('A', 32), job('B', 32), job('C', 2)];
reserve();
assert.equal(lehon.production.space.map(j => j.type.name).join(''), 'ACB', 'behind the one being built');
lehon.production.space = [job('A', 32), job('B', 32), job('C', 2, { ai: false })];
reserve();
assert.equal(lehon.production.space.map(j => j.type.name).join(''), 'ABC', 'a player’s order is never moved');
// lost and taken again
lehon.orbitalStructures = [];
player.credits = 0;
assert.equal(reserve(), 750000);
assert.equal(rebels.forged, false);
console.log('PASS: war star forge: era 4 and Lehon, saved for, ordered once, its yards, the quickest first');
