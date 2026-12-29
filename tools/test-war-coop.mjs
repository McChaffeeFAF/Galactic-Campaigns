// Galactic War fork (GPL-3.0-or-later): help for the computer's factions while the players crowd onto one side
// (public/js/game/war/coop.js). The rules on made-up data, then in a headless Remake war with seated commanders.
//
//   SWR_TEST_MOD=<Remake> node tools/test-war-coop.mjs [--off]     --off: with the feature switched off, which has to fail
import assert from 'node:assert/strict';

const mod = process.env.SWR_TEST_MOD;
if (!mod) {
  console.log('PASS: war coop (skipped: no SWR_TEST_MOD)');
  process.exit(0);
}
const { bootWar } = await import('../war/headless.mjs');
const C = await import('../public/js/game/war/coop.js'),
  { COOP } = C;
const OFF = process.argv.includes('--off');
if (OFF) COOP.on = false;
const { SWARM, swarmCap } = await import('../public/js/game/war/battlecontrol.js');
const near = (a, b, what) => assert.ok(Math.abs(a - b) < 1e-9, `${what || ''}: ${a}, not ${b}`);

// ---- how crowded it is, by the players of three sides
const level = (e, r, u) => C.crowding({ EMPIRE: e, REBELALLIANCE: r, CRIMINALUNDERWORLD: u });
for (const [split, want] of [
  [[12, 0, 0], 1],
  [[11, 1, 0], 0.9],
  [[8, 4, 0], 0.3],
  [[6, 6, 0], 0],
  [[4, 4, 4], 0],
  [[5, 5, 2], 0],
  [[7, 6, 0], 0],
  [[1, 0, 0], 0],
  [[0, 0, 0], 0]
])
  near(level(...split).level, want, split.join('/'));
near(C.helpFor(level(12, 0, 0), 0), 1);
near(C.helpFor(level(11, 1, 0), 1), 0.9 * (1 - 2 / 11), 'the one player’s side gets most of it');
near(C.helpFor(level(8, 4, 0), 4), 0, 'a side with half as many gets none');
near(C.helpFor(level(8, 4, 0), 0), 0.3, 'one with nobody does');
for (let n = 1; n < 12; n++) {
  const step = C.helpFor(level(n + 1, 0, 0), 0) - C.helpFor(level(n, 0, 0), 0);
  assert.ok(step >= 0 && step <= 0.1 + 1e-9, 'one more player is a small step');
}

// ---- in battle
{
  const teams = [{}, {}, {}],
    ai = (id, factionName, team) => ({ id, factionName, team: teams[team] }),
    world = (n, foes, coop) => ({
      teams,
      warCoop: coop,
      players: [...foes, ...Array.from({ length: n }, (_, i) => ({ id: 10 + i, human: true, factionName: 'Empire', team: teams[1] }))]
    }),
    rebels = ai(0, 'RebelAlliance', 0),
    zann = ai(1, 'CriminalUnderworld', 2),
    vong = ai(2, 'Vong', 2),
    coop = { against: 'EMPIRE', shares: { REBELALLIANCE: 1, CRIMINALUNDERWORLD: 1 } };
  assert.deepEqual(
    [0, 1, 2, 3, 5, 6, 12].map(n => swarmCap(world(n, [rebels], coop), rebels, 200)),
    [200, 200, 300, 400, 600, 650, 650]
  );
  for (const n of [0, 1, 6, 12]) assert.equal(swarmCap(world(n, [rebels], null), rebels, 200), 200, 'as ever without it');
  assert.equal(swarmCap(world(12, [rebels, zann], coop), rebels, 200), 425, 'two of them share what the host can run');
  const empire = ai(3, 'Empire', 1);
  assert.equal(swarmCap(world(12, [rebels, empire], coop), empire, 200), 200, 'not the crowded side’s own computer');
  const w = world(3, [rebels], coop);
  w.players[1].warLeft = true;
  assert.equal(swarmCap(w, rebels, 200), 300, 'one has left');
  w.players[2].factionName = 'CIS';
  assert.equal(swarmCap(w, rebels, 200), 200, 'only the crowded side’s players count');
  assert.equal(swarmCap(world(3, [vong], coop), vong, 200), 650, 'decision 364 stays');
  assert.equal(swarmCap(world(1, [vong], coop), vong, 200), 200 + SWARM.per);
}

// ---- in a war
const { Commander, newCommanderState } = await import('../public/js/game/war/commander.js'),
  { isHeroType } = await import('../public/js/game/war/factions.js');
const SIDES = ['Empire', 'RebelAlliance', 'CriminalUnderworld'];
function seat(war, split) {
  let n = war.game.seats.size;
  split.forEach((many, i) => {
    for (let k = 0; k < many; k++) {
      const c = new Commander(war.game, { ...newCommanderState(SIDES[i]), id: 'p' + ++n });
      assert.ok(c.place(c.flagshipOptions()[0]));
      war.galaxy.warSeats[c.state.id] = c.state;
      war.game.seats.set(c.state.id, c);
    }
  });
}
async function run(war, seconds, dt = 0.2) {
  for (let i = 0; i < seconds / dt; i++) {
    await war.step(dt);
    if (i % 20 === 0) await new Promise(r => setImmediate(r));
  }
}
const share = (war, f) => C.coopShare(war.game.ai, f);
/** All of a war that matters, but for what the feature remembers of who is here. */
const picture = war => {
  const s = war.save();
  assert.ok(s, 'the war can be saved');
  delete s.saved;
  delete s.ai.coop;
  delete s.galaxy.ai;
  return JSON.stringify(s);
};
// even wars and one alone: the same to the last credit as without the feature
for (const split of [
  [1, 0, 0],
  [6, 6, 0],
  [4, 4, 4]
]) {
  const pictures = [];
  for (const on of [false, true]) {
    COOP.on = on && !OFF;
    const war = await bootWar({ mod, seed: 5 });
    seat(war, split);
    await run(war, 240);
    assert.ok(!war.galaxy.warYards);
    pictures.push(picture(war));
  }
  assert.ok(pictures[0] === pictures[1], split.join('/') + ' is as it was');
}
COOP.on = !OFF;
console.log('ok   even wars and a war alone are unchanged');

const war = await bootWar({ mod, seed: 5 }),
  { game, galaxy: g } = war,
  { ai } = game;
seat(war, [12, 0, 0]);
await run(war, 100);
assert.ok(share(war, 'RebelAlliance') > 0.25 && share(war, 'RebelAlliance') < 0.4, 'it comes slowly: ' + share(war, 'RebelAlliance'));
await run(war, 230);
for (const f of ['RebelAlliance', 'CriminalUnderworld', 'CIS']) near(share(war, f), 1, f);
for (const f of ['Empire', 'Vong', 'Independents', 'Pirates', 'Hostile']) assert.equal(share(war, f), 0, f + ' has none');
{
  // income: the regular payment's share on top, nothing for the crowded side
  const pay = ['RebelAlliance', 'CIS', 'Empire'].map(owner => ({ owner, amount: 1000 })),
    of = f => ai.player(f).credits;
  for (const p of pay) ai.player(p.owner).credits = 5000;
  C.coopIncome(ai, pay);
  near(of('RebelAlliance'), 5000 + 1000 * COOP.income);
  near(of('CIS'), 5000 + 1000 * COOP.income);
  assert.equal(of('Empire'), 5000);
}
{
  // yards: ships for the computer's fleets, and nothing else
  const ship = war.engine.db.type('Nebulon_B_Frigate'),
    star = [...war.engine.db.types.values()].find(t => /^Death_Star/i.test(t.name)),
    q = { ai: true, owner: 'RebelAlliance', warFleet: 3, type: ship };
  near(C.yardPace(g, q), 1 + COOP.yards);
  assert.equal(C.yardPace(g, { ...q, warFleet: undefined }), 1, 'a station');
  assert.equal(C.yardPace(g, { ...q, owner: 'Empire' }), 1, 'the crowded side');
  assert.equal(C.yardPace(g, { ...q, ai: undefined, commander: true }), 1, 'a player’s');
  if (star && !isHeroType(star)) assert.equal(C.yardPace(g, { ...q, type: star }), 1, 'a superweapon');
}
{
  const side = f => ai.sides.get(f.toUpperCase());
  near(C.coopGrowth(ai, side('RebelAlliance')), 1 + COOP.fleets);
  assert.equal(C.coopGrowth(ai, side('Empire')), 1);
  // a few more main fleets, by how crowded it is; with ships in them
  const mains = f => ai.fleetsOf(side(f), 'main').length,
    { shares: full } = ai.coop;
  assert.deepEqual(['RebelAlliance', 'CriminalUnderworld', 'CIS', 'Empire'].map(mains), [7, 7, 7, 4]);
  assert.deepEqual(
    [0, 0.1, 0.3, 0.5, 0.7, 0.9, 1].map(n => {
      ai.coop.shares = { REBELALLIANCE: n, CIS: n };
      return [C.coopMains(ai, side('RebelAlliance'), 4), C.coopMains(ai, side('CIS'), 3)];
    }),
    [[0, 0], [0, 0], [1, 1], [2, 1], [2, 2], [3, 2], [3, 2]] // prettier-ignore
  );
  ai.coop.shares = full;
  assert.equal(C.coopPartners(ai, side('RebelAlliance'), 'Empire'), 1 + COOP.partners);
  assert.equal(C.coopPartners(ai, side('RebelAlliance'), 'CIS'), 1, 'the usual pair against anyone else');
  // the crowded side's worlds are worth more to it, and it is slower against the others who are helped
  const world = g.planets.find(p => p.owner === 'Empire' && !p.background).index,
    look = () => [
      ai.goalBonus(side('RebelAlliance'), world),
      ai.temper(side('RebelAlliance'), 'CIS'),
      ai.temper(side('RebelAlliance'), 'Empire')
    ],
    now = look(),
    { shares } = ai.coop;
  ai.coop.shares = {};
  const was = look();
  ai.coop.shares = shares;
  near(now[0] - was[0], COOP.pull);
  near(now[1] - was[1], COOP.others);
  near(now[2], was[2]);
}
// a battle's set-up takes it along, and nothing a player shouldn't read in it
{
  const { battleSetupFor } = await import('../public/js/game/war/runningbattles.js');
  const planet = g.planets.find(
      p =>
        !p.background &&
        !p.warPlaceholder &&
        p.type.str('Space_Tactical_Map').trim() &&
        !/^(EMPIRE|REBELALLIANCE)$/i.test(p.owner) &&
        !war.zones.at(p.index)
    ),
    p = planet.index;
  g.fleets = g.fleets.filter(f => f.planet !== p); // (every world has ships since decision 471)
  Object.assign(planet, { owner: 'Empire', station: null, stationOwner: null, spaceLevel: 0, orbitalStructures: [] });
  for (const c of [...game.seats.values()].slice(0, 3)) Object.assign(c.fleet(), { planet: p, leg: null, path: [], dest: -1 });
  g.fleets.push({ owner: 'RebelAlliance', planet: p, units: Array.from({ length: 60 }, () => ({ type: war.engine.db.type('Nebulon_B_Frigate'), owner: 'RebelAlliance' })), path: [], dest: -1, leg: null, pos: null, slot: 0 }); // prettier-ignore
  war.engine.stampIds(g);
  war.zones.hold(p, 'RebelAlliance', 'Empire');
  const setup = JSON.parse(JSON.stringify(battleSetupFor(game, war.zones.at(p))));
  assert.equal(setup.campaign.warCoop.against, 'EMPIRE');
  assert.ok(!Object.keys(setup.campaign.warCoop.shares).some(k => ['VONG', 'HOSTILE'].includes(k)));
  const { hostBattle } = await import('../war/battlehost.mjs'),
    { WireSession } = await import('../war/battlewire.mjs'),
    rng = war.engine.simRandomState(),
    host = await hostBattle(setup, { port: 0, log() {}, realtime: false, session: new WireSession(() => {}) }),
    theirs = host.world.players.find(x => x.factionName === 'RebelAlliance' && !x.human);
  host.step(1);
  assert.equal(theirs.popCap, 200 + 2 * COOP.battle, 'three players there');
  assert.ok(theirs.pop > 200 && theirs.pop <= theirs.popCap, 'on the field: ' + theirs.pop);
  assert.ok(host.world.players.filter(x => x.human).every(x => x.popCap === 200));
  await host.stop();
  war.engine.setSimRandomState(rng);
  war.zones.zones.clear();
  g.fleets.pop();
}
console.log('ok   12 against nobody: income, yards, fleets and the cap in battle');

// ---- leaving and coming back (a hosted war tells who is connected)
const ids = [...game.seats.keys()];
g.warHere = new Set(ids);
await run(war, 2);
g.warHere = new Set(ids.slice(0, 11));
await run(war, COOP.away - 20);
near(share(war, 'RebelAlliance'), 1, 'gone for a moment');
g.warHere = new Set(ids);
await run(war, 2);
g.warHere = new Set(ids.slice(0, 6));
await run(war, COOP.away + 4);
assert.ok(share(war, 'RebelAlliance') > 0.95, 'six gone for good: it goes slowly too');
await run(war, 160);
near(share(war, 'RebelAlliance'), 0.5, 'six left');
{
  // the fleets no longer wanted go once they are home and not fit to attack, and none of their ships with them
  const rebels = ai.sides.get('REBELALLIANCE'),
    extra = () => ai.fleetsOf(rebels, 'main').filter(f => f.extra);
  assert.ok(extra().length >= 2);
  const { shares } = ai.coop,
    at = () => ai.index(rebels).size,
    last = extra().at(-1),
    spare = ai.fleetsOf(rebels, 'garrison').flatMap(f => [...f.members])[0];
  last.task = null;
  last.members = new Set([spare]);
  for (const f of rebels.fleets.values()) if (f !== last) f.members.delete(spare);
  const ships = at();
  ai.coop.shares = {};
  ai.think(rebels);
  assert.ok(!rebels.fleets.has(last.id), 'given up');
  assert.ok(at() >= ships, 'its ships stay');
  ai.coop.shares = { ...shares, REBELALLIANCE: 0 };
  ai.think(rebels);
  assert.ok(
    [...rebels.fleets.values()].some(f => f.kind === 'garrison' && f.members.has(spare)),
    'they join a garrison'
  );
  ai.coop.shares = shares;
}

// ---- saved and resumed
let save = null;
for (let i = 0; i < 100 && !(save = war.save()); i++) await run(war, 0.2);
save = JSON.parse(JSON.stringify(save));
{
  const again = await bootWar({ mod, restore: JSON.parse(JSON.stringify(save)) });
  assert.deepEqual(again.game.ai.coop, ai.coop);
  assert.deepEqual(again.galaxy.warYards, g.warYards);
  // nobody is back yet: they still count for a while, then it fades
  again.galaxy.warHere = new Set();
  await run(again, 60);
  near(share(again, 'RebelAlliance'), 0.5, 'while they come back');
  await run(again, COOP.away + COOP.pace);
  assert.equal(share(again, 'RebelAlliance'), 0, 'nobody plays');
  assert.equal(again.galaxy.warYards, null);
}
{
  // a save from before this
  delete save.ai.coop;
  if (save.galaxy.ai) delete save.galaxy.ai.coop;
  const old = await bootWar({ mod, restore: save });
  assert.equal(old.game.ai.coop, undefined);
  await run(old, 30);
  assert.ok(share(old, 'RebelAlliance') > 0.05 && share(old, 'RebelAlliance') < 0.15, 'it begins at nothing');
}
console.log('PASS: war coop');
process.exit(0);
