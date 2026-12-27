// Galactic War fork (GPL-3.0-or-later): the Siege Salvo, the bow cannons of the Underworld's super star destroyer (DESIGN.md §6
// decision 311).
//
// It is aimed at a place, not a ship. The place is marked for everyone while the cannons charge. Then the upper one fires an ion
// shell, which strips the shields of what it catches, and two seconds later the lower one a slug, which hits everything there:
// hardest in the middle. The slug meets shields like any shot, so a ship that comes in between the two keeps its own.
//
// The ship goes on moving and turning while it charges, only slower, and the shot is never lost to where it has drifted. With
// no orders to go anywhere it turns its bow on the place by itself. A cannon shot out doesn't fire: with both gone there is no
// salvo. It takes no sides, but never harms the ship that fires. Heroes, players' ships, mega ships and superweapons are hurt,
// never destroyed.
//
// A shell on its way lands whether its ship lives or not. Deterministic: no random numbers.
import { addStatus } from '../abilities.js';
import { SIEGE_SALVO } from './heroshipdata.js';
import { beyondReach } from './devour.js';
import { bestSpot, caught, fixed } from './shadowwell.js';
import { composeTurn } from './hardpoints.js';

const S = SIEGE_SALVO;
const ION = 0,
  SLUG = 1;
const fireAt = shell => S.charge + shell * S.apart;
/** Seconds from the order until the second shell lands. */
export const SIEGE_TIME = fireAt(SLUG) + S.flight;

/** The cannon of a shell, by its part's name; undefined on a ship without that part. */
export const siegeGun = (u, shell) => u.hardpoints?.find(h => h.def?.name?.toLowerCase().includes(S.parts[shell].toLowerCase()));
const working = (u, shell) => {
  const h = siegeGun(u, shell);
  return !h || (h.alive && !h.crippled);
};

/** How near a place may be: the blast must not start on the ship itself. */
export const siegeLeast = u => S.radius + (u.hitRadius || 0);

/** Why it can't be used at a place, or null. */
export function siegeBlocked(u, at) {
  if (!working(u, ION) && !working(u, SLUG)) return 'The bow cannons are destroyed';
  return at && Math.hypot(at.x - u.x, at.y - u.y) < siegeLeast(u) ? 'Too close' : null;
}

/** How far from the middle a ship is, by its near side. */
const farFrom = (t, x, y) => Math.max(0, Math.hypot(t.x - x, t.y - y) - (t.hitRadius || 0));

/** What the slug does to a ship at this distance from the middle. */
export function siegeHurt(t, far) {
  if (far >= S.radius) return 0;
  return S.hull * (1 - (1 - S.edge) * (far / S.radius)) * (fixed(t) ? S.station : 1);
}

/** The ship turns slower while it charges and fires. */
function steer(u, share) {
  if ((u.warShotTurn ?? 1) === share) return;
  u.warShotTurn = share;
  composeTurn(u);
}

/** A step of it. Returns true once it is over. */
export function siegeStep(world, u, st, dt) {
  const over = step(world, u, st, dt);
  steer(u, over ? 1 : S.turn);
  return over;
}

function step(world, u, st, dt) {
  const d = st.data,
    at = d?.target;
  if (!at || (d.t < S.charge && siegeBlocked(u))) return true;
  st.timer = Math.max(0, SIEGE_TIME - d.t); // for the button
  d.fired ??= 0; // shells away, or lost with their cannon
  if ((d.pulse = (d.pulse || 0) - dt) <= 0) {
    d.pulse = 0.25;
    if (d.fired < 2) world.fx.siegeSalvo?.(u, at.x, at.y, S.radius, 'charge', Math.min(1, d.t / S.charge));
    addStatus(world, u, { kind: S.kind, source: u, dur: 0.4, speed: S.speed });
  }
  if (!u.pilot && !u.direct) {
    // (a ship with somewhere to go keeps its course: sim.js flyShip)
    const way = Math.atan2(at.y - u.y, at.x - u.x),
      off = Math.abs(Math.atan2(Math.sin(way - u.heading), Math.cos(way - u.heading)));
    if (off > 0.05) u.tip = way;
  }
  while (d.fired < 2 && d.t >= fireAt(d.fired)) {
    const shell = d.fired++;
    if (!working(u, shell)) continue;
    (world.warShells ||= []).push({ u, shell, x: at.x, y: at.y, left: S.flight });
    world.fx.siegeSalvo?.(u, at.x, at.y, S.radius, shell === ION ? 'ion' : 'slug', S.flight);
    world.audio?.play?.(S.sounds.fire, u.x, u.y);
  }
  return d.t >= SIEGE_TIME;
}

/** Shells on their way (sim.js updateEnd, once every ship has moved). */
export function siegeShells(world, dt) {
  const list = world.warShells;
  if (!list?.length) return;
  for (const s of list.slice()) {
    if ((s.left -= dt) > 1e-6) continue;
    list.splice(list.indexOf(s), 1);
    (s.shell === ION ? strip : burst)(world, s);
  }
}

const struck = (world, s) => world.units.filter(t => caught(t) && t !== s.u && farFrom(t, s.x, s.y) < S.radius);

function strip(world, s) {
  world.fx.siegeSalvo?.(s.u, s.x, s.y, S.radius, 'ionhit', 1);
  world.audio?.play?.(S.sounds.ion, s.x, s.y);
  for (const t of struck(world, s))
    if (t.shield > 0) t.shield = Math.max(0, t.shield - (beyondReach(world, t) || fixed(t) ? t.maxShield * S.shields : t.shield));
}

function burst(world, s) {
  const owner = s.u.player;
  world.fx.siegeSalvo?.(s.u, s.x, s.y, S.radius, 'slughit', 1);
  world.audio?.play?.(S.sounds.slug, s.x, s.y);
  for (const t of struck(world, s)) {
    if (t.dead) continue; // (a carrier's craft go with it)
    const foe = t.player.team !== owner.team,
      spared = beyondReach(world, t),
      floor = Math.min(t.health, t.maxHealth * S.spare),
      could = t.cannotDie;
    const near = Math.min(1, ((t.hitRadius || 0) * 0.7) / (Math.hypot(s.x - t.x, s.y - t.y) || 1));
    if (spared) t.cannotDie = true;
    // a computer player's difficulty bends what it deals (sim.js damage): not here, it hits both sides alike
    const bent = (foe && owner.adjust?.damage) || 1;
    world.damage(t, siegeHurt(t, farFrom(t, s.x, s.y)) / bent, {
      damageType: 'Damage_Default',
      attacker: foe ? owner : null,
      // where it strikes the ship: the side toward the middle of the blast
      x: t.x + (s.x - t.x) * near,
      y: t.y + (s.y - t.y) * near,
      z: t.z
    });
    if (!spared) continue;
    t.cannotDie = could;
    t.health = Math.max(t.health, floor);
  }
}

/** Where a computer-run ship fires it, or null (see bestSpot): stations, and ships close together. */
export const SIEGE_WORTH = 14;
export function siegeSpot(world, u, range = S.range) {
  if (siegeBlocked(u)) return null;
  // under way it may come nearer than it is now: a blast it never harms itself with, but its escorts sail with it
  // one salvo to a place: another of its side may be charging already
  const taken = world.units
    .map(
      o =>
        (o.player?.team === u.player.team && o !== u && o.abilities?.find(st => st.active && st.def.kind === S.kind)?.data?.target) || null
    )
    .filter(Boolean);
  return bestSpot(world, u, {
    least: siegeLeast(u) + (u.speed || 0) * S.speed * SIEGE_TIME,
    range,
    ahead: SIEGE_TIME,
    most: S.radius * 0.8,
    worth: SIEGE_WORTH,
    station: 80,
    bar: c => taken.some(o => Math.hypot(o.x - c.x, o.y - c.y) < S.radius),
    // the half of their shields that stations and the ships it spares keep is in the slug's way
    share: (t, far) => {
      const held = beyondReach(world, t) || fixed(t) ? Math.max(0, (t.shield || 0) - (t.maxShield || 0) * S.shields) : 0;
      return Math.max(0, siegeHurt(t, Math.max(0, far - (t.hitRadius || 0))) - held) / Math.max(1, t.health);
    }
  });
}

/** While the player is choosing the place: the circle it would hit, for the renderer. `ok`: whether it could go there. */
export function siegeAim(ui) {
  if (ui.armed !== 'ability:' + S.kind) return null;
  const u = ui.abilityUsers().find(s => s.abilityState?.(S.kind)),
    at = u && ui.r.pickGround(ui.mouse.x, ui.mouse.y);
  if (!at) return null;
  return { x: at.x, y: at.y, r: S.radius, ok: !siegeBlocked(u, at) && Math.hypot(at.x - u.x, at.y - u.y) <= S.range };
}
