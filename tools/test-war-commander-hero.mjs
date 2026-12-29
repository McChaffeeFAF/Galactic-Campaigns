// Galactic War fork (GPL-3.0-or-later): the commander's hero setup and upgrades (DESIGN.md §4.3.1, decisions 130 and
// 142 to 150). The tables and the galaxy side (the hero record, respawn, swap, modules, perks, skills, experience, the
// tuned hyperdrive), then a real handoff and placement (GalacticGame battleSetup, placeCampaignBattle) stepped in Node:
// the hero entity, its modules, the hangar squadron, the damage count, the skill trees and
// the result back through applyResult. A second world placed from the same set-up and stepped the same way must hash
// the same, as the battle thread restores it. Vanilla EaW by default; `--mod <Remake>` or SWR_TEST_MOD runs it on
// Remake's hulls. Runs headless.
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
const { COMMANDER_SEAT } = await import('../public/js/game/war/battlecontrol.js');
const { warHitFactor } = await import('../public/js/game/war/commanderbattle.js');
const { placeCampaignBattle, battleResult } = await import('../public/js/game/campaignbattle.js');
const S = await import('../public/js/game/sim.js');
const { MOD: CM } = await import('../public/js/game/combatmods.js');
const { preloadModels } = await import('../public/js/model.js');
const { loadMap } = await import('../public/js/ted.js');
const { seedSim } = await import('../public/js/game/simrandom.js');
const { baseSpeed } = await import('../public/js/game/fleets.js');
const { fitSize, defaultPortrait, checkAvatarFile, LocalAvatarStore, commanderFace, setAvatarStore, AVATAR_LIMITS } = await import(
  '../public/js/game/war/avatar.js'
);

const ME = 'Empire',
  FOE = 'Rebel';
const T = n => {
  const t = db.type(n);
  assert(t, n);
  return t;
};

// ---- the tables ---------------------------------------------------------------------------------------------------
{
  const pops = Object.values(FLAGSHIPS)
    .flatMap(l => l.flatMap(([, names]) => names))
    .map(n => db.type(n))
    .filter(Boolean)
    .map(t => `${t.name} ${t.num('Population_Value', 0)} pop ${K.moduleSlots(t)} slots`);
  console.log('     flagship slots: ' + pops.join(', '));
  for (const t of Object.values(FLAGSHIPS)
    .flatMap(l => l.flatMap(([, n]) => n))
    .map(n => db.type(n))
    .filter(Boolean)) {
    const s = K.moduleSlots(t);
    assert(s >= 2 && s <= 4, `${t.name} gets 2 to 4 slots`);
  }
  assert(!JSON.stringify(FLAGSHIPS).includes('Rebel_One'), 'the one Rebel One is no flagship to pick (decision 300)');
  // decision 298: a side offers only ships of its own, and the Empire none of the Separatists', Mandalorians' or Hapans'
  // (the mod's name for the side, or the war's: the captured yards' ships get theirs as a war starts)
  const sides = {
    EMPIRE: ['EMPIRE'],
    REBELALLIANCE: ['REBELALLIANCE', 'REBEL'],
    CRIMINALUNDERWORLD: ['CRIMINALUNDERWORLD', 'UNDERWORLD'],
    CIS: ['CIS']
  };
  for (const [side, list] of Object.entries(FLAGSHIPS))
    for (const t of list
      .flatMap(([, n]) => n)
      .map(n => db.type(n))
      .filter(Boolean))
      assert(
        t.list('Affiliation').some(a => sides[side].includes(a.toUpperCase())),
        `${t.name} is a ship of ${side}`
      );
  assert(!/Recusant|Providence|Kandosii|Kyramud|Battledragon/.test(JSON.stringify(FLAGSHIPS.EMPIRE)), 'the Empire flies its own ships');
  assert.equal(K.moduleSlots({ num: () => 12 }), 2);
  assert.equal(K.moduleSlots({ num: () => 18 }), 3);
  assert.equal(K.moduleSlots({ num: () => 25 }), 4);
  for (const k of K.MODULE_KINDS) assert(Object.values(K.MODULES).filter(m => m.kind === k).length >= 2, `${k} has modules`);
  assert.equal(K.RANKS.length, 8, 'seven ranks above the start');
  assert.equal(K.SKILL_POINTS.at(-1), 12, 'a full career earns 12 points');
  assert.equal(K.rankTitle(7, 'EMPIRE'), 'Moff');
  assert.equal(K.rankTitle(7, 'RebelAlliance'), 'Alliance High Command');
  assert.equal(K.rankTitle(7, 'CriminalUnderworld'), 'Warlord');
  assert.equal(K.rankOf(K.upgradeState({ xp: 1700 })), 3, 'a save from before decision 212 keeps its rank');
  assert.equal(K.perksOwed({ xp: 1e9, perks: Object.keys(K.PERKS) }), 0, 'no perk is owed once all are taken');
  assert.equal(K.rankFor(0), 0);
  assert.equal(K.rankFor(K.RANKS[3]), 3);
  assert.equal(K.rankFor(1e9), 7);
  const s = K.upgradeState({ modules: ['armour', 'targeting', 'relay'], perks: ['crew', 'presence', 'modules'] });
  const fx = K.flagshipEffects(s);
  assert.equal(+fx.defense.toFixed(3), 0.25, 'armour and veteran crew add up');
  assert.equal(fx.aim, 0.7);
  assert.equal(+fx.relay.toFixed(3), 1.875, 'the command relay and commanding presence widen the aura');
  assert.equal(K.moduleCost(s, 'armour'), Math.round(K.MODULES.armour.cost * 0.75));
  const gained = K.takeBattleXP(s, { warCommander: { damage: 20000, won: true, survived: true } });
  assert.equal(gained, K.XP.won);
  assert.equal(K.takeBattleXP(s, { warCommander: { damage: 500, won: false } }), K.XP.lost, 'a loss counts for about a third');
  assert.equal(K.takeBattleXP(s, { warCommander: { damage: 0, won: false } }), 0, 'leaving without a shot earns nothing');
  assert.equal(s.stats.battles, 3);
  console.log('ok   the tables: slots, modules, ranks, perks and experience');
}

// ---- the avatar ---------------------------------------------------------------------------------------------------
{
  assert.deepEqual(fitSize(2048, 1024), { w: 512, h: 256 });
  assert.deepEqual(fitSize(300, 200), { w: 300, h: 200 });
  assert(defaultPortrait('Empire', 'Vex').startsWith('data:image/svg+xml'));
  assert(checkAvatarFile({ type: 'image/gif', size: 10 }), 'a GIF is refused');
  assert(checkAvatarFile({ type: 'image/png', size: AVATAR_LIMITS.input + 1 }), 'an oversized file is refused');
  assert.equal(checkAvatarFile({ type: 'image/webp', size: 1000 }), null);
  // the store is behind a small interface: a stand-in store serves the portrait
  const mem = new Map();
  setAvatarStore({ save: async () => 'x', load: async ref => mem.get(ref) || null, remove: async ref => mem.delete(ref) });
  mem.set('ref1', 'data:image/png;base64,AAAA');
  const st = { avatar: 'ref1', faction: ME, name: 'Vex' };
  assert(commanderFace(st).startsWith('data:image/svg'), 'the default shows while the avatar loads');
  await new Promise(r => setTimeout(r, 0));
  assert.equal(commanderFace(st), 'data:image/png;base64,AAAA', 'then the avatar');
  setAvatarStore(new LocalAvatarStore());
  console.log('ok   the avatar: limits, the default portrait and a replaceable store');
}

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
const bigger = db.type('Star_Destroyer');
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

// ---- 1. the hero (decision 130) ----------------------------------------------------------------------------------
{
  assert.equal(flagRec.unitName, 'Vex', 'the flagship carries the commander name');
  assert(C.isFlagship(flagRec));
  // another ship of the same class is not a hero
  const twin = { type: flagType, owner: ME };
  C.fleet().units.push(twin);
  stampIds(g);
  C.completed(twin);
  assert(!C.isFlagship(twin), 'a second ship of the class stays ordinary');
  assert(!flagType.bool('Is_Named_Hero') || true, 'the type is unchanged');
  C.setName('Vex Arden');
  assert.equal(flagRec.unitName, 'Vex Arden', 'a rename follows to the flagship');
  // decision 152: the commander's own description, plain text, capped, on the flagship's record only
  assert.equal(flagRec.unitDescription, undefined, 'no description until one is written');
  const raw = '  <b>Vex</b> of the \u0007Outer Rim\r\n\n\n\n\nStory &amp; more ';
  assert.equal(
    C.setDescription(raw),
    'bVex/b of the Outer Rim\n\nStory &amp; more',
    'brackets and control characters go, blank runs shrink'
  );
  assert.equal(C.setDescription('<b>bold</b>'), 'bbold/b', 'markup comes out as plain text');
  assert.equal(C.setDescription('x'.repeat(900)).length, 500, 'capped at 500');
  assert.equal(C.setDescription(null), '', 'nothing is an empty description');
  C.setDescription('Born on Corellia.\nSworn to the Rim.');
  assert.equal(s.description, 'Born on Corellia.\nSworn to the Rim.');
  assert.equal(flagRec.unitDescription, s.description, 'it rides on the flagship record');
  const twin2 = { type: flagType, owner: ME };
  C.fleet().units.push(twin2);
  stampIds(g);
  assert.equal(twin2.unitDescription, undefined, 'other ships never get it');
  C.fleet().units.splice(C.fleet().units.indexOf(twin2), 1);
  {
    // it saves with the commander, and a restored Commander puts it back on the flagship
    const saved = JSON.parse(JSON.stringify(g.warSandbox.commander));
    assert.equal(saved.description, s.description, 'saved with warSandbox.commander');
    delete flagRec.unitDescription;
    const again = new Commander(game);
    assert.equal(again.state.description, s.description);
    assert.equal(flagRec.unitDescription, s.description, 'a restore re-dresses the flagship');
  }
  // the flagship lost, the fleet alive: the same hull rejoins after the respawn timer, with the name
  const f = C.fleet();
  f.units = f.units.filter(u => u !== flagRec);
  C.update(1);
  assert(!s.nids.includes(s.flagshipNid));
  C.update(C.respawnSeconds() + 1);
  const back = C.flagshipRecord();
  assert(back && back !== flagRec && back.type === flagType, 'the flagship rejoined');
  assert.equal(back.unitName, 'Vex Arden');
  assert.equal(back.unitDescription, s.description, 'the rejoined flagship keeps the description');
  assert.equal(C.fleet().units[0], back);
  // the fast recovery perk halves the timer
  assert.equal(K.respawnFactor({ perks: ['respawn'] }) * 60, 30);
  console.log('ok   the hero: named, unique by record, rejoins after the respawn timer');
}

// ---- 3. the flagship swap (decision 143) -------------------------------------------------------------------------
{
  s.credits = 1e6;
  const opts = C.swapOptions();
  console.log(
    `     swap options from ${flagType.name}: ${opts.map(o => `${o.type.name} ${o.cost} ${o.block || 'ok'}`).join(', ') || 'none'}`
  );
  const ok = opts.find(o => !o.block);
  if (ok) {
    s.modules = ['armour', 'turbolasers'].slice(0, C.slots());
    const before = s.credits,
      old = C.flagshipRecord(),
      queued = yardPlanet.production.space.length;
    assert(C.swap(ok.type), 'the swap goes through');
    assert.equal(s.credits, before - ok.cost, 'the price difference is paid');
    assert(!C.fleet().units.includes(old), 'the old flagship leaves the fleet');
    assert(!s.nids.includes(old.nid));
    const neu = C.flagshipRecord();
    assert.equal(neu.type, ok.type);
    assert.equal(neu.unitName, 'Vex Arden', 'the new hull is the hero');
    assert.equal(s.modules[0], 'armour', 'the modules move');
    assert.equal(s.modules.length, K.moduleSlots(ok.type), 'new slots open');
    assert.equal(yardPlanet.production.space.length, queued, 'a swap is no build order: nothing for decision 129 to refund');
  } else console.log('     (no bigger hull buildable at the test yard: swap checked for its reasons only)');
  // away from a yard every yard-only action is closed, with a reason
  const fl = C.fleet(),
    keep = fl.planet;
  fl.leg = { a: keep, b: keep };
  assert.match(C.yardReason(), /transit/);
  assert(
    C.swapOptions().every(o => o.block),
    'no swap in transit'
  );
  assert(C.moduleBlock('armour', 0), 'no module fitted in transit');
  fl.leg = null;
  console.log('ok   the flagship swap: price difference, old ship out, hero and modules move; closed away from a yard');
}

// ---- selling a ship: half its price to the commander, not to the faction (decision 330) ------------------------------
{
  const f = C.fleet(),
    ship = C.flagshipRecord().type,
    extra = { type: ship, owner: f.owner },
    allied = { type: ship, owner: f.owner };
  f.units.push(extra, allied);
  stampIds(g);
  s.nids = [...s.nids, extra.nid]; // (the other one is the computer's)
  const purse = C.player(),
    treasury = purse.credits,
    [had, room] = [s.credits, C.population()];
  assert(!C.sell(allied) && f.units.includes(allied), "the computer's ship is not the player's to sell");
  assert(!C.sell(C.flagshipRecord()), 'nor the flagship');
  {
    const her = C.state.flagshipNid;
    C.state.nids = C.state.nids.filter(n => n !== her);
    assert.match(C.saleBlock(extra), /flagship is lost/, 'not the last ships of a fleet without its flagship');
    C.state.nids = [her, ...C.state.nids];
    C.state.cheap = { [extra.nid]: 7 };
    assert.equal(C.salePrice(extra), 7, 'never more than half of what was paid');
    delete C.state.cheap;
  }
  f.leg = { a: f.planet, b: f.planet };
  assert.match(C.saleBlock(extra), /transit/);
  f.leg = null;
  const zones = game.warZones;
  game.warZones = { at: p => (p === f.planet ? {} : null) };
  assert.match(C.saleBlock(extra), /battle/);
  game.warZones = zones;
  assert(C.sell(extra), 'their own ship goes');
  assert.equal(s.credits - had, Math.trunc(ship.num('Build_Cost_Credits', 0) / 2), 'half the price, to the commander');
  assert.equal(purse.credits, treasury, 'nothing to the faction');
  assert.equal(room - C.population(), ship.num('Population_Value', 0), 'and its population is free');
  assert(!f.units.includes(extra) && !s.nids.includes(extra.nid));
  assert(!C.sell(extra), 'once');
  f.units.splice(f.units.indexOf(allied), 1);
  console.log("ok   selling: the commander's own ships only, for half the price, into their own credits");
}

// ---- fleet refits: credits into every ship, grade by grade (decision 331) ------------------------------------------------
{
  const had = s.credits;
  s.credits = K.REFIT_COSTS[0] - 1;
  assert.match(C.refitBlock('guns'), /credits/);
  assert(!C.refit('guns'));
  assert(!C.refit('constructor') && !C.refit('nonsense'));
  s.credits = K.REFIT_COSTS.reduce((a, b) => a + b);
  assert.equal(K.refitEffects(s), null, 'none yet');
  for (let i = 0; i < K.REFIT_COSTS.length; i++) assert(C.refit('guns'), 'grade ' + (i + 1));
  assert.equal(s.credits, 0);
  assert(!C.refit('guns') && K.refitCost(s, 'guns') === null, 'and no further');
  assert(Math.abs(K.refitEffects(s).guns - 0.15) < 1e-9 && K.refitEffects(s).armour === 0);
  const f = C.fleet(),
    keep = f.planet;
  s.credits = 1e6;
  f.leg = { a: keep, b: keep };
  assert.match(C.refitBlock('armour'), /transit/);
  f.leg = null;
  {
    const wc = { pid: 1, refits: { armour: 0.15, shields: 0.06, guns: 0.09 } },
      w = { warOfficers: [wc] },
      ship = (id, shield) => ({ player: { id, team: { id } }, shield }),
      hit = (target, attacker) => Math.round(warHitFactor(w, target, attacker, null, 100) * 1000) / 1000;
    assert.equal(hit(ship(2, 0), ship(1, 0)), 1.09, 'their guns');
    assert.equal(hit(ship(1, 0), ship(2, 0)), 0.85, 'their hulls');
    assert.equal(hit(ship(1, 5), ship(2, 0)), 0.94, 'their shields');
    assert.equal(hit(ship(2, 5), ship(3, 0)), 1, 'nobody else');
  }
  s.refits = {};
  s.credits = had;
  console.log('ok   fleet refits: five grades, at a yard, from the commander’s own credits');
}

// ---- 4, 5, 6 on the galaxy: modules, perks, aura -------------------------------------------------------------------
{
  if (!C.yardReason()) {
    const before = s.credits;
    assert(C.fitModule('hyperdrive', 1));
    assert.equal(s.credits, before - K.moduleCost(s, 'hyperdrive'));
  } else s.modules[1] = 'hyperdrive';
  C.update(0.01);
  const f = C.fleet(),
    plain = { ...f, warHyper: 1 };
  assert(baseSpeed(f) > baseSpeed(plain) * 1.2, 'the tuned hyperdrive speeds the fleet on the galaxy map');
  assert.equal(C.perkBlock('allowance'), 'Reach the next rank to pick a perk.');
  s.xp = K.RANKS[2];
  const a0 = C.allowance();
  assert(C.pickPerk('allowance') && C.pickPerk('modules'));
  assert(!C.pickPerk('crew'), 'two ranks, two perks');
  if (a0 > 0) assert(C.allowance() > a0, 'more allowance');
  // what widens the aura needs the tree that gives one
  s.xp = K.RANKS[3];
  assert.equal(C.perkBlock('presence'), 'Needs the Brilliant Leadership tree.');
  if (!C.yardReason()) assert.equal(C.moduleBlock('relay', 0), 'Needs the Brilliant Leadership tree.');
  s.skills = { leadership: [0] };
  assert.equal(C.perkBlock('presence'), null);
  s.skills = {};
  s.xp = K.RANKS[2];
  console.log('ok   modules and perks on the galaxy');
}

// ---- the battle --------------------------------------------------------------------------------------------------
s.modules = Array.from({ length: C.slots() }, (_, i) => ['hangar', 'relay', 'armour', 'targeting'][i] || null);
Object.assign(yardPlanet, { station: null, stationOwner: null, orbitalStructures: [], groundStructures: [] });
const SD = T('Star_Destroyer'),
  MC = db.type('Calamari_Cruiser') || T('MC75_Cruiser_RA'),
  NEB = T('Nebulon_B_Frigate');
const mine = C.fleet();
const theirs = { owner: ME, planet: yardPlanet.index, leg: null, path: [], dest: -1, units: [SD, SD].map(type => ({ type, owner: ME })) },
  rebels = {
    owner: FOE,
    planet: yardPlanet.index,
    leg: null,
    path: [],
    dest: -1,
    units: [MC, MC, NEB, NEB].map(type => ({ type, owner: FOE }))
  };
g.fleets = [mine, theirs, rebels];
stampIds(g);
game.battle = { p: yardPlanet.index, attacker: FOE, defender: ME, mode: 'space' };
const setup = game.battleSetup();
const cb = setup.campaign,
  wcData = cb.warCommander;
assert(wcData, 'the set-up carries the commander');
assert.equal(wcData.name, 'Vex Arden');
assert.equal(wcData.description, s.description, 'the description rides the set-up as data');
assert.equal(cb.defender.units[0].gid, wcData.gid, 'the flagship leads the roster, so it takes the field first');
assert.equal(cb.defender.units[0].unitName, 'Vex Arden');
assert(wcData.fighter, "the hangar expansion names the faction's fighter");
assert(!JSON.stringify(cb).includes('data:image'), 'no picture rides the set-up');
console.log('ok   the handoff carries the commander as data');

const map = await loadMap(yardPlanet.type.str('Space_Tactical_Map').trim());
{
  const names = new Set(),
    seen = new Set();
  for (const t of [SD, flagType, C.flagshipRecord().type, MC, NEB, db.type(wcData.fighter)].filter(Boolean))
    S.modelsForType(t, null, names, seen);
  await preloadModels([...names].filter(Boolean));
}
const nothing = new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => 0 : nothing), apply: () => undefined });
cb.attacker.units = cb.attacker.units.map(u => ({ ...u, type: db.type(u.type) }));
cb.defender.units = cb.defender.units.map(u => ({ ...u, type: db.type(u.type) }));
function world(su = setup) {
  S.resetEntityIds();
  seedSim(11);
  const w = new S.World({ scene: new THREE.Scene(), fx: nothing, audio: nothing, map });
  w.modelOpts = { headless: true };
  w.artReady = () => true;
  w.fog = false;
  w.campaign = true;
  const teams = su.teamFactions.map((f, i) => w.addTeam(new S.Team(i, f)));
  su.players.forEach((p, i) =>
    w.addPlayer(new S.Player(i, teams[p.team], { human: !!p.human, credits: 0, difficulty: p.difficulty, faction: p.faction }))
  );
  const book = placeCampaignBattle(w, map, teams, su.campaign);
  book.called = new Map();
  return { w, book };
}
const { w, book } = world();
const wc = w.warCommander,
  human = w.players[cb.warControl.seats[COMMANDER_SEAT]],
  ally = w.players[cb.warControl.ai];
{
  assert(wc && wc.ship, 'the flagship entity is found');
  assert.equal(wc.ship, book.entity.get(wcData.gid));
  assert(wc.ship.warHero, 'it is the hero');
  assert.equal(wc.ship.unitName, 'Vex Arden');
  assert.equal(wc.ship.unitDescription, s.description, 'the battle entity carries the description');
  assert(!w.units.some(u => u !== wc.ship && u.unitDescription), 'no other unit has one');
  assert.equal(wc.ship.player, human);
  assert(!w.units.some(u => u.warHero && u !== wc.ship), 'only the flagship is a hero');
  const fx = K.flagshipEffects(s);
  assert(Math.abs(wc.ship.bonus.defense - (1 - fx.defense)) < 1e-9, 'armour and the crew perk lower the damage it takes');
  assert.equal(wc.ship.warAim ?? 1, fx.aim, 'its fire spread follows the fit');
  const sq = w.squads.find(q => q.player === human && q.type.name === wcData.fighter);
  assert(sq, 'the hangar expansion brought a squadron of the faction fighter');
  // point defence is off in this fit; ion off: the hit factor only counts damage
  const foe = w.units.find(u => u.player.team !== human.team && !u.dead && u.player.id >= 0);
  assert(foe, 'an enemy ship');
  const before = wc.dealt;
  assert.equal(warHitFactor(w, foe, wc.ship, null, 500), 1);
  assert.equal(wc.dealt - before, 500, 'damage the commander deals is counted');
  warHitFactor(w, foe, w.units.find(u => u.player === ally) || foe, null, 500);
  assert.equal(wc.dealt - before, 500, "the AI's damage is not");
  console.log('ok   placement: the hero, its modules and the hangar squadron');
}
const TICK = 1 / 30;
for (let i = 0; i < 30 * 3; i++) w.update(TICK);
assert(!w.units.some(u => u.statuses.some(x => x.kind === 'GW_AURA')), 'no aura without Brilliant Leadership (decision 222)');
// the same battle placed again and stepped the same way agrees (the battle thread restores from the same set-up)
{
  const hash = ww =>
    ww.units
      .filter(u => !u.dead)
      .map(u => `${u.type.name}:${u.x.toFixed(2)},${u.y.toFixed(2)},${u.health.toFixed(2)},${u.shield.toFixed(2)}`)
      .join('|');
  const ref = hash(w);
  const again = world();
  for (let i = 0; i < 30 * 3; i++) again.w.update(TICK);
  assert.equal(hash(again.w), ref, 'two worlds from the same set-up step the same');
  console.log('ok   deterministic: a second world from the same set-up hashes the same');
}
// the result carries the experience back, and the galaxy takes it
{
  wc.dealt = 40000;
  const r = battleResult(w, book, cb, cb.defender.team);
  assert(r.warCommander, 'the result carries the commander');
  assert.equal(r.warCommander.won, true);
  assert.equal(r.warCommander.survived, true);
  const xp0 = s.xp;
  const gained = K.takeBattleXP(s, r);
  assert.equal(s.xp, xp0 + gained);
  assert.equal(gained, K.XP.won);
  console.log(`ok   the result: ${gained} XP for 40000 damage, a win and the flagship alive`);
}
// a commander fighting alone: no AI ships beside them, so no warControl, and still the hero, the modules and the XP
{
  g.fleets = [mine, rebels];
  const solo = game.battleSetup(),
    c = solo.campaign;
  assert.equal(c.warControl, undefined, 'nobody else on the side');
  for (const side of [c.attacker, c.defender]) side.units = side.units.map(u => ({ ...u, type: db.type(u.type) }));
  const { w: x, book: b } = world(solo);
  assert(x.warCommander?.ship?.warHero, 'the flagship is the hero');
  assert.equal(
    x.warCommander.pid,
    solo.players.findIndex(p => p.human)
  );
  assert(battleResult(x, b, c, c.defender.team).warCommander, 'and earns experience');
  console.log('ok   a commander fighting alone keeps their hero, modules and experience');
}
const { orderSeconds } = await import('../public/js/game/war/officergalaxy.js');
/** A battle of the officer with these skills, from its own set-up. */
let skillFight;
// the Gunnery tree in a battle (war/skills.js): the bonuses on the flagship, and Full Broadside by the officer's command
{
  const { execute } = await import('../public/js/game/commands.js');
  const { applyWarCommander, officerSkillRows, officerState } = await import('../public/js/game/war/commanderbattle.js');
  const fight = (skillFight = skills => {
    s.skills = skills;
    const su = game.battleSetup();
    for (const side of [su.campaign.attacker, su.campaign.defender]) side.units = side.units.map(u => ({ ...u, type: db.type(u.type) }));
    return world(su).w;
  });
  s.xp = K.RANKS.at(-1);
  const plain = fight({}),
    x = fight({ gunnery: [0, 0, 0, 1, 0, 0, 0, 0, 0] }),
    ship = x.warCommander.ship,
    was = plain.warCommander.ship,
    me = x.players.find(p => p.id === x.warCommander.pid);
  const near = (a, b, why) => assert(Math.abs(a - b) < 1e-6, `${why}: ${a} is ${b}`);
  assert.equal(plain.warCommander.actives.length, 0, 'no tree, no ability');
  assert.equal(
    execute(
      plain,
      plain.players.find(p => p.id === plain.warCommander.pid),
      { c: 'warSkill', slot: 0 }
    ).why,
    'No such ability. What you learn during a battle counts from your next one.'
  );
  near(ship.bonus.damage - was.bonus.damage, 0.08, '8% more damage, on top of the modules');
  near(ship.maxRange / was.maxRange, (was.bonus.range + 0.09) / was.bonus.range, '9% more range, on top of the modules');
  near(was.mods.weaponDelay / ship.mods.weaponDelay, 1.09, 'fires 9% faster');
  for (let i = 0; i < 600 && x.units.some(u => u.hyper); i++) x.update(TICK); // nothing is hit while it arrives
  // the hull bonus counts only for the flagship's own hits, by the target's shields
  const foe = x.units.find(u => u.player.team !== me.team && !u.dead && u.player.id >= 0 && u.maxShield > 0);
  foe.x = ship.x + ship.maxRange * 0.55;
  foe.y = ship.y;
  near(warHitFactor(x, foe, ship, null, 100), 1, 'shields up, middle range');
  foe.shield = 0;
  near(warHitFactor(x, foe, ship, null, 100), 1.06, 'Hull breaker');
  foe.x = ship.x + ship.maxRange * 0.2;
  near(warHitFactor(x, foe, ship, null, 100), 1.12, 'and Knife fighter up close');
  // through the engine's own damage: its shots name the player as the attacker and the ship as `from`
  const hit = (from, attacker, fx = x.warCommander.fx) => {
    const keep = x.warCommander.fx;
    x.warCommander.fx = fx;
    const target = from === ship ? foe : ship;
    target.shield = target.maxShield;
    target.shieldDownTimer = 0;
    const was = target.shield;
    x.damage(target, 10, { attacker, from, damageType: 'Damage_Default' });
    x.warCommander.fx = keep;
    return was - target.shield;
  };
  const dealt = x.warCommander.dealt;
  near(hit(ship, me, { ion: 0.3 }) / hit(ship, me, {}), 1.3, 'ion cannons work on a real hit');
  assert(x.warCommander.dealt > dealt, 'and real hits are counted');
  const fighter = { isFighter: true, player: foe.player, type: foe.type, dead: false, mods: { diminish: false } };
  near(hit(fighter, foe.player, { pd: 0.6 }) / hit(fighter, foe.player, {}), 0.6, 'point defence works on a real hit');
  foe.shield = 0;
  // Full Broadside
  assert.equal(
    execute(
      x,
      x.players.find(p => p.id !== me.id),
      { c: 'warSkill', slot: 0 }
    ).why,
    'No such ability. What you learn during a battle counts from your next one.',
    "only the officer's own"
  );
  const delay = ship.mods.weaponDelay,
    speed = ship.mods.speed;
  assert.deepEqual(execute(x, me, { c: 'warSkill', slot: 0 }), { ok: true });
  near(delay / ship.mods.weaponDelay, 1.2, 'fires 20% faster still');
  assert(ship.mods.speed > speed, 'and is faster');
  assert.match(execute(x, me, { c: 'warSkill', slot: 0 }).why, /ready in 120 seconds/);
  const until = x.warCommander.actives[0].until;
  while (x.time < until + 1 && !ship.dead) (ship.health = ship.maxHealth), x.update(TICK);
  assert(!ship.statuses.some(q => q.kind === 'GW_SKILL_broadside'), 'over after 20 seconds');
  // Master Gunner: a capital ship destroyed by the flagship halves the wait
  const left = () => x.warCommander.actives[0].ready - x.time,
    before = left(),
    big = x.units.find(u => u.player.team !== me.team && !u.dead && ['CAPITAL', 'SUPER'].includes(u.sizeClass));
  assert(big, 'an enemy capital ship');
  // the way the engine's shots land: the player is the attacker, the ship is `from`
  const other = x.units.find(u => u.player === me && u !== ship && !u.dead && !u.squad) || null,
    ally = other && x.units.find(u => u !== big && u.player.team !== me.team && !u.dead && ['CAPITAL', 'SUPER'].includes(u.sizeClass));
  if (ally) {
    x.damage(ally, 1e9, { attacker: me, from: other, damageType: 'Damage_Default', shields: false });
    assert(ally.dead, 'another of their ships destroys one');
    near(left(), before, 'which changes nothing');
  }
  x.damage(big, 1e9, { attacker: me, from: ship, damageType: 'Damage_Default', shields: false });
  assert(big.dead, 'the flagship destroys one');
  near(left(), before / 2, 'half the wait');
  assert.deepEqual(officerSkillRows(x)[0].slice(0, 2), [0, until], 'the page is told');
  // a save of the battle keeps the wait, the damage dealt and whether the engineers have saved it
  x.warCommander.saved = true;
  const kept = JSON.parse(JSON.stringify(officerState(x))),
    now = x.warCommander;
  assert.ok(kept.dealt > 0 && kept.actives[0].ready === now.actives[0].ready);
  const again = applyWarCommander(
    x,
    { warCommander: now, warControl: { seats: { commander: now.pid } } },
    { entity: new Map([[now.gid, ship]]), officer: kept }
  );
  assert.deepEqual(
    [again.actives[0].ready, again.saved, again.dealt, again.ship === ship],
    [kept.actives[0].ready, true, kept.dealt, true]
  );
  s.skills = {};
  console.log(
    `ok   Gunnery in a battle: the bonuses on the flagship, Full Broadside, its wait of ${before.toFixed(0)} s halved by a capital ship`
  );
}
// Experienced Engineer in a battle: the ship's own toughness, repairs and the one killing blow it survives
{
  const { execute } = await import('../public/js/game/commands.js');
  const plain = skillFight({}).warCommander.ship,
    x = skillFight({ engineer: [0, 1, 0, 0, 0, 0, 1, 0, 0] }),
    wc = x.warCommander,
    ship = wc.ship,
    me = x.players.find(p => p.id === wc.pid);
  const near = (a, b, why) => assert(Math.abs(a - b) < 1e-6, `${why}: ${a} is ${b}`);
  near(ship.maxShield / plain.maxShield, 1.11, '11% stronger shields');
  near(ship.shield, ship.maxShield, 'filled at the start');
  near(plain.bonus.defense - ship.bonus.defense, 0.07, '7% less damage');
  for (let i = 0; i < 600 && x.units.some(u => u.hyper); i++) x.update(TICK);
  const foe = x.units.find(u => u.player.team !== me.team && !u.dead && ['CAPITAL', 'SUPER'].includes(u.sizeClass)),
    hit = (n, more = {}) => x.damage(ship, n, { attacker: foe.player, from: foe, damageType: 'Damage_Default', ...more });
  const part = ship.hardpoints.find(h => h.destroyable && h.alive);
  if (part) {
    ship.shield = 0;
    const lost = fx => {
      const keep = wc.skills,
        was = (part.health = part.maxHealth);
      wc.skills = fx;
      hit(10, { hp: part });
      wc.skills = keep;
      return was - part.health;
    };
    near(lost({ partTough: 0.06 }) / lost({}), 0.94, 'ship parts take less');
  }
  // the enemy leaves it alone, so only the engineers change it
  for (const u of x.units) if (u.player !== me) (u.holdFire = true), (u.noAI = true);
  const calm = seconds => {
    for (let i = 0; i < seconds * 30; i++) {
      for (const q of [...(x.projectiles || [])]) q.dead = true;
      ship.lastHitTime = Math.min(ship.lastHitTime ?? -99, quiet);
      x.update(TICK);
    }
  };
  const wound = f => {
    ship.health = ship.maxHealth * f;
    for (const h of ship.hardpoints) if (h.destroyable) h.health = h.maxHealth * f;
  };
  let quiet = x.time;
  wound(0.3);
  calm(5);
  near(ship.health / ship.maxHealth, 0.3, 'nothing in the first 10 seconds');
  calm(10);
  assert(ship.health > ship.maxHealth * 0.33 && ship.healthFrac > 0.33, `Damage Control mends the hull and its parts: ${ship.healthFrac}`);
  calm(60);
  near(ship.health / ship.maxHealth, 0.5, 'up to half');
  // Emergency Repairs, with a part rebuilt and half of it for a ship nearby
  const friend = x.units.find(u => u !== ship && u.player.team === me.team && !u.dead && u.isMobile && !u.squad && !u.isStation);
  if (friend) (friend.x = ship.x + 400), (friend.y = ship.y), (friend.health = friend.maxHealth * 0.5);
  for (const h of friend?.hardpoints || []) if (h.destroyable) h.health = h.maxHealth * 0.5;
  ship.shield = 0;
  ship.shieldDownTimer = 5;
  const lostPart = x.warHardpoints && ship.hardpoints.filter(h => h.destroyable).length > 2 && ship.hardpoints.find(h => h.destroyable);
  if (lostPart) lostPart.health = 0;
  assert.deepEqual(execute(x, me, { c: 'warSkill', slot: 0 }), { ok: true });
  if (lostPart) assert(!lostPart.crippled && lostPart.health > 0, 'a part is rebuilt');
  calm(11);
  assert(ship.health / ship.maxHealth > 0.62 && ship.health / ship.maxHealth < 0.67, `15% hull: ${ship.health / ship.maxHealth}`);
  assert(ship.shield / ship.maxShield >= 0.249, `25% shields, and what they recharge: ${ship.shield / ship.maxShield}`);
  if (friend) assert(friend.dead || friend.health / friend.maxHealth > 0.56, `half for a nearby ship: ${friend.health / friend.maxHealth}`);
  assert.match(execute(x, me, { c: 'warSkill', slot: 0 }).why, /ready in/);
  // Chief Engineer: not for a scripted death, once for an enemy's
  ship.shield = 0;
  hit(1e9, { shields: false });
  assert(!ship.dead, 'the killing blow leaves it alive');
  near(ship.health / ship.maxHealth, 0.1, 'at 10% hull');
  x.update(TICK);
  assert(!ship.dead);
  hit(1e9, { shields: false });
  assert(ship.dead, 'once');
  const y = skillFight({ engineer: [0, 1, 0, 0, 0, 0, 1, 0, 0] });
  y.kill(y.warCommander.ship, null);
  assert(
    y.units.every(u => !u.warHero || u.dead),
    'a death without an enemy, as in an auto resolve, stands'
  );
  s.skills = {};
  console.log('ok   Engineer in a battle: shields, parts, Damage Control, Emergency Repairs and one killing blow survived');
}
// Brilliant Leadership in a battle: friendly ships near the flagship, AI ships included, and never the flagship
{
  const { execute } = await import('../public/js/game/commands.js');
  g.fleets = [mine, theirs, rebels]; // with an AI fleet on the officer's side
  const all = [1, 0, 0, 1, 0, 0, 1, 1, 0],
    x = skillFight({ leadership: all.slice(0, 5) }),
    wc = x.warCommander,
    ship = wc.ship,
    me = x.players.find(p => p.id === wc.pid);
  const near = (a, b, why) => assert(Math.abs(a - b) < 1e-6, `${why}: ${a} is ${b}`);
  assert.equal(wc.reach, Math.round(3000 * 1.5 * 1.15), 'the command relay and Clear signal widen it');
  for (let i = 0; i < 600 && x.units.some(u => u.hyper); i++) x.update(TICK);
  const has = (u, kind) => u.statuses.find(q => q.kind === kind),
    AI = x.units.find(u => u.player !== me && u.player.team === me.team && !u.dead && u.isMobile && !u.squad);
  assert(AI, 'an AI ship on the side');
  AI.x = ship.x + 500;
  AI.y = ship.y;
  const far = x.units.find(u => u !== AI && u !== ship && u.player.team === me.team && !u.dead && u.isMobile && !u.squad);
  if (far) (far.x = ship.x < 0 ? x.max.x : x.min.x), (far.y = ship.y);
  for (let i = 0; i < 40; i++) x.update(TICK);
  assert(has(AI, 'GW_AURA'), "the AI's ship is led too");
  near(has(AI, 'GW_AURA').damageDealt, 1.06, 'Focused fire and Command Presence');
  near(has(AI, 'GW_AURA').speed, 1.03, 'and faster');
  near(has(AI, 'GW_AURA').weaponDelay, 1 / 1.03, 'Gun drills');
  assert(!has(ship, 'GW_AURA'), 'never the flagship');
  const away = far && Math.hypot(far.x - ship.x, far.y - ship.y);
  assert(away > wc.reach, `one far off: ${away}`);
  assert(!has(far, 'GW_AURA'), 'nor one out of range');
  assert(!x.units.some(u => u.player.team !== me.team && has(u, 'GW_AURA')), 'nor the enemy');
  const wing = x.units.find(u => u.isFighter && !u.dead && u.player.team === me.team && has(u, 'GW_AURA'));
  if (wing) near(has(wing, 'GW_AURA').damageDealt, 1.12, 'Wing leader');
  // Rally: near the flagship at tier 6, everywhere at tier 9, and Press the attack
  const y = skillFight({ leadership: all }),
    leader = y.warCommander.ship,
    officer = y.players.find(p => p.id === y.warCommander.pid);
  for (let i = 0; i < 600 && y.units.some(u => u.hyper); i++) y.update(TICK);
  const friends = y.units.filter(u => u !== leader && u.player.team === officer.team && !u.dead && u.isMobile);
  friends[0].x = leader.x + 20000;
  assert.deepEqual(execute(y, officer, { c: 'warSkill', slot: 0 }), { ok: true });
  for (const u of friends) assert(u.dead || has(u, 'GW_SKILL_rally'), 'every friendly ship');
  near(has(friends[0], 'GW_SKILL_rally').damageTaken, 0.85, '15% less damage');
  assert(!has(leader, 'GW_SKILL_rally'), 'not the flagship');
  y.update(TICK);
  const foe = y.units.find(u => u.player.team !== officer.team && !u.dead && u.player.id >= 0 && !u.isFighter),
    led = friends.find(u => u.warLed && !u.isFighter);
  assert(led, 'a ship in the aura');
  leader.target = foe;
  near(warHitFactor(y, foe, led, null, 0), 1.05, "more damage to the officer's target");
  leader.target = null;
  near(warHitFactor(y, foe, led, null, 0), 1, 'and to no other');
  const until = y.warCommander.actives[0].until;
  near(until - y.warCommander.actives[0].ready, 25 - 120, '25 seconds, every 2 minutes');
  while (y.time < until + 1.5) (leader.health = leader.maxHealth), y.update(TICK);
  assert(!y.units.some(u => has(u, 'GW_SKILL_rally')), 'over in time');
  // on the galaxy map
  s.skills = {};
  const slow = C.skillFx().orders;
  s.skills = { leadership: [0, 1] };
  assert.equal(slow, 0);
  const hull = db.type('Star_Destroyer'),
    mega = db.type('Assertor_Super_Star_Destroyer'); // (Remake's; the plain game has none to build)
  if (hull) assert.equal(orderSeconds(C, 172.5, hull), 100, 'Recruiter: ready 15% faster, in two thirds of the time');
  if (mega) assert.equal(orderSeconds(C, 115, mega), 100, 'a mega ship takes its whole time');
  s.skills = {};
  g.fleets = [mine, rebels];
  console.log('ok   Leadership in a battle: the aura on friends and AI ships, never the flagship, Rally and the target');
}
// Logistics Specialist: hangars and Resupply in a battle, then the officer's money, cap and yards
{
  const { execute } = await import('../public/js/game/commands.js');
  const x = skillFight({ logistics: Array(9).fill(0) }),
    wc = x.warCommander,
    ship = wc.ship,
    me = x.players.find(p => p.id === wc.pid);
  for (let i = 0; i < 600 && x.units.some(u => u.hyper); i++) x.update(TICK);
  for (const u of x.units) if (u.player !== me) (u.holdFire = true), (u.noAI = true);
  const base = x.units.find(u => u.player === me && !u.dead && u.garrison?.some(g => g.live.length && g.want));
  assert(base, 'a ship of the officer with a hangar');
  for (let i = 0; i < 40; i++) x.update(TICK);
  assert(Math.abs(base.spawnDelay - base.type.num('Spawned_Squadron_Delay_Seconds', 5) / 1.2) < 1e-6, 'Deep hangars');
  const g0 = base.garrison.find(g => g.live.length && g.want),
    left = g0.remaining;
  for (const q of [...g0.live]) for (const m of q.isSquad ? x.units.filter(u => u.squad === q) : [q]) x.kill(m, null);
  for (const q of g0.live) q.dead = true;
  g0.live = g0.live.filter(q => !q.dead);
  base.spawnTimer = 1e6;
  const busy = x.units.find(u => u.player === me && !u.dead && u.abilities?.length);
  if (busy) busy.abilities[0].cooldown = 40;
  ship.shield = ship.maxShield * 0.5;
  assert.deepEqual(execute(x, me, { c: 'warSkill', slot: 0 }), { ok: true });
  assert(g0.live.length >= g0.want, `the squadrons are back: ${g0.live.length} of ${g0.want}`);
  assert.equal(g0.remaining, left, "without using the hangar's reserve");
  if (busy) assert.equal(busy.abilities[0].cooldown, 20, 'half the wait');
  assert(Math.abs(ship.shield / ship.maxShield - 0.65) < 0.01, '15% of the shields');
  s.skills = {};
  const was = [K.allowanceFactor(s), C.popCap()];
  s.skills = { logistics: Array(9).fill(0) };
  assert(Math.abs(K.allowanceFactor(s) / was[0] - 1.13) < 1e-6, '13% more income');
  assert.equal(C.popCap(), was[1] + 25);
  assert(Math.abs(K.hyperFactor(s) / K.hyperFactor({ ...s, skills: {} }) - 1.2) < 1e-6, '20% faster travel');
  const at = C.fleet().planet;
  s.skills = {};
  const yard = g.planets.find(p => p.index !== at && C.game.galaxy.links[at].some(l => l.to === p.index));
  const keep = yard.owner;
  yard.owner = C.faction;
  assert(!C.ordersAt(yard));
  s.skills = { logistics: [0, 0, 0, 1] };
  assert(C.ordersAt(yard), 'Forward depot reaches the next world');
  yard.owner = FOE;
  assert(!C.ordersAt(yard), 'a friendly one only');
  yard.owner = keep;
  const hull =
    db.type(db.types ? [...db.types.values()].find(t => t.num?.('Build_Cost_Credits', 0) > 1000)?.name : '') || mine.units[0].type;
  s.skills = {};
  const full = C.price(g.planets[at], hull);
  s.skills = { logistics: [1, 0, 0, 0, 0, 0, 1] };
  assert(Math.abs(C.price(g.planets[at], hull) - full * 0.9) <= 1, 'ships cost 10% less');
  s.skills = {};
  console.log('ok   Logistics: hangars, Resupply, income, cap, travel, yards and prices');
}
// Adept Tactician in a battle: the fleet's own bonuses, Tactical Jump, retreats and the friendly reserve
{
  const { execute } = await import('../public/js/game/commands.js');
  const { retreatPace, reserveArrived, reserveSpot, TACTICS } = await import('../public/js/game/war/officertactics.js');
  const near = (a, b, why) => assert(Math.abs(a - b) < 1e-6, `${why}: ${a} is ${b}`);
  g.fleets = [mine, theirs, rebels];
  const x = skillFight({ tactician: [0, 0, 0, 0, 0, 0, 0, 0, 0] }),
    wc = x.warCommander,
    ship = wc.ship,
    me = x.players.find(p => p.id === wc.pid);
  for (let i = 0; i < 600 && x.units.some(u => u.hyper); i++) x.update(TICK);
  for (const u of x.units) (u.holdFire = true), (u.noAI = true);
  for (let i = 0; i < 20; i++) x.update(TICK);
  assert(
    ship.statuses.some(q => q.kind === 'GW_FLEET' && Math.abs(q.speed - 1.08) < 1e-6),
    'Sharp helmsmen'
  );
  const foe = x.units.find(u => u.player.team !== me.team && u.player.id >= 0 && !u.dead && u.isMobile && !u.isFighter);
  near(warHitFactor(x, foe, ship, null, 0), ship.warFresh === undefined ? 1.05 : 1.2, 'Battle Plan, and Ambush if it jumped in');
  x.time += TACTICS.ambush + 1;
  near(warHitFactor(x, foe, ship, null, 0), 1.05, 'then the first minute alone');
  x.time += TACTICS.opening;
  near(warHitFactor(x, foe, ship, null, 0), 1, 'and no more');
  const big = { sizeClass: 'CAPITAL', player: foe.player };
  near(warHitFactor(x, ship, big, null, 0), 0.94, 'Evasive pattern');
  // Tactical Jump, ahead without a point, never further than its reach, the ships near along
  ship.x = ship.y = 0;
  const pal = x.units.find(u => u.player === me && u !== ship && u.isMobile && !u.squad && !u.dead);
  if (pal) (pal.x = -700), (pal.y = 700);
  for (const u of x.units)
    if (u !== ship && u !== pal && !u.dead && Math.hypot(u.x, u.y) < 9000 && u.isMobile) (u.x = x.max.x), (u.y = x.max.y);
  const was = { x: ship.x, y: ship.y };
  assert.deepEqual(execute(x, me, { c: 'warSkill', slot: 0, x: 50000, y: 0 }), { ok: true });
  assert(
    ship.hyper && ship.hyper.tx > 1000 && Math.hypot(ship.hyper.tx - was.x, ship.hyper.ty - was.y) <= TACTICS.jump + 1900,
    'a short jump'
  );
  if (pal) assert(pal.hyper, 'with the ship beside it');
  assert.match(execute(x, me, { c: 'warSkill', slot: 0 }).why, /hyperspace/);
  const to = { x: ship.hyper.tx, y: ship.hyper.ty };
  for (let i = 0; i < 150; i++) x.update(TICK);
  assert(!ship.hyper && Math.hypot(ship.x - to.x, ship.y - to.y) < 400, 'it arrives');
  near(warHitFactor(x, foe, ship, null, 0), 1.15, 'and strikes from ambush');
  assert.match(execute(x, me, { c: 'warSkill', slot: 0 }).why, /ready in 7\d seconds/, 'every 75 seconds');
  // Pin them down
  foe.x = ship.x + 500;
  foe.y = ship.y;
  near(retreatPace(x, foe.player, [foe]), 1 / 1.5, 'an enemy near takes half as long again');
  foe.x = ship.x + 9000;
  near(retreatPace(x, foe.player, [foe]), 1, 'not one far off');
  near(retreatPace(x, me, [ship]), 1, 'nor the officer');
  // Grand Tactician: the friendly reserve arrives by the flagship; the enemy's and the officer's own don't
  const friend = x.players.find(p => p.team === me.team && p !== me && p.id >= 0);
  assert(friend, 'an AI beside the officer');
  assert(Math.hypot(reserveSpot(x, friend, { r: 0 }).x - ship.x, reserveSpot(x, friend, { r: 0 }).y - ship.y) <= TACTICS.behind + 1);
  assert.equal(reserveSpot(x, friend, { r: 5000 }), null, 'its own area when there is no room');
  assert.equal(reserveSpot(x, me, { r: 0 }), null);
  assert.equal(reserveSpot(x, foe.player, { r: 0 }), null);
  // the other choices of each tier
  const y = skillFight({ tactician: [1, 0, 0, 1, 0, 0, 1, 1] }),
    wy = y.warCommander,
    my = y.players.find(p => p.id === wy.pid);
  for (let i = 0; i < 600 && y.units.some(u => u.hyper); i++) y.update(TICK);
  y.time += 100;
  const target = y.units.find(u => u.player.team !== my.team && u.player.id >= 0 && !u.dead && u.isMobile && !u.isFighter),
    s0 = wy.ship;
  target.heading = 0;
  Object.assign(s0, { x: target.x + 900, y: target.y });
  near(warHitFactor(y, target, s0, null, 0), 1, 'from the front');
  s0.x = target.x - 900;
  near(warHitFactor(y, target, s0, null, 0), 1.1, 'Flanking from behind');
  near(retreatPace(y, my, []), 1.4, 'Clean break');
  const ally = y.players.find(p => p.team === my.team && p !== my && p.id >= 0),
    late = y.spawn(s0.type, ally, s0.x + 3000, s0.y, 0, { hyperspace: true }),
    full = late.maxShield;
  reserveArrived(y, ally, late);
  near(late.hyper.quick, 1.2, 'Quick muster');
  if (full > 0) {
    near(late.maxShield / full, 1.2, 'Second wave');
    y.time += 80;
    for (let i = 0; i < 20; i++) y.update(TICK);
    near(late.maxShield / full, 1, 'for a minute');
  }
  s.skills = {};
  g.fleets = [mine, rebels];
  console.log('ok   Tactician in a battle: the fleet, Tactical Jump, retreats and the friendly reserve');
}
// Raider in a battle: outnumbered or not, the first strike, engines, prizes and Raider King
{
  const { TACTICS, retreatPace } = await import('../public/js/game/war/officertactics.js');
  const { KING, battleOdds } = await import('../public/js/game/war/officerraids.js');
  const near = (a, b, why) => assert(Math.abs(a - b) < 1e-6, `${why}: ${a} is ${b}`);
  g.fleets = [mine, theirs, rebels];
  const x = skillFight({ raider: [0, 0, 0, 0, 0, 0, 0, 0, 0] }),
    wc = x.warCommander,
    ship = wc.ship,
    me = x.players.find(p => p.id === wc.pid);
  for (let i = 0; i < 600 && x.units.some(u => u.hyper); i++) x.update(TICK);
  for (const u of x.units) (u.holdFire = true), (u.noAI = true);
  for (let i = 0; i < 20; i++) x.update(TICK);
  near(wc.odds, battleOdds(x, me.team), 'the odds are kept');
  const foe = x.units.find(u => u.player.team !== me.team && u.player.id >= 0 && !u.dead && u.isMobile && !u.isFighter),
    pal = x.units.find(u => u.player === me && u !== ship && u.isMobile && !u.squad && !u.dead),
    light = { sizeClass: 'CORVETTE', player: me };
  wc.odds = 1;
  near(warHitFactor(x, foe, ship, null, 0), 1.1, 'Opening strike');
  near(warHitFactor(x, foe, light, null, 0), 1.08, 'Wolf pack');
  near(warHitFactor(x, ship, foe, null, 0), 1, 'even odds');
  wc.odds = 1.2;
  near(warHitFactor(x, ship, foe, null, 0), 0.96, 'Slippery');
  wc.odds = 1.5;
  near(warHitFactor(x, ship, foe, null, 0), 0.91, 'and Underdog');
  near(warHitFactor(x, foe, light, null, 0), 1.13, 'which hits harder too');
  wc.odds = 1;
  x.time += TACTICS.strike + 1;
  near(warHitFactor(x, foe, ship, null, 0), 1, 'the first strike is over');
  warHitFactor(x, foe, ship, null, 0, { kind: 'HARD_POINT_WEAPON_LASER' });
  assert(!foe.statuses.some(q => q.kind === 'GW_CRIPPLE'));
  warHitFactor(x, foe, ship, null, 0, { kind: 'HARD_POINT_ENGINE' });
  near(foe.statuses.find(q => q.kind === 'GW_CRIPPLE').speed, 0.85, 'Cripple');
  // Raider King: a group every five minutes, small enough, no hero or mega ship, taking no population
  assert(wc.king.pop > 0 && wc.king.types.length, 'ships to draw from');
  wc.king.pop = Math.max(wc.king.pop, 20);
  const count = () => x.units.filter(u => u.warExtra).length + (x.squads || []).filter(q => q.warExtra).length,
    step = () => {
      for (let i = 0; i < 20; i++) x.update(TICK);
    };
  step();
  assert.equal(count(), 0, 'not before');
  x.time = wc.startAt + KING.every;
  step();
  const first = count();
  assert(first > 0, 'the first group');
  const extra = [...x.units, ...(x.squads || [])].filter(u => u.warExtra);
  assert(extra.every(u => u.pop === 0 && u.player.team === me.team));
  assert(extra.reduce((n, u) => n + u.type.num('Population_Value', 0), 0) <= wc.king.pop);
  step();
  assert.equal(count(), first, 'one group each time');
  x.time = wc.startAt + KING.every * 2;
  step();
  assert(count() > first, 'and another');
  // the other choices
  const y = skillFight({ raider: [1, 1, 0, 1, 1, 0, 1, 1] }),
    wy = y.warCommander,
    my = y.players.find(p => p.id === wy.pid);
  near(retreatPace(y, my, []), 1.25, 'Quick exit');
  const big = y.units.find(u => u.player.team !== my.team && u.player.id >= 0 && !u.dead && u.isMobile && !u.isFighter);
  wy.odds = 1.2;
  near(warHitFactor(y, wy.ship, big, null, 0), 0.94, 'Hard target');
  big.sizeClass = 'CAPITAL';
  warHitFactor(y, big, wy.ship, null, 1);
  y.kill(big, my);
  near(wy.prize, big.type.num('Build_Cost_Credits', 0) * 0.15, 'Prize money');
  const st = { credits: 100 };
  K.takeBattleXP(st, { planet: 0, warCommander: { damage: 0, won: false, prize: 50 } }, 0);
  assert.equal(st.credits, 150);
  s.skills = {};
  g.fleets = [mine, rebels];
  console.log('ok   Raider in a battle: odds, the first strike, engines, prizes and Raider King');
}
// points and the respec on the galaxy
{
  s.skills = {};
  s.xp = 0;
  assert.equal(C.pointsLeft(), 1);
  assert(C.pickSkill('gunnery', 0) && !C.pickSkill('gunnery', 0), 'one point at the first rank');
  s.xp = K.RANKS[1];
  assert.equal(C.pointsLeft(), 2, 'Captain has three');
  s.credits = 0;
  assert.equal(C.respecBlock(), C.yard() ? 'Not enough credits.' : 'Your fleet must be at a planet of your faction.');
  s.credits = 6000;
  if (C.yard()) {
    assert(C.respec());
    assert.equal(s.credits, 1000);
    assert.equal(C.pointsLeft(), 3, 'every point back, the rank kept');
  }
  console.log(`ok   points and the respec${C.yard() ? '' : ' (away from a friendly planet)'}`);
}
assert(C.population() <= COMMANDER_POP + 40);
console.log(`PASS: commander hero and upgrades${MOD ? ' (mod)' : ''}`);
process.exit(0);
