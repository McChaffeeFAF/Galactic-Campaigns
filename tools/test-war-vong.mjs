// Galactic War fork (GPL-3.0-or-later): the Yuuzhan Vong invasion (war/vong.js, war/vongdata.js, decision 273). Needs the game and
// Remake.
//
//   node tools/test-war-vong.mjs
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { bootWar, gamePath } from '../war/headless.mjs';

const mod = process.env.SWR_REMAKE || 'C:/Program Files (x86)/Steam/steamapps/workshop/content/32470/3372762649';
try {
  gamePath();
  if (!existsSync(mod)) throw 0;
} catch {
  console.log('skipped: no game install or no Remake at', mod);
  process.exit(0);
}
const war = await bootWar({ mod, seed: 7 }),
  { db } = await import('../public/js/gamedata.js'),
  { loadALO } = await import('../public/js/alo.js'),
  { VONG, VONG_FACTION, callVong, entryWorlds, pickEntries, strongest, vongChance, vongLoose, vongStep } = await import(
    '../public/js/game/war/vong.js'
  ),
  { VONG_SHIPS, WORLDSHIP } = await import('../public/js/game/war/vongdata.js'),
  { hostile } = await import('../public/js/game/war/multiside.js'),
  { shroudCaution } = await import('../public/js/game/war/shroud.js');

// ---- their ships: every part sits at a bone the model has, and every shot is known
const named = async t => new Set(((await loadALO(t.str('Space_Model_Name'))).bones || []).map(b => b.name.toUpperCase()));
const crafts = new Set();
for (const { type } of [...VONG_SHIPS, { type: WORLDSHIP }]) {
  const t = db.type(type);
  assert.ok(t, type);
  const bones = await named(t);
  let guns = 0;
  for (const n of t.list('HardPoints')) {
    const h = db.hardpoint(n);
    assert.ok(h, n);
    assert.ok(bones.has(h.str('Attachment_Bone').toUpperCase()), `${n}: no such bone`);
    if (!/WEAPON/.test(h.str('Type'))) continue;
    guns++;
    const shot = db.type(h.str('Fire_Projectile_Type'));
    assert.ok(shot?.num('Projectile_Damage', 0) > 0, n);
    assert.ok(shot.str('Damage_Type') && h.num('Health', 0) > 0 && h.num('Fire_Range_Distance', 0) > 0, n);
  }
  assert.ok(guns > 0, type + ' has guns');
  assert.ok(t.num('Population_Value', 0) > 0 && t.num('AI_Combat_Power', 0) > 0, type);
  assert.ok(type === WORLDSHIP || db.text.has(t.str('Text_ID').toUpperCase()), type); // its name is our own
  for (const [squad] of t.tuples('Starting_Spawned_Units_Tech_0')) {
    const s = db.type(squad);
    assert.ok(s?.list('Squadron_Units').length, squad);
    for (const c of s.list('Squadron_Units')) crafts.add(c.trim());
  }
}
assert.ok(crafts.size >= 2);
for (const n of crafts) {
  const t = db.type(n),
    bones = await named(t);
  for (const h of t.list('HardPoints').map(x => db.hardpoint(x))) assert.ok(bones.has(h.str('Attachment_Bone').toUpperCase()), n);
}

// the computer sides' dice are the war's own, not the same in every war
{
  const { WarAI } = await import('../public/js/game/war/ai/warai.js'),
    { seedSim, simRandomState, setSimRandomState } = await import('../public/js/game/simrandom.js'),
    kept = simRandomState(),
    dice = async seed => {
      seedSim(seed);
      const before = simRandomState(),
        ai = await WarAI.create(war.game);
      assert.deepEqual(simRandomState(), before, 'nothing is drawn for it');
      return ai.random.seed;
    };
  assert.equal(await dice(1), await dice(1));
  assert.equal(new Set([await dice(1), await dice(2), await dice(3)]).size, 3);
  setSimRandomState(kept);
}

for (let i = 0; i < 2000 && !(war.game.ai.era && war.game.ai.fightTools && i > 20); i++) await war.step();
const { game, galaxy: g } = war,
  ai = game.ai,
  news = [],
  held = () => g.planets.filter(p => p.owner === VONG_FACTION),
  fleets = () => g.fleets.filter(f => f.owner === VONG_FACTION);
game.warVong = what => news.push(what);
for (const p of g.players) assert.ok(hostile(VONG_FACTION, p.faction) && hostile(p.faction, VONG_FACTION), p.faction);

// ---- never before era 4, then a chance that rises, faster in era 5

const era = ai.era.level;
for (let i = 0; i < 5; i++) (ai.time += VONG.every), vongStep(ai);
assert.equal(ai.vong, undefined, 'nothing before era 4');
const roll = ai.roll;
ai.roll = () => 0.9999;
ai.era.level = 4;
const chances = [];
for (let i = 0; i < 6; i++) {
  if (i === 3) ai.era.level = 5;
  (ai.time += VONG.every + 1), vongStep(ai);
  chances.push(vongChance(ai));
}
assert.ok(
  chances.every((c, i) => !i || c > chances[i - 1]),
  'it rises: ' + chances
);
assert.ok(chances[5] - chances[4] > chances[2] - chances[1] + 0.01, 'faster in era 5');
assert.ok(!vongLoose(ai));
ai.roll = roll;

// ---- whom they come for (decision 383): the three with the most worlds, one landing each, and never the Empire
{
  const owners = g.planets.map(p => p.owner),
    edge = entryWorlds(g, VONG.clear.at(-1)),
    three = ['CriminalUnderworld', 'CIS', 'RebelAlliance'],
    near = from => {
      const far = new Map([[from, 0]]);
      for (const [p, n] of far) if (n < VONG.faces) for (const { to } of g.links[p] || []) if (!far.has(to)) far.set(to, n + 1);
      return [...far.keys()].map(p => g.planets[p].owner);
    };
  // each entry world and its neighbours to one of three, by where it lies; the rest is the Empire's, which holds the most
  for (const p of g.planets) if (g.players.some(x => x.faction.toUpperCase() === String(p.owner).toUpperCase())) p.owner = 'Empire';
  const sorted = edge.slice().sort((a, b) => g.planets[a].pos[0] - g.planets[b].pos[0]);
  sorted.forEach((p, i) => (g.planets[p].owner = three[Math.floor((3 * i) / sorted.length)]));
  for (let i = 0; i < 20; i++) {
    const at = pickEntries(ai);
    assert.equal(new Set(at).size, VONG.entries);
    for (const side of three)
      assert.ok(
        at.some(p => near(p).includes(side)),
        side + ' has none: ' + at.map(p => g.planets[p].name)
      );
    assert.ok(!at.some(p => near(p).every(o => o === 'Empire')), 'none for the Empire alone');
  }
  g.planets.forEach((p, i) => (p.owner = owners[i]));
}

// ---- they come: three worlds at the edge, away from the capitals, in strength
assert.ok(callVong(ai));
assert.deepEqual(news, ['seen']);
const worlds = ai.vong.worlds.slice();
assert.equal(worlds.length, VONG.entries);
const allowed = entryWorlds(g, VONG.clear.at(-1));
assert.ok(worlds.every(p => allowed.includes(p) && !g.players.some(x => x.home === p)));
ai.time = ai.vong.due - 1;
vongStep(ai);
assert.equal(fleets().length, 0, 'not before the warning is over');
const calm = shroudCaution(ai, 0),
  scale = strongest(ai);
ai.time += 2;
vongStep(ai);
assert.deepEqual(news, ['seen', 'came']);
ai.era.level = era;
assert.ok(vongLoose(ai));
assert.ok(worlds.every(p => fleets().some(f => f.planet === p)));
const worldships = () => fleets().flatMap(f => f.units.filter(u => u.type.name === WORLDSHIP));
assert.equal(worldships().length, 1, 'one worldship, with the first of them');
assert.ok(!VONG_SHIPS.some(s => s.type === WORLDSHIP), 'and no other is grown');
const power = fleets().reduce((n, f) => n + f.units.reduce((m, u) => m + ai.fightTools.recordPower(u, VONG_FACTION), 0), 0);
assert.ok(power > scale * VONG.arrive * 0.95 && power < scale * VONG.arrive * 1.4, `${power / scale} of the strongest side`);
assert.ok(shroudCaution(ai, 0) > calm, 'the other sides are more careful of one another');

// ---- they take worlds, grow there, and are saved with the war
const until = ai.time + 900;
while (ai.time < until && held().length < 4) await war.step();
assert.ok(held().length >= 4, `they hold ${held().length}`);
assert.ok(Number.isFinite(ai.vong.pool ?? 0) && ai.vong.swarms.length > 0);
const saved = JSON.parse(JSON.stringify(ai.snapshot()));
assert.deepEqual(saved.vong, JSON.parse(JSON.stringify(ai.vong)));

// ---- beaten with their last world and ship, and never again
for (const p of held()) p.owner = 'Neutral';
for (const f of fleets()) g.fleets.splice(g.fleets.indexOf(f), 1);
ai.invalidate?.();
for (let i = 0; i < 6; i++) (ai.time += VONG.think), vongStep(ai);
assert.equal(news.at(-1), 'beaten');
assert.ok(!vongLoose(ai));
ai.roll = () => 0;
for (let i = 0; i < 5; i++) (ai.time += VONG.every), vongStep(ai);
assert.ok(!vongLoose(ai), 'they come once');
console.log('ok');
process.exit(0);
