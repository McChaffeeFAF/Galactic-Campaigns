// Galactic War fork (GPL-3.0-or-later): a minimal Space Battlefront client in Node, for tests and probes (network
// phase 1). It speaks what a browser's NetSession and SpaceNet client send (net.js, spacenet.js), over Node's own
// WebSocket, and reads the host's battle state with upstream's own stream (battlefrontstream.js); it draws nothing.
//
//   const c = await joinBattle({ port, room });  c.take(id); c.pose(id, [x, y, z, heading, pitch, roll, speed]);
//   c.units: Map id -> { x, y, z, heading }   c.start: the ss-start message   c.setup: the battle set-up
import { BattlefrontStream } from '../public/js/game/battlefrontstream.js';
import { UNIT } from '../public/js/game/spacerecord.js';

export async function joinBattle({ port, room, name = 'Node client', host = '127.0.0.1' }) {
  const ws = new WebSocket(`ws://${host}:${port}/session/${room}?name=${encodeURIComponent(name)}&role=join`);
  const c = {
    ws,
    id: null,
    setup: null,
    start: null,
    units: new Map(),
    battle: null,
    steps: 0,
    bytes: 0,
    waits: [],
    took: new Map(),
    parts: new Map(),
    send(m) {
      ws.send(JSON.stringify({ t: 'to', to: 0, d: { m: JSON.stringify(m) } }));
    },
    take(id) {
      c.send({ k: 'ss-take', id });
      return c.until(() => c.took.get(id));
    },
    pose(id, p) {
      // the host drops poses made before a correction it sent (battlefrontstream.js revision)
      c.send({ k: 'ss-pose', revision: c.battle.revision, id, t: Math.round(performance.now()), p });
    },
    // resolves when test() returns something truthy after a message, or rejects after ms
    until(test, ms = 10000) {
      const v = test();
      if (v) return Promise.resolve(v);
      return new Promise((resolve, reject) => {
        const W = { test, resolve, timer: setTimeout(() => (c.waits.splice(c.waits.indexOf(W), 1), reject(new Error('timed out'))), ms) };
        c.waits.push(W);
      });
    },
    close() {
      c.battle?.close();
      try {
        ws.send('{"t":"bye"}');
        ws.close();
      } catch {}
    }
  };
  const settle = () => {
    for (const W of c.waits.slice()) {
      const v = W.test();
      if (v) {
        clearTimeout(W.timer);
        c.waits.splice(c.waits.indexOf(W), 1);
        W.resolve(v);
      }
    }
  };
  // a whole picture of the battle, rebuilt from the changes the host sends
  const apply = (snapshot, events) => {
    c.steps++;
    const U = snapshot.units;
    for (let o = 0; o < U.length; o += UNIT) c.units.set(U[o], { ...c.units.get(U[o]), x: U[o + 2], y: U[o + 3], z: U[o + 4], heading: U[o + 5] });
    for (const [on, name, args] of events) if (on === 'net' && name === 'end') c.end = { winner: args[0] };
    settle();
  };
  const session = { on: () => () => {}, send: (peer, m) => c.send(m) };
  c.battle = new BattlefrontStream({ game: {}, session, role: 'client', peers: new Set([0]), correctPosition() {} }, { apply });
  const handle = m => {
    if (m._part !== undefined) {
      let got = c.parts.get(m._part);
      if (!got) c.parts.set(m._part, (got = { have: 0, s: new Array(m.n) }));
      got.s[m.i] = m.s;
      if (++got.have < m.n) return;
      c.parts.delete(m._part);
      m = JSON.parse(got.s.join(''));
    }
    if (c.battle.receive(0, m)) {
      // battle state, handled by the stream
    } else if (m.k === 'sh-setup') c.setup = m.setup;
    else if (m.k === 'ss-start') {
      c.start = m;
      for (const s of m.list) c.units.set(s.wid, { x: s.x, y: s.y, z: 0, heading: s.heading, player: s.player });
    } else if (m.k === 'ss-took') c.took.set(m.id, { ok: m.ok });
    settle();
  };
  ws.onmessage = e => {
    c.bytes += e.data.length;
    const msg = JSON.parse(e.data);
    if (msg.t === 'welcome') {
      c.id = msg.id;
      // as main.js ?mpjoin: hello and sh-hello until the host answers, then ss-ready
      c.send({ k: 'hello', name, data: null });
      c.send({ k: 'sh-hello' });
    } else if (msg.t === 'from' && typeof msg.d?.m === 'string') handle(JSON.parse(msg.d.m));
  };
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = () => reject(new Error('could not connect'));
  });
  await c.until(() => c.setup, 20000);
  c.send({ k: 'ss-ready' });
  await c.until(() => c.start, 20000);
  return c;
}
