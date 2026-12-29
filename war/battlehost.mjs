// Galactic War fork (GPL-3.0-or-later): a war Space Battlefront battle run headless in Node (network phase 1,
// DESIGN.md §6 decisions 153 to 156; docs/galactic-war/NETWORK.md).
//
// Upstream's Battlefront multiplayer has the host's page run the battle and the other pages mirror it
// (public/js/game/spacenet.js). Here the host is this process: no page, no drawing, no camera, no DOM. It builds the
// battle world as main.js does for a war battle (the war map spread, the campaign placement, the conquest fleet, the
// fleet director, the battle AIs), steps it 30 times a second in real time and runs SpaceNet's host role on it.
// Browsers join through the battle's own endpoint (war/battlerelay.mjs) with upstream's ?mpjoin page, unchanged.
//
// Decision 122 holds on the host: a player is seated as the commander's player and can take only the commander's
// ships (WarSpaceNet below); the allied AI's ships and the enemy's are refused.
//
//   node war/battlehost.mjs --mod <Remake folder> [--game <EaW folder>] [--port 8390] [--room galacticwar1]
//        [--planet Alderaan_GC] [--setup <saved setup JSON>] [--save-setup <file>] [--seconds N]
//
// then open http://localhost:8377/play.html?mpjoin=galacticwar1&lobby=http://localhost:8390
// (the dev server on 8377 must serve the same game and mod). POST /shutdown on the port stops it.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BattleSession, startRelay } from './battlerelay.mjs';
import { Seating } from './battleseating.mjs';
import { Unheard } from './unheard.mjs';
import { warNearestArrival } from '../public/js/game/war/arrivals.js';
import { warCodec } from '../public/js/game/war/battlepatch.js';

const TICK = 1 / 30;
// the AI's goal work per step, as on the page (main.js AI_STEP_MS)
const AI_STEP_MS = 4;
const nothing = new Proxy(function () {}, {
  get: (t, k) => (k === Symbol.toPrimitive ? () => 0 : k === 'then' ? undefined : nothing),
  apply: () => nothing
});

/**
 * Puts a war battle at a planet of a galaxy and returns its Battlefront set-up, as the galaxy hands a battle to the
 * tactical game (GalacticGame.battleSetup): the commander's fleet (decision 122), the Global AI's fleet of the same
 * faction beside it, and an enemy fleet. `game` is a GalacticGame (war/headless.mjs bootWar, or a test's stand-in).
 * Types are type records or names. Returns a plain JSON set-up.
 */
export async function stageWarBattle({ game, db, planet, me, foe, mine, allies = [], enemies }) {
  const { Commander } = await import('../public/js/game/war/commander.js');
  const { stampIds } = await import('../public/js/game/galaxy.js');
  const g = game.galaxy,
    T = t => (typeof t === 'string' ? db.type(t) : t),
    pl = typeof planet === 'string' ? g.planets.find(p => p.name === planet) : planet;
  if (!pl || !pl.type.str('Space_Tactical_Map').trim()) throw new Error('no planet with a space map: ' + planet);
  Object.assign(pl, { owner: me, station: null, stationOwner: null, orbitalStructures: [] });
  const fleet = (owner, types) => ({
    owner,
    planet: pl.index,
    leg: null,
    path: [],
    dest: -1,
    units: types
      .map(T)
      .filter(Boolean)
      .map(type => ({ type, owner }))
  });
  const own = fleet(me, mine);
  g.fleets = g.fleets.filter(f => f.planet !== pl.index);
  g.fleets.push(own, ...(allies.length ? [fleet(me, allies)] : []), fleet(foe, enemies));
  stampIds(g);
  g.warSandbox ||= {};
  g.warSandbox.commander = {
    faction: me,
    credits: 0,
    nids: own.units.map(u => u.nid),
    flagship: own.units[0].type.name,
    timer: 0,
    lost: null
  };
  g.battleModes = { ...(g.battleModes || {}), space: true };
  game.me = me;
  game.commander = new Commander(game);
  game.battle = { p: pl.index, attacker: foe, defender: me, mode: 'space' };
  for (const [k, v] of Object.entries({ viewSnap: () => ({}), view: { x: 0, y: 0 }, cam: { pull: 0 } }))
    if (game[k] === undefined) game[k] = v;
  return JSON.parse(JSON.stringify(game.battleSetup()));
}

/**
 * Hosts a Battlefront battle from a plain set-up (stageWarBattle, or a saved one). The game data (and its fetch) must
 * already be loaded. Options: room, port (0 for any free one), seed, log. Resolves to the running host:
 * { port, room, world, game, net, session, stats(), step(n), stop() }. `realtime: false` leaves the stepping to the
 * caller (step(n)), for tests. `onResult` gets the battle's outcome for the galaxy (GalacticGame.applyResult) once it is
 * decided. A set-up with no human seat is fought by the battle AIs alone, and nobody can join it.
 *
 * A hosted war's battle (its set-up has warControls, battleseats.js) gets its players from the war: `session` is then the war's
 * (battlewire.mjs), there is no port, and the host's `seating` (battleseating.mjs) moves them in and out. `onLeft` hears of each
 * commander's fleet that is out of the battle, `onGoing` of whose are on their way out,
 * `onFallen` of the ships lost so far.
 */
export async function hostBattle(
  plainSetup,
  {
    room = 'galacticwar1',
    port = 8390,
    seed = 1,
    log = console.log,
    realtime = true,
    onResult = null,
    onLeft = null,
    onGoing = null,
    onFallen = null,
    onHeld = null,
    session: given = null
  } = {}
) {
  const THREE = await import('../public/vendor/three/build/three.module.js');
  const { db } = await import('../public/js/gamedata.js');
  const S = await import('../public/js/game/sim.js');
  const { loadMap } = await import('../public/js/ted.js');
  const { preloadModels, modelSettled } = await import('../public/js/model.js');
  // (nothing is drawn here: no more of a model is kept than its shape)
  (await import('../public/js/alo.js')).keepPositionsOnly();
  const { seedSim } = await import('../public/js/game/simrandom.js');
  const { setTacticalRules } = await import('../public/js/game/tacticalrules.js');
  const { TacticalMarker } = await import('../public/js/game/tacticalobjects.js');
  const { TacticalVictory } = await import('../public/js/game/tacticalvictory.js');
  const { giveEntryMarkersToAttacker, placeCampaignBattle } = await import('../public/js/game/campaignbattle.js');
  const { loadPrioritySets } = await import('../public/js/game/priorities.js');
  const { difficultyAdjustment } = await import('../public/js/game/landbrain.js');
  const { giveFreeUpgrades } = await import('../public/js/game/planetabilities.js');
  const { applyBattlePopulation } = await import('../public/js/game/cheats.js');
  const { spaceRetreat, campaignVictoryStep } = await import('../public/js/game/spacecampaign.js');
  const { ConquestFleet, SpaceDirector } = await import('../public/js/game/spacefleet.js');
  const { standInShooter } = await import('./standin.mjs');
  const { withChoices, withControlRules, modesWith } = await import('../public/js/game/gamemodes.js');
  const { ForceRules } = await import('../public/js/game/forcerules.js');
  const { ControlScreens } = await import('../public/js/game/controlscreens.js');
  const { ControlRules } = await import('../public/js/game/controlrules.js');
  const { ScriptHost } = await import('../public/js/game/scripts.js');
  const { SkirmishAI } = await import('../public/js/game/ai.js');
  const { SpaceGoals } = await import('../public/js/game/spacegoals.js');
  const { execute } = await import('../public/js/game/commands.js');
  const { SpaceOverlord } = await import('../public/js/game/spaceoverlord.js');
  const { warBattleMap } = await import('../public/js/game/war/battlemap.js');
  const { warBattleAI } = await import('../public/js/game/war/battleai.js');
  const { warOwnCraft, warControlRules } = await import('../public/js/game/war/battlefront.js');
  const { warShipRules } = await import('../public/js/game/war/repairs.js');
  const { reinforcementArrived } = await import('../public/js/game/shiprecords.js');
  const { warHardpointsFor } = await import('../public/js/game/war/hardpoints.js');
  const { warCraftSpeedFor } = await import('../public/js/game/war/craftspeed.js');

  // the set-up the pages get stays plain JSON; the host's copy gets type records for placement (as main.js does)
  const plain = JSON.parse(JSON.stringify({ ...plainSetup, spaceShooter: true, seed: plainSetup.seed ?? seed }));
  // the mode whose rules hold (upstream's Battlefront), as main.js adds it; the pages get it with the set-up
  plain.modes = await withChoices(await withControlRules(plain));
  const cb = JSON.parse(JSON.stringify(plain.campaign));
  for (const k of ['attacker', 'defender']) cb[k].units = cb[k].units.map(u => ({ ...u, type: db.type(u.type) })).filter(u => u.type);
  for (const s of cb.warSides || []) s.units = s.units.map(u => ({ ...u, type: db.type(u.type) })).filter(u => u.type);
  const setup = { ...plain, campaign: cb, players: plain.players };

  // ---- the world, as main.js Game.start builds a war Battlefront battle ----
  const map = warBattleMap(await loadMap(plain.mapFile, { teams: plain.teamFactions.length }), plain);
  if (!map) throw new Error('no map ' + plain.mapFile);
  {
    const names = new Set(),
      seen = new Set();
    for (const u of [...cb.attacker.units, ...cb.defender.units, ...(cb.warSides || []).flatMap(s => s.units)])
      S.modelsForType(u.type, null, names, seen);
    for (const o of map.objects) if (o.type) S.modelsForType(o.type, null, names, seen);
    // (a few at a time: the files are large)
    const list = [...names].filter(Boolean);
    while (list.length) await preloadModels(list.splice(0, 8));
  }
  await loadPrioritySets().catch(e => log('targeting priorities not loaded: ' + e.message));
  S.resetEntityIds();
  seedSim(plain.seed >>> 0);
  // decision 369: ships come as damaged as they are, and leave so
  const battleRules = warShipRules(null),
    w = new S.World({ scene: new THREE.Scene(), fx: nothing, audio: nothing, map, battleRules });
  w.warHardpoints = warHardpointsFor(setup); // as main.js: decisions 33 and 161
  w.warCraft = warCraftSpeedFor(setup, S.sizeClass); // decision 170
  // before the host role starts: SpaceNet copies the rules and screens when it hooks the world
  w.forceRules = await ForceRules.of(setup);
  w.controlScreens = new ControlScreens();
  w.controlRules = warControlRules(new ControlRules(), setup);
  w.modelOpts = { headless: true };
  w.artReady = () => true;
  // a ship type that wasn't there at the start (a late fleet's) takes its model, with its hardpoints, once that is loaded
  const art = async type => {
    const want = [...S.modelsForType(type, null, new Set(), new Set())].filter(n => n && !modelSettled(n));
    if (want.length) await preloadModels(want);
  };
  w.lateArt = unit => {
    art(unit.type)
      .then(() => unit.takeLateModel())
      .catch(e => log('a late model failed: ' + e.message));
  };
  w.bring = () => {};
  w.craftScale = Math.max(1, Math.min(4, +(plain.craftScale ?? 1) || 1));
  w.fog = false;
  // the mode's own ship sizes and pilot abilities, as main.js: both change the fight, so host and pages must agree
  for (const [part, load] of [
    ['trueSizes', async mode => (w.trueSizes = await (await import('../public/js/game/truesizes.js')).loadTrueSizes(mode, w))],
    [
      'pilotAbilities',
      async () => {
        const file = await (await import('../public/js/game/abilityfile.js')).loadPilotAbilities(setup);
        if (file) w.pilotAbilities = new (await import('../public/js/game/pilotabilities.js')).PilotAbilities(w, file);
      }
    ]
  ]) {
    const [mode] = await modesWith(part, setup);
    if (mode) await load(mode);
  }
  w.campaign = true;
  w.skirmish = false;
  w.tacticalRules = setTacticalRules({ campaign: true, skirmish: !!cb.skirmishRules, corrupted: (cb.corruption ?? -1) !== -1 });
  w.tacticalSuperweapons = new Proxy({ disableDepth: 0 }, { get: (t, k) => (k in t ? t[k] : () => false) });
  const teams = plain.teamFactions.map((f, i) => w.addTeam(new S.Team(i, f)));
  plain.players.forEach((p, i) => {
    const pl = w.addPlayer(
      new S.Player(i, teams[p.team], {
        human: !!p.human,
        credits: plain.credits,
        popCap: plain.popCap,
        difficulty: p.difficulty,
        faction: p.faction,
        color: p.color ? new THREE.Color(p.color) : null,
        name: p.human ? 'Commander' : `Bot ${i}`
      })
    );
    if (!p.human && p.aiPlayerType) pl.aiPlayerType = p.aiPlayerType;
    else if (p.human && p.warAIType) pl.aiPlayerType = p.warAIType;
  });
  if (cb.tech) for (const p of w.players) if (p.id >= 0 && cb.tech[p.factionName] !== undefined) p.campaignTech = cb.tech[p.factionName];
  const adjust = async p => (p.adjust = await difficultyAdjustment(p.factionName, p.difficulty || 'medium').catch(() => null));
  await Promise.all(w.players.filter(p => !p.team.mapSide).map(adjust));
  applyBattlePopulation(w, plain.popFree, faction => w.players.filter(p => p.factionName?.toUpperCase() === faction));
  const wc = cb.warControl,
    // (in a hosted war everyone has a seat of their own, and this is only whose side the host itself looks from)
    seated = cb.warControls ? null : wc ? w.players[wc.seats.commander] : w.players.find(p => p.human),
    human = seated || w.players.find(p => p.id >= 0);
  w.viewer = human;
  // the map's markers and spawn points (main.js placeMap, its campaign part; map-placed units and fields are not
  // placed here: NETWORK.md, known limits)
  w.mapObjects = new Map();
  for (const [i, o] of map.objects.entries()) {
    if (!o.type) continue;
    if (o.type.behaviors().has('MARKER') || o.type.bool('Is_Marker')) w.mapObjects.set(i, [new TacticalMarker(o, () => w.neutral)]);
    const n = o.role ? `TEAM_${String(o.team).padStart(2, '0')}_${o.role}` : '',
      t = /^TEAM_(\d\d)_/.exec(n) && teams[+n.slice(5, 7)];
    if (t && n.endsWith('SPAWN_POINT_MARKER')) t.spawnPoints.push({ x: o.pos[0], y: o.pos[1], heading: (o.rot[2] * Math.PI) / 180 });
  }
  w.conquestFleet = new ConquestFleet(w);
  const book = placeCampaignBattle(w, map, teams, cb);
  // the rest of main.js's campaign set-up, but for planet weapons and the treasury (NETWORK.md, known limits)
  giveEntryMarkersToAttacker(w, cb);
  w.overrunSides = [teams[cb.attacker.team], teams[cb.defender.team]];
  const upgrades = p =>
    giveFreeUpgrades(
      cb.upgrades?.[p.factionName]?.space,
      p.factionName,
      t => p.upgrades.has(t.name.toUpperCase()),
      t => w.applyUpgrade(p, t)
    );
  for (const p of w.players) if (p.id >= 0) upgrades(p);
  if (cb.abilityOverrides && Object.keys(cb.abilityOverrides).length) w.powerOverrides = JSON.parse(JSON.stringify(cb.abilityOverrides));
  if (cb.reinforcementsOff?.length) w.reinforcementsOff = new Set(cb.reinforcementsOff.map(f => String(f).toUpperCase()));
  book.called = new Map();
  w.onEvent = (kind, e) => {
    if (kind !== 'built' || !e?.entity) return;
    const id = e.player.team.id;
    if (!book.called.has(id)) book.called.set(id, []);
    book.called.get(id).push(e.entity);
    reinforcementArrived(w, book, e.entity, id);
  };

  // ---- the game the host role reads: what hookHost, hostStep and hostMessage touch ----
  const game = {
    world: w,
    setup,
    map,
    campaignBook: book,
    human,
    over: false,
    speed: 1,
    audio: nothing,
    tacticalVictory: new TacticalVictory(),
    ui: { select() {} },
    message() {},
    modeVictory() {},
    showModeLine() {},
    runModeInput() {},
    command: cmd => execute(w, human, cmd),
    autoResolveNow: () => false,
    gameOver(winner) {
      game.over = true;
      game.winner = winner || null;
      log(`battle over: ${winner ? winner.factionName : 'no winner'} at t=${w.time.toFixed(0)} s`);
    }
  };
  game.retreat = spaceRetreat({ world: w, setup, human, audio: nothing, tacticalVictory: game.tacticalVictory }, cb);
  // the host's shooter: no cockpit, no screen; only its director, gunner seats and rules (spaceshooter.js)
  const shooter = standInShooter(w, game, {
    // retreat and auto resolve from a joiner are refused in phase 1 (decision 158 is phase 2)
    resolveFor: () => false
  });
  shooter.director = new SpaceDirector(shooter);
  shooter.director.client = false;
  game.spaceShooter = shooter;

  // ---- the battle AIs: every computer player, and in Battlefront the commander's player for its unflown ships ----
  // (a free seat gets its AI when somebody takes it: battleseating.mjs)
  const free = new Set((cb.warControls || []).flatMap(c => c.spare)),
    ais = w.players.filter(p => p.id >= 0 && !p.team.mapSide && !free.has(p.id)).map(p => new SkirmishAI(w, p, p.difficulty || 'medium'));
  w.goals = new SpaceGoals(w, () => ais);
  warBattleAI(w, setup);
  await Promise.all(ais.map(a => a.brainReady));
  await w.paths?.deterministic?.();

  // ---- the mode's script: the points and waits of the players, and the targets of the flights and ships the war battle
  // AI has not taken over (Battlefront_Fleet.lua). Only the mode runs; unit, story and plan scripts stay off here.
  const scripts = (game.scripts = await ScriptHost.create(game));
  if (!scripts?.modes)
    throw new Error('the Battlefront mode did not start (public/mods must be readable): ' + [...(scripts?.errors || [])].join('; '));

  // ---- the host role ----
  const session = given || new BattleSession();
  // a drop-in player says hello first (hotjoin.js connectDropIn): let them in, seated as the commander's player
  if (!given)
    session.on('message', (from, m) => {
      if (!seated || m?.k !== 'hello' || session.admitted.has(from)) return;
      session.admit(from);
      const cfg = setup.players[human.id];
      if (!cfg.peers?.includes(from)) cfg.peers = [...(cfg.peers || []), from];
      log(`player ${from} (${String(m.name || '').slice(0, 24)}) joined as the commander`);
    });
  if (!given)
    session.on('leave', id => {
      const cfg = setup.players[human.id];
      if (cfg.peers) cfg.peers = cfg.peers.filter(p => p !== id);
      log(`player ${id} left`);
    });
  // the tactical view's hold on the ships it orders, against the fleet director and the side's AI; without its page (off)
  const overlord = new SpaceOverlord(shooter, false);
  const net = new WarSpaceNet(game, { role: 'host', session, name: 'Battle server' }, { plain, warOwnCraft, execute, overlord });
  shooter.net = net;
  await net.start();
  const seating = cb.warControls
    ? new Seating({
        world: w,
        game,
        session,
        net,
        ai: w.warBattleAI,
        db,
        brain: p => {
          if (!ais.some(a => a.player === p)) ais.push(new SkirmishAI(w, p, p.difficulty || 'medium'));
        },
        adjust,
        upgrades,
        art: type => art(type).catch(() => {}),
        left: out => onLeft?.(out),
        going: ids => onGoing?.(ids),
        fallen: nids => onFallen?.(nids),
        held: out => onHeld?.(out),
        log
      })
    : null;
  net.seating = seating;
  net.battle.stream.codec = warCodec; // decision 321: small updates

  // ---- the loop ----
  const stepMs = [];
  let steps = 0;
  function step(n = 1) {
    for (let i = 0; i < n; i++) {
      const t0 = performance.now();
      if (!game.over) {
        w.updateBegin(TICK);
        w.updateSome(Infinity);
        w.updateEnd();
        if (!w.aiSuspended) {
          w.warBattleAI?.step();
          const G = w.goals;
          if (G) G.deadline = performance.now() + AI_STEP_MS;
          try {
            for (const a of ais) a.update(TICK);
          } finally {
            if (G) G.deadline = undefined;
          }
        }
        const out = campaignVictoryStep(game);
        if (out) {
          game.gameOver(w.winner);
          onResult?.(JSON.parse(JSON.stringify({ ...out, ...seating?.result(w.winner), mode: 'space' })));
        }
        seating?.step();
        game.retreat?.step?.(TICK);
        overlord.tickHeld();
        if (!game.over) shooter.director.step(TICK);
        scripts.modes.update();
      }
      net.hostStep();
      steps++;
      stepMs.push(performance.now() - t0);
      if (stepMs.length > 300) stepMs.shift();
    }
  }
  function stats() {
    const s = stepMs.slice().sort((a, b) => a - b),
      avg = s.reduce((a, b) => a + b, 0) / (s.length || 1);
    return {
      room,
      time: +w.time.toFixed(1),
      steps,
      over: game.over,
      scriptErrors: [...scripts.errors].map(e => String(e).slice(0, 300)),
      units: w.units.filter(u => !u.dead).length,
      shots: w.projectiles.length,
      stepMs: {
        avg: +avg.toFixed(2),
        p95: +(s[Math.floor(s.length * 0.95)] || 0).toFixed(2),
        max: +(s[s.length - 1] || 0).toFixed(2),
        budget: +(TICK * 1000).toFixed(1)
      },
      pilots: [...net.remote].map(([peer, R]) => ({ peer, unit: R.me?.id, type: R.me?.type?.name })),
      peers: session.rates()
    };
  }
  let timer = null,
    pace = 1, // battle seconds in a second (decision 387)
    stopped = false,
    relay = null;
  async function stop() {
    if (stopped) return;
    stopped = true;
    clearTimeout(timer);
    session.close();
    net.dispose();
    await relay?.close();
  }
  if (!given) relay = await startRelay({ session, room, port, stats, shutdown: () => stop().then(() => realtime && process.exit(0)) });
  // real time drives battle time; a slow moment catches up at most 4 steps at once (as main.js frame)
  if (realtime) {
    let last = performance.now(),
      failed = NaN,
      told = 0,
      owed = 0;
    // (decision 447: with nobody receiving it the battle waits)
    const unheard = seating && new Unheard(net.battle.stream.publisher.connections, () => seating.playing());
    const loop = () => {
      if (stopped) return;
      const now = performance.now();
      owed = Math.min(owed + ((now - last) / 1000) * pace, 4 * TICK * pace);
      last = now;
      if (unheard?.holds(now)) {
        owed = 0;
        // (who lost a picture asks for a new one, and the steps that send them stand still)
        if (now - told > 500) {
          told = now;
          net.battle.stream.publish();
        }
      }
      while (owed >= TICK) {
        // a failing step is logged and the battle goes on: one bad step must not take every player's battle down
        try {
          step(1);
        } catch (e) {
          // (a battle that fails at every step stands still, and says so once a minute)
          if (!(now - failed < 60000))
            console.error(`a step of the battle at ${plain.mapFile} failed at ${w.time.toFixed(0)} s:`, e?.stack || e);
          if (!(now - failed < 60000)) failed = now;
        }
        owed -= TICK;
      }
      timer = setTimeout(loop, Math.max(1, ((TICK - owed) / pace) * 1000));
    };
    loop();
  }
  log(
    `battle up at ${plain.mapFile} on port ${relay?.port ?? 'none'}, room ${room}: ${w.units.filter(u => !u.dead).length} units, commander ${human.factionName} (player ${human.id})`
  );
  return { port: relay?.port ?? 0, room, world: w, game, net, session, seating, stats, step, stop, setPace: n => (pace = n) };
}

// SpaceNet's host role with the war's rules: decision 122 on every way a player takes a ship, and the set-up the
// pages get kept as plain JSON.
const { SpaceNet } = await import('../public/js/game/spacenet.js');
// what a joined player may order from the tactical view; each reaches that player's own ships only (commands.js).
// Retreat and auto resolve are not among them: they are refused in phase 1 (decision 158)
const OFFICER_ORDERS = new Set(['warSkill', 'warAuto', 'warFleet']);
const JOINED_ORDERS = new Set([
  'move',
  'face',
  'formmove',
  'attack',
  'guard',
  'stop',
  'ability',
  'auto',
  'autofire',
  'reinforce',
  'special'
]);
// those of them that move ships: such a ship is held to its order until it is done (spaceoverlord.js)
const HELD_ORDERS = new Set(['move', 'face', 'formmove', 'attack', 'guard', 'stop']);
class WarSpaceNet extends SpaceNet {
  constructor(game, cfg, { plain, warOwnCraft, execute, overlord }) {
    super(game, cfg);
    this.execute = execute;
    this.overlord = overlord;
    this.plain = plain;
    this.ownCraft = (e, p) => warOwnCraft({ world: this.world, setup: this.game.setup }, e, p);
  }

  hostMessage(from, m) {
    // a side's hangar hands its craft to any teammate (spacenet.js remoteBoard): refused in phase 1, as the hangar's
    // craft are the side's, not the commander's
    if (m && m.k === 'ss-board') return this.seatOf(from) && this.session.send(from, { k: 'ss-boarded', ok: false });
    if (m && (m.k === 'ss-take' || m.k === 'ss-gun') && !m.off) {
      const e = this.find(+m.id),
        p = this.playerOf(from);
      if (e && !this.ownCraft(e, p)) {
        if (m.k === 'ss-take') this.session.send(from, { k: 'ss-took', id: m.id, ok: false });
        else this.session.send(from, { k: 'ss-gunok', id: +m.id, key: String(m.key || ''), ok: false });
        return;
      }
    }
    // a page sends its tactical orders, and upstream's host has no ear for them
    if (m && m.k === 'ss-cmd') {
      // (leaving a hosted war's battle, and thinking better of it: decision 158)
      if (m.cmd?.c === 'retreat' && this.seating && this.seatOf(from)) {
        const why = this.seating.retreat(from, !!m.cmd.stay);
        return why && this.session.send(from, { k: 'ss-why', t: why });
      }
      // (and of a commander's own: the officer's abilities and auto command)
      if (!this.seatOf(from) || !(JOINED_ORDERS.has(m.cmd?.c) || (this.seating && OFFICER_ORDERS.has(m.cmd?.c)))) return;
      const p = this.playerOf(from),
        near = m.cmd.c === 'reinforce' ? this.nearest(p, m.cmd) : null,
        submit = () => this.execute(this.world, p, near ? { ...m.cmd, ...near } : m.cmd),
        ids = [...(Array.isArray(m.cmd.u) ? m.cmd.u : []), ...(Array.isArray(m.cmd.p) ? m.cmd.p.map(o => o?.[0]) : [])],
        ships = HELD_ORDERS.has(m.cmd.c) ? [...new Set(ids)].map(id => this.find(+id)).filter(e => e && !e.dead && e.player === p) : [];
      const r = ships.length ? this.overlord.issue(m.cmd, ships, submit) : submit();
      if (r?.why) this.session.send(from, { k: 'ss-why', t: r.why });
      return;
    }
    return super.hostMessage(from, m);
  }

  /** A ship called in comes at the free spot nearest to the one pointed at (decision 375). */
  nearest(p, { type, x, y, h }) {
    const t = p.reinforcements.find(r => r.name === type);
    if (!t || !Number.isFinite(x) || !Number.isFinite(y)) return null;
    return warNearestArrival(this.world, p, t, x, y, Number.isFinite(h) ? h : undefined);
  }

  // the stand-in pilot's G orders read the war's rules from its game (spaceshooter.js fleetOrder, war/battlefront.js)
  take(peer, e) {
    super.take(peer, e);
    const R = this.remote.get(peer);
    if (R) R.game = { human: this.playerOf(peer), world: this.world, setup: this.game.setup };
  }

  // the pages get the plain set-up (no type records), with this battle's colours and seats
  setupFor() {
    const seats = this.seating && forPages(this.plain.campaign, this.game.setup.campaign);
    const out = JSON.parse(
      JSON.stringify({
        ...this.plain,
        ...(seats ? { campaign: seats } : {}),
        players: this.game.setup.players,
        benchmark: 0,
        spaceShooter: true,
        craftScale: this.world.craftScale || 1
      })
    );
    out.players.forEach((cfg, i) => {
      const c = this.world.players[i]?.color;
      if (c && c.getHexString) Object.assign(cfg, { color: '#' + c.getHexString(), auto: false });
    });
    return out;
  }
}

/**
 * What the page of a hosted war's player gets of the campaign: the seats as they are now, and nothing of the war's own plans (its
 * stories, its scripts' values, what the Global AI reads, the other commanders' kits). Nobody is told ahead what is to come.
 */
function forPages(campaign, now) {
  const { storyPlots, globalValues, galacticPerceptions, treasury, warCommanders, galaxy, ...rest } = campaign;
  return { ...rest, storyPlots: [], globalValues: {}, galacticPerceptions: {}, warControls: now.warControls };
}

// ---- the command line: a battle staged in a headless war galaxy ----
async function main() {
  const arg = (k, d = null) => {
    const i = process.argv.indexOf(k);
    return i < 0 ? d : process.argv[i + 1];
  };
  const repo = fileURLToPath(new URL('..', import.meta.url));
  const { bootWar } = await import('./headless.mjs');
  // bootWar loads the game, the mod and their fetch; a saved set-up needs nothing more
  const war = await bootWar({ gameDir: arg('--game'), mod: arg('--mod', process.env.SWR_MOD), holdSeconds: 0 });
  let setup;
  if (arg('--setup')) setup = JSON.parse(readFileSync(arg('--setup'), 'utf8'));
  else {
    const db = war.engine.db,
      pick = (...n) => n.find(x => db.type(x));
    setup = await stageWarBattle({
      game: war.game,
      db,
      planet: arg('--planet', 'Alderaan_GC'),
      me: 'Empire',
      foe: war.sides.includes('RebelAlliance') ? 'RebelAlliance' : 'Rebel',
      mine: ['Star_Destroyer', 'Victory_Destroyer', 'Victory_Destroyer', 'Tartan_Patrol_Cruiser'].map(n => pick(n)).filter(Boolean),
      allies: ['Star_Destroyer', 'Victory_Destroyer', 'Tartan_Patrol_Cruiser'].map(n => pick(n)).filter(Boolean),
      enemies: [
        pick('Calamari_Cruiser', 'MC75_Cruiser_RA'),
        pick('Nebulon_B_Frigate'),
        pick('Nebulon_B_Frigate'),
        pick('Corellian_Corvette')
      ].filter(Boolean)
    });
  }
  // a set-up holds the mod's data: saved only outside the repo
  if (arg('--save-setup')) {
    const out = path.resolve(arg('--save-setup'));
    if (!path.relative(repo, out).startsWith('..')) throw new Error('save the set-up outside the repo (it holds mod data)');
    mkdirSync(path.dirname(out), { recursive: true });
    writeFileSync(out, JSON.stringify(setup));
  }
  const host = await hostBattle(setup, { room: arg('--room', 'galacticwar1'), port: +arg('--port', process.env.BATTLE_PORT || 8390) });
  console.log(`join: http://localhost:8377/play.html?mpjoin=${host.room}&lobby=http://localhost:${host.port}`);
  const every = setInterval(() => {
    const s = host.stats();
    const peers = Object.values(s.peers)
      .map(p => `${p.name} ${(p.bytesPerSecond / 1024).toFixed(1)} KB/s ${p.updatesPerSecond}/s`)
      .join('; ');
    console.log(
      `t=${s.time}s units=${s.units} step avg ${s.stepMs.avg} ms p95 ${s.stepMs.p95} ms max ${s.stepMs.max} ms${peers ? ' | ' + peers : ''}`
    );
  }, 10000);
  const seconds = +arg('--seconds', 0);
  if (seconds > 0)
    setTimeout(async () => {
      clearInterval(every);
      await host.stop();
      process.exit(0);
    }, seconds * 1000);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
