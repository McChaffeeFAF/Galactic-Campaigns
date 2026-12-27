// Galactic War fork (GPL-3.0-or-later): the page's part of the scout that goes in first (scout.js; DESIGN.md §6 decision 394): the line
// that says how long the fleet still waits, with the buttons to call it and to pull out, and the tactical view on the launch screen.
import { isWarBattle } from './battlemap.js';
import { keysOf, keyNames } from '../keybinds.js';
import { scoutState } from './scout.js';
import { warStyle } from './warstyle.js';

const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
export function scoutText({ s, left, ships }) {
  const first = s === 'lost' ? 'Your scout is lost' : s === 'coming' ? 'Your scout is on its way' : 'Your scout is in';
  return `${first}. Your other ${ships === 1 ? 'ship jumps' : `${ships} ships jump`} in after ${clock(left)}`;
}

const CSS =
  '#gw-scout{position:fixed;top:132px;left:50%;transform:translateX(-50%);z-index:41;padding:6px 12px;max-width:80vw;display:flex;gap:10px;' +
  'align-items:center;text-align:center;font-size:14px;line-height:1.4;color:#cfe2ff;box-shadow:0 0 0 1px #4a74b8}' +
  '#gw-scout.on-launch{position:static;transform:none;max-width:none;margin:0 0 14px;justify-content:space-between}' +
  '#gw-scout.lost{color:#ffd27a;box-shadow:0 0 0 1px #c98a27}' +
  '#gw-scout button{padding:4px 12px;background:#16233f;border:1px solid #c9a227;color:#f3e6b0;font:inherit;cursor:pointer;white-space:nowrap}';

const mine = game =>
  !!game?.human &&
  !game.observer &&
  !game.spectator &&
  !game.setup?.attract &&
  !game.setup?.shooterNet?.spectator &&
  isWarBattle(game.setup || {});

/** The key or the button: calls the fleet in. False when none waits, so that the key can mean something else. */
export function callFleetHere(game) {
  if (!mine(game) || !game.scoutState) return false;
  game.command({ c: 'warFleet' });
  return true;
}

/** Shows the commander of a battle that their fleet waits, with the buttons for it, and puts the tactical view on the launch screen. */
export function installScoutLine(game) {
  if (typeof document === 'undefined' || !mine(game)) return;
  const session = game.setup.shooterNet?.session;
  let box = null,
    text = null,
    call = null,
    pull = null,
    view = null, // on the launch screen
    heard = null, // the host's word, and when it came
    at = 0,
    next = 0;
  const off = session?.on('message', (from, m) => {
    if (m?.k !== 'war-scout') return;
    heard = m.state || null;
    at = performance.now();
  });
  const button = (label, fn) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.onclick = fn;
    return b;
  };
  const clear = () => {
    box?.remove();
    box = null;
  };
  const deploy = ss => {
    if (!view?.isConnected) {
      const go = ss.launchBtn;
      if (!go?.parentNode) return;
      view = button('Overlord view', () => ss.ov?.enterCommand());
      view.className = 'ss-btn gw-overlord';
      view.title = 'Command your ships from above; take one over whenever you like';
      go.before(view);
    }
    view.classList.toggle('hidden', !ss.ov?.on);
  };
  const frame = () => {
    if (game.over || game.modeSuspended) {
      off?.();
      game.scoutState = null;
      view?.remove();
      return clear();
    }
    requestAnimationFrame(frame);
    const now = performance.now();
    if (now < next) return;
    next = now + 200;
    const ss = game.spaceShooter;
    if (ss) deploy(ss);
    const s = session ? heard && { ...heard, left: Math.max(0, heard.left - (now - at) / 1000) } : scoutState(game.world, game.human);
    game.scoutState = s;
    if (!s || ss?.state === 'intro' || document.body.classList.contains('hud-hidden')) return clear();
    if (!box) {
      warStyle('gw-scout-css', CSS);
      box = document.createElement('div');
      box.id = 'gw-scout';
      box.className = 'gw-box gw-face';
      box.setAttribute('role', 'status');
      text = document.createElement('span');
      call = button('', () => callFleetHere(game));
      pull = button('Pull out', () => game.retreatClicked?.());
      box.append(text, call, pull);
      box.addEventListener('mousedown', e => e.stopPropagation());
      document.body.append(box);
    }
    const line = scoutText(s),
      key = keysOf('WAR_FLEET').length ? ` (${keyNames(keysOf('WAR_FLEET')).replace(/Shift(?=\w)/g, 'Shift+')})` : '';
    if (text.textContent !== line) text.textContent = line;
    if (call.textContent !== 'Bring in the fleet' + key) call.textContent = 'Bring in the fleet' + key;
    box.classList.toggle('lost', s.s === 'lost');
    pull.style.display = s.s === 'lost' ? '' : 'none';
    // the launch screen covers everything: there the line is a part of it
    const body = ss?.state === 'deploy' && ss.deploy?.querySelector('.ss-frame .ss-body');
    if (body ? box.nextSibling !== body : box.parentNode !== document.body) body ? body.before(box) : document.body.append(box);
    box.classList.toggle('on-launch', !!body);
  };
  requestAnimationFrame(frame);
}
