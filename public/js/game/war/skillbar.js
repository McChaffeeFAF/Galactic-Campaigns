// Galactic War fork (GPL-3.0-or-later): the officer's active skills on the battle page (docs/galactic-war/SKILLS.md).
//
// Shows a button for each active skill, with its key and the time left, and sends the officer's own command
// ({ c: 'warSkill', slot }) when it is pressed. The state lives in the sim (world.warCommander.actives, commanderbattle.js):
// in Space Battlefront that is the page's own world; in an RTS battle the battle thread sends it (game.warSkillState).
import { keysOf, keyNames } from '../keybinds.js';
import { warStyle } from './warstyle.js';
import { installSeatOfficer } from './seatofficer.js';

const ACTION = ['WAR_SKILL_1', 'WAR_SKILL_2'];
const wcOf = game => game?.warOfficer || game?.world?.warCommander; // (a hosted war's page: seatofficer.js)
const available = game =>
  !!game?.human &&
  !game.observer &&
  (!game.netClient || !!game.warOfficer) &&
  !!wcOf(game)?.actives?.length &&
  wcOf(game).pid === game.human.id;

/** What a button says: { text, state: 'on' | 'wait' | 'ready' | 'lost', share }. */
export function skillStatus(a, now, lost = false) {
  if (lost) return { text: 'Flagship lost', state: 'lost', share: 0 };
  if (a.until > now) return { text: `Active ${Math.ceil(a.until - now)}s`, state: 'on', share: (a.until - now) / a.dur };
  if (a.ready > now) return { text: `${Math.ceil(a.ready - now)}s`, state: 'wait', share: 1 - (a.ready - now) / a.every };
  return { text: 'Ready', state: 'ready', share: 1 };
}

const inTactical = game => !game.spaceShooter || game.spaceShooter.state === 'command';
const ground = (game, x, y) => {
  const p = game.ui?.r?.pickGround?.(x, y);
  return p ? { x: p.x, y: p.y } : null;
};
/**
 * Where a Tactical Jump goes: null while flying (straight ahead), in the tactical view the point under the cursor for the key, and for
 * the button undefined: the next click on the battlefield picks it (a right-click or Escape cancels).
 */
function jumpPoint(game, button) {
  if (!inTactical(game)) return null;
  const m = game.ui?.mouse;
  if (!button) return m?.inside ? ground(game, m.x, m.y) : null;
  aim(game);
  return undefined;
}
let stopAim = null;
function aim(game) {
  stopAim?.();
  game.message?.('Click where to jump. Right-click cancels.');
  const swallow = e => {
      e.preventDefault();
      e.stopImmediatePropagation();
    },
    down = e => {
      swallow(e);
      const p = e.button === 0 ? ground(game, e.clientX, e.clientY) : null,
        slot = wcOf(game)?.actives?.findIndex(a => a.jump) ?? -1;
      if (p && slot >= 0) {
        const r = game.command({ c: 'warSkill', slot, ...p });
        if (r?.why) game.message?.(r.why, 'bad');
      }
      stopAim?.();
    },
    esc = e => e.code === 'Escape' && (swallow(e), stopAim?.());
  addEventListener('mousedown', down, true);
  addEventListener('keydown', esc, true);
  // the rest of that click isn't the battle's either
  stopAim = () => {
    stopAim = null;
    removeEventListener('mousedown', down, true);
    removeEventListener('keydown', esc, true);
    for (const ev of ['mouseup', 'click', 'contextmenu']) addEventListener(ev, swallow, true);
    setTimeout(() => {
      for (const ev of ['mouseup', 'click', 'contextmenu']) removeEventListener(ev, swallow, true);
    }, 250);
  };
}

/** Uses the skill in a slot (0-based). True if this battle has one there. */
export function useSkill(game, slot, say = null, button = false) {
  if (!available(game) || !wcOf(game).actives[slot]) return false;
  const at = wcOf(game).actives[slot].jump ? jumpPoint(game, button) : null;
  if (at === undefined) return true; // the next click picks the point
  const r = game.command({ c: 'warSkill', slot, ...(at || {}) });
  if (r?.why) (say || (t => game.message?.(t, 'bad')))(r.why);
  else game.audio?.play?.('GUI_Toggle_Hunt_On');
  return true;
}

/**
 * The slot a key press asks for, or -1. `pressed` is keybinds.js's. The last slot is asked first: a key without modifiers also
 * matches with Shift held, so J would take Shift+J.
 */
export const skillSlot = (e, pressed) => ACTION.findLastIndex(id => pressed(e, id));

let bar = null,
  timer = 0;
/** Puts the buttons up for a battle; they go when it ends. */
export function installSkillBar(game) {
  if (game.netClient && game.setup?.campaign?.warControls && !game.warSeatOfficer) return installSeatOfficer(game);
  // the battle thread's copy of the state (spacecampaignworker.js)
  game.warSkillState = (rows, tally) => {
    const wc = wcOf(game);
    if (wc) Object.assign(wc, tally);
    if (wc) for (const [i, until, ready] of rows) if (wc.actives?.[i]) Object.assign(wc.actives[i], { until, ready });
    if (wc) wc.skillLost = rows.some(r => r[3]);
  };
  bar?.remove();
  clearInterval(timer);
  if (typeof document === 'undefined' || !available(game)) return;
  bar = document.createElement('div');
  bar.id = 'war-skill-bar';
  bar.className = 'gw-ui';
  warStyle();
  // (under the retreat countdown)
  bar.style.cssText = `position:fixed;left:22px;top:104px;z-index:40;display:flex;flex-direction:column;gap:6px`;
  const buttons = wcOf(game).actives.map((a, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'gw-btn';
    b.style.cssText = 'position:relative;min-width:190px;padding:7px 12px;background:rgba(3,7,16,.72);text-align:left';
    b.innerHTML =
      '<div style="display:flex;justify-content:space-between;gap:12px"><span></span><span></span></div><div style="height:3px;margin-top:5px;background:#1d2f55"><i style="display:block;height:100%"></i></div>';
    for (const ev of ['pointerdown', 'pointerup', 'mousedown', 'mouseup']) b.addEventListener(ev, e => e.stopPropagation());
    b.onclick = e => {
      e.stopPropagation();
      b.blur(); // so Space and Enter stay the battle's
      useSkill(game, i, null, true);
    };
    bar.append(b);
    return b;
  });
  const draw = () => {
    if (!bar.isConnected || game.over) {
      bar.remove();
      return clearInterval(timer);
    }
    const wc = wcOf(game),
      lost = wc.skillLost || (!wc.ship && wc.gone);
    // not over Battlefront's intro and menus, the opening camera of an RTS battle (it takes no keys), or once the side has left (its ships are gone, not lost); an RTS battle has no spaceShooter
    const hidden =
      game.modeSuspended ||
      game.cine?.on ||
      game.retreat?.done ||
      ['intro', 'deploy', 'dead', 'over', 'hidden'].includes(game.spaceShooter?.state);
    bar.style.display = hidden ? 'none' : 'flex';
    wc.actives.forEach((a, i) => {
      const s = skillStatus(a, game.world.time, lost),
        [name, text] = buttons[i].querySelectorAll('span'),
        line = buttons[i].querySelector('i'),
        keys = keysOf(ACTION[i]),
        color = { on: '#ffd27a', wait: '#8a97a5', ready: '#8dffa8', lost: '#ff8a7a' }[s.state];
      name.textContent = `${a.name}${keys.length ? ` (${keyNames(keys).replace(/Shift(?=\w)/g, 'Shift+')})` : ''}`;
      text.textContent = s.text;
      text.style.color = line.style.background = color;
      line.style.width = `${Math.round(100 * Math.max(0, Math.min(1, s.share)))}%`;
      buttons[i].style.opacity = s.state === 'ready' || s.state === 'on' ? '1' : '0.7';
    });
  };
  document.body.append(bar);
  draw();
  timer = setInterval(draw, 200);
}
