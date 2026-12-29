// Galactic War fork (GPL-3.0-or-later): Asajj Ventress out of her cloak (decision 439). The cloak is the engine's own STEALTH; when it
// drops, by hand or by itself, her guns are loaded and do more damage for a moment (heroshipdata.js AMBUSH).
//
// Deterministic: no random numbers, no state outside the ship.
import { addStatus, useAbility } from '../abilities.js';
import { AMBUSH } from './heroshipdata.js';

const HURT = 0.4, // cloaks to get away below this share of its shields
  WELL = 0.7, // and comes out with this much
  AWAY = 15, // or after so many seconds
  NEAR = 0.8, // of its range: here the guns all bear
  FAR = 3; // ranges from which an enemy is worth creeping up on

export const ambusher = type => type?.name === AMBUSH.type;

/** From abilities.js stop(): the cloak has dropped. */
export function outOfCloak(world, u) {
  if (!ambusher(u.type) || u.dead) return;
  for (const hp of u.hardpoints || []) if (hp.isWeapon) hp.cooldown = hp.pulsesLeft = 0;
  addStatus(world, u, { kind: 'GW_AMBUSH', source: u, dur: AMBUSH.volley, damageDealt: AMBUSH.damage });
}

/** How the computer uses it; `foe`: the ship it is after, `gap` away. True when there is nothing else for it to do now. */
export function useCloak(world, e, u, foe, gap) {
  if (!ambusher(u.type)) return false;
  const st = u.abilities.find(a => a.def.kind === 'STEALTH');
  if (!st) return false;
  const range = u.maxRange || 0,
    shield = u.maxShield > 0 ? u.shield / u.maxShield : 1,
    prey = foe && !foe.isFighter;
  if (st.active) {
    const safe = !st.data?.fled || shield >= WELL || st.data.t >= AWAY;
    if (prey && safe && gap <= range * NEAR) useAbility(world, e, 'STEALTH', false);
    return true;
  }
  if (st.cooldown > 0 || !foe) return false;
  const flee = shield < HURT && gap <= range;
  if (!flee && !(prey && gap > range && gap < range * FAR)) return false;
  if (useAbility(world, e, 'STEALTH', true)) return false;
  st.data.fled = flee;
  return true;
}
