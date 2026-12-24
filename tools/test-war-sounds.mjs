// Galactic War fork (GPL-3.0-or-later): decisions 162 to 164: the war's galactic sound filter (war/sounds.js), the travel
// arrow colour matching the fleet's icon (galactic.js fleetLineColor), and Darth Vader's Black_Squadron in the hero row.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { warSoundAllowed, commanderPlanets } from '../public/js/game/war/sounds.js';
import { COMMANDER_LANE } from '../public/js/game/war/commander.js';

// 162: the sound filter, with stand-in games
{
  const fleet = { leg: null, planet: 5 },
    game = { galaxy: { warSandbox: {} }, commander: { fleets: () => [fleet] } };
  assert.deepEqual([...commanderPlanets(game)], [5]);
  assert.ok(warSoundAllowed(game, { planet: 5 }), 'the commander planet is heard');
  assert.ok(!warSoundAllowed(game, { planet: 6 }), 'a battle elsewhere is muted');
  assert.ok(!warSoundAllowed(game, { planet: null }), 'no place, no sound');
  assert.ok(!warSoundAllowed(game, { story: true }), 'story stingers and speech are muted');
  assert.ok(!warSoundAllowed(game, { lane: undefined }), "the Global AI's build is muted");
  assert.ok(!warSoundAllowed(game, { lane: 'someone-else' }), "another player's lane is muted");
  assert.ok(warSoundAllowed(game, { lane: COMMANDER_LANE }), 'the own lane is heard');
  fleet.leg = { b: 9 };
  assert.ok(warSoundAllowed(game, { planet: 9 }) && !warSoundAllowed(game, { planet: 5 }), 'in transit it is the destination');
  assert.ok(warSoundAllowed({ galaxy: {} }, { story: true }), 'outside a war everything is heard');
  assert.ok(!warSoundAllowed({ galaxy: { warSandbox: {} } }, { planet: 5 }), 'no commander yet: planet sounds are muted');
}

const { bootWar, gamePath } = await import('../war/headless.mjs');
const mod = process.env.SWR_REMAKE || 'C:/Program Files (x86)/Steam/steamapps/workshop/content/32470/3372762649';
let installed = existsSync(mod);
try {
  gamePath();
} catch {
  installed = false;
}
if (!installed) console.log('skipped the Remake part: no game install or no Remake at', mod);
else {
  const { db } = await import('../public/js/gamedata.js');
  const { paneRole } = await import('../public/js/game/orbitpanes.js');
  const { ALLY_AI_TINT } = await import('../public/js/game/war/commander.js');
  const { namedMember } = await import('../public/js/game/war/herotype.js');
  const { scheduleHeroRespawn } = await import('../public/js/game/galacticherorespawn.js');
  const { Commander } = await import('../public/js/game/war/commander.js');
  const war = await bootWar({ mod });
  const { game, galaxy: g } = war;
  g.warSandbox ||= {};
  game.me = 'Empire';

  // 162: the real galactic event hook plays through the filter
  {
    const played = [];
    game.audio = { play: s => played.push(s) };
    const C = (game.commander = new Commander(game));
    C.state.faction = g.players.find(p => /^empire$/i.test(p.faction)).faction;
    game.eventSound('x', { planet: 0 });
    assert.deepEqual(played, [], 'no commander fleet: nothing is heard');
    game.eventSound('own', { lane: COMMANDER_LANE });
    assert.deepEqual(played, ['own']);
    game.commander = null;
  }

  // 163: the arrow is the icon's colour, relative colours or not
  {
    const C = { isFleet: f => f.mine, tint: p => (p.role === 'ally' ? ALLY_AI_TINT : null) };
    game.commander = C;
    const mine = { owner: 'Empire', mine: true, units: [1] },
      friend = { owner: 'Empire', units: [1] },
      foe = { owner: 'Rebels', units: [1] };
    for (const relative of [false, true]) {
      game.simplifiedFactionColors = relative;
      assert.deepEqual(game.fleetLineColor('Empire', mine), game.factionColor('Empire'), 'the own fleet: its owner colour');
      assert.deepEqual(game.fleetLineColor('Rebels', foe), game.factionColor('Rebels'), 'a hostile fleet: its owner colour');
      assert.equal(paneRole(C, 'Empire', friend), 'ally');
      assert.deepEqual(game.fleetLineColor('Empire', friend), ALLY_AI_TINT, "an allied AI fleet: the friendly pane's green");
    }
    game.simplifiedFactionColors = true;
    const player = db.constants.str('Player_Color');
    assert.ok(player, 'the mod has a Player_Color');
    assert.notDeepEqual(game.fleetLineColor('Rebels', foe), game.fleetLineColor('Empire', mine), 'relative: own and enemy differ');
    game.simplifiedFactionColors = undefined;
    game.commander = null;
  }

  // 164: Darth Vader is the Empire's Black_Squadron, and the hero row and respawn see him
  {
    const squadron = db.type('Black_Squadron');
    assert.ok(squadron && !squadron.bool('Is_Named_Hero'), 'the squadron is not itself named');
    assert.equal(namedMember(squadron)?.name, 'TIE_Advanced', 'its named member is Vader');
    const fleet = g.fleets.find(f => /^empire$/i.test(f.owner) && f.units.some(u => u.type.name === 'Black_Squadron'));
    assert.ok(fleet, "Vader's Black_Squadron starts as an Empire fleet");
    const record = fleet.units.find(u => u.type.name === 'Black_Squadron'),
      p = g.planets[fleet.planet];
    assert.ok(scheduleHeroRespawn(game, record, p, 'Empire', null, 10), 'killed, he is queued to respawn');
    assert.equal(p.killedHeroes.at(-1).type, 'Black_Squadron');
  }
  console.log('war sounds, arrow colours and Vader: ok');
}
process.exit(0);
