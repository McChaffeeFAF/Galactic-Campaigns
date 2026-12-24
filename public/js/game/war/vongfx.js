// Galactic War fork (GPL-3.0-or-later): the Yuuzhan Vong's light in battle (DESIGN.md §6 decision 273): a violet glow on each dovin
// basal, stronger on those that move the ship, green on the Spore Ship's sacs, embers in the Dreadnought's cracks, all slowly
// breathing. A flaring basal, one of a ship that is being shot at, would be the battle's business: these only breathe.
//
// They go into the batch of soft lights render.js draws its engine glows and sparks with, so all ships together are one draw
// that was there already, in WebGL and WebGPU alike. Pictures only: nothing in the battle reads any of it.
import * as THREE from 'three';

const VIOLET = [0.56, 0.22, 1],
  PALE = [0.86, 0.66, 1],
  GREEN = [0.36, 0.9, 0.12],
  EMBER = [1, 0.3, 0.06];
// `size`: of the part's own; `least`: of the way to the eye, so a ship afar still shows its light; `power`: brightness; `most`: lights of a kind on one ship
const BASAL = { rgb: VIOLET, size: 2.6, least: 0.0055, power: 0.62, most: 8 },
  ENGINE = { rgb: VIOLET, size: 3.1, least: 0.012, power: 0.95, most: 3, engine: true },
  SAC = { rgb: GREEN, size: 2.3, least: 0.003, power: 0.42, most: 12 },
  CRACK = { rgb: EMBER, size: 1.9, least: 0, power: 0.42, most: 12 };
const CROWD = 4200; // lights in the batch (6,000 at most) past which only engines are lit

// The models (tools/war-art/vong_*.py) name a bone for each light: its kind, a number, and its size in tenths. A fighter's is TAIL.
const LAMPS = { BASAL, DRIVE: ENGINE, SAC, CRACK },
  LAMP = /^(BASAL|DRIVE|SAC|CRACK|TAIL)_\d+_R(\d+)$/i;

const lightsOf = new WeakMap(); // a parsed model -> its lights
const _v = new THREE.Vector3(),
  _w = new THREE.Vector3();

/** Where a model has its lights: { bone, r, look, own }; a fighter's list is empty but for `craft`, { bone, r }. */
export function vongLights(model) {
  let list = lightsOf.get(model);
  if (list) return list;
  list = [];
  const found = new Map();
  model.bones?.forEach((b, bone) => {
    const [, kind, tenths] = LAMP.exec(b.name) || [];
    if (!kind) return;
    const r = tenths / 10,
      look = LAMPS[kind.toUpperCase()];
    if (!look) list.craft = { bone, r };
    else found.set(look, [...(found.get(look) || []), { bone, r, look, own: 0 }]);
  });
  for (const [look, lights] of found) list.push(...lights.sort((a, b) => b.r - a.r).slice(0, look.most));
  list.forEach((l, i) => (l.own = (i * 2.399) % 6.283));
  lightsOf.set(model, list);
  return list;
}

const _m = new THREE.Matrix4();
/** A bone of a model as it stands, from the model's root: a still ship's world matrices are not kept (instances.js). */
function standing(model, bone) {
  _m.identity();
  for (let b = model.bones[bone]; b && b !== model.root; b = b.parent) {
    if (b.matrixAutoUpdate) b.updateMatrix();
    _m.premultiply(b.matrix);
  }
  return _m.premultiply(model.root.matrix);
}

const placed = new WeakMap(); // a unit -> its lights' places in the ship

function placesOf(u, lights) {
  let p = placed.get(u);
  if (p && !u.anim && p.model === u.model) return p.at;
  if (!p || p.model !== u.model) placed.set(u, (p = { model: u.model, at: lights.map(() => new THREE.Vector3()) }));
  p.at.forEach((at, i) => at.setFromMatrixPosition(standing(u.model, lights[i].bone)));
  return p.at;
}

/**
 * Lights ship `u` this frame, into `batch` (render.js SpriteBatch); `opacity` as the fog leaves it. False for a ship that is not
 * theirs, and true for one that is: it has no other engine light.
 */
export function vongGlow(u, batch, time, camera, opacity = 1) {
  const model = u.model?.model;
  if (!model) return false;
  const lights = vongLights(model);
  if (!lights.length && !lights.craft) return false;
  if (u.hyper || u.warLeaving > 0) return true; // (warLeaving: hyperjump.js)
  const moving = u.engineAlive() ? 0.6 + 0.4 * Math.min(1, u.speed / (u.maxSpeed || 1) || 0) : 0.2,
    light = opacity * (1 - (u.warDim?.now || 0)), // (dark once its crew is devoured)
    beat = time * 1.5 + (u.id % 97) * 0.7;
  if (lights.craft) {
    const dot = Math.max(3, lights.craft.r * (u.scale || 1));
    _w.copy(placesOf(u, (lights.tail ||= [lights.craft]))[0]).applyMatrix4(u.obj.matrix);
    _v.copy(camera.position).sub(_w);
    _w.addScaledVector(_v, Math.min(0.5, (dot * 0.6) / (_v.length() || 1))); // (as below)
    batch.add(_w.x, _w.y, _w.z, dot * 1.7 * moving, ...VIOLET, 0.9 * light);
    return true;
  }
  const places = placesOf(u, lights),
    crowd = batch.count > CROWD,
    scale = u.scale || 1;
  for (let i = 0; i < lights.length; i++) {
    const { look, r, own } = lights[i];
    if (crowd && !look.engine) continue;
    const size = r * scale;
    _w.copy(places[i]).applyMatrix4(u.obj.matrix);
    // out of the hull towards the eye by its own height, or half of it would be cut off
    _v.copy(camera.position).sub(_w);
    const far = _v.length() || 1;
    _w.addScaledVector(_v, Math.min(0.5, (size * 1.1) / far));
    const breath = look.engine ? 0.9 + 0.1 * Math.sin(beat * 2.3 + own) : 0.78 + 0.22 * Math.sin(beat + own);
    batch.add(
      _w.x,
      _w.y,
      _w.z,
      Math.max(size * look.size, far * look.least) * (look.engine ? 0.8 + 0.2 * moving : 1) * (0.92 + 0.08 * breath),
      ...look.rgb,
      look.power * breath * (look.engine ? moving : 1) * light
    );
    if (look.engine) batch.add(_w.x, _w.y, _w.z, size * 1.15 * moving, ...PALE, 0.5 * breath * moving * light); // its white heart
  }
  return true;
}
