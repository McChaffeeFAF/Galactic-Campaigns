// Galactic War fork (GPL-3.0-or-later): the factions' goals in each era (DESIGN.md decisions 180, 184).
//
// The war moves through five eras (war/eras.js), for everybody at once. Each main faction has a checklist for each of
// the first four: named worlds to hold, how many worlds in all, and deeds such as battles won, worlds taken or the
// Death Star. A new era begins when two of the three have met theirs (createEras below); there is no clock and no
// research. The minor factions have goals too, which steer them but have no say in the era.
//
// Steering: a bonus on the fighting weight of planets near the open objectives, counted in hops over every lane, so the
// planets on the way gain too. A side done with its named worlds goes for what else is on its list, then for the next
// era's. Minor factions also lean toward planets they favour (decisions 89, 106) and differ in how readily they attack
// (Hapans defensive, Mandalorians raiders on a crusade for Hutt space, decision 237).
//
// Changes are logged in `ai.goalEvents`. State (Rebel base, era, frozen objective lists) is saved with the AI; the
// Rebels have two capitals, Hoth and Yavin (decision 243). The engine's one home is Yavin, or Hoth once Yavin falls
// (war/rebelbase.js).
import { planetCreditValue } from '../../planetstats.js';
import { enemy } from '../../galacticrelation.js';
import { setRebelHome } from '../rebelbase.js';
import { REPUBLIC_CAPITALS } from '../warend.js';
import { REBEL_BASES } from '../rebelcapitals.js';
import { FOE_NAMES as FOES, MAINS as MAJORS } from '../mains.js';
import { WAR_STARTS, setWarCapitals } from '../starts.js';
import { ERAS } from '../eras.js';
import { raiseTech } from '../../galacticproduction.js';
import { ownHeavy } from './orbitals.js';
import { FORGE, FORGE_TECH } from './starforge.js';
import { forgeFound, holdForge } from './cismissions.js';

const key = x => String(x || '').toUpperCase();
const WAR_STARTS_CAPITAL = new Set(
  Object.keys(WAR_STARTS)
    .filter(f => WAR_STARTS[f].capital)
    .map(key)
);

/** Weight added to an objective planet; it halves with each hop away, out to GOAL_HOPS. */
export const GOAL_BONUS = 4;
export const GOAL_HOPS = 4;
/**
 * The bonus grows with the era's age, so easier worlds elsewhere don't keep a side from its objectives for ever: by as
 * much again every `seconds`, up to `most` times.
 */
export const URGENCY = { seconds: 900, most: 5 };
export const urgency = age => Math.min(URGENCY.most, 1 + Math.max(0, age || 0) / URGENCY.seconds);
/** The richest planets a goal that asks for "economic" worlds aims at. */
const RICH_TARGETS = 4;
/** Weight a minor faction adds to a planet it leans toward (not decaying with distance). */
export const LEAN_BONUS = 2;
/** How far (hops) a minor faction looks for worlds to take and majors to strike. */
const MINOR_REACH = 2;
const STRIKE_REACH = 4;

/**
 * Minor-faction leanings (decisions 89, 106): `planets` they favour by name, or `favours` by test;
 * `attackOdds` added to the odds their main fleets need; `raider` scores targets by how easily they
 * fall as well as their worth.
 */
export const LEANS = {
  // decision 251: while they border the CSA, slower against the main three; the CSA are no easier for it, only first
  SITH: { planets: ['Korriban_GC', 'MalachorV_GC', 'Lehon_GC', 'Yavin_GC'], feud: { with: 'CSA', attackOdds: 0, others: 0.15 } },
  CSA: { favours: p => (planetCreditValue(p) || 0) >= 1000 || !!p.type?.bool?.('Planet_Is_Mining_Colony') },
  // decision 238: while they border the Underworld, readier against it and slower against the other two
  HAPAN: { attackOdds: 0.15, feud: { with: 'CRIMINALUNDERWORLD', attackOdds: -0.1, others: 0.3 } },
  // decision 239: they leave the Hapans be unless the odds are very good
  MANDALORIANS: { attackOdds: -0.1, raider: true, spares: { HAPAN: 0.4 } }
};

// regions of the Grand map: +x is east, +y is north (Yavin northeast, Hoth south, Csilla west)
const south = p => p.pos[1] < -250;
const northEast = p => p.pos[0] > 150 && p.pos[1] > 150;

const REGION_TARGETS = 8;
/** How many of the worlds in the regions around their two bases the Rebels' first goal asks for. */
const BASE_WORLDS = 10;

/**
 * Each faction's named worlds by era (1 to 5): `planets` (names), `neighbours` (theirs too), `region` (a position test:
 * the REGION_TARGETS nearest the side), `regions` (that for each of several) or `select` (a function of the galaxy and side). `done` is how many of them to
 * hold: a share up to 1, or a count; `must` are ones that have to be among them. Lists that depend on who holds what
 * are fixed when the goal begins, so captures count. `toward`: those of them the computer goes for
 * first. `ways`: what is different by the way the side goes (CIS_WAYS). `also` is the rest of a main faction's checklist for the era.
 */
const goal = (id, label, done, what) => ({ id, label, done, ...what });

/** Hold this many worlds in all. */
const worlds = need => ({ id: 'worlds', label: `Hold ${need} worlds`, need, hold: true, have: c => c.owned.length });
/** Win this many space battles this era, against one faction or anyone. */
const wins = (need, foe = null) => ({
  id: 'wins',
  foe, // (missions.js)
  label: `Win ${need === 1 ? 'a battle' : need + ' battles'}${foe ? ' against ' + FOES[foe] : ''}`,
  need,
  have: c => (foe ? (c.tally.won[foe] || 0) + (c.tally.also?.[foe] || 0) : Object.values(c.tally.won).reduce((n, x) => n + x, 0)),
  aim: foe ? (g, side) => nearestHeld(g, side, [foe]) : null
});
/** Take this many worlds this era from one main faction, or from any of them. */
const takes = (need, foe = null) => {
  const from = foe ? [foe] : MAJORS;
  return {
    id: 'takes',
    label: `Take ${need} worlds from ${foe ? FOES[foe] : 'the other main factions'}`,
    need,
    have: c => from.reduce((n, f) => n + (c.tally.taken[f] || 0), 0),
    aim: (g, side) =>
      nearestHeld(
        g,
        side,
        from.filter(f => f !== key(side.faction))
      )
  };
};
/** Hold heavy shipyards of its own kind at this many worlds (another faction's builds none of its ships). */
const yards = need => ({
  id: 'yards',
  label: need > 1 ? `Hold heavy shipyards at ${need} worlds` : 'Hold a heavy shipyard',
  need,
  hold: true,
  have: c => c.owned.filter(p => ownHeavy(p, c.side.faction)).length
});
/** The CIS's kind (decision 470): it has one sort of shipyard, and what makes one build its largest ships is the station beside it. */
const foundryYards = need => ({
  id: 'yards',
  label: `Hold shipyards beside level 3 stations at ${need} worlds`,
  need,
  hold: true,
  have: c =>
    c.owned.filter(p => p.spaceLevel >= 3 && (p.orbitalStructures || []).some(u => !u.dead && key(u.type?.name) === 'GC_SHIPYARD_CIS'))
      .length
});
/**
 * Decision 470: the CIS's two ways to the far side, one of them drawn for a war: the worlds along each. A route along them costs its
 * fleets a fraction of the usual, so it goes round the Core.
 */
export const CIS_WAYS = {
  east: ['Birgis_GC', 'Ciutric_GC', 'Celanon_GC', 'Serenno_GC', 'Korriban_GC', 'Felucia_GC', 'Lianna_GC', 'Raxus_GC'],
  west: ['Ansion_GC', 'Utegetu_Nebula_GC', 'Jedha_GC', 'Lehon_GC', 'Rattatak_GC', 'Endor_GC']
};
const ALONG = 0.25;
const DEATH_STAR = 'DEATH_STAR';
const deathStar = g => ({
  built: (g.players || []).some(
    p => key(p.faction) === 'EMPIRE' && Object.entries(p.builtCounts || {}).some(([n, c]) => key(n) === DEATH_STAR && c > 0)
  ),
  alive: g.fleets.some(f => f.units.some(u => !u.dead && key((u.carries || u.type)?.name) === DEATH_STAR))
});
const buildDeathStar = () => ({ id: 'death-star', label: 'Build the Death Star', need: 1, have: c => (deathStar(c.g).built ? 1 : 0) });
/** Either of the Rebels' bases in Imperial hands, or gone (decision 243). */
const takeBase = () => ({
  id: 'rebel-base',
  label: 'Take or destroy a Rebel base: Hoth or Yavin',
  need: 1,
  have: c => (rebelBases(c.g).some(p => !real(p) || held(p, c.side)) ? 1 : 0),
  aim: g => rebelBases(g).map(p => p.index)
});
const SECRET_SITES = ['Scarif_GC', 'The_Maw_GC'];
const breakDeathStar = () => ({
  id: 'break-death-star',
  label: 'Destroy the Death Star, or hold Scarif or The Maw',
  need: 1,
  have: c => {
    const star = deathStar(c.g);
    return (star.built && !star.alive) || c.owned.some(p => SECRET_SITES.includes(p.name)) ? 1 : 0;
  }
});
const rebelBases = g => g.planets.filter(p => REBEL_BASES.includes(p.name));

export const ERA_GOALS = {
  EMPIRE: () => [
    goal('secure-core', 'Secure the Core: Coruscant, Kuat, Fondor and the worlds beside them', 8, {
      planets: ['Coruscant_GC', 'Kuat_GC', 'Fondor_GC'],
      must: ['Coruscant_GC', 'Kuat_GC', 'Fondor_GC'],
      neighbours: true,
      also: [worlds(22), wins(3)]
    }),
    goal('pacify', 'Garrison the old Republic worlds', 2, {
      planets: ['Corellia_GC', 'Alderaan_GC', 'Kashyyyk_GC', 'Naboo_GC', 'Kamino_GC', 'Mustafar_GC'],
      also: [worlds(27), yards(2)]
    }),
    goal('superweapon-sites', 'Secure the superweapon sites and their kyber', 3, {
      planets: ['The_Maw_GC', 'Byss_GC', 'Eadu_GC', 'Scarif_GC', 'Jedha_GC', 'Ilum_GC'],
      also: [worlds(31), takes(2, 'REBELALLIANCE')]
    }),
    goal('crush-rebellion', 'Crush the Rebellion', 0.25, {
      select: (g, side) => nearestHeld(g, side, ['REBELALLIANCE']),
      freeze: true,
      steerOnly: true,
      enough: 2,
      also: [buildDeathStar(), takeBase(), worlds(40)]
    }),
    goal('hunt-alliance', 'Hunt the Alliance to its last bases', 0.4, {
      planets: ['Hoth_GC', 'Endor_GC', 'Bespin_GC', 'Sullust_GC', 'MonCalamari_GC']
    })
  ],
  REBELALLIANCE: () => [
    goal('two-bases', 'Hidden bases at Hoth and Yavin, and the worlds around them', BASE_WORLDS, {
      planets: REBEL_BASES,
      must: REBEL_BASES,
      regions: [south, northEast],
      freeze: true,
      also: [worlds(11), wins(1, 'EMPIRE')]
    }),
    // decision 241: from Hoth, their southern base, up to Lehon for the Star Forge before it is well guarded
    goal('unknown-regions', 'From Hoth into the Unknown Regions, to Lehon', 3, {
      planets: ['Endor_GC', 'Rattatak_GC', 'Lehon_GC', 'Csilla_GC', 'Jedha_GC'],
      must: ['Lehon_GC'],
      also: [worlds(16), wins(3, 'EMPIRE')]
    }),
    goal('alliance', 'Unite the cells into an Alliance with Mon Calamari', 2, {
      planets: ['MonCalamari_GC', 'Alderaan_GC', 'Dantooine_GC', 'Bothawui_GC', 'Sullust_GC', 'Lehon_GC'],
      must: ['MonCalamari_GC'],
      also: [worlds(21), yards(1), wins(8, 'EMPIRE')]
    }),
    goal('strike-superweapon', 'Strike the Death Star’s sites', 1, {
      // and Lehon, for the Star Forge (starforge.js, decision 198)
      planets: [...SECRET_SITES, 'Lehon_GC'],
      steerOnly: true,
      enough: 2,
      also: [breakDeathStar(), wins(12, 'EMPIRE'), worlds(32)]
    }),
    goal('free-core', 'Endor, then the Core', 0.25, { planets: ['Endor_GC', 'Corellia_GC', 'Kuat_GC', 'Coruscant_GC'] })
  ],
  CRIMINALUNDERWORLD: () => [
    goal('hutt-space', 'A foothold in Hutt space', 2, {
      planets: ['Ryloth_GC', 'NalHutta_GC', 'Toydaria_GC', 'Rodia_GC', 'Saleucami_GC'],
      also: [worlds(10), wins(3)]
    }),
    goal('spice', 'The spice routes', 2, {
      planets: ['Sleheyron_GC', 'Circumtore_GC', 'Varl_GC', 'Shola_GC', 'Syvris_GC'],
      also: [worlds(15), takes(1)]
    }),
    goal('syndicate', 'The Consortium spreads', 2, {
      planets: ['Dathomir_GC', 'Bespin_GC', 'Mandalore_GC', 'Kamino_GC', 'Carida_GC'],
      also: [worlds(24), yards(1), takes(2)]
    }),
    goal('black-market', 'The black markets of the trade lanes', 2, {
      planets: ['Abregado_Rae_GC', 'Ord_Mantell_GC', 'Bothawui_GC', 'Commenor_GC', 'Corellia_GC'],
      enough: 2,
      also: [takes(5), worlds(30)]
    }),
    goal('core', 'The Core’s yards and throne', 0.5, { planets: ['Coruscant_GC', 'Kuat_GC'] })
  ],
  // decision 470: its two halves, then one of two ways to the far side of the galaxy (CIS_WAYS)
  CIS: () => [
    goal('remnant', 'The remnant wakes: two free worlds near Muunilinst or Mustafar', 2, {
      planets: [
        ...['Bastion_GC', 'Dubrillion_GC', 'Dantooine_GC', 'AetenII_GC', 'Garqi_GC', 'Birgis_GC', 'Orinda_GC', 'Ansion_GC', 'Sernpidal_GC'],
        ...['Eriadu_GC', 'AlzocIII_GC', 'Naboo_GC']
      ],
      enough: 2,
      also: [worlds(11), wins(2)]
    }),
    goal('old-worlds', 'Call the old worlds home', 2, {
      ways: {
        east: {
          label: 'Call the old worlds home, by the northeast: two of the first four on the way',
          planets: ['Birgis_GC', 'Ciutric_GC', 'Celanon_GC', 'Serenno_GC']
        },
        west: {
          label: 'Call the old worlds home, through the Unknown Regions: two of the first four on the way',
          planets: ['Ansion_GC', 'Utegetu_Nebula_GC', 'Jedha_GC', 'Lehon_GC']
        }
      },
      enough: 2,
      also: [worlds(16), wins(2, 'EMPIRE')]
    }),
    // (it starts with two of them)
    goal('foundries', 'Relight the foundries', 3, {
      planets: ['Geonosis_GC', 'Mustafar_GC', 'Cato_Neimoidia_GC', 'Utapau_GC', 'Felucia_GC'],
      ways: {
        east: { label: 'Relight three foundries, whichever is nearest' },
        west: { label: 'Relight three foundries, by the Unknown Regions and the south to Geonosis', toward: ['Geonosis_GC'] }
      },
      enough: 2,
      also: [worlds(22), foundryYards(2)]
    }),
    goal('congress', 'The Congress returns to Raxus', 1, {
      planets: ['Raxus_GC'],
      must: ['Raxus_GC'],
      ways: { east: {}, west: {} },
      enough: 2,
      also: [worlds(26), takes(3)]
    }),
    goal('clone-wars', 'Finish the Clone Wars: two of Coruscant, Kuat and Kamino', 2, { planets: ['Coruscant_GC', 'Kuat_GC', 'Kamino_GC'] })
  ],
  SITH: () => minorGoals('The ancient sites', { planets: ['Korriban_GC', 'MalachorV_GC', 'Yavin_GC'] }).map(feudWith('CSA')),
  CSA: () => minorGoals('Rich worlds for the Authority', { select: (g, side) => richOf(g, side), freeze: true }),
  HAPAN: () =>
    minorGoals('Close the Cluster’s borders', {
      select: (g, side) => nearbyOf(g, side, ['INDEPENDENTS', 'PIRATES'], MINOR_REACH),
      freeze: true
    }).map(feudWith('CRIMINALUNDERWORLD')),
  // decision 237: Hutt space first, whoever holds it, then everyone
  MANDALORIANS: () => {
    const [, expand] = minorGoals('', {}),
      crusade = goal('crusade', 'The crusade for Hutt space, then war on everyone', 1, {
        select: crusadeTargets,
        march: true
      });
    return [expand, ...[2, 3, 4, 5].map(era => ({ ...crusade, id: 'crusade-' + era }))];
  }
};

/** The Empire's last goal once it is the Dark Empire (war/darkempire.js): every other main faction, nearest first. */
const DARK_GOAL = goal('dark-empire', 'The Dark Empire: take back the galaxy', 1, {
  select: (g, side) =>
    nearestHeld(
      g,
      side,
      MAJORS.filter(m => m !== key(side.faction))
    )
});

/** A minor faction (decision 89): hold home, take the free worlds near it, its own cause, then the weakest major nearby. */
/** After home and the free worlds, a stage's goal while the side is in its feud (LEANS): the nearest worlds of `foe`. */
function feudWith(foe) {
  const select = (g, side) => nearestHeld(g, side, [foe]);
  return (stage, i) => (i < 2 ? stage : { ...stage, feud: { ...stage, planets: undefined, done: 1, freeze: false, select } });
}
function minorGoals(label, cause) {
  const strike = goal('strike-weakest', 'Strike the weakest major nearby', 0.25, { select: weakestMajor, freeze: true });
  return [
    goal('hold-home', 'Hold home', 1, { select: (g, side, ai) => [ai.player(side.faction)?.home].filter(i => i >= 0) }),
    goal('expand', 'Take the Independent and Pirate worlds nearby', 0.5, {
      select: (g, side) => nearbyOf(g, side, ['INDEPENDENTS', 'PIRATES'], MINOR_REACH).slice(0, REGION_TARGETS),
      freeze: true
    }),
    goal('cause', label, 0.3, cause),
    strike,
    { ...strike, id: 'strike-again' }
  ];
}

/** Decision 237: Hutt space, where the Consortium grew unopposed once the Hutts were folded away. */
export const HUTT_SPACE = [
  'NalHutta_GC',
  'Toydaria_GC',
  'Sleheyron_GC',
  'Varl_GC',
  'Circumtore_GC',
  'Shola_GC',
  'Syvris_GC',
  'Saleucami_GC'
];
/** How many of them the crusade takes before it turns on every other faction but the Hapans, the nearest worlds first, for good. */
export const CRUSADE_WORLDS = 5;
function crusadeTargets(g, side, ai) {
  const s = (ai.chains[key(side.faction)] ||= {}),
    hutts = g.planets.filter(p => real(p) && HUTT_SPACE.includes(p.name));
  if (!s.crusaded && hutts.filter(p => held(p, side)).length >= Math.min(CRUSADE_WORLDS, hutts.length)) {
    s.crusaded = true;
    ai.goalEvents?.push({ time: Math.round(ai.time), faction: side.faction, event: 'crusade-won' });
  }
  if (!s.crusaded) return hutts.map(p => p.index);
  const all = new Set(
    g.planets
      .map(p => key(p.owner))
      .filter(o => o && o !== 'NEUTRAL' && o !== key(side.faction) && !LEANS.MANDALORIANS.spares[o] && enemy(side.faction, o))
  );
  return nearestHeld(g, side, [...all]);
}

/** Whether two factions hold worlds one lane apart. */
export const borders = (g, a, b) =>
  g.planets.some(
    p =>
      real(p) &&
      key(p.owner) === key(a) &&
      (g.links[p.index] || []).some(l => real(g.planets[l.to]) && key(g.planets[l.to].owner) === key(b))
  );

/** The nearest worlds of the given owners to this side's own. */
function nearestHeld(g, side, owners) {
  const mine = g.planets.filter(p => real(p) && held(p, side)).map(p => p.index);
  const near = hopsFrom(g, mine, 40);
  return [...near.keys()]
    .filter(i => real(g.planets[i]) && owners.includes(key(g.planets[i].owner)))
    .sort((a, b) => near.get(a) - near.get(b) || a - b)
    .slice(0, REGION_TARGETS);
}

/** Planets of the given owners within `reach` hops of the side's own. */
function nearbyOf(g, side, owners, reach) {
  const mine = g.planets.filter(p => real(p) && held(p, side)).map(p => p.index);
  const near = hopsFrom(g, mine, reach);
  return [...near.keys()].filter(i => real(g.planets[i]) && owners.includes(key(g.planets[i].owner))).sort((a, b) => a - b);
}

/** The planets, near this side, of the major faction with the fewest ships among those it borders. */
function weakestMajor(g, side) {
  const ships = new Map();
  for (const f of g.fleets) ships.set(key(f.owner), (ships.get(key(f.owner)) || 0) + f.units.length);
  let best = null;
  for (const m of MAJORS) {
    if (m === key(side.faction)) continue;
    const theirs = nearbyOf(g, side, [m], STRIKE_REACH);
    if (theirs.length && (!best || (ships.get(m) || 0) < best.ships)) best = { ships: ships.get(m) || 0, theirs };
  }
  return best ? best.theirs.slice(0, REGION_TARGETS) : [];
}

const real = p => p && !p.background && !p.warPlaceholder && !p.destroyed;
const held = (p, side) => key(p.owner) === key(side.faction);

/** The richest planets this side doesn't hold (of the given owners, if any). */
function richOf(g, side, owners = null) {
  return g.planets
    .filter(p => real(p) && !held(p, side) && (owners ? owners.includes(key(p.owner)) : enemy(side.faction, p.owner)))
    .map(p => ({ p, v: planetCreditValue(p) || 0 }))
    .filter(e => e.v >= 1000)
    .sort((a, b) => b.v - a.v || a.p.index - b.p.index)
    .slice(0, RICH_TARGETS)
    .map(e => e.p.index);
}

/** Combat power of a world's defence that counts as one more jump on the way to an objective. */
const WAY_DEFENCE = 30000;

/** Hops from each planet to the nearest of `from`, over every lane, out to `limit`. */
function hopsFrom(g, from, limit) {
  const out = new Map(from.map(p => [p, 0]));
  let edge = [...from];
  for (let d = 1; d <= limit && edge.length; d++) {
    const next = [];
    for (const p of edge)
      for (const l of g.links[p] || [])
        if (!out.has(l.to)) {
          out.set(l.to, d);
          next.push(l.to);
        }
    edge = next;
  }
  return out;
}

/**
 * When an era ends (decision 184): when `majors` of the main factions still alive have met their checklists. A world
 * counts once it has been held for the era's `hold`, in galactic seconds (the first two eras are the war's short
 * opening by design; most of the war is eras 3 to 5); an objective once met stays met for the era. Every line
 * must be met, or `enough` of them where the era says so.
 */
export const ERA_RULES = { majors: 2, hold: [0, 300, 300, 600, 600], relief: 900 };

/**
 * PROVISIONAL (decision 332): how many lines of its checklist a main faction may leave unmet, one more for every `relief`
 * seconds the era has gone on. Never more than half of them: one goal that is out of reach doesn't hold the war for everybody.
 */
export const eraRelief = (ai, rules = ERA_RULES) =>
  rules.relief ? Math.max(0, Math.floor((ai.time - (ai.era?.since ?? ai.time)) / rules.relief)) : 0;
const linesNeeded = (all, enough, relief) => Math.max(Math.min(enough || all, Math.ceil(all / 2)), (enough || all) - relief);

/** How many of its goals a faction may leave unmet now; `chain`: its entry in ai.chains. */
export const mayMiss = chain => (chain?.needed && chain.checks?.length ? chain.checks.length - chain.needed : 0);

/** How long a world is held before it counts, in an era. */
export const holdTime = (level, rules = ERA_RULES) => rules.hold[level] ?? 600;
/** How long a goal that is met but doesn't count yet has been held, and has to be: [seconds, seconds], else null. */
export const goalHeld = (ai, c) => {
  const hold = holdTime(ai.era.level);
  return !c.done && c.met !== undefined && c.have >= c.need ? [Math.min(hold, Math.max(0, ai.time - c.met)), hold] : null;
};

/**
 * The shared era: `ai.era` = { level, since, ready: { faction: time }, tally: { faction: { won, taken } } }, the last
 * counting each main faction's battles won and worlds taken since the era began, by whom they were won or taken from.
 */
export function createEras(ai, log, rules = ERA_RULES, raise = raiseTech) {
  const g = ai.g,
    last = ERAS.length - 1;
  const start = level => {
    ai.era = { level, since: ai.time, ready: {}, tally: {} };
    g.warEra = level;
  };
  const tallyOf = k => ((ai.era.tally ||= {})[k] ||= { won: {}, taken: {} });
  const count = (what, by, from) => {
    const k = key(by);
    if (!ai.era || !MAJORS.includes(k) || k === key(from)) return;
    const t = (tallyOf(k)[what] ||= {});
    t[key(from)] = (t[key(from)] || 0) + 1;
  };
  /** A space battle ended (galacticstory.js battleFinished): `winner` indexes `owners`. */
  ai.battleFought = (owners, winner) => count('won', owners[winner], owners[1 - winner]);
  /**
   * And with more than two sides in it (`teams`: each one's factions; `winner`: a faction of the winning one): battleFought
   * counts one winner over one loser, `told`. The others it beat count against those, not as more battles.
   */
  ai.battleAlso = (teams, winner, told) => {
    const team = teams.find(t => t.some(f => key(f) === key(winner))),
      beaten = team && teams.filter(t => t !== team).flat();
    for (const f of team || []) {
      if (!ai.era || !MAJORS.includes(key(f))) continue;
      const first = told.some(o => key(o) === key(f)) ? told.find(o => key(o) !== key(f)) : beaten[0];
      if (!told.some(o => key(o) === key(f))) count('won', f, first);
      for (const o of beaten) if (key(o) !== key(first)) count('also', f, o);
    }
  };
  /** A world was taken (warai.js captured). */
  ai.worldTaken = (former, taker) => count('taken', taker, former);

  return {
    /** The current era, begun on the first think (a new war, or a save from before the eras). */
    begin() {
      if (!ai.era) {
        const techs = (g.players || []).filter(p => ERA_GOALS[key(p.faction)]).map(p => p.tech || 0);
        start(Math.min(last, Math.max(1, ...techs)));
      }
      g.warEra = ai.era.level;
      // a save whose war let a side go less far than it may now (the CIS, decision 466): it catches up with the era
      for (const p of g.players || [])
        if (ERA_GOALS[key(p.faction)] && (p.tech || 0) < Math.min(ai.era.level, p.maxTech ?? 0)) raise(ai.game, p.faction, ai.era.level);
      return ai.era.level;
    },
    /**
     * Goes through a main faction's checklist, and ends the era when enough of them have met theirs. `named` is how the
     * era's named worlds stand: { have, need }. The list is kept in `s.checks` for the panel: { id, label, have, need, done }.
     */
    judge(side, s, now, named) {
      const k = key(side.faction);
      if (!MAJORS.includes(k)) return;
      if (s.era !== ai.era.level) {
        s.era = ai.era.level;
        s.checks = [];
      }
      if (!now.also) return;
      const ctx = {
        g,
        side,
        owned: g.planets.filter(p => real(p) && held(p, side)),
        tally: tallyOf(k)
      };
      const lines = [
        ...(now.steerOnly ? [] : [{ id: now.id, label: now.label, hold: true, need: named.need, have: () => named.have, at: named.at }]),
        ...now.also
      ];
      s.checks = lines.map(line => {
        const old = s.checks.find(c => c.id === line.id),
          have = Math.min(line.need, line.have(ctx)),
          c = { id: line.id, label: line.label, have, need: line.need, done: !!old?.done, ...(line.at?.length ? { at: line.at } : {}) };
        if (c.done) return c;
        if (have >= line.need) {
          c.met = old?.met ?? ai.time;
          c.done = !line.hold || ai.time - c.met >= holdTime(ai.era.level, rules);
          if (c.done) log(side, { event: 'objective', target: line.id });
        }
        return c;
      });
      s.needed = linesNeeded(s.checks.length, now.enough, eraRelief(ai, rules));
      if (s.checks.filter(c => c.done).length >= s.needed && ai.era.ready[k] === undefined) {
        ai.era.ready[k] = ai.time;
        log(side, { event: 'era-met', target: `era ${ai.era.level}` });
      }
      if (ai.era.level >= last) return;
      // one without a checklist for this era can't be ready, so the era doesn't wait for it (decision 469)
      const alive = MAJORS.filter(m => ERA_GOALS[m]?.()[ai.era.level - 1]?.also && g.planets.some(p => real(p) && key(p.owner) === m));
      if (!alive.length || alive.filter(m => ai.era.ready[m] !== undefined).length < Math.min(rules.majors, alive.length)) return;
      const level = ai.era.level + 1;
      start(level);
      log(side, { event: 'era', target: `${level}: ${ERAS[level].name}` });
      // every faction together, up to the last tech its own roster has
      for (const p of g.players) if (ERA_GOALS[key(p.faction)] && (p.tech || 0) < level) raise(ai.game, p.faction, level);
      ai.game?.warEraBegan?.(level);
    }
  };
}

export function createGoals(ai) {
  const g = ai.g;
  const byName = new Map(g.planets.map(p => [p.name, p.index]));
  const warned = new Set();
  const feuds = new Map(); // decision 238: which sides are in their feud, by faction key
  const log = (side, what) => {
    const e = { time: Math.round(ai.time), faction: side.faction, ...what };
    ai.goalEvents.push(e);
    if (ai.goalEvents.length > 200) ai.goalEvents.shift();
  };

  const stateOf = side => {
    const k = key(side.faction);
    if (!ERA_GOALS[k]) return null;
    let s = ai.chains[k];
    if (!s) {
      s = ai.chains[k] = {};
      log(side, { event: 'start', stage: ERA_GOALS[k]()[0].id });
    }
    // the capital isn't saved with the galaxy: set it again
    if (k === 'REBELALLIANCE') setRebelHome(g, side.faction, ai.ending?.republic === undefined ? [] : REPUBLIC_CAPITALS);
    // nor is a fixed one (the CIS's Muunilinst or Mustafar, war/starts.js)
    if (WAR_STARTS_CAPITAL.has(k)) setWarCapitals(g);
    return s;
  };
  const goalsOf = (side, s) => {
    const goals = ERA_GOALS[key(side.faction)]();
    // the Dark Empire's campaign is for the whole galaxy (decision 72)
    if (key(side.faction) === 'EMPIRE' && ai.ending?.dark !== undefined) goals[goals.length - 1] = DARK_GOAL;
    if (goals.some(x => x.ways)) {
      s.way ||= ai.roll() < 0.5 ? 'east' : 'west'; // once a war, and saved with it
      return goals.map(x => (x.ways ? { ...x, through: CIS_WAYS[s.way], ...x.ways[s.way] } : x));
    }
    return feuds.get(key(side.faction)) ? goals.map(x => (x.feud ? { ...x.feud, id: 'feud-' + x.id } : x)) : goals;
  };
  const eras = createEras(ai, log);

  /** The objective planets of a goal, as indices; a `freeze` goal keeps the list it began with. */
  function objectives(side, stage, s) {
    if (!stage.freeze) return list(side, stage);
    s.fixed ||= {};
    return (s.fixed[stage.id] ||= list(side, stage)).filter(i => real(g.planets[i]));
  }
  function list(side, stage) {
    const out = new Set();
    for (const n of stage.planets || []) {
      const i = byName.get(n);
      if (i === undefined) {
        if (!warned.has(n)) {
          warned.add(n);
          log(side, { event: 'missing-planet', planet: n, stage: stage.id });
        }
        continue;
      }
      if (!real(g.planets[i])) continue;
      out.add(i);
      if (stage.neighbours) for (const l of g.links[i] || []) if (real(g.planets[l.to])) out.add(l.to);
    }
    for (const region of stage.regions || (stage.region ? [stage.region] : [])) {
      const mine = g.planets.filter(p => real(p) && held(p, side)).map(p => p.index);
      const near = hopsFrom(g, mine.length ? mine : [...out], 40);
      g.planets
        .filter(p => real(p) && region(p) && near.has(p.index))
        .sort((a, b) => near.get(a.index) - near.get(b.index) || a.index - b.index)
        .slice(0, REGION_TARGETS)
        .forEach(p => out.add(p.index));
    }
    if (stage.select) for (const i of stage.select(g, side, ai)) out.add(i);
    return [...out];
  }

  // per side: the bonus field for its open objectives, rebuilt each think
  const fields = new Map();

  function behaviour({ side }) {
    const s = stateOf(side);
    if (!s) return;
    const level = eras.begin(),
      feud = LEANS[key(side.faction)]?.feud;
    // decision 238: a feud with a neighbour comes before the later goals (and after home and the free worlds)
    feuds.set(key(side.faction), !!feud && borders(g, side.faction, feud.with));
    const goals = goalsOf(side, s);
    const now = goals[level - 1],
      targets = objectives(side, now, s),
      mine = targets.filter(i => held(g.planets[i], side)),
      // worlds destroyed since don't have to be held, and a named one that must be counts as the last still missing
      need = Math.max(
        targets.length ? 1 : 0,
        Math.min(targets.length, now.done <= 1 ? Math.ceil(now.done * targets.length - 1e-9) : now.done)
      ),
      missing = n => targets.includes(byName.get(n)) && !mine.includes(byName.get(n)),
      lacking = (now.must || []).some(missing),
      have = lacking ? Math.min(mine.length, need - 1) : mine.length;
    s.story = need ? Math.min(1, have / need) : 1;
    // (a short list is shown by name)
    eras.judge(side, s, now, { have, need, at: targets.length <= 12 ? targets : [] });
    // the named worlds held: on to what else is on the list, else to the next era's
    let open = targets,
      aimed = now;
    if (s.story >= 1) {
      const left = (now.also || []).filter(l => l.aim && s.checks?.some(c => c.id === l.id && !c.done));
      open = left.flatMap(l => l.aim(g, side, ai));
      if (!open.length && goals[level]) {
        aimed = goals[level];
        open = objectives(side, aimed, s);
      } else if (!open.length) open = targets;
    }
    s.goal = aimed.id;
    const left = open.filter(i => real(g.planets[i]) && !held(g.planets[i], side)),
      first = left.filter(i => aimed.toward?.some(n => byName.get(n) === i)),
      unmet = first.length ? first : left,
      must = [...(now.must || [])];
    let count = Math.max(1, need - have);
    // decision 470: the CIS wants the Star Forge once it knows of it
    if (key(side.faction) === 'CIS') {
      const p = g.planets[byName.get(FORGE.planet)];
      holdForge(ai);
      if (forgeFound(ai) && level >= FORGE_TECH.CIS && real(p) && !held(p, side) && !unmet.includes(p.index)) {
        unmet.push(p.index);
        must.push(p.name);
        count++;
      }
    }
    fields.set(key(side.faction), {
      worlds: unmet,
      label: aimed.label,
      hops: hopsFrom(g, unmet, GOAL_HOPS),
      way: MAJORS.includes(key(side.faction)) || aimed.march ? way(side, unmet, count, must, aimed.through) : new Set()
    });
  }

  /**
   * The worlds on the easiest routes to the `count` easiest of these, those that have to be held first. An objective can
   * be several jumps past the front, where its pull has faded: without this a side takes its neighbours for ever and
   * never sets out. A world costs a jump and one more for every WAY_DEFENCE of its defence, so a route goes round a
   * fortress.
   */
  function way(side, unmet, count, must = [], through = []) {
    const along = new Set(through.map(n => byName.get(n)));
    const cost = new Map(),
      from = new Map(),
      open = new Set(),
      out = new Set();
    for (const p of g.planets) if (real(p) && held(p, side)) cost.set(p.index, 0), open.add(p.index);
    if (!open.size || !unmet.length) return out;
    while (open.size) {
      let at = -1;
      for (const p of open) if (at < 0 || cost.get(p) < cost.get(at) || (cost.get(p) === cost.get(at) && p < at)) at = p;
      open.delete(at);
      for (const { to } of g.links[at] || []) {
        const p = g.planets[to];
        if (cost.has(to) && !open.has(to)) continue;
        if (!real(p) || held(p, side)) continue;
        const c = cost.get(at) + (1 + (ai.fightTools?.defence(to, side.faction) || 0) / WAY_DEFENCE) * (along.has(to) ? ALONG : 1);
        if (cost.has(to) && cost.get(to) <= c) continue;
        cost.set(to, c);
        from.set(to, at);
        open.add(to);
      }
    }
    const first = i => (must.some(n => byName.get(n) === i) ? 0 : 1);
    const picks = unmet
      .filter(i => cost.has(i))
      .sort((a, b) => first(a) - first(b) || cost.get(a) - cost.get(b) || a - b)
      .slice(0, count);
    for (const i of picks) for (let p = i; from.has(p); p = from.get(p)) out.add(p);
    return out;
  }

  /** The goal bonus for `side` taking planet p. */
  const leanPlanets = new Map(
    Object.entries(LEANS).map(([k, l]) => [k, new Set((l.planets || []).map(n => byName.get(n)).filter(i => i !== undefined))])
  );
  ai.goalBonus = (side, p) => {
    const k = key(side.faction),
      f = fields.get(k),
      d = f?.hops.get(p),
      lean = LEANS[k],
      planet = g.planets[p];
    let w = f?.way.has(p) ? 1 : d === undefined ? 0 : 0.5 ** d;
    w *= GOAL_BONUS * urgency(ai.time - ai.era?.since);
    if (lean && !held(planet, side) && (leanPlanets.get(k).has(p) || lean.favours?.(planet))) w += LEAN_BONUS;
    return w;
  };
  /** The worlds a side still wants for its goals, those on the way to the easiest of them, and the goal's name (missions.js). */
  ai.goalWorlds = side => {
    const f = fields.get(key(side.faction));
    return f ? { label: f.label, worlds: f.worlds, way: f.way } : null;
  };
  /** What a side adds to the odds it needs against an owner: its temper, or its feud's while that lasts. */
  ai.temper = (side, owner) => {
    const lean = LEANS[key(side.faction)];
    if (!lean) return 0;
    if (lean.feud && feuds.get(key(side.faction))) {
      if (key(owner) === lean.feud.with) return lean.feud.attackOdds;
      if (MAJORS.includes(key(owner))) return lean.feud.others;
    }
    return (lean.attackOdds || 0) + (lean.spares?.[key(owner)] || 0);
  };
  /** A minor faction's attack temper: { attackOdds, raider }, or null. */
  ai.lean = side => LEANS[key(side.faction)] || null;
  /** For reports: the goal the side steers by now, with its state. */
  ai.goalStage = side => {
    const s = ai.chains[key(side.faction)];
    if (!s) return null;
    const at = goalsOf(side, s).find(x => x.id === s.goal) || goalsOf(side, s)[0];
    return { ...s, id: at.id, label: at.label };
  };
  return behaviour;
}
