// Galactic War fork (GPL-3.0-or-later): missions for the commanders of a side (DESIGN.md §6 decision 381).
//
// The era's checklist (goals.js) is the Global AI's as much as the players', and says little of where one fleet is of use now. So each
// side with a commander in it has two missions out of its own goals, for all its commanders together:
//   take    the next world on the way to its goals
//   win     some battles, against whom its goals ask for
//   guard   the world where its superweapon is being built, instead of `take`
// and now and then one at random, for a while, which brings something besides experience:
//   raid    win a battle at an enemy world beside its own
//   patrol  stand guard at one of its worlds beside the enemy's
//   courier from one of its worlds to another
//   hunt    an enemy hero or commander in its sight
// The CIS's commanders have some of their own besides (cismissions.js, decision 470).
// While the Malevolence is about the Empire and the Rebels have one more, for both together (malevolence.js, decision 451).
// What a mission brings goes to those who took part, none to who didn't. One the Global AI did by itself is replaced without a word.
// Only what the side can see is ever a target. The state is `side.missions`, saved with the war (warai.js).
import { db } from '../../../gamedata.js';
import { placeStartingForce } from '../../galaxy.js';
import { intelligence, unitVisible } from '../../galacticfog.js';
import { enemy, hidden } from '../../galacticrelation.js';
import { commanderStates, commandersOf } from '../commanders.js';
import { upgradeState } from '../commanderkit.js';
import { ERA_GOALS } from './goals.js';
import { catalogue } from './spending.js';
import { huntFights, sharedHunt } from '../malevolence.js';
import { CIS_KINDS, CIS_MISSIONS, CIS_TURNS, cisLook, cisOffers, cisTurn, cisWords, tendFoundry, wokenDroids } from './cismissions.js';
import { FOE_NAMES as FOES, MAINS as MAJORS } from '../mains.js';

const key = x => String(x || '').toUpperCase();
const FREE = ['INDEPENDENTS', 'PIRATES'];

/** PROVISIONAL, all of them. A battle won is worth 100 experience (commanderkit.js XP), the top rank 3,400. */
export const MISSIONS = {
  xp: { take: 120, win: 100, guard: 120, raid: 80, patrol: 50, courier: 50, hunt: 150 },
  wins: 2, // battles a `win` asks for
  first: 240, // galactic seconds before a side's first random mission,
  every: [420, 840], // ... and between the end of one and the next
  lasts: 900, // a random one's time
  guard: 120, // seconds over the world for `guard` and `patrol` to count
  quiet: 300, // between word of new era missions
  tries: 1800, // a `take` nobody could manage makes place for another
  escort: 12, // the most population of a ship given as a bonus
  swift: { by: 0.3, seconds: 900 }, // the bonus on the way between worlds
  refit: 3 // the highest grade a free refit pays for
};
export const BONUSES = ['escort', 'swift', 'refit'];
const RANDOM = ['raid', 'patrol', 'courier', 'hunt'];
export const isEraMission = m => m.kind !== 'raider' && !RANDOM.includes(m.kind) && !CIS_KINDS.includes(m.kind);

export const planetLabel = p => db.t(p?.type?.str?.('Text_ID')) || String(p?.name || '').replace(/_GC$/, '');
const minutes = s => (s >= 90 ? `${Math.round(s / 60)} minutes` : `${Math.round(s)} seconds`);

/** What a mission asks for, in words: { title, text }. For a page of a hosted war too, which has only the plain data. */
export function missionWords(g, m) {
  const at = planetLabel(g.planets[m.p]);
  return {
    take: () => ({ title: `Take ${at}`, text: `${m.goal}. Win the battle there, or be there as it falls.` }),
    win: () => ({
      title: `Win ${m.need} battles${m.foe ? ` against ${FOES[m.foe] || m.foe}` : ''}`,
      text: `Your side's commanders together: ${m.have || 0} of ${m.need}.`
    }),
    guard: () => ({
      title: `Guard ${at}`,
      text: `${m.name} is being built there. Keep your fleet over it for ${minutes(MISSIONS.guard)} or win a battle there; it counts once she is finished.`
    }),
    raid: () => ({ title: `Strike at ${at}`, text: 'Win a battle at this enemy world.' }),
    patrol: () => ({ title: `Patrol ${at}`, text: `Keep your fleet there for ${minutes(MISSIONS.guard)}, or win a battle there.` }),
    courier: () => ({ title: `Courier run to ${at}`, text: `Call at ${planetLabel(g.planets[m.from])} with your fleet, then at ${at}.` }),
    hunt: () => ({ title: `Hunt ${m.name}`, text: `Last seen at ${at}. Destroy their ship in a battle you are in.` }),
    raider: () => ({
      title: 'Hunt the Malevolence',
      text: `Look for it at ${at}. The Empire and the Rebels hunt it together: fight it once, and you have a part in the reward when it is destroyed.`
    }),
    ...cisWords(m, at, planetLabel(g.planets[m.about]), minutes)
  }[m.kind]();
}
export const bonusWords = b =>
  ({
    escort: 'a ship for your fleet',
    swift: `${Math.round(MISSIONS.swift.by * 100)}% faster travel for ${minutes(MISSIONS.swift.seconds)}`,
    refit: `a free fleet refit (up to grade ${MISSIONS.refit})`,
    droids: 'two droid squadrons'
  })[b] || '';

/** A space battle ended with this commander in it (officergalaxy.js battlePays); counted at the side's next think. */
export function noteFight(g, s, p, won, foes) {
  (s.fights ||= []).push({ p, won, foes: foes.map(key), t: g.time });
  if (s.fights.length > 12) s.fights.shift();
}

/** A fleet came to a world (galacticbattles.js arrive): a commander's is noted until the side's next think, by when it may be gone again. */
export function noteCall(g, fleet, p) {
  for (const s of commanderStates(g))
    if (s.flagshipNid && fleet.units.some(u => u.nid === s.flagshipNid && !u.dead)) {
      (s.calls ||= []).push(p);
      if (s.calls.length > 12) s.calls.shift();
    }
}

/** What a commander's page shows: the side's missions, and how far this one is with each. */
export function missionView(ai, c) {
  const side = ai?.sides?.get(key(c.faction));
  if (!side) return null;
  const id = c.state.id ?? 'me',
    hunt = sharedHunt(ai, c.faction);
  return [...(hunt && !hunt.how ? [{ ...hunt.m, who: hunt.who }] : []), ...(side.missions?.list || [])].map(({ who, target, ...m }) => ({
    ...m,
    part: who?.[id] || 0,
    ...(m.until ? { left: Math.max(0, Math.round((m.until - ai.time) / 10) * 10) } : {})
  }));
}

export function createMissions(ai) {
  const { g } = ai;
  const playable = p =>
    p && !p.background && !p.warPlaceholder && !p.destroyed && p.index !== g.warSealed && p.index !== g.warVeiled && !p.restricted;
  const pick = list => list[Math.min(list.length - 1, Math.floor(ai.roll() * list.length))];
  const mine = (side, p) => key(p?.owner) === key(side.faction);
  const beside = i => (g.links[i] || []).map(l => g.planets[l.to]).filter(playable);
  /** Whose worlds a mission may send somebody to: the factions of the war, and the free worlds. */
  const known = p => !!ERA_GOALS[key(p.owner)] || FREE.includes(key(p.owner));
  const isWar = p => !!ERA_GOALS[key(p.owner)],
    found = (side, p) => seen(side, () => !!intelligence(g, p)?.discovered),
    foe = (side, p) => playable(p) && known(p) && enemy(side.faction, p.owner) && found(side, p),
    foes = (side, p) => isWar(p) && foe(side, p);
  const tell = (side, what, m, more = {}) =>
    ai.game?.warMission?.(what, { ...m, who: undefined, target: undefined, faction: side.faction, ...more });

  /** Hops from one world to the others over the side's own. */
  function ownHops(side, from, most) {
    const out = new Map([[from, 0]]);
    for (const [i, d] of out) if (d < most) for (const p of beside(i)) if (mine(side, p) && !out.has(p.index)) out.set(p.index, d + 1);
    return out;
  }
  /** Runs fn with the galaxy as the side sees it. */
  function seen(side, fn) {
    const kept = g.visibility;
    g.visibility = g.warFog?.[key(side.faction)] || kept;
    try {
      return fn();
    } finally {
      g.visibility = kept;
    }
  }

  // ---- what there is to do ----
  const make = {
    take(side, busy) {
      const { label, worlds, way } = ai.goalWorlds?.(side) || {};
      if (!worlds) return null;
      const near = p => beside(p.index).some(x => mine(side, x)),
        open = i =>
          playable(g.planets[i]) &&
          !mine(side, g.planets[i]) &&
          known(g.planets[i]) &&
          found(side, g.planets[i]) &&
          !busy.has(i) &&
          near(g.planets[i]);
      const i = pick(worlds.filter(open)) ?? pick([...way].filter(open));
      return i === undefined
        ? null
        : { p: i, goal: worlds.includes(i) ? label : `On the way to your goal: ${label}`, until: ai.time + MISSIONS.tries };
    },
    guard(side) {
      for (const p of g.planets) {
        const q = mine(side, p) && p.production?.space?.find(q => q.ai && key(q.owner) === key(side.faction) && SITES.test(q.type.name));
        if (q) return { p: p.index, name: db.t(q.type.str('Text_ID')) || q.type.name, target: q.type.name };
      }
      return null;
    },
    win(side) {
      const checks = ai.chains[key(side.faction)]?.checks || [],
        goals = ERA_GOALS[key(side.faction)]?.()[(ai.era?.level || 1) - 1],
        open = goals?.also?.find(l => l.id === 'wins' && !checks.some(c => c.id === 'wins' && c.done));
      return { need: MISSIONS.wins, have: 0, foe: open?.foe || null };
    },
    raid(side, busy) {
      const list = g.planets.filter(p => foe(side, p) && !busy.has(p.index) && beside(p.index).some(x => mine(side, x))),
        p = pick(list.filter(isWar)) || pick(list); // (early in a war there are only free worlds around)
      return p && { p: p.index };
    },
    patrol(side, busy) {
      const list = g.planets.filter(p => playable(p) && !busy.has(p.index) && mine(side, p)),
        p = pick(list.filter(p => beside(p.index).some(x => isWar(x) && foe(side, x)))) || pick(list.filter(p => beside(p.index).some(x => foe(side, x)))); // prettier-ignore
      return p && { p: p.index };
    },
    courier(side, busy) {
      const c = pick(commanders(side).filter(c => c.fleet()?.planet >= 0)),
        from = c && pick([...ownHops(side, c.fleet().planet, 2)].filter(([i, d]) => d && !busy.has(i)).map(([i]) => i)),
        to = from !== undefined && pick([...ownHops(side, from, 5)].filter(([i, d]) => d >= 3 && !busy.has(i)).map(([i]) => i));
      return Number.isInteger(to) ? { p: to, from } : null;
    },
    hunt(side) {
      const list = seen(side, () => {
        const flags = new Map(commandersOf(ai.game).map(c => [c.state.flagshipNid, c]));
        return g.fleets.flatMap(f => {
          if (f.leg || !ERA_GOALS[key(f.owner)] || !enemy(side.faction, f.owner) || hidden(f) || !playable(g.planets[f.planet])) return [];
          return f.units
            .filter(u => !u.dead && Number.isInteger(u.nid))
            .map(u => ({ u, p: f.planet, c: flags.get(u.nid), t: u.carries || u.type }))
            .filter(
              ({ u, p, c, t }) => (c || t.bool('Is_Named_Hero')) && unitVisible(g, u, side.faction, g.planets[p], { owner: f.owner })
            );
        });
      });
      const x = pick(list);
      return x && { p: x.p, target: x.u.nid, name: x.c ? `Commander ${x.c.name}` : db.t(x.t.str('Text_ID')) || x.t.name };
    }
  };
  const commanders = side => commandersOf(ai.game).filter(c => key(c.faction) === key(side.faction) && c.state.flagship);

  // ---- how it goes ----
  const alive = nid => g.fleets.some(f => f.units.some(u => u.nid === nid && !u.dead));
  /**
   * Looks at one mission: 'done', 'over' (it can't be done any more), or nothing. `fights` are this side's commanders' battles since the
   * last look, each with who fought it; `dt` the seconds since.
   */
  function look(side, m, fights, dt) {
    const here = fights.filter(f => f.p === m.p && f.won),
      p = g.planets[m.p],
      add = (id, n = 1) => (m.who[id] = (m.who[id] || 0) + n),
      over = c => !!c.fleet() && !c.fleet().leg && c.fleet().planet === m.p;
    if (m.p !== undefined && !playable(p)) return 'over';
    if (CIS_KINDS.includes(m.kind))
      return cisLook(ai, side, m, {
        there: commanders(side)
          .filter(over)
          .map(c => idOf(c.state)),
        won: here.map(f => f.id),
        dt,
        mine,
        foes,
        names: ids =>
          commanders(side)
            .filter(c => ids.includes(String(idOf(c.state))))
            .map(c => c.name)
      });
    switch (m.kind) {
      case 'take':
        for (const f of here) add(f.id);
        if (!mine(side, p)) return known(p) ? null : 'over';
        for (const c of commanders(side)) if (over(c)) add(idOf(c.state));
        return 'done';
      case 'win':
        for (const f of fights)
          if (f.won && (!m.foe || f.foes.includes(m.foe))) {
            add(f.id);
            // (two of them in one battle won one battle)
            if (m.last !== `${f.p}:${f.t}`) m.have++;
            m.last = `${f.p}:${f.t}`;
          }
        return m.have >= m.need ? 'done' : null;
      case 'guard': {
        for (const f of here) add(f.id, MISSIONS.guard);
        for (const c of commanders(side)) if (over(c)) add(idOf(c.state), dt);
        if (!mine(side, p)) return 'over';
        if (p.production?.space?.some(q => q.ai && q.type.name === m.target)) return null;
        // finished, or called off with its yard
        for (const id in m.who) if (m.who[id] < MISSIONS.guard) delete m.who[id];
        return stands(p, m.target) ? 'done' : 'over';
      }
      case 'raid':
        for (const f of here) add(f.id);
        if (here.length) return 'done';
        return foe(side, p) ? null : 'over';
      case 'patrol':
        if (!mine(side, p)) return 'over';
        for (const f of here) add(f.id, MISSIONS.guard);
        for (const c of commanders(side)) if (over(c)) add(idOf(c.state), dt);
        if (!Object.values(m.who).some(n => n >= MISSIONS.guard)) return null;
        for (const id in m.who) if (m.who[id] < MISSIONS.guard) delete m.who[id];
        return 'done';
      case 'courier': {
        if (!mine(side, p)) return 'over';
        // where each has been since the last look, in turn, and where they are: a short stop falls between two looks
        const there = commanders(side).filter(c => {
          const id = idOf(c.state),
            f = c.fleet();
          let done = false;
          for (const at of [...(c.state.calls || []), ...(f && !f.leg ? [f.planet] : [])]) {
            if (at === m.p && m.who[id]) done = true;
            if (at === m.from) m.who[id] = 1;
          }
          return done;
        });
        if (!there.length) return mine(side, g.planets[m.from]) || Object.keys(m.who).length ? null : 'over';
        m.who = Object.fromEntries(there.map(c => [idOf(c.state), 1]));
        return 'done';
      }
      case 'hunt':
        if (alive(m.target)) {
          // (where they are is told only while the side sees them)
          const f = g.fleets.find(f => f.units.some(u => u.nid === m.target)),
            u = f?.units.find(u => u.nid === m.target);
          if (f && !f.leg && f.planet !== m.p && seen(side, () => unitVisible(g, u, side.faction, g.planets[f.planet], { owner: f.owner })))
            m.p = f.planet;
          return null;
        }
        for (const f of here) add(f.id);
        return Object.keys(m.who).length ? 'done' : 'over';
    }
    return 'over';
  }
  /** Whether what was being built at a world came out of its yard. */
  const stands = (p, name) =>
    (p.orbitalStructures || []).some(u => !u.dead && u.type?.name === name) ||
    g.fleets.some(f => !f.leg && f.planet === p.index && f.units.some(u => !u.dead && (u.carries || u.type).name === name));

  /** Pays those who took part. */
  function reward(side, m) {
    const names = [];
    for (const s of commanderStates(g)) {
      if (key(s.faction) !== key(side.faction) || !m.who[idOf(s)]) continue;
      const c = commandersOf(ai.game).find(c => c.state === s);
      upgradeState(s);
      s.xp += m.xp;
      s.missions = (s.missions || 0) + 1;
      names.push(c?.name || s.name || 'A commander');
      if (m.bonus === 'swift') s.swift = g.time + MISSIONS.swift.seconds;
      else if (m.bonus === 'refit' || (m.bonus === 'escort' && !(c && escort(c))) || (m.bonus === 'droids' && !(c && droids(c))))
        s.freeRefits = (s.freeRefits || 0) + 1;
    }
    return names;
  }
  /** Two droid squadrons for a commander of the CIS; false when their fleet has no room for both. */
  function droids(c) {
    const list = c.fleet() && wokenDroids(db, c.player()?.tech || 1, c.popCap() - c.population(), pick),
      f = c.fleet(),
      at = f && !f.leg && key(g.planets[f.planet]?.owner) === key(c.faction) ? g.planets[f.planet] : c.spawnPlanet();
    const made = at ? (list || []).map(t => placeStartingForce(at, c.faction, t, g.fleets)).filter(Boolean) : [];
    for (const record of made) c.completed(record, { cost: 0 });
    return made.length > 0;
  }
  /** Jumps from the nearest of the side's worlds, over any lane, up to `most`. */
  function near(side, most) {
    const out = new Map(g.planets.filter(p => playable(p) && mine(side, p)).map(p => [p.index, 0]));
    for (const [i, d] of out) if (d < most) for (const p of beside(i)) if (!out.has(p.index)) out.set(p.index, d + 1);
    return out;
  }
  /** A ship out of the side's yards for a commander; false when their fleet has no room for any. */
  function escort(c) {
    const room = c.popCap() - c.population(),
      list = catalogue(c.faction)
        .map(x => x.type)
        .filter(t => {
          const pop = t.num('Population_Value', 0);
          return pop > 0 && pop <= Math.min(room, MISSIONS.escort) && SHIP.test([...t.categories()].join()) && t.num('Tech_Level', 0) <= (c.player()?.tech || 1); // prettier-ignore
        })
        .sort((a, b) => b.num('Population_Value', 0) - a.num('Population_Value', 0)),
      f = c.fleet(),
      at = f && !f.leg && key(g.planets[f.planet]?.owner) === key(c.faction) ? g.planets[f.planet] : c.spawnPlanet(),
      record = f && list.length && at && placeStartingForce(at, c.faction, pick(list.slice(0, 4)), g.fleets);
    if (!record) return false;
    c.completed(record, { cost: 0 }); // (a gift sells for nothing)
    return true;
  }

  return function missions({ side }) {
    const k = key(side.faction);
    if (!MAJORS.includes(k)) return;
    const there = commanders(side);
    if (!there.length && !side.missions) return;
    if (k === 'CIS') tendFoundry(ai, side);
    const s = (side.missions ||= { list: [], count: 0, next: ai.time + MISSIONS.first, at: ai.time }),
      dt = Math.max(0, Math.min(60, ai.time - s.at));
    s.at = ai.time;
    const fights = commanderStates(g)
      .filter(x => key(x.faction) === k && x.fights)
      .flatMap(x => x.fights.map(f => ({ ...f, id: idOf(x) })));
    for (const x of commanderStates(g)) if (key(x.faction) === k) delete x.fights;
    const hunt = sharedHunt(ai, k);
    if (hunt) {
      const { told, paid } = ai.malevolence;
      huntFights(ai, fights);
      if (!hunt.how && !told[k]) tell(side, 'new', hunt.m);
      else if (hunt.how === 'late' && told[k]) tell(side, 'late', hunt.m);
      told[k] = true;
      if (hunt.how) paid[k] = true;
      const names = hunt.how === 'done' ? reward(side, { ...hunt.m, who: hunt.who }) : [];
      if (names.length) tell(side, 'done', hunt.m, { names });
    }
    s.list = s.list.filter(m => {
      const how = isEraMission(m) && m.era !== ai.era?.level ? 'over' : look(side, m, fights, dt);
      if (how === 'done' && Object.keys(m.who).length) {
        const names = reward(side, m);
        if (names.length) tell(side, 'done', m, { names });
      } else if (!how && m.until && ai.time >= m.until) {
        if (!isEraMission(m)) tell(side, 'late', m);
      } else if (!how) return true;
      if (!isEraMission(m) && m.until) s.next = ai.time + MISSIONS.every[0] + ai.roll() * (MISSIONS.every[1] - MISSIONS.every[0]);
      return false;
    });
    for (const x of commanderStates(g)) if (key(x.faction) === k) delete x.calls;
    if (!there.length) return;
    const busy = new Set(s.list.flatMap(m => [m.p, m.from]).filter(Number.isInteger)),
      add = (kind, more) => {
        const m = { id: ++s.count, kind, era: ai.era?.level, xp: MISSIONS.xp[kind] ?? CIS_MISSIONS.xp[kind], who: {}, ...more };
        s.list.push(m);
        if (Number.isInteger(m.p)) busy.add(m.p);
        // (the computer takes worlds all the time: another one to take is no news every time)
        if (isEraMission(m) && ai.time - (s.told ?? -Infinity) < MISSIONS.quiet && s.told !== ai.time) return;
        if (isEraMission(m)) s.told = ai.time;
        tell(side, 'new', m);
      };
    // the era's: a guard takes the place of a world to take
    if (!s.list.some(m => m.kind === 'win')) add('win', make.win(side));
    if (!s.list.some(m => m.kind === 'guard')) {
      const guard = make.guard(side);
      if (guard) {
        s.list = s.list.filter(m => m.kind !== 'take');
        add('guard', guard);
      } else if (!s.list.some(m => m.kind === 'take')) {
        const take = make.take(side, busy);
        if (take) add('take', take);
      }
    }
    const tools = { playable, mine, known, found, foes, near, pick, commanders: there };
    for (const [kind, more] of cisOffers(ai, side, s, tools)) add(kind, more);
    // (the CIS's own take their turn with the others': one at a time, on the same clock)
    if (ai.time >= s.next && !s.list.some(m => !isEraMission(m) && m.until)) {
      const left = [...RANDOM, ...(k === 'CIS' ? CIS_TURNS : [])];
      while (left.length) {
        const kind = pick(left),
          more = CIS_TURNS.includes(kind) ? cisTurn(ai, side, kind, busy, tools) : make[kind](side, busy);
        if (more) {
          add(kind, { until: ai.time + MISSIONS.lasts, bonus: pick(BONUSES), ...more });
          break;
        }
        left.splice(left.indexOf(kind), 1);
      }
    }
  };
}
const idOf = s => s.id ?? 'me';
/** What a side builds that is worth a guard. */
const SITES = /^(Death_Star(_II)?|Galaxy_Gun|(R|CIS)_Starforge|War_Viscount_Hunter|War_Dark_Reaper)/i;
/** The kinds of ship given as a bonus. */
const SHIP = /(^|,)(?!ANTI)[^,]*(CORVETTE|FRIGATE)/i; // (a Y-Wing is AntiFrigate)
