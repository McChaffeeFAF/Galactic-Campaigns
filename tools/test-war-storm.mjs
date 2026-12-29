// Galactic War fork (GPL-3.0-or-later): Teneniel Djo's Spell of Storm (war/storm.js), Kyp Durron's Force Strike (war/forcestrike.js) and
// Lumiya's guns, decision 441. Needs the game and Remake.
//
//   node tools/test-war-storm.mjs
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
await bootWar({ mod, seed: 7 });
const { db } = await import('../public/js/gamedata.js'),
  { FEUDS, STORM, STRIKE } = await import('../public/js/game/war/heroshipdata.js'),
  { feudAim } = await import('../public/js/game/war/herobattle.js'),
  { stormSpot } = await import('../public/js/game/war/storm.js'),
  { strikePrey } = await import('../public/js/game/war/forcestrike.js'),
  { saveShot, loadShot } = await import('../public/js/game/war/shotsave.js'),
  { passiveHit } = await import('../public/js/game/war/passives.js'),
  { warUseAbilities } = await import('../public/js/game/war/battleabilities.js'),
  { parseAbilities, useAbility } = await import('../public/js/game/abilities.js'),
  { abilityStates } = await import('../public/js/game/war/abilitystate.js'),
  { lookOf } = await import('../public/js/game/war/abilityfamily.js'),
  THREE = await import('../public/vendor/three/build/three.module.js'),
  { World, Team, Player, modelsForType } = await import('../public/js/game/sim.js'),
  { preloadModels } = await import('../public/js/model.js'),
  { loadMap } = await import('../public/js/ted.js'),
  { seedSim } = await import('../public/js/game/simrandom.js');
const map = await loadMap('RM01_Space_Planet_Kuat.TED'),
  T = n => db.type(n),
  plain = T('Star_Destroyer'),
  models = new Set(),
  names = ['War_Lando_Assault_Frigate', 'War_Teneniel_Battledragon', 'War_Lumiya_Centurion', 'War_Kyp_X_Wing'];
for (const n of [...names, 'Star_Destroyer', 'Luke_Skywalker_X_Wing', 'X_Wing_Squadron_RA']) modelsForType(T(n), null, models, new Set());
await preloadModels([...models].filter(Boolean));
map.warScale = 2; // (a war's battle is known by it: war/entryareas.js)
const seen = [],
  fx = new Proxy(
    {},
    {
      get:
        (_, name) =>
        (...a) =>
          void seen.push([name, ...a])
    }
  ),
  nothing = new Proxy({}, { get: () => () => {} });
function battle() {
  seedSim(5);
  seen.length = 0;
  const w = new World({ scene: new THREE.Scene(), fx, audio: nothing, map });
  w.modelOpts = { headless: true };
  w.artReady = () => true;
  w.onEvent = () => {};
  w.fog = false;
  const [a, b] = ['RebelAlliance', 'Empire'].map((n, i) => w.addPlayer(new Player(i, w.addTeam(new Team(i, n)), {})));
  return { w, a, b };
}
const run = (w, seconds) => {
    for (let i = 0; i < Math.round(seconds * 30); i++) w.update(1 / 30);
  },
  near = (x, y) => Math.abs(x - y) < 1e-9,
  still = (...list) => list.forEach(u => ((u.holdFire = true), u.setOrder({ kind: 'idle', held: true }))),
  has = (w, u, state) => abilityStates(w).find(r => r[0] === u && r[1] === state),
  whole = u => u.health + u.shield;

{
  const { w, a } = battle();
  for (const [i, n] of names.entries()) {
    const e = w.spawn(T(n), a, i * 900, 0),
      u = e.fighters?.[0] || e;
    assert.ok(u.maxHealth > 0 && u.maxRange > 0, n);
  }
}

// ---- the storm
{
  const def = parseAbilities(T('War_Teneniel_Battledragon')).find(d => d.kind === STORM.kind);
  assert.deepEqual([def.label, def.target, def.range, def.recharge], ['Spell of Storm', 'point', STORM.range, STORM.recharge]);
  assert.ok(def.description.includes('takes no sides') && lookOf(def).look);
  const { w, a, b } = battle(),
    she = w.spawn(T('War_Teneniel_Battledragon'), a, 0, 0),
    foe = w.spawn(plain, b, 2500, 0),
    own = w.spawn(plain, a, 2500, 700),
    out = w.spawn(plain, b, 2500, 3000);
  still(she, foe, own, out);
  const craft = [0, 1].map(i => w.spawn(T('X_Wing_Squadron_RA'), i ? a : b, 2500 + 120 * i, 150)),
    flown = craft.flatMap(q => q.fighters);
  assert.equal(useAbility(w, she, STORM.kind, true, { x: STORM.range + 500, y: 0 }), 'Out of range');
  assert.equal(useAbility(w, she, STORM.kind, true, { x: 2500, y: 0 }), null);
  run(w, STORM.charge - 1);
  assert.equal(foe.mods.speed, 1, 'a warning first');
  const told = seen.filter(s => s[0] === 'warStorm');
  assert.ok(told.length > 10 && told.every(s => s[4] === false && s[3] === STORM.radius), 'marked for all to see');
  run(w, 1.5);
  assert.ok(seen.some(s => s[0] === 'warStorm' && s[4] === true));
  assert.ok(near(foe.mods.speed, STORM.slow) && near(own.mods.speed, STORM.slow), 'both sides are slowed');
  assert.equal(out.mods.speed, 1);
  assert.ok(has(w, foe, 'storm') && !has(w, out, 'storm'));
  const hulls = [foe, own].map(u => u.health);
  // craft held in the middle are blown out of it
  for (const c of flown) (c.x = 2500 + (c.x % 40)), (c.y = 100 + (c.y % 40));
  run(w, 0.5);
  assert.ok(
    flown.some(c => !c.dead && near(c.mods.damageDealt, STORM.craft)),
    'and do less'
  );
  let inside = 0;
  for (let i = 0; i < 30 * 6; i++) {
    w.update(1 / 30);
    if (i > 120) inside += flown.filter(c => !c.dead && Math.hypot(c.x - 2500, c.y) < STORM.radius * 0.5).length / 59;
  }
  console.log(
    'craft still in the inner half of the storm after four seconds, on average:',
    inside.toFixed(1),
    'of',
    flown.filter(c => !c.dead).length,
    'alive'
  );
  assert.ok(flown.filter(c => !c.dead).length > flown.length / 2, 'and they live');
  assert.ok(inside < flown.length * 0.35, 'scattered');
  assert.deepEqual(
    [foe, own].map(u => u.health),
    hulls,
    'it hurts nobody'
  );
  run(w, STORM.hold);
  assert.equal(foe.mods.speed, 1, 'over');
  assert.ok(she.abilities.find(s => s.def.kind === STORM.kind).cooldown > STORM.recharge - 10);
}
{
  // gone with her; and the computer calls it on a crowd, not on one ship
  const { w, a, b } = battle(),
    she = w.spawn(T('War_Teneniel_Battledragon'), a, 0, 0),
    foes = [w.spawn(plain, b, 2600, 0)];
  assert.equal(stormSpot(w, she), null);
  for (let i = 1; i < 4; i++) foes.push(w.spawn(plain, b, 2600, i * 250));
  still(she, ...foes);
  assert.ok(stormSpot(w, she));
  warUseAbilities(w, she);
  const st = she.abilities.find(s => s.def.kind === STORM.kind);
  assert.ok(st.active, 'the computer uses it');
  run(w, STORM.charge + 1);
  assert.ok(foes.some(f => near(f.mods.speed, STORM.slow)));
  she.dead = true;
  run(w, 2);
  assert.ok(foes.every(f => f.mods.speed === 1));
}

// ---- the strike
{
  const def = parseAbilities(T('War_Kyp_X_Wing')).find(d => d.kind === STRIKE.kind);
  assert.deepEqual([def.label, def.target, def.range, def.recharge], ['Force Strike', 'unit', STRIKE.range, STRIKE.recharge]);
  const { w, a, b } = battle(),
    e = w.spawn(T('War_Kyp_X_Wing'), a, 0, 0),
    he = e.fighters?.[0] || e,
    foe = w.spawn(plain, b, 900, 0),
    by = w.spawn(plain, b, 900, 500),
    own = w.spawn(plain, a, 900, -500),
    far = w.spawn(plain, a, 900, 4000),
    st = he.abilities.find(s => s.def.kind === STRIKE.kind);
  still(foe, by, own, far);
  he.holdFire = true;
  for (const u of [foe, by, own, far]) u.shieldRegen = 0;
  const strike = () => {
    st.cooldown = 0;
    he.x = he.y = 0;
    const was = [foe, by, own, far].map(whole);
    assert.equal(useAbility(w, e, STRIKE.kind, true, foe), null);
    assert.ok(has(w, foe, 'mark'), 'the target is marked first');
    run(w, STRIKE.charge + 0.2);
    return [foe, by, own, far].map((u, i) => Math.round(was[i] - whole(u)));
  };
  assert.equal(useAbility(w, e, STRIKE.kind, true, own), 'Select an enemy target');
  const first = strike();
  console.log('the first strike costs', first.join(', '));
  assert.ok(first[0] > STRIKE.damage * 0.8 && first[0] < STRIKE.damage * 1.2 && first[1] < 500 && first[2] < 500);
  assert.equal(has(w, he, 'says-temper')[2], 1);
  assert.ok(st.cooldown > STRIKE.recharge - 2 && st.cooldown <= STRIKE.recharge);
  // saved and taken up again
  const kept = JSON.parse(JSON.stringify(saveShot(st, () => 1))),
    again = { def: st.def };
  loadShot(he, again, { active: false, ...kept }, () => null);
  assert.deepEqual(again.warUses, st.warUses);
  strike();
  assert.ok(has(w, he, 'temper'), 'everyone sees he is near the edge');
  assert.equal(strikePrey(w, he, st), null, 'the computer stops there, with a friend beside the target');
  const third = strike();
  console.log('the third', third.join(', '));
  assert.ok(third[1] > 4000 && third[2] > 4000, 'friend and foe');
  assert.ok(third[3] < 500, 'around the target only');
  assert.ok(st.cooldown > STRIKE.spent - 2, 'and he is spent');
  assert.ok(has(w, he, 'spent') && abilityStates(w).some(r => r[1] === 'says-temper' && r[2] === STRIKE.most));
  assert.ok(!he.dead);
  // calm again
  run(w, 7);
  assert.ok(!has(w, he, 'says-temper'));
  st.warUses = [w.time - STRIKE.window - 1, w.time - STRIKE.window - 2];
  st.cooldown = 0;
  he.x = he.y = 0;
  assert.equal(strikePrey(w, he, st), foe, 'who waits, may');
  warUseAbilities(w, e);
  assert.ok(st.active, 'the computer uses it');
}
{
  // a hero is hurt, never destroyed by it
  const { w, a, b } = battle(),
    e = w.spawn(T('War_Kyp_X_Wing'), a, 0, 0),
    foe = w.spawn(T('Luke_Skywalker_X_Wing'), b, 600, 0),
    t = foe.fighters?.[0] || foe;
  t.shield = 0;
  t.health = 50;
  assert.equal(useAbility(w, e, STRIKE.kind, true, t), null);
  run(w, STRIKE.charge + 0.2);
  assert.ok(!t.dead && t.health > 0);
}

// ---- Lumiya and Luke's ship
{
  const she = T('War_Lumiya_Centurion'),
    luke = T('Luke_Skywalker_X_Wing');
  assert.ok(near(passiveHit(luke, she, null), FEUDS.lumiya.damage * passiveHit(luke, T('Centurion_Battlecruiser_TOR'), null)));
  assert.ok(near(passiveHit(plain, she, null), passiveHit(plain, plain, null)));
  const { w, a, b } = battle(),
    u = w.spawn(she, b, 0, 0),
    e = w.spawn(luke, a, 500, 0),
    first = w.spawn(plain, a, 700, 0);
  assert.equal(feudAim(w, u, first), first, 'a cruiser doesn’t turn after a fighter');
  assert.ok(has(w, u, 'feud') && has(w, e.fighters?.[0] || e, 'mark'), 'but it shows');
}
console.log('PASS: the storm slows and scatters, the third strike is one too many, and Lumiya’s guns know Luke');
process.exit(0);
