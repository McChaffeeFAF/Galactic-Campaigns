// Galactic War fork (GPL-3.0-or-later): kills in a hosted battle, on the players' own pages (DESIGN.md §6 decision 391).
//
// The score of Space Battlefront is kept by the page that sees a ship die at somebody's hands (spaceshooter.js died). In a hosted
// battle ships die on the host, and a page only saw them gone: no kill, assist or point was ever counted there. The host now tells
// each page of every loss and who dealt it, before the state in which the ship is gone, and the page counts it by its usual rules.
import { isWarBattle } from './battlemap.js';
import { noteLoss } from './rosterlist.js';

/** On the host: `from` hits `u`. (The pilot's part of the game, which keeps this for its own score, doesn't see the hits there.) */
export function noteHit(net, u, from) {
  if (from && u) (net.warHitBy ||= new WeakMap()).set(u, from);
}

/** On the host: `u` was destroyed. It is the kill of whoever hit it last, as in the pilot's own score. */
export function tellKill(net, u) {
  if (!isWarBattle(net.game.setup || {})) return;
  noteLoss((net.warLost ||= new Map()), u); // (the list of ships says how many each has lost: roster.js)
  if (!net.peers.size) return;
  const by = net.warHitBy?.get(u),
    m = { k: 'war-kill', t: u.id, b: by?.id || 0 };
  for (const peer of net.peers.keys()) net.session.send(peer, m);
}

/** On a page: true when the message was one of these. */
export function hearKill(net, shooter, m) {
  if (m.k !== 'war-kill') return false;
  const u = shooter && net.mirror.byW.get(m.t);
  if (!u || u === shooter.me || u.isSquad) return true; // (one's own loss comes by itself: ss-died)
  const by = m.b ? net.mirror.byW.get(m.b) : null;
  if (by) shooter.lastBy.set(u, by);
  else shooter.lastBy.delete(u);
  shooter.died(u);
  return true;
}
