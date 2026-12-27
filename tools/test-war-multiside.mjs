// Galactic War fork (GPL-3.0-or-later): every faction at the planet fights in a war battle (war/multiside.js,
// DESIGN.md §6 decision 128). The teams (allies merge, a faction at peace stays out), autoresolve with three sides,
// one conflict zone per planet holding every side, two-sided battles unchanged, and a tactical battle of three
// factions through the real handoff (GalacticGame battleSetup), placement (placeCampaignBattle), the battle AI stepped
// in Node and the result back through applyResult. Vanilla EaW/FoC types; with SWR_TEST_MOD set (EaW Remake) the same
// runs on the mod. Runs headless.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { openGame } from './megfs.mjs';

let gameDir = fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url));
for (let up = new URL('../../../', import.meta.url); !existsSync(gameDir) && up.pathname.split('/').length > 3; up = new URL('../', up))
  gameDir = fileURLToPath(new URL('Star Wars Empire at War', up));
const MOD = process.env.SWR_TEST_MOD || null;
const archive = openGame(gameDir, MOD ? [MOD] : []);
globalThis.fetch = async input => {
  const path = String(input);
  if (path.startsWith('api/find?q=')) {
    const re = new RegExp(decodeURIComponent(path.slice(11)), 'i');
    return Response.json([...archive.index.keys()].filter(n => re.test(n)));
  }
  const key = archive.resolve(decodeURIComponent(path.replace(/^asset\//, '').split('?')[0]));
  return key ? new Response(new Uint8Array(archive.read(key))) : new Response(null, { status: 404 });
};
const THREE = await import('../public/vendor/three/build/three.module.js');
const { db, loadGameData } = await import('../public/js/gamedata.js');
await loadGameData();
const { loadCampaignData, startingGalaxy, stampIds } = await import('../public/js/game/galaxy.js');
const { GalacticGame } = await import('../public/js/game/galactic.js');
const { GalacticBattles } = await import('../public/js/game/galacticbattles.js');
const { nativeAutoContrast } = await import('../public/js/game/galacticautoresolve.js');
const { setDiplomacy, setRelation } = await import('../public/js/game/galacticrelation.js');
const { warBattleTeams, isMultiSide, warMultiSides } = await import('../public/js/game/war/multiside.js');
const { ConflictZones } = await import('../public/js/game/war/conflictzones.js');
const { commanderPair } = await import('../public/js/game/war/sandboxzones.js');
const { conflictAt } = await import('../public/js/game/galacticrelation.js');
const { Commander } = await import('../public/js/game/war/commander.js');
const { captor } = await import('../public/js/game/war/capture.js');
const { PendingBattle } = await import('../public/js/game/galacticpending.js');
const { COMMANDER_SEAT } = await import('../public/js/game/war/battlecontrol.js');
const { placeCampaignBattle, battleResult } = await import('../public/js/game/campaignbattle.js');
const { campaignCheck } = await import('../public/js/game/spacecampaign.js');
const S = await import('../public/js/game/sim.js');
const { SkirmishAI } = await import('../public/js/game/ai.js');
const { SpaceGoals } = await import('../public/js/game/spacegoals.js');
const { ScriptHost } = await import('../public/js/game/scripts.js');
const { aiFreeStore } = await import('../public/js/game/landbrain.js');
const { preloadModels } = await import('../public/js/model.js');
const { loadMap } = await import('../public/js/ted.js');
const { seedSim } = await import('../public/js/game/simrandom.js');

const EMP = 'Empire',
  REB = 'Rebel',
  UW = 'Underworld';
assert(db.faction(UW), 'the Underworld faction');
const T = (...names) => {
  for (const n of names) if (db.type(n)) return db.type(n);
  assert.fail('none of ' + names.join(', '));
};
const SD = T('Star_Destroyer'),
  VD = T('Victory_Destroyer'),
  TARTAN = T('Tartan_Patrol_Cruiser'),
  MC = T('Calamari_Cruiser', 'MC75_Cruiser_RA'),
  NEB = T('Nebulon_B_Frigate'),
  UW1 = T('Vengeance_Frigate', 'EU_Vengeance_Destroyer'),
  UW2 = T('Kedalbe_Battleship', 'Crusader_Gunship', 'Vengeance_Frigate');

const data = await loadCampaignData(),
  campaign = [...data.campaigns.values()].find(c => c.list('Locations').length > 20 && !/sandbox/i.test(c.name));
const g = startingGalaxy(data, campaign);
g.warNoGround = true; // a war galaxy (war/economy.js)
const pl = g.planets.find(p => !p.background && p.type.str('Space_Tactical_Map').trim());
Object.assign(pl, {
  owner: EMP,
  station: null,
  stationOwner: null,
  spaceLevel: 0,
  orbitalStructures: [],
  groundStructures: [],
  garrison: []
});
const fleet = (owner, types) => ({ owner, planet: pl.index, leg: null, path: [], dest: -1, units: types.map(type => ({ type, owner })) });
const relations = table => {
  g.diplomacy = {};
  setDiplomacy({});
  for (const [a, b, r] of table) {
    setRelation(g, a, b, r);
    setRelation(g, b, a, r);
  }
};
const contrast = await nativeAutoContrast(
  new Map(
    ['CAPITAL', 'FRIGATE', 'CORVETTE', 'FIGHTER', 'BOMBER'].map(k => [
      k,
      { types: new Map(), kinds: new Map(['CAPITAL', 'FRIGATE', 'CORVETTE', 'FIGHTER', 'BOMBER'].map(c => [c, 1])) }
    ])
  )
);
const retreated = [];
const stand = {
  galaxy: g,
  setup: { seed: 7 },
  story: null,
  ai: { plans: { autoContrast: contrast, conflict() {} }, invalidate() {} },
  isHuman: () => false,
  victory: {}
};
const names = teams => teams.map(t => t.factions.join('+'));

// ---- teams --------------------------------------------------------------------------------------------------------
{
  // Empire attacks the Rebels; the Underworld is hostile to the Rebels only (two hostile pairs). The Pirates are the
  // Empire's allies, the Hutts at peace with everyone.
  relations([
    [EMP, REB, 1],
    [UW, REB, 1],
    [UW, EMP, 2],
    ['Pirates', EMP, 0],
    ['Pirates', REB, 1],
    ['Pirates', UW, 2],
    ['Hutts', EMP, 2],
    ['Hutts', REB, 2],
    ['Hutts', UW, 2],
    ['Hutts', 'Pirates', 2]
  ]);
  g.fleets = [fleet(EMP, [SD]), fleet(REB, [MC]), fleet(UW, [UW1]), fleet('Pirates', [TARTAN]), fleet('Hutts', [TARTAN])];
  const teams = warBattleTeams(g, pl.index, EMP, REB);
  assert.deepEqual(
    names(teams),
    ['Empire+Pirates', 'Rebel', 'Underworld'],
    'allies merge, the hostile third is its own team, peace stays out'
  );
  assert(isMultiSide(teams));
  // a friend of both principals fights neither; an ally hostile to nobody still joins its side (decision 128)
  relations([
    [EMP, REB, 1],
    ['Pirates', EMP, 0],
    ['Pirates', REB, 0],
    ['Hutts', REB, 0],
    ['Hutts', EMP, 2]
  ]);
  g.fleets = [fleet(EMP, [SD]), fleet(REB, [MC]), fleet('Pirates', [TARTAN]), fleet('Hutts', [TARTAN])];
  assert.deepEqual(
    names(warBattleTeams(g, pl.index, EMP, REB)),
    ['Empire', 'Rebel+Hutts'],
    "the both-sides friend stays out, the Rebels' ally joins"
  );
  // two others allied with each other share a team
  relations([
    [EMP, REB, 1],
    [UW, EMP, 1],
    [UW, REB, 1],
    ['Pirates', EMP, 1],
    ['Pirates', REB, 1],
    ['Pirates', UW, 0]
  ]);
  g.fleets = [fleet(EMP, [SD]), fleet(REB, [MC]), fleet(UW, [UW1]), fleet('Pirates', [TARTAN])];
  assert.deepEqual(names(warBattleTeams(g, pl.index, EMP, REB)), ['Empire', 'Rebel', 'Underworld+Pirates']);
  // two-sided: upstream's shape
  g.fleets = [fleet(EMP, [SD]), fleet(REB, [MC])];
  assert(!isMultiSide(warBattleTeams(g, pl.index, EMP, REB)), 'two single factions are not multi-side');
  console.log('ok   teams: allies merge, others form teams, peace stays out');
}

// ---- autoresolve with three sides ---------------------------------------------------------------------------------
relations([
  [EMP, REB, 1],
  [EMP, UW, 1],
  [REB, UW, 1]
]);
const threeWay = () => {
  g.fleets = [
    fleet(EMP, MOD ? [SD, VD, VD, TARTAN] : [SD, SD, VD, VD, TARTAN]),
    fleet(REB, [MC, MC, NEB, NEB]),
    fleet(UW, MOD ? [UW1, UW1, UW1, UW1] : [UW1, UW1, UW2])
  ];
  const before = new Map(g.fleets.map(f => [f.owner, f.units.slice()]));
  const battles = new GalacticBattles(stand);
  battles.retreat = (p, owner) => retreated.push(owner);
  retreated.length = 0;
  const row = battles.space(pl.index, REB, EMP);
  return { row, before, battles };
};
{
  const { row, before, battles } = threeWay();
  assert.equal(battles.history.length, 1, 'one history row for the battle');
  assert.equal(row.teams.length, 3, 'three teams fought');
  for (const [owner, units] of before)
    assert(
      units.some(u => u.dead),
      `${owner} takes losses`
    );
  // the Empire's fleet is the strongest: it holds the orbit
  assert.equal(row.winnerFaction, EMP, 'the strongest side wins');
  assert.deepEqual(retreated.sort(), [REB, UW].sort(), 'the losers leave');
  const again = threeWay();
  assert.deepEqual(
    [...again.before.values()].map(us => us.map(u => !!u.dead)),
    [...before.values()].map(us => us.map(u => !!u.dead)),
    'deterministic for the same seed'
  );
  {
    // with the engine's own retreat, the losers leave and the war's capture gives the winner the planet
    pl.owner = REB;
    g.fleets = [
      fleet(EMP, MOD ? [SD, VD, VD, TARTAN] : [SD, SD, VD, VD, TARTAN]),
      fleet(REB, [MC, MC, NEB, NEB]),
      fleet(UW, MOD ? [UW1, UW1, UW1, UW1] : [UW1, UW1, UW2])
    ];
    const row = new GalacticBattles(stand).space(pl.index, REB, EMP);
    assert.equal(row.winnerFaction, EMP);
    assert.deepEqual(
      [...new Set(g.fleets.filter(f => f.planet === pl.index && !f.leg).map(f => f.owner))],
      [EMP],
      'only the winner holds the orbit'
    );
    assert.equal(captor(g, pl.index), EMP, 'and takes the planet');
    pl.owner = EMP;
  }
  console.log(
    `ok   autoresolve with three sides: losses ${[...before].map(([o, us]) => o + ' ' + us.filter(u => u.dead).length + '/' + us.length).join(', ')}; ${row.winnerFaction} wins`
  );
}
{
  // the results window reads a three-sided battle like any other, whoever of the principals asks, and when a third side wins
  for (const strong of [EMP, REB, UW]) {
    const n = f => (f === strong ? 12 : 1);
    g.fleets = [
      fleet(EMP, Array(n(EMP)).fill(SD)),
      fleet(REB, Array(n(REB)).fill(MC)),
      fleet(UW, Array(n(UW)).fill(MOD ? T('Kedalbe_Battleship') : UW1))
    ];
    const before = new Map(g.fleets.map(f => [f.owner, f.units.slice()])),
      gone = f => before.get(f).filter(u => u.dead).length,
      battles = new GalacticBattles(stand);
    battles.retreat = () => {};
    const outcome = battles.resolveFor({ p: pl.index, attacker: REB, defender: EMP, mode: 'space' });
    assert.equal(outcome.row.winnerFaction, strong);
    assert.equal([REB, EMP][outcome.result.winner], strong === UW ? undefined : strong, 'the winner, if it is a principal');
    for (const [me, others] of [
      [EMP, [REB, UW]],
      [REB, [EMP, UW]]
    ]) {
      const { mine, theirs } = PendingBattle.prototype.losses.call({}, outcome, REB, EMP, me);
      assert.equal(mine.length, gone(me), 'my losses');
      assert.equal(theirs.length, gone(others[0]) + gone(others[1]), 'and those of everybody I fought');
    }
  }
  console.log('ok   the results window reads a three-sided battle');
}
{
  // two-sided war battles are unchanged: no teams on the row, the engine's own resolve
  g.fleets = [fleet(EMP, [SD, VD]), fleet(REB, [MC, NEB])];
  const battles = new GalacticBattles(stand);
  battles.retreat = () => {};
  const row = battles.space(pl.index, REB, EMP);
  assert.equal(row.teams, undefined, 'a two-sided battle goes the engine way');
  assert.deepEqual(row.before, [2, 2]);
  console.log('ok   two-sided autoresolve unchanged');
}

// ---- conflict zones: one per planet, holding every side -----------------------------------------------------------
{
  g.time = 100;
  relations([
    [EMP, REB, 1],
    [EMP, UW, 1],
    [REB, UW, 1],
    ['Hutts', EMP, 2],
    ['Hutts', REB, 2],
    ['Hutts', UW, 2]
  ]);
  g.fleets = [fleet(EMP, [SD]), fleet(REB, [MC]), fleet('Hutts', [TARTAN])];
  const game = { ...stand, battles: new GalacticBattles(stand) };
  const resolved = [];
  game.battles.space = (...a) => resolved.push(a);
  const zones = new ConflictZones(game, { holdSeconds: 60, conflictAt });
  const z = zones.hold(pl.index, REB, EMP);
  assert.deepEqual(z.sides, [[REB], [EMP]], 'the peaceful Hutts are no side');
  g.fleets.push(fleet(UW, [UW1]));
  const z2 = zones.hold(pl.index, UW, EMP);
  assert.equal(z2, z, 'another pair at the planet joins the same zone');
  assert.equal(zones.zones.size, 1);
  assert.deepEqual(z.sides, [[REB], [EMP], [UW]], 'the zone holds all sides');
  // the Rebels leave: the zone carries on between the others
  g.fleets = g.fleets.filter(f => f.owner !== REB);
  zones.tick();
  assert.equal(zones.zones.size, 1, 'still contested');
  assert.deepEqual([z.attacker, z.defender].sort(), [EMP, UW].sort(), 'its pair is re-picked');
  // a commander of a third faction joins against a hostile side
  {
    const [me, foe] = commanderPair({ faction: REB }, { ...z, sides: [[UW], [EMP], [REB]] });
    assert(me === REB && [EMP, UW].includes(foe), 'the commander of a third faction opens against a hostile side');
  }
  assert.deepEqual(commanderPair({ faction: EMP }, z), [z.attacker, z.defender], 'a principal joins as now');
  {
    // an ally of a principal, hostile to nobody: it opens against the other principal, never on the enemy's team
    const zz = { attacker: EMP, defender: REB, sides: [[EMP, 'Pirates'], [REB]] };
    assert.deepEqual(commanderPair({ faction: 'Pirates' }, zz), ['Pirates', REB]);
    assert.deepEqual(commanderPair({ faction: 'Pirates' }, { ...zz, sides: [[EMP], [REB, 'Pirates']] }), ['Pirates', EMP]);
  }
  // a save keeps it, and an old save's pair zones fold into one
  const snap = JSON.parse(JSON.stringify(zones.snapshot()));
  snap.zones.push({ ...snap.zones[0], id: pl.index + ':EMPIRE|REBEL', until: 1 });
  zones.restore(snap);
  assert.equal(zones.zones.size, 1);
  g.time = 1000;
  zones.tick();
  assert.equal(resolved.length, 1, 'resolved once when the timer runs out');
  console.log('ok   one zone per planet holds all sides');
}

// ---- a commander is asked once for one battle ---------------------------------------------------------------------
// The engine has each pair of enemies in orbit fight its own battle, so it asks again for the pairs left over. A war battle has
// everyone in it already (GalacticBattles.awaitOthers).
for (const war of [true, false]) {
  relations([
    [EMP, REB, 1],
    [EMP, UW, 1],
    [REB, UW, 1]
  ]);
  g.warNoGround = war;
  g.fleets = [fleet(EMP, [SD]), fleet(REB, [MC]), fleet(UW, [UW1])];
  const asked = [],
    game = {
      ...stand,
      busy: false,
      isHuman: f => f === EMP,
      pendingBattle: { begin: b => (asked.push([b.attacker, b.defender].sort().join()), (game.busy = true)) }
    },
    battles = new GalacticBattles(game);
  game.battles = battles;
  battles.space = () => null;
  battles.arrive(g.fleets[2], pl.index);
  battles.update();
  assert.equal(asked.length, 1, 'asked for the battle');
  battles.update();
  assert.equal(asked.length, 1, 'not while it is on');
  // it is over, and somebody hostile is still there
  game.busy = false;
  battles.update();
  assert.equal(asked.length, war ? 1 : 2, war ? 'a war battle had them all' : 'elsewhere the next pair has its turn');
  if (!war) continue;
  // whoever arrives later is a new battle
  battles.arrive(g.fleets[1], pl.index);
  battles.update();
  assert.equal(asked.length, 2, 'a new arrival is asked for');
}
g.warNoGround = true;
console.log('ok   one prompt for one war battle');

// ---- a tactical battle of three factions --------------------------------------------------------------------------
relations([
  [EMP, REB, 1],
  [EMP, UW, 1],
  [REB, UW, 1]
]);
for (const p of g.players) if (p.faction === EMP) p.ai = 'SandboxHuman';
const mine = fleet(EMP, [SD, SD, VD]),
  theirs = fleet(EMP, MOD ? [SD, VD, VD, TARTAN] : [VD, TARTAN]),
  rebels = fleet(REB, [MC, MC, NEB, NEB]),
  scum = fleet(UW, [UW1, UW1, UW2]);
g.fleets = [mine, theirs, rebels, scum];
stampIds(g);
g.warSandbox = { commander: { faction: EMP, credits: 0, nids: mine.units.map(u => u.nid), flagship: SD.name, timer: 0, lost: null } };
const game = {
  galaxy: g,
  me: EMP,
  setup: { difficulty: 'medium' },
  data,
  battle: { p: pl.index, attacker: REB, defender: EMP, mode: 'space' },
  story: null,
  victory: { superweaponBattle() {}, tacticalDeaths() {} },
  battles: { retreat: (p, owner) => retreated.push(owner) },
  autoResolveFor: () => ({ allowed: true }),
  battleStoryPlots: () => [],
  galacticPerceptions: () => ({}),
  globalValues: () => ({}),
  techLevels: () => ({}),
  blackMarketOwned: () => ({}),
  viewSnap: () => ({}),
  view: { x: 0, y: 0 },
  cam: { pull: 0 }
};
Object.setPrototypeOf(game, GalacticGame.prototype);
game.commander = new Commander(game);
const setup = game.battleSetup();
const cb = setup.campaign;
assert.deepEqual(setup.teamFactions, [REB, EMP, UW], 'the Underworld is a third team');
assert.equal(cb.warSides.length, 1);
assert.equal(cb.warSides[0].team, 2);
assert.equal(cb.warSides[0].units.length, 3);
assert.deepEqual(cb.warFactions, [REB, EMP, UW]);
const wc = cb.warControl;
assert(wc && wc.team === cb.defender.team, "battlecontrol's split still holds");
assert.equal(setup.players[wc.seats[COMMANDER_SEAT]].human, true);
const uwCfg = setup.players.find(p => p.team === 2);
assert(uwCfg && !uwCfg.human && uwCfg.faction === UW, 'the Underworld is a computer player');
assert(uwCfg.aiPlayerType, 'with a campaign AI type');
{
  // upstream-shaped battles are unchanged by the hook
  const plain = Object.create(game);
  plain.battle = { p: pl.index, attacker: REB, defender: EMP, mode: 'space' };
  plain.galaxy = { ...g, warNoGround: false };
  const s = warMultiSides(
    plain,
    {
      mode: 'space',
      teamFactions: [REB, EMP],
      players: [],
      campaign: { attacker: { team: 0, units: [] }, defender: { team: 1, units: [] } }
    },
    () => []
  );
  assert.equal(s.campaign.warSides, undefined);
  assert.equal(s.campaign.warFactions, undefined);
}
console.log('ok   the handoff: three teams, each faction a player, the split kept');

const map = await loadMap(pl.type.str('Space_Tactical_Map').trim());
{
  const want = new Set(),
    seen = new Set();
  for (const t of [SD, VD, TARTAN, MC, NEB, UW1, UW2]) S.modelsForType(t, null, want, seen);
  await preloadModels([...want].filter(Boolean));
}
// as main.js scales a war battle's map
const { warBattleMap } = await import('../public/js/game/war/battlemap.js');
const wmap = warBattleMap(map, setup);
const nothing = new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => 0 : nothing), apply: () => undefined });
S.resetEntityIds();
seedSim(7);
const w = new S.World({ scene: new THREE.Scene(), fx: nothing, audio: nothing, map: wmap });
w.modelOpts = { headless: true };
w.artReady = () => true;
w.fog = false;
w.campaign = true;
const teams = setup.teamFactions.map((f, i) => w.addTeam(new S.Team(i, f)));
setup.players.forEach((p, i) =>
  w.addPlayer(new S.Player(i, teams[p.team], { human: !!p.human, credits: 0, difficulty: p.difficulty, faction: p.faction }))
);
for (const [i, p] of setup.players.entries()) if (!p.human && p.aiPlayerType) w.players[i].aiPlayerType = p.aiPlayerType;
const typed = list => list.map(u => ({ ...u, type: db.type(u.type) }));
cb.attacker.units = typed(cb.attacker.units);
cb.defender.units = typed(cb.defender.units);
for (const s of cb.warSides) s.units = typed(s.units);
const book = placeCampaignBattle(w, wmap, teams, cb);
book.called = new Map();
const human = w.players[wc.seats[COMMANDER_SEAT]],
  uw = w.players.find(p => p.team === teams[2]);
const entOf = gid => book.entity.get(gid);
for (const u of cb.warSides[0].units) assert.equal(entOf(u.gid)?.player, uw, 'the Underworld ships are its player');
assert(w.warEntryAreas?.length === 3, 'three entry areas');
const uwArea = w.warEntryAreas.find(a => a.faction === UW.toUpperCase());
const uwShip = entOf(cb.warSides[0].units[0].gid);
assert(Math.hypot(uwShip.x - uwArea.x, uwShip.y - uwArea.y) < 6000 * 2, 'the Underworld enters in its own area');
console.log('ok   placement: each faction in its own area');

// the battle AI runs every computer faction's ships
const AI_SECONDS = 40;
{
  const ais = w.players.filter(p => p.id >= 0 && !p.human && !p.team.mapSide).map(p => new SkirmishAI(w, p, p.difficulty || 'medium'));
  w.goals = new SpaceGoals(w, () => ais);
  const host = {
    world: w,
    land: false,
    map: wmap,
    setup: { mode: 'space', campaign: cb },
    human,
    ais,
    message() {},
    setEnvironmentIndex() {},
    startCinematicRetreat() {}
  };
  const scripts = await ScriptHost.create(host);
  host.scripts = w.scripts = scripts;
  for (const a of ais) {
    const fs = await aiFreeStore(a.player.factionName, a.player.aiPlayerType).catch(() => null);
    if (fs?.space) scripts.freeStore(a.player, fs.space, () => a.mine().filter(e => !e.aiPlan), a);
  }
  await Promise.all(ais.map(a => a.brainReady));
  await scripts.prime();
  await scripts.compileAll(3000);
  await w.paths.deterministic();
  await scripts.preloadAll();
  const ships = p => w.units.filter(u => u.player === p && !u.dead && !u.squad && u.isMobile && !u.isStation && !u.hyper);
  const busy = e => (e.order && e.order.kind !== 'idle') || !!e.target || !!e.targetHp || !!e.aiPlan;
  const acted = new Set();
  const cpus = ais.map(a => a.player).filter(p => ships(p).length || w.units.some(u => u.player === p && u.hyper));
  for (let i = 0; i < 30 * AI_SECONDS; i++) {
    w.update(1 / 30);
    w.goals.budget = 80;
    for (const a of ais) a.update(1 / 30);
    w.goals.budget = undefined;
    scripts.update(1 / 30);
    if (i % 30 === 0) await new Promise(r => setImmediate(r));
    for (const p of cpus) for (const e of ships(p)) if (busy(e)) acted.add(e);
    if (cpus.every(p => ships(p).every(e => acted.has(e)) && !w.units.some(u => u.player === p && !u.dead && u.hyper))) break;
  }
  const report = [];
  for (const p of cpus) {
    const idle = ships(p).filter(e => !acted.has(e));
    report.push(`${p.factionName}${p.team === human.team ? ' (side AI)' : ''} ${ships(p).length - idle.length}/${ships(p).length}`);
    assert.equal(idle.length, 0, `every ${p.factionName} ship acts within ${AI_SECONDS} s; idle: ${idle.map(e => e.type.name).join(', ')}`);
  }
  assert(cpus.includes(uw), 'the Underworld has ships on the field');
  // the fixture keeps its size: every Underworld ship of the roster is on the field and was checked
  const uwShips = cb.warSides[0].units.map(u => entOf(u.gid)).filter(e => e && !e.isSquad && !e.squad);
  assert.equal(uwShips.length, cb.warSides[0].units.length, 'all three Underworld hulls are ships on the field');
  assert(
    uwShips.every(e => e.dead || acted.has(e)),
    'and each of them acted'
  );
  for (const a of ais) assert(!a.mine().some(e => e.player === human), "the battle AI never takes the player's ships");
  console.log(`ok   every computer faction's ships act: ${report.join(', ')}`);
}

// the battle ends only when one team stands
{
  const won = [];
  const fake = {
    world: w,
    setup: { campaign: cb },
    over: false,
    campaignBook: book,
    tacticalVictory: { winner: null, request: t => won.push(t) }
  };
  campaignCheck(fake);
  assert.equal(won.length, 0, 'three teams standing: the battle goes on');
}

// ---- the result back to the galaxy: every faction's losses, the losers leave --------------------------------------
const killOne = list => {
  const e = list.map(u => entOf(u.gid)).find(e => e && !e.dead && e.hardpoints);
  w.kill(e, null);
  return [...book.entity].find(([, x]) => x === e)[0];
};
const recordOf = gid => {
  const [fi, ui] = gid.split(':').map(Number);
  return g.fleets[fi].units[ui];
};
const deadGids = [killOne(cb.attacker.units), killOne(cb.defender.units.filter(u => u.control)), killOne(cb.warSides[0].units)];
const deadRecords = deadGids.map(recordOf);
const result = battleResult(w, book, cb, cb.defender.team);
for (const gid of deadGids) assert(!result.alive.includes(gid), 'a lost ship of each faction is lost');
const liveUW = cb.warSides[0].units.filter(u => !deadGids.includes(u.gid) && entOf(u.gid));
for (const u of liveUW) assert(result.alive.includes(u.gid), 'surviving Underworld ships survive');
assert.equal(result.warWinner, EMP);
retreated.length = 0;
GalacticGame.prototype.applyResult.call(game, { mode: 'space', ...result, sides: setup.teamFactions.slice(), victoryType: 11 });
const left = new Set(g.fleets.flatMap(f => f.units));
for (const r of deadRecords) assert(!left.has(r) || r.dead, 'losses reach the galaxy for every faction');
assert.equal(g.fleets.filter(f => f.owner === UW).flatMap(f => f.units).length, 2, 'the Underworld keeps two');
assert.deepEqual(retreated.sort(), [REB, UW].sort(), 'every losing faction leaves, so the orbit is the winner’s');
console.log('ok   the result applies to every faction');
console.log('PASS: war multiside' + (MOD ? ' (mod)' : ''));
process.exit(0);
