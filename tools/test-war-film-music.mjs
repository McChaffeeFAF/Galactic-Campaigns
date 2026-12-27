// Galactic War fork (GPL-3.0-or-later): the player's own music mod (DESIGN.md decision 301): war/musicmod.mjs finds and serves it,
// war/filmmusic.js lets it take over. On a made-up mod of our own, so no game data and no mod is needed.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { MUSIC_MOD, findMusicMod, serveMusicMod } from '../war/musicmod.mjs';

const top = fs.mkdtempSync(path.join(os.tmpdir(), 'gw-music-'));
try {
  // a Steam library: the game, another mod, and the music mod with its folders in another case
  const content = path.join(top, 'steamapps', 'workshop', 'content', '32470'),
    mod = path.join(content, MUSIC_MOD),
    game = path.join(top, 'steamapps', 'common', 'Game'),
    other = path.join(content, '123');
  for (const d of [game, other, path.join(mod, 'DATA', 'Audio', 'Music'), path.join(mod, 'DATA', 'Xml')])
    fs.mkdirSync(d, { recursive: true });
  const put = (...p) => fs.writeFileSync(path.join(mod, 'DATA', ...p.slice(0, -1)), p.at(-1));
  put('Audio', 'Music', 'Film_1.mp3', 'one');
  put('Audio', 'Music', 'Film_2.mp3', 'two');
  put('Audio', 'Music', 'notes.txt', 'no track');
  put('Xml', 'Factions.xml', '<Factions/>');
  const events = `<MusicEvents>
    <MusicEvent Name="Map_Event"><Files>Film_1.mp3, Stock.mp3</Files><Volume_Percent>80</Volume_Percent><Loop>Yes</Loop></MusicEvent>
    <MusicEvent Name="New_Event"><Files>film_2.MP3</Files></MusicEvent>
    <MusicEvent Name="Empty_Event"></MusicEvent>
  </MusicEvents>`;
  assert.equal(findMusicMod({ game }), null, 'a folder without its list is not the mod');
  put('Xml', 'MusicEvents.xml', events);

  // found beside a mod or from the game's library; a folder can be named, and "off" is off
  assert.equal(findMusicMod({ mods: [other] })?.root, mod);
  const found = findMusicMod({ game });
  assert.equal(found?.root, mod);
  assert.deepEqual([...found.tracks.keys()], ['FILM_1.MP3', 'FILM_2.MP3']);
  assert.equal(findMusicMod({ set: mod })?.tracks.size, 2);
  assert.equal(findMusicMod({ game, set: 'off' }), null);
  assert.equal(findMusicMod({ game: path.join(top, 'none') }), null, 'no mod: nothing, and no error');
  assert.equal(findMusicMod({}), null);

  // served: its list and its tracks, and nothing else of the disk
  let serving = found;
  const server = http.createServer((q, s) => serveMusicMod(serving, decodeURIComponent(q.url), s) || s.writeHead(404).end());
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const at = `http://127.0.0.1:${server.address().port}/`,
    get = p => fetch(at + p);
  try {
    const list = await (await get('filmmusic/list')).json();
    assert.equal(list.events, events);
    assert.equal(await (await get('filmmusic/Film_2.mp3')).text(), 'two');
    for (const bad of ['notes.txt', '..%2F..%2FXml%2FFactions.xml', '..%5C..%5CXml%5CFactions.xml', 'Stock.mp3', ''])
      assert.equal((await get('filmmusic/' + bad)).status, 204, bad);
    assert.equal((await get('other')).status, 404, 'other requests go on to the rest of the server');

    // the page: the mod's moments take over, the rest stay, and the switch puts everything back
    const kept = new Map();
    globalThis.localStorage = { getItem: k => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) };
    globalThis.SWR_BASE = at;
    const { ObjType } = await import('../public/js/gamedata.js');
    const F = await import('../public/js/game/war/filmmusic.js');
    const read = (root, into) => {
      for (const t of root.children)
        for (const n of t.children) {
          const o = new ObjType(n.tag, n.attrs.Name);
          for (const c of n.children) o.props.set(c.tag.toLowerCase(), [c.text.trim()]);
          into.set(n.attrs.Name.toUpperCase(), o);
        }
    };
    const own = (name, files) => {
      const o = new ObjType('MusicEvent', name);
      o.props.set('files', [files]);
      return o;
    };
    const db = { music: new Map([['MAP_EVENT', own('Map_Event', 'Own_1.mp3')], ['LOADING_EVENT', own('Loading_Event', 'Own_2.mp3')]]) }; // prettier-ignore
    const files = n => db.music.get(n)?.list('Files');
    assert.equal(await F.loadFilmMusic(db, read), false, 'nothing is asked for where there is no page');
    globalThis.document = { getElementById: () => null };
    assert.equal(await F.loadFilmMusic(db, read), true);
    assert.deepEqual(files('MAP_EVENT'), ['filmmusic:Film_1.mp3', 'Stock.mp3'], 'the mod takes over, and still uses the game’s own track');
    assert.equal(db.music.get('MAP_EVENT').num('Volume_Percent', 0), 80);
    assert.deepEqual(files('LOADING_EVENT'), ['Own_2.mp3'], 'a moment it has nothing for keeps its own');
    assert(!db.music.has('EMPTY_EVENT'));
    assert.equal(Buffer.from(await F.filmTrack('filmmusic:Film_1.mp3')).toString(), 'one');
    assert.equal(F.filmTrack('Own_2.mp3'), undefined, 'the game’s tracks are read as ever');
    assert.equal(await F.filmTrack('filmmusic:gone.mp3'), null);

    // the switch, in the galaxy and in a battle
    const played = [];
    const audio = { musicEvent: 'Map_Event', musicMode: 1, playMusicEvent: (e, m) => played.push([e.list('Files')[0], m]) };
    let resumed = 0;
    const battle = { music: { ambient: files('MAP_EVENT'), battle: ['x'] }, resumeModeMusic: () => resumed++ };
    F.setFilmMusic(false, audio, battle);
    assert.deepEqual(files('MAP_EVENT'), ['Own_1.mp3']);
    assert(!db.music.has('NEW_EVENT'));
    assert.deepEqual(played, [['Own_1.mp3', 1]]);
    assert.deepEqual(battle.music, { ambient: ['Own_1.mp3'], battle: ['x'] });
    assert.equal(resumed, 1);
    await F.loadFilmMusic(db, read);
    assert.deepEqual(files('MAP_EVENT'), ['Own_1.mp3'], 'off stays off the next time');
    F.setFilmMusic(true, null, null);
    assert.equal(files('MAP_EVENT')[0], 'filmmusic:Film_1.mp3');

    // a player without the mod
    serving = null;
    const plain = { music: new Map([['MAP_EVENT', own('Map_Event', 'Own_1.mp3')]]) };
    assert.equal(await F.loadFilmMusic(plain, read), false);
    assert.equal(F.filmMusicFound(), false);
    assert.deepEqual(plain.music.get('MAP_EVENT').list('Files'), ['Own_1.mp3']);
  } finally {
    server.closeAllConnections();
    server.close();
  }
} finally {
  fs.rmSync(top, { recursive: true, force: true });
}
console.log('film music: ok');
