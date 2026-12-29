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
    rid: 'The invaders are ash. Let the galaxy remember who held the line, and who did not.',
    clans: 'The Mandalorians march on the Consortium, over a sword. Let them. Two enemies will bleed, and neither is us.'
  },
  REBELALLIANCE: {
    movie: 'MON_MOTHMA_LOOP',
    who: 'Mon Mothma',
    says: 'Every scout we had near the Maw fell silent in the same moment. I fear we are no longer each other’s greatest danger.',
    ends: 'It is over. The crews she took are waking, and asking where they are. Bring them home.',
    seen: 'Our outposts at the edge are gone, and the last thing they sent us was screaming. Whatever our quarrels, this is everyone’s war now.',
    rid: 'They are gone. We have lost more than we can count. Let us not lose what we learned by standing together.',
    clans: 'The clans are gathering at Mandalore, and it is the Consortium they want. It may give our worlds time to breathe.'
  },
  CRIMINALUNDERWORLD: {
    movie: 'TYBER_LOOP',
    who: 'Tyber Zann',
    says: 'My smugglers won’t fly near the Maw. Not for any price. When greed goes quiet, I start to worry.',
    ends: 'So the monster is dead, and the lanes are open. Good. Terror was bad for business.',
    seen: 'I’ve dealt with every kind of killer there is. These don’t want credits. They don’t want anything we have. That makes them the worst kind.',
    rid: 'Can’t be bought, can’t be scared. But they could be killed. That’ll do.',
    clans: 'Maul and his sword. Every clan on Mandalore wants it back, and they’ll burn Hutt space to get it. Bring the fleets home.'
  },
  // (no film of him: his words alone, decision 469)
  CIS: {
    who: 'General Kalani',
    says: 'All scouts near the Maw have ceased transmission at the same second. Probability of coincidence: zero. I advise distance.',
    ends: 'The entity in the Maw is no longer functioning. Projected survival of this army has improved by eleven percent.',
    seen: 'Unknown vessels at the rim. They are grown, not built. Their stated objective includes the destruction of all machines. We are machines.',
    rid: 'The invaders have been removed. Droid losses were heavy. They were also replaceable. Continue the war.',
    clans: 'The clans of Mandalore are marching on the Consortium. We are not their objective. I see no reason to correct them.'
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
  crusade: {
    title: 'The Mandalorian Crusade',
    lines: [
      'Darth Maul carries the Darksaber for the Consortium, and claims to rule Mandalore by it. The clans have come together under Mand’alor Shysa to take it back.',
      'They come for the Consortium alone, and mean to take Hutt space, the worlds around Nal Hutta. They leave everyone else in peace who is not in their way.',
      'It ends when they hold five worlds of Hutt space, when Maul falls to them, when their fleets are broken, or when the Consortium is no longer far ahead of the rest. If they kill Maul, he and the Darksaber are gone for good.'
    ]
  },
  katana: {
    title: 'The lost Katana Fleet',
    lines: [
      'Before the Clone Wars, two hundred Dreadnaughts jumped into nowhere with their crews dying aboard. Some of them have been seen again.',
      'Everyone is told a new clue to their place every two minutes, and then the place itself. The last clue is in the list of countdowns on the galaxy map.'
    ]
  },
  katana_1: {
    title: 'Take the Katana Fleet',
    lines: [
      'The Katana Fleet is found. Its place has a ring round it on the galaxy map.',
      'Whoever has the only ships in that orbit for two minutes gets it. A battle, an enemy station there, or ships of another side stop the count, and it begins again.',
      'The Empire, the Rebels and the CSA crew the Dreadnaughts: first the commanders who are there, as far as their fleets have room. The Consortium and all others sell them as salvage.',
      'If nobody holds it within twenty minutes, it jumps away again.'
    ]
  },
  malevolence: {
    title: 'The Malevolence returns',
    lines: [
      'The CIS is close to beaten, and has brought back a ship everyone thought destroyed: the Malevolence. Its ion wave strips the shields of all it catches.',
      'It raids along the lanes for twenty minutes, past whoever holds the worlds between. Two minutes before it sets out, its next target gets a ring on the galaxy map with the time left. It strikes no capital and takes no world.',
      'The Empire and the Rebels hunt it: any of their commanders who fights it has a part in the reward when it is destroyed, whoever does it.'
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
export const sideOf = game => (game.warLink && game.me) || (game.human?.factionName ?? game.localFaction ?? game.me); // (warLink: the start screen may change it)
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
    if (o?.movie) script.push(`MOVIE ${o.movie}`);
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
export function logMission(game, what, quiet = false) {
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
    if (key(side) === key(me) && !quiet) game.notifyStoryGoal?.(request);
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

/** The Mandalorian Crusade (crusade.js): { text, flash, movie }. */
export function crusadeText(game, what, at) {
  const o = OMENS[key(sideOf(game))];
  switch (what) {
    case 'called':
      return {
        text: o ? `${o.who}: “${o.clans}”` : `The clans are gathering at ${at}, to take the Darksaber back from Darth Maul.`,
        movie: o?.movie,
        flash: 'warn'
      };
    case 'came':
      return { text: `The Mandalorian Crusade has begun. The clans have come to ${at}, and march on the Consortium.`, flash: 'warn' };
    case 'won':
      return { text: 'Hutt space belongs to the Mandalorians. Their Crusade is won, and most of the clans go home.' };
    case 'saber':
      return { text: 'Darth Maul has fallen to the Mandalorians. The Darksaber is theirs again, and their Crusade is over.' };
    case 'broken':
      return { text: 'The Mandalorian Crusade is broken. Darth Maul keeps the Darksaber.' };
    case 'calm':
      return { text: 'The Consortium is humbled, and the Mandalorian Crusade is over. Most of the clans go home.' };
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

/**
 * What a piece of the war's news (notices.js) does to the missions: { what, done } or null. The host of a war keeps the outcome (warLogged), so that
 * who joins later, or reloads, has the same log. It holds nothing before the players were told.
 */
function missionNews(name, args) {
  if (name === 'warOmen') return { what: args[0] ? 'maw_' + args[0] : 'maw' };
  if (name === 'warShroud' && args[0] === 'beaten') return { what: 'maw', done: true };
  if (name === 'warCenterpoint' && args[0] === 'broken') return { what: 'station' };
  if (name === 'warCenterpoint' && args[0] === 'repaired') return { what: 'station', done: true };
  if (name === 'warCrusade') return args[0] === 'called' ? null : { what: 'crusade', done: args[0] !== 'came' };
  if (name === 'warKatana') {
    if (args[0] === 'held') return null;
    return args[0] === 'clue' ? { what: 'katana' } : args[0] === 'open' ? { what: 'katana_1' } : { what: 'katana', done: true };
  }
  if (name === 'warMalevolence')
    return args[0] === 'target' ? null : { what: 'malevolence', ...(args[0] === 'came' ? {} : { done: true }) };
  if (name === 'warVong' && args[0] === 'came') return { what: 'vong' };
  if (name === 'warVong' && args[0] === 'beaten') return { what: 'vong', done: true };
  return null;
}
/** Keeps `log`, { tag: { what, done } }, in step with the news. */
export function warLogged(log, name, args) {
  const m = missionNews(name, args);
  if (!m) return;
  const tag = tagOf(m.what);
  if (!m.done) log[tag] = { what: m.what, done: false };
  else if (log[tag]) log[tag].done = true;
}
/** That log for a save from before it was kept, from what the war itself remembers. */
export function loggedSoFar({ centerpoint: s, vong: v, crusade: c, katana: k, malevolence: m }) {
  const log = {};
  if (s?.dark) warLogged(log, 'warCenterpoint', ['broken']);
  if (s?.omen > 0) warLogged(log, 'warOmen', [s.omen - 1]); // (omen: how many were told)
  if (s?.beaten) warLogged(log, 'warShroud', ['beaten']);
  if (c?.came !== undefined) warLogged(log, 'warCrusade', ['came']);
  if (c?.over !== undefined) warLogged(log, 'warCrusade', [c.why]);
  if (k?.told) warLogged(log, 'warKatana', [k.open === undefined ? 'clue' : 'open']);
  if (k?.over !== undefined) warLogged(log, 'warKatana', [k.why]);
  if (m?.began !== undefined) warLogged(log, 'warMalevolence', ['came']);
  if (m?.over !== undefined) warLogged(log, 'warMalevolence', [m.why]);
  if (v?.came !== undefined) warLogged(log, 'warVong', ['came']);
  if (v?.over !== undefined) warLogged(log, 'warVong', ['beaten']);
  return log;
}
/** Brings a page's own mission log to the host's: also after news it missed, or when the host went back to another war. */
export function matchMissions(game, log) {
  const goals = game.story?.storyGoals;
  if (!goals || !log) return; // (an older host keeps none)
  for (let i = goals.length - 1; i >= 0; i--) if (TAGS.has(goals[i].tag) && !log[goals[i].tag]) goals.splice(i, 1);
  for (const [tag, { what, done }] of Object.entries(log)) {
    if (!MISSIONS[what]) continue;
    const mine = goals.find(x => x.tag === tag);
    if (mine?.name !== nameOf(what, sideOf(game)) || (mine.completed && !done)) {
      // (nothing new for the player if it is over, or only their side has changed)
      const same = mine && !mine.completed && mine.name.replace(/_[A-Z]+$/, '') === idOf(what);
      logMission(game, what, done || same);
    }
    if (done && !goals.find(x => x.tag === tag)?.completed) endMission(game, what);
  }
  game.storyDialog?.refreshSummary?.();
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
