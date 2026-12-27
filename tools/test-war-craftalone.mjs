// Galactic War fork (GPL-3.0-or-later): a side with nothing but squadrons left gives the battle up (war/arrivals.js warCraftAlone, DESIGN.md
// §6 decision 376): the computer's do, a hero's craft and a player's own fight on. Skipped without SWR_TEST_MOD.
//
//   SWR_TEST_MOD=<Remake> node tools/test-war-craftalone.mjs
import assert from 'node:assert/strict';

const mod = process.env.SWR_TEST_MOD;
if (!mod) {
  console.log('PASS: war craft alone (skipped: no SWR_TEST_MOD)');
  process.exit(0);
}
const { loadEngine, gamePath } = await import('../war/headless.mjs');
const { stageWarBattle, hostBattle } = await import('../war/battlehost.mjs');
const { spaceVictoryRelevant } = await import('../public/js/game/sim.js');
const { db, GalacticGame, startingGalaxy, data } = await loadEngine(gamePath(), mod);
const campaign = [...data.campaigns.values()].find(c => c.list('Locations').length > 20 && !/sandbox/i.test(c.name)),
  galaxy = startingGalaxy(data, campaign);
galaxy.warSandbox = {};
galaxy.warNoGround = true;
for (const p of galaxy.players) if (p.faction === 'Empire') p.ai = 'SandboxHuman';
const game = Object.setPrototypeOf(
  {
    galaxy,
    me: 'Empire',
    setup: { difficulty: 'medium' },
    data,
    story: null,
    victory: { superweaponBattle() {}, tacticalDeaths() {} },
    battles: { retreat() {} },
    autoResolveFor: () => ({ allowed: true }),
    battleStoryPlots: () => [],
    galacticPerceptions: () => ({}),
    viewSnap: () => ({}),
    view: { x: 0, y: 0 },
    cam: { pull: 0 }
  },
  GalacticGame.prototype
);

const { CRAFT_BACK, CRAFT_WAIT, STATION_WAIT, isCraft, warGivesUpIn, warCraftAlone } = await import('../public/js/game/war/arrivals.js');
const wings = db.type('U_Wing_Squadron_GSO_IN');
const planet = galaxy.planets.find(p => !p.background && p.type.str('Space_Tactical_Map').trim());
await stageWarBattle({
  game,
  db,
  planet,
  me: 'Empire',
  foe: 'RebelAlliance',
  mine: Array(3).fill(db.type('Star_Destroyer')),
  enemies: [...Array(2).fill(db.type('Nebula_Star_Destroyer_RA')), wings, wings]
});
planet.orbitalStructures = [];
const setup = JSON.parse(JSON.stringify(game.battleSetup()));
const host = await hostBattle(setup, { seed: 3, port: 0, log() {}, realtime: false }),
  w = host.world,
  rebel = w.players.find(p => /rebel/i.test(p.factionName)),
  team = rebel.team;
w.fog = false;
for (let s = 0; s < 25 * 30; s++) host.step(1);
const own = () => w.squads.filter(q => !q.dead && q.player === rebel && q.fighters.some(f => spaceVictoryRelevant(f.type)));
assert.ok(own().length, 'their own squadrons are in');
assert.equal(warCraftAlone(w, team), false, 'not while they have ships');
// their ships are gone; the squadrons are kept from harm, as the fast ones at Endor nearly were
const keep = () => {
  for (const u of w.units) if (u.player === rebel && !u.dead && !isCraft(u)) w.removeUnit(u);
  for (const q of w.squads) if (q.player === rebel && !q.dead) for (const f of q.fighters) f.health = f.maxHealth;
  rebel.reinforcements = [];
  rebel.aiPool = [];
};
keep();
assert.equal(warCraftAlone(w, team), false, 'not at once');
const from = w.time;
// a player's own, and a hero's, never
rebel.human = true;
w.time += CRAFT_WAIT + 5;
assert.equal(warCraftAlone(w, team), false, "a player's own fight on");
rebel.human = false;
const [q] = own(),
  { type } = q,
  hero =
    [...db.types.values()].find(t => t.bool('Is_Named_Hero') && t.list('Squadron_Units').length) ||
    [...db.types.values()].find(t => t.bool('Is_Named_Hero'));
q.type = hero;
assert.equal(warCraftAlone(w, team), false, "a hero's fight on");
q.type = type;
w.time = from;
assert.equal(warCraftAlone(w, team), false);
w.time += CRAFT_WAIT + 0.01;
assert.equal(warCraftAlone(w, team), true, 'the computer gives it up in time');
// decision 386: with a station they wait longer, not at all while it can beat what attacks it, nor while a ship is on its way
{
  const yard =
      [...db.types.values()].find(t => /^Empire_Star_Base_3$/i.test(t.name)) ||
      [...db.types.values()].find(t => t.num('Base_Level', 0) === 3),
    since = () => w.warCraftSince.get(team),
    st = w.spawn(yard, rebel, 0, 4000, 0),
    [hull, shield] = [st.health, st.shield];
  assert.ok(st.isStation && st.isStructure, 'a station');
  st.health = 1e9;
  assert.equal(warCraftAlone(w, team), false);
  assert.equal(since(), undefined, 'a station stronger than its attackers gives nothing up');
  [st.health, st.shield] = [Math.min(hull, 1000), Math.min(shield, 0)];
  const ship = db.type('Nebula_Star_Destroyer_RA');
  rebel.reinforcements = [ship];
  rebel.aiPool = [{ type: ship }];
  assert.equal(warCraftAlone(w, team), false);
  assert.equal(since(), undefined, 'nor one that has a ship on its way');
  rebel.reinforcements = [];
  rebel.aiPool = [];
  const t0 = w.time;
  assert.equal(warCraftAlone(w, team), false);
  assert.equal(warGivesUpIn(w, team), STATION_WAIT, 'the players are told how long');
  w.time = t0 + STATION_WAIT - 1;
  assert.equal(warCraftAlone(w, team), false);
  assert.ok(!st.dead, 'not before its time');
  w.time = t0 + STATION_WAIT + 0.01;
  warCraftAlone(w, team);
  assert.ok(st.dead, 'its crew blows it up');
  assert.equal(warCraftAlone(w, team), true, 'and the squadrons go with it');
  w.time = t0;
  w.warCraftSince.set(team, from);
}
// decision 385: a ship that comes in meanwhile holds the battle up while it lives, and doesn't start the wait over; a few of them do
{
  const come = n => Array.from({ length: n }, (_, i) => w.spawn(db.type('Nebula_Star_Destroyer_RA'), rebel, i * 900, 0, 0)),
    gone = list => list.forEach(u => w.removeUnit(u));
  const one = come(1);
  assert.ok(one[0], 'a ship came in');
  assert.equal(warCraftAlone(w, team), false, 'not while she lives');
  gone(one);
  assert.equal(warCraftAlone(w, team), true, 'and at once when she is gone');
  const more = come(CRAFT_BACK);
  assert.equal(warCraftAlone(w, team), false);
  gone(more);
  assert.equal(warCraftAlone(w, team), false, 'a side that came back in strength has its whole wait again');
}
w.time = from; // (the battle's own clock knows nothing of the leap)
w.warCraftSince.set(team, from - CRAFT_WAIT);
// (before its fleet AI, which withdraws a losing side by itself, is done)
let s = 0;
for (; s < 20 * 30 && !host.game.over; s++) {
  keep();
  host.step(1);
}
assert.ok(host.game.over, 'the battle is over');
assert.equal(w.winner?.factionName ?? w.winner?.faction ?? 'Empire', 'Empire');
assert.ok(own().length, 'with their squadrons alive: they get away');
console.log(`PASS: war craft alone: only squadrons left, over ${CRAFT_WAIT + Math.round(s / 30)} s later`);
process.exit(0);
