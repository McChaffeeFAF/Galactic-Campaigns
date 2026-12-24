// Galactic War fork (GPL-3.0-or-later): the Dark Reaper's drain and shockwave (war/reaper.js, decision 256). No game data needed.
//
//   node tools/test-war-reaper.mjs
import assert from 'node:assert/strict';
import { ObjType } from '../public/js/gamedata.js';
import { refreshMods } from '../public/js/game/abilities.js';
import { reaperTick, reapLeft, reapRosters, reapSetup, reapStep, waveHurt } from '../public/js/game/war/reaper.js';
import { DARK_REAPER as R, REAPER } from '../public/js/game/war/heroshipdata.js';
import { WAR_SOUNDS, addWarSounds, heardFeeding, warLoops } from '../public/js/game/war/warsounds.js';
import { isMega, isSuperweapon } from '../public/js/game/war/ai/megaships.js';

const type = (name, pop, cats = 'Capital') => {
  const t = new ObjType('SpaceUnit', name);
  t.props.set('population_value', [String(pop)]);
  t.props.set('categorymask', [cats]);
  return t;
};
const REAP = type(REAPER.type, 60),
  CRUISER = type('Cruiser', 40);
const close = (a, b, m) => assert.ok(Math.abs(a - b) < 0.012, `${m || ''}: ${a}, not ${b}`);

// ---- the galaxy map ------------------------------------------------------------------------------
{
  const ship = (nid, t = CRUISER) => ({ nid, type: t }),
    fleet = (owner, planet, ...units) => ({ owner, planet, units, leg: null });
  // worlds 0 - 1 - 2 in a row; the Sith's Reaper is at 0
  const reaper = fleet('Sith', 0, ship(1, REAP), ship(2)),
    foe = fleet('Empire', 1, ship(3), ship(9)),
    far = fleet('Empire', 2, ship(4)),
    here = fleet('Rebel', 0, ship(5)),
    g = {
      planets: [{ name: 'A' }, { name: 'B' }, { name: 'C' }],
      links: [[{ to: 1 }], [{ to: 0 }, { to: 2 }], [{ to: 1 }]],
      fleets: [reaper, foe, far, here],
      warSandbox: { commander: { nids: [3, 9], flagshipNid: 9 } }
    },
    said = [],
    ai = { g, time: 0, game: { warReaper: (...a) => said.push(a) } },
    enemy = (a, b) => a !== b,
    run = seconds => {
      for (let i = 0; i < seconds; i++) {
        ai.time++;
        reapStep(ai, enemy);
      }
    };
  run(61);
  close(1 - reapLeft(ai, foe.units[0]), 0.04, 'one jump away, a minute');
  close(1 - reapLeft(ai, here.units[0]), 0.04, 'at its own world');
  assert.equal(reapLeft(ai, far.units[0]), 1, 'two jumps away');
  assert.equal(reapLeft(ai, reaper.units[1]), 1, 'its own side');
  assert.equal(reapLeft(ai, foe.units[1]), 1, 'a player’s flagship');
  assert.deepEqual(
    said.map(s => s[0]),
    ['drain'],
    'the player is told once'
  );
  assert.deepEqual(Object.keys(ai.reap.worlds), ['0', '1']);
  run(600);
  close(1 - reapLeft(ai, foe.units[0]), R.most, 'no more than 20%');
  foe.planet = 2;
  run(120);
  close(1 - reapLeft(ai, foe.units[0]), R.most - 0.08, 'it comes back as fast');
  reaper.leg = {};
  run(5);
  assert.deepEqual(ai.reap.worlds, {}, 'nothing while it travels');

  // autoresolve: what the map took, what it takes in the battle, never past the limit; heroes and the flagship lose nothing
  const c = u => ({ original: u.type, type: u.type, record: u }),
    rosters = [
      [c(reaper.units[0]), c(reaper.units[1])],
      [c(foe.units[0]), c(foe.units[1])]
    ];
  ai.reap.left = { 3: 0.2 };
  reapRosters(ai, rosters);
  close(rosters[0][0].warDrain, 1 + R.autoGain);
  assert.equal(rosters[0][1].warDrain, undefined);
  close(rosters[1][0].warDrain, 1 - Math.min(R.both, 0.2 + R.auto));
  assert.equal(rosters[1][1].warDrain, undefined);

  const setup = {
    mode: 'space',
    campaign: {
      sides: ['Empire', 'Sith'],
      attacker: {
        units: [
          { nid: 3, type: 'Cruiser' },
          { nid: 4, type: 'Cruiser' }
        ]
      },
      defender: { units: [{ nid: 2, type: 'Cruiser' }] }
    }
  };
  reapSetup({ ai }, setup);
  assert.deepEqual(setup.campaign.warReaped, { 'EMPIRE|CRUISER': 0.1 });
}

// ---- in battle ------------------------------------------------------------------------------------
let id = 4;
const unit = (t, x, team, more = {}) => ({
  id: (id += 4),
  type: t,
  player: { id: team, team, factionName: team ? 'Empire' : 'Sith' },
  x,
  y: 0,
  z: 0,
  hitRadius: 0,
  isMobile: true,
  health: 100000,
  maxHealth: 100000,
  shield: 100000,
  maxShield: 100000,
  mods: {},
  statuses: [],
  abilities: [],
  hardpoints: [],
  ...more
});
function stage(...units) {
  const w = {
    time: 0,
    units,
    hits: [],
    seen: { reap: 0, wave: 0 },
    sounds: [],
    audio: { play: (name, x, y) => w.sounds.push([name, w.time, x, y]) },
    fx: { reap: () => w.seen.reap++, reapWave: () => w.seen.wave++ },
    damage(t, n) {
      w.hits.push([t, n, w.time]);
      t.shield = Math.max(0, t.shield - n);
    },
    step(seconds) {
      for (let i = 0; i < Math.round(seconds * 30); i++) {
        w.time += 1 / 30;
        for (const u of units) {
          const n = u.statuses.length;
          u.statuses = u.statuses.filter(s => s.until > w.time);
          if (n !== u.statuses.length) refreshMods(u);
        }
        reaperTick(w);
      }
    }
  };
  for (const u of units) refreshMods(u);
  return w;
}
{
  const harvester = { kind: R.part, alive: true },
    u = unit(REAP, 0, 0, { hardpoints: [harvester] }),
    foe = unit(CRUISER, 2000, 1),
    near = unit(CRUISER, 400, 1),
    away = unit(CRUISER, R.reach + 200, 1),
    own = unit(CRUISER, 300, 0),
    mega = unit(type('Executor_Star_Dreadnought', 200, 'Dreadnought'), 2500, 1),
    hero = unit(CRUISER, 500, 1, { warHero: true }),
    pilot = unit(CRUISER, 500, 1, { pilot: {} }),
    w = stage(u, foe, near, away, own, mega, hero, pilot);
  assert.ok(isMega(mega.type) && isSuperweapon(REAP) && !isMega(REAP));
  w.step(30);
  close(foe.mods.speed, 1 - R.battle / 2, 'half of it in half the time');
  w.step(40);
  for (const t of [foe, mega]) for (const k of ['speed', 'damageDealt', 'shieldRegen']) close(t.mods[k], 1 - R.battle, k);
  assert.ok(foe.shield <= 70001, 'shields too');
  for (const t of [away, own, hero, pilot]) assert.ok(t.mods.speed === 1 && t.shield === 100000, 'untouched');
  close(u.mods.damageDealt, 1 + Math.min(R.gain, (0.3 * 280) / R.feast), 'it grows stronger');
  const hurt = new Set(w.hits.map(h => h[0]));
  assert.deepEqual([...hurt], [near], 'the shockwave reaches only enemies close to it');
  assert.ok(Math.abs(w.hits.length - 70 / R.beat) <= 1, `once each wave: ${w.hits.length}`);
  close(w.hits[0][1] / 1e5, waveHurt(near, 400) / 1e5);
  assert.ok(w.seen.reap && w.seen.wave === w.hits.length);

  // its harvester destroyed: both stop, and the ships recover
  harvester.alive = false;
  const before = w.hits.length;
  w.step(20);
  assert.equal(w.hits.length, before);
  close(foe.mods.speed, 1 - R.battle * (2 / 3), 'coming back');
  assert.equal(u.mods.damageDealt, 1);
  w.step(45);
  assert.equal(foe.mods.speed, 1);
}
// with what the map took: one limit for both, and what the map took is there without a Reaper
{
  const u = unit(REAP, 0, 0),
    foe = unit(CRUISER, 2000, 1),
    away = unit(CRUISER, 9000, 1),
    w = stage(u, foe, away);
  w.warReaped = { 'EMPIRE|CRUISER': 0.2 };
  w.step(1);
  close(away.mods.damageDealt, 0.8);
  w.step(70);
  close(foe.mods.damageDealt, 1 - R.both, 'never past 40%');
  close(away.mods.damageDealt, 0.8);
}
assert.ok(
  waveHurt({ isFighter: true, isMobile: true, maxHealth: 100 }, 0) >= 10 && waveHurt({ isMobile: true, maxHealth: 1e9 }, 0) === R.waveMost
);
assert.equal(waveHurt({ isMobile: true, maxHealth: 100 }, R.wave), 0);
// what is heard: one ship caught at a time, each wave, the harvester's end once; nothing through the fog
{
  const harvester = { kind: R.part, alive: true },
    u = unit(REAP, 0, 0, { hardpoints: [harvester] }),
    foes = [500, 900, 1300].map(x => unit(CRUISER, x, 1)),
    w = stage(u, ...foes),
    count = n => w.sounds.filter(s => s[0] === n).length;
  w.step(30);
  assert.equal(count('War_Reaper_Drain'), 1, 'one sound for three ships caught together');
  assert.equal(count('War_Reaper_Wave'), w.seen.wave);
  assert.equal(count('War_Reaper_Silenced'), 0);
  harvester.alive = false;
  w.step(20);
  assert.equal(count('War_Reaper_Silenced'), 1);
  for (const [name] of w.sounds) assert.ok(WAR_SOUNDS[name], name);
  const dark = stage(unit(REAP, 0, 0), unit(CRUISER, 500, 1));
  dark.viewerSees = () => false;
  dark.step(30);
  assert.deepEqual(dark.sounds, [], 'nothing through the fog');

  const db = { sfx: new Map() },
    out = [];
  addWarSounds(db, ObjType);
  for (const e of db.sfx.values()) assert.ok(e.list('Samples').length === 1 && e.num('Max_Volume', 0) > 0, e.name);
  warLoops(u, out);
  assert.equal(out.length, 0, 'no harvest, no loop');
  heardFeeding(u);
  warLoops(u, out);
  assert.ok(out.length === 1 && db.sfx.has(out[0].event.toUpperCase()));
}
console.log('ok: the Dark Reaper drains fleets on the map and ships in battle within its limits, and its shockwave spares heroes');
