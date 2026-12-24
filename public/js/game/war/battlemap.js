// Galactic War fork (GPL-3.0-or-later): bigger space battle maps in war battles (DESIGN.md §6, decision 123).
//
// A war battle's tactical space map gets 4 times its area: twice as wide and twice as deep. The map is spread out at
// load (main.js and the battle thread, spacebattleworker.js, call warBattleMap right after loadMap), so everything
// the engine builds from it follows: the playable bounds (camera limits, radar, the out-of-bounds edge, fog and the
// grids sized from World.min/max), and every placed object (asteroids, props, nebulae, hazards, start, spawn and
// reinforcement markers), which keeps its own size and moves out from the map's centre, so the layout keeps its
// shape. Distant planets and moons stay put. The engine's ground plane is x, y with z up (ted.js lights, World.min/max), so x and y scale and height stays.
// Ships, weapon ranges and speeds are not touched.
//
// No imports: the battle thread loads this module too.

/** How much a war battle map grows along each ground axis (x and y). */
export const WAR_MAP_SCALE = 2;

/**
 * Whether a tactical battle comes from a war galaxy: the local war sandbox's galaxy snapshot carries `warSandbox`
 * (galaxy.js), and a battle set up elsewhere for the war (the war server's, once it hosts tactical battles) can say so
 * with `setup.warBattle`. Upstream's skirmish, campaigns and instant battles carry neither.
 */
export const isWarBattle = setup => !!(setup && (setup.warBattle || setup.campaign?.galaxy?.warSandbox));

// Planets and moons stand this far out, or further: well past the spread field's own edge (about 16,000). They stay where the map
// has them: twice as far, most would be past what the camera draws (90,000).
const SKY = 40000;
const inTheSky = o => Math.hypot(o.pos[0], o.pos[1]) >= SKY;

const scale2 = (v, k) => (Array.isArray(v) ? [v[0] * k, v[1] * k, ...v.slice(2)] : v);

/**
 * A copy of a space map spread out `k` times along x and y about the origin, the centre of the game's space maps.
 * The parsed map is not changed (a cached or shared map stays as loaded). A map scaled already, or a land map
 * (terrain), comes back as it is.
 */
export function scaleBattleMap(map, k = WAR_MAP_SCALE) {
  if (!map || map.terrain || map.warScale || !(k > 0) || k === 1) return map;
  return {
    ...map,
    min: scale2(map.min, k),
    max: scale2(map.max, k),
    playMin: scale2(map.playMin, k),
    playMax: scale2(map.playMax, k),
    objects: (map.objects || []).map(o => (o.pos && !inTheSky(o) ? { ...o, pos: scale2(o.pos, k) } : o)),
    warScale: k
  };
}

/** The map a battle plays on: spread out for a war battle, otherwise the map as loaded. */
export const warBattleMap = (map, setup) => (isWarBattle(setup) ? scaleBattleMap(map) : map);
