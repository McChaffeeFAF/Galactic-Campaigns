// The war's ratings for battles worked out and not fought (public/js/game/war/autopower.js, decision 276). Made-up data.
import assert from 'node:assert/strict';
import { applyCraftPower, CRAFT_POWER, fillContrast, STATION_POWER, warRating, withReserves } from '../public/js/game/war/autopower.js';

const types = new Map();
const make = (name, props = {}, { tag = 'SpaceUnit', cats = [], parent = null } = {}) => {
  const low = new Map(Object.entries(props).map(([k, v]) => [k.toLowerCase(), [String(v)]]));
  const t = {
    name,
    tag,
    parent,
    props: low,
    str: k => low.get(k.toLowerCase())?.[0] ?? parent?.str(k) ?? '',
    num: (k, d) => (t.str(k) === '' ? d : +t.str(k)),
    bool: k => /yes|true/i.test(t.str(k)),
    list: k =>
      t
        .str(k)
        .split(/[\s,|]+/)
        .filter(Boolean),
    categories: () => new Set(cats)
  };
  types.set(name.toUpperCase(), t);
  return t;
};
const db = { types, type: n => types.get(String(n || '').toUpperCase()) || null };

const wing = make('Wing', { AI_Combat_Power: 10 }, { cats: ['FIGHTER'] }),
  ace = make('Ace', { Is_Named_Hero: 'Yes' }, { cats: ['FIGHTER'], parent: wing }),
  rich = make('Rich', { AI_Combat_Power: 50 }, { cats: ['BOMBER'] }),
  corvette = make('Corvette', { AI_Combat_Power: 700 }, { cats: ['CORVETTE'] });
make('Wings', { Squadron_Units: 'Wing, Wing, Wing', Build_Cost_Credits: 500 }, { tag: 'Squadron' });
make('Aces', { Squadron_Units: 'Ace', Build_Cost_Credits: 0 }, { tag: 'Squadron' });
make('Riches', { Squadron_Units: 'Rich, Rich', Build_Cost_Credits: 200 }, { tag: 'Squadron' });
const pair = make('Pair', { Squadron_Units: 'Corvette, Corvette', Build_Cost_Credits: 1500 }, { tag: 'Squadron' });
const base = make('Base', { AI_Combat_Power: 3000, Base_Level: 3, Affiliation: 'Empire' }, { tag: 'StarBase' }),
  small = make('Small', { AI_Combat_Power: 3000, Base_Level: 3, Affiliation: 'CSA' }, { tag: 'StarBase' });
const ship = make('Ship', { Reserve_Spawned_Units_Tech_1: 'Wings, 6, Riches, -1' });

const start = [
  { type: db.type('Wings'), count: 1 },
  { type: db.type('Riches'), count: 2 }
];
assert.equal(withReserves(ship, 3, start, db), start, 'outside a war nothing changes');
applyCraftPower(db);
assert.equal(warRating(wing), 10 * CRAFT_POWER);
assert.equal(wing.num('AI_Combat_Power', 0), 10, 'the data keep their own');
assert.equal(warRating(ace), undefined, 'a hero keeps its rating though it inherits from a raised craft');
assert.equal(warRating(rich), 60, 'never past 60% of the price');
assert.equal(warRating(corvette), undefined, 'corvettes are ships');
assert.equal(warRating(base), STATION_POWER.main[3]);
assert.equal(warRating(small), STATION_POWER.other[3]);
assert.equal(applyCraftPower(db), 0, 'once');
assert.equal(warRating(wing), 10 * CRAFT_POWER);
assert.ok(pair);

const held = withReserves(ship, 3, start, db);
assert.deepEqual(
  held.map(s => [s.type.name, s.count]),
  [
    ['Wings', 4],
    ['Riches', 4]
  ],
  'half of the reserve; without end, as many again as start'
);
assert.equal(start[0].count, 1, 'the cached list is not touched');
assert.equal(withReserves(ship, 0, start, db)[0].count, 1, 'none at this tech');

const row = { types: new Map(), kinds: new Map([['Capital', 2]]) },
  ground = { types: new Map(), kinds: new Map([['Air', 1]]) };
const table = new Map([
  ['Corvette', row],
  ['Frigate', { types: new Map(), kinds: new Map([['SpaceStructure', 0.5]]) }],
  ['Infantry', ground]
]);
const full = fillContrast(table);
assert.deepEqual([...full.keys()], ['Corvette', 'Frigate', 'Infantry', 'ESCORTCORVETTE', 'CARRIER']);
assert.equal(full.get('ESCORTCORVETTE').kinds.get('SpaceStructure'), 1, 'stations fire on ships');
assert.equal(full.get('Frigate').kinds.get('SpaceStructure'), 0.5, 'a weight the table has stays');
assert.equal(full.get('Infantry'), ground);
assert.equal(row.kinds.size, 1, 'the table given is not changed');
assert.deepEqual([...fillContrast(new Map()).keys()], [], 'no table, no rows');
console.log('ok: craft, reserves, stations and the counter table for battles worked out in the war');
