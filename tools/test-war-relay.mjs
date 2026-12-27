// Galactic War fork (GPL-3.0-or-later): the relay (war/relay.mjs) with a host's link (war/hostlink.mjs) and the game page's own
// network code (net.js) at either end: the list, joining, large messages, passwords, versions, who may host a code, the host going
// and coming back, and the limits. Needs no game.
import assert from 'node:assert/strict';
import net from 'node:net';
import { Relay, startRelayServer, cleanMeta, codeOf, netsOf, LIMITS } from '../war/relay.mjs';
import { BattleSession, startRelay } from '../war/battlerelay.mjs';
import { HostLink } from '../war/hostlink.mjs';
import { buildMark, modMark } from '../war/version.mjs';
import { protectRoom, startRoomLogin } from '../public/js/roompassword.js';

const wait = ms => new Promise(r => setTimeout(r, ms));
async function until(what, why) {
  for (let i = 0; i < 400; i++) {
    const v = what();
    if (v) return v;
    await wait(10);
  }
  assert.fail('waited in vain: ' + why);
}

const relay = await startRelayServer({ port: 0 }),
  address = 'http://localhost:' + relay.port;
globalThis.location = { hostname: 'localhost', search: '?lobby=' + address };
const { NetSession } = await import('../public/js/net.js');
globalThis.addEventListener ??= () => {};
globalThis.removeEventListener ??= () => {};
const { WarSeats } = await import('../war/warseats.mjs');

const list = async () => (await fetch(address + '/lobbies')).json(),
  OWNER = 'a'.repeat(48),
  ROOM = codeOf(OWNER);
/** The doorkeeper of a war, without a war behind it. */
const seatsOf = (session, access) => {
  const s = Object.create(WarSeats.prototype);
  Object.assign(s, {
    session,
    access,
    logins: { minute: 0, all: 0, by: new Map(), open: new Set() },
    peers: new Map(),
    faces: new Map(),
    sequence: 0,
    war: { setup: {} },
    g: { warSeats: {}, planets: [] }
  });
  s.publisher = { connect() {}, connections: new Map() };
  session.on('message', (p, m) => (m.k === 'hello' ? s.hello(p, m) : session.send(p, { k: 'echo', m })));
  session.on('leave', p => s.left(p));
  return s;
};
const page = async (room = ROOM) => {
  const net = new NetSession(),
    p = { net, got: [], ended: false, say: m => net.send(0, m), saw: k => p.got.find(m => m.k === k) };
  net.on('message', (from, m) => p.got.push(m));
  for (const e of ['away', 'closed']) net.on(e, () => (p.ended = true));
  await net.connect(room, { host: false, name: 'Player' });
  return p;
};
const token = c => c.repeat(32),
  hello = (c, more) => ({ k: 'hello', war: 1, token: token(c), build: 'b1', mod: 'm1', ...more });

const session = new BattleSession(),
  access = { build: 'b1', mod: 'm1', slots: 2, lock: null },
  seats = seatsOf(session, access);
let meta = { name: 'Our war\u202e', host: 'Ann', players: 0, slots: 2, version: 'b1', mod: 'm1', locked: false, era: 3, secret: 'x' };
let link = new HostLink({ session, address, room: ROOM, owner: OWNER, meta: () => meta });

// ---- the list ----
await until(() => relay.relay.rooms.get(ROOM)?.meta, 'the war in the list');
let [entry] = await list();
assert.equal(entry.id, ROOM);
assert.equal(entry.name, 'Our war', 'no characters that turn text around');
assert.equal(entry.secret, undefined, 'only what the list is for');
assert.equal(cleanMeta('x'), null);
meta = null;
link.list();
await until(() => !relay.relay.rooms.get(ROOM).meta, 'the war off the list');
assert.deepEqual(await list(), []);

// ---- joining, by code though it isn't listed ----
const a = await page();
a.say({ k: 'war-order', o: {} });
a.say(hello('a'));
await until(() => a.saw('war-welcome'), 'a let in');
assert.equal(a.got.length, 1, 'nothing before the greeting was heard');
a.say({ k: 'chat', text: 'höi "there"\n' });
assert.equal((await until(() => a.saw('echo'), 'an answer')).m.text, 'höi "there"\n');
// a galaxy's worth of text goes through whole, down and up
const big = 'é"\\x'.repeat(400000);
session.send([...session.peers.keys()][0], { k: 'big', big });
assert.equal((await until(() => a.saw('big'), 'a big message')).big, big);
a.got.length = 0;
a.say({ k: 'up', big: big.slice(0, 90000) });
assert.equal((await until(() => a.saw('echo'), 'a big message up')).m.big.length, 90000);

// every message passed on counts once
const counted = relay.relay.today.bytes,
  P = [...session.peers.values()][0],
  sent = P.sent;
session.send([...session.peers.keys()][0], { k: 'big', big });
await until(() => a.got.filter(m => m.k === 'big').length === 1, 'it again');
const once = P.sent - sent;
assert.ok(relay.relay.today.bytes - counted < once * 1.05, `${relay.relay.today.bytes - counted} counted for ${once}`);

// ---- another version, and a full war ----
for (const [m, why] of [
  [hello('b', { build: 'old' }), /version of Galactic/],
  [hello('b', { mod: undefined }), /version of the Remake/]
]) {
  const p = await page();
  p.say(m);
  assert.match((await until(() => p.saw('refuse'), 'a refusal')).why, why);
  await until(() => p.ended, 'the refused are let go');
}
const b = await page();
b.say(hello('b'));
await until(() => b.saw('war-welcome'), 'b let in');
const c = await page();
c.say(hello('c'));
assert.match((await until(() => c.saw('refuse'), 'no place left')).why, /full/);
await until(() => c.ended, 'c let go'); // (who waits at the door counts, four from one address)
b.net.close();
await until(() => seats.peers.size === 1, 'the host hears b leave');

// ---- a password: asked of those who come over the relay, not on the host's own computer ----
access.lock = await protectRoom(ROOM, 'sesame');
// (guesses are counted by the clock's minute: none begins while these are)
while (new Date().getSeconds() >= 54) await wait(200);
const knock = async (c, password) => {
  const p = await page(),
    login = password && (await startRoomLogin(password));
  p.say(hello(c, { login: login?.login }));
  if (login) p.say(hello(c, { proof: login.finish((await until(() => p.saw('challenge'), 'a challenge')).response) }));
  return p;
};
assert.equal(
  (
    await until(
      (
        p => () =>
          p.saw('password')
      )(await knock('d')),
      'asked for it'
    )
  ).wrong,
  false
);
assert.equal(
  (
    await until(
      (
        p => () =>
          p.saw('password')
      )(await knock('d', 'guess')),
      'told it is wrong'
    )
  ).wrong,
  true
);
const d = await knock('d', 'sesame');
await until(() => d.saw('war-welcome'), 'd let in with the password');
assert.ok(!JSON.stringify(d.got).includes('sesame'));
access.slots = 8;
const own = await startRelay({ session, room: ROOM, port: 0 }),
  near = new WebSocket(`ws://localhost:${own.port}/session/${ROOM}?role=join`),
  heard = [];
near.onmessage = e => heard.push(e.data);
await until(() => heard.length, 'the host’s own page');
near.send(JSON.stringify({ t: 'to', to: 0, d: { m: JSON.stringify({ k: 'hello', war: 1, token: token('h') }) } }));
await until(() => heard.some(t => t.includes('war-welcome')), 'the host’s own page is let in');
// proofs nobody asked for are no tries; guessing on and on is stopped, for that address only, and its page may come back later
const L = seats.logins,
  tries = [...L.by.values()][0];
const loud = await page();
for (let i = 0; i < 10; i++) loud.say(hello('e', { proof: 'x' }));
await until(() => loud.got.length === 10, 'ten answers');
assert.ok(loud.got.every(m => m.k === 'password' && !m.wrong));
assert.equal([...L.by.values()][0], tries);
const [tag] = L.by.keys();
assert.match(tag, /^[0-9a-f]{12}$/);
Object.assign(L, { minute: Math.floor(Date.now() / 60000), all: 0 });
L.by.clear();
L.by.set('another address', 1000);
await until(
  (
    p => () =>
      p.saw('war-welcome')
  )(await knock('e', 'sesame')),
  'others guessing don’t keep e out'
);
L.by.set(tag, 1000);
const late = await page();
late.say(hello('f', { login: (await startRoomLogin('sesame')).login }));
const no = await until(() => late.saw('refuse'), 'no more guesses');
assert.match(no.why, /Wait/);
assert.equal(no.again, true);
access.lock = null;

// ---- a code is its host's ----
const thief = new HostLink({ session: new BattleSession(), address, room: ROOM, owner: 'b'.repeat(48) });
await until(() => thief.state === 'refused', 'the thief refused');
assert.match(thief.why, /another host/);
assert.equal(link.state, 'open', 'and the host unharmed');

// ---- the host goes and comes back ----
link.close();
await until(() => a.ended && d.ended, 'the players hear of it');
await until(() => session.peers.size === 1, 'only the host’s own page is left');
await assert.rejects(page(), /no such game/);
link = new HostLink({ session, address, room: ROOM, owner: OWNER, meta: () => null });
await until(() => link.state === 'open', 'the host is back');
const a2 = await page();
a2.say(hello('a'));
await until(() => a2.saw('war-welcome'), 'a back in the war');
link.close();
near.close();
session.close();
await own.close();

// ---- the relay's own limits ----
await relay.close();
const small = await startRelayServer({
    port: 0,
    limits: {
      roomsPerAddress: 1,
      socketsPerAddress: 5,
      joinsPerMinute: 1000,
      knockingPerAddress: 2,
      waiting: 1000000,
      credentials: 50,
      silent: 900,
      knocks: 3,
      room: { burst: 20000, rate: 800000 }
    }
  }),
  at = `ws://localhost:${small.port}/session/`;
const own2 = await startRelay({ session: new BattleSession(), room: 'anotherroom', port: 0 });
const raw = (path, first) => {
  const ws = new WebSocket(at + path),
    s = { ws, got: [], code: null };
  ws.onopen = () => first && ws.send(JSON.stringify(first));
  ws.onmessage = e => s.got.push(JSON.parse(e.data));
  ws.onclose = e => (s.code = e.code);
  return s;
};
const CODE = codeOf(OWNER);
const host = raw(CODE + '?role=host', { t: 'credentials', owner: OWNER });
await until(() => host.got.length, 'a host');
assert.equal(
  (
    await until(
      (
        s => () =>
          s.code && s
      )(raw(codeOf('c'.repeat(48)) + '?role=host', { t: 'credentials', owner: 'c'.repeat(48) })),
      'one room each'
    )
  ).code,
  4010
);
const shy = raw('limitroom3?role=host');
await wait(80);
small.relay.sweep();
assert.equal((await until(() => shy.code && shy, 'no key, no room')).code, 4004);
const pushy = raw(CODE + '?role=join');
await until(() => pushy.got.length, 'a player');
for (let i = 0; i < 5; i++) pushy.ws.send(JSON.stringify({ t: 'to', to: 0, d: { m: '{"k":"hello"}' } }));
assert.equal((await until(() => pushy.code && pushy, 'knocking on and on')).code, 4012);
// only so many wait at the door from one address, and they don't take the players' places
const waits = [raw(CODE + '?role=join'), raw(CODE + '?role=join')];
await until(() => waits.every(s => s.got.length), 'two at the door');
assert.equal(
  (
    await until(
      (
        s => () =>
          s.code && s
      )(raw(CODE + '?role=join')),
      'no third'
    )
  ).code,
  4010
);
for (const s of waits) s.ws.close();
await until(() => small.relay.rooms.get(CODE).players.size === 0, 'the door is free');

// what broke it once (the review of 2026-12-24): a message nested thousands deep, a message in endless empty pieces, and asking
// on and on without reading the answers
const deep = raw(CODE + '?role=join');
await until(() => deep.got.length, 'another one');
const nested = '['.repeat(7000) + ']'.repeat(7000);
deep.ws.send(`{"t":"to","to":0,"d":${nested}}`);
deep.ws.send(`{"t":"to","to":0,"d":{"m":"ok","x":${nested}}}`);
assert.deepEqual((await until(() => host.got.find(m => m.t === 'from' && m.d.m === 'ok'), 'only the text goes on')).d, { m: 'ok' });
deep.ws.close();
/** A connection by hand: [socket, ended]. */
const byHand = async (path, port = small.port) => {
  const s = net.connect(port, '127.0.0.1'),
    c = { s, ended: false };
  s.on('error', () => {});
  s.on('close', () => (c.ended = true));
  s.write(`GET ${path} HTTP/1.1\r\nHost: localhost\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Key: x\r\n\r\n`);
  await new Promise(r => (s.once('data', r), s.once('close', r)));
  return c;
};
const crumbs = await byHand(`/session/${CODE}?role=host`);
crumbs.s.write(Buffer.concat(Array(3000).fill(Buffer.from([0x01, 0x80, 0, 0, 0, 0]))));
await until(() => crumbs.ended, 'endless empty pieces');
const deaf = await byHand(`/session/${CODE}?role=join`);
deaf.s.pause();
const renew = Buffer.from('{"t":"renew"}'),
  asks = Buffer.concat(Array(20000).fill(Buffer.concat([Buffer.from([0x81, 0x80 | renew.length, 0, 0, 0, 0]), renew])));
deaf.s.write(asks);
await wait(300);
assert.ok(
  [...small.relay.sockets].every(s => s.ws.socket.writableLength <= 1000000),
  'answers don’t pile up'
);
deaf.s.destroy();
// an address nobody can read ends neither kind of server
for (const port of [small.port, own2.port]) {
  await byHand('//[', port);
  assert.equal((await fetch(`http://localhost:${port}/health`)).status, 200);
}
await own2.close();
await until(() => small.relay.rooms.get(CODE).players.size === 0, 'all gone');
await wait(700); // (what was asked is worked off)

// ---- what the review of 2026-12-24 (evening) broke ----
/** A relay without a network, and callers by address: what is sent to them is in `got`. */
const alone = limits => {
  const r = new Relay(limits);
  clearInterval(r.timer);
  r.call = (address, code, role = 'join', owner) => {
    const on = { message: [], close: [], heard: [], wrote: [] },
      ws = {
        open: true,
        got: [],
        maxIn: 1e9,
        paused: false,
        on: (ev, fn) => on[ev].push(fn),
        send(t) {
          this.got.push(t);
          for (const fn of on.wrote) fn(t.length);
        },
        close(c, why) {
          if (!this.open) return;
          Object.assign(this, { open: false, code: c, why });
          for (const fn of on.close) fn();
        },
        hear(text) {
          for (const fn of on.heard) fn(text.length);
          for (const fn of on.message) if (this.open) fn(text);
        }
      };
    ws.socket = { writableLength: 0, pause: () => (ws.paused = true), resume: () => (ws.paused = false), destroy: () => ws.close(0) };
    r.arrive(ws, { code, role, nets: netsOf(address) });
    if (owner) ws.hear(JSON.stringify({ t: 'credentials', owner }));
    return ws;
  };
  return r;
};
const owners = n => [...Array(n).keys()].map(i => i.toString(16).padStart(48, '0'));
{
  // the day's limit ends what is going on too, and is over at midnight
  const r = alone({ day: 200000 }),
    h = r.call('1.1.1.1', CODE, 'host', OWNER),
    p = r.call('2.2.2.2', CODE);
  h.hear('{"t":"admit","id":1}');
  for (let i = 0; i < 300 && p.open; i++) h.hear(JSON.stringify({ t: 'to', to: 1, d: { m: 'x'.repeat(1000) } }));
  await wait(0);
  assert.ok(!h.open && !p.open, 'everybody is let go');
  assert.match(p.why, /limit for today/);
  assert.equal(r.call('3.3.3.3', CODE).code, 4010);
  r.today.day--;
  assert.equal(r.call('1.1.1.1', CODE, 'host', OWNER).open, true, 'and the next day it is open');
}
{
  // what is no message costs its sender as much as one
  const r = alone({ player: { burst: 5000, rate: 1000 }, room: { burst: 50000, rate: 1000 } }),
    h = r.call('1.1.1.1', CODE, 'host', OWNER),
    p = r.call('2.2.2.2', CODE);
  h.hear('{"t":"admit","id":1}');
  p.hear(JSON.stringify({ t: 'to', to: 0, d: { m: 'x' }, junk: 'x'.repeat(6000) }));
  assert.ok(p.paused, 'junk beside the message');
  h.hear('{'.repeat(60000));
  assert.ok(h.paused, 'no JSON at all');
}
{
  // one home's endless addresses are one home's, and a neighbourhood has an end too
  const r = alone(),
    code = owners(201);
  let open = 0;
  for (let i = 0; i < 67; i++)
    for (let k = 0; k < 3; k++)
      open += r.call(`2001:db8:1:${i.toString(16)}::1`, codeOf(code[i * 3 + k]), 'host', code[i * 3 + k])?.open || 0;
  assert.equal(open, 3);
  for (let i = 0; i < 60; i++) r.call(`2001:db8:2:${(i * 256).toString(16)}::1`, codeOf(code[100 + i]), 'host', code[100 + i]);
  assert.equal(r.rooms.size, 3 + 12);
  assert.equal(r.call('9.9.9.9', CODE, 'host', OWNER).open, true);
}
{
  // a full relay: the war nobody has played in for longest makes room
  const r = alone({ rooms: 2 }),
    [a, b] = owners(2),
    first = r.call('1.1.1.1', codeOf(a), 'host', a),
    second = r.call('2.2.2.2', codeOf(b), 'host', b),
    in1 = r.call('5.5.5.5', codeOf(a));
  first.hear('{"t":"admit","id":1}');
  assert.match(r.call('3.3.3.3', CODE, 'host', OWNER).why, /full/);
  r.rooms.get(codeOf(b)).empty -= 3600000;
  assert.equal(r.call('4.4.4.4', CODE, 'host', OWNER).open, true);
  assert.ok(first.open && in1.open && !second.open);
  in1.close();
  assert.ok(Number.isFinite(r.rooms.get(codeOf(a)).empty), 'empty again');
}
{
  // a relay at its limit slows whoever makes it so, not the others
  const r = alone({ all: { burst: 50000, rate: 10000 } }),
    h = r.call('1.1.1.1', CODE, 'host', OWNER),
    [a] = owners(1),
    quiet = r.call('2.2.2.2', codeOf(a), 'host', a);
  for (let i = 0; i < 10; i++) h.hear('x'.repeat(20000));
  quiet.hear('{"t":"meta","meta":{"name":"Ours"}}');
  assert.ok(h.paused && !quiet.paused);
}
{
  // who is just giving the password isn't pushed out by those who only stand there
  const r = alone({ knocking: 3 }),
    h = r.call('1.1.1.1', CODE, 'host', OWNER),
    honest = r.call('10.0.0.1', CODE);
  honest.hear(JSON.stringify({ t: 'to', to: 0, d: { m: 'my password' } }));
  for (let i = 0; i < 20; i++) r.call(`20.${i}.0.1`, CODE);
  assert.ok(honest.open && h.open);
  // nor by one net's crowd that talks too
  for (let i = 0; i < 20; i++) r.call(`20.1.${i}.1`, CODE).hear(JSON.stringify({ t: 'to', to: 0, d: { m: 'x' } }));
  assert.ok(honest.open);
}
{
  // strangers at the door can't use up the war's share, whatever they send; and nobody the day
  const r = alone({ day: 1e7 }),
    h = r.call('1.1.1.1', CODE, 'host', OWNER),
    p = r.call('2.2.2.2', CODE);
  h.hear('{"t":"admit","id":1}');
  const had = r.rooms.get(CODE).meter.left;
  for (let i = 0; i < 40; i++) {
    const s = r.call(`20.${i}.0.1`, CODE);
    for (let k = 0; k < 20 && s.open; k++) s.hear(' '.repeat(15000));
    assert.equal(s.code, 4012);
  }
  assert.ok(r.rooms.get(CODE).meter.left >= had && !h.paused && !p.paused);
  const home = r.from.get('2.2.2.2'),
    left = home.meter.left;
  home.bytes = 1.6e6;
  p.hear('x'.repeat(10000));
  assert.ok(left - home.meter.left > 400000, 'over its part of the day a home gets slow');
  // a host hears of it, once a day; and says so
  const slow = () => h.got.filter(t => t.includes('slowed')).length;
  assert.equal(slow(), 0);
  r.from.get('1.1.1.1').bytes = 1.6e6;
  for (let i = 0; i < 3; i++) h.hear('{"t":"ping"}');
  assert.equal(slow(), 1);
  const at = HostLink.prototype,
    link = { slowDay: -1 };
  assert.equal(Object.getOwnPropertyDescriptor(at, 'slowed').get.call(link), false);
  link.slowDay = Math.floor(Date.now() / 86400000);
  assert.equal(Object.getOwnPropertyDescriptor(at, 'slowed').get.call(link), true);
}
{
  // a ping larger than one may be is not answered, and a small one's answer counts
  const c = await byHand(`/session/${CODE}?role=host`),
    had = small.relay.today.bytes;
  c.s.write(Buffer.from([0x89, 0x80 | 5, 0, 0, 0, 0, 1, 2, 3, 4, 5]));
  await until(() => small.relay.today.bytes === had + 7, 'the answer is counted');
  c.s.write(Buffer.concat([Buffer.from([0x89, 0x80 | 126, 0x40, 0, 0, 0, 0, 0]), Buffer.alloc(0x4000)]));
  await until(() => c.ended, 'a large ping');
}

// a crowd at the door gives way to a newcomer from elsewhere
{
  const r = new Relay({ knocking: 4, knockingPerAddress: 4 }),
    peer = () => ({ open: true, on() {}, send() {}, socket: { writableLength: 0, pause() {} }, close(c) { this.code = c; } }), // prettier-ignore
    h = peer();
  r.arrive(h, { code: CODE, role: 'host', nets: ['h'] });
  r.hear([...r.sockets][0], JSON.stringify({ t: 'credentials', owner: OWNER }));
  const crowd = [1, 2, 3, 4].map(() => peer());
  for (const p of crowd) r.arrive(p, { code: CODE, role: 'join', nets: ['1.1.1.1'] });
  const honest = peer();
  r.arrive(honest, { code: CODE, role: 'join', nets: ['2.2.2.2'] });
  assert.equal(honest.code, undefined);
  assert.equal(crowd.filter(p => p.code === 4010).length, 1);
  clearInterval(r.timer);
}

// a host who sends too much is slowed down, and nothing is lost
const player = raw(CODE + '?role=join');
await until(() => player.got.length, 'another player');
const id = host.got.filter(m => m.t === 'join').at(-1).id,
  t0 = Date.now();
host.ws.send(JSON.stringify({ t: 'admit', id }));
for (let i = 0; i < 300; i++) host.ws.send(JSON.stringify({ t: 'to', to: id, d: { m: String(i).padEnd(1500, '.') } }));
await until(() => player.got.length === 301, 'all of it');
assert.deepEqual(
  player.got.slice(1).map(m => parseInt(m.d.m)),
  [...Array(300).keys()],
  'in order'
);
assert.ok(Date.now() - t0 > 200, 'but not at once');
// what goes silent is let go
await wait(1000);
small.relay.sweep();
await until(() => host.code && player.code, 'silent connections closed');
assert.equal(small.relay.rooms.size, 0);
assert.ok(
  [...small.relay.from.values()].every(f => f.n === 0),
  'every connection was counted out again'
);
// other sites' pages stay out
const http = await import('node:http');
const status = await new Promise(r =>
  http
    .get({
      port: small.port,
      path: `/session/${CODE}?role=join`,
      headers: { Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Key': 'x', Origin: 'https://example.com' }
    })
    .on('response', m => r(m.statusCode))
    .on('upgrade', () => r(101))
);
assert.equal(status, 403);
small.relay.today.bytes = small.relay.limits.day;
assert.equal(
  (
    await until(
      (
        s => () =>
          s.code && s
      )(raw('limitroom9?role=host')),
      'the day’s limit'
    )
  ).code,
  4010
);
await small.close();

assert.deepEqual(netsOf('::ffff:1.2.3.4'), ['1.2.3.4', '1.2.3.0/24', '1.2.0.0/16']);
assert.deepEqual(netsOf('2001:0db8:1:2ab:aaaa::1'), ['2001:db8:1:200::/56', '2001:db8:1::/48', '2001:db8::/32']);
assert.deepEqual(netsOf('2001:db8:1:2cd::9'), netsOf('2001:db8:1:2ab::1'));
assert.notEqual(netsOf('2001:db8:1:2ab::1')[0], netsOf('2001:db8:1:3ab::1')[0]);
assert.equal(netsOf('::1')[0], '0:0:0:0::/56');

// ---- the game's page runs its own scripts only (war/pagepolicy.mjs) ----
{
  const { pagePolicy } = await import('../war/pagepolicy.mjs'),
    policy = pagePolicy('<script src="a.js"></script>\r\n<script type="importmap">\r\n{}\r\n</script><script>let a;</script>');
  assert.equal(policy.match(/'sha256-/g).length, 2);
  assert.equal(policy, pagePolicy('<script type="importmap">\n{}\n</script><script>let a;</script>'), 'whatever its line ends');
  assert.ok(!policy.includes('unsafe-inline'));
}

assert.match(buildMark(), /^[0-9a-f]{8}$/);
assert.equal(modMark(''), '');
assert.ok(LIMITS.frame > 100000);
console.log('relay: ok');
process.exit(0);
