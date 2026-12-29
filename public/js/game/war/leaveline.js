// Galactic War fork (GPL-3.0-or-later): what a commander's page says of their fleet's way out of a battle (DESIGN.md §6 decision 391).
//
// In a hosted war the battle and the retreat run on the host, and the page heard one passing line about a gravity well and nothing of
// the countdown. The host now says how it stands (war/battleseating.mjs, leaveState below), and the page shows it for as long as it
// lasts: which ships hold the fleet, how far they are, a marker on each; what the fleet still waits for; the seconds to the jump.
import { isWarBattle } from './battlemap.js';
import { warStyle } from './warstyle.js';

/** Everything whose gravity well keeps `team` in the battle: all that the retreat rules count, the map's own too. */
export const holdersOf = (w, team) =>
  w.units.filter(
    u => !u.dead && u.player?.team && u.player.team !== team && u.abilities?.some(a => a.active && a.def.kind === 'INTERDICT')
  );

/**
 * How a player's way out stands: { by: ids of what holds them, s, left }, or null when there is nothing to say. s: 'held' (they asked
 * to leave, or not: `asked`), 'wait' (left: seconds until a retreat is allowed; 0: something else keeps them), 'go' (left: seconds to
 * the jump), 'out' (the ships are jumping). `L`: { W } once they asked, W the withdrawal (battleai.js) once it has begun.
 */
export function leaveState({ w, player, L, after, pace = 1 }) {
  const W = L?.W;
  if (W) return W.left > 0 ? { s: 'go', left: Math.ceil(W.left / 30 / pace), by: [] } : { s: 'out', left: 0, by: [] };
  const by = holdersOf(w, player.team)
    .map(u => u.id)
    .sort((a, b) => a - b);
  if (by.length) return { s: 'held', asked: !!L, left: 0, by };
  if (!L) return null;
  return { s: 'wait', left: Math.max(0, Math.ceil(after - (w.time - (w.retreat?.start ?? 0)))), by };
}

/** The line for a state. `near`: { name, m } of the nearest ship that holds the fleet, once it is on the page. */
export function leaveText({ s, left, asked, by }, near) {
  if (s === 'go') return `Retreating: your fleet jumps in ${left} s`;
  if (s === 'out') return 'Retreating: your fleet is jumping out';
  if (s === 'wait') return left > 0 ? `Retreat ordered: it is allowed in ${left} s` : 'Retreat ordered: waiting for your ships to be ready';
  const who = near ? `${near.name}, ${near.m} m` : 'an enemy ship',
    more = by.length > 1 ? ` (and ${by.length - 1} more)` : '';
  return `${asked ? 'Retreat held' : 'You can’t retreat'}: gravity well of ${who}${more}. Destroy it to jump out`;
}

/** Where a marker for a projected point goes: on it, or at the screen's edge towards it when it is out of view. */
export function markerAt(p, width, height, edge = 46) {
  const cx = width / 2,
    cy = height / 2;
  if (!p.behind && p.x >= edge && p.x <= width - edge && p.y >= edge && p.y <= height - edge) return { x: p.x, y: p.y, off: false };
  // (a point behind the camera is projected mirrored)
  const dx = (p.x - cx) * (p.behind ? -1 : 1),
    dy = (p.y - cy) * (p.behind ? -1 : 1),
    k = Math.min((cx - edge) / Math.max(1e-6, Math.abs(dx)), (cy - edge) / Math.max(1e-6, Math.abs(dy)));
  return { x: cx + dx * k, y: cy + dy * k, off: true };
}

const CSS =
  '#gw-leave{position:fixed;top:92px;left:50%;transform:translateX(-50%);z-index:40;pointer-events:none;padding:5px 14px;max-width:70vw;' +
  'text-align:center;font-size:14px;line-height:1.4;color:#ffd27a;box-shadow:0 0 0 1px #c98a27}' +
  '#gw-leave.go{color:#8dffa8;box-shadow:0 0 0 1px #1fbf40}' +
  '.gw-well{position:fixed;left:0;top:0;z-index:39;pointer-events:none;color:#ffb347;font:bold 12px Arial,sans-serif;text-align:center;' +
  'text-shadow:0 0 3px #000,0 0 3px #000;white-space:nowrap}' +
  '.gw-well i{display:block;width:26px;height:26px;margin:0 auto 3px;border:2px solid #ffb347;transform:rotate(45deg);box-shadow:0 0 6px #000}' +
  '.gw-well.off i{width:14px;height:14px;background:#ffb347}';

/** For the page of whoever fights: shows the state the host last sent, or in a battle on this page the wells of the battle itself. */
export function installLeaveLine(game) {
  if (typeof document === 'undefined' || !game.human || game.observer || game.setup?.attract || !isWarBattle(game.setup || {})) return;
  const session = game.setup.shooterNet?.session,
    marks = new Map(),
    at = {};
  let state = null,
    box = null,
    next = 0;
  const off = session?.on('message', (from, m) => {
    if (m?.k !== 'war-leave') return;
    state = m.state || null;
    game.warRetreating = !!state && (state.asked || state.s !== 'held'); // (the retreat button calls it off then: main.js)
  });
  const clear = () => {
    box?.remove();
    box = null;
    for (const el of marks.values()) el.remove();
    marks.clear();
  };
  const unitOf = id => (session ? game.spaceNet?.mirror?.byW.get(id) : game.world.units.find(u => u.id === id));
  const nameOf = u => u.unitName || u.name || u.type.name;
  const frame = () => {
    if (game.over || game.modeSuspended) {
      off?.();
      return clear();
    }
    requestAnimationFrame(frame);
    const now = performance.now(),
      due = now >= next;
    if (due) {
      next = now + 200;
      if (!session) state = leaveState({ w: game.world, player: game.human, L: null, after: 0 });
    }
    if (!state || document.body.classList.contains('hud-hidden')) return box && clear();
    const r = game.spaceShooter?.r || game.renderer,
      me = game.spaceShooter?.me || game.world.units.find(u => !u.dead && u.player === game.human && !u.isFighter),
      ships = (state.by || []).map(unitOf).filter(u => u && !u.dead),
      far = u => (me ? Math.round(Math.hypot(u.x - me.x, u.y - me.y, (u.z || 0) - (me.z || 0))) : 0);
    if (due) {
      if (!box) {
        warStyle('gw-leave-css', CSS);
        box = document.createElement('div');
        box.id = 'gw-leave';
        box.className = 'gw-box gw-face';
        box.setAttribute('role', 'status');
        document.body.append(box);
      }
      const near = ships.map(u => ({ name: nameOf(u), m: far(u) })).sort((a, b) => a.m - b.m)[0],
        text = leaveText(state, near);
      if (box.textContent !== text) box.textContent = text;
      box.classList.toggle('go', state.s === 'go' || state.s === 'out');
    }
    for (const [u, el] of marks)
      if (!ships.includes(u)) {
        el.remove();
        marks.delete(u);
      }
    if (!r?.project) return;
    const nearest = due && ships.reduce((x, u) => (!x || far(u) < far(x) ? u : x), null);
    for (const u of ships) {
      let el = marks.get(u);
      if (!el) {
        warStyle('gw-leave-css', CSS);
        el = document.createElement('div');
        el.className = 'gw-well';
        el.append(document.createElement('i'), document.createElement('span'));
        document.body.append(el);
        marks.set(u, el);
      }
      const p = markerAt(r.project(u.x, u.y, u.z || 0, at), r.width, r.height);
      el.classList.toggle('off', p.off);
      el.style.transform = `translate(${Math.round(p.x)}px,${Math.round(p.y)}px) translate(-50%,-50%)`;
      if (due) el.lastChild.textContent = u === nearest ? `Gravity well · ${far(u)} m` : ''; // (they often fly together)
    }
  };
  requestAnimationFrame(frame);
}
