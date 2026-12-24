// Galactic War fork (GPL-3.0-or-later): each player's own build lane at every planet (decision 119).
//
// A player's order sits in the planet's p.production.space list like any other, marked with q.lane (the player's lane
// id). The list then holds lanes side by side: the Global AI's (orders without a lane) and one per player.
// stepProduction progresses the first order of every lane at once (laneHeads), so no lane ever waits behind another.
// Everything else about the space list holds for every lane unchanged: base-level checks, loss of the planet or its
// base, placement of the finished ship, saves and the lockstep hash. A player's orders are not the AI's (q.ai is
// false), so the Global AI's queue depth and budget (war/ai/spending.js) never count them. Upstream's game never sets
// q.lane, so there laneHeads is always [list[0]].

/** The first order of each lane in a production list, in list order (deterministic for lockstep). */
export function laneHeads(list) {
  if (!list.length) return [];
  if (!list.some(q => q.lane !== undefined)) return [list[0]];
  const seen = new Set(),
    out = [];
  for (const q of list) {
    const lane = q.lane ?? null;
    if (seen.has(lane)) continue;
    seen.add(lane);
    out.push(q);
  }
  return out;
}

/** A lane's orders at a planet, in build order. */
export const laneOrders = (p, lane) => (p?.production?.space || []).filter(q => q.lane === lane);
