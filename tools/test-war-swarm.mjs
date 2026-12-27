// Galactic War fork (GPL-3.0-or-later): the Vong's battle cap grows with the commanders against them (war/battlecontrol.js swarmCap,
// DESIGN.md §6 decision 364). Skipped without SWR_TEST_MOD.
//
//   SWR_TEST_MOD=<Remake> node tools/test-war-swarm.mjs [--load]
import assert from 'node:assert/strict';

const mod = process.env.SWR_TEST_MOD;
if (!mod) {
  console.log('PASS: war swarm (skipped: no SWR_TEST_MOD)');
  process.exit(0);
}
const { loadEngine, gamePath } = await import('../war/headless.mjs');
const { stageWarBattle, hostBattle } = await import('../war/battlehost.mjs');
const { SWARM, swarmCap } = await import('../public/js/game/war/battlecontrol.js');
const { VONG_SHIPS } = await import('../public/js/game/war/vongdata.js');
const { db, GalacticGame, startingGalaxy, data } = await loadEngine(gamePath(), mod);
const campaign = [...data.campaigns.values()].find(c => c.list('Locations').length > 20 && !/sandbox/i.test(c.name)),
  galaxy = startingGalaxy(data, campaign);
galaxy.warSandbox = {};
galaxy.warNoGround = true;
for (const p of galaxy.players) if (p.faction === 'RebelAlliance') p.ai = 'SandboxHuman';
const game = Object.setPrototypeOf(
  {
    galaxy,
    me: 'RebelAlliance',
    setup: { difficulty: 'medium' },
    data,
    story: null,
    victory: { superweaponBattle() {}, tacticalDeaths() {} },
    battles: { retreat() {} },
    autoResolveFor: () => ({ allowed: true }),
    battleStoryPlots: () => [],
    galacticPerceptions: () => ({}),
    viewSnap: () => ({}),
    view: { x: 0, y: 0 },
    cam: { pull: 0 }
  },
  GalacticGame.prototype
);

// ---- the rule, on a world of its own
{
  const teams = [{}, {}],
    vong = { id: 0, factionName: 'Vong', team: teams[0] },
    man = (id, more) => ({ id, human: true, factionName: 'Empire', team: teams[1], ...more }),
    world = n => ({ teams, players: [vong, ...Array.from({ length: n }, (_, i) => man(i + 1))] });
  assert.deepEqual(
    [0, 1, 2, 3, 9].map(n => swarmCap(world(n), vong, 200)),
    [200, 350, 500, 650, 650]
  );
  assert.equal(swarmCap(world(3), { ...vong, factionName: 'Empire' }, 200), 200, 'only theirs');
  const w = world(3);
  w.warControls = [{ team: 1, faction: 'Empire', seats: { a: 1, b: 2 }, spare: [3] }];
  assert.equal(swarmCap(w, vong, 200), 500, 'a spare seat is nobody yet');
  w.players[2].warLeft = true;
  assert.equal(swarmCap(w, vong, 200), 350, 'one has left');
}

// ---- in a battle: one player against more Vong than the usual cap holds
const LOAD = process.argv.includes('--load'); // (650 of theirs against 650: what the most costs the host)
if (LOAD) SWARM.per = 450;
const planet = galaxy.planets.find(p => !p.background && p.type.str('Space_Tactical_Map').trim()),
  hulls = VONG_SHIPS.map(s => db.type(s.type)).filter(t => t?.num('Population_Value', 0) > 0),
  fill = (list, pop) => {
    const out = [];
    for (let i = 0, n = 0; n < pop; i++) n += (out.push(list[i % list.length]), out.at(-1).num('Population_Value', 1));
    return out;
  };
await stageWarBattle({
  game,
  db,
  planet,
  me: 'RebelAlliance',
  foe: 'Vong',
  mine: LOAD
    ? fill(
        ['Nebula_Star_Destroyer_RA', 'Nebulon_B_Frigate_RA'].map(n => db.type(n)),
        200
      )
    : [db.type('Nebula_Star_Destroyer_RA')],
  enemies: fill(hulls, LOAD ? 900 : 450)
});
const host = await hostBattle(JSON.parse(JSON.stringify(game.battleSetup())), { seed: 3, port: 0, log() {}, realtime: false }),
  w = host.world,
  vong = w.players.find(p => p.factionName === 'Vong');
host.step(1);
assert.equal(vong.popCap, LOAD ? 650 : 350);
assert.ok(vong.pop > 200 && vong.pop <= vong.popCap, `on the field: ${vong.pop}`);
assert.equal(w.players.find(p => p.human).popCap, 200, 'the player keeps their own');
if (LOAD) {
  const ms = [];
  for (let s = 0; s < 240 * 30 && !host.game.over; s++) {
    const t = performance.now();
    host.step(1);
    ms.push(performance.now() - t);
  }
  const tail = ms.slice(300).sort((a, b) => a - b);
  console.log(
    `     ${vong.pop} of ${vong.popCap}, ${w.units.filter(u => !u.dead).length} units left after ${Math.round(w.time)} s: ${(tail.reduce((a, b) => a + b, 0) / tail.length).toFixed(1)} ms a step, 99% ${tail[Math.floor(tail.length * 0.99)].toFixed(1)}, of 33.3`
  );
}
console.log(`PASS: war swarm: ${vong.pop} of ${vong.popCap} on the field`);
process.exit(0);
