// Galactic War fork (GPL-3.0-or-later): Mar Tuuk, Whorm Loathsom, Durge and Avi Singh (war/separatists.js, study.js, envoy.js, decision
// 465): when they come, their cards, what they do in a battle and on the map, and that a save keeps it. Needs the game and Remake.
//
//   node tools/test-war-separatists.mjs
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { bootWar, gamePath } from '../war/headless.mjs';

const mod = process.env.SWR_REMAKE || 'C:/Program Files (x86)/Steam/steamapps/workshop/content/32470/3372762649';
try {
  gamePath();
  if (!existsSync(mod)) throw 0;
} catch {
  console.log('skipped: no game install or no Remake at', mod);
  process.exit(0);
}
const war = await bootWar({ mod, seed: 7 }),
  { db } = await import('../public/js/gamedata.js'),
  { HERO_BACK, heroOf, isHeroShip, RAXUS, REGEN, STUDY, studied, THEATRE } = await import('../public/js/game/war/heroshipdata.js'),
  { heroWait, tendHeroShips } = await import('../public/js/game/war/heroships.js'),
  { isForceHero } = await import('../public/js/game/war/shroud.js'),
  { heroRosters } = await import('../public/js/game/war/autoheroes.js'),
  { studyCard, studyEnds, studyLoss, studyMeets, studySetup, studyShares } = await import('../public/js/game/war/study.js'),
  { raxusPick, raxusStep, raxusText } = await import('../public/js/game/war/envoy.js'),
  { voicePlace, voiceShare } = await import('../public/js/game/war/raxusvoice.js'),
  { planetIncome } = await import('../public/js/game/galacticeconomy.js'),
  { WarAI } = await import('../public/js/game/war/ai/warai.js'),
  { WAR_NOTICES } = await import('../public/js/game/war/notices.js'),
  { warView } = await import('../public/js/game/war/seatwire.js'),
  { placeStartingForce, stampIds } = await import('../public/js/game/galaxy.js');
for (let i = 0; i < 2000 && !(war.game.ai.era && war.game.ai.fightTools && i > 20); i++) await war.step();
const { galaxy: g, game } = war,
  ai = game.ai,
  key = x => String(x || '').toUpperCase(),
  T = n => db.type(n),
  typeOf = u => u.carries || u.type,
  HEROES = ['avi', 'tuuk', 'loathsom', 'durge'],
  ships = hero => g.fleets.flatMap(f => f.units.filter(u => !u.dead && isHeroShip(typeOf(u).name, hero)).map(u => ({ f, u }))),
  there = () => HEROES.map(h => ships(h).length).join(''),
  tend = () => {
    for (let i = 0; i < 2; i++) {
      tendHeroShips(ai);
      ai.time += 31;
      tendHeroShips(ai);
    }
    stampIds(g);
  };

// ---- the cards
const card = t =>
  t
    .list('Encyclopedia_Text')
    .map(id => db.t(id))
    .join(' ');
for (const [name, face, back, says] of [
  ['War_Tuuk_Providence', 'WAR_CARD_TUUK.PNG', 'warship', ['3% more damage', 'up to 15%', 'lost ships worth 25 population']],
  ['War_Loathsom_Munificent', 'WAR_CARD_LOATHSOM.PNG', 'warship', [`again ${THEATRE.recharge} seconds after`, '50,000', 'shoot freely']],
  [
    'War_Durge_Munificent',
    'WAR_CARD_DURGE.PNG',
    'durge',
    ['1% of its hull and hard points a second', 'every 15 seconds a lost hard point', '50% of that rate', 'back in 3 minutes', 'usual 10']
  ],
  [
    'War_Singh_Tariff',
    'WAR_CARD_SINGH.PNG',
    'light',
    ['within 2 jumps', '20% more', '5 minutes', '40 minutes', 'never wins over a capital']
  ]
]) {
  const t = T(name);
  assert.ok(t.bool('Is_Named_Hero') && t.num('Tech_Level') === 99 && heroOf(name), name);
  for (const s of says) assert.ok(card(t).includes(s), `${s} in: ${card(t)}`);
  assert.equal(t.str('Icon_Name'), T(face)?.str('Icon_Name') || face, 'a portrait');
  assert.ok(!/undefined|NaN|TEXT_/.test(card(t) + db.t(t.str('Text_ID'))), card(t));
  assert.equal(heroWait(name, 0), HERO_BACK[back]);
  assert.equal(isForceHero(t), false);
}
assert.ok(HERO_BACK.durge * 3 < HERO_BACK.light);
// nobody of theirs is in the mod already, and their hulls name nobody else
const NAMES = /tuuk|loathsom|durge|\bsingh/i,
  ours = [...db.types.values()].filter(t => NAMES.test(t.name) || NAMES.test(db.t(t.str('Text_ID')))).map(t => t.name);
assert.deepEqual([...new Set(ours)].sort(), ['War_Durge_Munificent', 'War_Loathsom_Munificent', 'War_Singh_Tariff', 'War_Tuuk_Providence']);
for (const [name, says] of [
  ['War_Tuuk_Providence', 'Captain Mar Tuuk'],
  ['War_Loathsom_Munificent', 'General Whorm Loathsom'],
  ['War_Durge_Munificent', 'Durge'],
  ['War_Singh_Tariff', 'Senator Avi Singh']
]) {
  assert.ok(db.t(T(name).str('Text_ID')).includes(says), db.t(T(name).str('Text_ID')));
  assert.ok(!/grievous|trench|dooku|ventress|gunray|kalani|necrosis/i.test(db.t(T(name).str('Text_ID')) + card(T(name))), card(T(name)));
  console.log(`${db.t(T(name).str('Text_ID'))}: ${card(T(name))}`);
}

// ---- when they come; one of each, the CIS's
assert.equal(there(), '0000');
for (const [level, now] of [
  [1, '0000'],
  [2, '1000'],
  [3, '1110'],
  [4, '1111'],
  [5, '1111']
]) {
  ai.era.level = level;
  tend();
  assert.equal(there(), now, 'era ' + level);
}
for (const h of HEROES) assert.equal(ships(h)[0].f.owner, 'CIS', h);

/** Puts a hero's ship at a world, in a fleet of its own. */
function send(hero, p) {
  const { f, u } = ships(hero)[0];
  f.units.splice(f.units.indexOf(u), 1);
  g.fleets = g.fleets.filter(x => x.units.length);
  g.fleets.push({ owner: 'CIS', units: [u], planet: p, pos: null, path: [], dest: -1, leg: null, slot: 0 });
  return u;
}
const cis = g.planets.filter(p => key(p.owner) === 'CIS' && !p.warPlaceholder && !p.destroyed);

// ---- Mar Tuuk: what he learns
{
  const p = cis[0],
    he = send('tuuk', p.index),
    foe = placeStartingForce(p, 'Empire', T('Star_Destroyer'), g.fleets),
    lose = (n, owner = 'Empire') => studyLoss(ai, { type: { num: () => n } }, p, owner),
    meets = (fought = null) => studyMeets(ai, p, ['Empire', 'CIS'], fought);
  assert.ok(foe);
  const fight = (lost, fought) => {
    meets(fought);
    if (lost) lose(lost);
    studyEnds(ai, p);
  };
  fight(0);
  fight(STUDY.least - 1);
  assert.deepEqual(ai.study.n, {}, 'a skirmish teaches nothing');
  // what his own side or another loses teaches nothing about the Empire
  meets();
  lose(200, 'CIS');
  lose(STUDY.least - 1);
  studyEnds(ai, p);
  assert.deepEqual(ai.study.n, {});
  // nor a battle of others beside which he was parked: neither fought by hand, nor worked out
  fight(90, new Map());
  studyMeets(ai, p, ['Empire', 'RebelAlliance']);
  lose(90);
  studyEnds(ai, p);
  studyMeets(ai, p, ['Empire', 'RebelAlliance'], ['Empire', 'RebelAlliance']);
  lose(90);
  studyEnds(ai, p);
  assert.deepEqual(ai.study.n, {});
  fight(STUDY.least);
  assert.deepEqual(ai.study.n, { EMPIRE: 1 });
  // withdrawn before the end is told: he was there
  meets(new Map([[he, '0:0']]));
  lose(50);
  send('tuuk', cis[1].index);
  studyEnds(ai, p);
  assert.equal(ai.study.n.EMPIRE, 2);
  // a battle without him, and one that he does not come out of
  fight(50);
  assert.equal(ai.study.n.EMPIRE, 2);
  send('tuuk', p.index);
  meets();
  lose(50);
  he.dead = true;
  studyEnds(ai, p);
  he.dead = false;
  assert.equal(ai.study.n.EMPIRE, 2, 'he learns nothing from his own loss, and forgets nothing');
  assert.deepEqual([1, 5, 9].map(studied), [STUDY.step, STUDY.most, STUDY.most]);
  // his card, and that a joined page has it
  studyCard(ai.study);
  assert.ok(
    card(T('War_Tuuk_Providence')).includes('So far: 6% against ' + db.t(db.faction('Empire').str('Text_ID'))),
    card(T('War_Tuuk_Providence'))
  );
  assert.deepEqual(JSON.parse(JSON.stringify(warView(game))).ai.study, { n: { EMPIRE: 2 } });
  // a battle he is in carries it
  const setup = at => studySetup(game, { mode: 'space', campaign: { planet: at } }).campaign.warStudy;
  assert.deepEqual(setup(p.index), { EMPIRE: 0.06 });
  assert.deepEqual(setup(cis[1].index), { EMPIRE: 0.06 }, 'any other too: he may come late');
  // through the engine: a battle that was fought, first one his side holds, then one it withdraws from
  const fought = (winner, victoryType, dies, most = 9) => {
    const alive = [];
    let lost = 0;
    g.fleets.forEach((f, fi) =>
      f.units.forEach((u, ui) => (f.planet === p.index && dies(u, f) && lost < most ? lost++ : alive.push(fi + ':' + ui)))
    );
    assert.ok(lost > 0);
    const station = p.station ? { station: p.station.name, stationLevel: p.spaceLevel } : {};
    game.applyResult({ mode: 'space', planet: p.index, sides: ['Empire', 'CIS'], winner, victoryType, alive, ...station });
  };
  const force = (owner, type, n) => {
      for (let i = 0; i < n; i++) placeStartingForce(p, owner, T(type), g.fleets);
      stampIds(g);
    },
    destroyer = (u, f) => key(f.owner) === 'EMPIRE' && typeOf(u).name === 'Star_Destroyer';
  force('Empire', 'Star_Destroyer', 4);
  force('CIS', 'Providence_Destroyer_CIS', 1);
  fought('defender', 0, destroyer, 3);
  assert.equal(ai.study.n.EMPIRE, 3, 'a fought battle counts');
  send('tuuk', p.index);
  force('Empire', 'Star_Destroyer', 4);
  fought('attacker', 11, destroyer, 3);
  assert.ok(ships('tuuk').length && (ships('tuuk')[0].f.leg || ships('tuuk')[0].f.planet !== p.index), 'he has left');
  assert.equal(ai.study.n.EMPIRE, 4, 'and one he withdrew from');
  assert.equal(ai.study.now, undefined);
  ai.study.n.EMPIRE = 2;
  for (const f of g.fleets) if (f.planet === p.index && !f.leg && key(f.owner) === 'EMPIRE') f.units.length = 0;
  g.fleets = g.fleets.filter(f => f.units.length);
  p.owner = 'CIS';
  force('Empire', 'Star_Destroyer', 2);
  force('CIS', 'Providence_Destroyer_CIS', 8);
  send('tuuk', p.index);
  // and a battle worked out by the war itself
  game.battles.space(p.index, 'Empire', 'CIS');
  assert.equal(ai.study.now, undefined);
  assert.ok(ships('tuuk').length);
  assert.equal(ai.study.n.EMPIRE, 3, 'the engine tells of it');
  tend();
  if (!ships('tuuk').length) {
    ai.time += HERO_BACK.warship + 60;
    tend();
  }
  for (const f of g.fleets) if (f.planet === p.index && key(f.owner) === 'EMPIRE') f.units.length = 0;
  g.fleets = g.fleets.filter(f => f.units.length);
}

// ---- Avi Singh: what is near him earns more
const links = p => g.links[p].map(l => l.to);
{
  const home = cis.find(p => links(p.index).some(q => key(g.planets[q].owner) === 'CIS')) || cis[0];
  send('avi', cis.at(-1).index);
  const before = cis.map(p => planetIncome(g, p));
  send('avi', home.index);
  assert.equal(voicePlace(g), home.index);
  const near = new Set([home.index, ...links(home.index), ...links(home.index).flatMap(links)]);
  for (const p of cis) assert.equal(voiceShare(g, p), near.has(p.index) ? RAXUS.income : 0, p.name);
  const far = cis.map(p => planetIncome(g, p)),
    { f } = ships('avi')[0];
  f.leg = {};
  const plain = cis.map(p => planetIncome(g, p));
  f.leg = null;
  assert.ok(Math.abs(far[cis.indexOf(home)] / plain[cis.indexOf(home)] - 1 - RAXUS.income) < 1e-4, 'a fifth more');
  assert.ok(plain.every((n, i) => near.has(cis[i].index) || n === far[i]) && before.length);
  assert.equal(
    voiceShare(
      g,
      g.planets.find(p => key(p.owner) === 'EMPIRE')
    ),
    0,
    'CIS worlds only'
  );
  const sum = l => Math.round(l.reduce((a, b) => a + b, 0));
  console.log(`Avi Singh at ${home.name}: the CIS earns ${sum(far)} a payment, ${sum(plain)} without him`);
}

// ---- ... and he wins a world over
{
  const told = [];
  game.warRaxus = (what, p, at) => told.push([what, p.name, at.name]);
  assert.ok(WAR_NOTICES.includes('warRaxus'), 'every page is told');
  // a world next door for him, whatever this war's map has there
  const at = cis.find(p => links(p.index).some(q => !g.players.some(o => o.home === q) && key(g.planets[q].owner) !== 'CIS')),
    world = g.planets[links(at.index).find(q => !g.players.some(o => o.home === q) && key(g.planets[q].owner) !== 'CIS')],
    zones = game.warZones,
    clear = () => {
      g.fleets = g.fleets.filter(f => f.planet !== world.index || f.leg);
      world.owner = 'Independents';
      world.stationOwner = world.station ? 'Independents' : null;
      placeStartingForce(world, 'Independents', T('Munificent_Frigate_CIS'), g.fleets);
    };
  for (const q of links(at.index)) if (q !== world.index && key(g.planets[q].owner) === 'INDEPENDENTS') g.planets[q].owner = 'CIS';
  clear();
  send('avi', at.index);
  const step = secs => {
    for (let i = 0; i < secs; i += 5) {
      ai.time += 5;
      raxusStep(ai);
    }
  };
  // a capital, a side's world, one with somebody else's ships, or a battle: no
  const player = g.players.find(p => key(p.faction) === 'CSA') || g.players[0],
    home = player.home;
  player.home = world.index;
  assert.equal(raxusPick(ai, at.index), -1, 'never a capital');
  player.home = home;
  for (const owner of ['Pirates', 'Empire', 'CSA']) {
    world.owner = owner;
    assert.equal(raxusPick(ai, at.index), -1, owner);
  }
  world.owner = 'Independents';
  assert.equal(raxusPick(ai, at.index), world.index);
  for (const p of [at.index, world.index]) {
    game.warZones = { zones: new Map(), at: q => (q === p ? {} : null) };
    assert.equal(raxusPick(ai, at.index), -1, 'not while there is a battle');
  }
  game.warZones = { zones: new Map(), at: () => null };
  placeStartingForce(world, 'Empire', T('Star_Destroyer'), g.fleets);
  assert.equal(raxusPick(ai, at.index), -1);
  clear();

  // it begins, and stops when he leaves
  ai.raxus = { next: 0 };
  step(10);
  assert.deepEqual(told.pop(), ['began', world.name, at.name]);
  step(RAXUS.stay / 2);
  send('avi', cis.find(p => p !== at).index);
  step(5);
  assert.equal(told.pop()[0], 'stopped');
  assert.equal(key(world.owner), 'INDEPENDENTS');
  assert.ok(ai.raxus.next > ai.time + RAXUS.again - 10);
  send('avi', at.index);
  step(RAXUS.again - 20);
  assert.ok(!ai.raxus.on, 'he waits before he tries again');
  // begun again; a battle that is settled at once, with no zone, ends it
  step(40);
  assert.ok(ai.raxus.on);
  placeStartingForce(world, 'Empire', T('Star_Destroyer'), g.fleets);
  stampIds(g);
  game.battles.space(world.index, 'Empire', 'Independents');
  clear();
  step(5);
  assert.ok(!ai.raxus.on && told.pop()[0] === 'stopped');
  // a fleet nobody can see doesn't, or it would give itself away
  ai.raxus = { next: 0 };
  step(5);
  assert.ok(ai.raxus.on);
  placeStartingForce(world, 'Empire', T('Star_Destroyer'), g.fleets);
  const ghost = g.fleets.at(-1);
  assert.equal(key(ghost.owner), 'EMPIRE');
  for (const u of ghost.units) u.stealth = true;
  step(20);
  assert.ok(ai.raxus.on, 'hidden');
  for (const u of ghost.units) u.stealth = false;
  step(5);
  assert.ok(!ai.raxus.on, 'seen');
  told.length = 0;
  clear();
  // and kept by a save
  ai.raxus = { next: 0 };
  step(5);
  assert.ok(ai.raxus.on);
  const snap = JSON.parse(JSON.stringify(ai.snapshot())),
    other = new WarAI(game, {});
  other.restore(snap);
  assert.deepEqual([other.raxus, other.study], [ai.raxus, ai.study]);
  const theirs = g.fleets.filter(f => f.planet === world.index && !f.leg).flatMap(f => f.units).length;
  assert.ok(theirs > 0);
  step(RAXUS.stay + 10);
  assert.deepEqual([key(world.owner), told.at(-1)[0]], ['CIS', 'won']);
  const now = g.fleets.filter(f => f.planet === world.index && !f.leg);
  assert.ok(now.every(f => key(f.owner) === 'CIS') && now.flatMap(f => f.units).length === theirs, 'with its ships');
  if (world.station) assert.equal(key(world.stationOwner), 'CIS');
  assert.ok(ai.raxus.next > ai.time + RAXUS.rest - 60);
  for (const what of ['began', 'won', 'stopped']) assert.ok(!/undefined|NaN/.test(raxusText(what, 'Ord', 'Raxus')));

  // the computer keeps him out of the attacks, and away from danger
  const side = ai.sides.get('CIS');
  assert.ok(side);
  ai.think(side);
  const nid = ships('avi')[0].u.nid,
    holders = [...side.fleets.values()].filter(f => f.members.has(nid));
  assert.deepEqual(
    holders.map(f => f.kind),
    ['envoy']
  );
  const from = cis.find(p => links(p.index).some(q => key(g.planets[q].owner) === 'CIS'));
  for (const f of g.fleets.filter(f => key(f.owner) === 'EMPIRE' && f.planet === from.index)) f.units.length = 0;
  send('avi', from.index);
  placeStartingForce(from, 'Empire', T('Executor_Star_Dreadnought'), g.fleets);
  g.time += 1;
  ai.time += 10;
  ai.think(side);
  assert.ok(ships('avi')[0].f.leg, 'he flies from an enemy fleet');
  game.warZones = zones;
}

// ---- battles that are not fought
{
  const c = (type, owner, power = 1000) => ({ original: T(type), type: T(type), owner, power, spawnPower: 0 }),
    gain = (study, ...rosters) => {
      heroRosters(rosters, undefined, study);
      return rosters.map(r => r.map(x => Math.round((x.warDrain ?? 1) * 1000) / 1000));
    },
    empire = () => [c('Star_Destroyer', 'Empire')];
  assert.deepEqual(gain({ EMPIRE: 0.15 }, [c('War_Tuuk_Providence', 'CIS'), c('Recusant_Destroyer_CIS', 'CIS')], empire()), [
    [1.15, 1.15],
    [1]
  ]);
  assert.deepEqual(gain({ PIRATES: 0.15 }, [c('War_Tuuk_Providence', 'CIS')], empire()), [[1], [1]]);
  assert.deepEqual(gain({ EMPIRE: 0.15 }, [c('Recusant_Destroyer_CIS', 'CIS')], empire()), [[1], [1]], 'not without him');
  assert.deepEqual(
    gain({ EMPIRE: 0.12 }, [c('War_Tuuk_Providence', 'CIS')], [c('Star_Destroyer', 'Empire'), c('MC80_Star_Cruiser_RA', 'RebelAlliance')]),
    [[1.06], [1, 1]],
    'by how much of the enemy he knows'
  );
  assert.deepEqual(gain(null, [c('War_Loathsom_Munificent', 'CIS'), c('War_Durge_Munificent', 'CIS')], empire()), [
    [1 + THEATRE.auto, 1 + REGEN.auto],
    [1]
  ]);
}

// ---- in a battle
const { parseAbilities, useAbility } = await import('../public/js/game/abilities.js'),
  { execute } = await import('../public/js/game/commands.js'),
  { theatreNeeded } = await import('../public/js/game/war/separatists.js'),
  { applyWarCommander } = await import('../public/js/game/war/commanderbattle.js'),
  { heroWords } = await import('../public/js/game/war/herowords.js'),
  { warUseAbilities } = await import('../public/js/game/war/battleabilities.js'),
  { abilityStates } = await import('../public/js/game/war/abilitystate.js'),
  { lookOf, STATES } = await import('../public/js/game/war/abilityfamily.js'),
  { warHardpointsFor } = await import('../public/js/game/war/hardpoints.js'),
  { snapshot, restore } = await import('../public/js/game/savegame.js'),
  THREE = await import('../public/vendor/three/build/three.module.js'),
  { World, Team, Player, modelsForType, resetEntityIds } = await import('../public/js/game/sim.js'),
  { preloadModels } = await import('../public/js/model.js'),
  { loadMap } = await import('../public/js/ted.js'),
  { seedSim } = await import('../public/js/game/simrandom.js');
const TUUK = 'War_Tuuk_Providence',
  LOATHSOM = 'War_Loathsom_Munificent',
  DURGE = 'War_Durge_Munificent',
  SD = 'Star_Destroyer',
  ALLY = 'Providence_Destroyer_CIS',
  models = new Set();
for (const n of [TUUK, LOATHSOM, DURGE, 'War_Singh_Tariff', SD, ALLY]) modelsForType(T(n), null, models, new Set());
await preloadModels([...models].filter(Boolean));
const map = await loadMap('RM01_Space_Planet_Kuat.TED');
map.warScale = 2; // (a war's battle is known by it: war/entryareas.js)
const nothing = new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => 0 : nothing), apply: () => undefined });
function battle(seed = 5) {
  resetEntityIds();
  seedSim(seed);
  const w = new World({ scene: new THREE.Scene(), fx: nothing, audio: nothing, map });
  w.modelOpts = { headless: true };
  w.artReady = () => true;
  w.onEvent = () => {};
  w.fog = false;
  w.skirmish = true;
  w.warHardpoints = warHardpointsFor({ warBattle: true });
  assert.ok(w.warHardpoints);
  const ps = ['CIS', 'Empire'].map((n, i) => w.addPlayer(new Player(i, w.addTeam(new Team(i, n)), { credits: 0 }))),
    one = e => e.fighters?.[0] || e,
    put = (n, p, x, y, still = true) => {
      const e = w.spawn(T(n), ps[p], x, y);
      for (const u of e.fighters || [e]) Object.assign(u, { hyper: null, holdFire: still });
      if (still && !one(e).isFighter) e.setOrder({ kind: 'idle', held: true });
      return e;
    },
    run = (seconds, each) => {
      for (let i = 0; i < Math.round(seconds * 30); i++) {
        w.update(1 / 30);
        each?.();
      }
    };
  return { w, ps, put, run, one };
}
const st = (u, kind) => (u.fighters?.[0] || u).abilities.find(s => s.def.kind === kind),
  has = (w, u, state) => abilityStates(w).find(r => r[0] === u && r[1] === state);

const near = (a, b, d = 1e-6) => assert.ok(Math.abs(a - b) < d, `${a} is not ${b}`),
  /** Damage one hit does to a ship, shields and all. */
  hit = (w, t, from, n = 100) => {
    const was = [t.health, t.shield, t.shieldDownTimer, t.lastHitTime];
    t.shield = t.maxShield;
    w.damage(t, n, { damageType: 'Damage_Default', from, attacker: from.player });
    const done = t.maxShield - t.shield;
    [t.health, t.shield, t.shieldDownTimer, t.lastHitTime] = was;
    return done;
  };

// ---- Mar Tuuk in a battle
{
  const { w, put, run } = battle();
  applyWarCommander(w, { warStudy: { EMPIRE: 0.15 } }, null);
  const he = put(TUUK, 0, 0, 0),
    by = put(ALLY, 0, 1500, 0),
    foe = put(SD, 1, 0, 2500),
    plain = hit(w, foe, by),
    back = hit(w, by, foe);
  run(1);
  near(hit(w, foe, by) / plain, 1.15);
  near(hit(w, by, foe) / back, 1);
  assert.ok(has(w, he, 'studied') && has(w, he, 'says-studied')[2] === 15);
  w.kill(he, null);
  run(1);
  near(hit(w, foe, by) / plain, 1);
  // one who comes late brings it with him
  put(TUUK, 0, 0, -1500);
  run(1);
  near(hit(w, foe, by) / plain, 1.15);
}

// ---- Whorm Loathsom
{
  const def = parseAbilities(T(LOATHSOM)).find(d => d.kind === THEATRE.kind);
  assert.deepEqual([def.label, def.target, def.duration, def.recharge], ['Theatre Shield', 'none', THEATRE.lasts, THEATRE.recharge]);
  assert.ok(def.description === THEATRE.about && !/undefined|NaN/.test(def.description));
  assert.ok(STATES.theatre.look && STATES.studied.look);
  const { w, ps, put, run } = battle(),
    he = put(LOATHSOM, 0, 0, 0),
    by = put(ALLY, 0, 1200, 0),
    out = put(ALLY, 0, THEATRE.radius + 900, 0),
    foe = put(SD, 1, 0, 4000),
    inside = put(SD, 1, 0, 1000),
    full = hit(w, by, foe);
  assert.ok(full > 0 && !has(w, he, 'theatre'));
  // by hand, as a page sends it
  assert.ok(execute(w, ps[0], { c: 'ability', u: [he.id], kind: THEATRE.kind, on: 1 }).ok);
  run(0.3);
  const left = () => st(he, THEATRE.kind).data?.left;
  assert.equal(hit(w, by, foe), 0, 'from outside');
  assert.equal(hit(w, he, foe), 0, 'his own ship too');
  assert.ok(left() < THEATRE.strength && left() > THEATRE.strength - 1000);
  near(hit(w, by, inside), full);
  near(hit(w, out, foe), full);
  near(hit(w, inside, by), hit(w, foe, by));
  assert.equal(has(w, he, 'theatre')[2], 100);
  // everyone sees it weaken
  st(he, THEATRE.kind).data.left = THEATRE.strength * 0.2;
  assert.deepEqual([has(w, he, 'theatre')[2], has(w, he, 'says-theatre')[2]], [20, 0]);
  // what is more than it has left goes through, and then it is gone
  st(he, THEATRE.kind).data.left = 40;
  assert.ok(hit(w, by, foe) > 0 && hit(w, by, foe) <= full);
  run(0.2);
  assert.ok(!st(he, THEATRE.kind).active && st(he, THEATRE.kind).cooldown > THEATRE.recharge - 2);
  near(hit(w, by, foe), full);
  // called off by hand, it takes nothing more
  st(he, THEATRE.kind).cooldown = 0;
  assert.equal(w.useAbility(he, THEATRE.kind, true), null);
  run(0.5);
  assert.equal(hit(w, by, foe), 0);
  assert.equal(w.useAbility(he, THEATRE.kind, false), null);
  near(hit(w, by, foe), full);
  // by the clock
  st(he, THEATRE.kind).cooldown = 0;
  assert.equal(w.useAbility(he, THEATRE.kind, true), null);
  run(THEATRE.lasts - 1);
  assert.ok(st(he, THEATRE.kind).active);
  run(1.5);
  assert.ok(!st(he, THEATRE.kind).active && !has(w, he, 'theatre'));
  // the computer: when ships beside him are shot at from outside
  st(he, THEATRE.kind).cooldown = 0;
  by.lastHitTime = he.lastHitTime = -99;
  warUseAbilities(w, he);
  assert.ok(!theatreNeeded(w, he) && !st(he, THEATRE.kind).active);
  by.lastHitTime = he.lastHitTime = w.time;
  warUseAbilities(w, he);
  assert.ok(st(he, THEATRE.kind).active);
  // with him gone it is gone
  run(0.3);
  assert.equal(hit(w, by, foe), 0);
  w.kill(he, null);
  near(hit(w, by, foe), full);
}
{
  // how long it holds, and what the asking costs
  for (const n of [1, 3]) {
    const { w, put, run } = battle(11),
      he = put(LOATHSOM, 0, 0, 0),
      by = put(ALLY, 0, 0, 700);
    for (let i = 0; i < n; i++) put(SD, 1, 2600, 700 + (i - 1) * 900, false).setOrder({ kind: 'attack', target: by });
    run(10);
    w.useAbility(he, THEATRE.kind, true);
    const from = w.time;
    let to = 0;
    run(THEATRE.lasts + 1, () => !st(he, THEATRE.kind).active && (to ||= w.time));
    console.log(`a Theatre Shield under the guns of ${n} Star Destroyer${n > 1 ? 's' : ''} lasts ${(to - from).toFixed(0)} s`);
  }
}

// ---- Durge
{
  const { w, put, run } = battle(),
    he = put(DURGE, 0, 0, 0),
    parts = he.hardpoints.filter(h => h.destroyable),
    lost = () => parts.filter(h => !(h.health > 0)).length,
    half = () => {
      he.health = he.maxHealth * 0.5;
      for (const h of parts) h.health = h.maxHealth * 0.5;
    },
    heavy = () => {
      he.lossRate = he.maxHealth;
      he.lossAt = w.time;
    };
  assert.ok(parts.length > 4, 'a hull that can lose hard points');
  half();
  run(10);
  near(he.health / he.maxHealth, 0.5 + 10 * REGEN.hull, 0.015);
  near(parts[0].health / parts[0].maxHealth, 0.5 + 10 * REGEN.hull, 0.015);
  assert.ok(has(w, he, 'mend') && has(w, he, 'says-regen')[2] === 0);
  // under heavy fire
  half();
  heavy();
  run(10, heavy);
  near(he.health / he.maxHealth, 0.5 + 10 * REGEN.hull * REGEN.slowed, 0.015);
  assert.ok(!has(w, he, 'mend') && has(w, he, 'says-regen')[2] === 1);
  // the lost ones come back one by one, but not then
  parts[0].health = parts[1].health = parts[2].health = 0;
  run(REGEN.every * 2, heavy);
  assert.equal(lost(), 3);
  he.lossRate = 0;
  run(REGEN.every);
  assert.equal(lost(), 2);
  assert.ok(Math.max(...parts.slice(0, 3).map(h => h.health / h.maxHealth)) >= REGEN.grown);
  run(REGEN.every * 2 + 80);
  assert.equal(lost(), 0);
  assert.equal(he.health, he.maxHealth);
  assert.ok(parts.every(h => h.health === h.maxHealth) && !has(w, he, 'says-regen'));
}
for (const foes of [['Victory_Destroyer'], [SD], [SD, SD], [SD, SD, SD]])
  for (const n of [DURGE, 'Munificent_Frigate_CIS']) {
    for (const f of foes) modelsForType(T(f), null, models, new Set());
    await preloadModels([...models].filter(Boolean));
    const { w, put, run } = battle(4),
      he = put(n, 0, 0, 0, false),
      them = foes.map((f, i) => put(f, 1, 1200, (i - (foes.length - 1) / 2) * 900, false));
    he.setOrder({ kind: 'attack', target: them[0] });
    for (const f of them) f.setOrder({ kind: 'attack', target: he });
    let at = 0;
    run(240, () => he.dead && (at ||= w.time));
    console.log(
      `${n} against ${foes.join(' + ')}: ${at ? `lost after ${at.toFixed(0)} s` : `${Math.round((100 * he.health) / he.maxHealth)}% hull after 240 s`}`
    );
    if (foes.length > 1 && n === DURGE) assert.ok(at, 'fire enough still kills him');
  }

// ---- a saved battle, which is what a page that joins one is given too
{
  const from = battle(),
    he = from.put(LOATHSOM, 0, 0, 0),
    foe = from.put(SD, 1, 0, 4000);
  from.put(ALLY, 0, 1000, 0);
  assert.equal(useAbility(from.w, he, THEATRE.kind, true), null);
  from.run(5);
  const by = from.w.units.find(u => u.type === T(ALLY));
  hit(from.w, by, foe, 9000);
  const rig = { x: 0, y: 0, dist: 1, yaw: 0, pitch: 0 },
    setup = { mapFile: 'x', teamFactions: ['CIS', 'Empire'], players: [0, 1].map(i => ({ human: !i, team: i })) },
    save = JSON.parse(
      JSON.stringify(
        snapshot(
          { world: from.w, renderer: { rig }, map, setup, human: from.ps[0], speed: 1, ui: { selection: [], groups: new Map() } },
          'shield up'
        )
      )
    ),
    to = battle();
  restore({ world: to.w }, save);
  to.run(0.4);
  const find = n => to.w.units.find(u => u.type === T(n)),
    s = st(find(LOATHSOM), THEATRE.kind);
  assert.ok(s.active && s.data.left < THEATRE.strength);
  assert.equal(s.data.left, st(he, THEATRE.kind).data.left);
  near(s.data.t, 5.4, 0.2);
  assert.equal(hit(to.w, find(ALLY), find(SD)), 0, 'and it works');
  to.run(THEATRE.lasts - 5);
  assert.ok(!s.active);

  // saved in the very step it was raised; and Durge, who mends no more than he would have
  const one = battle(),
    loathsom = one.put(LOATHSOM, 0, 0, 0),
    durge = one.put(DURGE, 0, 0, 3000);
  one.run(10.1);
  durge.health = durge.maxHealth * 0.5;
  assert.equal(useAbility(one.w, loathsom, THEATRE.kind, true), null);
  const copy = JSON.parse(
      JSON.stringify(
        snapshot(
          { world: one.w, renderer: { rig }, map, setup, human: one.ps[0], speed: 1, ui: { selection: [], groups: new Map() } },
          'just raised'
        )
      )
    ),
    two = battle();
  restore({ world: two.w }, copy);
  const again = n => two.w.units.find(u => u.type === T(n));
  assert.ok(st(again(LOATHSOM), THEATRE.kind).active && !(st(again(LOATHSOM), THEATRE.kind).cooldown > 0));
  for (const secs of [0.1, 0.5, 2]) {
    one.run(secs);
    two.run(secs);
    near(again(DURGE).health, durge.health, 0.01);
  }
  assert.equal(st(again(LOATHSOM), THEATRE.kind).data.left, THEATRE.strength);
}
assert.deepEqual(studyShares(null), {});
console.log('PASS: Mar Tuuk studies, Whorm Loathsom shields, Durge mends and Avi Singh talks worlds round');
process.exit(0);
