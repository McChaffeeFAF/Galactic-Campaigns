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

import { commanderBattleData } from './commanderbattle.js';

const key = x => String(x || '').toUpperCase();
const pop = t => (t.has('Space_Override_Population_Value') ? t.num('Space_Override_Population_Value', 0) : t.num('Population_Value', 0));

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
  // the commander's hero, modules and aura ride the set-up as data (commanderbattle.js, decision 130)
  if (c.effects) {
    const fx = c.effects(),
      data = commanderBattleData(c, side.units, fx.hangar ? c.hangarFighter() : null);
    if (data) {
      // the seat rides along: a commander fighting alone has no warControl (no AI beside them) but keeps their kit
      cb.warCommander = { ...data, seat };
      // the flagship takes the field first (warSplit keeps roster order within the player's part)
      const at = side.units.findIndex(u => u.gid === data.gid);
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

/** The player a unit of team `t` (an index) fights under in a war battle (a roster entry; none for the station), or null. */
export function warPlayer(cb, teams, t, unit = null) {
  const wc = cb?.warControl;
  if (!wc || t !== wc.team) return null;
  const id = unit?.control && wc.seats[unit.control] !== undefined ? wc.seats[unit.control] : wc.ai;
  return teams[t]?.players.find(p => p.id === id) || null;
}

/** The computer player of a war battle (the planet's special weapons and the station are its), or null. */
export function warAIPlayer(world) {
  const wc = world?.warControl;
  return wc ? world.players.find(p => p.id === wc.ai) || null : null;
}

/** Whether `p` is a war battle's computer player (it never retreats the side: the player's retreat is theirs). */
export const isWarAI = (world, p) => !!world?.warControl && !!p && p.id === world.warControl.ai;

/**
 * Splits a war side's roster against the side's cap: the player's own ships take the field first, the AI's fill
 * what is left, and each group keeps the engine's own split rules (splitForCap, passed in as split(units, cap)).
 */
export function warSplit(roster, cap, split) {
  const mine = roster.filter(u => u.control),
    rest = roster.filter(u => !u.control);
  if (!mine.length || !rest.length) return split(roster, cap);
  const a = split(mine, cap),
    used = a.field.reduce((n, u) => n + pop(u.type), 0);
  // (a cap of 0 means none: a full side passes the smallest cap, so only free craft join the AI's field)
  const b = split(rest, cap > 0 ? Math.max(Number.EPSILON, cap - used) : cap);
  return { field: [...a.field, ...b.field], waiting: [...a.waiting, ...b.waiting] };
}

/**
 * The population a war side's player counts as fielded (sim.js popRoom): the side shares one cap, the faction's,
 * as one player had before. The AI also keeps room for the player's own waiting ships, so the player's fleet always
 * comes in first.
 */
export function warFielded(world, p, fielded) {
  const wc = world?.warControl;
  if (!wc || world.teams.indexOf(p.team) !== wc.team) return fielded;
  let n = 0;
  for (const q of p.team.players) if (q.id >= 0 && key(q.factionName) === key(p.factionName)) n += q.pop;
  if (p.id === wc.ai)
    for (const id of Object.values(wc.seats)) for (const t of world.players.find(q => q.id === id)?.reinforcements || []) n += pop(t);
  return n;
}
