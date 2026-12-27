// Galactic War fork (GPL-3.0-or-later): parts to aim at on the largest ships that had none: the Praetor, the Mandator II, the
// Executor, the Subjugator, the Viscount and the Eclipse (DESIGN.md §6 decisions 343, 345 and 373), and on heroes' ships.
//
// The mod marks every hardpoint of theirs untargetable and indestructible, so each is one lump of hull: nothing on it can be aimed
// at, crippled or repaired. In war battles their shield generators, hangars, engines, launchers and main guns, and every other pair of
// their smaller guns, become parts like any other ship's. Half of the parts' health is taken out of the hull, so that the
// ship as a whole stands as much as before. A ship with parts dies when the last of them does unless told not to, and these are: with a
// third of the health in their parts they would fall to a third of the fire. Battles alone: the map and autoresolve go by the mod's figures.
import { applyWarTypes, CACHES } from './typeoverlay.js';

/** By ship class: how its parts' names begin, and per kind of part its health, its name to players and how many of the row. PROVISIONAL. */
export const BIG_PARTS = [
  {
    prefix: 'HP_Praetor_',
    parts: {
      Hangar: { health: 4000, text: 'TEXT_FIGHTER_BAY_HARDPOINT', sound: 'Unit_Hardpoint_Bay_Death' },
      Engines: { health: 8000, text: 'TEXT_ENGINE_HARDPOINT', sound: 'Unit_Hardpoint_Engines_Death' },
      ML: { health: 1500, text: 'TEXT_WEAPON_CONCUSSIONMISSILE_HEAVY' },
      PTL: { health: 1500, text: 'TEXT_WEAPON_SCO_PROTON_TORPEDO_LAUNCHER' },
      LC: { health: 1500, text: 'TEXT_WEAPON_SCO_HEAVY_LASER_CANNON' },
      TLQ: { health: 2000, text: 'TEXT_WEAPON_HEAVY_QUAD_TURBOLASER_CANNON' },
      TLD: { health: 1000, text: 'TEXT_WEAPON_MEDIUM_DUAL_TURBOLASER_CANNON', half: true },
      IC: { health: 1000, text: 'TEXT_WEAPON_HEAVY_ION_CANNON', half: true }
    }
  },
  {
    prefix: 'HP_Mandator_',
    parts: {
      Shield: { health: 8000, text: 'TEXT_SHIELD_GENERATOR_HARDPOINT' },
      Hanger: { health: 4000, text: 'TEXT_FIGHTER_BAY_HARDPOINT', sound: 'Unit_Hardpoint_Bay_Death' },
      ML: { health: 1500, text: 'TEXT_WEAPON_CONCUSSIONMISSILE_HEAVY' },
      OTL: { health: 1000, text: 'TEXT_WEAPON_HEAVY_TURBOLASER_CANNON' },
      TBLT: { health: 800, text: 'TEXT_WEAPON_HEAVY_QUAD_TURBOLASER_CANNON', half: true },
      ICT: { health: 800, text: 'TEXT_WEAPON_HEAVY_ION_CANNON' }
    }
  },
  {
    prefix: 'HP_Executor_', // the Lusankya and the heroes' own as well
    parts: {
      Shield: { health: 8000, text: 'TEXT_SHIELD_GENERATOR_HARDPOINT' },
      Hanger: { health: 3000, text: 'TEXT_FIGHTER_BAY_HARDPOINT', sound: 'Unit_Hardpoint_Bay_Death', half: true },
      HIC: { health: 1500, text: 'TEXT_WEAPON_HEAVY_ION_CANNON' },
      HML: { health: 1500, text: 'TEXT_WEAPON_CONCUSSIONMISSILE_HEAVY', half: true },
      HTL: { health: 2500, text: 'TEXT_WEAPON_HEAVY_TURBOLASER_CANNON' },
      DTL: { health: 1200, text: 'TEXT_WEAPON_MEDIUM_DUAL_TURBOLASER_CANNON', half: true }
    }
  },
  {
    prefix: 'HP_Subjugator_', // its great ion cannon is an ability, not a part
    parts: {
      S: { health: 12000, text: 'TEXT_SHIELD_GENERATOR_HARDPOINT' },
      H: { health: 4000, text: 'TEXT_FIGHTER_BAY_HARDPOINT', sound: 'Unit_Hardpoint_Bay_Death' },
      MTL: { health: 900, text: 'TEXT_WEAPON_MEDIUM_DUAL_TURBOLASER_CANNON', half: true }
    }
  },
  {
    prefix: 'HP_VSD_', // the Viscount, Mon Mothma's as well (the Victory's begin otherwise)
    parts: {
      Engines: { health: 8000, text: 'TEXT_ENGINE_HARDPOINT', sound: 'Unit_Hardpoint_Engines_Death' },
      Hanger: { health: 3000, text: 'TEXT_FIGHTER_BAY_HARDPOINT', sound: 'Unit_Hardpoint_Bay_Death' },
      PTL: { health: 1500, text: 'TEXT_WEAPON_SCO_PROTON_TORPEDO_LAUNCHER' },
      HTL: { health: 2500, text: 'TEXT_WEAPON_HEAVY_TURBOLASER_CANNON' },
      IC: { health: 1200, text: 'TEXT_WEAPON_HEAVY_ION_CANNON', half: true },
      TL: { health: 1500, text: 'TEXT_WEAPON_HEAVY_QUAD_TURBOLASER_CANNON', half: true }
    }
  },
  {
    prefix: 'HP_Eclipse_', // its superlaser is an ability, not a part
    parts: {
      Shield: { health: 12000, text: 'TEXT_SHIELD_GENERATOR_HARDPOINT' },
      Hanger: { health: 4000, text: 'TEXT_FIGHTER_BAY_HARDPOINT', sound: 'Unit_Hardpoint_Bay_Death' },
      OTL: { health: 2500, text: 'TEXT_WEAPON_HEAVY_TURBOLASER_CANNON', half: true },
      IC: { health: 1200, text: 'TEXT_WEAPON_MEDIUM_ION_CANNON', half: true },
      TL: { health: 1200, text: 'TEXT_WEAPON_MEDIUM_TURBOLASER_CANNON', half: true }
    }
  }
];

/** Which of a row stay when only half do: pairs, as a row may go port, starboard, port... */
const inHalf = n => n % 4 === 1 || n % 4 === 2;

/** How much of the parts' health the hull gives up. With all of it fire on the hull alone would end a ship far sooner than before; with none, fire on her parts would be wasted. PROVISIONAL */
export const FROM_HULL = 0.5;

const done = new WeakSet();
/** Makes them parts, once for the loaded data (hard points load after the ships). Returns the names of the parts. */
export function applyBigParts(db, table = BIG_PARTS) {
  if (!db.hardpoints?.size || done.has(db)) return [];
  done.add(db);
  const out = [];
  for (const { prefix, parts } of table) {
    const mine = n => n.toUpperCase().startsWith(prefix.toUpperCase()),
      types = [...db.types.values()].filter(t => t.list('HardPoints').some(mine)),
      names = new Set(
        types
          .flatMap(t => t.list('HardPoints'))
          .filter(mine)
          .map(n => n.toUpperCase())
      ),
      kinds = new Map(Object.entries(parts).map(([k, p]) => [k.toUpperCase(), p]));
    const health = new Map();
    for (const name of names) {
      const [, kind, n] = /^(.+?)_(\d+)$/.exec(name.slice(prefix.length)) || [],
        p = kinds.get(kind),
        h = db.hardpoints.get(name);
      if (!p || !h || (p.half && !inHalf(+n))) continue;
      const set = (k, v) => h.props.set(k.toLowerCase(), [String(v)]);
      set('Is_Targetable', 'Yes');
      set('Is_Destroyable', 'Yes');
      set('Health', p.health);
      set('Tooltip_Text', p.text);
      set('Death_Explosion_SFXEvent', p.sound || 'Unit_Hardpoint_Turbo_Laser_Death');
      health.set(name, p.health);
      for (const c of CACHES) delete h[c]; // (one read before would go on by its old values)
      out.push(name);
    }
    const hulls = {};
    for (const t of types) {
      const own = t.list('HardPoints').reduce((sum, n) => sum + (health.get(n.toUpperCase()) || 0), 0),
        hull = t.num('Tactical_Health', 0);
      if (own && hull > own)
        hulls[t.name] = { Tactical_Health: hull - own * FROM_HULL, Should_Be_Destroyed_When_All_Hardpoints_Destroyed: 'No' };
    }
    applyWarTypes(db, hulls);
  }
  return out;
}

const WHAT = ['Is_Targetable', 'Is_Destroyable', 'Health', 'Tooltip_Text', 'Death_Explosion_SFXEvent', 'Death_Explosion_Particles'];
const up = s =>
  String(s || '')
    .trim()
    .toUpperCase();
/** What a hard point is, whoever's: the hull its name is of, where it sits and what it does (HP_MC80_Hero_H and HP_MC80_H are one). */
const place = h => [up(h.name).split('_')[1], up(h.str('Attachment_Bone')), up(h.str('Type'))].join('|');
const HULLS = ['CORVETTE', 'FRIGATE', 'CRUISER', 'CAPITAL', 'DREADNOUGHT']; // (not craft)
const doneHeroes = new WeakSet();
/**
 * Decision 373: the mod gives most heroes' ships hard points nobody can aim at, where the same hull without a hero has parts. Each such
 * hard point takes what makes it a part, its health too, from its double on the plain hull. The hull stays as it is: a hero is as hard to
 * destroy as before, but can lose guns, hangar and engines like anybody. Once for the loaded data; returns the ships that have parts now.
 */
export function applyHeroParts(db) {
  if (!db.hardpoints?.size || doneHeroes.has(db)) return [];
  doneHeroes.add(db);
  const of = t =>
      t
        .list('HardPoints')
        .map(n => db.hardpoints.get(up(n)))
        .filter(Boolean),
    ships = [...db.types.values()].filter(
      t => t.num('Tactical_Health', 0) > 0 && t.list('HardPoints').length && HULLS.some(c => t.categories().has(c))
    ),
    aimed = h => h.bool('Is_Targetable'),
    doubles = new Map(),
    shared = new Set(), // hard points a ship with parts has as well: not a part there, so left alone
    bare = [];
  for (const t of ships) {
    const list = of(t);
    if (!list.some(aimed)) bare.push([t, list]);
    else
      for (const h of list)
        if (!aimed(h)) shared.add(h);
        else if (!doubles.has(place(h))) doubles.set(place(h), h);
  }
  const mended = new Set(),
    out = [],
    fixed = {};
  for (const [t, list] of bare) {
    const taken = new Set();
    for (const h of list) {
      const at = place(h),
        from = doubles.get(at);
      if (!from || shared.has(h) || taken.has(at)) continue;
      taken.add(at);
      if (mended.has(h)) continue;
      mended.add(h);
      for (const k of WHAT) if (from.has(k)) h.props.set(k.toLowerCase(), from.props.get(k.toLowerCase()));
      for (const c of CACHES) delete h[c];
    }
    if (!taken.size) continue;
    out.push(t.name);
    fixed[t.name] = { Should_Be_Destroyed_When_All_Hardpoints_Destroyed: 'No' };
  }
  applyWarTypes(db, fixed);
  return out;
}
