// Galactic War fork (GPL-3.0-or-later): Kyp Durron's Force Strike, and what it does to him (DESIGN.md §6 decision 441).
//
// He gathers himself for a moment, then hits one ship hard. Each strike is remembered for two minutes. The third within that time is
// one too many: it hits every ship around the target, friend or foe, and leaves him unable to strike for a while. So he can be used
// without harm by whoever waits, and everyone can see how near he is (abilitystate.js, herowords.js). The computer doesn't take the
// last step unless it costs the enemy far more.
//
// Heroes, players' ships, mega ships and superweapons are hurt by a share at most, and never destroyed by it. Deterministic: no random
// numbers. The strikes are kept on the ability, `st.warUses`, times of the battle; a saved battle keeps them (shotsave.js).
import { STRIKE as S } from './heroshipdata.js';
import { beyondReach } from './devour.js';
import { caught, fixed } from './shadowwell.js';

/** The strikes that still count against him. */
export const recent = (st, time) => (st.warUses || []).filter(t => time - t < S.window);
const strikeOf = u => u.abilities?.find(s => s.def.kind === S.kind);

function hit(world, u, t) {
  const foe = t.player.team !== u.player.team,
    spared = beyondReach(world, t),
    floor = Math.min(t.health, t.maxHealth * 0.05),
    could = t.cannotDie;
  if (spared) t.cannotDie = true;
  world.damage(t, spared ? Math.min(S.damage, t.maxHealth * S.share) : S.damage, {
    damageType: 'Damage_Default',
    attacker: foe ? u.player : null,
    x: t.x,
    y: t.y,
    z: t.z
  });
  if (!spared) return;
  t.cannotDie = could;
  t.health = Math.max(t.health, floor);
}

/** A step of it. Something true once it is over; `spent`: how long he then has to wait, if not as usual. */
export function strikeStep(world, u, st, t) {
  if (!t || t.dead || !caught(t)) return { spent: 0.5 }; // it was lost before he struck: nothing happened
  st.timer = Math.max(0, S.charge - st.data.t); // for the button
  if (st.data.t < S.charge) return null;
  const uses = [...recent(st, world.time), world.time],
    dark = uses.length >= S.most;
  st.warUses = dark ? [] : uses;
  world.beams.push({ a: u, b: t, color: dark ? [1, 0.3, 0.8] : [0.75, 0.55, 1], until: world.time + 0.7, width: 9 });
  world.audio?.play?.('Unit_Ion_Fire_Super_Heavy', t.x, t.y);
  world.fx.flash(t.x, t.y, t.z || 0, dark ? S.radius : (t.hitRadius || 60) * 1.4, 0xff66cc);
  if (!dark) hit(world, u, t);
  else {
    st.warDark = world.time;
    for (const o of world.units.slice())
      if (o !== u && !o.dead && caught(o) && Math.hypot(o.x - t.x, o.y - t.y) - (o.hitRadius || 0) < S.radius) hit(world, u, o);
  }
  return { spent: dark ? S.spent : 0 };
}

/** Rows for abilitystate.js. */
export function strikeStates(w, u, rows) {
  const st = strikeOf(u);
  if (!st) return;
  if (st.active && st.data?.target && !st.data.target.dead) rows.push([st.data.target, 'mark', 0, null]);
  const n = recent(st, w.time).length;
  if (n) rows.push([u, 'says-temper', n, null]);
  if (n === S.most - 1) rows.push([u, 'temper', 0, null]);
  if (w.time - (st.warDark ?? -99) < 6) rows.push([u, 'spent', 0, null], [u, 'says-temper', S.most, null]);
}

const worth = t => t.type.num('Population_Value', 0) || (t.isFighter ? 0.25 : 0);

/** Whom a computer-run Kyp strikes, or null: the largest ship in reach; with one strike left, only where it costs the enemy much more. */
export function strikePrey(world, u, st) {
  const last = recent(st, world.time).length >= S.most - 1,
    seen = world.units.filter(t => t !== u && caught(t));
  let best = null,
    most = 0;
  for (const t of seen) {
    if (t.player.team === u.player.team || t.isFighter || t.targetableUnit === false || (world.canSee && !world.canSee(u.player, t)))
      continue;
    if (Math.hypot(t.x - u.x, t.y - u.y) > S.range) continue;
    let n = worth(t) || (fixed(t) ? 10 : 1);
    if (last) {
      let friends = 0;
      n = 0;
      for (const o of seen)
        if (Math.hypot(o.x - t.x, o.y - t.y) - (o.hitRadius || 0) < S.radius)
          if (o.player.team === u.player.team) friends += worth(o);
          else n += worth(o);
      if (friends > n * 0.25 || n < 30) continue;
    }
    if (n > most) [best, most] = [t, n];
  }
  return best;
}
