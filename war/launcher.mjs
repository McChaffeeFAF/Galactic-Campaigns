// Galactic War fork (GPL-3.0-or-later): the launcher (DESIGN.md §6 decisions 294 and 304, docs/galactic-war/LAUNCHER.md).
//
//   node war/launcher.mjs [--data <folder>] [--relay <address>] [--test-relay] [--port 8400] [--no-open]
//
// A small page on the player's own computer, opened in their browser: host a war or go on with one, join somebody's from the list or
// by its code, or play alone. It starts what that needs and stops it again:
//   the game's files   ../server.mjs, from the player's own copy, at port + 1
//   a hosted war       server.mjs, at port + 2, which saves it; players come in at port + 3 and over the relay
// The browser keeps a player's seat in a war by the address of the game's page, so these ports stay the same from day to day.
//
// Everything it keeps is in "Galactic Campaigns" in the user's own folder: settings.json, and wars/<name>/ with each war's save.
// --test-relay runs a relay here too, to try two players on one computer.
//
// It listens on this computer only. As it starts programs, its page carries a key made anew each time, and nothing is done without it.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { execFile, fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { findInSteam, isGame, isMod } from './steam.mjs';
import { RELEASE, buildMark, modMark } from './version.mjs';
import { startRelayServer } from './relay.mjs';

/** Our relay, once there is one for everybody. */
const RELAY = 'https://galactic.46-225-213-245.sslip.io';
const WAR = 'GalacticConquest_Grand_Empire',
  LIST_FOR = 4000, // milliseconds the list is good for
  STOPPING = 90000; // how long a war may take to save itself

const here = fileURLToPath(new URL('.', import.meta.url)),
  has = k => process.argv.includes(k),
  arg = (k, d = null) => (has(k) ? process.argv[process.argv.indexOf(k) + 1] : d);
const PORT = +arg('--port', 8400),
  GAME_PORT = PORT + 1,
  WAR_PORT = PORT + 2,
  PLAYERS_PORT = PORT + 3,
  data = path.resolve(arg('--data', path.join(os.homedir(), 'Galactic Campaigns'))),
  warsDir = path.join(data, 'wars'),
  settingsFile = path.join(data, 'settings.json'),
  key = randomBytes(24).toString('hex');

const readJson = (file, or) => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return or;
  }
};
function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file + '.tmp', JSON.stringify(value, null, 2));
  fs.renameSync(file + '.tmp', file);
}
const line = (v, n, or = '') =>
  String(typeof v === 'string' ? v : '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, n) || or;
/** An address the game's page will talk to (net.js): encrypted, or on this computer. */
export function relayAddress(v) {
  let u;
  try {
    u = new URL(String(v || '').trim());
  } catch {
    return '';
  }
  const near = /^(localhost|127\.0\.0\.1)$/.test(u.hostname);
  return u.protocol === 'https:' || (u.protocol === 'http:' && near) ? u.origin : '';
}

const settings = { name: '', game: '', mod: '', relay: '', direct: true, ...readJson(settingsFile, {}) };
let testRelay = null,
  steam = { game: null, mod: null },
  marks = { build: buildMark(), mod: '' },
  files = null, // the game's files: { child, ok, why }
  hosting = null, // { id, title, locked, listed, child, state: 'starting' | 'on' | 'stopping' | 'failed', why, health }
  list = { at: 0, games: [], why: '' };

const relay = () =>
  testRelay ? `http://localhost:${testRelay.port}` : relayAddress(arg('--relay')) || relayAddress(settings.relay) || RELAY;
const folders = () => ({
  game: isGame(settings.game) ? settings.game : steam.game,
  mod: isMod(settings.mod) ? settings.mod : steam.mod
});

// ---- the programs ----

/** Starts one of ours, with the last of what it says kept for when it fails. */
function start(script, args, env = {}) {
  // (detached, for else Windows ends it at once with us, before it could save; it stops by itself when its channel to us closes)
  const child = fork(script, args, {
    execArgv: [...process.execArgv, '--import', new URL('./enginelibs.mjs', import.meta.url).href],
    detached: true,
    env: { ...process.env, ...env },
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    windowsHide: true
  });
  child.said = '';
  for (const out of [child.stdout, child.stderr]) out.on('data', d => (child.said = (child.said + d).slice(-4000)));
  child.over = new Promise(r => child.once('exit', r));
  child.once('error', e => (child.said += e.message));
  return child;
}
/** The line of what a program said that tells what went wrong. */
const complaint = child =>
  child.said
    .split('\n')
    .map(l => l.trim())
    .filter(l => /error|no game|not a |EADDRINUSE/i.test(l))
    .map(l => (/EADDRINUSE/.test(l) ? 'Another program is using its port. Is a second launcher open?' : l))
    .pop() || 'It stopped without saying why.';

const answers = async (port, at, ms = 2000) => {
  try {
    const r = await fetch(`http://127.0.0.1:${port}${at}`, { signal: AbortSignal.timeout(ms) });
    return r.ok ? await r.json() : null;
  } catch {
    return null;
  }
};

async function serveFiles() {
  const { game, mod } = folders();
  if (files) {
    const old = files.child;
    files = null;
    old.kill();
    await old.over;
  }
  marks.mod = modMark(mod);
  if (!game || !mod) return;
  const mine = (files = {
    ok: false,
    why: '',
    child: start(path.join(here, '..', 'server.mjs'), ['--port', String(GAME_PORT), '--mod', mod], { SWR_GAME: game })
  });
  mine.child.over.then(() => {
    if (files !== mine) return;
    mine.ok = false;
    mine.why = complaint(mine.child);
  });
  while (files === mine && !mine.ok && !mine.why) {
    mine.ok = !!(await answers(GAME_PORT, '/api/mounted')) && !mine.why;
    if (!mine.ok) await new Promise(r => setTimeout(r, 250));
  }
}

function wars() {
  let names = [];
  try {
    names = fs
      .readdirSync(warsDir, { withFileTypes: true })
      .filter(d => d.isDirectory())
      .map(d => d.name);
  } catch {}
  return names
    .map(id => ({
      id,
      info: readJson(path.join(warsDir, id, 'war.json'), null),
      last: readJson(path.join(warsDir, id, 'last.json'), null)
    }))
    .filter(w => w.info)
    .map(({ id, info, last }) => ({
      id,
      title: line(info.title, 48, id),
      locked: !!info.locked,
      slots: info.slots,
      listed: info.listed,
      last
    }))
    .sort((a, b) => String(b.last?.saved || b.id).localeCompare(String(a.last?.saved || a.id)));
}

function host({ war, title, password, open, slots, listed }) {
  if (hosting && hosting.state !== 'failed') throw new Error('You are hosting a war already.');
  const { game, mod } = folders();
  if (!game || !mod) throw new Error('The game or the Remake mod was not found: see Settings.');
  const word = line(password, 64),
    kept = war && wars().find(w => w.id === war);
  if (war && !kept) throw new Error('That war is not there any more.');
  if (kept?.locked && !word && !open) throw new Error('This war had a password. Type it again, or tick that it needs none.');
  const id = war || new Date().toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '-'),
    dir = path.join(warsDir, id),
    info = {
      title: line(title, 48, `${settings.name || 'My'} war`),
      slots: Math.max(1, Math.min(32, Math.round(+slots) || 12)),
      listed: !!listed,
      locked: !!word
    };
  const infoFile = path.join(dir, 'war.json'),
    before = readJson(infoFile, null);
  writeJson(infoFile, info);
  const args = [
    '--game',
    game,
    '--mod',
    mod,
    '--data',
    dir,
    '--port',
    WAR_PORT,
    '--players',
    PLAYERS_PORT,
    '--slots',
    info.slots,
    '--autosave',
    120
  ];
  if (relay()) args.push('--relay', relay(), ...(info.listed ? [] : ['--unlisted']), ...(settings.direct ? [] : ['--no-direct']));
  const child = start(path.join(here, 'server.mjs'), args.map(String), {
      WAR_PASSWORD: word,
      WAR_TITLE: info.title,
      WAR_HOST_NAME: settings.name
    }),
    mine = (hosting = { id, ...info, child, state: 'starting', why: '', health: null });
  child.over.then(() => {
    // (one that never came up, say because another launcher runs that war, has changed nothing)
    if (before && mine.state === 'starting') writeJson(infoFile, before);
    if (hosting !== mine) return;
    if (mine.state === 'stopping') hosting = null;
    else Object.assign(mine, { state: 'failed', why: complaint(child), health: null });
  });
  (async () => {
    while (hosting === mine && mine.state !== 'failed') {
      const h = await answers(WAR_PORT, '/health');
      if (h?.room) {
        mine.health = h;
        if (mine.state === 'starting') mine.state = 'on';
      }
      await new Promise(r => setTimeout(r, 1000));
    }
  })();
}

/** Has the war saved and stopped. */
async function stop() {
  const mine = hosting;
  if (!mine) return;
  if (mine.state === 'failed') return void (hosting = null);
  mine.state = 'stopping';
  // (it saves itself when its channel to us closes, also when we are gone)
  if (mine.child.connected) mine.child.disconnect();
  const timer = setTimeout(() => mine.child.kill(), STOPPING);
  await mine.child.over;
  clearTimeout(timer);
}

async function games() {
  const at = relay();
  if (!at) return { games: [], why: '' };
  if (Date.now() - list.at < LIST_FOR && list.from === at) return list;
  let found = [],
    why = '';
  try {
    const r = await fetch(at + '/lobbies', { signal: AbortSignal.timeout(6000) });
    if (!r.ok) throw new Error();
    found = await r.json();
    if (!Array.isArray(found)) throw new Error();
  } catch {
    found = [];
    why = 'The list of wars could not be reached.';
  }
  const ours = hosting?.health?.room;
  return (list = {
    at: Date.now(),
    from: at,
    why,
    games: found
      .filter(g => /^[A-Za-z0-9_-]{6,32}$/.test(g?.id || ''))
      .slice(0, 200)
      .map(g => ({
        id: g.id,
        name: line(g.name, 48, 'A galactic war'),
        host: line(g.host, 24, 'Player'),
        players: +g.players || 0,
        slots: +g.slots || 0,
        era: +g.era || 1,
        locked: !!g.locked,
        mine: g.id === ours,
        differs: g.version !== marks.build ? 'game' : g.mod !== marks.mod ? 'mod' : ''
      }))
  });
}

function state() {
  const { game, mod } = folders(),
    h = hosting?.health;
  return {
    name: settings.name,
    data,
    game,
    mod,
    given: { game: settings.game, mod: settings.mod },
    relay: { on: !!relay(), address: relay(), given: settings.relay, direct: settings.direct, test: !!testRelay },
    marks,
    release: RELEASE,
    files: files && { ok: files.ok, why: files.why },
    page: `http://localhost:${GAME_PORT}/play.html?mode=galactic&campaign=${WAR}&war&autostart`,
    players: `http://localhost:${PLAYERS_PORT}`,
    wars: wars(),
    hosting: hosting && {
      id: hosting.id,
      title: hosting.title,
      locked: hosting.locked,
      listed: hosting.listed,
      slots: hosting.slots,
      state: hosting.state,
      why: hosting.why,
      room: h?.room || null,
      names: h?.names || [],
      era: h?.era || null,
      relay: h?.relay || null
    }
  };
}

async function change(s) {
  const before = folders();
  if (typeof s.name === 'string') settings.name = line(s.name, 24);
  for (const [k, ok, what] of [
    ['game', isGame, 'The game (its folders GameData and corruption) is not in that folder.'],
    ['mod', isMod, 'The Remake mod (its Data folder) is not in that folder.']
  ])
    if (typeof s[k] === 'string') {
      const dir = line(s[k], 400).replace(/^"|"$/g, '');
      if (dir && !ok(dir)) throw new Error(what);
      settings[k] = dir;
    }
  if (typeof s.relay === 'string') {
    if (s.relay.trim() && !relayAddress(s.relay)) throw new Error('A relay’s address begins with https://');
    settings.relay = relayAddress(s.relay);
  }
  if (typeof s.direct === 'boolean') settings.direct = s.direct;
  writeJson(settingsFile, settings);
  const after = folders();
  if (after.game !== before.game || after.mod !== before.mod) serveFiles();
}

// ---- its own page ----

const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8' };
const HOSTS = new Set([`localhost:${PORT}`, `127.0.0.1:${PORT}`]);

async function body(req) {
  let text = '';
  for await (const d of req) if ((text += d).length > 20000) throw new Error('too long');
  const v = text ? JSON.parse(text) : {};
  if (!v || typeof v !== 'object') throw new Error('not understood');
  return v;
}
const server = http.createServer(async (req, res) => {
  const send = (code, what, type = 'application/json') => {
    res.writeHead(code, {
      'content-type': type,
      'cache-control': 'no-store',
      'x-frame-options': 'DENY',
      'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'; form-action 'self'; base-uri 'none'"
    });
    res.end(typeof what === 'string' ? what : JSON.stringify(what));
  };
  try {
    // (a name some other site points at this computer is not ours)
    if (!HOSTS.has(req.headers.host)) return send(403, { error: 'forbidden' });
    const at = req.url.split('?')[0];
    if (at === '/hello') return send(200, { launcher: 'galactic-campaigns' });
    if (!at.startsWith('/api/')) {
      const file = { '/': 'index.html', '/launcher.css': 'launcher.css', '/launcher.js': 'launcher.js' }[at];
      if (!file) return send(404, { error: 'not found' });
      return send(200, fs.readFileSync(path.join(here, 'launcher', file), 'utf8').replace('%KEY%', key), TYPES[path.extname(file)]);
    }
    if (req.headers['x-launcher-key'] !== key) return send(403, { error: 'This page is from an earlier start. Reload it.' });
    if (at === '/api/state') return send(200, state());
    if (at === '/api/games') return send(200, await games());
    if (req.method !== 'POST') return send(405, { error: 'not here' });
    const b = await body(req);
    if (at === '/api/settings') await change(b);
    else if (at === '/api/host') host(b);
    else if (at === '/api/stop') await stop();
    else if (at === '/api/quit') {
      send(200, {});
      return void quit();
    } else return send(404, { error: 'not found' });
    send(200, state());
  } catch (e) {
    send(400, { error: e.message });
  }
});

let quitting = false;
async function quit() {
  if (quitting) return;
  quitting = true;
  if (hosting && hosting.state !== 'failed') console.log('Saving the war...');
  await stop();
  files?.child.kill();
  await testRelay?.close();
  process.exit(0);
}
for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, quit);

function open(url) {
  if (has('--no-open')) return;
  const [program, ...args] = { win32: ['explorer.exe'], darwin: ['open'] }[process.platform] || ['xdg-open'];
  execFile(program, [...args, url], () => {});
}

server.once('error', async e => {
  const url = `http://localhost:${PORT}/`;
  if (e.code === 'EADDRINUSE' && (await answers(PORT, '/hello'))?.launcher) {
    console.log('The launcher is open already: ' + url);
    open(url);
  } else
    console.error(
      e.code === 'EADDRINUSE' ? `Another program is using port ${PORT}. Start the launcher with --port and another number.` : e.message
    );
  process.exitCode = 1;
});
server.listen(PORT, '127.0.0.1', async () => {
  if (has('--test-relay')) testRelay = await startRelayServer({ port: +arg('--relay-port', 8790) });
  steam = findInSteam();
  serveFiles();
  const url = `http://localhost:${PORT}/`;
  console.log(`Galactic Campaigns: ${url}\nLeave this window open while you play. Closing it saves and stops a war you host.`);
  open(url);
});
