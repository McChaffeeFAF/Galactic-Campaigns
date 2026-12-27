// Galactic War fork (GPL-3.0-or-later): war space battles are Space Battlefront battles (DESIGN.md §6 decision 131).
//
// A war space battle the player joins opens in upstream's Space Battlefront mode (spaceshooter.js): the player pilots
// one of their commander's ships with its cockpit HUD and changes between their own ships (Enter), with the Overlord
// tactical view (spaceoverlord.js, L or scrolling far out) on as well. Direct Control stays for RTS battles.
//
// Decision 122 holds in every menu: only the commander's ships (the human seat's player, war/battlecontrol.js) are
// listed, selected, ordered or taken. Upstream's Battlefront keys most of that on the player already (the ship list's
// craft, the G fleet orders, the tactical view's orders and selection); gunner seats and "take this ship" in the
// tactical view went by team, so their hooks ask warOwnCraft. The allied AI's ships and every other faction's stay
// visible on the map and radar, never choosable.
//
// When the commander has no ship left on the field, in reserve or on the way, the player stays in the battle and
// watches it on the deploy screen's map while the AI's ships fight on; retreat and auto resolve stay in the menu
// (warNoShipsText). The battle ends as before, when a team is beaten.
//
// The switch is the galaxy's Battlefront setting (g.battleModes.space, the GC Settings "Battlefront space" box): a war
// turns it on once (g.warSandbox.battlefront marks that), so a player who unticks it keeps their choice across battles
// and saves. `nospaceshooter` in the address turns it off (and `spaceshooter` on) at the galaxy's start. The choice is
// made here, on the galaxy, and rides in its battle setups: a battle page started by a page load rather than in place
// loses the address's query (transit.js leaveTo).

import { isWarBattle } from './battlemap.js';
import { keyNames, keysOf } from '../keybinds.js';

/**
 * Called on the sandbox galaxy's boot and restore (galactic.js), after the campaign settings set g.battleModes.
 * `query` is the page's URLSearchParams. Returns the galaxy's Battlefront space setting.
 */
export function applyWarBattlefront(g, query = null) {
  if (!g?.warSandbox) return false;
  const modes = (g.battleModes ||= {});
  // first boot of a war, or a save from before decision 131: Battlefront space on
  if (!g.warSandbox.battlefront) {
    g.warSandbox.battlefront = true;
    if (!modes.rts) modes.space = true;
  }
  // the choices a war doesn't offer (Planetary, Battlefront Planetary), from a save made while the menu still did
  if (modes.orbital || modes.rts) {
    modes.space = !modes.rts;
    delete modes.orbital;
    delete modes.rts;
  }
  if (query?.has('nospaceshooter')) modes.space = false;
  else if (query?.has('spaceshooter')) {
    modes.space = true;
    modes.rts = false;
  }
  return !!modes.space;
}

/** Whether a Battlefront battle runs the Overlord tactical view without the player's own setting: every war battle. */
export const warOverlord = setup => isWarBattle(setup);

/**
 * What a war battle changes in the control rules of its Battlefront mode (controlrules.js), on the page and on the
 * battle host, before the mode's script starts: no landing inside capital ships and no boarding. The openings are cut
 * into the hulls our damage, death and hull-tone effects work on, and what boarding does to a ship is not part of the
 * war's rules yet. The host tells its pages (ControlRules.netRows). Returns the rules.
 */
export function warControlRules(rules, setup) {
  if (isWarBattle(setup)) for (const seat of ['Ship_Hangar', 'Boarding']) rules.allow(seat, false);
  return rules;
}

/** The player a Battlefront entry (a unit, a squadron, a gunner seat pick) belongs to. */
const ownerOf = e => (e?.isSeat ? e.ship?.player : e?.isSquad ? e.player : (e?.squad || e)?.player) || null;

/** Whether a Battlefront game (the page's game) is a war battle. */
const warGame = game => !!game && (!!game.world?.warControl || isWarBattle(game.setup));

/**
 * Whether the player (`human`, the game's by default) may list, take or order `e` in a war battle: only their own
 * ships (decision 122), never the allied AI's or another faction's, allies of their side included. Outside a war
 * battle every entry upstream offers passes.
 */
export function warOwnCraft(game, e, human = game?.human) {
  if (!e || !warGame(game)) return true;
  if (e.isHangar) return !!human && e.H?.player === human;
  return !!human && ownerOf(e) === human;
}

/** Whether the commander has a ship left: on the field, waiting in reserve, or on its way in. */
export function warHasShips(world, human) {
  if (!human) return false;
  if (human.reinforcements?.length || human.aiPool?.length) return true;
  // (a squadron's waiting fighters come only while its carrier lives, as ConquestFleet.fill keeps them)
  if (world.conquestFleet?.pending?.some(q => q.player === human && q.reserveMembers > 0 && !q.carrier?.dead && !q.retreated)) return true;
  return world.units.some(u => !u.dead && u.player === human && u.isMobile && !u.isStation);
}

/** The deploy list's text with no ship to fly; null keeps upstream's ("more will be ready soon"). */
export function warNoShipsText(game) {
  if (!warGame(game) || warHasShips(game.world, game.human)) return null;
  // (a hosted war's: a fleet may come later, war/seatbattle.js)
  if (game.setup?.campaign?.warControls)
    return 'You have no ships in this battle.<br>Watch it from here, or bring in a fleet that is at the planet.';
  return 'Your fleet is gone.<br>The AI&#39;s ships fight on: watch the battle here, or retreat or auto resolve from the menu.';
}

/** The deploy list's text while the commander's next ships are still coming; null keeps upstream's (its own station's). */
export const warWaitText = game =>
  !warGame(game)
    ? null
    : game.scoutState?.s === 'lost'
      ? 'Your scout is lost.<br>Bring in the rest of your fleet, or pull out.'
      : 'None of your ships is ready.<br>Your next ones are on their way from your reserve.';

/** The rows of the help card that hold in a war battle: nothing lands, and the tactical view is always there. */
export const warHelpRows = (setup, rows) =>
  isWarBattle(setup)
    ? [
        ...rows.filter(([, text]) => text !== 'Land on a free pad').map(([k, text]) => [k, text.replace(' (with overlord mode on)', '')]),
        ...(keysOf('WAR_ROSTER').length
          ? [[`${keyNames(keysOf('WAR_ROSTER').slice(0, 1))} (hold)`, 'The ships in the battle and to come']]
          : [])
      ]
    : rows;

/**
 * Whether the ship the player pilots passes through `o` (decision 132): in a war battle, any mobile ship of any side,
 * a capital ship or a craft. Stations, bases, asteroids and other fixed objects still block (sim.js: isMobile comes
 * from the type's locomotor, isStructure is its opposite, isStation the starbase tag). Only the piloted ship's own
 * checks ask this (spaceshooter.js blocked and crash); the AI's routes are unchanged.
 */
export const warPassesThrough = (setup, o) => !!o && o.isMobile && !o.isStation && !o.isStructure && isWarBattle(setup);

/**
 * Whether Battlefront's scenery pass keeps `u` a target (decision 133): in a war battle, a side's victory-relevant
 * structure that can be attacked and destroyed (Remake's GC shipyards, scanners) stays targetable and so still has to
 * be destroyed to win, as in an RTS battle. Only what can't be (no health, invulnerable, or the map's own props) is
 * left hidden, and a hidden one no longer holds its side up (campaignbattle.js sideBeaten).
 */
export const warKeepsTarget = (setup, u) =>
  !!u &&
  isWarBattle(setup) &&
  (u.type.bool('Victory_Relevant', false) || u.type.bool('Space_Victory_Relevant', false)) &&
  u.maxHealth > 0 &&
  u.invulnerable !== true &&
  !u.player?.team?.mapSide &&
  u.player?.id >= 0;

/** How near the edge the piloted ship gets its leaving-the-area countdown (spaceshooter.js EDGE). */
export const WAR_REACH_EDGE = 700;

/**
 * Whether a fixed structure is out of reach in a war Battlefront battle (decision 134): outside the combat area, or
 * nearer its edge than a piloted ship can go without the out-of-bounds countdown. Such a structure doesn't hold its
 * side up (campaignbattle.js sideBeaten): the battle is won once everything that can be reached is destroyed.
 */
export const warOutOfReach = (setup, w, u, edge = WAR_REACH_EDGE) =>
  !!u &&
  !u.isMobile &&
  isWarBattle(setup) &&
  !!w?.min &&
  !!w?.max &&
  (u.x - w.min.x < edge || w.max.x - u.x < edge || u.y - w.min.y < edge || w.max.y - u.y < edge);

// ---- display (the page only; nothing here reaches the simulation) ----------------------------------------------------

/**
 * A selection ring that clears the hull. Remake gives most of its frigates and capital ships a Select_Box_Scale of 1,
 * a ring about one unit wide hidden inside the ship, so in a war battle a smaller ring grows to the hull's length.
 */
export const warRingSize = s => Math.max(s.ringSize, s.isMobile && !s.isFighter ? (s.halfLen || s.radius || 0) * 2.8 : 0);

/** The least ambient light of a war battle's space map, by brightness; tuned to Remake's own maps. */
export const WAR_MIN_AMBIENT = 0.2;
/** The map's ambient light, raised to `least` where it is darker, in its own hue (grey where it has none). */
export function warAmbient(env, least = 0) {
  const [r, g, b] = env.ambient,
    lum = 0.299 * r + 0.587 * g + 0.114 * b;
  if (!least || lum >= least) return env.ambient;
  const add = least - lum;
  return [r + add, g + add, b + add];
}

/** The label size, from 9 down to 7, at which `text` fits `width` on the HUD (spaced capitals, spaceshooter.js label). */
export function warFitSize(g, text, width) {
  const t = String(text || '').toUpperCase();
  let size = 9;
  g.save();
  g.letterSpacing = '0px';
  for (; size > 7; size -= 0.5) {
    g.font = `600 ${size}px Bahnschrift, "DIN Alternate", Rajdhani, "Segoe UI", system-ui, sans-serif`;
    if (g.measureText(t).width + t.length * size * 0.1 <= width) break;
  }
  g.restore();
  return size;
}

const esc = s => String(s ?? '').replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
/** The control card's rows for a ship's abilities: their number key, name and what they do, as the mod words them. */
export const warAbilityHelp = (ent, most) =>
  (ent?.abilities || []).slice(0, most).map(({ def }, i) => {
    const text = def.description && def.description !== def.label ? `<b>${esc(def.label)}</b>: ${esc(def.description)}` : esc(def.label);
    return [String(i + 1), text];
  });

const faces = new Map();
/** Draws a portrait (an image URL) in a circle on the HUD canvas, once it has loaded; nothing without one. */
export function warDrawFace(g, url, x, y, size) {
  if (!url) return;
  let img = faces.get(url);
  if (!img) {
    faces.set(url, (img = new Image()));
    img.src = url;
  }
  if (!img.complete || !img.naturalWidth) return;
  g.save();
  g.beginPath();
  g.arc(x + size / 2, y + size / 2, size / 2, 0, Math.PI * 2);
  g.clip();
  g.drawImage(img, x, y, size, size);
  g.restore();
}
