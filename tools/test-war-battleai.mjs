// Galactic War fork (GPL-3.0-or-later): the war tactical-battle AI (war/battleai.js, DESIGN.md §6 decisions 135 to 141).
// Pure checks of the priority ladders, closest threat, group sizing and the retreat rule; then real battles placed
// from a galaxy (GalacticGame battleSetup, placeCampaignBattle) and stepped in Node: groups around the right main
// ship, a fleet bigger than the cap with its reserve called in and joining groups (Battlefront's ConquestFleet and
// the RTS path), a mega ship anchoring groups (Remake only), the retreat at its thresholds through the engine's
// retreat and its result, the allied AI never touching the commander's ships, and the step cost. Vanilla EaW types;
// SWR_TEST_MOD (or --mod) runs it on EaW Remake's. Runs headless.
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

// ---- pure: sizing, the retreat rule, the ladders, closest threat -------------------------------------------------
{
  assert.deepEqual(groupShare(20), { count: 1, share: 30 }, 'a small fleet is one group');
  assert.deepEqual(groupShare(100), { count: 2, share: 50 });
  const big = groupShare(266);
  assert.equal(big.count, 5);
  assert(big.share >= 30 && big.share <= 60, 'groups hold 30 to 60');
  assert(shouldRetreat(39, 100, 0.34), 'below 40% with a third lost');
  assert(!shouldRetreat(41, 100, 0.5), 'not above 40%');
  assert(!shouldRetreat(10, 100, 0.3), 'not before a third is lost');
  assert(!shouldRetreat(0, 0, 1), 'no enemies, no retreat');
  console.log('ok   group sizing and the retreat rule');
}
{
  let id = 1;
  const team = n => ({ n }),
    T = pop => ({
      has: () => false,
      num: (k, d) => (k === 'Population_Value' ? pop : d),
      categories: () => new Set(),
      name: 'X',
      bool: () => false
    }),
    ship = (t, x, y, pop = 10) => ({ id: id++, x, y, type: T(pop), player: { team: t } });
  const me = team(0),
    t1 = team(1),
    t2 = team(2);
  const main = ship(me, 0, 0, 20),
    g = { main },
    r = 4000;
  const near = ship(t1, 3000, 0),
    far = ship(t1, 12000, 0),
    station = { id: id++, x: 20000, y: 0 };
  const ctx = (enemies, more = {}) => ({ enemies: enemyGroups(enemies, 2500), stations: [], distressed: [], defending: false, r, ...more });
  // attacking: an enemy group in the radius > enemy stations > any other enemy group
  let c = chooseTarget(g, ctx([near, far], { stations: [station] }));
  assert.equal(c.kind, 'engage');
  assert.equal(c.ship, near);
  c = chooseTarget(g, ctx([far], { stations: [station] }));
  assert.equal(c.kind, 'station', 'attacking: the station before a group out of reach');
  assert.equal(c.unit, station);
  c = chooseTarget(g, ctx([far]));
  assert.equal(c.kind, 'chase');
  assert.equal(c.ship, far);
  // decision 370: with nothing else left, whoever they are, the nearest structure that holds the enemy side up
  const yard = { id: id++, x: 9000, y: 0 },
    post = { id: id++, x: -5000, y: 0 };
  for (const defending of [false, true]) {
    c = chooseTarget(g, ctx([], { remains: [yard, post], defending }));
    assert.deepEqual([c.kind, c.unit], ['station', post], 'the nearest leftover');
    assert.equal(chooseTarget(g, ctx([], { defending })).kind, 'none');
    assert.notEqual(chooseTarget(g, ctx([far], { remains: [post], defending })).unit, post, 'never before a ship');
  }
  // defending: an enemy group in the radius > a station in distress (when not in combat) > the largest enemy group
  const mine = { id: id++, x: -9000, y: 0 };
  c = chooseTarget(g, ctx([near, far], { defending: true, distressed: [mine] }));
  assert.equal(c.kind, 'engage', 'defending: in combat it fights, whatever station calls');
  c = chooseTarget(g, ctx([far], { defending: true, distressed: [mine] }));
  assert.equal(c.kind, 'assist');
  assert.equal(c.unit, mine);
  const small = ship(t1, 9000, 0, 6),
    large = [ship(t1, 30000, 0, 25), ship(t1, 30500, 0, 25)];
  c = chooseTarget(g, ctx([small, ...large], { defending: true }));
  assert.equal(c.kind, 'intercept');
  assert(large.includes(c.ship), 'intercept the largest enemy group, not the nearest');
  // closest threat (decision 140), any side, three sides included (decision 128)
  const a = ship(t1, 3500, 0),
    b = ship(t2, 0, 2000);
  c = chooseTarget(g, ctx([a, b]));
  assert.equal(c.ship, b, "the nearest enemy group, whoever's");
  c = chooseTarget(g, ctx([ship(t2, 0, 3900), ship(t1, -3800, 0)]));
  assert.equal(c.ship.player.team, t1);
  // a mega ship's layer: defend it first, push with it, close up when out of its reach
  const M = ship(me, 0, 0, 100),
    member = ship(me, 2000, 0, 20),
    G = { main: member, anchor: { main: M } };
  const byMega = ship(t1, -3000, 0),
    byGroup = ship(t1, 5500, 0);
  c = chooseTarget(G, ctx([byMega, byGroup]));
  assert.equal(c.ship, byMega, 'a threat to the mega ship first');
  c = chooseTarget(G, ctx([far], { anchorChoice: { kind: 'station', unit: station } }));
  assert.equal(c.kind, 'push');
  assert.equal(c.was, 'station', 'pushes with the mega ship');
  member.x = 6000;
  c = chooseTarget(G, ctx([far]));
  assert.equal(c.kind, 'close', 'out of the mega ship reach: close up');
  assert.equal(c.unit, M);
  console.log('ok   the attacker and defender ladders, closest threat on three sides, the mega layer');
}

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

async function battle({ empire, rebels, commander = null, battlefront }) {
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
  seedSim(11);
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
// steps the battle as main.js does (the sim, Battlefront's reserve calls, the AI on its tick) and checks after every
// pass that arrivals top up groups before they form new ones
function run(B, seconds, check = () => {}) {
  const { w, book, ai } = B;
  let fillAt = 0;
  for (let i = 0; i < seconds * 30; i++) {
    w.update(TICK);
    if (w.conquestFleet && w.time - fillAt >= 0.6) {
      fillAt = w.time;
      for (const t of w.teams) if (!t.mapSide) w.conquestFleet.fill(t, book.anchors[t.id]);
    }
    const before = new Map([...ai.sides].map(([p, S]) => [p, S.groups.map(g => ({ g, id: g.id, pop: g.pop }))]));
    const at = ai.at;
    ai.step();
    B.R.step(TICK);
    if (ai.at !== at) check(before);
  }
}
function arrivalsTopUpFirst(B) {
  return before => {
    for (const [p, S] of B.ai.sides) {
      const old = before.get(p) || [];
      const fresh = S.groups.filter(g => !old.some(o => o.g === g) && !isMegaType(g.main.type));
      if (!fresh.length || !old.length) continue;
      // a new group formed: every older one still standing holds its share
      for (const o of old)
        if (S.groups.includes(o.g))
          assert(o.g.pop >= S.share - 1e-6, `${p.factionName}: a new group formed while group ${o.id} was below its size`);
    }
  };
}
const fieldShips = (w, p) => w.units.filter(u => u.player === p && B.warship(u));

// ---- Battlefront, a fleet bigger than the cap ---------------------------------------------------------------------
{
  const A = await battle({ empire: fill([SD, VD, VD, TARTAN], OVER), rebels: fill([MC, NEB, NEB], OVER), battlefront: true });
  const { w, ai, cb, book } = A;
  assert.equal(ai.k.radius, BATTLE_AI.radius * WAR_MAP_SCALE, 'the radius scales with the war map');
  const emp = w.players.find(p => p.factionName === 'Empire' && p.id >= 0),
    reb = w.players.find(p => p.factionName === 'Rebel' && p.id >= 0);
  assert(emp.reinforcements.length && reb.reinforcements.length, 'both sides have a reserve waiting');
  // the defenders are all on the field at the start: their first groups are seeded with their best ships
  ai.pass();
  {
    const Sd = ai.sides.get(emp),
      { count } = groupShare(ai.fleetPop(emp, ai.runnable(emp)));
    const best = ai
      .runnable(emp)
      .filter(u => rankOf(u) > 0 && !isMegaType(u.type))
      .sort((a, b) => rankOf(b) - rankOf(a) || popOf(b.type) - popOf(a.type) || a.id - b.id)
      .slice(0, count);
    const mains = new Set(Sd.groups.map(g => g.main));
    for (const u of best) assert(mains.has(u), `the side's ${count} best ships lead its first groups (${u.type.name} does not)`);
    console.log(`ok   the Empire's first ${Sd.groups.length} groups are led by its ${best.length} best ships`);
  }
  run(A, 8, arrivalsTopUpFirst(A)); // the attackers jump in
  ai.pass();
  for (const p of [emp, reb]) {
    const Sd = ai.sides.get(p),
      total = ai.fleetPop(p, ai.runnable(p));
    assert.equal(Sd.share, groupShare(total).share, 'group size counts the whole fleet, the reserve included');
    assert(total > fieldShips(w, p).reduce((n, u) => n + popOf(u.type), 0), 'the reserve is in the count');
    assert(Sd.groups.length >= 1);
    let under = 0;
    for (const g of Sd.groups) {
      for (const u of g.members)
        assert(
          rankOf(g.main) > rankOf(u) || (rankOf(g.main) === rankOf(u) && popOf(g.main.type) >= popOf(u.type)),
          `group ${g.id} forms around its best ship`
        );
      if (g.pop < Sd.share) under++;
      assert(g.pop < Sd.share + 30, 'no group far over its size');
      for (const u of [g.main, ...g.members]) assert(u.noAI && u.held && u.warGroup === g, 'a group ship is the war AI’s');
    }
    // seeded groups fill as the reserve comes in; past their number, only one group fills at a time
    assert(
      under <= 1 || Sd.groups.filter(g => !isMegaType(g.main.type)).length <= groupShare(total).count,
      'no extra groups while others fill'
    );
    for (const u of fieldShips(w, p)) if (!u.hyper || u.hyper.shown) assert(u.warGroup, `${u.type.name} is in a group`);
  }
  // Battlefront's task forces leave group ships alone (spacefleet.js shipOk)
  const someGrouped = fieldShips(w, emp).find(u => u.warGroup);
  assert.equal(SpaceDirector.prototype.shipOk.call({ s: {} }, someGrouped), false, 'task forces skip a group ship');
  console.log(
    `ok   Battlefront: ${ai.sides.get(emp).groups.length} + ${ai.sides.get(reb).groups.length} groups around their best ships, sized with the reserve`
  );

  // ships lost free the cap; the reserve keeps coming in and joins groups
  const reserve0 = emp.reinforcements.length + reb.reinforcements.length;
  const kill = (p, n) => {
    const list = fieldShips(w, p).sort((a, b) => popOf(b.type) - popOf(a.type) || a.id - b.id);
    for (const u of list.slice(0, n)) w.kill(u, null);
  };
  kill(emp, 3);
  kill(reb, 3);
  run(A, 20, arrivalsTopUpFirst(A));
  const reserve1 = emp.reinforcements.length + reb.reinforcements.length;
  assert(reserve1 < reserve0, `the reserve comes in as room frees (${reserve0} -> ${reserve1})`);
  const arrived = [...(book.called.get(emp.team.id) || []), ...(book.called.get(reb.team.id) || [])].filter(u => !u.dead);
  assert(arrived.length, 'reinforcements arrived');
  for (const u of arrived) if (B.warship(u) && (!u.hyper || u.hyper.shown)) assert(u.warGroup, `the arrival ${u.type.name} joined a group`);
  console.log(`ok   Battlefront: the reserve keeps coming in (${reserve0 - reserve1} called) and arrivals top up groups first`);

  // a better main ship arriving takes over a group that isn't fighting, never one that is
  const Se = ai.sides.get(emp);
  const takeover = fighting => {
    const g = Se.groups.find(x => !isMegaType(x.main.type) && x.members.length) || Se.groups[0];
    while (g.members.length && g.pop >= Se.share - 1) {
      w.kill(g.members[g.members.length - 1], null);
      g.members.pop();
      g.pop = popOf(g.main.type) + g.members.reduce((n, u) => n + popOf(u.type), 0);
    }
    g.fighting = fighting;
    const old = g.main,
      h = w.spawn(HERO, emp, old.x + 50, old.y, 0);
    // hold the other groups full for the test, so g is the only one open
    const share = Se.share;
    const saved = Se.groups.filter(o => o !== g).map(o => [o, o.members.slice()]);
    for (const [o] of saved) for (let i = 0; i < 20; i++) o.members.push(o.main);
    ai.regroup(emp);
    for (const [o, m] of saved) o.members = m.filter(u => !u.dead);
    assert.equal(h.warGroup, g, 'the hero joins the open group');
    return { g, old, h, share };
  };
  {
    const { g, old, h } = takeover(false);
    assert.equal(g.main, h, 'a hero arriving takes over a group that is not fighting');
    assert(g.members.includes(old), 'the old main ship stays in the group');
  }
  {
    const { g, h } = takeover(true);
    assert.notEqual(g.main, h, 'never a group already fighting');
  }
  console.log('ok   a hero arriving later takes over leading a quiet group, not a fighting one');

  // the retreat: below 40% of the enemies' strength and a third of the fleet lost, the reserve counted in full
  const reservePower = emp.reinforcements.reduce((n, t) => n + (t.num('AI_Combat_Power', 0) || popOf(t) * 100), 0);
  {
    const full = ai.strength(emp.team);
    const keep = emp.reinforcements.slice();
    emp.reinforcements.length = 0;
    const none = ai.strength(emp.team);
    emp.reinforcements.push(...keep);
    assert(Math.abs(full - none - reservePower * BATTLE_AI.reserveShare) < 1e-6, 'the retreat math counts the reserve at its share');
    assert.equal(BATTLE_AI.reserveShare, 1, 'decision 141: in full');
  }
  run(A, Math.max(0, 31 - w.time)); // the engine allows no retreat in the first 30 s
  assert.equal(A.R.canRetreat(emp), 0, 'the Empire may retreat now');
  // the AI plans' own retreat (aiplans.js) is refused: decision 138 decides
  assert.notEqual(A.R.requestByPlan(emp), 0, "an AI plan can't retreat a side the war AI runs");
  assert(!A.R.active);
  // the lost share counts warships, on the field and waiting, never craft
  {
    let n = 0;
    for (const u of w.units) if (u.player.team === emp.team && B.warship(u)) n += popOf(u.type);
    for (const t of emp.reinforcements) if (!t.list('Squadron_Units').length && !t.behaviors().has('FIGHTER_LOCOMOTOR')) n += popOf(t);
    assert.equal(ai.teamPop(emp.team), n);
  }
  let triggered = false;
  // the Empire loses ships one by one, the biggest first; with one ship left on the field its waiting reserve is lost
  // instead (as if it came in and died), so the side keeps a ship to jump out with
  for (let i = 0; i < 400 && !triggered; i++) {
    const T0 = ai.teams.get(emp.team),
      own = ai.strength(emp.team),
      foes = ai.strength(reb.team),
      lost = 1 - ai.teamPop(emp.team) / T0.peak;
    ai.pass();
    if (A.R.active) {
      assert(
        shouldRetreat(own, foes, lost),
        `retreated only past both thresholds (strength ${own | 0} of ${foes | 0}, lost ${lost.toFixed(2)})`
      );
      assert.equal(A.R.active.player, emp, 'the beaten side retreats');
      triggered = true;
      break;
    }
    assert(!shouldRetreat(own, foes, lost), `should have retreated (strength ${own | 0} of ${foes | 0}, lost ${lost.toFixed(2)})`);
    const field = fieldShips(w, emp).sort((a, b) => popOf(b.type) - popOf(a.type) || a.id - b.id);
    if (field.length > 1) w.kill(field[0], null);
    else if (emp.reinforcements.length) {
      const t = emp.reinforcements.pop(),
        j = emp.aiPool?.findIndex(x => x.type === t) ?? -1;
      if (j >= 0) emp.aiPool.splice(j, 1);
    } else break;
    w.update(TICK);
  }
  assert(triggered, 'the Empire retreats when beaten badly');
  assert(!fieldShips(w, emp).some(u => u.warGroup), 'the retreating side’s ships are handed back to the retreat');
  assert(ai.retreats.length === 1 && ai.retreats[0].player === emp.id);
  const leaving = fieldShips(w, emp);
  for (let i = 0; i < 30 * 60 && !A.won.length; i++) {
    w.update(TICK);
    ai.step();
    A.R.step(TICK);
  }
  assert.equal(A.won.length, 1, 'the retreat ends the battle');
  assert.equal(A.won[0].team, w.teams[cb.attacker.team], 'the other side wins');
  assert.equal(A.won[0].type, 12, 'by retreat (victory type 12)');
  const result = battleResult(w, book, cb, cb.attacker.team);
  assert.equal(result.winner, 'attacker');
  const out = leaving.filter(u => u.retreated);
  assert(out.length, 'some ships jumped out');
  // a ship that retreated survives: placed ones by their own gid, called-in ones through the reserve they came from
  const defGids = new Set([...cb.defender.units.map(u => u.gid), ...book.waiting.filter(u => u.team === cb.defender.team).map(u => u.gid)]);
  const homeGids = result.alive.filter(g => defGids.has(g));
  assert(homeGids.length >= out.length + emp.reinforcements.length, 'the ships that jumped out and the reserve still waiting come home');
  const defIds = new Set(cb.defender.units.map(u => u.gid));
  for (const [gid, e] of book.entity)
    if (defIds.has(gid))
      assert.equal(result.alive.includes(gid), !!e.retreated || !e.dead, 'a placed ship comes home only if it jumped out or lived');
  // back in the galaxy, the loser's survivors leave the planet (galacticbattles.js retreat, as for the player's retreat)
  const moved = [];
  const after = Object.create(A.game);
  Object.assign(after, { battles: { retreat: (p, f) => moved.push(f) }, commander: null, fleetViews: new Map(), scene: { remove() {} } });
  GalacticGame.prototype.applyResult.call(after, {
    mode: 'space',
    ...result,
    victoryType: A.won[0].type,
    sides: A.setup.teamFactions.slice()
  });
  assert(moved.includes('Empire'), 'the galaxy moves the retreating side away');
  console.log(
    `ok   the AI side retreats at the thresholds through the engine's retreat; ${out.length} ships come home and the galaxy moves them`
  );

  // the step cost: an AI pass over the whole battle
  const B2 = await battle({ empire: fill([SD, VD, VD, TARTAN], OVER), rebels: fill([MC, NEB, NEB], OVER), battlefront: true });
  run(B2, 3);
  const t0 = performance.now();
  const N = 60;
  for (let i = 0; i < N; i++) B2.ai.pass();
  const per = (performance.now() - t0) / N;
  const ships = B2.w.units.filter(B.warship).length;
  console.log(`ok   timed: ${per.toFixed(2)} ms a pass over ${ships} warships (one pass a second)`);
  assert(per < 15, `an AI pass stays cheap (${per.toFixed(2)} ms)`);
}

// ---- RTS (no ConquestFleet): the war AI calls the reserve in itself; a mega ship anchors groups -------------------
{
  const C = await battle({ empire: fill([SD, VD, TARTAN], OVER), rebels: fill([MC, NEB], OVER), battlefront: false });
  const { w, ai } = C;
  const emp = w.players.find(p => p.factionName === 'Empire' && p.id >= 0);
  ai.pass();
  const r0 = emp.reinforcements.length;
  for (const u of fieldShips(w, emp).slice(0, 3)) w.kill(u, null);
  run(C, 15, arrivalsTopUpFirst(C));
  assert(emp.reinforcements.length < r0, `RTS: the reserve comes in (${r0} -> ${emp.reinforcements.length})`);
  console.log('ok   RTS: the war AI calls the reserve in as room frees and arrivals join groups');
  if (MEGA) {
    const Se = ai.sides.get(emp);
    const at = Se.groups[0].main;
    const M = w.spawn(MEGA, emp, at.x, at.y, 0);
    ai.regroup(emp);
    const MG = Se.groups.find(g => g.main === M);
    assert(MG, 'a mega ship leads its own group');
    const anchored = Se.groups.filter(g => g.anchor === MG);
    assert(anchored.length >= 1 && anchored.length <= BATTLE_AI.megaGroups, `the mega ship anchors groups (${anchored.length})`);
    ai.decide(
      emp,
      w.units.filter(u => !u.dead && u.isStation)
    );
    for (const g of anchored)
      assert(
        ['engage', 'push', 'close'].includes(g.choice.kind),
        `an anchored group fights near, pushes with or closes on the mega ship (${g.choice.kind})`
      );
    const g = anchored[0];
    g.main.x = M.x + ai.k.radius * 1.5;
    g.main.y = M.y;
    const c = chooseTarget(g, { enemies: [], stations: [], distressed: [], defending: true, r: ai.k.radius, anchorChoice: MG.choice });
    assert.equal(c.kind, 'close', 'a group out of its mega ship reach closes up');
    console.log(`ok   a mega ship leads a group and anchors ${anchored.length} more`);
  } else console.log('skip the mega ship anchor case: vanilla EaW has no mega ships (run with SWR_TEST_MOD for Remake)');
}

// ---- the allied AI beside the commander: independent, never ordering the commander's ships ----------------------
{
  const D = await battle({
    commander: [SD, SD, VD, VD],
    empire: fill([SD, VD, TARTAN], MOD ? 120 : 16),
    rebels: fill([MC, NEB], MOD ? 160 : 24),
    battlefront: true
  });
  const { w, ai, cb } = D;
  const wc = cb.warControl;
  assert(wc, 'a commander battle');
  const human = w.players[wc.seats.commander],
    ally = w.players[wc.ai];
  assert(!ai.players().includes(human), 'the war AI never runs the commander');
  const own = w.units.filter(u => u.player === human && !u.dead && u.isMobile);
  assert(own.length);
  for (const u of own) u.setOrder({ kind: 'move', x: u.x + 100, y: u.y });
  const orders = new Map(own.map(u => [u, u.order]));
  run(D, 10);
  for (const u of own) {
    assert(!u.warGroup && !u.noAI && !u.held, "a commander ship is never in the AI's groups");
    if (!u.dead) assert.equal(u.order, orders.get(u), 'the war AI never orders a commander ship');
  }
  assert(
    fieldShips(w, ally).some(u => u.warGroup),
    "the allied AI's ships fight in their own groups"
  );
  assert(!ai.sides.get(ally).groups.some(g => [g.main, ...g.members].some(u => u.player === human)));
  console.log("ok   the allied AI's groups stay its own and never order the commander's ships");
}

// ---- Darth Nihilus (decision 253): the AI feeds on the largest ship in reach, by itself -----------------------------
if (MOD && db.type('Ravager')) {
  const A = await battle({ empire: [db.type('Ravager'), VD, VD], rebels: fill([MC, NEB, NEB], 120), battlefront: false });
  const { w } = A,
    eaten = [],
    kill = w.kill;
  w.kill = function (u, by) {
    if (u.warDevoured && !u.dead) eaten.push({ type: u.type.name, at: Math.round(w.time), by: by?.factionName });
    return kill.call(this, u, by);
  };
  for (let t = 0; t < 240 && eaten.length < 2 && w.units.some(u => u.type.name === 'Ravager'); t += 10) run(A, 10);
  assert(eaten.length >= 1, 'Nihilus devours a ship in a battle the AI runs');
  for (const e of eaten) assert.equal(e.by, 'Empire');
  console.log(`ok   Nihilus, run by the AI, devoured ${eaten.map(e => `${e.type} at ${e.at} s`).join(', ')}`);
}

console.log(`PASS: war battle AI${MOD ? ' (Remake)' : ''}`);
process.exit(0);
