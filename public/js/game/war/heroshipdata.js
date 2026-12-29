// Galactic War fork (GPL-3.0-or-later): the leaders' and admirals' ships by era (DESIGN.md §4.3.3, decisions 55 and 187).
//
// Remake has a hero version of some of these hulls (the Accuser, Admonitor, Home One, Merciless, Executrix, Piett's
// Executor). The rest are made here when the data loads: a variant of the mod's own hull carrying the hero's name,
// portrait and passive bonuses. They exist wherever the data is loaded (page, battle thread, servers), so a save or a
// battle can always name them; nothing can build them, and outside a war nothing uses them.
//
// Imports only what has no imports of its own: gamedata.js loads this.
import { addCarrier, addCarrierParts } from './carrierdata.js';
import { addCisFleet, addCisParts } from './cisfleet.js';
import { addDreadnoughts, addDreadnoughtParts } from './dreadnoughtdata.js';
import { addVong, addVongParts } from './vongdata.js';
import { addCisShips } from './cisships.js';
import { describeAs, describeShip, figure, percent } from './warcards.js';

/** Decision 438: what the Darksaber adds to the damage of the Consortium's Mandalorian ships in a battle Maul is in. PROVISIONAL. */
export const DARKSABER = {
  damage: 0.15,
  ships: ['War_Maul_Kandosii', 'War_Maul_Keldabe', 'Kedalbe_Battleship_CU', 'Kandosii_U', 'Kyramud_U', 'Jehavey_U', 'Crusader_Gunship_CU']
};
function maul() {
  return {
    icon: 'WAR_CARD_MAUL.PNG',
    text: 'Darth Maul',
    about: `Once a Sith apprentice, then lord of the crime syndicates. He won the Darksaber in single combat, and with it a claim to rule Mandalore. While he is in a battle, the Consortium's Mandalorian ships deal ${percent(DARKSABER.damage)} more damage. The clans want the saber back.`,
    gives: { Damage_Bonus_Percentage: DARKSABER.damage, Applicable_Unit_Types: DARKSABER.ships.join(', ') }
  };
}

/**
 * Decision 439: Asajj Ventress's cloak (the engine's own STEALTH, on a hull that has none) and what follows it (ambush.js): for `volley`
 * seconds after it drops her guns do `damage` times their damage, and all of them are loaded. PROVISIONAL.
 */
export const AMBUSH = { type: 'War_Ventress_Sabaoth', seconds: 45, recharge: 90, volley: 5, damage: 3 };
/** Decision 439: how many jumps from Ahsoka Tano the Rebels see enemy fleets (fulcrum.js). PROVISIONAL. */
export const FULCRUM = { jumps: 1 };
/** Decision 440: how much faster his side's retreat countdown runs with Gilad Pellaeon in the battle (herobattle.js). PROVISIONAL. */
export const ORDERLY = { pace: 2 };
/** Decision 440: what Natasi Daala's side's ships within `reach` of her deal more while the enemy's fleet is `odds` times theirs. PROVISIONAL. */
export const RECKLESS = { damage: 0.25, reach: 3000, odds: 1.2 };
/** Decision 440: General Kalani: `step` more damage for his side's ships within `reach` for each `every` seconds the battle has lasted. PROVISIONAL. */
export const ANALYSIS = { step: 0.02, every: 30, most: 0.2, reach: 3000 };
/** Whose guns do more to whose ship (passives.js), by the names of HERO_SHIPS; `types`: ships of a hero it doesn't have. PROVISIONAL. */
export const FEUDS = {
  bokatan: { hero: 'maul', damage: 2, chase: true }, // decision 440
  lumiya: { hero: 'luke', types: ['Luke_Skywalker_X_Wing', 'Luke_XWing'], damage: 3 } // decision 441
};
/** Decision 440: Gallandro's contract (contract.js), in galactic seconds. PROVISIONAL. */
export const CONTRACT = {
  every: 10, // between looks
  lasts: 900,
  rest: 600, // before the next one
  spared: 2400, // before the same target again
  fades: 600, // what a target has done to the CSA counts half after so long
  least: 5000 // what it must have cost them as it counts now, in the AI's measure of ships: a Star Destroyer is 2,000
};
/** Decision 441: Lando Calrissian's fleet passes one enemy world on its way to an attack, once in so many galactic seconds (ai/heroplans.js). PROVISIONAL. */
export const BOLD = { every: 480 };
/** Decision 441: how much more Lumiya's fleet wants a world that Luke is at (ai/heroplans.js). PROVISIONAL. */
export const HUNTS_LUKE = 3;
/**
 * Decision 441: Teneniel Djo's Spell of Storm (storm.js), at a place: `charge` seconds in which everyone can see where, then `hold`
 * seconds of storm. It takes no sides. PROVISIONAL.
 */
export const STORM = {
  kind: 'SPELL_OF_STORM',
  range: 4000,
  radius: 1100,
  charge: 6,
  hold: 20,
  recharge: 120,
  slow: 0.4, // ships' speed inside
  craft: 0.5, // and the damage of the fighters still in it
  wind: 260, // units a second that fighters are blown outward, and
  swirl: 160, // round the middle
  about:
    'Calls a storm at a place you choose, marked for all to see for 6 seconds. For 20 seconds ships in it crawl at 40% of their speed, and fighters are blown out of it and do half their damage. It hurts nobody, but it takes no sides. It ends if her ship is destroyed.'
};
/**
 * Decision 441: Kyp Durron's Force Strike (forcestrike.js), on one enemy ship. The `most`th within `window` seconds is one too many:
 * it hits every ship within `radius` of the target, and he can't do it again for `spent` seconds. PROVISIONAL.
 */
export const STRIKE = {
  kind: 'FORCE_STRIKE',
  range: 1800,
  charge: 1.5,
  damage: 8000,
  share: 0.4, // of its hull, the most a hero, a player's ship or a mega ship loses, and never the last of it
  recharge: 25,
  most: 3,
  window: 120,
  radius: 900,
  spent: 120,
  about:
    'Hits one enemy ship for 8,000 damage. Each strike draws him toward the dark side: the third within two minutes hits every ship around the target, friend or foe, and he can’t strike again for two minutes. Waiting calms him.'
};
const minutes = s => `${s / 60} minutes`;
const times = n => ({ 2: 'double', 3: 'triple' })[n] || n + ' times the';
/** From one use of an ability to the next: it recharges once it is over. */
const cycle = w => w.lasts + w.recharge;
/** A weapon of the war's with its words, made of its own numbers. */
const told = (w, about) => ({ ...w, about: about(w) });
/**
 * Decision 317: how long a lost hero is gone, by the ship they fly, the same for every faction (seconds): fighters and ships
 * up to a frigate, destroyers and capital ships, the heaviest. The three leaders who keep out of the fighting (Palpatine, Mon Mothma, Kalani) have their own, and Durge, whom nothing kills for long.
 * Heroes the mod's story brings back go by the same (heroships.js heroWait). PROVISIONAL.
 */
export const HERO_BACK = { light: 600, warship: 900, heavy: 1200, leader: 300, durge: 180 };
/** Decision 464: HK-47's Assassination Protocol (droids.js): his own guns' `damage` to the one ship he has marked, for `lasts` seconds. PROVISIONAL. */
export const PROTOCOL = told(
  { kind: 'ASSASSINATION_PROTOCOL', range: 5000, lasts: 40, recharge: 80, damage: 3 },
  P =>
    `Marks one enemy hero’s or commander’s ship within ${figure(P.range)}, for all to see. For ${P.lasts} seconds this ship’s own guns deal ${times(P.damage)} damage to it. Nobody else can be marked.`
);
/** Decision 464: N-K Necrosis's Boarding Party (droids.js): how many hard points it takes out for `lasts` seconds, and of a mega ship. PROVISIONAL. */
export const BOARDING = told(
  { kind: 'BOARDING_PARTY', range: 1500, lasts: 30, recharge: 60, parts: 1, mega: 3 },
  B =>
    `Droids board one enemy ship within ${figure(B.range)} and knock out a working hard point for ${B.lasts} seconds: the one this ship was ordered to attack, or else a shield generator, an engine or its strongest gun, in that order. A gun falls silent; a shield generator or engine works as badly as a crippled one. A mega ship loses ${B.mega}. Nothing is destroyed, and a ship always keeps its last gun.`
);
/** Decision 464: IG-88's Override (droids.js): one ship's guns are silent for `lasts` seconds; `mega`: of a mega ship, a superweapon or a station, one gun in so many. PROVISIONAL. */
export const OVERRIDE = told(
  { kind: 'OVERRIDE', range: 1500, lasts: 8, recharge: 52, mega: 3 },
  O =>
    `The guns of one enemy ship within ${figure(O.range)} fall silent for ${O.lasts} seconds. Mega ships, superweapons and stations resist: only one gun in ${O.mega} falls silent.`
);

function kalani() {
  const A = ANALYSIS;
  return {
    icon: 'WAR_CARD_KALANI.PNG',
    text: 'General Kalani',
    about: `A super tactical droid that never accepted the end of the Clone Wars. Analysis: the longer a battle lasts, the better it reads the enemy. Its side's ships near it deal ${percent(A.step)} more damage for every ${A.every} seconds of battle, up to ${percent(A.most)}.`
  };
}

/** The voices of a fighter, for one on another's hull. */
const VOICES = ['Select', 'Move', 'Fleet_Move', 'Attack', 'Guard', 'Assist_Move', 'Assist_Attack', 'Health_Low_Warning']
  .concat([
    'Health_Critical_Warning',
    'Unit_Lost',
    'Ambient_Moving',
    'Engine_Idle_Loop',
    'Engine_Moving_Loop',
    'Engine_Cinematic_Focus_Loop'
  ])
  .map(k => 'SFXEvent_' + k);

/** Decision 465: Mar Tuuk (study.js, separatists.js): `step` more damage for each battle he has fought against a side, up to `most`; `least`: the population that side has to lose in one that counts. PROVISIONAL. */
export const STUDY = { step: 0.03, most: 0.15, least: 25 };
export const studied = n => Math.min(STUDY.most, n * STUDY.step);
export const tuukAbout = (known = '') =>
  `The Neimoidian captain who got away from Ryloth, and learned from it. Study the Enemy: for every battle he has fought against a side and come out of, CIS ships in a battle with him deal ${percent(STUDY.step)} more damage to that side, up to ${percent(STUDY.most)}. A battle counts if he was in it and that side lost ships worth ${STUDY.least} population. What he has learned stays, even if his ship is lost.${known ? ` So far: ${known}.` : ''}`;
/** Decision 465: Whorm Loathsom's Theatre Shield (separatists.js); `auto`: what it adds to his power in a battle nobody fights, `when`: when the computer raises it. PROVISIONAL. */
export const THEATRE = told(
  { kind: 'THEATRE_SHIELD', radius: 1800, lasts: 45, recharge: 90, strength: 50000, auto: 0.5, when: { hit: 2, pop: 30 } },
  T =>
    `For ${T.lasts} seconds a field that reaches ${figure(T.radius)} from this ship takes the damage that shots from outside would do to it and to friendly ships inside, until it has taken ${figure(T.strength)}. Enemies inside the field shoot freely.`
);
/** Decision 465: Durge (separatists.js): the share of hull and of each hard point mended a second, a fraction `slowed` of it while he loses more than `heavy` of hull and shields a second; `every` so many seconds without such fire one lost hard point is back, with `grown` of its health. `auto` as above. PROVISIONAL. */
export const REGEN = { hull: 0.01, every: 15, grown: 0.3, heavy: 0.03, slowed: 0.5, auto: 0.25 };
/** Decision 465: Avi Singh (envoy.js), in galactic seconds: how many jumps his voice reaches, what the worlds earn more, how long winning one takes, the wait after it, and after talks that failed. `early`: the computer sends him that long before. PROVISIONAL. */
export const RAXUS = { reach: 2, income: 0.2, stay: 300, rest: 2400, again: 600, early: 120 };

/** No voice, for a droid on a pilot's hull. */
const MUTE = Object.fromEntries(VOICES.filter(k => !k.includes('Engine')).map(k => [k, '']));

/** An ability of ours for a hull (`uses`). */
const weapon = w => ({ Type: w.kind, Recharge_Seconds: w.recharge, Expiration_Seconds: w.lasts, Effective_Radius: w.range });

/** The same on any hull he is given. */
function necrosis() {
  const B = BOARDING;
  return {
    uses: weapon(B),
    icon: 'i_button_CIS_Grievous2.tga',
    text: 'N-K Necrosis',
    about: `Built on Mustafar in General Grievous's image, with his four arms and his hatred. It carries out his last orders still. Boarding party: every ${cycle(B)} seconds its droids can board a nearby enemy ship and knock out one hard point for ${B.lasts} seconds, or ${B.mega} of a mega ship's. Then it works again.`
  };
}

/** Made types: the hull each is a variant of, and the mod's hero ship it takes name, portrait and bonuses from.
 * `icon`: its portrait, one of ours (warcards.js) or of the mod's own. `like`: what it takes from `from` besides (its looks); `set`: values of our own; `uses`: an ability of the engine's that the hull lacks (`alone`: in place of the hull's own). */
export const HERO_HULLS = {
  War_Palpatine_Star_Destroyer: { hull: 'Star_Destroyer', from: 'Palpatine' },
  War_Palpatine_Assertor: { hull: 'Assertor_Super_Star_Destroyer', from: 'Palpatine' },
  War_Palpatine_Eclipse_II: { hull: 'Eclipse_Star_Dreadnought', from: 'Palpatine' },
  War_Tarkin_Star_Destroyer_II: { hull: 'Star_Destroyer_II', from: 'Executrix_Star_Destroyer' },
  War_Krennic_Star_Destroyer: {
    hull: 'Star_Destroyer',
    from: 'Aspiration',
    text: 'Director Krennic',
    about:
      'Orson Krennic, Director of Advanced Weapons Research, who drove the Death Star to completion. He commands from a Star Destroyer of his own.'
  },
  War_Harkov_Star_Destroyer: {
    hull: 'Star_Destroyer',
    from: 'VSD_Protector',
    text: 'Admiral Harkov',
    about: 'An Imperial admiral with an eye on his own fortunes. His loyalty goes as far as his next promotion.'
  },
  War_Mon_Mothma_MC80: { hull: 'MC80_Star_Cruiser_RA', from: 'Mon_Mothma' },
  War_Mon_Mothma_Viscount: { hull: 'Viscount_Star_Defender_RA', from: 'Mon_Mothma' },
  War_Tyber_Zann_Vengeance: { hull: 'Vengeance_Destroyer_CU', from: 'Tyber_Zann_The_Merciless', textFrom: 'Tyber_Zann_Javelin' },
  War_Tyber_Zann_Consortium: { hull: 'War_Consortium_Dreadnought_CU', from: 'Tyber_Zann_The_Merciless', textFrom: 'Tyber_Zann_Javelin' },
  // (his in a war saved before decision 320)
  War_Tyber_Zann_Subjugator: { hull: 'Subjugator_Zann_CU', from: 'Tyber_Zann_The_Merciless', textFrom: 'Tyber_Zann_Javelin' },
  War_Tyber_Zann_Eclipse: { hull: 'Eclipse_Star_Dreadnought', from: 'Tyber_Zann_The_Merciless', textFrom: 'Tyber_Zann_Javelin' },
  // decision 438: no hero of the mod's; `gives` is his own
  War_Maul_Kandosii: { hull: 'Kandosii_U', from: 'Tyber_Zann_The_Merciless', ...maul() },
  War_Maul_Keldabe: { hull: 'Kedalbe_Battleship_CU', from: 'Tyber_Zann_The_Merciless', ...maul() },
  // decision 439: no hero ships of the mod's
  War_Ventress_Sabaoth: {
    hull: 'Sabaoth_Destroyer_CIS',
    from: 'Sabaoth_Destroyer_CIS',
    icon: 'WAR_CARD_VENTRESS.PNG',
    text: 'Asajj Ventress',
    about: `Once Count Dooku's assassin, now back among those who follow the dark side. Her ship can cloak for ${AMBUSH.seconds} seconds. It can't fire while it is cloaked, but for ${AMBUSH.volley} seconds after the cloak drops its guns deal ${times(AMBUSH.damage)} damage.`,
    uses: {
      Type: 'STEALTH',
      Expiration_Seconds: AMBUSH.seconds,
      Recharge_Seconds: AMBUSH.recharge,
      Alternate_Icon_Name: 'i_sa_stealth.tga',
      SFXEvent_GUI_Unit_Ability_Activated: 'Unit_Cloaking' // (a sound, not a voice)
    },
    usesName: 'Ambush',
    usesText: `The ship cloaks for up to ${AMBUSH.seconds} seconds and can't fire. Use it again to drop the cloak: for ${AMBUSH.volley} seconds the guns deal ${times(AMBUSH.damage)} damage.`
  },
  // (the hull is Yoda's fighter, which no war has: a fighter that flies alone. All that shows is the plain Eta-2's)
  War_Ahsoka_Eta_2: {
    hull: 'Yoda_Eta_2_Actis_Interceptor',
    from: 'ETA_2',
    like: ['Space_Model_Name', 'Scale_Factor', 'HardPoints'],
    set: { Population_Value: 5 },
    icon: 'WAR_CARD_AHSOKA.PNG',
    text: 'Ahsoka Tano (Fulcrum)',
    about: `Anakin Skywalker's apprentice, who walked away from the Jedi. As Fulcrum she is the Rebellion's eyes. The Rebels see enemy fleets within ${FULCRUM.jumps === 1 ? 'one jump' : FULCRUM.jumps + ' jumps'} of her on the galaxy map.`
  },
  // decision 440. The Chimaera, the Gorgon and the Widow's Wail are the mod's own, which no war had
  War_Pellaeon_Chimaera: {
    hull: 'Chimaera',
    from: 'Chimaera',
    text: 'Gilad Pellaeon (Chimaera)',
    about: `Thrawn's flag captain, and the officer who kept the fleet together after him. Orderly withdrawal: while he is in a battle, his side's retreat countdown takes ${ORDERLY.pace === 2 ? 'half the time' : `1/${ORDERLY.pace} of the time`}.`
  },
  War_Daala_Gorgon: {
    hull: 'Gorgon_Star_Destroyer_II',
    from: 'Gorgon_Star_Destroyer_II',
    icon: 'i_button_Daala.tga',
    set: { AI_Combat_Power: 15000 }, // (the mod says 2,250, for a ship of the Imperial-II's class)
    text: 'Natasi Daala (Gorgon)',
    about: `Tarkin's admiral, hidden for years at the Maw. She has never backed away from bad odds. Reckless: while the enemy has the larger fleet in a battle, her side's ships near her deal ${percent(RECKLESS.damage)} more damage.`
  },
  War_Gallandro_Widow: {
    hull: 'Widow',
    from: 'Widow',
    icon: 'WAR_CARD_GALLANDRO.PNG',
    text: 'Gallandro (Widow’s Wail)',
    about: `The fastest gun in the Corporate Sector, on the Authority's payroll. Contract: he takes a public contract on the enemy hero or commander whose fleets have cost the CSA the most ships lately, and hunts that target with his fleet. A contract lasts until the target's ship is destroyed, or ${minutes(CONTRACT.lasts)}.`
  },
  War_Bokatan_Kandosii: {
    hull: 'Kandosii_M',
    from: 'Kandosii_M',
    icon: 'WAR_CARD_BOKATAN.PNG',
    text: 'Bo-Katan Kryze',
    about: `Heir to House Kryze, and a leader of the Nite Owls. She wants the Darksaber back from Darth Maul. In battle her guns deal ${times(FEUDS.bokatan.damage)} damage to his ship. If the clans call a crusade against him, she leads one of its fleets.`
  },
  War_Kalani_Recusant: { hull: 'Recusant_Destroyer_CIS', from: 'Recusant_Destroyer_CIS', ...kalani() },
  War_Kalani_Providence: { hull: 'Providence_Destroyer_CIS', from: 'Providence_Destroyer_CIS', ...kalani() },
  // decision 441
  War_Lando_Assault_Frigate: {
    hull: 'Assault_Frigate_Mark_II_RA',
    from: 'Assault_Frigate_Mark_II_RA',
    icon: 'WAR_CARD_LANDO.PNG',
    text: 'Lando Calrissian',
    about: `Gambler, baron of Cloud City, general of the Alliance. Bold manoeuvre: when the computer leads his fleet, every ${minutes(BOLD.every)} it can slip past one enemy world to attack a world behind it.`
  },
  War_Teneniel_Battledragon: {
    hull: 'Battledragon_H',
    from: 'Battledragon_H',
    uses: {
      Type: STORM.kind,
      Recharge_Seconds: STORM.recharge,
      Expiration_Seconds: STORM.charge + STORM.hold,
      Effective_Radius: STORM.range
    },
    icon: 'WAR_CARD_TENENIEL.PNG',
    text: 'Teneniel Djo',
    about: `A witch of Dathomir who became queen of the Hapans. Spell of Storm: in battle she calls a storm at a place everyone can see. For ${STORM.hold} seconds ships in it are slowed to ${percent(STORM.slow)} of their speed, and fighters are scattered. It takes no sides.`
  },
  War_Lumiya_Centurion: {
    hull: 'Centurion_Battlecruiser_TOR',
    from: 'Centurion_Battlecruiser_TOR',
    icon: 'WAR_CARD_LUMIYA.PNG',
    text: 'Lumiya',
    about: `Once Shira Brie, Vader's agent and Luke Skywalker's comrade. Now the Dark Lady of the Sith. Her fleet goes where Luke is when it can, and in battle her guns deal ${times(FEUDS.lumiya.damage)} damage to his ship.`
  },
  // (the hull is the one Ahsoka's has: a fighter that flies alone. What shows and what is heard is the X-wing's)
  War_Kyp_X_Wing: {
    hull: 'Yoda_Eta_2_Actis_Interceptor',
    from: 'X_Wing',
    like: ['Space_Model_Name', 'Scale_Factor', 'HardPoints', ...VOICES],
    set: { Population_Value: 5 },
    uses: { Type: STRIKE.kind, Recharge_Seconds: STRIKE.recharge, Expiration_Seconds: STRIKE.charge + 1, Effective_Radius: STRIKE.range },
    icon: 'WAR_CARD_KYP.PNG',
    text: 'Kyp Durron',
    about: `The strongest and most reckless of Luke's students. Force strike: every ${STRIKE.recharge} seconds he can hit one ship for ${figure(STRIKE.damage)} damage. Each strike draws him toward the dark side. The third within ${minutes(STRIKE.window)} hits every ship around the target, friend or foe, and he can't strike again for ${minutes(STRIKE.spent)}.`
  },
  // decision 464. (the hull is the one Ahsoka's has; what shows is the Aurek's, a fighter of the Old Republic)
  War_HK47_Aurek: {
    hull: 'Yoda_Eta_2_Actis_Interceptor',
    from: 'Aurek',
    like: ['Space_Model_Name', 'Scale_Factor', ...VOICES],
    // (the Aurek's own guns miss whatever is as small and quick as a hero's fighter)
    set: { Population_Value: 5, Is_Super_Weapon_Killer: 'No', HardPoints: 'HP_IG2000_R_HL, HP_IG2000_IC', ...MUTE },
    uses: weapon(PROTOCOL),
    icon: 'WAR_CARD_HK47.PNG',
    text: 'HK-47',
    about: `An assassin droid of the Old Republic, found on Mustafar and still proud of his work. Assassination Protocol: every ${minutes(cycle(PROTOCOL))} he can mark one enemy hero's or commander's ship, for all to see. For ${PROTOCOL.lasts} seconds his own guns deal ${times(PROTOCOL.damage)} damage to it. “Statement: it is nothing personal, meatbag.”`
  },
  War_Necrosis_Providence: { hull: 'Providence_Destroyer_CIS', from: 'Providence_Destroyer_CIS', ...necrosis() },
  War_Necrosis_Intransigent: { hull: 'War_Intransigent_CIS', from: 'War_Intransigent_CIS', ...necrosis() },
  // (the mod's own ship, which it files under the Underworld and no war has)
  War_IG88_IG_2000: {
    hull: 'IG_88_IG_2000',
    from: 'IG_88_IG_2000',
    set: { Lua_Script: '' },
    uses: weapon(OVERRIDE),
    alone: true,
    text: 'IG-88 (IG-2000)',
    about: `An assassin droid that killed its makers within a minute of waking, and has hunted the living since. It serves the Separatists for as long as that brings its droid revolution nearer. Override: every ${cycle(OVERRIDE)} seconds it can silence the guns of one enemy ship for ${OVERRIDE.lasts} seconds. Mega ships, superweapons and stations resist: only one gun in ${OVERRIDE.mega} falls silent. It can also destroy Death Stars.`
  },
  // decision 465
  War_Tuuk_Providence: {
    hull: 'Providence_Destroyer_CIS',
    from: 'Providence_Destroyer_CIS',
    icon: 'WAR_CARD_TUUK.PNG',
    text: 'Captain Mar Tuuk',
    about: tuukAbout()
  },
  War_Loathsom_Munificent: {
    hull: 'Munificent_Frigate_CIS',
    from: 'Munificent_Frigate_CIS',
    set: { Population_Value: 14, Tactical_Health: 40000, Shield_Points: 32000 },
    uses: weapon(THEATRE),
    icon: 'WAR_CARD_LOATHSOM.PNG',
    text: 'General Whorm Loathsom',
    about: `The Kerkoiden general who laid siege to Christophsis, broken out of an Imperial prison. Theatre Shield: he can raise a field round his ship for ${THEATRE.lasts} seconds, and again ${THEATRE.recharge} seconds after it is gone. It takes the damage that shots from outside would do to friendly ships inside, until it has taken ${figure(THEATRE.strength)}. Enemies who fly inside shoot freely.`
  },
  War_Durge_Munificent: {
    hull: 'Munificent_Frigate_CIS', // (a Geonosian Cruiser has no hard points that can be lost)
    from: 'Munificent_Frigate_CIS',
    icon: 'WAR_CARD_DURGE.PNG',
    text: 'Durge',
    about: `A Gen'Dai bounty hunter, two thousand years old and very hard to kill. Regeneration: his ship mends ${percent(REGEN.hull)} of its hull and hard points a second, even in battle, and every ${REGEN.every} seconds a lost hard point grows back. Under heavy fire it mends at ${percent(REGEN.slowed)} of that rate, and no hard point comes back. If he is destroyed, he is back in ${minutes(HERO_BACK.durge)}, not the usual ${HERO_BACK.light / 60}.`
  },
  War_Singh_Tariff: {
    hull: 'War_TF_Carrier_CIS',
    from: 'War_TF_Carrier_CIS',
    icon: 'WAR_CARD_SINGH.PNG',
    text: 'Senator Avi Singh',
    about: `The Senator of Raxus, who refused to bow to the Empire. Voice of Raxus: CIS worlds within ${RAXUS.reach} jumps of him earn ${percent(RAXUS.income)} more. If he stays ${minutes(RAXUS.stay)} at a CIS world next to an Independent one, that world joins the CIS with its station and ships. Everyone is told when he begins, and a battle at either world stops him. Then he rests for ${minutes(RAXUS.rest)}. He never wins over a capital.`
  },
  War_Wedge_Lusankya: {
    hull: 'Executor_Star_Dreadnought_Lusankya',
    from: 'Rogue_1',
    text: 'Wedge Antilles',
    about: 'TEXT_SPACEUNIT_LUSANKA_DESC'
  },
  // (his fighters keep a hero's strength only while every squadron flying them has a name that starts like his: herocraft.js)
  Black_Squadron_War_Anakin: {
    tag: 'Squadron',
    hull: 'Black_Squadron',
    from: 'Black_Squadron',
    icon: 'WAR_CARD_ANAKIN.PNG',
    text: 'Anakin Skywalker',
    about:
      'Luke would not leave the second Death Star without his father. Darth Vader is gone; the man who flew from the wreck fights beside his son.'
  }
};

/** A ship from era `n` on. */
const late = (n, ship) => [1, 2, 3, 4, 5].map(era => (era < n ? null : ship));
/** The combat rating from which a ship counts as one of the heaviest, besides the mega ships. */
export const HEAVY_POWER = 18000;

/**
 * Each hero: the ship per era (null: not here yet), every other type the mod or an older war may have them in, and how
 * long they are gone once lost (HERO_BACK). `prize`: a ship for good once the faction holds a world in an era,
 * or once something has happened in the war (`when`, a key of `ai.ending`; not if `unless`, another, has too). `reborn`: they die then, and come back in it at
 * that world at once. `ends`: gone for good once that has happened (a key of `ai.ending`). `only`: nobody else may have one of its ships.
 */
export const HERO_SHIPS = [
  {
    hero: 'palpatine',
    faction: 'Empire',
    ships: [
      'War_Palpatine_Star_Destroyer',
      'War_Palpatine_Star_Destroyer',
      'War_Palpatine_Assertor',
      'War_Palpatine_Assertor',
      'War_Palpatine_Assertor'
    ],
    was: ['Palpatine'],
    back: HERO_BACK.leader,
    prize: { when: 'dark', ship: 'War_Palpatine_Eclipse_II', reborn: 'Byss_GC' } // decisions 71, 115 and 195
  },
  {
    hero: 'tarkin',
    faction: 'Empire',
    ships: [
      'Executrix_Star_Destroyer',
      'Executrix_Star_Destroyer',
      'War_Tarkin_Star_Destroyer_II',
      'War_Tarkin_Star_Destroyer_II',
      'War_Tarkin_Star_Destroyer_II'
    ],
    was: ['Havelon'],
    back: HERO_BACK.warship,
    ends: 'tarkin' // aboard the first Death Star, and lost with it (decision 230)
  },
  {
    hero: 'piett',
    faction: 'Empire',
    ships: ['Accuser_Star_Destroyer', 'Accuser_Star_Destroyer', 'Accuser_Star_Destroyer', 'Piett_Executor', 'Piett_Executor'],
    was: ['Piett_Procursator', 'Piett_Procursator_GE'],
    back: HERO_BACK.heavy
  },
  {
    hero: 'thrawn',
    faction: 'Empire',
    ships: [
      null,
      'Admonitor_Star_Destroyer_II',
      'Admonitor_Star_Destroyer_II',
      'Admonitor_Star_Destroyer_II',
      'Admonitor_Star_Destroyer_II'
    ],
    was: ['Strikefast', 'Admonitor_Star_Destroyer_II_GE'],
    back: HERO_BACK.warship
  },
  // aboard the second Death Star, and lost with it (decision 231), unless he turns
  { hero: 'vader', faction: 'Empire', ships: Array(5).fill('Black_Squadron'), was: [], back: HERO_BACK.light, ends: 'vader' },
  {
    hero: 'anakin',
    faction: 'RebelAlliance',
    ships: Array(5).fill(null),
    was: [],
    back: HERO_BACK.light,
    prize: { when: 'redeemed', ship: 'Black_Squadron_War_Anakin' }
  },
  { hero: 'krennic', faction: 'Empire', ships: Array(5).fill('War_Krennic_Star_Destroyer'), was: ['Aspiration'], back: HERO_BACK.warship },
  { hero: 'harkov', faction: 'Empire', ships: Array(5).fill('War_Harkov_Star_Destroyer'), was: ['VSD_Protector'], back: HERO_BACK.warship },
  {
    hero: 'mothma',
    faction: 'RebelAlliance',
    ships: ['War_Mon_Mothma_MC80', 'War_Mon_Mothma_MC80', 'War_Mon_Mothma_MC80', 'War_Mon_Mothma_Viscount', 'War_Mon_Mothma_Viscount'],
    was: ['Mon_Mothma'],
    back: HERO_BACK.leader
  },
  {
    hero: 'ackbar',
    faction: 'RebelAlliance',
    ships: [null, 'Home_One', 'Home_One', 'Home_One', 'Home_One'],
    was: ['Ackbar_Wingless', 'Ackbar_Wingless_RA'],
    back: HERO_BACK.heavy
  },
  {
    hero: 'zann',
    faction: 'CriminalUnderworld',
    ships: [
      // decision 316
      'War_Tyber_Zann_Vengeance',
      'War_Tyber_Zann_Vengeance',
      'Tyber_Zann_The_Merciless',
      'Tyber_Zann_The_Merciless',
      'War_Tyber_Zann_Consortium'
    ],
    was: ['War_Tyber_Zann_Subjugator', 'Tyber_Zann_Javelin', 'Tyber_Zann_Interceptor-IV'],
    back: HERO_BACK.heavy, // for what he flies in the end (the owner)
    prize: { from: 5, world: 'Kuat_GC', ship: 'War_Tyber_Zann_Eclipse' } // decision 92
  },
  {
    // decision 438. Lost to the Mandalorians in their Crusade (crusade.js), he is gone for good
    hero: 'maul',
    faction: 'CriminalUnderworld',
    ships: [null, 'War_Maul_Kandosii', 'War_Maul_Keldabe', 'War_Maul_Keldabe', 'War_Maul_Keldabe'],
    was: [],
    back: HERO_BACK.heavy,
    ends: 'maul'
  },
  // decision 439; with the Sith since 463
  {
    hero: 'ventress',
    faction: 'Sith',
    ships: [null, ...Array(4).fill('War_Ventress_Sabaoth')],
    was: [],
    back: HERO_BACK.warship
  },
  {
    hero: 'ahsoka',
    faction: 'RebelAlliance',
    ships: [null, ...Array(4).fill('War_Ahsoka_Eta_2')],
    was: [],
    back: HERO_BACK.light
  },
  // decision 440
  {
    hero: 'pellaeon',
    faction: 'Empire',
    ships: Array(5).fill(null),
    was: ['Chimaera'],
    back: HERO_BACK.warship,
    prize: { when: 'dark', ship: 'War_Pellaeon_Chimaera' }
  },
  { hero: 'daala', faction: 'Empire', ships: [null, null, null, ...Array(2).fill('War_Daala_Gorgon')], was: [], back: HERO_BACK.warship },
  { hero: 'gallandro', faction: 'CSA', ships: [null, ...Array(4).fill('War_Gallandro_Widow')], was: ['Widow'], back: HERO_BACK.light },
  {
    hero: 'bokatan',
    faction: 'Mandalorians',
    ships: [null, null, ...Array(3).fill('War_Bokatan_Kandosii')],
    was: [],
    back: HERO_BACK.warship
  },
  {
    hero: 'kalani',
    faction: 'CIS',
    ships: [...Array(2).fill('War_Kalani_Recusant'), ...Array(3).fill('War_Kalani_Providence')],
    was: [],
    back: HERO_BACK.leader
  },
  // decision 441
  { hero: 'lando', faction: 'RebelAlliance', ships: late(4, 'War_Lando_Assault_Frigate'), was: [], back: HERO_BACK.light },
  { hero: 'teneniel', faction: 'Hapan', ships: late(4, 'War_Teneniel_Battledragon'), was: [], back: HERO_BACK.warship },
  {
    // (Vader is dead, and was not brought back from the dark side)
    hero: 'lumiya',
    faction: 'Sith',
    ships: Array(5).fill(null),
    was: [],
    back: HERO_BACK.warship,
    prize: { when: 'vader', unless: 'redeemed', ship: 'War_Lumiya_Centurion' }
  },
  { hero: 'kyp', faction: 'RebelAlliance', ships: late(5, 'War_Kyp_X_Wing'), was: [], back: HERO_BACK.light },
  // decision 464
  { hero: 'hk47', faction: 'CIS', ships: late(2, 'War_HK47_Aurek'), was: [], back: HERO_BACK.light },
  {
    // decision 466: the Separatists' own Star Destroyer once they have it
    hero: 'necrosis',
    faction: 'CIS',
    ships: [null, null, 'War_Necrosis_Providence', 'War_Necrosis_Intransigent', 'War_Necrosis_Intransigent'],
    was: [],
    back: HERO_BACK.warship
  },
  { hero: 'ig88', faction: 'CIS', ships: late(4, 'War_IG88_IG_2000'), was: ['IG_88_IG_2000'], back: HERO_BACK.light, only: true },
  // decision 465
  { hero: 'avi', faction: 'CIS', ships: late(2, 'War_Singh_Tariff'), was: [], back: HERO_BACK.light },
  { hero: 'tuuk', faction: 'CIS', ships: late(3, 'War_Tuuk_Providence'), was: [], back: HERO_BACK.warship },
  { hero: 'loathsom', faction: 'CIS', ships: late(3, 'War_Loathsom_Munificent'), was: [], back: HERO_BACK.warship },
  { hero: 'durge', faction: 'CIS', ships: late(4, 'War_Durge_Munificent'), was: [], back: HERO_BACK.durge },
  {
    // with Rogue Squadron (eraheroes.js) until then, which Tycho Celchu takes over (warend.js; decisions 40 and 194)
    hero: 'wedge',
    faction: 'RebelAlliance',
    ships: Array(5).fill(null),
    was: ['Executor_Star_Dreadnought_Lusankya'],
    back: HERO_BACK.heavy,
    prize: { when: 'lusankya', ship: 'War_Wedge_Lusankya' }
  }
];

/** The mod's own ship upgrades for these heroes, and Vader's (he keeps his TIE, decision 55): switched off in a war. */
export const HERO_UPGRADES = [
  'Piett_Procursator_Upgrade',
  'Piett_Accuser_Upgrade',
  'Strikefast_Upgrade',
  'Executrix_Upgrade',
  'BLACK_SQUADRON_UPGRADE',
  'Ackbar_Upgrade',
  'Tyber_Zann_Upgrade'
].flatMap(n => [n, 'IW_' + n]);

const key = x => String(x || '').toUpperCase();
const byType = new Map();
for (const h of HERO_SHIPS) for (const n of [...h.ships, ...h.was, h.prize?.ship]) if (n) byType.set(key(n), h);

/** The hero of HERO_SHIPS a ship type carries, or null. */
export const heroOf = name => byType.get(key(name)) || null;
/** Whether a ship type is this hero's, in any era. */
export const isHeroShip = (name, hero) => heroOf(name)?.hero === hero;
const LEADERS = new Set(['palpatine', 'mothma', 'zann', 'kalani']);
/** Whether a ship type is a faction leader's own (decision 60: superlasers leave them alone). */
export const isLeaderShip = name => LEADERS.has(heroOf(name)?.hero);

const TAKEN = ['Icon_Name', 'Text_ID', 'Encyclopedia_Unit_Class', 'Encyclopedia_Text', 'GUI_Row'];
const clone = (n, over) => Object.assign(Object.create(Object.getPrototypeOf(n)), n, over);
/** A node made after the pattern of one that is there, with our own values. */
const nodeLike = (from, tag, values, attrs) =>
  clone(from, {
    tag,
    attrs,
    children: Object.entries(values).map(([k, v]) => clone(from.children[0], { tag: k, text: String(v), attrs: {}, children: [] }))
  });

/** The hero's own passive bonuses, meant for the new ship where they name the old one. Bone-bound ones need its model. */
function passives(from, name) {
  const block = from.sub('Abilities')[0];
  if (!block) return [];
  return block.children
    .filter(a => a.children.some(c => key(c.tag) === 'ACTIVATION_STYLE' && /automatic/i.test(c.text)))
    .filter(a => !a.children.some(c => key(c.tag) === 'BONE_NAMES') && !/_Attack_Ability$/i.test(a.tag))
    .map(a =>
      clone(a, {
        children: a.children.map(c =>
          key(c.tag) === 'APPLICABLE_UNIT_TYPES' && c.text.split(/[\s,|]+/).some(n => key(n) === key(from.name))
            ? clone(c, { text: name })
            : c
        )
      })
    );
}

/**
 * The Rebels' superweapon hunter (decision 201): one Viscount in a whole war, built at the Star Forge (ai/hunter.js). No
 * hero, so nothing brings it back. `prey`: its damage to superweapons and mega ships; `guard`: the damage it takes
 * (passives.js); `power`: its strength in autoresolve. PROVISIONAL numbers.
 */
export const HUNTER = {
  type: 'War_Viscount_Hunter',
  hull: 'Viscount_Star_Defender_RA',
  side: 'REBELALLIANCE',
  text: 'Dawn of Liberty',
  prey: 1.5,
  guard: 0.67,
  power: 80000 // decision 379
};
export const isHunter = name => key(name) === key(HUNTER.type);
/**
 * Whether a ship on its own counts as a superweapon killer in autoresolve (decision 229). The engine looks only at the members of
 * companies and squadrons, as its heroes travel in them; in a war they are lone ships. Set by
 * warsetup.js.
 */
let atWar = false;
export const loneKiller = type => isHunter(type.name) || (atWar && type.bool('Is_Super_Weapon_Killer'));
export const warKillers = on => (atWar = on);

/**
 * The Sith's Mass Shadow Generator (decision 252): built at Malachor V alone, deployed from a fleet it goes back to (ai/massshadow.js). Its
 * model is our own (war/warart.js). Tech 99 until the war's own values (typeoverlay.js).
 */
export const SHADOW = {
  type: 'War_Mass_Shadow_Generator',
  hull: 'Sith_Interdictor_TOR',
  side: 'SITH',
  site: 'MalachorV_GC',
  model: 'War_Mass_Shadow_Generator.ALO', // our own (tools/war-art/mass_shadow_generator.py)
  text: 'Mass Shadow Generator',
  icon: 'WAR_CARD_MASS_SHADOW_GENERATOR.PNG',
  radar: ['WAR_RADAR_MASS_SHADOW_GENERATOR.PNG', 0.05],
  // decisions 254 and 271: two and a half times the Interdictor's size, tougher and better armoured; its guns fire that much faster
  scale: 2.5,
  tough: 2.75,
  armor: 'Armor_Starship_060', // the Interdictor's is 050
  pop: 20, // and its population 11
  guns: 1.5,
  // they turn (gunturrets.js): degrees a second, how long their barrels are and how far aside each lies, in the gun's own size
  turret: [18, 6, 1.05, -1.05],
  well: 14500 // the gravity well part: crippling it stops the weapon, so it takes some doing
};

/**
 * Its weapon in battle (decision 254, shadowwell.js), at a spot rather than a ship: `charge` seconds in which everyone can see
 * where, `hold` seconds of pull, then the collapse. PROVISIONAL numbers.
 */
export const MASS_SHADOW = {
  kind: 'MASS_SHADOW',
  range: 3600,
  radius: 1100,
  clear: 150, // the spot keeps this far, past the well's edge and its own hull, from the ship itself
  charge: 12,
  hold: 8,
  recharge: 180,
  slow: 0.4, // ships' speed inside
  pull: [25, 60], // units a second toward the middle: at the edge, and in it
  craft: 2.2, // fighters are pulled this much harder
  hurt: [1.25, 0.25], // the share of its whole hull a ship loses: in the middle, and at the edge; shields don't help
  station: 0.5, // stations take this much of that
  spare: 0.05, // heroes, players' ships and mega ships keep this share of their hull
  about:
    'Opens a mass shadow at a place you choose. It charges for 12 seconds, holding still, while the place is marked for all to see. Then ships there are slowed and dragged in for 8 seconds, and it collapses: a ship in the middle is crushed, one at the edge survives. It spares nobody, your own ships included. Destroying the ship or crippling its gravity well before the collapse stops it.'
};

/**
 * The Siege Salvo (decision 311, siegesalvo.js), at a place: an ion shell, then a slug. `parts`: what the names of the cannons'
 * hardpoints hold, ion first. PROVISIONAL numbers.
 */
export const SIEGE_SALVO = {
  kind: 'SIEGE_SALVO',
  parts: ['Cannon_Upper', 'Cannon_Lower'],
  type: 'War_Consortium_Dreadnought_CU',
  range: 8000, // from her middle: 4,200 of it is her own length
  radius: 700,
  charge: 10,
  apart: 2, // seconds from the ion shell to the slug
  flight: 1.2, // that a shell takes, however far
  recharge: 150,
  speed: 0.5, // the ship's own while it charges and fires
  turn: 0.6,
  shields: 0.5, // stations, heroes, players' ships and mega ships lose this share of their full shields, everyone else all of them
  hull: 45000, // in the middle
  edge: 0.25, // and this share of that at the edge
  station: 1.5,
  spare: 0.05, // heroes, players' ships and mega ships keep this share of their hull
  sounds: { fire: 'Unit_Mass_Driver_Fire_Heavy', ion: 'Unit_Ion_Fire_Super_Heavy', slug: 'Unit_Space_Station_Death_SFX' },
  about:
    'Fires both bow cannons at a place you choose, marked for all to see while they charge for 10 seconds. The ship keeps moving, at half speed. An ion shell strips the shields there, then a giant slug hits everything in the circle, friend or foe. Stations take half as much again. Losing a cannon loses its shell.'
};

/** Decision 256: the Dark Reaper, on the Harrower's guns and hangars. Its numbers are PROVISIONAL. */
export const REAPER = {
  type: 'War_Dark_Reaper',
  hull: 'Harrower_TOR',
  sides: ['Sith', 'CIS', 'Empire', 'CriminalUnderworld', 'CSA'],
  site: 'Raxus_GC',
  era: 2,
  price: { SITH: 0.5, CSA: 0.5 }, // the share of its price these pay (decision 421), PROVISIONAL
  model: 'War_Dark_Reaper.ALO', // our own (tools/war-art/dark_reaper.py)
  mapScale: 0.0045, // the same model on the galaxy map
  text: 'Dark Reaper',
  icon: 'WAR_CARD_DARK_REAPER.PNG',
  radar: ['WAR_RADAR_DARK_REAPER.PNG', 0.07],
  tough: 2, // than the Harrower
  guns: 1.3,
  harvester: 14000,
  pop: 60
};

/** What it does (war/reaper.js). Shares of damage, shields and speed. */
export const DARK_REAPER = {
  part: 'HARD_POINT_WAR_HARVESTER',
  // on the galaxy map
  every: 5, // galactic seconds between steps
  rate: 0.04, // a minute, and as fast back
  most: 0.2,
  // in battle
  reach: 3000,
  battle: 0.3,
  fill: 60, // seconds until a ship has lost all of that
  both: 0.4, // map and battle together
  shown: 14, // ships whose streams are drawn
  gain: 0.3, // the most it adds to its own damage; twice that to its shields' recovery
  feast: 200, // population times share drained that gives it the most
  wave: 1600,
  drainHeard: 4, // seconds at least between the sounds of ships caught
  beat: 8, // seconds from one shockwave to the next
  run: 2, // seconds it takes to reach its edge
  waveHurt: [0.02, 0.005], // of hull and shields together: beside it, and at the edge
  waveCraft: [0.12, 0.05],
  waveMost: 9000,
  // the same in autoresolve
  auto: 0.2,
  autoGain: 0.25
};

const reaperPart = name => 'War_Reaper_' + name;
const HARVESTER = 'Harvester';

function addReaper(db, ObjType) {
  const hull = db.type(REAPER.hull);
  if (!hull || db.type(REAPER.type)) return;
  const t = new ObjType(hull.tag, REAPER.type),
    set = (k, v) => t.props.set(k.toLowerCase(), [String(v)]);
  t.parent = hull;
  set('Variant_Of_Existing_Type', hull.name);
  set('Space_Model_Name', REAPER.model);
  set('Galactic_Fleet_Override_Model_Name', REAPER.model);
  set('Text_ID', REAPER.text);
  set('Icon_Name', REAPER.icon);
  set('Radar_Icon_Name', REAPER.radar[0]);
  set('Radar_Icon_Size', `${REAPER.radar[1]} ${REAPER.radar[1]}`);
  set('Affiliation', REAPER.sides.join(', '));
  set('Required_Planets', REAPER.site);
  set('Required_Special_Structures', ''); // Raxus is all it takes, and a star base there
  set('Tech_Level', 99);
  set('Scale_Factor', 1);
  set('Population_Value', REAPER.pop);
  set('Custom_Hard_XExtent', 800);
  // its own hum (war/warsounds.js), and the officers of the mod's Sith Interdictor: the Harrower's are the Republic's
  for (const k of ['Idle', 'Moving', 'Cinematic_Focus']) set(`SFXEvent_Engine_${k}_Loop`, 'War_Reaper_Engine_Loop');
  const crew = db.type(SHADOW.hull);
  for (const k of ['Select', 'Move', 'Attack', 'Fleet_Move', 'Attack_Hardpoint']) {
    const said = crew?.raw('SFXEvent_' + k);
    if (said?.length) t.props.set('sfxevent_' + k.toLowerCase(), said);
  }
  set('Custom_Hard_YExtent', 800);
  for (const k of ['Tactical_Health', 'Shield_Points', 'Shield_Refresh_Rate', 'AI_Combat_Power'])
    set(k, Math.round(hull.num(k, 0) * REAPER.tough));
  if (hull.list('HardPoints').length) t.props.set('hardpoints', [[...hull.list('HardPoints'), HARVESTER].map(reaperPart).join(', ')]);
  const R = DARK_REAPER;
  describeShip(t, hull, {
    cls: 'Superweapon',
    note: 'Built at Raxus, one at a time.',
    does: [
      `Draining aura: enemy fleets at its world and one jump away lose ${percent(R.rate)} of their damage, shields and speed a minute, up to ${percent(R.most)}. None while it travels.`,
      `Harvest: in battle, enemy ships within ${figure(R.reach)} lose up to ${percent(R.battle)} of the same, and it grows stronger by it.`,
      `Shockwave: every ${R.beat} seconds, hurts enemies within ${figure(R.wave)}. Fighters suffer most.`,
      'Weak point: destroying its harvester stops the harvest and the shockwave.',
      'Heroes and commanders are immune.'
    ],
    history: 'An ancient Sith war machine that feeds on the living through the Force. Lost for thousands of years, and rebuilt at Raxus.'
  });
  db.addType(t);
}

/** Its parts: the Harrower's, tougher and faster, without its engine glow, and the harvester. */
function addReaperParts(db, ObjType) {
  const names = db.type(REAPER.hull)?.list('HardPoints') || [],
    bay = names.find(n => /FIGHTER_BAY/i.test(db.hardpoint(n)?.str('Type')));
  for (const name of bay ? [...names, HARVESTER] : names) {
    const own = name === HARVESTER,
      from = db.hardpoint(own ? bay : name);
    if (!from || db.hardpoint(reaperPart(name))) continue;
    const h = new ObjType(from.tag, reaperPart(name)),
      set = (k, v) => h.props.set(k.toLowerCase(), [String(v)]);
    h.parent = from;
    set('Variant_Of_Existing_Type', from.name);
    if (from.num('Health', 0) > 1) set('Health', own ? REAPER.harvester : Math.round(from.num('Health', 0) * REAPER.tough));
    if (own) {
      set('Type', DARK_REAPER.part);
      set('Attachment_Bone', 'HP_Harvester');
      set('Tooltip_Text', 'Harvester');
    }
    if (/HARD_POINT_ENGINE/i.test(from.str('Type'))) set('Model_To_Attach', '');
    for (const k of ['Fire_Min_Recharge_Seconds', 'Fire_Max_Recharge_Seconds']) if (from.has(k)) set(k, from.num(k, 0) / REAPER.guns);
    db.hardpoints.set(h.name.toUpperCase(), h);
  }
}

function addShadow(db, ObjType) {
  const hull = db.type(SHADOW.hull);
  if (!hull || db.type(SHADOW.type)) return;
  const t = new ObjType(hull.tag, SHADOW.type),
    set = (k, v) => t.props.set(k.toLowerCase(), [String(v)]);
  t.parent = hull;
  set('Variant_Of_Existing_Type', hull.name);
  set('Space_Model_Name', SHADOW.model);
  set('Text_ID', SHADOW.text);
  set('Icon_Name', SHADOW.icon);
  set('Radar_Icon_Name', SHADOW.radar[0]);
  set('Radar_Icon_Size', `${SHADOW.radar[1]} ${SHADOW.radar[1]}`);
  set('Affiliation', 'Sith');
  set('Required_Planets', SHADOW.site);
  set('Tech_Level', 99);
  set('Scale_Factor', hull.num('Scale_Factor', 1) * SHADOW.scale);
  set('Population_Value', SHADOW.pop);
  set('Armor_Type', SHADOW.armor);
  for (const k of ['Tactical_Health', 'Shield_Points', 'Shield_Refresh_Rate', 'AI_Combat_Power'])
    set(k, Math.round(hull.num(k, 0) * SHADOW.tough));
  if (hull.list('HardPoints').length) t.props.set('hardpoints', [hull.list('HardPoints').map(shadowPart).join(', ')]);
  // the weapon, beside the hull's own abilities. No ability block for it to name: the engine's own computer player then
  // passes it over, and battleabilities.js picks the moment
  const data = hull.sub('Unit_Abilities_Data')[0],
    like = data?.children.find(c => key(c.tag) === 'UNIT_ABILITY' && c.children.length);
  if (like)
    t.subs.set('unit_abilities_data', [
      clone(data, {
        children: [
          ...data.children,
          nodeLike(
            like,
            like.tag,
            {
              Type: MASS_SHADOW.kind,
              Recharge_Seconds: MASS_SHADOW.recharge,
              Expiration_Seconds: MASS_SHADOW.charge + MASS_SHADOW.hold,
              Effective_Radius: MASS_SHADOW.range,
              Disable_Movement: 'Yes'
            },
            {}
          )
        ]
      })
    ]);
  const M = MASS_SHADOW;
  describeShip(t, hull, {
    cls: 'Superweapon',
    note: 'Built at Malachor V, one at a time.',
    does: [
      'Deploy: one jump from an enemy fleet, it crushes most of the ships there and their space station. Ready again in 20 minutes.',
      `Mass shadow: in battle, marks a place within ${figure(M.range)}. After ${M.charge} seconds, ships there are slowed and dragged in for ${M.hold} seconds, then it collapses. Ready again in ${M.recharge} seconds.`,
      'It spares nobody, its own side included.',
      'Weak point: destroying it or its gravity well before the collapse stops it.'
    ],
    history: 'The weapon that ended the Mandalorian Wars and broke Malachor V, on a warship built around it.'
  });
  db.addType(t);
}

const shadowPart = name => 'War_Shadow_' + name;

/** Its parts: the Interdictor's own, tougher. Hard points load after the ships, so gamedata.js calls this later. */
export function addWarHardpoints(db, ObjType) {
  addReaperParts(db, ObjType);
  addVongParts(db, ObjType);
  addCarrierParts(db, ObjType);
  addCisParts(db, ObjType);
  addDreadnoughtParts(db, ObjType);
  const shadowed = db.type(SHADOW.hull)?.list('HardPoints') || [],
    arced = shadowed.map(n => db.hardpoint(n)).find(h => h?.num('Fire_Cone_Width', 0) && shadowGun(h.str('Fire_Bone_A')));
  for (const name of shadowed) {
    const from = db.hardpoint(name);
    if (!from || db.hardpoint(shadowPart(name))) continue;
    const h = new ObjType(from.tag, shadowPart(name)),
      set = (k, v) => h.props.set(k.toLowerCase(), [String(v)]);
    h.parent = from;
    set('Variant_Of_Existing_Type', from.name);
    if (from.num('Health', 0) > 1)
      set('Health', /GRAVITY_WELL/i.test(from.str('Type')) ? SHADOW.well : Math.round(from.num('Health', 0) * SHADOW.tough));
    for (const k of ['Fire_Min_Recharge_Seconds', 'Fire_Max_Recharge_Seconds']) if (from.has(k)) set(k, from.num(k, 0) / SHADOW.guns);
    const gun = shadowGun(from.str('Fire_Bone_A'));
    if (gun) {
      // one gun's hard point gives no arc, so it never fired: it has the others'
      for (const k of ['Fire_Cone_Width', 'Fire_Cone_Height']) if (arced && !from.num(k, 0)) set(k, arced.num(k, 0));
      set('War_Turret_Bone', gun);
      set('War_Turret_Speed', SHADOW.turret[0]);
      h.props.set('war_turret_muzzles', SHADOW.turret.slice(1).map(String));
    }
    db.hardpoints.set(h.name.toUpperCase(), h);
  }
}
/** Which of the model's guns a hard point has, by its fire bone: the odd ones stand on the _R side (x > 0 in the model), the next number across from each. */
export const shadowGun = bone => {
  const n = +(/^HP_0(\d)_FP_01$/i.exec(bone)?.[1] || 0);
  return n ? `GUN_${Math.ceil(n / 2)}_${n % 2 ? 'R' : 'L'}` : '';
};

/**
 * Darth Nihilus's Devour (decision 253, devour.js), added to the mod's own ship for him. `slack`: how far past its range a ship
 * has to get to break free; `heal`: the share of his hull and shields he gets back. PROVISIONAL numbers.
 */
export const DEVOUR = {
  kind: 'DEVOUR',
  type: 'Ravager',
  range: 1800,
  seconds: 10,
  recharge: 120,
  slack: 1.15,
  heal: 0.2,
  about:
    'Nihilus feeds on the crew of one enemy ship. Over ten seconds it slows, falls silent and goes dark, then it is lost with all hands and he is healed. It is saved if it gets out of range or he is destroyed. Heroes, flagships, mega ships and superweapons are beyond him.'
};

/** The war's own weapons, by ability: each says its own words, runs its own clock and can't be aimed anew under way. */
export const WAR_SHOTS = new Map(
  [DEVOUR, MASS_SHADOW, SIEGE_SALVO, STORM, STRIKE, PROTOCOL, BOARDING, OVERRIDE, THEATRE].map(w => [w.kind, w])
);

/** Decision 311: the Siege Salvo on the ship that carries its cannons. As the mass shadow, it is named in no ability block. */
function addSalvo(db) {
  const t = db.type(SIEGE_SALVO.type),
    data = db.type(SHADOW.hull)?.sub('Unit_Abilities_Data')[0],
    like = data?.children.find(c => key(c.tag) === 'UNIT_ABILITY' && c.children.length);
  if (!t || !like || t.sub('Unit_Abilities_Data').length) return;
  const S = SIEGE_SALVO,
    ability = {
      Type: S.kind,
      Recharge_Seconds: S.recharge,
      Expiration_Seconds: Math.ceil(S.charge + S.apart + S.flight),
      Effective_Radius: S.range
    };
  t.subs.set('unit_abilities_data', [clone(data, { children: [nodeLike(like, like.tag, ability, {})] })]);
}

function addDevour(db) {
  const t = db.type(DEVOUR.type),
    data = t?.sub('Unit_Abilities_Data')[0],
    specs = t?.sub('Abilities')[0],
    like = data?.children.find(c => key(c.tag) === 'UNIT_ABILITY'),
    likeSpec = specs?.children[0];
  if (!like?.children.length || !likeSpec?.children.length || data.children.some(c => c.val?.('Type') === DEVOUR.kind)) return;
  const name = 'War_Devour';
  const ability = nodeLike(
    like,
    like.tag,
    { Type: DEVOUR.kind, Recharge_Seconds: DEVOUR.recharge, Expiration_Seconds: DEVOUR.seconds, GUI_Activated_Ability_Name: name },
    {}
  );
  // (never by the engine's own computer player, which would use it on whatever it shoots at: battleabilities.js picks)
  const spec = nodeLike(
    likeSpec,
    'War_Devour_Ability',
    { Activation_Style: 'User_Input', Activation_Max_Range: DEVOUR.range, Activation_Chance: 0 },
    { Name: name }
  );
  t.subs.set('unit_abilities_data', [clone(data, { children: [...data.children, ability] })]);
  t.subs.set('abilities', [clone(specs, { children: [...specs.children, spec] })]);
}

function addHunter(db, ObjType) {
  const hull = db.type(HUNTER.hull);
  if (!hull || db.type(HUNTER.type)) return;
  const t = new ObjType('UniqueUnit', HUNTER.type),
    set = (k, v) => t.props.set(k.toLowerCase(), [String(v)]);
  t.parent = hull;
  set('Variant_Of_Existing_Type', hull.name);
  set('Text_ID', HUNTER.text);
  set('Is_Super_Weapon_Killer', 'Yes');
  set('AI_Combat_Power', HUNTER.power);
  set('Tech_Level', 99); // the war's own value: typeoverlay.js
  describeShip(t, hull, {
    cls: 'Superweapon hunter',
    note: 'One in the whole war, built at the Star Forge.',
    does: [
      `Hunter: deals ${percent(HUNTER.prey - 1)} more damage to superweapons and mega ships.`,
      `Armoured: takes ${percent(1 - HUNTER.guard)} less damage.`
    ],
    history: 'The Viscount the Rebels built for one task: to find the galaxy’s superweapons, and end them.'
  });
  db.addType(t);
}

/**
 * Decision 247: the Sith's sequel ships as the Empire builds them once the Dark Empire has risen. Ships of their own, as the
 * Sith's stay the Sith's; tech 99 until then (typeoverlay.js DARK_EMPIRE_TYPES).
 */
export const DARK_HULLS = { War_Xyston_E: 'Xyston_TOR', War_Resurgent_E: 'Resurgent_TOR' };

function addDarkHulls(db, ObjType) {
  for (const [name, from] of Object.entries(DARK_HULLS)) {
    const hull = db.type(from);
    if (!hull || db.type(name)) continue;
    const t = new ObjType(hull.tag, name),
      set = (k, v) => t.props.set(k.toLowerCase(), [String(v)]);
    t.parent = hull;
    set('Variant_Of_Existing_Type', hull.name);
    set('Affiliation', 'Empire');
    set('Required_Special_Structures', 'GC_Shipyard2_E | IW_Shipyard2_E');
    set('Tech_Level', 99);
    db.addType(t);
  }
}

/** Makes the hero hulls in freshly loaded data. A hull the mod lacks (another mod, the base game) is left out. */
/**
 * Centerpoint Station (decision 262), which hangs in the sky of a battle over Corellia as the Death Stars do over their own
 * worlds, in a place of its own: across the field from theirs, and clear of Corellia's moons. It is scenery: nothing can aim at
 * it or run into it. The model is our own (public/war-art/), as is its card.
 */
export const STATION = {
  type: 'War_Centerpoint',
  model: 'War_Centerpoint.ALO',
  icon: 'WAR_CARD_CENTERPOINT.PNG',
  text: 'Centerpoint Station',
  about:
    'Older than the Republic, and built by no one knows whom, to move whole worlds. Whoever holds Corellia can seize a distant fleet with it, or close every lane to a world.',
  scale: 6,
  pos: [40000, -34000, -16000],
  rot: [14, 10, 0]
};

function addStation(db, ObjType) {
  if (db.type(STATION.type)) return;
  const t = new ObjType('MiscObject', STATION.type),
    set = (k, v) => t.props.set(k.toLowerCase(), [String(v)]);
  set('Space_Model_Name', STATION.model);
  set('Scale_Factor', STATION.scale);
  set('Text_ID', STATION.text);
  set('Icon_Name', STATION.icon);
  set('Encyclopedia_Text', describeAs(STATION.type, STATION.about));
  db.addType(t);
}

/** An ability of the engine's for a hull without it, beside any it has. Left to battleabilities.js: with no spec the engine's own AI passes it over. */
function giveAbility(db, t, { uses, usesName, usesText, alone }) {
  const own = t.sub('Unit_Abilities_Data')[0],
    data = own || db.type(SHADOW.hull)?.sub('Unit_Abilities_Data')[0],
    like = data?.children.find(c => key(c.tag) === 'UNIT_ABILITY' && c.children.length);
  if (!like) return;
  const ability = nodeLike(like, like.tag, uses, { Own_Name: usesName, Own_Text: usesText });
  t.subs.set('unit_abilities_data', [clone(data, { children: [...((!alone && own?.children) || []), ability] })]);
}

export function addHeroHulls(db, ObjType) {
  addHunter(db, ObjType);
  addDarkHulls(db, ObjType);
  addShadow(db, ObjType);
  addReaper(db, ObjType);
  addVong(db, ObjType);
  addCisShips(db, ObjType);
  addCarrier(db, ObjType);
  addCisFleet(db, ObjType);
  addDreadnoughts(db, ObjType);
  addSalvo(db);
  addDevour(db);
  addStation(db, ObjType);
  const made = [];
  for (const [name, spec] of Object.entries(HERO_HULLS)) {
    const hull = db.type(spec.hull),
      from = db.type(spec.from);
    if (!hull || !from || db.type(name)) continue;
    const t = new ObjType(spec.tag || 'UniqueUnit', name),
      set = (k, v) => t.props.set(k.toLowerCase(), [String(v)]);
    t.parent = hull;
    set('Variant_Of_Existing_Type', hull.name);
    const face = db.type(spec.textFrom) || from;
    for (const k of TAKEN) if (face.str(k)) set(k, face.str(k));
    if (spec.text) {
      set('Text_ID', spec.text);
      set('Encyclopedia_Text', describeAs(name, spec.about));
    }
    set('Is_Named_Hero', 'Yes');
    // never for sale, as Remake's own hero ships
    set('Affiliation', 'Neutral');
    set('Tech_Level', 99);
    set('Required_Special_Structures', '');
    set('Build_Limit_Current_Per_Player', 1);
    if (spec.icon) set('Icon_Name', spec.icon);
    for (const k of spec.like || []) if (from.str(k)) set(k, from.str(k));
    for (const [k, v] of Object.entries(spec.set || {})) set(k, v);
    if (spec.uses) giveAbility(db, t, spec);
    const base = hull.sub('Abilities')[0],
      block = base || from.sub('Abilities')[0],
      like = block?.children.find(c => c.children.length) || from.sub('Abilities')[0]?.children.find(c => c.children.length),
      own = !spec.gives
        ? passives(from, name)
        : like
          ? [
              nodeLike(
                like,
                'Combat_Bonus_Ability',
                { Activation_Style: 'Space_Automatic', Stacking_Category: 438, ...spec.gives },
                { Name: 'War_Hero_Gift', WarSelf: 'yes' }
              )
            ]
          : [];
    if (own.length) {
      t.subs.set('abilities', [clone(block, { children: [...(base?.children || []), ...own] })]);
    }
    db.addType(t);
    made.push(name);
  }
  return made;
}

/** The share of its price a faction pays for a ship: the Sith and the CSA have the Dark Reaper cheaper (decision 421). */
export const warPrice = (type, owner) => (type.name === REAPER.type && REAPER.price[String(owner || '').toUpperCase()]) || 1;
