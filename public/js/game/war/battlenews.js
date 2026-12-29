// Galactic War fork (GPL-3.0-or-later): news of the war on the battle page (DESIGN.md §6 decision 269).
//
// In multiplayer the war goes on while somebody fights, so whatever the map tells a player has to reach them in a battle too: in
// the strategy view and in the cockpit. The engine's battle page has the subtitle line and the command bar's hologram; this
//   - puts the hologram on the screen itself in Space Battlefront, where the command bar is hidden,
//   - brings the war's missions along (the set-up's `warMissions`) and shows them in a panel on a key (WAR_MISSIONS). The
//     engine's own mission window pauses the game and needs the mouse; the panel does neither, so it works for a pilot and
//     for one of many players,
//   - gives the battle's game the map's own calls for news: `warOmen`, `warEraBegan`, `warMission`, `warMissionDone`, and
//     `warShroud` and `warVong` with the worlds by name, as a battle page has no galaxy to look them up in. Whoever carries
//     the war to this page (PLAN.md §1 slice 6) makes the same call on `window.game`, whichever page is up. In a war on one
//     computer the galaxy still stops for a battle, so nothing makes them yet.
import { GalacticMovies } from '../galacticmovies.js';
import { keyNames, keysOf, pressed } from '../keybinds.js';
import { isWarBattle } from './battlemap.js';
import { announceEra, leaderSays } from './eras.js';
import {
  crusadeText,
  endMission,
  keepMissions,
  logMission,
  missionText,
  shroudText,
  sideOf,
  speakOmen,
  vongText,
  warMissions
} from './omens.js';
import { clearOfHeroes } from './topleft.js';
import { warStyle } from './warstyle.js';

const available = game =>
  typeof document !== 'undefined' && !!game?.human && !game.observer && !game.setup?.attract && isWarBattle(game.setup || {});

// the heroes and commanders of both sides stay in sight while the player flies: Battlefront hides the whole command bar then
const HEROES = 'body.space-shooter-on:not(.hud-hidden):not(.ss-scene) #hud#hud#hud > .heroframe:not(:empty) { display: block !important; }';

export function installBattleNews(game) {
  if (isWarBattle(game.setup)) warStyle('gw-heroes-css', HEROES);
  if (!available(game)) return;
  keepMissions(game, game.setup.warMissions);
  const at = game.ui?.bar?.movieAt;
  if (game.spaceShooter && at) {
    game.movies?.dispose();
    game.movies = new GalacticMovies(game, null, { anchor: [at.x, at.y] });
    game.movies.canvas.style.zIndex = '41';
  }
  const key = () => keyNames(keysOf('WAR_MISSIONS'));
  // (the engine's notice goes to the command bar's adviser, which a pilot doesn't see)
  game.notifyStoryGoal = goal => {
    const { title } = missionText(goal) || {};
    if (title)
      game.showScreenText?.({
        id: 'WAR_MISSION',
        textId: '',
        text: `New mission: ${title}${key() ? ` (${key()})` : ''}`,
        duration: 10,
        variable: '',
        remove: false,
        teletype: true,
        color: ''
      });
    if (panel) draw();
  };
  game.warOmen = step => speakOmen(game, step);
  game.warEraBegan = level => announceEra(game, sideOf(game), level);
  game.warMission = what => logMission(game, what);
  game.warMissionDone = what => {
    endMission(game, what);
    if (panel) draw();
  };
  const tell = (id, said) => said && leaderSays(game, { id, text: said.text, movie: said.movie, seconds: 12 });
  game.warShroud = (what, at, by) => {
    if (what === 'beaten') game.warMissionDone('maw');
    tell('WAR_SHROUD', shroudText(game, what, at, by));
  };
  game.warVong = (what, worlds = []) => {
    if (what === 'came') game.warMission('vong');
    if (what === 'beaten') game.warMissionDone('vong');
    tell('WAR_VONG', vongText(game, what, worlds));
  };
  game.warCrusade = (what, at) => {
    if (what === 'came') game.warMission('crusade');
    else if (what !== 'called') game.warMissionDone('crusade');
    tell('WAR_CRUSADE', crusadeText(game, what, at));
  };

  let panel = null;
  const draw = () => {
    panel.replaceChildren();
    const add = (cls, text, css = '') => {
      const d = document.createElement('div');
      d.className = cls;
      d.textContent = text;
      d.style.cssText = css;
      panel.append(d);
    };
    add('gw-h', 'Missions');
    const goals = warMissions(game);
    if (!goals.length) add('gw-dim', 'No missions for now.', 'margin-top:6px');
    for (const goal of goals) {
      const { title, lines } = missionText(goal);
      add('gw-cap gw-part', title);
      for (const line of lines) add('', line, 'margin-top:6px');
    }
    add('gw-dim gw-small', `${key()} closes this`, 'margin-top:12px');
  };
  const show = on => {
    panel?.remove();
    panel = null;
    if (!on) return;
    warStyle();
    panel = document.createElement('div');
    panel.className = 'gw-ui gw-frame';
    panel.setAttribute('role', 'status');
    panel.style.cssText =
      'position:fixed;top:64px;right:16px;width:min(380px,calc(100vw - 32px));max-height:calc(100vh - 140px);overflow:hidden;z-index:42;pointer-events:none';
    document.body.append(panel);
    draw();
  };
  const onKey = e => {
    if (e.repeat || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || '') || !pressed(e, 'WAR_MISSIONS')) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    show(!panel);
  };
  addEventListener('keydown', onKey, true);
  // it all goes with the battle
  const timer = setInterval(() => {
    // below the line of hints across the top of the Overlord view
    clearOfHeroes(game.screenText, game.spaceShooter ? 44 : 0); // (or the heroes)
    if (!game.over && !game.modeSuspended) return;
    clearInterval(timer);
    removeEventListener('keydown', onKey, true);
    show(false);
    game.movies?.dispose();
  }, 500);
}
