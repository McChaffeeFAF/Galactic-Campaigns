// Galactic War fork (GPL-3.0-or-later): physically based light on hulls (war/pbr.js) comes and goes with Battle Effects.
//
//   node tools/test-war-hull-light.mjs
import assert from 'node:assert/strict';
import { env } from '../public/js/gpu/env.js';
import { families } from '../public/js/gpu/programs.js';
import { setFxChoice } from '../public/js/game/war/fxlevel.js';
import { hullLightDone, hullLightFor, hullMetal, METAL } from '../public/js/game/war/pbr.js';

env.programSources = { VERT: 'v', FRAG: 'f gl_FrontFacing', DEPTH_FRAG: 'z' };
const hull = {
  isShaderMaterial: true,
  vertexShader: 'v',
  fragmentShader: 'f gl_FrontFacing',
  defines: { BUMP: 1, COLORIZE: 1, HULL: 1 },
  uniforms: {}
};
const other = { ...hull, defines: { GLOSS: 1 } };
const family = m => families.filter(f => ['model', 'modelReflect'].includes(f.name) && f.match(m)).map(f => f.name);
const key = m => families.find(f => f.name === family(m)[0]).key(m, true);
const code = m => families.find(f => f.name === family(m)[0]).code(m, true);

const gpu = {},
  view = { gpu, drawn: 100, bgScene: { children: [] } },
  world = {};
const frame = (v = view, r = gpu, w = world) => {
  hullLightFor(v, r, w);
  const seen = { lit: !!env.hullLight, family: family(hull), key: key(hull), code: code(hull), other: key(other), sync: !!r.syncPipelines };
  hullLightDone(r);
  assert.equal(env.hullLight, null, 'nothing outside a battle frame is drawn with it');
  assert.ok(!r.syncPipelines, 'only the frame of a switch waits for its programs');
  return seen;
};

setFxChoice('off');
const off = frame();
assert.deepEqual([off.lit, off.family], [false, ['model']]);
assert.ok(!off.code.includes('hullLight'), 'off: the shader is the plain one');
setFxChoice('high');
const on = frame();
assert.deepEqual([on.lit, on.family, on.sync], [true, ['modelReflect'], true], 'the switch is made at once');
assert.ok(on.code.includes('col = hullLight('));
assert.notEqual(on.key, off.key, 'its programs are kept apart');
assert.equal(on.other, off.other, 'what is no hull stays as it was');
assert.equal(frame().sync, false);
setFxChoice('medium');
assert.equal(frame().lit, false, 'High only');
setFxChoice('high');
assert.equal(frame(view, gpu, null).lit, false, 'no battle');
assert.equal(frame({ ...view, comparing: true }).lit, false, 'the WebGL comparison');
assert.equal(frame({ ...view, groundView: {} }).lit, false, 'on the ground');
assert.equal(frame(view, {}).lit, false, 'WebGL');
assert.equal(hullMetal('any.dds'), METAL.usual);
assert.equal(hullMetal(undefined), METAL.usual);
setFxChoice('auto');
console.log('war hull light: ok');
