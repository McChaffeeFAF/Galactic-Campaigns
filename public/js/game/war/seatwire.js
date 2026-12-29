// Galactic War fork (GPL-3.0-or-later): what a hosted war (war/warseats.mjs) and a page that joined it (seatlink.js) say to each other.
//
// Host to page: upstream's campaign stream (campaignstream.js), whose state is
//   { common: { galaxy, war }, personal: { seat, battle, canCall, gifts, missions, events }, through }
// A page that only watches says so in its hello (watch: true); its `battle` is { watch: [{ id, p }] }, the battles it can look in on.
// `galaxy` is the engine's own snapshot with its fleets by id, so one fleet more doesn't resend them all; `war` is what our map draws.
// Page to host: { k: 'war-order', o: { c, ... } }, the orders of ORDERS below and nothing else.
// A battle the player fights (war/seatbattles.mjs): the host opens it with { k: 'battle-open', id, p, me } and closes it with
// { k: 'battle-shut', id, why }, or tells its end with { k: 'battle-over', id }; in between { k: 'battle', id, m } carries what the battle's own network says (spacenet.js), both ways.
//
// The host never streams what a player isn't to know yet: only the parts of the Global AI's state named in warView leave it.

import { katanaView } from './katana.js';
import { malevolenceView } from './malevolence.js';
import { warStandings } from './warend.js';

/**
 * The chat's channels (decision 337), the owner's six: to everyone or the speaker's faction (`side`), and seen everywhere, or only by
 * who is on the galaxy map or in the speaker's battle (`at`). { c: 'say', text, to: <channel> }; who only watches adds `side`.
 */
/** The name the words of who only watches go under (decision 336); no commander may take it. */
export const HOST_NAME = 'The host';
export const CHANNELS = {
  global: { name: 'Global Chat', hint: 'To everyone, wherever they are' },
  faction: { name: 'Faction Global', side: true, hint: 'To your faction, wherever they are' },
  map: { name: 'Global GC', at: 'map', hint: 'To everyone on the galaxy map' },
  mapFaction: { name: 'Faction GC', at: 'map', side: true, hint: 'To your faction on the galaxy map' },
  battle: { name: 'Global Battle', at: 'battle', hint: 'To everyone in this battle' },
  battleFaction: { name: 'Faction Battle', at: 'battle', side: true, hint: 'To your faction in this battle' }
};

export const ORDERS = [
  'face',
  'place',
  'move',
  'build',
  'cancel',
  'rush', // an order of theirs, finished at once for credits
  'swap',
  'sell',
  'refit',
  'fit',
  'unfit',
  'perk',
  'skill',
  'respec', // prettier-ignore
  'name',
  'story',
  'avatar',
  'power',
  'stake',
  'paid',
  'donate', // credits to the faction (ai/gifts.js)
  'overflow', // what they have over so much goes to it by itself
  'say',
  'fight', // the battle the fleet is at
  'warp', // brings the fleet into the battle they watch, the scout first; with n: 1 all of it
  'scout', // the ship that goes into battles before the others
  'leave',
  'watch' // a page that only watches: the battle it wants to see
];

/** The fleets of a snapshot by id, and back. */
export const packFleets = list => ({ order: list.map(f => f.nid), by: Object.fromEntries(list.map(f => [f.nid, f])) });
export const unpackFleets = f => f.order.map(n => f.by[n]).filter(Boolean);

/** News for the page: a planet goes as its index. */
export function packArgs(g, args) {
  const pack = x => {
    if (!x || typeof x !== 'object') return x;
    if (Number.isInteger(x.index) && g.planets[x.index] === x) return { $p: x.index };
    if (Array.isArray(x)) return x.map(pack);
    return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, pack(v)]));
  };
  return args.map(pack);
}
export function unpackArgs(g, args) {
  const open = x => {
    if (x === null) return undefined; // (what JSON makes of a missing argument)
    if (typeof x !== 'object') return x;
    if (Number.isInteger(x.$p)) return g.planets[x.$p];
    if (Array.isArray(x)) return x.map(open);
    return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, open(v)]));
  };
  return args.map(open);
}

/** What the galaxy map draws of the war besides the engine's galaxy. */
const STATION = ['battles', 'next', 'dark', 'repair', 'aim', 'seal'];
/** What the map shows of Centerpoint Station. The rest of its state is about what may come of it, which nobody is told ahead. */
const station = s => (s ? Object.fromEntries(STATION.filter(k => s[k] !== undefined).map(k => [k, s[k]])) : null);

/** What everybody may know of a side's goals: how many it has and has met. Its own players get all of it (warseats.mjs `chain`). */
const brief = c => {
  const all = c.checks?.length || 0,
    met = c.checks?.filter(x => x.done).length || 0;
  return { era: c.era ?? null, checks: Array.from({ length: all }, (_, i) => ({ done: i < met })) };
};

export function warView(game) {
  const g = game.galaxy,
    ai = game.ai;
  return {
    speed: game.speed,
    era: g.warEra ?? null,
    sealed: g.warSealed ?? null,
    veiled: g.warVeiled ?? null,
    rates: g.warRates ?? {}, // (what a capital that moved changed: economy.js)
    homes: Object.fromEntries((g.players || []).map(p => [p.faction, p.home ?? -1])),
    log: g.warLog ?? {}, // the missions told so far (omens.js)
    score: warStandings(g).slice(0, 12),
    ai: {
      time: ai.time,
      era: ai.era ?? null,
      chains: ai.chains ? Object.fromEntries(Object.entries(ai.chains).map(([k, c]) => [k, brief(c)])) : null,
      reap: ai.reap ?? null,
      study: ai.study?.n ? { n: ai.study.n } : null, // (for his card: study.js)
      centerpoint: station(ai.centerpoint),
      shroud: ai.shroud ?? null,
      katana: katanaView(ai.katana), // (never its place before everyone is told)
      malevolence: malevolenceView(ai.malevolence),
      ending: ai.ending?.endsAt ? { endsAt: ai.ending.endsAt } : null
    },
    zones: [...(game.warZones?.zones.values() || [])].map(({ id, p, attacker, defender, since, until, players, sides, running }) => ({
      id,
      p,
      attacker,
      defender,
      since,
      until,
      players,
      sides,
      running: !!running // prettier-ignore
    }))
  };
}
