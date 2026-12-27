// Galactic War fork (GPL-3.0-or-later): Battle Plan (Adept Tactician, docs/galactic-war/SKILLS.md). While the game asks how to fight a
// space battle of the officer's, a panel lists every enemy force there in full, the ships that would wait in reserve included.
import { db } from '../../gamedata.js';
import { skillEffects } from './skills.js';
import { enemyForces, officerAt } from './officersight.js';
import { typeLabel } from './commander.js';
import { warStyle } from './warstyle.js';

let panel = null;
export function hideBattlePlan() {
  panel?.remove();
  panel = null;
}

/** The panel's lines for a battle at planet p, or null without the skill or the officer there. */
export function battlePlan(g, p) {
  const s = g.warSandbox?.commander;
  if (!s || !skillEffects(s).plan || officerAt(g, s) !== p) return null;
  return enemyForces(g, p, s.faction).map(o => {
    const cap = db.faction(o.owner)?.num('Space_Tactical_Unit_Cap', 0) || 0;
    return { ...o, waits: cap > 0 ? Math.max(0, o.aiPop - cap) : 0 };
  });
}

export function showBattlePlan(game, request) {
  hideBattlePlan();
  const plan = request.mode === 'land' || typeof document === 'undefined' ? null : battlePlan(game.galaxy, request.p);
  if (!plan?.length) return;
  panel = document.createElement('section');
  panel.className = 'gw-battle-plan gw-ui gw-frame';
  warStyle();
  panel.setAttribute('aria-label', 'Battle Plan');
  panel.style.cssText = 'position:fixed;right:24px;top:96px;z-index:9000;width:calc(300px * var(--eaw-k, 1));max-height:60vh;overflow:auto';
  const line = (left, right = '', style = '', cls = '') => {
    const d = document.createElement('div');
    d.className = cls;
    d.style.cssText = 'display:flex;justify-content:space-between;gap:12px;' + style;
    for (const t of [left, right]) d.append(Object.assign(document.createElement('span'), { textContent: t }));
    panel.append(d);
  };
  line('Battle Plan', '', '', 'gw-h');
  for (const o of plan) {
    const name = db.t(db.faction(o.owner)?.str('Text_ID')) || o.owner;
    line(name, `${o.pop} population`, 'font-weight:600;border-top:1px solid var(--gw-line);margin-top:10px;padding-top:8px');
    for (const [t, n] of o.ships.sort((a, b) => b[0].num('Population_Value', 0) - a[0].num('Population_Value', 0)))
      line(typeLabel(t), `× ${n}`);
    if (o.station) line(typeLabel(o.station));
    if (o.waits) line('In reserve at the start', `about ${o.waits} population`, 'color:#ffd27a');
  }
  for (const ev of ['pointerdown', 'mousedown', 'mouseup', 'click', 'wheel']) panel.addEventListener(ev, e => e.stopPropagation());
  document.body.append(panel);
}
