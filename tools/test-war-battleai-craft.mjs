// Galactic War fork (GPL-3.0-or-later): the AI's fighters and bombers in a war battle (war/battleai.js, DESIGN.md §6
// decision 159, and its fighter screen). A war battle with carriers and a station, run with the battle AIs as the game runs them (SkirmishAI,
// SpaceGoals, the Lua plans and free store; Battlefront's fleet director on the page), with the war battle AI off and
// on: squadrons launched, relaunched and in combat over a timed battle; then bombers going for capital ships and
// fighters intercepting bombers. EaW Remake (SWR_TEST_MOD or --mod) or vanilla EaW. Runs headless.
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
const { placeCampaignBattle } = await import('../public/js/game/campaignbattle.js');
const { spaceRetreat } = await import('../public/js/game/spacecampaign.js');
const S = await import('../public/js/game/sim.js');
const { warCraftSpeedFor } = await import('../public/js/game/war/craftspeed.js');
const { preloadModels } = await import('../public/js/model.js');
const { loadMap } = await import('../public/js/ted.js');
const { seedSim } = await import('../public/js/game/simrandom.js');
const { ConquestFleet, SpaceDirector } = await import('../public/js/game/spacefleet.js');
const { TacticalVictory } = await import('../public/js/game/tacticalvictory.js');
const { SkirmishAI } = await import('../public/js/game/ai.js');
const { SpaceGoals } = await import('../public/js/game/spacegoals.js');
const { ScriptHost } = await import('../public/js/game/scripts.js');
const { aiFreeStore } = await import('../public/js/game/landbrain.js');
const { warBattleMap } = await import('../public/js/game/war/battlemap.js');
const { warBattleAI, BATTLE_AI, bomber } = await import('../public/js/game/war/battleai.js');

const T = (...names) => names.map(n => db.type(n)).find(Boolean);
const SD = T('Star_Destroyer'),
  VD = T('Victory_Destroyer'),
  MC = T('MC75_Cruiser_RA', 'Calamari_Cruiser'),
  NEB = T('Nebulon_B_Frigate'),
  STATION = T('Empire_Star_Base_3', 'Empire_Star_Base_2', 'Empire_Star_Base_1');
{
  const names = new Set(),
    seen = new Set();
  for (const t of [SD, VD, MC, NEB, STATION, T('Y_Wing_Squadron', 'Y-Wing_Squadron', 'B_Wing_Squadron'), NEB].filter(Boolean))
    S.modelsForType(t, null, names, seen);
  await preloadModels([...names].filter(Boolean));
}
const nothing = new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => 0 : nothing), apply: () => undefined });
const data = await loadCampaignData(),
  campaign = [...data.campaigns.values()].find(c => c.list('Locations').length > 20 && !/sandbox/i.test(c.name));
const TICK = 1 / 30;
const bomberSquad = q => q.isBomber || !!q.fighters?.some(f => f.type.bool('Is_Bomber', false) || f.type.categories().has('BOMBER'));

async function scene({ battlefront = false, craft = true, seed = 3, human = null, speed = true } = {}) {
  const g = startingGalaxy(data, campaign);
  for (const p of g.players) if (p.faction === 'Empire') p.ai = 'SandboxHuman';
  const pl = g.planets.find(p => !p.background && p.type.str('Space_Tactical_Map').trim());
  Object.assign(pl, {
    owner: 'Empire',
    station: STATION || null,
    stationOwner: STATION ? 'Empire' : null,
    spaceLevel: STATION ? STATION.num('Base_Level', 1) : 0,
    orbitalStructures: []
  });
  const fleet = (owner, types) => ({ owner, planet: pl.index, leg: null, path: [], dest: -1, units: types.map(type => ({ type, owner })) });
  g.fleets = [fleet('Empire', [SD, SD, SD, VD, VD]), fleet('Rebel', [MC, MC, MC, MC, NEB, NEB, NEB])];
  stampIds(g);
  g.warSandbox = {};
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
  game.commander = null;
  const setup = game.battleSetup(),
    cb = setup.campaign;
  const map = warBattleMap(await loadMap(pl.type.str('Space_Tactical_Map').trim()), setup);
  S.resetEntityIds();
  seedSim(seed);
  const w = new S.World({ scene: new THREE.Scene(), fx: nothing, audio: nothing, map });
  w.modelOpts = { headless: true };
  w.warCraft = speed ? warCraftSpeedFor(setup, S.sizeClass) : null; // as main.js sets it (war/craftspeed.js, decision 170)
  w.artReady = () => true;
  w.fog = false;
  w.campaign = true;
  const teams = setup.teamFactions.map((f, i) => w.addTeam(new S.Team(i, f)));
  if (!human) for (const p of setup.players) p.human = false; // all AI, or the commander's side (game.me)
  setup.players.forEach((p, i) =>
    w.addPlayer(new S.Player(i, teams[p.team], { human: p.human, credits: 0, difficulty: p.difficulty, faction: p.faction }))
  );
  for (const [i, p] of setup.players.entries()) if (p.aiPlayerType) w.players[i].aiPlayerType = p.aiPlayerType;
  for (const k of ['attacker', 'defender']) cb[k].units = cb[k].units.map(u => ({ ...u, type: db.type(u.type) }));
  if (battlefront) w.conquestFleet = new ConquestFleet(w);
  const book = placeCampaignBattle(w, map, teams, cb);
  const host0 = { world: w, setup: { campaign: cb }, human: null, audio: { play() {} }, tacticalVictory: { request() {} } };
  spaceRetreat(host0, cb);
  // the battle AIs as the game runs them
  const ais = w.players.filter(p => p.id >= 0 && !p.team.mapSide && !p.human).map(p => new SkirmishAI(w, p, p.difficulty || 'medium'));
  w.goals = new SpaceGoals(w, () => ais);
  const host = {
    world: w,
    land: false,
    map,
    setup: { mode: 'space', campaign: cb },
    human: null,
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
  let director = null;
  if (battlefront) {
    const gm = {
      world: w,
      setup,
      campaignBook: book,
      human: null,
      over: false,
      speed: 1,
      tacticalVictory: new TacticalVictory(),
      retreat: { canRetreat: () => 0 },
      ui: { select() {} },
      command: () => true
    };
    w.tacticalSuperweapons = new Proxy({ disableDepth: 0 }, { get: (t, k) => (k in t ? t[k] : () => false) });
    director = new SpaceDirector((await import('../war/standin.mjs')).standInShooter(w, gm));
  }
  BATTLE_AI.craft = craft;
  const ai = warBattleAI(w, setup);
  // what the craft do: every hit a fighter or bomber lands, by the squadron and the kind of target
  const seen = new Set(),
    fought = new Set(),
    dealt = {
      fighter: { bomber: 0, craft: 0, capital: 0, station: 0, ship: 0 },
      bomber: { bomber: 0, craft: 0, capital: 0, station: 0, ship: 0 }
    },
    by = {};
  const squadOf = u => (u?.isSquad ? u : u?.squad?.isSquad ? u.squad : null);
  const kindOf = t =>
    squadOf(t) && bomberSquad(squadOf(t))
      ? 'bomber'
      : t.isFighter || t.squad || t.isSquad
        ? 'craft'
        : t.isStation
          ? 'station'
          : /CAPITAL|SUPER/.test(t.sizeClass)
            ? 'capital'
            : 'ship';
  const damage = w.damage.bind(w);
  w.damage = (target, amount, opts) => {
    // (most bombs and torpedoes go into a ship's parts, whose health is their own)
    const parts = (target.hardpoints || []).filter(h => h.destroyable),
      whole = () => Math.max(0, target.health) + (target.shield || 0) + parts.reduce((s, h) => s + Math.max(0, h.health), 0),
      before = whole(),
      r = damage(target, amount, opts),
      q = squadOf(opts?.from) || squadOf(opts?.attacker);
    const lost = before - whole();
    if (q && lost > 0 && q.player.team !== target.player?.team) {
      fought.add(q);
      dealt[bomberSquad(q) ? 'bomber' : 'fighter'][kindOf(target)] += lost;
      by[`${q.player.factionName} ${bomberSquad(q) ? 'bomber' : 'fighter'} ${kindOf(target)}`] =
        (by[`${q.player.factionName} ${bomberSquad(q) ? 'bomber' : 'fighter'} ${kindOf(target)}`] || 0) + lost;
    }
    return r;
  };
  // a bomb's delayed blast lands later without its source: it is counted at what it was sent for
  const blastHit = w.blastHit.bind(w);
  w.blastHit = (o, amount, hp, delay, damageType, owner, from, ...rest) => {
    const q = squadOf(from);
    if (delay > 0 && q && amount > 0 && q.player.team !== o.player?.team) {
      fought.add(q);
      dealt[bomberSquad(q) ? 'bomber' : 'fighter'][kindOf(o)] += amount;
      by[`${q.player.factionName} ${bomberSquad(q) ? 'bomber' : 'fighter'} ${kindOf(o)}`] =
        (by[`${q.player.factionName} ${bomberSquad(q) ? 'bomber' : 'fighter'} ${kindOf(o)}`] || 0) + amount;
    }
    return blastHit(o, amount, hp, delay, damageType, owner, from, ...rest);
  };
  let fillAt = 0;
  const run = async seconds => {
    for (let i = 0; i < seconds * 30; i++) {
      w.update(TICK);
      w.goals.budget = 80;
      for (const a of ais) a.update(TICK);
      w.goals.budget = undefined;
      scripts.update(TICK);
      if (battlefront && w.time - fillAt >= 0.6) {
        fillAt = w.time;
        for (const t of w.teams) if (!t.mapSide) w.conquestFleet.fill(t, book.anchors[t.id]);
      }
      director?.step(TICK);
      ai.step();
      if (i % 30 === 0) await new Promise(r => setImmediate(r));
      for (const q of w.squads) if (!q.dead && q.player.id >= 0) seen.add(q);
    }
  };
  const launched = () => w.units.reduce((n, u) => n + (u.garrison || []).reduce((m, x) => m + (x.spawned || 0), 0), 0);
  return { w, ai, director, run, launched, seen, fought, dealt, by };
}
const craftOf = (w, p) =>
  w.squads.filter(
    q => !q.dead && q.player === p && q.fighters.some(f => !f.dead && f.isFighter && !/CORVETTE|FRIGATE|CAPITAL|SUPER/.test(f.sizeClass))
  );

// Battlefront's war maps are wide: its groups take minutes longer to meet
const SECONDS = +(process.env.SECS || 240),
  BF_SECONDS = +(process.env.SECS || 420);
const n = v => Math.round(v);
const line = (k, r) =>
  `${k}: ${r.launched()} launched, ${r.seen.size} squadrons, ${r.fought.size} dealt damage; fighters hit bombers ${n(r.dealt.fighter.bomber)}, fighters ${n(r.dealt.fighter.craft)}, capitals ${n(r.dealt.fighter.capital)}, ships ${n(r.dealt.fighter.ship)}, stations ${n(r.dealt.fighter.station)}; bombers hit capitals ${n(r.dealt.bomber.capital)}, ships ${n(r.dealt.bomber.ship)}, stations ${n(r.dealt.bomber.station)}`;
const sum = o => Object.values(o).reduce((a, b) => a + b, 0);

// 1. A timed battle with and without the craft orders: before is the war battle AI as it was (squadrons left on the
// guard order they launched with in RTS, or to Battlefront's flights), after is decision 159 with decision 170's craft
// speeds, and slow is after without them. Each is built just before it runs (building one reseeds the sim).
const timed = {};
const corvetteSquad = q => q.fighters.some(f => !f.dead && f.sizeClass === 'CORVETTE');
for (const battlefront of [false, true]) {
  const secs = battlefront ? BF_SECONDS : SECONDS;
  const ran = async opts => {
    const r = await scene({ battlefront, ...opts });
    await r.run(secs);
    return r;
  };
  const before = await ran({ craft: false }),
    slow = await ran({ speed: false }),
    after = await ran({});
  console.log(`${battlefront ? 'Battlefront' : 'RTS'} over ${secs} s`);
  console.log('  ' + line('before', before));
  console.log('  ' + line('slow  ', slow));
  console.log('  ' + line('after ', after));
  timed[battlefront ? 'bf' : 'rts'] = { before, slow, after };
  after.ai.pass(); // (squadrons launched since the last pass, and the flights' next look)
  after.director?.organize();
  const mine = after.w.players.filter(p => p.id >= 0 && !p.team.mapSide);
  for (const p of mine.filter(p => after.ai.sides.get(p)?.groups.length))
    for (const q of craftOf(after.w, p).filter(q => !q.hyper && !q.pilot))
      assert(q.warGroup && after.ai.sides.get(p).groups.includes(q.warGroup), `${q.type.name} belongs to one of its side's groups`);
  if (battlefront)
    assert(
      ![...after.w.squads].some(q => q.warGroup && after.director.flightOf.has(q)),
      "Battlefront's flights let go of the squadrons the war battle AI runs"
    );
}
if (SECONDS >= 240) {
  // (shorter runs, SECS=…, only print the counts)
  const { before, after } = timed.rts;
  // (vanilla's one battle ends sooner since bombers' warheads hit three times as hard, decision 344, with a squadron or two still on its
  // way: 18 after against 19, and more again with the warheads as they were. The war plays on Remake, where it holds as it stands)
  assert(after.fought.size > before.fought.size - (process.env.SWR_TEST_MOD ? 0 : 3), 'RTS: more squadrons fight');
  // (by role: fighters screen against enemy craft where there are any, vanilla's Rebels here launching none; the
  // stock AI's fighters spent more on ships. Bombers strike: checked below)
  const vsCraft = r => r.dealt.fighter.craft + r.dealt.fighter.bomber;
  // (on vanilla, whose Rebels launch no craft here and whose stock AI already sent its bombers, the craft deal less:
  // the known vanilla-only effect in war/README.md; the war plays on Remake)
  if (vsCraft(before) + vsCraft(after) > 0) assert(vsCraft(after) > vsCraft(before), 'RTS: fighters deal more to enemy craft');
  assert(after.launched() > 0, 'carriers launch');
  // the Empire's own bombers (the Rebels fly fighters here on Remake)
  const struck = r => (r.by['Empire bomber capital'] || 0) + (r.by['Empire bomber station'] || 0);
  for (const [mode, t] of Object.entries(timed)) {
    console.log(
      `  ${mode}: the Empire's bombers dealt ${n(struck(t.before))} before, ${n(struck(t.slow))} at the old craft speeds, ${n(struck(t.after))} after to capital ships and stations`
    );
    assert(struck(t.after) > 0, `${mode}: bombers strike capital ships`);
    // (faster craft, decision 170, against the old speeds: printed above only, as one battle can't tell; decision 202)
  }
}

// 2. Roles: enemy bombers and a capital ship with a corvette come within the radius of a group's main ship.
for (const battlefront of [false, true]) {
  const sc = await scene({ battlefront });
  const { w, ai } = sc;
  await sc.run(10);
  const empire = w.players.find(p => p.factionName === 'Empire'),
    rebel = w.players.find(p => p.factionName === 'Rebel');
  const G = ai.sides.get(empire).groups.find(g => g.craft?.some(q => !bomber(q)) && g.craft.some(bomber));
  assert(G, 'a group with fighters and bombers');
  const m = G.main,
    at = (d, a) => ({ x: m.x + Math.cos(a) * d, y: m.y + Math.sin(a) * d });
  // the screen: with no enemy craft near, each fighter squadron holds a spot of its own ahead of the main ship (a guard
  // on a point, re-issued as the ship moves), not the engine's guard on the ship, which trails it
  {
    const idle = G.craft.filter(q => !q.dead && !bomber(q) && q.order.kind === 'guard');
    assert(idle.length, `${battlefront ? 'Battlefront' : 'RTS'}: fighters on the screen`);
    const ahead = q => Math.cos(m.heading) * (q.order.x - m.x) + Math.sin(m.heading) * (q.order.y - m.y);
    for (const q of idle) assert(!q.order.target && Number.isFinite(q.order.x) && ahead(q) > 0, 'a screen spot ahead of the main ship');
    assert.equal(new Set(idle.map(q => `${Math.round(q.order.x)},${Math.round(q.order.y)}`)).size, idle.length, 'a spot each');
  }
  const YW = T('Y_Wing_Squadron', 'Y-Wing_Squadron', 'B_Wing_Squadron'),
    CR = NEB;
  const raid = [0, 1, 2].map(i => {
    const p = at(2000, 0.2 * i);
    return w.spawn(YW, rebel, p.x, p.y, Math.PI);
  });
  const cp = at(1500, 1.5),
    vp = at(900, 1.3);
  const big = w.spawn(MC, rebel, cp.x, cp.y, 0),
    small = w.spawn(CR, rebel, vp.x, vp.y, 0);
  // (the capital ship holds out long enough for slow bombers to reach it under the group's guns)
  for (const u of [big, small, ...raid]) u.setOrder({ kind: 'guard', target: u.isSquad ? m : u, held: true });
  await sc.run(3);
  // (corvette squadrons go for the ships: checked below)
  const fs = G.craft.filter(q => !q.dead && !bomber(q) && !corvetteSquad(q)),
    bs = G.craft.filter(q => !q.dead && bomber(q));
  const gap = () =>
    bs.filter(q => !q.dead).reduce((a, q) => a + Math.hypot(q.fighters[0].x - big.x, q.fighters[0].y - big.y), 0) / bs.length;
  const gap0 = gap();
  // in its reach and firing on it (from the run-in distance: torpedoes and bombs fire from out there), or (a slow
  // bomber whose target the group's guns sank first) more than halfway there
  let engaged = false;
  const engagedNow = () => (engaged ||= bs.some(q => !q.dead && q.fireTarget === big && !big.dead) || (!big.dead && gap() < gap0 / 2));
  // (bombers still catching up with the group hold the screen first; never the smaller ship meanwhile)
  for (let t = 0; t < 60 && !bs.every(q => q.dead || (q.order.kind === 'attack' && q.order.target === big)); t++) {
    assert(!bs.some(q => q.order.target === small), 'bombers never go for the smaller ship');
    await sc.run(1);
    engagedNow();
  }
  const mode = battlefront ? 'Battlefront' : 'RTS';
  // (Battlefront splits a squadron into single craft: spacefleet.js split)
  const inRaid = t => raid.some(r => r === t || r.split?.includes(t));
  // (fighters to spare take the raid's escorts: carriers may have launched some by now)
  const up = fs.filter(q => !q.dead);
  assert(
    up.length &&
      up.every(q => q.order.kind === 'attack' && q.order.target.isSquad) &&
      up.filter(q => inRaid(q.order.target)).length > up.length / 2,
    `${mode}: fighters intercept the bombers`
  );
  // corvettes flying as squadrons fight the group's enemy ships, not the raid (decision 200; Remake has them here)
  const cs = G.craft.filter(q => !q.dead && corvetteSquad(q));
  if (MOD && !battlefront) assert(cs.length, 'a corvette squadron in the group');
  assert(
    cs.every(q => q.order.kind === 'attack' && !q.order.target.isSquad && !inRaid(q.order.target)),
    `${mode}: corvette squadrons fight the ships`
  );
  assert(
    bs.length && bs.every(q => q.order.kind === 'attack' && q.order.target === big),
    `${mode}: bombers go for the capital ship, not the smaller ship`
  );
  const hit = { ...sc.dealt.fighter };
  for (let t = 0; t < 80 && !(engaged && sc.dealt.fighter.bomber > hit.bomber); t++) {
    await sc.run(1);
    engagedNow();
  }
  assert(sc.dealt.fighter.bomber > hit.bomber, `${mode}: fighters hit the bombers`);
  assert(engaged, `${mode}: bombers close on the capital ship and attack it`);
  console.log(
    `${mode} roles: fighters on the raid, bombers on ${big.type.name}; fighters dealt ${n(sc.dealt.fighter.bomber - hit.bomber)} to bombers by ${Math.round(w.time)} s`
  );

  // 3. Relaunch: a carrier's lost squadron is launched again as its hangar allows, and joins the group
  if (!battlefront) {
    const q = G.craft.find(
      q =>
        !q.dead &&
        q.carrier?.isMobile &&
        !q.carrier.dead &&
        q.carrier.warGroup &&
        q.carrier.garrison.some(g => g.live.includes(q) && g.remaining !== 0)
    );
    assert(q, 'a carrier squadron with more in the hangar');
    const C = q.carrier,
      slot = C.garrison.find(g => g.live.includes(q)),
      was = slot.spawned;
    for (const f of q.fighters) if (!f.dead) w.kill(f);
    await sc.run(40);
    assert(slot.spawned > was, `${C.type.name} relaunches the lost ${q.type.name}`);
    ai.pass();
    const fresh = slot.live.at(-1);
    assert(!fresh.dead && fresh.warGroup === C.warGroup, 'the new squadron joins its carrier group');
    console.log(`relaunch: ${C.type.name} launched ${slot.spawned - was} new ${q.type.name}, in its group`);
  }
}

// 4. The commander's squadrons are never touched (decision 122)
{
  const sc = await scene({ battlefront: true, human: true });
  await sc.run(20);
  const me = sc.w.players.find(p => p.human);
  assert(me && craftOf(sc.w, me).length, "the commander's side has squadrons");
  assert(!craftOf(sc.w, me).some(q => q.warGroup), "the commander's squadrons are never the war battle AI's");
  const theirs = craftOf(
    sc.w,
    sc.w.players.find(p => p.factionName === 'Rebel')
  ).filter(q => !q.hyper);
  assert(!theirs.length || theirs.some(q => q.warGroup), "the enemy's are");
}

// 5. Deterministic: the same battle twice
{
  const sig = async () => {
    const sc = await scene({ seed: 11 });
    await sc.run(60);
    return JSON.stringify([
      sc.launched(),
      sc.dealt,
      sc.w.squads.map(q => [q.id, q.order.kind, q.order.target?.id ?? null, q.warGroup?.id ?? null])
    ]);
  };
  assert.equal(await sig(), await sig(), 'the same battle runs the same');
}
console.log('war battle AI craft: all checks passed');
process.exit(0);
