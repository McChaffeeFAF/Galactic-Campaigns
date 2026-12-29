// Galactic War fork (GPL-3.0-or-later): every portrait a commander can pick has its picture in the repository (decision 351): the first
// release went out without them, because they were never added to it.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { portraitsFor, stockRef, stockUrl } from '../public/js/game/war/portraits.js';

const root = new URL('../', import.meta.url),
  names = portraitsFor('').flatMap(s => s.names);
assert.ok(names.length > 0);
for (const n of names) {
  const head = readFileSync(new URL('public/' + stockUrl(stockRef(n)), root)).subarray(0, 12);
  assert.ok(head.toString('latin1', 0, 4) === 'RIFF' && head.toString('latin1', 8) === 'WEBP', `${n} is a WebP picture`);
}
assert.deepEqual(readdirSync(new URL('public/portraits/', root)).sort(), names.map(n => n + '.webp').sort(), 'and none lies there unused');
// (in a download there is no repository to ask)
if (existsSync(new URL('.git', root))) {
  const kept = execFileSync('git', ['ls-files', 'public/portraits'], { cwd: root, encoding: 'utf8', windowsHide: true })
    .split('\n')
    .filter(Boolean);
  assert.equal(kept.length, names.length, 'all of them are in the repository');
}
console.log(`PASS: ${names.length} portraits`);
