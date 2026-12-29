// Galactic War fork (GPL-3.0-or-later): a hosted war played in text, for playtests by agents (or anyone at a command line).
//
//   node tools/war-playtest/table.mjs --mod <Remake folder> [--port 8460] [--seats 6] [--seed 1] [--minutes 15] [--log <file>] [--save <file>] [--restore <file>]
//   node tools/war-playtest/say.mjs <port> <seat> <command...>
// and to look on, with the game's own server running (npm start), the page the table names when it is ready (&name=<yours> to be called that).
//
// It runs a war at the usual speed, and each seat is a player of it: their orders go through war/warseats.mjs exactly as a page's do,
// and the battles they fight run in processes of their own. A seat is told what its own side can see, and no more. In a battle the
// orders are the Overlord view's (move, attack, guard, abilities, retreat); nobody flies a ship.
//
// It listens on this computer only. The log gets every command with its answer, and what must never happen in a war (see `check`).
import http from 'node:http';
import fs from 'node:fs';
import { bootWar } from '../../war/headless.mjs';
import { GIFTS } from '../../public/js/game/war/ai/gifts.js';
import { bonusWords, isEraMission, missionWords } from '../../public/js/game/war/ai/missions.js';
import { WarSeats, seatId } from '../../war/warseats.mjs';
import { BattleSession, startRelay } from '../../war/battlerelay.mjs';
import { TacticalStream } from '../../public/js/game/tacticalstream.js';
import { UNIT, ABILITY } from '../../public/js/game/spacerecord.js';
import { tallyText } from '../../public/js/game/war/battletally.js';
import { leaveText } from '../../public/js/game/war/leaveline.js';
import { portraitsFor, stockRef } from '../../public/js/game/war/portraits.js';

const arg = (k, d = null) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : d);
const PORT = +arg('--port', 8460),
  SEATS = +arg('--seats', 6),
  mod = arg('--mod', process.env.SWR_MOD),
  logFile = arg('--log'),
  saveFile = arg('--save'), // the war, every few minutes: --restore goes on with it
  SAVE_EVERY = 240000,
  MINUTES = +arg('--minutes', 0), // of the war's time; after it the table only says so
  PACE = +arg('--pace', 0.6), // turns a minute each player should do with
  WAIT = 170, // seconds `wait` may take (an agent's shell gives up on a call after three minutes)
  MOST = 8; // commands in one turn
const t0 = Date.now();
const log = o => logFile && fs.appendFileSync(logFile, JSON.stringify({ at: Math.round((Date.now() - t0) / 1000), ...o }) + '\n');

const restore = arg('--restore') ? JSON.parse(fs.readFileSync(arg('--restore'), 'utf8')) : undefined;
const war = await bootWar({ mod, seed: +arg('--seed', 1), restore }),
  { game, galaxy: g, engine } = war,
  { db } = engine;
const { Commander, FLAGSHIPS, newCommanderState, typeLabel } = await import('../../public/js/game/war/commander.js'),
  { MODULES, PERKS, RANKS, rankOf, rankTitle, perksOwed, moduleCost, REFITS, REFIT_COSTS, refitGrade, refitCost, refitText } = await import(
    '../../public/js/game/war/commanderkit.js'
  ),
  { shapeText } = await import('../../public/js/game/war/repairs.js'),
  { TREES, MAX_TREES } = await import('../../public/js/game/war/skills.js'),
  { officerPowers } = await import('../../public/js/game/war/officergalaxy.js'),
  { WAR_NOTICES } = await import('../../public/js/game/war/notices.js'),
  PZ = await import('../../public/js/game/war/pazaak.js'),
  { CHANNELS, HOST_NAME, unpackArgs } = await import('../../public/js/game/war/seatwire.js'),
  { intelligence, unitVisible, visibleTransit, displayIncome } = await import('../../public/js/game/galacticfog.js'),
  { findPath } = await import('../../public/js/game/fleets.js'),
  { hostilePlace } = await import('../../public/js/game/airoute.js'),
  { bypassRoute } = await import('../../public/js/game/war/bypass.js'),
  { clock, wayText, wayTo } = await import('../../public/js/game/war/wayfinding.js'),
  { claimLeft } = await import('../../public/js/game/war/capture.js'),
  { foughtText } = await import('../../public/js/game/war/multiside.js'),
  { heardOf, lookOut, sorted, whereSeen } = await import('../../public/js/game/war/sightings.js'),
  { arrivalSeconds } = await import('../../public/js/game/war/officersight.js'),
  { fiscalCycleSeconds } = await import('../../public/js/game/galacticeconomy.js'),
  { ERAS } = await import('../../public/js/game/war/eras.js'),
  { WIN_SHARE, warStandings } = await import('../../public/js/game/war/warend.js'),
  { holdTime, goalHeld, mayMiss } = await import('../../public/js/game/war/ai/goals.js'),
  { forgeLine } = await import('../../public/js/game/war/ai/cismissions.js'),
  { parseAbilities } = await import('../../public/js/game/abilities.js');

const key = x => String(x || '').toUpperCase(),
  n0 = v => Math.round(v || 0).toLocaleString('en-US'),
  side = f => db.t(db.faction(f)?.str('Text_ID')) || f,
  world = p => db.t(p.type.str('Text_ID')) || p.name,
  label = t => typeLabel(t) || t.name,
  same = (a, b) => key(a) === key(b),
  sleep = ms => new Promise(r => setTimeout(r, ms));

// ---- the seats ---------------------------------------------------------------------------------------------------------------

const handlers = {},
  copy = m => JSON.parse(JSON.stringify(m));
const players = new Map(); // peer -> player
// (pages may come too, to watch: seatlink.js &watch. Their numbers are far from the players')
const pages = Object.assign(new BattleSession(), { nextId: 1001 });
const session = {
  peers: pages.peers,
  on: (ev, fn) => {
    handlers[ev] = fn;
    pages.on(ev, fn);
  },
  send: (peer, m) => (players.has(peer) ? players.get(peer).hear(copy(m)) : pages.send(peer, m)),
  admit: peer => !players.has(peer) && pages.admit(peer),
  kick: peer => !players.has(peer) && pages.kick(peer)
};
const door = await startRelay({ session: pages, room: 'playtest', port: PORT + 1 });
const seats = new WarSeats(war, session, { battles: { mod, gameDir: undefined } });

class Player {
  constructor(peer) {
    this.peer = peer;
    this.token = `playtest-seat-${peer}-${'0'.repeat(12)}`;
    this.id = seatId(this.token);
    this.news = [];
    this.from = 0;
    this.battle = null;
    players.set(peer, this);
    handlers.message(peer, { k: 'hello', war: 1, token: this.token });
  }
  get c() {
    return game.seats.get(this.id) || null;
  }
  /** An order as a page sends it; the host's answer is whether anything refused it. */
  order(o) {
    const { refused } = seats.stats;
    handlers.message(this.peer, copy({ k: 'war-order', o }));
    return seats.stats.refused === refused;
  }
  /** (a fault in here must not stop the war for the others) */
  hear(m) {
    try {
      this.take(m);
    } catch (e) {
      console.error('a seat could not take', m?.k, e);
    }
  }
  take(m) {
    if (m.k === 'campaignState') {
      // (the galaxy is read from the host, through this side's eyes; the stream is only kept going)
      if (m.index === m.count - 1) handlers.message(this.peer, { k: 'campaignAck', sequence: m.sequence, through: 0 });
    } else if (m.k === 'battle-open') this.open(m);
    else if (this.battle?.id !== m.id) return;
    else if (m.k === 'battle') this.battle.hear(m.m);
    else if (m.k === 'battle-over' || m.k === 'battle-shut') {
      this.battle.end(m.k === 'battle-over' ? 'The battle is over.' : `You are out of the battle (${m.why}).`);
      this.battle = null;
    }
  }
  open(m) {
    this.battle = new Battle(this, m);
    this.tell(`You are in the battle at ${world(g.planets[m.p])}. Type: battle`);
  }
  tell(text) {
    if (text && this.news.at(-1) !== text) this.news.push(text);
    if (this.news.length > 60) this.news.shift();
  }
  /** The host's news since last time, as the map would say it. */
  gather() {
    for (const e of seats.events) {
      if (e.id <= this.from) continue;
      this.from = e.id;
      if (e.to !== null && ![e.to].flat().includes(this.id)) continue;
      try {
        this.tell(this.words(e));
      } catch {}
    }
  }
  words({ kind, args }) {
    const at = i => world(g.planets[i]);
    if (kind === 'came') return `${args[0]} has joined the war (${side(args[1])}).`;
    if (kind === 'said') {
      const [who, line, { ch, by, host }] = args;
      if (by === this.id) return '';
      if (!host) return `[${CHANNELS[ch].name}] ${who} says: ${line}`;
      this.called = (this.called || 0) + 1; // (whoever hosts the war, and watches it: that ends a wait)
      return `THE HOST SAYS [${CHANNELS[ch].name}]${who === HOST_NAME ? '' : ', as ' + who.replace(/ \(host\)$/, '')}: ${line}`;
    }
    if (kind === 'built') {
      const [type, p, comes] = args;
      return `${label(db.type(type))} is finished ${p === undefined ? 'and has joined your fleet' : comes ? `at ${at(p)}, away from your fleet, and will fly to it` : `at ${at(p)}. It is NOT with your fleet: there is no free way, so it waits there. See: call`}.`;
    }
    if (kind === 'broken') return `The battle at ${at(args[0])} broke off. It waits on the map again.`;
    if (kind === 'fought') {
      const [p, had, left, who, after] = args;
      return foughtText(at(p), had, left, who, side, after);
    }
    if (kind !== 'notice' || !WAR_NOTICES.includes(args[0])) return '';
    if (args[0] === 'warFoe' && this.c) {
      const [p, { id, faction }] = unpackArgs(g, args.slice(1)),
        s = id && game.seats.get(id)?.state;
      if (s) heardOf(g, seenBy(this.c.faction), { id, faction, nids: s.nids, flagship: s.flagshipNid }, p.index);
    }
    // (the page's own words, spoken to somebody who only listens)
    let text = '';
    const ear = Object.assign(Object.create(engine.GalacticGame.prototype), {
      commander: this.c || true,
      galaxy: g,
      me: this.c?.faction,
      ui: null,
      audio: { play() {} },
      planetViews: null,
      eventSound() {},
      message: t => (text ||= t),
      showScreenText: s => (text ||= s.text)
    });
    try {
      engine.GalacticGame.prototype[args[0]].apply(ear, unpackArgs(g, args.slice(1)));
    } catch {}
    return text;
  }
  /** Runs fn with the galaxy as this side sees it. */
  see(fn) {
    const kept = g.visibility;
    g.visibility = g.warFog[key(this.c?.faction || this.side)] || kept;
    try {
      return fn();
    } finally {
      g.visibility = kept;
    }
  }
}

// ---- a battle, as the Overlord sees it ------------------------------------------------------------------------------------------

class Battle {
  constructor(player, { id, p, me }) {
    Object.assign(this, { player, id, p, me, pid: null, types: new Map(), shot: null, said: [] });
    this.wire = { on: () => () => {}, send: (to, m) => this.up(m) };
    const lock = { host: false, closed: false, gone: new Set(), game: {}, tx: (to, m) => this.up(m) };
    this.stream = new TacticalStream(lock, { apply: s => (this.shot = s) });
    this.asking = setInterval(() => (this.setup ? clearInterval(this.asking) : this.up({ k: 'sh-hello' })), 1000);
    this.up({ k: 'sh-hello' });
  }
  up(m) {
    handlers.message(this.player.peer, copy({ k: 'battle', id: this.id, m }));
  }
  hear(m) {
    if (m.k === 'battleState') this.stream.receive(0, m);
    else if (m.k === 'sh-setup' && !this.setup) {
      this.setup = m.setup;
      this.up({ k: 'ss-ready' });
    } else if (m.k === 'ss-start') {
      this.pid = m.me;
      for (const s of m.list) this.types.set(s.wid, s);
    } else if (m.k === 'war-officers') this.officers = m;
    else if (m.k === 'war-leave') this.leave = m.state || null;
    else if (m.k === 'war-tally') this.tally = m.rows;
    else if (m.k === 'ss-why') this.said.push(String(m.t));
  }
  end(why) {
    clearInterval(this.asking);
    this.stream.close?.();
    this.player.tell(why);
  }
  get team() {
    return this.setup?.players[this.pid]?.team;
  }
  /** Everything this side can see: { id, type, mine, friend, x, y, hull, shield, speed, target, fighter, squad, order }. */
  list() {
    const { shot } = this;
    if (!shot || !this.setup) return [];
    for (const s of shot.spawns || []) this.types.set(s.wid, s);
    const props = new Map(shot.props.map(([id, v]) => [id, v])),
      teamOf = new Map((shot.roster?.players || []).map(([id, team]) => [id, team])),
      myTeam = teamOf.get(this.pid) ?? this.team,
      out = [],
      U = shot.units;
    for (let o = 0; o < U.length; o += UNIT) {
      const id = U[o],
        flags = U[o + 1],
        s = this.types.get(id),
        v = props.get(id);
      if (flags & 1 || !s) continue;
      const squad = !!(flags & 16),
        pl = v ? v[0] : s.player,
        team = teamOf.get(pl) ?? this.setup.players[pl]?.team,
        friend = team === myTeam,
        type = db.type(s.type);
      if (!type || pl < 0 || (flags & 4 && !friend) || /_Dummy$/i.test(type.name)) continue;
      // (a ship of the enemy's is told when this side's eyes are on it; squadrons carry no such mark: by one of their craft)
      if (!friend && !((squad ? this.craftSeen(U, v?.[1] || s.fighters) : U[o + 13]) & (1 << myTeam))) continue;
      out.push({
        id,
        type,
        pl,
        mine: pl === this.pid,
        friend,
        squad,
        x: U[o + 2],
        y: U[o + 3],
        hull: squad ? null : U[o + 8],
        shield: squad ? null : U[o + 9],
        jumping: !!(flags & 4),
        target: squad ? v?.[6] : U[o + 14],
        order: squad ? v?.[2] : v?.[9]
      });
    }
    return out;
  }
  craftSeen(U, ids) {
    if (!ids?.length) return 0;
    const want = new Set(ids);
    for (let o = 0; o < U.length; o += UNIT) if (want.has(U[o])) return U[o + 13];
    return 0;
  }
  big(list = this.list()) {
    return list.filter(
      u => !u.squad && u.type.num('Space_Tactical_Unit_Cap', 0) >= 0 && !/^FIGHTER|^BOMBER/i.test(u.type.str('Ship_Class'))
    );
  }
}

const km = v => (v / 1000).toFixed(1);
/** What holds the fleet in the battle, or how long until it jumps, by the numbers of the list; '' when there is nothing to say. */
function leaveLine(P) {
  const { leave } = P.battle || {};
  if (!leave) return '';
  if (leave.s !== 'held') return `${leaveText(leave)}.`;
  const all = P.see(() => P.battle.list()),
    me = P.battle.big(all).find(u => u.mine),
    by = leave.by.map(id => {
      const u = all.find(x => x.id === id);
      return u ? `#${id} ${label(u.type)}${me ? ` ${km(Math.hypot(u.x - me.x, u.y - me.y))} away` : ''}` : 'one out of your sight';
    });
  return `${leave.asked ? 'YOUR RETREAT IS HELD' : 'You can’t retreat now'} by the gravity well of: ${by.join('; ')}. Destroy ${by.length > 1 ? 'them' : 'it'} to jump out.${leave.asked ? ' Your order stands, no need to repeat it.' : ''}`;
}
function battleView(P) {
  const B = P.battle;
  if (!B) return battleNear(P) || 'You are not in a battle.';
  if (!B.shot || B.pid === null) return 'The battle is being made ready. Type: wait 10';
  const all = B.list(),
    ships = B.big(all),
    mine = ships.filter(u => u.mine),
    name = { get: id => (all.some(u => u.id === id) ? label(all.find(u => u.id === id).type) : 'a fighter') },
    lead = mine[0] || ships.find(u => u.friend) || { x: 0, y: 0 },
    squads = f => {
      const n = {};
      for (const u of all) if (u.squad && f(u)) n[label(u.type)] = (n[label(u.type)] || 0) + 1;
      return Object.entries(n)
        .map(([k, v]) => `${v} ${k}`)
        .join(', ');
    },
    near = (a, b) => Math.hypot(a.x - lead.x, a.y - lead.y) - Math.hypot(b.x - lead.x, b.y - lead.y),
    foes = ships.filter(u => !u.friend).sort(near),
    allies = ships.filter(u => u.friend && !u.mine).sort(near);
  const reserve = (B.shot.players.find(p => p[0] === B.pid)?.[5] || '').split('|').filter(Boolean),
    actives = P.c?.skillFx().actives || [];
  const pc = v => Math.round(v * 100),
    short = u =>
      `#${u.id} ${label(u.type)} ${pc(u.hull)}/${pc(u.shield)} at ${km(u.x)},${km(u.y)}${u === lead ? '' : ` ${km(Math.hypot(u.x - lead.x, u.y - lead.y))} away`}${u.jumping && !u.mine ? ' (still arriving)' : ''}`,
    own = u => {
      const o = u.order;
      return (
        `  ${short(u)}` +
        (u.jumping ? ', still arriving' : o ? `, ${o[0]}${o[3] > 0 ? ' #' + o[3] : ''}` : ', no order') +
        (u.target > 0 ? `, aiming at ${name.get(u.target)} #${u.target}` : '') +
        abilitiesOf(B, u)
      );
    },
    count = l => Object.entries(l.reduce((n, u) => ((n[label(u.type)] = (n[label(u.type)] || 0) + 1), n), {})).map(([k, v]) => `${v} ${k}`).join(', '); // prettier-ignore
  const built = foes.filter(u => u.type.behaviors().has('DUMMY_ORBITAL_STRUCTURE') || !(u.type.num('Max_Speed', 0) > 0)),
    first = !B.told;
  B.told = true;
  const loose = all.filter(u => u.squad && !u.friend).sort(near);
  return [
    `BATTLE at ${world(g.planets[B.p])}, ${Math.round(B.shot.time)} s in.` +
      (first ? ' Ships read: #number name hull%/shield% at x,y in km, and how far from your first ship. Most guns reach 1 to 3 km.' : ''),
    mine.length ? `YOURS (${mine.length})` : 'You have no ships in this battle.',
    ...mine.slice(0, 10).map(own),
    mine.length > 10 && `  and ${mine.length - 10} more`,
    squads(u => u.mine) && `Your fighters: ${squads(u => u.mine)}`,
    reserve.length &&
      `Your reserve (they come in by themselves as there is room; sooner or elsewhere: reinforce <type> <x> <y>): ${[...new Set(reserve)].join(', ')}`,
    actives.length && `Officer abilities: ${actives.map((a, i) => `${i} ${a.name}`).join(', ')}`,
    allies.length && `ALLIES, the computer's and other players' (${allies.length}): ${allies.slice(0, 3).map(short).join('; ')}`,
    `ENEMIES in sight (${foes.length}): ${foes.slice(0, 5).map(short).join('; ')}${foes.length > 5 ? `; farther off ${count(foes.slice(5))}` : ''}`,
    `Of the enemy's ships that came, ${enemiesLeft(g.planets[B.p], P.c.faction)} are not lost yet (in the battle, out of your sight, waiting to come in or jumped out). A side is beaten once it has no ship, station, yard or outpost left and none waits to come in.`,
    B.tally &&
      `HOW IT STANDS  ${tallyText(B.tally, B.team ?? null, (i, f) => side(f ?? B.setup.teamFactions?.[i] ?? B.setup.players.find(p => p.team === i)?.faction))}`,
    built.length && `What they have built here still stands, and holds them in the battle: ${built.slice(0, 6).map(short).join('; ')}`,
    loose.length && `Enemy squadrons ${loose.length}, nearest ${loose.slice(0, 3).map(u => `#${u.id} ${label(u.type)} ${km(Math.hypot(u.x - lead.x, u.y - lead.y))} away`).join('; ')}`, // prettier-ignore
    leaveLine(P),
    ...B.said.splice(0).map(t => 'The battle says: ' + t),
    first &&
      'Orders: attack <who> <enemy #> · move <who> <x> <y> [attack] · guard <who> <friend #> · stop <who> · ability <who> <NAME> [target #] · officer <number> · retreat (the whole fleet: 30 s without firing, then it jumps; retreat cancel). <who> is all, ships, fighters, or numbers such as 12,15'
  ]
    .filter(Boolean)
    .join('\n');
}
function abilitiesOf(B, u) {
  const A = B.shot.abilities,
    rows = [];
  for (let o = 0; o < A.length; o += ABILITY) if (A[o] === u.id) rows.push(A.slice(o + 1, o + ABILITY));
  if (!rows.length) return '';
  let defs = [];
  try {
    defs = parseAbilities(u.type);
  } catch {}
  const text = rows
    .map(([k, flags, , cool]) => defs[k] && `${defs[k].kind}${flags & 1 ? ' (on)' : cool > 0 ? ` (in ${Math.ceil(cool)} s)` : ' (ready)'}`)
    .filter(Boolean)
    .join(', ');
  return text ? `, abilities: ${text}` : '';
}
function who(B, text) {
  const mine = B.list().filter(u => u.mine);
  if (/^all$/i.test(text)) return mine.map(u => u.id);
  if (/^ships$/i.test(text)) return B.big(mine).map(u => u.id);
  if (/^fighters$/i.test(text)) return mine.filter(u => u.squad).map(u => u.id);
  const ids = String(text)
    .split(',')
    .map(x => +x.replace('#', ''));
  return mine.filter(u => ids.includes(u.id)).map(u => u.id);
}
async function battleOrder(P, c, a) {
  const B = P.battle;
  if (!B?.shot) return battleNear(P) || 'You are not in a battle.';
  const cmd = o => B.up({ k: 'ss-cmd', cmd: o });
  if (c === 'retreat') {
    const stay = /^(stay|cancel|off)$/i.test(a[0] || '');
    if (a[0] && !stay) return 'retreat takes your whole fleet out; single ships cannot leave. Type: retreat, or: retreat cancel';
    cmd({ c: 'retreat', stay });
    await sleep(800);
    return [...B.said.splice(0), leaveLine(P)].filter(Boolean).join('\n') || 'No retreat is under way.';
  }
  const reserve = (B.shot.players.find(p => p[0] === B.pid)?.[5] || '').split('|').filter(Boolean);
  if (c === 'officer') {
    const has = P.c?.skillFx().actives || [];
    if (!/^\d+$/.test(a[0] || '') || !has[+a[0]])
      return has.length
        ? `officer <number>: ${has.map((x, i) => `${i}: ${x.name}`).join(', ')}`
        : 'You have no officer abilities yet. See: skills';
    cmd({ c: 'warSkill', slot: +a[0] || 0, ...(a[2] ? { x: +a[1] * 1000, y: +a[2] * 1000 } : {}) });
  } else if (c === 'reinforce' && !reserve.some(t => same(t, a[0] || '-')))
    return reserve.length ? `reinforce <type> <x> <y>. Waiting: ${reserve.join(', ')}` : 'You have no ships waiting in reserve.';
  else if (c === 'reinforce' && !(Number.isFinite(+a[1]) && Number.isFinite(+a[2])))
    return 'reinforce <type> <x> <y>, in km as in the list.';
  else if (c === 'reinforce') cmd({ c: 'reinforce', type: a[0], x: +a[1] * 1000, y: +a[2] * 1000, h: 0 });
  else {
    const u = who(B, a[0]);
    if (!u.length && /^(all|ships|fighters)$/i.test(a[0] || ''))
      return reserve.length ? 'Your ships are still on their way in. Type: wait 15' : 'You have no such ships in this battle now.';
    if (!u.length) return `None of your ships are "${a[0] ?? ''}". <who> is: all, ships, fighters, or numbers such as 12,15.`;
    const seen = id => B.list().find(x => x.id === id),
      t = +String(a[c === 'ability' ? 2 : 1] || '').replace('#', '');
    if (c === 'attack') {
      if (!seen(t) || seen(t).friend) return `No enemy #${a[1] ?? ''} is in sight.`;
      cmd({ c: 'attack', u, t });
    } else if (c === 'guard') {
      if (!seen(t)?.friend) return `No friend #${a[1] ?? ''}.`;
      cmd({ c: 'guard', u, t });
    } else if (c === 'move') {
      if (!Number.isFinite(+a[1]) || !Number.isFinite(+a[2]) || a.length < 3) return 'move <who> <x> <y>, in km as in the list.';
      cmd({ c: 'move', u, x: +a[1] * 1000, y: +a[2] * 1000, attack: a[3] === 'attack' });
    } else if (c === 'stop') cmd({ c: 'stop', u });
    else if (c === 'ability') {
      const has = u.map(seen).filter(x => x && abilitiesOf(B, x).includes(` ${key(a[1])} (`));
      if (!a[1] || !has.length) {
        const all = u.map(seen).filter(x => x && abilitiesOf(B, x));
        return all.length
          ? `None of them has "${a[1] ?? ''}". ability <who> <NAME> [target #]:\n` +
              all.map(x => `  #${x.id} ${label(x.type)}${abilitiesOf(B, x)}`).join('\n')
          : 'Those ships have no abilities.';
      }
      cmd({ c: 'ability', u, kind: key(a[1]), on: a[2] !== 'off', ...(t > 0 ? { t } : {}) });
    }
  }
  await sleep(500);
  return B.said.length ? B.said.splice(0).join('\n') : 'Ordered.';
}

// ---- the galaxy, through one side's eyes ------------------------------------------------------------------------------------------

const playable = p => !p.background && !p.warPlaceholder,
  near = new Map();
for (const r of g.routes) for (const [a, b] of [[r.a, r.b], [r.b, r.a]]) near.set(a, (near.get(a) || new Set()).add(b)); // prettier-ignore
const found = p => !!intelligence(g, p)?.discovered,
  ownerOf = p => (p.destroyed ? 'destroyed' : !found(p) ? 'unknown' : intelligence(g, p).ownerKnown ? side(p.owner) : 'owner unknown');
function lookup(text) {
  const k = key(text).replace(/[^A-Z0-9]/g, ''),
    of = p => [world(p), p.name].map(x => key(x).replace(/[^A-Z0-9]/g, '')),
    list = g.planets.filter(p => playable(p) && found(p));
  return list.find(p => of(p).includes(k)) || (k.length > 2 && list.find(p => of(p).some(x => x.startsWith(k)))) || null;
}
const isLiving = u => !u.dead && !seats.battles.fallen().has(u.nid); // (also not lost in a battle that goes on: decision 360)
/** How many ships of other sides that came to the battle at p are not lost yet: whether in it, on their way out or waiting to come in. */
function enemiesLeft(p, me) {
  const z = game.warZones.at(p.index),
    ours = z?.sides.find(t => t.some(f => same(f, me))) || [me],
    lost = new Set(z?.running?.lost || []),
    came = new Set(z?.running?.nids || []);
  return g.fleets
    .filter(f => f.planet === p.index && !f.leg && !ours.some(x => same(x, f.owner)))
    .reduce((n, f) => n + f.units.filter(u => !u.dead && came.has(u.nid) && !lost.has(u.nid)).length, 0);
}
function fleetsAt(p, me) {
  const out = {};
  for (const f of g.fleets) {
    if (f.leg || f.planet !== p.index) continue;
    const units = f.units.filter(u => isLiving(u) && (same(f.owner, me) || unitVisible(g, u, me, p, { owner: f.owner })));
    if (!units.length) continue;
    const pop = units.reduce((n, u) => n + (u.carries || u.type).num('Population_Value', 0), 0),
      o = (out[f.owner] ||= { ships: 0, pop: 0 });
    o.ships += units.length;
    o.pop += pop;
  }
  return Object.entries(out)
    .map(([f, o]) => `${same(f, me) ? 'YOUR SIDE' : side(f)}: ${o.ships} ships, ${o.pop} pop`)
    .join('; ');
}
const zoneText = p => {
  const z = game.warZones.at(p.index);
  if (!z) return '';
  const left = Math.round(z.until - g.time);
  return z.running
    ? `A BATTLE IS BEING FOUGHT, for ${Math.round(g.time - z.running.since)} s; the ships named here are those not lost yet`
    : `BATTLE WAITING (${(z.sides?.length ? z.sides : [[z.attacker], [z.defender]]).map(t => t.map(side).join(' and ')).join(' against ')}${left > 0 && left < 1e5 ? `, settled by itself in ${left} s` : ''})`;
};
function worldLine(p, me) {
  return [
    `${world(p)}: ${ownerOf(p)}`,
    p.spaceLevel && found(p) ? `station level ${p.spaceLevel}` : '',
    `income ${n0(displayIncome(g, p))}`,
    fleetsAt(p, me),
    zoneText(p),
    p.warClaim && !game.warZones.at(p.index) ? `BEING CLAIMED by ${side(p.warClaim.by)}, theirs in ${Math.ceil(claimLeft(g, p))} s if they stay and nobody comes to fight for it` : ''
  ]
    .filter(Boolean)
    .join(' | ');
}
function hops(from, most) {
  const at = new Map([[from, 0]]);
  for (let list = [from], d = 1; d <= most && list.length; d++) {
    const next = [];
    for (const a of list)
      for (const b of near.get(a) || []) if (!at.has(b) && playable(g.planets[b]) && found(g.planets[b])) at.set(b, d), next.push(b);
    list = next;
  }
  return at;
}
const routeFor = (f, me) => (p, last) =>
  p.background || p.warPlaceholder || p.restricted || !found(p) ? null : !last && hostilePlace(g, p, me) ? null : 0;

const wayFor = (f, to) => wayTo(g, f, to, { route: routeFor(f, f.owner), known: found, hostile: p => hostilePlace(g, p, f.owner) });

// whom each side sees of the enemy's heroes and players (war/sightings.js), looked at as a player's page would
const sightings = new Map(),
  seenBy = faction => {
    const k = key(faction);
    if (!sightings.has(k)) sightings.set(k, new Map());
    return sightings.get(k);
  };
setInterval(() => {
  const kept = g.visibility,
    others = [...game.seats.values()].map(c => ({ id: c.state.id, faction: c.faction, nids: c.state.nids, flagship: c.state.flagshipNid }));
  for (const faction of new Set(others.map(p => p.faction)))
    try {
      g.visibility = g.warFog[key(faction)] || kept;
      lookOut(g, faction, others, seenBy(faction));
    } finally {
      g.visibility = kept;
    }
}, 2000);

/** The stacks of a commander's ships that aren't with their fleet (decision 445). */
const apartOf = c => {
  const main = c.fleet();
  return c.fleets().filter(f => f !== main);
};
function apartText(c) {
  return apartOf(c)
    .map(f => {
      const n = f.units.filter(u => c.owns(u) && !u.dead && isLiving(u)).length;
      return n
        ? `NOT WITH YOUR FLEET: ${n} of your ships ${f.leg ? `under way to ${world(g.planets[f.dest])}` : `at ${world(g.planets[f.planet])} (call: they come to your fleet)`}.`
        : '';
    })
    .filter(Boolean)
    .join('\n');
}
function battleNear(P) {
  const c = P.c;
  if (!c) return '';
  const v = seats.battles.view(c);
  if (!v) return '';
  const at = world(g.planets[v.p]);
  if (v.leaving) return `Your fleet is leaving the battle at ${at}.`;
  if (v.id === null)
    return v.ready
      ? `You are going into the battle at ${at}${v.starts === null ? '' : ` in ${v.starts} s`}. Type: wait 15`
      : v.apart
        ? `${v.apart} of your ships, AWAY FROM YOUR FLEET, are at ${at}, where a battle waits. "fight" to command them, "call" to have them come to your fleet, or do nothing. ${zoneText(g.planets[v.p])}`
        : `YOUR FLEET IS AT A BATTLE that waits at ${at}. "fight" to command it yourself, "go <world>" to slip away, or do nothing: then your ships fight it without your orders, and may all be lost. ${zoneText(g.planets[v.p])}`;
  if (v.open) return v.inside ? '' : 'You are watching this battle. "warp" brings your fleet in.';
  return `A battle is being fought at ${at}. "fight" to ${v.inside ? 'command your ships in it' : 'watch it, then "warp" to bring your fleet in'}.`;
}

/** The side's missions, one a line. */
function missionLines(P) {
  const list = P.c?.missions() || [];
  return list.length
    ? "MISSIONS for your side's commanders (what they bring goes to those who take part):\n" +
        list
          .map(m => {
            const { title, text } = missionWords(g, m);
            return `  ${title}: ${text} ${m.xp} XP${m.bonus ? ` and ${bonusWords(m.bonus)}` : ''}${!isEraMission(m) && m.left !== undefined ? `, within ${clock(m.left)}` : ''}${m.part ? '. You have a part in it' : ''}.`;
          })
          .join('\n')
    : '';
}
function status(P) {
  const c = P.c;
  if (!c) return 'You have no commander yet. Type: start';
  const s = c.state,
    f = c.fleet(),
    p = f && !f.leg && f.planet >= 0 ? g.planets[f.planet] : null,
    rank = rankOf(s),
    era = game.ai.era,
    cyc = fiscalCycleSeconds(),
    mine = game.ai.chains?.[key(c.faction)],
    forge = forgeLine(game.ai, g, c.faction, world);
  const ships = {},
    lost = { ships: 0, pop: 0 }; // in a battle that goes on (decision 360)
  for (const x of c.fleets())
    for (const u of x.units)
      if (c.owns(u) && !u.dead) {
        if (isLiving(u)) ships[label(u.type)] = (ships[label(u.type)] || 0) + 1;
        else {
          lost.ships++;
          lost.pop += u.type.num('Population_Value', 0);
        }
      }
  return [
    `${rankTitle(rank, c.faction)} ${c.name}, ${side(c.faction)}. War time ${Math.floor(g.time / 60)}:${String(Math.floor(g.time % 60)).padStart(2, '0')}.`,
    `Credits ${n0(s.credits)}, ${c.firstPayday() !== null ? `your first payday is in ${clock(c.firstPayday())} (${n0(c.nextPay())}), then ` : ''}about ${n0(c.allowance())} more every ${Math.round(cyc)} s. Experience ${n0(s.xp)}${RANKS[rank + 1] ? ` (next rank at ${RANKS[rank + 1]})` : ''}.`,
    `Fleet ${c.population() - lost.pop} of ${c.popCap()} population (ships on order count too${lost.ships ? `; without the ${lost.ships} lost in this battle, whose room is free when it is over` : ''}). Your fleet: ${Object.entries(ships).map(([k, v]) => `${v} ${k}`).join(', ') || 'none'}.`, // prettier-ignore
    `Flagship: ${s.flagship ? label(db.type(s.flagship)) : 'none, type: start'}${s.flagship && !s.nids.includes(s.flagshipNid) ? ' (lost; she rejoins your fleet after a while, if any of it is left)' : ''}. Modules: ${(s.modules || []).map((m, i) => `${i}: ${m ? MODULES[m].name : 'empty'}`).join(', ') || 'no slots'}.`,
    f
      ? f.leg
        ? `Under way to ${world(g.planets[f.dest ?? f.leg.b] || g.planets[f.leg.b])}.`
        : `At ${p ? worldLine(p, c.faction) : 'nowhere'}`
      : 'You have no fleet now.',
    apartText(c),
    shapeText(c),
    c.pointsLeft() ? `${c.pointsLeft()} skill points to spend: skills` : '',
    perksOwed(s) > 0 ? `${perksOwed(s)} perk to pick: perks` : '',
    battleNear(P),
    missionLines(P),
    era && ERAS[era.level]
      ? !ERAS[era.level + 1]
        ? `ERA ${era.level}: ${ERAS[era.level].name}, the last one: no more goals for it. ${WINNING}`
        : `ERA ${era.level}: ${ERAS[era.level].name}. The next begins when two of the main factions are ready (worlds count once held for ${holdTime(era.level) / 60} min).${mayMiss(mine) > 0 ? ` You may leave ${mayMiss(mine)} of them unmet.` : ''} Your faction's goals:\n` +
          (mine?.checks || [])
            .map(
              k =>
                `  [${k.done ? 'x' : ' '}] ${k.label}${k.done ? '' : goalHeld(game.ai, k) ? ` (held ${goalHeld(game.ai, k).map(clock).join(' of ')}: keep it until then)` : k.need > 1 ? ` (${k.have} of ${k.need})` : ''}${k.at?.length && !k.done ? '. Worlds: ' + k.at.map(i => world(g.planets[i]) + (same(g.planets[i].owner, c.faction) ? ' (yours)' : '')).join(', ') : ''}`
            )
            .join('\n')
      : '',
    forge ? `ALSO: ${forge.label} (${forge.held ? 'held' : 'not yet'}).` : ''
  ]
    .filter(Boolean)
    .join('\n');
}

const HELP = `You command one fleet in a war that goes on in real time. The computer runs the rest of your faction.
GALAXY   status (also your side's missions and goals) · missions · map [jumps] (around your fleet) · world <name> · front (your side's threatened worlds, and battles) · factions · players
FLEET    go <world> · go <world> past (Rebels, CIS and Underworld: past enemy worlds to one of your side's) · call (ships of yours elsewhere come to your fleet) · fight · warp · leave (a battle)
YARD     build (what this yard offers) · build <type> [how many] · orders · rush <number> (an order ready at once, for up to its price again) · cancel <number> · sell <type> [how many] (half its price back, frees population) · swap (another flagship) · swap <type> · modules · fit <module> <slot> · refit (upgrades for your whole fleet, never lost: what spare credits are for) · refit <id>
DONATE   donate (what your side saves for and could use) · donate project <credits> · donate chest <credits> (ships for its fleets) · donate flagship <credits> [type] · donate world <credits> <world> (its station, guns and garrison) · donate auto <credits> (each payday, all you have over that goes to the chest) · donate auto off. At least 1,000; final; for credits your own fleet has no use for
CARDS    pazaak (credits on a game of cards; GAMBLING, you can lose it all) · pazaak <stake> · card <number> [minus] · draw · stand
YOU      portrait (the list) · portrait <name> · skills · skill <tree> <option> · perks · perk <id> · powers · power <id> [target] (power hire: a mercenary fleet, for a large sum) · respec
TALK     say <text> (everyone, wherever they are) · say @faction <text> (your side only, wherever they are: plans, calls for help) · say @here <text> (everyone where you are: on the map, or in your battle) · say @here-faction <text> (your side there) · name <text>
TIME     wait <seconds, up to ${WAIT}> (comes back by itself when something needs you: a battle, contact, a ship badly hurt, an arrival, a finished order)
SEVERAL  put ; between commands to give them in one go: build Despot_CU 2; say on my way; wait ${WAIT}. When one of them is refused, a wait after it is skipped
BATTLE   battle (what you see) · attack · move · guard · stop · ability · officer · reinforce · retreat`;

const COMMANDS = {
  help: () => HELP,
  status: P => status(P),
  missions: P => (P.c ? missionLines(P) || 'No missions now.' : 'First: start'),
  start(P, [faction]) {
    if (P.c?.state.flagship) return 'You have a flagship.';
    const f =
      P.c?.faction || g.players.find(p => key(p.faction) === key(faction) || key(side(p.faction)).includes(key(faction || '?')))?.faction;
    if (!f || !FLAGSHIPS[key(f)])
      return `start <faction>: ${Object.keys(FLAGSHIPS)
        .filter(k => g.players.some(p => same(p.faction, k)))
        .join(', ')}`;
    P.side = f;
    const c = P.c || new Commander(game, newCommanderState(f));
    return (
      `Flagships for ${side(f)} (place <type> <your name>):\n` +
      c
        .flagshipOptions()
        .map(t => `  ${t.name}: ${shipText(t)}`)
        .join('\n')
    );
  },
  place(P, [type, ...name]) {
    if (!P.side && !P.c) return 'First: start <faction>';
    const ok = P.order({ c: 'place', faction: P.c?.faction || P.side, type, name: name.join(' ') || undefined });
    return ok && P.c?.state.flagship ? status(P) : 'That can’t be done. See: start';
  },
  portrait(P, [name]) {
    if (!P.c) return 'First: start, then place';
    if (name)
      return stockRef(name) && P.order({ c: 'avatar', ref: stockRef(name) }) && P.c.state.avatar
        ? `Your portrait: ${name}.`
        : 'No such portrait. See: portrait';
    return portraitsFor(P.c.faction)
      .filter(s => same(s.side, P.c.faction))
      .map(s => `${s.name}: ${s.names.join(', ')}`)
      .join('\n');
  },
  map(P, [n]) {
    const c = P.c,
      f = c?.fleet();
    if (!f) return 'You have no fleet.';
    const from = f.leg ? f.leg.b : f.planet,
      at = hops(from, Math.min(6, +n || 2));
    return [...at]
      .map(
        ([i, d]) =>
          `${d} ${d === 1 ? 'jump' : 'jumps'}: ${worldLine(g.planets[i], c.faction)} | lanes to ${[...(near.get(i) || [])]
            .filter(j => playable(g.planets[j]) && found(g.planets[j]))
            .map(j => world(g.planets[j]))
            .join(', ')}`
      ) // prettier-ignore
      .join('\n');
  },
  world(P, a) {
    const p = lookup(a.join(' ')),
      c = P.c;
    if (!p) return `You know of no world "${a.join(' ')}".`;
    if (!c) return 'First: start';
    const f = c.fleet(),
      from = f && !f.leg ? f.planet : -1,
      way = from >= 0 && from !== p.index ? wayFor(f, p.index) : null;
    return [worldLine(p, c.faction), `Lanes to ${[...(near.get(p.index) || [])].filter(j => playable(g.planets[j]) && found(g.planets[j])).map(j => world(g.planets[j])).join(', ')}`, way?.path ? `Your way there: ${wayText(g, way)}${way.past ? ` past enemy worlds (go ${world(p)} past)${way.toll ? `, for ${n0(way.toll)} credits` : ''}` : ''}: ${way.path.map(i => world(g.planets[i])).join(' > ')}` : from === p.index ? 'You are here.' : from < 0 ? 'Your fleet is under way: ask again when it arrives.' : `You have no free way there: ${wayText(g, way, world)}.`].join('\n'); // prettier-ignore
  },
  front(P) {
    const c = P.c;
    if (!c) return 'First: start';
    const own = g.planets.filter(p => playable(p) && same(p.owner, c.faction)),
      lines = [];
    for (const p of g.planets) if (playable(p) && found(p) && game.warZones.at(p.index)) lines.push(worldLine(p, c.faction));
    lines.push(`Your side holds ${own.length} worlds. Those beside an enemy's:`);
    for (const p of own) {
      const foes = [...(near.get(p.index) || [])]
        .map(i => g.planets[i])
        .filter(
          q =>
            playable(q) &&
            found(q) &&
            intelligence(g, q).ownerKnown &&
            !same(q.owner, c.faction) &&
            !q.destroyed &&
            !/neutral/i.test(q.owner || 'neutral')
        );
      if (foes.length)
        lines.push(
          `  ${worldLine(p, c.faction)} | beside ${foes.map(q => `${world(q)} (${side(q.owner)}${fleetsAt(q, c.faction) ? '; ' + fleetsAt(q, c.faction) : ''})`).join(', ')}`
        );
    }
    return lines.slice(0, 45).join('\n');
  },
  factions(P) {
    const n = {};
    for (const p of g.planets) if (playable(p) && !p.destroyed && found(p)) n[ownerOf(p)] = (n[ownerOf(p)] || 0) + 1;
    return 'Worlds, as far as your side knows:\n' + Object.entries(n).sort((a, b) => b[1] - a[1]).map(([k, v]) => `  ${k}: ${v}`).join('\n'); // prettier-ignore
  },
  players: P =>
    [...game.seats.values()]
      .map(c => {
        const f = c.fleet(),
          ally = same(c.faction, P.c?.faction);
        const s = !ally && P.c && seenBy(P.c.faction).get('player:' + c.state.id);
        return `${c.name}, ${side(c.faction)}${s ? `: ${whereSeen(g, s, world)}` : ''}${c === P.c ? ' (you)' : ally ? ', at ' + (!f ? 'no fleet' : f.leg ? 'in transit' : world(g.planets[f.planet])) : ''}`;
      })
      .concat(
        P.c
          ? sorted(seenBy(P.c.faction))
              .filter(s => !s.player)
              .map(s => `${label(s.type)} (enemy hero): ${whereSeen(g, s, world)}`)
          : []
      )
      .join('\n') || 'Nobody yet.',
  go(P, a) {
    const c = P.c,
      f = c?.fleet(),
      past = /^past$/i.test(a.at(-1) || '') && a.pop(),
      p = lookup(a.join(' '));
    if (!f) return 'You have no fleet.';
    if (f.leg) return 'Your fleet is under way already.';
    if (!p) return `You know of no world "${a.join(' ')}".`;
    if (p.index === f.planet) return 'You are there.';
    if (seats.battles.committed(f))
      return P.battle && !P.battle.big().some(u => u.mine)
        ? 'Your fleet is leaving the battle: a few seconds more. Type: wait 20'
        : 'Your fleet is in a battle: retreat first.';
    const path = past ? null : findPath(g, f.planet, p.index, null, routeFor(f, c.faction)),
      by = past ? bypassRoute(g, f, p.index, { known: found }) : null;
    if (!path?.length && !by)
      return past
        ? 'There is no way past to that world. It has to be one of your side’s.'
        : wayFor(f, p.index)?.past
          ? `Enemy worlds are in the way, but your side can fly past them: go ${world(p)} past`
          : `There is no free way there: ${wayText(g, wayFor(f, p.index), world)}.`;
    const building = c.ordersLeft(p.index),
      asked = `${f.planet}>${p.index}:${building.length}`;
    if (building.length && P.leaving !== asked) {
      P.leaving = asked;
      return `You have ${building.length} unfinished orders here (${building.map(q => `${label(q.type)}, ${Math.ceil(q.left)} s`).join('; ')}). Leaving cancels and refunds them. To leave now, give the same order again; or wait.`;
    }
    P.leaving = null;
    const ok = P.order({ c: 'move', f: ['n', f.nid], to: p.index, path: past ? null : path, pass: past ? by.path : null });
    return ok ? `Under way to ${world(p)}${by?.toll ? ` for ${n0(by.toll)} credits` : ''}, ${wayText(g, { path: path || by.path, seconds: arrivalSeconds(g, f) })}.${building.length ? ' Your unfinished orders are cancelled and refunded.' : ''}` : 'The fleet can’t go there.'; // prettier-ignore
  },
  call(P) {
    const c = P.c,
      main = c?.fleet();
    if (!main) return 'You have no fleet.';
    const away = apartOf(c).filter(f => !f.leg);
    if (!away.length) return 'All your ships are with your fleet, or on their way to it.';
    if (main.leg) return 'Your fleet is under way: call them once it has arrived.';
    return away
      .map(f => {
        const from = world(g.planets[f.planet]);
        if (seats.battles.committed(f)) return `Those at ${from} are in a battle.`;
        const path = findPath(g, f.planet, main.planet, null, routeFor(f, c.faction)),
          by = path?.length ? null : bypassRoute(g, f, main.planet, { known: found });
        if (!path?.length && !by) return `There is no way from ${from} to your fleet: ${wayText(g, wayFor(f, main.planet), world)}.`;
        return P.order({ c: 'move', f: ['n', f.nid], to: main.planet, path: by ? null : path, pass: by ? by.path : null })
          ? `Those at ${from} are coming${by?.toll ? ` for ${n0(by.toll)} credits` : ''}.`
          : `Those at ${from} can't come now.`;
      })
      .join('\n');
  },
  build(P, [name, n]) {
    const c = P.c,
      y = c?.yard();
    if (!y) return 'Your fleet must stand at a world of your faction.';
    const list = c.options(y, 'space');
    if (!name) return list.length ? `${world(y)} builds (build <type> [how many], five at a time at most); you have ${n0(c.state.credits)} credits and ${c.popCap() - c.population()} population free:\n` + list.map(t => `  ${t.name}: ${shipText(t)}, ${n0(c.price(y, t))} credits, ${Math.round(t.num('Build_Time_Seconds', 0))} s${why(c.block(y, t))}`).join('\n') : `There is no shipyard here.${c.nearestText(y.index)}`; // prettier-ignore
    const t = list.find(x => same(x.name, name));
    if (!t) return `This yard doesn’t build "${name}". See: build`;
    let done = 0;
    const want = +n || 1;
    for (let i = 0; i < Math.min(5, want) && P.order({ c: 'build', p: y.index, type: t.name }); i++) done++;
    return done
      ? `${done} ordered${done < want ? (done === 5 ? ' (five at a time)' : `, no more${why(c.block(y, t))}`) : ''}. ${n0(c.state.credits)} credits left. The yard builds them side by side; ${c.skillFx().train ? 'You may leave: they fly to your fleet when they are done.' : 'stay here until they are done.'}`
      : no(`Not ordered${why(c.block(y, t))}.`);
  },
  orders: P =>
    g.planets
      .flatMap(p => (P.c ? (p.production?.space || []).filter(q => P.c.ordered(q)) : []))
      .map(q => `  ${q.orderId}: ${label(q.type)}, ${Math.round(q.left)} s left${P.c.rushBlock(g.planets[q.planet], q) ? '' : `, or rush ${q.orderId} for ${n0(P.c.rushCost(q))} credits`}`)
      .join('\n') || 'Nothing on order.',
  rush(P, [id]) {
    const y = P.c && g.planets.find(p => p.production?.space?.some(q => P.c.ordered(q) && q.orderId === +id)),
      q = y?.production.space.find(x => P.c.ordered(x) && x.orderId === +id);
    if (!q) return no('No such order. See: orders');
    const block = P.c.rushBlock(y, q);
    if (block) return no(block);
    return P.order({ c: 'rush', p: y.index, id: +id }) ? `${label(q.type)} is ready in a few seconds. ${n0(P.c.state.credits)} credits left.` : no('That can’t be done now.');
  },
  cancel(P, [id]) {
    const y = P.c && g.planets.find(p => p.production?.space?.some(q => P.c.ordered(q) && q.orderId === +id));
    return y && P.order({ c: 'cancel', p: y.index, id: +id }) ? 'Cancelled and refunded.' : 'No such order.';
  },
  swap(P, [name]) {
    const c = P.c;
    if (!c?.state.flagship) return 'You have no flagship to trade in. First: start';
    const list = c.swapOptions();
    if (!name) return `You fly a ${label(db.type(c.state.flagship))}. Others (swap <type>):\n` + list.map(o => `  ${o.type.name}: ${shipText(o.type)}${o.block ? `, ${n0(o.cost)} credits (${o.block})` : `, ${n0(o.cost)} credits`}`).join('\n') + '\n' + c.megaLine(); // prettier-ignore
    const o = list.find(x => same(x.type.name, name));
    if (same(c.state.flagship, name)) return 'You fly one already.';
    if (!o) return 'No such hull. See: swap';
    return o.block || (P.order({ c: 'swap', type: o.type.name }) ? status(P) : 'That can’t be done now.');
  },
  sell(P, [name, n]) {
    const c = P.c;
    if (!c?.fleet()) return 'You have no fleet.';
    const mine = c
      .fleets()
      .flatMap(f => f.units)
      .filter(u => c.owns(u) && !u.dead && !c.isFlagship(u));
    if (!name) return 'Your ships (sell <type> [how many]):\n' + ([...new Set(mine.map(u => u.type))].map(t => `  ${t.name}: ${mine.filter(u => u.type === t).length} of them, ${t.num('Population_Value', 0)} population and ${n0(Math.min(...mine.filter(u => u.type === t).map(u => c.salePrice(u))))} credits each`).join('\n') || '  none but the flagship'); // prettier-ignore
    const list = mine.filter(u => same(u.type.name, name));
    if (!list.length) return same(c.state.flagship, name) ? "Your flagship can't be sold: swap her." : 'You have no such ship. See: sell';
    const had = c.state.credits;
    let sold = 0;
    for (const u of list.slice(0, Math.min(15, Math.max(1, +n || 1))))
      if (!c.saleBlock(u) && P.order({ c: 'sell', n: u.nid }) && u.dead) sold++; // (the host takes 20 orders a second)
    return sold
      ? `Sold ${sold} for ${n0(c.state.credits - had)} credits. Fleet ${c.population()} of ${c.popCap()} population.`
      : c.saleBlock(list[0]);
  },
  refit(P, [id]) {
    const c = P.c;
    if (!c) return 'First: start';
    if (id) return c.refitBlock(id) || (P.order({ c: 'refit', id }) ? `Done. ${refitText(id, refitGrade(c.state, id))}. ${n0(c.state.credits)} credits left.` : 'That can’t be done.'); // prettier-ignore
    return 'For every ship and squadron you own, now and later, in the battles your flagship is in. At a yard: refit <id>\n' + Object.entries(REFITS).map(([k, r]) => { const at = refitGrade(c.state, k); return `  ${k}: ${r.name}, grade ${at} of ${REFIT_COSTS.length}${at ? ` (${refitText(k, at)})` : ''}${refitCost(c.state, k) === null ? ', complete' : `. Next, ${n0(refitCost(c.state, k))} credits: ${refitText(k, at + 1)}`}`; }).join('\n'); // prettier-ignore
  },
  donate(P, [kind, n, ...to]) {
    const c = P.c,
      v = c?.gifts();
    if (!v) return 'First: start';
    if (!kind)
      return [
        v.project
          ? `project: your side saves for the ${v.project.name}, ${n0(v.project.have)} of ${n0(v.project.cost)} credits. What you give goes back to its fleets the sooner.${v.project.blocked ? ' (Its shipyard is not ready yet.)' : ''}`
          : 'project: your side is not saving for a superweapon now.',
        v.flagship
          ? `flagship: a ${label(db.type(v.flagship.type))} for a main fleet, ${n0(v.flagship.left)} of ${n0(v.flagship.cost)} paid.`
          : `flagship: a mega ship for a main fleet; ${v.choices.map(o => `${o.type} ${n0(o.cost)}`).join(', ') || 'none can be built now'}.`,
        `chest: ships for its fleets, which are at ${v.strength}% of full strength; ${n0(v.chest)} not spent yet.`,
        `world: a world's station, guns and garrison${v.worlds.length ? '; ' + v.worlds.map(w => `${world(g.planets[w.p])} ${n0(w.left)} not spent yet`).join(', ') : ''}.`,
        `Your side's treasury: ${n0(v.treasury)}. You have ${n0(c.state.credits)}. Given so far: ${n0(v.total)}${v.by.length ? ` (${v.by.map(b => `${b.name} ${n0(b.n)}`).join(', ')})` : ''}.`
      ].join('\n');
    if (kind === 'auto') {
      const keep = /^off$/i.test(n || '') ? null : Math.floor(+String(n).replace(/[,$]/g, ''));
      if (!P.order({ c: 'overflow', n: keep })) return no('donate auto <credits to keep>, or donate auto off');
      return keep === null ? 'Off.' : `Each payday, what you have over ${n0(keep)} credits goes to your side's war chest.`;
    }
    const amount = Math.floor(+String(n).replace(/[,$]/g, '')),
      name = to.join(' '),
      p = kind === 'world' ? lookup(name) : null;
    if (kind === 'world' && !p) return no(`You know of no world "${name}".`);
    if (!(amount >= GIFTS.least)) return no(`Give at least ${n0(GIFTS.least)} credits.`);
    if (!(c.state.credits >= amount)) return no('You don’t have that much.');
    const why = {
      project: !v.project
        ? 'Your side is not saving for a superweapon now.'
        : v.project.have >= v.project.cost
          ? 'It is paid for already.'
          : '',
      flagship: v.flagship
        ? name && !same(name, v.flagship.type)
          ? `Your side is paying for a ${v.flagship.type} first.`
          : ''
        : !v.choices.some(o => same(o.type, name))
          ? `Name one of: ${v.choices.map(o => o.type).join(', ') || 'none can be built now'}.`
          : '',
      world: p && !same(p.owner, c.faction) ? `${world(p)} is not your side's.` : '',
      chest: ''
    }[kind];
    if (why !== '') return no(why || 'Give to: project, flagship, chest or world.');
    const had = c.state.credits;
    return P.order({ c: 'donate', kind, n: amount, to: p ? p.index : name || null })
      ? `Given: ${n0(had - c.state.credits)} credits. ${n0(c.state.credits)} left.`
      : no('Not taken. See: donate');
  },
  pazaak(P, [n]) {
    const c = P.c;
    if (!c) return 'First: start';
    if (P.cards) return cards(P);
    const most = PZ.maxStake(c.state, g.time);
    if (!n)
      return `THIS IS GAMBLING. You can lose the whole stake, it buys your fleet nothing, and the house keeps ${PZ.TABLE.cut * 100}% of what you win, so in the long run it comes out ahead, not you. Nobody has to play.
First to three sets. Each turn draws you a card of 1 to 10; get nearer to 20 than the house without going over. You have four side cards for the whole match (+ or -), at most one a turn. Then "draw" (end the turn, another card comes next turn) or "stand" (keep your total). Leaving loses the stake.
You could stake up to ${n0(most)} now: pazaak <stake>. So far: ${c.state.pazaak ? `${c.state.pazaak.won} won, ${c.state.pazaak.lost} lost, ${n0(c.state.pazaak.net)} credits` : 'never played'}.`;
    const stake = Math.floor(+n);
    if (!(stake > 0)) return 'pazaak <stake>, in credits.';
    if (stake > most) return `At most ${n0(most)} now.`;
    if (!P.order({ c: 'stake', n: stake })) return 'The house won’t take that now.';
    P.cards = { m: PZ.newMatch(), stake };
    return cards(P);
  },
  card(P, [n, minus]) {
    const m = P.cards?.m;
    if (!m) return 'You are not at a table: pazaak';
    const i = +n - 1,
      had = m.hands[0][i];
    if (!had) return 'No such side card.\n' + cards(P);
    if (!PZ.playCard(m, i, /^(minus|-)/i.test(minus || ''))) return 'One side card a turn: now "draw" or "stand".';
    return cards(P);
  },
  draw: P => (P.cards ? (PZ.endTurn(P.cards.m), cards(P)) : 'You are not at a table: pazaak'),
  stand: P => (P.cards ? (PZ.endTurn(P.cards.m, true), cards(P)) : 'You are not at a table: pazaak'),
  modules: P => (P.c ? `Slots: ${(P.c.state.modules || []).map((m, i) => `${i}: ${m ? MODULES[m].name : 'empty'}`).join(', ')}\n` + Object.entries(MODULES).map(([id, m]) => `  ${id}: ${m.name} (${m.kind}), ${n0(moduleCost(P.c.state, id))} credits. ${m.text}`).join('\n') : 'First: start'), // prettier-ignore
  fit(P, [id, slot]) {
    if (/^\d+$/.test(id || '')) [id, slot] = [slot, id]; // (either way round)
    const block = P.c?.moduleBlock(id, +slot);
    return block || (P.order({ c: 'fit', id, slot: +slot }) ? 'Fitted.' : 'That can’t be done.');
  },
  perks: P => (P.c ? `Taken: ${P.c.state.perks.map(id => PERKS[id].name).join(', ') || 'none'}. To pick: ${Math.max(0, perksOwed(P.c.state))}\n` + Object.entries(PERKS).map(([id, p]) => `  ${id}: ${p.name}. ${p.text}${why(P.c.perkBlock(id))}`).join('\n') : 'First: start'), // prettier-ignore
  perk: (P, [id]) => P.c?.perkBlock(id) || (P.order({ c: 'perk', id }) ? 'Taken.' : 'That can’t be done.'),
  skills(P, [tree]) {
    const c = P.c;
    if (!c) return 'First: start';
    const text = o => `${o.name}: ${o.text}`;
    if (TREES[tree]?.tiers) return `${TREES[tree].name}. ${TREES[tree].text}\n` + TREES[tree].tiers.map((t, i) => `  tier ${i + 1}${c.state.skills?.[tree]?.length > i ? ' (taken: ' + t[c.state.skills[tree][i]].name + ')' : ''}: ${t.map((o, k) => `[${k}] ${text(o)}`).join('  or  ')}`).join('\n'); // prettier-ignore
    return `${c.pointsLeft()} points to spend. At most ${MAX_TREES} trees, each taken tier by tier: skill <tree> <option>. The whole of one: skills <tree>\n` + Object.entries(TREES).filter(([, t]) => t.tiers).map(([id, t]) => { const at = c.state.skills?.[id]?.length || 0, next = t.tiers[at]; return `  ${id}: ${t.name} (${at} of ${t.tiers.length}). ${t.text}${next ? ` Next: ${next.map((o, k) => `[${k}] ${text(o)}`).join(' or ')}` : ''}`; }).join('\n'); // prettier-ignore
  },
  skill: (P, [tree, option]) =>
    P.c?.skillBlock(tree, +option) || (P.order({ c: 'skill', tree, option: +option }) ? 'Taken.' : 'That can’t be done.'),
  respec: P => P.c?.respecBlock() || (P.order({ c: 'respec' }) ? 'Your points are free again.' : 'That can’t be done.'),
  powers: P => (P.c && officerPowers(P.c).map(o => `  ${o.id}: ${o.name}. ${o.text}${why(o.block)}${o.choices?.length ? ' Targets: ' + o.choices.map(q => `${q.target} (${q.name || q.label || ''})`).join(', ') : ''}`).join('\n')) || 'You have none; some skills give them.', // prettier-ignore
  power: (P, [id, target]) =>
    P.order({ c: 'power', id, target: target === undefined ? null : Number.isFinite(+target) ? +target : target })
      ? 'Done.'
      : 'That can’t be done now. See: powers',
  say(P, a) {
    const at = /^@/.test(a[0] || '') ? a[0].slice(1).toLowerCase() : '',
      where = P.battle ? 'battle' : 'map',
      to = { '': 'global', faction: 'faction', here: where, 'here-faction': where + 'Faction' }[at];
    if (!to) return 'say <text>, or say @faction, @here or @here-faction <text>';
    if (!P.c) return 'You need a commander first.';
    return P.order({ c: 'say', to, text: a.slice(at ? 1 : 0).join(' ') }) ? `Said [${CHANNELS[to].name}].` : 'Say what?';
  },
  name: (P, a) => (P.order({ c: 'name', text: a.join(' ') }) ? 'Done.' : 'No.'),
  fight: P =>
    P.battle && P.c && !seats.battles.view(P.c)?.leaving
      ? 'You are in the battle already. Type: battle'
      : P.order({ c: 'fight' })
        ? 'You are going in. It takes up to a minute to open. Type: wait 20'
        : 'There is no battle where your fleet is.',
  async warp(P) {
    // (right after `fight` the battle takes up to a minute to open: the order waits for it)
    for (let i = 0; i < 200 && !over(); i++) {
      if (P.see(() => P.order({ c: 'warp' }))) return 'Your fleet is jumping in.';
      const v = P.c && seats.battles.view(P.c);
      if (!v || (v.inside && P.battle?.shot && P.battle.pid !== null))
        return v ? 'Your fleet is in the battle.' : no('There is no battle where your fleet is. See: status');
      await sleep(400);
      P.gather();
    }
    return no('The battle has not opened yet. Type: wait 20, then warp');
  },
  leave: P => (P.order({ c: 'leave' }), 'Left. A fleet in it goes home as soon as it may.'),
  battle: P => battleView(P),
  async wait(P, [n]) {
    // looking more often only costs: a player ahead of their share of turns waits longer
    const ahead = P.turns > 10 + (g.time / 60) * PACE,
      least = P.battle ? (ahead ? 45 : 20) : ahead ? 150 : 45,
      // (all of a turn's waits together: an agent's shell gives up after three minutes)
      until = Math.min(P.began + (WAIT + 4) * 1000, Date.now() + Math.max(least, Math.min(WAIT, +n || 120)) * 1000),
      now = () => {
        const f = P.c?.fleet();
        return [P.battle?.id, P.battle ? 0 : !!battleNear(P), f?.leg ? 'under way' : f?.planet, P.c?.state.flagship, P.c?.yard()?.production?.space?.some(q => P.c.ordered(q)), P.c?.pointsLeft(), P.c && perksOwed(P.c.state), P.battle && fightMark(P.battle), P.called]; // prettier-ignore
      },
      WHY = ['the battle changed', 'a battle at your world', 'your fleet set out or arrived', 'your flagship', 'an order at the yard is finished', 'a skill point', 'a perk', 'the fight: contact, a ship badly hurt or lost, or the enemy thinned out', 'the host spoke'], // prettier-ignore
      was = now().map(String);
    let woke = '';
    while (Date.now() < until && !over()) {
      await sleep(400);
      P.gather();
      const at = now().findIndex((x, i) => String(x) !== was[i]);
      if (at < 0 || (P.battle && fightMark(P.battle) === 'opening' && String(P.called) === was.at(-1))) continue;
      woke = `(Back early: ${WHY[at]}.)\n`;
      break; // (talk and other news don't end it: they come with the next answer)
    }
    return woke + (P.battle ? battleView(P) : P.see(() => brief(P)));
  }
};
/** What in a battle is worth waking a waiting player for: contact, a ship of theirs badly hurt or gone, half the enemy gone. */
function fightMark(B) {
  if (!B.shot || B.pid === null) return 'opening';
  const ships = B.big(),
    mine = ships.filter(u => u.mine),
    foes = ships.filter(u => !u.friend);
  B.most = Math.max(B.most || 0, foes.length);
  B.met ||= mine.some(m => foes.some(f => Math.hypot(m.x - f.x, m.y - f.y) < 3000));
  return [
    mine.length,
    B.met,
    foes.length ? (foes.length <= B.most / 2 ? 'half' : '') : 'none',
    ...mine.map(u => (u.hull < 0.3 ? 2 : u.hull < 0.6 ? 1 : 0))
  ].join(',');
}
/** The state of things in a line or two, for `wait`. */
function brief(P) {
  const c = P.c;
  if (!c) return 'You have no commander yet. Type: start';
  const f = c.fleet(),
    at = f
      ? f.leg
        ? `under way to ${world(g.planets[f.dest ?? f.leg.b] || g.planets[f.leg.b])}`
        : `at ${world(g.planets[f.planet])}`
      : 'no fleet',
    n = (c.yard()?.production?.space || []).filter(q => c.ordered(q)).length;
  return [
    `Credits ${n0(c.state.credits)} (${c.firstPayday() !== null ? `first payday in ${clock(c.firstPayday())}: +${n0(c.nextPay())}, then ` : ''}+${n0(c.allowance())} every ${Math.round(fiscalCycleSeconds())} s) · experience ${n0(c.state.xp)} · fleet ${c.population()} of ${c.popCap()}, ${at}${n ? ` · ${n} on order` : ''}`, // prettier-ignore
    [!c.state.flagship && 'Your fleet is gone. For a new flagship: start, then place <type> <name>', c.pointsLeft() && `${c.pointsLeft()} skill points: skills`, perksOwed(c.state) > 0 && 'a perk to pick: perks'].filter(Boolean).join(' · '), // prettier-ignore
    shapeText(c),
    battleNear(P)
  ]
    .filter(Boolean)
    .join('\n');
}
for (const c of ['attack', 'move', 'guard', 'stop', 'ability', 'officer', 'reinforce', 'retreat'])
  COMMANDS[c] = (P, a) => battleOrder(P, c, a);
/** The card table: plays the house's turns until it is the player's again, and tells what happened. */
function cards(P) {
  const { m, stake } = P.cards,
    told = [];
  while (m.winner === null && (m.result !== null || m.turn === 1)) {
    if (m.result !== null) {
      told.push(
        `${m.result < 0 ? 'A tie, nobody’s set' : m.result ? 'The house takes the set' : 'You take the set'}: ${PZ.total(m, 0)} to ${PZ.total(m, 1)}.`
      );
      PZ.newSet(m);
      continue;
    }
    const move = PZ.houseMove(m);
    if (move.card >= 0) PZ.playCard(m, move.card, move.minus);
    told.push(`The house has ${PZ.total(m, 1)}${move.stand ? ' and stands' : ''}.`);
    PZ.endTurn(m, move.stand);
  }
  if (m.winner !== null) {
    P.cards = null;
    const won = m.winner === 0 && P.order({ c: 'paid' });
    told.push(
      `${PZ.total(m, 0)} to ${PZ.total(m, 1)}. ${won ? `YOU WIN the match and ${n0(stake * (1 - PZ.TABLE.cut))} credits` : `YOU LOSE the match and your ${n0(stake)} credits`}. You have ${n0(P.c.state.credits)}.`
    );
    return told.join('\n');
  }
  return `${told.join('\n')}${told.length ? '\n' : ''}Sets ${m.sets[0]} to ${m.sets[1]}, ${n0(stake)} credits on it. You have ${PZ.total(m, 0)}${PZ.total(m, 0) > PZ.TARGET ? ' (OVER 20: a minus card, or the set is lost)' : ''}; the house ${PZ.total(m, 1)}${m.stood[1] ? ', standing' : ''}. Side cards: ${m.hands[0].map((c, i) => `${i + 1}: ${c.kind}${c.n}`).join('  ') || 'none left'}${m.played ? ' (one played this turn)' : ''}. card <number> [minus] · draw · stand`;
}
const why = b => (b ? ` (${/^TEXT_/.test(b) ? db.t(b) || b : b})` : '');
function shipText(t) {
  return `${label(t)}, ${t.num('Population_Value', 0)} pop${t.num('Tactical_Health', 0) ? `, hull ${n0(t.num('Tactical_Health', 0))}, shield ${n0(t.num('Shield_Points', 0))}, speed ${t.num('Max_Speed', 0)}, combat ${n0(t.num('AI_Combat_Power', 0))}` : ', a squadron'}`;
}

// ---- the war's clock ------------------------------------------------------------------------------------------------------------------

/** What must hold in every war: no ship twice, none of two commanders, credits that are numbers. */
function check() {
  const at = new Map(),
    mine = new Map(),
    wrong = [];
  for (const f of g.fleets)
    for (const u of f.units) {
      if (u.nid == null) continue;
      if (at.has(u.nid)) wrong.push('one ship in two fleets: ' + u.type?.name);
      at.set(u.nid, f);
    }
  for (const c of game.seats.values()) {
    const s = c.state;
    if (!Number.isFinite(s.credits) || s.credits < 0) wrong.push(`${c.name}: credits ${s.credits}`);
    if (c.population() > c.popCap()) wrong.push(`${c.name}: ${c.population()} population of ${c.popCap()}`);
    for (const n of s.nids) {
      if (mine.has(n)) wrong.push('a ship of two commanders');
      mine.set(n, c);
      if (at.has(n) && !same(at.get(n).owner, c.faction)) wrong.push(`${c.name}: a ship in another faction's fleet`);
    }
  }
  return wrong;
}
/** An answer that says an order was refused: a wait after it is skipped, so that it is read at once. */
const no = text => ((refused = true), text);
let refused = false;
const WINNING = MINUTES
  ? `Whoever holds the most worlds at ${Math.floor(MINUTES / 60)}:${String(MINUTES % 60).padStart(2, '0')} of war wins.`
  : `A faction that holds ${Math.round(100 * WIN_SHARE)}% of all worlds wins the war.`;
const over = () => MINUTES > 0 && g.time >= MINUTES * 60;
const problems = new Set();
let last = performance.now(),
  owed = 0,
  stepping = false,
  stepMs = 0,
  behind = 0,
  lastCheck = 0;
const timer = setInterval(async () => {
  if (stepping || over()) return;
  stepping = true;
  try {
    const now = performance.now();
    owed += (now - last) / 1000;
    if (owed > 1) (behind += owed - 1), (owed = 1);
    last = now;
    while (owed >= war.GTICK) {
      const a = performance.now();
      await war.step();
      stepMs = stepMs * 0.98 + (performance.now() - a) * 0.02;
      owed -= war.GTICK;
    }
    seats.publish();
    if (now - lastCheck > 1000) {
      lastCheck = now;
      for (const w of check())
        if (!problems.has(w)) {
          problems.add(w);
          log({ problem: w });
          console.log('PROBLEM', w);
        }
    }
  } catch (e) {
    console.error('step failed:', e?.stack || e);
  } finally {
    stepping = false;
  }
}, 1000 / 60);
const told = console.error;
console.error = (...a) => {
  log({ error: a.map(x => x?.stack || String(x)).join(' ') });
  told(...a);
};

// ---- the saves, and the seat of whoever runs the playtest -------------------------------------------------------------------------

let savedAt = performance.now();
if (saveFile)
  setInterval(() => {
    if (stepping || performance.now() - savedAt < SAVE_EVERY) return;
    const began = performance.now(),
      s = war.save();
    if (!s) return; // (a script is in the middle of something: a moment later)
    savedAt = began;
    fs.writeFileSync(saveFile + '.tmp', JSON.stringify(s));
    fs.renameSync(saveFile + '.tmp', saveFile);
    log({ saved: Math.round(g.time), ms: Math.round(performance.now() - began) });
  }, 500);

const SIDES = { empire: 'EMPIRE', rebels: 'REBELALLIANCE', underworld: 'CRIMINALUNDERWORLD', cis: 'CIS' };
/** Seat `host`: it plays nothing, sees everything, and speaks as the host (never tell a side what it can't see itself). */
const HOSTING = {
  overview() {
    const worlds = {};
    for (const p of g.planets) if (playable(p) && !p.destroyed) worlds[side(p.owner)] = (worlds[side(p.owner)] || 0) + 1;
    return [
      `Era ${game.ai.era?.level}. Worlds: ${Object.entries(worlds).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', ')}.`, // prettier-ignore
      `Battles being fought by players: ${seats.battles.on.size}. The war is ${behind.toFixed(1)} s behind, ${stepMs.toFixed(1)} ms a step. Problems: ${[...problems].join('; ') || 'none'}.`,
      ...[...players.values()].map(P => {
        const c = P.c,
          f = c?.fleet();
        if (!c) return `  seat ${P.peer}: not started`;
        const at = !f ? 'no fleet' : f.leg ? `under way to ${world(g.planets[f.dest ?? f.leg.b])}` : `at ${world(g.planets[f.planet])}`;
        return `  seat ${P.peer} ${c.name}, ${side(c.faction)}: ${at}${P.battle ? ', IN BATTLE' : ''}, ${c.state.flagship ? label(db.type(c.state.flagship)) : 'no flagship'}, ${c.population()} of ${c.popCap()} pop, ${n0(c.state.credits)} credits, ${rankTitle(rankOf(c.state), c.faction)}, ${P.turns || 0} turns`;
      })
    ].join('\n');
  },
  goals: () =>
    Object.values(SIDES)
      .map(
        k =>
          `${side(k)}:\n${(game.ai.chains?.[k]?.checks || []).map(c => `  [${c.done ? 'x' : ' '}] ${c.label} (${c.done || c.need > 1 ? `${c.have} of ${c.need}` : 'not yet'}${!c.done && goalHeld(game.ai, c) ? `, held ${goalHeld(game.ai, c).map(clock).join(' of ')}` : ''})`).join('\n')}`
      )
      .join('\n'),
  say(text) {
    const [, to, rest] = /^@(\w+)\s+(.*)$/s.exec(text) || [null, null, text],
      k = to && SIDES[to.toLowerCase()];
    if (to && !k)
      return `No such side. One of: ${Object.keys(SIDES)
        .map(s => '@' + s)
        .join(' ')}`;
    if (!rest?.trim()) return 'say <text>';
    if (rest.length > 200) return `Too long by ${rest.length - 200} characters: 200 at most. Not said.`;
    return seats.say('host', k ? { c: 'say', text: rest, to: 'faction', side: k } : { c: 'say', text: rest }, true) ? 'Said.' : 'Not said.';
  },
  tell(text) {
    const [, n, rest] = /^(\d+)\s+(.+)$/s.exec(text) || [],
      P = players.get(+n);
    if (!P) return 'tell <seat> <text>';
    P.called = (P.called || 0) + 1;
    P.tell(`THE HOST SAYS [only to you]: ${rest.slice(0, 600)}`);
    return `Told seat ${n}.`;
  }
};

process.on('uncaughtException', e => console.error('uncaught:', e));
process.on('unhandledRejection', e => console.error('unhandled:', e));

for (let i = 1; i <= SEATS; i++) new Player(i);

const server = http.createServer((req, res) => {
  const send = (code, text) => {
    res.writeHead(code, { 'content-type': 'text/plain; charset=utf-8' });
    res.end(text + '\n');
  };
  if (req.headers.origin) return send(403, 'no');
  if (req.method === 'GET') {
    const n = {};
    for (const p of g.planets) if (playable(p) && !p.destroyed) n[p.owner] = (n[p.owner] || 0) + 1;
    return send(200, JSON.stringify({ time: Math.round(g.time), era: g.warEra, stepMs: +stepMs.toFixed(2), behind: +behind.toFixed(1), battles: seats.battles.on.size, dropped: seats.battles.dropped, problems: [...problems], worlds: n, players: [...game.seats.values()].map(c => ({ name: c.name, faction: c.faction, xp: c.state.xp, credits: Math.round(c.state.credits), pop: c.population(), flagship: c.state.flagship })) })); // prettier-ignore
  }
  if (req.url === '/host') {
    let line = '';
    req.on('data', d => (line = (line + d).slice(0, 2000)));
    req.on('end', () => {
      const [, c, rest] = /^\s*(\w+)\s*(.*)$/s.exec(line) || [];
      let answer;
      try {
        answer = Object.hasOwn(HOSTING, c || '')
          ? HOSTING[c](rest.trim())
          : 'overview · goals · say <text> · say @empire|@rebels|@underworld|@cis <text> · tell <seat> <text>';
      } catch (e) {
        console.error('command failed:', line, e);
        answer = 'The table broke on that. It has been noted.';
      }
      log({ seat: 'host', war: Math.round(g.time), command: line.trim(), answer });
      send(200, `[${clock(g.time)}] ${answer}`);
    });
    return;
  }
  const P = players.get(+req.url.slice(1));
  if (!P) return send(404, 'no such seat');
  let body = '';
  req.on('data', d => (body = (body + d).slice(0, 2000)));
  req.on('end', async () => {
    const began = Date.now(),
      texts = [];
    P.turns = (P.turns || 0) + 1;
    P.began = began;
    // (a ; in talk is only talk: it parts commands when a command follows)
    const lines = [];
    for (const part of body.trim().split(/\s*;\s*/)) {
      if (lines.length && !Object.hasOwn(COMMANDS, part.split(/\s+/)[0].toLowerCase()) && /^(say|name)\b/i.test(lines.at(-1)))
        lines[lines.length - 1] += '; ' + part;
      else if (part) lines.push(part);
    }
    let failed = false;
    for (const line of lines.slice(0, MOST)) {
      const [c, ...a] = line.split(/\s+/),
        name = c.toLowerCase();
      try {
        const run = Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : null;
        // (`wait` looks through its own eyes each time: nothing may stay changed while it sleeps)
        const slow = ['wait', 'warp', 'attack', 'move', 'guard', 'stop', 'ability', 'officer', 'reinforce', 'retreat'].includes(name);
        if (name === 'wait' && failed) {
          texts.push('(No wait: an order before it was refused.)');
          continue;
        }
        refused = false;
        texts.push(!run ? `No command "${c}". Type: help` : slow ? await run(P, a) : P.see(() => run(P, a)));
        failed ||=
          refused ||
          /can’t be done|^Your fleet must|^You have no fleet|^No such|^There is no|^This yard doesn’t|^You know of no/.test(texts.at(-1));
      } catch (e) {
        console.error('command failed:', line, e);
        texts.push('The table broke on that. It has been noted.');
      }
    }
    if (lines.length > MOST) texts.push(`NOT DONE, a turn takes ${MOST} commands: ${lines.slice(MOST).join('; ')}`);
    const clock = `${Math.floor(g.time / 60)}:${String(Math.floor(g.time % 60)).padStart(2, '0')}`;
    let text = `[${clock}, turn ${P.turns}] ` + texts.join('\n');
    if (over()) text += '\n\nTHE PLAYTEST IS OVER. The war has stopped. Give no more commands: write your report.';
    P.gather();
    const all = P.news.splice(0),
      late = new Set(all.slice(-8)),
      news = all.filter(x => late.has(x) || x.startsWith('THE HOST SAYS')); // the latest will do, but for what they are asked
    if (news.length) text += '\nNEWS\n' + news.map(x => '  ' + x).join('\n');
    log({
      seat: P.peer,
      name: P.c?.name,
      war: Math.round(g.time),
      turn: P.turns,
      command: body.trim(),
      ms: Date.now() - began,
      answer: text
    });
    send(200, text);
  });
});
server.listen(PORT, '127.0.0.1', () => {
  console.log(`the table is ready on ${PORT}`);
  console.log(
    `watch: play.html?mode=galactic&campaign=GalacticConquest_Grand_Empire&war&autostart&watch&warhost=playtest&lobby=http://localhost:${door.port}`
  );
});
process.on('SIGINT', () => (clearInterval(timer), seats.battles.stop(), process.exit(0)));
