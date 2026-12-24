// Galactic War fork (GPL-3.0-or-later): auto command (war/battleai.js setAuto, commands.js 'warAuto', DESIGN.md §6
// decision 160). A war battle with the commander's fleet, an allied AI part beside it and the Rebels, stepped in Node:
// the toggle puts the commander's ships but the piloted one, and the squadrons they launch, in one group around the
// piloted ship and hands them all back idle; a manual order hands one ship back until the next toggle; the ally's
// ships are never included; they engage what comes near the player and hit the player's target; two runs match.
// Vanilla EaW types; SWR_TEST_MOD (or --mod) runs it on EaW Remake's. Runs headless.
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
const { loadCampaignData, startingGalaxy, stampIds } = await import('../public/js/game/galaxy.js');
const { GalacticGame } = await import('../public/js/game/galactic.js');
const { Commander } = await import('../public/js/game/war/commander.js');
const { placeCampaignBattle, battleResult } = await import('../public/js/game/campaignbattle.js');
const { spaceRetreat } = await import('../public/js/game/spacecampaign.js');
const S = await import('../public/js/game/sim.js');
const { warCraftSpeedFor } = await import('../public/js/game/war/craftspeed.js');
const { preloadModels } = await import('../public/js/model.js');
const { loadMap } = await import('../public/js/ted.js');
const { seedSim } = await import('../public/js/game/simrandom.js');
const { ConquestFleet, SpaceDirector } = await import('../public/js/game/spacefleet.js');
const { warBattleMap, WAR_MAP_SCALE } = await import('../public/js/game/war/battlemap.js');
const B = await import('../public/js/game/war/battleai.js');
const { BATTLE_AI, WarBattleAI, warBattleAI, chooseTarget, enemyGroups, groupShare, shouldRetreat, popOf, rankOf, isMegaType } = B;

const { execute } = await import('../public/js/game/commands.js');

// ---- real battles --------------------------------------------------------------------------------------------------
const T = n => {
  const t = db.type(n);
  assert(t, n);
  return t;
};
const pick = (...names) => names.map(n => db.type(n)).find(Boolean);
const SD = T('Star_Destroyer'),
  VD = T('Victory_Destroyer'),
  TARTAN = T('Tartan_Patrol_Cruiser'),
  MC = pick('MC75_Cruiser_RA', 'Calamari_Cruiser'),
  NEB = T('Nebulon_B_Frigate'),
  HERO = pick('Accuser_Star_Destroyer'),
  MEGA = MOD ? db.type('Executor_Star_Dreadnought') : null;
assert(MC && HERO);
assert.equal(rankOf({ type: HERO, sizeClass: S.sizeClass(HERO) }), 2, 'a hero capital ship ranks above a capital');
if (MEGA) assert(isMegaType(MEGA));
{
  const names = new Set(),
    seen = new Set();
  for (const t of [SD, VD, TARTAN, MC, NEB, HERO, MEGA].filter(Boolean)) S.modelsForType(t, null, names, seen);
  await preloadModels([...names].filter(Boolean));
}
const nothing = new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => 0 : nothing), apply: () => undefined });
const data = await loadCampaignData(),
  campaign = [...data.campaigns.values()].find(c => c.list('Locations').length > 20 && !/sandbox/i.test(c.name));
const fill = (types, pop) => {
  const out = [];
  for (let i = 0; out.reduce((n, t) => n + popOf(t), 0) < pop; i++) out.push(types[i % types.length]);
  return out;
};
const OVER = MOD ? 300 : 40; // above the cap (Remake 200, vanilla 20): part of each side waits in reserve

async function battle({ empire, rebels, commander = null, battlefront, seed = 11 }) {
  const g = startingGalaxy(data, campaign);
  for (const p of g.players) if (p.faction === 'Empire') p.ai = 'SandboxHuman';
  const pl = g.planets.find(p => !p.background && p.type.str('Space_Tactical_Map').trim());
  Object.assign(pl, { owner: 'Empire', station: null, stationOwner: null, orbitalStructures: [] });
  const fleet = (owner, types) => ({ owner, planet: pl.index, leg: null, path: [], dest: -1, units: types.map(type => ({ type, owner })) });
  const mine = commander ? fleet('Empire', commander) : null;
  g.fleets = [...(mine ? [mine] : []), fleet('Empire', empire), fleet('Rebel', rebels)];
  stampIds(g);
  g.warSandbox = mine
    ? { commander: { faction: 'Empire', credits: 0, nids: mine.units.map(u => u.nid), flagship: SD.name, timer: 0, lost: null } }
    : {};
  const game = {
    galaxy: g,
    me: 'Empire',
    setup: { difficulty: 'medium' },
    data,
    battle: { p: pl.index, attacker: 'Rebel', defender: 'Empire', mode: 'space' },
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
  game.commander = mine ? new Commander(game) : null;
  const setup = game.battleSetup(),
    cb = setup.campaign;
  const map = warBattleMap(await loadMap(pl.type.str('Space_Tactical_Map').trim()), setup);
  S.resetEntityIds();
  seedSim(seed);
  const w = new S.World({ scene: new THREE.Scene(), fx: nothing, audio: nothing, map });
  w.modelOpts = { headless: true };
  w.warCraft = warCraftSpeedFor(setup, S.sizeClass); // as main.js sets it (war/craftspeed.js, decision 170)
  w.artReady = () => true;
  w.fog = false;
  w.campaign = true;
  const teams = setup.teamFactions.map((f, i) => w.addTeam(new S.Team(i, f)));
  // with no commander the battle is all AI (as the war server would host it): nobody is human
  if (!mine) for (const p of setup.players) p.human = false;
  setup.players.forEach((p, i) =>
    w.addPlayer(new S.Player(i, teams[p.team], { human: !!p.human, credits: 0, difficulty: p.difficulty, faction: p.faction }))
  );
  for (const k of ['attacker', 'defender']) cb[k].units = cb[k].units.map(u => ({ ...u, type: db.type(u.type) }));
  if (battlefront) w.conquestFleet = new ConquestFleet(w);
  const book = placeCampaignBattle(w, map, teams, cb);
  book.called = new Map();
  w.onEvent = (kind, e) => {
    if (kind !== 'built' || !e?.entity) return;
    const id = e.player.team.id;
    if (!book.called.has(id)) book.called.set(id, []);
    book.called.get(id).push(e.entity);
  };
  const won = [];
  const R = spaceRetreat(
    {
      world: w,
      setup: { campaign: cb },
      human: null,
      audio: { play() {} },
      tacticalVictory: { request: (team, type) => won.push({ team, type }) }
    },
    cb
  );
  await w.paths.deterministic();
  const ai = warBattleAI(w, setup);
  assert(ai instanceof WarBattleAI, 'a war battle gets the war battle AI');
  return { g, game, setup, cb, w, book, R, ai, won, map, teams };
}

const TICK = 1 / 30;
const step = (D, seconds) => {
  for (let i = 0; i < seconds * 30; i++) {
    D.w.update(TICK);
    D.ai.step();
    D.R.step(TICK);
  }
};
const craftOf = (w, p) =>
  w.squads.filter(
    q => !q.dead && q.player === p && q.fighters.some(f => !f.dead && f.isFighter && !/CORVETTE|FRIGATE|CAPITAL|SUPER/.test(f.sizeClass))
  );

async function scene(seed = 11) {
  const D = await battle({
    commander: [SD, SD, VD, VD, VD],
    empire: fill([SD, VD], MOD ? 60 : 12),
    rebels: fill([MC, NEB], MOD ? 80 : 16),
    battlefront: false,
    seed
  });
  const { w, cb } = D;
  const wc = cb.warControl;
  assert(wc, 'a commander battle with an allied AI part');
  D.human = w.players[wc.seats.commander];
  D.ally = w.players[wc.ai];
  step(D, 10); // in from hyperspace, squadrons out
  return D;
}

const D = await scene();
const { w, ai, human, ally } = D;
const own = () => w.units.filter(u => u.player === human && !u.dead && B.warship(u) && !u.hyper);
// the piloted ship: the commander drives one directly (RTS direct control, spacebattlehooks.js applyDirect)
const flown = own().sort((a, b) => b.maxHealth - a.maxHealth || a.id - b.id)[0];
flown.direct = { turn: 0, throttle: 0, firing: false, spot: { x: flown.x, y: flown.y, z: 0 }, target: null, tid: 0 };
const before = new Map(own().map(u => [u, u.order]));
step(D, 3);
for (const u of own()) assert(!u.warGroup, "auto command is off until toggled: the commander's ships are theirs");

// on: every other ship of the commander's and their squadrons in one group around the flown ship
assert.deepEqual(execute(w, ally, { c: 'warAuto', on: true }), { why: 'Only a commander has auto command' }, 'an AI player has none');
assert.deepEqual(execute(w, human, { c: 'warAuto', on: true }), { ok: true });
step(D, 2);
const A = ai.auto.get(human);
assert(A?.group, 'auto command forms a group');
assert.equal(A.group.main, flown, 'the group forms on the piloted ship');
assert(A.group.piloted && !flown.warGroup && !A.taken.has(flown), 'the piloted ship is never taken');
const others = own().filter(u => u !== flown);
assert(others.length >= 3);
for (const u of others) assert(u.warGroup === A.group && u.held && u.noAI, `${u.type.name} is under auto command`);
const mine = craftOf(w, human).filter(q => !q.hyper);
assert(mine.length, 'the commander has squadrons out');
for (const q of mine) assert(q.warGroup === A.group, `${q.type.name} is under auto command`);
for (const e of [...w.units, ...w.squads].filter(e => e.player === ally))
  assert(e.warGroup !== A.group, "an ally's ship is never under auto command");
assert(![...A.taken].some(e => e.player !== human), "the ally's ships are never included");
assert(
  !ai.sides.get(ally)?.groups.some(g => [g.main, ...g.members].some(u => u.player === human)),
  "and the ally's groups hold none of the commander's"
);
console.log(`ok   auto command on: ${others.length} ships and ${mine.length} squadrons in one group around ${flown.type.name}`);

// with nothing near, they stay with the player and take on the player's target
{
  const rebel = w.players.find(p => p.factionName === 'Rebel' && p.id >= 0);
  const prey = w.units
    .filter(u => u.player === rebel && !u.dead && B.warship(u))
    .sort((a, b) => (a.x - flown.x) ** 2 + (a.y - flown.y) ** 2 - ((b.x - flown.x) ** 2 + (b.y - flown.y) ** 2) || a.id - b.id)[0];
  assert(prey);
  flown.direct.target = prey;
  step(D, 2);
  const c = A.group.choice;
  if (c.kind === 'engage' && c.C.ships.includes(prey) && c.C.ships.length === 1) {
    const near = others.filter(u => (u.x - flown.x) ** 2 + (u.y - flown.y) ** 2 <= ai.k.keep ** 2);
    assert(
      near.every(u => (u.order.kind === 'attack' && u.order.target === prey) || (u.order.warForm && u.target === prey)),
      "ships with the player attack the player's target"
    );
    console.log(`ok   no enemy near the player: ${near.length} ships attack the player's target ${prey.type.name}`);
  } else {
    assert.equal(c.kind, 'engage', 'an enemy near the player comes first');
    console.log(`ok   an enemy group is near the player: auto command engages it first`);
  }
  if (S.sizeClass(prey.type) === 'CAPITAL' || prey.isStation)
    assert.equal(A.group.strike, prey, "bombers are sent at the player's capital target");
}

// formation (decision 199): under way they keep a place of their own beside the player, on both sides
{
  flown.direct.target = null;
  const foes = w.units.filter(u => u.player?.id >= 0 && u.player.team !== human.team && !u.dead);
  const was = foes.map(u => [u, u.x, u.y]);
  for (const u of foes) Object.assign(u, { x: w.max.x - 100, y: w.max.y - 100, route: null });
  Object.assign(flown, { x: w.min.x + 6000, y: (w.min.y + w.max.y) / 2, heading: 0 });
  others.forEach((u, i) => Object.assign(u, { x: flown.x - 800, y: flown.y + (i - 1) * 700, heading: 0, route: null }));
  flown.direct.throttle = 0.6;
  step(D, 40);
  const live = others.filter(u => !u.dead && u.warGroup === A.group && u.order.warForm);
  assert(live.length >= 2, 'they hold places in the formation');
  const places = live.map(u => ({ side: u.y - flown.y, off: Math.hypot(u.x - u.order.x, u.y - u.order.y), v: u.speed }));
  assert(places.some(p => p.side > 100) && places.some(p => p.side < -100), 'on both sides');
  assert(new Set(live.map(u => Math.round(u.order.x) + ',' + Math.round(u.order.y))).size === live.length, 'each its own');
  console.log(
    `ok   in formation: ${places.map(p => Math.round(p.side) + ' aside, ' + Math.round(p.off) + ' off its place, speed ' + Math.round(p.v)).join('; ')} (flagship ${Math.round(flown.speed)})`
  );
  flown.direct.throttle = 0;
  for (const [u, x, y] of was) if (!u.dead) Object.assign(u, { x, y, route: null });
}

// a manual order hands one ship back until auto command is toggled again
{
  const u = others[0];
  const r = execute(w, human, { c: 'move', u: [u.id], x: u.x + 500, y: u.y });
  assert.deepEqual(r, {});
  assert(!u.warGroup && !A.taken.has(u) && A.manual.has(u), 'the ordered ship is handed back');
  assert.equal(u.order.kind, 'move', 'and takes its order');
  step(D, 3);
  assert(!u.warGroup, "it stays the commander's while auto command is on");
  assert(
    others.slice(1).every(v => v.dead || v.warGroup === A.group),
    'the others stay under auto command'
  );
  console.log('ok   a manual order hands that ship back; the rest stay under auto command');
}

// off: everything handed back idle
{
  const taken = [...A.taken];
  assert.deepEqual(execute(w, human, { c: 'warAuto', on: false }), { ok: true });
  assert(!ai.auto.has(human));
  for (const e of taken) assert(e.dead || (!e.warGroup && !e.held && e.order.kind === 'idle'), `${e.type.name} is handed back idle`);
  step(D, 2);
  assert(!own().some(u => u.warGroup) && !craftOf(w, human).some(q => q.warGroup), 'nothing is taken while it is off');
  // on again: the ship handed back by its order rejoins
  execute(w, human, { c: 'warAuto', on: true });
  step(D, 2);
  assert(others[0].dead || others[0].warGroup === ai.auto.get(human).group, 'toggling again takes the hand-ordered ship back');
  execute(w, human, { c: 'warAuto', on: false });
  console.log(`ok   auto command off hands ${taken.length} ships and squadrons back idle; on again retakes them all`);
}

// the same battle twice
{
  const sig = async () => {
    const E = await scene(5);
    const me = E.human;
    const f = E.w.units
      .filter(u => u.player === me && !u.dead && B.warship(u) && !u.hyper)
      .sort((a, b) => b.maxHealth - a.maxHealth || a.id - b.id)[0];
    f.direct = { turn: 0, throttle: 0, firing: false, spot: { x: f.x, y: f.y, z: 0 }, target: null, tid: 0 };
    execute(E.w, me, { c: 'warAuto', on: true });
    step(E, 30);
    return JSON.stringify(
      [...E.w.units, ...E.w.squads]
        .filter(e => e.player === me)
        .map(e => [e.id, e.dead, e.order?.kind, e.order?.target?.id ?? null, !!e.warGroup, Math.round(e.x ?? 0)])
    );
  };
  assert.equal(await sig(), await sig(), 'auto command runs the same twice');
  console.log('ok   deterministic');
}
console.log(`PASS: war battle AI auto command${MOD ? ' (Remake)' : ''}`);
process.exit(0);
