// Galactic War fork (GPL-3.0-or-later): finds the player's own copy of the game and of the Remake mod in Steam's folders (launcher.mjs).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

export const GAME_ID = '32470',
  REMAKE = '3372762649';

/** Where Steam itself is. */
function steamRoots() {
  const home = os.homedir(),
    out = [];
  if (process.platform === 'win32') {
    try {
      const said = execFileSync('reg', ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath'], { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }); // prettier-ignore
      const at = /REG_SZ\s+(.+?)\s*$/m.exec(said)?.[1];
      if (at) out.push(path.normalize(at));
    } catch {}
    out.push('C:\\Program Files (x86)\\Steam');
  } else if (process.platform === 'darwin') out.push(path.join(home, 'Library/Application Support/Steam'));
  else out.push(path.join(home, '.steam/steam'), path.join(home, '.local/share/Steam'));
  return out;
}

/** The library folders Steam keeps a list of. */
export function libraries(roots = steamRoots()) {
  const out = [];
  for (const root of roots) {
    out.push(root);
    try {
      const text = fs.readFileSync(path.join(root, 'steamapps', 'libraryfolders.vdf'), 'utf8');
      for (const m of text.matchAll(/"path"\s+"((?:[^"\\]|\\.)*)"/g)) out.push(path.normalize(m[1].replace(/\\(.)/g, '$1')));
    } catch {}
  }
  const seen = new Set();
  return out.filter(p => !seen.has(p.toLowerCase()) && seen.add(p.toLowerCase()));
}

export const isGame = dir => !!dir && fs.existsSync(path.join(dir, 'GameData')) && fs.existsSync(path.join(dir, 'corruption'));
export const isMod = dir => !!dir && fs.existsSync(path.join(dir, 'Data', 'megafiles.xml'));

/** { game, mod }: each a folder, or null when it isn't there. */
export function findInSteam(libs = libraries()) {
  const first = (test, ...at) => libs.map(l => path.join(l, 'steamapps', ...at)).find(test) || null;
  return {
    game: first(isGame, 'common', 'Star Wars Empire at War'),
    mod: first(isMod, 'workshop', 'content', GAME_ID, REMAKE)
  };
}
