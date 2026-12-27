// Galactic War fork (GPL-3.0-or-later): interdictors against dreadnoughts (war/interdiction.js, DESIGN.md §6 decision 363). A computer
// fleet with an interdictor meets a dreadnought: the well goes on, holds the dreadnought's side, the interdictor stays behind its
// group and the capital ships go for the dreadnought. Without a dreadnought the well stays off. Skipped without SWR_TEST_MOD.
//
//   SWR_TEST_MOD=<Remake> node tools/test-war-interdiction.mjs
import assert from 'node:assert/strict';

const mod = process.env.SWR_TEST_MOD;
if (!mod) {
  console.log('PASS: war interdiction (skipped: no SWR_TEST_MOD)');
  process.exit(0);
}
const { loadEngine, gamePath } = await import('../war/headless.mjs');
const { stageWarBattle, hostBattle } = await import('../war/battlehost.mjs');
const { isInterdictor, wellsAgainst, wellsKept } = await import('../public/js/game/war/interdiction.js');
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

const T = n => {
    const t = db.type(n);
    assert.ok(t, n);
    return t;
  },
  planet = galaxy.planets.find(p => !p.background && p.type.str('Space_Tactical_Map').trim());
assert.ok(
  isInterdictor(T('Immobilizer_Cruiser')) && isInterdictor(T('Corellian_Interdictor_RA')) && isInterdictor(T('Dominator_Star_Destroyer'))
);
assert.ok(
  !isInterdictor(T('Eclipse_Star_Dreadnought')) && !isInterdictor(T('Star_Destroyer')) && !isInterdictor(T('War_Mass_Shadow_Generator'))
);
assert.deepEqual([wellsKept(4), wellsKept(5)], [1, 2]);

async function battle(foes) {
  await stageWarBattle({
    game,
    db,
    planet,
    me: 'RebelAlliance',
    foe: 'Empire',
    mine: foes.map(T),
    enemies: ['Immobilizer_Cruiser', ...Array(6).fill('Star_Destroyer')].map(T)
  });
  const host = await hostBattle(JSON.parse(JSON.stringify(game.battleSetup())), { seed: 3, port: 0, log() {}, realtime: false });
  host.world.fog = false;
  return host;
}
const near = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
{
  const host = await battle(['Viscount_Star_Defender_RA', 'Nebulon_B_Frigate_RA']),
    w = host.world,
    find = re => w.units.find(u => !u.dead && re.test(u.type.name));
  let on = 0,
    back = 0,
    seen = 0,
    aimed = 0,
    hunted = 0;
  for (let s = 0; s < 240 * 30 && !host.game.over; s++) {
    host.step(1);
    if (s % 30) continue;
    const I = find(/^Immobilizer/),
      V = find(/^Viscount/),
      stars = w.units.filter(u => !u.dead && /^Star_Destroyer/.test(u.type.name) && !u.hyper);
    if (!I || !V || I.hyper || V.hyper || !stars.length) continue;
    seen++;
    if (wellsAgainst(w, V.player.team).includes(I)) on++;
    if (near(I, V) > Math.min(...stars.map(u => near(u, V)))) back++;
    if (stars.some(u => u.order?.target === V)) aimed++;
    if (V.order?.target === I) hunted++;
  }
  console.log(
    `     dreadnought: ${seen} s looked at, well on ${on}, behind ${back}, capital ships at it ${aimed}, it at the interdictor ${hunted}`
  );
  assert.ok(on > 20, 'the well is on, from out of its reach');
  assert.ok(hunted > 10, 'and the dreadnought for the ship that holds it');
  assert.ok(back > 0.7 * seen, 'the interdictor stays behind');
  assert.ok(aimed > 10, 'the capital ships go for the dreadnought');
}
{
  const host = await battle(['Nebula_Star_Destroyer_RA', 'Nebulon_B_Frigate_RA']);
  for (let s = 0; s < 60 * 30 && !host.game.over; s++) host.step(1);
  assert.ok(!host.world.units.some(u => u.abilities?.some(a => a.def.kind === 'INTERDICT' && a.active)), 'off without a dreadnought');
}
console.log('PASS: war interdiction');
process.exit(0);
