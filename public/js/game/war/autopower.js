// Galactic War fork (GPL-3.0-or-later): what fighters count for when a battle is worked out and not fought (DESIGN.md §6 decision 276).
//
// The mod rates its ships at about their price and its squadrons at a tenth to a third of theirs, which leaves every carrier,
// every fighter-heavy fleet and every space station far weaker on the map than in a battle. Real battles against the same
// fleets worked out put a squadron at three to six times its rating. Only our own multiplier is here; the ratings are the mod's.
const key = x => String(x || '').toUpperCase();

/** PROVISIONAL. How many times its rating a squadron counts for, and the most that may raise it to, of its price. */
export const CRAFT_POWER = 3;
export const CRAFT_MOST = 0.6;
/** What a squadron waiting in the hangar counts for beside one that starts in space: only so many fly at once. */
export const RESERVE_SHARE = 0.5;
/** Squadrons without end (a count below none) count as this many times those that start in space. */
export const ENDLESS = 2;

/**
 * PROVISIONAL. What a space station itself counts for, by level, without its ships. The mod gives every side's the same, and
 * in real battles a level 3 station holds off three Star Destroyers; the main factions' have nine times the guns of the rest. The CIS
 * is a main faction (mains.js), but its stations are the mod's lesser ones, so they count as what they are.
 */
export const STATION_POWER = { main: { 2: 6000, 3: 18000 }, other: { 2: 4000, 3: 10000 } };
const MAIN = ['EMPIRE', 'REBELALLIANCE', 'CRIMINALUNDERWORLD'];

const SMALL = ['FIGHTER', 'INTERCEPTOR', 'BOMBER', 'GUNSHIP'];
const small = t => [...t.categories()].some(c => SMALL.includes(key(c)));

const raised = new WeakSet();
let reserves = false;
/** Type -> the war's own figure. The loaded data keep the mod's, which the computer goes by in a fought battle. */
const ratings = new Map();

/** What a type counts for in the war, or undefined for the mod's own figure; and how many are known, for a cache of them. */
export const warRating = t => ratings.get(t);
export const ratingsKnown = () => ratings.size;

/** Works out the ratings of craft and stations from the loaded data, once. Heroes keep theirs (herocraft.js). Returns how many were raised. */
export function applyCraftPower(db) {
  if (raised.has(db)) return 0;
  raised.add(db);
  reserves = true;
  const by = new Map(),
    priced = new Map();
  for (const squad of db.types.values()) {
    const crew = squad.list('Squadron_Units');
    if (!crew.length) continue;
    const members = crew.map(n => db.type(n)).filter(Boolean);
    if (!members.length || !members.every(small) || members.some(m => m.bool('Is_Named_Hero')) || squad.bool('Is_Named_Hero')) continue;
    const rated = members.reduce((n, m) => n + Math.max(0, m.num('AI_Combat_Power', 0)), 0),
      price = squad.num('Build_Cost_Credits', 0);
    if (!(rated > 0)) continue;
    // a craft in several squadrons goes by the one it is worth most in
    const times = Math.max(1, Math.min(CRAFT_POWER, (CRAFT_MOST * price) / rated));
    for (const m of new Set(members)) {
      by.set(m, CRAFT_POWER);
      if (price > 0) priced.set(m, Math.max(priced.get(m) || 1, times));
    }
  }
  for (const [m, times] of priced) by.set(m, times);
  for (const [t, times] of by) ratings.set(t, Math.round(t.num('AI_Combat_Power', 0) * times));
  for (const t of db.types.values()) {
    if (!/^StarBase$/i.test(t.tag) || !(t.num('AI_Combat_Power', 0) > 0)) continue;
    const sides = t.list('Affiliation').map(a => key(a.trim())),
      v = STATION_POWER[sides.some(a => MAIN.includes(a)) ? 'main' : 'other'][t.num('Base_Level', 0)];
    if (v > t.num('AI_Combat_Power', 0)) ratings.set(t, v);
  }
  return by.size;
}

/** A ship's squadrons for a battle that is worked out: those it starts with and, at a share, those in reserve. */
export function withReserves(type, tech, spawns, db) {
  if (!reserves) return spawns;
  const out = new Map(spawns.map(s => [s.type, s.count]));
  for (let i = Math.min(tech, 5); i >= 0; i--) {
    const v = type.list('Reserve_Spawned_Units_Tech_' + i);
    if (!v.length) continue;
    for (let j = 0; j + 1 < v.length; j += 2) {
      const t = db.type(v[j].trim()),
        n = +v[j + 1] || 0;
      if (!t || !n) continue;
      const more = n < 0 ? ENDLESS * (spawns.find(s => s.type === t)?.count || 1) : n;
      out.set(t, (out.get(t) || 0) + more * RESERVE_SHARE);
    }
    break;
  }
  return [...out].map(([t, count]) => ({ type: t, count }));
}

/** The counter table's missing rows: without one, a ship of that class counts for nothing on its own side and is never hit. */
export const LIKE = { ESCORTCORVETTE: 'CORVETTE', CARRIER: 'FRIGATE' };
const SHIPS = [
  'FIGHTER',
  'INTERCEPTOR',
  'BOMBER',
  'GUNSHIP',
  'CORVETTE',
  'FRIGATE',
  'DESTROYER',
  'CAPITAL',
  'BATTLECRUISER',
  'BATTLESHIP',
  'BATTLECARRIER',
  'DREADNOUGHT'
];
const STATION = 'SpaceStructure';
/** Also a space station's own guns: the table has no weight for them against anything, so a station only took fire. */
export function fillContrast(table, like = LIKE) {
  const has = k => [...table.keys()].find(n => n.split(/[\s,|]+/).some(x => key(x) === k));
  const out = new Map();
  for (const [name, row] of table) {
    const ship = name.split(/[\s,|]+/).some(x => SHIPS.includes(key(x))),
      armed = [...(row.kinds?.keys() || [])].some(k => key(k).split('|').includes(key(STATION)));
    out.set(name, ship && row.kinds && !armed ? { ...row, kinds: new Map([...row.kinds, [STATION, 1]]) } : row);
  }
  for (const [k, from] of Object.entries(like)) {
    const row = has(from);
    if (!has(k) && row) out.set(k, out.get(row));
  }
  return out;
}
