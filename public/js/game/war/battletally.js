// Galactic War fork (GPL-3.0-or-later): how a battle of a hosted war stands, in numbers every player may see (DESIGN.md §6
// decision 375): each side's ships and squadrons on the field, those still waiting to come in, and the structures that hold it up. The host counts
// (war/battleseating.mjs), a player's page shows it (seatbattle.js).
import { isCraft, warGivesUpIn } from './arrivals.js';
import { departureOf } from '../departure.js';
import { spaceVictoryRelevant } from '../sim.js';

const NAMED = 3; // structures told by name

/** Per team, in the battle's order: { ships, squads, coming, built, names }. What counts is what campaignbattle.js sideBeaten waits for. */
export function battleTally(w, label = t => t.name) {
  // (`faction`: a side that came to the battle under way isn't in the pages' set-up)
  const rows = w.teams.map(t => ({
      ships: 0,
      squads: 0,
      coming: 0,
      built: 0,
      names: [],
      faction: w.players.find(p => p.id >= 0 && p.team === t)?.factionName
    })),
    of = p => (p && p.id >= 0 ? rows[w.teams.indexOf(p.team)] : null);
  const seen = new Set();
  for (const e of w.units) {
    const row = of(e.player);
    if (!row || e.dead || e.decorHidden || e.outOfReach || !spaceVictoryRelevant(e.type)) continue;
    // (on its way in: still to come, as the list of ships has it)
    if (e.hyper && !departureOf(e)) {
      if (!seen.has(e.squad || e)) row.coming++;
      seen.add(e.squad || e);
    } else if (isCraft(e)) {
      // (each squadron once)
      if (!seen.has(e.squad || e)) row.squads++;
      seen.add(e.squad || e);
    } else if (!e.isStation && !e.isStructure && e.maxSpeed > 0) row.ships++;
    else if (row.built++ < NAMED) row.names.push(label(e.type));
  }
  for (const p of w.players) {
    const row = of(p);
    if (!row || w.reinforcementsOff?.has(String(p.factionName || '').toUpperCase())) continue;
    const left = [...p.reinforcements];
    for (const e of p.aiPool || []) {
      const i = left.indexOf(e.type);
      if (i < 0) continue; // (called in already)
      left.splice(i, 1);
      if (spaceVictoryRelevant(e.type)) row.coming++;
    }
  }
  // decision 386 (in steps of 5 s: every change is sent to every page)
  w.teams.forEach((team, i) => {
    const s = warGivesUpIn(w, team);
    if (s !== undefined) rows[i].yields = Math.ceil(s / 5) * 5;
    // decision 426: its ships in orbit that won't come into this battle any more
    const n = [...(w.warOrbit || [])].reduce(
      (sum, [f, n]) => sum + (w.players.some(p => p.id >= 0 && p.team === team && String(p.factionName).toUpperCase() === f) ? n : 0),
      0
    );
    if (n) rows[i].orbit = n;
  });
  return rows;
}

const ships = n => `${n} ${n === 1 ? 'ship' : 'ships'}`;
const row = r =>
  [
    `${ships(r.ships)}${r.squads ? ` and ${r.squads} ${r.squads === 1 ? 'squadron' : 'squadrons'}` : ''} here`,
    r.coming ? `${r.coming} still to come` : '',
    r.orbit ? `${r.orbit} in orbit for the next battle` : '',
    r.built ? `${r.built} ${r.built === 1 ? 'structure' : 'structures'}` : '',
    r.yields === undefined ? '' : r.yields ? `gives up in ${r.yields} s` : 'gives up now'
  ]
    .filter(Boolean)
    .join(', ');

/** In words, for the side `mine` (null for who only watches: then every side alike). `side(i, faction)` names a team. */
export function tallyText(rows, mine, side) {
  if (!Array.isArray(rows)) return '';
  const on = rows.map((r, i) => ({ r, i })).filter(({ r, i }) => i === mine || r.ships || r.squads || r.coming || r.built || r.orbit),
    text = on
      .sort((a, b) => (b.i === mine) - (a.i === mine))
      .map(({ r, i }) => `${i === mine ? 'Your side' : side(i, r.faction)}: ${row(r)}`)
      .join(' · '),
    foes = on.filter(({ i }) => i !== mine),
    last = mine !== null && foes.length === 1 ? foes[0].r : null;
  return last && !last.ships && !last.squads && !last.coming && last.built
    ? `${text}. Destroy ${last.built > last.names.length ? 'them' : last.names.join(', ')} to win.`
    : text;
}
