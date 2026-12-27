// Galactic War fork (GPL-3.0-or-later): steps a headless war galaxy, times its steps, and prints a digest of its whole
// state, so that a speed-up can be shown to change nothing. No page, no window, no server.
//   SWR_GAME=<EaW folder> node tools/bench-wargalaxy.mjs --mod <Remake folder> [--minutes 10] [--skip 1] [--seed 1]
//   ... --digest <file>     the state's digest every 10 galactic seconds, one line each (compare two files)
//   ... --root <folder>     the code of another copy of this repo, for a before and after
import path from 'node:path';
import { createHash } from 'node:crypto';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { writeFileSync } from 'node:fs';

const arg = (key, fallback = null) => {
  const at = process.argv.indexOf(key);
  return at < 0 ? fallback : process.argv[at + 1];
};
const root = path.resolve(arg('--root', fileURLToPath(new URL('..', import.meta.url)))),
  seed = +arg('--seed', 1);
// the galaxy draws from its own seeded numbers; what draws from the browser's gets the same ones every run
let drawn = seed >>> 0;
Math.random = () => (drawn = (Math.imul(drawn, 1664525) + 1013904223) >>> 0) / 4294967296;
const { bootWar } = await import(pathToFileURL(path.join(root, 'war/headless.mjs')).href);
const war = await bootWar({ gameDir: arg('--game'), mod: arg('--mod', process.env.SWR_MOD), seed }),
  steps = Math.round((+arg('--minutes', 10) * 60) / war.GTICK),
  skip = Math.round((+arg('--skip', 1) * 60) / war.GTICK),
  ms = [],
  lines = [];
const digest = () => {
  const state = war.save();
  if (!state) return 'between saves'; // a story script is in mid-call
  delete state.saved;
  return createHash('sha1').update(JSON.stringify(state)).digest('hex').slice(0, 16);
};
for (let step = 0; step < steps; step++) {
  if (step % 300 === 0) lines.push(step + ' ' + digest() + ' ' + drawn);
  const from = performance.now();
  await war.step();
  if (step >= skip) ms.push(performance.now() - from);
  if (step % 10 === 0) await new Promise(r => setImmediate(r));
}
lines.push('end ' + digest() + ' ' + drawn);
if (arg('--digest')) writeFileSync(arg('--digest'), lines.join('\n') + '\n');
const sorted = ms.slice().sort((a, b) => a - b),
  at = share => sorted[Math.floor(sorted.length * share)].toFixed(3),
  g = war.galaxy;
console.log(
  `bench-wargalaxy seed ${seed}: ${steps} steps, ${g.fleets.length} fleets, ${g.fleets.reduce((n, f) => n + f.units.length, 0)} units, ` +
    `${war.game.battles.history.length} battles, digests ${createHash('sha1').update(lines.join()).digest('hex').slice(0, 10)}`
);
console.log(
  `  step mean ${(ms.reduce((a, b) => a + b, 0) / ms.length).toFixed(3)} median ${at(0.5)} p95 ${at(0.95)} max ${sorted.at(-1).toFixed(2)} ms over ${ms.length} steps`
);
process.exit(0);
