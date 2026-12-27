// Galactic War fork (GPL-3.0-or-later): the battle server's own endpoint (network phase 1, decision 156).
//
// The battle runs in this Node process, so there is no relay between the host and the players: browsers connect
// straight to it. It speaks the client side of upstream's lobby (lobby/src/index.js), so a browser's NetSession joins
// unchanged with ?mpjoin=ROOM&lobby=http://localhost:PORT:
//   GET /session/ROOM?name=..&role=join (WebSocket)  ->  {t:'welcome', id, token}
//   up:   {t:'to', to:0, d:{m:'<json>'}}             down: {t:'from', from:0, d:{m:'<json>'}}
//   ping -> pong, renew -> renewed, bye -> leave. Messages over 20,000 characters go in {_part,i,n,s} pieces, as
//   net.js Link.sendEncoded splits them.
// The host side is BattleSession, which looks like a host NetSession (on, send, sendFast, admit, kick) to SpaceNet.
//
// Also on the same port: GET /health, GET /stats (bandwidth, update rate, step time), POST /shutdown.
import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { acceptUpgrade } from './wsserver.mjs';

const PART = 20000;
const ROOM = /^[A-Za-z0-9_-]{6,32}$/;
// a joiner's split messages: as net.js bounds them for a host (PEER_MAX_PARTS, PEER_OPEN_PARTS)
const PEER_MAX_PARTS = 1000,
  PEER_OPEN_PARTS = 2,
  PEER_MAX_CHARS = 4 * 1024 * 1024; // of one, put together
// messages with a number that came before those they follow, while a player changes to a direct connection (directlink.mjs)
const HOLD = 2000, // milliseconds one waits for what is missing
  MAX_HELD = 64,
  MAX_HELD_CHARS = 1024 * 1024;
const RATE_WINDOW_MS = 5000;

/** The host's end of the session: SpaceNet talks to it as to a host NetSession (net.js). */
export class BattleSession {
  constructor() {
    this.id = 0;
    this.host = true;
    this.gated = true;
    this.handlers = {};
    this.peers = new Map(); // id -> { ws, name, admitted, pieces, out: [[time, bytes]], sent }
    this.admitted = new Set();
    this.nextId = 1;
  }

  on(ev, fn) {
    (this.handlers[ev] ||= []).push(fn);
    return () => (this.handlers[ev] = this.handlers[ev].filter(f => f !== fn));
  }

  emit(ev, ...a) {
    for (const fn of this.handlers[ev] || [])
      try {
        fn(...a);
      } catch (e) {
        console.error(e);
      }
  }

  // ---- the joiners' sockets ----

  attach(ws, name) {
    const id = this.nextId++,
      P = { ws, name, pieces: new Map(), out: [], sent: 0, steps: [], next: 1, held: new Map(), heldChars: 0 };
    this.peers.set(id, P);
    ws.send(JSON.stringify({ t: 'welcome', id, token: randomUUID(), resumed: false, relayGroups: false }));
    ws.on('message', raw => this.fromPeer(id, raw));
    ws.on('close', () => this.lost(id));
    this.emit('join', id, name);
    return id;
  }

  fromPeer(id, raw) {
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    const P = this.peers.get(id);
    if (!P || !msg || typeof msg !== 'object') return;
    if (msg.t === 'ping') return P.ws.send('{"t":"pong"}');
    if (msg.t === 'renew') return P.ws.send(JSON.stringify({ t: 'renewed', token: randomUUID() }));
    if (msg.t === 'bye') return P.ws.close(1000, 'bye');
    if (msg.t !== 'to' || !msg.d || typeof msg.d.m !== 'string') return; // (rtc signals: no direct links here)
    let m;
    try {
      m = JSON.parse(msg.d.m);
    } catch {
      return;
    }
    // a peer the host has not let in is heard for 'hello' only (net.js receive, gated)
    if (!this.admitted.has(id) && (!m || m._part !== undefined || m.k !== 'hello')) return;
    if (m && m._part !== undefined) {
      const { n, i } = m,
        key = m._part;
      if (!Number.isInteger(n) || n < 2 || n > PEER_MAX_PARTS || !Number.isInteger(i) || i < 0 || i >= n || typeof m.s !== 'string') return;
      let got = P.pieces.get(key);
      if (!got) {
        if (P.pieces.size >= PEER_OPEN_PARTS) P.pieces.delete(P.pieces.keys().next().value);
        P.pieces.set(key, (got = { n, have: 0, size: 0, s: new Array(n) }));
      }
      if (got.n !== n || got.s[i] !== undefined) return;
      got.size += m.s.length;
      if (got.size > PEER_MAX_CHARS) return P.pieces.delete(key);
      got.s[i] = m.s;
      if (++got.have < n) return;
      P.pieces.delete(key);
      try {
        m = JSON.parse(got.s.join(''));
      } catch {
        return;
      }
    }
    this.inOrder(id, P, m, raw.length);
  }

  /** A page of a hosted war numbers what it sends (seatlink.js), as it may come by two ways at once. Others' messages have none. */
  inOrder(id, P, m, chars) {
    const n = m?._o;
    if (!Number.isSafeInteger(n)) return this.emit('message', id, m);
    delete m._o;
    if (n > P.next) {
      P.held.set(n, m);
      P.heldChars += chars;
      if (P.held.size > MAX_HELD || P.heldChars > MAX_HELD_CHARS) return this.letGo(id, P);
      P.wait ??= setTimeout(() => this.letGo(id, P), HOLD);
      return;
    }
    P.next = Math.max(P.next, n + 1);
    this.emit('message', id, m);
    if (P.held.has(P.next)) this.letGo(id, P, true);
  }
  /** What was held goes on, in order: all of it, or (`joined`) only as far as nothing is missing. */
  letGo(id, P, joined = false) {
    clearTimeout(P.wait);
    P.wait = null;
    for (const n of [...P.held.keys()].sort((a, b) => a - b)) {
      if (joined && n > P.next) break;
      const m = P.held.get(n);
      P.held.delete(n);
      P.next = Math.max(P.next, n + 1);
      if (this.peers.get(id) === P) this.emit('message', id, m);
    }
    if (!P.held.size) P.heldChars = 0;
    else P.wait = setTimeout(() => this.letGo(id, P), HOLD);
  }

  lost(id) {
    clearTimeout(this.peers.get(id)?.wait);
    if (!this.peers.delete(id)) return;
    this.admitted.delete(id);
    this.emit('leave', id);
  }

  // ---- what SpaceNet calls ----

  send(peer, msg) {
    const P = this.peers.get(peer);
    if (!P || !P.ws.open) return;
    const text = JSON.stringify(msg),
      frames = [];
    if (text.length <= PART) frames.push(text);
    else {
      const id = (P.parts = (P.parts || 0) + 1),
        n = Math.ceil(text.length / PART);
      for (let i = 0; i < n; i++) frames.push(JSON.stringify({ _part: id, i, n, s: text.slice(i * PART, (i + 1) * PART) }));
    }
    const now = performance.now();
    let bytes = 0;
    for (const f of frames) {
      const wire = JSON.stringify({ t: 'from', from: 0, d: { m: f } });
      bytes += Buffer.byteLength(wire);
      P.ws.send(wire);
    }
    P.sent += bytes;
    // the battle set-up (the galaxy snapshot rides it) goes once on joining: kept out of the stream's rate
    if (msg && msg.k === 'sh-setup') P.setupBytes = (P.setupBytes || 0) + bytes;
    else P.out.push([now, bytes]);
    if (msg && msg.k === 'battleState') P.steps.push(now);
    while (P.out.length && now - P.out[0][0] > RATE_WINDOW_MS) P.out.shift();
    while (P.steps.length && now - P.steps[0] > RATE_WINDOW_MS) P.steps.shift();
  }

  sendFast(peer, msg) {
    this.send(peer, msg);
  }

  broadcast(msg, except = null) {
    for (const id of this.peers.keys()) if (id !== except && this.admitted.has(id)) this.send(id, msg);
  }

  admit(peer) {
    const P = this.peers.get(peer);
    if (!P) return;
    this.admitted.add(peer);
    P.ws.admit?.(); // (hostlink.mjs: the relay lets them through)
  }

  kick(peer) {
    this.send(peer, { k: 'kicked' });
    setTimeout(() => this.peers.get(peer)?.ws.close(4004, 'kicked'), 200);
  }

  close() {
    for (const P of this.peers.values()) P.ws.close(1001, 'closed');
  }

  /** Bytes per second and battleState messages per second to each peer, over the last few seconds. */
  rates() {
    const now = performance.now(),
      out = {};
    for (const [id, P] of this.peers) {
      const recent = P.out.filter(([t]) => now - t <= RATE_WINDOW_MS),
        span = recent.length ? Math.max(1000, now - recent[0][0]) / 1000 : 1,
        steps = P.steps.filter(t => now - t <= RATE_WINDOW_MS),
        stepSpan = steps.length > 1 ? (steps[steps.length - 1] - steps[0]) / 1000 : 0;
      out[id] = {
        name: P.name,
        bytesPerSecond: Math.round(recent.reduce((a, [, b]) => a + b, 0) / span),
        updatesPerSecond: stepSpan > 0 ? +((steps.length - 1) / stepSpan).toFixed(1) : 0,
        totalBytes: P.sent,
        setupBytes: P.setupBytes || 0
      };
    }
    return out;
  }
}

// as on the relay (relay.mjs): the largest message a page may send, and what is held for one that doesn't read
const MAX_FRAME = 256 * 1024,
  MAX_WAITING = 12 * 1024 * 1024;

/** A request's address; one that can't be read is the front page's. */
export function urlOf(req) {
  try {
    return new URL(req.url, 'http://localhost');
  } catch {
    return new URL('http://localhost/');
  }
}

/**
 * Starts the endpoint on 127.0.0.1:port (0 picks a free port). `stats()` fills GET /stats; `shutdown()` answers
 * POST /shutdown. Resolves to { server, port, close() }.
 */
export function startRelay({ session, room, port = 8390, stats = () => ({}), shutdown = () => {} }) {
  if (!ROOM.test(room)) throw new Error('a room code is 6 to 32 letters, digits, _ or -');
  const server = http.createServer((req, res) => {
    const url = urlOf(req),
      json = (code, body) => {
        res.writeHead(code, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
        res.end(JSON.stringify(body));
      };
    if (req.method === 'GET' && url.pathname === '/health') return json(200, { ok: true, room });
    if (req.method === 'GET' && url.pathname === '/stats') return json(200, stats());
    // (a browser names the page a request comes from: no web page may stop the battle)
    if (req.method === 'POST' && url.pathname === '/shutdown' && !req.headers.origin) {
      json(200, { ok: true });
      return setTimeout(shutdown, 50);
    }
    json(404, { error: 'not found' });
  });
  server.on('upgrade', (req, socket) => {
    const url = urlOf(req),
      m = /^\/session\/([^/]+)$/.exec(url.pathname);
    // no other site's page, which would come in from the host's own computer without the password
    if (req.headers.origin && !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.origin)) return socket.destroy();
    const ws = acceptUpgrade(req, socket, { maxIn: MAX_FRAME, maxOut: MAX_WAITING });
    if (!ws) return;
    // one room; no hosts from outside, and no resumes (a reconnect is a fresh join)
    if (!m || m[1] !== room || url.searchParams.get('role') !== 'join') return ws.close(4004, 'no such game');
    session.attach(ws, String(url.searchParams.get('name') || 'Player').slice(0, 24));
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () =>
      resolve({
        server,
        port: server.address().port,
        close: () => new Promise(r => (server.closeAllConnections?.(), server.close(() => r())))
      })
    );
  });
}
