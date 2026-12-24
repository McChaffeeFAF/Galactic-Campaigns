// Galactic War fork (GPL-3.0-or-later): the map layout overlay (war/corridors.js).
import assert from 'node:assert/strict';
import { db } from '../public/js/gamedata.js';
import {
  applyWarCorridors,
  layRows,
  spreadPlanets,
  PLANET_ROOM,
  WAR_PLANET_MOVES,
  WAR_ROUTES_ADDED
} from '../public/js/game/war/corridors.js';

db.constants = { num: (key, fallback) => fallback };

// every name the overlay uses, at stand-in spots; Malachor carries its logo, and another background object sits elsewhere
const names = [...new Set([...Object.keys(WAR_PLANET_MOVES), ...WAR_ROUTES_ADDED.flat()])];
const planets = names.map((name, index) => ({ index, name, pos: [-index * 100, -index * 100, 10] }));
const mal = planets.find(p => p.name === 'MalachorV_GC');
mal.pos = [385, 386, 10];
planets.push({ index: planets.length, name: 'Icon_KOTOR_Malachor_GC', background: true, pos: [385, 386, 15] });
planets.push({ index: planets.length, name: 'Other_Logo', background: true, pos: [385, 387, 15] });
planets.push({ index: planets.length, name: 'Near_Planet', pos: [385, 500, 10] }); // a planet, not a decoration
const g = { planets, routes: [{ type: { num: (k, f) => f }, a: 0, b: 1 }] };

const out = applyWarCorridors(g);
assert.deepEqual(out.missing, []);
assert.deepEqual(mal.pos, [...WAR_PLANET_MOVES.MalachorV_GC, 10]);
const logo = planets.find(p => p.name === 'Icon_KOTOR_Malachor_GC');
assert.deepEqual(logo.pos, [...WAR_PLANET_MOVES.MalachorV_GC, 15], 'the logo moves with Malachor, keeping its height');
assert.deepEqual(planets.find(p => p.name === 'Other_Logo').pos, [385, 387, 15], 'a decoration elsewhere stays');
assert.deepEqual(planets.find(p => p.name === 'Near_Planet').pos, [385, 500, 10], 'a planet with room stays');
assert.equal(out.added, WAR_ROUTES_ADDED.length);

// applying again (a restored save) changes nothing
const again = applyWarCorridors(g);
assert.equal(again.moved, 0);
assert.equal(again.added, 0);
assert.deepEqual(logo.pos, [...WAR_PLANET_MOVES.MalachorV_GC, 15]);
// planets almost on top of each other move apart, their decorations with them; the rest stay
{
  const at = [
    [0, 0],
    [8, 0],
    [16, 0],
    [16, 0],
    [100, 0]
  ];
  const list = () => [
    ...at.map((p, index) => ({ index, name: 'P' + index, pos: [...p, 5] })),
    { index: 5, name: 'Logo', background: true, pos: [8, 0, 9] }
  ];
  const a = { planets: list() },
    b = { planets: list() };
  assert.equal(spreadPlanets(a).length, 4);
  for (let i = 0; i < 5; i++)
    for (let j = i + 1; j < 5; j++) {
      const [p, q] = [a.planets[i].pos, a.planets[j].pos];
      assert.ok(Math.hypot(p[0] - q[0], p[1] - q[1]) > PLANET_ROOM - 0.1, `${i} and ${j}`);
    }
  assert.deepEqual(a.planets[4].pos, [100, 0, 5]);
  assert.deepEqual(a.planets[5].pos, [a.planets[1].pos[0], a.planets[1].pos[1], 9]);
  spreadPlanets(b);
  assert.deepEqual(a, b, 'the same map everywhere');
  assert.equal(spreadPlanets(a).length, 0, 'and it settles');
}
// a row is laid out straight and even from its pinned planet, and the planets around it give way
{
  const at = { A: [0, 0], B: [9, 2], C: [30, 0], D: [22, 1] };
  const h = { planets: Object.entries(at).map(([name, p], index) => ({ index, name, pos: [...p, 5] })) };
  const fixed = layRows(h, [
    { names: ['A', 'B', 'C'], pin: 0 },
    { names: ['A', 'Nowhere'], pin: 0 }
  ]);
  assert.equal(fixed.size, 3, 'a row with a planet missing is left as it is');
  spreadPlanets(h, { fixed });
  assert.deepEqual(
    h.planets.slice(0, 3).map(p => p.pos),
    [
      [0, 0, 5],
      [20, 0, 5],
      [40, 0, 5]
    ]
  );
  const d = h.planets[3].pos;
  assert.ok(h.planets.slice(0, 3).every(p => Math.hypot(p.pos[0] - d[0], p.pos[1] - d[1]) > PLANET_ROOM - 0.1));
}
console.log('test-war-corridors: ok');
