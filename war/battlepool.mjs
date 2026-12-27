// Galactic War fork (GPL-3.0-or-later): runs battles beside the galaxy, one process each (docs/galactic-war/PLAN.md §1,
// slice 2). A process each, as a battle's ids and random stream are module globals, which the galaxy uses too.
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { SMALL } from './tidy.mjs';

const WORKER = fileURLToPath(new URL('./battleworker.mjs', import.meta.url));

export class BattlePool {
  /**
   * `battles` is the galaxy's RunningBattles. Options: gameDir, mod, realtime (false: as fast as it goes, for tests),
   * limit (seconds of battle after which it is given up and goes back to being held), log.
   * For a hosted war's players: hear(entry, m) gets what the battle says besides (battleworker.mjs), entry.send(m) answers, ending(entry) runs before
   * a result goes to the galaxy, and
   * the battle's process stays `linger` milliseconds after its end, so that their pages see it.
   */
  constructor(
    battles,
    { gameDir, mod, realtime = true, limit = 3600, log = () => {}, hear = () => {}, ending = () => {}, linger = 0 } = {}
  ) {
    Object.assign(this, { battles, gameDir, mod, realtime, limit, log, hear, ending, linger });
    this.running = new Map(); // battle id -> { child, port, planet, done }
  }

  /** Starts the battle held at planet p. Returns its entry, whose `done` resolves to 'finished' or 'cancelled'; or null. */
  start(p) {
    const b = this.battles.start(p);
    if (!b) return null;
    const child = fork(WORKER, [], {
        stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
        windowsHide: true,
        execArgv: [...process.execArgv, ...SMALL]
      }),
      entry = { id: b.id, planet: p, child, port: 0, up: false, setup: b.setup, send: m => child.connected && child.send(m, () => {}) };
    entry.done = new Promise(resolve => {
      const end = how => {
        if (!this.running.delete(b.id)) return;
        if (how === 'finished' && this.linger) setTimeout(() => child.kill(), this.linger);
        else child.kill();
        resolve(how);
      };
      const drop = why => {
        if (!this.running.has(b.id)) return;
        this.log(`battle ${b.id} at planet ${p} given up: ${why}`);
        this.battles.cancel(b.id);
        end('cancelled');
      };
      entry.drop = drop;
      child.on('message', m => {
        if (m.k === 'up') Object.assign(entry, { port: m.port, up: true });
        else if (m.k === 'failed') drop(m.why);
        else if (m.k === 'over' && this.running.has(b.id)) {
          try {
            this.ending(entry);
            this.battles.finish(b.id, m.result);
          } catch (e) {
            this.log(`the result of battle ${b.id} failed: ${e?.stack || e}`);
          }
          end('finished');
        }
        try {
          this.hear(entry, m);
        } catch (e) {
          this.log(`battle ${b.id}: ${e?.stack || e}`);
        }
      });
      child.on('error', e => drop(e.message));
      child.on('exit', code => drop('its process ended (' + code + ')'));
    });
    this.running.set(b.id, entry);
    child.send({ k: 'fight', setup: b.setup, gameDir: this.gameDir, mod: this.mod, realtime: this.realtime, limit: this.limit });
    return entry;
  }

  stop() {
    for (const e of [...this.running.values()]) e.drop('the galaxy stopped');
  }
}
