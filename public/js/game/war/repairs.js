// Galactic War fork (GPL-3.0-or-later): lasting damage and repairs in the war (DESIGN.md §6 decision 369).
//
// A warship comes out of a battle with the hull and the crippled parts it had, and has them until it is repaired; its shields come back by
// themselves. Repairs cost nothing but time: every ship of a fleet parked at a friendly world with nobody to fight there is repaired
// at once, the quicker with a shipyard. The computer's fleets follow the same rules, and badly damaged ones stay at home meanwhile.
//
// What a ship keeps is upstream's lasting damage (shiprecords.js), which a mod's <Battle_Rules> can switch on: `record.kept`, its hull and
// each part as a share of full health. The war switches it on for itself. Craft and heroes in ships of their own story don't keep any.
import { checkedDamage, hullOf, isShip, keepAfterAutoBattle, lostHardpoints, repair } from '../shiprecords.js';
import { allied } from '../galacticrelation.js';
import { isWarGalaxy } from './wargalaxy.js';

/** PROVISIONAL, all of them. */
export const REPAIRS = {
  yard: 2, // seconds for each population of a ship that is all but wrecked, at a world with a shipyard,
  world: 4, // ... and at any other friendly world
  least: 10, // no wreck takes less
  every: 5, // seconds between looks
  autoResolve: 0.5, // a battle nobody fought: the survivors' hulls lose this much of the share of its strength their side lost
  hold: 0.7 // a computer fleet in worse shape than this on average attacks nobody while it can be repaired
};

/** The rules of a war battle: the mods' own (or none), and lasting damage. */
export const warShipRules = rules => ({ ...rules, lastingDamage: { autoResolve: REPAIRS.autoResolve, hint: 'repaired at your worlds' } });
/** ... for a galaxy, as it was when it isn't a war's. */
export const shipRulesOf = (galaxy, rules) => (isWarGalaxy(galaxy) ? warShipRules(rules) : rules);

const popOf = u => (u.carries || u.type)?.num('Population_Value', 0) || 0;
const alive = u => !u.dead;

/** How badly a ship is damaged, 0 to 1: its hull or its worst part. */
export function damageLeft(record) {
  const k = record?.kept;
  if (!k) return 0;
  return Math.max(0, 1 - (k.hull ?? 1), ...(k.points || []).map(p => 1 - p));
}

/** Whether a world repairs a faction's ships: 'yard', 'world', or null. `fought(p)`: whether there is a battle at planet p. */
export function repairsAt(g, p, owner, fought = () => false) {
  const planet = g.planets[p];
  if (!planet?.owner || planet.destroyed || planet.background || !allied(planet.owner, owner) || fought(p)) return null;
  const yard = (planet.orbitalStructures || []).some(u => alive(u) && /SHIPYARD/i.test(u.type?.name || '') && allied(u.owner, owner));
  return yard ? 'yard' : 'world';
}

/** Seconds a ship still needs at such a place. */
export const repairSeconds = (record, place) => damageLeft(record) * Math.max(REPAIRS.least, popOf(record) * REPAIRS[place]);

const battleAt = game => p => !!game.warZones?.zones && [...game.warZones.zones.values()].some(z => z.p === p);

/** A step of the galaxy: repairs what is parked at a friendly world. */
export function stepRepairs(game) {
  const g = game.galaxy;
  if (!isWarGalaxy(g)) return;
  const last = (game.warRepairedAt ??= g.time),
    dt = g.time - last;
  if (dt < REPAIRS.every) return;
  game.warRepairedAt = g.time;
  const fought = battleAt(game),
    places = new Map();
  for (const f of g.fleets) {
    if (f.leg || !(f.planet >= 0) || !f.units.some(u => u.kept)) continue;
    const at = f.planet + '|' + f.owner;
    if (!places.has(at)) places.set(at, repairsAt(g, f.planet, f.owner, fought));
    const place = places.get(at);
    if (!place) continue;
    for (const u of f.units) if (alive(u) && damageLeft(u) > 0) repair(u, dt / Math.max(REPAIRS.least, popOf(u) * REPAIRS[place]), true);
  }
}

/**
 * How a set of ships is: { hull: the mean by population, worst, damaged: how many, crippled: parts, seconds: until all are whole where
 * they are, or null when they aren't repaired there }.
 */
export function shapeOf(game, units, planet = -1, owner = null) {
  const ships = units.filter(u => alive(u) && isShip(u)),
    place = planet >= 0 && owner ? repairsAt(game.galaxy, planet, owner, battleAt(game)) : null;
  let pop = 0,
    sum = 0,
    worst = 1,
    crippled = 0,
    damaged = 0,
    seconds = 0;
  for (const u of ships) {
    const n = Math.max(1, popOf(u)),
      hull = hullOf(u);
    pop += n;
    sum += n * hull;
    worst = Math.min(worst, hull);
    crippled += lostHardpoints(u);
    if (damageLeft(u) > 0) damaged++;
    if (place) seconds = Math.max(seconds, repairSeconds(u, place));
  }
  return { hull: pop ? sum / pop : 1, worst, damaged, crippled, place, seconds: place ? Math.ceil(seconds) : null };
}

/** Whether a computer fleet at `planet` had better be repaired before it attacks anybody. */
export function needsRepairs(game, units, planet, owner) {
  if (!units.some(u => u.kept)) return false;
  const s = shapeOf(game, units, planet, owner);
  return s.place !== null && s.hull < REPAIRS.hold;
}

/** A battle of several sides nobody fought (multiside.js): each side's survivors lose hull as in one of two. */
export function keepAfterMultiSide(rosters, lost, rules) {
  if (!rules?.lastingDamage) return;
  const power = list => list.reduce((n, u) => n + Math.max(0, u.power || 0), 0);
  keepAfterAutoBattle(
    {
      sides: rosters.map(r => ({ alive: r.filter(u => !lost.has(u)) })),
      initial: rosters.map(r => [{ power: power(r) }]),
      remaining: rosters.map(r => [{ power: power(r.filter(u => !lost.has(u))) }])
    },
    rules
  );
}

/** The damage ships took out of a battle that goes on, by their ids in the galaxy. */
export function takeDamage(game, byNid) {
  if (!game.shipRules?.lastingDamage || !byNid.size) return;
  for (const f of game.galaxy.fleets)
    for (const u of f.units) {
      const damage = byNid.has(u.nid) && isShip(u) ? checkedDamage(byNid.get(u.nid)) : null;
      if (!damage) continue;
      u.kept = { ...u.kept, ...damage };
      if (damageLeft(u) <= 0.001) delete u.kept;
    }
}

const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
/** How a commander's fleet is, for its player: '' while it is whole. */
export function shapeText(commander) {
  const { game, faction } = commander,
    units = commander
      .fleets()
      .flatMap(f => f.units)
      .filter(u => commander.owns(u)),
    f = commander.fleet();
  if (!f || !units.some(u => u.kept && damageLeft(u) > 0)) return '';
  const s = shapeOf(game, units, f.leg ? -1 : f.planet, faction),
    pc = x => (x < 1 ? Math.min(99, Math.round(100 * x)) : 100) + '%';
  return (
    (s.worst < 1
      ? `Your fleet is damaged: hulls at ${pc(s.hull)}, the worst at ${pc(s.worst)}`
      : 'Your fleet is damaged: hulls whole, some of its parts not') +
    (s.crippled ? `, ${s.crippled} crippled part${s.crippled > 1 ? 's' : ''}` : '') +
    (s.place
      ? `. All repaired here in ${clock(s.seconds)}${s.place === 'world' ? ', twice as fast at a shipyard' : ''}.`
      : '. Repairs are free at any friendly world without a battle, twice as fast at a shipyard.')
  );
}
