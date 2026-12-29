// Galactic War fork (GPL-3.0-or-later): battles of a hosted war that its players fight (war/seatbattles.mjs, battleseating.mjs,
// public/js/game/war/battleseats.js; DESIGN.md §6 decision 309). A headless Remake war with players at the ends of plain wires:
// going into a battle together, on both sides, whose ships are whose, coming late, leaving, lost connections, the result.
//
//   SWR_TEST_MOD=<Remake folder> node tools/test-war-seatbattles.mjs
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
const { WarSeats, seatId } = await import('../war/warseats.mjs');
const war = await bootWar({ mod, seed: 5 });
const { game, galaxy: g, zones, engine } = war,
  T = n => engine.db.type(n);
game.ai.update = () => {}; // (the Global AI's own fleets stay out of this)

const handlers = {},
  pages = new Map(),
  session = {
    admitted: new Set(),
    on: (ev, fn) => (handlers[ev] = fn),
    send: (peer, m) => pages.get(peer)?.(JSON.parse(JSON.stringify(m))),
    admit() {},
    kick() {}
  };
const seats = new WarSeats(war, session, { battles: { mod, gather: 3000, back: 1500 } }),
  { battles } = seats;

let madeUp = 0,
  third = null;
const told = []; // everything any page was sent
/** A player: what they were sent, and their end of the battle's own network. */
function player(peer, token) {
  const P = { peer, id: seatId(token), got: [], battle: [], open: null, shut: null, bytes: 0 };
  P.take = m => {
    told.push(JSON.stringify(m));
    if (m.k === 'battle') {
      P.battle.push(m.m);
      if (m.m.k === 'battleState' && P.stream) P.stream.receive(0, m.m);
      else if (m.m.k === 'battleState') P.say({ k: 'battleAck', id: m.m.id });
    } else if (m.k === 'battle-open') P.open = m;
    else if (m.k === 'battle-shut') P.shut = m;
    else if (m.k !== 'campaignState') P.got.push(m);
  };
  P.up = m => handlers.message(P.peer, JSON.parse(JSON.stringify(m)));
  P.order = o => P.up({ k: 'war-order', o });
  P.say = m => P.up({ k: 'battle', id: P.open.id, m });
  P.join = at => {
    P.peer = at;
    pages.set(at, P.take);
    P.up({ k: 'hello', war: 1, token });
  };
  P.leave = () => {
    pages.delete(P.peer);
    handlers.leave(P.peer);
  };
  P.of = k => P.battle.filter(m => m.k === k);
  P.join(peer);
  return P;
}
const until = async (what, fn, ms = 60000) => {
  const t0 = performance.now();
  while (!fn()) {
    if (performance.now() - t0 > ms) throw new Error('waited in vain for ' + what);
    seats.publish();
    await war.step(0.05);
    await new Promise(r => setTimeout(r, 30));
  }
};
const A = player(1, 'player-a-token-0001'),
  B = player(2, 'player-b-token-0002'),
  C = player(3, 'player-c-token-0003');
const place = (P, faction, name) => {
  P.order({ c: 'place', faction, type: P.type, name });
  P.c = game.seats.get(P.id);
  assert(P.c?.fleet(), name + ' has a fleet');
};
A.type = 'Victory_Destroyer';
C.type = 'Procursator';
place(A, 'Empire', 'Ada');
place(C, 'Empire', 'Cyd');
{
  const { FLAGSHIPS } = await import('../public/js/game/war/commander.js');
  const rebel = g.players.find(p => /^rebel/i.test(p.faction)).faction;
  for (const [, list] of FLAGSHIPS[rebel.toUpperCase()] || FLAGSHIPS.REBELALLIANCE)
    for (const type of list) {
      if (B.c) break;
      B.order({ c: 'place', faction: rebel, type, name: 'Ben' });
      B.c = game.seats.get(B.id);
      seats.peers.get(2).orders = 0;
    }
  assert(B.c?.fleet(), 'the Rebel has a fleet');
}
const planet = g.planets.find(
    p =>
      !p.background &&
      !p.warPlaceholder &&
      !p.destroyed &&
      p.type.str('Space_Tactical_Map').trim() &&
      !zones.at(p.index) &&
      !g.fleets.some(f => f.planet === p.index)
  ),
  p = planet.index;
Object.assign(planet, { owner: 'Empire', station: null, stationOwner: null, spaceLevel: 0, orbitalStructures: [] });
const bring = P => Object.assign(P.c.fleet(), { planet: p, leg: null, path: [], dest: -1 }),
  add = (owner, types) => {
    const f = { owner, planet: p, units: types.map(n => ({ type: T(n), owner })), path: [], dest: -1, leg: null, pos: null, slot: 0 };
    g.fleets.push(f);
    engine.stampIds(g);
    return f;
  };
bring(A);
bring(B);
const ally = add('Empire', ['Star_Destroyer', 'Star_Destroyer']),
  foe = add(B.c.faction, ['Nebulon_B_Frigate', 'Nebulon_B_Frigate', 'Nebulon_B_Frigate']);
game.ai.centerpoint = { battles: 2, next: 0, dark: true, repair: null, aim: null, free: 5, woke: 6, omen: 1, beaten: { at: 7 } };
zones.hold(p, B.c.faction, 'Empire');

{
  // decision 394: the scout, marked by its number (what she does in a battle: test-war-scout.mjs)
  const [mine] = A.c.fleet().units,
    [theirs] = B.c.fleet().units;
  A.order({ c: 'scout', n: theirs.nid });
  assert.equal(A.c.state.scout, undefined);
  A.order({ c: 'scout', n: mine.nid });
  assert.equal(A.c.scoutRecord(), mine);
  A.order({ c: 'scout', n: null });
  assert.equal(A.c.scoutRecord(), null);
}
{
  // who asked to fight and is gone keeps nothing waiting
  A.order({ c: 'fight' });
  assert(battles.waiting.has(p) && zones.at(p).players.includes(A.id));
  A.leave();
  battles.tick();
  assert(!battles.waiting.has(p) && !zones.at(p).players.length);
  A.join(1);
}

// ---- 1. both sides go in together -----------------------------------------------------------------------------------------
C.order({ c: 'fight' });
assert(!zones.at(p).players.length, 'who has no fleet there has no battle');
A.order({ c: 'fight' });
assert.equal(battles.view(A.c).ready, true);
assert(battles.view(B.c).starts > 0, 'the other one there is told how long it waits');
await until('a moment', () => true);
assert.equal(battles.on.size, 0, 'it waits for them');
B.order({ c: 'fight' });
await until('the battle to open', () => A.open && B.open);
assert.equal(A.open.me, 1);
assert(zones.at(p).running, 'the map shows it as being fought');
for (const P of [A, B]) P.say({ k: 'sh-hello' });
await until('the set-ups', () => A.of('sh-setup').length && B.of('sh-setup').length);
{
  // the chat's channels (decision 337), with Ada and Ben in the battle on two sides, and Cyd on the map on Ada's
  const heard = (P, to) => {
    const from = seats.sequence;
    P.order({ c: 'say', text: 'word', to });
    const e = seats.events.find(x => x.id > from && x.kind === 'said');
    return e
      ? e.to === null
        ? 'all'
        : [A, B, C]
            .filter(X => e.to.includes(X.id))
            .map(X => X.c.name)
            .join()
      : 'refused';
  };
  assert.deepEqual(['global', 'faction', 'map', 'mapFaction', 'battle', 'battleFaction'].map(to => heard(A, to)), ['all', 'Ada,Cyd', 'refused', 'refused', 'Ada,Ben', 'Ada']); // prettier-ignore
  assert.deepEqual(['global', 'faction', 'map', 'mapFaction', 'battle', 'battleFaction'].map(to => heard(C, to)), ['all', 'Ada,Cyd', 'Cyd', 'Cyd', 'refused', 'refused']); // prettier-ignore
}
{
  // somebody who only watches (decision 336): sees the battle, has no seat in it, and nothing they send counts
  const W = player(8, 'watcher-w-token-0008'),
    watch = o => W.up({ k: 'war-order', o });
  W.leave();
  pages.set(8, W.take);
  W.up({ k: 'hello', war: 1, watch: true, token: 'watcher-w-token-0008' });
  assert.deepEqual(battles.watchable(), { watch: [{ id: A.open.id, p }] });
  watch({ c: 'watch', n: A.open.id });
  await until('the battle to open for who watches', () => W.open);
  // (left and looked in again before the first answer: the late one counts for nothing)
  watch({ c: 'leave' });
  W.open = null;
  watch({ c: 'watch', n: A.open.id });
  watch({ c: 'leave' });
  {
    const t0 = performance.now();
    await until('a second', () => performance.now() - t0 > 1000);
  }
  assert(!W.open && !battles.openTo('watch-' + W.id), 'gone before it opened');
  watch({ c: 'watch', n: A.open.id });
  watch({ c: 'leave' });
  watch({ c: 'watch', n: A.open.id });
  await until('it to open again', () => W.open);
  W.say({ k: 'sh-hello' });
  await until('its set-up', () => W.of('sh-setup').length);
  assert(!W.of('sh-setup')[0].setup.players.some(x => x.peers?.includes(8)), 'no seat');
  W.say({ k: 'ss-ready' });
  await until('the picture', () => W.of('ss-start').length && W.of('battleState').length);
  W.say({ k: 'ss-cmd', cmd: { c: 'retreat' } });
  // (they speak in any channel, to a faction they name)
  watch({ c: 'say', text: 'x', to: 'battleFaction', side: B.c.faction.toUpperCase() });
  assert.deepEqual(seats.events.at(-1).to, [B.id]);
  watch({ c: 'say', text: 'x', to: 'map' });
  assert.deepEqual(seats.events.at(-1).to, [C.id]);
  watch({ c: 'fight' });
  watch({ c: 'leave' });
  assert.equal(W.shut?.why, 'left');
  assert.equal(battles.battleOf('watch-' + W.id), null);
  assert(battles.view(A.c).inside && battles.view(B.c).inside && !battles.view(A.c).leaving, 'the players fight on');
  W.leave();
}
{
  // (what the pages of a war's battle show of it hangs on this: war/battlemap.js)
  assert((await import('../public/js/game/war/battlemap.js')).isWarBattle(A.of('sh-setup')[0].setup), 'the page knows it for a war’s');
  const setup = A.of('sh-setup')[0].setup,
    text = JSON.stringify([A.battle, B.battle]);
  const seatOf = P => setup.players.findIndex(x => x.peers?.includes(P.peer));
  A.pid = seatOf(A);
  B.pid = seatOf(B);
  assert(A.pid >= 0 && B.pid >= 0 && setup.players[A.pid].team !== setup.players[B.pid].team, 'each has a seat, on their own side');
  assert(!text.includes(String.fromCharCode(65, 98, 101, 108, 111, 116, 104)), 'the secret stays one');
  // (all of the battle is there, and nothing of the war)
  assert(setup.campaign.attacker.units.length && setup.campaign.defender.units.length && setup.campaign.planetType);
  assert(
    !setup.campaign.storyPlots.length &&
      !Object.keys(setup.campaign.globalValues).length &&
      !setup.campaign.galaxy &&
      !setup.campaign.treasury
  );
  assert(!text.includes('player-a-token') && !text.includes('player-b-token'));
}
for (const P of [A, B]) P.say({ k: 'ss-ready' });
await until('the roster', () => A.of('ss-start').length && B.of('ss-start').length);
{
  const start = A.of('ss-start')[0],
    of = pid => start.list.filter(s => s.player === pid && !s.fighters);
  assert.equal(start.me, A.pid);
  assert.equal(B.of('ss-start')[0].me, B.pid);
  assert(of(A.pid).length && of(B.pid).length, 'their ships are their own');
  assert(
    start.list.some(s => s.type === 'Star_Destroyer' && ![A.pid, B.pid].includes(s.player)),
    "the ally's are the computer's"
  );
  // decision 122, for each of them
  const ask = async (P, id) => {
    P.battle = P.battle.filter(m => m.k !== 'ss-took');
    P.say({ k: 'ss-take', id });
    await until('an answer', () => P.of('ss-took').length);
    return P.of('ss-took')[0].ok;
  };
  assert.equal(await ask(A, of(B.pid)[0].wid), false, "not the enemy commander's ship");
  assert.equal(await ask(A, start.list.find(s => s.type === 'Star_Destroyer').wid), false, "nor the ally's");
  assert.equal(await ask(A, of(A.pid)[0].wid), true, 'their own');
  assert.equal(await ask(B, of(B.pid)[0].wid), true, 'and so the other');
}
await until('the stream', () => A.of('battleState').length > 5 && B.of('battleState').length > 5);
{
  // the hidden event: loose but not awake, and nothing a page is sent into the battle says so
  const text = told.join('\n'),
    keys = Object.keys(A.of('sh-setup')[0].setup.campaign);
  assert(A.of('sh-setup').length && B.of('sh-setup').length, 'the set-up is among it');
  assert(
    !/centerpoint"?:\{|"(omen|woke|dark|shroud)"/i.test(text) && !text.toLowerCase().includes(['abe', 'loth'].join('')), // (its name stands in no public file)
    'nothing gives it away: ' + /.{60}"(omen|woke|dark|shroud)".{60}/i.exec(text)?.[0]
  );
  for (const k of ['treasury', 'warCommanders', 'galaxy']) assert(!keys.includes(k), k + ' stays here');
}
{
  // (one battle is on: another starts only while the host's PC has memory for it)
  const { free } = battles;
  battles.free = () => 1e9;
  assert(!battles.room(), 'no room for a second battle');
  battles.free = () => 16e9;
  assert(battles.room());
  battles.free = free;
}
console.log('ok   two commanders, one on each side, are in one battle with their own ships');

// ---- 2. the galaxy keeps the fleets where they fight ------------------------------------------------------------------------
{
  const to = g.planets.find(q => q.index !== p && !q.background).index;
  A.order({ c: 'move', f: ['n', A.c.fleet().nid], to, path: [to] });
  assert.equal(A.c.fleet().planet, p, 'nobody flies out of a battle on the map');
  // a message no seat may send
  A.up({ k: 'battle', id: 999, m: { k: 'ss-ready' } });
  C.up({ k: 'battle', id: A.open.id, m: { k: 'sh-hello' } });
  await until('a moment', () => true);
  assert(!C.battle.length, 'who is not in it hears nothing of it');
}

// ---- 3. coming late: watching, then bringing the fleet in (157) --------------------------------------------------------------
bring(C);
await until('the prompt', () => battles.view(C.c)?.on);
assert.equal(battles.view(C.c).inside, false);
C.order({ c: 'fight' });
await until('the window', () => C.open);
C.say({ k: 'sh-hello' });
C.say({ k: 'ss-ready' });
await until('what C sees', () => C.of('ss-start').length);
C.pid = C.of('ss-start')[0].me;
assert(!C.of('ss-start')[0].list.some(s => s.player === C.pid), 'they watch: none of their ships is in it');
assert(!zones.at(p).running.nids.some(n => C.c.state.nids.includes(n)));
{
  // a watcher's retreat sends nobody anywhere, also not with the fleet's arrival right behind it
  const xp = C.c.state.xp,
    fought = C.c.state.stats?.battles || 0;
  C.say({ k: 'ss-cmd', cmd: { c: 'retreat' } });
  await until('the answer', () => C.of('ss-why').length);
  assert(/no ships/.test(C.of('ss-why')[0].t));
  assert.equal(C.c.fleet().planet, p);
  assert(!C.c.fleet().leg && C.c.state.xp === xp && (C.c.state.stats?.battles || 0) === fought);
  C.say({ k: 'ss-cmd', cmd: { c: 'retreat' } });
  // and nobody floods a battle
  const B0 = [...battles.on.values()][0];
  let through = 0;
  for (let i = 0; i < 5000; i++) through += battles.mayBeSaid(B0, 'x', { k: 'ss-pose' }, 1000);
  assert(through > 100 && through < 1500, 'so many at once, no more');
  assert.equal([...B0.said.keys()].filter(k => typeof k === 'number').length, 0, 'counted for the commander, not the window');
  assert(!battles.mayBeSaid(B0, 'y', { k: 'ss-cmd', cmd: { u: Array(300000).fill(1) } }), 'nor anything huge');
  madeUp = battles.dropped;
  assert(battles.mayBeSaid(B0, 'z', { k: 'sh-hello' }, 5000) && !battles.mayBeSaid(B0, 'z', { k: 'sh-hello' }, 5100));
}
C.order({ c: 'warp' });
await until('the fleet in the battle', () => battles.view(C.c).inside);
assert(!C.c.fleets().some(f => f.leg), 'and none of it anywhere else');
assert(C.c.state.nids.every(n => zones.at(p).running.nids.includes(n)));
// (the stream is packed: the window opened anew gets the roster in the clear)
{
  let seen = false;
  for (let i = 0; i < 12 && !seen; i++) {
    for (let k = 0; k < 40; k++) await until('a moment', () => true).then(() => new Promise(r => setTimeout(r, 50)));
    Object.assign(C, { open: null, battle: [] });
    C.order({ c: 'fight' });
    await until('the window', () => C.open);
    C.say({ k: 'ss-ready' });
    await until('the roster', () => C.of('ss-start').length);
    seen = C.of('ss-start')[0].list.some(s => s.player === C.pid && s.type === 'Procursator');
  }
  assert(seen, 'their ship is on the field');
}
console.log('ok   who comes late watches, and brings the fleet in when they like');

{
  // decision 358: so do the computer's ships that come late, on either side; decision 359: and a third faction gets a side of its own
  // (Ada's window stays open all the while, and reads the stream as a page does)
  const { TacticalStream } = await import('../public/js/game/tacticalstream.js');
  let shot = null;
  const kinds = new Map();
  A.stream = new TacticalStream(
    { host: false, closed: false, gone: new Set(), game: {}, tx: (to, m) => A.say(m) },
    {
      apply: s => {
        shot = s;
        for (const x of s.spawns || []) kinds.set(x.wid, x);
      }
    }
  );
  await until('the picture', () => shot?.roster);
  assert(!shot.roster.players.some(x => x[3] === 'CSA'));
  // (but not the markers of orbital structures, which the mod puts there anew all the time: they waited in the reserve for ever)
  const sent = [],
    { entry } = battles.on.get(zones.at(p).running.id),
    { send } = entry;
  entry.send = m => {
    if (m.k === 'reinforce') sent.push(...m.units.map(u => u.type));
    return send.call(entry, m);
  };
  add(B.c.faction, ['GC_Shipyard1_RA_ORBITAL_DUMMY']);
  const more = add(B.c.faction, ['Nebulon_B_Frigate', 'Nebulon_B_Frigate']),
    other = add('CSA', ['Invincible_CSA', 'Invincible_CSA']),
    id = zones.at(p).running.id,
    inIt = f => f.units.every(u => zones.at(p).running?.nids.includes(u.nid));
  battles.looked = -Infinity;
  battles.tick(); // (before the mod's scripts can take the marker away)
  await until(
    'the frigates in the battle',
    () => inIt(more) && ![...battles.on.get(id).coming.keys()].some(k => k.startsWith('ai:')),
    20000
  );
  assert.deepEqual(
    sent.filter(t => /Nebulon|DUMMY/.test(t)),
    ['Nebulon_B_Frigate', 'Nebulon_B_Frigate'],
    'the frigates only'
  );
  await until('the third in the battle', () => inIt(other) && !battles.on.get(id).coming.size, 20000);
  assert(battles.on.get(id).factions.includes('CSA') && !battles.on.get(id).unwanted.size);
  assert.deepEqual(zones.at(p).sides.at(-1), ['CSA'], 'the map has it as a side');
  // a page that is there already hears of the new side
  await until('the new side in the open window', () => shot.roster.players.some(x => x[3] === 'CSA'));
  {
    const [id, team] = shot.roster.players.find(x => x[3] === 'CSA');
    assert.deepEqual([team, shot.roster.teams.length], [2, 3]);
    await until('its ships there', () => [...kinds.values()].some(x => x.player === id && x.type === 'Invincible_CSA'), 40000);
  }
  A.stream.close?.();
  A.stream = null;
  // and one that opens the battle now has it in the set-up
  A.say({ k: 'sh-hello' });
  await until('the set-up with it', () => A.of('sh-setup').at(-1)?.setup.teamFactions.length === 3);
  const late = A.of('sh-setup').at(-1).setup,
    pid = late.players.findIndex(x => x.faction === 'CSA');
  assert.equal(late.players[pid].team, 2);
  assert.equal(late.campaign.warSides.length, 1);
  assert(!JSON.stringify(late.campaign.warSides).includes('Invincible'), 'what it brings nobody is told');
  let fields = false;
  for (let i = 0; i < 15 && !fields; i++) {
    const t0 = performance.now();
    await until('two seconds', () => performance.now() - t0 > 2000);
    Object.assign(A, { open: null, battle: [] });
    A.order({ c: 'fight' });
    await until('the window', () => A.open);
    A.say({ k: 'ss-ready' });
    await until('the roster', () => A.of('ss-start').length);
    fields = A.of('ss-start')[0].list.some(s => s.player === pid && s.type === 'Invincible_CSA');
  }
  assert(fields, 'its ships are on the field');
  assert.equal(new Set(zones.at(p).running.nids).size, zones.at(p).running.nids.length, 'each once');
  third = other;
}
console.log('ok   the computer’s late ships join a running battle, a third faction’s on a side of their own');

{
  // decision 359: a player whose faction has no part in the battle comes in too, on a side of their own
  const D = player(4, 'player-d-token-0004');
  const { FLAGSHIPS } = await import('../public/js/game/war/commander.js');
  for (const type of FLAGSHIPS.CRIMINALUNDERWORLD.flatMap(([, list]) => list)) {
    seats.peers.get(4).orders = 0;
    D.order({ c: 'place', faction: 'CriminalUnderworld', type, name: 'Dov' });
    D.c = game.seats.get(D.id);
    if (D.c) break;
  }
  assert(D.c?.fleet(), 'the fourth has a fleet');
  bring(D);
  await until('the prompt for the fourth', () => battles.view(D.c)?.on, 20000);
  D.order({ c: 'fight' });
  await until('the window', () => D.open);
  D.say({ k: 'sh-hello' });
  await until('the set-up', () => D.of('sh-setup').length);
  const s = D.of('sh-setup')[0].setup,
    me = s.players.find(x => x.peers?.includes(4));
  assert.equal(s.teamFactions[me.team], 'CriminalUnderworld');
  assert.equal(me.team, 3);
  D.order({ c: 'warp' });
  await until('the fourth in the battle', () => battles.view(D.c)?.inside, 20000);
  D.order({ c: 'leave' });
  await until('the fourth out of it', () => !battles.view(D.c)?.inside && !D.c.fleets().some(f => f.planet === p && !f.leg), 120000);
  D.leave();
  console.log('ok   a player of a faction with no part in the battle comes in, and leaves again');
}

// ---- 4. leaving (158) ----------------------------------------------------------------------------------------------------------
const had = B.c.state.nids.slice(),
  xp = B.c.state.xp;
// (decision 391: asked from the battle, its page hears how it stands)
B.say({ k: 'ss-cmd', cmd: { c: 'retreat' } });
await until('word of the way out', () => ['wait', 'go'].includes(B.of('war-leave').at(-1)?.state?.s), 20000);
assert(B.of('war-leave').at(-1).state.left > 0, 'with the seconds to it');
// (asked again, it goes on, and says how long)
B.say({ k: 'ss-cmd', cmd: { c: 'retreat' } });
await until('the seconds', () => B.of('ss-why').filter(m => /(jumps|retreat) in \d+ s/.test(m.t)).length > 1, 20000);
assert(!B.of('ss-why').some(m => /stays/.test(m.t)));
B.order({ c: 'leave' });
assert(B.shut, 'the window closes at once');
assert.equal(battles.retreatFrom(B.id), p, 'the map says that they are leaving');
await until('the battle to say so too', () => [...battles.on.values()].some(x => x.going.has(B.id)), 20000);
await until('the fleet out', () => !battles.view(B.c)?.inside && !B.c.fleets().some(f => f.planet === p && !f.leg), 120000);
assert(B.c.state.nids.length <= had.length && B.c.state.xp >= xp);
assert.equal(battles.retreatFrom(B.id), null, 'and no more once they are out');
assert(!zones.at(p) || !zones.at(p).running?.nids.some(n => had.includes(n)), 'the battle has them no more');
assert(seats.events.some(e => e.kind === 'fought' && e.to === B.id));
// (decision 369: their ships took the damage along)
const damaged = B.c
  .fleets()
  .flatMap(f => f.units)
  .filter(u => u.kept);
assert(damaged.every(u => u.kept.hull > 0 && u.kept.hull <= 1));
console.log(`     ${damaged.length} of them damaged: ${damaged.map(u => u.kept.hull)}`);
console.log(`ok   who leaves takes the fleet along (${B.c.fleets().flatMap(f => f.units).length} of ${had.length} got away)`);

// ---- 5. a lost connection: back in time, and not ---------------------------------------------------------------------------------
if (zones.at(p)?.running) {
  A.leave();
  A.open = null;
  A.join(11);
  await until('the prompt to come back', () => battles.view(A.c)?.inside);
  // (back on the map: the clock that takes the fleet out stops)
  {
    const t0 = performance.now();
    await until('longer than the clock', () => performance.now() - t0 > 2500);
    assert(battles.view(A.c).inside && !battles.view(A.c).leaving, 'whoever is back keeps their fleet there');
    // gone again without having opened the battle: the clock runs again
    const B0 = [...battles.on.values()][0];
    A.leave();
    assert(B0.away.has(A.id));
    B0.away.clear();
    B0.ready.delete(A.id);
    battles.lost(11, A.id);
    assert(!B0.away.has(A.id), 'a fleet whose player never chose to fight stays');
    B0.ready.add(A.id);
    battles.lost(11, A.id);
    A.join(11);
    battles.tick();
    assert(!B0.away.has(A.id));
    // answers that something newer has overtaken
    B0.leaving.set(A.id, battles.asked + 5);
    battles.hear(B0.entry, { k: 'seated', peer: 11, id: A.id, ok: true, n: battles.asked + 4 });
    assert(B0.leaving.has(A.id) && !B0.open.has(A.id), 'leaving was asked last');
    battles.hear(B0.entry, { k: 'seated', peer: 77, id: A.id, ok: true, n: battles.asked + 6 });
    assert(!B0.leaving.has(A.id) && !B0.open.has(A.id), 'staying was, by a window that is gone');
  }
  A.order({ c: 'fight' });
  await until('the window again', () => A.open?.me === 11);
  assert.equal(battles.view(A.c).leaving, false);
  C.leave();
  await until(
    'their fleet to go',
    () => !battles.on.size || [...battles.on.values()][0].leaving.has(C.id) || !battles.battleOf(C.id),
    20000
  );
  console.log('ok   a lost connection has a while to come back, then the fleet leaves');
}

// ---- decision 360: the map leaves out what a battle has cost already ------------------------------------------------------------------
if (battles.on.size) {
  const [B0] = battles.on.values(),
    zone = zones.at(p),
    lead = A.c.state.flagshipNid,
    onMap = () => {
      let common = null;
      const { publish } = seats.publisher;
      seats.publisher.publish = async (peer, state) => void (common = state.common);
      seats.publish(performance.now() + 1e6);
      seats.publisher.publish = publish;
      seats.next = 0;
      return Object.values(common.galaxy.fleets.by).flatMap(f => f.units.map(u => u[3].nid));
    },
    [x] = foe.units;
  battles.hear(B0.entry, { k: 'fallen', nids: [x.nid, lead] });
  assert.deepEqual(zone.running.lost, [x.nid, lead]);
  const shown = onMap();
  assert(!shown.includes(x.nid), 'a ship lost in the battle is off the map');
  assert(shown.includes(lead), "a commander's flagship stays until it is over");
  assert(
    g.fleets.some(f => f.units.includes(x)),
    'the galaxy itself waits for the result'
  );
  delete zone.running.lost;
  assert(onMap().includes(x.nid));
  zone.running.lost = undefined;
}
let reported = false;
{
  const hear = battles.hear.bind(battles);
  battles.hear = (entry, m) => ((reported ||= m.k === 'fallen' && m.nids.length > 0), hear(entry, m));
}

// ---- decision 387: with nobody in it, and nobody watching, a battle goes on faster -----------------------------------------------------
if (battles.on.size) {
  const [B0] = battles.on.values(),
    { send } = B0.entry,
    said = [],
    [inside, open, coming] = [B0.inside, B0.open, B0.coming],
    look = () => (battles.tick(), said.splice(0));
  B0.entry.send = m => (m.k === 'pace' ? said.push(m.n) : send(m));
  Object.assign(B0, { inside: new Set(), open: new Map(), coming: new Map(), pace: 1 });
  assert.deepEqual(look(), [4]);
  assert.deepEqual(look(), [], 'told once');
  B0.open.set('watch-x', 99);
  assert.deepEqual(look(), [1], 'somebody watches');
  Object.assign(B0, { inside, open, coming });
  look();
  B0.entry.send = send;
}

// ---- 6. the end -------------------------------------------------------------------------------------------------------------------
for (const x of battles.on.values()) x.entry.send({ k: 'rush' });
await until('the end', () => !battles.on.size, 300000);
assert(!zones.at(p)?.running, 'the battle is over');
assert(reported, 'the battle told its losses as they came');
{
  const e = seats.events.findLast(e => e.kind === 'fought' && e.to === A.id),
    { foughtText } = await import('../public/js/game/war/multiside.js');
  assert(!/without your orders/.test(foughtText('X', e.args[1], e.args[2], e.args[3], f => f)), 'they commanded it');
  // (decision 372: who won, and what becomes of the world)
  const told = foughtText('X', e.args[1], e.args[2], e.args[3], f => f, e.args[4]);
  // (nothing of the ships when they were told before that all are lost: decision 429)
  assert.match(
    told,
    /^Victory at X! ((You have \d+ of \d+ ships? left|Your \d+ ships? there w\w+ lost)\. )?(X is yours|X is about to|More ships of|X still belongs)/
  );
  console.log('     told: ' + told);
}
assert(!foe.units.some(u => g.fleets.some(f => f.planet === p && !f.leg && f.units.includes(u))), 'the beaten side is gone');
// (the third side is in the result: beaten and gone, or the one that holds the orbit)
{
  const here = f => f.units.some(u => g.fleets.some(x => x.planet === p && !x.leg && x.units.includes(u)));
  assert(!(here(third) && here(ally)), 'one side is left');
}
assert(ally.units.some(u => g.fleets.some(f => f.units.includes(u))));
const all = g.fleets.flatMap(f => f.units);
assert.equal(new Set(all).size, all.length, 'no ship is in two fleets');
assert(A.c.state.stats.battles >= 1 && A.c.state.stats.won >= 1, 'the winner has the experience');
{
  // it counts for the side's missions (ai/missions.js), whether or not the side has thought since
  const { missions } = game.ai.sides.get(A.c.faction.toUpperCase()),
    part = missions?.list.some(m => m.who[A.c.state.id]) || A.c.state.missions > 0;
  assert(part || A.c.state.fights?.some(f => f.won), 'and a part in the missions');
}
assert(seats.events.some(e => e.kind === 'fought' && e.to === A.id));
// (decision 391, who dealt a loss, is tested in test-war-squadrons.mjs: here it is chance whether any ship dies while a page looks on)
assert(A.of('war-kill').every(m => m.t > 0 && m.b >= 0));
assert.equal(battles.dropped, 0 + madeUp, 'nothing a page says in earnest is dropped');
console.log('PASS: players fight the battles of a hosted war');
battles.stop();
process.exit(0);
