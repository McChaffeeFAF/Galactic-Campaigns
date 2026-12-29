// Galactic War fork (GPL-3.0-or-later): a world nobody fought for is claimed over a minute, for all to see (war/capture.js, war/sandboxzones.js; decision 443).
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
const mod = process.env.SWR_TEST_MOD || 'C:/Program Files (x86)/Steam/steamapps/workshop/content/32470/3372762649';
const { bootWar, gamePath } = await import('../war/headless.mjs');
try {
  gamePath();
  if (!existsSync(mod)) throw 0;
} catch {
  console.log('skipped: no game install or no Remake at', mod);
  process.exit(0);
}
const war = await bootWar({ mod, seed: 5 }),
  { db } = await import('../public/js/gamedata.js'),
  { CLAIM_HOLD, claimLeft, stepCapture } = await import('../public/js/game/war/capture.js'),
  { drawClaimMark, zoneCountdowns } = await import('../public/js/game/war/sandboxzones.js'),
  { snapshotGalaxy, stampIds } = await import('../public/js/game/galaxy.js'),
  { game, galaxy: g } = war;

const world = g.planets.find(p => p.owner === 'Independents' && !p.background && !p.warPlaceholder && !p.destroyed);
g.fleets = g.fleets.filter(f => f.leg || f.planet !== world.index);
const empty = owner =>
  Object.assign(world, { owner, station: null, stationOwner: null, spaceLevel: 0, lastSpaceConflict: undefined, warFought: undefined });
const arrive = (owner, type) => {
  const f = { owner, planet: world.index, units: [{ type: db.type(type), owner }], path: [], dest: -1, leg: null, pos: null, slot: 0 };
  g.fleets.push(f);
  stampIds(g);
  return f;
};
const zones = { zones: new Map(), at: p => [...zones.zones.values()].find(z => z.p === p) || null };
/** The check, `s` seconds on. */
const later = s => {
  g.time += s;
  g.warNextCapture = 0;
  stepCapture(game, zones);
  return world.owner;
};

empty('RebelAlliance');
let fleet = arrive('Empire', 'Star_Destroyer');
assert.equal(later(1), 'RebelAlliance', 'not on arrival');
assert.deepEqual({ ...world.warClaim }, { by: 'Empire', since: g.time });
assert.equal(claimLeft(g, world), CLAIM_HOLD);
assert.equal(later(CLAIM_HOLD - 5), 'RebelAlliance');
assert.equal(claimLeft(g, world), 5);
assert.deepEqual(snapshotGalaxy(g).planets[world.index].extra.warClaim, world.warClaim, 'every page and save has it');

// what is shown: the ring for everyone, the list for those it concerns
const said = [],
  arcs = [],
  ctx = new Proxy(
    {},
    {
      get: (t, k) => t[k] ?? ((...a) => (k === 'fillText' ? said.push(a[0]) : k === 'arc' ? arcs.push(a) : 0)),
      set: (t, k, v) => ((t[k] = v), true)
    }
  );
const page = faction => ({ galaxy: g, warZones: zones, commander: { faction, fleet: () => null }, factionColor: () => [1, 0.5, 0] });
drawClaimMark(page('CriminalUnderworld'), ctx, world.index, { x: 10, y: 10 }, 1, 1);
assert.deepEqual(said, ['Claim 00:05']);
assert.ok(Math.abs((arcs[1][4] - arcs[1][3]) / (2 * Math.PI) - 55 / 60) < 1e-9, 'the ring is that far closed');
assert.match(zoneCountdowns(page('RebelAlliance'))[0].text, /^Losing .+ 00:05$/, 'its owner is told');
assert.deepEqual(zoneCountdowns(page('CriminalUnderworld')), []);
const mine = page('Empire');
mine.commander.fleet = () => fleet;
assert.match(zoneCountdowns(mine)[0].text, /^Claiming .+ 00:05$/);

// it leaves: the claim is lost, and starts anew
g.fleets.splice(g.fleets.indexOf(fleet), 1);
later(1);
assert.equal(world.warClaim, undefined, 'gone with the fleet');
{
  // and a page that had it hears so, through the wire
  const wire = snapshotGalaxy(g).planets[world.index].extra;
  assert.equal(JSON.parse(JSON.stringify(wire)).warClaim, null);
}
fleet = arrive('Empire', 'Star_Destroyer');
later(1);
assert.equal(claimLeft(g, world), CLAIM_HOLD);
// someone comes to fight for it: no claim while they are there
later(30);
const rival = arrive('CriminalUnderworld', 'Star_Destroyer');
later(2);
assert.equal(world.warClaim, undefined, 'contested: the claim is lost');
g.fleets.splice(g.fleets.indexOf(rival), 1);
later(2);
assert.equal(later(CLAIM_HOLD), 'Empire', 'held for a minute: taken');
assert.equal(world.warClaim, undefined);
assert.equal(later(2), 'Empire');

// won in a battle: at once
empty('RebelAlliance');
zones.zones.set(1, { p: world.index, players: [], running: { id: 1 } });
later(2);
assert.equal(world.owner, 'RebelAlliance', 'not while it goes on');
zones.zones.clear();
assert.equal(later(2), 'Empire', 'a won battle needs no claim');
empty('RebelAlliance');
world.lastSpaceConflict = g.time;
assert.equal(later(2), 'Empire');
// a zone that closed without a battle is none
empty('RebelAlliance');
zones.zones.set(1, { p: world.index, players: [] });
later(30);
zones.zones.clear();
assert.equal(later(2), 'RebelAlliance');
assert.equal(claimLeft(g, world), CLAIM_HOLD);
// an ally that comes, even one whose fleet is older, takes nobody's claim
later(50);
const { allied } = await import('../public/js/game/galacticrelation.js'),
  ally = [...db.factions.values()].map(f => f.name).find(f => f !== 'Empire' && allied(f, 'Empire') && !allied(f, 'RebelAlliance'));
if (ally) {
  const friend = arrive(ally, 'Star_Destroyer');
  g.fleets.unshift(g.fleets.pop());
  assert.equal(later(2), 'RebelAlliance');
  assert.equal(world.warClaim.by, 'Empire');
  g.fleets.splice(g.fleets.indexOf(friend), 1);
} else console.log('(no side allied to the Empire to test with)');
// nor does the engine's own politics hand over an orbit
const { stepPolitics } = await import('../public/js/game/galacticpolitics.js');
empty('RebelAlliance');
const reach = world.type.bool;
world.type.bool = function (k, d) {
  return k === 'Planet_Surface_Accessible' ? false : reach.call(this, k, d);
};
world.politicalValue ??= 0;
world.politicalChecked = undefined;
world.groundStructures = world.garrison = [];
assert.ok(g.warNoGround);
stepPolitics(g, 0.1);
assert.equal(world.owner, 'RebelAlliance');
delete world.type.bool;
console.log('PASS: war claim: a minute alone in orbit, shown to all, lost when left or contested, and none after a battle');
process.exit(0);
