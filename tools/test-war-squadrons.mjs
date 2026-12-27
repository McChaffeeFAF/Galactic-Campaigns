// Galactic War fork (GPL-3.0-or-later): squadrons stay together in the war's battles (DESIGN.md §6 decision 424). Battlefront flies each
// craft of a squadron on its own; then each picked its own prey, bombers did a fifth less to ships and far more craft were lost.
//   node tools/test-war-squadrons.mjs
import assert from 'node:assert/strict';
import { bootWar, gamePath } from '../war/headless.mjs';
import { hostBattle, stageWarBattle } from '../war/battlehost.mjs';
import { WireSession } from '../war/battlewire.mjs';

gamePath();
const mod = process.env.SWR_TEST_MOD;
if (!mod) {
  console.log('war squadrons: skipped (needs SWR_TEST_MOD)');
  process.exit(0);
}
const war = await bootWar({ mod, holdSeconds: 0, seed: 2 }),
  db = war.engine.db,
  setup = await stageWarBattle({
    game: war.game,
    db,
    planet: 'Naboo_GC',
    me: 'Empire',
    foe: 'RebelAlliance',
    mine: ['Star_Destroyer', 'Star_Destroyer'],
    enemies: ['MC80A_Star_Cruiser_RA', 'Nebulon_B_Frigate']
  });
setup.seed = 3;
const host = await hostBattle(setup, { port: 0, log() {}, realtime: false, session: new WireSession(() => {}) }),
  w = host.world;
let splits = 0;
const split = w.splitSquad;
w.splitSquad = function (q) {
  splits++;
  return split.call(this, q);
};
const run = async seconds => {
  for (let i = 0; i < seconds * 30; i++) {
    for (let s = 0; !w.paths.ready() && s < 200000; s++) await new Promise(r => setImmediate(r));
    host.step(1);
  }
};
const whole = () => w.squads.filter(q => !q.dead && q.fighters.length > 3 && q.fighters.every(f => f.isFighter && !f.dead && !f.hyper));
await run(40);
assert.equal(splits, 0, 'no squadron is taken apart');
assert.ok(whole().length >= 4, `whole squadrons of both sides are up (${whole().length})`);

// a corvette ordered in while the hangars' places are all taken comes in whole (decision 425)
{
  const player = w.players.find(p => p.factionName.toUpperCase() === 'EMPIRE' && w.squads.some(q => !q.dead && q.player === p)),
    lancer = db.type('Lancer_Corvette'),
    fleet = w.conquestFleet,
    room = fleet.room;
  assert.ok(lancer, 'the mod has Lancers');
  fleet.room = () => -10;
  const group = w.spawn(lancer, player, 0, 0, 0);
  assert.ok(group && (!group.isSquad || group.fighters.length === group.members.length), 'it is there, and all of it');
  assert.equal(w.spawn(mineType(), player, 0, 0, 0), null, 'fighters still wait');
  fleet.room = room;
}
function mineType() {
  return whole().find(q => q.player.factionName.toUpperCase() === 'EMPIRE').type;
}

// somebody flies one: the others are the pilot's wing, and carry on when the pilot leaves or their lead is lost
const net = host.net,
  mine = whole().find(q => q.player.factionName.toUpperCase() === 'EMPIRE'),
  size = mine.fighters.length,
  lead = mine.fighters[0];
net.take('tester', mine);
assert.equal(lead.pilot, mine.pilot, 'the pilot has the lead craft');
await run(3);
assert.equal(splits, 0);
assert.ok(mine.fighters.length > 1 && mine.fighters.length <= size, 'the wing is still with them');
assert.ok(
  mine.fighters.slice(1).every(f => Math.hypot(f.x - mine.fighters[0].x, f.y - mine.fighters[0].y) < 1500),
  'and near them'
);
net.free('tester');
assert.ok(!mine.pilot);
const left = mine.fighters.filter(f => !f.dead).length;
// (decision 391: every page is told who dealt the loss)
const told = [],
  send = net.session.send;
net.session.send = (peer, m) => (m.k === 'war-kill' ? told.push([peer, m]) : send.call(net.session, peer, m));
net.peers.set?.('page', {}) ?? net.peers.add('page');
const by = w.units.find(u => !u.dead && !u.isFighter && u.player.team !== mine.player.team),
  fallen = mine.fighters[0];
w.damage(fallen, 1e7, { from: by, attacker: by.player, x: fallen.x, y: fallen.y, z: fallen.z });
if (!fallen.dead) w.damage(fallen, 1e7, { from: by, attacker: by.player, x: fallen.x, y: fallen.y, z: fallen.z });
assert.ok(fallen.dead);
assert.deepEqual(told, [['page', { k: 'war-kill', t: fallen.id, b: by.id }]], 'the page hears who did it');
net.peers.delete('page');
net.session.send = send;
await run(2);
assert.ok(!mine.dead && mine.fighters.length >= Math.max(1, left - 4), 'the squadron outlives its lead');
console.log('war squadrons: ok');
process.exit(0);
