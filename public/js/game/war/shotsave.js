// Galactic War fork (GPL-3.0-or-later): a Mass Shadow or a Devour under way, in a saved battle (savegame.js; DESIGN.md §6
// decisions 253 and 254). The engine saves only that an ability was on, and drops it with nothing left to recharge: a battle
// saved in the middle of a shot would come back with the weapon ready to fire again.
import { recharge } from '../abilities.js';
import { DEVOUR, MASS_SHADOW } from './heroshipdata.js';

const ours = kind => kind === DEVOUR.kind || kind === MASS_SHADOW.kind;

/** What to save of an ability under way, beside the engine's own; `ref` names a unit. */
export function saveShot(st, ref) {
  const d = st.data;
  if (!st.active || !ours(st.def.kind) || !d?.target) return null;
  const at = st.def.kind === DEVOUR.kind ? { on: ref(d.target) } : { x: d.target.x, y: d.target.y };
  return { shot: { t: d.t, ...(d.opened ? { opened: 1 } : {}), ...at } };
}

/** Takes it up where it was. False if the ability isn't one of these; one that can't go on recharges in full. */
export function loadShot(u, st, saved, get) {
  if (!saved.active || !ours(st.def.kind)) return false;
  const s = saved.shot,
    target = s && (st.def.kind === DEVOUR.kind ? get(s.on) : { x: s.x, y: s.y });
  if (!target || target.dead) recharge(u, st);
  else {
    st.active = true;
    st.cooldown = 0;
    st.data = { target, t: s.t, ...(s.opened ? { opened: true } : {}) };
  }
  return true;
}
