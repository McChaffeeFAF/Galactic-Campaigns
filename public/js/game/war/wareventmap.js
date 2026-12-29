// Galactic War fork (GPL-3.0-or-later): the war's events on the galaxy map, for every player whatever their fog (decisions 450 and 451):
// a ring round the world an event is at, with the time left, and a line in the countdown list. A page of a hosted war has what
// it draws from the host (seatwire.js), the sandbox from its own computer side; both through the events' views.
import { db } from '../../gamedata.js';
import { KATANA, clueText, katanaView } from './katana.js';
import { MALEVOLENCE, malevolenceView } from './malevolence.js';
import { clock, drawRing, sideRgb } from './mapring.js';

const GOLD = '#ffd65a';
const label = p => db.t(p?.type?.str?.('Text_ID')) || p?.name || '?';
const sideName = f => db.t(db.faction(f)?.str('Text_ID')) || f;
/** (a page has the view itself, which looks the same but for `told`) */
const katana = ai => (ai?.katana?.told === undefined ? ai?.katana : katanaView(ai.katana));

const RED = '#ff6a4d';
const malevolence = ai =>
  ai?.malevolence?.nid === undefined ? (ai?.malevolence?.began === undefined ? null : ai.malevolence) : malevolenceView(ai.malevolence);

/** The marks at world i. */
export function drawEventMarks(game, ctx, i, point, ui, ratio) {
  const { ai } = game,
    k = katana(ai),
    m = malevolence(ai);
  // where it strikes next, with the time until it sets out; else where it is
  if (m && (m.target ?? m.here) === i) {
    const left = m.goesAt === undefined ? 0 : m.goesAt - ai.time;
    drawRing(ctx, point, ui, ratio, {
      color: RED,
      done: 1 - left / MALEVOLENCE.warning,
      text: 'Malevolence' + (left > 0 ? ' ' + clock(left) : ''),
      radius: 34,
      above: true
    });
  }
  if (k?.p === i) {
    const left = k.by ? k.held + KATANA.hold - ai.time : 0;
    drawRing(ctx, point, ui, ratio, {
      color: k.by ? sideRgb(game, k.by) : GOLD,
      done: k.by ? 1 - left / KATANA.hold : 1,
      text: 'Katana Fleet' + (k.by ? ' ' + clock(left) : ''),
      radius: 34, // (a claim's ring may be inside)
      above: true
    });
  }
}

/** Their lines in the countdown list, for everyone. */
export function eventCountdowns(game) {
  const { ai, galaxy: g } = game,
    rows = [],
    k = katana(ai),
    m = malevolence(ai);
  if (m) {
    const to = label(g.planets[m.target]);
    rows.push({
      text:
        m.target === undefined
          ? `Malevolence${m.flies ? '' : ` at ${label(g.planets[m.here])}`}: leaves in ${clock(m.began + MALEVOLENCE.lasts - ai.time)}`
          : m.goesAt === undefined
            ? `Malevolence: ${m.flies ? 'on its way to' : 'at'} ${to}`
            : `Malevolence sets out for ${to}: ${clock(m.goesAt - ai.time)}`,
      color: RED
    });
  }
  if (k?.by)
    rows.push({
      text: `Katana Fleet at ${label(g.planets[k.p])}: ${sideName(k.by)} ${clock(k.held + KATANA.hold - ai.time)}`,
      color: sideRgb(game, k.by)
    });
  else if (k?.p !== undefined)
    rows.push({ text: `Katana Fleet at ${label(g.planets[k.p])}: gone in ${clock(k.open + KATANA.lasts - ai.time)}`, color: GOLD });
  else if (k?.clues?.length) rows.push({ text: `Katana Fleet: ${clueText(g, k.clues.at(-1))}`, color: GOLD });
  return rows;
}
