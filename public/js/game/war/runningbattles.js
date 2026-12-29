// Galactic War fork (GPL-3.0-or-later): battles that are fought while the galaxy goes on (docs/galactic-war/PLAN.md §1,
// slice 2).
//
// A running battle is a conflict zone (conflictzones.js) that has been handed to a battle of its own, so everything that
// already respects a held battle respects this one: the AI leaves the fleets there (decision 174), captures and shipyards
// wait, and the galaxy's saves keep it. `zone.running` is { id, since, nids }: nids are the ships it was given, by the
// ids they keep for life, as their places in the fleet lists move while the galaxy runs.
//
// A ship that arrives later is not in the battle (a slot of its own comes with slice 3). It waits in orbit, neither lost
// nor sent away by the result, and faces whoever holds the orbit then. Those of a computer's side that was beaten leave (decision 437).
//
// Nothing here runs a battle: war/battlepool.mjs does, in a process of its own. The browser's war doesn't use this yet.
import { commandersOf } from './commanders.js';
import { stampIds } from '../galaxy.js';
import { retreatFleet } from '../fleets.js';
import { retreatDestination } from '../fleetretreat.js';
import { rosterUnitIds } from '../battleunits.js';
import { warAIType } from './battlecontrol.js';
import { seatCommanders } from './battleseats.js';
import { takeDamage } from './repairs.js';
import { coopBattle } from './coop.js';

/**
 * Whether a unit in orbit is only Remake's marker of an orbital structure (`*_ORBITAL_DUMMY`). The mod's scripts take it away and put
 * a new one there every ten seconds or so, with an id of its own each time: it is no ship that has come.
 */
export const isOrbitalMarker = u => /_ORBITAL_DUMMY$/i.test(u.type?.name || '');

export class RunningBattles {
  constructor(game, zones, { setupFor = battleSetupFor } = {}) {
    this.game = game;
    this.zones = zones;
    this.setupFor = setupFor;
    this.next = 1;
    this.finished = 0;
    this.cancelled = 0;
  }

  /** The zones being fought now. */
  list() {
    return [...this.zones.zones.values()].filter(z => z.running);
  }
  get(id) {
    return this.list().find(z => z.running.id === id) || null;
  }

  /** Hands the battle held at planet p to a battle of its own. Returns { id, setup }, or null when there is none. */
  start(p) {
    const zone = this.zones.at(p);
    if (!zone || zone.running || !this.zones.stillContested(zone)) return null;
    const setup = this.setupFor(this.game, zone);
    if (!setup?.campaign) return null;
    const id = this.next++;
    // a roll of its own for each battle, the same in every copy of the war
    setup.seed = (Math.imul(id, 0x9e3779b1) ^ Math.floor(this.game.galaxy.time * 10) ^ Math.imul(zone.p + 1, 0x85ebca6b)) >>> 0;
    zone.running = { id, since: this.game.galaxy.time, nids: rosterUnitIds(setup.campaign).map(([, nid]) => nid) };
    return { id, setup };
  }

  /** The battle is over: its result goes to the galaxy as it is now. False when the battle is no longer known. */
  finish(id, result) {
    const zone = this.get(id);
    if (!zone) return false;
    const g = this.game.galaxy,
      p = zone.p,
      late = takeLate(g, p, new Set(zone.running.nids));
    this.zones.zones.delete(zone.id);
    try {
      this.game.applyResult(result);
    } finally {
      putBack(g, p, late);
    }
    sendBeatenAway(this.game, p, result, new Set(late.flatMap(l => l.units)));
    this.finished++;
    const battles = this.game.battles;
    battles.changed?.();
    // whoever came meanwhile may face the winner now
    battles.dirty?.add(p);
    return true;
  }

  /**
   * A commander's fleet is out of a battle that goes on (decision 158). `lost`, `gone` and `stay` are its ships' ids. The lost are
   * lost now, and those `coming` are on their way into it. The rest of the fleet, but for what
   * couldn't jump, goes to the nearest friendly world as a beaten one does; without `all`, only the `gone` do.
   */
  leave(id, { gone, lost, stay, coming = [], all = true, kept = [] }, c) {
    const zone = this.get(id);
    if (!zone) return false;
    const g = this.game.galaxy,
      p = zone.p,
      planet = g.planets[p],
      dead = new Set(lost),
      left = new Set([...stay, ...coming]),
      out = new Set([...gone, ...lost]);
    takeDamage(this.game, new Map(kept)); // decision 369
    zone.running.nids = zone.running.nids.filter(n => !out.has(n));
    const to = retreatDestination(g, planet, c.faction),
      killer = [zone.attacker, zone.defender].find(f => String(f).toUpperCase() !== String(c.faction).toUpperCase());
    for (const f of [...g.fleets]) {
      if (f.planet !== p || f.leg || !f.units.some(u => c.owns(u))) continue;
      for (const u of f.units)
        if (dead.has(u.nid)) {
          this.game.story?.combatDeath?.(u, planet, c.faction, killer);
          u.dead = true;
        }
      f.units = f.units.filter(u => !u.dead);
      const away = f.units.filter(u => c.owns(u) && !left.has(u.nid) && (all || out.has(u.nid)));
      if (!away.length || !to) continue;
      let mover = f;
      if (away.length < f.units.length) {
        f.units = f.units.filter(u => !away.includes(u));
        g.fleets.push((mover = { owner: f.owner, units: away, planet: p, pos: null, path: [], dest: -1, leg: null, slot: 0 }));
        stampIds(g);
      }
      retreatFleet(g, mover, to.index);
    }
    g.fleets = g.fleets.filter(f => f.units.length);
    // (what stayed comes after the fleet when the battle is over: officergalaxy.js gather)
    if (stay.length) c.state.coming = [...new Set([...(c.state.coming || []), ...stay])];
    this.game.syncFleetViews?.();
    return true;
  }

  /** A battle that can't go on (its process died, or a save was loaded) is held again, and resolved if nobody joins. */
  cancel(id) {
    const zone = this.get(id);
    if (!zone) return false;
    this.release(zone);
    return true;
  }
  release(zone) {
    delete zone.running;
    zone.until = this.game.galaxy.time + this.zones.holdSeconds;
    this.cancelled++;
  }

  /** After a load: the battles themselves are gone, so each is held again. */
  restored() {
    for (const zone of this.list()) this.release(zone);
  }
}

/** Takes the ships at p that are not in `fought` out of the galaxy's fleets; putBack returns them. (A marker goes with its side.) */
function takeLate(g, p, fought) {
  const late = [];
  for (const f of g.fleets) {
    if (f.planet !== p || f.leg) continue;
    const units = f.units.filter(u => !fought.has(u.nid) && !isOrbitalMarker(u));
    if (!units.length) continue;
    late.push({ fleet: f, units, whole: units.length === f.units.length });
    f.units = f.units.filter(u => !units.includes(u));
  }
  g.fleets = g.fleets.filter(f => f.units.length);
  return late;
}

function putBack(g, p, late) {
  for (const { fleet, units, whole } of late) {
    if (whole) {
      fleet.units = units;
      g.fleets.push(fleet);
      continue;
    }
    // it shared a fleet with ships that fought: with them still, if they held the orbit
    if (g.fleets.includes(fleet) && fleet.planet === p && !fleet.leg) fleet.units.push(...units);
    else g.fleets.push({ owner: fleet.owner, units, planet: p, pos: null, path: [], dest: -1, leg: null, slot: 0 });
  }
}

/** Sides that never withdraw. */
const STAND = new Set(['VONG', 'INDEPENDENTS', 'PIRATES', 'HOSTILE', 'NEUTRAL']);
const up = x => String(x || '').toUpperCase();

/**
 * Decision 437: what a beaten computer side still had waiting in orbit goes to its nearest world, and its fleets based here with
 * it. It stayed for the next battle (decision 426), and the next: over Coruscant the winners were held by one after another. A
 * player's ships stay, as do those with no world to go to and a force as strong as the winner's.
 */
function sendBeatenAway(game, p, result, late) {
  const g = game.galaxy,
    planet = g.planets[p],
    won = up(result.warWinner),
    teams = (result.warTeams || []).map(t => t.factions.map(up)),
    mates = teams.find(t => t.includes(won));
  if (!late.size || !mates) return;
  const power = (u, f) => game.ai?.fightTools?.recordPower(u, f.owner) || 0,
    here = () => g.fleets.filter(f => f.planet === p && !f.leg),
    winners = here().reduce((n, f) => n + (mates.includes(up(f.owner)) ? f.units.reduce((m, u) => m + power(u, f), 0) : 0), 0);
  for (const faction of new Set(teams.filter(t => t !== mates).flat())) {
    if (STAND.has(faction)) continue;
    const own = commandersOf(game).filter(c => up(c.faction) === faction),
      parts = here()
        .filter(f => up(f.owner) === faction)
        .map(f => ({ f, away: f.units.filter(u => late.has(u) && !own.some(c => c.owns(u))) }))
        .filter(x => x.away.length);
    if (!parts.length) continue;
    const strength = parts.reduce((n, { f, away }) => n + away.reduce((m, u) => m + power(u, f), 0), 0);
    if (strength > 0 && strength >= winners) continue; // these can still turn it
    const to = retreatDestination(g, planet, parts[0].f.owner);
    if (!to || to === planet || up(to.owner) !== faction) continue;
    for (const { f, away } of parts) {
      let mover = f;
      if (away.length < f.units.length) {
        f.units = f.units.filter(u => !away.includes(u));
        g.fleets.push((mover = { owner: f.owner, units: away, planet: p, pos: null, path: [], dest: -1, leg: null, slot: 0 }));
      }
      retreatFleet(g, mover, to.index);
    }
    for (const side of game.ai?.sides?.values?.() || [])
      if (up(side.faction) === faction)
        for (const fleet of side.fleets.values())
          if (['main', 'sector'].includes(fleet.kind) && (fleet.home === p || (fleet.task?.target === p && fleet.task.kind !== 'escort'))) {
            fleet.home = to.index;
            fleet.task = { kind: 'refit', target: to.index, since: game.ai.time };
          }
  }
  stampIds(g);
  game.syncFleetViews?.();
}

/**
 * The set-up of the battle held in `zone`, as the galaxy hands a battle to the tactical game (galactic.js battleSetup),
 * without stopping the galaxy for it. With no commander there, the battle AI has every seat.
 */
export function battleSetupFor(game, zone) {
  if (game.battle) return null;
  let setup;
  // the server's war is set up as a network game with no seats; the battle is built as a local one, every faction in it
  const net = Object.getOwnPropertyDescriptor(game, 'net');
  if (net) game.net = null;
  game.battle = { p: zone.p, attacker: zone.attacker, defender: zone.defender, mode: 'space' };
  for (const [k, v] of Object.entries({ viewSnap: () => ({}), view: { x: 0, y: 0 }, cam: { pull: 0 } }))
    if (game[k] === undefined) game[k] = v;
  try {
    setup = JSON.parse(JSON.stringify(game.battleSetup()));
  } finally {
    game.battle = null;
    if (net) Object.defineProperty(game, 'net', net);
  }
  // (a page that goes back to its galaxy from a battle needs the snapshot: megabytes, and this galaxy never stopped)
  delete setup.campaign.galaxy;
  // the war's own rules for it, which a page knows by that snapshot (battlemap.js isWarBattle)
  setup.warBattle = true;
  // always the Battlefront rules, which the battle host runs
  setup.spaceShooter = true;
  // (a hosted war's commanders get seats of their own below, on any side)
  if (!game.commander || ![zone.attacker, zone.defender].some(f => commandersOf(game).some(c => c.fightsAt(zone.p, f))))
    for (const p of setup.players) {
      if (!p.human) continue;
      const type = warAIType(game, p.faction || setup.teamFactions[p.team]);
      Object.assign(p, { human: false, difficulty: game.setup?.difficulty || 'medium', ...(type ? { aiPlayerType: type } : {}) });
      delete p.warAIType;
    }
  // (the campaign means the player's faction to have a person: warAIType)
  for (const p of setup.players)
    if (!p.human && !p.aiPlayerType) {
      const type = warAIType(game, p.faction || setup.teamFactions[p.team]);
      if (type) p.aiPlayerType = type;
    }
  const coop = coopBattle(game.ai);
  if (coop) setup.campaign.warCoop = coop;
  return game.seats ? seatCommanders(game, setup, zone.players) : setup;
}
