// Galactic War fork (GPL-3.0-or-later): Centerpoint Station as players see it (DESIGN.md §6 decision 262): what is announced, its
// mark at Corellia and the ring round a world whose lanes it has closed, and the station in the sky of a battle over Corellia.
import { db } from '../../gamedata.js';
import { CENTERPOINT as C, centerpointCondition, centerpointRisk, centerpointSite, isCenterpointSite } from './centerpoint.js';
import { isWarBattle } from './battlemap.js';
import { isWarGalaxy } from './wargalaxy.js';
import { STATION } from './heroshipdata.js';
import { figure } from './warcards.js';

const key = x => String(x || '').toUpperCase();
const nameOf = p => db.t(p.type.str('Text_ID')) || p.name;
const sideOf = f => db.t(db.faction(f)?.str('Text_ID')) || f;

/** What is said about it: { text, flash, sound }. */
export function centerpointText(game, what, planet, { by, owner, seconds, ships = 0, risk = 0 } = {}) {
  const at = nameOf(planet),
    fleet = game.commander?.fleet?.(),
    // the commander's own fleet is the one aimed at
    mine = !!fleet && !fleet.leg && fleet.planet === planet.index && key(fleet.owner) === key(owner);
  switch (what) {
    case 'active':
      return {
        text: `Centerpoint Station has come to life at ${at} (${sideOf(by)}). Whoever holds ${at} can seize a distant fleet with it, or close every lane to a world. Battles there may damage it.`,
        flash: 'note',
        sound: 'War_Centerpoint_Wake'
      };
    case 'aim':
      return {
        text: mine
          ? `Centerpoint Station is about to seize your fleet at ${at}. Leave within ${seconds} seconds, or it takes you to Corellia.`
          : `Centerpoint Station (${sideOf(by)}) is aimed at the fleet at ${at} (${sideOf(owner)}). It fires in ${seconds} seconds. Ships that leave are safe.`,
        flash: 'warn',
        sound: 'War_Centerpoint_Aim'
      };
    case 'seized':
      return {
        text: `Centerpoint Station has pulled the fleet at ${at} (${sideOf(owner)}) to Corellia: ${ships === 1 ? 'one ship' : ships + ' ships'}.`,
        sound: 'War_Centerpoint_Fire'
      };
    case 'missed':
      return { text: `Centerpoint Station has fired on ${at} and seized nothing.` };
    case 'foiled':
      return { text: `Centerpoint Station will not fire on ${at}: Corellia has changed hands.` };
    case 'sealed':
      return {
        text: `Centerpoint Station (${sideOf(by)}) has closed every lane to ${at} for ${Math.round(seconds / 60)} minutes.`,
        flash: 'warn',
        sound: 'War_Centerpoint_Fire'
      };
    case 'open':
      return { text: `The lanes to ${at} are open again.` };
    case 'shaken':
      return {
        text: `Centerpoint Station has come through the battle at ${at}. The next one has a ${Math.round(risk * 100)}% chance of damaging it.`
      };
    case 'broken':
      return {
        text: `The battle at ${at} has damaged Centerpoint Station. It has gone dark.`,
        flash: 'warn',
        sound: 'War_Centerpoint_Broken'
      };
    case 'repairing':
      return { text: `Work has begun on Centerpoint Station (${sideOf(by)}).` };
    case 'repaired':
      return {
        text: `Centerpoint Station has been repaired (${sideOf(by)}). It works again.`,
        flash: 'warn',
        sound: 'War_Centerpoint_Wake'
      };
  }
  return null;
}

// ---- the galaxy map ----------------------------------------------------------------------------------------------------

const COLOUR = { active: '150,215,255', damaged: '255,120,80' };

/** Its mark beside Corellia (a globe between two poles), and rings round a closed world. */
export function drawStationMark(game, ctx, i, point, ui, ratio) {
  const g = game.galaxy,
    ai = game.ai,
    cx = point.x * ratio,
    cy = point.y * ratio;
  if (g.warSealed === i && ai?.centerpoint?.seal) {
    const r = 30 * ui,
      left = Math.max(0, ai.centerpoint.seal.until - ai.time);
    ctx.save();
    ctx.strokeStyle = `rgba(${COLOUR.active},0.9)`;
    ctx.lineWidth = 2 * ui;
    ctx.setLineDash([7 * ui, 5 * ui]);
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
    // how much of its time is left
    ctx.setLineDash([]);
    ctx.lineWidth = 3 * ui;
    ctx.beginPath();
    ctx.arc(cx, cy, r + 5 * ui, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, left / C.sealed));
    ctx.stroke();
    ctx.restore();
  }
  if (!isCenterpointSite(g, i)) return;
  const colour = COLOUR[ai && centerpointCondition(ai)];
  if (!colour) return;
  const x = cx + 26 * ui,
    y = cy - 22 * ui,
    r = 5 * ui;
  ctx.save();
  ctx.lineWidth = 1.5 * ui;
  ctx.strokeStyle = `rgb(${colour})`;
  ctx.fillStyle = `rgba(${colour},0.35)`;
  ctx.beginPath();
  ctx.moveTo(x, y - r * 2.3);
  ctx.lineTo(x, y - r);
  ctx.moveTo(x, y + r);
  ctx.lineTo(x, y + r * 2.3);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

/** Its place in the row of heroes, for the side that holds Corellia: what heroRow and the hover box ask for, or null. */
export function stationHero(game) {
  const ai = game.ai,
    condition = ai && isWarGalaxy(game.galaxy) && centerpointCondition(ai),
    site = condition && centerpointSite(game.galaxy),
    type = db.type(STATION.type);
  if (!condition || !type || key(site.owner) !== key(game.me)) return null;
  const wait = Math.ceil(((ai.centerpoint?.next || 0) - ai.time) / 60),
    now =
      condition === 'dormant'
        ? `Asleep until era ${C.era}.`
        : condition === 'damaged'
          ? 'Damaged, and dark. ' +
            (ai.centerpoint.repair
              ? `Repairs: ${ai.centerpoint.repair.paid} of ${C.repair.parts} parts paid.`
              : `Repairs cost ${figure(C.repair.cost * C.repair.parts)} credits, in ${C.repair.parts} parts.`)
          : (ai.centerpoint?.aim ? 'Aimed at a fleet.' : wait > 0 ? `Ready in ${wait} ${wait === 1 ? 'minute' : 'minutes'}.` : 'Ready.') +
            ` The next battle here has a ${Math.round(centerpointRisk(ai) * 100)}% chance of damaging it.`;
  return {
    e: { id: 'centerpoint', healthFrac: 1, planet: site.index, fleet: null },
    type,
    description: `${now} ${STATION.about}`
  };
}

// ---- in battle ---------------------------------------------------------------------------------------------------------

/** A battle's set-up carries the station's condition, when it is over Corellia. */
export function stationSetup(game, setup) {
  const p = setup?.campaign?.planet;
  if (setup?.mode === 'space' && Number.isInteger(p) && isCenterpointSite(game.galaxy, p) && game.ai)
    setup.warStation = centerpointCondition(game.ai);
  return setup;
}

/** What stands in the sky of a battle over Corellia, or null. Scenery for the page to draw; the battle itself doesn't know of it. */
export const stationInSky = setup =>
  isWarBattle(setup) && key(setup.campaign?.planetType) === key(C.site) && setup.warStation !== null && db.type(STATION.type)
    ? { type: db.type(STATION.type), pos: STATION.pos, rot: STATION.rot }
    : null;
