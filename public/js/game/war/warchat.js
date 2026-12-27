// Galactic War fork (GPL-3.0-or-later): the chat window of a hosted war, over the galaxy map and over a battle (DESIGN.md §6
// decision 337). It takes the place of the engine's own chat box there, which knows no channels.
//
// Six channels (seatwire.js CHANNELS): everyone or one's own faction, each of them everywhere, on the galaxy map only, or in one's
// battle only. The host says who hears what (war/warseats.mjs). Closed, it shows only what was said just now.
import { CHANNELS } from './seatwire.js';
import { keysOf, keyNames } from '../keybinds.js';

const KEPT = 80, // lines
  PEEK = 14; // seconds a new line stays in sight while the window is closed
const COLORS = {
  global: '#dfe8fb',
  faction: '#8fe39a',
  map: '#9fc2ff',
  mapFaction: '#5fd3c4',
  battle: '#ffb38a',
  battleFaction: '#ffe08a'
};
/** The same channel for somebody in a battle, or on the map: 'Global GC' becomes 'Global Battle' on the way in. */
export function channelHere(ch, inBattle) {
  const C = CHANNELS[ch];
  if (!C?.at || C.at === (inBattle ? 'battle' : 'map')) return ch;
  return Object.keys(CHANNELS).find(k => CHANNELS[k].at && k !== ch && CHANNELS[k].side === C.side);
}

/**
 * Where the window stands, from the right and the bottom edge: where it was put, as far as all of it (`w` by `h`) stays in sight. Put
 * in the upper half of the page it is held by its `top`, so it opens downwards and its bar stays under the mouse.
 */
export const chatPlace = ({ right, top, bottom }, w, h, W, H) => ({
  right: Math.max(0, Math.min(right, W - w)),
  bottom: Math.max(0, Math.min(bottom ?? H - h - top, H - h))
});
const HOME = { right: 12, bottom: 140 },
  PLACE = 'gw-chat-place';
const placeKept = () => {
  try {
    const p = JSON.parse(localStorage.getItem(PLACE));
    return Number.isFinite(p?.right) && Number.isFinite(p.top ?? p.bottom) ? p : null;
  } catch {
    return null;
  }
};

/** From a battle's page: opens the chat window of the war it belongs to. False when there is none. */
export function openWarChat() {
  try {
    const war = window.parent !== window && window.parent.game,
      chat = war && war.mpBattles?.current?.frame?.contentWindow === window && war.warLink?.chat;
    if (!chat) return false;
    document.exitPointerLock?.();
    chat.open();
    return true;
  } catch {
    return false;
  }
}

export class WarChat {
  /** `say(text, channel, side)` sends a line; `sides`: [id, name] of the factions a watcher may speak to; `back`: when it closes. */
  constructor({ say, sides = null, back = null, sound = null }) {
    Object.assign(this, { say, back, sound, inBattle: false, unread: 0 });
    const el = (tag, css, parent, text) => {
      const e = document.createElement(tag);
      e.style.cssText = css;
      if (text) e.textContent = text;
      parent?.append(e);
      return e;
    };
    const FIELD = 'padding:5px 7px;background:#0b1424;border:1px solid #5b7bc0;color:#fff;font:inherit;';
    this.box = el(
      'section',
      'position:fixed;width:min(340px,40vw);z-index:45;color:#dfe8fb;font:13px/1.4 Arial,sans-serif;pointer-events:none',
      document.body
    );
    this.box.className = 'war-chat';
    this.box.setAttribute('aria-label', 'Chat');
    this.peek = el(
      'div',
      'position:absolute;left:0;right:0;padding:4px 10px;overflow-wrap:anywhere;text-shadow:0 0 4px #000,0 0 4px #000',
      this.box
    );
    this.peek.setAttribute('aria-live', 'polite');
    this.head = el(
      'button',
      'display:block;margin-left:auto;padding:5px 12px;background:#16233f;border:1px solid #5b7bc0;color:#f3e6b0;font:inherit;text-align:left;cursor:move;pointer-events:auto;touch-action:none',
      this.box
    );
    this.want = placeKept() || HOME;
    this.movable();
    addEventListener('resize', () => this.place());
    this.body = el('div', 'background:rgba(8,14,26,.92);border:1px solid #5b7bc0;border-top:0;pointer-events:auto', this.box);
    this.log = el('div', 'height:170px;overflow-y:auto;padding:6px 10px;overflow-wrap:anywhere', this.body);
    this.log.setAttribute('role', 'log');
    this.log.tabIndex = 0;
    const form = el('form', 'display:flex;flex-wrap:wrap;gap:6px;padding:6px 10px 10px', this.body);
    this.to = el('select', FIELD + 'flex:1;min-width:0', form);
    this.to.setAttribute('aria-label', 'Channel');
    for (const [id, C] of Object.entries(CHANNELS)) {
      const o = el('option', '', this.to, C.name);
      o.value = id;
    }
    if (sides) {
      this.side = el('select', FIELD + 'flex:1;min-width:0', form);
      this.side.setAttribute('aria-label', 'Faction');
      for (const [id, name] of sides) el('option', '', this.side, name).value = id;
    }
    const row = el('div', 'display:flex;gap:6px;width:100%', form),
      send = document.createElement('button');
    this.line = el('input', FIELD + 'flex:1;min-width:0', row);
    this.line.maxLength = 200;
    this.line.setAttribute('aria-label', 'Your message');
    send.textContent = 'Send';
    send.style.cssText = 'padding:5px 12px;background:#16233f;border:1px solid #c9a227;color:#f3e6b0;font:inherit;cursor:pointer';
    row.append(send);
    this.to.onchange = () => {
      this.sync();
      this.line.focus();
    };
    form.onsubmit = e => {
      e.preventDefault();
      const text = this.line.value.trim();
      this.line.value = '';
      if (text) this.say(text, this.to.value, this.side && CHANNELS[this.to.value].side ? this.side.value : undefined);
      else this.close();
    };
    // (the game's own keys must not hear what is typed, nor its map the clicks and the wheel)
    for (const ev of [
      'keydown',
      'keyup',
      'keypress',
      'mousedown',
      'mouseup',
      'click',
      'dblclick',
      'wheel',
      'pointerdown',
      'pointerup',
      'contextmenu'
    ])
      this.box.addEventListener(ev, e => {
        e.stopPropagation();
        if (ev === 'keydown' && e.key === 'Escape') this.close();
      });
    this.body.hidden = true;
    this.sync();
  }
  /** Its bar opens and closes it, and drags it about; a double click on it puts it back where it was at first. */
  movable() {
    const { head } = this;
    let from = null,
      moved = false;
    head.title = 'Drag to move; double-click to put it back';
    head.onclick = () => {
      if (moved) moved = false;
      else if (this.body.hidden) this.open();
      else this.close();
    };
    head.ondblclick = () => this.put(HOME);
    head.onpointerdown = e => {
      if (e.button) return;
      moved = false;
      from = { x: e.clientX, y: e.clientY, ...this.place() };
      head.setPointerCapture(e.pointerId);
    };
    head.onpointermove = e => {
      if (!from) return;
      const x = e.clientX - from.x,
        y = e.clientY - from.y;
      if (!moved && Math.hypot(x, y) < 5) return;
      moved = true;
      this.want = { right: from.right - x, bottom: from.bottom - y };
      this.want = this.place(); // (past the edge it doesn't wind up)
    };
    // (the map under it doesn't see the mouse go by)
    head.onmousemove = e => from && e.stopPropagation();
    head.onlostpointercapture = () => {
      from = null;
      if (!moved) return;
      const { right, bottom } = this.want,
        top = innerHeight - this.box.offsetHeight - bottom;
      this.put(top < bottom ? { right, top } : { right, bottom });
      if (this.body.hidden) this.back?.();
      else this.line.focus();
    };
  }
  put(want) {
    this.want = want;
    this.place();
    try {
      localStorage.setItem(PLACE, JSON.stringify(want));
    } catch {} // (a browser without storage forgets it)
  }
  /** Sets the window where it belongs; opened or in a smaller page it may have to give way, and goes back afterwards. */
  place() {
    const { box, peek } = this,
      at = chatPlace(this.want, box.offsetWidth, box.offsetHeight, innerWidth, innerHeight);
    box.style.right = at.right + 'px';
    box.style.bottom = at.bottom + 'px';
    // what was just said goes above the bar, or under it near the top of the page
    const above = innerHeight - at.bottom - box.offsetHeight > 130;
    peek.style.bottom = above ? '100%' : '';
    peek.style.top = above ? '' : '100%';
    return at;
  }
  open() {
    this.body.hidden = false;
    this.unread = 0;
    this.peek.replaceChildren();
    this.sync();
    this.log.scrollTop = this.log.scrollHeight;
    this.line.focus();
  }
  close() {
    this.body.hidden = true;
    this.line.blur();
    this.sync();
    this.back?.();
  }
  /** Whether a battle is what the page shows now: some channels are for there, some for the map. */
  at(inBattle) {
    if (this.inBattle === inBattle) return;
    this.inBattle = inBattle;
    this.box.inert = false; // (a battle turns off all else on the map's page: galacticmpbattle.js launch)
    this.box.style.zIndex = inBattle ? 2147483647 : 45; // (a battle's page covers the map's; on the map its windows go over the chat)
    this.sync();
  }
  sync() {
    const { to } = this;
    if (!this.side) {
      // (who watches may speak to the map from a battle, but to a battle only from inside it)
      to.value = channelHere(to.value, this.inBattle);
      for (const o of to.options) o.disabled = channelHere(o.value, this.inBattle) !== o.value;
    } else {
      if (!this.inBattle) to.value = channelHere(to.value, false);
      for (const o of to.options) o.disabled = CHANNELS[o.value].at === 'battle' && !this.inBattle;
      this.side.hidden = !CHANNELS[to.value].side;
    }
    this.line.placeholder = CHANNELS[to.value].hint;
    this.head.textContent = this.body.hidden
      ? `Chat (${this.inBattle ? keyNames(keysOf('WAR_CHAT')) : 'Enter'})${this.unread ? ` · ${this.unread} new` : ''}`
      : 'Chat ▾';
    this.head.style.width = this.body.hidden ? '' : '100%';
    this.head.setAttribute('aria-expanded', String(!this.body.hidden));
    this.place();
  }
  /** Adds a line. `who` is empty for news; `where`: { ch, side, at }, the channel and for a watcher whose or which battle. */
  add(who, text, { ch = 'global', of = '', mine = false, host = false } = {}) {
    const { log } = this,
      low = log.scrollHeight - log.scrollTop - log.clientHeight < 30,
      row = document.createElement('div');
    if (who) {
      const b = document.createElement('b');
      b.textContent = `[${CHANNELS[ch]?.name || ch}${of ? `: ${of}` : ''}] ${who}: `;
      b.style.color = COLORS[ch] || COLORS.global;
      if (host) b.style.cssText = 'color:#111;background:#e8c65a;padding:0 4px'; // (nobody else's lines look so, whatever they call themselves)
      row.append(b);
    } else row.style.color = '#a3b6d2';
    row.append(text);
    log.append(row);
    while (log.childElementCount > KEPT) log.firstElementChild.remove();
    if (low) log.scrollTop = log.scrollHeight;
    if (who && !mine) this.sound?.();
    if (!this.body.hidden) return;
    if (who && !mine) this.unread++;
    const seen = row.cloneNode(true);
    this.peek.append(seen);
    while (this.peek.childElementCount > 4) this.peek.firstElementChild.remove();
    setTimeout(() => seen.remove(), PEEK * 1000);
    this.sync();
  }
}
