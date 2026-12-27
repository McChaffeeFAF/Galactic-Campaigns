// Galactic War fork (GPL-3.0-or-later): a hosted war's way out to the relay (war/relay.mjs; LAUNCHER.md).
//
// The war server connects out, so nothing is opened on the host's router. Each player the relay announces becomes a connection of
// the same BattleSession the host's own browser uses (battlerelay.mjs): the war can't tell them apart, but for `remote`, which
// is who must give the password (warseats.mjs). When the relay is lost its players are gone; it tries again until it is back.
//
// Whoever is let in is offered a direct connection (directlink.mjs) if there is an `rtc` to make one with. Where two
// have broken off soon after they opened, players from that address stay on the relay while the war is hosted: they would only fall out
// again. (One break says little: a player who leaves looks the same.)
import { DirectLink, FENCE } from './directlink.mjs';

const SOON = 60000, // milliseconds a direct connection lasts if there is nothing wrong with it
  BREAKS = 2;
const PING = 25000,
  SLOWEST = 30000;
const FROM_HOST = '{"t":"from","from":0,'; // how BattleSession begins each message to a player

const today = () => Math.floor(Date.now() / 86400000);

export class HostLink {
  /** `address`: http(s)://...; `owner`: 48 hex digits that make the room this host's; `meta()`: the list's line, or null for unlisted. */
  constructor({ session, address, room, owner, meta = () => null, rtc = null }) {
    Object.assign(this, { session, room, owner, meta, rtc });
    this.broke = new Map(); // the addresses (tags) whose direct connections broke off soon -> how often
    this.url = address.replace(/\/+$/, '').replace(/^http/, 'ws') + `/session/${room}?role=host`;
    this.state = 'connecting'; // 'open', 'lost', 'refused'
    this.why = '';
    this.slowDay = -1; // the day (UTC) on which this computer has sent what the relay lets one address send
    this.players = new Map(); // the relay's id -> the connection
    this.tries = 0;
    this.connect();
  }

  connect() {
    if (this.closed) return;
    const ws = (this.ws = new WebSocket(this.url));
    let ping;
    ws.onopen = () => {
      ws.send(JSON.stringify({ t: 'credentials', owner: this.owner }));
      ping = setInterval(() => this.up('{"t":"ping"}'), PING);
      ping.unref?.();
    };
    ws.onmessage = e => {
      let m;
      try {
        m = JSON.parse(e.data);
      } catch {
        return;
      }
      if (!m || typeof m !== 'object') return;
      if (m.t === 'welcome') {
        this.state = 'open';
        this.why = '';
        this.slowDay = -1; // (it says so again if it still holds)
        this.tries = 0;
        this.said = null;
        this.list();
      } else if (m.t === 'slowed') this.slowDay = today();
      else if (m.t === 'join') this.arrive(m.id, m.name, m.tag);
      else if (m.t === 'leave') this.leave(m.id);
      else if (m.t === 'from' && typeof m.d?.m === 'string') this.players.get(m.from)?.hear(m.d.m);
      else if (m.t === 'from' && m.d?.rtc) this.players.get(m.from)?.direct?.onSignal(m.d.rtc);
    };
    ws.onerror = () => {};
    ws.onclose = e => {
      clearInterval(ping);
      if (this.ws !== ws) return;
      for (const id of [...this.players.keys()]) this.leave(id);
      this.why = e.reason || 'the relay could not be reached';
      // the code is somebody else's, or this war is hosted from another window: trying again would not help
      this.state = e.code === 4009 || e.code === 4005 ? 'refused' : 'lost';
      if (this.closed || this.state === 'refused') return;
      const wait = Math.min(SLOWEST, 1000 * 2 ** this.tries++);
      this.retry = setTimeout(() => this.connect(), wait * (0.75 + Math.random() / 2));
    };
  }

  /** Over the relay's share for one address: everything goes slowly until midnight (UTC). */
  get slowed() {
    return this.slowDay === today();
  }

  /** How many players have a direct connection. */
  get direct() {
    return [...this.players.values()].filter(p => p.direct?.state === 'on').length;
  }

  up(text) {
    if (this.ws?.readyState === 1) this.ws.send(text);
  }

  arrive(id, name, tag) {
    this.leave(id);
    const on = { message: [], close: [] },
      player = {
        open: true,
        remote: true,
        tag: String(tag || ''), // the same for all from one address
        on: (ev, fn) => on[ev].push(fn),
        direct: null,
        hear: m => {
          if (!player.open) return;
          if (m === FENCE) return player.direct?.fenced();
          const text = JSON.stringify({ t: 'to', to: 0, d: { m } });
          on.message.forEach(fn => fn(text));
        },
        // (the relay has greeted them itself; the text goes on as it is, only the envelope changes)
        send: text => {
          if (!player.open || !text.startsWith(FROM_HOST)) return;
          if (/^(on|fenced)$/.test(player.direct?.state) && player.direct.send(JSON.parse(text).d.m)) return;
          this.up(`{"t":"to","to":${id},` + text.slice(FROM_HOST.length));
        },
        admit: () => {
          this.up(JSON.stringify({ t: 'admit', id }));
          if (!this.rtc || player.direct || !player.open || this.broke.get(player.tag) >= BREAKS) return;
          const to = d => this.up(JSON.stringify({ t: 'to', to: id, d })),
            began = performance.now();
          try {
            player.direct = new DirectLink({
              RTCPeerConnection: this.rtc.RTCPeerConnection,
              signal: rtc => to({ rtc }),
              relay: m => to({ m }),
              heard: player.hear,
              stay: () => to({ relay: true }),
              lost: () => {
                if (performance.now() - began > SOON) this.broke.delete(player.tag);
                else this.broke.set(player.tag, (this.broke.get(player.tag) || 0) + 1);
                player.close();
              }
            });
          } catch (e) {
            console.error('no direct connection:', e.message);
          }
        },
        close: () => {
          if (!player.open) return;
          this.up(JSON.stringify({ t: 'kick', id }));
          this.leave(id);
        },
        gone: () => {
          player.open = false;
          player.direct?.close();
          on.close.forEach(fn => fn());
        }
      };
    this.players.set(id, player);
    this.session.attach(player, String(name || 'Player').slice(0, 24));
  }
  leave(id) {
    const p = this.players.get(id);
    if (!p) return;
    this.players.delete(id);
    p.gone();
  }

  /** Tells the list what changed. Call it now and then. */
  list() {
    if (this.state !== 'open') return;
    const meta = JSON.stringify(this.meta() || null);
    if (meta === this.said) return;
    this.said = meta;
    this.up(`{"t":"meta","meta":${meta}}`);
  }

  close() {
    this.closed = true;
    clearTimeout(this.retry);
    this.up('{"t":"bye"}');
    this.ws?.close();
    for (const id of [...this.players.keys()]) this.leave(id);
    this.rtc?.end?.();
  }
}
