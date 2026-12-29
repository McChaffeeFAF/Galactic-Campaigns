// Galactic War fork (GPL-3.0-or-later): what the CIS's three droid heroes do in a battle (DESIGN.md §6 decision 464).
//
//   - HK-47's Assassination Protocol: he marks one hero's or commander's ship, and his own guns do triple damage to it for a time.
//   - N-K Necrosis's Boarding Party: one hard point of a ship is out of action for a time, three of a mega ship.
//   - IG-88's Override: a ship's guns are silent for some seconds; of a mega ship, a superweapon or a station one gun in three.
//
// Each is an ability that stays on for as long as it works, with its target (and the hard points taken) on it: so a saved battle, and a
// page that joins one, has all of it (shotsave.js), and it ends with the hero. Every step it says anew what is out, for a moment only:
// `hp.warOut` and `ship.warMuted` are times of the battle, asked where guns fire (sim.js) and where a part's work is weighed
// (hardpoints.js). No hard point loses health by it, so none has to be mended after. Deterministic: no random numbers.
import { isHeroType } from './factions.js';
import { BOARDING, heroOf, OVERRIDE, PROTOCOL, SIEGE_SALVO } from './heroshipdata.js';
import { isMega, isMegaHull, isSuperweapon } from './ai/megaships.js';
import { caught, fixed } from './shadowwell.js';

const MOMENT = 0.2; // how far ahead each step says it
const KINDS = new Set([PROTOCOL.kind, BOARDING.kind, OVERRIDE.kind]);
export const isDroidWork = kind => KINDS.has(kind);

const popOf = t => t.type.num('Population_Value', 0);
/** One ship, and no squadron: a hero who flies alone is one. */
const lone = t => !t.squad || (t.squad.fighters?.filter(f => !f.dead).length === 1 && !!heroOf(t.type.name)) || isHeroType(t.type);
const huge = t => isMega(t.type) || isMegaHull(t.type);

// ---- whom ----

/** A hero's ship, or one a player commands from. */
export const markable = t => {
  const of = t.squad?.type;
  return !!(t.warHero || t.squad?.warHero || isHeroType(t.type) || heroOf(t.type.name) || (of && (isHeroType(of) || heroOf(of.name))));
};

const SHIELD = 'HARD_POINT_SHIELD_GENERATOR',
  ENGINE = 'HARD_POINT_ENGINE';
const works = h => h.alive && !h.crippled; // (one that no shot can hurt can be boarded all the same)
/** Damage a second, as its card has it. */
const force = h =>
  ((h.projDamage || h.proj?.num('Projectile_Damage', 0) || 0) * h.pulses) / Math.max(0.5, (h.rechargeMin + h.rechargeMax) / 2);
const cannon = h => SIEGE_SALVO.parts.some(p => h.def?.name?.toLowerCase().includes(p.toLowerCase())); // (its shots are the salvo's)

/** The hard points a boarding party takes, by their place in the ship's list: the one its ship was told to attack, then what matters most. */
export function boardingAim(u, t) {
  const now = u.world?.time ?? 0,
    parts = t.hardpoints || [],
    order = (u.squad || u).order,
    told = order?.kind === 'attack' && (order.target?.isSquad ? order.target.fighters?.[0] : order.target) === t ? order.hp : null,
    fit = parts.filter(h => works(h) && !(h.warOut > now) && ((h.isWeapon && !cannon(h)) || h.kind === SHIELD || h.kind === ENGINE)),
    rank = h => (h === told ? 0 : h.kind === SHIELD ? (t.maxShield > 0 ? 1 : 4) : h.kind === ENGINE ? (t.isMobile ? 2 : 4) : 3);
  let guns = parts.filter(h => h.isWeapon && works(h) && !(h.warOut > now)).length;
  const out = [];
  fit.sort((a, b) => rank(a) - rank(b) || force(b) - force(a) || parts.indexOf(a) - parts.indexOf(b));
  for (const h of fit) {
    if (out.length >= (huge(t) ? BOARDING.mega : BOARDING.parts)) break;
    if (h.isWeapon && --guns < 1) continue; // never its last gun
    out.push(parts.indexOf(h));
  }
  return out;
}

/** Mega ships, superweapons and stations keep most of their guns. */
export const resists = t => huge(t) || isSuperweapon(t.type) || fixed(t);
const gunsOf = t => (t.hardpoints || []).filter(h => h.isWeapon && h.alive);
const armed = t => !!t.weapon || gunsOf(t).length > 0;

/** Whether the hero's side sees a ship now. */
const sees = (w, u, t) => !t.cloaked && (!w.canSee || w.canSee(u.player, t.squad || t));

/** Why an ability can't be used on a ship, or null (abilities.js useAbility). One nobody sees gets the words for no target at all. */
export function droidRefusal(world, u, kind, t) {
  if (!sees(world, u, t)) return 'Select an enemy target';
  if (!caught(t)) return 'Cannot be used on that target';
  if (kind === PROTOCOL.kind) return markable(t) ? null : 'Only a hero’s or a commander’s ship can be marked';
  if (!lone(t)) return 'Only one ship at a time, not a squadron';
  if (kind === BOARDING.kind) return boardingAim(u, t).length ? null : 'No hard point there can be knocked out';
  return armed(t) ? null : 'That ship has no guns';
}

// ---- at work ----

/** A step of it. True once it is over. */
export function droidStep(world, u, st, t) {
  const d = st.data,
    kind = st.def.kind,
    W = kind === PROTOCOL.kind ? PROTOCOL : kind === BOARDING.kind ? BOARDING : OVERRIDE;
  st.timer = Math.max(0, W.lasts - d.t); // for the button
  if (!t || !caught(t) || d.t >= W.lasts || t.player.team === u.player.team) return true; // (it may have come over to his side)
  const until = world.time + MOMENT;
  if (W === PROTOCOL) u.warMark = t;
  else if (W === BOARDING) {
    d.parts ||= boardingAim(u, t);
    for (const i of d.parts) if (t.hardpoints[i]) t.hardpoints[i].warOut = until;
  } else {
    const some = resists(t);
    gunsOf(t).forEach((h, i) => {
      if (some && i % W.mega) return;
      h.warOut = until;
      h.pulsesLeft = 0; // (what is left of a burst)
    });
    if (!some) t.warMuted = until;
  }
  if (!d.opened) {
    d.opened = true;
    const color = W === PROTOCOL ? [1, 0.25, 0.2] : W === BOARDING ? [1, 0.75, 0.35] : [1, 0.4, 0.85];
    world.beams.push({ a: u, b: t, color, until: world.time + 0.9, width: 5 });
    if (W !== PROTOCOL) world.audio?.play?.('Unit_Ion_Fire_Super_Heavy', t.x, t.y);
  }
  return false;
}

const working = (u, kind) => {
  const st = u?.abilities?.find(s => s.def.kind === kind);
  return st?.active && st.data?.target && !st.data.target.dead ? st : null;
};

/** The ship HK-47 has marked, or null; `u`: he, or the squadron he is. */
export function markedBy(u) {
  const he = u?.fighters?.[0] || u;
  if (!he?.warMark) return null;
  const st = working(he, PROTOCOL.kind);
  if (!st) he.warMark = null; // over, or called off
  return st ? st.data.target : null;
}

/** What a hit from the ship `from` on `target` is multiplied by (sim.js applyDamage): his own guns only. */
export function protocolHit(target, from) {
  if (!from?.warMark) return 1;
  const t = markedBy(from);
  return t && (t === target || (t.squad && t.squad === target.squad)) ? PROTOCOL.damage : 1;
}

// ---- what everyone sees (abilitystate.js, abilityfx.js, herowords.js) ----

const BASE = 512; // a ship has fewer hard points than that, so three of them fit in the one number of a row
export const WORKS = ['gun', 'shield generator', 'engine'];
/** The hard points that a `breach` row names. */
export function boardedParts(u, n) {
  const out = [];
  for (; n > 0; n = Math.floor(n / BASE)) {
    const h = u.hardpoints?.[(n % BASE) - 1];
    if (h) out.push(h);
  }
  return out;
}

// A target that cloaks, or that his side loses sight of, stays marked, boarded or silent for its time, but nobody is told while it lasts:
// the rows go to every page.
export function droidStates(w, u, rows) {
  const on = kind => {
      const d = working(u, kind)?.data;
      return d && sees(w, u, d.target) ? d : null;
    },
    mark = on(PROTOCOL.kind)?.target;
  if (mark) rows.push([mark, 'mark', 0, null], [mark, 'says-marked', 0, null]);
  const party = on(BOARDING.kind);
  if (party?.parts?.length) {
    const first = party.target.hardpoints[party.parts[0]];
    rows.push(
      [party.target, 'breach', party.parts.reduceRight((n, i) => n * BASE + i + 1, 0), null],
      [party.target, 'says-boarded', first?.kind === SHIELD ? 1 : first?.kind === ENGINE ? 2 : 0, null]
    );
  }
  const mute = on(OVERRIDE.kind)?.target;
  if (mute) rows.push([mute, 'silent', 0, null], [mute, 'says-silent', resists(mute) ? 1 : 0, null]);
}

// ---- the computer ----

/** The best of the enemy's ships in reach by `worth`, or null; 0 or less is not worth it. */
function best(world, u, kind, range, worth) {
  let found = null,
    most = 0;
  for (const t of world.units) {
    if (!t.player || t.player.team === u.player.team || t.targetableUnit === false || !caught(t)) continue;
    if (Math.hypot(t.x - u.x, t.y - u.y) > range + (t.hitRadius || 0)) continue;
    const n = worth(t);
    if (n > most && !droidRefusal(world, u, kind, t)) [found, most] = [t, n];
  }
  return found;
}

/** HK-47: the one he can bring down soonest, so rather a hero in a fighter than one on a Star Destroyer. */
const protocolPrey = (world, u) => best(world, u, PROTOCOL.kind, PROTOCOL.range, t => (markable(t) ? 1e6 / (1 + t.health + t.shield) : 0));
/** N-K Necrosis: the largest ship near. */
const boardingPrey = (world, u) => best(world, u, BOARDING.kind, BOARDING.range, t => popOf(t));
/** IG-88: the ship whose guns do most now, by what would fall silent. */
const overridePrey = (world, u) =>
  best(world, u, OVERRIDE.kind, OVERRIDE.range, t => {
    const reach = ((t.maxRange || 0) + 200) ** 2,
      fights = world.units.some(o => o.player?.team === u.player.team && !o.dead && (o.x - t.x) ** 2 + (o.y - t.y) ** 2 < reach);
    return fights ? (gunsOf(t).reduce((n, h) => n + force(h), 0) + (t.weapon ? 10 : 0)) / (resists(t) ? OVERRIDE.mega : 1) : 0;
  });

export const DROIDS = [
  { kind: PROTOCOL.kind, prey: protocolPrey },
  { kind: BOARDING.kind, prey: boardingPrey },
  { kind: OVERRIDE.kind, prey: overridePrey }
];
