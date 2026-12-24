// Galactic War fork (GPL-3.0-or-later): where a war battle's ships start (campaignbattle.js placeCampaignBattle).
//
// Upstream's arrange() steps its columns by a ship's length and its rows by its beam although the ships face along
// the rows, so long ships start inside each other, and it puts every super class ship on one spot. In a war battle
// each group of ships lines up abreast instead, by its real hulls (hulls.js): craft in front, then corvettes and
// frigates, then capital and mega ships (the largest in the middle), transports behind. The formation is centred on
// the entry area and moves as a whole, as little as it can, to be inside the map and clear of the station, the
// structures and the ships placed before it (another faction's, the other part of its side). A fleet with no such spot
// in its area has its ships placed one by one at the nearest free spot. No random draws: every peer gets the same.
import { SPACING, boxAt, boxesMeet, boxInside, isBackdrop, placedHull, takesRoom, unitBox } from './hulls.js';

/** The ranks, front to back, by campaignbattle.js shipClass. */
const RANKS = [[0, 1], [3, 4], [5, 6], [2]];
const BEARINGS = 16;

/** Largest in the middle, the rest to either side of it in turn. */
function centred(list) {
  const out = [];
  list.forEach((x, i) => (i % 2 ? out.push(x) : out.unshift(x)));
  return out;
}

/** The formation about its own centre: [{ u, h, f, l }], each hull's centre forward and left of it. A ship longer
 *  than the area's radius would hold its escorts far off ahead of it, so they line up at its side. */
export function warRanks(units, shipClass, radius, gap = SPACING.gap) {
  const width = 1.8 * radius,
    long = units.filter(u => 2 * placedHull(u.type).hl > radius),
    rest = units.filter(u => !long.includes(u));
  if (!long.length || !rest.length) return ranks(units, shipClass, width, gap);
  const a = ranks(long, shipClass, width, gap),
    side = list => Math.max(...list.map(p => Math.abs(p.l) + p.h.hw)),
    wa = side(a),
    b = ranks(rest, shipClass, Math.max(width - 2 * wa, width / 3), gap),
    wb = side(b);
  return [...a.map(p => ({ ...p, l: p.l + wb + gap / 2 })), ...b.map(p => ({ ...p, l: p.l - wa - gap / 2 }))];
}

function ranks(units, shipClass, width, gap = SPACING.gap) {
  const lines = [];
  for (const classes of RANKS) {
    const list = units
      .map((u, i) => ({ u, i, h: placedHull(u.type) }))
      .filter(x => classes.includes(shipClass(x.u.type)))
      .sort((a, b) => b.h.hl * b.h.hw - a.h.hl * a.h.hw || a.i - b.i);
    let line = null;
    const rank = [];
    for (const x of list) {
      const w = 2 * x.h.hw + gap;
      if (!line || line.w + w > width) rank.push((line = { list: [], w: 0, d: 0 }));
      line.list.push(x);
      line.w += w;
      line.d = Math.max(line.d, 2 * x.h.hl);
    }
    lines.push(...rank.reverse()); // the largest ships' line is the rearmost
  }
  const deep = lines.reduce((n, l) => n + l.d + gap, -gap),
    out = [];
  let front = deep / 2;
  for (const l of lines) {
    let left = l.w / 2;
    for (const { u, h } of centred(l.list)) {
      left -= h.hw + gap / 2;
      out.push({ u, h, f: front - l.d / 2, l: left });
      left -= h.hw + gap / 2;
    }
    front -= l.d + gap;
  }
  return out;
}

/**
 * The placer of a battle's starting ships: place(units, at, facing) gives [{ u, x, y }] as arrange() does. It keeps
 * the boxes it has handed out, so it serves every side of the battle.
 */
export function warFormations(w, areas, shipClass) {
  const placed = [];
  const radius = Math.max(...areas.map(a => a.r));
  return (units, at, facing) => {
    const c = Math.cos(facing),
      s = Math.sin(facing),
      taken = placed.concat(
        w.units
          .filter(u => !u.isMobile && takesRoom(u))
          .map(unitBox)
          .filter(Boolean)
      ),
      clear = b => boxInside(b, w) && !taken.some(o => boxesMeet(b, o, SPACING.gap));
    const spots = warRanks(
      units.filter(u => !isBackdrop(u.type)),
      shipClass,
      radius
    ).map(p => {
      // the origin that puts the hull's centre on its spot
      const f = p.f - p.h.ox,
        l = p.l - p.h.oy;
      return { u: p.u, h: p.h, x: at.x + c * f - s * l, y: at.y + s * f + c * l };
    });
    const boxes = (dx, dy) => spots.map(p => boxAt(p.h, p.x + dx, p.y + dy, facing));
    const search = (reach, step, ok) => {
      if (ok(0, 0)) return [0, 0];
      for (let r = step; r <= reach; r += step)
        for (let i = 0; i < BEARINGS; i++) {
          const a = facing + Math.PI + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * ((2 * Math.PI) / BEARINGS); // back first
          if (ok(Math.cos(a) * r, Math.sin(a) * r)) return [Math.cos(a) * r, Math.sin(a) * r];
        }
      return null;
    };
    const whole = search(radius, radius / 12, (dx, dy) => boxes(dx, dy).every(clear));
    const out = units.filter(u => isBackdrop(u.type)).map(u => ({ u, x: at.x, y: at.y }));
    for (const p of spots) {
      let d = whole;
      if (!d) d = search(4 * radius, 100, (dx, dy) => clear(boxAt(p.h, p.x + dx, p.y + dy, facing))) || [0, 0];
      const x = p.x + d[0],
        y = p.y + d[1],
        b = boxAt(p.h, x, y, facing);
      placed.push(b);
      if (!whole) taken.push(b);
      out.push({ u: p.u, x, y });
    }
    return out;
  };
}
