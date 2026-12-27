// Galactic War fork (GPL-3.0-or-later): a Mass Shadow, a Devour or a Siege Salvo under way, in a saved battle (savegame.js; DESIGN.md §6
// decisions 253, 254 and 311). The engine saves only that an ability was on, and drops it with nothing left to recharge: a battle
// saved in the middle of a shot would come back with the weapon ready to fire again.
import { recharge } from '../abilities.js';
import { DEVOUR, WAR_SHOTS } from './heroshipdata.js';

const ours = kind => WAR_SHOTS.has(kind);

/** What to save of an ability under way, beside the engine's own; `ref` names a unit. */
export function saveShot(st, ref) {
  const d = st.data;
  if (!st.active || !ours(st.def.kind) || !d?.target) return null;
  const at = st.def.kind === DEVOUR.kind ? { on: ref(d.target) } : { x: d.target.x, y: d.target.y };
  return { shot: { t: d.t, ...(d.fired ? { fired: d.fired } : {}), ...(d.opened ? { opened: 1 } : {}), ...at } };
}

/** The Siege Salvo's shells on their way (siegesalvo.js). Their ship may be gone. */
export function saveShells(world, ref) {
  if (!world.warShells?.length) return {};
  return {
    warShells: world.warShells.map(s => ({
      ...(!s.u.dead && ref(s.u) ? { u: ref(s.u) } : {}),
      p: world.players.indexOf(s.u.player),
      shell: s.shell,
      x: s.x,
      y: s.y,
      left: s.left
    }))
  };
}
export function loadShells(world, saved, get) {
  if (!saved?.length) return;
  world.warShells = saved
    .map(({ u, p, ...s }) => ({ ...s, u: (u && get(u)) || { player: world.players[p], x: s.x, y: s.y, dead: true } }))
    .filter(s => s.u.player);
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
    st.data = { target, t: s.t, ...(s.fired ? { fired: s.fired } : {}), ...(s.opened ? { opened: true } : {}) };
  }
  return true;
}
