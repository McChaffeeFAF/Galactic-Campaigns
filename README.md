# Galactic Campaigns

A persistent galactic war for *Star Wars: Empire at War*, played in your browser with the **Remake** mod.

You are an officer in the Galactic Civil War, not the hand that moves every ship. Pick the Galactic Empire, the Rebel
Alliance or the Zann Consortium, choose your flagship, and lead one fleet while computer commanders fight the rest of the
war around you.

> **Alpha 1.** Play the war alone, or host one for your friends with the launcher. Expect rough edges, and please report them.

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
- Optional: [PT/OT Music Massive Expansion](https://steamcommunity.com/sharedfiles/filedetails/?id=3487130949) from the Workshop.
  Subscribe to it and its music plays by itself; a switch under Options, Tweaks turns it off.
- [Node.js](https://nodejs.org) 24, and a recent Chrome, Edge or Brave with hardware acceleration on.

Nothing of the game or the mod is included here.

## Playing

Download this repository and double-click `Galactic Campaigns.cmd` (elsewhere than on Windows, run `npm run launcher` in its folder). The
launcher opens in your browser, finds the game and the mod in your Steam folders, and starts a war of your own under
*Play alone*. If it doesn't find them, give their folders under *Settings*. Leave its window open while you play.

### Playing together

Everybody needs this same version, the game and the mod, and runs the launcher.

- **To host,** open *Host a war*, give it a name and, if you like, a password. Your computer runs the war and saves it; it goes on when you
  host it again. Each battle players fight takes about 1 GB of memory there while it loads and half that afterwards.
- **To join,** pick a war from the list, or enter the code its host gives you. A war can be left out of the list.
- **In a war** you command your own fleet, on the same side as your friends or against them. You fight battles together, or leave them
  to the computer.

A relay server passes the messages between you, so nobody has to open ports on a router. It never sees a password and keeps nothing on
disk. The host's computer decides everything in its war, so join people you trust.

### Without the launcher

Open a terminal in the folder and run the following. Change the two paths to where Steam keeps your game:

```powershell
$env:SWR_GAME = "C:\Program Files (x86)\Steam\steamapps\common\Star Wars Empire at War"
npm start -- --mod "C:\Program Files (x86)\Steam\steamapps\workshop\content\32470\3372762649"
```

Then open this address (or use `faction=RebelAlliance` or `faction=CriminalUnderworld`):

```
http://localhost:8377/play.html?mode=galactic&campaign=GalacticConquest_Grand_Empire&faction=Empire&war&autostart
```

Everything runs on your own computer.

## Known issues

- **Best with a small group for now.** Wars with up to twelve commanders ran well on one PC; over the internet only small ones have been played.
- The largest ships are very hard to destroy, and factions are not balanced yet.
- Late in a long war, shipyards are slow and there is little to spend credits on.
- A retreat takes your whole fleet out of a battle; single ships can’t leave it.
- The "Ship Repair Droids" and "Project Gravitational Instability" abilities do less than their descriptions say.
- A battle takes a while to load, and the first moments of a large one may stutter.
- Saves may stop working from one Alpha to the next.

Found something else? Open an issue on this repository. Say which version the launcher shows under *Settings*, which faction you
played and what happened, with a screenshot if you can.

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
