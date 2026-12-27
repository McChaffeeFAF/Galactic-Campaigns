// Galactic War fork (GPL-3.0-or-later): the war's own super star destroyers (DESIGN.md §6 decision 310).
//
// Three so far. The Vengeance: a private commission, so the Empire and the Underworld both have her. Her model, textures and card are ours
// (tools/war-art/vengeance.py). The owner set her price, hull, shields, population and tech level; her guns stand between those of
// the mod's Praetor and Executor, and unlike theirs each of her batteries can be shot out. She is a mega ship like those: two at a
// time (typeoverlay.js MEGA_CAPS), and one of the computer's choices (ai/megaships.js).
//
// The Expanse is the Rebels' own (rebel_dreadnought.py): shields, fighters, ion cannons and banks of missiles. The Consortium is the Underworld's
// (zann_dreadnought.py): fewer guns, and the two bow cannons of the Siege Salvo (siegesalvo.js), which Tyber Zann flies in era 5
// (heroshipdata.js). Their numbers are PROVISIONAL (decision 320).
//
// A new one is a row in DREADNOUGHTS, its files in warart.js, its pictures in warcards.js and its limit in MEGA_CAPS.
//
// Imports only what has no imports of its own: gamedata.js loads this through heroshipdata.js.
import { describeShip, warLine } from './warcards.js';

const both = names => names.flatMap(n => [n + '_R', n + '_L']);
const numbered = (stem, n) => both(Array.from({ length: n }, (_, i) => `${stem}_0${i + 1}`));
const those = (stem, ...list) => both(list.map(n => `${stem}_${n}`));

/** Weapons: what they fire, how often, how far and how wide, and what the card calls them. */
const GUNS = {
  bow: {
    type: 'WEAPON_LASER',
    shot: 'Proj_Ship_Turbolaser_Heavy_Green_Quad',
    sound: 'Unit_Turbolaser_Fire_Empire_Ship_2',
    wait: [4, 5],
    salvo: [4, 0.5],
    range: 7000,
    cone: 180,
    health: 6000,
    text: 'Quad heavy turbolaser battery'
  },
  siege: {
    type: 'WEAPON_LASER',
    shot: 'Proj_Ship_Turbolaser_Siege_Green',
    sound: 'Unit_Turbolaser_Fire_Heavy_Ship_2',
    wait: [4, 5],
    salvo: [6, 0.6],
    range: 7500, // from the stern: 3,400 of that is her own length
    cone: 190,
    health: 7500,
    text: 'Siege turbolaser battery'
  },
  ion: {
    type: 'WEAPON_ION_CANNON',
    shot: 'Proj_Ship_Ion_Cannon_Heavy_Quad_Line',
    sound: 'Unit_Ion_Fire_Heavy',
    wait: [5, 7],
    salvo: [2, 0.7],
    range: 7000,
    cone: 300,
    health: 6000,
    text: 'Quad heavy ion cannon'
  },
  // the Expanse's
  silo: {
    type: 'WEAPON_MISSILE',
    shot: 'War_Proj_Missile_Silo',
    sound: 'Unit_Missile_Fire_Ship_Concussion_Heavy',
    wait: [8, 10],
    salvo: [8, 0.25], // one from each cell
    range: 7500, // the first of them stand far forward, the last amidships
    cone: 300,
    health: 6000,
    text: 'Eight-cell heavy missile battery'
  },
  turbo: {
    type: 'WEAPON_LASER',
    shot: 'Proj_Ship_Turbolaser_Medium_Red_Dual',
    sound: 'Unit_Turbolaser_Fire_Rebel_Ship_1',
    wait: [3, 4],
    salvo: [6, 0.3],
    range: 6000,
    cone: 200,
    health: 4000,
    text: 'Dual turbolaser turret'
  },
  torpedo: {
    type: 'WEAPON_TORPEDO',
    shot: 'Proj_Proton_Torpedo_Heavy',
    sound: 'Unit_Torpedo_Fire_Ship_Proton_Heavy',
    wait: [14, 18],
    salvo: [6, 0.2],
    range: 6000,
    cone: 200,
    health: 4000,
    text: 'Heavy proton torpedo launcher'
  },
  // the Consortium's
  gold: {
    type: 'WEAPON_LASER',
    shot: 'Proj_Ship_Turbolaser_Heavy_Yellow_Dual',
    sound: 'Unit_Turbolaser_Fire_Underworld_Ship_2',
    wait: [3, 4],
    salvo: [6, 0.5],
    range: 7000,
    cone: 240,
    health: 6000,
    text: 'Dual heavy turbolaser turret'
  },
  driver: {
    type: 'WEAPON_MASS_DRIVER',
    shot: 'Proj_Mass_Driver_2400mm_AP',
    sound: 'Unit_Mass_Driver_Fire_Heavy',
    wait: [9, 11],
    salvo: [2, 1],
    range: 7000,
    cone: 240,
    health: 6000,
    text: 'Heavy mass driver'
  },
  rocket: {
    type: 'WEAPON_MISSILE',
    shot: 'Proj_Missile_AP_Heavy',
    sound: 'Unit_Missile_Fire_Ship_Concussion_Heavy',
    wait: [12, 15],
    salvo: [6, 0.25],
    range: 6000,
    cone: 200,
    health: 4000,
    text: 'Heavy missile launcher'
  }
};
/**
 * Shots of our own: what each is like in all but its model (tools/war-art/missile.py). The batteries' missiles are the ones that look out
 * of their cells. (Shields stop these, as they do turbolasers; proton torpedoes would pass through.)
 */
const SHOTS = { War_Proj_Missile_Silo: { like: 'Proj_Missile_AP_Heavy', model: 'WAR_MISSILE.ALO' } };
const SYSTEMS = {
  engine: { type: 'ENGINE', text: 'TEXT_ENGINE_HARDPOINT', health: 15000 },
  shield: { type: 'SHIELD_GENERATOR', text: 'TEXT_SHIELD_GENERATOR_HARDPOINT', health: 20000 },
  hangar: { type: 'FIGHTER_BAY', text: 'TEXT_FIGHTER_BAY_HARDPOINT', health: 12000 },
  // the Siege Salvo's: they fire by the ability alone
  cannon: { type: 'WEAPON_SPECIAL', text: 'Siege cannon', health: 25000 }
};

export const DREADNOUGHTS = {
  War_Vengeance_Dreadnaught: {
    model: 'WAR_VENGEANCE.ALO',
    card: 'WAR_CARD_VENGEANCE.PNG',
    radar: ['WAR_RADAR_VENGEANCE.PNG', 0.3],
    text: 'Vengeance-class Star Dreadnaught',
    half: [4500, 1960], // half its length, half its width
    tech: 4,
    price: 800000,
    time: 825,
    pop: 90,
    hull: 355000,
    shields: 225000,
    regen: 1500,
    power: 57500, // what the computer and autoresolve think of it
    speed: 5,
    turn: 0.024,
    reach: 7000,
    parts: {
      bow: numbered('HP_TURBOLASER_BOW', 8),
      siege: numbered('HP_TURBOLASER_WING', 4),
      ion: numbered('HP_ION', 3),
      engine: ['HP_ENGINE_CENTRE', ...both(['HP_ENGINE_MAIN'])],
      shield: ['HP_SHIELD_GENERATOR'],
      hangar: ['HP_HANGAR']
    },
    // guns that turn (gunturrets.js): degrees a second, how long their barrels are and how far aside each lies, in the gun's own size
    turrets: {
      bow: [14, 42, 0, 5.2, -5.2],
      siege: [12, 42, 0, 5.2, -5.2],
      ion: [16, 42, 2.6, -2.6]
    },
    history:
      'A private commission from the last years of the Republic, drawn up for officers who thought the Navy too timid. Black armour, a hull like a ' +
      'drawn blade, and yards that asked no questions about the buyer. Most went to the Empire. Not all of them.',
    sides: {
      E: {
        faction: 'Empire',
        voice: 'Praetor_Battlecruiser_E',
        flies: [
          ['TIE_Interceptor_Squadron', 3, 9, 'TIE Interceptor squadrons'],
          ['TIE_Bomber_Squadron', 3, 9, 'TIE Bomber squadrons']
        ]
      },
      CU: {
        faction: 'CriminalUnderworld',
        voice: 'Subjugator_Zann_CU',
        flies: [
          ['Rihkxyrk_Squadron', 3, 9, 'Rihkxyrk squadrons'],
          ['Skipray_Squadron', 3, 9, 'Skipray Blastboat squadrons']
        ]
      }
    }
  },
  War_Expanse_Dreadnought: {
    model: 'WAR_REBEL_DREADNOUGHT.ALO',
    card: 'WAR_CARD_REBEL_DREADNOUGHT.PNG',
    radar: ['WAR_RADAR_REBEL_DREADNOUGHT.PNG', 0.27],
    text: 'Expanse-class Star Dreadnought',
    half: [3950, 1345],
    tech: 5,
    price: 1000000,
    time: 900,
    pop: 100,
    hull: 340000,
    shields: 340000,
    regen: 2250,
    power: 60000,
    speed: 5,
    turn: 0.026,
    reach: 7000,
    parts: {
      silo: those('HP_SILO', 1, 2, 3, 4, 5, 6, 7, 8),
      turbo: those('HP_TURBO', 1, 2, 3, 4, 5, 7, 9),
      ion: those('HP_ION', 1, 2, 3),
      torpedo: those('HP_MISSILE', 1, 3),
      engine: ['HP_ENGINE_1', ...those('HP_ENGINE', 3)],
      shield: both(['HP_SHIELD']),
      hangar: ['HP_HANGAR_5', ...those('HP_HANGAR', 2, 4)]
    },
    turrets: { turbo: [14, 63, 12.2, -12.2], ion: [16, 61, 0] },
    history:
      'The New Republic’s answer to the Executor, drawn up by the yards that built the Nebula class. Fighter bays run the length of her, ' +
      'and most of her reactors feed the shields. Her captains say the Empire built such ships to be feared, and they built this one to come home.',
    sides: {
      RA: {
        faction: 'RebelAlliance',
        voice: 'Nebula_Star_Destroyer',
        flies: [
          ['E_Wing_Squadron', 6, 18, 'E-wing squadrons'],
          ['K_Wing_Squadron', 4, 12, 'K-wing squadrons']
        ]
      }
    }
  },
  War_Consortium_Dreadnought: {
    model: 'WAR_ZANN_DREADNOUGHT.ALO',
    card: 'WAR_CARD_ZANN_DREADNOUGHT.PNG',
    radar: ['WAR_RADAR_ZANN_DREADNOUGHT.PNG', 0.27],
    text: 'Consortium-class Star Dreadnought',
    half: [4170, 1160],
    tech: 5,
    price: 1000000,
    time: 900,
    pop: 100,
    hull: 375000,
    shields: 225000,
    regen: 1500,
    power: 60000,
    speed: 5,
    turn: 0.026,
    reach: 7000,
    note: 'Siege Salvo: an ion shell and a giant slug from the bow cannons, at a place you choose.',
    parts: {
      cannon: ['CANNON_UPPER', 'CANNON_LOWER'],
      gold: those('TURBO', '01', '02', '04', '06', '08', '10', '14'),
      driver: those('DRIVER', '02', '03', '04'),
      rocket: those('MISSILES', '01', '02'),
      engine: those('HP_ENGINE', '01', '02'),
      shield: both(['HP_SHIELD']),
      hangar: both(['BAY_FORE', 'BAY_AFT'])
    },
    turrets: { gold: [14, 4.5, 0.6, -0.6], driver: [10, 11, 0] },
    history:
      'Tyber Zann wanted what the Emperor had, and paid three rival yards to build it without telling any of them what it was. The two cannons ' +
      'down her middle are the Aggressor’s, grown to the size of frigates. The hull is what it took to carry them.',
    sides: {
      CU: {
        faction: 'CriminalUnderworld',
        voice: 'Aggressor_Destroyer_CU',
        flies: [
          ['StarViper_Squadron_U', 4, 10, 'StarViper squadrons'],
          ['Skipray_Squadron', 3, 9, 'Skipray Blastboat squadrons']
        ]
      }
    }
  }
};

/** Every type's name, with its row and its side. */
export const DREADNOUGHT_TYPES = Object.entries(DREADNOUGHTS).flatMap(([name, d]) =>
  Object.entries(d.sides).map(([code, side]) => [`${name}_${code}`, d, side, code])
);

const partName = (name, bone) => `${name}_${bone}`;
const base = name => name.replace(/_[A-Z]+$/, '');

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
export function addDreadnoughts(db, ObjType) {
  const from = db.type('Super_Base');
  if (!from) return;
  for (const [name, s] of Object.entries(SHOTS)) {
    const like = db.type(s.like);
    if (like && !db.type(name)) db.addType(make(ObjType, 'Projectile', name, like, { Space_Model_Name: s.model, Scale_Factor: 1 }));
  }
  for (const [name, d, side, code] of DREADNOUGHT_TYPES) {
    const crew = db.type(side.voice);
    if (!crew || db.type(name) || side.flies.some(([f]) => !db.type(f))) continue;
    const t = make(ObjType, 'SpaceUnit', name, from, {
      Space_Model_Name: d.model,
      Scale_Factor: 1,
      Custom_Hard_XExtent: d.half[0],
      Custom_Hard_YExtent: d.half[1],
      Icon_Name: d.card,
      Radar_Icon_Name: d.radar[0],
      Radar_Icon_Size: `${d.radar[1]} ${d.radar[1]}`,
      Text_ID: warLine(base(name).toUpperCase() + '_NAME', d.text),
      GUI_Row: 1,
      CategoryMask: 'Dreadnought',
      Targeting_Priority_Set: 'Dreadnought',
      Affiliation: side.faction,
      Tech_Level: d.tech,
      Required_Star_Base_Level: 3,
      Required_Special_Structures: `GC_Shipyard2_${code} | IW_Shipyard2_${code}`,
      Population_Value: d.pop,
      Build_Cost_Credits: d.price,
      Build_Time_Seconds: d.time,
      Tactical_Build_Cost_Multiplayer: 175000,
      Tactical_Build_Time_Seconds: 95,
      AI_Combat_Power: d.power,
      Max_Speed: d.speed,
      Max_Rate_Of_Turn: d.turn,
      Max_Rate_Of_Roll: 0.025,
      Hyperspace_Speed: 0.3,
      Armor_Type: 'Armor_Starship_170',
      Shield_Armor_Type: 'Shield_Starship',
      Shield_Points: d.shields,
      Shield_Refresh_Rate: d.regen,
      Tactical_Health: d.hull,
      Space_FOW_Reveal_Range: 20000,
      Targeting_Max_Attack_Distance: d.reach,
      HardPoints: Object.values(d.parts)
        .flat()
        .map(bone => partName(base(name), bone))
        .join(', '),
      Starting_Spawned_Units_Tech_0: side.flies.map(([f, n]) => `${f}, ${n}`),
      Reserve_Spawned_Units_Tech_0: side.flies.map(([f, , n]) => `${f}, ${n}`),
      Death_Explosions: 'Death_Star_Reactor_Explosion'
    });
    // the officers and engines of a ship of that side, as the mod has them
    for (let o = crew; o && o !== from; o = o.parent)
      for (const [k, v] of o.props) if (/^(death_)?sfxevent_/.test(k) && !t.props.has(k)) t.props.set(k, v);
    describeShip(t, t, {
      cls: 'Star Dreadnought',
      does: [
        ...(d.note ? [d.note] : []),
        ...Object.entries(GUNS)
          .filter(([kind]) => d.parts[kind])
          .map(([kind, g]) => `${d.parts[kind].length} × ${g.text}`),
        ...side.flies.map(([, n, more, text]) => `${n} ${text} (+${more})`)
      ],
      history: d.history
    });
    db.addType(t);
  }
}

/** Their parts: hard points load after the ships (heroshipdata.js addWarHardpoints). The engines' light is part of the model. */
export function addDreadnoughtParts(db, ObjType) {
  for (const [name, d] of DREADNOUGHT_TYPES) {
    if (!db.type(name)) continue;
    for (const [kind, bones] of Object.entries(d.parts))
      for (const bone of bones) {
        const id = partName(base(name), bone),
          g = GUNS[kind],
          p = g || SYSTEMS[kind];
        if (db.hardpoints.has(id.toUpperCase())) continue;
        const h = make(ObjType, 'HardPoint', id, null, {
          Type: 'HARD_POINT_' + p.type,
          Is_Targetable: 'Yes',
          Is_Destroyable: 'Yes',
          Health: p.health,
          Tooltip_Text: p.text,
          Death_Explosion_Particles: 'Large_Explosion_Space',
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
            Fire_Inaccuracy_Distance: ['All, 60', 'Fighter, 40', 'Interceptor, 40', 'Bomber, 40', 'Corvette, 40'],
            Allow_Opportunity_Fire_When_Idle: 'True',
            Allow_Opportunity_Fire_When_Targeting: 'True'
          }),
          ...(d.turrets?.[kind] && {
            War_Turret_Speed: d.turrets[kind][0],
            War_Turret_Muzzles: d.turrets[kind].slice(1).map(String)
          })
        });
        db.hardpoints.set(h.name.toUpperCase(), h);
      }
  }
}
