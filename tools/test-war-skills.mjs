// Galactic War fork (GPL-3.0-or-later): the officer's skill trees (public/js/game/war/skills.js), against the approved
// numbers in docs/galactic-war/SKILLS.md. No game data.
import assert from 'node:assert/strict';
import { nodeState, rootTotals, slotsOf, slotBlock } from '../public/js/game/war/skilltreeui.js';
import { skillSlot } from '../public/js/game/war/skillbar.js';
import { pressed } from '../public/js/game/keybinds.js';
import { SKILL_POINTS } from '../public/js/game/war/commanderkit.js';
import {
  TREES,
  MAX_TREES,
  takeSkill,
  skillBlock,
  skillEffects,
  skillHitFactor,
  skillGuardFactor,
  pointsSpent,
  openTrees
} from '../public/js/game/war/skills.js';

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is ${b}`);
const build = (tree, options, points = 12) => {
  const s = {};
  for (const o of options) assert.equal(takeSkill(s, tree, o, points), null);
  return s;
};

{
  // the layout (decision 204): nine tiers, 3, 6 and 9 set, the rest a choice of two
  assert.equal(Object.keys(TREES).length, 6);
  for (const t of Object.values(TREES).filter(t => t.tiers)) {
    assert.equal(t.tiers.length, 9);
    t.tiers.forEach((tier, i) => assert.equal(tier.length, [2, 5, 8].includes(i) ? 1 : 2));
    assert.ok(t.tiers[5][0].active || t.tiers[5][0].fx?.raid, 'tier 6 is an ability used in battle or on the galaxy map (Raid)');
  }
}
{
  // points, order and the limit of three trees
  const s = {};
  assert.equal(skillBlock(s, 'gunnery', 0, 0), 'No skill points left');
  assert.equal(takeSkill(s, 'gunnery', 1, 1), null);
  assert.deepEqual(s.skills, { gunnery: [1] });
  assert.equal(takeSkill(s, 'gunnery', 0, 1), 'No skill points left');
  assert.equal(skillBlock(s, 'gunnery', 2, 3), 'No such skill');
  assert.equal(skillBlock(s, 'nonsense', 0, 3), 'No such tree');
  assert.equal(skillBlock(s, 'nothing', 0, 3), 'No such tree');
  const full = build('gunnery', [0, 0, 0, 0, 0, 0, 0, 0, 0]);
  assert.equal(pointsSpent(full), 9);
  assert.equal(skillBlock(full, 'gunnery', 0, 12), 'This tree is complete');
  const three = { skills: { engineer: [0], raider: [0], logistics: [0] } };
  assert.equal(openTrees(three).length, MAX_TREES);
  assert.equal(skillBlock(three, 'gunnery', 0, 12), 'You can only use 3 trees');
}
{
  // Gunnery's numbers: about 1.2 times the firepower always, 1.3 in the best conditions, 1.6 in them during Full Broadside
  const fx = skillEffects(build('gunnery', [0, 0, 0, 1, 0, 0, 0, 0, 0]));
  near(fx.damage, 0.08);
  near(fx.rate, 0.09);
  near(fx.range, 0.09);
  assert.equal(fx.actives.length, 1, "the capstone's Broadside replaces tier 6's");
  assert.deepEqual([fx.actives[0].dur, fx.actives[0].every, fx.actives[0].refund], [20, 120, 0.5]);
  let always = 0,
    best = 0;
  for (let m = 0; m < 64; m++) {
    const o = i => (m >> i) & 1;
    const f = skillEffects(build('gunnery', [o(0), o(1), 0, o(2), o(3), 0, o(4), o(5), 0]));
    const a = (1 + f.damage) * (1 + f.rate);
    always = Math.max(always, a);
    best = Math.max(best, a * (1 + Math.max(f.shieldHit, f.hullHit) + f.capital + Math.max(f.close, f.far)));
  }
  assert.ok(always > 1.15 && always <= 1.21, `always on: ${always.toFixed(3)}`);
  assert.ok(best > 1.25 && best <= 1.36, `in the best conditions: ${best.toFixed(3)}`);
  assert.ok(best * 1.2 <= 1.65, `with Full Broadside: ${(best * 1.2).toFixed(3)}`);
  console.log(
    `     Gunnery maxed: ${always.toFixed(2)} always, ${best.toFixed(2)} at best, ${(best * 1.2).toFixed(2)} with Full Broadside`
  );
}
{
  // Experienced Engineer's numbers: about 1.2 times the damage survived always, 1.4 in the best conditions
  let always = 0,
    best = 0;
  for (let m = 0; m < 32; m++) {
    const o = i => (m >> i) & 1;
    const f = skillEffects(build('engineer', [o(0), o(1), 0, o(2), 0, 0, o(3), o(4), 0]));
    // hull and shields count alike; a faster recharge is worth about half as much again as shield strength over a fight
    const pool = (1 + f.shield + f.regen / 2 + 1) / 2;
    always = Math.max(always, pool / (1 - f.tough));
    best = Math.max(
      best,
      pool / ((1 - f.tough) * (1 - Math.max(f.pdTough, f.capTough) - Math.max(f.wallTough + f.lastTough, f.partTough + f.lastTough)))
    );
  }
  assert.ok(always > 1.1 && always <= 1.21, `always on: ${always.toFixed(3)}`);
  assert.ok(best > 1.2 && best <= 1.42, `in the best conditions: ${best.toFixed(3)}`);
  console.log(`     Engineer maxed: ${always.toFixed(2)} always, ${best.toFixed(2)} at best`);
  // Brilliant Leadership: nearby ships have about 12% more firepower always, or take about 6% less
  let fire = 0;
  for (let m = 0; m < 8; m++) {
    const o = i => (m >> i) & 1,
      f = skillEffects(build('leadership', [o(0), 0, 0, o(1), 0, 0, o(2), 0, 0]));
    fire = Math.max(fire, (1 + f.auraDamage) * (1 + f.auraRate));
    assert.ok(f.auraTough <= 0.061);
  }
  assert.ok(fire > 1.11 && fire <= 1.13, `nearby ships: ${fire.toFixed(3)}`);
  // Raider: next to nothing at even odds after the first strike, and within the limit when far outnumbered
  {
    let most = 0,
      even = 0;
    for (let m = 0; m < 16; m++) {
      const o = i => (m >> i) & 1,
        f = skillEffects(build('raider', [0, o(0), 0, o(1), 0, 0, o(2), o(3), 0]));
      even = Math.max(even, 1 + f.wolf);
      most = Math.max(most, (1 + f.underdog + Math.max(f.wolf, f.strike)) / (1 - f.outTough - f.underdog));
    }
    assert.ok(even <= 1.081 && most > 1.2 && most <= 1.36, `Raider: ${even} at even odds, ${most} outnumbered`);
    console.log(`     Raider maxed: ${even.toFixed(2)} at even odds, ${most.toFixed(2)} at best when outnumbered`);
  }
  // an option that waits for something the game doesn't have can't be taken, whatever the points
  const s = build('leadership', [0, 0, 0, 0]);
  assert.match(skillBlock(s, 'leadership', 1, 12), /Needs AI fleets that join a running battle/);
  assert.equal(skillBlock(s, 'leadership', 0, 12), null);
  // (decision 352: these two waited for repairs on the galaxy map, and do something else now)
  near(skillEffects(build('engineer', [0, 0, 0, 0, 1])).refitCost, 0.15);
  assert.equal(skillEffects(build('logistics', [0, 0, 0, 0, 1])).train, 1);
  for (const t of Object.values(TREES))
    for (const tier of t.tiers || [])
      assert.ok(
        tier.some(o => !o.needs),
        'every tier has one that works'
      );
}
{
  // the conditions of a hit the ship takes
  const ship = { shield: 0, healthFrac: 1 },
    fx = { pdTough: 0.06, capTough: 0.06, wallTough: 0.06, lastTough: 0.06, partTough: 0.06 },
    is = (v, hit, on = {}) => near(skillGuardFactor(fx, { ...ship, ...on }, hit), v);
  is(1, {});
  is(0.94, { small: true });
  is(0.94, { by: { sizeClass: 'CAPITAL' } });
  is(0.94, { part: true });
  is(0.94, {}, { shield: 5 });
  is(0.94, { part: true }, { shield: 5 }); // the shield takes it, not the part
  is(0.94, {}, { healthFrac: 0.4 });
  near(skillGuardFactor(null, ship, { small: true }), 1);
}
{
  // the ability keys: a plain key also matches with Shift held, so the second slot is asked first
  const e = shiftKey => ({ code: 'KeyJ', shiftKey, ctrlKey: false, altKey: false, metaKey: false });
  assert.equal(skillSlot(e(false), pressed), 0);
  assert.equal(skillSlot(e(true), pressed), 1);
  assert.equal(skillSlot({ ...e(false), code: 'KeyK' }, pressed), -1);
}
{
  // no career reaches a third ability of tier 6, and the skill bar has two keys
  assert.ok(3 * 6 > SKILL_POINTS.at(-1));
}
{
  // the conditions of a hit
  const ship = { x: 0, y: 0, maxRange: 1000 },
    at = (x, v = {}) => ({ x, y: 0, shield: 0, sizeClass: 'FRIGATE', ...v });
  near(skillHitFactor({ shieldHit: 0.06 }, ship, at(500, { shield: 10 })), 1.06);
  near(skillHitFactor({ shieldHit: 0.06 }, ship, at(500)), 1);
  near(skillHitFactor({ hullHit: 0.06 }, ship, at(500)), 1.06);
  near(skillHitFactor({ capital: 0.06 }, ship, at(500, { sizeClass: 'CAPITAL' })), 1.06);
  near(skillHitFactor({ capital: 0.06 }, ship, at(500)), 1);
  near(skillHitFactor({ close: 0.06 }, ship, at(300)), 1.06);
  near(skillHitFactor({ close: 0.06 }, ship, at(500)), 1);
  near(skillHitFactor({ far: 0.06 }, ship, at(900)), 1.06);
  near(skillHitFactor(null, ship, at(900)), 1);
}
{
  // what the skill window shows: a skill's state and why, and the totals under the tree (skilltreeui.js)
  const state = { skills: { gunnery: [0, 1, 0] } },
    is = (tier, i, points = 9) => nodeState({ state, skillBlock: (id, o) => skillBlock(state, id, o, points) }, 'gunnery', tier, i);
  assert.equal(is(0, 0).is, 'chosen');
  assert.equal(is(0, 1).is, 'passed');
  assert.equal(is(3, 1).is, 'open');
  assert.deepEqual(is(3, 1, 3), { is: 'locked', why: 'No skill points left' });
  assert.deepEqual(is(5, 0), { is: 'locked', why: 'Take tier 4 first' });
  const roots = Object.fromEntries(rootTotals(state, 'gunnery').map(r => [r.key, r]));
  assert.deepEqual([roots.damage.text, roots.damage.on], ['+5% damage', true]);
  assert.deepEqual([roots.speed.text, roots.range.on], ['+5% speed', false]);
  assert.ok(rootTotals(state, 'raider').every(r => !r.on));
  assert.equal(rootTotals({ skills: { engineer: [1] } }, 'engineer').find(r => r.on).text, '3% less damage taken');
}
{
  // the three slots: empty at first, a tree with points always has one, and it stays there until its points come back
  assert.deepEqual(slotsOf({}), [null, null, null]);
  assert.deepEqual(slotsOf({ skills: { gunnery: [0] } }), ['gunnery', null, null]);
  const s = { skills: { gunnery: [0] }, skillSlots: ['raider', 'gunnery', null] };
  assert.deepEqual(slotsOf(s), ['raider', 'gunnery', null]);
  assert.equal(slotBlock(s, 0, 'engineer'), null);
  assert.match(slotBlock(s, 0, 'gunnery'), /slot 2/);
  assert.match(slotBlock(s, 1, 'engineer'), /take all points back/);
  s.skills = {};
  assert.equal(slotBlock(s, 1, 'engineer'), null);
  // full of trees without points, or a save with nonsense in it
  assert.deepEqual(slotsOf({ skills: { gunnery: [0] }, skillSlots: ['raider', 'engineer', 'tactician'] }), [
    'gunnery',
    'engineer',
    'tactician'
  ]);
  assert.deepEqual(slotsOf({ skillSlots: ['x', 'raider', 'raider'] }), [null, 'raider', null]);
}
console.log('PASS: war skills: the trees, points, limits and the numbers of each tree');
