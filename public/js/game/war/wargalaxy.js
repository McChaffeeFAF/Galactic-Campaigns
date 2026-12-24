// Galactic War fork (GPL-3.0-or-later): whether a galaxy runs the war's rules. war/economy.js marks every one, in the browser and on
// the server alike; `warSandbox` marks only the browser's (its commander, its save), so no rule may ask for that.
/** What players see this called: a working title (decision 288). Code, folders and comments keep "Galactic War fork". */
export const WAR_TITLE = 'Galactic Campaigns';

export const isWarGalaxy = g => !!g?.warNoGround;
