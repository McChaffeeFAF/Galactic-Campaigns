// Galactic War fork (GPL-3.0-or-later): Gallandro's contract (DESIGN.md §6 decision 440).
//
// Gallandro flies for the CSA, which the computer runs. Whenever it loses a ship, the heroes and commanders of the side that destroyed
// it who are at that world have its worth written against their ship; it fades with time. The one with the most against them gets a
// contract, and everyone is told who. While it lasts the main fleet Gallandro is in goes for that ship wherever it is parked, past the
// worlds on the way as a Raid does, when its odds there are as good as for any attack. It breaks off when it is losing, as any fleet
// (ai/fighting.js progress).
//
// It ends when the target's ship is destroyed, by anyone, when Gallandro's is, or after a quarter of an hour. Then nobody is hunted for
// a while, and the same target for much longer, so that no player is chased for a whole war.
//
// Deterministic; the state is `ai.contract` (saved by warai.js) and the fleet's task: { next, hurt: { ship id: { n, at } },
// spared: { ship id: until }, on?: { nid, type, name, until } }.
import { enemy } from '../galacticrelation.js';
import { isAnyFlagship, commanderOfShip } from './commanders.js';
import { isHeroType } from './factions.js';
import { CONTRACT as C, isHeroShip } from './heroshipdata.js';
import { ATTACK_ODDS, odds } from './ai/fighting.js';
import { HUNT_JUMPS, HUNT_REACH, lanes } from './ai/starhunt.js';

const key = x => String(x || '').toUpperCase();
export const HIRER = 'CSA';
const typeOf = u => u.carries || u.type;
const isHe = u => isHeroShip(typeOf(u)?.name, 'gallandro');
const log = (ai, event, more) => ai.goalEvents?.push({ time: Math.round(ai.time), faction: HIRER, event: 'contract-' + event, ...more });

/** Who a contract can be on. */
const notable = (g, u) => !u.dead && Number.isInteger(u.nid) && (isHeroType(typeOf(u)) || isAnyFlagship(g, u));
/** What is still held against a ship. */
export const held = (row, time) => (row ? row.n * 0.5 ** ((time - row.at) / C.fades) : 0);

function find(g, nid) {
  for (const f of g.fleets) for (const u of f.units) if (u.nid === nid && !u.dead) return { f, u };
  return null;
}

/** A ship is lost at a world (warai.js heroLost). */
export function contractLoss(ai, { record, planet, owner }, killer) {
  const s = (ai.contract ||= { next: 0, hurt: {}, spared: {} }),
    g = ai.g;
  if (s.on && record.nid === s.on.nid) return end(ai, 'done', killer);
  if (key(owner) !== key(HIRER)) return;
  if (isHe(record)) return s.on ? end(ai, 'lost') : undefined;
  if (!killer || !enemy(HIRER, killer) || !ai.fightTools) return;
  const worth = ai.fightTools.recordPower(record, owner);
  if (!(worth > 0)) return;
  for (const f of g.fleets)
    if (!f.leg && f.planet === planet.index && key(f.owner) === key(killer))
      for (const u of f.units) if (notable(g, u)) s.hurt[u.nid] = { n: Math.round(held(s.hurt[u.nid], ai.time) + worth), at: ai.time };
}

function end(ai, why, by = null) {
  const s = ai.contract,
    { on } = s;
  delete s.on;
  delete s.hurt[on.nid];
  s.spared[on.nid] = ai.time + C.spared;
  s.next = ai.time + C.rest;
  log(ai, why, { target: on.name || on.type });
  ai.game?.warContract?.(why, { type: on.type, name: on.name, nid: on.nid }, by && key(by) === key(HIRER) ? 'him' : null);
}

/** The next one: whoever has most against them, and enough. */
function pick(ai) {
  const s = ai.contract,
    g = ai.g;
  let best = null;
  for (const [id, row] of Object.entries(s.hurt)) {
    const nid = +id,
      n = held(row, ai.time),
      there = n >= C.least / 8 ? find(g, nid) : null;
    if (!there) {
      delete s.hurt[id]; // forgotten, or gone
      continue;
    }
    if (n < C.least || s.spared[id] > ai.time || !enemy(HIRER, there.f.owner)) continue;
    if (!best || n > best.n || (n === best.n && nid < best.nid)) best = { nid, n, u: there.u };
  }
  if (!best) return;
  const { nid, u } = best;
  s.on = { nid, type: typeOf(u).name, name: commanderOfShip(g, u)?.name || u.unitName || '', until: ai.time + C.lasts };
  log(ai, 'taken', { target: s.on.name || s.on.type });
  ai.game?.warContract?.('taken', { type: s.on.type, name: s.on.name, nid });
}

/** Home again, past whoever holds the worlds between. */
function goHome(ai, side, at, fleet) {
  const g = ai.g,
    ours = p => key(g.planets[p]?.owner) === key(side.faction);
  if (!ours(fleet.home)) {
    const p = ai.player(side.faction)?.home;
    if (!ours(p)) return void (fleet.task = null);
    fleet.home = p;
  }
  const away = [...ai.locate(fleet, at).keys()].filter(p => p !== fleet.home);
  if (!away.length) return void (fleet.task = null);
  if (fleet.task.stage !== 'home') fleet.task = { kind: 'contract', stage: 'home', target: fleet.home, since: ai.time };
  else if (ai.time - fleet.task.since > C.lasts) return void (fleet.task = null);
  ai.moveFleet(side, fleet, fleet.home, at, undefined, (a, b) => lanes(g, a, b, HUNT_JUMPS));
}

/** The fleet goes for the target, or stays at its work until there is a chance. */
function hunt(ai, side, at, fleet) {
  const g = ai.g,
    t = ai.fightTools,
    { on } = ai.contract,
    target = find(g, on.nid),
    mine = t.position(fleet, at),
    busy = fleet.task && fleet.task.kind !== 'contract';
  if (busy || fleet.guard || mine < 0 || ai.game?.warZones?.at(mine)) return;
  const wait = () => fleet.task && goHome(ai, side, at, fleet);
  if (target.f.leg || !(target.f.planet >= 0)) return; // on its way somewhere: see where
  const p = target.f.planet;
  if (p === mine) return; // the battle there decides
  const way = lanes(g, mine, p, HUNT_REACH);
  if (!way) return wait();
  const here = new Map([...at].filter(([, w]) => !w.fleet.leg && w.fleet.planet === mine)),
    owner = g.planets[p].owner,
    theirs = t.attackers(p, side.faction) + (enemy(side.faction, owner) ? t.stationPower(p) : 0);
  if (odds(t.fleetPower(fleet, here), theirs) < ATTACK_ODDS) return wait();
  if (!ai.moveFleet(side, fleet, p, here, undefined, (a, b) => lanes(g, a, b, HUNT_REACH))) return;
  fleet.task = { kind: 'contract', target: p, since: ai.time };
  log(ai, 'hunt', { planet: g.planets[p].name });
}

/** Each step (warai.js). */
export function contractStep(ai) {
  const s = (ai.contract ||= { next: 0, hurt: {}, spared: {} });
  if (ai.time < (s.look || 0) || !ai.fightTools) return;
  s.look = ai.time + C.every;
  const side = ai.sides?.get(key(HIRER));
  if (!side) return;
  for (const id of Object.keys(s.spared)) if (s.spared[id] <= ai.time) delete s.spared[id];
  const at = ai.index(side),
    him = [...at].find(([, w]) => isHe(w.record))?.[0];
  if (s.on) {
    if (him === undefined) end(ai, 'lost');
    else if (!find(ai.g, s.on.nid)) end(ai, 'gone');
    else if (ai.time >= s.on.until) end(ai, 'late');
  } else if (him !== undefined && ai.time >= s.next) pick(ai);
  const fleet = him === undefined ? null : ai.fleetsOf(side, 'main').find(f => f.members.has(him));
  for (const f of ai.fleetsOf(side, 'main'))
    if (f.task?.kind === 'contract' && (!s.on || f !== fleet || f.task.stage === 'home')) goHome(ai, side, at, f);
  if (s.on && fleet && fleet.task?.stage !== 'home') hunt(ai, side, at, fleet);
}

/** What everyone is told (notices.js); `name` is '' for the player it is about. */
export function contractText(what, name, by) {
  const on = name || 'you',
    ship = name ? `${name}’s ship` : 'Your ship';
  if (what === 'taken')
    return `Gallandro has taken a contract on ${on}, for the ships the CSA has lost. He will hunt ${name ? 'that ship' : 'you'} for ${C.lasts / 60} minutes.`;
  if (what === 'done')
    return by ? `${ship} is destroyed. Gallandro has kept his contract.` : `${ship} is destroyed, and Gallandro’s contract is over.`;
  if (what === 'lost') return `Gallandro’s ship is destroyed. His contract on ${on} is over.`;
  return `Gallandro’s contract on ${on} is over.`;
}
