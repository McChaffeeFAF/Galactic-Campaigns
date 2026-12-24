// Galactic War fork (GPL-3.0-or-later): the war's news on the galaxy map, told to a player who is a commander in it: the methods
// `warEraBegan`, `warReaper`, `warVong` and so on of the engine's GalacticGame, which the war's modules call by name.
// galactic.js puts them on the class (installWarNotices).
import { db } from '../../gamedata.js';
import { centerpointText } from './centerpointmap.js';
import { announceEra, leaderSays } from './eras.js';
import { endMission, logMission, shroudText, speakOmen, vongText } from './omens.js';
import { showWarVictory } from './warend.js';

/** A line of text on the screen for some seconds. */
const say = (game, id, text, duration) =>
  game.showScreenText({ id, textId: '', text, duration, variable: '', remove: false, teletype: true, color: '' });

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
  warStarForge(planet) {
    if (this.commander)
      say(
        this,
        'WAR_STAR_FORGE',
        `The Rebels have the Star Forge at ${db.t(planet.type.str('Text_ID')) || planet.name}. While it stands, their fleets are built at half the price and many times the speed.`,
        12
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

export const installWarNotices = GalacticGame => Object.assign(GalacticGame.prototype, NOTICES);
