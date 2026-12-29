// Galactic War fork (GPL-3.0-or-later): a Mass Shadow, a Devour or a Siege Salvo under way, in a saved battle (savegame.js; DESIGN.md §6
// decisions 253, 254 and 311). The engine saves only that an ability was on, and drops it with nothing left to recharge: a battle
// saved in the middle of a shot would come back with the weapon ready to fire again.
import { recharge } from '../abilities.js';
import { THEATRE, WAR_SHOTS } from './heroshipdata.js';

/** Aimed at a ship, not at a place. */
const onShip = st => st.def.target === 'unit';
const ours = kind => WAR_SHOTS.has(kind);

/** What to save of an ability under way, beside the engine's own; `ref` names a unit. */
export function saveShot(st, ref) {
  const d = st.data,
    held = st.warUses?.length ? { uses: st.warUses } : null; // Kyp Durron's strikes of late (forcestrike.js)
  const field = st.def.kind === THEATRE.kind ? (d?.left ?? THEATRE.strength) : 0; // (it has no `left` before its first step)
  if (!st.active || !ours(st.def.kind) || !(d?.target || field > 0)) return held;
  const at = !d?.target ? { left: field } : onShip(st) ? { on: ref(d.target) } : { x: d.target.x, y: d.target.y };
  return {
    ...held,
    shot: {
      t: d?.t || 0,
      ...(d?.fired ? { fired: d.fired } : {}),
      ...(d?.opened ? { opened: 1 } : {}),
      ...(d?.parts ? { parts: d.parts } : {}),
      ...at
    }
  };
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
  if (saved.uses) st.warUses = [...saved.uses];
  if (!saved.active || !ours(st.def.kind)) return false;
  const s = saved.shot,
    target = s && !(s.left > 0) && (onShip(st) ? get(s.on) : { x: s.x, y: s.y });
  if (s?.left > 0)
    Object.assign(st, { active: true, cooldown: 0, data: { target: null, t: s.t, left: s.left } }); // a Theatre Shield (separatists.js)
  else if (!target || target.dead) recharge(u, st);
  else {
    st.active = true;
    st.cooldown = 0;
    st.data = {
      target,
      t: s.t,
      ...(s.fired ? { fired: s.fired } : {}),
      ...(s.opened ? { opened: true } : {}),
      ...(s.parts ? { parts: [...s.parts] } : {})
    };
  }
  return true;
}
