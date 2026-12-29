// Galactic War fork (GPL-3.0-or-later): whose ships are these? The war's rules ask here instead of assuming one player.
//
// A war played alone keeps its commander in g.warSandbox.commander and its Commander in game.commander. A hosted war
// (war/warhost.mjs) keeps one of each per seated player: their saved states in g.warSeats, by the player's id, and the
// Commanders in game.seats. A page that joined a hosted war has only its own player's, where a war played alone has it.

const NONE = [];

/** The saved state of every commander in this galaxy. */
export const commanderStates = g => (g?.warSandbox?.commander ? [g.warSandbox.commander] : g?.warSeats ? Object.values(g.warSeats) : NONE);

/** The side the player of a war played alone joined, by its name in this galaxy, or null: the map is built anew after every battle. */
export const sideJoined = g => {
  const f = g?.warSandbox?.commander?.faction;
  return (f && g.players?.find(p => String(p.faction).toUpperCase() === String(f).toUpperCase())?.faction) || null;
};

/** Every Commander (commander.js) in this game. */
export const commandersOf = game => (game?.commander ? [game.commander] : game?.seats ? [...game.seats.values()] : NONE);

/** The ids of every ship a commander owns. */
export const commanderNids = g => new Set(commanderStates(g).flatMap(s => s.nids || NONE));

/** The state of the commander a ship belongs to, or null. */
export const commanderOfShip = (g, record) =>
  (Number.isInteger(record?.nid) && commanderStates(g).find(s => s.nids?.includes(record.nid))) || null;

/** Whether any commander owns a ship on the galaxy map. */
export const commanded = (game, record) => commandersOf(game).some(c => c.owns(record));

/** Whether a ship is some commander's flagship. */
export const isAnyFlagship = (g, record) => Number.isInteger(record?.nid) && commanderStates(g).some(s => s.flagshipNid === record.nid);

// ---- in a battle: the seats (battlecontrol.js, battleseats.js)

/** The seats of a battle (its campaign set-up, or its world): one entry for a war played alone, one per faction with commanders in a hosted one. */
export const controlsOf = x => x?.warControls || (x?.warControl ? [x.warControl] : NONE);
/** The officers in a battle's world with their flagships' kits (commanderbattle.js): one alone, or every commander of a hosted war there. */
export const officersOf = w => w?.warOfficers || (w?.warCommander ? [w.warCommander] : NONE);
/** What a battle calls the player of a seat: 'You', but for the other commanders of a hosted war's battle. */
export const seatName = (setup, cfg) =>
  !setup.campaign?.warControls || cfg.peers?.includes(setup.shooterNet?.me) ? 'You' : cfg.name || 'Open seat';
/** Whether commanders have seats on team `t` (an index). */
export const seatedTeam = (x, t) => controlsOf(x).some(c => c.team === t);
/** Whether player `id` is a commander's. */
export const isSeat = (x, id) => controlsOf(x).some(c => Object.values(c.seats).includes(id));

/** The ids of every ship of the galaxy that is alive. */
export function shipsAlive(g) {
  const live = new Set();
  for (const f of g.fleets) for (const u of f.units) if (!u.dead && Number.isInteger(u.nid)) live.add(u.nid);
  return live;
}
