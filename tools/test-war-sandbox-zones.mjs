// Galactic War fork (GPL-3.0-or-later): AI battles held as joinable conflict zones in the local war sandbox
// (war/sandboxzones.js, war/conflictzones.js; DESIGN.md §2, §4.2).
// Stand-in galaxy first, on the engine's own GalacticBattles; then, when the game and Remake are installed, a headless
// war with the sandbox commander.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { GalacticBattles } from '../public/js/game/galacticbattles.js';
import { setDiplomacy } from '../public/js/game/galacticrelation.js';
import { AI_BATTLE_HOLD_SECONDS } from '../public/js/game/war/conflictzones.js';
import { installSandboxZones, zoneCountdowns, drawZoneMark, fleetPanesBottom } from '../public/js/game/war/sandboxzones.js';

// the hosted war's battle box keeps clear of an open planet's fleets
{
  const pane = bottom => ({ label: { getBoundingClientRect: () => ({ bottom }) } }),
    overview = { root: { hidden: false }, fleets: [pane(371), pane(372), {}] };
  assert.equal(fleetPanesBottom({ overview }), 378);
  overview.root.hidden = true;
  assert.equal(fleetPanesBottom({ overview }), 0, 'on the map it stays at the top');
  assert.equal(fleetPanesBottom({}), 0);
}

const key = x => String(x || '').toUpperCase();
const standInCommander = (g, faction) => ({
  faction,
  fleets: () => g.fleets.filter(f => f.commander),
  fightsAt(p, f) {
    return key(f) === key(this.faction) && this.fleets().some(x => !x.leg && x.planet === p);
  }
});

{
  const sides = ['EMPIRE', 'REBELALLIANCE'];
  setDiplomacy(Object.fromEntries(sides.flatMap(a => sides.filter(b => b !== a).map(b => [a + '|' + b, 1]))));
  const ship = owner => ({ owner, type: { name: 'Ship' }, stealth: false });
  const fleet = (owner, planet, extra = {}) => ({ owner, planet, units: [ship(owner)], path: [], dest: -1, leg: null, ...extra });
  const planet = (index, owner) => ({ index, name: 'P' + index, owner, station: null, type: { str: () => '' } });
  const boot = warSandbox => {
    const g = { time: 0, planets: [planet(0, 'Empire'), planet(1, 'Empire')], fleets: [], warSandbox };
    const opened = [],
      resolved = [];
    let busy = false;
    const game = {
      galaxy: g,
      paused: false,
      battle: null,
      get busy() {
        return busy;
      },
      setBusy: b => (busy = b),
      isHuman: () => false,
      ai: { plans: {} },
      pendingBattle: { begin: r => (opened.push(r), true) }
    };
    game.commander = standInCommander(g, 'Empire');
    game.battles = new GalacticBattles(game);
    // a stand-in autoresolve: the defender loses its ships
    game.battles.space = (p, attacker, defender) => {
      resolved.push({ p, attacker, defender, time: g.time });
      g.fleets = g.fleets.filter(f => !(f.planet === p && key(f.owner) === key(defender)));
      return {};
    };
    const zones = installSandboxZones(game);
    return { g, game, zones, opened, resolved };
  };

  // an AI battle at P0 (the player's own faction's AI fleet against the Rebels) is held, not resolved
  const { g, game, zones, opened, resolved } = boot({});
  g.fleets.push(fleet('Empire', 0), fleet('RebelAlliance', 0));
  game.battles.arrive(g.fleets[1], 0);
  game.battles.update();
  assert.equal(zones.zones.size, 1, 'the battle is held as a zone');
  assert.equal(resolved.length, 0, 'and not resolved');
  assert.equal(opened.length, 0, 'nor offered to the player, whose fleet is elsewhere');
  const [zone] = zones.zones.values();
  assert.equal(zone.until - zone.since, AI_BATTLE_HOLD_SECONDS, 'for the hold time');
  assert.equal(g.warSandbox.zones.zones.length, 1, 'the snapshot carries it');
  assert.match(zoneCountdowns(game)[0].text, /03:00$/, 'the corner list shows the time left');
  {
    // the map marker: a ring and the time left at the zone's planet, nothing at the other
    const texts = [],
      ctx = new Proxy(
        {},
        { get: (t, k) => (k === 'fillText' ? x => texts.push(x) : k in t ? t[k] : () => {}), set: (t, k, v) => ((t[k] = v), true) }
      );
    drawZoneMark(game, ctx, 0, { x: 10, y: 10 }, 1, 1);
    drawZoneMark(game, ctx, 1, { x: 10, y: 10 }, 1, 1);
    assert.deepEqual(texts, ['03:00']);
    // and who is leaving the battle there (decision 355)
    g.warLeaving = [
      { name: 'Ada', leaving: 0 },
      { name: 'Bo', leaving: 0 },
      { name: 'Cy', leaving: 1 }
    ];
    drawZoneMark(game, ctx, 0, { x: 10, y: 10 }, 1, 1);
    assert.deepEqual(texts.slice(1), ['03:00', 'Retreating: Ada, Bo']);
    delete g.warLeaving;
  }
  for (const t of [10, 90, AI_BATTLE_HOLD_SECONDS - 0.01]) {
    g.time = t;
    game.battles.dirty.add(0);
    game.battles.update();
    assert.equal(resolved.length, 0, `still held at ${t} s`);
    assert.equal(zones.zones.size, 1, 'one zone, the same timer');
    assert.equal([...zones.zones.values()][0].until, AI_BATTLE_HOLD_SECONDS);
  }

  // a save round trip keeps it, timer and all
  const saved = JSON.parse(JSON.stringify(g.warSandbox));
  const again = boot(saved);
  again.g.time = g.time;
  again.g.fleets.push(fleet('Empire', 0), fleet('RebelAlliance', 0));
  assert.deepEqual(
    [...again.zones.zones.values()].map(z => [z.id, z.until]),
    [[zone.id, zone.until]],
    'restored from the snapshot'
  );

  // nobody joins: it autoresolves once the timer runs out
  g.time = AI_BATTLE_HOLD_SECONDS;
  game.battles.update();
  assert.equal(resolved.length, 1, 'autoresolved after the hold');
  assert.equal(resolved[0].time, AI_BATTLE_HOLD_SECONDS);
  assert.equal(zones.zones.size, 0, 'the zone is gone');
  assert.equal(zones.resolved, 1);

  // the commander arrives before the timer runs out and joins: the battle opens with the zone's two sides
  const r = again;
  r.g.time += 30;
  const mine = fleet('Empire', 0, { commander: true });
  r.g.fleets.push(mine);
  r.game.battles.arrive(mine, 0);
  r.game.battles.update();
  assert.equal(r.opened.length, 1, 'the battle opens for the player');
  assert.deepEqual(
    [r.opened[0].p, key(r.opened[0].attacker), key(r.opened[0].defender)],
    [0, key(zone.attacker), key(zone.defender)],
    'the zone sides'
  );
  assert.equal(r.zones.zones.size, 0, 'the zone closes');
  assert.equal(r.zones.joined, 1);
  assert.equal(r.resolved.length, 0, 'nothing was autoresolved');
  r.game.battles.update();
  assert.equal(r.opened.length, 1, 'the arrival does not open it a second time');

  // a prompt already up: the zone waits with the commander in it, past its timer, then opens
  {
    const { g, game, zones, opened, resolved } = boot({});
    g.fleets.push(fleet('Empire', 1), fleet('RebelAlliance', 1));
    game.battles.update();
    assert.equal(zones.zones.size, 1);
    game.setBusy(true);
    const mine = fleet('Empire', 1, { commander: true });
    g.fleets.push(mine);
    game.battles.arrive(mine, 1);
    g.time = AI_BATTLE_HOLD_SECONDS + 5;
    game.battles.update();
    assert.equal(resolved.length, 0, 'not autoresolved under the commander');
    assert.deepEqual([...zones.zones.values()][0].players, ['commander']);
    game.setBusy(false);
    game.battles.update();
    assert.equal(opened.length, 1, 'opened once the prompt is free');
    assert.equal(zones.zones.size, 0);
  }
  // the prompt autoresolves the joined battle at once (an overrun, or auto-resolve chosen): it is resolved, not re-held
  {
    const { g, game, zones, opened, resolved } = boot({});
    game.pendingBattle.begin = r => (opened.push(r), game.battles.resolveFor(r), true);
    g.fleets.push(fleet('Empire', 0), fleet('RebelAlliance', 0));
    game.battles.update();
    assert.equal(zones.zones.size, 1);
    const mine = fleet('Empire', 0, { commander: true });
    g.fleets.push(mine);
    game.battles.arrive(mine, 0);
    game.battles.update();
    assert.equal(opened.length, 1);
    assert.equal(resolved.length, 1, 'resolved through the prompt');
    assert.equal(zones.zones.size, 0, 'and not held again');
    // a plain commander battle (no zone first) goes the same way, from inside update()
    const rebels = fleet('RebelAlliance', 1),
      own = fleet('Empire', 1, { commander: true });
    g.fleets.push(rebels, own);
    game.battles.arrive(rebels, 1);
    game.battles.update();
    assert.equal(opened.length, 2, 'the commander battle opens');
    assert.equal(resolved.length, 2, 'and its autoresolve runs');
    assert.equal(zones.zones.size, 0, 'no zone for it');
  }
  console.log('stand-in zones: ok');
}

const { bootWar, gamePath } = await import('../war/headless.mjs');
const mod = process.env.SWR_REMAKE || 'C:/Program Files (x86)/Steam/steamapps/workshop/content/32470/3372762649';
let installed = existsSync(mod);
try {
  gamePath();
} catch {
  installed = false;
}
if (!installed) {
  console.log('skipped the Remake part: no game install or no Remake at', mod);
} else {
  const { db } = await import('../public/js/gamedata.js');
  const { snapshotGalaxy, applyGalaxy, placeStartingForce, stampIds } = await import('../public/js/game/galaxy.js');
  const { Commander } = await import('../public/js/game/war/commander.js');
  const { enemy } = await import('../public/js/game/galacticrelation.js');
  // holdSeconds 0: no server zones; the sandbox installs its own
  const war = await bootWar({ mod, holdSeconds: 0 });
  const { game, galaxy: g } = war;
  g.warSandbox ||= {};
  game.me = 'Empire';
  const C = (game.commander = new Commander(game));
  C.state.faction = g.players.find(p => /^empire$/i.test(p.faction)).faction;
  const empire = C.faction,
    rebels = g.players.find(p => /^rebelalliance$/i.test(p.faction)).faction;
  assert.ok(enemy(empire, rebels));
  assert.ok(C.place(C.flagshipOptions()[0]), 'the commander joins');
  const HOLD = 20; // a short hold keeps the test quick; the stand-in checks the real one
  const zones = installSandboxZones(game, { holdSeconds: HOLD });
  assert.equal(game.warZones, zones, 'the Global AI and captures read them');
  const opened = [];
  game.pendingBattle.begin = r => (opened.push(r), true);

  // two quiet Empire planets away from the commander: an AI battle is set up at each
  const busyAt = new Set(g.fleets.filter(f => key(f.owner) !== key(empire) || C.isFleet(f)).map(f => f.planet));
  const quiet = g.planets.filter(
    p => key(p.owner) === key(empire) && !p.background && !p.warPlaceholder && !p.destroyed && !busyAt.has(p.index)
  );
  assert.ok(quiet.length >= 2, 'two quiet planets');
  const [a, b] = quiet;
  const warship = {
    [key(empire)]: db.type('Star_Destroyer') || db.type('Victory_Destroyer'),
    [key(rebels)]: db.type('MC80_Star_Cruiser_RA') || db.type('MC75_Cruiser_RA')
  };
  assert.ok(warship[key(empire)] && warship[key(rebels)], 'stand-in warships');
  const stage = p => {
    for (const f of [empire, rebels]) for (let i = 0; i < 3; i++) placeStartingForce(p, f, warship[key(f)], g.fleets);
    stampIds(g);
    for (const f of g.fleets) if (f.planet === p.index) game.battles.arrive(f, p.index);
  };
  stage(a);
  stage(b);
  await war.step();
  const at = p => [...zones.zones.values()].find(z => z.p === p.index);
  assert.ok(at(a) && at(b), 'both AI battles are held as zones');
  assert.ok(!game.battles.history.some(h => h.planet === a.index || h.planet === b.index), 'neither resolved at once');
  const t0 = g.time,
    zoneA = at(a);

  // the save keeps them: the galaxy snapshot through JSON, applied back, the zones reinstalled from it
  {
    const save = JSON.parse(JSON.stringify(snapshotGalaxy(g)));
    assert.equal(save.warSandbox.zones.zones.length, zones.zones.size, 'the snapshot holds the zones');
    applyGalaxy(g, save);
    zones.zones.clear();
    zones.restore(g.warSandbox.zones);
    assert.deepEqual(zones.at(a.index)?.until, zoneA.until, 'a zone comes back with its timer');
    assert.ok(zones.at(b.index), 'and the other one');
  }

  // the commander's fleet reaches B before its timer runs out: the battle opens for real, with both sides' forces
  const mine = C.fleet();
  mine.planet = b.index;
  mine.pos = null;
  game.battles.arrive(mine, b.index);
  await war.step();
  const req = opened.find(r => r.p === b.index);
  assert.ok(req, 'the commander joins the zone at B');
  assert.deepEqual([key(req.attacker), key(req.defender)].sort(), [key(empire), key(rebels)].sort());
  assert.ok(
    game.battles.roster(b.index, req.attacker, true).length && game.battles.roster(b.index, req.defender, true).length,
    'both sides have forces'
  );
  assert.ok(!at(b), 'the zone at B closes');
  assert.equal(zones.joined, 1);

  // nobody joins A: held until its timer, then autoresolved
  let held = true;
  while (g.time < zoneA.until - 0.1) {
    await war.step();
    if (!at(a)) {
      held = false;
      break;
    }
  }
  assert.ok(held, `A is held for its whole timer (${(g.time - t0).toFixed(1)} s of ${HOLD})`);
  assert.ok(!game.battles.history.some(h => h.planet === a.index && h.time < zoneA.until), 'and not resolved meanwhile');
  for (let i = 0; i < 30 && at(a); i++) await war.step();
  assert.ok(!at(a), 'A closes after the hold');
  assert.ok(
    game.battles.history.some(h => h.planet === a.index && h.mode === 'space'),
    'A is autoresolved'
  );
  console.log(`Remake zones: ok (${zones.resolved} resolved, ${zones.joined} joined, ${zones.dissolved} dissolved)`);
}
