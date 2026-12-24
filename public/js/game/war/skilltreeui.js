// Galactic War fork (GPL-3.0-or-later): the officer's skill trees as a full window (docs/galactic-war/SKILLS.md, decision 218).
//
// Three trees side by side, drawn as holograms: each grows upward from a ground line, tier 1 at the bottom. A tier of two
// forks around the trunk and joins it again; a set bonus (tiers 3, 6 and 9) sits on the trunk, larger. The trunk is lit up
// to the tier reached. At its base, below the ground, is the slot's button: it lists the specializations by name, and
// the one picked goes there (decision 220). Its hover window has the totals the tree gives now.
// Only a view: the rules are skills.js and commander.js.
import { TREES, MAX_TREES, RESPEC_FEE, skillEffects, openTrees } from './skills.js';
import { skillPoints } from './commanderkit.js';
import { warStyle } from './warstyle.js';

const escapeHtml = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const credits = n => '$' + Math.round(n || 0).toLocaleString('en-US');

// the drawing's own units, one panel; the window scales it
const W = 300,
  STEP = 45,
  GROUND = 422,
  H = 484,
  MID = W / 2,
  FORK = 45;
const tierY = tier => GROUND - 38 - tier * STEP;

// line icons on a 24 unit square, drawn for this window
const ICONS = {
  plunder: '<path d="M3 9h18v10H3zM3 9l3-4h12l3 4M12 12v4"/>',
  outTough: '<path d="M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6zM8 12h8"/>',
  silent: '<path d="M3 3l18 18M4 12s3-6 8-6M20 12s-3 6-8 6"/>',
  underdog: '<path d="M4 20l5-9 4 5 7-12M15 4h5v5"/>',
  strike: '<path d="M4 20L18 6M13 4l7 0 0 7M4 14l6 6"/>',
  sabotage: '<circle cx="11" cy="14" r="7"/><path d="M15 8l3-3M18 5l3-1M18 5l0-3"/>',
  bounty: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-5 3-8 8-8s8 3 8 8M17 3l4 4M21 3l-4 4"/>',
  raid: '<path d="M2 17c4-12 13-12 17-3M19 14l2-6M19 14l-6-2"/><circle cx="10" cy="17" r="2"/>',
  wolf: '<path d="M4 4l4 4h8l4-4v9l-8 8-8-8zM9 13h0M15 13h0"/>',
  cripple: '<circle cx="12" cy="12" r="8"/><path d="M12 4v5l-3 3 5 3-2 5"/>',
  prize: '<path d="M8 4h8v6a4 4 0 0 1-8 0zM12 14v4M8 20h8M4 5h4M16 5h4"/>',
  king: '<path d="M3 18V7l5 5 4-7 4 7 5-5v11z"/>',
  helm: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2.500"/><path d="M12 2v7.500M12 14.500V22M2 12h7.500M14.500 12H22"/>',
  muster: '<path d="M4 18l5-6-5-6M11 18l5-6-5-6M18 18l3-6-3-6"/>',
  sight: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  charts: '<path d="M3 5l6-2 6 2 6-2v16l-6 2-6-2-6 2zM9 3v16M15 5v16"/>',
  opening: '<path d="M4 4h16v16H4zM8 9l3 3-3 3M13 15h4"/>',
  evasive: '<path d="M3 18c4 0 3-6 7-6s3-6 7-6M14 3l4 3-3 4"/>',
  flank: '<path d="M12 4v9M9 7l3-3 3 3M4 20c0-6 3-8 6-8M20 20c0-6-3-8-6-8"/>',
  intercept: '<circle cx="12" cy="12" r="9"/><path d="M12 12l6-6M12 12h0M7 17l2-2"/>',
  falseSize: '<path d="M4 16l4-9 4 9z"/><path d="M12 16l4-9 4 9z" stroke-dasharray="2 2"/>',
  ambush: '<path d="M13 2L5 13h6l-1 9 8-12h-6z"/>',
  breakaway: '<path d="M20 12H6M11 6l-6 6 6 6M20 5v14"/>',
  pin: '<path d="M12 3v11M7 9l5 5 5-5M5 20h14"/>',
  wave: '<path d="M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6zM12 8v7M9 11l3-3 3 3"/>',
  jump: '<path d="M2 12h6M10 12h4M16 12l0 0M15 6l6 6-6 6"/>',
  anywhere: '<path d="M12 2l3 7 7 .5-5.500 4.500 2 7-6.500-4-6.500 4 2-7L2 9.500 9 9z"/>',
  damage: '<circle cx="12" cy="12" r="3"/><path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2 2M16 16l2 2M18 6l-2 2M8 16l-2 2"/>',
  rate: '<path d="M5 6h9M5 12h14M5 18h9M16 3l4 3-4 3M16 15l4 3-4 3"/>',
  range: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 1v5M12 18v5M1 12h5M18 12h5"/>',
  speed: '<path d="M5 5l7 7-7 7M12 5l7 7-7 7"/>',
  shieldHit: '<path d="M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6z"/><path d="M13 7l-3 5h4l-3 5"/>',
  hullHit: '<path d="M3 9l5-4h8l5 4-3 10H6z"/><path d="M12 5l-2 5 4 2-3 7"/>',
  capital: '<path d="M12 2l7 18H5z"/><path d="M12 9v11M9 15h6"/>',
  close: '<path d="M3 12h6M6 9l3 3-3 3M21 12h-6M18 9l-3 3 3 3M12 5v14"/>',
  far: '<path d="M3 12h16M15 8l4 4-4 4M3 7v10"/>',
  shield: '<path d="M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6z"/><path d="M12 8v8M8 12h8"/>',
  regen: '<path d="M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6z"/><path d="M8 13l4-5 4 5"/>',
  tough: '<path d="M4 5h16v14H4z"/><path d="M4 12h16M12 5v7M8 12v7M16 12v7"/>',
  partTough: '<circle cx="12" cy="12" r="4"/><path d="M12 3v5M12 16v5M3 12h5M16 12h5M4 4h4M4 4v4M20 20h-4M20 20v-4"/>',
  fieldRepair: '<path d="M4 20l9-9"/><path d="M13 11a5 5 0 0 1 6-7l-3 3 1 2 2 1 3-3a5 5 0 0 1-7 6"/>',
  pdTough: '<path d="M3 21l7-7M7 21l4-4"/><path d="M14 4l6 6-3 1-4-4zM5 5l3 3M8 5L5 8"/>',
  capTough: '<path d="M7 3h10v18H7z"/><path d="M2 12h5M22 12h-5M7 8h10M7 16h10"/>',
  yardRepair: '<path d="M4 20V9l8-5 8 5v11"/><path d="M12 9v8M8 13h8"/>',
  wallTough: '<path d="M5 4h14v5c0 6-4 9-7 11-3-2-7-5-7-11z"/><path d="M5 10h14"/>',
  lastTough: '<path d="M3 9l5-4h8l5 4-3 10H6z"/><path d="M12 8v5M12 16v.5"/>',
  reach: '<circle cx="12" cy="12" r="2"/><path d="M7 7a7 7 0 0 0 0 10M17 7a7 7 0 0 1 0 10M4 4a11 11 0 0 0 0 16M20 4a11 11 0 0 1 0 16"/>',
  income:
    '<circle cx="12" cy="12" r="9"/><path d="M15 8.5c-1-1-2-1.5-3-1.5-2 0-3 1-3 2.3 0 3.4 6 1.900 6 5.400 0 1.300-1 2.300-3 2.300-1.200 0-2.300-.5-3-1.500M12 5v14"/>',
  shipCost: '<path d="M3 12V4h8l10 10-8 8z"/><circle cx="8" cy="9" r="1.500"/>',
  yardCost: '<path d="M4 20V9l8-5 8 5v11M8 20v-7h8v7"/>',
  travel: '<path d="M2 12h13M11 7l6 5-6 5M18 5v14M22 5v14"/>',
  pop: '<path d="M12 3l3 8h-6zM5 12l2.500 7h-5zM19 12l2.500 7h-5z"/>',
  depot: '<circle cx="5" cy="12" r="3"/><circle cx="19" cy="12" r="3"/><path d="M8 12h8M13 9l3 3-3 3"/>',
  hangar: '<path d="M3 20V8l9-4 9 4v12"/><path d="M12 10l2 5h-4zM7 20h10"/>',
  train: '<path d="M2 16h20M4 16V9h6v7M12 16v-5h7v5"/>',
  salvage: '<path d="M4 14l5-9M20 14l-5-9M4 14h16M7 14l2 6h6l2-6"/>',
  insurance: '<path d="M12 3a9 9 0 0 1 9 9H3a9 9 0 0 1 9-9zM12 12v7a2 2 0 0 0 4 0"/>',
  orders: '<circle cx="9" cy="8" r="4"/><path d="M2 21c0-5 3-7 7-7s7 2 7 7M19 8v6M16 11h6"/>',
  auraWing: '<path d="M12 3l2 8 8 4-8 1-2 5-2-5-8-1 8-4z"/>',
  aid: '<path d="M4 20l4-9 4 4 8-11"/><path d="M14 4h6v6"/>',
  active: '<path d="M4 6l8-3 8 3M4 12h16M7 9v6M12 8v8M17 9v6M4 18l8 3 8-3"/>',
  star: '<path d="M12 2l3 7 7 .6-5.4 4.6L18.3 21 12 17.2 5.7 21l1.7-6.8L2 9.6 9 9z"/>'
};
// the aura's skills use the icon of what they give
for (const [k, of] of Object.entries({
  auraTough: 'tough',
  auraDamage: 'damage',
  auraRate: 'rate',
  auraSpeed: 'speed',
  auraRegen: 'regen',
  auraLast: 'lastTough',
  auraFocus: 'capital'
}))
  ICONS[k] = ICONS[of];
const iconOf = o => (o.active && !o.fx ? 'active' : Object.keys(o.fx || {}).length > 1 ? 'star' : Object.keys(o.fx || {})[0]) || 'star';
const icon = (id, size) =>
  `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[id] || ICONS.star}</svg>`;

const LESS = '-'; // (a label that starts with it is a share taken off)
/** What the slot's hover window lists: always-on totals first, then the conditional ones. */
const ROOTS = {
  damage: 'damage',
  rate: 'fire rate',
  range: 'range',
  speed: 'speed',
  shieldHit: 'to shields',
  hullHit: 'to hulls',
  capital: 'to capitals',
  close: 'close up',
  far: 'long range',
  shield: 'shield strength',
  regen: 'shield recharge',
  tough: LESS + 'damage taken',
  partTough: LESS + 'damage to ship parts',
  pdTough: LESS + 'damage from fighters and missiles',
  capTough: LESS + 'damage from capitals',
  wallTough: LESS + 'damage with shields up',
  lastTough: LESS + 'damage below half hull',
  auraTough: LESS + 'damage taken by nearby ships',
  auraDamage: 'damage of nearby ships',
  auraRate: 'fire rate of nearby ships',
  auraSpeed: 'speed of nearby ships',
  auraRegen: 'shield recharge of nearby ships',
  auraWing: 'damage of nearby fighters',
  auraLast: LESS + 'damage to nearby ships below half hull',
  auraFocus: "nearby ships' damage to your target",
  reach: 'aura range',
  orders: 'build speed of your orders',
  income: 'income',
  shipCost: LESS + 'to pay for ships',
  yardCost: LESS + 'to pay for modules and swaps',
  travel: 'galaxy travel speed',
  pop: 'population cap',
  hangar: 'fighter replacement speed',
  salvage: 'of the value of ships destroyed',
  insurance: 'of the value of ships lost',
  helm: 'fleet speed and turning',
  muster: 'reserve arrival speed',
  opening: 'damage in the first minute',
  evasive: LESS + 'damage from capital ships',
  flank: 'damage from the side or behind',
  falseSize: LESS + 'of your fleet seen by the enemy',
  ambush: 'damage just after arriving',
  breakaway: 'retreat speed',
  pin: 'longer enemy retreats',
  wave: 'reserve shields',
  plunder: "of a beaten world's income",
  outTough: LESS + 'damage when outnumbered',
  underdog: 'damage dealt, and that much less taken, against 1.5 times your size',
  strike: 'damage in the first 30 seconds',
  sabotage: 'slower enemy shipyards',
  wolf: 'frigate and corvette damage',
  cripple: 'slower engines you hit',
  prize: 'of capital ship value'
};
const rootText = (k, v) => {
  const n = k === 'pop' ? `${v}` : `${Math.round(v * 1000) / 10}%`;
  return ROOTS[k].startsWith(LESS) ? `${n} less ${ROOTS[k].slice(1)}` : `+${n} ${ROOTS[k]}`;
};

/** A skill's state: 'chosen', 'passed' (the other of its pair was taken), 'open' or 'locked', and why it can't be taken. */
export function nodeState(commander, id, tier, i) {
  const taken = commander.state.skills?.[id] || [];
  if (tier < taken.length) return taken[tier] === i ? { is: 'chosen' } : { is: 'passed', why: 'You took the other skill of this tier' };
  if (tier > taken.length) return { is: 'locked', why: `Take tier ${taken.length + 1} first` };
  const why = commander.skillBlock(id, i);
  return why ? { is: 'locked', why } : { is: 'open' };
}

/** The totals a tree gives now: [{ key, text, on }]. Only what the tree can give. */
export function rootTotals(s, id) {
  const can = new Set((TREES[id].tiers || []).flat().flatMap(o => Object.keys(o.fx || {}))),
    fx = skillEffects({ skills: { [id]: s.skills?.[id] || [] } });
  return Object.keys(ROOTS)
    .filter(k => can.has(k))
    .map(k => ({ key: k, text: rootText(k, fx[k]), on: fx[k] > 0 }));
}

const CSS = `
.gw-st{z-index:10001;background:rgba(0,3,10,.78);font-size:13px;line-height:1.4;color:#d9ecfb}
.gw-st *{box-sizing:border-box}
.gw-st-box{width:min(1080px,97vw);max-height:97vh;overflow:auto}
.gw-skin .gw-st-box{--gw-f:.65;padding:3px 5px}
.gw-st button{cursor:pointer}
.gw-st button:focus-visible{outline:2px solid #fff;outline-offset:2px}
.gw-st-head{display:flex;align-items:center;gap:14px}
.gw-st-head h2{flex:1}
.gw-st-points{font-size:15px}.gw-st-points b{font:400 22px/1 var(--eaw-bold,Arial);color:#ffd27a;margin-right:4px}
.gw-st-row{margin-top:10px;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}
.gw-st-tree{position:relative;border:1px solid #2a4675;background:rgba(2,6,14,.72);padding:6px 0 5px}
.gw-st-tree h3{margin:0;text-align:center;font-size:14px;font-weight:600}
.gw-st-tree p{margin:0;text-align:center;font-size:12px;color:#8fa9bd}
.gw-st-draw{position:relative;width:100%;max-width:330px;margin:0 auto;aspect-ratio:${W}/${H};container-type:inline-size}
.gw-st-draw>svg{position:absolute;inset:0;width:100%;height:100%}
.gw-st-node{position:absolute;transform:translate(-50%,-50%);display:flex;align-items:center;justify-content:center;width:34px;height:34px;padding:0;border-radius:5px;background:#081522;border:1px solid #2b4659;color:#587387!important}
.gw-st-node.set{width:42px;height:42px;border-radius:50%;border-width:2px}
.gw-st-node.locked,.gw-st-node.passed,.gw-st-node.chosen{cursor:default}
.gw-st-node.passed{border-style:dashed;opacity:.55}
.gw-st-node.open{border-color:#6cc4ff;color:#c9ebff!important;background:#0c2942;box-shadow:0 0 10px #2f9ae055;animation:gw-st-pulse 2.2s ease-in-out infinite}
.gw-st-node.open:hover{background:#15456b}
.gw-st-node.chosen{border-color:#ffd27a;color:#ffe9bd!important;background:#4a3510;box-shadow:0 0 12px #ffb93c66}
.gw-st-node.new{animation:gw-st-new .7s ease-out}
.gw-st-mark{position:absolute;right:-6px;top:-7px;width:15px;height:15px;border-radius:50%;font-size:10px;line-height:15px;text-align:center;font-weight:700;background:#ffd27a;color:#2a1c00}
.gw-st-node.passed .gw-st-mark{background:#33475a;color:#c4d3df}
.gw-st-name{position:absolute;transform:translateY(-50%);font-size:12px;line-height:1.15;color:#7990a2;pointer-events:none}
.gw-st-name.open{color:#d3efff}.gw-st-name.chosen{color:#ffd27a}.gw-st-name.passed{text-decoration:line-through}
.gw-st-slot{position:absolute;left:5%;right:5%;top:${(100 * (GROUND + 12)) / H}%;height:42px;display:flex;align-items:center;justify-content:center;gap:8px;border:1px solid #4a74b8!important;background:#0c1a33!important;font:400 13px/1.15 var(--eaw-bold,Arial)!important;letter-spacing:.03em}
.gw-st-slot:hover,.gw-st-slot[aria-expanded=true]{background:#1b3d72!important;border-color:#8fc4ff!important}
.gw-st-slot.used{border-color:#ffd27a!important;color:#ffe9bd!important}
.gw-st-slot.empty{border-color:#6cc4ff!important;border-style:dashed!important;color:#c9ebff!important}
.gw-st-menu{position:fixed;z-index:2;padding:5px;box-shadow:0 0 0 1px #4a74b8,0 4px 18px #000a}
.gw-st-menu button{display:flex;justify-content:space-between;gap:14px;width:100%;padding:8px 10px;border:0;background:none;text-align:left;font-size:14px}
.gw-st-menu button:hover,.gw-st-menu button:focus-visible{background:#15456b}
.gw-st-menu button[aria-disabled=true]{color:#7d92a3;cursor:default;background:none}
.gw-st-menu small{font-size:12px;color:#8fa9bd}
.gw-st-tip{position:fixed;z-index:1;width:max-content;max-width:280px;padding:9px 12px;box-shadow:0 0 0 1px #4a74b8,0 4px 18px #000a}
.gw-st-tip[hidden]{display:none}.gw-st-tip.still{pointer-events:none}
.gw-st-tip b{display:block;font:400 13px/1.3 var(--eaw-bold,Arial);letter-spacing:.03em;color:var(--eaw-cream,#fdf8d4)}.gw-st-tip small{display:block;font-size:12px;color:#8fa9bd;margin-bottom:4px}
.gw-st-tip button{display:block;width:100%;margin-top:10px!important}
.gw-st-why{display:block;margin-top:4px;color:#ffb38a}
@keyframes gw-st-pulse{50%{box-shadow:0 0 16px #55b9ffaa}}
@keyframes gw-st-new{0%{transform:translate(-50%,-50%) scale(1.7);box-shadow:0 0 40px #ffe0a0}100%{transform:translate(-50%,-50%) scale(1)}}
@media (prefers-reduced-motion:reduce){.gw-st-node{animation:none!important}}
@media (max-width:760px){.gw-st-row{grid-template-columns:minmax(0,1fr)}}
`;

/** The trunk, forks and ground of one tree; lit parts follow the tiers taken. */
function wires(taken, tiers) {
  const LIT = '#ffd27a',
    DIM = '#23445c';
  const line = (d, lit) => `<path d="${d}" fill="none" stroke="${lit ? LIT : DIM}" stroke-width="${lit ? 2.5 : 1.5}"/>`;
  const dim = [],
    lit = [];
  const put = (d, on) => (on ? lit : dim).push(line(d, on));
  for (let t = 0; t < 9; t++) {
    const y = tierY(t),
      from = t ? tierY(t - 1) - ((tiers ? tiers[t - 1].length < 2 : t % 3 === 0) ? 21 : STEP / 2) : GROUND,
      got = t < taken.length;
    if (tiers ? tiers[t].length < 2 : t % 3 === 2) {
      put(`M${MID} ${from}V${y + 21}`, got);
      // a tree still to come has no buttons: its set bonuses are drawn here
      if (!tiers) dim.push(`<circle cx="${MID}" cy="${y}" r="20" fill="none" stroke="${DIM}" stroke-width="1.5"/>`);
    } else {
      const join = y - STEP / 2,
        low = y + STEP / 2 - 1;
      put(`M${MID} ${from}V${low}`, got);
      for (const i of [0, 1]) {
        const x = MID + (i ? FORK : -FORK),
          on = got && taken[t] === i;
        put(`M${MID} ${low}L${x} ${y + 16}V${y - 16}L${MID} ${join}`, on);
      }
    }
  }
  put(`M${MID} ${GROUND}v12`, taken.length > 0);
  return `<svg viewBox="0 0 ${W} ${H}" aria-hidden="true">${dim.join('')}${lit.join('')}<path d="M12 ${GROUND}H${W - 12}" stroke="#6cc4ff" stroke-width="1.5"/><path d="M40 ${GROUND + 4}H${W - 40}" stroke="#2d5878"/></svg>`;
}

/**
 * The tree in each of the officer's three slots, or null: s.skillSlots, kept with the save. A tree with points in it always
 * has a slot (older saves have points and no slots).
 */
export function slotsOf(s) {
  const slots = Array.from({ length: MAX_TREES }, (_, i) => {
    const id = s.skillSlots?.[i];
    return TREES[id] && s.skillSlots.indexOf(id) === i ? id : null;
  });
  for (const id of openTrees(s)) {
    if (slots.includes(id)) continue;
    const empty = slots.indexOf(null);
    slots[empty >= 0 ? empty : slots.findIndex(x => !s.skills?.[x]?.length)] = id;
  }
  return slots;
}

/** Why a tree can't go into a slot (0-based), or null. */
export function slotBlock(s, slot, id) {
  const slots = slotsOf(s),
    now = slots[slot];
  if (now === id) return 'It is in this slot';
  if (slots.includes(id)) return `It is in slot ${slots.indexOf(id) + 1}`;
  if (now && s.skills?.[now]?.length) return `${TREES[now].name} has points in it: take all points back first`;
  return null;
}

/** Opens the window. `onChange` runs after a point is spent or taken back. */
export function openSkillTrees(commander, onChange = () => {}) {
  document.querySelector('.gw-st')?.remove();
  warStyle('gw-st-css', CSS);
  const root = document.createElement('div'),
    box = document.createElement('div');
  root.className = 'gw-st gw-skills gw-ui gw-veil';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', 'Skill trees');
  box.className = 'gw-st-box gw-frame';
  root.append(box);
  // the galaxy's own input handlers must not see what happens in here
  for (const ev of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'wheel', 'click', 'contextmenu'])
    root.addEventListener(ev, e => e.stopPropagation());
  root.addEventListener('keydown', e => {
    e.stopPropagation();
    if (e.key === 'Escape') root.remove();
    if (e.key !== 'Tab') return;
    const all = [...box.querySelectorAll('button')],
      end = e.shiftKey ? all[0] : all.at(-1);
    if (document.activeElement !== end) return;
    e.preventDefault();
    (e.shiftKey ? all.at(-1) : all[0]).focus();
  });
  root.addEventListener('mousedown', e => e.target === root && root.remove());
  const s = commander.state,
    ids = Object.keys(TREES);
  let fresh = null,
    sure = false;

  // The hover window: what the thing under the pointer (or with the focus) does. A skill that can be taken has its button
  // in there, so the pointer may move into it; a click on the skill goes to that button (touch, and Enter on the keyboard).
  const tip = document.createElement('div');
  let from = null,
    leaving = 0;
  tip.hidden = true;
  root.append(tip);
  const hide = () => (clearTimeout(leaving), (tip.hidden = true), (from = null));
  const leave = () => (clearTimeout(leaving), (leaving = setTimeout(hide, 220)));
  const tell = (el, { name, text, why, note, take, list }, beside = null) => {
    clearTimeout(leaving);
    if (from === el && !tip.hidden) return;
    from = el;
    tip.className = `gw-st-tip gw-box${take ? '' : ' still'}`;
    tip.innerHTML = `<b>${escapeHtml(name)}</b>${note ? `<small>${escapeHtml(note)}</small>` : ''}${escapeHtml(text)}${list ? `<div style="margin-top:4px;color:#ffd27a">${list.map(escapeHtml).join('<br>')}</div>` : ''}${why ? `<span class="gw-st-why">${escapeHtml(why)}</span>` : ''}`;
    if (take) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'gw-btn on';
      b.textContent = 'Take this skill (1 point)';
      b.onclick = take;
      tip.append(b);
    }
    tip.hidden = false;
    const a = el.getBoundingClientRect(),
      t = tip.getBoundingClientRect(),
      clamp = (v, max) => Math.max(8, Math.min(v, max - 8)),
      over = a.top - t.height - 8,
      under = a.bottom + 8;
    // one with a button goes under its skill, clear of the tiers still to take; the others go over theirs
    const down = take ? under + t.height < innerHeight - 8 : over < 8;
    if (beside) {
      // next to the list, never over its names
      const m = beside.getBoundingClientRect();
      tip.style.left = `${m.right + 8 + t.width < innerWidth - 8 ? m.right + 8 : Math.max(8, m.left - t.width - 8)}px`;
      tip.style.top = `${clamp(a.top, innerHeight - t.height)}px`;
      return;
    }
    tip.style.left = `${clamp(a.left + a.width / 2 - t.width / 2, innerWidth - t.width)}px`;
    tip.style.top = `${clamp(down ? under : over, innerHeight - t.height)}px`;
  };
  /** Shows the window for an element while it is under the pointer or has the focus. */
  const hint = (el, about, beside = null) => {
    el.onmouseenter = el.onfocus = () => tell(el, about, beside);
    el.onmouseleave = el.onblur = leave;
  };
  tip.onmouseenter = () => clearTimeout(leaving);
  tip.onmouseleave = leave;
  tip.addEventListener('focusin', () => clearTimeout(leaving));
  tip.addEventListener('keydown', e => {
    if (e.key !== 'Escape' && e.key !== 'Tab') return;
    e.preventDefault();
    e.stopPropagation();
    from?.focus();
  });
  // the list of specializations over a slot's button
  let menu = null;
  const closeMenu = () => {
    menu?.of.setAttribute('aria-expanded', 'false');
    menu?.remove();
    menu = null;
  };
  const openMenu = (of, slot) => {
    if (menu) return closeMenu();
    hide();
    menu = document.createElement('div');
    menu.of = of;
    menu.className = 'gw-st-menu gw-box';
    menu.setAttribute('role', 'group');
    menu.setAttribute('aria-label', `Specializations for slot ${slot + 1}`);
    for (const id of ids) {
      const b = document.createElement('button'),
        why = slotBlock(s, slot, id),
        n = s.skills?.[id]?.length || 0;
      b.type = 'button';
      b.innerHTML = `<span>${escapeHtml(TREES[id].name)}</span><small>${why ? (slotsOf(s).includes(id) ? `Slot ${slotsOf(s).indexOf(id) + 1}` : '') : !TREES[id].tiers ? 'Coming later' : n ? `Tier ${n}` : ''}</small>`;
      if (why) b.setAttribute('aria-disabled', 'true');
      const about = { name: TREES[id].name, text: TREES[id].text, why: why || (TREES[id].tiers ? '' : 'Coming later') };
      hint(b, about, menu);
      b.onclick = () => {
        if (why) return tell(b, about, menu);
        const slots = slotsOf(s);
        slots[slot] = id;
        s.skillSlots = slots;
        onChange();
        render(`slot-${slot}`);
      };
      menu.append(b);
    }
    menu.addEventListener('keydown', e => {
      const all = [...menu.children],
        at = all.indexOf(document.activeElement),
        step = { ArrowDown: 1, ArrowUp: -1, Tab: e.shiftKey ? -1 : 1 }[e.key];
      if (!step && e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      if (step) return all[(at + step + all.length) % all.length].focus();
      closeMenu();
      of.focus();
    });
    root.append(menu);
    of.setAttribute('aria-expanded', 'true');
    const a = of.getBoundingClientRect();
    menu.style.width = `${Math.max(230, a.width)}px`;
    menu.style.left = `${a.left}px`;
    menu.style.top = `${Math.max(8, a.top - menu.offsetHeight - 6)}px`;
    menu.firstChild.focus({ preventScroll: true });
    hide();
  };
  root.addEventListener('mousedown', e => menu && !menu.contains(e.target) && !menu.of.contains(e.target) && closeMenu());
  box.addEventListener('scroll', () => (hide(), closeMenu()));

  const render = (focus = null) => {
    closeMenu();
    const left = commander.pointsLeft();
    box.replaceChildren();
    const head = document.createElement('div');
    head.className = 'gw-st-head';
    head.innerHTML = `<h2 class="gw-h">Skill trees</h2><span class="gw-st-points"><b>${left}</b>of ${skillPoints(s)} points left</span>`;
    const reset = document.createElement('button'),
      close = document.createElement('button'),
      block = commander.respecBlock();
    for (const b of [reset, close]) (b.type = 'button'), (b.className = 'gw-btn');
    reset.dataset.key = 'reset';
    reset.textContent = sure ? `Press again to pay ${credits(RESPEC_FEE)}` : `Take all points back (${credits(RESPEC_FEE)})`;
    const refund = { name: 'Take all points back', text: 'Every tree goes back to its first tier.', why: block };
    hint(reset, refund);
    if (block) reset.setAttribute('aria-disabled', 'true');
    // two presses: it costs credits
    reset.onclick = () => {
      if (block) return tell(reset, refund);
      if (sure) commander.respec(), onChange();
      sure = !sure;
      render('reset');
    };
    close.textContent = 'Close';
    close.dataset.key = 'close';
    close.onclick = () => root.remove();
    head.append(reset, close);

    const row = document.createElement('div');
    row.className = 'gw-st-row';
    slotsOf(s).forEach((id, slot) => row.append(panel(id, slot)));
    box.append(head, row);
    if (focus) (box.querySelector(`[data-key="${focus}"]`) || close).focus({ preventScroll: true });
    hide();
    fresh = null;
  };

  const panel = (id, slot) => {
    const t = TREES[id] || {},
      taken = s.skills?.[id] || [],
      p = document.createElement('section'),
      draw = document.createElement('div');
    p.className = 'gw-st-tree';
    p.innerHTML = `<p>${t.tiers ? `${taken.length} of ${t.tiers.length} tiers` : id ? 'Coming later' : `Slot ${slot + 1}`}</p>`;
    draw.className = 'gw-st-draw';
    draw.innerHTML = wires(taken, t.tiers);
    const place = (el, x, y) => ((el.style.left = `${(100 * x) / W}%`), (el.style.top = `${(100 * y) / H}%`), draw.append(el));
    (t.tiers || []).forEach((options, tier) =>
      options.forEach((o, i) => {
        const set = options.length < 2,
          { is, why } = nodeState(commander, id, tier, i),
          x = set ? MID : MID + (i ? FORK : -FORK),
          b = document.createElement('button'),
          name = document.createElement('span'),
          key = `${id}-${tier}-${i}`,
          note = `Tier ${tier + 1} · ${{ chosen: 'taken', passed: 'not taken', open: 'ready to take', locked: 'locked' }[is]}`,
          about = { name: o.name, text: o.text, why, note };
        b.type = 'button';
        b.dataset.key = key;
        b.className = `gw-st-node ${is}${set ? ' set' : ''}${fresh === key ? ' new' : ''}`;
        b.setAttribute('aria-label', `${o.name}: ${o.text}. ${note}${why ? `. ${why}` : ''}`);
        if (is !== 'open') b.setAttribute('aria-disabled', 'true');
        b.innerHTML =
          icon(iconOf(o), set ? 24 : 20) +
          (is === 'chosen' || is === 'passed' ? `<i class="gw-st-mark">${is === 'chosen' ? '✓' : '×'}</i>` : '');
        if (is === 'open')
          about.take = () => {
            commander.pickSkill(id, i);
            fresh = key;
            sure = false;
            onChange();
            render(key);
          };
        hint(b, about);
        b.onclick = () => {
          tell(b, about);
          tip.querySelector('button')?.focus();
        };
        place(b, x, tierY(tier));
        name.className = `gw-st-name ${is}`;
        name.setAttribute('aria-hidden', 'true');
        name.textContent = o.name;
        const gap = set ? 27 : 23;
        if (set || i) place(name, x + gap, tierY(tier));
        else {
          name.style.right = `${(100 * (W - x + gap)) / W}%`;
          name.style.textAlign = 'right';
          name.style.top = `${(100 * tierY(tier)) / H}%`;
          draw.append(name);
        }
      })
    );
    // the base: which specialization grows here
    const b = document.createElement('button'),
      gives = t.tiers ? rootTotals(s, id).filter(x => x.on) : [];
    b.type = 'button';
    b.dataset.key = `slot-${slot}`;
    b.className = `gw-st-slot${taken.length ? ' used' : id ? '' : ' empty'}`;
    b.setAttribute('aria-haspopup', 'true');
    b.setAttribute('aria-expanded', 'false');
    b.innerHTML = `<span>${escapeHtml(t.name || 'Choose a specialization')}</span><span aria-hidden="true">▾</span>`;
    hint(
      b,
      id
        ? {
            name: t.name,
            text: t.text,
            list: gives.length ? gives.map(x => x.text) : null,
            why: t.tiers ? '' : 'Coming later'
          }
        : { name: `Slot ${slot + 1} is empty`, text: 'Click to choose a specialization.' }
    );
    b.onclick = () => openMenu(b, slot);
    draw.append(b);
    p.append(draw);
    return p;
  };

  document.body.append(root);
  render('close');
  return root;
}
