// Galactic War fork (GPL-3.0-or-later): the battles of a hosted war its players fight (DESIGN.md §6 decision 309).
//
// A battle waits on the map as a conflict zone. A commander whose fleet is there may fight it (order 'fight'): the others who are
// there and online get a moment to come along, then the battle starts in a process of its own (battlepool.mjs) and the galaxy goes
// on. A fleet whose commander didn't come stays out of it, unless its side has nothing else there.
//
// The players stay connected to the war only. What their pages and the battle say to each other goes through here, marked with the
// battle's number: { k: 'battle', id, m }.
//
// Who comes when it is on watches first, and brings their fleet in when they like (order 'warp', decision 157). Who leaves, or is
// gone for too long, takes the fleet along (decision 158): it goes to the nearest friendly world, as a beaten fleet does.
import { BattlePool } from './battlepool.mjs';
import { captor } from '../public/js/game/war/capture.js';
import { battleAftermath } from '../public/js/game/war/multiside.js';
import { LATE_SPARE, commanderPart, spareSeats } from '../public/js/game/war/battleseats.js';
import { commanderNids } from '../public/js/game/war/commanders.js';
import { lateSide, presentFactions } from '../public/js/game/war/multiside.js';
import { warAIType } from '../public/js/game/war/battlecontrol.js';
import { isOrbitalMarker } from '../public/js/game/war/runningbattles.js';
import { db } from '../public/js/gamedata.js';
import { spaceVictoryRelevant } from '../public/js/game/sim.js';
import { freemem } from 'node:os';
import { takeBattleXP, wonAfterAll } from '../public/js/game/war/commanderkit.js';

const key = x => String(x || '').toUpperCase();
export const GATHER_MS = 15000, // for the others to come along
  BACK_MS = 60000, // to come back after a lost connection
  LINGER_MS = 15000; // the end of a battle stays to be seen
// what a page may send into a battle: far more than a pilot's does (poses, acknowledgements, a message for each volley)
const SAY = { messages: 400, chars: 150000, burst: 3 };
const LONGEST = 4 * 3600; // seconds of battle
// what a battle's process takes while it loads, with Remake (measured: 1 GB; half that later), and what is left to the rest of the host's PC
const BATTLE_BYTES = 1.2e9,
  SPARE_BYTES = 1.5e9;

/** Decision 387: how fast a battle goes on with no player in it and nobody watching: ships that come to it wait for its end. */
const EMPTY_PACE = 4;
const REINFORCE_MS = 3000; // between looks for the computer's ships that came to a battle

export class SeatBattles {
  /** `seats`: WarSeats. `pool`: battlepool.mjs options (gameDir, mod, realtime). */
  constructor(seats, pool = {}, { gather = GATHER_MS, back = BACK_MS, free = freemem } = {}) {
    this.seats = seats;
    this.war = seats.war;
    this.game = seats.game;
    this.zones = seats.game.warZones;
    this.gatherMs = gather;
    this.backMs = back;
    this.free = free;
    this.asked = 0; // counts what the battles are asked, to tell an answer that something newer has overtaken
    this.dropped = 0; // messages over a page's limit (mayBeSaid)
    this.waiting = new Map(); // planet -> when it starts
    this.on = new Map(); // battle's number -> { id, p, entry, ready, inside, open: Map(commander -> peer), away: Map(commander -> until), leaving }
    this.pool = new BattlePool(this.war.running, {
      limit: LONGEST,
      linger: LINGER_MS,
      log: s => console.error(s),
      ...pool,
      hear: (entry, m) => this.hear(entry, m),
      ending: entry => this.ending(entry)
    });
    // (nobody is waiting any more after a load)
    for (const z of this.zones.zones.values()) z.players = [];
  }

  // ---- where a commander stands ------------------------------------------------------------------------------------------

  /** The zone a commander's fleet is at, if the battle there is theirs too; else one that ships of theirs apart from it are at. */
  zoneOf(c) {
    const main = c.fleet();
    for (const f of [main, ...c.fleets().filter(f => f !== main)]) {
      if (!f) break;
      const z = !f.leg && f.planet >= 0 && this.zones.at(f.planet);
      if (z && z.sides.some(t => t.some(s => key(s) === key(c.faction)))) return z;
    }
    return null;
  }
  battleAt(p) {
    return [...this.on.values()].find(B => B.p === p) || null;
  }
  battleOf(id) {
    return [...this.on.values()].find(B => B.inside.has(id) || B.open.has(id)) || null;
  }
  /** The battle whose window somebody has open, as a player or only watching. */
  openTo(id) {
    return [...this.on.values()].find(B => B.open.has(id)) || null;
  }
  /**
   * Decision 360: the ships lost in the battles going on. The galaxy itself hears of them when a battle is over; the map leaves them out
   * already. But not a commander's flagship: without her their page would take them for beaten.
   */
  fallen() {
    const out = new Set(this.zones.list().flatMap(z => z.running?.lost || []));
    if (out.size) for (const c of this.game.seats.values()) out.delete(c.state.flagshipNid);
    return out;
  }
  /** Whether a fleet has ships in a battle that is being fought. */
  committed(fleet) {
    const nids = this.zones.at(fleet?.planet)?.running?.nids;
    return !!nids && !fleet.leg && fleet.units.some(u => nids.includes(u.nid));
  }
  /** The world whose battle a commander's fleet is leaving, or null (the map says so: decision 355). */
  retreatFrom(id) {
    for (const B of this.on.values()) if (B.inside.has(id) && (B.going.has(id) || B.leaving.has(id))) return B.p;
    return null;
  }
  /** How many ships of theirs are at p when their fleet isn't there itself, else 0: it is not their fleet's battle (decision 445). */
  apartAt(c, p) {
    const main = c.fleet();
    return main && !main.leg && main.planet === p ? 0 : this.seats.shipsAt(c, p).size;
  }
  /** What the commander's page shows of it. */
  view(c, now = performance.now()) {
    const v = this.viewOf(c, now),
      apart = v && this.apartAt(c, v.p);
    return apart ? { ...v, apart } : v;
  }
  viewOf(c, now) {
    const id = c.state.id,
      z = this.zoneOf(c),
      B = this.battleOf(id) || (z && this.battleAt(z.p));
    if (B) return { p: B.p, id: B.id, on: B.entry.up, inside: B.inside.has(id), open: B.open.has(id), leaving: B.leaving.has(id) };
    if (!z || z.running) return null;
    const at = this.waiting.get(z.p);
    return {
      p: z.p,
      id: null,
      ready: z.players.includes(id),
      full: this.waiting.has(z.p) && !this.room(),
      starts: at === undefined ? null : Math.max(0, Math.ceil((at - now) / 1000))
    };
  }

  // ---- orders --------------------------------------------------------------------------------------------------------------

  order(c, o, peer) {
    const id = c.state.id;
    if (o.c === 'fight') {
      const had = this.battleOf(id),
        z = had ? this.zones.at(had.p) : this.zoneOf(c);
      if (!z) return false;
      const B = had || this.battleAt(z.p);
      if (B) {
        B.after.delete(id);
        B.ready.add(id);
        if (B.entry.up) this.seat(B, id, peer);
        return true;
      }
      if (z.running) return false;
      if (!z.players.includes(id)) z.players.push(id);
      if (!this.waiting.has(z.p)) this.waiting.set(z.p, performance.now() + this.gatherMs);
      return true;
    }
    const B = this.battleOf(id);
    if (o.c === 'warp') return !!B && this.warp(B, c, o.n !== 1);
    if (o.c === 'leave') {
      if (B) this.leave(B, id);
      else for (const z of this.zones.zones.values()) if (!z.running) z.players = z.players.filter(x => x !== id);
      return true;
    }
    return false;
  }

  /** A fleet that came while the battle is on joins it: its scout first, if it has one and `scout` says so (decision 394). */
  warp(B, c, scout = true) {
    const id = c.state.id,
      zone = this.zones.at(B.p);
    if (!B.entry.up || !B.open.has(id) || B.leaving.has(id) || B.coming.has(id) || !zone?.running) return false;
    const nids = new Set(zone.running.nids),
      { units, kit } = commanderPart(
        c,
        this.game
          .battleRoster({ p: B.p }, c.faction)
          .filter(({ record }) => !nids.has(record.nid) && !record.dead)
          .map(({ unit }) => ({ ...unit, gid: 'n:' + unit.nid })),
        scout
      );
    if (!units.length) return false;
    // (from now on the galaxy leaves them there)
    B.coming.set(
      id,
      units.map(u => u.nid)
    );
    zone.running.nids.push(...B.coming.get(id));
    B.entry.send({ k: 'arrive', id, units: plain(units), kit: kit && plain(kit) });
    return true;
  }

  /**
   * Decision 358: the computer's ships that came to a running battle since it began join their own side's reserve while a player is in it
   * (decision 6). Ships of a side that has withdrawn wait for whoever wins. Decision 359: a faction with no part in the battle gets one,
   * a side of its own unless it is an ally of one there, also when only a commander's fleet has come.
   */
  reinforce(B) {
    const zone = this.zones.at(B.p),
      g = this.game.galaxy;
    if (!B.entry.up || !B.inside.size || !zone?.running) return;
    const known = new Set([...zone.running.nids, ...commanderNids(g)]),
      late = u => !u.dead && Number.isInteger(u.nid) && !known.has(u.nid) && !isOrbitalMarker(u);
    for (const faction of presentFactions(g, B.p)) {
      const name = 'ai:' + faction;
      if (B.coming.has(name) || B.unwanted.has(faction)) continue;
      const units = this.game
        .battleRoster({ p: B.p }, faction)
        .filter(({ record }) => late(record))
        .map(({ unit }) => ({ ...unit, gid: 'n:' + unit.nid }));
      if (B.held.has(key(faction))) {
        this.orbiting(B, faction, units);
        continue;
      }
      let part = null;
      if (!B.factions.some(f => key(f) === key(faction))) {
        if (!units.length && ![...this.game.seats.values()].some(c => c.fightsAt(B.p, faction))) continue;
        part = lateSide(g, zone, B.factions, faction);
        if (!part) {
          B.unwanted.add(faction);
          continue;
        }
        // (a friend of a beaten side waits with it)
        if (part.beside && B.held.has(key(part.beside))) continue;
        Object.assign(part, { type: warAIType(this.game, faction), seats: Math.min(LATE_SPARE, spareSeats(this.game, faction)) });
      } else if (!units.length) continue;
      B.coming.set(
        name,
        units.map(u => u.nid)
      );
      zone.running.nids.push(...B.coming.get(name));
      B.entry.send({ k: 'reinforce', faction, units: plain(units), part });
    }
  }

  /** Decision 426: a beaten side's ships stay in orbit for the next battle; those in this one hear how many. */
  orbiting(B, faction, units) {
    const n = units.filter(u => spaceVictoryRelevant(db.type(u.type?.name ?? u.type))).length;
    if (B.held.get(key(faction)) === n) return;
    B.held.set(key(faction), n);
    B.entry.send({ k: 'orbit', faction, n });
  }

  leave(B, id) {
    const peer = B.open.get(id);
    if (peer !== undefined) this.shut(B, id, 'left');
    B.away.delete(id);
    B.ready.delete(id);
    if (B.coming.has(id)) B.after.add(id); // (as soon as the fleet is in)
    if (!B.inside.has(id) || B.leaving.has(id)) return;
    B.leaving.set(id, ++this.asked);
    B.entry.send({ k: 'leave', id });
  }
  /** Closes a player's window on the battle. */
  shut(B, id, why) {
    const peer = B.open.get(id);
    if (peer === undefined) return;
    B.open.delete(id);
    B.entry.send({ k: 'gone', peer });
    this.seats.session.send(peer, { k: 'battle-shut', id: B.id, why });
  }
  /** The battle's process is gone; it waits on the map again. */
  broken(B, id) {
    this.shut(B, id, 'broken');
    this.seats.event('broken', [B.p], id);
  }
  seat(B, id, peer) {
    const c = this.game.seats.get(id);
    if (!c || peer === undefined) return;
    const old = B.open.get(id);
    if (old !== undefined) this.shut(B, id, 'moved'); // (from another window, or this one anew)
    B.entry.send({ k: 'seat', peer, id, name: c.name, faction: c.faction, n: ++this.asked });
  }

  // ---- who only watches (decision 336) ---------------------------------------------------------------------------------------

  watchable() {
    return { watch: [...this.on.values()].filter(B => B.entry.up).map(B => ({ id: B.id, p: B.p })) };
  }
  /** The only orders of somebody who watches: into a battle, and out of it. They have no seat in it, and it hears nothing else of them. */
  watch(peer, id, o) {
    const B = o.c === 'watch' ? this.on.get(o.n) : null;
    if (o.c === 'watch' ? !B?.entry.up : o.c !== 'leave') return false;
    const had = this.battleOf(id),
      P = this.seats.peers.get(peer);
    if (had) this.shut(had, id, 'left');
    if (P) [P.looks, P.looksAt] = [++this.asked, B?.id]; // (an answer to an earlier wish comes too late)
    B?.entry.send({ k: 'seat', watch: true, peer, id, name: P?.name || 'Spectator', n: this.asked });
    return true;
  }

  // ---- from the players' pages ---------------------------------------------------------------------------------------------

  receive(peer, id, m) {
    const B = this.on.get(m.id);
    if (B?.open.get(id) !== peer || !m.m || typeof m.m !== 'object' || !this.mayBeSaid(B, id, m.m)) return;
    B.entry.send({ k: 'in', peer, m: m.m });
  }
  /** Keeps one page from flooding a battle, and the galaxy that carries its messages. What is over the limit is dropped. */
  mayBeSaid(B, id, m, now = performance.now()) {
    // (the commander's, not the window's: opening it anew gives nobody more)
    const S = B.said.get(id) || { at: now, messages: SAY.messages * SAY.burst, chars: SAY.chars * SAY.burst, last: {} },
      s = (now - S.at) / 1000;
    B.said.set(id, S);
    S.at = now;
    for (const k of ['messages', 'chars']) S[k] = Math.min(SAY[k] * SAY.burst, S[k] + s * SAY[k]);
    if (S.messages < 1) return this.dropped++, false;
    S.messages--;
    // (their answers are large, the set-up and the roster: a page asks once a second, or two)
    if (m.k === 'sh-hello' || m.k === 'ss-ready') {
      if (now - (S.last[m.k] ?? -Infinity) < 800) return false;
      S.last[m.k] = now;
    }
    const n = JSON.stringify(m).length;
    if (n > S.chars) return this.dropped++, false;
    S.chars -= n;
    return true;
  }
  /** A player's connection is gone. */
  lost(peer, id) {
    for (const B of this.on.values()) {
      if (B.open.get(id) === peer) {
        B.open.delete(id);
        B.entry.send({ k: 'gone', peer });
      }
      // (also of who looked at the map just then; but not of who never chose to fight: their fleet does as the computer's do)
      if ((B.inside.has(id) && B.ready.has(id)) || B.coming.has(id)) B.away.set(id, performance.now() + this.backMs);
    }
  }

  // ---- time ------------------------------------------------------------------------------------------------------------------

  tick(now = performance.now()) {
    for (const [p, at] of this.waiting) {
      const z = this.zones.at(p),
        here = id => {
          const c = this.game.seats.get(id);
          return !!c && c.fightsAt(p, c.faction);
        };
      if (z) z.players = z.players.filter(id => here(id) && this.seats.peerOf(id) !== undefined);
      if (!z || !z.players.length) {
        this.waiting.delete(p);
        continue;
      }
      const others = [...this.seats.online()].filter(id => here(id) && !z.players.includes(id));
      if (now < at && others.length) continue;
      if (!this.room()) continue; // (it waits, and isn't settled meanwhile: somebody is ready for it)
      this.waiting.delete(p);
      this.start(z);
    }
    if (!(now - this.looked < REINFORCE_MS)) {
      this.looked = now;
      for (const B of this.on.values()) this.reinforce(B);
    }
    for (const B of this.on.values()) {
      const pace = B.inside.size || B.open.size || B.coming.size ? 1 : EMPTY_PACE;
      if (!B.entry.up || pace === (B.pace || 1)) continue;
      B.pace = pace;
      B.entry.send({ k: 'pace', n: pace });
    }
    for (const B of this.on.values())
      for (const [id, until] of B.away)
        if (this.seats.peerOf(id) !== undefined)
          B.away.delete(id); // (back, on the map: the fleet fights on, and is theirs to call)
        else if (now >= until) this.leave(B, id);
  }

  /** Whether the host's PC has memory for one more battle. The first is always tried. */
  room() {
    const loading = [...this.on.values()].filter(B => !B.entry.up).length;
    return !this.on.size || this.free() - loading * BATTLE_BYTES > BATTLE_BYTES + SPARE_BYTES;
  }
  start(zone) {
    const ready = zone.players.slice();
    let entry = null;
    try {
      entry = this.pool.start(zone.p);
    } catch (e) {
      console.error('a battle could not start:', e);
    }
    zone.players = [];
    if (!entry) {
      for (const id of ready) this.seats.event('refused', ['fight'], id);
      return;
    }
    const inside = new Set((entry.setup.campaign.warControls || []).flatMap(c => Object.keys(c.seats))),
      B = {
        id: entry.id,
        p: zone.p,
        entry,
        ready: new Set(ready),
        inside,
        open: new Map(),
        away: new Map(),
        leaving: new Map(), // -> when it was asked (this.asked)
        going: new Set(), // whose fleets are on their way out, by the battle's word
        coming: new Map(),
        factions: (entry.setup.campaign.warFactions || entry.setup.teamFactions).slice(), // who has a part in it
        held: new Map(), // beaten factions, whose ships stay in orbit -> how many the battle was told of
        unwanted: new Set(), // factions the battle has no place for
        after: new Set(), // who leaves once their fleet is in
        said: new Map() // commander -> what they may still say
      };
    this.on.set(B.id, B);
    entry.done.then(how => {
      if (how === 'cancelled') for (const id of new Set([...B.open.keys(), ...B.ready])) this.broken(B, id);
      this.on.delete(B.id);
      this.seats.next = 0;
    });
  }

  // ---- from the battle ---------------------------------------------------------------------------------------------------------

  hear(entry, m) {
    if (m.k === 'out') return this.seats.session.send(m.peer, { k: 'battle', id: entry.id, m: m.m });
    const B = this.on.get(entry.id);
    if (!B) return;
    const { seats } = this;
    if (m.k === 'up') {
      for (const id of B.ready) this.seat(B, id, seats.peerOf(id));
    } else if (m.k === 'seated') {
      if (!m.ok) return seats.event('refused', ['fight'], m.id);
      const newer = B.leaving.get(m.id) > m.n; // (they asked to leave after this)
      if (!newer) B.leaving.delete(m.id); // (whoever is seated has their fleet stay)
      const P = seats.peers.get(m.peer);
      if (newer || P?.id !== m.id || (P.watch && P.looks !== m.n)) {
        if (P?.id === m.id && P.watch && P.looksAt === B.id) return; // (its next answer is on the way)
        return B.entry.send({ k: 'gone', peer: m.peer }); // (they left meanwhile)
      }
      B.open.set(m.id, m.peer);
      if (B.pace > 1) B.entry.send({ k: 'pace', n: (B.pace = 1) });
      B.away.delete(m.id);
      seats.session.send(m.peer, { k: 'battle-open', id: B.id, p: B.p, me: m.peer });
    } else if (m.k === 'arrived') {
      const nids = B.coming.get(m.id) || [],
        zone = this.zones.at(B.p);
      B.coming.delete(m.id);
      if (m.ok) {
        B.inside.add(m.id);
        if (B.after.delete(m.id)) this.leave(B, m.id);
      } else {
        B.after.delete(m.id);
        if (zone?.running) zone.running.nids = zone.running.nids.filter(n => !nids.includes(n));
        seats.event('refused', ['warp'], m.id);
      }
    } else if (m.k === 'reinforced') {
      const nids = B.coming.get('ai:' + m.faction) || [],
        zone = this.zones.at(B.p);
      B.coming.delete('ai:' + m.faction);
      if (m.ok && m.part) {
        B.factions.push(m.faction);
        const mates = zone?.sides.find(t => t.some(f => key(f) === key(m.part.beside)));
        if (zone && !zone.sides.some(t => t.some(f => key(f) === key(m.faction))))
          mates ? mates.push(m.faction) : zone.sides.push([m.faction]);
      }
      if (!m.ok) {
        if (!m.late && !B.held.has(key(m.faction))) B.unwanted.add(m.faction);
        if (zone?.running) zone.running.nids = zone.running.nids.filter(n => !nids.includes(n));
      }
    } else if (m.k === 'stays') B.leaving.delete(m.id);
    else if (m.k === 'going') B.going = new Set(m.ids);
    else if (m.k === 'fallen') {
      const zone = this.zones.at(B.p);
      if (zone?.running) zone.running.lost = m.nids;
    } else if (m.k === 'held') {
      const zone = this.zones.at(B.p),
        back = new Set(m.nids);
      for (const f of m.factions)
        if (m.open)
          B.held.delete(key(f)); // (decision 429: a player has come to that side)
        else if (!B.held.has(key(f))) B.held.set(key(f), 0);
      if (zone?.running) zone.running.nids = zone.running.nids.filter(n => !back.has(n));
      this.looked = -Infinity;
    } else if (m.k === 'left') this.left(B, m);
    else if (m.k === 'over') this.over(B, m.result);
    seats.next = 0;
  }

  /** A battle is over, and its result about to go to the galaxy: a fleet still on its way into it was never there. */
  ending(entry) {
    const B = this.on.get(entry.id),
      zone = B && this.zones.at(B.p);
    if (!zone?.running) return;
    const coming = new Set([...B.coming.values()].flat());
    zone.running.nids = zone.running.nids.filter(n => !coming.has(n));
    B.coming.clear();
  }

  /** A commander's fleet is out of a battle that goes on. Who lost it all there (`fell`) may watch on, and bring a new one. */
  left(B, out) {
    const c = this.game.seats.get(out.id),
      was = B.inside.delete(out.id);
    B.leaving.delete(out.id);
    if (!out.fell) this.shut(B, out.id, 'left');
    // (what stayed behind can leave, or be lost, later: then it is about those ships only)
    if (!c || !(was || out.gone.length || out.lost.length)) return;
    this.war.running.leave(B.id, { ...out, coming: B.coming.get(out.id), all: was && !out.fell }, c);
    if (!was) return;
    const gained = this.fought(c, B.p, [...out.gone, ...out.lost, ...out.stay], out.took, out.fell ? { fell: true } : null);
    if (out.fell) (B.fell ||= new Map()).set(out.id, gained);
  }
  /** It is over, and the galaxy has the result already. */
  over(B, result) {
    for (const peer of B.open.values()) this.seats.session.send(peer, { k: 'battle-over', id: B.id });
    const after = c => battleAftermath(this.game.galaxy, B.p, c.faction, result, captor(this.game.galaxy, B.p));
    // (whose fleet was lost on the way: how it ended, and a win of their side's is theirs too)
    for (const [id, took] of Object.entries(result?.warSeats || {})) {
      const c = took.fell && !B.inside.has(id) && this.game.seats.get(id);
      if (!c) continue;
      if (took.won) wonAfterAll(c.state, B.fell?.get(id));
      this.seats.event('fought', [B.p, 0, 0, null, after(c)], id);
    }
    const ids = new Map(result.unitIds.map(([, nid]) => [nid, true]));
    for (const c of (result && B.entry.setup && [...B.inside].map(id => this.game.seats.get(id))) || [])
      if (c)
        this.fought(
          c,
          B.p,
          c.state.nids.filter(n => ids.has(n)),
          result.warSeats?.[c.state.id],
          after(c)
        );
  }
  /** Experience, and the word to the player. (The state's list still has the ships that were lost until its next update.) */
  fought(c, p, nids, took, after = null) {
    const alive = this.seats.shipsAt(c, null);
    const gained = takeBattleXP(c.state, { planet: p, warCommander: took || { damage: 1, won: false } }, this.game.galaxy.time);
    this.seats.event('fought', [p, nids.length, nids.filter(n => alive.has(n)).length, null, after], c.state.id);
    return gained;
  }

  /** The war stops: every battle goes back to the map as it was before. */
  stop() {
    this.pool.stop();
  }
}

const plain = x => JSON.parse(JSON.stringify(x));
