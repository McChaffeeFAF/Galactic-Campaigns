// Galactic War fork (GPL-3.0-or-later): who sits where in a running battle of a hosted war (DESIGN.md §6 decision 309).
//
// The battle host (battlehost.mjs) runs the battle; this moves its commanders in and out of it:
//   seat(peer, ...)   a page plays a commander. They may come and go; the seat and its ships stay
//   arrive(id, ...)   a commander's fleet jumps in while the battle is on, at its side's entry area and under its population cap
//                     (decision 157): its ships join the player's reserve, which comes in as room allows
//   reinforce(faction, ...) the computer's ships that came to the planet since join its reserve the same way (decision 358)
//   open(faction, ...) a faction that had no part in the battle gets one: a side of its own, or a place on a friend's (decision 359)
//   leave(id)         a commander leaves: the fleet jumps out as soon as it may (decision 158), and what it lost and what got away is
//                     told at once. A ship that can't jump stays and fights as the computer's
import { battleResult } from '../public/js/game/campaignbattle.js';
import { keptShips } from '../public/js/game/shiprecords.js';
import { SEAT_COLOR, seatIn, takeSeat, sidesOf } from '../public/js/game/war/battleseats.js';
import { lateEntryArea } from '../public/js/game/war/entryareas.js';
import { officerJoins, officerLeaves, officersTake } from '../public/js/game/war/commanderbattle.js';
import { officersOf } from '../public/js/game/war/commanders.js';
import { beatenSides, sendBack } from '../public/js/game/war/latewaves.js';
import { leadReach } from '../public/js/game/war/abilitystate.js';
import { battleTally } from '../public/js/game/war/battletally.js';
import { marksOf } from '../public/js/game/war/rosterlist.js';
import { leaveState } from '../public/js/game/war/leaveline.js';
import { retreatPace } from '../public/js/game/war/officertactics.js';
import { holdFleet, scoutSeen, scoutState } from '../public/js/game/war/scout.js';
import { trappedText, watchWells } from '../public/js/game/war/interdiction.js';

const key = x => String(x || '').toUpperCase();
const EVERY = 0.5, // seconds between looks at who is leaving
  COUNT = 3, // ... and at which ships are lost
  AGAIN = 3; // ... and until a page hears again how its fleet's way out stands

export class Seating {
  /** `brain(player)` gives a player a battle AI; `left({ id, gone, lost, stay })` hears of a fleet that is out, by the ships' ids;
   *  `held({ factions, nids })` of a beaten side whose ships stay in orbit from now on (`nids`: those that had waited to come in);
   *  `going(ids)` of whose fleets are on their way out, `fallen(nids)` of the ships lost so far, whenever that changes. */
  constructor({
    world,
    game,
    session,
    net,
    ai,
    db,
    brain,
    adjust = () => {},
    upgrades = () => {},
    art = () => {},
    left = () => {},
    going = () => {},
    fallen = () => {},
    held = () => {},
    log = () => {}
  }) {
    Object.assign(this, { w: world, game, session, net, ai, db, brain, adjust, upgrades, art, tell: left, going, fallen, held, log });
    this.wentTo = ''; // whose leaving `going` heard of last
    this.cb = game.setup.campaign;
    this.watchers = new Set(); // the pages of those who only watch
    this.told = new Map(); // peer -> what their page was told of the officers last
    this.leaving = new Map(); // commander's id -> { pid, W } (W: the jump, once it has begun)
    this.at = 0;
    this.countAt = 0;
    this.lost = ''; // what `fallen` heard last
    this.wipedOut = new Set(); // commanders whose whole fleet was lost here (wiped)
    this.tally = ''; // how the battle stood when the pages were told last (battletally.js)
  }

  player(id) {
    const s = seatIn(this.cb, id);
    return s && this.w.players[s.pid];
  }
  config(id) {
    const s = seatIn(this.cb, id);
    return s && this.game.setup.players[s.pid];
  }

  /** Seats a page as a commander. False when there is no seat for them. */
  seat(peer, id, { name = '', faction = '' } = {}) {
    // (who comes back while their fleet is still getting ready to jump keeps it here)
    if ((this.leaving.has(id) && !this.stay(id)) || !takeSeat(this.cb, id, faction)) return false;
    const cfg = this.config(id);
    cfg.peers = [peer];
    cfg.name = name || 'Commander';
    this.net.names.set(peer, name || 'Commander');
    this.session.admit(peer);
    return true;
  }
  /** Lets a page in without a seat: SpaceNet shows it the battle and takes nothing from it. */
  watch(peer, name) {
    this.watchers.add(peer);
    this.net.names.set(peer, name);
    this.session.admit(peer);
    return true;
  }
  unseat(peer) {
    this.watchers.delete(peer);
    this.tallied?.delete(peer);
    this.told.delete(peer);
    this.saidLeaving?.delete(peer);
    this.saidScout?.delete(peer);
    this.saidRoster?.delete(peer);
    for (const cfg of this.game.setup.players) if (cfg.peers?.includes(peer)) cfg.peers = cfg.peers.filter(p => p !== peer);
  }

  /** A fleet joins the battle. `units` are as in a battle set-up (battleseats.js commanderPart). */
  arrive(id, units, kit = null) {
    const s = seatIn(this.cb, id),
      { w, db, game } = this;
    if (!s || this.leaving.has(id) || game.over || game.tacticalVictory.winner) return false;
    const p = w.players[s.pid],
      { team } = s.control,
      side = sidesOf(this.cb).find(x => x.team === team),
      came = units.map(u => ({ ...u, type: db.type(u.type) })).filter(u => u.type);
    if (!came.length) return false;
    this.reopen(team);
    // (a fleet that left and came back has its seat again)
    p.human = true;
    p.warLeft = false;
    p.warWithdrawn = false;
    p.warHold = null;
    if (came.some(u => u.scout)) holdFleet(w, p);
    this.await(p, side, came);
    this.brain(p);
    if (kit) officerJoins(w, { ...kit, id }, p.id);
    return true;
  }

  /** Ships wait in a player's reserve, and come in as there is room. */
  await(p, side, came) {
    side.units.push(...came);
    p.aiPool ||= [];
    for (const u of came) {
      this.art(u.type);
      p.reinforcements.push(u.type);
      // (the flagship first, if there is room for her: spacefleet.js fill)
      p.aiPool.push({ type: u.type, owner: null, lead: !!u.lead, scout: !!u.scout });
      this.game.campaignBook.waiting.push({ ...u, team: side.team, pid: p.id });
    }
  }

  /** Whether a faction can come in now: not while the engine's own retreat, which ends a battle of two sides, is under way. */
  ready() {
    const R = this.w.retreat;
    return !(this.w.retreatState || R?.active || R?.flight);
  }

  /**
   * Decision 359: a faction with no part in the battle gets one, with a computer player and `seats` free seats for its commanders. With
   * `beside` it fights along with that faction, else on a side of its own against all. `type`: its computer player's (warAIType).
   */
  open(faction, { beside = null, seats = 0, type = null }) {
    const { w, game, cb } = this,
      { setup } = game,
      [any] = w.players;
    if (game.over || game.tacticalVictory.winner || w.players.some(p => p.id >= 0 && key(p.factionName) === key(faction))) return false;
    // (a page finds players and teams by their place in the set-up)
    if (w.players.length !== setup.players.length || w.teams.length !== setup.teamFactions.length) return false;
    const mate = beside && w.players.find(p => p.id >= 0 && key(p.factionName) === key(beside)),
      team = mate?.team || w.addTeam(new any.team.constructor(w.teams.length, faction)),
      index = w.teams.indexOf(team),
      difficulty = setup.players.find(p => !p.human)?.difficulty || 'medium',
      add = human => {
        const id = w.players.length,
          color = human ? new any.color.constructor(SEAT_COLOR) : null,
          p = new any.constructor(id, team, { human, credits: setup.credits, popCap: setup.popCap, difficulty, faction, color });
        if (type) p.aiPlayerType = type;
        if (cb.tech?.[p.factionName] !== undefined) p.campaignTech = cb.tech[p.factionName];
        setup.players.push({
          human,
          team: index,
          auto: true,
          faction,
          difficulty,
          ...(human ? { peers: [] } : {}),
          ...(type ? { [human ? 'warAIType' : 'aiPlayerType']: type } : {})
        });
        this.adjust(p);
        return w.addPlayer(p);
      };
    if (!mate) {
      setup.teamFactions.push(faction);
      for (const c of [cb, this.net.plain.campaign]) (c.warSides ||= []).push({ team: index, faction, factions: [faction], units: [] });
      this.ai.multi = true;
    }
    for (const c of [cb, this.net.plain.campaign]) c.warFactions = [...(c.warFactions || c.sides), faction];
    const first = w.players.length;
    for (let i = 0; i <= seats; i++) add(i > 0);
    const mine = w.players.slice(first);
    if (seats) (cb.warControls ||= []).push({ team: index, faction, seats: {}, ai: first, spare: mine.slice(1).map(p => p.id) });
    const area = lateEntryArea(w, team, faction),
      at = area && { x: area.x, y: area.y, heading: area.heading };
    for (const p of mine) p.spawn = at;
    if (!mate) {
      team.spawnPoints = [at];
      const foe = w.warEntryAreas.find(a => a.defender) || at;
      game.campaignBook.anchors[index] = { ...at, toward: { x: foe.x, y: foe.y } };
      this.upgrades(mine[0]);
    }
    game.spaceShooter?.director?.joined?.(team, mine);
    this.brain(mine[0]);
    this.log(`${faction} has come to the battle${mate ? ', beside ' + beside : ''}`);
    return true;
  }

  /** Ships of a computer's that came since, for its own part of the battle. False when it has none here, or has withdrawn. */
  reinforce(faction, units) {
    const { w, db, game, cb } = this,
      seats = new Set((cb.warControls || []).flatMap(c => [...Object.values(c.seats), ...c.spare]));
    if (game.over || game.tacticalVictory.winner) return false;
    for (const side of sidesOf(cb)) {
      const p = w.players.find(
        x => x.id >= 0 && !x.human && !seats.has(x.id) && x.team === w.teams[side.team] && key(x.factionName) === key(faction)
      );
      if (!p || p.warWithdrawn || w.warWaves?.held.has(p.team)) continue;
      // (a ship says whose it is unless it is its side's first faction's: multiside.js)
      const tag = key(w.teams[side.team].factionName) === key(faction) ? {} : { faction },
        came = units.map(u => ({ ...u, ...tag, type: db.type(u.type) })).filter(u => u.type);
      if (!came.length) return false;
      this.await(p, side, came);
      this.log(`${came.length} more of ${faction} have come`);
      return true;
    }
    return false;
  }

  /** The commander leaves the battle. Their fleet goes when the rules let it: not under a gravity well, nor in the first moments. */
  leave(id) {
    const s = seatIn(this.cb, id);
    if (!s || this.leaving.has(id) || !this.has(id)) return false;
    const p = this.w.players[s.pid];
    this.leaving.set(id, { pid: s.pid, W: null, pool: p.aiPool || [] });
    p.aiPool = []; // what waits outside stays there
    for (const peer of this.config(id).peers || []) this.net.free(peer);
    this.step(true);
    return true;
  }
  /** Decision 363: commanders hear that a gravity well holds them, by which ship, and that they are free again. */
  wells() {
    const { w } = this,
      seats = (this.cb.warControls || []).flatMap(c => Object.keys(c.seats).filter(id => this.has(id)));
    this.heldBy ||= new Map();
    watchWells(w, this.heldBy, new Set(seats.map(id => this.player(id)?.team).filter(Boolean)), (team, by) => {
      const t = by
        ? trappedText(`${this.db.t(by.type.str('Text_ID')) || by.type.name} #${by.id}`)
        : 'The gravity well is gone: you can jump out again';
      for (const id of seats)
        if (this.player(id)?.team === team) for (const peer of this.config(id).peers || []) this.session.send(peer, { k: 'ss-why', t });
    });
  }
  /** Decision 391: each commander's page hears how their fleet's way out stands, when it changes, and again now and then for who came since. */
  tellLeaving() {
    const { w } = this,
      after = this.db.constants.num('Space_Retreat_Allowed_Countdown_Seconds', 30);
    this.saidLeaving ||= new Map(); // peer -> { text, at }
    for (const c of this.cb.warControls || [])
      for (const id of Object.keys(c.seats)) {
        const player = this.player(id),
          peers = this.config(id)?.peers || [];
        if (!player || !peers.length) continue;
        const L = this.leaving.get(id),
          // (with nothing here, as after a scout is lost, no gravity well holds anybody)
          here = !!L || [...w.units, ...(w.squads || [])].some(e => e.player === player && !e.dead),
          state = this.has(id) && here ? leaveState({ w, player, L, after, pace: L?.W ? retreatPace(w, player, L.W.list) : 1 }) : null,
          text = JSON.stringify(state);
        for (const peer of peers) {
          const said = this.saidLeaving.get(peer);
          if (said ? said.text === text && (!state || w.time < said.at + AGAIN) : !state) continue;
          this.saidLeaving.set(peer, { text, at: w.time });
          this.session.send(peer, { k: 'war-leave', state });
        }
      }
  }
  /** Decision 394: a commander whose fleet waits for the scout's news hears how long it still does, and what became of the scout. */
  tellScouts() {
    const { w } = this;
    this.saidScout ||= new Map(); // peer -> { text, at }
    for (const c of this.cb.warControls || [])
      for (const pid of Object.values(c.seats)) {
        const p = w.players[pid];
        for (const peer of this.game.setup.players[pid].peers || []) {
          if (this.net.peers.has(peer)) scoutSeen(w, p);
          const state = p.warLeft ? null : scoutState(w, p),
            text = state && state.s + state.ships + (p.warHold.seen ? '+' : ''),
            said = this.saidScout.get(peer);
          if (said ? said.text === text && (!state || w.time < said.at + AGAIN) : !state) continue;
          this.saidScout.set(peer, { text, at: w.time });
          this.session.send(peer, { k: 'war-scout', state });
        }
      }
  }
  /** Whether a commander has ships in the battle, or lost some in it (else they only watch). */
  has(id) {
    return sidesOf(this.cb).some(s => s.units.some(u => u.control === id));
  }
  /**
   * A page asks to leave, or with `stay` to stay after all. Returns what to tell it, or '' when there is nothing to say. Asking twice is
   * no change of mind (decision 446): with a gravity well in the way players asked again, and had called their retreat off unawares.
   */
  retreat(peer, stay = false) {
    const id = this.idOf(peer);
    if (!id) return '';
    if (!this.has(id)) return 'You have no ships in this battle.';
    if (stay) return this.stay(id) ? 'Your fleet stays.' : this.leaving.has(id) ? 'Too late to stay: your fleet is jumping out.' : '';
    if (!this.leaving.has(id)) this.leave(id);
    const L = this.leaving.get(id),
      player = this.player(id);
    if (!L) return '';
    const { w } = this,
      after = this.db.constants.num('Space_Retreat_Allowed_Countdown_Seconds', 30),
      { s, left, by } = leaveState({ w, player, L, after, pace: L.W ? retreatPace(w, player, L.W.list) : 1 });
    if (s === 'held')
      return `Your fleet jumps out as soon as no gravity well holds it. Now ${by.length === 1 ? 'one does' : `${by.length} do`}.`;
    if (s === 'go') return `Your fleet jumps in ${left} s. Until then its ships hold fire and can be hit.`;
    return s === 'out'
      ? 'Your fleet is jumping out.'
      : left > 0
        ? `Your fleet may retreat in ${left} s, and then does.`
        : 'Your fleet jumps out as soon as it can.';
  }
  /** The peers of everyone who plays in the battle, not of who only watches. */
  playing() {
    return (this.cb.warControls || []).flatMap(c => Object.keys(c.seats).flatMap(id => this.config(id)?.peers || []));
  }
  idOf(peer) {
    for (const c of this.cb.warControls)
      for (const [id, pid] of Object.entries(c.seats)) if (this.game.setup.players[pid].peers?.includes(peer)) return id;
    return null;
  }

  /** What each commander still in the battle takes from it, for the galaxy. */
  result(winner) {
    const { w } = this,
      took = officersTake(w, w.teams.indexOf(winner)),
      seats = {};
    for (const c of this.cb.warControls)
      for (const id of Object.keys(c.seats))
        if (sidesOf(this.cb).some(s => s.units.some(u => u.control === id)))
          // (somebody whose flagship was lost before has no officer in it, but fought)
          seats[id] = took.get(id) || { damage: 1, won: w.teams.indexOf(winner) === c.team, survived: false };
        // (their part is told already, but not that it was won: war/seatbattles.mjs over)
        else if (this.wipedOut.has(id)) seats[id] = { fell: true, won: w.teams.indexOf(winner) === c.team };
    return { warSeats: seats };
  }

  /** Whether a commander's fleet is on its way out. */
  isLeaving(id) {
    return this.leaving.has(id);
  }
  /** They came back before the jump began: the fleet stays. */
  stay(id) {
    const L = this.leaving.get(id);
    if (!L || L.W) return false;
    this.leaving.delete(id);
    const p = this.w.players[L.pid];
    p.aiPool = L.pool;
    return true;
  }

  /** Decision 426: a side that is beaten sends nobody in any more: what waits goes back to the galaxy, and stays in orbit there. */
  waves() {
    const { w, cb } = this;
    for (const team of beatenSides(w)) {
      const side = sidesOf(cb).find(s => w.teams[s.team] === team),
        factions = [...new Set(team.players.filter(p => p.id >= 0).map(p => String(p.factionName)))];
      if (!side) continue;
      const nids = sendBack(w, this.game.campaignBook, side, team);
      this.held({ factions, nids });
      this.log(`${factions.join(', ')} beaten here: ${nids.length} stay in orbit`);
      for (const peer of [...this.watchers, ...this.game.setup.players.flatMap(p => p.peers || [])])
        this.session.send(peer, { k: 'war-held', faction: factions[0] });
    }
  }
  /** Decision 429: a player has come to fight for a side that was beaten: its help comes in again. */
  reopen(index) {
    const { w } = this,
      team = w.teams[index],
      W = w.warWaves;
    if (!W?.held.delete(team)) return;
    W.since.delete(team);
    W.fought.delete(team);
    const factions = [...new Set(team.players.filter(p => p.id >= 0).map(p => String(p.factionName)))];
    for (const f of factions) w.warOrbit?.delete(key(f));
    this.held({ factions, nids: [], open: true });
  }
  /** The galaxy's word: how many ships of a faction wait in orbit for the next battle. */
  orbit(faction, n) {
    (this.w.warOrbit ||= new Map()).set(key(faction), n);
  }

  /** Decision 360: tells the galaxy which of the ships that came are lost by now, by their ids there, whenever that changes. */
  count() {
    if (this.w.time < this.countAt) return;
    this.countAt = this.w.time + COUNT;
    const alive = new Set(battleResult(this.w, this.game.campaignBook, this.cb, this.cb.attacker.team).alive),
      lost = sidesOf(this.cb).flatMap(s => s.units.filter(u => u.nid !== undefined && !alive.has(u.gid)).map(u => u.nid));
    if (this.lost !== lost.join()) {
      this.lost = lost.join();
      this.fallen(lost);
    }
    this.wiped(alive);
  }
  /**
   * Decision 429: a commander whose whole fleet is lost hears it now, not when the battle is over, and can have a new one. They keep
   * their window, and may bring that one in. `alive`: whose ships are not lost yet, by battleResult.
   */
  wiped(alive) {
    const { w } = this;
    for (const c of this.cb.warControls || [])
      for (const [id, pid] of Object.entries(c.seats)) {
        const p = w.players[pid],
          mine = sidesOf(this.cb).flatMap(s => s.units.filter(u => u.control === id));
        if (!mine.length || this.leaving.has(id) || mine.some(u => alive.has(u.gid))) continue;
        if (p.reinforcements.length || p.aiPool?.length || p.warHold) continue;
        // (squadrons without a ship of their own fight on for a while)
        if ([...w.units, ...(w.squads || [])].some(e => e.player === p && !e.dead)) continue;
        this.out(id, p, true);
        this.wipedOut.add(id);
      }
  }

  step(now = false) {
    const { w, ai } = this;
    if (!now && w.time < this.at) return;
    this.at = w.time + EVERY;
    this.tellPages();
    this.tellTally();
    this.tellScouts();
    this.tellRoster();
    if (this.game.over || this.game.tacticalVictory.winner) return;
    this.waves();
    this.count();
    this.wells();
    for (const [id, L] of [...this.leaving]) {
      const p = w.players[L.pid];
      if (!L.W) {
        const mine = [...w.units, ...(w.squads || [])].filter(e => e.player === p && !e.dead);
        if (mine.length) {
          if (mine.some(e => e.hyper) || !ai.mayWithdraw([p])) continue;
          ai.setAuto(p, false);
          ai.withdraw([p]);
          L.W = ai.withdrawals.at(-1);
          continue;
        }
      } else if (!L.W.done) continue;
      this.leaving.delete(id);
      this.out(id, p);
    }
    this.tellLeaving(); // (after the above: a jump that can begin at once is no wait)
    const ids = [...this.leaving.keys()];
    if (this.wentTo !== ids.join()) {
      this.wentTo = ids.join();
      this.going(ids);
    }
  }

  /**
   * Tells the pages who commands which ship, and each its own officer's abilities and what the kit does to how the ships fly (the
   * page flies the ship its player is in: public/js/game/war/seatofficer.js). Only what changed.
   */
  tellPages() {
    const { w, session } = this,
      list = officersOf(w)
        .filter(o => o.ship && !o.ship.dead)
        .map(o => ({
          e: o.ship.id,
          pid: o.pid,
          name: o.name,
          description: o.description,
          faction: o.faction,
          avatar: o.avatar,
          rank: o.rank
        }));
    const say = (peer, m, text = JSON.stringify(m)) => {
      if (this.told.get(peer) === text) return;
      this.told.set(peer, text);
      session.send(peer, m);
    };
    for (const peer of this.watchers) say(peer, { k: 'war-officers', list });
    for (const c of this.cb.warControls)
      for (const pid of Object.values(c.seats)) {
        const o = officersOf(w).find(x => x.pid === pid),
          m = {
            k: 'war-officers',
            list,
            mine: o && {
              pid,
              lost: !o.ship && o.gone,
              actives: o.actives.map(a => ({
                id: a.id,
                name: a.name,
                jump: a.jump,
                dur: a.dur,
                every: a.every,
                speed: a.speed,
                until: a.until,
                ready: a.ready
              })),
              speed: (o.fx?.speed || 1) * (1 + (o.skills?.speed || 0)),
              turn: o.fx?.turn || 1,
              helm: o.skills?.helm || 0,
              rate: o.skills?.rate || 0,
              ...(leadReach(o) && { reach: leadReach(o) }) // (drawn on this page only: abilityfx.js)
            }
          },
          text = JSON.stringify(m);
        for (const peer of this.game.setup.players[pid].peers || []) say(peer, m, text);
      }
  }

  /** Tells every page how the battle stands: ships here and still to come, structures (decision 375). Again to who came since. */
  tellTally() {
    const { w, db } = this;
    if (w.time < (this.tallyAt || 0)) return;
    this.tallyAt = w.time + COUNT;
    const rows = battleTally(w, t => db.t(t.str('Text_ID')) || t.name),
      text = JSON.stringify(rows),
      peers = [...this.watchers, ...this.game.setup.players.flatMap(p => p.peers || [])];
    if (this.tally !== text) this.tallied = new Map();
    this.tally = text;
    for (const peer of peers) {
      // (again once the page has the battle, as above)
      const ready = !!this.net.peers?.has(peer);
      if (this.tallied.get(peer) === ready) continue;
      this.tallied.set(peer, ready);
      this.session.send(peer, { k: 'war-tally', rows });
    }
    for (const peer of [...this.tallied.keys()]) if (!peers.includes(peer)) this.tallied.delete(peer); // (told anew if they come back)
  }

  /**
   * Tells each side's own players what their list of ships can't know from the battle itself (rosterlist.js): who the others are, whose
   * fleet waits, which ship is the flagship or the scout, who has lost how many. Only what changed; nobody hears of another side.
   */
  tellRoster() {
    const { w } = this;
    if (w.time - (this.rosterAt ?? -Infinity) < 0.5) return;
    this.rosterAt = w.time;
    this.saidRoster ||= new Map(); // peer -> what it was told last
    const sides = new Map();
    for (const c of this.cb.warControls || [])
      for (const pid of Object.values(c.seats)) {
        const p = w.players[pid],
          peers = this.game.setup.players[pid].peers || [];
        if (!p || !peers.length) continue;
        if (!sides.has(p.team))
          sides.set(
            p.team,
            JSON.stringify(
              marksOf(w, p.team, {
                lost: this.net.warLost,
                leaving: q => [...this.leaving.values()].some(L => L.pid === q.id),
                name: q => this.game.setup.players[w.players.indexOf(q)]?.name
              })
            )
          );
        const text = sides.get(p.team);
        for (const peer of peers) {
          // (again once the page has the battle: what came while it was loading may have been lost)
          const said = (this.net.peers?.has(peer) ? '+' : '') + text;
          if (this.saidRoster.get(peer) === said) continue;
          this.saidRoster.set(peer, said);
          this.session.send(peer, { k: 'war-roster', list: JSON.parse(text) });
        }
      }
  }

  /** A fleet is out: says which ships got away, which were lost and which are still in the battle, and forgets the first two. */
  out(id, p, fell = false) {
    const { w, cb } = this,
      book = this.game.campaignBook,
      { control } = seatIn(cb, id),
      side = sidesOf(cb).find(x => x.team === control.team),
      mine = side.units.filter(u => u.control === id),
      alive = new Set(battleResult(w, book, cb, control.team).alive),
      // (what came in from the reserve isn't tied to a ship of the galaxy: one of the same type stands for it)
      came = (book.called?.get(p.team.id) || []).filter(e => e.player === p && !e.dead && !e.retreated),
      here = u => {
        const e = book.entity.get(u.gid);
        if (e) return !e.dead && !e.retreated;
        const i = came.findIndex(x => key(x.type?.name) === key(u.type?.name || u.type));
        if (i < 0) return false;
        book.entity.set(u.gid, came.splice(i, 1)[0]);
        return true;
      },
      fighting = [...w.units, ...(w.squads || [])].some(e => e.player === p && !e.dead),
      took = officerLeaves(w, id),
      damage = new Map(w.battleRules?.lastingDamage ? keptShips(w, book).map(([gid, d]) => [gid, d]) : []),
      out = {
        id,
        fell,
        gone: [],
        lost: [],
        stay: [],
        took,
        kept: mine.filter(u => damage.has(u.gid)).map(u => [u.nid, damage.get(u.gid)])
      };
    for (const u of mine) out[!alive.has(u.gid) ? 'lost' : fighting && here(u) ? 'stay' : 'gone'].push(u.nid);
    const kept = new Set(out.stay);
    side.units = side.units.filter(u => u.control !== id || kept.has(u.nid));
    for (const u of mine) if (!kept.has(u.nid)) book.entity.delete(u.gid);
    book.waiting = book.waiting.filter(u => u.pid !== p.id);
    p.reinforcements = [];
    p.warHold = null;
    const called = book.called?.get(p.team.id);
    if (called)
      book.called.set(
        p.team.id,
        called.filter(e => e.player !== p)
      );
    if (fighting) {
      // what couldn't jump is the computer's now, and counts against its cap (battlecontrol.js leftToComputer)
      p.human = false;
      p.warLeft = true;
      p.warWithdrawn = false;
    }
    this.log(`commander ${id} is out: ${out.gone.length} away, ${out.lost.length} lost, ${out.stay.length} left behind`);
    this.tell(out);
  }
}
