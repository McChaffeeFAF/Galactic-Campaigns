// Galactic War fork (GPL-3.0-or-later): where a faction that comes to a running battle enters it (DESIGN.md §6 decision 359;
// public/js/game/war/entryareas.js lateEntryArea). Runs without the game's files.
//
//   node tools/test-war-latesides.mjs
import assert from 'node:assert/strict';
import { AREA, lateEntryArea } from '../public/js/game/war/entryareas.js';

const teams = [0, 1, 2].map(i => ({ i })),
  ship = (x, y, team = teams[0]) => ({ x, y, player: { id: 0, team } }),
  world = (areas, units = []) => ({ teams, units, warEntryAreas: areas, min: { x: -30000, y: -30000 }, max: { x: 30000, y: 30000 } }),
  area = (team, x, y, defender = false) => ({ faction: 'F' + team, team, defender, x, y, heading: 0, r: 3000 }),
  far = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

for (const home of [area(1, 0, 0, true), area(1, 20000, 0, true), area(1, 24000, 24000, true)])
  for (let i = 0; i < 12; i++) {
    const th = (i * Math.PI) / 6,
      foe = area(0, home.x + Math.cos(th) * AREA.close, home.y + Math.sin(th) * AREA.close);
    if (Math.abs(foe.x) > 27000 || Math.abs(foe.y) > 27000) continue;
    const w = world([foe, home]),
      a = lateEntryArea(w, teams[2], 'CSA');
    assert(far(a, home) > 9000 && far(a, foe) > 9000, 'far from both starts: ' + [far(a, home), far(a, foe)].map(Math.round));
    assert(Math.abs(a.x) <= 30000 && Math.abs(a.y) <= 30000, 'on the map');
    assert.equal(w.warEntryAreas.length, 3);
    // a fleet that has moved to that very spot: somewhere else
    const v = world([foe, home], [ship(a.x, a.y), ship(a.x + 500, a.y)]),
      b = lateEntryArea(v, teams[2], 'CSA');
    assert(Math.min(...v.units.map(u => far(u, b))) > 5000, 'not on top of a fleet: ' + Math.min(...v.units.map(u => far(u, b))));
  }
// up to six sides, each clear of all the others by more than guns reach
for (const [x, y] of [
  [0, 0],
  [24000, 0],
  [24000, 24000]
]) {
  const six = [0, 1, 2, 3, 4, 5].map(i => ({ i })),
    w = { ...world([area(0, x - 12000, y - 9000), area(1, x, y, true)]), teams: six };
  for (const t of six.slice(2)) {
    const a = lateEntryArea(w, t, 'F' + t.i),
      near = Math.min(...w.warEntryAreas.filter(b => b !== a).map(b => far(a, b)));
    assert(near > 6000, `side ${t.i + 1} is ${Math.round(near)} from the nearest start`);
  }
}
{
  const w = world([area(0, 15000, 0), area(1, 0, 0, true)]),
    a = lateEntryArea(w, teams[0], 'CIS');
  assert.deepEqual([a.x, a.y, a.team], [15000, 0, 0], 'beside its ally');
}
console.log('PASS: a late faction enters clear of the others');
