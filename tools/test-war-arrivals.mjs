// Galactic War fork (GPL-3.0-or-later): reinforcements in a war battle (war/arrivals.js). Ships called in one after
// another don't come out of hyperspace on each other; none can come out on, or within SPACING.exclusion of, an enemy
// structure, capital ship or mega ship; and a third side gets its reserves (war/multiside.js warAnchors). EaW Remake
// with --mod <path> or SWR_TEST_MOD, else vanilla. Runs headless.
import assert from 'node:assert/strict';
import { T, arrive, battle, run } from './war-spacing-scene.mjs';
import { RESERVE_WAIT, warNearestArrival, warOnField, warReservesComing } from '../public/js/game/war/arrivals.js';
import { SPACING, boxAt, boxesMeet, placedHull, takesRoom, unitBox } from '../public/js/game/war/hulls.js';

const ISD = T('Star_Destroyer'),
  MC = T('MC75_Cruiser_RA', 'Calamari_Cruiser'),
  NEB = T('Nebulon_B_Frigate'),
  UW = T('EU_Vengeance_Destroyer', 'Vengeance_Frigate'),
  SSD = T('UM12_SUPER_STAR_DESTROYER'),
  STATION = T('Empire_Star_Base_3');
const n = (t, k) => Array(k).fill(t);

// ---- reserves of all three sides ----------------------------------------------------------------------------------
{
  const g = await battle({ sides: [n(MC, 40), n(ISD, 40), n(UW, 60)], station: STATION, fleet: true }),
    { w, book, teams } = g;
  const waiting = t => t.players.reduce((k, p) => k + p.reinforcements.length, 0),
    before = teams.map(waiting);
  assert(
    before.every(k => k > 0),
    `every side has a reserve (${before})`
  );
  const third = book.anchors[2],
    area = w.warEntryAreas.find(a => a.team === 2);
  assert.deepEqual([third.x, third.y], [area.x, area.y], "the third side's anchor is its entry area");
  const foes = w.warEntryAreas.filter(a => a.team !== 2),
    d = a => Math.hypot(a.x - area.x, a.y - area.y);
  assert.equal(d(third.toward), Math.min(...foes.map(d)), 'and looks toward its nearest enemy');
  // the first ships are gone: the reserves come in, one every 0.6 s
  arrive(w);
  for (const u of w.units) if (u.isMobile) u.dead = true;
  w.recountPop();
  run(g, 9);
  const after = teams.map(waiting);
  after.forEach((k, i) => assert(k < before[i], `side ${i} gets its reserve (${before[i]} waiting, then ${k})`));
  const list = w.units.filter(u => takesRoom(u) && u.player.id >= 0 && unitBox(u) && (u.isMobile || u.isStation));
  for (let i = 0; i < list.length; i++)
    for (let j = i + 1; j < list.length; j++)
      assert(!boxesMeet(unitBox(list[i]), unitBox(list[j])), `${list[i].type.name} and ${list[j].type.name} arrive clear of each other`);
  console.log(`ok   reserves arrive on all sides, none on another: ${before} waiting, then ${after}`);
}

// ---- where a ship may not arrive -----------------------------------------------------------------------------------
{
  const g = await battle({ sides: [n(MC, 1), [ISD, SSD, NEB]], station: STATION }),
    { w, teams, book } = g,
    rebel = teams[0].players[0],
    empire = teams[1].players[0];
  arrive(w);
  const [isd, ssd, neb] = ['g1', 'g2', 'g3'].map(id => book.entity.get(id));
  assert(isd && ssd && neb, 'the defenders are on the field');
  // far from everything else
  const corner = { x: w.min.x * 0.6, y: w.max.y * 0.6 };
  // upstream's own rule, from the origin: on Remake most warships have one (1500 for a Star Destroyer)
  const prevention = u => u.type.num('Reinforcement_Prevention_Radius', 0),
    keepsOut = u => prevention(u) + 3000;
  const clear = (x, y) =>
    w.units.every(
      u =>
        Math.hypot(u.x - x, u.y - y) > keepsOut(u) &&
        (!takesRoom(u) || !unitBox(u) || !boxesMeet(boxAt(placedHull(NEB), x, y, 0), unitBox(u), 2500))
    );
  let at = null;
  for (let r = 0; r < 12000 && !at; r += 300)
    for (let a = 0; a < 16 && !at; a++) {
      const p = { x: corner.x + r * Math.cos((a * Math.PI) / 8), y: corner.y + r * Math.sin((a * Math.PI) / 8) };
      if (p.x > w.min.x + 3000 && p.x < w.max.x - 3000 && p.y > w.min.y + 3000 && p.y < w.max.y - 3000 && clear(p.x, p.y)) at = p;
    }
  assert(at, 'an empty spot');
  const why = (p, u, off, type = NEB) => w.cantReinforce(p, u.x, u.y + off, 0, type, 0);
  for (const [u, what] of [
    [isd, /capital ship/],
    [ssd, /capital ship/],
    [book.station, /structure/]
  ]) {
    const mobile = u.isMobile;
    if (mobile) Object.assign(u, { x: at.x, y: at.y, heading: 0 });
    const b = unitBox(u),
      beam = placedHull(NEB).hw,
      reach = Math.abs(b.y - u.y) + b.hl * Math.abs(b.s) + b.hw * Math.abs(b.c) + beam;
    assert.match(why(rebel, u, 0) || '', what, `no enemy comes out on a ${u.type.name}`);
    if (mobile) {
      assert.match(why(rebel, u, reach + SPACING.exclusion - 60) || '', what, 'nor inside the exclusion');
      assert.equal(why(rebel, u, 60 + Math.max(reach + SPACING.exclusion, prevention(u))), null, 'but past it');
      assert.equal(why(empire, u, reach + SPACING.gap + 300), null, 'and its own side may come out near it');
      // one still on its way in counts where it comes out
      w.startHyperspace(u);
      assert.match(w.cantReinforce(rebel, at.x, at.y, 0, NEB, 0) || '', what, 'one still jumping too');
      assert.match(w.cantReinforce(empire, at.x, at.y, 0, NEB, 0) || '', /in the way/, 'for its own side as well');
      u.hyper = null;
      Object.assign(u, { x: w.min.x + 1500, y: w.min.y + 1500 });
    }
  }
  Object.assign(neb, { x: at.x, y: at.y, heading: 0 });
  assert.match(why(rebel, neb, 0) || '', /in the way/, 'nor on an enemy frigate');
  assert.equal(why(rebel, neb, 60 + Math.max(2 * placedHull(NEB).hl + SPACING.gap, prevention(neb))), null, 'which has no exclusion');
  assert.equal(
    rebel.reinforcements.push(NEB) && w.deployReinforcement(rebel, NEB, neb.x, neb.y, 0) !== null,
    true,
    "the player's own call-in is refused too"
  );
  {
    const free = warNearestArrival(w, rebel, NEB, neb.x, neb.y, 0),
      off = Math.round(Math.hypot(free.x - neb.x, free.y - neb.y));
    assert.equal(
      w.cantReinforce(rebel, free.x, free.y, 0, NEB, 0),
      null,
      "decision 375: a player's call comes in at the nearest free spot"
    );
    assert(off >= 400 && off <= 2500, `${off} away`);
    assert.deepEqual(warNearestArrival(w, rebel, NEB, free.x, free.y, 0), free, 'a free spot is kept');
  }
  console.log(`ok   no arrival on or within ${SPACING.exclusion} of an enemy capital ship, mega ship or structure`);
}
// ---- decision 371: a side whose entry area the enemy sits on comes in elsewhere, and hasn't lost while it can --------------------------
{
  const g = await battle({ sides: [n(MC, 40), n(ISD, 6)], station: STATION, fleet: true }),
    { w, teams } = g,
    [rebel] = teams[0].players,
    area = w.warEntryAreas.find(a => a.team === 0);
  arrive(w);
  const foes = w.units.filter(u => u.isMobile && !u.isFighter && !u.squad && u.player.team === teams[1]);
  foes.forEach((u, i) => Object.assign(u, { x: area.x + (i % 3) * 2500 - 2500, y: area.y + Math.floor(i / 3) * 2500 - 1250 }));
  for (const u of w.units) if (u.player.team === teams[0]) u.dead = true;
  for (const q of w.squads) if (q.player.team === teams[0]) q.dead = true;
  w.recountPop();
  const waiting = rebel.reinforcements.length;
  assert(waiting > 5, `a reserve waits (${waiting})`);
  assert(warReservesComing(w, teams[0]), 'not beaten while its reserve can come');
  const st = { r: 0 };
  let e = null,
    tries = 0;
  for (; !e && tries < 400; tries++) e = w.reinforceStep(rebel, [rebel.aiPool.find(r => r.type === MC)], g.book.anchors[0], st);
  assert(e, 'a reserve ship finds another way in');
  assert(tries < 100, `within three seconds of trying (${tries} tries)`);
  const { tx, ty } = e.hyper;
  assert(tx > w.min.x && tx < w.max.x && ty > w.min.y && ty < w.max.y, 'on the map');
  // it doesn't go on for ever: with no ship getting in, the side has lost after a minute
  w.time += RESERVE_WAIT + 1;
  assert.equal(warReservesComing(w, teams[0]), false, 'a minute without one ends it');
  warOnField(w, teams[0]);
  assert(warReservesComing(w, teams[0]), 'counted anew once a ship was on the field');
  rebel.reinforcements.length = 0;
  assert.equal(warReservesComing(w, teams[0]), false, 'and without a reserve it is beaten at once');
  console.log(`ok   ${waiting} ships waited behind an enemy fleet on their entry area; the first came in elsewhere after ${tries} tries`);
}
process.exit(0);
