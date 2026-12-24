// Galactic War fork (GPL-3.0-or-later): the war's own values for a few of the mod's unit types.
//
// The mod's XML is never copied; these are our numbers, set on the loaded types in place.
// How variants follow: a type reads a value from its own props, else from its parent
// (Variant_Of_Existing_Type) up the chain. Each value is set on the playable type itself, so its
// children follow unless they write the value themselves. In Remake 5.21:
//  - Assertor_Super_Star_Destroyer takes its values from Assertor_Super_Star_Destroyer_Template
//    (through _wScript). Its children _MP, Assertor_Encounter and Assertor_Free follow on cost,
//    time and population, and keep their own higher tech (never built in the war).
//    Assertor_Super_Star_Destroyer_GE (GalacticEmpire) is a sibling, not a child, so it is listed too.
//  - Death_Star_II is a child of Death_Star but writes its own tech, cost, time and population, so
//    the Death Star's values never reach it.
//  - Galaxy_Gun_E's children (_MP, Galaxy_Gun_Encounter, Galaxy_Gun_Free) follow on cost;
//    Galaxy_Gun_R and Galaxy_Gun_U are siblings and stay as they are.

import { HERO_UPGRADES } from './heroshipdata.js';
import { isSuperweapon } from './ai/megaships.js';

/**
 * Decision 40's mega ships: how many of each a player may have at once. Remake allows one, once in a whole war, and gives
 * the Praetor and the Mandator II to the Rebels and the Underworld under faction names the war doesn't use.
 */
const mega = (most, faction = null, code = '') => ({
  Build_Limit_Current_Per_Player: most,
  Build_Limit_Lifetime_Per_Player: -1,
  ...(faction && { Affiliation: faction, Required_Special_Structures: `GC_Shipyard2_${code} | IW_Shipyard2_${code}` })
});
export const MEGA_CAPS = {
  Executor_Star_Dreadnought: mega(2),
  Praetor_Battlecruiser_E: mega(3),
  Mandator_II_E: mega(3),
  Assertor_Super_Star_Destroyer: mega(4),
  Viscount_Star_Defender_RA: mega(3),
  Praetor_Battlecruiser_R: mega(3, 'RebelAlliance', 'RA'),
  Mandator_II_R: mega(3, 'RebelAlliance', 'RA'),
  Subjugator_Zann_CU: mega(2),
  Praetor_Battlecruiser_U: mega(3, 'CriminalUnderworld', 'CU'),
  Mandator_II_U: mega(3, 'CriminalUnderworld', 'CU'),
  Lucrehulk_Battleship_U: mega(4, 'CriminalUnderworld', 'CU'),
  // not one of the Empire's
  Subjugator_E: { Tech_Level: 99 }
};

/** The war's values, by type name (property names as in the mod's XML). */
export const WAR_TYPES = {
  // decision 111
  ...MEGA_CAPS,
  Assertor_Super_Star_Destroyer: {
    ...MEGA_CAPS.Assertor_Super_Star_Destroyer,
    Tech_Level: 3,
    Build_Cost_Credits: 100000,
    Build_Time_Seconds: 300,
    Population_Value: 80
  },
  Assertor_Super_Star_Destroyer_GE: { Tech_Level: 3, Build_Cost_Credits: 100000, Build_Time_Seconds: 300, Population_Value: 80 },
  // decisions 70 and 113; the prices are 227's
  Death_Star: { Tech_Level: 4, Build_Cost_Credits: 500000, Build_Time_Seconds: 900 },
  Death_Star_II: { Build_Cost_Credits: 750000 },
  // decision 113; its tech stays at 99 until the Dark Empire gate (decision 71)
  Galaxy_Gun_E: { Build_Cost_Credits: 1000000 },
  // decision 198: the mod gives these to faction names the war doesn't use; the price is 250's
  E_Starforge: { Build_Cost_Credits: 400000 },
  R_Starforge: { Affiliation: 'RebelAlliance', Build_Cost_Credits: 400000 },
  U_Starforge: { Affiliation: 'CriminalUnderworld', Build_Cost_Credits: 400000 },
  // decision 201: one in a whole war, from the era the Star Forge comes in; built nowhere else (ai/hunter.js)
  War_Viscount_Hunter: { Tech_Level: 4, Build_Limit_Current_Per_Player: 1, Build_Limit_Lifetime_Per_Player: 1 },
  // decision 257: the CSA's, from the versions the mod made for the Warlords and the Republic, who aren't in the war. Both are
  // tech 3 (starts.js WAR_TECH). The CSA's own worlds build the Mandator too: it seldom holds one of the mod's four
  Star_Destroyer_W: {
    Affiliation: 'CSA',
    Required_Special_Structures: 'GC_Shipyard_CSA | EU_Shipyard_CSA | OW_Shipyard_CSA | IW_Shipyard_CSA'
  },
  Mandator_II_TR: {
    ...mega(3),
    Affiliation: 'CSA',
    Required_Special_Structures: 'GC_Shipyard_CSA | IW_Shipyard_CSA',
    Required_Planets: 'Bonadan_GC, Etti_IV_GC, Ringo_Vinda_GC, Rendili_GC, Rothana_GC, Allanteen_GC'
  },
  // decision 252: one at a time; from era 2 (decision 258). PROVISIONAL
  War_Mass_Shadow_Generator: { Tech_Level: 2, Build_Cost_Credits: 100000, Build_Time_Seconds: 300, Build_Limit_Current_Per_Player: 1 },
  // decision 256: whoever of its five factions holds Raxus. PROVISIONAL
  War_Dark_Reaper: { Tech_Level: 2, Build_Cost_Credits: 100000, Build_Time_Seconds: 300, Build_Limit_Current_Per_Player: 1 },
  // decision 246: a rare flagship; its guns do about three times the Allegiance's damage. Tech 4, not 5:
  // the campaign stops the Sith at 4, so they could never build it
  Resurgent_TOR: { Tech_Level: 4, Build_Cost_Credits: 60000 },
  // decision 247: the Empire's, closed until DARK_EMPIRE_TYPES; set here too, for a new war after one that had them
  War_Xyston_E: { Tech_Level: 99 },
  War_Resurgent_E: { Tech_Level: 99 },
  // decision 187: the era gives these heroes their ships (heroships.js)
  ...Object.fromEntries(HERO_UPGRADES.map(n => [n, { Tech_Level: 99 }]))
};

/**
 * The Dark Empire phase's values (decision 71), set only once that phase begins (war/ai/superweapons.js):
 * the Galaxy Gun, its projectile and the Empire's Xyston and Resurgent (decision 247) leave tech 99. PROVISIONAL: tech 5, the Empire's last level,
 * so the phase itself is the gate.
 */
export const DARK_EMPIRE_TYPES = {
  Galaxy_Gun_E: { Tech_Level: 5 },
  GG_Bullet_E: { Tech_Level: 5 },
  War_Xyston_E: { Tech_Level: 5 },
  War_Resurgent_E: { Tech_Level: 5 }
};

/**
 * Weapons and reach as a factor of the mod's own values (decision 178): `range` on every weapon hardpoint and on the
 * distance the ship fights from, `rate` on how often each fires (its recharge and the gap between its shots). The
 * Assertor's hardpoints belong to its own variants alone, so no other ship changes.
 */
export const WAR_WEAPONS = {
  Assertor_Super_Star_Destroyer: { range: 1.2, rate: 1.1 }
};
const RANGE_TAGS = ['Fire_Range_Distance'],
  RATE_TAGS = ['Fire_Min_Recharge_Seconds', 'Fire_Max_Recharge_Seconds', 'Fire_Pulse_Delay_Seconds'];
const tuned = new WeakSet();

/** Applies WAR_WEAPONS once to the loaded data; a second call changes nothing. Returns how many weapons changed. */
export function applyWarWeapons(db, overlay = WAR_WEAPONS) {
  let done = 0;
  for (const [name, { range = 1, rate = 1 }] of Object.entries(overlay)) {
    const t = db.type(name);
    if (!t || tuned.has(t)) continue;
    tuned.add(t);
    const scale = (o, tag, by) => {
      const v = o.num(tag, NaN);
      if (Number.isFinite(v)) o.props.set(tag.toLowerCase(), [String(v * by)]);
    };
    const guns = [...new Set(t.list('HardPoints'))]
      .map(n => db.hardpoint(n))
      .filter(h => h && h.str('Fire_Projectile_Type') && !tuned.has(h));
    // read everything first: a variant hardpoint takes what it doesn't write from its parent
    const reads = guns.map(h =>
      [...RANGE_TAGS.map(k => [k, range]), ...RATE_TAGS.map(k => [k, 1 / rate])].map(([k, by]) => [k, h.num(k, NaN) * by])
    );
    guns.forEach((h, i) => {
      tuned.add(h);
      for (const [k, v] of reads[i]) if (Number.isFinite(v)) h.props.set(k.toLowerCase(), [String(v)]);
      done++;
    });
    scale(t, 'Targeting_Max_Attack_Distance', range);
  }
  if (done) for (const list of [db.types, db.hardpoints]) for (const t of list.values()) for (const c of CACHES) delete t[c];
  return done;
}

/**
 * The mod leaves out how fast a few corvettes and freighters fly between worlds (the Consular, Crusader and Foray corvettes, the
 * Tantive IV, the Action IV): alone they could go nowhere, and one that had to retreat hung in space for good. They get what
 * nearly every other ship has. Returns their names.
 */
export const WAR_HYPERSPACE = 0.4;
export function applyWarHyperspace(db) {
  const slow = [...db.types.values()].filter(
    t =>
      t.tag === 'SpaceUnit' && !t.str('Hyperspace') && !t.str('Hyperspace_Speed') && t.num('Population_Value', 0) > 0 && !isSuperweapon(t)
  );
  for (const t of slow) {
    t.props.set('hyperspace', ['Yes']);
    t.props.set('hyperspace_speed', [String(WAR_HYPERSPACE)]);
  }
  if (slow.length) for (const t of db.types.values()) for (const c of CACHES) delete t[c];
  return slow.map(t => t.name);
}

/**
 * Decisions 248 and 249: the ships a captured world's yards build (the CIS's at Mustafar, the Hapans' at Hapes...). The mod
 * gives the Rebels' and the Underworld's to faction names the war doesn't use; the Empire has had its own all along. The
 * worlds that build each stay the mod's. Not the Subjugator: the Underworld's is Tyber Zann's (decision 40).
 */
const CAPTURED =
  'YT_Squadron Trident_Corvette Geonosian_Cruiser Munificent_Frigate Recusant_Destroyer Recusant_Destroyer_Ion Providence_Destroyer ' +
  'Lucrehulk N1_Squadron N1B_Squadron Consular Arquitens Dreadnaught_Cruiser Acclamator Invincible Venator_Star_Destroyer ' +
  'Valiant_Star_Destroyer Secutor Basilisk_Squadron Jehavey Kandosii Kyramud Sith_Interceptor_Squadron Sith_Hammer_Squadron ' +
  'Sith_Bomber_Squadron Foray_Corvette Hammerhead_Frigate Sith_Interdictor Centurion_Battlecruiser Harrower MiyTok_Squadron ' +
  'Miytil_Squadron Nova_Cruiser Battledragon Star_Home Gladiator_Star_Destroyer War_TF_Carrier';
const both = CAPTURED.split(' ');
/** By the mod's code for the side; each side's own few are those it has no other version of. */
export const CAPTURED_HULLS = {
  R: {
    faction: 'RebelAlliance',
    code: 'RA',
    hulls: [...both, 'Arc_170_Squadron', 'StarViper_Squadron', 'Crusader_Gunship', 'Kedalbe_Battleship']
  },
  U: { faction: 'CriminalUnderworld', code: 'CU', hulls: [...both, 'Gozanti_Squadron', 'Bothan_Assault_Cruiser'] }
};

/** The values a type caches once the data is sealed (gamedata.js ObjType). */
const CACHES = ['_raw', '_num', '_list', '_bool', '_levels', '_cat'];

/**
 * Sets the war's values on the loaded types, then clears every type's cached values, since a
 * variant caches what it inherits. Safe to run again (saves, the browser sandbox): the same
 * values are set each time. Returns the names of the types found.
 */
export function applyWarTypes(db, overlay = WAR_TYPES) {
  const done = [];
  for (const [name, values] of Object.entries(overlay)) {
    const t = db.type ? db.type(name) : db.types.get(name.toUpperCase());
    if (!t) continue;
    for (const [k, v] of Object.entries(values)) t.props.set(k.toLowerCase(), [String(v)]);
    done.push(t.name);
  }
  if (done.length) for (const t of db.types.values()) for (const c of CACHES) delete t[c];
  return done;
}

/** Gives CAPTURED_HULLS to the war's Rebels and Underworld, built with their own shipyards. Safe to run again. Returns their names. */
export function applyCapturedHulls(db, sides = CAPTURED_HULLS) {
  const done = [];
  for (const [old, { faction, code, hulls }] of Object.entries(sides))
    for (const hull of hulls) {
      const t = db.type(`${hull}_${old}`);
      if (!t) continue;
      const yards = t.list('Required_Special_Structures').join(' ');
      t.props.set('required_special_structures', [yards.replace(new RegExp(`(_Shipyard\\d)_${old}\\b`, 'gi'), `$1_${code}`)]);
      t.props.set('affiliation', [faction]);
      done.push(t.name);
    }
  if (done.length) for (const t of db.types.values()) for (const c of CACHES) delete t[c];
  return done;
}
