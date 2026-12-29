// Galactic War fork (GPL-3.0-or-later): a commander's scout goes into a battle first (public/js/game/war/scout.js, DESIGN.md §6 decision
// 394): only she jumps in, the rest waits outside for its commander's word or two minutes, and nobody else's ships wait with it. Losing
// her loses neither the battle nor the fleet. In hosted battles, without ports, and in the set-up of a war played alone.
//
//   SWR_TEST_MOD=<Remake> node tools/test-war-scout.mjs
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { bootWar, gamePath } from '../war/headless.mjs';

const mod = process.env.SWR_TEST_MOD || 'C:/Program Files (x86)/Steam/steamapps/workshop/content/32470/3372762649';
try {
  gamePath();
} catch {
  console.log('SKIP: no game install');
  process.exit(0);
}
if (!existsSync(mod)) {
  console.log('SKIP: Remake is not installed');
  process.exit(0);
}
const { hostBattle, stageWarBattle } = await import('../war/battlehost.mjs');
const { WireSession } = await import('../war/battlewire.mjs');
const war = await bootWar({ mod, seed: 5 });
const { game, galaxy: g, zones, engine } = war;
const { Commander, newCommanderState } = await import('../public/js/game/war/commander.js');
const { commanderPart } = await import('../public/js/game/war/battleseats.js');
const { execute } = await import('../public/js/game/commands.js');
const { sideHeld, fleetHeld, scoutSplit, holdFleet, shipCalled, WAIT } = await import('../public/js/game/war/scout.js');
const { snapshot, restore, restoreSpaceCampaign } = await import('../public/js/game/savegame.js');
const { packOverviewFleet } = await import('../public/js/game/planetoverview.js');
const { dropOverviewUnits } = await import('../public/js/game/fleetmanagement.js');
const T = n => engine.db.type(n);
const SHIP = 'Victory_Destroyer',
  OTHER = 'Carrack_Cruiser',
  other = [OTHER, 'Lancer_Frigate', 'Strike_Cruiser', 'Dreadnaught_Cruiser', 'Procursator'].find(
    n => T(n) && !T(n).list('Squadron_Units').length
  ),
  wing = ['TIE_Fighter_Squadron', 'TIE_Interceptor_Squadron', 'TIE_Bomber_Squadron'].find(T);
assert(T(SHIP) && other && wing);

// ---- the split ------------------------------------------------------------------------------------------------------------------
{
  const all = [{ n: 1, control: 'a', scout: true }, { n: 2, control: 'a' }, { n: 3, control: 'b' }, { n: 4 }],
    seen = [];
  const r = scoutSplit(all, units => (seen.push(units.map(u => u.n)), { field: units, waiting: [] }));
  assert.deepEqual(seen, [[1, 3, 4]], 'the others have the room to themselves');
  assert.deepEqual([r.field.map(u => u.n), r.waiting.map(u => u.n)], [[1, 3, 4], [2]]);
}

// ---- an RTS battle: nothing waits for a word, but a lost scout is not yet a lost battle ----------------------------------------------
{
  const p = { human: true, reinforcements: [T(SHIP)] },
    w = { time: 5, units: [{ player: p }], squads: [] },
    team = { players: [p] };
  holdFleet(w, p, true);
  w.time = 900;
  assert.deepEqual([sideHeld(w, team), fleetHeld(w, p)], [true, false], 'her ships can be called at any time');
  w.units = [];
  assert(sideHeld(w, team));
  w.time += WAIT - 1;
  assert(sideHeld(w, team));
  w.time += 2;
  assert(!sideHeld(w, team), 'but nobody holds a battle up for ever');
  holdFleet(w, p, true);
  shipCalled(p);
  assert(!sideHeld(w, team), 'with the fleet called it is a battle like any other');
}

// ---- a hosted battle ------------------------------------------------------------------------------------------------------------
game.seats = new Map();
g.warSeats = {};
const free = () =>
  g.planets.find(
    p =>
      !p.background &&
      !p.warPlaceholder &&
      !p.destroyed &&
      p.type.str('Space_Tactical_Map').trim() &&
      !zones.at(p.index) &&
      !g.fleets.some(f => f.planet === p.index)
  ).index;
let p = free();
const add = (owner, types) => {
  g.fleets.push({ owner, planet: p, units: types.map(n => ({ type: T(n), owner })), path: [], dest: -1, leg: null, pos: null, slot: 0 });
  engine.stampIds(g);
  return g.fleets.at(-1);
};
const commander = (id, extra) => {
  const c = new Commander(game, { ...newCommanderState('Empire'), id });
  c.setName(id);
  assert(c.place(c.flagshipOptions().find(t => t.name === SHIP)), id + ' has a flagship');
  g.warSeats[id] = c.state;
  game.seats.set(id, c);
  const f = c.fleet();
  Object.assign(f, { planet: p, leg: null, path: [], dest: -1 });
  f.units.push(...extra.map(n => ({ type: T(n), owner: 'Empire' })));
  engine.stampIds(g);
  c.state.nids = f.units.map(u => u.nid);
  return c;
};
const field = () => {
  Object.assign(g.planets[p], { owner: 'Empire', station: null, stationOwner: null, spaceLevel: 0, orbitalStructures: [] });
};
field();
const ada = commander('ada', [SHIP, other, other, wing]),
  ben = commander('ben', [other, wing]),
  eve = commander('eve', [other]);
const scoutOf = (c, type, skip = 0) => c.fleet().units.filter(u => u.type.name === type && !c.isFlagship(u))[skip];
{
  const ship = scoutOf(ada, SHIP);
  assert(!ada.setScout(ben.fleet().units[0]) && !ada.scoutRecord(), 'nobody else’s ship');
  // in the fleet panel: into the first place, and out of it
  game.commander = ada;
  const source = { kind: 'fleet', planet: p, fleet: ada.fleet(), records: [ship] },
    at = (pf, slot = 0) => ({ kind: 'fleet', planet: p, slot, fleet: ada.fleet(), pf, cell: 3 });
  assert.equal(dropOverviewUnits(game, source, at(true, 1)), false, 'only in their own fleet');
  assert(dropOverviewUnits(game, source, at(true)) && ada.isScout(ship));
  const cells = Array.from({ length: 12 }, (_, i) => ({ name: 'Q1_00' + String(i).padStart(2, '0') })),
    drawn = packOverviewFleet(ada.fleet().units, cells, new Map(), '', '0000', false, ada.scoutRecord());
  assert.equal(drawn.slots[0].unit, ship, 'she is drawn there');
  assert(!ada.fleet().units.some(u => u.pathfinder), 'the engine’s own mark stays out of it');
  assert(dropOverviewUnits(game, source, at(false)) && !ada.scoutRecord());
  assert.equal(dropOverviewUnits(game, source, at(false)), false, 'and nothing else moves');
  game.commander = null;
  assert(ada.setScout(ship) && eve.setScout(eve.fleet().units[1]));
}
add('Empire', ['Star_Destroyer', 'Star_Destroyer']);
add('RebelAlliance', ['Nebulon_B_Frigate']);
zones.hold(p, 'RebelAlliance', 'Empire');
zones.at(p).players = ['ada', 'ben'];

const battle = async setup => {
  const B = { sent: [], left: [], result: null };
  B.session = new WireSession((peer, m) => B.sent.push({ peer, m }));
  B.h = await hostBattle(setup, {
    realtime: false,
    log() {},
    session: B.session,
    onLeft: o => B.left.push(o),
    onResult: r => (B.result = r)
  });
  B.w = B.h.world;
  // (nobody dies here but by our hand; what a ship's hangar launches doesn't count)
  B.w.warBattleAI.step = () => {};
  B.w.damage = () => {};
  B.of = id => B.w.units.filter(e => !e.dead && !e.squad && !e.isFighter && e.isMobile && e.player === B.h.seating.player(id));
  B.wing = id => B.w.squads.some(e => !e.dead && !e.carrier && e.type.name === wing && e.player === B.h.seating.player(id)); // (in flights)
  B.told = peer => B.sent.filter(x => x.peer === peer && x.m?.k === 'war-scout').map(x => x.m.state);
  B.run = s => B.h.step(Math.round(s * 30));
  B.enter = (peer, id) => {
    B.session.join(peer, id);
    assert(B.h.seating.seat(peer, id, { name: id, faction: 'Empire' }));
  };
  return B;
};
const names = l => l.map(e => e.type.name).sort();
{
  const { setup } = war.running.start(p),
    B = await battle(setup),
    { w, h } = B,
    S = h.seating,
    a = S.player('ada'),
    b = S.player('ben');
  B.enter(1, 'ada');
  B.enter(2, 'ben');
  B.run(8);
  assert.deepEqual(names(B.of('ada')), [SHIP], 'only the scout is in');
  assert(!B.wing('ada'), 'nor a squadron with her');
  assert(!fleetHeld(w, b), 'Ben’s fleet waits for nobody');
  assert(B.of('ben').length >= 2 && B.wing('ben'), names(B.of('ben')).join());
  assert.equal(w.units.filter(u => !u.dead && u.type.name === 'Star_Destroyer').length, 2, 'nor do the computer’s ships');
  // the scout is of the flagship's own type, and is not her
  const adas = w.warOfficers.find(o => o.id === 'ada'),
    bens = w.warOfficers.find(o => o.id === 'ben');
  assert(!adas.ship && !adas.gone && bens.ship, 'the officer is outside with the flagship');
  assert(B.told(1).length && B.told(1)[0].s === 'in' && B.told(1)[0].ships === 4, JSON.stringify(B.told(1)));
  assert(!B.told(2).length, 'nobody else hears of it');
  // one by one is refused too, and nobody calls another's fleet
  assert(execute(w, a, { c: 'reinforce', type: other, x: 0, y: 0 }).why);
  assert(execute(w, b, { c: 'warFleet' }).why && fleetHeld(w, a));
  // leaving, and staying after all, changes nothing
  assert(S.leave('ada') && S.stay('ada') && fleetHeld(w, a) && B.of('ada').length === 1);
  // decision 446: with a gravity well in the way, asking to leave twice doesn't call it off; only staying does
  {
    const well = w.units.find(u => !u.dead && u.player?.id >= 0 && u.player.team !== a.team && !u.isFighter),
      had = [well.abilities, w.interdictors];
    well.abilities = [{ active: true, def: { kind: 'INTERDICT' } }];
    w.interdictors = [{ team: well.player.team }];
    assert.match(S.retreat(1), /as soon as no gravity well holds it. Now one does/);
    assert.match(S.retreat(1), /Now one does/);
    assert(S.isLeaving('ada'), 'still on the way out');
    assert.equal(S.retreat(1, true), 'Your fleet stays.');
    assert(!S.isLeaving('ada'));
    assert.equal(S.retreat(1, true), '');
    [well.abilities, w.interdictors] = had;
  }

  // she dies, and the whole side but for her: the battle waits for the word
  for (const u of [...w.units]) if (!u.dead && u.player.team === a.team) w.kill(u, null);
  for (const q of [b, ...w.players.filter(q => !q.human && q.team === a.team)]) Object.assign(q, { aiPool: [], reinforcements: [] });
  B.run(70);
  assert(!B.result && sideHeld(w, a.team), 'a side with a fleet outside is not beaten');
  assert.equal(B.told(1).at(-1).s, 'lost');
  assert(!B.of('ada').length);
  assert(execute(w, a, { c: 'warFleet' }).ok);
  B.run(20);
  assert.equal(B.of('ada').length, 3, 'called, they come: ' + names(B.of('ada')));
  assert(B.wing('ada'));
  assert(adas.ship && adas.ship.type.name === SHIP, 'and the officer is on the flagship');
  assert.equal(B.told(1).at(-1), null);
  assert(!B.result);
  for (const u of [...w.units]) if (!u.dead && u.player.team === a.team) w.kill(u, null);
  B.run(20);
  assert(B.result, 'with all of them lost it is over');
  console.log('ok   the scout goes in alone, and the fleet comes when it is called');
}

// ---- pulling out, the two minutes, coming late -----------------------------------------------------------------------------------
g.fleets = g.fleets.filter(f => f.planet !== p);
p = free();
field();
{
  for (const c of [ada, ben, eve]) game.seats.delete(c.state.id);
  const cal = commander('cal', [other, other]),
    dee = commander('dee', [other, other]),
    fay = commander('fay', [other, other]);
  for (const c of [cal, dee, fay]) assert(c.setScout(scoutOf(c, other)));
  add('Empire', ['Star_Destroyer']);
  add('RebelAlliance', ['Nebulon_B_Frigate']);
  zones.hold(p, 'RebelAlliance', 'Empire');
  zones.at(p).players = ['cal', 'dee'];
  const B = await battle(war.running.start(p).setup),
    { w, h } = B,
    S = h.seating;
  B.enter(1, 'cal');
  B.run(8);
  const [scout] = B.of('cal');
  assert.equal(B.of('cal').length, 1);
  w.kill(scout, null);
  B.run(1);
  // (pulled out without her: only she is lost)
  assert(S.retreat(1) !== undefined);
  B.run(2);
  const out = B.left.find(o => o.id === 'cal');
  assert(out, 'out at once');
  assert.deepEqual([out.lost, out.gone.length, out.stay.length], [[cal.state.scout], 2, 0]);

  // Fay comes late with her scout first
  const { units, kit } = commanderPart(
    fay,
    game
      .battleRoster({ p }, 'Empire')
      .filter(({ record }) => fay.owns(record))
      .map(({ unit }) => ({ ...unit, gid: 'n:' + unit.nid }))
  );
  assert.equal(units.filter(u => u.scout).length, 1);
  B.enter(3, 'fay');
  assert(S.arrive('fay', JSON.parse(JSON.stringify(units)), JSON.parse(JSON.stringify(kit))));
  B.run(15);
  assert.deepEqual(names(B.of('fay')), [other], 'the scout alone');
  const since = w.time;
  // Dee, who never opened the battle, holds nobody up
  assert.equal(B.of('dee').length, 1);
  B.run(WAIT + 5 - w.time);
  B.run(12);
  assert.equal(B.of('dee').length, 3, 'after two minutes they come by themselves');
  assert(since < w.time);
  B.run(WAIT);
  assert.equal(B.of('fay').length, 3);
  assert(B.told(3).some(s => s?.s === 'in') && B.told(3).at(-1) === null);
  console.log('ok   without her the commander can pull out with the rest; late fleets send theirs first; two minutes at most');
}

// ---- a war played alone -----------------------------------------------------------------------------------------------------------
{
  const staged = async scout => {
    const make = () =>
      stageWarBattle({
        game,
        db: engine.db,
        planet: g.planets[p],
        me: 'Empire',
        foe: 'RebelAlliance',
        mine: [SHIP, SHIP, other],
        allies: ['Star_Destroyer'],
        enemies: ['Nebulon_B_Frigate']
      });
    await make();
    game.seats = undefined;
    game.commander.state.flagshipNid ??= game.commander.state.nids[0];
    if (scout) assert(game.commander.setScout(game.commander.fleets()[0].units[1]));
    return JSON.parse(JSON.stringify(game.battleSetup()));
  };
  const plain = await staged(false);
  assert(![plain.campaign.attacker, plain.campaign.defender].some(s => s.units.some(u => u.scout)));
  const setup = await staged(true),
    side = [setup.campaign.attacker, setup.campaign.defender].find(s => s.units.some(u => u.control));
  assert.equal(side.units.filter(u => u.scout).length, 1);
  const h = await hostBattle(setup, { realtime: false, log() {}, session: new WireSession(() => {}) }),
    w = h.world,
    me = w.players.find(q => q.human),
    here = () => w.units.filter(u => !u.dead && u.player === me && u.isMobile && !u.isFighter && !u.squad);
  w.warBattleAI.step = () => {};
  h.step(240);
  assert.equal(here().length, 1);
  assert(w.warCommander && !w.warCommander.ship);
  // saved now, and loaded into a battle just placed: before and after the fleet was called
  h.game.renderer ||= {};
  h.game.ui = { groups: new Map(), selection: [] };
  h.game.renderer.rig ||= { x: 0, y: 0, dist: 1, yaw: 0, pitch: 0 };
  const save = called => {
    const weapons = h.game.world.tacticalSuperweapons;
    h.game.world.tacticalSuperweapons = null; // (a host's stand-in, which no save knows)
    const s = JSON.parse(JSON.stringify(snapshot(h.game)));
    h.game.world.tacticalSuperweapons = weapons;
    if (called) for (const q of s.battle.players) delete q.warHold;
    return s;
  };
  for (const called of [false, true]) {
    const s = save(called);
    assert.equal(s.battle.entities.filter(e => e.warScout).length, 1);
    assert(s.campaign.officer);
    const h2 = await hostBattle(JSON.parse(JSON.stringify(setup)), { realtime: false, log() {}, session: new WireSession(() => {}) });
    h2.world.warBattleAI.step = () => {};
    h2.game.renderer = h.game.renderer;
    const { refs } = restore(h2.game, s);
    restoreSpaceCampaign(h2.game, s, refs);
    const q = h2.world.players.find(x => x.human),
      there = () => h2.world.units.filter(u => !u.dead && u.player === q && u.isMobile && !u.isFighter && !u.squad).length;
    assert.equal(fleetHeld(h2.world, q), !called);
    assert.equal(q.aiPool.length, q.reinforcements.length);
    h2.step(240);
    assert(!h2.world.warCommander.gone);
    if (!called) {
      assert.equal(there(), 1);
      assert(!h2.world.warCommander.ship, 'the scout is not taken for the flagship');
      assert(execute(h2.world, q, { c: 'warFleet' }).ok);
    }
    h2.step(600);
    assert.equal(there(), 3);
    assert(h2.world.warCommander.ship);
  }
  assert(execute(w, me, { c: 'warFleet' }).ok);
  h.step(600);
  assert.equal(here().length, 3);
  assert(w.warCommander.ship);
  console.log('ok   and so in a war played alone');
}
process.exit(0);
