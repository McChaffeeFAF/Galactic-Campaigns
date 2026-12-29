// Galactic War fork (GPL-3.0-or-later): the shroud and the capitals (DESIGN.md §6 decision 281).
//
// She can't consume a capital; her forces have to attack it, so that she can't wipe everyone out once she grows. So no
// seat goes dark: not a side's capital, nor either of the Rebels' two, nor the last world a side has. Beside one, lost ships
// gather at the world she holds, in the open and with a warning to all, and then attack it as any fleet would. They can be beaten
// where they gather, or at the capital. One they win is hers by arms alone: her influence doesn't lie on it, so any
// fleet can win it back without a hero, and when she is beaten it goes back to whose it was.
//
// What keeps her from a world (shroudWard) keeps her ships from it too. Deterministic. State: `ai.shroud.muster`, `stormed`,
// `aims` (where they were sent) and `born` (the ids of the ships that gathered: they are gone with her, and go to nobody),
// saved with it, in galactic seconds.
import { db } from '../../gamedata.js';
import { stampIds } from '../galaxy.js';
import { laneSealed } from './centerpoint.js';
import { independentShips } from './independents.js';
import { CAPITALS } from './rebelcapitals.js';
import { shroudBlind, shroudStrength, shroudWard } from './shroud.js';

const key = x => String(x || '').toUpperCase();
const typeOf = u => u.carries || u.type;
const popOf = t => t.num?.('Population_Value', 0) || 0;

/** PROVISIONAL. Galactic seconds and population; a pair runs from when it is weakest to its full strength. */
export const STORM = {
  first: 40, // population there at once
  every: 25, // then one ship this often
  most: [100, 300],
  warning: 120, // from the news of it to the earliest attack
  odds: 0.5, // what they want before they attack, less the longer they have waited in full strength
  eases: 240, // 0.05 less for each of these
  floor: 0.3,
  rest: 600 // from one attack to the next gathering
};
const M = STORM;

/** The worlds that never go dark: every capital, both of the Rebels' and the CIS's while they hold them, and a side's last world. */
export function seats(g) {
  const out = new Set((g.players || []).map(p => p.home)),
    held = new Map();
  for (const p of g.planets) {
    if (p.destroyed || p.warPlaceholder || p.background) continue;
    if (CAPITALS[key(p.owner)]?.includes(p.name)) out.add(p.index);
    held.set(key(p.owner), [...(held.get(key(p.owner)) || []), p.index]);
  }
  for (const p of g.players || []) if (held.get(key(p.faction))?.length === 1) out.add(held.get(key(p.faction))[0]);
  return out;
}

/** Notes the worlds she has just won in battle: hers now, not before, and not under her influence. */
export function stormed(ai, now, tell) {
  const s = ai.shroud,
    was = s.stormed || [];
  s.stormed = now.filter(p => was.includes(p) || (!s.worlds.includes(p) && !(s.taint?.[p] > 0)));
  for (const p of s.stormed) if (!was.includes(p)) tell(p);
}

/** Whose the worlds her ships were sent to are, for when she is beaten: noted for as long as they aren't hers. */
export function whose(ai, lost) {
  const s = ai.shroud;
  for (const p of s.aims || []) {
    const owner = ai.g.planets[p].owner;
    if (key(owner) !== key(lost) && db.faction(owner)) (s.from ||= {})[p] = owner;
  }
}

const shipsAt = (ai, p, lost) =>
  ai.g.fleets.flatMap(f => (!f.leg && f.planet === p && key(f.owner) === key(lost) ? f.units.filter(u => !u.dead) : []));

/** Whether her ships could go from one of her worlds to a seat now. */
const open = (ai, from, to, lost) => {
  const p = ai.g.planets[to];
  if (!p || p.destroyed || p.warPlaceholder || p.restricted || p.background || ai.g.planets[from].destroyed) return false;
  if (key(p.owner) === key(lost) || shroudBlind(p.owner)) return false;
  return !laneSealed(ai.g, from, to) && !shroudWard(ai, to);
};

/** The seat beside her worlds that is the most weakly held, and where to gather for it. */
export function nextSeat(ai, lost) {
  const all = seats(ai.g);
  let best = null;
  for (const from of ai.shroud.worlds)
    for (const { to } of ai.g.links[from] || []) {
      if (!all.has(to) || !open(ai, from, to, lost)) continue;
      const holds = ai.fightTools.defence(to, lost, { reach: 0 });
      if (!best || holds < best.holds || (holds === best.holds && (to < best.to || (to === best.to && from < best.from))))
        best = { from, to, holds };
    }
  return best && { from: best.from, to: best.to };
}

/** One lost ship comes to where they gather, while there is room. Which one goes by their number: the same in every copy of the war. */
function join(ai, lost, place) {
  const s = ai.shroud,
    m = s.muster,
    [least, most] = M.most,
    room = least + (most - least) * shroudStrength(ai) - shipsAt(ai, m.from, lost).reduce((n, u) => n + popOf(typeOf(u)), 0),
    fit = independentShips().filter(t => popOf(t) <= room);
  if (!fit.length) return 0;
  s.gathered = (s.gathered || 0) + 1;
  const type = fit[(s.gathered * 7) % fit.length],
    before = new Set(shipsAt(ai, m.from, lost));
  place(ai.g.planets[m.from], lost, type, ai.g.fleets);
  stampIds(ai.g);
  for (const u of shipsAt(ai, m.from, lost)) if (!before.has(u)) (s.born ||= []).push(u.nid);
  return popOf(type);
}

/** Each step while her home is veiled (shroudwar.js). `tell(what, p, more)` is the news. */
export function stormStep(ai, { lost, battle, place, tell }) {
  const s = ai.shroud,
    g = ai.g;
  if (!ai.fightTools) return;
  if (!s.muster) {
    if (!s.worlds.length || ai.time < (s.storms ?? 0)) return;
    const next = nextSeat(ai, lost);
    s.storms = ai.time + 30; // looked for again then, if there is none
    if (!next || battle(next.from)) return;
    s.muster = { ...next, since: ai.time, next: ai.time + M.every };
    for (let pop = 0, n = 0; pop < M.first && n < 40; n++) {
      const came = join(ai, lost, place);
      if (!came) break;
      pop += came;
    }
    tell('musters', next.to, { at: g.planets[next.from].name });
    ai.invalidate?.();
    return;
  }
  const m = s.muster;
  if (battle(m.from)) return;
  if (key(g.planets[m.from].owner) !== key(lost) || !open(ai, m.from, m.to, lost) || !seats(g).has(m.to)) {
    s.muster = undefined;
    s.storms = ai.time + M.rest;
    return;
  }
  if (ai.time < m.next) return;
  m.next = ai.time + M.every;
  if (join(ai, lost, place)) {
    m.full = undefined;
    ai.invalidate?.();
  } else m.full ??= ai.time;
  if (ai.time < m.since + M.warning) return;
  const side = { faction: lost },
    at = ai.index(side),
    fleet = { members: shipsAt(ai, m.from, lost).map(u => u.nid) },
    mine = ai.fightTools.fleetPower(fleet, at),
    theirs = ai.fightTools.defence(m.to, lost, { reach: 0 }),
    chance = mine ** 2 / (mine ** 2 + theirs ** 2 || 1),
    need = m.full === undefined ? M.odds : Math.max(M.floor, M.odds - 0.05 * Math.floor((ai.time - m.full) / M.eases));
  if (!fleet.members.length || chance < need) return;
  if (!ai.moveFleet(side, fleet, m.to, at, undefined, () => [m.to])) return;
  if (!(s.aims ||= []).includes(m.to)) s.aims.push(m.to);
  whose(ai, lost);
  s.muster = undefined;
  s.storms = ai.time + M.rest;
  tell('strikes', m.to, { at: g.planets[m.from].name, chance: Math.round(chance * 100) / 100 });
}
