// Galactic War fork (GPL-3.0-or-later): a commander's scout goes into a battle first (DESIGN.md §6 decision 394).
//
// On the map a commander may mark one of their ships as the scout (commander.js setScout; state.scout is her number). In a battle only
// she jumps in, and the rest of their fleet, the flagship included, waits outside until the commander calls it ({ c: 'warFleet' },
// commands.js), or for WAIT seconds at most, so that nobody holds a battle up. It is each commander's own: the computer's ships and the
// other commanders' come as ever. Whether the scout lives makes no difference to the wait: without her the commander decides between
// calling the fleet and leaving, which loses only the scout.
//
// In an RTS battle nothing waits for a word: the commander brings each ship in as ever, and the hold (`alone`) only says that a lost
// scout is not yet a lost battle, until the first is called or for WAIT seconds without her.
//
// What waits is in the player's reserve like any ship without room (reinforcements, aiPool, campaignBook.waiting), so leaving, the
// result and the count of a battle know it already. The player's `warHold` keeps the reserve from coming in.
// The page's part is scoutline.js.

/** How long a fleet waits for its commander's word, in seconds. */
export const WAIT = 120;
/** ... counted from when their page has the battle, if that is within this long. */
export const LOADING = 60;

/** Marks the scout among a commander's ships of a battle set-up. */
export function markScout(units, nid) {
  const u = Number.isInteger(nid) && units.length > 1 ? units.find(x => x.nid === nid) : null;
  if (u) u.scout = true;
  return !!u;
}

/** Splits a side's roster by `split`, with the fleets that wait for their scouts left out of it. */
export function scoutSplit(roster, split) {
  const led = new Set(roster.filter(u => u.scout && u.control).map(u => u.control)),
    held = u => led.has(u.control) && !u.scout;
  if (!led.size) return split(roster);
  const { field, waiting } = split(roster.filter(u => !held(u)));
  return { field, waiting: [...waiting, ...roster.filter(held)] };
}

/** Has a player's reserve wait for their word; `alone`: in an RTS battle, see above. */
export const holdFleet = (w, p, alone = false) => (p.warHold = alone ? { alone, since: w.time } : { since: w.time, until: w.time + WAIT });
/** Whether a player's fleet still waits for it. */
export const fleetHeld = (w, p) => !!p?.warHold && !p.warHold.alone && w.time < p.warHold.until && !!p.aiPool?.some(e => !e.scout);
/** Whether a ship of a player's reserve may not come in yet: any but the scout. */
export const heldBack = (w, p, entry) => !!p?.warHold && !entry?.scout && fleetHeld(w, p);
/** Whether a side has a fleet outside that waits for its commander: it isn't beaten yet. */
export const sideHeld = (w, team) => team.players.some(p => fleetHeld(w, p) || scoutAlone(w, p));
function scoutAlone(w, p) {
  const h = p?.warHold;
  if (!h?.alone || !p.reinforcements.length) return false;
  if (shipsHere(w, p)) h.lost = undefined;
  else h.lost ??= w.time;
  return h.lost === undefined || w.time < h.lost + WAIT;
}
const shipsHere = (w, p) => [...w.units, ...(w.squads || [])].some(e => !e.dead && e.player === p && !e.isStation && !e.isStructure);
/** An RTS battle's commander has called a ship in. */
export const shipCalled = p => {
  if (p.warHold?.alone) p.warHold = null;
};

/** For a save of the battle (savegame.js), whose reserve is that of a battle just placed: what is out there now, and whether it waits. */
export function loadHold(p, saved) {
  p.warHold = saved ? { ...saved } : null;
  if (!p.human || !p.aiPool) return;
  const left = [...p.reinforcements];
  p.aiPool = p.aiPool.filter(e => {
    const i = left.indexOf(e.type);
    if (i >= 0) left.splice(i, 1);
    return i >= 0;
  });
}

/** The commander calls the fleet in (commands.js 'warFleet'). */
export function callFleet(w, p) {
  if (!fleetHeld(w, p)) return { why: 'No fleet of yours is waiting outside' };
  p.warHold = null;
  return { ok: true };
}
/** A commander's page has loaded the battle: their time to look round begins now. */
export function scoutSeen(w, p) {
  const h = p?.warHold;
  if (!h || h.alone || h.seen || w.time - h.since > LOADING) return;
  h.seen = true;
  h.until = w.time + WAIT;
}

/** How it stands for a commander: { s: 'coming' | 'in' | 'lost', left, ships }, or null when no fleet of theirs waits. */
export function scoutState(w, p) {
  if (!fleetHeld(w, p)) return null;
  const here = shipsHere(w, p);
  return {
    s: here ? 'in' : p.aiPool.some(e => e.scout && p.reinforcements.includes(e.type)) ? 'coming' : 'lost',
    left: Math.max(1, Math.ceil(p.warHold.until - w.time)),
    ships: p.aiPool.filter(e => !e.scout && p.reinforcements.includes(e.type)).length
  };
}
