// Galactic War fork (GPL-3.0-or-later): Teneniel Djo's Spell of Storm (DESIGN.md §6 decision 441), after the mass shadow (shadowwell.js).
//
// It is aimed at a place. The place is marked for everyone while she gathers it; her ship goes on as it was. Then the storm holds for
// some time: ships in it are slowed, and fighters are blown round and out of it and do less damage. It hurts nobody and takes no sides.
// With her ship it is gone. Deterministic: no random numbers.
import { addStatus } from '../abilities.js';
import { STORM as W } from './heroshipdata.js';
import { shift } from './separation.js';
import { bestSpot, caught, fixed } from './shadowwell.js';

/** A step of it. Returns true once it is over. */
export function stormStep(world, u, st, dt) {
  const d = st.data,
    at = d?.target;
  if (!at) return true;
  const open = d.t - W.charge;
  st.timer = Math.max(0, W.charge + W.hold - d.t); // for the button
  if (open >= W.hold) return true;
  if (open >= 0) (world.warStorms ||= []).push({ x: at.x, y: at.y, k: Math.min(1, open + 0.2) });
  if (open >= 0 && !d.opened) {
    d.opened = true;
    world.audio?.play?.('Unit_Ion_Fire_Super_Heavy', at.x, at.y);
  }
  if ((d.pulse = (d.pulse || 0) - dt) > 0) return false;
  d.pulse = 0.25;
  world.fx.warStorm?.(at.x, at.y, W.radius, open >= 0, open < 0 ? d.t / W.charge : open / W.hold);
  if (open >= 0)
    for (const t of world.units)
      if (caught(t) && !fixed(t) && Math.hypot(t.x - at.x, t.y - at.y) < W.radius)
        // one storm for all: two over a ship are no worse than one
        addStatus(world, t, { kind: 'GW_STORM', source: null, dur: 0.6, ...(t.isFighter ? { damageDealt: W.craft } : { speed: W.slow }) });
  return false;
}

/** Fighters in open storms are blown out of them (herobattle.js heroTick, once everything has moved). */
export function stormWinds(world, dt) {
  const storms = world.warStorms;
  for (const s of storms)
    for (const t of world.units) {
      if (!t.isFighter || !caught(t)) continue;
      const dx = t.x - s.x,
        dy = t.y - s.y,
        far = Math.hypot(dx, dy);
      if (far >= W.radius) continue;
      const nx = far > 1 ? dx / far : 1,
        ny = far > 1 ? dy / far : 0,
        step = dt * s.k;
      shift(world, t, (nx * W.wind - ny * W.swirl) * step, (ny * W.wind + nx * W.swirl) * step);
    }
  storms.length = 0;
}

/** Where a computer-run ship calls it, or null: on ships close together, by population, and craft, with twice as much off for its own side's. */
export const STORM_WORTH = 14;
export const stormSpot = (world, u, range = W.range) =>
  bestSpot(world, u, {
    least: W.radius * 0.6 + (u.hitRadius || 0),
    range,
    ahead: W.charge,
    most: W.radius * 0.8,
    worth: STORM_WORTH,
    share: (t, far) => (far >= W.radius || fixed(t) ? 0 : t.isFighter ? 1 : 0.3)
  });

/** While the player is choosing the place: the circle it would take in, for the renderer. */
export function stormAim(ui) {
  if (ui.armed !== 'ability:' + W.kind) return null;
  const u = ui.abilityUsers().find(s => s.abilityState?.(W.kind)),
    at = u && ui.r.pickGround(ui.mouse.x, ui.mouse.y);
  return at ? { x: at.x, y: at.y, r: W.radius, ok: Math.hypot(at.x - u.x, at.y - u.y) <= W.range } : null;
}
