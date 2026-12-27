// Galactic War fork (GPL-3.0-or-later): a beaten side's late ships stay in orbit and fight the winner next (war/latewaves.js, DESIGN.md §6
// decision 426): when a side counts as beaten, and what the battle, the host and the galaxy do then. The second part needs SWR_TEST_MOD.
//
//   SWR_TEST_MOD=<Remake> node tools/test-war-latewaves.mjs
import assert from 'node:assert/strict';
import { HOLD, beatenSides } from '../public/js/game/war/latewaves.js';

// ---- when a side is beaten ---------------------------------------------------------------------------------------------
{
  const type = {
      name: 'Ship',
      categories: () => new Set(['CAPITAL']),
      bool: k => k === 'Victory_Relevant',
      str: () => '',
      num: (k, d) => d,
      list: () => [],
      has: () => true,
      behaviors: () => new Set()
    },
    world = () => {
      const teams = [{ players: [] }, { players: [] }],
        players = teams.map((team, id) => ({ id, team, human: false, reinforcements: [], factionName: 'F' + id })),
        w = { teams, players, units: [], squads: [], time: 0 };
      players.forEach((p, i) => teams[i].players.push(p));
      w.add = (i, n, o = {}) => {
        const made = Array.from({ length: n }, () => ({ type, player: players[i], maxSpeed: 40, sizeClass: 'FRIGATE', ...o }));
        w.units.push(...made);
        return made;
      };
      w.look = s => ((w.time += s), beatenSides(w).map(t => teams.indexOf(t)));
      return w;
    },
    kill = list => list.forEach(u => (u.dead = true));
  const w = world();
  const foes = w.add(0, 10);
  assert.deepEqual(w.look(60), [], 'a side that has not come yet is not beaten');
  const fleet = w.add(1, 5, { sizeClass: 'CAPITAL' }),
    base = w.add(1, 1, { isStructure: true, maxSpeed: 0 });
  w.look(1);
  kill(fleet);
  foes.slice(2).forEach(u => (u.dead = true));
  w.look(1);
  assert.deepEqual(w.look(HOLD.after + 1), [], 'nor one whose structures stand against two ships');
  foes.forEach(u => (u.dead = false));
  kill(base);
  assert.deepEqual(w.look(1), []);
  assert.deepEqual(w.look(HOLD.after - 1), [], 'not at once');
  // one more big ship comes out of hyperspace: the wait goes on
  const one = w.add(1, 1, { sizeClass: 'CAPITAL', hyper: {} });
  assert.deepEqual(w.look(2), [1], 'beaten, whatever trickles in');
  assert.deepEqual(w.look(60), [], 'told once');
  kill(one);

  // decision 428: against three times as many it is, structures or not
  for (const [left, beaten] of [
    [1, true],
    [2, false]
  ]) {
    const x = world();
    x.add(0, 5);
    const ships = x.add(1, 6);
    x.add(1, 2, { isStructure: true, maxSpeed: 0 });
    x.look(1);
    kill(ships.slice(left));
    x.look(1);
    assert.deepEqual(x.look(HOLD.after + 1), beaten ? [1] : [], `${left} left against 5`);
  }

  // a side that comes back in strength isn't
  const again = world();
  again.add(0, 10);
  const first = again.add(1, 5);
  again.look(1);
  kill(first);
  again.look(1);
  again.add(1, HOLD.few);
  again.look(1);
  assert.deepEqual(again.look(HOLD.after + 1), []);

  // the last big ship fights on
  const last = world();
  last.add(0, 10);
  last.add(1, 1, { sizeClass: 'SUPER' });
  last.look(1);
  assert.deepEqual(last.look(HOLD.after + 1), []);

  // nor a side that is no weaker than who is left of the other, nor one a player has ships on
  for (const change of [
    x => kill(x.units.filter(u => u.player === x.players[0]).slice(1)),
    x => ((x.players[1].human = true), x.players[1].reinforcements.push(type))
  ]) {
    const x = world();
    x.add(0, 10);
    const mine = x.add(1, 5);
    x.look(1);
    kill(mine.slice(1));
    change(x);
    x.look(1);
    assert.deepEqual(x.look(HOLD.after + 1), []);
  }
}
console.log('ok   when a side is beaten');

const mod = process.env.SWR_TEST_MOD;
if (!mod) {
  console.log('PASS: late waves (the battle itself skipped: no SWR_TEST_MOD)');
  process.exit(0);
}

// ---- the battle, the host and the galaxy ---------------------------------------------------------------------------------
const { bootWar, gamePath } = await import('../war/headless.mjs');
gamePath();
const { hostBattle } = await import('../war/battlehost.mjs'),
  { WireSession } = await import('../war/battlewire.mjs'),
  { SeatBattles } = await import('../war/seatbattles.mjs'),
  { battleTally, tallyText } = await import('../public/js/game/war/battletally.js'),
  { rosterLines } = await import('../public/js/game/war/rosterlist.js'),
  { spaceVictoryRelevant } = await import('../public/js/game/sim.js'),
  { isCraft } = await import('../public/js/game/war/arrivals.js');
const war = await bootWar({ mod, holdSeconds: 30, seed: 2 }),
  { game, galaxy: g } = war,
  { db } = war.engine,
  { stampIds } = await import('../public/js/game/galaxy.js');
game.seats ||= new Map();
const add = (owner, p, names) => {
    const f = { owner, units: names.map(n => ({ type: db.type(n), owner })), planet: p, pos: null, path: [], dest: -1, leg: null, slot: 0 };
    g.fleets.push(f);
    stampIds(g);
    return f;
  },
  where = u => g.fleets.find(f => f.units.includes(u));
// a world of nobody's, with nothing built there
const planet = g.planets.find(x => !x.background && x.type.str('Space_Tactical_Map').trim() && !g.fleets.some(f => f.planet === x.index)),
  p = planet.index;
planet.orbitalStructures = [];
planet.station = null;
planet.owner = 'Empire';
const ours = add('Empire', p, Array(8).fill('Star_Destroyer')),
  theirs = add('RebelAlliance', p, Array(6).fill('Nebulon_B_Frigate'));
game.battles.dirty?.add(p);
game.battles.update();
assert(game.warZones.at(p), 'they meet');
const { id, setup } = war.running.start(p),
  zone = game.warZones.at(p),
  told = [];
setup.seed = 5;
const session = new WireSession(() => {}),
  host = await hostBattle(setup, { realtime: false, port: 0, log() {}, session, onHeld: m => told.push(m) }),
  w = host.world,
  { seating } = host,
  sent = [],
  B = {
    id,
    p,
    entry: { up: true, send: m => sent.push(m) },
    inside: new Set(['somebody']),
    open: new Map(),
    coming: new Map(),
    factions: ['Empire', 'RebelAlliance'],
    held: new Map(),
    unwanted: new Set()
  },
  seats = { war, game, next: 0, session: { send() {} } },
  battles = new SeatBattles(seats, {});
battles.on.set(id, B);
// (the page of somebody who watches)
const heard = [];
session.send = (peer, m) => heard.push(m);
seating.watchers.add(1);
const rebel = w.players.find(x => x.id >= 0 && !x.human && /rebel/i.test(x.factionName)),
  ships = () => w.units.filter(u => !u.dead && u.player === rebel && !isCraft(u) && spaceVictoryRelevant(u.type)),
  play = s => {
    for (let i = 0; i < s * 30 && !host.game.over; i++) host.step(1);
  };
play(8);
assert(ships().length >= 3, 'their fleet is on the field');

// two more come while it is on, and wait outside; then the rest is lost
const second = add('RebelAlliance', p, ['Nebulon_B_Frigate', 'MC80_Star_Cruiser_RA']);
w.reinforceStep = () => null; // (no way in)
battles.reinforce(B);
const m = sent.pop();
assert.equal(m.k, 'reinforce');
assert(seating.reinforce(m.faction, m.units), 'they join the reserve');
battles.hear({ id }, { k: 'reinforced', faction: m.faction, ok: true });
assert(second.units.every(u => zone.running.nids.includes(u.nid)));
assert.equal(battleTally(w)[w.teams.indexOf(rebel.team)].coming, 2);
for (const u of ships().slice(1)) w.kill(u, null);
play(3);
assert.equal(told.length, 0, 'not at once');
const [left] = ships();
if (left) [left.health, left.maxHealth] = [1e9, 1e9]; // (she holds out)
play(HOLD.after + 2);
assert.equal(told.length, 1, 'their side is beaten');
assert.deepEqual([...told[0].nids].sort(), second.units.map(u => u.nid).sort(), 'what waited goes back');
assert(
  heard.some(x => x.k === 'war-held' && x.faction === 'RebelAlliance'),
  'and the pages hear it'
);
battles.hear({ id }, { k: 'held', ...told[0] });
assert(!second.units.some(u => zone.running.nids.includes(u.nid)), 'they are no part of the battle any more');
assert.equal(battles.fallen().size, new Set(zone.running.lost || []).size);

// a third fleet: nobody comes in, and everybody in the battle hears how many wait
const third = add('RebelAlliance', p, ['Nebulon_B_Frigate']);
battles.reinforce(B);
assert.deepEqual(sent.splice(0), [{ k: 'orbit', faction: 'RebelAlliance', n: 3 }]);
seating.orbit('RebelAlliance', 3);
battles.reinforce(B);
assert.equal(sent.length, 0, 'told once');
assert.equal(seating.reinforce('RebelAlliance', [{ type: 'Nebulon_B_Frigate' }]), false, 'the battle takes none in either');
const rows = battleTally(w),
  mine = 1 - w.teams.indexOf(rebel.team);
assert.equal(rows[1 - mine].coming, 0);
assert.match(
  tallyText(rows, mine, (i, f) => f),
  /RebelAlliance: 1 ship.* here, 3 in orbit for the next battle/
);
assert.match(rosterLines(rows, mine, (i, f) => f)[0].at(-1)[1], /3 in orbit for the next battle/);
// their winner's own help still comes
const help = add('Empire', p, ['Star_Destroyer']);
battles.reinforce(B);
assert.equal(sent.pop()?.faction, 'Empire');
zone.running.nids = zone.running.nids.filter(n => n !== help.units[0].nid);

// it ends with their last ship, and who waited faces the winner
let result = null;
const from = w.time;
w.kill(ships()[0], null);
for (const q of w.squads) if (q.player === rebel) for (const f of [...q.fighters]) w.kill(f, null);
const { campaignVictoryStep } = await import('../public/js/game/spacecampaign.js');
for (let i = 0; i < 60 * 30 && !result; i++) {
  w.update(1 / 30);
  result = campaignVictoryStep(host.game);
}
assert(result && w.time - from < 30, 'the battle ends at once: ' + (w.time - from));
assert(!result.unitIds.some(([, n]) => second.units.some(u => u.nid === n)), 'its result knows nothing of them');
assert(war.running.finish(id, JSON.parse(JSON.stringify(result))));
for (const u of [...second.units, ...third.units]) assert(where(u)?.planet === p && !where(u).leg && !u.dead, 'they are in orbit still');
assert(
  theirs.units.every(u => !where(u) || where(u).planet !== p),
  'who fought and lost is gone'
);
assert(where(ours.units[0])?.planet === p);
game.battles.update();
assert(game.warZones.at(p) && !game.warZones.at(p).running, 'and the next battle waits');
console.log('ok   the reserve goes back to orbit, late fleets stay there, and both face the winner');
console.log('PASS: late waves');
process.exit(0);
