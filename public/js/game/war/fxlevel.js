// Galactic War fork (GPL-3.0-or-later): how much of the fork's own battle graphics is drawn (DESIGN.md §6 decision 286).
//
// Every upgrade asks warFx(name) and does nothing at all when the answer is no: at "off" a battle is drawn as Browser Edition draws it.
// "Auto" starts at the top and steps down during a battle that is drawn too slowly, where that can help (FxGovernor).
// Pictures only: nothing in the battle may read any of this, or two players' battles would part ways.
const KEY = 'gw-battle-fx';
export const FX_LEVELS = ['off', 'low', 'medium', 'high'];

/** The lowest level that draws each. */
export const FX_NEEDS = {
  damage: 1,
  deaths: 1,
  ripples: 1,
  arrivals: 1,
  abilities: 1,
  haze: 2,
  hdr: 2,
  reflections: 2,
  contact: 3,
  metal: 3
};

const state = { choice: 'auto', auto: 3 };
try {
  const kept = globalThis.localStorage?.getItem(KEY);
  if (kept === 'auto' || FX_LEVELS.includes(kept)) state.choice = kept;
} catch {}

export const fxChoice = () => state.choice;

export function setFxChoice(choice) {
  state.choice = choice === 'auto' || FX_LEVELS.includes(choice) ? choice : 'auto';
  state.auto = 3;
  try {
    globalThis.localStorage?.setItem(KEY, state.choice);
  } catch {}
}

export const fxLevel = () => (state.choice === 'auto' ? state.auto : FX_LEVELS.indexOf(state.choice));
export const warFx = name => fxLevel() >= FX_NEEDS[name];

/** What auto does: `slow` ms a frame, over `watch` seconds, of which the page's own work is less than `busy`, is one step down. */
export const GOVERNOR = { slow: 22, watch: 4, busy: 0.7, settle: 6 };

export const FX_NAME = 'Battle Effects';
export const FX_TIP =
  "Galactic Campaigns' own battle graphics: scorched and burning hulls, ship deaths, hyperspace jumps, shield ripples, abilities at work (Low), brighter light, reflections and distance haze (Medium), shading where hull parts meet and metal that mirrors sky and planet (High). Auto starts at High and steps down when the graphics card can't keep up. Off is the look of Browser Edition. Some need WebGPU.";
const LABEL = { auto: 'Auto', off: 'Off', low: 'Low', medium: 'Medium', high: 'High' };
export const fxLabel = () => `${FX_NAME}: ${LABEL[state.choice]}`;
export const nextFxChoice = () => setFxChoice(['auto', ...FX_LEVELS][(['auto', ...FX_LEVELS].indexOf(state.choice) + 1) % 5]);

/** The options panel's list. */
export function wireFxSelect(select) {
  if (!select) return;
  select.replaceChildren(...['auto', ...FX_LEVELS].map(v => new Option(LABEL[v], v, false, v === state.choice)));
  select.parentElement.title = FX_TIP;
  select.onchange = () => setFxChoice(select.value);
}

export class FxGovernor {
  constructor() {
    state.auto = 3; // each battle starts afresh
    this.wait = GOVERNOR.settle; // a battle's first seconds are always slow
    this.time = this.work = this.frames = 0;
  }

  /** One frame took `ms`, `work` of it the page's own; `cap` frames a second at most, 0 for no limit. True when it has just stepped down. */
  frame(ms, work, cap = 0) {
    if (state.choice !== 'auto' || state.auto <= 1 || !(ms > 0) || ms > 250) return false; // (a tab that was away)
    if (this.wait > 0) {
      this.wait -= ms / 1000;
      return false;
    }
    this.time += ms;
    this.work += work;
    this.frames++;
    if (this.time < GOVERNOR.watch * 1000) return false;
    const slow = this.time / this.frames > Math.max(GOVERNOR.slow, cap > 0 ? 1300 / cap : 0), // (slower than the player's own limit)
      drawing = this.work < this.time * GOVERNOR.busy; // else the processor is what is late, and drawing less won't help
    this.time = this.work = this.frames = 0;
    if (!slow || !drawing) return false;
    state.auto--;
    this.wait = GOVERNOR.settle;
    return true;
  }
}
