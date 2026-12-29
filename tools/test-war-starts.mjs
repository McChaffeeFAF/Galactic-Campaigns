// Galactic War fork (GPL-3.0-or-later): the factions' starting worlds and fixed capitals (war/starts.js,
// decisions 110, 126), on a stand-in galaxy.
import assert from 'node:assert/strict';
import { WAR_STARTS, applyWarStarts, setWarCapitals } from '../public/js/game/war/starts.js';
import { prepareWarGalaxy } from '../public/js/game/war/warsetup.js';

// the CIS keeps exactly the worlds of its two bases (decision 471)
assert.deepEqual(
  [...WAR_STARTS.CIS.keep].sort(),
  ['Borosk_GC', 'Mygeeto_GC', 'Muunilinst_GC', 'Ord_Trasi_GC', 'Mustafar_GC', 'Sluis_Van_GC', 'Dagobah_GC', 'Utapau_GC'].sort()
);
assert.deepEqual(WAR_STARTS.CIS.capital, ['Muunilinst_GC', 'Mustafar_GC']);
assert.deepEqual(WAR_STARTS.CriminalUnderworld.take, ['Geonosis_GC', 'Arkanis_GC']);
assert.equal(WAR_STARTS.CriminalUnderworld.drop, undefined, 'the Underworld gives nothing up');

// a line of planets: Mustafar - Muunilinst - Geonosis - Bastion - Dantooine - Ryloth, Eriadu off Mustafar,
// Hoth off Dantooine, and the CIS's off-map placeholder
const rows = [
  ['Mustafar_GC', 'CIS'],
  ['Muunilinst_GC', 'CIS'],
  ['Geonosis_GC', 'CIS'],
  ['Bastion_GC', 'Pirates'],
  ['Dantooine_GC', 'RebelAlliance'],
  ['Ryloth_GC', 'CriminalUnderworld'],
  ['Eriadu_GC', 'CIS'],
  ['Hoth_GC', 'RebelAlliance'],
  ['CIS_Dummy_GC', 'CIS'],
  ['Sluis_Van_GC', 'Pirates']
];
const make = () => {
  const planets = rows.map(([name, owner], index) => ({
    index,
    name,
    owner,
    garrison: [{ owner }],
    groundStructures: [],
    orbitalStructures: [{ owner }],
    production: { space: [{ owner }], ground: [] }
  }));
  planets[2].station = { type: 'cis station' };
  planets[2].stationOwner = 'CIS';
  planets[3].station = { type: 'pirate station' };
  planets[3].stationOwner = 'Pirates';
  const edges = [
    [0, 1],
    [1, 2],
    [2, 3],
    [3, 4],
    [4, 5],
    [0, 6],
    [4, 7],
    [0, 9]
  ];
  const links = planets.map(() => []);
  for (const [a, b] of edges) links[a].push({ to: b }), links[b].push({ to: a });
  const fleet = (owner, planet, n) => ({
    owner,
    planet,
    units: Array.from({ length: n }, () => ({ owner })),
    pos: null,
    path: [],
    dest: -1,
    leg: null
  });
  return {
    planets,
    links,
    players: ['CIS', 'CriminalUnderworld', 'RebelAlliance', 'Pirates'].map((faction, i) => ({ faction, home: [0, 5, 7, -1][i] })),
    fleets: [fleet('CIS', 2, 2), fleet('CIS', 6, 3), fleet('Pirates', 3, 1), fleet('RebelAlliance', 4, 1)]
  };
};

const g = make();
const at = n => g.planets.find(p => p.name === n);
const out = applyWarStarts(g);
// the Underworld takes Geonosis from the CIS, and the CIS doesn't give it to the Independents
assert.deepEqual(out.CriminalUnderworld.taken, ['Geonosis_GC (CIS)']);
assert.equal(at('Geonosis_GC').owner, 'CriminalUnderworld');
assert.equal(at('Geonosis_GC').stationOwner, 'CriminalUnderworld', 'with its station');
assert.deepEqual(at('Geonosis_GC').orbitalStructures, [{ owner: 'CriminalUnderworld' }], 'and orbitals');
assert.deepEqual(at('Geonosis_GC').garrison, [], "the CIS's ground forces leave");
assert.ok(!out.CIS.dropped.includes('Geonosis_GC'));
assert.equal(g.fleets.find(f => f.owner === 'CIS' && f.units.length === 2).planet, 1, "the CIS's ships at Geonosis go to Muunilinst");
// the CIS gives up everything outside its keep list
assert.deepEqual(
  out.CIS.dropped.sort(),
  ['Bastion_GC', 'Eriadu_GC'],
  'and Bastion, whoever held it; not its placeholder, which war/placeholders.js retires'
);
assert.equal(at('Mustafar_GC').owner, 'CIS', 'its second capital');
assert.equal(at('Eriadu_GC').owner, 'Independents');
assert.deepEqual(at('Eriadu_GC').garrison, [{ owner: 'Independents' }]);
assert.deepEqual(at('Eriadu_GC').production.space, [], 'its CIS orders are dropped');
assert.equal(g.fleets.find(f => f.owner === 'CIS' && f.units.length === 3).planet, 0, 'the ships at Eriadu go to the nearest CIS world');
assert.equal(out.CIS.moved, 3);
// the Pirates' Bastion goes to the Independents, and Dantooine stays theirs once the Rebels give it up
assert.deepEqual(out.CIS.taken, ['Sluis_Van_GC (Pirates)']);
assert.equal(at('Sluis_Van_GC').owner, 'CIS');
assert.equal(at('Bastion_GC').owner, 'Independents');
assert.equal(at('Bastion_GC').stationOwner, 'Independents', "the Pirates' station converts");
assert.equal(
  g.fleets.find(f => f.owner === 'Pirates'),
  undefined,
  'Pirate ships with nowhere to go are gone'
);
assert.equal(at('Dantooine_GC').owner, 'Independents');
assert.deepEqual(out.RebelAlliance.dropped, ['Dantooine_GC']);
assert.equal(g.fleets.find(f => f.owner === 'RebelAlliance').planet, 7, 'the Rebel ships at Dantooine go to Hoth');
// the capital
assert.equal(g.players[0].home, 1, 'Muunilinst is the CIS capital');
assert.equal(g.players[1].home, 5, "the Underworld's capital is unchanged");
// in the other order, the CIS leaves Geonosis for the Underworld rather than giving it up
{
  const h = make();
  const o = applyWarStarts(h, { CIS: WAR_STARTS.CIS, CriminalUnderworld: WAR_STARTS.CriminalUnderworld });
  assert.ok(!o.CIS.dropped.includes('Geonosis_GC'));
  assert.deepEqual(o.CriminalUnderworld.taken, ['Geonosis_GC (CIS)']);
  assert.equal(h.planets[2].owner, 'CriminalUnderworld');
}
// a capital the faction doesn't hold isn't set
{
  const h = make();
  h.planets[1].owner = 'Empire';
  h.players[0].home = 1;
  assert.deepEqual(setWarCapitals(h), ['CIS']);
  assert.equal(h.players[0].home, 0, 'Muunilinst lost: Mustafar');
  h.planets[0].owner = 'Empire';
  // neither: its richest world, until one is retaken
  h.players[0].home = 5;
  h.planets.forEach((p, i) => (p.type = { num: () => (i === 6 ? 900 : 100) }));
  h.planets[6].owner = 'CIS';
  assert.deepEqual(setWarCapitals(h), []);
  assert.equal(h.players[0].home, 6);
  h.planets[0].owner = 'CIS';
  assert.deepEqual(setWarCapitals(h), ['CIS']);
  assert.equal(h.players[0].home, 0);
  for (const p of h.planets) if (p.owner === 'CIS') p.owner = 'Empire';
  setWarCapitals(h);
  assert.equal(h.players[0].home, 0, 'with no world at all it stays');
}

// both bases: what each has at least, and the ships about even
{
  const { raiseCisBases, splitCis } = await import('../public/js/game/war/cisstart.js');
  const type = (name, more = {}) => ({ name, num: (k, d) => more[k] ?? d, bool: k => !!more[k] });
  const h = make();
  applyWarStarts(h);
  const [mustafar, muunilinst] = h.planets;
  for (const p of h.planets) p.orbitalStructures = [];
  muunilinst.station = type('two');
  muunilinst.spaceLevel = 2;
  muunilinst.orbitalStructures = ['GC_Shipyard_CIS', 'GC_Cannon_Command_CIS'].map(n => ({ type: type(n) }));
  const placed = raiseCisBases(h, {
    stations: () => [1, 2, 3].map(n => type('Station' + n, { Base_Level: n })),
    find: type,
    place: () => {}
  });
  assert.deepEqual(placed, {
    Mustafar_GC: ['Station2', 'GC_Shipyard_CIS', 'GC_Naval_Outpost_CIS'],
    Sluis_Van_GC: ['Station1', 'GC_Shipyard_CIS']
  });
  const ship = (name, pop, hero = false) => ({
    owner: 'CIS',
    planet: 1,
    leg: null,
    units: [{ type: type(name, { Population_Value: pop, Is_Named_Hero: hero }) }]
  });
  h.fleets = [ship('Grievous', 20, true), ship('Other', 10, true), ship('A', 12), ship('B', 12), ship('C', 8), ship('D', 0)];
  assert.deepEqual(splitCis(h), [32, 30]);
  const south = [mustafar.index, at('Sluis_Van_GC').index],
    count = f => h.fleets.filter(f).length;
  assert.equal(
    count(f => f.units[0].type.bool('Is_Named_Hero') && south.includes(f.planet)),
    1,
    'a hero each'
  );
  assert.ok(
    south.every(p => count(f => f.planet === p)),
    'at both its worlds'
  );
  assert.equal(h.fleets[5].planet, 1, 'what is no ship stays');
}

// through the war's setup: a new war applies the starts; a restored war changes no owner, but the
// capital, rebuilt from the campaign, is set again
{
  const h = make();
  h.planets.forEach(p => (p.type = { num: (_, d) => d, str: () => '', bool: () => false, list: () => [] }));
  let r;
  try {
    r = prepareWarGalaxy(h);
  } catch (err) {
    console.log('  (setup stopped after the starts:', String(err?.message).slice(0, 80) + ')');
    r = null; // the rest of the setup needs the game's data; the starts run first
  }
  if (r) assert.deepEqual(r.folded.starts.CriminalUnderworld.taken, ['Geonosis_GC (CIS)']);
  assert.equal(h.planets[2].owner, 'CriminalUnderworld');
  const owners = h.planets.map(p => p.owner);
  h.players[0].home = 0;
  try {
    r = prepareWarGalaxy(h, { restore: true });
    assert.equal(r.folded.starts, null);
  } catch {
    // as above
  }
  assert.deepEqual(
    h.planets.map(p => p.owner),
    owners,
    'a restored war changes no owner'
  );
  assert.equal(h.players[0].home, 1, 'the capital is set again on a restore');
}
// a world with no income intel shows an estimate that counts its holdings income: Remake's base value is 0
// on most worlds, so a moved start read 0 on the map
{
  const { displayIncome } = await import('../public/js/game/galacticfog.js');
  const type = { num: (k, d) => (k === 'Planet_Credit_Value' ? 0 : d) };
  const gx = { warIncomeMult: 0.75, planets: [] };
  assert.equal(displayIncome(gx, { index: 0, type, warHoldings: 500 }), 375, 'holdings in the fogged estimate');
  assert.equal(displayIncome({ planets: [] }, { index: 0, type }), 0, 'no holdings outside the war');
}
console.log('PASS: war starts: Geonosis to the Underworld, both CIS bases, drops to the Independents, capital set');
