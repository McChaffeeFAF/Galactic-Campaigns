// Galactic War fork (GPL-3.0-or-later): a new war's Independent garrisons (war/independents.js, decision 176), the
// Assertor's guns (war/typeoverlay.js, decision 178), the era announcement (war/eras.js, decision 177), and fleets
// that stay in a pending battle (decision 174) and fly their whole route (decision 175). Runs on Remake.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { announceEra, ERAS } from '../public/js/game/war/eras.js';
import { pullIn } from '../public/js/game/fleets.js';

// eras
{
  assert.equal(ERAS.length, 6);
  const said = [],
    waits = [];
  const game = {
    showScreenText: r => said.push(r.text),
    movies: {
      canvas: { dataset: {} },
      stops: 0,
      play(n) {
        this.canvas.dataset.movie = n;
      },
      stop() {
        this.stops++;
      }
    }
  };
  announceEra(game, 'Empire', 2, (f, ms) => waits.push([f, ms]));
  assert.match(said[0], /Rise of the Empire/);
  assert.equal(game.movies.canvas.dataset.movie, 'EMPEROR_LOOP');
  waits[0][0]();
  assert.equal(game.movies.stops, 1, 'the loop is stopped');
  announceEra(game, 'Empire', 3, f => waits.push([f]));
  game.movies.canvas.dataset.movie = 'LIGHT_LOOP';
  waits[1][0]();
  assert.equal(game.movies.stops, 1, 'another movie is left alone');
  announceEra(game, 'Hapes_Consortium', 2, f => waits.push([f]));
  assert.equal(waits.length, 2, 'no leader, subtitle only');
}

// fleets on the way stay on the way in a war, and are still pulled in elsewhere
for (const war of [true, false]) {
  const o = { owner: 'A', dest: 2, leg: { a: 0, b: 1 }, path: [2] };
  const g = { warNoGround: war || undefined, planets: [{}, {}, { owner: 'B' }], fleets: [o] };
  assert.equal(pullIn(g, 2, { owner: 'A' }).length, war ? 0 : 1);
  assert.equal(!!o.leg, war);
}

const game = process.env.SWR_GAME || new URL('../../Star Wars Empire at War', import.meta.url);
const mod = process.env.SWR_REMAKE || 'C:/Program Files (x86)/Steam/steamapps/workshop/content/32470/3372762649';
if (!existsSync(mod) || !existsSync(game)) console.log('skipped the Remake part: it needs', mod, 'and the game');
else {
  const { bootWar } = await import('../war/headless.mjs');
  const { applyWarWeapons } = await import('../public/js/game/war/typeoverlay.js');
  const run = await bootWar({ mod, seed: 1 });
  const { db } = await import('../public/js/gamedata.js');
  const g = run.galaxy,
    K = s => String(s || '').toUpperCase();
  for (let i = 0; i < 600 && !g.warGarrisons; i++) {
    run.step(0.1);
    if (i % 20 === 0) await new Promise(r => setImmediate(r));
  }
  assert.ok(g.warGarrisons >= 30, `${g.warGarrisons} garrisons placed`);
  const players = new Set(g.players.map(p => K(p.faction))),
    bare = [],
    sizes = [];
  for (const p of g.planets) {
    if (p.warPlaceholder || p.destroyed || p.background || p.restricted || !g.links[p.index]?.length || players.has(K(p.owner))) continue;
    assert.equal(p.owner, 'Independents', `${p.name} joined the Independents`);
    const pop = g.fleets
      .filter(f => f.planet === p.index && !f.leg && f.owner === p.owner)
      .flatMap(f => f.units)
      .reduce((a, u) => a + u.type.num('Population_Value', 0), 0);
    sizes.push(pop);
    if (pop < 20) bare.push(p.name + ' ' + pop);
  }
  assert.deepEqual(bare, [], 'every independent world is held');
  assert.ok(Math.max(...sizes) <= 60);
  console.log(`${sizes.length} independent worlds, ${Math.min(...sizes)} to ${Math.max(...sizes)} population`);

  // a held zone keeps its fleets
  const ai = run.game.ai,
    side = ai.sides.get('EMPIRE');
  let at, fleet;
  const parked = f => {
    const spots = [...ai.locate(f, at).keys()];
    return spots.length === 1 && spots[0] >= 0;
  };
  for (let i = 0; i < 1200 && !fleet; i++) {
    run.step(0.1);
    if (i % 20 === 0) await new Promise(r => setImmediate(r)); // let the engine's loads finish
    at = ai.index(side);
    fleet = [...side.fleets.values()].find(parked);
  }
  assert.ok(fleet, 'the Empire has a parked fleet');
  const from = [...ai.locate(fleet, at).keys()][0],
    to = g.links[from].map(l => (typeof l === 'number' ? l : (l.to ?? l.planet ?? l.b)))[0];
  const zones = run.game.warZones;
  run.game.warZones = { at: p => (p === from ? {} : null) };
  assert.equal(ai.moveFleet(side, fleet, to, at), 0, 'committed to the battle');
  run.game.warZones = null;
  assert.equal(ai.moveFleet(side, fleet, to, at), 1, 'free once it is over');
  run.game.warZones = zones;

  // the eras (decisions 180, 181): every planet a goal names is on the map
  const { ERA_GOALS } = await import('../public/js/game/war/ai/goals.js');
  const names = new Set(g.planets.map(p => p.name));
  for (const list of Object.values(ERA_GOALS))
    for (const v of ['hoth', 'yavin']) for (const x of list(v)) for (const n of x.planets || []) assert.ok(names.has(n), `${x.id}: ${n}`);
  // the Venator and the Valiant: any heavy yard in their eras, the old Republic worlds always
  {
    const { aiProductionBlock, setTechLevel } = await import('../public/js/game/galacticproduction.js');
    const { placeStartingForce } = await import('../public/js/game/galaxy.js');
    const { Commander } = await import('../public/js/game/war/commander.js');
    const spots = ['Kuat_GC', 'Rendili_GC'].map(n => g.planets.find(p => p.name === n));
    const base =
      db.type('Empire_Star_Base_3') ||
      [...db.types.values()].find(t => t.num('Base_Level', 0) === 3 && t.list('Affiliation').some(a => K(a) === 'EMPIRE'));
    g.warSandbox ||= {};
    for (const p of spots) {
      p.owner = 'Empire';
      placeStartingForce(p, 'Empire', base, g.fleets);
      if (!p.orbitalStructures.some(u => /^GC_Shipyard2_E$/i.test(u.type.name)))
        placeStartingForce(p, 'Empire', db.type('GC_Shipyard2_E'), g.fleets);
    }
    const builds = (p, n) => !aiProductionBlock(g, p.index, 'Empire', db.type(n), Infinity),
      stand = { g, faction: 'Empire', player: () => g.players.find(p => K(p.faction) === 'EMPIRE') },
      offered = (n, o) => Commander.prototype.flagshipOptions.call(stand, o).some(t => t.name === n);
    const V = 'Venator_Star_Destroyer_E',
      W = 'Valiant_Star_Destroyer_E';
    const at = {};
    for (const era of [1, 2, 3]) {
      g.warEra = era;
      setTechLevel(g, 'Empire', era);
      at[era] = [V, W].map(n => [builds(spots[0], n), builds(spots[1], n), offered(n), offered(n, { past: true })].map(Number).join(''));
    }
    // each: built at Kuat, built at Rendili, in the flagship list, in the swap list
    assert.deepEqual(at, { 1: ['1111', '0000'], 2: ['1111', '1111'], 3: ['0101', '0101'] });
  }

  // the Assertor: +20% range, +10% rate; the Viscount: a third of the fire (decisions 368 and 378); once only, and nobody else's guns
  const A = db.type('Assertor_Super_Star_Destroyer'),
    gun = n => ['Fire_Range_Distance', 'Fire_Min_Recharge_Seconds', 'Fire_Pulse_Delay_Seconds'].map(k => db.hardpoint(n).num(k, 0));
  const gunsOf = t => [...new Set(t.list('HardPoints'))].filter(n => db.hardpoint(n)?.str('Fire_Projectile_Type'));
  const mine = gunsOf(A),
    hers = gunsOf(db.type('Viscount_Star_Defender_RA')),
    slow = hers.map(gun),
    own = new Set([...mine, ...hers].map(K)),
    others = [...db.hardpoints.keys()].filter(n => !own.has(K(n))),
    before = mine.map(gun),
    rest = JSON.stringify(others.map(gun)),
    reach = A.num('Targeting_Max_Attack_Distance');
  assert.equal(applyWarWeapons(db), mine.length + hers.length);
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6 * Math.max(1, b), `${a} ${b}`);
  mine.forEach((n, i) => gun(n).forEach((v, k) => near(v, before[i][k] * (k ? 1 / 1.1 : 1.2))));
  near(A.num('Targeting_Max_Attack_Distance'), reach * 1.2);
  assert.ok(hers.length > 90);
  hers.forEach((n, i) => gun(n).forEach((v, k) => near(v, slow[i][k] * (k ? 3 : 1))));
  assert.deepEqual(gunsOf(db.type('War_Mon_Mothma_Viscount')), hers, 'every version of her has the same guns');
  assert.equal(JSON.stringify(others.map(gun)), rest, 'no other gun changed');
  assert.equal(applyWarWeapons(db), 0);
  near(gun(mine[0])[0], before[0][0] * 1.2);
}
console.log('ok');
process.exit(0);
