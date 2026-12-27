// Galactic War fork (GPL-3.0-or-later): the Sith's Mass Shadow Generator (war/ai/massshadow.js, decision 252), with Remake's
// own data through a headless war: saved for, built at Malachor V, deployed, kept through a save, fired, and back with its fleet. Skipped
// without the game or Remake.
//
//   node tools/test-war-massshadow.mjs
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const mod = process.env.SWR_REMAKE || 'C:/Program Files (x86)/Steam/steamapps/workshop/content/32470/3372762649';
const { bootWar, gamePath } = await import('../war/headless.mjs');
let installed = existsSync(mod);
try {
  gamePath();
} catch {
  installed = false;
}
if (!installed) {
  console.log('skipped: no game install or no Remake at', mod);
  process.exit(0);
}
const { db } = await import('../public/js/gamedata.js');
const { aiProductionBlock, setTechLevel } = await import('../public/js/game/galacticproduction.js');
const { catalogue, stationTypes } = await import('../public/js/game/war/ai/spending.js');
const { placeStartingForce } = await import('../public/js/game/galaxy.js');
const { SHADOW } = await import('../public/js/game/war/heroshipdata.js');
const { isSuperweapon, isMega, isMegaHull } = await import('../public/js/game/war/ai/megaships.js');
const { specialCombatant } = await import('../public/js/game/galacticautoresolve.js');
const { shadowTargets, SHADOW_EVERY, SHADOW_LEAST, SHADOW_PATIENCE, SHADOW_WARNING } = await import(
  '../public/js/game/war/ai/massshadow.js'
);
const t = n => db.type(n),
  key = x => String(x || '').toUpperCase();

let war = await bootWar({ mod, seed: 7 });
for (let i = 0; i < 6000 && (!i || !war.game.ai.fleetsOf(war.game.ai.sides.get('SITH'), 'main').length); i++) await war.step();
const g0 = war.galaxy,
  weapon = t(SHADOW.type);

// ---- what it is ------------------------------------------------------------------------------
const sithPlayer = g => g.players.find(p => p.faction === 'Sith');
assert.ok(weapon.num('Tech_Level') <= sithPlayer(g0).maxTech, 'within the Sith’s last tech level');
assert.equal(weapon.num('Build_Cost_Credits'), 50000);
assert.ok(isSuperweapon(weapon), 'never fleet filler or a commander’s to buy');
assert.ok(!isMega(weapon) && !isMegaHull(weapon));
assert.ok(!weapon.categories().has('SUPER'), 'autoresolve does not hand its side the win');
const odds = specialCombatant({ original: weapon });
assert.ok(!odds.killer && !odds.superWeapon && !odds.super, JSON.stringify(Object.keys(odds)));

// ---- a stage: the Sith at Malachor V in era 2, the CSA's fleet one lane away ---------------------
const named = (g, n) => g.planets.find(p => p.name === n);
function give(g, planet, owner, yard) {
  const p = named(g, planet);
  g.fleets = g.fleets.filter(f => f.planet !== p.index);
  p.orbitalStructures.length = 0;
  p.owner = owner;
  p.station = null;
  const base = stationTypes(owner).sort((a, b) => b.num('Base_Level', 0) - a.num('Base_Level', 0))[0];
  placeStartingForce(p, owner, base, g.fleets);
  p.stationOwner = owner;
  p.spaceLevel = 5;
  if (yard) placeStartingForce(p, owner, t(yard), g.fleets);
  return p;
}
const malachor = give(g0, SHADOW.site, 'Sith', 'GC_Shipyard_TOR'),
  kaas = give(g0, 'Kaas_GC', 'Sith', 'GC_Shipyard_TOR'),
  target = give(g0, 'Zygerria_GC', 'CSA');
g0.warEra = 1;
for (const p of g0.players) setTechLevel(g0, p.faction, 5);
assert.equal(aiProductionBlock(g0, malachor.index, 'Sith', weapon), 'Requires a higher tech level', 'not in the first era');
g0.warEra = 2;
for (const p of g0.players) setTechLevel(g0, p.faction, 5);
assert.equal(aiProductionBlock(g0, malachor.index, 'Sith', weapon), null, 'Malachor V builds it');
assert.ok(aiProductionBlock(g0, kaas.index, 'Sith', weapon), 'nowhere else');
assert.ok(!catalogue('Sith').some(x => (x.type || x).name === SHADOW.type) || isSuperweapon(weapon));
malachor.owner = 'Empire';
assert.ok(aiProductionBlock(g0, malachor.index, 'Empire', weapon), 'nor anyone else');
malachor.owner = 'Sith';

// ---- the money: a share of the income, the rest stays with the fleets ----------------------------
const ai = war.game.ai,
  side = ai.sides.get('SITH'),
  events = (a = war.game.ai) => a.goalEvents.filter(e => e.weapon === SHADOW.type).map(e => e.event);
sithPlayer(g0).credits = 60000;
const reserve = () => ai.superweaponReserve(side, sithPlayer(g0), { unpaid: 0 }, [], 0, ai.index(side));
reserve();
ai.time += 450;
const first = reserve();
assert.ok(first > 0 && first < 60000, `half the income of ten paydays, not all it has: ${first}`);
assert.equal(ai.superweaponReserve({ faction: 'CSA' }, sithPlayer(g0), { unpaid: 0 }, [], 0), 0, 'no one else saves for it');
side.shadow.saved = 50000;
sithPlayer(g0).credits = 250000;
reserve();
const job =
  malachor.production.space?.find(j => j.type === weapon) ||
  Object.values(malachor.production)
    .flat()
    .find(j => j.type === weapon);
assert.ok(job, 'ordered once it is saved for');
const main = side.fleets.get(job.warFleet);
assert.equal(main?.kind, 'main', 'it goes to a main fleet');
assert.equal(reserve(), 0, 'one at a time');

// ---- built, deployed, saved, fired ------------------------------------------------------------
for (const p of Object.values(malachor.production)) p.length = 0;
let nid = Math.max(...g0.fleets.flatMap(f => f.units.map(u => u.nid || 0))) + 1;
const park = (g, p, owner, type, n = 1) => {
  const units = Array.from({ length: n }, () => ({ type: t(type), nid: nid++ }));
  g.fleets.push({ owner, units, planet: p.index, pos: null, path: [], dest: -1, leg: null, slot: 0 });
  return units;
};
const think = (a, seconds = 0) => {
  a.time += seconds;
  const s = a.sides.get('SITH');
  a.behaviours.at(massShadowAt(a))({ side: s, at: a.index(s) });
  return s;
};
const massShadowAt = a => a.behaviours.findIndex(b => b.name === 'massShadow');
const [ship] = park(g0, malachor, 'Sith', SHADOW.type);
main.members.add(ship.nid);
ai.time = 5000;
think(ai);
assert.ok(events().includes('superweapon-built'));
assert.equal(side.shadow.aim, undefined, 'nothing worth it');
const popOf = t('Hammerhead_Frigate_CSA')
    ? 'Hammerhead_Frigate_CSA'
    : [...db.types.values()].find(
        x =>
          x.tag === 'SpaceUnit' &&
          x.list('Affiliation').includes('CSA') &&
          x.num('Population_Value', 0) >= 10 &&
          !isMega(x) &&
          !isSuperweapon(x)
      ).name,
  each = t(popOf).num('Population_Value', 0),
  count = Math.ceil(SHADOW_LEAST / each) + 4,
  fleet = park(g0, target, 'CSA', popOf, count);
assert.equal(shadowTargets(g0, malachor.index, 'Sith')[0]?.p, target.index);
assert.equal(shadowTargets(g0, malachor.index, 'Sith', { busy: () => true }).length, 0, 'never into a battle');
think(ai);
assert.equal(side.shadow.aim?.p, target.index);
assert.ok(!main.members.has(ship.nid), 'the fleet it came with is free to go');
think(ai, SHADOW_WARNING - 5);
assert.ok(!ship.dead, 'not before its time');

const saved = JSON.parse(JSON.stringify(war.save()));
war = await bootWar({ mod, restore: saved });
const g = war.galaxy,
  ai2 = war.game.ai,
  zygerria = named(g, 'Zygerria_GC'),
  orbit = () => g.fleets.filter(f => f.planet === zygerria.index && !f.leg && f.owner === 'CSA').flatMap(f => f.units);
assert.equal(ai2.sides.get('SITH').shadow.aim?.p, target.index, 'a save keeps the warning running');
const before = orbit().length;
assert.ok(before >= count);
ai2.time = Math.max(ai2.time, ai2.sides.get('SITH').shadow.aim.at);
const s2 = think(ai2);
assert.ok(events(ai2).includes('superweapon-hit'), JSON.stringify(ai2.goalEvents.slice(-3)));
const left = orbit().length;
assert.ok(left < before * 0.4 && left > 0, `most, not all: ${before} to ${left}`);
assert.equal(zygerria.spaceLevel, 0, 'the station is gone');
assert.ok(!zygerria.destroyed && zygerria.owner === 'CSA', 'the planet is not');
const kept2 = g.fleets.flatMap(f => f.units).filter(u => (u.carries || u.type).name === SHADOW.type);
assert.equal(kept2.length, 1, 'it is kept (decision 342)');
const [second] = kept2;
assert.ok(!second.dead);
think(ai2, 1);
assert.equal([...s2.fleets.values()].find(f => f.members.has(second.nid))?.kind, 'main', 'and is with a main fleet again');
assert.equal(s2.shadow.next, ai2.time - 1 + SHADOW_EVERY);
assert.ok(![...s2.fleets.values()].some(f => f.weapon === 'massShadow'));

// ---- the next shot waits; one whose orbit is changed, or that is lost, never fires -----------------
const home = named(g, SHADOW.site);
nid += 100000;
park(g, zygerria, 'CSA', popOf, count);
think(ai2, 60);
assert.ok(!s2.shadow.aim, 'twenty minutes between shots');
think(ai2, SHADOW_EVERY);
assert.ok(s2.shadow.aim);
const holder = g.fleets.find(f => f.units.includes(second));
holder.planet = named(g, 'Kaas_GC').index;
think(ai2, 10);
assert.ok(!s2.shadow.aim && !second.dead, 'moved off: it packs up and is kept');
assert.equal(events(ai2).at(-1), 'superweapon-foiled');
holder.planet = home.index;
think(ai2, SHADOW_PATIENCE + 10);
assert.ok(s2.shadow.aim, 'and may deploy again');
g.fleets = g.fleets.filter(f => f !== holder);
const kept = orbit().length;
think(ai2, SHADOW_WARNING + 10);
assert.equal(orbit().length, kept, 'destroyed before it fired: nothing happens');
assert.deepEqual(events(ai2).slice(-2), ['superweapon-foiled', 'superweapon-lost']);
assert.ok(key(home.owner) === 'SITH');
console.log(
  `PASS: war mass shadow generator: Malachor V alone, half the income, ${before} ships to ${left}, back with its fleet, kept through a save`
);
process.exit(0);
