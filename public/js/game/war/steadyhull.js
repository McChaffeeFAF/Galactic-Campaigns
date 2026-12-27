// Galactic War fork (GPL-3.0-or-later): a ship's hull stays where the ship and its parts are (DESIGN.md §6 decision 412).
//
// Two things in the mod's data turned a whole ship as it was drawn, while its guns, engines and course stayed as they were:
//   - several ships (the Viscount, the Subjugators, the Hapan Nova, the Hammerhead) name a bone that carries all of the hull as their
//     turret, so the ship was drawn tilted, or turned right round, to what it fired at;
//   - the Broadside Cruiser was modelled anew but keeps clips made for the older model, which hold her hull a quarter turn off: she
//     flew side on.
// Such a turret isn't turned and such a clip isn't played. Stations, satellites, the Death Stars and craft are left alone.
const MOST = 0.3, // of what is drawn: no gun or hatch is as much of a ship
  TURNED = Math.PI / 4; // farther than this from how it rests is another model's hull, not a hatch or a trim

const isShip = unit => !unit.isFighter && unit.isMobile && !unit.type.categories().has('SUPER'),
  sizes = mesh => mesh.subs.reduce((n, { geometry }) => n + (geometry?.indices?.length || 0), 0);

const shares = new WeakMap();
/** How much of what a model draws hangs on each of its bones, from 0 to 1, by the bone's place in the model. */
export function hullShares(model) {
  let out = shares.get(model);
  if (out) return out;
  out = new Float64Array(model.bones.length);
  let all = 0;
  for (const mesh of model.meshes) {
    if (mesh.hidden || /shadow|collis|shield/i.test(mesh.name)) continue;
    const n = sizes(mesh);
    all += n;
    for (let b = mesh.bone; b >= 0; b = model.bones[b].parent) out[b] += n;
  }
  if (all) for (let b = 0; b < out.length; b++) out[b] /= all;
  shares.set(model, out);
  return out;
}

/** Whether a ship's own turret, the bone that turns or the one that tilts, carries its hull. */
export function hullIsTurret(unit, inst, ...bones) {
  return isShip(unit) && bones.some(bone => hullShares(inst.model)[inst.bones.indexOf(bone)] >= MOST);
}

const clips = new WeakMap();
/** Whether a clip was made for another model of a ship: it holds the hull, unmoving, far from how it rests. */
export function clipOfAnother(unit, inst, clip) {
  if (!isShip(unit)) return false;
  let known = clips.get(inst.model);
  if (!known) clips.set(inst.model, (known = new Map()));
  let is = known.get(clip);
  if (is !== undefined) return is;
  const share = hullShares(inst.model);
  is = clip.tracks.some(t => {
    if (t.rot || !t.defRot) return false;
    // (the bone the clip moves, as in ala.js AnimState: some models have two of a name)
    const own = inst.bones[t.index],
      bone = own?.name === t.name ? own : inst.boneByName.get(t.name.toUpperCase()),
      rest = bone?.userData.rest?.q;
    if (!rest || !(share[inst.bones.indexOf(bone)] >= MOST)) return false;
    const [x, y, z, w] = t.defRot,
      same = Math.abs(x * rest.x + y * rest.y + z * rest.z + w * rest.w) / (Math.hypot(x, y, z, w) || 1);
    return 2 * Math.acos(Math.min(1, same)) > TURNED;
  });
  known.set(clip, is);
  return is;
}
