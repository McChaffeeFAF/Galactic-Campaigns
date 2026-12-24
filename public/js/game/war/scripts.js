// Galactic War fork (GPL-3.0-or-later): how often Remake's per-object story scripts run in a war galaxy.
//
// Remake's orbital bookkeeping scripts keep each orbital structure paired with its "orbital dummy" (the object that
// carries its income) and remove both when the planet changes hands. They ask to run every half second on every
// structure and dummy, so their cost grows with every structure built: at two hours of war they are two thirds of the
// galaxy step. Nothing they do needs to happen within half a second. In a war galaxy they run every BOOKKEEPING_RATE
// seconds, each at its own offset, so they also stop coming due together on one tick (the stutter in the browser).

export const BOOKKEEPING_RATE = 5;
const BOOKKEEPING = /^Orbital_(Unit|Structure)/;
const GOLDEN = 0.6180339887;

// Called by the story host when an object script starts (galacticstory.js hook): may change inst.rate and inst.next.
export function warObjectScript(inst, now) {
  if (!inst.object || !BOOKKEEPING.test(inst.name || '')) return;
  inst.rate = Math.max(inst.rate, BOOKKEEPING_RATE);
  inst.next = now + inst.rate * ((inst.oid * GOLDEN) % 1);
}
