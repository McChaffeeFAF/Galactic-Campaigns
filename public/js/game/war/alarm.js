// Galactic War fork (GPL-3.0-or-later): a side's players are told when their capital is attacked, and when their side builds a Death
// Star and that shipyard is attacked (DESIGN.md §6 decisions 347 and 348).
//
// The Global AI runs the war, so all of it happened without a word: in a test war Coruscant and Byss fell while both of the Empire's
// players fought elsewhere. Looked at once a second as the AI thinks (warai.js), on the page of a war on one computer and on the host
// of a war for many; the words are notices.js `warAlarm`.
import { captor } from './capture.js';
import { MAIN_FACTIONS as PLAYED } from './mains.js';
import { CAPITALS } from './rebelcapitals.js';

const key = x => String(x || '').toUpperCase();
const same = (a, b) => key(a) === key(b);

/** What the shipyard alarm is for. */
const STARS = /^Death_Star(_II)?$/i;
/** Galactic seconds before the same world's alarm for an attack sounds again. PROVISIONAL */
export const ALARM_EVERY = 120;

/** A faction's capitals, as planet indexes: its home, and both of the two the Rebels and the CIS have (decisions 243 and 471). */
export function capitalsOf(g, faction) {
  const home = g.players.find(p => same(p.faction, faction))?.home,
    out = new Set(Number.isInteger(home) && g.planets[home] ? [home] : []);
  for (const n of CAPITALS[key(faction)] || []) out.add(g.planets.find(p => p.name === n && !p.background)?.index);
  out.delete(undefined);
  return out;
}

const starsOf = (g, faction) =>
  g.fleets
    .filter(f => same(f.owner, faction))
    .flatMap(f => f.units)
    .filter(u => STARS.test((u.carries || u.type).name));

/** Each think. What it remembers isn't saved: a loaded war looks around anew, and at worst says an attack twice. */
export function tendAlarms(ai) {
  const g = ai.g,
    s = (ai.alarms ||= { at: -Infinity, sites: new Map() });
  if (ai.time - s.at < 1 && ai.time >= s.at) return;
  const first = s.at === -Infinity; // (a loaded war's Death Star was begun before)
  s.at = ai.time;
  const tell = (what, p, detail) => ai.game?.warAlarm?.(what, g.planets[p], detail);
  for (const faction of PLAYED) {
    if (!g.players.some(p => same(p.faction, faction))) continue;
    const capitals = capitalsOf(g, faction),
      yards = new Map();
    for (const p of g.planets) {
      const q = p.production?.space?.find(q => STARS.test(q.type.name) && same(q.owner, faction));
      if (q) yards.set(p.index, q);
    }
    for (const p of new Set([...capitals, ...yards.keys()])) {
      const id = key(faction) + ':' + p;
      if (!s.sites.has(id)) {
        const held = same(g.planets[p].owner, faction);
        s.sites.set(id, { faction, p, held, had: held, attacked: null, told: -Infinity, star: null });
      }
    }
    for (const [id, site] of s.sites) {
      if (site.faction !== faction) continue;
      const planet = g.planets[site.p],
        capital = capitals.has(site.p),
        yard = yards.get(site.p),
        held = same(planet.owner, faction),
        about = { faction, capital, star: !!site.star };
      if (site.held && !held) {
        tell('lost', site.p, { ...about, by: planet.owner });
        Object.assign(site, { attacked: null, star: null });
      } else if (!site.held && held && capital) tell('back', site.p, { ...about, first: !site.had });
      site.held = held;
      site.had ||= held; // (as far as this look at the war goes back)
      if (held && yard && !site.star) {
        site.star = { had: new Set(starsOf(g, faction)) };
        if (!first) tell('star', site.p, { ...about, star: true, seconds: Math.round(yard.left ?? yard.total ?? 0) });
      } else if (held && !yard && site.star) {
        if (starsOf(g, faction).some(u => !site.star.had.has(u))) tell('built', site.p, about);
        site.star = null;
      }
      const zone = held ? ai.game?.warZones?.at?.(site.p) : null;
      if (zone && (capital || site.star)) {
        if (site.attacked !== zone.since && ai.time - site.told >= ALARM_EVERY) {
          const by = same(zone.attacker, faction) ? zone.defender : zone.attacker;
          tell('attack', site.p, {
            ...about,
            star: !!site.star,
            by,
            seconds: zone.running ? 0 : Math.max(0, Math.round(zone.until - g.time))
          });
          site.told = ai.time;
          site.attacked = zone.since; // (one that comes too soon after the last is told of when its time is up, if it still goes on)
        }
      } else if (!zone && site.attacked !== null && !(held && captor(g, site.p))) {
        // (with the enemy alone in orbit it is about to fall: capture.js looks every few seconds)
        if (held) tell('safe', site.p, about);
        site.attacked = null;
      }
      if (!capital && !yard && !zone) s.sites.delete(id);
    }
  }
}
