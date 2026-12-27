// Galactic War fork (GPL-3.0-or-later): picking a flagship (DESIGN.md §6 decision 296). The ships come in tabs by class, as cards
// with the ship's picture, so a long list shows one short group at a time. Ships that can't be taken now are folded away below the
// others. Used by the start screen, after a lost fleet, and by the commander panel's flagship swap.
import { iconUrl } from '../../icons.js';
import { typeLabel } from './commander.js';
import { isMegaHull } from './ai/megaships.js';
import { holoPage, holoTabs } from './holo.js';
import { warStyle } from './warstyle.js';

/** Up to this many ships are shown together, without tabs. */
const FEW = 6;

export const SHIP_GROUPS = [
  ['destroyer', 'Destroyers'],
  ['battlecruiser', 'Battlecruisers'],
  ['carrier', 'Carriers'],
  ['battleship', 'Battleships'],
  ['mega', 'Mega ships']
];

/** A ship's group: by the class the game's own encyclopedia gives it, else by its size. */
export function shipGroup(type) {
  if (isMegaHull(type)) return 'mega';
  const said = [type.list('Encyclopedia_Unit_Class') || []].flat().join(' ').toUpperCase();
  for (const id of ['carrier', 'battlecruiser', 'battleship', 'destroyer']) if (said.includes(id.toUpperCase())) return id;
  const pop = type.num('Population_Value', 0);
  return pop < 14 ? 'destroyer' : pop < 20 ? 'battlecruiser' : 'battleship';
}

/** The groups that have ships, smallest ships first in each. `options`: [{ type, cost, block }]. */
export function groupShips(options) {
  const size = o => o.type.num('Population_Value', 0);
  return SHIP_GROUPS.map(([id, label]) => ({
    id,
    label,
    ships: options.filter(o => shipGroup(o.type) === id).sort((a, b) => size(a) - size(b))
  })).filter(g => g.ships.length);
}

/** What the game says the ship is made to fight; two versions of one hull often differ only in this. */
export function goodAgainst(type) {
  const m = /Anti(Fighter|Bomber|Corvette|Frigate|Capital)/i.exec(type.str('CategoryMask') || '');
  return m
    ? { FIGHTER: 'fighters', BOMBER: 'bombers', CORVETTE: 'corvettes', FRIGATE: 'frigates', CAPITAL: 'capital ships' }[m[1].toUpperCase()]
    : '';
}

const CSS = `
.gw-ships-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, calc(150px * var(--eaw-k, 1))), 1fr)); gap: 8px; }
.gw-ui .gw-btn.gw-ship { display: flex; flex-direction: column; align-items: center; gap: 3px; padding: 10px 8px; text-align: center; }
.gw-ship img { width: calc(52px * var(--eaw-k, 1)); height: calc(52px * var(--eaw-k, 1)); object-fit: contain; }
.gw-ship:disabled img { filter: grayscale(1); opacity: .55; }
.gw-ships-more { margin-top: 10px; }
.gw-ships-more summary { cursor: pointer; padding: 4px 0; color: var(--gw-dim); }
.gw-ships-more summary:focus-visible { outline: 2px solid #cfe2ff; outline-offset: 2px; }
.gw-ships-more .gw-ships-grid { margin-top: 6px; }
`;

const line = (text, cls = '') => {
  const d = document.createElement('span');
  d.className = cls;
  d.textContent = text;
  return d;
};

function card({ type, block }, price, onPick) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'gw-btn gw-ship';
  b.dataset.ship = type.name;
  const url = iconUrl(type.str('Icon_Name'));
  if (url) {
    const img = document.createElement('img');
    img.alt = '';
    img.src = url;
    b.append(img);
  }
  b.append(line(typeLabel(type)), line([`${type.num('Population_Value', 0)} pop`, price].filter(Boolean).join(' · '), 'gw-dim'));
  const against = goodAgainst(type);
  if (against) b.append(line(`Best against ${against}`, 'gw-dim'));
  if (block) {
    b.disabled = true;
    b.append(line(block, 'gw-dim'));
  } else b.onclick = () => onPick(type);
  return b;
}

/**
 * The picker, as an element. `options`: [{ type, cost, block }], `block` being why a ship can't be taken now.
 * `price(option)`: what to say of its cost. `view`: an object of the caller's that keeps the open tab when it draws this anew.
 */
export function shipPicker(options, onPick, { price = () => '', view = {} } = {}) {
  warStyle('gw-ships-css', CSS);
  const root = document.createElement('div'),
    all = groupShips(options),
    groups = options.length > FEW ? all : [{ id: 'all', label: '', ships: all.flatMap(g => g.ships) }],
    free = g => g.ships.filter(o => !o.block);
  const grid = ships => {
    const d = document.createElement('div');
    d.className = 'gw-ships-grid';
    for (const o of ships) d.append(card(o, price(o), onPick));
    return d;
  };
  const fill = (page, open) => {
    const can = free(open),
      cannot = open.ships.filter(o => o.block);
    if (can.length) page.append(grid(can));
    if (!cannot.length) return;
    const more = document.createElement('details'),
      head = document.createElement('summary'),
      reasons = new Set(cannot.map(o => o.block));
    more.className = 'gw-ships-more';
    more.open = !!view.more;
    more.ontoggle = () => (view.more = more.open);
    head.textContent = `${cannot.length} not available now${reasons.size === 1 ? `: ${[...reasons][0]}` : ''}`;
    more.append(head, grid(cannot));
    page.append(more);
  };
  const body = document.createElement('div');
  const draw = (dir = 0) => {
    if (!options.length) return;
    const open = groups.find(g => g.id === view.tab) || groups.find(g => free(g).length) || groups[0];
    root.querySelector('.gw-tabs')?.remove();
    if (groups.length > 1)
      root.prepend(
        holoTabs(
          groups.map(g => ({ id: g.id, label: g.label, note: free(g).length })),
          open.id,
          (id, way) => {
            view.tab = id;
            draw(way);
            root.querySelector(`[data-tab="${id}"]`)?.focus();
          },
          { label: 'Ship classes' }
        )
      );
    if (!body.isConnected) root.append(body);
    holoPage(body, page => fill(page, open), dir);
  };
  draw();
  return root;
}
