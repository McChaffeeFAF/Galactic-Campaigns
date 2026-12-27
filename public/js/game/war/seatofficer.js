// Galactic War fork (GPL-3.0-or-later): the officers of a hosted war's battle on a player's page (DESIGN.md §6 decision 309).
//
// The battle runs on the war's host, and so do the officers' kits (commanderbattle.js). The page is told (war/battleseating.mjs
// tellPages) which ship each commander is on, for its name and portrait, and of its own officer what the skill bar shows. The page flies
// the ship its player is in by itself, so it also puts on that ship what the kit does to its speed, its turning and its guns' delay.
import { addStatus } from '../abilities.js';
import { composeTurn } from './hardpoints.js';
import { installSkillBar } from './skillbar.js';

const EVERY = 250; // milliseconds
const KIND = 'GW_PAGE_';

export function installSeatOfficer(game) {
  game.warSeatOfficer = true;
  const session = game.setup.shooterNet.session,
    fitted = new WeakSet();
  let last = null;
  const timer = setInterval(() => {
    if (game.modeSuspended || game.over) return clearInterval(timer);
    const m = session.officers;
    if (!m || !game.spaceNet) return;
    if (m !== last || (last && game.warOfficersOpen)) {
      last = m;
      game.warOfficersOpen = !name(game, m.list);
      own(game, m.mine);
    }
    if (m.mine) fly(game, m, fitted);
    lead(game, m);
  }, EVERY);
}

/** Puts the commanders' names and portraits on their ships. False while a ship isn't on the page yet. */
function name(game, list) {
  let all = true;
  for (const o of list) {
    const p = o.name && o.pid !== game.human?.id && game.world.players.find(q => q.id === o.pid);
    if (p) p.name = o.name; // (who came later)
    const e = game.world.units.find(u => !u.dead && game.spaceNet.hostId(u) === o.e);
    if (!e) all = false;
    if (!e) continue;
    e.warHero = true;
    e.warOfficer = o;
    if (o.name) e.unitName = o.name;
    if (o.description) e.unitDescription = o.description;
  }
  return all;
}

/** The player's own officer: the skill bar's state. */
function own(game, mine) {
  const had = game.warOfficer?.actives?.map(a => a.id).join() || '';
  game.warOfficer = mine ? { ...mine, skillLost: mine.lost } : null;
  if ((mine?.actives.map(a => a.id).join() || '') !== had) installSkillBar(game);
}

/** Where the player's own Brilliant Leadership is, and how far it reaches (abilityfx.js). An older host doesn't say. */
function lead(game, { list, mine }) {
  const w = game.world,
    at = mine?.reach > 0 ? list.find(o => o.pid === mine.pid)?.e : undefined,
    own = (w.warLead ||= { ship: null, reach: 0 });
  own.reach = mine?.reach || 0;
  if (at === undefined) own.ship = null;
  else if (!own.ship || own.ship.dead || game.spaceNet.hostId(own.ship) !== at)
    own.ship = w.units.find(u => !u.dead && game.spaceNet.hostId(u) === at) || null;
}

/** What the kit does to how the player's ships fly. */
function fly(game, { list, mine }, fitted) {
  const w = game.world,
    flagship = list.find(o => o.pid === mine.pid)?.e;
  for (const u of w.units) {
    if (u.dead || u.player?.id !== mine.pid || !u.isMobile) continue;
    const lead = flagship !== undefined && game.spaceNet.hostId(u) === flagship;
    if (!fitted.has(u)) {
      fitted.add(u);
      const speed = (lead ? mine.speed : 1) * (1 + mine.helm),
        turn = (lead ? mine.turn : 1) * (1 + mine.helm);
      if (speed !== 1 || (lead && mine.rate))
        addStatus(w, u, { kind: KIND + 'fit', source: null, dur: Infinity, speed, weaponDelay: lead ? 1 / (1 + mine.rate) : 1 });
      if (turn !== 1) {
        u.warCmdTurn = turn;
        composeTurn(u);
      }
    }
    if (lead)
      for (const a of mine.actives)
        if (a.speed && a.until > w.time && !u.statuses.some(s => s.kind === KIND + a.id))
          addStatus(w, u, { kind: KIND + a.id, source: null, dur: a.until - w.time, speed: 1 + a.speed });
  }
}
