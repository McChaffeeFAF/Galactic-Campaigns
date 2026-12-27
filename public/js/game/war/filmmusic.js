// Galactic War fork (GPL-3.0-or-later): the PT/OT Music Massive Expansion, if the player has it (DESIGN.md §6 decision 301).
//
// The page asks its own server for the player's copy (war/musicmod.mjs). Where the mod has music for a moment (a side's map, its
// battles, a victory), it takes the place of what the game or Remake plays then; every other moment keeps its own. A track of the
// mod's carries MARK in a playlist, so a file of the same name in the game stays the game's. A switch in the options turns it off.
// Music is each player's own affair: nothing here reaches the simulation, a save or another player.
import { parseXML } from '../../xml.js';

const MARK = 'filmmusic:',
  STORE = 'gw-film-music';
/** By the moment's name: [the game's own, the mod's]. */
const both = new Map();
let store = null; // db.music

export const filmMusicFound = () => both.size > 0;
export function filmMusicOn() {
  try {
    return localStorage.getItem(STORE) !== '0';
  } catch {
    return true;
  }
}

/** Marks the mod's own tracks in a playlist; the rest are the game's, which the mod counts on. */
export const markTracks = (text, tracks) =>
  text
    .split(/[\s,]+/)
    .filter(Boolean)
    .map(f => (tracks.has(f.toUpperCase()) ? MARK + f : f))
    .join(', ');

function use(on) {
  for (const [name, [own, film]] of both) {
    if (on) store.set(name, film);
    else if (own) store.set(name, own);
    else store.delete(name);
  }
}

/** Called once the game's music list is read. `read`: gamedata.js readObjects. Returns whether the player has the mod. */
export async function loadFilmMusic(db, read) {
  both.clear();
  store = db.music;
  if (typeof document === 'undefined') return false; // the battle's thread and the headless host play nothing
  try {
    const r = await fetch((globalThis.SWR_BASE || '') + 'filmmusic/list');
    if (r.status !== 200 || !/json/.test(r.headers.get('Content-Type') || '')) return false;
    takeFilmMusic(db, read, await r.json());
  } catch {
    both.clear();
  }
  const row = document.getElementById?.('optFilmMusic')?.parentElement;
  if (row) row.hidden = !filmMusicFound(); // the switch shows only to a player who has the mod
  return filmMusicFound();
}

export function takeFilmMusic(db, read, { events, tracks }) {
  both.clear();
  store = db.music;
  const have = new Set(tracks),
    film = new Map();
  read(parseXML(events), film, null);
  for (const [name, event] of film) {
    const files = event.props.get('files');
    if (!files?.length) continue;
    event.props.set(
      'files',
      files.map(f => markTracks(f, have))
    );
    both.set(name, [db.music.get(name) || null, event]);
  }
  use(filmMusicOn());
}

/** The bytes of a track of the mod's (null when it can't be read), or undefined for a track of the game's. */
export function filmTrack(file) {
  if (!file.startsWith(MARK)) return undefined;
  return fetch((globalThis.SWR_BASE || '') + 'filmmusic/' + encodeURIComponent(file.slice(MARK.length))).then(
    r => (r.status === 200 ? r.arrayBuffer() : null),
    () => null
  );
}
/** The same, as an address for an audio element. */
export const filmTrackUrl = file =>
  filmTrack(file)?.then(b => (b?.byteLength ? URL.createObjectURL(new Blob([b], { type: 'audio/mpeg' })) : null));

/** The switch in the options: what plays now changes over at once. */
export function setFilmMusic(on, audio, game) {
  try {
    localStorage.setItem(STORE, on ? '1' : '0');
  } catch {}
  if (!filmMusicFound()) return;
  use(on);
  const playing = audio?.musicEvent,
    mode = audio?.musicMode;
  if (playing) {
    const event = store.get(String(playing).toUpperCase());
    audio.musicEvent = null;
    if (event) audio.playMusicEvent(event, mode);
  }
  // a battle keeps its two playlists from its start
  const m = game?.music;
  if (!m?.ambient || !m.battle) return;
  const same = (a, b) => a.length === b.length && a.every((f, i) => f === b[i]);
  for (const [own, film] of both.values()) {
    if (!own) continue;
    const from = (on ? own : film).list('Files'),
      to = (on ? film : own).list('Files');
    for (const list of ['ambient', 'battle']) if (same(m[list], from)) m[list] = to;
  }
  game.resumeModeMusic?.();
}
