// Galactic War fork (GPL-3.0-or-later): save, restore, and check the restored galaxy matches.
//   node war/test-save.mjs --mod <Remake folder> [--seconds 240] [--after 120]
// The save stays in memory (it is full of the mod's data, so it is never written into the repo).
import { bootWar, WAR_CAMPAIGN } from './headless.mjs';

const arg = (k, d = null) => {
  const i = process.argv.indexOf(k);
  return i < 0 ? d : process.argv[i + 1];
};
const opts = { gameDir: arg('--game'), mod: arg('--mod', process.env.SWR_MOD), campaign: arg('--campaign', WAR_CAMPAIGN) };
const seconds = +arg('--seconds', 240),
  after = +arg('--after', 120);

const a = await bootWar(opts);
const { galaxyHash } = a.engine.net;
const run = async (war, s) => {
  for (let i = 0, n = Math.round(s / war.GTICK); i < n; i++) await war.step();
};
await run(a, seconds);
let save = null;
for (let tries = 0; !save && tries < 600; tries++) {
  save = a.save();
  if (!save) await a.step();
}
if (!save) throw new Error('the story scripts never became saveable');
const parts = war => {
  const keep = { ids: [], hs: [] };
  galaxyHash(war.game, keep);
  return new Map(keep.ids.map((id, i) => [id, keep.hs[i]]));
};
const partsAtSave = parts(a);
const text = JSON.stringify(save),
  hashAtSave = galaxyHash(a.game),
  timeAtSave = a.galaxy.time;
console.log(
  `saved at t=${Math.round(timeAtSave)}s: ${(text.length / 1e6).toFixed(1)} MB, ${save.zones?.zones.length ?? 0} conflict zones, hash ${hashAtSave}`
);

const b = await bootWar({ ...opts, restore: JSON.parse(text) });
const hashRestored = galaxyHash(b.game);
{
  const pb = parts(b),
    diff = [...new Set([...partsAtSave.keys(), ...pb.keys()])].filter(k => partsAtSave.get(k) !== pb.get(k));
  console.log(`parts: ${partsAtSave.size} saved, ${pb.size} restored, ${diff.length} differ: ${diff.slice(0, 12).join(', ')}`);
}
console.log(
  `restored: t=${Math.round(b.galaxy.time)}s, ${b.zones?.zones.size ?? 0} conflict zones, hash ${hashRestored} ${hashRestored === hashAtSave ? 'MATCHES' : 'DIFFERS'}`
);

// Both galaxies share this process's global random stream: give the restored one the stream as
// it was at the save, as a fresh server process would have it.
await run(a, after);
a.engine.setSimRandomState(save.simRandom);
await run(b, after);
const ha = galaxyHash(a.game),
  hb = galaxyHash(b.game);
const owners = war =>
  war.galaxy.planets
    .filter(p => !p.background)
    .map(p => (p.owner || '-')[0])
    .join('');
const same = [...owners(a)].filter((c, i) => c === owners(b)[i]).length;
console.log(
  `after ${after}s more: original ${ha}, restored ${hb} ${ha === hb ? 'MATCH' : 'differ (expected in one process: some engine state is global)'}; planet owners agree on ${same}/${owners(a).length}`
);
process.exit(hashRestored === hashAtSave ? 0 : 1);
