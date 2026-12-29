// Galactic War fork (GPL-3.0-or-later): what the battle tells the pages that draw it about abilities at work (abilityfx.js).
//
// A page that only watches a battle run elsewhere (spacemirror.js) knows which of a ship's own abilities are on, but not what they or an
// officer did to other ships: that is in `statuses`, which stay with the rules. So the battle says it, as one fx event for all ships
// (`fx.abilityState`, spaceauthority.js): at once when something begins or ends, and again every two seconds for pages that came since.
// The page that runs its own battle hears the same event, so that both show the same. An older page passes it over; on an older host it
// never comes, and those few effects are missing.
//
// An officer's help is told of the flagship only, while it is given; the page works out who has it. Of Brilliant Leadership, which is
// always on, nothing is said: that would tell the other side what an officer has learned (leadOf). A ship a side does not see is not
// drawn. It draws no random number, and nothing in the battle reads it.
import { HYPER } from '../sim.js';
import { heroStates } from './herobattle.js';
import { officersOf } from './commanders.js';

const LOOK_EVERY = 0.25, // seconds of the battle
  AGAIN = 2,
  SUPPLIED = 2.6, // how long a delivery or a jump is told of
  STATUS = {
    CONCENTRATE: 'mark',
    WEAKEN: 'weak',
    CORRUPT: 'hack',
    BUZZ: 'buzz',
    GW_CRIPPLE: 'lame',
    GW_AMBUSH: 'ambush',
    GW_STORM: 'storm',
    GW_SKILL_broadside: 'broad'
  };
/** Seconds without a word after which a page takes it that nothing is on. */
export const FORGET = 5;
const NEAR = 3000; // commanderbattle.js: Emergency Repairs' reach

/** Rows [ship, state, a number, another ship]. */
export function abilityStates(w) {
  const rows = [];
  for (const u of w.units) {
    if (u.dead || u.hyper) continue;
    for (const s of u.statuses || []) {
      const state = STATUS[s.kind];
      if (state && !(state === 'storm' && u.isFighter)) rows.push([u, state, 0, null]);
    }
    for (const st of u.abilities || [])
      if (st.active && st.def.kind === 'SUPER_LASER' && st.data?.target && !st.data.target.dead)
        rows.push([u, 'beam', st.data.phase === 'fire' ? 1 : 0, st.data.target]);
  }
  for (const wc of officersOf(w)) officer(w, wc, rows);
  heroStates(w, rows);
  return rows;
}

function officer(w, wc, rows) {
  const s = wc.ship;
  if (!s || s.dead) return;
  for (const a of wc.actives || []) {
    const since = a.ready > 0 ? w.time - (a.ready - a.every) : Infinity,
      on = a.until > w.time;
    if (a.jump) {
      // (once it is out of hyperspace: nothing is drawn on a ship that is still arriving)
      if (!s.hyper && since < (HYPER.frames - HYPER.show) / 30 + SUPPLIED) rows.push([s, 'jump', 0, null]);
    } else if (s.hyper) continue;
    else if (a.rally && on) rows.push([s, 'rallier', a.rally.all ? 0 : wc.reach, null]);
    else if ((a.hull || a.shield) && on) rows.push([s, 'mend', a.near ? NEAR : 0, null]);
    else if (a.refresh && since < SUPPLIED) rows.push([s, 'supplier', 0, null]);
  }
}

const helped = u => !u.dead && !u.hyper && u.isMobile && !u.isFighter && !u.squad;
/**
 * Whom an officer's help reaches, as the page works it out: `each(ship, state)` for every ship of the flagship `s` that has the help
 * told of as `state`. Ships only: a fleet's craft would be ten times as many.
 */
export function reached(w, s, state, reach, each) {
  const as = HELP[state];
  if (!as || (state === 'mend' && !reach)) return;
  for (const u of w.units) {
    if (u === s || !helped(u) || u.player?.team !== s.player?.team) continue;
    if (state === 'supplier' ? u.player.id === s.player.id : !reach || (u.x - s.x) ** 2 + (u.y - s.y) ** 2 <= reach * reach) each(u, as);
  }
}
const HELP = { analyst: 'analysed', reckless: 'bold', rallier: 'rally', mend: 'aid', supplier: 'supply', lead: 'aura' };

/** How far an officer's Brilliant Leadership reaches, 0 for none (told to that officer's own page only: war/battleseating.mjs). */
export const leadReach = wc => (wc?.leads > 0 ? wc.reach : 0);
/** The viewer's own flagships that lead: `each(ship, reach)`. In a hosted war's battle the page's own (seatofficer.js). */
export function leadOf(w, each) {
  const own = w.warLead;
  if (own?.ship && !own.ship.dead) each(own.ship, own.reach);
  const team = w.viewer?.team;
  if (team !== undefined)
    for (const wc of officersOf(w)) if (wc.ship && !wc.ship.dead && wc.ship.player?.team === team && leadReach(wc)) each(wc.ship, wc.reach);
}

/** Each step, from World.updateEnd. */
export function tellAbilityStates(w) {
  const told = (w.warTold ||= { bucket: -1, at: -99, text: '' }),
    bucket = Math.floor(w.time / LOOK_EVERY);
  if (bucket === told.bucket) return;
  told.bucket = bucket;
  const rows = abilityStates(w),
    text = rows.map(([u, state, n, other]) => u.id + state + n + (other ? '>' + other.id : '')).join();
  if (text === told.text && (!rows.length || w.time - told.at < AGAIN)) return;
  told.text = text;
  told.at = w.time;
  w.fx?.abilityState?.(rows);
}
