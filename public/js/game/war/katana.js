// Galactic War fork (GPL-3.0-or-later): the Katana Fleet (DESIGN.md §6 decision 450).
//
// Once in a war, from era 2, the lost Dreadnaughts of the Old Republic turn up. Everyone is told three clues to the place, two minutes
// apart, and then the place itself: a free world, about as far from each of the main sides. Whoever has the only ships in its
// orbit for two minutes, with no battle and no enemy station there, gets what is left of the fleet. All of the map sees who holds it
// and for how much longer (wareventmap.js). With nobody there in twenty minutes the fleet jumps away again.
//
// The Empire, the Rebels and the CSA have a Dreadnaught of their own in the mod and crew the ships: first the players who hold the
// place, as far as their fleets have room, then the side's own fleets, as far as theirs have. What nobody has room for is broken up.
// The Consortium sells all of them, by the owner's wish, and so does every side without a hull of its own.
//
// Each computer side sends at most one fleet, only when it is near and its odds are as good as for any attack: a free one, or one
// that rests at a world it took. It flies past whoever holds the worlds between, as a hunt does. No attack is called off for it.
//
// Deterministic; all state is `ai.katana` (saved by warai.js): { next, since, wait, began, p, clues, told, open, by, held, over, why }.
import { MAIN_FACTIONS as MAINS } from './mains.js';
import { db } from '../../gamedata.js';
import { adjustCredits } from '../galacticeconomy.js';
import { allied, enemy, hidden } from '../galacticrelation.js';
import { capitalsOf } from './alarm.js';
import { commandersOf } from './commanders.js';
import { shroudBinds } from './shroudtaint.js';
import { shroudOwns } from './shroud.js';
import { odds } from './ai/fighting.js';
import { announceShips, bringShip, eventsClear, flyHome, sendOne, usable } from './warevents.js';

const key = x => String(x || '').toUpperCase();

/** PROVISIONAL, all of it. Galactic seconds. */
export const KATANA = {
  era: 2,
  wait: [300, 1200], // from when it may come to its first clue
  every: 2, // between looks at who holds it
  clue: 120, // between two clues, and from the last to the place
  lasts: 1200, // that it stays once the place is known
  hold: 120,
  ships: 12,
  salvage: 0.5, // of its price for a ship that is broken up
  think: 30, // between a side's thoughts of it
  reach: 6, // lanes from a fleet's base
  rest: 300 // after a fleet of its was beaten there
};
const K = KATANA;

/** Who crews them, and in which hull. */
export const KATANA_HULLS = { EMPIRE: 'Dreadnaught_Cruiser_E', REBELALLIANCE: 'Dreadnaught_Cruiser_R', CSA: 'Dreadnaught_Cruiser_CSA' };
const PRICE = 'Dreadnaught_Cruiser_E';
const FREE = ['', 'NEUTRAL', 'INDEPENDENTS', 'PIRATES'];
/** Who can't have them. */
const NOBODY = [...FREE, 'HOSTILE', 'VONG'];

const log = (ai, event, more) => ai.goalEvents?.push({ time: Math.round(ai.time), faction: '', event: 'katana-' + event, ...more });
const label = p => db.t(p?.type?.str?.('Text_ID')) || String(p?.name || '').replace(/_GC$/, '');
const sideName = f => db.t(db.faction(f)?.str('Text_ID')) || f;

/** The fewest lanes from a set of worlds to every other. */
function hops(g, from) {
  const far = new Map(from.map(p => [p, 0]));
  for (const p of far.keys())
    for (const { to } of g.links[p] || []) if (!far.has(to) && usable(g, g.planets[to])) far.set(to, far.get(p) + 1);
  return far;
}

/** Where it is: one of the five free worlds that are most alike in distance to the main sides; or null. */
function place(ai) {
  const g = ai.g,
    capitals = new Set(g.players.flatMap(p => [...capitalsOf(g, p.faction)])),
    from = MAINS.map(f =>
      hops(
        g,
        g.planets.filter(p => usable(g, p) && key(p.owner) === key(f)).map(p => p.index)
      )
    ).filter(m => m.size),
    list = g.planets
      .filter(p => usable(g, p) && FREE.includes(key(p.owner)) && !capitals.has(p.index) && !shroudOwns(ai, p.index) && !p.warDoomed)
      .map(p => ({ p: p.index, d: from.map(m => m.get(p.index) ?? 99) }))
      .filter(x => x.d.every(n => n < 99))
      .map(x => ({ ...x, n: Math.max(...x.d) - Math.min(...x.d) + 0.5 * Math.max(...x.d) }))
      .sort((a, b) => a.n - b.n || a.p - b.p)
      .slice(0, 5);
  return list.length ? list[Math.min(list.length - 1, Math.floor(ai.roll() * list.length))].p : null;
}

const WINDS = ['east', 'north-east', 'north', 'north-west', 'west', 'south-west', 'south', 'south-east'];
/** Three true clues to world p, each closer than the last. They name other worlds only (`near`), never p. */
export function cluesTo(ai, p) {
  const g = ai.g,
    { pos } = g.planets[p],
    far = hops(g, [p]),
    known = n => [...far].filter(([, d]) => d === n).map(([q]) => q),
    pick = list => list[Math.min(list.length - 1, Math.floor(ai.roll() * list.length))],
    wind = Math.hypot(pos[0], pos[1]) < 150 ? null : WINDS[(Math.round(Math.atan2(pos[1], pos[0]) / (Math.PI / 4)) + 8) % 8];
  const out = [{ wind }];
  for (const n of [3, 1]) {
    const near = pick(known(n));
    if (near !== undefined) out.push({ near, lanes: n });
  }
  return out;
}

/** The side whose ships alone are in its orbit, or null. */
export function holder(ai, p) {
  const g = ai.g,
    planet = g.planets[p];
  if (ai.game?.warZones?.at(p)) return null;
  const sides = [
    ...new Set(
      g.fleets
        .filter(f => f.planet === p && !f.leg && !hidden(f) && f.units.some(u => !u.dead && u.nid !== (g.warRaider ?? NaN)))
        .map(f => f.owner)
    )
  ];
  if (!sides.length || sides.some(s => !allied(s, sides[0]))) return null;
  if (planet.station && planet.spaceLevel > 0 && !allied(planet.stationOwner || planet.owner, sides[0])) return null;
  const now = ai.katana?.by;
  return sides.find(s => key(s) === key(now)) || sides.find(s => !NOBODY.includes(key(s))) || null;
}

/** The commanders of a side with their fleet at world p. */
const present = (ai, faction, p) =>
  commandersOf(ai.game).filter(c => key(c.faction) === key(faction) && c.state.flagship && !c.fleet()?.leg && c.fleet()?.planet === p);

/** They are `by`'s: { ships, sold, credits }. */
export function grant(ai, by, p) {
  const g = ai.g,
    planet = g.planets[p],
    type = db.type(KATANA_HULLS[key(by)]),
    there = present(ai, by, p),
    side = ai.sides?.get(key(by));
  let ships = 0;
  if (type) {
    const pop = type.num('Population_Value', 0),
      give = n => {
        const got = bringShip(g, by, planet, type)[0];
        if (got) ships++;
        return n(got);
      };
    // the players there in turn, each as far as their fleet has room
    for (let more = true; more && ships < K.ships; ) {
      more = false;
      for (const c of there)
        if (ships < K.ships && c.population() + pop <= c.popCap()) {
          const had = ships;
          give(u => u && c.completed(u, { cost: 0 })); // (a gift sells for nothing)
          more ||= ships > had;
        }
    }
    if (side) {
      const at = ai.index(side),
        here = f => [...ai.locate(f, at).keys()].includes(p),
        fleets = [...ai.fleetsOf(side, 'main'), ...ai.fleetsOf(side, 'sector')].sort((a, b) => here(b) - here(a) || a.id - b.id);
      for (const f of fleets)
        for (let have = ai.population(f, at); ships < K.ships && have + pop <= f.cap; have += pop) give(u => u && f.members.add(u.nid));
    } else if (!there.length) while (ships < K.ships && give(u => u)); // (a faction one player runs whole)
    announceShips(ai, by, planet);
  }
  const sold = K.ships - ships,
    credits = Math.round(sold * K.salvage * (db.type(PRICE)?.num('Build_Cost_Credits', 0) || 0));
  if (credits) {
    // half to the players who held it, half to the side; all of it to the side without any
    const share = there.length ? Math.round(credits / 2 / there.length) : 0;
    for (const c of there) c.state.credits += share;
    adjustCredits(g, by, credits - share * there.length);
  }
  return { ships, sold, credits };
}

function finish(ai, why, more = {}) {
  const s = ai.katana,
    planet = ai.g.planets[s.p];
  Object.assign(s, { over: ai.time, why });
  delete s.held;
  log(ai, why, { target: planet.name, by: more.by });
  ai.game?.warKatana?.(why, { p: s.p, ...more });
}

/** The computer's fleets that are out for it. */
const outFor = (ai, side) => [...ai.fleetsOf(side, 'main'), ...ai.fleetsOf(side, 'sector')].filter(f => f.task?.kind === 'salvage');

/** Each side sends one free fleet, if one is near and strong enough; when it is over they go home. */
function send(ai, side) {
  const s = ai.katana,
    { p } = s,
    t = ai.fightTools,
    at = ai.index(side),
    out = outFor(ai, side),
    going = s.open !== undefined && s.over === undefined;
  for (const f of out) {
    const pos = t.position(f, at);
    // (over, or it was stopped on the way)
    if (!going || f.task.stage === 'home' || (pos >= 0 && pos !== p)) flyHome(ai, side, at, f);
  }
  if (!going || out.length || NOBODY.includes(key(side.faction)) || !ai.player(side.faction)) return;
  // held by its own side already: nothing more is needed
  if (s.by && allied(s.by, side.faction)) return;
  sendOne(ai, side, at, {
    kind: 'salvage',
    p,
    reach: K.reach,
    chance: f => odds(t.fleetPower(f, at), t.defence(p, side.faction)),
    rest: K.rest
  });
}

function begin(ai) {
  const s = ai.katana,
    p = place(ai);
  if (p === null) return void (s.next = ai.time + 60);
  Object.assign(s, { began: ai.time, p, clues: cluesTo(ai, p), told: 0, next: ai.time });
  log(ai, 'began', { target: ai.g.planets[p].name });
}

/** Each step (warai.js). */
export function katanaStep(ai) {
  const s = (ai.katana ||= { next: 0 });
  if (ai.time < s.next || !ai.fightTools) return;
  s.next = ai.time + (s.open !== undefined && s.over === undefined ? K.every : 10);
  if (s.over !== undefined || s.open !== undefined) {
    if (ai.time >= (s.thought ?? 0) && (s.over === undefined || [...ai.sides.values()].some(side => outFor(ai, side).length))) {
      s.thought = ai.time + K.think;
      for (const side of ai.sides.values()) send(ai, side);
    }
    if (s.over === undefined) watch(ai);
    return;
  }
  if (s.began === undefined) {
    if ((ai.era?.level || 1) < K.era || !eventsClear(ai, 'katana')) return void delete s.since;
    s.since ??= ai.time;
    s.wait ??= K.wait[0] + ai.roll() * (K.wait[1] - K.wait[0]);
    if (ai.time - s.since < s.wait) return;
    begin(ai);
    if (s.began === undefined) return;
  }
  if (ai.time - s.began < s.told * K.clue) return;
  const planet = ai.g.planets[s.p];
  // (somebody was there first, or it is gone: it was somewhere else after all)
  if (!usable(ai.g, planet)) return finish(ai, 'gone');
  if (s.told < s.clues.length) return void ai.game?.warKatana?.('clue', { ...s.clues[s.told++], n: s.told });
  s.open = ai.time;
  log(ai, 'open', { target: planet.name });
  ai.game?.warKatana?.('open', { p: s.p });
}

/** Who holds it, and for how long. */
function watch(ai) {
  const s = ai.katana,
    { p } = s;
  if (!usable(ai.g, ai.g.planets[p]) || shroudBinds(ai, p)) return finish(ai, 'gone');
  const by = holder(ai, p);
  if (key(by) !== key(s.by)) {
    if (by) Object.assign(s, { by, held: ai.time });
    else {
      delete s.by;
      delete s.held;
    }
    if (by && ai.time - (s.said ?? -Infinity) >= 60) {
      s.said = ai.time;
      ai.game?.warKatana?.('held', { p, by });
    }
  }
  if (by && ai.time - s.held >= K.hold) {
    s.over = ai.time; // (before anything is given: never twice)
    return finish(ai, 'taken', { by, ...grant(ai, by, p) });
  }
  // (whoever is at it when the time is up may finish)
  if (!by && ai.time - s.open >= K.lasts && !ai.game?.warZones?.at(p)) finish(ai, 'gone');
}

/** What everyone may know of it (seatwire.js): never the place before it is told, only the clues so far. */
export function katanaView(s) {
  if (!s?.told || s.over !== undefined) return null;
  const view = { clues: s.clues.slice(0, s.told) };
  if (s.open === undefined) return view;
  return { ...view, p: s.p, open: s.open, ...(s.by ? { by: s.by, held: s.held } : {}) };
}

const LANES = { 1: 'one lane', 2: 'two lanes', 3: 'three lanes' };
/** A clue in words. */
export const clueText = (g, c) =>
  c.near !== undefined
    ? `it lies ${LANES[c.lanes]} from ${label(g.planets[c.near])}`
    : c.wind
      ? `it lies in the ${c.wind} of the galaxy`
      : 'it lies near the middle of the galaxy';

/** What everyone is told (notices.js). */
export function katanaText(g, what, d = {}) {
  const at = label(g.planets[d.p]);
  switch (what) {
    case 'clue':
      return `${d.n === 1 ? 'The Katana Fleet, lost since the Old Republic, has been sighted.' : 'More word of the Katana Fleet.'} A clue to its place: ${clueText(g, d)}.`;
    case 'open':
      return `The Katana Fleet is at ${at}. Whoever holds that orbit alone for ${K.hold / 60} minutes gets it.`;
    case 'held':
      return `The Katana Fleet at ${at} is being boarded (${sideName(d.by)}). It is theirs in ${K.hold / 60} minutes unless someone stops them.`;
    case 'taken':
      return `The Katana Fleet is taken (${sideName(d.by)}): ${[
        d.ships && `${d.ships} ${d.ships === 1 ? 'Dreadnaught joins' : 'Dreadnaughts join'} their fleets`,
        d.credits && `${d.ships ? `${d.sold} more` : 'the ships'} sold as salvage for ${d.credits.toLocaleString('en-US')} credits`
      ]
        .filter(Boolean)
        .join(', ')}.`;
    default:
      return 'The Katana Fleet has jumped away. Nobody knows where to.';
  }
}
