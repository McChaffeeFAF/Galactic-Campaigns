// Galactic War fork (GPL-3.0-or-later): boots a galaxy in Node without a browser page or renderer.
//
// The galaxy server owns the war, so there is no lockstep here and no human seats: every faction
// on the map runs on the engine's galactic AI, and battles between them resolve through the
// engine's own autoresolve (war/conflictzones.mjs holds them first). This follows
// tools/test-lockstep-galaxy.mjs, which builds a GalacticGame the same way.
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { openGame } from '../tools/megfs.mjs';
import './enginelibs.mjs';

const repo = fileURLToPath(new URL('..', import.meta.url));

// The game install: --game, SWR_GAME, or ../Star Wars Empire at War next to the repo (as server.mjs).
export function gamePath(explicit) {
  const dir = explicit || process.env.SWR_GAME || path.resolve(repo, '..', 'Star Wars Empire at War');
  if (!existsSync(dir)) throw new Error('no game install at ' + dir + ' (pass --game or set SWR_GAME)');
  return dir;
}

function installFetch(archive) {
  globalThis.fetch = async input => {
    const p = String(input);
    if (p.startsWith('file:')) {
      try {
        return new Response(readFileSync(fileURLToPath(p.split('?')[0])));
      } catch {
        return new Response(null, { status: 404 });
      }
    }
    if (p.startsWith('api/find?q=')) {
      const re = new RegExp(decodeURIComponent(p.slice(11)), 'i');
      return new Response(JSON.stringify([...archive.index.keys()].filter(n => re.test(n))));
    }
    const key = archive.resolve(decodeURIComponent(p.replace(/^asset\//, '').split('?')[0])),
      data = key && archive.read(key);
    return new Response(data ? new Uint8Array(data) : null, { status: data ? 200 : 404 });
  };
}

// Anything the drawing side would answer: callable, readable, never a promise.
const nothing = new Proxy(function () {}, {
  get: (t, k) => (k === Symbol.toPrimitive ? () => 0 : k === 'then' ? undefined : nothing),
  apply: () => nothing
});

export const WAR_SAVE = 'galactic-war-save';

/** The war's map: Remake Reforged 5.21's grand galactic conquest (decision 52). */
export const WAR_CAMPAIGN = 'GalacticConquest_Grand_Empire';

let engine = null;
export async function loadEngine(gameDir, mod) {
  if (engine) return engine;
  const archive = openGame(gameDir, mod ? [mod] : []);
  installFetch(archive);
  const gd = await import('../public/js/gamedata.js');
  await gd.loadGameData();
  engine = {
    archive,
    db: gd.db,
    ...(await import('../public/js/game/galaxy.js')),
    GalacticGame: (await import('../public/js/game/galactic.js')).GalacticGame,
    GalacticStoryHost: (await import('../public/js/game/galacticstory.js')).GalacticStoryHost,
    GalacticAI: (await import('../public/js/game/galacticai.js')).GalacticAI,
    GalacticBattles: (await import('../public/js/game/galacticbattles.js')).GalacticBattles,
    GalacticVictory: (await import('../public/js/game/galacticvictory.js')).GalacticVictory,
    stepHeroRespawns: (await import('../public/js/game/galacticherorespawn.js')).stepHeroRespawns,
    PendingBattle: (await import('../public/js/game/galacticpending.js')).PendingBattle,
    stepVisibility: (await import('../public/js/game/galacticfog.js')).stepVisibility,
    conflictAt: (await import('../public/js/game/galacticrelation.js')).conflictAt,
    RunningBattles: (await import('../public/js/game/war/runningbattles.js')).RunningBattles,
    ConflictZones: (await import('../public/js/game/war/conflictzones.js')).ConflictZones,
    placeholders: await import('../public/js/game/war/placeholders.js'),
    economy: await import('../public/js/game/war/economy.js'),
    factions: await import('../public/js/game/war/factions.js'),
    capture: await import('../public/js/game/war/capture.js'),
    warsetup: await import('../public/js/game/war/warsetup.js'),
    repairs: await import('../public/js/game/war/repairs.js'),
    Commander: (await import('../public/js/game/war/commander.js')).Commander,
    loggedSoFar: (await import('../public/js/game/war/omens.js')).loggedSoFar,
    WarAI: (await import('../public/js/game/war/ai/warai.js')).WarAI,
    bounty: await import('../public/js/game/war/bounty.js'),
    Reason: (await import('../public/js/game/landbrain.js')).Reason,
    net: await import('../public/js/game/galacticnet.js'),
    ...(await import('../public/js/game/simrandom.js')),
    loadBlackMarket: (await import('../public/js/game/blackmarket.js')).loadBlackMarket
  };
  engine.data = await engine.loadCampaignData();
  await engine.loadBlackMarket().catch(() => null);
  return engine;
}

// The playable factions a campaign starts with: those it gives credits or a home planet.
export function campaignSides(e, campaign) {
  return [
    ...new Set(
      [...campaign.tuples('Starting_Credits'), ...campaign.tuples('Home_Location')]
        .map(t => e.db.faction(t[0])?.name)
        .filter(f => f && e.db.faction(f).bool('Is_Playable'))
    )
  ];
}

/**
 * Builds a running galaxy. Options: gameDir, mod, campaign (name), seed, difficulty, viewpoint
 * (the faction whose fog the engine keeps; the server sees everything anyway), holdSeconds
 * (how long a computer-vs-computer battle waits for players; default 180, 0 for no hold).
 * Returns { game, galaxy, engine, sides, step(dt) }.
 */
export async function bootWar({
  gameDir,
  mod,
  campaign = WAR_CAMPAIGN,
  seed = 1,
  difficulty = 'hard',
  viewpoint,
  holdSeconds,
  restore,
  ai = 'war',
  pace = 'evening'
} = {}) {
  const e = await loadEngine(gamePath(gameDir), mod);
  if (restore) {
    if (restore.format !== WAR_SAVE) throw new Error('not a galactic war save');
    ({ campaign, seed, difficulty } = restore.setup);
  }
  const camp = e.data.campaigns.get(String(campaign).toUpperCase());
  if (!camp) throw new Error('no campaign ' + campaign);
  // the war's sides: the campaign's, less the factions folded into others (decisions 50 and 51)
  const sides = e.factions.warSides(campaignSides(e, camp));
  const setup = {
    mode: 'galactic',
    type: 'campaign',
    campaign: camp.name,
    seed,
    options: { autoResolve: true, randomEvents: false },
    players: sides.map(faction => ({ human: false, faction, difficulty, color: '#ffffff' })),
    // multiplayerGalaxy wants a session; nothing is ever sent through it
    net: { session: { id: 0, on: () => () => {}, send() {}, broadcast() {} }, me: 0 },
    ...(restore ? { restore: restore.galaxy } : {})
  };
  const game = Object.create(e.GalacticGame.prototype);
  Object.assign(game, {
    setup,
    progress() {},
    audio: nothing,
    galacticLog: nothing,
    fleetViews: new Map(),
    listeners: [],
    holds: new Map(),
    speed: 1,
    paused: false,
    over: false
  });
  const proto = e.GalacticGame.prototype;
  for (const k of ['fleetView', 'syncFleetViews', 'message', 'refreshLanguage', 'fit', 'showMessage']) {
    const d = Object.getOwnPropertyDescriptor(proto, k);
    if (d && typeof d.value === 'function') game[k] = () => {};
  }
  for (const k of ['ui', 'overview', 'radar', 'planetInfo']) {
    let d = null;
    for (let o = proto; o && !d; o = Object.getPrototypeOf(o)) d = Object.getOwnPropertyDescriptor(o, k);
    if (!d || 'value' in d) game[k] = nothing;
  }
  game.data = e.data;
  e.seedSim(seed >>> 0);
  const g = (game.galaxy = e.startingGalaxy(e.data, camp));
  if (restore) e.applyGalaxy(g, restore.galaxy);
  // the players' commanders by seat (war/warseats.mjs), and what each side has seen
  g.warSeats = restore?.seats || {};
  g.warFog = restore?.fog || {};
  g.warLog = restore?.log || {}; // the missions its players were told (omens.js warLogged)
  game.seats = new Map();
  // the war's rules, shared with the browser sandbox (war/warsetup.js)
  const { folded, placeholders } = e.warsetup.prepareWarGalaxy(g, { restore: !!restore });
  game.shipRules = e.repairs.shipRulesOf(g, null); // decision 369
  game.multiplayerGalaxy(g);
  g.budgetCreditChange = (owner, amount) => game.ai?.creditChange?.(owner, amount);
  g.storyEntry = (fleet, planet) => !!game.story?.entryAllowed?.(fleet, planet);
  g.onBounce = (fleet, to) => game.story?.fleetBounced?.(fleet, g.planets[to]);
  g.onDepart = () => {};
  game.victory = new e.GalacticVictory(game);
  // The war never ends: nobody wins the galaxy. Heroes sent away for a time still come back.
  game.victory.update = () => e.stepHeroRespawns(game);
  game.me = viewpoint || sides[0];
  e.stepVisibility(g, game.me);
  game.story = await e.GalacticStoryHost.create(game, { warm: false });
  // holdings income by Remake's planet class, read with the story host's perception equations
  const holdings = e.warsetup.finishWarStory(game, e.Reason);
  // The Global AI runs every side (GLOBAL_AI_PLAN.md); ai: 'engine' boots the engine's own AI instead.
  game.ai = ai === 'engine' ? await e.GalacticAI.create(game) : await e.WarAI.create(game, { pace: restore?.ai?.pace || pace });
  if (restore?.ai && game.ai.restore) game.ai.restore(restore.ai);
  if (restore) g.warLog = { ...g.warLog, ...e.loggedSoFar(game.ai) }; // (what was told while nobody could join isn't in the save's)
  for (const [id, state] of Object.entries(g.warSeats)) game.seats.set(id, new e.Commander(game, state));
  if (game.story?.unwarmed) {
    game.story.unwarmed = false;
    await game.story.warm();
  }
  game.battles = new e.GalacticBattles(game);
  game.pendingBattle = new e.PendingBattle(game);
  game.pendingBattle.openVote = async () => {};
  // Computer-vs-computer battles wait as conflict zones (holdSeconds 0 turns the hold off).
  const zones = holdSeconds === 0 ? null : new e.ConflictZones(game, { holdSeconds, conflictAt: e.conflictAt });
  if (restore?.battles) game.battles.restore(restore.battles);
  if (restore?.zones) zones?.restore(restore.zones);
  // the Global AI's fighting reads the held battles to reinforce them (decision 87)
  game.warZones = zones;
  // battles fought beside the galaxy (war/battlepool.mjs); a save's are held again
  const running = zones && new e.RunningBattles(game, zones);
  running?.restored();
  // last, after booting drew from it: the shared simulation random stream goes on where it was
  if (restore?.simRandom) e.setSimRandomState(restore.simRandom);
  // A war save: the engine's galaxy snapshot (planets, fleets, AI, story scripts) plus what the
  // war adds. Null while the story scripts can't be saved (mid-call); try again next step.
  function save() {
    const galaxy = e.snapshotGalaxy(g);
    if (game.story && !galaxy.storyLua) return null;
    return {
      format: WAR_SAVE,
      version: 1,
      saved: new Date().toISOString(),
      setup: { campaign: camp.name, seed, difficulty },
      galaxy,
      battles: game.battles.snapshot(),
      simRandom: e.simRandomState(),
      zones: zones?.snapshot() ?? null,
      ai: game.ai?.snapshot?.() ?? null,
      seats: structuredClone(g.warSeats),
      fog: structuredClone(g.warFog),
      log: structuredClone(g.warLog)
    };
  }
  const GTICK = e.net.GTICK;
  async function step(dt = GTICK) {
    if (game.story.pending?.size) await Promise.all([...game.story.pending.values()]);
    game.netStep(dt * game.speed);
    zones?.tick();
    // captures run in the engine's step (galactic.js, for every war galaxy)
  }
  return {
    setup: { campaign: camp.name, seed },
    game,
    galaxy: g,
    engine: e,
    sides,
    zones,
    running,
    GTICK,
    step,
    save,
    placeholders,
    folded,
    holdings
  };
}
