// Galactic War fork (GPL-3.0-or-later): the always-on galaxy server (DESIGN.md §3, option A).
//
// Runs the war in real time, saves it now and then, and answers what the war map needs:
//   GET /health   is it up, and how far the galaxy has got
//   GET /state    planets, fleets, factions and conflict zones, as JSON
//   POST /shutdown save the war and stop
//
//   node war/server.mjs --mod <Remake folder> [--game <EaW folder>] [--port 8376]
//        [--data <folder for saves>] [--campaign GalacticConquest_Grand_Empire] [--speed 1] [--fresh]
//        [--players 8391 [--room galactic-war]]
//        [--minutes <of war: then whoever holds the most worlds has won>]
//        [--relay <address> [--slots 12] [--unlisted] [--no-direct]]
//
// With --players the war takes players (warseats.mjs) on that port. They join from the game's page:
//   play.html?mode=galactic&war&autostart&warhost=galactic-war&lobby=http://localhost:8391
//
// With --relay (and --players) players elsewhere can join too, over our relay (relay.mjs, hostlink.mjs; LAUNCHER.md). The list's title
// and host name, and the password, are read from WAR_TITLE, WAR_HOST_NAME and WAR_PASSWORD, never from the command. The key the room's
// code is made from is in host.json beside the save.
// The launcher (launcher.mjs) starts this with a channel to it: when the launcher is gone the war is saved and stops.
//
// Saves hold the mod's data, so they go in a folder outside the repo (default: "Galactic War Data"
// next to it). The newest save is picked up on start unless --fresh is given.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bootWar, WAR_CAMPAIGN } from './headless.mjs';
import { BattleSession, startRelay, urlOf } from './battlerelay.mjs';
import { tidy } from './tidy.mjs';
import { WarSeats } from './warseats.mjs';
import { HostLink } from './hostlink.mjs';
import { loadRtc } from './directlink.mjs';
import { buildMark, modMark } from './version.mjs';
import { protectRoom } from '../public/js/roompassword.js';
import { codeOf } from './relay.mjs';
import { randomBytes } from 'node:crypto';

const arg = (k, d = null) => {
  const i = process.argv.indexOf(k);
  return i < 0 ? d : process.argv[i + 1];
};
const repo = fileURLToPath(new URL('..', import.meta.url));
const PORT = +arg('--port', process.env.WAR_PORT || 8376),
  dataDir = path.resolve(arg('--data', process.env.WAR_DATA || path.join(repo, '..', 'Galactic War Data'))),
  saveFile = path.join(dataDir, 'war-save.json'),
  autosaveSeconds = +arg('--autosave', 300),
  speed = +arg('--speed', 1);
fs.mkdirSync(dataDir, { recursive: true });

const opts = { gameDir: arg('--game'), mod: arg('--mod', process.env.SWR_MOD), campaign: arg('--campaign', WAR_CAMPAIGN) };
const launched = !!process.send,
  relayAt = arg('--relay'),
  title = process.env.WAR_TITLE || 'A galactic war',
  hostName = process.env.WAR_HOST_NAME || 'Player',
  password = process.env.WAR_PASSWORD || '';
delete process.env.WAR_PASSWORD;
// (when the launcher is gone, what we say has nowhere to go, which must not end the war before it is saved)
if (launched) for (const out of [process.stdout, process.stderr]) out.on('error', () => {});

// Two servers on one save would overwrite each other's.
const lockFile = path.join(dataDir, 'running.json');
async function claim() {
  try {
    const { pid, port, since } = JSON.parse(fs.readFileSync(lockFile, 'utf8'));
    process.kill(pid, 0); // (throws when there is no such program)
    const young = Date.now() - since < 60000, // it may still be starting
      answers = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(3000) }).then(
        r => r.ok,
        () => false
      );
    if (pid !== process.pid && (young || answers)) return false;
  } catch {}
  fs.rmSync(lockFile, { force: true });
  try {
    fs.writeFileSync(lockFile, mark(), { flag: 'wx' });
  } catch {
    return false; // (another took it in the same moment)
  }
  await new Promise(r => setTimeout(r, 100));
  return ours();
}
function mark() {
  return JSON.stringify({ pid: process.pid, port: PORT, since: Date.now() });
}
function ours() {
  try {
    return JSON.parse(fs.readFileSync(lockFile, 'utf8')).pid === process.pid;
  } catch {
    return false;
  }
}
if (!(await claim())) {
  console.error('error: this war is running already');
  process.exit(1);
}
process.on('exit', () => ours() && fs.rmSync(lockFile, { force: true }));
// (it stays young until we answer)
const young = setInterval(() => fs.writeFileSync(lockFile, mark()), 10000);
/** This war's own code and key on the relay, the same each time it is hosted. */
function ownRoom() {
  const file = path.join(dataDir, 'host.json');
  try {
    const kept = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (/^[0-9a-f]{48}$/.test(kept.owner)) return { owner: kept.owner, room: codeOf(kept.owner) };
  } catch {}
  const owner = randomBytes(24).toString('hex');
  fs.writeFileSync(file, JSON.stringify({ owner }));
  return { owner, room: codeOf(owner) };
}
let restore = null;
if (!process.argv.includes('--fresh') && fs.existsSync(saveFile)) {
  restore = JSON.parse(fs.readFileSync(saveFile, 'utf8'));
  console.log('restoring the war from', saveFile, 'saved', restore.saved);
}
const t0 = performance.now();
const war = await bootWar({ ...opts, restore, seed: (Math.random() * 4294967296) >>> 0 }); // (a save goes on with its own)
tidy();
const { game, galaxy: g, GTICK, zones } = war;
game.speed = speed;
if (+arg('--minutes', 0) > 0) (game.ai.ending ||= {}).endsAt ??= +arg('--minutes', 0) * 60;
console.log(`galaxy up in ${((performance.now() - t0) / 1000).toFixed(1)} s: ${war.sides.length} factions, t=${Math.round(g.time)}s`);

// The players' own port has none of the pages below: nobody who joins can stop the war or read all of it.
const playersPort = +arg('--players', process.env.WAR_PLAYERS || 0),
  own = relayAt || launched ? ownRoom() : null, // (also without a relay: the players' seats go by it)
  room = own?.room || arg('--room', 'galactic-war'),
  slots = Math.max(1, Math.min(32, +arg('--slots', 12) || 12));
let seats = null,
  relay = null,
  link = null;
if (playersPort) {
  const session = new BattleSession(),
    access = { build: buildMark(), mod: modMark(opts.mod), slots, lock: password ? await protectRoom(room, password) : null };
  seats = new WarSeats(war, session, { access, battles: { gameDir: opts.gameDir, mod: opts.mod } });
  relay = await startRelay({ session, room, port: playersPort });
  console.log(`players join at http://localhost:${relay.port}, room ${room}`);
  if (relayAt)
    link = new HostLink({
      session,
      address: relayAt,
      room,
      owner: own.owner,
      rtc: process.argv.includes('--no-direct') ? null : await loadRtc(),
      meta: () =>
        process.argv.includes('--unlisted')
          ? null
          : {
              name: title,
              host: hostName,
              players: seats.online().size,
              slots,
              version: access.build,
              mod: access.mod,
              locked: !!access.lock,
              era: g.warEra || 1
            }
    });
}

function writeSave() {
  const s = war.save();
  if (!s) return false;
  const tmp = saveFile + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(s));
  fs.renameSync(tmp, saveFile);
  // what the launcher says of it in its list
  fs.writeFileSync(path.join(dataDir, 'last.json'), JSON.stringify({ saved: s.saved, era: g.warEra || 1 }));
  return true;
}

// The loop: real time drives galactic time; a slow moment catches up, but at most a second at once.
let last = performance.now(),
  owed = 0,
  lastSave = g.time,
  stepMs = 0,
  running = true,
  stepping = false;
async function loop() {
  if (!running || stepping) return;
  stepping = true;
  try {
    const now = performance.now();
    owed = Math.min(owed + (now - last) / 1000, 1);
    last = now;
    while (owed >= GTICK) {
      const a = performance.now();
      await war.step();
      stepMs = stepMs * 0.98 + (performance.now() - a) * 0.02;
      owed -= GTICK;
    }
    seats?.publish();
    link?.list();
    if (g.time - lastSave >= autosaveSeconds && writeSave()) lastSave = g.time;
  } catch (err) {
    console.error('step failed:', err?.stack || err);
  } finally {
    stepping = false;
  }
}
const timer = setInterval(loop, 1000 / 60);

// What the war map reads. Names are the game's own type names, read from the player's install.
function state() {
  const factions = {};
  for (const pl of g.players) factions[pl.faction] = { credits: Math.round(pl.credits || 0), tech: pl.tech || 0, planets: 0, fleets: 0 };
  const planets = g.planets
    .filter(p => !p.background)
    .map(p => {
      if (factions[p.owner]) factions[p.owner].planets++;
      return {
        i: p.index,
        name: p.name,
        owner: p.owner || null,
        pos: [Math.round(p.pos[0]), Math.round(p.pos[1])],
        station: p.spaceLevel || 0
      };
    });
  const fleets = g.fleets
    .filter(f => f.units.length)
    .map(f => {
      if (factions[f.owner]) factions[f.owner].fleets++;
      return { owner: f.owner, planet: f.planet, dest: f.dest ?? -1, moving: !!f.leg, units: f.units.length };
    });
  return {
    time: Math.round(g.time),
    speed: game.speed,
    stepMs: +stepMs.toFixed(2),
    factions,
    planets,
    fleets,
    zones: zones
      ? zones.list().map(z => ({ planet: z.p, attacker: z.attacker, defender: z.defender, left: Math.round(z.left), players: z.players }))
      : [],
    battles: game.battles.history.length,
    fought: seats?.battles?.on.size ?? 0, // by players, now
    dropped: seats?.battles?.dropped ?? 0 // messages of theirs over the limit
  };
}

const server = http.createServer((req, res) => {
  const url = urlOf(req);
  const send = (code, body) => {
    res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify(body));
  };
  if (url.pathname === '/health')
    return send(200, {
      ok: true,
      time: Math.round(g.time),
      stepMs: +stepMs.toFixed(2),
      zones: zones?.zones.size ?? 0,
      players: seats?.peers.size ?? 0,
      names: [...(seats?.online() || [])].map(id => g.warSeats[id]?.name || 'choosing a flagship'),
      room: playersPort ? room : null,
      playersPort: relay?.port ?? null,
      era: g.warEra || 1,
      relay: link && { state: link.state, why: link.why, slowed: link.slowed, direct: link.rtc ? link.direct : null },
      publishMs: +(seats?.stats.publishMs || 0).toFixed(1),
      bytesPerSecond: Object.values(seats?.session.rates() || {}).map(r => r.bytesPerSecond)
    });
  if (url.pathname === '/state') return send(200, state());
  // Saves and stops (the server listens on this computer only). Windows has no Ctrl-C for a
  // process in the background, so this is how a script stops it cleanly.
  // (a browser names the page a request comes from: no web page may stop the war)
  if (url.pathname === '/shutdown' && req.method === 'POST' && !req.headers.origin) {
    send(200, { stopping: true });
    return void shutdown();
  }
  send(404, { error: 'not found' });
});
server.listen(PORT, '127.0.0.1', () => {
  clearInterval(young);
  console.log(`galaxy server on http://localhost:${PORT}/state`);
});

async function shutdown() {
  if (!running) return;
  running = false;
  clearInterval(timer);
  while (stepping) await new Promise(r => setTimeout(r, 5));
  seats?.battles?.stop(); // (they are held again)
  let saved = writeSave();
  for (let i = 0; !saved && i < 300; i++) {
    await war.step();
    saved = writeSave();
  }
  console.log(saved ? 'war saved to ' + saveFile : 'could not save: the story scripts never became saveable');
  link?.close();
  seats?.session.close();
  await relay?.close();
  server.close();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
if (launched) {
  process.on('disconnect', shutdown);
  if (!process.connected) shutdown(); // it went while the galaxy was being made ready
}
