// Galactic War fork (GPL-3.0-or-later): the war's main factions (DESIGN.md §6 decision 469).
//
// Those a player can join, and which the war counts as its great powers whether anybody plays them or not: they field four main
// and four sector fleets, their capitals earn the homeworld rate, they have unrest when they grow large, and the others' goals ask for
// their worlds. The CIS is the fourth. A place that means one or some of them for a reason of its own (the Consortium's bounty, who
// hunts the Malevolence) names those.
//
// No imports: the AI's modules read it as they load.

/** By the engine's names. */
export const MAIN_FACTIONS = ['Empire', 'RebelAlliance', 'CriminalUnderworld', 'CIS'];
/** In capitals, as the war's modules compare them. */
export const MAINS = MAIN_FACTIONS.map(f => f.toUpperCase());
export const isMain = faction => MAINS.includes(String(faction || '').toUpperCase());

/** How a goal or a mission calls them. */
export const FOE_NAMES = { EMPIRE: 'the Empire', REBELALLIANCE: 'the Rebels', CRIMINALUNDERWORLD: 'the Consortium', CIS: 'the CIS' };
