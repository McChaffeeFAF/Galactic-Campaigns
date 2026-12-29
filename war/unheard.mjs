// Galactic War fork (GPL-3.0-or-later): a battle none of its players receives stands still (DESIGN.md §6 decision 447).
//
// When the host's computer is choked, a battle's process runs on while its pictures wait to be passed along: at minute 109 of a war
// six players in two battles saw nothing new for a minute, and one lost their flagship in it. Every page acknowledges the pictures it
// gets. Once none of a battle's players has for QUIET ms, the battle waits for them. One player's bad line never holds the others,
// and it is held for MOST ms at most, which it earns back slowly while it runs: a page that answers only now and then can't freeze it.
export const QUIET = 3000,
  MOST = 60000,
  EARNS = 0.1, // of the time it runs
  LEAST = 10000; // what must be left for a new wait

export class Unheard {
  /** `connections`: the stream's own, by peer (campaignstream.js); `peers`: those of the players in the battle, not who watches. */
  constructor(connections, peers) {
    Object.assign(this, { connections, peers, heard: new Map(), left: MOST, held: false, asked: null });
  }
  quiet(peer, now) {
    const c = this.connections.get(peer);
    if (!c?.acknowledged) return false; // (a page that is still loading)
    const last = this.heard.get(peer);
    if (!last || last.n !== c.acknowledged || c.sequence <= c.acknowledged) this.heard.set(peer, { n: c.acknowledged, at: now });
    return now - this.heard.get(peer).at > QUIET;
  }
  /** Whether the battle waits now. Asked at every turn of its clock. */
  holds(now) {
    const peers = this.peers(),
      quiet = peers.filter(p => this.quiet(p, now)); // (each is looked at, so that none is found quiet by surprise later)
    for (const p of this.heard.keys()) if (!peers.includes(p)) this.heard.delete(p);
    const passed = now - (this.asked ?? now),
      held = peers.length > 0 && quiet.length === peers.length && this.left > (this.held ? 0 : LEAST);
    this.held = held;
    this.asked = now;
    this.left = held ? this.left - passed : Math.min(MOST, this.left + passed * EARNS);
    return held;
  }
}
