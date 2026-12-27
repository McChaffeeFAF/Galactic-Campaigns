// Galactic War fork (GPL-3.0-or-later): the colours of the sides in a hosted war's battle (DESIGN.md §6 decision 361).
//
// Every ship wears its faction's colour from the war map, whoever commands it, so a battle reads like the map does, for those who
// only watch too.
import { factionColor } from '../../gamedata.js';

/** The least the brightest channel of a colour gets: the darkest factions would be lost on the radar and against space. */
const BRIGHT = 160;

/** `#rrggbb` lifted to be seen on black, its hue kept. */
export function lifted(hex) {
  const c = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)),
    k = Math.max(1, BRIGHT / Math.max(1, ...c));
  return (
    '#' +
    c
      .map(v =>
        Math.min(255, Math.round(v * k))
          .toString(16)
          .padStart(2, '0')
      )
      .join('')
  );
}

/** The colour of a faction's ships in the battle of set-up `setup`, or null where it is not a hosted war's. */
export function battleColour(setup, faction) {
  if (!setup?.campaign?.warControls || !setup.shooterNet) return null;
  const c = factionColor(faction);
  return c && lifted(c);
}
