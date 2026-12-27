// Galactic War fork (GPL-3.0-or-later): the leaders' and admirals' ships by era (DESIGN.md §4.3.3, decisions 55 and 187).
//
// Remake has a hero version of some of these hulls (the Accuser, Admonitor, Home One, Merciless, Executrix, Piett's
// Executor). The rest are made here when the data loads: a variant of the mod's own hull carrying the hero's name,
// portrait and passive bonuses. They exist wherever the data is loaded (page, battle thread, servers), so a save or a
// battle can always name them; nothing can build them, and outside a war nothing uses them.
//
// Imports only what has no imports of its own: gamedata.js loads this.
import { addCarrier, addCarrierParts } from './carrierdata.js';
import { addDreadnoughts, addDreadnoughtParts } from './dreadnoughtdata.js';
import { addVong, addVongParts } from './vongdata.js';
import { describeAs, describeShip, figure, percent } from './warcards.js';

/** Made types: the hull each is a variant of, and the mod's hero ship it takes name, portrait and bonuses from. */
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
    text: 'Anakin Skywalker',
    about:
      'Luke would not leave the second Death Star without his father. Darth Vader is gone; the man who flew from the wreck fights beside his son.'
  }
};

/**
 * Decision 317: how long a lost hero is gone, by the ship they fly, the same for every faction (seconds): fighters and ships
 * up to a frigate, destroyers and capital ships, the heaviest. The two leaders who keep out of the fighting have their own.
 * Heroes the mod's story brings back go by the same (heroships.js heroWait). PROVISIONAL.
 */
export const HERO_BACK = { light: 600, warship: 900, heavy: 1200, leader: 300 };
/** The combat rating from which a ship counts as one of the heaviest, besides the mega ships. */
export const HEAVY_POWER = 18000;

/**
 * Each hero: the ship per era (null: not here yet), every other type the mod or an older war may have them in, and how
 * long they are gone once lost (HERO_BACK). `prize`: a ship for good once the faction holds a world in an era,
 * or once something has happened in the war (`when`, a key of `ai.ending`). `reborn`: they die then, and come back in it at
 * that world at once. `ends`: gone for good once that has happened (a key of `ai.ending`).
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
const LEADERS = new Set(['palpatine', 'mothma', 'zann']);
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
export const WAR_SHOTS = new Map([DEVOUR, MASS_SHADOW, SIEGE_SALVO].map(w => [w.kind, w]));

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

export function addHeroHulls(db, ObjType) {
  addHunter(db, ObjType);
  addDarkHulls(db, ObjType);
  addShadow(db, ObjType);
  addReaper(db, ObjType);
  addVong(db, ObjType);
  addCarrier(db, ObjType);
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
    const own = passives(from, name),
      base = hull.sub('Abilities')[0];
    if (own.length) {
      const block = base || from.sub('Abilities')[0];
      t.subs.set('abilities', [clone(block, { children: [...(base?.children || []), ...own] })]);
    }
    db.addType(t);
    made.push(name);
  }
  return made;
}

/** The share of its price a faction pays for a ship: the Sith and the CSA have the Dark Reaper cheaper (decision 421). */
export const warPrice = (type, owner) => (type.name === REAPER.type && REAPER.price[String(owner || '').toUpperCase()]) || 1;
