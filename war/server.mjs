// Galactic War fork (GPL-3.0-or-later): the always-on galaxy server (DESIGN.md §3, option A).
//
// Runs the war in real time, saves it now and then, and answers what the war map needs:
//   GET /health   is it up, and how far the galaxy has got
//   GET /state    planets, fleets, factions and conflict zones, as JSON
//   POST /shutdown save the war and stop
//
//   node war/server.mjs --mod <Remake folder> [--game <EaW folder>] [--port 8376]
//        [--data <folder for saves>] [--campaign GalacticConquest_Grand_Empire] [--speed 1] [--fresh]
//
// Saves hold the mod's data, so they go in a folder outside the repo (default: "Galactic War Data"
// next to it). The newest save is picked up on start unless --fresh is given.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bootWar, WAR_CAMPAIGN } from './headless.mjs';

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
let restore = null;
if (!process.argv.includes('--fresh') && fs.existsSync(saveFile)) {
  restore = JSON.parse(fs.readFileSync(saveFile, 'utf8'));
  console.log('restoring the war from', saveFile, 'saved', restore.saved);
}
const t0 = performance.now();
const war = await bootWar({ ...opts, restore });
const { game, galaxy: g, GTICK, zones } = war;
game.speed = speed;
console.log(`galaxy up in ${((performance.now() - t0) / 1000).toFixed(1)} s: ${war.sides.length} factions, t=${Math.round(g.time)}s`);

function writeSave() {
  const s = war.save();
  if (!s) return false;
  const tmp = saveFile + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(s));
  fs.renameSync(tmp, saveFile);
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
    battles: game.battles.history.length
  };
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const send = (code, body) => {
    res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify(body));
  };
  if (url.pathname === '/health')
    return send(200, { ok: true, time: Math.round(g.time), stepMs: +stepMs.toFixed(2), zones: zones?.zones.size ?? 0 });
  if (url.pathname === '/state') return send(200, state());
  // Saves and stops (the server listens on this computer only). Windows has no Ctrl-C for a
  // process in the background, so this is how a script stops it cleanly.
  if (url.pathname === '/shutdown' && req.method === 'POST') {
    send(200, { stopping: true });
    return void shutdown();
  }
  send(404, { error: 'not found' });
});
server.listen(PORT, '127.0.0.1', () => console.log(`galaxy server on http://localhost:${PORT}/state`));

async function shutdown() {
  if (!running) return;
  running = false;
  clearInterval(timer);
  while (stepping) await new Promise(r => setTimeout(r, 5));
  let saved = writeSave();
  for (let i = 0; !saved && i < 300; i++) {
    await war.step();
    saved = writeSave();
  }
  console.log(saved ? 'war saved to ' + saveFile : 'could not save: the story scripts never became saveable');
  server.close();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
