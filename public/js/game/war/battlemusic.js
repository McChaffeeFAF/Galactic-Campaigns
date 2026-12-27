// Galactic War fork (GPL-3.0-or-later): the music of the great battles (DESIGN.md §6 decision 302).
//
// The game keeps a piece for the assault on a Death Star. In the war it plays through every battle a superweapon is in, on either
// side: the Death Stars, the Eclipses, the Galaxy Gun, the Mass Shadow Generator, the Dark Reaper, the Rebels' own Viscount, Darth
// Nihilus's ship, and Centerpoint Station over Corellia while it works. So does the battle for the shroud's home. It starts when the
// superweapon is on the field, so one called in later brings it along, and stays to the end. For the page alone.
import { db } from '../../gamedata.js';
import { isSuperweapon } from './ai/megaships.js';
import { isWarBattle } from './battlemap.js';
import { SHROUD } from './shroud.js';

const key = x =>
  String(x || '')
    .trim()
    .toUpperCase();
/** Heroes' ships that carry a superweapon under another name. */
const ALSO = /^(War_.*_Eclipse|Emperor_Palpatine_Eclipse|Ravager$)/i;
export const bringsGreatMusic = type => !!type && (isSuperweapon(type) || ALSO.test(type.name));

/** Whether this battle is one of them by where it is fought. */
export const greatPlace = setup =>
  isWarBattle(setup) && ((setup.warShroud > 0 && key(setup.campaign?.planetType) === key(SHROUD.site)) || setup.warStation === 'active');

/** Whether it is one now. */
export const isGreatBattle = (setup, world) =>
  isWarBattle(setup) && (greatPlace(setup) || !!world?.units?.some(u => !u.dead && u.player?.id >= 0 && bringsGreatMusic(u.type)));

/**
 * The piece as a side hears it: the one named like the side's own battle music (a music mod may have one for the Underworld, which the
 * game has not), else what the game gives the side for a superweapon, else the Rebels'. Empty when the game has none.
 */
export function greatTracks(faction) {
  const own = faction.tuples('Music_Event_List_Battle').find(t => key(t[0]) === 'SPACE')?.[1],
    names = [
      key(own).replace(/_BATTLE_MUSIC_EVENT$/, '_BATTLE_DEATH_STAR_MUSIC_EVENT'),
      key(faction.str('Music_Event_Space_Battle_Super_Weapon')),
      'SPACE_MAP_REBEL_BATTLE_DEATH_STAR_MUSIC_EVENT'
    ];
  for (const n of names) {
    const files = /DEATH_STAR/.test(n) ? db.music.get(n)?.list('Files') : null;
    if (files?.length) return files;
  }
  return [];
}

/** Gives the battle its great music: both its playlists, so it plays in the lulls too. `game`: main.js Game. */
export function useGreatMusic(game) {
  const files = greatTracks(game.human.faction);
  if (!files.length) return false;
  Object.assign(game.music, { ambient: files, battle: files, great: true });
  return true;
}

/**
 * At each look at the battle's music: changes over once a superweapon has come. Returns whether the great music plays: the battle's
 * own changes between fighting and quiet then stop, as each would start the piece again.
 */
export function watchGreatMusic(game) {
  const m = game.music,
    time = game.world.time;
  if (m.great) return true;
  if (!isWarBattle(game.setup) || time < (m.greatLook ?? 0)) return false;
  m.greatLook = time + 1;
  if (!isGreatBattle(game.setup, game.world) || !useGreatMusic(game)) return false;
  m.mode = '';
  game.setMusic('battle', true);
  return true;
}

/** The film music was switched on or off (filmmusic.js): the great music follows. */
export function renewGreatMusic(game) {
  const m = game?.music,
    had = m?.great && m.battle.join();
  if (had && useGreatMusic(game) && m.battle.join() !== had) game.resumeModeMusic();
}
