// Galactic War fork (GPL-3.0-or-later): the pointer over a ship doesn't flicker (DESIGN.md §6 decision 415).
//
// The game's pointer over a ship is an arrow that glows a little in four pictures. A page can only show that by giving the browser a new
// cursor ten times a second, and in a crowded battle ships pass from under it all the time, with the plain arrow in between.
export const LINGERS = 200; // ms without anything under it before it is the plain arrow again
const [OVER, PLAIN] = ['POINTER_SELECT', 'POINTER_NORMAL'];

/** The one picture this pointer is shown in, its brightest, or -1 if it moves as the game has it. */
export const stillFrame = (name, frames) => (name === OVER && frames > 1 ? Math.min(2, frames - 1) : -1);

/** Whether `pointers` keeps the pointer it has for now though it is asked for `name`; asked every frame. */
export function lingers(pointers, name, now = performance.now()) {
  if (pointers.name !== OVER || name !== PLAIN) {
    pointers.left = null;
    return false;
  }
  pointers.left ??= now;
  return now - pointers.left < LINGERS;
}
