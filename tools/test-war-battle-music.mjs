// Galactic War fork (GPL-3.0-or-later): the music of the great battles (war/battlemusic.js; decision 302), with Remake's own data.
// Skipped without the game or Remake.
//
//   node tools/test-war-battle-music.mjs
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const mod = process.env.SWR_REMAKE || 'C:/Program Files (x86)/Steam/steamapps/workshop/content/32470/3372762649';
const { bootWar, gamePath } = await import('../war/headless.mjs');
let installed = existsSync(mod);
try {
  gamePath();
} catch {
  installed = false;
}
if (!installed) {
  console.log('skipped: no game install or no Remake at', mod);
  process.exit(0);
}
await bootWar({ mod });
const { db } = await import('../public/js/gamedata.js');
const { bringsGreatMusic, greatTracks, isGreatBattle, renewGreatMusic, watchGreatMusic } = await import(
  '../public/js/game/war/battlemusic.js'
);
const { SHROUD } = await import('../public/js/game/war/shroud.js');
const t = n => db.type(n) || assert.fail(n);

for (const n of ['Death_Star', 'Death_Star_II', 'Eclipse_Star_Dreadnought', 'Galaxy_Gun_E', 'War_Mass_Shadow_Generator', 'War_Dark_Reaper',
  'War_Viscount_Hunter', 'War_Palpatine_Eclipse_II', 'War_Tyber_Zann_Eclipse', 'Ravager']) // prettier-ignore
  assert(bringsGreatMusic(t(n)), n);
for (const n of ['Executor_Star_Dreadnought', 'Black_Squadron']) assert(!bringsGreatMusic(t(n)), n + ' is no superweapon');

// every side has a piece, and the Empire its own
const file = n => db.music.get(n).list('Files').join();
for (const f of ['Empire', 'RebelAlliance', 'CriminalUnderworld', 'CSA', 'Sith', 'CIS']) assert(greatTracks(db.faction(f)).length, f);
assert.equal(greatTracks(db.faction('Empire')).join(), file('SPACE_MAP_EMPIRE_BATTLE_DEATH_STAR_MUSIC_EVENT'));
assert.equal(greatTracks(db.faction('RebelAlliance')).join(), file('SPACE_MAP_REBEL_BATTLE_DEATH_STAR_MUSIC_EVENT'));

// the war's Rebels and Underworld have the music and the announcer of the Rebels and the Underworld (warvoices.js), and with a music
// mod the Underworld's own Death Star piece, which the sides that share its battle music hear as well
for (const [f, from] of [['RebelAlliance', 'Rebel'], ['CriminalUnderworld', 'Underworld']]) // prettier-ignore
  for (const k of [
    'Music_Event_List_Battle',
    'Music_Event_List_Ambient',
    'Music_Event_Tactical_Win',
    'Music_Event_Tactical_Lose',
    'SFXEvent_HUD_Won_Space_Battle'
  ]) {
    assert(db.faction(f).str(k), `${f} ${k}`);
    assert.equal(db.faction(f).str(k), db.faction(from).str(k), `${f} ${k}`);
  }
assert(!db.faction('RebelAlliance').has('Space_Skirmish_Unit_Buy_Credits'), 'nothing but what is heard and seen');
db.music.set('SPACE_MAP_UNDERWORLD_BATTLE_DEATH_STAR_MUSIC_EVENT', { list: () => ['theirs'] });
for (const f of ['CriminalUnderworld', 'CIS']) assert.deepEqual(greatTracks(db.faction(f)), ['theirs'], f);
assert.equal(greatTracks(db.faction('Sith')).join(), file('SPACE_MAP_EMPIRE_BATTLE_DEATH_STAR_MUSIC_EVENT'));

// where it is fought: its home only while it is felt there, and Corellia only while the station works
const at = (planetType, more) => ({ warBattle: true, campaign: { planetType }, ...more }),
  none = { units: [], time: 0 };
assert(isGreatBattle(at(SHROUD.site, { warShroud: 0.7 }), none));
assert(!isGreatBattle(at(SHROUD.site), none), 'before it wakes the battle there is like any other');
assert(!isGreatBattle(at('Kuat_GC', { warShroud: 0.7 }), none), 'nor at another world it holds');
assert(isGreatBattle(at('Corellia_GC', { warStation: 'active' }), none));
assert(!isGreatBattle(at('Corellia_GC', { warStation: 'dormant' }), none));
const star = { type: t('Death_Star'), dead: false, player: { id: 1 } };
assert(!isGreatBattle(at('Kuat_GC'), { units: [{ ...star, player: { id: -1 } }] }), 'scenery is nobody’s superweapon');
assert(!isGreatBattle({ campaign: {} }, { units: [star] }), 'only in the war');

// one called in later brings it; it starts once, and stays when the superweapon is gone
const lists = [];
const game = {
  setup: at('Kuat_GC'),
  world: { units: [], time: 0 },
  human: { faction: db.faction('RebelAlliance') },
  music: { ambient: ['a'], battle: ['b'], mode: 'ambient' },
  setMusic(mode) {
    this.music.mode = mode;
    lists.push(this.music[mode].join());
  },
  resumeModeMusic() {
    this.setMusic(this.music.mode);
  }
};
assert(!watchGreatMusic(game));
game.world.units.push(star);
assert(!watchGreatMusic(game), 'it looks once a second');
game.world.time = 1;
assert(watchGreatMusic(game));
star.dead = true;
game.world.time = 60;
assert(watchGreatMusic(game));
assert.deepEqual(lists, [file('SPACE_MAP_REBEL_BATTLE_DEATH_STAR_MUSIC_EVENT')]);

// the film music switched on or off in the middle of it
renewGreatMusic(game);
assert.equal(lists.length, 1, 'nothing changed: it plays on');
db.music.set('SPACE_MAP_REBEL_BATTLE_DEATH_STAR_MUSIC_EVENT', { list: () => ['filmmusic:Other.mp3'] });
renewGreatMusic(game);
assert.equal(lists[1], 'filmmusic:Other.mp3');
renewGreatMusic(null);
console.log('battle music: ok');
process.exit(0);
