// Galactic War fork (GPL-3.0-or-later): the CIS's own missions, and how it finds the Star Forge (DESIGN.md §6 decision 470).
//
// Beside what every side's commanders are given (missions.js), the CIS's have:
//   army     hold the orbit of an old Clone Wars battlefield, whoever owns it, while its droids are dug out. Brings two droid squadrons
//   foundry  stand guard at one of its own shipyards. Ships ordered there are built faster for a while
//   envoy    be over the world Avi Singh talks from (envoy.js), while he talks. Pays if he wins the other world, not if he fails
//   forge    "The factory at the edge": stay over Lehon. It finds the Star Forge there, which the CIS can then build (starforge.js)
// `army` and `foundry` take their turn among the random missions every side has, on the same clock: its commanders are offered no more an
// hour than the others'. At a world of its own with no enemy near, a mission is worth little (`quiet`).
// No other faction is ever offered one. missions.js runs them with its own tools; the state is in the side's missions, and saved there.
//
// The computer's CIS finds the Star Forge too, by holding Lehon; and once anybody's stands there, all the galaxy knows. Until it is found
// nothing tells the CIS of it. When it was found is
// `ai.chains.CIS.forge`, saved with the goals.
import { FORGE, hasForge } from './starforge.js';
import { DROIDS, droidType } from '../cisships.js';
import { FOUNDRY } from '../foundry.js';

const key = x => String(x || '').toUpperCase();
const CIS = 'CIS';

/** PROVISIONAL, all of them. */
export const CIS_MISSIONS = {
  xp: { army: 80, foundry: 100, envoy: 120, forge: 150 },
  stay: 120, // seconds over the world, for each of them
  quiet: { xp: 50, reach: 2 }, // what one brings at a world of its own with no enemy's world this near and no battle there
  reach: 3, // jumps from its own worlds to a battlefield
  forge: { era: 2, near: 2 } // from this era on, with a world of its own this near Lehon
};
const M = CIS_MISSIONS;
export const CIS_KINDS = ['army', 'foundry', 'envoy', 'forge'];
/** Those that take their turn with the random missions (missions.js). */
export const CIS_TURNS = ['army', 'foundry'];
/** The battlefields of the Clone Wars on the map. */
export const BATTLEFIELDS = [
  'Geonosis_GC',
  'Felucia_GC',
  'Saleucami_GC',
  'Utapau_GC',
  'Jabiim_GC',
  'Boz_Pity_GC',
  'Rhen_Var_GC',
  'Mygeeto_GC',
  'Muunilinst_GC',
  'Christophisis_GC',
  'Ryloth_GC',
  'Kamino_GC',
  'Cato_Neimoidia_GC',
  'Kashyyyk_GC',
  'Dathomir_GC',
  'Rodia_GC',
  'Naboo_GC',
  'Ringo_Vinda_GC'
];

/** What each asks for, in words (missions.js missionWords): `at` and `other` name m.p and m.target. */
export const cisWords = (m, at, other, minutes) => ({
  army: () => ({
    title: `Wake the army at ${at}`,
    text: `Droids of the Clone Wars lie buried at ${at}. Keep your fleet over it for ${minutes(M.stay)}, or win a battle there, while they are dug out.`
  }),
  foundry: () => ({
    title: `Restart the foundry at ${at}`,
    text: `Guard the shipyard for ${minutes(M.stay)}, or win a battle there. Ships ordered at ${at} are then built ${Math.round(FOUNDRY.faster * 100)}% faster for ${minutes(FOUNDRY.seconds)}.`
  }),
  envoy: () => ({
    title: `Protect the envoy at ${at}`,
    text: `Avi Singh speaks to the people of ${other} from ${at}. Be there with your fleet for ${minutes(M.stay)} while he does. It counts if ${other} joins us.`
  }),
  forge: () => ({
    title: 'The factory at the edge',
    text: `Old Separatist charts mark a factory at ${at}, at the edge of the known galaxy, and say no more. Keep your fleet over it for ${minutes(M.stay)}.`
  })
});

const lehon = g => g.planets.find(p => key(p.name) === key(FORGE.planet));
export const forgeFound = ai => ai.chains?.[CIS]?.forge !== undefined;
/** Found: the CIS alone is told. `names`: the commanders who found it; `by`: whose stands there already, which told everybody. */
export function findForge(ai, names = [], by = undefined) {
  const p = lehon(ai.g);
  if (!p || forgeFound(ai)) return false;
  (ai.chains[CIS] ||= {}).forge = ai.time;
  ai.goalEvents?.push({ time: Math.round(ai.time), faction: CIS, event: 'forge-found', target: p.name });
  const s = ai.sides?.get?.(CIS)?.missions;
  if (s) s.list = s.list.filter(m => m.kind !== 'forge'); // (one who was looking for it has a part in `names`, or came too late)
  ai.game?.warForgeFound?.(p, { faction: CIS, names, ...(by ? { by } : {}) });
  return true;
}
/** The computer's ways to it, each think of the CIS: it holds Lehon, or somebody's Star Forge stands there (a save from before, too). */
export function holdForge(ai) {
  const p = lehon(ai.g);
  if (!p || p.destroyed || forgeFound(ai)) return;
  if (key(p.owner) === CIS) findForge(ai);
  else if (hasForge(p, p.owner)) findForge(ai, [], p.owner);
}
/** What stays to be done about it, for the CIS's own players (commanderui.js eraSection): found, and none of its own there yet. Else null. */
export function forgeLine(ai, g, faction, name) {
  const p = lehon(g);
  if (key(faction) !== CIS || !p || p.destroyed || !forgeFound(ai) || hasForge(p, faction)) return null;
  const held = key(p.owner) === CIS;
  return { p: p.index, held, label: `Hold ${name(p)}, where the Star Forge can be made to work for us` };
}

const yardAt = p => (p?.orbitalStructures || []).some(u => !u.dead && /SHIPYARD_CIS$/.test(key(u.type?.name)));

/** What a mission at p is worth now: little at a world of its own with no enemy near. `foes`: whether a world is an enemy's, as far as it knows. */
function worth(ai, side, kind, p, { mine, foes }) {
  const { g } = ai,
    full = M.xp[kind];
  if (!mine(side, g.planets[p]) || battleAt(ai, p)) return full;
  const near = new Map([[p, 0]]);
  for (const [i, d] of near)
    if (d < M.quiet.reach)
      for (const { to } of g.links[i] || [])
        if (!near.has(to)) {
          if (foes(side, g.planets[to])) return full;
          near.set(to, d + 1);
        }
  return Math.min(full, M.quiet.xp);
}
const battleAt = (ai, p) => !!ai.game?.warZones?.at?.(p);

/**
 * What there is to offer now, out of turn, as [kind, mission] pairs. `s`: the side's missions; `tools`: missions.js's own (playable, mine,
 * known, found, foes, near: jumps from the side's worlds, pick, commanders).
 */
export function cisOffers(ai, side, s, tools) {
  const { playable, mine, found, near, commanders } = tools;
  if (key(side.faction) !== CIS) return [];
  const { g } = ai,
    out = [],
    has = kind => s.list.some(m => m.kind === kind),
    edge = lehon(g);
  if (edge && !has('forge') && !forgeFound(ai) && playable(edge) && !mine(side, edge) && (ai.era?.level || 1) >= M.forge.era) {
    const there = commanders.some(c => !c.fleet()?.leg && c.fleet()?.planet === edge.index);
    if (there || (found(side, edge) && near(side, M.forge.near).has(edge.index))) out.push(['forge', { p: edge.index }]);
  }
  const on = ai.raxus?.on;
  if (on && !on.broken && !has('envoy'))
    out.push(['envoy', { p: on.at, target: on.p, about: on.p, xp: worth(ai, side, 'envoy', on.at, tools) }]);
  return out;
}

/** An `army` or a `foundry`, when it is its turn; null with no world for it. */
export function cisTurn(ai, side, kind, busy, tools) {
  const { playable, mine, known, found, near, pick } = tools,
    reach = kind === 'army' ? near(side, M.reach) : null,
    p = pick(
      ai.g.planets.filter(
        p =>
          playable(p) &&
          !busy.has(p.index) &&
          (reach ? BATTLEFIELDS.includes(p.name) && known(p) && found(side, p) && reach.has(p.index) : mine(side, p) && yardAt(p))
      )
    );
  // (a foundry's yard is its bonus)
  return p ? { p: p.index, bonus: reach ? 'droids' : undefined, xp: worth(ai, side, kind, p.index, tools) } : null;
}

/**
 * Looks at one of them: 'done', 'over', or nothing (missions.js look). `there`: the ids of the side's commanders over the world now;
 * `won`: of those who won a battle there since the last look; `dt` the seconds since.
 */
export function cisLook(ai, side, m, { there, won, dt, mine, names, foes }) {
  const { g } = ai,
    p = g.planets[m.p],
    stay = (id, n) => (m.who[id] = (m.who[id] || 0) + n),
    // (no time counts while a battle is fought or waits there: it could be over before the battle was)
    pass = () => {
      if (!battleAt(ai, m.p)) for (const id of there) stay(id, dt);
    },
    enough = () => {
      if (!Object.values(m.who).some(n => n >= M.stay)) return false;
      for (const id in m.who) if (m.who[id] < M.stay) delete m.who[id];
      return true;
    };
  if (won.length || battleAt(ai, m.p)) m.hot = true; // (it was no quiet watch, whatever comes after)
  m.xp = m.hot ? M.xp[m.kind] : worth(ai, side, m.kind, m.p, { mine, foes });
  if (m.kind === 'envoy') {
    const on = ai.raxus?.on;
    if (on && !on.broken && on.at === m.p && on.p === m.target) return void pass();
    // (his talks are over: won, or for nothing)
    return !on && mine(side, g.planets[m.target]) && enough() ? 'done' : 'over';
  }
  if (m.kind === 'foundry' && !(mine(side, p) && yardAt(p))) return 'over';
  if (m.kind === 'forge' && forgeFound(ai)) return 'over';
  pass();
  if (m.kind !== 'forge') for (const id of won) stay(id, M.stay);
  if (!enough()) return null;
  if (m.kind === 'forge') findForge(ai, names(Object.keys(m.who)));
  if (m.kind === 'foundry') side.missions.foundry = { p: m.p, until: g.time + FOUNDRY.seconds };
  return 'done';
}

/** Each think of the CIS: which yard works faster, where production reads it (also after a load). */
export function tendFoundry(ai, side) {
  const f = side.missions?.foundry;
  ai.g.warFoundry = f && f.until > ai.g.time ? f : null;
}

/** The droid squadrons a CIS commander can be given: two of one kind its side has the tech for, or null without room. */
export function wokenDroids(db, tech, room, pick) {
  const t = pick(
    Object.entries(DROIDS)
      .filter(([, d]) => d.tech <= tech)
      .map(([n]) => db.type(droidType(n)))
      .filter(t => t && t.num('Population_Value', 0) * 2 <= room)
  );
  return t ? [t, t] : null;
}
