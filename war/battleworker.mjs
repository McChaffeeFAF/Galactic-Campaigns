// Galactic War fork (GPL-3.0-or-later): one battle in a process of its own (war/battlepool.mjs starts it).
import { loadEngine, gamePath } from './headless.mjs';
import { hostBattle } from './battlehost.mjs';
import { WireSession } from './battlewire.mjs';
import { tidy } from './tidy.mjs';

const tell = m => new Promise(resolve => process.send(m, resolve));
process.on('disconnect', () => process.exit(0));
// A hosted war's battle (its set-up has seats): the war passes on what the players say, and seats them.
//   pace { n }   in { peer, m }   seat { peer, id, name, faction, n, watch }   gone { peer }   arrive { id, units, kit }   leave { id }
// and hears  out { peer, m }   seated { peer, id, ok, n }   arrived { id, ok }   stays { id }   left { id, gone, lost, stay }
//   going { ids } (whose fleets are on their way out now)   fallen { nids } (the ships lost so far)
//   held { factions, nids } (a beaten side: these ships of its stay in orbit, and who comes later; then  orbit { faction, n }  is how many)
let host = null,
  rush = false; // (tests: the rest of a battle as fast as it goes)
const early = [],
  session = new WireSession((peer, m) => process.send({ k: 'out', peer, m }));
function hear(m) {
  if (!host) return early.push(m);
  const { seating } = host;
  if (m.k === 'rush') rush = true;
  if (m.k === 'pace') host.setPace(m.n);
  if (m.k === 'in') session.receive(m.peer, m.m);
  else if (m.k === 'gone') {
    session.lost(m.peer);
    seating.unseat(m.peer);
  } else if (m.k === 'seat') {
    session.join(m.peer, m.name);
    const ok = m.watch ? seating.watch(m.peer, m.name) : seating.seat(m.peer, m.id, m);
    if (!ok) session.lost(m.peer);
    tell({ k: 'seated', peer: m.peer, id: m.id, ok, n: m.n });
  } else if (m.k === 'arrive') tell({ k: 'arrived', id: m.id, ok: seating.arrive(m.id, m.units, m.kit) });
  else if (m.k === 'reinforce') {
    const late = !seating.ready(); // (a side is just jumping out: they ask again)
    const ok = !late && (!m.part || seating.open(m.faction, m.part)) && (!m.units.length || seating.reinforce(m.faction, m.units));
    tell({ k: 'reinforced', faction: m.faction, ok, late, part: ok && m.part });
  } else if (m.k === 'orbit') seating.orbit(m.faction, m.n);
  else if (m.k === 'leave' && !seating.leave(m.id) && !seating.leaving.has(m.id)) tell({ k: 'stays', id: m.id }); // (nothing to take out)
}
process.once('message', async m => {
  const seats = !!m.setup.campaign?.warControls;
  process.on('message', x => {
    try {
      if (seats) hear(x);
    } catch (e) {
      console.error(e);
    }
  });
  try {
    await loadEngine(gamePath(m.gameDir), m.mod);
    tidy();
    let result = null;
    host = await hostBattle(m.setup, {
      port: 0,
      realtime: m.realtime,
      log() {},
      onResult: r => (result = r),
      ...(seats
        ? {
            session,
            onLeft: out => tell({ k: 'left', ...out }),
            onGoing: ids => tell({ k: 'going', ids }),
            onFallen: nids => tell({ k: 'fallen', nids }),
            onHeld: out => tell({ k: 'held', ...out })
          }
        : {})
    });
    tidy();
    for (const x of early.splice(0)) hear(x);
    await tell({ k: 'up', port: host.port });
    // (the battle's scripts start in its first seconds, and leave as much again)
    if (m.realtime) setTimeout(tidy, 4000).unref();
    while (!result) {
      if (host.world.time > m.limit) throw new Error(`no winner after ${m.limit} s`);
      if (m.realtime && !rush) await new Promise(r => setTimeout(r, 250));
      else {
        host.step(30);
        await new Promise(r => setImmediate(r));
      }
    }
    // (nobody would hear of them otherwise)
    const errors = host.stats().scriptErrors;
    if (errors.length) console.error('scripts of a battle failed:', errors.slice(0, 5));
    await tell({ k: 'over', result });
  } catch (e) {
    await tell({ k: 'failed', why: String(e?.stack || e) });
  }
});
