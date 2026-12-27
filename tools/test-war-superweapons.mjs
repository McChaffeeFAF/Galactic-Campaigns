// Galactic War fork (GPL-3.0-or-later): the Empire's superweapons (public/js/game/war/ai/superweapons.js),
// with stand-in types and engine calls. The real-mod scenario is tools/test-war-superweapons-mod.mjs.
import assert from 'node:assert/strict';
import {
  createSuperweapons,
  gate,
  pickTarget,
  targetWorth,
  SUPERWEAPONS,
  SUPERWEAPON_ESCORT,
  STAR_ESCORT,
  GUN_SHOT,
  GUN_EVERY,
  GUN_WARNING
} from '../public/js/game/war/ai/superweapons.js';
import { gunAim, gunLands, GUN_FLIGHT, GUN_WORLD_EVERY } from '../public/js/game/war/ai/galaxygun.js';
import { nextRandom, ownReach } from '../public/js/game/war/ai/spending.js';
import { aiRoute, STATUS } from '../public/js/game/airoute.js';
import { findPath } from '../public/js/game/fleets.js';
import { applyMawStarBase } from '../public/js/game/war/mawbase.js';

// ---- stand-in types -------------------------------------------------------------------------
const T = (name, v = {}) => ({
  name,
  v,
  num: (k, d = 0) => (k in v ? v[k] : d),
  raw: k => (k in v ? [String(v[k])] : undefined),
  list: k => (k === 'Affiliation' ? ['Empire'] : []),
  str: k => String(v[k] ?? ''),
  bool: k => v[k] === true,
  categories: () => new Set(name.startsWith('Death_Star') ? ['SUPER'] : [])
});
const TYPES = {
  Death_Star: T('Death_Star', { Tech_Level: 4, Build_Cost_Credits: 500000, Population_Value: 0, Required_Star_Base_Level: 3 }),
  Death_Star_II: T('Death_Star_II', { Tech_Level: 5, Build_Cost_Credits: 750000, Population_Value: 250, Required_Star_Base_Level: 3 }),
  Galaxy_Gun_E: T('Galaxy_Gun_E', {
    Tech_Level: 99,
    Build_Cost_Credits: 1000000,
    Population_Value: 60,
    Required_Star_Base_Level: 3,
    Required_Special_Structures: 'GC_Shipyard2_E | IW_Shipyard2_E'
  }),
  GG_Bullet_E: T('GG_Bullet_E', { Tech_Level: 99, Build_Cost_Credits: 25000 }),
  GC_Shipyard1_E: T('GC_Shipyard1_E', { Build_Cost_Credits: 2000, Required_Star_Base_Level: 1 }),
  GC_Shipyard2_E: T('GC_Shipyard2_E', {
    Build_Cost_Credits: 5000,
    Required_Star_Base_Level: 2,
    Required_Special_Structures: 'GC_Shipyard1_E'
  }),
  Star_Base_1: T('Star_Base_1', { Base_Level: 1, Build_Cost_Credits: 1000 }),
  Star_Base_2: T('Star_Base_2', { Base_Level: 2, Build_Cost_Credits: 2000 }),
  Star_Base_3: T('Star_Base_3', { Base_Level: 3, Build_Cost_Credits: 4000 }),
  Black_Squadron: T('Black_Squadron', { Population_Value: 5 }),
  War_Tarkin_Star_Destroyer_II: T('War_Tarkin_Star_Destroyer_II', { Population_Value: 20 }),
  Escort: T('Escort', { Population_Value: 20 })
};
const STATIONS = [TYPES.Star_Base_1, TYPES.Star_Base_2, TYPES.Star_Base_3];

// ---- a stand-in galaxy: Kuat - Maw - Byss - Endor, Byss - Rebel1 - Rebel2, Maw - Under ------
const NAMES = ['Kuat_GC', 'The_Maw_GC', 'Byss_GC', 'Endor_GC', 'Rebel1_GC', 'Rebel2_GC', 'Under_GC', 'Field_GC', 'Past_GC'];
const LANES = [
  [0, 1],
  [1, 2],
  [2, 3],
  [2, 4],
  [4, 5],
  [1, 6],
  [3, 7],
  [7, 8]
];
function galaxy() {
  const planets = NAMES.map((name, index) => ({
    index,
    name,
    owner: 'Independents',
    pos: [index * 10, 0, 0],
    orbitalStructures: [],
    production: {},
    statCreditValue: 100
  }));
  const links = planets.map(() => []);
  for (const [a, b] of LANES) links[a].push({ to: b, cost: 1 }), links[b].push({ to: a, cost: 1 });
  for (const i of [0, 1, 2]) Object.assign(planets[i], { owner: 'Empire', spaceLevel: 2, station: TYPES.Star_Base_2 });
  Object.assign(planets[4], { owner: 'RebelAlliance', statCreditValue: 1500 });
  Object.assign(planets[5], { owner: 'RebelAlliance', statCreditValue: 3000 });
  Object.assign(planets[6], { owner: 'CriminalUnderworld', statCreditValue: 5000 });
  return { planets, links, fleets: [], routes: [], players: [], time: 0 };
}

function setup({ tech = 4, credits = 100000, built = {} } = {}) {
  const g = galaxy();
  const player = { faction: 'Empire', tech, credits, home: 0, builtCounts: { ...built } };
  g.players.push(player);
  const calls = { queued: [], dark: 0, moves: [], landed: [], fired: [] };
  const engine = {
    type: n => TYPES[n],
    typeBlocked: (g2, f, t) => t.num('Tech_Level', 0) > player.tech || (t.name in built && t.name.startsWith('Death_Star') && false),
    productionBlock: (g2, i, f, t) => {
      const p = g.planets[i];
      if (t.num('Tech_Level', 0) > player.tech) return 'Requires a higher tech level';
      if ((p.spaceLevel || 0) < t.num('Required_Star_Base_Level', 0)) return 'Requires a starbase';
      const need = t.raw('Required_Special_Structures')?.[0];
      if (need && !need.split('|').some(n => p.orbitalStructures.some(u => u.type.name === n.trim())))
        return 'Requires a special structure';
      if (t.num('Base_Level', 0) && t.num('Base_Level', 0) !== (p.spaceLevel || 0) + 1) return 'Wrong level';
      return null;
    },
    queue: (g2, i, f, t) => {
      const job = { type: t, owner: f, cost: t.num('Build_Cost_Credits', 0), ai: true };
      (g.planets[i].production.space ||= []).push(job);
      calls.queued.push([g.planets[i].name, t.name]);
      return job;
    },
    stations: () => STATIONS,
    isStation: t => t.num('Base_Level', 0) > 0,
    slotFor: (game, r, p) =>
      p.destroyed || p.owner === 'Empire' || g.fleets.some(f => f.planet === p.index && f.owner !== 'Empire') ? null : { code: 6 },
    activate: (game, r, p) => {
      calls.fired.push(p.name);
      p.destroyed = true;
      if ((r.carries || r.type) === TYPES.GG_Bullet_E) r.dead = true;
      return true;
    },
    gunLands: (game, g2, shot, random, { held }) => {
      calls.landed.push([shot.kind, shot.p, held].join(' '));
      if (shot.kind === 'world' && !held) g.planets[shot.p].destroyed = true;
      return { hit: !held, lost: 1, die: 0 };
    },
    darkTypes: () => {
      calls.dark++;
      TYPES.Galaxy_Gun_E.v.Tech_Level = 5;
      TYPES.GG_Bullet_E.v.Tech_Level = 5;
    }
  };
  const side = { faction: 'Empire', fleets: new Map() };
  let nextId = 1;
  const power = { fleet: 100, defence: () => 10, attackers: () => 0, station: () => 0 };
  const ai = {
    g,
    game: {},
    time: 0,
    goalEvents: [],
    player: () => player,
    index: () => new Map(),
    newFleet(s, kind, home, extra = {}) {
      const f = { id: nextId++, kind, home, members: new Set(), ...extra };
      s.fleets.set(f.id, f);
      return f;
    },
    fleetsOf: (s, kind) => [...s.fleets.values()].filter(f => f.kind === kind),
    moveFleet(s, fleet, to, at = null) {
      calls.moves.push([fleet.kind, g.planets[to].name]);
      for (const f of g.fleets) if (f.units.some(u => fleet.members.has(u.nid) && (!at || at.has(u.nid)))) (f.planet = to), (f.leg = null);
      return 1;
    },
    fightTools: {
      fleetPower: () => power.fleet,
      defence: p => power.defence(p),
      attackers: p => power.attackers(p),
      stationPower: p => power.station(p)
    }
  };
  const run = createSuperweapons(ai, { engine });
  const q = () => ({ unpaid: 0 });
  const reserve = (qq = q(), at = new Map(), researchReserve = 0) => ai.superweaponReserve(side, player, qq, [], researchReserve, at);
  return { g, player, side, ai, run, calls, reserve, power, q };
}
/** Puts records in an engine fleet at planet p and returns the AI's index of them. */
function park(s, p, types, owner = 'Empire') {
  const units = types.map((t, i) => ({ type: t, nid: 100 + s.g.fleets.length * 20 + i, stealth: false }));
  s.g.fleets.push({ owner, units, planet: p, leg: null, path: [], dest: -1 });
  return units;
}
const atOf = s => {
  const at = new Map();
  for (const f of s.g.fleets) if (f.owner === 'Empire') for (const u of f.units) if (!u.dead) at.set(u.nid, { record: u, fleet: f });
  return at;
};

// ---- the gates (pure) -------------------------------------------------------------------------
{
  const [DS, DS2, GUN] = SUPERWEAPONS;
  const base = { faction: 'Empire', darkEmpire: false, tech: 4, typeTech: 4, typeBlocked: false, status: {}, site: {} };
  assert.equal(gate(DS, base), 'available');
  assert.equal(gate(DS, { ...base, faction: 'RebelAlliance' }), 'side', 'the Empire only');
  assert.equal(gate(DS, { ...base, tech: 3 }), 'tech', 'not before tech 4');
  assert.equal(gate(DS, { ...base, site: null }), 'site', 'not without the Maw');
  assert.equal(gate(DS, { ...base, status: { deathStar: { queued: true } } }), 'queued');
  assert.equal(gate(DS, { ...base, status: { deathStar: { alive: true, built: true } } }), 'built');
  assert.equal(gate(DS, { ...base, darkEmpire: true }), 'phase', 'no Death Star in the Dark Empire phase');
  const ds2 = { ...base, tech: 5, typeTech: 5 };
  assert.equal(gate(DS2, ds2), 'order', 'no Death Star II before the first is built');
  assert.equal(gate(DS2, { ...ds2, status: { deathStar: { built: true, alive: true } } }), 'order', 'nor while it lives');
  assert.equal(gate(DS2, { ...ds2, status: { deathStar: { built: true } } }), 'available', 'once it is destroyed');
  assert.equal(gate(DS2, { ...ds2, tech: 4, status: { deathStar: { built: true } } }), 'tech', 'and at tech 5');
  assert.equal(gate(GUN, { ...ds2, typeTech: 5 }), 'phase', 'the Galaxy Gun waits for the Dark Empire');
  assert.equal(gate(GUN, { ...ds2, typeTech: 5, darkEmpire: true }), 'available');
}

// ---- saving and the reserve, the site and its gate ------------------------------------------
{
  const s = setup({ tech: 3 });
  assert.equal(s.reserve(), 0, 'nothing to save for at tech 3');
  assert.equal(s.ai.superweaponSite(s.side), -1, 'no site to guard');
  assert.equal(s.ai.darkEmpire(s.side), false, 'the Dark Empire hook is off');
  s.player.tech = 4;
  const q1 = s.q();
  assert.equal(s.reserve(q1), 500000, 'at tech 4 the Death Star is saved for in full');
  assert.deepEqual(s.calls.queued, [['The_Maw_GC', 'Star_Base_3']], 'the Maw gets the level-3 star base first, ahead of the saving');
  assert.equal(q1.unpaid, 4000, "the station's cost is counted as committed");
  assert.equal(s.side.saving.id, 'deathStar');
  assert.equal(s.ai.superweaponSite(s.side), 1, 'the Maw is guarded while it is saved for (decision 215)');
  assert.ok(s.ai.goalEvents.some(e => e.event === 'superweapon-saving' && e.site === 'The_Maw_GC'));
  assert.equal(s.reserve(), 500000, 'the station is not queued twice');
  assert.equal(s.calls.queued.length, 1);
  // the station is up; still short of money: keep saving, build nothing
  s.g.planets[1].production = {};
  s.g.planets[1].spaceLevel = 3;
  assert.equal(s.reserve(), 500000);
  assert.equal(s.calls.queued.length, 1, 'not queued before the whole cost is in hand');
  // research's reserve comes first
  s.player.credits = 550000;
  assert.equal(s.reserve(s.q(), new Map(), 100000), 500000, "research's reserve leaves too little");
  // enough: queued at the Maw (not at Kuat, which has a level-3 base as well)
  s.g.planets[0].spaceLevel = 3;
  const q2 = s.q();
  assert.equal(s.reserve(q2), 0, 'nothing more is held back once it is queued');
  assert.deepEqual(s.calls.queued.at(-1), ['The_Maw_GC', 'Death_Star']);
  const job = s.g.planets[1].production.space.at(-1);
  const fleet = s.ai.fleetsOf(s.side, 'superweapon')[0];
  assert.ok(fleet && job.warFleet === fleet.id, 'the Death Star is built for a superweapon fleet of its own');
  assert.equal(fleet.home, 1);
  assert.equal(fleet.cap, STAR_ESCORT, 'an escort beside the Death Star (population 0)');
  assert.equal(q2.unpaid, 500000);
  assert.equal(s.reserve(), 0, 'queued: not saved for again');
  assert.equal(s.ai.superweaponSite(s.side), 1, 'and while it is built');
  s.g.planets[1].owner = 'RebelAlliance';
  assert.equal(s.ai.superweaponSite(s.side), -1, 'not once it is lost');
}
{
  const s = setup({ tech: 4, credits: 5e6 });
  s.g.planets[1].owner = 'RebelAlliance';
  s.g.planets[2].owner = 'RebelAlliance';
  assert.equal(s.reserve(), 0, 'no Maw and no Byss, no Death Star: and no saving that would starve the fleets');
  assert.equal(s.calls.queued.length, 0);
}
{
  // decision 216: Byss is the backup for the first Death Star
  const s = setup({ tech: 4 });
  s.g.planets[1].spaceLevel = 3;
  assert.equal(s.reserve(), 500000);
  assert.equal(s.side.saving.site, 'The_Maw_GC', 'the Maw comes first');
  s.g.planets[1].owner = 'RebelAlliance';
  s.g.planets[2].spaceLevel = 3;
  assert.equal(s.reserve(), 500000, 'the Maw falls: the saving goes on');
  assert.equal(s.side.saving.site, 'Byss_GC');
  assert.equal(s.ai.superweaponSite(s.side), 2, 'and Byss is guarded instead');
  s.g.planets[1].owner = 'Empire';
  assert.equal(s.reserve(), 500000);
  assert.equal(s.side.saving.site, 'Byss_GC', 'the Maw retaken: it stays with Byss');
  s.player.credits = 550000;
  assert.equal(s.reserve(), 0);
  assert.deepEqual(s.calls.queued.at(-1), ['Byss_GC', 'Death_Star']);
}
{
  // the Death Star II: only once the first is destroyed; at Byss, or Endor without Byss
  const s = setup({ tech: 5, credits: 10000, built: { Death_Star: 1 } });
  const ds = park(s, 1, [TYPES.Death_Star]);
  assert.equal(s.reserve(s.q(), atOf(s)), 0, 'the first Death Star still lives: nothing to save for');
  ds[0].dead = true;
  assert.equal(s.reserve(s.q(), atOf(s)), 750000, 'it is destroyed: save for the Death Star II');
  assert.equal(s.side.saving.site, 'Byss_GC');
  assert.deepEqual(s.calls.queued, [['Byss_GC', 'Star_Base_3']]);
  s.g.planets[2].owner = 'RebelAlliance';
  s.g.planets[3].owner = 'Empire';
  s.g.planets[3].spaceLevel = 3;
  s.player.credits = 2e6;
  assert.equal(s.reserve(s.q(), atOf(s)), 0);
  assert.deepEqual(s.calls.queued.at(-1), ['Endor_GC', 'Death_Star_II'], 'Byss lost: built at Endor');
  assert.equal(s.ai.fleetsOf(s.side, 'superweapon')[0].cap, SUPERWEAPON_ESCORT + 250);
}
{
  // the Dark Empire hook: off by default; forced on, the Galaxy Gun at Byss, with its heavy shipyard
  const s = setup({ tech: 5, credits: 50000, built: { Death_Star: 1, Death_Star_II: 1 } });
  s.g.planets[2].spaceLevel = 3;
  assert.equal(s.reserve(), 0, 'without the Dark Empire there is nothing after the Death Star II');
  assert.equal(s.calls.dark, 0);
  s.ai.darkEmpire = () => true;
  assert.equal(s.reserve(), 1000000, 'the Dark Empire saves for the Galaxy Gun');
  assert.equal(s.calls.dark, 1, "the Dark Empire's type values are set");
  assert.deepEqual(s.calls.queued, [['Byss_GC', 'GC_Shipyard1_E']], "the heavy yard's own light yard first (read from the data)");
  s.g.planets[2].production = {};
  s.g.planets[2].orbitalStructures.push({ type: TYPES.GC_Shipyard1_E });
  s.reserve();
  assert.deepEqual(s.calls.queued.at(-1), ['Byss_GC', 'GC_Shipyard2_E']);
  s.g.planets[2].production = {};
  s.g.planets[2].orbitalStructures.push({ type: TYPES.GC_Shipyard2_E });
  s.player.credits = 2e6;
  assert.equal(s.reserve(), 0);
  assert.deepEqual(s.calls.queued.at(-1), ['Byss_GC', 'Galaxy_Gun_E']);
  assert.equal(s.calls.dark, 1, 'set once');
  TYPES.Galaxy_Gun_E.v.Tech_Level = 99;
  TYPES.GG_Bullet_E.v.Tech_Level = 99;
}
{
  // the AI's other sides never build them
  const s = setup({ tech: 5, credits: 5e6 });
  assert.equal(s.ai.superweaponReserve({ faction: 'RebelAlliance', fleets: new Map() }, s.player, s.q(), [], 0, new Map()), 0);
}

// ---- target choice --------------------------------------------------------------------------
{
  const g = galaxy();
  g.planets[6].orbitalStructures = [];
  const dist = new Map([
    [1, 0],
    [6, 1],
    [4, 2],
    [5, 3]
  ]);
  const all = () => true;
  assert.equal(targetWorth(g.planets[0]), 0, 'a planet earning 100 without a shipyard is not worth it');
  assert.ok(targetWorth(g.planets[4]) > 0);
  assert.equal(
    pickTarget(g, 'Empire', dist, all).p,
    5,
    'Rebel planets first (the richer for its distance), over the richer Underworld one next door'
  );
  assert.equal(pickTarget(g, 'Empire', dist, p => p !== 5).p, 4, 'only where the orbit can be won');
  assert.equal(pickTarget(g, 'Empire', dist, p => p === 6).p, 6, 'no Rebel target: the Underworld');
  g.planets[5].destroyed = true;
  assert.equal(pickTarget(g, 'Empire', dist, all).p, 4, 'never an asteroid field');
  assert.equal(pickTarget(g, 'Empire', dist, all, { range: 1 }).p, 6, 'range limits the choice');
  g.planets[3].owner = 'RebelAlliance';
  g.planets[3].orbitalStructures = [{ type: { name: 'GC_Shipyard1_R' } }];
  assert.ok(targetWorth(g.planets[3]) > 0, 'a shipyard world is a production target');
}

// ---- caught in a battle on the way to its target: it stays with the strike, and goes on after ---
{
  const s = setup({ tech: 4, credits: 0 });
  const fleet = s.ai.newFleet(s.side, 'superweapon', 1, { weapon: 'deathStar', weaponType: 'Death_Star', cap: STAR_ESCORT });
  for (const u of park(s, 1, [TYPES.Death_Star, ...Array(10).fill(TYPES.Escort)])) fleet.members.add(u.nid);
  s.run({ side: s.side, at: atOf(s) });
  const target = fleet.task.target,
    move = s.ai.moveFleet,
    think = () => s.run({ side: s.side, at: atOf(s) });
  for (const f of s.g.fleets) f.planet = 2; // stopped on the way
  s.ai.game.warZones = { at: p => (p === 2 ? {} : null) };
  s.ai.moveFleet = () => 0; // no fleet leaves a battle (warai.js)
  think();
  assert.equal(fleet.task?.target, target, 'the strike stands');
  s.ai.game.warZones = null;
  s.ai.moveFleet = move;
  think();
  assert.equal(s.g.fleets[0].planet, target, 'and it goes on');
}

// ---- a Death Star in the field: strike, fire, next; retreat ---------------------------------
{
  const s = setup({ tech: 4, credits: 0 });
  const fleet = s.ai.newFleet(s.side, 'superweapon', 1, { weapon: 'deathStar', weaponType: 'Death_Star', cap: STAR_ESCORT });
  const units = park(s, 1, [TYPES.Death_Star, ...Array(10).fill(TYPES.Escort)]);
  for (const u of units) fleet.members.add(u.nid);
  s.run({ side: s.side, at: atOf(s) });
  assert.ok(fleet.armed && s.ai.goalEvents.some(e => e.event === 'superweapon-built'));
  // 200 of 250 escort with it: ready; the Rebels' rich world is two hops past Byss
  assert.equal(fleet.task?.kind, 'strike');
  assert.equal(s.g.planets[fleet.task.target].name, 'Rebel2_GC', 'the best Rebel target in reach');
  assert.equal(s.g.planets[fleet.task.target].warDoomed, 'Empire', 'marked so the space capture waits');
  // arrived (the stand-in move parks it there at once): the orbit is clear, it fires
  s.run({ side: s.side, at: atOf(s) });
  assert.deepEqual(s.calls.fired, ['Rebel2_GC']);
  assert.ok(s.g.planets[5].destroyed && !s.g.planets[5].warDoomed);
  assert.equal(fleet.task, null);
  assert.equal(fleet.home, 5, 'it goes on from where it is');
  // next think: the next target
  s.run({ side: s.side, at: atOf(s) });
  assert.equal(s.g.planets[fleet.task.target].name, 'Rebel1_GC', 'then the next Rebel world');
  // an enemy fleet in orbit there: it waits, and a strong one makes it withdraw
  const foe = park(s, 4, [TYPES.Escort], 'RebelAlliance');
  s.run({ side: s.side, at: atOf(s) });
  assert.equal(s.calls.fired.length, 1, 'no firing while the orbit is contested');
  assert.equal(fleet.task.kind, 'strike');
  s.power.attackers = p => (p === 4 ? 1000 : 0);
  s.g.planets[2].spaceLevel = 2;
  s.run({ side: s.side, at: atOf(s) });
  assert.equal(fleet.task.kind, 'retreat', 'losing: it withdraws (decision 43)');
  assert.equal(s.g.planets[fleet.task.target].name, 'Byss_GC', 'to the nearest station of its own');
  assert.ok(!s.g.planets[4].warDoomed, 'the target is released');
  assert.ok(s.ai.goalEvents.some(e => e.event === 'superweapon-retreat'));
  foe[0].dead = true;
  // destroyed: the fleet is disbanded, its escort left unclaimed
  units[0].dead = true;
  s.run({ side: s.side, at: atOf(s) });
  assert.equal(s.ai.fleetsOf(s.side, 'superweapon').length, 0);
  assert.ok(s.ai.goalEvents.some(e => e.event === 'superweapon-lost'));
}
{
  // decision 227: the first Death Star never leaves without an escort, and goes back for one
  const s = setup();
  const fleet = s.ai.newFleet(s.side, 'superweapon', 1, { weapon: 'deathStar', weaponType: 'Death_Star', cap: STAR_ESCORT });
  const join = (p, n) => park(s, p, Array(n).fill(TYPES.Escort)).forEach(u => fleet.members.add(u.nid)),
    think = (time = s.ai.time) => ((s.ai.time = time), s.run({ side: s.side, at: atOf(s) }));
  for (const u of park(s, 1, [TYPES.Death_Star])) fleet.members.add(u.nid);
  think(0);
  assert.equal(fleet.task, undefined, 'no escort yet: it waits');
  assert.equal(s.ai.superweaponSite(s.side), 1, 'and its world is guarded meanwhile');
  think(5000);
  assert.equal(fleet.task, undefined, 'however long it takes');
  join(1, 6);
  join(0, 9);
  think();
  assert.equal(fleet.task, undefined, '120 of 250 there: ships elsewhere do not count');
  join(1, 1);
  think();
  assert.equal(fleet.task?.kind, 'strike', 'after the wait, 140 will do');
  assert.equal(s.ai.superweaponSite(s.side), -1, 'its first world needs no guard now');
  // driven from a base that was lost, it waits for new ships where it is, and they are built there
  {
    const s = setup({ tech: 4, credits: 0 });
    const fleet = s.ai.newFleet(s.side, 'superweapon', 5, { weapon: 'deathStar', weaponType: 'Death_Star', cap: STAR_ESCORT });
    for (const u of park(s, 2, [TYPES.Death_Star])) fleet.members.add(u.nid);
    s.run({ side: s.side, at: atOf(s) });
    assert.deepEqual([fleet.gathering, fleet.home, fleet.task], [true, 2, undefined]);
  }
  // it fires, then goes back to a station for new ships
  think();
  assert.deepEqual(s.calls.fired, ['Rebel2_GC']);
  think();
  assert.equal(fleet.task?.kind, 'regroup');
  assert.equal(s.g.planets[fleet.home].name, 'Byss_GC', 'the nearest station of its own');
  think();
  assert.equal(fleet.task, null);
  s.g.planets[fleet.home].destroyed = true;
  think();
  assert.equal(fleet.task, null, 'a destroyed world with a station of its own is as safe');
  s.g.planets[fleet.home].destroyed = false;
  join(2, 3);
  think();
  assert.equal(fleet.task?.kind, 'strike', '200 of 250: at once');
}
{
  // the second waits for half its escort, up to ESCORT_WAIT: Palpatine's fleet is with it too
  const s = setup();
  const fleet = s.ai.newFleet(s.side, 'superweapon', 1, { weapon: 'deathStar2', weaponType: 'Death_Star_II' });
  for (const u of park(s, 1, [TYPES.Death_Star_II])) fleet.members.add(u.nid);
  s.run({ side: s.side, at: atOf(s) });
  assert.equal(fleet.task, undefined);
  assert.equal(fleet.cap, SUPERWEAPON_ESCORT + 250);
  s.ai.time = 700;
  s.run({ side: s.side, at: atOf(s) });
  assert.equal(fleet.task?.kind, 'strike');
}
{
  // Tarkin goes with the first (decision 227)
  const s = setup();
  const fleet = s.ai.newFleet(s.side, 'superweapon', 1, { weapon: 'deathStar', weaponType: 'Death_Star' }),
    main = s.ai.newFleet(s.side, 'main', 0);
  for (const u of park(s, 1, [TYPES.Death_Star])) fleet.members.add(u.nid);
  const [tarkin] = park(s, 0, [TYPES.War_Tarkin_Star_Destroyer_II]);
  main.members.add(tarkin.nid);
  main.task = { kind: 'attack' };
  s.ai.game.warZones = { at: p => (p === 0 ? {} : null) };
  s.run({ side: s.side, at: atOf(s) });
  assert(main.members.has(tarkin.nid) && !fleet.commanderNid, 'not out of a battle');
  s.ai.game.warZones = null; // out of it: from a fleet with orders too, and at once (decision 230)
  s.run({ side: s.side, at: atOf(s) });
  assert(fleet.members.has(tarkin.nid) && !main.members.has(tarkin.nid));
  assert.equal(fleet.commanderNid, tarkin.nid);
  const star = s.g.fleets.find(f => f.units.some(u => u.type === TYPES.Death_Star));
  assert(star.units.includes(tarkin), 'aboard');
  assert.equal(s.g.fleets.flatMap(f => f.units).filter(u => u === tarkin).length, 1, 'and nowhere else');
  tarkin.dead = true;
  s.ai.heroShips = { seen: ['tarkin'], gone: { tarkin: s.ai.time } };
  s.run({ side: s.side, at: atOf(s) });
  assert.equal(fleet.commanderNid, null, 'lost: until he is back');
  assert.equal(s.ai.heroShips.gone.tarkin, s.ai.time, 'in his own time');
  assert.equal(s.ai.ending?.tarkin, undefined);
  star.units[0].dead = true;
  s.run({ side: s.side, at: atOf(s) });
  assert.equal(s.ai.ending.tarkin, s.ai.time, 'the star is gone, and he with it');
}
{
  // lost before the star was built: he comes back for it at once
  const s = setup();
  const fleet = s.ai.newFleet(s.side, 'superweapon', 1, { weapon: 'deathStar', weaponType: 'Death_Star' });
  for (const u of park(s, 1, [TYPES.Death_Star])) fleet.members.add(u.nid);
  s.g.planets[0].killedHeroes = [{ type: 'Havelon', owner: 'Empire' }];
  s.ai.heroShips = { seen: ['tarkin'], gone: { tarkin: s.ai.time } };
  s.run({ side: s.side, at: atOf(s) });
  assert(s.ai.heroShips.gone.tarkin < s.ai.time - 1e6 && !s.g.planets[0].killedHeroes.length);
}

{
  // decision 231: Vader is aboard the second, and dies with it or turns
  const ends = new Set();
  for (let seed = 1; seed <= 40; seed++) {
    const s = setup(),
      heard = [];
    s.ai.random = { seed: seed * 7919 };
    s.ai.game.warStarLost = (...a) => heard.push(a);
    const fleet = s.ai.newFleet(s.side, 'superweapon', 1, { weapon: 'deathStar2', weaponType: 'Death_Star_II' });
    const [star] = park(s, 1, [TYPES.Death_Star_II]),
      [vader] = park(s, 0, [TYPES.Black_Squadron]);
    fleet.members.add(star.nid);
    s.run({ side: s.side, at: atOf(s) });
    assert(fleet.members.has(vader.nid), 'aboard');
    star.dead = true;
    s.run({ side: s.side, at: atOf(s) });
    assert.equal(s.ai.ending.vader, s.ai.time, 'the Empire loses him either way');
    assert.deepEqual(heard, [['vader', s.ai.ending.redeemed !== undefined]]);
    ends.add(s.ai.ending.redeemed !== undefined);
  }
  assert.equal(ends.size, 2, 'now one, now the other');
}

// ---- the Galaxy Gun: stays at Byss, aims, warns, fires, and the shot lands (decisions 196 and 233) ----
{
  const s = setup({ tech: 5, credits: 100000 });
  const fleet = s.ai.newFleet(s.side, 'superweapon', 2, { weapon: 'galaxyGun', weaponType: 'Galaxy_Gun_E', cap: 60 });
  for (const u of park(s, 2, [TYPES.Galaxy_Gun_E])) fleet.members.add(u.nid);
  const step = (seconds = 0) => ((s.ai.time += seconds), s.run({ side: s.side, at: atOf(s) }));
  const events = () => s.ai.goalEvents.map(e => e.event).filter(e => /aim|shot|hit|missed|foiled/.test(e));
  step();
  assert.equal(s.calls.queued.length, 0, 'the hook off: the gun does nothing');
  s.ai.darkEmpire = () => true;
  step();
  assert.deepEqual(s.calls.queued, [['Byss_GC', GUN_SHOT]], 'its projectile is built at Byss');
  step();
  assert.equal(s.calls.queued.length, 1, 'one at a time');
  const load = () => {
    s.g.planets[2].production = {};
    s.g.fleets[0].units.push({ type: { name: 'Shuttle' }, carries: TYPES.GG_Bullet_E, nid: 990 + s.calls.queued.length, stealth: false });
  };
  load();
  // no station of theirs, no fleet: a world, and only by the roll
  const roll = seed => (s.ai.random = { seed });
  const under = share => Array.from({ length: 999 }, (_, i) => i + 1).find(i => share(nextRandom({ seed: i })));
  roll(under(r => r > 0.5));
  step();
  assert.deepEqual(events(), [], 'nothing but worlds, and the roll says no');
  roll(under(r => r < 0.25));
  const aims = [];
  s.ai.game.warGunAimed = (p, t, kind) => aims.push(kind + ' ' + p.name);
  step();
  assert.deepEqual(aims, ['world Rebel2_GC'], 'announced first');
  step(GUN_WARNING - 1);
  assert(!fleet.flying);
  step(1);
  assert.equal(fleet.flying.p, 5);
  assert(!s.g.fleets[0].units.some(u => u.carries), 'the projectile is spent');
  step(GUN_FLIGHT);
  assert.deepEqual([s.calls.landed, s.side.planetsDestroyed], [['world 5 false'], 1]);
  assert.equal(fleet.nextWorld, s.ai.time + GUN_WORLD_EVERY);
  assert.deepEqual(s.calls.moves, [], 'the gun itself stays at Byss');
  // the next: not before its time, and no world for an hour, whatever the roll
  step();
  load();
  step(GUN_EVERY - GUN_WARNING - GUN_FLIGHT - 1);
  roll(under(r => r < 0.25));
  step(1);
  assert.equal(aims.length, 1);
  // a station, across the galaxy: aimed at now
  Object.assign(s.g.planets[6], { station: TYPES.Star_Base_2, spaceLevel: 2 });
  step();
  assert.equal(aims.at(-1), 'station Under_GC');
  s.g.planets[6].spaceLevel = 0;
  step(GUN_WARNING);
  assert.equal(events().at(-1), 'superweapon-foiled', 'gone before the shot');
  // a world's orbit is held in time
  fleet.aim = { kind: 'world', p: 4, owner: 'RebelAlliance', at: s.ai.time };
  park(s, 4, [TYPES.Escort], 'RebelAlliance');
  step();
  assert.equal(events().filter(e => e === 'superweapon-foiled').length, 2);
}

// ---- what a shot does (galaxygun.js) -------------------------------------------------------------
{
  const s = setup();
  const face = n => () => (n - 0.5) / 6;
  const rolls =
    (...r) =>
    () =>
      r.length > 1 ? r.shift() : r[0];
  const land = (shot, random, more = {}) => gunLands({}, s.g, shot, random, { by: 'Empire', type: n => TYPES[n], ...more });
  const base = (l, prev = '') => ({
    name: 'B' + l,
    num: k => (k === 'Base_Level' ? l : 0),
    str: k => (k === 'Prev_Level_Base' ? prev : '')
  });
  TYPES.B1 = base(1);
  TYPES.B2 = base(2, 'B1');
  TYPES.B3 = base(3, 'B2');
  const p = Object.assign(s.g.planets[4], { station: TYPES.B3, stationOwner: 'RebelAlliance', spaceLevel: 3 });
  const station = { kind: 'station', p: 4, owner: 'RebelAlliance' };
  assert.deepEqual([land(station, face(1)).hit, p.spaceLevel], [false, 3]);
  assert.deepEqual([land(station, face(3)).lost, p.spaceLevel, p.station.name], [1, 2, 'B2']);
  assert.deepEqual([land(station, face(6)).lost, p.spaceLevel, p.station, p.stationOwner], [2, 0, null, null]);
  assert.equal(land(station, face(6)).hit, false, 'nothing left there');

  const types = [...Array(9).fill(TYPES.Escort), TYPES.Death_Star];
  const units = park(s, 5, types, 'RebelAlliance'),
    fleet = { kind: 'fleet', p: 5, owner: 'RebelAlliance' };
  assert.equal(land(fleet, face(2)).hit, false);
  assert.equal(units.filter(u => u.dead).length, 0);
  const out = land(fleet, face(6));
  assert(out.hit && out.lost === units.filter(u => u.dead).length && out.lost > 0);
  assert(!units[9].dead, 'never a superweapon');
  assert.equal(s.g.fleets.flatMap(f => f.units).filter(u => u.dead).length, 0);
  s.g.fleets = [];
  assert.equal(land(fleet, face(6)).hit, false, 'they left in time');
  const [flag] = park(s, 5, [TYPES.Escort], 'RebelAlliance');
  gunLands({ commander: { state: { flagshipNid: flag.nid } } }, s.g, fleet, face(6), { by: 'Empire' });
  assert(!flag.dead, 'a player’s flagship is spared');

  const world = { kind: 'world', p: 6, owner: 'CriminalUnderworld' },
    destroy = (g, q) => (q.destroyed = true);
  assert.equal(land(world, face(1), { held: true, destroy }).hit, false, 'ships hold its orbit');
  assert.equal(land(world, face(1), { destroy }).hit, true);

  // what it aims at: never a world out of its turn, stations and fleets about evenly
  s.g.planets[4].station = TYPES.B3;
  Object.assign(s.g.planets[4], { spaceLevel: 3, stationOwner: 'RebelAlliance' });
  park(s, 5, Array(9).fill(TYPES.Escort), 'RebelAlliance');
  const seed = { seed: 5 },
    tally = worlds => {
      const n = { world: 0, station: 0, fleet: 0 };
      for (let i = 0; i < 2000; i++) n[gunAim(s.g, () => nextRandom(seed), { worlds, world: () => ({ p: 4 }) }).kind]++;
      return n;
    };
  const no = tally(false),
    yes = tally(true);
  assert(no.world === 0 && Math.abs(no.station - 1000) < 120, JSON.stringify(no));
  assert(Math.abs(yes.world - 500) < 90, JSON.stringify(yes));
  assert.equal(gunAim(s.g, rolls(0.9), { worlds: false, world: () => null, busy: () => true }), null, 'never into a battle');
}

// ---- asteroid fields: routing passes through, never a target --------------------------------
{
  const g = galaxy();
  // Endor - Field - Past: the field is destroyed
  g.planets[7].destroyed = true;
  const reach = ownReach(g, 'Empire', 2);
  assert.equal(reach.get(8), 3, "the war's reach runs through the asteroid field to the planet past it");
  const fleet = { owner: 'Empire', units: [] };
  assert.deepEqual(findPath(g, 3, 8, null, aiRoute(g, fleet, STATUS.ENEMY_UNDEFENDED)), null, "the engine's own rule: a wall");
  g.warAsteroidFields = true;
  assert.deepEqual(findPath(g, 3, 8, null, aiRoute(g, fleet, STATUS.ENEMY_UNDEFENDED)), [7, 8], 'in the war: a waypoint (airoute.js hook)');
  assert.equal(targetWorth(g.planets[7]), 0, 'no income, no target');
}

// ---- decision 117: a new war's Maw has the Death Star's star base ---------------------------------
{
  const g = galaxy();
  const placed = [];
  const SG3 = T('Empire_Shield_Gate_3', { Base_Level: 3 });
  const opts = {
    typeOf: n => TYPES[n],
    stations: () => [TYPES.Star_Base_1, SG3, TYPES.Star_Base_2, TYPES.Star_Base_3],
    place: (p, owner, t) => {
      placed.push([p.name, owner, t.name]);
      Object.assign(p, { station: t, stationOwner: owner, spaceLevel: t.num('Base_Level', 0) });
    }
  };
  assert.deepEqual(applyMawStarBase(g, opts), { planet: 'The_Maw_GC', level: 3, from: 2, station: 'Star_Base_3' });
  assert.deepEqual(
    placed,
    [['The_Maw_GC', 'Empire', 'Star_Base_3']],
    'the level the Death Star asks for, in the line of the base there, by the engine placement'
  );
  assert.equal(applyMawStarBase(g, opts).station, null, 'already there: nothing placed');
  g.planets[1].spaceLevel = 1;
  g.planets[1].owner = 'Pirates';
  assert.equal(applyMawStarBase(g, opts), null, "not the Empire's: left alone");
  assert.equal(placed.length, 1);
}

console.log(
  'PASS: war superweapons: saving and reserve, sites and gates, the Dark Empire hook, targets, retreat, the Galaxy Gun, asteroid fields'
);
