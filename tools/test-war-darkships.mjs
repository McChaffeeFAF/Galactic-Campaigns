// Galactic War fork (GPL-3.0-or-later): who builds the Sith's big ships, and when (decisions 246 to 248), and the captured worlds' ships (249), with Remake's own
// data through a headless war. Skipped without the game or Remake.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const mod = process.env.SWR_REMAKE || 'C:/Program Files (x86)/Steam/steamapps/workshop/content/32470/3372762649';
const { bootWar, gamePath } = await import('../war/headless.mjs');
let installed = existsSync(mod);
try {
  gamePath();
} catch {
  installed = false;
}
if (!installed) {
  console.log('skipped: no game install or no Remake at', mod);
  process.exit(0);
}
const { db } = await import('../public/js/gamedata.js');
const { aiProductionBlock, setTechLevel } = await import('../public/js/game/galacticproduction.js');
const { catalogue, stationTypes } = await import('../public/js/game/war/ai/spending.js');
const { applyWarTypes, applyCapturedHulls, CAPTURED_HULLS } = await import('../public/js/game/war/typeoverlay.js');
const { placeStartingForce } = await import('../public/js/game/galaxy.js');
const t = n => db.type(n);

/** Why `owner` can't build each ship at a world given to it with a full star base and its yard; null where it can. */
function blocks(g, planet, owner, yard, ships) {
  const p = g.planets.find(x => x.name === planet);
  p.owner = owner;
  p.orbitalStructures.length = 0;
  g.fleets.splice(0, g.fleets.length, ...g.fleets.filter(f => f.planet !== p.index));
  placeStartingForce(p, owner, stationTypes(owner).sort((a, b) => b.num('Base_Level', 0) - a.num('Base_Level', 0))[0], g.fleets);
  placeStartingForce(p, owner, t(yard), g.fleets);
  p.stationOwner = owner;
  p.spaceLevel = 5;
  return ships.map(n => aiProductionBlock(g, p.index, owner, t(n)));
}
const SEQUELS = ['War_Xyston_E', 'War_Resurgent_E'];
const top = g => {
  g.warEra = 5;
  for (const p of g.players) setTechLevel(g, p.faction, 5);
};
const empire = (g, planet = 'Kuat_GC') => blocks(g, planet, 'Empire', 'GC_Shipyard2_E', SEQUELS);

const war = await bootWar({ mod, seed: 7 }),
  g = war.galaxy;
await war.step();
top(g);

// decision 246
assert.equal(t('Resurgent_TOR').num('Build_Cost_Credits'), 60000);
assert.equal(t('War_Resurgent_E').num('Build_Cost_Credits'), 60000, 'the Empire pays the same');
assert.equal(t('Resurgent_TOR').num('AI_Combat_Power'), t('War_Resurgent_E').num('AI_Combat_Power'));

assert.ok(t('Resurgent_TOR').num('Tech_Level') <= g.players.find(p => p.faction === 'Sith').maxTech, "within the Sith's reach");

// decision 248: at Dromund Kaas alone, each with its own heavy yard
for (const [owner, yard, ship] of [
  ['Empire', 'GC_Shipyard2_E', 'Harrower_E'],
  ['RebelAlliance', 'GC_Shipyard2_RA', 'Harrower_R'],
  ['CriminalUnderworld', 'GC_Shipyard2_CU', 'Harrower_U']
]) {
  assert.deepEqual(blocks(g, 'Kaas_GC', owner, yard, [ship]), [null], owner);
  assert.deepEqual(blocks(g, 'Kuat_GC', owner, yard, [ship]), ['Requires another production planet'], owner);
  assert.ok(
    catalogue(owner).some(c => c.type === t(ship)),
    `${owner}'s AI knows it`
  );
}

// decision 257: the CSA's Imperial I at any yard of its own, its Mandator at its home worlds too, both from tech 3
{
  const csa = g.players.find(p => p.faction === 'CSA'),
    SHIPS = ['Star_Destroyer_W', 'Mandator_II_TR'],
    at = planet => blocks(g, planet, 'CSA', 'GC_Shipyard_CSA', SHIPS);
  assert.equal(csa.tech, 3, 'the campaign stops it at 2');
  assert.deepEqual(at('Bonadan_GC'), [null, null]);
  assert.deepEqual(at('Rendili_GC'), [null, null]);
  assert.deepEqual(at('Kuat_GC'), [null, 'Requires another production planet']);
  setTechLevel(g, 'CSA', 2);
  assert.deepEqual(at('Bonadan_GC'), Array(2).fill('Requires a higher tech level'));
  setTechLevel(g, 'CSA', 3);
  for (const n of SHIPS) {
    assert.ok(
      catalogue('CSA').some(c => c.type.name === n),
      "in the AI's list"
    );
    for (const f of ['Empire', 'RebelAlliance', 'CriminalUnderworld', 'Sith'])
      assert.ok(!catalogue(f).some(c => c.type.name === n), `not ${f}'s`);
  }
}

// decision 249: every one, at a world the mod names and nowhere else
for (const [old, { faction, code, hulls }] of Object.entries(CAPTURED_HULLS)) {
  const wrong = [];
  for (const hull of hulls) {
    const type = t(`${hull}_${old}`);
    assert.ok(type, `${hull}_${old} is in the mod`);
    const yard = type.str('Required_Special_Structures').trim(),
      worlds = type.list('Required_Planets').map(n => n.toUpperCase()),
      at = g.planets.find(p => worlds.includes(p.name.toUpperCase()));
    assert.ok(new RegExp(`^GC_Shipyard[12]_${code}$`).test(yard) && t(yard), `${type.name}: ${yard}`);
    assert.ok(at, `${type.name}: one of its worlds is on the map`);
    const [here] = blocks(g, at.name, faction, yard, [type.name]),
      [away] = blocks(g, 'Coruscant_GC', faction, yard, [type.name]);
    if (here || away !== 'Requires another production planet') wrong.push(`${type.name} at ${at.name}: ${here}; at Coruscant: ${away}`);
    if (!catalogue(faction).some(c => c.type === type)) wrong.push(`${type.name}: not in the AI's list`);
  }
  assert.deepEqual(wrong, []);
}
const props = () => JSON.stringify(Object.entries(CAPTURED_HULLS).flatMap(([o, s]) => s.hulls.map(h => [...t(`${h}_${o}`).props])));
const once = props();
applyCapturedHulls(db);
assert.equal(props(), once, 'a second run changes nothing');
for (const f of ['RebelAlliance', 'CriminalUnderworld'])
  assert.ok(!catalogue(f).some(c => /^Subjugator_[RU]$/.test(c.type.name)), "no plain Subjugator: the Underworld's is Zann's");
assert.ok(catalogue('CriminalUnderworld').some(c => c.type.name === 'Subjugator_Zann_CU'));
assert.ok(!catalogue('RebelAlliance').some(c => /^Subjugator/.test(c.type.name)));

// decision 247: closed, then open with the Dark Empire, and open again from a save of it
assert.deepEqual(empire(g), Array(2).fill('Requires a higher tech level'), 'not before the Dark Empire');
const sith = () => blocks(g, 'Korriban_GC', 'Sith', 'GC_Shipyard_TOR', ['Xyston_TOR', 'Resurgent_TOR']);
assert.deepEqual(sith(), [null, null]);
(war.game.ai.ending ||= {}).dark = war.game.ai.time;
for (let i = 0; i < 400 && t('War_Xyston_E').num('Tech_Level') === 99; i++) await war.step();
top(g);
assert.deepEqual(empire(g), [null, null], 'the Dark Empire builds them');
assert.deepEqual(sith(), [null, null], "and the Sith's are as they were");
for (const f of ['RebelAlliance', 'CriminalUnderworld', 'CIS'])
  assert.ok(!catalogue(f).some(c => SEQUELS.includes(c.type.name)), `never ${f}`);

let save = null;
for (let i = 0; i < 400 && !save; i++) {
  await war.step();
  save = war.save();
}
assert.ok(save, 'the war was saved');
applyWarTypes(db);
assert.equal(t('War_Resurgent_E').num('Tech_Level'), 99, 'a new war closes them again');
const again = await bootWar({ mod, restore: JSON.parse(JSON.stringify(save)) });
for (let i = 0; i < 400 && t('War_Xyston_E').num('Tech_Level') === 99; i++) await again.step();
top(again.galaxy);
assert.deepEqual(empire(again.galaxy), [null, null], 'open again from the save');
console.log('war dark empire ships: ok');
process.exit(0);
