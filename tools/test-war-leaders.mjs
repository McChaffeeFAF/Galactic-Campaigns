// Galactic War fork (GPL-3.0-or-later): the faction leaders (public/js/game/war/ai/leaders.js).
import assert from 'node:assert/strict';
import { createLeaders, ESCORT_POP, ZANN_JUMPS } from '../public/js/game/war/ai/leaders.js';
import { setDiplomacy } from '../public/js/game/galacticrelation.js';

// no game data here: say who is at war with whom (1 = enemy)
const sides = ['EMPIRE', 'REBELALLIANCE', 'CRIMINALUNDERWORLD'];
setDiplomacy(Object.fromEntries(sides.flatMap(a => sides.filter(b => b !== a).map(b => [a + '|' + b, 1]))));

const T = (name, pop) => ({ name, num: k => (k === 'Population_Value' ? pop : 0) });
const PALPATINE = T('Palpatine', 10),
  STAR_DESTROYER = T('Star_Destroyer', 20),
  MON_MOTHMA = T('Mon_Mothma', 8),
  ZANN = T('Tyber_Zann_Javelin', 6);

// Coruscant (0) - Borleias (1) - Fresia (2); Yavin (3) - Dantooine (4) - Hoth (5)
function world() {
  const links = [[{ to: 1 }], [{ to: 0 }, { to: 2 }], [{ to: 1 }], [{ to: 4 }], [{ to: 3 }, { to: 5 }], [{ to: 4 }]];
  return { planets: links.map((_, index) => ({ index, name: 'P' + index, owner: 'Empire' })), links, fleets: [] };
}
/** A stand-in Global AI: records by nid, war fleets, moves recorded, and fightTools with set numbers. */
function ai(g, faction, records, numbers = {}) {
  const side = { faction, fleets: new Map() };
  const a = {
    g,
    time: 0,
    random: { seed: 3 },
    goalEvents: [],
    nextId: 1,
    moves: [],
    game: { warZones: numbers.zones ? { zones: new Map(numbers.zones.map((z, i) => [i, z])) } : null },
    player: () => ({ home: numbers.home ?? 0 }),
    newFleet(s, kind, home, extra = {}) {
      const f = { id: this.nextId++, kind, home, cap: 100, members: new Set(), ...extra };
      s.fleets.set(f.id, f);
      return f;
    },
    fleetsOf: (s, kind) => [...s.fleets.values()].filter(f => f.kind === kind),
    moveFleet(s, fleet, to) {
      this.moves.push([fleet.kind, to]);
      for (const nid of fleet.members) records.get(nid).fleet.planet = to;
      return true;
    }
  };
  a.fightTools = {
    view: () => ({ at: new Map(Object.entries(numbers.at || {}).map(([p, m]) => [+p, new Map(Object.entries(m))])) }),
    defence: p => numbers.defence?.[p] ?? 0,
    attackers: p => numbers.attackers?.[p] ?? 0,
    stationPower: () => 0,
    fleetPower: f => [...f.members].reduce((n, nid) => n + (numbers.power?.[nid] ?? 0), 0),
    position: f => {
      const first = [...f.members][0];
      return first === undefined ? -3 : records.get(first).fleet.planet;
    }
  };
  return { a, side };
}
const recordsOf = list => new Map(list.map(([nid, type, planet]) => [nid, { record: { type, nid }, fleet: { planet, leg: null } }]));

{
  // the leader fleet forms at the capital and takes Palpatine from the garrison that claimed him
  const g = world(),
    at = recordsOf([
      [1, PALPATINE, 0],
      [2, STAR_DESTROYER, 0]
    ]);
  const { a, side } = ai(g, 'Empire', at);
  const garrison = a.newFleet(side, 'garrison', 0);
  garrison.members.add(1).add(2);
  const main = a.newFleet(side, 'main', 0, { split: { capital: 0.5 } });
  createLeaders(a)({ side, at });
  const leader = a.fleetsOf(side, 'leader')[0];
  assert.ok(leader, 'a leader fleet forms');
  assert.deepEqual([...leader.members], [1], 'it holds Palpatine');
  assert.ok(!garrison.members.has(1) && garrison.members.has(2), 'the garrison gives him up and keeps the rest');
  assert.equal(leader.cap, ESCORT_POP + 10, 'an escort of 150 besides his own ship');
  assert.equal(leader.split, main.split, 'built to the lean of the first main fleet');
  assert.equal(leader.home, 0, 'based at the capital');
}

{
  // Palpatine strikes an enemy fleet one jump out when the odds are good, with the main fleet at Coruscant, then returns
  const g = world(),
    at = recordsOf([
      [1, PALPATINE, 0],
      [2, STAR_DESTROYER, 0]
    ]);
  const numbers = { at: { 1: { RebelAlliance: 50 } }, defence: { 1: 50 }, power: { 1: 40, 2: 60 }, attackers: { 1: 50 } };
  const { a, side } = ai(g, 'Empire', at, numbers);
  const main = a.newFleet(side, 'main', 0);
  main.members.add(2);
  const lead = createLeaders(a);
  lead({ side, at });
  const leader = a.fleetsOf(side, 'leader')[0];
  assert.equal(leader.task?.kind, 'strike', 'he strikes: 100 against 50');
  assert.deepEqual(
    a.moves,
    [
      ['leader', 1],
      ['main', 1]
    ],
    'with the main fleet parked at Coruscant'
  );
  assert.equal(main.task?.kind, 'defend');
  // the fight goes on, and the Empire holds the odds there: he stays
  numbers.at[1].Empire = 100;
  a.time += 10;
  lead({ side, at });
  assert.equal(leader.task?.kind, 'strike', 'he stays while the fight goes on');
  // the fight is over: home
  numbers.attackers[1] = 0;
  a.time += 10;
  lead({ side, at });
  assert.equal(leader.task, null, 'his outing ends');
  assert.deepEqual(a.moves.at(-1), ['leader', 0], 'and he returns to Coruscant');
}

{
  // poor odds: he stays at Coruscant
  const g = world(),
    at = recordsOf([[1, PALPATINE, 0]]);
  const { a, side } = ai(g, 'Empire', at, { at: { 1: { RebelAlliance: 200 } }, defence: { 1: 200 }, power: { 1: 40 } });
  createLeaders(a)({ side, at });
  assert.equal(a.fleetsOf(side, 'leader')[0].task ?? null, null, 'no strike at 40 against 200');
  assert.deepEqual(a.moves, []);
}

{
  // he strikes only at STRIKE_ODDS (65%): 122 against 100 is about 60%, enough for a main fleet's attack, not for him
  const g = world(),
    at = recordsOf([[1, PALPATINE, 0]]);
  const { a, side } = ai(g, 'Empire', at, { at: { 1: { RebelAlliance: 100 } }, defence: { 1: 100 }, power: { 1: 122 } });
  createLeaders(a)({ side, at });
  assert.equal(a.fleetsOf(side, 'leader')[0].task ?? null, null, 'no strike at about 60%');
}

{
  // decision 365: with no enemy fleet about he takes an enemy world beside Coruscant, with one of the main fleets there
  const start = (numbers, planets = {}) => {
    const g = world(),
      at = recordsOf([
        [1, PALPATINE, 0],
        [2, STAR_DESTROYER, 0],
        [3, STAR_DESTROYER, 0]
      ]);
    g.planets[1].owner = 'RebelAlliance';
    Object.assign(g.planets[1], planets);
    const { a, side } = ai(g, 'Empire', at, numbers);
    const mains = [2, 3].map(nid => {
      const f = a.newFleet(side, 'main', 0);
      f.members.add(nid);
      return f;
    });
    const lead = createLeaders(a);
    lead({ side, at });
    return { g, a, side, at, lead, mains, leader: a.fleetsOf(side, 'leader')[0], numbers };
  };
  const power = { 1: 40, 2: 60, 3: 60 };
  const w = start({ at: { 1: { RebelAlliance: 5 } }, defence: { 1: 50 }, power });
  assert.equal(w.leader.task?.kind, 'take', 'he goes for the Rebel world: 100 against 50');
  assert.deepEqual(
    w.a.moves,
    [
      ['leader', 1],
      ['main', 1]
    ],
    'one main fleet goes with him'
  );
  assert.equal(w.mains[0].task?.kind, 'attack', 'which will hold the world, as after any attack');
  assert.equal(w.mains[1].task ?? null, null, 'the other stays at Coruscant');
  // only the station is left: he stays until the world is taken
  w.numbers.at[1] = { Empire: 100 };
  w.a.time += 10;
  w.lead(w);
  assert.equal(w.leader.task?.kind, 'take', 'he stays while the world is still theirs');
  w.g.planets[1].owner = 'Empire';
  w.a.time += 10;
  w.lead(w);
  assert.equal(w.leader.task, null);
  assert.deepEqual(w.a.moves.at(-1), ['leader', 0], 'the world is taken: back to Coruscant');
  // Coruscant is attacked meanwhile: he turns back
  const back = start({ at: { 1: { Empire: 100 } }, attackers: {}, defence: { 1: 50 }, power });
  back.numbers.attackers[0] = 30;
  back.a.time += 10;
  back.lead(back);
  assert.deepEqual(back.a.moves.at(-1), ['leader', 0], 'he goes back to defend Coruscant');
  // and he stays at home when the odds are poor, Coruscant is attacked, or an enemy fleet he cannot beat stands next door
  assert.deepEqual(start({ defence: { 1: 90 }, power }).a.moves, [], 'no attack at 100 against 90');
  assert.deepEqual(start({ defence: { 1: 5 }, attackers: { 0: 30 }, power }).a.moves, [], 'none while Coruscant is attacked');
  assert.deepEqual(start({ defence: { 1: 5 }, power }, { destroyed: true }).a.moves, [], 'none at a destroyed world');
  const beside = start({ at: { 1: { CriminalUnderworld: 500 } }, defence: { 1: 500 }, power });
  assert.deepEqual(beside.a.moves, [], 'none with a stronger enemy fleet next door');
}

{
  // Mon Mothma joins a battle she would turn, and not one already won or lost
  const g = world();
  for (const p of g.planets) p.owner = 'RebelAlliance';
  const at = recordsOf([[1, MON_MOTHMA, 3]]);
  const zone = { p: 4, attacker: 'Empire', defender: 'RebelAlliance' };
  const numbers = { home: 3, zones: [zone], at: { 4: { RebelAlliance: 40, Empire: 50 } }, power: { 1: 20 } };
  const { a, side } = ai(g, 'RebelAlliance', at, numbers);
  createLeaders(a)({ side, at });
  assert.equal(a.fleetsOf(side, 'leader')[0].task?.kind, 'join', '40 against 50 is lost; 60 against 50 is won: she joins');
  const at2 = recordsOf([[1, MON_MOTHMA, 3]]);
  const lost = ai(g, 'RebelAlliance', at2, { ...numbers, at: { 4: { RebelAlliance: 10, Empire: 100 } } });
  createLeaders(lost.a)({ side: lost.side, at: at2 });
  assert.equal(lost.a.fleetsOf(lost.side, 'leader')[0].task ?? null, null, 'a battle she cannot turn: she stays');
}

{
  // Mon Mothma also joins a close battle (Rebel odds 50-65%), and not one already won above 65%
  const g = world();
  for (const p of g.planets) p.owner = 'RebelAlliance';
  const run = (rebels, empire) => {
    const at = recordsOf([[1, MON_MOTHMA, 3]]);
    const { a, side } = ai(g, 'RebelAlliance', at, {
      home: 3,
      zones: [{ p: 4, attacker: 'Empire', defender: 'RebelAlliance' }],
      at: { 4: { RebelAlliance: rebels, Empire: empire } },
      power: { 1: 20 }
    });
    createLeaders(a)({ side, at });
    return a.fleetsOf(side, 'leader')[0].task?.kind ?? 'home';
  };
  assert.equal(run(55, 50), 'join', '55 against 50 (about 55%) is close: she joins');
  assert.equal(run(65, 50), 'join', '65 against 50 (about 63%) is still close: she joins');
  assert.equal(run(100, 50), 'home', '100 against 50 (80%) is won: she stays');
}

{
  // Mon Mothma joins a battle Palpatine is in only where the odds with her reach RETREAT_ODDS (25%)
  const g = world();
  for (const p of g.planets) p.owner = 'RebelAlliance';
  g.fleets.push({ planet: 4, owner: 'Empire', units: [{ type: PALPATINE }] });
  const run = (rebels, empire) => {
    const at = recordsOf([[1, MON_MOTHMA, 3]]);
    const { a, side } = ai(g, 'RebelAlliance', at, {
      home: 3,
      zones: [{ p: 4, attacker: 'Empire', defender: 'RebelAlliance' }],
      at: { 4: { RebelAlliance: rebels, Empire: empire } },
      power: { 1: 20 }
    });
    createLeaders(a)({ side, at });
    return a.fleetsOf(side, 'leader')[0].task?.kind ?? 'home';
  };
  assert.equal(run(10, 50), 'join', '30 against 50 with her (about 26%): she joins the battle Palpatine is in');
  assert.equal(run(10, 200), 'home', '30 against 200 with her (about 2%): she would withdraw at once, so she stays');
}

// a line of Underworld worlds: 0 - 1 - 2 - 3 - 4 - 5 - 6
function line(n = 7) {
  const links = Array.from({ length: n }, (_, i) => [i > 0 && { to: i - 1 }, i < n - 1 && { to: i + 1 }].filter(Boolean));
  return { planets: links.map((_, index) => ({ index, name: 'P' + index, owner: 'CriminalUnderworld' })), links, fleets: [] };
}
/** Zann at P0 with a battle at planet p; what he does with the given seed. */
function zann(p, seed, mine, theirs) {
  const g = line();
  const at = recordsOf([[1, ZANN, 0]]);
  const { a, side } = ai(g, 'CriminalUnderworld', at, {
    home: 0,
    zones: [{ p, attacker: 'CriminalUnderworld', defender: 'Empire' }],
    at: { [p]: { CriminalUnderworld: mine, Empire: theirs } },
    power: { 1: 5 }
  });
  a.random.seed = seed;
  createLeaders(a)({ side, at });
  return a.fleetsOf(side, 'leader')[0].task?.kind ?? 'home';
}
const seeds = Array.from({ length: 16 }, (_, i) => i + 1);

{
  // Tyber Zann takes battles with even odds or better by the AI's seeded coin flip: the same seed, the same choice
  assert.equal(zann(2, 11, 50, 50), zann(2, 11, 50, 50), 'deterministic');
  const seen = new Set(seeds.map(s => zann(2, s, 50, 50)));
  assert.deepEqual([...seen].sort(), ['home', 'join'], 'at 55% with him, sometimes he goes, sometimes not');
  // hopeless: 10 + 5 against 100 is about 2% with him; he never goes
  assert.deepEqual(new Set(seeds.map(s => zann(2, s, 10, 100))), new Set(['home']), 'never into a hopeless battle');
}

{
  // Zann looks four jumps out, and no further
  assert.equal(ZANN_JUMPS, 4);
  assert.ok(
    seeds.some(s => zann(4, s, 50, 50) === 'join'),
    'a battle four jumps out: he can go'
  );
  assert.ok(
    seeds.every(s => zann(5, s, 50, 50) === 'home'),
    'five jumps out: out of reach'
  );
}

{
  // decision 362: with the front further out he moves up to the world beside the battle, and fights from there
  const g = line(),
    at = recordsOf([[1, ZANN, 0]]),
    numbers = {
      home: 0,
      zones: [{ p: 6, attacker: 'CriminalUnderworld', defender: 'Empire' }],
      at: { 6: { CriminalUnderworld: 50, Empire: 50 } },
      power: { 1: 5 },
      attackers: {}
    },
    { a, side } = ai(g, 'CriminalUnderworld', at, numbers),
    lead = createLeaders(a);
  g.planets[6].owner = 'Empire';
  lead({ side, at });
  const leader = a.fleetsOf(side, 'leader')[0];
  assert.deepEqual(a.moves, [['leader', 5]]);
  assert.equal(leader.home, 5, 'he is based beside the battle');
  assert.equal(leader.task ?? null, null);
  for (let s = 1; s < 50 && !leader.task; s++) {
    a.random.seed = s;
    lead({ side, at });
  }
  assert.deepEqual([leader.task?.kind, leader.task?.target, leader.task?.from], ['join', 6, 5], 'and joins it from there');
  // the fight over, he goes back to that base, not all the way home
  a.time += 10;
  lead({ side, at });
  assert.deepEqual(a.moves.at(-1), ['leader', 5]);
  // the capital attacked: it is his home again
  numbers.attackers[0] = 10;
  numbers.zones.length = 0;
  a.game.warZones.zones.clear();
  lead({ side, at });
  assert.equal(leader.home, 0);
  assert.equal(leader.base, undefined);

  // a battle he couldn't win doesn't draw him out
  const at2 = recordsOf([[1, ZANN, 0]]),
    no = ai(line(), 'CriminalUnderworld', at2, {
      ...numbers,
      attackers: {},
      zones: [{ p: 6, attacker: 'CriminalUnderworld', defender: 'Empire' }],
      at: { 6: { CriminalUnderworld: 10, Empire: 100 } }
    });
  createLeaders(no.a)({ side: no.side, at: at2 });
  assert.deepEqual(no.a.moves, []);
}

{
  // a battle being fought already: only a hosted war lets him in
  const go = seats =>
    seeds.some(seed => {
      const at = recordsOf([[1, ZANN, 0]]),
        { a, side } = ai(line(), 'CriminalUnderworld', at, {
          home: 0,
          zones: [{ p: 2, attacker: 'CriminalUnderworld', defender: 'Empire', running: { nids: [] } }],
          at: { 2: { CriminalUnderworld: 50, Empire: 50 } },
          power: { 1: 5 }
        });
      a.random.seed = seed;
      if (seats) a.game.seats = new Map();
      createLeaders(a)({ side, at });
      return a.fleetsOf(side, 'leader')[0].task?.kind === 'join';
    });
  assert.equal(go(false), false);
  assert.equal(go(true), true);
}

{
  // a leader on an outing whose side's odds there fall below RETREAT_ODDS goes home
  const g = line();
  const at = recordsOf([[1, ZANN, 0]]);
  const numbers = {
    home: 0,
    zones: [{ p: 2, attacker: 'CriminalUnderworld', defender: 'Empire' }],
    at: { 2: { CriminalUnderworld: 50, Empire: 50 } },
    power: { 1: 5 },
    attackers: { 2: 50 }
  };
  const { a, side } = ai(g, 'CriminalUnderworld', at, numbers);
  const lead = createLeaders(a);
  for (let s = 1; s < 50 && !a.fleetsOf(side, 'leader')[0]?.task; s++) {
    a.random.seed = s;
    lead({ side, at });
  }
  const leader = a.fleetsOf(side, 'leader')[0];
  assert.equal(leader.task?.kind, 'join', 'he joins at even odds');
  numbers.at[2].CriminalUnderworld = 55; // with him there
  a.time += 10;
  lead({ side, at });
  assert.equal(leader.task?.kind, 'join', 'at 55% he stays');
  // the Empire brings in more: 55 against 200 is about 7%
  numbers.at[2].Empire = 200;
  numbers.attackers[2] = 200;
  a.time += 10;
  lead({ side, at });
  assert.equal(leader.task, null, 'his outing ends');
  assert.deepEqual(a.moves.at(-1), ['leader', 0], 'and he goes home');
  assert.equal(a.goalEvents.at(-1)?.event, 'leader retreat', 'the withdrawal is logged');
}

{
  // Palpatine also strikes an enemy fleet attacking an Imperial world next to Coruscant, still on its way there
  const g = world(),
    at = recordsOf([
      [1, PALPATINE, 0],
      [2, STAR_DESTROYER, 0]
    ]);
  // nothing parked at P1 yet; 50 of Rebel power inbound
  const { a, side } = ai(g, 'Empire', at, { at: {}, attackers: { 1: 50 }, power: { 1: 40, 2: 60 } });
  const main = a.newFleet(side, 'main', 0);
  main.members.add(2);
  createLeaders(a)({ side, at });
  assert.equal(a.fleetsOf(side, 'leader')[0].task?.kind, 'strike', 'he strikes the attack on Borleias: 100 against 50');
  assert.deepEqual(a.moves[0], ['leader', 1]);
  // a strong attack: he stays home
  const at2 = recordsOf([[1, PALPATINE, 0]]);
  const strong = ai(g, 'Empire', at2, { at: {}, attackers: { 1: 200 }, power: { 1: 40 } });
  createLeaders(strong.a)({ side: strong.side, at: at2 });
  assert.deepEqual(strong.a.moves, [], 'no strike at 40 against 200 on its way');
}

console.log(
  'PASS: war leaders: leader fleet and escort, Palpatine strike and return, Mon Mothma support, close battles and the Palpatine floor, Zann odds/reach/seeded, leader retreat, strike on attacks'
);
