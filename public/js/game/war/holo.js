// Galactic War fork (GPL-3.0-or-later): tabs in the war's screens, and how one page changes to the next (DESIGN.md §6 decision 297).
//
// A page comes in as a hologram does: a beam wipes it into view from the side its tab lies on, over fading scan lines, while
// targeting brackets close on it and the panel grows or shrinks to fit. Windows open from a thin line of light (warstyle.js).
// The commander panel's tabs hang off its right edge.
// All of it is over in under half a second, can be clicked through, and is left out when the system asks for less motion.
import { warStyle } from './warstyle.js';

const MS = 380;

const CSS = `
.gw-tabs { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; }
.gw-ui .gw-tabs .gw-btn { padding: 6px 9px; }
.gw-veil.gw-hangs { align-items: flex-start; }
.gw-hang { display: flex; align-items: flex-start; margin-top: 9vh; max-width: 98vw; }
.gw-hang > .gw-frame { position: relative; z-index: 1; flex: 0 1 calc(600px * var(--eaw-k, 1)); width: calc(600px * var(--eaw-k, 1)); min-width: 0 !important; min-height: calc(330px * var(--eaw-k, 1)); max-height: 86vh !important; }
.gw-hang-tabs { display: flex; flex-direction: column; gap: 5px; flex: none; margin: calc(26px * var(--eaw-k, 1)) 0 0 -5px; animation: gw-hang .3s .18s cubic-bezier(.2,.75,.25,1) backwards; }
@keyframes gw-hang { from { transform: translateX(-100%); opacity: 0; } }
.gw-ui .gw-hang-tabs button { --cut: polygon(0 0, calc(100% - 12px) 0, 100% 12px, 100% calc(100% - 12px), calc(100% - 12px) 100%, 0 100%); position: relative; box-sizing: border-box; min-width: calc(112px * var(--eaw-k, 1)); min-height: calc(42px * var(--eaw-k, 1)); margin: 0 14px 0 0; padding: 5px 16px 5px 18px; border: 0; background: var(--gw-edge); clip-path: var(--cut); color: var(--eaw-cream, #fdf8d4); font: 400 calc(12px * var(--eaw-k, 1))/1.25 var(--eaw-bold, Arial); letter-spacing: .04em; text-align: left; cursor: pointer; transition: margin .16s ease-out, padding .16s ease-out; }
.gw-ui .gw-hang-tabs button::before { content: ''; position: absolute; z-index: -1; inset: 1px 1px 1px 0; background: #0d1628; clip-path: var(--cut); }
.gw-ui .gw-hang-tabs button::after { content: ''; position: absolute; left: 7px; top: 10px; bottom: 10px; width: 3px; background: #33507f; }
.gw-ui .gw-hang-tabs button { isolation: isolate; }
.gw-ui .gw-hang-tabs button:hover { margin-right: 6px; padding-right: 24px; }
.gw-ui .gw-hang-tabs button:hover::before { background: #182a4a; }
.gw-ui .gw-hang-tabs button.on { margin-right: 0; padding-right: 30px; background: #b8923f; color: var(--gw-gold); }
.gw-ui .gw-hang-tabs button.on::before { background: #1a2338; }
.gw-ui .gw-hang-tabs button.on::after { background: #8fd8ff; box-shadow: 0 0 7px 1px #63c7ff; }
.gw-ui .gw-hang-tabs button:focus-visible { outline: none; }
.gw-ui .gw-hang-tabs button:focus-visible::before { box-shadow: inset 0 0 0 2px #cfe2ff; }
.gw-hang-tabs small { display: block; font: 400 calc(11px * var(--eaw-k, 1))/1.3 var(--eaw-list, Arial); letter-spacing: 0; color: var(--gw-gold); }
@media (max-width: 760px) {
  .gw-hang { flex-direction: column-reverse; align-items: stretch; margin-top: 2vh; }
  .gw-hang > .gw-frame { flex: none; width: 96vw; max-height: 74vh !important; }
  .gw-hang-tabs { flex-direction: row; flex-wrap: wrap; margin: 0 0 6px; animation: none; }
  .gw-ui .gw-hang-tabs button, .gw-ui .gw-hang-tabs button.on, .gw-ui .gw-hang-tabs button:hover { flex: 1 0 auto; min-width: 0; margin: 0; padding: 5px 14px 5px 16px; }
}
@media (prefers-reduced-motion: reduce) { .gw-hang-tabs { animation: none; } .gw-ui .gw-hang-tabs button { transition: none; } }
.gw-holo { position: relative; }
.gw-holo-fx { position: absolute; inset: 0; z-index: 1; pointer-events: none; overflow: hidden; }
.gw-holo-fx > * { position: absolute; }
.gw-holo-lines { inset: 0; background: repeating-linear-gradient(0deg, rgba(120,205,255,.17) 0 1px, transparent 1px 4px); }
.gw-holo-beam { top: 0; bottom: 0; left: 0; width: 100%; }
.gw-holo-beam::before { content: ''; position: absolute; top: 0; bottom: 0; right: 0; width: 2px; background: #d8f3ff; box-shadow: 0 0 10px 2px #63c7ff; }
.gw-holo-beam::after { content: ''; position: absolute; top: 0; bottom: 0; right: 2px; width: 90px; background: linear-gradient(90deg, transparent, rgba(99,199,255,.3)); }
.gw-holo-beam.back::before { right: auto; left: 0; }
.gw-holo-beam.back::after { right: auto; left: 2px; transform: scaleX(-1); }
.gw-holo-mark { width: 16px; height: 16px; border: 0 solid #8fd8ff; }
`;

const still = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Plays the change on a page already in place; `was` is the host's height before it. */
function play(host, page, dir, was) {
  const now = host.offsetHeight,
    ease = 'cubic-bezier(.3,.7,.2,1)',
    hidden = dir > 0 ? 'inset(0 100% 0 0)' : 'inset(0 0 0 100%)',
    fx = document.createElement('div'),
    piece = (cls, css = '') => {
      const e = document.createElement('div');
      e.className = cls;
      e.style.cssText = css;
      fx.append(e);
      return e;
    };
  fx.className = 'gw-holo-fx';
  fx.setAttribute('aria-hidden', 'true');
  host.append(fx);
  if (was && Math.abs(was - now) > 1)
    host.animate(
      [
        { height: `${was}px`, overflow: 'clip' },
        { height: `${now}px`, overflow: 'clip' }
      ],
      { duration: MS * 0.75, easing: ease }
    );
  page.animate(
    [
      { clipPath: hidden, filter: 'brightness(1.7) saturate(.5)' },
      { clipPath: 'inset(0)', filter: 'brightness(1.25)', offset: 0.8 },
      { clipPath: 'inset(0)', filter: 'none' }
    ],
    { duration: MS, easing: ease }
  );
  piece('gw-holo-lines').animate([{ opacity: 1 }, { opacity: 1, offset: 0.5 }, { opacity: 0 }], { duration: MS * 1.2, fill: 'forwards' });
  piece('gw-holo-beam' + (dir > 0 ? '' : ' back')).animate(
    [
      { transform: `translateX(${-100 * dir}%)`, opacity: 1 },
      { transform: 'none', opacity: 1, offset: 0.8 },
      { transform: 'none', opacity: 0 }
    ],
    { duration: MS, easing: ease, fill: 'forwards' }
  );
  for (const [y, x] of [
    ['top', 'left'],
    ['top', 'right'],
    ['bottom', 'left'],
    ['bottom', 'right']
  ])
    piece('gw-holo-mark', `${y}:0;${x}:0;border-${y}-width:2px;border-${x}-width:2px`).animate(
      [
        { transform: `translate(${x === 'left' ? 34 : -34}px, ${y === 'top' ? 22 : -22}px)`, opacity: 0 },
        { transform: 'none', opacity: 1, offset: 0.55 },
        { transform: 'none', opacity: 0 }
      ],
      { duration: MS * 1.2, easing: ease, fill: 'forwards' }
    );
  setTimeout(() => fx.remove(), MS * 1.25);
}

/**
 * Puts a new page in `host` (an element kept from page to page): `fill(page)` draws it. `dir`: 1 when it comes from the right of
 * the one before, -1 from the left, 0 to change it at once (the same page drawn anew).
 */
export function holoPage(host, fill, dir = 0) {
  warStyle('gw-holo-css', CSS);
  const was = host.isConnected ? host.offsetHeight : 0,
    page = document.createElement('div');
  for (const a of host.getAnimations?.() || []) a.cancel();
  host.classList.add('gw-holo');
  fill(page);
  host.replaceChildren(page);
  if (dir && host.isConnected && page.animate && !still()) play(host, page, dir, was);
  return page;
}

/** A row of tabs. `tabs`: [{ id, label, note }]. Calls open(id, dir). */
export function holoTabs(tabs, current, open, { label }) {
  warStyle('gw-holo-css', CSS);
  const bar = document.createElement('div'),
    at = tabs.findIndex(t => t.id === current);
  bar.className = 'gw-tabs';
  bar.setAttribute('role', 'group');
  bar.setAttribute('aria-label', label);
  tabs.forEach((t, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'gw-btn' + (i === at ? ' on' : '');
    b.dataset.tab = t.id;
    b.setAttribute('aria-pressed', String(i === at));
    b.append(t.label);
    if (t.note !== undefined && t.note !== '') {
      const n = document.createElement('span');
      n.className = 'gw-dim';
      n.textContent = ' ' + t.note;
      b.append(n);
    }
    b.onclick = () => i !== at && open(t.id, Math.sign(i - at));
    bar.append(b);
  });
  return bar;
}

/**
 * Tabs hanging off a window's right edge, like dividers in a folder (over it on a narrow screen). `root`: the window's veil,
 * `frame`: its frame. set(tabs, current) draws them, `tabs`: [{ id, label, note }]; a click calls open(id).
 */
export function hangingTabs(root, frame, open, label) {
  warStyle('gw-holo-css', CSS);
  const wrap = document.createElement('div'),
    bar = document.createElement('div');
  wrap.className = 'gw-hang';
  bar.className = 'gw-hang-tabs';
  bar.setAttribute('role', 'group');
  bar.setAttribute('aria-label', label);
  root.classList.add('gw-hangs');
  frame.replaceWith(wrap);
  wrap.append(frame, bar);
  return {
    // (the buttons stay from page to page, so that the picked one slides out and keeps the focus)
    set(tabs, current) {
      const had = new Map([...bar.children].map(b => [b.dataset.tab, b]));
      bar.replaceChildren(
        ...tabs.map(t => {
          const b = had.get(t.id) || document.createElement('button');
          b.type = 'button';
          b.dataset.tab = t.id;
          b.classList.toggle('on', t.id === current);
          b.setAttribute('aria-pressed', String(t.id === current));
          b.textContent = t.label;
          if (t.note) {
            const n = document.createElement('small');
            n.textContent = t.note;
            b.append(n);
          }
          b.onclick = () => b.classList.contains('on') || open(t.id);
          return b;
        })
      );
    }
  };
}
