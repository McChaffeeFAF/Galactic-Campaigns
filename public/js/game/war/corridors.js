// Galactic War fork (GPL-3.0-or-later): our changes to the Grand map's layout for the war (decision 101).
//
// A few planets are moved off the lanes they sat on, and hyperspace lanes are added to open up chokepoints. These
// are our own overlay values: planet and campaign names, and positions in the map's own units. Moves are absolute,
// so applying the overlay again (a restored save) changes nothing.
import { db } from '../../gamedata.js';

/** Planets moved, to [x, y] (z is kept). */
export const WAR_PLANET_MOVES = {
  MalachorV_GC: [358, 384], // was [385, 386], on the Zygerria–Lianna lane
  The_Redoubt_GC: [-171, 195], // was [-171, 219], on the Ilum–Utegetu Nebula lane
  Geonosis_GC: [344, -244] // was [336, -250]: room for its row (PLANET_ROWS) beside Christophisis and Arkanis
};

/** Lanes added. */
export const WAR_ROUTES_ADDED = [
  ['AetenII_GC', 'Borosk_GC'],
  ['AetenII_GC', 'Orinda_GC'],
  ['Utegetu_Nebula_GC', 'Dorin_GC'],
  ['Byss_GC', 'NZoth_GC'],
  ['Fresia_GC', 'Borleias_GC'],
  ['Arkania_GC', 'Champala_GC'],
  ['Yavin_GC', 'Phindar_GC'],
  ['Yavin_GC', 'Serenno_GC'],
  ['Ord_Trasi_GC', 'Birgis_GC'],
  ['Dathomir_GC', 'Axxila_GC'],
  ['Mandalore_GC', 'Ringo_Vinda_GC'],
  ['Mandalore_GC', 'Lantillies_GC'],
  ['Boz_Pity_GC', 'Saleucami_GC'],
  ['MonCalamari_GC', 'Jabiim_GC'],
  ['Mustafar_GC', 'Eriadu_GC'],
  ['Bakura_GC', 'Rattatak_GC'],
  ['Abregado_Rae_GC', 'Hosnian_Prime_GC'],
  // decision 240: ways west for the Sith, who were shut in the corner behind the CSA
  ['Korriban_GC', 'Serenno_GC'],
  ['Kaas_GC', 'Telos_GC'],
  // decision 349: a third way to Byss, from the south
  ['Abregado_Rae_GC', 'Byss_GC'],
  // decision 346: the CSA's way to Raxus, and the Core's two sides joined
  ['Etti_IV_GC', 'Raxus_GC'],
  ['Aargau_GC', 'Alderaan_GC']
];

/** Planets nearer each other than this, in map units, are moved apart (decision 185). Most have 33 to their nearest. */
export const PLANET_ROOM = 20;

/**
 * Rows of planets along one lane, each closer than PLANET_ROOM to the next: laid out straight and evenly, along the line
 * from the first to the last. The `pin`th stays where it is.
 */
export const PLANET_ROWS = [
  { names: ['Coruscant_GC', 'Anaxes_GC', 'Corulag_GC', 'Brentaal_GC'], pin: 0 },
  { names: ['Rodia_GC', 'Geonosis_GC', 'Tatooine_GC'], pin: 1 }
];

const key = x => String(x || '').toUpperCase();

// Moves a planet, and its map decorations (background objects at its spot) with it. A new array: caches keyed on pos
// (galacticnetwork.js) see the change.
function movePlanet(g, p, x, y) {
  const [ox, oy, z] = p.pos;
  if (x === ox && y === oy) return false;
  p.pos = [x, y, z];
  for (const d of g.planets) if (d.background && d.pos[0] === ox && d.pos[1] === oy) d.pos = [x, y, d.pos[2]];
  return true;
}

/** Straightens the rows whose planets are all on the map. Returns their planets, for spreadPlanets to leave alone. */
export function layRows(g, rows = PLANET_ROWS, room = PLANET_ROOM) {
  const out = new Set();
  for (const { names, pin } of rows) {
    const list = names.map(n => g.planets.find(p => key(p.name) === key(n)));
    if (list.some(p => !p)) continue;
    const a = list[0].pos,
      b = list.at(-1).pos,
      [x, y] = list[pin].pos,
      d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1,
      ux = (b[0] - a[0]) / d,
      uy = (b[1] - a[1]) / d;
    list.forEach((p, i) => {
      movePlanet(g, p, x + ux * room * (i - pin), y + uy * room * (i - pin));
      out.add(p);
    });
  }
  return out;
}

/**
 * Moves planets that sit almost on top of each other apart, each half the way, until all have `room`. Small steps, in
 * planet order, so every machine gets the same map; planets with room already stay unless a neighbour needs theirs,
 * and those in `fixed` always do. Returns the planets moved.
 */
export function spreadPlanets(g, { fixed = new Set(), room = PLANET_ROOM, rounds = 200 } = {}) {
  const list = g.planets.filter(p => !p.background && !p.warPlaceholder),
    at = new Map(list.map(p => [p, [p.pos[0], p.pos[1]]]));
  for (let n = 0; n < rounds; n++) {
    let close = false;
    for (let i = 0; i < list.length; i++)
      for (let j = i + 1; j < list.length; j++) {
        const a = at.get(list[i]),
          b = at.get(list[j]),
          dx = b[0] - a[0],
          dy = b[1] - a[1],
          d = Math.hypot(dx, dy);
        const ka = fixed.has(list[i]) ? 0 : 1,
          kb = fixed.has(list[j]) ? 0 : 1;
        if (d >= room - 0.01 || !(ka + kb)) continue;
        close = true;
        const push = (room - d) / (ka + kb),
          x = d > 0.001 ? dx / d : 1,
          y = d > 0.001 ? dy / d : 0;
        a[0] -= x * push * ka;
        a[1] -= y * push * ka;
        b[0] += x * push * kb;
        b[1] += y * push * kb;
      }
    if (!close) break;
  }
  const moved = [];
  for (const p of list) if (movePlanet(g, p, ...at.get(p))) moved.push(p);
  return moved;
}

/** Applies the overlay to a war galaxy; returns what it changed. */
export function applyWarCorridors(g) {
  const at = new Map(g.planets.map((p, i) => [key(p.name), i]));
  const out = { moved: 0, added: 0, missing: [] };
  // all or nothing: on another map (where some of these names are missing) nothing changes
  out.missing = [...Object.keys(WAR_PLANET_MOVES), ...WAR_ROUTES_ADDED.flat()].filter(n => !at.has(key(n)));
  if (out.missing.length) return out;
  // positions aren't saved, so a restored galaxy starts from the campaign's; this one has been laid out already
  for (const [name, [x, y]] of g.warSpread ? [] : Object.entries(WAR_PLANET_MOVES)) {
    const p = g.planets[at.get(key(name))];
    if (movePlanet(g, p, x, y)) out.moved++;
  }
  out.spread = g.warSpread ? 0 : spreadPlanets(g, { fixed: layRows(g) }).length;
  g.warSpread = true;
  const has = (a, b) => g.routes.some(r => (r.a === a && r.b === b) || (r.a === b && r.b === a));
  for (const [an, bn] of WAR_ROUTES_ADDED) {
    const a = at.get(key(an)),
      b = at.get(key(bn));
    if (has(a, b)) continue;
    // a new lane looks and pays like a lane already at one of its ends
    const like = g.routes.find(r => r.a === a || r.b === a || r.a === b || r.b === b) || g.routes[0];
    if (!like) continue;
    g.routes.push({ type: like.type, a, b, warAdded: true });
    out.added++;
  }
  if (out.moved || out.spread || out.added) rebuildLinks(g);
  return out;
}

// The same links startingGalaxy builds (galaxy.js): every lane, plus any pair within the free-flight reach.
function rebuildLinks(g) {
  const reach = db.constants.num('MaximumFleetMovementDistance', 100),
    P = g.planets,
    links = P.map(() => []),
    dist = (a, b) => Math.hypot(a.pos[0] - b.pos[0], a.pos[1] - b.pos[1], a.pos[2] - b.pos[2]),
    lane = new Map();
  for (const r of g.routes) lane.set(Math.min(r.a, r.b) + ':' + Math.max(r.a, r.b), r);
  for (let i = 0; i < P.length; i++)
    for (let j = i + 1; j < P.length; j++) {
      if (P[i].background || P[j].background) continue;
      const route = lane.get(i + ':' + j) || null,
        d = dist(P[i], P[j]);
      if (!route && d > reach) continue;
      const cost = route ? d / (route.type.num('HS_Speed_Factor', 1) || 1) : d;
      links[i].push({ to: j, route, cost });
      links[j].push({ to: i, route, cost });
    }
  g.links = links;
}
