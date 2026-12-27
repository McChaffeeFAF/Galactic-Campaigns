// Galactic War fork (GPL-3.0-or-later): the list of ships in a war battle (public/js/game/war/rosterlist.js, roster.js): who is told
// what, what is listed for whom, and that nothing of what an enemy keeps in reserve is among it. Without a browser and without ports;
// the key (hold for the list, tap for its other work) with a page that is only pretended.
//
//   SWR_TEST_MOD=<mod> node tools/test-war-roster.mjs
import assert from 'node:assert/strict';
import { gamePath, loadEngine } from '../war/headless.mjs';

const mod = process.env.SWR_TEST_MOD;
if (!mod) {
  console.log('PASS: war roster (skipped: no SWR_TEST_MOD)');
  process.exit(0);
}
const { db } = await loadEngine(gamePath(), mod);
const { rosterModel, rosterLines, marksOf, noteLoss, ownTally } = await import('../public/js/game/war/rosterlist.js');
const { battleTally } = await import('../public/js/game/war/battletally.js');
const { Seating } = await import('../war/battleseating.mjs');
const { tellKill } = await import('../public/js/game/war/netkills.js');
const { ACTIONS, keysOf } = await import('../public/js/game/keybinds.js');
const T = n => db.type(n),
  [ship, cruiser, wing, hidden, seen] = ['Star_Destroyer', 'Victory_Destroyer', 'X_Wing', 'MC75_Cruiser_RA', 'Nebulon_B_Frigate'].map(T);
assert(ship && cruiser && wing && hidden && seen);

// ---- a battle: two players and the computer on one side, an enemy with ships nobody has seen ----------------------------------------
const teams = [{}, {}],
  player = (id, team, o = {}) => ({
    id,
    team: teams[team],
    factionName: team ? 'Rebel' : 'Empire',
    reinforcements: [],
    stats: { killed: 0 },
    ...o
  }),
  pool = (types, o = []) => ({ reinforcements: [...types], aiPool: types.map((type, i) => ({ type, ...o[i] })) }),
  me = player(0, 0, { human: true, name: 'Me', ...pool([cruiser, cruiser]) }),
  ai = player(1, 0, { name: 'AI', ...pool([ship]) }),
  foe = player(2, 1, { name: 'Foe', stats: { killed: 7 }, ...pool([hidden, hidden, hidden], [{ lead: true }]) }),
  ada = player(3, 0, { human: true, name: 'Ada', stats: { killed: 4 }, ...pool([ship, cruiser], [{ lead: true }]), warHold: { at: 0 } });
for (const t of [0, 1]) teams[t].players = [me, ai, foe, ada].filter(p => p.team === teams[t]);
let n = 0;
const u = (p, type, o = {}) => ({ id: ++n, player: p, type, maxSpeed: 40, health: 100, maxHealth: 100, ...o }),
  flight = { type: wing },
  mine = u(me, ship, { warHero: true, health: 50 }),
  scout = u(ada, cruiser, { warScout: true }),
  w = {
    time: 10,
    teams,
    players: [me, ai, foe, ada],
    squads: [],
    units: [
      mine,
      u(me, cruiser),
      u(me, cruiser, { hyper: { t: 1 } }),
      u(me, wing, { squad: flight }),
      u(me, wing, { squad: flight }),
      u(me, cruiser, { dead: true }),
      scout,
      u(ai, cruiser),
      u(ai, cruiser),
      u(foe, seen),
      u(foe, seen, { cloaked: true })
    ]
  };
const frozen = JSON.stringify(w.units.map(x => [x.id, Object.keys(x)])),
  types = m => JSON.stringify(m, (k, v) => (v && v.name && typeof v.str === 'function' ? v.name : v));

const rows = battleTally(w),
  marks = marksOf(w, teams[0], { lost: new Map([[3, 2]]) }),
  look = (o = {}) => rosterModel({ w, rows, viewer: me, marks, me: mine, ...o });
{
  // (what the host sends of a side)
  const a = marks.find(m => m.pid === 3);
  assert.deepEqual(
    marks.map(m => m.pid),
    [0, 1, 3],
    'only its own players'
  );
  assert.deepEqual([a.name, a.lead, a.at, a.lost], ['Ada', ship.name, scout.id, 2]);
  assert(marks.find(m => m.pid === 1).computer);
  assert(!types(marks).includes(hidden.name));
}
{
  const { sides } = look(),
    [own, other] = sides;
  assert.equal(sides.length, 2);
  assert(own.mine && !other.mine);
  assert.deepEqual(
    own.owners.map(o => [o.kind, o.name]),
    [
      ['me', 'Me'],
      ['player', 'Ada'],
      ['computer', '']
    ],
    'the player’s own, then the others, then the computer’s'
  );
  const told = rows[own.team];
  assert.deepEqual(
    [own.ships, own.squads, own.coming],
    [told.ships, told.squads, told.coming],
    'the line at the top and the list say the same'
  );
  const [m, a, c] = own.owners,
    line = l => [l.type.name, l.n, l.marks.join(), l.state];
  assert.deepEqual(m.here.map(line), [
    [ship.name, 1, 'flagship,you', ''],
    [cruiser.name, 1, '', ''],
    [wing.name, 1, '', '']
  ]);
  assert.deepEqual(m.here[0].health, [0.5]);
  assert.deepEqual(m.coming.map(line).sort(), [
    [cruiser.name, 1, '', 'arriving'],
    [cruiser.name, 2, '', 'reserve']
  ]);
  assert.deepEqual(a.here.map(line), [[cruiser.name, 1, 'scout', '']]);
  assert.equal(a.coming[0].marks[0], 'flagship');
  assert.deepEqual([a.lost, a.killed], [2, 4]);
  assert.deepEqual(c.here.map(line), [[cruiser.name, 2, '', '']]);
  // the enemy: the tally's numbers and nothing more
  assert.deepEqual([other.ships, other.coming, other.owners, other.here], [2, 3, undefined, undefined]);
  assert(!types(sides).includes(hidden.name) && !types(sides).includes(seen.name), 'no type of theirs, in reserve or not');
  assert.equal(
    rosterModel({ w, rows: null, viewer: me, marks }).sides.length,
    1,
    'a side the tally doesn’t speak of is not spoken of here either'
  );
}
{
  // who only watches: the field, less what is cloaked; of reserves the number
  const { sides } = look({ watching: true, marks: [] });
  assert.equal(sides.length, 2);
  assert.deepEqual(
    sides[1].here.map(l => [l.type.name, l.n]),
    [[seen.name, 1]]
  );
  assert(!types(sides).includes(hidden.name) && sides.every(s => !s.owners));
}
{
  // a fleet that is leaving takes what waits outside with it
  const left = marks.map(m => (m.pid === 3 ? { ...m, go: true } : m));
  assert.equal(look({ marks: left }).sides[0].owners[1].coming.length, 0);
}
{
  // in a battle on the page itself, with fog: only what is in sight, and not that more would come
  const fog = Object.assign(Object.create(w), { fog: true, canSee: (p, e) => e.player === p || !e.cloaked }),
    r = ownTally(fog, me);
  assert.deepEqual([r[1].ships, r[1].coming], [1, 0]);
  assert.equal(ownTally(w, me)[1].coming, 3);
}
assert.equal(JSON.stringify(w.units.map(x => [x.id, Object.keys(x)])), frozen, 'nothing in the battle was changed');

// ---- the line ----------------------------------------------------------------------------------------------------------------------
{
  const side = i => ['Empire', 'Rebels'][i],
    [long, , short] = rosterLines(rows, 0, side);
  assert.deepEqual(long, [
    [true, 'Your side 5 ships, 1 craft, 6 to come'],
    [false, 'Rebels 2 ships, 3 to come']
  ]);
  assert.deepEqual(
    short.map(x => x[1]),
    ['5 (+6)', '2 (+3)']
  );
  const last = [rows[0], { ships: 0, squads: 0, coming: 0, built: 1, names: ['the station'] }];
  assert.match(rosterLines(last, 0, side)[0][1][1], /^Destroy the station to win$/);
  assert.deepEqual(rosterLines(null, 0, side), []);
}

// ---- who has lost how many, though nobody listens --------------------------------------------------------------------------------------
{
  const net = { game: { setup: { warBattle: true, campaign: {} } }, peers: new Map() },
    lost = new Map();
  for (const x of [mine, u(me, wing, { squad: flight }), u(me, ship, { maxSpeed: 0, isStation: true }), scout]) {
    tellKill(net, x);
    noteLoss(lost, x);
  }
  assert.deepEqual(
    [...lost],
    [
      [0, 1],
      [3, 1]
    ],
    'ships, not craft or stations'
  );
  assert.deepEqual([...net.warLost], [...lost]);
}

// ---- the host tells each side its own, and only when it changed ------------------------------------------------------------------------
{
  const sent = [],
    setup = { players: [{ peers: [1], name: 'Me' }, {}, { peers: [2], name: 'Foe' }, { peers: [], name: 'Ada <b>' }] },
    host = Object.assign(Object.create(Seating.prototype), {
      w,
      game: { setup },
      cb: { warControls: [{ seats: { me: 0, ada: 3 } }, { seats: { foe: 2 } }] },
      net: { peers: new Map([[1, {}]]), warLost: new Map() },
      session: { send: (to, m) => sent.push([to, m]) },
      leaving: new Map(),
      watchers: new Set([9])
    }),
    tell = () => {
      sent.length = 0;
      w.time += 1;
      host.tellRoster();
      return sent.map(([to]) => to);
    };
  assert.deepEqual(tell(), [1, 2], 'both sides’ players, not who watches');
  const text = to => JSON.stringify(sent.filter(s => s[0] === to));
  assert(!text(1).includes(hidden.name) && !text(1).includes('Foe') && text(1).includes('Ada <b>'));
  assert(!text(2).includes('Ada') && text(2).includes(hidden.name), 'the enemy hears of their own');
  assert.deepEqual(tell(), [], 'nothing new, nothing sent');
  host.net.peers.set(2, {});
  assert.deepEqual(tell(), [2], 'again when their page is ready');
  host.net.warLost.set(3, 1);
  assert.deepEqual(tell(), [1], 'a loss is told to its own side');
  delete ada.warHold;
  host.leaving.set('ada', { pid: 3 });
  assert.deepEqual(tell(), [1]);
  assert(sent[0][1].list.find(m => m.pid === 3).go);
}

// ---- the key: held for the list, tapped for what it does otherwise ----------------------------------------------------------------------
{
  assert(ACTIONS.some(a => a.id === 'WAR_ROSTER') && keysOf('WAR_ROSTER').includes('Tab'));
  const on = [],
    el = () => ({
      style: {},
      dataset: {},
      children: [],
      classList: { contains: () => false },
      setAttribute() {},
      addEventListener() {},
      append() {},
      appendChild() {},
      remove() {
        shown.delete(this);
      },
      firstElementChild: { offsetHeight: 100, style: {} },
      offsetWidth: 10
    }),
    shown = new Set(),
    body = { ...el(), append: x => shown.add(x), dispatchEvent: e => fire(e) },
    replayed = [],
    fire = e => {
      for (const [ev, fn] of on) {
        if (ev !== e.type) continue;
        fn(e);
        if (e.stopped) return;
      }
      if (e.type === 'keydown') replayed.push(e.code);
    };
  class Key {
    constructor(type, o) {
      Object.assign(this, { type, repeat: false, target: {} }, o);
    }
    preventDefault() {
      this.prevented = true;
    }
    stopImmediatePropagation() {
      this.stopped = true;
    }
  }
  const was = {},
    put = (k, v) => (
      (was[k] = Object.getOwnPropertyDescriptor(globalThis, k)),
      Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true })
    );
  put('KeyboardEvent', Key);
  put('innerWidth', 1280);
  put('innerHeight', 720);
  put('window', { addEventListener: (ev, fn) => on.push([ev, fn]), removeEventListener() {} });
  put('document', {
    body,
    head: el(),
    documentElement: { style: { getPropertyValue: () => '', setProperty() {} } },
    addEventListener() {},
    removeEventListener() {},
    getElementById: () => null,
    createElement: el
  });
  const { installRoster } = await import('../public/js/game/war/roster.js'),
    wait = ms => new Promise(r => setTimeout(r, ms)),
    board = () => [...shown].find(x => x.id === 'gw-roster'),
    ss = { state: 'fly', score: { kills: 1, points: 10 } },
    game = {
      setup: { warBattle: true, campaign: {} },
      world: w,
      human: Object.assign(ada, { name: '<img src=x onerror=1>' }),
      spaceShooter: ss,
      onEvent() {}
    },
    key = (type, o = {}) => {
      const e = new Key(type, { key: 'Tab', code: 'Tab', ...o });
      fire(e);
      return e;
    };
  installRoster(game);
  assert(key('keydown').prevented, 'the focus stays where it is');
  await wait(40);
  key('keyup');
  assert(!board());
  assert.deepEqual(replayed, ['Tab'], 'a tap is passed on, once');
  key('keydown');
  await wait(260);
  assert(board(), 'held: the list');
  assert(key('keydown', { repeat: true }).prevented);
  const html = board().innerHTML;
  assert(html.includes('&lt;img src=x') && !html.includes('<img src=x'), 'names are only text');
  key('keyup');
  assert(!board() && replayed.length === 1, 'let go: gone, and no tap');
  ss.state = 'dead';
  key('keydown');
  assert(board(), 'at once where the key does nothing else');
  fire(new Key('blur'));
  assert(!board(), 'the window lost the keyboard: gone');
  key('keyup');
  ss.state = 'intro';
  assert(!key('keydown').prevented);
  ss.state = 'fly';
  assert(!key('keydown', { target: { tagName: 'INPUT' } }).prevented, 'not while somebody types');
  game.over = true;
  await wait(1100);
  for (const [k, d] of Object.entries(was)) d ? Object.defineProperty(globalThis, k, d) : delete globalThis[k];
}
console.log('PASS: war roster');
process.exit(0);
