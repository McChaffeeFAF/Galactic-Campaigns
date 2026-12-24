// Galactic War fork (GPL-3.0-or-later): retires the mod's placeholder planets.
//
// Remake's galactic conquests carry planets that sit off the map with no hyperlanes, because the
// 2006 engine needed somewhere to put things that aren't really planets:
//  - one "<faction>_Dummy_GC" per faction, holding a unit that despawns after five seconds, so each
//    faction owns something while the campaign sets itself up;
//  - "Trieron", the research planet: the human faction's tech upgrades (Build_Advances_Tech_Level)
//    and galactic population levels can only be built there, next to its research outpost.
// In the war they are dead weight: they pay income nobody earned, count toward map control, and
// only the faction that owns Trieron can ever research. disablePlaceholders() takes them out of
// play, and rehomeResearch() lets every faction research at its own planets instead.

/** A placeholder: named as one of the mod's off-map planets, with hyperlanes (if any) only to others. */
export const PLACEHOLDER_NAME = /(^|_)DUMMY_GC$|^TRIERON$/i;

export function placeholderPlanets(g) {
  const named = new Set(g.planets.filter(p => PLACEHOLDER_NAME.test(p.name)).map(p => p.index));
  const other = l => (typeof l === 'number' ? l : (l.to ?? l.planet ?? l.b));
  return g.planets.filter(p => named.has(p.index) && (g.links?.[p.index] || []).every(l => named.has(other(l))));
}

/**
 * Takes the placeholder planets out of play: neutral, no forces, no income, unreachable. Planet
 * indexes stay as they are (fleets, routes and saves refer to them), so the planets are kept but
 * marked `warPlaceholder`; scoring and the victory count skip them. Returns their names.
 */
export function disablePlaceholders(g, neutral = 'Neutral') {
  const out = placeholderPlanets(g);
  const gone = new Set(out.map(p => p.index));
  for (const p of out) {
    p.warPlaceholder = true;
    p.owner = neutral;
    p.politicalOwner = undefined;
    p.station = null;
    p.stationOwner = null;
    p.groundStructures = [];
    p.orbitalStructures = [];
    p.garrison = [];
    p.production = { space: [], ground: [] };
    p.restricted = true;
    p.incomeHalted = true;
  }
  g.fleets = g.fleets.filter(f => !gone.has(f.planet));
  return out.map(p => p.name);
}

/**
 * Tech research without Trieron: every type that advances the tech level and is tied to a
 * placeholder planet loses that tie (Required_Planets, and the research outpost it needs as a
 * Required_Special_Structures), wherever in its variant chain the tie is written. What is left is
 * the mod's own gate (a star base, the tech level before, the price and time), so a faction
 * researches at any planet of its own with a station, one level at a time as before.
 * Remake's AI copies (Rebels, Underworld, CSA, Mandalorians) research only through `TU_Tech*`
 * items tied to another game mode's dummy planets, which this map doesn't have; with `onMap` (the
 * map's planet names), a tie to planets that are all off the map is cleared the same way.
 * Returns the names of the types changed.
 */
export function rehomeResearch(db, names, onMap = null) {
  const here = onMap && new Set([...onMap].map(n => n.toUpperCase()));
  const placeholder = n =>
    PLACEHOLDER_NAME.test(n) || names?.some(x => x.toUpperCase() === n.toUpperCase()) || (here && !here.has(n.toUpperCase()));
  const cleared = new Set();
  const changed = [];
  for (const t of db.types.values()) {
    if (!(t.num('Build_Advances_Tech_Level', 0) > 0)) continue;
    const planets = (t.str('Required_Planets') || '').split(/[\s,]+/).filter(Boolean);
    if (!planets.length || !planets.every(placeholder)) continue;
    for (let o = t; o; o = o.parent)
      for (const k of ['required_planets', 'required_special_structures'])
        if (
          o.props.has(k) &&
          !cleared.has(o.name + k) &&
          (k === 'required_planets' || /RESEARCH_OUTPOST/i.test(o.props.get(k).join(' ')))
        ) {
          cleared.add(o.name + k);
          o.props.set(k, ['']);
        }
    changed.push(t.name);
  }
  // values read so far are cached per type once data is sealed
  if (changed.length)
    for (const t of db.types.values()) {
      delete t._raw;
      delete t._num;
      delete t._list;
    }
  return changed;
}
