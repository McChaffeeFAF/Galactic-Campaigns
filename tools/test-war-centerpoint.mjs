// Galactic War fork (GPL-3.0-or-later): Centerpoint Station (war/centerpoint.js, war/ai/centerpoint.js; decision 262) with
// Remake's own data through a headless war: when it works, the lanes it closes, the fleet it seizes, the battles that wear on
// it, what the computer does with it, and a save. Skipped without the game or Remake.
//
//   node tools/test-war-centerpoint.mjs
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
const { findPath, orderMove, stepFleets } = await import('../public/js/game/fleets.js');
const { humanReach } = await import('../public/js/game/humanroute.js');
const { warMultiSpace } = await import('../public/js/game/war/multiside.js');
const {
  CENTERPOINT: C,
  centerpointBattle,
  centerpointCondition,
  centerpointRisk,
  centerpointState,
  centerpointStep,
  restoreCenterpoint,
  seal,
  seize
} = await import('../public/js/game/war/centerpoint.js');
const { createCenterpoint, SEIZE_LEAST } = await import('../public/js/game/war/ai/centerpoint.js');
const { WAR_SOUNDS } = await import('../public/js/game/war/warsounds.js');
const { stationHero, stationInSky, centerpointText } = await import('../public/js/game/war/centerpointmap.js');
const t = n => db.type(n),
  key = x => String(x || '').toUpperCase();

const war = await bootWar({ mod, seed: 7 });
for (let i = 0; i < 40; i++) await war.step();
const g = war.galaxy,
  game = war.game,
  ai = game.ai,
  named = n => g.planets.find(p => p.name === n),
  corellia = named(C.site);
assert.ok(corellia && !corellia.warPlaceholder);

let nid = Math.max(...g.fleets.flatMap(f => f.units.map(u => u.nid || 0))) + 1;
const park = (p, owner, type, n) => {
  const units = Array.from({ length: n }, () => ({ type: t(type), nid: nid++ }));
  const f = { owner, units, planet: p.index, pos: null, path: [], dest: -1, leg: null, slot: 0 };
  g.fleets.push(f);
  return f;
};
const clear = p => (g.fleets = g.fleets.filter(f => f.leg || f.planet !== p.index));

// ---- when it works -----------------------------------------------------------------------------------------------------
g.warEra = 2;
assert.equal(centerpointCondition(ai), 'dormant');
assert.equal(
  centerpointBattle(game, corellia.index, () => 0),
  false,
  'battles before era 3 do not count'
);
assert.equal(centerpointState(ai).battles, 0);
g.warEra = 3;
assert.equal(centerpointCondition(ai), 'active');

// ---- the lanes ---------------------------------------------------------------------------------------------------------
const loronar = named('Loronar_GC'),
  lanes = p => [...new Set(g.links[p.index].map(l => l.to))];
assert.ok(lanes(corellia).includes(loronar.index));
const far = g.planets.find(
  p => !p.warPlaceholder && p !== loronar && p !== corellia && lanes(loronar).includes(p.index) && !lanes(corellia).includes(p.index)
);
assert.ok(findPath(g, far.index, corellia.index), 'open');
const last = park(loronar, 'Empire', 'Star_Destroyer', 1),
  early = park(far, 'Empire', 'Star_Destroyer', 1),
  raid = park(far, 'Empire', 'Star_Destroyer', 1);
assert.ok(orderMove(g, last, corellia.index, null, null, { human: true, free: true }));
assert.ok(orderMove(g, early, corellia.index, null, null, { human: true, free: true, path: [loronar.index, corellia.index] }));
assert.ok(orderMove(g, raid, corellia.index, null, null, { human: true, free: true, path: [loronar.index, corellia.index] }));
raid.warRaid = { past: loronar.index, from: far.index };
seal(ai, corellia.index, 'Empire');
assert.equal(g.warSealed, corellia.index);
for (const p of [loronar, far]) {
  assert.equal(findPath(g, p.index, corellia.index), null, 'no way in');
  assert.equal(findPath(g, corellia.index, p.index), null, 'nor out');
}
const inside = park(corellia, 'Empire', 'Star_Destroyer', 1);
assert.ok(
  !orderMove(g, inside, loronar.index, null, null, { human: true, free: true, path: [loronar.index] }),
  'nor by a route of its own'
);
assert.ok(![...humanReach(g, inside)].some(p => p !== corellia.index), 'the map offers none');
const owned = loronar.owner;
loronar.owner = 'Empire';
stepFleets(g, 1e6);
assert.equal(last.planet, corellia.index, 'on its last lane: arrives');
assert.equal(early.planet, loronar.index, 'further off: stops a world short');
assert.equal(raid.planet, loronar.index, 'a raid stops at a friendly world too');
// a raid caught over an enemy's world goes back
const raid2 = park(far, 'Empire', 'Star_Destroyer', 1);
delete g.warSealed;
assert.ok(orderMove(g, raid2, corellia.index, null, null, { human: true, free: true, path: [loronar.index, corellia.index] }));
raid2.warRaid = { past: loronar.index, from: far.index };
g.warSealed = corellia.index;
g.fleets = g.fleets.filter(f => f === raid2 || f.leg || f.planet !== loronar.index);
loronar.owner = 'RebelAlliance';
park(loronar, 'RebelAlliance', 'MC80_Star_Cruiser_RA', 1);
stepFleets(g, 1e6);
assert.equal(raid2.planet, far.index, 'not left over an enemy’s world');
// from further out it goes all the way home, past every enemy world it flew by; and turns round before a world closed as it passes
{
  const [a, b, c, d] = (function chain() {
    for (const p of g.planets)
      for (const q of p.warPlaceholder ? [] : lanes(p))
        for (const r of lanes(g.planets[q]))
          for (const s of lanes(g.planets[r])) {
            const all = [p.index, q, r, s];
            if (new Set(all).size < 4 || all.some(i => g.planets[i].warPlaceholder || g.planets[i].destroyed)) continue;
            if (!lanes(p).includes(r) && !lanes(p).includes(s) && !lanes(g.planets[q]).includes(s)) return all;
          }
  })();
  const owners = [a, b, c, d].map(i => g.planets[i].owner),
    kept = g.fleets;
  for (const closedAt of [d, c]) {
    g.fleets = [];
    g.planets[a].owner = 'Empire';
    for (const i of [b, c, d]) {
      g.planets[i].owner = 'RebelAlliance';
      park(g.planets[i], 'RebelAlliance', 'MC80_Star_Cruiser_RA', 1);
    }
    const f = park(g.planets[a], 'Empire', 'Star_Destroyer', 1);
    assert.ok(orderMove(g, f, d, null, null, { human: true, free: true, path: [b, c, d] }));
    f.warRaid = { past: [b, c], from: a };
    while (f.leg.b !== c) stepFleets(g, 1);
    g.warSealed = closedAt;
    stepFleets(g, 1e6);
    assert.equal(f.planet, a, closedAt === d ? 'home past both' : 'not left over the closed world');
    delete g.warSealed;
  }
  g.fleets = kept;
  [a, b, c, d].forEach((i, n) => (g.planets[i].owner = owners[n]));
}
g.warSealed = corellia.index;
loronar.owner = owned;

// ---- a save keeps it closed, and it opens in time ----------------------------------------------------------------------
centerpointState(ai).battles = 2;
const snap = JSON.parse(JSON.stringify(ai.snapshot()));
delete g.warSealed;
ai.restore(snap);
assert.equal(g.warSealed, corellia.index);
assert.equal(ai.centerpoint.battles, 2);
ai.time = ai.centerpoint.seal.until;
centerpointStep(ai);
assert.equal(g.warSealed, undefined);
assert.ok(findPath(g, loronar.index, corellia.index));
assert.ok(ai.centerpoint.next > ai.time, 'one recharge for both');
ai.centerpoint = undefined;

// ---- seizing -----------------------------------------------------------------------------------------------------------
clear(corellia);
clear(far);
const prey = park(far, 'RebelAlliance', 'MC80_Star_Cruiser_RA', 3),
  gone = prey.units[0],
  aim = { p: far.index, owner: 'RebelAlliance', nids: prey.units.map(u => u.nid) };
prey.units = prey.units.slice(1); // one left in time
const late = park(far, 'RebelAlliance', 'MC80_Star_Cruiser_RA', 1); // one came after
game.battles.dirty.clear();
assert.equal(seize(ai, aim), 2);
const pulled = g.fleets.find(f => f.planet === corellia.index && key(f.owner) === 'REBELALLIANCE');
assert.equal(pulled.units.length, 2);
assert.ok(!pulled.units.includes(gone));
assert.equal(late.planet, far.index);
assert.ok(game.battles.dirty.has(corellia.index), 'the battle there starts by itself');
assert.equal(seize(ai, aim), 0, 'nothing left there');

// two fleets stay two, in their own slots
clear(far);
{
  const one = park(far, 'RebelAlliance', 'MC80_Star_Cruiser_RA', 2),
    two = park(far, 'RebelAlliance', 'MC80_Star_Cruiser_RA', 1);
  two.slot = 1;
  assert.equal(seize(ai, { p: far.index, owner: 'RebelAlliance', nids: [...one.units, ...two.units].map(u => u.nid) }), 3);
  assert.ok(one.planet === corellia.index && two.planet === corellia.index && one.units.length === 2 && two.slot === 1);
}
park(far, 'RebelAlliance', 'MC80_Star_Cruiser_RA', 1);

// ---- the battles that wear on it ----------------------------------------------------------------------------------------
const no = () => 0.999;
assert.equal(+centerpointRisk(ai).toFixed(2), 0.05);
clear(corellia);
corellia.owner = 'Empire';
park(corellia, 'Empire', 'Star_Destroyer', 4);
park(corellia, 'RebelAlliance', 'MC80_Star_Cruiser_RA', 1);
const roll = ai.roll;
ai.roll = no;
game.warZones.resolveNow(corellia.index, 'RebelAlliance', 'Empire');
assert.equal(ai.centerpoint.battles, 1, 'one battle, one roll');
clear(corellia);
park(corellia, 'Empire', 'Star_Destroyer', 4);
park(corellia, 'RebelAlliance', 'MC80_Star_Cruiser_RA', 1);
park(corellia, 'Hapan', 'Star_Destroyer', 1);
assert.ok(warMultiSpace(game.battles, corellia.index, 'RebelAlliance', 'Empire'), 'three sides');
assert.equal(ai.centerpoint.battles, 2, 'and so with three sides');
game.battles.space(far.index, 'RebelAlliance', 'Empire');
assert.equal(ai.centerpoint.battles, 2, 'elsewhere it is nothing to it');
assert.equal(+centerpointRisk(ai).toFixed(2), 0.25);
// as designed: 78% by the fifth
let whole = 1;
for (let n = 0; n < 5; n++) whole *= 1 - Math.min(1, C.first + C.step * n);
assert.equal(Math.round((1 - whole) * 100), 78);

// ---- the computer --------------------------------------------------------------------------------------------------------
ai.centerpoint = undefined;
clear(corellia);
const side = ai.sides.get('EMPIRE'),
  behave = createCenterpoint(ai),
  said = [];
game.warCenterpoint = (what, planet, detail) => said.push([what, planet.name, detail]);
for (const f of g.fleets) if (key(f.owner) === 'REBELALLIANCE' && f !== late) f.units = [];
g.fleets = g.fleets.filter(f => f.units.length);
const others = g.fleets.filter(f => key(f.owner) !== 'EMPIRE' && f !== late);
g.fleets = g.fleets.filter(f => !others.includes(f));
const bait = park(far, 'RebelAlliance', 'MC80_Star_Cruiser_RA', 12);
const pop = bait.units.length * t('MC80_Star_Cruiser_RA').num('Population_Value', 0);
assert.ok(pop >= SEIZE_LEAST, String(pop));
const think = () => ((g.time += 1), behave({ side }));
think();
assert.equal(said[0][0], 'active');
assert.ok(!ai.centerpoint.aim, 'with nothing at Corellia to beat it, it is left alone');
park(corellia, 'Empire', 'Executor_Star_Dreadnought', 3);
park(corellia, 'Empire', 'Star_Destroyer', 30);
think();
assert.equal(ai.centerpoint.aim?.p, far.index);
assert.equal(said.at(-1)[0], 'aim');
think();
assert.ok(ai.centerpoint.aim, 'not before the warning is over');
const kept = JSON.parse(JSON.stringify(ai.snapshot()));
assert.equal(kept.centerpoint.aim.p, far.index, 'an aim is saved');
ai.time += C.warning;
// what is there is weighed again when it fires
{
  const aimed = structuredClone(ai.centerpoint.aim),
    fire = () => ((ai.centerpoint.aim = structuredClone(aimed)), think(), said.at(-1)[0]),
    guard = g.fleets.filter(f => f.planet === corellia.index && !f.leg);
  g.fleets = g.fleets.filter(f => !guard.includes(f));
  assert.equal(fire(), 'missed', 'Corellia was left empty');
  g.fleets.push(...guard);
  const star = park(far, 'RebelAlliance', 'Death_Star', 1);
  delete star.units[0].nid;
  assert.equal(fire(), 'missed', 'a superweapon has joined');
  g.fleets = g.fleets.filter(f => f !== star);
  ai.centerpoint.aim = aimed;
}
think();
assert.equal(said.at(-1)[0], 'seized');
assert.ok(ai.centerpoint.next >= ai.time + C.every - 1);
// a likely break keeps them from another battle there
clear(corellia);
park(corellia, 'Empire', 'Star_Destroyer', 30);
const again = park(far, 'RebelAlliance', 'MC80_Star_Cruiser_RA', 8);
ai.centerpoint.next = 0;
ai.centerpoint.battles = 6;
think();
assert.ok(!ai.centerpoint.aim, 'too risky');
// a world in danger is closed instead
clear(loronar);
loronar.owner = 'Empire';
park(loronar, 'Empire', 'Star_Destroyer', 1);
const past = g.planets.find(p => !p.warPlaceholder && p !== loronar && lanes(far).includes(p.index) && !lanes(loronar).includes(p.index));
clear(far);
const horde = park(past, 'RebelAlliance', 'MC80_Star_Cruiser_RA', 12);
assert.ok(orderMove(g, horde, loronar.index, null, null, { human: true, free: true, path: [far.index, loronar.index] }));
think();
assert.equal(said.at(-1)[0], 'sealed');
assert.equal(g.warSealed, loronar.index);

// ---- damaged --------------------------------------------------------------------------------------------------
ai.roll = () => 0;
assert.equal(centerpointBattle(game, corellia.index), true);
assert.equal(centerpointCondition(ai), 'damaged');
assert.equal(g.warSealed, undefined, 'its lanes open');
assert.equal(said.at(-1)[0], 'broken');
assert.equal(centerpointBattle(game, corellia.index), false, 'once');
ai.centerpoint.next = 0;
const count = said.length;
think();
assert.equal(said.length, count, 'and it is used no more');
assert.equal(JSON.parse(JSON.stringify(ai.snapshot())).centerpoint.free, ai.centerpoint.free, 'saved for what comes of it');
ai.roll = roll;

// ---- what is said, and the sky ------------------------------------------------------------------------------------------
const commander = { fleet: () => ({ planet: far.index, leg: null, owner: 'RebelAlliance' }) };
const words = (what, d) => centerpointText({ commander }, what, far, d).text;
assert.match(words('aim', { by: 'Empire', owner: 'RebelAlliance', seconds: 60 }), /your fleet/);
assert.doesNotMatch(words('aim', { by: 'Empire', owner: 'Hapan', seconds: 60 }), /your fleet/);
for (const what of ['active', 'seized', 'missed', 'foiled', 'sealed', 'open', 'shaken', 'broken'])
  assert.doesNotMatch(words(what, { by: 'Empire', owner: 'Hapan', seconds: 180, ships: 2, risk: 0.1 }), /undefined|NaN/);
for (const what of ['active', 'aim', 'seized', 'sealed', 'broken']) assert.ok(centerpointText({}, what, far, {}).sound in WAR_SOUNDS, what);
assert.ok(stationInSky({ warBattle: true, campaign: { planetType: 'Corellia_GC' } }));
assert.equal(stationInSky({ warBattle: true, campaign: { planetType: 'Kuat_GC' } }), null);
assert.equal(stationInSky({ campaign: { planetType: 'Corellia_GC' } }), null, 'not outside the war');
{
  // everywhere it is drawn from, all of it is nearer than the camera's reach (90,000), and it is far from the Death Stars' place
  const { pos, type } = stationInSky({ warBattle: true, campaign: { planetType: 'Corellia_GC' } }),
    half = 2450 * type.num('Scale_Factor', 1); // it stands nearly upright: half its length goes up and down
  for (const x of [-16000, 16000])
    for (const y of [-16000, 16000])
      assert.ok(Math.hypot(Math.hypot(pos[0] - x, pos[1] - y) + half * 0.35, Math.abs(pos[2]) + half) < 90000);
  assert.ok(Math.hypot(pos[0] + 59500, pos[1] - 62400) > 60000);
}

// ---- its place among the heroes ------------------------------------------------------------------------------------------
{
  const seen = me => stationHero({ ai, galaxy: g, me }),
    free = ai.centerpoint.free;
  corellia.owner = 'Empire';
  assert.equal(seen('RebelAlliance'), null, 'only for the side that holds it');
  assert.equal(seen('Empire').e.planet, corellia.index);
  assert.match(seen('Empire').description, /^Damaged/);
  ai.centerpoint.dark = false;
  ai.centerpoint.next = ai.time + 90;
  assert.match(seen('Empire').description, /^Ready in 2 minutes/);
  ai.centerpoint.next = 0;
  assert.match(seen('Empire').description, /^Ready\. The next battle here has a \d+% chance/);
  ai.centerpoint.dark = true;
  assert.equal(ai.centerpoint.free, free);
}

// ---- repaired by whoever holds Corellia (decision 267) ---------------------------------------------------------------------
{
  const s = ai.centerpoint,
    { parts, cost, every } = C.repair,
    purse = f => g.players.find(p => p.faction === f),
    first = s.free,
    pass = n => {
      for (let i = 0; i < n; i++) {
        ai.time += every;
        centerpointStep(ai);
      }
    };
  corellia.owner = 'Pirates';
  pass(2);
  assert.ok(!s.repair, 'a garrison repairs nothing');
  corellia.owner = 'Empire';
  purse('Empire').credits = cost * 2.5;
  pass(5);
  assert.equal(s.repair.paid, 2, 'the work waits for money');
  assert.equal(purse('Empire').credits, cost / 2);
  assert.match(stationHero({ ai, galaxy: g, me: 'Empire' }).description, /2 of 10 parts paid/);
  corellia.owner = 'RebelAlliance';
  purse('RebelAlliance').credits = 0;
  pass(1);
  assert.equal(s.repair, null, 'and is lost with the world');
  purse('RebelAlliance').credits = cost * (parts + 1);
  pass(parts);
  assert.equal(centerpointCondition(ai), 'damaged', 'the last part takes its time too');
  pass(1);
  assert.equal(centerpointCondition(ai), 'active');
  assert.equal(purse('RebelAlliance').credits, cost, 'each part paid once');
  assert.equal(said.at(-1)[0], 'repaired');
  assert.equal(centerpointRisk(ai), C.first);
  assert.equal(s.free, first, 'when it was first damaged is kept');
  ai.time += 5;
  ai.roll = () => 0;
  assert.equal(centerpointBattle(game, corellia.index), true, 'and it can be damaged again');
  ai.roll = roll;
  assert.equal(s.free, first);
  const old = { battles: 4, next: 0, free: 10 };
  restoreCenterpoint(ai, old);
  assert.equal(centerpointCondition(ai), 'damaged', 'a save from before repairs');
}

console.log('ok: Centerpoint closes lanes, seizes fleets, wears with every battle over Corellia and is kept in a save');
process.exit(0);
