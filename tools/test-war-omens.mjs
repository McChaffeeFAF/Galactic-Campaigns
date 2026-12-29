// Galactic War fork (GPL-3.0-or-later): what players are told as Centerpoint Station is damaged and the shroud wakes
// (war/omens.js, DESIGN.md decision 267). No game files needed.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  MAW_STEPS,
  OMENS,
  endMission,
  keepMissions,
  logMission,
  missionSetup,
  missionText,
  speakOmen,
  warMissions
} from '../public/js/game/war/omens.js';
import { warTexts } from '../public/js/game/war/warcards.js';
import { SHROUD, shroudCaution, shroudRests, shroudStep, takeWorld } from '../public/js/game/war/shroud.js';

const texts = new Map();
warTexts({ text: texts });

function make(me, net = null) {
  const shown = [],
    told = [],
    movies = { canvas: { dataset: {} }, play: m => (movies.canvas.dataset.movie = m), stop: () => (movies.canvas.dataset.movie = '') };
  return {
    me,
    movies,
    shown,
    told,
    setup: { net: !!net, players: net?.map(faction => ({ faction })) },
    story: { storyGoals: [], storyGoalId: 0 },
    showScreenText: r => shown.push(r),
    notifyStoryGoal: r => told.push(r)
  };
}

// each side hears its own leader, and has the mission; the portrait leaves again
for (const [side, movie, words] of [
  ['Empire', 'EMPEROR_LOOP', /I sense a great disturbance in the Force/],
  ['RebelAlliance', 'MON_MOTHMA_LOOP', /Maw/],
  ['CriminalUnderworld', 'TYBER_LOOP', /smugglers/]
]) {
  const game = make(side),
    waits = [];
  speakOmen(game, 0, f => waits.push(f));
  assert.match(game.shown[0].text, words);
  assert.equal(game.movies.canvas.dataset.movie, movie);
  waits[0]();
  assert.equal(game.movies.canvas.dataset.movie, '');
  assert.equal(game.story.storyGoals.length, 1);
  assert.equal(game.told.length, 1);
  assert.equal(game.told[0].popup, false, 'nothing holds the galaxy');
  assert.equal(game.told[0].name, 'WAR_MAW_' + side.toUpperCase());
}
{
  const game = make('Hapan');
  speakOmen(game, 0, () => assert.fail('no portrait'));
  assert.match(game.shown[0].text, /Maw/);
  assert.equal(game.told[0].name, 'WAR_MAW_ANY');
}

// the station's mission: again after a second break, done once repaired
{
  const game = make('Empire');
  logMission(game, 'station');
  logMission(game, 'station');
  assert.equal(game.story.storyGoals.length, 1, 'one at a time');
  endMission(game, 'station');
  assert.equal(game.story.storyGoals[0].completed, true);
  logMission(game, 'station');
  assert.deepEqual(
    game.story.storyGoals.map(x => x.completed),
    [false]
  );
}
// in a networked war each side gets its own, once
{
  const game = make('Empire', ['Empire', 'RebelAlliance', 'Empire']);
  logMission(game, 'maw');
  // (the Underworld's too, for whoever joins later)
  assert.deepEqual(game.story.storyGoals.map(x => x.audience).sort(), ['CIS', 'CRIMINALUNDERWORLD', 'EMPIRE', 'REBELALLIANCE']);
  assert.equal(game.told.length, 1);
}
// the Maw's mission says more in steps, each in the last one's place; only the last has a name, and how to end it
{
  const game = make('Empire'),
    heads = [];
  assert.equal(SHROUD.tells.length, MAW_STEPS);
  for (let i = 0; i < MAW_STEPS; i++) {
    speakOmen(game, i, () => {});
    assert.equal(game.story.storyGoals.length, 1);
    assert.equal(game.story.storyGoals[0].read, false, 'each step is news');
    const id = 'TEXT_' + game.story.storyGoals[0].name.replace(/_EMPIRE$/, '');
    heads.push(texts.get(id + '_TITLE'));
    const all = [0, 1].map(n => texts.get(`${id}_${n}`)).join(' ');
    assert.ok(heads[i] && !/undefined/.test(all), id);
    assert.equal(/Bringer of Chaos/.test(all), i === MAW_STEPS - 1);
  }
  assert.equal(new Set(heads).size, MAW_STEPS);
  assert.match(heads.at(-1), /^Defeat /);
  assert.equal(game.shown.length, 1, 'the leader speaks once');
}
// into a battle and in it: the page there has the missions, and hears the same calls
{
  const map = { ...make('Empire'), commander: {} };
  speakOmen(map, 0, () => {});
  logMission(map, 'station');
  const setup = JSON.parse(JSON.stringify(missionSetup(map, { mode: 'space' })));
  assert.equal(missionSetup(map, { mode: 'land' }).warMissions, undefined);
  const battle = { ...make(0), human: { factionName: 'EMPIRE' }, story: { storyGoals: [] } };
  keepMissions(battle, setup.warMissions);
  keepMissions(battle, setup.warMissions);
  assert.deepEqual(
    warMissions(battle).map(x => missionText(x).title),
    ['Centerpoint Station is damaged', 'Something is happening at the Maw']
  );
  assert.match(missionText(warMissions(battle)[1]).lines[0], /disturbance in the Force/);
  speakOmen(battle, 1);
  assert.deepEqual(
    warMissions(battle).map(x => missionText(x).title),
    ['The dark at the Maw is spreading', 'Centerpoint Station is damaged']
  );
  assert.equal(new Set(warMissions(battle).map(x => x.id)).size, 2);
  endMission(battle, 'station');
  assert.equal(warMissions(battle).length, 1);
  speakOmen(battle, 0, () => {});
  assert.equal(battle.movies.canvas.dataset.movie, 'EMPEROR_LOOP', 'and the leader appears');
}
// every line has its text
const source = readFileSync(new URL('../public/js/game/war/omens.js', import.meta.url), 'utf8');
assert.ok(source.includes('registerStoryScript'));
for (const id of [
  'TEXT_WAR_STATION_TITLE',
  'TEXT_WAR_STATION_1',
  'TEXT_WAR_MAW_TITLE',
  'TEXT_WAR_MAW_1',
  ...Object.keys(OMENS).map(k => 'TEXT_WAR_MAW_' + k)
])
  assert.ok(texts.get(id), id);
assert.doesNotMatch(
  texts.get('TEXT_WAR_STATION_TITLE') + texts.get('TEXT_WAR_STATION_0') + texts.get('TEXT_WAR_STATION_1'),
  /maw/i,
  'the first tells nothing of the second'
);

// it wakes a while after the first damage, and once only
{
  const told = [];
  const ai = {
    time: 100,
    g: { planets: [{ name: SHROUD.site, index: 0 }], fleets: [] },
    centerpoint: { battles: 1, free: 100, dark: true },
    game: { warOmen: step => told.push(step) }
  };
  assert.equal(shroudCaution(ai, 1), 0);
  shroudStep(ai);
  assert.equal(ai.shroud, undefined, 'not at once');
  ai.time += SHROUD.wakes;
  shroudStep(ai);
  assert.ok(ai.shroud);
  assert.deepEqual(told, [0]);
  // the sides are more careful of one another, and not of it
  takeWorld(ai, 2);
  assert.deepEqual(
    [0, 1, 2].map(p => shroudCaution(ai, p)),
    [0, SHROUD.caution, 0]
  );
  const side = {};
  assert.equal(shroudRests(ai, side, 1), false);
  side.lastSent = ai.time - SHROUD.rest + 1;
  assert.deepEqual(
    [0, 1, 2].map(p => shroudRests(ai, side, p)),
    [false, true, false]
  );
  assert.equal(shroudRests({ ...ai, shroud: undefined }, side, 1), false, 'as ever without it');
  side.lastSent--;
  assert.equal(shroudRests(ai, side, 1), false);
  const since = ai.shroud.since;
  ai.centerpoint.dark = false;
  for (let i = 0; i < 5; i++) {
    ai.time += 1000;
    ai.centerpoint.dark = true;
    shroudStep(ai);
  }
  assert.deepEqual(told, [0, 1, 2, 3], 'each step once');
  assert.equal(ai.shroud.since, since);
}
console.log('ok: each leader speaks once as it wakes, and the log has both missions');
process.exit(0);
