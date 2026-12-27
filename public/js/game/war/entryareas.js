// Galactic War fork (GPL-3.0-or-later): an entry area for each faction in a war battle (DESIGN.md §6, decision 124).
//
// Each faction in a war space battle gets one entry area, and its starting ships and reinforcements arrive there. The
// defender's is by its station, or where the map puts its defenders. The others go round the map's edge on a ring
// about the map's centre, starting from the defender's side: a faction's allies (the same team) sit next to it, a
// small step apart, and enemies a wide step apart. A faction's two players in a war battle (the player's fleet and the
// AI part, war/battlecontrol.js) share their faction's area.
//
// Each ring slot takes the map's own entry markers where they fit (the attacker entry and mercenary entry markers, and
// the skirmish spawn point markers; a cluster of them is one spot), otherwise a spot computed on the ring, inside the
// playable bounds. Placement is a pure function of the map, the teams and the station, so every peer gets the same
// areas. They reach the battle thread through what already travels there: each team's spawnPoints and each player's
// spawn (spaceprobe.js). A war battle is known by its map: war/battlemap.js marks a war battle's map with warScale.
//
// Jitter draws from the battle's seeded random (simRandom), as sim.js does, and only in war battles.

import { simRandom } from '../simrandom.js';
import { reserveSpot } from './officertactics.js';
import { warOtherEntry } from './arrivals.js';

/** The scale a battle's map was spread by: WAR_MAP_SCALE for a war battle (war/battlemap.js), else 1. */
export const warScaleOf = map => (map && map.warScale > 0 ? map.warScale : 1);
/** Whether a battle's map is a war battle's (war/battlemap.js scaleBattleMap marks it). */
export const isWarMap = map => warScaleOf(map) !== 1;

// Tuning, as fractions of the playable bounds' diagonal unless named otherwise.
export const AREA = {
  close: 15000, // decision 325: enemies' areas are drawn in to about this far from the defender's, whatever the map's size
  enemies: 0.8, // ... and never nearer each other than this share of it
  inset: 0.08, // the ring's spots stay this far (of the shorter side) inside the playable bounds
  cluster: 0.08, // entry markers this close together are one spot
  apart: 0.2, // a marker spot must be this far from every area already placed
  byStation: 0.15, // the defenders' marker counts as by the station within this distance
  centre: 0.1, // (of the shorter half side) a defender closer to the centre than this has no side of its own
  edge: 0.4, // (of the distance to the edge along its bearing) a marker spot nearer the centre is mid-map, not an entry
  allyStep: 1, // ring step weights: allies a small step apart,
  enemyStep: 2.5, // enemies a wide one
  allyMax: Math.PI / 3, // and allies at most this far apart round the ring
  radius: 1500, // an area's radius (times the map's scale), and at most 7% of the diagonal on a small map
  jitter: 450 // arrivals spread this far either side of an area's centre (times the map's scale), as spacefleet.js entry
};

const up = s => String(s || '').toUpperCase();
const ENTRY_MARKER = /^(ATTACKER ENTRY POSITION|MERCENARY ENTRY MARKER|(TEAM|PLAYER) \d+ SPAWN POINT MARKER)$/;
const markerName = o =>
  (o.role ? `TEAM ${String(o.team).padStart(2, '0')} ${o.role}` : o.type?.name || '').toUpperCase().replace(/[\s_]+/g, ' ');
const angleGap = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

/** The factions in a battle, in a fixed order: by team, then the team's own faction first and the rest by name. */
export function battleFactions(teams) {
  const out = [];
  teams.forEach((t, team) => {
    if (!t || t.mapSide) return;
    const names = [...new Set((t.players || []).filter(p => p.id >= 0 && p.factionName).map(p => up(p.factionName)))];
    if (!names.length) return;
    const own = up(t.factionName);
    names.sort((a, b) => (a === own ? -1 : b === own ? 1 : a < b ? -1 : a > b ? 1 : 0));
    for (const faction of names) out.push({ faction, team });
  });
  return out;
}

/** The map's entry spots: its entry markers, a cluster of nearby markers as one spot (in map order). */
export function entrySites(map, link) {
  const marks = (map.objects || []).filter(o => o.pos && ENTRY_MARKER.test(markerName(o)));
  const sites = [];
  for (const o of marks) {
    const near = sites.find(s => s.marks.some(m => Math.hypot(m.pos[0] - o.pos[0], m.pos[1] - o.pos[1]) <= link));
    if (near) near.marks.push(o);
    else sites.push({ marks: [o], name: markerName(o) });
  }
  return sites.map(s => ({
    x: s.marks.reduce((a, m) => a + m.pos[0], 0) / s.marks.length,
    y: s.marks.reduce((a, m) => a + m.pos[1], 0) / s.marks.length,
    name: s.name,
    count: s.marks.length
  }));
}

/**
 * The entry areas of a war battle: one per faction, as [{ faction, team, defender, x, y, heading, r, from }].
 * `from` says where it came from: 'defend' (the defenders' marker), 'station', a marker spot ('marker:<name>'),
 * 'ring' (a spot computed on the ring) or 'centre'.
 *
 * map: the battle's map (spread out already); bounds: { min: {x, y}, max: {x, y} }, the playable bounds;
 * teams: the battle's teams (each with factionName, players and mapSide); defenderTeam: the defender's team index;
 * defend: the defenders' marker or null; station: the defender's station as placed ({x, y}) or null.
 */
export function warEntryAreas({ map, bounds, teams, defenderTeam, defend = null, station = null }) {
  const factions = battleFactions(teams);
  if (!factions.length) return [];
  const k = warScaleOf(map),
    { min, max } = bounds,
    W = max.x - min.x,
    H = max.y - min.y,
    diag = Math.hypot(W, H),
    cx = (min.x + max.x) / 2,
    cy = (min.y + max.y) / 2,
    m = AREA.inset * Math.min(W, H),
    lo = { x: min.x + m, y: min.y + m },
    hi = { x: max.x - m, y: max.y - m },
    inside = p => ({ x: Math.min(hi.x, Math.max(lo.x, p.x)), y: Math.min(hi.y, Math.max(lo.y, p.y)) }),
    r = Math.min(AREA.radius * k, 0.07 * diag);
  // where a bearing from the centre meets the inset bounds
  const edgeAt = th => {
    const dx = Math.cos(th),
      dy = Math.sin(th),
      t = Math.min(dx ? (dx > 0 ? hi.x - cx : lo.x - cx) / dx : Infinity, dy ? (dy > 0 ? hi.y - cy : lo.y - cy) / dy : Infinity);
    return { x: cx + dx * t, y: cy + dy * t, t };
  };

  // the defender's area: by its station, else where the map puts its defenders, else the centre
  const defender =
    factions.find(f => f.team === defenderTeam && up(teams[f.team]?.factionName) === f.faction) ||
    factions.find(f => f.team === defenderTeam);
  let home = null;
  if (defender) {
    if (station && defend && Math.hypot(defend.x - station.x, defend.y - station.y) <= AREA.byStation * diag)
      home = { ...defend, from: 'defend' };
    else if (station) {
      // a spot off the station, toward the battle's centre (or along the map's x axis when the station is at it)
      const d = Math.hypot(cx - station.x, cy - station.y),
        step = Math.min(d, 0.06 * diag),
        th = d > 1 ? Math.atan2(cy - station.y, cx - station.x) : 0;
      home = { x: station.x + Math.cos(th) * step, y: station.y + Math.sin(th) * step, from: 'station' };
    } else if (defend) home = { ...defend, from: 'defend' };
    else home = { x: cx, y: cy, from: 'centre' };
  }

  const sites = entrySites(map, AREA.cluster * diag).map(s => ({ ...s, ...inside(s) }));
  // the ring's origin: the defender's bearing from the centre, or opposite the entry spot nearest it
  let origin = 0;
  if (home && Math.hypot(home.x - cx, home.y - cy) > AREA.centre * Math.min(W, H) * 0.5) origin = Math.atan2(home.y - cy, home.x - cx);
  else if (home && sites.length) {
    const s = [...sites].sort((a, b) => Math.hypot(a.x - home.x, a.y - home.y) - Math.hypot(b.x - home.x, b.y - home.y))[0];
    origin = Math.atan2(s.y - cy, s.x - cx) + Math.PI;
  }

  // the ring: the defender's team first with the defender in its middle, then the other teams in order
  const groups = [];
  for (const f of factions) {
    let g = groups.find(x => x.team === f.team);
    if (!g) groups.push((g = { team: f.team, list: [] }));
    g.list.push(f);
  }
  groups.sort((a, b) => (a.team === defenderTeam ? -1 : b.team === defenderTeam ? 1 : a.team - b.team));
  if (defender && groups[0]?.team === defenderTeam) {
    const rest = groups[0].list.filter(f => f !== defender),
      mid = Math.floor(rest.length / 2);
    groups[0].list = [...rest.slice(0, mid), defender, ...rest.slice(mid)];
  }
  const seq = groups.flatMap(g => g.list),
    n = seq.length,
    G = groups.length,
    allies = n - G,
    step = (2 * Math.PI) / Math.max(1, allies * AREA.allyStep + (G > 1 ? G : 0) * AREA.enemyStep),
    ally = G > 1 ? Math.min(AREA.allyMax, step * AREA.allyStep) : (2 * Math.PI) / n,
    enemy = G > 1 ? (2 * Math.PI - allies * ally) / G : ally;
  const gaps = seq.map((f, i) => (seq[(i + 1) % n].team === f.team ? ally : enemy));
  const ring = [0];
  for (let i = 1; i < n; i++) ring.push(ring[i - 1] + gaps[i - 1]);
  const at = defender ? ring[seq.indexOf(defender)] : 0;
  const bearing = seq.map((f, i) => origin + ring[i] - at);

  // place: the defender first, then the others from the defender's enemies outward, each on its ring slot
  const areas = new Map(),
    taken = new Set();
  if (defender) areas.set(defender, { ...home });
  const order = seq
    .filter(f => f !== defender)
    .sort((a, b) => (a.team === defenderTeam) - (b.team === defenderTeam) || seq.indexOf(a) - seq.indexOf(b));
  for (const f of order) {
    const i = seq.indexOf(f),
      th = bearing[i],
      tol = Math.min(gaps[i], gaps[(i - 1 + n) % n]) / 2,
      spot = edgeAt(th);
    let best = null,
      bd = Infinity;
    for (const s of sites) {
      if (taken.has(s)) continue;
      const sb = Math.atan2(s.y - cy, s.x - cx),
        d = angleGap(sb, th);
      if (d > tol) continue;
      if (Math.hypot(s.x - cx, s.y - cy) < AREA.edge * edgeAt(sb).t) continue;
      if ([...areas.values()].some(a => Math.hypot(a.x - s.x, a.y - s.y) < AREA.apart * diag)) continue;
      if (d < bd) {
        bd = d;
        best = s;
      }
    }
    if (best) {
      taken.add(best);
      areas.set(f, { x: best.x, y: best.y, from: 'marker:' + best.name });
      // its allies still to place keep their step from it round the ring
      const turn = Math.atan2(Math.sin(Math.atan2(best.y - cy, best.x - cx) - th), Math.cos(Math.atan2(best.y - cy, best.x - cx) - th));
      seq.forEach((g, j) => {
        if (g.team === f.team && !areas.has(g)) bearing[j] += turn;
      });
      continue;
    }
    // a computed spot keeps clear of the areas placed already: it slides round the ring, away from the nearest
    let th2 = th,
      p = spot;
    for (let tries = 0; tries < 24; tries++) {
      const near = [...areas.values()].find(a => Math.hypot(a.x - p.x, a.y - p.y) < 2.5 * r);
      if (!near) break;
      const side = Math.sin(th2 - Math.atan2(near.y - cy, near.x - cx)) >= 0 ? 1 : -1;
      th2 += side * (tol / 6);
      p = edgeAt(th2);
    }
    areas.set(f, { x: p.x, y: p.y, from: 'ring' });
  }

  drawIn(areas, defender, inside, r);

  // each faces the nearest enemy area, else the centre
  return seq.map(f => {
    const a = areas.get(f);
    let foe = null,
      fd = Infinity;
    for (const [g, b] of areas)
      if (g.team !== f.team) {
        const d = Math.hypot(b.x - a.x, b.y - a.y);
        if (d < fd) {
          fd = d;
          foe = b;
        }
      }
    const tx = foe ? foe.x : cx,
      ty = foe ? foe.y : cy;
    return {
      faction: f.faction,
      team: f.team,
      defender: f === defender,
      x: a.x,
      y: a.y,
      heading: Math.atan2(ty - a.y, tx - a.x),
      r,
      from: a.from
    };
  });
}

/**
 * Decision 325: draws the areas in toward the defender's, which stays where it is: each enemy team until its nearest area is
 * AREA.close from it, the defender's allies by as much. Then they keep clear of each other. With no defender nothing moves.
 */
function drawIn(areas, defender, inside, r) {
  const home = defender && areas.get(defender);
  if (!home) return;
  const from = a => Math.hypot(a.x - home.x, a.y - home.y),
    pull = (a, k) => Object.assign(a, { x: home.x + (a.x - home.x) * k, y: home.y + (a.y - home.y) * k }),
    list = [...areas].filter(([, a]) => a !== home),
    teams = new Set(list.map(([f]) => f.team).filter(t => t !== defender.team));
  const all = [...areas],
    apart = all.map(([, a]) => all.map(([, b]) => Math.hypot(b.x - a.x, b.y - a.y))); // as the map had them
  let least = 1;
  for (const t of teams) {
    const own = list.filter(([f]) => f.team === t).map(([, a]) => a),
      k = Math.min(1, AREA.close / Math.max(1, Math.min(...own.map(from))));
    least = Math.min(least, k);
    for (const a of own) pull(a, k);
  }
  for (const [f, a] of list) if (f.team === defender.team) pull(a, least);
  for (let pass = 0; pass < 40; pass++)
    for (let i = 0; i < all.length; i++)
      for (let j = i + 1; j < all.length; j++) {
        const [f, a] = all[i],
          [g, b] = all[j],
          want = Math.min(apart[i][j], f.team === g.team ? 2.5 * r : AREA.close * AREA.enemies),
          d = Math.hypot(b.x - a.x, b.y - a.y);
        if (d >= want - 1) continue;
        const ux = d > 1 ? (b.x - a.x) / d : 1,
          uy = d > 1 ? (b.y - a.y) / d : 0,
          half = a === home || b === home ? want - d : (want - d) / 2;
        if (a !== home) Object.assign(a, inside({ x: a.x - ux * half, y: a.y - uy * half }));
        if (b !== home) Object.assign(b, inside({ x: b.x + ux * half, y: b.y + uy * half }));
      }
}

/** The area of a player's faction, or null. */
export const areaOf = (areas, p) =>
  areas.find(a => a.team === p.team?.id && a.faction === up(p.factionName)) || areas.find(a => a.faction === up(p.factionName)) || null;

/**
 * Hands a war battle's areas to its teams and players: each team's spawn points become its own faction's area, and
 * each player's spawn its faction's (both travel to the battle thread). Returns the areas.
 */
export function applyWarEntryAreas(teams, areas) {
  teams.forEach((t, team) => {
    if (!t || t.mapSide) return;
    const own = areas.find(a => a.team === team && a.faction === up(t.factionName)) || areas.find(a => a.team === team);
    if (!own) return;
    t.spawnPoints.length = 0;
    t.spawnPoints.push({ x: own.x, y: own.y, heading: own.heading });
    for (const p of t.players) {
      if (p.id < 0) continue;
      const a = areaOf(areas, p) || own;
      p.spawn = a === own ? t.spawnPoints[0] : { x: a.x, y: a.y, heading: a.heading };
    }
  });
  return areas;
}

/**
 * Decision 359: the entry area of a faction that comes to a battle already being fought. A new team's lies about AREA.close from the
 * defender's, on the bearing furthest from every area there is and from the ships where they
 * are by then; one that joins a team there comes in where that team does.
 */
export function lateEntryArea(w, team, faction) {
  const areas = (w.warEntryAreas ||= []),
    index = w.teams.indexOf(team),
    mate = areas.find(a => a.team === index),
    home = areas.find(a => a.defender) || areas[0];
  if (!home) return null;
  let at = mate;
  if (!at) {
    const m = AREA.inset * Math.min(w.max.x - w.min.x, w.max.y - w.min.y),
      taken = [...areas, ...w.units.filter(u => !u.dead && !u.isFighter && u.player?.id >= 0 && !u.player.team.mapSide)],
      clear = p => Math.min(...taken.map(a => Math.hypot(a.x - p.x, a.y - p.y)));
    for (let i = 0; i < 36; i++) {
      const th = (i * Math.PI) / 18,
        p = {
          x: Math.min(w.max.x - m, Math.max(w.min.x + m, home.x + Math.cos(th) * AREA.close)),
          y: Math.min(w.max.y - m, Math.max(w.min.y + m, home.y + Math.sin(th) * AREA.close))
        };
      if (!at || clear(p) > clear(at) + 1) at = p;
    }
    const foe = [...areas].sort((a, b) => Math.hypot(a.x - at.x, a.y - at.y) - Math.hypot(b.x - at.x, b.y - at.y))[0];
    at.heading = Math.atan2(foe.y - at.y, foe.x - at.x);
  }
  const area = { faction: up(faction), team: index, defender: false, x: at.x, y: at.y, heading: at.heading, r: home.r, from: 'late' };
  areas.push(area);
  return area;
}

const spread = (sp, j) => ({ x: sp.x - Math.sin(sp.heading) * j, y: sp.y + Math.cos(sp.heading) * j });

/**
 * Where a war battle's reinforcement arrives (sim.js reinforceStep): its faction's area, spread to one side by a
 * seeded draw made once per arrival (kept on the step state `st` until the ship is in). `at` is kept for any other
 * battle, or for a player without an area.
 */
export function warArrivalAt(w, p, at, st) {
  const sp = p.spawn;
  if (!isWarMap(w.map) || !sp) return at;
  const by = reserveSpot(w, p, st); // by the officer's flagship (officertactics.js)
  if (by) return by;
  const other = warOtherEntry(w, sp, st);
  if (other) return other;
  if (st.warJitter === undefined) st.warJitter = (simRandom() - 0.5) * 2 * AREA.jitter * warScaleOf(w.map);
  return spread(sp, st.warJitter);
}

/** The arrival point of the space battlefront director (spacefleet.js entry) in a war battle, or null. */
export function warDirectorEntry(w, S) {
  if (!isWarMap(w.map)) return null;
  const p = S.players.find(q => q.id >= 0 && !q.dead && q.spawn) || S.players.find(q => q.spawn);
  if (!p) return null;
  const k = warScaleOf(w.map),
    sp = p.spawn,
    at = spread(sp, (simRandom() - 0.5) * 2 * AREA.jitter * k),
    e = 200 * k;
  return { x: Math.min(w.max.x - e, Math.max(w.min.x + e, at.x)), y: Math.min(w.max.y - e, Math.max(w.min.y + e, at.y)), h: sp.heading };
}
