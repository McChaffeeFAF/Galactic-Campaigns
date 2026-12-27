// Galactic War fork (GPL-3.0-or-later): an AI side withdraws alone from a war battle (war/battleai.js, DESIGN.md §6
// decision 151). A battle of three factions where one is beaten badly: it jumps out alone, the other two fight on and
// finish, and the result reaches the galaxy (its survivors kept, its losses lost, it leaves the planet as having left).
// The allied AI beside the commander withdrawing alone while the commander fights on, and the round trip: its
// survivors back in their own war fleets, none in the commander's. The same battle run twice ends the same. Real
// galaxy handoff (GalacticGame battleSetup, war/multiside.js), placement, the sim stepped in Node. Vanilla EaW/FoC
// types; SWR_TEST_MOD (or --mod) runs it on EaW Remake's. Runs headless.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { openGame } from './megfs.mjs';

let gameDir = fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url));
for (let up = new URL('../../../', import.meta.url); !existsSync(gameDir) && up.pathname.split('/').length > 3; up = new URL('../', up))
  gameDir = fileURLToPath(new URL('Star Wars Empire at War', up));
const modArg = process.argv.indexOf('--mod');
const MOD = (modArg > 0 && process.argv[modArg + 1]) || process.env.SWR_TEST_MOD || null;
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
const { setDiplomacy, setRelation } = await import('../public/js/game/galacticrelation.js');
const { Commander } = await import('../public/js/game/war/commander.js');
const { COMMANDER_SEAT } = await import('../public/js/game/war/battlecontrol.js');
const { placeCampaignBattle, battleResult } = await import('../public/js/game/campaignbattle.js');
const { spaceRetreat, campaignCheck } = await import('../public/js/game/spacecampaign.js');
const S = await import('../public/js/game/sim.js');
const { preloadModels } = await import('../public/js/model.js');
const { loadMap } = await import('../public/js/ted.js');
const { seedSim } = await import('../public/js/game/simrandom.js');
const { ConquestFleet } = await import('../public/js/game/spacefleet.js');
const { warBattleMap } = await import('../public/js/game/war/battlemap.js');
const { warBattleAI, warship, popOf } = await import('../public/js/game/war/battleai.js');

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
  MC = T('MC75_Cruiser_RA', 'Calamari_Cruiser'),
  NEB = T('Nebulon_B_Frigate'),
  UW1 = T('Vengeance_Frigate', 'EU_Vengeance_Destroyer'),
  UW2 = T('Kedalbe_Battleship', 'Crusader_Gunship', 'Vengeance_Frigate');
{
  const names = new Set(),
    seen = new Set();
  for (const t of [SD, VD, MC, NEB, UW1, UW2]) S.modelsForType(t, null, names, seen);
  await preloadModels([...names].filter(Boolean));
}
const nothing = new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => 0 : nothing), apply: () => undefined });
const data = await loadCampaignData(),
  campaign = [...data.campaigns.values()].find(c => c.list('Locations').length > 20 && !/sandbox/i.test(c.name));
const TICK = 1 / 30;
const countdown = p => db.faction(p.factionName)?.num('Space_Retreat_Countdown_Seconds', 10) ?? 10;

async function battle({ fleets, commander = null, battlefront, seed = 5 }) {
  const g = startingGalaxy(data, campaign);
  g.warNoGround = true; // a war galaxy (war/economy.js): every faction at the planet fights
  for (const p of g.players) if (p.faction === EMP) p.ai = 'SandboxHuman';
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
  g.diplomacy = {};
  setDiplomacy({});
  for (const [a, b] of [
    [EMP, REB],
    [EMP, UW],
    [REB, UW]
  ]) {
    setRelation(g, a, b, 1);
    setRelation(g, b, a, 1);
  }
  const fleet = (owner, types) => ({ owner, planet: pl.index, leg: null, path: [], dest: -1, units: types.map(type => ({ type, owner })) });
  const mine = commander ? fleet(EMP, commander) : null;
  g.fleets = [...(mine ? [mine] : []), ...fleets.map(([o, t]) => fleet(o, t))];
  stampIds(g);
  g.warSandbox = mine
    ? { commander: { faction: EMP, credits: 0, nids: mine.units.map(u => u.nid), flagship: SD.name, timer: 0, lost: null } }
    : {};
  const retreated = [];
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
  game.commander = mine ? new Commander(game) : null;
  const setup = game.battleSetup(),
    cb = setup.campaign;
  const map = warBattleMap(await loadMap(pl.type.str('Space_Tactical_Map').trim()), setup);
  S.resetEntityIds();
  seedSim(seed);
  const w = new S.World({ scene: new THREE.Scene(), fx: nothing, audio: nothing, map });
  w.modelOpts = { headless: true };
  w.artReady = () => true;
  w.fog = false;
  w.campaign = true;
  const teams = setup.teamFactions.map((f, i) => w.addTeam(new S.Team(i, f)));
  if (!mine) for (const p of setup.players) p.human = false; // an all-AI battle
  setup.players.forEach((p, i) =>
    w.addPlayer(new S.Player(i, teams[p.team], { human: !!p.human, credits: 0, difficulty: p.difficulty, faction: p.faction }))
  );
  const typed = list => list.map(u => ({ ...u, type: db.type(u.type) }));
  for (const k of ['attacker', 'defender']) cb[k].units = typed(cb[k].units);
  for (const s of cb.warSides || []) s.units = typed(s.units);
  if (battlefront) w.conquestFleet = new ConquestFleet(w);
  const book = placeCampaignBattle(w, map, teams, cb);
  book.called = new Map();
  const won = [];
  const victory = { winner: null, request: (team, type) => (won.push({ team, type }), (victory.winner = team)) };
  const host = {
    world: w,
    setup: { campaign: cb },
    campaignBook: book,
    human: null,
    audio: { play() {} },
    tacticalVictory: victory,
    over: false
  };
  spaceRetreat(host, cb);
  await w.paths.deterministic();
  const ai = warBattleAI(w, setup);
  const run = seconds => {
    let fillAt = 0;
    for (let i = 0; i < seconds * 30; i++) {
      w.update(TICK);
      if (w.conquestFleet && w.time - fillAt >= 0.6) {
        fillAt = w.time;
        for (const t of w.teams) if (!t.mapSide) w.conquestFleet.fill(t, book.anchors[t.id]);
      }
      ai.step();
      w.retreat.step(TICK);
    }
  };
  const ships = p => w.units.filter(u => u.player === p && warship(u));
  // loses p's ships, the biggest first, until the AI withdraws it (or nothing is left to lose but one)
  const beat = (p, keep = 1) => {
    for (let i = 0; i < 200; i++) {
      ai.pass();
      if (ai.retreats.some(r => r.kind === 'withdraw' && r.players.includes(p.id))) return true;
      const list = ships(p).sort((a, b) => popOf(b.type) - popOf(a.type) || a.id - b.id);
      if (list.length <= keep) return false;
      w.kill(list[0], null);
      w.update(TICK);
    }
    return false;
  };
  return { g, game, setup, cb, w, book, ai, run, ships, beat, retreated, won, victory, host, teams, mine };
}

// ---- three sides: the Underworld withdraws alone, the Empire and the Rebels fight on ------------------------------
async function threeSides(battlefront) {
  const B = await battle({
    battlefront,
    fleets: [
      [EMP, [SD, SD, VD, VD]],
      [REB, [MC, MC, NEB, NEB]],
      [UW, [UW1, UW1, UW2, UW2]]
    ]
  });
  const { w, cb, ai, run, ships, beat, book } = B;
  assert(cb.warSides?.length === 1, 'a battle of three sides');
  const uw = w.players.find(p => p.factionName === UW && p.id >= 0),
    reb = w.players.find(p => p.factionName === REB && p.id >= 0),
    emp = w.players.find(p => p.factionName === EMP && p.id >= 0);
  run(31); // everyone in, and past the engine's 30 s before any retreat
  assert(!ai.retreats.length, 'nobody leaves an even battle');
  const before = ships(uw).length;
  assert(beat(uw, 2), 'the Underworld withdraws once beaten badly');
  const W = ai.withdrawals.find(x => x.player === uw);
  assert(W && W.list.length, 'its ships are on their way out');
  const going = W.list.slice();
  assert(!w.retreat.active, "the engine's retreat (which ends the battle) is not used");
  assert(uw.warWithdrawn && !ai.players().includes(uw), 'the war AI no longer runs it');
  const lostBefore = before - ships(uw).length;
  run(countdown(uw) + 10); // the faction's retreat countdown, then the jump
  assert(W.done, 'the withdrawal finished');
  for (const e of going) assert(e.dead && (e.retreated || !w.units.includes(e) || e.dead), 'gone from the field');
  const out = going.filter(e => e.retreated);
  assert(out.length, 'ships jumped out');
  for (const e of out) assert(e.retreated && e.dead, 'a jumped ship left as retreated');
  campaignCheck(B.host);
  assert.equal(B.victory.winner, null, 'the battle goes on between the other two');
  // the Rebels lose the rest; the Empire is left standing
  for (const u of w.units.filter(u => u.player === reb && !u.dead && (u.isMobile || u.isStation))) w.kill(u, null);
  for (const q of w.squads.filter(q => q.player === reb && !q.dead)) q.dead = true;
  for (const p of [reb]) {
    p.reinforcements.length = 0;
    p.aiPool = [];
  }
  run(1);
  campaignCheck(B.host);
  assert.equal(B.victory.winner, w.teams[cb.defender.team], 'the Empire wins once the Rebels are gone');
  const result = battleResult(w, book, cb, cb.defender.team);
  assert.equal(result.warWinner, EMP);
  const gidOf = e => [...book.entity].find(([, x]) => x === e)?.[0];
  for (const e of out) {
    const gid = gidOf(e);
    if (gid) assert(result.alive.includes(gid), 'a ship that withdrew survives');
  }
  const uwGids = cb.warSides[0].units.map(u => u.gid);
  const deadUW = uwGids.filter(gid => {
    const e = book.entity.get(gid);
    return e && e.dead && !e.retreated;
  });
  for (const gid of deadUW) assert(!result.alive.includes(gid), 'an Underworld ship lost before it left is lost');
  // the galaxy: losses gone, survivors kept, the Underworld leaves the planet as the Rebels do, the Empire holds it
  B.retreated.length = 0;
  GalacticGame.prototype.applyResult.call(B.game, { mode: 'space', ...result, sides: B.setup.teamFactions.slice(), victoryType: 11 });
  const uwLeft = B.g.fleets.filter(f => f.owner === UW).flatMap(f => f.units.filter(u => !u.dead));
  assert.equal(uwLeft.length, uwGids.length - deadUW.length, 'the Underworld keeps what jumped out');
  assert(uwLeft.length > 0);
  assert(B.retreated.includes(UW), 'the Underworld leaves the planet: it left the battle');
  assert(!B.retreated.includes(EMP), 'the winner holds the orbit');
  console.log(
    `ok   ${battlefront ? 'Battlefront' : 'RTS'}: three sides, the Underworld withdraws alone (${lostBefore} lost, ${out.length} out), the others finish, the galaxy keeps ${uwLeft.length}`
  );
  return w.units.map(u => `${u.type.name}:${u.dead ? 'x' : Math.round(u.x) + ',' + Math.round(u.y)}:${u.retreated ? 'r' : ''}`).join('|');
}
const a = await threeSides(false);
const b = await threeSides(false);
assert.equal(a, b, 'the same battle withdraws the same way (deterministic)');
console.log('ok   deterministic: the same battle run twice ends the same');
await threeSides(true);

// ---- the allied AI beside the commander withdraws alone; the commander fights on -----------------------------------
{
  const B = await battle({
    battlefront: true,
    commander: [VD, VD],
    fleets: [
      [EMP, [SD, SD, VD, VD]],
      [REB, MOD ? [MC, MC, MC, MC, MC, MC, NEB, NEB, NEB, NEB] : [MC, MC, MC, MC, NEB, NEB, NEB, NEB]]
    ]
  });
  const { w, cb, ai, run, ships, beat, book, g, game, mine } = B;
  const wc = cb.warControl;
  assert(wc && !cb.warSides, 'two sides, with the allied AI beside the commander');
  const human = w.players[wc.seats[COMMANDER_SEAT]],
    ally = w.players[wc.ai];
  run(31);
  const own = ships(human);
  assert(own.length, 'the commander has ships');
  assert(beat(ally, 1), 'the allied AI withdraws once its part is beaten badly');
  assert(!w.retreat.active, "the side isn't retreated: the player fights on");
  const W = ai.withdrawals.find(x => x.player === ally),
    going = W.list.slice();
  run(countdown(ally) + 10);
  assert(W.done);
  const out = going.filter(e => e.retreated);
  assert(out.length, "the allied AI's ships jumped out");
  for (const u of own) assert(!u.retreated && !u.warGroup && !u.holdFire, "the commander's ships stay and fight, untouched");
  campaignCheck(B.host);
  assert.equal(B.victory.winner, null, 'the battle goes on');
  // the side wins later: the round trip to the galaxy
  const result = battleResult(w, book, cb, wc.team);
  const gidOf = e => [...book.entity].find(([, x]) => x === e)?.[0];
  for (const e of out) if (gidOf(e)) assert(result.alive.includes(gidOf(e)), 'an allied ship that withdrew survives');
  const recordOf = gid => {
    const [fi, ui] = gid.split(':').map(Number);
    return g.fleets[fi].units[ui];
  };
  const commanderNids = new Set(mine.units.map(u => u.nid)),
    outNids = new Set(
      out
        .map(gidOf)
        .filter(Boolean)
        .map(gid => recordOf(gid).nid)
    );
  assert(outNids.size, 'withdrawn ships of the placed roster');
  const g2 = startingGalaxy(data, campaign);
  applyGalaxy(g2, JSON.parse(JSON.stringify(cb.galaxy)));
  const after = Object.create(game);
  Object.assign(after, { galaxy: g2, commander: null, fleetViews: new Map(), scene: { remove() {} } });
  GalacticGame.prototype.mergeFleets.call(after);
  after.commander = new Commander(after);
  GalacticGame.prototype.applyResult.call(after, { mode: 'space', ...result, sides: B.setup.teamFactions.slice(), victoryType: 11 });
  after.commander.update(0);
  const live = g2.fleets.flatMap(f => f.units.map(u => [u, f])).filter(([u]) => !u.dead);
  for (const n of outNids) {
    const hit = live.find(([u]) => u.nid === n);
    assert(hit, 'a withdrawn allied ship is back in the galaxy');
    assert(!after.commander.isFleet(hit[1]), "and not in the commander's fleet");
    assert.equal(hit[1].owner, EMP);
  }
  for (const f of after.commander.fleets())
    for (const u of f.units) assert(commanderNids.has(u.nid), "only the commander's ships in its fleet");
  console.log(`ok   the allied AI withdraws alone (${out.length} out), the commander fights on, its survivors return to their own fleets`);
}

// ---- a beaten side down to fighters it can't take home gives up, and the battle ends --------------------------------
{
  const B = await battle({
    battlefront: true,
    fleets: [
      [EMP, [SD, VD]],
      [REB, [NEB, NEB]]
    ]
  });
  const { w, cb, ai, run, book } = B,
    reb = w.players.find(p => p.factionName === REB && p.id >= 0);
  ai.mayWithdraw = () => false;
  w.retreat.canRetreat = () => 1; // as for the pirates
  run(5);
  const wing = [...db.types.values()].find(t => t.list('Squadron_Units').some(n => db.type(n)?.behaviors().has('FIGHTER_LOCOMOTOR')));
  assert(wing, 'a fighter squadron');
  w.spawn(wing, reb, reb.spawn?.x ?? 0, reb.spawn?.y ?? 0);
  for (const p of w.players) if (p.team === reb.team) [p.reinforcements.length, p.aiPool] = [0, []];
  for (const u of w.units.filter(u => u.player.team === reb.team && !u.dead && !u.isFighter && !u.squad)) w.kill(u, null);
  const flying = () => w.squads.filter(q => !q.dead && q.player.team === reb.team);
  const strengthOf = ai.strengthOf; // first as the stronger side: they stay
  ai.strengthOf = list => strengthOf.call(ai, list) + (list.includes(reb) ? 1e9 : 0);
  for (const p of w.players) p.noFire = true;
  for (const u of w.units) u.holdFire = true;
  run(2);
  assert(flying().length, 'only fighters are left');
  campaignCheck(B.host);
  assert.equal(B.victory.winner, null, 'they fight on for now');
  run(ai.k.stranded + 3);
  const gaveUp = () => ai.retreats.some(r => r.kind === 'gaveUp');
  assert(!gaveUp(), 'fighters that are winning never give up');
  ai.strengthOf = strengthOf;
  run(2);
  run(ai.k.stranded + 3);
  assert(gaveUp(), 'and then give up');
  assert.equal(flying().length, 0, 'all of them');
  campaignCheck(B.host);
  assert.equal(B.victory.winner, w.teams[cb.defender.team], 'the battle ends');
  console.log('ok   the last fighters of a beaten side that may not retreat give up, and the battle ends');
}

// ---- what a withdrawing side's carriers launch meanwhile goes too, and what is left of it all the same gives up ------
{
  const B = await battle({
    battlefront: true,
    fleets: [
      [EMP, [SD, VD]],
      [REB, [NEB, NEB]]
    ]
  });
  const { w, ai, run } = B,
    reb = w.players.find(p => p.factionName === REB && p.id >= 0),
    wing = [...db.types.values()].find(t =>
      t.list('Squadron_Units').some(n => db.type(n)?.behaviors().has('FIGHTER_LOCOMOTOR') && db.type(n).bool('Hyperspace'))
    ),
    flying = () => w.squads.filter(q => !q.dead && q.player.team === reb.team),
    launch = () => w.spawn(wing, reb, reb.spawn?.x ?? 0, reb.spawn?.y ?? 0);
  assert(wing, 'a fighter squadron that can jump');
  run(5);
  for (const p of w.players) p.noFire = true;
  for (const u of w.units) u.holdFire = true;
  ai.withdraw([reb]);
  const W = ai.withdrawals.at(-1);
  run(1);
  launch(); // during the countdown
  assert(!W.done && flying().length, 'launched while the fleet gets ready');
  for (let i = 0; i < 90 && !W.done; i++) run(1);
  assert(W.done, 'the fleet is away');
  assert.equal(flying().length, 0, 'and its fighters with it');
  // one that stays all the same, with ships waiting outside
  launch();
  reb.reinforcements.push(NEB);
  run(ai.k.stranded + 5);
  assert.equal(flying().length, 0, 'a withdrawn side does not hold the battle with a last squadron');
  // a free seat of a hosted war is nobody's; one whose own craft fight on is
  launch();
  const seat = Object.assign(Object.create(reb), { id: 98, human: true, reinforcements: [], warWithdrawn: false }),
    T = ai.teams.get(reb.team),
    teams = w.teams.filter(t => !t.mapSide);
  T.stranded = null;
  reb.team.players.push(seat);
  w.warControls = [];
  ai.stranded(reb.team, teams, true);
  assert.notEqual(T.stranded, null, 'a free seat does not hold the battle');
  const q = flying()[0];
  q.player = seat;
  ai.stranded(reb.team, teams, true);
  assert.equal(T.stranded, null, "a commander's own last fighters fight on");
  console.log('ok   fighters launched while a side gets ready leave with it; what is left of it gives up');
}

// ---- a side of nothing but craft, with more of them in reserve, leaves a stronger one (decision 333) -------------------
{
  const B = await battle({
    battlefront: true,
    fleets: [
      [EMP, [SD, VD]],
      [REB, [NEB, NEB]]
    ]
  });
  const { w, ai, run } = B,
    reb = w.players.find(p => p.factionName === REB && p.id >= 0),
    wing = [...db.types.values()].find(t => t.list('Squadron_Units').some(n => db.type(n)?.behaviors().has('FIGHTER_LOCOMOTOR')));
  ai.mayWithdraw = () => false;
  w.retreat.canRetreat = () => 1;
  run(5);
  w.spawn(wing, reb, reb.spawn?.x ?? 0, reb.spawn?.y ?? 0);
  for (const p of w.players) if (p.team === reb.team) [p.reinforcements.length, p.aiPool] = [0, []];
  for (const u of w.units.filter(u => u.player.team === reb.team && !u.dead && !u.isFighter && !u.squad)) w.kill(u, null);
  for (const p of w.players) p.noFire = true;
  for (const u of w.units) u.holdFire = true;
  const T = ai.teams.get(reb.team),
    flying = () => w.squads.some(q => !q.dead && q.player.team === reb.team);
  reb.reinforcements.push(wing);
  T.peak = 0; // (so that it hasn't "lost" anything: decision 138 alone would leave it there for good)
  ai.parts.clear();
  run(ai.k.craftOnly - 10);
  assert(flying() && !ai.retreats.length, 'they fight on for a while');
  run(ai.k.stranded + 25);
  assert(!flying(), 'then go, whatever waits');
  assert(reb.warWithdrawn, 'and what waits stays away');
  console.log('ok   a side of nothing but fighters leaves, its waiting squadrons too');
}

console.log(`PASS: war battle AI withdraws alone${MOD ? ' (Remake)' : ''}`);
process.exit(0);
