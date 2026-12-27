// Galactic War fork (GPL-3.0-or-later): works out lighter ship shapes beside the page (lightshape.js, shiplod.js).
import { lighterCopies } from './lightshape.js';

onmessage = ({ data: { id, shape, radius } }) => {
  let copies = [];
  try {
    copies = lighterCopies(shape, radius);
  } catch (e) {
    console.warn('lighter ship shape:', e);
  }
  const send = copies.flatMap(c => [c.index.buffer, c.position.buffer, ...c.others.map(o => o.array.buffer)]);
  postMessage({ id, copies }, send);
};
