// Galactic War fork (GPL-3.0-or-later): one battle in a process of its own (war/battlepool.mjs starts it).
import { loadEngine, gamePath } from './headless.mjs';
import { hostBattle } from './battlehost.mjs';

const tell = m => new Promise(resolve => process.send(m, resolve));
process.on('disconnect', () => process.exit(0));
process.once('message', async m => {
  try {
    await loadEngine(gamePath(m.gameDir), m.mod);
    let result = null;
    const host = await hostBattle(m.setup, { port: 0, realtime: m.realtime, log() {}, onResult: r => (result = r) });
    await tell({ k: 'up', port: host.port });
    while (!result) {
      if (host.world.time > m.limit) throw new Error(`no winner after ${m.limit} s`);
      if (m.realtime) await new Promise(r => setTimeout(r, 250));
      else {
        host.step(30);
        await new Promise(r => setImmediate(r));
      }
    }
    await tell({ k: 'over', result });
  } catch (e) {
    await tell({ k: 'failed', why: String(e?.stack || e) });
  }
});
