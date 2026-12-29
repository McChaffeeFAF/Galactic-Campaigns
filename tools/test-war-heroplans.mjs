// Galactic War fork (GPL-3.0-or-later): the heroes of decision 441 on the galaxy map: when they come, Lando Calrissian's Bold manoeuvre
// and Lumiya's hunt (war/ai/heroplans.js). Needs the game and Remake.
//
//   node tools/test-war-heroplans.mjs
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
  { BOLD, HERO_BACK, heroOf, HUNTS_LUKE, isHeroShip } = await import('../public/js/game/war/heroshipdata.js'),
  { heroWait, tendHeroShips } = await import('../public/js/game/war/heroships.js'),
  { isHeroCraft } = await import('../public/js/game/war/herocraft.js'),
  { isForceHero } = await import('../public/js/game/war/shroud.js'),
  { boldWays, heroPull } = await import('../public/js/game/war/ai/heroplans.js'),
  { createFighting } = await import('../public/js/game/war/ai/fighting.js'),
  { ownReach } = await import('../public/js/game/war/ai/spending.js'),
  { hostilePlace } = await import('../public/js/game/airoute.js'),
  { WarAI } = await import('../public/js/game/war/ai/warai.js'),
  { WAR_NOTICES } = await import('../public/js/game/war/notices.js'),
  { placeStartingForce, stampIds } = await import('../public/js/game/galaxy.js');

for (let i = 0; i < 2000 && !(war.game.ai.era && war.game.ai.fightTools && i > 20); i++) await war.step();
const { galaxy: g, game } = war,
  ai = game.ai,
  typeOf = u => u.carries || u.type,
  ships = hero => g.fleets.flatMap(f => f.units.filter(u => !u.dead && isHeroShip(typeOf(u).name, hero)).map(u => ({ f, u }))),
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
for (const [name, face, says, back, force] of [
  ['War_Lando_Assault_Frigate', 'WAR_CARD_LANDO.PNG', 'every 8 minutes', 'light', false],
  ['War_Teneniel_Battledragon', 'WAR_CARD_TENENIEL.PNG', 'slowed to 40%', 'warship', true],
  ['War_Lumiya_Centurion', 'WAR_CARD_LUMIYA.PNG', 'triple damage to his ship', 'warship', true],
  ['War_Kyp_X_Wing', 'WAR_CARD_KYP.PNG', '8,000 damage', 'light', true]
]) {
  const t = db.type(name);
  assert.ok(t.bool('Is_Named_Hero') && t.num('Tech_Level') === 99 && heroOf(name), name);
  assert.ok(card(t).includes(says), card(t));
  assert.equal(t.str('Icon_Name'), db.type(face)?.str('Icon_Name') || face, 'the ship’s own icon, or a portrait');
  assert.ok(!/undefined|NaN|TEXT_|yoda/i.test(card(t) + db.t(t.str('Text_ID'))), card(t));
  assert.equal(heroWait(name, 0), HERO_BACK[back]);
  assert.equal(isForceHero(t), force);
}
assert.ok(isHeroCraft(db.type('War_Kyp_X_Wing')));

// ---- when they come
const there = () => ['lando', 'teneniel', 'lumiya', 'kyp'].map(h => ships(h).length).join('');
for (const [level, now] of [
  [3, '0000'],
  [4, '1100'],
  [5, '1101']
]) {
  ai.era.level = level;
  tend();
  assert.equal(there(), now, 'era ' + level);
}
(ai.ending ||= {}).vader = ai.time;
ai.ending.redeemed = ai.time;
tend();
assert.equal(there(), '1101', 'no Lumiya when Vader came back to the light');
delete ai.ending.redeemed;
tend();
assert.equal(there(), '1111', 'but when he died');
assert.deepEqual(
  ['lando', 'teneniel', 'lumiya', 'kyp'].map(h => ships(h)[0].f.owner),
  ['RebelAlliance', 'Hapan', 'Sith', 'RebelAlliance']
);
// she comes back as others do, once
{
  const { f, u } = ships('lumiya')[0];
  f.units.splice(f.units.indexOf(u), 1);
  tendHeroShips(ai);
  ai.time += HERO_BACK.warship - 60;
  tendHeroShips(ai);
  assert.equal(ships('lumiya').length, 0, 'not at once');
  ai.time += 120;
  tend();
  assert.equal(ships('lumiya').length, 1, 'but after her wait');
}
delete ai.ending.vader;

// ---- Lando: past one enemy world, and only one
const rebels = ai.sides.get('REBELALLIANCE'),
  news = [];
game.warBold = (...a) => news.push(a.map(p => p.name));
assert.ok(WAR_NOTICES.includes('warBold'));
const he = ships('lando')[0],
  fleet = ai.fleetsOf(rebels, 'main')[0] || ai.newFleet(rebels, 'main', he.f.planet);
for (const f of rebels.fleets.values()) f.members.delete(he.u.nid);
fleet.members = new Set([he.u.nid]);
fleet.home = he.f.planet;
fleet.task = null;
let at = ai.index(rebels);
const held = p => g.planets[p].owner !== 'RebelAlliance' && hostilePlace(g, g.planets[p], 'RebelAlliance'),
  ways = boldWays(ai, rebels, fleet, at),
  plain = ownReach(g, 'RebelAlliance', fleet.home);
assert.ok(ways.size > 0, 'worlds he can get to');
for (const [p, way] of ways) {
  assert.ok(!plain.has(p), 'none that any fleet could reach');
  assert.equal(way.at(-1), p);
  assert.equal(way.slice(0, -1).filter(held).length, 1, way.join());
  [fleet.home, ...way].reduce((a, b) => (assert.ok(g.links[a].some(l => l.to === b)), b));
}
assert.equal(boldWays(ai, rebels, { ...fleet, members: new Set() }, at).size, 0, 'nobody else');
// the computer uses it: everything it could strike in the usual way is out of the question, one world behind the line is not
const [goal, way] = [...ways].find(([p, w]) => w.length <= 4 && !['RebelAlliance', 'Neutral'].includes(g.planets[p].owner));
for (let i = 0; i < 12; i++) placeStartingForce(g.planets[fleet.home], 'RebelAlliance', db.type('MC80_Star_Cruiser_RA'), g.fleets);
stampIds(g);
for (const u of g.fleets.filter(f => !f.leg && f.planet === fleet.home && f.owner === 'RebelAlliance').flatMap(f => f.units))
  if (typeOf(u).name === 'MC80_Star_Cruiser_RA') {
    for (const f of rebels.fleets.values()) f.members.delete(u.nid);
    fleet.members.add(u.nid);
  }
for (const f of [...rebels.fleets.values()]) if (f !== fleet) rebels.fleets.delete(f.id);
for (const p of g.planets) if (p.index !== goal && p.index !== fleet.home && p.owner !== 'RebelAlliance') p.warShut = true;
// (a stand-in for a front where nothing else is worth it)
for (const p of plain.keys())
  if (p !== fleet.home && g.planets[p].owner !== 'RebelAlliance') g.planets[p].warPlaceholder = !way.includes(p);
for (const f of g.fleets) if (!f.leg && f.planet === goal) f.units = [];
g.fleets = g.fleets.filter(f => f.units.length);
g.planets[goal].spaceLevel = 0;
for (const q of way.slice(0, -1))
  if (held(q)) for (let i = 0; i < 25; i++) placeStartingForce(g.planets[q], g.planets[q].owner, db.type('Star_Destroyer_II'), g.fleets);
stampIds(g);
fleet.cap = 1;
ai.bold = undefined;
at = ai.index(rebels);
g.time += 0.001; // (ownReach keeps its answers for a moment of the galaxy)
const direct = boldWays(ai, rebels, fleet, at);
console.log(
  'past',
  way
    .slice(0, -1)
    .map(p => g.planets[p].name)
    .join(', '),
  'to',
  g.planets[goal].name,
  direct.has(goal)
);
const fight = createFighting(ai);
rebels.lastAttack = -1e5; // (long without an attack: the lowest odds)
fight({ side: rebels, at });
assert.equal(fleet.task?.kind, 'attack', 'it goes');
assert.ok(direct.has(fleet.task.target), 'past the line');
assert.equal(news.length, 1);
const flying = g.fleets.find(f => f.units.includes(he.u));
assert.ok(flying.leg && flying.warRaid?.past.some(held), 'flown as a raid is');
assert.equal(ai.bold, ai.time + BOLD.every);
fleet.task = null;
assert.equal(boldWays(ai, rebels, fleet, ai.index(rebels)).size, 0, 'and not again so soon');
const copy = Object.create(WarAI.prototype);
Object.assign(copy, { g, sides: new Map(), chains: {}, game });
copy.restore(JSON.parse(JSON.stringify(ai.snapshot())));
assert.equal(copy.bold, ai.bold, 'saved');

// ---- Lumiya
const sith = ai.sides.get('SITH'),
  her = ships('lumiya')[0],
  hunters = { members: new Set([her.u.nid]) },
  luke = g.planets.find(p => p.owner === 'RebelAlliance' && !p.warPlaceholder && p.index !== fleet.home);
placeStartingForce(luke, 'RebelAlliance', db.type('Luke_Skywalker_X_Wing'), g.fleets);
stampIds(g);
at = ai.index(sith);
assert.equal(heroPull(ai, hunters, at, luke.index), HUNTS_LUKE);
assert.equal(heroPull(ai, hunters, at, fleet.home), 1);
assert.equal(heroPull(ai, { members: new Set() }, at, luke.index), 1);
console.log('PASS: four heroes come in their time; Lando slips past one world; Lumiya wants Luke');
process.exit(0);
