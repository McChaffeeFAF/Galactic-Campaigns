// Galactic War fork (GPL-3.0-or-later): gives memory back once a lot has been loaded. Reading the game's files leaves about a
// gigabyte of garbage, which Node would otherwise hold for as long as nothing presses it. It takes about a tenth of a second.
import v8 from 'node:v8';
import vm from 'node:vm';

let gc = null;
export function tidy() {
  if (!gc) {
    v8.setFlagsFromString('--expose-gc');
    gc = vm.runInNewContext('gc');
  }
  gc();
}

/** For a process of ours that others run beside: less room for new objects before they are looked through. */
export const SMALL = ['--max-semi-space-size=8'];
