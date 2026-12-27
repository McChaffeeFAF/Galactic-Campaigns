// Galactic War fork (GPL-3.0-or-later): the enemy's heroes and commanders on the galaxy map (DESIGN.md §6 decision 353): where a side
// sees them now, else where it saw them last and when. Only what the fog of war lets that side see is ever noted.
import { db } from '../../gamedata.js';
import { enemy, hidden } from '../galacticrelation.js';
import { intelligence, unitVisible, visibleTransit } from '../galacticfog.js';
import { commanderFace } from './avatar.js';
import { rankTitle } from './commanderkit.js';
import { namedMember } from './herotype.js';
import { clock } from './wayfinding.js';

/** Seconds after which somebody who is dead, and wasn't seen to die, is no longer shown. */
const FORGET = 900;
const heroType = t => (!t ? null : t.bool('Is_Named_Hero') ? t : namedMember(t));

/**
 * Looks at the map for a side and notes whom it sees. `players` are the others of a hosted war ({ id, faction, name, avatar, rank,
 * nids, flagship }); `seen` (a Map) keeps the sightings: id -> { id, player?, type, planet, moving, at, now }.
 */
export function lookOut(g, viewer, players, seen) {
  const alive = new Set();
  for (const s of seen.values()) s.now = false;
  const byNid = new Map();
  for (const p of players) if (enemy(viewer, p.faction)) for (const n of p.nids || []) byNid.set(n, p);
  const note = (id, u, f, more) => {
    alive.add(id);
    const old = seen.get(id);
    if (old?.now && old.flag) return; // (their flagship tells where they are, not a ship on its way to them)
    const at = f.leg ? f.leg.b : f.planet;
    if (!(f.leg ? visibleTransit(g, f, viewer) : g.planets[at] && unitVisible(g, u, viewer, g.planets[at], { owner: f.owner }))) return;
    seen.set(id, { id, planet: at, moving: !!f.leg, at: g.time, now: true, fleet: f, ...more });
  };
  for (const f of g.fleets) {
    if (!enemy(viewer, f.owner) || hidden(f)) continue;
    for (const u of f.units) {
      if (u.dead) continue;
      const p = byNid.get(u.nid),
        type = heroType(u.carries || u.type);
      if (p) note('player:' + p.id, u, f, { player: p, type: u.carries || u.type, flag: u.nid === p.flagship });
      else if (type) note('hero:' + type.name, u, f, { type, flag: true });
    }
  }
  // the dead stay where they were last seen until the side looks there again, or for a while: it doesn't know
  for (const [id, s] of seen)
    if (!alive.has(id) && (intelligence(g, g.planets[s.planet])?.fleetContents || g.time - s.at > FORGET)) seen.delete(id);
  return seen;
}

/** Word of an enemy player at a world, as when they come to a battle of the side's: a sighting as good as one's own eyes. */
export function heardOf(g, seen, player, planet) {
  const id = 'player:' + player.id,
    old = seen.get(id);
  if (old?.now && old.planet === planet) return;
  seen.set(id, { type: null, ...old, id, player, planet, moving: false, at: g.time, now: false, fleet: null });
}

/** Players first, then those in sight, then the latest seen. */
export const sorted = seen => [...seen.values()].sort((a, b) => !!b.player - !!a.player || b.now - a.now || b.at - a.at);

/** "At Kuat now", "On the way to Kuat", "Last seen at Kuat, 3:20 ago". */
export const whereSeen = (g, s, name = p => db.t(p.type.str('Text_ID')) || p.name) => {
  const at = name(g.planets[s.planet]);
  if (s.now) return s.moving ? `On the way to ${at}` : `At ${at} now`;
  return `Last seen ${s.moving ? 'on the way to' : 'at'} ${at}, ${clock(g.time - s.at)} ago`;
};

/** The enemy hero row of the galaxy map (galactichud.js): portraits to click, dimmed when out of sight. */
export function sightedHeroes({ galaxy: g, me }, player) {
  if (g.observer) return []; // (who watches sees everyone in the other row)
  lookOut(g, me, new Set(g.warOthers?.values() || []), (g.warSeen ||= new Map()));
  return sorted(g.warSeen).map(s => {
    const p = s.player,
      where = whereSeen(g, s),
      face = p && commanderFace(p);
    return {
      e: { id: 'seen:' + s.id, player, healthFrac: 1, planet: s.planet, fleet: s.now ? s.fleet : null },
      type: s.type,
      face,
      sighted: true,
      dim: !s.now,
      description: p ? '' : where,
      commander: p ? { face, rank: rankTitle(p.rank || 0, p.faction), name: p.name || '', about: where } : null
    };
  });
}
