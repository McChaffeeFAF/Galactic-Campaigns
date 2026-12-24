// Galactic War fork (GPL-3.0-or-later): the commander's screens (decisions 99, 100, 130, 142 to 150).
//   - pickFlagship: the faction's flagship list (also the start screen's last step, and alone after the fleet is lost);
//   - openStartScreen: a new commander's three steps, faction, name and avatar, starting ship (decision 150);
//   - openCommanderPanel: the flagship, modules, rank and perks, skills and avatar. Yard-only actions (swap, modules) open when the fleet is parked over a shipyard of its faction, and show greyed with the reason when not;
//   - installCommanderButton: the galaxy HUD's button that opens the panel;
//   - drawCommanderBadge: the commander's portrait beside their fleet on the galaxy map.
import { typeLabel, FLAGSHIPS, DESCRIPTION_MAX } from './commander.js';
import {
  MODULES,
  MODULE_KINDS,
  PERKS,
  RANKS,
  SKILL_POINTS,
  rankTitle,
  rankOf,
  skillPoints,
  perksOwed,
  moduleCost
} from './commanderkit.js';
import { TREES, MAX_TREES, openTrees } from './skills.js';
import { officerPowers, useOfficerPower } from './officergalaxy.js';
import { enemyMoves, chartedWorlds } from './officersight.js';
import { openSkillTrees } from './skilltreeui.js';
import { openPazaak } from './pazaakui.js';
import { ERAS } from './eras.js';
import { warStyle } from './warstyle.js';
import { holdTime } from './ai/goals.js';
import { AVATAR_LIMITS, commanderFace, commanderFaceImage, setCommanderAvatar, clearCommanderAvatar, onAvatarChange } from './avatar.js';
import { WAR_TITLE } from './wargalaxy.js';

const escapeHtml = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const credits = n => '$' + Math.round(n || 0).toLocaleString('en-US');
const planetName = p => p?.name.replace(/_GC$/, '').replace(/_/g, ' ') || 'your capital';
const FACTION_LABELS = { EMPIRE: 'Galactic Empire', REBELALLIANCE: 'Rebel Alliance', CRIMINALUNDERWORLD: 'Zann Consortium' };
const playerFactionName = (g, k) => (g.players || []).find(p => String(p.faction).toUpperCase() === k)?.faction || null;

const BTN = 'gw-btn gw-row',
  SMALL = 'gw-btn';

/** A modal dialog in the picker's style. Returns { root, box, close }. */
function dialog(label, width = 520) {
  warStyle();
  const root = document.createElement('div');
  root.className = 'gw-flagship gw-ui gw-veil';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', label);
  const box = document.createElement('div');
  box.className = 'gw-frame';
  box.style.cssText = `min-width:min(360px,96vw);max-width:min(calc(${width}px * var(--eaw-k, 1)),96vw);max-height:92vh;overflow:auto`;
  root.append(box);
  // keep the galaxy's own input handlers from seeing clicks on the dialog
  for (const ev of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'wheel', 'keydown', 'click', 'contextmenu'])
    root.addEventListener(ev, e => e.stopPropagation());
  document.body.append(root);
  return { root, box, close: () => root.remove() };
}

function hullButton(t, right, onClick, block = null) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = BTN;
  b.innerHTML = `<span>${escapeHtml(typeLabel(t))}</span><span class="gw-dim">${right}</span>`;
  if (block) {
    b.disabled = true;
    b.title = block;
  } else b.onclick = onClick;
  return b;
}

/** The flagship list in a box; calls onPick(type). */
function flagshipList(commander, onPick) {
  const list = document.createElement('div');
  list.style.cssText = 'display:flex;flex-direction:column;gap:6px';
  for (const t of commander.flagshipOptions()) list.append(hullButton(t, `${t.num('Population_Value', 0)} pop`, () => onPick(t)));
  return list;
}

/** Shows the faction's flagship list; calls onPick(type) once, when the player picks. */
export function pickFlagship(commander, onPick) {
  if (!commander.flagshipOptions().length) return;
  const { box, close } = dialog('Choose your flagship');
  const lost = commander.state.nids.length === 0 && commander.state.paidOnce;
  box.innerHTML = `<div class="gw-h" style="margin-bottom:4px">${lost ? 'Your fleet was lost' : 'Choose your flagship'}</div>
    <div class="gw-dim" style="margin-bottom:14px">You command one fleet of up to 150 population for ${escapeHtml(commander.faction)}. It starts at ${escapeHtml(
      planetName(commander.spawnPlanet())
    )}.</div>`;
  const list = flagshipList(commander, t => {
    close();
    onPick(t);
  });
  box.append(list);
  list.querySelector('button')?.focus();
}

// ---- the start screen (decision 150) --------------------------------------------------------------------------------

/** The player factions: those with a flagship list that have a seat in this galaxy. */
export function playerFactions(g) {
  const seated = new Set((g.players || []).map(p => String(p.faction).toUpperCase()));
  return Object.keys(FLAGSHIPS).filter(k => seated.has(k));
}

/**
 * A new commander's three steps: their faction, their name and avatar, their starting ship. Picking another faction
 * moves the player to that side's seat in this galaxy at once.
 * Switching faction later in a war has a cooldown (decision 19), not built yet.
 */
export function openStartScreen(commander, onPick) {
  const game = commander.game,
    { box, close } = dialog('Start your command', 560);
  let step = 1;
  const header = n => `<div class="gw-dim gw-face gw-small" style="margin-bottom:6px">${WAR_TITLE} · Step ${n} of 3</div>`;
  const render = () => {
    box.replaceChildren();
    if (step === 1) {
      box.innerHTML = `${header(1)}<div class="gw-h" style="margin-bottom:4px">Choose your faction</div>
        <div class="gw-dim" style="margin-bottom:14px">You join the war as one of its sector commanders.</div>`;
      const list = document.createElement('div');
      list.style.cssText = 'display:flex;flex-direction:column;gap:6px';
      for (const k of playerFactions(commander.g)) {
        const mine = k === String(commander.faction).toUpperCase();
        const b = document.createElement('button');
        b.type = 'button';
        b.dataset.faction = k;
        b.className = BTN + (mine ? ' on' : '');
        b.innerHTML = `<span>${escapeHtml(FACTION_LABELS[k] || k)}</span><span class="gw-dim">${mine ? 'selected' : ''}</span>`;
        b.onclick = () => {
          if (mine) {
            step = 2;
            return render();
          }
          // the player takes that side's seat in this galaxy (the engine's switchSides; the Global AI runs every
          // side either way), and the new commander serves it
          const faction = playerFactionName(commander.g, k);
          if (!faction || !game.switchSides?.(faction)) {
            b.disabled = true;
            b.lastElementChild.textContent = 'not open to players here';
            return;
          }
          commander.state.faction = game.me;
          game.ui?.refresh?.();
          step = 2;
          render();
        };
        list.append(b);
      }
      box.append(list);
      list.querySelector('button:not([disabled])')?.focus();
    } else if (step === 2) {
      box.innerHTML = `${header(2)}<div class="gw-h" style="margin-bottom:12px">Name your commander</div>`;
      box.append(identityEditor(commander));
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;justify-content:space-between;margin-top:16px';
      const back = document.createElement('button');
      back.type = 'button';
      back.className = SMALL;
      back.textContent = 'Back';
      back.onclick = () => ((step = 1), render());
      const next = document.createElement('button');
      next.type = 'button';
      next.className = SMALL + ' on';
      next.textContent = 'Next: your ship';
      next.dataset.next = '1';
      next.onclick = () => ((step = 3), render());
      row.append(back, next);
      box.append(row);
    } else {
      box.innerHTML = `${header(3)}<div class="gw-h" style="margin-bottom:4px">Choose your flagship</div>
        <div class="gw-dim" style="margin-bottom:14px">You command one fleet of up to 150 population for ${escapeHtml(commander.faction)}. It starts at ${escapeHtml(
          planetName(commander.spawnPlanet())
        )}.</div>`;
      const list = flagshipList(commander, t => {
        close();
        onPick(t);
      });
      box.append(list);
      const back = document.createElement('button');
      back.type = 'button';
      back.className = SMALL;
      back.style.marginTop = '12px';
      back.textContent = 'Back';
      back.onclick = () => ((step = 2), render());
      box.append(back);
      list.querySelector('button')?.focus();
    }
  };
  render();
}

/** The name field and the avatar upload, shared by the start screen and the panel. */
function identityEditor(commander, onChange = () => {}) {
  const s = commander.state,
    wrap = document.createElement('div');
  wrap.style.cssText = 'display:flex;gap:14px;align-items:flex-start';
  const img = document.createElement('img');
  img.alt = 'Your portrait';
  img.className = 'gw-face-img';
  img.style.cssText = 'width:96px;height:96px;flex:none';
  img.src = commanderFace(s);
  const side = document.createElement('div');
  side.style.cssText = 'display:flex;flex-direction:column;gap:8px;flex:1;min-width:0';
  const name = document.createElement('input');
  name.type = 'text';
  name.maxLength = 32;
  name.value = s.name || '';
  name.placeholder = 'Commander name';
  name.setAttribute('aria-label', 'Commander name');
  name.className = 'gw-in';
  name.onchange = () => {
    commander.setName(name.value);
    img.src = commanderFace(s);
    onChange();
  };
  // decision 152: the commander's own story, shown in place of the flagship's class text; plain text only
  const story = document.createElement('textarea');
  story.maxLength = DESCRIPTION_MAX;
  story.rows = 4;
  story.value = s.description || '';
  story.placeholder = "Your commander's story";
  story.setAttribute('aria-label', 'Commander description');
  story.className = 'gw-in';
  story.style.resize = 'vertical';
  const count = document.createElement('div');
  count.className = 'gw-dim gw-small';
  count.style.textAlign = 'right';
  const recount = () => (count.textContent = `${story.value.length} / ${DESCRIPTION_MAX}`);
  recount();
  story.oninput = recount;
  story.onchange = () => {
    story.value = commander.setDescription(story.value);
    recount();
    onChange();
  };
  const file = document.createElement('input');
  file.type = 'file';
  file.accept = AVATAR_LIMITS.types.join(',');
  file.style.display = 'none';
  const note = document.createElement('div');
  note.className = 'gw-dim gw-small';
  note.textContent = `PNG, JPG or WebP. Resized to ${AVATAR_LIMITS.px} px and at most ${AVATAR_LIMITS.bytes / 1024} KB. Kept in this browser.`;
  const buttons = document.createElement('div');
  buttons.style.cssText = 'display:flex;flex-wrap:wrap;gap:8px';
  const up = document.createElement('button');
  up.type = 'button';
  up.className = SMALL;
  up.textContent = 'Upload portrait';
  up.onclick = () => file.click();
  const reset = document.createElement('button');
  reset.type = 'button';
  reset.className = SMALL;
  reset.textContent = 'Use the default';
  reset.onclick = () => {
    clearCommanderAvatar(s);
    img.src = commanderFace(s);
    onChange();
  };
  file.onchange = async () => {
    const f = file.files?.[0];
    file.value = '';
    if (!f) return;
    note.style.color = '';
    note.textContent = 'Resizing...';
    try {
      await setCommanderAvatar(s, f);
      img.src = commanderFace(s);
      note.textContent = 'Portrait saved in this browser.';
      onChange();
    } catch (error) {
      note.style.color = '#ff8a7a';
      note.textContent = error.message || String(error);
    }
  };
  buttons.append(up, reset);
  side.append(name, story, count, buttons, note, file);
  wrap.append(img, side);
  // a portrait that finishes loading later shows too
  const off = onAvatarChange(() => (img.isConnected ? (img.src = commanderFace(s)) : off()));
  return wrap;
}

// ---- the commander panel (decisions 142 to 150) ---------------------------------------------------------------------

const section = (title, note = '') => {
  const d = document.createElement('section');
  d.className = 'gw-part';
  d.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:8px"><span class="gw-cap">${escapeHtml(
    title
  )}</span><span class="gw-dim gw-small">${escapeHtml(note)}</span></div>`;
  return d;
};
const greyed = (el, why) => {
  el.disabled = true;
  el.title = why;
  return el;
};

/** The commander panel. Its yard-only parts follow where the fleet is (decision 150). */
/**
 * The war's era (war/ai/goals.js, decision 184): this faction's checklist, and how far the other main factions are.
 * Null where the Global AI doesn't run (a client of a war server).
 */
export function eraSection(commander) {
  const ai = commander.game.ai,
    era = ai?.era;
  if (!era || !ERAS[era.level]) return null;
  const { name, years } = ERAS[era.level],
    mine = String(commander.faction).toUpperCase(),
    checks = k => (ai.chains?.[k]?.era === era.level && ai.chains[k].checks) || [];
  const d = section(`Era ${era.level}: ${name}`, years);
  d.classList.add('gw-era');
  const rows = checks(mine)
    .map(
      c =>
        `<div style="display:flex;gap:8px;margin-bottom:3px"><span aria-hidden="true" style="width:14px;color:${c.done ? '#8fd98f' : '#75839a'}">${c.done ? '✓' : '○'}</span><span style="flex:1${
          c.done ? ';color:#a3b6d2' : ''
        }">${escapeHtml(c.label)}</span><span class="gw-dim">${c.done ? 'done' : c.have >= c.need ? 'holding' : c.need > 1 ? `${c.have} of ${c.need}` : 'not yet'}</span></div>`
    )
    .join('');
  const others = Object.keys(FACTION_LABELS)
    .filter(k => k !== mine && checks(k).length)
    .map(
      k =>
        `${escapeHtml(FACTION_LABELS[k])}: ${era.ready?.[k] !== undefined ? 'ready' : `${checks(k).filter(c => c.done).length} of ${checks(k).length}`}`
    );
  const last = era.level >= ERAS.length - 1;
  d.insertAdjacentHTML(
    'beforeend',
    rows +
      `<div style="color:#a3b6d2;font-size:12px;margin-top:6px">${
        last
          ? 'This is the last era.'
          : `${era.ready?.[mine] !== undefined ? 'Your faction is ready for the next era. ' : ''}The next era begins when two of the three main factions are ready. Worlds count once held for ${holdTime(era.level) / 60} minutes.${
              others.length ? '<br>' + others.join(' · ') : ''
            }`
      }</div>`
  );
  return d;
}

/** The skill trees' line in the commander panel: points left, the trees in use, and the way into their window (skilltreeui.js). */
export function skillSection(commander, onChange) {
  const s = commander.state,
    left = commander.pointsLeft(),
    d = section('Skill trees', `${left} of ${skillPoints(s)} points to spend`),
    b = document.createElement('button'),
    used = openTrees(s).map(id => `${TREES[id].name}, tier ${s.skills[id].length}`);
  b.type = 'button';
  b.className = 'gw-open-skills';
  b.classList.add(...BTN.split(' '), ...(left ? ['on'] : []));
  b.innerHTML = `<span>${escapeHtml(used.join(' · ') || `Pick up to ${MAX_TREES} of ${Object.keys(TREES).length} trees`)}</span><span>Open</span>`;
  b.onclick = () => openSkillTrees(commander, onChange);
  d.append(b);
  return d;
}

/** The galaxy map abilities the officer's skills give (officergalaxy.js), or null without any. */
export function powersSection(commander, onChange) {
  const list = officerPowers(commander);
  if (!list.length) return null;
  const d = section('Officer abilities');
  d.classList.add('gw-powers');
  for (const o of list) {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.power = o.id;
    b.className = BTN;
    b.style.marginBottom = '6px';
    b.innerHTML = `<span>${escapeHtml(o.name)}<br><small class="gw-dim">${escapeHtml(o.text)}</small></span><span class="gw-dim">${escapeHtml(o.block || 'Ready')}</span>`;
    if (o.block) greyed(b, o.block);
    // (one used on something: a button for each choice under it)
    if (o.choices) {
      b.disabled = true;
      b.style.marginBottom = o.choices.length ? '2px' : '6px';
    } else b.onclick = () => (useOfficerPower(commander, o.id), onChange());
    d.append(b);
    for (const q of o.choices || []) {
      const pick = document.createElement('button');
      pick.type = 'button';
      pick.dataset.target = q.target;
      pick.className = SMALL;
      pick.style.cssText = 'display:block;width:calc(100% - 16px);margin:0 0 4px 16px;text-align:left';
      pick.textContent = q.block ? `${q.name}. ${q.block}` : q.name;
      if (q.block) greyed(pick, q.block);
      pick.onclick = () => (useOfficerPower(commander, o.id, q.target), onChange());
      d.append(pick);
    }
  }
  if (commander.state.report) {
    const p = document.createElement('p');
    p.style.cssText = 'margin:4px 0 0;color:#ffd27a';
    p.textContent = commander.state.report;
    d.append(p);
  }
  return d;
}

/** What the officer's scouts report (officersight.js): enemy fleets under way and enemy worlds in reach, or null without the skills. */
export function reportSection(commander) {
  const { g, state } = commander,
    fx = commander.skillFx(),
    moves = fx.intercept || fx.farSight,
    { charts } = fx;
  if (!moves && !charts) return null;
  const d = section('Intelligence'),
    line = (left, right) => {
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;justify-content:space-between;gap:16px;padding:3px 0';
      row.innerHTML = `<span>${escapeHtml(left)}</span><span class="gw-dim" style="text-align:right">${escapeHtml(right)}</span>`;
      d.append(row);
    },
    side = f => FACTION_LABELS[String(f).toUpperCase()] || f,
    count = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
  d.classList.add('gw-report');
  if (moves) {
    const list = enemyMoves(g, state);
    for (const m of list.slice(0, 12))
      line(
        `${side(m.owner)}, ${count(m.ships, 'ship')}: ${planetName(g.planets[m.from])} to ${planetName(g.planets[m.to])}`,
        `arrives in ${count(Math.ceil(m.seconds), 'second')}`
      );
    if (!list.length) line('No enemy fleets are moving nearby', '');
  }
  if (charts) {
    const list = chartedWorlds(g, state);
    for (const w of list)
      line(
        `${planetName(g.planets[w.planet])} (${side(w.owner)})`,
        [
          w.station ? `level ${w.station} station` : 'no station',
          w.defenses.length ? count(w.defenses.length, 'other structure') : '',
          w.building.length ? `building ${w.building.map(typeLabel).join(', ')}` : ''
        ]
          .filter(Boolean)
          .join(' · ')
      );
    if (!list.length) line('No enemy worlds within reach', '');
  }
  return d;
}

export function openCommanderPanel(commander) {
  document.querySelector('.gw-commander-panel')?.remove();
  const { root, box, close } = dialog('Commander', 640);
  root.classList.add('gw-commander-panel');
  root.addEventListener('click', e => e.target === root && close());
  root.addEventListener('keydown', e => e.key === 'Escape' && close());
  const render = () => {
    const s = commander.state,
      rank = rankOf(s),
      next = RANKS[rank + 1],
      yard = commander.yardReason(),
      f = commander.fleet(),
      where = !f ? 'no fleet' : f.leg ? 'in transit' : planetName(commander.g.planets[f.planet]);
    box.replaceChildren();
    const head = document.createElement('div');
    head.style.cssText = 'display:flex;gap:14px;align-items:center';
    head.innerHTML = `<img alt="" src="${commanderFace(s)}" class="gw-face-img" style="width:64px;height:64px">
      <div style="flex:1;min-width:0"><div class="gw-h">${escapeHtml(rankTitle(rank, s.faction))} ${escapeHtml(commander.name)}</div>
      <div class="gw-dim">${escapeHtml(s.flagship ? typeLabel(commander.flagshipRecord()?.type || { str: () => '', name: s.flagship }) : 'No flagship')} · ${escapeHtml(where)} · ${credits(s.credits)}</div>
      <div class="gw-bar" style="margin:6px 0 4px"><i style="width:${
        next ? Math.round((100 * (s.xp - RANKS[rank])) / (next - RANKS[rank])) : 100
      }%"></i></div>
      <div class="gw-dim gw-small">${s.xp} XP${next ? ` · next rank at ${next}, with ${SKILL_POINTS[rank + 1] - SKILL_POINTS[rank]} skill point${SKILL_POINTS[rank + 1] - SKILL_POINTS[rank] > 1 ? 's' : ''}` : ' · top rank'}</div></div>`;
    const x = document.createElement('button');
    x.type = 'button';
    x.className = SMALL;
    x.textContent = 'Close';
    x.onclick = close;
    head.append(x);
    box.append(head);
    const era = eraSection(commander);
    if (era) box.append(era);
    const yardNote = yard ? `Yard actions: ${yard}` : `At the yard of ${where}`;
    // the flagship swap (decision 143)
    {
      const d = section('Flagship', yardNote);
      const opts = commander.swapOptions();
      if (!opts.length) d.insertAdjacentHTML('beforeend', '<div class="gw-dim">No bigger hull on your list at your tech yet.</div>');
      const list = document.createElement('div');
      list.style.cssText = 'display:flex;flex-direction:column;gap:6px';
      for (const o of opts)
        list.append(
          hullButton(
            o.type,
            `${o.type.num('Population_Value', 0)} pop · trade-in ${credits(o.cost)}`,
            () => {
              commander.swap(o.type);
              render();
            },
            o.block
          )
        );
      d.append(list);
      box.append(d);
    }
    // modules (decisions 144 to 146)
    {
      const d = section('Modules', `${commander.slots()} slots`);
      for (let i = 0; i < commander.slots(); i++) {
        const row = document.createElement('div');
        row.style.cssText = 'display:flex;gap:8px;align-items:center;margin-bottom:6px';
        const cur = s.modules[i];
        row.innerHTML = `<span style="width:52px;color:#a3b6d2">Slot ${i + 1}</span><span style="flex:1">${
          cur
            ? `${escapeHtml(MODULES[cur].name)} <span class="gw-dim">(${escapeHtml(MODULES[cur].text)})</span>`
            : '<span style="color:#75839a">empty</span>'
        }</span>`;
        const sel = document.createElement('select');
        sel.setAttribute('aria-label', `Module for slot ${i + 1}`);
        sel.className = 'gw-sel';
        sel.style.maxWidth = '260px';
        sel.innerHTML =
          '<option value="">Fit a module...</option>' +
          MODULE_KINDS.map(
            k =>
              `<optgroup label="${k}">${Object.entries(MODULES)
                .filter(([, m]) => m.kind === k)
                .map(
                  ([id, m]) =>
                    `<option value="${id}"${commander.moduleBlock(id, i) ? ' disabled' : ''}>${escapeHtml(m.name)} · ${credits(moduleCost(s, id))}</option>`
                )
                .join('')}</optgroup>`
          ).join('');
        sel.onchange = () => {
          if (sel.value) commander.fitModule(sel.value, i);
          render();
        };
        if (yard) greyed(sel, yard);
        row.append(sel);
        d.append(row);
      }
      box.append(d);
    }
    box.append(skillSection(commander, render));
    const powers = powersSection(commander, render);
    if (powers) box.append(powers);
    const report = reportSection(commander);
    if (report) box.append(report);
    {
      // decision 228: what officers do with their pay
      const d = section('Off duty', s.pazaak ? `${s.pazaak.won} won, ${s.pazaak.lost} lost` : ''),
        b = document.createElement('button');
      b.type = 'button';
      b.className = 'gw-open-pazaak';
      b.classList.add(...BTN.split(' '));
      b.innerHTML = '<span>Pazaak, for credits</span><span>Sit down</span>';
      b.onclick = () => openPazaak(commander, render);
      d.append(b);
      box.append(d);
    }
    // rank and perks (decision 147)
    {
      const owed = perksOwed(s),
        d = section('Rank and perks', owed ? `${owed} perk${owed > 1 ? 's' : ''} to pick` : `${s.perks.length} taken`);
      const list = document.createElement('div');
      list.style.cssText = 'display:grid;grid-template-columns:1fr 1fr;gap:6px';
      for (const [id, p] of Object.entries(PERKS)) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = SMALL;
        b.style.textAlign = 'left';
        const taken = s.perks.includes(id);
        b.innerHTML = `<div>${escapeHtml(p.name)}${taken ? ' ✓' : ''}</div><div class="gw-dim gw-small">${escapeHtml(p.text)}</div>`;
        const why = commander.perkBlock(id);
        if (why) greyed(b, why);
        if (taken) b.classList.add('on');
        b.onclick = () => (commander.pickPerk(id), render());
        list.append(b);
      }
      d.append(list);
      box.append(d);
    }
    // name and avatar (decision 130)
    {
      const d = section('Name and portrait');
      d.append(identityEditor(commander, render));
      box.append(d);
    }
  };
  render();
  return { render, close };
}

const BUTTON_CSS = `
.gw-commander-button{position:fixed;z-index:900;display:flex;align-items:center;gap:7px;padding:1px 9px 1px 1px;box-shadow:0 0 0 1px #4a74b8;color:#edf2fb;cursor:pointer;font:400 13px/1.2 var(--eaw-list,Arial,sans-serif);white-space:nowrap}
.gw-commander-button:hover{filter:brightness(1.35)}
.gw-commander-button:focus-visible{outline:2px solid #cfe2ff;outline-offset:1px}
.gw-commander-button img{height:100%;aspect-ratio:1;object-fit:cover}
.gw-commander-button>span{text-align:left;overflow:hidden;text-overflow:ellipsis;max-width:15em}
.gw-commander-button b{font:400 1em/1.2 var(--eaw-bold,Arial);letter-spacing:.03em;color:var(--eaw-cream,#fdf8d4)}
`;

/** The galaxy HUD's commander button: the portrait and rank, opening the panel. Kept in step by update(). */
export function installCommanderButton(commander) {
  if (typeof document === 'undefined') return null;
  document.querySelector('.gw-commander-button')?.remove();
  warStyle('gw-commander-css', BUTTON_CSS);
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'gw-commander-button gw-box';
  b.setAttribute('aria-label', 'Commander');
  const sync = () => {
    const s = commander.state,
      owed = perksOwed(s);
    b.innerHTML = `<img alt="" src="${commanderFace(s)}"><span><b>${escapeHtml(
      commander.name
    )}</b><br><span class="gw-dim">${escapeHtml(rankTitle(rankOf(s), s.faction))}${commander.pointsLeft() ? ' · <span style="color:#ffd27a">skill point</span>' : owed ? ' · <span style="color:#ffd27a">perk ready</span>' : ''}</span></span>`;
  };
  for (const ev of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'wheel']) b.addEventListener(ev, e => e.stopPropagation());
  b.onclick = e => {
    e.stopPropagation();
    openCommanderPanel(commander);
  };
  sync();
  onAvatarChange(sync);
  document.body.append(b);
  // hidden from the battle prompt and the battle's zoom-in until the galaxy is back on screen (the galaxy's own frames stop
  // in a battle)
  const game = commander.game,
    shown = () => {
      if (!b.isConnected) return clearInterval(timer);
      const hide = game.battle || game.over || game.pendingBattle?.request || (globalThis.window?.game && globalThis.window.game !== game);
      b.style.display = hide ? 'none' : 'flex';
      if (hide) return;
      place();
      // and out of the way of a hover popup that opens over it (the hero row's encyclopedia, a tooltip, a menu)
      const at = b.getBoundingClientRect(),
        hits = e => {
          const r = e.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && r.left < at.right && r.right > at.left && r.top < at.bottom && r.bottom > at.top;
        },
        // a popup's root is an empty box at its anchor with the card's parts placed around it
        over = [...document.querySelectorAll('[role=tooltip],[role=menuitem],.galactic-encyclopedia')].some(
          e =>
            !e.hidden &&
            !e.classList.contains('hidden') &&
            getComputedStyle(e).display !== 'none' &&
            (hits(e) || [...e.querySelectorAll('*')].some(hits))
        );
      if (over) b.style.display = 'none';
    },
    // just left of the hero portraits along the top (the galaxy's and the planet view's), at their height and the HUD's
    // scale; the top-right corner while there are none. The strip above the planet view's fleet panes is clear.
    place = () => {
      const scale = Math.min(innerHeight / 768, innerWidth / 1024),
        bar = game.ui?.heroBars?.good?.el,
        rects = [...(bar?.children || [])].map(e => e.getBoundingClientRect()).filter(r => r.width > 0 && r.height > 0),
        h = Math.round(Math.max(24, 36 * scale)),
        right = rects.length ? Math.min(...rects.map(r => r.left)) - 6 : innerWidth - 6,
        top = rects.length ? Math.max(2, Math.min(...rects.map(r => r.top))) : 4;
      b.style.right = `${Math.round(innerWidth - right)}px`;
      b.style.top = `${Math.round(top)}px`;
      b.style.height = `${h}px`;
      b.style.fontSize = `${Math.max(10, Math.round(12 * scale))}px`;
    },
    timer = setInterval(shown, 250);
  shown();
  return { el: b, sync };
}

/** The commander's portrait at the top left of their fleet's pane on the galaxy map. */
export function drawCommanderBadge(game, x, sx, sy, ui, r) {
  const img = commanderFaceImage(game.commander?.state);
  if (!img) return;
  const size = Math.round(15 * ui * r),
    px = Math.round((sx - 20 * ui) * r - size / 2),
    py = Math.round((sy - 14 * ui) * r - size / 2);
  x.save();
  x.fillStyle = '#000';
  x.fillRect(px - 2, py - 2, size + 4, size + 4);
  x.strokeStyle = '#ffd27a';
  x.lineWidth = Math.max(1, r);
  x.strokeRect(px - 1.5, py - 1.5, size + 3, size + 3);
  x.drawImage(img, px, py, size, size);
  x.restore();
}
