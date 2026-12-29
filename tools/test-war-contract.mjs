// Galactic War fork (GPL-3.0-or-later): the heroes of decision 440 on the galaxy map: when they come, Gallandro's contract
// (war/contract.js) and Bo-Katan Kryze in the Crusade (war/crusade.js). Needs the game and Remake.
//
//   node tools/test-war-contract.mjs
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
  { ANALYSIS, CONTRACT, HERO_BACK, heroOf, isHeroShip } = await import('../public/js/game/war/heroshipdata.js'),
  { heroWait, tendHeroShips } = await import('../public/js/game/war/heroships.js'),
  { contractLoss, contractStep, contractText, held } = await import('../public/js/game/war/contract.js'),
  { callCrusade, CRUSADE, crusadeStep } = await import('../public/js/game/war/crusade.js'),
  { HERO_REVIEW } = await import('../public/js/game/war/ai/heroes.js'),
  { WarAI } = await import('../public/js/game/war/ai/warai.js'),
  { WAR_NOTICES } = await import('../public/js/game/war/notices.js'),
  { placeStartingForce, stampIds } = await import('../public/js/game/galaxy.js');

for (let i = 0; i < 2000 && !(war.game.ai.era && war.game.ai.fightTools && i > 20); i++) await war.step();
const { galaxy: g, game } = war,
  ai = game.ai,
  key = x => String(x || '').toUpperCase(),
  typeOf = u => u.carries || u.type,
  ships = hero => g.fleets.flatMap(f => f.units.filter(u => !u.dead && isHeroShip(typeOf(u).name, hero)).map(u => ({ f, u }))),
  tend = () => {
    tendHeroShips(ai);
    ai.time += 31;
    tendHeroShips(ai);
    stampIds(g);
  };

// ---- the cards
const card = t =>
  t
    .list('Encyclopedia_Text')
    .map(id => db.t(id))
    .join(' ');
for (const [name, face, says] of [
  ['War_Pellaeon_Chimaera', 'Chimaera', 'half the time'],
  ['War_Daala_Gorgon', 'i_button_Daala.tga', '25% more damage'],
  ['War_Gallandro_Widow', 'WAR_CARD_GALLANDRO.PNG', '15 minutes'],
  ['War_Bokatan_Kandosii', 'WAR_CARD_BOKATAN.PNG', 'double damage to his ship'],
  ['War_Kalani_Recusant', 'WAR_CARD_KALANI.PNG', 'up to 20%'],
  ['War_Kalani_Providence', 'WAR_CARD_KALANI.PNG', 'up to 20%']
]) {
  const t = db.type(name);
  assert.ok(t.bool('Is_Named_Hero') && t.num('Tech_Level') === 99 && heroOf(name), name);
  assert.ok(card(t).includes(says), card(t));
  assert.equal(t.str('Icon_Name'), db.type(face)?.str('Icon_Name') || face, 'the ship’s own icon, or a portrait');
  assert.ok(!/undefined|NaN|TEXT_/.test(card(t) + db.t(t.str('Text_ID'))), card(t));
  assert.equal(heroWait(name, 0), HERO_BACK[name.includes('Widow') ? 'light' : name.includes('Kalani') ? 'leader' : 'warship']);
}
assert.equal(ANALYSIS.most, 0.2);
assert.equal(db.type('Gorgon_Star_Destroyer_II').num('Tech_Level'), 99, 'nobody buys an Admiral Daala');

// ---- when they come, and one of each
const there = () => ['pellaeon', 'daala', 'gallandro', 'bokatan', 'kalani'].map(h => ships(h).length).join('');
tend();
assert.equal(there(), '00001');
for (const [level, now] of [
  [2, '00101'],
  [3, '00111'],
  [4, '01111']
]) {
  ai.era.level = level;
  tend();
  tend();
  assert.equal(there(), now, 'era ' + level);
}
assert.equal(typeOf(ships('kalani')[0].u).name, 'War_Kalani_Providence');
(ai.ending ||= {}).dark = ai.time;
tend();
tend();
assert.equal(there(), '11111', 'Pellaeon with the Dark Empire');
delete ai.ending.dark;
assert.deepEqual(
  ['pellaeon', 'daala', 'gallandro', 'bokatan', 'kalani'].map(h => ships(h)[0].f.owner),
  ['Empire', 'Empire', 'CSA', 'Mandalorians', 'CIS']
);
// the mod's own copy, should its story place one, becomes the one there is
placeStartingForce(g.planets[ships('gallandro')[0].f.planet], 'CSA', db.type('Widow'), g.fleets);
tend();
assert.equal(ships('gallandro').length, 1);

// ---- Gallandro's contract
const news = [];
game.warContract = (...a) => news.push(a);
assert.ok(WAR_NOTICES.includes('warContract'));
const csa = ai.sides.get('CSA'),
  mains = () => ai.fleetsOf(csa, 'main');
csa.heroReview = -Infinity;
ai.think(csa);
const him = ships('gallandro')[0].u,
  his = () => mains().find(f => f.members.has(him.nid));
console.log('the CSA has', mains().length, 'main fleets; Gallandro is in one:', !!his());
assert.ok(his(), 'the computer puts him in a main fleet');

const step = (n = 1) => {
  for (let i = 0; i < n; i++) {
    ai.time += CONTRACT.every;
    contractStep(ai);
  }
};
// losses go through the game's own path: a ship lost in a battle, the killer named by side
const worlds = g.planets.filter(p => !p.background && !p.warPlaceholder && !p.destroyed && !p.restricted),
  base = g.planets[his().home],
  next = g.links[base.index].map(l => g.planets[l.to]).find(p => worlds.includes(p));
assert.ok(next);
placeStartingForce(next, 'Empire', db.type('War_Harkov_Star_Destroyer'), g.fleets);
placeStartingForce(next, 'CSA', db.type('Star_Destroyer_W'), g.fleets);
stampIds(g);
const at = (p, owner) => g.fleets.find(f => !f.leg && f.planet === p.index && f.owner === owner && f.units.length),
  foe = at(next, 'Empire').units.find(u => isHeroShip(typeOf(u).name, 'harkov')),
  lose = () => game.story.combatDeath(at(next, 'CSA').units[0], next, 'CSA', 'Empire');
ai.contract = undefined;
step();
assert.equal(ai.contract.on, undefined, 'nobody has hurt them yet');
lose();
step();
assert.equal(ai.contract.on, undefined, 'one ship is not enough');
lose();
lose();
assert.ok(ai.contract.hurt[foe.nid].n > CONTRACT.least, 'told by the game, with who was there: ' + JSON.stringify(ai.contract));
assert.ok(Math.abs(held(ai.contract.hurt[foe.nid], ai.time + CONTRACT.fades) / ai.contract.hurt[foe.nid].n - 0.5) < 0.01);
// the lost ship is really gone
at(next, 'CSA').units.shift();
g.fleets = g.fleets.filter(f => f.units.length);
// only what stands at that world now counts for the odds
for (const f of g.fleets) if (!f.leg && f.planet === next.index) f.units = f.units.filter(u => u === foe);
g.fleets = g.fleets.filter(f => f.units.length);
const strong = his();
strong.task = null;
for (let i = 0; i < 8; i++) placeStartingForce(base, 'CSA', db.type('Star_Destroyer_W'), g.fleets);
stampIds(g);
for (const u of g.fleets.filter(f => !f.leg && f.planet === base.index && f.owner === 'CSA').flatMap(f => f.units))
  if (typeOf(u).name === 'Star_Destroyer_W') strong.members.add(u.nid);
if (ships('gallandro')[0].f.planet !== base.index) {
  const { f, u } = ships('gallandro')[0];
  f.units.splice(f.units.indexOf(u), 1);
  at(base, 'CSA').units.push(u);
}
next.stationOwner = next.owner = 'Empire';
next.spaceLevel = 0;
step();
assert.deepEqual(news.at(-1), ['taken', { type: 'War_Harkov_Star_Destroyer', name: '', nid: foe.nid }]);
assert.equal(strong.task?.kind, 'contract', 'his fleet goes at once');
assert.equal(strong.task.target, next.index);
const flying = g.fleets.filter(f => f.leg && f.dest === next.index && f.owner === 'CSA');
assert.ok(flying.some(f => f.units.includes(him)) && flying.length === 1, 'with him, and not one by one');
// once is enough
step(3);
assert.equal(g.fleets.filter(f => f.leg && f.dest === next.index && f.owner === 'CSA').length, 1);
// saved with the war
const copy = Object.create(WarAI.prototype);
Object.assign(copy, { g, sides: new Map(), chains: {}, game });
copy.restore(JSON.parse(JSON.stringify(ai.snapshot())));
assert.deepEqual(copy.contract, JSON.parse(JSON.stringify(ai.contract)));
assert.equal([...copy.sides.get('CSA').fleets.values()].find(f => f.members.has(him.nid)).task.kind, 'contract');
// it runs out: home, nobody next, and not the same one again though they do it again
const land = p => {
  for (const f of g.fleets)
    if (f.leg && f.owner === 'CSA' && f.units.includes(him))
      Object.assign(f, { leg: null, dest: -1, path: [], planet: p.index, pos: null });
};
land(next);
ai.time += CONTRACT.lasts;
step();
assert.equal(news.at(-1)[0], 'late');
assert.equal(ai.contract.on, undefined);
assert.equal(strong.task?.stage, 'home', 'and home');
land(base);
step();
assert.equal(strong.task, null);
contractLoss(ai, { record: { type: db.type('Star_Destroyer_W') }, planet: next, owner: 'CSA' }, 'Empire');
assert.ok(ai.contract.hurt[foe.nid]);
ai.time += CONTRACT.rest;
step();
assert.equal(ai.contract.on, undefined, 'spared for a while');
ai.time += CONTRACT.spared;
ai.contract.hurt[foe.nid] = { n: 1e5, at: ai.time };
step();
assert.equal(ai.contract.on?.nid, foe.nid);
// destroyed by anyone: over
game.story.combatDeath(foe, next, 'Empire', 'RebelAlliance');
assert.deepEqual([news.at(-1)[0], news.at(-1)[2], ai.contract.on], ['done', null, undefined]);
// and with him
const other = ships('piett')[0] || ships('palpatine')[0];
ai.contract = { next: 0, hurt: { [other.u.nid]: { n: 1e5, at: ai.time } }, spared: {} };
step();
assert.equal(ai.contract.on?.nid, other.u.nid);
game.story.combatDeath(him, base, 'CSA', 'Empire');
assert.equal(news.at(-1)[0], 'lost');
for (const what of ['taken', 'done', 'lost', 'late', 'gone'])
  for (const who of ['', 'Admiral Harkov']) assert.ok(!/undefined|null/.test(contractText(what, who, 'him')), what);
console.log(['taken', 'done', 'lost', 'late'].map(w => contractText(w, '') + '\n' + contractText(w, 'Admiral Harkov', 'him')).join('\n'));

// ---- Bo-Katan leads the Crusade's second host, stays with it, and is still there after it
const clans = ai.sides.get('MANDALORIANS'),
  her = ships('bokatan')[0].u;
ai.crusade = undefined;
ai.vong = undefined;
// (a Consortium worth a crusade)
const nest = worlds.find(p => p.owner === 'CriminalUnderworld');
for (let i = 0; i < 30; i++) placeStartingForce(nest, 'CriminalUnderworld', db.type('Kedalbe_Battleship_CU'), g.fleets);
callCrusade(ai);
ai.time += CRUSADE.warning + 1;
crusadeStep(ai);
stampIds(g);
const hosts = ai.crusade.hosts.map(h => clans.fleets.get(h.id));
assert.equal(ships('bokatan').length, 1);
assert.equal(ships('bokatan')[0].u, her, 'the same ship');
assert.ok(hosts[1].members.has(her.nid) && hosts[1].members.size > 1, 'at the head of the second host');
assert.equal([...clans.fleets.values()].filter(f => f.members.has(her.nid)).length, 1);
assert.equal(ships('bokatan')[0].f.planet, hosts[1].home, 'with them at the meeting place');
tendHeroShips(ai);
assert.equal(ships('bokatan').length, 1);
hosts[1].task = null;
ai.time += HERO_REVIEW + 1;
clans.heroReview = -Infinity;
const { createHeroes } = await import('../public/js/game/war/ai/heroes.js');
createHeroes(ai)({ side: clans, at: ai.index(clans) });
assert.ok(hosts[1].members.has(her.nid), 'the review leaves her there');
ai.crusade.over = ai.time;
ai.crusade.next = 0;
crusadeStep(ai);
assert.ok(!her.dead && ships('bokatan').length === 1 && ships('bokatan')[0].u === her, 'she stays when most go home');
tend();
assert.equal(ships('bokatan').length, 1);
// away or dead, the hosts come without her
ships('bokatan').forEach(({ f, u }) => f.units.splice(f.units.indexOf(u), 1));
ai.crusade = undefined;
callCrusade(ai);
ai.time += CRUSADE.warning + 1;
crusadeStep(ai);
assert.equal(ships('bokatan').length, 0);
assert.equal(ai.crusade.hosts.length, CRUSADE.hosts);
console.log('PASS: five heroes come in their time; a contract is taken, hunted, saved and ended; Bo-Katan leads a host');
process.exit(0);
