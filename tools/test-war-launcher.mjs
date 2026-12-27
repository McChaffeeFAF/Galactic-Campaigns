// Galactic War fork (GPL-3.0-or-later): the launcher (war/launcher.mjs): finding Steam's folders, and that only its own page may tell it
// anything. Needs no game; hosting a war through it is tried by hand (LAUNCHER.md).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { findInSteam, libraries, REMAKE } from '../war/steam.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gc-launcher-')),
  make = (...p) => fs.mkdirSync(path.join(dir, ...p), { recursive: true });

// ---- Steam's folders: the game in one library, the mod in another ----
make('steam', 'steamapps');
make('second library', 'steamapps', 'common', 'Star Wars Empire at War', 'GameData');
make('second library', 'steamapps', 'common', 'Star Wars Empire at War', 'corruption');
make('steam', 'steamapps', 'workshop', 'content', '32470', REMAKE, 'Data');
const mod = path.join(dir, 'steam', 'steamapps', 'workshop', 'content', '32470', REMAKE);
fs.writeFileSync(path.join(mod, 'Data', 'megafiles.xml'), '');
fs.writeFileSync(
  path.join(dir, 'steam', 'steamapps', 'libraryfolders.vdf'),
  `"libraryfolders"\n{\n\t"0"\n\t{\n\t\t"path"\t\t${JSON.stringify(path.join(dir, 'steam'))}\n\t}\n\t"1"\n\t{\n\t\t"path"\t\t${JSON.stringify(path.join(dir, 'second library'))}\n\t}\n}\n`
);
const libs = libraries([path.join(dir, 'steam')]);
assert.equal(libs.length, 2, 'each library once');
assert.deepEqual(findInSteam(libs), { game: path.join(dir, 'second library', 'steamapps', 'common', 'Star Wars Empire at War'), mod });
assert.deepEqual(findInSteam([path.join(dir, 'nowhere')]), { game: null, mod: null });

// ---- the launcher itself ----
const port = 20000 + Math.floor(Math.random() * 20000),
  data = path.join(dir, 'data'),
  child = fork(fileURLToPath(new URL('../war/launcher.mjs', import.meta.url)), ['--no-open', '--port', String(port), '--data', data], {
    stdio: ['ignore', 'pipe', 'inherit', 'ipc']
  });
await new Promise(r => child.stdout.once('data', r));
const ask = (at, { method = 'GET', headers = {}, body } = {}) =>
  new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: at, method, headers: { host: `localhost:${port}`, ...headers } }, res => {
      let text = '';
      res.on('data', d => (text += d)).on('end', () => resolve({ status: res.statusCode, text, json: () => JSON.parse(text) }));
    });
    req.on('error', reject).end(body && JSON.stringify(body));
  });
try {
  const page = await ask('/');
  assert.equal(page.status, 200);
  const key = /launcher-key" content="([0-9a-f]{48})"/.exec(page.text)[1],
    mine = { 'x-launcher-key': key },
    post = (at, body) => ask(at, { method: 'POST', headers: mine, body });
  assert.equal((await ask('/', { headers: { host: `evil.example:${port}` } })).status, 403, 'another name for this computer');
  assert.equal((await ask('/api/state')).status, 403, 'no key');
  assert.equal((await ask('/api/quit', { method: 'POST', headers: { 'x-launcher-key': 'x' } })).status, 403, 'a wrong key');
  assert.equal((await ask('/api/host', { headers: mine })).status, 405, 'only when told to');
  for (const at of ['/../steam.mjs', '/launcher.mjs', '/%2e%2e/steam.mjs']) assert.equal((await ask(at)).status, 404);
  assert.equal((await ask('/launcher.js')).status, 200);

  let s = (await ask('/api/state', { headers: mine })).json();
  assert.match(s.relay.address, /^https:/, 'our relay, until another is given');
  assert.ok(!s.relay.given);
  assert.deepEqual(s.wars, []);
  s = (await post('/api/settings', { name: ' Ann\n ', relay: 'https://relay.example/x' })).json();
  assert.equal(s.name, 'Ann');
  assert.equal(s.relay.address, 'https://relay.example');
  for (const bad of [{ relay: 'http://relay.example' }, { relay: 'javascript:1' }, { game: dir }, { mod: dir }])
    assert.equal((await post('/api/settings', bad)).status, 400, JSON.stringify(bad));
  assert.equal((await post('/api/host', { war: '../..', title: 'x' })).status, 400, 'a war is one of its own');
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(data, 'settings.json'), 'utf8')).relay, 'https://relay.example');
  // a war that had a password isn't opened without one by mistake
  const war = path.join(data, 'wars', '20260101-000000');
  fs.mkdirSync(war, { recursive: true });
  fs.writeFileSync(path.join(war, 'war.json'), JSON.stringify({ title: 'Old', slots: 4, listed: true, locked: true }));
  s = (await ask('/api/state', { headers: mine })).json();
  assert.equal(s.wars[0].locked, true);
  if (s.game && s.mod) assert.match((await post('/api/host', { war: s.wars[0].id, title: 'Old' })).text, /had a password/);
  await post('/api/quit', {});
  assert.equal(await new Promise(r => (child.exitCode === null ? child.once('exit', r) : r(child.exitCode))), 0);
} finally {
  child.kill();
}
fs.rmSync(dir, { recursive: true, force: true });
console.log('launcher: ok');
process.exit(0);
