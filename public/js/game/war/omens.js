// Galactic War fork (GPL-3.0-or-later): what players are told when Centerpoint Station is damaged and when the shroud wakes
// (DESIGN.md §6 decision 267): each side's own leader appears with a line in keeping with who they are, and the mission log
// has an entry for each. Nobody says what it is at first: the second entry is replaced, step by step, by ones that say more
// (decision 268), the last with its name and how to end it. The name is never written out in a file the page loads.
//
// The entries are the engine's own story goals (storyplots.js openDialog), so they are saved, sent to each player and listed
// like any other. Their scripts and texts are ours, and made when this file loads: a saved entry finds them again.
import { leaderSays } from './eras.js';
import { warLine } from './warcards.js';
import { registerStoryScript } from '../galacticstorydialog.js';

const key = x => String(x || '').toUpperCase();

/** What each side's leader says as it wakes, and the portrait that says it (Movies.xml). */
export const OMENS = {
  EMPIRE: {
    movie: 'EMPEROR_LOOP',
    who: 'Emperor Palpatine',
    says: 'I sense a great disturbance in the Force. Something very old has opened its eyes.',
    ends: 'It is done. The old thing in the Maw is silent, and there is one power left in this galaxy. Mine.',
    seen: 'I have foreseen them. Invaders from beyond the rim, whom the Force cannot touch. This is why the Empire exists.',
    rid: 'The invaders are ash. Let the galaxy remember who held the line, and who did not.'
  },
  REBELALLIANCE: {
    movie: 'MON_MOTHMA_LOOP',
    who: 'Mon Mothma',
    says: 'Every scout we had near the Maw fell silent in the same moment. I fear we are no longer each other’s greatest danger.',
    ends: 'It is over. The crews she took are waking, and asking where they are. Bring them home.',
    seen: 'Our outposts at the edge are gone, and the last thing they sent us was screaming. Whatever our quarrels, this is everyone’s war now.',
    rid: 'They are gone. We have lost more than we can count. Let us not lose what we learned by standing together.'
  },
  CRIMINALUNDERWORLD: {
    movie: 'TYBER_LOOP',
    who: 'Tyber Zann',
    says: 'My smugglers won’t fly near the Maw. Not for any price. When greed goes quiet, I start to worry.',
    ends: 'So the monster is dead, and the lanes are open. Good. Terror was bad for business.',
    seen: 'I’ve dealt with every kind of killer there is. These don’t want credits. They don’t want anything we have. That makes them the worst kind.',
    rid: 'Can’t be bought, can’t be scared. But they could be killed. That’ll do.'
  }
};
const said = o => `${o.who}: “${o.says}”`;
/** For a side without a leader in the command bar. */
const RUMOUR = 'Ships near the Maw have stopped answering.';

// (put together here, so that no search of the page's files finds it before it is met)
const NAME = String.fromCharCode(65, 98, 101, 108, 111, 116, 104);

const MISSIONS = {
  station: {
    title: 'Centerpoint Station is damaged',
    lines: [
      'The fighting over Corellia has damaged Centerpoint Station. It has gone dark, and its powers with it.',
      'It can be repaired: whoever holds Corellia pays for the work, a part at a time. If Corellia changes hands before it is done, the work starts again.'
    ]
  },
  vong: {
    title: 'Invaders from beyond the galaxy',
    lines: [
      'Living ships have come out of the dark past the edge of the galaxy. They answer no hail and take no prisoners. They call themselves the Yuuzhan Vong.',
      'They grow their ships at the worlds they take, so every world lost to them makes them stronger, and every one taken back makes them weaker.',
      'Take back every world they hold and destroy every ship. Until then the other sides think twice before attacking one another.'
    ]
  },
  maw: {
    title: 'Something is happening at the Maw',
    lines: [
      'Ships near the Maw, in the Kessel system, have stopped answering, and none of those sent to look have come back.',
      'It began when Centerpoint Station went dark.'
    ]
  },
  maw_1: {
    title: 'The dark at the Maw is spreading',
    lines: [
      'Whatever is at the Maw is not staying there. It feels its way along the lanes, toward worlds that are still lit.',
      'Some of the missing ships have been seen again. They fly in good order, and nobody aboard answers.'
    ]
  },
  maw_2: {
    title: 'Something lives in the Maw',
    lines: [
      'It is one being, and older than any record of the Republic. The Maw was its prison, and Centerpoint Station helped to hold the door.',
      'It takes worlds, and it takes the crews that guard them: their ships are its own now, and defend it. It grows for as long as it is left alone.',
      'It can be held off. It comes no nearer to a world, and grows no stronger, while a hero strong in the Force is there, or a Dark Reaper is there or one jump away.'
    ]
  },
  maw_3: {
    title: `Defeat ${NAME}`,
    lines: [
      `The oldest Jedi texts have a name for it: ${NAME}, the Bringer of Chaos.`,
      'Free every world she holds. Win its orbit, then keep a hero strong in the Force there until her influence is lifted, about two minutes. Nobody can take it before.',
      'While she holds any world, no ship finds the way into the Maw, in the Kessel system. Once the last is free it lies open for a time.',
      'Go there then, with a hero strong in the Force. Without one, a victory there only drives her back, and she begins again.',
      'Every side has reason to fear her. While she lives, they think twice before attacking one another.'
    ]
  }
};
/** How many steps the Maw's mission has. */
export const MAW_STEPS = 4;
/** The side a page's player is on: on the galaxy map, and in a battle. */
export const sideOf = game => game.human?.factionName ?? game.localFaction ?? game.me;
/** One tag for all steps of a mission, so that each takes the last one's place. */
const tagOf = what => `WAR_${what.split('_')[0]}`.toUpperCase();
const idOf = what => `WAR_${what}`.toUpperCase();
const nameOf = (what, side) => `${idOf(what)}_${OMENS[key(side)] ? key(side) : 'ANY'}`;

/** Each script's title and lines, by its name. */
const SAYS = new Map();
for (const [what, { title, lines }] of Object.entries(MISSIONS)) {
  const tag = idOf(what);
  warLine(`TEXT_${tag}_TITLE`, title);
  lines.forEach((text, i) => warLine(`TEXT_${tag}_${i}`, text));
  for (const side of [...Object.keys(OMENS), 'ANY']) {
    const o = OMENS[side],
      speaks = what === 'maw' && o;
    if (speaks) warLine(`TEXT_${tag}_${side}`, said(o));
    // (the first TEXT is what the list of missions shows)
    const script = ['[CHAPTER 0]', `TITLE TEXT_${tag}_TITLE`, 'TEXTCOLOR 255 214 90 255', `TEXT TEXT_${tag}_TITLE`, 'NEWLINE 1'];
    if (o) script.push(`MOVIE ${o.movie}`);
    script.push('TEXTCOLOR 255 255 255 255');
    if (speaks) script.push(`TEXT TEXT_${tag}_${side}`, 'NEWLINE 1');
    lines.forEach((_, i) => script.push(`TEXT TEXT_${tag}_${i}`, 'NEWLINE 1'));
    SAYS.set(nameOf(what, side), { title, lines: speaks ? [said(o), ...lines] : lines });
    registerStoryScript(nameOf(what, side), script.join('\n') + '\n');
  }
}

/**
 * Puts a mission in the log, in place of its last step. In a networked war every side a player can join has its own, whether
 * or not somebody is there yet; else only the commander's.
 */
export function logMission(game, what) {
  const story = game.story,
    me = sideOf(game);
  if (!story?.storyGoals) return;
  const net = !!game.setup?.net,
    seated = (game.setup?.players || []).map(p => key(p?.faction)).filter(Boolean),
    sides = net ? [...new Set([...Object.keys(OMENS), ...seated])] : [me];
  dropMission(game, what);
  for (const side of sides) {
    const request = {
      id: Number.isInteger(story.storyGoalId) ? ++story.storyGoalId : idOf(what) + '_' + key(side), // (a battle page counts none)
      name: nameOf(what, side),
      chapter: 0,
      tag: tagOf(what),
      entries: [],
      popup: false,
      eventName: tagOf(what),
      completed: false,
      read: false,
      removeAfterRead: false
    };
    if (net) request.audience = side;
    story.storyGoals.unshift(request);
    if (key(side) === key(me)) game.notifyStoryGoal?.(request);
  }
}
const TAGS = new Set(Object.keys(MISSIONS).map(tagOf));
/** The war's missions this player still has, newest first. */
export const warMissions = game =>
  (game.story?.storyGoals || []).filter(x => TAGS.has(x.tag) && !x.completed && (!x.audience || key(x.audience) === key(sideOf(game))));
/** What a mission says: { title, lines }, or nothing. */
export const missionText = goal => SAYS.get(goal?.name);
/** A battle's set-up takes them along (battlenews.js); the battle page keeps them in its own log. */
export function missionSetup(game, setup) {
  const goals = setup?.mode === 'space' && game.commander ? warMissions(game) : [];
  if (goals.length) setup.warMissions = goals.map(x => ({ ...x }));
  return setup;
}
export function keepMissions(game, goals) {
  if (game.story?.storyGoals)
    for (const goal of goals || []) if (!game.story.storyGoals.some(x => x.tag === goal.tag)) game.story.storyGoals.push({ ...goal });
}

/** What is said as it takes worlds and loses them, and when it is beaten (shroudwar.js): { text, flash, movie }. */
export function shroudText(game, what, at, by) {
  const o = OMENS[key(sideOf(game))];
  switch (what) {
    case 'fell':
      return { text: `${at} has gone dark. The ships there no longer answer to anyone.`, flash: 'warn' };
    case 'musters':
      return { text: `Lost ships are gathering beside ${at}. They mean to take it.`, flash: 'warn' };
    case 'strikes':
      return { text: `The lost ships are moving on ${at}.`, flash: 'warn' };
    case 'stormed':
      return { text: `${at} has fallen to the lost ships. The dark has no hold there: any fleet can win it back.`, flash: 'warn' };
    case 'freed':
      return { text: `${at} is free of it (${by}).`, flash: 'note' };
    case 'lifting':
      return { text: `A hero strong in the Force (${by}) is lifting the dark from ${at}.`, flash: 'note' };
    case 'lifted':
      return { text: `The dark has lifted from ${at} (${by}). The world can be taken.`, flash: 'note' };
    case 'open':
      return { text: `It holds no world but its own. The way into ${at} lies open.`, flash: 'warn' };
    case 'closed':
      return { text: `The dark has closed over ${at} again. No ship finds the way in.`, flash: 'warn' };
    case 'back':
      return {
        text: `The thing in the dark has been driven from ${at} (${by}), but no hero strong in the Force was there to end it. The worlds it held are free. It will be back.`,
        flash: 'note'
      };
    case 'beaten':
      return { text: o ? `${o.who}: “${o.ends}”` : `${NAME} is gone, and the worlds she held are free.`, flash: 'note', movie: o?.movie };
  }
  return null;
}

/** The Yuuzhan Vong (vong.js): { text, flash, movie }. `where` is their entry worlds' names. */
export function vongText(game, what, where = []) {
  const o = OMENS[key(sideOf(game))],
    list = where.length > 1 ? `${where.slice(0, -1).join(', ')} and ${where.at(-1)}` : where[0];
  switch (what) {
    case 'seen':
      return {
        text: o ? `${o.who}: “${o.seen}”` : 'Something is coming from beyond the edge of the galaxy.',
        movie: o?.movie,
        flash: 'warn'
      };
    case 'came':
      return { text: `The Yuuzhan Vong have arrived at ${list}.`, flash: 'warn' };
    case 'beaten':
      return { text: o ? `${o.who}: “${o.rid}”` : 'The Yuuzhan Vong are beaten.', movie: o?.movie };
  }
  return null;
}

/** The mission is done with: it moves to the log's completed ones. */
export function endMission(game, what) {
  for (const goal of game.story?.storyGoals || []) if (goal.tag === tagOf(what)) goal.completed = true;
  game.storyDialog?.refreshSummary?.();
}
function dropMission(game, what) {
  const goals = game.story.storyGoals;
  for (let i = goals.length - 1; i >= 0; i--) if (goals[i].tag === tagOf(what)) goals.splice(i, 1);
}

/** As it wakes (step 0) the commander's own leader speaks of it; the log has that, and each later step. */
export function speakOmen(game, step = 0, wait) {
  if (step) return logMission(game, 'maw_' + step);
  const o = OMENS[key(sideOf(game))];
  leaderSays(game, { id: 'WAR_OMEN', text: o ? said(o) : RUMOUR, movie: o?.movie, seconds: 14, wait });
  logMission(game, 'maw');
}
