// Galactic War fork (GPL-3.0-or-later): reworked hardpoints in war battles (DESIGN.md §4.5, decisions 33 and 161).
//
// A layer on top of the engine's hardpoints, behind a switch: it is on for war battles (isWarBattle) and off
// everywhere else, so upstream play is unchanged. The world holds it as world.warHardpoints (null when off); the page
// and the battle thread both build it from the battle's set-up, so both sides run the same rules.
//   - A hardpoint is never destroyed: at 0 HP it is crippled (alive, health 0, still drawn and targetable). Hits on a
//     crippled part go into the hull. A ship that dies with its hardpoints (Should_Be_Destroyed_When_All_Hardpoints_
//     Destroyed) still dies when the last of them is crippled, or when its hull reaches 0.
//   - Each part scales what it does by its own health on the curve: weapons their fire rate (a longer recharge),
//     shield generators the shield regeneration, engines speed and turn rate. The hull scales the same stats on the
//     same curve, and a stat takes the lower of the two (decision 161), so a ship without engine hardpoints still
//     slows as its hull drops.
//   - Repairs (mend, heal abilities, station repairs) bring crippled parts back with the hull.
// Everything here is worked out from health alone: nothing is stored that a battle snapshot would have to carry, and
// nothing draws a random number. The u.warHp* fields only note the factor last applied, to know when to re-apply it.
// Fighters are left to the engine (provisional): their speed and turn are set in place by other code.
import { db, particleFile } from '../../gamedata.js';
import { refreshMods } from '../abilities.js';
import { isWarBattle } from './battlemap.js';
import { applyWarWeapons, applyWarHulls } from './typeoverlay.js';
import { applyBigParts, applyHeroParts } from './bigparts.js';
import { applyWarColours } from './factions.js';
import { applyCraftPower } from './autopower.js';
import { applyHeroCraft } from './herocraft.js';

/** Every tunable value of the rework. `k` per stat sets how soon the drop bites (1 = a straight line). */
export const HARDPOINT_RULES = {
  on: true, // the switch: when false, war battles keep the engine's hardpoints too
  floor: 0.25, // a stat never drops below this share
  k: { fire: 1, shield: 1, speed: 1, turn: 1 }, // decision 161: k = 1 for every stat, to tune in play
  combine: 'lower', // decision 161: the lower of the part's and the hull's factor
  fighters: false // fighters and bombers keep the engine's rules
};

const clamp01 = v => (v > 0 ? (v < 1 ? v : 1) : 0);

/** The damage curve: factor = floor + (1 - floor) * health^k, health from 0 to 1. */
export function hardpointCurve(health, k = 1, floor = HARDPOINT_RULES.floor) {
  const h = clamp01(health);
  return floor + (1 - floor) * (k === 1 ? h : h ** k);
}

/** The layer for a battle's set-up, or null when it is off (every battle but a war battle). */
export function warHardpointsFor(setup, rules = HARDPOINT_RULES) {
  if (!isWarBattle(setup)) return null;
  // every battle page, worker and host comes through here before its ships are made
  if (db.types?.size) {
    applyWarHulls(db);
    applyBigParts(db); // decision 343
    applyHeroParts(db); // decision 373
    applyWarColours(db); // decision 338
    applyWarWeapons(db);
    applyHeroCraft(db);
    applyCraftPower(db); // a battle finished without being fought goes by the map's figures
  }
  return rules.on ? new WarHardpoints(rules) : null;
}

const ENGINE = 'HARD_POINT_ENGINE',
  SHIELD = 'HARD_POINT_SHIELD_GENERATOR';

export class WarHardpoints {
  constructor(rules = HARDPOINT_RULES) {
    this.rules = rules;
  }

  /** Whether the rework scales this unit's stats (every unit but fighters, unless the rules say otherwise). */
  covers(u) {
    return !!u && !u.isSquad && (this.rules.fighters || !u.isFighter);
  }

  curve(health, stat) {
    return hardpointCurve(health, this.rules.k[stat] ?? 1, this.rules.floor);
  }

  partHealth(hp) {
    if (hp.warOut && hp.warOut > hp.unit.world?.time) return 0; // boarded (droids.js)
    return hp.destroyable && hp.maxHealth > 0 ? clamp01(hp.health / hp.maxHealth) : 1;
  }

  hullHealth(u) {
    return u.maxHealth > 0 ? clamp01(u.health / u.maxHealth) : 1;
  }

  combine(part, hull) {
    return this.rules.combine === 'multiply' ? part * hull : part < hull ? part : hull;
  }

  /** The fire-rate factor of one weapon hardpoint (or of the unit's own weapon when hp is null). */
  fire(u, hp = null) {
    if (!this.covers(u)) return 1;
    const hull = this.curve(this.hullHealth(u), 'fire');
    return hp ? this.combine(this.curve(this.partHealth(hp), 'fire'), hull) : hull;
  }

  /** The mean factor of a unit's hardpoints of one kind, with the hull's; the hull's alone when it has none. */
  system(u, kind, stat) {
    const hull = this.curve(this.hullHealth(u), stat);
    let n = 0,
      sum = 0;
    for (const h of u.hardpoints)
      if (h.kind === kind) {
        n++;
        sum += this.curve(this.partHealth(h), stat);
      }
    return n ? this.combine(sum / n, hull) : hull;
  }

  /** Shield regeneration: stands in for Unit.shieldGenerators() (the share of generators up) in a war battle. */
  shield(u) {
    return this.covers(u) ? this.system(u, SHIELD, 'shield') : 1;
  }

  speed(u) {
    return this.covers(u) ? this.system(u, ENGINE, 'speed') : 1;
  }

  turn(u) {
    return this.covers(u) ? this.system(u, ENGINE, 'turn') : 1;
  }

  /**
   * Called for each unit every step (World.updateUnit): re-applies the speed and turn factors when they changed, and
   * shows parts that came back from crippled. Speed goes through the unit's mods (refreshMods multiplies
   * u.warHpSpeed in), turn through the one turn composer shared with the commander's aura (composeTurn).
   */
  tick(w, u) {
    if (!u.hardpoints.length && !this.covers(u)) return;
    for (const h of u.hardpoints) if (h.warShown && !h.crippled) this.show(u, h);
    if (!this.covers(u) || !u.isMobile) return;
    const s = this.speed(u);
    if (s !== u.warHpSpeed) {
      u.warHpSpeed = s;
      refreshMods(u);
    }
    const t = this.turn(u);
    if (t !== u.warHpTurn) {
      u.warHpTurn = t;
      composeTurn(u);
    }
  }

  /** A part reached 0 HP: the engine's destruction effects and alerts, without removing anything. */
  cripple(w, unit, hp, attacker) {
    hp.health = 0;
    const p = hp.worldPos({ x: 0, y: 0, z: 0 });
    if (w.viewerSees(unit)) {
      w.fx.explosion(p.x, p.y, p.z, 45, false, particleFile(hp.def.str('Death_Explosion_Particles')));
      w.audio.play(hp.def.str('Death_Explosion_SFXEvent'), p.x, p.y);
    }
    if (unit.player && unit.player.human) {
      const ev = unit.type.tuples('SFXEvent_Hardpoint_Destroyed').find(t => t[0].toUpperCase() === hp.kind);
      if (ev && ev[1]) w.audio.playFor(unit.player, ev[1], unit);
    }
    this.show(unit, hp);
  }

  /**
   * Draws a part as crippled or not, from its health: its damage effects and smoke come on while it is crippled, and
   * the smoke stops when it is repaired. The model and part stay. Only the look: the page calls it as the battle
   * thread's health comes in (spacemirror.js), and it changes nothing the battle reads.
   */
  show(unit, hp) {
    const on = hp.crippled;
    if (on === !!hp.warShown) return;
    hp.warShown = on;
    if (on) {
      for (const px of unit.proxies || [])
        if (px.hp === hp && !px.on) {
          px.on = true;
          unit.pendingProxies.push(px);
        }
      hp.smoke = !(unit.proxies || []).some(px => px.hp === hp);
      if (hp.smoke) unit.smokingPoints++;
    } else if (hp.smoke) {
      hp.smoke = false;
      unit.smokingPoints = Math.max(0, unit.smokingPoints - 1);
    }
  }

  /** What a part does now, for the hardpoint displays: { crippled, factor, text, cls }. */
  state(hp) {
    const u = hp.unit,
      now = u.world?.time,
      out1 = hp.warOut > now || hp.warShownOut > now, // knocked out for a time (droids.js)
      crippled = hp.crippled || out1,
      pct = Math.round(100 * this.partHealth(hp));
    let factor = 1,
      what = '';
    if (hp.isWeapon) {
      factor = out1 ? 0 : this.fire(u, hp);
      what = 'fire rate';
    } else if (hp.kind === SHIELD) {
      factor = this.shield(u);
      what = 'regen';
    } else if (hp.kind === ENGINE) {
      factor = this.speed(u);
      what = 'speed';
    }
    const out = what ? ` · ${Math.round(100 * factor)}% ${what}` : '';
    return {
      crippled,
      factor,
      text: (out1 ? 'knocked out' : crippled ? 'crippled' : pct + '%') + out,
      cls: crippled ? 'crippled' : factor < 0.999 ? 'weak' : ''
    };
  }

  /** A display colour for a part: red when crippled, amber when weakened, else null (the display's own). */
  tone(hp) {
    if (hp.crippled) return '#ff5a4d';
    return hp.destroyable && hp.health < hp.maxHealth ? '#f2c744' : null;
  }
}

/**
 * The unit's turn rate from its base: the commander's fit and aura (war/commanderbattle.js, u.warCmdTurn) times the
 * hardpoint factor (u.warHpTurn) and a charging Siege Salvo's (u.warShotTurn, war/siegesalvo.js). The one place a war battle sets turnRate, so neither overwrites the other.
 */
export function composeTurn(u) {
  if (u.warBaseTurn === undefined) u.warBaseTurn = u.turnRate;
  if (Number.isFinite(u.warBaseTurn)) u.turnRate = u.warBaseTurn * (u.warCmdTurn ?? 1) * (u.warHpTurn ?? 1) * (u.warShotTurn ?? 1);
}
