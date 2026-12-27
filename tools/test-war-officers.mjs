// Galactic War fork (GPL-3.0-or-later): several commanders' officers in one battle of a hosted war (DESIGN.md §6 decision 309): each has
// their own flagship's kit, abilities and experience, and is told of nobody else's. Runs in this process, without ports.
//
//   SWR_TEST_MOD=<Remake> node tools/test-war-officers.mjs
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
const { hostBattle } = await import('../war/battlehost.mjs');
const { WireSession } = await import('../war/battlewire.mjs');
const war = await bootWar({ mod, seed: 5 });
const { game, galaxy: g, zones, engine } = war;
const { Commander, newCommanderState } = await import('../public/js/game/war/commander.js');
const { commanderPart } = await import('../public/js/game/war/battleseats.js');
const { warHitFactor, warHeroFace } = await import('../public/js/game/war/commanderbattle.js');
const { retreatPace } = await import('../public/js/game/war/officertactics.js');
const T = n => engine.db.type(n);
const p = g.planets.find(
  p =>
    !p.background &&
    !p.warPlaceholder &&
    !p.destroyed &&
    p.type.str('Space_Tactical_Map').trim() &&
    !g.fleets.some(f => f.planet === p.index)
).index;
Object.assign(g.planets[p], { owner: 'Empire', station: null, stationOwner: null, spaceLevel: 0, orbitalStructures: [] });
const add = (owner, types) => {
  g.fleets.push({ owner, planet: p, units: types.map(n => ({ type: T(n), owner })), path: [], dest: -1, leg: null, pos: null, slot: 0 });
  engine.stampIds(g);
  return g.fleets.at(-1);
};
game.seats = new Map();
g.warSeats = {};
const commander = (id, name, skills) => {
  const c = new Commander(game, { ...newCommanderState('Empire'), id });
  c.setName(name);
  assert(c.place(c.flagshipOptions().find(t => t.name === 'Victory_Destroyer')), name + ' has a flagship');
  Object.assign(c.state, { xp: 1e6, skills });
  g.warSeats[id] = c.state;
  game.seats.set(id, c);
  Object.assign(c.fleet(), { planet: p, leg: null, path: [], dest: -1 });
  return c;
};
const ada = commander('ada', 'Ada', { gunnery: [0, 0, 0, 0, 0, 0, 0, 0, 0] }),
  ben = commander('ben', 'Ben', {}),
  cal = commander('cal', 'Cal', { engineer: [0, 0, 0, 0, 0, 0, 0, 0, 0] });
add('Empire', ['Star_Destroyer']);
add('RebelAlliance', ['Nebulon_B_Frigate', 'Nebulon_B_Frigate']);

zones.hold(p, 'RebelAlliance', 'Empire');
zones.at(p).players = ['ada', 'ben'];
const setup0 = war.running.start(p),
  { setup } = setup0;
const cb = setup.campaign;
assert.deepEqual(cb.warCommanders.map(k => k.id).sort(), ['ada', 'ben'], 'who comes has a kit');
const sent = [];
let calShip = null,
  left = null,
  result = null;
const session = new WireSession((peer, m) => sent.push({ peer, m })),
  h = await hostBattle(setup, { realtime: false, session, onLeft: o => (left = o), onResult: r => (result = r) }),
  w = h.world,
  off = id => w.warOfficers.find(o => o.id === id);
for (const [peer, id] of [
  [1, 'ada'],
  [2, 'ben']
]) {
  session.join(peer, id);
  assert(h.seating.seat(peer, id, { name: id, faction: 'Empire' }));
}
h.step(300);
{
  const A = off('ada'),
    B = off('ben');
  assert(A.ship && B.ship && A.ship !== B.ship, 'each is on their own flagship');
  assert.equal(A.ship.player, h.seating.player('ada'));
  assert.equal(B.ship.player, h.seating.player('ben'));
  assert(A.actives.length && !B.actives.length, 'the skills are each one’s own');
  const foe = w.units.find(u => u.player.team !== A.ship.player.team && u.player.id >= 0 && !u.dead && !u.isFighter && u.isMobile);
  const was = [A.dealt, B.dealt],
    k = warHitFactor(w, foe, B.ship, null, 100);
  assert.equal(A.dealt, was[0]);
  assert(Math.abs(B.dealt - was[1] - 100 * k) < 1e-6, 'and so is the damage they are credited with');
  assert(A.skills.damage || A.skills.rate, 'a gunner');
  const rate = u => u.statuses.find(s => s.kind === 'GW_FIT')?.weaponDelay ?? 1;
  assert(rate(A.ship) < 1 || A.ship.cmods);
  assert.equal(rate(B.ship), 1);
  assert(warHeroFace(w, A.ship));
  assert.equal(retreatPace(w, B.ship.player, []), 1);
}
console.log('ok   two commanders on a side: each their own flagship, skills and damage');

const told = peer => sent.filter(x => x.peer === peer && x.m?.k === 'war-officers').map(x => x.m);
{
  const a = told(1).at(-1),
    b = told(2).at(-1);
  assert(a && b, 'the pages are told');
  assert.deepEqual(a.list.map(o => o.name).sort(), ['Ada', 'Ben'], 'who commands which ship');
  assert(a.mine.actives.length === off('ada').actives.length && !b.mine.actives.length, 'and of their own abilities only');
  assert(!JSON.stringify(b).includes(a.mine.actives[0].name));
  const cmd = (from, cmd) => session.receive(from, { k: 'ss-cmd', cmd });
  cmd(2, { c: 'warSkill', slot: 0 });
  assert.equal(off('ada').actives[0].until, 0, 'nobody uses another’s');
  cmd(1, { c: 'warSkill', slot: 0 });
  assert(off('ada').actives[0].until > w.time, 'a page uses its own');
  h.step(30);
  assert(told(1).at(-1).mine.actives[0].until > w.time, 'and sees it run');
  cmd(2, { c: 'warAuto', on: true });
  assert(w.warBattleAI.auto.has(h.seating.player('ben')) && !w.warBattleAI.auto.has(h.seating.player('ada')), 'auto command is theirs too');
}
console.log('ok   their pages have their own abilities and auto command');

// (a ship type nobody else has there: the battle hasn't got its model yet when it comes)
const { getModelData } = await import('../public/js/model.js');
const stranger = [
  'Procursator',
  'Venator_Star_Destroyer_E',
  'Interdictor_Cruiser',
  'Acclamator_E',
  'EU_Vigil_Corvette',
  'Broadside_Class_Cruiser',
  'Tartan_Patrol_Cruiser'
]
  .map(T)
  .find(t => t && !getModelData(t.str('Space_Model_Name')));
assert(stranger, 'a ship type that is not loaded');
{
  cal.fleet().units.push({ type: stranger, owner: 'Empire' });
  engine.stampIds(g);
  cal.state.nids = [...cal.state.nids, cal.fleet().units.at(-1).nid];
}
{
  const { units, kit } = commanderPart(
    cal,
    cal.fleet().units.map(u => ({ nid: u.nid, gid: 'n:' + u.nid, type: u.type.name }))
  );
  assert(kit, 'a kit comes along');
  session.join(3, 'cal');
  assert(h.seating.seat(3, 'cal', { name: 'Cal', faction: 'Empire' }));
  assert(h.seating.arrive('cal', JSON.parse(JSON.stringify(units)), JSON.parse(JSON.stringify(kit))));
  for (let i = 0; i < 30 && !off('cal').ship; i++) h.step(60);
  assert.equal(off('cal').ship?.player, h.seating.player('cal'), 'who comes late has their officer on the flagship');
  assert(off('cal').actives.length);
  assert.equal(w.warOfficers.length, 3);
  calShip = off('cal').ship;
  // (its model is loaded while the battle goes on)
  let ship = null;
  for (let i = 0; i < 60 && !ship?.model; i++) {
    h.step(60);
    await new Promise(r => setTimeout(r, 50));
    ship ||= w.units.find(u => u.type === stranger);
  }
  assert(ship?.model, 'a ship type that came late has its model');
  assert(ship.hardpoints.length && ship.hardpoints.some(x => x.fireLocal?.length), 'and its guns are where they belong');
}
console.log('ok   a late fleet brings its officer');

{
  h.seating.leave('ben');
  for (let i = 0; i < 100 && !left; i++) h.step(60);
  assert.equal(left?.id, 'ben');
  assert(left.took && left.took.won === false && left.took.damage >= 0, 'who leaves takes along what they did');
  assert(!off('ben') && off('ada') && w.warCommander === w.warOfficers[0]);
  for (let i = 0; i < 400 && !result; i++) h.step(100);
  assert(result, 'it ends');
  assert.deepEqual(Object.keys(result.warSeats).sort(), ['ada', 'cal']);
  for (const id of ['ada', 'cal']) {
    const s = result.warSeats[id];
    assert.equal(s.won, true);
    assert(Number.isFinite(s.damage) && typeof s.survived === 'boolean');
  }
  assert(!result.warCommander, 'nobody is the only one');
}
console.log('ok   leaving and the end: each their own share');
{
  // a ship that came in from the reserve and can't jump stays, and is said to (tried last, so that the end above has everyone's share)
  const pl = h.seating.player('cal'),
    { units } = [setup.campaign, h.game.setup.campaign]
      .flatMap(c => [c.attacker, c.defender])
      .find(s => s.units.some(u => u.control === 'cal')),
    { nid } = units.find(u => u.control === 'cal');
  assert(!calShip.dead && !calShip.retreated, 'it lives');
  let out = null;
  const flagship = () => [out.gone, out.lost, out.stay].map(list => list.filter(n => n === nid));
  h.seating.tell = o => (out = o);
  h.seating.out('cal', pl);
  assert.deepEqual(flagship(), [[], [], [nid]], 'not among those that got away');
  assert(war.running.leave(setup0.id, { ...out, all: true }, cal));
  assert(
    cal.fleets().some(f => f.units.some(u => u.nid === nid) && !f.leg),
    'the galaxy keeps it where it is'
  );
  // and when it is lost after all, the galaxy hears of that too
  calShip.dead = true;
  h.seating.out('cal', pl);
  assert.deepEqual(flagship(), [[], [nid], []]);
  assert(war.running.leave(setup0.id, { ...out, all: false }, cal));
  assert(!g.fleets.some(f => f.units.some(u => u.nid === nid)), 'a lost ship is lost');
}
console.log('ok   what cannot jump stays');
console.log('PASS: several officers in one battle');
process.exit(0);
