// Galactic War fork (GPL-3.0-or-later): winning the war and the New Republic (war/warend.js), superlasers and leaders.
import assert from 'node:assert/strict';
import { tendDarkEmpire } from '../public/js/game/war/darkempire.js';
import { leadRogues, nameRebels, tendWarEnd, warWinner } from '../public/js/game/war/warend.js';
import { isLeaderShip } from '../public/js/game/war/heroshipdata.js';

const names = ['Coruscant_GC', 'Alderaan_GC', 'Naboo_GC', 'Yavin_GC'];
const planets = Array.from({ length: 21 }, (_, index) => ({ index, name: names[index] || `P${index}`, owner: 'Empire' }));
planets[20].warPlaceholder = true;
planets[20].owner = 'Neutral';
planets[3].owner = 'RebelAlliance';
const g = { planets, players: [{ faction: 'RebelAlliance', home: 3 }] };

assert.deepEqual(warWinner(g), { faction: 'Empire', held: 19, all: 20 }, '19 of 20 is 95%; placeholders not counted');
planets[4].owner = 'Pirates';
assert.equal(warWinner(g), null, 'pirate worlds count against it');
planets[4].destroyed = true;
planets[5].owner = 'Independents';
assert.equal(warWinner(g), null);
assert.equal(
  warWinner({ planets: planets.map(p => ({ ...p, destroyed: false, owner: 'Independents' })) }),
  null,
  'the independents win nothing'
);

const said = [],
  ai = { g, time: 100, game: { warRepublic: () => said.push('republic'), warWon: w => said.push(w.faction) } },
  tend = () => tendWarEnd(ai, { rename: on => said.push('name ' + on), promote: () => said.push('lusankya') });
tend();
assert.deepEqual(said, []);
planets[0].owner = 'RebelAlliance';
tend();
assert.deepEqual(said, ['name true', 'republic']);
assert.equal(g.players[0].home, 3, 'neither world held: the capital stays');
planets[2].owner = 'RebelAlliance';
tend();
assert.equal(g.players[0].home, 2, 'Naboo');
planets[1].owner = 'RebelAlliance';
tend();
assert.equal(g.players[0].home, 1, 'Alderaan takes over');
planets[1].destroyed = true;
planets[0].owner = 'Empire';
tend();
assert.equal(g.players[0].home, 2, 'back to Naboo once Alderaan is gone; they stay the New Republic without Coruscant');
for (const p of planets) if (!p.warPlaceholder) p.owner = 'Empire';
tend();
tend();
assert.deepEqual(said, ['name true', 'republic', 'Empire'], 'each said once');
assert.equal(ai.ending.won.at, 100);

// decision 372: a war with an end goes to whoever holds the most worlds then, with the table of all
{
  const timed = {
      planets: [...'AAABBC'].map((x, i) => ({ index: i, name: 'p' + i, owner: { A: 'Empire', B: 'RebelAlliance', C: 'Pirates' }[x] })),
      players: []
    },
    told = [],
    late = { g: timed, time: 50, ending: { endsAt: 60 }, game: { warWon: w => told.push(w), warRepublic() {} } };
  tendWarEnd(late, { rename() {}, promote() {} });
  assert.equal(told.length, 0, 'not before its time');
  late.time = 61;
  tendWarEnd(late, { rename() {}, promote() {} });
  tendWarEnd(late, { rename() {}, promote() {} });
  assert.equal(told.length, 1);
  assert.deepEqual([told[0].faction, told[0].held, told[0].all, told[0].tied], ['Empire', 3, 6, false]);
  assert.deepEqual(
    told[0].table,
    [
      ['Empire', 3],
      ['RebelAlliance', 2]
    ],
    'nobody is not in it'
  );
}

const data = { text: new Map([['TEXT_R', 'Rebel Alliance']]), faction: () => ({ str: () => 'TEXT_R' }) };
nameRebels(false, data);
assert.equal(data.text.get('TEXT_R'), 'Rebel Alliance');
nameRebels(true, data);
nameRebels(true, data);
assert.equal(data.text.get('TEXT_R'), 'New Republic');
nameRebels(false, data);
assert.equal(data.text.get('TEXT_R'), 'Rebel Alliance', 'a new war on the same page starts with the Alliance');
// Tycho Celchu takes over Rogue Squadron from Wedge Antilles, and hands it back in a new war (decision 194)
const rogue = { props: new Map([['icon_name', ['wedge.tga']]]) },
  rogues = { ...data, type: n => (n === 'Rogue_1' ? rogue : null) };
leadRogues(true, rogues);
leadRogues(true, rogues);
assert.match(rogue.props.get('text_id')[0], /Tycho/);
assert.notEqual(rogue.props.get('icon_name')[0], 'wedge.tga');
leadRogues(false, rogues);
assert.deepEqual([...rogue.props], [['icon_name', ['wedge.tga']]]);

assert.ok(isLeaderShip('War_Tyber_Zann_Eclipse') && isLeaderShip('War_Palpatine_Assertor') && isLeaderShip('War_Mon_Mothma_MC80'));
assert.ok(!isLeaderShip('Star_Destroyer') && !isLeaderShip('War_Tarkin_Star_Destroyer_II'));
// the Lusankya: once the Rebels are the New Republic, from era 4 (decision 194)
{
  const calls = [],
    g = { planets: [{ name: 'Coruscant_GC', index: 0, owner: 'RebelAlliance' }], players: [{ faction: 'RebelAlliance' }], fleets: [] },
    war = { g, time: 5, era: { level: 3 }, ending: { won: { faction: 'RebelAlliance' } } },
    look = () => tendWarEnd(war, { rename: () => calls.push('republic'), promote: () => calls.push('lusankya') });
  look();
  look();
  assert.deepEqual(calls, ['republic'], 'too early for the Lusankya');
  war.era.level = 4;
  g.planets[0].owner = 'Empire';
  look();
  look();
  assert.deepEqual(calls, ['republic', 'lusankya'], 'once, whoever holds Coruscant by then');
  assert.equal(war.ending.lusankya, 5);
}

// the Dark Empire: the second Death Star built and lost (decision 195)
{
  const star = { type: { name: 'Death_Star_II' } },
    player = { faction: 'Empire', home: 0, builtCounts: {} },
    g = {
      planets: [
        { name: 'Coruscant_GC', index: 0, owner: 'Empire' },
        { name: 'Byss_GC', index: 1, owner: 'RebelAlliance' }
      ],
      players: [player],
      fleets: []
    },
    war = { g, time: 9 },
    look = () => tendDarkEmpire(war, { rename: () => {} });
  look();
  assert.equal(war.ending.dark, undefined, 'never built');
  player.builtCounts.Death_Star_II = 1;
  g.fleets.push({ owner: 'Empire', units: [star] });
  look();
  assert.equal(war.ending.dark, undefined, 'still there');
  star.dead = true;
  look();
  assert.equal(war.ending.dark, 9);
  assert.equal(player.home, 0, 'the capital stays while Byss is not theirs');
  g.planets[1].owner = 'Empire';
  look();
  assert.equal(player.home, 1);
}
console.log('PASS: war end: 95% wins once, the New Republic and its capital, leaders safe from superlasers');
