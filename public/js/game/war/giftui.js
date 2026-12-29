// Galactic War fork (GPL-3.0-or-later): the commander panel's page for giving credits to the faction (ai/gifts.js, DESIGN.md §6
// decision 380): one amount on top, and under it the four things it can go to.
import { db } from '../../gamedata.js';
import { GIFTS } from './ai/gifts.js';
import { section } from './commanderui.js';
import { warStyle } from './warstyle.js';

const AMOUNTS = [10000, 50000, 100000, 500000];
const money = n => '$' + Math.round(n || 0).toLocaleString('en-US');
const typeName = name => db.t(db.type(name)?.str('Text_ID')) || name;
const CSS = `
.gw-gifts input,.gw-gifts select{font:inherit;padding:4px 6px;background:#0a1526;color:#edf2fb;border:1px solid #4a74b8}
.gw-gifts input:focus-visible,.gw-gifts select:focus-visible{outline:2px solid #cfe2ff;outline-offset:1px}
.gw-gifts .row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.gw-gifts .row>.grow{flex:1;min-width:12em}
`;

const make = (tag, props = {}, ...kids) => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids);
  return e;
};
const bar = (have, need, label) => {
  const i = make('i'),
    b = make('div', { className: 'gw-bar' }, i);
  i.style.width = `${Math.min(100, Math.round((100 * have) / Math.max(1, need)))}%`;
  b.style.margin = '6px 0';
  b.setAttribute('role', 'progressbar');
  b.setAttribute('aria-label', label);
  b.setAttribute('aria-valuenow', String(Math.round((100 * have) / Math.max(1, need))));
  return b;
};

/** The page's parts; `view` keeps what is typed and picked while the panel draws itself anew. None where nothing can be given. */
export function giftSection(commander, view, again) {
  const now = commander.gifts?.();
  if (!now || !commander.state.flagship) return [];
  warStyle('gw-gifts-css', CSS);
  const s = commander.state,
    { g } = commander,
    mine = String(commander.faction).toUpperCase(),
    place = i => db.t(g.planets[i]?.type.str('Text_ID')) || g.planets[i]?.name || '',
    buttons = [];
  view.amount ??= AMOUNTS[1];
  const part = (title, note, text) => {
    const d = section(title, note);
    d.classList.add('gw-gifts');
    if (text) d.append(make('div', { className: 'gw-dim gw-small', textContent: text }));
    return d;
  };
  /** A button that gives the amount above to `kind`; `most`: no more than this is taken. */
  const giver = (kind, target = () => null, most = Infinity) => {
    const b = make('button', { type: 'button', className: 'gw-btn' });
    const sync = () => {
      const n = Math.min(view.amount || 0, Math.ceil(most)),
        why = n < GIFTS.least ? `Give at least ${money(GIFTS.least)}.` : s.credits < n ? 'You don’t have that much.' : '';
      b.textContent = `Give ${money(n)}`;
      b.disabled = !!why;
      b.title = why;
    };
    b.onclick = () => {
      const done = commander.donate(kind, view.amount, target());
      view.said = done.why || (done.took ? `Given: ${money(done.took)}.` : 'Sent.');
      again();
    };
    buttons.push(sync);
    sync();
    return b;
  };

  // how much
  const top = part(
    'Give to your side',
    `You have ${money(s.credits)}`,
    'The computer runs your side and spends what you give. Gifts are final.'
  );
  const field = make('input', { type: 'number', min: GIFTS.least, step: 1000, value: view.amount });
  field.style.width = '9em';
  field.setAttribute('aria-label', 'Credits to give');
  const row = make('div', { className: 'row' });
  row.style.marginTop = '8px';
  const set = n => {
    view.amount = Math.max(0, Math.floor(n) || 0);
    for (const f of buttons) f();
  };
  field.oninput = () => set(+field.value);
  for (const n of [...AMOUNTS, null]) {
    const b = make('button', { type: 'button', className: 'gw-btn', textContent: n ? money(n) : 'All' });
    b.onclick = () => {
      set(n ?? s.credits);
      field.value = view.amount;
    };
    row.append(b);
  }
  row.append(field);
  top.append(row);
  const said = make('div', { className: 'gw-small', textContent: view.said || '' });
  said.setAttribute('role', 'status');
  said.style.cssText = 'color:#f2c744;margin-top:6px;min-height:1.2em';
  top.append(said);

  // by itself on every payday (decision 460)
  const on = Number.isFinite(s.overflow),
    auto = part(
      'Automatic donation',
      on ? `over ${money(s.overflow)}` : 'off',
      'Each payday, whatever you have over this amount goes to the war chest.'
    ),
    keep = make('input', { type: 'number', min: 0, step: 10000, value: (view.keep ??= on ? s.overflow : 200000) }),
    turn = (label, n) => {
      const b = make('button', { type: 'button', className: 'gw-btn', textContent: label });
      b.onclick = () => {
        commander.setOverflow(n());
        again();
      };
      return b;
    },
    r0 = make(
      'div',
      { className: 'row' },
      keep,
      turn(on ? 'Change' : 'Turn on', () => view.keep)
    );
  keep.style.width = '9em';
  keep.setAttribute('aria-label', 'Credits to keep');
  keep.oninput = () => (view.keep = Math.max(0, Math.floor(+keep.value) || 0));
  if (on) r0.append(turn('Turn off', () => null));
  r0.style.marginTop = '8px';
  auto.append(r0);

  // the superweapon
  const p = now.project;
  const project = part(
    'Superweapon',
    p ? `${money(p.have)} of ${money(p.cost)}` : '',
    p
      ? `Your side is saving for the ${p.name}. Every credit you give is one it doesn’t have to keep from its fleets.${p.blocked ? ' Its shipyard isn’t ready yet, so it won’t be started the moment it is paid for.' : ''}`
      : 'Your side is not saving for a superweapon now.'
  );
  if (p)
    project.append(
      bar(p.have, p.cost, p.name),
      giver('project', () => null, p.cost - p.have)
    );

  // a flagship for the fleets
  const f = now.flagship,
    flag = part(
      'A flagship for your side',
      f ? `${money(f.left)} of ${money(f.cost)}` : '',
      f
        ? `Commanders are paying for a ${typeName(f.type)}. She is laid down as soon as she is paid for, and joins a main fleet.`
        : now.choices.length
          ? 'Pick a mega ship: the computer builds her for one of its main fleets once she is paid for.'
          : 'Your side can’t build a mega ship now: every place is taken, or no yard builds one.'
    );
  const places = commander.megaLine();
  if (places) flag.append(make('div', { className: 'gw-small', textContent: places }));
  if (f)
    flag.append(
      bar(f.left, f.cost, typeName(f.type)),
      giver('flagship', () => f.type, f.cost - f.left)
    );
  else if (now.choices.length) {
    if (!now.choices.some(c => c.type === view.hull)) view.hull = now.choices[0].type;
    const pick = make(
      'select',
      { className: 'grow' },
      ...now.choices.map(c =>
        make('option', { value: c.type, textContent: `${typeName(c.type)} · ${money(c.cost)}`, selected: c.type === view.hull })
      )
    );
    pick.setAttribute('aria-label', 'Mega ship');
    pick.onchange = () => (view.hull = pick.value);
    const r = make(
      'div',
      { className: 'row' },
      pick,
      giver('flagship', () => view.hull)
    );
    r.style.marginTop = '8px';
    flag.append(r);
  }

  // the fleets
  const chest = part(
    'War chest',
    now.chest ? `${money(now.chest)} not spent yet` : '',
    `Ships for your side’s fleets and nothing else, also while it saves. They are at ${now.strength}% of full strength.`
  );
  const r1 = make('div', { className: 'row' }, giver('chest'));
  r1.style.marginTop = '8px';
  chest.append(r1);

  // a world
  const own = g.planets
      .filter(x => String(x.owner).toUpperCase() === mine && !x.destroyed && !x.background && !x.warPlaceholder)
      .map(x => ({ i: x.index, name: place(x.index) }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    here = commander.fleet?.()?.planet;
  if (!own.some(x => x.i === view.world)) view.world = own.some(x => x.i === here) ? here : own[0]?.i;
  const world = part(
    'Defend a world',
    '',
    'A better station, then outposts and guns, then more ships for its garrison. What it can’t use within a quarter of an hour, or has left if it falls, goes to the war chest.'
  );
  if (own.length) {
    const pick = make(
      'select',
      { className: 'grow' },
      ...own.map(x => make('option', { value: x.i, textContent: x.name, selected: x.i === view.world }))
    );
    pick.setAttribute('aria-label', 'World');
    pick.onchange = () => (view.world = +pick.value);
    const r = make(
      'div',
      { className: 'row' },
      pick,
      giver('world', () => view.world)
    );
    r.style.marginTop = '8px';
    world.append(r);
  }
  for (const w of now.worlds)
    world.append(make('div', { className: 'gw-small', textContent: `${place(w.p)}: ${money(w.left)} not spent yet` }));

  const parts = [top, auto, project, flag, chest, world];
  if (now.log.length) {
    const log = part('Latest gifts', `${money(now.total)} in all`);
    const to = { project: e => e.name, flagship: e => e.name, chest: () => 'war chest', world: e => place(e.p) };
    for (const e of now.log)
      log.append(
        make('div', {
          className: 'gw-small',
          textContent: `${e.who}: ${money(e.n)}, ${to[e.kind]?.(e) || ''}${e.auto ? ', over time' : ''}`
        })
      );
    if (now.by.length > 1)
      log.append(
        make('div', { className: 'gw-dim gw-small', textContent: 'Most given: ' + now.by.map(b => `${b.name} ${money(b.n)}`).join(' · ') })
      );
    parts.push(log);
  }
  return parts;
}
