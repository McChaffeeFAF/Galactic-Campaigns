// Galactic War fork (GPL-3.0-or-later): how the war's computer factions use Centerpoint Station (DESIGN.md §6 decision 262).
//
// Whoever holds Corellia from era 3 has it (war/centerpoint.js has its powers). They close the lanes to a world of theirs that a
// stronger fleet is on its way to; or else seize a fleet they are sure to beat over Corellia, as long as one more battle there is
// not too likely to break the station. Everyone wants Corellia more from then on.
import { hidden, enemy } from '../../galacticrelation.js';
import { CENTERPOINT as C, centerpointCondition, centerpointRisk, centerpointSite, centerpointState, seal, seize } from '../centerpoint.js';
import { odds } from './fighting.js';
import { isSuperweapon } from './megaships.js';

const key = x => String(x || '').toUpperCase();
const typeOf = u => u.carries || u.type;
const popOf = u => typeOf(u).num('Population_Value', 0);

/** PROVISIONAL, all of it. The odds they want over Corellia, the least population worth it, and the most risk they take. */
export const SEIZE_ODDS = 0.8;
export const SEIZE_LEAST = 100;
export const SEIZE_RISK = 0.46; // (the first five battles, as before decision 382)
/** A world of theirs is sealed when its odds against what is coming are under this, and it earns or holds something. */
export const SEAL_ODDS = 0.4;
/** What Corellia is worth to a side that doesn't hold it, beside its goals (goals.js goalBonus). */
export const CENTERPOINT_BONUS = 1.5;
/** These hold garrisons only and use nothing. */
const IDLE = ['PIRATES', 'INDEPENDENTS', 'NEUTRAL', 'HOSTILE'];

/** The fleets that can be seized: [{ p, owner, nids, pop, power }], biggest first. `only`: count just these ships (a Set of record ids). */
export function seizable(ai, faction, { foe = enemy, busy = () => false, power, only = null }) {
  const g = ai.g,
    site = centerpointSite(g).index,
    by = new Map();
  for (const f of g.fleets) {
    if (f.leg || f.planet < 0 || f.planet === site || hidden(f) || busy(f.planet) || g.planets[f.planet].warPlaceholder) continue;
    if (f.planet === g.warSealed || IDLE.includes(key(f.owner)) || !foe(faction, f.owner)) continue;
    const k = f.planet + '|' + key(f.owner);
    if (!by.has(k)) by.set(k, { p: f.planet, owner: f.owner, nids: [], pop: 0, power: 0, never: false });
    const row = by.get(k);
    for (const u of f.units) {
      if (u.dead) continue;
      // (never a fleet with a superweapon)
      if (isSuperweapon(typeOf(u))) row.never = true;
      if (!Number.isInteger(u.nid) || (only && !only.has(u.nid))) continue;
      row.nids.push(u.nid);
      row.pop += popOf(u);
      row.power += power(u, f.owner);
    }
  }
  return [...by.values()].filter(r => !r.never && r.nids.length).sort((a, b) => b.pop - a.pop || a.p - b.p);
}

export function createCenterpoint(ai, { foe = enemy } = {}) {
  const g = ai.g,
    lure = ai.goalBonus,
    busy = p => !!ai.game?.warZones?.at(p),
    log = (side, e) => ai.goalEvents.push({ time: Math.round(ai.time), faction: side.faction, weapon: 'Centerpoint', ...e });

  ai.goalBonus = (side, p) => {
    const w = lure?.(side, p) || 0,
      site = centerpointSite(g);
    if (p !== site?.index || key(site.owner) === key(side.faction)) return w;
    return centerpointCondition(ai) === 'active' ? w + CENTERPOINT_BONUS : w;
  };

  /** A world of the side's that something stronger is on its way to, with a lane still to go before the last: the most in danger. */
  function endangered(side, t) {
    const coming = new Map();
    for (const f of g.fleets) {
      if (!f.leg || f.dest < 0 || f.leg.b === f.dest || hidden(f) || !foe(side.faction, f.owner)) continue;
      const n = f.units.reduce((s, u) => s + (u.dead ? 0 : t.recordPower(u, f.owner)), 0);
      coming.set(f.dest, (coming.get(f.dest) || 0) + n);
    }
    let best = null;
    for (const [p, n] of coming) {
      const planet = g.planets[p];
      if (key(planet.owner) !== key(side.faction) || planet.destroyed || busy(p)) continue;
      const own = t.holders(p, planet.owner);
      if (!(own > 0) || odds(own, n) >= SEAL_ODDS) continue; // an empty world is not worth it
      if (!best || n > best.n) best = { p, n };
    }
    return best;
  }

  return function centerpoint({ side }) {
    const site = centerpointSite(g),
      t = ai.fightTools;
    if (!site || !t || key(site.owner) !== key(side.faction) || IDLE.includes(key(side.faction))) return;
    if (centerpointCondition(ai) !== 'active') return;
    const s = centerpointState(ai);
    if (!s.told) {
      s.told = true;
      log(side, { event: 'superweapon-built', planet: site.name });
      ai.game?.warCenterpoint?.('active', site, { by: side.faction });
    }
    // what fights here now: not what is on its way
    const here = () =>
      t.stationPower(site.index) +
      [...(t.view().at.get(site.index) || [])].reduce((n, [f, w]) => n + (key(f) === key(side.faction) ? w : 0), 0);
    if (s.aim) {
      if (ai.time < s.aim.at || busy(s.aim.p)) {
        if (ai.time < s.aim.at + C.warning * 3) return;
      }
      const aim = s.aim;
      s.aim = null;
      s.next = ai.time + C.every;
      // given up when the battle was never decided, or Corellia is under attack itself
      // or when what is left there is no longer a foe's, has a superweapon with it now, or would beat what is left here
      const now = busy(site.index)
        ? null
        : seizable(ai, side.faction, { foe, busy, power: (u, o) => t.recordPower(u, o), only: new Set(aim.nids) }).find(
            r => r.p === aim.p && key(r.owner) === key(aim.owner) && odds(here(), r.power) >= SEIZE_ODDS
          );
      const ships = now ? seize(ai, now) : 0;
      log(side, {
        event: ships ? 'superweapon-hit' : 'superweapon-missed',
        kind: 'seize',
        planet: g.planets[aim.p].name,
        owner: aim.owner,
        ships
      });
      ai.game?.warCenterpoint?.(ships ? 'seized' : 'missed', g.planets[aim.p], { owner: aim.owner, ships });
      return;
    }
    if (ai.time < (s.next || 0) || busy(site.index)) return;
    const risk = endangered(side, t);
    if (risk) {
      seal(ai, risk.p, side.faction);
      log(side, { event: 'superweapon-shot', kind: 'seal', planet: g.planets[risk.p].name });
      ai.game?.warCenterpoint?.('sealed', g.planets[risk.p], { by: side.faction, seconds: C.sealed });
      return;
    }
    if (centerpointRisk(ai) > SEIZE_RISK) return;
    const mine = here(),
      prey = seizable(ai, side.faction, { foe, busy, power: (u, o) => t.recordPower(u, o) }).find(
        r => r.pop >= SEIZE_LEAST && odds(mine, r.power) >= SEIZE_ODDS
      );
    if (!prey) return;
    s.aim = { p: prey.p, owner: prey.owner, nids: prey.nids, by: side.faction, at: ai.time + C.warning };
    log(side, { event: 'superweapon-aim', kind: 'seize', planet: g.planets[prey.p].name, owner: prey.owner, pop: prey.pop });
    ai.game?.warCenterpoint?.('aim', g.planets[prey.p], { by: side.faction, owner: prey.owner, seconds: C.warning });
  };
}
