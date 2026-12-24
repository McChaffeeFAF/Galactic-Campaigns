// Galactic War fork (GPL-3.0-or-later): past enemy worlds (war/bypass.js, decisions 32, 108 and 235), and ships the mod gives no
// hyperspace speed (war/typeoverlay.js applyWarHyperspace). Stand-in data, no game install.
import assert from 'node:assert/strict';
import { db, ObjType } from '../public/js/gamedata.js';
import { bribeQuote, orderMove, stepFleets } from '../public/js/game/fleets.js';
import { STATUS } from '../public/js/game/airoute.js';
import { humanReach } from '../public/js/game/humanroute.js';
import { BYPASS, bypassRoute } from '../public/js/game/war/bypass.js';
import { orders } from '../public/js/game/galacticnet.js';
import { applyWarHyperspace, WAR_HYPERSPACE } from '../public/js/game/war/typeoverlay.js';

const set = (o, values) => (Object.entries(values).forEach(([k, v]) => o.props.set(k.toLowerCase(), [String(v)])), o);
const ship = (name, values) => set(new ObjType('SpaceUnit', name), { Population_Value: 5, ...values });
for (const n of ['Empire', 'RebelAlliance', 'CriminalUnderworld'])
  db.factions.set(n.toUpperCase(), set(new ObjType('Faction', n), { Hyperspace_Speed_Factor: 1 }));
db.constants = new ObjType('GameConstants', 'GameConstants');
const FRIGATE = ship('Frigate', { Hyperspace: 'Yes', Hyperspace_Speed: 1, Build_Cost_Credits: 2000 });

/** A line of worlds, each with its owner; a second, longer way round when asked for. */
function line(owners, extra = []) {
  const planets = owners.map((owner, index) => ({
    index,
    name: 'P' + index,
    owner,
    pos: [index * 100, 0, 10],
    radius: 0,
    spaceLevel: owner === 'Neutral' ? 0 : 1,
    type: FRIGATE
  }));
  const links = planets.map(() => []),
    join = (a, b, cost = 100) => (links[a].push({ to: b, cost }), links[b].push({ to: a, cost }));
  for (let i = 1; i < owners.length; i++) if (!extra.length || i < owners.length - extra.length) join(i - 1, i);
  for (const [a, b, cost] of extra) join(a, b, cost);
  const g = {
    warNoGround: true,
    time: 0,
    planets,
    links,
    routes: [],
    fleets: [],
    humans: ['x'],
    players: ['Empire', 'RebelAlliance', 'CriminalUnderworld'].map(faction => ({ faction, credits: 1000 }))
  };
  return g;
}
const put = (g, owner, planet, n = 1) => (
  g.fleets.push({ owner, planet, units: Array.from({ length: n }, () => ({ type: FRIGATE })), path: [], dest: -1, leg: null, slot: 0 }),
  g.fleets.at(-1)
);
const credits = (g, f) => g.players.find(p => p.faction === f).credits;
const fly = g => {
  const stops = [];
  for (let i = 0; i < 400 && g.fleets.some(f => f.leg); i++) stepFleets(g, 10, (f, p) => stops.push(p));
  return stops;
};
const AI = { status: STATUS.ENEMY_UNDEFENDED };

for (const options of [AI, { human: true }]) {
  // the Rebels, for nothing, past two enemy worlds without a stop
  let g = line(['RebelAlliance', 'Empire', 'Empire', 'RebelAlliance']),
    f = put(g, 'RebelAlliance', 0);
  assert.ok(orderMove(g, f, 3, null, null, options));
  assert.deepEqual(fly(g), [3], 'one stop, at the far end');
  assert.equal(credits(g, 'RebelAlliance'), 1000);
  assert.deepEqual({ ...g.warBypass.RebelAlliance }, { times: 1, ships: 1, worlds: 2, paid: 0 });
  // the Underworld pays for each world; the Empire doesn't get it
  g = line(['CriminalUnderworld', 'Empire', 'Empire', 'CriminalUnderworld']);
  f = put(g, 'CriminalUnderworld', 0, 2);
  const toll = 2 * 2000 * BYPASS.CRIMINALUNDERWORLD * 2;
  assert.equal(bypassRoute(g, f, 3).toll, toll);
  assert.ok(orderMove(g, f, 3, null, null, options));
  assert.equal(credits(g, 'CriminalUnderworld'), 1000 - toll);
  assert.equal(credits(g, 'Empire'), 1000);
  assert.deepEqual(fly(g), [3]);
  // without the money it stays, and nothing is taken
  g.players[2].credits = 1;
  let denied = 0;
  assert.equal(orderMove(g, f, 0, null, null, { ...options, denied: () => denied++ }), false);
  assert.deepEqual([denied, f.planet, credits(g, 'CriminalUnderworld')], [1, 3, 1]);
  // the Empire has to break through
  g = line(['Empire', 'RebelAlliance', 'RebelAlliance', 'Empire']);
  assert.equal(orderMove(g, put(g, 'Empire', 0), 3, null, null, options), false);
  // never to an enemy world, nor to a destroyed one of its own
  g = line(['RebelAlliance', 'Empire', 'Empire', 'RebelAlliance']);
  assert.equal(orderMove(g, put(g, 'RebelAlliance', 0), 2, null, null, options), false);
  g.planets[3].destroyed = true;
  assert.equal(orderMove(g, g.fleets[0], 3, null, null, options), false);
  // only in the war
  g = line(['RebelAlliance', 'Empire', 'RebelAlliance']);
  delete g.warNoGround;
  assert.equal(orderMove(g, put(g, 'RebelAlliance', 0), 2, null, null, options), false);
}
{
  // a free way, however long, is taken first: nothing is paid
  const g = line(
    ['CriminalUnderworld', 'Empire', 'CriminalUnderworld', 'Neutral'],
    [
      [0, 3, 900],
      [3, 2, 900]
    ]
  );
  g.links[1].length || assert.fail('the short way exists');
  const f = put(g, 'CriminalUnderworld', 0);
  assert.ok(orderMove(g, f, 2, null, null, AI));
  assert.deepEqual(f.path, [3, 2]);
  assert.equal(credits(g, 'CriminalUnderworld'), 1000);
  assert.equal(f.warRaid, undefined);
}
{
  // the destination is lost while they fly: on to the nearest world still theirs, for nothing more, not alone into the enemy's
  const g = line(['CriminalUnderworld', 'Empire', 'Empire', 'CriminalUnderworld', 'Empire', 'CriminalUnderworld']),
    f = put(g, 'CriminalUnderworld', 0);
  assert.ok(orderMove(g, f, 5, null, null, AI));
  const left = credits(g, 'CriminalUnderworld');
  g.planets[5].owner = 'Empire';
  assert.deepEqual(fly(g), [0], 'lost at once: back home, the nearest');
  assert.equal(credits(g, 'CriminalUnderworld'), left);
  // home gone too: the nearest is ahead
  assert.ok(orderMove(g, f, 3, null, null, AI));
  const after = credits(g, 'CriminalUnderworld');
  g.planets[3].owner = g.planets[0].owner = 'Empire';
  g.planets[4].owner = 'CriminalUnderworld';
  assert.deepEqual(fly(g), [4]);
  assert.equal(credits(g, 'CriminalUnderworld'), after);
}
{
  // a player's own ships: from their own credits, not the faction's
  const g = line(['CriminalUnderworld', 'Empire', 'CriminalUnderworld']),
    f = put(g, 'CriminalUnderworld', 0);
  f.units[0].nid = 9;
  g.warSandbox = { commander: { nids: [9], credits: 150 } };
  assert.ok(orderMove(g, f, 2, null, null, { human: true }));
  assert.deepEqual([g.warSandbox.commander.credits, credits(g, 'CriminalUnderworld')], [50, 1000]);
  fly(g);
  assert.equal(orderMove(g, f, 0, null, null, { human: true }), false, 'the faction is rich, they are not');
}
{
  // what a player sees: the far world lights up, the enemy ones past the first don't, and the price shows
  const g = line(['CriminalUnderworld', 'Empire', 'Empire', 'CriminalUnderworld']),
    f = put(g, 'CriminalUnderworld', 0);
  assert.deepEqual([...humanReach(g, f)].sort(), [0, 1, 3]);
  assert.equal(bribeQuote(g, f, 3, 'CriminalUnderworld'), 200);
  // not through worlds not found yet
  g.visibility = { planets: g.planets.map(p => ({ discovered: p.index !== 2, mask: 0 })) };
  assert.deepEqual([...humanReach(g, f)].sort(), [0, 1]);
  assert.equal(bribeQuote(g, f, 3, 'CriminalUnderworld'), 0);
}
{
  // the mod's corvettes without a speed get one; a gun that never moves doesn't, nor one that has its own
  const types = new Map([
    ['FORAY', ship('Foray', {})],
    ['GUN', ship('Galaxy_Gun_E', {})],
    ['FRIGATE', FRIGATE],
    ['DUMMY', set(new ObjType('SpaceUnit', 'Dummy'), {})]
  ]);
  assert.deepEqual(applyWarHyperspace({ types }), ['Foray']);
  assert.equal(types.get('FORAY').num('Hyperspace_Speed'), WAR_HYPERSPACE);
  assert.deepEqual(applyWarHyperspace({ types }), [], 'once');
  // one a save holds in mid-air at speed 0 flies on
  const g = line(['Empire', 'Empire']),
    f = put(g, 'Empire', 0);
  f.units = [{ type: types.get('FORAY') }];
  assert.ok(orderMove(g, f, 1, null, null, AI));
  f.leg.speed = 0;
  assert.deepEqual(fly(g), [1]);
}
{
  // a network order carries the way: another machine, which knows other worlds, flies the same one for the same price
  const g = line(['CriminalUnderworld', 'Empire', 'Empire', 'CriminalUnderworld']);
  put(g, 'CriminalUnderworld', 0);
  g.fleets[0].units[0].nid = 1;
  const sent = JSON.parse(JSON.stringify(orders.move(g, g.fleets[0], 3)));
  assert.deepEqual([sent.path, sent.pass], [null, [1, 2, 3]]);
  g.visibility = { planets: g.planets.map(p => ({ discovered: p.index === 0, mask: 0 })) };
  const f = g.fleets[0],
    go = pass => orderMove(g, f, 3, null, null, { human: false, path: null, pass });
  assert.ok(!go([2, 3]) && !go([1, 2]), 'only along lanes, and to where it was ordered');
  g.planets[3].owner = 'Empire';
  assert.ok(!go(sent.pass), 'nor to a world that was lost meanwhile');
  g.planets[3].owner = 'CriminalUnderworld';
  assert.ok(go(sent.pass));
  assert.equal(credits(g, 'CriminalUnderworld'), 1000 - 2 * 2000 * BYPASS.CRIMINALUNDERWORLD);
  assert.deepEqual(f.warRaid.past, [1, 2]);
  assert.deepEqual(fly(g), [3], 'without a stop');
  // with a free way there is nothing to pass
  const h = line(['RebelAlliance', 'RebelAlliance']);
  assert.ok(!('pass' in orders.move(h, put(h, 'RebelAlliance', 0), 1)));
}
console.log('war bypass: ok');
