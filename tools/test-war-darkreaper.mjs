// Galactic War fork (GPL-3.0-or-later): the Dark Reaper as a ship of the war (decision 256), with Remake's own data through a
// headless war: who may build it and where, its parts on our model, the saving, and a save. Skipped without the game or Remake.
//
//   node tools/test-war-darkreaper.mjs
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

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
const { aiProductionBlock, productionCost, setTechLevel } = await import('../public/js/game/galacticproduction.js');
const { ownReach, stationTypes } = await import('../public/js/game/war/ai/spending.js');
const { placeStartingForce } = await import('../public/js/game/galaxy.js');
const { DARK_REAPER, REAPER, SHADOW } = await import('../public/js/game/war/heroshipdata.js');
const { isMegaHull, isSuperweapon } = await import('../public/js/game/war/ai/megaships.js');
const { autoCombatant, resolveAutoBattle, specialCombatant } = await import('../public/js/game/galacticautoresolve.js');
const { reapRosters } = await import('../public/js/game/war/reaper.js');
const t = n => db.type(n),
  key = x => String(x || '').toUpperCase();

const war = await bootWar({ mod, seed: 7 });
for (let i = 0; i < 6000 && (!i || !war.game.ai.fleetsOf(war.game.ai.sides.get('SITH'), 'main').length); i++) await war.step();
const g = war.galaxy,
  ai = war.game.ai,
  ship = t(REAPER.type),
  player = f => g.players.find(p => key(p.faction) === key(f));

// ---- what it is ------------------------------------------------------------------------------
assert.equal(ship.num('Build_Cost_Credits'), 100000);
assert.deepEqual(
  ['Sith', 'CSA', 'CIS', 'Empire', 'CriminalUnderworld'].map(f =>
    productionCost(
      g,
      g.planets.findIndex(p => key(p.name) === key(REAPER.site)),
      f,
      ship
    )
  ),
  [50000, 50000, 100000, 100000, 100000],
  'cheaper for the Sith and the CSA (decision 421)'
);
assert.ok(isSuperweapon(ship) && !isMegaHull(ship) && !ship.categories().has('SUPER'));
const odds = specialCombatant({ original: ship });
assert.ok(!odds.super && !odds.killer);
const model = readFileSync(new URL('../public/war-art/WAR_DARK_REAPER.ALO', import.meta.url))
    .toString('latin1')
    .toUpperCase(),
  parts = ship.list('HardPoints').map(n => db.hardpoint(n));
assert.ok(parts.length > 50 && parts.every(Boolean), 'every part is there');
for (const h of parts)
  for (const k of ['Attachment_Bone', 'Collision_Mesh']) assert.ok(model.includes(key(h.str(k))), `${h.name}: ${h.str(k)} is on our model`);
assert.equal(parts.filter(h => h.str('Type') === DARK_REAPER.part).length, 1, 'one harvester');
assert.ok(
  parts.filter(h => h.str('Type') === 'HARD_POINT_ENGINE').every(h => !h.str('Model_To_Attach')),
  'not the Harrower’s engine glow'
);

// ---- a new ship follows its fleet to the world that holds (decision 357) -----------------------
{
  const side = ai.sides.get('SITH'),
    at = ai.index(side),
    fleet = ai
      .fleetsOf(side, 'main')
      .find(f => [...f.members].some(n => at.has(n) && !at.get(n).fleet.leg && at.get(n).fleet.planet === f.home)),
    reach = ownReach(g, side.faction, fleet.home),
    yard = g.planets.find(p => p.index !== fleet.home && key(p.owner) === 'SITH' && reach.has(p.index)),
    late = { type: t('Harrower_TOR'), carries: null, nid: 987654321, dead: false },
    was = fleet.task;
  assert.ok(yard, 'another world of theirs');
  const go = task => {
    g.fleets = g.fleets.filter(f => !f.units.includes(late));
    g.fleets.push({ owner: side.faction, units: [late], planet: yard.index, pos: null, path: [], dest: -1, leg: null, slot: 0 });
    fleet.members.add(late.nid);
    fleet.task = task;
    ai.think(side);
    return !!g.fleets.find(f => f.units.includes(late)).leg;
  };
  assert.equal(go({ kind: 'hold', target: fleet.home, since: ai.time }), true, 'it goes to the world they hold');
  g.fleets = g.fleets.filter(f => !f.units.includes(late));
  fleet.members.delete(late.nid);
  fleet.task = was;
}

// ---- who builds it, and where ------------------------------------------------------------------
function give(name, owner) {
  const p = g.planets.find(x => x.name === name);
  g.fleets = g.fleets.filter(f => f.planet !== p.index);
  p.orbitalStructures.length = 0;
  p.owner = p.stationOwner = owner;
  p.station = null;
  placeStartingForce(p, owner, stationTypes(owner).sort((a, b) => b.num('Base_Level', 0) - a.num('Base_Level', 0))[0], g.fleets);
  p.spaceLevel = 5;
  return p;
}
const era = n => {
  g.warEra = n;
  for (const p of g.players) setTechLevel(g, p.faction, 5);
};
for (const f of REAPER.sides) {
  const raxus = give(REAPER.site, f);
  era(1);
  assert.equal(aiProductionBlock(g, raxus.index, f, ship), 'Requires a higher tech level', f + ' in the first era');
  era(2);
  assert.equal(aiProductionBlock(g, raxus.index, f, ship), null, f + ' from the second');
}
const rebels = give(REAPER.site, 'RebelAlliance');
assert.ok(aiProductionBlock(g, rebels.index, 'RebelAlliance', ship), 'not the Rebels');
assert.ok(aiProductionBlock(g, give('Kaas_GC', 'Sith').index, 'Sith', ship), 'nor another world');

// ---- the AI: it wants Raxus, saves a share, and one superweapon at a time ------------------------
const sith = ai.sides.get('SITH'),
  empire = ai.sides.get('EMPIRE'),
  rebel = ai.sides.get('REBELALLIANCE'),
  site = rebels.index,
  lure = s => ai.goalBonus(s, site);
const [before, other] = [lure(sith), lure(rebel)];
era(1);
assert.ok(lure(sith) < before && lure(rebel) === other, 'Raxus is wanted from era 2 by those who could use it');
era(2);
give(REAPER.site, 'Sith');
const q = () => ({ unpaid: 0 }),
  reserve = s => ai.superweaponReserve(s, player(s.faction), q(), [], 0, ai.index(s));
// Malachor V as well: the Generator first, and no flapping between the two
give(SHADOW.site, 'Sith');
player('Sith').credits = 60000;
ai.goalEvents.length = 0;
for (let i = 0; i < 6; i++) {
  ai.time += 45;
  reserve(sith);
}
assert.equal(sith.saving.id, 'massShadow');
assert.ok(!sith.reaper.saved, 'nothing put by for the Reaper meanwhile');
assert.equal(ai.goalEvents.filter(e => e.event === 'superweapon-saving').length, 1, 'announced once');
give(SHADOW.site, 'Empire');
reserve(sith);
ai.time += 450;
const first = reserve(sith);
assert.ok(first > 0 && first < 60000, `a share of the income: ${first}`);
assert.equal(
  ai.superweaponReserve(rebel, player('RebelAlliance'), q(), [], 0) >= 0 && rebel.reaper,
  undefined,
  'the Rebels never save for it'
);
sith.reaper.saved = 50000; // half the others' price (decision 421)
player('Sith').credits = 300000;
reserve(sith);
const job = Object.values(g.planets[site].production)
  .flat()
  .find(j => j.type === ship);
assert.ok(job, 'ordered once it is paid for');
assert.equal(sith.fleets.get(job.warFleet)?.kind, 'main', 'for a main fleet');
assert.ok(empire);

// ---- built: its aura, and a save -----------------------------------------------------------------
for (const l of Object.values(g.planets[site].production)) l.length = 0;
const top = Math.max(...g.fleets.flatMap(f => f.units.map(u => u.nid || 0))) + 1,
  next = g.links[site][0].to;
g.fleets.push({ owner: 'Sith', units: [{ type: ship, nid: top }], planet: site, pos: null, path: [], dest: -1, leg: null, slot: 0 });
g.fleets = g.fleets.filter(f => f.planet !== next);
g.fleets.push({
  owner: 'Empire',
  units: [{ type: t('Star_Destroyer'), nid: top + 1 }],
  planet: next,
  pos: null,
  path: [],
  dest: -1,
  leg: null,
  slot: 0
});
for (let i = 0; i < 60; i++) ai.update(1);
const taken = ai.reap.left[top + 1];
assert.ok(taken > 0.03 && taken < 0.05, `an enemy one jump away: ${taken}`);
assert.ok(ai.goalEvents.some(e => e.event === 'superweapon-built' && e.weapon === REAPER.type));
const saved = structuredClone(ai.snapshot());
const put = structuredClone(ai.sides.get('SITH').reaper);
assert.ok(put);
ai.reap = undefined;
ai.restore(saved);
assert.deepEqual(ai.sides.get('SITH').reaper, put, 'what a side has put by too');
assert.equal(ai.reap.left[top + 1], taken, 'kept through a save');

// ---- autoresolve feels it ------------------------------------------------------------------------
const row = (n, owner, count) => Array.from({ length: count }, () => autoCombatant(t(n), owner)),
  left = drained => {
    const a = row('Star_Destroyer', 'Empire', 4),
      d = row('Harrower_TOR', 'Sith', 2);
    if (drained) for (const c of a) c.warDrain = 0.6;
    return resolveAutoBattle(a, d, ai.game?.ai?.plans?.autoContrast || new Map(), { random: () => 0.5 }).initial[0][0].power;
  };
assert.ok(Math.abs(left(true) / left(false) - 0.6) < 0.01, 'a drained fleet counts for less');
// a drained fleet that wins untouched keeps every ship
const winners = drain => {
  const a = row('Star_Destroyer', 'Empire', 10);
  if (drain) for (const c of a) c.warDrain = drain;
  return resolveAutoBattle(a, row('Gozanti_Squadron_E', 'Sith', 1), new Map(), { random: () => 0.5 }).sides[0].alive.size;
};
for (const drain of [0.95, 0.8, 0.6]) assert.equal(winners(drain), winners(0), `at ${drain}`);
assert.equal(winners(0), 10);
const rosters = [row('Star_Destroyer', 'Empire', 2), row(REAPER.type, 'Sith', 1)];
reapRosters(ai, rosters);
assert.ok(rosters[0].every(c => c.warDrain < 1) && rosters[1][0].warDrain > 1);
console.log('ok: the Dark Reaper is built at Raxus by its five factions from era 2, saved for one at a time, and its aura is kept');
process.exit(0);
