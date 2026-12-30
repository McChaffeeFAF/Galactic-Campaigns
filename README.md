<p align="center">
  <img src="guide/images/banner.jpg" alt="Galactic Campaigns: three dreadnoughts made for this fork, the Consortium, the Vengeance and the Expanse">
</p>

<p align="center">
  <b>A persistent galactic war for <i>Star Wars: Empire at War</i>, played in your browser with the Remake mod.</b>
</p>

<p align="center">
  <a href="https://github.com/McChaffeeFAF/Galactic-Campaigns/releases"><b>Download</b></a> ·
  <a href="#getting-started">Getting started</a> ·
  <a href="guide/first-war.md">Your first war</a> ·
  <a href="#the-guide">The guide</a> ·
  <a href="#known-issues">Known issues</a> ·
  <a href="https://github.com/McChaffeeFAF/Galactic-Campaigns/issues">Report a problem</a>
</p>

---

You are an officer in the Galactic Civil War, not the hand that moves every ship. Choose the Galactic Empire, the Rebel Alliance,
the Zann Consortium or the Separatist Holdouts, name your commander, pick a flagship, and lead one fleet while computer commanders fight the rest of the war
around you. Alone, or with friends on your side and against you.

> [!NOTE]
> **This is Alpha 2.** New: play as the Separatists, with two capital ships of their own, 18 more heroes, war events, and fixes for wars played
> alone. Expect rough edges and factions that aren't balanced yet, and please report what you find.

## What you get

| | |
|---|---|
| **A war that goes on around you** | Every faction has a computer commander with goals of its own. Worlds fall and are retaken whether you are there or not, through five eras. |
| **One fleet that is yours** | Up to 150 population, bought with your own credits, led by a flagship with your name and portrait. |
| **A commander who grows** | Eight ranks, six skill trees, ship modules, and refits for the whole fleet. |
| **Battles from the bridge** | Fly your ships yourself, command from above, or let the computer lead your escorts while you fight. |
| **War with friends** | Host from your own PC with the launcher: no ports to open. Together, against each other, or both. |
| **A new look in battle** | Scorched and burning hulls, ships that break apart, shield ripples, new lighting and hyperspace jumps. |

### How it plays

```mermaid
flowchart LR
    A[Pick a mission<br>or a front] --> B[Travel there]
    B --> C[Fight beside<br>your side's fleets]
    C --> D[Earn experience,<br>take worlds]
    D --> E[Repair, buy ships,<br>modules and refits]
    E --> A
    D --> F[Your side meets<br>its goals] --> G[A new era:<br>bigger ships]
    G --> A
    G ~~~ Z[" "]
    style Z fill:none,stroke:none
```

### Ships of our own

Modelled and textured for this fork, beside everything Remake brings:

| | |
|:-:|:-:|
| <img src="guide/images/vengeance.jpg" alt="Vengeance dreadnought"><br>**Vengeance** | <img src="guide/images/expanse.jpg" alt="Expanse dreadnought"><br>**Expanse** (Rebel Alliance) |
| <img src="guide/images/consortium.jpg" alt="Consortium dreadnought"><br>**Consortium** (Zann Consortium) | <img src="guide/images/carrier.jpg" alt="Trade Federation carrier"><br>**Trade Federation carrier** |
| <img src="guide/images/intransigent.jpg" alt="Intransigent, a Separatist Star Destroyer"><br>**Intransigent** (Separatist Holdouts) | <img src="guide/images/dissident.jpg" alt="Dissident, a Separatist carrier and flak ship"><br>**Dissident** (Separatist Holdouts) |

## Getting started

### 1. What you need

- Your own copy of *Star Wars: Empire at War - Gold Pack* (the base game and *Forces of Corruption*).
- The mod [**Remake Reforged 5.21**](https://steamcommunity.com/sharedfiles/filedetails/?id=3372762649) from the Steam Workshop.
- Windows 10 or 11, 64-bit. (Elsewhere, see [other ways to start it](#other-ways-to-start-it).)
- A recent Chrome, Edge or Brave, with hardware acceleration on.
- Optional: [PT/OT Music Massive Expansion](https://steamcommunity.com/sharedfiles/filedetails/?id=3487130949) from the Workshop.
  Subscribe to it and its music plays by itself; a switch under Options, Tweaks turns it off.

Nothing of the game or the mods is included here.

### 2. Download and start

1. Download the **Windows zip** from the newest [release](https://github.com/McChaffeeFAF/Galactic-Campaigns/releases) and unpack all of it into a folder of its own.
2. Double-click **`Galactic Campaigns.cmd`**. Nothing needs installing. If Windows warns you that it doesn't know the file, choose *More info*,
   then *Run anyway*.
3. The launcher opens in your browser and finds the game and the mod in your Steam folders. If it doesn't, give it the folders under
   **Settings**.
4. Open **Play alone** and press **Start**.

Leave the launcher's own window open while you play. Everything runs on your own computer.

**New here?** [Your first war](guide/first-war.md) takes you from the first screen through your first battle.

### 3. Play with friends

Everybody needs this same version, the game and the mod, and runs the launcher. One of you opens **Host a war**, the others pick it under
**Join a war** or enter its code. A relay server passes the messages between you; it never sees a password and keeps nothing on disk.
The host's computer decides everything in its war, so join people you trust. More in [Playing together](guide/multiplayer.md).

### Other ways to start it

From this repository's own files (**Code**, then **Download ZIP**, or a clone) you need [Node.js](https://nodejs.org) 24. Then double-click
`Galactic Campaigns.cmd`, or run `npm run launcher` in the folder, on Windows or elsewhere.

<details>
<summary>Without the launcher</summary>

<br>

Open a terminal in the folder and run the following. Change the two paths to where Steam keeps your game:

```powershell
$env:SWR_GAME = "C:\Program Files (x86)\Steam\steamapps\common\Star Wars Empire at War"
npm start -- --mod "C:\Program Files (x86)\Steam\steamapps\workshop\content\32470\3372762649"
```

Then open this address (or use `faction=RebelAlliance`, `faction=CriminalUnderworld` or `faction=CIS`):

```
http://localhost:8377/play.html?mode=galactic&campaign=GalacticConquest_Grand_Empire&faction=Empire&war&autostart
```

Everything runs on your own computer.

</details>

## The guide

| | |
|---|---|
| [**Your first war**](guide/first-war.md) | The tutorial: your first half hour, step by step |
| [**Your commander**](guide/commander.md) | Fleet, credits, flagships, mega ships, modules, refits, ranks, missions, repairs |
| [**The galaxy**](guide/galaxy.md) | The factions, travel, conflict zones, taking worlds, eras, winning |
| [**Battles and controls**](guide/battles.md) | How a battle goes, every key, and how ships break |
| [**Skill trees**](guide/skills.md) | All six trees, every tier |
| [**Playing together**](guide/multiplayer.md) | Hosting, joining, chat, and what is different with others |
| [**Let AI agents play**](guide/agents.md) | A war in text: seats for AI agents, a ready briefing, and how to watch |

The numbers are those of Alpha 2 and may change with every version.

## Known issues

- **Best with a small group for now.** Wars with up to twelve commanders ran well on one PC; over the internet only small ones have been played.
- The largest ships are very hard to destroy, and factions are not balanced yet.
- The Separatists are new to play and their numbers are a first try. They speak in text only: there are no films of their leader.
- A retreat takes your whole fleet out of a battle; single ships can’t leave it.
- The "Ship Repair Droids" and "Project Gravitational Instability" abilities do less than their descriptions say.
- A battle takes a while to load, and the first moments of a large one may stutter.
- Saves may stop working from one Alpha to the next.

Found something else? Open an issue on this repository. Say which version the launcher shows under *Settings*, which faction you
played and what happened, with a screenshot if you can.

## Credits

Galactic Campaigns is a fork of [Empire at War: Browser Edition](https://github.com/Glenn332/Empire-At-War-Browser-Edition)
by [Glenn332](https://github.com/Glenn332). **The engine that makes this possible is theirs.** This fork is separate and unofficial:
please report its problems here, not to them. The ships, the galaxy and much else you see come from the *Remake* mod and its team,
from your own copy.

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
data, or the Star Wars names and trademarks. Some hero portraits (`public/war-art/WAR_CARD_*.PNG`) show characters from the films,
series, games and comics. They belong to their respective owners and are not covered by the license.
