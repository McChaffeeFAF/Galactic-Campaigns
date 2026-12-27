// Galactic War fork (GPL-3.0-or-later): a commander whose whole fleet is lost in a hosted battle hears it at once (DESIGN.md §6 decision
// 429): they can have a new fleet and bring it in while the battle goes on, and a beaten side a player comes to gets its help again.
//
//   SWR_TEST_MOD=<Remake> node tools/test-war-fleetlost.mjs
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { bootWar, gamePath } from '../war/headless.mjs';

const mod = process.env.SWR_TEST_MOD || 'C:/Program Files (x86)/Steam/steamapps/workshop/content/32470/3372762649';
try {
  gamePath();
} catch {
  console.log('SKIP: no game install');
  process.exit(0);
}
if (!existsSync(mod)) {
  console.log('SKIP: Remake is not installed');
  process.exit(0);
}
const { hostBattle } = await import('../war/battlehost.mjs'),
  { WireSession } = await import('../war/battlewire.mjs'),
  { SeatBattles } = await import('../war/seatbattles.mjs'),
  { Commander, newCommanderState } = await import('../public/js/game/war/commander.js'),
  { commanderPart } = await import('../public/js/game/war/battleseats.js'),
  { XP } = await import('../public/js/game/war/commanderkit.js'),
  { foughtText } = await import('../public/js/game/war/multiside.js'),
  war = await bootWar({ mod, seed: 5 }),
  { game, galaxy: g, zones, engine } = war,
  T = n => engine.db.type(n),
  p = g.planets.find(
    x =>
      !x.background &&
      !x.warPlaceholder &&
      !x.destroyed &&
      x.type.str('Space_Tactical_Map').trim() &&
      !g.fleets.some(f => f.planet === x.index)
  ).index;
Object.assign(g.planets[p], { owner: 'Empire', station: null, stationOwner: null, spaceLevel: 0, orbitalStructures: [] });
const add = (owner, types) => {
  g.fleets.push({ owner, planet: p, units: types.map(n => ({ type: T(n), owner })), path: [], dest: -1, leg: null, pos: null, slot: 0 });
  engine.stampIds(g);
  return g.fleets.at(-1);
};
game.seats = new Map();
g.warSeats = {};
const commander = id => {
    const c = new Commander(game, { ...newCommanderState('Empire'), id });
    c.setName(id);
    assert(c.place(c.flagshipOptions().find(t => t.name === 'Victory_Destroyer')));
    g.warSeats[id] = c.state;
    game.seats.set(id, c);
    Object.assign(c.fleet(), { planet: p, leg: null, path: [], dest: -1 });
    return c;
  },
  ada = commander('ada'),
  ben = commander('ben'),
  helpers = add('Empire', Array(3).fill('Star_Destroyer'));
add('RebelAlliance', Array(4).fill('Nebulon_B_Frigate'));
zones.hold(p, 'RebelAlliance', 'Empire');
zones.at(p).players = ['ada', 'ben'];
const { id, setup } = war.running.start(p),
  zone = zones.at(p),
  toHost = [],
  toBattle = [],
  toPages = [],
  events = [],
  tell = k => m => toHost.push(JSON.parse(JSON.stringify({ k, ...m }))),
  session = new WireSession(() => {}),
  h = await hostBattle(setup, { realtime: false, session, log() {}, onLeft: tell('left'), onHeld: tell('held') }),
  w = h.world,
  { seating } = h,
  B = {
    id,
    p,
    entry: { up: true, setup, send: m => toBattle.push(m) },
    ready: new Set(),
    inside: new Set(['ada', 'ben']),
    open: new Map([
      ['ada', 1],
      ['ben', 2]
    ]),
    away: new Map(),
    leaving: new Map(),
    going: new Set(),
    coming: new Map(),
    factions: ['Empire', 'RebelAlliance'],
    held: new Map(),
    unwanted: new Set(),
    after: new Set()
  },
  seats = {
    war,
    game,
    next: 0,
    session: { send: (peer, m) => toPages.push({ peer, m }) },
    event: (kind, args, to) => events.push({ kind, args, to }),
    shipsAt: c => new Set(c.fleets().flatMap(f => f.units.map(u => u.nid)))
  },
  battles = new SeatBattles(seats, {});
battles.on.set(id, B);
for (const [peer, who] of [
  [1, 'ada'],
  [2, 'ben']
]) {
  session.join(peer, who);
  assert(seating.seat(peer, who, { name: who, faction: 'Empire' }));
}
const foes = () => w.units.filter(u => !u.dead && /rebel/i.test(u.player?.factionName) && !u.isFighter),
  sturdy = list => list.forEach(u => (u.health = u.maxHealth = 1e9)),
  play = s => {
    for (let i = 0; i < s * 30; i++) h.step(1);
    for (const m of toHost.splice(0)) battles.hear({ id }, m);
  },
  lose = player => {
    for (const u of [...w.units]) if (u.player === player && !u.dead) w.kill(u, null);
    for (const q of [...(w.squads || [])]) if (q.player === player) for (const f of [...q.fighters]) w.kill(f, null);
  };
play(8);
const A = seating.player('ada'),
  had = ada.state.nids.slice(),
  xp = ada.state.xp;
sturdy(foes());
sturdy(w.units.filter(u => u.player && u.player !== A && !/rebel/i.test(u.player.factionName)));
assert(had.length && !events.length, 'nobody is out while they have ships');

// ---- the whole fleet is lost, and the battle goes on ----
lose(A);
play(8);
assert(!h.game.over && !h.game.tacticalVictory.winner, 'the battle goes on');
const word = events.filter(e => e.kind === 'fought');
assert.deepEqual([word.length, word[0]?.to, word[0]?.args.slice(0, 3)], [1, 'ada', [p, had.length, 0]], 'they are told, once');
assert.match(
  foughtText('Dorin', ...word[0].args.slice(1, 4), f => f, word[0].args[4]),
  /^Your fleet is lost at Dorin: .*The battle goes on/
);
assert(!g.fleets.some(f => f.units.some(u => had.includes(u.nid))), 'the galaxy has lost the ships');
assert([0, XP.lost].includes(ada.state.xp - xp), 'for now, what a lost battle gives');
assert(!B.inside.has('ada') && B.inside.has('ben') && B.open.get('ada') === 1, 'they may watch on');
assert(!toPages.some(x => x.m.k === 'battle-shut'));
assert(ben.fleet()?.planet === p && helpers.units.every(u => g.fleets.some(f => f.units.includes(u))), 'nobody else’s ships are touched');
ada.update(0.1);
assert(!ada.state.nids.length, 'so the wait for a new flagship runs');
console.log('ok   a lost fleet is told at once, and its commander watches on');

// ---- the new one comes in ----
ada.update(ada.respawnSeconds() + 1);
assert(!ada.state.flagship, 'a new flagship may be picked');
assert(ada.place(ada.flagshipOptions().find(t => t.name === 'Victory_Destroyer')));
Object.assign(ada.fleet(), { planet: p, leg: null, path: [], dest: -1 });
// (their side was thought beaten meanwhile: a player who comes opens it again)
w.warWaves.held.add(A.team);
B.held.set('EMPIRE', 2);
seating.orbit('Empire', 2);
assert(battles.warp(B, ada));
const m = toBattle.findLast(x => x.k === 'arrive');
assert(m && seating.arrive('ada', m.units, m.kit), 'the battle takes them');
battles.hear({ id }, { k: 'arrived', id: 'ada', ok: true });
play(8);
assert(
  w.units.some(u => u.player === A && !u.dead && !u.isFighter),
  'the new fleet is on the field'
);
assert(B.inside.has('ada') && events.length === 1);
assert(!w.warWaves.held.has(A.team) && !B.held.size && !w.warOrbit.size, 'and their side’s help comes in again');
console.log('ok   the new fleet comes into the same battle, and the side’s help with it');

// ---- lost again, and the side wins ----
lose(A);
play(8);
assert.equal(events.filter(e => e.kind === 'fought' && e.to === 'ada').length, 2);
const got = B.fell.get('ada'),
  before = { xp: ada.state.xp, won: ada.state.stats.won },
  result = seating.result(A.team);
assert.deepEqual(result.warSeats.ada, { fell: true, won: true });
assert(result.warSeats.ben && !result.warSeats.ben.fell);
B.inside.delete('ben');
battles.over(B, { unitIds: [], ...result });
assert.deepEqual([ada.state.xp - before.xp, ada.state.stats.won - before.won], [XP.won - got, 1], 'a winner’s experience');
{
  const e = events.at(-1);
  assert.deepEqual([e.kind, e.to, e.args[1]], ['fought', 'ada', 0], 'they hear how it ended');
  assert.match(
    foughtText('Dorin', ...e.args.slice(1, 4), f => f, { won: true, state: 'yours' }),
    /^Victory at Dorin! Dorin is yours\.$/
  );
}
assert(zone.running, 'the zone is the galaxy’s to close');
console.log('ok   and who fell in a battle that is won has won it too');
console.log('PASS: a lost fleet');
process.exit(0);
