// Galactic War fork (GPL-3.0-or-later): a page in somebody's hosted war (the host's side is war/warseats.mjs).
//
// play.html?mode=galactic&war&autostart&warhost=ROOM&lobby=ADDRESS opens the same galaxy map as a war played alone, with three
// things put in place of the war itself (galactic.js, the "warLink" hooks):
//   game.net        this link. The map's own orders go to it, and nothing on the page moves the galaxy on
//   game.ai         a picture of the Global AI's state: only what the map draws
//   game.commander  a commander whose actions are sent to the host. What they change is shown at once and set right by the next
//                   update, about half a second later
//
// The host may ask for a password (roompassword.js: it never leaves this page). It is kept in the page's memory only, for coming back.
//
// With &watch (and &name=<what to be called>) it only watches (decision 336): the whole map without fog, no commander, and a look into the battles players fight.
//
// Between updates fleets under way are moved along their lanes here, so the map stays smooth.
import { foughtText } from './multiside.js';
import { NetSession } from '../../net.js';
import { startRoomLogin } from '../../roompassword.js';
import { askWarPassword } from './warpassword.js';
import { db } from '../../gamedata.js';
import { reconcileGalaxy } from '../campaignreplica.js';
import { CampaignSubscriber } from '../campaignstream.js';
import { stepVisibility } from '../galacticfog.js';
import { faceToShare, learnFace } from './avatar.js';
import { Commander, typeLabel } from './commander.js';
import { unpackArgs, unpackFleets } from './seatwire.js';
import { SeatBattle } from './seatbattle.js';
import { WarChat } from './warchat.js';
import { WAR_NOTICES } from './notices.js';
import { studyCard } from './study.js';
import { matchMissions } from './omens.js';

const key = x => String(x || '').toUpperCase();
const LOGIC_FPS = 30;
const RETRY = 3000, // milliseconds between tries to get back in
  PATIENCE = 6000; // how long a picked flagship may take before the picker comes back

/**
 * This browser's token for its seat in a war. It is made from the war's code and a secret that stays here, so a host can't use it to
 * play as this player in another war. `player` tells several players on one browser apart (the link's &player=).
 */
async function seatToken(room, player = '') {
  const bytes = new TextEncoder().encode(room + ':' + browserSecret(player));
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))]
    .slice(0, 16)
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
}
function browserSecret(player) {
  const at = 'gw.seat' + (player ? '.' + player : '');
  let token = null;
  try {
    token = localStorage.getItem(at);
  } catch {}
  if (token) return token;
  token = [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');
  try {
    localStorage.setItem(at, token);
  } catch {}
  return token;
}

/** The player's commander on this page. The host has the real one. */
export class SeatCommander extends Commander {
  constructor(game, link) {
    super(game);
    this.link = link;
  }
  /** Sends an order. True, so what asked for it goes on. */
  send(o) {
    this.link.send({ k: 'war-order', o });
    return true;
  }
  /** Does it here as the host will, and sends it. */
  both(done, o) {
    if (done) this.send(o);
    return done;
  }
  /** The host's word on the commander. The state object stays the same one: open windows hold it. */
  sync(seat) {
    if (!seat) return;
    const s = this.state,
      mark = x =>
        [x.flagshipNid, x.nids?.length, x.report, x.credits > 0, Object.values(x.powers || {}).join(), x.modules?.join()].join('|'),
      was = mark(s),
      avatar = this.synced ? s.avatar : seat.avatar;
    for (const k of Object.keys(s)) if (!Object.hasOwn(seat, k)) delete s[k];
    Object.assign(s, structuredClone(seat), { avatar });
    if (!this.synced) this.avatarSent = avatar;
    this.synced = true;
    if (s.flagship) this.placing = 0;
    if (mark(s) !== was) this.changed?.();
  }

  // ---- what the player does ----
  place(type) {
    const s = this.state;
    this.placing = performance.now();
    return this.send({ c: 'place', faction: this.faction, type: type.name, name: s.name, story: s.description, avatar: s.avatar });
  }
  queue(p, type) {
    return this.both(super.queue(p, type), { c: 'build', p: p.index, type: type.name });
  }
  cancel(p, item) {
    return this.both(super.cancel(p, item), { c: 'cancel', p: p.index, id: item.orderId });
  }
  rush(p, item) {
    return this.both(super.rush(p, item), { c: 'rush', p: p.index, id: item.orderId });
  }
  setOverflow(n) {
    return this.both(super.setOverflow(n), { c: 'overflow', n });
  }
  hiredFleets() {
    return this.link.state?.personal.hired || 0;
  }
  swap(type) {
    const o = this.swapOptions().find(x => x.type === type);
    return !!o && !o.block && this.send({ c: 'swap', type: type.name });
  }
  refit(id) {
    return this.both(super.refit(id), { c: 'refit', id });
  }
  megaCensus() {
    return this.link.state?.personal.megas || super.megaCensus();
  }
  gifts() {
    return this.link.state?.personal.gifts || null;
  }
  missions() {
    return this.link.state?.personal.missions || null;
  }
  donate(kind, n, target = null) {
    if (!(this.state.credits >= n)) return { why: 'You don’t have that much.' };
    this.send({ c: 'donate', kind, n, to: target });
    return { sent: true }; // (the host's word follows)
  }
  sell(record) {
    return this.both(super.sell(record), { c: 'sell', n: record?.nid });
  }
  setScout(record) {
    return this.both(super.setScout(record), { c: 'scout', n: record?.nid ?? null });
  }
  fitModule(id, slot) {
    return this.both(super.fitModule(id, slot), { c: 'fit', id, slot });
  }
  removeModule(slot) {
    return this.both(super.removeModule(slot), { c: 'unfit', slot });
  }
  pickPerk(id) {
    return this.both(super.pickPerk(id), { c: 'perk', id });
  }
  pickSkill(tree, option) {
    return this.both(super.pickSkill(tree, option), { c: 'skill', tree, option });
  }
  respec() {
    return this.both(super.respec(), { c: 'respec' });
  }
  setName(name) {
    const done = super.setName(name);
    if (done && this.state.id) this.send({ c: 'name', text: this.state.name });
    return done;
  }
  setDescription(text) {
    const story = super.setDescription(text);
    if (this.state.id) this.send({ c: 'story', text: story });
    return story;
  }
  /** At the card table (pazaakui.js): the stake, and a won match's pay. */
  staked(n) {
    this.send({ c: 'stake', n });
  }
  paid() {
    this.send({ c: 'paid' });
  }

  /** The others get to see an uploaded portrait: once after each time the page has joined, and when it changes (decision 351). */
  shareFace() {
    const s = this.state,
      { session } = this.link;
    if (!s.id || (this.faceSent?.session === session && this.faceSent.ref === s.avatar)) return;
    if (performance.now() - (this.faceAt ?? -Infinity) < 4000) return;
    this.faceAt = performance.now();
    const { avatar: ref } = s;
    this.faceSent = { session, ref };
    if (ref)
      faceToShare(ref)
        .then(url => url && this.link.session === session && this.send({ c: 'face', ref, url }))
        .catch(() => {});
  }

  // ---- time: the host's; here only what is on the screen ----
  update() {
    if (this.link.watch) return;
    const s = this.state;
    if (s.id && s.avatar !== this.avatarSent) this.send({ c: 'avatar', ref: (this.avatarSent = s.avatar) });
    this.shareFace();
    this.syncButton();
    if (!s.flagship && !(this.placing && performance.now() - this.placing < PATIENCE)) this.offer();
  }
}

class NeedsPassword extends Error {
  constructor(wrong) {
    super('password');
    this.wrong = wrong;
  }
}

const FACTION_LABELS = { EMPIRE: 'Empire', REBELALLIANCE: 'Rebels', CRIMINALUNDERWORLD: 'Consortium', CIS: 'CIS' };

export class SeatLink {
  constructor(game, room) {
    this.game = game;
    this.room = room;
    this.host = false;
    this.watch = typeof location !== 'undefined' && new URLSearchParams(location.search).has('watch');
    this.lastEvent = 0;
    // what the galaxy map asks of a multiplayer game (galacticnet.js GalacticNet, netgame.js Lockstep)
    this.lock = {
      command: cmd =>
        cmd?.c === 'move' &&
        this.send({ k: 'war-order', o: { c: 'move', f: cmd.f, to: cmd.to, slot: cmd.slot, path: cmd.path, pass: cmd.pass } }),
      say: (text, to, side) => this.send({ k: 'war-order', o: { c: 'say', text, to, side } }),
      // (the host saves its war; its speed and pause are its own)
      campaignStream: { requestSave: () => Promise.reject(new Error('The war is saved by its host.')) },
      setSpeed() {},
      togglePause() {},
      bc() {},
      stalls: []
    };
  }

  send(m) {
    this.session?.send(0, m);
  }

  // ---- the connection ----

  /** Joins; resolves with the first picture of the galaxy. Later connections (the host was gone for a while) go on from there. */
  async connect() {
    for (;;) {
      try {
        return await this.enter();
      } catch (e) {
        if (!(e instanceof NeedsPassword)) throw e;
        this.password = await askWarPassword(e.wrong);
        if (this.password) continue;
        this.stopped = true;
        throw new Error('This war has a password.');
      }
    }
  }
  async enter() {
    const session = (this.session = new NetSession()),
      params = new URLSearchParams(location.search),
      hello = {
        k: 'hello',
        war: 1,
        watch: this.watch || undefined,
        name: (this.watch && params.get('name')) || undefined,
        token: await seatToken(this.room, params.get('player') || ''),
        // the launcher's marks of our code and mod: the host's must be the same (war/version.mjs)
        build: params.get('build') || undefined,
        mod: params.get('modmark') || undefined
      };
    // each message has its number: while a direct connection opens they come to the host by two ways (war/battlerelay.mjs inOrder)
    const send = session.send.bind(session);
    let sent = 0;
    session.send = (to, m) => send(to, { ...m, _o: ++sent });
    let login = this.password ? await startRoomLogin(this.password) : null;
    await session.connect(this.room, { host: false, name: 'Player' });
    return new Promise((resolve, reject) => {
      let welcome = null,
        joined = false;
      const sub = new CampaignSubscriber(
        m => session.send(0, m),
        state => {
          if (this.session !== session) return;
          joined = true;
          this.show(state);
          resolve(welcome);
        }
      );
      session.on('message', (from, m) => {
        if (this.session !== session || !m) return;
        if (m.k === 'campaignState') sub.receive(m);
        else if (/^battle(-|$)/.test(m.k)) this.battle?.hear(m);
        // (a direct connection has opened: the host hears that nothing is left on the relay, and changes over; war/directlink.mjs)
        else if (m.k === 'war-fence') send(0, { k: 'war-fence' });
        else if (m.k === 'war-face') learnFace(m.ref, m.url, m.id);
        else if (m.k === 'war-welcome') {
          welcome = this.welcome = m;
          this.lastEvent = 0;
        } else if (m.k === 'password') {
          session.off('away', lost);
          session.off('closed', lost);
          session.close();
          reject(new NeedsPassword(!!m.wrong));
        } else if (m.k === 'challenge' && login) {
          const proof = login.finish(m.response);
          login = null;
          session.send(0, { ...hello, proof }); // (an empty one is a wrong password)
        } else if (m.k === 'refuse') {
          if (m.again) {
            why = String(m.why);
            return lost();
          }
          this.stopped = true;
          if (this.battle?.current) this.battle.current.over = false; // (nothing stays over the map)
          this.battle?.lost();
          if (this.live) this.notice(String(m.why || 'The host refused.'), 'Play here');
          reject(new Error(String(m.why || 'refused')));
        }
      });
      // (net.js would resume by itself, which our host doesn't know: whoever comes back joins anew, with the same token)
      let gone = false,
        why = '';
      const lost = reason => {
        if (gone || this.session !== session || this.stopped) return;
        gone = true;
        session.close();
        this.battle?.lost();
        if (!joined) reject(new Error(why || 'The host is gone.'));
        else if (this.live) this.again(why || reason);
      };
      session.on('away', lost);
      session.on('closed', lost);
      session.send(0, { ...hello, login: login?.login });
    });
  }
  /** The host is gone: the map stays, and tries again until it is back. */
  again(why) {
    const say = more => this.notice(`The connection to the war is lost${more ? ` (${more})` : ''}. Trying again...`);
    say(why);
    const retry = () => {
      if (this.stopped) return;
      this.connect()
        .then(() => {
          this.notice('');
          this.told('Back in the war.');
        })
        .catch(e => {
          say(e.message);
          setTimeout(retry, RETRY);
        });
    };
    setTimeout(retry, RETRY);
  }
  told(text) {
    if (this.live) this.say('WAR_LINK', text);
  }
  /**
   * A notice that stays, as the map stands still while it holds: '' takes it away. `button` reloads the page, which
   * joins again as the same player.
   */
  notice(text, button = '') {
    this.noticeBox?.remove();
    this.noticeBox = null;
    if (!text || typeof document === 'undefined') return;
    const box = (this.noticeBox = document.createElement('div'));
    box.className = 'war-notice';
    box.setAttribute('role', 'alert');
    box.style.cssText =
      'position:fixed;left:50%;top:18%;transform:translateX(-50%);z-index:60;max-width:80vw;padding:12px 18px;' +
      'display:flex;gap:14px;align-items:center;background:rgba(8,14,26,.94);border:1px solid #5b7bc0;color:#dfe8fb;font:14px/1.4 Arial,sans-serif';
    box.append(text);
    if (button) {
      const b = document.createElement('button');
      b.textContent = button;
      b.style.cssText =
        'padding:6px 14px;background:#16233f;border:1px solid #c9a227;color:#f3e6b0;font:inherit;cursor:pointer;white-space:nowrap';
      b.onclick = () => location.reload();
      box.append(b);
    }
    document.body.append(box);
  }
  /** A line on the screen for some seconds. */
  say(id, text) {
    this.game.showScreenText({ id, textId: '', text, duration: 9, variable: '', remove: false, teletype: true, color: '' });
  }
  stop() {
    this.stopped = true;
    this.live = false;
    this.battle?.lost();
    this.notice('');
    this.session?.close();
  }

  // ---- the page's start ----

  /** The galaxy the page starts with, as if from a save. */
  prepare() {
    const { setup, faction } = this.welcome;
    this.side = key(faction || 'Empire');
    Object.assign(this.game.setup, {
      campaign: setup.campaign,
      seed: setup.seed,
      faction: null,
      restore: this.snapshot(this.state, this.welcome.fog[this.side])
    });
  }
  get faction() {
    return db.faction(this.side)?.name;
  }
  /** Where a war played alone makes its commander and its Global AI. */
  install() {
    const { game } = this;
    this.holdings();
    if (this.watch) game.galaxy.observer = true; // (the engine's own word for a map without fog)
    game.ai = { g: game.galaxy, game, time: 0, invalidate() {}, dispose() {}, reconcile: async () => {} };
    game.warZones = { zones: new Map(), at: p => [...game.warZones.zones.values()].find(z => z.p === p) || null };
    this.commander = game.commander = new SeatCommander(game, this);
    this.battle = game.mpBattles = new SeatBattle(this);
    this.war();
  }
  holdings() {
    for (const p of this.game.galaxy.planets) p.warHoldings = this.welcome.holdings[p.index] || 0;
  }
  begin() {
    this.live = true;
    this.chat ||= new WarChat({
      say: this.lock.say,
      sides: this.watch ? Object.keys(FACTION_LABELS).map(k => [k, FACTION_LABELS[k]]) : null,
      back: () => this.battle?.current?.frame?.contentWindow?.focus(),
      // (the map is silent while a battle covers it)
      sound: () => (this.battle?.current?.frame?.contentWindow?.game || this.game).audio?.play?.('GUI_Common_Chat_Receive')
    });
    this.at = performance.now();
    this.show(this.state);
  }

  // ---- the stream ----

  snapshot(state, visibility) {
    const { galaxy } = state.common;
    return { ...galaxy, fleets: unpackFleets(galaxy.fleets), humans: [], visibility };
  }
  show(state) {
    const before = this.state;
    this.state = state;
    if (!this.live) return;
    const { game } = this,
      g = game.galaxy,
      flying = !!this.commander.fleet()?.leg;
    if (before === state || state.common.galaxy !== before?.common.galaxy) reconcileGalaxy(game, this.snapshot(state, g.visibility));
    this.debris();
    this.war();
    if (!flying && this.commander.fleet()?.leg) game.audio?.play?.('Galactic_Fleet_Hyperspace');
    for (const e of state.personal.events)
      if (e.id > this.lastEvent) {
        this.lastEvent = e.id;
        try {
          this.news(e);
        } catch (error) {
          console.error('war news', e, error);
        }
      }
    // (after the news, which may have logged them already)
    const log = JSON.stringify(state.common.war.log || {}) + game.me;
    if (log !== this.logged) {
      this.logged = log;
      matchMissions(game, state.common.war.log);
    }
    game.hudTimer = 0;
  }
  /** A world destroyed since, or before this page came: its debris takes its place (on the host's galaxy the engine's own call does that). */
  debris() {
    const { game } = this;
    this.gone ||= new Set();
    for (const p of game.galaxy.planets)
      if (p.destroyed && !this.gone.has(p.index)) {
        this.gone.add(p.index);
        Promise.resolve(game.planetDestroyed?.(p)).catch(error => console.error('debris', p.name, error));
      }
  }
  /** The war's own part, over the engine's galaxy. */
  war() {
    const { game } = this,
      g = game.galaxy,
      { war } = this.state.common,
      { seat, canCall, chain } = this.state.personal,
      set = (field, v) => (v === null || v === undefined ? delete g[field] : (g[field] = v));
    set('warEra', war.era);
    set('warSealed', war.sealed);
    set('warVeiled', war.veiled);
    for (const [k, v] of Object.entries(war.ai)) v === null ? delete game.ai[k] : (game.ai[k] = structuredClone(v));
    // (our own side's goals in full; of the others only how far they are)
    if (chain && game.ai.chains) game.ai.chains[key(this.commander.faction)] = structuredClone(chain);
    for (const [p, n] of Object.entries(war.rates || {})) if (g.planets[p]) g.planets[p].warHoldings = n;
    for (const p of g.players || []) p.home = war.homes?.[p.faction] ?? p.home; // (not in the galaxy's own snapshot)
    studyCard(game.ai.study);
    game.warZones.zones = new Map(war.zones.map(z => [z.id, { ...z }]));
    this.canCall = canCall;
    const had = this.commander.state.flagship;
    this.commander.sync(seat);
    // a fleet takes the field: the map goes to it
    if (!had && this.commander.fleet()?.planet >= 0) game.focusPlanet(this.commander.fleet().planet);
    this.battle.sync(this.state.personal.battle || null);
    // (what changes all the time doesn't draw an open panel anew)
    const { gifts: given, missions } = this.state.personal,
      gifts = JSON.stringify([
        {
          ...given,
          treasury: 0,
          strength: 0,
          project: given?.project && { ...given.project, have: Math.round((50 * given.project.have) / given.project.cost) }
        },
        missions?.map(m => ({ ...m, left: 0, part: !!m.part }))
      ]);
    if (gifts !== this.gifts) {
      this.gifts = gifts;
      this.commander.changed?.();
    }
    g.warOthers = new Map(war.players.filter(p => p.id !== this.welcome.id).flatMap(p => p.nids.map(n => [n, p])));
    // whose fleets are on their way out of a battle (decision 355): ours and our side's, or everyone's for who only watches
    g.warLeaving = war.players.filter(p => Number.isInteger(p.leaving) && (this.watch || key(p.faction) === key(this.commander.faction)));
    const who = JSON.stringify(war.players.map(p => [p.id, p.name, p.faction, p.online, p.avatar]));
    if (who !== this.who) {
      this.who = who;
      this.commander.changed?.();
    }
  }
  /** Everyone with a commander in this war, those who are here first: { name, faction, online, me, ally, at }. */
  players() {
    const g = this.game.galaxy,
      mine = key(this.commander.faction),
      place = f => (!f ? 'no fleet' : f.leg ? 'in transit' : db.t(g.planets[f.planet]?.type.str('Text_ID')) || '');
    return this.state.common.war.players
      .map(p => {
        const ally = key(p.faction) === mine;
        return {
          name: p.name || 'Commander',
          faction: p.faction,
          avatar: p.avatar,
          online: p.online,
          me: p.id === this.welcome.id,
          ally,
          at: ally ? place(g.fleets.find(f => f.units.some(u => p.nids.includes(u.nid)))) : '' // (where an enemy is, their fleets tell)
        };
      })
      .sort((a, b) => b.online - a.online || b.ally - a.ally || a.name.localeCompare(b.name));
  }
  news({ kind, args }) {
    const { game } = this,
      g = game.galaxy,
      side = f => db.t(db.faction(f)?.str('Text_ID')) || f;
    if (kind === 'notice') WAR_NOTICES.includes(args[0]) && game[args[0]]?.(...unpackArgs(g, args.slice(1)));
    else if (kind === 'said') {
      const [who, text, { ch, by, side: of, p, host }] = args,
        at = p === undefined ? '' : db.t(g.planets[p]?.type.str('Text_ID')) || '';
      // (who watches hears every channel, so it says whose it was, and which battle's)
      const told = this.watch ? [of && FACTION_LABELS[of], at].filter(Boolean).join(', ') : '';
      this.chat?.add(who, text, { ch, of: told, host, mine: host ? this.watch : by === this.welcome.id });
    } else if (this.watch && kind === 'came') this.chat.add('', `${args[0]} has joined the war (${side(args[1])}).`);
    else if (kind === 'came') this.say('WAR_PLAYER', `${args[0]} has joined the war (${side(args[1])}).`);
    else if (kind === 'refused') {
      if (args[0] === 'place') this.commander.placing = 0;
      game.audio?.play?.('GUI_Bad_Sound');
    } else if (kind === 'built') {
      const type = db.type(args[0]);
      if (!type) return;
      game.eventSound(type.str('SFXEvent_Build_Complete'), { lane: this.commander.lane });
      const [, p, comes] = args,
        at = p === undefined ? '' : db.t(g.planets[p]?.type.str('Text_ID')) || '';
      game.message?.(
        `${typeLabel(type)} produced${!at ? '' : comes === 'alone' ? ` at ${at}` : comes === 'later' ? `. It waits at ${at} until your fleet has arrived` : comes ? `. It joins your fleet from ${at}` : `. It waits at ${at}: no free way to your fleet`}`
      );
    } else if (kind === 'broken') {
      const at = db.t(g.planets[args[0]]?.type.str('Text_ID')) || '';
      this.say('WAR_BATTLE', `The battle at ${at} broke off. It waits on the map again.`);
    } else if (kind === 'fought') {
      const [p, had, left, who, after] = args,
        at = db.t(g.planets[p]?.type.str('Text_ID')) || '';
      this.say(
        'WAR_FOUGHT',
        foughtText(at, had, left, who, f => db.t(db.faction(f)?.str('Text_ID')) || f, after)
      );
    }
  }

  // ---- every frame ----

  pump() {
    if (!this.live) return;
    const { game } = this,
      g = game.galaxy,
      now = performance.now(),
      dt = Math.min(1, (now - this.at) / 1000) * (this.state.common.war.speed ?? 1),
      frames = dt * LOGIC_FPS;
    this.at = now;
    // another side was picked on the start screen: the map shows what that side knows
    if (key(game.me) !== this.side) {
      this.side = key(game.me);
      g.visibility = structuredClone(this.welcome.fog[this.side] || null);
    }
    if (this.session?.connected) {
      g.time += dt;
      for (const f of g.fleets) glide(f, frames);
    }
    stepVisibility(g, game.me, frames);
    this.commander.update();
  }
}

/** Moves a fleet on along its lane, never past the end: arriving is the host's to say. */
function glide(f, frames) {
  const L = f.leg;
  if (!L || !(L.speed > 0)) return;
  const whole = Math.hypot(L.to[0] - L.from[0], L.to[1] - L.from[1], L.to[2] - L.from[2]);
  L.t = Math.min(whole / L.speed, (L.t || 0) + frames);
  f.pos = L.from.map((v, i) => v + L.dir[i] * L.speed * L.t);
}

/** Before the galaxy map loads (galactic.js start): joins, and has the page start from the host's galaxy. */
export async function openWarSeat(game) {
  game.progress('Joining the war', 0);
  const link = (game.warLink = game.net = new SeatLink(game, game.setup.warHost));
  await link.connect();
  link.prepare();
}
