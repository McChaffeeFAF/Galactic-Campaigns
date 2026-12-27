// Galactic War fork (GPL-3.0-or-later): the commanders' seats in a battle of a hosted war (DESIGN.md §6 decision 309).
//
// A war played alone has one commander and one seat (battlecontrol.js). In a hosted war every commander with a fleet at the
// planet has a player of their own in the battle, on whichever side their faction is, and controls their own ships only (decision
// 122). The rest of each side is the computer's. Seats are kept free for commanders whose fleet arrives while the battle is on.
//
// A seat nobody sits in is run by the battle AI, as a pilot's other ships are.
import { commanderStates } from './commanders.js';
import { FLAGSHIPS } from './commander.js';
import { commanderBattleData } from './commanderbattle.js';
import { warAIType } from './battlecontrol.js';
import { markScout } from './scout.js';

const key = x => String(x || '').toUpperCase();
/** Free seats a faction gets in a battle, at most: enough for twelve friends who all come later than the first. */
const SPARE = 12;
/** ... and a faction that joins a running battle; and how many players a battle starts with, seats and all. Who sees a ship is
 * told by a bit for each, in a number that keeps 24 of them (spacerecord.js): these, and one faction that comes later. */
export const LATE_SPARE = 4;
const MOST_PLAYERS = 19;
export const SEAT_COLOR = '#3686f2';

/** The sides of a battle set-up. */
export const sidesOf = cb => [cb.attacker, cb.defender, ...(cb.warSides || [])];

/** The seat of commander `id` in a battle, { control, pid }, or null. */
export function seatIn(cb, id) {
  for (const control of cb.warControls || []) if (Object.hasOwn(control.seats, id)) return { control, pid: control.seats[id] };
  return null;
}

/** Gives a commander one of the free seats of their faction. Returns { control, pid }, or null when there is none. */
export function takeSeat(cb, id, faction) {
  const had = seatIn(cb, id);
  if (had) return had;
  const control = (cb.warControls || []).find(c => key(c.faction) === key(faction) && c.spare.length);
  if (!control) return null;
  control.seats[id] = control.spare.shift();
  return { control, pid: control.seats[id] };
}

/** How many seats a faction's commanders need in a battle, `taken` of them given: one more than there are, for who joins the war meanwhile. */
export function spareSeats(game, faction, taken = 0) {
  if (!Object.hasOwn(FLAGSHIPS, key(faction))) return 0;
  return Math.min(SPARE, commanderStates(game.galaxy).filter(s => key(s.faction) === key(faction)).length - taken + 1);
}

/** One commander's ships as a battle has them, the flagship first, and what they bring with them. `scout`: the marked one goes first. */
export function commanderPart(c, units, scout = true) {
  const mine = units.filter(u => c.owns(u)).map(u => ({ ...u, control: c.state.id })),
    kit = commanderBattleData(c, mine, c.effects().hangar ? c.hangarFighter() : null),
    lead = kit ? mine.findIndex(u => u.gid === kit.gid) : -1;
  if (lead > 0) mine.unshift(...mine.splice(lead, 1));
  if (lead >= 0) mine[0].lead = true; // (decision 327: she comes in before the others when she has to wait)
  if (scout) markScout(mine, c.state.scout);
  return { units: mine, kit };
}

/**
 * Puts the seats into the set-up of a battle in which every player is the computer's (runningbattles.js): the ships of each
 * commander there go to a player of their own. `coming`: the ids of those who fight; the others' fleets stay out of it, unless their
 * side would have nothing there. Nobody named, everybody is in.
 */
export function seatCommanders(game, setup, coming = []) {
  const cb = setup.campaign,
    commanders = [...(game.seats?.values() || [])],
    controls = [],
    kits = [];
  for (const side of sidesOf(cb)) {
    const team = side.team,
      lead = setup.teamFactions[team];
    if (coming.length) {
      const out = commanders.filter(c => !coming.includes(c.state.id)),
        rest = side.units.filter(u => !out.some(c => c.owns(u)));
      if (rest.length || side.station) side.units = rest;
    }
    for (const faction of new Set([lead, ...side.units.map(u => u.faction).filter(Boolean)])) {
      if (!Object.hasOwn(FLAGSHIPS, key(faction))) continue;
      const own = f => key(f || lead) === key(faction),
        ai = setup.players.findIndex(p => !p.human && p.team === team && own(p.faction));
      if (ai < 0) continue;
      const type = warAIType(game, faction),
        seat = () =>
          setup.players.push({
            human: true,
            peers: [],
            team,
            auto: true,
            color: SEAT_COLOR,
            faction,
            difficulty: setup.players[ai].difficulty,
            ...(type ? { warAIType: type } : {})
          }) - 1,
        control = { team, faction, seats: {}, ai, spare: [] };
      for (const c of commanders) {
        if (key(c.faction) !== key(faction)) continue;
        const { units, kit } = commanderPart(
          c,
          side.units.filter(u => own(u.faction)),
          !coming.length || coming.includes(c.state.id) // (who isn't there calls nobody)
        );
        if (!units.length) continue;
        const pid = (control.seats[c.state.id] = seat());
        setup.players[pid].name = c.name;
        if (kit) kits.push({ ...kit, id: c.state.id, pid });
        side.units = [...units, ...side.units.filter(u => !c.owns(u))];
      }
      for (let i = spareSeats(game, faction, Object.keys(control.seats).length); i > 0 && setup.players.length < MOST_PLAYERS; i--)
        control.spare.push(seat());
      controls.push(control);
    }
  }
  if (controls.length) cb.warControls = controls;
  if (kits.length) cb.warCommanders = kits;
  // (leaving is each commander's own; nobody settles it for the others)
  cb.autoResolve = { ...(cb.autoResolve || {}), allowed: false };
  return setup;
}
