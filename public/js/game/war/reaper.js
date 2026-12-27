// Galactic War fork (GPL-3.0-or-later): what the Dark Reaper does (DESIGN.md §6 decision 256).
//
// On the galaxy map it drains every enemy fleet at its own world and at those one jump away: 4% a minute of their damage,
// shields and speed, 20% at most. They recover as fast once they are out of it. It drains nothing while it travels.
//
// In battle it does the same to enemy ships near it, 30% at most and 40% with what they lost on the map, and grows stronger by
// it. Every few seconds it also sends out a shockwave, which hurts enemies close to it. Destroying its harvester stops both.
// Heroes and players' own ships are immune. Mega ships, superweapons and stations are not.
//
// Deterministic: no random numbers. The levels on the map are the Global AI's to save (`ai.reap`), by ship id.
import { commanderNids, commanderOfShip, isAnyFlagship } from './commanders.js';
import { addStatus } from '../abilities.js';
import { enemy } from '../galacticrelation.js';
import { DARK_REAPER as R, REAPER, heroOf } from './heroshipdata.js';
import { isHeroType } from './factions.js';

const key = x => String(x || '').toUpperCase();
const typeOf = u => u.carries || u.type;
const heroic = t => !!(isHeroType(t) || heroOf(t.name));
export const isReaper = t => t?.name === REAPER.type;

// ---- the galaxy map ---------------------------------------------------------------------------------------------------

/** The Dark Reapers at a world: [{ u, p, owner }]. */
export function reapers(g) {
  const out = [];
  for (const f of g.fleets)
    if (!f.leg && f.planet >= 0) for (const u of f.units) if (!u.dead && isReaper(typeOf(u))) out.push({ u, p: f.planet, owner: f.owner });
  return out;
}

/** Decision 256: a player's flagship and the heroes lose nothing. */
const spared = (g, u) => heroic(typeOf(u)) || isAnyFlagship(g, u);

/** Steps the drain on the map. `ai.reap`: { at, left: { ship id: level }, worlds: { world: [owners, whether it is there] } }. */
export function reapStep(ai, foe = enemy) {
  const s = (ai.reap ||= { at: ai.time, left: {}, worlds: {} }),
    passed = ai.time - s.at;
  if (passed < R.every) return;
  s.at = ai.time;
  const g = ai.g,
    by = new Map();
  for (const r of reapers(g))
    for (const p of new Set([r.p, ...(g.links[r.p] || []).map(l => l.to)])) {
      const row = by.get(p) || { owners: [], here: false };
      if (!row.owners.includes(r.owner)) row.owners.push(r.owner);
      row.here ||= p === r.p;
      by.set(p, row);
    }
  s.worlds = Object.fromEntries([...by].map(([p, r]) => [p, [r.owners, r.here]]));
  if (!by.size && !Object.keys(s.left).length) return;
  const step = (R.rate * Math.min(passed, R.every * 2)) / 60, // never a leap, whatever the clock did
    left = {},
    mine = commanderNids(g),
    caught = new Map(); // a commander's state -> where, and whose it is
  for (const f of g.fleets) {
    const owner = f.leg ? null : by.get(f.planet)?.owners.find(o => foe(o, f.owner));
    for (const u of f.units) {
      if (u.dead || !Number.isInteger(u.nid) || spared(g, u)) continue;
      const was = s.left[u.nid] || 0,
        now = owner ? Math.min(R.most, was + step) : was - step;
      if (now > 1e-6) left[u.nid] = now;
      if (owner && !was && mine.has(u.nid)) caught.set(commanderOfShip(g, u), { p: f.planet, owner });
    }
  }
  s.left = left;
  for (const [s, { p, owner }] of caught) ai.game?.warReaper?.('drain', g.planets[p], owner, s);
}

/** How much more a fleet with a Dark Reaper counts for: whoever meets it is that much weaker (autoresolve, below). */
export const reapEdge = units => (units.some(u => !u.dead && isReaper(typeOf(u))) ? 1 / (1 - R.auto) : 1);

/** The share of its strength a ship on the map has left. */
export const reapLeft = (ai, u) => 1 - (ai?.reap?.left[u?.nid] || 0);

/**
 * Autoresolve: each combatant's strength, for what the map took from it and what a Dark Reaper on another side takes in the
 * battle. `rosters`: one list of combatants a side (galacticautoresolve.js reads `warDrain`).
 */
export function reapRosters(ai, rosters) {
  const has = rosters.map(r => r.some(c => isReaper(c.original) || isReaper(c.type)));
  if (!has.some(Boolean) && !Object.keys(ai?.reap?.left || {}).length) return;
  rosters.forEach((r, i) => {
    const near = has.some((x, j) => x && j !== i) ? R.auto : 0;
    for (const c of r) {
      const nid = c.record?.nid,
        safe = heroic(c.original) || heroic(c.type) || (c.record && spared(ai.g, c.record));
      if (safe) continue;
      const lost = Math.min(R.both, (ai?.reap?.left[nid] || 0) + near),
        gain = isReaper(c.original) ? R.autoGain : 0;
      if (lost || gain) c.warDrain = (1 - lost) * (1 + gain);
    }
  });
}

/** A battle's set-up carries what the map took, by faction and ship type: ships from the reserve have no ids of their own. */
export function reapSetup(game, setup) {
  const cb = setup?.campaign,
    left = game.ai?.reap?.left;
  if (!cb || setup.mode !== 'space' || !left || !Object.keys(left).length) return setup;
  const sums = {};
  const add = (units, faction) => {
    for (const u of units || []) {
      const k = key(u.faction || faction) + '|' + key(u.type?.name || u.type),
        s = (sums[k] ||= [0, 0]);
      s[0] += left[u.nid] || 0;
      s[1]++;
    }
  };
  add(cb.attacker?.units, cb.sides?.[0]);
  add(cb.defender?.units, cb.sides?.[1]);
  for (const s of cb.warSides || []) add(s.units, s.faction);
  const out = Object.fromEntries(Object.entries(sums).flatMap(([k, [n, of]]) => (n > 0 ? [[k, n / of]] : [])));
  if (Object.keys(out).length) cb.warReaped = out;
  return setup;
}

// ---- in battle --------------------------------------------------------------------------------------------------------

const PULSE = 0.5;
const there = t => !t.dead && !t.hyper && !t.limbo && !t.suspended && !t.retreatFlight && t.player?.id >= 0 && t.x !== undefined;
const fixed = t => !t.isMobile || t.isStation || t.isStructure;
const harvests = u => there(u) && !u.hardpoints?.some(h => h.kind === R.part && (!h.alive || h.crippled));
/** Heroes and players' own ships; looked at anew each time, as a player may take over another ship. */
export const immune = (w, t) => !!(heroic(t.type) || t.warHero || t.pilot || w.warCommander?.ship === t);
const gap = (a, b) => Math.max(0, Math.hypot(a.x - b.x, a.y - b.y) - (b.hitRadius || 0));

/** What the shockwave does to a ship this far off: a share of its hull and shields, up to a limit. */
export function waveHurt(t, far) {
  if (far >= R.wave) return 0;
  const [near, edge] = t.isFighter ? R.waveCraft : R.waveHurt,
    share = near + (edge - near) * (far / R.wave);
  return Math.min(R.waveMost, share * ((t.maxHealth || 0) + (t.maxShield || 0))) * (fixed(t) ? 0.5 : 1);
}

/** Called each step (sim.js updateEnd); it works twice a second. */
export function reaperTick(w) {
  const bucket = Math.floor(w.time / PULSE);
  if (bucket === w.warReapAt) return;
  w.warReapAt = bucket;
  const all = w.units.filter(u => isReaper(u.type) && there(u));
  if (!all.length && !w.warReaped && !w.warReaping) return;
  const by = all.filter(harvests);
  w.warReaping = false;
  const heard = (name, u) => (w.viewerSees?.(u) ?? true) && w.audio?.play?.(name, u.x, u.y);
  for (const u of all) {
    if (u.warHarvest && !by.includes(u)) heard('War_Reaper_Silenced', u);
    u.warHarvest = by.includes(u);
  }
  const step = (R.battle * PULSE) / R.fill,
    fed = new Map(by.map(u => [u, 0])),
    shown = [];
  for (const t of w.units) {
    if (!there(t)) continue;
    const safe = immune(w, t);
    let near = null,
      far = R.reach;
    if (!safe)
      for (const u of by) {
        if (u.player.team === t.player.team) continue;
        const d = gap(u, t);
        if (d < far) [near, far] = [u, d];
      }
    const was = t.warReap || 0,
      level = safe ? 0 : Math.max(0, Math.min(R.battle, was + (near ? step : -step)));
    t.warReap = level;
    // a ship is caught: one is heard, however many come within reach together
    if (near && !was && !t.isFighter && w.time >= (near.warDrainAt || 0)) {
      near.warDrainAt = w.time + R.drainHeard;
      heard('War_Reaper_Drain', t);
    }
    if (near && level) {
      fed.set(near, fed.get(near) + level * (t.isFighter ? 0.25 : t.type.num('Population_Value', 0)));
      if (!t.isFighter) shown.push([far, t, near, level / R.battle]);
    }
    if (level) w.warReaping = true;
    const map = safe || t.isFighter ? 0 : w.warReaped?.[key(t.player.factionName) + '|' + key(t.type.name)] || 0,
      lost = Math.min(R.both, level + map);
    if (!(lost > 0)) continue;
    // one status for both: two would multiply past the limit
    addStatus(w, t, { kind: 'REAPED', source: null, dur: PULSE * 2.4, speed: 1 - lost, damageDealt: 1 - lost, shieldRegen: 1 - lost });
    if (t.maxShield > 0 && t.shield > t.maxShield * (1 - lost)) t.shield = t.maxShield * (1 - lost);
  }
  // no more than are drawn, the nearest first
  shown.sort((a, b) => a[0] - b[0]);
  for (const [, t, u, level] of shown.slice(0, R.shown)) w.fx.reap?.(t, u, level);
  for (const u of by) {
    const gain = Math.min(R.gain, fed.get(u) / R.feast);
    if (gain > 0) addStatus(w, u, { kind: 'REAPING', source: null, dur: PULSE * 2.4, damageDealt: 1 + gain, shieldRegen: 1 + gain * 2 });
    wave(w, u);
  }
}

/** The shockwave: it runs outward, and each enemy is hurt as it passes. Its beat is the battle's clock, so nothing is stored but whether it runs. */
function wave(w, u) {
  const age = (w.time + ((u.id || 0) % 4) * 2) % R.beat,
    front = t => (t / R.run) * R.wave;
  if (age < PULSE) {
    u.warWave = w.units.some(t => there(t) && t.player.team !== u.player.team && !immune(w, t) && gap(u, t) < R.wave);
    if (u.warWave) {
      // not through the fog: it would give its place away
      if (w.viewerSees?.(u) ?? true) {
        w.fx.reapWave?.(u, R.wave, R.run);
        w.audio?.play?.('War_Reaper_Wave', u.x, u.y);
      }
    }
  }
  if (!u.warWave) return;
  const from = age < PULSE ? -1 : front(age),
    to = front(age + PULSE);
  if (age >= R.run) return void (u.warWave = false);
  for (const t of w.units.slice()) {
    if (!there(t) || t.player.team === u.player.team || immune(w, t)) continue;
    const d = gap(u, t);
    if (d < from || d >= to) continue;
    const n = waveHurt(t, d);
    if (n > 0) w.damage(t, n, { damageType: 'Damage_Default', attacker: u.player, quiet: true, x: t.x, y: t.y, z: t.z });
  }
}
