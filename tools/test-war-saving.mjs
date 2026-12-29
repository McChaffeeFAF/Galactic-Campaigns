// A side puts part of its income aside for a superweapon and builds with the rest (public/js/game/war/ai/saving.js, decision 279).
import assert from 'node:assert/strict';
import { BEHIND, createSaving, putAside, SAVED_SHARE, savedShare } from '../public/js/game/war/ai/saving.js';

const ai = { g: {}, time: 100 },
  player = { credits: 50000 },
  side = { faction: 'Empire', saving: { id: 'deathStar', since: 100 } },
  how = { income: () => 1000, cycle: () => 45, lost: () => 0 },
  put = (wanted, unpaid = 0) => putAside(ai, side, player, { unpaid }, wanted, how);
assert.equal(put(20000), 0, 'nothing yet');
ai.time += 45;
assert.ok(Math.abs(put(20000) - 1000 * SAVED_SHARE) < 1e-6, 'a share of one payment');
assert.ok(Math.abs(put(20000) - 1000 * SAVED_SHARE) < 1e-6, 'not twice in the same moment');
ai.time += 45 * 9;
assert.ok(Math.abs(put(20000) - 10000 * SAVED_SHARE) < 1e-6);
side.saving = JSON.parse(JSON.stringify(side.saving)); // saved and loaded
ai.time += 45 * 1000;
assert.equal(put(20000), 20000, 'never more than it costs');
player.credits = 700;
assert.equal(put(20000), 700, 'nor more than it has');
assert.equal(put(20000, 300), 400, 'less what it has ordered');
assert.equal(putAside(ai, { faction: 'Empire' }, player, null, 0), 0);
const large = { faction: 'Empire', saving: { id: 'deathStar', since: ai.time - 45 } };
player.credits = 50000;
assert.ok(
  Math.abs(putAside(ai, large, player, null, 20000, { ...how, lost: () => 0.5 }) - 500 * SAVED_SHARE) < 1e-6,
  'a share of what unrest leaves it'
);
// one that is losing ground to another main side needs its fleets first (decision 282)
const worlds = (e, u, minor = 0) => ({
  planets: [...Array(e).fill('Empire'), ...Array(u).fill('CriminalUnderworld'), ...Array(minor).fill('CSA')].map(owner => ({ owner }))
});
assert.equal(savedShare(worlds(20, 22), 'Empire'), SAVED_SHARE);
assert.equal(savedShare(worlds(20, 23), 'Empire'), BEHIND.share);
assert.equal(savedShare(worlds(20, 23), 'CriminalUnderworld'), SAVED_SHARE);
assert.equal(savedShare(worlds(20, 5, 60), 'Empire'), SAVED_SHARE, 'the minor sides are not counted');
assert.equal(savedShare(worlds(20, 60), 'Sith'), SAVED_SHARE, 'nor do they save this way');
// the Reaper's part is added after this one and is kept whole
const both = { g: {}, time: 145, superweaponReserve: () => 9000 };
createSaving(both);
assert.equal(both.superweaponReserve({ faction: 'Empire' }, player, { unpaid: 0 }), 9000, 'nothing saved for by name: as it was');
console.log('ok: superweapons are saved for with a share of the income');
