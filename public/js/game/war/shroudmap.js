// Galactic War fork (GPL-3.0-or-later): the shroud on the galaxy map (war/shroud.js, DESIGN.md §6 decision 264): a dark
// cloud over its home and the worlds it holds, two cold eyes over its home, and tendrils along the lanes, the longest toward the world
// it wants. It has no name and no mark of any side. `shroudLayout` says what goes where; the rest draws it.
import { shroudReach, shroudStrength } from './shroud.js';
import { shroudVeiled } from './shroudtaint.js';

/** A held world's ring and name, in place of its owner's colours. */
export const SHROUD_COLOURS = { ring: [0.2, 0.22, 0.18], ink: [0.64, 0.68, 0.58] };

const FEELERS = 3; // idle tendrils at each world

/**
 * What to draw. `at(i)` is a world's place on the screen, or null when it isn't shown; `links` are the galaxy's lanes; sizes are
 * in the map's own units. Returns { clouds: [{p, x, y, r}], tendrils: [{ax, ay, bx, by, reach, hunting, held}], eyes: {x, y, size} | null }.
 */
export function shroudLayout(ai, at, links) {
  const out = { clouds: [], tendrils: [], eyes: null },
    s = ai?.shroud;
  if (!s) return out;
  const strength = shroudStrength(ai),
    held = [s.home, ...s.worlds.filter(p => p !== s.home)],
    ends = p => (links[p] || []).map(l => l.to),
    tendril = (from, to, reach, hunting, held = false) => {
      const a = at(from),
        b = at(to);
      if (a && b) out.tendrils.push({ ax: a.x, ay: a.y, bx: b.x, by: b.y, reach, hunting, held });
    };
  for (const p of held) {
    const c = at(p);
    if (c) out.clouds.push({ p, x: c.x, y: c.y, r: p === s.home ? 58 + 62 * strength : 44 + 22 * strength });
    for (const to of ends(p).slice(0, FEELERS)) if (!held.includes(to) && to !== s.aim?.p) tendril(p, to, 0.2 + 0.2 * strength, false);
  }
  // from a world of its own beside the one it wants, else from home
  if (s.aim && !held.includes(s.aim.p))
    tendril(held.find(p => ends(p).includes(s.aim.p)) ?? s.home, s.aim.p, 0.25 + 0.75 * shroudReach(ai), true, !!s.aim.held);
  const home = at(s.home);
  if (home) out.eyes = { x: home.x, y: home.y - 58 - 26 * strength, size: 6 + 7 * strength };
  return out;
}

// ---- drawing -----------------------------------------------------------------------------------------------------------

// The labels are repainted ten times a second, so the smoke is drawn once and only turned, and all of it moves slowly.
let smoke = null;
function smokeImage() {
  if (smoke) return smoke;
  const size = 256,
    c = document.createElement('canvas');
  c.width = c.height = size;
  const x = c.getContext('2d'),
    puff = (px, py, r, colour, a) => {
      const g = x.createRadialGradient(px, py, 0, px, py, r);
      g.addColorStop(0, `rgba(${colour},${a})`);
      g.addColorStop(1, `rgba(${colour},0)`);
      x.fillStyle = g;
      x.fillRect(px - r, py - r, r * 2, r * 2);
    };
  for (let k = 0; k < 46; k++) {
    const turn = k * 2.39996,
      d = 82 * Math.sqrt((k + 0.5) / 46),
      r = 44 - (d / 82) * 14;
    puff(128 + Math.cos(turn) * d, 128 + Math.sin(turn) * d, r, k % 5 === 2 ? '74,82,68' : '2,3,5', k % 5 === 2 ? 0.2 : 0.34);
  }
  return (smoke = c);
}

const now = () => performance.now() / 1000;
const layoutOf = (game, ratio) =>
  shroudLayout(
    game.ai,
    i => {
      const p = game.planetViews[i]?.show && game.overlayPoint(game.galaxy.planets[i].pos);
      return p ? { x: p.x * ratio, y: p.y * ratio } : null;
    },
    game.galaxy.links
  );

function drawTendril(ctx, t, ui, time) {
  const dx = t.bx - t.ax,
    dy = t.by - t.ay,
    long = Math.hypot(dx, dy);
  if (!long) return;
  const strands = t.hunting && !t.held ? 4 : 2; // kept from the world it wants, it is thin and pale
  for (let k = 0; k < strands; k++) {
    const reach = t.reach * (1 - 0.13 * k),
      sway = Math.min(9 * ui, long * 0.12) * (k % 2 ? -1 : 1);
    let px = t.ax,
      py = t.ay;
    for (let j = 1; j <= 18; j++) {
      const u = j / 18,
        w = Math.sin(u * 8 - time * 0.9 + k * 1.7) * sway * Math.sin(Math.PI * u),
        qx = t.ax + dx * u * reach - (dy / long) * w,
        qy = t.ay + dy * u * reach + (dx / long) * w;
      // thin and pale at the tip, and a dark edge so that it reads over a bright sky
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(qx, qy);
      const thick = (t.hunting ? 3.2 : 2) * ui * (1 - 0.75 * u);
      ctx.lineWidth = thick + 2.5 * ui;
      ctx.strokeStyle = 'rgba(2,3,5,0.5)';
      ctx.stroke();
      ctx.lineWidth = thick;
      ctx.strokeStyle = `rgba(206,212,190,${(t.hunting && !t.held ? 0.85 : 0.4) * (k ? 0.6 : 1)})`;
      ctx.stroke();
      px = qx;
      py = qy;
    }
  }
}

/** Under the worlds' names and rings: the shroud and its tendrils. */
export function drawShroud(game, ctx, ui, ratio) {
  if (!game.ai?.shroud) return;
  const { clouds, tendrils } = layoutOf(game, ratio),
    time = now(),
    image = smokeImage();
  ctx.save();
  ctx.lineCap = 'round';
  for (const c of clouds)
    for (let k = 0; k < 3; k++) {
      const r = c.r * ui * (1 + 0.05 * Math.sin(time * 0.5 + k * 2)) * (1 - 0.16 * k);
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.rotate(time * [0.05, -0.08, 0.11][k] + k * 2 + c.p); // by the world, not its place on the screen: that moves with the map
      ctx.drawImage(image, -r, -r, r * 2, r * 2);
      ctx.restore();
    }
  for (const t of tendrils) drawTendril(ctx, t, ui, time);
  // how much of its influence is lifted at a world, and a closed ring where no ship finds the way in
  for (const c of clouds) {
    const left = game.ai.shroud.taint?.[c.p],
      home = c.p === game.ai.shroud.home,
      ring = (from, to, colour, wide) => {
        ctx.beginPath();
        ctx.arc(c.x, c.y, 30 * ui, from, to);
        ctx.lineWidth = wide * ui;
        ctx.strokeStyle = colour;
        ctx.stroke();
      };
    if (home && shroudVeiled(game.ai))
      for (let k = 0; k < 3; k++) ring(time * 0.1 + k * 2.1, time * 0.1 + k * 2.1 + 1.7, 'rgba(206,212,190,0.55)', 2);
    if (!home && left < 1) {
      ring(0, Math.PI * 2, 'rgba(2,3,5,0.6)', 5);
      ring(-Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (1 - left), 'rgba(170,215,255,0.95)', 3);
    }
  }
  ctx.restore();
}

/** Over the worlds: its eyes. */
export function drawShroudEyes(game, ctx, ui, ratio) {
  if (!game.ai?.shroud) return;
  const { eyes } = layoutOf(game, ratio);
  if (!eyes) return;
  const time = now(),
    home = game.overlayPoint(game.galaxy.planets[game.ai.shroud.home].pos),
    y = home.y * ratio + (eyes.y - home.y * ratio) * ui,
    size = eyes.size * ui,
    open = time % 9 > 8.7 ? 0.15 : 1;
  ctx.save();
  for (const side of [-1, 1]) {
    const x = eyes.x + side * size * 2.1,
      disc = (colour, r) => {
        const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
        g.addColorStop(0, `rgba(${colour},0.9)`);
        g.addColorStop(1, `rgba(${colour},0)`);
        ctx.fillStyle = g;
        ctx.fillRect(-r, -r, r * 2, r * 2);
      };
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(side * 0.22); // slanting down to the middle
    ctx.save();
    ctx.scale(1.35, 1);
    disc('1,1,3', size * 2.1); // its socket
    ctx.scale(1, 0.5 * open);
    disc('150,178,205', size * 1.25);
    ctx.restore();
    // an almond, and the star in it
    ctx.fillStyle = '#d3e2f2';
    ctx.beginPath();
    ctx.moveTo(-size * 1.3, 0);
    ctx.quadraticCurveTo(0, -size * 0.62 * open, size * 1.3, 0);
    ctx.quadraticCurveTo(0, size * 0.62 * open, -size * 1.3, 0);
    ctx.fill();
    ctx.beginPath();
    for (let k = 0; k < 8; k++) {
      const a = (k * Math.PI) / 4,
        r = size * (k % 2 ? 0.14 : k % 4 ? 0.95 : 0.3) * (0.95 + 0.05 * Math.sin(time * 1.3 + side));
      ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r * open);
    }
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}
