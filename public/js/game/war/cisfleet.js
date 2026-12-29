// Galactic War fork (GPL-3.0-or-later): the war's own ships for the CIS (DESIGN.md §6 decisions 462, 466 and 473).
//
// The first is the Intransigent, the Separatist Star Destroyer: two prongs of heavy guns and a lance at the tip of each, with next to
// nothing that bears astern. The owner approved her price, room, hull, shields, armour, speed and squadrons; what a gun does, its arc
// and how much a part stands are PROVISIONAL and were set by measuring her against an Imperial II (tools/measure-cis-ship.mjs).
//
// The second is the Dissident, a carrier with flak along both arms. It stands in the Sabaoth's place at the same price and room
// (typeoverlay.js closes that one to the CIS), and needs line ships beside it: alone it loses to a Sabaoth most of the time.
//
// Models, textures and pictures are ours (tools/war-art/). Only the CIS builds them, where it builds its capital ships: they are in none
// of the lists of captured worlds, hired fleets or garrisons. A new one is a row in CIS_FLEET, its files in warart.js, its pictures in
// warcards.js, its guns' clear angles in turretclear.js and its parts' places in partplaces.js.
//
// Imports only what has no imports of its own: gamedata.js loads this through heroshipdata.js.
import { describeShip, warLine } from './warcards.js';

const both = names => names.flatMap(n => [n + '_R', n + '_L']);
const numbered = (stem, ...list) => both(list.map(n => `${stem}_${n}`));

/**
 * Weapons: what they fire, how often, how far and how wide (degrees in all, about the bow), how much a mount stands, and what the card
 * calls them. `turret`: degrees a second, how long the barrels are and how far aside each lies (gunturrets.js); without it they are fixed.
 */
const TURRET = { range: 3100, health: 4600, turret: [18, 31, 3.2, -3.2] },
  HEAVY = {
    ...TURRET,
    type: 'WEAPON_LASER',
    shot: 'Proj_Ship_Turbolaser_Heavy_Red_Dual',
    sound: 'Unit_Turbolaser_Fire_CIS_Ship_2',
    wait: [4, 5],
    salvo: [3, 1],
    text: 'Dual heavy turbolaser turret'
  },
  ION = {
    ...TURRET,
    type: 'WEAPON_ION_CANNON',
    shot: 'Proj_Ship_Ion_Cannon_Heavy_Dual',
    sound: 'Unit_Ion_Fire_Heavy',
    wait: [5.7, 7.1],
    salvo: [2, 0.8],
    text: 'Dual heavy ion turret'
  };
// those far out on the prongs keep to the bow, those further back reach the beam as well
const BOW = 120,
  BEAM = 210;
// what flak leaves alone: it fires at small craft and corvettes only
const SHIPS = 'Frigate, Carrier, Destroyer, Capital, Battlecruiser, Battleship, BattleCarrier, Dreadnought, SpaceStructure, Super';
const GUNS = {
  lance: {
    type: 'WEAPON_ION_CANNON',
    shot: 'Proj_Ship_Ion_Cannon_Heavy_Quad',
    sound: 'Unit_Ion_Fire_Heavy',
    wait: [9, 11],
    salvo: [2, 0.8],
    range: 3100,
    cone: 50,
    health: 6000,
    text: 'Fixed heavy ion lance'
  },
  prow: { ...HEAVY, cone: BOW },
  flank: { ...HEAVY, cone: BEAM },
  ion: { ...ION, cone: BEAM },
  medium: {
    type: 'WEAPON_LASER',
    shot: 'Proj_Ship_Turbolaser_Medium_Red_Dual',
    sound: 'Unit_Turbolaser_Fire_CIS_Ship_2',
    wait: [1.76, 2.35],
    salvo: [5, 0.29],
    range: 2450,
    cone: 280,
    health: 3500,
    text: 'Dual medium turbolaser turret',
    turret: [24, 24, 1.9, -1.9]
  },
  mediumIon: {
    type: 'WEAPON_ION_CANNON',
    shot: 'Proj_Ship_Ion_Cannon_Medium_Dual',
    sound: 'Unit_Ion_Fire_Heavy',
    wait: [2.35, 2.94],
    salvo: [4, 0.29],
    range: 2450,
    cone: 280,
    health: 3500,
    text: 'Dual medium ion turret',
    turret: [24, 24, 1.9, -1.9]
  },
  flak: {
    type: 'WEAPON_MASS_DRIVER',
    shot: 'Proj_Mass_Driver_40mm_AP',
    sound: 'Unit_FLAK_Fire_Ship',
    wait: [3.5, 4.5],
    salvo: [4, 0.12],
    range: 1500,
    cone: 360,
    health: 300,
    aim: ['All, 20'],
    not: SHIPS,
    text: 'Flak turret',
    turret: [60, 9, 1.5, -1.5]
  },
  burst: {
    type: 'WEAPON_LASER',
    shot: 'Proj_Mass_Driver_40mm_HE',
    sound: 'Unit_FLAK_Fire_Ship',
    wait: [2.5, 3.5],
    salvo: [3, 0.08],
    range: 1500,
    cone: 360,
    health: 500,
    aim: ['All, 20'],
    not: SHIPS,
    text: 'Burst flak turret',
    turret: [60, 9, 1.5, -1.5]
  }
};
/** Parts that don't fire. */
const SYSTEMS = {
  bay: { type: 'FIGHTER_BAY', text: 'TEXT_FIGHTER_BAY_HARDPOINT' },
  engine: { type: 'ENGINE', text: 'TEXT_ENGINE_HARDPOINT', sound: 'Unit_Hardpoint_Engines_Death' },
  shield: { type: 'SHIELD_GENERATOR', text: 'TEXT_SHIELD_GENERATOR_HARDPOINT' }
};

/**
 * The ships, by type name. `half`: half its length and half its width; `parts`: the model's bones by kind; `health`: of a part that
 * doesn't fire; `like`: the ship of the mod whose crew and engines are heard; `flies`: squadrons at once and in reserve.
 */
export const CIS_FLEET = {
  War_Intransigent_CIS: {
    model: 'WAR_INTRANSIGENT.ALO',
    card: 'WAR_CARD_INTRANSIGENT.PNG',
    radar: ['WAR_RADAR_INTRANSIGENT.PNG', 0.06], // an Imperial's share of the map: she is as long
    text: 'Intransigent-class Star Destroyer',
    cls: 'Star Destroyer',
    half: [403, 200],
    tech: 4,
    pop: 25,
    price: 13000,
    time: 95,
    hull: 85000,
    shields: 48000,
    regen: 400,
    armor: 'Armor_Starship_110',
    speed: 2.5,
    turn: 0.09,
    roll: [0.06, 20],
    thrust: 0.035,
    power: 13000, // her price, as the Imperial's is: she beats one ahead by a little, and loses to one beside or behind her
    reach: 2400,
    // the computer takes what is strongest for its room, and the mod rates its Recusants above any line ship: without this it never built one
    liking: 1.6,
    parts: {
      lance: both(['HP_LANCE']),
      prow: numbered('HP_PRONG', 1, 2, 3, 5),
      flank: numbered('HP_PRONG', 4),
      ion: numbered('HP_PRONG', 6),
      flak: numbered('HP_FLAK', 1, 2, 3, 4, 5, 6, 7, 8, 9),
      bay: [...numbered('HP_BAY', 1, 2), 'HP_HANGAR'],
      engine: ['HP_ENGINE_1', ...numbered('HP_ENGINE', 2, 3)],
      shield: ['HP_SHIELD']
    },
    health: { bay: 900, engine: 1000, shield: 3000 },
    like: 'Providence_Destroyer_CIS',
    flies: [
      ['Vulture_Droid_Squadron', 2, 6, 'Vulture droid squadrons'],
      ['Hyena_Droid_Squadron', 1, 3, 'Hyena bomber squadrons']
    ],
    note: 'Strong ahead, weak at the flanks. Keep her bow to the enemy. To beat her, get beside or behind her: few of her heavy guns can follow you there.',
    history:
      'The Separatists’ answer to the Imperial Star Destroyer, drawn up by droids that saw no use for a bridge tower. Most of her guns stand on two long ' +
      'prongs and look forward, because the machines that planned her meant to win before anybody could get round her.'
  },
  War_Dissident_CIS: {
    model: 'WAR_DISSIDENT.ALO',
    card: 'WAR_CARD_DISSIDENT.PNG',
    radar: ['WAR_RADAR_DISSIDENT.PNG', 0.055],
    text: 'Dissident-class carrier',
    cls: 'Battle carrier',
    half: [296, 165],
    tech: 4,
    pop: 20,
    price: 10500,
    time: 70,
    hull: 48000,
    shields: 40000,
    regen: 340,
    armor: 'Armor_Starship_090',
    speed: 3,
    turn: 0.14,
    roll: [0.12, 22],
    thrust: 0.035,
    power: 5900, // the Sabaoth's, whose equal she is in a fleet: what she counts for in a battle worked out
    build: 9800, // near her price: what she counts for when ships are chosen; at 5,900 no main fleet takes her beside a Lucrehulk
    reach: 2000,
    liking: 1.6,
    parts: {
      medium: ['HP_MEDIUM_1', 'HP_MEDIUM_2', 'HP_MEDIUM_4'],
      mediumIon: numbered('HP_MEDIUM', 3),
      burst: [...numbered('HP_FLAK', 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11), 'HP_FLAK_12', 'HP_FLAK_13'],
      bay: [...numbered('HP_BAY', 1, 2), ...numbered('HP_HANGAR', 1), 'HP_HANGAR_2'],
      engine: ['HP_ENGINE_1', ...numbered('HP_ENGINE', 2)],
      shield: ['HP_SHIELD']
    },
    health: { bay: 1500, engine: 1500, shield: 3500 },
    like: 'Providence_Destroyer_CIS',
    flies: [
      ['Vulture_Droid_Squadron', 4, 8, 'Vulture droid squadrons'],
      ['Tri_Fighter_Squadron', 1, 3, 'Tri-fighter squadrons'],
      ['Hyena_Droid_Squadron', 1, 3, 'Hyena bomber squadrons']
    ],
    note:
      'A carrier that shoots down fighters. Keep her behind your line ships. Her flak can’t fire at frigates or anything larger, and none of her guns ' +
      'reach straight behind her.',
    history:
      'Droids hang in open racks along her arms, ready to drop the moment a battle starts. The Separatists built her to cover their heavy ships, ' +
      'on the lines of the long, smooth hulls they flew before the war.'
  }
};
export const CIS_YARDS = 'GC_Shipyard_CIS | EU_Shipyard_CIS | OW_Shipyard_CIS | IW_Shipyard_CIS';
/** Every part of a ship: its kind and its bone. */
export const partsOf = d =>
  Object.entries(d.parts).flatMap(([kind, bones]) => bones.map(bone => ({ kind, bone, gun: GUNS[kind] || null })));
export const cisPart = (name, bone) => `HP_${name}_${bone}`;

function make(ObjType, tag, name, parent, props) {
  const o = new ObjType(tag, name);
  if (parent) {
    o.parent = parent;
    o.props.set('variant_of_existing_type', [parent.name]);
  }
  for (const [k, v] of Object.entries(props)) o.props.set(k.toLowerCase(), Array.isArray(v) ? v : [String(v)]);
  return o;
}

/** The ships, while the game's types are read (heroshipdata.js addHeroHulls). Nothing is made without the mod's own. */
export function addCisFleet(db, ObjType) {
  const from = db.type('Capital_Base');
  if (!from) return;
  for (const [name, d] of Object.entries(CIS_FLEET)) {
    const crew = db.type(d.like);
    if (!crew || db.type(name) || d.flies.some(([f]) => !db.type(f))) continue;
    const t = make(ObjType, 'SpaceUnit', name, from, {
      Space_Model_Name: d.model,
      Scale_Factor: 1,
      Custom_Hard_XExtent: d.half[0],
      Custom_Hard_YExtent: d.half[1],
      Icon_Name: d.card,
      Radar_Icon_Name: d.radar[0],
      Radar_Icon_Size: `${d.radar[1]} ${d.radar[1]}`,
      Text_ID: warLine(name.toUpperCase() + '_NAME', d.text),
      GUI_Row: 1,
      CategoryMask: 'Capital | AntiCapital',
      Targeting_Priority_Set: 'Capital',
      Affiliation: 'CIS',
      Tech_Level: d.tech,
      Required_Star_Base_Level: 2,
      Required_Special_Structures: CIS_YARDS,
      Population_Value: d.pop,
      Build_Cost_Credits: d.price,
      Build_Time_Seconds: d.time,
      Tactical_Build_Cost_Multiplayer: d.price,
      Tactical_Build_Time_Seconds: d.time,
      AI_Combat_Power: d.power,
      ...(d.build && { War_AI_Build_Power: d.build }), // ai/spending.js
      ...(d.liking && { War_AI_Liking: d.liking }), // ai/spending.js
      Max_Speed: d.speed,
      Max_Rate_Of_Turn: d.turn,
      Max_Rate_Of_Roll: d.roll[0],
      Bank_Turn_Angle: d.roll[1],
      Max_Thrust: d.thrust,
      OverrideAcceleration: d.thrust,
      OverrideDeceleration: d.thrust,
      Armor_Type: d.armor,
      Shield_Armor_Type: 'Shield_Starship',
      Shield_Points: d.shields,
      Shield_Refresh_Rate: d.regen,
      Tactical_Health: d.hull,
      Space_FOW_Reveal_Range: 2500,
      Targeting_Max_Attack_Distance: d.reach,
      HardPoints: partsOf(d)
        .map(p => cisPart(name, p.bone))
        .join(', '),
      Starting_Spawned_Units_Tech_0: d.flies.map(([f, n]) => `${f}, ${n}`),
      Reserve_Spawned_Units_Tech_0: d.flies.map(([f, , n]) => `${f}, ${n}`),
      // (no wreck of the mod's: she breaks up as shipdeath.js has it)
      Death_Explosions: 'Large_Explosion_Space_Empire_pd_medium_3_300',
      Remove_Upon_Death: 'true'
    });
    for (let o = crew; o && o !== from; o = o.parent)
      for (const [k, v] of o.props) if (/^(death_)?sfxevent_/.test(k) && !t.props.has(k)) t.props.set(k, v);
    const guns = new Map();
    for (const { gun } of partsOf(d)) if (gun) guns.set(gun.text, (guns.get(gun.text) || 0) + 1);
    describeShip(t, t, {
      note: d.note,
      cls: d.cls,
      does: [
        ...[...guns].map(([text, n]) => `${n} × ${text}`),
        ...d.flies.map(([, n, more, text]) => `${n} ${n > 1 ? text : text.replace(/s$/, '')} (+${more})`)
      ],
      history: d.history
    });
    db.addType(t);
  }
}

/** Their parts: hard points load after the ships (heroshipdata.js addWarHardpoints). The engines' light is part of the model. */
export function addCisParts(db, ObjType) {
  for (const [name, d] of Object.entries(CIS_FLEET)) {
    if (!db.type(name)) continue;
    for (const { kind, bone, gun: g } of partsOf(d)) {
      const id = cisPart(name, bone),
        p = g || SYSTEMS[kind];
      if (db.hardpoints.has(id.toUpperCase())) continue;
      const h = make(ObjType, 'HardPoint', id, null, {
        Type: 'HARD_POINT_' + p.type,
        Is_Targetable: 'Yes',
        Is_Destroyable: 'Yes',
        Health: g ? g.health : d.health[kind],
        Tooltip_Text: p.text,
        Death_Explosion_Particles: 'Large_Explosion_Space',
        ...(!g && p.sound && { Death_Explosion_SFXEvent: p.sound }),
        Attachment_Bone: bone,
        Collision_Mesh: bone,
        ...(g && {
          Fire_Bone_A: bone,
          Fire_Bone_B: bone,
          Fire_Cone_Width: g.cone,
          Fire_Cone_Height: 180,
          Fire_Projectile_Type: g.shot,
          Fire_Min_Recharge_Seconds: g.wait[0],
          Fire_Max_Recharge_Seconds: g.wait[1],
          Fire_Pulse_Count: g.salvo[0],
          Fire_Pulse_Delay_Seconds: g.salvo[1],
          Fire_Range_Distance: g.range,
          Fire_SFXEvent: g.sound,
          Fire_Inaccuracy_Distance: g.aim || ['All, 15', 'Frigate, 25', 'Carrier, 25', 'Destroyer, 25'],
          ...(g.not && { Fire_Category_Restrictions: g.not.split(', ') }),
          Allow_Opportunity_Fire_When_Idle: 'True',
          Allow_Opportunity_Fire_When_Targeting: 'True'
        }),
        ...(g?.turret && { War_Turret_Speed: g.turret[0], War_Turret_Muzzles: g.turret.slice(1).map(String) })
      });
      db.hardpoints.set(id.toUpperCase(), h);
    }
  }
}
