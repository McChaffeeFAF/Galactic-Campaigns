// Galactic War fork (GPL-3.0-or-later): which of our battle effects an ability is drawn with (abilityfx.js; the owner, 2026-12-27:
// "all abilities have easily visible effects for while they're either working or active").
//
// The mod fits the engine's few kinds of ability to many purposes: POWER_TO_WEAPONS is also the particle shields of a Lucrehulk,
// SPOILER_LOCK also a barrier. So the look follows what the ability does, as the battle works it out, and only where that says nothing
// its kind. The colours have meanings: cyan engines, blue shields, white and teal armour, red and gold guns, violet gravity, green
// repairs, magenta a weakness, pale blue ions.

/** The shader's colours (abilityfxshader.js pal). */
export const HUE = { cyan: 0, blue: 1, gold: 2, red: 3, green: 4, violet: 5, magenta: 6, ion: 7, white: 8, teal: 9 };

const of = (look, hue) => Object.freeze({ look, hue });
/** What a kind is drawn as, whatever else its record says. A look of '' is explained by WHY. */
const KINDS = {
  DEVOUR: of('', 0),
  MASS_SHADOW: of('', 0),
  SIEGE_SALVO: of('', 0),
  LASER_DEFENSE: of('', 0),
  SPELL_OF_STORM: of('rallier', HUE.violet), // on her ship; the storm itself is a place (abilityfx.js storm)
  FORCE_STRIKE: of('strike', HUE.violet),
  ASSASSINATION_PROTOCOL: of('hunt', HUE.red), // (on whom: `mark`)
  BOARDING_PARTY: of('tractor', HUE.gold), // (and `breach`)
  OVERRIDE: of('tractor', HUE.magenta), // (and `silent`)
  SELF_DESTRUCT: of('overload', HUE.red),
  INVULNERABILITY: of('barrier', HUE.gold),
  MISSILE_SHIELD: of('plates', HUE.teal),
  DEFEND: of('shields', HUE.blue),
  FULL_SALVO: of('salvo', HUE.gold),
  BARRAGE: of('salvo', HUE.red),
  BLAST: of('overload', HUE.gold),
  INTERDICT: of('well', HUE.violet),
  TRACTOR_BEAM: of('tractor', HUE.blue),
  LEECH_SHIELDS: of('leech', HUE.blue),
  ENERGY_WEAPON: of('proton', HUE.green),
  SUPER_LASER: of('superlaser', HUE.green),
  STEALTH: of('cloak', HUE.ion),
  SENSOR_JAMMING: of('flares', HUE.gold),
  HUNT: of('hunt', HUE.red),
  LURE: of('hunt', HUE.gold),
  SWAP_WEAPONS: of('ammo', HUE.gold),
  // of a moment: what they leave behind is drawn from the battle's state (abilitystate.js)
  FOW_REVEAL_PING: of('cast', HUE.cyan),
  WEAKEN_ENEMY: of('cast', HUE.magenta),
  CONCENTRATE_FIRE: of('cast', HUE.red),
  CORRUPT_SYSTEMS: of('cast', HUE.green),
  ION_CANNON_SHOT: of('cast', HUE.ion),
  LUCKY_SHOT: of('cast', HUE.red),
  BUZZ_DROIDS: of('launch', HUE.green),
  CLUSTER_BOMB: of('launch', HUE.ion),
  MISSILE_CLUSTER: of('launch', HUE.red),
  DEPLOY_SQUAD: of('launch', HUE.cyan),
  HARMONIC_BOMB: of('ionwave', HUE.ion)
};
/** Why a kind has no look here. */
export const WHY = {
  DEVOUR: 'devourfx.js',
  MASS_SHADOW: 'shadowfx.js',
  SIEGE_SALVO: 'siegefx.js',
  THEATRE_SHIELD: 'the state `theatre`, which knows what it has left',
  LASER_DEFENSE: 'its own shots at missiles are its look; it is always on'
};

/** What nothing above or below knows: it shows that something is on, not what. No ship of Remake has one (test-war-abilityfx.mjs). */
export const UNKNOWN = { on: of('guns', HUE.gold), once: of('cast', HUE.white) };

/** Longer than this is no volley but another way to fire. */
const VOLLEY = 10;

/** { look, hue } of an ability's record (abilities.js parseAbilities). */
export function lookOf(def) {
  if (def.warLook) return def.warLook;
  return (def.warLook = find(def));
}

function find(def) {
  const { kind, mods } = def;
  if (kind === 'HARMONIC_BOMB' && def.blast?.bool?.('Projectile_Instant_Heal_On_Detonation')) return of('cast', HUE.green);
  if (KINDS[kind]) return KINDS[kind];
  if (kind === 'ROCKET_ATTACK')
    return def.toggle ? of('ammo', HUE.gold) : def.duration > VOLLEY ? of('guns', HUE.red) : of('volley', HUE.gold);
  const at = (key, other = 1) => mods?.get(key) ?? other,
    hurt = at('TAKE_DAMAGE_MULTIPLIER'),
    speed = at('SPEED_MULTIPLIER'),
    delay = at('WEAPON_DELAY_MULTIPLIER') / Math.max(0.1, at('FIRE_RATE_MULTIPLIER'));
  // a ship that gives up its engines for it stands behind a barrier; one that sails on wears plates
  if (hurt < 1) return speed < 0.1 || hurt < 0.35 ? of('barrier', HUE.gold) : of('plates', HUE.teal);
  if (delay < 1) return speed > 1 ? of('strike', HUE.gold) : of('guns', HUE.red);
  if (hurt > 1) return of('guns', HUE.red); // guns driven past what the hull is good for
  if (at('SHIELD_REGEN_INTERVAL_MULTIPLIER') < 1 || at('SHIELD_REGEN_MULTIPLIER') > 1 || def.shieldFill || def.shieldRefill)
    return of('shields', HUE.blue);
  if (speed > 1) return def.toggle ? of('foils', HUE.cyan) : of('engines', HUE.cyan);
  return def.duration > 0 || def.toggle ? UNKNOWN.on : UNKNOWN.once;
}

/** What the battle tells of a ship beyond its own abilities (abilitystate.js), and what the page makes of that -> how it is drawn. */
export const STATES = {
  mark: of('mark', HUE.red), // Concentrate Fire is on it
  weak: of('weak', HUE.magenta), // it takes more damage, or deals less
  hack: of('hack', HUE.green), // its targeting computers are disrupted
  buzz: of('buzz', HUE.gold), // droids are at its hull
  lame: of('lame', HUE.red), // its engines were crippled (Raider)
  beam: of('superlaser', HUE.green), // a superlaser: at whom, and whether it fires yet
  lead: of('lead', HUE.gold), // the flagship of Brilliant Leadership
  aura: of('aura', HUE.gold), // and who is near it
  rallier: of('rallier', HUE.gold),
  rally: of('rally', HUE.gold),
  broad: of('broadside', HUE.red), // Full Broadside
  ambush: of('broadside', HUE.ion), // out of the cloak (ambush.js)
  mend: of('mend', HUE.green), // Emergency Repairs
  aid: of('aid', HUE.green), // and the ships near it
  supplier: of('supplier', HUE.green),
  supply: of('supply', HUE.green),
  jump: of('jump', HUE.ion), // Tactical Jump
  // heroes (herobattle.js, decision 440)
  analyst: of('lead', HUE.ion), // General Kalani's Analysis, and the ships near
  analysed: of('aura', HUE.ion),
  reckless: of('rallier', HUE.red), // Natasi Daala, outnumbered, and the ships near
  bold: of('rally', HUE.red),
  orderly: of('rallier', HUE.cyan), // Gilad Pellaeon, while his side withdraws
  breach: of('breach', HUE.gold), // droids aboard, at the hard points they hold (droids.js)
  theatre: of('theatre', HUE.teal), // Whorm Loathsom's field (separatists.js)
  studied: of('aura', HUE.cyan), // Mar Tuuk knows this enemy
  silent: of('hack', HUE.magenta), // IG-88 has its guns
  storm: of('stun', HUE.ion), // a ship in Teneniel Djo's storm
  temper: of('rallier', HUE.violet), // Kyp Durron, one strike short of too many
  spent: of('stun', HUE.violet), // and after it
  feud: of('hunt', HUE.red) // a hero shooting at the one they are after
};
/** The officers' active abilities (skills.js) -> the states that show them. */
export const OFFICER = {
  broadside: ['broad'],
  repairs: ['mend', 'aid'],
  rally: ['rallier', 'rally'],
  resupply: ['supplier', 'supply'],
  jump: ['jump']
};
