// Galactic War fork (GPL-3.0-or-later): places for bombers under Battlefront's flight limit (war/bomberroom.js,
// decision 202), with stand-ins for the battle.
//
//   node tools/test-war-bomberroom.mjs
import assert from 'node:assert/strict';
import { bomberType, heldForBombers, heldPlaces } from '../public/js/game/war/bomberroom.js';
import { isWarMap } from '../public/js/game/war/entryareas.js';
import { ConquestFleet } from '../public/js/game/spacefleet.js';

const type = (name, bomber = false, squad = 6) => ({
  name,
  bool: k => k === 'Is_Bomber' && bomber,
  categories: () => new Set([bomber ? 'BOMBER' : 'FIGHTER']),
  behaviors: () => new Set(['FIGHTER_LOCOMOTOR']),
  list: () => [],
  num: (k, d) => d,
  squad
});
const fighter = type('TIE'),
  bomber = type('TIE_Bomber', true),
  size = t => t.squad;
assert.ok(bomberType(bomber) && !bomberType(fighter) && !bomberType(null));

const warMap = { warScale: 2 };
const team = { id: 1 },
  player = { id: 1, team },
  bay = { kind: 'HARD_POINT_FIGHTER_BAY', alive: true };
const craft = (t, n) => Array.from({ length: n }, () => ({ isFighter: true, dead: false, player, type: t }));
const group = (t, want, live = 0, remaining = 5) => ({ type: t, want, live: Array(live).fill({}), remaining });
const carrier = (...garrison) => ({ dead: false, player, type: fighter, garrison, hardpoints: [bay] });
assert.ok(isWarMap(warMap));
const world = (...units) => ({ map: warMap, units: units.flat() });
const held = (w, t = fighter) => heldForBombers(w, team, t, 50, size);

assert.equal(held(world(carrier(group(bomber, 4)))), 17, 'a third of the places');
assert.equal(held(world(carrier(group(bomber, 1)))), 6, 'no more than are waiting');
assert.equal(held(world(carrier(group(bomber, 4)), craft(bomber, 12))), 5, 'less those flying');
assert.equal(held(world(carrier(group(bomber, 4)), craft(bomber, 20))), 0);
assert.equal(held(world(carrier(group(bomber, 4))), bomber), 0, 'bombers may take any place');
assert.equal(held(world(carrier(group(fighter, 4)))), 0, 'nothing kept with no bombers to come');
assert.equal(held(world(carrier(group(bomber, 4, 0, 0)))), 0, 'nor once they have run out');
assert.equal(held(world({ ...carrier(group(bomber, 4)), dead: true })), 0, 'nor for a lost carrier');
assert.equal(held(world({ ...carrier(group(bomber, 4)), hardpoints: [{ ...bay, alive: false }] })), 0, 'nor with its hangar gone');
assert.equal(heldForBombers({ ...world(carrier(group(bomber, 4))), map: {} }, team, fighter, 50, size), 0, 'war battles only');

// decision 307: beside an allied AI a third of the places is kept for the commanders' own carriers
{
  const ai = { id: 2, team },
    seated = (...units) => ({ ...world(...units), warControl: { team: 1, seats: { commander: 1 }, ai: 2 } }),
    of = (p, ...units) => units.flat().map(u => ({ ...u, player: p })),
    kept = (w, p, t = fighter) => heldPlaces(w, team, p, t, 50, size),
    mine = carrier(group(fighter, 4));
  assert.equal(kept(seated(mine), ai), 17, "the AI's craft leave the commander a third");
  assert.equal(kept(seated(mine), ai, bomber), 17, 'its bombers too');
  assert.equal(kept(seated(mine, craft(fighter, 12)), ai), 5, 'less what the commander has up');
  assert.equal(kept(seated(mine, craft(fighter, 17)), ai), 0, 'nothing more once the share is up');
  assert.equal(
    kept(seated(mine, of(ai, carrier(group(bomber, 4)))), player),
    0,
    "the commander's first craft don't wait for the AI's bombers"
  );
  assert.equal(kept(seated(mine, craft(fighter, 17), of(ai, carrier(group(bomber, 4)))), player), 17, 'past the share they do');
  assert.equal(kept(world(mine), ai), 0, 'without a commander beside an AI all is as before');
}

// through the fleet: with 35 fighters up and bombers waiting, fighters stop and bombers launch
const w = world(carrier(group(bomber, 4)), craft(fighter, 35)),
  fleet = new ConquestFleet(w);
fleet.classify = t => ({ fighters: t.squad, count: t.squad, population: 1 });
assert.equal(fleet.room(team), 15);
assert.equal(fleet.blocked(player, fighter), true);
assert.equal(fleet.blocked(player, bomber), false);
// a reserve whose next squadron must wait for the bombers still sends the warship behind it
const ship = { ...type('Star_Destroyer', false, 0) },
  sent = [];
player.aiPool = [{ type: fighter }, { type: ship }];
team.players = [player];
fleet.classify = t => ({ fighters: t.squad, count: t.squad || 1, population: 1 });
Object.assign(w, { popRoom: () => 100, reinforceStep: (p, list) => sent.push(list[0].type.name) });
fleet.fill(team, {});
assert.deepEqual(sent, ['Star_Destroyer'], 'the warship comes in');
console.log('PASS: war bomber room: a third of the flight limit for bombers while any wait to launch');
