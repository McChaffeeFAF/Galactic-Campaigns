// Galactic War fork (GPL-3.0-or-later): how the effects of abilities are drawn (abilityfx.js). One text for both renderers: written in
// the part of GLSL that WGSL has too, and turned into WGSL by `wgsl` below for the WebGPU one (abilityfxgpu.js).
//
// Rules of that part: one variable to a line, no ?: and no changed parameters, braces round every branch, and no derivative
// but the `px` handed in.

/** The kinds of ribbon and square, and of shell. */
export const [BEAM, PLUME, GLOW, WAVE, PING, WELL, MARK, AURA, CHEVRON, STREAM, GRIP, FIN] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
export const [FLOW, WALL, PLATES, HOOP, GLITCH, CRACK, DRAIN, CLOAK, RALLY, STUN] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];

const shared = `
float hash2(vec2 p) {
  vec3 q = fract(vec3(p.x, p.y, p.x) * 0.1031);
  vec3 s = q + dot(q, q.yzx + 33.33);
  return fract((s.x + s.y) * s.z);
}
float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 g = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash2(i), hash2(i + vec2(1.0, 0.0)), g.x), mix(hash2(i + vec2(0.0, 1.0)), hash2(i + vec2(1.0, 1.0)), g.x), g.y);
}
float noise3(vec3 p) {
  float k = floor(p.z);
  float t = fract(p.z);
  float s = t * t * (3.0 - 2.0 * t);
  return mix(noise2(p.xy + k * vec2(37.1, 17.7)), noise2(p.xy + (k + 1.0) * vec2(37.1, 17.7)), s);
}
vec3 pal(float h) {
  if (h < 0.5) { return vec3(0.12, 0.72, 1.0); }
  if (h < 1.5) { return vec3(0.12, 0.34, 1.0); }
  if (h < 2.5) { return vec3(1.0, 0.62, 0.14); }
  if (h < 3.5) { return vec3(1.0, 0.17, 0.06); }
  if (h < 4.5) { return vec3(0.12, 1.0, 0.36); }
  if (h < 5.5) { return vec3(0.52, 0.2, 1.0); }
  if (h < 6.5) { return vec3(1.0, 0.12, 0.62); }
  if (h < 7.5) { return vec3(0.42, 0.62, 1.0); }
  if (h < 8.5) { return vec3(0.85, 0.92, 1.0); }
  return vec3(0.1, 0.9, 0.78);
}
float line1(float d, float w) {
  return 1.0 - smoothstep(w * 0.5, w * 1.5, abs(d));
}
// how far inside its cell of a honeycomb a place is (0 at the wall, 0.5 in the middle), and which cell it is
vec3 hexagon(vec2 p) {
  vec2 s = vec2(1.0, 1.7320508);
  vec2 a = p - s * floor(p / s) - s * 0.5;
  vec2 b0 = p - s * 0.5;
  vec2 b = b0 - s * floor(b0 / s) - s * 0.5;
  float pick = step(dot(b, b), dot(a, a));
  vec2 g = mix(a, b, pick);
  vec2 h = abs(g);
  float inside = 0.5 - max(dot(h, s * 0.5), h.x);
  vec2 id = p - g;
  return vec3(inside, id.x, id.y);
}`;

/** uv; look: kind, strength, place along or age, hue + a number of its own; px: the size of a pixel in uv. */
const ribbon = `
vec4 ribbonLook(vec2 uv, vec4 look, float time, float px) {
  float kind = look.x;
  float power = look.y;
  float along = look.z;
  float own = fract(look.w);
  float hue = floor(look.w + 0.0001);
  float x = abs(uv.x);
  float r = length(uv);
  vec3 tint = pal(hue);
  vec3 hot = mix(tint, vec3(1.0, 1.0, 1.0), 0.72);
  vec3 c = vec3(0.0, 0.0, 0.0);
  float a = 0.0;
  if (kind < 0.5) {
    float beat = 0.8 + 0.4 * noise2(vec2(uv.y * 26.0 - time * 14.0, own * 50.0));
    c = (tint * exp(-x * x * 5.0) * (1.0 - x) * 0.8 + hot * exp(-x * x * 90.0) * 1.8) * beat * power;
  } else if (kind < 1.5) {
    // an engine's flame: v from the nozzle on
    float v = clamp(uv.y, 0.0, 1.0);
    float torn = noise2(vec2(uv.x * 2.4 + own * 31.0, v * 6.0 - time * 9.0));
    float wide = mix(2.2, 9.0, v);
    float body = exp(-x * x * wide) * (1.0 - x) * pow(1.0 - v, 1.35) * (0.55 + 0.75 * torn);
    float core = exp(-x * x * 26.0) * pow(1.0 - v, 3.2);
    float knots = exp(-x * x * 16.0) * pow(0.5 + 0.5 * cos(v * 44.0), 6.0) * pow(1.0 - v, 2.5);
    c = (tint * body * 1.5 + hot * core * 1.9 + hot * knots * 0.7) * smoothstep(0.0, 0.03, v) * power;
  } else if (kind < 2.5) {
    float fall = max(0.0, 1.0 - r);
    float star = (exp(-abs(uv.y) * 55.0) * pow(max(0.0, 1.0 - x), 3.0) + exp(-x * 85.0) * pow(max(0.0, 1.0 - abs(uv.y)), 4.0) * 0.5) * along;
    c = (hot * exp(-r * r * 60.0) * 2.0 + tint * (exp(-r * r * 13.0) * 0.8 + exp(-r * 4.5) * 0.35) + mix(tint, hot, 0.5) * star) * fall * power;
  } else if (kind < 3.5) {
    // a ring that runs out: its front, and the light it drags
    vec2 way = uv / max(r, 0.001);
    float ragged = noise2(way * 3.0 + own * 40.0);
    float fine = noise2(way * 13.0 + vec2(own * 70.0, r * 3.0 - along * 4.0));
    float front = line1(r - 0.94, 0.005 + px) * (0.35 + 1.1 * ragged * fine + 0.3 * ragged);
    float glow = exp(-abs(r - 0.94) * 42.0) * 0.6;
    float wake = pow(smoothstep(0.25, 0.94, r), 3.0) * step(r, 0.94) * (0.12 + 0.7 * fine * fine);
    c = (hot * front * 1.1 + tint * (glow + wake * 0.7)) * step(r, 1.0) * power;
  } else if (kind < 4.5) {
    // a sensor ping: along, how far it has run; what it has shown stays ringed
    float front = along * 0.985;
    float turn = atan(uv.y, uv.x) * 0.15915494;
    float run = line1(r - front, 0.006 + px) * 1.3 + exp((r - front) * 16.0) * step(r, front) * 0.4;
    float grid = line1(fract(r * 6.0) - 0.5, 0.012 + px * 6.0) * 0.2 * step(r, front);
    float ticks = smoothstep(0.4, 0.46, abs(fract(turn * 60.0) - 0.5)) * smoothstep(0.955, 0.96, r) * step(r, 0.985) * 0.5;
    float sweep = pow(fract(turn - time * 0.16), 7.0) * smoothstep(0.02, 0.9, r) * 0.22 * step(r, 0.985);
    float rim = line1(r - 0.985, 0.003 + px) * 0.7;
    float there = step(0.98, along);
    c = (hot * run * (1.0 - there * 0.85) + tint * (grid + (ticks + sweep + rim) * there)) * step(r, 1.0) * power;
  } else if (kind < 5.5) {
    // a gravity well: rings that sink into the middle, and a slow turn of light and dark
    float turn = atan(uv.y, uv.x);
    float arm = noise2(vec2(turn * 1.5915494 + log(max(r, 0.02)) * 5.0 + time * 0.55, 3.0 + own * 9.0 + r * 2.0));
    float mirror = noise2(vec2((turn + 3.14159) * 1.5915494 + log(max(r, 0.02)) * 5.0 + time * 0.55, 3.0 + own * 9.0 + r * 2.0));
    float swirl = mix(arm, mirror, smoothstep(2.4, 3.1, abs(turn)));
    float p = fract(sqrt(r) * 4.0 + time * 0.42);
    float rings = pow(p, 7.0) * (1.0 - smoothstep(0.93, 1.0, p));
    float edge = 1.0 - smoothstep(0.72, 1.0, r);
    float heart = exp(-r * r * 26.0);
    c = (tint * (swirl * swirl * 0.75 + rings * 1.0 + 0.05) + hot * rings * rings * 0.5) * edge * power;
    c = c + tint * line1(r - 0.965, 0.004 + px) * 0.7 * power;
    a = (edge * 0.3 + heart * 0.35) * min(1.0, power) * step(r, 1.0);
  } else if (kind < 6.5) {
    // a gun sight: along, how far it has closed
    float q = abs(fract(atan(uv.y, uv.x) * 0.63661977 + time * 0.06) - 0.5);
    float ring = line1(r - 0.7, 0.012 + px) * smoothstep(0.12, 0.16, q);
    float outer = line1(r - 0.84, 0.03 + px) * (1.0 - smoothstep(0.1, 0.14, q)) * 1.3;
    float spike = line1(min(x, abs(uv.y)), 0.01 + px) * smoothstep(0.5, 0.56, r) * step(r, 0.96);
    float glow = exp(-abs(r - 0.7) * 22.0) * 0.22;
    float beat = 0.75 + 0.25 * sin(time * 6.0);
    c = (tint * (ring + outer + spike * 0.8 + glow) + hot * (outer + ring) * 0.35) * beat * power * step(r, 1.0);
  } else if (kind < 7.5) {
    // the edge of an officer's reach: long dashes that turn slowly
    float q = abs(fract(atan(uv.y, uv.x) * 5.7295779 + time * 0.12) - 0.5);
    float ring = line1(r - 0.985, 0.0016 + px) * smoothstep(0.08, 0.1, q);
    float soft = exp(-(0.985 - min(r, 0.985)) * 30.0) * step(r, 0.985) * 0.16;
    c = (tint * (ring * 0.9 + soft)) * power;
  } else if (kind < 8.5) {
    // a chevron, point up
    float d = uv.y + x * 0.75;
    float one = line1(d - 0.45, 0.13) + line1(d + 0.05, 0.13) * 0.55;
    float glow = exp(-abs(d - 0.45) * 7.0) * 0.3;
    c = (tint * (one + glow) + hot * one * 0.6) * (1.0 - smoothstep(0.7, 0.9, x)) * (1.0 - smoothstep(0.75, 1.0, r)) * power;
  } else if (kind < 9.5) {
    // packets of light that run along
    float v = clamp(uv.y, 0.0, 1.0);
    float p = fract(v * along - time * 1.7 + own);
    float drop = pow(p, 5.0) * (1.0 - smoothstep(0.94, 1.0, p));
    float ends = smoothstep(0.0, 0.08, v) * (1.0 - smoothstep(0.92, 1.0, v));
    c = (tint * exp(-x * x * 7.0) * (1.0 - x) * (0.22 + drop * 1.3) + hot * exp(-x * x * 50.0) * drop * 1.7) * ends * power;
  } else if (kind < 10.5) {
    // a tractor beam: v from the ship to what it holds; rings slide back along a cone of light
    float v = clamp(uv.y, 0.0, 1.0);
    float p = fract(v * along + time * 1.1 - (1.0 - x * x) * 0.35);
    float rings = pow(p, 6.0) * (1.0 - smoothstep(0.9, 1.0, p));
    float walls = pow(x, 7.0) * (1.0 - smoothstep(0.93, 1.0, x));
    float haze = noise2(vec2(uv.x * 3.0, v * along * 1.5 + time * 2.0));
    float thread = exp(-x * x * 200.0) * (0.6 + 0.6 * haze);
    c = (tint * (0.14 + 0.3 * haze + walls * 0.9 + rings * 1.1) + hot * (rings * 0.4 + thread * 0.7)) * (1.0 - smoothstep(0.93, 1.0, x)) * smoothstep(0.0, 0.05, v) * (1.0 - smoothstep(0.8, 1.0, v)) * power;
  } else {
    // a gun's fin of light: out from the hull
    float v = clamp(uv.y, 0.0, 1.0);
    c = (tint * exp(-x * x * 6.0) * (1.0 - x) + hot * exp(-x * x * 40.0) * 1.2) * pow(1.0 - v, 1.8) * power;
  }
  float seen = max(c.r, max(c.g, c.b));
  return vec4(max(c, vec3(0.0, 0.0, 0.0)), clamp(a + seen * 0.12, 0.0, 0.85));
}`;

/** p: the place on a ball; at: the same in cells of this ship (x to its side, y astern, z up); face: how much it looks at the eye. */
const shell = `
vec4 shellLook(vec3 p, vec3 at, float face, vec4 what, vec4 look, float time, float px) {
  float kind = what.x;
  float power = what.y;
  float around = what.z;
  float age = look.x;
  float hue = look.y;
  float own = look.z;
  vec3 tint = pal(hue);
  vec3 hot = mix(tint, vec3(1.0, 1.0, 1.0), 0.72);
  float f = clamp(abs(face), 0.0, 1.0);
  float rim = pow(1.0 - f, 3.0);
  float soft = smoothstep(0.0, 0.12, f);
  float ends = 1.0 - smoothstep(0.86, 0.97, abs(p.y));
  // it closes over the ship from the bow, in the first moment
  float shut = smoothstep(0.0, 0.25, age * 2.6 - 1.0 - p.y + 0.25);
  float front = exp(-abs(age * 2.6 - 1.0 - p.y) * 9.0) * step(age, 1.2);
  vec2 cell = vec2(atan(p.x, p.z) * 0.15915494 * around, at.y);
  vec3 c = vec3(0.0, 0.0, 0.0);
  if (kind < 0.5) {
    // shields fed with power: light that streams astern over a clear skin
    float n = noise3(vec3(at.x * 0.55, at.y * 0.16 - time * 1.1, at.z * 0.55 + own * 20.0));
    float bands = smoothstep(0.52, 0.86, n);
    float fine = smoothstep(0.62, 0.9, noise3(vec3(at.x * 1.6, at.y * 0.4 - time * 2.3, at.z * 1.6 + own * 9.0)));
    float beat = 0.88 + 0.12 * sin(time * 3.0 + own * 6.0);
    c = tint * (rim * 1.4 + bands * (0.34 + 0.9 * rim) + fine * 0.22 + 0.06) * beat + hot * (rim * rim * 0.6 + bands * fine * 0.45);
  } else if (kind < 1.5) {
    // a barrier: a wall of large cells
    vec3 h = hexagon(cell);
    float wall = 1.0 - smoothstep(0.03, 0.06 + px * 1.5, h.x);
    float glow = exp(-h.x * 9.0);
    float lit = pow(0.5 + 0.5 * sin(time * 1.7 + hash2(h.yz + own * 50.0) * 6.2831), 8.0);
    c = (tint * (wall * 0.55 + glow * 0.16 + lit * 0.14) + hot * wall * 0.22) * ends * (0.45 + 0.75 * rim) + tint * rim * 0.75 + hot * rim * rim * 0.3;
  } else if (kind < 2.5) {
    // plates: small cells, and only some of them there at once
    vec3 h = hexagon(cell * 1.8);
    float n = hash2(h.yz + own * 70.0);
    float there = smoothstep(0.35, 0.8, 0.5 + 0.5 * sin(time * 1.3 + n * 6.2831));
    float plate = smoothstep(0.04, 0.08 + px * 2.0, h.x);
    float wall = plate * (1.0 - smoothstep(0.1, 0.17 + px * 2.0, h.x));
    c = (tint * (wall * 1.05 + plate * 0.2) * there + hot * wall * there * 0.4) * ends * (0.65 + 0.7 * rim) + tint * rim * 0.7;
  } else if (kind < 3.5) {
    // hoops that pass along the hull; age counts their way
    float s1 = fract(age * 0.42) * 2.5 - 1.25;
    float s2 = fract(age * 0.42 + 0.5) * 2.5 - 1.25;
    float d1 = p.y - s1;
    float d2 = p.y - s2;
    float hoop = exp(-d1 * d1 * 2600.0) + exp(-d2 * d2 * 2600.0);
    float trail = exp(d1 * 7.0) * step(d1, 0.0) + exp(d2 * 7.0) * step(d2, 0.0);
    float net = smoothstep(0.36, 0.46, abs(fract(cell.x) - 0.5)) + smoothstep(0.36, 0.46, abs(fract(cell.y) - 0.5));
    c = tint * (hoop * 0.9 + trail * (0.1 + 0.16 * net + 0.4 * rim)) + hot * hoop * 0.8;
  } else if (kind < 4.5) {
    // a machine that loses its mind: broken bars and blocks
    float tick = floor(time * 9.0);
    float row = floor(at.z * 2.2 + 40.0);
    float col = floor(at.y * 0.8 + 40.0 + hash2(vec2(row, tick)) * 5.0);
    float bar = step(0.80, hash2(vec2(row, tick * 1.7 + own * 30.0)));
    float block = step(0.86, hash2(vec2(col, row + tick * 3.1)));
    float scan = smoothstep(0.3, 0.5, abs(fract(at.z * 4.0 - time * 1.5) - 0.5));
    c = tint * (block * 0.75 + bar * 0.34 + scan * 0.07 + rim * 0.5) + hot * block * bar * 0.7;
  } else if (kind < 5.5) {
    // a weakness laid open: cracks
    float n = noise3(at * 0.62 + own * 30.0);
    float m = noise3(at * 1.35 + own * 11.0);
    float crack = exp(-abs(n - 0.5) * 42.0) + exp(-abs(m - 0.5) * 34.0) * 0.45;
    float beat = 0.7 + 0.3 * sin(time * 4.0 - n * 9.0);
    c = (tint * crack * 1.5 + hot * pow(crack, 3.0) * 0.5) * beat + tint * rim * 0.95;
  } else if (kind < 6.5) {
    // shields torn away: the skin has holes that grow and close
    float n = noise3(vec3(at.x * 0.8, at.y * 0.8, at.z * 0.8) + vec3(0.0, own * 20.0, time * 1.3));
    float skin = smoothstep(0.46, 0.5, n);
    float torn = exp(-abs(n - 0.47) * 40.0);
    c = tint * (skin * (0.10 + 0.4 * rim) + torn * 0.8) + hot * torn * torn * 0.5;
  } else if (kind < 7.5) {
    // a cloak: hardly there, a rim of glass that ripples
    float n = noise3(at * 0.5 + vec3(0.0, 0.0, time * 0.8));
    float glass = pow(1.0 - f, 5.0) * (0.45 + 0.8 * n);
    float ripple = line1(fract(p.y * 3.0 - time * 0.35 + n * 0.5) - 0.5, 0.012) * 0.16;
    c = tint * (glass * 0.85 + ripple * (0.3 + rim)) + hot * front * 0.9;
  } else if (kind < 8.5) {
    // rallied: light that rises round the ship
    float rays = noise2(vec2(cell.x * 1.7, own * 40.0 + time * 0.25));
    float up = fract(p.z * 0.9 - time * 0.75 + rays * 0.8);
    float rise = pow(1.0 - up, 4.0);
    c = tint * (rise * smoothstep(0.35, 0.8, rays) * 0.75 + rim * 0.6) + hot * rise * rim * 0.7;
  } else {
    // ions: lightning that crawls
    float jump = floor(time * 11.0);
    float n = noise3(at * 0.75 + vec3(jump * 3.7, own * 30.0, jump * 1.3));
    float m = noise3(at * 1.9 + vec3(own * 10.0, jump * 2.3, 0.0));
    float d = abs(n - 0.5 + (m - 0.5) * 0.22);
    float bolt = exp(-d * 62.0);
    float place = smoothstep(0.42, 0.62, noise3(at * 0.3 + vec3(own * 7.0, 0.0, time * 1.9)));
    c = (tint * bolt * 1.0 + hot * pow(bolt, 3.0) * 0.9) * place + tint * rim * 0.3;
  }
  if (kind < 2.5) {
    c = c * shut + hot * front * (0.35 + rim) * 0.9;
  }
  c = c * soft * power;
  float seen = max(c.r, max(c.g, c.b));
  return vec4(max(c, vec3(0.0, 0.0, 0.0)), clamp(seen * 0.22, 0.0, 0.6));
}`;

/**
 * The place on a shell in the direction p (shellfit.js `reach`): `egg`: its greatest height, half its length and nothing; `wide`: half its
 * beam at four stations from the bow; `tall`: how far up and down it goes there, two parts of the greatest height in one number.
 */
const fit = `
float station(vec4 row, float y) {
  float s = (y * 0.5 + 0.5) * 3.0;
  return mix(mix(mix(row.x, row.y, clamp(s, 0.0, 1.0)), row.z, clamp(s - 1.0, 0.0, 1.0)), row.w, clamp(s - 2.0, 0.0, 1.0));
}
vec3 shellPlace(vec3 p, vec4 egg, vec4 wide, vec4 tall) {
  float r = max(length(p.xz), 0.0001);
  float y = clamp(p.y, -1.0, 1.0);
  float e = pow(max(0.0, 1.0 - pow(abs(y), 6.0)), 1.0 / 6.0);
  float up = station(floor(tall) / 1023.0, y);
  float down = station(fract(tall) / 0.999, y);
  float high = mix(down, up, step(0.0, p.z)) * egg.x;
  return vec3(p.x / r * station(wide, y) * e, y * egg.y, p.z / r * high * e);
}
vec3 shellNormal(vec3 p, vec4 egg, vec4 wide, vec4 tall) {
  vec3 a = normalize(cross(p, vec3(0.31, 0.2, 0.93)));
  vec3 b = cross(p, a);
  vec3 u = shellPlace(normalize(p + a * 0.09), egg, wide, tall) - shellPlace(normalize(p - a * 0.09), egg, wide, tall);
  vec3 v = shellPlace(normalize(p + b * 0.09), egg, wide, tall) - shellPlace(normalize(p - b * 0.09), egg, wide, tall);
  vec3 n = cross(u, v);
  return n * sign(dot(n, p)) / max(length(n), 0.0001);
}`;

export const RIBBON_MARK = '// war ability ribbons',
  SHELL_MARK = '// war ability shells';

export const ribbonVertex = `
attribute vec4 look; ${RIBBON_MARK} (how abilityfxgpu.js knows it): kind, strength, place along or age, hue + a number of its own
varying vec2 vUv; varying vec4 vLook;
void main() { vUv = uv; vLook = look; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
export const ribbonFragment = `
uniform float time;
varying vec2 vUv; varying vec4 vLook;
${shared}
${ribbon}
void main() { gl_FragColor = ribbonLook(vUv, vLook, time, fwidth(length(vUv))); }`;

export const shellVertex = `
attribute vec4 spot; attribute vec4 egg; attribute vec4 turn; attribute vec4 what; attribute vec4 shade; attribute vec4 wide; attribute vec4 tall; ${SHELL_MARK}
varying vec3 vP; varying vec3 vAt; varying float vFace; varying vec4 vWhat; varying vec4 vShade;
${fit}
vec3 about(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
void main() {
  vec3 p = normalize(position), at = shellPlace(p, egg, wide, tall);
  vec4 view = viewMatrix * vec4(spot.xyz + about(turn, at), 1.0);
  vec3 away = (viewMatrix * vec4(about(turn, shellNormal(p, egg, wide, tall)), 0.0)).xyz;
  vP = position; vAt = at / egg.w; vWhat = what; vShade = shade;
  vFace = dot(normalize(away), -normalize(view.xyz));
  gl_Position = projectionMatrix * view;
}`;
export const shellFragment = `
uniform float time;
varying vec3 vP; varying vec3 vAt; varying float vFace; varying vec4 vWhat; varying vec4 vShade;
${shared}
${shell}
void main() { gl_FragColor = shellLook(normalize(vP), vAt, vFace, vWhat, vShade, time, length(fwidth(vAt))); }`;

/** The same text in WGSL. */
export function wgsl(text) {
  const type = { float: 'f32', vec2: 'vec2f', vec3: 'vec3f', vec4: 'vec4f' };
  return text
    .replace(/^(float|vec[234]) (\w+)\(([^)]*)\) \{/gm, (_, out, name, list) => {
      const args = list.split(',').map(a => a.trim().split(' '));
      return `fn ${name}(${args.map(([t, n]) => `${n}: ${type[t]}`).join(', ')}) -> ${type[out]} {`;
    })
    .replace(/^(\s+)(float|vec[234]) (\w+) = /gm, (_, gap, t, name) => `${gap}var ${name}: ${type[t]} = `)
    .replace(/\bvec([234])\(/g, 'vec$1f(')
    .replace(/\batan\(/g, 'atan2(');
}
export const ribbonWgsl = () => wgsl(shared + ribbon);
export const shellWgsl = () => wgsl(shared + shell);
export const fitWgsl = () => wgsl(fit);
