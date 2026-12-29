// Galactic War fork (GPL-3.0-or-later): what a commander's spare credits are for (decisions 459 to 461): rushed orders, giving by itself
// on paydays, and hired mercenaries (public/js/game/war/hired.js), in a hosted war. Needs the game and Remake.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { bootWar, gamePath } from '../war/headless.mjs';

const mod = process.env.SWR_REMAKE || 'C:/Program Files (x86)/Steam/steamapps/workshop/content/32470/3372762649';
let installed = existsSync(mod);
try {
  gamePath();
} catch {
  installed = false;
}
if (!installed) {
  console.log('skipped: no game install or no Remake at', mod);
  process.exit(0);
}
const { WarSeats } = await import('../war/warseats.mjs');
const { db } = await import('../public/js/gamedata.js');
const { placeStartingForce, snapshotGalaxy } = await import('../public/js/game/galaxy.js');
const { HIRE, hiredShips } = await import('../public/js/game/war/hired.js');
const { officerPowers } = await import('../public/js/game/war/officergalaxy.js');
const { RUSH_SECONDS } = await import('../public/js/game/war/commander.js');
const { isMegaHull } = await import('../public/js/game/war/ai/megaships.js');
const war = await bootWar({ mod }),
  { game, galaxy: g } = war,
  { ai } = game,
  seats = new WarSeats(war, { on() {}, send() {}, admit() {}, kick() {}, admitted: new Set() }),
  sit = (id, faction, type) => {
    assert.ok(seats.order(id, { c: 'place', faction, type, name: id }), id);
    const c = game.seats.get(id);
    c.state.credits = 1e6;
    return c;
  },
  run = async n => {
    for (const end = g.time + n; g.time < end; ) await war.step();
  },
  E = sit('emp', 'Empire', 'Victory_Destroyer'),
  order = o => seats.order('emp', o);
await run(3);
const p = g.planets[E.fleet().planet];
p.spaceLevel = 5; // (the capital begins without a shipyard)
placeStartingForce(p, 'Empire', db.type('GC_Shipyard2_E'), g.fleets);
await run(6);
const s = E.state,
  small = E.options(p, 'space').filter(t => !isMegaHull(t) && t.num('Population_Value', 0) <= 30),
  dear = small.reduce((a, b) => (E.price(p, b) > E.price(p, a) ? b : a)),
  build = () => {
    assert.ok(order({ c: 'build', p: p.index, type: dear.name }));
    return p.production.space.filter(q => E.ordered(q)).at(-1);
  };
{
  const had = s.credits,
    q = build(),
    price = had - s.credits,
    rush = () => order({ c: 'rush', p: p.index, id: q.orderId });
  assert.equal(E.rushCost(q), price, 'its price again, before any of it is built');
  s.credits = 10;
  assert.ok(!rush(), 'not without the credits');
  s.credits = had - price;
  assert.ok(!order({ c: 'rush', p: p.index, id: 'x' }) && !order({ c: 'rush', p: -1, id: q.orderId }));
  assert.ok(rush());
  assert.equal(s.credits, had - 2 * price);
  assert.equal(q.left, RUSH_SECONDS);
  assert.ok(!rush(), 'once');
  assert.equal(snapshotGalaxy(g).planets[p.index].production.space.find(x => x.orderId === q.orderId).rushed, price, 'kept in a save');
  assert.ok(order({ c: 'cancel', p: p.index, id: q.orderId }));
  assert.equal(s.credits, had, 'a cancelled order gives all of it back');
  assert.ok(!s.pending.length);
  // the yard loses it
  const w = build();
  assert.ok(order({ c: 'rush', p: p.index, id: w.orderId }));
  p.production.space = p.production.space.filter(x => x !== w);
  E.refundLost();
  assert.equal(s.credits, had, 'and so does a lost one');
  // half built, half the price; and it comes
  const h = build(),
    ships = s.nids.length;
  h.left = h.total / 2;
  assert.equal(E.rushCost(h), Math.ceil(price / 2));
  h.type = E.megaOptions()[0];
  assert.match(E.rushBlock(p, h), /mega/);
  h.type = dear;
  assert.ok(order({ c: 'rush', p: p.index, id: h.orderId }));
  await run(RUSH_SECONDS + 2);
  assert.equal(s.nids.length, ships + 1, 'ready');
  assert.ok(
    E.fleet().units.some(u => u.nid === s.nids.at(-1)),
    'and with the fleet'
  );
  console.log('ok   an order is rushed for its price again, and every refund gives that back');
}
{
  const payday = async () => {
    const { cycle } = g.fiscal;
    while (g.fiscal.cycle === cycle) await war.step();
    await war.step();
  };
  for (const n of [-1, 1.5, '5', NaN, undefined]) assert.ok(!order({ c: 'overflow', n }), String(n));
  s.credits = 300000;
  await payday();
  assert.ok(s.credits >= 300000, 'nothing by itself unless asked');
  assert.ok(order({ c: 'overflow', n: 200000 }));
  const told = seats.events.length,
    given = () => ai.sides.get('EMPIRE').gifts;
  await payday();
  assert.ok(s.credits >= 200000 && s.credits < 201000, String(s.credits));
  assert.ok(s.given >= 100000);
  s.credits += 50000;
  await payday();
  assert.equal(given().log.filter(e => e.who === 'emp').length, 1, 'one line for all of it');
  assert.equal(given().log[0].n, s.given);
  assert.ok(!seats.events.slice(told).some(e => e.args[0] === 'warGift' && e.args[1] === 'gave'), 'and no news each time');
  assert.ok(order({ c: 'overflow', n: null }));
  s.credits = 300000;
  await payday();
  assert.ok(s.credits >= 300000, 'off');
  console.log('ok   what is over the chosen amount goes to the war chest on paydays');
}
{
  const side = ai.sides.get('EMPIRE'),
    fleets = () => [...ai.sides.get('EMPIRE').fleets.values()].filter(f => f.kind === 'hired'),
    where = f => [...ai.locate(f, ai.index(ai.sides.get('EMPIRE'))).keys()],
    power = () => officerPowers(E).find(o => o.id === 'hire');
  for (const tech of [1, 3, 4, 5]) {
    const list = hiredShips(tech),
      pop = list.reduce((n, t) => n + t.num('Population_Value', 0), 0);
    assert.ok(pop >= 80 && pop <= 100, `tech ${tech}: ${pop}`);
    assert.ok(!list.some(isMegaHull));
  }
  s.credits = HIRE.cost - 1;
  assert.match(power().block, /^Costs 150,000/);
  assert.ok(!order({ c: 'power', id: 'hire' }));
  s.credits = HIRE.cost + 5;
  const pop = E.population(),
    mine = s.nids.length;
  assert.ok(order({ c: 'power', id: 'hire' }));
  assert.equal(s.credits, 5);
  const [f] = fleets(),
    nids = [...f.members];
  assert.equal(nids.length > 5, true);
  assert.deepEqual([E.population(), s.nids.length], [pop, mine], 'none of them are the commander’s');
  s.credits = 1e6;
  assert.match(power().block, /^Ready in/);
  assert.ok(!order({ c: 'power', id: 'hire' }), 'not again yet');
  assert.match(power().text, /10 minutes more/);
  // a second player of the side may, a third not
  const others = ['e2', 'e3'].map(id => sit(id, 'Empire', 'Victory_Destroyer')),
    hires = id => seats.order(id, { c: 'power', id: 'hire' });
  assert.ok(hires('e2'));
  assert.ok(!hires('e3'));
  assert.equal(others[1].state.credits, 1e6);
  // it follows the commander, through a save
  await run(12);
  ai.restore(JSON.parse(JSON.stringify(ai.snapshot())));
  const next = g.links[p.index].map(l => g.planets[l.to]).find(q => q.owner === 'Empire' && !game.warZones?.at(q.index));
  assert.ok(next, 'a world to fly to');
  assert.ok(order({ c: 'move', f: ['n', E.fleet().nid], to: next.index, path: [next.index] }));
  for (let i = 0; i < 90 && !(where(fleets()[0]).length === 1 && where(fleets()[0])[0] === next.index); i++) await run(2);
  assert.deepEqual(where(fleets()[0]), [next.index], 'it is where the commander is');
  assert.equal(new Set(fleets()[0].members).size, nids.length, 'nothing is added to it');
  // time is up: not out of a battle, then all of it goes
  const now = fleets()[0],
    there = () => g.fleets.flatMap(x => x.units).filter(u => nids.includes(u.nid)).length,
    { at } = game.warZones;
  now.until = ai.time;
  game.warZones.at = () => ({});
  ai.hiredNext = 0;
  await war.step();
  assert.equal(there(), nids.length, 'it stays while it fights');
  game.warZones.at = at;
  await run(4);
  assert.equal(there(), 0);
  assert.ok(!fleets().some(x => x.id === now.id));
  assert.equal(s.hired, undefined);
  assert.ok(side);
  console.log('ok   mercenaries come, follow, take no population and leave');
}
process.exit(0);
