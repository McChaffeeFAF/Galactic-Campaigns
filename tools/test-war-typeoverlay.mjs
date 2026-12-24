// Galactic War fork (GPL-3.0-or-later): the war's unit values (war/typeoverlay.js) and the commander's
// superweapon ban (war/commander.js). Stand-in types first; then, when the game and Remake are
// installed, the real data through a headless war. Without them that part is skipped.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { ObjType } from '../public/js/gamedata.js';
import { applyWarTypes, WAR_TYPES } from '../public/js/game/war/typeoverlay.js';

// stand-ins shaped like Remake's chains (our own numbers)
{
  const types = new Map();
  const make = (name, parent, own = {}) => {
    const t = new ObjType('SpaceUnit', name);
    for (const [k, v] of Object.entries(own)) t.props.set(k.toLowerCase(), [String(v)]);
    t.parent = parent ? types.get(parent.toUpperCase()) : null;
    types.set(name.toUpperCase(), t);
    return t;
  };
  const tmpl = make('Assertor_Super_Star_Destroyer_Template', null, {
    Tech_Level: 5,
    Build_Cost_Credits: 1,
    Build_Time_Seconds: 1,
    Population_Value: 1
  });
  make('Assertor_Super_Star_Destroyer_wScript', 'Assertor_Super_Star_Destroyer_Template');
  const assertor = make('Assertor_Super_Star_Destroyer', 'Assertor_Super_Star_Destroyer_wScript');
  const ge = make('Assertor_Super_Star_Destroyer_GE', 'Assertor_Super_Star_Destroyer_wScript');
  const mp = make('Assertor_Super_Star_Destroyer_MP', 'Assertor_Super_Star_Destroyer', { Tech_Level: 99 });
  const ds = make('Death_Star', null, { Tech_Level: 99, Build_Cost_Credits: 2, Build_Time_Seconds: 2 });
  const ds2 = make('Death_Star_II', 'Death_Star', { Tech_Level: 5, Build_Cost_Credits: 3, Build_Time_Seconds: 3, Population_Value: 3 });
  const gun = make('Galaxy_Gun_E', null, { Tech_Level: 99, Build_Cost_Credits: 4 });
  const gunMp = make('Galaxy_Gun_E_MP', 'Galaxy_Gun_E');
  const other = make('Star_Destroyer', null, { Build_Cost_Credits: 5 });
  const db = { types };
  const n = (t, k) => t.num(k, NaN);

  // planted caches, as a sealed db would hold them
  for (const t of types.values()) for (const c of ['_raw', '_num', '_list', '_bool', '_levels', '_cat']) t[c] = 'stale';
  const done = applyWarTypes(db);
  assert.deepEqual(
    done.sort(),
    Object.keys(WAR_TYPES)
      .filter(k => types.has(k.toUpperCase()))
      .sort()
  );
  for (const t of types.values())
    for (const c of ['_raw', '_num', '_list', '_bool', '_levels', '_cat']) assert.equal(t[c], undefined, `${t.name} ${c} cleared`);

  const values = t => ['Tech_Level', 'Build_Cost_Credits', 'Build_Time_Seconds', 'Population_Value'].map(k => n(t, k));
  assert.deepEqual(values(assertor), [3, 100000, 300, 80], 'decision 111');
  assert.deepEqual(values(ge), [3, 100000, 300, 80], 'the GalacticEmpire copy too');
  assert.deepEqual(values(mp), [99, 100000, 300, 80], 'a child follows but keeps its own tech');
  assert.deepEqual(values(tmpl), [5, 1, 1, 1], 'the template is left alone');
  assert.deepEqual(values(ds).slice(0, 3), [4, 500000, 900], 'decisions 70, 113 and 227');
  assert.deepEqual(values(ds2), [5, 750000, 3, 3], 'the Death Star II keeps its own values');
  assert.deepEqual([n(gun, 'Tech_Level'), n(gun, 'Build_Cost_Credits')], [99, 1000000], 'decision 113, tech unchanged');
  assert.equal(n(gunMp, 'Build_Cost_Credits'), 1000000);
  assert.equal(n(other, 'Build_Cost_Credits'), 5);

  // idempotent: the same props again
  const snap = () => JSON.stringify([...types.values()].map(t => [t.name, [...t.props]]));
  const before = snap();
  applyWarTypes(db);
  assert.equal(snap(), before, 'a second run changes nothing');
  // a missing type is skipped
  assert.deepEqual(applyWarTypes({ types: new Map() }), []);
}

// the real data, when installed
const { bootWar, gamePath } = await import('../war/headless.mjs');
const mod = process.env.SWR_REMAKE || 'C:/Program Files (x86)/Steam/steamapps/workshop/content/32470/3372762649';
let installed = existsSync(mod);
try {
  gamePath();
} catch {
  installed = false;
}
if (!installed) {
  console.log('skipped the Remake part: no game install or no Remake at', mod);
} else {
  const { db } = await import('../public/js/gamedata.js');
  const { catalogue } = await import('../public/js/game/war/ai/spending.js');
  const { setTechLevel, aiProductionBlock } = await import('../public/js/game/galacticproduction.js');
  const { Commander } = await import('../public/js/game/war/commander.js');
  const { isSuperweapon } = await import('../public/js/game/war/ai/megaships.js');
  const { prepareWarGalaxy } = await import('../public/js/game/war/warsetup.js');
  const war = await bootWar({ mod });
  const g = war.galaxy;
  const t = name => db.type(name);
  const vals = (name, keys) => keys.map(k => t(name).num(k, NaN));
  const ALL = ['Tech_Level', 'Build_Cost_Credits', 'Build_Time_Seconds', 'Population_Value'];
  assert.deepEqual(vals('Assertor_Super_Star_Destroyer', ALL), [3, 100000, 300, 80]);
  assert.deepEqual(vals('Assertor_Super_Star_Destroyer_GE', ALL), [3, 100000, 300, 80]);
  assert.equal(t('Assertor_Super_Star_Destroyer_MP').num('Tech_Level'), 99, 'the multiplayer copy stays out');
  assert.deepEqual(vals('Death_Star', ALL.slice(0, 3)), [4, 500000, 900]);
  assert.equal(t('Death_Star_II').num('Build_Cost_Credits'), 750000, 'decision 227');
  assert.deepEqual(vals('Galaxy_Gun_E', ALL.slice(0, 2)), [99, 1000000]);
  // the AI's catalogue was filled after the overlay
  assert.equal(catalogue('Empire').find(c => c.type === t('Assertor_Super_Star_Destroyer'))?.pop, 80, 'catalogue sees 80 population');
  // idempotent on a restore-style second run
  const before = JSON.stringify(vals('Assertor_Super_Star_Destroyer', ALL));
  prepareWarGalaxy(g, { restore: true });
  assert.equal(JSON.stringify(vals('Assertor_Super_Star_Destroyer', ALL)), before);

  // the commander: never a superweapon, though the AI could build one there
  const kuat = g.planets.find(p => /^kuat_gc$/i.test(p.name));
  const empire = g.players.find(p => /^empire$/i.test(p.faction));
  setTechLevel(g, empire.faction, 5);
  kuat.owner = empire.faction;
  // the commander needs a yard there; which starting structures Remake's story places varies with the war's start
  if (!kuat.orbitalStructures.some(u => /^GC_Shipyard/i.test(u.type?.name || '') && u.owner === empire.faction)) {
    const { placeStartingForce } = await import('../public/js/game/galaxy.js');
    placeStartingForce(kuat, empire.faction, t('GC_Shipyard1_E'), g.fleets);
  }
  const buildable = catalogue(empire.faction)
    .map(c => c.type)
    .filter(x => !aiProductionBlock(g, kuat.index, empire.faction, x));
  const stand = { g, faction: empire.faction, yard: () => kuat, ordersAt: () => true };
  const offered = Commander.prototype.options.call(stand, kuat, 'space');
  if (buildable.some(isSuperweapon))
    console.log(
      'superweapons the AI could build at Kuat:',
      buildable
        .filter(isSuperweapon)
        .map(x => x.name)
        .join(' ')
    );
  else console.log('note: no superweapon is buildable at Kuat at tech 5 in this galaxy');
  assert.ok(offered.length > 0, 'the commander is offered ships');
  assert.ok(!offered.some(isSuperweapon), 'and never a superweapon');
  for (const name of ['Death_Star_II', 'Eclipse_Star_Dreadnought', 'Galaxy_Gun_E', 'Death_Star'])
    if (t(name))
      assert.equal(
        Commander.prototype.block.call({ ...stand, population: () => 0, state: { credits: 1e9 } }, kuat, t(name)),
        'TEXT_PRODUCTION_UNAVAILABLE'
      );
}
console.log('war type overlay ok');
process.exit(0);
