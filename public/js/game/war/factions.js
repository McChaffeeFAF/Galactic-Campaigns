// Galactic War fork (GPL-3.0-or-later): the war's sides (decisions 50 and 51).
//
// Remake's grand map runs a dozen factions. The war keeps the main three (the Empire, and the
// Rebels and Underworld as their AI copies RebelAlliance and CriminalUnderworld) and five minor
// factions. Three minor factions are folded into the main three: their heroes join them (slice 5
// of GLOBAL_AI_PLAN.md) and everything else they hold goes to the Independent Forces, Remake's
// `Independents` faction. The Independent Forces own planets but are no player, so nothing runs
// them: they defend what they have and never attack or expand, there for the others to conquer.
// The empty `Rebel` player slot (the human Rebels' faction, which holds nothing on this map) goes
// too; the player side of the war will seat people on the AI copies' sides.
import { db } from '../../gamedata.js';
import { placeStartingForce } from '../galaxy.js';

/** Factions the war takes off the map, and who gets what they held. */
export const WAR_REMOVED_FACTIONS = ['Warlords', 'Republic', 'Cartels', 'Rebel'];
export const WAR_INDEPENDENTS = 'Independents';
/** The war's own faction colours (decision 338): the mod gives the Independents the very yellow of the Zann Consortium. Decision 469: and the CIS a navy too dark to read, and any lighter blue is the Empire's or the CSA's: teal. */
export const WAR_COLOURS = { Independents: '255, 92, 200, 255', CIS: '45, 212, 170, 255' };
export function applyWarColours(db, colours = WAR_COLOURS) {
  for (const [name, colour] of Object.entries(colours)) {
    const f = db.faction(name);
    if (!f) continue;
    for (const k of ['color', 'display_font_color']) f.props.set(k, [colour]);
    for (const c of ['_raw', '_num', '_list', '_bool']) delete f[c];
  }
}
/**
 * The removed factions' heroes and who inherits them (decision 51): the Warlords' go to the Empire,
 * the Republic Pretenders' to the Rebels, the Hutt Cartels' to the Underworld. Remake's story
 * scripts spawn them only for a faction in play, so the war places them itself, at the heir's
 * planet nearest where Remake starts them (`from`).
 */
export const WAR_INHERITED_HEROES = [
  { type: 'VSD_Protector', from: 'Christophisis_GC', heir: 'Empire' },
  { type: 'Kalast_Avenger', from: 'Atzerri_GC', heir: 'Empire' },
  { type: 'Blackguard', from: 'Lianna_GC', heir: 'Empire' },
  { type: 'Retaliation', from: 'Corellia_GC', heir: 'RebelAlliance' },
  { type: 'Popara_Minstrel', from: 'NalHutta_GC', heir: 'CriminalUnderworld' },
  { type: 'Kraytfang', from: 'Sleheyron_GC', heir: 'CriminalUnderworld' }
];

const key = x => String(x || '').toUpperCase();
const heroFlag = t => !!t && ([...t.categories()].some(c => c.includes('HERO')) || t.bool('Is_Named_Hero') || t.bool('Is_Generic_Hero'));
export const isHeroType = t => heroFlag(t) || t.list('Squadron_Units').some(n => heroFlag(db.type(n)));

/** The sides a campaign keeps in the war. */
export const warSides = sides => sides.filter(f => !WAR_REMOVED_FACTIONS.some(r => key(r) === key(f)));

/**
 * Hands everything the removed factions hold to the Independent Forces and takes their players
 * out of the galaxy. Any hero of theirs is taken off the map (inheritHeroes places the heirs'
 * copies). Run before the engine sets its players up. On a save it finds nothing left to move, so
 * running it again changes nothing. Returns what moved, for logging.
 */
export function foldRemovedFactions(g, removed = WAR_REMOVED_FACTIONS, to = WAR_INDEPENDENTS) {
  const gone = new Set(removed.map(key));
  const theirs = owner => gone.has(key(owner));
  const out = { planets: 0, fleets: 0, ships: 0, heroes: 0, structures: 0 };
  const keep = u => {
    if (isHeroType(u.carries || u.type)) {
      out.heroes++;
      return false;
    }
    return true;
  };
  for (const p of g.planets) {
    if (theirs(p.owner)) {
      p.owner = to;
      p.politicalOwner = undefined;
      out.planets++;
    }
    if (p.station && theirs(p.stationOwner || p.owner)) p.stationOwner = to;
    for (const list of ['garrison', 'groundStructures', 'orbitalStructures']) {
      p[list] = p[list].filter(u => !theirs(u.owner) || keep(u));
      for (const u of p[list])
        if (theirs(u.owner)) {
          u.owner = to;
          out.structures++;
        }
    }
    for (const q of Object.values(p.production || {})) for (let i = q.length - 1; i >= 0; i--) if (theirs(q[i].owner)) q.splice(i, 1);
  }
  for (const f of g.fleets) {
    if (!theirs(f.owner)) continue;
    f.units = f.units.filter(keep);
    for (const u of f.units) if (theirs(u.owner)) u.owner = to;
    f.owner = to;
    out.fleets++;
    out.ships += f.units.length;
  }
  g.fleets = g.fleets.filter(f => f.units.length);
  g.players = g.players.filter(p => !theirs(p.faction));
  return out;
}

/**
 * Places the removed factions' heroes for their heirs (WAR_INHERITED_HEROES). Only on a new war:
 * a save already has them. A hero the mod doesn't define, or an heir with no planet, is skipped.
 * Returns what was placed, for logging.
 */
export function inheritHeroes(g, list = WAR_INHERITED_HEROES) {
  const placed = [];
  const byName = new Map(g.planets.map(p => [p.name, p.index]));
  for (const h of list) {
    const type = db.type(h.type),
      from = byName.get(h.from);
    if (!type || from === undefined) continue;
    const at = nearestOf(g, from, h.heir);
    if (at === null) continue;
    if (placeStartingForce(g.planets[at], h.heir, type, g.fleets)) placed.push(`${type.name} -> ${h.heir} at ${g.planets[at].name}`);
  }
  return placed;
}

/** The planet held by `owner` fewest lanes from planet `from`, or null. */
export function nearestOf(g, from, owner) {
  const seen = new Set([from]);
  let edge = [from];
  while (edge.length) {
    const hit = edge.filter(p => key(g.planets[p]?.owner) === key(owner)).sort((a, b) => a - b)[0];
    if (hit !== undefined) return hit;
    const next = [];
    for (const p of edge) for (const l of g.links?.[p] || []) if (!seen.has(l.to)) seen.add(l.to), next.push(l.to);
    edge = next;
  }
  return null;
}
