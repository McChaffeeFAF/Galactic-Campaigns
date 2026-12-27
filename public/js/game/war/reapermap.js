// Galactic War fork (GPL-3.0-or-later): the Dark Reaper on the galaxy map: the size of its model there, and the pink ring round
// each world its aura reaches (war/reaper.js, DESIGN.md §6 decision 256). Everyone sees the ring.
import * as THREE from 'three';
import { db } from '../../gamedata.js';
import { REAPER } from './heroshipdata.js';
import { VONG_MAP_SCALE } from './vongdata.js';
import { fleetModel } from './starmap.js';

/** The scale of a fleet's own model where that is a ship's battle model, or null. */
export const warFleetScale = file => {
  const name = String(file).toUpperCase();
  return name === REAPER.model.toUpperCase() ? REAPER.mapScale : (VONG_MAP_SCALE[name] ?? null);
};

/** The marker of a fleet with no model of its own. */
const commonFleetModel = () => db.type('Galactic_Fleet')?.str('Galactic_Model_Name') || 'w_planet_fleet.alo';

/** Whether a fleet's model was loaded before a ship with a model of ours there joined it, or after one that has left. */
export function staleFleetModel(g, f, file) {
  const now = fleetModel(g, f);
  return now ? now.toUpperCase() !== String(file).toUpperCase() : f.units.length > 0 && file !== commonFleetModel();
}

// The model is a few dozen pixels wide there and its own lights are lost, so its heart gets a glow that isn't: part of the model,
// so it shows and hides with the fleet.
const HALO = 1700, // across, in the model's units
  HEART = 420; // how high above its middle: over the crown
let halo = null;
function haloTexture() {
  if (halo) return halo;
  const size = 64,
    c = document.createElement('canvas');
  c.width = c.height = size;
  const x = c.getContext('2d'),
    g = x.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [at, colour] of [
    [0, '#ffd9ef'],
    [0.14, '#ff5cb8'],
    [0.4, '#7a1450'],
    [0.7, '#22051a'],
    [1, '#000000']
  ])
    g.addColorStop(at, colour);
  x.fillStyle = g;
  x.fillRect(0, 0, size, size);
  return (halo = new THREE.CanvasTexture(c));
}

/** A fleet's model has been loaded for the map: a Dark Reaper's gets its glow. */
export function warFleetGlow(file, root) {
  if (String(file).toUpperCase() !== REAPER.model.toUpperCase()) return;
  // flat over the disc: the map is seen from above, and its WebGPU renderer draws no sprites
  const s = new THREE.Mesh(
    new THREE.PlaneGeometry(HALO, HALO),
    new THREE.MeshBasicMaterial({ map: haloTexture(), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false })
  );
  s.name = 'war reaper glow';
  s.position.set(0, 0, HEART);
  root.add(s);
}

export function drawReapMark(game, ctx, i, point, ui, ratio) {
  const row = game.ai.reap.worlds?.[i];
  if (!row) return;
  const [, here] = row,
    cx = point.x * ratio,
    cy = point.y * ratio,
    now = performance.now() / 1000,
    r = (here ? 34 : 30) * ui;
  ctx.save();
  // rings drawn inward: what it takes goes to it
  for (let k = 0; k < (here ? 3 : 2); k++) {
    const t = (now * 0.35 + k / (here ? 3 : 2)) % 1;
    ctx.strokeStyle = `rgba(255,51,173,${Math.sin(Math.PI * t) * (here ? 0.75 : 0.4)})`;
    ctx.lineWidth = (here ? 2.5 : 1.5) * ui;
    ctx.beginPath();
    ctx.arc(cx, cy, r * (1.25 - 0.55 * t), 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}
