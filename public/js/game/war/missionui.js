// Galactic War fork (GPL-3.0-or-later): the side's missions on the commander panel's first page (ai/missions.js, DESIGN.md §6
// decision 381).
import { bonusWords, isEraMission, missionWords } from './ai/missions.js';
import { section } from './commanderui.js';
import { clock } from './wayfinding.js';

/** The section, or none without missions; `close` shuts the panel when the map is shown. */
export function missionSection(commander, close) {
  const list = commander.missions?.();
  if (!list?.length) return [];
  const d = section('Missions', 'for whoever takes part'),
    line = (text, css) => {
      const e = document.createElement('div');
      e.textContent = text;
      e.className = css;
      return e;
    };
  for (const m of [...list].sort((a, b) => isEraMission(a) - isEraMission(b))) {
    const { title, text } = missionWords(commander.g, m),
      row = document.createElement('div'),
      body = document.createElement('div'),
      name = line(title, '');
    row.style.cssText = 'display:flex;gap:10px;align-items:center;margin-bottom:8px';
    body.style.cssText = 'flex:1;min-width:0';
    if (!isEraMission(m) && m.left !== undefined)
      name.append(Object.assign(line(` · ${clock(m.left)} left`, 'gw-small'), { style: 'display:inline;color:#f2c744' }));
    const prize = line(`${m.xp} XP${m.bonus ? ` and ${bonusWords(m.bonus)}` : ''}${m.part ? ' · you have a part in it' : ''}`, 'gw-small');
    prize.style.color = '#8fd98f';
    body.append(name, line(text, 'gw-dim gw-small'), prize);
    row.append(body);
    if (Number.isInteger(m.p)) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'gw-btn';
      b.textContent = 'Show';
      b.setAttribute('aria-label', `Show on the map: ${title}`);
      b.onclick = () => (close(), commander.game.focusPlanet?.(m.p));
      row.append(b);
    }
    d.append(row);
  }
  return [d];
}
