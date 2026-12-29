// Galactic War fork (GPL-3.0-or-later): mega ships are steered, not flown along a plotted course (war/helm.js). They get where they are
// sent, also behind them, without weaving or a jump of the heading; around a station; with the whole hull on the map; they fight from
// where the bow is clear of the target and the guns bear, and don't push it about; and under the computer they stay on one target.
//
//   SWR_TEST_MOD=<Remake> node tools/test-war-helm.mjs
import assert from 'node:assert/strict';

if (!process.env.SWR_TEST_MOD) {
  console.log('SKIP: war helm: needs SWR_TEST_MOD');
  process.exit(0);
}
const { T, TICK, arrive, battle, mapNames, stateHash } = await import('./war-spacing-scene.mjs');
const { orderAttack, orderGuard, orderMove } = await import('../public/js/game/orders.js');
const { boxInside, boxesMeet, unitBox } = await import('../public/js/game/war/hulls.js');
const { HELM, helmed, megaAim } = await import('../public/js/game/war/helm.js');
const { PUSH } = await import('../public/js/game/war/separation.js');
const { warHardpointsFor } = await import('../public/js/game/war/hardpoints.js');

const DEG = Math.PI / 180,
  wrap = a => Math.atan2(Math.sin(a), Math.cos(a)),
  FOE = T('MC80A_Star_Cruiser_RA'),
  STATION = T('Empire_Star_Base_3'),
  map = mapNames.find(n => /coruscant|kuat/i.test(n)) || mapNames[0];

/** One ship of `type` in the middle of a map (`at`), with an enemy at `foe` that stays there, and a station at `post`. */
async function scene(type, { at = [0, 0], foe, post, other = FOE } = {}) {
  const g = await battle({ sides: [[type], [other]], map, cap: 999, station: post ? STATION : null }),
    { w } = g;
  arrive(w);
  w.warHardpoints = warHardpointsFor(g.setup);
  w.damage = () => {};
  const u = g.book.entity.get('g0'),
    t = g.book.entity.get('g1');
  let station = null;
  for (const o of w.units) {
    if (post && o.isStation && !station) station = o;
    else if (o !== u && o !== t) o.dead = true;
  }
  for (const s of w.squads) s.dead = true;
  Object.assign(u, { x: at[0], y: at[1], heading: 0, speed: 0, route: null });
  u.setOrder({ kind: 'idle' });
  if (foe) {
    Object.assign(t, { x: foe[0], y: foe[1], heading: Math.PI, speed: 0, maxSpeed: 0 });
    t.setOrder({ kind: 'idle' });
  } else t.dead = true;
  if (station) {
    station.x = post[0];
    station.y = post[1];
    station.syncObj?.();
  }
  return { w, u, t, station };
}

/** Flies for up to `secs`: how far it turned, there and back, the quickest turn of a step, when its order ended, and what `each` counts (a share). */
function fly({ w, u }, secs, each) {
  let last = u.heading,
    turned = 0,
    net = 0,
    quickest = 0,
    counted = 0,
    n = 0,
    done = null;
  for (let i = 0; i < secs * 30 && done === null; i++) {
    w.update(TICK);
    const d = wrap(u.heading - last);
    last = u.heading;
    turned += Math.abs(d);
    net += d;
    quickest = Math.max(quickest, Math.abs(d) / TICK);
    n++;
    counted += each?.(i) || 0;
    if (u.order.kind === 'idle') done = i * TICK;
  }
  return { turned: turned / DEG, net: Math.abs(net) / DEG, quickest: quickest / DEG, share: counted / n, done };
}
const guns = u => u.hardpoints.filter(p => p.isWeapon && p.kind !== 'HARD_POINT_WEAPON_SPECIAL'),
  bearing = (w, u, t) => guns(u).filter(p => w.canBear(u, p, t)).length / guns(u).length;

const OURS = ['War_Vengeance_Dreadnaught_E', 'War_Expanse_Dreadnought_RA', 'War_Consortium_Dreadnought_CU'],
  far = (u, x, y) => Math.hypot(u.x - x, u.y - y);
for (const name of [...OURS, 'Executor_Free']) {
  const type = T(name);
  assert(type, name);
  // ---- where they are sent
  for (const [x, y, most] of [
    [-6000, 0, 200],
    [0, 5000, 130],
    [300, 600, 90]
  ]) {
    const S = await scene(type);
    assert(helmed(S.w, S.u), `${name} is steered`);
    orderMove([S.u], x, y);
    const r = fly(S, most);
    assert(r.done !== null, `${name} gets to ${x}, ${y} within ${most} s`);
    assert(far(S.u, x, y) <= HELM.near, `${name} is there (${far(S.u, x, y).toFixed(0)} off)`);
    assert(
      r.turned < r.net + 15,
      `${name} doesn't weave on its way to ${x}, ${y}: it turned ${r.turned.toFixed(0)} for ${r.net.toFixed(0)} degrees`
    );
    assert(r.quickest < 3.1, `${name}'s heading doesn't jump (${r.quickest.toFixed(1)} degrees a second)`);
  }
  // ---- the edge of the map
  {
    const S = await scene(type);
    orderMove([S.u], S.w.max.x - 400, 9000);
    const r = fly(S, 200);
    assert(r.done !== null, `${name} gets to the edge of the map`);
    assert(boxInside(unitBox(S.u), S.w), `${name}: all of its hull is on the map`);
  }
  // ---- around a station
  {
    const S = await scene(type, { at: [-4000, 0], post: [4500, 0] });
    orderMove([S.u], 11000, 500);
    const r = fly(S, 220, () => boxesMeet(unitBox(S.u), unitBox(S.station), -20));
    assert(r.done !== null && r.share === 0, `${name} goes around a station (${r.done} s, ${(r.share * 100).toFixed(1)}% of it inside)`);
  }
  // ---- a fight
  {
    const S = await scene(type, { foe: [0, 6000] }),
      { w, u, t } = S;
    orderAttack([u], t);
    const r = fly(S, 150);
    assert(r.turned < r.net + 30, `${name} turns to its target and no further: ${r.turned.toFixed(0)} for ${r.net.toFixed(0)} degrees`);
    let bear = 0,
      touch = 0;
    const rest = fly(S, 100, () => {
      bear += bearing(w, u, t);
      touch += boxesMeet(unitBox(u), unitBox(t)) ? 1 : 0;
    });
    assert.equal(rest.done, null, 'it fights on');
    assert(bear / 3000 >= 0.6, `${name}: ${((bear / 3000) * 100).toFixed(0)}% of its guns bear`);
    assert.equal(touch, 0, `${name} keeps its hull clear of its target`);
    assert(Math.hypot(t.x, t.y - 6000) < 200, `${name} leaves its target where it is (${Math.hypot(t.x, t.y - 6000).toFixed(0)})`);
  }
}
console.log('PASS: war helm: mega ships get where they are sent, around a station and at the edge, and fight clear of their target');

{
  // one with strong sides circles its target, and slows down for what slows its turning
  const S = await scene(T('Viscount_Free'), { foe: [0, 4500] }),
    { w, u, t } = S;
  orderAttack([u], t);
  let moving = 0;
  fly(S, 200, i => (moving += i > 3000 && u.speed > 5 ? 1 : 0));
  assert(moving > 2000, `it keeps moving (${(moving / 30).toFixed(0)} of 100 s)`);
  assert(Math.hypot(u.x - t.x, u.y - t.y) < u.engageRange + t.hitRadius, 'in reach');
  const quick = async slow => {
    const S = await scene(T(OURS[0]));
    S.w.update(TICK);
    S.u.warBaseTurn ??= S.u.turnRate;
    S.u.turnRate *= S.u.warCmdTurn = slow; // (a commander's or an ability's: hardpoints.js composeTurn)
    orderMove([S.u], -6000, 0);
    return fly(S, 20).quickest;
  };
  const full = await quick(1);
  assert(Math.abs((await quick(0.5)) / full - 0.5) < 0.05, 'half its turning is half of what it turns here');
}
{
  // a push moves a mega ship slowly, and two runs are the same
  const run = async () => {
    const S = await scene(T(OURS[0]), { post: [0, 900] });
    let most = 0,
      x = S.u.x,
      y = S.u.y;
    fly(S, 10, () => 0);
    for (let i = 0; i < 300; i++) {
      S.w.update(TICK);
      most = Math.max(most, Math.hypot(S.u.x - x, S.u.y - y) * (i ? 30 : 0));
      x = S.u.x;
      y = S.u.y;
    }
    return [most, stateHash(S.w)];
  };
  const [most, hash] = await run();
  assert(most > 1 && most < PUSH.mega + 1, `a station pushes it off slowly (${most.toFixed(0)} a second)`);
  assert.deepEqual(await run(), [most, hash], 'two runs are the same');
}
{
  // ships come right up to her real hull: the empty corners beside a wedge's bow are free (decision 453)
  const beside = async (ahead, aside) => {
    const S = await scene(T(OURS[0]), { foe: [ahead, aside], other: T('Star_Destroyer_II') });
    for (let i = 0; i < 360; i++) S.w.update(TICK);
    return Math.hypot(S.t.x - S.u.x - ahead, S.t.y - S.u.y - aside);
  };
  const corner = await beside(2700, 1100),
    hull = await beside(2000, 500);
  assert(corner < 5, `nothing pushes a ship out of the corner by her bow (${corner.toFixed(0)})`);
  assert(hull > 100, `her hull does push one off (${hull.toFixed(0)})`);
}
{
  // the computer's mega ship stays on the ship it fights, not on whichever is nearest this second
  const S = await scene(T(OURS[0]), { foe: [5000, 0] }),
    { u, t, w } = S;
  orderAttack([u], t);
  const near = { type: t.type, x: 0, y: 4000, id: 1 },
    ahead = { type: t.type, x: 5500, y: 0, id: 2 },
    all = [{ ships: [t] }, { ships: [near, ahead] }];
  assert.equal(megaAim(u, { C: all[1] }, all), t, 'also when its group goes for others');
  assert.equal(megaAim(u, { C: all[1], prize: true }, all), null, 'a prize comes first');
  assert.equal(megaAim(u, { C: all[1] }, [all[1]]), ahead, "then one it needn't turn to");
  t.x = 15000;
  assert.equal(megaAim(u, { C: all[1] }, all), ahead, 'or once it got away');
  assert(!helmed({ ...w, warHardpoints: null }, u), 'a battle outside the war flies as before');
}
{
  // a smaller ship's own course goes round a mega ship that holds still (pathfind.js ext)
  const S = await scene(T('Nebulon_B_Frigate', 'Nebulon_B_Frigate_RA'), { at: [-4500, 100], foe: [0, 0], other: T(OURS[0]) }),
    { u, t } = S;
  Object.assign(t, { heading: Math.PI / 2, holdFire: true, pathExt: null });
  orderMove([u], 4500, 100);
  const way = fly(S, 220, () => boxesMeet(unitBox(u), unitBox(t), -10));
  assert(way.done !== null, 'it gets to the other side');
  assert(way.share < 0.01, `without running through her (${(way.share * 100).toFixed(0)}% of the way)`);
}
{
  // two that are sent to nearly the same place both get there, beside each other
  const S = await scene(T(OURS[0]), { at: [-3000, -6000], foe: [-3000, 6000], other: T(OURS[0]) }),
    { u, t } = S;
  Object.assign(t, { heading: 0, maxSpeed: u.maxSpeed });
  orderMove([u], 8000, 0);
  orderMove([t], 8000, 300);
  let there = false;
  const way = fly(
    {
      ...S,
      u: {
        get heading() {
          return 0;
        },
        get order() {
          return { kind: (there = u.order.kind === 'idle' && t.order.kind === 'idle') ? 'idle' : 'move' };
        }
      }
    },
    200,
    () => boxesMeet(unitBox(u), unitBox(t), -10)
  );
  assert(there, 'both orders end');
  assert.equal(way.share, 0, 'neither lies in the other');
}
{
  // a ship told to attack a mega ship flies there on one course: she is no reason to plan it again (it began at rest every second)
  const S = await scene(T('Star_Destroyer_II'), { at: [-9000, 0], foe: [0, 0], other: T(OURS[0]) }),
    { u, t } = S;
  Object.assign(t, { heading: Math.PI / 2, maxSpeed: 0, holdFire: true });
  u.setOrder({ kind: 'attack', target: t });
  const courses = new Set();
  fly(S, 60, () => (u.route && !u.warDrift && courses.add(u.route), false));
  assert(courses.size > 0 && courses.size < 8, `on few courses (${courses.size} in 60 s)`);
  fly(S, 15);
  assert(Math.hypot(u.x, u.y) < u.engageRange + t.hitRadius, `it is in firing distance (${Math.hypot(u.x, u.y).toFixed(0)})`);
}
{
  // guns that can't be turned on the part their ship goes for fire at one they can: beside a mega ship most kept silent
  const S = await scene(T('Star_Destroyer_II'), { at: [0, -2600], foe: [0, 0], other: T(OURS[0]) }),
    { u, t } = S;
  Object.assign(t, { heading: 0, maxSpeed: 0, holdFire: true });
  Object.assign(u, { heading: Math.PI / 2, maxSpeed: 0 });
  u.setOrder({ kind: 'attack', target: t });
  let far = null;
  for (const h of t.hardpoints) if (h.destroyable && (!far || h.worldPos({}).x > far.worldPos({}).x)) far = h;
  u.orderHp = far;
  const fired = new Set(),
    shot = S.w.fireHardpoint;
  S.w.fireHardpoint = function (ship, gun, cone) {
    const done = shot.call(this, ship, gun, cone);
    if (done && ship === u) fired.add(gun);
    return done;
  };
  fly(S, 25);
  const guns = u.hardpoints.filter(h => h.isWeapon && S.w.canBear(u, h, t));
  assert(guns.length > 5 && fired.size >= guns.length * 0.8, `${fired.size} of ${guns.length} guns that bear fire`);
}
{
  // a big ship that is to guard a mega ship gets to her, and one that finds no way around her flies through, as without the war
  const S = await scene(T('MC80A_Star_Cruiser_RA'), { at: [9000, 0], foe: [0, 0], other: T('Executor_Free') }),
    { u, t } = S,
    paths = S.w.paths;
  Object.assign(t, { heading: Math.PI / 2, maxSpeed: 0 });
  orderGuard([u], t, t.x, t.y);
  fly(S, 160); // (she lies behind it: it turns about on the spot first, as for any order)
  assert(Math.hypot(u.x, u.y) < 6000, `it comes to her: ${u.x} ${u.y}`);
  assert.equal(paths.ext(t).ownLayer & t.layer, t.layer, 'and the route worker is told which layer is hers');
  const findWay = paths.findWay;
  let asked = 0;
  paths.findWay = function (ship, ...rest) {
    asked++;
    return ship.throughMegas > this.world.time ? findWay.call(this, ship, ...rest) : [];
  };
  Object.assign(u, { x: 0, y: -6000, heading: Math.PI / 2, speed: 0, route: null, throughMegas: undefined });
  Object.assign(t, { heading: 0 });
  S.w.paths.sync();
  orderMove([u], 0, 6000);
  const way = fly(S, 15);
  assert(asked === 2 && u.throughMegas > 0 && u.y > -5500, `it goes on through her: ${asked} ${u.y} ${way.share}`);
}
console.log('PASS: war helm: broadsides circle, a push is slow, one target at a time, two runs alike');
process.exit(0);
