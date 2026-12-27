// Galactic War fork (GPL-3.0-or-later): the computer's use of interdictors (DESIGN.md §6 decision 363).
//
// A gravity well keeps every enemy fleet from jumping out while it is on. The war AI never switched one on, so a dreadnought that was
// losing always got away. Now a computer's ship with a well (and a commander's under auto command):
//   - stays behind its group's main ship, away from the enemy,
//   - has the well on while an enemy dreadnought is in the battle and out of reach of it. A running well stops the ship's own engines,
//     so it goes off and the ship falls back when the dreadnought comes near; once that is badly hurt, and would flee, the well stays on.
// Groups led by a capital ship go for a dreadnought their side has trapped; a side whose own dreadnought is trapped goes for the
// ship that holds it. The commanders held are told so, and by which ship. The main factions keep one or two in each main fleet
// (ai/spending.js).
//
// Deterministic: no random numbers, no state outside the battle.
import { useAbility } from '../abilities.js';
import { MASS_SHADOW } from './heroshipdata.js';

/** PROVISIONAL: how far behind its main ship an interdictor stays, how far a group goes for such a prize (shares of the AI's radius);
 *  `safe`: how far from a dreadnought a well is started, `near`: where it goes off again (shares of its longest guns' reach); `hurt`: below this share of its hull it is held at any price. */
export const WELL = { behind: 0.6, reach: 1.5, safe: 0.75, near: 0.65, hurt: 0.6 };
/** How many interdictors a main fleet keeps, from this tech on. */
export const WELLS_KEPT = [
  [5, 2],
  [0, 1]
];
export const wellsKept = tech => WELLS_KEPT.find(([from]) => tech >= from)[1];

const well = u => u.abilities?.find(a => a.def.kind === 'INTERDICT') || null;
const big = u => u.type.categories().has('DREADNOUGHT');

const known = new WeakMap();
/** A hull made to hold others: not a dreadnought with a well of its own, nor the Mass Shadow Generator, which has to go forward. */
export function isInterdictor(t) {
  if (!t?.sub) return false;
  if (!known.has(t)) {
    const kinds = t.sub('Unit_Abilities_Data').flatMap(n =>
      n.children.map(a =>
        String(a.val?.('Type') || '')
          .trim()
          .toUpperCase()
      )
    );
    known.set(t, kinds.includes('INTERDICT') && !kinds.includes(MASS_SHADOW.kind) && !t.categories().has('DREADNOUGHT'));
  }
  return known.get(t);
}

/** The ships whose wells hold `team` in the battle now. */
export const wellsAgainst = (w, team) =>
  w.units.filter(u => !u.dead && !u.hyper && u.player?.team && u.player.team !== team && !u.player.team.mapSide && well(u)?.active);

/** Switches a computer ship's well on or off. */
export function useWell(w, u) {
  const st = well(u);
  if (!st || u.hyper) return;
  const foes = w.units.filter(
      o => !o.dead && !o.hyper && o.player?.id >= 0 && o.player.team !== u.player.team && !o.player.team.mapSide && big(o)
    ),
    clear = o => Math.sqrt(d2(o, u)) > (o.maxRange || 0) * (st.active ? WELL.near : WELL.safe);
  const want = foes.length > 0 && (big(u) || foes.every(clear) || foes.some(o => o.health < WELL.hurt * o.maxHealth));
  if (want !== !!st.active) useAbility(w, u, 'INTERDICT', want);
}

/** What `team` goes for first, of the enemy ships in the battle: { hold: dreadnoughts it has trapped, free: ships that trap its own }. */
export function prizes(w, team, enemies) {
  const ships = enemies.flatMap(C => C.ships);
  const ours = w.units.filter(u => !u.dead && !u.hyper && u.player?.team === team);
  return {
    hold: ours.some(u => well(u)?.active) ? ships.filter(big) : [],
    free: ours.some(big) ? ships.filter(u => well(u)?.active) : []
  };
}

const d2 = (a, b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
/** The prize a group with main ship `m` goes for, as an enemy group of its own, or null. `leads`: whether a capital ship leads it. */
export function prizeFor(m, found, r, leads) {
  let best = null,
    bd = (r * WELL.reach) ** 2;
  for (const u of [...(found?.free || []), ...(leads ? found?.hold || [] : [])]) {
    const d = d2(u, m);
    if (d < bd || (d === bd && best && u.id < best.id)) {
      bd = d;
      best = u;
    }
  }
  return best && { kind: 'engage', C: { team: best.player.team, ships: [best], pop: 0 }, ship: best, d: Math.sqrt(bd), prize: true };
}

/** Where an interdictor waits: behind `m`, the ship it follows, as seen from the nearest of the enemy ships. Null when there are none. */
export function behind(m, enemies, r) {
  let foe = null,
    bd = Infinity;
  for (const C of enemies)
    for (const u of C.ships) {
      const d = d2(u, m);
      if (d < bd || (d === bd && u.id < foe.id)) [bd, foe] = [d, u];
    }
  const l = Math.sqrt(bd);
  if (!foe || !(l > 1)) return null;
  const f = (r * WELL.behind) / l;
  return { x: m.x + (m.x - foe.x) * f, y: m.y + (m.y - foe.y) * f };
}

/** What a commander is told when a well first holds their side. */
export const trappedText = name => `TRAPPED: the gravity well of ${name} holds you here. Destroy it to jump out`;

/** Calls `tell(team, ship)` when a side with commanders in the battle comes under a well, and `tell(team, null)` once it is free. */
export function watchWells(w, held, teams, tell) {
  for (const team of teams) {
    const by = wellsAgainst(w, team)[0] || null;
    if (!by === !held.get(team)) continue;
    held.set(team, by);
    tell(team, by);
  }
}
