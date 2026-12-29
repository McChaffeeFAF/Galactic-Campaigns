// The rest turn on a side that is winning (public/js/game/war/ai/runaway.js, decision 277). Made-up data.
import assert from 'node:assert/strict';
import { createRunaway, runaway, RUNAWAY } from '../public/js/game/war/ai/runaway.js';

const map = owners => {
  const planets = owners.map((owner, index) => ({ index, owner, type: { name: 'P' + index } }));
  return { planets, links: planets.map((_, i) => [i - 1, i + 1].filter(j => planets[j]).map(to => ({ to }))), players: [], fleets: [] };
};
const fill = (n, owner) => Array(n).fill(owner);
assert.equal(runaway(map([...fill(10, 'Empire'), ...fill(9, 'RebelAlliance')])), null, 'close to the next');
assert.equal(runaway(map([...fill(10, 'Empire'), ...fill(5, 'RebelAlliance')])), 'EMPIRE');
assert.equal(runaway(map([...fill(10, 'Empire'), ...fill(5, 'CIS'), ...fill(90, 'Neutral')])), 'EMPIRE', 'worlds of nobody don’t count');
const many = ['CIS', 'CSA', 'Sith', 'Hapan', 'Mandalorian', 'RebelAlliance'].flatMap(f => fill(5, f));
assert.equal(runaway(map([...fill(7, 'Empire'), ...many])), null, 'too small a part of what is held');
assert.equal(runaway(map([...fill(20, 'Independents'), ...fill(20, 'Vong')])), null, 'nor those who are no side');

const g = map([...fill(4, 'Hapan'), ...fill(12, 'CriminalUnderworld'), ...fill(3, 'Empire'), ...fill(2, 'RebelAlliance')]),
  ai = { g, time: 10, era: { level: 3 }, goalBonus: () => 1, temper: () => 0.2 };
createRunaway(ai);
const hapan = { faction: 'Hapan' },
  rebels = { faction: 'RebelAlliance' },
  under = { faction: 'CriminalUnderworld' };
assert.equal(ai.goalBonus(hapan, 5), 1 + RUNAWAY.pull);
assert.equal(ai.goalBonus(hapan, 17), 1, 'another side’s world');
assert.equal(ai.goalBonus(under, 5), 1, 'its own');
assert.equal(ai.temper(hapan, 'CriminalUnderworld'), RUNAWAY.odds);
assert.ok(Math.abs(ai.temper(hapan, 'Empire') - 0.2 - RUNAWAY.others) < 1e-9, 'slower against the rest while it borders the leader');
assert.ok(
  Math.abs(ai.temper(rebels, 'Empire') - 0.2 - RUNAWAY.spare) < 1e-9,
  'a side that doesn’t border it leaves alone one that does (436)'
);
assert.equal(ai.temper(hapan, 'CriminalUnderworld'), RUNAWAY.odds, 'the leader is fair game');
assert.equal(ai.temper(rebels, 'Neutral'), 0.2, 'and so are worlds of nobody');
assert.equal(ai.temper(under, 'Empire'), 0.2, 'the leader itself');
for (const p of g.planets.slice(6, 14)) p.owner = 'Empire';
ai.time = 20;
assert.ok(
  Math.abs(ai.temper(hapan, 'CriminalUnderworld') - 0.2 - RUNAWAY.spare) < 1e-9,
  'no longer ahead, and now between them and the leader'
);
ai.time = 30;
ai.era.level = 1;
for (const p of g.planets) p.owner = 'Empire';
assert.equal(ai.goalBonus(hapan, 5), 1, 'not in the first era');
console.log('ok: the rest turn on a side that is winning, and only then');
