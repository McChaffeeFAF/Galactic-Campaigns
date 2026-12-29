// Galactic War fork (GPL-3.0-or-later): the words beside a hero's ship when what they do begins or grows (herobattle.js, decision 440).
//
// On the page that draws the battle, from the same event as the looks (abilitystate.js), and only for a ship the player can see.
import { boardedParts, WORKS } from './droids.js';
import { BOARDING, OVERRIDE, PROTOCOL, STRIKE, THEATRE } from './heroshipdata.js';

const SAYS = {
  'says-analyst': n => [`Analysis: ${n}% more damage`, '#a8dcff'],
  'says-reckless': n => [`Reckless: ${n}% more damage`, '#ff9a7a'],
  // (Kyp Durron: how many strikes of late)
  'says-temper': n =>
    n >= STRIKE.most ? ['The dark side takes Kyp Durron', '#ff7ae0'] : [`The dark side: ${n} of ${STRIKE.most}`, '#d9a8ff'],
  'says-marked': () => [`Marked by HK-47 for ${PROTOCOL.lasts} seconds`, '#ff7a64'],
  'says-boarded': n => [`Boarded: ${WORKS[n]} out for ${BOARDING.lasts} seconds`, '#ffc46a'],
  'says-silent': n => [`Override: ${n ? 'some guns' : 'guns'} silent for ${OVERRIDE.lasts} seconds`, '#ff8ae0'],
  'says-studied': n => [`Study the Enemy: up to ${n}% more damage`, '#a8dcff'],
  'says-theatre': n => [
    n > 1 ? `Theatre Shield up for ${THEATRE.lasts} seconds` : `Theatre Shield below ${n ? 'half' : 'a quarter'}`,
    n > 1 ? '#7af0d8' : '#ffb06a'
  ],
  'says-regen': n => [n ? 'Heavy fire slows the regeneration' : 'Regenerating', n ? '#ffb06a' : '#8dffa8'],
  'says-orderly': () => ['Orderly withdrawal: retreating faster', '#9af0ff']
};

/** `view`: the renderer. Says each line once, and again when its number changes. */
export function heroWords(view, rows) {
  const had = view.warWords || new Map(),
    now = new Map();
  for (const [u, state, n] of Array.isArray(rows) ? rows : []) {
    // (for the list of a ship's hard points: hardpoints.js state)
    if (state === 'breach' && u) for (const h of boardedParts(u, n)) h.warShownOut = (u.world?.time || 0) + 2.5;
    const says = SAYS[state];
    if (!says || !u || u.dead) continue;
    const id = u.id + state;
    if (had.get(id) === n) now.set(id, n);
    else if (u.obj?.visible) {
      now.set(id, n);
      const [text, color] = says(n);
      view.floatText(u.x, u.y, (u.z || 0) + (u.height || 0), text, color);
    }
  }
  view.warWords = now;
}
