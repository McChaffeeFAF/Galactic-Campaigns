// Galactic War fork (GPL-3.0-or-later): the Mandalorian Crusade (DESIGN.md §6 decision 438).
//
// Darth Maul leads for the Consortium and carries the Darksaber, and with it a claim to rule Mandalore. Once in a war, when the
// Consortium is running away with it, the clans gather under Mand'alor Shysa to take the saber back, and Hutt space with it.
//
// They come to Mandalore in a few large fleets, measured against the Consortium's. From there they are main fleets of the Mandalorian
// side and fight as any other (ai/fighting.js), but go for the Consortium and Hutt space alone (`crusadeOdds`). Nothing is added to
// them. It ends when they hold most of Hutt space, when Maul falls to them (he and the saber are gone for good then), when they are
// broken, or when the Consortium is no longer well ahead. Most of the clans go home then.
//
// Deterministic; all state is `ai.crusade`, saved by warai.js, in galactic seconds.
import { db } from '../../gamedata.js';
import { stampIds } from '../galaxy.js';
import { isHeroShip } from './heroshipdata.js';
import { borders, CRUSADE_WORLDS, HUTT_SPACE } from './ai/goals.js';
import { runaway } from './ai/runaway.js';
import { announceShips, bringShip, canLeave, eventsHold, removeShips } from './warevents.js';

const key = x => String(x || '').toUpperCase();
export const CLANS = 'Mandalorians';
export const PREY = 'CriminalUnderworld';
export const MANDALORE = 'Mandalore_GC';
const LEADER = 'Shysa_Kedable';
/** Decision 440: Bo-Katan Kryze leads another host, if she is alive and not in a battle (heroshipdata.js). */
const SECOND = 'bokatan';

/** PROVISIONAL, all of it. Galactic seconds; `share` is of the Consortium's fleets. */
export const CRUSADE = {
  era: 3,
  every: 10, // between looks
  ahead: 120, // the Consortium has led for so long
  warning: 120, // from the call to their arrival
  apart: 1200, // from the Vong's arrival, either way
  share: 0.35,
  hosts: 4,
  odds: 0, // on the odds they need against their prey (their temper has lowered those by 0.1 already)
  broken: 0.4, // a host with less of its population left is one no more
  least: 600, // it lasts this long, unless they win or are broken
  over: { era: 1, share: 0.22, lead: 1.05 }, // the lead below which it ends
  stay: 3 // one ship in so many stays when it is over
};
const C = CRUSADE;

/** What the clans bring, by the share of their strength. */
const HULLS = [
  ['Kedalbe_Battleship_M', 0.3],
  ['Kandosii_M', 0.3],
  ['Kyramud_M', 0.18],
  ['Jehavey_M', 0.14],
  ['Crusader_Gunship_M', 0.04],
  ['StarViper_Squadron_M', 0.04]
];

const usable = p => p && !p.destroyed && !p.warPlaceholder && !p.restricted && !p.background;
const log = (ai, event, more) => ai.goalEvents?.push({ time: Math.round(ai.time), faction: CLANS, event: 'crusade-' + event, ...more });
const sideOf = ai => ai.sides?.get(key(CLANS));
const home = g => g.planets.find(p => usable(p) && p.name === MANDALORE);

/** Where they gather: Mandalore while it is theirs, else the world of theirs nearest to the Consortium's; with none left, Mandalore. */
function rally(g) {
  const ours = p => usable(p) && key(p.owner) === key(CLANS),
    first = home(g);
  if (!first || ours(first)) return first;
  const far = new Map(g.planets.filter(p => usable(p) && key(p.owner) === key(PREY)).map(p => [p.index, 0]));
  for (const at of far.keys()) {
    if (ours(g.planets[at])) return g.planets[at];
    for (const { to } of g.links[at] || []) if (!far.has(to) && usable(g.planets[to])) far.set(to, far.get(at) + 1);
  }
  return first;
}

/** They are in the galaxy. */
export const crusading = ai => ai?.crusade?.came !== undefined && ai.crusade.over === undefined;
/** The Vong wait for the clans to have had their time (vong.js). */
export const crusadeHoldsVong = ai => {
  const s = ai?.crusade;
  return !!s && s.over === undefined && (s.came === undefined ? s.due !== undefined : ai.time - s.came < C.apart);
};

/**
 * The odds the Mandalorians need at world p while the Crusade lasts: what they are changed by, Infinity for a world they leave alone,
 * or undefined when it has no say. With no way to their prey they may cut one.
 */
export function crusadeOdds(ai, side, p) {
  if (!crusading(ai) || key(side.faction) !== key(CLANS)) return undefined;
  const planet = ai.g.planets[p];
  if (key(planet.owner) === key(PREY)) return C.odds;
  if (HUTT_SPACE.includes(planet.name) || p === home(ai.g)?.index) return 0;
  return borders(ai.g, CLANS, PREY) ? Infinity : 0;
}

/** Their hosts attack together where one can't win alone: how many may join it. */
export const crusadePartners = (ai, side) => (crusading(ai) && key(side.faction) === key(CLANS) ? C.hosts - 1 : 0);

const power = (ai, owner) =>
  ai.g.fleets.reduce(
    (n, f) => (key(f.owner) === key(owner) ? n + f.units.reduce((m, u) => m + (u.dead ? 0 : ai.fightTools.recordPower(u, f.owner)), 0) : n),
    0
  );

/** Puts one host's ships at p, worth about `want`; returns their records. */
function muster(ai, p, want, lead) {
  const g = ai.g,
    planet = g.planets[p],
    records = [],
    given = new Map(),
    add = t => {
      const fresh = bringShip(g, CLANS, planet, t);
      records.push(...fresh);
      return fresh.reduce((n, u) => n + ai.fightTools.recordPower(u, CLANS), 0);
    },
    hulls = HULLS.map(([n, share]) => ({ t: db.type(n), share })).filter(h => h.t);
  let worth = lead ? add(lead) : 0;
  for (let n = 0; hulls.length && n < 200 && worth < want; n++) {
    // nothing much bigger than what is still wanted
    const fits = hulls.filter(h => h.t.num('AI_Combat_Power', 0) <= 1.3 * (want - worth)),
      next = (fits.length ? fits : hulls.slice(-1)).reduce((a, b) =>
        (given.get(b) || 0) / b.share < (given.get(a) || 0) / a.share ? b : a
      ),
      got = add(next.t);
    given.set(next, (given.get(next) || 0) + Math.max(got, 1));
    worth += got;
  }
  return records;
}

/** Whether a fleet is one of the Crusade's hosts: its heroes stay with it (ai/heroes.js). */
export const crusadeHost = (ai, fleet) => !!fleet && crusading(ai) && ai.crusade.hosts.some(h => h.id === fleet.id);

/** Brings the one ship Bo-Katan has to world p, out of whatever fleet she was in; returns its record, or null. */
function second(ai, side, p) {
  const g = ai.g,
    from = g.fleets.find(f => key(f.owner) === key(CLANS) && f.units.some(u => !u.dead && isHeroShip((u.carries || u.type)?.name, SECOND)));
  if (!from || (!from.leg && ai.game?.warZones?.at(from.planet))) return null;
  const u = from.units.find(x => !x.dead && isHeroShip((x.carries || x.type)?.name, SECOND));
  for (const f of side.fleets.values()) f.members.delete(u.nid);
  if (from.leg || from.planet !== p) {
    from.units.splice(from.units.indexOf(u), 1);
    if (!from.units.length) g.fleets.splice(g.fleets.indexOf(from), 1);
    g.fleets.push({ owner: CLANS, units: [u], planet: p, pos: null, path: [], dest: -1, leg: null, slot: 0 });
  }
  return u;
}

/** They are here. Where they come to Mandalore and it isn't theirs, whoever holds it has to fight them for it. */
function arrive(ai) {
  const g = ai.g,
    s = ai.crusade,
    side = sideOf(ai),
    at = rally(g);
  s.came = ai.time;
  s.hosts = [];
  const want = (C.share * power(ai, PREY)) / C.hosts,
    // their Mand'alor, unless he is out there already or is on his way back
    about = g.fleets.some(f => f.units.some(u => !u.dead && key((u.carries || u.type)?.name) === key(LEADER))),
    lead = about || g.planets.some(p => p.killedHeroes?.some(e => key(e.type) === key(LEADER))) ? null : db.type(LEADER);
  for (let i = 0; i < C.hosts; i++) {
    const her = i === 1 ? second(ai, side, at.index) : null,
      records = muster(ai, at.index, want - (her ? ai.fightTools.recordPower(her, CLANS) : 0), i ? null : lead);
    if (her) records.push(her);
    stampIds(g);
    if (!records.length) continue;
    const fleet = ai.newFleet(side, 'main', at.index, { extra: true, split: ai.fleetsOf(side, 'main')[0]?.split });
    for (const u of records) fleet.members.add(u.nid);
    fleet.cap = Math.max(1, ai.population(fleet, ai.index(side)));
    s.hosts.push({ id: fleet.id, pop: fleet.cap });
  }
  // Hutt space again, should they have had it before (goals.js)
  delete (ai.chains[key(CLANS)] ||= {}).crusaded;
  announceShips(ai, CLANS, at);
  log(ai, 'came', { hosts: s.hosts.length });
  ai.game?.warCrusade?.('came', at);
}

/** Why it is over, or null. */
function ended(ai, s) {
  const g = ai.g;
  if (s.saber) return 'saber';
  if (!s.hosts.length) return 'broken';
  const hutts = g.planets.filter(p => usable(p) && HUTT_SPACE.includes(p.name));
  if (hutts.length && hutts.filter(p => key(p.owner) === key(CLANS)).length >= Math.min(CRUSADE_WORLDS, hutts.length)) return 'won';
  return ai.time - s.came >= C.least && runaway(g, C.over) !== key(PREY) ? 'calm' : null;
}

/** Most of a host goes home, once it is out of battle: one ship in `stay` is left, and the heroes. */
function disperse(ai, side, at, host) {
  const fleet = side.fleets.get(host.id),
    groups = fleet ? [...ai.locate(fleet, at)] : [];
  if (!canLeave(ai, groups)) return false;
  const gone = new Set(
    groups.flatMap(([, list]) => list.map(w => w.record)).filter((u, i) => i % C.stay && !(u.carries || u.type).bool('Is_Named_Hero'))
  );
  removeShips(ai, gone, fleet);
  return true;
}

function think(ai) {
  const s = ai.crusade,
    side = sideOf(ai),
    at = ai.index(side);
  if (s.over !== undefined) {
    s.hosts = s.hosts.filter(h => !disperse(ai, side, at, h));
    return;
  }
  // a host is as full as it is: what it has lost keeps it from no attack, until too little is left of it
  s.hosts = s.hosts.filter(h => {
    const fleet = side.fleets.get(h.id),
      pop = fleet ? ai.population(fleet, at) : 0;
    if (pop < C.broken * h.pop) {
      if (fleet) fleet.cap = h.pop;
      return false;
    }
    fleet.cap = pop;
    return true;
  });
  const why = ended(ai, s);
  if (!why) return;
  s.over = ai.time;
  s.why = why;
  log(ai, why);
  ai.game?.warCrusade?.(why, home(ai.g) || ai.g.planets[0]);
}

/** Each step (warai.js). */
export function crusadeStep(ai) {
  const s = (ai.crusade ||= { next: 0 });
  if (ai.time < s.next || !ai.fightTools) return;
  s.next = ai.time + C.every;
  if (s.came !== undefined) {
    if (s.hosts.length || s.over === undefined) think(ai);
    return;
  }
  const g = ai.g,
    side = sideOf(ai);
  if (!side || !home(g)) {
    // (called, but with nowhere left to come from: the call is off, and holds nothing else up)
    delete s.due;
    return;
  }
  if (s.due !== undefined) {
    if (ai.time >= s.due) arrive(ai);
    return;
  }
  const v = ai.vong,
    vongs = !!v && v.over === undefined && (v.came === undefined ? v.due !== undefined : ai.time - v.came < C.apart),
    maul = g.fleets.some(f => key(f.owner) === key(PREY) && f.units.some(u => !u.dead && isHeroShip((u.carries || u.type)?.name, 'maul')));
  if ((ai.era?.level || 1) < C.era || runaway(g) !== key(PREY) || vongs || !maul || eventsHold(ai)) {
    delete s.since;
    return;
  }
  s.since ??= ai.time;
  if (ai.time - s.since >= C.ahead) callCrusade(ai);
}

/** The clans are called: they come after the warning. */
export function callCrusade(ai) {
  const s = (ai.crusade ||= { next: 0 });
  s.due = ai.time + C.warning;
  log(ai, 'called');
  ai.game?.warCrusade?.('called', rally(ai.g));
}

/** A hero is lost (galacticvictory.js): Maul to the clans, while they are after him, is the end of him. */
export function crusadeHeroLost(ai, name, killer) {
  if (!crusading(ai) || key(killer) !== key(CLANS) || !isHeroShip(name, 'maul')) return;
  ai.crusade.saber = true;
  ai.crusade.next = ai.time;
  (ai.ending ||= {}).maul = ai.time;
}
