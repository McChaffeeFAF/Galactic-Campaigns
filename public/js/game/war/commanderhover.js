// Galactic War fork (GPL-3.0-or-later): what a description box shows for the player's commander (DESIGN.md decision 168).
//
// The commander's hero is their flagship's record, which carries the hull's type. Its hover box used to draw the hull's
// ship portrait; it now shows the commander's custom avatar (war/avatar.js) and their current rank (commanderkit.js),
// with the custom name and description as before (decision 152). Display only: nothing here reaches the simulation.
// Each box calls one of the two functions below and gets { face, rank, name } or null (any other unit, unchanged):
//   - tipForRecord: the galaxy (hero row, planet overview), from the commander and a galaxy record;
//   - tipForEntity: a battle (hover info box, ship list), from the world's warCommander data and a battle entity.
import { commanderFace } from './avatar.js';
import { rankTitle, rankOf } from './commanderkit.js';

/** The box data for a galaxy record: the commander's flagship, else null. `commander` is a Commander (commander.js). */
export function tipForRecord(commander, record) {
  if (!commander || !commander.isFlagship(record)) return null;
  return { face: commanderFace(commander.state), rank: rankTitle(rankOf(commander.state), commander.state.faction), name: commander.name };
}

/** The box data for a battle entity: the commander's hero ship, else null. `wc` is world.warCommander. */
export function tipForEntity(wc, entity) {
  if (!wc || !entity || !(entity.warHero || entity.squad?.warHero)) return null;
  return { face: commanderFace(wc), rank: rankTitle(wc.rank, wc.faction), name: wc.name || '' };
}

/** A short string that changes when the box content does (for a tooltip's key). */
export const tipKey = t => (t ? '|c:' + t.rank + ':' + t.face.length + t.face.slice(-24) : '');

/** The class line of the box: the rank and the commander's name. */
export const tipLine = t => (t.name ? t.rank + ' ' + t.name : t.rank);
