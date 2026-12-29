// Galactic War fork (GPL-3.0-or-later): the commander's hero, modules and aura in a war space battle (DESIGN.md §4.3.1,
// decisions 130, 144 to 147 and 203 to 222).
//
// Everything rides the battle set-up as data: warBattleControl (battlecontrol.js) puts campaign.warCommander =
// { gid, type, name, fx, skills, fighter } on it, built from g.warSandbox.commander (commanderkit.js). The page places
// the battle (placeCampaignBattle) and the battle thread restores it from a snapshot (spacecampaignworker.js); both
// call applyWarCommander, so the sim on either side derives the same effects from the same data:
//   - the flagship entity (found by its roster gid, or by type when it comes in from the reserve) is the hero
//     (e.warHero) and takes its fitted modules once: combat mods (defence, damage, range, sight), a shield recharge
//     status, a turn factor and a fire spread factor (e.warAim, read by World.launch);
//   - the hangar expansion's squadron is spawned once, at placement (the snapshot carries it to the battle thread);
//   - the aura (Brilliant Leadership) is re-derived every half second from positions: a short status on every friendly ship
//     within the radius of the flagship, AI ships included and the flagship not, which lapses by itself;
//   - the officer's skills (skills.js): the always-on ones join the fit, the conditional ones go through warHitFactor, and
//     the active abilities ({ c: 'warSkill', slot }, commands.js) are timed statuses whose waits are kept in wc.actives;
//   - point defence, ion cannons and the damage count go through warHitFactor, called as damage is applied.
// In a hosted war's battle there is an officer for every commander who fights in it (campaign.warCommanders, battleseats.js): the
// world keeps them in w.warOfficers, and w.warCommander is only the first, so that the sim knows there is one.
// Nothing here draws a random number or reads the page.
import { db } from '../../gamedata.js';
import { CombatMods, MOD } from '../combatmods.js';
import { addStatus } from '../abilities.js';
import { commanderFace } from './avatar.js';
import { rankOf, AURA_RADIUS, refitEffects } from './commanderkit.js';
import { officersOf } from './commanders.js';
import { composeTurn } from './hardpoints.js';
import { fleetTick, fleetHitFactor, tacticalJump } from './officertactics.js';
import { kingForces } from './officerraids.js';
import { skillEffects, skillHitFactor, skillGuardFactor, isCapital } from './skills.js';

const FIT = 'gw:fit',
  FIT_KEY = 7001,
  AURA_KIND = 'GW_AURA',
  FIT_KIND = 'GW_FIT',
  SKILL_KIND = 'GW_SKILL_',
  AURA_STEP = 0.5,
  LED = ['auraTough', 'auraDamage', 'auraSpeed', 'auraRegen', 'auraRate', 'auraWing', 'auraLast', 'auraFocus'];
/** PROVISIONAL (Experienced Engineer): how far "nearby" reaches, Damage Control's hull share a second and its limits, a rebuilt part's health, the hull a killing blow leaves. */
const NEAR = 3000,
  FIELD = { after: 10, rate: 0.01, upTo: 0.5 },
  REBUILT = 0.5,
  SAVED = 0.1;
const MISSILE = /MISSILE|TORPEDO|ROCKET|CONCUSSION/i;

/** The commander's flagship among a side's roster entries: the battle data for it, or null. */
export function commanderBattleData(c, units, fighter = null) {
  const r = units.find(u => Number.isInteger(u.nid) && u.nid === c.state.flagshipNid);
  if (!r) return null;
  const skills = skillEffects(c.state),
    refits = refitEffects(c.state);
  return {
    gid: r.gid,
    type: String(r.type?.name || r.type),
    name: c.name,
    ...(c.state.description ? { description: c.state.description } : {}), // decision 152: the commander's own text
    faction: c.faction,
    avatar: c.state.avatar || null, // a reference only: the page shows the portrait (avatar.js)
    rank: rankOf(c.state), // display only: the hover box shows the title (commanderhover.js, decision 168)
    fx: c.effects(),
    skills,
    ...(skills.king ? { king: kingForces(c.faction, c.player?.()?.tech || 1, c.population?.() || 0, c.buildableNow?.bind(c)) } : {}),
    ...(refits ? { refits } : {}), // decision 331
    ...(fighter ? { fighter } : {})
  };
}

/**
 * Sets the commander up on a world from the battle's campaign data. `placing` is true on the page, where the battle is
 * placed (the hangar squadron is spawned there once); the battle thread passes false after restoring the snapshot.
 */
export function applyWarCommander(w, cb, book, placing = false) {
  w.warStudy = cb?.warStudy || null; // what Mar Tuuk knows of the enemy (study.js)
  w.warReaped = cb?.warReaped || null; // what a Dark Reaper took on the map (reaper.js)
  if (cb?.warControls) {
    w.warOfficers = [];
    w.warCommander = null;
    for (const { pid, ...kit } of cb.warCommanders || []) officerJoins(w, kit, pid, book, placing);
    return w.warCommander;
  }
  const data = cb?.warCommander,
    pid = cb?.warControl?.seats?.commander ?? data?.seat;
  if (!data || pid === undefined) return (w.warCommander = null);
  return (w.warCommander = officer(w, data, pid, book, placing));
}

/** A commander's officer comes into a hosted war's battle: with the fleet placed, or (no `placing`) with one that is on its way in. */
export function officerJoins(w, kit, pid, book = null, placing = false) {
  officerLeaves(w, kit.id);
  const wc = officer(w, kit, pid, book, placing);
  if (!placing) wc.wing = true; // the hangar squadron comes with the flagship
  w.warOfficers.push(wc);
  w.warCommander = w.warOfficers[0];
  return wc;
}
/** And goes: what they take from the battle, or null when they had no officer in it. */
export function officerLeaves(w, id, won = false) {
  const wc = w.warOfficers?.find(o => o.id === id);
  if (!wc) return null;
  for (const u of wc.led || []) if (u.warLed === wc) u.warLed = null;
  w.warOfficers = w.warOfficers.filter(o => o !== wc);
  w.warCommander = w.warOfficers[0] || null;
  return officerTakes(wc, won);
}

function officer(w, data, pid, book, placing) {
  const wc = { ...data, pid, ship: null, gone: false, dealt: 0, bucket: -1 };
  wc.reach = Math.round(AURA_RADIUS * (data.fx?.relay || 1) * (1 + (data.skills?.reach || 0)));
  // the active skills, ready when the battle begins; times are the world's
  wc.actives = (data.skills?.actives || []).map(a => ({ ...a, until: 0, ready: 0 }));
  const e = book?.entity?.get(data.gid);
  if (e && !e.dead) takeShip(w, wc, e);
  else if (e?.dead) wc.gone = true;
  // a battle that was saved: its skills go on from where they were
  const was = book?.officer;
  if (was) {
    wc.actives.forEach((a, i) => Object.assign(a, was.actives[i]));
    Object.assign(wc, { saved: was.saved, dealt: was.dealt, prize: was.prize, gone: wc.gone || (was.gone && !wc.ship) });
  }
  if (was?.wing && !wc.ship) wc.wing = true; // the squadron still waits with her
  // (decision 394: a flagship that waits for its scout brings the squadron with it)
  if (placing && !wc.ship && w.players.find(q => q.id === pid)?.warHold) wc.wing = true;
  else if (placing) hangarWing(w, wc);
  return wc;
}

/** The hangar expansion's squadron, once. */
function hangarWing(w, wc) {
  if (wc.fighter && wc.fx?.hangar) {
    const t = db.type(wc.fighter),
      p = w.players.find(q => q.id === wc.pid),
      at = wc.ship || w.units.find(u => u.player === p && !u.dead && !u.squad) || null,
      sp = p?.team?.spawnPoints?.[0];
    const x = at ? at.x + 150 : sp?.x,
      y = at ? at.y + 150 : sp?.y;
    if (t && p && Number.isFinite(x) && Number.isFinite(y)) {
      const q = w.spawn(t, p, x, y, at?.heading || 0);
      if (q && at?.hyper && !q.hyper) w.startHyperspace?.(q);
    }
  }
}

function takeShip(w, wc, e) {
  wc.ship = e;
  e.warHero = true;
  if (wc.name) e.unitName = wc.name;
  if (wc.description) e.unitDescription = wc.description; // decision 152
  const fx = wc.fx || {},
    sk = wc.skills || {},
    m = (e.cmods ||= new CombatMods());
  let hit = false;
  for (const [t, v] of [
    [MOD.DEFENSE, (fx.defense || 0) + (sk.tough || 0)],
    [MOD.SHIELD, sk.shield],
    // (summed with the modules': two values under one key would take the higher)
    [MOD.DAMAGE, (fx.damage || 0) + (sk.damage || 0)],
    [MOD.RANGE, (fx.range || 0) + (sk.range || 0)],
    [MOD.SIGHT, fx.sight]
  ])
    if (v) hit = m.set(t, FIT_KEY, FIT, v) || hit;
  if (hit) e.applyBonuses();
  if (e.shield > e.maxShield) e.shield = e.maxShield; // (the battle thread's ship came with the stronger shield filled)
  const speed = (fx.speed || 1) * (1 + (sk.speed || 0)),
    shieldRegen = (fx.shieldRegen || 1) * (1 + (sk.regen || 0)),
    weaponDelay = 1 / (1 + (sk.rate || 0)); // a status, as the guns the player aims don't read the fire rate mod
  if (speed !== 1 || shieldRegen !== 1 || weaponDelay !== 1)
    addStatus(w, e, { kind: FIT_KIND, source: null, dur: Infinity, speed, shieldRegen, weaponDelay });
  e.warCmdTurn = fx.turn || 1;
  composeTurn(e); // with the hardpoint rework's factor (war/hardpoints.js)
  e.warAim = (fx.aim || 1) === 1 ? undefined : fx.aim;
}

/** Called each step from World.updateEnd: finds a flagship coming in from the reserve, and refreshes the aura. */
export function warCommanderTick(w) {
  for (const wc of officersOf(w)) officerTick(w, wc);
}
function officerTick(w, wc) {
  if (!wc.ship && !wc.gone) {
    const e = w.units.find(u => !u.dead && !u.squad && u.player?.id === wc.pid && u.type?.name === wc.type && !u.warScout);
    if (e) takeShip(w, wc, e);
    if (e && wc.wing) {
      wc.wing = false;
      hangarWing(w, wc);
    }
  }
  if (wc.ship?.dead) {
    wc.ship = null;
    wc.gone = true;
  }
  const bucket = Math.floor(w.time / AURA_STEP);
  if (bucket === wc.bucket) return;
  wc.bucket = bucket;
  if (wc.ship) repairs(w, wc);
  aura(w, wc);
  fleetTick(w, wc);
  if (wc.skills?.hangar)
    for (const u of w.units) if (u.player?.id === wc.pid && u.garrison?.length) u.spawnDelay = hangarDelay(u) / (1 + wc.skills.hangar);
}

const hangarDelay = u => u.type.num('Spawned_Squadron_Delay_Seconds', 5);

/** Resupply (Logistics Specialist): the fleet's lost squadrons launch now, on top of the hangars' own reserves; abilities and shields recover. */
function resupply(w, wc, a) {
  for (const u of w.units.filter(q => q.player?.id === wc.pid && !q.dead && !q.hyper)) {
    for (const st of u.abilities || []) if (st.cooldown > 0) st.cooldown *= 1 - a.refresh;
    if (a.fleetShield) mendShield(u, a.fleetShield);
    let gone = 0;
    for (const g of u.garrison || []) {
      const n = Math.max(0, g.want - g.live.filter(q => !q.dead).length);
      if (n && g.remaining >= 0) g.remaining += n;
      gone += n;
    }
    // (the fighter limit can hold some back; the hangar launches those as places open)
    while (gone-- > 0 && w.deploySquad(u));
  }
}

/**
 * Brilliant Leadership, each half second: a short status on every friendly ship near the flagship, AI ships included and the
 * flagship never, which lapses by itself; and Rally's, while it runs. Two officers' auras don't add up: a ship has the stronger one's.
 */
function aura(w, wc) {
  const s = wc.ship,
    sk = wc.skills || {},
    rally = wc.actives.find(a => a.rally && a.until > w.time)?.rally;
  for (const u of wc.led || []) if (u.warLed === wc) u.warLed = null;
  wc.led = [];
  if (!s || s.hyper) return;
  wc.leads = LED.reduce((n, k) => n + (sk[k] || 0), 0);
  if (LED.some(k => sk[k] > 0))
    for (const u of nearby(w, s, wc.reach)) {
      if (u.warLed && u.warLed !== wc && u.warLed.leads >= wc.leads) continue;
      u.warLed = wc; // (warHitFactor: Press the attack)
      wc.led.push(u);
      addStatus(w, u, {
        kind: AURA_KIND,
        source: null,
        dur: AURA_STEP * 2,
        damageDealt: 1 + sk.auraDamage + (u.isFighter ? sk.auraWing : 0),
        damageTaken: 1 - sk.auraTough - (u.healthFrac < 0.5 ? sk.auraLast : 0),
        shieldRegen: 1 + sk.auraRegen,
        speed: 1 + sk.auraSpeed,
        weaponDelay: 1 / (1 + sk.auraRate)
      });
    }
  if (rally)
    for (const u of nearby(w, s, rally.all ? Infinity : wc.reach))
      addStatus(w, u, {
        kind: SKILL_KIND + 'rally',
        source: null,
        dur: AURA_STEP * 2,
        damageTaken: 1 - rally.tough,
        weaponDelay: 1 / (1 + rally.rate)
      });
}

/** The ship the officer is on: the pilot's target in Battlefront, else what the flagship attacks. */
const focusOf = (w, s) => (!w.warOfficers && w.warBattleAI?.aimOf?.()) || s.direct?.target || s.target || null;

/** Restores shares of a ship's hull and parts, up to `upTo`. The parts go with the hull: the engine holds a hull near its parts' health. */
export function mendHull(u, share, upTo = 1) {
  const raise = o => {
    if (o.maxHealth > 0 && o.health > 0 && o.health < o.maxHealth * upTo)
      o.health = Math.min(o.maxHealth * upTo, o.health + o.maxHealth * share);
  };
  raise(u);
  for (const h of u.hardpoints || []) if (h.destroyable && h.alive && !h.crippled) raise(h);
}

const mendShield = (u, share) => {
  if (u.maxShield > 0 && !(u.shieldDownTimer > 0)) u.shield = Math.min(u.maxShield, u.shield + u.maxShield * share);
};

/** Friendly ships near the flagship, AI ships included, without it. */
const nearby = (w, s, r = NEAR) =>
  w.units.filter(
    u =>
      u !== s &&
      !u.dead &&
      !u.hyper &&
      u.isMobile &&
      !u.isStation &&
      u.player?.team === s.player.team &&
      (u.x - s.x) ** 2 + (u.y - s.y) ** 2 <= r * r
  );

/** Experienced Engineer, each half second: Damage Control Teams out of combat, and Emergency Repairs while it runs. */
function repairs(w, wc) {
  const s = wc.ship,
    since = w.time - (wc.mendAt ?? w.time);
  wc.mendAt = w.time;
  if (s.hyper || !(since > 0)) return;
  if (wc.skills?.fieldRepair && w.time - (s.lastHitTime ?? -99) >= FIELD.after) mendHull(s, FIELD.rate * since, FIELD.upTo);
  for (const a of wc.actives) {
    if (!(a.hull || a.shield)) continue;
    const t = Math.min(since, a.until - (w.time - since)) / a.dur; // the part of it that ran since the last step
    if (!(t > 0)) continue;
    mendHull(s, a.hull * t);
    mendShield(s, a.shield * t);
    if (a.near)
      for (const u of nearby(w, s)) {
        mendHull(u, a.hull * a.near * t);
        mendShield(u, a.shield * a.near * t);
      }
  }
}

/** Brings one crippled part back: a shield generator first, then an engine, then a weapon. */
function rebuildPart(u) {
  const order = ['HARD_POINT_SHIELD_GENERATOR', 'HARD_POINT_ENGINE'],
    rank = h => order.indexOf(h.kind) + 1 || (h.isWeapon ? 3 : 4),
    part = (u.hardpoints || []).filter(h => h.crippled).sort((a, b) => rank(a) - rank(b))[0];
  if (part) part.health = part.maxHealth * REBUILT;
  return part || null;
}

/** Chief Engineer, called from World.kill: once per battle an enemy's killing blow leaves the flagship alive. */
export function officerSaved(w, u, attacker) {
  const wc = officersOf(w).find(o => o.ship === u),
    by = attacker?.player || attacker;
  if (!wc?.skills?.survive || wc.saved || u !== wc.ship || !by?.team || by.team === u.player.team) return false;
  wc.saved = true;
  u.health = u.maxHealth * SAVED;
  if (w.viewer === u.player) w.fx.floatText?.(u.x, u.y, u.z + (u.height || 0), 'Saved by the engineers');
  return true;
}

/**
 * A damage factor for a hit (World.applyDamage): the flagship's point defence and ion cannons. Also counts the damage
 * the commander's ships deal, for experience. `attacker` is the ship that fired (a hit's `from`), or the player when the
 * engine doesn't know the ship. `part` is the ship part it is aimed at, if any.
 */
export function warHitFactor(w, target, attacker, proj, amount, part = null) {
  const all = officersOf(w);
  if (!all.length || !attacker) return 1;
  let k = 1;
  for (const wc of all) k *= officerHitFactor(w, wc, target, attacker, proj, part);
  const by = attacker.player || attacker;
  if (target.player && target.player.team !== by?.team && target.player.id >= 0)
    for (const wc of all) if (by?.id === wc.pid) wc.dealt += amount * k;
  return k;
}
function officerHitFactor(w, wc, target, attacker, proj, part) {
  wc.lastHit = { target, attacker }; // (officerKill: the hit that destroys a ship is the last one seen)
  let k = 1;
  const fx = wc.fx || {};
  if (target === wc.ship) {
    const small = !!(attacker.isFighter || attacker.squad || (proj && MISSILE.test(proj.name || '')));
    if (small) k *= fx.pd || 1;
    k *= skillGuardFactor(wc.skills, target, { by: attacker, small, part: !!part?.destroyable });
  }
  if (attacker === wc.ship && fx.ion && target.shield > 0) k *= 1 + fx.ion;
  if (attacker === wc.ship && target !== wc.ship) k *= skillHitFactor(wc.skills, wc.ship, target);
  k *= fleetHitFactor(w, wc, target, attacker, part);
  if (wc.refits) {
    // the whole fleet's refits (decision 331)
    if ((attacker.player || attacker).id === wc.pid) k *= 1 + wc.refits.guns;
    if (target.player?.id === wc.pid) k *= 1 - (target.shield > 0 ? wc.refits.shields : wc.refits.armour);
  }
  if (attacker.warLed === wc && wc.skills?.auraFocus && wc.ship) {
    const T = focusOf(w, wc.ship);
    if (T && (T === target || T === target.squad)) k *= 1 + wc.skills.auraFocus;
  }
  return k;
}

/** The officer uses an active skill (commands.js 'warSkill'): { ok } or { why }. */
export function useOfficerSkill(w, player, slot, at = {}) {
  const wc = officersOf(w).find(o => o.pid === player?.id),
    a = wc?.actives?.[slot];
  if (!a) return { why: 'No such ability. What you learn during a battle counts from your next one.' };
  if (!wc.ship || wc.ship.dead) return { why: 'Your flagship is not in the battle' };
  if (wc.ship.hyper) return { why: 'Your flagship is still in hyperspace' };
  if (w.time < a.ready) return { why: `${a.name} is ready in ${Math.ceil(a.ready - w.time)} seconds` };
  const why = a.jump ? tacticalJump(w, wc, a, at.x, at.y) : null;
  if (why) return { why };
  a.until = w.time + a.dur;
  a.ready = w.time + a.every;
  if (a.shield) wc.ship.shieldDownTimer = 0; // Emergency Repairs brings shields that went down back up
  if (a.parts) rebuildPart(wc.ship);
  if (a.rally) aura(w, wc);
  if (a.refresh) resupply(w, wc, a);
  if (a.rate || a.speed)
    addStatus(w, wc.ship, {
      kind: SKILL_KIND + a.id,
      source: null,
      dur: a.dur,
      weaponDelay: 1 / (1 + (a.rate || 0)),
      speed: 1 + (a.speed || 0)
    });
  return { ok: true };
}

/** Called from World.kill: a capital ship the flagship destroys takes away part of an active's remaining wait (Master Gunner). */
export function officerKill(w, u) {
  for (const wc of officersOf(w)) killFor(w, wc, u);
}
function killFor(w, wc, u) {
  const by = wc?.lastHit?.target === u ? wc.lastHit.attacker : null,
    who = by?.player || by;
  // (Prize money: any ship of the officer's fleet)
  if (wc?.skills?.prize && who?.id === wc.pid && isCapital(u) && u.player?.team !== who.team && u.player?.id >= 0)
    wc.prize = (wc.prize || 0) + u.type.num('Build_Cost_Credits', 0) * wc.skills.prize;
  if (!wc?.ship || wc.lastHit?.target !== u || wc.lastHit.attacker !== wc.ship || !isCapital(u) || u.player?.team === wc.ship.player?.team)
    return;
  for (const a of wc.actives || []) if (a.refund && a.ready > w.time) a.ready -= (a.ready - w.time) * a.refund;
}

/** What a save of the battle keeps of the commander (savegame.js); times are the world's, which it keeps too. */
export function officerState(w) {
  const wc = w?.warCommander;
  if (!wc) return undefined;
  const { saved = false, dealt = 0, prize = 0, gone, wing } = wc;
  return {
    actives: (wc.actives || []).map(({ until, ready }) => ({ until, ready })),
    saved,
    dealt,
    prize,
    gone,
    ...(wing ? { wing } : {})
  };
}

/** The active skills' state for the page of a battle run on the battle thread (skillbar.js). */
export const officerSkillRows = w => (w.warCommander?.actives || []).map((a, i) => [i, a.until, a.ready, !!w.warCommander.gone]);
/** And what a save made on that page needs besides (officerState): damage in steps, so that it isn't sent all the time. */
export const officerTally = w => {
  const wc = w.warCommander;
  return wc ? { saved: !!wc.saved, dealt: Math.floor((wc.dealt || 0) / 5000) * 5000, prize: wc.prize || 0 } : null;
};

/** The commander's part of the battle result: damage dealt, whether their side won and the flagship survived. */
export function warCommanderResult(w, cb, winnerTeam) {
  const wc = w?.warCommander;
  if (!wc || w.warOfficers) return {}; // (a hosted war's: each their own, war/battleseating.mjs)
  return { warCommander: officerTakes(wc, winnerTeam === cb?.warControl?.team) };
}
const officerTakes = (wc, won) => ({
  damage: Math.round(wc.dealt || 0),
  ...(wc.prize ? { prize: Math.round(wc.prize) } : {}),
  won,
  survived: !!wc.ship && !wc.ship.dead && !wc.gone
});
/** What each officer of a hosted war's battle takes from it: Map(commander's id -> as in warCommanderResult). */
export const officersTake = (w, winnerTeam) =>
  new Map((w.warOfficers || []).map(wc => [wc.id, officerTakes(wc, w.players.find(p => p.id === wc.pid)?.team === w.teams[winnerTeam])]));

/** Whether a battle entity is the commander's hero (for the hero rows and Battlefront's ship list). */
export const isWarHero = e => !!(e && (e.warHero || e.squad?.warHero));
/** The hero's portrait for a battle display: the commander's avatar, or null for any other entity. */
export const warHeroFace = (w, e) => {
  if (!isWarHero(e)) return null;
  const wc = e.warOfficer || e.squad?.warOfficer || w?.warCommander; // (a hosted war's page: seatofficer.js)
  return wc ? commanderFace(wc) : null;
};
