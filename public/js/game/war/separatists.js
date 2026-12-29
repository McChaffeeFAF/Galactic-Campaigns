// Galactic War fork (GPL-3.0-or-later): what three Separatist heroes do in a battle (DESIGN.md §6 decision 465). Avi Singh's work is on the
// map (envoy.js), and so is what Mar Tuuk learns (study.js).
//
//   - Mar Tuuk's Study the Enemy: in a battle he is in, CIS ships do more damage to the sides he has fought before (`w.warStudy`, which
//     comes with the battle's set-up).
//   - Whorm Loathsom's Theatre Shield: a field round his ship that takes what is shot into it from outside, for his side's ships in it,
//     until its strength is spent. Whoever flies inside shoots freely. It is asked per hit, and one look at two distances answers.
//   - Durge's Regeneration: his ship mends its hull and its hard points, slowly under heavy fire.
//
// Deterministic: no random numbers. What the shield has left is on the ability, so it is saved with it (shotsave.js).
import { heroOf, REGEN, THEATRE } from './heroshipdata.js';
import { caught } from './shadowwell.js';

const key = x => String(x || '').toUpperCase();
const CIS = 'CIS';
const heroes = new WeakMap();
const heroName = u => {
  if (!u.type) return null;
  if (!heroes.has(u.type)) heroes.set(u.type, heroOf(u.type.name)?.hero || null);
  return heroes.get(u.type);
};

// ---- Mar Tuuk ----

const learned = (w, player) => (player && w.warStudy?.[key(player.factionName)]) || 0;
/** What a hit is multiplied by (sim.js applyDamage). */
export const studyHit = (w, target, from) =>
  w.warStudyOn && from?.player && key(from.player.factionName) === CIS ? 1 + learned(w, target.player) : 1;

// ---- Whorm Loathsom ----

/** Whether a field still stands: `s` is a ship's `warUnder`. */
const stands = (w, s) => !!s && s.st.active && s.st.data === s.d && s.d.left > 0 && !s.u.dead && s.until > w.time;

/** A step of the shield (abilities.js). True once it is over. */
export function theatreStep(w, u, st, dt) {
  const d = st.data;
  d.left ??= THEATRE.strength;
  st.timer = Math.max(0, THEATRE.lasts - d.t); // for the button
  if (d.t >= THEATRE.lasts || d.left <= 0) return true;
  if ((d.pulse = (d.pulse || 0) - dt) > 0) return false;
  d.pulse = 0.25;
  for (const t of w.units)
    if (
      t.player?.team === u.player.team &&
      caught(t) &&
      Math.hypot(t.x - u.x, t.y - u.y) <= THEATRE.radius &&
      !(t.warUnder?.d !== d && stands(w, t.warUnder))
    )
      t.warUnder = { u, st, d, until: w.time + 0.5 };
  return false;
}

/** What is left of a hit once a Theatre Shield has taken its part (sim.js applyDamage). */
export function theatreHit(w, target, from, amount) {
  const s = target.warUnder;
  if (!from || !stands(w, s) || from.player?.team === target.player?.team) return amount;
  const { u, d } = s,
    r2 = THEATRE.radius ** 2;
  if ((from.x - u.x) ** 2 + (from.y - u.y) ** 2 <= r2 || (target.x - u.x) ** 2 + (target.y - u.y) ** 2 > r2) return amount;
  const took = Math.min(amount, d.left);
  d.left -= took;
  return amount - took;
}

/** Whether a computer-run Loathsom raises it: ships of his side near him are being shot at, from outside. */
export function theatreNeeded(w, u) {
  let hit = 0,
    pop = 0,
    foe = false;
  for (const t of w.units) {
    if (t.isFighter || t.squad || !caught(t) || !(t.player?.id >= 0)) continue;
    const far = Math.hypot(t.x - u.x, t.y - u.y);
    if (t.player.team !== u.player.team) foe ||= far > THEATRE.radius && far < THEATRE.radius * 3;
    else if (far < THEATRE.radius * 0.9) {
      pop += t.type.num('Population_Value', 0);
      if (w.time - (t.lastHitTime ?? -99) < 3) hit++;
    }
  }
  return foe && hit >= THEATRE.when.hit && pop >= THEATRE.when.pop;
}

// ---- Durge ----

/** Whether he is under fire too heavy to mend at full speed. */
export const pressed = (w, u) => w.damageRate(u) > (u.maxHealth + u.maxShield) * REGEN.heavy;
const wounded = u => u.health < u.maxHealth || u.hardpoints?.some(h => h.destroyable && h.alive && h.health < h.maxHealth);

function regenerate(w, u, secs) {
  const slow = pressed(w, u),
    by = REGEN.hull * secs * (slow ? REGEN.slowed : 1),
    mend = x => (x.health = Math.min(x.maxHealth, x.health + x.maxHealth * by));
  if (u.health > 0 && u.health < u.maxHealth) mend(u);
  // Hard points as well, for the hull is never far above what they have left (sim.js pullPools). A lost one comes back with a good
  // share of its health at once: with a little it would stop a whole shot, again and again.
  const parts = (u.hardpoints || []).filter(h => h.destroyable && h.alive);
  for (const h of parts) if (h.health > 0 && h.health < h.maxHealth) mend(h);
  if (slow || Math.floor(w.time / REGEN.every) === Math.floor((w.time - secs) / REGEN.every)) return;
  const lost = parts.find(h => !(h.health > 0));
  if (lost) lost.health = lost.maxHealth * REGEN.grown;
}

// ---- each half second (herobattle.js heroTick), and what everyone sees ----

export function separatistBeat(w, secs) {
  w.warStudyOn = false;
  for (const u of w.units) {
    const hero = heroName(u);
    if (u.dead || !hero) continue;
    if (hero === 'tuuk') w.warStudyOn = !u.hyper;
    else if (hero === 'durge' && !u.hyper) regenerate(w, u, secs);
  }
}

export function separatistStates(w, u, rows) {
  const hero = heroName(u);
  if (hero === 'tuuk' && w.warStudy) {
    const most = Math.max(0, ...w.players.filter(p => p.team !== u.player?.team).map(p => learned(w, p)));
    if (most > 0) rows.push([u, 'studied', 0, null], [u, 'says-studied', Math.round(most * 100), null]);
  } else if (hero === 'loathsom') {
    const d = u.abilities?.find(s => s.def.kind === THEATRE.kind && s.active)?.data;
    if (d) {
      const left = Math.ceil((100 * Math.max(0, d.left ?? THEATRE.strength)) / THEATRE.strength);
      rows.push([u, 'theatre', left, null], [u, 'says-theatre', left > 50 ? 2 : left > 25 ? 1 : 0, null]);
    }
  } else if (hero === 'durge' && wounded(u)) {
    const slow = pressed(w, u);
    if (!slow) rows.push([u, 'mend', 0, null]);
    rows.push([u, 'says-regen', slow ? 1 : 0, null]);
  }
}
