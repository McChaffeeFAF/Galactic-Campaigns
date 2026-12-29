// Galactic War fork (GPL-3.0-or-later): the player as a commander in the local war sandbox (§4.3, §4.3.1).
//
// In the sandbox the Global AI runs every faction, the player's own included, and the player commands one fleet:
//   - one fleet of at most COMMANDER_POP population, never split, which only the player moves (decision 62);
//   - a flagship picked from the faction's list when they join, and again after the fleet is lost (decisions 99, 100);
//   - their own credits, an allowance with each fiscal cycle (§4.3, decision 169), spent on ships only, built at the planet the
//     fleet is over from what that planet can build, and joining the fleet when done;
//   - their own build lane at each planet, up to Max_Build_Queue orders, beside the Global AI's (decision 119, lanes.js);
//   - a battle goes to the player only when the commander's fleet is in it; every other battle waits as a conflict zone
//     the commander can fly to and join, and autoresolves if nobody does (sandboxzones.js).
// The commander's ships are known by record nid (g.warSandbox.commander.nids), so they survive merges, moves and
// battles, and ride in the galaxy snapshot with the rest of the sandbox.
//
// The flagship is the commander's hero (decision 130): its record (state.flagshipNid) carries the commander's name as
// its unit name, and every hero display (the hero rows, the fleet panes, Battlefront's ship list) asks isFlagship.
// Only that record is a hero: other ships of the same class stay ordinary. If the flagship is lost while the fleet
// lives, the same hull rejoins the fleet after the respawn timer; if the whole fleet is lost the player picks a new
// flagship at the capital as before. Modules, ranks, perks and skills live on the state (commanderkit.js).
import { shipsAlive } from './commanders.js';
import { locateRecord, sellPrice } from '../galacticsell.js';
import { ERA_HULLS, regularHull } from './eras.js';
import { db } from '../../gamedata.js';
import { placeStartingForce, stampIds } from '../galaxy.js';
import { playerIncome, fiscalCycleSeconds } from '../galacticeconomy.js';
import { aiProductionBlock, queueAIProduction, productionCost } from '../galacticproduction.js';
import { catalogue } from './ai/spending.js';
import { isSuperweapon, isMegaHull } from './ai/megaships.js';
import { megaBlock, megaCensus, megaLine } from './megalimits.js';
import { laneOrders } from './lanes.js';
import {
  upgradeState,
  allowanceFactor,
  respawnFactor,
  flagshipEffects,
  REFITS,
  refitCost,
  refitGrade,
  freeRefit,
  factionFighter,
  moduleSlots,
  moduleCost,
  swapCostFactor,
  perksOwed,
  skillPoints,
  atTopRank,
  MEGA_NEEDS_TOP_RANK,
  hyperFactor,
  MODULES,
  PERKS
} from './commanderkit.js';
import { skillBlock, takeSkill, pointsSpent, skillEffects, RESPEC_FEE } from './skills.js';
import { orderSeconds, gather } from './officergalaxy.js';
import { HOST_NAME } from './seatwire.js';
import { give, giftView, GIFTS } from './ai/gifts.js';
import { MISSIONS, missionView } from './ai/missions.js';
import { within } from './officersight.js';
import { hiredCount } from './hired.js';

export const COMMANDER_POP = 150;
/** Decision 459: a rushed order is ready after this long, and costs up to its price once more (PROVISIONAL). */
export const RUSH_SECONDS = 3;
/** The sandbox commander's lane id in each planet's space list (decision 119). */
export const COMMANDER_LANE = 'commander';
/** The first allowance, paid when the commander joins: 5 minutes' worth (§4.3). Later ones come with the galaxy's
 * fiscal cycle, the HUD's pips (decision 169), at the same rate per minute as the old 5-minute allowance. */
export const ALLOWANCE_SECONDS = 300;
/** What a commander has in hand when they first take command (decision 356; provisional): two or three escorts, until the first payday. */
export const START_CREDITS = 10000;
/** Provisional, to tune: the allowance is this share of the faction's income over a cycle, +25% per tech level. */
export const ALLOWANCE_SHARE = 0.1;
export const ALLOWANCE_TECH_STEP = 0.25;
/** Seconds after the commander's fleet is lost before the player picks a new flagship at the capital. */
export const RESPAWN_SECONDS = 60;

/** Decision 100: each list by the tech that adds to it; tech-2 ships are offered from the start. Which hulls suit a side: 298. */
export const FLAGSHIPS = {
  EMPIRE: [
    // Venator: decision 102; Valiant: 166; its own navy's ships only: 298
    [
      2,
      [
        'Victory_Destroyer',
        'Victory_Destroyer_IP',
        'Victory_Destroyer_II',
        'Procursator',
        'Venator_Star_Destroyer_E',
        'Valiant_Star_Destroyer_E'
      ]
    ],
    [3, ['Star_Destroyer', 'Star_Destroyer_Ion']],
    [4, ['Star_Destroyer_II', 'Dominator_Star_Destroyer']],
    [5, ['Torpedo_Sphere']]
  ],
  REBELALLIANCE: [
    // Separatist ships the Alliance took over: decision 298; not the Rebel One, a single named ship: 300
    [2, ['MC75_Cruiser_RA', 'Dauntless_Cruiser_RA', 'Recusant_Destroyer_R', 'Recusant_Destroyer_Ion_R', 'Providence_Destroyer_R']],
    [3, ['MC80_Star_Cruiser_RA']],
    [5, ['Endurance_Fleet_Carrier_RA', 'Nebula_Star_Destroyer_RA']]
  ],
  CRIMINALUNDERWORLD: [
    // Separatist and Mandalorian ships: decision 298
    [
      2,
      ['Recusant_Destroyer_II_CU', 'Recusant_Destroyer_U', 'Recusant_Destroyer_Ion_U', 'Providence_Destroyer_U', 'Kyramud_U', 'Kandosii_U']
    ],
    [3, ['Privateer_Battlecruiser_CU', 'Karabos_Destroyer_CU']],
    [4, ['Aggressor_Destroyer_CU', 'Sabaoth_Destroyer_CU', 'Batil_Cruiser_CU']]
  ],
  // decision 469: its own navy's ships; the Intransigent and the Dissident are the war's own (cisfleet.js)
  CIS: [
    [2, ['Recusant_Destroyer_CIS', 'Recusant_Destroyer_Ion_CIS', 'Providence_Destroyer_CIS']],
    [4, ['War_Intransigent_CIS', 'War_Dissident_CIS']]
  ]
};

const key = x => String(x || '').toUpperCase();
const pop = r => (r.carries || r.type).num('Population_Value', 0);
/** Pane colours on the map (decision 103): friendly AI fleets dark green, friendly players' fleets light green. */
export const ALLY_AI_TINT = [0.12, 0.75, 0.25];
export const ALLY_PLAYER_TINT = [0.65, 1, 0.65];

export const DESCRIPTION_MAX = 500;
/** Plain text: control characters other than newlines and the angle brackets go, runs of blank lines shrink, and it is capped. */
export function cleanDescription(text) {
  return String(text ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f<>]/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, DESCRIPTION_MAX);
}

export function typeLabel(t) {
  const name = db.t(t.str('Text_ID')) || t.name;
  // (the mod gives the Recusant with ion guns the same name as the other)
  return /_Ion(_|$)/i.test(t.name) && !/\bion\b/i.test(name) ? `${name} (ion)` : name;
}

/** The tech level that marks a ship a side can't have (its real levels end at 5). */
const NEVER = 90;

export const newCommanderState = faction => ({ faction, credits: 0, nids: [], flagship: null, timer: 0, lost: null });

export class Commander {
  /** `state`: a seated player's in a hosted war (commanders.js); alone, the sandbox's own. */
  constructor(game, state = null) {
    this.game = game;
    const s = state || (game.galaxy.warSandbox.commander ||= newCommanderState(game.me));
    upgradeState(s);
    this.state = s;
    // a save from before decision 130: its flagship is the first ship of the fleet
    if (s.flagship && !s.flagshipNid && s.nids.length) s.flagshipNid = s.nids[0];
    this.nameFlagship();
    this.pickerOpen = false;
    // a save from before decision 119: the commander's orders were the AI's, in its lane
    for (const p of this.g.planets)
      for (const q of p.production?.space || []) if (q.commander && q.lane === undefined) Object.assign(q, { lane: this.lane, ai: false });
  }
  get lane() {
    return this.state.id ? COMMANDER_LANE + ':' + this.state.id : COMMANDER_LANE;
  }
  /** Whether a build order is this commander's. */
  ordered(q) {
    return !!q?.commander && (q.lane ?? this.lane) === this.lane;
  }
  get g() {
    return this.game.galaxy;
  }
  get faction() {
    return this.state.faction;
  }
  player() {
    return this.g.players.find(p => key(p.faction) === key(this.faction));
  }
  nids() {
    if (this.cachedFor !== this.state.nids) {
      this.cachedFor = this.state.nids;
      this.set = new Set(this.state.nids);
    }
    return this.set;
  }
  owns(record) {
    return !!record && Number.isInteger(record.nid) && this.nids().has(record.nid);
  }
  isFleet(f) {
    return !!f && f.units.some(u => this.owns(u));
  }
  /** The commander's fleets: one, except a ship finished after the fleet left waits at its yard for it. */
  fleets() {
    return this.g.fleets.filter(f => f.units.length && this.isFleet(f));
  }
  fleet() {
    const all = this.fleets(),
      lead = this.state.flagshipNid ?? this.state.nids[0];
    return all.find(f => f.units.some(u => u.nid === lead)) || all[0] || null;
  }

  // ---- the hero (decision 130) ---------------------------------------------------------------------------------------

  /** The commander's name, which their flagship carries. */
  get name() {
    return this.state.name || 'Commander';
  }
  /** Whether a galaxy record is the commander's flagship, their hero. */
  isFlagship(record) {
    return !!record && Number.isInteger(record.nid) && record.nid === this.state.flagshipNid;
  }
  flagshipRecord() {
    const n = this.state.flagshipNid;
    if (!Number.isInteger(n)) return null;
    for (const f of this.g.fleets) for (const u of f.units) if (u.nid === n && !u.dead) return u;
    return null;
  }
  // ---- the scout (decision 394) --------------------------------------------------------------------------------------

  /** The ship that goes into battles before the rest of the fleet, or null. */
  scoutRecord() {
    const n = this.state.scout;
    if (!Number.isInteger(n) || !this.nids().has(n)) return null;
    for (const f of this.fleets()) for (const u of f.units) if (u.nid === n && !u.dead) return u;
    return null;
  }
  isScout(record) {
    return !!record && Number.isInteger(record.nid) && record.nid === this.state.scout && this.owns(record);
  }
  /** Marks one of the commander's ships as the scout, until they change it; null for none. */
  setScout(record) {
    if (record && (record.dead || !this.owns(record))) return false;
    if (record) this.state.scout = record.nid;
    else delete this.state.scout;
    this.game.overview?.refresh?.();
    return true;
  }
  /** Gives the flagship the commander's name (after a rename too). */
  nameFlagship() {
    const r = this.flagshipRecord();
    if (r) this.dress(r);
  }
  /** Gives a record the commander's name and description (decisions 130, 152): only the flagship's record ever gets them. */
  dress(record) {
    record.unitName = this.name;
    if (this.state.description) record.unitDescription = this.state.description;
    else delete record.unitDescription;
    return record;
  }
  /** The flagship's module and perk effects (commanderkit.js). */
  effects() {
    return flagshipEffects(this.state);
  }
  /** The summed effects of the skills taken (skills.js). */
  skillFx() {
    return skillEffects(this.state);
  }
  /** The faction's fighter the hangar expansion brings to battle. */
  hangarFighter() {
    return factionFighter(catalogue(this.faction), Math.max(1, this.player()?.tech || 1))?.name || null;
  }
  setName(name) {
    const n = String(name || '')
      .replace(/[\u0000-\u001f<>]/g, '')
      .trim()
      .slice(0, 32);
    if (!n || n.toLowerCase() === HOST_NAME.toLowerCase()) return false; // (that one speaks for the host in the chat)
    this.state.name = n;
    this.nameFlagship();
    this.game.ui?.refresh?.();
    return true;
  }
  /** The commander's own story (decision 152): plain text of up to DESCRIPTION_MAX characters, shown in place of the hull's text. */
  setDescription(text) {
    this.state.description = cleanDescription(text);
    this.nameFlagship();
    this.game.ui?.refresh?.();
    return this.state.description;
  }
  /** The fleet's population cap: only Extended supply adds to it (skills.js). A mega ship takes its room like any other (decision 323). */
  popCap() {
    return COMMANDER_POP + this.skillFx().pop;
  }
  /** Decision 22: whether the commander has a mega ship besides the flagship, built or on order. */
  hasOtherMega() {
    for (const f of this.fleets())
      for (const u of f.units) if (this.owns(u) && !u.dead && !this.isFlagship(u) && isMegaHull(u.carries || u.type)) return true;
    for (const p of this.g.planets) for (const q of p.production?.space || []) if (this.ordered(q) && isMegaHull(q.type)) return true;
    return false;
  }
  /** The faction's mega ships and who has them (decision 392); a page of a hosted war has the host's count. */
  megaCensus() {
    return megaCensus(this.g, this.faction);
  }
  megaLine() {
    return megaLine(this.megaCensus(), this.megaOptions());
  }
  /** The room of a flagship who is lost and will rejoin the fleet: kept for her, so her return never goes over the cap. */
  awayPop() {
    const s = this.state,
      lost = s.nids?.length && !s.nids.includes(s.flagshipNid) ? db.type(s.flagship) : null;
    return lost ? pop({ type: this.returnsAs(lost) }) : 0;
  }
  population() {
    let n = this.awayPop();
    for (const f of this.fleets()) for (const u of f.units) if (this.owns(u) && !u.dead) n += pop(u);
    for (const p of this.g.planets) for (const q of p.production?.space || []) if (this.ordered(q)) n += q.type.num('Population_Value', 0);
    return n;
  }
  allowance() {
    const player = this.player();
    if (!player) return 0;
    // decision 169: one fiscal cycle's share, paid with the galaxy's income
    const perCycle = playerIncome(this.g, this.faction);
    return Math.round(
      Math.max(0, perCycle) *
        ALLOWANCE_SHARE *
        (1 + ALLOWANCE_TECH_STEP * Math.max(0, (player.tech || 1) - 1)) *
        allowanceFactor(this.state)
    );
  }
  /** What the next payday brings: the first is five minutes' worth. */
  nextPay() {
    return this.state.firstOwed ? Math.round(this.allowance() * (ALLOWANCE_SECONDS / Math.max(1, fiscalCycleSeconds()))) : this.allowance();
  }
  /** Seconds until a new commander's first payday, or null when that has been (decision 356). */
  firstPayday() {
    const { fiscal, time = 0 } = this.g;
    if (!this.state.firstOwed || !this.state.flagship) return null;
    return Math.max(0, fiscal ? fiscal.next - time : fiscalCycleSeconds());
  }
  /** Seconds before a lost flagship comes back (the fast recovery perk halves it). */
  respawnSeconds() {
    return RESPAWN_SECONDS * respawnFactor(this.state);
  }

  // ---- the flagship ------------------------------------------------------------------------------------------------

  /** The faction's hulls at its tech. An era's hull is among them in its era; `past` adds those whose era is over. */
  flagshipOptions({ past = false } = {}) {
    const now = this.player()?.tech || 1,
      tech = Math.max(2, now);
    return (FLAGSHIPS[key(this.faction)] || [])
      .filter(([t]) => t <= tech)
      .flatMap(([, names]) => names)
      .filter(n => regularHull(this.g, n, now) !== false || (past && ERA_HULLS[key(n)].to < now))
      .map(n => db.type(n))
      .filter(Boolean);
  }
  /**
   * Decision 172: the faction's mega ships (decision 38's list) at any tech; swapOptions says why one is closed. Never in the flagship list: the start screen and a respawn pick never offer them.
   */
  megaOptions() {
    return catalogue(this.faction)
      .map(c => c.type)
      .filter(t => isMegaHull(t) && !isSuperweapon(t) && t.num('Tech_Level', 0) < NEVER)
      .sort((a, b) => a.num('Population_Value', 0) - b.num('Population_Value', 0));
  }
  /** The hull a lost flagship comes back in (decision 21: a mega ship's commander in the best of the list). */
  returnsAs(lost) {
    return (isMegaHull(lost) && (db.type(this.state.back) || this.bestHull())) || lost;
  }
  /** Decision 21: the highest-population hull of the list at the faction's tech, which a lost mega ship's commander returns in. */
  bestHull() {
    return this.flagshipOptions().reduce((best, t) => (!best || pop({ type: t }) > pop({ type: best }) ? t : best), null);
  }
  /** Where a new flagship appears: the capital while the faction holds it, else its most valuable planet. */
  spawnPlanet() {
    const g = this.g,
      home = this.player()?.home,
      own = g.planets.filter(p => key(p.owner) === key(this.faction) && !p.background);
    if (Number.isInteger(home) && key(g.planets[home]?.owner) === key(this.faction)) return g.planets[home];
    return own.sort((a, b) => b.type.num('Planet_Credit_Value', 0) - a.type.num('Planet_Credit_Value', 0))[0] || null;
  }
  place(type) {
    const p = this.spawnPlanet();
    if (!p || !type) return null;
    const record = placeStartingForce(p, this.faction, type, this.g.fleets);
    if (!record) return null;
    this.dress(record); // the hero carries the commander's name and description (decisions 130, 152)
    stampIds(this.g);
    this.state.nids = [record.nid];
    this.state.flagship = type.name;
    this.state.flagshipNid = record.nid;
    this.state.lost = null;
    this.state.flagshipLost = null;
    delete this.state.back; // (settled for a flagship lost before the whole fleet was)
    // the modules move to the new flagship; a smaller hull's missing slots drop what was in them (decision 145)
    this.state.modules = Array.from({ length: moduleSlots(type) }, (_, i) => this.state.modules[i] || null);
    // the first allowance is paid when the commander joins
    if (!this.state.paidOnce) {
      this.state.paidOnce = true;
      // decision 171: owed now, paid at the end of the current fiscal cycle, in step with the pips
      this.state.lastCycle = this.g.fiscal?.cycle || 0;
      this.state.firstOwed = true;
      this.state.credits += START_CREDITS;
    }
    this.game.syncFleetViews?.();
    this.game.ui?.refresh?.();
    return record;
  }

  // ---- upgrades at a yard (decisions 143 to 149) -------------------------------------------------------------------

  /** Why yard-only actions are closed now, or null: the fleet must be parked over a shipyard of its faction. */
  yardReason() {
    const f = this.fleet();
    if (!f || !this.state.flagship) return 'You have no fleet.';
    if (f.leg || f.planet < 0) return 'Your fleet is in transit.';
    const p = this.g.planets[f.planet];
    if (key(p?.owner) !== key(this.faction)) return 'Your fleet is not at a planet of your faction.';
    if (!this.options(p, 'space').length) return `This planet has no shipyard that builds ships.${this.nearestText(p.index)}`;
    return null;
  }
  /** The same, looked up every few seconds: a page asks for each module it shows. */
  nearestText(from) {
    const { time } = this.g,
      had = this.nearest;
    if (!had || had.from !== from || !(Math.abs(time - had.time) < 5)) this.nearest = { from, time, text: this.nearestYard(from) };
    return this.nearest.text;
  }
  /** " The nearest is at Kuat.": the closest world of this side where the fleet can build, from the world with index `from`; else ''. */
  nearestYard(from) {
    const near = new Map(),
      seen = new Set([from]);
    for (const r of this.g.routes || [])
      for (const [a, b] of [
        [r.a, r.b],
        [r.b, r.a]
      ])
        near.set(a, [...(near.get(a) || []), b]);
    for (const i of seen) {
      const p = this.g.planets[i];
      if (i !== from && key(p?.owner) === key(this.faction) && p.orbitalStructures?.length)
        if (catalogue(this.faction).some(({ type: t }) => !isSuperweapon(t) && !aiProductionBlock(this.g, i, this.faction, t)))
          return ` The nearest is at ${db.t(p.type.str('Text_ID')) || p.name}.`;
      for (const n of near.get(i) || []) seen.add(n); // (a set grows while it is read: breadth first)
    }
    return '';
  }
  /** Whether the yard at p builds a hull (an era's hull: at any heavy yard in its era, war/eras.js). */
  buildsHull(p, type) {
    return !aiProductionBlock(this.g, p.index, this.faction, type, Infinity);
  }
  /**
   * Where a hull can be had now, for one the fleet can't take on here: this side's yards that build it, the nearest first,
   * or what such a yard takes when there is none. Decision 326: a player with the money must not have to guess.
   */
  yardsFor(type) {
    const g = this.g,
      name = p => p.name.replace(/_GC$/, '').replace(/_/g, ' '),
      list = names => (names.length > 1 ? names.slice(0, -1).join(', ') + ' or ' + names.at(-1) : names[0]),
      own = g.planets.filter(
        p => !p.destroyed && !p.background && !p.warPlaceholder && key(p.owner) === key(this.faction) && this.buildsHull(p, type)
      );
    if (own.length) {
      const f = this.fleet(),
        at = f ? (f.leg ? f.leg.b : f.planet) : (this.spawnPlanet()?.index ?? -1),
        far = new Map([[at, 0]]);
      for (const a of far.keys())
        for (const r of g.routes || []) {
          const b = r.a === a ? r.b : r.b === a ? r.a : -1;
          if (b >= 0 && !far.has(b)) far.set(b, far.get(a) + 1);
        }
      own.sort((a, b) => (far.get(a.index) ?? 999) - (far.get(b.index) ?? 999) || a.index - b.index);
      return `Built at ${list(own.slice(0, 3).map(name))}.`;
    }
    const level = type.num('Required_Star_Base_Level', 0),
      kinds = type.str('Required_Special_Structures'),
      [light, heavy] = [/shipyard1/i.test(kinds), /shipyard2/i.test(kinds)],
      yard = heavy && !light ? 'a heavy shipyard' : light && !heavy ? 'a small shipyard, not a heavy one' : 'a shipyard',
      only = regularHull(g, type.name) ? [] : type.list('Required_Planets').map(n => g.planets.find(p => key(p.type.name) === key(n))).filter(p => p && !p.background && !p.destroyed); // prettier-ignore
    return `None of your side's worlds builds it now: it takes ${yard}${level > 1 ? `${light && !heavy ? ',' : ''} and a level ${level} station` : ''}${only.length ? ` at ${list(only.map(name))}` : ''}.`;
  }
  /**
   * Decision 143: the bigger hulls (more population) of the faction's list at its tech, each with its price (the
   * difference between the two hulls at this yard, the trade-in perk off) and why it can't be taken now, or null.
   */
  swapOptions() {
    const s = this.state,
      cur = db.type(s.flagship),
      f = this.fleet(),
      p = f && !f.leg && f.planet >= 0 ? this.g.planets[f.planet] : this.spawnPlanet(), // (under way: what it costs at the capital)
      reason = this.yardReason();
    if (!cur) return [];
    const rank = atTopRank(s),
      tech = this.player()?.tech || 1,
      census = this.megaCensus();
    return (
      // (decision 181: a hull whose era is over is still built at the old Republic worlds)
      [...this.flagshipOptions({ past: true }), ...this.megaOptions()]
        // decision 165: any other hull of the list, a sidegrade or a downgrade too (free, no refund)
        .filter(t => t !== cur)
        .map(t => {
          const mega = isMegaHull(t);
          const cost = p
            ? Math.max(
                0,
                Math.round((productionCost(this.g, p, this.faction, t) - productionCost(this.g, p, this.faction, cur)) * swapCostFactor(s))
              )
            : 0;
          // decision 172: a mega ship needs the top rank, then its tech, then the yard
          let block = null;
          if (mega && MEGA_NEEDS_TOP_RANK && !rank) block = 'Needs the top rank.'; // off for now (decision 173)
          if (!block && tech < t.num('Tech_Level', 0))
            block = `Needs tech ${t.num('Tech_Level', 0)}: era ${t.num('Tech_Level', 0)} brings it.`;
          block ||= megaBlock(census, s.id, t, s.nids.includes(s.flagshipNid) ? cur : null); // (before the yard: none builds a hull whose places are taken)
          if (!block && reason) block = `${reason} ${this.yardsFor(t)}`;
          if (!block && !this.buildsHull(p, t)) block = `This yard does not build it. ${this.yardsFor(t)}`;
          if (!block && !s.nids.includes(s.flagshipNid)) block = 'Your flagship is lost; wait for it to rejoin.';
          if (!block && mega && !isMegaHull(cur) && this.hasOtherMega()) block = 'You may command only one mega ship.';
          const over = this.population() - cur.num('Population_Value', 0) + t.num('Population_Value', 0) - this.popCap();
          if (!block && over > 0) block = `Your fleet would be ${over} over its population cap: sell that much of it first.`;
          if (!block && s.credits < cost) block = 'Not enough credits.';
          return { type: t, cost, block };
        })
    );
  }
  /** Trades the flagship in for a bigger hull: the old ship leaves the fleet, the new one is the hero, modules move. */
  swap(type) {
    const o = this.swapOptions().find(x => x.type === type);
    if (!o || o.block) return false;
    const old = this.flagshipRecord(),
      f = this.fleet();
    if (!old || !f) return false;
    const at = f.units.indexOf(old),
      record = this.dress({ type, owner: this.faction });
    f.units.splice(at < 0 ? 0 : at, at < 0 ? 0 : 1, record);
    stampIds(this.g);
    const s = this.state;
    s.credits -= o.cost;
    s.nids = [record.nid, ...s.nids.filter(n => n !== old.nid)];
    s.flagshipNid = record.nid;
    s.flagship = type.name;
    // the modules move; new slots open empty (decision 145)
    s.modules = Array.from({ length: moduleSlots(type) }, (_, i) => s.modules[i] || null);
    this.game.syncFleetViews?.();
    this.game.ui?.refresh?.();
    return true;
  }
  // ---- selling (decision 330) --------------------------------------------------------------------------------------

  /** Why a ship can't be sold now, or null: only the commander's own, never the flagship, parked and out of any battle. */
  saleBlock(record) {
    const at = record && !record.dead && this.owns(record) ? locateRecord(this.g, record) : null;
    if (!at) return 'That ship is not yours.';
    // (without her the last sale would lose the fleet, and the next flagship is free)
    if (!this.state.nids.includes(this.state.flagshipNid)) return 'Not while your flagship is lost.';
    if (this.isFlagship(record)) return "Your flagship can't be sold: trade her in at a yard.";
    if (at.planet < 0) return 'Your fleet is in transit.';
    const { game } = this;
    if (game.warZones?.at(at.planet) || game.battle?.p === at.planet || game.pendingBattle?.request?.p === at.planet)
      return 'Your fleet is in a battle.';
    if (key((record.carries || record.type).str('Is_Sellable').trim()) === 'SELLABLE_NEVER') return "It can't be sold.";
    return null;
  }
  /** Half a ship's price; half of what was paid, for one bought for less than its list price. */
  salePrice(record) {
    return Math.min(sellPrice(record), this.state.cheap?.[record.nid] ?? Infinity);
  }
  /** Sells a ship for half its price, into the commander's own credits (not the faction's). What was paid, or false. */
  sell(record) {
    if (this.saleBlock(record)) return false;
    const { g, game } = this,
      { list, fleet } = locateRecord(g, record),
      price = this.salePrice(record);
    list.splice(list.indexOf(record), 1);
    if (fleet && !fleet.units.length) g.fleets = g.fleets.filter(f => f !== fleet);
    record.dead = true;
    const object = game.story?.objectWrappers?.get(record)?.__object;
    if (object) object.dead = true;
    this.state.nids = this.state.nids.filter(n => n !== record.nid);
    if (this.state.cheap) delete this.state.cheap[record.nid];
    this.state.credits += price;
    game.syncFleetViews?.();
    game.ui?.refresh?.();
    game.overview?.refresh?.();
    return { price };
  }
  slots() {
    return moduleSlots(db.type(this.state.flagship));
  }
  /** Whether the officer has an aura to widen: a point in Brilliant Leadership (decision 222). */
  leads() {
    return !!this.state.skills?.leadership?.length;
  }
  /** Why a module can't be fitted in a slot now, or null. */
  moduleBlock(id, slot) {
    if (!MODULES[id]) return 'No such module.';
    const r = this.yardReason();
    if (r) return r;
    if (!(slot >= 0 && slot < this.slots())) return 'No such slot.';
    if (this.state.modules[slot] === id) return 'Already fitted.';
    if (MODULES[id].effect.relay && !this.leads()) return 'Needs the Brilliant Leadership tree.';
    if (this.state.credits < moduleCost(this.state, id)) return 'Not enough credits.';
    return null;
  }
  /** Buys a module with the commander's credits and fits it; a module it replaces is scrapped. */
  fitModule(id, slot) {
    if (this.moduleBlock(id, slot)) return false;
    const s = this.state;
    s.credits -= moduleCost(s, id);
    s.modules = Array.from({ length: this.slots() }, (_, i) => (i === slot ? id : s.modules[i] || null));
    this.game.ui?.refresh?.();
    return true;
  }
  /** Why the fleet can't have the next grade of a refit now, or null (decision 331). */
  refitBlock(id) {
    if (!Object.hasOwn(REFITS, id)) return 'No such refit.';
    const cost = refitCost(this.state, id);
    if (cost === null) return 'Fully refitted.';
    return this.yardReason() || (this.state.credits < cost ? 'Not enough credits.' : null);
  }
  /** Buys the next grade of a refit for the whole fleet. */
  refit(id) {
    if (this.refitBlock(id)) return false;
    const s = this.state;
    s.credits -= refitCost(s, id);
    if (freeRefit(s, id)) s.freeRefits--;
    s.refits = { ...s.refits, [id]: refitGrade(s, id) + 1 };
    this.game.ui?.refresh?.();
    return true;
  }
  /** What this side's players gave to it, and what it could use (ai/gifts.js, decision 380); null where the Global AI doesn't run. */
  gifts() {
    return giftView(this.game.ai, this.faction);
  }
  /** This side's missions, with this commander's part in each (ai/missions.js, decision 381). */
  missions() {
    return missionView(this.game.ai, this);
  }
  /** Gives credits to the faction: { took }, or { why } not. */
  donate(kind, n, target = null) {
    const done = give(this.game.ai, this, kind, n, target);
    if (done.took) this.game.ui?.refresh?.();
    return done;
  }
  /** Decision 460: whatever they have over `n` credits goes to their side's war chest each payday; null for nothing. */
  setOverflow(n) {
    if (n !== null && !(Number.isSafeInteger(n) && n >= 0)) return false;
    if (n === null) delete this.state.overflow;
    else this.state.overflow = n;
    return true;
  }
  giveOverflow() {
    const { overflow, credits } = this.state,
      n = Math.floor(credits - overflow);
    if (Number.isFinite(overflow) && n >= GIFTS.least) give(this.game.ai, this, 'chest', n, null, true);
  }
  /** The mercenary fleets their side has (hired.js); a page of a hosted war has the host's count. */
  hiredFleets() {
    return hiredCount(this);
  }
  /** Takes a module out at a yard (nothing is refunded). */
  removeModule(slot) {
    if (this.yardReason() || !this.state.modules[slot]) return false;
    this.state.modules[slot] = null;
    return true;
  }
  /** Decision 147: one perk per rank gained, each taken once. */
  perkBlock(id) {
    if (!PERKS[id]) return 'No such perk.';
    if (this.state.perks.includes(id)) return 'Already taken.';
    if (PERKS[id].effect.relay && !this.leads()) return 'Needs the Brilliant Leadership tree.';
    if (!perksOwed(this.state)) return 'Reach the next rank to pick a perk.';
    return null;
  }
  pickPerk(id) {
    if (this.perkBlock(id)) return false;
    this.state.perks = [...this.state.perks, id];
    return true;
  }

  // ---- the skill trees (skills.js, decisions 203 to 217) -------------------------------------------------------------

  /** Skill points not spent yet. */
  pointsLeft() {
    return Math.max(0, skillPoints(this.state) - pointsSpent(this.state));
  }
  skillBlock(tree, option) {
    return skillBlock(this.state, tree, option, skillPoints(this.state));
  }
  pickSkill(tree, option) {
    if (takeSkill(this.state, tree, option, skillPoints(this.state))) return false;
    this.game.ui?.refresh?.();
    return true;
  }
  /** Taking every point back: over a planet of the faction, for a fee; the rank stays (PLAN.md §4). */
  respecBlock() {
    if (!pointsSpent(this.state)) return 'No points spent yet.';
    if (!this.yard()) return 'Your fleet must be at a planet of your faction.';
    if (this.population() > this.popCap() - this.skillFx().pop) return 'Your fleet is too big without Extended supply.';
    return this.state.credits < RESPEC_FEE ? 'Not enough credits.' : null;
  }
  respec() {
    if (this.respecBlock()) return false;
    this.state.credits -= RESPEC_FEE;
    this.state.skills = {};
    // a perk for the aura does nothing without its tree: that pick is free again
    this.state.perks = this.state.perks.filter(id => !PERKS[id]?.effect.relay);
    this.game.ui?.refresh?.();
    return true;
  }

  // ---- building ----------------------------------------------------------------------------------------------------

  /** The planet the commander can build at: the one its fleet is parked over, if the faction holds it. */
  yard() {
    const f = this.fleet();
    if (!f || f.leg || f.planet < 0) return null;
    const p = this.g.planets[f.planet];
    return key(p?.owner) === key(this.faction) ? p : null;
  }
  /** Whether the commander can order at p: over it, or within Forward depot's reach of the parked fleet (skills.js). */
  ordersAt(p) {
    if (!p) return false;
    if (p === this.yard()) return true;
    const f = this.fleet(),
      depot = this.skillFx().depot;
    return !!depot && !!f && !f.leg && f.planet >= 0 && key(p.owner) === key(this.faction) && within(this.g, f.planet, depot).has(p.index);
  }
  /** What a ship costs the commander at p. */
  price(p, type) {
    return Math.round(productionCost(this.g, p, this.faction, type) * (1 - this.skillFx().shipCost));
  }
  options(p, tab) {
    if (tab !== 'space' || !this.ordersAt(p)) return [];
    // superweapons are the Global AI's alone (decision 42)
    return catalogue(this.faction)
      .map(c => c.type)
      .filter(t => !isSuperweapon(t) && !aiProductionBlock(this.g, p.index, this.faction, t))
      .sort((a, b) => a.num('Build_Cost_Credits', 0) - b.num('Build_Cost_Credits', 0));
  }
  /** Whether any world of the faction could build a ship now (Raider King's reinforcements). */
  buildableNow(type) {
    return this.g.planets.some(
      p => key(p.owner) === key(this.faction) && p.orbitalStructures?.length && !aiProductionBlock(this.g, p.index, this.faction, type)
    );
  }
  block(p, type) {
    if (!this.ordersAt(p)) return 'TEXT_PRODUCTION_UNAVAILABLE';
    const full = isMegaHull(type) && megaBlock(this.megaCensus(), this.state.id, type);
    if (full) return full;
    if (isSuperweapon(type) || aiProductionBlock(this.g, p.index, this.faction, type)) return 'TEXT_PRODUCTION_UNAVAILABLE';
    if (isMegaHull(type) && (isMegaHull(db.type(this.state.flagship)) || this.hasOtherMega())) return 'You may command only one mega ship.'; // decision 22
    if (this.population() + type.num('Population_Value', 0) > this.popCap()) return 'TEXT_PRODUCTION_POP_CAP_REACHED';
    if (this.state.credits < this.price(p, type)) return 'TEXT_PRODUCTION_INSUFFICIENT_FUNDS';
    if (laneOrders(p, this.lane).length >= db.constants.num('Max_Build_Queue', 5)) return 'TEXT_PRODUCTION_QUEUE_FULL';
    return null;
  }
  /**
   * Queues a ship in the commander's own lane, paid in full from their credits. It is not the AI's order (ai false):
   * it never waits behind the AI's or counts toward its queue, and stepProduction charges nothing more for it.
   */
  queue(p, type) {
    if (this.block(p, type)) return null;
    const q = queueAIProduction(this.g, p.index, this.faction, type);
    if (!q) return null;
    q.total = q.left = orderSeconds(this, q.total, type);
    q.cost = this.price(p, type);
    const st = this.state;
    st.nextOrder = (st.nextOrder || 0) + 1;
    Object.assign(q, { ai: false, lane: this.lane, commander: true, orderId: st.nextOrder });
    st.credits -= q.cost;
    st.pending = [...(st.pending || []), { id: q.orderId, cost: q.cost }]; // refunded if it vanishes unfinished (decision 129)
    return q;
  }
  cancel(p, item) {
    if (!this.ordered(item)) return false;
    for (const list of Object.values(p?.production || {})) {
      const at = list.indexOf(item);
      if (at < 0) continue;
      list.splice(at, 1);
      this.state.credits += item.cost + (item.rushed || 0);
      this.settle(item.orderId);
      return true;
    }
    return false;
  }
  /** Decision 459: what it costs to have an order at once: its price again, less the share of it that is built. */
  rushCost(item) {
    return Math.ceil(item.cost * Math.min(1, Math.max(0, item.left / (item.total || 1))));
  }
  /** Why an order can't be rushed now, or null. */
  rushBlock(p, item) {
    if (!p || !this.ordered(item) || !p.production?.space?.includes(item)) return 'No such order.';
    if (item.rushed) return 'Rushed already.';
    if (isMegaHull(item.type)) return 'A mega ship can’t be rushed.';
    if (item.left <= RUSH_SECONDS) return 'It is almost ready.';
    if (this.game.warZones?.at(p.index)) return 'There is a battle at this world.';
    return this.state.credits < this.rushCost(item) ? 'Not enough credits.' : null;
  }
  /** Pays for an order to be finished at once. A refund of the order gives this back too. */
  rush(p, item) {
    if (this.rushBlock(p, item)) return false;
    const s = this.state,
      n = this.rushCost(item);
    s.credits -= n;
    s.pending = (s.pending || []).map(o => (o.id === item.orderId ? { ...o, cost: o.cost + n } : o));
    item.rushed = n;
    item.left = RUSH_SECONDS;
    this.game.ui?.refresh?.();
    return true;
  }
  /**
   * Decision 129: orders only stand while the fleet is parked over the planet they are at. Every unfinished order in the
   * commander's lane at any other planet (the fleet left, is in transit, or is lost) is cancelled and refunded in full.
   * Checked from the state each step, so it does not matter who moved the fleet. With the Supply train they are finished instead
   * (decision 352), for as long as there is a fleet to send them to.
   */
  refundAway() {
    if (!this.g.planets.some(p => p.production?.space?.some(q => this.ordered(q)))) return; // (most of the time: finding the fleet is slow)
    const f = this.fleet();
    if (f && this.skillFx().train) return;
    const stands = new Set(),
      depot = this.skillFx().depot;
    // Forward depot: orders stand within its reach of the fleet, on its way from either end of its jump
    for (const at of !f ? [] : f.leg ? (depot ? [f.leg.a, f.leg.b] : []) : [f.planet])
      if (at >= 0) for (const p of within(this.g, at, depot)) stands.add(p);
    for (const p of this.g.planets)
      if (!stands.has(p.index) && p.production?.space?.some(q => this.ordered(q)))
        for (const q of laneOrders(p, this.lane)) this.cancel(p, q);
  }
  /** The unfinished orders a move of the fleet to world `to` would cancel. */
  ordersLeft(to) {
    const { train, depot } = this.skillFx();
    if (train) return [];
    const stands = depot ? within(this.g, to, depot) : new Set([to]);
    return this.g.planets.filter(p => !stands.has(p.index)).flatMap(p => (p.production?.space || []).filter(q => this.ordered(q)));
  }
  /** An order of the commander's that was finished or refunded no longer waits for a refund. */
  settle(id) {
    if (id !== undefined && this.state.pending?.some(o => o.id === id)) this.state.pending = this.state.pending.filter(o => o.id !== id);
  }
  /**
   * Orders that left the queue without finishing (the planet was lost or taken, its yard or station destroyed, or a
   * battle cleared it) are refunded in full (decision 129): any order still owed that no planet holds now.
   */
  refundLost() {
    const owed = this.state.pending;
    if (!owed?.length) return;
    const held = new Set();
    for (const p of this.g.planets)
      for (const q of p.production?.space || []) if (this.ordered(q) && q.orderId !== undefined) held.add(q.orderId);
    const lost = owed.filter(o => !held.has(o.id));
    if (!lost.length) return;
    for (const o of lost) this.state.credits += o.cost;
    this.state.pending = owed.filter(o => held.has(o.id));
  }
  /** A finished ship joins the fleet, or waits at its yard if the fleet has left. */
  completed(record, q = null) {
    this.settle(q?.orderId);
    if (!record) return;
    stampIds(this.g);
    this.state.nids = [...this.state.nids, record.nid];
    if (q?.cost / 2 < sellPrice(record)) (this.state.cheap ||= {})[record.nid] = Math.floor(q.cost / 2);
    const home = this.fleet(),
      from = this.g.fleets.find(f => f.units.includes(record));
    if (home && from && home !== from && !home.leg && home.planet === from.planet) {
      from.units = from.units.filter(u => u !== record);
      home.units.push(record);
      this.g.fleets = this.g.fleets.filter(f => f.units.length);
    } else if (home && home !== from) this.state.coming = [...(this.state.coming || []), record.nid]; // it flies to the fleet (officergalaxy.js gather)
    this.game.syncFleetViews?.();
  }

  // ---- the map ------------------------------------------------------------------------------------------------------

  /** A planet pane's tint: the commander's own and hostile stacks keep their faction colour. */
  tint(pane) {
    if (pane?.role === 'hostile') {
      // several hostile factions share one stack: each gets ring levels in its colour, largest at the bottom (decision 104)
      const ships = new Map();
      for (const f of pane.fleets || []) {
        const key = String(f.owner).toUpperCase(),
          e = ships.get(key) || { owner: f.owner, n: 0 };
        e.n += f.units.length;
        ships.set(key, e);
      }
      if (ships.size < 2) return null;
      return [...ships.values()].sort((a, b) => b.n - a.n).map(e => [this.game.factionColor(e.owner), e.n]);
    }
    if (pane?.role !== 'ally') return null;
    // another player's (a hosted war names their ships, warclient.js)
    return pane.fleets?.some(f => f.player || f.units?.some(u => this.g.warOthers?.has(u.nid))) ? ALLY_PLAYER_TINT : ALLY_AI_TINT;
  }

  // ---- battles -----------------------------------------------------------------------------------------------------

  /** Whether a battle at p for this faction is the player's: only when the commander's fleet is there. */
  fightsAt(p, faction) {
    return key(faction) === key(this.faction) && this.fleets().some(f => !f.leg && f.planet === p);
  }

  // ---- time --------------------------------------------------------------------------------------------------------

  /** `live`: the ids of every ship there is; the war looks once a step for all of its commanders (shipsAlive). */
  update(dt, live = shipsAlive(this.g)) {
    const s = this.state;
    // ships that died drop out
    if (s.nids.some(n => !live.has(n))) s.nids = s.nids.filter(n => live.has(n));
    for (const n in s.cheap) if (!live.has(+n)) delete s.cheap[n];
    this.refundAway();
    this.refundLost();
    gather(this);
    // the tuned hyperdrive speeds the commander's fleets on the galaxy map (fleets.js baseSpeed)
    const hyper = hyperFactor(s) * (s.swift > this.g.time ? 1 + MISSIONS.swift.by : 1); // (a mission's bonus)
    for (const f of this.fleets()) f.warHyper = hyper;
    this.syncButton();
    // decision 169: paid with each of the galaxy's fiscal cycles; none are owed while there is no flagship
    const cycle = this.g.fiscal?.cycle || 0;
    if (!s.flagship || s.lastCycle == null) s.lastCycle = cycle;
    if (!s.flagship) return this.offer();
    while (s.lastCycle < cycle) {
      s.lastCycle++;
      s.credits += this.nextPay();
      s.firstOwed = false;
      this.giveOverflow();
    }
    if (!s.nids.length) {
      s.lost ??= 0;
      s.lost += dt;
      if (s.lost >= this.respawnSeconds()) {
        s.flagship = null;
        s.flagshipNid = null;
        this.offer();
      }
    } else if (!s.nids.includes(s.flagshipNid)) this.flagshipRespawn(dt);
  }
  /**
   * The flagship was lost but the fleet lives: after the respawn timer the same hull rejoins the fleet, with the
   * commander's name and modules, wherever the fleet is (§4.3.1). The fleet fights on meanwhile.
   */
  flagshipRespawn(dt) {
    const s = this.state,
      f = this.fleet(),
      lost = db.type(s.flagship);
    s.flagshipLost = (s.flagshipLost || 0) + dt;
    if (lost) s.back ||= this.returnsAs(lost).name; // (settled now, with its room: a better one may come up meanwhile)
    if (s.flagshipLost < this.respawnSeconds() || !f || !lost) return;
    // decision 21: a lost mega ship comes back as the best hull of the list; the cap returns to normal
    const type = this.returnsAs(lost);
    if (type !== lost) {
      s.flagship = type.name;
      s.modules = Array.from({ length: moduleSlots(type) }, (_, i) => s.modules[i] || null);
    }
    const record = this.dress({ type, owner: this.faction });
    f.units.unshift(record);
    stampIds(this.g);
    s.nids = [record.nid, ...s.nids];
    s.flagshipNid = record.nid;
    s.flagshipLost = null;
    delete s.back;
    this.game.syncFleetViews?.();
  }
  /** The galaxy HUD's commander button (commanderui.js): shown once there is a commander, refreshed on changes. */
  syncButton() {
    if (typeof document === 'undefined' || !this.state.paidOnce) return;
    if (!this.button && !this.buttonLoading) {
      this.buttonLoading = true;
      import('./commanderui.js')
        .then(({ installCommanderButton }) => (this.button = installCommanderButton(this)))
        .catch(error => console.error(error));
      return;
    }
    const sig = [this.name, this.state.xp, this.state.perks.length, pointsSpent(this.state)].join('|');
    if (this.button && sig !== this.buttonSig) {
      this.buttonSig = sig;
      this.button.sync();
    }
  }
  offer() {
    if (this.pickerOpen || typeof document === 'undefined') return;
    this.pickerOpen = true;
    // a new commander walks through the start screen (decision 150); after losing the fleet only the ship is picked
    import('./commanderui.js')
      .then(({ pickFlagship, openStartScreen }) =>
        (this.state.paidOnce ? pickFlagship : openStartScreen)(this, type => {
          this.pickerOpen = false;
          this.place(type);
          // the map opens on the Empire's capital: go to where the fleet is (a hosted war's page does so itself, seatlink.js)
          const at = this.fleet()?.planet;
          if (at >= 0) this.game.focusPlanet?.(at);
        })
      )
      .catch(error => {
        this.pickerOpen = false;
        console.error(error);
      });
  }
}
