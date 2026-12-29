// Galactic War fork (GPL-3.0-or-later): what the CIS can build beside the mod's own ships of its (DESIGN.md §6 decision 468).
//
//   - The four droid squadrons, which the mod only puts aboard ships. From any of its yards.
//   - The special ships of captured worlds, as the Empire, the Rebels and the Underworld have them (typeoverlay.js CAPTURED_HULLS),
//     at the worlds the mod gives each. Not those the CIS builds at home anyway.
//   - Its own Star Forge (decision 470), as the mod has one for each of the other three.
//
// All are types of our own, each a variant of the mod's: what is aboard other ships, and what the other sides build, stays as it is.
// The CIS has one kind of yard, so whatever takes a second level yard elsewhere takes that one here.
//
// Made with the data in every thread (heroshipdata.js), so no imports but the cards'.
import { warLine } from './warcards.js';

/** The CIS's yards, as the mod's own ships of its name them. */
export const CIS_YARDS = 'GC_Shipyard_CIS | EU_Shipyard_CIS | OW_Shipyard_CIS | IW_Shipyard_CIS';

/**
 * PROVISIONAL. `tech`: when each comes. The price, population and craft are the mod's.
 *
 * `craft`: what one of its craft counts for when a battle is worked out (the mod's own figure, before autopower.js), where the mod's
 * is far from what a squadron of it does. Fought for the same credits as the others' squadrons, against fighters, corvettes and a
 * frigate: the Vulture and the Tri-Fighter are worth what they are rated. The Hyena (4) does what a Hullcracker or a Sith bomber
 * squadron does, at half their rating for the price. The HMP (30) does less than a StarViper or Miy'til squadron of the same price and rating.
 */
export const DROIDS = {
  Vulture_Droid_Squadron: { tech: 1 },
  Hyena_Droid_Squadron: { tech: 1, craft: 7 },
  Tri_Fighter_Squadron: { tech: 2 },
  HMP_Gunship_Squadron: { tech: 3, craft: 22 }
};
/** The type the CIS buys: the mod's name with the side's code, as the Gozanti squadron has it. */
export const droidType = name => name + '_CIS';

/**
 * The ships of captured worlds, by which side's version ours is made from: the Underworld's, which is in its owner's colours and
 * comes at the same tech as the rest, or the Rebels' where the Underworld has none or a different one.
 */
export const CIS_CAPTURED = {
  U:
    'YT_Squadron N1_Squadron N1B_Squadron Consular Arquitens Dreadnaught_Cruiser Acclamator Invincible Venator_Star_Destroyer ' +
    'Valiant_Star_Destroyer Secutor Basilisk_Squadron Jehavey Kandosii Kyramud Sith_Interceptor_Squadron Sith_Hammer_Squadron ' +
    'Sith_Bomber_Squadron Foray_Corvette Hammerhead_Frigate Sith_Interdictor Centurion_Battlecruiser Harrower MiyTok_Squadron ' +
    'Miytil_Squadron Nova_Cruiser Battledragon Star_Home Gladiator_Star_Destroyer Bothan_Assault_Cruiser',
  R: 'Arc_170_Squadron StarViper_Squadron Crusader_Gunship Kedalbe_Battleship'
};
/** Those that carry their owner's own craft: the CIS's carry its droids. */
const ABOARD = {
  Gladiator_Star_Destroyer: { craft: 'Hyena_Droid_Squadron', name: 'Hyena' },
  Bothan_Assault_Cruiser: { craft: 'Vulture_Droid_Squadron', name: 'Vulture' }
};

/** [ours, the mod's] for every ship of a captured world. */
export const cisCaptured = () =>
  Object.entries(CIS_CAPTURED).flatMap(([code, list]) => list.split(' ').map(hull => [`${hull}_CIS`, `${hull}_${code}`]));

function variant(db, ObjType, name, hull, values) {
  const t = new ObjType(hull.tag, name),
    set = (k, v) => t.props.set(k.toLowerCase(), [String(v)]);
  t.parent = hull;
  set('Variant_Of_Existing_Type', hull.name);
  set('Affiliation', 'CIS');
  set('Required_Special_Structures', CIS_YARDS);
  for (const [k, v] of Object.entries(values)) set(k, v);
  db.addType(t);
  return t;
}

/** The squadrons aboard: as many as the ship it is made from has, but droids, and its card says so. */
function carries(t, hull, { craft, name }) {
  const [now, more] = ['Starting_Spawned_Units_Tech_0', 'Reserve_Spawned_Units_Tech_0'].map(k => {
    const count = +hull.list(k)[1] || 0;
    if (count) t.props.set(k.toLowerCase(), [`${craft}, ${count}`]);
    return count;
  });
  const lines = hull
    .list('Encyclopedia_Text')
    .map(id => (/_GARRISON_\w$/i.test(id) ? warLine(`${t.name}_GARRISON`, `${now} ${name} Squadron (+${more})`) : id));
  t.props.set('encyclopedia_text', [lines.join(' ')]);
}

/** Decision 470: the CIS's Star Forge, the Rebels' in its colours, with the marker the mod's script puts in orbit for it. */
function addForge(db, ObjType) {
  const own = { Starforge: { Tech_Level: 3 }, Starforge_ORBITAL_DUMMY: {} };
  for (const [name, values] of Object.entries(own)) {
    const from = db.type('R_' + name);
    if (!from || db.type('CIS_' + name)) continue;
    const t = variant(db, ObjType, 'CIS_' + name, from, values);
    t.props.set('required_special_structures', ['']);
    if (name === 'Starforge') t.props.set('build_countdown_text_rgba', ['45, 212, 170, 255']);
  }
  // where a battle's map puts it
  const at = db.type('Starforge Marker'),
    k = 'marker_for_specific_object_type';
  if (at && !/CIS_Starforge/.test(at.str(k))) {
    at.props.set(k, [`${at.list(k).join(', ')}, CIS_Starforge`]);
    for (const c of ['_raw', '_num', '_list', '_bool']) delete at[c];
  }
}

/** Makes them all. One the installed mod lacks is left out. */
export function addCisShips(db, ObjType) {
  addForge(db, ObjType);
  for (const [name, { tech, craft }] of Object.entries(DROIDS)) {
    const squad = db.type(name);
    if (!squad || db.type(droidType(name))) continue;
    const t = variant(db, ObjType, droidType(name), squad, { Tech_Level: tech, Required_Planets: '' });
    const crew = squad.list('Squadron_Units'),
      one = db.type(crew[0]);
    if (!craft || !one) continue;
    // a craft of ours, so that those aboard ships count for what they did
    const own = one.name + '_CIS';
    if (!db.type(own)) {
      const c = new ObjType(one.tag, own);
      c.parent = one;
      c.props.set('variant_of_existing_type', [one.name]);
      c.props.set('ai_combat_power', [String(craft)]);
      db.addType(c);
    }
    t.props.set('squadron_units', [crew.map(() => own).join(', ')]);
  }
  for (const [name, from] of cisCaptured()) {
    const hull = db.type(from),
      aboard = ABOARD[name.slice(0, -4)];
    if (!hull || db.type(name)) continue;
    const t = variant(db, ObjType, name, hull, {});
    if (aboard && db.type(aboard.craft)) carries(t, hull, aboard);
  }
}
