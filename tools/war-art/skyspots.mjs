// Galactic War fork (GPL-3.0-or-later): works out where on each space battle map a large thing in the sky can be seen clear of that
// map's planets, and prints a table for public/js/game/war/skyspots.js: the map's name, then the way to look from the middle of the
// field, in degrees (around, up). Nothing of the maps themselves is kept. It wants the open sky nearest the middle of the
// camera's usual view, which looks down; over a map whose planet fills that, the sky above the planet's edge.
//
//   node tools/war-art/skyspots.mjs [part/parts] [some of a map's name]     (parts run side by side; put their lines together)
import * as THREE from 'three';
import { bootWar } from '../../war/headless.mjs';

const mod = process.env.SWR_REMAKE || 'C:/Program Files (x86)/Steam/steamapps/workshop/content/32470/3372762649';
const [part, parts] = (process.argv[2] || '1/1').split('/').map(Number);
const war = await bootWar({ mod, seed: 1 });
const { loadMap } = await import('../../public/js/ted.js');
const { preloadModels, getModelData, buildModel } = await import('../../public/js/model.js');
const { scaleBattleMap } = await import('../../public/js/game/war/battlemap.js');

const RAD = Math.PI / 180,
  AWAY = 60000, // how far off the thing stands
  WIDE = 16, // its half width, in degrees
  STEP = 6,
  LOWEST = -72,
  HIGHEST = 12,
  WANT = [90, -48], // the upper middle of the usual view
  EYES = [
    [0, 0, 2000],
    [9000, 6000, 2000],
    [-9000, -6000, 2000]
  ].map(p => new THREE.Vector3(...p));
const turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2),
  paint = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
const way = (around, up) =>
  new THREE.Vector3(Math.cos(around * RAD) * Math.cos(up * RAD), Math.sin(around * RAD) * Math.cos(up * RAD), Math.sin(up * RAD));

const maps = new Map();
for (const p of war.galaxy.planets) {
  const m = p.type.str('Space_Tactical_Map').trim();
  if (m && !p.warPlaceholder) maps.set(m.toUpperCase(), m);
}
for (const [i, name] of [...maps.values()].entries()) {
  if (i % parts !== part - 1 || !name.toUpperCase().includes((process.argv[3] || '').toUpperCase())) continue;
  const map = scaleBattleMap(await loadMap(name)),
    scenery = map.objects.filter(
      o =>
        o.pos &&
        o.type.str('Space_Model_Name') &&
        !/^Death_Star_Position|Nebula/i.test(o.type.name) &&
        (o.type.bool('In_Background') || o.type.bool('Is_Decoration') || !o.type.behaviors().size)
    );
  await preloadModels(scenery.map(o => o.type.str('Space_Model_Name')));
  const things = [];
  for (const o of scenery) {
    const data = getModelData(o.type.str('Space_Model_Name'));
    if (!data) continue;
    const g = new THREE.Group();
    g.add(buildModel(data).root);
    // as main.js placeScenery
    g.position.set(o.pos[0], o.pos[1], o.pos[2] + o.type.num('Layer_Z_Adjust', 0));
    g.quaternion.setFromEuler(new THREE.Euler(...o.rot.map(d => d * RAD), 'ZYX')).multiply(turn);
    g.scale.setScalar(o.type.num('Scale_Factor', 1) * (o.scale || 1));
    g.updateMatrixWorld(true);
    const size = new THREE.Box3().setFromObject(g).getSize(new THREE.Vector3());
    if (Math.max(size.x, size.y, size.z) < 3000) continue; // asteroids, docks
    g.traverse(m => m.isMesh && ((m.material = paint), things.push(m)));
  }
  // which ways are blocked, from any of three places over the field
  const ray = new THREE.Raycaster(),
    cells = [];
  for (let up = LOWEST; up <= HIGHEST; up += STEP)
    for (let around = 0; around < 360; around += STEP) {
      const at = way(around, up),
        to = at.clone().multiplyScalar(AWAY);
      let hit = 0;
      if (things.length)
        for (const eye of EYES) {
          ray.set(eye, to.clone().sub(eye).normalize());
          if (ray.intersectObjects(things, false).length) hit++;
        }
      cells.push({ around, up, at, hit: hit / EYES.length });
    }
  const want = way(...WANT);
  let best = null;
  for (const c of cells) {
    let blocked = 0,
      n = 0;
    for (const d of cells) {
      const off = c.at.angleTo(d.at) / RAD;
      if (off > WIDE) continue;
      const weight = Math.cos(d.up * RAD); // the cells crowd together lower down
      n += weight;
      blocked += d.hit * weight;
    }
    c.blocked = blocked / n;
    c.cost = c.at.angleTo(want) / RAD + 260 * Math.max(0, c.blocked - 0.08);
    if (!best || c.cost < best.cost) best = c;
  }
  const bare = name.toUpperCase().replace(/^_SPACE_GC_|\.TED$/g, '');
  console.log(`  ${/^\w+$/.test(bare) ? bare : `'${bare}'`}: [${best.around}, ${best.up}], // ${Math.round(best.blocked * 100)}% covered`);
}
process.exit(0);
