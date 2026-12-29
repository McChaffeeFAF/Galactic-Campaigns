// Galactic War fork (GPL-3.0-or-later): the Rebels' starting worlds and bases (decisions 109, 110, 243).
//
// Remake scatters the Rebels' starting worlds across the galaxy. The war pulls them together
// (decision 110): on a new war they give up Dantooine and Ilum to the Independent Forces and take
// Bespin, Isde Nada and Terminus beside Hoth (joining Polis to it), and Phindar, Arda and Vjun
// beside Yavin. Their ships at the
// worlds they give up move to their nearest world; whoever held the taken worlds loses them, and
// their ships there leave for their own nearest planet.
//
// They have two capitals, Hoth and Yavin, in every war (decision 243, which replaced a roll of one). Main fleets form at
// each in turn (ai/spending.js MAIN_SEATS). The engine has room for one home, where the leaders' fleet waits: Yavin, or
// Hoth once Yavin is lost, or their richest world with neither. It isn't saved with the galaxy (the engine rebuilds its players from the campaign), so
// `setRebelHome` runs on every think.
import { WAR_INDEPENDENTS } from './factions.js';
import { REBEL_BASES, settleHome } from './rebelcapitals.js';
import { WAR_STARTS, applyStart } from './starts.js';

export const REBELS = 'RebelAlliance';
/** The worlds the Rebels take and give up on a new war (decision 110), from the war's start table. */
export const REBEL_START = WAR_STARTS.RebelAlliance;

/**
 * Makes the first base the Rebels hold their capital in the engine, or their richest world with none; `first`: capitals that come before
 * them (the New Republic's, warend.js). Returns the capital's planet index, or -1 with none held.
 */
export const setRebelHome = (g, faction = REBELS, first = []) => settleHome(g, faction, [...first, ...REBEL_BASES]);

/**
 * Gives the Rebels their war's starting worlds (war/starts.js runs every start, theirs included).
 * Only on a new war: a save has them already. Returns what changed.
 */
export function applyRebelStart(g, start = REBEL_START, faction = REBELS, to = WAR_INDEPENDENTS) {
  return applyStart(g, faction, start, { to });
}
