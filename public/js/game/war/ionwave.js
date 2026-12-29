// Galactic War fork (GPL-3.0-or-later): the Malevolence's ion wave (DESIGN.md §6 decision 451).
//
// The mod's Subjugator has it (its ability HARMONIC_BOMB): ten seconds after the word a wave goes over the whole battle and takes a
// fixed 10,000 off every enemy's shield, a fifth of a Star Destroyer's. The Malevolence's takes all of it. The shields then recover
// as they do after any hit. Any other Subjugator keeps the mod's own wave.

export const RAIDER_NAME = 'Malevolence';
/** Whether a ship in a battle is the one of the event: its record carries the name (malevolence.js). */
export const isRaiderShip = (u, world = null) =>
  u?.unitName === RAIDER_NAME &&
  String(u.player?.factionName || 'CIS').toUpperCase() === 'CIS' &&
  /^Subjugator_/i.test(u.type?.name || '') &&
  // (a flagship has its commander's name, and they may call themselves that: commanderbattle.js)
  ![world?.warCommander, ...(world?.warOfficers || [])].some(o => o?.ship === u);

/** Its bomb is laid (abilities.js), to go off in `seconds`. */
export function ionWave(world, u, seconds) {
  if (!isRaiderShip(u, world)) return;
  const { team } = u.player,
    { x, y, z } = u;
  world.delayed(seconds, x, y, z, () => {
    for (const o of world.units)
      if (!o.dead && !o.hyper && o.shield > 0 && o.player && o.player.id >= 0 && o.player.team !== team) o.shield = 0; // (a shield of four sides follows: shieldsides.js)
  });
}
