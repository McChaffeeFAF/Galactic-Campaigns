// Galactic War fork (GPL-3.0-or-later): battles fought while the galaxy goes on (war/runningbattles.js,
// war/battlepool.mjs; docs/galactic-war/PLAN.md §1, slice 2). Runs a headless Remake war.
//
//   SWR_TEST_MOD=<Remake folder> node tools/test-war-running.mjs
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { gamePath, bootWar } from '../war/headless.mjs';
import { BattlePool } from '../war/battlepool.mjs';

const mod = process.env.SWR_TEST_MOD || 'C:/Program Files (x86)/Steam/steamapps/workshop/content/32470/3372762649';
try {
  gamePath();
} catch {
  console.log('SKIP: no game install');
  process.exit(0);
}
if (!existsSync(mod)) {
  console.log('SKIP: Remake is not installed');
  process.exit(0);
}

const war = await bootWar({ mod, seed: 3 });
const { game, galaxy: g, zones, engine } = war,
  running = war.running,
  { db } = engine;
const up = s => String(s || '').toUpperCase(),
  T = n => db.type(n);

/** A battle at a quiet world with a space map: the Empire's ships over it, the Rebels' coming in. */
const used = new Set();
function clash(mine, theirs) {
  const planet = g.planets.find(
    p =>
      !used.has(p.index) &&
      !p.background &&
      !p.warPlaceholder &&
      !p.destroyed &&
      p.type.str('Space_Tactical_Map').trim() &&
      !zones.at(p.index)
  );
  used.add(planet.index);
  Object.assign(planet, { owner: 'Empire', station: null, stationOwner: null, spaceLevel: 0, orbitalStructures: [] });
  g.fleets = g.fleets.filter(f => f.planet !== planet.index);
  const a = add('Empire', planet.index, mine),
    b = add('RebelAlliance', planet.index, theirs);
  engine.stampIds(g);
  zones.hold(planet.index, 'RebelAlliance', 'Empire');
  return { planet, p: planet.index, a, b };
}
function add(owner, planet, types) {
  const f = { owner, planet, units: types.map(n => ({ type: T(n), owner })), path: [], dest: -1, leg: null, pos: null, slot: 0 };
  assert(
    f.units.every(u => u.type),
    'the ship types exist'
  );
  g.fleets.push(f);
  return f;
}
const where = u => g.fleets.find(f => f.units.includes(u));
const { isWarBattle } = await import('../public/js/game/war/battlemap.js');
const SD = 'Star_Destroyer',
  NEB = 'Nebulon_B_Frigate';

// ---- 1. committed, and the galaxy goes on ------------------------------------------------------------------------
{
  const { p, a, b } = clash([SD, SD], [NEB]);
  const [sd1, sd2] = a.units,
    [neb] = b.units;
  const { id, setup } = running.start(p);
  assert.equal(game.battle, null, 'the galaxy is not stopped for it');
  assert.equal(running.start(p), null, 'a battle starts once');
  assert(
    setup.players.every((x, i) => !x.human || setup.campaign.warControls?.some(c => c.spare.includes(i))),
    'with no commander there every seat is the battle AI’s, but for the ones kept free for who comes late'
  );
  assert(Number.isInteger(setup.seed), 'with a roll of its own');
  assert(isWarBattle(setup), 'and it is known for a battle of the war: its AI, its map size and its craft (battlemap.js)');
  assert.deepEqual([...zones.at(p).running.nids].sort(), [sd1.nid, sd2.nid, neb.nid].sort());

  const t0 = g.time;
  for (let i = 0; i < 2400; i++) await war.step(0.1); // past the time a held battle is resolved at
  assert(g.time - t0 > zones.holdSeconds, 'the galaxy runs on past the hold');
  assert(zones.at(p)?.running, 'and the battle is not autoresolved');
  assert(where(sd1)?.planet === p && where(sd2)?.planet === p && where(neb)?.planet === p, 'its fleets stay (decision 174)');
  game.battles.space(p, 'RebelAlliance', 'Empire');
  assert(where(neb), 'nor resolved by anything else that asks');

  // latecomers: one joins the Empire's own fleet there, one Rebel comes alone
  const late = { type: T(SD), owner: 'Empire' };
  where(sd1).units.push(late);
  const [lateReb] = add('RebelAlliance', p, [NEB]).units,
    [marker] = add('RebelAlliance', p, ['GC_Shipyard1_RA_ORBITAL_DUMMY']).units; // (one the mod has just put there anew)
  engine.stampIds(g);

  // a save taken now holds the battle again when it is loaded
  const saved = JSON.parse(JSON.stringify(zones.snapshot()));
  assert(saved.zones.find(z => z.p === p).running);

  const gid = u => setup.campaign.attacker.units.concat(setup.campaign.defender.units).find(x => x.nid === u.nid).gid;
  const result = {
    planet: p,
    alive: [gid(sd1), gid(neb)],
    station: false,
    orbitalFought: [],
    unitIds: setup.campaign.attacker.units.concat(setup.campaign.defender.units).map(u => [u.gid, u.nid]),
    winner: 'defender',
    sides: ['RebelAlliance', 'Empire'],
    victoryType: 11
  };
  assert.equal(running.finish(99, result), false, 'an unknown battle changes nothing');
  // the list has moved since it began: who died is told by the ships' ids, not by their places
  g.fleets.unshift(g.fleets.pop());
  const died = [],
    victory = game.victory,
    heard = victory.heroKilled;
  victory.heroKilled = record => died.push(record.nid);
  assert.equal(running.finish(id, result), true);
  victory.heroKilled = heard;
  assert.deepEqual([...new Set(died)], [sd2.nid], 'only the ship that was lost');
  assert(where(sd1)?.planet === p && !where(sd2), 'the survivor stays, the lost ship is gone');
  assert(where(neb) && (where(neb).planet !== p || where(neb).leg), 'the loser leaves');
  assert(where(late)?.planet === p && !where(late).leg, 'a latecomer on the winning side stays');
  assert(where(lateReb)?.planet === p && !where(lateReb).leg, 'one on the losing side is neither lost nor sent away');
  assert(where(marker)?.planet !== p || where(marker).leg, 'an orbital marker is no latecomer: it goes with the losing side');
  const all = g.fleets.flatMap(f => f.units);
  assert.equal(new Set(all).size, all.length, 'no ship is in two fleets');
  assert(!zones.at(p), 'the battle is over');
  game.battles.update();
  assert(zones.at(p) && !zones.at(p).running, 'and the latecomer faces the winner in a new one');

  zones.restore(saved);
  running.restored();
  assert(!zones.at(p).running && zones.at(p).until > g.time, 'a loaded battle is held again');
  zones.zones.clear();
  console.log('ok   fleets are committed, the galaxy goes on, and latecomers are untouched by the result');
}

// ---- 1b. what a beaten side still has waiting goes home, and its fleet's base with it (decision 437) ----
for (const [waiting, stays] of [
  [[NEB], false],
  [[SD, SD, SD, SD], true]
]) {
  const { p, a, b } = clash([SD, SD], [NEB]),
    { id, setup } = running.start(p),
    units = [setup.campaign.attacker, setup.campaign.defender].flatMap(s => s.units),
    gids = nids => units.filter(u => nids.includes(u.nid)).map(u => u.gid),
    wait = add('RebelAlliance', p, waiting).units;
  engine.stampIds(g);
  const side = [...game.ai.sides.values()].find(s => up(s.faction) === 'REBELALLIANCE'),
    fleet = game.ai.newFleet(side, 'main', p);
  for (const u of wait) fleet.members.add(u.nid);
  assert.equal(
    running.finish(id, {
      planet: p,
      alive: gids(a.units.map(u => u.nid)),
      station: false,
      orbitalFought: [],
      unitIds: units.map(u => [u.gid, u.nid]),
      winner: 'defender',
      sides: ['RebelAlliance', 'Empire'],
      warFactions: ['RebelAlliance', 'Empire'],
      warTeams: [
        { team: setup.campaign.attacker.team, factions: ['RebelAlliance'] },
        { team: setup.campaign.defender.team, factions: ['Empire'] }
      ],
      warWinner: 'Empire',
      victoryType: 11
    }),
    true
  );
  assert(!where(b.units[0]) && a.units.every(u => where(u)?.planet === p), 'the winners stay');
  if (stays)
    assert(
      wait.every(u => where(u)?.planet === p && !where(u).leg) && fleet.home === p,
      'a force as strong as the winner’s stays to fight'
    );
  else {
    const f = where(wait[0]);
    assert(f && f.leg && f.dest !== p && up(g.planets[f.dest].owner) === 'REBELALLIANCE', 'the rest jumps to a world of its own');
    assert(fleet.home === f.dest && fleet.task?.kind === 'refit', 'and is based there');
    game.battles.update();
    assert(!zones.at(p), 'so nobody has to fight the same battle again');
  }
  side.fleets.delete(fleet.id);
  zones.zones.clear();
}
console.log('ok   a beaten side’s waiting ships go home');

// ---- 2. a real battle in its own process -------------------------------------------------------------------------
{
  const pool = new BattlePool(running, { mod, realtime: false, limit: 1800, log: s => console.log('     ' + s) });
  const one = clash([SD, SD, SD], [NEB]),
    two = clash([NEB], [SD, SD, SD]);
  const ships = [...one.a.units, ...one.b.units, ...two.a.units, ...two.b.units];
  const e1 = pool.start(one.p),
    e2 = pool.start(two.p);
  const t0 = g.time;
  let ended = false;
  const done = Promise.all([e1.done, e2.done]).then(r => ((ended = true), r));
  while (!ended) {
    await war.step(0.1);
    await new Promise(r => setImmediate(r));
  }
  assert.deepEqual(await done, ['finished', 'finished']);
  assert(g.time > t0 + 5, 'the galaxy ran meanwhile');
  assert(!zones.at(one.p)?.running && !zones.at(two.p)?.running && pool.running.size === 0);
  assert(!one.b.units.some(u => where(u)?.planet === one.p && !where(u).leg), 'the lone Rebel frigate is beaten');
  assert(!two.a.units.some(u => where(u)?.planet === two.p && !where(u).leg), 'the lone Imperial frigate is beaten');
  assert(ships.filter(where).length >= 3, 'the winners live');
  console.log(`ok   two battles at once in their own processes, ${(g.time - t0).toFixed(0)} s of galaxy time meanwhile`);

  // a battle whose process dies is held again
  const three = clash([SD], [SD]),
    e3 = pool.start(three.p);
  e3.child.kill();
  assert.equal(await e3.done, 'cancelled');
  assert(zones.at(three.p) && !zones.at(three.p).running, 'a battle whose process dies is held again');
  assert(where(three.a.units[0]) && where(three.b.units[0]), 'with its ships unharmed');
  console.log('ok   a battle whose process dies goes back to being held');
}
console.log('PASS: war battles run beside the galaxy');
process.exit(0);
