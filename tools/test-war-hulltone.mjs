// Galactic War fork (GPL-3.0-or-later): the Harrower's and the Resurgent's repainted hulls (war/hulltone.js), on made-up
// textures and models, and on the mod's own files where it is installed (they are only read).
//
//   node tools/test-war-hulltone.mjs [--mod <Remake folder>]
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { hullFile, hullModel, hullPicture, platingTile, setHullTone, startHullTone } from '../public/js/game/war/hulltone.js';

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
console.log('war hull tone OK');
