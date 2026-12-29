// Galactic War fork (GPL-3.0-or-later): ships keep apart in a war battle. The starting layout (war/formation.js) puts
// no hull in another with two sides, three sides and a side of two factions; ships that touch push each other apart
// (war/separation.js) with their speed, heading and route kept, a mega ship hardly moving and the piloted ship never
// stopped; two runs are the same; a battle outside the war is laid out and fought as upstream's. EaW Remake with
// --mod <path> or SWR_TEST_MOD, else vanilla. Runs headless.
import assert from 'node:assert/strict';
import { T, TICK, arrive, battle, run, stateHash, mapNames } from './war-spacing-scene.mjs';
import { boxAt, boxInside, boxesMeet, slicesOf, takesRoom, unitBox } from '../public/js/game/war/hulls.js';
import { PUSH, separateShips } from '../public/js/game/war/separation.js';
import { arrange } from '../public/js/game/campaignbattle.js';

const ISD = T('Star_Destroyer'),
  VD = T('Victory_Destroyer'),
  MC = T('MC75_Cruiser_RA', 'Calamari_Cruiser'),
  NEB = T('Nebulon_B_Frigate'),
  CR = T('Corellian_Corvette', 'CR90_Corvette_Unit'),
  UW = T('EU_Vengeance_Destroyer', 'Vengeance_Frigate'),
  SSD = T('UM12_SUPER_STAR_DESTROYER'),
  XW = T('Rebel_X-Wing_Squadron', 'X_Wing_Squadron', 'Y-Wing_Squadron', 'Y_Wing_Squadron'),
  STATION = T('Empire_Star_Base_3');
const n = (t, k) => Array(k).fill(t);
const own = w => w.units.filter(u => takesRoom(u) && u.player.id >= 0 && unitBox(u));
const meeting = (list, gap = 0) => {
  const out = [];
  for (let i = 0; i < list.length; i++)
    for (let j = i + 1; j < list.length; j++)
      if (boxesMeet(unitBox(list[i]), unitBox(list[j]), gap)) out.push(list[i].type.name + ' / ' + list[j].type.name);
  return out;
};

// ---- the start ----------------------------------------------------------------------------------------------------
const rebels = [...n(MC, 4), ...n(NEB, 4), ...n(CR, 3), ...(XW ? n(XW, 2) : [])],
  empire = [...n(ISD, 3), ...n(VD, 3)];
// an ally of the attacker, in its own area
const ally = [SSD, ...n(VD, 3), ...rebels, ...[MC, NEB, NEB].map(type => ({ type, faction: 'Pirates' }))];
let checked = 0,
  farthest = 0;
for (const map of mapNames.filter((_, i) => i % Math.ceil(mapNames.length / 6) === 0))
  for (const [name, sides] of [
    ['two sides', [rebels, empire]],
    ['three sides', [rebels, empire, n(UW, 5)]],
    ['a mega ship and an ally', [ally, empire, n(UW, 4)]]
  ]) {
    const { w } = await battle({ sides, station: STATION, map, fleet: true, cap: 999 }),
      list = own(w),
      mega = sides[0] === ally;
    assert(list.length >= 15, `${name}: the fleets are on the field (${list.length})`);
    assert.deepEqual(meeting(list), [], `${name} on ${map}: no hull starts in another`);
    if (mega) assert.equal(w.warEntryAreas.filter(a => a.team === 0).length, 2, 'the ally has its own area');
    for (const u of list) {
      if (!u.isMobile) continue;
      const b = unitBox(u),
        a = w.warEntryAreas.find(x => x.team === u.player.team.id && x.faction === u.player.factionName.toUpperCase()),
        far = Math.hypot(b.x - a.x, b.y - a.y) / a.r;
      farthest = Math.max(farthest, far);
      assert(boxInside(b, w), `${name} on ${map}: ${u.type.name} starts inside the map`);
      // a Super Star Destroyer (4900 long in EaW, its area 3600 across) may shift its fleet off the area's middle, and more so with the room of decision 420
      assert(far <= (mega ? 2 : 1), `${name} on ${map}: ${u.type.name} starts in its faction's entry area (${far} of its radius)`);
    }
    checked++;
  }
{
  // a Death Star takes its own marker and no room: its Remake model is wider than the map
  const { w } = await battle({ sides: [rebels, [T('Death_Star_II', 'Death_Star'), ...empire]], station: STATION, fleet: true, cap: 999 }),
    a = w.warEntryAreas.find(x => x.team === 1);
  for (const u of w.units.filter(u => u.type === ISD)) assert(Math.hypot(u.x - a.x, u.y - a.y) < a.r, 'its fleet starts in the entry area');
  arrive(w);
  assert.equal(
    w.cantReinforce(w.teams[1].players[0], a.x + 0.6 * a.r * Math.cos(a.heading), a.y + 0.6 * a.r * Math.sin(a.heading), 0, NEB, 0),
    null,
    'and gets its reserve'
  );
}
console.log(
  `ok   no overlap at the start (${checked} battles; hull centres at most ${farthest.toFixed(2)} of the area's radius from its middle)`
);

// a ship's hull: a mega ship's slice by slice (decision 453)
const hullsOf = u => (u.layer & 8 ? slicesOf(u.type).map(h => boxAt(h, u.x, u.y, u.heading || 0)) : [unitBox(u)]);

// ---- the push -----------------------------------------------------------------------------------------------------
async function pair(a, b, { dx, dy, heading = 0, moving = true, seconds = 12, pilot = false, war = true }) {
  const g = await battle({ sides: [[a, b], [VD]], war });
  const w = g.w;
  arrive(w);
  for (const u of w.units) if (u.player.id === 1) u.dead = true;
  const x = g.book.entity.get('g0'),
    y = g.book.entity.get('g1');
  Object.assign(x, { x: 0, y: 0, heading: 0 });
  Object.assign(y, { x: dx, y: dy, heading, z: x.z });
  if (moving)
    for (const u of [x, y]) {
      u.speed = u.maxSpeed;
      u.setOrder({ kind: 'move', x: u.x + Math.cos(u.heading) * 4000, y: u.y + Math.sin(u.heading) * 4000 });
    }
  if (pilot)
    x.pilot = {
      hpTarget: () => null,
      shipStep(u, dt) {
        u.x += Math.cos(u.heading) * u.speed * dt;
        u.y += Math.sin(u.heading) * u.speed * dt;
      }
    };
  const r = { w, x, y, apart: null, slow: Infinity, plans: 0, turns: 0 };
  let route = null,
    way = 0;
  for (let i = 0; i < seconds * 30; i++) {
    const before = { x: x.x, y: x.y, yx: y.x, yy: y.y };
    w.update(TICK);
    if (y.route !== route) (route = y.route), r.plans++;
    if (r.apart === null && !hullsOf(x).some(a => hullsOf(y).some(b => boxesMeet(a, b)))) r.apart = w.time;
    r.slow = Math.min(r.slow, (x.x - before.x) / TICK);
    const side = Math.cos(y.heading) * (y.y - before.yy) - Math.sin(y.heading) * (y.x - before.yx);
    if (Math.abs(side) > 0.1 && Math.sign(side) !== way) (way = Math.sign(side)), r.turns++;
  }
  return r;
}
{
  const still = await pair(ISD, ISD, { dx: 0, dy: 0, moving: false });
  assert(still.apart > 1 && still.apart < 5, `two idle ships in one spot part within 5 s (${still.apart})`);
  assert.equal(still.x.speed + still.y.speed, 0, 'and stay idle');
  assert.equal(still.x.heading, 0);
  assert(boxesMeet(unitBox(still.x), unitBox(still.y), 2 * PUSH.rest), 'and go no farther than they need');

  // the same flight with and without the push: only the place differs
  const args = { dx: 20, dy: 5 },
    on = await pair(NEB, NEB, args),
    rate = PUSH.rate;
  PUSH.rate = 0;
  const off = await pair(NEB, NEB, args);
  PUSH.rate = rate;
  assert(on.apart > 0.5 && on.apart < 5, `two ships under way part within 5 s (${on.apart})`);
  assert(Math.abs(on.x.speed - off.x.speed) < 1e-6 && Math.abs(on.y.speed - off.y.speed) < 1e-6, 'with the speed they had');
  assert(Math.hypot(on.x.x, on.x.y) > 0.9 * Math.hypot(off.x.x, off.x.y), 'and the way they made');
  assert(on.plans <= off.plans + 1, `on the route they had (${on.plans} plans, ${off.plans} without)`);
  assert(on.turns <= 3, `without jitter (${on.turns})`);

  const mega = await pair(SSD, NEB, { dx: 200, dy: 50, moving: false });
  assert(mega.apart < 8, `a frigate leaves a mega ship's hull (${mega.apart})`);
  assert(Math.hypot(mega.x.x, mega.x.y) < 5, 'which hardly moves');

  const flown = await pair(ISD, ISD, { dx: 900, dy: 0, heading: Math.PI, moving: false, pilot: true, seconds: 0 });
  flown.x.speed = flown.x.maxSpeed;
  let slow = Infinity;
  for (let i = 0; i < 30 * 30; i++) {
    const at = flown.x.x;
    flown.w.update(TICK);
    slow = Math.min(slow, (flown.x.x - at) / TICK);
  }
  assert(slow >= PUSH.keep * flown.x.maxSpeed - 1e-6, `the piloted ship is never stopped (${slow} of ${flown.x.maxSpeed})`);
  assert.equal(flown.x.speed, flown.x.maxSpeed);
  assert(Math.abs(flown.x.y) > 20, 'and is pushed aside');
  console.log(
    `ok   ships part: idle ${still.apart.toFixed(1)} s, under way ${on.apart.toFixed(1)} s, off a mega ship ${mega.apart.toFixed(1)} s; piloted never below ${Math.round(slow)} of ${flown.x.maxSpeed}`
  );
}

// ---- a fleet battle: less overlap, cheap, the same twice -----------------------------------------------------------
{
  const melee = async () => {
    const { w } = await battle({ sides: [[...n(MC, 6), ...n(NEB, 14)], [...n(ISD, 6), ...n(VD, 14)], n(UW, 20)], fleet: true, cap: 999 });
    arrive(w);
    const ships = own(w).filter(u => u.isMobile);
    for (const u of ships) u.setOrder({ kind: 'attackmove', x: 0, y: 0 });
    let met = 0;
    for (let i = 0; i < 30 * 90; i++) {
      w.update(TICK);
      if (i % 30 === 0) met += meeting(own(w).filter(u => u.isMobile)).length;
    }
    return { w, met, ships: ships.length, hash: stateHash(w) };
  };
  const a = await melee(),
    b = await melee();
  assert.equal(a.hash, b.hash, 'two runs are the same');
  const { rate } = PUSH;
  PUSH.rate = 0;
  const without = await melee();
  PUSH.rate = rate;
  assert(a.met < 0.75 * without.met, `ships spend less time in each other (${a.met} pair-seconds, ${without.met} without)`);
  const at = performance.now();
  for (let i = 0; i < 300; i++) separateShips(a.w, 0);
  const ms = (performance.now() - at) / 300;
  assert(ms < 1, `the push is cheap (${ms} ms a step)`);
  console.log(`ok   ${a.ships} ships: ${a.met} overlap pair-seconds (${without.met} without), ${ms.toFixed(3)} ms a step, two runs alike`);
}

// ---- room between ships of one side that fight (decision 420) -------------------------------------------------------
{
  const g = await battle({ sides: [n(ISD, 2), n(VD, 1)] }),
    [a, b] = g.w.units.filter(u => u.type === ISD),
    foe = g.w.units.find(u => u.type === VD),
    parted = (x, y, seconds, change = () => {}) => {
      for (const u of [a, b, foe]) Object.assign(u, { hyper: null, heading: 0, order: null, route: null, z: 0, speed: 0, target: foe });
      foe.target = a;
      Object.assign(x, { x: 0, y: 0 });
      Object.assign(y, { x: 0, y: unitBox(x).hw + unitBox(y).hw + 60 });
      change();
      const was = y.y - x.y;
      for (let i = 0; i < seconds * 30; i++)
        separateShips({ solid: [x, y], min: { x: -9000, y: -9000 }, max: { x: 9000, y: 9000 } }, 1 / 30);
      return Math.round(y.y - x.y - was);
    };
  const soon = parted(a, b, 2),
    late = parted(a, b, 60);
  assert(soon > 0 && soon < 90, `slowly (${soon} in 2 s)`);
  assert(late > PUSH.space - 90 && late <= PUSH.space - 50, `until there is room (${late})`);
  assert.equal(parted(a, foe, 60), 0, 'no ship pushes its enemy away');
  assert.equal(
    parted(a, b, 60, () => (b.target = null)),
    0,
    'nor one that has no fight'
  );
}

// ---- a battle outside the war --------------------------------------------------------------------------------------
{
  const plain = async () => {
    const g = await battle({ sides: [rebels, empire], war: false });
    run(g, 15);
    return g;
  };
  const a = await plain(),
    saved = { ...PUSH };
  Object.assign(PUSH, { rate: 50, seconds: 0.1 });
  const b = await plain();
  Object.assign(PUSH, saved);
  assert.equal(stateHash(a.w), stateHash(b.w), 'the push does not run');
  const g = await battle({ sides: [n(ISD, 3), empire], war: false }),
    at = g.book.anchors[0],
    facing = Math.atan2(at.toward.y - at.y, at.toward.x - at.x),
    want = arrange(
      g.cb.attacker.units.filter(u => g.book.entity.has(u.gid)),
      at,
      facing
    );
  for (const { u, x, y } of want) {
    const e = g.book.entity.get(u.gid);
    assert(Math.hypot(e.hyper.tx - x, e.hyper.ty - y) < 1e-6, "the layout is upstream's");
  }
  console.log('ok   a battle outside the war is unchanged');
}
process.exit(0);
