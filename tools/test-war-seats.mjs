// Galactic War fork (GPL-3.0-or-later): players in a hosted war (war/warseats.mjs): joining, their orders and nobody else's, the
// stream they get, coming back, and the war's save. Needs the game and Remake; without them only the wire's own part runs.
import { foughtText } from '../public/js/game/war/multiside.js';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { packArgs, packFleets, unpackArgs, unpackFleets } from '../public/js/game/war/seatwire.js';

{
  const g = { planets: [{ index: 0 }, { index: 1 }] },
    out = JSON.parse(JSON.stringify(packArgs(g, ['aim', g.planets[1], { from: g.planets[0], n: [1, undefined] }, undefined])));
  assert.deepEqual(out, ['aim', { $p: 1 }, { from: { $p: 0 }, n: [1, null] }, null]);
  const back = unpackArgs(g, out);
  assert.equal(back[1], g.planets[1]);
  assert.equal(back[2].from, g.planets[0]);
  assert.equal(back[3], undefined, 'a missing argument keeps its default');
  const fleets = [{ nid: 7 }, { nid: 3 }];
  assert.deepEqual(unpackFleets(packFleets(fleets)), fleets, 'fleets keep their order');
}

const { bootWar, gamePath } = await import('../war/headless.mjs');
const mod = process.env.SWR_REMAKE || 'C:/Program Files (x86)/Steam/steamapps/workshop/content/32470/3372762649';
let installed = existsSync(mod);
try {
  gamePath();
} catch {
  installed = false;
}
if (!installed) {
  console.log('skipped the war itself: no game install or no Remake at', mod);
} else {
  const { WarSeats, seatId } = await import('../war/warseats.mjs');
  const { CampaignSubscriber } = await import('../public/js/game/campaignstream.js');
  const { queueAIProduction } = await import('../public/js/game/galacticproduction.js');
  const { stampIds } = await import('../public/js/game/galaxy.js');
  /** The host's end of the connections, and pages at the other. */
  const wires = () => {
    const on = {},
      pages = new Map();
    return {
      pages,
      admitted: new Set(),
      on: (ev, fn) => (on[ev] = fn),
      send: (peer, m) => pages.get(peer)?.(JSON.parse(JSON.stringify(m))),
      admit(peer) {
        this.admitted.add(peer);
      },
      kick() {},
      up: (peer, m) => on.message(peer, JSON.parse(JSON.stringify(m))),
      leave: peer => on.leave(peer)
    };
  };
  const join = (session, peer, token) => {
    const page = { got: [], state: null };
    const sub = new CampaignSubscriber(
      m => session.up(peer, m),
      s => (page.state = s)
    );
    session.pages.set(peer, m => (m.k === 'campaignState' ? sub.receive(m) : page.got.push(m)));
    session.up(peer, { k: 'hello', war: 1, token });
    page.order = o => session.up(peer, { k: 'war-order', o });
    page.settled = () => new Promise(r => setTimeout(r, 60)).then(() => sub.queue);
    page.events = kind => page.state.personal.events.filter(e => e.kind === kind);
    return page;
  };
  const show = async (seats, ...pages) => {
    seats.next = 0;
    seats.publish();
    for (const p of pages) await p.settled();
  };

  const war = await bootWar({ mod, holdSeconds: 30 });
  const { game, galaxy: g } = war;
  const net = wires(),
    seats = new WarSeats(war, net);
  const A = 'player-a-token-0001',
    B = 'player-b-token-0002';

  // who only watches (decision 336): the whole war, no seat, no orders; and never from afar
  {
    const w = { got: [], state: null },
      sub = new CampaignSubscriber(
        m => net.up(7, m),
        s => (w.state = s)
      );
    net.pages.set(7, m => (m.k === 'campaignState' ? sub.receive(m) : w.got.push(m)));
    net.peers = new Map([[7, { ws: { remote: true } }]]);
    net.up(7, { k: 'hello', war: 1, watch: true, token: A });
    assert.equal(w.got[0].k, 'refuse');
    assert.equal(seats.peers.size, 0);
    net.peers = new Map();
    net.up(7, { k: 'hello', war: 1, watch: true, token: A });
    assert.notEqual(seats.peers.get(7).id, seatId(A), 'the same browser may play as well');
    assert.equal(seats.online().size, 0, 'nobody who plays');
    const { refused } = seats.stats;
    net.up(7, { k: 'war-order', o: { c: 'place', faction: 'Empire', type: 'Victory_Destroyer' } });
    net.up(7, { k: 'war-order', o: { c: 'say', text: 'hello' } });
    net.up(7, { k: 'war-order', o: { c: 'watch', n: 5 } });
    assert.equal(seats.stats.refused, refused + 2);
    assert.deepEqual(seats.events.findLast(e => e.kind === 'said')?.args.slice(0, 2), ['The host', 'hello'], 'but they may talk');
    net.leave(7);
    net.up(7, { k: 'hello', war: 1, watch: true, token: A, name: ' <Ad\u0007miral>' + 'x'.repeat(50) });
    net.up(7, { k: 'war-order', o: { c: 'say', text: 'again' } });
    const [named] = seats.events.findLast(e => e.kind === 'said').args;
    assert.ok(/^Ad miral x+ \(host\)$/.test(named) && named.length === 32 + 7, 'under the name they gave: ' + named);
    assert.ok(!JSON.stringify(seats.events.filter(e => e.kind === 'said')).includes(seatId(A)), 'and nobody learns which player that is');
    assert.equal(game.seats.size, 0);
    seats.next = 0;
    seats.publish();
    await new Promise(r => setTimeout(r, 60));
    await sub.queue;
    assert.deepEqual([w.state.personal.seat, w.state.personal.battle], [null, { watch: [] }]);
    net.leave(7);
    net.pages.delete(7);
  }

  // before joining nothing is heard
  net.pages.set(9, () => {});
  net.up(9, { k: 'war-order', o: { c: 'place', faction: 'Empire', type: 'Victory_Destroyer' } });
  net.up(9, { k: 'hello', war: 1, token: 'short' });
  assert.equal(seats.peers.size, 0);
  assert.equal(game.seats.size, 0);

  const a = join(net, 1, A),
    b = join(net, 2, B);
  await show(seats, a, b);
  assert.equal(a.got[0].k, 'war-welcome');
  assert.equal(a.got[0].id, seatId(A));
  assert.ok(!JSON.stringify([a.got, a.state]).includes(B) && !JSON.stringify(b.state).includes(A), "nobody is shown another's token");
  assert.equal(a.state.personal.seat, null, 'no seat before a flagship is picked');
  assert.equal(unpackFleets(a.state.common.galaxy.fleets).length, g.fleets.length);
  assert.equal(a.state.common.war.ai.shroud, null);
  assert.ok(
    !('vong' in a.state.common.war.ai) && !('storyLua' in a.state.common.galaxy) && !('ai' in a.state.common.galaxy),
    'secrets stay here'
  );

  // the hidden event: set loose but not awake yet, the stream says nothing of it (nor its name, ever)
  const real = game.ai.centerpoint;
  game.ai.centerpoint = { battles: 2, next: 0, dark: true, repair: null, aim: null, free: 5, woke: 6, omen: 1, beaten: { at: 7 } };
  await show(seats, a);
  assert.deepEqual(Object.keys(a.state.common.war.ai.centerpoint).sort(), ['aim', 'battles', 'dark', 'next', 'repair']);
  assert.deepEqual(Object.keys(a.state.common.war.ai).sort(), [
    'centerpoint',
    'chains',
    'ending',
    'era',
    'katana',
    'malevolence',
    'reap',
    'shroud',
    'study', // (what Mar Tuuk has learned: his card says it)
    'time'
  ]);
  assert.equal(a.state.common.war.veiled, null);
  assert.ok(!JSON.stringify([a.got, a.state]).includes(String.fromCharCode(65, 98, 101, 108, 111, 116, 104)));
  if (real === undefined) delete game.ai.centerpoint;
  else game.ai.centerpoint = real;

  // two commanders of one faction, then what they may not be
  a.order({ c: 'place', faction: 'Empire', type: 'Star_Destroyer_II', name: 'Ada' }); // not at this tech
  a.order({ c: 'place', faction: 'Hapes_Consortium', type: 'Battledragon_E' });
  assert.equal(game.seats.size, 0);
  a.order({ c: 'place', faction: 'Empire', type: 'Victory_Destroyer', name: 'Ada <b>' });
  b.order({ c: 'place', faction: 'Empire', type: 'Procursator', name: 'Ben' });
  const ca = game.seats.get(seatId(A)),
    cb = game.seats.get(seatId(B));
  assert.ok(ca && cb && ca.fleet() && cb.fleet());
  assert.equal(ca.name, 'Ada b');
  assert.notEqual(ca.lane, cb.lane);
  game.mergeFleets();
  assert.notEqual(ca.fleet(), cb.fleet(), 'two commanders over one world keep two fleets');
  assert.equal(ca.fleets().length, 1);
  // a page reads its own side's goals; of the others', the CIS's find and its way among them, only how many are met
  game.ai.chains = {
    ...game.ai.chains,
    CIS: { ...game.ai.chains.CIS, way: 'east', forge: 5, checks: [{ label: 'a secret', done: true }] }
  };
  game.ai.chains.EMPIRE = { ...game.ai.chains.EMPIRE, checks: [{ label: 'Hold 40 worlds', done: false }] };
  await show(seats, a, b);
  assert.equal(a.state.personal.seat.name, 'Ada b');
  assert.equal(b.state.personal.seat.name, 'Ben');
  assert.deepEqual(a.state.common.war.ai.chains.CIS.checks, [{ done: true }]);
  assert.equal(a.state.personal.chain.checks[0].label, 'Hold 40 worlds');
  assert.ok(!/a secret|"forge"|"way"/.test(JSON.stringify(a.state)));
  assert.equal(b.state.common.war.players.length, 2);
  assert.equal(a.events('refused').length, 2, 'told of the two refusals');
  assert.equal(b.events('refused').length, 0, "not of another's");
  assert.equal(b.events('came').length, 2);

  // portraits (decision 351): a picked one is a name everyone gets; an uploaded one goes to everyone else as a small picture
  {
    const url = 'data:image/webp;base64,' + 'A'.repeat(200),
      refused = o => {
        const n = seats.stats.refused;
        a.order(o);
        return seats.stats.refused > n;
      },
      faces = p => p.got.filter(m => m.k === 'war-face');
    a.order({ c: 'avatar', ref: 'stock:imperial-officer-female-01' });
    await show(seats, a, b);
    assert.equal(b.state.common.war.players.find(p => p.id === seatId(A)).avatar, 'stock:imperial-officer-female-01');
    a.order({ c: 'avatar', ref: 'https://example.com/x.png' });
    assert.equal(game.seats.get(seatId(A)).state.avatar, null, 'no address of elsewhere');
    a.order({ c: 'avatar', ref: 'local:abc123' });
    assert.ok(refused({ c: 'face', ref: 'local:other', url }), 'only for the portrait they have');
    for (const bad of [
      'https://example.com/x.png',
      'data:image/svg+xml;base64,AAAA',
      url + '"onerror="x',
      'data:image/webp;base64,' + 'A'.repeat(50000)
    ])
      assert.ok(refused({ c: 'face', ref: 'local:abc123', url: bad }), bad.slice(0, 40));
    assert.ok(!refused({ c: 'face', ref: 'local:abc123', url }));
    assert.deepEqual(faces(b), [{ k: 'war-face', id: seatId(A), ref: 'local:abc123', url }]);
    assert.equal(faces(a).length, 0);
    assert.ok(refused({ c: 'face', ref: 'local:abc123', url: url + 'AAAA' }), 'not one after another');
    b.order({ c: 'avatar', ref: 'local:abc123' });
    assert.notEqual(game.seats.get(seatId(B)).state.avatar, 'local:abc123', "nor under another's name");
    const late = join(net, 5, 'player-late-token-05');
    assert.equal(faces(late).length, 1, 'who comes later gets it too');
    net.leave(5);
    net.pages.delete(5);
    for (const P of seats.peers.values()) P.orders = 0; // (the limit on orders in a second is tested further on)
  }

  // the chat's channels (decision 337): the stream carries a line to whom it is meant for, and nobody else
  {
    const said = x => x.events('said').map(e => e.args[1]);
    a.order({ c: 'say', text: 'to all <b>' });
    a.order({ c: 'say', text: 'to ours', to: 'mapFaction' });
    cb.state.faction = 'RebelAlliance';
    a.order({ c: 'say', text: 'not to theirs', to: 'faction' });
    cb.state.faction = 'Empire';
    const { refused } = seats.stats;
    for (const to of ['battle', 'battleFaction', 'constructor', 'nonsense', {}]) a.order({ c: 'say', text: 'nowhere', to });
    assert.equal(seats.stats.refused, refused + 5, 'no battle, no such channel');
    seats.events = seats.events.filter(e => e.kind !== 'refused');
    await show(seats, a, b);
    assert.deepEqual(said(b), ['to all  b', 'to ours']);
    assert.deepEqual(said(a), ['to all  b', 'to ours', 'not to theirs']);
  }

  // orders: their own fleet only
  const { humanPath } = await import('../public/js/game/fleets.js');
  const from = ca.fleet().planet,
    ref = f => ['n', f.nid],
    ways = g.planets
      .filter(p => p.index !== from && !p.background && p.owner === 'Empire')
      .map(p => [p.index, game.asFaction('Empire', () => humanPath(g, ca.fleet(), p.index))]),
    [to, path] = ways.find(([, w]) => w?.length) || [];
  assert.ok(path?.length, 'a way there');
  const refusedBefore = seats.stats.refused;
  b.order({ c: 'move', f: ref(ca.fleet()), to, path });
  assert.equal(ca.fleet().planet, from, "B can't move A's fleet");
  const ai = g.fleets.find(f => f.owner === 'Empire' && !f.leg && f !== ca.fleet() && f !== cb.fleet());
  b.order({ c: 'move', f: ref(ai), to, path });
  assert.ok(!ai.leg, 'nor the Global AI’s');
  for (const o of [{ c: 'cheat' }, { c: 'save' }, { c: 'popcaps' }, { c: 'setSpeed' }, { c: 'constructor' }, null, 7]) b.order(o);
  for (const id of ['constructor', '__proto__', 'toString']) {
    b.order({ c: 'perk', id });
    b.order({ c: 'fit', id, slot: 0 });
    b.order({ c: 'skill', tree: id, option: 0 });
  }
  b.order({ c: 'move', f: ref(cb.fleet()), to: 1e9, path: [1e9] });
  b.order({ c: 'move', f: ref(cb.fleet()), to, path: ['x'] });
  assert.ok(!cb.fleet().leg);
  assert.ok(seats.stats.refused > refusedBefore);
  assert.equal(game.speed, 1);

  // building: each with their own credits, in their own lane; an order of the AI's or another's can't be cancelled
  ca.state.credits = cb.state.credits = 100000;
  const yard = ca.yard(),
    type = ca.options(yard, 'space')[0];
  if (type) {
    a.order({ c: 'build', p: yard.index, type: type.name });
    const mine = yard.production.space.find(q => ca.ordered(q));
    assert.ok(mine, 'A builds');
    assert.ok(!cb.ordered(mine));
    assert.equal(cb.state.credits, 100000);
    assert.ok(ca.state.credits < 100000);
    await new Promise(r => setTimeout(r, 1100 - (performance.now() % 1000))); // (past the orders-a-second limit)
    b.order({ c: 'cancel', p: yard.index, id: mine.orderId });
    assert.ok(yard.production.space.includes(mine), "B can't cancel it");
    const theirs = queueAIProduction(g, yard.index, 'Empire', type);
    a.order({ c: 'cancel', p: yard.index });
    assert.ok(!theirs || yard.production.space.includes(theirs));
    await show(seats, a);
    assert.ok(
      a.state.common.galaxy.planets[yard.index].production.space.some(q => q.lane === ca.lane),
      'the page sees it'
    );
    a.order({ c: 'cancel', p: yard.index, id: mine.orderId });
    assert.equal(ca.state.credits, 100000, 'and is refunded');
  }

  // selling: their own ships only, and the player gets the credits (decision 330)
  {
    const f = ca.fleet(),
      extra = { type: ca.flagshipRecord().type, owner: f.owner };
    f.units.push(extra);
    stampIds(g);
    ca.state.nids = [...ca.state.nids, extra.nid];
    const [had, others] = [ca.state.credits, cb.state.credits];
    await new Promise(r => setTimeout(r, 1100 - (performance.now() % 1000)));
    b.order({ c: 'sell', n: extra.nid });
    a.order({ c: 'sell', n: ca.state.flagshipNid });
    a.order({ c: 'sell', n: 'x' });
    a.order({ c: 'sell' });
    assert.ok(f.units.includes(extra) && ca.flagshipRecord(), "nobody sells another's ship, nor a flagship");
    a.order({ c: 'sell', n: extra.nid });
    assert.ok(!f.units.includes(extra), 'A sells one');
    assert.ok(ca.state.credits > had && cb.state.credits === others, 'and has the credits');
  }

  // a move goes, and only that fleet
  a.order({ c: 'move', f: ref(ca.fleet()), to, path });
  assert.ok(ca.fleet().leg, 'A flies');
  assert.ok(!cb.fleet().leg);
  for (let i = 0; i < 3; i++) await war.step();
  await show(seats, a, b);
  assert.ok(a.state.common.galaxy.time > 0);
  assert.equal(b.state.common.galaxy.time, a.state.common.galaxy.time);
  assert.ok(b.state.common.galaxy.fleets.by[ca.fleet().nid].leg, 'B sees A fly');

  // the war's news reaches both; a drain only the one drained
  game.warReaper('lost', undefined, 'Sith');
  game.warReaper('drain', g.planets[to], 'Sith', cb.state);
  await show(seats, a, b);
  const news = p => p.events('notice').map(e => e.args.slice(0, 2).join());
  assert.ok(news(a).includes('warReaper,lost') && news(b).includes('warReaper,lost'));
  assert.ok(!news(a).includes('warReaper,drain') && news(b).includes('warReaper,drain'));

  // pazaak: the house pays only a stake that lies on the table
  ca.state.credits = 5000;
  a.order({ c: 'paid' });
  assert.equal(ca.state.credits, 5000);
  a.order({ c: 'stake', n: 1000 });
  assert.equal(ca.state.credits, 4000);
  a.order({ c: 'paid' });
  a.order({ c: 'paid' });
  assert.equal(ca.state.credits, 5950);

  // leaving and coming back: the same commander, whose fleet stayed in the war
  net.leave(1);
  assert.equal(seats.peers.size, 1);
  assert.ok(ca.fleet());
  const again = join(net, 3, A);
  await show(seats, again, b);
  assert.equal(again.got[0].faction, 'Empire');
  assert.equal(again.state.personal.seat.flagshipNid, ca.state.flagshipNid);
  assert.equal(again.events('notice').length, 0, 'old news is not told again');
  assert.equal(b.state.common.war.players.filter(p => p.online).length, 2);
  // the same player from a second window: the first is let go
  const second = join(net, 4, A);
  assert.equal(again.got.at(-1).k, 'refuse');
  assert.ok(seats.peers.has(4) && !seats.peers.has(3));
  await show(seats, second);

  // the missions told so far come with the stream, so that who joins later has the same log; nothing of them before
  assert.deepEqual(second.state.common.war.log, {});
  game.warCenterpoint('broken', g.planets[3], { risk: 0 });
  game.warOmen(0);
  game.warOmen(2);
  game.warVong('beaten', null, {}); // (they never came)
  await show(seats, second);
  const told = { WAR_STATION: { what: 'station', done: false }, WAR_MAW: { what: 'maw_2', done: false } };
  assert.deepEqual(second.state.common.war.log, told);
  {
    const { loggedSoFar, matchMissions, warMissions } = await import('../public/js/game/war/omens.js');
    let rung = 0;
    const page = { me: 'Empire', setup: {}, story: { storyGoals: [], storyGoalId: 0 }, notifyStoryGoal: () => rung++ };
    matchMissions(page, told);
    assert.deepEqual(
      warMissions(page)
        .map(x => x.tag)
        .sort(),
      ['WAR_MAW', 'WAR_STATION']
    );
    matchMissions(page, told);
    assert.equal(rung, 2, 'said once each');
    matchMissions(page, { ...told, WAR_STATION: { what: 'station', done: true } });
    assert.deepEqual(
      warMissions(page).map(x => x.tag),
      ['WAR_MAW']
    );
    assert.equal(rung, 2);
    // damaged again while the page was away; and what is long done is logged without a word
    matchMissions(page, told);
    assert.equal(warMissions(page).length, 2);
    assert.equal(rung, 3);
    matchMissions(page, { WAR_VONG: { what: 'vong', done: true } });
    assert.deepEqual(
      page.story.storyGoals.map(x => [x.tag, x.completed]),
      [['WAR_VONG', true]],
      'the host went back to another war'
    );
    assert.equal(rung, 3);
    matchMissions(page, undefined);
    assert.equal(page.story.storyGoals.length, 1);
    // a side picked on the start screen has its own leader's words
    const picks = { ...page, human: { factionName: 'Empire' }, warLink: {}, story: { storyGoals: [], storyGoalId: 0 } };
    matchMissions(picks, told);
    const said = rung;
    picks.me = 'RebelAlliance';
    matchMissions(picks, told);
    assert.equal(rung, said, 'and they are no news');
    assert.ok(warMissions(picks).length === 2 && warMissions(picks).every(x => x.name.endsWith('_REBELALLIANCE')));
    // a save from before the log was kept
    assert.deepEqual(loggedSoFar({ centerpoint: { dark: true, omen: 3 } }), told);
    assert.deepEqual(loggedSoFar({ centerpoint: { dark: false, omen: 0 }, vong: { due: 5 } }), {});
    assert.deepEqual(loggedSoFar({ vong: { came: 1, over: 2 } }), { WAR_VONG: { what: 'vong', done: true } });
  }

  // the save keeps the seats
  let save = null;
  for (let i = 0; i < 300 && !(save = war.save()); i++) await war.step();
  save = JSON.parse(JSON.stringify(save));
  assert.ok(!JSON.stringify(save.seats).includes(A));
  const later = await bootWar({ mod, restore: save }),
    back = later.game.seats.get(seatId(A));
  assert.equal(back.name, 'Ada b');
  assert.equal(back.state.credits, ca.state.credits);
  assert.deepEqual(later.galaxy.warLog, told, 'and the missions');
  assert.deepEqual(back.state.nids, ca.state.nids);
  assert.ok(back.fleet(), 'the fleet is there');
  assert.notEqual(back.fleet(), later.game.seats.get(seatId(B)).fleet());

  // two players on opposing sides meet: the fight is settled when the zone's time is up, and each hears of their own ships
  const c = join(net, 5, 'player-c-token-0003');
  c.order({ c: 'place', faction: 'Rebel', type: 'x' });
  assert.equal(game.seats.size, 2);
  const { FLAGSHIPS } = await import('../public/js/game/war/commander.js');
  const rebel = g.players.find(p => /^rebel/i.test(p.faction)).faction;
  for (const type of [FLAGSHIPS[rebel.toUpperCase()]].flat(3))
    c.order({ c: 'place', faction: rebel, type: type?.name ?? type, name: 'Cal' });
  const cc = game.seats.get(seatId('player-c-token-0003'));
  assert.ok(cc?.fleet(), 'a commander of the other side');
  // (the least defended world of the Empire's without the other player)
  const guard = p => g.fleets.reduce((n, f) => n + (!f.leg && f.planet === p.index ? f.units.length : 0), 0),
    where = g.planets
      .filter(p => !p.background && p.owner === 'Empire' && p.index !== cb.fleet().planet)
      .sort((x, y) => guard(x) - guard(y))[0].index;
  for (const who of [ca, cc]) Object.assign(who.fleet(), { planet: where, leg: null, path: [], dest: -1, pos: null });
  game.battles.arrive(cc.fleet(), where);
  const heard = p => seats.events.filter(e => e.kind === 'fought' && e.to === p.state.id);
  let zone = false;
  for (let i = 0; i < 3000 && !heard(ca).length; i++) {
    await war.step();
    zone ||= [...game.warZones.zones.values()].some(z => z.p === where);
  }
  assert.ok(zone, 'they meet in a conflict zone');
  for (const who of [ca, cc]) {
    const [e] = heard(who);
    assert.equal(e?.args[0], where);
    assert.equal(e.args[1], 1, 'the one ship each brought');
    assert.ok(e.args[3].sides.length >= 2 && e.args[3].sides.includes(e.args[3].won), 'who fought, and who won');
    assert.match(
      foughtText('X', 1, e.args[2], e.args[3], f => f),
      /settled without your orders.* fought\. Winner: /
    );
    assert.equal(!!who.fleet(), e.args[2] > 0, 'whose fleet is lost is without one');
  }
  assert.ok(!ca.fleet() || !cc.fleet() || ca.fleet().planet !== cc.fleet().planet, 'they are not left over one world');
  assert.equal(heard(cb).length, 0);
  assert.ok(cb.fleet());
}
console.log('ok');
