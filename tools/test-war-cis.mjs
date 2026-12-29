// Galactic War fork (GPL-3.0-or-later): the CIS as a faction to play: what it builds (decision 468), that it can be played (469), its two bases (471), its goals and missions (470), with Remake's own data through
// a headless war. Skipped without the game or Remake.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const mod = process.env.SWR_REMAKE || 'C:/Program Files (x86)/Steam/steamapps/workshop/content/32470/3372762649';
const { bootWar, gamePath } = await import('../war/headless.mjs');
let installed = existsSync(mod);
try {
  gamePath();
} catch {
  installed = false;
}
if (!installed) {
  console.log('skipped: no game install or no Remake at', mod);
  process.exit(0);
}
const { db } = await import('../public/js/gamedata.js');
const { aiProductionBlock, productionCost, setTechLevel } = await import('../public/js/game/galacticproduction.js');
const { strategicPower } = await import('../public/js/game/galacticforces.js');
const { placeStartingForce } = await import('../public/js/game/galaxy.js');
const { catalogue, hullRole, stationTypes } = await import('../public/js/game/war/ai/spending.js');
const { isMega } = await import('../public/js/game/war/ai/megaships.js');
const { isInterdictor } = await import('../public/js/game/war/interdiction.js');
const { CAPTURED_HULLS } = await import('../public/js/game/war/typeoverlay.js');
const { CIS_YARDS, DROIDS, cisCaptured, droidType } = await import('../public/js/game/war/cisships.js');
const { FLAGSHIPS } = await import('../public/js/game/war/commander.js');
const { MAINS, FOE_NAMES } = await import('../public/js/game/war/mains.js');
const { rankTitle } = await import('../public/js/game/war/commanderkit.js');
const { createMissions, missionWords } = await import('../public/js/game/war/ai/missions.js');
const { CIS_KINDS, CIS_MISSIONS, forgeFound, forgeLine } = await import('../public/js/game/war/ai/cismissions.js');
const { hasForge } = await import('../public/js/game/war/ai/starforge.js');
const { foundryPace } = await import('../public/js/game/war/foundry.js');
const { warView } = await import('../public/js/game/war/seatwire.js');
const { WAR_HOLDINGS, followCapitals } = await import('../public/js/game/war/economy.js');
const { arrivalPlanet } = await import('../public/js/game/war/eraheroes.js');
const { installWarNotices } = await import('../public/js/game/war/notices.js');
const { yardPace } = await import('../public/js/game/war/coop.js');
const { CIS_WAYS, ERA_GOALS, createGoals } = await import('../public/js/game/war/ai/goals.js');
const { OMENS } = await import('../public/js/game/war/omens.js');
const { WarSeats } = await import('../war/warseats.mjs');
const { ionWave } = await import('../public/js/game/war/ionwave.js');
const { CIS_NORTH, CIS_SOUTH, setWarCapitals } = await import('../public/js/game/war/starts.js');
const { CIS_BASES } = await import('../public/js/game/war/rebelcapitals.js');
const { capitalsOf } = await import('../public/js/game/war/alarm.js');
const { bypassRoute } = await import('../public/js/game/war/bypass.js');
const { isHeroShip } = await import('../public/js/game/war/heroshipdata.js');

const t = n => db.type(n);

const war = await bootWar({ mod, seed: 7 }),
  g = war.galaxy,
  cis = g.players.find(p => p.faction === 'CIS');
const { ai } = war.game,
  run = async n => {
    for (const end = g.time + n; g.time < end; ) await war.step();
  };

// ---- decision 469: a main faction, and one to play ----
let saved = null;
assert.deepEqual([cis.maxTech, cis.credits, cis.home], [5, 40000, g.planets.findIndex(p => p.name === 'Muunilinst_GC')]);
assert.deepEqual(new Set(Object.keys(FLAGSHIPS)), new Set(MAINS), 'all of them can be joined');
assert.ok(MAINS.every(k => FOE_NAMES[k] && ERA_GOALS[k] && OMENS[k]?.who && OMENS[k].says));
for (const k of [
  'Color',
  'Music_Event_Tactical_Win',
  'Music_Event_Tactical_Lose',
  'Victory_Text',
  'Defeat_Text',
  'Space_Win_Image',
  'Space_Lose_Image'
])
  assert.ok(db.faction('CIS').has(k), `${k}: its own or lent`);
await run(6);
{
  // ---- decision 471: two bases ----
  const at = n => g.planets.find(p => p.name === n),
    idx = names => names.map(n => at(n).index).sort((a, b) => a - b),
    pop = i =>
      g.fleets
        .filter(f => !f.leg && f.planet === i)
        .flatMap(f => f.units)
        .reduce((n, u) => n + (u.carries || u.type).num('Population_Value', 0), 0),
    sum = names => idx(names).reduce((n, i) => n + pop(i), 0);
  assert.deepEqual(
    g.planets.filter(p => p.owner === 'CIS').map(p => p.index),
    idx([...CIS_NORTH, ...CIS_SOUTH])
  );
  for (const n of [...CIS_NORTH, ...CIS_SOUTH]) {
    assert.ok(at(n).station && at(n).spaceLevel >= (CIS_BASES.includes(n) ? 2 : 1), `${n}: a station`);
    assert.ok(
      at(n).orbitalStructures.some(u => u.type.name === 'GC_Shipyard_CIS'),
      `${n}: a yard`
    );
    assert.ok(pop(at(n).index) >= 10, `${n}: ships`);
  }
  const [north, south] = [sum(CIS_NORTH), sum(CIS_SOUTH)];
  assert.ok(Math.abs(north - south) <= 0.1 * (north + south), `about even: ${north} and ${south}`);
  // every free world has ships, those the starts gave up among them
  for (const n of ['Bastion_GC', 'Dubrillion_GC', 'Dantooine_GC', 'AetenII_GC', 'Ilum_GC']) assert.equal(at(n).owner, 'Independents', n);
  const bare = g.planets.filter(
    p => !p.background && !p.warPlaceholder && !p.restricted && pop(p.index) < (p.owner === 'Independents' ? 20 : 1)
  );
  assert.deepEqual(
    bare.map(p => p.name),
    []
  );
  // the way between them, for nothing; both are capitals, and the second is home once the first is lost
  assert.deepEqual([...capitalsOf(g, 'CIS')].sort(), CIS_BASES.map(n => at(n).index).sort());
  const f = g.fleets.find(f => f.owner === 'CIS' && f.planet === at('Muunilinst_GC').index && f.units.length),
    way = bypassRoute(g, f, at('Mustafar_GC').index);
  assert.ok(way?.path.length > 3 && way.toll === 0);
  at('Muunilinst_GC').owner = 'Empire';
  setWarCapitals(g);
  assert.equal(cis.home, at('Mustafar_GC').index);
  // the homeworld rate moves with it at once, not at the next load
  const first = at('Muunilinst_GC'),
    second = at('Mustafar_GC');
  followCapitals(g);
  assert.ok(second.warHoldings === WAR_HOLDINGS.homeworld && first.warHoldings < WAR_HOLDINGS.homeworld);
  assert.equal(warView(war.game).rates[first.index], first.warHoldings, 'and the pages hear of it');
  // neither: its richest world, where everything else that looks for a home goes too
  second.owner = 'Empire';
  setWarCapitals(g);
  const rich = g.planets[cis.home],
    worth = p => p.type.num('Planet_Credit_Value', 0);
  assert.ok(rich.owner === 'CIS' && g.planets.every(p => p.owner !== 'CIS' || worth(p) <= worth(rich)), rich.name);
  assert.equal(arrivalPlanet(g, 'CIS').index, rich.index);
  second.owner = first.owner = 'CIS';
  setWarCapitals(g);
  followCapitals(g);
  assert.equal(cis.home, first.index);
  assert.ok(first.warHoldings === WAR_HOLDINGS.homeworld && second.warHoldings < WAR_HOLDINGS.homeworld);
}
await run(54);
{
  // the Rebels' first goal asks for none of its worlds
  const asked = ai.chains.REBELALLIANCE.fixed['two-bases'].map(i => g.planets[i].name);
  assert.ok(asked.length >= 14 && !asked.some(n => [...CIS_NORTH, ...CIS_SOUTH].includes(n)), asked.join());
  const side = ai.sides.get('CIS'),
    kinds = kind => [...side.fleets.values()].filter(f => f.kind === kind && !f.extra);
  assert.equal(kinds('main').length, 4);
  assert.equal(kinds('sector').length, 4);
  assert.deepEqual(new Set(kinds('main').map(f => g.planets[f.home].name)), new Set(CIS_BASES), 'main fleets at both');
  const lead = kinds('leader')[0];
  assert.ok(
    lead && g.fleets.some(f => f.units.some(u => u.nid === lead.leaderNid && isHeroShip((u.carries || u.type).name, 'kalani'))),
    'Kalani leads'
  );
}
{
  // a commander takes a seat, a flagship, buys droids, is paid, and is given a mission
  const seats = new WarSeats(war, { on() {}, send() {}, admit() {}, kick() {}, admitted: new Set() });
  assert.ok(!seats.order('dee', { c: 'place', faction: 'CIS', type: 'Victory_Destroyer', name: 'Dee' }), "not another side's ship");
  assert.ok(seats.order('dee', { c: 'place', faction: 'CIS', type: 'Providence_Destroyer_CIS', name: 'Malevolence' }));
  const c = war.game.seats.get('dee'),
    had = c.state.credits;
  assert.deepEqual(
    c
      .flagshipOptions()
      .map(x => x.name)
      .sort(),
    ['Providence_Destroyer_CIS', 'Recusant_Destroyer_CIS', 'Recusant_Destroyer_Ion_CIS']
  );
  assert.equal(g.planets[c.fleet().planet].name, 'Muunilinst_GC');
  assert.equal(rankTitle(7, 'CIS'), 'Supreme Commander');
  assert.ok(seats.order('dee', { c: 'build', p: c.fleet().planet, type: 'Vulture_Droid_Squadron_CIS' }), 'droids at its yard');
  assert.ok(c.state.credits < had);
  await run(150);
  assert.ok(
    c.fleet().units.some(u => (u.carries || u.type).name === 'Vulture_Droid_Squadron_CIS'),
    'built, and with the fleet'
  );
  const before = c.state.credits;
  await run(150);
  assert.ok(c.state.credits > before, 'paid');
  const s = ai.sides.get('CIS').missions;
  assert.ok(s?.list.length, 'its side has missions');
  for (const m of c.missions()) assert.ok(missionWords(g, m).title && !/undefined/.test(JSON.stringify(missionWords(g, m))));
  assert.ok(g.warFog.CIS, 'and what it has seen of the galaxy');
  saved = JSON.stringify(war.save());
  // a commander who calls themselves that has no ion wave: only the event's ship
  const units = [{ player: { id: 1, team: 2 }, shield: 900 }],
    ship = { unitName: 'Malevolence', x: 0, y: 0, z: 0, player: { id: 0, team: 1, factionName: 'CIS' }, type: { name: 'Subjugator_CIS' } };
  let waves = 0;
  const world = more => ({ units, delayed: () => waves++, ...more });
  ionWave(world({ warOfficers: [{ ship }] }), ship, 1);
  ionWave(world({ warCommander: { ship } }), ship, 1);
  assert.equal(waves, 0);
  ionWave(world({}), ship, 1);
  assert.equal(waves, 1);
}
// ---- decision 470: its goals, two ways to the far side ----
{
  const names = new Set(g.planets.map(p => p.name)),
    goals = ERA_GOALS.CIS(),
    chain = ai.chains.CIS,
    era = ai.era.level;
  assert.ok(['east', 'west'].includes(chain.way), 'one is drawn');
  for (const n of [
    ...Object.values(CIS_WAYS).flat(),
    ...goals.flatMap(x => [x, ...Object.values(x.ways || {})]).flatMap(x => x.planets || [])
  ])
    assert.ok(names.has(n), n);
  assert.ok(goals.slice(0, 4).every(x => x.also.length === 2 && x.enough === 2) && !goals[4].also);
  const drawn = chain.way,
    side = ai.sides.get('CIS'),
    at = n => g.planets.findIndex(p => p.name === n);
  // the numbers the owner chose: named worlds, worlds held, the third line
  assert.deepEqual(
    goals.slice(0, 4).map(x => [x.done, ...x.also.map(l => l.need)]),
    [
      [2, 11, 2],
      [2, 16, 2],
      [3, 22, 2],
      [1, 26, 3]
    ]
  );
  for (const way of ['east', 'west'])
    assert.ok(
      goals[1].ways[way].planets.every(n => CIS_WAYS[way].slice(0, 4).includes(n)),
      way
    );
  for (const [way, level, wants, label] of [
    ['east', 2, ['Birgis_GC', 'Ciutric_GC', 'Celanon_GC'], /northeast/],
    ['west', 2, ['Ansion_GC', 'Utegetu_Nebula_GC', 'Jedha_GC', 'Lehon_GC'], /Unknown Regions/],
    ['east', 3, ['Geonosis_GC', 'Cato_Neimoidia_GC', 'Felucia_GC'], /nearest/],
    ['west', 3, ['Geonosis_GC'], /Unknown Regions/]
  ]) {
    chain.way = way;
    ai.era.level = level;
    createGoals(ai)({ side }); // (one look, with nothing else in the war moving)
    const w = ai.goalWorlds(side);
    assert.match(chain.checks[0].label, label, `${way} ${level}: the players read which way`);
    assert.ok(
      wants.some(n => w.way.has(at(n))),
      `${way} ${level}: on the way to ${wants}`
    );
    assert.ok(!['Coruscant_GC', 'Kuat_GC', 'Anaxes_GC', 'Corulag_GC'].some(n => w.way.has(at(n))), `${way} ${level}: round the Core`);
  }
  // either way can be finished: the worlds are there to take, and two lines of three are enough
  for (const way of ['east', 'west']) {
    chain.way = way;
    ai.era.level = 2;
    delete chain.era;
    const taken = [...goals[1].ways[way].planets, ...CIS_WAYS[way], ...g.planets.filter(p => p.owner === 'Independents').map(p => p.name)]
        .map(at)
        .filter(i => g.planets[i].owner !== 'CIS')
        .slice(0, 12)
        .map(i => [g.planets[i], g.planets[i].owner]),
      t0 = ai.time;
    for (const [p] of taken) p.owner = 'CIS';
    const think = createGoals(ai);
    think({ side });
    ai.time += 310;
    think({ side });
    assert.ok('CIS' in ai.era.ready, `${way}: ready`);
    ai.time = t0;
    delete ai.era.ready.CIS;
    delete chain.forge; // (Lehon was among them)
    delete chain.era;
    for (const [p, was] of taken) p.owner = was;
  }
  chain.way = drawn;
  ai.era.level = era;
  // a save from before its tech went past 3: it catches up with the era, and goes no further than that
  {
    const was = [ai.era.level, g.warEra, cis.tech];
    ai.era.level = 5;
    cis.tech = 3;
    createGoals(ai)({ side });
    assert.equal(cis.tech, 5);
    [ai.era.level, g.warEra, cis.tech] = was;
  }
  createGoals(ai)({ side });
  assert.equal(chain.forge, undefined);
}
// ---- its own missions, and the Star Forge ----
{
  const seats = new WarSeats(war, { on() {}, send() {}, admit() {}, kick() {}, admitted: new Set() });
  assert.ok(seats.order('cal', { c: 'place', faction: 'CIS', type: 'Recusant_Destroyer_CIS', name: 'Cal' }));
  assert.ok(seats.order('eve', { c: 'place', faction: 'Empire', type: 'Victory_Destroyer', name: 'Eve' }));
  const cal = war.game.seats.get('cal'),
    side = ai.sides.get('CIS'),
    empire = ai.sides.get('EMPIRE'),
    think = createMissions(ai), // (by hand from here on: nothing else in the war moves)
    step = (n = 10) => ((ai.time += n), think({ side })),
    news = (name, what) => seats.events.filter(e => e.args[0] === name && (what === undefined || e.args[1] === what)),
    at = n => g.planets.find(p => p.name === n),
    lehon = at('Lehon_GC'),
    only = m => (s.list = [{ id: 99, who: {}, xp: 80, era: ai.era.level, ...m }]),
    has = () => s.list.some(m => m.id === 99),
    kinds = x => (x.missions?.list || []).map(m => m.kind),
    words = () => {
      for (const m of cal.missions()) assert.ok(!/undefined|null|NaN/.test(JSON.stringify(missionWords(g, m))), JSON.stringify(m));
    };
  for (let i = 0; i < 3; i++) step();
  const s = side.missions,
    era = ai.era.level,
    jedha = at('Jedha_GC'),
    was = [jedha.owner, cal.fleet().planet];
  delete ai.raxus?.on;
  // an old battlefield: whoever owns it. Two squadrons of droids for the one who was there
  s.list = [];
  s.next = ai.time;
  const seen = new Set(),
    random = m => ['raid', 'patrol', 'courier', 'hunt', 'army', 'foundry'].includes(m.kind);
  for (let i = 0; i < 90 && seen.size < 2; i++) {
    s.list = s.list.filter(m => !random(m));
    s.next = ai.time;
    think({ side });
    for (const k of kinds(side)) if (['army', 'foundry'].includes(k)) seen.add(k);
    assert.equal(s.list.filter(random).length, 1, 'one at a time, on one clock with the others');
    words();
  }
  assert.equal(seen.size, 2, 'both are offered');
  assert.ok(!kinds(side).includes('forge') && !kinds(side).includes('envoy'), 'the others not yet');
  const droids = () =>
      g.fleets.flatMap(f => f.units).filter(u => cal.state.nids.includes(u.nid) && /Droid|Tri_Fighter|HMP/.test((u.carries || u.type).name))
        .length,
    had = [droids(), cal.state.xp || 0];
  only({ kind: 'army', p: at('Eriadu_GC').index, until: ai.time + 900, bonus: 'droids' });
  cal.fleet().planet = at('Eriadu_GC').index;
  for (let i = 0; i < 11; i++) step();
  assert.ok(has(), 'not before the two minutes');
  for (let i = 0; i < 2; i++) step();
  assert.ok(!has());
  assert.deepEqual([droids(), cal.state.xp], [had[0] + 2, had[1] + 80]);
  assert.ok(!s.list.some(random) && s.next - ai.time > 400, 'the next one takes a while');
  // no room: a free refit
  const cap = cal.popCap;
  cal.popCap = () => cal.population();
  only({ kind: 'army', p: at('Eriadu_GC').index, until: ai.time + 900, bonus: 'droids' });
  for (let i = 0; i < 13; i++) step();
  cal.popCap = cap;
  assert.deepEqual([droids(), cal.state.freeRefits], [had[0] + 2, 1]);
  // no time counts while a battle waits there; after it is over it goes on, and pays in full
  const zones = war.game.warZones,
    zoneAt = zones.at,
    battle = p => (zones.at = i => (i === p ? { p } : zoneAt.call(zones, i)));
  {
    const p = at('Muunilinst_GC').index;
    only({ kind: 'army', p, until: ai.time + 900 });
    cal.fleet().planet = p;
    for (let i = 0; i < 3; i++) step();
    const m = s.list.find(x => x.id === 99),
      stayed = m.who.cal;
    assert.equal(m.xp, 50, 'a quiet world of its own');
    battle(p);
    for (let i = 0; i < 20; i++) step();
    assert.ok(has());
    assert.equal(m.who.cal, stayed, 'the clock stands');
    zones.at = zoneAt;
    step();
    assert.ok(m.who.cal > stayed);
    assert.equal(m.xp, CIS_MISSIONS.xp.army);
    // an enemy's world within two jumps, one the side knows of: worth it too
    only({ kind: 'foundry', p, until: ai.time + 900 });
    step();
    assert.equal(s.list.find(x => x.id === 99).xp, 50);
    const near = g.planets[g.links[p][0].to],
      its = near.owner,
      fog = (g.warFog.CIS.planets[near.index] ||= {}),
      known = fog.discovered;
    near.owner = 'Empire';
    fog.discovered = true;
    step();
    assert.equal(s.list.find(x => x.id === 99).xp, CIS_MISSIONS.xp.foundry);
    near.owner = its;
    fog.discovered = known;
  }
  // a yard: its ships are built faster for ten minutes, there and nowhere else
  const yard = at('Muunilinst_GC'),
    job = { type: t('Munificent_Frigate_CIS'), owner: 'CIS' };
  assert.equal(foundryPace(g, job, yard), 1);
  only({ kind: 'foundry', p: yard.index, until: ai.time + 900 });
  cal.fleet().planet = yard.index;
  for (let i = 0; i < 14; i++) step();
  assert.ok(!has());
  assert.equal(yardPace(g, job, yard), 1.25);
  assert.equal(yardPace(g, job, at('Mustafar_GC')), 1);
  assert.equal(yardPace(g, { ...job, type: stationTypes('CIS')[1] }, yard), 1, 'no station');
  s.foundry.until = g.time;
  step();
  assert.equal(yardPace(g, job, yard), 1);
  only({ kind: 'foundry', p: yard.index, until: ai.time + 900 });
  yard.owner = 'Empire';
  step();
  assert.ok(!has(), 'lost: off the list');
  yard.owner = 'CIS';
  // the envoy: only while he talks, and it pays when he wins
  ai.raxus = { ...ai.raxus, on: { p: at('Garqi_GC').index, at: at('Mygeeto_GC').index, since: ai.time } };
  const garqi = at('Garqi_GC'),
    free = garqi.owner,
    done = news('warMission', 'done').length,
    // (nobody's enemy within two jumps of Mygeeto, for this)
    beside = i => g.links[i].map(l => l.to),
    lull = [...new Set(beside(at('Mygeeto_GC').index).flatMap(i => [i, ...beside(i)]))]
      .map(i => [g.planets[i], g.planets[i].owner])
      .filter(([, was]) => !['CIS', 'Independents', 'Pirates'].includes(was));
  for (const [p] of lull) p.owner = 'Independents';
  for (const wins of [false, true]) {
    ai.raxus.on ||= { p: garqi.index, at: at('Mygeeto_GC').index, since: ai.time };
    step();
    assert.ok(kinds(side).includes('envoy'));
    words();
    cal.fleet().planet = at('Mygeeto_GC').index;
    for (let i = 0; i < 13; i++) step();
    assert.ok(kinds(side).includes('envoy'), 'until his talks are over');
    if (wins) garqi.owner = 'CIS';
    delete ai.raxus.on;
    const xp = cal.state.xp;
    step();
    assert.ok(!kinds(side).includes('envoy'));
    assert.equal(
      cal.state.xp - xp,
      wins ? 50 : 0,
      `little without an enemy near; a battle: ${JSON.stringify(zones.at(at('Mygeeto_GC').index))}`
    );
  }
  for (const [p, was] of lull) p.owner = was;
  assert.equal(news('warMission', 'done').length, done + 1);
  garqi.owner = free;
  for (let i = 0; i < 5; i++) step();
  assert.ok(!kinds(side).includes('envoy'), 'he is not talking');
  // the factory at the edge: from era 2, with a world near it that the side has seen; it names no Star Forge
  const lead = (g.warFog.CIS.planets[lehon.index] ||= {}),
    knew = lead.discovered;
  lead.discovered = true;
  jedha.owner = 'CIS';
  ai.era.level = 1;
  step();
  assert.ok(!kinds(side).includes('forge'));
  ai.era.level = 2;
  step();
  assert.ok(kinds(side).includes('forge'));
  words();
  const asked = missionWords(
    g,
    cal.missions().find(m => m.kind === 'forge')
  );
  assert.ok(asked.title === 'The factory at the edge' && !/forge/i.test(asked.text));
  assert.ok(!forgeFound(ai));
  // (all four at once in a save, for the end of this test)
  s.list = s.list.filter(m => !['army', 'foundry'].includes(m.kind));
  for (const kind of ['army', 'foundry'])
    s.list.push({ id: ++s.count, kind, era: 2, xp: 80, who: { cal: 50 }, p: yard.index, until: ai.time + 600 });
  s.list.push({
    id: ++s.count,
    kind: 'envoy',
    era: 2,
    xp: 120,
    who: {},
    p: at('Mygeeto_GC').index,
    target: garqi.index,
    about: garqi.index
  });
  saved = JSON.stringify(war.save());
  s.list = s.list.filter(m => m.kind === 'forge');
  cal.fleet().planet = lehon.index;
  battle(lehon.index);
  for (let i = 0; i < 20; i++) step();
  assert.ok(!forgeFound(ai), 'not while a battle waits over it');
  zones.at = zoneAt;
  for (let i = 0; i < 13; i++) step();
  assert.ok(forgeFound(ai) && !kinds(side).includes('forge'));
  const [told] = news('warForgeFound');
  assert.deepEqual(
    [told.to, told.args[2].names],
    [[...war.game.seats.values()].filter(c => c.faction === 'CIS').map(c => c.state.id), ['Cal']],
    'the CIS alone is told'
  );
  // (and on a page of a war on one computer, which hears everything)
  const read = me => {
    const lines = [];
    installWarNotices({ prototype: Object.assign(page, { showScreenText: l => lines.push(l.text) }) });
    page.me = me;
    page.warForgeFound(lehon, { faction: 'CIS' });
    return lines;
  };
  const page = { commander: {}, galaxy: g };
  // what the pages of a hosted war get: the find and the goals' words to its own side, to the others how far it is
  {
    const { chains } = JSON.parse(JSON.stringify(warView(war.game).ai));
    assert.ok(Object.keys(chains).length > 4);
    for (const c of Object.values(chains)) {
      assert.deepEqual(Object.keys(c), ['era', 'checks']);
      assert.ok(c.checks.every(x => Object.keys(x).join() === 'done'));
    }
    assert.equal(chains.EMPIRE.checks.length, ai.chains.EMPIRE.checks.length);
  }
  // a line that stays, until the CIS has one
  const line = f => forgeLine(ai, g, f, p => p.name);
  assert.deepEqual([line('CIS').held, line('Empire')], [false, null]);
  assert.match(line('CIS').label, /^Hold Lehon_GC/);
  assert.deepEqual(read('Empire'), []);
  assert.match(read('CIS')[0], /Star Forge/);
  // it is saved for from era 3 with Lehon, and works as the Rebels' does
  const forge = t('CIS_Starforge');
  assert.ok(
    forge &&
      t('CIS_Starforge_ORBITAL_DUMMY') &&
      db.type('Starforge Marker').list('Marker_For_Specific_Object_Type').includes('CIS_Starforge')
  );
  assert.deepEqual([forge.num('Build_Cost_Credits', 0), forge.num('Tech_Level', 0), forge.list('Affiliation')], [400000, 3, ['CIS']]);
  const q = () => ({ unpaid: 0, byPlanet: new Map() }),
    reserve = tech => ((cis.tech = tech), ai.superweaponReserve(side, { ...cis, credits: 1000 }, q(), [], 0, new Map())),
    tech = cis.tech,
    owner = lehon.owner;
  reserve(3);
  assert.ok(side.saving?.id !== 'starForge', 'not without Lehon');
  lehon.owner = 'CIS';
  reserve(2);
  assert.ok(side.saving?.id !== 'starForge', 'nor before era 3');
  reserve(3);
  assert.equal(side.saving?.id, 'starForge');
  const plain = productionCost(g, lehon, 'CIS', t('Munificent_Frigate_CIS'));
  g.fleets = g.fleets.filter(f => f.planet !== lehon.index || f.owner === 'CIS');
  const base = [lehon.station, lehon.stationOwner, lehon.spaceLevel];
  placeStartingForce(lehon, 'CIS', stationTypes('CIS')[2], g.fleets);
  placeStartingForce(lehon, 'CIS', forge, g.fleets);
  await run(15); // (the mod's script puts its marker in orbit)
  assert.ok(hasForge(lehon, 'CIS') && !hasForge(lehon, 'RebelAlliance'));
  assert.equal(line('CIS'), null, 'it stands');
  assert.equal(productionCost(g, lehon, 'CIS', t('Munificent_Frigate_CIS')), plain / 2, 'half the price');
  // the computer finds it by holding Lehon
  delete ai.chains.CIS.forge;
  createGoals(ai)({ side });
  assert.ok(forgeFound(ai));
  side.saving = null;
  cis.tech = tech;
  // or when somebody else's stands there: told so, and nobody is sent to look for it any more
  {
    delete ai.chains.CIS.forge;
    lehon.owner = 'RebelAlliance';
    lehon.orbitalStructures = [];
    only({ kind: 'forge', p: lehon.index });
    const rebels = ai.sides.get('REBELALLIANCE'),
      ask = () => ai.superweaponReserve(rebels, { ...ai.player('RebelAlliance'), tech: 4, credits: 0 }, q(), [], 0, new Map());
    ask();
    assert.ok(!forgeFound(ai) && has(), 'nothing while it is only saved for or built');
    lehon.orbitalStructures = [{ type: t('R_Starforge'), owner: 'RebelAlliance' }];
    ask();
    assert.ok(forgeFound(ai) && !has());
    assert.equal(news('warForgeFound').at(-1).args[2].by, 'RebelAlliance');
    const lines = [];
    installWarNotices({ prototype: Object.assign(page, { me: 'CIS', showScreenText: l => lines.push(l.text) }) });
    page.warForgeFound(lehon, { faction: 'CIS', by: 'RebelAlliance' });
    assert.match(lines[0], /^Somebody else woke the Star Forge first/);
    step();
    assert.ok(!kinds(side).includes('forge'));
    rebels.saving = null;
    rebels.forged = false;
  }
  lehon.orbitalStructures = [];
  [lehon.station, lehon.stationOwner, lehon.spaceLevel] = base;
  [lehon.owner, jedha.owner, ai.era.level, lead.discovered] = [owner, was[0], era, knew];
  cal.fleet().planet = was[1];
  // nobody else is ever offered any of it
  empire.missions = undefined;
  for (let i = 0; i < 400; i++) {
    ai.time += 15;
    think({ side: empire });
    if (i % 3 === 0) empire.missions.list = empire.missions.list.filter(m => m.kind === 'win');
    assert.ok(!kinds(empire).some(k => CIS_KINDS.includes(k)));
  }
  assert.ok(news('warMission', 'new').every(e => e.args[2].faction === 'CIS' || !CIS_KINDS.includes(e.args[2].kind)));
}
if (process.argv.includes('--look')) for (const p of g.players) console.log(p.faction, db.faction(p.faction).str('Color'));

// ---- decision 468: what it builds ----
const NEW = [...Object.keys(DROIDS).map(droidType), ...cisCaptured().map(([ours]) => ours)];
for (const n of NEW) assert.ok(t(n), `${n} is made`);
{
  // the others' captured ships, less those the CIS builds at home
  const all = new Set(Object.values(CAPTURED_HULLS).flatMap(s => s.hulls)),
    own = [...all].filter(h => !cisCaptured().some(([ours]) => ours === `${h}_CIS`));
  assert.deepEqual(
    own.sort(),
    (
      'Geonosian_Cruiser Gozanti_Squadron Lucrehulk Munificent_Frigate Providence_Destroyer Recusant_Destroyer Recusant_Destroyer_Ion ' +
      'Trident_Corvette War_TF_Carrier'
    ).split(' ')
  );
  for (const h of own)
    assert.ok(
      catalogue('CIS').some(c => c.type.name.toUpperCase() === `${h}_CIS`.toUpperCase()),
      `${h}: its own`
    );
  assert.equal(cisCaptured().length + own.length, all.size, 'and none that nobody else has');
}
/** A world given to `owner` with a full star base and a yard; what stops each type there. */
function blocks(planet, owner, yard, ships) {
  const p = g.planets.find(x => x.name.toUpperCase() === planet.toUpperCase());
  p.owner = owner;
  p.orbitalStructures.length = 0;
  g.fleets.splice(0, g.fleets.length, ...g.fleets.filter(f => f.planet !== p.index));
  placeStartingForce(p, owner, stationTypes(owner).sort((a, b) => b.num('Base_Level', 0) - a.num('Base_Level', 0))[0], g.fleets);
  placeStartingForce(p, owner, t(yard), g.fleets);
  p.stationOwner = owner;
  p.spaceLevel = 5;
  return ships.map(n => aiProductionBlock(g, p.index, owner, t(n)));
}
const cisAt = (planet, ships) => blocks(planet, 'CIS', 'GC_Shipyard_CIS', ships);
const tech = n => {
  g.warEra = n; // (tech is the shared era's)
  setTechLevel(g, 'CIS', n);
};
{
  // the droids: any world with a yard, each from its tech (Bastion has none of the mod's droid foundries)
  const squads = Object.entries(DROIDS);
  for (const level of [1, 2, 3]) {
    tech(level);
    assert.deepEqual(
      cisAt(
        'Bastion_GC',
        squads.map(([n]) => droidType(n))
      ),
      squads.map(([, d]) => (d.tech <= level ? null : 'Requires a higher tech level')),
      `tech ${level}`
    );
  }
  assert.ok(squads.every(([n]) => t(droidType(n)).num('Build_Cost_Credits') === t(n).num('Build_Cost_Credits')));
  assert.ok(squads.every(([n]) => t(droidType(n)).list('Squadron_Units').length === t(n).list('Squadron_Units').length));
  // ratings: ours, and what is aboard ships as it was
  assert.deepEqual(
    squads.map(([n]) => [strategicPower(t(n)), strategicPower(t(droidType(n)))]),
    [
      [150, 150],
      [144, 252],
      [152, 152],
      [360, 264]
    ]
  );
  for (const [n] of squads) {
    assert.equal(t(n).str('Affiliation'), 'Neutral');
    assert.equal(t(n).num('Tech_Level'), 99);
  }
  assert.match(t('War_TF_Carrier_CIS').list('Starting_Spawned_Units_Tech_0').join(), /^Vulture_Droid_Squadron,2,Hyena_Droid_Squadron,1$/);
}
{
  // the captured worlds' ships: at a world the mod names, with the one yard the CIS has, and nowhere else
  tech(5);
  const wrong = [];
  for (const [ours, from] of cisCaptured()) {
    const type = t(ours),
      base = t(from),
      worlds = type.list('Required_Planets').map(n => n.toUpperCase()),
      at = g.planets.find(p => worlds.includes(p.name.toUpperCase()));
    assert.ok(at, `${ours}: one of its worlds is on the map`);
    const [here] = cisAt(at.name, [ours]),
      [away] = cisAt('Coruscant_GC', [ours]);
    if (here || away !== 'Requires another production planet') wrong.push(`${ours} at ${at.name}: ${here}; at Coruscant: ${away}`);
    if (!catalogue('CIS').some(c => c.type === type)) wrong.push(`${ours}: not in the AI's list`);
    assert.equal(type.str('Required_Special_Structures'), CIS_YARDS);
    for (const k of ['Tactical_Health', 'Shield_Points', 'Population_Value', 'Build_Cost_Credits', 'Tech_Level', 'AI_Combat_Power'])
      if (type.num(k, 0) !== base.num(k, 0)) wrong.push(`${ours}: ${k} ${type.num(k, 0)}, not ${base.num(k, 0)}`);
    assert.equal(isMega(type), false, ours);
  }
  assert.deepEqual(wrong, []);
  assert.ok(isInterdictor(t('Sith_Interdictor_CIS')), 'its first ship with a gravity well');
  // the ships with its own craft aboard
  assert.equal(t('Gladiator_Star_Destroyer_CIS').list('Starting_Spawned_Units_Tech_0').join(), 'Hyena_Droid_Squadron,1');
  assert.equal(t('Bothan_Assault_Cruiser_CIS').list('Reserve_Spawned_Units_Tech_0').join(), 'Vulture_Droid_Squadron,1');
  for (const [n, text] of [
    ['Gladiator_Star_Destroyer_CIS', '1 Hyena Squadron (+2)'],
    ['Bothan_Assault_Cruiser_CIS', '1 Vulture Squadron (+1)']
  ])
    assert.ok(
      t(n)
        .list('Encyclopedia_Text')
        .some(id => db.t(id) === text),
      text
    );
  // nobody else has anything new, and no dreadnought came with them
  for (const p of g.players.filter(x => x.faction !== 'CIS'))
    assert.deepEqual(
      catalogue(p.faction)
        .map(c => c.type.name)
        .filter(n => NEW.includes(n)),
      [],
      p.faction
    );
  assert.deepEqual(
    catalogue('CIS')
      .filter(c => isMega(c.type))
      .map(c => c.type.name),
    ['Subjugator_CIS']
  );
}
{
  const ct = war.game.ai.plans.autoContrast,
    role = n => hullRole(t(n), 'fighter', ct);
  assert.equal(role('Hyena_Droid_Squadron_CIS'), 'bomber');
  assert.equal(role('Vulture_Droid_Squadron_CIS'), 'interceptor');
}
{
  // a save of it loads, seat and all
  const again = await bootWar({ mod, restore: JSON.parse(saved) });
  assert.equal(again.galaxy.warSeats.dee.flagship, 'Providence_Destroyer_CIS');
  assert.equal(again.galaxy.players.find(p => p.faction === 'CIS').maxTech, 5);
  const { ai: ai2 } = again.game,
    list = () => ai2.sides.get('CIS').missions.list;
  assert.deepEqual(
    new Set(
      list()
        .map(m => m.kind)
        .filter(k => CIS_KINDS.includes(k))
    ),
    new Set(CIS_KINDS),
    'all four missions'
  );
  assert.equal(list().find(m => m.kind === 'army').who.cal, 50);
  assert.equal(ai2.chains.CIS.way, ai.chains.CIS.way);
  for (let i = 0; i < 30; i++) await again.step();
}
console.log('CIS checks passed');
process.exit(0);
