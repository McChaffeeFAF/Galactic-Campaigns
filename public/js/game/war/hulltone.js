// Galactic War fork (GPL-3.0-or-later): the Harrower's and the Resurgent's hulls painted to match the mod's other capital
// ships.
//
// The mod's two Sith capital ships were painted to other rules than the rest of its fleet: the Resurgent's plates are a
// third as bright, with black seams, twice the relief and twice the gloss; the Harrower's plating is blotchy, soft and
// drawn at twice the size. Nothing of the mod's is kept here: these are recipes (a tone curve, relief, gloss, panel size,
// and fine plating made up below) that change the player's own textures as they load.
//
// Several of those textures are other ships' too. loadALO (alo.js) hands each parsed model to hullModel, which marks the
// texture names of these ships' materials ("~HARROWER~Hull_11.dds"); loadTexture (dds.js) then keeps a marked texture apart
// from the plain one, and has hullPicture repaint it. The pictures stay in their packed DXT5 blocks: only the blocks' end
// colours change, so it costs neither decoding nor memory.
//
// It starts with the first war galaxy or war battle of the page (warsetup.js, main.js), new or loaded from a save, and
// stays on until the page is left, as the war's unit values do. ?hulltone turns it on without a war, ?hulltone=off off.
const SHIPS = [
  { tag: 'HARROWER', models: /^NEUTRAL_SITH_DREADNOUGHT(_|$)/ },
  { tag: 'RESURGENT', models: /^FIRST_ORDER_RESURGENT(_|$)/ }
];

// `curve` maps brightness (0-255) through these points; `relief` scales the bump map's slopes and `gloss` its alpha;
// `plating` lays our own panels over it, by the strength of their tones and seams; `panels` scales the texture's repeat.
const RESURGENT_PLATES = [
  [0, 58],
  [16, 82],
  [32, 101],
  [48, 114],
  [72, 132],
  [120, 158],
  [255, 235]
];
const RESURGENT_PARTS = [
  [0, 36],
  [16, 60],
  [40, 90],
  [60, 114],
  [76, 130],
  [255, 225]
];
export const RECIPES = {
  HARROWER: {
    HULL_11: {
      curve: [
        [0, 0],
        [80, 104],
        [110, 150],
        [133, 173],
        [141, 180],
        [150, 188],
        [164, 198],
        [176, 208],
        [255, 255]
      ],
      panels: 1.6
    },
    HULL_11_B: { relief: 1.6, gloss: 1.25 }
  },
  RESURGENT: {
    RSD_HULL_DIFFUSE: { curve: RESURGENT_PLATES, plating: { tone: 0.09, seam: 0.2 } },
    RSD_SUPERSTRUCTURE_DIFFUSE: { curve: RESURGENT_PLATES, plating: { tone: 0.09, seam: 0.2 } },
    RSD_HULL_CONTRAST_DIFFUSE: { curve: RESURGENT_PLATES, plating: { tone: 0.09, seam: 0.2 } },
    RSD_GREEBLE_HULL_01_DIFFUSE: { curve: RESURGENT_PARTS },
    RSD_GREEBLE_HULL_02_DIFFUSE: { curve: RESURGENT_PARTS },
    RSD_GREEBLE_HULL_03_DIFFUSE: { curve: RESURGENT_PARTS },
    RSD_GREEBLE_SUPERSTRUCTURE_01_DIFFUSE: { curve: RESURGENT_PARTS },
    RSD_GREEBLE_SUPERSTRUCTURE_02_DIFFUSE: { curve: RESURGENT_PARTS },
    RSD_HULL_NORMAL: { relief: 0.45, gloss: 0.48 },
    RSD_SUPERSTRUCTURE_NORMAL: { relief: 0.5, gloss: 0.62 },
    RSD_HULL_CONTRAST_NORMAL: { relief: 0.5, gloss: 0.62 },
    RSD_GREEBLE_HULL_01_NORMAL: { gloss: 0.7 },
    RSD_GREEBLE_HULL_02_NORMAL: { gloss: 0.7 },
    RSD_GREEBLE_HULL_03_NORMAL: { gloss: 0.7 },
    RSD_GREEBLE_SUPERSTRUCTURE_01_NORMAL: { gloss: 0.7 },
    RSD_GREEBLE_SUPERSTRUCTURE_02_NORMAL: { gloss: 0.7 }
  }
};

const stem = name =>
  String(name)
    .replace(/^.*[\\/]/, '')
    .replace(/\.[a-z0-9]{2,4}$/i, '')
    .toUpperCase();
const MARK = /^~([A-Z]+)~(.+)$/;

let on = null;
const unpainted = new Map(); // these ships' models parsed before the war started: model -> { ship, name }
// (a battle host and the battle thread draw nothing)
const drawn = () => typeof document !== 'undefined' && typeof location !== 'undefined';
const asked = () => new URLSearchParams(location.search).get('hulltone');
const active = () => (on ??= drawn() && ![null, 'off'].includes(asked()));

/** Turns the repainting on or off whatever the address says (tests); on, it reaches models parsed before. */
export function setHullTone(value) {
  on = value;
  if (!on) return;
  for (const [model, { ship, name }] of unpainted) mark(model, ship, name);
  unpainted.clear();
}

/** A war galaxy or a war battle starts. */
export function startHullTone() {
  if (drawn() && asked() !== 'off') setHullTone(true);
}

/** A model as loadALO parsed it, its textures marked where this ship has a recipe for them. */
export function hullModel(name, model) {
  const ship = model && SHIPS.find(s => s.models.test(stem(name)));
  if (!ship) return model;
  if (active()) mark(model, ship, stem(name));
  else unpainted.set(model, { ship, name: stem(name) });
  return model;
}

// The parts get new materials and geometries, the old ones stay as they are: what was built of them is kept by those.
function mark(model, ship, name) {
  const recipes = RECIPES[ship.tag],
    marked = new Map(); // (several parts of a mesh may share one material)
  for (const mesh of model.meshes)
    for (const sub of mesh.subs) {
      const { material, geometry } = sub,
        params = material?.params;
      if (!params) continue;
      const base = recipes[stem(params.BaseTexture ?? '')],
        uv = geometry?.vertices?.uv;
      if (uv && base?.panels) sub.geometry = { ...geometry, vertices: { ...geometry.vertices, uv: uv.map(v => v * base.panels) } };
      let own = marked.get(material);
      if (!own) {
        marked.set(material, (own = { ...material, params: { ...params } }));
        if (base?.curve && Array.isArray(params.Diffuse)) own.params.Diffuse = params.Diffuse.map((v, i) => (i === 1 ? v * GREEN : v));
        for (const key of ['BaseTexture', 'NormalTexture'])
          if (params[key] && recipes[stem(params[key])]) own.params[key] = `~${ship.tag}~${params[key]}`;
      }
      sub.material = own;
    }
}

/** The game's file for a texture name, marked or not. */
export const hullFile = name => MARK.exec(name)?.[2] ?? name;

/** A parsed DDS file with its ship's recipe applied; the same one for a name without a mark. */
export function hullPicture(name, dds) {
  const [, tag, file] = MARK.exec(name) || [];
  const recipe = tag && RECIPES[tag]?.[stem(file)];
  if (!recipe || !dds?.hasAlpha || !dds.compressed || dds.cube) return dds;
  // (DXT5 is what the mod ships; another kind of file is left as it is)
  if (!dds.mipmaps.every(m => m.data.length === ((m.width + 3) >> 2) * ((m.height + 3) >> 2) * 16)) return dds;
  const paint = recipe.curve ? paintColour : paintNormal;
  return { ...dds, mipmaps: dds.mipmaps.map((m, level) => ({ ...m, data: paint(m, recipe, level) })) };
}

const r5 = c => ((c >> 11) * 255) / 31,
  g6 = c => (((c >> 5) & 63) * 255) / 63,
  b5 = c => ((c & 31) * 255) / 31;
// Green has a bit more than red and blue. Rounded up it always errs the same way, some 2% too green in these greys, and
// GREEN in the material's Diffuse takes that off again; rounded to the nearest, darker plates turn purple beside green ones.
const grey565 = v => {
  const step = Math.round((v * 31) / 255);
  return (step << 11) | (Math.ceil((step * 63) / 31) << 5) | step;
};
const GREEN = 0.984;

function curveTable(points) {
  const table = new Uint8Array(256);
  for (let v = 0, k = 0; v < 256; v++) {
    while (k < points.length - 2 && v > points[k + 1][0]) k++;
    const [x0, y0] = points[k],
      [x1, y1] = points[k + 1];
    table[v] = Math.round(y0 + ((y1 - y0) * (v - x0)) / (x1 - x0));
  }
  return table;
}

// Every colour a block's end can have, as its new brightness.
const curves = new Map();
function brightness(points) {
  let table = curves.get(points);
  if (!table) {
    const curve = curveTable(points);
    table = new Uint8Array(65536);
    for (let c = 0; c < 65536; c++) table[c] = curve[Math.round(0.299 * r5(c) + 0.587 * g6(c) + 0.114 * b5(c))];
    curves.set(points, table);
  }
  return table;
}
const GREYS = Uint16Array.from({ length: 256 }, (_, v) => grey565(v));

function paintColour({ data, width, height }, { curve, plating }, level) {
  const out = data.slice(),
    bright = brightness(curve),
    across = (width + 3) >> 2,
    down = (height + 3) >> 2,
    // the plating is cut in whole blocks, so it goes on the full picture; files with their own mip levels go without
    plates = plating && level === 0 ? platingTile() : null;
  for (let y = 0, at = 8; y < down; y++)
    for (let x = 0; x < across; x++, at += 16) {
      let a = bright[out[at] | (out[at + 1] << 8)],
        b = bright[out[at + 2] | (out[at + 3] << 8)];
      if (plates) {
        const p = (y % PLATING) * PLATING + (x % PLATING),
          gain = 1 + (plates.tone[p] / 127) * plating.tone;
        a = Math.min(255, a * gain) | 0;
        b = Math.min(255, b * gain) | 0;
        if (plates.seam[p]) {
          seamBlock(out, at, a, b, plates.seam[p], 1 - plating.seam);
          continue;
        }
      }
      const c0 = GREYS[a],
        c1 = GREYS[b];
      out[at] = c0;
      out[at + 1] = c0 >> 8;
      out[at + 2] = c1;
      out[at + 3] = c1 >> 8;
    }
  return out;
}

const SEAM_LEFT = 1,
  SEAM_TOP = 2;
const texels = new Float32Array(16);
// A block with a seam along its left column or top row, packed again from its sixteen grey texels.
function seamBlock(out, at, a, b, seam, dark) {
  const ends = [a, b, (2 * a + b) / 3, (a + 2 * b) / 3];
  let low = 255,
    high = 0;
  for (let i = 0; i < 16; i++) {
    let v = ends[(out[at + 4 + (i >> 2)] >> ((i & 3) * 2)) & 3];
    if ((seam & SEAM_LEFT && (i & 3) === 0) || (seam & SEAM_TOP && i < 4)) v *= dark;
    texels[i] = v;
    if (v < low) low = v;
    if (v > high) high = v;
  }
  const c0 = GREYS[high | 0],
    c1 = GREYS[low | 0],
    span = high - low || 1;
  out[at] = c0;
  out[at + 1] = c0 >> 8;
  out[at + 2] = c1;
  out[at + 3] = c1 >> 8;
  for (let row = 0; row < 4; row++) {
    let bits = 0;
    for (let i = 0; i < 4; i++) bits |= [0, 2, 3, 1][Math.round(((high - texels[row * 4 + i]) / span) * 3)] << (i * 2);
    out[at + 4 + row] = bits;
  }
}

// Plates of our own: a square of blocks cut in two again and again, each plate with a tone (most near none, a few dark)
// and a seam along most cuts. The same for every player.
const PLATING = 256;
let tile = null;
export function platingTile() {
  if (tile) return tile;
  const tone = new Int8Array(PLATING * PLATING),
    seam = new Uint8Array(PLATING * PLATING);
  let seed = 0x5174;
  const random = () => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296;
  const cut = (x, y, w, h, near) => {
    const long = Math.max(w, h);
    if (long > 28 || (long > 5 && random() < 0.72)) {
      const share = 0.3 + random() * 0.4,
        upright = w === h ? random() < 0.5 : w > h,
        first = Math.max(1, Math.round((upright ? w : h) * share)),
        group = near + (random() - 0.5) * 40;
      const line = random() < 0.8;
      if (line)
        for (let i = 0; i < (upright ? h : w); i++)
          seam[upright ? (y + i) * PLATING + x + first : (y + first) * PLATING + x + i] |= upright ? SEAM_LEFT : SEAM_TOP;
      if (upright) {
        cut(x, y, first, h, group);
        cut(x + first, y, w - first, h, near);
      } else {
        cut(x, y, w, first, group);
        cut(x, y + first, w, h - first, near);
      }
      return;
    }
    const own = random() < 0.05 ? -115 : near + (random() - 0.5) * 70,
      value = Math.max(-127, Math.min(127, Math.round(own)));
    for (let j = 0; j < h; j++) tone.fill(value, (y + j) * PLATING + x, (y + j) * PLATING + x + w);
  };
  cut(0, 0, PLATING, PLATING, 0);
  return (tile = { tone, seam });
}

function paintNormal({ data }, { relief = 1, gloss = 1 }) {
  const out = data.slice();
  const slope = (max, flat) =>
    Uint8Array.from({ length: max + 1 }, (_, v) => Math.max(0, Math.min(max, Math.round(flat + (v - flat) * relief))));
  const red = slope(31, 15), // (15 of 31 and 31 of 63 are the flat of these files)
    green = slope(63, 31);
  for (let at = 0; at < out.length; at += 16) {
    if (gloss !== 1) {
      const a = out[at],
        b = out[at + 1];
      let p = Math.min(255, Math.round(a * gloss)),
        q = Math.min(255, Math.round(b * gloss));
      // which end is the larger says how the block is read: it must stay so
      if (a > b && p <= q) q > 0 ? (q = p - 1) : (p = 1);
      out[at] = p;
      out[at + 1] = q;
    }
    if (relief !== 1)
      for (let k = at + 8; k < at + 12; k += 2) {
        const c = out[k] | (out[k + 1] << 8),
          d = (red[c >> 11] << 11) | (green[(c >> 5) & 63] << 5) | (c & 31);
        out[k] = d;
        out[k + 1] = d >> 8;
      }
  }
  return out;
}
