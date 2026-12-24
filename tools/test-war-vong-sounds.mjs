// Galactic War fork (GPL-3.0-or-later): what the Yuuzhan Vong sound like (war/vongdata.js). Every sound of their ships, squadrons,
// weapons and shots is an event the game has, each of its files is there and is a sound a browser can play, and none is a laser, a
// TIE or a crew's voice. Needs the game and Remake.
//
//   node tools/test-war-vong-sounds.mjs
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { gamePath, loadEngine } from '../war/headless.mjs';

const mod =
  process.env.SWR_TEST_MOD || process.env.SWR_REMAKE || 'C:/Program Files (x86)/Steam/steamapps/workshop/content/32470/3372762649';
let game;
try {
  game = gamePath();
  if (!existsSync(mod)) throw 0;
} catch {
  console.log('skipped: no game install or no Remake at', mod);
  process.exit(0);
}
await loadEngine(game, mod);
const { db } = await import('../public/js/gamedata.js'),
  { fetchBinary } = await import('../public/js/vfs.js'),
  { playableWave } = await import('../public/js/wavadpcm.js'),
  { VONG_SHIPS, WORLDSHIP } = await import('../public/js/game/war/vongdata.js');

const SILENT = 'SFX_NA', // the mod's own blank: what its bases say when they are chosen or sent somewhere
  WRONG = /laser|turbo|blaster_(?!w90_concussion)|(^|_)tie_|_wing_|_droid/i; // the W90's shot is a thud: a concussion rifle

/** Every sound a type or hard point names, its parents' too where it doesn't name its own: [tag, event]. */
function sounds(o) {
  const own = new Map();
  for (let at = o; at; at = at.parent)
    for (const [k, v] of at.props) if (/sfxevent/i.test(k) && !/(seconds|delay|chance)/i.test(k) && !own.has(k)) own.set(k, v);
  return [...own].flatMap(([tag, v]) =>
    v
      .map(x => String(x).split(',').pop().trim())
      .filter(Boolean)
      .map(event => [tag, event])
  );
}

const heard = new Map(), // event: where
  hear = o => {
    for (const [tag, event] of sounds(o)) if (event !== SILENT && !heard.has(event)) heard.set(event, `${o.name} ${tag}`);
  };
const ships = [...VONG_SHIPS.map(s => s.type), WORLDSHIP].map(n => db.type(n)),
  crafts = new Set(),
  dies = o => o.str('Death_SFXEvent_Start_Die');
for (const t of ships) {
  hear(t);
  for (const k of ['SFXEvent_Engine_Idle_Loop', 'SFXEvent_Engine_Moving_Loop']) {
    const e = db.sfx.get(t.str(k).toUpperCase());
    assert.equal(e?.num('Play_Count', 1), -1, `${t.name}: ${k} is a loop`);
  }
  assert.ok(dies(t), t.name);
  for (const [squad] of t.tuples('Starting_Spawned_Units_Tech_0')) {
    hear(db.type(squad));
    for (const c of db.type(squad).list('Squadron_Units')) crafts.add(db.type(c.trim()));
  }
}
assert.equal(crafts.size, 3);
for (const t of crafts) {
  hear(t);
  assert.ok(dies(t), t.name);
  assert.ok(t.num('SFXEvent_Ambient_Moving_Min_Delay_Seconds', 0) >= 3, t.name + ' waits between passes'); // without it, one every step
}
let guns = 0;
for (const t of [...ships, ...crafts])
  for (const h of t.list('HardPoints').map(n => db.hardpoint(n))) {
    hear(h);
    if (!/WEAPON/.test(h.str('Type'))) continue;
    guns++;
    assert.ok(h.str('Fire_SFXEvent'), h.name + ' is heard');
    hear(db.type(h.str('Fire_Projectile_Type')));
  }
assert.ok(guns > 100 && heard.size > 20, `${guns} guns, ${heard.size} events`);
assert.ok(new Set(ships.map(dies)).size >= 4, 'their sizes end differently');

const files = new Set();
for (const [name, where] of heard) {
  const e = db.sfx.get(name.toUpperCase());
  assert.ok(e, `${where}: no event ${name}`);
  assert.ok(!WRONG.test(name), `${where}: ${name}`);
  for (const k of ['Is_Unit_Response_VO', 'Is_HUD_VO', 'Is_Ambient_VO', 'Localize']) assert.ok(!e.bool(k), `${where}: ${name} is a voice`);
  // the page places them in the battle
  assert.ok(e.bool('Is_3D', !e.bool('Is_2D')), `${where}: ${name} has no place`);
  const samples = e.list('Samples');
  assert.ok(samples.length, `${name} has files`);
  for (const file of samples) {
    assert.ok(!/voiceover/i.test(file) && !WRONG.test(file.split(/[\\/]/).pop()), `${name}: ${file}`);
    if (files.has(file)) continue;
    files.add(file);
    const raw = await fetchBinary(file, { keep: false });
    assert.ok(raw?.byteLength, `${name}: no file ${file}`);
    const wave = Buffer.from(playableWave(raw));
    assert.equal(wave.toString('latin1', 0, 4), 'RIFF', file);
    assert.equal(wave.readUInt16LE(wave.indexOf('fmt ') + 8), 1, file + ' plays in a browser');
  }
}
console.log(`the Vong's sounds: ok (${ships.length} ships, ${guns} guns, ${heard.size} events, ${files.size} files)`);
process.exit(0);
