// Galactic War fork (GPL-3.0-or-later): the unit cards of the fork's own ships: their pictures and their descriptions.
//
// Pictures: the game and every mod keep theirs in one sheet (MT_CommandBar), which the menus, the hero row, the galaxy map and the
// radar all read. Ours are added at its foot as it loads (icons.js loadIcons), so all of them find ours by name as they do any other.
// They are made from our own models by tools/war-art/cards.py.
//
// Descriptions: the game wants a list of text names, and shows each on a line of its own. describeShip gives a ship such a list:
// the heading lines and the hull's own weapons and garrison by the names the installed game or mod has for them, and our lines
// under names of ours, put among the game's texts (warTexts) again whenever the language changes.
//
// A new ship of ours: a row in WAR_ICONS with its pictures, its files in warart.js, and a describeShip where it is made.
//
// No imports: gamedata.js and icons.js load this.

/** The picture's name in the sheet: the size it takes there. */
export const WAR_ICONS = {
  'WAR_CARD_AHSOKA.PNG': 50,
  'WAR_CARD_ANAKIN.PNG': 50,
  'WAR_CARD_BOKATAN.PNG': 50,
  'WAR_CARD_CENTERPOINT.PNG': 50,
  'WAR_CARD_DARK_REAPER.PNG': 50,
  'WAR_CARD_DISSIDENT.PNG': 50,
  'WAR_CARD_DURGE.PNG': 50,
  'WAR_CARD_GALLANDRO.PNG': 50,
  'WAR_CARD_HK47.PNG': 50,
  'WAR_CARD_INTRANSIGENT.PNG': 50,
  'WAR_CARD_KALANI.PNG': 50,
  'WAR_CARD_KYP.PNG': 50,
  'WAR_CARD_LANDO.PNG': 50,
  'WAR_CARD_LOATHSOM.PNG': 50,
  'WAR_CARD_LUMIYA.PNG': 50,
  'WAR_CARD_MASS_SHADOW_GENERATOR.PNG': 50,
  'WAR_CARD_MAUL.PNG': 50,
  'WAR_CARD_REBEL_DREADNOUGHT.PNG': 50,
  'WAR_CARD_SINGH.PNG': 50,
  'WAR_CARD_TENENIEL.PNG': 50,
  'WAR_CARD_TF_CARRIER.PNG': 50,
  'WAR_CARD_TUUK.PNG': 50,
  'WAR_CARD_VENGEANCE.PNG': 50,
  'WAR_CARD_VENTRESS.PNG': 50,
  'WAR_CARD_VONG_BOMBER.PNG': 50,
  'WAR_CARD_VONG_DKRID.PNG': 50,
  'WAR_CARD_VONG_DREADNOUGHT.PNG': 50,
  'WAR_CARD_VONG_IFRIIL.PNG': 50,
  'WAR_CARD_VONG_MATALOK.PNG': 50,
  'WAR_CARD_VONG_MIID.PNG': 50,
  'WAR_CARD_VONG_MIIDASSAULT.PNG': 50,
  'WAR_CARD_VONG_MIIDBASAL.PNG': 50,
  'WAR_CARD_VONG_SCOUT.PNG': 50,
  'WAR_CARD_VONG_SKIPPER.PNG': 50,
  'WAR_CARD_VONG_SLAVESHIP.PNG': 50,
  'WAR_CARD_VONG_SLAYER.PNG': 50,
  'WAR_CARD_VONG_SPORE.PNG': 50,
  'WAR_CARD_VONG_VUASPAR.PNG': 50,
  'WAR_CARD_WORLDSHIP.PNG': 50,
  'WAR_CARD_ZANN_DREADNOUGHT.PNG': 50,
  'WAR_RADAR_DARK_REAPER.PNG': 100,
  'WAR_RADAR_DISSIDENT.PNG': 100,
  'WAR_RADAR_INTRANSIGENT.PNG': 100,
  'WAR_RADAR_MASS_SHADOW_GENERATOR.PNG': 100,
  'WAR_RADAR_REBEL_DREADNOUGHT.PNG': 100,
  'WAR_RADAR_VENGEANCE.PNG': 100,
  'WAR_RADAR_WORLDSHIP.PNG': 100,
  'WAR_RADAR_ZANN_DREADNOUGHT.PNG': 100
};

/**
 * The sheet with our pictures added under it. `sheet`: { width, height, data }, four bytes a pixel; `pictures`: a list of
 * [name, the same]. Returns { sheet, rects }, or null with nothing to add. The rest of the sheet stays as it was.
 */
export function addIcons(sheet, pictures) {
  const list = pictures.filter(([, p]) => p?.width && p.width <= sheet.width);
  if (!list.length) return null;
  const gap = 2, // so that a picture is not mixed with its neighbour when it is drawn at another size
    rects = [];
  let x = 0,
    y = sheet.height + gap,
    row = 0;
  for (const [name, p] of list) {
    if (x + p.width > sheet.width) [x, y, row] = [0, y + row + gap, 0];
    rects.push([name, { x, y, w: p.width, h: p.height }, p]);
    x += p.width + gap;
    row = Math.max(row, p.height);
  }
  const height = y + row + gap,
    data = new Uint8ClampedArray(sheet.width * height * 4);
  data.set(sheet.data);
  for (const [, r, p] of rects)
    for (let i = 0; i < r.h; i++) data.set(p.data.subarray(i * r.w * 4, (i + 1) * r.w * 4), ((r.y + i) * sheet.width + r.x) * 4);
  return { sheet: { width: sheet.width, height, data }, rects: rects.map(([n, r]) => [n, r]) };
}

const texts = new Map();

/** Puts our lines among the game's texts: once the ships are made, and whenever a language's texts replace the last one's. */
export function warTexts(db) {
  // the mod's own slip in the names of several ships
  for (const [id, text] of db.text)
    if (/destoryer/i.test(text))
      db.text.set(
        id,
        text.replace(/(dest)or(yer)/gi, (all, a, b) => a + (all[4] === 'O' ? 'RO' : 'ro') + b)
      );
  // and a bracket left behind a name ("Consular Cruiser]")
  for (const [id, text] of db.text) if (/^[^[\]]+\]$/.test(text)) db.text.set(id, text.slice(0, -1));
  for (const [id, text] of texts) db.text.set(id, text);
}

const key = x => String(x || '').toUpperCase();
/** One of our lines: its name, for a ship's list. */
function line(id, text) {
  texts.set(key(id), text);
  return id;
}

/** The same, for any other text of ours (omens.js). */
export const warLine = line;

/** A distance or the like in our lines: 3000 is 3,000. */
export const figure = n => String(Math.round(n)).replace(/\B(?=(\d{3})+$)/g, ',');
export const percent = x => Math.round(x * 100) + '%';

/** The hull's own lines about its guns and hangars, from its list: everything from "Weapons" up to its history. */
function fitted(hull) {
  const ids = hull.list('Encyclopedia_Text'),
    from = ids.findIndex(id => key(id) === 'TEXT_WEAPONS'),
    end = ids.findIndex((id, i) => i > from && /_DESC(_\d+)?$/i.test(id));
  if (from < 0) return [];
  const out = ids.slice(from, end < 0 ? ids.length : end);
  while (out.length && key(out.at(-1)) === 'TEXT_LINE') out.pop();
  return out;
}

/**
 * Gives a ship its card, as the game's own ships have theirs: its figures, its guns and hangars, what it does and its history.
 * `spec`: { note, does: [lines], history }. `cls`: the line under its name.
 */
export function describeShip(t, hull, { note = '', does = [], history = '', cls = '' }) {
  const id = part => key(t.name) + '_' + part,
    set = (k, v) => t.props.set(k.toLowerCase(), [String(v)]),
    list = [];
  if (note) list.push(line(id('NOTE'), note), 'TEXT_LINE');
  list.push(
    'TEXT_STATS',
    // our ships are as fast as their hulls, and the mod's own figure is not the one the ship flies by
    hull.list('Encyclopedia_Text').find(x => /^TEXT_STATS_SPEED/i.test(x)) || line(id('SPEED'), 'Speed: ' + t.num('Max_Speed', 0)),
    line(id('SHIELD'), 'Shield: ' + Math.round(t.num('Shield_Points', 0))),
    line(id('HEALTH'), 'Health: ' + Math.round(t.num('Tactical_Health', 0)))
  );
  const guns = fitted(hull);
  if (guns.length) list.push('TEXT_LINE', ...guns);
  if (does.length) list.push('TEXT_LINE', line(id('DOES'), 'Special:'), ...does.map((text, i) => line(id('DOES_' + (i + 1)), text)));
  if (history) list.push('TEXT_LINE', line(id('DESC'), history));
  set('Encyclopedia_Text', list.join(' '));
  if (cls) set('Encyclopedia_Unit_Class', line(id('CLASS'), 'Class: ' + cls));
}

/** A description in plain words as the game wants it: the name of a line. One that is a list of names already stays as it is. */
export const describeAs = (type, text) => (/\s/.test(text || '') ? line(key(type) + '_DESC', text) : text || '');
