// Galactic War fork (GPL-3.0-or-later): finds the player's own copy of the PT/OT Music Massive Expansion and serves its music to
// the page (DESIGN.md §6 decision 301). The mod is optional and never part of ours: the player subscribes to it on the Workshop,
// and this reads its tracks and its list of what plays when from their disk. Its other files, which replace the factions', are not
// read, so it stands beside any mod. What the page does with it: public/js/game/war/filmmusic.js.
import fs from 'node:fs';
import path from 'node:path';

export const MUSIC_MOD = '3487130949';
const GAME_ID = '32470';

const entry = (dir, name) => {
  try {
    const found = fs.readdirSync(dir).find(n => n.toLowerCase() === name.toLowerCase());
    return found ? path.join(dir, found) : null;
  } catch {
    return null;
  }
};
/** A path under `root`, whatever the case of its names; null when there is none. */
const under = (root, ...names) => names.reduce((dir, name) => dir && entry(dir, name), root);

/** Reads a folder of the mod: { root, events, tracks }, `tracks` by file name in capitals. Null if it isn't one. */
export function readMusicMod(root) {
  const list = root && under(root, 'Data', 'XML', 'MusicEvents.xml'),
    dir = root && under(root, 'Data', 'Audio', 'Music');
  if (!list || !dir) return null;
  const tracks = new Map();
  for (const name of fs.readdirSync(dir)) if (/\.mp3$/i.test(name)) tracks.set(name.toUpperCase(), path.join(dir, name));
  return tracks.size ? { root, events: fs.readFileSync(list, 'latin1'), tracks } : null;
}

/**
 * The player's copy, or null. `set`: a folder of their choice, or "off". Else the Workshop's folder: beside a mod that is in it, or
 * in the Steam library the game is in.
 */
export function findMusicMod({ game = '', mods = [], set = '' } = {}) {
  if (/^off$/i.test(set)) return null;
  if (set) return readMusicMod(set);
  const beside = mods.map(m => path.resolve(m)).filter(m => path.basename(path.dirname(m)) === GAME_ID);
  const places = beside.map(m => path.join(path.dirname(m), MUSIC_MOD));
  if (game) places.push(path.resolve(game, '..', '..', 'workshop', 'content', GAME_ID, MUSIC_MOD));
  for (const place of places) {
    const found = readMusicMod(place);
    if (found) return found;
  }
  return null;
}

/**
 * Answers `/filmmusic/list` ({ events, tracks }) and `/filmmusic/<track>`. Only names in the mod's own music folder are served.
 * Returns whether the request was for it.
 */
export function serveMusicMod(mod, pathname, res) {
  const at = '/filmmusic/';
  if (!pathname.startsWith(at)) return false;
  const name = pathname.slice(at.length);
  const nothing = () => {
    res.writeHead(204);
    res.end();
  };
  if (!mod) nothing();
  else if (name === 'list') {
    const body = JSON.stringify({ events: mod.events, tracks: [...mod.tracks.keys()] });
    res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body), 'Cache-Control': 'no-cache' });
    res.end(body);
  } else {
    const file = mod.tracks.get(name.toUpperCase());
    if (!file) nothing();
    else
      fs.readFile(file, (error, bytes) => {
        if (error) return nothing();
        res.writeHead(200, { 'Content-Type': 'audio/mpeg', 'Content-Length': bytes.length, 'Cache-Control': 'max-age=86400' });
        res.end(bytes);
      });
  }
  return true;
}
