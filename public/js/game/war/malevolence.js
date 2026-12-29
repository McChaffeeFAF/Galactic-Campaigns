// Galactic War fork (GPL-3.0-or-later): the Malevolence returns (DESIGN.md §6 decision 451).
//
// Once in a war, from era 2, a CIS that is close to beaten (REST of the most worlds it ever held) brings back Grievous's old flagship:
// one Subjugator, at a world of its own. It raids along the lanes, past whoever holds the worlds between, and its ion wave
// (ionwave.js) strips the shields of what it meets. Everyone is told where it strikes two minutes before it sets
// out, and sees it on the map (wareventmap.js). It takes no worlds, never strikes a capital or a side's last world, and never the
// same world twice running. After twenty minutes it leaves, once it is parked and out of battle, or it is destroyed.
//
// It has the CIS's one place for a Subjugator (megalimits.js) and its one flagship (ai/megaships.js) while it is here: it doesn't come
// while the CIS has or builds one, and the CIS can build none until it is gone.
// With commanders on the CIS (decision 469) it is the same: it comes for a CIS close to beaten, the computer has it, and takes no
// commander's ship. A commander who flies the CIS's one Subjugator keeps it away, as the computer's does.
//
// The Empire's and the Rebels' commanders have one mission for it together: whoever was in a battle against it is paid when it is
// destroyed, by whomever. The computer's Empire and Rebels send at most one main or sector fleet each, at the odds of any attack.
//
// Deterministic; all state is `ai.malevolence` (saved by warai.js): { next, peak, low, began, nid, fleet, here, trail, target, goesAt,
// last, stays, over, why, who: { commander: battles }, told, paid }. `g.warRaider`, the ship's id, is set anew from it every look.
import { db } from '../../gamedata.js';
import { STATUS } from '../airoute.js';
import { enemy } from '../galacticrelation.js';
import { capitalsOf } from './alarm.js';
import { RAIDER_NAME } from './ionwave.js';
import { megaCensus } from './megalimits.js';
import { shroudBinds } from './shroudtaint.js';
import { shroudOwns } from './shroud.js';
import { ATTACK_ODDS, odds } from './ai/fighting.js';
import { lanes } from './ai/starhunt.js';
import { announceShips, bringShip, canLeave, eventsClear, flyHome, removeShips, sendOne, usable } from './warevents.js';

const key = x => String(x || '').toUpperCase();
const same = (a, b) => key(a) === key(b);

/** PROVISIONAL, all of it. Galactic seconds. */
export const MALEVOLENCE = {
  era: 2,
  rest: 0.4, // of the most worlds the CIS held
  low: 120, // that it has to be so
  every: 2, // between looks
  warning: 120, // from the word of a target to setting out
  stay: 45, // at a world after the battle, before the next target
  lasts: 1200,
  reach: 4, // lanes to a target
  far: 8, // ... when none is as near
  think: 30, // between a hunter's thoughts
  hunters: 5, // lanes a computer's fleet goes for it
  again: 300, // between two fleets of one side
  xp: 250
};
const M = MALEVOLENCE;
export const RAIDER = 'CIS';
export const RAIDER_SHIP = 'Subjugator_CIS';
/** Whose commanders have the mission, and whose computer hunts it. */
export const HUNTERS = ['EMPIRE', 'REBELALLIANCE'];
const FREE = ['', 'NEUTRAL', 'INDEPENDENTS', 'PIRATES', 'HOSTILE'];

const log = (ai, event, more) =>
  ai.goalEvents?.push({ time: Math.round(ai.time), faction: RAIDER, event: 'malevolence-' + event, ...more });
const label = p => db.t(p?.type?.str?.('Text_ID')) || String(p?.name || '').replace(/_GC$/, '');
const worldsOf = (g, faction) => g.planets.filter(p => usable(g, p) && same(p.owner, faction));
const on = s => s?.began !== undefined && s.over === undefined;
const tell = (ai, what, d) => ai.game?.warMalevolence?.(what, d);

function find(g, nid) {
  for (const f of g.fleets) for (const u of f.units) if (u.nid === nid && !u.dead) return { f, u };
  return null;
}
const raider = (ai, s) => ai.sides?.get(RAIDER)?.fleets.get(s.fleet) || null;

/** Whether its CIS is close to beaten, and has been for a while. */
function beaten(ai) {
  const s = ai.malevolence,
    held = worldsOf(ai.g, RAIDER).length;
  s.peak = Math.max(s.peak || 0, held);
  if (!held || held > Math.max(1, Math.floor(s.peak * M.rest)) || held === s.peak) return void delete s.low;
  s.low ??= ai.time;
  return ai.time - s.low >= M.low;
}

function arrive(ai) {
  const s = ai.malevolence,
    { g } = ai,
    side = ai.sides?.get(RAIDER),
    type = db.type(RAIDER_SHIP);
  if (!side || !type || megaCensus(g, RAIDER).places.Subjugator?.held) return;
  const { home } = ai.player(RAIDER) || {},
    // a world of its own with no enemy there, its capital first
    at = worldsOf(g, RAIDER)
      .filter(
        p => !shroudOwns(ai, p.index) && !p.warDoomed && !ai.game?.warZones?.at(p.index) && !(ai.fightTools.attackers(p.index, RAIDER) > 0)
      )
      .sort((a, b) => (b.index === home) - (a.index === home) || a.index - b.index)[0];
  if (!at) return;
  const [ship] = bringShip(g, side.faction, at, type);
  if (!ship) return;
  ship.unitName = RAIDER_NAME;
  const fleet = ai.newFleet(side, 'raider', at.index, {
    cap: type.num('Population_Value', 0),
    extra: true,
    task: { kind: 'raider', since: ai.time }
  });
  fleet.members.add(ship.nid);
  g.warRaider = ship.nid;
  Object.assign(s, { began: ai.time, nid: ship.nid, fleet: fleet.id, here: at.index, stays: ai.time, who: {}, told: {}, paid: {} });
  s.trail = [{ p: at.index, t: g.time || 0 }];
  announceShips(ai, side.faction, at);
  log(ai, 'came', { target: at.name });
  tell(ai, 'came', { p: at.index });
}

/** Whether it may strike world p. */
export function mayRaid(ai, p, capitals = null) {
  const { g } = ai,
    planet = g.planets[p];
  capitals ||= new Set(g.players.flatMap(x => [...capitalsOf(g, x.faction)]));
  return (
    usable(g, planet) &&
    enemy(RAIDER, planet.owner) &&
    !capitals.has(p) &&
    !shroudOwns(ai, p) &&
    !shroudBinds(ai, p) &&
    !planet.warDoomed &&
    (FREE.includes(key(planet.owner)) || worldsOf(g, planet.owner).length > 1)
  );
}

/** Its next world: near, the Empire's or the Rebels' first, with something to strike at and a chance there. */
function choose(ai, ship) {
  const s = ai.malevolence,
    { g, fightTools: t } = ai,
    capitals = new Set(g.players.flatMap(x => [...capitalsOf(g, x.faction)])),
    mine = t.recordPower(ship, RAIDER),
    list = g.planets
      .filter(p => p.index !== s.here && p.index !== s.last && mayRaid(ai, p.index, capitals))
      .map(p => ({ p: p.index, d: lanes(g, s.here, p.index, M.far)?.length ?? 99, owner: key(p.owner) }))
      .filter(x => x.d <= M.far)
      .map(x => {
        const there = t.attackers(x.p, RAIDER) + t.stationPower(x.p);
        // (nobody's worlds last, and those with nothing to strike at)
        const rank = (x.d > M.reach ? 8 : 0) + (there > 0 ? 0 : 4) + (HUNTERS.includes(x.owner) ? 0 : FREE.includes(x.owner) ? 3 : 1);
        return { ...x, rank: rank + (odds(mine, there) < ATTACK_ODDS ? 2 : 0) };
      })
      .sort((a, b) => a.rank - b.rank || a.d - b.d || a.p - b.p),
    best = list.filter(x => x.rank === list[0].rank).slice(0, 4);
  return best.length ? best[Math.min(best.length - 1, Math.floor(ai.roll() * best.length))].p : null;
}

function finish(ai, why, more = {}) {
  const s = ai.malevolence,
    side = ai.sides?.get(RAIDER);
  Object.assign(s, { over: ai.time, why });
  delete s.target;
  delete s.goesAt;
  delete ai.g.warRaider;
  side?.fleets.delete(s.fleet);
  log(ai, why, more);
  tell(ai, why, { p: s.here, ...more });
}

/** A ship is lost at a world (warai.js heroLost). */
export function malevolenceLost(ai, { record, planet }, killer) {
  const s = ai.malevolence;
  if (!on(s) || record.nid !== s.nid) return;
  if (planet) noteWhere(ai, planet.index);
  finish(ai, 'lost', { by: killer || undefined });
}

/** Where it has been, for who fought it there. */
function noteWhere(ai, p) {
  const s = ai.malevolence,
    now = ai.g.time || 0;
  if (p === s.here) return;
  const last = s.trail.at(-1);
  if (last) last.out ??= now;
  s.here = p;
  if (p >= 0) s.trail.push({ p, t: now });
  if (s.trail.length > 6) s.trail.shift();
}

/** Each step (warai.js). */
export function malevolenceStep(ai) {
  const s = (ai.malevolence ||= { next: 0 }),
    { g } = ai;
  if (ai.time < s.next || !ai.fightTools) return;
  s.next = ai.time + (on(s) ? M.every : 10);
  if (on(s)) {
    g.warRaider = s.nid;
    raid(ai);
  } else if (s.began === undefined) {
    if (beaten(ai) && (ai.era?.level || 1) >= M.era && eventsClear(ai, 'malevolence')) arrive(ai);
    return;
  }
  if (ai.time < (s.thought ?? 0)) return;
  s.thought = ai.time + M.think;
  for (const side of ai.sides.values()) if (HUNTERS.includes(key(side.faction))) stalk(ai, side);
}

function raid(ai) {
  const s = ai.malevolence,
    { g } = ai,
    ship = find(g, s.nid),
    fleet = raider(ai, s),
    now = ai.time;
  if (!ship || !fleet || !same(ship.f.owner, RAIDER)) return finish(ai, 'gone');
  if (ship.f.leg || !(ship.f.planet >= 0)) return void (s.flies = true);
  noteWhere(ai, ship.f.planet);
  if (s.flies) {
    delete s.flies;
    s.stays = now;
  }
  if (ai.game?.warZones?.at(s.here)) return void (s.stays = now); // the battle there first
  if (now - s.began >= M.lasts) {
    if (!canLeave(ai, [...ai.locate(fleet, ai.index(ai.sides.get(RAIDER)))])) return;
    const from = s.here;
    removeShips(ai, new Set([ship.u]), fleet);
    return finish(ai, 'left', { p: from });
  }
  if (s.target === undefined) {
    // (none it couldn't set out for in time)
    if (now - s.stays < M.stay || now - s.began + M.warning > M.lasts - 60) return;
    const p = choose(ai, ship.u);
    if (p === null) return void (s.stays = now); // nothing near: it looks again
    Object.assign(s, { target: p, goesAt: now + M.warning });
    log(ai, 'target', { target: g.planets[p].name });
    return tell(ai, 'target', { p, seconds: M.warning });
  }
  // (at its target already, and the battle is over)
  if (s.goesAt === undefined) return void delete s.target;
  if (now < s.goesAt) return;
  const side = ai.sides.get(RAIDER),
    { target } = s;
  delete s.goesAt;
  if (!mayRaid(ai, target) || !ai.moveFleet(side, fleet, target, ai.index(side), STATUS.ENEMY_UNDEFENDED, (a, b) => lanes(g, a, b)))
    return void (delete s.target, (s.stays = now - M.stay));
  s.last = target;
  s.flies = true;
}

/** The computer's hunters: one fleet of a side, to the world it is at, or to one of the side's own it is coming to. */
function stalk(ai, side) {
  const s = ai.malevolence,
    { g, fightTools: t } = ai,
    at = ai.index(side),
    out = [...ai.fleetsOf(side, 'main'), ...ai.fleetsOf(side, 'sector')].filter(f => f.task?.kind === 'stalk'),
    ship = on(s) ? find(g, s.nid) : null,
    ours = s.target !== undefined && same(g.planets[s.target]?.owner, side.faction),
    aim = !ship ? null : ours ? s.target : ship.f.leg ? undefined : ship.f.planet;
  if (aim === null) {
    for (const f of out) flyHome(ai, side, at, f);
    return;
  }
  const chance = f => {
    const there = t.attackers(aim, side.faction),
      her = ship.f.planet === aim || (ship.f.leg && ship.f.dest === aim) ? 0 : t.recordPower(ship.u, RAIDER),
      home = same(g.planets[aim].owner, side.faction);
    return odds(
      t.fleetPower(f, at) + (home ? t.holders(aim, side.faction) : 0),
      there + her + (enemy(side.faction, g.planets[aim].owner) ? t.stationPower(aim) : 0)
    );
  };
  for (const f of out) {
    const pos = t.position(f, at);
    if (f.task.stage === 'home') flyHome(ai, side, at, f);
    else if (aim === undefined || pos < 0 || pos === aim || ai.game?.warZones?.at(pos)) continue;
    else if (
      lanes(g, pos, aim, M.hunters) &&
      chance(f) >= ATTACK_ODDS &&
      ai.moveFleet(side, f, aim, at, STATUS.ENEMY_UNDEFENDED, (a, b) => lanes(g, a, b))
    )
      f.task.target = aim;
    else flyHome(ai, side, at, f);
  }
  if (!out.length && aim !== undefined && usable(g, g.planets[aim]) && !capitalsOf(g, RAIDER).has(aim))
    sendOne(ai, side, at, { kind: 'stalk', p: aim, reach: M.hunters, chance, rest: M.again });
}

// ---- the mission the Empire and the Rebels share (ai/missions.js) ----

/** It as a mission: the same one for both. `how`: null while it goes on, then 'done' or 'late'. */
export function sharedHunt(ai, faction) {
  const s = ai.malevolence;
  if (s?.began === undefined || !HUNTERS.includes(key(faction)) || s.paid[key(faction)]) return null;
  return {
    m: {
      id: 'malevolence',
      kind: 'raider',
      xp: M.xp,
      bonus: 'refit',
      p: s.target ?? (s.here >= 0 ? s.here : s.last),
      until: s.began + M.lasts
    },
    who: s.who,
    how: s.over === undefined ? null : s.why === 'lost' ? 'done' : 'late'
  };
}
/** Battles of a side's commanders ({ id, p, t, foes }): those against it count. */
export function huntFights(ai, fights) {
  const s = ai.malevolence;
  for (const f of fights)
    if (f.foes.includes(RAIDER) && s.trail.some(x => x.p === f.p && f.t >= x.t && f.t <= (x.out ?? Infinity) + 1))
      s.who[f.id] = (s.who[f.id] || 0) + 1;
}

/** What everyone may know of it (seatwire.js). */
export function malevolenceView(s) {
  if (!on(s)) return null;
  const { began, target, goesAt, flies, here } = s;
  return {
    began,
    ...(target !== undefined ? { target } : {}),
    ...(goesAt !== undefined ? { goesAt } : {}),
    ...(flies ? { flies } : { here })
  };
}

/** What everyone is told (notices.js). */
export function malevolenceText(g, what, d = {}) {
  const at = label(g.planets[d.p]);
  switch (what) {
    case 'came':
      return `The Malevolence is back. The last of the CIS have it at ${at}: a Subjugator whose ion wave strips a fleet's shields. It will raid along the lanes for ${M.lasts / 60} minutes.`;
    case 'target':
      return `The Malevolence means to strike ${at}. It sets out in ${Math.round(d.seconds / 60)} minutes.`;
    case 'left':
      return 'The Malevolence has jumped away from the known galaxy. Its raids are over.';
    case 'lost':
      return `The Malevolence is destroyed at ${at}${d.by ? ` (${db.t(db.faction(d.by)?.str('Text_ID')) || d.by})` : ''}. Its raids are over.`;
    default:
      return 'The Malevolence is gone. Its raids are over.';
  }
}
