// Galactic War fork (GPL-3.0-or-later): the factions' starting worlds on a new war (decisions 110, 126, 240, 471).
//
// Remake scatters some factions' starting worlds across the galaxy; the war pulls them together.
// Each start takes worlds and gives others up to the Independent Forces:
// - the Rebels give up Dantooine and Ilum and take Bespin, Isde Nada, Terminus, Phindar, Arda and
//   Vjun beside their two bases (decision 110; both are capitals, war/rebelbase.js);
// - the Underworld takes Geonosis and Arkanis (decision 126);
// - the CIS has two bases, one around Muunilinst and one around Mustafar, in the south beside the
//   Underworld, and gives up every other world it holds (decisions 126 and 471). Both are capitals,
//   as the Rebels' are; its ships are shared out over the two (cisstart.js);
// - the Sith take Korriban, beside Dromund Kaas (decision 240).
// A taken world passes with its station and orbitals; the old owner's ground forces leave and its
// ships go to its own nearest planet. A world given up passes whole, except the giver's ships, which
// go to its nearest world. The starts run in table order, each taking then giving up, so a world
// one start gives up by name can be taken by a later one,
// and a world another start takes is never among the rest a `keep` list gives up to the
// Independents (the CIS's Geonosis is left for the Underworld, whichever runs first).
//
// A fixed capital isn't saved with the galaxy either (the engine rebuilds its players from the
// campaign): `setWarCapitals` runs on every boot, saves included, and on every think.
import { WAR_INDEPENDENTS, nearestOf } from './factions.js';
import { placeholderPlanets } from './placeholders.js';
import { CIS_BASES, settleHome } from './rebelcapitals.js';

const key = x => String(x || '').toUpperCase();

/** The worlds of the CIS's two bases, each with its capital first (decision 471). */
export const CIS_NORTH = ['Muunilinst_GC', 'Ord_Trasi_GC', 'Borosk_GC', 'Mygeeto_GC'];
export const CIS_SOUTH = ['Mustafar_GC', 'Sluis_Van_GC', 'Dagobah_GC', 'Utapau_GC'];
/** Worlds it had around Muunilinst until then: the Independents' now, whoever the campaign gives them to. */
const CIS_FREED = ['Bastion_GC', 'Dubrillion_GC', 'Dantooine_GC', 'AetenII_GC'];

/**
 * Per faction: `take` the worlds it takes; `drop` the worlds it gives up, or `keep` the only worlds
 * it keeps (everything else it holds is given up); `free` worlds that go to the Independents whichever minor faction holds them;
 * `capital` the fixed capitals, the first it holds being its home. In order.
 */
export const WAR_STARTS = {
  RebelAlliance: {
    take: ['Bespin_GC', 'Isde_Nada_GC', 'Terminus_GC', 'Phindar_GC', 'Arda_GC', 'Vjun_GC'],
    drop: ['Dantooine_GC', 'Ilum_GC']
  },
  CriminalUnderworld: { take: ['Geonosis_GC', 'Arkanis_GC'] },
  CIS: { capital: CIS_BASES, take: [...CIS_NORTH.slice(1), ...CIS_SOUTH], free: CIS_FREED, keep: [...CIS_NORTH, ...CIS_SOUTH] },
  Sith: { take: ['Korriban_GC'] }
};
/** Factions whose planets are never taken. Not the CIS, though it is a main faction (mains.js): the Underworld takes Geonosis from it. */
const MAJORS = ['EMPIRE', 'REBELALLIANCE', 'CRIMINALUNDERWORLD'];

const real = p => p && !p.background && !p.warPlaceholder && !p.destroyed;
const park = (f, at) => Object.assign(f, { planet: at, pos: null, path: [], dest: -1, leg: null });
const dropOwned = (p, keep) => {
  for (const q of Object.values(p.production || {})) for (let i = q.length - 1; i >= 0; i--) if (!keep(q[i].owner)) q.splice(i, 1);
};

/**
 * One faction's start: takes, then gives up. `taken` lists worlds any start takes, which a `keep`
 * list's rest never gives up (they are left for the taker). A planet the mod doesn't have, or one a major faction holds, isn't taken. Returns what changed.
 */
export function applyStart(g, faction, start, { to = WAR_INDEPENDENTS, taken = new Set(start.take || []) } = {}) {
  const out = { taken: [], dropped: [], moved: 0 };
  const mine = owner => key(owner) === key(faction);
  const byName = new Map(g.planets.map(p => [p.name, p]));
  if (!g.players?.some(p => mine(p.faction))) return out;
  for (const n of start.take || []) {
    const p = byName.get(n);
    if (!real(p) || mine(p.owner) || MAJORS.includes(key(p.owner))) continue;
    // the planet, its station and orbitals pass to the taker; the old owner's ground forces leave
    const was = p.owner;
    p.owner = faction;
    p.politicalOwner = undefined;
    if (p.station) p.stationOwner = faction;
    for (const u of [...p.orbitalStructures, ...p.groundStructures]) u.owner = faction;
    p.garrison = p.garrison.filter(u => mine(u.owner));
    dropOwned(p, mine);
    out.taken.push(`${p.name} (${was || 'none'})`);
    for (const f of g.fleets)
      if (f.planet === p.index && !f.leg && !mine(f.owner)) {
        const home = nearestOf(g, p.index, f.owner);
        if (home === null) f.units = [];
        else park(f, home);
      }
  }
  for (const n of start.free || []) {
    const p = byName.get(n);
    if (!real(p) || MAJORS.includes(key(p.owner)) || [faction, to].some(o => key(o) === key(p.owner))) continue;
    const was = p.owner;
    p.owner = to;
    p.politicalOwner = undefined;
    if (p.station) p.stationOwner = to;
    for (const u of [...p.garrison, ...p.orbitalStructures, ...p.groundStructures]) u.owner = to;
    dropOwned(p, () => false);
    for (const f of g.fleets)
      if (f.planet === p.index && !f.leg && key(f.owner) === key(was)) {
        const home = nearestOf(g, p.index, was);
        if (home === null) f.units = [];
        else park(f, home);
      }
    out.dropped.push(p.name);
  }
  // a `keep` list gives up the rest, except worlds another start takes and the mod's off-map
  // placeholders (war/placeholders.js retires those); a `drop` list is given up as named
  const keep = start.keep && new Set(start.keep);
  const off = keep && new Set(placeholderPlanets(g).map(p => p.name));
  const rest = p => mine(p.owner) && !keep.has(p.name) && !taken.has(p.name) && !off.has(p.name);
  const drops = keep ? g.planets.filter(rest).map(p => p.name) : start.drop || [];
  for (const n of drops) {
    const p = byName.get(n);
    if (!real(p) || !mine(p.owner)) continue;
    // everything there goes to the Independent Forces, except ships, which go to the giver's nearest world
    p.owner = to;
    p.politicalOwner = undefined;
    if (p.station && mine(p.stationOwner || faction)) p.stationOwner = to;
    for (const list of ['garrison', 'orbitalStructures', 'groundStructures']) for (const u of p[list]) if (mine(u.owner)) u.owner = to;
    dropOwned(p, o => !mine(o));
    out.dropped.push(p.name);
    for (const f of g.fleets)
      if (f.planet === p.index && !f.leg && mine(f.owner)) {
        const home = nearestOf(g, p.index, faction);
        if (home === null) continue;
        park(f, home);
        out.moved += f.units.length;
      }
  }
  g.fleets = g.fleets.filter(f => f.units.length);
  return out;
}

/** Every faction's start, in order. Only on a new war: a save has them already. Returns what changed, by faction. */
export function applyWarStarts(g, starts = WAR_STARTS, to = WAR_INDEPENDENTS) {
  const taken = new Set(Object.values(starts).flatMap(s => s.take || []));
  const out = {};
  for (const [faction, start] of Object.entries(starts)) out[faction] = applyStart(g, faction, start, { to, taken });
  for (const p of g.players || []) p.credits = Math.max(p.credits || 0, WAR_CREDITS[p.faction] || 0);
  setWarCapitals(g, starts);
  return out;
}

/** Decision 257: how far a faction's tech goes, where the war lets it further than the campaign (the CSA: 2; the CIS: 3, decision 469). */
export const WAR_TECH = { CSA: 3, CIS: 5 };
/** What a faction starts a new war with, where the campaign gives it a minor one's (decision 469): the CIS had 15,000. */
export const WAR_CREDITS = { CIS: 40000 };

/** Makes each fixed capital its faction's home (`player.home`), or the first it holds of two, or its richest world. Returns the factions with one. */
export function setWarCapitals(g, starts = WAR_STARTS) {
  for (const p of g.players || []) p.maxTech = Math.max(p.maxTech, WAR_TECH[p.faction] || 0); // a save keeps the old limit
  const set = [];
  for (const [faction, start] of Object.entries(starts)) {
    if (start.capital && settleHome(g, faction, [start.capital].flat()) >= 0) set.push(faction);
  }
  return set;
}
