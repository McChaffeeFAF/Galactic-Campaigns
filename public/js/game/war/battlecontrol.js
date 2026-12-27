// Galactic War fork (GPL-3.0-or-later): who controls which ships in a war space battle (DESIGN.md §6 decision 122).
//
// A player controls only their own fleet's ships. In the local war sandbox that is the commander's fleet; the rest of
// their faction's side (the Global AI's fleets, the garrison, the station and its orbital structures, the planet's
// special weapons) fights under the battle AI beside them, and the player can't select or order it.
//
// It reuses the engine's mission-ally shape (linktactical.js ensureMissionPlayers): the rest of the side is a second,
// computer-run Player of the same faction on the same team. A non-human player gets a SkirmishAI on the page and on the
// battle thread, and selection, orders and direct control (V) already check `e.player === player`, so nothing in the
// input paths changes. The handoff marks each roster entry the player owns with a seat key (`control`); the battle
// set-up carries the seats as campaign.warControl = { team, seats: { [key]: player id }, ai: player id }.
//
// Only a war battle with a commander has warControl; every other battle is the engine's as before.
//
// A hosted war's battle can have several commanders, on any of its sides (battleseats.js). It carries warControls instead: a list
// with one entry for each faction that has seats, { team, faction, seats: { [commander's id]: player id }, ai: player id }.

import { commanderBattleData } from './commanderbattle.js';
import { controlsOf } from './commanders.js';
import { markScout } from './scout.js';
import { spacePop } from '../sim.js';
import { coopCap } from './coop.js';

const key = x => String(x || '').toUpperCase();

/** The seat key of the sandbox commander's ships (one seat; the war server will key one per player). */
export const COMMANDER_SEAT = 'commander';
/** The AI side's colour: the friendly AI fleets' dark green on the galaxy map (decision 103, commander.js). */
export const AI_ALLY_COLOR = '#1fbf40';

/**
 * Called on a space battle's setup as the galaxy hands it to the tactical game (galactic.js battleSetup). With a
 * commander on one side, tags the commander's ships with their seat and adds the computer player that runs the rest
 * of that side. Returns the setup.
 */
export function warBattleControl(game, setup) {
  const c = game.commander,
    cb = setup?.campaign;
  if (!c || game.net || setup.mode !== 'space' || !cb) return setup;
  const side = [cb.attacker, cb.defender].find(s => key(setup.teamFactions?.[s.team]) === key(c.faction));
  const seat = side ? setup.players.findIndex(p => p.human && p.team === side.team) : -1;
  if (seat < 0) return setup;
  for (const u of side.units) if (c.owns(u)) u.control = COMMANDER_SEAT;
  markScout(
    side.units.filter(u => u.control),
    c.state.scout
  );
  // the commander's hero, modules and aura ride the set-up as data (commanderbattle.js, decision 130)
  if (c.effects) {
    const fx = c.effects(),
      data = commanderBattleData(c, side.units, fx.hangar ? c.hangarFighter() : null);
    if (data) {
      // the seat rides along: a commander fighting alone has no warControl (no AI beside them) but keeps their kit
      cb.warCommander = { ...data, seat };
      // the flagship takes the field first (warSplit keeps roster order within the player's part)
      const at = side.units.findIndex(u => u.gid === data.gid);
      if (at >= 0) side.units[at].lead = true;
      if (at > 0) side.units.unshift(...side.units.splice(at, 1));
    }
  }
  const rest =
    side.units.some(u => u.control !== COMMANDER_SEAT && !u.faction) || // (an ally's ships are its own player's, multiside.js)
    (side === cb.defender && (!!side.station || !!side.orbital?.length)) ||
    (!!cb.planetWeapons?.length && key(cb.planetOwner) === key(c.faction));
  // In Space Battlefront the player's own unflown ships are run by a battle AI of theirs (main.js): it plays the same
  // campaign AI type as the side's AI, as the faction's skirmish Basic_AI would leave Remake's ships idle (decision 131)
  const type = warAIType(game, c.faction);
  if (type) setup.players[seat].warAIType = type;
  if (!rest) return setup;
  setup.players.push({
    human: false,
    team: side.team,
    auto: true,
    color: AI_ALLY_COLOR,
    difficulty: game.setup?.difficulty || 'medium',
    ...(type ? { aiPlayerType: type } : {})
  });
  cb.warControl = { team: side.team, seats: { [COMMANDER_SEAT]: seat }, ai: setup.players.length - 1 };
  return setup;
}

/**
 * The AI player type that runs the rest of a commander's side. The campaign's own type for the faction when it has
 * one (battleAIPlayerType). The war's player faction has none: its campaign gives it to the human (Remake's
 * GalacticConquest_Grand_Empire: Empire SandboxHuman), and the faction's skirmish Basic_AI then leads the battle
 * with no space combat goals, so the ships sit idle. Then it is the type the mod's other campaigns give the faction
 * most often (AI_Player_Control; Remake's Empire: CampaignAi), or null when none does.
 */
export function warAIType(game, faction) {
  const own = game.battleAIPlayerType?.(faction);
  if (own) return own;
  const counts = new Map();
  for (const c of game.data?.campaigns?.values?.() || [])
    for (const [f, type] of c.tuples?.('AI_Player_Control') || [])
      if (key(f) === key(faction) && type && !/human|^none$/i.test(type)) counts.set(type, (counts.get(type) || 0) + 1);
  let best = null;
  for (const [type, n] of counts) if (!best || n > counts.get(best)) best = type;
  return best;
}

/** The seats a player belongs with: its team's, and in a hosted war its faction's. */
const controlFor = (w, p) => {
  const t = w.teams.indexOf(p.team);
  return controlsOf(w).find(c => c.team === t && (!c.faction || key(c.faction) === key(p.factionName)));
};

/** The player a unit of team `t` (an index) fights under in a war battle (a roster entry; none for the station), or null. */
export function warPlayer(cb, teams, t, unit = null) {
  if (cb?.warControls) {
    const team = teams[t],
      own = unit?.control && cb.warControls.find(c => c.team === t && c.seats[unit.control] !== undefined),
      id = own ? own.seats[unit.control] : undefined;
    // (what no commander owns is the computer's, whoever else has a seat there)
    return team?.players.find(p => (own ? p.id === id : !p.human && key(p.factionName) === key(team.factionName))) || null;
  }
  const wc = cb?.warControl;
  if (!wc || t !== wc.team) return null;
  const id = unit?.control && wc.seats[unit.control] !== undefined ? wc.seats[unit.control] : wc.ai;
  return teams[t]?.players.find(p => p.id === id) || null;
}

/** The computer player of a war battle (the planet's special weapons and the station are its), or null. */
export function warAIPlayer(world, among = null) {
  if (world?.warControls) return among?.find(p => !p.human) || null;
  const wc = world?.warControl;
  return wc ? world.players.find(p => p.id === wc.ai) || null : null;
}

/** Whether `p` is a war battle's computer player (it never retreats the side: the player's retreat is theirs). */
export const isWarAI = (world, p) => !!p && controlsOf(world).some(c => c.ai === p.id);

/**
 * Splits a war side's roster (decision 329): every commander's fleet has the faction's cap to itself, and the computer's ships
 * share one of their own, however many fleets they come from. Each part keeps the engine's own split rules (splitForCap, passed
 * in as split(units, cap)); the commanders' parts go first, and their squadrons take turns, for
 * the fighter places the whole side shares.
 */
export function warSplit(roster, cap, split) {
  const parts = new Map(),
    rest = [],
    out = { field: [], waiting: [] };
  for (const u of roster)
    if (!u.control) rest.push(u);
    else if (parts.has(u.control)) parts.get(u.control).push(u);
    else parts.set(u.control, [u]);
  const add = (units, room) => {
    if (!units.length) return 0;
    const { field, waiting } = split(units, room);
    out.field.push(...field);
    out.waiting.push(...waiting);
    return field.reduce((n, u) => n + spacePop(u.type), 0);
  };
  if (parts.size < 2) for (const units of parts.values()) add(units, cap);
  else {
    const isSquadron = u => u.type.list('Squadron_Units').length > 0,
      queues = [...parts.values()].map(units => ({
        squadrons: units.filter(isSquadron),
        used: add(
          units.filter(u => !isSquadron(u)),
          cap
        )
      }));
    // (a cap of 0 means none: a full fleet passes the smallest cap instead)
    for (let i = 0; queues.some(q => i < q.squadrons.length); i++)
      for (const q of queues) if (q.squadrons[i]) q.used += add([q.squadrons[i]], cap > 0 ? Math.max(Number.EPSILON, cap - q.used) : cap);
  }
  add(rest, cap);
  return out;
}

/** Decision 364: the Vong's cap grows by `per` for each enemy commander in the battle, to `most`. */
export const SWARM = { faction: 'VONG', per: 150, most: 650 };
/**
 * A player's battle cap: `cap`, or more for the Vong's computer against commanders, and for that of a faction without players against
 * those of a crowded side (world.warCoop, coop.js). When one leaves, no ship of theirs has to.
 */
export function swarmCap(world, p, cap) {
  const swarm = key(p.factionName) === SWARM.faction,
    raised = q => !q.human && (world.warCoop?.shares[key(q.factionName)] > 0 || key(q.factionName) === SWARM.faction);
  if (!(cap > 0) || p.human || !(swarm || raised(p))) return cap;
  const controls = controlsOf(world),
    seated = q => {
      const its = controls.filter(c => Object.hasOwn(c, 'seats') && world.teams[c.team] === q.team);
      return !its.length || its.some(c => Object.values(c.seats).includes(q.id)); // (a spare seat is nobody's yet)
    };
  const against = world.players.filter(q => q.human && q.id >= 0 && q.team !== p.team && !q.warLeft && seated(q)),
    foes = against.length;
  if (!swarm)
    return coopCap(
      world.warCoop,
      p.factionName,
      cap,
      against.filter(q => key(q.factionName) === world.warCoop.against).length,
      world.players.filter(raised).length
    );
  return Math.max(cap, Math.min(SWARM.most, cap + SWARM.per * foes));
}

/** The population of ships that departed commanders had to leave behind: the computer's now, against its cap (battleseating.mjs). */
export function leftToComputer(world, p) {
  const wc = controlFor(world, p);
  if (!wc || p.id !== wc.ai) return 0;
  return world.players.reduce((n, q) => n + (q.warLeft && Object.values(wc.seats).includes(q.id) ? q.pop : 0), 0);
}
