# Galactic Campaigns

A fork of Glenn332's Empire at War: Browser Edition (GPL-3.0): a space-only galactic war on the Empire at War: Remake mod.

- **Never commit game or mod data**, not even excerpts (XML, `.meg`, models, textures, audio, Lua).
- **Keep the fork a layer on top of upstream:** new code in its own modules (`public/js/game/war/`, `war/`), small hooks in
  core files marked "Galactic War fork".
- **Keep GPL-3.0** and the legal note. Mark the files we change.
- `npm install`, then `npm start -- --mod <path>`; `npm test`, or `npm run test:without-game` without an install.
