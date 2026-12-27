// Galactic War fork (GPL-3.0-or-later): what stands in a fleet's way, how long it takes, and what it leaves behind (DESIGN.md §6
// decision 352). A refused order used to be a sound and nothing else, and unfinished ships were cancelled without a word before.
import { db } from '../../gamedata.js';
import { findPath, baseSpeed, legFactor, LOGIC_FPS } from '../fleets.js';
import { humanRoute, hostilePresence } from '../humanroute.js';
import { fleetsTeleport } from '../cheats.js';
import { bypassRoute, knownTo } from './bypass.js';
import { isWarGalaxy } from './wargalaxy.js';

const nameOf = p => db.t(p.type.str('Text_ID')) || p.name;
export const clock = s => `${Math.floor(Math.round(s) / 60)}:${String(Math.round(s) % 60).padStart(2, '0')}`;

/** Seconds a fleet takes along a path, from the world it is parked at. */
export function travelSeconds(g, fleet, path, from = fleet.planet) {
  const speed = baseSpeed(fleet);
  let t = 0,
    a = from;
  for (const b of path) {
    const A = g.planets[a],
      B = g.planets[b],
      d = Math.hypot(...A.pos.map((x, i) => x - B.pos[i])) - (A.radius || 0) - (B.radius || 0);
    t += Math.max(0, d) / (speed * legFactor(g, a, b, fleet.owner));
    a = b;
  }
  return speed > 0 ? t / LOGIC_FPS : Infinity;
}

/**
 * The way of a parked fleet to a world, as its player knows the map: { path, seconds, toll? }, else { blocked: [worlds in the way] },
 * empty when no lane they know of leads there. The host's text table brings its own rules, as it sees for several sides.
 */
export function wayTo(g, fleet, to, { route = humanRoute(g, fleet), known = knownTo(g), hostile } = {}) {
  const from = fleet.planet;
  if (!(from >= 0) || from === to) return null;
  const free = findPath(g, from, to, null, route);
  if (free?.length) return { path: free, seconds: travelSeconds(g, fleet, free) };
  const past = bypassRoute(g, fleet, to, { known });
  if (past) return { path: past.path, seconds: travelSeconds(g, fleet, past.path), toll: past.toll, past: true };
  hostile ||= p => hostilePresence(g, p, fleet.owner, g.visibility?.planets?.[p.index]);
  // the way with the fewest of them in it
  const open = findPath(g, from, to, null, (p, last) =>
    p.background || p.warPlaceholder || p.restricted || (known && !known(p)) ? null : !last && hostile(p) ? 1e7 : 0
  );
  return { blocked: (open || []).slice(0, -1).filter(p => hostile(g.planets[p])) };
}

/** "3 jumps, 1:20", or what is in the way. */
export function wayText(g, way, name = nameOf) {
  if (!way) return '';
  if (way.path) return `${way.path.length} ${way.path.length === 1 ? 'jump' : 'jumps'}, ${clock(way.seconds)}`;
  return way.blocked.length ? `blocked at ${way.blocked.map(p => name(g.planets[p])).join(', ')}` : 'no known hyperlane leads there';
}

const say = (game, text) =>
  game.showScreenText?.({ id: 'WAR_WAY', textId: '', text, duration: 9, variable: '', remove: false, teletype: true, color: '' });
/** How long a second drop counts as "yes, leave". */
const AGAIN = 20000;

/**
 * Asked when the player drops a fleet on another world. True when it stays for now: nothing leads there, and they are told what is in
 * the way; or it would leave its orders unfinished, and they are told once, before it goes.
 */
export function heldBack(game, fleet, to) {
  const g = game.galaxy;
  if (!isWarGalaxy(g) || !(to >= 0) || to === fleet.planet || fleet.leg || fleetsTeleport(g, fleet.owner)) return false;
  const at = nameOf(g.planets[to]),
    way = wayTo(g, fleet, to);
  if (way && !way.path) {
    game.audio?.play?.('GUI_Bad_Sound');
    say(
      game,
      way.blocked.length
        ? `There is no free way to ${at}. In the way: ${way.blocked.map(p => nameOf(g.planets[p])).join(', ')}. Clear it first.`
        : `No hyperlane you know of leads to ${at}.`
    );
    return true;
  }
  const C = game.commander,
    left = C && fleet === C.fleet?.() ? C.ordersLeft(to) : [];
  if (!left.length) return false;
  const now = performance.now(),
    asked = `${fleet.planet}>${to}:${left.length}`;
  if (game.leaving?.asked === asked && now - game.leaving.at < AGAIN) {
    game.leaving = null;
    return false;
  }
  game.leaving = { asked, at: now };
  game.audio?.play?.('GUI_Bad_Sound');
  say(
    game,
    `${left.length === 1 ? 'A ship you ordered is' : `${left.length} ships you ordered are`} not finished. If you leave, ${left.length === 1 ? 'it is' : 'they are'} cancelled and refunded. Send the fleet to ${at} again to leave now.`
  );
  return true;
}

/** Under the pointer while a fleet is dragged over a world: how far it is, or what is in the way. */
export function drawWay(game, x, r, ui, to, font) {
  const f = game.dragFleet,
    g = game.galaxy;
  if (!isWarGalaxy(g) || !(to >= 0) || to === f.planet) return;
  const id = `${f.planet}>${to}@${Math.floor(g.time)}`;
  if (game.wayMemo?.f !== f || game.wayMemo.id !== id) {
    const way = wayTo(g, f, to);
    game.wayMemo = { f, id, ok: !!way?.path, text: wayText(g, way) };
  }
  const { text, ok } = game.wayMemo;
  if (!text) return;
  x.save();
  x.font = `${11 * ui}px ${font}`;
  x.textBaseline = 'middle';
  x.textAlign = 'left';
  const w = x.measureText(text).width,
    left = Math.min(game.mouse.x * r + 20 * ui, x.canvas.width - w - 12 * ui),
    y = game.mouse.y * r - 14 * ui;
  x.fillStyle = 'rgba(6,12,24,.82)';
  x.fillRect(left - 6 * ui, y - 9 * ui, w + 12 * ui, 18 * ui);
  x.fillStyle = ok ? '#cfe3ff' : '#ff8a7a';
  x.fillText(text, left, y);
  x.restore();
}
