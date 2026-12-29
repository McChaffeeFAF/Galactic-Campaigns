// Galactic War fork (GPL-3.0-or-later): players give credits to their faction (DESIGN.md §6 decision 380).
//
// A commander's credits are their own, and late in a war they have far more than their fleet can use, while the Global AI that runs their
// side saves for an hour. They may give to one of four things:
//   project    the superweapon the side saves for (saving.js, darkreaper.js): counts as put aside, so the side's own income goes back to
//              its fleets the sooner. No more is taken than it still needs
//   flagship   a mega ship for one of the side's main fleets, built once it is paid in full; the first giver picks the hull
//   chest      ships for the side's fleets, and nothing else
//   world      a world's station, its defences, then more ships for its garrison
// All but the first are kept outside the treasury until something is ordered with them (spending.js), so nothing else can take them.
// What can't be used where it was meant for goes to the chest. Giving earns no experience.
import { db } from '../../../gamedata.js';
import { creditCap } from '../../galacticeconomy.js';
import { aiProductionBlock, aiTypeBlocked } from '../../galacticproduction.js';
import { isMega, isSuperweapon } from './megaships.js';
import { catalogue } from './spending.js';

const key = x => String(x || '').toUpperCase();
/** PROVISIONAL, all of them. */
export const GIFTS = {
  least: 1000, // credits
  patience: 900, // galactic seconds a flagship's or a world's money waits after the last gift or order, before the chest gets it
  garrison: 1.5, // how far over its usual size a world's garrison may grow on gifts
  log: 8 // the last gifts the panel shows
};
export const GIFT_KINDS = ['project', 'flagship', 'chest', 'world'];

const PROJECTS = {
  deathStar: 'Death Star',
  deathStar2: 'second Death Star',
  galaxyGun: 'Galaxy Gun',
  starForge: 'Star Forge',
  hunter: 'Dawn of Liberty'
};
export const planetLabel = p => db.t(p?.type?.str?.('Text_ID')) || String(p?.name || '').replace(/_GC$/, '');
const typeLabel = t => db.t(t?.str?.('Text_ID')) || t?.name || '';

/** What a side's players have given and isn't spent yet; saved with the war (warai.js). */
export const giftsOf = side => (side.gifts ||= { chest: 0, flagship: null, worlds: {}, total: 0, by: {}, log: [] });

/** The superweapon a side saves for: { id, name, site, cost, have, blocked, add(n) }, or null. */
export function projectOf(side) {
  const s = side?.saving,
    r = side?.reaper;
  if (s && PROJECTS[s.id] && s.wanted > 0)
    return {
      id: s.id,
      name: PROJECTS[s.id],
      site: s.site,
      cost: s.wanted,
      have: Math.min(s.wanted, s.aside || 0),
      blocked: s.blocked || null,
      add(n) {
        s.aside = (s.aside || 0) + n;
        s.given = (s.given || 0) + n;
      }
    };
  if (!s && r?.since !== undefined && r.cost > 0)
    return {
      id: 'reaper',
      name: 'Dark Reaper',
      site: r.site,
      cost: r.cost,
      have: Math.min(r.cost, r.saved || 0),
      blocked: null,
      add(n) {
        r.saved = (r.saved || 0) + n;
        r.given = (r.given || 0) + n;
      }
    };
  return null;
}

const worldsOf = (g, faction) => g.planets.filter(p => key(p.owner) === key(faction) && !p.destroyed && !p.background && !p.warPlaceholder);

/** A hero's ship, and the variants Remake has for other modes. */
const NOT_OFFERED = /^Arc_Hammer|(_Encounter|_MP|_Template)$/i;
/** The mega ships a side could build now: [{ type, cost }], the cheapest first. Any with a place free (decision 392), not the AI's own two. */
export function flagshipChoices(ai, side) {
  const { g } = ai,
    own = worldsOf(g, side.faction);
  return catalogue(side.faction)
    .map(c => c.type)
    .filter(
      t =>
        isMega(t) &&
        !NOT_OFFERED.test(t.name) &&
        !isSuperweapon(t) &&
        !aiTypeBlocked(g, side.faction, t) &&
        own.some(p => !aiProductionBlock(g, p.index, side.faction, t))
    )
    .map(type => ({ type, cost: type.num('Build_Cost_Credits', 0) }))
    .sort((a, b) => a.cost - b.cost);
}

/** Money into the treasury itself, as it is: no handicap of the side's changes a gift. Returns what fitted. */
export function toTreasury(g, faction, n) {
  const p = g.players.find(x => key(x.faction) === key(faction)),
    room = p ? Math.max(0, creditCap(g, p.faction) - p.credits) : 0,
    took = Math.min(n, room);
  if (took > 0) p.credits += took;
  return took;
}

const tell = (ai, side, what, more = {}) => ai.game?.warGift?.(what, { faction: side.faction, ...more });

/**
 * A commander gives `n` credits. `target`: the hull's name for a flagship that isn't picked yet, the world's index for a world.
 * `auto`: by itself on a payday (decision 460): no news of it, and one line in the log for as long as it goes on.
 * Returns { took } or { why }.
 */
export function give(ai, commander, kind, n, target = null, auto = false) {
  const side = ai?.sides?.get(key(commander.faction)),
    s = commander.state,
    { g } = ai || {};
  if (!side || !GIFT_KINDS.includes(kind)) return { why: 'That can’t be given to.' };
  if (!Number.isInteger(n) || n < GIFTS.least) return { why: `Give at least ${GIFTS.least} credits.` };
  if (!(s.credits >= n)) return { why: 'You don’t have that much.' };
  const gifts = giftsOf(side);
  let took = n,
    about = {};
  if (kind === 'project') {
    const p = projectOf(side);
    if (!p) return { why: 'Your side is not saving for a superweapon now.' };
    took = toTreasury(g, side.faction, Math.min(n, Math.ceil(p.cost - p.have)));
    if (!(took > 0)) return { why: 'It is paid for already.' };
    p.add(took);
    about = { name: p.name };
  } else if (kind === 'flagship') {
    let f = gifts.flagship;
    if (!f) {
      const pick = flagshipChoices(ai, side).find(o => key(o.type.name) === key(target));
      if (!pick)
        return { why: 'Your side can’t build that now: she needs a free place among your side’s mega ships and a yard that builds her.' };
      f = gifts.flagship = { type: pick.type.name, left: 0, cost: pick.cost };
    } else if (target && key(target) !== key(f.type)) return { why: `Your side is paying for a ${typeLabel(db.type(f.type))} first.` };
    took = Math.min(n, Math.max(0, Math.ceil(f.cost - f.left)));
    if (!(took > 0)) return { why: 'She is paid for already.' };
    f.left += took;
    f.at = ai.time;
    about = { name: typeLabel(db.type(f.type)) };
  } else if (kind === 'world') {
    const p = Number.isInteger(target) ? g.planets[target] : null;
    if (!worldsOf(g, side.faction).includes(p)) return { why: 'That world is not your side’s.' };
    const w = (gifts.worlds[target] ||= { left: 0 });
    w.left += took;
    w.at = ai.time;
    about = { p: target };
  } else gifts.chest += took;
  s.credits -= took;
  s.given = (s.given || 0) + took;
  gifts.total += took;
  const who = commander.name || 'A commander';
  // (by the seat, as names change; the name is what is shown)
  const mine = (gifts.by[s.id || 'me'] ||= { n: 0 });
  mine.n += took;
  mine.name = who;
  const by = s.id || 'me',
    line = auto && gifts.log.find(e => e.auto === by);
  if (line) {
    line.n += took;
    return { took };
  }
  gifts.log = [{ who, kind, n: took, t: Math.round(ai.time), ...about, ...(auto ? { auto: by } : {}) }, ...gifts.log].slice(0, GIFTS.log);
  if (auto) return { took };
  tell(ai, side, 'gave', { who, kind, n: took, ...about });
  return { took };
}

/** `n` of a purse's money pays for an order: it goes to the treasury, which pays while the order is built. */
export function pay(ai, side, purse, n) {
  const took = toTreasury(ai.g, side.faction, Math.min(purse.left, n));
  purse.left -= took;
  return took;
}
/**
 * The flagships being built with gifts: when one is lost with its yard, what wasn't built of her yet goes back to the players' flagship
 * (`laid`: { gift, type, p, left }, `left` what is still unpaid). Of a superweapon ({ gift, name, given, left }) it goes to the chest.
 */
export function laidDown(ai, side, player, q) {
  const { gifts } = side;
  if (!gifts.laid?.length) return;
  const jobs = new Map(
    ai.g.planets.flatMap(p => (p.production?.space || []).filter(j => j.gift && key(j.owner) === key(side.faction)).map(j => [j.gift, j]))
  );
  gifts.laid = gifts.laid.filter(x => {
    const job = jobs.get(x.gift);
    if (job) return (x.left = Math.max(0, job.cost - (job.paid || 0))), true;
    const back = Math.floor(Math.max(0, Math.min(x.left, player.credits - q.unpaid)));
    if (x.name) {
      const kept = Math.min(back, Math.round(x.given));
      player.credits -= kept;
      toChest(ai, side, kept, { name: x.name });
      return false;
    }
    player.credits -= back;
    tell(ai, side, 'lost', { type: x.type, p: x.p, n: back });
    if (back > 0 && !gifts.flagship)
      gifts.flagship = { type: x.type, left: back, cost: db.type(x.type)?.num('Build_Cost_Credits', 0) || back, at: ai.time };
    else gifts.chest += back;
    return false;
  });
}
/** What was meant for something that can't be had goes to the chest. */
export function toChest(ai, side, n, about) {
  if (!(n > 0)) return;
  giftsOf(side).chest += n;
  tell(ai, side, 'moved', { n: Math.round(n), ...about });
}

/**
 * Over the whole of `ai.superweaponReserve` (after darkreaper.js): when a superweapon given to is dropped unbuilt, as its world fell,
 * what was given goes to the chest and not to whatever comes next.
 */
export function createGifts(ai) {
  const all = ai.superweaponReserve;
  ai.superweaponReserve = (side, player, q, ...more) => {
    const before = [side.saving, side.reaper?.given > 0 ? { ...side.reaper, id: 'reaper' } : null].filter(x => x?.given > 0),
      seen = ai.goalEvents.at(-1),
      held = all(side, player, q, ...more);
    for (const was of before) {
      const reaper = was.id === 'reaper';
      if (reaper ? side.reaper.since !== undefined : side.saving?.id === was.id) continue;
      if (reaper) delete side.reaper.given;
      const from = ai.goalEvents.lastIndexOf(seen) + 1,
        bought = ai.goalEvents.slice(from).find(e => e.event === 'superweapon-queued' && key(e.faction) === key(side.faction)),
        name = reaper ? 'Dark Reaper' : PROJECTS[was.id];
      if (bought) {
        tell(ai, side, 'project', { name, n: Math.round(was.given) });
        // it is paid for while it is built: until then the gift is watched, as a flagship's is (laidDown)
        const job = (ai.g.planets?.find(p => p.name === bought.site)?.production?.space || [])
          .filter(j => j.ai && !j.gift && !j.paid && key(j.owner) === key(side.faction))
          .sort((a, b) => b.cost - a.cost)[0];
        if (job) {
          const gifts = giftsOf(side);
          job.gift = gifts.count = (gifts.count || 0) + 1;
          (gifts.laid ||= []).push({ gift: job.gift, name, given: was.given, left: job.cost });
        }
      } else {
        const back = Math.min(was.given, reaper ? was.saved || 0 : was.aside || 0, Math.max(0, player.credits - (q?.unpaid || 0)));
        player.credits -= back;
        toChest(ai, side, back, { name });
      }
    }
    return held;
  };
}

/** What a side's players see of it: plain data, for a page of a hosted war too. */
export function giftView(ai, faction) {
  const side = ai?.sides?.get(key(faction));
  if (!side) return null;
  const gifts = giftsOf(side),
    p = projectOf(side),
    { g } = ai,
    memo = (ai.giftChoices ||= new Map()),
    k = key(faction);
  // (looking through every yard for every hull: now and then will do)
  if (!(Math.abs((memo.get(k)?.time ?? -Infinity) - ai.time) < 5))
    memo.set(k, { time: ai.time, list: flagshipChoices(ai, side).map(o => ({ type: o.type.name, cost: o.cost })) });
  return {
    treasury: Math.round(g.players.find(x => key(x.faction) === k)?.credits || 0),
    strength: Math.round(100 * (1 - (side.shortfall ?? 0))),
    project: p && { name: p.name, site: p.site, cost: Math.round(p.cost), have: Math.round(p.have), blocked: !!p.blocked },
    flagship: gifts.flagship && { type: gifts.flagship.type, cost: gifts.flagship.cost, left: Math.round(gifts.flagship.left) },
    choices: memo.get(k).list,
    chest: Math.round(gifts.chest),
    worlds: Object.entries(gifts.worlds)
      .filter(([, w]) => w.left >= 1)
      .map(([i, w]) => ({ p: +i, left: Math.round(w.left) })),
    total: Math.round(gifts.total),
    by: Object.values(gifts.by)
      .sort((a, b) => b.n - a.n)
      .slice(0, 6),
    log: gifts.log
  };
}
