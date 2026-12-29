// Galactic War fork (GPL-3.0-or-later): what a description box shows for the player's commander (DESIGN.md decision 168).
//
// The commander's hero is their flagship's record, which carries the hull's type. Its hover box used to draw the hull's
// ship portrait; it now shows the commander's custom avatar (war/avatar.js) and their current rank (commanderkit.js),
// with the custom name and description as before (decision 152). Since decision 299 the rank and name are the box's title, the
// line under it says what they are and what they fly, and a commander without a story of their own gets one for their side.
// Display only: nothing here reaches the simulation.
// Each box calls one of the two functions below and gets { face, rank, name, about } or null (any other unit, unchanged):
//   - tipForRecord: the galaxy (hero row, planet overview), from the commander and a galaxy record;
//   - tipForEntity: a battle (hover info box, ship list), from the world's warCommander data and a battle entity.
import { commanderFace } from './avatar.js';
import { rankTitle, rankOf } from './commanderkit.js';
import { namedMember } from './herotype.js';
import { encyclopediaLines } from '../encyclopedialayout.js';

/** What a box says of a commander who has written nothing, by side. */
const ABOUT = {
  EMPIRE:
    "An officer of the Imperial Navy, trusted with a battle fleet and the Emperor's patience, neither of which is without limit. They go where the line is thinnest and hold it from the bridge of their own flagship.",
  REBELALLIANCE:
    'An officer of the Alliance Fleet, who left a safer life for a cause that needed ships and people to lead them. They strike where the Empire is not looking, and bring home as many crews as they can.',
  CRIMINALUNDERWORLD:
    "One of the Consortium's own captains, with a private fleet, a long memory and a share of every prize. They hold their rank for as long as they keep winning, and they know it.",
  CIS: 'A commander of the Separatist Holdouts, given a battle fleet by a droid general who found the numbers acceptable. Most of the crew is metal and none of it was told the war had ended.'
};
const about = faction => ABOUT[String(faction || '').toUpperCase()] || '';

/** The box data for a galaxy record: the commander's flagship, else null. `commander` is a Commander (commander.js). */
export function tipForRecord(commander, record) {
  if (!commander || !commander.isFlagship(record)) return null;
  const s = commander.state;
  return { face: commanderFace(s), rank: rankTitle(rankOf(s), s.faction), name: commander.name, about: about(s.faction) };
}

/**
 * A hosted war's other players for the hero row (decision 339), each at their flagship, or at what is left of their fleet: your own
 * side's, or everyone for who only watches. Nobody without a fleet. The caller makes them clickable, as its own heroes are.
 */
export function playerHeroes({ galaxy: g, me }) {
  const key = x => String(x || '').toUpperCase(),
    out = [];
  for (const p of new Set(g.warOthers?.values() || [])) {
    if (!g.observer && key(p.faction) !== key(me)) continue;
    let best = null;
    for (const fleet of g.fleets)
      for (const u of fleet.units)
        if (!u.dead && p.nids.includes(u.nid) && (!best || u.nid === (p.flagship ?? p.nids[0]))) best = { u, fleet };
    if (!best) continue;
    const { u, fleet } = best,
      face = commanderFace(p);
    out.push({
      e: { id: 'player:' + p.id, healthFrac: 1, planet: fleet.leg ? fleet.leg.b : fleet.planet, fleet },
      type: u.carries || u.type,
      face,
      commander: { face, rank: rankTitle(p.rank || 0, p.faction), name: p.name || '', about: about(p.faction) }
    });
  }
  return out;
}

/** The other players (g.warOthers) with ships among these: their portraits mark the pane. */
export function playersAmong(g, units) {
  const found = new Set();
  for (const u of g?.warOthers?.size ? units || [] : []) {
    const p = !u.dead && g.warOthers.get(u.nid);
    if (p) found.add(p);
  }
  return [...found];
}
/** Of these, the ones whose flagship is there, or the first ship of a fleet without one: one portrait each in the planet view. */
export const playersLeading = (g, units) =>
  playersAmong(g, units).filter(p => (units || []).some(u => u.nid === (p.flagship ?? p.nids[0])));

/** The box data for a battle entity: the commander's hero ship, else null. `wc` is world.warCommander. */
export function tipForEntity(wc, entity) {
  wc = entity?.warOfficer || entity?.squad?.warOfficer || wc; // (a hosted war's: seatofficer.js)
  if (!wc || !entity || !(entity.warHero || entity.squad?.warHero)) return null;
  return { face: commanderFace(wc), rank: rankTitle(wc.rank, wc.faction), name: wc.name || '', about: about(wc.faction) };
}

/**
 * How a hero's round portrait stands in the box beside a population number: smaller and a little to the right, since at its full
 * size it covers the number (decision 299). A ship's own picture, or a box without a number, stays as the game has it.
 */
export function portraitFit(type, commander, population) {
  const hero = commander || type?.bool?.('Is_Named_Hero') || namedMember(type);
  return population && hero ? { scale: 0.8, shift: 6 } : { scale: 1, shift: 0 };
}

/**
 * The type a battle's box speaks of for a fighter: its own, but for a hero in another's craft their squadron, which has their name
 * and story (Anakin Skywalker flies the TIE the mod gives Vader).
 */
export function tipType(entity) {
  const squad = entity.squad?.type;
  return squad && namedMember(squad) === entity.type && squad.str('Text_ID') !== entity.type.str('Text_ID') ? squad : entity.type;
}

/** A short string that changes when the box content does (for a tooltip's key). */
export const tipKey = t => (t ? '|c:' + t.rank + ':' + t.name + ':' + t.face.length + t.face.slice(-24) : '');

/** The title of the box: the rank and the commander's name ("Commander" stands for one who has given none: commander.js). */
export const tipLine = t => (t.name && t.name !== 'Commander' ? t.rank + ' ' + t.name : t.rank);

/** The line under it, as the game's own heroes have theirs: what they are, and the ship they fly. The box has room for two
 *  lines of `columns` letters above the description: a long ship's name stands alone. */
export function roleLine(t, ship, columns = Infinity) {
  const line = 'Fleet Commander' + (ship ? ' - ' + ship : '');
  return ship && encyclopediaLines(line, columns).length > 2 ? ship : line;
}
