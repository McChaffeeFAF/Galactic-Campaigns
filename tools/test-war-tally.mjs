// Galactic War fork (GPL-3.0-or-later): how a hosted battle stands, in numbers (war/battletally.js, decision 375).
//
//   SWR_TEST_MOD=<mod> node tools/test-war-tally.mjs
import assert from 'node:assert/strict';
import { gamePath, loadEngine } from '../war/headless.mjs';

const mod = process.env.SWR_TEST_MOD;
if (!mod) {
  console.log('PASS: war tally (skipped: no SWR_TEST_MOD)');
  process.exit(0);
}
const { db } = await loadEngine(gamePath(), mod);
const { battleTally, tallyText } = await import('../public/js/game/war/battletally.js');
const { spaceVictoryRelevant } = await import('../public/js/game/sim.js');
const ship = db.type('Star_Destroyer'),
  other = db.type('Acclamator_Assault_Ship') || ship,
  small = [...db.types.values()].find(t => !spaceVictoryRelevant(t));
const wing = db.type('X_Wing'),
  bomber = db.type('Y_Wing'),
  corvette = db.type('CR90_Corvette_Unit'),
  flight = {},
  bombers = {};
assert.ok([ship, wing, bomber, corvette].every(t => t && spaceVictoryRelevant(t)) && small);

const teams = [{}, {}],
  me = { id: 0, team: teams[0], reinforcements: [ship, ship], aiPool: [{ type: ship }, { type: ship }, { type: ship }] },
  foe = { id: 1, factionName: 'Rebel', team: teams[1], reinforcements: [other, small], aiPool: [{ type: other }, { type: small }] },
  nobody = { id: -1, reinforcements: [] },
  u = (player, o = {}) => ({ player, type: ship, maxSpeed: 40, ...o });
const w = {
  teams,
  players: [me, foe],
  units: [
    u(me),
    u(me, { dead: true }),
    u(me, { type: small }),
    u(foe),
    u(foe, { isStation: true, maxSpeed: 0 }),
    u(foe, { isStructure: true, decorHidden: true }), // (holds nobody up)
    u(me, { type: wing, squad: flight }),
    u(me, { type: wing, squad: flight }), // (one squadron)
    u(foe, { type: corvette, squad: {} }), // (a ship)
    u(foe, { type: bomber, squad: bombers }), // (AntiFrigate is no frigate: one squadron)
    u(foe, { type: bomber, squad: bombers }),
    u(nobody)
  ]
};
let rows = battleTally(w, () => 'Station');
assert.deepEqual(rows, [
  { ships: 1, squads: 1, coming: 2, built: 0, names: [], faction: undefined },
  { ships: 2, squads: 1, coming: 1, built: 1, names: ['Station'], faction: 'Rebel' }
]);
const side = i => ['Empire', 'Rebels'][i];
assert.equal(
  tallyText(rows, 0, side),
  'Your side: 1 ship and 1 squadron here, 2 still to come · Rebels: 2 ships and 1 squadron here, 1 still to come, 1 structure'
);
assert.equal(
  tallyText(rows, null, side),
  'Empire: 1 ship and 1 squadron here, 2 still to come · Rebels: 2 ships and 1 squadron here, 1 still to come, 1 structure'
);
// a side that came later isn't in a page's set-up: the host names it
assert.match(
  tallyText(rows, 0, (i, faction) => faction),
  / · Rebel: 2 ships/
);
// nothing left of them but what they built: that is what to go for
for (const x of w.units) if (x.player === foe && x.maxSpeed) x.dead = true;
foe.reinforcements = [];
rows = battleTally(w, () => 'Station');
assert.match(tallyText(rows, 0, side), /Rebels: 0 ships here, 1 structure\. Destroy Station to win\.$/);
w.reinforcementsOff = new Set(['EMPIRE']);
me.factionName = 'Empire';
assert.equal(battleTally(w)[0].coming, 0, 'a side whose reserves are held back has none coming');
assert.equal(tallyText(null, 0, side), '');

console.log('PASS: war tally: ships here, still to come, and the structures that hold a side up');
process.exit(0);
