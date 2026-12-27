// Galactic War fork (GPL-3.0-or-later): the look of the war's own screens (DESIGN.md §6, "the war's screens use the game's own look").
//
// The panels, buttons and fields wear the skin of the game's own dialogs (its frame, buttons, combo box, progress bar and
// fonts, a mod's where it has them), read from the player's own files at run time by eawskin.js. Until those have
// loaded, or without them, the same classes fall back to flat navy panels with blue edges.
//
//   gw-frame   a window: the game's glowing dialog frame      gw-box    a small box: its thin frame
//   gw-h       a window's title                               gw-cap    a section's heading
//   gw-btn     a button of any height; .on is picked          gw-in     a text field; gw-sel a drop-down list
//   gw-bar     a progress bar (its <i> is the filled part)    gw-dim    quieter text

const CSS = `
:root { --gw-dim: #a3b6d2; --gw-gold: #ffd27a; --gw-edge: #4a74b8; --gw-line: rgba(96,142,214,.35); }
.gw-ui { font: 400 calc(13px * var(--eaw-k, 1))/1.45 var(--eaw-list, Arial, sans-serif); color: #edf2fb; }
.gw-ui button, .gw-ui input, .gw-ui textarea, .gw-ui select { font: inherit; color: inherit; }
.gw-veil { position: fixed; inset: 0; z-index: 10000; display: flex; align-items: center; justify-content: center; background: rgba(0,3,10,.66); }
.gw-frame { box-sizing: border-box; border: 1px solid var(--gw-edge); background: #0b1120; padding: 14px 16px; }
.gw-skin .gw-frame { --gw-f: calc(.8 * var(--eaw-k, 1)); border-style: solid; border-width: calc(var(--eaw-ft) * var(--gw-f)) calc(var(--eaw-fr) * var(--gw-f)) calc(var(--eaw-fb) * var(--gw-f)) calc(var(--eaw-fl) * var(--gw-f)); border-image: var(--eaw-frame) var(--eaw-ft-n) var(--eaw-fr-n) var(--eaw-fb-n) var(--eaw-fl-n) fill stretch; background: none; padding: 4px 8px; }
.gw-veil { animation: gw-veil .2s ease-out; }
.gw-veil > .gw-frame, .gw-hang > .gw-frame { animation: gw-open .34s cubic-bezier(.2,.75,.25,1); }
@keyframes gw-veil { from { opacity: 0; } }
@keyframes gw-open { 0% { clip-path: inset(49.5% 50% 49.5% 50%); filter: brightness(2.2) saturate(.5); } 40% { clip-path: inset(49% 0 49% 0); filter: brightness(2) saturate(.6); } 100% { clip-path: inset(0); filter: none; } }
@media (prefers-reduced-motion: reduce) { .gw-veil, .gw-veil > .gw-frame, .gw-hang > .gw-frame { animation: none; } }
.gw-box { box-sizing: border-box; border: 1px solid var(--gw-edge); background: #03060d; }
.gw-skin .gw-box { border-style: solid; border-width: var(--eaw-st) var(--eaw-sr) var(--eaw-sb) var(--eaw-sl); border-image: var(--eaw-frame-s) var(--eaw-st-n) var(--eaw-sr-n) var(--eaw-sb-n) var(--eaw-sl-n) fill stretch; }
.gw-h { margin: 0; font: 400 calc(20px * var(--eaw-k, 1))/1.25 var(--eaw-bold, Arial); letter-spacing: .02em; color: var(--eaw-gold, #c3ab02); text-shadow: 1px 1px 0 rgba(0,0,0,.6); }
.gw-cap { font: 400 calc(14px * var(--eaw-k, 1))/1.3 var(--eaw-bold, Arial); letter-spacing: .03em; color: var(--eaw-gold, #c3ab02); }
.gw-face { font-family: var(--eaw-bold, Arial); letter-spacing: .03em; }
.gw-dim { color: var(--gw-dim); }
.gw-small { font-size: calc(12px * var(--eaw-k, 1)); }
.gw-part { border-top: 1px solid var(--gw-line); padding-top: 12px; margin-top: 12px; }
.gw-ui .gw-btn { appearance: none; box-sizing: border-box; margin: 0; padding: 7px 14px; border: 1px solid #63718a; border-radius: 0; background: #0a101c; color: var(--eaw-cream, #fdf8d4); font: 400 calc(12px * var(--eaw-k, 1))/1.35 var(--eaw-bold, Arial); letter-spacing: .04em; text-shadow: 1px 1px 0 rgba(0,0,0,.85); cursor: pointer; }
.gw-ui .gw-btn .gw-dim, .gw-ui .gw-btn small { font: 400 calc(12px * var(--eaw-k, 1))/1.4 var(--eaw-list, Arial); letter-spacing: 0; text-shadow: none; }
.gw-ui .gw-btn.gw-row { display: flex; justify-content: space-between; align-items: center; gap: 16px; width: 100%; padding: 9px 14px; text-align: left; }
.gw-ui .gw-btn:hover:not(:disabled):not([aria-disabled=true]) { border-color: #9fc3ff; background: #16243f; }
.gw-skin .gw-ui .gw-btn { border-color: transparent; background: none; border-image: var(--gw-b) 8 fill / 8px stretch; }
.gw-skin .gw-ui .gw-btn:hover:not(:disabled):not([aria-disabled=true]) { background: none; border-image-source: var(--gw-b-o); }
.gw-skin .gw-ui .gw-btn:active:not(:disabled):not([aria-disabled=true]) { border-image-source: var(--gw-b-p); }
.gw-ui .gw-btn:disabled, .gw-ui .gw-btn[aria-disabled=true] { cursor: default; color: #8693a8; }
.gw-ui .gw-btn:disabled .gw-dim { color: #8190a6; }
.gw-skin .gw-ui .gw-btn:disabled, .gw-skin .gw-ui .gw-btn[aria-disabled=true] { border-image-source: var(--gw-b-d); }
.gw-ui .gw-btn.on, .gw-ui .gw-btn.on:disabled { color: var(--gw-gold); box-shadow: 0 0 0 1px #b8923f, 0 0 9px rgba(255,194,90,.35); }
.gw-ui .gw-in { box-sizing: border-box; padding: 6px 8px; border: 1px solid var(--gw-edge); border-radius: 0; background: #03060d; color: #fff; }
.gw-ui .gw-in::placeholder { color: #8294ae; }
.gw-ui .gw-sel { appearance: none; box-sizing: border-box; height: calc(24px * var(--eaw-k, 1)); padding: 0 calc(28px * var(--eaw-k, 1)) 0 10px; border: 1px solid var(--gw-edge); border-radius: 0; background: #03060d; color: #fff; cursor: pointer; }
.gw-skin .gw-ui .gw-sel { border: 0; background: var(--eaw-combo-l) left center / auto 100% no-repeat, var(--eaw-combo-b) right center / auto 100% no-repeat, var(--eaw-combo-m) center / 100% 100% no-repeat; }
.gw-ui .gw-sel option, .gw-ui .gw-sel optgroup { background: #0b1120; color: #fff; }
.gw-ui .gw-sel option:disabled { color: #75839a; }
.gw-ui .gw-sel:disabled { opacity: .5; cursor: default; }
.gw-bar { position: relative; box-sizing: border-box; height: calc(10px * var(--eaw-k, 1)); border: 1px solid #63718a; background: #14264a; }
.gw-bar > i { position: absolute; left: 0; top: 0; bottom: 0; display: block; background: #a9c0f2; }
.gw-skin .gw-bar { background: var(--eaw-prog-off) center / auto 100% repeat-x; }
.gw-skin .gw-bar > i { background: var(--eaw-prog-on) left center / auto 100% repeat-x; }
.gw-face-img { box-sizing: border-box; object-fit: cover; border: 1px solid #63718a; background: #03060d; }
.gw-ui ::-webkit-scrollbar, .gw-ui::-webkit-scrollbar { width: 16px; }
.gw-ui ::-webkit-scrollbar-track, .gw-ui::-webkit-scrollbar-track { background: var(--gw-sb-track, rgba(0,0,0,.35)) center top / 100% auto repeat-y; }
.gw-ui ::-webkit-scrollbar-thumb, .gw-ui::-webkit-scrollbar-thumb { background: #2c4a80; border: 3px solid #4a74b8; border-image: var(--gw-sb-tab) 6 fill stretch; }
.gw-ui ::-webkit-scrollbar-button:single-button, .gw-ui::-webkit-scrollbar-button:single-button { display: block; height: 16px; background: center / 100% 100% no-repeat; }
.gw-ui ::-webkit-scrollbar-button:single-button:vertical:decrement, .gw-ui::-webkit-scrollbar-button:single-button:vertical:decrement { background-image: var(--gw-sb-up); }
.gw-ui ::-webkit-scrollbar-button:single-button:vertical:increment, .gw-ui::-webkit-scrollbar-button:single-button:vertical:increment { background-image: var(--gw-sb-down); }
@supports not selector(::-webkit-scrollbar) { .gw-ui, .gw-ui * { scrollbar-width: thin; scrollbar-color: #4a74b8 rgba(0,0,0,.35); } }
.gw-ui button:focus-visible, .gw-ui input:focus-visible, .gw-ui textarea:focus-visible, .gw-ui select:focus-visible { outline: 2px solid #cfe2ff; outline-offset: 1px; }
.gw-ui .gw-btn:focus-visible { outline: 2px solid #cfe2ff; outline-offset: 2px; }
`;

/** The game's button is three pictures, left, middle and right: joined into one, it stretches to a button of any height. */
async function buttonPicture(skinImage, state) {
  const parts = await Promise.all(
    ['Left', 'Middle', 'Right'].map(async side => {
      const s = await skinImage(`Button_${side}${state}`);
      if (!s) return null;
      const im = new Image();
      im.src = s.url;
      await im.decode();
      return im;
    })
  );
  if (parts.some(p => !p)) return null;
  const cv = document.createElement('canvas'),
    x = cv.getContext('2d');
  cv.width = parts.reduce((n, p) => n + p.width, 0);
  cv.height = Math.max(...parts.map(p => p.height));
  let at = 0;
  for (const p of parts) {
    x.drawImage(p, at, 0, p.width, cv.height);
    at += p.width;
  }
  return cv.toDataURL();
}

const SCROLL_BAR = {
  '--gw-sb-up': 'Scroll_Up_Button',
  '--gw-sb-down': 'Scroll_Down_Button',
  '--gw-sb-track': 'Scroll_Middle',
  '--gw-sb-tab': 'Scroll_Tab'
};

async function skin() {
  const [{ eawSkin }, { skinImage }] = await Promise.all([import('../eawskin.js'), import('../dialogs.js')]);
  if (!(await eawSkin())) return;
  const states = { '': '', '-o': '_Mouse_Over', '-p': '_Pressed', '-d': '_Disabled' },
    pictures = await Promise.all(Object.values(states).map(s => buttonPicture(skinImage, s)));
  if (!pictures[0]) return;
  const root = document.documentElement;
  Object.keys(states).forEach((k, i) => root.style.setProperty('--gw-b' + k, `url("${pictures[i] || pictures[0]}")`));
  root.classList.add('gw-skin');
  await Promise.all(
    Object.entries(SCROLL_BAR).map(async ([name, key]) => {
      const im = await skinImage(key);
      if (im) root.style.setProperty(name, `url("${im.url}")`);
    })
  );
}

let started = false;
/** Puts the shared styles on the page, and a screen's own under an id. The skin follows once its pictures have loaded. */
export function warStyle(id = null, css = '') {
  if (typeof document === 'undefined') return;
  const add = (name, text) => {
    if (document.getElementById(name)) return;
    const st = document.createElement('style');
    st.id = name;
    st.textContent = text;
    document.head.append(st);
  };
  add('gw-war-css', CSS);
  if (id) add(id, css);
  if (started) return;
  started = true;
  skin().catch(error => console.warn('war style: the plain look stays', error));
}
