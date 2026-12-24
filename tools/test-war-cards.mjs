// Galactic War fork (GPL-3.0-or-later): the unit cards of the fork's own ships (war/warcards.js): the pictures and how they join the
// game's sheet, and, with Remake's own data, that every line of every card of ours says something.
//
//   node tools/test-war-cards.mjs
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { decodePNG } from '../public/js/png.js';
import { WAR_ICONS, addIcons, describeAs } from '../public/js/game/war/warcards.js';
import { warArt } from '../public/js/game/war/warart.js';

// ---- the pictures ----------------------------------------------------------------------------
const pictures = [];
for (const [name, size] of Object.entries(WAR_ICONS)) {
  const at = warArt('Data/Art/Textures/' + name);
  assert.ok(at, `${name} comes from our own folder`);
  const file = readFileSync(new URL(at)),
    p = await decodePNG(file.buffer.slice(file.byteOffset, file.byteOffset + file.length));
  assert.deepEqual([p.width, p.height], [size, size], name);
  pictures.push([name, p]);
}
const sheet = { width: 128, height: 40, data: new Uint8ClampedArray(128 * 40 * 4).fill(7) },
  out = addIcons(sheet, [...pictures, ['MISSING.PNG', null]]);
assert.equal(out.rects.length, pictures.length);
assert.ok(
  out.sheet.data.subarray(0, sheet.data.length).every(x => x === 7),
  'the game’s own part is as it was'
);
for (const [i, [name, r]] of out.rects.entries()) {
  assert.equal(name, pictures[i][0]);
  assert.ok(r.y > sheet.height && r.x + r.w <= 128 && r.y + r.h <= out.sheet.height);
  for (const [, o] of out.rects) assert.ok(o === r || r.x + r.w < o.x || o.x + o.w < r.x || r.y + r.h < o.y || o.y + o.h < r.y, 'apart');
  const at = (r.y + 25) * 128 + r.x + 25;
  assert.deepEqual(
    [...out.sheet.data.subarray(at * 4, at * 4 + 4)],
    [...pictures[i][1].data.subarray((25 * r.w + 25) * 4, (25 * r.w + 25) * 4 + 4)]
  );
}
assert.equal(addIcons(sheet, []), null);
assert.equal(describeAs('X', 'TEXT_ITS_OWN'), 'TEXT_ITS_OWN');
assert.equal(describeAs('X', 'Plain words.'), 'X_DESC');

// ---- the cards, with the mod's data ----------------------------------------------------------
const mod = process.env.SWR_REMAKE || 'C:/Program Files (x86)/Steam/steamapps/workshop/content/32470/3372762649';
const { bootWar, gamePath } = await import('../war/headless.mjs');
let installed = existsSync(mod);
try {
  gamePath();
} catch {
  installed = false;
}
if (!installed) {
  console.log('ok: the pictures (the cards skipped: no game install or no Remake)');
  process.exit(0);
}
await bootWar({ mod, seed: 7 });
const { db } = await import('../public/js/gamedata.js');
const { HERO_HULLS, HUNTER, REAPER, SHADOW } = await import('../public/js/game/war/heroshipdata.js');
const { isSuperweapon } = await import('../public/js/game/war/ai/megaships.js');
const say = t => t.list('Encyclopedia_Text').map(id => db.text.get(id.toUpperCase()));
for (const name of [REAPER.type, SHADOW.type, HUNTER.type, ...Object.keys(HERO_HULLS)]) {
  const t = db.type(name),
    lines = say(t);
  assert.ok(
    lines.length && lines.every(x => x !== undefined),
    `${name}: ${t.list('Encyclopedia_Text').filter((id, i) => lines[i] === undefined)}`
  );
  assert.ok(lines.join('').trim().length > 40, `${name} says something`);
}
for (const s of [REAPER, SHADOW]) {
  const t = db.type(s.type);
  assert.ok(isSuperweapon(t) && !t.bool('Is_Named_Hero'), 'in the hero row, and no hero');
  assert.ok(t.str('Icon_Name') in WAR_ICONS && t.str('Radar_Icon_Name') in WAR_ICONS);
  assert.equal(db.t(t.str('Encyclopedia_Unit_Class')), 'Class: Superweapon');
  const all = say(t).join('\n');
  assert.ok(all.includes('Shield: ' + t.num('Shield_Points')) && all.includes('Health: ' + t.num('Tactical_Health')), 'its own figures');
}
if (process.argv.includes('--show'))
  for (const s of [REAPER, SHADOW, HUNTER]) console.log(`\n== ${s.text}\n${say(db.type(s.type)).join('\n')}`);
console.log('ok: our ships have pictures, and every line of their cards says something');
process.exit(0);
