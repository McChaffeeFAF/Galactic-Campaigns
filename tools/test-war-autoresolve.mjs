// Galactic War fork (GPL-3.0-or-later): in the war's autoresolve a ship with fighters aboard strikes with its guns too
// (galacticautoresolve.js `wholeStrike`; decision 263), with Remake's own ships. Skipped without the game or Remake.
//
//   node tools/test-war-autoresolve.mjs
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
const { strategicPower } = await import('../public/js/game/galacticforces.js');
const { autoCombatant, resolveAutoBattle, subtractForces } = await import('../public/js/game/galacticautoresolve.js');
const { resolveMultiSide } = await import('../public/js/game/war/multiside.js');

const war = await bootWar({ mod, seed: 5 }),
  g = war.galaxy,
  { battles, ai } = war.game,
  contrast = ai.plans.autoContrast;
const row = (name, owner, count) => Array.from({ length: count }, () => autoCombatant(db.type(name), owner, { tech: 3 }));

// one ship with a squadron: the game's own rule counts the squadron only, the war's both
const [carrier] = row('Star_Destroyer', 'Empire', 1),
  hull = strategicPower(carrier.type),
  aboard = carrier.spawns.reduce((n, s) => n + strategicPower(s.type) * s.count, 0);
assert.ok(aboard > 0 && aboard < hull / 10, `${aboard} of ${hull}`);
const target = [{ category: null, power: 1e6 }],
  hit = options => 1e6 - subtractForces([carrier], target, new Map(), [], 1, options)[0].power;
assert.ok(hit({}) < hull / 10, 'as the game has it');
assert.ok(hit({ wholeStrike: true }) > hull * 0.99);
assert.ok(Math.abs(hit({ wholeStrike: true }) - hull - aboard) < hull * 0.01, 'and its craft on top');

// at the same cost, a ship with a hangar holds its own against one of its class and price without
const cost = n => db.type(n).num('Build_Cost_Credits', 0),
  budget = 400000,
  losses = options => {
    const a = row('Star_Destroyer', 'Empire', Math.round(budget / cost('Star_Destroyer'))),
      b = row('Invincible_CSA', 'CSA', Math.round(budget / cost('Invincible_CSA'))),
      r = resolveAutoBattle(a, b, contrast, { random: () => 0.5, ...options });
    return [1 - r.sides[0].alive.size / a.length, 1 - r.sides[1].alive.size / b.length];
  };
const before = losses({}),
  now = losses({ wholeStrike: true });
assert.ok(before[0] > before[1] * 2, 'the fault: ' + before);
assert.ok(Math.abs(now[0] - now[1]) < 0.35, 'even: ' + now);

// and it is what the galaxy's battles use, with two sides and with more
{
  const p = g.planets.find(q => !q.warPlaceholder && !q.destroyed && !q.station && q.name !== 'Corellia_GC');
  g.fleets = g.fleets.filter(f => f.leg || f.planet !== p.index);
  let nid = Math.max(...g.fleets.flatMap(f => f.units.map(u => u.nid || 0))) + 1;
  const park = (owner, type, n) => {
    const units = Array.from({ length: n }, () => ({ type: db.type(type), nid: nid++ }));
    g.fleets.push({ owner, units, planet: p.index, pos: null, path: [], dest: -1, leg: null, slot: 0 });
    return units;
  };
  // the larger fleet has hangars, the smaller none: by the game's rule the smaller won
  const large = park('Empire', 'Star_Destroyer', 30),
    small = park('CSA', 'Invincible_CSA', 18);
  battles.space(p.index, 'CSA', 'Empire');
  const alive = us => g.fleets.flatMap(f => f.units).filter(u => us.includes(u) && !u.dead).length;
  assert.ok(alive(large) > 0, 'the larger fleet wins');
  const there = [...new Set(g.fleets.filter(f => !f.leg && f.planet === p.index && f.units.some(u => !u.dead)).map(f => f.owner))];
  assert.deepEqual(there, ['Empire']);
  assert.ok(alive(small) < 18);
}
const multi = resolveMultiSide(
  [row('Star_Destroyer', 'Empire', 30), row('Invincible_CSA', 'CSA', 18), row('IPV_Corvette_CSA', 'Hapan', 1)],
  contrast,
  {
    defenderTeam: 0,
    galacticRandom: battles.galacticRandom
  }
);
assert.equal(multi.winner, 0, 'with three sides too');

console.log('ok: in the war a ship strikes with its guns and its craft in autoresolve');
process.exit(0);
