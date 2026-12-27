// Galactic War fork (GPL-3.0-or-later): routes, orders left behind, time to join a waiting battle, and the enemy's heroes last seen
// (DESIGN.md §6 decisions 352 and 353), in a real war. Needs the game and Remake.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
const { bootWar, gamePath } = await import('../war/headless.mjs');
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
const { Commander, newCommanderState } = await import('../public/js/game/war/commander.js');
const { refitCost } = await import('../public/js/game/war/commanderkit.js');
const { JOIN_SECONDS } = await import('../public/js/game/war/conflictzones.js');
const { wayTo, wayText, heldBack } = await import('../public/js/game/war/wayfinding.js');
const { heardOf, lookOut, sorted, whereSeen } = await import('../public/js/game/war/sightings.js');
const { goalHeld } = await import('../public/js/game/war/ai/goals.js');
const { hostilePlace } = await import('../public/js/game/airoute.js');

const war = await bootWar({ mod, holdSeconds: 180 });
const { game, galaxy: g } = war;
new WarSeats(war, { on() {}, send() {}, admit() {}, kick() {} });
const seat = (id, faction, type, name) => {
  const c = new Commander(game, { ...newCommanderState(faction), id });
  c.setName(name);
  assert.ok(c.place(c.flagshipOptions().find(t => t.name === type)));
  g.warSeats[id] = c.state;
  game.seats.set(id, c);
  return c;
};
const E = seat('e', 'Empire', 'Venator_Star_Destroyer_E', 'Ada'),
  R = seat('r', 'RebelAlliance', 'Dauntless_Cruiser_RA', 'Ren');
const at = name => g.planets.find(p => p.name === name);
const put = (c, p) => {
  const f = c.fleet();
  Object.assign(f, { planet: p.index, leg: null, path: [], pos: p.pos.slice() });
  return f;
};
// a player's own rules stand in for the fog, which the host has none of
const rules = f => ({
  route: (p, last) => (p.background || p.warPlaceholder || p.restricted ? null : !last && hostilePlace(g, p, f.owner) ? null : 0),
  known: () => true,
  hostile: p => hostilePlace(g, p, f.owner)
});

{
  // a free way has its jumps and its time; a barred one the worlds in it
  const f = put(E, at('Coruscant_GC')),
    way = wayTo(g, f, at('Anaxes_GC').index, rules(f));
  assert.equal(way.path.length, 1);
  assert.ok(way.seconds > 1 && way.seconds < 600, String(way.seconds));
  assert.match(wayText(g, way), /^1 jump, \d+:\d\d$/);
  const r = R.fleet(),
    no = wayTo(g, r, at('Coruscant_GC').index, rules(r));
  assert.ok(!no.path && no.blocked.length > 0);
  for (const p of no.blocked) assert.ok(hostilePlace(g, g.planets[p], 'RebelAlliance'), 'only what is in the way');
  assert.ok(!no.blocked.includes(at('Coruscant_GC').index), 'not the world itself');
  assert.equal(wayTo(g, f, f.planet, rules(f)), null);
}

{
  // a yard left behind: warned once, then refunded; with the Supply train the ship is finished and comes after
  const yard = g.planets.find(p => p.owner === 'Empire' && (put(E, p), E.yard() === p && E.options(p, 'space').length));
  assert.ok(yard, 'an Imperial yard');
  E.state.credits = 1e6;
  const cheap = E.options(yard, 'space').sort((a, b) => a.num('Build_Cost_Credits', 0) - b.num('Build_Cost_Credits', 0))[0],
    next = g.links[yard.index].map(l => g.planets[l.to]).find(p => p.owner === 'Empire' && !p.background);
  assert.ok(next, 'a friendly world beside it');
  const before = E.state.credits;
  assert.ok(E.queue(yard, cheap));
  assert.equal(E.ordersLeft(next.index).length, 1);
  assert.equal(E.ordersLeft(yard.index).length, 0);
  const lines = [],
    page = { galaxy: g, commander: E, showScreenText: l => lines.push(l.text) };
  assert.equal(heldBack(page, E.fleet(), next.index), true, 'told first');
  assert.match(lines[0], /not finished.*refunded/);
  assert.equal(heldBack(page, E.fleet(), next.index), false, 'then it goes');
  put(E, next);
  E.refundAway();
  assert.equal(E.state.credits, before, 'refunded in full');

  put(E, yard);
  const full = refitCost(E.state, 'guns');
  E.state.skills = { logistics: [0, 0, 0, 0, 1], engineer: [0, 0, 0, 0, 1] };
  const fx = E.skillFx();
  assert.ok(fx.train, 'the Supply train is taken');
  assert.equal(refitCost(E.state, 'guns'), Math.round(full * 0.85), 'and Field yards');
  const order = E.queue(yard, cheap);
  assert.ok(order);
  assert.equal(E.ordersLeft(next.index).length, 0, 'nothing is lost by leaving');
  put(E, next);
  E.refundAway();
  assert.ok(yard.production.space.includes(order), 'still being built');
  const had = E.state.nids.length;
  order.left = 0.01;
  for (let i = 0; i < 30 * 240 && !(E.state.nids.length > had && !E.state.coming?.length); i++) {
    const f = E.fleet();
    if (f.planet !== next.index) put(E, next);
    await war.step();
  }
  assert.equal(E.state.nids.length, had + 1, 'it was finished');
  const ship = E.state.nids.at(-1);
  assert.ok(
    E.fleet().units.some(u => u.nid === ship),
    'and has joined the fleet'
  );
  E.state.skills = {};
}

{
  // whoever comes to a waiting battle has a minute, once; the other side hears of them
  const zones = game.warZones,
    p = at('Aargau_GC'),
    told = [];
  game.warFoe = (planet, what) => told.push([planet.name, what]);
  zones.zones.clear();
  put(E, p);
  const zone = zones.hold(p.index, 'RebelAlliance', 'Empire');
  zone.sides = [['RebelAlliance'], ['Empire']];
  zone.until = g.time + 5;
  zones.greet(zone);
  assert.equal(zone.until, g.time + JOIN_SECONDS);
  assert.deepEqual([told.length, told[0][1].name, told[0][1].against], [1, 'Ada', ['RebelAlliance']]);
  zone.until = g.time + 5;
  zones.greet(zone);
  assert.equal(zone.until, g.time + 5, 'only once');
  put(R, p);
  zones.greet(zone);
  assert.equal(zone.until, g.time + JOIN_SECONDS, 'the next player has theirs');
  assert.equal(told.length, 2);
  zones.zones.clear();
}

{
  // sightings: in sight, then remembered where they were
  const p = at('Coruscant_GC'),
    all = [E, R].map(c => ({ id: c.state.id, faction: c.faction, nids: c.state.nids, flagship: c.state.flagshipNid, name: c.name })),
    seen = new Map(),
    kept = g.visibility;
  put(R, p);
  const planets = g.planets.map(() => ({ discovered: true, mask: 0, fleetContents: false }));
  g.visibility = { planets };
  lookOut(g, 'Empire', all, seen);
  assert.ok(!seen.has('player:r'), 'the fog hides them');
  planets[p.index].fleetContents = true;
  lookOut(g, 'Empire', all, seen);
  assert.deepEqual([seen.get('player:r').planet, seen.get('player:r').now], [p.index, true]);
  assert.ok(!seen.has('player:e'), 'nobody of their own');
  assert.equal(sorted(seen)[0].id, 'player:r', 'players lead');
  assert.match(whereSeen(g, seen.get('player:r')), / now$/);
  put(R, at('Hoth_GC'));
  g.time += 65;
  lookOut(g, 'Empire', all, seen);
  assert.deepEqual([seen.get('player:r').planet, seen.get('player:r').now], [p.index, false], 'where they were');
  assert.match(whereSeen(g, seen.get('player:r')), /^Last seen at .*, 1:05 ago$/);
  for (const f of g.fleets) for (const u of f.units) if (R.owns(u)) u.dead = true;
  planets[p.index].fleetContents = false;
  lookOut(g, 'Empire', all, seen);
  assert.ok(seen.has('player:r'), "a death nobody saw doesn't show");
  planets[p.index].fleetContents = true;
  lookOut(g, 'Empire', all, seen);
  assert.ok(!seen.has('player:r'), 'and no more once the side looks there again');
  // word of them at a battle counts as a sighting
  heardOf(g, seen, all[1], at('Hoth_GC').index);
  assert.match(whereSeen(g, seen.get('player:r')), /^Last seen at .*, 0:00 ago$/);
  g.visibility = kept;
}

{
  const ai = { era: { level: 3 }, time: 250 };
  assert.deepEqual(goalHeld(ai, { met: 0, have: 2, need: 2 }), [250, 600]);
  assert.equal(goalHeld(ai, { have: 1, need: 2 }), null);
  assert.equal(goalHeld(ai, { met: 0, have: 2, need: 2, done: true }), null);
}
console.log('ok');
process.exit(0);
