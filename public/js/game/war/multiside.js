// Galactic War fork (GPL-3.0-or-later): every faction at the planet fights in a war battle (DESIGN.md §6, decision 128).
//
// Upstream's battles are two-sided: the attacker against the defender, and other owners' fleets in orbit sit it out.
// In a war battle every faction with ships or a station at the planet is in it, and the planet's owner where it has
// space defences:
//
// - the teams (warBattleTeams): team 0 is the attacker's, team 1 the defender's. A faction allied with one of them
//   (and not the other) joins that side. Every other faction hostile to anyone there is a team of its own, against
//   all; two such factions allied with each other share one. A faction at peace with everyone present stays out, and
//   so does one allied with both the attacker and the defender.
// - autoresolve (warMultiSpace, called from GalacticBattles.space): with more than two teams, or a team of several
//   factions, the battle is fought as rounds of the engine's own two-sided autoresolve, weakest first: the two
//   weakest teams fight, the winner goes on with its survivors against the next weakest, and so on, the strongest
//   fighting last. Every team fights at least once, so every team usually takes losses (the engine's own attrition can
//   leave a side unhurt), and the strongest usually holds the
//   orbit. (Strongest first was tried: there the weakest team met a beaten winner and took the planet unhurt, a
//   vulture's win.) In each round the planet's defender defends when it is in it, else the team that won the last
//   round. It draws from the battles' seeded galactic random, in a fixed order, so it is deterministic.
// - the tactical handoff (warMultiSides, from galactic.js battleSetup): each ally's ships join its side's roster
//   tagged with their faction, each other team is a campaign side of its own (campaign.warSides), and every faction
//   is a computer player on its team, run by the battle AI, unless it is the player's. Placement (campaignbattle.js)
//   puts each faction in its own entry area (war/entryareas.js), and the result applies to every faction's ships.
// - results (warRetreatLosers): every faction not on the winning team leaves the planet with what it has left, so the
//   orbit is the winner's, and the war's capture (war/capture.js) gives it the planet once its station is gone.
//
// Battles of two single factions go the engine's way as before; none of this runs outside a war galaxy.
import { db } from '../../gamedata.js';
import { enemy, relation, hidden } from '../galacticrelation.js';
import { shipOwner } from '../galacticowner.js';
import { resolveAutoBattle, autoCombatant } from '../galacticautoresolve.js';
import { killerHits } from './killerchance.js';
import { heroRosters } from './autoheroes.js';
import { reapRosters } from './reaper.js';
import { studyShares } from './study.js';
import { centerpointBattle } from './centerpoint.js';
import { warCraftAlone, warOnField, warReservesComing } from './arrivals.js';
import { sideHeld } from './scout.js';
import { keepAfterMultiSide } from './repairs.js';
import { isWarGalaxy } from './wargalaxy.js';
import { galacticBounty } from '../galacticbounty.js';
import { warAIType } from './battlecontrol.js';

const key = x => String(x || '').toUpperCase();
const live = f => f.units.some(u => !u.dead);
const raiding = f => f.units.length > 0 && f.units.every(u => u.raiding);

export { isWarGalaxy };

/** Hostile either way round (relations can be one-sided). */
export const hostile = (a, b) => key(a) !== key(b) && (enemy(a, b) || enemy(b, a));
/** Allied: the same faction, or allies either way round, and hostile neither way. */
export const allied = (a, b) => key(a) === key(b) || (!hostile(a, b) && (relation(a, b) === 0 || relation(b, a) === 0));

/** The planet's space special weapons (galactic.js battleSetup hands the same ones to the battle). */
export const planetWeapons = planet =>
  (planet?.groundStructures || []).filter(
    u => !u.dead && u.type?.bool?.('Is_Special_Weapon_In_Space') && u.type.num('Special_Weapon_Index', -1) >= 0
  );

/**
 * The factions at planet p, in a fixed order: the owners of ships in orbit (fleets in the galaxy's order, a ship a
 * script gave to another owner fighting for that owner), then the station's owner, then the planet's owner where it
 * has space defences (`weapons`, the tactical battle only: autoresolve has no roster for them).
 */
export function presentFactions(g, p, { weapons = false } = {}) {
  const planet = g.planets?.[p],
    out = [],
    add = f => f && !out.some(x => key(x) === key(f)) && out.push(f);
  for (const f of g.fleets || [])
    if (f.planet === p && !f.leg && live(f) && !hidden(f) && !raiding(f)) for (const u of f.units) if (!u.dead) add(shipOwner(u, f));
  if (planet?.station && (planet.spaceLevel || 0) > 0) add(planet.stationOwner || planet.owner);
  if (weapons && planet?.owner && planetWeapons(planet).length) add(planet.owner);
  return out;
}

/**
 * The teams of a war battle at p between `attacker` and `defender`: [{ lead, factions }], team 0 the attacker's and
 * team 1 the defender's, then the other teams in the order their factions are present. `present` overrides who is
 * there (tests); `weapons` counts the planet's owner by its space defences.
 */
export function warBattleTeams(g, p, attacker, defender, { weapons = false, present = null } = {}) {
  const teams = [
      { lead: attacker, factions: [attacker] },
      { lead: defender, factions: [defender] }
    ],
    others = (present || presentFactions(g, p, { weapons })).filter(f => key(f) !== key(attacker) && key(f) !== key(defender)),
    everyone = [attacker, defender, ...others];
  for (const f of others) {
    const a = allied(f, attacker),
      d = allied(f, defender);
    if (a && d) continue; // a friend of both fights neither
    if (a || d) {
      teams[a ? 0 : 1].factions.push(f);
      continue;
    }
    if (!everyone.some(x => hostile(f, x))) continue; // at peace with everyone there
    const mates = teams.slice(2).find(t => t.factions.every(x => allied(f, x)));
    if (mates) mates.factions.push(f);
    else teams.push({ lead: f, factions: [f] });
  }
  return teams;
}

/**
 * Decision 359: where a faction that comes to a running battle belongs, when the battle has the factions `known`: { beside } with one of
 * them it fights along with, or null for a team of its own. Null when it has no quarrel there, or is a friend of both sides.
 */
export function lateSide(g, zone, known, faction) {
  const team = warBattleTeams(g, zone.p, zone.attacker, zone.defender, { present: [...known, faction] }).find(t =>
    t.factions.some(f => key(f) === key(faction))
  );
  return team ? { beside: team.factions.find(f => known.some(k => key(k) === key(f))) || null } : null;
}

/** Whether a battle's teams are more than upstream's two single factions. */
export const isMultiSide = teams => !!teams && (teams.length > 2 || teams.some(t => t.factions.length > 1));

/** Every faction of a battle's teams. */
export const teamFactions = teams => teams.flatMap(t => t.factions);

// ---- autoresolve ------------------------------------------------------------------------------------------------

const strength = roster => roster.reduce((n, u) => n + (Math.max(0, u.power || 0) + Math.max(0, u.spawnPower || 0)) * (u.warDrain ?? 1), 0);

/**
 * Resolves rosters of several teams by rounds of resolveAutoBattle, weakest first (see the top of this file).
 * rosters: one list of combatants per team (autoCombatant rows); `defenderTeam` holds the orbit at the start.
 * Returns { winner (a team index), rounds: [{ a, d, winner }], lost: Set of combatants lost, stations: Map of a
 * station combatant to the type it ends as (absent: destroyed), beatenBy: Map of a team to the team that beat it,
 * superweaponDestroyed }. Deterministic for a seeded galacticRandom.
 */
export function resolveMultiSide(
  rosters,
  contrast,
  { defenderTeam = 1, galacticRandom, space = true, constants, humanBattle = false, killerHits: hits = null } = {}
) {
  const cur = rosters.map(r => r.slice()),
    origin = new Map(), // a combatant made for a downgraded station -> the roster's own
    lost = new Set(),
    stations = new Map(),
    beatenBy = new Map(),
    rounds = [];
  let superweaponDestroyed = false;
  for (const r of rosters) for (const u of r) if (u.station) stations.set(u, u.original);
  const base = u => origin.get(u) || u;
  const order = () =>
    cur
      .map((r, i) => ({ i, s: strength(r) }))
      .filter(x => cur[x.i].length && !beatenBy.has(x.i))
      .sort((x, y) => x.s - y.s || x.i - y.i)
      .map(x => x.i);
  let holder = -1;
  for (let left = order(); left.length > 1; left = order()) {
    // the last round's winner meets the weakest team left; the planet's defender defends, else that winner
    const pair = holder >= 0 && left.includes(holder) ? [holder, left.find(i => i !== holder)] : left.slice(0, 2),
      d = pair.includes(defenderTeam) ? defenderTeam : holder >= 0 && pair.includes(holder) ? holder : pair[1],
      a = pair.find(i => i !== d);
    const r = resolveAutoBattle(cur[a], cur[d], contrast, {
      space,
      galacticRandom,
      humanBattle,
      killerHits: hits,
      wholeStrike: true,
      ...(constants ? { constants } : {})
    });
    const won = r.winner === 0 ? a : d,
      beat = won === a ? d : a;
    rounds.push({ a, d, winner: won });
    if (r.superweaponDestroyed) superweaponDestroyed = true;
    for (const [t, res] of [
      [a, r.sides[0]],
      [d, r.sides[1]]
    ]) {
      const next = [];
      for (const u of cur[t]) {
        const own = base(u);
        if (!res.alive.has(u)) {
          lost.add(own);
          if (own.station) stations.delete(own);
          continue;
        }
        if (own.station) {
          const type = res.stations.get(u) || own.original;
          stations.set(own, type);
          if (type !== u.original) {
            // the next round fights the station as it is now
            const now = autoCombatant(type, own.owner, { station: true, tech: own.tech ?? -1 });
            origin.set(now, own);
            next.push(now);
            continue;
          }
        }
        next.push(u);
      }
      cur[t] = next;
    }
    beatenBy.set(beat, won);
    holder = won;
  }
  const standing = order();
  const winner = standing.length ? standing[0] : holder >= 0 ? holder : defenderTeam;
  return { winner, rounds, lost, stations, beatenBy, superweaponDestroyed };
}

/**
 * The result as the engine's own two-sided resolve gives it, for whoever reads one (the results window): the attacker's team
 * against everybody else, and `winner` 0 or 1 for the two principals' teams (2 when a third team won, which is neither).
 */
export function asTwoSided(rosters, result, [attackerTeam, defenderTeam]) {
  const sides = [rosters[attackerTeam] || [], rosters.flatMap((r, i) => (i === attackerTeam ? [] : r))];
  return {
    sides,
    result: {
      winner: [attackerTeam, defenderTeam, result.winner].indexOf(result.winner),
      superweaponDestroyed: result.superweaponDestroyed,
      sides: sides.map(r => ({
        alive: new Set(r.filter(u => !result.lost.has(u))),
        stations: new Map(r.filter(u => result.stations.has(u)).map(u => [u, result.stations.get(u)]))
      }))
    }
  };
}

/**
 * GalacticBattles.space's war hook: resolves a war battle at p with every faction there. Returns the history row, or
 * undefined for a battle that is upstream's two single factions (or not in a war galaxy), which the engine resolves.
 */
export function warMultiSpace(battles, p, attacker, defender) {
  const game = battles.game,
    g = game.galaxy;
  if (!isWarGalaxy(g)) return undefined;
  const planet = g.planets[p];
  if (!planet) return undefined;
  const all = warBattleTeams(g, p, attacker, defender);
  if (!isMultiSide(all)) return undefined;
  // each team's roster, its lead first (autoresolve reads a side's faction from its first combatant)
  const teams = [],
    rosters = [];
  for (const t of all) {
    const roster = t.factions.flatMap(f => battles.roster(p, f, true));
    if (!roster.length) continue;
    teams.push(t);
    rosters.push(roster);
  }
  if (teams.length < 2) return undefined;
  if (teams.length === 2 && teams.every(t => t.factions.length === 1)) return undefined;
  const factions = teamFactions(teams),
    defenderTeam = teams.findIndex(t => t === all[1]),
    time = g.time;
  game.ai?.plans?.conflict?.(planet, factions, true, true);
  game.story?.scoringCall?.('Reset_Tactical_Stats');
  const context = game.story?.battleContext?.(planet, [attacker, defender], factions) ?? null;
  reapRosters(game.ai, rosters);
  heroRosters(rosters, game.galaxy.warRaider, studyShares(game.ai?.study));
  const result = resolveMultiSide(rosters, game.ai?.plans?.autoContrast, {
    defenderTeam: defenderTeam >= 0 ? defenderTeam : 1,
    galacticRandom: battles.galacticRandom,
    humanBattle: factions.some(f => game.isHuman?.(f)),
    killerHits: killerHits(game, p, battles.galacticRandom)
  });
  planet.lastSpaceConflict = time;
  for (const f of factions) {
    const player = g.players.find(x => key(x.faction) === key(f));
    if (player) player[teams[defenderTeam]?.factions.includes(f) ? 'lastSpaceDefense' : 'lastSpaceAttack'] = time;
  }
  const teamOf = new Map();
  rosters.forEach((r, t) => r.forEach(u => teamOf.set(u, t)));
  const killer = u => teams[result.beatenBy.get(teamOf.get(u)) ?? result.winner]?.lead ?? null;
  const deaths = fn => (game.story?.deaths ? game.story.deaths(fn) : fn());
  deaths(() => {
    for (const r of rosters)
      for (const u of r) {
        if (u.station) {
          const type = result.stations.get(u) || null;
          if (!type && planet.station && game.story)
            galacticBounty(game, { type: planet.station }, planet, planet.stationOwner || planet.owner, killer(u));
          game.story?.stationChanged(planet, planet.station, type, killer(u));
          planet.station = type;
          planet.spaceLevel = type?.num('Base_Level', 0) || 0;
          if (!type) {
            planet.stationOwner = null;
            for (const record of planet.orbitalStructures) {
              game.story?.combatDeath(record, planet, record.owner, killer(u));
              record.dead = true;
            }
          }
        } else if (result.lost.has(u)) {
          game.story?.combatDeath(u.record, planet, u.owner, killer(u));
          u.record.dead = true;
        }
      }
  });
  keepAfterMultiSide(rosters, result.lost, game.shipRules); // decision 369
  const fought = new Set(factions.map(key));
  for (const fleet of g.fleets)
    if (fleet.planet === p && !fleet.leg) {
      fleet.units = fleet.units.filter(u => !u.dead);
      if (!fleet.units.length || !fought.has(key(fleet.owner))) continue;
      fleet.path = [];
      fleet.dest = -1;
    }
  g.fleets = g.fleets.filter(f => f.units.length);
  planet.orbitalStructures = planet.orbitalStructures.filter(u => !u.dead);
  // every team but the winner leaves with what it has left
  teams.forEach((t, i) => {
    if (i !== result.winner) for (const f of t.factions) battles.retreat(p, f);
  });
  const winnerTeam = teams[result.winner],
    row = {
      time,
      planet: p,
      attacker,
      defender,
      mode: 'space',
      winner: winnerTeam === all[0] ? 'attacker' : 'defender',
      before: rosters.map(r => r.length),
      after: rosters.map(r => r.filter(u => !result.lost.has(u) && (!u.station || result.stations.has(u))).length),
      // Galactic War fork: the teams, their factions and the winning team (decision 128)
      teams: teams.map(t => t.factions.slice()),
      winnerTeam: result.winner,
      winnerFaction: winnerTeam.lead
    };
  battles.history.push(row);
  if (battles.history.length > 100) battles.history.shift();
  battles.last = {
    ...asTwoSided(
      rosters,
      result,
      [all[0], all[1]].map(t => teams.indexOf(t))
    ),
    row,
    planet: p,
    space: true
  };
  battles.changed();
  // the story hears the battle between its two principals: the attacker won if its team did. A third team that beat them both
  // is heard in the attacker's place, or the defender would be credited with a battle it lost
  const third = winnerTeam !== all[0] && winnerTeam !== all[1],
    two = [rosters[third ? result.winner : teams.indexOf(all[0])] || [], rosters[defenderTeam] || []];
  game.story?.battleFinished(
    planet,
    [third ? winnerTeam.lead : attacker, defender],
    two,
    third || row.winner === 'attacker' ? 0 : 1,
    true,
    context
  );
  game.ai?.battleAlso?.(
    teams.map(t => t.factions),
    winnerTeam.lead,
    [third ? winnerTeam.lead : attacker, defender]
  );
  game.ai?.plans?.conflict?.(planet, factions, true, false);
  if (result.superweaponDestroyed) game.victory?.declareCondition?.(3, winnerTeam.lead, 5);
  centerpointBattle(game, p);
  return row;
}

// ---- the tactical handoff ---------------------------------------------------------------------------------------

const SIDE_COLORS = ['#e0a020', '#a040e0', '#20c0c0', '#e060a0', '#a0a0a0'];
const ALLY_COLORS = ['#1fbf40', '#80d030', '#30c090'];

/**
 * galactic.js battleSetup's war hook: adds every other faction at the planet to a space battle's setup. `units(owner)`
 * is battleSetup's own roster maker. Allies' ships join their side's roster tagged with `faction`; each other team
 * becomes campaign.warSides[] = { team, faction, factions, units } with its lead in setup.teamFactions; every added
 * faction gets a computer player on its team. campaign.warFactions lists every faction in the battle. A battle of
 * two single factions (or any battle outside a war galaxy, or a multiplayer one) is returned unchanged.
 */
export function warMultiSides(game, setup, units) {
  const g = game.galaxy,
    b = game.battle,
    cb = setup?.campaign;
  if (!isWarGalaxy(g) || game.net || setup.mode !== 'space' || !cb || !b) return setup;
  const planet = g.planets[b.p],
    weapons = planetWeapons(planet).length > 0 ? planet.owner : null,
    all = warBattleTeams(g, b.p, b.attacker, b.defender, { weapons: true });
  if (!isMultiSide(all)) return setup;
  const roster = f => units(f).map(u => ({ ...u, faction: f }));
  const added = [],
    player = (f, team, color) => {
      const type = warAIType(game, f);
      setup.players.push({
        human: false,
        team,
        auto: true,
        color,
        difficulty: game.setup?.difficulty || 'medium',
        faction: f,
        ...(type ? { aiPlayerType: type } : {})
      });
      added.push(f);
    };
  // the allies of the attacker and the defender: their ships on their side, each its own player
  let ally = 0;
  for (const [t, side] of [
    [0, cb.attacker],
    [1, cb.defender]
  ])
    for (const f of all[t].factions.slice(1)) {
      const list = roster(f);
      // a planet owner with only its defences joins with them (superweapon.js gives its weapons to its player)
      if (!list.length && key(f) !== key(weapons)) continue;
      side.units.push(...list);
      player(f, side.team, ALLY_COLORS[ally++ % ALLY_COLORS.length]);
    }
  // the other teams: a campaign side each
  const sides = [];
  for (const t of all.slice(2)) {
    const lists = t.factions.map(f => [f, roster(f)]).filter(([, l]) => l.length);
    // a team of only a planet's defences stays the engine's map-side team (superweapon.js placeCampaignSpecialWeapons)
    if (!lists.length) continue;
    const team = setup.teamFactions.length,
      lead = lists[0][0];
    setup.teamFactions.push(lead);
    // the lead's own ships carry no faction tag, as the attacker's and the defender's don't
    sides.push({
      team,
      faction: lead,
      factions: lists.map(([f]) => f),
      units: lists.flatMap(([f, l]) => (f === lead ? l.map(({ faction, ...u }) => u) : l))
    });
    for (const [f] of lists) player(f, team, SIDE_COLORS[(team - 2) % SIDE_COLORS.length]);
  }
  if (!added.length) return setup;
  if (sides.length) cb.warSides = sides;
  cb.warFactions = [b.attacker, b.defender, ...added];
  return setup;
}

/** The player a roster entry of an added faction fights under (campaignbattle.js owner), or null. */
export function warSidePlayer(team, u) {
  if (!team || !u?.faction || u.control) return null; // (a commander's ship is their own player's, battlecontrol.js warPlayer)
  const f = u.faction;
  return team.players.find(p => p.id >= 0 && !p.human && key(p.factionName) === key(f)) || null;
}

/** The parts of a campaign side to place, each where its faction enters: [{ at, units }] (campaignbattle.js). */
export function warSideParts(s, areas, at) {
  const groups = new Map();
  for (const u of s.units) {
    const f = key(u.faction);
    if (!groups.has(f)) groups.set(f, []);
    groups.get(f).push(u);
  }
  // a side of one faction, its own: placed as upstream places it
  if (groups.size <= 1 && groups.has('')) return [{ at, units: s.units }];
  return [...groups].map(([f, list]) => {
    const a = f && areas?.find(x => x.team === s.team && x.faction === f);
    return { at: a ? { x: a.x, y: a.y, heading: a.heading } : at, units: list };
  });
}

/**
 * The anchors (campaignbattle.js book.anchors) of the added sides, by team: where each one's reserves are called in
 * (spacefleet.js ConquestFleet.fill) and the camera starts, looking toward its nearest enemy's area, else the defender.
 * `own` gives a side's own area.
 */
export function warAnchors(cb, areas, own, defender) {
  const out = {};
  for (const s of cb.warSides || []) {
    const at = own(s);
    if (!at) continue;
    let toward = defender,
      best = Infinity;
    for (const a of areas) {
      const d = Math.hypot(a.x - at.x, a.y - at.y);
      if (a.team !== s.team && d < best) {
        best = d;
        toward = a;
      }
    }
    out[s.team] = { ...at, toward: { x: toward.x, y: toward.y } };
  }
  return out;
}

/** The team of each added side's roster entry, by gid (campaignbattle.js battleResult), or null without any. */
export function warGidTeams(cb) {
  if (!cb?.warSides?.length) return null;
  const m = new Map();
  for (const s of cb.warSides) for (const u of s.units) m.set(u.gid, s.team);
  return m;
}

/** The teams a battle result's waiting reserves are matched in: the attacker's, the defender's and the added ones. */
export const warResultTeams = cb => [cb.attacker.team, cb.defender.team, ...(cb.warSides || []).map(s => s.team)];

/** What a war battle of several factions adds to its result (campaignbattle.js battleResult). */
export function warResultFields(cb, winnerTeam, w) {
  if (!cb?.warFactions) return {};
  const teams = [cb.attacker, cb.defender, ...(cb.warSides || [])].map(s => ({
    team: s.team,
    factions: [
      ...new Set(
        [
          s === cb.attacker ? cb.warFactions[0] : s === cb.defender ? cb.warFactions[1] : s.faction,
          ...s.units.map(u => u.faction).filter(Boolean)
        ].map(String)
      )
    ]
  }));
  // a faction whose only part is its planet's defences fights for its player's team
  for (const p of w?.players || [])
    if (p.id >= 0 && !p.team?.mapSide) {
      const t = teams.find(x => x.team === w.teams.indexOf(p.team)),
        f = cb.warFactions.find(x => key(x) === key(p.factionName));
      if (t && f && !t.factions.some(x => key(x) === key(f))) t.factions.push(f);
    }
  const won = teams.find(t => t.team === winnerTeam);
  return { warFactions: cb.warFactions.slice(), warTeams: teams, warWinner: won?.factions[0] ?? null };
}

/**
 * The two sides of a fought battle for those who know only two, and which of them won: its attacker and defender, or the winner and
 * the defender when a third team beat them both (as after an autoresolve, above). `winner` is right for the first case.
 */
export function foughtBetween(r, winner) {
  const team = f => r.warTeams?.find(t => t.factions.some(x => key(x) === key(f))),
    won = r.warWinner && team(r.warWinner);
  return won && r.sides && won !== team(r.sides[0]) && won !== team(r.sides[1]) ? [[r.warWinner, r.sides[1]], 0] : [r.sides, winner];
}

/** Who fought a battle of the history's, and who won it: { sides: [faction], won: faction or null } (war/warseats.mjs). */
export function whoFought(row) {
  if (!row?.attacker) return null;
  const sides = row.warTeams?.length ? row.warTeams.flatMap(t => t.factions) : [row.attacker, row.defender],
    won = row.warWinner ?? { attacker: row.attacker, defender: row.defender }[row.winner] ?? null;
  return { sides: [...new Set(sides)], won };
}

/** Decision 372: how a battle a player of `faction` fought at planet p ended, from its result, once the galaxy has it. */
export function battleAftermath(g, p, faction, r, taker = null) {
  const sides = r.warTeams?.length ? r.warTeams.map(t => t.factions) : (r.sides || []).map(f => [f]),
    winner = r.warWinner ?? r.sides?.[r.winner === 'attacker' ? 0 : 1] ?? null,
    won = !!winner && (sides.find(t => t.some(f => key(f) === key(winner))) || [winner]).some(f => key(f) === key(faction)),
    planet = g.planets[p],
    out = (state, by = null) => ({ won, winner, state, by });
  const foe = won && presentFactions(g, p).find(f => hostile(f, faction) && live({ units: g.fleets.filter(x => x.planet === p && !x.leg && key(x.owner) === key(f)).flatMap(x => x.units) })); // prettier-ignore
  if (foe) return out('again', foe);
  if (key(planet.owner) === key(faction)) return out('yours');
  if (won && taker && key(taker) === key(faction)) return out('soon');
  if (won && planet.station && (planet.spaceLevel || 0) > 0) return out('station', planet.stationOwner || planet.owner);
  return out('held', planet.owner);
}

/** What a player is told of a battle of theirs that is over, worked out without them when it says `who` fought: `had` ships of theirs, `left` of them now. `side`: a name's words. */
export function foughtText(at, had, left, who, side, after = null) {
  const ships = n => `${n} ${n === 1 ? 'ship' : 'ships'}`,
    names = (who?.sides || []).map(side),
    list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)} fought. ` : '',
    won = who?.won ? `Winner: ${side(who.won)}. ` : '';
  // decision 429: their fleet is lost, and the others fight on
  if (after?.fell) return `Your fleet is lost at ${at}: ${had === 1 ? 'your ship' : `all ${ships(had)}`}. The battle goes on without you.`;
  // decision 372: a battle they commanded: who won it, and what becomes of the world
  if (after) {
    const by = after.by ? side(after.by) : '',
      then =
        {
          yours: after.won ? `${at} is yours.` : `The world itself is still your side’s.`,
          soon: `${at} is about to change hands to your side.`,
          again: `More ships of ${by} are in orbit there: a new battle against them waits.`,
          station: `${at} still belongs to ${by}: its space station stands.`,
          held: `${at} belongs to ${by}.`
        }[after.state] || '';
    return `${after.won ? `Victory at ${at}!` : after.winner ? `Defeat at ${at}. Winner: ${side(after.winner)}.` : `Your battle at ${at} is over.`} ${!had ? '' : left ? `You have ${left} of ${ships(had)} left. ` : `Your ${ships(had)} there ${had === 1 ? 'was' : 'were'} lost. `}${then}`.trim(); // (had 0: they were told of their ships before)
  }
  return `${who ? `The battle at ${at} was settled without your orders.` : `Your battle at ${at} is over.`} ${list}${won}${left ? `You have ${left} of ${ships(had)} left.` : `Your ${ships(had)} there ${had === 1 ? 'was' : 'were'} lost.`}`;
}

/**
 * campaignCheck's war hook for a battle of three or more teams: it ends only when one team is left standing (a side
 * whose station a rule makes retreat counts as beaten). Returns true when it handled the check.
 */
export function warCampaignCheck(game, sideBeaten) {
  const w = game.world,
    cb = game.setup.campaign;
  if (!cb?.warSides?.length) return false;
  const station = game.campaignBook?.station,
    stationLost = db.constants.bool('Space_Station_Destruction_Forces_Retreat') && station && station.dead;
  const standing = [cb.attacker, cb.defender, ...cb.warSides].filter(s => {
    if (s === cb.defender && stationLost) return false;
    const team = w.teams[s.team];
    if (warCraftAlone(w, team)) return false; // decision 376
    if (!sideBeaten(w, team)) {
      warOnField(w, team);
      return true;
    }
    if (w.conquestFleet) {
      w.conquestFleet.fill(team, game.campaignBook.anchors?.[s.team]);
      return !sideBeaten(w, team) || warReservesComing(w, team);
    }
    return sideHeld(w, team); // (an RTS battle: its commander's fleet is still outside)
  });
  if (standing.length > 1) return true;
  game.tacticalVictory.request(w.teams[(standing[0] || cb.defender).team], 11, 210);
  return true;
}

/** applyResult's war hook: every faction not on the winning team leaves the planet. Returns the factions sent. */
export function warRetreatLosers(game, r) {
  if (!r?.warTeams) return null;
  const winner = r.warTeams.find(t => t.factions.some(f => key(f) === key(r.warWinner))),
    gone = [];
  for (const t of r.warTeams)
    if (t !== winner)
      for (const f of t.factions) {
        game.battles?.retreat(r.planet, f);
        gone.push(f);
      }
  return gone;
}
