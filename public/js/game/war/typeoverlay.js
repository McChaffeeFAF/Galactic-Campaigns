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

import { HERO_UPGRADES, HUNTER } from './heroshipdata.js';
import { isSuperweapon } from './ai/megaships.js';
import { warLine, warTexts } from './warcards.js';

/**
 * Decisions 40 and 392: how many of each mega ship a faction may have at once, its players' and the computer's together (megalimits.js). Remake allows one, once in a whole war, and gives
 * the Praetor and the Mandator II to the Rebels and the Underworld under faction names the war doesn't use.
 */
const mega = (most, faction = null, code = '') => ({
  Build_Limit_Current_Per_Player: most,
  Build_Limit_Lifetime_Per_Player: -1,
  ...(faction && { Affiliation: faction, Required_Special_Structures: `GC_Shipyard2_${code} | IW_Shipyard2_${code}` })
});
export const MEGA_CAPS = {
  Executor_Star_Dreadnought: mega(1),
  Praetor_Battlecruiser_E: mega(2),
  Mandator_II_E: mega(2),
  Assertor_Super_Star_Destroyer: mega(2),
  War_Vengeance_Dreadnaught_E: mega(1),
  Viscount_Star_Defender_RA: mega(1),
  War_Expanse_Dreadnought_RA: mega(1),
  Praetor_Battlecruiser_R: mega(2, 'RebelAlliance', 'RA'),
  Mandator_II_R: mega(2, 'RebelAlliance', 'RA'),
  Subjugator_Zann_CU: mega(1),
  War_Vengeance_Dreadnaught_CU: mega(1),
  War_Consortium_Dreadnought_CU: mega(1),
  Praetor_Battlecruiser_U: mega(2, 'CriminalUnderworld', 'CU'),
  Mandator_II_U: mega(2, 'CriminalUnderworld', 'CU'),
  Lucrehulk_Battleship_U: mega(4, 'CriminalUnderworld', 'CU'),
  Subjugator_CIS: mega(1),
  // not one of the Empire's
  Subjugator_E: { Tech_Level: 99 }
};

/** Decision 299: the mod calls Vader and his fighter "Black Squadron"; his wingmen keep the name. */
const VADER = {
  Text_ID: 'TEXT_HERO_DARTH_VADER',
  Encyclopedia_Text: warLine(
    'WAR_DARTH_VADER_DESC',
    "Dark Lord of the Sith and the Emperor's enforcer. Vader leads from the cockpit of his TIE Advanced x1, at the head of Black Squadron, the finest pilots in the Imperial Navy. He clears the sky of enemy fighters and wears down the ships behind them, and very little that hunts him comes back. Officers who fail him are replaced quickly."
  )
};

/** Hulls of our own values. Set in every battle's own process as well (applyWarHulls), which knows nothing of WAR_TYPES. */
export const WAR_HULLS = {
  Liberation_RA: { Tactical_Health: 51000, Shield_Points: 40000, Shield_Refresh_Rate: 320 } // decision 318: a Venator's
};

/**
 * Decision 322: the room super star destroyers take, every version of one class alike, heroes' own included. The mod's (and decision
 * 111's) figures had the smaller ones take as much as the largest. Set in every battle's own process as well. The Subjugators keep the
 * mod's 100.
 */
export const MEGA_POPS = [
  [/^(Assertor_Super_Star_Destroyer|War_Palpatine_Assertor)/i, 60],
  [/^Mandator_II_/i, 65],
  [/^Praetor_Battlecruiser_/i, 80],
  [/^War_Vengeance_Dreadnaught_/i, 90],
  [/^(War_Expanse_Dreadnought|War_Consortium_Dreadnought|War_Tyber_Zann_Consortium)/i, 100],
  [/^(Executor_Star_Dreadnought|Piett_Executor|War_\w+_(Executor|Lusankya)$)/i, 110],
  [/^(Viscount_Star_Defender|War_Mon_Mothma_Viscount|War_Viscount_Hunter)/i, 110],
  [/^(Eclipse_Star_Dreadnought|War_\w+_Eclipse)/i, 110]
];
/**
 * Decision 366: hull, shields, shield recharge and price of the ships furthest from the curve the normal warships draw (toughness
 * 1,762 x room^1.345), every version of a class alike as above. Then a quarter off the eight strongest, hull, shields and recharge: at
 * the curve they still beat their own room in Star Destroyers unhurt, by their guns. Our own three dreadnoughts have theirs in dreadnoughtdata.js, the
 * Assertor its price in WAR_TYPES. PROVISIONAL
 */
const hull = (Tactical_Health, Shield_Points, Shield_Refresh_Rate, Build_Cost_Credits) =>
  Object.fromEntries(
    Object.entries({ Tactical_Health, Shield_Points, Shield_Refresh_Rate, Build_Cost_Credits }).filter(([, v]) => v !== undefined)
  );
// The owner: no mega ship above the Assertor's and the Viscount's armour class (decision 452). The mod's was 170, the Executor's 180.
const MEGA_ARMOR = 'Armor_Starship_140';
export const HULL_CURVE = [
  [/^(Assertor_Super_Star_Destroyer|War_Palpatine_Assertor)/i, hull(190000, 130000)],
  [/^Mandator_II_/i, { ...hull(300000, 90000, 900), Armor_Type: MEGA_ARMOR }],
  [/^Praetor_Battlecruiser_/i, { ...hull(335000, 75000, 750), Armor_Type: MEGA_ARMOR }],
  [/^(Subjugator_(E|CIS|Zann)|War_Tyber_Zann_Subjugator)/i, { ...hull(340000, 190000, 1300), Armor_Type: MEGA_ARMOR }],
  [/^(Executor_Star_Dreadnought|Piett_Executor|War_\w+_(Executor|Lusankya)$)/i, { ...hull(450000, 300000, 2000), Armor_Type: MEGA_ARMOR }],
  // decision 378: an Assertor's armour, not an Executor's; 379: rated below an Executor, as she now fights. The hunter's rating is its own
  ...[
    [/^(Viscount_Star_Defender|War_Mon_Mothma_Viscount)/i, { AI_Combat_Power: 55000 }],
    [/^War_Viscount_Hunter/i, { AI_Combat_Power: HUNTER.power }]
  ].map(([which, rated]) => [which, { ...hull(450000, 300000, 2000, 1250000), Armor_Type: MEGA_ARMOR, ...rated }]),
  [/^(Eclipse_Star_Dreadnought|War_\w+_Eclipse)/i, hull(640000, 300000, 2000)],
  [/^MC80A_Star_Cruiser_/i, hull(120000, 90000, undefined, 22000)],
  [/^(Karabos_Destroyer|Invincible)_/i, hull(100000, 50000)],
  // decision 454: armour alone. The mod's was 150, the Lucrehulk's 160, the other Subjugators' 170: more than an Executor has now
  [/^((EU_|GP_)?Titan_Star_Destroyer|(GP_)?Secutor|Lucrehulk_Battleship|Subjugator_)/i, { Armor_Type: MEGA_ARMOR }]
];
/** What they take together, by type name: only ships that take room at all (the mod's story copies take 1). */
export function megaPops(db, table = MEGA_POPS) {
  const out = {};
  for (const t of db.types.values()) {
    const row = table.find(([which]) => which.test(t.name));
    if (row && t.num('Population_Value', 0) > 1) out[t.name] = { Population_Value: row[1] };
  }
  return out;
}
/**
 * Decision 411: a super star destroyer's picture on a battle's mini-map, as a share of the map. The mod's Viscount took 0.6, twice the
 * longer Executor's, and covered half the map; its Subjugators, half an Executor's length, took 0.4.
 */
export const RADAR_SIZES = [
  [/^(Viscount_|War_Mon_Mothma_Viscount|War_Viscount_Hunter)/i, 0.27],
  [/^(Subjugator_|War_Tyber_Zann_Subjugator)/i, 0.22]
];
/** RADAR_SIZES by type name, for ships that have a picture there. */
export function radarSizes(db, table = RADAR_SIZES) {
  const out = {};
  for (const t of db.types.values()) {
    const row = table.find(([which]) => which.test(t.name));
    if (row && t.has('Radar_Icon_Name')) out[t.name] = { Radar_Icon_Size: `${row[1]} ${row[1]}` };
  }
  return out;
}
/** HULL_CURVE by type name, for the same ships. */
export function curveHulls(db, table = HULL_CURVE) {
  const out = {};
  for (const t of db.types.values()) {
    const row = table.find(([which]) => which.test(t.name));
    if (row && t.num('Population_Value', 0) > 1 && t.num('Tactical_Health', 0) > 0) out[t.name] = row[1];
  }
  return out;
}

/** The war's values, by type name (property names as in the mod's XML). */
export const WAR_TYPES = {
  // decision 111
  ...MEGA_CAPS,
  Assertor_Super_Star_Destroyer: {
    ...MEGA_CAPS.Assertor_Super_Star_Destroyer,
    Tech_Level: 3,
    Build_Cost_Credits: 200000, // decision 366
    Build_Time_Seconds: 300
  },
  Assertor_Super_Star_Destroyer_GE: { Tech_Level: 3, Build_Cost_Credits: 200000, Build_Time_Seconds: 300 },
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
    ...mega(2),
    Affiliation: 'CSA',
    Required_Special_Structures: 'GC_Shipyard_CSA | IW_Shipyard_CSA',
    Required_Planets: 'Bonadan_GC, Etti_IV_GC, Ringo_Vinda_GC, Rendili_GC, Rothana_GC, Allanteen_GC'
  },
  // decision 252: one at a time; from era 2 (decision 258); half its first price since decision 421. PROVISIONAL
  War_Mass_Shadow_Generator: { Tech_Level: 2, Build_Cost_Credits: 50000, Build_Time_Seconds: 300, Build_Limit_Current_Per_Player: 1 },
  // decision 256: whoever of its five factions holds Raxus; cheaper for two of them (heroshipdata.js REAPER.price). PROVISIONAL
  War_Dark_Reaper: { Tech_Level: 2, Build_Cost_Credits: 100000, Build_Time_Seconds: 300, Build_Limit_Current_Per_Player: 1 },
  // decision 246: a rare flagship; its guns do about three times the Allegiance's damage. Tech 4, not 5:
  // the campaign stops the Sith at 4, so they could never build it
  Resurgent_TOR: { Tech_Level: 4, Build_Cost_Credits: 60000 },
  // decision 247: the Empire's, closed until DARK_EMPIRE_TYPES; set here too, for a new war after one that had them
  War_Xyston_E: { Tech_Level: 99 },
  War_Resurgent_E: { Tech_Level: 99 },
  Black_Squadron: VADER,
  TIE_Advanced: VADER,
  Black_TIE_Fighter: { Text_ID: 'TEXT_HERO_BLACK_SQUADRON', Encyclopedia_Text: 'TEXT_HEROUNIT_BLACK_SQUADRON' }, // else they follow Vader's
  // decision 318: heroes' ships the mod rates or builds far below the same hull. PROVISIONAL
  Devastator_Star_Destroyer: { AI_Combat_Power: 12500 },
  Star_Jewel: { AI_Combat_Power: 2300 },
  Wild_Karrde_Unit: { AI_Combat_Power: 1350 }, // and herocraft.js's share on top
  ...WAR_HULLS,
  Sabaoth_Destroyer_CIS: { Tech_Level: 99 }, // decision 473: the CIS builds the Dissident instead; those it has or has on order stay
  Gorgon_Star_Destroyer_II: { Tech_Level: 99 }, // decision 440: Admiral Daala's; she comes with it, and nobody buys one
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
 * Assertor's and the Viscount's hardpoints belong to their own variants alone, so no other ship changes.
 */
export const WAR_WEAPONS = {
  Assertor_Super_Star_Destroyer: { range: 1.2, rate: 1.1 },
  Viscount_Star_Defender_RA: { rate: 1 / 3 } // decision 368's two thirds, halved by 378; every version of her shares these guns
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
export const CACHES = ['_raw', '_num', '_list', '_bool', '_levels', '_cat'];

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
  if (db.text) warTexts(db); // the words some of them use are ours
  return done;
}

const hulled = new WeakSet();
/** WAR_HULLS, MEGA_POPS, HULL_CURVE and RADAR_SIZES, once for the loaded data. */
export function applyWarHulls(db) {
  if (hulled.has(db)) return [];
  hulled.add(db);
  return [WAR_HULLS, megaPops(db), curveHulls(db), radarSizes(db)].flatMap(values => applyWarTypes(db, values));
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
