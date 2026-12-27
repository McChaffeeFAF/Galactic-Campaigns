// Galactic War fork (GPL-3.0-or-later): in a war space battle the player controls only their own fleet's ships
// (war/battlecontrol.js, DESIGN.md §6 decision 122). The sandbox commander's ships are the player's; the rest of their
// faction's side (the Global AI's fleets, the station) is a computer player on the same team, run by the battle AI.
// Real galaxy handoff (GalacticGame battleSetup), real placement (placeCampaignBattle), the AI stepped in Node, the
// result back through applyResult. Vanilla EaW types; with SWR_TEST_MOD set (EaW Remake) the same runs on the mod,
// minus the vanilla-only cap and reserve counts. Runs headless.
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
const { loadCampaignData, startingGalaxy, stampIds, applyGalaxy } = await import('../public/js/game/galaxy.js');
const { GalacticGame } = await import('../public/js/game/galactic.js');
const { Commander } = await import('../public/js/game/war/commander.js');
const { COMMANDER_SEAT, warBattleControl } = await import('../public/js/game/war/battlecontrol.js');
const { placeCampaignBattle, battleResult } = await import('../public/js/game/campaignbattle.js');
const { spaceRetreat } = await import('../public/js/game/spacecampaign.js');
const S = await import('../public/js/game/sim.js');
const { execute } = await import('../public/js/game/commands.js');
const { applyDirect } = await import('../public/js/game/spacebattlehooks.js');
const { UI } = await import('../public/js/game/ui.js');
const { SkirmishAI } = await import('../public/js/game/ai.js');
const { SpaceGoals } = await import('../public/js/game/spacegoals.js');
const { ScriptHost } = await import('../public/js/game/scripts.js');
const { aiFreeStore } = await import('../public/js/game/landbrain.js');
const { preloadModels } = await import('../public/js/model.js');
const { loadMap } = await import('../public/js/ted.js');
const { seedSim } = await import('../public/js/game/simrandom.js');
const { ConquestFleet, SpaceDirector, isDecor } = await import('../public/js/game/spacefleet.js');
const { SpaceShooter } = await import('../public/js/game/spaceshooter.js');
const { standInShooter } = await import('../war/standin.mjs');
const { SpaceOverlord } = await import('../public/js/game/spaceoverlord.js');
const { campaignVictoryStep } = await import('../public/js/game/spacecampaign.js');
const { TacticalVictory } = await import('../public/js/game/tacticalvictory.js');
const { applyWarBattlefront, warOverlord, warOwnCraft, warPassesThrough, warNoShipsText, warWaitText, warHelpRows, warKeepsTarget } =
  await import('../public/js/game/war/battlefront.js');

const ME = 'Empire',
  FOE = 'Rebel';
const T = n => {
  const t = db.type(n);
  assert(t, n);
  return t;
};
const SD = T('Star_Destroyer'),
  VD = T('Victory_Destroyer'),
  TARTAN = T('Tartan_Patrol_Cruiser'),
  MC = db.type('Calamari_Cruiser') || T('MC75_Cruiser_RA'),
  NEB = T('Nebulon_B_Frigate');

// ---- the galaxy: the commander's fleet and the Global AI's fleet of the same faction at one planet --------------
const data = await loadCampaignData(),
  campaign = [...data.campaigns.values()].find(c => c.list('Locations').length > 20 && !/sandbox/i.test(c.name));
const g = startingGalaxy(data, campaign);
// as in the war sandbox, the player's faction is the human's in its campaign: it has no computer player type
for (const p of g.players) if (p.faction === ME) p.ai = 'SandboxHuman';
const pl = g.planets.find(p => !p.background && p.type.str('Space_Tactical_Map').trim());
assert(pl, 'a planet with a space map');
Object.assign(pl, { owner: ME, station: null, stationOwner: null, orbitalStructures: [] });
const fleet = (owner, types) => ({ owner, planet: pl.index, leg: null, path: [], dest: -1, units: types.map(type => ({ type, owner })) });
// the commander brings 22 population against the Empire's cap of 20, so one of its own ships waits as a reserve
const mine = fleet(ME, [SD, SD, SD, SD, VD, VD]),
  // (the AI's ships have another cap of 20, and bring 28; Remake's cap is 200)
  theirs = fleet(ME, MOD ? [SD, SD, VD, VD, VD, TARTAN, TARTAN, TARTAN] : [SD, SD, SD, SD, SD, VD, VD, TARTAN]),
  rebels = fleet(FOE, [MC, MC, NEB, NEB]);
g.fleets = [mine, theirs, rebels];
stampIds(g);
g.warSandbox = { commander: { faction: ME, credits: 0, nids: mine.units.map(u => u.nid), flagship: SD.name, timer: 0, lost: null } };

const game = {
  galaxy: g,
  me: ME,
  setup: { difficulty: 'medium' },
  data,
  battle: { p: pl.index, attacker: FOE, defender: ME, mode: 'space' },
  story: null,
  victory: { superweaponBattle() {}, tacticalDeaths() {} },
  battles: { retreat() {} },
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

// ---- the handoff -----------------------------------------------------------------------------------------------
const setup = game.battleSetup();
const cb = setup.campaign;
assert.equal(setup.players.length, 3, 'the player, the enemy and the computer player of the player side');
const wc = cb.warControl;
assert(wc, 'a war battle with a commander carries warControl');
assert.equal(wc.team, cb.defender.team);
assert.equal(setup.players[wc.seats[COMMANDER_SEAT]].human, true);
assert.equal(setup.players[wc.ai].human, false);
assert.equal(setup.players[wc.ai].team, wc.team);
// the side AI needs a campaign AI type: the faction's skirmish Basic_AI leaves Remake's ships idle
assert(setup.players[wc.ai].aiPlayerType, 'the side AI plays a campaign AI type, though the faction is human in its own campaign');
assert(!/human/i.test(setup.players[wc.ai].aiPlayerType));
const commanderNids = new Set(mine.units.map(u => u.nid));
for (const u of cb.defender.units)
  assert.equal(u.control === COMMANDER_SEAT, commanderNids.has(u.nid), 'only the commander ships carry the seat');
assert(!cb.attacker.units.some(u => u.control));
// upstream's battles are unchanged: no commander, no warControl and no extra player
{
  const plain = Object.create(game);
  plain.commander = null;
  const s = warBattleControl(plain, {
    mode: 'space',
    teamFactions: [FOE, ME],
    players: [{ human: true, team: 1 }],
    campaign: { attacker: { team: 0, units: [] }, defender: { team: 1, units: [] } }
  });
  assert.equal(s.players.length, 1);
  assert.equal(s.campaign.warControl, undefined);
}
console.log('ok   the handoff tags the commander ships and adds the side AI');

// ---- the tactical battle ---------------------------------------------------------------------------------------
const map = await loadMap(pl.type.str('Space_Tactical_Map').trim());
assert(map, 'space map');
{
  const names = new Set(),
    seen = new Set();
  for (const t of [SD, VD, TARTAN, MC, NEB]) S.modelsForType(t, null, names, seen);
  await preloadModels([...names].filter(Boolean));
}
const nothing = new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => 0 : nothing), apply: () => undefined });
S.resetEntityIds();
seedSim(7);
const w = new S.World({ scene: new THREE.Scene(), fx: nothing, audio: nothing, map });
w.modelOpts = { headless: true };
w.artReady = () => true;
w.fog = false;
w.campaign = true;
const teams = setup.teamFactions.map((f, i) => w.addTeam(new S.Team(i, f)));
// as main.js makes the players from the setup
setup.players.forEach((p, i) =>
  w.addPlayer(new S.Player(i, teams[p.team], { human: !!p.human, credits: 0, difficulty: p.difficulty, faction: p.faction }))
);
for (const [i, p] of setup.players.entries()) if (!p.human && p.aiPlayerType) w.players[i].aiPlayerType = p.aiPlayerType;
const human = w.players[wc.seats[COMMANDER_SEAT]],
  ally = w.players[wc.ai],
  enemy = w.players.find(p => p.team !== human.team);
w.viewer = human;
cb.attacker.units = cb.attacker.units.map(u => ({ ...u, type: db.type(u.type) }));
cb.defender.units = cb.defender.units.map(u => ({ ...u, type: db.type(u.type) }));
const book = placeCampaignBattle(w, map, teams, cb);
book.called = new Map();
w.onEvent = (kind, e) => {
  if (kind !== 'built' || !e?.entity) return;
  const id = e.player.team.id;
  if (!book.called.has(id)) book.called.set(id, []);
  book.called.get(id).push(e.entity);
};
const byGid = new Map(cb.defender.units.map(u => [u.gid, u]));
const ownShips = [],
  aiShips = [];
for (const [gid, e] of book.entity) {
  const u = byGid.get(gid);
  if (!u) continue;
  (u.control ? ownShips : aiShips).push(e);
  assert.equal(e.player, u.control ? human : ally, 'each ship fights under its own part of the side');
}
// ---- the battle AI runs the AI's ships ---------------------------------------------------------------------------
// Every ship of the AI's part must get orders or targets: the live bug was a side AI on the faction's skirmish
// Basic_AI, under which Remake's ships all sat idle.
const AI_SECONDS = 40;
async function aiRuns() {
  const ais = w.players.filter(p => p.id >= 0 && !p.human && !p.team.mapSide).map(p => new SkirmishAI(w, p, p.difficulty || 'medium'));
  assert(
    ais.some(a => a.player === ally),
    'the AI part of the side has a SkirmishAI'
  );
  assert(!ais.some(a => a.player === human));
  w.goals = new SpaceGoals(w, () => ais);
  // the battle's Lua plans and free store, as the battle thread runs them (spacebattleworker.js)
  const host = {
    world: w,
    land: false,
    map,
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
  const ships = () => w.units.filter(u => u.player === ally && !u.dead && !u.squad && u.isMobile && !u.isStation && !u.hyper);
  const busy = e => (e.order && e.order.kind !== 'idle') || !!e.target || !!e.targetHp || !!e.aiPlan;
  const acted = new Set();
  const TICK = 1 / 30;
  for (let i = 0; i < 30 * AI_SECONDS; i++) {
    w.update(TICK);
    // as on the battle thread: a step's goal work is capped (spacebattleworker.js AI_STEP_WORK)
    w.goals.budget = 80;
    for (const a of ais) a.update(TICK);
    w.goals.budget = undefined;
    scripts.update(TICK);
    if (i % 30 === 0) await new Promise(r => setImmediate(r));
    for (const e of ships()) if (busy(e)) acted.add(e);
    if (ships().every(e => acted.has(e)) && !w.units.some(u => u.player === ally && !u.dead && u.hyper)) break;
  }
  for (const a of ais) assert(!a.mine().some(e => e.player === human), "the battle AI never takes the player's ships");
  assert(!w.units.some(u => u.player === human && !u.dead && u.aiPlan), "no AI plan holds a player's ship");
  const idle = ships().filter(e => !acted.has(e));
  assert(ships().length > 0, 'the AI has ships on the field');
  assert.equal(idle.length, 0, `every AI ship gets orders within ${AI_SECONDS} s; idle: ${idle.map(e => e.type.name).join(', ')}`);
  console.log(`ok   the battle AI runs all ${ships().length} AI ships (type ${ally.aiPlayerType})`);
}
if (MOD) {
  await aiRuns();
  await battlefront();
  console.log('PASS: war battle control (mod: handoff, ownership, the AI and Battlefront)');
  process.exit(0);
}

// ---- Space Battlefront (decisions 131 and 132) -------------------------------------------------------------------
// The same handoff opened in Battlefront mode, as main.js does it: a ConquestFleet before placement, the fleet
// director, the ship list, fleet orders and the Overlord tactical view, then the battle won and its result.
async function battlefront() {
  // the switch: a war galaxy turns Battlefront space on once, keeps the player's choice, and the address opts out
  {
    const q = s => new URLSearchParams(s);
    const gx = { warSandbox: {}, battleModes: {} };
    assert.equal(applyWarBattlefront(gx, q('')), true, 'a new war plays its space battles in Battlefront');
    assert.equal(gx.warSandbox.battlefront, true);
    gx.battleModes.space = false; // the player unticks it in GC Settings
    assert.equal(applyWarBattlefront(gx, q('')), false, "a restored war keeps the player's choice");
    assert.equal(applyWarBattlefront({ warSandbox: {}, battleModes: {} }, q('nospaceshooter')), false, 'nospaceshooter opts out');
    assert.equal(applyWarBattlefront({ battleModes: {} }, q('')), false, 'not a war: unchanged');
    // the menu once offered a war Planetary and Battlefront Planetary: a save with either keeps what its battles were
    const old = m => ({ warSandbox: { battlefront: true }, battleModes: m });
    const [rts, orbital] = [old({ rts: true, space: true }), old({ orbital: true })];
    assert.equal(applyWarBattlefront(rts, q('')), false, 'Planetary was RTS battles');
    assert.equal(applyWarBattlefront(orbital, q('')), true, 'Battlefront Planetary was Battlefront battles');
    assert(!rts.battleModes.rts && !orbital.battleModes.orbital, 'and the choice itself is gone');
    const bf = game.battleSetup();
    assert.equal(bf.spaceShooter, false, 'this galaxy has Battlefront off: the battle is RTS');
    g.battleModes = { space: true };
    assert.equal(game.battleSetup().spaceShooter, true, "with the galaxy's Battlefront on, the war battle is Battlefront");
    g.battleModes = {};
  }
  const bsetup = game.battleSetup();
  const bcb = bsetup.campaign;
  assert(warOverlord(bsetup), 'a war battle runs the Overlord tactical view');
  assert.equal(
    bsetup.players[bcb.warControl.seats[COMMANDER_SEAT]].warAIType,
    bsetup.players[bcb.warControl.ai].aiPlayerType,
    "the commander's own battle AI (Battlefront runs their unflown ships) plays the side's campaign AI type"
  );
  assert(!warOverlord({ campaign: { galaxy: {} } }), 'upstream battles keep their own setting');
  const bw = new S.World({ scene: new THREE.Scene(), fx: nothing, audio: nothing, map });
  bw.modelOpts = { headless: true };
  bw.artReady = () => true;
  bw.fog = false;
  bw.campaign = true;
  const bteams = bsetup.teamFactions.map((f, i) => bw.addTeam(new S.Team(i, f)));
  bsetup.players.forEach((p, i) =>
    bw.addPlayer(new S.Player(i, bteams[p.team], { human: !!p.human, credits: 0, difficulty: p.difficulty, faction: p.faction }))
  );
  for (const [i, p] of bsetup.players.entries()) if (!p.human && p.aiPlayerType) bw.players[i].aiPlayerType = p.aiPlayerType;
  for (const k of ['attacker', 'defender']) bcb[k].units = bcb[k].units.map(u => ({ ...u, type: db.type(u.type) }));
  bw.conquestFleet = new ConquestFleet(bw); // main.js: Battlefront's conquest fleet comes before placement
  const bbook = placeCampaignBattle(bw, map, bteams, bcb);
  bbook.called = new Map();
  bw.onEvent = (kind, e) => {
    if (kind !== 'built' || !e?.entity) return;
    const id = e.player.team.id;
    if (!bbook.called.has(id)) bbook.called.set(id, []);
    bbook.called.get(id).push(e.entity);
  };
  const bwc = bcb.warControl,
    me = bw.players[bwc.seats[COMMANDER_SEAT]],
    ally = bw.players[bwc.ai],
    foe = bw.players.find(p => p.team !== me.team && p.id >= 0);
  bw.viewer = me;
  const byGid = new Map(bcb.defender.units.map(u => [u.gid, u]));
  const mineB = [],
    aiB = [];
  for (const [gid, e] of bbook.entity) {
    const u = byGid.get(gid);
    if (!u) continue;
    (u.control ? mineB : aiB).push(e);
    assert.equal(e.player, u.control ? me : ally, 'in Battlefront each ship fights under its own part of the side');
  }
  assert(mineB.length && aiB.length);
  // the commander's reserve waits in the commander's own pool (Battlefront calls it in), the AI's in the AI's
  for (const r of bbook.waiting.filter(r => r.team === bwc.team)) assert.equal(r.pid, r.control ? me.id : ally.id);
  // an unarmed, victory-relevant structure of the enemy's: Battlefront makes such scenery untargetable
  const decorType = [...db.types.values()].find(t => {
    const b = t.behaviors();
    return (
      b.has('SPACE_OBSTACLE') &&
      !b.has('STARSHIP_LOCOMOTOR') &&
      !b.has('SIMPLE_SPACE_LOCOMOTOR') &&
      !b.has('FIGHTER_LOCOMOTOR') &&
      !b.has('CAPTURE_POINT') &&
      t.tag.toLowerCase() !== 'starbase' &&
      (t.bool('Victory_Relevant', false) || t.bool('Space_Victory_Relevant', false))
    );
  });
  let scenery = null;
  if (decorType) {
    scenery = bw.spawn(decorType, foe, bbook.anchors[foe.team.id].x + 600, bbook.anchors[foe.team.id].y + 600, 0);
    if (scenery && !isDecor(scenery)) scenery = null;
  }
  const human = me;
  const gm = {
    world: bw,
    setup: bsetup,
    campaignBook: bbook,
    human,
    over: false,
    speed: 1,
    tacticalVictory: new TacticalVictory(),
    retreat: { canRetreat: () => 0 },
    ui: { select() {} },
    command: () => true
  };
  bw.tacticalSuperweapons = new Proxy({ disableDepth: 0 }, { get: (t, k) => (k in t ? t[k] : () => false) });
  const director = new SpaceDirector(standInShooter(bw, gm));
  const step = n => {
    for (let i = 0; i < n; i++) {
      bw.update(1 / 30);
      director.step(1 / 30);
    }
  };
  step(30);
  assert(director.sides, 'the fleet director runs the battle');
  // decision 133: a destroyable victory-relevant structure stays a target in a war battle; only one that can't be
  // destroyed is hidden
  const keptYard = !!scenery && warKeepsTarget(bsetup, scenery);
  if (scenery)
    assert.equal(scenery.targetableUnit, keptYard, keptYard ? 'a destroyable shipyard stays a target' : 'indestructible scenery is hidden');

  // ---- decision 122 in every Battlefront menu ----
  const said = [];
  const ss = standInShooter(bw, gm, {
    director,
    seats: { holder: () => null, take: () => true },
    say: t => said.push(t)
  });
  const live = l => l.filter(e => !e.dead);
  const cands = ss.candidates();
  assert(cands.length, 'the ship list offers the commander ships');
  const ownerOf = e => (e.isSeat ? e.ship.player : e.player);
  for (const e of cands) assert.equal(ownerOf(e), me, `the ship list offers only the commander's ships (${e.name})`);
  for (const e of live(mineB)) assert(cands.includes(e) || cands.some(c => c.type === e.type), 'every commander ship is listed');
  assert(!cands.some(e => e.isSeat && e.ship.player !== me), "no gunner seat on the AI's ships");
  // upstream lists seats team-wide: the AI's ships would be offered without the hook
  assert(
    live(aiB).some(e => warOwnCraft({ world: { warControl: null }, setup: {} }, e, me)),
    'outside a war every ship passes'
  );
  // take (Enter, the list, the tactical view) and takeSeat refuse the AI's ships
  const aiShip = live(aiB)[0],
    foeShip = bw.units.find(u => !u.dead && u.player === foe && u.isMobile);
  ss.take(aiShip);
  assert(!aiShip.pilot && !ss.me, "the player can't fly an AI ship");
  await ss.takeSeat(aiShip, 'fore');
  // G orders: only the commander's ships near the player's
  const flagship = live(mineB)[0];
  ss.me = flagship;
  ss.ent = flagship;
  for (const e of live(aiB)) {
    e.x = flagship.x + 50;
    e.y = flagship.y + 50;
  }
  ss.fleetOrder('follow');
  assert(ss.fleet.size > 0 || live(mineB).length === 1, 'G orders the commander ships');
  for (const e of ss.fleet.keys()) assert.equal(e.player, me, "G never orders the AI's ships");
  ss.freeFleet();
  ss.me = null;
  ss.ent = null;
  // the Overlord tactical view: "take" and orders only the commander's ships
  const ov = Object.assign(Object.create(SpaceOverlord.prototype), { ss: Object.assign(ss, { isDecor }), held: new Set() });
  for (const e of live(mineB)) assert(ov.takeable(e), 'the tactical view takes a commander ship');
  for (const e of [...live(aiB), foeShip])
    assert(!ov.takeable(e), `the tactical view never takes ${e.player === ally ? 'an AI' : 'an enemy'} ship`);
  const ids = [...live(mineB), ...live(aiB), foeShip].map(e => e.id);
  assert.deepEqual(
    ov
      .ownOf({ c: 'move', u: ids })
      .map(e => e.id)
      .sort(),
    live(mineB)
      .map(e => e.id)
      .sort(),
    'tactical view orders carry only the commander ships'
  );
  // the commands themselves refuse the AI's ships (the tactical view orders through execute)
  const was = aiShip.order?.kind;
  execute(bw, me, { c: 'move', u: [aiShip.id, foeShip.id], x: 10, y: 10 });
  assert.equal(aiShip.order?.kind, was, 'a command never moves an AI ship');
  const ui = { player: me };
  for (const e of [...live(aiB), foeShip]) assert(!UI.prototype.canSelect.call(ui, e), 'only commander ships are selectable');
  assert.equal(warNoShipsText(gm), null, 'with ships left the list says nothing new');
  assert(
    /reserve/.test(warWaitText(gm)) && !/station/.test(warWaitText(gm)),
    "the next ships come from the reserve, not from the AI's station"
  );
  assert.equal(warWaitText({ setup: {}, world: {} }), null, 'outside a war upstream keeps its own words');
  const card = [
    ['E', 'Land on a free pad'],
    ['L', 'Tactical view (with overlord mode on)']
  ];
  assert.deepEqual(
    warHelpRows(gm.setup, card),
    [
      ['L', 'Tactical view'],
      ['Tab (hold)', 'The ships in the battle and to come']
    ],
    'nothing lands in a war battle'
  );
  assert.equal(warHelpRows({}, card), card);
  console.log('ok   Battlefront: the ship list, seats, G, the tactical view and commands keep to the commander ships');

  // ---- decision 132: the piloted ship passes through ships, not through fixed objects ----
  // Each obstacle in turn stands alone in an empty corner of the map with the piloted ship just off its side; the ship
  // then moves into it. A war battle's checks let it through a ship, of either side, and stop it at a station or rock.
  const layer = t => /CAPITAL|FRIGATE|CORVETTE|STATICOBJECT|SUPERCAPITAL/i.test(t.str('Space_Layer'));
  const fixedType = re =>
    [...db.types.values()].find(t => {
      const b = t.behaviors();
      return (
        re.test(t.name) &&
        layer(t) &&
        !b.has('STARSHIP_LOCOMOTOR') &&
        !b.has('SIMPLE_SPACE_LOCOMOTOR') &&
        !b.has('FIGHTER_LOCOMOTOR') &&
        !t.bool('Is_Asteroid_Field')
      );
    });
  const corner = { x: bw.max.x - 6000, y: bw.max.y - 6000 };
  const stationType = [...db.types.values()].find(t => t.tag.toLowerCase() === 'starbase' && layer(t)),
    rockType = fixedType(/asteroid/i);
  {
    const names = new Set(),
      seen = new Set();
    for (const t of [stationType, rockType]) if (t) S.modelsForType(t, null, names, seen);
    await preloadModels([...names].filter(Boolean));
  }
  const spawnFixed = t => (t ? bw.spawn(t, foe, corner.x, corner.y, 0) : null);
  const station = spawnFixed(stationType),
    rock = spawnFixed(rockType);
  if (station) station.targetableUnit = true;
  const others = bw.units.filter(u => !u.dead && ![flagship, aiShip, foeShip, station, rock].includes(u));
  const home = new Map([flagship, aiShip, foeShip, station, rock, ...others].filter(Boolean).map(u => [u, [u.x, u.y]]));
  for (const u of others) [u.x, u.y] = [corner.x - 20000, corner.y - 20000]; // (well away while the checks run)
  const hits = [];
  for (const o of [aiShip, foeShip, station, rock].filter(Boolean)) {
    for (const u of home.keys()) if (u !== flagship && u !== o) [u.x, u.y] = [corner.x - 20000, corner.y - 20000];
    [o.x, o.y] = [corner.x, corner.y];
    const gap = (o.halfLen || o.radius || 100) + (flagship.halfLen || 100) + 60;
    [flagship.x, flagship.y, flagship.z] = [o.x + gap, o.y, o.z || 0];
    flagship.speed = 0;
    bw.update(1 / 30);
    [flagship.x, flagship.y] = [o.x + gap, o.y];
    const fixed = !warPassesThrough(bsetup, o);
    const plain = standInShooter(bw, { setup: { campaign: {} } }, { director: { hangars: null } }),
      war = standInShooter(bw, gm, { director: { hangars: null } });
    const b0 = SpaceShooter.prototype.blocked.call(plain, flagship, o.x, o.y),
      b1 = SpaceShooter.prototype.blocked.call(war, flagship, o.x, o.y),
      cc = bw.cullOf?.(o) || o.cull || [o.x, o.y, o.z || 0],
      at = () => ([flagship.x, flagship.y, flagship.z] = [cc[0] + gap, cc[1], cc[2]]),
      c0 = (at(), SpaceShooter.prototype.crash.call(plain, flagship, cc[0], cc[1], cc[2])),
      c1 = SpaceShooter.prototype.crash.call(war, flagship, cc[0], cc[1], cc[2]);
    if (b0 === o || c0 === o) hits.push(o.type.name + (fixed ? ' blocks' : ' passes'));
    if (b0 === o) assert.equal(b1 === o, fixed, `blocked(): ${o.type.name} ${fixed ? 'still slows the ship' : 'lets the ship through'}`);
    if (c0 === o) assert.equal(c1 === o, fixed, `crash(): ${o.type.name} ${fixed ? 'still hits' : 'lets the craft through'}`);
    if (!fixed) assert(b1 !== o && c1 !== o, `no collision with ${o.type.name}`);
  }
  for (const [u, [x, y]] of home) [u.x, u.y] = [x, y];
  for (const o of [aiShip, foeShip]) assert(warPassesThrough(bsetup, o), 'a war battle passes through allied and enemy ships');
  for (const o of [station, rock, scenery].filter(Boolean)) assert(!warPassesThrough(bsetup, o), `${o.type.name} is fixed`);
  assert(!warPassesThrough({ campaign: { galaxy: {} } }, aiShip), 'upstream battles keep their collisions');
  assert(
    hits.some(h => / passes$/.test(h)),
    `the collision checks met a ship: ${hits.join(', ')}`
  );
  if (station || rock)
    assert(
      hits.some(h => / blocks$/.test(h)),
      `the collision checks met a fixed object: ${hits.join(', ')}`
    );
  for (const o of [station, rock]) if (o) bw.kill(o, null);
  console.log(`ok   Battlefront: the piloted ship passes through ships, fixed objects still block (${hits.join(', ')})`);

  // ---- winning: every targetable enemy destroyed ends the battle with a win, scenery or not ----
  const lostOwn = live(mineB)[1] || null;
  if (lostOwn) bw.kill(lostOwn, null);
  let out = null;
  if (keptYard) {
    // everything else of the enemy's destroyed: the standing shipyard still holds its side up
    // (without most of the AI's fleet, which shoots it down in these 20 seconds)
    for (const e of live(aiB)) if (e.type !== TARTAN) bw.kill(e, null);
    for (let f = 0; f < 30 * 20 && !out; f++) {
      if (f % 30 === 0)
        for (const u of bw.units)
          if (!u.dead && u !== scenery && u.player.team === foe.team && !u.hyper && u.targetableUnit !== false) bw.kill(u, null);
      bw.update(1 / 30);
      director.step(1 / 30);
      out = campaignVictoryStep(gm);
    }
    assert(!out && !scenery.dead, `the battle goes on while the enemy's ${scenery.type.name} stands`);
  }
  for (let f = 0; f < 30 * 120 && !out; f++) {
    if (f % 30 === 0)
      for (const u of bw.units) if (!u.dead && u.player.team === foe.team && !u.hyper && u.targetableUnit !== false) bw.kill(u, null);
    bw.update(1 / 30);
    director.step(1 / 30);
    out = campaignVictoryStep(gm);
  }
  assert(
    out,
    `a won Battlefront battle ends${scenery ? (keptYard ? ` (its ${scenery.type.name} destroyed)` : ` (with an untargetable ${scenery.type.name} left)`) : ''}`
  );
  assert.equal(bw.winner, bteams[bwc.team], 'the commander side wins');
  const recIdx = gid => {
    const [fi, ui] = gid.split(':').map(Number);
    return g.fleets[fi].units[ui];
  };
  const aliveNids = new Set(out.alive.map(gid => recIdx(gid)?.nid));
  for (const [gid, e] of bbook.entity) {
    const u = byGid.get(gid);
    if (!u) continue;
    assert.equal(out.alive.includes(gid), !e.dead, `${u.type.name}: ${e.dead ? 'lost' : 'survives'} in the result`);
  }
  // the side's reserve: each ship still waiting comes home, and each one called in comes home while it lives
  const sideWaiting = bbook.waiting.filter(r => r.team === bwc.team),
    stillWaiting = bteams[bwc.team].players.reduce((n, p) => n + p.reinforcements.length, 0),
    calledAlive = (bbook.called.get(bwc.team) || []).filter(e => !e.dead && e.player.team === bteams[bwc.team]).length;
  assert.equal(
    sideWaiting.filter(r => out.alive.includes(r.gid)).length,
    Math.min(sideWaiting.length, stillWaiting + calledAlive),
    'the reserves come home: those still waiting and those called in alive'
  );
  assert(!out.alive.some(gid => cb.attacker.units.some(u => u.gid === gid)), 'the enemy fleet is lost');
  assert(aliveNids.size > 0);
  // the commander with no ship left: the deploy list says so, and the battle goes on under the AI
  for (const e of bw.units) if (e.player === me && !e.dead) bw.kill(e, null);
  me.reinforcements.length = 0;
  if (me.aiPool) me.aiPool.length = 0;
  assert(/fleet is gone/.test(warNoShipsText(gm) || ''), 'with no ship left the player watches');
  assert.equal(ss.candidates().length, 0);
  console.log(
    `ok   Battlefront: the won battle ends (type ${out.victoryType}${scenery ? (keptYard ? `, the enemy's ${scenery.type.name} had to be destroyed` : `, an untargetable ${scenery.type.name} left`) : ''}) and the result keeps survivors and losses`
  );
}

const fieldPop = list => list.reduce((n, e) => n + e.type.num('Population_Value', 0), 0),
  cap = db.faction(ME).num('Space_Tactical_Unit_Cap', 0);
assert.deepEqual(
  ownShips.map(e => e.type.name).sort(),
  [SD, SD, SD, VD, VD].map(t => t.name).sort(),
  "the commander's ships take the field first (18 of 20)"
);
assert.equal(fieldPop(aiShips), cap, "the AI's ships fill a cap of their own (20 of 20)");
assert(fieldPop(ownShips) + fieldPop(aiShips) > cap, 'the two add up to more than one cap');
assert.deepEqual(
  human.reinforcements.map(t => t.name),
  [SD.name],
  "the commander's sixth ship waits in the player's own reserve"
);
assert.deepEqual(
  ally.reinforcements.map(t => t.name),
  [SD.name, SD.name],
  "the AI's other ships wait in the AI's reserve"
);
assert.equal(ally.aiPool.length, 2, 'the AI calls its own reserve');
assert(!human.aiPool?.length);
assert.equal(aiShips[0].player, ally);
console.log('ok   placement: commander first, each part in its own reserve');

// ---- reinforcements: each part has its own room ------------------------------------------------------------------
const lose = e => w.kill(e, null);
const ownSDs = ownShips.filter(e => e.type === SD);
lose(ownSDs[0]);
w.recountPop();
assert.equal(w.reinforcementFits(human, SD), true, 'the player can bring their own reserve in (6 room)');
assert.equal(w.popRoom(ally), 0, "the player's loss gives the AI no room");
assert.equal(w.reinforcementFits(ally, SD), false);
lose(ownSDs[1]);
w.recountPop();
assert.equal(w.reinforcementFits(ally, SD), false, 'still none');
const lostAi = aiShips.find((e, i) => i && e.type === SD);
lose(lostAi);
w.recountPop();
assert.equal(w.reinforcementFits(ally, SD), true, 'the AI replaces its own losses');
const at = book.anchors[wc.team];
let why = 'no spot';
for (let i = 0; i < 48 && why; i++)
  why = w.deployReinforcement(ally, SD, at.x + Math.cos(i) * (800 + 200 * i), at.y + Math.sin(i) * (800 + 200 * i));
assert.equal(why, null, 'the AI calls in a reserve ship: ' + why);
const called = book.called.get(wc.team)[0];
assert.equal(called.player, ally, 'a reserve ship of the AI comes in under the AI');

// ---- control ---------------------------------------------------------------------------------------------------
const ui = { player: human };
const canSelect = e => UI.prototype.canSelect.call(ui, e);
const own = ownShips.filter(e => !e.dead),
  theirsLive = [called, aiShips[0]];
for (const e of own) assert(canSelect(e), 'the commander ships are selectable');
for (const e of theirsLive) assert(!canSelect(e), "the AI's ships are not selectable");
// box select, select-all and control groups pick from the same owner test (ui.js: s.player === this.player)
const selectAll = [...w.selectables()].filter(s => s.player === human && (s.isSquad || s.isMobile) && canSelect(s));
assert(selectAll.length === own.length && !selectAll.includes(called), 'select-all takes only the commander ships');
// orders: a move for both, the AI's ship refused
const before = called.order?.kind;
execute(w, human, { c: 'move', u: [...own, called].map(e => e.id), x: 1234, y: -567 });
for (const e of own) assert.equal(e.order?.kind, 'move', 'the commander ships take the order');
assert.equal(called.order?.kind, before, "the AI's ship ignores the player's order");
// direct control (V): refused for the AI's ship
applyDirect(w, called.id, [1, 1, 0, 0, 0, 0, 0, 0]);
assert(!called.direct, "no direct control of the AI's ship");
applyDirect(w, own[0].id, [1, 1, 0, 0, 0, 0, 0, 0]);
assert(own[0].direct, 'direct control of a commander ship');
applyDirect(w, own[0].id, null);
// the AI's side never retreats the side; the player may
const retreat = spaceRetreat({ world: w, setup: { campaign: cb }, human, audio: { play() {} }, tacticalVictory: { request() {} } }, cb);
w.time = 999;
assert.notEqual(retreat.canRetreat(ally), 0, 'the side AI cannot retreat the battle');
assert.equal(retreat.a.blocker(ally), 1);
assert.equal(retreat.a.blocker(human), 0, "the player's own retreat is not blocked by the change");
console.log('ok   the player selects and orders only their own ships');

await aiRuns();
assert(!called.dead);

// ---- the result back to the galaxy ---------------------------------------------------------------------------------
lose(called);
const result = battleResult(w, book, cb, wc.team);
const gidOf = e => [...book.entity].find(([, x]) => x === e)?.[0];
const deadOwn = [gidOf(ownSDs[0]), gidOf(ownSDs[1])];
for (const gid of deadOwn) assert(!result.alive.includes(gid), 'lost commander ships are lost');
for (const e of own) assert(result.alive.includes(gidOf(e)), 'surviving commander ships survive');
// both reserves held a Star Destroyer: each is matched within its own reserve
const waitingSD = book.waiting.filter(u => u.type === SD);
const cmdSD = waitingSD.find(u => u.pid === human.id),
  [aiSD, ...more] = waitingSD.filter(u => u.pid === ally.id && !result.alive.includes(u.gid)),
  aiHome = waitingSD.find(u => u.pid === ally.id && result.alive.includes(u.gid));
assert(cmdSD && aiSD && !more.length, "one of the AI's two waiting SDs was called in and lost");
assert(result.alive.includes(cmdSD.gid), "the commander's waiting SD comes home");
assert(aiHome, "the AI's other waiting SD comes home");
const recordOf = gid => {
  const [fi, ui] = gid.split(':').map(Number);
  return g.fleets[fi].units[ui];
};
// The page's round trip: the galaxy is rebuilt from the battle's snapshot, its stacks are merged before the
// Commander exists (GalacticGame start: mergeFleets, then new Commander), and then the result is applied.
// The Global AI's war fleet holds its ships by record nid (war/ai/warai.js fleet.members).
const aiNids = new Set(theirs.units.map(u => u.nid)),
  warFleet = { id: 7, members: [...aiNids] },
  lostNids = new Set([...deadOwn, gidOf(lostAi), aiSD.gid].map(gid => recordOf(gid).nid));
const g2 = startingGalaxy(data, campaign);
applyGalaxy(g2, JSON.parse(JSON.stringify(cb.galaxy)));
const after = Object.create(game);
Object.assign(after, { galaxy: g2, commander: null, fleetViews: new Map(), scene: { remove() {} } });
GalacticGame.prototype.mergeFleets.call(after);
after.commander = new Commander(after);
GalacticGame.prototype.applyResult.call(after, { mode: 'space', ...result, sides: setup.teamFactions.slice() });
after.commander.update(0);
const live = g2.fleets.flatMap(f => f.units.map(u => [u, f])).filter(([u]) => !u.dead);
for (const n of lostNids) assert(!live.some(([u]) => u.nid === n), 'losses on both parts of the side reach the galaxy');
const cmdFleets = after.commander.fleets();
assert(cmdFleets.length, 'the commander keeps a fleet');
for (const f of cmdFleets)
  for (const u of f.units) assert(commanderNids.has(u.nid), `an AI ship (${u.type.name}) ended up in the commander's fleet`);
for (const n of after.commander.state.nids) assert(commanderNids.has(n), "an AI ship was stamped as the commander's");
assert.equal(live.filter(([u]) => commanderNids.has(u.nid)).length, 4, 'the commander keeps four ships');
const aiLeft = live.filter(([u]) => aiNids.has(u.nid));
assert.equal(aiLeft.length, 6, 'the Global AI keeps six of its eight');
for (const [u, f] of aiLeft) {
  assert.equal(f.owner, ME, "an AI survivor stays its faction's");
  assert(!after.commander.isFleet(f), `an AI survivor (${u.type.name}) shares a fleet with the commander`);
}
assert.deepEqual(
  warFleet.members.filter(n => !lostNids.has(n)).sort(),
  aiLeft.map(([u]) => u.nid).sort(),
  'the war fleet keeps its surviving members, found in their own fleets'
);
console.log('ok   the result returns to the galaxy with losses on both parts');
await battlefront();
// ---- every commander's fleet has a cap of its own, the computer's ships share another (decision 329) ---------------
{
  const { warSplit, leftToComputer } = await import('../public/js/game/war/battlecontrol.js'),
    { splitForCap } = await import('../public/js/game/campaignbattle.js'),
    base = [...db.types.values()].find(t => t.num('Population_Value', 0) > 0),
    hull = (name, n) =>
      Object.create(base, {
        name: { value: name },
        has: { value: k => k === 'Population_Value' },
        num: { value: (k, d) => (k === 'Population_Value' ? n : d) }
      }),
    [big, mid, small] = [hull('Big', 110), hull('Mid', 20), hull('Small', 10)],
    unit = (type, control) => ({ type, control }),
    many = (n, type, control) => Array.from({ length: n }, () => unit(type, control)),
    roster = [
      ...many(20, mid), // four fleets of the computer's: 400
      unit(big, 'a'),
      ...many(4, small, 'a'), // 150
      unit(big, 'b'),
      ...many(2, mid, 'b'), // 150
      unit(big, 'c'),
      ...many(6, mid, 'c') // 230, over the cap
    ],
    { field, waiting } = warSplit(roster, 200, (units, cap) => splitForCap(units, cap)),
    on = control => field.filter(u => u.control === control).reduce((n, u) => n + u.type.num('Population_Value', 0), 0);
  assert.deepEqual([on('a'), on('b')], [150, 150], 'both fleets are there whole');
  assert(
    on('c') <= 200 && field.some(u => u.control === 'c' && u.type === big),
    'a fleet over the cap: the flagship is in, the last ones wait'
  );
  assert.equal(on(undefined), 200, "the computer's four fleets have one cap between them");
  assert.equal(field.length + waiting.length, roster.length, 'nobody is lost');
  assert.equal(new Set([...field, ...waiting]).size, roster.length);
  // the side's fighter places are shared: the commanders' squadrons take turns for them
  const wing = Object.create(base, {
      name: { value: 'Wing' },
      has: { value: k => k === 'Population_Value' },
      num: { value: (k, d) => (k === 'Population_Value' ? 1 : d) },
      list: { value: k => (k === 'Squadron_Units' ? ['X'] : []) }
    }),
    crews = [unit(big, 'a'), ...many(6, wing, 'a'), unit(big, 'b'), ...many(6, wing, 'b'), ...many(6, wing)];
  let places = 8;
  const some = warSplit(crews, 200, (units, cap) => splitForCap(units, cap, null, t => t !== wing || places-- > 0)),
    wings = control => some.field.filter(u => u.type === wing && u.control === control).length;
  assert.deepEqual([wings('a'), wings('b'), wings(undefined)], [4, 4, 0], 'four squadrons each, before the computer');
  assert.equal(some.field.length + some.waiting.length, crews.length);
  // what a departed commander left behind is the computer's, against its cap
  const world = {
    warControls: [{ team: 0, faction: 'Empire', seats: { a: 1, b: 2 }, ai: 0 }],
    players: [
      { id: 0, factionName: 'Empire', pop: 150 },
      { id: 1, factionName: 'Empire', pop: 40, warLeft: true },
      { id: 2, factionName: 'Empire', pop: 150, human: true }
    ]
  };
  world.teams = [{ id: 0 }];
  for (const p of world.players) p.team = world.teams[0];
  assert.deepEqual(
    world.players.map(p => leftToComputer(world, p)),
    [40, 0, 0]
  );
  console.log("ok   every commander's fleet has its own cap, the computer's ships share one");
}

console.log('PASS: war battle control');
process.exit(0);
