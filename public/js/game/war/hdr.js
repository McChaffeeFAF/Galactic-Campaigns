// Galactic War fork (GPL-3.0-or-later): battles drawn in high dynamic range (DESIGN.md §6 decision 286; post.js, hdrpost.js). The scene keeps
// what is brighter than white, so a turbolaser or an engine outshines a white hull: only that light glows, in two widths, and a
// shoulder brings it back to the screen, its hottest part towards white. All below the shoulder stays exactly as it was.
//
// WebGPU only (hdrgpu.js holds the shaders): browsers that draw with WebGL keep the picture they had.
export const HDR = {
  shoulder: 0.93, // brightness (0 to 1) up to which nothing changes
  from: 1.3, // what is brighter than this glows
  knee: 0.05, // and how softly that begins
  near: 1.6, // strength of the glow close by
  wide: 1.8, // and of the one that reaches far
  hot: 1.4, // how much brighter the brightest part of a light is drawn (all of it is white on a screen anyway)
  most: 7 // no light counts for more than this: a stack of explosions would fill the screen
};

// The two materials' fragment shaders: names only, by which hdrgpu.js knows them.
export const HDR_BRIGHT = 'war-hdr-bright';
export const HDR_COMBINE = 'war-hdr-combine';

/**
 * An ordinary target keeps each colour and alpha a shader gives between 0 and 1; one of high range does not, and a sky layer that
 * gives less than nothing, or more than all of its alpha, would darken what is behind it. So that is done here, in the shader:
 * only what is `light` may be brighter than white ('faded' by its alpha when it is drawn, or 'full').
 */
export function rangedOutput(code, light) {
  const entry = /@fragment\s+fn fs\(([^{]*)\)\s*->\s*@location\(0\)\s*vec4f\s*\{/.exec(code);
  if (!entry) return code;
  const args = entry[1],
    plain = args.replace(/@builtin\(\w+\)\s*/g, ''),
    names = plain.split(',').map(a => a.split(':')[0].trim());
  return (
    code.replace(entry[0], `fn fsRaw(${plain}) -> vec4f {`) +
    `
@fragment fn fs(${args}) -> @location(0) vec4f {
  let c = fsRaw(${names.join(', ')});
  ${
    light
      ? `let m = max(c.r, max(c.g, c.b))${light === 'faded' ? ' * clamp(c.a, 0.0, 1.0)' : ''};
  return vec4f(clamp(c.rgb * (1.0 + ${HDR.hot} * smoothstep(0.55, 1.0, m)), vec3f(0.0), vec3f(16.0)), clamp(c.a, 0.0, 1.0));`
      : 'return vec4f(clamp(c.rgb, vec3f(0.0), vec3f(1.0)), clamp(c.a, 0.0, 1.0));'
  }
}`
  );
}
