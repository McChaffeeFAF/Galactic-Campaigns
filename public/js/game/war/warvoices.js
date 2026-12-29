// Galactic War fork (GPL-3.0-or-later): what the war's Rebels and Underworld hear and see (DESIGN.md §6 decision 303).
//
// The war plays them as the mod's RebelAlliance and CriminalUnderworld, made for its computer sides, so their records leave out what
// only a player needs: the music of battles, of victory and of defeat, the announcer's lines, and the pictures at a battle's end.
// They borrow those from the Rebel and Underworld records. So does the CIS (decision 469): it has music and an announcer of its own in the
// mod, and takes only what is missing, from the Underworld's. Nothing here counts in the rules.
const FROM = { RebelAlliance: 'Rebel', CriminalUnderworld: 'Underworld', CIS: 'Underworld' };
const HEARD = /^music_event_|sfx_?event|^speechevent_|^(victory|defeat)_text$|^space_(win|lose)_image$/;
const CACHES = ['_raw', '_num', '_list', '_bool'];

/** Fills in what a record leaves out; what it has stays its own. Safe to run again. Returns how many. */
export function lendVoices(db) {
  let lent = 0;
  for (const [side, from] of Object.entries(FROM)) {
    const to = db.faction(side),
      source = db.faction(from);
    if (!to || !source) continue;
    for (const [k, v] of source.props) {
      if (!HEARD.test(k) || to.props.has(k)) continue;
      to.props.set(k, v);
      lent++;
    }
    for (const c of CACHES) delete to[c];
  }
  return lent;
}
