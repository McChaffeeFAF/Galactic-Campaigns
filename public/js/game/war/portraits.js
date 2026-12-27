// Galactic War fork (GPL-3.0-or-later): the portraits a commander can pick (DESIGN.md §6 decision 351), painted for this game and kept
// in public/portraits/. A commander's state names one as `stock:<file>`, so everyone in a war sees it without a picture being sent.

const STOCK = /^stock:([a-z0-9-]{1,60})$/;

/** The sets, with the side each suits best: files are `<set>-01.webp` and on. */
export const PORTRAIT_SETS = [
  { side: 'EMPIRE', name: 'Imperial officers', files: { 'imperial-officer-female': 8, 'imperial-officer-male': 8 } },
  { side: 'EMPIRE', name: 'Imperial army', files: { 'imperial-army-female': 4, 'imperial-army-male': 4 } },
  { side: 'REBELALLIANCE', name: 'Rebel officers', files: { 'rebel-officer-female': 8, 'rebel-officer-male': 8 } },
  { side: 'REBELALLIANCE', name: 'Rebel pilots', files: { 'rebel-pilot-female': 8, 'rebel-pilot-male': 8 } },
  { side: 'REBELALLIANCE', name: 'Rebel soldiers', files: { 'rebel-soldier-female': 8, 'rebel-soldier-male': 8 } },
  { side: 'CRIMINALUNDERWORLD', name: 'Crime lords', files: { 'criminal-warlord-female': 4, 'criminal-warlord-male': 4 } },
  { side: 'CRIMINALUNDERWORLD', name: 'Pirate captains', files: { 'pirate-captain-female': 4, 'pirate-captain-male': 4 } }
];

/** Every set with its portraits' names, a side's own first. */
export function portraitsFor(faction) {
  const mine = String(faction || '').toUpperCase();
  return PORTRAIT_SETS.map(s => ({
    side: s.side,
    name: s.name,
    names: Object.entries(s.files).flatMap(([f, n]) => Array.from({ length: n }, (_, i) => `${f}-${String(i + 1).padStart(2, '0')}`))
  })).sort((a, b) => (b.side === mine) - (a.side === mine));
}
const known = new Set(portraitsFor('').flatMap(s => s.names));

export const stockRef = name => (known.has(name) ? 'stock:' + name : null);
/** Where a picked portrait's picture is, or null for any other reference. */
export function stockUrl(ref) {
  const name = STOCK.exec(ref || '')?.[1];
  return known.has(name) ? `portraits/${name}.webp` : null;
}
