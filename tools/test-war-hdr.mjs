// Galactic War fork (GPL-3.0-or-later): high dynamic range keeps ordinary shaders within a screen's range (war/hdr.js), and its passes
// and the hull shading stay in step with their settings.
import assert from 'node:assert';
import { readFileSync, readdirSync } from 'node:fs';
import { rangedOutput, HDR } from '../public/js/game/war/hdr.js';

const code =
  'struct VOut { x: f32 }\n@fragment fn fs(v: VOut, @builtin(front_facing) facing: bool) -> @location(0) vec4f {\n  return vec4f(v.x);\n}';
const plain = rangedOutput(code, false),
  light = rangedOutput(code, 'full');
assert.match(plain, /fn fsRaw\(v: VOut, facing: bool\) -> vec4f \{/);
assert.match(plain, /@fragment fn fs\(v: VOut, @builtin\(front_facing\) facing: bool\) -> @location\(0\) vec4f/);
assert.match(plain, /fsRaw\(v, facing\)/);
assert.match(plain, /vec3f\(1\.0\)/, 'a hull is never brighter than white');
assert.match(light, /vec3f\(16\.0\)/, 'what adds light may be');
assert.equal(plain.match(/@fragment/g).length, 1);
assert.equal(rangedOutput('no shader', false), 'no shader');

// every fragment shader the game draws a battle with has the form it looks for
for (const dir of ['public/js/gpu/', 'public/js/game/war/', 'public/js/d3d9/'])
  for (const f of readdirSync(dir)) {
    if (!f.endsWith('.js') || f === 'hdr.js' || f === 'hdrgpu.js') continue;
    for (const m of readFileSync(dir + f, 'utf8').matchAll(/@fragment[^\n]*/g))
      assert.notEqual(rangedOutput(m[0], false), m[0], f + ': ' + m[0]);
  }
assert(HDR.from - HDR.knee > 1, 'white itself does not glow');
console.log('war hdr: ok');
