// Galactic War fork (GPL-3.0-or-later): the auto command toggle on the page (DESIGN.md §6 decision 160).
//
// The WAR_AUTO_COMMAND key (keybinds.js) toggles auto command in a war battle with a commander. The toggle is the
// commander's own command ({ c: 'warAuto', on }), so it reaches the war battle AI the way their orders do: on the page
// in Space Battlefront, across to the battle thread in an RTS battle (commands.js execute, war/battleai.js setAuto).
// The page keeps the state it asked for and shows it: a small HUD tag while it is on, and the message line.
import { isWarBattle } from './battlemap.js';
import { keysOf, keyNames } from '../keybinds.js';
import { warStyle } from './warstyle.js';

/** Whether this battle has auto command: a war battle the local player fights as its commander. */
export function warAutoAvailable(game) {
  return (
    !!game?.human &&
    !game.observer &&
    !game.spectator &&
    (!game.netClient || !!game.setup?.campaign?.warControls) &&
    isWarBattle(game.setup || {})
  );
}

/** Toggles auto command; `say` shows the message (Battlefront's flash line), else the game's message line. */
export function warAutoToggle(game, say = null) {
  if (!warAutoAvailable(game)) return false;
  const on = !game.warAuto;
  // the Overlord view is the player's own command of the fleet: auto command stays off there (spaceoverlord.js)
  if (on && game.spaceShooter?.state === 'command') {
    game.message?.('Auto command is off in the Overlord view');
    return true;
  }
  const r = game.command({ c: 'warAuto', on });
  if (r?.why) {
    (say || (t => game.message?.(t, 'bad')))(r.why);
    return true;
  }
  game.warAuto = on;
  const text = on ? 'Auto command on: your fleet supports you' : 'Auto command off: your ships are yours to order';
  if (say) say(text, on);
  else game.message?.(text);
  game.audio?.play?.(on ? 'GUI_Toggle_Hunt_On' : 'GUI_Toggle_Hunt_Off');
  showTag(game);
  return true;
}

let tag = null,
  watch = 0;
function showTag(game) {
  if (!tag) {
    tag = document.createElement('div');
    tag.id = 'war-auto-command';
    tag.className = 'gw-box gw-face';
    warStyle();
    tag.style.cssText =
      'position:fixed;top:56px;left:50%;transform:translateX(-50%);z-index:40;pointer-events:none;' +
      'padding:4px 12px;color:#8dffa8;font-size:12px;line-height:1.4;box-shadow:0 0 0 1px #1fbf40';
    document.body.appendChild(tag);
  }
  const keys = keysOf('WAR_AUTO_COMMAND'),
    key = keys.length ? keyNames(keys) : '';
  tag.textContent = `Auto command${key ? ' (' + key + ')' : ''}`;
  tag.style.display = game.warAuto ? '' : 'none';
  // the cockpit's top centre holds the tickets, the pull meter and the target; its top left is free
  Object.assign(
    tag.style,
    game.spaceShooter ? { top: '14px', left: '22px', transform: 'none' } : { top: '56px', left: '50%', transform: 'translateX(-50%)' }
  );
  clearInterval(watch);
  // the tag goes with the battle
  if (game.warAuto)
    watch = setInterval(() => {
      if (!game.over && !game.modeSuspended) return;
      tag.style.display = 'none';
      clearInterval(watch);
    }, 1000);
}
