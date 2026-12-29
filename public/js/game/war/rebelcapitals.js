// Galactic War fork (GPL-3.0-or-later): who has two capitals: the Rebels (DESIGN.md §6 decision 243) and the CIS (471). A module of
// its own, with no imports: the AI's modules read it as they load.

/** The first is the engine's home for them while they hold it (war/rebelbase.js). */
export const REBEL_BASES = ['Yavin_GC', 'Hoth_GC'];
/** The CIS's: Muunilinst in the north, and Mustafar in the south, its home once Muunilinst is lost (war/starts.js setWarCapitals). */
export const CIS_BASES = ['Muunilinst_GC', 'Mustafar_GC'];
export const CAPITALS = { REBELALLIANCE: REBEL_BASES, CIS: CIS_BASES };

const key = x => String(x || '').toUpperCase();
/**
 * A faction's home in the engine (`player.home`): the first of `capitals` it holds, else its richest world (as commander.js spawnPlanet and
 * eraheroes.js arrivalPlanet choose), so that a loaded war, which has only the map to go by, comes to the same. It goes back when a capital is
 * retaken. Returns the index of the capital held, or -1 for none; a side with no world keeps the home it had.
 */
export function settleHome(g, faction, capitals = CAPITALS[key(faction)] || []) {
  const own = g.planets.filter(p => !p.destroyed && !p.background && !p.warPlaceholder && key(p.owner) === key(faction)),
    worth = p => p.type?.num?.('Planet_Credit_Value', 0) || 0,
    capital = capitals.map(n => own.find(p => p.name === n)).find(Boolean),
    at = capital || [...own].sort((a, b) => worth(b) - worth(a))[0],
    player = g.players?.find(p => key(p.faction) === key(faction));
  if (at && player) player.home = g.planets.indexOf(at);
  return capital ? g.planets.indexOf(capital) : -1;
}
