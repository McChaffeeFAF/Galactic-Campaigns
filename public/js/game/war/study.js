// Galactic War fork (GPL-3.0-or-later): what Mar Tuuk has learned of each side (DESIGN.md §6 decision 465).
//
// A battle teaches him of each enemy side that lost ships worth STUDY.least population in it, fought by hand or worked out: so a
// skirmish that ends at once teaches nothing. He has to have been in it himself and come out of it alive, whoever won. Losing him later takes nothing away: he is never killed for good, and his notes come back with him.
//
// `ai.study` (saved by warai.js): { n: { FACTION: battles }, now?: the battle that is being settled: { p, nid, by, lost: { FACTION: population } } }.
// A battle carries it as data (`campaign.warStudy`), so that the page and the battle's thread have the same.
import { db } from '../../gamedata.js';
import { enemy } from '../galacticrelation.js';
import { isHeroShip, STUDY, studied, tuukAbout } from './heroshipdata.js';
import { describeAs } from './warcards.js';

const key = x => String(x || '').toUpperCase();
const typeOf = u => u.carries || u.type;
const isHe = u => !u.dead && isHeroShip(typeOf(u)?.name, 'tuuk');
const at = (g, p) => g.fleets.filter(f => !f.leg && f.planet === p);

/** A battle is about to be settled (galacticstory.js battleContext): nobody is lost and nobody has withdrawn yet.
 * `owners`: whose battle it was; `fought`: the ships that were in one fought by hand (a Map, battleunits.js), or all its factions.
 */
export function studyMeets(ai, planet, owners, fought = null) {
  if (!ai?.g || !planet) return; // (a campaign that is not our war has a computer of another kind)
  const here = at(ai.g, planet.index),
    own = here.find(f => f.units.some(isHe)),
    s = (ai.study ||= { n: {} });
  delete s.now;
  if (!own) return;
  const he = own.units.find(isHe),
    wasIn = fought instanceof Map ? fought.has(he) : (fought || owners || []).some(f => key(f) === key(own.owner));
  if (wasIn) s.now = { p: planet.index, nid: he.nid, by: own.owner, lost: {} };
}

/** A ship is lost there (combatDeath). */
export function studyLoss(ai, record, planet, owner) {
  const now = ai?.study?.now;
  if (!now || !planet || now.p !== planet.index) return;
  now.lost[key(owner)] = (now.lost[key(owner)] || 0) + (typeOf(record)?.num?.('Population_Value', 0) || 0);
}

/** It is over (battleFinished). */
export function studyEnds(ai, planet) {
  const s = ai?.study,
    now = s?.now;
  if (!now || !planet || now.p !== planet.index) return;
  delete s.now;
  const foes = Object.keys(now.lost).filter(f => now.lost[f] >= STUDY.least && enemy(now.by, f));
  if (!foes.length || !ai.g.fleets.some(f => f.units.some(u => isHe(u) && u.nid === now.nid))) return;
  for (const f of foes) s.n[f] = (s.n[f] || 0) + 1;
  ai.goalEvents?.push({ time: Math.round(ai.time), faction: 'CIS', event: 'studied', target: foes.join(', ') });
}

/** Of each side, the share more damage: { FACTION: share }. */
export const studyShares = study => Object.fromEntries(Object.entries(study?.n || {}).map(([f, n]) => [f, studied(n)]));

/** A battle carries what he knows (galactic.js battleSetup), and it is worth something while he is in it: he may come late. */
export function studySetup(game, setup) {
  const cb = setup?.campaign,
    n = game.ai?.study?.n;
  if (cb && setup.mode === 'space' && n && Object.keys(n).length) cb.warStudy = studyShares(game.ai.study);
  return setup;
}

let shown = '';
/** His card tells what he knows so far, on the war's own page and a joined one. */
export function studyCard(study) {
  const told = Object.entries(studyShares(study))
      .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
      .map(([f, share]) => `${Math.round(share * 100)}% against ${db.t(db.faction(f)?.str('Text_ID')) || f}`)
      .join(', '),
    text = tuukAbout(told);
  if (text === shown) return;
  shown = text;
  const id = describeAs('War_Tuuk_Providence', text); // (for when the language changes)
  db.text?.set(id.toUpperCase(), text);
}
