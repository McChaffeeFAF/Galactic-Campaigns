// Galactic War fork (GPL-3.0-or-later): what the list of ships in a war battle says, and to whom (DESIGN.md §6; drawn by roster.js).
//
// It lists the viewer's own side ship by ship: whose they are, which are in the battle and which are still to come. Of every other side
// it gives only the numbers the battle's tally tells everybody (battletally.js): ships here, still to come, structures. What an enemy
// keeps in reserve is never looked at here, though a page may hold it: `theirs` below is the only place other sides are made, and it is
// given nothing but the tally. Who only watches has no enemy: they see on the field what is on the field, and of all reserves the number.
//
// The host of a hosted war's battle tells each side's own players what their pages can't know (marksOf; war/battleseating.mjs): who the
// others are, whose fleet waits for a word, which ship is the flagship or the scout, how many ships each has lost.
// It reads the battle and changes nothing in it.
import { battleTally } from './battletally.js';
import { isCraft } from './arrivals.js';
import { fleetHeld } from './scout.js';
import { isHeroType } from './factions.js';
import { isMegaHull } from './ai/megaships.js';
import { megaPlace } from './megalimits.js';
import { namedMember } from './herotype.js';
import { departureOf } from '../departure.js';
import { spaceVictoryRelevant } from '../sim.js';

const key = x => String(x || '').toUpperCase();
const isFixed = e => !!(e.isStation || e.isStructure || !(e.maxSpeed > 0));
const heroOf = t => !!t && (t.bool('Is_Named_Hero') || isHeroType(t) || !!namedMember(t));
const megaOf = t => !!megaPlace(t) || (isMegaHull(t) && !isHeroType(t));
/** What counts as a ship of the battle: as in the tally, so that both say the same number. */
const counts = e => !e.dead && !e.decorHidden && !e.outOfReach && spaceVictoryRelevant(e.type);

/** Ships lost, by player: `lost` is a Map from their number in the battle. Craft don't count, nor what stands still. */
export function noteLoss(lost, u) {
  if (!(u?.player?.id >= 0) || u.underConstruction || isCraft(u) || isFixed(u) || !spaceVictoryRelevant(u.type)) return;
  lost.set(u.player.id, (lost.get(u.player.id) || 0) + 1);
}

/**
 * What isn't in the battle's own stream about the players of a side: a list of { pid, name, avatar, computer, lead, scout, at, hold, go, lost },
 * without what is false. `lead` and `scout` name the types of those two while they wait; `at` is the scout's number once she is here.
 */
export function marksOf(w, team, { lost = new Map(), leaving = () => false, name = p => p.name } = {}) {
  const out = [];
  for (const p of w.players) {
    if (!(p.id >= 0) || p.team !== team) continue;
    const m = { pid: p.id },
      waits = (p.aiPool || []).filter(e => p.reinforcements.includes(e.type)),
      scout = w.units.find(u => u.warScout && !u.dead && u.player === p);
    if (p.human) {
      const who = w.warOfficers ? w.warOfficers.find(o => o.pid === p.id) : w.warCommander;
      m.name = String(name(p) || '');
      if (who?.avatar) m.avatar = who.avatar;
    } else m.computer = true;
    for (const k of ['lead', 'scout']) {
      const e = waits.find(x => x[k]),
        came = k === 'scout' ? scout : w.units.some(u => u.warHero && u.player === p);
      if (e && !came) m[k] = e.type.name;
    }
    if (scout) m.at = scout.id;
    if (fleetHeld(w, p)) m.hold = true;
    if (leaving(p)) m.go = true;
    if (lost.get(p.id)) m.lost = lost.get(p.id);
    // (a free seat nobody took is nobody)
    if (!p.human || m.name || Object.keys(m).length > 2) out.push(m);
  }
  return out;
}

/** The tally as `viewer` may have it, in a battle fought on this page: with fog, of the others only what is in sight, and no reserves. */
export function ownTally(w, viewer, label) {
  const team = viewer?.team,
    seen = w.fog
      ? Object.create(w, { units: { value: w.units.filter(u => u.player?.team === team || (viewer && w.canSee(viewer, u))) } })
      : w,
    rows = battleTally(seen, label);
  w.teams.forEach((t, i) => {
    if (t !== team) {
      if (w.fog) rows[i].coming = 0;
      return;
    }
    // (in an RTS battle a commander calls every ship in themselves: such a reserve has no pool)
    for (const p of t.players)
      if (p.id >= 0 && !p.aiPool && !held(w, p)) rows[i].coming += p.reinforcements.filter(spaceVictoryRelevant).length;
  });
  return rows;
}
const held = (w, p) => !!w.reinforcementsOff?.has(key(p.factionName));

/** How many ships and squadrons of the viewer's own side wait outside, where the host's tally leaves out what its commander calls in. */
export const ownWaiting = (w, team) =>
  w.players
    .filter(p => p.id >= 0 && p.team === team && !held(w, p))
    .reduce((n, p) => n + p.reinforcements.filter(spaceVictoryRelevant).length, 0);

/** Another side: nothing but what the tally says of it. */
const theirs = (row, team) => ({
  team,
  mine: false,
  faction: row.faction,
  ships: row.ships,
  squads: row.squads,
  coming: row.coming,
  orbit: row.orbit,
  built: row.built,
  names: row.names,
  yields: row.yields
});

/** Adds one to the line of its kind, or begins one. */
function add(lines, id, make, health) {
  let l = lines.get(id);
  if (!l) lines.set(id, (l = { ...make(), n: 0, health: [] }));
  l.n++;
  if (health !== undefined) l.health.push(health);
}
const WEIGHT = { flagship: 8, scout: 4, mega: 2, hero: 1 };
const weight = l => l.marks.reduce((n, m) => n + (WEIGHT[m] || 0), 0);
const sorted = lines =>
  [...lines.values()].sort(
    (a, b) =>
      a.craft - b.craft ||
      a.fixed - b.fixed ||
      weight(b) - weight(a) ||
      b.pop - a.pop ||
      (a.type.name < b.type.name ? -1 : a.type.name > b.type.name ? 1 : 0)
  );
const kindOf = (type, craft, marks, extra = {}) => ({
  type,
  craft,
  fixed: false,
  marks,
  state: '',
  pop: type.num?.('Population_Value', 0) || 0,
  ...extra
});

/** What of a player's is in the battle, and what is on its way in. */
function field(units, scout = null, me = null) {
  const here = new Map(),
    arriving = new Map(),
    seen = new Set();
  let ships = 0,
    squads = 0,
    built = 0;
  for (const e of units) {
    const craft = isCraft(e);
    if (craft) {
      if (seen.has(e.squad || e)) continue;
      seen.add(e.squad || e);
    }
    const type = (e.squad && (craft || heroOf(e.squad.type)) ? e.squad.type : null) || e.type,
      fixed = !craft && isFixed(e),
      out = departureOf(e),
      inward = !!e.hyper && !out,
      marks = [];
    if (e.warHero || e.squad?.warHero) marks.push('flagship');
    if (e.warScout || e === scout) marks.push('scout');
    if (heroOf(type)) marks.push('hero');
    if (!craft && megaOf(type)) marks.push('mega');
    if (me && (e === me || (e.squad && e.squad === me))) marks.push('you');
    const state = inward ? 'arriving' : out ? 'leaving' : '',
      id = [type.name, state, ...marks].join('|'),
      hull = craft || inward ? undefined : (e.healthFrac ?? (e.maxHealth ? e.health / e.maxHealth : 1));
    if (!inward) {
      if (craft) squads++;
      else if (fixed) built++;
      else ships++;
    }
    add(inward ? arriving : here, id, () => kindOf(type, craft, marks, { fixed, state }), hull);
  }
  return { here, arriving, ships, squads, built };
}

/** What of a player's still waits outside. */
function reserve(lines, p, mark) {
  const left = { lead: mark?.lead, scout: mark?.scout };
  let n = 0;
  if (mark?.go) return 0; // (their fleet is leaving: what waits outside stays there)
  for (const type of p.reinforcements) {
    if (!spaceVictoryRelevant(type)) continue;
    const marks = [],
      craft = isCraft({ squad: type.list('Squadron_Units').length > 0, type });
    if (left.lead === type.name) {
      marks.push('flagship');
      left.lead = null;
    } else if (left.scout === type.name) {
      marks.push('scout');
      left.scout = null;
    }
    if (heroOf(type)) marks.push('hero');
    if (!craft && megaOf(type)) marks.push('mega');
    const state = mark?.hold && !marks.includes('scout') ? 'held' : 'reserve';
    add(lines, [type.name, state, ...marks].join('|'), () => kindOf(type, craft, marks, { state }));
    n++;
  }
  return n;
}

/**
 * The whole list: { sides: [...] }, the viewer's own first. Its own side has `owners`, { kind: 'me' | 'player' | 'computer', pid, name,
 * avatar, faction, here, coming, lost, killed, hold, go }, each with lines { type, n, craft, fixed, marks, state, health }.
 *
 *   rows      the tally (battleTally on the host, ownTally on this page)      viewer    the player who looks
 *   watching  whether they only watch                                       marks     marksOf, of the viewer's side
 *   me        the ship or squadron they fly                                   unitAt    finds the unit of a number in `marks`
 */
export function rosterModel({ w, rows, viewer, watching = false, marks = [], me = null, unitAt = id => w.units.find(u => u.id === id) }) {
  const mine = watching ? -1 : w.teams.indexOf(viewer?.team),
    sides = [];
  const byPlayer = new Map();
  for (const e of w.units) {
    if (!(e.player?.id >= 0) || !(watching || e.player.team === viewer?.team) || !counts(e)) continue;
    if (watching && (e.cloaked || (e.hyper && !departureOf(e)))) continue; // (nobody is told of what isn't there to see)
    if (!byPlayer.has(e.player)) byPlayer.set(e.player, []);
    byPlayer.get(e.player).push(e);
  }
  w.teams.forEach((t, i) => {
    const row = rows?.[i] || null;
    if (i !== mine) {
      if (!row || !(row.ships || row.squads || row.coming || row.built || row.orbit)) return;
      const side = theirs(row, i);
      if (watching) {
        const f = field(w.players.filter(p => p.team === t).flatMap(p => byPlayer.get(p) || []));
        side.here = sorted(f.here);
      }
      sides.push(side);
      return;
    }
    const owners = [],
      side = { team: i, mine: true, faction: viewer.factionName, ships: 0, squads: 0, coming: 0, built: 0, names: [], yields: row?.yields };
    for (const p of w.players) {
      if (!(p.id >= 0) || p.team !== t) continue;
      const mark = marks.find(m => m.pid === p.id),
        kind = p === viewer ? 'me' : p.human && !mark?.computer ? 'player' : 'computer',
        f = field(byPlayer.get(p) || [], mark?.at === undefined ? null : unitAt(mark.at), p === viewer ? me : null),
        n = held(w, p) ? 0 : reserve(f.arriving, p, mark),
        lost = mark?.lost || 0;
      side.ships += f.ships;
      side.squads += f.squads;
      side.built += f.built;
      side.coming += n + [...f.arriving.values()].reduce((s, l) => s + (l.state === 'arriving' ? l.n : 0), 0);
      if (kind !== 'me' && !f.here.size && !f.arriving.size && !lost) continue;
      owners.push({
        kind,
        pid: p.id,
        name: mark?.name || (kind === 'computer' ? '' : p.name) || '',
        avatar: mark?.avatar || null,
        faction: p.factionName,
        here: sorted(f.here),
        coming: sorted(f.arriving),
        lost,
        killed: p.stats?.killed || 0,
        hold: !!mark?.hold,
        go: !!mark?.go
      });
    }
    const order = { me: 0, player: 1, computer: 2 };
    side.owners = owners.sort((a, b) => order[a.kind] - order[b.kind] || a.pid - b.pid);
    sides.unshift(side);
  });
  return { sides, watching };
}

/** The one line that stays on the screen, longest first: [[own side or not, text], ...] each. `craft`: how squadrons are counted. */
export function rosterLines(rows, mine, side, craft = 'craft') {
  if (!Array.isArray(rows)) return [];
  const on = rows
      .map((r, i) => ({ r, i }))
      .filter(({ r, i }) => i === mine || r.ships || r.squads || r.coming || r.built || r.orbit)
      .sort((a, b) => (b.i === mine) - (a.i === mine)),
    foes = on.filter(({ i }) => i !== mine),
    last =
      mine >= 0 && foes.length === 1 && !foes[0].r.ships && !foes[0].r.squads && !foes[0].r.coming && foes[0].r.built ? foes[0].r : null,
    name = ({ r, i }) => (i === mine ? 'Your side' : side(i, r.faction)),
    ends = r => (r.yields === undefined ? '' : r.yields ? `, gives up in ${r.yields} s` : ', gives up now'),
    say = (x, words) => {
      const { r } = x;
      if (r === last) return `Destroy ${r.built > r.names.length ? `the last ${r.built} structures` : r.names.join(', ')} to win`;
      const parts = [];
      if (words === 2) {
        parts.push(`${r.ships} ${r.ships === 1 ? 'ship' : 'ships'}`);
        if (r.squads) parts.push(`${r.squads} ${craft}`);
        if (r.coming) parts.push(`${r.coming} to come`);
        if (r.orbit) parts.push(`${r.orbit} in orbit for the next battle`);
        if (!r.ships && !r.squads && !r.coming && r.built) parts.push(`${r.built} ${r.built === 1 ? 'structure' : 'structures'}`);
        return `${name(x)} ${parts.join(', ')}${ends(r)}`;
      }
      return `${words ? name(x) + ' ' : ''}${r.ships}${r.coming ? ` (+${r.coming})` : ''}${ends(r)}`;
    };
  return [2, 1, 0].map(words => on.map(x => [x.i === mine, say(x, words)]));
}
