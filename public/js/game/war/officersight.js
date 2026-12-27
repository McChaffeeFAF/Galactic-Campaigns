// Galactic War fork (GPL-3.0-or-later): what the officer's skills let them see on the galaxy map, and what the enemy AI sees of
// their fleet (docs/galactic-war/SKILLS.md). Reads the commander's saved state (g.warSandbox.commander), so the map's fog
// (galacticfog.js) and the Global AI (ai/fighting.js) can ask without the Commander.
import { commanderNids, commanderStates } from './commanders.js';
import { VIS } from '../galacticfog.js';
import { enemy } from '../galacticrelation.js';
import { skillEffects } from './skills.js';

const key = x => String(x || '').toUpperCase();

/** The planets within `jumps` hyperlanes of p (or of each of several), itself included. */
export function within(g, p, jumps) {
  const seen = new Set(Array.isArray(p) ? p : [p]);
  let edge = [...seen];
  for (let i = 0; i < jumps; i++) {
    const next = [];
    for (const q of edge) for (const l of g.links[q] || []) if (!seen.has(l.to)) seen.add(l.to), next.push(l.to);
    edge = next;
  }
  return seen;
}

/** Where the officer's fleet is: its planet, or the one it left while it flies; -1 without a fleet. */
export function officerAt(g, s) {
  let best = null,
    most = 0;
  for (const f of g.fleets) {
    const n = f.units.filter(u => s.nids?.includes(u.nid)).length;
    if (n > most) (best = f), (most = n);
  }
  return best ? (best.leg ? best.leg.a : best.planet) : -1;
}

/** Whether the officer's fleet is in orbit at p: not on its way from there. */
export function officerIn(g, s, p) {
  return g.fleets.some(f => !f.leg && f.planet === p && f.units.some(u => s.nids?.includes(u.nid))) && officerAt(g, s) === p;
}

/**
 * What the skills add to a viewer's map: { masks: planet -> VIS bits, moving: the planets whose fleets under way are seen }, or
 * null for anyone but the officer. Worked out again each second.
 */
export function officerSight(g, viewer) {
  const s = g.warSandbox?.commander;
  if (!s || !g.links || key(s.faction) !== key(viewer)) return null;
  const fx = skillEffects(s);
  if (!(fx.sight || fx.charts || fx.intercept || fx.farSight)) return null;
  const at = officerAt(g, s),
    stamp = `${Math.floor(g.time || 0)}|${at}|${JSON.stringify(s.skills)}`;
  if (g.warSight?.stamp === stamp) return g.warSight;
  const masks = new Map(),
    moving = new Set(),
    see = (set, mask) => {
      for (const p of set) masks.set(p, (masks.get(p) || 0) | mask);
    };
  if (fx.sight) {
    const ours = g.planets.filter(p => key(p.owner) === key(viewer)).map(p => p.index),
      set = within(g, ours, fx.sight);
    see(set, VIS.FLEET_CONTENTS);
    for (const p of set) moving.add(p);
  }
  if (at >= 0) {
    if (fx.charts) see(within(g, at, fx.charts), VIS.OWNER | VIS.SPACE_LEVEL | VIS.SPECIAL | VIS.PRODUCTION);
    if (fx.farSight) see(within(g, at, fx.farSight), VIS.FLEET_CONTENTS);
    const r = Math.max(fx.intercept, fx.farSight);
    if (r) for (const p of within(g, at, r)) moving.add(p);
  }
  // (not enumerable, so no save carries it)
  Object.defineProperty(g, 'warSight', { value: { stamp, masks, moving }, configurable: true, enumerable: false, writable: true });
  return g.warSight;
}

const dist = (a, b) => Math.hypot(...a.map((x, i) => x - b[i]));
/** Seconds until a fleet under way reaches the end of its route, at its present speed. */
export function arrivalSeconds(g, f) {
  if (!f.leg?.speed) return 0;
  let d = dist(f.pos, f.leg.to),
    at = f.leg.b;
  for (const p of f.path.slice(f.path.indexOf(at) + 1)) {
    d += dist(g.planets[at].pos, g.planets[p].pos);
    at = p;
  }
  return d / f.leg.speed / 30;
}

/** Intercepts and Grand Tactician: the enemy fleets under way in reach, where they go and when they get there; soonest first. */
export function enemyMoves(g, s) {
  const fx = skillEffects(s),
    r = Math.max(fx.intercept, fx.farSight),
    at = officerAt(g, s);
  if (!r || at < 0) return [];
  const set = within(g, at, r);
  return g.fleets
    .filter(f => f.leg && f.units.length && enemy(s.faction, f.owner) && (set.has(f.leg.a) || set.has(f.leg.b)))
    .map(f => ({ owner: f.owner, ships: f.units.length, from: f.leg.a, to: f.dest >= 0 ? f.dest : f.leg.b, seconds: arrivalSeconds(g, f) }))
    .sort((a, b) => a.seconds - b.seconds);
}

/** Star charts: the enemy worlds in reach with their defenses and what they build. */
export function chartedWorlds(g, s) {
  const fx = skillEffects(s),
    at = officerAt(g, s);
  if (!fx.charts || at < 0) return [];
  return [...within(g, at, fx.charts)]
    .map(p => g.planets[p])
    .filter(p => p.owner && enemy(s.faction, p.owner))
    .map(p => ({
      planet: p.index,
      owner: p.owner,
      station: p.station ? p.spaceLevel || 0 : 0,
      defenses: (p.orbitalStructures || []).filter(u => !u.dead).map(u => u.type),
      building: (p.production?.space || []).map(q => q.type).filter(Boolean)
    }));
}

/**
 * How a side of the Global AI sees the officer's ships, when not as they are: { nids, factor, silent }, else null. False signals: at
 * a share of their strength, until that side has fought the officer. Silent running: not while they are a jump away.
 */
export function officerEyes(g, side, s = g.warSandbox?.commander) {
  if (!s?.nids?.length || !side || !enemy(s.faction, side)) return null;
  const fx = skillEffects(s),
    factor = fx.falseSize && !s.known?.includes(key(side)) ? fx.falseSize : 1;
  return factor === 1 && !fx.silent ? null : { nids: new Set(s.nids), factor, silent: !!fx.silent };
}

/** The same for every officer in the war that side sees otherwise than they are. */
export const allEyes = (g, side) =>
  commanderStates(g)
    .map(s => officerEyes(g, side, s))
    .filter(Boolean);

/** A side that fought the officer knows the fleet's real size from now on. */
export function officerFought(s, owners) {
  for (const o of owners || []) if (enemy(s.faction, o) && !s.known?.includes(key(o))) s.known = [...(s.known || []), key(o)];
}

/** Battle Plan: every enemy force at a planet, [{ owner, ships: [[type, count]], pop, aiPop (without the commanders' fleets), station }]. */
export function enemyForces(g, p, faction) {
  const planet = g.planets[p],
    out = new Map(),
    led = commanderNids(g),
    of = owner => {
      if (!out.has(key(owner))) out.set(key(owner), { owner, ships: new Map(), pop: 0, aiPop: 0, station: null });
      return out.get(key(owner));
    };
  for (const f of g.fleets)
    if (f.planet === p && !f.leg && enemy(faction, f.owner))
      for (const u of f.units) {
        if (u.dead) continue;
        const t = u.carries || u.type,
          o = of(f.owner);
        o.ships.set(t, (o.ships.get(t) || 0) + 1);
        o.pop += t.num('Population_Value', 0);
        if (!led.has(u.nid)) o.aiPop += t.num('Population_Value', 0);
      }
  if (planet?.station && enemy(faction, planet.stationOwner || planet.owner))
    of(planet.stationOwner || planet.owner).station = planet.station;
  return [...out.values()].map(o => ({ ...o, ships: [...o.ships] })).sort((a, b) => b.pop - a.pop);
}
