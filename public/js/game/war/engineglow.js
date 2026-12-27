// Galactic War fork (GPL-3.0-or-later): engine lights of the mod's that need calming.
//
// The Executor's engines have a white core as wide as the nozzle, drawn over itself until it is a white ball behind each of them,
// inside halos of pure red wider than the engine. The file stays the mod's; these are factors on its layers, by their names, as it is read.
// `size` is how large they are and `light` how bright, in red, green and blue.
const CALMED = [
  {
    file: /^PE_EXECUTOR_STAR_DREADNAUGHT_[LS]\.ALO$/,
    layers: [
      { name: /^engine_core/i, size: 0.7, light: [0.42, 0.2, 0.13] },
      { name: /^engine_pulse$/i, size: 0.75, light: [0.6, 1, 1] },
      { name: /glow_close/i, size: 0.62, light: [0.6, 1, 1] },
      { name: /glow_middle/i, size: 0.5, light: [0.36, 1, 1] },
      { name: /glow_distant/i, size: 0.45, light: [0.3, 1, 1] }
    ]
  }
];

/** A particle file as it was read, its layers calmed where it is one of these. */
export function calmEngines(file, effect) {
  const layers = effect && CALMED.find(c => c.file.test(file))?.layers;
  if (layers)
    for (const e of effect.emitters) {
      const calm = layers.find(l => l.name.test(e.name));
      if (!calm) continue;
      const { size, light } = calm;
      e.tracks = e.tracks.map((track, i) => (i < 3 ? track.map(v => v * light[i]) : i === 4 ? track.map(v => v * size) : track));
    }
  return effect;
}
