// Galactic War fork (GPL-3.0-or-later): the list of ships in a war battle, held up with a key as a shooter's scoreboard is, and the one
// line at the top of the screen that stands in for the box of decision 375. What it says, and to whom, is rosterlist.js.
//
// The key (Tab, 'WAR_ROSTER' in keybinds.js) has other work in some views: the next enemy while flying, the holocron over the tactical
// view. There a short press does that as ever, and a longer one shows the list. It is up for as long as the key is down.
//
// The page never takes the mouse or the focus for it, and works out nothing for the list while it is down. In a hosted war the host
// sends the tally and what a side's own players may know beyond the battle itself (war/battleseating.mjs); in a battle on this page
// both are read from its world.
import { db } from '../../gamedata.js';
import { iconUrl } from '../../icons.js';
import { iconNameFor } from '../hud.js';
import { keysOf, keyNames, pressed } from '../keybinds.js';
import { commanderFace, defaultPortrait } from './avatar.js';
import { isWarBattle } from './battlemap.js';
import { marksOf, noteLoss, ownTally, ownWaiting, rosterLines, rosterModel } from './rosterlist.js';
import { warStyle } from './warstyle.js';

const TAP = 180, // ms: a shorter press is for the key's other work
  EVERY = 300, // ms between looks while the list is up
  LINE_EVERY = 1000, // ... at the line
  TALLY_EVERY = 3000, // ... and at the battle's numbers, where the page counts them itself (the host's pace)
  CRAMPED = 4; // how many steps the list can shrink by before it is scaled as a whole

const FONT = 'Bahnschrift,"DIN Alternate",Rajdhani,"Segoe UI",system-ui,sans-serif';
const CSS = `
#gw-line{position:fixed;top:2px;left:50%;transform:translateX(-50%);z-index:45;pointer-events:none;white-space:nowrap;font:600 calc(10.5px*min(var(--gw-r,1),1.35))/1.25 ${FONT};letter-spacing:.06em;color:rgba(225,234,244,.72);text-shadow:0 1px 2px #000,0 0 4px rgba(0,0,0,.8)}
#gw-line b{font-weight:600;color:#7cc7ff}#gw-line i{font-style:normal;color:#ff9a88}#gw-line b+i:before,#gw-line i+i:before,#gw-line span:before{content:"|";margin:0 .8em;color:rgba(255,255,255,.35)}
#gw-roster{position:fixed;inset:0;z-index:65;display:flex;align-items:center;justify-content:center;pointer-events:none;--i:24px;--f:12px;--w:205px;--g:3px;--p:30px;font:600 calc(var(--f)*var(--gw-r,1))/1.25 ${FONT};color:#eef3f8}
#gw-roster *{box-sizing:border-box}
#gw-roster.c1{--i:20px;--f:11px;--w:180px;--g:2px;--p:26px}#gw-roster.c2{--i:16px;--f:10px;--w:150px;--g:1px;--p:22px}
#gw-roster.c3{--i:14px;--f:9.5px;--w:132px;--g:0px;--p:18px}#gw-roster.c4{--i:12px;--f:9px;--w:118px;--g:0px;--p:16px}
#gw-roster>div{width:min(calc(1210px*var(--gw-r,1)),96vw);padding:calc(14px*var(--gw-r,1)) calc(20px*var(--gw-r,1));background:linear-gradient(180deg,rgba(14,20,28,.95),rgba(6,10,16,.94));border-top:2px solid #eef3f8;box-shadow:0 24px 60px rgba(0,0,0,.55),0 0 0 1px rgba(255,255,255,.06)}
#gw-roster header{display:flex;justify-content:space-between;align-items:baseline;gap:20px;padding-bottom:.6em;margin-bottom:.7em;border-bottom:1px solid rgba(255,255,255,.12)}
#gw-roster h2{margin:0;font:600 calc(18px*var(--gw-r,1))/1.2 ${FONT};letter-spacing:.2em;text-transform:uppercase}
#gw-roster .r-q{color:rgba(225,234,244,.62);font-weight:500}#gw-roster .r-cap{font-size:.86em;letter-spacing:.14em;text-transform:uppercase;color:rgba(225,234,244,.62)}
#gw-roster .r-cols{display:grid;grid-template-columns:minmax(0,1fr) calc(190px*var(--gw-r,1));gap:calc(20px*var(--gw-r,1))}
#gw-roster .r-cols.r-all{grid-template-columns:repeat(var(--n),minmax(0,1fr))}
#gw-roster .r-side{font-size:1.15em;letter-spacing:.1em;text-transform:uppercase;color:#ff7a64}#gw-roster .r-side.r-own{color:#7cc7ff}
#gw-roster .r-half{display:grid;grid-template-columns:minmax(0,1.55fr) minmax(0,1fr);gap:0 calc(16px*var(--gw-r,1))}
#gw-roster .r-who{padding:calc(3px + var(--g)*2) 0;border-top:1px solid rgba(255,255,255,.09)}
#gw-roster .r-hd{display:flex;align-items:center;gap:.7em;min-width:0;margin-bottom:var(--g)}
#gw-roster .r-hd .r-nm{font-size:1.08em;letter-spacing:.05em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}#gw-roster .r-me .r-hd .r-nm{color:#7cc7ff}
#gw-roster .r-hd .r-q{white-space:nowrap;margin-left:auto}
#gw-roster .r-face{flex:none;width:calc(var(--p)*var(--gw-r,1));height:calc(var(--p)*var(--gw-r,1));object-fit:cover;background:#0b1118;box-shadow:0 0 0 1px rgba(255,255,255,.25)}
#gw-roster .r-list{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,calc(var(--w)*var(--gw-r,1))),1fr));gap:var(--g) .8em;align-content:start}
#gw-roster .r-ln{display:flex;align-items:center;gap:.5em;min-width:0;white-space:nowrap}
#gw-roster .r-ic{flex:none;width:calc(var(--i)*var(--gw-r,1));height:calc(var(--i)*var(--gw-r,1));background:#000 center/contain no-repeat}
#gw-roster .r-tx{min-width:0;flex:1}#gw-roster .r-tx>div{display:flex;gap:.4em;min-width:0}#gw-roster .r-t{overflow:hidden;text-overflow:ellipsis}
#gw-roster .r-n{flex:none;color:#fff}#gw-roster .r-tag{flex:none;font-size:.82em;letter-spacing:.06em;text-transform:uppercase;color:#ffd27a}#gw-roster .r-tag.r-scout,#gw-roster .r-tag.r-you{color:#7cc7ff}#gw-roster .r-tag.r-st{color:#ffb38a}
#gw-roster .r-hp{display:flex;gap:2px;height:2px;margin-top:1px}#gw-roster .r-hp i{flex:1;max-width:5em;background:rgba(255,255,255,.16)}#gw-roster .r-hp u{display:block;height:100%;background:#eef3f8}#gw-roster .r-hp u.r-low{background:#ff7a64}
#gw-roster .r-foe{padding-bottom:.8em;margin-bottom:.8em;border-bottom:1px solid rgba(255,255,255,.09)}#gw-roster .r-foe:last-child{border:0;margin:0}
#gw-roster .r-num{display:flex;justify-content:space-between;gap:.8em;padding:.12em 0}#gw-roster .r-num b{font-weight:600;font-variant-numeric:tabular-nums}
`;

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const typeName = t => db.t(t.str('Text_ID')) || t.name.replace(/_/g, ' ');
const sideName = f => db.t(db.faction(f)?.str('Text_ID') || '') || f || 'Others';
const many = (n, one, more = one + 's') => `${n} ${n === 1 ? one : more}`;
const TAGS = { flagship: 'flagship', scout: 'scout', mega: 'mega ship', hero: 'hero', you: 'you' };
const STATES = { arriving: 'jumping in', leaving: 'jumping out' };

const icons = new Map();
/** The class that shows a type's icon: the picture stands in the page's styles once, not in every line. */
function iconClass(type) {
  let c = icons.get(type);
  if (c !== undefined) return c;
  const url = iconUrl(iconNameFor(type));
  c = url ? 'gw-ri' + icons.size : '';
  icons.set(type, c);
  if (url) {
    let st = document.getElementById('gw-roster-icons');
    if (!st) {
      st = document.createElement('style');
      st.id = 'gw-roster-icons';
      document.head.append(st);
    }
    st.append(`#gw-roster .${c}{background-image:url("${url}")}\n`);
  }
  return c;
}

const bar = f => `<i><u${f < 0.3 ? ' class="r-low"' : ''} style="width:${Math.max(4, Math.ceil(f * 20) * 5)}%"></u></i>`;
/** One bar for each ship, or the whole kind's when they are many. */
const bars = h => (h.length > 6 ? bar(h.reduce((a, b) => a + b, 0) / h.length) : h.map(bar).join(''));

/** `single`: Battlefront's craft on the field fly one by one, so their number is no number of squadrons. */
function lineHtml(l, mine, single) {
  const tags = l.marks.map(m => `<span class="r-tag r-${m}">${TAGS[m]}</span>`).join(''),
    state = STATES[l.state] ? `<span class="r-tag r-st">${STATES[l.state]}</span>` : '',
    health = l.health.length && !l.craft && (mine || l.marks.includes('flagship') || l.marks.includes('hero'));
  return (
    `<div class="r-ln"><span class="r-ic ${iconClass(l.type)}"></span><div class="r-tx"><div><span class="r-t">${esc(single && l.craft ? typeName(l.type).replace(/ Squadrons?$/, '') : typeName(l.type))}</span>` +
    `${l.n > 1 || l.craft ? `<span class="r-n">×${l.n}</span>` : ''}${tags}${state}</div>${health ? `<div class="r-hp">${bars(l.health)}</div>` : ''}</div></div>`
  );
}
const list = (lines, mine, single = false) => `<div class="r-list">${lines.map(l => lineHtml(l, mine, single)).join('')}</div>`;

function ownerHtml(o, { face, score, calls, waits, single }) {
  const me = o.kind === 'me',
    named = o.name && !/^(You|Commander)$/.test(o.name),
    name = me
      ? named
        ? `You: ${o.name}`
        : 'You'
      : o.kind === 'computer'
        ? `${sideName(o.faction)}, the computer's`
        : o.name || 'A commander',
    stats = [
      me && score ? `your own guns: ${many(score.kills, 'kill')}, ${score.points} points` : '',
      o.killed ? `${o.killed} destroyed` : '',
      o.lost ? `${many(o.lost, 'ship')} lost` : '',
      o.go ? 'leaving the battle' : ''
    ].filter(Boolean),
    note = !o.coming.some(l => l.state !== 'arriving')
      ? ''
      : o.hold
        ? me
          ? calls
          : 'Waiting for their commander’s call'
        : me
          ? waits
          : 'In reserve';
  return (
    `<div class="r-who r-${o.kind}"><div class="r-hd">${face ? `<img class="r-face" alt="" src="${esc(face)}">` : ''}<span class="r-nm">${esc(name)}</span>` +
    `<span class="r-q">${esc(stats.join(' · '))}</span></div><div class="r-half"><div>` +
    `${o.here.length ? list(o.here, me, single) : `<span class="r-q">${me ? 'No ship of yours is in the battle' : 'None in the battle'}</span>`}</div>` +
    `<div>${note ? `<div class="r-q">${esc(note)}</div>` : ''}${list(o.coming, me)}</div></div></div>`
  );
}

function sideHtml(s, craft, inSight) {
  const row = (n, what) => `<div class="r-num"><span class="r-q">${what}</span><b>${n}</b></div>`;
  return (
    `<div class="r-foe"><div class="r-side">${esc(sideName(s.faction))}</div>${row(s.ships, `Ships ${inSight ? 'in sight' : 'in the battle'}`)}` +
    `${s.squads ? row(s.squads, craft === 'craft' ? 'Fighters and other craft' : 'Squadrons') : ''}${inSight ? '' : row(s.coming, 'Still to come')}${s.orbit ? row(s.orbit, 'In orbit, for the next battle') : ''}` +
    `${s.built ? row(s.built, 'Structures') : ''}${s.built && !s.ships && !s.squads && !s.coming ? `<div class="r-q">${esc(s.names.join(', '))}</div>` : ''}` +
    `${s.yields === undefined ? '' : `<div class="r-q">Gives up ${s.yields ? `in ${s.yields} s` : 'now'}</div>`}${s.here ? list(s.here, false, craft === 'craft') : ''}</div>`
  );
}

/** Puts the line and the list on the page of a war battle. Before the pilot's own keys are bound (main.js), so that this one comes first. */
export function installRoster(game) {
  if (typeof document === 'undefined' || game.setup?.attract || game.setup?.benchmark || !isWarBattle(game.setup || {})) return;
  const session = game.setup.shooterNet?.session || null,
    lost = new Map(), // ships lost, where no host counts them
    broken = new Set(), // portraits whose picture isn't there
    replays = new WeakSet(),
    offs = [];
  let line = null,
    board = null,
    code = '', // the key that is down
    waiting = 0, // ... and not yet long enough
    press = null,
    drawn = '',
    size = '',
    rows = null,
    marks = null,
    countedAt = -Infinity;
  const watching = () => !!(game.observer || game.setup.shooterNet?.spectator),
    craft = () => (game.spaceShooter ? 'craft' : 'squadrons'), // (Battlefront flies them one by one)
    listen = (to, ev, fn, opts) => {
      to.addEventListener(ev, fn, opts);
      offs.push(() => to.removeEventListener(ev, fn, opts));
    };
  if (session) {
    const off = session.on('message', (from, m) => {
      if (m?.k === 'war-roster') marks = m.list;
      // decision 426
      if (m?.k === 'war-held') game.spaceShooter?.announce?.(`${sideName(m.faction)}: beaten here, no more ships come in`, 'good');
      if (m?.k !== 'war-tally') return;
      rows = m.rows;
      showLine();
    });
    if (typeof off === 'function') offs.push(off);
  } else {
    const heard = game.onEvent;
    game.onEvent = function (kind, d) {
      if (kind === 'killed') noteLoss(lost, d?.unit);
      return heard.call(this, kind, d);
    };
  }
  // (what the host said while this page was loading: seatbattle.js)
  const tally = () => {
      if (session) {
        const all = rows || session.tally || null,
          own = watching() || game.spaceShooter ? -1 : game.world.teams.indexOf(game.human?.team);
        // (in an RTS battle the host's tally leaves out what a commander calls in themselves)
        return all && own >= 0 ? all.map((r, i) => (i === own ? { ...r, coming: ownWaiting(game.world, game.human.team) } : r)) : all;
      }
      if (performance.now() - countedAt > TALLY_EVERY && game.world) {
        countedAt = performance.now();
        rows = ownTally(game.world, watching() ? null : game.human, typeName);
      }
      return rows;
    },
    known = () => (session ? marks || session.roster || [] : marksOf(game.world, game.human?.team, { lost }));

  const busy = () =>
    game.over ||
    game.modeSuspended ||
    !!game.menus?.open ||
    !!game.chatDlg ||
    /^(intro|over)$/.test(game.spaceShooter?.state || '') ||
    !!(game.spaceShooter?.setEl && !game.spaceShooter.setEl.classList.contains('hidden'));

  // ---- the line ----

  function showLine() {
    const all =
        !busy() &&
        !document.body.classList.contains('hud-hidden') &&
        !(game.spaceShooter ? document.body.classList.contains('ss-scene') : game.cine?.on)
          ? tally()
          : null,
      w = game.world,
      forms = all
        ? rosterLines(all, watching() ? -1 : w.teams.indexOf(game.human?.team), (i, f) => sideName(f ?? w.teams[i]?.factionName), craft())
        : [];
    if (!forms.length) {
      line?.remove();
      line = null;
      return;
    }
    if (!line) {
      warStyle('gw-roster-css', CSS);
      line = document.createElement('div');
      line.id = 'gw-line';
      document.body.append(line);
    }
    zoom();
    // (between the two rows of heroes, which reach the top of the screen)
    const edge = (id, side) => {
        const r = [...(document.getElementById(id)?.children || [])].map(e => e.getBoundingClientRect()).filter(b => b.width);
        return !r.length ? 0 : side === 'left' ? Math.max(...r.map(b => b.right)) : innerWidth - Math.min(...r.map(b => b.left));
      },
      room = innerWidth - 2 * Math.max(8, edge('hero_evil', 'left'), edge('hero_good', 'right')) - 16,
      key = keysOf('WAR_ROSTER').length ? `<span>${esc(keyNames(keysOf('WAR_ROSTER').slice(0, 1)))}: ships</span>` : '',
      texts = forms.map(f => f.map(([own, t]) => (own ? `<b>${esc(t)}</b>` : `<i>${esc(t)}</i>`)).join('') + key),
      mark = texts[0] + room;
    if (line.dataset.mark === mark) return;
    line.dataset.mark = mark;
    for (const t of texts) {
      line.innerHTML = t;
      if (line.offsetWidth <= room) break;
    }
  }
  function zoom() {
    const k = String(Math.round(Math.max(1, Math.min(1.8, innerWidth / 1280, innerHeight / 720)) * 100) / 100);
    if (document.documentElement.style.getPropertyValue('--gw-r') !== k) document.documentElement.style.setProperty('--gw-r', k);
  }

  // ---- the list ----

  function faceOf(o) {
    if (o.kind === 'computer') return '';
    const url = commanderFace({ avatar: o.avatar, faction: o.faction, name: o.name });
    return broken.has(url) ? defaultPortrait(o.faction, o.name) : url;
  }
  function draw() {
    if (!board) return;
    if (busy()) return close();
    const w = game.world,
      ss = game.spaceShooter,
      net = game.spaceNet,
      model = rosterModel({
        w,
        rows: tally(),
        viewer: game.human,
        watching: watching(),
        marks: watching() ? [] : known(),
        me: ss?.ent || ss?.me || null,
        unitAt: id => (session ? net?.mirror?.byW.get(id) : w.units.find(u => u.id === id)) || null
      }),
      own = model.sides.find(s => s.mine),
      others = model.sides.filter(s => !s.mine),
      word = craft(),
      calls = keysOf('WAR_FLEET').length
        ? `Waiting for your call: ${keyNames(keysOf('WAR_FLEET').slice(0, 1)).replace(/Shift(?=\w)/g, 'Shift+')}`
        : 'Waiting for your call',
      waits = ss ? 'In reserve, comes as there is room' : 'In reserve, for you to call in',
      total = s =>
        [many(s.ships, 'ship'), s.squads ? `${s.squads} ${word}` : '', s.built ? many(s.built, 'structure') : '']
          .filter(Boolean)
          .join(', ');
    const html =
      `<div><header><h2>Ships in the battle</h2><span class="r-cap">Let go of ${esc(keyNames([code]))} to close</span></header>` +
      (own
        ? `<div class="r-cols"><div><div class="r-half"><div><span class="r-side r-own">${esc(sideName(own.faction))}</span> <span class="r-q">in the battle: ${total(own)}</span></div>` +
          `<div class="r-q" style="align-self:end">Still to come: ${own.coming}</div></div>` +
          own.owners.map(o => ownerHtml(o, { face: faceOf(o), score: ss?.score, calls, waits, single: !!ss })).join('') +
          `</div><div>${others.map(s => sideHtml(s, word, !!w.fog)).join('')}</div></div>`
        : `<div class="r-cols r-all" style="--n:${Math.max(1, others.length)}">${others.map(s => sideHtml(s, word, false)).join('')}</div>`) +
      '</div>';
    const now = innerWidth + 'x' + innerHeight;
    if (html === drawn && now === size) return;
    drawn = html;
    zoom();
    board.innerHTML = html;
    fit(now !== size);
    size = now;
  }
  let step = 0;
  /** As large as it fits: smaller lines, more of them side by side, and at the very end the whole thing scaled. */
  function fit(anew) {
    const box = board.firstElementChild,
      most = innerHeight * 0.95,
      at = n => {
        board.className = n ? 'c' + n : '';
        return box.offsetHeight;
      };
    if (anew) step = 0;
    // (it grows back only by a clear margin, so that a ship more or less doesn't make it jump)
    if (step && at(step - 1) < most * 0.92) step--;
    while (at(step) > most && step < CRAMPED) step++;
    const over = box.offsetHeight / most;
    box.style.transform = over > 1 ? `scale(${1 / over})` : '';
  }
  function open() {
    waiting = 0;
    if (board || busy()) return;
    warStyle('gw-roster-css', CSS);
    board = document.createElement('div');
    board.id = 'gw-roster';
    board.setAttribute('role', 'status');
    board.addEventListener(
      'error',
      e => {
        const url = e.target.getAttribute?.('src');
        if (!url || broken.has(url)) return;
        broken.add(url);
        draw();
      },
      true
    );
    document.body.append(board);
    drawn = size = '';
    draw();
    board && (board.timer = setInterval(draw, EVERY));
  }
  function close() {
    clearInterval(board?.timer);
    board?.remove();
    board = null;
  }
  function letGo() {
    clearTimeout(waiting);
    waiting = 0;
    code = '';
    press = null;
    close();
  }

  // ---- the key ----

  const typing = e => /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || '') || !!e.target?.isContentEditable;
  /** Whether a short press means something else here. On the launch screen and while dead it does not: the list comes at once. */
  const hasOtherWork = () => !/^(deploy|dead)$/.test(game.spaceShooter?.state || '');
  const again = (type, k) => {
    const e = new KeyboardEvent(type, { ...k, bubbles: true, cancelable: true });
    replays.add(e);
    (document.body || document).dispatchEvent(e);
  };
  listen(
    window,
    'keydown',
    e => {
      if (replays.has(e)) return;
      if (code && e.code === code) {
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
      if (code || busy() || typing(e) || !pressed(e, 'WAR_ROSTER')) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.repeat) return;
      code = e.code;
      press = { key: e.key, code: e.code, shiftKey: e.shiftKey, ctrlKey: e.ctrlKey, altKey: e.altKey };
      if (hasOtherWork()) waiting = setTimeout(open, TAP);
      else open();
    },
    true
  );
  listen(
    window,
    'keyup',
    e => {
      if (replays.has(e) || !code || e.code !== code) return;
      const tapped = waiting ? press : null;
      letGo();
      if (!tapped || busy()) return;
      again('keydown', tapped);
      again('keyup', tapped);
    },
    true
  );
  listen(window, 'blur', letGo);
  listen(document, 'visibilitychange', () => document.hidden && letGo());

  const timer = setInterval(() => {
    if (!game.over && !game.modeSuspended) return showLine();
    clearInterval(timer);
    letGo();
    line?.remove();
    line = null;
    for (const off of offs) off();
  }, LINE_EVERY);
}
