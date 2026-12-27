// Galactic War fork (GPL-3.0-or-later): the relay (DESIGN.md §6 decisions 294 and 304, docs/galactic-war/LAUNCHER.md).
//
// A meeting place for hosted wars: a host's computer connects out to it, players connect to it, and it passes messages between them.
// It lists the open wars. It runs no war, keeps no files, and reads nothing it passes on; a war's password is checked by the host.
//
//   node war/relay.mjs [--port 8790] [--listen 127.0.0.1] [--proxy] [--daily-gb 200]
//
// --proxy: behind a web server that adds TLS; a caller's address is then the last one in X-Forwarded-For. It needs only this file
// and wsserver.mjs beside it.
//
// It speaks the part of upstream's lobby (lobby/src/index.js) that net.js and our host (hostlink.mjs) use:
//   GET /health, GET /lobbies                     the list: [{ id, name, host, players, slots, version, mod, locked, era, age }]
//   /session/ROOM?role=host, then {t:'credentials', owner}      ROOM is made from the owner key (codeOf): nobody else can host it
//   /session/ROOM?role=join&name=NAME                           no room without its host
//   host up:    {t:'to', to, d}  {t:'admit', id}  {t:'kick', id}  {t:'meta', meta}  bye, ping
//   host down:  {t:'welcome', id:0}  {t:'join', id, name, tag}  {t:'leave', id}  {t:'from', from, d}
//               {t:'slowed'}   the host's address has sent its share of the day: slow until midnight (UTC)
//               (tag: the same for everybody from one address; it says nothing of the address itself)
//   player up:  {t:'to', to:0, d}  bye, ping           down: {t:'welcome', id, token}  {t:'from', from:0, d}
// When the host is gone its players are let go too: their pages come back by themselves once it is back (seatlink.js).
//
// A player the host has not let in yet may only knock: a few small messages. Everything passed on counts against its room and
// against its sender's address and the whole relay; whoever sends too much is read more slowly, so nothing is lost. What the relay
// sends in a day has an end too: over it every war is let go until midnight (UTC). A restart begins the count again.
import http from 'node:http';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { acceptUpgrade } from './wsserver.mjs';

const MB = 1024 * 1024;
export const LIMITS = {
  rooms: 200,
  roomsPerAddress: 3, // (an address: see netsOf; its neighbourhoods may have 4 and 16 times as much)
  emptyRoom: 600000, // milliseconds a war may stay empty before it makes room for another on a full relay
  players: 32, // in one room; the host sets its own, lower number
  knocking: 24, // more who wait to be let in
  knockingPerAddress: 4,
  socketsPerAddress: 24,
  sockets: 2000,
  joinsPerMinute: 30, // from one address
  requestsPerMinute: 40, // the list, from one address (a launcher asks 15 times)
  requestsPerMinuteAll: 6000,
  frame: 256 * 1024, // the largest message
  knock: 16 * 1024, // and before the host lets a player in
  introduction: 16 * 1024, // one part of what a player and their host need to connect directly
  knocks: 16,
  credentials: 10000, // milliseconds to show the owner key
  admitted: 20000, // and for the host to let a player in (a page asks for the password before it comes back)
  silent: 90000, // a connection that says nothing for this long is gone (pages and hosts ping every 25 seconds)
  room: { burst: 48 * MB, rate: 4 * MB }, // bytes sent on
  player: { burst: 2 * MB, rate: 128 * 1024 },
  stranger: { burst: 64 * 1024, rate: 1024 }, // who is not let in yet; over it they are sent away
  address: { burst: 64 * MB, rate: 5 * MB },
  all: { burst: 128 * MB, rate: 24 * MB },
  waiting: 12 * MB, // held for a player who can't keep up, before they are let go
  waitingAll: 96 * MB, // and for all of them
  day: 200 * 1024 * MB, // bytes sent on in a day, over which it is closed until the next
  dayShares: [0.15, 0.3, 0.6], // of that for each of netsOf, over which it is slowed to a crawl: a few callers can't use up the day
  dayList: 0.05 // and for the list
};

const ROOM = /^[A-Za-z0-9_-]{6,32}$/;
// control, zero-width and text-direction characters, as upstream's lobby drops them
const JUNK =
  /[\u0000-\u001f\u007f-\u009f\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180e\u200b-\u200f\u202a-\u202e\u2060-\u206f\u3164\ufe00-\ufe0f\ufeff\uffa0\ufff0-\ufffb]/g;
const FULL_DAY = 'the relay has reached its limit for today';
const HEAD = 250; // about what the head of an answer takes, in bytes
const words = (v, n) =>
  String(typeof v === 'string' ? v : '')
    .replace(JUNK, '')
    .trim()
    .slice(0, n);
const whole = (v, hi) => Math.max(0, Math.min(hi, Math.floor(Number(v)) || 0));

/** What the list says of a war: only this, whatever the host sends. */
export const cleanMeta = m =>
  m && typeof m === 'object'
    ? {
        name: words(m.name, 48) || 'A galactic war',
        host: words(m.host, 24) || 'Player',
        players: whole(m.players, 99),
        slots: whole(m.slots, 99),
        version: words(m.version, 16),
        mod: words(m.mod, 16),
        locked: !!m.locked,
        era: whole(m.era, 9)
      }
    : null;

/** Bytes that may go through: a burst, then a steady rate. It may be overdrawn; `wait` is how long until it isn't. */
class Meter {
  constructor({ burst, rate }, now) {
    Object.assign(this, { burst, rate, left: burst, at: now });
  }
  take(n, now) {
    this.left = Math.min(this.burst, this.left + ((now - this.at) / 1000) * this.rate) - n;
    this.at = now;
    return this.left < 0 ? (-this.left / this.rate) * 1000 : 0;
  }
  /** Whether it is full again. */
  idle(now) {
    return this.left + ((now - this.at) / 1000) * this.rate >= this.burst;
  }
}

/** So many a minute from one address. */
class Gate {
  constructor(perMinute) {
    this.perMinute = perMinute;
    this.seen = new Map();
  }
  pass(who, now, times = 1) {
    let s = this.seen.get(who);
    if (!s || now - s.at > 60000) this.seen.set(who, (s = { at: now, n: 0 }));
    return ++s.n <= this.perMinute * times;
  }
  forget(now) {
    for (const [who, s] of this.seen) if (now - s.at > 60000) this.seen.delete(who);
  }
}

const LETTERS = 'abcdefghijkmnpqrstuvwxyz23456789';
/** The code of the war whose host holds this key. */
export const codeOf = owner => [...createHash('sha256').update(owner).digest().subarray(0, 16)].map(b => LETTERS[b & 31]).join('');

/**
 * Who a caller counts as: [their home, its neighbourhood, a wider one]. A home may have a whole /56 of IPv6 addresses, and whoever
 * rents a server a /48 or more, so counting single addresses would hold back nobody.
 */
export function netsOf(address) {
  const v4 = /^(?:::ffff:)?(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
  if (v4) {
    const n = v4[1].split('.');
    return [v4[1], n.slice(0, 3).join('.') + '.0/24', n.slice(0, 2).join('.') + '.0.0/16'];
  }
  if (!address.includes(':')) return [address];
  const [head, tail] = address.split('%')[0].split('::'),
    a = head ? head.split(':') : [],
    b = tail ? tail.split(':') : [];
  if (tail !== undefined) a.push(...Array(Math.max(0, 8 - a.length - b.length)).fill('0'), ...b);
  const hex = (n, last = 0xffff) =>
    a
      .slice(0, n)
      .map((x, i) => ((parseInt(x, 16) || 0) & (i === n - 1 ? last : 0xffff)).toString(16))
      .join(':');
  return [hex(4, 0xff00) + '::/56', hex(3) + '::/48', hex(2) + '::/32'];
}
/** How many times a home's limits each of netsOf's may have. */
const SHARE = [1, 4, 16];
const TURN = 10000; // milliseconds over which the shares of a busy relay are reckoned

export class Relay {
  constructor(limits = {}) {
    this.limits = { ...LIMITS, ...limits };
    this.rooms = new Map(); // code -> { code, host, address, players: Map(id -> socket), next, meta, since, meter }
    this.sockets = new Set();
    this.from = new Map(); // each of netsOf -> { n: how many sockets, bytes: today's, meter, tag, turn, used }
    this.salt = randomBytes(16);
    const now = Date.now();
    this.meter = new Meter(this.limits.all, now);
    this.joins = new Gate(this.limits.joinsPerMinute);
    this.requests = new Gate(this.limits.requestsPerMinute);
    this.asked = new Gate(this.limits.requestsPerMinuteAll);
    this.today = { day: Math.floor(now / 86400000), bytes: 0, list: 0 };
    this.turn = { at: now, shares: 0 };
    this.timer = setInterval(() => this.sweep(), 5000);
    this.timer.unref?.();
  }

  list(now = Date.now()) {
    return [...this.rooms.values()].filter(r => r.meta).map(r => ({ id: r.code, ...r.meta, age: Math.round((now - r.since) / 1000) }));
  }
  /** The list as text, made anew once a second or when a war changes. */
  listed(now = Date.now()) {
    if (!this.page || now - this.page.at > 1000) this.page = { at: now, text: JSON.stringify(this.list(now)) };
    return this.page.text;
  }
  get full() {
    this.roll();
    return this.today.bytes >= this.limits.day;
  }
  /** Midnight (UTC): what was sent is counted anew. */
  roll(now = Date.now()) {
    const day = Math.floor(now / 86400000);
    if (day === this.today.day) return;
    this.today = { day, bytes: 0, list: 0 };
    for (const f of this.from.values()) f.bytes = 0;
  }
  /** Every byte that leaves here, whatever it is for. */
  count(bytes) {
    this.roll();
    const had = this.today.bytes;
    this.today.bytes += bytes;
    if (had < this.limits.day && this.today.bytes >= this.limits.day)
      queueMicrotask(() => {
        console.error('the limit for today is reached');
        // (hosts last: their players hear the reason, not that the host is gone)
        for (const s of [...this.sockets].sort((a, b) => (a.state === 'host') - (b.state === 'host'))) s.ws.close(4010, FULL_DAY);
      });
  }
  /** Whether each of a caller's nets has room for one more by `n(net, times)`. */
  every(nets, ok) {
    return nets.map((net, i) => ok(net, SHARE[i])).every(Boolean);
  }

  /** Someone connects: `ws` is a WsPeer. Returns nothing; a refused one is closed with the reason. */
  arrive(ws, { code, role, name, nets }) {
    const L = this.limits,
      now = Date.now(),
      no = (c, why) => ws.close(c, why);
    if (!ROOM.test(code || '')) return no(4004, 'no such game');
    ws.on('wrote', n => this.count(n));
    if (this.full) return no(4010, FULL_DAY);
    if (this.sockets.size >= L.sockets || !this.every(nets, (net, x) => (this.from.get(net)?.n || 0) < L.socketsPerAddress * x))
      return no(4010, 'too many connections');
    if (!this.every(nets, (net, x) => this.joins.pass(net, now, x))) return no(4010, 'too many tries from this address: wait a minute');
    const from = nets.map((net, i) => {
      let f = this.from.get(net);
      if (!f) {
        const tag = createHash('sha256').update(this.salt).update(net).digest('hex').slice(0, 12),
          { burst, rate } = L.address;
        this.from.set(net, (f = { net, n: 0, bytes: 0, meter: new Meter({ burst: burst * SHARE[i], rate: rate * SHARE[i] }, now), tag }));
      }
      f.n++;
      return f;
    });
    ws.maxIn = Math.min(ws.maxIn, L.knock); // (until they are let in)
    const me = { ws, from, tag: from[0].tag, code, nets, name: words(name, 24) || 'Player', at: now, since: now, state: 'new', knocks: 0 };
    me.meter = new Meter(L.stranger, now);
    this.sockets.add(me);
    ws.on('heard', n => this.charge(me, n));
    ws.on('message', raw => this.hear(me, raw));
    ws.on('close', () => this.gone(me));
    if (role === 'host') me.state = 'opening';
    else this.join(me);
  }

  join(me) {
    const room = this.rooms.get(me.code);
    if (!room) return me.ws.close(4004, 'no such game');
    const L = this.limits,
      knocking = [...room.players.values()].filter(p => p.state === 'knocking');
    if (room.players.size - knocking.length >= L.players) return me.ws.close(4010, 'the war is full');
    const near = p => p.tag === me.tag;
    if (knocking.filter(near).length >= L.knockingPerAddress) return me.ws.close(4010, 'too many are waiting to be let in');
    if (knocking.length >= L.knocking) {
      // the net that sent the most to the door makes room, and of it one who hasn't said a word, else anyone: a newcomer is not
      // kept out by a crowd, nor somebody who is just giving the password
      const by = new Map(),
        crowd = p => p.nets.map(net => by.get(net)).reverse();
      for (const p of knocking) for (const net of p.nets) by.set(net, (by.get(net) || 0) + 1);
      const [[out]] = knocking
        .map(p => [p, [...crowd(p), p.knocks ? 0 : 1, Math.random()]])
        .sort(([, x], [, y]) => y.map((v, i) => v - x[i]).find(Boolean) || 0);
      out.ws.close(4010, 'too many are waiting to be let in');
    }
    me.room = room;
    me.id = room.next++;
    me.state = 'knocking';
    room.players.set(me.id, me);
    this.tell(me, { t: 'welcome', id: me.id, token: randomUUID(), resumed: false, relayGroups: false });
    this.tell(room.host, { t: 'join', id: me.id, name: me.name, tag: me.tag });
  }

  host(me, owner) {
    const { code, nets } = me,
      L = this.limits;
    if (typeof owner !== 'string' || !/^[0-9a-f]{48}$/.test(owner)) return me.ws.close(4009, 'game owner key required');
    if (codeOf(owner) !== code) return me.ws.close(4009, 'this game code belongs to another host');
    const old = this.rooms.get(code);
    if (!old) {
      const all = [...this.rooms.values()];
      if (!this.every(nets, (net, x) => all.filter(r => r.host.nets.includes(net)).length < L.roomsPerAddress * x))
        return me.ws.close(4010, 'too many games from this address');
      if (all.length >= L.rooms) {
        // (a war nobody plays in makes room)
        const [idle] = all.filter(r => Date.now() - r.empty > L.emptyRoom).sort((a, b) => a.empty - b.empty);
        if (!idle) return me.ws.close(4010, 'the relay is full');
        idle.host.ws.close(4010, 'the relay is full, and nobody was in this war');
      }
    }
    // the same host in a new connection: the old one is dead or about to be
    old?.host.ws.close(4005, 'replaced');
    me.state = 'host';
    me.id = 0;
    me.meter = null; // (their war's counts)
    me.ws.maxIn = L.frame;
    const now = Date.now();
    // (empty: since when nobody plays in it; no number while somebody does)
    me.room = { code, host: me, players: new Map(), next: 1, meta: null, since: now, empty: now, meter: new Meter(L.room, now) };
    this.rooms.set(code, me.room);
    this.tell(me, { t: 'welcome', id: 0, token: randomUUID(), resumed: false, relayGroups: false });
  }

  hear(me, raw) {
    try {
      this.read(me, raw);
    } catch (e) {
      console.error('a message that broke the rules:', e.message);
      me.ws.close(4012, 'not understood');
    }
  }
  read(me, raw) {
    const L = this.limits;
    me.at = Date.now();
    let m;
    try {
      m = JSON.parse(raw);
    } catch {
      return;
    }
    if (!m || typeof m !== 'object') return;
    if (me.state === 'opening') return m.t === 'credentials' ? this.host(me, m.owner) : me.ws.close(4004, 'session credentials required');
    if (!me.room) return;
    // an introduction for a direct connection (directlink.mjs) goes only between the host and somebody who is in
    const rtc = typeof m.d?.m !== 'string' && m.d?.rtc && raw.length <= L.introduction ? { rtc: m.d.rtc } : null,
      // (and the host may tell a player to stay on the relay; nothing else is passed on)
      d = typeof m.d?.m === 'string' ? { m: m.d.m } : rtc || (m.d?.relay === true && me.state === 'host' ? { relay: true } : null);
    if (m.t === 'ping' || m.t === 'renew') this.charge(me, 150); // (what they send was charged as it came; this is the answer)
    if (m.t === 'ping') return this.tell(me, { t: 'pong' });
    if (m.t === 'renew') return this.tell(me, { t: 'renewed', token: randomUUID() });
    if (m.t === 'bye') return me.ws.close(1000, 'bye');
    const { room } = me;
    if (me.state === 'host') {
      const to = room.players.get(m.t === 'to' ? m.to : m.id);
      if (m.t === 'to') {
        // (whoever is not in yet hears only of the password)
        if (to && d && (to.state === 'in' || (!rtc && raw.length <= L.knock))) this.pass(me, to, { t: 'from', from: 0, d }, raw);
      } else if (m.t === 'admit' && to?.state === 'knocking') {
        if ([...room.players.values()].filter(p => p.state === 'in').length >= L.players) to.ws.close(4010, 'the war is full');
        else {
          to.state = 'in';
          to.ws.maxIn = L.frame;
          to.meter = new Meter(L.player, Date.now());
          room.empty = NaN;
        }
      } else if (m.t === 'kick' && to) to.ws.close(4003, 'removed by the host');
      else if (m.t === 'meta') {
        room.meta = cleanMeta(m.meta);
        this.page = null;
      }
      return;
    }
    if (m.t !== 'to' || m.to !== 0 || !d || (rtc && me.state !== 'in')) return;
    if (me.state === 'knocking' && ++me.knocks > L.knocks) return me.ws.close(4012, 'too many messages');
    this.pass(me, room.host, { t: 'from', from: me.id, d }, raw);
  }

  tell(who, m) {
    who.ws.send(JSON.stringify(m));
  }

  /** Sends a message on. What came as `raw` is charged already; text that grows on its way is charged for that. */
  pass(from, to, m, raw) {
    const text = JSON.stringify(m),
      more = Buffer.byteLength(text) - raw.length;
    to.ws.send(text); // (WsPeer lets go of one who can't keep up)
    if (more > 0) this.charge(from, more);
    if (to.ws.socket.writableLength > MB && Date.now() - (this.eased || 0) > 250) this.ease();
  }
  /** Has a sender wait if that was too much: for their player, war or address, or for a busy relay if they use more than others. */
  charge(who, bytes) {
    const now = Date.now(),
      L = this.limits,
      { turn } = this;
    this.roll(now);
    if (now - turn.at > TURN) this.turn = { at: now, shares: 0 };
    // (a stranger's bytes are not the war's: nobody without its password can slow it down)
    const room = who.state === 'host' || who.state === 'in' ? who.room : null,
      own = who.meter?.take(bytes, now) || 0;
    if (own > 0 && !room) who.ws.close(4012, 'too much');
    let wait = Math.max(room?.meter.take(bytes, now) || 0, own);
    who.from.forEach((f, i) => {
      f.bytes += bytes;
      const over = f.bytes > L.day * L.dayShares[i];
      wait = Math.max(wait, f.meter.take(over ? bytes * 50 : bytes, now));
      if (over && who.state === 'host' && who.told !== this.today.day) {
        who.told = this.today.day;
        this.tell(who, { t: 'slowed' });
      }
    });
    // (a war has one share, all in it together; strangers have one by neighbourhood)
    const one = room || who.from[1] || who.from[0];
    if (one.turn !== this.turn) {
      Object.assign(one, { turn: this.turn, used: 0 });
      this.turn.shares++;
    }
    one.used += bytes;
    const busy = this.meter.take(bytes, now);
    if (one.used > (L.all.rate * (TURN / 1000)) / this.turn.shares) wait = Math.max(wait, busy);
    if (wait > 0 && !who.paused) {
      who.paused = true;
      who.ws.socket.pause();
      setTimeout(
        () => {
          who.paused = false;
          who.at = Date.now();
          who.ws.socket.resume();
        },
        Math.min(wait, 10000)
      );
    }
  }

  gone(me) {
    if (!this.sockets.delete(me)) return;
    for (const f of me.from) f.n--;
    const { room } = me;
    if (!room) return;
    if (me.state !== 'host') {
      const had = room.players.delete(me.id);
      if (me.state === 'in' && ![...room.players.values()].some(p => p.state === 'in')) room.empty = Date.now();
      if (had && room.host.ws.open) this.tell(room.host, { t: 'leave', id: me.id });
      return;
    }
    if (this.rooms.get(room.code) === room) this.rooms.delete(room.code);
    this.page = null;
    for (const p of [...room.players.values()]) p.ws.close(4000, 'the host is gone');
  }

  /** Lets go of connections that went quiet. */
  sweep(now = Date.now()) {
    const L = this.limits;
    for (const s of [...this.sockets]) {
      if (s.paused) continue;
      if (s.state === 'opening' && now - s.since > L.credentials) s.ws.close(4004, 'session credentials required');
      else if (s.state === 'knocking' && !s.room.host.paused && now - s.since > L.admitted) s.ws.close(4003, 'the host did not answer');
      else if (now - s.at > L.silent) s.ws.close(4001, 'timed out');
    }
    this.roll(now);
    this.ease();
    // (an address keeps what it used today, or coming back would wipe the slate)
    for (const [net, f] of this.from) if (!f.n && f.bytes < MB && f.meter.idle(now)) this.from.delete(net);
    this.joins.forget(now);
    this.requests.forget(now);
  }
  /** Lets go of the slowest when too much waits for them all. */
  ease() {
    this.eased = Date.now();
    const slow = [...this.sockets].map(s => [s, s.ws.socket.writableLength]).sort((a, b) => a[1] - b[1]);
    let held = slow.reduce((n, s) => n + s[1], 0);
    while (held > this.limits.waitingAll) {
      const [s, n] = slow.pop();
      held -= n;
      s.ws.socket.destroy();
    }
  }

  close() {
    clearInterval(this.timer);
    for (const s of [...this.sockets]) s.ws.close(1001, 'the relay is closing');
  }
}

/** A web page of another site has no business here: only the game's own, which is always on the player's computer. */
const LOCAL_PAGE = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

export function startRelayServer({ port = 8790, listen = '127.0.0.1', proxy = false, limits } = {}) {
  const relay = new Relay(limits),
    netsFor = req =>
      netsOf(
        (proxy &&
          String(req.headers['x-forwarded-for'] || '')
            .split(',')
            .pop()
            .trim()) ||
          req.socket.remoteAddress ||
          ''
      );
  const server = http.createServer((req, res) => {
    const now = Date.now(),
      json = (code, body) => {
        const text = typeof body === 'string' ? body : JSON.stringify(body);
        relay.count(Buffer.byteLength(text) + HEAD);
        res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' });
        res.end(text);
      };
    if (req.method !== 'GET') return json(405, { error: 'not here' });
    if (!relay.every(netsFor(req), (net, x) => relay.requests.pass(net, now, x)) || !relay.asked.pass('all', now))
      return json(429, { error: 'too many requests' });
    const at = req.url.split('?')[0];
    if (at === '/health')
      return json(200, {
        ok: true,
        service: 'galactic-campaigns-relay',
        wars: relay.rooms.size,
        connections: relay.sockets.size,
        bytesToday: relay.today.bytes
      });
    if (at === '/lobbies') {
      const text = relay.listed(now),
        { today, limits } = relay;
      if (today.list > limits.day * limits.dayList) return json(429, { error: 'the list has been asked for too often today' });
      today.list += text.length;
      return json(200, text);
    }
    json(404, { error: 'not found' });
  });
  server.on('upgrade', (req, socket) => {
    socket.on('error', () => {});
    relay.count(HEAD);
    const { origin } = req.headers;
    let url;
    try {
      url = new URL(req.url, 'http://relay');
    } catch {}
    const code = url && /^\/session\/([^/]+)$/.exec(url.pathname)?.[1];
    if (!code || (origin && !LOCAL_PAGE.test(origin))) return socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
    const ws = acceptUpgrade(req, socket, { maxIn: relay.limits.frame, maxOut: relay.limits.waiting });
    if (ws) relay.arrive(ws, { code, role: url.searchParams.get('role'), name: url.searchParams.get('name'), nets: netsFor(req) });
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, listen, () =>
      resolve({
        relay,
        port: server.address().port,
        close: () => (relay.close(), new Promise(r => (server.close(() => r()), server.closeAllConnections())))
      })
    );
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = (k, d) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : d);
  const listen = arg('--listen', '127.0.0.1'),
    gb = Number(arg('--daily-gb', 200)),
    port = Number(arg('--port', 8790));
  if (!(gb > 0) || !(port >= 0 && port < 65536)) throw new Error('--daily-gb needs a number above 0, --port a port');
  const r = await startRelayServer({
    port,
    listen,
    proxy: process.argv.includes('--proxy'),
    limits: { day: gb * 1024 * MB }
  });
  console.log(`relay on http://${listen}:${r.port}`);
  const stop = () => r.close().then(() => process.exit(0));
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}
