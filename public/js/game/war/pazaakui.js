// Galactic War fork (GPL-3.0-or-later): the pazaak table, opened from the commander panel (rules and money: pazaak.js, decision 228).
// Only a view; the galaxy goes on behind it. Closing it during a match leaves the stake behind.
import {
  TABLE,
  SETS,
  TARGET,
  newMatch,
  newSet,
  playCard,
  endTurn,
  total,
  houseMove,
  account,
  maxStake,
  stake,
  payOut,
  reputation
} from './pazaak.js';
import { warStyle } from './warstyle.js';

const credits = n => '$' + Math.round(n || 0).toLocaleString('en-US');
const PAUSE = 900;

/** Who sits across the table, by the commander's faction. */
const HOUSE = {
  EMPIRE: { name: 'Lieutenant Varr', line: 'Off duty since the last inspection. Allegedly.' },
  REBELALLIANCE: { name: 'Chief Tolla Renn', line: 'Runs the hangar, and everything won in it.' },
  CRIMINALUNDERWORLD: { name: 'Ossik the Dealer', line: 'The deck is clean. He insists on saying so.' },
  CIS: { name: 'Tactical droid TJ-55', line: 'Has calculated your odds, and will share them if asked. Or if not asked.' }
};
const LINES = {
  start: ['Deal.', 'Republic Senate rules? No. Mine.', 'Your credits, your funeral.'],
  won: ['Hm. Beginner’s luck.', 'Take it. You’ll be back.', 'I’ll find that in the fuel budget.'],
  lost: ['A pleasure doing business.', 'The fleet thanks you for your donation.', 'Put it down as ammunition.']
};

const CSS = `
.gw-pz { z-index: 10001; }
.gw-pz-box { width: min(calc(780px * var(--eaw-k, 1)), 97vw); max-height: 94vh; overflow: auto; }
.gw-pz p { margin: 5px 0; color: var(--gw-dim); }
.gw-pz-top { display: flex; justify-content: space-between; align-items: center; gap: 12px; }
.gw-pz-sides { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin: 12px 0; }
.gw-pz-side { padding: 9px 11px; }
.gw-pz-side.on { box-shadow: 0 0 0 1px #b8923f, 0 0 10px rgba(255,194,90,.35); }
.gw-pz-name { display: flex; justify-content: space-between; align-items: baseline; } .gw-pz-name b { font: 400 calc(13px * var(--eaw-k, 1))/1.4 var(--eaw-bold, Arial); letter-spacing: .03em; color: var(--eaw-cream, #fdf8d4); }
.gw-pz-total { font: 400 calc(24px * var(--eaw-k, 1))/1.3 var(--eaw-bold, Arial); }
.gw-pz-total.bust { color: #ff8f80; } .gw-pz-pips { color: var(--gw-gold); letter-spacing: 3px; }
.gw-pz-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; margin-top: 8px; }
.gw-pz .gw-pz-card { display: grid; place-items: center; box-sizing: border-box; height: calc(50px * var(--eaw-k, 1)); padding: 0; border: 1px solid #3f9a6c; border-radius: 0; background: linear-gradient(#1d5c40, #0e3324); box-shadow: inset 0 0 0 2px rgba(0,0,0,.35), inset 0 1px 0 3px rgba(255,255,255,.08); color: #eafff3; font: 400 calc(17px * var(--eaw-k, 1))/1 var(--eaw-bold, Arial); text-shadow: 1px 1px 0 rgba(0,0,0,.7); }
.gw-pz .gw-pz-card.none { border: 1px dashed #2a4675; background: none; box-shadow: none; }
.gw-pz .gw-pz-card.plus { background: linear-gradient(#2660ad, #12305c); border-color: #6aa2ee; } .gw-pz .gw-pz-card.minus { background: linear-gradient(#a03a3a, #561c1c); border-color: #dd7a7a; }
.gw-pz button.gw-pz-card { width: calc(54px * var(--eaw-k, 1)); cursor: pointer; } .gw-pz button.gw-pz-card:hover:not(:disabled) { filter: brightness(1.3); } .gw-pz button.gw-pz-card:disabled { opacity: .45; cursor: default; }
.gw-pz-one { display: flex; } .gw-pz-one button + button { border-left: 0 !important; }
.gw-pz-row { display: flex; flex-wrap: wrap; gap: 9px; align-items: center; margin-top: 8px; min-height: calc(52px * var(--eaw-k, 1)); }
.gw-pz .gw-pz-say { min-height: 22px; color: var(--gw-gold); }
@media (max-width: 560px) { .gw-pz-sides { gap: 8px; } .gw-pz .gw-pz-card { height: 40px; } }
`;

export function openPazaak(commander, onChange = () => {}) {
  document.querySelector('.gw-pz')?.remove();
  warStyle('gw-pz-css', CSS);
  const s = commander.state,
    now = () => commander.g.time,
    house = HOUSE[String(commander.faction).toUpperCase()] || HOUSE.CRIMINALUNDERWORLD,
    say = list => list[Math.floor(Math.random() * list.length)],
    root = document.createElement('div'),
    box = document.createElement('div');
  let m = null,
    bet = 0,
    word = house.line,
    sure = false,
    timer = 0;
  root.className = 'gw-pz gw-ui gw-veil';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', 'Pazaak');
  box.className = 'gw-pz-box gw-frame';
  box.tabIndex = -1; // holds the focus in the house's turn: a stray Enter must not leave the table
  root.append(box);

  const playing = () => !!m && m.winner === null;
  const leave = () => {
    if (playing() && !sure) {
      sure = true;
      word = `Leave now and ${credits(bet)} stays on the table.`;
      return draw();
    }
    clearTimeout(timer);
    root.remove();
    onChange();
  };
  // the galaxy's own input handlers must not see what happens in here
  for (const ev of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'wheel', 'click', 'contextmenu'])
    root.addEventListener(ev, e => e.stopPropagation());
  root.addEventListener('keydown', e => {
    e.stopPropagation();
    if (e.key === 'Escape') return leave();
    if (e.key !== 'Tab') return;
    const all = [...box.querySelectorAll('button:not(:disabled)')],
      end = e.shiftKey ? all[0] : all.at(-1);
    if (document.activeElement !== end) return;
    e.preventDefault();
    (e.shiftKey ? all.at(-1) : all[0])?.focus();
  });

  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const button = (text, act, off = false) => {
    const b = el('button', 'gw-btn', text);
    b.type = 'button';
    b.disabled = off;
    b.onclick = act;
    return b;
  };

  function begin(amount) {
    if (!stake(s, amount, now())) return draw();
    commander.staked?.(amount); // a hosted war's host keeps the credits (seatlink.js)
    bet = amount;
    m = newMatch();
    word = say(LINES.start);
    sure = false;
    next();
  }
  /** After every turn: the house's move, or the end of the match. */
  function next() {
    clearTimeout(timer);
    sure = false;
    if (m.winner !== null) {
      if (m.winner === 0) commander.paid?.();
      word =
        m.winner === 0
          ? `You win ${credits(payOut(s, bet, now()))}. “${say(LINES.won)}”`
          : `You lose ${credits(bet)}. “${say(LINES.lost)}”`;
      onChange();
    } else if (m.result === null && m.turn === 1)
      timer = setTimeout(() => {
        const mv = houseMove(m);
        const end = () => (endTurn(m, mv.stand), next());
        if (mv.card < 0) return end();
        playCard(m, mv.card, mv.minus);
        draw();
        timer = setTimeout(end, PAUSE);
      }, PAUSE);
    draw();
  }

  function side(i) {
    const d = el('div', `gw-pz-side gw-box${m.turn === i && m.result === null ? ' on' : ''}`),
      n = total(m, i),
      head = el('div', 'gw-pz-name'),
      line = el('div', 'gw-pz-name'),
      grid = el('div', 'gw-pz-grid');
    head.append(
      el('b', '', i ? house.name : s.name || 'You'),
      el('span', 'gw-pz-pips', '●'.repeat(m.sets[i]) + '○'.repeat(SETS - m.sets[i]))
    );
    line.append(el('span', `gw-pz-total${n > TARGET ? ' bust' : ''}`, n), el('span', '', m.stood[i] ? 'Standing' : ''));
    for (let k = 0; k < 9; k++) {
      const c = m.table[i][k];
      grid.append(el('div', `gw-pz-card${c === undefined ? ' none' : ''}`, c ?? ''));
    }
    d.append(head, line, grid);
    if (i) d.append(el('p', '', `${m.hands[1].length} side cards left`));
    return d;
  }

  function draw() {
    const had = document.activeElement?.textContent;
    box.textContent = '';
    const top = el('div', 'gw-pz-top'),
      a = account(s, now());
    top.append(el('h2', 'gw-h', 'Pazaak'), button(playing() && sure ? 'Leave the stake' : 'Leave the table', leave));
    box.append(top, el('p', '', `You have ${credits(s.credits)}. The house has ${credits(a.purse)}. ${reputation(a)}.`));
    const spoken = el('p', 'gw-pz-say', word);
    spoken.setAttribute('role', 'status');
    if (m) {
      const sides = el('div', 'gw-pz-sides');
      sides.append(side(0), side(1));
      box.append(sides);
    } else
      box.append(
        el(
          'p',
          '',
          `Get closer to ${TARGET} than ${house.name} without going over. Each turn draws a card; then you may play one of your four side cards, which must last the whole match. First to ${SETS} sets wins. The house keeps ${TABLE.cut * 100}% of what you win.`
        )
      );
    box.append(spoken);
    const row = el('div', 'gw-pz-row');
    if (playing() && m.result !== null) {
      row.append(
        el('span', '', m.result < 0 ? 'A tie. Nobody takes the set.' : m.result ? `${house.name} takes the set.` : 'You take the set.'),
        button('Next set', () => (newSet(m), next()))
      );
    } else if (playing()) {
      const mine = m.turn === 0;
      m.hands[0].forEach((c, i) => {
        const card = el('span', 'gw-pz-one');
        row.append(card);
        for (const minus of c.kind === '±' ? [false, true] : [c.kind === '-']) {
          const b = button(`${minus ? '−' : '+'}${c.n}`, () => ((sure = false), playCard(m, i, minus), draw()), !mine || m.played);
          b.className = `gw-pz-card ${minus ? 'minus' : 'plus'}`;
          b.title = c.kind === '±' ? 'One card: plays as either' : 'Side card';
          b.setAttribute('aria-label', `Play side card ${minus ? 'minus' : 'plus'} ${c.n}`);
          card.append(b);
        }
      });
      row.append(
        button('End turn', () => (endTurn(m), next()), !mine),
        button('Stand', () => (endTurn(m, true), next()), !mine)
      );
    } else {
      const most = maxStake(s, now());
      row.append(el('span', '', m ? 'Again?' : 'Your stake:'));
      for (const n of TABLE.stakes) row.append(button(credits(n), () => begin(n), n > most));
      row.append(button(`All in (${credits(most)})`, () => begin(maxStake(s, now())), most < 1));
    }
    box.append(row);
    if (!playing())
      box.append(
        el(
          'p',
          'gw-pz-note',
          `This is gambling. The house keeps ${TABLE.cut * 100}% of what you win: over an evening it comes out ahead, not you.`
        )
      );
    const all = [...box.querySelectorAll('button:not(:disabled)')];
    (
      all.find(b => b.textContent === had) ||
      all.find(b => ['End turn', 'Next set'].includes(b.textContent)) ||
      (!playing() && all[1]) ||
      box
    )?.focus();
  }
  document.body.append(root);
  draw();
}
