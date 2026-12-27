// Galactic War fork (GPL-3.0-or-later): the players' connections as a hosted war's battle sees them (DESIGN.md §6 decision 309).
//
// The battle runs in a process of its own (battleworker.mjs) and has no port: the players are connected to the war, which passes
// what they say to the battle and back (seatbattles.mjs). To SpaceNet this looks like a host NetSession, as BattleSession does.
// Only the war lets anyone in: nothing a page says seats it.

export class WireSession {
  /** `out(peer, message)` takes a message to a player's page. */
  constructor(out) {
    this.out = out;
    this.id = 0;
    this.host = true;
    this.gated = true;
    this.handlers = {};
    this.peers = new Set();
    this.admitted = new Set();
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

  // ---- the war's end ----

  join(peer, name) {
    if (this.peers.has(peer)) return;
    this.peers.add(peer);
    this.emit('join', peer, name);
  }
  receive(peer, m) {
    if (this.admitted.has(peer) && m && typeof m === 'object') this.emit('message', peer, m);
  }
  lost(peer) {
    if (!this.peers.delete(peer)) return;
    this.admitted.delete(peer);
    this.emit('leave', peer);
  }

  // ---- what SpaceNet calls ----

  send(peer, m) {
    if (this.peers.has(peer)) this.out(peer, m);
  }
  sendFast(peer, m) {
    this.send(peer, m);
  }
  broadcast(m, except = null) {
    for (const p of this.admitted) if (p !== except) this.send(p, m);
  }
  admit(peer) {
    if (this.peers.has(peer)) this.admitted.add(peer);
  }
  kick(peer) {
    this.lost(peer);
  }
  close() {
    for (const p of [...this.peers]) this.lost(p);
  }
  rates() {
    return {};
  }
}
