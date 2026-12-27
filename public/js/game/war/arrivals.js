// Galactic War fork (GPL-3.0-or-later): where a ship may come out of hyperspace in a war battle (sim.js cantReinforce).
//
// Upstream's test looks at a lane ahead of the arrival and skips ships still in hyperspace, but a jump lasts 5 s and a
// reserve ship is called every 0.6 s, so ships came out on top of each other. In a war battle an arrival's hull must
// be clear of every ship and structure, one still jumping counted where it will come out, and it must stay
// SPACING.exclusion away from an enemy structure, capital ship or mega ship. It holds for the player's own call-ins
// and for the AI's and the Battlefront reserve alike.
import { isWarMap } from './entryareas.js';
import { spaceVictoryRelevant } from '../sim.js';
import { sideHeld } from './scout.js';
import { SPACING, boxAt, boxesMeet, placedHull, takesRoom, unitBox } from './hulls.js';

/** An area whose every spot is taken is tried again from its middle once the search is this far out. */
const SEARCH_REACH = 6000;
/** Decision 371: a side with nothing left on the field waits this long (seconds of battle) for its next reserve ship. */
export const RESERVE_WAIT = 60;
const EDGE = 0.86, // other arrival spots lie this far out toward the map's edge,
  AROUND = 12; // ... so many of them round it

const guarded = u =>
  u.isStation || u.isStructure || u.sizeClass === 'CAPITAL' || u.sizeClass === 'SUPER' || u.type.categories().has('DREADNOUGHT');

/** Why a type can't arrive at a spot of a war battle, or null (always null in any other battle). */
export function warArrivalBlocked(w, player, type, x, y, heading) {
  if (!type || !isWarMap(w.map)) return null;
  const b = boxAt(placedHull(type), x, y, heading);
  for (const u of w.units) {
    if (!takesRoom(u)) continue;
    const o = unitBox(u);
    if (!o) continue;
    const foe = u.player.id >= 0 && u.player.team !== player.team && guarded(u);
    if (!boxesMeet(b, o, foe ? SPACING.exclusion : SPACING.gap)) continue;
    if (!foe) return 'Something is in the way of the arrival';
    return u.isMobile && !u.isStation ? 'Too close to an enemy capital ship' : 'Too close to an enemy structure';
  }
  return null;
}

const NEAR = [400, 800, 1200, 1800, 2500]; // how far from the spot asked for a ship may come in instead

/**
 * Decision 375: the free spot nearest to the one a player pointed at, or that spot itself if there is none (then the refusal says why).
 * Players were refused "Something is in the way" nearly every time.
 */
export function warNearestArrival(w, player, type, x, y, heading) {
  if (!isWarMap(w.map) || !w.cantReinforce(player, x, y, 0, type, heading)) return { x, y };
  for (const r of NEAR)
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI) / 6,
        at = { x: x + Math.cos(a) * r, y: y + Math.sin(a) * r };
      if (!w.cantReinforce(player, at.x, at.y, 0, type, heading)) return at;
    }
  return { x, y };
}

/** After a failed try (sim.js reinforceStep): start over from the area's middle rather than search ever farther out. */
export function warSearchAgain(w, st) {
  if (!isWarMap(w.map) || st.r <= SEARCH_REACH) return;
  st.r = 0;
  st.warJitter = undefined;
  st.warTry = (st.warTry || 0) + 1;
}

/**
 * Decision 371: where a reserve ship comes in once its faction's own area had no room. Every other search looks at the next spot round
 * the map's edge, nearest to that area first; null for the area itself.
 */
export function warOtherEntry(w, area, st) {
  if (!((st.warTry || 0) % 2) || !isWarMap(w.map)) return null;
  const cx = (w.min.x + w.max.x) / 2,
    cy = (w.min.y + w.max.y) / 2,
    spots = Array.from({ length: AROUND }, (_, i) => {
      const a = (i * 2 * Math.PI) / AROUND;
      return { x: cx + (Math.cos(a) * EDGE * (w.max.x - w.min.x)) / 2, y: cy + (Math.sin(a) * EDGE * (w.max.y - w.min.y)) / 2, i };
    });
  const far = s => (s.x - area.x) ** 2 + (s.y - area.y) ** 2;
  spots.sort((a, b) => far(a) - far(b) || a.i - b.i);
  const { x, y } = spots[((st.warTry - 1) / 2) % AROUND];
  return { x, y };
}

/**
 * Decision 371: whether a side with nothing left on the field still has ships on their way in. One refused call used to end the battle:
 * with the enemy at its entry area a side lost with dozens of ships waiting, and those fought the same battle again.
 */
export function warReservesComing(w, team) {
  if (!isWarMap(w.map) || team.defeated || w.retreatState?.player.team === team) return false;
  if (sideHeld(w, team)) return true; // decision 394: its commander still decides, for a while
  const coming = team.players.some(
    p =>
      p.id >= 0 &&
      !w.reinforcementsOff?.has(String(p.factionName || '').toUpperCase()) &&
      p.aiPool?.some(e => e.type && p.reinforcements.includes(e.type) && spaceVictoryRelevant(e.type) && w.reinforcementFits(p, e.type))
  );
  const since = (w.warEmptySince ||= new Map());
  if (!coming) return false;
  if (!since.has(team)) since.set(team, w.time);
  return w.time - since.get(team) < RESERVE_WAIT;
}
/** Decision 386: a computer side without ships gives the battle up after this long (seconds of battle), if only its squadrons are left. */
export const CRAFT_WAIT = 30;
/** ... while this many of its ships or more are still on their way (decision 376's wait) ... */
export const CRAFT_WAIT_COMING = 90;
/** ... and its stations and yards are given up after this long, with no ship on its way and less left than those who attack them have. */
export const STATION_WAIT = 60;
/** Decision 385: fewer ships than this coming in meanwhile don't start the wait over. */
export const CRAFT_BACK = 3;
const SHIPS = /^(?!ANTI).*(CORVETTE|FRIGATE|CRUISER|CAPITAL|DREADNOUGHT|SUPER)/; // (a Y-Wing is AntiFrigate)
/** A fighter, a bomber or a small craft of a squadron. Corvettes come in squadrons too, and are ships. */
export const isCraft = u => (!!u.squad || !!u.isFighter) && ![...u.type.categories()].some(c => SHIPS.test(c));
const heroType = t => !!t && (t.bool('Is_Named_Hero') || t.bool('Is_Generic_Hero') || [...t.categories()].some(c => c.includes('HERO')));
/** What keeps a side in the battle: a ship, a station or a structure, no craft. */
export const holdsSide = u => !u.dead && !isCraft(u) && !u.decorHidden && !u.outOfReach && u.player.id >= 0 && spaceVictoryRelevant(u.type);
export const isFixed = u => !!(u.isStation || u.isStructure || !(u.maxSpeed > 0));
const lasts = list => list.reduce((n, u) => n + (u.health || 0) + (u.shield || 0), 0);
/** The ships of a side that wait to come in. Squadrons don't count: those on the field are made good from hundreds of fighters. */
const shipsComing = (w, team) =>
  team.players
    .filter(p => p.id >= 0 && !w.reinforcementsOff?.has(String(p.factionName || '').toUpperCase()))
    .reduce((n, p) => {
      const left = [...p.reinforcements];
      return (
        n +
        (p.aiPool || []).filter(e => {
          const i = e.type ? left.indexOf(e.type) : -1;
          if (i >= 0) left.splice(i, 1);
          return i >= 0 && spaceVictoryRelevant(e.type) && !e.type.list('Squadron_Units').length;
        }).length
      );
    }, 0);
/** A side that is beaten but for its squadrons and structures: { ships, built, coming, wait } (`wait`: how long until it gives up). */
function lost(w, team) {
  if (!isWarMap(w.map) || w.retreatState || sideHeld(w, team)) return null;
  const all = w.units.filter(holdsSide),
    own = all.filter(u => u.player.team === team),
    ships = own.filter(u => !isFixed(u)),
    built = own.filter(isFixed),
    foes = all.filter(u => u.player.team !== team);
  if (ships.length >= CRAFT_BACK || !foes.length) return null;
  // a player's own fight on, and a hero's
  const stays = e =>
    !e.dead &&
    !e.squad &&
    e.player?.team === team &&
    ((e.player.human && !e.player.warLeft) || [e, ...(e.fighters || [])].some(x => heroType(x.type)));
  if ([...w.squads, ...w.units].some(stays)) return null;
  const coming = shipsComing(w, team);
  // (a station that can still beat what attacks it is no lost battle; yards without guns are)
  if (built.length && (coming || lasts(built.filter(u => u.isStation)) >= lasts(foes.filter(u => !isFixed(u))))) return null;
  return { ships, built, coming, wait: built.length ? STATION_WAIT : coming >= CRAFT_BACK ? CRAFT_WAIT_COMING : CRAFT_WAIT };
}
/**
 * Whether a side gives the battle up: it has had no ships for a while (CRAFT_WAIT), only squadrons. Three U-Wings kept the battle at
 * Endor going for minutes; the computer withdraws a losing side by itself, and this is for when it can't. At Nanth'Ri one frigate after
 * another started the wait over, for ten minutes. They get away as after any lost battle.
 * Decision 386: its stations and yards go first (STATION_WAIT): their crews blow them up, so that the galaxy counts them as destroyed.
 */
export function warCraftAlone(w, team) {
  const since = (w.warCraftSince ||= new Map()),
    is = lost(w, team);
  if (!is) {
    since.delete(team);
    return false;
  }
  if (is.ships.length) return false; // (the wait goes on, but it ends with the last of them)
  if (!since.has(team)) since.set(team, w.time);
  if (w.time - since.get(team) < is.wait) return false;
  if (!is.built.length) return true;
  for (const u of is.built) w.kill(u, null);
  return false; // (what is left of it, the next look says)
}
/** How long until a side gives up, in seconds of battle; undefined while it doesn't. */
export function warGivesUpIn(w, team) {
  const at = w.warCraftSince?.get(team),
    is = at === undefined ? null : lost(w, team);
  return is && !is.ships.length ? Math.max(0, Math.ceil(at + is.wait - w.time)) : undefined;
}
/** ... and it has something on the field again. */
export const warOnField = (w, team) => w.warEmptySince?.delete(team);
