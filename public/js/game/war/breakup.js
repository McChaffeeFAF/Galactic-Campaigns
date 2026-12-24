// Galactic War fork (GPL-3.0-or-later): when a ship's own break-up, an animation of the mod's, comes to its point (shipdeath.js): the
// moment its hull first loses a part or comes apart, which effects go off with that, and when the last of the hull is gone. Read from
// the animation, once for each.
import * as THREE from 'three';
import { hullParts } from './shipcut.js';

const BLAST = /^pd_|explosion/i;
const known = new WeakMap();
const _m = new THREE.Matrix4(),
  _p = new THREE.Vector3();

/** Whether a bone is shown at frame `f`, going by it and all it hangs from. */
function shown(bone, root, tracks, f) {
  for (let b = bone; b && b !== root; b = b.parent) {
    const vis = tracks.get(b);
    if (vis && !((vis[f >> 3] >> (f & 7)) & 1)) return false;
  }
  return true;
}

/** { main, end, bursts }: seconds into the animation, Infinity where it never comes; `bursts` are places in inst.proxies. */
export function breakUp(clone) {
  const { inst, state } = clone;
  if (!state) return { main: 0, end: Infinity, bursts: [] };
  const { anim } = state;
  let found = known.get(anim);
  if (found) return found;
  state.pose();
  const root = inst.root,
    tracks = new Map(state.bound.filter(b => b.t.vis).map(b => [b.bone, b.t.vis])),
    all = hullParts(root)
      .filter(p => !p.lost)
      .map(({ mesh, geometry }) => {
        if (!geometry.boundingSphere) geometry.computeBoundingSphere();
        return { mesh, sphere: geometry.boundingSphere };
      }),
    most = all.reduce((n, a) => Math.max(n, a.sphere.radius), 0),
    parts = all.sort((a, b) => b.sphere.radius - a.sphere.radius),
    last = Math.max(1, anim.frames - 1);
  let gone = Infinity,
    end = Infinity;
  const there = parts.filter(a => shown(a.mesh, root, tracks, 0));
  for (let f = 1; f <= last && there.length && end === Infinity; f++) {
    const left = there.reduce((n, a) => n + shown(a.mesh, root, tracks, f), 0);
    if (left < there.length && gone === Infinity) gone = f / anim.fps;
    if (!left) end = f / anim.fps;
  }
  // or its parts move against each other
  let apart = Infinity;
  const now = state.time,
    first = [];
  for (let i = 0; i <= 14 && apart === Infinity && there.length > 1; i++) {
    state.time = Math.min(gone, anim.duration * 0.98) * (i / 14) ** 2;
    state.pose();
    root.updateMatrixWorld(true);
    _m.copy(there[0].mesh.matrixWorld).invert();
    there.forEach((a, k) => {
      if (!k || a.sphere.radius < most * 0.25) return;
      _p.copy(a.sphere.center).applyMatrix4(a.mesh.matrixWorld).applyMatrix4(_m);
      if (!i) first[k] = _p.clone();
      else if (_p.distanceTo(first[k]) > most * 0.04) apart = Math.min(apart, state.time);
    });
  }
  state.time = now;
  state.pose();
  root.updateMatrixWorld(true);
  // the effects that go off about then
  let main = Math.min(gone, apart);
  const starts = inst.proxies.map(p => {
    if (!BLAST.test(p.name)) return Infinity;
    let near = Infinity,
      before = shown(p.bone, root, tracks, 0);
    for (let f = 1; f <= last; f++) {
      const on = shown(p.bone, root, tracks, f);
      if (on && !before && Math.abs(f / anim.fps - main) < Math.abs(near - main)) near = f / anim.fps;
      before = on;
    }
    return near;
  });
  const near = starts.reduce((n, t) => (Math.abs(t - main) < Math.abs(n - main) ? t : n), Infinity);
  if (Math.abs(near - main) < 1.2) main = near;
  const bursts = starts.flatMap((t, i) => (Math.abs(t - main) < 0.4 ? [i] : []));
  known.set(anim, (found = { main, end, bursts }));
  return found;
}
