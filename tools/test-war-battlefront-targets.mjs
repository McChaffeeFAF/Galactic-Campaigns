// Galactic War fork (GPL-3.0-or-later): decision 133. In a war Battlefront battle, a side's victory-relevant
// structure that can be attacked and destroyed (Remake's GC shipyards) stays a target and still has to be destroyed
// to win; only what can't be stays hidden, and a hidden one no longer holds its side up.
import assert from 'node:assert/strict';

const { warKeepsTarget, warOutOfReach, WAR_REACH_EDGE } = await import('../public/js/game/war/battlefront.js');
const { sideBeaten } = await import('../public/js/game/campaignbattle.js');

const type = props => ({ bool: (k, d) => (k in props ? props[k] : d) });
const war = { warBattle: true },
  skirmish = {};
const team = { factionName: 'CIS' },
  side = { team, id: 1 },
  mapSide = { team: { mapSide: true }, id: 2 };
const yard = { type: type({ Victory_Relevant: true }), maxHealth: 3000, player: side };

assert.ok(warKeepsTarget(war, yard), 'a destroyable shipyard stays a target in a war battle');
assert.ok(!warKeepsTarget(skirmish, yard), 'outside the war, Battlefront hides scenery as upstream does');
assert.ok(warKeepsTarget(war, { ...yard, type: type({ Space_Victory_Relevant: true }) }), 'space victory relevance counts too');
assert.ok(!warKeepsTarget(war, { ...yard, maxHealth: 0 }), 'nothing to destroy: stays hidden');
assert.ok(!warKeepsTarget(war, { ...yard, invulnerable: true }), 'invulnerable: stays hidden');
assert.ok(!warKeepsTarget(war, { ...yard, type: type({}) }), 'not victory relevant: stays hidden');
assert.ok(!warKeepsTarget(war, { ...yard, player: mapSide }), "the map's own props stay hidden");

// the yard kept as a target holds its side up until it is destroyed; a hidden one does not
const units = [{ ...yard, dead: false }];
assert.ok(!sideBeaten({ units, squads: [] }, team), 'a standing shipyard keeps the side in the battle');
units[0].dead = true;
assert.ok(sideBeaten({ units, squads: [] }, team), 'destroyed, the side is beaten');
assert.ok(sideBeaten({ units: [{ ...yard, decorHidden: true }], squads: [] }, team), 'a hidden one no longer counts');
// decision 134: a fixed structure outside the combat area, or nearer its edge than the pilot can go, doesn't count
{
  const w = { min: { x: -10000, y: -10000 }, max: { x: 10000, y: 10000 } };
  const at = (x, y, more = {}) => ({ ...yard, x, y, isMobile: false, ...more });
  assert.ok(!warOutOfReach(war, w, at(0, 0)), 'a yard in the middle is in reach');
  assert.ok(warOutOfReach(war, w, at(14000, 0)), 'outside the area: out of reach');
  assert.ok(warOutOfReach(war, w, at(0, 10000 - WAR_REACH_EDGE + 1)), 'inside the edge margin: out of reach');
  assert.ok(!warOutOfReach(war, w, at(0, 10000 - WAR_REACH_EDGE - 1)), 'just inside the margin: in reach');
  assert.ok(!warOutOfReach(war, w, at(14000, 0, { isMobile: true })), 'a ship is never written off: it can move');
  assert.ok(!warOutOfReach(skirmish, w, at(14000, 0)), 'outside the war, nothing changes');
  assert.ok(
    sideBeaten({ units: [{ ...at(14000, 0), outOfReach: true }], squads: [] }, team),
    'an out-of-reach yard does not hold its side up'
  );
}
console.log(
  'PASS: war Battlefront targets: destroyable victory structures stay targets and count (decision 133), out-of-reach structures do not count (decision 134)'
);
