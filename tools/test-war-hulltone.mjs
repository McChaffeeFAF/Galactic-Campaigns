// Galactic War fork (GPL-3.0-or-later): the Harrower's and the Resurgent's repainted hulls (war/hulltone.js), on made-up
// textures and models, and on the mod's own files where it is installed (they are only read).
//
//   node tools/test-war-hulltone.mjs [--mod <Remake folder>]
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { calmEngines } from '../public/js/game/war/engineglow.js';
import { warArt } from '../public/js/game/war/warart.js';
import { hullFile, hullModel, hullPicture, hullSpare, platingTile, setHullTone, startHullTone } from '../public/js/game/war/hulltone.js';

const model = base => ({
  meshes: [
    {
      subs: [
        {
          material: {
            shader: 'meshbumpcolorize.fx',
            params: { BaseTexture: base + '.dds', NormalTexture: base + '_B.dds', Diffuse: [1, 1, 1, 0] }
          },
          geometry: { vertices: { uv: new Float32Array([0.5, 1]) } }
        }
      ]
    }
  ]
});
const baseOf = m => m.meshes[0].subs[0].material.params.BaseTexture;

// never in a headless server (no document), only these ships, and never another ship with the same texture
assert.equal(baseOf(hullModel('Neutral_Sith_Dreadnought.ALO', model('Hull_11'))), 'Hull_11.dds', 'off without a page');
startHullTone();
assert.equal(baseOf(hullModel('Neutral_Sith_Dreadnought.ALO', model('Hull_11'))), 'Hull_11.dds', 'nor when a war starts there');
// a model the page had before the war started is painted when it does, once, and what was built of its parts stays
const early = hullModel('Neutral_Sith_Dreadnought.ALO', model('Hull_11')),
  part = { ...early.meshes[0].subs[0] };
for (let i = 0; i < 2; i++) {
  setHullTone(true);
  assert.equal(baseOf(early), '~HARROWER~Hull_11.dds');
  assert.ok(Math.abs(early.meshes[0].subs[0].geometry.vertices.uv[1] - 1.6) < 1e-6);
}
assert.equal(part.material.params.BaseTexture, 'Hull_11.dds');
assert.equal(part.geometry.vertices.uv[1], 1);
// a war starting in a page turns it on, unless the address turned it off
for (const [search, name] of [
  ['?war', '~HARROWER~Hull_11.dds'],
  ['', '~HARROWER~Hull_11.dds'],
  ['?war&hulltone=off', 'Hull_11.dds']
]) {
  Object.assign(globalThis, { document: {}, location: { search } });
  setHullTone(false);
  startHullTone();
  assert.equal(baseOf(hullModel('Neutral_Sith_Dreadnought.ALO', model('Hull_11'))), name, 'a war at ' + search);
}
delete globalThis.document;
delete globalThis.location;
setHullTone(true);
const harrower = hullModel('Neutral_Sith_Dreadnought.ALO', model('Hull_11'));
assert.equal(baseOf(harrower), '~HARROWER~Hull_11.dds');
assert.ok(Math.abs(harrower.meshes[0].subs[0].geometry.vertices.uv[1] - 1.6) < 1e-6, 'its plating is drawn smaller');
assert.equal(
  baseOf(hullModel('Neutral_Sith_Dreadnought_STL_01_Breakoff.ALO', model('Hull_11'))),
  '~HARROWER~Hull_11.dds',
  'its guns and wreck too'
);
assert.equal(baseOf(hullModel('First_Order_Resurgent_DC.alo', model('RSD_Hull_Diffuse'))), '~RESURGENT~RSD_Hull_Diffuse.dds');
assert.equal(baseOf(hullModel('Empire_Starbase_Golan_1.ALO', model('Hull_11'))), 'Hull_11.dds', 'another ship keeps the texture as it is');
assert.equal(
  baseOf(hullModel('Neutral_Sith_Dreadnought.ALO', model('Hangar_3'))),
  'Hangar_3.dds',
  'and so does a texture without a recipe'
);
assert.equal(hullModel('missing.alo', null), null);
{
  const shared = model('Hull_11');
  shared.meshes[0].subs.push({ material: shared.meshes[0].subs[0].material, geometry: { vertices: { uv: new Float32Array([1, 1]) } } });
  hullModel('Neutral_Sith_Dreadnought.ALO', shared);
  assert.equal(baseOf(shared), '~HARROWER~Hull_11.dds', 'a material two parts share is marked once');
  assert.ok(shared.meshes[0].subs.every(s => s.geometry.vertices.uv[1] > 1.59 && s.geometry.vertices.uv[1] < 1.61));
}
assert.equal(hullFile('~HARROWER~Hull_11.dds'), 'Hull_11.dds');
assert.equal(hullFile('Hull_11.dds'), 'Hull_11.dds');

// a DXT5 picture of blocks [alpha0, alpha1, colour0, colour1], every texel of the first of each
const picture = (width, height, block) => {
  const data = new Uint8Array((width / 4) * (height / 4) * 16);
  for (let at = 0; at < data.length; at += 16)
    data.set([block[0], block[1], 0, 0, 0, 0, 0, 0, block[2] & 255, block[2] >> 8, block[3] & 255, block[3] >> 8], at);
  return { width, height, compressed: true, hasAlpha: true, cube: false, mipmaps: [{ data, width, height }] };
};
const grey = v => (Math.round((v * 31) / 255) << 11) | (Math.round((v * 63) / 255) << 5) | Math.round((v * 31) / 255);
const greenOf = (d, at) => ((((d[at] | (d[at + 1] << 8)) >> 5) & 63) * 255) / 63;

const plain = picture(16, 16, [0, 0, grey(56), grey(0)]),
  before = plain.mipmaps[0].data.slice();
assert.equal(hullPicture('RSD_Hull_Diffuse.dds', plain), plain, 'a name without a mark: the very same picture');
assert.equal(hullPicture('~HARROWER~RSD_Hull_Diffuse.dds', plain), plain, 'a mark without a recipe too');
const toned = hullPicture('~RESURGENT~RSD_Greeble_Hull_01_Diffuse.dds', plain).mipmaps[0].data;
assert.deepEqual(plain.mipmaps[0].data, before, "the file's own bytes stay (another texture may be reading them)");
assert.ok(greenOf(toned, 8) > 95 && greenOf(toned, 8) < 125, 'plates come up to the other ships');
assert.ok(greenOf(toned, 10) > 25 && greenOf(toned, 10) < 50, 'black seams come up to grey');
const plated = hullPicture('~RESURGENT~RSD_Hull_Diffuse.dds', picture(1024, 1024, [0, 0, grey(56), grey(56)])).mipmaps[0].data;
assert.ok(new Set(Array.from({ length: 65536 }, (_, i) => plated[i * 16 + 8] | (plated[i * 16 + 9] << 8))).size > 3, 'plates of our own');
assert.ok(platingTile().seam.some(v => v) && platingTile() === platingTile());
const dxt1 = { ...plain, hasAlpha: false };
assert.equal(hullPicture('~RESURGENT~RSD_Hull_Diffuse.dds', dxt1), dxt1, 'another kind of file is left alone');

// relief and gloss: flat stays flat, slopes shrink, and the alpha ends keep their order (it says how a block is read)
const flat = (15 << 11) | (31 << 5) | 31,
  steep = (25 << 11) | (31 << 5) | 31;
for (let a = 0; a < 256; a++)
  for (const b of [0, 1, Math.max(0, a - 1), a, Math.min(255, a + 1), 255]) {
    const d = hullPicture('~RESURGENT~RSD_Hull_Normal.dds', picture(4, 4, [a, b, flat, steep])).mipmaps[0].data;
    assert.equal(d[0] > d[1], a > b, `alpha ends ${a} ${b}`);
    assert.equal(d[8] | (d[9] << 8), flat);
    assert.ok(d[11] >> 3 > 15 && d[11] >> 3 < 25);
  }

// the mod's own files: every texture the recipes name is there and is one they can work on
const at = process.argv.indexOf('--mod'),
  mod =
    at >= 0 ? process.argv[at + 1] : process.env.SWR_TEST_MOD || 'C:/Program Files (x86)/Steam/steamapps/workshop/content/32470/3372762649',
  folder = join(mod, 'Data/Art/Textures');
if (!existsSync(folder)) console.log('war hull tone: the mod is not installed, its textures not checked');
else {
  const { RECIPES } = await import('../public/js/game/war/hulltone.js');
  const names = new Map(readdirSync(folder).map(n => [n.toUpperCase(), n]));
  for (const [ship, recipes] of Object.entries(RECIPES))
    for (const name of Object.keys(recipes)) {
      const file = names.get(name + '.DDS');
      if (!file) continue; // (another version of the mod)
      const head = readFileSync(join(folder, file)).subarray(0, 128);
      assert.equal(head.toString('latin1', 84, 88), 'DXT5', `${ship} ${file}`);
    }
}
// the Star Destroyers wear a plating of our own: only they, only that texture, and both pictures are there, whole and without the
// faction's colour (the alpha of the first)
for (const name of [
  'Empire_Imperial_SD',
  'Empire_Imperial_SD_Singularity',
  'Empire_Victory_I_Star_Destroyer',
  'Empire_Victory_II_Star_Destroyer',
  'Empire_Titan_Star_Destroyer'
])
  assert.equal(baseOf(hullModel(name + '.ALO', model('Hull_16'))), 'War_Plating_Hull.dds', name);
assert.equal(
  hullModel('Empire_Imperial_SD.ALO', model('Hull_16')).meshes[0].subs[0].material.params.NormalTexture,
  'War_Plating_Hull_B.dds'
);
assert.equal(baseOf(hullModel('Empire_Imperial_SD.ALO', model('Hull_2_SD'))), 'Hull_2_SD.dds');
assert.equal(baseOf(hullModel('Empire_Shipyard.ALO', model('Hull_16'))), 'Hull_16.dds');
for (const name of ['War_Plating_Hull.dds', 'War_Plating_Hull_B.dds']) {
  const url = warArt('Data/Art/Textures/' + name),
    file = readFileSync(new URL(url)),
    size = file.readUInt32LE(12),
    levels = file.readUInt32LE(28);
  assert.equal(hullPicture(name, url), url, 'nothing is painted over it');
  assert.deepEqual([size, levels], [2048, 10]);
  let whole = 128;
  for (let s = size, n = 0; n < levels; n++, s >>= 1) whole += (s / 4) ** 2 * 16;
  assert.equal(file.length, whole);
  if (!/_B/.test(name)) for (let at = 128; at < file.length; at += 16) assert.ok(file[at] === 0 && file[at + 1] === 0);
}

// the giants wear it larger, and the ships with a picture of their own keep that, colours and all, under our plates
for (const [name, base, normal] of [
  ['Empire_Xyston_SD', 'Hull_Armor_Thick', 'Hull_Armor_B'],
  ['Neutral_Republic_Praetor', 'Hull_2', 'Hull_2_B'],
  ['Empire_Eclipse_Super_Star_Destroyer', 'Empire_Eclipse_SSD_Armor', 'Empire_Eclipse_SSD_Armor_B']
]) {
  const bare = model(base);
  bare.meshes[0].subs[0].material.params.NormalTexture = normal + '.dds';
  const { params } = hullModel(name + '.ALO', bare).meshes[0].subs[0].material;
  assert.deepEqual([params.BaseTexture, params.NormalTexture], ['War_Plating_Hull.dds', 'War_Plating_Hull_B.dds'], name);
}
{
  const size = 4096,
    level = (width, r, g, b) => {
      const data = new Uint8Array((width / 4) ** 2 * 16),
        c = (r << 11) | (g << 5) | b;
      for (let at = 0; at < data.length; at += 16) data.set([77, 77, 0, 0, 0, 0, 0, 0, c, c >> 8, c, c >> 8], at);
      return { width, height: width, data };
    },
    paint = async (...colour) => {
      const from = { hasAlpha: true, compressed: true, mipmaps: [level(size, ...colour), level(size / 4, ...colour)] };
      return (await hullPicture('~ASSERTOR~Empire_Star_Destroyer_Annihilator_Hull.dds', from)).mipmaps.map(m => m.data);
    },
    colours = data => {
      const seen = new Set();
      for (let at = 8; at < data.length; at += 16) for (const k of [at, at + 2]) seen.add(data[k] | (data[k + 1] << 8));
      return [...seen];
    };
  let last = performance.now(),
    longest = 0;
  const watch = setInterval(() => {
    longest = Math.max(longest, performance.now() - last);
    last = performance.now();
  });
  const grey = await paint(18, 37, 18);
  clearInterval(watch);
  console.log('a 4096 picture repainted, holding the game up for', Math.round(longest), 'ms at most');
  for (const data of grey) {
    const all = colours(data);
    assert.ok(all.length > 3, 'plates of several tones, on the smaller levels too');
    for (const c of all)
      assert.ok(Math.abs((c >> 11) - (c & 31)) === 0 && Math.abs(((c >> 5) & 63) - 2 * (c & 31)) <= 1, 'a grey stays a grey');
    for (let at = 0; at < data.length; at += 1600) assert.equal(data[at], 77, 'the faction colour stays where it was');
  }
  for (const data of await paint(25, 6, 3)) for (const c of colours(data)) assert.ok(c >> 11 > 3 * (c & 31), 'red paint stays red');
}

// the Executor has a finer one, and a city of our own on it: lighter than the hull, darker in its trenches, its lights turned up
{
  const worn = (base, part = 'Armor_Top') => {
    const bare = model(base);
    bare.meshes[0].name = part;
    Object.assign(bare.meshes[0].subs[0].material.params, { Diffuse: [1, 1, 1, 0], Color: [0.8, 0.8, 1, 0] });
    return hullModel('Empire_Executor_Super_Star_Destroyer_Normal.ALO', bare).meshes[0].subs[0].material.params;
  };
  const hull = worn('Hull_Armor_Thick'),
    city = worn('Hull_Superstructure_Base', 'Cityscape_SuperStructure_01'),
    trench = worn('Hull_Superstructure_Base', 'Cityscape_Trench_01'),
    lights = worn('Lights_Grid_Teal_Desaturated_Normal', 'Lights_10');
  assert.equal(hull.BaseTexture, 'War_Plating_Fine.dds');
  for (const p of [city, trench]) assert.equal(p.BaseTexture, 'War_Plating_City.dds');
  assert.equal(lights.BaseTexture, 'Lights_Grid_Teal_Desaturated_Normal.dds');
  assert.ok(trench.Diffuse[1] < city.Diffuse[1] && hull.Diffuse[1] < city.Diffuse[1] && lights.Color[0] > 1.2);
  for (const { Diffuse } of [hull, city]) assert.ok(Diffuse[0] < Diffuse[2] && Diffuse[2] < 0.9 && Diffuse[3] === 0);
  for (const name of ['War_Plating_Fine.dds', 'War_Plating_Fine_B.dds', 'War_Plating_City.dds', 'War_Plating_City_B.dds'])
    assert.ok(readFileSync(new URL(warArt('Data/Art/Textures/' + name))).length > 5e6);
}
// the shell of a cloaked ship is not shown all the time
{
  const ship = model('Hull_16', 'Hull_16_B');
  ship.meshes.push({ name: 'stealth', hidden: false, subs: [] });
  const [hull, veil] = hullModel('Empire_Titan_Star_Destroyer.ALO', ship).meshes;
  assert.ok(veil.veil && !veil.hidden && !hull.veil);
  assert.equal(hull.subs[0].material.params.BaseTexture, 'War_Plating_Hull.dds');
  const other = {
    meshes: [
      { name: 'Stealth', hidden: false, subs: [] },
      { name: 'Stealth_Hull', hidden: false, subs: [] }
    ]
  };
  assert.deepEqual(
    hullModel('Empire_TIE_Phantom.ALO', other).meshes.map(m => !!m.veil),
    [true, false],
    'a hull of that name stays'
  );
}
// its engines' core is no ball beyond the nozzle; no other effect is touched
{
  const effect = () => ({
    emitters: [
      { name: 'engine_core', vel: { min: [-200, -200, -200], max: [200, 200, 200] }, tracks: Array.from({ length: 7 }, () => [100, 50]) },
      { name: 'other', vel: { min: [-200, -200, -200], max: [200, 200, 200] }, tracks: Array.from({ length: 7 }, () => [100, 50]) }
    ]
  });
  const [core, other] = calmEngines('PE_EXECUTOR_STAR_DREADNAUGHT_L.ALO', effect()).emitters;
  assert.ok(core.tracks[1][0] < 50 && core.tracks[4][0] < 100);
  assert.deepEqual([core.tracks[3], other], [[100, 50], effect().emitters[1]]);
  assert.deepEqual(calmEngines('PE_X_WING.ALO', effect()), effect());
  assert.equal(calmEngines('PE_EXECUTOR_STAR_DREADNAUGHT_L.ALO', null), null);
  assert.equal(hullSpare('War_Plating_City.dds'), 'Hull_Superstructure_Base.dds', 'should ours not load, the mod has its own');
}

console.log('war hull tone OK');
