// Galactic War fork (GPL-3.0-or-later): which of the host's shots from a player's own craft their page has drawn already (spacenet.js).
//
// The page draws what its player fires at once, and the host sends the same shot back a moment later: that copy is left out. What
// the host fires for them (a big ship's batteries at will, a volley, turrets) has no other picture, and is drawn as it comes.

/** How long the host's copy of a shot may take, in milliseconds. (One the host refuses never comes.) */
const COPY_WITHIN = 2500;
const KEPT = 4000; // shots remembered

/** The page has drawn a shot of this type by itself. */
export function drawnHere(net, name, now = performance.now()) {
  const waiting = (net.warCopies ||= new Map());
  if (!waiting.has(name)) waiting.set(name, []);
  waiting.get(name).push(now);
}

/**
 * Whether a shot of the host's is the copy of one drawn here. Asked for every frame, settled the first time: by the shot's number, for
 * two updates may bring the same one before it is on the page.
 */
export function isCopy(net, shot, now = performance.now()) {
  const settled = (net.warSettled ||= new Map());
  if (settled.has(shot.id)) return settled.get(shot.id);
  const waiting = net.warCopies?.get(shot.def.name);
  while (waiting?.length && now - waiting[0] > COPY_WITHIN) waiting.shift();
  const copy = waiting?.shift() !== undefined;
  settled.set(shot.id, copy);
  if (settled.size > KEPT) settled.delete(settled.keys().next().value);
  return copy;
}
