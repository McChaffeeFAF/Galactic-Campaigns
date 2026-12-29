// Galactic War fork (GPL-3.0-or-later): the alarm for a side's capital and for its Death Star's shipyard (war/alarm.js and notices.js
// warAlarm, DESIGN.md §6 decisions 347 and 348), with stand-ins for the war.
//
//   node tools/test-war-alarm.mjs
import assert from 'node:assert/strict';
import { db } from '../public/js/gamedata.js';
import { ALARM_EVERY, capitalsOf, tendAlarms } from '../public/js/game/war/alarm.js';
import { installWarNotices, WAR_NOTICES } from '../public/js/game/war/notices.js';

const type = name => ({
  name,
  bool: () => false,
  str: () => '',
  num: () => 0,
  list: () => [],
  sub: () => [],
  tuples: () => [],
  behaviors: () => new Set(),
  categories: () => new Set()
});
// the CIS is at war with the Empire
for (const [n, foe] of [
  ['CIS', 'Empire'],
  ['Empire', 'CIS']
])
  db.factions.set(n.toUpperCase(), { ...type(n), list: tag => (tag === 'Enemies' ? [foe] : []) });
const planet = (name, owner, index) => ({ name, owner, index, production: { space: [], ground: [] }, type: { str: () => '' } });
const planets = [
  planet('Coruscant_GC', 'Empire', 0),
  planet('Byss_GC', 'Empire', 1),
  planet('Yavin_GC', 'RebelAlliance', 2),
  planet('Hoth_GC', 'RebelAlliance', 3),
  planet('Ryloth_GC', 'CriminalUnderworld', 4)
];
const g = {
  time: 0,
  planets,
  fleets: [],
  players: [
    { faction: 'Empire', home: 0 },
    { faction: 'RebelAlliance', home: 2 },
    { faction: 'CriminalUnderworld', home: 4 }
  ]
};
assert.deepEqual([...capitalsOf(g, 'RebelAlliance')], [2, 3], 'both bases');
assert.deepEqual([...capitalsOf(g, 'Empire')], [0]);

const zones = new Map(),
  told = [];
const ai = {
  g,
  time: 0,
  game: { warZones: { at: p => zones.get(p) || null }, warAlarm: (what, p, d) => told.push([what, p.name, d]) }
};
const step = (t = 2) => {
  told.length = 0;
  g.time = ai.time += t;
  tendAlarms(ai);
  return told.map(x => x[0] + ' ' + x[1]);
};
assert.deepEqual(step(), [], 'nothing to tell at the start');

// attacked, once, and it holds
zones.set(0, { attacker: 'CIS', defender: 'Empire', since: g.time, until: g.time + 182 });
assert.deepEqual(step(), ['attack Coruscant_GC']);
assert.equal(told[0][2].by, 'CIS');
assert.equal(told[0][2].seconds, 180);
assert.equal(told[0][2].faction, 'Empire');
assert.deepEqual(step(), [], 'once a battle');
zones.clear();
assert.deepEqual(step(), ['safe Coruscant_GC']);
zones.set(0, { attacker: 'CIS', defender: 'Empire', since: g.time, until: g.time + 180 });
assert.deepEqual(step(), [], 'not again so soon');
// one that comes too soon is told of when its time is up, if it still goes on
zones.set(0, { attacker: 'CIS', defender: 'Empire', since: g.time, until: g.time + 500 });
assert.deepEqual(step(), []);
assert.deepEqual(step(ALARM_EVERY), ['attack Coruscant_GC']);
zones.clear();
assert.deepEqual(step(), ['safe Coruscant_GC']);
step(ALARM_EVERY);
zones.set(0, { attacker: 'CIS', defender: 'Empire', since: g.time, until: g.time + 180, running: true });
assert.deepEqual(step(), ['attack Coruscant_GC']);
assert.equal(told[0][2].seconds, 0, 'being fought already');
// falls, and is taken back: the battle is over a moment before the world is taken, and nobody says it held
zones.clear();
g.fleets.push({ owner: 'CIS', planet: 0, units: [{ type: type('Lucrehulk') }] });
assert.deepEqual(step(), []);
g.fleets.length = 0;
planets[0].owner = 'CIS';
assert.deepEqual(step(), ['lost Coruscant_GC']);
assert.deepEqual(step(), []);
planets[0].owner = 'Empire';
assert.deepEqual(step(), ['back Coruscant_GC']);
assert.equal(told[0][2].first, false);
// a capital that was never theirs, as far as this war knows (Mustafar in a war from before it was the CIS's)
planets.push(planet('Mustafar_GC', 'Pirates', 5));
g.players.push({ faction: 'CIS', home: -1 });
assert.deepEqual(step(), []);
planets[5].owner = 'CIS';
assert.deepEqual(step(), ['back Mustafar_GC']);
assert.equal(told[0][2].first, true);

// other worlds have no alarm, until a Death Star is built there
zones.set(1, { attacker: 'RebelAlliance', defender: 'Empire', since: g.time, until: g.time + 180 });
assert.deepEqual(step(), []);
zones.clear();
const star = { type: { name: 'Death_Star' }, owner: 'Empire', left: 900, total: 900 };
planets[1].production.space.push(star);
assert.deepEqual(step(), ['star Byss_GC']);
assert.equal(told[0][2].seconds, 900);
assert.deepEqual(step(), []);
zones.set(1, { attacker: 'RebelAlliance', defender: 'Empire', since: g.time, until: g.time + 180 });
assert.deepEqual(step(), ['attack Byss_GC']);
assert.ok(told[0][2].star && !told[0][2].capital);
zones.clear();
assert.deepEqual(step(), ['safe Byss_GC']);
planets[1].production.space = [];
g.fleets.push({ owner: 'Empire', planet: 1, units: [{ type: type('Death_Star') }] });
assert.deepEqual(step(), ['built Byss_GC']);
// one lost with its world
planets[1].production.space.push({ ...star, type: { name: 'Death_Star_II' } });
step();
planets[1].production.space = [];
planets[1].owner = 'RebelAlliance';
assert.deepEqual(step(), ['lost Byss_GC']);
assert.ok(told[0][2].star);
assert.deepEqual(step(), []);

// a loaded war's Death Star was begun before
planets[1].owner = 'Empire';
planets[1].production.space.push(star);
delete ai.alarms;
assert.deepEqual(step(), []);
planets[1].production.space = [];
g.fleets = [{ owner: 'Empire', planet: 1, units: [{ type: type('Death_Star') }] }]; // another, as the first was lost meanwhile
assert.deepEqual(step(), ['built Byss_GC']);

// ---- the words, for that side alone, and on the page of the battle the player is in ---------------------------------------------
assert.ok(WAR_NOTICES.includes('warAlarm'), 'a hosted war sends it');
class Page {
  constructor(me, more = {}) {
    Object.assign(this, { me, commander: {}, galaxy: {}, lines: [], ...more });
  }
  showScreenText(s) {
    this.lines.push(s);
  }
}
installWarNotices(Page);
const said = (page, ...a) => (page.warAlarm(...a), page.lines.at(-1)?.text);
const attack = ['attack', planets[0], { faction: 'EMPIRE', by: 'CIS', capital: true, star: false, seconds: 95 }];
assert.match(said(new Page('Empire'), ...attack), /^Coruscant_GC, your capital, is under attack \(CIS\)! .*1:35\. Defend it\.$/);
assert.equal(said(new Page('RebelAlliance'), ...attack), undefined, 'enemies are not told');
for (const side of ['RebelAlliance', 'Empire'])
  assert.match(said(new Page(side, { galaxy: { observer: true } }), ...attack), /the EMPIRE's capital/, 'who watches is, as no side');
const back = first => said(new Page('CIS'), 'back', planets[5], { faction: 'CIS', capital: true, first });
assert.equal(back(true), 'Mustafar_GC is yours, a capital of your side.');
assert.equal(back(false), 'Mustafar_GC is yours again.');
const battle = new Page('Empire'),
  inBattle = new Page('Empire', { warLink: { battle: { current: { frame: { contentWindow: { game: battle } } } } } });
said(inBattle, ...attack);
assert.equal(battle.lines.length, 1, 'read in a battle too');
const about = { faction: 'Empire', capital: false, star: true };
assert.equal(
  said(new Page('Empire'), 'star', planets[1], { ...about, seconds: 900 }),
  'Your side has begun a Death Star at Byss_GC. It is ready in 15:00. Defend Byss_GC until then.'
);
assert.match(
  said(new Page('Empire'), 'lost', planets[1], { ...about, by: 'RebelAlliance' }),
  /has fallen .*Your Death Star is lost with it\.$/
);
for (const what of ['safe', 'back', 'built']) assert.ok(said(new Page('Empire'), what, planets[1], about));
console.log('PASS: war alarm: capitals and Death Star shipyards, attacked, held, lost and back, told to their own side, in battles too');
