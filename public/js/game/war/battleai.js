// Galactic War fork (GPL-3.0-or-later): the war tactical-battle AI (DESIGN.md §6 decisions 135 to 141, 151 and 159).
//
// In a war battle each computer-run player's warships (corvettes up) fight in groups. A group forms around a main
// ship: a mega ship or a hero capital ship first, else its biggest capital ship (decision 135), and is sized by
// population, about 30 to 60 each, counting the whole fleet, the waiting reserve included (decisions 136, 141). A mega
// ship always leads its own group and anchors up to BATTLE_AI.megaGroups more, which stay within its reach, defend it
// and push with it. Ships arriving mid-battle first top up groups below their size (the mega ship's layer included),
// then form new groups; a better main ship arriving later takes over leading a group that is not fighting (141).
//
// Each group picks one target a pass (decisions 135, 137, 140): the closest enemy group (of any side) within the
// proximity radius first; then, attacking, the enemy stations, then any other enemy group; defending, a station of its
// side in distress (when not in combat), then the largest enemy group. "Enemy groups" are clusters of hostile warships,
// whoever runs them. A station is in distress when its health or shields fell in the last BATTLE_AI.distress seconds,
// or an enemy warship is within the radius of it.
//
// A side with no human player retreats through the engine's own retreat (RetreatCoordinator.requestByPlan, the AI
// plans' path) when its strength falls below 40% of its enemies' combined and it has lost a third of its fleet by
// population (decision 138); the waiting reserve counts at BATTLE_AI.reserveShare (1, decision 141). The AI plans'
// own retreats (Remake's Lua, through the same requestByPlan) are refused in war battles, so this rule decides.
// In a battle of three or more sides, and for the allied AI's part beside the player, the side or part withdraws
// alone instead (decision 151): its ships jump out as in the engine's retreat and the battle goes on without it.
//
// It takes the ships it runs away from the other AIs: noAI keeps them out of SkirmishAI.mine() (SpaceGoals plans,
// the free store), held keeps other orders off, and spacefleet.js shipOk keeps Battlefront's task forces off them
// (u.warGroup). It uses their abilities (battleabilities.js). Structures, the commander's ships and squadrons (a human
// player's) and the piloted ship or squadron are never touched.
//
// Fighters and bombers (decision 159): each squadron belongs to a group, its carrier's, else the one nearest it (or
// its station), and is taken like the ships (u.warGroup; Battlefront's flights let it go, spacefleet.js). Fighters
// screen the main ship against enemy craft, bombers first, and otherwise hold screen spots ahead of it; bombers strike
// the group's target, capital ships and stations first, then come back to the screen. Carriers launch and relaunch as the hangar allows on their
// own (sim.js updateGarrison); the ones that launch only by hand (DEPLOY_SQUAD) are launched here. In an RTS battle (no ConquestFleet) it also calls the
// reserve in as room frees up, one ship a pass, since the plans that would are left with no ships of their own.
//
// Deterministic: it steps on the sim's tick (main.js stepAIs, spacebattleworker.js think) on w.time, walks the world's
// own lists in order, breaks ties by entity id, and draws no random numbers. No state outside the world.
import { heldBack } from './scout.js';
import { WAR_MAP_SCALE, isWarBattle } from './battlemap.js';
import { useAbility } from '../abilities.js';
import { warUseAbilities } from './battleabilities.js';
import { db } from '../../gamedata.js';
import { sizeClass, spaceVictoryRelevant } from '../sim.js';
import { simRandom } from '../simrandom.js';
import { hasRetreatPrevention, retreatDisabled } from '../retreat.js';
import { feudAim } from './herobattle.js';
import { retreatPace } from './officertactics.js';
import { megaAim } from './helm.js';
import { behind, isInterdictor, prizeFor, prizes } from './interdiction.js';

/** The values of decisions 135 to 141. Distances are at upstream's map scale; the battle multiplies them. */
export const BATTLE_AI = {
  think: 1, // seconds between passes
  groupMin: 30, // population per group (decision 136): groups hold about 30 to 60
  groupMax: 60,
  radius: 4000, // the proximity radius (decision 137), times the war map scale
  link: 2500, // hostile warships this near each other count as one enemy group
  keep: 3000, // a member farther than this from its main ship closes up first
  megaGroups: 3, // groups a mega ship anchors besides its own
  distress: 10, // seconds a station's lost health or shields keep it in distress
  retreatRatio: 0.4, // decision 138: strength below 40% of the enemies' combined
  retreatLost: 1 / 3, // ... and a third of the fleet lost
  reserveShare: 1, // decision 141: the waiting reserve counts in full
  screen: 3000, // decision 159: enemy craft this near a group's main ship are its fighters' first targets
  craftOnly: 60, // decision 333: seconds a computer side of nothing but craft, its reserve too, fights a stronger one before it leaves
  stranded: 60, // seconds a beaten side's last craft, which can't leave, hold out before they give up
  craft: true // decision 159: the AI runs its fighters and bombers with its groups (false: as before, for tests)
};

const SHIPS = new Set(['CORVETTE', 'FRIGATE', 'CAPITAL', 'SUPER']);
const BIG = new Set(['CAPITAL', 'SUPER']);
// the fighter screen (craftOrders): spots this share of BATTLE_AI.screen out from the main ship's hull, led this many
// seconds along its heading, and re-issued once the spot has moved this far
const SCREEN_OUT = 0.2,
  SCREEN_LEAD = 4,
  SCREEN_NEAR = 150;
// auto command's formation (formUp): the space between hulls, how far back each rank sits (share of its radius), and how
// many seconds of the flagship's way its places are ahead
const FORM = { gap: 250, back: 0.6, lead: 2 };
const NOT_MEGA = /^(Eclipse|Galaxy_Gun|Death_Star)/i; // as war/ai/megaships.js (not imported: the battle thread loads this)

export const popOf = t =>
  t ? (t.has('Space_Override_Population_Value') ? t.num('Space_Override_Population_Value', 0) : t.num('Population_Value', 0)) : 0;
const heroType = t => [...t.categories()].some(c => c.includes('HERO')) || t.bool('Is_Named_Hero') || t.bool('Is_Generic_Hero');
/** A mega ship (decision 112's list, heroes' own included: in battle it is a mobile station either way). */
export const isMegaType = t => !!t && t.categories().has('DREADNOUGHT') && !NOT_MEGA.test(t.name);
/** A main-ship rank: 3 a mega ship, 2 a hero capital ship, 1 a capital ship, 0 anything else (an interdictor too: it stays back). */
export const rankOf = u => (isMegaType(u.type) ? 3 : isInterdictor(u.type) ? 0 : BIG.has(u.sizeClass) ? (heroType(u.type) ? 2 : 1) : 0);
/** Whether `a` would lead a group before `b`: rank, then population, then the older entity. */
const before = (a, b) => rankOf(a) - rankOf(b) || popOf(a.type) - popOf(b.type) || b.id - a.id;

/** A unit in a war battle's groups or its enemy groups: a warship, corvette up, armed or a carrier. */
export function warship(u) {
  return (
    !u.dead &&
    u.isMobile &&
    !u.isFighter &&
    !u.squad &&
    !u.isSquad &&
    !u.isStation &&
    !u.isSpecialWeapon &&
    u.player?.id >= 0 &&
    !u.player.team?.mapSide &&
    SHIPS.has(u.sizeClass) &&
    (u.hasWeapons || !!u.garrison?.length)
  );
}
const shown = u => !!u && (!u.hyper || !!u.hyper.shown);
/** A hero's squadron. */
const named = q => heroType(q.type) || q.fighters.some(f => !f.dead && heroType(f.type));
/** A squadron of corvettes. */
const corvettes = q => q.fighters.some(f => !f.dead && f.sizeClass === 'CORVETTE');
/**
 * A fighter or bomber squadron, or a squadron of corvettes: those fight the ships their group fights, the smallest first, and
 * with none in reach screen the main ship as the fighters do.
 */
const craft = q =>
  q.isSquad && !q.dead && q.fighters.some(f => !f.dead && ((f.isFighter && !SHIPS.has(f.sizeClass)) || f.sizeClass === 'CORVETTE'));
/** A bomber squadron, by the type's own role: Is_Bomber or the BOMBER category, never by name (decision 159). */
export const bomber = q =>
  !!q.isBomber || q.fighters.some(f => !f.dead && (f.type.bool('Is_Bomber', false) || f.type.categories().has('BOMBER')));
const reserveShip = t => !t.list('Squadron_Units').length && !t.behaviors().has('FIGHTER_LOCOMOTOR');
/** The same, or a squadron of corvettes: what keeps a side in a battle while it waits. */
const reserveHull = t => reserveShip(t) || t.list('Squadron_Units').some(n => db.type(n) && sizeClass(db.type(n)) === 'CORVETTE');
const power = t =>
  t.num('AI_Combat_Power', 0) ||
  t.list('Squadron_Units').reduce((n, m) => n + (db.type(m)?.num('AI_Combat_Power', 0) || 0), 0) ||
  popOf(t) * 100;
const d2 = (a, b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;

/** How many groups a side's fleet of `total` population makes, and each one's share (decision 136). */
export function groupShare(total, min = BATTLE_AI.groupMin, max = BATTLE_AI.groupMax) {
  const count = Math.max(1, Math.ceil(total / max));
  return { count, share: Math.max(min, total / count) };
}

/** Whether a side retreats (decision 138): `strength` and `enemies` with the reserve in, `lost` a share of its fleet. */
export const shouldRetreat = (strength, enemies, lost, k = BATTLE_AI) =>
  enemies > 0 && strength < k.retreatRatio * enemies && lost >= k.retreatLost;

/**
 * Hostile warships grouped into enemy groups: per team, each ship not yet taken seeds a group (biggest first) and
 * takes every ship of its team within `link` of it. Returns [{ team, ships, pop }].
 */
export function enemyGroups(ships, link) {
  const byTeam = new Map();
  for (const u of ships) {
    if (!byTeam.has(u.player.team)) byTeam.set(u.player.team, []);
    byTeam.get(u.player.team).push(u);
  }
  const out = [],
    l2 = link * link;
  for (const [team, list] of byTeam) {
    list.sort((a, b) => popOf(b.type) - popOf(a.type) || a.id - b.id);
    const taken = new Set();
    for (const s of list) {
      if (taken.has(s)) continue;
      const C = { team, ships: [], pop: 0 };
      for (const u of list)
        if (!taken.has(u) && d2(u, s) <= l2) {
          taken.add(u);
          C.ships.push(u);
          C.pop += popOf(u.type);
        }
      out.push(C);
    }
  }
  return out;
}

/** The ship of enemy group C nearest `at`, and its distance. */
function nearestIn(C, at) {
  let best = null,
    bd = Infinity;
  for (const u of C.ships) {
    const d = d2(u, at);
    if (d < bd || (d === bd && u.id < best.id)) {
      bd = d;
      best = u;
    }
  }
  return { ship: best, d: Math.sqrt(bd) };
}

/** The enemy group nearest `at` within `r` (Infinity for any), and its nearest ship. Closest threat first (140). */
export function closestGroup(groups, at, r = Infinity) {
  let best = null;
  for (const C of groups) {
    const n = nearestIn(C, at);
    if (n.d <= r && (!best || n.d < best.d)) best = { C, ...n };
  }
  return best;
}

/**
 * A group's target (decision 135's ladders; 140's closest threat). `g` is { main, anchor }, `ctx` holds the enemy
 * groups (`enemies`), the enemy stations (`stations`), the side's stations in distress (`distressed`), whether the
 * side defends (`defending`), the radius `r`, and the anchor group's own choice (`anchorChoice`). Returns
 * { kind, C?, ship?, unit?, at? }: kind is 'engage' (an enemy group in reach), 'station', 'assist', 'intercept',
 * 'push' (the mega ship's target), 'close' (back to the mega ship), 'chase' (an enemy group out of reach) or 'none'.
 */
export function chooseTarget(g, ctx) {
  const m = g.main,
    r = ctx.r;
  // decision 363: a dreadnought the side has trapped, or the ship that traps its own
  const prize = prizeFor(m, ctx.prizes, r, rankOf(m) > 0);
  if (prize) return prize;
  if (g.anchor) {
    // a mega ship's group defends it first, fights what is in its own reach near it, else pushes with it
    const M = g.anchor.main,
      nearM = closestGroup(ctx.enemies, M, r);
    if (nearM) return { kind: 'engage', ...nearM };
    const near = closestGroup(ctx.enemies, m, r);
    if (near && Math.sqrt(d2(m, M)) <= r) return { kind: 'engage', ...near };
    if (Math.sqrt(d2(m, M)) > r) return { kind: 'close', unit: M };
    const a = ctx.anchorChoice;
    if (a && a.kind !== 'none' && a.kind !== 'close') return { ...a, kind: 'push', was: a.kind };
    return { kind: 'close', unit: M };
  }
  const near = closestGroup(ctx.enemies, m, r);
  if (near) return { kind: 'engage', ...near };
  if (!ctx.defending) {
    let st = null,
      bd = Infinity;
    for (const s of ctx.stations) {
      const d = d2(s, m);
      if (d < bd || (d === bd && s.id < st.id)) {
        bd = d;
        st = s;
      }
    }
    if (st) return { kind: 'station', unit: st };
    const any = closestGroup(ctx.enemies, m);
    return any ? { kind: 'chase', ...any } : leftover(m, ctx);
  }
  let st = null,
    bd = Infinity;
  for (const s of ctx.distressed) {
    const d = d2(s, m);
    if (d < bd || (d === bd && s.id < st.id)) {
      bd = d;
      st = s;
    }
  }
  if (st) return { kind: 'assist', unit: st };
  let big = null;
  for (const C of ctx.enemies) {
    if (big && C.pop < big.C.pop) continue;
    const n = nearestIn(C, m);
    if (!big || C.pop > big.C.pop || n.d < big.d) big = { C, ...n };
  }
  return big ? { kind: 'intercept', ...big } : leftover(m, ctx);
}

/**
 * Decision 370: with no ship and no station left to fight, the nearest of the structures that still hold an enemy side up (yards,
 * naval outposts, cannon relays). Nobody attacked them, so a battle long won went on for an hour.
 */
function leftover(m, ctx) {
  let T = null,
    bd = Infinity;
  for (const s of ctx.remains || []) {
    const d = d2(s, m);
    if (d < bd || (d === bd && s.id < T.id)) {
      bd = d;
      T = s;
    }
  }
  return T ? { kind: 'station', unit: T } : { kind: 'none' };
}

export class WarBattleAI {
  constructor(world, setup) {
    this.w = world;
    const k = world.map?.warScale || WAR_MAP_SCALE;
    this.k = {
      ...BATTLE_AI,
      radius: BATTLE_AI.radius * k,
      link: BATTLE_AI.link * k,
      keep: BATTLE_AI.keep * k,
      screen: BATTLE_AI.screen * k
    };
    const cb = setup?.campaign;
    this.defenderTeam = cb?.defender ? world.teams[cb.defender.team] : null;
    this.multi = !!cb?.warSides?.length;
    this.sides = new Map(); // player -> { groups, next }
    this.teams = new Map(); // team -> { peak, station }
    this.hp = new Map(); // station -> { hp, hitAt }
    this.st = new Map(); // player -> reinforceStep state
    this.at = -Infinity;
    this.retreats = [];
    this.withdrawals = [];
    this.parts = new Map(); // a withdrawing part's key -> its peak fleet population
    this.auto = new Map(); // decision 160: a commander (human player) -> their auto command { taken, manual, group }
    this.aimOf = null; // the page's piloted ship's target, in Space Battlefront (spaceshooter.js)
  }

  /** The computer players this AI runs: every side's but a human's (the commander's ships stay theirs). */
  players() {
    return this.w.players.filter(p => p.id >= 0 && !p.human && !p.team.mapSide && !p.defeated && !p.warWithdrawn);
  }

  step() {
    const w = this.w;
    if (this.withdrawals.length) this.stepWithdrawals();
    if (w.time - this.at < this.k.think) return;
    this.at = w.time;
    this.pass();
  }

  pass() {
    const w = this.w,
      k = this.k,
      players = this.players();
    const ships = w.units.filter(u => warship(u) && shown(u) && u.targetableUnit !== false && !u.retreatFlight);
    this.groupsOf = enemyGroups(ships, k.link);
    const stations = w.units.filter(u => !u.dead && !u.isMobile && u.player?.id >= 0 && !u.player.team.mapSide && u.isStation);
    for (const s of stations) {
      const hp = (s.health || 0) + (s.shield || 0),
        h = this.hp.get(s);
      if (!h) this.hp.set(s, { hp, hitAt: -Infinity });
      else {
        if (hp < h.hp - 1e-6) h.hitAt = w.time;
        h.hp = hp;
      }
      if (!this.teams.has(s.player.team)) this.teams.set(s.player.team, { peak: 0, station: true });
      else this.teams.get(s.player.team).station = true;
    }
    const retreating = w.retreatState?.player || w.retreat?.flight?.player || null;
    this.craftNow = (w.squads || []).filter(q => craft(q) && shown(q.fighters[0]) && q.player?.id >= 0 && !q.player.team.mapSide);
    for (const p of players) {
      if (p === retreating) {
        this.releaseAll(p);
        continue;
      }
      this.regroup(p);
      this.decide(p, stations);
      if (k.craft) this.craft(p);
    }
    for (const [p, A] of this.auto) {
      if (p === retreating || p.defeated || p.left) this.setAuto(p, false);
      else this.autoPass(p, A);
    }
    if (!w.conquestFleet) for (const p of players) if (p !== retreating) this.reinforce(p);
    this.retreatCheck(players);
  }

  /** The side's ships this AI may run now. */
  runnable(p) {
    return this.w.units.filter(
      u => u.player === p && warship(u) && !u.pilot && !u.ovHeld && !u.retreatFlight && !u.suspended && !this.w.retreatState?.list?.has(u)
    );
  }

  take(u, g) {
    if (u.warGroup === undefined || u.warGroup === null) {
      // (a Battlefront task force's hold is taken over: its flags are the ship's own from before it)
      // (and a Battlefront flight's, for a squadron: spacefleet.js SpaceDirector.join)
      u.warWas = u.tfHeld || u.wingLead ? { noAI: u.aiWas, held: false } : { noAI: u.noAI, held: u.held };
      if (u.tfHeld) u.tfHeld = false;
    }
    u.warGroup = g;
    u.noAI = true;
    u.aiPlan = null;
    u.held = true;
  }

  release(u) {
    if (!u.warGroup) return;
    u.warGroup = null;
    u.noAI = u.warWas?.noAI;
    u.held = u.warWas?.held;
    u.warWas = undefined;
  }

  releaseAll(p) {
    const S = this.sides.get(p);
    if (!S) return;
    for (const g of S.groups) for (const u of [g.main, ...g.members]) this.release(u);
    for (const q of S.craft || []) this.release(q);
    S.groups = [];
    S.craft = [];
  }

  /** The side's fleet population: on the field and waiting (decision 141). */
  fleetPop(p, field) {
    let n = 0;
    for (const u of field) n += popOf(u.type);
    for (const t of p.reinforcements || []) if (reserveShip(t)) n += popOf(t);
    return n;
  }

  regroup(p) {
    const w = this.w;
    let S = this.sides.get(p);
    if (!S) this.sides.set(p, (S = { groups: [], next: 1 }));
    const field = this.runnable(p),
      ok = new Set(field.filter(shown));
    // ships in their jump count toward the fleet; they join a group once they show
    const { share, count } = groupShare(this.fleetPop(p, field));
    S.share = share;
    for (let i = S.groups.length - 1; i >= 0; i--) {
      const g = S.groups[i];
      for (const u of g.members) if (!ok.has(u)) this.release(u);
      g.members = g.members.filter(u => ok.has(u));
      if (!ok.has(g.main)) {
        this.release(g.main);
        g.members.sort((a, b) => before(b, a));
        g.main = g.members.shift() || null;
      }
      if (!g.main) S.groups.splice(i, 1);
    }
    for (const g of S.groups) if (g.anchor && !S.groups.includes(g.anchor)) g.anchor = null;
    for (const g of S.groups) if (g.anchor && !isMegaType(g.anchor.main.type)) g.anchor = null;
    const pop = g => popOf(g.main.type) + g.members.reduce((n, u) => n + popOf(u.type), 0);
    const free = [...ok].filter(u => !u.warGroup || !S.groups.includes(u.warGroup)).sort((a, b) => before(b, a));
    // the side's first groups are seeded with its best main ships, one per group, before any ship tops one up
    const seeding = !S.formed;
    if (free.length) S.formed = true;
    for (const u of free) {
      if (isMegaType(u.type)) {
        const g = { id: S.next++, main: u, members: [], anchor: null, fighting: false };
        S.groups.push(g);
        this.take(u, g);
        continue;
      }
      if (seeding && rankOf(u) > 0 && S.groups.filter(g => !isMegaType(g.main.type)).length < count) {
        const g = { id: S.next++, main: u, members: [], anchor: null, fighting: false };
        S.groups.push(g);
        this.take(u, g);
        continue;
      }
      // top up the nearest group below its size, the mega ship's layer included (decision 141)
      let best = null,
        bd = Infinity;
      for (const g of S.groups) {
        if (pop(g) >= share) continue;
        const d = d2(g.main, u);
        if (d < bd) {
          bd = d;
          best = g;
        }
      }
      if (best) {
        best.members.push(u);
        this.take(u, best);
        // a better main ship takes over a group that isn't fighting; never a mega ship's
        if (!best.fighting && !isMegaType(best.main.type) && before(u, best.main) > 0 && rankOf(u) > 0) {
          best.members.splice(best.members.indexOf(u), 1);
          best.members.push(best.main);
          best.main = u;
        }
        continue;
      }
      const g = { id: S.next++, main: u, members: [], anchor: null, fighting: false };
      S.groups.push(g);
      this.take(u, g);
    }
    // each mega ship anchors the nearest groups not yet anchored and not fighting, up to megaGroups
    for (const M of S.groups) {
      if (!isMegaType(M.main.type)) continue;
      let n = S.groups.filter(g => g.anchor === M).length;
      const open = S.groups
        .filter(g => g !== M && !g.anchor && !g.fighting && !isMegaType(g.main.type))
        .sort((a, b) => d2(a.main, M.main) - d2(b.main, M.main) || a.id - b.id);
      for (const g of open) {
        if (n >= this.k.megaGroups) break;
        g.anchor = M;
        n++;
      }
    }
    for (const g of S.groups) g.pop = pop(g);
  }

  defending(team) {
    return team === this.defenderTeam || !!this.teams.get(team)?.station;
  }

  decide(p, stations) {
    const S = this.sides.get(p),
      k = this.k,
      team = p.team;
    if (!S?.groups.length) return;
    const enemies = this.groupsOf.filter(C => C.team !== team);
    const foes = stations.filter(s => s.player.team !== team && s.targetableUnit !== false && !s.invulnerable && s.maxHealth > 0);
    const distressed = stations.filter(s => {
      if (s.player.team !== team) return false;
      if (this.w.time - (this.hp.get(s)?.hitAt ?? -Infinity) <= k.distress) return true;
      return !!closestGroup(enemies, s, k.radius);
    });
    const remains =
      enemies.length || foes.length
        ? []
        : this.w.units.filter(
            u =>
              !u.dead &&
              !u.isMobile &&
              !u.isStation &&
              u.player?.id >= 0 &&
              u.player.team !== team &&
              !u.player.team.mapSide &&
              u.targetableUnit !== false &&
              !u.decorHidden &&
              !u.outOfReach &&
              !u.invulnerable &&
              u.maxHealth > 0 &&
              spaceVictoryRelevant(u.type)
          );
    const ctx = {
      enemies,
      stations: foes,
      remains,
      distressed,
      defending: this.defending(team),
      r: k.radius,
      anchorChoice: null,
      prizes: prizes(this.w, team, enemies)
    };
    // mega ships' groups choose first, so the groups they anchor can push with them
    const order = [...S.groups].sort((a, b) => !!a.anchor - !!b.anchor || a.id - b.id);
    const chosen = new Map();
    for (const g of order) {
      ctx.anchorChoice = g.anchor ? chosen.get(g.anchor) || null : null;
      const c = chooseTarget(g, ctx);
      chosen.set(g, c);
      g.choice = c;
      g.fighting = c.kind === 'engage';
      this.orders(g, c, enemies);
    }
  }

  order(u, o, near = 400) {
    if (o.kind === 'attack') o = { ...o, target: feudAim(this.w, u, o.target) }; // (herobattle.js)
    const c = u.order;
    if (c && c.kind === o.kind && c.target === o.target) {
      if (o.x === undefined || (c.x - o.x) ** 2 + (c.y - o.y) ** 2 < near * near) return;
    }
    u.setOrder({ ...o, held: true, now: true });
  }

  /** Sends a ship to a place that moves. It moves on inside the order the ship has: a new order would drop its route each time. */
  stayAt(u, spot) {
    if (u.order?.warStay) Object.assign(u.order, spot);
    else u.setOrder({ kind: 'guard', ...spot, warStay: true, held: true, now: true });
  }

  orders(g, c, enemies = []) {
    // decision 363: a ship with a gravity well stays behind the ship it follows; alone, behind the nearest other group's
    const lead = isInterdictor(g.main.type) && this.sides.get(g.main.player)?.groups.filter(o => o !== g && !isInterdictor(o.main.type));
    if (lead?.length && !g.auto) {
      const M = lead.reduce((a, b) => (d2(b.main, g.main) < d2(a.main, g.main) ? b : a)).main,
        spot = behind(M, enemies, this.k.radius);
      for (const u of [g.main, ...g.members]) {
        if (spot) this.stayAt(u, spot);
        else this.order(u, { kind: 'guard', target: M });
        if (u.abilities?.length) warUseAbilities(this.w, u);
      }
      return;
    }
    const m = g.main,
      at = g.at || m,
      k = this.k,
      kind = c.kind === 'push' ? c.was : c.kind;
    // (auto command's piloted ship is the player's own: never ordered)
    if (!g.piloted) {
      if (kind === 'engage' || kind === 'chase' || kind === 'intercept')
        this.order(m, { kind: 'attack', target: megaAim(m, c, enemies) || nearestIn(c.C, m).ship });
      else if (kind === 'station') {
        const T = c.unit,
          far = Math.sqrt(d2(m, T));
        if (far > k.radius) {
          const f = (far - k.radius * 0.5) / far;
          this.order(m, { kind: 'attackmove', x: m.x + (T.x - m.x) * f, y: m.y + (T.y - m.y) * f });
        } else this.order(m, { kind: 'attack', target: T });
      } else if (kind === 'assist') this.order(m, { kind: 'attackmove', x: c.unit.x, y: c.unit.y });
      else if (kind === 'close') this.order(m, { kind: 'guard', target: c.unit });
      else if (!m.order || m.order.kind !== 'idle') this.order(m, { kind: 'idle' });
    }
    if (g.auto && g.piloted) this.formUp(g, c);
    else
      for (const u of g.members) {
        const spot = isInterdictor(u.type) ? behind(m, enemies, k.radius) : null;
        if (spot) this.stayAt(u, spot);
        else if (d2(u, at) > k.keep * k.keep) this.order(u, { kind: 'guard', target: m });
        else if (kind === 'engage') this.order(u, { kind: 'attack', target: nearestIn(c.C, u).ship });
        else if (kind === 'station' && d2(u, c.unit) <= k.radius * k.radius) this.order(u, { kind: 'attack', target: c.unit });
        else this.order(u, { kind: 'guard', target: m });
      }
    for (const u of g.piloted ? g.members : [m, ...g.members]) if (u.abilities?.length) warUseAbilities(this.w, u);
  }

  /**
   * Decision 199: the piloted ship's capital ships and escorts fly in formation with it. Each has a place of its own on
   * the flagship's flanks, the biggest nearest, a little further back with each rank, led by the flagship's speed. It
   * keeps the place while something to shoot is within its range from there, aims at the player's target when that is,
   * and leaves only to reach one that isn't. The place moves on inside the order it has, so its route isn't dropped.
   */
  formUp(g, c) {
    const f = g.at || g.main,
      k = this.k,
      hd = f.heading ?? 0,
      cos = Math.cos(hd),
      sin = Math.sin(hd),
      ahead = Math.min(f.speed || 0, 400) * FORM.lead,
      order = [...g.members].sort((a, b) => popOf(b.type) - popOf(a.type) || a.id - b.id),
      out = [f.radius || 200, f.radius || 200],
      back = [0, 0];
    order.forEach((u, i) => {
      const s = i % 2,
        r = u.radius || 100;
      out[s] += r + FORM.gap;
      back[s] += r * FORM.back;
      const side = (s ? -1 : 1) * out[s],
        spot = { x: f.x + cos * (ahead - back[s]) - sin * side, y: f.y + sin * (ahead - back[s]) + cos * side };
      out[s] += r;
      const reach = u.engageRange || 0,
        within = t => !!t && !t.dead && Math.sqrt(d2(spot, t)) <= reach + (t.hitRadius || 0),
        foe = c.kind === 'engage' ? (c.C.ships.includes(g.aim) ? g.aim : nearestIn(c.C, u).ship) : c.kind === 'station' ? c.unit : null,
        far = d2(u, f) > k.keep * k.keep;
      if (foe && !far && !within(foe)) return this.order(u, { kind: 'attack', target: foe });
      const o = u.order;
      if (o?.warForm) {
        o.x = spot.x;
        o.y = spot.y;
      } else u.setOrder({ kind: 'guard', ...spot, warForm: true, held: true, now: true });
      u.order.warAim = g.aim; // (sim.js: it shoots at it while in reach)
    });
  }

  /**
   * Decision 159: the side's fighters and bombers. Each squadron belongs to a group, its carrier's (or its station's
   * nearest) else the nearest, and takes its orders from what that group does; carriers that launch only by hand
   * (DEPLOY_SQUAD) launch their losses here, as the hangar allows.
   */
  craft(p) {
    const S = this.sides.get(p),
      w = this.w;
    if (!S) return;
    const groups = S.groups,
      list = this.craftNow.filter(
        q =>
          q.player === p && !q.pilot && !q.ovHeld && !q.retreatFlight && !q.suspended && !q.wingLead?.pilot && !w.retreatState?.list?.has(q)
      ),
      ok = new Set(list);
    for (const q of S.craft || []) if (!ok.has(q) || !groups.length) this.release(q);
    S.craft = groups.length ? list : [];
    for (const g of groups) g.craft = [];
    for (const q of S.craft) {
      const at = q.fighters.find(f => !f.dead);
      let g = q.carrier?.warGroup && groups.includes(q.carrier.warGroup) ? q.carrier.warGroup : null;
      if (!g && groups.includes(q.warGroup)) g = q.warGroup;
      if (!g) {
        const from = q.carrier && !q.carrier.dead && q.carrier.isStation ? q.carrier : at;
        let bd = Infinity;
        for (const G of groups) {
          const d = d2(G.main, from);
          if (d < bd) {
            bd = d;
            g = G;
          }
        }
      }
      this.take(q, g);
      g.craft.push(q);
    }
    for (const g of groups) if (g.craft.length) this.craftOrders(g);
    // hand-launched hangars: launch what is missing when the ability is ready
    for (const u of w.units) {
      if (u.player !== p || u.dead || !u.garrison?.length || u.hyper) continue;
      const st = u.abilities?.find(a => a.def.kind === 'DEPLOY_SQUAD');
      if (!st || st.active || st.cooldown > 0) continue;
      if (u.garrison.some(g => g.live.length < g.want && g.remaining !== 0)) useAbility(w, u, 'DEPLOY_SQUAD', true);
    }
  }

  /**
   * A group's craft orders (decision 159). Fighters screen the main ship: enemy craft within BATTLE_AI.screen of it
   * are attacked, bombers before fighters; otherwise they hold a screen spot. Bombers strike the group's target: its
   * capital ships and stations first, then come back to the screen.
   *
   * The screen (decision 159 follow-up): the engine's guard order left squadrons trailing. A guard on a ship that is
   * on an attack order (as a group's main ship nearly always is) heads for a point it fixes when given and moves only
   * once the ship is Space_Guard_Range (750) from it, and the squadron then waits within 150 of that point; so it sits
   * about 500 behind, and one coming back from a fight flies to a point behind the ship. Instead each squadron gets a
   * spot of its own on an arc ahead of the main ship, led by the ship's speed, re-issued every pass: a guard on that
   * point, which the squadron flies at full speed and around which it still answers what comes at it.
   */
  craftOrders(g) {
    const m = g.main,
      at = g.at || m,
      k = this.k,
      c = g.choice || { kind: 'none' },
      kind = c.kind === 'push' ? c.was : c.kind,
      team = m.player.team,
      r2 = k.radius * k.radius;
    const lead = q => q.fighters.find(f => !f.dead) || q.fighters[0];
    // what the group fights, within its reach
    let marks = [];
    if (kind === 'engage' || kind === 'chase' || kind === 'intercept') marks = c.C.ships.filter(u => d2(u, at) <= r2);
    else if (kind === 'station' && d2(c.unit, at) <= r2) marks = [c.unit];
    else if (kind === 'assist') {
      const near = closestGroup(
        this.groupsOf.filter(C => C.team !== team),
        c.unit,
        k.radius
      );
      if (near) marks = near.C.ships.filter(u => d2(u, at) <= r2);
    }
    const foes = this.craftNow
      .filter(q => q.player.team !== team && lead(q).targetableUnit !== false && d2(lead(q), at) <= k.screen * k.screen)
      .sort((a, b) => bomber(b) - bomber(a) || d2(lead(a), at) - d2(lead(b), at) || a.id - b.id);
    const nearest = (from, set, rank = () => 0) => {
      let best = null,
        bd = Infinity,
        br = Infinity;
      for (const u of set) {
        const rk = rank(u),
          d = d2(u, from);
        if (rk < br || (rk === br && (d < bd || (d === bd && u.id < best.id)))) {
          best = u;
          bd = d;
          br = rk;
        }
      }
      return best;
    };
    const heavy = u => (u.isStation || BIG.has(u.sizeClass) ? 0 : u.sizeClass === 'FRIGATE' ? 1 : 2);
    const fighters = g.craft.filter(q => !bomber(q)),
      bombers = g.craft.filter(bomber);
    // the screen spots: fighters on an arc ahead, bombers on its forward flanks, each squadron its own spot
    const hd = at.heading ?? m.heading ?? 0,
      lead_s = Math.min(at.speed || 0, 400) * SCREEN_LEAD,
      reach = (m.radius || 0) + k.screen * SCREEN_OUT,
      spots = new Map();
    const arc = (list, from, step) =>
      list.forEach((q, i) => {
        const a = hd + from + (i - (list.length - 1) / 2) * step;
        spots.set(q, { x: at.x + Math.cos(hd) * lead_s + Math.cos(a) * reach, y: at.y + Math.sin(hd) * lead_s + Math.sin(a) * reach });
      });
    arc(fighters, 0, Math.min(0.45, 2.4 / Math.max(1, fighters.length)));
    const half = Math.ceil(bombers.length / 2);
    arc(bombers.slice(0, half), 0.9, 0.3);
    arc(bombers.slice(half), -0.9, 0.3);
    const screen = q => this.order(q, { kind: 'guard', ...spots.get(q) }, SCREEN_NEAR);
    // a squadron keeps the target it has while that is still worth it, so a pass's re-sort doesn't turn it around
    const held = q => {
      const T = q.order?.kind === 'attack' ? q.order.target : null;
      if (!T || T.dead || T.player?.team === team || T.targetableUnit === false) return null;
      if (T.isSquad) {
        const f = lead(T);
        return f && !f.dead && d2(f, at) <= (1.5 * k.screen) ** 2 ? T : null;
      }
      return d2(T, at) <= (1.25 * k.radius) ** 2 ? T : null;
    };
    // what the group fights within the screen radius: where bombers start their runs
    const s2 = k.screen * k.screen,
      strikes = marks.filter(u => d2(u, at) <= s2);
    fighters.forEach((q, i) => {
      const T = held(q),
        ship = marks.length && corvettes(q) ? nearest(lead(q), marks, u => 2 - heavy(u)) : null;
      if (T && (ship ? !T.isSquad : T.isSquad || !foes.length)) return;
      if (ship) this.order(q, { kind: 'attack', target: ship });
      else if (foes.length) this.order(q, { kind: 'attack', target: foes[i % foes.length] });
      else screen(q);
    });
    // bombers start a run only at what is within the screen radius of the main ship, so they go in under the group's
    // guns rather than alone across the map, and keep it while it stays within the group's reach
    for (const q of bombers) {
      // (a run it launched with, not one of ours, is kept only within the screen radius)
      let H = held(q);
      if (H && !H.isSquad && H !== q.warStrike && d2(H, at) > s2) H = null;
      // (one still catching up with the group holds the screen first)
      const withUs = d2(lead(q), at) <= s2 / 4;
      if (H && !H.isSquad && H !== q.warStrike && !withUs) H = null;
      if (H && !H.isSquad) q.warStrike = H;
      if (H && !H.isSquad && !g.strike) continue;
      // (auto command: the player's own target first, when it is a capital ship or a station)
      const S = g.strike && !g.strike.dead && d2(g.strike, at) <= (H === g.strike ? (1.25 * k.radius) ** 2 : s2) ? g.strike : null;
      if (S && H === S) continue;
      const T = !withUs ? null : S || (strikes.length ? nearest(lead(q), strikes, heavy) : null);
      q.warStrike = T;
      if (T) this.order(q, { kind: 'attack', target: T });
      else screen(q);
    }
    for (const q of g.craft) if (q.abilities?.length) warUseAbilities(this.w, q);
  }

  /**
   * Decision 160: auto command. A commander toggles it (commands.js 'warAuto', from the page or across to the battle
   * thread as their command); while it is on, their own ships but the one they fly, and the squadrons those launch,
   * fight as one group around the piloted ship. Off, every ship is handed back idle. Returns a command result.
   */
  setAuto(p, on) {
    if (!p?.human) return { why: 'Only a commander has auto command' };
    const A = this.auto.get(p);
    if (on) {
      if (A) A.manual.clear();
      else this.auto.set(p, { taken: new Set(), manual: new Set(), group: null });
      this.at = -Infinity; // the next step takes the fleet
      return { ok: true };
    }
    if (!A) return { ok: true };
    for (const e of A.taken) {
      this.release(e);
      if (!e.dead && !e.pilot && !e.direct) e.setOrder({ kind: 'idle', now: true });
    }
    this.auto.delete(p);
    return { ok: true };
  }

  autoOn(p) {
    return this.auto.has(p);
  }

  /** A manual order to these entities of the commander's hands each back until auto command is toggled again. */
  handBack(p, list) {
    const A = this.auto.get(p);
    if (!A) return;
    for (const x of list || []) {
      const e = x?.squad?.isSquad ? x.squad : x;
      if (!e || e.player !== p) continue;
      if (A.taken.delete(e)) this.release(e);
      A.manual.add(e);
    }
  }

  /** Back under auto command (Battlefront's Ctrl+G hands its fleet order's ships back). */
  rejoin(p, list) {
    const A = this.auto.get(p);
    if (A) for (const e of list || []) A.manual.delete(e);
  }

  /** The ship auto command forms on: the one the commander flies (Battlefront) or drives (RTS direct control), else
   * their best ship, which then leads like any group's main ship. */
  autoAnchor(p) {
    const w = this.w;
    for (const q of w.squads) if (q.player === p && !q.dead && (q.pilot || q.direct)) return q;
    let best = null;
    for (const u of w.units) {
      if (u.player !== p || u.dead || u.squad || !u.isMobile) continue;
      if (u.pilot || u.direct) return u;
      if (warship(u) && shown(u) && !this.auto.get(p).manual.has(u) && (!best || before(u, best) > 0)) best = u;
    }
    return best;
  }

  autoPass(p, A) {
    const w = this.w,
      k = this.k,
      anchor = this.autoAnchor(p);
    const piloted = !!anchor && !!(anchor.pilot || anchor.direct);
    const free = e => e !== anchor && !A.manual.has(e) && !e.direct;
    const ships = anchor ? this.runnable(p).filter(u => shown(u) && free(u)) : [];
    const craft = anchor
      ? this.craftNow.filter(
          q =>
            q.player === p &&
            free(q) &&
            !q.pilot &&
            !q.ovHeld &&
            !q.retreatFlight &&
            !q.suspended &&
            !q.wingLead?.pilot &&
            !w.retreatState?.list?.has(q)
        )
      : [];
    const keep = new Set([...(anchor && !piloted ? [anchor] : []), ...ships, ...craft]);
    for (const e of A.taken) if (!keep.has(e)) this.release(e);
    A.taken = keep;
    if (!anchor) return;
    const g = (A.group ||= { id: 0, main: anchor, members: [], anchor: null, fighting: false, auto: true });
    const lead = anchor.isSquad ? anchor.fighters.find(f => !f.dead) || anchor.fighters[0] : anchor;
    Object.assign(g, { main: anchor, at: lead, piloted, members: ships, craft });
    for (const e of keep) this.take(e, g);
    // engage what is near the player, else the player's own target, else stay with them
    const team = p.team,
      near = closestGroup(
        this.groupsOf.filter(C => C.team !== team),
        lead,
        k.radius
      );
    const T = this.autoTarget(p, anchor);
    let c;
    if (near) c = { kind: 'engage', ...near };
    else if (T?.isStation) c = { kind: 'station', unit: T };
    else if (T) c = { kind: 'engage', C: { team: T.player.team, ships: [T], pop: popOf(T.type) }, ship: T, d: Math.sqrt(d2(T, lead)) };
    else c = { kind: 'none' };
    g.choice = c;
    g.fighting = c.kind === 'engage';
    g.aim = T && !T.isSquad ? T : null;
    g.strike = T && !T.isSquad && (T.isStation || BIG.has(T.sizeClass)) ? T : null;
    this.orders(g, c);
    this.craftOrders(g);
  }

  /** The commander's current target: the piloted ship's (Battlefront, on the page) or the driven ship's (RTS). */
  autoTarget(p, anchor) {
    let T = (anchor.pilot && this.aimOf?.()) || anchor.direct?.target || null;
    if (T?.squad?.isSquad) T = T.squad;
    return T && !T.dead && T.player && T.player.id >= 0 && T.player.team !== p.team && T.targetableUnit !== false ? T : null;
  }

  /** RTS battles: call one waiting ship in as room frees up (Battlefront's ConquestFleet does it there). */
  reinforce(p) {
    const w = this.w;
    if (!p.aiPool?.length || !w.reinforceStep) return;
    const entry = p.aiPool.find(x => x?.type && !heldBack(w, p, x) && p.reinforcements?.includes(x.type) && w.reinforcementFits(p, x.type));
    if (!entry) return;
    if (!this.st.has(p)) this.st.set(p, { r: 0 });
    const at = p.spawn || (p.station && !p.station.dead ? p.station : null) || { x: 0, y: 0 };
    if (w.reinforceStep(p, [entry], at, this.st.get(p))) w.recountPop?.();
  }

  /** A team's strength: its warships, craft and stations at their health, and its reserve at reserveShare (141). */
  strength(team) {
    return this.strengthOf(team.players);
  }

  /** The strength of some players' forces: what decision 138 weighs, for a team or the allied AI's part of one. */
  strengthOf(players) {
    const w = this.w,
      of = new Set(players.filter(p => p.id >= 0));
    let n = 0;
    for (const u of w.units) {
      if (u.dead || !of.has(u.player) || u.isFighter || u.squad || !(u.isMobile || u.isStation || u.hasWeapons)) continue;
      const max = (u.maxHealth || 0) + (u.maxShield || 0);
      n += power(u.type) * (max > 0 ? Math.min(1, ((u.health || 0) + (u.shield || 0)) / max) : 1);
    }
    for (const q of w.squads || []) {
      if (q.dead || !of.has(q.player)) continue;
      const all = q.members?.length || q.fighters?.length || 1,
        live = (q.fighters || []).filter(f => !f.dead).length + (q.reserveMembers || 0);
      n += power(q.type) * Math.min(1, live / all);
    }
    for (const p of of) for (const t of p.reinforcements || []) n += power(t) * this.k.reserveShare;
    return n;
  }

  /**
   * A team's fleet population, its warships on the field and waiting: what "lost a third of its fleet" counts
   * against. Craft are left out: Battlefront splits squadrons into flights and refills them, which would move it.
   */
  teamPop(team) {
    return this.popOf(team.players);
  }

  popOf(players) {
    const of = new Set(players.filter(p => p.id >= 0));
    let n = 0;
    for (const u of this.w.units) if (of.has(u.player) && warship(u)) n += popOf(u.type);
    for (const p of of) for (const t of p.reinforcements || []) if (reserveShip(t)) n += popOf(t);
    return n;
  }

  /**
   * The battle AI plans (aiplans.js, Remake's Lua) retreat a computer side through requestByPlan at their own
   * judgment, which would undercut decision 138: in a war battle that call only passes for this AI's own request.
   * Story scripts (requestByScript) and the player's retreat are untouched.
   */
  gatePlans(R) {
    if (!R || R.warGated) return;
    const plan = R.requestByPlan.bind(R);
    R.requestByPlan = p => (this.asking ? plan(p) : 1);
    R.warGated = true;
  }

  /**
   * Decision 138: a computer side leaves when beaten badly. In a two-sided battle a side with no human player goes
   * through the engine's retreat, which ends the battle. In a battle of three or more sides, and for the allied AI's
   * part beside the player, it withdraws alone (decision 151): its ships jump out and the battle goes on.
   */
  retreatCheck(players) {
    const w = this.w,
      R = w.retreat;
    this.gatePlans(R);
    const teams = w.teams.filter(t => !t.mapSide && t.players.some(p => p.id >= 0));
    const info = new Map();
    for (const t of teams) {
      const T = this.teams.get(t) || { peak: 0, station: false };
      this.teams.set(t, T);
      const pop = this.teamPop(t);
      T.peak = Math.max(T.peak, pop);
      info.set(t, { strength: this.strength(t), lost: T.peak > 0 ? 1 - pop / T.peak : 0 });
    }
    for (const t of teams) {
      const ais = players.filter(p => p.team === t);
      if (!ais.length) {
        // (a side that has withdrawn, but for what could not jump)
        if (t.players.some(p => p.warWithdrawn) && !this.withdrawals.some(W => !W.done && W.player.team === t))
          this.stranded(t, teams, true);
        continue;
      }
      // (a hosted war's free seats are nobody's)
      const alone = this.multi || t.players.some(p => p.human && (!w.warControls || this.popOf([p]) > 0 || p.reinforcements.length > 0));
      // the part that would leave: the whole team, or the allied AI's players beside the player
      const key = ais.map(p => p.id).join(','),
        pop = this.popOf(ais),
        peak = Math.max(this.parts.get(key) || 0, pop);
      this.parts.set(key, peak);
      const own = alone ? { strength: this.strengthOf(ais), lost: peak > 0 ? 1 - pop / peak : 0 } : info.get(t);
      let enemies = 0;
      for (const o of teams) if (o !== t) enemies += info.get(o).strength;
      const beaten = shouldRetreat(own.strength, enemies, own.lost, this.k) || this.craftOnly(t, info.get(t).strength, enemies);
      if (this.stranded(t, teams, beaten) || !beaten) continue;
      if (alone) {
        if (!this.mayWithdraw(ais)) continue;
        this.withdraw(ais);
        this.retreats.push({
          time: w.time,
          kind: 'withdraw',
          players: ais.map(p => p.id),
          strength: own.strength,
          enemies,
          lost: own.lost
        });
        continue;
      }
      if (!R || R.active || R.flight || R.done) continue;
      const p = ais.find(q => R.canRetreat(q) === 0);
      if (!p) continue;
      this.releaseAll(p);
      this.asking = true;
      const code = R.requestByPlan(p);
      this.asking = false;
      if (code === 0) {
        this.retreats.push({ time: w.time, kind: 'retreat', player: p.id, strength: own.strength, enemies, lost: own.lost });
        return;
      }
    }
  }

  /**
   * Decision 333: whether a side has had nothing but fighters and bombers for a while, those that wait in its reserve too, against
   * a stronger one with warships. Its squadrons kept coming, and the battle for a world went on round after round.
   */
  craftOnly(t, strength, enemies) {
    const w = this.w,
      T = this.teams.get(t),
      mine = new Set(t.players.filter(p => p.id >= 0)),
      only =
        enemies > strength &&
        (w.squads || []).some(q => !q.dead && mine.has(q.player)) &&
        ![...mine].some(p => p.reinforcements?.some(reserveHull)) &&
        !(w.squads || []).some(q => !q.dead && mine.has(q.player) && (q.pilot || corvettes(q) || named(q))) &&
        !w.units.some(u => !u.dead && mine.has(u.player) && !u.isFighter && !u.squad && !u.isPad) &&
        w.units.some(u => u.player && u.player.id >= 0 && !mine.has(u.player) && warship(u));
    T.craft = only ? (T.craft ?? w.time) : null;
    return only && w.time - T.craft >= this.k.craftOnly;
  }

  /**
   * Decision 324: a badly beaten computer side (as in decision 138) whose last forces are fighters, with no station, no reserve and no way home (the pirates and other minor
   * sides may not retreat), gives up after a while: big ships hardly hit fighters, and the battle would never end.
   */
  stranded(t, teams, beaten) {
    const w = this.w,
      T = this.teams.get(t),
      mine = new Set(t.players.filter(p => p.id >= 0)),
      squads = (w.squads || []).filter(q => !q.dead && mine.has(q.player)),
      left =
        beaten &&
        squads.length &&
        !squads.some(q => q.pilot || corvettes(q) || named(q)) &&
        // (a hosted war's seats: only those whose own craft are here; and what waits for a part that withdrew stays away)
        ![...mine].some(
          p => (p.human && (!w.warControls || squads.some(q => q.player === p))) || (!p.warWithdrawn && p.reinforcements?.some(reserveHull))
        ) &&
        !w.units.some(u => !u.dead && mine.has(u.player) && !u.isFighter && !u.squad && !u.isPad) &&
        w.units.some(u => teams.includes(u.player?.team) && u.player.team !== t && warship(u));
    if (!left) {
      T.stranded = null;
      return false;
    }
    T.stranded ??= w.time;
    if (w.time - T.stranded < this.k.stranded) return false;
    // (squadrons still waiting stay away, as those of a side that withdrew do)
    for (const p of mine) if (!p.human) [p.warWithdrawn, p.aiPool] = [true, []];
    for (const q of squads) for (const f of [...q.fighters]) if (!f.dead) w.kill(f, null);
    this.retreats.push({ time: w.time, kind: 'gaveUp', players: [...mine].map(p => p.id) });
    return true;
  }

  /**
   * Whether a part may withdraw now: the engine's own rules for a retreat, the allowed time after the battle starts
   * (Space_Retreat_Allowed_Countdown_Seconds), no enemy gravity well, no ship of its that prevents retreat.
   */
  mayWithdraw(ais) {
    const w = this.w,
      R = w.retreat,
      after = db.constants.num('Space_Retreat_Allowed_Countdown_Seconds', 30);
    if (w.time - (R?.start ?? 0) < after) return false;
    if (ais.some(p => retreatDisabled(p.factionName))) return false;
    if ((w.interdictors || []).some(i => !ais.some(p => p.team === i.team))) return false;
    return !w.units.some(u => !u.dead && ais.includes(u.player) && hasRetreatPrevention(u.type));
  }

  /** What of a player can jump out (spacecampaign.js spaceRetreat's list): ships and craft with working engines. */
  leaving(p) {
    const w = this.w;
    return [...w.units, ...(w.squads || [])].filter(
      e =>
        e.player === p &&
        !e.dead &&
        !e.isStructure &&
        !e.isPad &&
        !e.isStation &&
        !e.underConstruction &&
        !e.hyper &&
        (e.type?.bool('Hyperspace') ||
          !!e.squad?.type?.bool('Hyperspace') ||
          !!e.fighters?.some(f => !f.dead && f.type?.bool('Hyperspace'))) &&
        !(
          e.hardpoints?.some(h => h.kind === 'HARD_POINT_ENGINE') &&
          e.hardpoints.filter(h => h.kind === 'HARD_POINT_ENGINE').every(h => !h.alive)
        )
    );
  }

  /**
   * Decision 151: a part withdraws alone, the engine's retreat for one side only. Its ships hold fire through the
   * faction's retreat countdown (still targets, as in the engine), then fly out and jump one after another, and
   * leave the battle as retreated (campaignbattle.js battleResult keeps them; the galaxy keeps them in their own war
   * fleets). Its waiting reserve stays out of the battle and survives; what can't jump (a station, a ship with its
   * engines gone) stays and fights on.
   */
  withdraw(ais) {
    const w = this.w,
      cx = ((w.min?.x ?? 0) + (w.max?.x ?? 0)) / 2,
      cy = ((w.min?.y ?? 0) + (w.max?.y ?? 0)) / 2;
    for (const p of ais) {
      this.releaseAll(p);
      p.warWithdrawn = true;
      p.aiPool = [];
      const list = this.leaving(p),
        f = db.faction(p.factionName);
      // out the way it came: straight back from its entry area's front (decision 325: that may be near the centre), else the engine's retreat direction
      let d = w.retreatDir || { x: -1, y: 0 };
      if (Number.isFinite(p.spawn?.heading)) d = { x: -Math.cos(p.spawn.heading), y: -Math.sin(p.spawn.heading) };
      else if (p.spawn) {
        const dx = p.spawn.x - cx,
          dy = p.spawn.y - cy,
          l = Math.hypot(dx, dy);
        if (l > 1) d = { x: dx / l, y: dy / l };
      }
      for (const e of list) {
        if (e.isSquad) {
          e.noAI = true;
          e.aiPlan = null;
          e.held = true;
          e.setOrder({ kind: 'idle', held: true, now: true });
        }
        for (const u of e.fighters || [e]) {
          u.holdFire = true;
          u.noAI = true;
          u.aiPlan = null;
          u.held = true;
          u.setOrder?.({ kind: 'idle', held: true, now: true });
        }
      }
      this.withdrawals.push({
        player: p,
        list,
        d,
        left: Math.round((f?.num('Space_Retreat_Countdown_Seconds', 10) ?? 10) * 30),
        frame: -1,
        released: 0,
        wait: 0,
        every: f?.num('Space_Retreat_Unit_Increment_Wait_Frames', 1) ?? 1,
        fast: f?.num('Space_Retreat_Flight_Move_Increment', 500) ?? 500
      });
    }
  }

  /** One sim tick of every withdrawal: the countdown, then the engine's flight out (retreat.js flightFrame). */
  stepWithdrawals() {
    const w = this.w,
      R = w.retreat;
    for (const W of this.withdrawals) {
      if (W.done) continue;
      W.list = W.list.filter(e => !e.dead);
      if (W.left > 0) {
        W.left -= retreatPace(w, W.player, W.list); // (officertactics.js)
        continue;
      }
      if (W.frame < 0) {
        // (with the craft their carriers launched in the meantime: left behind, they kept the battle going)
        W.list = [...new Set([...W.list, ...this.leaving(W.player)])];
        // the flight starts: the engine's attrition, then off the enemy's target lists
        const attrition = R ? R.attrition(W.player) - R.mitigation(W.player) : 0;
        if (attrition > 0)
          W.list = W.list.filter(e => {
            if (e.type?.bool?.('Is_Named_Hero') || simRandom() >= attrition) return true;
            if (e.isSquad || e.fighters) e.dead = true;
            else w.removeUnit(e);
            return false;
          });
        for (const e of W.list)
          for (const u of e.fighters || [e]) {
            u.retreatFlight = true;
            u.targetableUnit = false;
            u.holdFire = u.noAI = u.held = true;
            u.heading = Math.atan2(W.d.y, W.d.x);
          }
        W.frame = 0;
      }
      W.frame++;
      const move = (e, k) => {
        if (e.isSquad || e.fighters) return;
        e.x += W.d.x * k;
        e.y += W.d.y * k;
        e.syncObj?.();
      };
      if (W.frame < 30) for (const e of W.list) move(e, 8.125);
      else {
        W.list.forEach((e, i) => move(e, i <= W.released ? W.fast : 8.125));
        if (--W.wait <= 0) {
          W.released = Math.min(W.released + 1, W.list.length);
          W.wait = W.every;
        }
      }
      if (W.frame >= 150 && W.released >= W.list.length - 1) {
        for (const e of W.list) {
          e.retreated = true;
          if (e.isSquad || e.fighters) e.dead = true;
          else w.removeUnit(e);
        }
        W.list = [];
        W.done = true;
        w.recountPop?.();
      }
    }
  }
}

/** The war battle AI for a battle (main.js, spacebattleworker.js), or null outside a war battle. */
export const warBattleAI = (world, setup) => (isWarBattle(setup) ? (world.warBattleAI = new WarBattleAI(world, setup)) : null);
