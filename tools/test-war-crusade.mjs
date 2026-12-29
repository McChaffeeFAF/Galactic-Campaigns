// Galactic War fork (GPL-3.0-or-later): Darth Maul and the Mandalorian Crusade (war/crusade.js, decision 438). Needs the game and
// Remake.
//
//   node tools/test-war-crusade.mjs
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
  { CRUSADE, CLANS, MANDALORE, PREY, crusadeHeroLost, crusadeOdds, crusadePartners, crusadeStep, crusading } = await import(
    '../public/js/game/war/crusade.js'
  ),
  { VONG, vongStep } = await import('../public/js/game/war/vong.js'),
  { HUTT_SPACE } = await import('../public/js/game/war/ai/goals.js'),
  { DARKSABER, isHeroShip } = await import('../public/js/game/war/heroshipdata.js'),
  { bonusSourceDefs, SPACE } = await import('../public/js/game/combatmods.js'),
  { isForceHero } = await import('../public/js/game/war/shroud.js'),
  { crusadeText, loggedSoFar } = await import('../public/js/game/war/omens.js'),
  { placeStartingForce, stampIds } = await import('../public/js/game/galaxy.js'),
  { tendHeroShips } = await import('../public/js/game/war/heroships.js');

// ---- Maul: his ships, his face, and what the saber does
for (const n of ['War_Maul_Kandosii', 'War_Maul_Keldabe']) {
  const t = db.type(n);
  assert.ok(t && t.bool('Is_Named_Hero') && isForceHero(t), n);
  assert.equal(t.str('Icon_Name'), 'WAR_CARD_MAUL.PNG', 'his portrait');
  assert.ok(db.text.has(t.str('Encyclopedia_Text').toUpperCase()), 'his story is told');
  const gift = bonusSourceDefs(t, SPACE).filter(d => d.name === 'War_Hero_Gift');
  assert.equal(gift.length, 1);
  assert.ok(gift[0].self && gift[0].types.has('KEDALBE_BATTLESHIP_CU') && gift[0].types.has(n.toUpperCase()));
  assert.ok(
    gift[0].mods.some(([, v]) => v === DARKSABER.damage),
    JSON.stringify(gift[0].mods)
  );
}
for (const n of DARKSABER.ships) assert.ok(db.type(n), n);
assert.ok(!bonusSourceDefs(db.type('Kedalbe_Battleship_CU'), SPACE).some(d => d.name === 'War_Hero_Gift'), 'nobody else has it');

for (let i = 0; i < 2000 && !(war.game.ai.era && war.game.ai.fightTools && i > 20); i++) await war.step();
const { game, galaxy: g } = war,
  ai = game.ai,
  news = [],
  mandalore = g.planets.find(p => p.name === MANDALORE),
  side = ai.sides.get('MANDALORIANS'),
  prey = g.planets.filter(p => p.owner === PREY),
  worlds = g.planets.filter(p => !p.background && !p.warPlaceholder && !p.destroyed && !p.restricted),
  look = (s = CRUSADE.every) => ((ai.time += s), crusadeStep(ai)),
  maulsShip = () => g.fleets.flatMap(f => f.units.filter(u => isHeroShip((u.carries || u.type).name, 'maul')));
game.warCrusade = what => news.push(what);
ai.crusade = undefined;

// ---- only against a Consortium that runs away with it, from era 3, and with Maul there
for (let i = 0; i < 30; i++) look();
assert.deepEqual(news, [], 'not in era 1');
ai.era.level = 3;
for (let i = 0; i < 30; i++) look();
assert.deepEqual(news, [], 'not while it is no stronger than the rest');
const lost = worlds.filter(p => p.owner !== PREY && p !== mandalore && !g.players.some(x => x.home === p.index)).slice(0, 55),
  before = lost.map(p => p.owner);
for (const p of lost) p.owner = PREY;
for (let i = 0; i < 30; i++) look();
assert.deepEqual(news, [], 'not without Maul');
tendHeroShips(ai);
ai.time += 31;
tendHeroShips(ai);
stampIds(g);
assert.equal(maulsShip().length, 1, 'he comes with era 2');
assert.equal(maulsShip()[0].type.name, 'War_Maul_Keldabe', 'and has the battleship in era 3');
ai.vong = { came: ai.time, next: 0 };
for (let i = 0; i < 30; i++) look();
assert.deepEqual(news, [], 'not right after the Vong');
delete ai.vong;
ai.katana = { began: ai.time };
for (let i = 0; i < 30; i++) look();
assert.deepEqual(news, [], 'nor while the Katana Fleet is about (decision 450)');
delete ai.katana;
ai.vong = undefined;
for (let i = 0; i <= CRUSADE.ahead / CRUSADE.every + 1; i++) look();
assert.deepEqual(news, ['called']);

// the Vong wait for them
ai.vong = { next: 0, rolled: 1 };
ai.era.level = 5;
vongStep(ai);
assert.equal(ai.vong.due, undefined, 'the Vong are not called meanwhile');
ai.vong = { next: ai.time + VONG.every * 100 };
ai.era.level = 3;

for (let i = 0; i < 40; i++) placeStartingForce(prey[i % prey.length], PREY, db.type('Kedalbe_Battleship_CU'), g.fleets); // as in a war that has gone on
const power = o => g.fleets.reduce((n, f) => n + (f.owner === o ? f.units.reduce((m, u) => m + ai.fightTools.recordPower(u, o), 0) : 0), 0),
  had = power(CLANS),
  theirs = power(PREY);
look(CRUSADE.warning);
assert.deepEqual(news, ['called', 'came']);
assert.ok(crusading(ai));
const gained = (power(CLANS) - had) / theirs;
assert.ok(gained > CRUSADE.share * 0.95 && gained < CRUSADE.share * 1.5, 'a third of the Consortium: ' + gained);
const hosts = ai.crusade.hosts.map(h => side.fleets.get(h.id));
assert.equal(hosts.length, CRUSADE.hosts);
assert.ok(
  hosts.every(f => f.kind === 'main' && f.home === mandalore.index && f.members.size > 3),
  'main fleets of their side'
);
assert.equal(new Set(hosts.flatMap(f => [...f.members])).size, hosts.flatMap(f => [...f.members]).length, 'no ship in two');

// ---- whom they fight
const other = worlds.find(p => p.owner === 'Empire'),
  hutt = worlds.find(p => HUTT_SPACE.includes(p.name)),
  beside = g.planets[g.links[mandalore.index][0].to];
mandalore.owner = CLANS;
beside.owner = PREY;
assert.equal(crusadeOdds(ai, side, beside.index), 0, 'the Consortium');
assert.equal(crusadeOdds(ai, side, other.index), Infinity, 'nobody else');
hutt.owner = 'Empire';
assert.equal(crusadeOdds(ai, side, hutt.index), 0, 'but Hutt space, whoever holds it');
hutt.owner = PREY;
assert.equal(crusadeOdds(ai, ai.sides.get('CIS'), other.index), undefined, 'and only the clans');
assert.equal(crusadePartners(ai, side), CRUSADE.hosts - 1, 'their hosts attack together');
assert.equal(crusadePartners(ai, ai.sides.get('CIS')), 0);

// ---- saved and loaded
const kept = JSON.parse(JSON.stringify(ai.snapshot())).crusade;
assert.deepEqual(kept, ai.crusade);
assert.equal(loggedSoFar({ crusade: kept }).WAR_CRUSADE.done, false);

// ---- how it ends
const run = JSON.stringify(ai.crusade),
  again = () => {
    ai.crusade = JSON.parse(run);
    news.length = 0;
  };
look(CRUSADE.least);
assert.deepEqual(news.slice(2), [], 'it goes on while the Consortium leads');
again();
for (const p of worlds.filter(p => HUTT_SPACE.includes(p.name)).slice(0, 5)) p.owner = CLANS;
look();
assert.deepEqual(news, ['won']);
for (const p of worlds.filter(p => HUTT_SPACE.includes(p.name))) p.owner = PREY;
again();
crusadeHeroLost(ai, 'War_Maul_Keldabe', 'Empire');
look();
assert.deepEqual(news, [], 'he comes back from anyone else');
crusadeHeroLost(ai, 'War_Maul_Keldabe', CLANS);
look();
assert.deepEqual(news, ['saber']);
tendHeroShips(ai);
assert.equal(maulsShip().length, 0, 'lost to the clans, he is gone');
ai.time += 5000;
tendHeroShips(ai);
assert.equal(maulsShip().length, 0, 'for good');
again();
lost.forEach((p, i) => (p.owner = before[i]));
ai.time = ai.crusade.came;
look();
assert.deepEqual(news, [], 'not at once when the lead is gone');
look(CRUSADE.least);
assert.deepEqual(news, ['calm']);
const left = power(CLANS);
look();
assert.ok(power(CLANS) - had < 0.6 * (left - had), 'most of the clans go home');
assert.equal(ai.crusade.hosts.length, 0);
assert.equal(new Set(g.fleets.flatMap(f => f.units)).size, g.fleets.flatMap(f => f.units).length, 'no ship in two fleets');
again();
for (const f of g.fleets) if (f.owner === CLANS) f.units = [];
g.fleets = g.fleets.filter(f => f.units.length);
ai.time = ai.crusade.came;
look();
assert.deepEqual(news, ['broken']);
for (let i = 0; i < 100; i++) look();
assert.deepEqual(news, ['broken'], 'once in a war');

// ---- what is said
for (const me of ['Empire', 'RebelAlliance', 'CriminalUnderworld', 'CIS'])
  for (const what of ['called', 'came', 'won', 'saber', 'broken', 'calm'])
    assert.ok(crusadeText({ me, warLink: {} }, what, 'Mandalore').text, me + what);
console.log('PASS: Darth Maul and the Mandalorian Crusade');
process.exit(0);
