// Galactic War fork (GPL-3.0-or-later): how a ship looks while Darth Nihilus feeds on its crew, and after (devour.js; DESIGN.md §6
// decision 253). Its lights and hull go dark as the crew die; then the whole, dead ship drifts off, without fire or explosion.
//
// Pictures only: nothing here touches the battle. render.js calls these; the simulation asks through world.fx (unitDim,
// emptyHull), which also reaches battles run in a worker or on a server.
const DARK = [0.02, 0.019, 0.026];
const MOST = 0.84; // how dark it gets: its plating can still be made out
const LIT = /LIGHT|WINDOW/, // the parts that shine: its lights flicker from FAIL on, and are out at the end
  FAIL = 0.65;
const PACE = 0.8; // the most it changes per second, so that steps of a quarter second don't show
const DRIFT = { seconds: 40, sink: 0.9, roll: 0.025, pitch: 0.012, slow: 12 };

/** The tint of a ship drawn in a batch (instances.js), or null: [r, g, b, share]. */
export const dimTint = u => (u.warDim?.now > 0 ? [...DARK, u.warDim.now * MOST] : null);

export function unitDim(u, level) {
  if (!u || (!u.warDim && !(level > 0))) return;
  (u.warDim ||= { now: 0, want: 0 }).want = Math.max(0, Math.min(1, level));
}

/** Once a frame for a ship that has been dimmed. */
export function dimStep(u, dt) {
  const d = u.warDim,
    step = PACE * dt;
  d.now += Math.max(-step, Math.min(step, d.want - d.now));
  tintParts(u.obj, d);
  if (d.now > FAIL || d.dark) {
    d.dark = d.now > FAIL;
    const out = (d.now - FAIL) / (1 - FAIL);
    if ((d.flick = (d.flick || 0) - dt) <= 0 || !d.dark) {
      d.flick = 0.07;
      lights(u.model, () => !d.dark || Math.random() > out * 1.1);
    }
  }
  if (!(d.now > 0) && !(d.want > 0)) d.now = 0;
}

function lights(inst, on, which = LIT) {
  for (const [name, part] of inst?.meshByName || []) if (which.test(name)) part.visible = on();
}

/** Parts drawn on their own, not in a batch, take the tint as they are drawn; `d.now` is read each time. */
function tintParts(obj, d) {
  if (!obj || d.hooked === obj) return;
  d.hooked = obj;
  obj.traverse(o => {
    const uniform = o.isMesh && o.material?.uniforms?.tint;
    if (!uniform) return;
    const before = o.onBeforeRender,
      after = o.onAfterRender,
      tint = uniform.value.clone();
    let was = null;
    o.onBeforeRender = function (...a) {
      before.apply(this, a);
      const own = this.material.uniforms?.tint;
      if (!own || !(d.now > 0)) return;
      was = own.value;
      own.value = tint.set(...DARK, d.now * MOST);
      this.material.uniformsNeedUpdate = true;
    };
    o.onAfterRender = function (...a) {
      if (was) {
        this.material.uniforms.tint.value = was;
        this.material.uniformsNeedUpdate = true;
        was = null;
      }
      after.apply(this, a);
    };
  });
}

/** The dead ship itself, for the renderer's list of wrecks. `holder` has the ship's model, placed as the ship was. */
export function hulk(holder, inst, vx, vy) {
  tintParts(holder, { now: 1 });
  lights(inst, () => false, /LIGHT|WINDOW|ENGINE|GLOW/);
  return {
    holder,
    inst,
    state: null,
    proxies: [],
    age: 0,
    limit: DRIFT.seconds,
    path: null,
    wreck: null,
    end: '',
    size: 0,
    drift: { vx, vy }
  };
}

export function driftHulk(c, dt) {
  const left = Math.exp(-c.age / DRIFT.slow),
    p = c.holder.position;
  p.x += c.drift.vx * left * dt;
  p.y += c.drift.vy * left * dt;
  p.z -= DRIFT.sink * c.age * dt;
  c.holder.rotateX(DRIFT.roll * dt);
  c.holder.rotateY(DRIFT.pitch * dt);
}
