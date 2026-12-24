// Galactic War fork (GPL-3.0-or-later): the war's tech levels as eras (DESIGN.md decision 177).
//
// The eras' names and years, the hulls that belong to one, and how a new era is announced (what ends one: goals.js). A side reaching a tech level used to
// open the story window (Remake's Tech_Level_Announcement dialogs); in the war the commander's faction leader appears
// in the command bar instead, with a subtitle naming the era.

/** The eras by tech level. */
export const ERAS = [
  null,
  { name: 'Clone Wars Aftermath', years: '19–17 BBY' },
  { name: 'Rise of the Empire', years: '17–12 BBY' },
  { name: 'The Dark Times', years: '11–1 BBY' },
  { name: 'A New Hope', years: '0 BBY–1 ABY' },
  { name: 'The Galactic Civil War', years: '1–5 ABY' }
];

/**
 * Hulls on a faction's regular roster only in some eras (decision 181). In them any of its yards with the right
 * shipyard builds the hull; afterwards only the old Republic worlds Remake names in Required_Planets do.
 */
export const ERA_HULLS = {
  VENATOR_STAR_DESTROYER_E: { from: 1, to: 2 },
  VALIANT_STAR_DESTROYER_E: { from: 2, to: 2 }
};
/** Whether an era hull is on the regular roster now: true or false; null for any other hull. */
export function regularHull(g, name, era = g?.warEra || 1) {
  const h = ERA_HULLS[String(name || '').toUpperCase()];
  return h ? era >= h.from && era <= h.to : null;
}

/** Each side's leader in the command bar (Movies.xml); a side not listed has the subtitle alone. */
const LEADERS = { EMPIRE: 'EMPEROR_LOOP', REBELALLIANCE: 'MON_MOTHMA_LOOP', CRIMINALUNDERWORLD: 'TYBER_LOOP' };

/** How long the leader and the subtitle stay, in seconds. */
export const ERA_SECONDS = 9;

export const eraText = tech => (ERAS[tech] ? `A new era begins: ${ERAS[tech].name} (${ERAS[tech].years})` : `Tech level ${tech} reached`);

/** Announces a tech level the commander's side has reached. Returns the subtitle's text. */
export function announceEra(game, faction, tech, wait = (f, ms) => setTimeout(f, ms)) {
  const text = eraText(tech),
    movie = LEADERS[String(faction || '').toUpperCase()];
  leaderSays(game, { id: 'WAR_ERA', text, movie, seconds: ERA_SECONDS, wait });
  return text;
}

/** A leader appears in the command bar with a subtitle; without a `movie`, the subtitle alone. */
export function leaderSays(game, { id, text, movie, seconds, wait = (f, ms) => setTimeout(f, ms) }) {
  game.showScreenText?.({ id, textId: '', text, duration: seconds, variable: '', remove: false, teletype: true, color: '' });
  if (movie && game.movies) {
    game.movies.play(movie, true);
    // a looping movie never ends by itself; leave alone any other that has taken its place
    wait(() => {
      if (String(game.movies?.canvas?.dataset?.movie || '').toUpperCase() === movie) {
        game.movies.stop?.();
      }
    }, seconds * 1000);
  }
}
