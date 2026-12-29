// Galactic War fork (GPL-3.0-or-later): ship variety in the Global AI's fleets (decision 125,
// war/ai/spending.js): roles within each class, the counter choice, the hull cap, the mega-ship
// limit and seeded picks. Made-up hulls and a made-up counter table; no game data.
import assert from 'node:assert/strict';
import { db } from '../public/js/gamedata.js';
import {
  shipClass,
  hullRole,
  hullOptions,
  rankHulls,
  counterScore,
  drawHulls,
  liking,
  DRAW,
  ROLE_TARGETS,
  HULL_CAP
} from '../public/js/game/war/ai/spending.js';

const BEHAVIOR = { starship: 'DUMMY_STARSHIP', squadron: 'DUMMY_SPACE_FIGHTER_SQUADRON' };
function T(name, { kind = 'starship', cats = [], power = 1000, pop = 10, cost = power, hangar = [] } = {}) {
  const lists = {
    Behavior: [BEHAVIOR[kind]],
    Affiliation: ['Empire'],
    Starting_Spawned_Units_Tech_0: hangar.flatMap(([n, c]) => [n, String(c)])
  };
  const nums = { AI_Combat_Power: power, Population_Value: pop, Build_Cost_Credits: cost };
  const t = {
    name,
    tag: 'UniqueUnit',
    list: k => lists[k] || [],
    num: (k, d = 0) => nums[k] ?? d,
    str: () => '',
    val: () => '',
    bool: () => false,
    sub: () => [],
    categories: () => new Set(cats),
    ownCategories: () => cats
  };
  db.types.set(name.toUpperCase(), t);
  return t;
}
const entry = t => ({ type: t, cls: shipClass(t), pop: t.num('Population_Value'), power: t.num('AI_Combat_Power') });

// a counter table shaped like the engine's: per target row, the attacker categories' weights
const row = kinds => ({ types: new Map(), kinds: new Map(Object.entries(kinds)) });
const vsSmall = { ANTIFIGHTER: 1.25, INTERCEPTOR: 1.25, FIGHTER: 1, BOMBER: 0.6, CORVETTE: 1.1, FRIGATE: 0.9, CAPITAL: 0.8 };
const vsShip = (anti, x) => ({ [anti]: 1.25, INTERCEPTOR: 0.25, FIGHTER: 0.9, BOMBER: 1.1, CORVETTE: 1.1, FRIGATE: x, CAPITAL: 1 });
const contrast = new Map([
  ['FIGHTER', row(vsSmall)],
  ['INTERCEPTOR', row(vsSmall)],
  ['BOMBER', row(vsSmall)],
  ['GUNSHIP', row(vsSmall)],
  ['CORVETTE', row(vsShip('ANTICORVETTE', 1.1))],
  ['FRIGATE', row(vsShip('ANTIFRIGATE', 1))],
  ['DESTROYER', row(vsShip('ANTIFRIGATE', 1))],
  ['CAPITAL', row(vsShip('ANTICAPITAL', 0.95))]
]);

// ---- classes and roles ----------------------------------------------------------------------
const interceptor = T('Test_Interceptor', { kind: 'squadron', cats: ['INTERCEPTOR'], power: 300, pop: 4 });
const bomber = T('Test_Bomber', { kind: 'squadron', cats: ['BOMBER', 'ANTIFRIGATE'], power: 400, pop: 4 });
const corvette = T('Test_Corvette', { kind: 'squadron', cats: ['CORVETTE'], power: 2000, pop: 8 });
const escortFrigate = T('Test_Picket', { cats: ['FRIGATE', 'ANTIFIGHTER'], power: 3000, pop: 10 });
const frigate = T('Test_Frigate', { cats: ['FRIGATE'], power: 3500, pop: 10 });
const lineCap = T('Test_Line_Capital', { cats: ['CAPITAL', 'ANTICAPITAL'], power: 12000, pop: 20 });
const carrier = T('Test_Carrier', { cats: ['CAPITAL'], power: 6000, pop: 20, hangar: [['Test_Interceptor', 12]] });

assert.equal(shipClass(interceptor), 'fighter');
assert.equal(shipClass(corvette), 'line', 'a corvette is a line ship, though the engine fields it as a squadron (decision 85)');
assert.equal(shipClass(escortFrigate), 'line');
assert.equal(shipClass(lineCap), 'capital');
assert.equal(hullRole(interceptor, 'fighter', contrast), 'interceptor');
assert.equal(hullRole(bomber, 'fighter', contrast), 'bomber');
assert.equal(hullRole(corvette, 'line', contrast), 'escort');
assert.equal(hullRole(escortFrigate, 'line', contrast), 'escort', 'an anti-fighter frigate screens');
assert.equal(hullRole(frigate, 'line', contrast), 'frigate');
assert.equal(hullRole(lineCap, 'capital', contrast), 'line');
assert.equal(hullRole(carrier, 'capital', contrast), 'carrier', 'a capital with a big hangar is a carrier');
// without a table, the categories decide
assert.equal(hullRole(bomber, 'fighter', null), 'bomber');
assert.equal(hullRole(corvette, 'line', null), 'escort');

// ---- filling a fleet: roles toward their targets, no hull over the cap ------------------------
/** Fills one class of a fleet to `target` population, taking the first hull rankHulls offers. */
function fill(options, cls, target, { mix = null, random = null, kind = 'main', taste = 0 } = {}) {
  const have = { classPop: 0, roles: {}, hulls: new Map() },
    picks = [];
  while (have.classPop < target) {
    const ranked = rankHulls(
      options.filter(s => s.pop <= target - have.classPop),
      { cls, contrast, mix, have, classTarget: target }
    );
    if (!ranked.list.length) break;
    const s = random ? drawHulls(ranked, { kind, taste, hulls: have.hulls, most: target, state: random })[0] : ranked.list[0];
    picks.push(s.type.name);
    const r = hullRole(s.type, cls, contrast);
    have.classPop += s.pop;
    have.roles[r] = (have.roles[r] || 0) + s.pop;
    have.hulls.set(s.type.name, (have.hulls.get(s.type.name) || 0) + s.pop);
  }
  return { have, picks };
}
const share = (have, role) => (have.roles[role] || 0) / have.classPop;
const lines = [
  lineCap,
  carrier,
  T('Test_Line_Capital_B', { cats: ['CAPITAL', 'ANTICAPITAL'], power: 11000, pop: 20 }),
  T('Test_Line_Capital_C', { cats: ['CAPITAL', 'ANTIFRIGATE'], power: 10000, pop: 20 }),
  T('Test_Carrier_B', { cats: ['CAPITAL'], power: 5500, pop: 20, hangar: [['Test_Interceptor', 10]] })
].map(entry);
{
  const { have } = fill(lines, 'capital', 400);
  const target = ROLE_TARGETS.capital.carrier;
  assert.ok(Math.abs(share(have, 'carrier') - target) <= 0.06, `carriers near ${target} of the capitals: ${share(have, 'carrier')}`);
  for (const [name, pop] of have.hulls) assert.ok(pop <= HULL_CAP * 400 + 1e-9, `${name} at ${pop} of 400 is within the cap`);
  assert.ok(have.hulls.size >= 3, 'three or more hulls, not one repeated');
}
{
  const line = [
    corvette,
    escortFrigate,
    frigate,
    T('Test_Frigate_B', { cats: ['FRIGATE'], power: 3300, pop: 10 }),
    T('Test_Destroyer', { cats: ['DESTROYER'], power: 3200, pop: 10 })
  ].map(entry);
  const { have } = fill(line, 'line', 200);
  assert.ok(Math.abs(share(have, 'escort') - ROLE_TARGETS.line.escort) <= 0.06, `escorts near target: ${share(have, 'escort')}`);
  for (const [name, pop] of have.hulls) assert.ok(pop <= HULL_CAP * 200 + 1e-9, `${name} within the cap`);
}
{
  // the cap gives way only when nothing else can be built: one hull, so it fills the class
  const { have } = fill([entry(frigate)], 'line', 100);
  assert.equal(have.hulls.get('Test_Frigate'), 100, 'the only option is taken past the cap');
  // a second hull of the same role is taken before the first goes over the cap
  const { picks } = fill([entry(frigate), entry(T('Test_Frigate_Weak', { cats: ['FRIGATE'], power: 2000, pop: 10 }))], 'line', 100);
  assert.deepEqual(picks.slice(0, 5), ['Test_Frigate', 'Test_Frigate', 'Test_Frigate', 'Test_Frigate', 'Test_Frigate_Weak']);
  // a hull at the cap waits while the other role has one, even past that role's target
  const full = {
    classPop: 70,
    roles: { frigate: 40, escort: 30 },
    hulls: new Map([
      ['Test_Frigate', 40],
      ['Test_Picket', 30]
    ])
  };
  const { list } = rankHulls([entry(frigate), entry(escortFrigate)], { cls: 'line', contrast, have: full, classTarget: 100 });
  assert.equal(list[0].type.name, 'Test_Picket', 'the other role, not a hull past the cap');
}
{
  // a freighter (all population, no power) is never filler while a warship of its role is open
  const freighter = entry(T('Test_Freighter', { cats: ['FRIGATE'], power: 200, pop: 24 }));
  const { picks } = fill([entry(frigate), freighter, entry(T('Test_Frigate_C', { cats: ['FRIGATE'], power: 3400, pop: 10 }))], 'line', 100);
  assert.ok(!picks.includes('Test_Freighter'), 'no freighters');
}

// ---- the counter choice ----------------------------------------------------------------------
{
  const antiCap = entry(T('Test_Cap_AntiCap', { cats: ['CAPITAL', 'ANTICAPITAL'], power: 10000, pop: 20 }));
  const antiFrig = entry(T('Test_Cap_AntiFrig', { cats: ['CAPITAL', 'ANTIFRIGATE'], power: 10000, pop: 20 }));
  const have = { classPop: 0, roles: {}, hulls: new Map() };
  const vsCapitals = new Map([['CAPITAL', 50000]]),
    vsFrigates = new Map([
      ['FRIGATE', 30000],
      ['FIGHTER', 2000]
    ]);
  assert.ok(counterScore(antiCap.type, contrast, vsCapitals) > counterScore(antiFrig.type, contrast, vsCapitals));
  const pick = mix => rankHulls([antiCap, antiFrig], { cls: 'capital', contrast, mix, have, classTarget: 200 }).list[0].type.name;
  assert.equal(pick(vsCapitals), 'Test_Cap_AntiCap', 'against capitals, the anti-capital hull');
  assert.equal(pick(vsFrigates), 'Test_Cap_AntiFrig', 'against frigates, the anti-frigate hull');
  assert.equal(pick(null), 'Test_Cap_AntiCap', 'no enemy known: catalogue order');
  // a counter can outweigh a little strength, but not a lot
  const strongerAntiCap = entry(T('Test_Cap_AntiCap_Strong', { cats: ['CAPITAL', 'ANTICAPITAL'], power: 11000, pop: 20 }));
  assert.equal(
    rankHulls([strongerAntiCap, antiFrig], { cls: 'capital', contrast, mix: vsFrigates, have, classTarget: 200 }).list[0].type.name,
    'Test_Cap_AntiFrig',
    '10% stronger loses to the counter'
  );
  const muchStronger = entry(T('Test_Cap_AntiCap_Huge', { cats: ['CAPITAL', 'ANTICAPITAL'], power: 20000, pop: 20 }));
  assert.equal(
    rankHulls([muchStronger, antiFrig], { cls: 'capital', contrast, mix: vsFrigates, have, classTarget: 200 }).list[0].type.name,
    'Test_Cap_AntiCap_Huge',
    'twice as strong wins anyway'
  );
  // bombers: the anti-frigate one against frigates
  const bombCap = entry(T('Test_Bomber_AntiCap', { kind: 'squadron', cats: ['BOMBER', 'ANTICAPITAL'], power: 400, pop: 4 }));
  assert.equal(
    rankHulls([bombCap, entry(bomber)], { cls: 'fighter', contrast, mix: vsFrigates, have, classTarget: 100 }).list[0].type.name,
    'Test_Bomber'
  );
}

// ---- the mega-ship limit and superweapons still hold -------------------------------------------
{
  const exec = entry(T('Executor_Star_Dreadnought', { cats: ['DREADNOUGHT'], power: 65000, pop: 100, cost: 50000 }));
  const assertor = entry(T('Assertor_Super_Star_Destroyer', { cats: ['DREADNOUGHT'], power: 35000, pop: 80, cost: 40000 }));
  const eclipse = entry(T('Eclipse_Star_Dreadnought', { cats: ['DREADNOUGHT'], power: 66000, pop: 100, cost: 60000 }));
  const list = [eclipse, exec, assertor, ...lines];
  const opts = mega =>
    hullOptions(list, { cls: 'capital', room: 1000, budget: 1e9, faction: 'Empire', mega }).options.map(s => s.type.name);
  assert.ok(!opts({ total: 0, primary: 0 }).includes('Eclipse_Star_Dreadnought'), 'no Eclipse as filler');
  assert.ok(!opts({ total: 1, primary: 0 }).includes('Assertor_Super_Star_Destroyer'), 'the flagship keeps its place');
  assert.ok(opts({ total: 1, primary: 0 }).includes('Executor_Star_Dreadnought'));
  assert.ok(!opts({ total: 2, primary: 1 }).some(n => /Executor|Assertor/.test(n)), 'never more than two');
  // a whole fleet filled the way refill does: options first, then the ranked pick, counting megas
  const mega = { total: 0, primary: 0 },
    have = { classPop: 0, roles: {}, hulls: new Map() };
  for (let i = 0; i < 40; i++) {
    const { options } = hullOptions(list, { cls: 'capital', room: 2000 - have.classPop, budget: 1e9, faction: 'Empire', mega });
    const s = rankHulls(options, { cls: 'capital', contrast, have, classTarget: 2000 }).list[0];
    if (!s) break;
    if (/Executor|Assertor/.test(s.type.name)) mega.total++, /Executor/.test(s.type.name) && mega.primary++;
    have.classPop += s.pop;
    have.hulls.set(s.type.name, (have.hulls.get(s.type.name) || 0) + s.pop);
    const r = hullRole(s.type, 'capital', contrast);
    have.roles[r] = (have.roles[r] || 0) + s.pop;
  }
  assert.ok(mega.total <= 2, `at most two mega ships: ${mega.total}`);
  assert.ok(!have.hulls.has('Eclipse_Star_Dreadnought'));
}

// ---- the same seed, the same picks -------------------------------------------------------------
{
  const run = seed => fill(lines, 'capital', 400, { random: { seed }, kind: 'sector' }).picks.join(',');
  assert.equal(run(12345), run(12345), 'the same seed picks the same hulls');
  const seeds = new Set([1, 2, 3, 4, 5, 6, 7, 8].map(run));
  assert.ok(seeds.size > 1, 'other seeds pick other hulls');
}

// ---- decision 467: drawn by chance, main fleets too ----------------------------------------------
{
  const cap = (n, power) => entry(T('Draw_' + n, { cats: ['CAPITAL', 'ANTICAPITAL'], power, pop: 20 }));
  const caps = [cap('Best', 10000), cap('Good', 9000), cap('Fair', 7500), cap('Poor', 2600)];
  const none = { classPop: 0, roles: {}, hulls: new Map() };
  const ranked = rankHulls(caps, { cls: 'capital', contrast, have: none, classTarget: 400 });
  assert.equal(ranked.first, 4);
  const tally = (kind, { hulls = new Map(), taste = 7 } = {}) => {
    const n = {},
      state = { seed: 5 };
    for (let i = 0; i < 4000; i++) {
      const order = drawHulls(ranked, { kind, taste, hulls, most: 400, state });
      assert.equal(new Set(order).size, 4, 'every hull stays in the order, once');
      n[order[0].type.name] = (n[order[0].type.name] || 0) + 1 / 4000;
    }
    return n;
  };
  // over many fleets the tastes even out: the better hull is the commoner one
  const all = {};
  for (let t = 0; t < 40; t++) for (const [k, v] of Object.entries(tally('main', { taste: t * 7919 }))) all[k] = (all[k] || 0) + v / 40;
  assert.ok(all.Draw_Best > all.Draw_Good && all.Draw_Good > all.Draw_Fair && all.Draw_Fair > 0.12, JSON.stringify(all));
  assert.ok(all.Draw_Best < 0.6, 'the best is not automatic');
  assert.ok(!all.Draw_Poor, 'a main fleet draws none far below the best');
  assert.ok(tally('sector').Draw_Poor > 0, 'a sector fleet takes an old one now and then');
  // what a fleet has plenty of comes up less
  assert.ok(tally('main', { hulls: new Map([['Draw_Best', 160]]) }).Draw_Best < 0.6 * tally('main').Draw_Best);
  // tastes: steady for a fleet, different between fleets, and within bounds
  assert.equal(liking(3, 'Draw_Best'), liking(3, 'Draw_Best'));
  assert.ok(new Set([1, 2, 3, 4].map(t => liking(t, 'Draw_Best').toFixed(3))).size === 4);
  assert.ok(DRAW.taste[0] > 0, 'no fleet refuses a hull altogether');
  const makeups = [1, 2, 3, 4].map(t => fill(caps, 'capital', 400, { random: { seed: t }, taste: t * 104729 }).have.hulls);
  assert.ok(new Set(makeups.map(m => JSON.stringify([...m].sort()))).size > 1, 'two main fleets with the same choice are not twins');
  for (const m of makeups) for (const pop of m.values()) assert.ok(pop <= HULL_CAP * 400 + 1e-9, 'within the cap');
}

console.log('PASS: war variety: roles toward targets, the counter pick, the 40% hull cap, mega limits, seeded draws and tastes');
