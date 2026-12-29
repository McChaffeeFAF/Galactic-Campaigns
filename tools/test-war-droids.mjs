// Galactic War fork (GPL-3.0-or-later): HK-47, N-K Necrosis and IG-88 (war/droids.js, decision 464): when they come, their cards, and what
// their abilities do, by hand, by the computer, in a saved battle and in one that is not fought. Needs the game and Remake.
//
//   node tools/test-war-droids.mjs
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
  { BOARDING, HERO_BACK, heroOf, isHeroShip, OVERRIDE, PROTOCOL } = await import('../public/js/game/war/heroshipdata.js'),
  { heroWait, tendHeroShips } = await import('../public/js/game/war/heroships.js'),
  { isHeroCraft } = await import('../public/js/game/war/herocraft.js'),
  { isForceHero } = await import('../public/js/game/war/shroud.js'),
  { heroRosters } = await import('../public/js/game/war/autoheroes.js'),
  { catalogue } = await import('../public/js/game/war/ai/spending.js'),
  { placeStartingForce, stampIds } = await import('../public/js/game/galaxy.js');
for (let i = 0; i < 2000 && !(war.game.ai.era && war.game.ai.fightTools && i > 20); i++) await war.step();
const { galaxy: g, game } = war,
  ai = game.ai,
  T = n => db.type(n),
  typeOf = u => u.carries || u.type,
  HEROES = ['hk47', 'necrosis', 'ig88'],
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
for (const [name, face, back, craft, says] of [
  ['War_HK47_Aurek', 'WAR_CARD_HK47.PNG', 'light', true, ['every 2 minutes', `For ${PROTOCOL.lasts} seconds`, 'triple damage', 'meatbag']],
  ['War_Necrosis_Providence', 'i_button_CIS_Grievous2.tga', 'warship', false, ['every 90 seconds', `for ${BOARDING.lasts} seconds`]],
  ['War_Necrosis_Intransigent', 'i_button_CIS_Grievous2.tga', 'warship', false, ['every 90 seconds', `for ${BOARDING.lasts} seconds`]],
  [
    'War_IG88_IG_2000',
    'IG_88_IG_2000',
    'light',
    true,
    ['every 60 seconds', `for ${OVERRIDE.lasts} seconds`, 'one gun in 3', 'superweapons and stations resist', 'destroy Death Stars']
  ]
]) {
  const t = T(name);
  assert.ok(t.bool('Is_Named_Hero') && t.num('Tech_Level') === 99 && heroOf(name), name);
  for (const s of says) assert.ok(card(t).includes(s), `${s} in: ${card(t)}`);
  assert.equal(t.str('Icon_Name'), T(face)?.str('Icon_Name') || face, 'a portrait');
  assert.ok(!/undefined|NaN|TEXT_|yoda|darth/i.test(card(t) + db.t(t.str('Text_ID'))), card(t));
  assert.equal(heroWait(name, 0), HERO_BACK[back]);
  assert.equal(isForceHero(t), false);
  assert.equal(isHeroCraft(t), craft);
}
assert.ok(PROTOCOL.damage === 3 && OVERRIDE.mega === 3);
// (it recharges once it is over)
assert.deepEqual(
  [PROTOCOL, BOARDING, OVERRIDE].map(w => w.lasts + w.recharge),
  [120, 90, 60]
);
assert.equal(T('War_HK47_Aurek').str('SFXEvent_Select'), '', 'no pilot’s voice for a droid');

// ---- when they come; one of each, the CIS's
assert.equal(there(), '000');
for (const [level, now] of [
  [1, '000'],
  [2, '100'],
  [3, '110'],
  [4, '111'],
  [5, '111']
]) {
  ai.era.level = level;
  tend();
  assert.equal(there(), now, 'era ' + level);
}
for (const h of HEROES) assert.equal(ships(h)[0].f.owner, 'CIS', h);
// IG-88: for sale to nobody, and one the mod gave to the Underworld goes, as does one on its way back to it
for (const p of g.players) assert.ok(!catalogue(p.faction).some(c => heroOf(c.type.name)?.hero === 'ig88'), p.faction);
const den = g.planets.find(p => p.owner === 'CriminalUnderworld');
placeStartingForce(den, 'CriminalUnderworld', T('IG_88_IG_2000'), g.fleets);
(den.killedHeroes ||= []).push({ type: 'IG_88_IG_2000', owner: 'CriminalUnderworld', time: 5 });
assert.equal(ships('ig88').length, 2);
tend();
assert.deepEqual([ships('ig88').length, ships('ig88')[0].f.owner], [1, 'CIS'], 'never a second one');
assert.ok(!den.killedHeroes.some(e => /IG_88/.test(e.type)));
{
  // lost, he is back once, after his wait, and nobody else gets him
  const { f, u } = ships('ig88')[0];
  f.units.splice(f.units.indexOf(u), 1);
  tendHeroShips(ai);
  ai.time += HERO_BACK.light - 60;
  tendHeroShips(ai);
  assert.equal(ships('ig88').length, 0);
  ai.time += 120;
  tend();
  assert.equal(ships('ig88').length, 1);
}

// ---- battles that are not fought
{
  const c = (type, power = 1000) => ({ original: T(type), type: T(type), power, spawnPower: 0 }),
    gain = (...rosters) => {
      const all = rosters.map(r => r.map(([n, p]) => c(n, p)));
      heroRosters(all);
      return all.map(r => r.map(x => x.warDrain ?? 1));
    },
    near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);
  assert.deepEqual(gain([['War_HK47_Aurek']], [['Star_Destroyer']]), [[1], [1]], 'nobody to mark');
  near(gain([['War_HK47_Aurek']], [['Luke_Skywalker_X_Wing']])[0][0], 1 + PROTOCOL.lasts / (PROTOCOL.lasts + PROTOCOL.recharge));
  const [, foes] = gain(
    [['War_IG88_IG_2000']],
    [
      ['Star_Destroyer', 500],
      ['Star_Destroyer_II', 900]
    ]
  );
  assert.equal(foes[0], 1);
  near(foes[1], 1 - OVERRIDE.lasts / (OVERRIDE.lasts + OVERRIDE.recharge) / 2);
  assert.deepEqual(gain([['War_Necrosis_Providence']], [['Star_Destroyer']]), [[1], [1]]);
}

// ---- in a battle
const { parseAbilities, useAbility } = await import('../public/js/game/abilities.js'),
  { execute } = await import('../public/js/game/commands.js'),
  { boardedParts, boardingAim, DROIDS, markedBy } = await import('../public/js/game/war/droids.js'),
  { feudAim } = await import('../public/js/game/war/herobattle.js'),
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
const HK = 'War_HK47_Aurek',
  NK = 'War_Necrosis_Providence',
  IG = 'War_IG88_IG_2000',
  SD = 'Star_Destroyer',
  MEGA = 'Executor_Star_Dreadnought',
  LUKE = 'Luke_Skywalker_X_Wing',
  HERO = 'War_Krennic_Star_Destroyer',
  models = new Set();
for (const n of [HK, NK, IG, SD, MEGA, LUKE, HERO, 'X_Wing_Squadron_RA']) modelsForType(T(n), null, models, new Set());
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
  has = (w, u, state) => abilityStates(w).find(r => r[0] === u && r[1] === state),
  whole = u => u.health + u.shield + (u.hardpoints || []).reduce((n, h) => n + (h.destroyable ? h.health : 0), 0);

// the buttons: their own names and words, with the numbers they go by
for (const [n, W, label] of [
  [HK, PROTOCOL, 'Assassination Protocol'],
  [NK, BOARDING, 'Boarding Party'],
  [IG, OVERRIDE, 'Override']
]) {
  const own = parseAbilities(T(n)),
    def = own.find(d => d.kind === W.kind);
  assert.deepEqual([def.label, def.target, def.range, def.recharge, def.duration], [label, 'unit', W.range, W.recharge, W.lasts]);
  assert.ok(def.description === W.about && def.description.includes(`${W.lasts} seconds`) && !/undefined|NaN/.test(def.description));
  assert.ok(lookOf(def).look);
}
assert.ok(
  !parseAbilities(T(IG)).some(d => d.kind === 'CORRUPT_SYSTEMS') &&
    parseAbilities(T('IG_88_IG_2000')).some(d => d.kind === 'CORRUPT_SYSTEMS')
);
for (const s of ['mark', 'breach', 'silent']) assert.ok(STATES[s]);

// ---- HK-47
{
  const { w, ps, put, run, one } = battle(),
    e = put(HK, 0, 0, 0),
    he = one(e),
    plain = put(SD, 1, 1500, 0),
    led = put(SD, 1, 1500, 1500),
    hero = put(HERO, 1, 1500, -1500),
    luke = put(LUKE, 1, 1200, 400),
    own = put(SD, 0, -900, 0);
  assert.equal(useAbility(w, e, PROTOCOL.kind, true, plain), 'Only a hero’s or a commander’s ship can be marked');
  assert.equal(useAbility(w, e, PROTOCOL.kind, true, own), 'Select an enemy target');
  const hit = (t, from) => {
    const was = [t.health, t.shield, t.shieldDownTimer];
    t.shield = t.maxShield;
    w.damage(t, 100, { damageType: 'Damage_Default', from, attacker: from.player });
    const n = t.maxShield - t.shield;
    [t.health, t.shield, t.shieldDownTimer] = was;
    return n;
  };
  const before = [led, hero, plain].map(t => hit(t, he));
  // by hand, as a page sends it, also a joined one's (commands.js): a ship that a player commands from
  led.warHero = true;
  assert.ok(execute(w, ps[0], { c: 'ability', u: [e.id], kind: PROTOCOL.kind, on: 1, t: led.id }).ok);
  run(0.1);
  assert.equal(markedBy(he), led);
  assert.ok(Math.abs(hit(led, he) / before[0] - PROTOCOL.damage) < 1e-6, 'three times the damage');
  assert.ok(Math.abs(hit(led, own) / hit(plain, own) - 1) < 1e-6, 'his own guns only');
  assert.ok(Math.abs(hit(plain, he) / before[2] - 1) < 1e-6 && Math.abs(hit(hero, he) / before[1] - 1) < 1e-6, 'and the marked ship only');
  assert.ok(has(w, led, 'mark') && has(w, led, 'says-marked'), 'everyone can see it');
  assert.equal(feudAim(w, e, plain), led, 'he goes for it');
  assert.ok(useAbility(w, e, PROTOCOL.kind, true, hero) !== null, 'one at a time');
  run(PROTOCOL.lasts);
  assert.ok(!st(e, PROTOCOL.kind).active && st(e, PROTOCOL.kind).cooldown > PROTOCOL.recharge - 2);
  assert.ok(Math.abs(hit(led, he) / before[0] - 1) < 1e-6 && !has(w, led, 'mark') && !markedBy(he), 'over');
  // the computer: the hero he can bring down soonest
  st(e, PROTOCOL.kind).cooldown = 0;
  he.x = he.y = 0;
  warUseAbilities(w, e);
  assert.equal(st(e, PROTOCOL.kind).data?.target, one(luke), 'the computer marks the hero in the fighter');
  // called off by hand, it is over at once
  run(0.1);
  assert.equal(useAbility(w, e, PROTOCOL.kind, false), null);
  assert.equal(markedBy(he), null);
}
{
  const { w, put } = battle(),
    e = put(HK, 0, 0, 0);
  put(SD, 1, 1500, 0);
  warUseAbilities(w, e);
  assert.ok(!st(e, PROTOCOL.kind).active, 'with nobody to mark it does nothing');
}

// ---- N-K Necrosis
{
  const { w, ps, put, run } = battle(),
    he = put(NK, 0, 0, 0),
    foe = put(SD, 1, 1200, 0),
    far = put(SD, 1, 6000, 0),
    craft = put('X_Wing_Squadron_RA', 1, 600, 500);
  assert.equal(w.useAbility(he, BOARDING.kind, true, far), 'Out of range');
  assert.equal(w.useAbility(he, BOARDING.kind, true, craft), 'Only one ship at a time, not a squadron');
  const [i, ...more] = boardingAim(he, foe),
    part = foe.hardpoints[i],
    was = [whole(foe), w.warHardpoints.speed(foe)];
  assert.equal(more.length, 0);
  assert.equal(part.kind, 'HARD_POINT_ENGINE', 'a Star Destroyer has no shield generator to take');
  assert.ok(execute(w, ps[0], { c: 'ability', u: [he.id], kind: BOARDING.kind, on: 1, t: foe.id }).ok);
  run(1);
  assert.ok(part.warOut > w.time && w.warHardpoints.speed(foe) < was[1], 'it is slower');
  assert.ok(w.warHardpoints.state(part).text.startsWith('knocked out'));
  assert.ok(whole(foe) >= was[0] - 1 && !part.crippled, 'nothing is destroyed');
  console.log('a Star Destroyer boarded: its engine is out, and it flies at', w.warHardpoints.speed(foe).toFixed(2), 'of its speed');
  const row = has(w, foe, 'breach');
  assert.deepEqual(boardedParts(foe, row[2]), [part], 'and where they are');
  // the page's own list of hard points knows it from the same word
  const words = [];
  foe.obj ||= {};
  foe.obj.visible = true;
  heroWords({ floatText: (x, y, z, text) => words.push(text) }, abilityStates(w));
  assert.ok(words.some(t => t.startsWith('Boarded: engine')) && part.warShownOut > w.time, words.join());
  run(BOARDING.lasts);
  assert.ok(!st(he, BOARDING.kind).active && !(part.warOut > w.time), 'then it works again');
  assert.equal(w.warHardpoints.speed(foe), was[1]);
  // the hard point that its ship was told to attack
  const gun = foe.hardpoints.find(h => h.isWeapon && h.destroyable);
  he.setOrder({ kind: 'attack', target: foe, hp: gun });
  assert.deepEqual(boardingAim(he, foe), [foe.hardpoints.indexOf(gun)]);
  he.setOrder({ kind: 'idle', held: true });
  // a crippled one is no use; never the last gun
  for (const h of foe.hardpoints) if (h !== gun) h.destroyable ? (h.health = 0) : (h.alive = false);
  assert.deepEqual(boardingAim(he, foe), []);
  st(he, BOARDING.kind).cooldown = 0;
  assert.equal(w.useAbility(he, BOARDING.kind, true, foe), 'No hard point there can be knocked out');
}
{
  // of a mega ship three; it ends with its hero
  const { w, put, run } = battle(),
    he = put(NK, 0, 0, 0),
    mega = put(MEGA, 1, 2500, 0),
    near = put(SD, 1, 0, 1300);
  warUseAbilities(w, he);
  run(0.2);
  const data = st(he, BOARDING.kind).data;
  assert.equal(data?.target, mega, 'the computer takes the largest ship near');
  assert.equal(data.parts.length, BOARDING.mega);
  assert.equal(boardedParts(mega, has(w, mega, 'breach')[2]).length, BOARDING.mega);
  const guns = mega.hardpoints.filter(h => h.isWeapon);
  console.log(
    'the Executor boarded:',
    data.parts.map(i => mega.hardpoints[i].kind.replace('HARD_POINT_', '')).join(', '),
    `of ${mega.hardpoints.length} parts, ${guns.length} guns; shields come back at ${w.warHardpoints.shield(mega).toFixed(2)}`
  );
  assert.ok(!near.hardpoints.some(h => h.warOut > w.time));
  w.kill(he, null);
  run(0.5);
  assert.ok(!mega.hardpoints.some(h => h.warOut > w.time), 'gone with him');
}

// ---- IG-88, and what the abilities are worth
/** Damage a ship's guns do to another in so many seconds, with an ability on it or not. */
function firing(name, seconds, use) {
  const { w, put, run, one } = battle(11),
    foe = put(name, 1, 0, 0, false),
    prey = put(NK, 0, 1700, 0),
    e = use && put(use[0], 0, 900, 900);
  let done = 0,
    last = whole(prey);
  if (e) one(e).invulnerable = true;
  foe.setOrder({ kind: 'attack', target: prey });
  run(12); // it comes about and opens fire
  prey.health = prey.maxHealth;
  prey.shield = prey.maxShield;
  for (const h of prey.hardpoints) h.health = h.maxHealth;
  last = whole(prey);
  if (use) {
    one(e).x = 900;
    one(e).y = 900;
    assert.equal(useAbility(w, e, use[1], true, foe), null);
    run(1.5); // (shots already on their way)
    last = whole(prey);
  }
  run(seconds, () => {
    const now = whole(prey);
    done += Math.max(0, last - now);
    last = now;
    if (now < (prey.maxHealth + prey.maxShield) * 0.7) {
      prey.health = prey.maxHealth;
      prey.shield = prey.maxShield;
      last = whole(prey);
    }
  });
  return done;
}
{
  const span = OVERRIDE.lasts - 2,
    [sd, sdQuiet, mega, megaQuiet] = [[SD], [SD, [IG, OVERRIDE.kind]], [MEGA], [MEGA, [IG, OVERRIDE.kind]]].map(([n, use]) =>
      Math.round(firing(n, span, use))
    );
  console.log(`damage in ${span} s: a Star Destroyer ${sd}, overridden ${sdQuiet}; the Executor ${mega}, overridden ${megaQuiet}`);
  assert.ok(sd > 0 && mega > 0);
  assert.ok(sdQuiet < sd * 0.05, 'its guns are silent');
  assert.ok(megaQuiet > mega * 0.35 && megaQuiet < mega * 0.95, 'a mega ship keeps most of its guns');
}
{
  const { w, ps, put, run, one } = battle(),
    e = put(IG, 0, 0, 0),
    foe = put(SD, 1, 1200, 0),
    mega = put(MEGA, 1, 0, 3500),
    luke = put(LUKE, 1, 800, 300);
  const out = t => t.hardpoints.filter(h => h.isWeapon && h.warOut > w.time).length,
    guns = t => t.hardpoints.filter(h => h.isWeapon).length;
  assert.ok(execute(w, ps[0], { c: 'ability', u: [e.id], kind: OVERRIDE.kind, on: 1, t: foe.id }).ok);
  run(1);
  assert.deepEqual([out(foe), foe.warMuted > w.time], [guns(foe), true]);
  assert.ok(has(w, foe, 'silent') && has(w, foe, 'says-silent')[2] === 0);
  run(OVERRIDE.lasts);
  assert.ok(out(foe) === 0 && !(foe.warMuted > w.time) && !has(w, foe, 'silent'), 'over');
  const again = t => {
    st(e, OVERRIDE.kind).cooldown = 0;
    one(e).x = t.x - 600;
    one(e).y = t.y;
    assert.equal(useAbility(w, e, OVERRIDE.kind, true, t), null);
    run(0.2);
  };
  again(mega);
  assert.equal(out(mega), Math.ceil(guns(mega) / OVERRIDE.mega));
  assert.ok(!(mega.warMuted > w.time) && has(w, mega, 'says-silent')[2] === 1);
  run(OVERRIDE.lasts);
  again(one(luke));
  assert.equal(out(one(luke)), guns(one(luke)), 'a hero’s fighter too');
}
{
  // the computer: the ship in the fight whose guns do most
  const { w, put } = battle(),
    e = put(IG, 0, 0, 0);
  assert.equal(DROIDS.find(d => d.kind === OVERRIDE.kind).prey(w, (e.fighters || [e])[0]), null);
  const foe = put(SD, 1, 1200, 0);
  put('X_Wing_Squadron_RA', 1, 300, 0);
  warUseAbilities(w, e);
  assert.equal(st(e, OVERRIDE.kind).data?.target, foe);
}

// ---- what his side can't see: refused with the words for no target, and never told of
{
  const { w, ps, put, run, one } = battle(),
    near = [put(HK, 0, 0, 0), put(NK, 0, 0, 700), put(IG, 0, 0, -700)],
    kinds = [PROTOCOL.kind, BOARDING.kind, OVERRIDE.kind],
    looks = ['mark', 'breach', 'silent'],
    hero = put(HERO, 1, 900, 0),
    far = put(HERO, 1, -4800, 0),
    order = (i, t) => execute(w, ps[0], { c: 'ability', u: [near[i].id], kind: kinds[i], on: 1, t: t.id }),
    none = i => useAbility(w, near[i], kinds[i], true, null);
  // (a real one: a ship's cloak is worked out anew from its abilities)
  const stealth = { def: { kind: 'STEALTH', mods: new Map(), target: 'none', duration: 999 }, active: false, timer: 999, cooldown: 0 },
    cloak = on => (hero.cloaked = stealth.active = on);
  hero.abilities.push(stealth);
  w.fog = true;
  run(1);
  assert.ok(w.canSee(ps[0], hero) && !w.canSee(ps[0], far));
  cloak(true);
  kinds.forEach((kind, i) => {
    assert.equal(useAbility(w, near[i], kind, true, hero), none(i), kind + ', cloaked');
    assert.equal(useAbility(w, near[i], kind, true, far), none(i), kind + ', in the fog');
    order(i, far);
    warUseAbilities(w, near[i]);
    assert.ok(!st(near[i], kind).active, kind);
  });
  cloak(false);
  kinds.forEach((kind, i) => assert.equal(useAbility(w, near[i], kind, true, hero), null));
  run(0.2);
  const told = () =>
    looks.filter(l => has(w, hero, l)).length + (abilityStates(w).some(r => r[0] === hero && /marked|boarded|silent/.test(r[1])) ? 10 : 0);
  assert.equal(told(), 13);
  assert.equal(feudAim(w, near[0], far), hero);
  cloak(true);
  assert.equal(told(), 0, 'cloaked: no page is told');
  assert.equal(feudAim(w, near[0], far), far);
  cloak(false);
  const seen = hero.seenBy;
  hero.seenBy = 0;
  assert.equal(told(), 0, 'out of sight: neither');
  assert.equal(feudAim(w, near[0], far), far);
  hero.seenBy = seen;
  assert.equal(told(), 13, 'and it is all still on');
  // a ship that comes over to their side is let go
  hero.player = ps[0];
  run(0.3);
  assert.ok(kinds.every((kind, i) => !st(near[i], kind).active) && !markedBy(one(near[0])));
  assert.ok(!(hero.warMuted > w.time) && !hero.hardpoints.some(h => h.warOut > w.time));
}
// Override doesn't stop a barrage (abilities.js BARRAGE): only ground troops have one. A ship that gets it needs a guard there.
{
  const all = [...db.types.values()].filter(t => parseAbilities(t).some(d => d.kind === 'BARRAGE'));
  assert.ok(all.length > 0);
  assert.deepEqual(
    all
      .filter(t => /space|squadron|starbase/i.test(t.tag) || t.categories().has('CAPITAL') || t.categories().has('FRIGATE'))
      .map(t => t.name),
    []
  );
}

// ---- HK-47 against what he marks, and all three alive for a while beside a Star Destroyer
for (const [name, with3] of [
  [HERO, false],
  [HERO, true],
  [LUKE, false],
  [LUKE, true]
]) {
  const { w, put, run, one } = battle(3),
    e = put(HK, 0, 0, 0, false),
    foe = one(put(name, 1, 900, 0));
  one(e).invulnerable = true;
  foe.shieldRate = 0;
  if (!with3) st(e, PROTOCOL.kind).cooldown = 1e6;
  else assert.equal(useAbility(w, e, PROTOCOL.kind, true, foe), null);
  e.setOrder({ kind: 'attack', target: foe });
  const was = whole(foe);
  let at = 0;
  run(PROTOCOL.lasts, () => foe.dead && (at ||= w.time));
  console.log(
    `HK-47 on ${name}, ${with3 ? 'marked' : 'not marked'}: ${Math.round(was - Math.max(0, whole(foe)))} of ${Math.round(was)} in ${PROTOCOL.lasts} s${at ? ', destroyed at ' + at.toFixed(0) + ' s' : ''}`
  );
}
for (const n of [HK, IG]) {
  const { put, run, one, w } = battle(4),
    e = put(n, 0, 0, 0, false),
    foe = put(SD, 1, 900, 0, false),
    full = whole(foe);
  e.setOrder({ kind: 'attack', target: foe });
  foe.setOrder({ kind: 'attack', target: e });
  let at = 0;
  run(90, () => one(e).dead && (at ||= w.time));
  console.log(
    `${n} against a Star Destroyer for 90 s: ${at ? 'lost at ' + at.toFixed(0) + ' s' : 'alive'}, which has lost ${Math.round((1 - whole(foe) / full) * 100)}%`
  );
  assert.ok(!at || at > 30, 'hard to get rid of');
  assert.ok(!foe.dead && whole(foe) > full * 0.5, 'and no killer of capital ships');
}

// ---- a saved battle, which is what a page that joins one is given too
{
  const from = battle(),
    list = [
      [from.put(HK, 0, 0, 0), PROTOCOL, from.put(HERO, 1, 1500, 0)],
      [from.put(NK, 0, 0, 3000), BOARDING, from.put(SD, 1, 1000, 3000)],
      [from.put(IG, 0, 0, -3000), OVERRIDE, from.put(MEGA, 1, 1500, -4500)]
    ];
  for (const [e, W, t] of list) assert.equal(useAbility(from.w, e, W.kind, true, t), null, W.kind);
  from.run(3);
  const parts = [...st(list[1][0], BOARDING.kind).data.parts],
    rig = { x: 0, y: 0, dist: 1, yaw: 0, pitch: 0 },
    setup = { mapFile: 'x', teamFactions: ['CIS', 'Empire'], players: [0, 1].map(i => ({ human: !i, team: i })) },
    save = JSON.parse(
      JSON.stringify(
        snapshot(
          { world: from.w, renderer: { rig }, map, setup, human: from.ps[0], speed: 1, ui: { selection: [], groups: new Map() } },
          'droids at work'
        )
      )
    ),
    to = battle();
  restore({ world: to.w }, save);
  to.run(0.2);
  const find = n => to.w.units.find(u => u.type === T(n));
  for (const [n, W, t] of [
    [HK, PROTOCOL, HERO],
    [NK, BOARDING, SD],
    [IG, OVERRIDE, MEGA]
  ]) {
    const s = st(find(n), W.kind);
    assert.ok(s.active && s.data.target === find(t) && Math.abs(s.data.t - 3.2) < 0.2, W.kind);
  }
  assert.deepEqual(st(find(NK), BOARDING.kind).data.parts, parts, 'the same hard point');
  assert.ok(find(SD).hardpoints[parts[0]].warOut > to.w.time && has(to.w, find(HERO), 'mark') && has(to.w, find(MEGA), 'silent'));
  to.run(OVERRIDE.lasts - 2.5);
  assert.ok(!st(find(IG), OVERRIDE.kind).active, 'and it ends when it would have');
}
console.log('PASS: HK-47 marks, N-K Necrosis boards and IG-88 silences, each for its time and no longer');
process.exit(0);
