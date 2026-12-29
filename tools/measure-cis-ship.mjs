// Galactic War fork (GPL-3.0-or-later): a ship of ours for the CIS against one of the mod's, measured in battles without a picture
// (war/cisfleet.js, decision 466). Needs the game and Remake.
//
//   SWR_TEST_MOD=<Remake> node tools/measure-cis-ship.mjs [arcs,duels,fleets,craft,mixed] [seeds] [distance] [ours] [theirs]
//
// `arcs`: damage a second to the hull, then to shields,
//  to a Star Destroyer that lies still that far away (1,500), by where it lies; no squadrons, no shields.
// `duels`: one against one with their squadrons, bow to bow, then with theirs starting on her beam and astern; who is left with how much.
// `craft`: how many of four squadrons of TIE Interceptors that attack each of them are left, every ten seconds for a minute; its own squadrons stay out of it.
// `mixed`: two Intransigents with ours against two with theirs; then each of those threes against two Imperial IIs, and against three, that
//  bring four squadrons of interceptors and two of bombers beside their own.
// `fleets`: three against three. Theirs use Full Salvo whenever they can, as the computer does
// (NO_SALVO=1: they don't; NO_CRAFT=1: no squadrons; TRACE=1: how each battle goes; POWER=1.5: ours fire that much faster).
import { gamePath, loadEngine } from '../war/headless.mjs';

const [what = 'arcs', seeds = '3', far = '1500', ours = 'War_Intransigent_CIS', theirs = 'Star_Destroyer_II'] = process.argv.slice(2);
const { archive, db } = await loadEngine(gamePath(), process.env.SWR_TEST_MOD);
const Sim = await import('../public/js/game/sim.js'),
  THREE = await import('../public/vendor/three/build/three.module.js'),
  { preloadModels } = await import('../public/js/model.js'),
  { applyWarHulls } = await import('../public/js/game/war/typeoverlay.js'),
  { useAbility } = await import('../public/js/game/abilities.js'),
  { loadMap } = await import('../public/js/ted.js'),
  { seedSim } = await import('../public/js/game/simrandom.js'),
  { WarHardpoints } = await import('../public/js/game/war/hardpoints.js');
applyWarHulls(db);
const MAIN = db.type('War_Intransigent_CIS'),
  FOE = db.type('Star_Destroyer_II');
const A = db.type(ours),
  B = db.type(theirs),
  names = new Set(),
  CRAFT = 'TIE_Interceptor_Squadron',
  BOMBERS = 'TIE_Bomber_Squadron',
  power = +process.env.POWER || 1,
  seen = new Set();
if (power !== 1)
  for (const h of A.list('HardPoints').map(n => db.hardpoint(n)))
    for (const k of ['fire_min_recharge_seconds', 'fire_max_recharge_seconds', 'fire_pulse_delay_seconds'])
      if (h.has(k)) h.props.set(k, [String(h.num(k, 0) / power)]);
for (const t of [A, B, db.type(CRAFT), ...(what.includes('mixed') ? [MAIN, FOE, db.type(BOMBERS)] : [])]) Sim.modelsForType(t, null, names, seen);
await preloadModels([...names].filter(Boolean));
const map = await loadMap(
  [...archive.index.keys()]
    .filter(n => /MAPS.*_SPACE_.*\.TED$/i.test(n))
    .sort()[0]
    .split('\\')
    .pop()
);
const quiet = new Proxy(function () {}, { get: (o, k) => (k === Symbol.toPrimitive ? () => 0 : quiet), apply: () => undefined });
function arena(seed) {
  Sim.resetEntityIds();
  seedSim(seed);
  const w = new Sim.World({ scene: new THREE.Scene(), fx: quiet, audio: quiet, map });
  Object.assign(w, {
    modelOpts: { headless: true },
    artReady: () => true,
    onEvent() {},
    fog: false,
    skirmish: true,
    warHardpoints: new WarHardpoints()
  });
  w.fields = [];
  const ps = ['CIS', 'Empire'].map((f, i) => w.addPlayer(new Sim.Player(i, w.addTeam(new Sim.Team(i, f)), { credits: 0 })));
  return { w, put: (t, p, x, y, h = 0) => Object.assign(w.spawn(t, ps[p], x, y, h), { hyper: null }) };
}
const DEG = Math.PI / 180,
  seedList = Array.from({ length: +seeds }, (_, i) => 3 + i),
  mean = l => l.reduce((a, b) => a + b, 0) / l.length;

function punch(type, deg, seed, shielded = false) {
  const { w, put } = arena(seed),
    u = put(type, 0, 0, 0),
    foe = put(B, 1, +far * Math.cos(deg * DEG), +far * Math.sin(deg * DEG), (deg + 90) * DEG);
  foe.holdFire = true;
  foe.maxHealth = foe.health = 1e9;
  foe.shield = foe.maxShield = shielded ? 1e9 : 0;
  for (const h of foe.hardpoints) h.health = h.maxHealth = 1e9;
  const lost = () =>
    (shielded ? 1e9 - foe.shield : 0) + 1e9 - foe.health + foe.hardpoints.reduce((n, h) => n + (h.maxHealth - h.health), 0);
  // (its engines are off, not its guns: it can't turn to what it fires at)
  u.maxSpeed = u.turnRate = foe.maxSpeed = foe.turnRate = 0;
  let from = 0;
  for (let i = 0; i < 100 * 30; i++) {
    for (const s of w.units) if (s.isFighter) s.dead = true;
    u.heading = 0;
    if (i === 10 * 30) from = lost();
    w.update(1 / 30);
  }
  return (lost() - from) / 90;
}

const left = list => list.reduce((n, u) => n + (u.dead ? 0 : u.health / u.maxHealth), 0);
/** A battle to the end: what is left of each side in ships, and how long it took. */
function fight(mine, others, seed, craft = []) {
  const { w, put } = arena(seed),
    a = mine.map(([x, y, h, t = A]) => put(t, 0, x, y, h)),
    b = others.map(([x, y, h, t = B]) => put(t, 1, x, y, h));
  // (squadrons that aren't aboard: they go for the last ship of the row, the one that is measured)
  for (const [t, x, y] of craft) {
    const q = put(db.type(t), 1, x, y, Math.PI);
    (q.squad || q).setOrder({ kind: 'attack', target: a[a.length - 1] });
  }
  let t = 0;
  for (; t < 900 && left(a) && left(b); t++) {
    for (const [side, foes] of [
      [a, b],
      [b, a]
    ])
      for (const u of side) {
        if (u.dead) continue;
        if (!u.order || u.order.kind !== 'attack' || u.order.target?.dead) {
          const foe = foes.filter(f => !f.dead).sort((p, q) => Math.hypot(p.x - u.x, p.y - u.y) - Math.hypot(q.x - u.x, q.y - u.y))[0];
          if (foe) u.setOrder({ kind: 'attack', target: foe });
        }
        if (!process.env.NO_SALVO && u.abilities?.some(x => x.def.kind === 'FULL_SALVO')) useAbility(w, u, 'FULL_SALVO', true);
      }
    for (let i = 0; i < 30; i++) {
      if (process.env.NO_CRAFT) for (const s of w.units) if (s.isFighter) s.dead = true;
      w.update(1 / 30);
    }
    if (process.env.TRACE && t % 20 === 0)
      console.log(
        t,
        [a[0], b[0]]
          .map((u, i) => {
            const f = i ? a[0] : b[0],
              off = Math.atan2(f.y - u.y, f.x - u.x) - u.heading;
            return `shield ${Math.round(u.shield)} hull ${Math.round(u.health)} parts ${Math.round(u.hardpoints.reduce((n, h) => n + Math.max(0, h.health), 0))}, heavy guns out ${u.hardpoints.filter(h => h.isWeapon && h.health <= 0 && !/FLAK/.test(h.def.name)).length} enemy at ${Math.round((Math.atan2(Math.sin(off), Math.cos(off)) * 180) / Math.PI)}°`;
          })
          .join(' | '),
        Math.round(Math.hypot(a[0].x - b[0].x, a[0].y - b[0].y))
      );
  }
  return [left(a), left(b), t];
}
const report = (title, runs) =>
  console.log(
    `${title}: she wins ${runs.filter(r => r[0] > r[1]).length} of ${runs.length}; left on average ${mean(runs.map(r => r[0])).toFixed(2)} of hers, ` +
      `${mean(runs.map(r => r[1])).toFixed(2)} of theirs, after ${Math.round(mean(runs.map(r => r[2])))} s (${runs.map(r => (r[0] - r[1]).toFixed(2)).join(', ')})`
  );

const began = Date.now();
if (what.includes('arcs'))
  for (const shielded of [false, true])
    for (const t of [A, B])
      console.log(
        t.name.padEnd(22),
        shielded ? 'to shields' : 'to the hull',
        [0, 45, 90, 135, 180].map(d => `${d}°: ${Math.round(mean(seedList.map(s => punch(t, d, s, shielded))))}`).join('  ')
      );
if (what.includes('duels'))
  for (const [title, at, h] of [
    ['bow to bow', [2300, 0], 180],
    ['theirs on her beam', [0, 1900], -90],
    ['theirs astern', [-1900, 0], 0]
  ])
    report(
      title,
      seedList.map(s => fight([[0, 0, 0]], [[...at, h * DEG]], s))
    );
if (what.includes('fleets')) {
  const row = (x, h) => [-900, 0, 900].map(y => [x, y, h * DEG]);
  report(
    'three against three',
    seedList.map(s => fight(row(-1300, 0), row(1300, 180), s))
  );
}
if (what.includes('mixed')) {
  const row = (x, h, types) => types.map((t, i) => [x, (i - (types.length - 1) / 2) * 900, h * DEG, t]),
    craft = [CRAFT, CRAFT, CRAFT, CRAFT, BOMBERS, BOMBERS].map((t, i) => [t, 1500, i * 300 - 750]);
  report(
    'two Intransigents and ours against two and theirs',
    seedList.map(s => fight(row(-1300, 0, [MAIN, MAIN, A]), row(1300, 180, [MAIN, MAIN, B]), s))
  );
  for (const n of [2, 3])
    for (const t of [A, B])
      report(
        `two Intransigents and ${t.name} against ${n} Imperial IIs with fighters`,
        seedList.map(s => fight(row(-1300, 0, [MAIN, MAIN, t]), row(1300, 180, Array(n).fill(FOE)), s, craft))
      );
}
if (what.includes('craft'))
  for (const t of [A, B]) {
    const runs = seedList.map(seed => {
      const { w, put } = arena(seed),
        u = put(t, 0, 0, 0),
        own = new Set(w.units),
        squads = [0, 1, 2, 3].map(i => put(db.type(CRAFT), 1, 1500, i * 300 - 450, Math.PI));
      const craft = () => w.units.filter(x => x.isFighter && !x.dead && x.player === squads[0].player);
      const all = craft().length,
        by = [];
      for (const q of squads) (q.squad || q).setOrder({ kind: 'attack', target: u });
      for (let i = 0; i < 60 * 30; i++) {
        for (const x of w.units) if (x.isFighter && x.player === u.player && !own.has(x)) x.dead = true;
        w.update(1 / 30);
        if (i % 300 === 299) by.push(craft().length);
      }
      return `${by.join(' ')} of ${all}`;
    });
    console.log(t.name.padEnd(22), runs.join(', '));
  }
console.log(`(${Math.round((Date.now() - began) / 1000)} s)`);
process.exit(0);
