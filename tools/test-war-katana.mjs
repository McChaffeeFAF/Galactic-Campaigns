// Galactic War fork (GPL-3.0-or-later): the Katana Fleet (war/katana.js, decision 450) and how the war's events keep apart
// (war/warevents.js). Needs the game and Remake.
//
//   node tools/test-war-katana.mjs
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
  { KATANA, KATANA_HULLS, grant, holder, katanaStep, katanaText, katanaView } = await import('../public/js/game/war/katana.js'),
  { APART, eventsClear, eventsHold } = await import('../public/js/game/war/warevents.js'),
  { crusadeStep } = await import('../public/js/game/war/crusade.js'),
  { vongStep } = await import('../public/js/game/war/vong.js'),
  { capitalsOf } = await import('../public/js/game/war/alarm.js'),
  { loggedSoFar, warLogged } = await import('../public/js/game/war/omens.js'),
  { drawEventMarks, eventCountdowns } = await import('../public/js/game/war/wareventmap.js'),
  { drawClaimMark, zoneCountdowns } = await import('../public/js/game/war/sandboxzones.js'),
  { packArgs, unpackArgs, warView } = await import('../public/js/game/war/seatwire.js'),
  { stampIds } = await import('../public/js/game/galaxy.js');

for (let i = 0; i < 2000 && !(war.game.ai.era && war.game.ai.fightTools && i > 20); i++) await war.step();
const { game, galaxy: g } = war,
  { ai } = game,
  news = [],
  key = x => String(x || '').toUpperCase(),
  look = (s = KATANA.every) => {
    ai.time += s;
    g.time += s; // (the powers at each world are counted once a second)
    if (ai.katana) ai.katana.next = 0;
    katanaStep(ai);
  },
  ships = (owner, p, type) =>
    g.fleets.filter(f => f.planet === p && f.owner === owner).flatMap(f => f.units.filter(u => u.type.name === type)),
  put = (owner, p, type = 'Star_Destroyer', n = 1) => {
    const f = { owner, planet: p, units: [], path: [], dest: -1, leg: null, pos: null, slot: 0 };
    for (let i = 0; i < n; i++) f.units.push({ type: db.type(type), owner });
    g.fleets.push(f);
    stampIds(g);
    return f;
  },
  away = f => void (g.fleets = g.fleets.filter(x => x !== f));
game.warKatana = (what, d) => news.push([what, structuredClone(d)]);
game.warZones ||= { zones: new Map(), at: () => null };
delete ai.vong;
delete ai.crusade;
delete ai.katana;

// ---- the events keep apart, each pair both ways
const T = (ai.time += 5000);
for (const [state, blocks, holds] of [
  [{ vong: { due: T + 60 } }, true],
  [{ vong: { came: T - APART + 1 } }, true],
  [{ vong: { came: T - APART } }, false],
  [{ vong: { rolled: 3 } }, false],
  [{ crusade: { due: T + 60 } }, true],
  [{ crusade: { due: T - 9000, came: T - 8900 } }, true],
  [{ crusade: { due: T - 9000, came: T - 8900, over: T - APART + 1 } }, true],
  [{ crusade: { due: T - 9000, came: T - 8900, over: T - APART } }, false],
  [{ malevolence: { began: T - 5 } }, true, true],
  [{ malevolence: { began: T - 5000, over: T - 5 } }, true, true],
  [{ malevolence: { began: T - 5000, over: T - APART } }, false, false]
]) {
  const a = { time: T, ...state };
  assert.equal(eventsClear(a, 'katana'), !blocks, JSON.stringify(state));
  assert.equal(eventsHold(a), !!holds, JSON.stringify(state));
}
for (const [k, clear] of [
  [{ began: T - 5 }, false],
  [{ next: 0, since: 4 }, true],
  [{ began: T - 5000, over: T - 5 }, false],
  [{ began: T - 5000, over: T - APART }, true]
]) {
  assert.equal(eventsClear({ time: T, katana: k }, 'malevolence'), clear, JSON.stringify(k));
  assert.equal(eventsHold({ time: T, katana: k }), !clear);
}
{
  // the Vong's dice wait for it, and go on when it is long over
  const level = ai.era.level;
  ai.era.level = 5;
  ai.katana = { began: ai.time };
  for (let i = 0; i < 400; i++) (ai.time += 60), vongStep(ai);
  assert.ok(ai.vong?.due === undefined && ai.vong?.came === undefined, 'no Vong while the fleet is about');
  ai.katana.over = ai.time - APART;
  for (let i = 0; i < 2000 && ai.vong?.due === undefined; i++) (ai.time += 60), vongStep(ai);
  assert.notEqual(ai.vong.due, undefined, 'and later they may');
  ai.era.level = level;
  delete ai.vong;
  delete ai.katana;
}

assert.ok((await import('../public/js/game/war/notices.js')).WAR_NOTICES.includes('warKatana'), 'the host tells every page (warseats.mjs)');

// ---- when: from era 2, after a wait, and not near another event
for (let i = 0; i < 200; i++) look(30);
assert.deepEqual(news, [], 'not in era 1');
ai.era.level = 2;
ai.crusade = { due: ai.time, came: ai.time, over: ai.time };
for (let i = 0; i < 30; i++) look(30);
assert.deepEqual(news, [], 'not right after the Crusade');
delete ai.crusade;
let start = ai.time;
for (let i = 0; i < 400 && !news.length; i++) look(10);
assert.equal(news.length, 1, 'the first clue');
assert.ok(ai.time - start >= KATANA.wait[0] && ai.time - start <= KATANA.wait[1] + 40, 'after the wait: ' + (ai.time - start));
const s = ai.katana,
  { p } = s,
  planet = g.planets[p];
assert.ok(['INDEPENDENTS', 'PIRATES', 'NEUTRAL', ''].includes(key(planet.owner)), planet.owner);
assert.ok(!g.players.some(x => capitalsOf(g, x.faction).has?.(p) || x.home === p), 'nobody’s capital');

// ---- the clues: true, closer each time, and the place stays with the host
const secret = () => {
  const view = JSON.stringify(warView(game).ai.katana);
  assert.ok(!/"p":/.test(view), view);
  for (const n of news.filter(n => n[0] === 'clue')) {
    assert.ok(n[1].p === undefined && n[1].near !== p, 'a clue never names it');
    assert.ok(!katanaText(g, ...n).includes(db.t(planet.type.str('Text_ID'))), katanaText(g, ...n));
    assert.deepEqual(unpackArgs(g, JSON.parse(JSON.stringify(packArgs(g, n)))), n, 'a joined page gets it as it was');
  }
};
secret();
assert.equal(warView(game).ai.katana.clues.length, 1, 'only what was told');
const steps = (from, to) => {
  const d = new Map([[from, 0]]);
  for (const q of d.keys()) for (const l of g.links[q] || []) if (!d.has(l.to)) d.set(l.to, d.get(q) + 1);
  return d.get(to);
};
start = ai.time;
for (let i = 0; i < 100 && ai.katana.open === undefined; i++) look(5), ai.katana.open === undefined && secret();
assert.equal(ai.time - start, s.clues.length * KATANA.clue, 'two minutes each');
assert.deepEqual(
  news.map(n => n[0]),
  [...s.clues.map(() => 'clue'), 'open']
);
assert.ok(s.clues.length >= 2);
for (const c of s.clues) if (c.near !== undefined) assert.ok(steps(p, c.near) <= c.lanes, JSON.stringify(c));
assert.match(katanaText(g, ...news[0]), /Katana Fleet.*clue/i);
assert.equal(warView(game).ai.katana.p, p, 'now everyone may see it');

// ---- every page shows it: the ring, its time, and the line in the list, whoever they are
const said = [],
  ctx = new Proxy({}, { get: (t, k) => t[k] ?? ((...a) => k === 'fillText' && said.push(a[0])), set: (t, k, v) => ((t[k] = v), true) }),
  page = (faction, over = {}) => ({
    galaxy: g,
    ai: { time: ai.time, katana: structuredClone(warView(game).ai.katana) },
    warZones: { zones: new Map(), at: () => null },
    commander: { faction, fleet: () => null, state: {} },
    factionColor: () => [1, 0.5, 0],
    ...over
  }),
  seen = who => ((said.length = 0), drawEventMarks(who, ctx, p, { x: 9, y: 9 }, 1, 1), said.slice());
for (const who of [page('CriminalUnderworld'), page('CSA'), page('CSA', { ai })]) {
  assert.deepEqual(seen(who), ['Katana Fleet']);
  assert.match(eventCountdowns(who)[0].text, /^Katana Fleet at .+: gone in /);
  assert.match(zoneCountdowns(who).at(-1).text, /^Katana Fleet at /);
}

// ---- who holds it: alone, no battle, no enemy station
g.fleets = g.fleets.filter(f => f.planet !== p);
const station = [planet.station, planet.spaceLevel, planet.stationOwner];
Object.assign(planet, { station: null, spaceLevel: 0, stationOwner: null });
look();
assert.equal(ai.katana.by, undefined, 'nobody there');
const first = put('Empire', p);
Object.assign(planet, { station: db.type('Star_Destroyer'), spaceLevel: 2, stationOwner: 'Pirates' });
assert.equal(holder(ai, p), null, 'the pirates’ station is in the way');
Object.assign(planet, { station: null, spaceLevel: 0, stationOwner: null });
look();
assert.equal(ai.katana.by, 'Empire');
assert.equal(news.at(-1)[0], 'held');
look(60);
assert.deepEqual(seen(page('CSA')), ['Katana Fleet 01:00'], 'a third side sees how long they still need');
assert.match(eventCountdowns(page('CSA'))[0].text, /01:00$/);
const rebels = put('RebelAlliance', p);
look();
assert.equal(ai.katana.by, undefined, 'contested: the count is lost');
away(rebels);
const real = game.warZones.at;
game.warZones.at = q => (q === p ? {} : null);
look();
assert.equal(ai.katana.by, undefined, 'nor in a battle');
game.warZones.at = real;
look();
look(KATANA.hold - 10);
assert.equal(ai.katana.over, undefined, 'it begins anew');

// ---- saved in the middle, and back
const saved = JSON.parse(JSON.stringify(ai.snapshot())).katana;
assert.deepEqual(saved, JSON.parse(JSON.stringify(ai.katana)));
const whole = ai.snapshot();
ai.katana = undefined;
ai.restore?.(whole);
assert.deepEqual(ai.katana, whole.katana);
assert.notEqual(ai.katana, whole.katana);

// ---- taken: the ships are the Empire's own Dreadnaughts, in fleets with room, and what is over is sold
const total = o =>
    g.fleets
      .filter(f => f.owner === o)
      .flatMap(f => f.units)
      .filter(u => /^Dreadnaught_Cruiser_/.test(u.type.name)).length,
  before = { ships: total('Empire'), credits: g.players.find(x => x.faction === 'Empire').credits };
look(20);
assert.equal(news.at(-1)[0], 'taken');
{
  const d = news.at(-1)[1];
  assert.equal(d.by, 'Empire');
  assert.equal(d.ships + d.sold, KATANA.ships);
  assert.equal(total('Empire') - before.ships, d.ships);
  assert.equal(ships('Empire', p, KATANA_HULLS.EMPIRE).length, d.ships);
  const at = ai.index(ai.sides.get('EMPIRE'));
  for (const f of ai.sides.get('EMPIRE').fleets.values())
    if (f.kind !== 'garrison') assert.ok(ai.population(f, at) <= f.cap, 'no fleet over its cap');
  assert.match(katanaText(g, 'taken', d), /taken \(.*Empire.*\)/);
}
look();
assert.equal(news.filter(n => n[0] === 'taken').length, 1, 'once');
assert.equal(warView(game).ai.katana, null, 'and off the map');
assert.deepEqual(seen(page('CSA')), []);
for (let i = 0; i < 400; i++) look(60);
assert.equal(news.filter(n => n[0] === 'clue').length, s.clues.length, 'never a second time in a war');

// ---- who gets what
for (const [who, hull] of [
  ['RebelAlliance', 'Dreadnaught_Cruiser_R'],
  ['CSA', 'Dreadnaught_Cruiser_CSA'],
  ['CriminalUnderworld', null],
  ['CIS', null],
  ['Hapan', null]
]) {
  const side = ai.sides.get(key(who)),
    player = g.players.find(x => x.faction === who),
    n = total(who);
  player.credits = 0;
  // (a fleet with room for five)
  side.fleets.set(9000, { id: 9000, kind: 'main', cap: 5 * 9 + 3, home: p, members: new Set(), task: null });
  const others = [...side.fleets.values()].filter(f => f.id !== 9000 && f.kind !== 'garrison');
  for (const f of others) side.fleets.delete(f.id);
  const got = grant(ai, who, p);
  for (const f of others) side.fleets.set(f.id, f);
  assert.equal(got.ships, hull ? 5 : 0, who);
  assert.equal(got.ships + got.sold, KATANA.ships);
  assert.equal(total(who) - n, got.ships);
  if (hull) assert.equal(ships(who, p, hull).length, 5, who);
  assert.equal(got.credits, Math.round(got.sold * KATANA.salvage * db.type('Dreadnaught_Cruiser_E').num('Build_Cost_Credits', 0)));
  assert.ok(got.credits > 0 && player.credits > 0, who);
  side.fleets.delete(9000);
}
{
  // a player who is there: ships as far as their fleet has room, and half of the money
  const got = [],
    c = {
      faction: 'RebelAlliance',
      state: { flagship: {}, credits: 0 },
      fleet: () => ({ planet: p }),
      popCap: () => 30,
      population: () => got.length * 9,
      completed: (u, o) => (assert.equal(o.cost, 0), got.push(u))
    },
    side = ai.sides.get('REBELALLIANCE'),
    kept = side.fleets,
    had = game.commander;
  side.fleets = new Map();
  game.commander = c;
  const r = grant(ai, 'RebelAlliance', p);
  assert.equal(got.length, 3, 'three of nine places each fit in thirty');
  assert.equal(r.ships, 3);
  assert.equal(c.state.credits, Math.round(r.credits / 2));
  game.commander = had;
  side.fleets = kept;
}

{
  // the same with a commander as the host seats them: never past their fleet's room
  const { WarSeats } = await import('../war/warseats.mjs'),
    seats = new WarSeats(war, { on() {}, send() {}, admit() {}, kick() {}, admitted: new Set() }),
    side = ai.sides.get('EMPIRE'),
    fleets = side.fleets;
  assert.ok(seats.order('ann', { c: 'place', faction: 'Empire', type: 'Victory_Destroyer', name: 'ann' }));
  const c = game.seats.get('ann'),
    room = Math.floor((c.popCap() - c.population()) / 9),
    credits = c.state.credits,
    had = c.state.nids.length;
  Object.assign(c.fleet(), { planet: p, leg: null, path: [], dest: -1, pos: null });
  side.fleets = new Map();
  const r = grant(ai, 'Empire', p),
    got = Math.min(room, KATANA.ships);
  assert.ok(room > 0, 'there is room to test with');
  assert.equal(r.ships, got);
  assert.equal(c.state.nids.length - had, got);
  assert.ok(c.population() <= c.popCap(), `${c.population()} of ${c.popCap()}`);
  assert.equal(c.state.credits - credits, Math.round(r.credits / 2));
  assert.ok(c.fleet().units.filter(u => u.type.name === KATANA_HULLS.EMPIRE).length === got, 'they fly with their fleet');
  side.fleets = fleets;
  game.warKatana = (what, d) => news.push([what, structuredClone(d)]); // (the host's own took its place)
}

// ---- nobody comes: it leaves
const fresh = { ...structuredClone(s), told: s.clues.length, open: ai.time };
for (const k of ['by', 'held', 'over', 'why', 'said', 'thought']) delete fresh[k];
g.fleets = g.fleets.filter(f => f.planet !== p);
Object.assign(planet, { station: null, spaceLevel: 0, stationOwner: null });
ai.katana = structuredClone(fresh);
const sides = ai.sides;
ai.sides = new Map();
look(KATANA.lasts - 5);
assert.equal(ai.katana.over, undefined);
look(10);
assert.equal(ai.katana.why, 'gone');
assert.equal(news.at(-1)[0], 'gone');
ai.sides = sides;

// ---- the computer: one free fleet of a side that is near and strong enough; home when it is over
{
  const side = ai.sides.get('EMPIRE'),
    old = side.fleets,
    near = [...g.links[p]].map(l => l.to).find(q => g.planets[q].type && !g.planets[q].warPlaceholder && !g.planets[q].restricted),
    base = g.planets[near],
    was = [base.owner, base.station, base.stationOwner, base.spaceLevel];
  Object.assign(base, { owner: 'Empire', station: null, stationOwner: null, spaceLevel: 0 });
  g.fleets = g.fleets.filter(f => f.planet !== near);
  side.fleets = new Map();
  const make = (id, task) => {
      const f = put('Empire', near, 'Star_Destroyer', 14);
      const pop = f.units.reduce((n, u) => n + u.type.num('Population_Value', 0), 0);
      side.fleets.set(id, { id, kind: 'main', cap: pop, home: near, members: new Set(f.units.map(u => u.nid)), task });
      return side.fleets.get(id);
    },
    a = make(9101, null),
    b = make(9102, null),
    c = make(9103, { kind: 'attack', target: 1, since: ai.time }),
    only = new Map([['EMPIRE', side]]);
  ai.sides = only;
  ai.katana = structuredClone({ ...fresh, open: ai.time });
  delete side.cooldown;
  ai.invalidate();
  // too weak against who is there: nobody goes
  const wall = put('RebelAlliance', p, 'Star_Destroyer', 200);
  look();
  assert.ok(!a.task && !b.task, 'not into a fight it would lose');
  away(wall);
  ai.katana.thought = 0;
  look();
  assert.deepEqual(
    [a, b].map(f => f.task?.kind),
    ['salvage', undefined],
    'one fleet, not all'
  );
  assert.equal(c.task.kind, 'attack', 'and nothing is called off for it');
  assert.ok(
    g.fleets.some(f => f.leg || f.path?.length),
    'it is on its way'
  );
  finishFlight();
  look();
  assert.equal(ai.katana.by, 'Empire', 'it holds it');
  look(KATANA.hold);
  assert.equal(ai.katana.why, 'taken');
  for (let i = 0; i < 4 && a.task; i++) look(KATANA.think), finishFlight();
  assert.equal(a.task, null, 'and goes home, free again');
  assert.deepEqual([...ai.locate(a, ai.index(side)).keys()], [near]);
  ai.sides = sides;
  side.fleets = old;
  [base.owner, base.station, base.stationOwner, base.spaceLevel] = was;
}
/** Every fleet under way is where it was going. */
function finishFlight() {
  for (const f of g.fleets)
    if (f.leg || f.path?.length)
      Object.assign(f, { planet: f.dest >= 0 ? f.dest : (f.path.at(-1) ?? f.leg.to), leg: null, path: [], dest: -1, pos: null });
  ai.invalidate();
}

// ---- the mission log, for who joins later
assert.deepEqual(loggedSoFar({ katana: { began: 5, told: 0 } }), {});
const early = JSON.stringify(loggedSoFar({ katana: { ...fresh, open: undefined, told: 1 } }));
assert.match(early, /katana/i);
const log = loggedSoFar({ katana: fresh });
assert.notEqual(JSON.stringify(log), early, 'its second part');
const done = JSON.stringify(log);
warLogged(log, 'warKatana', ['held', { p, by: 'Empire' }]);
assert.equal(JSON.stringify(log), done);
warLogged(log, 'warKatana', ['taken', {}]);
assert.notEqual(JSON.stringify(log), done, 'and its end');
console.log('PASS: the Katana Fleet: clues, place, two minutes alone, who gets what, and twenty minutes from the other events');
process.exit(0);
