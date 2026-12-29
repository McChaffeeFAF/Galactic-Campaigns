// Galactic War fork (GPL-3.0-or-later): the officer's whole fleet in a battle (docs/galactic-war/SKILLS.md, Adept Tactician).
//
// commanderbattle.js keeps the flagship's own fit and the aura; here are the skills on every ship of the officer's player, on the
// friendly AI's reserves as they arrive, and on how long a retreat takes. All of it runs in the sim, on the page's world in Space
// Battlefront and on the battle thread in an RTS battle, and draws no random number.
import { addStatus } from '../abilities.js';
import { MOD, CombatMods } from '../combatmods.js';
import { HYPER } from '../sim.js';
import { composeTurn } from './hardpoints.js';
import { battleOdds, kingTick } from './officerraids.js';
import { isCapital } from './skills.js';
import { officersOf } from './commanders.js';
import { orderly } from './herobattle.js';

/** PROVISIONAL: seconds, map units and angles the design left open. */
export const TACTICS = {
  opening: 60, // Battle Plan: the first minute after the flagship arrives
  ambush: 20, // seconds after arriving or jumping
  wave: 60, // Second wave's stronger shields
  near: 3000, // "nearby": which ships jump along, and which enemies are pinned down
  jump: 6000, // the furthest a Tactical Jump goes
  edge: 500, // and how near the map's edge
  front: Math.PI / 3, // a hit from further round than this is from the side or behind
  strike: 30, // Opening strike's seconds
  underdog: 1.5, // how many times as big the enemy is (Underdog)
  cripple: 5, // seconds a crippling hit slows its target
  behind: 1500 // where the reserve arrives by the flagship (Grand Tactician)
};
const FLEET_KIND = 'GW_FLEET',
  BREAK_KIND = 'GW_BREAK',
  CRIPPLE_KIND = 'GW_CRIPPLE',
  WAVE_KEY = 7002,
  WAVE = 'gw:wave';

const LIGHT = new Set(['FRIGATE', 'CORVETTE']);
const near = (a, b, r = TACTICS.near) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2 <= r * r;

/** Each half second, from commanderbattle.js warCommanderTick. */
export function fleetTick(w, wc) {
  const sk = wc.skills || {},
    ship = wc.ship;
  if (ship && !ship.hyper) wc.startAt ??= w.time;
  if (sk.outTough || sk.underdog) {
    const team = w.players.find(p => p.id === wc.pid)?.team;
    wc.odds = team ? battleOdds(w, team) : 1;
  }
  kingTick(w, wc, landing);
  const leaving = w.retreatState?.player?.id === wc.pid;
  for (const u of w.units) {
    if (u.dead || u.player?.id !== wc.pid || !u.isMobile) continue;
    if (u.hyper) {
      u.warJumping = true;
      continue;
    }
    if (u.warJumping) {
      u.warJumping = false;
      u.warFresh = w.time; // (Ambush)
    }
    if (sk.helm && !u.warHelm) {
      u.warHelm = true;
      addStatus(w, u, { kind: FLEET_KIND, source: null, dur: Infinity, speed: 1 + sk.helm });
      u.warCmdTurn = ((u === ship && wc.fx?.turn) || 1) * (1 + sk.helm);
      composeTurn(u);
    }
    if (sk.breakTough && leaving) addStatus(w, u, { kind: BREAK_KIND, source: null, dur: 1, damageTaken: 1 - sk.breakTough });
  }
  if (wc.wave?.length)
    wc.wave = wc.wave.filter(([u, until]) => {
      if (u.dead) return false;
      if (w.time < until) return true;
      if (u.cmods?.remove(MOD.SHIELD, WAVE_KEY, WAVE)) u.applyBonuses();
      u.shield = Math.min(u.shield, u.maxShield);
      return false;
    });
}

/** The factor on one hit from the skills of the whole fleet: its own hits, and those it takes. */
export function fleetHitFactor(w, wc, target, attacker, part = null) {
  const sk = wc.skills;
  if (!sk) return 1;
  let k = 1;
  if (attacker.player?.id === wc.pid && target.player?.id !== wc.pid) {
    let add = 0;
    if (sk.opening && wc.startAt !== undefined && w.time - wc.startAt < TACTICS.opening) add += sk.opening;
    if (sk.ambush && attacker.warFresh !== undefined && w.time - attacker.warFresh < TACTICS.ambush) add += sk.ambush;
    if (sk.flank && target.isMobile && !target.isFighter && target.heading !== undefined) {
      const a = Math.atan2(attacker.y - target.y, attacker.x - target.x) - target.heading;
      if (Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) > TACTICS.front) add += sk.flank;
    }
    if (sk.underdog && wc.odds >= TACTICS.underdog) add += sk.underdog;
    if (sk.wolf && LIGHT.has(attacker.sizeClass)) add += sk.wolf;
    if (sk.strike && attacker === wc.ship && wc.startAt !== undefined && w.time - wc.startAt < TACTICS.strike) add += sk.strike;
    k *= 1 + add;
    if (sk.cripple && attacker === wc.ship && part?.kind === 'HARD_POINT_ENGINE' && target.isMobile)
      addStatus(w, target, { kind: CRIPPLE_KIND, source: null, dur: TACTICS.cripple, speed: 1 - sk.cripple });
  }
  if (target.player?.id === wc.pid) {
    let less = sk.evasive && isCapital(attacker) ? sk.evasive : 0;
    if (wc.odds > 1) less += sk.outTough || 0;
    if (wc.odds >= TACTICS.underdog) less += sk.underdog || 0;
    k *= 1 - less;
  }
  return k;
}

/** How fast a side's retreat countdown runs (retreat.js, battleai.js): Clean break, and Pin them down while the flagship is near. */
export function retreatPace(w, player, list) {
  let own = 1,
    pin = 0; // (of several officers near, the best)
  for (const wc of (player && officersOf(w)) || []) {
    const sk = wc.skills,
      s = wc.ship;
    if (!sk) continue;
    if (player.id === wc.pid) own = 1 + sk.breakaway;
    else if (sk.pin > pin && s && !s.dead && !s.hyper && player.team !== s.player.team)
      if ((list || []).some(e => !e.dead && near(e.isSquad ? e.fighters?.[0] || e : e, s))) pin = sk.pin;
  }
  return (own / (1 + pin)) * orderly(w, player); // (Gilad Pellaeon, herobattle.js)
}

const isAlly = (wc, w, p) => p.id !== wc.pid && p.id >= 0 && w.players.find(q => q.id === wc.pid)?.team === p.team;

/** A ship came in from a player's reserve (sim.js reinforceStep): Quick muster and Second wave, for the friendly AI's. */
export function reserveArrived(w, p, e) {
  // (of several officers on that side, the best of each)
  const allies = e ? officersOf(w).filter(wc => wc.skills && isAlly(wc, w, p)) : [],
    best = k => allies.reduce((a, wc) => ((wc.skills[k] || 0) > (a?.skills[k] || 0) ? wc : a), null),
    sk = { muster: best('muster')?.skills.muster || 0, wave: best('wave')?.skills.wave || 0 },
    wc = best('wave');
  if (!sk.muster && !sk.wave) return;
  const all = e.isSquad ? e.fighters : [e];
  if (sk.muster && e.hyper) {
    for (const u of all) if (u.hyper) u.hyper.quick = 1 + sk.muster;
    if (e.isSquad) e.hyper /= 1 + sk.muster;
  }
  if (sk.wave)
    for (const u of all) {
      if (!(u.maxShield > 0)) continue;
      (u.cmods ||= new CombatMods()).set(MOD.SHIELD, WAVE_KEY, WAVE, sk.wave);
      u.applyBonuses();
      u.shield = u.maxShield;
      (wc.wave ||= []).push([u, w.time + HYPER.frames / 30 + TACTICS.wave]);
    }
}

/** Grand Tactician: the friendly AI's reserve arrives behind the flagship, or in its own area when there is no room; else null. */
export function reserveSpot(w, p, st) {
  const wc = officersOf(w).find(o => o.skills?.anywhere && o.ship && !o.ship.dead && !o.ship.hyper && isAlly(o, w, p)),
    s = wc?.ship;
  if (!s || st.r > TACTICS.near) return null;
  return { x: s.x - Math.cos(s.heading) * TACTICS.behind, y: s.y - Math.sin(s.heading) * TACTICS.behind };
}

const enginesOut = u => !!u.hardpoints?.some(h => h.kind === 'HARD_POINT_ENGINE') && u.engineAlive?.() === false;

/** A clear place at or around a point for a ship, or null. (Sight doesn't matter: the officer picks the spot.) */
function landing(w, u, x, y, heading) {
  const free = (qx, qy) => {
    const why = w.cantReinforce(u.player, qx, qy, 0, u.type, heading);
    return !why || /line of sight/.test(why);
  };
  for (let r = 0; r <= 1800; r += 300)
    for (let i = 0; i < (r ? 12 : 1); i++) {
      const a = heading + (i * Math.PI) / 6,
        qx = x + Math.cos(a) * r,
        qy = y + Math.sin(a) * r;
      if (free(qx, qy)) return { x: qx, y: qy };
    }
  return null;
}

/**
 * Tactical Jump: the flagship and the officer's ships near it jump toward (x, y), or straight ahead without a point. A ship with no
 * clear place there, or no engines, stays. Returns why it can't be done, or null.
 */
export function tacticalJump(w, wc, a, x, y) {
  const s = wc.ship;
  if (enginesOut(s)) return 'Your engines are out';
  if (w.interdictors?.some(i => i.team !== s.player.team)) return 'An enemy gravity well blocks hyperspace';
  let dx = Number.isFinite(x) ? x - s.x : Math.cos(s.heading) * TACTICS.jump,
    dy = Number.isFinite(y) ? y - s.y : Math.sin(s.heading) * TACTICS.jump;
  const d = Math.hypot(dx, dy) || 1,
    k = Math.min(1, TACTICS.jump / d),
    th = Math.atan2(dy, dx),
    keep = (v, lo, hi) => Math.min(hi - TACTICS.edge, Math.max(lo + TACTICS.edge, v)),
    to = { x: keep(s.x + dx * k, w.min.x, w.max.x), y: keep(s.y + dy * k, w.min.y, w.max.y) };
  dx = to.x - s.x;
  dy = to.y - s.y;
  const turn = s.pilot ? s.heading : th,
    spot = landing(w, s, to.x, to.y, turn);
  if (!spot) return 'There is no clear space to jump to';
  const mine = u => u.player?.id === wc.pid && !u.dead && !u.hyper && u !== s,
    ships = w.units.filter(u => mine(u) && u.isMobile && !u.isStation && !u.squad && near(u, s) && !enginesOut(u)),
    squads = (w.squads || []).filter(q => mine(q) && q.fighters?.some(f => !f.dead && near(f, s)));
  const jump = (u, at, heading) => {
    u.heading = heading;
    // (from the engine's arrival frame on: it streaks in from behind the spot, sim.js updateHyper)
    u.hyper = { f: HYPER.show, tx: at.x, ty: at.y, h: heading, shown: false, resumes: false };
    if (!u.pilot) u.setOrder?.({ kind: 'idle' });
    if (a.jumpShield && u.maxShield > 0 && !(u.shieldDownTimer > 0))
      u.shield = Math.min(u.maxShield, u.shield + u.maxShield * a.jumpShield);
    u.warJumping = true;
  };
  const from = { x: s.x, y: s.y };
  jump(s, spot, turn);
  for (const u of ships) {
    const at = landing(w, u, spot.x + u.x - from.x, spot.y + u.y - from.y, th);
    if (at) jump(u, at, u.pilot ? u.heading : th);
  }
  for (const q of squads) {
    for (const f of q.fighters) if (!f.dead) jump(f, { x: spot.x + f.x - from.x, y: spot.y + f.y - from.y }, th);
    q.hyper = (HYPER.frames - HYPER.show) / 30;
  }
  return null;
}
