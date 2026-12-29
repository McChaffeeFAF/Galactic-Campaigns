// Galactic War fork (GPL-3.0-or-later): where Avi Singh is, and which worlds earn more by it (DESIGN.md §6 decision 465; envoy.js has the rest).
// By itself, as galacticeconomy.js asks it. Read from the fleets alone, so a joined page works out the same.
import { isHeroShip, RAXUS } from './heroshipdata.js';
import { warLine } from './warcards.js';

warLine('TEXT_WAR_VOICE_OF_RAXUS', 'Voice of Raxus'); // (in a world's list of what it earns)

const key = x => String(x || '').toUpperCase();
const CIS = 'CIS';
/** The world he is parked at, or -1. */
export function voicePlace(g) {
  for (const f of g.fleets)
    if (!f.leg && f.planet >= 0 && key(f.owner) === CIS && f.units.some(u => !u.dead && isHeroShip((u.carries || u.type)?.name, 'avi')))
      return f.planet;
  return -1;
}

/** A battle is over (galacticstory.js battleFinished): one at either world ends his talks, also one that was settled at once. */
export function raxusBattle(ai, planet) {
  const on = ai?.raxus?.on;
  if (on && planet && (planet.index === on.p || planet.index === on.at)) on.broken = true;
}

const memo = new WeakMap();
/** The share more a world earns by him, for whoever owns it or would. */
export function voiceShare(g, planet, owner = planet.owner) {
  if (key(owner) !== CIS || !g.links || !g.fleets) return 0;
  const p = voicePlace(g);
  if (p < 0) return 0;
  let m = memo.get(g);
  if (m?.p !== p) {
    const near = new Set([p]);
    let row = [p];
    for (let i = 0; i < RAXUS.reach; i++) {
      row = row.flatMap(q => (g.links[q] || []).map(l => l.to)).filter(q => !near.has(q) && near.add(q));
    }
    memo.set(g, (m = { p, near }));
  }
  return m.near.has(planet.index) ? RAXUS.income : 0;
}
