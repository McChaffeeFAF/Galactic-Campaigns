// Galactic War fork (GPL-3.0-or-later): a ring round a world on the galaxy map that closes with time, and a line of text by it: claims
// (sandboxzones.js, decision 443) and the war's events (wareventmap.js, decisions 450 and 451).
import { fontFamily } from '../../fonts.js';

export const clock = s => {
  const t = Math.max(0, Math.ceil(s));
  return String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0');
};
/** A side's colour as canvas has it. */
export const sideRgb = (game, faction) =>
  `rgb(${game
    .factionColor(faction)
    .slice(0, 3)
    .map(v => Math.round(v * 255))
    .join()})`;

/** `done`: how far it has closed, 0 to 1. `above`: the text goes over the world, not under it. */
export function drawRing(ctx, point, ui, ratio, { color, done, text, radius = 26, above = false }) {
  const cx = point.x * ratio,
    cy = point.y * ratio,
    r = radius * ui,
    from = -Math.PI / 2;
  ctx.save();
  ctx.lineWidth = 5 * ui;
  ctx.strokeStyle = 'rgba(0,0,0,.55)';
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = 3 * ui;
  ctx.strokeStyle = color;
  ctx.beginPath();
  ctx.arc(cx, cy, r, from, from + Math.PI * 2 * Math.min(1, Math.max(0, done)));
  ctx.stroke();
  ctx.font = `bold ${11 * 1.1 * ui}px ${fontFamily('EmpireAtWar-Medium')}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = above ? 'bottom' : 'top';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 3 * ui;
  ctx.strokeStyle = '#000';
  const y = above ? cy - r - 2 * ui : cy + 28 * ui;
  ctx.strokeText(text, cx, y);
  ctx.fillStyle = color;
  ctx.fillText(text, cx, y);
  ctx.restore();
}
