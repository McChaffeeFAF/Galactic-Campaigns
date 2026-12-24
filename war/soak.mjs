// Galactic War fork (GPL-3.0-or-later): runs an all-AI galaxy headless as fast as it goes and
// reports whether it keeps going: stalls, throws, planets changing hands, battles, step times.
//   node war/soak.mjs --mod <Remake folder> [--campaign GalacticConquest_Grand_Empire] [--hours 2] [--every 300]
// Prints counts only; it writes nothing.
import { bootWar, WAR_CAMPAIGN } from './headless.mjs';

const arg = (k, d = null) => {
  const i = process.argv.indexOf(k);
  return i < 0 ? d : process.argv[i + 1];
};
const hours = +arg('--hours', 1),
  every = +arg('--every', 300);

const t0 = performance.now();
const war = await bootWar({
  gameDir: arg('--game'),
  mod: arg('--mod', process.env.SWR_MOD),
  campaign: arg('--campaign', WAR_CAMPAIGN),
  seed: +arg('--seed', 1),
  holdSeconds: arg('--hold') === null ? undefined : +arg('--hold')
});
const { game, galaxy: g, GTICK } = war;
console.log(
  `booted ${g.campaign?.name || ''} in ${((performance.now() - t0) / 1000).toFixed(1)} s: ${war.sides.length} sides, ${g.planets.filter(p => !p.background).length} planets, ${g.fleets.length} fleets`
);
for (const h of war.folded?.inherited || []) console.log('  hero inherited:', h);
if (war.folded?.rebels)
  console.log(
    '  rebel start: took',
    war.folded.rebels.taken.join(', '),
    '| gave up',
    war.folded.rebels.dropped.join(', '),
    '|',
    war.folded.rebels.moved,
    'ships moved'
  );

const owners = () => {
  const n = {};
  for (const p of g.planets) if (!p.background && p.owner) n[p.owner] = (n[p.owner] || 0) + 1;
  return n;
};
const start = owners();
// the engine keeps only the last 100 battles: count them all here
let battleCount = 0;
let goalSeen = 0;
// decision 128: battles of three or more sides (teams), and of three or more factions
let multiTeams = 0,
  multiFactions = 0;
{
  const h = game.battles.history,
    push = h.push.bind(h);
  h.push = (...rows) => {
    battleCount += rows.length;
    for (const r of rows) {
      if ((r.teams?.length || 0) >= 3) multiTeams++;
      if ((r.teams?.flat().length || 0) >= 3) multiFactions++;
    }
    return push(...rows);
  };
}
let ms = [],
  stalled = 0,
  lastTime = g.time,
  errors = 0;
const steps = Math.round((hours * 3600) / GTICK),
  sampleEvery = Math.round(every / GTICK);
const wall = performance.now();
for (let i = 1; i <= steps; i++) {
  const a = performance.now();
  try {
    await war.step();
  } catch (err) {
    errors++;
    if (errors <= 5) console.log('  step', i, 'threw:', err?.stack?.split('\n').slice(0, 3).join(' | '));
    if (errors > 50) break;
  }
  ms.push(performance.now() - a);
  if (i % sampleEvery === 0) {
    const held = game.busy || game.held || game.paused;
    if (g.time === lastTime || held) stalled++;
    lastTime = g.time;
    const o = owners(),
      top = Object.entries(o)
        .sort((x, y) => y[1] - x[1])
        .slice(0, 6)
        .map(([f, n]) => f + ' ' + n)
        .join(', ');
    const sorted = [...ms].sort((x, y) => x - y);
    console.log(
      `t=${Math.round(g.time)}s fleets ${g.fleets.length} battles ${battleCount} (3+ sides ${multiTeams}) ` +
        (war.zones ? `zones ${war.zones.zones.size} (resolved ${war.zones.resolved}, closed ${war.zones.dissolved}) ` : '') +
        `step ${(ms.reduce((s, v) => s + v, 0) / ms.length).toFixed(2)}ms p99 ${sorted[Math.floor(sorted.length * 0.99)].toFixed(1)} ` +
        `${held ? 'HELD(busy ' + !!game.busy + ' held ' + !!game.held + ' paused ' + !!game.paused + ') ' : ''}| ${top}`
    );
    ms = [];
    // goal chains (slice 5): every stage change since the last sample
    const events = game.ai.goalEvents || [];
    for (; goalSeen < events.length; goalSeen++) {
      const e = events[goalSeen];
      console.log(
        `  goal ${e.faction} ${e.event} ${e.from ? e.from + ' -> ' + e.to : e.planet || e.target || e.stage || ''}` +
          `${e.variant ? ' (' + e.variant + ')' : ''}${e.share !== undefined ? ' at ' + e.share : ''} t=${e.time}s`
      );
    }
  }
  if (game.over) {
    console.log('  game.over at', Math.round(g.time));
    break;
  }
}
for (const side of game.ai.sides.values()) {
  // decisions 87 and 120: what each side's fleets did
  const did = ['attacks', 'raids', 'raidsWon', 'defends', 'retreats'].map(k => `${k} ${side[k] || 0}`).join(', ');
  if (side.attacks || side.raids || side.defends) console.log(`fighting: ${side.faction} ${did}`);
  const st = game.ai.goalStage?.(side);
  if (st) console.log(`goal stage: ${side.faction} ${st.id} (${st.label})${st.variant ? ' [' + st.variant + ']' : ''}`);
}
// decision 125: ship variety in each main fleet, by what it holds now: distinct hulls, and the
// largest single hull's share of each class's population. VARIETY_RAW lines list the hulls.
{
  const { shipClass } = await import('../public/js/game/war/ai/spending.js');
  const { db } = await import('../public/js/gamedata.js');
  const distinct = [],
    tops = { fighter: [], line: [], capital: [] };
  for (const side of game.ai.sides.values()) {
    const at = game.ai.index(side);
    for (const fleet of game.ai.fleetsOf(side, 'main')) {
      const hulls = new Map();
      for (const nid of fleet.members) {
        const t = at.get(nid) && (at.get(nid).record.carries || at.get(nid).record.type);
        if (t) hulls.set(t.name, (hulls.get(t.name) || 0) + t.num('Population_Value', 0));
      }
      if (!hulls.size) continue;
      console.log('VARIETY_RAW', JSON.stringify({ faction: side.faction, fleet: fleet.id, hulls: [...hulls] }));
      distinct.push(hulls.size);
      const byClass = {};
      for (const [name, pop] of hulls) {
        const c = shipClass(db.type(name));
        (byClass[c] ||= []).push(pop);
      }
      const line = Object.entries(byClass).map(([c, pops]) => {
        const share = Math.max(...pops) / pops.reduce((s, n) => s + n, 0);
        tops[c].push(share);
        return `${c} ${pops.length} hulls top ${(share * 100).toFixed(0)}%`;
      });
      console.log(`variety: ${side.faction} main ${fleet.id}: ${hulls.size} hulls | ${line.join(', ')}`);
    }
  }
  const avg = a => (a.length ? a.reduce((s, n) => s + n, 0) / a.length : NaN);
  console.log(
    `variety: main fleets ${distinct.length}, distinct hulls avg ${avg(distinct).toFixed(1)}; top hull share avg ` +
      Object.entries(tops)
        .map(([c, a]) => `${c} ${(avg(a) * 100).toFixed(0)}% (${a.length})`)
        .join(', ')
  );
}
const end = owners(),
  changed = Object.keys({ ...start, ...end }).filter(f => (start[f] || 0) !== (end[f] || 0));
console.log(
  `done: ${Math.round(g.time)} galactic s in ${((performance.now() - wall) / 1000).toFixed(0)} s wall, ` +
    `${battleCount} battles (${multiTeams} of 3+ sides, ${multiFactions} of 3+ factions), ${errors} step errors, ${stalled} stalled samples, ` +
    `AI errors ${Object.keys(game.ai.report?.().errors || {}).length}, story errors ${Object.keys(game.story.report?.().errors || {}).length}`
);
console.log('owners changed:', changed.map(f => `${f} ${start[f] || 0}->${end[f] || 0}`).join(', ') || 'none');
const rep = game.story.report?.() || {};
for (const [k, v] of Object.entries(rep.errors || {})) console.log('  story error', k, '::', String(v).slice(0, 160));
console.log(
  '  story missing functions:',
  Object.keys(rep.missing || {}).length,
  Object.keys(rep.missing || {})
    .slice(0, 12)
    .join(', ')
);
process.exit(0);
