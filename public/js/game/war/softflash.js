// Galactic War fork (GPL-3.0-or-later): no blast may blank the screen (DESIGN.md §6 decision 289). The mod opens some of its largest
// explosions with glows many times a ship's length across, for a third of a second: a white screen each time a Star Destroyer goes.
// Such a glow starts here at about the size and brightness it settles to; the rest of the explosion is as the mod has it.
export const FLASH = { from: 5000, falls: 1.8, over: 1.25 }; // size it must open at, how far it must fall, and what is left of the spike

const ADDITIVE = new Set([1, 4]);

/** The sample at which an opening glow has settled, or 0 when the emitter has no such spike. Tracks: red, green, blue, alpha, size. */
function settled(e) {
  const size = e.tracks?.[4];
  if (!size?.length || !ADDITIVE.has(e.blend) || !(size[0] > FLASH.from)) return 0;
  let k = 0;
  for (let i = 1; i <= size.length / 3; i++) if (size[i] < size[k]) k = i;
  return size[0] > size[k] * FLASH.falls ? k : 0;
}

const known = new WeakMap();

/** `def` without its opening spikes: a copy, or `def` itself when it has none. */
export function softFlash(def) {
  if (!known.has(def)) known.set(def, soften(def));
  return known.get(def);
}

function soften(def) {
  if (!def.emitters?.some(settled)) return def;
  const copies = new Map(def.emitters.map(e => [e, { ...e }]));
  for (const [e, copy] of copies) {
    if (e.trail) copy.trail = copies.get(e.trail) || e.trail;
    const k = settled(e);
    if (!k) continue;
    copy.tracks = e.tracks.map((t, n) => {
      if (n > 4) return t;
      const soft = t.slice(),
        most = t[k] * FLASH.over;
      for (let i = 0; i < k; i++) soft[i] = Math.min(t[i], most);
      return soft;
    });
  }
  return { ...def, emitters: [...copies.values()] };
}
