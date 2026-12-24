// Galactic War fork (GPL-3.0-or-later): the Yuuzhan Vong's ships (vong.js; DESIGN.md §6 decision 273).
//
// The mod has their plasma and most of their names, but no ships. These are ours, and so are their models, textures and cards
// (tools/war-art/vong_*.py): every figure below was chosen against the mod's own fleet, a little better than its ships of the
// same population. Weapons sit at the bones our models have for them. Their dovin basals, which swallow fire, are plain
// shields here.
//
// Nothing is made without the mod's plasma: then vong.js finds no ships, and they never come.
import { describeShip, warLine } from './warcards.js';

const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => String(a + i).padStart(2, '0'));
const at = (prefix, ...n) => n.flat().map(i => prefix + (typeof i === 'number' ? String(i).padStart(2, '0') : i));
const YKL = (a, b) => at('YKL_', range(a, b)),
  YKM = (a, b) => at('YKM_', range(a, b)),
  YKH = (a, b) => at('YKH_', range(a, b)),
  RS = (a, b) => at('RS_', range(a, b));

const SMALL = 'Fighter, Interceptor, Bomber',
  CRAFT = SMALL + ', Gunship',
  MINOR = CRAFT + ', EscortCorvette, Corvette';

// Their sounds are events the game and the mod already have, chosen for living ships that throw molten rock: thuds, belches of
// fire, wet spits and cracking stone, never a laser, an engine's whine or a crew's voice. An event brings its own volume, reach
// and number at once, so each stands for a size of gun or ship. Where nothing fits they are silent.
const SPLIT = 'SFX_Asteroid_Detonation', // coral that cracks: a rock on a hull
  FOLD = 'Unit_Cloaking', // space closing over a ship that leaves
  hum = (idle, moving = idle) => ({
    SFXEvent_Engine_Idle_Loop: idle,
    SFXEvent_Engine_Moving_Loop: moving,
    SFXEvent_Engine_Cinematic_Focus_Loop: moving
  });
/** Their dovin basals' hum and their end, by size. Each event sounds for two or three ships at once at most. */
const VOICES = {
  escort: { ...hum('Lava_Stream_Loop'), Death_SFXEvent_Start_Die: 'Unit_Corvette_Death_SFX' },
  cruiser: { ...hum('Structure_Gravity_Generator_Loop'), Death_SFXEvent_Start_Die: 'Unit_Cruiser_Death_SFX' },
  battleship: {
    ...hum('Unit_Interdictor_Idle_Engine_Loop', 'Unit_Interdictor_Moving_Engine_Loop'),
    Death_SFXEvent_Start_Die: 'Unit_Star_Destroyer_Death_Crack_SFX'
  },
  dreadnought: { ...hum('Unit_Starbase_Engine_Loop'), Death_SFXEvent_Start_Die: 'Unit_Death_Sequence_Explosion_Long' },
  worldship: { ...hum('Unit_Starbase_Engine_Loop'), Death_SFXEvent_Start_Die: 'Planet_Death_SFX' }
};
const voiceOf = s =>
  VOICES[s.once ? 'worldship' : s.pop < 9 ? 'escort' : s.pop < 20 ? 'cruiser' : s.pop < 50 ? 'battleship' : 'dreadnought'];

/** Their shots: the mod's plasma, at our damage; `lands`: what a hit sounds like. */
const SHOTS = {
  Light: { like: 'Proj_Plasma_Light', damage: 24, kind: 'Damage_Laser_Heavy', speed: 38, lands: 'SFX_Ewok_Rock_Hit' },
  Medium: { like: 'Proj_Plasma_Medium', damage: 150, kind: 'Damage_Turbolaser_Medium', speed: 42, lands: SPLIT },
  Heavy: { like: 'Proj_Plasma_Heavy', damage: 450, kind: 'Damage_Turbolaser_Heavy', speed: 42, lands: 'SFX_Concussion_Missile_Detonation' },
  Siege: {
    like: 'Proj_Plasma_Heavy',
    damage: 900,
    kind: 'Damage_Turbolaser_Siege',
    speed: 40,
    size: 1.8,
    lands: 'SFX_Magnepulse_Detonation'
  },
  Magma: {
    like: 'Proj_Magma_Missile',
    damage: 400,
    kind: 'Damage_Missile_Heavy',
    speed: 12,
    lands: 'Weather_Ambient_Heavy_Ash_Intermittent'
  },
  Spore: {
    like: 'Proj_Spore_Missile',
    damage: 450,
    kind: 'Damage_Missile_Heavy',
    speed: 10,
    light: '110, 230, 60, 255',
    lands: 'Unit_IG88_Contamination_Hit'
  },
  Spit: { like: 'Proj_Plasma_Light', damage: 11, kind: 'Damage_Laser_Light', speed: 35 },
  Gob: { like: 'Proj_Plasma_Heavy_Weak', damage: 110, kind: 'Damage_Torpedo_Proton', speed: 12, lands: SPLIT }
};

/** The particle a shot of theirs names for its hits: no file, but the sign by which vongshots.js draws our own. */
export const vongSplash = name => 'WAR_SPLASH_VONG_' + name.toUpperCase();

/** Their weapons. `every`: from one salvo to the next; `not`: what they don't fire at. */
const GUNS = {
  L: {
    name: 'Light yaret-kor',
    shot: 'Light',
    health: 900,
    every: [2.5, 3.5],
    salvo: 5,
    pause: 0.15,
    range: 1400,
    off: 14,
    sound: 'Unit_FLAK_Fire_Ship'
  },
  M: {
    name: 'Yaret-kor',
    shot: 'Medium',
    health: 2200,
    every: [3.5, 4.5],
    salvo: 3,
    pause: 0.3,
    range: 1900,
    off: 20,
    not: SMALL,
    sound: 'Unit_Boron_Missile_Fire'
  },
  H: {
    name: 'Heavy yaret-kor',
    shot: 'Heavy',
    health: 3600,
    every: [6, 8],
    salvo: 2,
    pause: 0.5,
    range: 2700,
    off: 24,
    not: CRAFT,
    sound: 'Unit_Infantry_Grenade_Launcher_Fire'
  },
  S: {
    name: 'Great yaret-kor',
    shot: 'Siege',
    health: 6000,
    every: [8, 10],
    salvo: 2,
    pause: 0.6,
    range: 3200,
    off: 28,
    not: MINOR,
    sound: 'Unit_Mass_Driver_Fire_Heavy'
  },
  R: {
    name: 'Magma missiles',
    shot: 'Magma',
    type: 'MISSILE',
    health: 3000,
    every: [13, 15],
    salvo: 2,
    pause: 0.5,
    range: 2600,
    off: 0,
    not: CRAFT,
    sound: 'Unit_Vehicle_Flamethrower_Fire'
  },
  P: {
    name: 'Spore launcher',
    shot: 'Spore',
    type: 'MISSILE',
    health: 2600,
    every: [11, 13],
    salvo: 3,
    pause: 0.6,
    range: 3300,
    off: 30,
    not: CRAFT,
    sound: 'SFX_Anim_Felucia_Plant_Shoot_2'
  }
};

const FLIGHTS = {
  War_Vong_Coralskippers: {
    of: 'War_Vong_Coralskipper',
    text: 'TEXT_YV_YORIK_SQ_ID',
    desc: 'The living fighter of the Yuuzhan Vong, grown from yorik coral.'
  },
  War_Vong_Coral_Bombers: {
    of: 'War_Vong_Coral_Bomber',
    text: 'TEXT_YV_YORIK_G_SQ_ID',
    desc: 'A coralskipper heavy with molten rock, for ships of the line.'
  },
  War_Vong_Slayers: { of: 'War_Vong_Slayer', text: 'TEXT_YV_SLAEYRSHIP_SQ_ID', count: 8, desc: 'Flown by the best of the warrior caste.' }
};

const CRAFTS = {
  War_Vong_Coralskipper: {
    model: 'WAR_VONG_SKIPPER.ALO',
    icon: 'WAR_CARD_VONG_SKIPPER.PNG',
    passes: 'Weather_Ambient_Heavy_Sandstorm_Intermittent',
    text: 'TEXT_YV_YORIK_ID',
    kind: 'Interceptor',
    hull: 44,
    shield: 16,
    speed: 4.3,
    turn: 2.2,
    power: 6,
    size: 0.6,
    guns: [['Spit', 'muzzleA_00', 'muzzleA_01', 0.5, 300, 30]]
  },
  War_Vong_Coral_Bomber: {
    model: 'WAR_VONG_BOMBER.ALO',
    icon: 'WAR_CARD_VONG_BOMBER.PNG',
    passes: 'Unit_Headhunter_Fly_By',
    text: 'TEXT_YV_YORIK_G_ID',
    kind: 'Bomber',
    hull: 60,
    shield: 20,
    speed: 3.6,
    turn: 1.7,
    power: 11,
    size: 0.6,
    guns: [
      ['Spit', 'MuzzleA_00', 'MuzzleA_01', 0.6, 300, 30],
      ['Gob', 'MuzzleA_02', 'MuzzleA_02', 13, 850, 50, 2]
    ]
  },
  War_Vong_Slayer: {
    model: 'WAR_VONG_SLAYER.ALO',
    icon: 'WAR_CARD_VONG_SLAYER.PNG',
    passes: 'Unit_Shadowclaw_Fly_By',
    text: 'TEXT_YV_SLAEYRSHIP_ID',
    kind: 'Fighter',
    hull: 110,
    shield: 60,
    speed: 4.6,
    turn: 2.0,
    power: 20,
    size: 0.8,
    guns: [
      ['Spit', 'YKL_00', 'YKL_01', 0.35, 400, 30],
      ['Gob', 'YKH_00', 'YKH_00', 9, 700, 40, 1]
    ]
  }
};

const SKIP = 'War_Vong_Coralskippers',
  BOMB = 'War_Vong_Coral_Bombers',
  SLAY = 'War_Vong_Slayers';

/**
 * Their ships. `base`: the mod's class to stand on; `tough`: hull, shields, what the shields recover, armour; `guns`: the kind and the bones;
 * `bay`, `engine`: bones; `flies`: squadrons at once, and in reserve. `share`: how much of a swarm they are, `ward`: of the ships
 * that hold a world.
 */
const SHIPS = {
  War_Vong_Ifriil: {
    model: 'WAR_VONG_IFRIIL.ALO',
    icon: 'WAR_CARD_VONG_IFRIIL.PNG',
    text: 'TEXT_YV_IFIIL_ID',
    base: 'Corvette_Base',
    kind: 'Corvette',
    aim: 'Corvette',
    cls: 'Corvette analog',
    size: 1.1,
    pop: 4,
    cost: 1400,
    speed: 4.6,
    turn: 0.9,
    tough: [6000, 6500, 150, '040'],
    share: 10,
    ward: 4,
    guns: { L: YKL(0, 6) },
    engine: 'DB_Engines_B',
    desc: 'A small escort that keeps enemy fighters off the great ships.'
  },
  War_Vong_Scout: {
    model: 'WAR_VONG_SCOUT.ALO',
    icon: 'WAR_CARD_VONG_SCOUT.PNG',
    text: 'TEXT_YV_ADV_SS_ID',
    base: 'Frigate_Base',
    kind: 'Frigate',
    aim: 'Frigate',
    cls: 'Frigate analog',
    size: 1.1,
    pop: 6,
    cost: 1900,
    speed: 3.6,
    turn: 0.6,
    tough: [10500, 9500, 180, '050'],
    share: 8,
    ward: 5,
    guns: { L: YKL(0, 5), M: YKM(0, 1) },
    engine: 'DB_Engines_B',
    bay: ['SPAWN_00'],
    flies: [[SKIP, 1, 2]],
    desc: 'It goes before the fleet, and tells it where the prey is.'
  },
  War_Vong_Spore_Ship: {
    model: 'WAR_VONG_SPORE.ALO',
    icon: 'WAR_CARD_VONG_SPORE.PNG',
    text: 'TEXT_YV_SPORE_SHIP_ID',
    base: 'Frigate_Base',
    kind: 'Frigate',
    aim: 'Capital',
    cls: 'Artillery',
    size: 1.3,
    pop: 7,
    cost: 2400,
    speed: 2.4,
    turn: 0.5,
    tough: [9500, 9500, 180, '050'],
    share: 6,
    ward: 2,
    guns: { P: ['SL_00', 'SL_01'] },
    engine: 'DB_Engines_B',
    desc: 'Its spores eat through a hull from far away. Close by, it is helpless.'
  },
  War_Vong_Dkrid: {
    model: 'WAR_VONG_DKRID.ALO',
    icon: 'WAR_CARD_VONG_DKRID.PNG',
    text: 'TEXT_YV_SUUVBAN_ID',
    base: 'Frigate_Base',
    kind: 'Frigate',
    aim: 'Frigate',
    cls: 'Light cruiser analog',
    size: 0.95,
    pop: 9,
    cost: 3700,
    speed: 3.3,
    turn: 0.5,
    tough: [25000, 17500, 230, '070'],
    share: 9,
    ward: 4,
    guns: { L: YKL(0, 6), M: YKM(0, 5) },
    engine: 'DB_Engines_B',
    bay: ['Docking_Bay_00'],
    flies: [[SKIP, 1, 3]],
    desc: 'The most common warship of the invasion.'
  },
  War_Vong_Vuaspar: {
    model: 'WAR_VONG_VUASPAR.ALO',
    icon: 'WAR_CARD_VONG_VUASPAR.PNG',
    text: 'TEXT_YV_VUASPAR_ID',
    base: 'Frigate_Base',
    kind: 'Frigate',
    aim: 'Frigate',
    cls: 'Cruiser analog',
    size: 1.1,
    pop: 11,
    cost: 4800,
    speed: 3.2,
    turn: 0.4,
    tough: [30000, 25000, 280, '080'],
    share: 5,
    ward: 1,
    guns: { L: YKL(0, 3), M: YKM(0, 3), H: ['YKH_00'], R: RS(0, 1) },
    engine: 'DB_Engines_B',
    bay: ['Docking_Bay_00'],
    flies: [
      [SKIP, 1, 2],
      [BOMB, 1, 1]
    ],
    desc: 'Two halves around a great dovin basal, which bends space itself.'
  },
  War_Vong_Matalok: {
    model: 'WAR_VONG_MATALOK.ALO',
    icon: 'WAR_CARD_VONG_MATALOK.PNG',
    text: 'TEXT_YV_MATALOK_ID',
    base: 'Capital_Base',
    kind: 'Destroyer',
    aim: 'Capital',
    cls: 'Cruiser analog',
    size: 1.2,
    pop: 13,
    cost: 5900,
    speed: 2.9,
    turn: 0.3,
    tough: [42000, 30000, 320, '090'],
    share: 8,
    ward: 2,
    guns: { L: YKL(0, 5), M: YKM(0, 5), H: YKH(0, 1) },
    engine: 'DB_Engines_B',
    bay: ['Docking_Bay_00'],
    flies: [
      [SKIP, 1, 4],
      [BOMB, 1, 1]
    ],
    desc: 'A cruiser of the warrior caste, as hard as the asteroid it looks like.'
  },
  War_Vong_Miid_Roik: {
    model: 'WAR_VONG_MIID.ALO',
    icon: 'WAR_CARD_VONG_MIID.PNG',
    text: 'TEXT_YV_MIID_ROIK_ID',
    base: 'Capital_Base',
    kind: 'Capital | AntiCapital',
    aim: 'Capital',
    cls: 'Battleship analog',
    size: 1.5,
    pop: 23,
    cost: 13000,
    speed: 2.5,
    turn: 0.12,
    tough: [105000, 65000, 450, '110'],
    share: 6,
    ward: 0.5,
    guns: { L: YKL(0, 5), M: YKM(0, 9), H: YKH(0, 5), R: RS(0, 2) },
    engine: 'DB_Engines_B',
    bay: ['Docking_Bay_00', 'Docking_Bay_01'],
    flies: [
      [SKIP, 2, 6],
      [BOMB, 1, 2]
    ],
    desc: 'The backbone of their fleets, a match for any Star Destroyer.'
  },
  War_Vong_Miid_Roik_Assault: {
    model: 'WAR_VONG_MIIDASSAULT.ALO',
    icon: 'WAR_CARD_VONG_MIIDASSAULT.PNG',
    text: 'TEXT_YV_MIID_ROIK_A_ID',
    base: 'Capital_Base',
    kind: 'Capital | AntiCapital',
    aim: 'Capital',
    cls: 'Assault battleship analog',
    size: 1.45,
    pop: 25,
    cost: 14500,
    speed: 2.5,
    turn: 0.12,
    tough: [118000, 60000, 450, '110'],
    share: 4,
    ward: 0.3,
    guns: { L: YKL(0, 4), M: [...YKM(0, 11), ...YKM(13, 14)], H: YKH(0, 2), S: ['YKA_00'], R: RS(1, 2) },
    engine: 'db_engines_B',
    bay: ['Docking_Bay_00', 'Docking_Bay_01'],
    flies: [
      [SKIP, 1, 3],
      [BOMB, 1, 3]
    ],
    desc: 'Grown around one great cannon, to break stations and the largest ships.'
  },
  War_Vong_Miid_Roik_Basal: {
    model: 'WAR_VONG_MIIDBASAL.ALO',
    icon: 'WAR_CARD_VONG_MIIDBASAL.PNG',
    text: 'TEXT_YV_MIID_ROIK_DB_ID',
    base: 'Capital_Base',
    kind: 'Capital | AntiCapital',
    aim: 'Capital',
    cls: 'Shield battleship analog',
    size: 1.5,
    pop: 25,
    cost: 14500,
    speed: 2.7,
    turn: 0.13,
    tough: [92000, 115000, 800, '110'],
    share: 3,
    ward: 0.3,
    guns: { L: YKL(0, 5), M: YKM(0, 9), H: YKH(0, 5) },
    engine: 'db_engines_B',
    desc: 'Covered in dovin basals: it swallows the fire meant for the whole fleet.'
  },
  War_Vong_Slaveship: {
    model: 'WAR_VONG_SLAVESHIP.ALO',
    icon: 'WAR_CARD_VONG_SLAVESHIP.PNG',
    text: 'TEXT_YV_SLAVESHIP_ID',
    base: 'Capital_Base',
    kind: 'Capital | AntiFighter',
    aim: 'Capital',
    cls: 'Carrier analog',
    size: 1,
    pop: 34,
    cost: 19000,
    speed: 2,
    turn: 0.08,
    tough: [150000, 80000, 600, '110'],
    share: 0.8,
    ward: 0,
    guns: { M: at('BE_', range(0, 9)) },
    engine: 'DB_Engines_B',
    bay: ['DB_05'],
    flies: [
      [SKIP, 4, 14],
      [BOMB, 2, 6]
    ],
    desc: 'It carries captives for the priests, and swarms of fighters to take more.'
  },
  War_Vong_Dreadnought: {
    model: 'WAR_VONG_DREADNOUGHT.ALO',
    icon: 'WAR_CARD_VONG_DREADNOUGHT.PNG',
    text: 'TEXT_YV_ADV_DREADNOUGHT_ID',
    base: 'Super_Base',
    kind: 'Dreadnought',
    aim: 'Dreadnought',
    cls: 'Grand cruiser analog',
    size: 1.5,
    pop: 70,
    cost: 60000,
    speed: 2.2,
    turn: 0.06,
    tough: [460000, 260000, 2000, '150'],
    parts: 2.5,
    wait: 0.65,
    share: 0.9,
    ward: 0,
    guns: { L: YKL(0, 8), M: YKM(0, 9), H: YKH(0, 3), S: YKH(4, 7), R: RS(0, 7) },
    engine: 'DB_Engines_L',
    bay: at('Docking_Bay_', range(0, 3)),
    flies: [
      [SKIP, 3, 12],
      [BOMB, 2, 5],
      [SLAY, 1, 3]
    ],
    desc: 'The seat of a supreme commander. Beneath the broken shell, it still burns.'
  },
  // our own model (tools/war-art/worldship.py): one comes with an invasion, and no other is ever grown
  War_Vong_Worldship: {
    once: true,
    model: 'War_Worldship.ALO',
    icon: 'WAR_CARD_WORLDSHIP.PNG',
    radar: ['WAR_RADAR_WORLDSHIP.PNG', 0.07],
    text: 'Yuuzhan Vong Worldship',
    base: 'Super_Base',
    kind: 'Dreadnought',
    aim: 'Dreadnought',
    cls: 'Worldship',
    size: 1,
    wide: 1200,
    mapScale: 0.006,
    pop: 120,
    cost: 160000,
    speed: 1.2,
    turn: 0.03,
    tough: [1000000, 520000, 3200, '150'],
    parts: 2.5, // how much more its guns take than the same guns elsewhere, and the share of their wait between salvoes
    wait: 0.65,
    guns: { M: YKM(0, 11), H: YKH(4, 11), S: YKH(0, 3), R: RS(0, 5) },
    engine: 'DB_Engines_B',
    bay: at('Docking_Bay_', range(0, 3)),
    flies: [
      [SKIP, 6, 24],
      [BOMB, 3, 9],
      [SLAY, 2, 6]
    ],
    desc: 'A living world that carried its people across the dark between galaxies. The yammosk on its back guides the invasion. No other will come.'
  }
};

/** What vong.js grows, and the one that only comes with them. */
export const VONG_SHIPS = Object.entries(SHIPS)
  .filter(([, s]) => !s.once)
  .map(([type, { share, ward }]) => ({ type, share, ward }));
export const WORLDSHIP = 'War_Vong_Worldship';
export const VONG_MAP_SCALE = Object.fromEntries(
  Object.values(SHIPS)
    .filter(s => s.mapScale)
    .map(s => [s.model.toUpperCase(), s.mapScale])
);

const maker = (db, ObjType, store) => (tag, name, parent, props) => {
  const o = new ObjType(tag, name);
  if (parent) {
    o.parent = parent;
    o.props.set('variant_of_existing_type', [parent.name]);
  }
  for (const [k, v] of Object.entries(props)) o.props.set(k.toLowerCase(), [String(v)]);
  store(o);
  return o;
};
/** Every model of theirs, with the bones its weapons, bays and engines need (tests). */
export const vongBones = () => [
  ...Object.values(CRAFTS).map(c => [c.model, c.guns.flatMap(g => [g[1], g[2]])]),
  ...Object.entries(SHIPS).map(([name, s]) => [s.model, partsOf(name, s).map(p => p.bone)])
];
const partName = (type, bone) => `HP_${type}_${bone}`;
const theirs = db => db.type('Proj_Plasma_Medium') && db.type('Capital_Base') && db.type('Spacecraft_Base');

/** The ships, their fighters and their shots, while the game's types are read (heroshipdata.js addHeroHulls). */
export function addVong(db, ObjType) {
  if (!theirs(db) || db.type('War_Vong_Matalok')) return;
  const make = maker(db, ObjType, o => db.addType(o));
  for (const [name, s] of Object.entries(SHOTS)) {
    const like = db.type(s.like),
      burst = 'War_Splash_Vong_' + name;
    if (like) make('Particle', burst, null, { Space_Model_Name: vongSplash(name) });
    if (like)
      make('Projectile', 'War_Proj_Vong_' + name, like, {
        Projectile_Damage: s.damage,
        Damage_Type: s.kind,
        Max_Speed: s.speed,
        Projectile_Max_Flight_Distance: 5000,
        Scale_Factor: like.num('Scale_Factor', 1) * (s.size || 1),
        Projectile_Blast_Area_Damage: 0,
        Projectile_Blast_Area_Range: 0,
        Projectile_Does_Shield_Damage: 'Yes',
        Projectile_Object_Detonation_Particle: burst,
        Projectile_Object_Armor_Reduced_Detonation_Particle: burst,
        Projectile_Absorbed_By_Shields_Particle: burst,
        Projectile_SFXEvent_Detonate: s.lands || '',
        ...(s.light && { Projectile_Laser_Color: s.light })
      });
  }
  for (const [name, c] of Object.entries(CRAFTS))
    make('SpaceUnit', name, db.type('Spacecraft_Base'), {
      Space_Model_Name: c.model,
      Scale_Factor: c.size,
      Icon_Name: c.icon,
      Text_ID: c.text,
      Affiliation: 'Vong',
      CategoryMask: c.kind,
      Targeting_Priority_Set: c.kind,
      Ship_Class: c.kind === 'Bomber' ? 'Bomber' : 'Fighter',
      Is_Escort: c.kind === 'Bomber' ? 'No' : 'Yes',
      Is_Bomber: c.kind === 'Bomber' ? 'Yes' : 'No',
      Max_Lift: 2.4,
      Max_Speed: c.speed,
      Max_Thrust: 0.06,
      Max_Rate_Of_Roll: 2.4,
      Bank_Turn_Angle: 270,
      Max_Rate_Of_Turn: c.turn,
      OverrideAcceleration: 0.06,
      OverrideDeceleration: 0.18,
      Begin_Turn_Towards_Distance: 300,
      Armor_Type: c.kind === 'Interceptor' ? 'Armor_Starship_010' : 'Armor_Starship_020',
      Shield_Points: c.shield,
      Shield_Refresh_Rate: 1,
      Tactical_Health: c.hull,
      AI_Combat_Power: c.power,
      HardPoints: c.guns.map((_, i) => partName(name, i)).join(', '),
      Death_Explosions: 'Small_Explosion_Space_Vong',
      Death_SFXEvent_Start_Die: SPLIT,
      Spin_Away_On_Death_SFXEvent_Start_Die: SPLIT,
      SFXEvent_Ambient_Moving: c.passes,
      SFXEvent_Ambient_Moving_Min_Delay_Seconds: 5,
      SFXEvent_Ambient_Moving_Max_Delay_Seconds: 12
    });
  const flight = db.type('TIE_Fighter_Squadron')?.parent || db.type('TIE_Fighter_Squadron');
  for (const [name, f] of Object.entries(FLIGHTS)) {
    const c = CRAFTS[f.of],
      n = f.count || 12,
      bomber = c.kind === 'Bomber';
    make('Squadron', name, flight, {
      Text_ID: f.text,
      Icon_Name: c.icon,
      Affiliation: 'Vong',
      Squadron_Units: Array(n).fill(f.of).join(', '),
      Is_Escort: bomber ? 'No' : 'Yes',
      Is_Bomber: bomber ? 'Yes' : 'No',
      Encyclopedia_Text: warLine(name + '_DESC', f.desc),
      Autoresolve_Health: n * (c.hull + c.shield),
      Tech_Level: 99,
      Build_Cost_Credits: 40 * c.power,
      SFXEvent_Build_Started: '', // the TIE squadron's: an Imperial officer
      SFXEvent_Build_Cancelled: '',
      SFXEvent_Build_Complete: '',
      SFXEvent_Retreat_Engines_Jump: FOLD
    });
  }
  for (const [name, s] of Object.entries(SHIPS)) {
    const base = db.type(s.base),
      [hull, shield, back, armor] = s.tough,
      guns = Object.entries(s.guns);
    const t = make('SpaceUnit', name, base, {
      Space_Model_Name: s.model,
      Scale_Factor: s.size,
      Icon_Name: s.icon,
      Text_ID: s.text,
      Affiliation: 'Vong',
      Tech_Level: 99,
      CategoryMask: s.kind,
      Targeting_Priority_Set: s.aim,
      Max_Speed: s.speed,
      Max_Rate_Of_Turn: s.turn,
      Max_Rate_Of_Roll: 0.06,
      Bank_Turn_Angle: 12,
      Max_Thrust: 0.05,
      Armor_Type: 'Armor_Starship_' + armor,
      Shield_Armor_Type: 'Shield_Starship',
      Tactical_Health: hull,
      Shield_Points: shield,
      Shield_Refresh_Rate: back,
      Population_Value: s.pop,
      Build_Cost_Credits: s.cost,
      Tactical_Build_Cost_Multiplayer: s.cost,
      AI_Combat_Power: s.cost,
      Space_FOW_Reveal_Range: 2500,
      Targeting_Max_Attack_Distance: Math.max(...guns.map(([k]) => GUNS[k].range)) * 0.8,
      HardPoints: partsOf(name, s)
        .map(p => partName(name, p.bone))
        .join(', '),
      Death_Explosions: 'Large_Explosion_Space',
      ...voiceOf(s),
      SFXEvent_Retreat_Engines_Jump: FOLD,
      ...(s.radar && { Radar_Icon_Name: s.radar[0], Radar_Icon_Size: `${s.radar[1]} ${s.radar[1]}` }),
      ...(s.wide && { Custom_Hard_XExtent: s.wide, Custom_Hard_YExtent: s.wide }),
      ...(s.mapScale && { Galactic_Fleet_Override_Model_Name: s.model }),
      ...(s.flies && {
        Starting_Spawned_Units_Tech_0: '',
        Reserve_Spawned_Units_Tech_0: ''
      })
    });
    if (s.flies) {
      t.props.set(
        'starting_spawned_units_tech_0',
        s.flies.map(([f, n]) => `${f}, ${n}`)
      );
      t.props.set(
        'reserve_spawned_units_tech_0',
        s.flies.map(([f, , n]) => `${f}, ${n}`)
      );
    }
    describeShip(t, t, {
      cls: s.cls,
      does: [
        ...guns.map(([k, bones]) => `${bones.length} × ${GUNS[k].name}`),
        ...(s.flies || []).map(
          ([f, n, more]) => `${n + more} × ${{ [SKIP]: 'coralskipper', [BOMB]: 'coral bomber', [SLAY]: 'Slayer' }[f]} squadron`
        )
      ],
      history: s.desc
    });
  }
}

const partsOf = (name, s) => [
  ...Object.entries(s.guns).flatMap(([k, bones]) => bones.map(bone => ({ bone, gun: GUNS[k] }))),
  ...(s.bay || []).map(bone => ({ bone, type: 'FIGHTER_BAY', name: 'TEXT_FIGHTER_BAY_HARDPOINT', health: 0.05 })),
  { bone: s.engine, type: 'ENGINE', name: 'TEXT_ENGINE_HARDPOINT', health: 0.12 }
];

/** Their weapons and other parts: hard points load after the ships (heroshipdata.js addWarHardpoints). */
export function addVongParts(db, ObjType) {
  if (!db.type('War_Vong_Matalok')) return;
  const make = maker(db, ObjType, o => db.hardpoints.set(o.name.toUpperCase(), o));
  const place = bone => ({ Attachment_Bone: bone, Collision_Mesh: bone });
  const fires = (shot, a, b, [lo, hi], salvo, pause, range, cone, sound, off) => ({
    Fire_Bone_A: a,
    Fire_Bone_B: b,
    Fire_Cone_Width: cone,
    Fire_Cone_Height: cone,
    Randomize_Between_Fire_Bones: 'No',
    Fire_Projectile_Type: 'War_Proj_Vong_' + shot,
    Fire_Min_Recharge_Seconds: lo,
    Fire_Max_Recharge_Seconds: hi,
    Fire_Pulse_Count: salvo,
    Fire_Pulse_Delay_Seconds: pause,
    Fire_Range_Distance: range,
    Fire_SFXEvent: sound,
    Fire_Inaccuracy_Distance: `All, ${off}`
  });
  for (const [name, c] of Object.entries(CRAFTS))
    c.guns.forEach(([shot, a, b, every, reach, cone, salvo], i) =>
      make('HardPoint', partName(name, i), null, {
        Type: shot === 'Gob' ? 'HARD_POINT_WEAPON_TORPEDO' : 'HARD_POINT_WEAPON_LASER',
        Is_Targetable: 'No',
        Is_Destroyable: 'No',
        Health: 1,
        ...place(a),
        // the small guns never stop, as the mod's own don't
        ...fires(
          shot,
          a,
          b,
          [every, every],
          salvo || 500,
          salvo ? 0.2 : every,
          reach,
          cone,
          salvo ? 'SFX_Anim_Felucia_Plant_Shoot_1' : 'Unit_Infantry_Squish',
          3
        )
      })
    );
  for (const [name, s] of Object.entries(SHIPS))
    for (const p of partsOf(name, s)) {
      const g = p.gun;
      make('HardPoint', partName(name, p.bone), null, {
        Type: 'HARD_POINT_' + (g ? 'WEAPON_' + (g.type || 'LASER') : p.type),
        Is_Targetable: 'Yes',
        Is_Destroyable: 'Yes',
        Health: g ? g.health * (s.parts || 1) : Math.round(s.tough[0] * p.health),
        Tooltip_Text: g ? g.name : p.name,
        Death_Explosion_Particles: 'Explosion_Vong_HP',
        Death_Explosion_SFXEvent: g ? 'Rancor_Damage_Vehicle_SFX' : 'Unit_Breakoff_Death_SFX',
        ...place(p.bone),
        ...(g && {
          ...fires(
            g.shot,
            p.bone,
            p.bone,
            g.every.map(x => x * (s.wait || 1)),
            g.salvo,
            g.pause,
            g.range,
            360,
            g.sound,
            g.off
          ),
          ...(g.not && { Fire_Category_Restrictions: g.not }),
          Allow_Opportunity_Fire_When_Idle: 'True',
          Allow_Opportunity_Fire_When_Targeting: 'True'
        })
      });
    }
}
