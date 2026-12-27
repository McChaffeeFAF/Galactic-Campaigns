// Galactic War fork (GPL-3.0-or-later): steps big war battles in Node, times them, and prints a digest of the whole
// battle state, so that a speed-up can be shown to change nothing. No page, no window, no server.
//   SWR_GAME=<EaW folder> node tools/bench-war.mjs --mod <Remake folder> [--battle big|carriers|old] [--steps 8400] [--skip 5000]
//   ... --digest <file>     the state's digest every 10 steps, one line each (compare two files)
//   ... --root <folder>     the code of another copy of this repo, for a before and after
//   ... --times 3           the same fleets three times over;  --fog  with the fog of war
// The battle AI's goal work has a fixed count per step here, not the clock's 4 ms, so that every run is the same battle.
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { writeFileSync } from 'node:fs';

const arg = (key, fallback = null) => {
  const at = process.argv.indexOf(key);
  return at < 0 ? fallback : process.argv[at + 1];
};
const root = path.resolve(arg('--root', fileURLToPath(new URL('..', import.meta.url)))),
  load = file => import(pathToFileURL(path.join(root, file)).href),
  mod = arg('--mod', process.env.SWR_TEST_MOD || null),
  kind = arg('--battle', 'big'),
  steps = +arg('--steps', 8400), // the fleets meet at about step 4000 and lose ships from 6000
  skip = +arg('--skip', 5000),
  seed = +arg('--seed', 11),
  every = +arg('--every', 10),
  digestFile = arg('--digest');

const { loadEngine, gamePath } = await load('war/headless.mjs');
const { stageWarBattle, hostBattle } = await load('war/battlehost.mjs');
const { db, GalacticGame, startingGalaxy, data } = await loadEngine(gamePath(arg('--game')), mod);

const times = (n, ...names) => Array(n).fill(names);
const FLEETS = {
  // about 150 population of ships a side, their fighters on top
  big: {
    mine: [...times(1, 'EU_Star_Destroyer_II', 'Star_Destroyer'), ...times(2, 'EU_Victory_Destroyer_II', 'Victory_Destroyer')],
    allies: [
      ...times(2, 'EU_Star_Destroyer_II', 'Star_Destroyer'),
      ...times(2, 'EU_Victory_Destroyer1', 'Victory_Destroyer'),
      ...times(1, 'EU_Imperial_Escort_Carrier', 'Acclamator_Assault_Ship'),
      ...times(2, 'EU_Vindicator_Cruiser', 'Acclamator_Assault_Ship'),
      ...times(2, 'EU_Tartan_Patrol_Cruiser', 'Tartan_Patrol_Cruiser')
    ],
    enemies: [
      ...times(3, 'EU_MC80_Star_Cruiser', 'Calamari_Cruiser'),
      ...times(1, 'EU_MC80A_Star_Cruiser', 'Calamari_Cruiser'),
      ...times(2, 'EU_Dauntless_Cruiser', 'Alliance_Assault_Frigate'),
      ...times(2, 'EU_Nebulon_B_Frigate', 'Nebulon_B_Frigate'),
      ...times(2, 'EU_CR90_Corvette', 'Corellian_Corvette')
    ]
  },
  // many carriers, so many craft
  carriers: {
    mine: [...times(1, 'Secutor_E', 'Star_Destroyer'), ...times(2, 'Venator_Star_Destroyer_E', 'Victory_Destroyer')],
    allies: [...times(2, 'Acclamator_E', 'Acclamator_Assault_Ship'), ...times(2, 'EU_Broadside_Cruiser', 'Broadside_Class_Cruiser')],
    enemies: [
      ...times(1, 'Lucrehulk_R', 'Calamari_Cruiser'),
      ...times(2, 'Venator_Star_Destroyer_R', 'Alliance_Assault_Frigate'),
      ...times(2, 'EU_MC50_Frigate', 'Nebulon_B_Frigate'),
      ...times(3, 'EU_DP20_Corvette', 'Corellian_Gunboat')
    ]
  }
};
// the same ships from another era's list, and twice the small ones
FLEETS.old = {
  mine: [...times(2, 'Dreadnaught_Cruiser_E', 'Victory_Destroyer'), ...times(3, 'EU_Tartan_Patrol_Cruiser', 'Tartan_Patrol_Cruiser')],
  allies: [...times(2, 'Recusant_Destroyer_E', 'Broadside_Class_Cruiser'), ...times(4, 'EU_Vigil_Corvette', 'Tartan_Patrol_Cruiser')],
  enemies: [
    ...times(2, 'Providence_Destroyer_R', 'Alliance_Assault_Frigate'),
    ...times(3, 'Munificent_Frigate_R', 'Nebulon_B_Frigate'),
    ...times(4, 'EU_CR90_Corvette', 'Corellian_Corvette')
  ]
};
if (!FLEETS[kind]) throw new Error('no such battle: ' + kind);
const many = +arg('--times', 1); // the same fleets several times over
const picked = {};
for (const [side, list] of Object.entries(FLEETS[kind]))
  picked[side] = Array.from({ length: many }, () => list.map(names => names.map(n => db.type(n)).find(Boolean))).flat();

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
    globalValues: () => ({}),
    techLevels: () => ({}),
    blackMarketOwned: () => ({})
  },
  GalacticGame.prototype
);
const setup = await stageWarBattle({
  game,
  db,
  planet: galaxy.planets.find(p => !p.background && p.type.str('Space_Tactical_Map').trim()),
  me: 'Empire',
  foe: 'Rebel',
  ...picked
});
setup.popCap = 1000; // everything on the field at once
const pop = side => side.units.reduce((n, u) => n + db.type(u.type).num('Population_Value', 0), 0);
const host = await hostBattle(setup, { seed, port: 0, log() {}, realtime: false }),
  world = host.world;
world.fog = process.argv.includes('--fog');
Object.defineProperty(world.goals, 'deadline', {
  get: () => undefined,
  set(at) {
    if (at !== undefined) world.goals.budget = 80;
  }
});

// ---- the digest: everything that decides what comes next ----
const { simRandomState } = await load('public/js/game/simrandom.js');
const F = new Float64Array(1),
  U = new Uint32Array(F.buffer);
let h = 0;
const mixInt = v => (h = Math.imul(h ^ (v | 0), 0x01000193) ^ (h >>> 15)),
  mix = v => {
    if (typeof v === 'number') {
      F[0] = v;
      mixInt(U[0]);
      mixInt(U[1]);
    } else if (typeof v === 'string') for (let i = 0; i < v.length; i++) mixInt(v.charCodeAt(i));
    else if (v && typeof v === 'object') mix(v.id ?? -2);
    else mixInt(v === true ? 1 : v === false ? 2 : v === null ? 3 : 4);
  };
const numbers = o => {
  for (const k in o) if (typeof o[k] === 'number' || typeof o[k] === 'boolean') mix(o[k]);
};
const UNIT =
  'id x y z heading speed roll pitch dead health shield shieldTick shieldDownTimer maxSpeed turnRate accel maxShield target scanTimer seenBy cloaked lastHitTime lastAttacker turnVel fstate flyTimer pickAt lossRate hurtByNext spawnTimer ionUntil inNebula inAsteroids slotX slotY cruise going coasted l1x l1y l1z l2x l2y l2z'.split(
    ' '
  );
const HP = 'health alive cooldown pulsesLeft pulseTimer fireIndex fireYaw target'.split(' ');
const SHOT = 'id x y z vx vy vz age flown speed dead target damage'.split(' ');
function digest() {
  h = 0x811c9dc5 | 0;
  mix(world.time);
  for (const x of simRandomState()) mix(x);
  for (const p of world.players) {
    mix(p.credits);
    numbers(p.stats);
  }
  mixInt(world.units.length);
  for (const u of world.units) {
    for (const k of UNIT) mix(u[k]);
    mix(u.targetHp ? u.targetHp.unit.id * 100 + u.targetHp.unit.hardpoints.indexOf(u.targetHp) : -1);
    for (const e of u.enemies) mixInt(e.id);
    numbers(u.mods);
    numbers(u.bonus);
    if (u.energy) numbers(u.energy);
    if (u.order) {
      mix(u.order.kind);
      mix(u.order.target);
      numbers(u.order);
    }
    for (const a of u.abilities) numbers(a);
    for (const p of u.hardpoints) {
      for (const k of HP) mix(p[k]);
      mix(p.targetHp ? p.targetHp.unit.hardpoints.indexOf(p.targetHp) : -1);
    }
    for (const g of u.weapons || (u.weapon ? [u.weapon] : [])) numbers(g);
  }
  for (const s of world.squads) {
    mix(s.id);
    mix(s.x);
    mix(s.y);
    mix(s.target);
    mix(s.order?.kind);
    mixInt(s.fighters.length);
  }
  mixInt(world.projectiles.length);
  for (const s of world.projectiles) for (const k of SHOT) mix(s[k]);
  return h >>> 0;
}

const ms = [],
  lines = [];
let peak = 0,
  craft = 0,
  shots = 0,
  unitsSum = 0;
for (let step = 0; step < steps && !host.game.over; step++) {
  if (step % every === 0) lines.push(step + ' ' + digest().toString(16));
  for (let spin = 0; !world.paths.ready(); spin++) {
    if (spin > 200000) throw new Error('route answers never arrived');
    await new Promise(r => setImmediate(r));
  }
  const from = performance.now();
  host.step(1);
  if (step >= skip) {
    ms.push(performance.now() - from);
    unitsSum += world.units.length;
  }
  if (process.env.TRACE && step % 600 === 0) {
    const s = world.units.filter(u => !u.dead && !u.isFighter),
      team = t => s.filter(u => u.player.team.id === t),
      mid = t => ['x', 'y'].map(k => Math.round(team(t).reduce((n, u) => n + u[k], 0) / team(t).length));
    console.log(
      step,
      'ships',
      team(0).length,
      team(1).length,
      'craft',
      world.units.filter(u => !u.dead && u.isFighter).length,
      mid(0),
      mid(1),
      'shots',
      world.projectiles.length,
      'hyper',
      world.units.filter(u => u.hyper).length
    );
  }
  peak = Math.max(peak, world.units.length);
  craft = Math.max(craft, world.units.filter(u => u.isFighter && !u.dead).length);
  shots = Math.max(shots, world.projectiles.length);
  if (step % 10 === 0) await new Promise(r => setImmediate(r));
}
lines.push('end ' + digest().toString(16));
if (digestFile) writeFileSync(digestFile, lines.join('\n') + '\n');
const sorted = ms.slice().sort((a, b) => a - b),
  mean = ms.reduce((a, b) => a + b, 0) / Math.max(1, ms.length);
let all = 0;
for (const l of lines) for (let i = 0; i < l.length; i++) all = Math.imul(all ^ l.charCodeAt(i), 0x01000193);
console.log(
  `bench-war ${kind}${mod ? ' (mod)' : ''} seed ${seed}: population ${pop(setup.campaign.defender)} v ${pop(setup.campaign.attacker)}, ` +
    `${lines.length} digests ${(all >>> 0).toString(16)}, peak ${peak} units (${craft} craft), ${shots} shots, mean ${(unitsSum / ms.length).toFixed(0)} units`
);
console.log(
  `  step mean ${mean.toFixed(3)} median ${sorted[sorted.length >> 1]?.toFixed(3)} p95 ${sorted[Math.floor(sorted.length * 0.95)]?.toFixed(3)} max ${sorted.at(-1)?.toFixed(2)} ms over ${ms.length} steps`
);
await host.stop();
process.exit(0);
