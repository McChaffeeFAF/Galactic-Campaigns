// Galactic War fork (GPL-3.0-or-later): conflict zones in the local war sandbox (DESIGN.md §2, §4.2).
//
// In the sandbox the Global AI runs every side and g.humans is empty, so every battle the commander's fleet is not in
// is a computer battle. Here those are held as conflict zones (conflictzones.js) instead of being autoresolved at once,
// the player's own faction's AI fleets' battles included. A zone waits AI_BATTLE_HOLD_SECONDS; the galaxy keeps
// running and nothing is simulated meanwhile. When the commander's fleet reaches a zone's planet before the timer runs
// out, and its faction is one of the two sides, the player joins: the battle opens through the engine's own battle
// prompt with both sides' forces, as the commander's battles always have, and the zone closes. A zone nobody joins is
// autoresolved when its timer runs out.
//
// The zones ride in the galaxy snapshot as plain data (g.warSandbox.zones), so saves and tactical battles keep them.
import { db } from '../../gamedata.js';
import { conflictAt } from '../galacticrelation.js';
import { fontFamily } from '../../fonts.js';
import { CLAIM_HOLD, claimLeft } from './capture.js';
import { ConflictZones } from './conflictzones.js';
import { clock, drawRing, sideRgb } from './mapring.js';
import { hostile } from './multiside.js';
import { eventCountdowns } from './wareventmap.js';

const key = x => String(x || '').toUpperCase();

/**
 * The side of a zone the commander's faction fights on, or null: one of its two sides, or (decision 128,
 * war/multiside.js) a faction in any of the teams the zone holds.
 */
export const commanderSide = (commander, zone) =>
  !commander ? null : [zone.attacker, zone.defender, ...(zone.sides || []).flat()].find(f => key(f) === key(commander.faction)) || null;

/**
 * The two sides the commander's battle at a zone opens with: the zone's own when the commander's faction is one of
 * them, else the commander's faction against the first hostile team's lead (its allies and everyone else at the
 * planet join in battleSetup, war/multiside.js).
 */
export function commanderPair(commander, zone) {
  const me = key(commander.faction);
  if (key(zone.attacker) === me || key(zone.defender) === me) return [zone.attacker, zone.defender];
  const mine = (zone.sides || []).find(t => t.some(f => key(f) === me)) || [];
  // an ally on a principal's team opens against the other principal
  if (mine.some(f => key(f) === key(zone.attacker))) return [commander.faction, zone.defender];
  if (mine.some(f => key(f) === key(zone.defender))) return [commander.faction, zone.attacker];
  const foe = [zone.defender, zone.attacker, ...(zone.sides || []).filter(t => t !== mine).map(t => t[0])].find(
    f => f && !mine.some(x => key(x) === key(f)) && hostile(commander.faction, f)
  );
  return foe ? [commander.faction, foe] : [zone.attacker, zone.defender];
}

/** Whether the commander's fleet is in orbit at a zone it can join. */
const present = (game, zone) => {
  const c = game.commander,
    side = commanderSide(c, zone);
  return !!side && c.fightsAt(zone.p, side);
};

/**
 * Installs the sandbox's conflict zones on game.battles (after it is made and restored) and returns them; the Global
 * AI (fighting.js, leaders.js) and captures (capture.js) read them as game.warZones, as on the server.
 */
export function installSandboxZones(game, { holdSeconds } = {}) {
  const g = game.galaxy,
    battles = game.battles,
    zones = new ConflictZones(game, { holdSeconds, conflictAt });
  zones.restore(g.warSandbox.zones);
  const save = () => (g.warSandbox.zones = zones.snapshot());
  const inner = battles.update;
  battles.update = (...a) => {
    const live = !game.paused && !game.battle;
    if (live) joinZones(game, zones, !game.busy);
    const out = inner(...a);
    if (live && !game.battle) zones.tick();
    save();
    return out;
  };
  game.warZones = zones;
  save();
  return zones;
}

/**
 * The commander joins the zones its fleet is at. A zone whose battle can't open yet (another battle prompt is up)
 * is kept with the commander in it, so its timer doesn't autoresolve it under the player's fleet.
 */
export function joinZones(game, zones, canOpen = true) {
  const battles = game.battles;
  for (const zone of [...zones.zones.values()]) {
    if (zone.running) continue; // it is being fought (runningbattles.js)
    if (!present(game, zone) || !zones.stillContested(zone)) {
      if (zone.players.length) zone.players = [];
      continue;
    }
    if (canOpen && !game.busy && battles.engage(zone.p, ...commanderPair(game.commander, zone))) {
      zones.join(zone);
      // the arrival that brought the fleet here would open the same battle again
      battles.dirty.delete(zone.p);
      battles.attackers.delete(zone.p);
      continue;
    }
    if (!zone.players.includes('commander')) zone.players = ['commander'];
  }
}

// ---- the galaxy map ---------------------------------------------------------------------------------------------

const JOINABLE = '255,74,58',
  OTHER = '255,176,64';

/** Draws a zone's marker at planet i on the names overlay: a pulsing ring and the time left (galactic.js drawNames). */
export function drawZoneMark(game, ctx, i, point, ui, ratio) {
  const zones = game.warZones;
  if (!zones?.zones.size) return;
  const now = game.galaxy.time;
  let left = Infinity,
    fought = false,
    joinable = false;
  for (const z of zones.zones.values())
    if (z.p === i) {
      left = Math.min(left, z.until - now);
      fought ||= !!z.running; // (in a hosted war: its time doesn't run out)
      joinable ||= !!commanderSide(game.commander, z);
    }
  if (left === Infinity) return;
  const rgb = joinable ? JOINABLE : OTHER,
    cx = point.x * ratio,
    cy = point.y * ratio,
    pulse = 0.55 + 0.45 * Math.sin(performance.now() / 180);
  ctx.save();
  ctx.strokeStyle = `rgba(${rgb},${pulse})`;
  ctx.lineWidth = 2.5 * ui;
  ctx.beginPath();
  ctx.arc(cx, cy, 26 * ui, 0, Math.PI * 2);
  ctx.stroke();
  const text = fought ? 'Fighting' : clock(left);
  ctx.font = `bold ${11 * 1.6 * ui}px ${fontFamily('EmpireAtWar-Medium')}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 3 * ui;
  ctx.strokeStyle = '#000';
  ctx.strokeText(text, cx, cy + 28 * ui);
  ctx.fillStyle = `rgb(${rgb})`;
  ctx.fillText(text, cx, cy + 28 * ui);
  // who is on their way out of it: they stay in the battle until they have jumped (decision 355)
  const going = (game.galaxy.warLeaving || []).filter(p => p.leaving === i).map(p => p.name || 'Commander');
  if (going.length) {
    const line = 'Retreating: ' + going.join(', ');
    ctx.font = `bold ${11 * 1.2 * ui}px ${fontFamily('EmpireAtWar-Medium')}`;
    ctx.strokeText(line, cx, cy + 47 * ui);
    ctx.fillStyle = '#ffd27a';
    ctx.fillText(line, cx, cy + 47 * ui);
  }
  ctx.restore();
}

/** Decision 443: a world being claimed, for everyone to see: a ring that closes in the claiming side's colour, and the time left. */
export function drawClaimMark(game, ctx, i, point, ui, ratio) {
  const g = game.galaxy,
    planet = g.planets[i],
    left = claimLeft(g, planet);
  if (left === null || game.warZones?.at(i)) return;
  drawRing(ctx, point, ui, ratio, {
    color: sideRgb(game, planet.warClaim.by),
    done: 1 - left / CLAIM_HOLD,
    text: 'Claim ' + clock(left)
  });
}

/**
 * How far down the page the story's text reaches (subtitles, superweapon warnings: galacticscreentext.js), 0 without any. The
 * countdown list and the box about battles have the same corner, and make room for it (decision 341).
 */
export function storyTextBottom({ screenText }) {
  const rows = screenText?.root && !screenText.root.hidden ? screenText.rows.length : 0;
  if (!rows) return 0;
  // (a battle's page moves the lines down, below its row of heroes: battlenews.js)
  const key = [rows, innerWidth, innerHeight, screenText.root.style?.transform].join();
  if (screenText.warKey !== key) {
    screenText.warKey = key;
    screenText.warBottom = Math.max(...screenText.rows.map(r => r.el.getBoundingClientRect().bottom)) + 8;
  }
  return screenText.warBottom;
}

/** Where the three fleet panes of an open planet end, their names included, in px; 0 on the map. */
export function fleetPanesBottom({ overview }) {
  if (!overview?.root || overview.root.hidden) return 0;
  return Math.max(0, ...overview.fleets.map(f => f.label?.getBoundingClientRect().bottom || 0)) + 6;
}

/** Worlds the commander's side is losing to a claim, and the one their own fleet is claiming (decision 443). */
function claimCountdowns(game) {
  const g = game.galaxy,
    c = game.commander,
    me = key(c.faction),
    at = c.fleet?.()?.planet;
  return g.planets
    .filter(p => p.warClaim && !game.warZones?.at(p.index) && (key(p.owner) === me || (key(p.warClaim.by) === me && p.index === at)))
    .sort((a, b) => a.warClaim.since - b.warClaim.since)
    .map(p => ({
      text: `${key(p.owner) === me ? 'Losing' : 'Claiming'} ${db.t(p.type?.str('Text_ID')) || p.name || '?'} ${clock(claimLeft(g, p))}`,
      color: key(p.owner) === me ? `rgb(${JOINABLE})` : '#9fe8a0'
    }));
}

/** The corner countdown list's rows (galactic.js drawCountdowns): the zones the commander can join, soonest first, then claims, then the war's events. */
export function zoneCountdowns(game, max = 5) {
  if (!game.commander) return [];
  const zones = game.warZones,
    g = game.galaxy;
  return [...battleCountdowns(game, zones, g, max), ...claimCountdowns(game).slice(0, max), ...eventCountdowns(game)];
}
function battleCountdowns(game, zones, g, max) {
  if (!zones?.zones.size) return [];
  return [...zones.zones.values()]
    .filter(z => commanderSide(game.commander, z))
    .sort((a, b) => a.until - b.until)
    .slice(0, max)
    .map(z => {
      const p = g.planets[z.p];
      return {
        text:
          'Battle at ' +
          (db.t(p?.type?.str('Text_ID')) || p?.name || '?') +
          (z.running ? ' is being fought' : ' ' + clock(z.until - g.time)),
        color: `rgb(${JOINABLE})`
      };
    });
}
