// Galactic War fork (GPL-3.0-or-later): commanders unlock mega ships (DESIGN.md decisions 21, 22, 172). A commander below the
// top rank is shown the faction's mega ships with their reasons; at the top rank, with the tech and a yard that builds
// one, the swap goes through at a normal price and the population cap grows to fit; a lost mega ship's commander returns
// in the best non-mega hull and the cap returns to normal. The start screen's list never holds a mega ship.
// Vanilla EaW by default (then it only checks the rules that need no mega ship); `--mod <Remake>` or SWR_TEST_MOD runs it
// on Remake's mega ships. Runs headless.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { openGame } from './megfs.mjs';

let gameDir = fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url));
for (let up = new URL('../../../', import.meta.url); !existsSync(gameDir) && up.pathname.split('/').length > 3; up = new URL('../', up))
  gameDir = fileURLToPath(new URL('Star Wars Empire at War', up));
const at = process.argv.indexOf('--mod');
const MOD = (at > 0 && process.argv[at + 1]) || process.env.SWR_TEST_MOD || null;
const archive = openGame(gameDir, MOD ? [MOD] : []);
globalThis.fetch = async input => {
  const path = String(input);
  if (path.startsWith('api/find?q=')) {
    const re = new RegExp(decodeURIComponent(path.slice(11)), 'i');
    return Response.json([...archive.index.keys()].filter(n => re.test(n)));
  }
  const key = archive.resolve(decodeURIComponent(path.replace(/^asset\//, '').split('?')[0]));
  return key ? new Response(new Uint8Array(archive.read(key))) : new Response(null, { status: 404 });
};
const THREE = await import('../public/vendor/three/build/three.module.js');
const { db, loadGameData } = await import('../public/js/gamedata.js');
await loadGameData();
const { loadCampaignData, startingGalaxy, stampIds } = await import('../public/js/game/galaxy.js');
const { GalacticGame } = await import('../public/js/game/galactic.js');
const { Commander, FLAGSHIPS, COMMANDER_POP } = await import('../public/js/game/war/commander.js');
const K = await import('../public/js/game/war/commanderkit.js');
const { isMegaHull } = await import('../public/js/game/war/ai/megaships.js');
const { catalogue } = await import('../public/js/game/war/ai/spending.js');

const ME = 'Empire';
// ---- the galaxy: the commander's fleet and an AI fleet at one planet ----------------------------------------------
const data = await loadCampaignData(),
  campaign = [...data.campaigns.values()].find(c => c.list('Locations').length > 20 && !/sandbox/i.test(c.name));
const g = startingGalaxy(data, campaign);
for (const p of g.players) if (p.faction === ME) p.ai = 'SandboxHuman';
const { aiProductionBlock } = await import('../public/js/game/galacticproduction.js');
// a shipyard: the faction's best star base, at a planet whose yard builds the bigger hull if one does
const base = [...db.types.values()]
  .filter(t => /^Empire_Star_Base_\d$/i.test(t.name))
  .sort((a, b) => b.num('Base_Level', 0) - a.num('Base_Level', 0))[0];
// the mega ship under test: the Empire's, the one with the lowest tech that is buildable at all
const megas = catalogue(ME)
  .map(c => c.type)
  .filter(isMegaHull)
  .sort((a, b) => a.num('Tech_Level', 0) - b.num('Tech_Level', 0) || a.num('Population_Value', 0) - b.num('Population_Value', 0));
console.log(
  `     Empire mega ships: ${megas.map(t => `${t.name} ${t.num('Population_Value', 0)} pop tech ${t.num('Tech_Level', 0)}`).join(', ') || 'none'}`
);
for (const f of Object.keys(FLAGSHIPS))
  console.log(
    `     ${f} mega ships: ${catalogue(f)
      .map(c => c.type)
      .filter(isMegaHull)
      .map(t => `${t.name} ${t.num('Population_Value', 0)} pop tech ${t.num('Tech_Level', 0)}`)
      .join(', ')}`
  );
const bigger = megas[0] || db.type('Star_Destroyer');
for (const p of g.players) if (p.faction === ME) p.tech = 5;
const spaced = g.planets.filter(p => !p.background && p.type.str('Space_Tactical_Map').trim());
const builds = p => bigger && !aiProductionBlock(g, p.index, ME, bigger, Infinity);
// Remake's hulls need a shipyard structure at the planet (Required_Special_Structures): the bigger hull's goes in
const needs =
  bigger
    ?.str('Required_Special_Structures')
    .split('|')
    .map(n => db.type(n.trim()))
    .find(Boolean) || null;
const up = x => String(x).toUpperCase();
let yardPlanet = null;
for (const p of [...spaced.filter(p => up(p.owner) === up(ME)), ...spaced]) {
  const keep = {
    owner: p.owner,
    station: p.station,
    stationOwner: p.stationOwner,
    spaceLevel: p.spaceLevel,
    groundStructures: p.groundStructures
  };
  p.owner = ME;
  if (!p.station && base) Object.assign(p, { station: base, stationOwner: ME, spaceLevel: base.num('Base_Level', 0) });
  if (needs && !builds(p)) p.groundStructures = [...p.groundStructures, { type: needs, owner: ME }];
  if (builds(p)) {
    yardPlanet = p;
    break;
  }
  Object.assign(p, keep);
}
yardPlanet ||= spaced[0];
assert(yardPlanet);
const flagType = db.type('Victory_Destroyer') || T('Star_Destroyer');
const game = {
  galaxy: g,
  me: ME,
  setup: { difficulty: 'medium' },
  data,
  story: null,
  victory: { superweaponBattle() {}, tacticalDeaths() {}, ownershipChanged() {} },
  battles: { retreat() {} },
  autoResolveFor: () => ({ allowed: true }),
  battleStoryPlots: () => [],
  galacticPerceptions: () => ({}),
  globalValues: () => ({}),
  techLevels: () => ({}),
  blackMarketOwned: () => ({}),
  viewSnap: () => ({}),
  view: { x: 0, y: 0 },
  cam: { pull: 0 }
};
Object.setPrototypeOf(game, GalacticGame.prototype);
g.warSandbox = {};
const C = (game.commander = new Commander(game));
const player = C.player();
player.home = yardPlanet.index;
player.tech = 4;
C.setName('Vex');
const flagRec = C.place(flagType);
assert(flagRec, 'the flagship is placed');
const s = C.state;

const T = n => db.type(n);
const megaTech = megas[0]?.num('Tech_Level', 0) || 1;

// ---- the start screen and the tables never hold a mega ship ------------------------------------------------------------
assert(!C.flagshipOptions().some(isMegaHull), 'the flagship list holds no mega ship');
assert(
  !Object.values(FLAGSHIPS)
    .flatMap(l => l.flatMap(([, n]) => n))
    .map(T)
    .filter(Boolean)
    .some(isMegaHull),
  'nor does the table'
);
assert(K.atTopRank({ xp: K.RANKS.at(-1) }) && !K.atTopRank({ xp: K.RANKS.at(-1) - 1 }), 'the top rank is the last of RANKS');
assert.equal(C.popCap(), COMMANDER_POP);

if (!megas.length) {
  console.log(`PASS: commander mega ships (no mega ship in this install: rules only)`);
  process.exit(0);
}
const mega = megas[0];
const row = () => C.swapOptions().find(o => o.type === mega);
s.credits = 1e9;

// ---- 1. blocked below the top rank, then at the top rank without the tech, then offered -------------------------------
{
  assert(row(), 'the mega ship is listed');
  s.xp = K.RANKS.at(-1) - 1;
  if (K.MEGA_NEEDS_TOP_RANK) assert.equal(row().block, 'Needs the top rank.');
  else {
    player.tech = Math.max(player.tech || 1, megaTech);
    assert(!row().block, 'decision 173: no rank needed, offered below the top rank with the tech');
  }
  player.tech = Math.max(1, megaTech - 1);
  s.xp = K.RANKS.at(-1);
  if (megaTech > 1) assert.equal(row().block, `Needs tech ${megaTech}: era ${megaTech} brings it.`);
  player.tech = Math.max(player.tech, megaTech);
  const o = row();
  console.log(`     ${mega.name}: ${o.block || 'ok'}`);
  assert(!o.block, 'offered at the top rank with the tech at a yard that builds it');
  // a yard that does not build it says so
  const keep = C.buildsHull;
  C.buildsHull = () => false;
  assert.match(row().block, /^This yard does not build it\. None of your side's worlds builds it now: it takes a/);
  // ... and which of the side's worlds do, the nearest first (decision 326)
  const here = C.fleet().planet,
    others = g.planets.filter(p => p.owner === C.fleet().owner && p.index !== here).slice(0, 2);
  C.buildsHull = p => others.includes(p);
  if (others.length) assert.match(row().block, /^This yard does not build it\. Built at .+\.$/);
  console.log(`     ${row().block}`);
  C.buildsHull = keep;
  console.log('ok   the mega ship is blocked below the top rank and without the tech, offered at the top rank');
}

// ---- 2. the swap: price, cap, one mega ship ----------------------------------------------------------------------------
const oldPop = flagType.num('Population_Value', 0),
  megaPop = mega.num('Population_Value', 0);
{
  // decision 323: the cap stays, so the fleet must have room for her
  const room = COMMANDER_POP - megaPop,
    size = room + 1 - (C.population() - oldPop),
    hull = Object.create(T('Victory_Destroyer') || flagType, {
      num: { value: (k, d) => (k === 'Population_Value' ? size : flagType.num(k, d)) }
    }),
    rest = { type: hull, owner: ME },
    fleet = C.fleet();
  fleet.units.push(rest);
  stampIds(g);
  C.completed(rest);
  assert(C.owns(rest));
  assert.match(row().block, /^Your fleet would be \d+ over its population cap: sell that much of it first\.$/);
  fleet.units.pop();
  s.nids = s.nids.filter(n => n !== rest.nid);
  const o = row(),
    before = s.credits;
  assert(C.swap(mega), 'the swap goes through');
  assert.equal(s.credits, before - o.cost, 'at the normal swap price');
  assert.equal(C.flagshipRecord().type, mega);
  assert.equal(C.flagshipRecord().unitName, 'Vex', 'the mega ship is the hero');
  assert.equal(C.popCap(), COMMANDER_POP, 'the cap stays');
  assert(C.population() >= megaPop, 'and she counts in full');
  assert(C.population() <= C.popCap());
  // decision 22: one per player, flagship included: no second mega ship by building, none by swap
  const second = megas.find(t => t !== mega) || mega;
  assert.equal(C.block(yardPlanet, second), 'TEXT_PRODUCTION_UNAVAILABLE', 'no second mega ship by building');
  console.log(`ok   the swap: price paid, cap ${C.popCap()}, ${C.population()} of it taken, no second mega ship`);
}

// ---- 3. loss: the commander returns in the best non-mega hull ----------------------------------------------------------
{
  const best = C.bestHull();
  assert(best && !isMegaHull(best));
  for (const t of C.flagshipOptions()) assert(t.num('Population_Value', 0) <= best.num('Population_Value', 0), 'the highest-pop hull');
  const f = C.fleet(),
    lost = C.flagshipRecord(),
    escort = { type: T('Victory_Destroyer') || flagType, owner: ME };
  f.units.push(escort); // the fleet lives on without the flagship
  stampIds(g);
  C.completed(escort);
  f.units = f.units.filter(u => u !== lost);
  C.update(1);
  // her room is kept while she is away: what is built meanwhile never takes the fleet over its cap
  assert.equal(
    C.population(),
    escort.type.num('Population_Value', 0) + best.num('Population_Value', 0),
    'the room of the hull that returns'
  );
  const kept = C.population();
  C.update(C.respawnSeconds() + 1);
  const back = C.flagshipRecord();
  assert(back && !isMegaHull(back.type), 'a non-mega hull rejoined');
  assert.equal(back.type, best, 'the best one of the list');
  assert.equal(C.population(), kept, 'her return changes nothing');
  assert.equal(back.unitName, 'Vex');
  assert.equal(s.flagship, best.name);
  assert.equal(C.popCap(), COMMANDER_POP, 'the cap is back to normal');
  assert.equal(s.modules.length, K.moduleSlots(best));
  // what was settled for one lost flagship is forgotten when the whole fleet goes and a new one is picked
  s.back = flagType.name;
  C.place(best);
  assert.equal(s.back, undefined, 'an old promise never brings the wrong hull back');
  console.log(`ok   the mega ship lost: ${best.name} takes its place, the cap is ${C.popCap()}`);
}
console.log('PASS: commander mega ships' + (MOD ? ' (mod)' : ''));
process.exit(0);
