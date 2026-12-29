// Galactic War fork (GPL-3.0-or-later): the Global AI (GLOBAL_AI_PLAN.md, slice 2: skeleton).
//
// Replaces the engine's galactic AI for every side. The engine still runs production, movement,
// income, battles and the story; this object only decides. It stands in for GalacticAI wherever
// the engine calls into it (income, invalidate, update, creditChange, productionHooks, and the
// battle-side lookups, which find no controllers and fall back to their defaults).
//
// Fleets: the engine merges every parked fleet of one owner at a planet into one fleet object,
// so fleet objects come and go. Unit records survive merges and carry a stable `nid`, so a war
// fleet is a set of record ids: a leader fleet, main fleets, sector fleets and one garrison per
// planet (decisions 61 to 63). To move a war fleet, its records are lifted into a fleet object of
// their own and ordered off in the same tick, before the engine can merge them back.
//
// Cost: each faction thinks every THINK_SECONDS, staggered across factions, and each garrison is
// looked at once every GARRISON_SECONDS, staggered across planets (decision 86), so the work per
// step stays flat however many ships there are.
import { commanderNids, commandersOf, shipsAlive } from '../commanders.js';
import { orderMove } from '../../fleets.js';
import { isHumanFaction, stampIds } from '../../galaxy.js';
import { STATUS } from '../../airoute.js';
import { GalacticPlanning } from '../../galacticplanning.js';
import { nativeAutoContrast } from '../../galacticautoresolve.js';
import { adjustCredits } from '../../galacticeconomy.js';
import { forceKind } from '../../galaxy.js';
import { createSpending, nextRandom } from './spending.js';
import { createFighting } from './fighting.js';
import { createGoals } from './goals.js';
import { createRunaway } from './runaway.js';
import { createLeaders } from './leaders.js';
import { createHeroes } from './heroes.js';
import { createSuperweapons } from './superweapons.js';
import { createHunter } from './hunter.js';
import { createMassShadow } from './massshadow.js';
import { createDarkReaper } from './darkreaper.js';
import { reapStep } from '../reaper.js';
import { createCenterpoint } from './centerpoint.js';
import { centerpointStep, restoreCenterpoint } from '../centerpoint.js';
import { shroudStep } from '../shroud.js';
import { shroudWarStep } from '../shroudwar.js';
import { drawVeil } from '../shroudtaint.js';
import { crusadeHeroLost, crusadeStep } from '../crusade.js';
import { katanaStep } from '../katana.js';
import { malevolenceLost, malevolenceStep } from '../malevolence.js';
import { vongStep } from '../vong.js';
import { simRandomState } from '../../simrandom.js';
import { createStarHunt } from './starhunt.js';
import { createStarForge } from './starforge.js';
import { createSaving } from './saving.js';
import { createBreakout } from './breakout.js';
import { createGifts } from './gifts.js';
import { createMissions } from './missions.js';
import { popularDiscontent } from '../rebels.js';
import { unrest } from '../unrest.js';
import { applyMawStarBase, raiseKaas, trimLehon } from '../mawbase.js';
import { raiseCisBases, splitCis } from '../cisstart.js';
import { garrisonIndependents } from '../independents.js';
import { heroesToCome, tendEraHeroes } from '../eraheroes.js';
import { tendHeroShips } from '../heroships.js';
import { tendAlarms } from '../alarm.js';
import { followCapitals } from '../economy.js';
import { leadRogues, nameRebels, tendWarEnd } from '../warend.js';
import { nameEmpire, tendDarkEmpire } from '../darkempire.js';
import { fillContrast } from '../autopower.js';
import { hiredStep } from '../hired.js';
import { contractLoss, contractStep } from '../contract.js';
import { createEnvoy, raxusStep } from '../envoy.js';
import { studyCard } from '../study.js';
import { coopIncome, coopStep, coopYards, createCoop } from '../coop.js';

/**
 * A record the AI commands: a starship or a squadron. Not a company, and not one of Remake's
 * orbital markers (`*_ORBITAL_DUMMY`: a structure shown in orbit, which the engine counts as a
 * starship but which never moves).
 */
export const isShip = u => {
  const t = u.carries || u.type;
  if (!['starship', 'squadron'].includes(forceKind(t))) return false;
  if (/^(SpecialStructure|MiscObject)$/i.test(t.tag) || /_ORBITAL_DUMMY$/i.test(t.name)) return false;
  return !t.list('SpaceBehavior').some(b => b.trim().toUpperCase() === 'DUMMY_LAND_BASE_LEVEL_COMPONENT');
};

export const THINK_SECONDS = 10;
/** Income raise for a side whose production has stalled, at full shortfall (tune in soaks). */
export const INCOME_CURVE = 3;
/** Decision 274: the raise is on at most this much of a payment. It paid the richest side most: more than the Rebels' whole income. */
export const BOOST_MOST = 12000;
export const GARRISON_SECONDS = 300;
const GARRISON_BUCKETS = Math.round(GARRISON_SECONDS / THINK_SECONDS);

const key = x => String(x || '').toUpperCase();
export const KINDS = ['leader', 'superweapon', 'main', 'sector', 'garrison'];

/** Population caps per war-fleet kind (decisions 61, 62, 90; minor factions: decision 63). */
export const FLEET_CAPS = { leader: 150, main: 400, sector: 300, garrison: 100 };

export class WarAI {
  static async create(game, options = {}) {
    const ai = new WarAI(game, options);
    // Its dice begin where the war's own do: until 2026-12-25 every war threw the same ones. (Reading the state draws nothing.)
    ai.random = { seed: simRandomState().reduce((n, x) => Math.imul(n ^ x, 0x01000193) >>> 0, 0x811c9dc5) };
    await ai.loadContrast();
    if (options.goals !== false) ai.behaviours.push(createGoals(ai, options));
    createBreakout(ai); // a Death Star that is shut in
    createRunaway(ai); // over what the goals say: the rest turn on a side that is winning
    createCoop(ai); // ... and those without players on the side most players are on
    if (options.spending !== false) ai.behaviours.push(createSpending(ai, options));
    if (options.fighting !== false) {
      // the hunt for a Death Star (decision 229) picks its fleets before the attacks do
      const fight = createFighting(ai, options);
      ai.behaviours.push(createStarHunt(ai), fight);
    }
    // after fighting, whose numbers it uses; it also sets the saving spending.js holds back
    if (options.superweapons !== false) {
      ai.behaviours.push(createSuperweapons(ai, options));
      createStarForge(ai);
      createSaving(ai); // over those two; the Sith's and the Reaper's builders below count their own
      ai.behaviours.push(createHunter(ai), createMassShadow(ai), createDarkReaper(ai), createCenterpoint(ai));
      createGifts(ai); // over all of them
    }
    if (options.goals !== false) ai.behaviours.push(createMissions(ai)); // decision 381
    if (options.leaders !== false) ai.behaviours.push(createLeaders(ai, options));
    if (options.heroes !== false) ai.behaviours.push(createHeroes(ai, options), createEnvoy(ai));
    return ai;
  }

  constructor(game, options = {}) {
    this.game = game;
    this.g = game.galaxy;
    this.time = 0;
    this.nextId = 1;
    this.thinks = 0;
    this.sides = new Map(); // faction key -> { faction, fleets: Map(id -> fleet), counter, phase }
    // battle-side lookups in galactic.js read these and fall back when they find nothing
    this.controllers = new Map();
    this.shared = null;
    this.goals = { sides: new Map() };
    // the factions' goals (goals.js) by faction key, the shared era, and what changed, for soaks
    this.chains = {};
    this.era = undefined;
    // heroes whose era hasn't begun (eraheroes.js)
    this.eraHeroes = undefined;
    this.heroShips = undefined;
    // the New Republic and the war's winner (warend.js)
    this.ending = undefined;
    nameRebels(false);
    leadRogues(false);
    nameEmpire(false);
    this.goalEvents = [];
    // not ready: the story host then reads perceptions with its own brain (Remake's starting
    // fleets are placed by a story script that asks for them)
    this.plans = { ready: false, autoContrast: null };
    this.behaviours = options.behaviours || [];
    this.productionHooks = {
      pay: (q, amount) => this.pay(q, amount),
      complete: (q, record) => this.completed(q, record),
      failed: q => this.failed(q)
    };
    this.setupSides();
  }

  /**
   * Autoresolve weighs each ship class against the classes it counters, from the contrast table
   * Remake's AI script defines (PGAICommands' Base_Definitions). The engine's planner read it when
   * the old AI loaded; only that part of its load runs here.
   */
  async loadContrast() {
    const host = this.game.story;
    if (!host?.vm) return;
    const planning = new GalacticPlanning({ game: this.game, evaluate: () => NaN });
    host.source('PGAICommands');
    while (host.pending?.size) await Promise.all([...host.pending.values()]);
    const defaults = planning.instance('PGAICommands');
    defaults.env = planning.environment(defaults, true);
    try {
      const error = host.vm.run(host.source('PGAICommands'), 'PGAICommands', defaults.env);
      if (error) throw new Error(error);
      const call = host.vm.call(defaults.env, 'Base_Definitions');
      if (!call.ok) throw new Error(call.error || 'Missing Base_Definitions');
      this.plans.autoContrast = fillContrast(await nativeAutoContrast(planning.readContrast(defaults.env)));
    } catch (error) {
      console.warn('war AI: no contrast table', error?.message || error);
      this.plans.autoContrast = new Map();
    } finally {
      host.vm.free(defaults.env);
    }
  }

  // ---- the engine's calls --------------------------------------------------------------------

  /**
   * Stalled production gets more income, on a curve (decision 86): while a side has fleets to fill
   * but can't afford the next hull, each payment is raised by INCOME_CURVE * shortfall^1.5, where
   * shortfall runs from 0 (fleets full) to 1 (nothing). A side never short of money is never boosted.
   */
  income(payments) {
    // the Rebels' share of the Empire's and the Underworld's income (decision 95), from the
    // regular payments only, before any stall boost below
    popularDiscontent(this.g, payments);
    unrest(this.g, payments); // and a large main faction's to those well behind it (decision 280)
    coopIncome(this, payments); // and a little to those without players while the players crowd onto one side
    for (const pay of payments || []) {
      const side = this.sides.get(key(pay.owner));
      if (!side?.stalled || !(side.shortfall > 0) || !(pay.amount > 0)) continue;
      const extra = Math.min(pay.amount, BOOST_MOST) * INCOME_CURVE * side.shortfall ** 1.5;
      adjustCredits(this.g, pay.owner, extra);
      side.boosted = (side.boosted || 0) + extra;
    }
  }
  /** The next number of the AI's own saved sequence, 0 to 1. */
  roll() {
    return nextRandom((this.random ||= { seed: 0x9e3779b9 }));
  }
  invalidate() {
    this.dirty = true;
  }
  creditChange() {}
  /** A planet changed hands from space (war/capture.js): fleets and garrisons follow next think. */
  captured(planet, former, taker) {
    this.dirty = true;
    this.worldTaken?.(former, taker); // the era's checklist (goals.js)
  }
  /** A ship is lost, a hero's or any other (galacticvictory.js heroKilled); `at`: { record, planet, owner }. */
  heroLost(name, killer, at = null) {
    crusadeHeroLost(this, name, killer);
    if (at) contractLoss(this, at, killer);
    if (at) malevolenceLost(this, at, killer);
  }
  dispose() {}
  setDifficulty() {}
  evaluate() {
    return NaN;
  }
  async reconcile() {
    this.setupSides();
  }

  pay(q, amount) {
    if (q.commander) return true; // paid in full by the commander when queued
    const player = this.player(q.owner);
    if (!player || amount > (player.credits || 0)) return false;
    adjustCredits(this.g, q.owner, -amount);
    return true;
  }
  completed(q, record) {
    if (q.commander)
      return commandersOf(this.game)
        .find(c => c.lane === q.lane)
        ?.completed(record, q);
    const side = this.sides.get(key(q.owner));
    if (q.gift && side?.gifts?.laid) side.gifts.laid = side.gifts.laid.filter(x => x.gift !== q.gift);
    if (!record || !Number.isInteger(q.warFleet)) return;
    const fleet = side?.fleets.get(q.warFleet);
    if (fleet && Number.isInteger(record.nid)) fleet.members.add(record.nid);
    else if (fleet) (fleet.pendingRecords ||= []).push(record);
  }
  failed() {}

  update(dt) {
    const commanders = [...commandersOf(this.game)],
      live = commanders.length ? shipsAlive(this.g) : null;
    for (const c of commanders) c.update(dt, live);
    const before = this.time;
    this.time += dt;
    coopStep(this, dt);
    reapStep(this); // the Dark Reaper's aura
    centerpointStep(this);
    shroudStep(this);
    shroudWarStep(this);
    vongStep(this);
    crusadeStep(this);
    katanaStep(this);
    malevolenceStep(this);
    contractStep(this);
    raxusStep(this);
    studyCard(this.study);
    hiredStep(this);
    const sides = [...this.sides.values()];
    if (!sides.length) return;
    // each side thinks once per THINK_SECONDS, spread evenly over that window
    for (let i = 0; i < sides.length; i++) {
      const offset = (i / sides.length) * THINK_SECONDS;
      if (Math.floor((this.time + offset) / THINK_SECONDS) !== Math.floor((before + offset) / THINK_SECONDS)) this.think(sides[i]);
    }
  }

  // ---- sides and the fleet registry -----------------------------------------------------------

  player(faction) {
    return this.g.players.find(p => key(p.faction) === key(faction)) || null;
  }

  setupSides() {
    for (const p of this.g.players) {
      const k = key(p.faction);
      // a human's faction is theirs to run (the browser sandbox; seated players later)
      if (isHumanFaction(this.g, p.faction)) {
        this.sides.delete(k);
        continue;
      }
      if (!this.sides.has(k)) this.sides.set(k, { faction: p.faction, fleets: new Map(), counter: 0 });
    }
  }

  newFleet(side, kind, home, extra = {}) {
    const fleet = { id: this.nextId++, kind, home, cap: FLEET_CAPS[kind], members: new Set(), ...extra };
    side.fleets.set(fleet.id, fleet);
    return fleet;
  }

  fleetsOf(side, kind) {
    return [...side.fleets.values()].filter(f => f.kind === kind);
  }

  garrisonOf(side, planet) {
    return this.fleetsOf(side, 'garrison').find(f => f.home === planet) || null;
  }

  /** Where every ship of a side is: nid -> { record, fleet (engine fleet object) }. */
  index(side) {
    const at = new Map(),
      theirs = commanderNids(this.g); // a player's own fleet is never the AI's (war/commander.js)
    for (const f of this.g.fleets) {
      if (key(f.owner) !== key(side.faction)) continue;
      for (const u of f.units)
        if (Number.isInteger(u.nid) && !u.dead && isShip(u) && !theirs.has(u.nid)) at.set(u.nid, { record: u, fleet: f });
    }
    return at;
  }

  /** A war fleet's records, grouped by the planet they're parked at (-1 for in transit). */
  locate(fleet, at) {
    const by = new Map();
    for (const nid of fleet.members) {
      const where = at.get(nid);
      if (!where) continue;
      const planet = where.fleet.leg ? -1 : where.fleet.planet;
      if (!by.has(planet)) by.set(planet, []);
      by.get(planet).push(where);
    }
    return by;
  }

  /**
   * Orders a war fleet's parked records to a planet. Each group parked at one planet is lifted
   * out of the engine's merged fleet into one of its own and sent. Returns how many groups left.
   * `lanes(from, to)`: a route of its own, flown past whatever holds the worlds on it, as a Raid is (starhunt.js).
   */
  moveFleet(side, fleet, to, at = this.index(side), status = STATUS.ENEMY_UNDEFENDED, lanes = null) {
    let sent = 0;
    // where each record is now: `at` is built once per think, and an earlier move this think may have taken a
    // record out of the fleet it names, so trusting it put that record in two fleets at once (a hero seen twice)
    const now = new Map();
    for (const f of this.g.fleets) for (const u of f.units) now.set(u, f);
    for (const [planet, listed] of this.locate(fleet, at)) {
      if (planet < 0 || planet === to) continue;
      // decision 174: a fleet in a pending battle is committed to it until the battle is over
      if (this.game?.warZones?.at(planet)) continue;
      const path = lanes?.(planet, to);
      if (lanes && !path) continue;
      const group = listed.map(w => ({ ...w, fleet: now.get(w.record) })).filter(w => w.fleet && !w.fleet.leg && w.fleet.planet === planet);
      if (!group.length) continue;
      const records = new Set(group.map(w => w.record));
      for (const w of group) w.fleet.units = w.fleet.units.filter(u => !records.has(u));
      const mover = { owner: side.faction, units: [...records], planet, pos: null, path: [], dest: -1, leg: null, slot: 0 };
      this.g.fleets.push(mover);
      if (orderMove(this.g, mover, to, null, null, path ? { free: true, path } : { status })) {
        sent++;
        if (path) mover.warRaid = { past: mover.path.slice(0, -1), from: planet };
      } else {
        // couldn't go: hand the records back to where they were parked
        group[0].fleet.units.push(...records);
        this.g.fleets.splice(this.g.fleets.indexOf(mover), 1);
      }
    }
    this.g.fleets = this.g.fleets.filter(f => f.units.length);
    return sent;
  }

  /** Population of a war fleet's live records. */
  population(fleet, at) {
    let pop = 0;
    for (const nid of fleet.members) {
      const where = at.get(nid);
      if (where) pop += (where.record.carries || where.record.type).num('Population_Value', 0);
    }
    return pop;
  }

  // ---- thinking ------------------------------------------------------------------------------

  think(side) {
    this.thinks++;
    // decision 117, on a new war only (warsetup.js): after Remake's starting forces, the Maw's star base
    if (this.g.warMawPending) {
      this.g.warMawPending = false;
      this.g.warMawBase = applyMawStarBase(this.g);
      trimLehon(this.g); // decision 245
      raiseKaas(this.g); // decision 251
      raiseCisBases(this.g); // decision 471
      splitCis(this.g);
      this.g.warGarrisons = garrisonIndependents(this.g).length; // decision 176, for the same reason
      this.eraHeroes = heroesToCome(); // decision 183
    }
    tendEraHeroes(this);
    tendWarEnd(this); // decisions 73 to 79
    tendAlarms(this); // decisions 347 and 348
    tendDarkEmpire(this); // decision 195
    tendHeroShips(this); // decision 187
    side.counter++;
    // war fleets track ships by nid: a networked galaxy stamps them every step, a single-player one never does
    stampIds(this.g);
    const at = this.index(side);
    // records that died or left the side drop out of their fleets
    const claimed = new Set();
    for (const fleet of side.fleets.values()) {
      if (fleet.pendingRecords) {
        for (const r of fleet.pendingRecords) if (Number.isInteger(r.nid)) fleet.members.add(r.nid);
        fleet.pendingRecords = fleet.pendingRecords.filter(r => !Number.isInteger(r.nid));
      }
      for (const nid of fleet.members) if (!at.has(nid)) fleet.members.delete(nid);
      for (const nid of fleet.members) claimed.add(nid);
    }
    // anything nobody claims (starting forces, story spawns) joins the garrison where it's parked
    for (const [nid, where] of at) {
      if (claimed.has(nid) || where.fleet.leg) continue;
      const planet = where.fleet.planet;
      if (planet < 0) continue;
      let garrison = this.garrisonOf(side, planet);
      if (!garrison) garrison = this.newFleet(side, 'garrison', planet);
      garrison.members.add(nid);
    }
    // garrisons of planets the side no longer holds are disbanded (their ships stay, unclaimed)
    for (const fleet of this.fleetsOf(side, 'garrison'))
      if (key(this.g.planets[fleet.home]?.owner) !== key(side.faction) && !fleet.members.size) side.fleets.delete(fleet.id);
    const ctx = { side, at, ai: this, garrisonBucket: side.counter % GARRISON_BUCKETS, buckets: GARRISON_BUCKETS };
    for (const b of this.behaviours) b(ctx);
    followCapitals(this.g); // (goals.js may have moved one)
  }

  // ---- saving --------------------------------------------------------------------------------

  snapshot() {
    return {
      version: 1,
      time: this.time,
      pace: this.pace,
      random: this.random,
      chains: structuredClone(this.chains),
      era: structuredClone(this.era),
      eraHeroes: this.eraHeroes && [...this.eraHeroes],
      heroShips: this.heroShips && structuredClone(this.heroShips),
      ending: this.ending && structuredClone(this.ending),
      reap: this.reap && structuredClone(this.reap),
      centerpoint: this.centerpoint && structuredClone(this.centerpoint),
      shroud: this.shroud && structuredClone(this.shroud),
      vong: this.vong && structuredClone(this.vong),
      crusade: this.crusade && structuredClone(this.crusade),
      katana: this.katana && structuredClone(this.katana),
      malevolence: this.malevolence && structuredClone(this.malevolence),
      bold: this.bold,
      contract: this.contract && structuredClone(this.contract),
      raxus: this.raxus && structuredClone(this.raxus),
      study: this.study && structuredClone(this.study),
      coop: this.coop && structuredClone(this.coop),
      nextId: this.nextId,
      sides: [...this.sides.values()].map(s => ({
        faction: s.faction,
        counter: s.counter,
        lastAttack: s.lastAttack,
        lastSent: s.lastSent,
        cooldown: s.cooldown,
        saving: s.saving,
        forged: s.forged,
        shadow: s.shadow && structuredClone(s.shadow),
        reaper: s.reaper && structuredClone(s.reaper),
        gifts: s.gifts && structuredClone(s.gifts),
        missions: s.missions && structuredClone(s.missions),
        shortfall: s.shortfall,
        claimSkip: s.claimSkip,
        heroReview: s.heroReview,
        fleets: [...s.fleets.values()].map(f => {
          const { members, pendingRecords, ...rest } = f;
          return { ...rest, members: [...members] };
        })
      }))
    };
  }

  restore(snap) {
    if (!snap || snap.version !== 1) return;
    this.time = snap.time || 0;
    if (snap.pace) this.pace = snap.pace;
    if (snap.random) this.random = { ...snap.random };
    this.chains = structuredClone(snap.chains || {});
    this.era = structuredClone(snap.era);
    this.eraHeroes = snap.eraHeroes && [...snap.eraHeroes];
    this.heroShips = snap.heroShips && structuredClone(snap.heroShips);
    this.ending = snap.ending && structuredClone(snap.ending);
    nameRebels(this.ending?.republic !== undefined);
    leadRogues(this.ending?.lusankya !== undefined);
    nameEmpire(this.ending?.dark !== undefined);
    if (this.era) this.g.warEra = this.era.level;
    this.reap = snap.reap && structuredClone(snap.reap);
    restoreCenterpoint(this, snap.centerpoint);
    this.shroud = snap.shroud && structuredClone(snap.shroud);
    drawVeil(this);
    this.vong = snap.vong && structuredClone(snap.vong);
    this.crusade = snap.crusade && structuredClone(snap.crusade);
    this.katana = snap.katana && structuredClone(snap.katana);
    this.malevolence = snap.malevolence && structuredClone(snap.malevolence);
    this.bold = snap.bold;
    this.contract = snap.contract && structuredClone(snap.contract);
    this.raxus = snap.raxus && structuredClone(snap.raxus);
    this.study = snap.study && structuredClone(snap.study);
    this.coop = snap.coop && structuredClone(snap.coop); // (none in an older save: it begins at nothing)
    coopYards(this);
    this.nextId = snap.nextId || 1;
    this.sides = new Map();
    for (const s of snap.sides || []) {
      const fleets = new Map();
      for (const f of s.fleets || []) fleets.set(f.id, { ...f, members: new Set(f.members) });
      this.sides.set(key(s.faction), {
        faction: s.faction,
        counter: s.counter || 0,
        fleets,
        ...(s.lastAttack !== undefined ? { lastAttack: s.lastAttack } : {}),
        ...(s.lastSent !== undefined ? { lastSent: s.lastSent } : {}),
        ...(s.cooldown ? { cooldown: { ...s.cooldown } } : {}),
        ...(s.saving ? { saving: { ...s.saving } } : {}),
        ...(s.forged ? { forged: true } : {}),
        ...(s.shadow ? { shadow: structuredClone(s.shadow) } : {}),
        ...(s.reaper ? { reaper: structuredClone(s.reaper) } : {}),
        ...(s.gifts ? { gifts: structuredClone(s.gifts) } : {}),
        ...(s.missions ? { missions: structuredClone(s.missions) } : {}),
        ...(s.shortfall !== undefined ? { shortfall: s.shortfall } : {}),
        ...(s.claimSkip ? { claimSkip: { ...s.claimSkip } } : {}),
        ...(s.heroReview !== undefined ? { heroReview: s.heroReview } : {})
      });
    }
    this.setupSides();
  }
}
