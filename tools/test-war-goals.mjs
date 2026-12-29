// Galactic War fork (GPL-3.0-or-later): the factions' goals by era and the shared era (public/js/game/war/ai/goals.js).
import assert from 'node:assert/strict';
import { setDiplomacy } from '../public/js/game/galacticrelation.js';
import {
  createEras,
  createGoals,
  CRUSADE_WORLDS,
  ERA_GOALS,
  HUTT_SPACE,
  ERA_RULES,
  GOAL_BONUS,
  LEAN_BONUS,
  URGENCY
} from '../public/js/game/war/ai/goals.js';

// a line of planets: Coruscant - Kuat - Fondor - Byss - The Maw - Far, plus a rich enemy world off Fondor
const { mayMiss } = await import('../public/js/game/war/ai/goals.js');
const { foughtBetween } = await import('../public/js/game/war/multiside.js');
const names = ['Coruscant_GC', 'Kuat_GC', 'Fondor_GC', 'Byss_GC', 'The_Maw_GC', 'Far_GC', 'Rich_GC'];
const lanes = [
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 4],
  [4, 5],
  [2, 6]
];
function galaxy() {
  const planets = names.map((name, index) => ({
    index,
    name,
    owner: 'Pirates',
    pos: [index * 10, 0, 0],
    orbitalStructures: [],
    statCreditValue: name === 'Rich_GC' ? 3000 : 100
  }));
  const links = planets.map(() => []);
  for (const [a, b] of lanes) {
    links[a].push({ to: b });
    links[b].push({ to: a });
  }
  return { planets, links, fleets: [] };
}
function ai(g) {
  return { g, time: 0, random: { seed: 1 }, chains: {}, goalEvents: [], player: () => ({ home: 0 }) };
}
const empire = { faction: 'Empire' };
const think = (a, run, dt = 10) => {
  a.time += dt;
  run({ side: empire });
};

{
  const g = galaxy(),
    a = ai(g),
    run = createGoals(a);
  g.planets[0].owner = 'Empire';
  think(a, run);
  assert.equal(a.goalStage(empire).id, 'secure-core', 'the Empire starts by securing its core');
  assert.equal(a.goalBonus(empire, 1), GOAL_BONUS, 'an open objective gets the full bonus');
  assert.equal(a.goalBonus(empire, 0), GOAL_BONUS / 2, 'a held objective next to an open one gets half');
  assert.equal(a.goalBonus(empire, 5), GOAL_BONUS / 4, 'two hops from the nearest open objective: a quarter');
  assert.ok(a.chains.EMPIRE.story > 0 && a.chains.EMPIRE.story < 1, 'part of the way');
  a.time += URGENCY.seconds;
  assert.equal(a.goalBonus(empire, 1), GOAL_BONUS * 2, 'the longer the era lasts, the stronger the pull');
  a.time += 1e6;
  assert.equal(a.goalBonus(empire, 1), GOAL_BONUS * URGENCY.most, 'up to a limit');
  // Coruscant, Kuat, Fondor and their neighbours held: the story goal is met, so its fleets start on the next era's
  for (const i of [1, 2, 3, 6]) g.planets[i].owner = 'Empire';
  think(a, run);
  assert.equal(a.chains.EMPIRE.story, 1);
  assert.equal(a.goalStage(empire).id, 'pacify');
  assert.equal(a.era.level, 1, 'but the era itself waits for the others');
}

{
  // the shared era: two of the three main factions through their checklists
  const who = ['Empire', 'RebelAlliance', 'CriminalUnderworld', 'CSA'];
  const g = galaxy();
  g.players = [...who, 'Pirates'].map(faction => ({ faction, tech: 1 }));
  who.forEach((f, i) => (g.planets[i].owner = f));
  const a = ai(g),
    raised = [],
    begun = [];
  a.time = 0;
  a.game = { warEraBegan: level => begun.push(level) };
  const eras = createEras(
    a,
    () => {},
    ERA_RULES,
    (game, f, level) => {
      raised.push(f);
      g.players.find(p => p.faction === f).tech = level;
    }
  );
  const goalNow = {
    id: 'named',
    label: 'Named worlds',
    also: [{ id: 'won', label: 'Win 2', need: 2, have: c => c.tally.won.EMPIRE || 0 }]
  };
  const states = Object.fromEntries(who.map(f => [f, {}]));
  const judge = (f, have, now = goalNow) => {
    eras.begin();
    eras.judge({ faction: f }, states[f], now, { have, need: 3 });
    return states[f].checks?.map(c => c.done);
  };
  assert.deepEqual(judge('RebelAlliance', 3), [false, false], 'held, but not for long enough yet');
  a.time = ERA_RULES.hold[1] / 2;
  judge('RebelAlliance', 2);
  a.time = ERA_RULES.hold[1];
  assert.deepEqual(judge('RebelAlliance', 3), [false, false], 'lost in between: the ten minutes start again');
  a.time = ERA_RULES.hold[1] * 2;
  assert.deepEqual(judge('RebelAlliance', 3), [true, false]);
  assert.deepEqual(judge('RebelAlliance', 0), [true, false], 'done stays done for the era');
  a.battleFought(['Empire', 'RebelAlliance'], 1);
  a.battleFought(['Empire', 'RebelAlliance'], 0);
  a.battleFought(['CSA', 'RebelAlliance'], 1);
  assert.deepEqual(judge('RebelAlliance', 0), [true, false], 'one win against the Empire');
  a.battleFought(['RebelAlliance', 'Empire'], 0);
  assert.deepEqual(judge('RebelAlliance', 0), [true, true]);
  assert.ok('REBELALLIANCE' in a.era.ready);
  assert.equal(a.era.level, 1, 'one main faction is not enough');
  judge('CSA', 3);
  assert.equal(states.CSA.checks, undefined, 'the minor factions have no say');
  // two lines of three are enough where the era says so
  const loose = { ...goalNow, steerOnly: true, enough: 1, also: [...goalNow.also, { id: 'x', label: 'X', need: 1, have: () => 1 }] };
  judge('Empire', 0, loose);
  assert.equal(a.era.level, 2, 'two of the three are');
  assert.deepEqual([...raised].sort(), [...who].sort(), 'every faction together, not the Pirates');
  assert.deepEqual(begun, [2]);
  assert.equal(g.warEra, 2);
  assert.deepEqual([a.era.ready, a.era.tally], [{}, {}], 'the new era counts afresh');
  // a battle of three sides: one battle won, but every main faction beaten in it counts against the goals that name it
  a.battleFought(['CSA', 'RebelAlliance'], 1);
  a.battleAlso([['CSA'], ['RebelAlliance'], ['Empire']], 'RebelAlliance', ['CSA', 'RebelAlliance']);
  assert.deepEqual(a.era.tally.REBELALLIANCE.won, { CSA: 1 });
  assert.deepEqual(a.era.tally.REBELALLIANCE.also, { EMPIRE: 1 });
  a.battleAlso([['CSA'], ['RebelAlliance']], 'RebelAlliance', ['CSA', 'RebelAlliance']);
  assert.deepEqual(a.era.tally.REBELALLIANCE.also, { EMPIRE: 1 }, 'two sides: nothing more to count');
  // a fought one a third team won: that team is heard as the winner, not the defender (multiside.js foughtBetween)
  {
    const r = {
        sides: ['CSA', 'RebelAlliance', 'Empire'],
        warWinner: 'Empire',
        warTeams: [['CSA'], ['RebelAlliance'], ['Empire']].map(factions => ({ factions }))
      },
      [between, won] = foughtBetween(r, 1);
    assert.deepEqual([between, won], [['Empire', 'RebelAlliance'], 0]);
    assert.deepEqual(foughtBetween({ ...r, warWinner: 'RebelAlliance' }, 1), [r.sides, 1]);
    assert.deepEqual(foughtBetween({ sides: ['CSA', 'Empire'] }, 0), [['CSA', 'Empire'], 0]);
    a.era.tally = {};
    a.battleFought(between, won);
    a.battleAlso(
      r.warTeams.map(t => t.factions),
      r.warWinner,
      between
    );
    assert.deepEqual([a.era.tally.EMPIRE.won, a.era.tally.EMPIRE.also], [{ REBELALLIANCE: 1 }, { CSA: 1 }]);
    assert.equal(a.era.tally.REBELALLIANCE, undefined, 'the beaten defender won nothing');
  }
  a.era.tally = {};
  assert.deepEqual(judge('RebelAlliance', 3), [false, false]);
  // a dead main faction isn't waited for
  g.planets[1].owner = g.planets[2].owner = 'Pirates';
  judge('Empire', 0, loose);
  assert.equal(a.era.level, 3, 'the only one left alive');
  a.era.level = 5;
  judge('Empire', 0, loose);
  assert.equal(a.era.level, 5, 'the last era stays');
  // decision 332: an era that goes on for long asks for a line less, and later another, never fewer than half
  const long = { ...goalNow, also: ['a', 'b', 'c'].map(id => ({ id, label: id, need: 1, have: () => (id === 'a' ? 1 : 0) })) };
  a.era = { level: 3, since: a.time, ready: {}, tally: {} };
  g.planets[1].owner = 'Empire';
  a.time += ERA_RULES.hold[3];
  const ready = () => 'EMPIRE' in a.era.ready;
  judge('Empire', 3, long);
  a.time = a.era.since + ERA_RULES.relief * 2 - 10;
  judge('Empire', 3, long);
  assert.ok(!ready(), 'two of four, with one to spare');
  assert.equal(mayMiss(states.Empire), 1, 'and the panel says so');
  a.time += 20;
  judge('Empire', 3, long);
  assert.equal(a.era.level, 4, 'two to spare');
  a.era = { level: 3, since: a.time - ERA_RULES.relief * 9, ready: {}, tally: {} };
  states.Empire = {};
  const none = { ...long, also: long.also.map(l => ({ ...l, have: () => 0 })) };
  judge('Empire', 3, none);
  a.time += ERA_RULES.hold[3];
  judge('Empire', 3, none);
  assert.equal(a.era.level, 3, 'one of four never is');
}

{
  // every faction has a story goal for each era
  for (const [f, list] of Object.entries(ERA_GOALS)) {
    const goals = list();
    assert.equal(goals.length, 5, f);
    if (goals.some(x => x.also))
      assert.ok(
        goals.slice(0, 4).every(x => x.also.length >= 2 && (!x.enough || x.enough <= x.also.length + (x.steerOnly ? 0 : 1))),
        f + ': a checklist for each era that ends'
      );
    assert.equal(new Set(goals.map(x => x.id)).size, 5, f + ': one id each (fixed lists are kept by id)');
  }
}

{
  // the Rebels have two capitals (decision 243): the engine's is Yavin, or Hoth once Yavin falls
  const rebels = { faction: 'RebelAlliance' },
    g = galaxy(),
    a = ai(g);
  Object.assign(g.planets[1], { name: 'Hoth_GC', owner: 'RebelAlliance' });
  Object.assign(g.planets[4], { name: 'Yavin_GC', owner: 'RebelAlliance' });
  g.players = [{ faction: 'RebelAlliance', home: 0, tech: 1 }];
  const run = createGoals(a);
  run({ side: rebels });
  assert.equal(g.players[0].home, 4);
  assert.deepEqual(a.chains.REBELALLIANCE.fixed['two-bases'].slice(0, 2).sort(), [1, 4]);
  g.planets[4].owner = 'Empire';
  run({ side: rebels });
  assert.equal(g.players[0].home, 1);
  // either one lost to the Empire meets its goal
  // a heavy yard counts for the faction whose kind it is (decision 275)
  const heavy = ERA_GOALS.CRIMINALUNDERWORLD()[2].also.find(x => x.id === 'yards'),
    yard = of => ({ orbitalStructures: [{ type: { name: 'GC_Shipyard2_X', list: () => [of], str: () => '' } }] }),
    holds = owned => heavy.have({ owned, side: { faction: 'CriminalUnderworld' } });
  assert.equal(holds([yard('CriminalUnderworld'), yard('Empire')]), 1);
  assert.equal(holds([yard('Empire')]), 0);
  const take = ERA_GOALS.EMPIRE()[3].also.find(x => x.id === 'rebel-base'),
    have = () => take.have({ g, side: { faction: 'Empire' } });
  assert.equal(have(), 1);
  g.planets[4].owner = 'CriminalUnderworld';
  assert.equal(have(), 0, 'lost to another faction');
  g.planets[1].destroyed = true;
  assert.equal(have(), 1, 'or destroyed');
  assert.deepEqual(take.aim(g), [1, 4]);
}

{
  // a minor faction: home, then the free worlds near it, a list fixed when it begins and kept by a save
  const csa = { faction: 'CSA' };
  const g = galaxy(),
    a = ai(g);
  a.player = () => ({ home: 2 });
  for (const p of g.planets) p.owner = 'Empire';
  g.planets[2].owner = 'CSA';
  g.planets[1].owner = 'Independents';
  g.planets[3].owner = 'Pirates';
  createGoals(a)({ side: csa });
  assert.equal(a.goalStage(csa).id, 'expand', 'home held: on to the worlds nearby');
  assert.deepEqual(a.chains.CSA.fixed.expand, [1, 3], 'the Independent and Pirate worlds within two hops');
  assert.equal(a.goalBonus(csa, 1), GOAL_BONUS, 'an expansion target');
  a.era.level = 2;
  g.planets[1].owner = 'CSA';
  const b = ai(g);
  b.player = a.player;
  b.chains = structuredClone(a.chains);
  b.era = structuredClone(a.era);
  createGoals(b)({ side: csa });
  assert.equal(b.era.level, 2, 'a restore keeps the era');
  assert.equal(b.chains.CSA.story, 1, 'half the fixed list meets the goal');
  assert.equal(a.lean(csa), a.lean({ faction: 'csa' }), 'leanings by faction key');
}

{
  // leanings: a fixed bonus on the planets a minor favours, and the tempers
  const g = galaxy();
  g.planets[6].name = 'MalachorV_GC';
  const a = ai(g);
  createGoals(a);
  assert.equal(a.goalBonus({ faction: 'SITH' }, 6), LEAN_BONUS, 'an ancient site of the Sith, with no goal field yet');
  assert.equal(a.goalBonus({ faction: 'CIS' }, 6), 0, 'a main faction has none (decision 470)');
  assert.equal(a.goalBonus({ faction: 'CSA' }, 6), LEAN_BONUS, 'the CSA favours a rich world (3,000 a cycle)');
  assert.equal(a.goalBonus({ faction: 'CSA' }, 4), 0, 'but not a poor one');
  g.planets[5].statCreditValue = 2000;
  assert.equal(a.goalBonus({ faction: 'CSA' }, 5), LEAN_BONUS, 'a rich world for the CSA');
  assert.ok(
    a.lean({ faction: 'Hapan' }).attackOdds > 0 && a.lean({ faction: 'Mandalorians' }).raider,
    'Hapans cautious, Mandalorians raiders'
  );
  assert.equal(a.lean({ faction: 'Empire' }), null, 'majors have no leaning');
}

{
  // decision 237: the Mandalorians take Hutt space, marching there past the front, then turn on everyone for good
  setDiplomacy(Object.fromEntries(['HAPAN', 'EMPIRE', 'REBELALLIANCE', 'CRIMINALUNDERWORLD'].map(f => ['MANDALORIANS|' + f, 1])));
  const mandos = { faction: 'Mandalorians' },
    list = ['Mandalore_GC', 'Gap_GC', 'Gap2_GC', ...HUTT_SPACE, 'Hapes_GC', 'Kuat_GC', 'Vjun_GC'],
    planets = list.map((name, index) => ({
      index,
      name,
      owner: index < 11 ? 'CriminalUnderworld' : ['Hapan', 'Empire', 'RebelAlliance'][index - 11],
      pos: [index, 0, 0],
      orbitalStructures: [],
      statCreditValue: 100
    })),
    links = planets.map((_, i) => [i - 1, i + 1].filter(j => planets[j] && i + j !== 21).map(to => ({ to }))),
    g = { planets, links, fleets: [] },
    a = ai(g);
  links[0].push({ to: 13 }), links[13].push({ to: 0 });
  links[0].push({ to: 11 }), links[11].push({ to: 0 });
  planets[0].owner = 'Mandalorians';
  a.era = { level: 3, since: 0, ready: {}, tally: {} };
  const run = createGoals(a);
  run({ side: mandos });
  assert.equal(a.goalStage(mandos).id, 'crusade-3');
  assert.equal(a.goalBonus(mandos, 1), GOAL_BONUS, 'the way there pulls as the objective does');
  assert.ok(a.goalBonus(mandos, 11) < 1, 'the Hapans next door wait');
  for (let i = 3; i < 3 + CRUSADE_WORLDS; i++) planets[i].owner = 'Mandalorians';
  run({ side: mandos });
  assert.ok(a.chains.MANDALORIANS.crusaded);
  assert.ok(a.goalBonus(mandos, 12) >= GOAL_BONUS, 'the Empire');
  assert.ok(a.goalBonus(mandos, 13) >= GOAL_BONUS && a.goalBonus(mandos, 1) >= GOAL_BONUS, 'the Rebels and the Underworld as well');
  planets[3].owner = 'CriminalUnderworld';
  const b = ai(g);
  b.chains = structuredClone(a.chains);
  b.era = a.era;
  createGoals(b)({ side: mandos });
  assert.ok(b.goalBonus(mandos, 12) >= GOAL_BONUS, 'for good, a world lost or a save later');
  // decision 239: not the Hapans, who are attacked only at very good odds
  planets[12].owner = 'Hapan';
  run({ side: mandos });
  assert.ok(a.goalBonus(mandos, 11) < GOAL_BONUS && a.goalBonus(mandos, 12) < GOAL_BONUS, 'the Hapans are left alone');
  assert.ok(a.temper(mandos, 'Hapan') > a.temper(mandos, 'Empire') + 0.3);
  setDiplomacy({});
}
{
  // decision 238: the Hapans while they border the Underworld, and when they no longer do
  const hapes = { faction: 'Hapan' },
    g = galaxy(),
    a = ai(g),
    owner = ['Hapan', 'CriminalUnderworld', 'CriminalUnderworld', 'Empire', 'RebelAlliance', 'Independents', 'Empire'];
  g.planets.forEach((p, i) => (p.owner = owner[i]));
  a.era = { level: 4, since: 0, ready: {}, tally: {} };
  const run = createGoals(a);
  run({ side: hapes });
  assert.equal(a.goalStage(hapes).id, 'feud-strike-weakest');
  assert.equal(a.goalBonus(hapes, 1), GOAL_BONUS);
  const calm = a.lean(hapes).attackOdds;
  assert.ok(a.temper(hapes, 'CriminalUnderworld') < 0, 'readier than most');
  assert.ok(a.temper(hapes, 'Empire') > calm && a.temper(hapes, 'RebelAlliance') > calm, 'slower against the other two');
  assert.equal(a.temper(hapes, 'Independents'), calm);
  g.planets[1].owner = 'Independents';
  run({ side: hapes });
  assert.equal(a.goalStage(hapes).id, 'strike-weakest');
  for (const f of ['CriminalUnderworld', 'Empire', 'RebelAlliance']) assert.equal(a.temper(hapes, f), calm, 'back to its caution');
  assert.equal(a.temper({ faction: 'Empire' }, 'Hapan'), 0);
}
{
  // decision 251: the Sith, the same way with the CSA, but no readier against them than anyone
  const sith = { faction: 'Sith' },
    g = galaxy(),
    a = ai(g),
    owner = ['Sith', 'CSA', 'CSA', 'Empire', 'RebelAlliance', 'Independents', 'Empire'];
  g.planets.forEach((p, i) => (p.owner = owner[i]));
  a.era = { level: 4, since: 0, ready: {}, tally: {} };
  const run = createGoals(a);
  run({ side: sith });
  assert.equal(a.goalStage(sith).id, 'feud-strike-weakest');
  assert.equal(a.goalBonus(sith, 1), GOAL_BONUS);
  assert.equal(a.temper(sith, 'CSA'), 0);
  assert.ok(a.temper(sith, 'RebelAlliance') > 0.1);
  g.planets[1].owner = 'Independents';
  run({ side: sith });
  assert.equal(a.goalStage(sith).id, 'strike-weakest');
  assert.equal(a.temper(sith, 'RebelAlliance'), 0);
}

console.log('PASS: war goals by era: steering, progress, the shared era, saves, Rebel base roll, minor factions and leanings');
