// Galactic War fork (GPL-3.0-or-later): hero assignment (GLOBAL_AI_PLAN.md, slice 5).
//
// Decision 67: the AI puts its heroes in its main fleets by fleet make-up, and looks again now
// and then. A hero goes to the main fleet whose preset leans most toward the hero's own class
// (a squadron hero to the fighter screen, a capital-ship hero to the line of battle), the fleet
// with fewer heroes winning a tie. A hero in a fleet that is out on a task stays where it is until
// the task ends. A hero cut off from a fleet's base by enemy space isn't sent to it, and one cut
// off from the fleet it is in goes back to the garrison where it is. Faction leaders keep to their own fleets (leaders.js). A side with no main fleets
// (the Pirates and the Independent Forces) leaves its heroes in the garrisons.
import { isHeroType } from '../factions.js';
import { shipClass, ownReach } from './spending.js';
import { crusadeHost } from '../crusade.js';
import { isHeroShip } from '../heroshipdata.js';
import { bypassRoute, purse } from '../bypass.js';

/** How often (galactic seconds) a side looks at where its heroes are. */
export const HERO_REVIEW = 600;

export function createHeroes(ai) {
  return function assign({ side, at }) {
    if ((side.heroReview ?? -Infinity) > ai.time - HERO_REVIEW) return;
    const mains = ai.fleetsOf(side, 'main').filter(f => f.split && !f.extra);
    if (!mains.length) return;
    side.heroReview = ai.time;
    const leader = ai.fleetsOf(side, 'leader')[0];
    const fleetOf = nid => [...side.fleets.values()].find(f => f.members.has(nid)) || null;
    // Tarkin with the Death Star (superweapons.js, decision 227)
    const commands = nid => ai.fleetsOf(side, 'superweapon').some(f => f.commanderNid === nid);
    const heroes = new Map(mains.map(f => [f.id, 0]));
    const list = [];
    for (const [nid, w] of at) {
      const t = w.record.carries || w.record.type;
      if (!isHeroType(t) || leader?.members.has(nid) || commands(nid) || isHeroShip(t.name, 'avi')) continue; // (envoy.js)
      const now = fleetOf(nid);
      if (now && heroes.has(now.id)) heroes.set(now.id, heroes.get(now.id) + 1);
      list.push({ nid, record: w.record, cls: shipClass(t), now, at: w.fleet.leg ? -1 : w.fleet.planet });
    }
    let moved = 0;
    for (const h of list.sort((a, b) => a.nid - b.nid)) {
      if (h.now?.task || crusadeHost(ai, h.now)) continue;
      // each fleet's other heroes: this one doesn't count against the fleet it's in
      const others = f => heroes.get(f.id) - (f === h.now ? 1 : 0);
      // a fleet away on a task takes no new hero: it would fly out alone
      // in hyperspace: look again next time
      if (h.at < 0) continue;
      const reach = ownReach(ai.g, side.faction, h.at);
      // past enemy worlds when there is no other way (decision 108): what orderMove will do for the hero's ship
      const past = f => {
        const mover = { owner: side.faction, planet: h.at, units: [h.record] },
          way = bypassRoute(ai.g, mover, f.home);
        return !!way && (purse(ai.g, mover)?.credits ?? 0) >= way.toll;
      };
      let open = mains.filter(f => (!f.task || f === h.now) && reach.has(f.home));
      if (!open.length) open = mains.filter(f => (!f.task || f === h.now) && past(f));
      if (!open.length) {
        // nowhere to go: a main fleet that can't gather it lets it go to the garrison here
        const gar = ai.garrisonOf?.(side, h.at);
        if (h.now && heroes.has(h.now.id) && !h.now.task && gar) {
          h.now.members.delete(h.nid);
          heroes.set(h.now.id, heroes.get(h.now.id) - 1);
          gar.members.add(h.nid);
          moved++;
        }
        continue;
      }
      const best = open.slice().sort((a, b) => b.split[h.cls] - a.split[h.cls] || others(a) - others(b) || a.id - b.id)[0];
      if (best === h.now || (h.now && heroes.has(h.now.id) && h.now.split[h.cls] === best.split[h.cls] && others(h.now) <= others(best)))
        continue;
      h.now?.members.delete(h.nid);
      if (h.now && heroes.has(h.now.id)) heroes.set(h.now.id, heroes.get(h.now.id) - 1);
      best.members.add(h.nid);
      heroes.set(best.id, heroes.get(best.id) + 1);
      moved++;
    }
    if (moved) {
      ai.goalEvents?.push({ time: Math.round(ai.time), faction: side.faction, event: 'heroes', target: moved + ' assigned' });
      if (ai.goalEvents?.length > 200) ai.goalEvents.shift();
    }
  };
}
