// Galactic War fork (GPL-3.0-or-later): small updates for the battles of a hosted war (DESIGN.md §6 decision 321, NETWORK.md).
//
// Upstream's stream (tacticalstream.js, spacepatch.js) sends what changed since the last update, each number in full. In a large battle
// most of that is shots: they fly straight, yet each sent its new place 15 times a second, and what a shot looks like went again with
// all the others' whenever one was fired. Here the host
//   - rounds what it sends to steps nobody can see (`tidy`), so both ends hold the same whole numbers;
//   - sends for each number only how far it is from what the page can work out itself: a shot goes on as it flew, all else stays;
//   - sends lists by their keys: what is new or changed, and what is gone.
// Nothing is lost on the way: a page rebuilds exactly the rounded picture, whichever update it had last. Only the host chooses this form
// (`stream.codec`, war/battlehost.mjs); a page knows it by the patch's `war` field (spacepatch.js).
// No sines or roots here: two browsers may round those differently, and the ends must agree to the last digit.
import { UNIT, SHOT, POINT, ABILITY } from '../spacerecord.js';
import { changes, patched } from '../campaignstream.js';

const NONE = -(2 ** 31); // "no value" (null)
const MOST = 2 ** 40; // a number past this is no value either: sums of larger ones would lose their last digits
// How fine each column is: steps to one. 1 for numbers and flags; `keep`: columns where a little more than nothing must not become nothing.
const PLACE = 16,
  TURN = 8192, // (a ship may be 8,000 long: a coarser turn would show at her bow)
  SHARE = 1024;
const TABLES = {
  units: {
    width: UNIT,
    keys: 1,
    steps: [1, 1, PLACE, PLACE, PLACE, TURN, TURN, TURN, SHARE, SHARE, 64, 64, 128, 1, 1, TURN],
    keep: [8, 9]
  },
  shots: { width: SHOT, keys: 1, steps: [1, PLACE, PLACE, PLACE, 64, 64, 64, 60, 1], keep: [], flies: true },
  points: { width: POINT, keys: 2, steps: [1, 1, 1, 1, SHARE, 512, 512], keep: [4] },
  abilities: { width: ABILITY, keys: 2, steps: [1, 1, 1, 30, 30], keep: [3, 4] }
};
const LISTS = { props: e => e[0], spawns: e => e.wid };
const FLIGHT = { at: 1, by: 4, age: 7 }; // a shot's place, its way in a second, and its age

const whole = (value, steps, keep) => {
  if (value === null || value === undefined || !Number.isFinite(value)) return NONE;
  const n = Math.round(value * steps);
  if (Math.abs(n) > MOST) return NONE;
  return n || !keep || !value ? n + 0 : Math.sign(value);
};
const real = (n, steps) => (n === NONE ? null : n / steps);

/** A battle's picture rounded to what is sent. */
export function tidy(snapshot) {
  const out = { ...snapshot };
  for (const [name, T] of Object.entries(TABLES)) {
    const rows = snapshot[name];
    if (!rows) continue;
    const { width, steps } = T,
      keep = steps.map((_, c) => T.keep.includes(c)),
      to = (out[name] = new Array(rows.length));
    for (let i = 0, c = 0; i < rows.length; i++, c = c + 1 === width ? 0 : c + 1) to[i] = real(whole(rows[i], steps[c], keep[c]), steps[c]);
  }
  return out;
}
/** An effect's or a sound's numbers, short. */
export function tidyEvent(v) {
  if (typeof v === 'number') return Number.isInteger(v) || !Number.isFinite(v) ? v : Math.round(v * 1000) / 1000;
  if (Array.isArray(v)) return v.map(tidyEvent);
  return v;
}

// ---- numbers as text: 7 bits a character, small ones first; what JSON would have to escape is moved out of the way ----
class Writer {
  constructor() {
    this.codes = [];
  }
  put(n) {
    // (no shifts: they cut at 32 bits)
    let z = n < 0 ? -n * 2 - 1 : n * 2;
    while (z >= 32) {
      this.codes.push(48 + 32 + (z % 32));
      z = Math.floor(z / 32);
    }
    this.codes.push(48 + z);
  }
  text() {
    let s = '';
    for (let i = 0; i < this.codes.length; i += 8192) s += String.fromCharCode(...this.codes.slice(i, i + 8192));
    return s.replace(/\\/g, '!');
  }
}
class Reader {
  constructor(text) {
    this.text = text;
    this.at = 0;
  }
  get() {
    let z = 0,
      by = 1;
    for (;;) {
      if (this.at >= this.text.length) throw new Error('A battle update ends too early');
      const c = this.text.charCodeAt(this.at++),
        n = (c === 33 ? 92 : c) - 48;
      if (n < 0 || n > 63) throw new Error('A battle update cannot be read');
      z += (n % 32) * by;
      if (n < 32) break;
      by *= 32;
    }
    if (!Number.isSafeInteger(z)) throw new Error('A battle update cannot be read');
    return z % 2 ? -(z + 1) / 2 : z / 2;
  }
}

const keyOf = (rows, o, T) => (T.keys === 1 ? rows[o] : rows[o] * 4096 + rows[o + 1]);

// What a page expects in column c of a row it had, `ticks` sixtieths of a second later.
function expected(T, rows, o, c, ticks) {
  const n = whole(rows[o + c], T.steps[c]);
  if (!T.flies || n === NONE) return n;
  if (c === FLIGHT.age) return n + ticks;
  const k = c - FLIGHT.at;
  if (k < 0 || k > 2) return n;
  const there = Math.round((rows[o + c] + (rows[o + FLIGHT.by + k] * ticks) / 60) * T.steps[c]);
  return Math.abs(there) > MOST ? n : there;
}

/** The change from one table to the next, column by column, or null when there is none. */
export function packTable(name, before, after) {
  const T = TABLES[name],
    W = T.width,
    n = after.length / W;
  if (before.length === after.length && before.every((v, i) => v === after[i])) return null;
  const had = new Map();
  for (let o = 0; o < before.length; o += W) had.set(keyOf(before, o, T), o);
  const from = [],
    w = new Writer(),
    aged = new Map();
  for (let i = 0; i < n; i++) from.push(had.get(keyOf(after, i * W, T)) ?? -1);
  let ticks = 0;
  if (T.flies) {
    for (let i = 0; i < n; i++)
      if (from[i] >= 0) {
        const d = whole(after[i * W + FLIGHT.age], 60) - whole(before[from[i] + FLIGHT.age], 60);
        aged.set(d, (aged.get(d) || 0) + 1);
      }
    for (const [d, times] of aged) if (times > (aged.get(ticks) || 0)) ticks = d;
  }
  w.put(n);
  w.put(ticks);
  // where each row was: rows keep their order, so mostly the one after the last. A new row says 1 and leaves the count alone
  let next = 0;
  for (let i = 0; i < n; i++) {
    if (from[i] < 0) w.put(1);
    else {
      const d = from[i] / W - next;
      w.put(d >= 1 ? d + 1 : d);
      next = from[i] / W + 1;
    }
  }
  for (let c = 0; c < W; c++) {
    let last = 0;
    for (let i = 0; i < n; i++) {
      const v = whole(after[i * W + c], T.steps[c]);
      if (from[i] >= 0) {
        if (c >= T.keys) w.put(v - expected(T, before, from[i], c, ticks));
      } else {
        w.put(v - last);
        last = v;
      }
    }
  }
  return w.text();
}

export function unpackTable(name, before, text) {
  const T = TABLES[name],
    W = T.width,
    r = new Reader(text),
    n = r.get(),
    ticks = r.get();
  // (a row takes at least one character)
  if (!(n >= 0) || n > text.length) throw new Error('A battle update cannot be read');
  const from = [],
    out = new Array(n * W);
  let next = 0;
  for (let i = 0; i < n; i++) {
    const d = r.get();
    if (d === 1) from.push(-1);
    else {
      const at = next + (d > 1 ? d - 1 : d);
      if (at < 0 || (at + 1) * W > before.length) throw new Error('A battle update names a row that is not there');
      from.push(at * W);
      next = at + 1;
    }
  }
  for (let c = 0; c < W; c++) {
    let last = 0;
    for (let i = 0; i < n; i++) {
      if (from[i] >= 0)
        out[i * W + c] = c < T.keys ? before[from[i] + c] : real(r.get() + expected(T, before, from[i], c, ticks), T.steps[c]);
      else {
        last += r.get();
        out[i * W + c] = real(last, T.steps[c]);
      }
    }
  }
  return out;
}

// ---- lists by key: the order is that of their first coming, as in SpaceState's maps ----
const same = (a, b) => changes(a, b) === null;
function packList(key, before, after) {
  const had = new Map(before.map(e => [key(e), e])),
    now = new Set(after.map(key)),
    gone = [...had.keys()].filter(k => !now.has(k)),
    fresh = after.filter(e => !had.has(key(e)) || !same(had.get(key(e)), e));
  return gone.length || fresh.length ? [gone, fresh] : null;
}
function unpackList(key, before, [gone, fresh]) {
  if (!Array.isArray(gone) || !Array.isArray(fresh)) throw new Error('A battle update cannot be read');
  const m = new Map(before.map(e => [key(e), e]));
  for (const k of gone) m.delete(k);
  for (const e of fresh) m.set(key(e), e);
  return [...m.values()];
}

// What the shots look like: those no longer flying are gone, so only the new ones are told, each look once.
function packLooks(before, after) {
  const had = new Set(before.map(s => s.id)),
    looks = new Map(),
    rows = [];
  for (const { id, from, ...look } of after) {
    if (had.has(id)) continue;
    const k = JSON.stringify(look);
    if (!looks.has(k)) looks.set(k, looks.size);
    rows.push(id, from, looks.get(k));
  }
  return rows.length ? [[...looks.keys()].map(k => JSON.parse(k)), rows] : null;
}
function unpackLooks(before, packed, shots) {
  const flying = new Set();
  for (let o = 0; o < shots.length; o += SHOT) flying.add(shots[o]);
  const out = before.filter(s => flying.has(s.id));
  if (packed && !(Array.isArray(packed[0]) && Array.isArray(packed[1]) && packed[1].length % 3 === 0))
    throw new Error('A battle update cannot be read');
  if (packed)
    for (let i = 0; i < packed[1].length; i += 3) {
      const [id, from, look] = packed[1].slice(i, i + 3);
      if (!packed[0][look]) throw new Error('A battle update cannot be read');
      out.push({ ...packed[0][look], id, from });
    }
  return out;
}

const OWN = [...Object.keys(TABLES), ...Object.keys(LISTS), 'fresh'];

/** As spacepatch.js tacticalChanges, for tidy pictures. */
export function warChanges(before, after) {
  const was = before.snapshot,
    now = after.snapshot;
  if (!now?.units || !was?.units || before.tick === after.tick) return changes(before, after);
  const rest = { ...now },
    war = {};
  for (const k of OWN) rest[k] = was[k];
  const patch = changes(before, { ...after, snapshot: rest }) || {};
  for (const k of Object.keys(TABLES)) war[k] = packTable(k, was[k], now[k]);
  for (const [k, key] of Object.entries(LISTS)) war[k] = packList(key, was[k], now[k]);
  war.fresh = packLooks(was.fresh, now.fresh);
  for (const k of OWN) if (!war[k]) delete war[k];
  patch.war = war;
  return patch;
}

export function warPatched(before, patch) {
  const { war, ...common } = patch.common,
    result = patched(before, { ...patch, common }),
    was = before.common.snapshot,
    now = { ...result.common.snapshot };
  for (const k of Object.keys(TABLES)) now[k] = war[k] ? unpackTable(k, was[k], war[k]) : was[k];
  for (const [k, key] of Object.entries(LISTS)) now[k] = war[k] ? unpackList(key, was[k], war[k]) : was[k];
  now.fresh = unpackLooks(was.fresh, war.fresh, now.shots);
  result.common = { ...result.common, snapshot: now };
  return result;
}

export const warCodec = { tidy, tidyEvent, changes: warChanges };
