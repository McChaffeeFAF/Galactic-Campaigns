// Galactic War fork (GPL-3.0-or-later): how a war is won, and the New Republic (DESIGN.md §4.2.1, decisions 73, 74
// and 77-79).
//
// Checked each time an AI side thinks. A faction holding WIN_SHARE of the map's planets has won: everyone at the screen
// sees it, and the host can start a new war. The war itself runs on for those who keep watching.
//
// The Rebels taking Coruscant, at any point, become the New Republic: a new name, and a new capital, Alderaan if they
// hold it, else Naboo, else where it was until one of them is theirs. Wedge Antilles gets the Lusankya
// (heroships.js) and Tycho Celchu leads Rogue Squadron (decisions 40 and 194).
import { db } from '../../gamedata.js';
import { warStyle } from './warstyle.js';

const key = x => String(x || '').toUpperCase();
const real = p => !!p && !p.warPlaceholder && !p.destroyed && !p.background;

export const WIN_SHARE = 0.95;
const NOBODY = new Set(['', 'NEUTRAL', 'INDEPENDENTS', 'PIRATES', 'HOSTILE', 'VONG']);
const REBELS = 'REBELALLIANCE';
/** The Lusankya comes no earlier than this era (decision 194). */
export const LUSANKYA_ERA = 4;
export const REPUBLIC_CAPITALS = ['Alderaan_GC', 'Naboo_GC'];
const NAME = 'New Republic';

/** The faction that holds enough of the map to have won, or null. */
export function warWinner(g, share = WIN_SHARE) {
  const held = new Map();
  let all = 0;
  for (const p of g.planets) {
    if (!real(p)) continue;
    all++;
    held.set(p.owner, (held.get(p.owner) || 0) + 1);
  }
  for (const [faction, n] of held) if (!NOBODY.has(key(faction)) && n >= share * all) return { faction, held: n, all };
  return null;
}

/** Decision 372: who holds how many worlds, the most first, for all to see: [[faction, worlds]]. Nobody's worlds aren't in it. */
export function warStandings(g) {
  const held = new Map();
  for (const p of g.planets) if (real(p) && !NOBODY.has(key(p.owner))) held.set(p.owner, (held.get(p.owner) || 0) + 1);
  return [...held].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
}

let oldName = null;
const ROGUES = ['Rogue_Squadron', 'Rogue_1', 'Rogue_2'];
const TYCHO = { text_id: 'Rogue Squadron (Tycho Celchu)', icon_name: 'I_BUTTON_UNIT_REBEL_X_WING.TGA' }; // the mod has no portrait
const wedges = new Map(); // type -> its own name and icon
/** Decision 194: Rogue Squadron under Tycho Celchu, or back under Wedge Antilles. */
export function leadRogues(tycho, data = db) {
  for (const t of ROGUES.map(n => data.type?.(n)).filter(Boolean)) {
    if (tycho && !wedges.has(t)) {
      wedges.set(t, new Map(Object.keys(TYCHO).map(k => [k, t.props.get(k)])));
      for (const [k, v] of Object.entries(TYCHO)) t.props.set(k, [v]);
    } else if (!tycho && wedges.has(t)) {
      for (const [k, v] of wedges.get(t))
        if (v) t.props.set(k, v);
        else t.props.delete(k);
      wedges.delete(t);
    }
  }
}

/** Shows the Rebels under the New Republic's name, or gives them their own back (another war on the same page). */
export function nameRebels(republic, data = db) {
  const id = key(data.faction('RebelAlliance')?.str('Text_ID')).trim();
  if (!id || !data.text) return;
  if (republic && data.text.get(id) !== NAME) {
    oldName = data.text.get(id) ?? null;
    data.text.set(id, NAME);
  } else if (!republic && oldName !== null && data.text.get(id) === NAME) data.text.set(id, oldName);
}

/** Each think: `ai.ending` is { republic?: time, lusankya?: time, dark?: time, tarkin?: time, vader?: time, redeemed?: time, won?: { faction, at }, endsAt?: time }, kept in saves. */
export function tendWarEnd(ai, { rename = nameRebels, promote = leadRogues } = {}) {
  const g = ai.g,
    s = (ai.ending ||= {}),
    at = name => g.planets.find(p => p.name === name && real(p)),
    theirs = p => !!p && key(p.owner) === REBELS;
  if (s.republic === undefined && theirs(at('Coruscant_GC'))) {
    s.republic = ai.time;
    rename(true);
    ai.game?.warRepublic?.();
  }
  if (s.republic !== undefined) {
    const player = g.players.find(p => key(p.faction) === REBELS),
      seat = REPUBLIC_CAPITALS.map(at).find(theirs);
    if (player && seat) player.home = seat.index;
    if (s.lusankya === undefined && (ai.era?.level || 1) >= LUSANKYA_ERA) {
      s.lusankya = ai.time;
      promote(true);
      ai.game?.warLusankya?.();
    }
  }
  if (!s.won) {
    // decision 372: a war with an end (war/server.mjs --minutes): whoever holds the most worlds then
    const table = s.endsAt > 0 && ai.time >= s.endsAt ? warStandings(g) : null,
      won = table?.length
        ? { faction: table[0][0], held: table[0][1], all: g.planets.filter(real).length, table, tied: table[1]?.[1] === table[0][1] }
        : warWinner(g);
    if (won) {
      s.won = { ...won, at: ai.time };
      ai.game?.warWon?.(s.won);
    }
  }
}

/** The final table: each faction and the worlds it held. */
function scores(table) {
  const list = document.createElement('table');
  list.style.cssText = 'margin:14px auto 0;border-collapse:collapse;text-align:left';
  for (const [faction, n] of table.slice(0, 12)) {
    const r = list.insertRow();
    r.insertCell().textContent = db.t(db.faction(faction)?.str('Text_ID')) || faction;
    const c = r.insertCell();
    c.textContent = n;
    c.style.cssText = 'text-align:right;padding-left:28px;font-variant-numeric:tabular-nums';
  }
  return list;
}

/** The victory screen, over the galaxy: who won, and a new war or the old one to go on watching. */
export function showWarVictory(game, won, { again = () => location.reload() } = {}) {
  document.querySelector('.gw-victory')?.remove();
  warStyle();
  const el = (tag, cls, css, text = '') => {
      const e = document.createElement(tag);
      e.className = cls;
      e.style.cssText = css;
      e.textContent = text;
      return e;
    },
    name = db.t(db.faction(won.faction)?.str('Text_ID')) || won.faction,
    ours = key(won.faction) === key(game.localFaction ?? game.me),
    hours = Math.floor(won.at / 3600),
    minutes = Math.floor((won.at % 3600) / 60),
    root = el('div', 'gw-victory gw-ui gw-veil', ''),
    box = el('div', 'gw-frame', 'max-width:min(calc(560px * var(--eaw-k, 1)),96vw);text-align:center'),
    row = el('div', '', 'display:flex;flex-wrap:wrap;gap:12px;justify-content:center;margin:20px 0 6px'),
    button = 'min-width:170px;padding:9px 18px';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', 'The war is over');
  box.append(
    el(
      'div',
      'gw-h',
      `font-size:calc(28px * var(--eaw-k, 1));${ours ? '' : 'color:#ff8f80'}`,
      won.tied ? 'A draw' : ours ? 'Victory' : 'The war is lost'
    ),
    el(
      'div',
      '',
      'margin-top:10px',
      `The ${name.replace(/^the /i, '')} holds ${won.held} of the galaxy's ${won.all} worlds, after ${hours ? `${hours} h ` : ''}${minutes} min of war.`
    ),
    won.table ? scores(won.table) : '',
    row
  );
  // starting over is the host's to choose
  if (!game.net || game.net.host) {
    const fresh = el('button', 'gw-btn', button, 'Start a new war');
    fresh.onclick = again;
    row.append(fresh);
  }
  const stay = el('button', 'gw-btn', button, 'Keep watching');
  stay.onclick = () => root.remove();
  row.append(stay);
  root.append(box);
  document.body.append(root);
  stay.focus();
  return root;
}
