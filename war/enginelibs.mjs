// Galactic War fork (GPL-3.0-or-later): the engine's library for Node, in a copy of the game nobody ran `npm install` in.
// The launcher starts its processes with it (`--import`), for a module is looked up before the first one runs.
import { registerHooks } from 'node:module';

// A downloaded copy has had no `npm install`: the engine then takes three from where the page does (play.html's import map).
registerHooks({
  resolve(name, context, next) {
    try {
      return next(name, context);
    } catch (e) {
      const at = name === 'three' ? 'build/three.module.js' : /^three\/addons\/(.+)/.exec(name)?.[1].replace(/^/, 'examples/jsm/');
      if (!at) throw e;
      return { url: new URL('../public/vendor/three/' + at, import.meta.url).href, shortCircuit: true };
    }
  }
});
