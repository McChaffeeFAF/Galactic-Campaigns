// Galactic War fork (GPL-3.0-or-later): a battle of a hosted war on the page of a player who fights it (DESIGN.md §6 decision 309).
// The host's side is war/seatbattles.mjs.
//
// The battle opens over the galaxy map, in a frame of its own, as the engine's multiplayer battles do (galacticmpbattle.js). The map
// stays connected behind it. What the battle's network says goes over the war's own connection, marked with the battle's number.
//
// On the map a small box asks whether to fight, as long as the fleet is where a battle waits or is being fought.
import { fleetPanesBottom, storyTextBottom } from './sandboxzones.js';
import { MpBattles } from '../galacticmpbattle.js';
import { db } from '../../gamedata.js';

const ASK_AGAIN = 1000; // milliseconds

/** The war's connection as the battle's network sees it (net.js NetSession). */
class BattleWire {
  constructor(link, id, me) {
    Object.assign(this, { link, battle: id, id: me, host: false, connected: true, handlers: {} });
  }
  on(ev, fn) {
    (this.handlers[ev] ||= []).push(fn);
    return () => this.off(ev, fn);
  }
  off(ev, fn) {
    this.handlers[ev] = (this.handlers[ev] || []).filter(f => f !== fn);
  }
  emit(ev, ...a) {
    for (const fn of [...(this.handlers[ev] || [])]) fn(...a);
  }
  send(to, m) {
    if (this.connected) this.link.send({ k: 'battle', id: this.battle, m });
  }
  sendFast(to, m) {
    this.send(to, m);
  }
  broadcast(m) {
    this.send(0, m);
  }
  linkMode() {
    return 'relay';
  }
  close() {
    this.connected = false;
    this.handlers = {};
  }
}

export class SeatBattle extends MpBattles {
  constructor(link) {
    super(link.game);
    this.link = link;
    // The browser gives a page sound once it was clicked, and a battle's frame counts as a page of its own: pass it on.
    globalThis.addEventListener?.('pointerdown', () => this.sound(), true);
    this.view = null; // what the host says of the battle the fleet is at (seatbattles.mjs view)
  }
  order(c, n) {
    this.link.send({ k: 'war-order', o: { c, n } });
  }

  // ---- from the host -------------------------------------------------------------------------------------------------------

  hear(m) {
    const b = this.current;
    if (m.k === 'battle-open') this.open(m);
    else if (b?.id !== m.id) return;
    else if (m.k === 'battle') {
      if (m.m?.k === 'war-officers') b.wire.officers = m.m; // (the battle's page looks here: seatofficer.js)
      if (m.m?.k === 'war-tally') b.wire.tally = m.m.rows; // (and here: roster.js)
      if (m.m?.k === 'war-roster') b.wire.roster = m.m.list;
      b.wire.emit('message', 0, m.m);
    } else if (m.k === 'battle-over') this.ended(b);
    else if (m.k === 'battle-shut') this.close();
  }
  open({ id, p, me }) {
    this.close();
    const wire = new BattleWire(this.link, id, me),
      b = (this.current = { id, p, wire, mode: 'space', local: true, over: false, frame: null, setup: null }),
      ask = () => wire.send(0, { k: 'sh-hello' }),
      off = wire.on('message', (from, m) => {
        if (m?.k !== 'sh-setup' || this.current !== b) return;
        off();
        clearInterval(b.asking);
        b.setup = {
          ...m.setup,
          direct: true,
          ...(this.link.watch ? { fog: false } : {}),
          shooterNet: { role: 'client', session: wire, room: '', me, ...(this.link.watch ? { spectator: true } : {}) }
        };
        this.launch(b);
        b.sounding = setInterval(() => this.sound() && clearInterval(b.sounding), ASK_AGAIN); // (its page takes a while to load)
        this.show();
      });
    b.asking = setInterval(ask, ASK_AGAIN);
    ask();
    this.show();
  }
  /** It is decided: the end screen leads back to the map now. */
  ended(b) {
    const child = b.frame?.contentWindow?.game;
    if (!child?.spaceNet?.started) return this.close(); // (it was still loading: there is nothing to see)
    b.over = true;
    child.campaignOutcome ||= {};
  }
  /** The connection to the war is gone, and the battle with it. */
  lost() {
    if (!this.current?.over) this.close();
    this.view = null;
    this.show();
  }

  // ---- back to the map -------------------------------------------------------------------------------------------------------

  close() {
    const b = this.current;
    if (!b) return;
    clearInterval(b.asking);
    clearInterval(b.sounding);
    b.wire.close();
    this.closeFrame(b);
    this.current = null;
    this.show();
  }
  /** The battle's page wants back to the map (main.js returnToGalaxy, transit.js toMainMenu). Before its end the fleet leaves too. */
  returned() {
    const b = this.current;
    if (!b) return;
    if (!b.over) this.order('leave');
    this.close();
  }

  // ---- the box ---------------------------------------------------------------------------------------------------------------

  sync(view) {
    this.view = view;
    this.show();
  }
  /** What the box says now: [text, ...[button, order, battle]]. */
  words() {
    if (this.link.watch) return this.watching();
    return this.playing();
  }
  /** Gives the battle's page its sound, once this one was clicked. True when it has it. */
  sound() {
    if (globalThis.navigator?.userActivation?.hasBeenActive === false) return false;
    const { audio } = this.current?.frame?.contentWindow?.game || {};
    if (audio && audio.ctx?.state !== 'running') audio.unlock?.();
    return audio?.ctx?.state === 'running';
  }
  /** Whether the commander's fleet at planet `p` has a scout to send ahead of others (decision 394). */
  scoutThere(p) {
    const c = this.game.commander,
      f = c?.scoutRecord?.() && c.fleet();
    return !!f && f.planet === p && f.units.length > 1 && f.units.some(u => c.isScout(u));
  }
  playing() {
    const v = this.view,
      b = this.current,
      at = db.t(this.game.galaxy.planets[v?.p]?.type.str('Text_ID')) || '';
    if (b?.frame) {
      if (b.over || !v || v.id !== b.id || v.inside) return null;
      const f = this.game.commander?.fleet?.();
      if (!f || f.leg || f.planet !== v.p) return ['You are watching this battle: you have no fleet here.', ['Back to the map', 'leave']];
      return this.scoutThere(v.p)
        ? ['You are watching this battle.', ['Send in your scout', 'warp'], ['Bring in your fleet', 'warp', 1]]
        : ['You are watching this battle.', ['Bring in your fleet', 'warp']];
    }
    if (b) return [`Going to the battle at ${at}...`];
    if (!v) return null;
    if (v.leaving) return [`Your fleet is leaving the battle at ${at}.`, ['Stay and fight', 'fight']];
    if (v.id === null) {
      if (!v.ready)
        return [
          `${v.apart ? `${v.apart === 1 ? 'A ship of yours is' : `${v.apart} ships of yours are`} at a battle, away from your fleet` : 'Your fleet is at a battle'}: ${at}.${v.starts === null ? '' : ` Others are going in, in ${v.starts} s.`}`,
          ['Fight', 'fight']
        ];
      if (v.full) return [`The battle at ${at} waits: the host has no room for another one yet.`, ['Stay out', 'leave']];
      return [v.starts ? `The battle at ${at} starts in ${v.starts} s.` : `The battle at ${at} starts...`, ['Stay out', 'leave']];
    }
    if (!v.on) return [`The battle at ${at} is being made ready...`];
    if (v.inside) return [`Your fleet is fighting at ${at}.`, ['Take command', 'fight'], ['Withdraw', 'leave']];
    return [
      `A battle is being fought at ${at}, where ${v.apart ? 'ships of yours are, away from your fleet' : 'your fleet is'}.`,
      ['Watch or join', 'fight']
    ];
  }
  /** The same for somebody who only watches. */
  watching() {
    const b = this.current,
      list = this.view?.watch || [],
      at = p => db.t(this.game.galaxy.planets[p]?.type.str('Text_ID')) || '';
    if (b?.frame) return b.over ? null : [`You are watching the battle at ${at(b.p)}.`, ['Back to the map', 'leave']];
    if (b) return [`Going to the battle at ${at(b.p)}...`];
    return list.length ? ['Watch a battle:', ...list.map(x => [at(x.p), 'watch', x.id])] : null;
  }
  show() {
    if (typeof document === 'undefined') return;
    this.link.chat?.at(!!this.current?.frame && !this.current.over);
    const words = this.words(),
      over = !!this.current?.frame,
      mark = JSON.stringify([words, over]);
    if (mark === this.shown) return;
    this.shown = mark;
    this.box?.remove();
    this.box = null;
    if (!words) return;
    const [text, ...buttons] = words,
      box = (this.box = document.createElement('div'));
    box.className = 'war-battle-box';
    box.setAttribute('role', 'status');
    box.style.cssText =
      `position:fixed;left:50%;top:${over ? '20px' : '64px'};transform:translateX(-50%);z-index:${over ? 2147483647 : 40};max-width:80vw;` +
      'padding:9px 14px;display:flex;gap:12px;align-items:center;background:rgba(8,14,26,.94);border:1px solid #c9a227;' +
      'color:#dfe8fb;font:14px/1.4 Arial,sans-serif;pointer-events:auto';
    box.append(text);
    for (const [label, order, n] of buttons) {
      const el = document.createElement('button');
      el.textContent = label;
      el.style.cssText =
        'padding:6px 14px;background:#16233f;border:1px solid #c9a227;color:#f3e6b0;font:inherit;cursor:pointer;white-space:nowrap';
      el.onclick = () => {
        for (const q of box.querySelectorAll('button')) q.disabled = true;
        this.order(order, n);
        // (a refused order leaves the box as it was)
        setTimeout(() => {
          this.shown = null;
          this.show();
        }, 2500);
      };
      box.append(el);
    }
    document.body.append(box);
    // under what the story says at the top of the page, the battle's page or the map's (decision 341), and under an open planet's
    // fleets, which it would cover
    const place = () => {
      if (this.box !== box) return clearInterval(timer);
      const page = over ? this.current?.frame?.contentWindow?.game : this.game,
        // (the battle's own line of ships stands at the very top: roster.js)
        line = over ? this.current?.frame?.contentDocument?.getElementById('gw-line') : null,
        least = over ? Math.max(20, Math.ceil(line?.getBoundingClientRect().bottom || 0) + 6) : 64,
        top = Math.max(least, Math.round((page && storyTextBottom(page)) || 0), over ? 0 : Math.round(fleetPanesBottom(this.game))) + 'px';
      if (box.style.top !== top) box.style.top = top;
    };
    const timer = setInterval(place, 250);
    place();
  }
}
