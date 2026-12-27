// Galactic War fork (GPL-3.0-or-later): the window that asks for a hosted war's password (seatlink.js).
import { warStyle } from './warstyle.js';

/** Resolves with what the player typed, or null when they leave it. `wrong`: the last one was not right. */
export function askWarPassword(wrong = false) {
  warStyle();
  const root = document.createElement('div');
  root.className = 'gw-ui gw-veil';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', 'Password');
  root.innerHTML = `<form class="gw-frame" style="width:min(360px,94vw)"><div class="gw-h">This war has a password</div>
    <div class="gw-dim" style="margin:6px 0 12px">${wrong ? 'That was not right. Ask the host for it and try again.' : 'Ask the host for it.'}</div>
    <input class="gw-in" type="password" autocomplete="off" maxlength="64" aria-label="Password" style="width:100%">
    <div style="display:flex;justify-content:space-between;margin-top:14px"><button type="button" class="gw-btn">Leave</button><button class="gw-btn on">Join</button></div></form>`;
  for (const ev of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'wheel', 'keydown', 'keyup', 'click', 'contextmenu'])
    root.addEventListener(ev, e => e.stopPropagation());
  document.body.append(root);
  const input = root.querySelector('input');
  input.focus();
  return new Promise(resolve => {
    const done = v => {
      root.remove();
      resolve(v);
    };
    root.querySelector('button[type=button]').onclick = () => done(null);
    root.querySelector('form').onsubmit = e => {
      e.preventDefault();
      if (input.value) done(input.value);
    };
  });
}
