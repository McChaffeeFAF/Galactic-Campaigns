// Galactic War fork (GPL-3.0-or-later): the war AI's use of abilities the engine's own AI passes over (DESIGN.md §6
// decision 193).
//
// abilities.js aiUseAbilities only considers abilities with a data block of their own, so computer-run ships never used
// Power to Weapons, Full Salvo, Turbo, Rocket Attack and the like. Here each is judged by what it does: an attack boost
// goes off with an enemy in reach, a defence when the ship is hurt, a speed boost while there is ground to cover (and
// ends on arrival when it slows the guns). Left alone: toggles with no end (S-foils, ammunition switches) and Hunt,
// which would pull ships and craft off their group's orders.
//
// Deterministic: no random numbers, no state outside the units.
import { aiUseAbilities, useAbility } from '../abilities.js';
import { DEVOUR, MASS_SHADOW, SIEGE_SALVO, STORM, STRIKE, THEATRE } from './heroshipdata.js';
import { devourPrey } from './devour.js';
import { shadowSpot } from './shadowwell.js';
import { siegeSpot } from './siegesalvo.js';
import { strikePrey } from './forcestrike.js';
import { stormSpot } from './storm.js';
import { DROIDS } from './droids.js';
import { theatreNeeded } from './separatists.js';
import { useCloak } from './ambush.js';
import { useWell } from './interdiction.js';

const HURT = 0.6; // a defence goes off below this share of shield or hull
const FAR = 1.6; // a speed boost starts beyond this many weapon ranges, and ends inside one

/** What an ability is for: 'attack', 'defend', 'speed' or null (not for the AI). */
export function abilityRole(def) {
  if (def.spec || def.blast || def.passive || def.target !== 'none' || !(def.duration > 0)) return null;
  if (def.kind === 'ROCKET_ATTACK' || def.kind === 'FULL_SALVO') return 'attack';
  const of = (key, other) => def.mods.get(key) ?? other;
  if (def.kind === 'DEFEND' || of('TAKE_DAMAGE_MULTIPLIER', 1) < 1) return 'defend';
  const delay = of('WEAPON_DELAY_MULTIPLIER', 1);
  if (delay < 1) return 'attack';
  return of('SPEED_MULTIPLIER', 1) > 1 ? 'speed' : null;
}

const share = (now, most) => (most > 0 ? now / most : 1);

export function warUseAbilities(world, e) {
  aiUseAbilities(world, e);
  const lead = e.isSquad ? e.fighters[0] : e;
  if (!lead?.abilities?.length || lead.hyper) return;
  useWell(world, lead); // its gravity well, against dreadnoughts (interdiction.js)
  // Darth Nihilus feeds on the largest ship in reach, whatever he is shooting at (devour.js)
  const hunger = lead.abilities.find(st => st.def.kind === DEVOUR.kind);
  if (hunger && !hunger.active && !(hunger.cooldown > 0)) {
    const prey = devourPrey(world, lead, hunger.def.range);
    if (prey && !useAbility(world, e, DEVOUR.kind, true, prey)) return;
  }
  // the Mass Shadow Generator, where it costs the enemy most and its own side least (shadowwell.js)
  const well = lead.abilities.find(st => st.def.kind === MASS_SHADOW.kind);
  if (well?.active) return; // it holds still for this; nothing else until it is done
  if (well && !(well.cooldown > 0)) {
    const spot = shadowSpot(world, lead, well.def.range);
    if (spot && !useAbility(world, e, MASS_SHADOW.kind, true, spot)) return;
  }
  // the Siege Salvo, by the same reckoning (siegesalvo.js)
  const siege = lead.abilities.find(st => st.def.kind === SIEGE_SALVO.kind);
  if (siege && !siege.active && !(siege.cooldown > 0)) {
    const spot = siegeSpot(world, lead, siege.def.range);
    if (spot && !useAbility(world, e, SIEGE_SALVO.kind, true, spot)) return;
  }
  // Teneniel Djo's storm, and Kyp Durron's strike while he can master himself
  const storm = lead.abilities.find(st => st.def.kind === STORM.kind);
  if (storm && !storm.active && !(storm.cooldown > 0)) {
    const spot = stormSpot(world, lead, storm.def.range);
    if (spot && !useAbility(world, e, STORM.kind, true, spot)) return;
  }
  const strike = lead.abilities.find(st => st.def.kind === STRIKE.kind);
  if (strike && !strike.active && !(strike.cooldown > 0)) {
    const prey = strikePrey(world, lead, strike);
    if (prey && !useAbility(world, e, STRIKE.kind, true, prey)) return;
  }
  // Whorm Loathsom's shield (separatists.js)
  const field = lead.abilities.find(s => s.def.kind === THEATRE.kind);
  if (field && !field.active && !(field.cooldown > 0) && theatreNeeded(world, lead) && !useAbility(world, e, THEATRE.kind, true)) return;
  // HK-47, N-K Necrosis and IG-88 (droids.js)
  for (const { kind, prey } of DROIDS) {
    const st = lead.abilities.find(s => s.def.kind === kind);
    if (!st || st.active || st.cooldown > 0) continue;
    const t = prey(world, lead);
    if (t && !useAbility(world, e, kind, true, t)) return;
  }
  let foe = (e.isSquad ? e.target : lead.target) || null;
  if (foe?.isSquad) foe = foe.fighters[0] || null;
  if (foe?.dead || foe?.x === undefined) foe = null;
  const range = lead.maxRange || 0;
  const gap = foe ? Math.hypot(foe.x - lead.x, foe.y - lead.y) - (foe.hitRadius || 0) : 0;
  if (useCloak(world, e, lead, foe, gap)) return; // Asajj Ventress (ambush.js)
  for (const st of lead.abilities) {
    const role = abilityRole(st.def);
    if (!role) continue;
    if (st.active) {
      const slow = (st.def.mods.get('WEAPON_DELAY_MULTIPLIER') ?? 1) > 1;
      if (role === 'speed' && slow && foe && gap <= range) useAbility(world, e, st.def.kind, false);
      continue;
    }
    if (st.cooldown > 0) continue;
    // a volley is for ships, not for the craft around them
    const go =
      role === 'attack'
        ? foe && gap <= range && (e.isSquad || !foe.isFighter)
        : role === 'defend'
          ? foe && Math.min(share(lead.shield, lead.maxShield), share(lead.health, lead.maxHealth)) < HURT
          : foe && gap > range * FAR;
    if (go && !useAbility(world, e, st.def.kind, true)) return; // one a pass
  }
}
