// Galactic War fork (GPL-3.0-or-later): the Rebels' starting worlds and base (war/rebelbase.js).
import assert from 'node:assert/strict';
import { applyRebelStart, setRebelHome } from '../public/js/game/war/rebelbase.js';

// Hoth (0) - Bespin (1) - Dantooine (2) - Coruscant (3); Pirates' Lair (4) beside Bespin
const names = ['Hoth_GC', 'Bespin_GC', 'Dantooine_GC', 'Coruscant_GC', 'Lair_GC'];
const owners = ['RebelAlliance', 'Pirates', 'RebelAlliance', 'Empire', 'Pirates'];
const planets = names.map((name, index) => ({
  index,
  name,
  owner: owners[index],
  garrison: [],
  groundStructures: [],
  orbitalStructures: [],
  production: { space: [], ground: [] }
}));
planets[1].station = { type: 'pirate station' };
planets[1].stationOwner = 'Pirates';
planets[1].garrison.push({ owner: 'Pirates' });
planets[2].production.space.push({ owner: 'RebelAlliance' });
const links = [[{ to: 1 }], [{ to: 0 }, { to: 2 }, { to: 4 }], [{ to: 1 }, { to: 3 }], [{ to: 2 }], [{ to: 1 }]];
const fleet = (owner, planet, n) => ({
  owner,
  planet,
  units: Array.from({ length: n }, () => ({ owner })),
  pos: null,
  path: [],
  dest: -1,
  leg: null
});
const g = {
  planets,
  links,
  players: [
    { faction: 'RebelAlliance', home: 2 },
    { faction: 'Empire', home: 3 }
  ],
  fleets: [fleet('Pirates', 1, 2), fleet('RebelAlliance', 2, 3), fleet('Empire', 3, 1)]
};
const out = applyRebelStart(g, { take: ['Bespin_GC', 'Coruscant_GC', 'Nowhere_GC'], drop: ['Dantooine_GC'] });
assert.deepEqual(out.taken, ['Bespin_GC (Pirates)'], "takes Bespin; never a major faction's world; skips a missing name");
assert.deepEqual(out.dropped, ['Dantooine_GC']);
assert.equal(planets[1].owner, 'RebelAlliance');
assert.equal(planets[1].stationOwner, 'RebelAlliance', 'with its station');
assert.deepEqual(planets[1].garrison, [], "the Pirates' ground forces leave");
assert.equal(g.fleets.find(f => f.owner === 'Pirates').planet, 4, 'their ships go to their nearest world');
assert.equal(planets[2].owner, 'Independents', 'Dantooine to the Independent Forces');
assert.deepEqual(planets[2].production.space, [], 'its Rebel orders are dropped');
assert.equal(g.fleets.find(f => f.owner === 'RebelAlliance').planet, 1, 'the Rebel ships there go to the nearest Rebel world');
assert.equal(out.moved, 3);
assert.equal(planets[3].owner, 'Empire');
// two capitals: the engine's is Hoth here, with no Yavin on the map, and unchanged with neither held
assert.equal(setRebelHome(g), 0);
assert.equal(g.players[0].home, 0);
planets[0].owner = 'Empire';
assert.equal(setRebelHome(g), -1);
assert.equal(g.players[0].home, 1, 'their richest world with neither');
planets[0].owner = 'RebelAlliance';
assert.equal(setRebelHome(g, 'RebelAlliance', ['Bespin_GC']), 1, "the New Republic's capital comes first");
assert.equal(setRebelHome(g), 0, 'and back');
// the homeworld rate goes with it, and the old capital's taker has that world's own (followCapitals)
{
  const { WAR_HOLDINGS, followCapitals } = await import('../public/js/game/war/economy.js');
  for (const p of planets) p.warHoldings = p.warClassHoldings = WAR_HOLDINGS.sector;
  followCapitals(g);
  assert.deepEqual([planets[0].warHoldings, planets[1].warHoldings], [WAR_HOLDINGS.homeworld, WAR_HOLDINGS.sector]);
  planets[0].owner = 'Empire';
  setRebelHome(g);
  followCapitals(g);
  assert.deepEqual([planets[0].warHoldings, planets[1].warHoldings], [WAR_HOLDINGS.sector, WAR_HOLDINGS.homeworld]);
  assert.equal(g.warRates[0], WAR_HOLDINGS.sector, 'told to the pages of a hosted war');
}
console.log('PASS: war rebel start: worlds taken and given up, ships moved, the capital set');
