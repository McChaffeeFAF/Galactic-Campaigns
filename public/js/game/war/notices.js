// Galactic War fork (GPL-3.0-or-later): the war's news on the galaxy map, told to a player who is a commander in it: the methods
// `warEraBegan`, `warReaper`, `warVong` and so on of the engine's GalacticGame, which the war's modules call by name.
// galactic.js puts them on the class (installWarNotices).
import { db } from '../../gamedata.js';
import { centerpointText } from './centerpointmap.js';
import { announceEra, leaderSays } from './eras.js';
import { crusadeText, endMission, logMission, shroudText, speakOmen, vongText } from './omens.js';
import { bonusWords, missionWords } from './ai/missions.js';
import { contractText } from './contract.js';
import { raxusText } from './envoy.js';
import { katanaText } from './katana.js';
import { malevolenceText } from './malevolence.js';
import { heardOf } from './sightings.js';
import { showWarVictory } from './warend.js';

/** A line of text on the screen for some seconds. */
const say = (game, id, text, duration, color = '') => {
  const line = { id, textId: '', text, duration, variable: '', remove: false, teletype: true, color };
  game.showScreenText(line);
  // in a war for many the galaxy goes on while this player is in a battle, on a page of its own over the map
  game.warLink?.battle?.current?.frame?.contentWindow?.game?.showScreenText?.({ ...line });
};
const ALARM = '255 90 70';
const planetLabel = p => db.t(p?.type.str('Text_ID')) || p?.name || '';
const typeName = name => db.t(db.type(name)?.str('Text_ID')) || name;
const clock = s => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

const NOTICES = {
  // the war's shared era changed (ai/goals.js, decisions 177 and 180)
  warEraBegan(level) {
    if (this.commander) announceEra(this, this.localFaction ?? this.me, level);
  },
  // a faction has won the war (warend.js, decisions 73 and 74)
  warWon(won) {
    if (this.commander) showWarVictory(this, won);
  },
  // the Rebels took Coruscant (warend.js, decision 77)
  warRepublic() {
    if (this.commander) say(this, 'WAR_REPUBLIC', 'Coruscant is free. The Rebel Alliance is now the New Republic.', 9);
  },
  // Wedge gets the Lusankya (warend.js, decision 194)
  warLusankya() {
    if (this.commander)
      say(this, 'WAR_LUSANKYA', 'Wedge Antilles takes command of the captured Lusankya. Tycho Celchu now leads Rogue Squadron.', 9);
  },
  // the second Death Star is lost (darkempire.js, decision 195)
  warDarkEmpire() {
    if (this.commander)
      say(
        this,
        'WAR_DARK_EMPIRE',
        'The second Death Star is gone, and the Emperor with it. On Byss, a clone opens its eyes. The Dark Empire rises.',
        12
      );
  },
  // the Galaxy Gun's warning and its shot (ai/superweapons.js, decision 196)
  warGunAimed(planet, seconds, kind = 'world') {
    const at = db.t(planet.type.str('Text_ID')) || planet.name,
      what = { world: at, station: `the space station at ${at}`, fleet: `the fleet at ${at}` }[kind];
    const out = { world: ', unless ships hold the orbit', station: '', fleet: '. Ships that leave are safe' }[kind];
    if (this.commander)
      say(this, 'WAR_GALAXY_GUN', `The Galaxy Gun is aimed at ${what}. It fires in ${Math.round(seconds / 60)} minutes${out}.`, 12);
  },
  // its shot lands (ai/galaxygun.js, decision 233)
  warGunLanded(planet, kind, { hit, lost }) {
    const at = db.t(planet.type.str('Text_ID')) || planet.name;
    const text = !hit
      ? `The Galaxy Gun's shot at ${at} has missed.`
      : kind === 'world'
        ? `The Galaxy Gun has destroyed ${at}.`
        : kind === 'station'
          ? planet.spaceLevel > 0
            ? `The Galaxy Gun has hit the space station at ${at}. It is down to level ${planet.spaceLevel}.`
            : `The Galaxy Gun has destroyed the space station at ${at}.`
          : `The Galaxy Gun has hit the fleet at ${at}: ${lost} ${lost === 1 ? 'ship' : 'ships'} lost.`;
    if (this.commander) say(this, 'WAR_GALAXY_GUN', text, 9);
  },
  warStarForge(planet, faction = 'RebelAlliance') {
    if (this.commander)
      say(
        this,
        'WAR_STAR_FORGE',
        `${/^cis$/i.test(faction) ? 'The CIS has' : 'The Rebels have'} the Star Forge at ${db.t(planet.type.str('Text_ID')) || planet.name}. While it stands, their fleets are built at half the price and many times the speed.`,
        12
      );
  },
  // the CIS has found it (ai/cismissions.js, decision 470): told to its own players alone
  // `by`: whoever has one there already, which everybody was told of
  warForgeFound(planet, { names = [], by } = {}) {
    // (a war on one computer tells its page everything, whichever side the player is on)
    if (this.commander && !this.galaxy?.observer && /^cis$/i.test(this.localFaction ?? this.me))
      say(
        this,
        'WAR_FORGE_FOUND',
        by
          ? `Somebody else woke the Star Forge first. Take ${planetLabel(planet)} from them, and it can be made to work for us.`
          : `${names.length ? names.join(' and ') : 'Our fleet'} found the Star Forge at ${planetLabel(planet)}, a shipyard older than the Republic. If we hold ${planetLabel(planet)}, we can make it work again.`,
        14
      );
  },
  // the Rebels' superweapon hunter is built, or lost (ai/hunter.js, decision 201)
  warHunter(planet) {
    if (this.commander)
      say(
        this,
        'WAR_HUNTER',
        planet
          ? `The Rebels have launched the Dawn of Liberty from ${db.t(planet.type.str('Text_ID')) || planet.name}. It hunts superweapons and mega ships.`
          : 'The Dawn of Liberty is lost. The Rebels will not build another.',
        12
      );
  },
  // the Sith's Mass Shadow Generator is built, deployed, fired or called off (ai/massshadow.js, decision 252)
  warMassShadow(what, planet, { from, seconds, ships = 0, levels = 0 } = {}) {
    if (!this.commander) return;
    const name = p => db.t(p.type.str('Text_ID')) || p.name,
      at = name(planet),
      n = ships === 1 ? 'one ship' : `${ships} ships`;
    const text = {
      built: () => `The Sith have built a Mass Shadow Generator at ${at}. It can crush a fleet one jump away.`,
      aim: () =>
        `The Sith have deployed a Mass Shadow Generator at ${name(from)}, aimed at ${at}. It fires in ${seconds} seconds. Ships that leave are safe.`,
      foiled: () => `The Mass Shadow Generator aimed at ${at} will not fire.`,
      fired: () =>
        !ships && !levels
          ? `The Mass Shadow Generator has fired on ${at} and hit nothing.`
          : `The Mass Shadow Generator has fired on ${at}: ${[ships && `${n} crushed`, levels && 'the space station destroyed'].filter(Boolean).join(', ')}.`
    }[what]();
    if (this.planetViews) this.planetFlash(planet.index, what === 'aim');
    say(this, 'WAR_MASS_SHADOW', text, 12);
  },
  // a Dark Reaper is built or lost, or drains the commander's fleet (reaper.js, decision 256)
  warReaper(what, planet, owner) {
    if (!this.commander) return;
    const who = db.t(db.faction(owner)?.str('Text_ID')) || owner,
      at = planet && (db.t(planet.type.str('Text_ID')) || planet.name);
    const text = {
      built: () => `A Dark Reaper has been built at ${at} (${who}). It drains enemy fleets at its world and one jump away.`,
      lost: () => `A Dark Reaper has been destroyed (${who}).`,
      drain: () => `A Dark Reaper is draining your fleet at ${at}. Its damage, shields and speed fall for as long as it stays.`
    }[what]();
    if (planet) this.eventSound({ built: 'War_Reaper_Built', drain: 'War_Reaper_Caught' }[what], { planet: planet.index });
    say(this, 'WAR_REAPER', text, 12);
  },
  // Centerpoint Station wakes, is used, or is damaged (centerpoint.js, decision 262)
  warCenterpoint(what, planet, detail = {}) {
    if (this.commander && what === 'broken') logMission(this, 'station');
    if (this.commander && what === 'repaired') endMission(this, 'station');
    const said = this.commander && centerpointText(this, what, planet, detail);
    if (!said) return;
    if (said.flash && this.planetViews) this.planetFlash(planet.index, said.flash === 'warn');
    if (said.sound) this.eventSound(said.sound, { planet: planet.index });
    say(this, 'WAR_CENTERPOINT', said.text, 12);
  },
  // the leaders speak of it, and the log has it (omens.js, decision 267)
  warOmen(step) {
    if (this.commander) speakOmen(this, step);
  },
  // a side's capital is attacked, holds, falls or is taken back; its Death Star is begun, or its shipyard is (alarm.js, decisions 347
  // and 348). For that side's players, and who only watches
  warAlarm(what, planet, { faction, by, capital, star, first = false, seconds = 0 } = {}) {
    const key = x => String(x || '').toUpperCase(),
      own = !this.galaxy?.observer && key(this.localFaction ?? this.me) === key(faction); // (who watches has a side only for the page's sake)
    if (!this.commander || !(own || this.galaxy?.observer)) return;
    const side = f => db.t(db.faction(f)?.str('Text_ID')) || f || 'an enemy',
      at = db.t(planet.type.str('Text_ID')) || planet.name,
      our = own ? 'your' : `the ${side(faction)}'s`,
      Our = our[0].toUpperCase() + our.slice(1),
      place = star ? `${at}, where ${our} Death Star is being built,` : `${at}, ${our} capital,`;
    const text = {
      attack: () =>
        `${place} is under attack (${side(by)})! ${seconds ? `The battle opens to you for ${clock(seconds)}. Defend it.` : 'The battle is being fought. Defend it.'}`,
      safe: () => `${at} has held.`,
      lost: () =>
        `${at} has fallen${by ? ` (${side(by)})` : ''}. ${star ? `${Our} Death Star is lost with it.` : `${Our} capital is lost.`}`,
      // (one this war has not seen them hold may never have been theirs)
      back: () =>
        `${at} is ${own ? 'yours' : `the ${side(faction)}'s`}${first ? `, a capital of ${own ? 'your side' : 'theirs'}` : ' again'}.`,
      star: () =>
        `${own ? 'Your side' : `The ${side(faction)}`} has begun a Death Star at ${at}. It is ready in ${clock(seconds)}. Defend ${at} until then.`,
      built: () => `${Our} Death Star at ${at} is finished.`
    }[what]();
    const bad = what === 'attack' || what === 'lost';
    if (this.planetViews) this.planetFlash(planet.index, what === 'attack');
    if (bad && own) this.audio?.play?.('GUI_Enemy_Fleet_Alarm'); // (heard wherever the player's fleet is, unlike the map's other sounds: 162)
    say(this, 'WAR_ALARM', text, what === 'safe' ? 6 : 15, bad ? ALARM : '');
  },
  // a mission for this side's commanders: a new one, one that is done, or one whose time is up (ai/missions.js, decision 381)
  warMission(what, m = {}) {
    if (!this.commander || this.galaxy?.observer) return; // (who watches would hear every side's)
    const { title } = missionWords(this.galaxy, m),
      names = m.names?.length > 1 ? `${m.names.slice(0, -1).join(', ')} and ${m.names.at(-1)}` : m.names?.[0],
      prize = `${m.xp} XP${m.bonus ? ` and ${bonusWords(m.bonus)}` : ''}`;
    if (what === 'new' && this.planetViews && Number.isInteger(m.p)) this.planetFlash(m.p, false);
    if (what === 'done') this.audio?.play?.('GUI_Build_Complete');
    say(
      this,
      'WAR_MISSION' + (what === 'done' ? '_DONE' : ''),
      {
        new: `New mission: ${title}. ${prize}.`,
        done: `Mission done: ${title}. ${prize} for ${names}.`,
        late: `Too late: ${title}. The mission is withdrawn.`
      }[what],
      what === 'late' ? 6 : 10
    );
  },
  // a commander gave credits to the side, or the side used them (ai/gifts.js, decision 380). For its own players, and who only watches
  warGift(what, { faction, who, kind, n = 0, name = '', p, type, seconds = 0 } = {}) {
    if (!this.commander) return;
    const at = p === undefined ? '' : planetLabel(this.galaxy.planets[p]),
      ship = type ? typeName(type) : name,
      sum = `${Math.round(n).toLocaleString('en-US')} credits`,
      to = { project: `the ${name}`, flagship: `a ${name}`, chest: 'the war chest', world: `the defence of ${at}` }[kind],
      about = at ? `the defence of ${at}` : ship ? `the ${ship}` : '';
    const text = {
      gave: () => `${who} gave ${sum} to ${to}.`,
      project: () => `The ${name} is paid for, ${sum} of it by commanders. Building has begun.`,
      flagship: () => `A ${ship} paid for by commanders is laid down at ${at}. She is ready in ${clock(seconds)}.`,
      lost: () => `The ${ship} being built at ${at} is lost with its yard. ${sum} of what was given is left for another.`,
      moved: () => `${sum} ${about ? `meant for ${about}` : 'left over'} went to the war chest.`
    }[what]();
    if (this.warLink?.chat) this.warLink.chat.add('', text);
    else say(this, 'WAR_GIFT', text, 8);
  },
  // an enemy player's fleet is at a battle of this player's side (conflictzones.js greet, decision 353)
  warFoe(planet, { id, name, faction, seconds = 0 } = {}) {
    if (!this.commander) return;
    const them = id && [...(this.galaxy.warOthers?.values() || [])].find(p => p.id === id);
    if (them) heardOf(this.galaxy, (this.galaxy.warSeen ||= new Map()), them, planet.index);
    const side = db.t(db.faction(faction)?.str('Text_ID')) || faction,
      at = db.t(planet.type.str('Text_ID')) || planet.name;
    say(
      this,
      'WAR_FOE',
      `Commander ${name} (${side}) is at the battle at ${at}. ${seconds ? `It opens to you for ${clock(seconds)}.` : 'It is being fought.'}`,
      10
    );
  },
  // the shroud takes a world, loses one, or is beaten (shroudwar.js, decision 270)
  warShroud(what, planet, { by } = {}) {
    if (!this.commander) return;
    if (what === 'beaten') endMission(this, 'maw');
    const said = shroudText(this, what, db.t(planet.type.str('Text_ID')) || planet.name, db.t(db.faction(by)?.str('Text_ID')) || by);
    if (!said) return;
    if (said.flash && this.planetViews) this.planetFlash(planet.index, said.flash === 'warn');
    leaderSays(this, { id: 'WAR_SHROUD', text: said.text, movie: said.movie, seconds: 12 });
  },
  // the Yuuzhan Vong are seen, arrive, or are beaten (vong.js, decision 273)
  warVong(what, planet, { worlds = [] } = {}) {
    if (!this.commander) return;
    const name = p => db.t(this.galaxy.planets[p].type.str('Text_ID')) || this.galaxy.planets[p].name,
      said = vongText(this, what, worlds.map(name));
    if (what === 'came') logMission(this, 'vong');
    if (what === 'beaten') endMission(this, 'vong');
    if (!said) return;
    if (said.flash && this.planetViews) for (const p of worlds) this.planetFlash(p, true);
    leaderSays(this, { id: 'WAR_VONG', text: said.text, movie: said.movie, seconds: 12 });
  },
  // the Mandalorian Crusade is called, begins or is over (crusade.js, decision 438)
  warCrusade(what, planet) {
    if (!this.commander) return;
    if (what === 'came') logMission(this, 'crusade');
    else if (what !== 'called') endMission(this, 'crusade');
    const said = crusadeText(this, what, planetLabel(planet));
    if (!said) return;
    if (said.flash && this.planetViews) this.planetFlash(planet.index, true);
    leaderSays(this, { id: 'WAR_CRUSADE', text: said.text, movie: said.movie, seconds: 12 });
  },
  // the Katana Fleet: a clue to it, its place, who holds it, and what became of it (katana.js, decision 450)
  warKatana(what, d = {}) {
    if (!this.commander) return;
    if (what === 'clue' && d.n === 1) logMission(this, 'katana');
    else if (what === 'open') logMission(this, 'katana_1');
    else if (what === 'taken' || what === 'gone') endMission(this, 'katana');
    if (what === 'open' && this.planetViews) this.planetFlash(d.p, false);
    say(this, 'WAR_KATANA', katanaText(this.galaxy, what, d), 12);
  },
  // the Malevolence: it is back, where it strikes next, and its end (malevolence.js, decision 451)
  warMalevolence(what, d = {}) {
    if (!this.commander) return;
    if (what === 'came') logMission(this, 'malevolence');
    else if (what !== 'target') endMission(this, 'malevolence');
    if (this.planetViews && Number.isInteger(d.p) && (what === 'came' || what === 'target')) this.planetFlash(d.p, what === 'target');
    say(this, 'WAR_MALEVOLENCE', malevolenceText(this.galaxy, what, d), 12);
  },
  // Lando Calrissian's fleet flies past `past` to attack `to` (ai/heroplans.js, decision 441)
  warBold(past, to) {
    if (this.commander)
      say(this, 'WAR_BOLD', `Lando Calrissian’s fleet is slipping past ${planetLabel(past)}. It is on its way to ${planetLabel(to)}.`, 9);
  },
  // Avi Singh begins to win over a world, has, or is stopped (envoy.js, decision 465); `at`: where he is
  warRaxus(what, planet, at) {
    if (!this.commander) return;
    if (this.planetViews) this.planetFlash(planet.index, what === 'began');
    say(this, 'WAR_RAXUS', raxusText(what, planetLabel(planet), planetLabel(at)), 12);
  },
  // Gallandro's contract (contract.js, decision 440); `on`: { type, name, nid } of the target's ship, `by` whoever destroyed it
  warContract(what, on, by) {
    if (!this.commander) return;
    const mine = this.commander.state?.flagshipNid === on.nid,
      text = contractText(what, mine ? '' : on.name || typeName(on.type), by);
    say(this, 'WAR_CONTRACT', text, 12, mine && what === 'taken' ? ALARM : '');
  },
  // a Death Star is destroyed with its hero aboard, or Vader turns (ai/superweapons.js, decisions 230 and 231)
  warStarLost(hero, turned) {
    if (this.commander)
      say(
        this,
        'WAR_STAR_LOST',
        hero === 'tarkin'
          ? 'The Death Star is destroyed, and Grand Moff Tarkin with it.'
          : turned
            ? 'Luke Skywalker has brought his father out of the second Death Star alive. Anakin Skywalker now flies against the Empire.'
            : 'Darth Vader is dead, lost with the second Death Star.',
        12
      );
  },
  warGunFired(planet) {
    if (this.commander) say(this, 'WAR_GALAXY_GUN', `The Galaxy Gun has fired on ${db.t(planet.type.str('Text_ID')) || planet.name}.`, 9);
  }
};

/** Their names: a hosted war sends each to its players (war/warseats.mjs). */
export const WAR_NOTICES = Object.keys(NOTICES);

export const installWarNotices = GalacticGame => Object.assign(GalacticGame.prototype, NOTICES);
