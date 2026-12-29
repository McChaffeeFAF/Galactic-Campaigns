# Galactic War: the galaxy server

Fork code (GPL-3.0-or-later). It runs the persistent war in Node, without a browser page or renderer.
See `docs/galactic-war/DESIGN.md` §3 and §4.2.

| File | What it does |
|---|---|
| `headless.mjs` | `bootWar()` builds a full `GalacticGame` with every faction on the war's Global AI (`ai: 'engine'` for the engine's own). It has no lockstep; players' seats come from `warseats.mjs`. It also handles the war save and restore. |
| `server.mjs` | The always-on server. It runs real time, autosaves, and answers `GET /health`, `GET /state` and `POST /shutdown` on `localhost:8376`. |
| `warseats.mjs` | Players in the hosted war: one commander per seat, their orders checked, the map streamed to their pages. `server.mjs --players <port> [--room <name>]` opens it (`docs/galactic-war/LAUNCHER.md`). |
| `soak.mjs` | Runs an all-AI galaxy as fast as it goes and reports stalls, errors, battles and planets changing hands. |
| `test-save.mjs` | Saves, restores and checks that the restored galaxy hashes the same. |
| `battlehost.mjs` | Network phase 1: runs one war Space Battlefront battle headless as SpaceNet's host, and browsers join it (`docs/galactic-war/NETWORK.md`). |
| `battlerelay.mjs`, `wsserver.mjs` | The battle's own endpoint: upstream's lobby wire format on a small WebSocket server (no package). |
| `battlepool.mjs`, `battleworker.mjs` | Battles fought while the galaxy goes on, one process each, their results applied when they end (`docs/galactic-war/PLAN.md` §1). |
| `battleclient.mjs` | A minimal Node client of a hosted battle, for tests and probes. |
| `../public/js/game/war/conflictzones.js` | Holds computer-vs-computer battles as conflict zones for 3 minutes, then autoresolves them (§4.2). |
| `../public/js/game/war/runningbattles.js` | The galaxy's side of a battle being fought: which ships it has, and what its result does. |
| `../public/js/game/war/sandboxzones.js` | The same zones in the browser sandbox: the commander joins them, and the map shows them. |

## Running it

```
npm install
node war/server.mjs --mod "<Steam>/steamapps/workshop/content/32470/3372762649"
node war/soak.mjs   --mod "<...>/3372762649" --hours 1
node war/test-save.mjs --mod "<...>/3372762649"
```

The game install comes from `--game`, `SWR_GAME`, or `../Star Wars Empire at War` next to the repo.

Saves hold the mod's data, so they go **outside the repo**. The default is `../Galactic War Data/`,
and `--data` changes it. The server picks up the newest save on start, and `--fresh` starts a new war.

## A server-run battle (network phase 1)

```
node war/battlehost.mjs --mod "<Steam>/steamapps/workshop/content/32470/3372762649" --port 8390
```

then open `http://localhost:8377/play.html?mpjoin=galacticwar1&lobby=http://localhost:8390` with `npm start` running
on the same mod. You fly the commander's ships; `GET /stats` on 8390 gives bandwidth, update rate and step time,
`POST /shutdown` stops it. See `docs/galactic-war/NETWORK.md`.

## The local war sandbox

To play the war yourself, in the browser, as one faction against the Global AI:

```
npm start -- --mod "<Steam>/steamapps/workshop/content/32470/3372762649"
```

then open
`http://localhost:8377/play.html?mode=galactic&campaign=GalacticConquest_Grand_Empire&faction=Empire&war&autostart`.
Use `faction=RebelAlliance`, `faction=CriminalUnderworld` or `faction=CIS` for the other three sides, and `war=standard`
or `war=campaign` for a slower pace (Evening by default).

The sandbox applies the same war rules as the server (`public/js/game/war/warsetup.js`): folded
factions, placeholders, the space-only economy and holdings income, the bounty, Popular
Discontent, captures from space, the map layout overlay (`war/corridors.js`), and the Global AI on
every side, yours included. Add `&mute` to start the page silent (for scripted test copies).

**You play a commander** (`public/js/game/war/commander.js`, §4.3): pick a flagship from your
faction's list, then command that one fleet of up to 150 population. Only it can be dragged, it
never merges with the AI's stacks or splits, and it builds ships only at the planet it's over, from
what that planet can build (a shipyard), with your own credits. Your allowance comes every 5
minutes (provisional: 10% of the faction's income over that time, +25% per tech level), and the
first is paid when you join. Finished ships join the fleet. Your orders stand only while the fleet
stays over their planet: when it leaves (or is lost), every unfinished order is cancelled and
refunded in full (decision 129). If the fleet is lost you pick a new
flagship at the capital after 60 seconds, keeping your credits.

**Your flagship is your hero** (decisions 130 and 142 to 150; `war/commanderkit.js` holds every
tunable value, `war/commander.js` the rules, `war/commanderui.js` the screens). A new war opens a
start screen in three steps: your faction (moving you to that side's seat in the galaxy at once),
your name and portrait, and your starting ship; a save with a commander skips it, and a lost fleet
asks only for the ship. The faction-switch cooldown (decision 19) is not built yet. The flagship
carries your name and leads the hero rows on the galaxy and in battle, and Battlefront's hero group,
with your portrait; it rejoins the fleet 60 seconds after it is lost while the fleet lives. The
portrait (PNG, JPG or WebP) is resized in the browser to 512 px and 512 KB and kept behind a small
store (`war/avatar.js`, localStorage for now), with a drawn default. You can also write your own
description (decision 152; plain text, 500 characters, set under the name): it is saved in
`warSandbox.commander`, set on the flagship record as `unitDescription`, rides the battle set-up in
`warCommander`, and is shown as text in place of the hull's own text on the flagship's galaxy tooltip,
encyclopedia entry, battle tooltip and Battlefront info panel. The commander button on the left,
above the galaxy HUD, opens your panel: at a shipyard of your faction you can trade the flagship up to a bigger
hull of your list (paying the difference; the old ship leaves) and fit modules (2 to 4 slots by
population); elsewhere those are greyed with the reason, and
you can spend skill points (`war/skills.js` has the trees and rules, `war/skilltreeui.js` the window,
`war/skillbar.js` the ability buttons in battle, `war/officergalaxy.js` the galaxy map's skills, `war/officersight.js` what they let you and the AI see, `war/battleplan.js` the panel before a battle, `war/officertactics.js` the whole fleet's skills in battle, `war/officerraids.js` the Raider's; `docs/galactic-war/SKILLS.md`), pick perks, rename
yourself and change your portrait. A won battle gives 100 XP and a lost one 33 (none if you dealt no damage); ranks give the skill points
and the perks. The fit,
the skills and the hangar's extra squadron ride the battle set-up as data (`campaign.warCommander`)
and are applied the same way on the page and the battle thread (`war/commanderbattle.js`, with marked
hooks in `sim.js`); the tuned hyperdrive speeds the fleet on the galaxy map. Everything is kept in
`warSandbox.commander`. `node tools/test-war-commander-hero.mjs [--mod <path>]` tests it headless.

**AI battles are conflict zones** (`public/js/game/war/sandboxzones.js`, §2 and §4.2). Every battle
your fleet is not in, your own faction's AI fleets' included, is held for 3 minutes instead of being
autoresolved, and the galaxy keeps running around it. The map marks each zone with a pulsing ring
and the time left under its planet (red where your faction is a side, amber otherwise), and the
countdown list in the corner names the ones you can join. Fly your fleet to one before its timer
runs out and you join it: the battle opens through the usual battle prompt with both sides' forces,
as your own battles do. A zone nobody joins is autoresolved when its timer ends; one whose sides
part closes. The Global AI sees the zones as on the server (it reinforces them, its leaders join
them, and nobody captures a planet while one waits there). Saves and battles keep them
(`warSandbox.zones`). Every faction at the planet fights (`war/multiside.js`, decision 128): one zone per
planet holds all sides, allies share a team, and its autoresolve fights rounds, weakest team first. A
zone between two other factions can be joined: you open against a principal hostile to you.

**In a battle you control only your own fleet** (`public/js/game/war/battlecontrol.js`, decision 122).
The galaxy's handoff tags the commander's ships (by record nid) with the player's seat, and the
rest of your faction's side, the Global AI's fleets, the station, its orbital structures and the
planet's weapons, goes to a second, computer-run player of your faction on your team (the engine's
mission-ally shape). The battle AI runs it on the campaign AI type the mod's other campaigns give
your faction (your own campaign gives it to the human; Remake's Empire gets `CampaignAi`), attacking and defending beside you; you can't select,
order or take direct control of it, and it shows in dark green. Your
fleet has the faction's battle cap to itself, as every commander's has, and the AI's ships share
another one (decision 329); each part waits in its own reserve. The
faction's battle credits are the AI's. Only you can retreat, and your retreat ends the battle for
the side as before (provisional: the AI's ships stay on the field and count as survivors). The
result goes back to the galaxy by roster id, losses on both parts included.

**Your space battles are Space Battlefront battles** (`public/js/game/war/battlefront.js`,
decisions 131 and 132). A war turns the galaxy's "Battlefront space" setting on once
(`g.warSandbox.battlefront` marks it), so you fly one of your commander's ships with the cockpit HUD
(throttle, helm, volley, batteries, power, radar) and change ship with Enter. The Overlord tactical
view (L, or scroll far out) is on as well, without touching your saved Battlefront settings. Untick
the box in GC Settings to go back to RTS battles (the choice is kept across battles and saves), or
start the page with `&nospaceshooter`, which the galaxy reads at its start and keeps.

Decision 122 holds in every Battlefront menu: the ship list, gunner seats, "take this ship" in the
tactical view, its selection and orders, and the G fleet orders offer only the commander's ships. The
allied AI's ships and every other faction's show on the map and radar but are never choosable. Your
ships you are not flying are run by a battle AI of yours on the side's campaign AI type, and the
side's AI part keeps its own. With no ship of yours left (none on the field, in reserve or on the
way) you stay and watch the battle from the deploy screen's map while the AI fights on (provisional:
retreating or auto resolving from there is untested). A script never retreats your side. The ship
you pilot passes through other ships of any side; stations, asteroids and other fixed objects still
block it (the AI's routes are unchanged).

**Hardpoints are crippled, never destroyed** (`public/js/game/war/hardpoints.js`, §4.5, decisions 33 and
161). A layer on the engine's hardpoints behind a switch: `warHardpointsFor(setup)` turns it on for war
battles only (the page in `main.js` and the battle thread in `spacebattleworker.js` both build it as
`world.warHardpoints`), so every other battle plays as upstream. A part at 0 HP stays on the ship, is
drawn (smoke and its damage effects come on) and can still be targeted; hits on it go into the hull.
Each part scales what it does by its own health on `0.25 + 0.75 * health^k`: weapons their fire rate,
shield generators the shield regeneration, engines speed and turn rate. The hull scales the same stats
on the same curve, and a stat takes the lower factor, so a ship without engine hardpoints still slows
as its hull drops. `HARDPOINT_RULES` holds the switch, the floor and `k` per stat (provisional: `k = 1`
for every stat, the lower factor wins). Repairs (heal abilities, instant heals, station repairs) bring
crippled parts back with the hull. Nothing that reacted to a part's death fires: no ability is lost,
shields don't drop, engines never count as dead (so a ship with crippled engines can still retreat), and
station levels hold. A ship that dies with its hardpoints still dies when the last is crippled, or when
its hull reaches 0. The AI's part pickers (`pickHardpoint`, `weakestHardpoint`, the AI plans, fighter
attack runs) move off crippled parts while others remain. The RTS selection panel and hover label show
"crippled" or the health and the weakened factor; Battlefront's batteries panel rings crippled parts
red and damaged ones amber, and Systems counts only parts that are up. Fighters and bombers keep the
engine's rules (provisional). Everything is worked out from health, with nothing new in the snapshot.
`node tools/test-war-hardpoints.mjs [--mod <path>]` tests it headless.

**The AI fights war battles in groups** (`public/js/game/war/battleai.js`, decisions 135 to 141), in
Battlefront and RTS battles alike. Every computer player's warships (corvettes up; fighters, squadrons and
structures are left to the engine) form groups of about 30 to 60 population, sized against the side's
whole fleet including its waiting reserve. A side's first groups are each seeded with one of its best
ships. Each forms around a main ship: a mega ship, else a hero capital
ship, else its biggest capital ship. A mega ship leads its own group and anchors up to 3 more, which
defend it, push with it and close up when out of its reach. Ships arriving mid-battle top up groups below
their size first, then form new ones; a better main ship arriving takes over a group that isn't
fighting. Each group then picks, once a second, the closest enemy group of any side within the radius
(4,000 times the map scale: 8,000). Failing that, an attacker goes for the enemy stations, then any
enemy group; a defender assists a station in distress, then intercepts the largest enemy group. A
station is in distress when its health or shields fell in the last 10 s, or an enemy warship is within
the radius of it. A side with no human player retreats through the engine's own retreat (the AI plans'
`requestByPlan`, whose own calls, Remake's Lua retreating a side at its judgment, are refused in war
battles) once its strength is below 40% of its enemies' combined and it has lost a third of its fleet
by population, with the reserve counted in full. The engine then ends the battle as for the player's
retreat: the ships that jumped out and the reserve come home, and the galaxy moves the side away.
That is for two-sided battles. In a battle of three or more sides, and for the allied AI's part beside
the player, the side or part withdraws alone instead (decision 151): its ships hold fire through the
faction's retreat countdown, then fly out and jump as in the engine's retreat, and the battle goes on
without them. What can't jump (a station, a ship with its engines gone) stays and fights; its waiting
reserve never comes in. The ships that jumped and the reserve survive in the result and stay in their
own war fleets (never the commander's); a withdrawn faction that isn't on the winning team leaves the
planet with the other losers, as having left. The player fights on, or retreats themselves.

Fighters and bombers fight with the groups (decision 159). Before, on Remake, an RTS battle's
squadrons kept the guard order they launched with from a mobile carrier (SkirmishAI only picks up idle
ones), so they sat by their carriers and its bombers never struck; vanilla's, launched to a spot and then
idle, were picked up. In Battlefront the director's flights flew them alone across the map. Now each squadron belongs to a group, its
carrier's, else the nearest (a station's squadrons the group nearest the station). Fighters screen the
main ship: they attack enemy craft within `BATTLE_AI.screen` of it, bombers first, and otherwise hold
the screen. Bombers strike the group's target, capital ships and stations before smaller ships, and then
come back to the screen. The screen replaced the engine's guard order, which left them trailing: a guard
on a ship that is attacking (as a main ship nearly always is) heads for a point fixed when it was given,
which moves only once the ship is 750 away, so squadrons sat about 500 behind it and flew back from a
fight to a point behind it (RTS on Remake: fighters behind the stern 93% of their guard time). Each
squadron now gets a spot of its own each pass, fighters on an arc ahead of the main ship and bombers on
its forward flanks, led by the ship's speed: a guard on that point, flown at full speed (behind the stern
35%). Bombers start a run only once they are with the group and at what is within the screen radius of
the main ship, so they go in under its guns rather than alone across the map; a run a squadron launched
with is dropped the same way. Craft in a war battle also fly faster (decision 170,
`war/craftspeed.js`): Battlefront's 0.6 craft pace is dropped there, and each fighter and bomber flies
at the larger of 1.25 times its top speed and 1.5 times the median capital ship's, so a TIE fighter is
twice as fast as a Star Destroyer in both modes (the player's own craft too; transports keep theirs).
Their turn rate rises by the same factor, keeping their turn circle, or bombers overshoot their runs. A squadron keeps its target while that is alive and
still near the group, so passes don't turn it around. Bombers are told by the type's own role (`Is_Bomber` or
the BOMBER category), and a company of ships flying as a squadron is not craft. Carriers relaunch losses
as the hangar allows on their own; hand-launched hangars (DEPLOY_SQUAD) are launched by the AI. In
Battlefront the squadrons are taken from the director's flights (`spacefleet.js`: `singleOk`, `organize`,
`release` skip `warGroup`); the commander's squadrons and the flight they lead are never touched.
Known vanilla-only effect: on vanilla EaW, whose squadrons launch to a spot and go idle (so the
stock AI already sent them), the Empire's bombers dealt less to capital ships after this change in the
test battle (RTS 7,625 to 3,937; Battlefront 0 to 584, with the screen and decision 170's speeds). The war plays on Remake, where it is the fix.

Auto command (decision 160) is a key, Auto command in the keyboard options (default U, free in RTS
and Battlefront), that a commander toggles in a war battle. While it is on, the war battle AI runs the
commander's own ships except the one they fly, and the squadrons those ships launch, as one group
around the piloted ship (`setAuto`, `autoPass`). It uses the group code above. The group engages
enemies within the radius of the player first, else the player's own target (the piloted ship's in
Battlefront, the directly controlled ship's in RTS), and otherwise stays with the player. Fighters
screen the piloted ship; bombers strike the player's target when it is a capital ship or a station.
With no ship flown, the commander's best ship leads like any group's main ship. Toggling it off hands
every ship back idle. A manual order hands back just the ships it orders until the next toggle: a
selection order (`commands.js` hook), an Overlord order (`spaceoverlord.js` free) or Battlefront's G
and Shift+G. Ctrl+G puts G's ships back under auto command. The allied AI's ships are never part of it.
The toggle is the commander's command (`{ c: 'warAuto' }`), so in RTS it crosses into the battle
thread like their orders and replays deterministically. The page shows an "Auto command" tag and a
message (`war/autocommand.js`), and Battlefront's I list has the key. Test:
`tools/test-war-battleai-auto.mjs`.

It takes over the ships it runs (`noAI` and `held`, so SkirmishAI, SpaceGoals plans and the free store
leave them), uses their abilities, and Battlefront's task forces skip them (`spacefleet.js` shipOk). The
commander's ships and the piloted ship are never touched, and the allied AI beside the player keeps its
own groups (decisions 122 and 139). In RTS battles it also calls the reserve in as room frees, since the
plans that would have done so have no ships left; in Battlefront, ConquestFleet does it as before. Hooks:
`main.js` stepAIs (Battlefront runs on the page) and the battle thread's think (RTS). Provisional: every
value (`BATTLE_AI`); a withdrawn ally whose side wins stays in orbit in its own war fleet. Tests:
`tools/test-war-battleai.mjs`, `tools/test-war-battleai-withdraw.mjs` and `tools/test-war-battleai-craft.mjs` (vanilla, or Remake with
`SWR_TEST_MOD` or `--mod`).

A Galactic Conquest Battlefront battle used to never end when the losing side had an unarmed,
victory-relevant structure, such as Remake's GC shipyards (the CIS starts with eight), orbital
scanners, jammers and gravity wells: Battlefront makes such scenery untargetable, so nobody could
destroy it. Upstream has the same bug. It no longer counts (`decorHidden`, spacefleet.js and
campaignbattle.js `sideBeaten`), as in Battlefront skirmish. Provisional: what the galaxy does with
the structure that survives is untested.

It differs from the war as designed: your battles are the engine's normal ones, which pause the
galaxy. The war never ends. Saves and battles keep the sandbox,
the commander and the AI's state (`warSandbox` in the galaxy snapshot).

If the galaxy map stutters while panning, check that the browser's hardware (graphics)
acceleration is on (in Chromium browsers, `chrome://gpu` or `brave://gpu` should report WebGL as
hardware accelerated). Without it the 3D draw falls back to software rendering, which a full-screen
window can't keep up with.

## What the engine does differently here

- **Nobody wins:** `game.victory.update` does nothing, so the war never ends.
- **Battles between computer players wait:** they are held as conflict zones instead of being
  autoresolved at once (`ConflictZones`, installed on the `GalacticBattles` instance). Any other
  battle goes through the engine as before.
- **No battle vote ever blocks the galaxy:** no faction is human, so the engine's
  `pendingBattle` path (which pauses the galaxy) is never taken.
- **Bigger space battle maps (decision 123):** a war battle's space map is spread out twice along
  x and y at load (`public/js/game/war/battlemap.js`, called from `main.js` and the battle thread).
  Its bounds and every placed object move out; objects, ships, ranges and speeds keep their size.
  A battle is a war battle when its galaxy snapshot carries `warSandbox`, or its setup says
  `warBattle` (for the server's battles, once it hosts them).

## Known limits (thin slice)

- Players can't fight their battles there yet: those are autoresolved when the zone's timer ends.
- A restored galaxy hashes the same as the saved one. Running two galaxies in one process makes
  them drift apart later, because some engine state is global. A server only restores into a fresh
  process, so this doesn't affect it.
- The Global AI (`war/ai/`) runs the war's AI sides: spending, fighting, goal chains, leader
  fleets and hero assignment (GLOBAL_AI_PLAN.md slices 1 to 6). The Vong crisis is not in yet.
