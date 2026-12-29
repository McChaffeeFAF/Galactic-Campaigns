// Galactic War fork (GPL-3.0-or-later): the removed factions' heroes (war/factions.js) and hero
// assignment (war/ai/heroes.js).
import assert from 'node:assert/strict';
import { foldRemovedFactions, WAR_INHERITED_HEROES } from '../public/js/game/war/factions.js';
import { createHeroes, HERO_REVIEW } from '../public/js/game/war/ai/heroes.js';
import { arrivalPlanet, heroesToCome, tendEraHeroes } from '../public/js/game/war/eraheroes.js';
import { FIRST_SECONDS, heroWait, shipFor, tendHeroShips } from '../public/js/game/war/heroships.js';
import { addHeroHulls, HERO_HULLS, HERO_SHIPS, heroOf, isHeroShip } from '../public/js/game/war/heroshipdata.js';
import { ObjType } from '../public/js/gamedata.js';
import { applyWarHulls } from '../public/js/game/war/typeoverlay.js';
import { setDiplomacy } from '../public/js/game/galacticrelation.js';
import { StoryPlots } from '../public/js/game/storyplots.js';

const type = (name, cats, hero = false) => ({
  name,
  tag: 'SpaceUnit',
  categories: () => new Set(hero ? [...cats, 'HERO'] : cats),
  bool: k => (k === 'Is_Named_Hero' ? hero : false),
  list: () => [],
  num: () => 0,
  str: () => ''
});
const PROTECTOR = type('VSD_Protector', ['CAPITAL'], true),
  ACE = type('Ace_Squadron', ['FIGHTER'], true),
  CORVETTE = type('Corvette', ['CORVETTE']);

{
  // a hero does not arrive where an enemy lies in orbit, while the side has a quieter world
  const world = (name, index, credits) => ({ name, index, owner: 'CIS', type: { num: () => credits } }),
    g = {
      players: [{ faction: 'CIS', home: 0 }],
      planets: [world('Muunilinst', 0, 10), world('Mygeeto', 1, 100), world('Borosk', 2, 200)],
      fleets: []
    },
    at = quiet => arrivalPlanet(g, 'CIS', quiet).name;
  setDiplomacy({ 'CIS|EMPIRE': 1, 'EMPIRE|CIS': 1 });
  assert.equal(at(true), 'Muunilinst');
  g.fleets.push({ owner: 'Empire', planet: 0, units: [{}] }, { owner: 'Empire', planet: 2, units: [{}], leg: { a: 2, b: 1 } });
  assert.deepEqual([at(true), at(false)], ['Borosk', 'Muunilinst'], 'one that is leaving does not count');
  g.fleets.push({ owner: 'Empire', planet: 1, units: [{}] }, { owner: 'Empire', planet: 2, units: [{}] });
  assert.equal(at(true), 'Muunilinst', 'enemies everywhere: the capital all the same');
  setDiplomacy(null);
}

{
  // decision 317: gone as long as their ship says, whatever the faction
  const flying = (cats, power = 0) => ({ ...type('X', cats, true), categories: () => new Set(cats), num: () => power }),
    waits = (t, name = 'X') => heroWait(name, 1800, () => t);
  assert.equal(waits(flying(['FIGHTER'], 7000)), 600);
  assert.equal(waits(flying(['FRIGATE'], 4500)), 600);
  assert.equal(waits(flying(['CAPITAL'], 13000)), 900);
  assert.equal(waits(flying(['CAPITAL'], 27000)), 1200);
  assert.equal(waits(flying(['DREADNOUGHT'], 60000)), 1200);
  assert.equal(waits(null), 1800, 'a mod without the ship: its own wait');
  assert.equal(waits(null, 'Tyber_Zann_The_Merciless'), 1200, "Zann by what he flies in the end, not by today's ship");
  // decision 318: a battle's own process, which never sets up a war, has her hull too
  const plain = new ObjType('UniqueUnit', 'Liberation_RA'),
    data = { types: new Map([['LIBERATION_RA', plain]]), type: n => data.types.get(n.toUpperCase()), text: null };
  plain.props.set('tactical_health', ['15000']);
  assert.deepEqual(applyWarHulls(data), ['Liberation_RA']);
  assert.equal(plain.num('Tactical_Health'), 51000);
  assert.deepEqual(applyWarHulls(data), [], 'once');
  // the same for those the mod's story brings back, in a war only, and for nothing else it times
  const firesAt = (reward, galaxy) => {
    const e = { type: 'STORY_ELAPSED', reward, rewards: ['Home_One'], active: true, elapsedFrom: 0, params: ['1800'] },
      host = { game: { galaxy }, time: 0, fire: () => (host.fired = host.time) };
    for (; host.fired === undefined; host.time += 100) StoryPlots.prototype.pollEvent.call(host, e, false);
    return host.fired;
  };
  assert.equal(firesAt('SPAWN_HERO', { warHeroWait: heroWait }), 1200);
  assert.equal(firesAt('SPAWN_HERO', {}), 1800);
  assert.equal(firesAt('UNIQUE_UNIT', { warHeroWait: heroWait }), 1800);
  // decision 187: the leaders' and admirals' ships follow the era
  assert.equal(heroOf('Palpatine').hero, 'palpatine');
  assert.ok(isHeroShip('war_mon_mothma_viscount', 'mothma'), 'known by any of their ships');
  assert.equal(heroOf('Star_Destroyer'), null);
  const zannShips = HERO_SHIPS.find(h => h.hero === 'zann'),
    thrawn = HERO_SHIPS.find(h => h.hero === 'thrawn');
  assert.equal(shipFor(thrawn, 1), null, 'Thrawn comes in era 2');
  assert.deepEqual(
    [1, 2, 3, 4].map(n => shipFor(zannShips, n)),
    ['War_Tyber_Zann_Vengeance', 'War_Tyber_Zann_Vengeance', 'Tyber_Zann_The_Merciless', 'Tyber_Zann_The_Merciless']
  );
  assert.equal(shipFor(zannShips, 9), 'War_Tyber_Zann_Consortium', 'past the last era: the last ship');
  const planets = [
    ['Coruscant_GC', 'Empire'],
    ['Yavin_GC', 'RebelAlliance'],
    ['Ryloth_GC', 'CriminalUnderworld'],
    ['Kuat_GC', 'Empire']
  ].map(([name, owner], index) => ({ index, name, owner, type: type(name, []) }));
  const types = new Map(),
    find = n => (n ? types.get(n) || types.set(n, type(n, ['CAPITAL'], true)).get(n) : undefined);
  const fleet = (planet, name, more = {}) => ({ planet, owner: planets[planet].owner, units: [{ type: find(name), nid: name }], ...more });
  const g = {
    planets,
    players: [
      { faction: 'Empire', home: 0 },
      { faction: 'RebelAlliance', home: 1 },
      { faction: 'CriminalUnderworld', home: 2 }
    ],
    fleets: [fleet(0, 'Palpatine'), fleet(1, 'Mon_Mothma'), fleet(2, 'Tyber_Zann_Javelin')]
  };
  const place = (p, owner, t, fleets) => (fleets.push({ planet: p.index, owner, units: [{ type: t }] }), true);
  const ai = { g, time: 0, era: { level: 1 }, game: { warZones: { zones: new Map() } } };
  const tend = (time = ai.time) => ((ai.time = time), tendHeroShips(ai, { find, place }));
  const ships = hero => g.fleets.flatMap(f => f.units.filter(u => isHeroShip(u.type.name, hero)).map(u => u.type.name));
  tend();
  assert.deepEqual(ships('palpatine'), ['War_Palpatine_Star_Destroyer']);
  assert.equal(g.fleets[0].units[0].nid, 'Palpatine', 'the same record, so his fleet keeps him');
  assert.deepEqual(ships('piett'), [], 'the story may still place one not met yet');
  tend(FIRST_SECONDS);
  assert.deepEqual(ships('piett'), ['Accuser_Star_Destroyer']);
  assert.deepEqual(ships('thrawn'), []);
  // era 3: not while a battle is held there, nor on the way
  ai.era.level = 3;
  ai.game.warZones.zones.set('p0', {});
  g.fleets[2].leg = {};
  tend();
  assert.deepEqual(ships('palpatine'), ['War_Palpatine_Star_Destroyer']);
  assert.deepEqual(ships('zann'), ['War_Tyber_Zann_Vengeance']);
  ai.game.warZones.zones.clear();
  g.fleets[2].leg = null;
  tend();
  assert.deepEqual(ships('palpatine'), ['War_Palpatine_Assertor']);
  assert.deepEqual(ships('zann'), ['Tyber_Zann_The_Merciless']);
  // the story places its own copy later: one Piett, the one in the era's ship
  g.fleets.unshift(fleet(3, 'Piett_Procursator'));
  tend();
  assert.deepEqual(ships('piett'), ['Accuser_Star_Destroyer']);
  // lost in era 3, back in era 4 after Remake's five minutes, in the era's ship
  const lose = hero => (g.fleets = g.fleets.filter(f => !f.units.some(u => isHeroShip(u.type.name, hero))));
  lose('mothma');
  tend();
  ai.era.level = 4;
  const lost = ai.time;
  tend(lost + 299);
  assert.deepEqual(ships('mothma'), []);
  const saved = structuredClone(ai.heroShips);
  ai.heroShips = saved; // a save in between changes nothing
  tend(lost + 300);
  assert.deepEqual(ships('mothma'), ['War_Mon_Mothma_Viscount']);
  // one the engine has waiting comes back by its clock, in the era's ship, and isn't placed as well
  lose('piett');
  planets[0].killedHeroes = [{ type: 'Accuser_Star_Destroyer', owner: 'Empire' }];
  tend(ai.time + 5000);
  assert.deepEqual(ships('piett'), []);
  assert.equal(planets[0].killedHeroes[0].type, 'Piett_Executor');
  // Zann's Eclipse: Kuat held in era 5, and his for good
  planets[3].owner = 'CriminalUnderworld';
  tend();
  assert.deepEqual(ships('zann'), ['Tyber_Zann_The_Merciless'], 'not before era 5');
  ai.era.level = 5;
  tend();
  assert.deepEqual(ships('zann'), ['War_Tyber_Zann_Eclipse']);
  planets[3].owner = 'Empire';
  tend();
  assert.deepEqual(ships('zann'), ['War_Tyber_Zann_Eclipse']);
  // Wedge Antilles and the Lusankya: once the war says so (warend.js, decision 194)
  ai.era.level = 2;
  tend(ai.time + 5000);
  assert.deepEqual(ships('wedge'), [], 'with Rogue Squadron until then');
  ai.ending = { lusankya: ai.time };
  tend();
  tend(ai.time + FIRST_SECONDS);
  assert.deepEqual(ships('wedge'), ['War_Wedge_Lusankya']);
  lose('wedge');
  tend();
  tend(ai.time + 1199);
  assert.deepEqual(ships('wedge'), []);
  tend(ai.time + 1);
  assert.deepEqual(ships('wedge'), ['War_Wedge_Lusankya'], 'back after twenty minutes (decision 317)');
  // Palpatine dies with the second Death Star and is reborn at Byss, or at the capital without it (decision 195)
  assert.equal(ships('palpatine').length, 1);
  ai.ending.dark = ai.time;
  const here = g.fleets.find(f => f.units.some(u => isHeroShip(u.type.name, 'palpatine'))).planet;
  ai.game.warZones.zones.set('p' + here, {});
  tend();
  assert.notDeepEqual(ships('palpatine'), ['War_Palpatine_Eclipse_II'], 'not in the middle of a battle');
  ai.game.warZones.zones.clear();
  tend();
  assert.deepEqual(ships('palpatine'), ['War_Palpatine_Eclipse_II'], 'at once');
  tend();
  assert.deepEqual(ships('palpatine'), ['War_Palpatine_Eclipse_II'], 'one of him');
}

{
  // the made hulls: the hull's own values under the hero's name, never for sale
  const types = new Map(),
    db = { type: n => types.get(String(n).toUpperCase()), addType: t => types.set(t.name.toUpperCase(), t) };
  const add = (name, props) => {
    const t = new ObjType('SpaceUnit', name);
    for (const [k, v] of Object.entries(props)) t.props.set(k.toLowerCase(), [String(v)]);
    db.addType(t);
  };
  assert.deepEqual(addHeroHulls(db, ObjType), [], 'the base game: none of the hulls, nothing made');
  add('Star_Destroyer', { Tactical_Health: 100, Affiliation: 'Empire', Tech_Level: 1 });
  add('Palpatine', { Icon_Name: 'face.tga', Text_ID: 'TEXT_P', Tactical_Health: 5 });
  assert.deepEqual(addHeroHulls(db, ObjType), ['War_Palpatine_Star_Destroyer']);
  assert.deepEqual(addHeroHulls(db, ObjType), [], 'once');
  const t = db.type('War_Palpatine_Star_Destroyer');
  assert.equal(t.num('Tactical_Health'), 100);
  assert.equal(t.str('Icon_Name'), 'face.tga');
  assert.equal(t.str('Affiliation'), 'Neutral');
  assert.equal(t.num('Tech_Level'), 99);
  assert.ok(t.bool('Is_Named_Hero'));
  for (const n of Object.keys(HERO_HULLS)) assert.ok(heroOf(n), n + ' belongs to a hero');
}

{
  // decision 183: the Rebel heroes of later eras are kept off the map, then arrive at the capital
  const planets = ['Yavin', 'Bespin'].map((name, index) => ({ index, name, owner: 'RebelAlliance', type: type(name, []) }));
  const unit = name => ({ type: type(name, ['FIGHTER'], true) });
  const g = {
    planets,
    players: [{ faction: 'RebelAlliance', home: 0 }],
    fleets: [
      { planet: 0, units: [unit('Rogue_Squadron')] },
      { planet: 1, units: [unit('Tantive_IV'), { type: CORVETTE }] }
    ]
  };
  const place = (p, owner, t, fleets) => fleets.push({ planet: p.index, owner, units: [{ type: t }] });
  const opts = { find: n => type(n, [], true), place };
  const on = () => g.fleets.flatMap(f => f.units.map(u => u.type.name + '@' + planets[f.planet].name)).sort();
  const old = { g, time: 0 };
  tendEraHeroes(old, opts);
  assert.equal(on().length, 3, 'a war begun before this keeps its heroes');
  const a = { g, time: 0, eraHeroes: heroesToCome() };
  tendEraHeroes(a, opts);
  assert.deepEqual(on(), ['Corvette@Bespin'], 'held back, and an emptied fleet goes');
  g.fleets.push({ planet: 0, units: [unit('Millennium_Falcon')] });
  a.era = { level: 2 };
  tendEraHeroes(a, opts);
  assert.deepEqual(on(), ['Corvette@Bespin'], 'one the story places later is held back too');
  a.era.level = 3;
  assert.deepEqual(tendEraHeroes(a, opts), ['Tantive_IV']);
  assert.deepEqual(tendEraHeroes(a, opts), [], 'once only');
  planets[0].owner = 'Empire';
  a.era.level = 4;
  tendEraHeroes(a, opts);
  assert.deepEqual(
    on(),
    ['Corvette@Bespin', 'Luke_Skywalker_X_Wing@Bespin', 'Millennium_Falcon@Bespin', 'Tantive_IV@Yavin'],
    'the capital lost: elsewhere'
  );
  planets[1].owner = 'Empire';
  a.era.level = 5;
  tendEraHeroes(a, opts);
  assert.deepEqual(a.eraHeroes, ['Rogue_Squadron'], 'nowhere to go: waits');
  planets[1].owner = 'RebelAlliance';
  assert.deepEqual(tendEraHeroes(a, opts), ['Rogue_Squadron']);
}

{
  // the fold takes the removed factions' heroes off the map (inheritHeroes places the heirs' copies
  // on a new war; that needs the mod's types, so the soak's boot line checks it), the rest goes to the Independents
  const planets = ['A', 'B'].map((name, index) => ({
    index,
    name,
    owner: 'Pirates',
    garrison: [],
    groundStructures: [],
    orbitalStructures: []
  }));
  planets[0].owner = 'Warlords';
  const g = {
    planets,
    links: [[{ to: 1 }], [{ to: 0 }]],
    players: [{ faction: 'Warlords' }, { faction: 'Empire' }],
    fleets: [
      {
        owner: 'Warlords',
        planet: 0,
        units: [
          { type: PROTECTOR, owner: 'Warlords' },
          { type: CORVETTE, owner: 'Warlords' }
        ]
      }
    ]
  };
  const out = foldRemovedFactions(g);
  assert.equal(out.heroes, 1, 'the hero is taken off');
  assert.deepEqual(
    g.fleets.map(f => [f.owner, f.units.map(u => u.type.name)]),
    [['Independents', ['Corvette']]],
    'the rest of the fleet goes to the Independent Forces'
  );
  assert.equal(planets[0].owner, 'Independents');
  assert.deepEqual(
    g.players.map(p => p.faction),
    ['Empire']
  );
  const again = foldRemovedFactions(g);
  assert.equal(again.heroes + again.fleets + again.planets, 0, 'run again (a restore): nothing moves');
  // the inherited list names only heirs among the main three
  assert.ok(WAR_INHERITED_HEROES.every(h => ['Empire', 'RebelAlliance', 'CriminalUnderworld'].includes(h.heir)));
}

{
  // heroes go to the main fleet that leans most toward their class; looked at again every HERO_REVIEW
  const at = new Map([
    [1, { record: { type: PROTECTOR, nid: 1 }, fleet: { planet: 0 } }],
    [2, { record: { type: ACE, nid: 2 }, fleet: { planet: 0 } }],
    [3, { record: { type: CORVETTE, nid: 3 }, fleet: { planet: 0 } }]
  ]);
  const side = { faction: 'Empire', fleets: new Map() };
  const mk = (id, kind, split) => side.fleets.set(id, { id, kind, split, home: 0, members: new Set() }).get(id);
  const garrison = mk(1, 'garrison', { fighter: 0.2, line: 0.6, capital: 0.2 });
  const screen = mk(2, 'main', { fighter: 0.55, line: 0.3, capital: 0.15 }),
    battle = mk(3, 'main', { fighter: 0.1, line: 0.25, capital: 0.65 });
  for (const n of [1, 2, 3]) garrison.members.add(n);
  const g = { time: 0, planets: [{ index: 0, name: 'A', owner: 'Empire' }], links: [[]], fleets: [] };
  const ai = { g, time: 0, goalEvents: [], fleetsOf: (s, k) => [...s.fleets.values()].filter(f => f.kind === k) };
  const run = createHeroes(ai);
  run({ side, at });
  assert.ok(battle.members.has(1), 'the Protector, a capital ship, to the line of battle');
  assert.ok(
    screen.members.has(2),
    'a line-class hero (this stand-in has no squadron behaviour) to the fleet leaning more to line ships: the screen, 0.3 to 0.25'
  );
  assert.ok(garrison.members.has(3) && !garrison.members.has(1), 'ordinary ships stay; the heroes leave the garrison');
  // a fleet on a task keeps its hero; the next look is HERO_REVIEW later
  battle.members.delete(1);
  screen.members.add(1);
  screen.task = { kind: 'attack' };
  ai.time += HERO_REVIEW - 1;
  run({ side, at });
  assert.ok(screen.members.has(1), 'not looked at again yet');
  ai.time += 1;
  run({ side, at });
  assert.ok(screen.members.has(1), 'a fleet out on a task keeps its hero');
  delete screen.task;
  ai.time += HERO_REVIEW;
  run({ side, at });
  assert.ok(battle.members.has(1) && !screen.members.has(1), 'back to the line of battle once the task ends');
  // two equal fleets: a hero doesn't hop between them
  const tie = { faction: 'CIS', fleets: new Map() };
  const t1 = { id: 1, kind: 'main', split: { fighter: 0.3, line: 0.4, capital: 0.3 }, home: 0, members: new Set([1]) };
  const t2 = { id: 2, kind: 'main', split: { fighter: 0.3, line: 0.4, capital: 0.3 }, home: 0, members: new Set() };
  tie.fleets.set(1, t1).set(2, t2);
  const ai2 = { g, time: 0, fleetsOf: ai.fleetsOf };
  const run2 = createHeroes(ai2);
  for (let i = 0; i < 3; i++) {
    run2({ side: tie, at: new Map([[1, at.get(1)]]) });
    ai2.time += HERO_REVIEW;
  }
  assert.ok(t1.members.has(1) && !t2.members.size, 'stays put between equal fleets');
}

{
  // a hero cut off from every main fleet's base stays in its garrison; one cut off from its fleet goes back to one
  const g = { time: 0, planets: [0, 1].map(index => ({ index, name: 'P' + index, owner: 'Empire' })), links: [[], []], fleets: [] };
  const at = new Map([[1, { record: { type: PROTECTOR, nid: 1 }, fleet: { planet: 1 } }]]);
  const side = { faction: 'Empire', fleets: new Map() };
  const gar = { id: 1, kind: 'garrison', home: 1, members: new Set([1]) };
  const main = { id: 2, kind: 'main', home: 0, split: { fighter: 0.1, line: 0.25, capital: 0.65 }, members: new Set() };
  side.fleets.set(1, gar).set(2, main);
  const ai = {
    g,
    time: 0,
    fleetsOf: (s, k) => [...s.fleets.values()].filter(f => f.kind === k),
    garrisonOf: (s, p) => (p === 1 ? gar : null)
  };
  createHeroes(ai)({ side, at });
  assert.ok(gar.members.has(1) && !main.members.size, 'no lane to the main fleet: it stays');
  gar.members.delete(1);
  main.members.add(1);
  ai.time += HERO_REVIEW;
  createHeroes(ai)({ side, at });
  assert.ok(gar.members.has(1) && !main.members.size, 'a main fleet that cannot gather it lets it go');
}

{
  // decision 230: Tarkin gone with the first Death Star: every copy goes, and nothing brings him back
  const HOME = {
    index: 0,
    name: 'Kuat_GC',
    owner: 'Empire',
    type: type('Kuat_GC', []),
    killedHeroes: [{ type: 'Havelon', owner: 'Empire' }]
  };
  const ship = n => ({ type: type(n, []) }),
    g = {
      planets: [HOME],
      players: [{ faction: 'Empire', home: 0 }],
      fleets: [
        { planet: 0, owner: 'Empire', units: [ship('War_Tarkin_Star_Destroyer_II'), ship('Star_Destroyer')] },
        { planet: 0, owner: 'Empire', units: [ship('Havelon')] }
      ]
    };
  const ai = { g, time: 100, era: { level: 4 }, ending: { tarkin: 90 }, game: { warZones: { zones: new Map([['p0', {}]]) } } },
    placed = [],
    left = () => g.fleets.flatMap(f => f.units.map(u => u.type.name)).filter(n => isHeroShip(n, 'tarkin')).length,
    tend = () => tendHeroShips(ai, { find: n => type(n, []), place: (p, o, t) => (placed.push(t.name), true) });
  tend();
  assert.equal(left(), 2, 'not out of a battle');
  ai.game.warZones.zones.clear();
  tend();
  assert.deepEqual([left(), g.fleets.length, HOME.killedHeroes.length], [0, 1, 0]);
  ai.time = 1e6;
  tend();
  assert(!placed.some(n => isHeroShip(n, 'tarkin')), 'for good');
}
console.log('PASS: war heroes: removed factions heroes off the map once, inherited list, heroes assigned to main fleets by class');
