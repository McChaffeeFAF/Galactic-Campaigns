// Galactic War fork (GPL-3.0-or-later): direct connections between a war's host and its players (war/directlink.mjs), over the relay
// (relay.mjs) and with the game page's own network code (net.js) at the other end. Needs no game. WebRTC is played by a stand-in here;
// where the library is installed the same is done with it once more.
import assert from 'node:assert/strict';
import { startRelayServer, codeOf } from '../war/relay.mjs';
import { BattleSession } from '../war/battlerelay.mjs';
import { HostLink } from '../war/hostlink.mjs';
import { FENCE, loadRtc } from '../war/directlink.mjs';

const wait = ms => new Promise(r => setTimeout(r, ms));
async function until(what, why) {
  for (let i = 0; i < 800; i++) {
    const v = what();
    if (v) return v;
    await wait(10);
  }
  assert.fail('waited in vain: ' + why);
}

// ---- the stand-in: two ends that find each other by the text of the introduction ----
const made = new Map();
let nextId = 1,
  works = true;
class Channel {
  constructor(label) {
    Object.assign(this, { label, readyState: 'connecting', bufferedAmount: 0, sent: 0 });
  }
  send(text) {
    assert.equal(this.readyState, 'open');
    this.sent++;
    setTimeout(() => this.other.readyState === 'open' && this.other.onmessage?.({ data: text }), 1);
  }
  end() {
    if (this.readyState === 'closed') return;
    this.readyState = 'closed';
    setTimeout(() => this.onclose?.(), 1);
  }
}
class FakePc {
  constructor() {
    this.id = String(nextId++);
    made.set(this.id, this);
    this.signalingState = 'stable';
    this.connectionState = 'new';
  }
  createDataChannel(label) {
    return (this.dc = new Channel(label));
  }
  async createOffer() {
    return { type: 'offer', sdp: this.id };
  }
  async createAnswer() {
    return { type: 'answer', sdp: this.id };
  }
  async setLocalDescription(d) {
    this.localDescription = { ...d, toJSON: () => d };
    this.signalingState = d.type === 'offer' ? 'have-local-offer' : 'stable';
    setTimeout(
      () =>
        this.onicecandidate?.({
          candidate: { candidate: 'way', sdpMid: '0', sdpMLineIndex: 0, toJSON: () => ({ candidate: 'way', sdpMid: '0' }) }
        }),
      1
    );
  }
  async setRemoteDescription(d) {
    this.other = made.get(d.sdp);
    if (d.type !== 'answer') return;
    this.signalingState = 'stable';
    if (!works) return;
    const far = (this.other.dc = new Channel(this.dc.label));
    [far.other, this.dc.other] = [this.dc, far];
    this.other.ondatachannel({ channel: far });
    for (const [pc, c] of [
      [this.other, far],
      [this, this.dc]
    ]) {
      c.readyState = 'open';
      pc.connectionState = 'connected';
      setTimeout(() => c.onopen?.(), 1);
    }
  }
  async addIceCandidate(c) {
    assert.equal(c.candidate, 'way');
    assert(this.other, 'not before the description it belongs to');
  }
  close() {
    this.connectionState = 'closed';
    this.dc?.end();
    this.dc?.other?.end();
  }
}

const relay = await startRelayServer({ port: 0 }),
  address = 'http://localhost:' + relay.port;
globalThis.location = { hostname: 'localhost', search: '?lobby=' + address };
globalThis.addEventListener ??= () => {};
globalThis.removeEventListener ??= () => {};
const { NetSession } = await import('../public/js/net.js');

async function run(rtc, name, stand) {
  globalThis.RTCPeerConnection = rtc.RTCPeerConnection;
  const OWNER = (stand ? 'a' : 'b').repeat(48),
    ROOM = codeOf(OWNER),
    session = new BattleSession(),
    heard = [];
  session.on('message', (p, m) => {
    if (m.k === 'hello' && m.pass) session.admit(p);
    heard.push([p, m]);
  });
  const link = new HostLink({ session, address, room: ROOM, owner: OWNER, rtc });
  await until(() => link.state === 'open', 'the host at the relay');
  const page = async () => {
    const net = new NetSession(),
      p = { net, got: [], ended: false };
    net.on('message', (from, m) => {
      if (m.k === 'war-fence')
        net.send(0, { k: 'war-fence' }); // (seatlink.js)
      else p.got.push(m);
    });
    net.on('link', (peer, mode) => (p.mode = mode));
    for (const e of ['away', 'closed']) net.on(e, () => (p.ended = true));
    await net.connect(ROOM, { host: false, name: 'Player' });
    p.id = net.id;
    p.conn = await until(() => link.players.get(net.id), 'the player at the host');
    return p;
  };

  // who only knocks is offered nothing
  const a = await page();
  a.net.send(0, { k: 'hello' });
  await until(() => heard.length, 'the knock');
  await wait(60);
  assert.equal(a.conn.direct, null, 'nobody at the door learns the address');

  // let in: messages keep their order across the change, large ones too
  a.net.send(0, { k: 'hello', pass: 1 });
  const peer = await until(() => [...session.admitted][0], 'let in');
  let n = 0;
  const big = 'é"\\x'.repeat(30000);
  for (let i = 0; i < 60; i++) {
    session.send(peer, { k: 'n', n: n++, big: i % 5 ? '' : big });
    await wait(4);
  }
  await until(() => a.conn.direct.state === 'on', 'the direct connection');
  assert.equal(link.direct, 1);
  const carried = relay.relay.today.bytes;
  for (let i = 0; i < 20; i++) session.send(peer, { k: 'n', n: n++, big });
  await until(() => a.got.length === n, 'all of it');
  assert.deepEqual(
    a.got.map(m => m.n),
    [...Array(n).keys()],
    'in order'
  );
  assert(
    a.got.every(m => !m.big || m.big === big),
    'whole'
  );
  heard.length = 0;
  a.net.send(0, { k: 'up', big });
  assert.equal((await until(() => heard[0], 'and up'))[1].big, big);
  assert(relay.relay.today.bytes - carried < 2000, 'the relay carries none of it');
  assert(!heard.some(([, m]) => m.k === 'war-fence'), 'the war hears nothing of the change');

  // it breaks off: the player is let go, comes back, and stays on the relay
  // (once may be a player who left: they are offered it again; the second time counts)
  let was = a;
  for (let i = 0; i < 2; i++) {
    if (stand) was.conn.direct.dc.end();
    else was.conn.direct.pc.close();
    await until(() => was.ended && !link.players.has(was.id), 'both ends notice');
    if (i) break;
    was = await page();
    was.net.send(0, { k: 'hello', pass: 1 });
    await until(() => was.conn.direct?.state === 'on', 'tried once more');
  }
  const b = await page();
  b.net.send(0, { k: 'hello', pass: 1 });
  await until(() => session.admitted.size === 1, 'back in');
  await wait(60);
  assert.equal(b.conn.direct, null, 'not tried again');
  session.send([...session.admitted][0], { k: 'n', n: 1 });
  await until(() => b.got.length, 'served over the relay');
  b.net.close();
  await until(() => !link.players.size, 'gone');
  link.close();
  console.log(`ok   ${name}: offered only once let in, all in order, off the relay, and back to it`);
}
await run({ RTCPeerConnection: FakePc }, 'a stand-in for WebRTC', true);

// ---- the two can't reach each other, and a player who sends too much ----
{
  const { DirectLink } = await import('../war/directlink.mjs');
  works = false;
  const over = [],
    lost = [],
    stay = [],
    mk = more =>
      new DirectLink({
        RTCPeerConnection: FakePc,
        signal: () => {},
        relay: t => over.push(t),
        heard: () => {},
        lost: () => lost.push(1),
        stay: () => stay.push(1),
        timeout: 40,
        ...more
      });
  const d = mk();
  assert.equal(d.send('x'), false, 'over the relay for now');
  await wait(120);
  assert.equal(d.state, 'off');
  assert.equal(lost.length, 0, 'the player stays, on the relay');
  assert.equal(stay.length, 1, 'and is told so');
  assert.equal(over.length, 0);
  const e = mk();
  e.dc.readyState = 'open';
  e.dc.onopen();
  assert.deepEqual(over, [FENCE]);
  let went = [];
  e.dc.send = t => went.push(t);
  assert.equal(e.send('x'), true);
  assert.deepEqual([went, over.length], [[], 1], 'held until the page has everything');
  e.fenced();
  assert.deepEqual(went, ['x']);
  for (let i = 0; i < 24; i++) e.take('x'.repeat(250000));
  assert.equal(e.state, 'off', 'a flood ends it');
  assert.equal(lost.length, 1);
  const g = mk({ answer: 30 });
  g.dc.onopen();
  g.send('1');
  g.send('2');
  await wait(90);
  assert.deepEqual(over.slice(-2), ['1', '2'], 'a page that never answers: what was held goes over the relay');
  assert.equal(g.send('3'), false, 'and so does the rest');
  const f = mk();
  f.dc.onopen();
  f.fenced();
  f.dc.readyState = 'open';
  f.dc.bufferedAmount = 1e9;
  assert.equal(f.send('x'), true);
  assert.equal(f.state, 'off', 'and one who does not read');
  console.log('ok   no way through, a flood, a player who does not read');
}

// ---- what comes by two ways is put in order ----
{
  const s = new BattleSession(),
    got = [],
    ws = { open: true, on() {}, send() {}, close() {} },
    id = s.attach(ws, 'p');
  s.on('message', (p, m) => got.push(m.v));
  s.admit(id);
  const say = (o, v = o) => s.fromPeer(id, JSON.stringify({ t: 'to', to: 0, d: { m: JSON.stringify({ k: 'x', v, _o: o }) } }));
  for (const o of [1, 3, 5, 2, 6, 4, 7]) say(o);
  assert.deepEqual(got, [1, 2, 3, 4, 5, 6, 7]);
  got.length = 0;
  say(10);
  say(9);
  assert.deepEqual(got, [], 'waits for the one that is missing');
  await until(() => got.length, 'but not for ever');
  assert.deepEqual(got, [9, 10]);
  say(8);
  say(undefined, 'plain');
  assert.deepEqual(got, [9, 10, 8, 'plain'], 'late, or without a number: at once');
  got.length = 0;
  for (let o = 200; o > 100; o--) say(o);
  assert(got.length >= 64, 'no more than so many are held');
  s.lost(id);
  console.log('ok   what comes by two ways is heard in order');
}

// ---- the relay passes introductions only between the host and who is in ----
{
  const OWNER = 'c'.repeat(48),
    ROOM = codeOf(OWNER),
    ws = async (role, name) => {
      const s = new WebSocket(`ws://localhost:${relay.port}/session/${ROOM}?role=${role}&name=${name}`);
      s.got = [];
      s.onmessage = e => s.got.push(JSON.parse(e.data));
      await new Promise(r => (s.onopen = r));
      s.say = m => s.send(JSON.stringify(m));
      return s;
    };
  const host = await ws('host', 'h');
  host.say({ t: 'credentials', owner: OWNER });
  await until(() => host.got.length, 'hosting');
  const p = await ws('join', 'p'),
    id = (await until(() => p.got.find(m => m.t === 'welcome'), 'at the door')).id,
    rtc = m => m.d?.rtc;
  p.say({ t: 'to', to: 0, d: { rtc: { ice: 1 } } });
  host.say({ t: 'to', to: id, d: { rtc: { ice: 1 } } });
  await wait(80);
  assert(!host.got.some(rtc) && !p.got.some(rtc), 'not at the door');
  host.say({ t: 'admit', id });
  host.say({ t: 'to', to: id, d: { rtc: { ice: 2 }, other: 1 } });
  assert.deepEqual((await until(() => p.got.find(rtc), 'down')).d, { rtc: { ice: 2 } });
  p.say({ t: 'to', to: 0, d: { rtc: { ice: 3 } } });
  assert.deepEqual((await until(() => host.got.find(rtc), 'up')).d, { rtc: { ice: 3 } });
  host.say({ t: 'to', to: id, d: { relay: true, other: 1 } });
  assert.deepEqual((await until(() => p.got.find(m => m.d?.relay), 'stay')).d, { relay: true });
  host.say({ t: 'to', to: id, d: { rtc: { ice: 'x'.repeat(20000) } } });
  await wait(80);
  assert.equal(p.got.filter(rtc).length, 1, 'none too large');
  host.close();
  p.close();
  console.log('ok   the relay passes an introduction only once a player is in');
}

const real = await loadRtc();
if (real) await run(real, 'the library itself', false);
else console.log('skip the library is not installed: every player stays on the relay');
await relay.close();
console.log('PASS: direct connections');
process.exit(0);
