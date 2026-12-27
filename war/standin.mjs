// Galactic War fork (GPL-3.0-or-later): the Battlefront shooter of a battle nobody at this machine plays.
//
// Upstream's SpaceShooter (public/js/game/spaceshooter.js) is the player's cockpit, camera, HUD and menus, and beside
// them it holds what the battle itself reads: the fleet director, the gunner seats, the crews, the offers of a mode.
// Its constructor needs a renderer and a page. The battle host (war/battlehost.mjs) and the tests stand in for it with
// this: the same methods, only the fields the battle's side reads, and nothing shown or heard. A new upstream field
// that the host role needs is added here, once.
import { SpaceShooter } from '../public/js/game/spaceshooter.js';
import { SeatBoard } from '../public/js/game/spacegunner.js';
import { CapitalBays } from '../public/js/game/capitalbay.js';
import { BayFlight } from '../public/js/game/bayflight.js';
import { CraftOffers } from '../public/js/game/craftoffers.js';
import { Crews } from '../public/js/game/crews.js';
import { ComputerCrashes } from '../public/js/game/crashes.js';

/** A shooter for `world` and `game` with no page behind it; `own` replaces or adds fields. */
export function standInShooter(world, game, own = {}) {
  const shooter = Object.assign(Object.create(SpaceShooter.prototype), {
    world,
    game,
    r: null,
    net: null,
    state: 'deploy',
    me: null,
    ent: null,
    seatPicks: new Map(),
    seats: new SeatBoard(world),
    typeCount: new Map(),
    fleet: new Map(),
    fleetKind: '',
    fleetUntil: 0,
    inside: new Set(),
    hits: new WeakMap(),
    lastBy: new WeakMap(),
    crews: new Crews(),
    score: { kills: 0, assists: 0, deaths: 0, points: 0 },
    scoreScreen: null,
    deployScreen: null,
    voices: null,
    news: [],
    say() {},
    tone() {},
    voice() {},
    sound() {},
    announce() {},
    speakTo() {}
  });
  shooter.capitalBays = new CapitalBays(game);
  shooter.bayFlight = new BayFlight(shooter.capitalBays);
  shooter.offers = new CraftOffers(shooter);
  shooter.computerCrashes = new ComputerCrashes(shooter, (...line) => shooter.freeShare(...line));
  return Object.assign(shooter, own);
}
