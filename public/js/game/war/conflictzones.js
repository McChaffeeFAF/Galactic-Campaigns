// Galactic War fork (GPL-3.0-or-later): conflict zones (DESIGN.md §4.2).
//
// In the engine a battle between two computer players is autoresolved the moment it starts
// (GalacticBattles.update calls space()). In the war such a battle is held instead: it becomes a
// conflict zone on the map that players can join, and only if nobody joins before the timer runs
// out is it autoresolved. Nothing is simulated while it waits; the galaxy keeps running around it.
//
// Installed on one GalacticBattles instance, so the engine's own files are not changed.
//
// One zone per planet holds every side there (decision 128, war/multiside.js): a battle of another pair at the same
// planet joins the zone, and so does a faction arriving while it waits. `attacker` and `defender` are the two sides
// the battle opens with; `sides` lists every team (each a list of factions), refreshed as fleets come and go. When the
// timer runs out the battle is resolved with everyone there.
import { enemy, hidden } from '../galacticrelation.js';
import { warBattleTeams } from './multiside.js';

const key = x => String(x || '').toUpperCase();
/** A zone's id: its planet (one zone per planet). */
export const zoneKey = p => 'p' + p;
const liveHere = (g, p) => g.fleets.filter(f => f.planet === p && !f.leg && f.units.some(u => !u.dead) && !hidden(f));

export const AI_BATTLE_HOLD_SECONDS = 180;
/** A player whose fleet comes to a waiting battle has at least this long to join it (decision 352). */
export const JOIN_SECONDS = 60;

export class ConflictZones {
  constructor(game, { holdSeconds = AI_BATTLE_HOLD_SECONDS, conflictAt } = {}) {
    this.game = game;
    this.holdSeconds = holdSeconds;
    this.conflictAt = conflictAt;
    this.zones = new Map(); // zoneKey(planet) -> zone
    this.resolved = 0;
    this.dissolved = 0;
    this.joined = 0;
    const battles = game.battles,
      space = battles.space.bind(battles),
      update = battles.update.bind(battles),
      engage = battles.engage.bind(battles);
    this.resolveNow = space;
    let fromUpdate = false;
    // Only the computer-vs-computer branch of update() is held; a battle started any other way
    // (a vote, a story, a load) goes through as before.
    battles.update = (...a) => {
      fromUpdate = true;
      try {
        return update(...a);
      } finally {
        fromUpdate = false;
      }
    };
    // A battle a player opens (the sandbox commander's) is never held, even when its prompt autoresolves it at once
    // from inside update(); the server never opens one.
    battles.engage = (...a) => {
      const was = fromUpdate;
      fromUpdate = false;
      try {
        return engage(...a);
      } finally {
        fromUpdate = was;
      }
    };
    battles.space = (p, attacker, defender) => {
      if (this.at(p)?.running) return null; // it is being fought (runningbattles.js)
      if (!fromUpdate || game.isHuman(attacker) || game.isHuman(defender)) return space(p, attacker, defender);
      this.hold(p, attacker, defender);
      return null;
    };
  }

  hold(p, attacker, defender) {
    const id = zoneKey(p);
    if (this.zones.has(id)) return this.refresh(this.zones.get(id));
    const now = this.game.galaxy.time,
      zone = { id, p, attacker, defender, since: now, until: now + this.holdSeconds, players: [], sides: [] };
    this.zones.set(id, zone);
    return this.refresh(zone);
  }

  /** Brings a zone's `sides` up to date with who is at its planet now. */
  refresh(zone) {
    try {
      zone.sides = warBattleTeams(this.game.galaxy, zone.p, zone.attacker, zone.defender)
        .map(t => t.factions.slice())
        .filter((t, i) => i < 2 || t.length);
    } catch {
      zone.sides = [[zone.attacker], [zone.defender]];
    }
    return zone;
  }

  /** The first zone held at planet p, or null. */
  at(p) {
    for (const z of this.zones.values()) if (z.p === p) return z;
    return null;
  }

  /** A player joined: the battle is fought for real from here, so the zone closes (war/sandboxzones.js). */
  join(zone) {
    this.refresh(zone);
    if (!this.zones.delete(zone.id)) return false;
    this.joined++;
    return true;
  }

  // Each galactic step: autoresolve the zones whose timer ran out and nobody joined. A zone whose
  // two sides no longer face each other (one left or died) just closes.
  tick() {
    const g = this.game.galaxy;
    const look = !(g.time < this.greetAt);
    if (look) this.greetAt = g.time + 1;
    for (const zone of [...this.zones.values()]) {
      if (look || (!zone.running && !zone.players.length && g.time >= zone.until)) this.greet(zone);
      if (zone.running || zone.players.length) continue; // being fought (runningbattles.js), or a player is in it
      if (!this.stillContested(zone)) {
        this.zones.delete(zone.id);
        this.dissolved++;
        continue;
      }
      if (g.time < zone.until) continue;
      this.zones.delete(zone.id);
      this.resolved++;
      this.resolveNow(zone.p, zone.attacker, zone.defender);
    }
  }

  /** The players whose fleet has come to a battle of theirs: each gets time to join it, once, and the other sides hear who is there. */
  greet(zone) {
    const { game } = this,
      g = game.galaxy;
    for (const c of game.seats?.values() || []) {
      const { id } = c.state,
        f = !zone.guests?.includes(id) && c.fleet(); // (not a ship of theirs that waits at a yard)
      if (!f || f.leg || f.planet !== zone.p || hidden(f)) continue;
      const foes = zone.sides.filter(t => !t.some(s => key(s) === key(c.faction)));
      if (foes.length === zone.sides.length) continue; // not a battle of theirs
      (zone.guests ||= []).push(id);
      if (!zone.running) zone.until = Math.max(zone.until, g.time + JOIN_SECONDS);
      const { name, faction } = c;
      game.warFoe?.(g.planets[zone.p], {
        id,
        name,
        faction,
        against: foes.flat(),
        seconds: zone.running ? 0 : Math.round(zone.until - g.time)
      });
    }
  }

  // Whether the zone's battle still has two hostile sides. When one of its two opening sides left or died, another
  // pair at the planet carries it on (a faction that arrived meanwhile), and the zone's attacker and defender become
  // that pair. Its sides are refreshed either way.
  stillContested(zone) {
    if (this.contested(zone)) return !!this.refresh(zone);
    const pair = this.repick(zone);
    if (!pair) return false;
    [zone.attacker, zone.defender] = pair;
    return !!this.refresh(zone);
  }

  repick(zone) {
    const g = this.game.galaxy,
      planet = g.planets[zone.p],
      here = liveHere(g, zone.p),
      stationOwner = planet?.station && (planet.spaceLevel || 0) > 0 ? planet.stationOwner || planet.owner : null;
    for (const a of here) {
      const foe =
        here.find(b => key(b.owner) !== key(a.owner) && enemy(a.owner, b.owner))?.owner ||
        (stationOwner && enemy(a.owner, stationOwner) ? stationOwner : null);
      if (!foe) continue;
      const pair = [a.owner, foe];
      if (this.contested({ ...zone, attacker: pair[0], defender: pair[1] })) return pair;
    }
    return null;
  }

  contested(zone) {
    const g = this.game.galaxy,
      here = owner => g.fleets.some(f => f.planet === zone.p && !f.leg && key(f.owner) === key(owner) && f.units.some(u => !u.dead));
    if (!here(zone.attacker)) return false;
    const planet = g.planets[zone.p],
      defends = here(zone.defender) || (planet?.station && key(planet.stationOwner || planet.owner) === key(zone.defender));
    if (!defends) return false;
    return this.conflictAt ? !!this.conflictAt(g, zone.p, zone.attacker) : true;
  }

  // What the war map shows and what a save keeps.
  list() {
    const now = this.game.galaxy.time;
    return [...this.zones.values()].map(z => ({
      ...z,
      players: [...z.players],
      sides: (z.sides || []).map(t => t.slice()),
      left: Math.max(0, z.until - now)
    }));
  }
  snapshot() {
    return {
      zones: [...this.zones.values()].map(z => ({ ...z, players: [...z.players], sides: (z.sides || []).map(t => t.slice()) })),
      resolved: this.resolved,
      dissolved: this.dissolved,
      joined: this.joined
    };
  }
  restore(s) {
    this.zones.clear();
    // (a save from before one zone per planet may hold several at a planet: the first carries on for them all)
    for (const z of s?.zones || []) {
      const id = zoneKey(z.p);
      if (!this.zones.has(id))
        this.zones.set(id, { ...z, id, players: [...(z.players || [])], sides: (z.sides || []).map(t => t.slice()) });
    }
    this.resolved = s?.resolved || 0;
    this.dissolved = s?.dissolved || 0;
    this.joined = s?.joined || 0;
  }
}
