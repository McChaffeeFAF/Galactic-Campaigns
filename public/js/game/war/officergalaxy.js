// Galactic War fork (GPL-3.0-or-later): the officer's skills on the galaxy map (docs/galactic-war/SKILLS.md).
//
// The Commander (commander.js) asks here for what its skills change: how long its orders take, and the abilities used from the
// commander panel (officerPowers, useOfficerPower). When one can be used again is kept with the save as galaxy time
// (state.powers), so it goes on through battles and loads. The battle's side of the skills is commanderbattle.js.
import { commanderStates, commandersOf } from './commanders.js';
import { db } from '../../gamedata.js';
import { orderMove } from '../fleets.js';
import { STATUS } from '../airoute.js';
import { enemy } from '../galacticrelation.js';
import { laneOrders } from './lanes.js';
import { skillEffects } from './skills.js';
import { XP } from './commanderkit.js';
import { officerIn, officerFought } from './officersight.js';
import { isShip } from './ai/warai.js';
import { isMegaHull } from './ai/megaships.js';
import { ownReach } from './ai/spending.js';
import { bypassRoute } from './bypass.js';
import { noteFight } from './ai/missions.js';
import { RAID, BOUNTY, raidTargets, startRaid, bounties, hunt, sabotage } from './officerraids.js';
import { HIRE, hire, hireBlock } from './hired.js';
import { planetIncome, fiscalCycleSeconds } from '../galacticeconomy.js';

const key = x => String(x || '').toUpperCase();

/** Living Legend: how long a called fleet stays with the officer (PROVISIONAL), and how often one can be called. */
export const CALL = { every: 1200, stays: 600 };

/** Master of Logistics: how often one order can be finished at once. */
export const RUSH_EVERY = 900;
/** How often a finished ship that can't reach the fleet yet tries again. */
const GATHER_SECONDS = 5;

const hullName = t => db.t?.(t.str('Text_ID')) || t.name;
const minutes = s => (s > 90 ? `${Math.ceil(s / 60)} minutes` : `${Math.ceil(s)} seconds`);
const wait = (c, id) => Math.max(0, (c.state.powers?.[id] || 0) - c.g.time);
const spend = (c, id, every) => (c.state.powers = { ...(c.state.powers || {}), [id]: c.g.time + every });

/** The share of a ship's build time that an officer's order takes (PROVISIONAL, decision 435); a mega ship takes all of it. */
export const ORDER_TIME = 2 / 3;

/** The build time of an officer's order: ORDER_TIME, then Recruiter and Priority yards. */
export function orderSeconds(c, seconds, type) {
  const base = isMegaHull(type) ? seconds : seconds * ORDER_TIME;
  return Math.trunc((base / (1 + c.skillFx().orders)) * 30 + 1e-6) / 30;
}

/**
 * How a ship waiting at a yard gets to the fleet: { past: null } through its side's own worlds, { past: route } past enemy ones
 * (war/bypass.js) when nothing has to be paid for it, or null. A way that costs credits is the player's to order (decision 445).
 */
export function joinWay(c, from, units) {
  const main = c.fleet();
  if (!main || main.leg || main.planet < 0) return null;
  if (ownReach(c.g, c.faction, from).has(main.planet)) return { past: null };
  const way = bypassRoute(c.g, { owner: c.faction, units, planet: from }, main.planet);
  return way && !way.toll ? { past: way.path } : null;
}

/**
 * A ship finished away from the officer's fleet (Forward depot, or the fleet has just left) flies to it and joins it. Those still
 * to come are state.coming, by nid, so ships the player parks apart stay apart. Called each step from Commander.update.
 */
export function gather(c) {
  const s = c.state,
    main = s.coming?.length ? c.fleet() : null;
  if (!main || main.leg || main.planet < 0) return;
  const g = c.g,
    due = !((c.gatherAt || 0) > g.time);
  let changed = false;
  for (const nid of [...s.coming]) {
    const f = g.fleets.find(q => q.units.some(u => u.nid === nid)),
      u = f?.units.find(q => q.nid === nid);
    if (!u || u.dead || f === main) s.coming = s.coming.filter(n => n !== nid);
    if (!u || u.dead || f === main || f.leg) continue;
    if (f.planet === main.planet) {
      f.units = f.units.filter(q => q !== u);
      main.units.push(u);
      s.coming = s.coming.filter(n => n !== nid);
      changed = true;
    } else if (due && !c.game.warZones?.at(f.planet)) {
      c.gatherAt = g.time + GATHER_SECONDS;
      const way = joinWay(c, f.planet, [u]);
      if (!way) continue;
      // lifted out of whatever it is parked with, as the Global AI's fleets are (ai/warai.js moveFleet)
      const mover = { owner: f.owner, units: [u], planet: f.planet, pos: null, path: [], dest: -1, leg: null, slot: 0 };
      f.units = f.units.filter(q => q !== u);
      g.fleets.push(mover);
      if (!orderMove(g, mover, main.planet, null, null, { status: STATUS.ENEMY_UNDEFENDED, pass: way.past })) {
        f.units.push(u);
        g.fleets.splice(g.fleets.indexOf(mover), 1);
      } else changed = true;
    }
  }
  if (!changed) return;
  g.fleets = g.fleets.filter(f => f.units.length);
  c.game.syncFleetViews?.();
}

/** Where the officer's fleet is, or is going. */
export function officerPlanet(c) {
  const f = c.fleet();
  return !f ? -1 : f.leg ? f.dest : f.planet;
}

/**
 * Living Legend: the friendly AI fleet that would come: the nearest free main or sector fleet that can reach the officer. Never
 * one in a battle, guarding a superweapon, less than half full, or the last fleet at the capital.
 */
export function fleetToCall(c) {
  if (c.game.warLink) return c.game.warLink.canCall ? {} : null; // a page that joined a hosted war is told (seatlink.js)
  const ai = c.game.ai,
    side = ai?.sides?.get(key(c.faction)),
    to = officerPlanet(c);
  if (!side || to < 0) return null;
  const at = ai.index(side),
    capital = ai.player(c.faction)?.home,
    fleets = ['sector', 'main'].flatMap(k => ai.fleetsOf(side, k)),
    ready = f => {
      let n = 0;
      for (const nid of f.members) {
        const w = at.get(nid);
        if (w && !w.fleet.leg && w.fleet.planet === f.home) n += (w.record.carries || w.record.type).num('Population_Value', 0);
      }
      return n >= 0.5 * (f.cap || 1);
    };
  let best = null;
  for (const f of fleets) {
    if (f.task || f.guard || !ready(f) || c.game.warZones?.at(f.home)) continue;
    if (f.home === capital && !fleets.some(o => o !== f && !o.task && o.home === capital && ready(o))) continue;
    const d = f.home === to ? 0 : ownReach(c.g, side.faction, f.home).get(to);
    if (d === undefined) continue;
    if (!best || d < best.d) best = { f, d, side, at };
  }
  return best;
}

const worldName = p => db.t?.(p.type?.str?.('Text_ID')) || p.name.replace(/_GC$/, '').replace(/_/g, ' ');

// An ability with `choices` is used on one of them: [{ target, name, block }].
const POWERS = {
  raid: {
    has: fx => fx.raid,
    name: 'Raid',
    text: () => 'Your fleet passes one enemy world and attacks a world behind it',
    choices: c =>
      raidTargets(c.g, c.faction, c.fleet()?.leg ? -1 : (c.fleet()?.planet ?? -1)).map(r => ({
        target: r.target,
        name: `Attack ${worldName(c.g.planets[r.target])}, past ${worldName(c.g.planets[r.past])}`
      })),
    block: c => {
      const f = c.fleet();
      if (!f) return 'You have no fleet.';
      if (f.leg) return 'Your fleet is in hyperspace.';
      if (c.game.warZones?.at(f.planet)) return 'Your fleet is in a battle.';
      return POWERS.raid.choices(c).length ? null : 'No enemy world lies behind one next to you.';
    },
    use: (c, target) => (startRaid(c, target) ? RAID.every : 0)
  },
  bounty: {
    has: fx => fx.bounty,
    name: 'Bounty Hunters',
    text: () => `${BOUNTY.cost.toLocaleString('en-US')} credits to take a minor enemy hero out of the war for ${BOUNTY.away / 60} minutes`,
    choices: c =>
      bounties(c).map(b => ({
        target: b.target,
        name: `${b.name} at ${worldName(c.g.planets[b.planet])}, ${Math.round(b.chance * 100)}% chance`,
        block: b.block
      })),
    block: c =>
      !c.fleet()
        ? 'You have no fleet.'
        : c.state.credits < BOUNTY.cost
          ? `Costs ${BOUNTY.cost.toLocaleString('en-US')} credits`
          : bounties(c).length
            ? null
            : 'No minor enemy hero within two jumps.',
    use(c, target) {
      const told = hunt(c, target);
      if (told) c.state.report = told;
      return told ? BOUNTY.every : 0;
    }
  },
  call: {
    has: fx => fx.callFleet,
    name: 'Call a fleet',
    text: () => `A friendly AI fleet joins you for ${CALL.stays / 60} minutes, wherever you go`,
    block: c => (officerPlanet(c) < 0 ? 'You have no fleet.' : fleetToCall(c) ? null : 'No fleet can come now.'),
    use(c) {
      const { f, side, at } = fleetToCall(c);
      f.task = { kind: 'escort', target: officerPlanet(c), since: c.game.ai.time, from: f.home, ...(c.state.id ? { by: c.state.id } : {}) };
      if (f.home !== f.task.target) c.game.ai.moveFleet(side, f, f.task.target, at);
      return CALL.every;
    }
  },
  rush: {
    has: fx => fx.rush,
    name: 'Finish an order',
    text: c => (rushed(c) ? `${hullName(rushed(c).q.type)} is ready at once` : 'Your longest ship order is ready at once'),
    block: c => (rushed(c) ? null : 'You have no ship on order.'),
    use(c) {
      rushed(c).q.left = 0;
      return RUSH_EVERY;
    }
  },
  // decision 461: anyone with a fleet may (hired.js)
  hire: {
    has: (fx, c) => !!c.state.flagship,
    name: 'Hire mercenaries',
    text: c =>
      c.state.hired > c.g.time
        ? `They fight beside you for ${minutes(c.state.hired - c.g.time)} more`
        : `${HIRE.cost.toLocaleString('en-US')} credits: a fleet fights beside you for ${HIRE.stays / 60} minutes, on top of your own population`,
    block: c => hireBlock(c),
    use: c => (hire(c) ? HIRE.every : 0)
  }
};
/** Master of Logistics: the order with the longest wait, or null; never a mega ship. */
function rushed(c) {
  let best = null;
  for (const p of c.g.planets)
    for (const q of p.production?.space?.length ? laneOrders(p, c.lane) : [])
      if (!isMegaHull(q.type) && !(best && best.q.left >= q.left)) best = { p, q };
  return best;
}

/** The abilities the officer has: [{ id, name, text, block }]; block is why it can't be used now, or null. */
export function officerPowers(c) {
  const fx = c.skillFx();
  return Object.entries(POWERS)
    .filter(([, p]) => p.has(fx, c))
    .map(([id, p]) => {
      const left = wait(c, id);
      const block = left > 0 ? `Ready in ${minutes(left)}` : p.block(c);
      return { id, name: p.name, text: p.text(c, fx), block, ...(p.choices ? { choices: block ? [] : p.choices(c) } : {}) };
    });
}

/** The worlds the officer's dragged fleet could raid now: they get the base game's Raid slot (galactic.js specialSpots). */
export function raidDrops(c, f) {
  if (!c || !f || c.fleet() !== f || !c.skillFx().raid || wait(c, 'raid') > 0 || POWERS.raid.block(c)) return new Set();
  return new Set(POWERS.raid.choices(c).map(r => r.target));
}

/** Uses one. False when it can't be. */
export function useOfficerPower(c, id, target = null) {
  const o = officerPowers(c).find(p => p.id === id);
  if (!o || o.block) return false;
  if (o.choices && !o.choices.some(q => q.target === target && !q.block)) return false;
  if (c.send) return c.send({ c: 'power', id, target }); // the host of the war uses it (seatlink.js)
  const every = POWERS[id].use(c, target);
  if (!every) return false;
  spend(c, id, every);
  c.game.syncFleetViews?.();
  c.game.ui?.refresh?.();
  return true;
}

/**
 * The AI's side of a called fleet (ai/fighting.js progress): where it should be now, or null when it goes home. It follows the
 * officer until its time is up, or the officer's fleet is lost.
 */
export function escortTo(ai, task) {
  const c = commandersOf(ai.game).find(o => (o.state.id ?? null) === (task.by ?? null)),
    to = c ? officerPlanet(c) : -1;
  return to < 0 || ai.time - task.since > CALL.stays ? null : to;
}

// ---- what a battle pays ----------------------------------------------------------------------------------------------
//
// Both are called from the story host for every space battle, fought or autoresolved (galacticstory.js combatDeath and
// battleFinished): first each loss, then the end. After a fought battle the galaxy is rebuilt before the Commander is, so they
// work on its saved state.

const value = record => (record.carries || record.type)?.num('Build_Cost_Credits', 0) || 0;

/** A ship was lost at a planet. `isShip` keeps structures and stations out. */
export function officerDeath(g, record, planet, owner) {
  if (record && isShip(record)) for (const s of commanderStates(g)) if (s.nids) tally(s, record, planet, owner);
}
function tally(s, record, planet, owner) {
  const t = (s.tally && s.tally.p === planet.index && s.tally) || (s.tally = { p: planet.index, sunk: 0, lost: 0, there: false });
  if (Number.isInteger(record.nid) && s.nids.includes(record.nid)) {
    t.there = true;
    // (the flagship comes back by itself, so it isn't insured)
    if (record.nid !== s.flagshipNid) t.lost += value(record);
  } else if (enemy(s.faction, owner)) t.sunk += value(record);
}

/**
 * Experience for a win nobody commanded (decision 334), `sides` the rosters: a point for each point of population beaten, up to
 * XP.settled, to whoever had a ship on the winning side.
 */
function settledXP(s, sides, winner) {
  const records = i => (sides[i] || []).map(u => u.record).filter(Boolean);
  if (!records(winner).some(r => Number.isInteger(r.nid) && s.nids?.includes(r.nid))) return 0;
  const beaten = records(1 - winner).reduce((n, r) => n + ((r.carries || r.type)?.num?.('Population_Value', 0) || 0), 0);
  return Math.min(XP.settled, Math.round(beaten));
}
/**
 * A space battle ended at a planet, `winner` indexing `owners`: what the officer's skills pay and do, if they were in it.
 * `settled`: the rosters of one that was autoresolved.
 */
export function officerBattle(g, planet, owners = [], winner = -1, settled = null) {
  for (const s of commanderStates(g)) battlePays(g, s, planet, owners, winner, settled);
}
function battlePays(g, s, planet, owners, winner, settled) {
  const t = s.tally?.p === planet.index ? s.tally : null,
    fought = s.foughtAt?.p === planet.index && s.foughtAt.t === g.time;
  delete s.tally;
  if (settled && !fought) s.xp = (s.xp || 0) + settledXP(s, settled, winner); // (any ship of theirs, wherever the officer is)
  if (!t?.there && !fought && !officerIn(g, s, planet.index)) return;
  officerFought(s, owners);
  noteFight(
    g,
    s,
    planet.index,
    !!owners[winner] && !enemy(s.faction, owners[winner]),
    owners.filter(o => o && enemy(s.faction, o))
  );
  const fx = skillEffects(s);
  // a win at an enemy world: Plunder and Saboteurs
  const holder = planet.stationOwner || planet.owner;
  if (owners[winner] && !enemy(s.faction, owners[winner]) && holder && enemy(s.faction, holder)) {
    if (fx.plunder) s.credits += Math.round(Math.max(0, planetIncome(g, planet)) * (300 / fiscalCycleSeconds()) * fx.plunder);
    if (fx.sabotage) sabotage(g, s, planet, fx.sabotage);
  }
  s.credits += Math.round((t?.sunk || 0) * fx.salvage + (t?.lost || 0) * fx.insurance);
}
