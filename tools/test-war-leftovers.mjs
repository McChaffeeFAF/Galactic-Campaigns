// Galactic War fork (GPL-3.0-or-later): a battle ends once nothing but yards and outposts is left (war/battleai.js leftover, DESIGN.md §6
// decision 370). A computer fleet comes to a world whose ships and station are gone and whose naval outpost, cannon relay and yard still
// stand: it destroys them and the battle is over. Skipped without SWR_TEST_MOD.
//
//   SWR_TEST_MOD=<Remake> node tools/test-war-leftovers.mjs
import assert from 'node:assert/strict';

const mod = process.env.SWR_TEST_MOD;
if (!mod) {
  console.log('PASS: war leftovers (skipped: no SWR_TEST_MOD)');
  process.exit(0);
}
const { loadEngine, gamePath } = await import('../war/headless.mjs');
const { stageWarBattle, hostBattle } = await import('../war/battlehost.mjs');
const { spaceVictoryRelevant } = await import('../public/js/game/sim.js');
const { db, GalacticGame, startingGalaxy, data } = await loadEngine(gamePath(), mod);
const campaign = [...data.campaigns.values()].find(c => c.list('Locations').length > 20 && !/sandbox/i.test(c.name)),
  galaxy = startingGalaxy(data, campaign);
galaxy.warSandbox = {};
galaxy.warNoGround = true;
for (const p of galaxy.players) if (p.faction === 'Empire') p.ai = 'SandboxHuman';
const game = Object.setPrototypeOf(
  {
    galaxy,
    me: 'Empire',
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

const planet = galaxy.planets.find(p => !p.background && p.type.str('Space_Tactical_Map').trim());
await stageWarBattle({
  game,
  db,
  planet,
  me: 'Empire',
  foe: 'RebelAlliance',
  mine: [db.type('EU_Arquitens')],
  enemies: Array(5).fill(db.type('Nebula_Star_Destroyer_RA'))
});
const HOLD = ['GC_Naval_Outpost_E', 'GC_Cannon_Command_E', 'GC_Shipyard2_E'];
planet.orbitalStructures = HOLD.map((n, i) => ({ type: db.type(n), owner: 'Empire', nid: 900001 + i }));
const setup = JSON.parse(JSON.stringify(game.battleSetup()));
const host = await hostBattle(setup, { seed: 3, port: 0, log() {}, realtime: false }),
  w = host.world,
  standing = () => w.units.filter(u => !u.dead && !u.isMobile && !u.isStation && u.player?.id >= 0 && spaceVictoryRelevant(u.type));
w.fog = false;
host.step(1);
const first = standing().length;
assert.ok(first >= 2, `structures that hold the side up: ${first}`);
let s = 0;
for (; s < 15 * 60 * 30 && !host.game.over; s++) host.step(1);
assert.ok(host.game.over, `over after ${Math.round(s / 30)} s, still standing: ${standing().map(u => u.type.name)}`);
assert.equal(standing().length, 0);
console.log(`PASS: war leftovers: ${first} structures destroyed and the battle over after ${Math.round(s / 30)} s`);
process.exit(0);
