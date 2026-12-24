# Galactic Campaigns

A persistent galactic war for *Star Wars: Empire at War*, played in your browser with the **Remake** mod.

You are an officer in the Galactic Civil War, not the hand that moves every ship. Pick the Galactic Empire, the Rebel
Alliance or the Zann Consortium, choose your flagship, and lead one fleet while computer commanders fight the rest of the
war around you.

> **Early test version.** The war is **single-player** for now. Hosting a war for friends, with a launcher, a password and a
> public list of games, is planned and not built yet.

Galactic Campaigns is a fork of [Empire at War: Browser Edition](https://github.com/Glenn332/Empire-At-War-Browser-Edition)
by [Glenn332](https://github.com/Glenn332). The engine that makes this possible is theirs. This fork is separate and
unofficial: please report its problems here, not to them.

## What is different here

- **A war that goes on around you.** Every side is played by a computer commander with goals of its own, through five eras.
- **You are a commander.** One fleet, a flagship that carries your name and portrait, ranks, skill trees and ship modules.
- **Space battles only.** Fly your own ships in Space Battlefront, or give orders from above, with an auto command to help.
- **Ships and superweapons of our own,** modelled and textured for this fork.
- **Battle effects:** scorched and burning hulls, ships that break apart, shield ripples, new lighting and hyperspace jumps.
  They can be turned down or off under *Battle Effects* in the options.

## What you need

- Your own copy of *Star Wars: Empire at War - Gold Pack* (the base game and *Forces of Corruption*).
- The mod **Remake Reforged 5.21** from the Steam Workshop (item 3372762649).
- [Node.js](https://nodejs.org) 24, and a recent Chrome, Edge or Brave with hardware acceleration on.

Nothing of the game or the mod is included here.

## Playing

Download this repository, open a terminal in its folder, and run the following. Change the two paths to where Steam keeps
your game:

```powershell
npm install
$env:SWR_GAME = "C:\Program Files (x86)\Steam\steamapps\common\Star Wars Empire at War"
npm start -- --mod "C:\Program Files (x86)\Steam\steamapps\workshop\content\32470\3372762649"
```

Then open this address (or use `faction=RebelAlliance` or `faction=CriminalUnderworld`):

```
http://localhost:8377/play.html?mode=galactic&campaign=GalacticConquest_Grand_Empire&faction=Empire&war&autostart
```

Everything runs on your own computer.

## For developers

Our code lives in `public/js/game/war/`, `public/war-art/`, `war/` and `tools/war-art/`, with small hooks in the engine marked
"Galactic War fork", the project's older name. `npm test` runs the tests; `npm run test:without-game` those that need no game
install. Comments that cite numbered decisions or `docs/galactic-war/` refer to design notes that are not published.

The engine itself is described in [Browser Edition's readme](https://github.com/Glenn332/Empire-At-War-Browser-Edition#readme).

## Use of AI

This fork is made with Anthropic's Claude models: most of its code and tests, and its own models and textures, which come
from the scripts in `tools/war-art/`. No sounds are generated: the game's and the mod's own are used from your copy.

## License

Copyright (C) 2026 Glenn332, and the Galactic Campaigns contributors for the changes in this fork.

This is free software: you can redistribute it and/or modify it under the terms of the GNU General Public License as
published by the Free Software Foundation, either version 3 of the License, or (at your option) any later version. It is
distributed in the hope that it will be useful, but without any warranty. See [LICENSE](LICENSE) for the full text. Engine
files changed by this fork say so at the top.

Bundled libraries keep their own licenses: three.js and Fengari are MIT (`public/vendor/three/LICENSE`,
`public/vendor/fengari/LICENSE`), and the FFmpeg core is GPL-2.0-or-later (`public/vendor/ffmpeg/COPYING.GPLv2`, source in
`public/vendor/ffmpeg/SOURCE.md`).

## Legal

This is a non-commercial fan project. It is not affiliated with or endorsed by Lucasfilm, Disney, Petroglyph, Electronic Arts,
the Remake team or Browser Edition. *Star Wars*, *Star Wars: Empire at War* and its game data are © and ™ Lucasfilm Ltd. /
Petroglyph. The license above covers only this project's own code and art. It grants no rights to the game, the mod, their
data, or the Star Wars names and trademarks.
