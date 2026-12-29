// Galactic War fork (GPL-3.0-or-later): the Malevolence returns (war/malevolence.js and war/ionwave.js, decision 451). Needs the game
// and Remake.
//
//   node tools/test-war-malevolence.mjs
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { bootWar, gamePath } from '../war/headless.mjs';

const mod = process.env.SWR_REMAKE || 'C:/Program Files (x86)/Steam/steamapps/workshop/content/32470/3372762649';
try {
  gamePath();
  if (!existsSync(mod)) throw 0;
} catch {
  console.log('skipped: no game install or no Remake at', mod);
  process.exit(0);
}
const war = await bootWar({ mod, seed: 7 }),
  { db } = await import('../public/js/gamedata.js'),
  M = await import('../public/js/game/war/malevolence.js'),
  { MALEVOLENCE, RAIDER_SHIP, malevolenceLost, malevolenceStep, malevolenceText, mayRaid } = M,
  { APART } = await import('../public/js/game/war/warevents.js'),
  { ionWave } = await import('../public/js/game/war/ionwave.js'),
  { capitalsOf } = await import('../public/js/game/war/alarm.js'),
  { captor } = await import('../public/js/game/war/capture.js'),
  { megaBlock, megaCensus } = await import('../public/js/game/war/megalimits.js'),
  { megaCount } = await import('../public/js/game/war/ai/megaships.js'),
  { aiTypeBlocked } = await import('../public/js/game/galacticproduction.js'),
  { createMissions, isEraMission, missionView, missionWords, noteFight } = await import('../public/js/game/war/ai/missions.js'),
  { heroRosters } = await import('../public/js/game/war/autoheroes.js'),
  { loggedSoFar } = await import('../public/js/game/war/omens.js'),
  { WAR_NOTICES } = await import('../public/js/game/war/notices.js'),
  { drawEventMarks, eventCountdowns } = await import('../public/js/game/war/wareventmap.js'),
  { packArgs, unpackArgs, warView } = await import('../public/js/game/war/seatwire.js'),
  { stampIds } = await import('../public/js/game/galaxy.js');

for (let i = 0; i < 2000 && !(war.game.ai.era && war.game.ai.fightTools && i > 20); i++) await war.step();
const { game, galaxy: g } = war,
  { ai } = game,
  key = x => String(x || '').toUpperCase(),
  news = [],
  look = (s = MALEVOLENCE.every) => {
    ai.time += s;
    g.time += s;
    if (ai.malevolence) ai.malevolence.next = 0;
    malevolenceStep(ai);
  },
  usable = p => !p.background && !p.warPlaceholder && !p.destroyed && !p.restricted,
  put = (owner, p, type = 'Star_Destroyer', n = 1) => {
    const f = { owner, planet: p, units: [], path: [], dest: -1, leg: null, pos: null, slot: 0 };
    for (let i = 0; i < n; i++) f.units.push({ type: db.type(type), owner });
    g.fleets.push(f);
    stampIds(g);
    return f;
  },
  away = f => void (g.fleets = g.fleets.filter(x => x !== f)),
  ship = () => {
    for (const f of g.fleets) for (const u of f.units) if (u.nid === ai.malevolence.nid && !u.dead) return { f, u };
    return null;
  },
  land = () => {
    for (const f of g.fleets)
      if (f.leg || f.path?.length)
        Object.assign(f, { planet: f.dest >= 0 ? f.dest : (f.path.at(-1) ?? f.leg.to), leg: null, path: [], dest: -1, pos: null });
    ai.invalidate();
  };
game.warMalevolence = (what, d) => news.push([what, structuredClone(d)]);
game.warMission = (what, m) => news.push(['mission-' + what, structuredClone(m)]);
game.warZones ||= { zones: new Map(), at: () => null };
for (const k of ['vong', 'crusade', 'katana', 'malevolence']) delete ai[k];
delete g.warRaider;
// (nobody fights here but whom the test sends)
g.fleets = [];
const cis = g.planets.filter(p => usable(p) && p.owner === 'CIS'),
  home = g.players.find(p => p.faction === 'CIS').home;
assert.ok(cis.length >= 5);

// ---- when: a CIS close to beaten, from era 2, away from the other events, and with its one place for a Subjugator free
look();
assert.equal(ai.malevolence.peak, cis.length);
for (const p of cis
  .slice(3)
  .concat(cis.slice(0, 3))
  .filter(p => p.index !== home)
  .slice(0, cis.length - 3))
  p.owner = 'Empire';
for (let i = 0; i < 40; i++) look(30);
assert.deepEqual(news, [], 'not in era 1');
ai.era.level = 2;
for (const other of [{ vong: { came: ai.time } }, { crusade: { due: ai.time, came: ai.time } }, { katana: { began: ai.time } }]) {
  const [k] = Object.keys(other);
  ai[k] = other[k];
  for (let i = 0; i < 20; i++) look(30);
  assert.deepEqual(news, [], 'not near ' + k);
  delete ai[k];
}
ai.katana = { began: 0, over: ai.time - APART + 100 };
look();
assert.deepEqual(news, []);
delete ai.katana;
const own = put('CIS', home, RAIDER_SHIP);
for (let i = 0; i < 20; i++) look(30);
assert.deepEqual(news, [], 'not while the CIS has a Subjugator');
away(own);
const siege = put('Empire', home),
  others = cis.filter(p => p.owner === 'CIS' && p.index !== home).map(p => put('Empire', p.index));
look();
assert.deepEqual(news, [], 'nor into a fight');
away(siege);
others.forEach(away);
look();
assert.deepEqual(
  news.map(n => n[0]),
  ['came']
);
const s = ai.malevolence;
assert.equal(ship().f.planet, home, 'at its capital');
assert.equal(ship().u.unitName, 'Malevolence');
assert.equal(ship().u.type.name, RAIDER_SHIP);

// ---- how it counts: the CIS's one Subjugator, and its flagship
const side = ai.sides.get('CIS'),
  type = db.type(RAIDER_SHIP);
assert.equal(megaCensus(g, 'CIS').places.Subjugator.held, 1);
assert.ok(megaBlock(megaCensus(g, 'CIS'), 'x', type), 'no second one');
g.players.find(p => p.faction === 'CIS').tech = 5;
assert.ok(aiTypeBlocked(g, 'CIS', type), 'the computer orders none');
assert.equal(megaCount(g, 'CIS', ai.index(side)).primary, 1, 'and she is its flagship');
{
  // its fleet is its own: the side's thinking leaves it alone
  const f = side.fleets.get(s.fleet);
  assert.equal(f.kind, 'raider');
  ai.think(side);
  assert.ok(side.fleets.get(s.fleet)?.members.has(s.nid) && f.task.kind === 'raider');
  assert.ok(![...side.fleets.values()].some(x => x !== f && x.members.has(s.nid)), 'in no other fleet');
  assert.equal(ship().f.planet, home);
}

// ---- its target: told two minutes ahead, and never a capital or a side's last world
const capitals = new Set(g.players.flatMap(p => [...capitalsOf(g, p.faction)]));
for (const p of g.planets) if (capitals.has(p.index)) assert.equal(mayRaid(ai, p.index), false, p.name);
{
  const last =
    g.planets.find(p => usable(p) && p.owner === 'Hapan' && !capitals.has(p.index)) ||
    g.planets.find(p => usable(p) && p.owner === 'Independents');
  const was = last.owner;
  last.owner = 'Hapan';
  const rest = g.planets.filter(p => p !== last && usable(p) && p.owner === 'Hapan');
  for (const p of rest) p.owner = 'Independents';
  assert.equal(mayRaid(ai, last.index), false, 'the last world of a side');
  for (const p of rest) p.owner = 'Hapan';
  assert.equal(mayRaid(ai, last.index), rest.length > 0);
  last.owner = was;
}
for (let i = 0; i < 60 && s.target === undefined; i++) look();
const aim = s.target;
assert.equal(news.at(-1)[0], 'target');
assert.equal(news.at(-1)[1].p, aim);
assert.ok(['Empire', 'RebelAlliance'].includes(g.planets[aim].owner), 'the two first: ' + g.planets[aim].owner);

// ---- what every page shows, whatever its side: from the host's view as from the war itself
const said = [],
  ctx = new Proxy({}, { get: (t, k) => t[k] ?? ((...a) => k === 'fillText' && said.push(a[0])), set: (t, k, v) => ((t[k] = v), true) }),
  page = own => ({
    galaxy: g,
    ai: own ? ai : { time: ai.time, malevolence: JSON.parse(JSON.stringify(warView(game).ai.malevolence)) ?? undefined },
    commander: { faction: 'CriminalUnderworld' },
    factionColor: () => [1, 0.5, 0]
  }),
  marks = (who, p) => ((said.length = 0), drawEventMarks(who, ctx, p, { x: 9, y: 9 }, 1, 1), said.slice());
for (const own of [true, false]) {
  assert.deepEqual(marks(page(own), aim), ['Malevolence 02:00']);
  assert.match(eventCountdowns(page(own))[0].text, /^Malevolence sets out for .+: 02:00$/);
}
assert.ok(!('who' in warView(game).ai.malevolence) && !('nid' in warView(game).ai.malevolence), 'only what is told');
assert.ok(WAR_NOTICES.includes('warMalevolence'));
for (const n of news.filter(n => !n[0].startsWith('mission'))) {
  assert.deepEqual(unpackArgs(g, JSON.parse(JSON.stringify(packArgs(g, n)))), n);
  assert.match(malevolenceText(g, ...n), /Malevolence/);
}

// ---- it goes there, and only then
look(MALEVOLENCE.warning - 4);
assert.equal(ship().f.leg || null, null, 'not before its time');
look(4);
assert.ok(ship().f.leg || ship().f.path.length, 'it is under way');
look();
assert.match(eventCountdowns(page(false))[0].text, /on its way/);
land();
look();
assert.equal(s.here, aim);
assert.deepEqual(marks(page(false), aim), ['Malevolence']);

// ---- it takes nothing, alone in an enemy's orbit as it is; with other ships of its side there the world can fall to those
g.planets[aim].station = null;
g.planets[aim].spaceLevel = 0;
g.planets[aim].lastSpaceConflict = g.time;
assert.equal(captor(g, aim), null);
const mates = put('CIS', aim);
assert.equal(captor(g, aim), 'CIS');
away(mates);

// ---- a battle there keeps it, and the next target is another world
const zone = game.warZones.at;
game.warZones.at = p => (p === aim ? {} : null);
for (let i = 0; i < 60; i++) look();
assert.equal(s.target, undefined, 'it stays until that is over');
game.warZones.at = zone;
for (let i = 0; i < 60 && s.target === undefined; i++) look();
assert.notEqual(s.target, undefined);
assert.notEqual(s.target, aim, 'never the same twice running');

// ---- saved in the middle, and back
{
  const kept = JSON.parse(JSON.stringify(ai.snapshot()));
  assert.deepEqual(kept.malevolence, JSON.parse(JSON.stringify(s)));
  assert.ok(kept.sides.find(x => x.faction === 'CIS').fleets.some(f => f.kind === 'raider' && f.members.includes(s.nid)));
  delete g.warRaider;
  // loaded as a save is, and looked at: it goes on where it was
  const sides = ai.sides;
  ai.restore(kept);
  assert.notEqual(ai.malevolence, s);
  look();
  assert.equal(ai.malevolence.over, undefined, 'still on after a load');
  assert.equal(ai.malevolence.target, s.target);
  assert.equal(ai.malevolence.goesAt, s.goesAt);
  assert.ok(ai.sides.get('CIS').fleets.get(s.fleet).members.has(s.nid));
  assert.equal(g.warRaider, s.nid, 'known again at the next look');
  look(MALEVOLENCE.warning);
  assert.ok(ship().f.leg || ship().f.path.length, 'and sets out when it said');
  // (the test goes on from before the save, at the world it was at)
  Object.assign(ship().f, { planet: s.here, leg: null, path: [], dest: -1, pos: null });
  delete ship().f.warRaid;
  ai.sides = sides;
  ai.malevolence = s;
  s.goesAt = ai.time + MALEVOLENCE.warning;
  ai.invalidate();
}

// ---- a battle's set-up has its name, by which the ion wave knows it (ionwave.js)
{
  const { battleSetupFor } = await import('../public/js/game/war/runningbattles.js'),
    planet = g.planets[s.here],
    foe = put(planet.owner, s.here, 'Star_Destroyer', 2),
    setup = JSON.stringify(battleSetupFor(game, { p: s.here, attacker: 'CIS', defender: planet.owner, players: [] }));
  assert.match(setup, new RegExp(`"nid":${s.nid},[^{}]*"unitName":"Malevolence"|"unitName":"Malevolence"[^{}]*"nid":${s.nid}\\b`));
  away(foe);
}

// ---- the mission of both sides: a part for who fights it, paid when it is destroyed
{
  const people = [
    ['e', 'Empire'],
    ['r', 'RebelAlliance'],
    ['r2', 'RebelAlliance'],
    ['c', 'CriminalUnderworld']
  ].map(([id, faction]) => ({
    faction,
    name: id.toUpperCase(),
    state: { id, faction, flagship: 'x', nids: [], xp: 0 },
    fleet: () => null,
    player: () => null
  }));
  const had = [game.seats, game.commander, g.warSeats];
  game.commander = null;
  game.seats = new Map(people.map(c => [c.state.id, c]));
  g.warSeats = people.map(c => c.state);
  const think = createMissions(ai),
    all = () => ['EMPIRE', 'REBELALLIANCE', 'CRIMINALUNDERWORLD'].forEach(k => think({ side: ai.sides.get(k) })),
    mine = c => missionView(ai, c)?.find(m => m.kind === 'raider');
  news.length = 0;
  all();
  assert.deepEqual(
    news.filter(n => n[0] === 'mission-new' && n[1].kind === 'raider').map(n => key(n[1].faction)),
    ['EMPIRE', 'REBELALLIANCE']
  );
  assert.ok(mine(people[0]) && mine(people[1]) && !mine(people[3]), 'the Consortium has none');
  assert.equal(mine(people[0]).part, 0);
  assert.ok(!('who' in mine(people[0])));
  assert.equal(isEraMission(mine(people[0])), false);
  assert.match(missionWords(g, mine(people[0])).title, /Malevolence/);
  // the Empire's fights it and loses; a Rebel fights the CIS elsewhere, which is no part in it
  noteFight(g, people[0].state, s.here, false, ['CIS']);
  noteFight(
    g,
    people[2].state,
    g.planets.findIndex(p => usable(p) && p.index !== s.here && !s.trail.some(t => t.p === p.index)),
    true,
    ['CIS']
  );
  noteFight(g, people[3].state, s.here, true, ['CIS']);
  look();
  all();
  assert.deepEqual(s.who, { e: 1 });
  assert.equal(mine(people[0]).part, 1);
  // a Rebel destroys it
  const { f, u } = ship(),
    at = g.planets[f.planet];
  u.dead = true;
  g.fleets = g.fleets.filter(x => x !== f);
  noteFight(g, people[1].state, at.index, true, ['CIS']);
  malevolenceLost(ai, { record: { nid: -5 }, planet: at }, 'RebelAlliance');
  assert.equal(s.over, undefined, 'another ship');
  ai.heroLost(RAIDER_SHIP, 'RebelAlliance', { record: u, planet: at, owner: 'CIS' });
  assert.equal(s.why, 'lost');
  assert.deepEqual(news.at(-1), ['lost', { p: at.index, by: 'RebelAlliance' }]);
  assert.match(malevolenceText(g, ...news.at(-1)), /destroyed at .+Rebel/);
  all();
  const done = news.filter(n => n[0] === 'mission-done');
  assert.deepEqual(
    done.map(n => [key(n[1].faction), n[1].names]),
    [
      ['EMPIRE', ['E']],
      ['REBELALLIANCE', ['R']]
    ]
  );
  assert.equal(people[0].state.xp, MALEVOLENCE.xp);
  assert.equal(people[1].state.xp, MALEVOLENCE.xp);
  assert.equal(people[2].state.xp, 0, 'who had no part gets nothing');
  assert.equal(people[3].state.xp, 0);
  all();
  assert.equal(people[0].state.xp, MALEVOLENCE.xp, 'once');
  assert.ok(!mine(people[0]));
  [game.seats, game.commander, g.warSeats] = had;
}
assert.equal(warView(game).ai.malevolence, null);
assert.equal(g.warRaider, undefined);
assert.ok(!side.fleets.has(s.fleet));
assert.equal(megaCensus(g, 'CIS').places.Subjugator, undefined, 'the CIS has its place back');
assert.ok(!aiTypeBlocked(g, 'CIS', type), 'and may build one');
news.length = 0;
for (let i = 0; i < 200; i++) look(60);
assert.deepEqual(news, [], 'never a second time in a war');

// ---- nobody stops it: it leaves after twenty minutes, not out of a battle, also from a side with no world left
/** A new one, at the CIS capital. */
function again() {
  ai.malevolence = { next: 0, peak: 8, low: 0 };
  ai.invalidate();
  look();
  assert.equal(ai.malevolence.began, ai.time);
  return ai.malevolence;
}
{
  const m = again();
  news.length = 0;
  for (const p of cis) p.owner = 'Empire';
  const capitalsHit = [];
  while (ai.time - m.began < MALEVOLENCE.lasts - 10) {
    look(5);
    if (ship().f.leg || ship().f.path.length) land();
    if (m.target !== undefined && capitals.has(m.target)) capitalsHit.push(m.target);
  }
  assert.equal(m.over, undefined, 'not before');
  assert.deepEqual(capitalsHit, []);
  const targets = news.filter(n => n[0] === 'target').map(n => n[1].p);
  assert.ok(targets.length >= 4, 'raids: ' + targets.length);
  targets.forEach((p, i) => assert.notEqual(p, targets[i - 1]));
  game.warZones.at = p => (p === m.here ? {} : null);
  look(60);
  assert.equal(m.over, undefined, 'a battle first');
  game.warZones.at = zone;
  look();
  assert.equal(m.why, 'left');
  assert.equal(ship(), null, 'and it is gone');
  cis.find(p => p.index !== home).owner = 'CIS';
  g.planets[home].owner = 'CIS';
}

// ---- the computer's hunters: one fleet each, at fair odds, and home when it is over
{
  const m = again(),
    emp = ai.sides.get('EMPIRE'),
    kept = emp.fleets,
    sides = ai.sides,
    base = g.links[home].map(l => g.planets[l.to]).find(p => usable(p) && !capitals.has(p.index)),
    was = base.owner,
    make = (id, n) => {
      const f = put('Empire', base.index, 'Star_Destroyer', n),
        cap = f.units.reduce((t, u) => t + u.type.num('Population_Value', 0), 0);
      emp.fleets.set(id, { id, kind: 'main', cap, home: base.index, members: new Set(f.units.map(u => u.nid)), task: null });
      return emp.fleets.get(id);
    };
  base.owner = 'Empire';
  emp.fleets = new Map();
  ai.sides = new Map([
    ['CIS', side],
    ['EMPIRE', emp]
  ]);
  delete emp.cooldown;
  // (it lies at a world of the Empire's, not at its own capital: that one is stormed by the usual rules)
  const post = g.links[base.index].map(l => g.planets[l.to]).find(p => usable(p) && !capitals.has(p.index) && p.index !== base.index);
  post.owner = 'Pirates';
  ship().f.planet = post.index;
  delete m.target;
  m.stays = ai.time;
  const weak = make(9201, 2);
  m.thought = 0;
  look();
  assert.equal(weak.task, null, 'two ships don’t go for it');
  const strong = make(9202, 60),
    third = make(9203, 60);
  m.thought = 0;
  look();
  assert.deepEqual(
    [weak, strong, third].map(f => f.task?.kind),
    [undefined, 'stalk', undefined]
  );
  assert.equal(strong.task.target, post.index);
  land();
  away(ship().f);
  look();
  assert.equal(m.why, 'gone', 'lost without a word: over all the same');
  for (let i = 0; i < 5 && strong.task; i++) look(MALEVOLENCE.think), land();
  assert.equal(strong.task, null);
  assert.deepEqual([...ai.locate(strong, ai.index(emp)).keys()], [base.index], 'home again');
  ai.sides = sides;
  emp.fleets = kept;
  base.owner = was;
}

// ---- the ion wave: all of the enemy's shields and nobody else's, for this ship alone; and its share in a battle not fought
{
  const units = [
      { player: { id: 0, team: 1 }, shield: 5 },
      { player: { id: 1, team: 2 }, shield: 900 },
      { player: { id: 2, team: 2 }, shield: 0, dead: true },
      { player: { id: 1, team: 2 }, shield: 70, hyper: true }
    ],
    due = [],
    w = { units, delayed: (seconds, x, y, z, fn) => due.push([seconds, fn]) },
    who = { x: 0, y: 0, z: 0, player: { id: 0, team: 1 }, type };
  ionWave(w, { ...who, unitName: null }, 10);
  assert.equal(due.length, 0, 'any other Subjugator keeps the mod’s own');
  ionWave(w, { ...who, unitName: 'Malevolence' }, 10);
  assert.equal(due[0][0], 10);
  due[0][1]();
  assert.deepEqual(
    units.map(u => u.shield),
    [5, 0, 0, 70]
  );
  const roster = () => [[{ type, power: 100, record: { nid: 7 } }], [{ type, power: 100, record: { nid: 8 } }]],
    [a, b] = [roster(), roster()];
  heroRosters(a, 7);
  assert.ok(a[0][0].warDrain > 1 && a[1][0].warDrain === undefined);
  heroRosters(b, undefined);
  assert.equal(b[0][0].warDrain, undefined);
}

// ---- the mission log, for who joins later
assert.deepEqual(loggedSoFar({ malevolence: { peak: 8 } }), {});
assert.deepEqual(loggedSoFar({ malevolence: { began: 1 } }), { WAR_MALEVOLENCE: { what: 'malevolence', done: false } });
assert.equal(loggedSoFar({ malevolence: { began: 1, over: 2, why: 'left' } }).WAR_MALEVOLENCE.done, true);
console.log('PASS: the Malevolence: when, where next, what it may not strike, one mission for two sides, and gone after twenty minutes');
process.exit(0);
