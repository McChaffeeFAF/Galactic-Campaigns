// Galactic War fork (GPL-3.0-or-later): the Yuuzhan Vong invasion (DESIGN.md §4.1, §6 decisions 45 to 49 and 273).
//
// From era 4 there is a small chance, a little higher each time it is rolled and rising much faster in era 5, that they come: at
// three worlds on the galaxy's western or southern edge, some lanes from every capital. They arrive in strength, measured against the
// strongest side, and overrun what they can reach.
//
// They are a side with no player: nobody pays them, and they build nothing. Their ships are grown at the worlds they hold, so
// every world they take makes them stronger, and every one taken back weaker. Swarms attack the best world beside their own that
// they expect to win, never withdraw, and leave the worlds behind them to the ships grown there. They are beaten when they
// hold no world and have no ship left. While they are here every other side is more careful of the rest (shroud.js).
//
// Deterministic: rolls come from the AI's saved seed. All state is `ai.vong`, saved by warai.js, in galactic seconds.
import { db } from '../../gamedata.js';
import { STATUS } from '../airoute.js';
import { enemy } from '../galacticrelation.js';
import { placeStartingForce, stampIds } from '../galaxy.js';
import { laneSealed } from './centerpoint.js';
import { crusadeHoldsVong } from './crusade.js';
import { eventsHold } from './warevents.js';
import { shroudShuns } from './shroud.js';
import { VONG_SHIPS, WORLDSHIP } from './vongdata.js';

const key = x => String(x || '').toUpperCase();
export const VONG_FACTION = 'Vong';
const isVong = o => key(o) === key(VONG_FACTION);
const typeOf = u => u.carries || u.type;
const popOf = t => t.num?.('Population_Value', 0) || 0;

/** PROVISIONAL, all of it. Galactic seconds; powers are shares of the strongest side's fleets as they arrive. */
export const VONG = {
  era: 4,
  every: 300, // between rolls
  first: 0.01, // the first roll's chance, and what each later one adds in era 4, and from era 5
  step: 0.003,
  lastStep: 0.06,
  warning: 180, // from the first sign to their arrival
  entries: 3,
  landing: 2, // swarms at each
  clear: [5, 4, 3], // lanes from an entry world to the nearest capital: as many as can be had
  apart: 2, // lanes between two entry worlds, at least
  faces: 3, // how near a side's worlds must be for an entry world to face it, and among how many such worlds the roll picks
  arrive: 1.9, // all their ships together
  grows: 0.005, // what each world adds in a minute
  most: 2.8, // and the most they can be
  tide: 1800, // for this long after they arrive; then what they can be falls, over `ebbs`, to `least` (decision 314)
  ebbs: 1800,
  least: 0.3,
  ward: 25, // population grown at a world to hold it, until the tide turns
  wards: 60, // one ship this often
  swarms: [6, 12], // how many, and one more for each `per` worlds
  per: 6,
  odds: 0.55, // what a swarm wants, less the longer it has waited
  patience: 240,
  lost: 1200, // with no world for this long they are beaten, whatever ships are left
  floor: 0.35,
  reach: 4, // lanes, through their own space
  think: 10
};
const V = VONG;
const SPARED = 'EMPIRE';

/** They are in the galaxy. */
export const vongLoose = ai => ai?.vong?.came !== undefined && ai.vong.over === undefined;

const usable = p => p && !p.destroyed && !p.warPlaceholder && !p.restricted && !p.background;
const parked = (g, p) => g.fleets.filter(f => !f.leg && f.planet === p);
const log = (ai, event, more) => ai.goalEvents?.push({ time: Math.round(ai.time), faction: VONG_FACTION, event: 'vong-' + event, ...more });

// ---- where they come ---------------------------------------------------------------------------------------------------

/** How many lanes each world is from the nearest of `from`. */
function lanesFrom(g, from) {
  const far = new Map(from.map(p => [p, 0]));
  for (const at of far.keys())
    for (const { to } of g.links[at] || []) if (!far.has(to) && usable(g.planets[to])) far.set(to, far.get(at) + 1);
  return far;
}

/**
 * The worlds they could enter at, best first left to the roll: on the edge to the west (the Unknown Regions) or the south (the Outer
 * Rim), `clear` lanes from every capital.
 */
export function entryWorlds(g, clear) {
  const real = g.planets.filter(usable),
    mid = k => real.reduce((n, p) => n + p.pos[k], 0) / real.length,
    [cx, cy] = [mid(0), mid(1)],
    out = p => Math.hypot(p.pos[0] - cx, p.pos[1] - cy),
    rim = real.map(out).sort((a, b) => b - a)[Math.floor(real.length * 0.55)], // the outer half
    west = p => p.pos[0] - cx < -0.35 * out(p),
    south = p => p.pos[1] - cy < -0.6 * out(p),
    far = lanesFrom(
      g,
      g.players.map(p => p.home).filter(h => usable(g.planets[h]))
    );
  return real.filter(p => out(p) >= rim && (west(p) || south(p)) && (far.get(p.index) ?? 0) >= clear).map(p => p.index);
}

/**
 * One entry world facing each of the factions with the most worlds (decision 383), never the Empire, which the owner spares; one with
 * nothing near the edge is passed over for the next. Of the few entry worlds with the most of its worlds near, and the largest share
 * of what is near, the roll picks. The biggest chooses first; who meets the worldship is rolled.
 */
function facing(ai) {
  const g = ai.g,
    all = entryWorlds(g, V.clear.at(-1)).filter(p => !shroudShuns(ai, p)),
    roll = n => Math.min(n - 1, Math.floor(ai.roll() * n)),
    near = new Map(all.map(p => [p, [...lanesFrom(g, [p])].filter(([, far]) => far <= V.faces).map(([q]) => key(g.planets[q].owner))])),
    holds = who => g.planets.filter(p => usable(p) && key(p.owner) === who).length,
    powers = g.players.filter(p => g.planets[p.home] && !isVong(p.faction)).map(p => key(p.faction)),
    most = powers
      .filter(f => f !== SPARED)
      .map(f => ({ f, n: holds(f) }))
      .sort((a, b) => b.n - a.n || (a.f < b.f ? -1 : 1)),
    picked = [];
  for (const { f: side } of most) {
    if (picked.length >= V.entries) break;
    const count = (p, who) => near.get(p).filter(who).length,
      best = all
        .filter(p => count(p, o => o === side) && picked.every(q => (lanesFrom(g, [q]).get(p) ?? 99) >= V.apart))
        .map(p => ({ p, n: count(p, o => o === side) ** 2 / count(p, o => powers.includes(o)) }))
        .sort((a, b) => b.n - a.n || a.p - b.p)
        .slice(0, V.faces);
    if (best.length) picked.push(best[roll(best.length)].p);
  }
  picked.unshift(...picked.splice(roll(picked.length), 1));
  return picked;
}

/** `entries` of them: facing those they come for, or, where that can't be, near one another but not next door. */
export function pickEntries(ai) {
  const g = ai.g,
    chosen = facing(ai);
  if (chosen.length >= V.entries) return chosen;
  for (const clear of V.clear) {
    const all = entryWorlds(g, clear).filter(p => !shroudShuns(ai, p));
    if (all.length < V.entries) continue;
    const first = all[Math.min(all.length - 1, Math.floor(ai.roll() * all.length))],
      picked = [first],
      near = lanesFrom(g, [first]);
    for (const p of all.slice().sort((a, b) => (near.get(a) ?? 99) - (near.get(b) ?? 99) || a - b)) {
      if (picked.length >= V.entries) break;
      if (picked.every(q => (lanesFrom(g, [q]).get(p) ?? 99) >= V.apart)) picked.push(p);
    }
    if (picked.length >= V.entries) return picked;
  }
  return [];
}

// ---- their ships -------------------------------------------------------------------------------------------------------

const ships = () => VONG_SHIPS.map(s => ({ ...s, t: db.type(s.type) })).filter(s => s.t);

/** The next ship to grow, by how far each kind is behind its share: the same in every copy of the war. */
function nextShip(counts, room = Infinity, small = false) {
  let best = null;
  for (const s of ships()) {
    if (popOf(s.t) > room || (small && !s.ward)) continue;
    const behind = ((counts[s.type] || 0) + 1) / (small ? s.ward : s.share || 1e-6);
    if (!best || behind < best.behind) best = { s, behind };
  }
  return best?.s ?? null;
}

/** Puts ships worth `power` at a world, `first` before the others. Returns their records and what they are worth. */
function grow(ai, p, power, { counts = (ai.vong.grown ||= {}), room, small, first } = {}) {
  const g = ai.g,
    records = [];
  let worth = 0;
  for (let n = 0; n < 400 && worth < power; n++) {
    const s = !n && first ? { t: first } : nextShip(counts, room, small);
    if (!s) break;
    if (s.type) counts[s.type] = (counts[s.type] || 0) + 1;
    const before = new Set(g.fleets.flatMap(f => (f.planet === p && isVong(f.owner) ? f.units : [])));
    placeStartingForce(g.planets[p], VONG_FACTION, s.t, g.fleets);
    for (const f of g.fleets)
      if (f.planet === p && !f.leg && isVong(f.owner))
        for (const u of f.units)
          if (!before.has(u)) {
            records.push(u);
            worth += ai.fightTools.recordPower(u, VONG_FACTION);
          }
  }
  stampIds(g);
  return { records, worth };
}

const sidePower = (ai, owner) =>
  ai.g.fleets.reduce(
    (n, f) => (key(f.owner) === key(owner) ? n + f.units.reduce((m, u) => m + (u.dead ? 0 : ai.fightTools.recordPower(u, f.owner)), 0) : n),
    0
  );

/** What they are measured against: the strongest side's fleets. */
const KEEPERS = ['PIRATES', 'INDEPENDENTS']; // they hold what they have, and go nowhere
export const strongest = ai =>
  Math.max(1, ...ai.g.players.filter(p => !KEEPERS.includes(key(p.faction))).map(p => sidePower(ai, p.faction)));

/** They are here. Whatever is at the entry worlds has to fight them. */
export function arrive(ai) {
  const g = ai.g,
    s = ai.vong,
    game = ai.game;
  // the worlds first seen may be gone by now
  if (s.worlds.some(p => !usable(g.planets[p]) || shroudShuns(ai, p))) s.worlds = pickEntries(ai);
  if (!s.worlds.length) {
    s.due = ai.time + V.every;
    return;
  }
  s.came = ai.time;
  s.scale = strongest(ai);
  s.swarms = [];
  s.nextId = 1;
  for (const p of s.worlds) {
    for (let n = 0; n < V.landing; n++) {
      const first = !s.swarms.length ? db.type(WORLDSHIP) : null, // their worldship is counted with the rest
        { records } = grow(ai, p, (V.arrive * s.scale) / s.worlds.length / V.landing, { first });
      s.swarms.push({ id: s.nextId++, members: records.map(u => u.nid), home: p, since: ai.time });
    }
    if (game?.story) game.story.objectCache = null;
    const here = parked(g, p).filter(f => isVong(f.owner));
    for (const f of here) game?.story?.fleetEntered?.(f, g.planets[p]);
    game?.mergeFleets?.();
    for (const f of parked(g, p).filter(f => isVong(f.owner))) game?.battles?.arrive?.(f, p);
  }
  ai.invalidate?.();
  log(ai, 'came', { worlds: s.worlds.map(p => g.planets[p].name), scale: Math.round(s.scale) });
  game?.warVong?.('came', g.planets[s.worlds[0]], { worlds: s.worlds });
}

// ---- what they do ------------------------------------------------------------------------------------------------------

/** From a world of theirs, every world they can reach through their own space: world -> the way there. */
export function waysOut(g, from, reach = V.reach) {
  const ways = new Map([[from, []]]);
  for (const [at, way] of ways) {
    if (way.length >= reach || (at !== from && !isVong(g.planets[at].owner))) continue;
    for (const { to } of g.links[at] || [])
      if (!ways.has(to) && usable(g.planets[to]) && !laneSealed(g, at, to)) ways.set(to, [...way, to]);
  }
  return ways;
}

const worth = (g, p) => {
  const v = g.planets[p].type.num('Planet_Credit_Value', 0);
  return (
    1 + (v >= 2500 ? 3 : v >= 1000 ? 2 : v >= 100 ? 1 : 0) + (g.players.some(x => x.home === p) ? 2 : 0) + (g.links[p]?.length >= 4 ? 1 : 0)
  );
};

function command(ai, swarm, at, taken, homeless) {
  const g = ai.g,
    side = { faction: VONG_FACTION },
    here = new Map(),
    t = ai.fightTools;
  for (const nid of swarm.members) {
    const w = at.get(nid);
    if (w && !w.fleet.leg) here.set(w.fleet.planet, (here.get(w.fleet.planet) || 0) + t.recordPower(w.record, VONG_FACTION));
  }
  if (!here.size) return; // on its way, or gone
  const pos = [...here].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0];
  if (ai.game?.warZones?.at(pos)) return;
  const send = (to, way) => {
    const ways = waysOut(g, pos);
    return (
      ai.moveFleet(side, swarm, to, at, STATUS.ENEMY_UNDEFENDED, from => (from === pos ? way : waysOut(g, from).get(to) || null)) && ways
    );
  };
  if (
    !isVong(g.planets[pos].owner) &&
    (enemy(VONG_FACTION, g.planets[pos].owner) || key(g.planets[pos].owner) === 'NEUTRAL') &&
    !shroudShuns(ai, pos)
  ) {
    if (ai.time - swarm.since < 300 || (g.planets[pos].warClaim && ai.time - swarm.since < 600)) return; // the world is theirs in a moment (capture.js)
  }
  const mine = t.fleetPower(swarm, at),
    // with no world left there is nothing to wait for
    need = homeless ? 0 : Math.max(V.floor, V.odds - 0.05 * Math.floor((ai.time - swarm.since) / V.patience));
  let best = null;
  for (const [p, way] of waysOut(g, pos)) {
    const planet = g.planets[p];
    // a world in the other thing's shadow can't be taken without a hero strong in the Force: they have none
    if (p === pos || isVong(planet.owner) || taken.has(p) || shroudShuns(ai, p)) continue;
    const theirs = t.defence(p, VONG_FACTION, { reach: 0 }),
      chance = mine ** 2 / (mine ** 2 + theirs ** 2 || 1);
    if (chance < need) continue;
    const score = (worth(g, p) * chance) / (1 + 0.5 * way.length);
    if (!best || score > best.score || (score === best.score && p < best.p)) best = { p, way, score };
  }
  if (best && send(best.p, best.way)) {
    taken.add(best.p);
    Object.assign(swarm, { target: best.p, since: ai.time, home: pos });
    return;
  }
  // nothing to win from here: nearer to the edge of their space
  if (ai.time - swarm.since < V.patience) return;
  const edge = [...waysOut(g, pos, 12)].find(
    ([p, way]) =>
      way.length > V.reach - 1 &&
      isVong(g.planets[p].owner) &&
      (g.links[p] || []).some(l => usable(g.planets[l.to]) && !isVong(g.planets[l.to].owner))
  );
  if (edge) send(edge[0], edge[1]);
}

/** The most all their ships can be worth now, in what they are measured against. Nothing they have is taken: it isn't replaced. */
export const vongMost = age => V.most - (V.most - V.least) * clamp01((age - V.tide) / V.ebbs);
const clamp01 = x => Math.max(0, Math.min(1, x));

function think(ai) {
  const g = ai.g,
    s = ai.vong,
    side = { faction: VONG_FACTION },
    mine = g.planets.filter(p => isVong(p.owner) && usable(p)).map(p => p.index);
  s.worlds = mine;
  let at = ai.index(side);
  s.homeless = mine.length ? undefined : (s.homeless ?? ai.time);
  if (!mine.length && ai.time > s.came + 60 && (!at.size || ai.time - s.homeless > V.lost)) {
    s.over = ai.time;
    s.swarms = [];
    log(ai, 'beaten');
    ai.game?.warVong?.('beaten', null, {});
    return;
  }
  s.peak = Math.max(s.peak || 0, mine.length);
  for (const w of s.swarms) w.members = w.members.filter(nid => at.has(nid));
  s.swarms = s.swarms.filter(w => w.members.length);
  const passed = ai.time - (s.thought ?? ai.time);
  s.thought = ai.time;

  // each world grows its own ward, and all of them feed the swarms
  const safe = mine.filter(p => !ai.game?.warZones?.at(p) && !parked(g, p).some(f => !isVong(f.owner)));
  const age = ai.time - s.came;
  if (ai.time >= (s.ward ?? 0) && age < V.tide) {
    s.ward = ai.time + V.wards;
    const swarming = new Set(s.swarms.flatMap(w => w.members));
    for (const p of safe) {
      const held = parked(g, p).reduce(
        (n, f) => n + (isVong(f.owner) ? f.units.reduce((m, u) => m + (u.dead || swarming.has(u.nid) ? 0 : popOf(typeOf(u))), 0) : 0),
        0
      );
      if (held < V.ward) grow(ai, p, 1, { counts: (s.wardGrown ||= {}), room: V.ward - held, small: true });
    }
  }
  const all = sidePower(ai, VONG_FACTION);
  if (all < vongMost(age) * s.scale) s.pool = (s.pool || 0) + (V.grows * s.scale * safe.length * passed) / 60;
  if (safe.length && s.pool > 0.03 * s.scale) {
    const want = Math.min(V.swarms[1], V.swarms[0] + Math.floor(mine.length / V.per)),
      powerOf = w => ai.fightTools.fleetPower(w, at),
      weakest = s.swarms.slice().sort((a, b) => powerOf(a) - powerOf(b) || a.id - b.id)[0];
    // at a world where a swarm is, to join it, or one beside others' worlds
    const front = p => (g.links[p] || []).filter(l => usable(g.planets[l.to]) && !isVong(g.planets[l.to].owner)).length,
      fresh = s.swarms.length < want || !weakest,
      where = weakest && at.get(weakest.members[0])?.fleet,
      p =
        !fresh && where && !where.leg && safe.includes(where.planet)
          ? where.planet
          : safe.slice().sort((a, b) => front(b) - front(a) || a - b)[0];
    const { records, worth: got } = grow(ai, p, s.pool);
    s.pool -= got;
    if (fresh) s.swarms.push({ id: s.nextId++, members: records.map(u => u.nid), home: p, since: ai.time });
    else weakest.members.push(...records.map(u => u.nid));
    at = ai.index(side);
  }
  const taken = new Set(s.swarms.filter(w => w.members.some(n => at.get(n)?.fleet.leg)).map(w => w.target));
  for (const w of s.swarms) command(ai, w, at, taken, !mine.length);
}

/** The chance of the next roll. */
export const vongChance = ai => Math.min(1, V.first + (ai.vong?.rolled || 0));

/** Each step (warai.js). */
export function vongStep(ai) {
  const era = ai.era?.level || 1;
  if (!ai.vong) {
    if (era < V.era) return;
    ai.vong = { next: ai.time + V.every };
  }
  const s = ai.vong;
  if (s.over !== undefined) return;
  if (s.came !== undefined) {
    if (ai.fightTools && Math.floor(ai.time / V.think) !== Math.floor((s.thought ?? 0) / V.think)) think(ai);
    return;
  }
  if (s.due !== undefined) {
    if (ai.time >= s.due && ai.fightTools) arrive(ai);
    return;
  }
  if (ai.time < s.next) return;
  s.next = ai.time + V.every;
  if (crusadeHoldsVong(ai) || eventsHold(ai)) return; // not both at once (decisions 438, 450 and 451)
  const chance = vongChance(ai);
  s.rolled = (s.rolled || 0) + (era > V.era ? V.lastStep : V.step);
  if (ai.roll() < chance) callVong(ai);
}

/** The first sign of them: they arrive after the warning. */
export function callVong(ai) {
  const s = (ai.vong ||= { next: 0 }),
    worlds = pickEntries(ai);
  if (!worlds.length || !ships().length) return false; // tried again at the next roll
  Object.assign(s, { worlds, due: ai.time + V.warning });
  log(ai, 'seen', { worlds: worlds.map(p => ai.g.planets[p].name) });
  ai.game?.warVong?.('seen', ai.g.planets[worlds[0]], { worlds });
  return true;
}
