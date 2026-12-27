// Galactic War fork (GPL-3.0-or-later): what must be the same on every computer in a hosted war (LAUNCHER.md): our code and the
// mod's data. Each is known by a short mark made from the files themselves, so nobody has to keep a number up to date.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const repo = fileURLToPath(new URL('..', import.meta.url));

function* files(dir) {
  let list;
  try {
    list = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const f of list) {
    const at = path.join(dir, f.name);
    if (f.isDirectory()) yield* files(at);
    else yield at;
  }
}
/** What the players' version is called: the launcher shows it. The mark below tells two builds apart. */
export const RELEASE = 'Alpha 1';

const mark = lines => createHash('sha256').update(lines.sort().join('\n')).digest('hex').slice(0, 8);
const nameIn = (dir, f) => path.relative(dir, f).replace(/\\/g, '/').toLowerCase();

let build = null;
/** Of the code that runs the war and draws it. Line ends don't count: a download may have either kind. */
export function buildMark() {
  if (build) return build;
  const code = [...files(path.join(repo, 'public', 'js')), ...files(path.join(repo, 'war'))].filter(f => /\.m?js$/.test(f));
  return (build = mark(
    code.map(f => nameIn(repo, f) + ' ' + createHash('sha256').update(fs.readFileSync(f, 'latin1').replace(/\r\n/g, '\n')).digest('hex'))
  ));
}

/** Of a mod's rules: its data files' names and sizes, and its packed files'. Textures and sounds may differ. '' without a mod. */
export function modMark(mod) {
  if (!mod) return '';
  const lines = [...files(mod)].filter(f => /\.(xml|lua|meg)$/i.test(f)).map(f => nameIn(mod, f) + ' ' + fs.statSync(f).size);
  return lines.length ? mark(lines) : '';
}
