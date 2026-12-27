// Galactic War fork (GPL-3.0-or-later): the fork's own models and textures (public/war-art/), which stand beside the game's and
// the mods'. They are asked for as any other of the game's files are, and come from here whatever is installed.
//
// Everything in that folder is made by the scripts in tools/war-art/; nothing in it is taken from the game or a mod.
//
// No imports: vfs.js loads this.
const OWN =
  /^Data[\\/]+Art[\\/]+(?:Models|Textures)[\\/]+(WAR_(?:CARD_|RADAR_)?(?:MASS_SHADOW_GENERATOR|DARK_REAPER|CENTERPOINT|WORLDSHIP|TF_CARRIER(?:_PLAIN)?|VENGEANCE|(?:REBEL|ZANN)_DREADNOUGHT|VONG_[A-Z]+|PLATING_[A-Z]+|MISSILE)(?:_[BL])?\.(?:ALO|PNG|DDS))$/i;

/** The address of one of the fork's own art files, or null for any other file. */
export function warArt(path) {
  const name = OWN.exec(String(path))?.[1];
  return name ? new URL('../../../war-art/' + name.toUpperCase(), import.meta.url).href : null;
}
