// Galactic War fork (GPL-3.0-or-later): room below the row of enemy heroes at the top left (DESIGN.md §6 decision 391).
//
// The subtitles and the list of battles start in the corner the portraits stand in. The portraits grow with the window, so how far
// down they reach is measured, not assumed; it was a fixed 44 pixels, which a large window's portraits covered.

let seen = null;
/** How far down the page the row of enemy heroes reaches, in px, 0 without one. */
export function heroesBottom(doc = typeof document === 'undefined' ? null : document) {
  const row = doc?.getElementById('hero_evil');
  if (!row?.childElementCount || !row.getClientRects().length) return 0;
  const key = [row.childElementCount, row.style.zoom, row.style.transform, innerWidth, innerHeight].join();
  if (seen?.row === row && seen.first === row.firstElementChild && seen.key === key) return seen.bottom;
  const bottom = Math.max(...[...row.children].map(e => e.getBoundingClientRect().bottom));
  seen = { row, first: row.firstElementChild, key, bottom };
  return bottom;
}

/** Moves the story's lines below the heroes (and at least to `least`). */
export function clearOfHeroes(screenText, least = 0) {
  if (!screenText?.root) return;
  const root = screenText.root,
    down = Math.round(Math.max(least, heroesBottom())),
    want = down ? `translateY(${down}px)` : '';
  if (root.style.transform !== want) root.style.transform = want;
}
