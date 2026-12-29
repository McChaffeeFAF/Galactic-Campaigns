// Galactic War fork (GPL-3.0-or-later): Avi Singh, Senator of Raxus, on the galaxy map (DESIGN.md §6 decision 465).
//
//   - Voice of Raxus: CIS worlds within RAXUS.reach jumps of where he is parked earn more (galacticeconomy.js planetIncome).
//   - While he stays at a CIS world next to an Independent one, he talks its people round: after RAXUS.stay seconds undisturbed it joins
//     the CIS with its station and its ships. Everyone is told when he begins, and where he is. It ends with nothing when he leaves or is
//     lost, when there is a battle at either world, when his world is no longer the CIS's, or when the other changes hands or somebody
//     else's ships come to it. He talks from next door, since his ship over the world itself would mean a battle with its garrison.
//     A fleet that is hidden from everybody changes nothing, or the broken talks would give it away: it doesn't begin a battle either.
//   - Never a capital, and never a world of anybody but the Independents. Not the Pirates: nobody speaks for them.
//
// Run by the computer he has a fleet of his own ('envoy'), which joins no attack: it flies from danger, and to a safe world next to one he
// can win. By hand he goes where he is sent, and all of this holds wherever that is.
//
// Deterministic, no rolls. `ai.raxus` (saved by warai.js): { next: when he can begin again, on?: { p, at, since, broken? } }.
import { laneSealed } from './centerpoint.js';
import { WAR_INDEPENDENTS } from './factions.js';
import { isHeroShip, RAXUS } from './heroshipdata.js';
import { changeHands, turn } from './shroudwar.js';
import { hidden } from '../galacticrelation.js';
import { usable } from './warevents.js';
import { ownReach } from './ai/spending.js';
import { planetCreditValue } from '../planetstats.js';
import { voicePlace } from './raxusvoice.js';

const key = x => String(x || '').toUpperCase();
const CIS = 'CIS';
const LOOK = 2; // seconds between looks
const fights = (ai, p) => !!ai.game?.warZones?.at?.(p);
const parked = (g, p) => g.fleets.filter(f => !f.leg && f.planet === p && f.units.some(u => !u.dead));
const log = (ai, event, p) =>
  ai.goalEvents?.push({ time: Math.round(ai.time), faction: CIS, event: 'raxus-' + event, target: ai.g.planets[p].name });

/** Whether world p can be talked round from `at` now. */
function willing(ai, at, p) {
  const g = ai.g,
    planet = g.planets[p];
  return (
    usable(g, planet) &&
    key(planet.owner) === key(WAR_INDEPENDENTS) &&
    !laneSealed(g, at, p) &&
    !g.players.some(o => o.home === p) &&
    !fights(ai, p) &&
    parked(g, p).every(f => key(f.owner) === key(WAR_INDEPENDENTS) || hidden(f))
  );
}
const holdsOut = (ai, at) => key(ai.g.planets[at]?.owner) === CIS && !fights(ai, at);
const worth = p => (p.warHoldings || 0) + planetCreditValue(p);

/** The world he would win from `at`: the richest, or -1. */
export function raxusPick(ai, at) {
  if (!holdsOut(ai, at)) return -1;
  let best = -1;
  for (const { to } of ai.g.links[at] || [])
    if (willing(ai, at, to)) {
      const d = best < 0 ? 1 : worth(ai.g.planets[to]) - worth(ai.g.planets[best]);
      if (d > 0 || (d === 0 && to < best)) best = to;
    }
  return best;
}

/** Each step (warai.js). */
export function raxusStep(ai) {
  const s = (ai.raxus ||= { next: 0 }),
    g = ai.g;
  if (ai.time < (s.look || 0)) return;
  s.look = ai.time + LOOK;
  const at = voicePlace(g);
  if (s.on) {
    const { p, at: from, since } = s.on,
      ok = !s.on.broken && at === from && holdsOut(ai, from) && willing(ai, from, p);
    if (ok && ai.time - since < RAXUS.stay) return;
    delete s.on;
    s.next = ai.time + (ok ? RAXUS.rest : RAXUS.again);
    if (ok) {
      turn(ai, p, CIS, WAR_INDEPENDENTS);
      changeHands(ai, p, CIS);
      if (ai.game?.story) ai.game.story.objectCache = null;
      ai.game?.mergeFleets?.();
      ai.game?.syncFleetViews?.();
      ai.invalidate?.();
    }
    log(ai, ok ? 'won' : 'stopped', p);
    ai.game?.warRaxus?.(ok ? 'won' : 'stopped', g.planets[p], g.planets[from]);
    return;
  }
  if (at < 0 || ai.time < s.next) return;
  const p = raxusPick(ai, at);
  if (p < 0) return;
  s.on = { p, at, since: ai.time };
  log(ai, 'began', p);
  ai.game?.warRaxus?.('began', g.planets[p], g.planets[at]);
}

/** What everyone is told (notices.js). */
export function raxusText(what, world, at) {
  if (what === 'began')
    return `Avi Singh is asking ${world} to join the CIS. It will in ${RAXUS.stay / 60} minutes, unless there is a battle there or at ${at}, where he is.`;
  if (what === 'won') return `${world} has joined the CIS, won over by Avi Singh.`;
  return `Avi Singh’s talks with ${world} are broken off.`;
}

/** The computer's: his own fleet, away from the fighting. A behaviour of warai.js. */
export const createEnvoy = ai =>
  function envoy({ side, at }) {
    if (key(side.faction) !== CIS || !ai.fightTools) return;
    const he = [...at].find(([, w]) => isHeroShip((w.record.carries || w.record.type)?.name, 'avi')),
      [mine, ...more] = ai.fleetsOf(side, 'envoy');
    for (const f of more) side.fleets.delete(f.id);
    if (!he) return void (mine && side.fleets.delete(mine.id));
    const [nid, w] = he;
    for (const f of side.fleets.values()) if (f !== mine) f.members.delete(nid);
    const fleet = mine || ai.newFleet(side, 'envoy', w.fleet.planet, { cap: 0 });
    fleet.members.add(nid);
    const here = w.fleet.leg ? -1 : w.fleet.planet;
    if (here < 0 || fights(ai, here)) return;
    fleet.home = here;
    const g = ai.g,
      s = ai.raxus || { next: 0 },
      danger = p => ai.fightTools.attackers(p, side.faction) > 0 || fights(ai, p),
      own = p => key(g.planets[p].owner) === CIS && usable(g, g.planets[p]);
    const safe = own(here) && !danger(here);
    if (safe && (s.on || raxusPick(ai, here) >= 0)) return;
    // (while he has to wait, a safe world is good enough until shortly before)
    if (safe && ai.time < s.next - RAXUS.early) return;
    const reach = [...ownReach(g, side.faction, here)].filter(([p]) => p !== here && own(p) && !danger(p)),
      good = reach.filter(([p]) => raxusPick(ai, p) >= 0),
      to = (good.length ? good : safe ? [] : reach).sort((a, b) => a[1] - b[1] || a[0] - b[0])[0]?.[0];
    if (to === undefined) return;
    if (ai.moveFleet(side, fleet, to, at)) fleet.home = to;
  };
