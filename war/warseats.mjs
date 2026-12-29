// Galactic War fork (GPL-3.0-or-later): the players of a hosted war (DESIGN.md §6 decision 294, docs/galactic-war/LAUNCHER.md).
//
// The galaxy runs here, whoever is connected. Each player has a seat in it: a Commander (public/js/game/war/commander.js) with
// their own fleet, credits and build lanes, kept in the war's save. A page sends orders and gets the galaxy streamed back
// (public/js/game/war/seatwire.js); it never runs the war itself.
//
// A seat belongs to the token the player's browser made: whoever comes back with it has the same commander. Nobody else is ever
// shown it, only the seat's id made from it. A player who leaves keeps their fleet in the war where it is.
//
// An order is checked here against the player's own commander, by the same rules as the browser's own war. Anything not named in
// seatwire.js ORDERS is dropped: no speed, no pause, no cheats, no fleets but their own.
import { whoFought } from '../public/js/game/war/multiside.js';
import { createHash } from 'node:crypto';
import { db } from '../public/js/gamedata.js';
import { snapshotGalaxy, stampIds } from '../public/js/game/galaxy.js';
import { sharedChanges } from '../public/js/game/campaignreplica.js';
import { CampaignPublisher } from '../public/js/game/campaignstream.js';
import { stepVisibility } from '../public/js/game/galacticfog.js';
import { Commander, FLAGSHIPS, newCommanderState } from '../public/js/game/war/commander.js';
import { useOfficerPower, fleetToCall, joinWay } from '../public/js/game/war/officergalaxy.js';
import { stake, payOut } from '../public/js/game/war/pazaak.js';
import { WAR_NOTICES } from '../public/js/game/war/notices.js';
import { isAvatarRef, isPicture } from '../public/js/game/war/avatar.js';
import { rankOf } from '../public/js/game/war/commanderkit.js';
import { warLogged } from '../public/js/game/war/omens.js';
import { SeatBattles } from './seatbattles.mjs';
import { CHANNELS, HOST_NAME, ORDERS, packArgs, packFleets, warView } from '../public/js/game/war/seatwire.js';

const key = x => String(x || '').toUpperCase();
const TOKEN = /^[A-Za-z0-9_-]{16,64}$/;
/** How often each page gets the galaxy, in milliseconds; it moves the fleets itself in between. An order's answer goes at once. */
const EVERY = 500,
  FOG_EVERY = 1, // galactic seconds
  ORDERS_A_SECOND = 20,
  FACE_EVERY = 3000, // milliseconds between two portraits from one player
  EVENTS_KEPT = 200,
  LOGINS_A_MINUTE = 20, // tries at the password from one address (the relay's tag)
  LOGINS_OF_ALL = 300;

export const seatId = token => createHash('sha256').update(token).digest('hex').slice(0, 12);

const BUSY = 'Too many passwords were tried. Wait a minute.';

export class WarSeats {
  /**
   * `war`: bootWar's. `session`: the host's end of the players' connections (battlerelay.mjs BattleSession).
   * `access`: { lock, build, mod, slots }: the password's keeper (roompassword.js protectRoom) or null, the marks a page must have
   * (version.mjs), and how many may play at once. Those who come over the relay must meet them; the host's own computer needs no password.
   */
  constructor(war, session, { every = EVERY, access = {}, battles = {} } = {}) {
    this.access = access;
    this.logins = { minute: 0, all: 0, by: new Map(), open: new Set() };
    this.war = war;
    this.game = war.game;
    this.g = war.galaxy;
    this.session = session;
    this.every = every;
    this.faces = new Map(); // commander id -> { ref, url, at }: the uploaded portraits (decision 351)
    this.peers = new Map(); // peer -> { id, from, orders, second }
    this.publisher = new CampaignPublisher((peer, m) => session.send(peer, m));
    this.events = [];
    this.sequence = 0;
    this.next = 0;
    this.fogAt = -Infinity;
    this.stats = { publishMs: 0, orders: 0, refused: 0 };
    session.on('message', (peer, m) => this.receive(peer, m));
    session.on('leave', peer => this.left(peer));
    this.listen();
    this.fog();
    this.g.warHere = this.online(); // whose players are connected (public/js/game/war/coop.js)
    this.battles = war.running ? new SeatBattles(this, battles, battles) : null; // the ones they fight themselves
  }

  // ---- the war's news ------------------------------------------------------------------------------------------------

  /** News for one seat, or for everyone. */
  event(kind, args, to = null) {
    this.events.push({ id: ++this.sequence, to, kind, args });
    if (this.events.length > EVENTS_KEPT) this.events.shift();
  }

  listen() {
    const { game, g } = this;
    for (const name of WAR_NOTICES)
      game[name] = (...args) => {
        warLogged(g.warLog, name, args);
        // a Dark Reaper's drain is told to the player it drains
        const to = name === 'warReaper' && args[0] === 'drain' ? args.pop()?.id : null;
        // an alarm goes to the players of the side it is for (decision 347), and to who watches
        // (and word of an enemy player at a battle to the sides that fight there)
        const sides =
            name === 'warAlarm'
              ? [key(args[2]?.faction)]
              : ['warGift', 'warMission', 'warForgeFound'].includes(name)
                ? [key(args[1].faction)]
                : name === 'warFoe'
                  ? args[1].against.map(key)
                  : null,
          whom = sides ? [...game.seats.values()].filter(c => sides.includes(key(c.faction))).map(c => c.state.id) : to;
        if (to !== undefined) this.event('notice', [name, ...packArgs(g, args)], whom);
      };
    for (const c of game.seats.values()) this.watch(c);
    // a battle nobody could fight here yet: the players in it hear how it went
    const zones = game.warZones,
      resolve = zones?.resolveNow;
    if (resolve)
      zones.resolveNow = (p, ...sides) => {
        const there = [...game.seats.values()].map(c => ({ c, had: this.shipsAt(c, p) })).filter(s => s.had.size),
          out = resolve(p, ...sides);
        for (const { c, had } of there) {
          const left = this.shipsAt(c, null);
          this.event('fought', [p, had.size, [...had].filter(n => left.has(n)).length, whoFought(out)], c.state.id);
        }
        return out;
      };
  }
  /** Whether an upload's name is another player's: nobody may send a picture in their place. */
  taken(id, ref) {
    return /^local:/.test(ref || '') && Object.values(this.g.warSeats).some(s => s.id !== id && s.avatar === ref);
  }
  /** A player's own picture: kept while the host runs, and passed on to everyone else here. */
  face(id, ref, o) {
    const had = this.faces.get(id),
      now = performance.now();
    if (!ref || o.ref !== ref || !isPicture(o.url)) return false;
    if (had?.ref === ref && had.url === o.url) return true;
    if (had && now - had.at < FACE_EVERY) return false;
    this.faces.set(id, { ref, url: o.url, at: now });
    for (const [peer, P] of this.peers) if (P.id !== id) this.session.send(peer, { k: 'war-face', id, ref, url: o.url });
    return true;
  }
  /** The ids of a commander's living ships, at planet p or anywhere. */
  shipsAt(c, p) {
    const out = new Set();
    for (const f of c.fleets())
      if (p === null || (!f.leg && f.planet === p)) for (const u of f.units) if (c.owns(u) && !u.dead) out.add(u.nid);
    return out;
  }
  watch(c) {
    c.completed = (record, q) => {
      Commander.prototype.completed.call(c, record, q);
      if (!q?.type) return;
      // where it stands, when that isn't with the fleet, and whether it can come by itself (decision 445)
      const f = record && this.g.fleets.find(x => x.units.includes(record)),
        fleet = c.fleet(),
        apart = f && !f.leg && f !== fleet,
        comes = !fleet ? 'alone' : fleet.leg ? 'later' : !!joinWay(c, f?.planet, [record]);
      this.event('built', [q.type.name, ...(apart ? [f.planet, comes] : [])], c.state.id);
    };
  }

  // ---- joining and leaving -------------------------------------------------------------------------------------------

  receive(peer, m) {
    if (!m || typeof m !== 'object') return;
    if (m.k === 'hello') return this.hello(peer, m);
    const P = this.peers.get(peer);
    if (!P) return;
    if (m.k === 'campaignAck' || m.k === 'campaignRefresh') return this.publisher.receive(peer, m, performance.now());
    if (m.k === 'battle') return this.battles?.receive(peer, P.id, m);
    if (m.k === 'war-order') this.take(peer, P, m.o);
  }

  hello(peer, m) {
    if (this.peers.has(peer)) return;
    if (m.war !== 1 || !TOKEN.test(m.token || '')) {
      return this.refuse(peer, 'This is a galactic war: open its own link.');
    }
    // who only watches sees the whole map, both sides of it: on the host's own computer alone (decision 336)
    const watch = m.watch === true;
    if (watch && this.session.peers?.get(peer)?.ws?.remote) return this.refuse(peer, 'Only the host can watch this war.');
    const id = (watch ? 'watch-' : '') + seatId(m.token),
      why = this.barred(peer, m, id);
    if (why === null) return; // (the password is being asked for)
    if (why) return this.refuse(peer, why, why === BUSY);
    // the same player in a new window: the old one goes
    for (const [other, P] of this.peers)
      if (P.id === id) {
        this.left(other);
        this.session.send(other, { k: 'refuse', why: 'You joined this war from another window.' });
        setTimeout(() => this.session.kick(other), 300);
      }
    this.session.admit(peer);
    const seat = this.g.warSeats[id];
    this.session.send(peer, {
      k: 'war-welcome',
      id,
      setup: this.war.setup,
      faction: seat?.faction || null,
      holdings: this.g.planets.map(p => p.warHoldings || 0),
      fog: this.g.warFog
    });
    for (const [of, f] of this.faces) this.session.send(peer, { k: 'war-face', id: of, ref: f.ref, url: f.url });
    this.publisher.connect(peer);
    // (what the host's own watching page calls itself, in the chat and in battles: seatlink.js &name)
    const name = watch
      ? String(m.name ?? '')
          .replace(/[\u0000-\u001f\u007f<>]/g, ' ')
          .trim()
          .slice(0, 32)
      : '';
    this.peers.set(peer, { id, watch, name, from: this.sequence, second: 0, orders: 0 });
    this.g.warHere = this.online();
    this.next = 0;
  }

  /** `again`: the page may try again by itself after a while. */
  refuse(peer, why, again = false) {
    this.session.send(peer, { k: 'refuse', why, again });
    setTimeout(() => this.session.kick(peer), 300);
  }

  /** Why someone may not come in; '' when they may, null while their password is being checked. */
  barred(peer, m, id) {
    const { lock, build, mod, slots } = this.access,
      ws = this.session.peers?.get(peer)?.ws,
      remote = !!ws?.remote;
    for (const [mine, theirs, what] of [
      [build, m.build, 'version of Galactic Campaigns'],
      [mod, m.mod, 'version of the Remake mod']
    ])
      if (mine && (remote || theirs) && theirs !== mine) return `The host has another ${what} than you.`;
    if (remote && lock) {
      const L = this.logins,
        minute = Math.floor(Date.now() / 60000);
      if (L.minute !== minute) {
        Object.assign(L, { minute, all: 0 });
        L.by.clear();
      }
      if (m.login !== undefined) {
        const n = (L.by.get(ws.tag) || 0) + 1;
        L.by.set(ws.tag, n);
        if (n > LOGINS_A_MINUTE || ++L.all > LOGINS_OF_ALL) return BUSY;
      } else if (m.proof === undefined || !L.open.has(peer)) {
        this.session.send(peer, { k: 'password', wrong: false });
        return null;
      }
      const { accepted, challenge } = lock.check(peer, m);
      if (challenge) {
        L.open.add(peer);
        this.session.send(peer, { k: 'challenge', response: challenge });
        return null;
      }
      L.open.delete(peer);
      if (!accepted) {
        this.session.send(peer, { k: 'password', wrong: true });
        return null;
      }
    }
    if (remote && slots && !this.online().has(id) && this.online().size >= slots) return 'The war is full.';
    return '';
  }
  online() {
    return new Set([...this.peers.values()].filter(P => !P.watch).map(P => P.id));
  }

  /** The connection of a commander who is here. */
  peerOf(id) {
    for (const [peer, P] of this.peers) if (P.id === id) return peer;
    return undefined;
  }

  left(peer) {
    if (this.peers.has(peer)) this.battles?.lost(peer, this.peers.get(peer).id);
    this.access.lock?.forget(peer);
    this.logins.open.delete(peer);
    this.publisher.connections.delete(peer);
    this.peers.delete(peer);
    this.g.warHere = this.online();
  }

  // ---- orders ----------------------------------------------------------------------------------------------------------

  take(peer, P, o) {
    const second = Math.floor(performance.now() / 1000);
    if (P.second !== second) [P.second, P.orders] = [second, 0];
    if (++P.orders > ORDERS_A_SECOND || !o || typeof o !== 'object' || !ORDERS.includes(o.c)) return;
    this.stats.orders++;
    let done = false;
    try {
      done = !!(!P.watch
        ? this.order(P.id, o, peer)
        : o.c === 'say'
          ? this.say(P.id, o, true, P.name)
          : this.battles?.watch(peer, P.id, o));
    } catch (e) {
      console.error('order failed:', o.c, e);
    }
    if (!done) {
      this.stats.refused++;
      this.event('refused', [o.c], P.id);
    }
    this.next = 0;
  }

  /** Runs a player's order. True when it was carried out. */
  order(id, o, peer) {
    const { g, game } = this,
      c = game.seats.get(id);
    if (o.c === 'say') return this.say(id, o);
    if (o.c === 'place') return this.place(id, c, o);
    if (!c) return false;
    const s = c.state,
      planet = Number.isInteger(o.p) ? g.planets[o.p] : null,
      type = typeof o.type === 'string' ? db.type(o.type) : null;
    switch (o.c) {
      case 'fight':
      case 'warp':
      case 'leave':
        return !!this.battles?.order(c, o, peer);
      case 'move':
        return this.move(c, o);
      case 'build':
        return !!planet && !!type && c.options(planet, 'space').includes(type) && c.queue(planet, type);
      case 'cancel':
        return (
          !!planet &&
          c.cancel(
            planet,
            (planet.production?.space || []).find(q => c.ordered(q) && q.orderId === o.id)
          )
        );
      case 'rush':
        return (
          !!planet &&
          Number.isInteger(o.id) &&
          c.rush(
            planet,
            (planet.production?.space || []).find(q => c.ordered(q) && q.orderId === o.id)
          )
        );
      case 'overflow':
        return c.setOverflow(o.n);
      case 'swap':
        return !!type && !this.battles?.committed(c.fleet()) && c.swap(type);
      case 'sell':
        return (
          Number.isInteger(o.n) &&
          !!c.sell(
            c
              .fleets()
              .flatMap(f => f.units)
              .find(u => u.nid === o.n)
          )
        );
      case 'scout':
        if (o.n === null) return c.setScout(null);
        return (
          Number.isInteger(o.n) &&
          c.setScout(
            c
              .fleets()
              .flatMap(f => f.units)
              .find(u => u.nid === o.n) || { dead: true }
          )
        );
      case 'refit':
        return own(o.id) && c.refit(o.id);
      case 'fit':
        return Number.isInteger(o.slot) && own(o.id) && c.fitModule(o.id, o.slot);
      case 'unfit':
        return Number.isInteger(o.slot) && c.removeModule(o.slot);
      case 'perk':
        return own(o.id) && c.pickPerk(o.id);
      case 'skill':
        return own(o.tree) && Number.isInteger(o.option) && c.pickSkill(o.tree, o.option);
      case 'respec':
        return c.respec();
      case 'name':
        return typeof o.text === 'string' && c.setName(o.text);
      case 'story':
        if (typeof o.text === 'string') c.setDescription(o.text);
        return typeof o.text === 'string';
      case 'avatar': // only the name the player's own browser keeps the picture under
        if (this.taken(id, o.ref)) return false;
        s.avatar = isAvatarRef(o.ref) ? o.ref : null;
        return true;
      case 'face': // the picture itself, small, for the other players (decision 351)
        return this.face(id, s.avatar, o);
      case 'power':
        return own(o.id) && useOfficerPower(c, o.id, o.target ?? null);
      case 'stake':
        if (!Number.isInteger(o.n) || !stake(s, o.n, g.time)) return false;
        s.bet = o.n;
        return true;
      case 'donate':
        return typeof o.kind === 'string' && !c.donate(o.kind, o.n, o.to ?? null).why;
      case 'paid':
        if (!s.bet) return false;
        payOut(s, s.bet, g.time);
        s.bet = 0;
        return true;
    }
    return false;
  }

  /** A new commander, or a flagship to replace a lost fleet's. */
  place(id, c, o) {
    const { g, game } = this;
    if (c?.state.flagship) return false;
    if (!c) {
      const faction = g.players.find(p => key(p.faction) === key(o.faction))?.faction;
      if (!faction || !Object.hasOwn(FLAGSHIPS, key(faction))) return false;
      c = new Commander(game, { ...newCommanderState(faction), id });
      if (typeof o.name === 'string') c.setName(o.name);
      if (typeof o.story === 'string') c.setDescription(o.story);
      if (isAvatarRef(o.avatar) && !this.taken(id, o.avatar)) c.state.avatar = o.avatar;
    }
    const type = c.flagshipOptions().find(t => t.name === o.type);
    if (!type || !c.place(type)) return false; // (a seat is only taken once its fleet stands)
    if (!game.seats.has(id)) {
      g.warSeats[id] = c.state;
      game.seats.set(id, c);
      this.watch(c);
      this.event('came', [c.name, c.faction]);
    }
    return true;
  }

  move(c, o) {
    const { g, game } = this,
      f = c.fleet(),
      list = x => (Array.isArray(x) && x.length <= g.planets.length && x.every(i => Number.isInteger(i) && g.planets[i]) ? x : null),
      path = list(o.path),
      pass = list(o.pass);
    if (!f || !Array.isArray(o.f) || !g.planets[o.to] || !(path || pass)) return false;
    // their own fleets only: the ship that waits at a yard for the fleet is one too
    const fleet = c.fleets().find(x => x.nid === o.f[1]);
    if (!fleet || fleet.leg || this.battles?.committed(fleet)) return false; // (nobody moves out of a battle on the map)
    return game.asFaction(c.faction, () => game.moveFleet(fleet, o.to, Number.isInteger(o.slot) ? o.slot : null, path, pass));
  }

  /** A line of talk into one of the channels (decision 337). `host`: from who only watches, on the host's own computer, as `name` if they gave one. */
  say(id, o, host = false, name = '') {
    const c = this.game.seats.get(id),
      ch = o.to ?? 'global',
      C = own(ch) && CHANNELS[ch],
      line = String(o.text ?? '')
        .replace(/[\u0000-\u001f\u007f<>]/g, ' ')
        .trim()
        .slice(0, 200),
      side = !C?.side ? null : host ? own(o.side) && o.side in FLAGSHIPS && o.side : key(c?.faction),
      here = this.battles?.openTo(id) || null;
    if (!C || !line || (!host && !c) || side === false) return false;
    if (C.at === 'battle' ? !here : C.at === 'map' && here && !host) return false;
    const hears = s =>
      (!side || key(s.faction) === side) && (!C.at || (this.battles?.openTo(s.id) || null) === (C.at === 'battle' ? here : null));
    this.event(
      'said',
      [
        host ? (name ? `${name} (host)` : HOST_NAME) : c.name,
        line,
        plain({
          ch,
          by: host ? undefined : id,
          side: side || undefined,
          p: C.at === 'battle' ? here.p : undefined,
          host: host || undefined
        })
      ],
      ch === 'global'
        ? null
        : Object.values(this.g.warSeats)
            .filter(hears)
            .map(s => s.id)
    );
    return true;
  }

  // ---- the stream ------------------------------------------------------------------------------------------------------

  /** What each playable side has seen of the galaxy, which a page starts from (it keeps its own from then on). */
  fog() {
    const { g } = this;
    if (g.time - this.fogAt < FOG_EVERY) return;
    const frames = Number.isFinite(this.fogAt) ? (g.time - this.fogAt) * 30 : 0,
      kept = g.visibility;
    this.fogAt = g.time;
    try {
      for (const side of Object.keys(FLAGSHIPS)) {
        const name = g.players.find(p => key(p.faction) === side)?.faction;
        if (!name) continue;
        g.visibility = g.warFog[side] || { viewer: name, clock: 0, planets: [] };
        stepVisibility(g, name, frames);
        g.warFog[side] = g.visibility;
      }
    } finally {
      g.visibility = kept;
    }
  }

  /** After the galaxy's steps: the players get what changed. */
  publish(now = performance.now()) {
    this.fog();
    this.battles?.tick(now);
    if (now < this.next) return;
    this.next = now + this.every;
    const ready = [...this.peers].filter(([peer]) => this.publisher.ready(peer, now));
    if (!ready.length) return;
    const { g, game } = this;
    stampIds(g);
    const { visibility, humans, ...galaxy } = snapshotGalaxy(g, { projection: true });
    const fallen = this.battles?.fallen();
    if (fallen?.size)
      galaxy.fleets = galaxy.fleets
        .map(f => (f.units.some(u => fallen.has(u[3].nid)) ? { ...f, units: f.units.filter(u => !fallen.has(u[3].nid)) } : f))
        .filter(f => f.units.length);
    galaxy.fleets = packFleets(galaxy.fleets);
    const online = this.online(),
      players = Object.values(g.warSeats).map(s => ({
        id: s.id,
        name: s.name || '',
        faction: s.faction,
        nids: s.nids,
        flagship: s.flagshipNid,
        rank: rankOf(s),
        online: online.has(s.id),
        avatar: s.avatar || null,
        leaving: this.battles?.retreatFrom(s.id) ?? null
      })),
      common = plain({ galaxy, war: { ...warView(game), players } }),
      difference = sharedChanges(),
      megas = {};
    for (const [peer, P] of ready) {
      const c = game.seats.get(P.id),
        personal = plain({
          seat: c?.state || null,
          battle: (P.watch ? this.battles?.watchable() : c && this.battles?.view(c, now)) || null,
          canCall: !!c && !!c.skillFx().callFleet && !!fleetToCall(c),
          megas: c ? (megas[c.faction] ||= c.megaCensus()) : null, // (its own side's only)
          gifts: c?.gifts() || null, // (its own side's only)
          hired: c?.hiredFleets() || 0, // (likewise)
          missions: c?.missions() || null,
          chain: (c && game.ai.chains?.[key(c.faction)]) || null, // (likewise: what its goals are, and what it found)
          events: this.events.filter(
            e =>
              e.id > P.from &&
              (e.to === null || e.to === P.id || (Array.isArray(e.to) && (P.watch || e.to.includes(P.id)))) &&
              e.id > (this.publisher.connections.get(peer).delivered || 0)
          )
        });
      this.publisher
        .publish(peer, { common, personal, through: this.sequence }, now, difference)
        .catch(e => console.error('stream:', e.message));
    }
    this.stats.publishMs = this.stats.publishMs * 0.9 + (performance.now() - now) * 0.1;
  }
}

const plain = x => JSON.parse(JSON.stringify(x));
/** A name to look up in one of our tables: never one every object has. */
const own = x => typeof x === 'string' && !(x in Object.prototype);
