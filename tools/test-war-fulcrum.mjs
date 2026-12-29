// Galactic War fork (GPL-3.0-or-later): Asajj Ventress (war/ambush.js) and Ahsoka Tano (war/fulcrum.js), decision 439. Needs the
// game and Remake.
//
//   node tools/test-war-fulcrum.mjs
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
  { AMBUSH, FULCRUM, isHeroShip } = await import('../public/js/game/war/heroshipdata.js'),
  { isForceHero } = await import('../public/js/game/war/shroud.js'),
  { isHeroCraft } = await import('../public/js/game/war/herocraft.js'),
  { tendHeroShips } = await import('../public/js/game/war/heroships.js'),
  { fulcrumAt } = await import('../public/js/game/war/fulcrum.js'),
  { within } = await import('../public/js/game/war/officersight.js'),
  { intelligence, stepVisibility, unitVisible, visibleTransit } = await import('../public/js/game/galacticfog.js'),
  { applyGalaxy, placeStartingForce, snapshotGalaxy, stampIds } = await import('../public/js/game/galaxy.js'),
  { parseAbilities, useAbility } = await import('../public/js/game/abilities.js'),
  { warUseAbilities } = await import('../public/js/game/war/battleabilities.js'),
  { abilityStates } = await import('../public/js/game/war/abilitystate.js'),
  { STATES, lookOf } = await import('../public/js/game/war/abilityfamily.js');

// ---- the ships and their cards
const ventress = db.type('War_Ventress_Sabaoth'),
  ahsoka = db.type('War_Ahsoka_Eta_2'),
  card = t =>
    t
      .list('Encyclopedia_Text')
      .map(id => db.t(id))
      .join(' ');
for (const t of [ventress, ahsoka]) {
  assert.ok(t.bool('Is_Named_Hero') && isForceHero(t), t.name);
  assert.equal(t.num('Tech_Level'), 99, 'not for sale');
}
assert.equal(db.t(ventress.str('Text_ID')), 'Asajj Ventress');
assert.equal(db.t(ahsoka.str('Text_ID')), 'Ahsoka Tano (Fulcrum)');
assert.ok(card(ventress).includes(`cloak for ${AMBUSH.seconds} seconds`) && card(ventress).includes('triple damage'), card(ventress));
assert.ok(card(ahsoka).includes('one jump of her on the galaxy map'), card(ahsoka));
assert.equal(ventress.str('Icon_Name'), 'WAR_CARD_VENTRESS.PNG');
const shown = ['Text_ID', 'Icon_Name', 'Encyclopedia_Unit_Class'].map(k => ahsoka.str(k) + ' ' + db.t(ahsoka.str(k))).join() + card(ahsoka);
assert.ok(!/yoda/i.test(shown), 'no trace of the pilot whose hull it is: ' + shown);
assert.equal(ahsoka.str('Icon_Name'), 'WAR_CARD_AHSOKA.PNG');
assert.ok(isHeroCraft(ahsoka), 'a fighter hero');
const luke = db.type('Luke_Skywalker_X_Wing');
assert.ok(
  ahsoka.num('Tactical_Health') >= luke.num('Tactical_Health') * 0.7 && ahsoka.num('Tactical_Health') <= luke.num('Tactical_Health') * 1.1
);
const [cloak, ...more] = parseAbilities(ventress);
assert.equal(more.length, 0);
assert.deepEqual(
  [cloak.kind, cloak.duration, cloak.recharge, cloak.label, lookOf(cloak).look],
  ['STEALTH', AMBUSH.seconds, AMBUSH.recharge, 'Ambush', 'cloak']
);
assert.ok(cloak.description.includes('triple damage'));
assert.ok(db.sfx.get(cloak.sfxOn.toUpperCase()), 'its sound is there');

// ---- they come with era 2, one of each
for (let i = 0; i < 2000 && !(war.game.ai.era && war.game.ai.fightTools && i > 20); i++) await war.step();
const { galaxy: g, game } = war,
  ai = game.ai,
  ships = hero => g.fleets.flatMap(f => f.units.filter(u => isHeroShip((u.carries || u.type).name, hero)).map(u => ({ f, u })));
const tend = () => {
  tendHeroShips(ai);
  ai.time += 31;
  tendHeroShips(ai);
};
tend();
assert.equal(ships('ventress').length + ships('ahsoka').length, 0, 'not in era 1');
ai.era.level = 2;
tend();
tend();
assert.deepEqual(
  [ships('ventress'), ships('ahsoka')].map(l => [l.length, l[0].f.owner]),
  [
    [1, 'Sith'],
    [1, 'RebelAlliance']
  ]
);

// ---- Fulcrum: enemy fleets within a jump are seen by the Rebels, and by nobody else
const her = ships('ahsoka')[0],
  worlds = g.planets.filter(p => !p.background && !p.warPlaceholder && !p.destroyed),
  far = worlds.find(
    p =>
      p.owner === 'Empire' && g.links[p.index].length > 1 && ![...within(g, p.index, 2)].some(i => g.planets[i].owner === 'RebelAlliance')
  ),
  near = [...within(g, far.index, 1)].map(i => g.planets[i]).find(p => p !== far && worlds.includes(p)),
  beyond = [...within(g, far.index, 2)].map(i => g.planets[i]).find(p => worlds.includes(p) && !within(g, far.index, 1).has(p.index));
g.fleets.splice(g.fleets.indexOf(her.f), 1);
for (const p of [near, beyond]) placeStartingForce(p, 'Empire', db.type('Star_Destroyer'), g.fleets);
placeStartingForce(
  worlds.find(p => p.owner === 'RebelAlliance'),
  'RebelAlliance',
  ahsoka,
  g.fleets
);
stampIds(g);
const fleet = ships('ahsoka')[0].f,
  foes = [near, beyond].map(p => g.fleets.find(f => f.owner === 'Empire' && f.planet === p.index && !f.leg)),
  seen = (galaxy, side = 'RebelAlliance') => {
    galaxy.visibility = null;
    stepVisibility(galaxy, side, 60);
    return foes.map((f, i) => unitVisible(galaxy, f.units[0], side, galaxy.planets[[near, beyond][i].index], { owner: 'Empire' }));
  };
assert.deepEqual(seen(g), [false, false], 'off: she is far away');
fleet.planet = far.index;
assert.equal(fulcrumAt(g), far.index);
assert.deepEqual(seen(g), [true, false], 'on: one jump, not two');
assert.ok(intelligence(g, near).discovered && intelligence(g, near).fleetOverlay);
assert.deepEqual(seen(g, 'CIS'), [false, false], 'nobody else is told');
// (the host asks for every side in turn on one galaxy)
assert.deepEqual(seen(g), [true, false]);
// under way
const flying = { ...foes[0], leg: { a: near.index, b: beyond.index }, pos: [...near.pos] };
assert.ok(visibleTransit(g, flying, 'RebelAlliance'), 'fleets on the move near her too');
assert.ok(!visibleTransit(g, { ...flying, leg: { a: beyond.index, b: beyond.index } }, 'CIS'));
// a page of a hosted war works it out from the galaxy the host sends
const { visibility, humans, ...sent } = snapshotGalaxy(g, { projection: true }),
  page = Object.assign(Object.create(Object.getPrototypeOf(g)), g, { fleets: [], visibility: null, planets: g.planets });
applyGalaxy(page, JSON.parse(JSON.stringify(sent)));
assert.notEqual(page.fleets, g.fleets);
assert.equal(fulcrumAt(page), far.index);
assert.deepEqual(seen(page), [true, false], 'the same on a page');
fleet.units[0].dead = true;
assert.deepEqual(seen(g), [false, false], 'lost with her');
fleet.units[0].dead = false;

// ---- Ventress in a battle of the engine's own: the computer cloaks her on the way, drops it in reach, and the volley hits hard
const THREE = await import('../public/vendor/three/build/three.module.js'),
  { World, Team, Player, modelsForType } = await import('../public/js/game/sim.js'),
  { preloadModels } = await import('../public/js/model.js'),
  { loadMap } = await import('../public/js/ted.js'),
  { seedSim } = await import('../public/js/game/simrandom.js');
const map = await loadMap('RM01_Space_Planet_Kuat.TED'),
  target = db.type('Star_Destroyer'),
  models = new Set();
for (const t of [ventress, target, ahsoka]) modelsForType(t, null, models, new Set());
await preloadModels([...models].filter(Boolean));
const nothing = new Proxy({}, { get: () => () => {} });
function battle() {
  seedSim(5);
  const w = new World({ scene: new THREE.Scene(), fx: nothing, audio: nothing, map });
  w.modelOpts = { headless: true };
  w.artReady = () => true;
  w.onEvent = () => {};
  w.fog = false;
  const [a, b] = ['CIS', 'Empire'].map((n, i) => w.addPlayer(new Player(i, w.addTeam(new Team(i, n)), {})));
  return { w, a, b };
}
{
  const { w, a, b } = battle(),
    u = w.spawn(ventress, a, 0, 0),
    foe = w.spawn(target, b, 0, 0);
  foe.holdFire = true;
  const at = gap => ((foe.x = u.x + gap), (foe.y = u.y), (u.target = foe)),
    st = u.abilities.find(s => s.def.kind === 'STEALTH'),
    reach = u.maxRange;
  assert.ok(st && reach > 0);
  at(reach * 5);
  warUseAbilities(w, u);
  assert.ok(!st.active, 'too far to creep up on');
  at(reach * 2);
  warUseAbilities(w, u);
  assert.ok(st.active && u.cloaked, 'cloaked on the way in');
  for (const hp of u.hardpoints) hp.cooldown = 3;
  at(reach * 0.5);
  warUseAbilities(w, u);
  assert.ok(!st.active && !u.cloaked, 'and out of it in reach');
  assert.equal(u.mods.damageDealt, AMBUSH.damage);
  assert.ok(
    u.hardpoints.filter(h => h.isWeapon).every(h => h.cooldown === 0),
    'all guns loaded'
  );
  assert.ok(abilityStates(w).some(([s, state]) => s === u && state === 'ambush') && STATES.ambush.look, 'and it shows');
  const till = w.time + AMBUSH.volley + 0.2;
  while (w.time < till) w.update(1 / 30);
  assert.equal(u.mods.damageDealt, 1, 'for a moment');
  assert.ok(st.cooldown > AMBUSH.recharge - AMBUSH.volley - 1);
  // it ends by itself too, with the same volley
  st.cooldown = 0;
  assert.equal(useAbility(w, u, 'STEALTH', true), null);
  st.timer = 0.01;
  w.update(1 / 30);
  assert.equal(u.mods.damageDealt, AMBUSH.damage);
}
{
  // the same fight with and without the volley
  const hurt = ambush => {
    const { w, a, b } = battle(),
      u = w.spawn(ventress, a, 0, 0),
      foe = w.spawn(target, b, 1500, 0);
    foe.holdFire = true;
    if (ambush) useAbility(w, u, 'STEALTH', true), useAbility(w, u, 'STEALTH', false);
    else for (const hp of u.hardpoints) hp.cooldown = 0;
    u.setOrder({ kind: 'attack', target: foe });
    const had = foe.health + foe.shield + foe.hardpoints.reduce((n, h) => n + (h.health || 0), 0);
    for (let i = 0; i < 30 * 12; i++) w.update(1 / 30);
    return had - foe.health - foe.shield - foe.hardpoints.reduce((n, h) => n + (h.health || 0), 0);
  };
  const plain = hurt(false),
    hard = hurt(true);
  console.log('12 seconds against a Star Destroyer: without the volley', Math.round(plain), 'with it', Math.round(hard));
  assert.ok(plain > 0 && hard > plain * 1.3, `${plain} ${hard}`);
}
{
  // Ahsoka's fighter flies, and shoots
  const shot = type => {
    const { w, a, b } = battle(),
      e = w.spawn(type, a, 0, 0),
      foe = w.spawn(target, b, 900, 0),
      u = e.fighters?.[0] || e;
    let dealt = 0;
    const damage = w.applyDamage;
    w.applyDamage = function (t, n, o) {
      if (t === foe && o?.from === u) dealt += n;
      return damage.call(this, t, n, o);
    };
    foe.holdFire = true;
    e.setOrder({ kind: 'attack', target: foe });
    for (let i = 0; i < 30 * 60; i++) w.update(1 / 30);
    return dealt;
  };
  const hers = shot(ahsoka),
    his = shot(luke);
  console.log('a minute against a Star Destroyer: Ahsoka', Math.round(hers), 'Luke', Math.round(his));
  assert.ok(hers > his * 0.25 && hers < his * 1.5, 'a hero, if no match for him against ships');
}
console.log('PASS: Ventress and Ahsoka: ships, cards, Force; Fulcrum sees one jump, on a page too; the computer cloaks and strikes');
process.exit(0);
