// Galactic War fork (GPL-3.0-or-later): network phase 1 (docs/galactic-war/NETWORK.md, DESIGN.md §6 decision 156).
// A war Space Battlefront battle runs headless in Node (war/battlehost.mjs) as SpaceNet's host, and a client joins it
// over the battle's own WebSocket endpoint (war/battlerelay.mjs) with upstream's messages (war/battleclient.mjs).
// Checks: the client gets the set-up, the roster and a stream of steps; its poses move its ship on the host; and
// decision 122: it may take only the commander's ships, never the allied AI's or the enemy's. Vanilla EaW types; with
// SWR_TEST_MOD set (EaW Remake) the same runs on the mod. Runs headless, on a free port.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { openGame } from './megfs.mjs';
import { serveMods } from './front-rules.mjs';

let gameDir = fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url));
for (let up = new URL('../../../', import.meta.url); !existsSync(gameDir) && up.pathname.split('/').length > 3; up = new URL('../', up))
  gameDir = fileURLToPath(new URL('Star Wars Empire at War', up));
const MOD = process.env.SWR_TEST_MOD || null;
const archive = openGame(gameDir, MOD ? [MOD] : []);
const httpFetch = globalThis.fetch; // the game's files come through fetch below; the host's /health through this
globalThis.fetch = async input => {
  const path = String(input);
  if (path.startsWith('api/find?q=')) {
    const re = new RegExp(decodeURIComponent(path.slice(11)), 'i');
    return Response.json([...archive.index.keys()].filter(n => re.test(n)));
  }
  const key = archive.resolve(decodeURIComponent(path.replace(/^asset\//, '').split('?')[0]));
  return key ? new Response(new Uint8Array(archive.read(key))) : new Response(null, { status: 404 });
};
serveMods(); // upstream's Battlefront mode ships with the program, not with the game
const { db, loadGameData } = await import('../public/js/gamedata.js');
await loadGameData();
const { loadCampaignData, startingGalaxy } = await import('../public/js/game/galaxy.js');
const { GalacticGame } = await import('../public/js/game/galactic.js');
const { stageWarBattle, hostBattle } = await import('../war/battlehost.mjs');
const { joinBattle } = await import('../war/battleclient.mjs');

const ME = 'Empire',
  FOE = 'Rebel';
const pick = (...names) => names.map(n => db.type(n)).find(Boolean);

// ---- a war battle from a galaxy, as the sandbox hands it over (test-war-battle-control.mjs) ----
const data = await loadCampaignData(),
  campaign = [...data.campaigns.values()].find(c => c.list('Locations').length > 20 && !/sandbox/i.test(c.name));
const g = startingGalaxy(data, campaign);
for (const p of g.players) if (p.faction === ME) p.ai = 'SandboxHuman';
const planet = g.planets.find(p => !p.background && p.type.str('Space_Tactical_Map').trim());
const game = {
  galaxy: g,
  me: ME,
  setup: { difficulty: 'medium' },
  data,
  story: null,
  victory: { superweaponBattle() {}, tacticalDeaths() {} },
  battles: { retreat() {} },
  autoResolveFor: () => ({ allowed: true }),
  battleStoryPlots: () => [],
  galacticPerceptions: () => ({}),
  globalValues: () => ({}),
  techLevels: () => ({}),
  blackMarketOwned: () => ({})
};
Object.setPrototypeOf(game, GalacticGame.prototype);
g.warSandbox = {};
const SD = pick('Star_Destroyer'),
  VD = pick('Victory_Destroyer'),
  TARTAN = pick('Tartan_Patrol_Cruiser');
const setup = await stageWarBattle({
  game,
  db,
  planet,
  me: ME,
  foe: FOE,
  mine: [SD, VD, TARTAN],
  allies: [SD, VD],
  enemies: [pick('Calamari_Cruiser', 'MC75_Cruiser_RA'), pick('Nebulon_B_Frigate')]
});
assert.equal(setup.spaceShooter, true, 'the war battle is a Battlefront battle');
const wc = setup.campaign.warControl;
assert(wc, 'the set-up carries the commander seat and the allied AI');

// ---- the host, in real time, on a free port ----
const said = [];
const host = await hostBattle(setup, { room: 'wartest01', port: 0, log: s => said.push(s) });
let client = null;
try {
  assert(host.port > 0);
  const health = await (await httpFetch(`http://127.0.0.1:${host.port}/health`)).json();
  assert.equal(health.ok, true);
  // a wrong room is refused
  await new Promise(resolve => {
    const bad = new WebSocket(`ws://127.0.0.1:${host.port}/session/nosuchroom?role=join`);
    bad.onclose = e => (assert.equal(e.code, 4004, 'a wrong room is refused'), resolve());
  });

  client = await joinBattle({ port: host.port, room: 'wartest01' });
  assert.equal(client.setup.campaign.warControl.seats.commander, wc.seats.commander, 'the page gets the battle set-up');
  assert(client.setup.players[wc.seats.commander].peers.includes(client.id), 'the joiner is seated as the commander');
  assert.equal(client.start.me, wc.seats.commander, "the joiner plays the commander's player");
  assert(client.start.list.length > 0, 'the roster comes with ss-start');
  await client.until(() => client.steps >= 10, 10000);
  console.log(`ok   the client gets the set-up, the roster and the stream (${client.steps} steps)`);

  // ---- decision 122: only the commander's ships ----
  const w = host.world,
    byId = id => w.units.find(u => u.id === id);
  assert(w.warHardpoints && w.warCraft, 'the host fights by the war rules: hardpoints (161) and craft speed (170)');
  const mine = client.start.list.find(s => s.player === wc.seats.commander && !s.fighters),
    ally = client.start.list.find(s => s.player === wc.ai && !s.fighters),
    foe = client.start.list.find(s => w.players[s.player]?.team.id !== wc.team && !s.fighters);
  assert(mine && ally && foe, 'a commander ship, an allied AI ship and an enemy ship are on the field');
  assert.equal((await client.take(ally.wid)).ok, false, "the allied AI's ship can't be taken");
  assert(!byId(ally.wid).pilot, 'the allied AI ship has no remote pilot');
  assert.equal((await client.take(foe.wid)).ok, false, "an enemy ship can't be taken");
  assert.equal((await client.take(mine.wid)).ok, true, 'a commander ship can be taken');
  const u = byId(mine.wid);
  assert(u.pilot && u.pilot.isRemote, 'the commander ship is flown by the remote player on the host');
  console.log('ok   decision 122: the client takes a commander ship, never an AI or enemy ship');

  // ---- upstream's Battlefront mode rules the battle on the host, with the war's changes ----
  assert(
    client.setup.modes?.some(m => m.id === 'BATTLEFRONT'),
    'the pages get the mode with the set-up'
  );
  assert(w.forceRules.limit('Fighter', 0) >= 10 && w.controlRules && w.controlScreens, 'the host has the rules of the mode');
  assert.deepEqual(host.stats().scriptErrors, [], "the mode's script runs without an error");
  for (const seat of ['Ship_Hangar', 'Boarding']) {
    assert(!w.controlRules.allows(seat), `${seat} is closed in a war battle`);
    assert(w.controlRules.netRows().X.includes(seat), `the pages are told that ${seat} is closed`);
  }
  assert(!host.game.spaceShooter.offers.byTeam.size, 'no craft is for sale: a commander has the fleet that came');
  console.log("ok   the host runs the Battlefront mode's script and rules, without landing in ships or boarding");

  // ---- inputs up, state down: the client's poses move its ship on the host, and the stream shows it ----
  const x0 = u.x,
    y0 = u.y,
    seen0 = client.units.get(mine.wid).x;
  let x = x0;
  for (let i = 0; i < 30; i++) {
    x += 20;
    client.pose(mine.wid, [x, y0, 0, 0, 0, 0, 200]);
    await new Promise(r => setTimeout(r, 50));
  }
  await new Promise(r => setTimeout(r, 400));
  assert(u.x - x0 > 300, `the host moved the ship along the poses (${(u.x - x0).toFixed(0)})`);
  assert(client.units.get(mine.wid).x - seen0 > 300, 'the stream brings the moved ship back to the client');
  console.log(`ok   the client's poses move its ship on the host (${(u.x - x0).toFixed(0)} units) and the stream shows it`);

  const s = host.stats(),
    p = s.peers[client.id];
  // (rates and step times are printed, not asserted: they depend on the machine's load)
  console.log(
    `ok   ${p.updatesPerSecond} updates/s, ${(p.bytesPerSecond / 1024).toFixed(1)} KB/s down, host step avg ${s.stepMs.avg} ms (p95 ${s.stepMs.p95})`
  );

  // ---- tactical orders ----
  // an order from the tactical view reaches the commander's own ships, and nobody else's; retreat stays refused
  // (40 seconds in, when the fleet's own AI has every ship at work)
  host.step(1200);
  {
    const other = w.units.find(e => !e.dead && e.player === u.player && !e.isFighter && e.isMobile && e !== u) || u,
      theirs = [byId(ally.wid), byId(foe.wid)].filter(e => e && !e.dead),
      goal = { x: Math.round(other.x - 2500 * Math.cos(other.heading)), y: Math.round(other.y - 2500 * Math.sin(other.heading)) },
      near = e => e.order?.kind === 'move' && Math.hypot((e.order.x ?? 1e9) - goal.x, (e.order.y ?? 1e9) - goal.y) < 600;
    assert.equal(theirs.length, 2, 'an allied and an enemy ship are there to be told');
    // the side's AI has just sent it at an enemy: the director lets nothing but the player's own order change that
    const prey = w.units.find(e => !e.dead && !e.isFighter && e.player.team !== other.player.team && e.player.id >= 0);
    other.setOrder({ kind: 'attack', target: prey });
    other.orderAt = w.time;
    client.send({ k: 'ss-cmd', cmd: { c: 'move', u: [other.id, ...theirs.map(e => e.id)], ...goal } });
    client.send({ k: 'ss-cmd', cmd: { c: 'cheat', name: 'win' } });
    client.send({ k: 'ss-cmd', cmd: { c: 'retreat' } });
    await client.until(() => near(other), 5000);
    assert(near(other), "the commander's ship has its order");
    assert(!theirs.some(near), 'no other ship took it');
    // and the fleet's own AI leaves the ship to it
    const h0 = other.heading;
    host.step(300);
    assert(near(other), 'ten seconds later the order still holds');
    assert(Math.abs(other.heading - h0) > 0.05, 'and the ship is turning to it');
    assert(!host.game.retreat?.active && !host.game.over, 'a joined player cannot call the retreat');
    console.log("ok   a joined player's tactical orders reach their own ships only");
  }

  // ---- the battle's end reaches the page ----
  // The enemy's ships destroyed on the host (and any that jump in), as test-war-battle-control.mjs wins its battle;
  // the steps here come on top of the real-time ones, so it takes seconds, not minutes.
  const foeTeam = w.players[foe.player].team;
  for (let t = 0; t < 120 && !host.game.over; t++) {
    for (const e of w.units) if (!e.dead && e.player.team === foeTeam && !e.hyper && e.targetableUnit !== false) w.kill(e, null);
    host.step(30);
    await new Promise(r => setTimeout(r, 5));
  }
  assert(host.game.over, 'the battle ends on the host once the enemy is destroyed');
  assert.equal(host.world.winner?.id, wc.team, "the commander's side wins");
  const end = await client.until(() => client.end, 5000);
  assert.equal(end.winner, wc.team, 'the page hears the end and the winner');
  console.log(`ok   the battle ends on the host and the end reaches the page (t=${w.time.toFixed(0)} s)`);

  // ---- leaving frees the ship ----
  client.close();
  client = null;
  for (let i = 0; i < 50 && u.pilot; i++) await new Promise(r => setTimeout(r, 50));
  assert(!u.pilot, 'a player who leaves lets go of the ship (the battle AI flies it again)');
  console.log('ok   a leaving player lets go of the ship');
} finally {
  client?.close();
  await host.stop();
}
console.log(`PASS: war battle host (network phase 1${MOD ? ', mod' : ''})`);
process.exit(0);
