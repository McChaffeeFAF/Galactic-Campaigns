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
  { tag: 'RESURGENT', models: /^FIRST_ORDER_RESURGENT(_|$)/ },
  // The Star Destroyers and their kin share one plating, nearly white and with little to tell its plates apart. They wear ours
  // instead (public/war-art/, tools/war-art/plating.py), which nothing of the mod's went into.
  {
    tag: 'DESTROYER',
    models:
      /^(EMPIRE_(IMPERIAL_SD|ALLEGIANCE_STAR_DESTROYER|TITAN_STAR_DESTROYER|VICTORY_II?_STAR_DESTROYER|VINDICATOR_REDUX|IMMOBILIZER_418)|NEUTRAL_REPUBLIC_VICTORY_STAR_DESTROYER)(_|$)/
  },
  // Larger ones whose armour is blank, speckled or one small pattern over and over: the same plating.
  { tag: 'XYSTON', models: /^EMPIRE_XYSTON_SD(_|$)/ },
  { tag: 'EXECUTOR', models: /^EMPIRE_EXECUTOR_SUPER_STAR_DESTROYER(_|$)/ },
  { tag: 'PRAETOR', models: /^NEUTRAL_REPUBLIC_PRAETOR(_|$)/ },
  { tag: 'ASSERTOR', models: /^EMPIRE_STAR_DESTROYER_ANNIHILATOR(_|$)/ },
  { tag: 'GLADIATOR', models: /^EMPIRE_GLADIATOR(_|$)/ },
  { tag: 'HAMMER', models: /^EMPIRE_ARC_HAMMER(_|$)/ },
  { tag: 'ECLIPSE', models: /^EMPIRE_ECLIPSE_SUPER_STAR_DESTROYER(_|$)/ }
];

// `own` puts a texture of ours in its place. `tint` colours the material, and `parts` those of its parts whose names begin so.
// `curve` maps brightness (0-255) through these points; `relief` scales the bump map's slopes and `gloss` its alpha;
// `plating` lays our own panels over it, by the strength of their tones and seams (without a curve the picture keeps its colours,
// and `size` is how many blocks of it make one of ours); `panels` scales the texture's repeat.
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
const OURS = { own: 'War_Plating_Hull.dds' },
  OURS_B = { own: 'War_Plating_Hull_B.dds' };
export const RECIPES = {
  // (its long slabs are the Eclipse's armour, blank from any distance)
  HAMMER: {
    EMPIRE_ECLIPSE_SSD_ARMOR: {
      ...OURS,
      panels: 0.4,
      tint: [1.15, 1.17, 1.22],
      parts: { PILLAR: [0.8, 0.82, 0.87], SPIRES: [0.8, 0.82, 0.87] }
    },
    EMPIRE_ECLIPSE_SSD_ARMOR_B: OURS_B
  },
  XYSTON: { HULL_ARMOR_THICK: OURS, HULL_ARMOR_B: OURS_B },
  // (the largest have their armour repeat so often that its plates are lost: drawn larger, they can be seen)
  EXECUTOR: {
    // (kilometres of hull: a finer plating of its own, in the dark blue grey it has on film. The city on it has to stand out:
    // lighter roofs, dark streets, darker still in the trenches, and its lights turned up)
    HULL_ARMOR_THICK: { own: 'War_Plating_Fine.dds', panels: 0.7, tint: [0.5, 0.53, 0.58] },
    HULL_ARMOR_B: { own: 'War_Plating_Fine_B.dds' },
    HULL_SUPERSTRUCTURE_BASE: { own: 'War_Plating_City.dds', tint: [0.78, 0.79, 0.82], parts: { CITYSCAPE_TRENCH: [0.52, 0.54, 0.59] } },
    HULL_SUPERSTRUCTURE_BASE_B: { own: 'War_Plating_City_B.dds' },
    LIGHTS_GRID_TEAL_DESATURATED_NORMAL: { tint: [2, 1.75, 1.35] }
  },
  PRAETOR: { HULL_2: { ...OURS, panels: 0.3 }, HULL_2_B: OURS_B },
  ECLIPSE: { EMPIRE_ECLIPSE_SSD_ARMOR: { ...OURS, panels: 0.3 }, EMPIRE_ECLIPSE_SSD_ARMOR_B: OURS_B },
  // Pictures fitted to one ship, with its marks and windows in them: they stay, with plates of ours laid over them.
  ASSERTOR: {
    EMPIRE_STAR_DESTROYER_ANNIHILATOR_HULL: {
      plating: { tone: 0.15, seam: 0.35, size: 4 },
      tint: [0.86, 0.88, 0.91],
      parts: { HULL_TRENCH: [0.5, 0.52, 0.56], HULL_CRANES: [0.62, 0.64, 0.68] }
    },
    EMPIRE_STAR_DESTROYER_ANNIHILATOR_HULL_B: { relief: 0.5 }
  },
  GLADIATOR: { EMPIRE_GLADIATOR: { plating: { tone: 0.12, seam: 0.25, size: 1 } } },
  DESTROYER: {
    HULL_16: OURS,
    HULL_16_B: OURS_B
  },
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
let unpainted = []; // these ships' models parsed before the war started: { model (held weakly), ship, name }
const spares = new Map(); // a texture of ours -> the mod's it stands for, should ours not load
// (a battle host and the battle thread draw nothing)
const drawn = () => typeof document !== 'undefined' && typeof location !== 'undefined';
const asked = () => new URLSearchParams(location.search).get('hulltone');
const active = () => (on ??= drawn() && ![null, 'off'].includes(asked()));

/** Turns the repainting on or off whatever the address says (tests); on, it reaches models parsed before. */
export function setHullTone(value) {
  on = value;
  if (!on) return;
  for (const { model, ship, name } of unpainted) if (model.deref()) mark(model.deref(), ship, name);
  unpainted = [];
}

/** A war galaxy or a war battle starts. */
export function startHullTone() {
  if (drawn() && asked() !== 'off') setHullTone(true);
}

/** A model as loadALO parsed it, its textures marked where this ship has a recipe for them. */
export function hullModel(name, model) {
  const ship = model && SHIPS.find(s => s.models.test(stem(name)));
  if (!ship && !model?.meshes.some(isVeil)) return model;
  if (active()) mark(model, ship, stem(name));
  else unpainted.push({ model: new WeakRef(model), ship, name: stem(name) });
  return model;
}

// The shell a cloaked ship is seen in. Upstream shows it on the ground only while its unit is cloaked, and in space always: the Titan
// shone purple all battle.
const isVeil = mesh => /^stealth$/i.test(mesh.name || '');

// The parts get new materials and geometries, the old ones stay as they are: what was built of them is kept by those.
function mark(model, ship, name) {
  for (const mesh of model.meshes) if (isVeil(mesh)) mesh.veil = true; // (`hidden` also tells the battle a hull's size)
  if (!ship) return;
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
      const part = Object.keys(base?.parts || {}).find(p => stem(mesh.name || '').startsWith(p)) || '',
        tint = base?.parts?.[part] || base?.tint;
      let own = marked.get(material)?.[part];
      if (!own) {
        own = { ...material, params: { ...params } };
        marked.set(material, { ...marked.get(material), [part]: own });
        if (base?.curve && Array.isArray(params.Diffuse)) own.params.Diffuse = params.Diffuse.map((v, i) => (i === 1 ? v * GREEN : v));
        // (lights that are added to the picture have a Color)
        const given = Array.isArray(params.Diffuse) || Array.isArray(params.Color) ? params : { Diffuse: [1, 1, 1, 0] };
        for (const key of ['Diffuse', 'Color'])
          if (tint && Array.isArray(given[key])) own.params[key] = given[key].map((v, i) => v * (tint[i] ?? 1));
        for (const key of ['BaseTexture', 'NormalTexture']) {
          const recipe = params[key] && recipes[stem(params[key])];
          if (recipe && (recipe.own || recipe.plating || !recipe.tint)) {
            own.params[key] = recipe.own ?? `~${ship.tag}~${params[key]}`;
            if (recipe.own) spares.set(recipe.own, params[key]);
          }
        }
      }
      sub.material = own;
    }
}

/** The mod's texture that one of ours stands for. */
export const hullSpare = name => spares.get(name);

/** The game's file for a texture name, marked or not. */
export const hullFile = name => MARK.exec(name)?.[2] ?? name;

/** A parsed DDS file with its ship's recipe applied (or a promise of it); the same one for a name without a mark. */
export function hullPicture(name, dds) {
  const [, tag, file] = MARK.exec(name) || [];
  const recipe = tag && RECIPES[tag]?.[stem(file)];
  if (!recipe || !dds?.hasAlpha || !dds.compressed || dds.cube) return dds;
  // (DXT5 is what the mod ships; another kind of file is left as it is)
  if (!dds.mipmaps.every(m => m.data.length === ((m.width + 3) >> 2) * ((m.height + 3) >> 2) * 16)) return dds;
  if (recipe.plating && !recipe.curve)
    return Promise.all(dds.mipmaps.map(async (m, level) => ({ ...m, data: await platePicture(m, recipe, level) }))).then(mipmaps => ({
      ...dds,
      mipmaps
    }));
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

// A packed colour made `gain` times as light. (A near grey is packed as a plain one: rounded channel by channel, some plates
// turn green and others purple.)
function lit565(c, gain) {
  const r = Math.min(255, r5(c) * gain),
    g = Math.min(255, g6(c) * gain),
    b = Math.min(255, b5(c) * gain);
  return Math.max(r, g, b) - Math.min(r, g, b) < 26
    ? GREYS[(0.299 * r + 0.587 * g + 0.114 * b + 0.5) | 0]
    : (((r * 31) / 255 + 0.5) << 11) | (((g * 63) / 255 + 0.5) << 5) | ((b * 31) / 255 + 0.5);
}
const luma565 = c => 0.299 * r5(c) + 0.587 * g6(c) + 0.114 * b5(c);

// Our plates over a picture that keeps its own colours. The smaller levels get the plates' tones too, so that they are still
// there from afar; the seams are too fine for those.
async function platePicture({ data, width, height }, { plating: { tone, seam, size } }, level) {
  const out = data.slice(),
    across = (width + 3) >> 2,
    down = (height + 3) >> 2,
    { tone: tones, seam: seams } = platingTile(),
    gains = Float32Array.from({ length: 256 }, (_, i) => 1 + ((i - 128) / 127) * tone);
  // a large picture has a million blocks and few colours: each is worked out once for each tone
  const done = new Int32Array(1 << 16).fill(-1),
    made = new Uint16Array(1 << 16),
    lit = (c, t) => {
      const slot = (Math.imul(c, 257) ^ (t * 40503)) & 0xffff,
        key = (c << 8) | t;
      if (done[slot] !== key) {
        done[slot] = key;
        made[slot] = lit565(c, gains[t]);
      }
      return made[slot];
    };
  for (let y = 0, at = 8; y < down; y++) {
    // the largest take a tenth of a second: the game goes on between strips of it
    if (y && y % 128 === 0) await new Promise(go => setTimeout(go));
    const by = y << level,
      row = (((by / size) | 0) % PLATING) * PLATING,
      top = level || by % size ? 0 : SEAM_TOP;
    for (let x = 0; x < across; x++, at += 16) {
      const bx = x << level,
        p = row + (((bx / size) | 0) % PLATING),
        t = tones[p] + 128,
        line = seams[p] & ((level || bx % size ? 0 : SEAM_LEFT) | top),
        c = out[at] | (out[at + 1] << 8),
        d = out[at + 2] | (out[at + 3] << 8);
      let c0, c1;
      if (line) {
        // one hue for the whole block, its texels between the lightest and the darkest
        const a = luma565(c),
          b = luma565(d),
          of = a > b ? c : d,
          own = Math.max(a, b) || 1,
          [high, low] = seamTexels(out, at, Math.min(255, a * gains[t]), Math.min(255, b * gains[t]), line, 1 - seam);
        c0 = lit565(of, high / own);
        c1 = lit565(of, low / own);
      } else {
        c0 = lit(c, t);
        c1 = lit(d, t);
      }
      out[at] = c0;
      out[at + 1] = c0 >> 8;
      out[at + 2] = c1;
      out[at + 3] = c1 >> 8;
    }
  }
  return out;
}

const SEAM_LEFT = 1,
  SEAM_TOP = 2;
const texels = new Float32Array(16);
// A block with a seam along its left column or top row, packed again from its sixteen grey texels.
function seamBlock(out, at, a, b, seam, dark) {
  const [high, low] = seamTexels(out, at, a, b, seam, dark),
    c0 = GREYS[high | 0],
    c1 = GREYS[low | 0];
  out[at] = c0;
  out[at + 1] = c0 >> 8;
  out[at + 2] = c1;
  out[at + 3] = c1 >> 8;
}

// Its texels' places between its lightest and its darkest, which it gives back.
function seamTexels(out, at, a, b, seam, dark) {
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
  const span = high - low || 1;
  for (let row = 0; row < 4; row++) {
    let bits = 0;
    for (let i = 0; i < 4; i++) bits |= [0, 2, 3, 1][Math.round(((high - texels[row * 4 + i]) / span) * 3)] << (i * 2);
    out[at + 4 + row] = bits;
  }
  return [high, low];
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
