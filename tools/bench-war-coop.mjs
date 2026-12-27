// Galactic War fork (GPL-3.0-or-later): what the help for factions without players does (public/js/game/war/coop.js), measured.
// No window, no server, nothing written.
//
//   node tools/bench-war-coop.mjs --split 12/0/0 [--off] [--minutes 60] [--seed 7] [--packs 4] [--idle] [--set pull=0,yards=0.5]
//     a headless war with commanders played by a simple script: they go about in packs of 4 (or --packs n), take the nearest
//     enemy world where they are clearly stronger than what is seen there, buy ships and come back when their fleet is lost.
//     All battles are settled by autoresolve. The three numbers are the Empire's, the Rebels' and the Consortium's players.
//   node tools/bench-war-coop.mjs --battle 12 [--cap 650] [--sides 1] [--seconds 240]
//     one battle of so many commanders (150 population each) against a computer side with that cap: what a step costs the host
import { bootWar, gamePath } from '../war/headless.mjs';

const arg = (k, d) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : d),
  has = k => process.argv.includes(k),
  mod = process.env.SWR_TEST_MOD,
  key = x => String(x || '').toUpperCase();
gamePath();
const { COOP } = await import('../public/js/game/war/coop.js');
if (has('--off')) COOP.on = false;
for (const x of arg('--set', '').split(',').filter(Boolean)) COOP[x.split('=')[0]] = +x.split('=')[1]; // other numbers: --set pull=0,yards=0.5
const seed = +arg('--seed', 7),
  war = await bootWar({ mod, seed, holdSeconds: 60 }),
  { game, galaxy: g, engine: e } = war,
  { db } = e,
  { Commander, newCommanderState, FLAGSHIPS } = await import('../public/js/game/war/commander.js'),
  { catalogue } = await import('../public/js/game/war/ai/spending.js'),
  { isMegaHull } = await import('../public/js/game/war/ai/megaships.js'),
  { ownReach } = await import('../public/js/game/war/ai/spending.js'),
  { enemy } = await import('../public/js/game/galacticrelation.js'),
  popOf = u => (u.carries || u.type).num('Population_Value', 0);

let made = 0;
function commander(faction, p = null) {
  const id = 'bot' + ++made,
    name = g.players.find(x => key(x.faction) === key(faction)).faction,
    c = new Commander(game, { ...newCommanderState(name), id });
  if (!c.place(c.flagshipOptions()[0])) throw new Error('no flagship for ' + faction);
  g.warSeats[id] = c.state;
  game.seats.set(id, c);
  if (p !== null) Object.assign(c.fleet(), { planet: p, leg: null, path: [], dest: -1 });
  return c;
}
/** Fills a commander's fleet to 150 population with ships its side can have now. */
function fill(c, share = 1) {
  const f = c.fleet(),
    tech = c.player().tech || 1,
    list = catalogue(c.faction).filter(
      s => !isMegaHull(s.type) && s.type.num('Tech_Level', 0) <= tech && s.pop <= 30 && !/_(MP|Template)$/i.test(s.type.name)
    );
  for (let i = 0, had = c.population(); had < c.popCap() * share && i < 200; i++) {
    const s = list[(i * 7 + made) % list.length];
    if (had + s.pop > c.popCap()) continue;
    const r = { type: s.type, owner: c.faction };
    f.units.push(r);
    e.stampIds(g);
    c.state.nids = [...c.state.nids, r.nid]; // (a new list: the commander keeps a set of it)
    had += s.pop;
  }
}
const pct = (list, q) => list[Math.floor(list.length * q)] ?? NaN;

if (has('--battle')) {
  const n = +arg('--battle', 12),
    cap = +arg('--cap', 650),
    sides = +arg('--sides', 1);
  const { battleSetupFor } = await import('../public/js/game/war/runningbattles.js'),
    { hostBattle } = await import('../war/battlehost.mjs'),
    { WireSession } = await import('../war/battlewire.mjs');
  game.ai.update = () => {};
  for (const p of g.players) p.tech = 4;
  const planet = g.planets.find(
      p => !p.background && !p.warPlaceholder && p.type.str('Space_Tactical_Map').trim() && !g.fleets.some(f => f.planet === p.index)
    ),
    p = planet.index;
  Object.assign(planet, { owner: 'Empire', station: null, stationOwner: null, spaceLevel: 0, orbitalStructures: [] });
  for (let i = 0; i < n; i++) fill(commander('Empire', p));
  const foes = ['RebelAlliance', 'CriminalUnderworld'].slice(0, sides);
  for (const f of foes) {
    const name = g.players.find(x => key(x.faction) === key(f)).faction,
      list = catalogue(name).filter(s => !isMegaHull(s.type) && s.type.num('Tech_Level', 0) <= 4 && s.pop <= 40),
      units = [];
    for (let i = 0, had = 0; had < 1200; i++)
      had += (units.push({ type: list[(i * 5) % list.length].type, owner: name }), popOf(units.at(-1)));
    g.fleets.push({ owner: name, planet: p, units, path: [], dest: -1, leg: null, pos: null, slot: 0 });
  }
  e.stampIds(g);
  war.zones.hold(p, foes[0], 'Empire');
  COOP.battle = 1e6; // (the cap asked for, whatever the players' number)
  COOP.most = 200 + (cap - 200) * sides;
  game.ai.coop = { seen: {}, against: 'EMPIRE', shares: cap > 200 ? { REBELALLIANCE: 1, CRIMINALUNDERWORLD: 1 } : {} };
  const setup = battleSetupFor(game, war.zones.at(p));
  setup.seed = 3;
  const host = await hostBattle(JSON.parse(JSON.stringify(setup)), {
      port: 0,
      log() {},
      realtime: false,
      session: new WireSession(() => {})
    }),
    w = host.world,
    ms = [];
  let peak = 0,
    fielded = 0,
    theirs = 0;
  for (let i = 0; i < +arg('--seconds', 240) * 30 && !host.game.over; i++) {
    for (let spin = 0; !w.paths.ready() && spin < 200000; spin++) await new Promise(r => setImmediate(r));
    const t = performance.now();
    host.step(1);
    ms.push(performance.now() - t);
    if (i % 30 === 0) {
      peak = Math.max(peak, w.units.filter(u => !u.dead).length);
      const ai = w.players.filter(q => !q.human && foes.some(f => key(f) === key(q.factionName)));
      theirs = Math.max(theirs, ...ai.map(q => q.pop));
      fielded = Math.max(
        fielded,
        w.players.reduce((s, q) => s + (q.human ? q.pop : 0), 0)
      );
      await new Promise(r => setImmediate(r));
    }
  }
  const late = ms.slice(900).sort((a, b) => a - b),
    worst = Math.max(
      ...Array.from({ length: Math.floor(ms.length / 300) }, (_, i) => ms.slice(i * 300, i * 300 + 300).reduce((a, b) => a + b, 0) / 300)
    );
  console.log(
    `battle: ${n} players with ${fielded} population against ${theirs} (cap ${cap}, ${sides} side${sides > 1 ? 's' : ''}); ${peak} units at most; ` +
      `${(ms.length / 30) | 0} s; step mean ${(late.reduce((a, b) => a + b, 0) / late.length).toFixed(1)} ms, 95% ${pct(late, 0.95).toFixed(1)}, ` +
      `99% ${pct(late, 0.99).toFixed(1)}, the worst ten seconds ${worst.toFixed(1)} (33.3 is real time)`
  );
  process.exit(0);
}

// ---- a war ----
const split = arg('--split', '12/0/0').split('/').map(Number),
  sidesOf = ['EMPIRE', 'REBELALLIANCE', 'CRIMINALUNDERWORLD'],
  packs = [];
sidesOf.forEach((f, i) => {
  const all = Array.from({ length: split[i] || 0 }, () => commander(f));
  while (all.length) packs.push(all.splice(0, +arg('--packs', 4)));
});
for (const c of packs.flat()) fill(c, 0.4);
const stats = { taken: {}, attacks: {}, battles: 0 };
/** One look of a pack at the map. */
function play(pack) {
  const tools = game.ai.fightTools;
  for (const c of pack) {
    if (!c.state.flagship) c.place(c.flagshipOptions().at(-1));
    const f = c.fleet();
    if (!f || f.leg) continue;
    // (what they can pay for, bought at once: a script has no patience for yards)
    const own = key(g.planets[f.planet].owner) === key(c.faction);
    if (own && !war.zones.at(f.planet)) {
      const list = catalogue(c.faction).filter(
        s => !isMegaHull(s.type) && s.type.num('Tech_Level', 0) <= (c.player().tech || 1) && s.pop >= 5
      );
      for (const s of list) {
        const cost = s.type.num('Build_Cost_Credits', 0);
        if (cost > c.state.credits || c.population() + s.pop > c.popCap()) continue;
        const r = { type: s.type, owner: c.faction };
        f.units.push(r);
        e.stampIds(g);
        c.state.nids = [...c.state.nids, r.nid]; // (a new list: the commander keeps a set of it)
        c.state.credits -= cost;
        break;
      }
    }
  }
  const lead = pack.find(c => c.fleet() && !c.fleet().leg);
  if (!lead) return;
  const here = lead.fleet().planet;
  if (war.zones.at(here)) return;
  const away = pack.filter(c => c.fleet() && !c.fleet().leg && c.fleet().planet !== here && !war.zones.at(c.fleet().planet)),
    send = (c, to) => game.asFaction(c.faction, () => game.moveFleet(c.fleet(), to, null, null, null));
  if (away.length) return away.forEach(c => send(c, here));
  if (pack.some(c => c.fleet()?.leg)) return;
  // a world they came to take is theirs once it is empty: they wait there a while
  if (enemy(lead.faction, g.planets[here].owner) && ai.time - (pack.since || 0) < 120) return;
  if (pack.reduce((n, c) => n + c.population(), 0) < 0.5 * pack.length * 150)
    return void (key(g.planets[here].owner) !== key(lead.faction) && pack.forEach(c => c.fleet() && send(c, lead.player().home)));
  const mine = pack.reduce((n, c) => n + c.fleet().units.reduce((s, u) => s + tools.recordPower(u, c.faction), 0), 0);
  let best = null;
  for (const [p, d] of ownReach(g, lead.faction, here)) {
    const t = g.planets[p];
    if (!d || t.warPlaceholder || t.destroyed || t.background || !(enemy(lead.faction, t.owner) || /neutral/i.test(t.owner || '')))
      continue;
    if (packs.some(x => x !== pack && x.to === p)) continue;
    if (mine < 1.3 * tools.defence(p, lead.faction, { reach: 0 })) continue;
    const score = (1 + (t.warHoldings || 0) / 1000) / d;
    if (!best || score > best.score) best = { p, score };
  }
  if (!best) return;
  pack.to = best.p;
  pack.since = ai.time;
  for (const c of pack) if (c.fleet()) send(c, best.p);
}
const { ai } = game,
  STEP = 0.2,
  minutes = +arg('--minutes', 60),
  every = +arg('--every', 15);
const move = ai.moveFleet.bind(ai);
ai.moveFleet = (side, fleet, to, ...more) => {
  const was = fleet.task,
    out = move(side, fleet, to, ...more);
  if (out && !was && enemy(side.faction, g.planets[to].owner) && ['main', 'sector'].includes(fleet.kind)) {
    const row = (stats.attacks[key(side.faction)] ||= {}),
      k = key(g.planets[to].owner);
    row[k] = (row[k] || 0) + 1;
    (stats.sizes ||= []).push(ai.population(fleet, ai.index(side)));
  }
  return out;
};
const income = {};
const pay = ai.income.bind(ai);
ai.income = p => {
  for (const x of p || []) income[key(x.owner)] = (income[key(x.owner)] || 0) + Math.max(0, x.amount);
  return pay(p);
};
const owners = () => {
  const n = {};
  for (const p of g.planets) if (!p.background && !p.warPlaceholder && p.owner) n[key(p.owner)] = (n[key(p.owner)] || 0) + 1;
  return n;
};
const crowd = sidesOf[split.indexOf(Math.max(...split))];
console.log(`war: players ${split.join('/')}, help ${COOP.on ? 'on' : 'off'}, seed ${seed}`);
const wall = performance.now();
for (let i = 1; i <= (minutes * 60) / STEP; i++) {
  await war.step(STEP);
  if (i % 50 === 0 && !has('--idle')) for (const pack of packs) play(pack);
  if (i % 20 === 0) await new Promise(r => setImmediate(r));
  if (i % ((every * 60) / STEP) === 0) {
    const n = owners(),
      rows = [...ai.sides.values()]
        .filter(s => ai.fleetsOf(s, 'main').length)
        .map(s => {
          const at = ai.index(s),
            pop = k => ai.fleetsOf(s, k).map(f => ai.population(f, at)),
            all = [...at.values()].reduce((t, w) => t + popOf(w.record), 0);
          let unpaid = 0,
            items = 0;
          for (const p of g.planets)
            for (const l of Object.values(p.production || {}))
              for (const q of l) if (q.ai && key(q.owner) === key(s.faction)) (unpaid += Math.max(0, q.cost - (q.paid || 0))), items++;
          return `   ${s.faction.padEnd(19)} worlds ${String(n[key(s.faction)] || 0).padStart(3)}  computer's ships ${String(all).padStart(5)} pop  main ${pop('main').join(' ')}  sector ${pop('sector').join(' ')}  credits ${Math.round((ai.player(s.faction).credits || 0) / 1000)}k (${items} orders of ${Math.round(unpaid / 1000)}k waiting, ${Math.round((s.saving?.aside || 0) / 1000)}k aside)  income ${Math.round((income[key(s.faction)] || 0) / 1000)}k +${Math.round((s.helped || 0) / 1000)}k helped +${Math.round((s.boosted || 0) / 1000)}k raised`;
        });
    console.log(
      ` ${Math.round(g.time / 60)} min, era ${g.warEra || 1}, help ${
        (ai.coop &&
          Object.entries(ai.coop.shares)
            .map(([k, x]) => k.slice(0, 5) + ' ' + x.toFixed(2))
            .join(', ')) ||
        'none'
      }`
    );
    console.log(rows.join('\n'));
    console.log(`   players' fleets ${packs.map(x => x.map(c => c.population()).join(' ')).join(' | ')}`);
  }
}
const at = Object.entries(stats.attacks).filter(([k]) => k !== crowd),
  all = at.flatMap(([, r]) => Object.values(r)).reduce((a, b) => a + b, 0),
  on = at.reduce((n, [, r]) => n + (r[crowd] || 0), 0),
  sizes = (stats.sizes || []).sort((a, b) => a - b);
console.log(
  ` fleets sent at an enemy's world by the others: ${all}, of them at the ${crowd}: ${on} (${Math.round((100 * on) / Math.max(1, all))}%); half of all fleets sent had ${pct(sizes, 0.5)} population or more, a tenth ${pct(sizes, 0.9)}`
);
console.log(` ${((performance.now() - wall) / 1000).toFixed(0)} s`);
process.exit(0);
