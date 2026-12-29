// Galactic War fork (GPL-3.0-or-later): each player's own build lane at every planet (decision 119, war/lanes.js).
// Stand-in lists first; then, when the game and Remake are installed, a headless war with the sandbox commander.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { laneHeads, laneOrders } from '../public/js/game/war/lanes.js';

// lane heads: one per lane, in list order; without lanes just the first order
{
  const a1 = { n: 'a1' },
    a2 = { n: 'a2' },
    p1 = { n: 'p1', lane: 'x' },
    p2 = { n: 'p2', lane: 'x' },
    o1 = { n: 'o1', lane: 'y' };
  assert.deepEqual(laneHeads([]), []);
  assert.deepEqual(laneHeads([a1, a2]), [a1], 'upstream: only list[0]');
  assert.deepEqual(laneHeads([a1, p1, a2, p2, o1]), [a1, p1, p2, o1], 'all of the players and the first of the AI');
  assert.deepEqual(laneHeads([p1, p2, a1, a2]), [p1, p2, a1], 'a player order first does not hold the AI back');
  assert.deepEqual(laneOrders({ production: { space: [a1, p1, a2, p2, o1] } }, 'x'), [p1, p2]);
  assert.deepEqual(laneOrders(null, 'x'), []);
}

const { bootWar, gamePath } = await import('../war/headless.mjs');
const mod = process.env.SWR_REMAKE || 'C:/Program Files (x86)/Steam/steamapps/workshop/content/32470/3372762649';
let installed = existsSync(mod);
try {
  gamePath();
} catch {
  installed = false;
}
if (!installed) {
  console.log('skipped the Remake part: no game install or no Remake at', mod);
} else {
  const { db } = await import('../public/js/gamedata.js');
  const { stepProduction, queueAIProduction, setTechLevel } = await import('../public/js/game/galacticproduction.js');
  const { snapshotGalaxy, applyGalaxy } = await import('../public/js/game/galaxy.js');
  const { Commander } = await import('../public/js/game/war/commander.js');
  const war = await bootWar({ mod });
  const { game, galaxy: g } = war;
  g.warSandbox ||= {};
  game.me = 'Empire';
  const C = (game.commander = new Commander(game));
  C.state.faction = g.players.find(p => /^empire$/i.test(p.faction)).faction;
  const faction = C.faction,
    player = C.player();
  setTechLevel(g, faction, 3); // the opening tech builds no ships
  const flagship = C.flagshipOptions()[0];
  assert.ok(flagship, 'a flagship to pick');
  assert.ok(C.place(flagship), 'the commander joins');
  // park the fleet over the first held planet whose shipyard builds at this tech (the capital needs more)
  const p = g.planets.find(
    x => x.owner === faction && Commander.prototype.options.call({ g, faction, ordersAt: () => true }, x, 'space').length
  );
  assert.ok(p, 'a yard that builds ships');
  C.fleet().planet = p.index;
  assert.equal(C.yard(), p, 'the fleet is over its own yard');
  const MAX = db.constants.num('Max_Build_Queue', 5);
  assert.equal(MAX, 5);
  const options = C.options(p, 'space');
  assert.ok(options.length, 'the yard builds ships');
  const T = options[0]; // the cheapest
  console.log(`yard ${p.name}, ship ${T.name}, ${T.num('Build_Time_Seconds', 0)} s, pop ${T.num('Population_Value', 0)}`);
  const hooks = game.ai.productionHooks;
  const rich = () => {
    C.state.credits = 1e9;
    player.credits = 1e9;
  };
  const reset = () => {
    p.production.space = [];
    C.state.pending = []; // the test wipes the queue by hand: nothing is owed for it
    rich();
  };
  const aiOrder = () => queueAIProduction(g, p.index, faction, T);
  const step = s => stepProduction(g, s, hooks);

  // both heads progress at once
  reset();
  const a = aiOrder(),
    c = C.queue(p, T);
  assert.ok(a && c, 'both queued');
  assert.equal(c.ai, false, 'the player order is not the AI one');
  assert.equal(c.lane, C.lane);
  assert.equal(C.state.credits, 1e9 - c.cost, 'paid from the commander credits');
  step(1);
  assert.ok(a.left < a.total && c.left < c.total, 'the AI and the player order progress together');
  assert.ok(Math.abs(a.total - a.left - (c.total - c.left)) < 1e-6, 'at the same pace');

  // a full AI queue never blocks the player
  reset();
  for (let i = 0; i < MAX + 2; i++) assert.ok(aiOrder(), 'the AI queues ' + (i + 1));
  assert.equal(C.block(p, T), null, 'the AI queue does not fill the player lane');
  const c2 = C.queue(p, T);
  assert.ok(c2);
  step(1);
  assert.ok(c2.left < c2.total && p.production.space[0].left < p.production.space[0].total);

  // a full player lane never blocks the AI, and holds MAX
  reset();
  const mine = [];
  for (let i = 0; i < MAX; i++) mine.push(C.queue(p, T));
  assert.ok(mine.every(Boolean), 'the player queues ' + MAX);
  assert.equal(C.block(p, T), 'TEXT_PRODUCTION_QUEUE_FULL', 'the limit of ' + MAX);
  assert.equal(C.queue(p, T), null);
  assert.ok(
    mine.every(q => !q.ai),
    'the Global AI counts only q.ai orders (spending.js), so the player lane adds nothing to its queue depth'
  );
  const a3 = aiOrder();
  assert.ok(a3, 'the AI still queues behind a full player lane');
  step(1);
  assert.ok(a3.left < a3.total && mine[0].left < mine[0].total, 'both heads progress');
  assert.ok(
    mine.every(q => q.left < q.total),
    "all the player's orders are built side by side"
  );

  // completion: the ship joins the commander
  const nids = C.state.nids.length;
  rich();
  step(mine[0].left + 0.01);
  assert.ok(!p.production.space.some(q => mine.includes(q)), 'all of them are done');
  assert.equal(C.state.nids.length, nids + MAX, 'the finished ships are the commander');

  // decision 129: leaving a planet cancels the unfinished orders there and refunds them in full
  {
    const q2 = g.planets.find(
      x => x !== p && x.owner === faction && Commander.prototype.options.call({ g, faction, ordersAt: () => true }, x, 'space').length
    );
    assert.ok(q2, 'a second held planet');
    const fl = C.fleet();
    reset();
    q2.production.space = [];
    C.state.credits = 1e9;
    const ai1 = aiOrder();
    const mk = (pl, n) => {
      const T = Commander.prototype.options.call({ g, faction, ordersAt: () => true }, pl, 'space')[0];
      const out = [];
      for (let i = 0; i < n; i++) {
        const o = C.queue(pl, T);
        assert.ok(o, 'queued');
        out.push(o);
      }
      return out;
    };
    fl.planet = p.index;
    const spent0 = C.state.credits;
    const done = mk(p, 3);
    done[0].left = 0.001; // about to finish
    const paid = C.state.credits;
    assert.equal(paid, spent0 - done.reduce((n, o) => n + o.cost, 0));
    // a ship finished before leaving joins the fleet
    const n0 = C.state.nids.length;
    step(0.5);
    assert.ok(!p.production.space.includes(done[0]), 'the first finished');
    assert.equal(C.state.nids.length, n0 + 1, 'the finished ship joined');
    C.update(0.01);
    assert.equal(laneOrders(p, C.lane).length, 2, 'orders at the parked planet stay');
    assert.equal(C.state.credits, paid, 'no refund while parked');
    // the fleet leaves: in transit counts as away
    fl.leg = { to: q2.index };
    C.update(0.01);
    assert.equal(laneOrders(p, C.lane).length, 0, 'leaving cancels the unfinished orders');
    assert.equal(C.state.credits, paid + done[1].cost + done[2].cost, 'refunded in full');
    assert.ok(p.production.space.includes(ai1), 'the AI order there is untouched');
    assert.equal(C.state.nids.length, n0 + 1, 'the joined ship stays');
    delete fl.leg;
    // arriving elsewhere: orders at the old planet are gone, at the new one they stand
    fl.planet = q2.index;
    const there = mk(q2, 2);
    C.update(0.01);
    assert.equal(laneOrders(q2, C.lane).length, 2, 'orders at the new planet stay');
    fl.planet = p.index; // moved again without the leg ever being seen
    const mid = C.state.credits;
    C.update(0.01);
    assert.equal(laneOrders(q2, C.lane).length, 0, 'an unseen move is caught by the planet change');
    assert.equal(C.state.credits, mid + there[0].cost + there[1].cost);
    // losing the fleet refunds every order
    const lost = mk(p, 2);
    const before2 = C.state.credits;
    for (const u of fl.units) u.dead = true;
    g.fleets = g.fleets.filter(f => f !== fl);
    C.update(0.01);
    assert.equal(laneOrders(p, C.lane).length, 0, 'losing the fleet cancels the orders');
    assert.equal(C.state.credits, before2 + lost[0].cost + lost[1].cost, 'and refunds them');
    assert.ok(p.production.space.includes(ai1), 'the AI order survives that too');
    // a new flagship rejoins, and the lane is rebuilt for the save checks below
    assert.ok(C.place(flagship), 'the commander is back');
    C.fleet().planet = p.index;
    reset();
    const aiAgain = aiOrder();
    assert.ok(aiAgain);
    for (let i = 0; i < MAX - 1; i++) assert.ok(C.queue(p, T));
    assert.ok(aiOrder());
  }

  // a save round trip, with an AI order and the player lane both waiting
  assert.ok(aiOrder());
  step(1);
  const before = p.production.space.map(q => [q.type.name, q.lane ?? null, !!q.commander, !!q.ai, q.left]);
  const save = JSON.parse(JSON.stringify(snapshotGalaxy(g)));
  applyGalaxy(g, save);
  const p2 = g.planets[p.index];
  assert.deepEqual(
    p2.production.space.map(q => [q.type.name, q.lane ?? null, !!q.commander, !!q.ai, q.left]),
    before,
    'lanes, owners and progress survive'
  );
  game.commander = new Commander(game);
  assert.equal(game.commander.state.credits, C.state.credits, 'the commander state rides along');
  assert.equal(laneOrders(p2, game.commander.lane).length, MAX - 1);
  const heads = laneHeads(p2.production.space).map(q => q.left);
  rich();
  game.commander.state.credits = 1e9;
  player.credits = 1e9;
  g.players.find(x => x.faction === faction).credits = 1e9;
  stepProduction(g, 1, hooks);
  const after = laneHeads(p2.production.space).map(q => q.left);
  assert.equal(after.length, MAX, 'the AI order and every order of the player after the restore');
  assert.ok(
    after.every((l, i) => l < heads[i]),
    'all of them progress after the restore'
  );

  // the planet is lost: the player lane goes with it, and its orders are refunded in full (decision 129)
  const other = g.players.find(x => x.faction !== faction).faction;
  const owedBefore = laneOrders(p2, game.commander.lane).reduce((n, q) => n + q.cost, 0),
    creditsBefore = game.commander.state.credits;
  assert.ok(owedBefore > 0, 'orders to lose');
  assert.equal(game.commander.state.pending.length, MAX - 1, 'the orders owed ride along in the save');
  p2.owner = other;
  stepProduction(g, 0.1, hooks);
  assert.equal(laneOrders(p2, game.commander.lane).length, 0, 'the player lane is cancelled');
  assert.ok(!p2.production.space.some(q => q.owner === faction), 'and the AI orders too');
  game.commander.refundLost();
  assert.equal(game.commander.state.credits, creditsBefore + owedBefore, 'orders lost with the planet are refunded in full');
  assert.equal(game.commander.state.pending.length, 0, 'and owed no longer');
  game.commander.refundLost();
  assert.equal(game.commander.state.credits, creditsBefore + owedBefore, 'only once');
}
console.log('war player queue ok');
