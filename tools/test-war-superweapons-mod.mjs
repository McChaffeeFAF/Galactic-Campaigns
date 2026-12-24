// Galactic War fork (GPL-3.0-or-later): the Death Star in a headless war on the real mod
// (war/ai/superweapons.js). Skipped unless the mod is given and installed.
//
//   node tools/test-war-superweapons-mod.mjs --mod <Remake folder> [--hours 3] [--grant]
//
// The Empire is put at tech 4 at the start; the war then runs until the Death Star is built at
// the Maw and has destroyed a planet, printing when each step happened (galactic time). --grant
// gives the Empire the Death Star's cost at the start, to time the site, build and strike without
// the saving. It then checks that a fleet can be ordered through the asteroid field left behind.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const arg = (name, fallback) => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : fallback;
};
// it runs a war for over half an hour of galactic time (about two minutes alone), longer than
// run-tests.mjs allows beside other tests, so it runs only when given the mod
const mod = arg('--mod', null);
if (!mod || !existsSync(mod)) {
  console.log('SKIP: war superweapons on the mod: give it --mod <Remake folder> (' + (mod || 'none') + ')');
  process.exit(0);
}
const hours = Number(arg('--hours', 3));
const grant = process.argv.includes('--grant');

const { bootWar } = await import('../war/headless.mjs');
const { db } = await import('../public/js/gamedata.js');
const { setTechLevel } = await import('../public/js/game/galacticproduction.js');
const { orderMove } = await import('../public/js/game/fleets.js');
const { STATUS } = await import('../public/js/game/airoute.js');

const wall = Date.now();
const war = await bootWar({ mod });
const g = war.galaxy,
  game = war.game;
const empire = g.players.find(p => /^empire$/i.test(p.faction));
setTechLevel(g, empire.faction, 4);
if (grant) empire.credits += db.type('Death_Star').num('Build_Cost_Credits', 0);
console.log(
  `boot ${((Date.now() - wall) / 1000).toFixed(1)} s; Empire tech ${empire.tech}, credits ${Math.round(empire.credits)}${grant ? ' (granted)' : ''}`
);

// decision 117: the new war's Maw starts with the star base the Death Star needs
for (let i = 0; i < 30 * 15 && g.warMawBase === undefined; i++) await war.step(); // the AI's first think
const maw = g.planets.find(p => p.name === 'The_Maw_GC');
console.log('Maw at boot:', maw.owner, maw.station?.name, 'level', maw.spaceLevel, '| setup', JSON.stringify(g.warMawBase));
assert.equal(maw.spaceLevel, db.type('Death_Star').num('Required_Star_Base_Level', 0), "the Maw has the Death Star's star base");
{
  // never on a restore: a save keeps the base and doesn't place it again
  let snap = null;
  for (let i = 0; i < 300 && !snap; i++) (snap = war.save()) || (await war.step());
  const again = await bootWar({ mod, restore: JSON.parse(JSON.stringify(snap)) });
  for (let i = 0; i < 30 * 15; i++) await again.step();
  const m2 = again.galaxy.planets.find(p => p.name === 'The_Maw_GC');
  assert.equal(again.galaxy.warMawBase, undefined, 'a restored war runs no Maw setup');
  assert.equal(m2.spaceLevel, maw.spaceLevel, 'and keeps the saved base');
  console.log('restore: Maw', m2.station?.name, 'level', m2.spaceLevel, '(no setup step)');
}

const minutes = t => (t / 60).toFixed(1) + ' min';
const seen = new Set();
const timings = [];
let fired = null;
const steps = Math.ceil((hours * 3600) / war.GTICK);
for (let i = 0; i < steps && !fired; i++) {
  await war.step();
  if (i % 300) continue;
  for (const e of game.ai.goalEvents) {
    if (!/^superweapon/.test(e.event) || seen.has(e)) continue;
    seen.add(e);
    const { time, faction, event, ...rest } = e;
    timings.push(`${minutes(time).padStart(9)}  ${event} ${JSON.stringify(rest)}`);
    console.log(timings.at(-1));
    if (event === 'superweapon-fired') fired = e;
  }
  if (i % (300 * 60 * 10) === 0)
    console.log(
      `  ${minutes(game.ai.time)}: credits ${Math.round(empire.credits)}, saving ${JSON.stringify(game.ai.sides.get('EMPIRE').saving)}`
    );
}
console.log(`ran ${minutes(game.ai.time)} of galactic time in ${((Date.now() - wall) / 1000).toFixed(0)} s`);
assert.ok(fired, 'the Death Star was built and fired within ' + hours + ' h');
const field = g.planets.find(p => p.name === fired.planet);
assert.ok(field.destroyed, 'the planet is destroyed');
console.log(`asteroid field ${field.name}: owner ${field.owner}, station ${field.station?.name ?? 'none'}`);

// a fleet ordered across the field: from a neighbour to the planet on its far side. Where another lane is shorter it goes
// round, so some pair of neighbours has to be routed through it, not each.
const links = g.links[field.index].map(l => l.to);
let crossed = null,
  tried = 0;
for (const a of links)
  for (const b of links) {
    if (a === b || g.links[a].some(l => l.to === b) || crossed) continue;
    const from = g.planets[a];
    const ship = { type: db.type('Star_Destroyer'), owner: from.owner };
    const f = { owner: from.owner, units: [ship], planet: a, pos: null, path: [], dest: -1, leg: null, slot: 0 };
    g.fleets.push(f);
    if (orderMove(g, f, b, null, null, { status: STATUS.ANY }) && ++tried && f.path.includes(field.index))
      crossed = { from: from.name, to: g.planets[b].name, path: f.path.map(p => g.planets[p].name) };
    g.fleets.splice(g.fleets.indexOf(f), 1);
  }
if (tried) {
  assert.ok(crossed, `a route runs through the asteroid field (${tried} pairs of neighbours tried)`);
  console.log('routed across the field:', crossed.from, '->', crossed.path.join(' -> '));
} else console.log('no pair of neighbours to route across the field');
console.log('PASS: war superweapons on the mod: the Death Star saved for, built at the Maw and fired');
process.exit(0);
