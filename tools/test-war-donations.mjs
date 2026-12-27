// Galactic War fork (GPL-3.0-or-later): players give credits to their faction (public/js/game/war/ai/gifts.js, decision 380).
// The rules by themselves; then in a hosted war, which needs the game and Remake.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { createGifts, giftsOf, laidDown, projectOf, toChest } from '../public/js/game/war/ai/gifts.js';

{
  // what was given to a superweapon that is dropped goes to the chest; what was given to one that is bought is spent
  const told = [],
    player = { faction: 'Empire', credits: 500 },
    side = { faction: 'Empire', saving: { id: 'deathStar', wanted: 1000, aside: 400, given: 300, site: 'Byss_GC' } };
  let next = null;
  const ai = {
    g: {},
    goalEvents: [],
    game: { warGift: (what, more) => told.push([what, more.n]) },
    superweaponReserve: s => (next?.(s), 0)
  };
  createGifts(ai);
  assert.deepEqual(
    (({ id, cost, have }) => ({ id, cost, have }))(projectOf(side)),
    { id: 'deathStar', cost: 1000, have: 400 },
    'what is still needed'
  );
  ai.superweaponReserve(side, player, { unpaid: 0 });
  assert.equal(giftsOf(side).chest, 0, 'nothing happens while it is saved for');
  next = s => (s.saving = null);
  ai.superweaponReserve(side, player, { unpaid: 0 });
  assert.equal(giftsOf(side).chest, 300);
  assert.equal(player.credits, 200, 'and leaves the treasury');
  side.saving = { id: 'deathStar', wanted: 1000, aside: 1000, given: 300 };
  next = s => {
    s.saving = null;
    ai.goalEvents.push({ event: 'superweapon-queued', faction: 'Empire' });
  };
  ai.superweaponReserve(side, player, { unpaid: 0 });
  assert.equal(giftsOf(side).chest, 300, 'bought: no money comes back');
  assert.deepEqual(told, [
    ['moved', 300],
    ['project', 300]
  ]);
  // its world falls while it is built: what was given and isn't built yet goes to the chest (once), and not to whatever comes next
  const job = { ai: true, owner: 'Empire', cost: 1000 },
    site = { name: 'Byss_GC', production: { space: [{ ai: true, owner: 'Empire', cost: 50 }, job] } };
  ai.g.planets = [site];
  player.credits = 2000;
  side.saving = { id: 'deathStar', wanted: 1000, aside: 1000, given: 800 };
  next = s => {
    s.saving = null;
    ai.goalEvents.push({ event: 'superweapon-queued', faction: 'Empire', site: 'Byss_GC' });
  };
  ai.superweaponReserve(side, player, { unpaid: 0 });
  assert.ok(job.gift, 'the dearest order there is the weapon');
  job.paid = 400;
  laidDown(ai, side, player, { unpaid: 0 });
  assert.equal(giftsOf(side).chest, 300, 'nothing moves while it is being built');
  site.production.space = [];
  for (let i = 0; i < 2; i++) laidDown(ai, side, player, { unpaid: 0 });
  assert.deepEqual([giftsOf(side).chest, player.credits], [900, 1400]);
  // the Reaper has a purse of its own
  const cis = { faction: 'CriminalUnderworld', reaper: { since: 5, cost: 900, saved: 200, given: 100, site: 'Raxus_GC' } };
  assert.equal(projectOf(cis).name, 'Dark Reaper');
  player.credits = 250;
  next = s => Object.assign(s.reaper, { since: undefined, saved: 0 });
  ai.superweaponReserve(cis, player, { unpaid: 0 });
  assert.equal(giftsOf(cis).chest, 100);
  assert.equal(projectOf(cis), null);
  toChest(ai, cis, 0, {});
  assert.equal(giftsOf(cis).chest, 100);
}

const { bootWar, gamePath } = await import('../war/headless.mjs');
const mod = process.env.SWR_REMAKE || 'C:/Program Files (x86)/Steam/steamapps/workshop/content/32470/3372762649';
let installed = existsSync(mod);
try {
  gamePath();
} catch {
  installed = false;
}
if (!installed) console.log('skipped the war itself: no game install or no Remake at', mod);
else {
  const { WarSeats } = await import('../war/warseats.mjs');
  const { db } = await import('../public/js/gamedata.js');
  const { placeStartingForce } = await import('../public/js/game/galaxy.js');
  const war = await bootWar({ mod }),
    { game, galaxy: g } = war,
    { ai } = game;
  const seats = new WarSeats(war, { on() {}, send() {}, admit() {}, kick() {}, admitted: new Set() });
  const sit = (id, faction, type) => {
    assert.ok(seats.order(id, { c: 'place', faction, type, name: id }), id);
    const c = game.seats.get(id);
    c.state.credits = 5e6;
    return c;
  };
  const E = sit('emp', 'Empire', 'Victory_Destroyer'),
    R = sit('reb', 'RebelAlliance', 'MC75_Cruiser_RA');
  const run = async n => {
    for (const end = g.time + n; g.time < end; ) await war.step();
  };
  await run(12);
  const side = ai.sides.get('EMPIRE'),
    treasury = () => g.players.find(p => p.faction === 'Empire').credits,
    give = (kind, n, to) => seats.order('emp', { c: 'donate', kind, n, to });

  // what is refused costs nothing
  for (const [kind, n, to] of [
    ['chest', 10],
    ['chest', 1500.5],
    ['chest', -5000],
    ['chest', 6e6],
    ['chest', '5000'],
    ['toString', 5000],
    ['world', 5000, 9999],
    ['world', 5000, R.fleet().planet],
    ['flagship', 5000, 'Victory_Destroyer']
  ])
    assert.ok(!give(kind, n, to), `${kind} ${n} ${to}`);
  assert.equal(E.state.credits, 5e6);

  // the war chest: ships for its fleets, from outside the treasury
  const before = treasury(),
    xp = E.state.xp || 0;
  assert.ok(give('chest', 60000));
  assert.equal(E.state.credits, 4940000);
  assert.equal(treasury(), before, 'the treasury has none of it');
  assert.equal(E.gifts().chest, 60000);
  assert.equal(E.state.xp || 0, xp, 'and no experience for it');
  const note = seats.events.findLast(e => e.args[0] === 'warGift');
  assert.deepEqual(note.to, ['emp'], 'only its own side hears of it');
  assert.equal(R.gifts().total, 0);
  await run(30);
  assert.ok(E.gifts().chest < 60000, 'it is being spent');

  // a world: its station, then its guns and ships
  const world =
    g.planets.find(p => p.owner === 'Empire' && !p.background && !p.warPlaceholder && p.spaceLevel < 2) || g.planets[E.fleet().planet];
  assert.ok(give('world', 80000, world.index));
  await run(30);
  assert.ok((E.gifts().worlds.find(w => w.p === world.index)?.left ?? 0) < 80000, 'spent there');

  // a flagship, when the side has the tech and the yard; its place is kept
  g.players.find(p => p.faction === 'Empire').tech = 5;
  for (const p of g.planets.filter(p => p.owner === 'Empire' && !p.background && !p.warPlaceholder && p.spaceLevel > 0)) {
    p.spaceLevel = 5;
    placeStartingForce(p, 'Empire', db.type('GC_Shipyard2_E'), g.fleets);
  }
  await run(6);
  const pick = E.gifts().choices[0];
  assert.ok(pick, 'a hull to pay for');
  {
    assert.ok(give('flagship', 20000, pick.type));
    assert.ok(!give('flagship', 20000, 'Nothing'), 'one at a time');
    assert.ok(give('flagship', 4e6));
    assert.equal(E.gifts().flagship.left, E.gifts().flagship.cost, 'no more is taken than she costs');
    const saved = JSON.parse(JSON.stringify(ai.snapshot()));
    side.gifts = undefined;
    ai.restore(saved);
    assert.equal(ai.sides.get('EMPIRE').gifts.flagship.type, pick.type, 'kept in a save');
    await run(12);
    assert.equal(E.gifts().flagship, null);
    const jobs = g.planets.flatMap(p => p.production.space.filter(q => q.ai && q.type.name === pick.type));
    assert.equal(jobs.length, 1, 'she is being built');
    assert.ok(Number.isInteger(jobs[0].warFleet), 'for a fleet');
    // she is finished, and flies with a main fleet
    const now = () => ai.sides.get('EMPIRE'),
      lost = () => seats.events.filter(e => e.args[0] === 'warGift' && e.args[1] === 'lost').length;
    const at = g.planets[jobs[0].planet].production;
    at.space = [jobs[0], ...at.space.filter(q => q !== jobs[0])]; // (first in line)
    jobs[0].left = 1;
    await run(25);
    const ships = new Set(g.fleets.flatMap(f => f.units.filter(u => !u.dead && u.type.name === pick.type).map(u => u.nid)));
    assert.ok(
      [...now().fleets.values()].some(f => f.kind === 'main' && [...f.members].some(n => ships.has(n))),
      'delivered'
    );
    assert.deepEqual([now().gifts.laid.length, now().gifts.flagship, lost()], [0, null, 0]);
    // another's yard is lost: what isn't built yet is there for one more
    E.state.credits = 5e6;
    assert.ok(give('flagship', 4e6, E.gifts().choices[0].type));
    const hull = now().gifts.flagship.type;
    await run(12);
    const job = g.planets.flatMap(p => p.production.space).find(q => q.gift),
      yard = g.planets[job.planet];
    yard.production.space = yard.production.space.filter(q => q !== job);
    await run(11);
    const again = E.gifts().flagship || side.gifts?.laid?.[0] || ai.sides.get('EMPIRE').gifts.laid[0];
    assert.equal(again?.type, hull, 'the money is not lost with her');
    assert.ok(again.left > 0.9 * job.cost, String(again.left));
    assert.equal(lost(), 1);
  }

  // a superweapon: no more than is missing, and its side's own share is then free
  const s = ai.sides.get('EMPIRE');
  s.saving = { id: 'deathStar', since: ai.time, site: world.name, wanted: 300000, aside: 100000 };
  const had = treasury(),
    credits = E.state.credits;
  assert.ok(give('project', 1e6));
  assert.equal(credits - E.state.credits, 200000);
  assert.ok(Math.abs(treasury() - had - 200000) < 1);
  assert.equal(s.saving.aside, 300000);
  assert.ok(!give('project', 5000), 'it is paid for');

  // decision 392: the faction's places are shared by its players and the computer, and what is donated for comes on top of the
  // computer's own two
  {
    const { catalogue } = await import('../public/js/game/war/ai/spending.js'),
      { megaPlace } = await import('../public/js/game/war/megalimits.js'),
      { megaAllowed, megaCount } = await import('../public/js/game/war/ai/megaships.js'),
      { stampIds } = await import('../public/js/game/galaxy.js');
    const limit = t => t.num('Build_Limit_Current_Per_Player', -1),
      sums = {};
    for (const f of ['Empire', 'CriminalUnderworld', 'RebelAlliance', 'CSA', 'CIS']) {
      const hulls = catalogue(f).map(c => c.type).filter(t => megaPlace(t) && t.num('Tech_Level', 0) < 99); // prettier-ignore
      for (const t of hulls) assert.equal(limit(t), megaPlace(t).most, `${f} ${t.name}`);
      assert.equal(new Set(hulls.map(megaPlace)).size, hulls.length, `${f}: one hull to a place`);
      sums[f] = hulls.reduce((n, t) => n + limit(t), 0);
    }
    assert.deepEqual(sums, { Empire: 8, CriminalUnderworld: 7, RebelAlliance: 6, CSA: sums.CSA, CIS: sums.CIS });
    console.log('   places', JSON.stringify(sums));

    s.saving = null;
    s.gifts.flagship = null;
    s.gifts.laid = [];
    for (const p of g.planets) p.production.space = [];
    g.fleets.forEach(f => (f.units = f.units.filter(u => !megaPlace(u.type))));
    const more = ['emp2', 'emp3'].map(id => sit(id, 'Empire', 'Victory_Destroyer')),
      T = n => db.type(n),
      home = g.planets[E.fleet().planet],
      why = (c, n) => c.swapOptions().find(o => o.type === T(n))?.block,
      main = g.fleets.find(
        f => f.owner === 'Empire' && !f.leg && f.units.length && !f.units.some(u => E.owns(u) || more.some(c => c.owns(u)))
      );
    for (const p of g.planets)
      if (p.owner === 'Empire' && p.spaceLevel > 0 && !p.background && !p.warPlaceholder) {
        p.spaceLevel = 5;
        placeStartingForce(p, 'Empire', T('GC_Shipyard2_E'), g.fleets);
      }
    assert.equal(home.owner, 'Empire');
    main.units.push(...['Executor_Star_Dreadnought', 'Praetor_Battlecruiser_E'].map(n => ({ type: T(n), owner: 'Empire' })));
    stampIds(g);
    assert.match(why(E, 'Executor_Star_Dreadnought'), /one Executor: the computer\./, 'the computer has it');
    assert.ok(!megaAllowed('Empire', T('Mandator_II_E'), megaCount(g, 'Empire', ai.index(s))) || ai.index(s).size === 0, 'its own two');
    const offer = E.gifts() && (ai.giftChoices.clear(), E.gifts().choices.map(o => o.type));
    assert.ok(offer.length && !offer.includes('Executor_Star_Dreadnought'), `players may pay for others: ${offer}`);
    E.state.credits = 5e6;
    assert.ok(give('flagship', 5e6, offer[0]));
    await run(12);
    assert.ok(
      g.planets.some(p => p.production.space.some(q => q.gift && q.type.name === offer[0])),
      `a third, from a donation: ${offer[0]}`
    );

    // two of three players take one; the third can't, and is told why
    // (with few players the computer takes more places itself, decision 410: what it ordered meanwhile makes room here)
    for (const p of g.planets) p.production.space = p.production.space.filter(q => q.gift || !megaPlace(q.type));
    const free = c => c.swapOptions().filter(o => megaPlace(o.type) && !o.block);
    const all = [E, ...more];
    for (const c of all) c.state.credits = 5e6;
    const took = [];
    for (const c of all) {
      const o = free(c)[0];
      if (o && seats.order(c.state.id, { c: 'swap', type: o.type.name })) took.push([c.state.id, o.type.name]);
    }
    console.log('   took', JSON.stringify(took), '|', E.megaLine());
    assert.equal(took.length, 2);
    const third = all.find(c => !took.some(([id]) => id === c.state.id)),
      reasons = third.swapOptions().filter(o => megaPlace(o.type)).map(o => o.block); // prettier-ignore
    console.log('   the third:', [...new Set(reasons)].join(' | '));
    assert.ok(reasons.some(r => /Half of your side's players/.test(r)) && reasons.every(Boolean));
    assert.ok(!seats.order(third.state.id, { c: 'swap', type: 'Assertor_Super_Star_Destroyer' }), 'the host refuses it too');
  }
}
console.log('ok: what players give is spent on what they gave it for');
