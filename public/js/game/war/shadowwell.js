// Galactic War fork (GPL-3.0-or-later): the Mass Shadow Generator's weapon in battle (DESIGN.md §6 decision 254). What it does on
// the galaxy map is ai/massshadow.js (decision 252).
//
// It is aimed at a place, not a ship. For twelve seconds the ship holds still and charges, and the place is marked for
// everyone. Then a mass shadow opens there: ships inside are slowed and dragged to the middle, fighters hardest of all. Eight
// seconds later it collapses. A ship loses a share of its whole hull, by how near the middle it is; shields don't help.
//
// It takes no sides: the ship's own fleet is hurt like any other. Heroes, players' ships, mega ships and superweapons are hurt
// but never destroyed by it. The mass shadow needs its ship to the end: destroy that, or cripple its gravity well, and it is gone.
//
// Deterministic: no random numbers.
import { addStatus } from '../abilities.js';
import { MASS_SHADOW } from './heroshipdata.js';
import { beyondReach } from './devour.js';
import { isMega, isMegaHull } from './ai/megaships.js';
import { shift } from './separation.js';

const W = MASS_SHADOW;
const working = u => !u.hardpoints?.some(h => h.kind === 'HARD_POINT_GRAVITY_WELL' && (!h.alive || h.crippled));
export const caught = t =>
  !t.dead && !t.hyper && !t.limbo && !t.suspended && !t.diving && !t.retreatFlight && t.player?.id >= 0 && t.x !== undefined;
const popOf = t => t.type.num('Population_Value', 0);
export const fixed = t => !t.isMobile || t.isStation || t.isStructure;

/** How near a place may be: the ship must not catch itself. */
export const shadowLeast = u => W.radius + W.clear + (u.hitRadius || 0);

/** Why it can't be used at a place, or null. */
export function shadowBlocked(u, at) {
  if (!working(u)) return 'The gravity well is destroyed';
  return at && Math.hypot(at.x - u.x, at.y - u.y) < shadowLeast(u) ? 'Too close' : null;
}

/** The share of its hull a ship loses at this distance from the middle. */
export function shadowHurt(t, far) {
  if (far >= W.radius) return 0;
  const share = W.hurt[0] + (W.hurt[1] - W.hurt[0]) * (far / W.radius);
  return share * (fixed(t) ? W.station : 1);
}

/** A step of it. Returns true once it is over. */
export function shadowStep(world, u, st, dt) {
  const d = st.data,
    at = d?.target;
  if (!at || !working(u)) return true;
  const open = d.t - W.charge;
  st.timer = Math.max(0, W.charge + W.hold - d.t); // for the button
  if ((d.pulse = (d.pulse || 0) - dt) <= 0) {
    d.pulse = 0.25;
    world.fx.massShadow?.(u, at.x, at.y, W.radius, open < 0 ? 1 : 2, open < 0 ? d.t / W.charge : Math.min(1, open / W.hold));
    if (open >= 0)
      // one slow for all: two mass shadows over a ship are no worse than one
      for (const t of world.units)
        if (caught(t) && !fixed(t) && Math.hypot(t.x - at.x, t.y - at.y) < W.radius)
          addStatus(world, t, { kind: 'MASS_SHADOW', source: null, dur: 0.6, speed: W.slow });
  }
  if (open < 0) return false;
  if (!d.opened) {
    d.opened = true;
    world.audio?.play?.('Unit_Ion_Fire_Super_Heavy', at.x, at.y);
  }
  if (open < W.hold) {
    (world.warWells ||= []).push({ x: at.x, y: at.y, k: Math.min(1, open / 1.5) }); // it takes hold over a second and a half
    return false;
  }
  collapse(world, u, at);
  return true;
}

/** Ships in open mass shadows are dragged in (sim.js updateEnd, once every ship has moved). */
export function pullShips(world, dt) {
  const wells = world.warWells;
  if (!wells?.length) return;
  for (const w of wells)
    for (const t of world.units) {
      if (!caught(t) || fixed(t)) continue;
      const dx = w.x - t.x,
        dy = w.y - t.y,
        far = Math.hypot(dx, dy);
      if (far >= W.radius || far < 1) continue;
      let v = (W.pull[0] + (W.pull[1] - W.pull[0]) * (1 - far / W.radius)) * w.k;
      if (t.isFighter) v *= W.craft;
      else if (isMega(t.type) || isMegaHull(t.type)) v *= 0.35; // too much ship to drag far
      const step = Math.min(far, v * dt);
      shift(world, t, (dx / far) * step, (dy / far) * step);
    }
  wells.length = 0;
}

function collapse(world, u, at) {
  world.fx.massShadow?.(u, at.x, at.y, W.radius, 3, 1);
  world.audio?.play?.('Unit_Space_Station_Death_SFX', at.x, at.y);
  world.audio?.play?.('War_Shadow_Collapse', at.x, at.y);
  for (const t of world.units.slice()) {
    if (!caught(t) || t === u) continue;
    const share = shadowHurt(t, Math.hypot(t.x - at.x, t.y - at.y));
    if (!(share > 0)) continue;
    const foe = t.player.team !== u.player.team,
      spared = beyondReach(world, t),
      floor = Math.min(t.health, t.maxHealth * W.spare),
      could = t.cannotDie;
    if (spared) t.cannotDie = true;
    // a computer player's difficulty bends what it deals (sim.js damage): not here, it is the same share for both sides
    const bent = (foe && u.player.adjust?.damage) || 1;
    world.damage(t, (t.maxHealth * share) / bent, {
      damageType: 'Damage_Default',
      attacker: foe ? u.player : null,
      shields: false,
      quiet: true,
      x: t.x,
      y: t.y,
      z: t.z
    });
    if (!spared) continue;
    t.cannotDie = could;
    t.health = Math.max(t.health, floor);
  }
}

/**
 * Where a computer-run ship opens it, or null: the place in reach that costs the enemy most, by population, less twice what
 * it would cost its own side. Ships under way are met where they will be when it opens. A single small ship isn't worth it.
 */
export const SHADOW_WORTH = 14;
export const shadowSpot = (world, u, range = W.range) =>
  bestSpot(world, u, { least: shadowLeast(u), range, ahead: W.charge, most: W.radius * 0.8, worth: SHADOW_WORTH, share: shadowHurt });

/**
 * The same for any weapon aimed at a place (also siegesalvo.js): between `least` and `range` from the ship, `ahead` seconds from
 * now (`most`: how far it dares to lead a ship), worth more than `worth`. `share(t, far)`: of its hull, what a ship loses;
 * `station`: what one is worth, in population; `bar(place)`: not there.
 */
export function bestSpot(world, u, { least, range, ahead, most: lead, worth: enough, share: loses, station = 40, bar = null }) {
  const seen = [];
  for (const t of world.units) {
    if (!caught(t) || t === u) continue;
    const friend = t.player.team === u.player.team;
    if (!friend && world.canSee && !world.canSee(u.player, t)) continue;
    const pop = t.isFighter ? 0.25 : t.isStation ? station : popOf(t);
    if (!(pop > 0)) continue;
    const on = fixed(t) || t.isFighter ? 0 : Math.min((t.speed || 0) * ahead, lead),
      h = t.heading || 0;
    seen.push({ t, friend, pop: friend ? pop * 2 : pop, x: t.x + Math.cos(h) * on, y: t.y + Math.sin(h) * on });
  }
  let best = null,
    most = enough;
  for (const c of seen) {
    const from = Math.hypot(c.x - u.x, c.y - u.y);
    if (c.friend || c.t.isFighter || from < least || from > range || bar?.(c)) continue;
    let worth = 0;
    for (const s of seen) {
      const share = Math.min(1, loses(s.t, Math.hypot(s.x - c.x, s.y - c.y)));
      worth += s.friend ? -s.pop * share : s.pop * share;
    }
    if (worth > most) [best, most] = [{ x: c.x, y: c.y }, worth];
  }
  return best;
}

/** While the player is choosing the place: the circle it would take in, for the renderer. `ok`: whether it could go there. */
export function shadowAim(ui) {
  if (ui.armed !== 'ability:' + W.kind) return null;
  const u = ui.abilityUsers().find(s => s.abilityState?.(W.kind)),
    at = u && ui.r.pickGround(ui.mouse.x, ui.mouse.y);
  if (!at) return null;
  return { x: at.x, y: at.y, r: W.radius, ok: !shadowBlocked(u, at) && Math.hypot(at.x - u.x, at.y - u.y) <= W.range };
}
