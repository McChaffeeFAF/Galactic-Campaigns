// Galactic War fork (GPL-3.0-or-later): a lighter copy of a ship's shape, for when it is small on screen (DESIGN.md §6 decision 319).
//
// The shape is laid over a grid: every corner in one cell moves to the middle of those there, and triangles left without an
// area, or lying on another, go. A corner keeps its own place on the texture, so nothing smears, and as neighbours move
// together no holes open. No corner moves further than across its cell. Imports nothing: a worker runs it (shapeworker.js).

/**
 * @param shape { index, position, others: [{ name, array, size }] }: `others` go with the corners as they are
 * @param cell  the grid's step, in the shape's own units
 * @returns { index, position, others } of the lighter shape
 */
export function lighten({ index, position, others }, cell) {
  const n = position.length / 3,
    low = [Infinity, Infinity, Infinity],
    high = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < n; i++)
    for (let k = 0; k < 3; k++) {
      const v = position[i * 3 + k];
      if (v < low[k]) low[k] = v;
      if (v > high[k]) high[k] = v;
    }
  // no line of the grid along the middle of a shape, where the corners of its two halves meet but for a rounding
  for (let k = 0; k < 3; k++) low[k] -= cell * 0.37;
  const wide = Math.floor((high[0] - low[0]) / cell) + 1,
    deep = Math.floor((high[1] - low[1]) / cell) + 1;
  // the cells in use, numbered as they come, and the middle of the corners in each
  const cells = new Map(),
    cellOf = new Int32Array(n).fill(-1),
    sum = [],
    count = [];
  for (const v of index) {
    if (cellOf[v] >= 0) continue;
    const at = k => Math.floor((position[v * 3 + k] - low[k]) / cell),
      key = at(0) + wide * (at(1) + deep * at(2));
    let c = cells.get(key);
    if (c === undefined) {
      cells.set(key, (c = count.length));
      count.push(0);
      sum.push(0, 0, 0);
    }
    cellOf[v] = c;
    count[c]++;
    for (let k = 0; k < 3; k++) sum[c * 3 + k] += position[v * 3 + k];
  }
  const used = count.length,
    seen = new Set(),
    corners = new Map(),
    from = [],
    out = [];
  const normal = others.find(o => o.name === 'normal'),
    uv = others.find(o => o.name === 'uv');
  // corners of one cell that face the same way and lie close on the texture become one
  const corner = v => {
    const c = cellOf[v];
    let key = String(c);
    if (normal) for (let k = 0; k < 3; k++) key += ',' + Math.round(normal.array[v * 3 + k] * 1.5);
    if (uv) for (let k = 0; k < 2; k++) key += ',' + Math.round(uv.array[v * 2 + k] * 128);
    let at = corners.get(key);
    if (at === undefined) {
      corners.set(key, (at = from.length));
      from.push(v);
    }
    return at;
  };
  for (let i = 0; i + 2 < index.length; i += 3) {
    const a = cellOf[index[i]],
      b = cellOf[index[i + 1]],
      c = cellOf[index[i + 2]];
    if (a === b || b === c || a === c) continue;
    // the same three cells the same way round: one is enough
    const [x, y, z] = a < b && a < c ? [a, b, c] : b < c ? [b, c, a] : [c, a, b],
      key = used < 200000 ? (x * used + y) * used + z : `${x},${y},${z}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(corner(index[i]), corner(index[i + 1]), corner(index[i + 2]));
  }
  const place = new Float32Array(from.length * 3);
  from.forEach((v, i) => {
    const c = cellOf[v];
    for (let k = 0; k < 3; k++) place[i * 3 + k] = sum[c * 3 + k] / count[c];
  });
  return {
    index: from.length < 65536 ? new Uint16Array(out) : new Uint32Array(out),
    position: place,
    others: others.map(({ name, array, size }) => {
      const kept = new array.constructor(from.length * size);
      from.forEach((v, i) => {
        for (let k = 0; k < size; k++) kept[i * size + k] = array[v * size + k];
      });
      return { name, array: kept, size };
    })
  };
}

/** The grids tried, as shares of the shape's radius, and how much lighter than the one before a copy must be to be kept. */
export const STEPS = [1 / 96, 1 / 32, 1 / 10];
export const WORTH = 0.6;

/** The lighter copies of a shape worth having, finest first: [{ cell, index, position, others }]. */
export function lighterCopies(shape, radius) {
  const out = [];
  let last = shape.index.length;
  for (const step of STEPS) {
    const made = lighten(shape, radius * step);
    if (!made.index.length || made.index.length > last * WORTH) continue;
    last = made.index.length;
    out.push({ cell: radius * step, ...made });
  }
  return out;
}
