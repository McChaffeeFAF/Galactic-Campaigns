// Galactic War fork (GPL-3.0-or-later): the war's rules applied to a fresh galaxy, shared by the
// headless galaxy server (war/headless.mjs) and the browser's local war sandbox (galactic.js,
// started with ?war in the address; see war/README.md).
//
// Order matters, as in the server's boot: the galaxy changes before the story host loads, and
// the planet classes are read with the story host's perception equations once it has.

import { warKillers } from './heroshipdata.js';
import { heroWait } from './heroships.js';
import { db } from '../../gamedata.js';
import { applyWarColours, foldRemovedFactions, inheritHeroes } from './factions.js';
import { applyWarStarts, setWarCapitals } from './starts.js';
import { disablePlaceholders, rehomeResearch } from './placeholders.js';
import { applyWarEconomy, classifyPlanets } from './economy.js';
import { applyWarBounty } from './bounty.js';
import { warObjectScript } from './scripts.js';
import { applyWarCorridors } from './corridors.js';
import { applyCapturedHulls, applyWarHyperspace, applyWarTypes, curveHulls, megaPops } from './typeoverlay.js';
import { applyHeroCraft } from './herocraft.js';
import { lendVoices } from './warvoices.js';
import { applyCraftPower } from './autopower.js';
import { startHullTone } from './hulltone.js';

/**
 * Before the story host: the factions the war folds away, the placeholder planets, research on
 * real planets, the space-only economy and the Underworld's bounty. It runs on saves too (`restore`):
 * their factions are folded already, but the player list is rebuilt from the campaign, which would
 * bring the removed factions back as empty sides. Only a new war places the inherited heroes.
 */
export function prepareWarGalaxy(g, { restore = false } = {}) {
  // First, before anything caches a type's values: the war's own unit values (decisions 111, 113).
  applyWarTypes(db);
  applyWarColours(db); // decision 338
  applyWarTypes(db, megaPops(db)); // decision 322
  applyWarTypes(db, curveHulls(db)); // decision 366
  lendVoices(db); // decision 303: music and announcers for the war's Rebels and Underworld
  applyCapturedHulls(db);
  applyWarHyperspace(db);
  warKillers(true); // decision 229: their heroes are lone ships
  applyCraftPower(db); // decision 276
  applyHeroCraft(db); // decision 188
  startHullTone(); // the Harrower's and the Resurgent's hulls painted like the other capital ships
  // Warlords, Republic, Cartels and the empty Rebel slot hand what they hold to the Independent Forces.
  const folded = foldRemovedFactions(g);
  // the factions' starting worlds: the Rebels' pulled together (decision 110), Geonosis to the
  // Underworld and the CIS's block around Muunilinst (decision 126); a save has them already
  folded.starts = restore ? null : applyWarStarts(g);
  folded.rebels = folded.starts?.RebelAlliance ?? null;
  // a fixed capital (the CIS's Muunilinst): the player list is rebuilt from the campaign, saves too
  setWarCapitals(g);
  // their heroes join the main three (decision 51); a save has them already
  folded.inherited = restore ? [] : inheritHeroes(g);
  // the Maw starts with the star base the Death Star needs (decision 117). Remake's story script
  // places the starting stations once the story host runs, so the Global AI places it on its first
  // think (war/mawbase.js, warai.js); a save has it already
  g.warMawPending = !restore;
  // The mod's off-map placeholder planets are retired, and research moves to real planets.
  const placeholders = disablePlaceholders(g);
  rehomeResearch(
    db,
    placeholders,
    g.planets.map(p => p.name)
  );
  // Space only: no ground building, one population value, and income in place of ground buildings.
  applyWarEconomy(g);
  // A destroyed planet is an asteroid field: a stop on the hyperlanes the AI's routing passes through (decision 116).
  g.warAsteroidFields = true;
  // The Underworld's kill bounty (decision 94); Popular Discontent is paid with income (warai.js).
  applyWarBounty(g);
  g.warObjectScript = warObjectScript;
  g.warHeroWait = heroWait; // heroes the story brings back (storyplots.js)
  // Our layout changes to the Grand map: planets moved off lanes, lanes added (decision 101).
  const corridors = applyWarCorridors(g);
  return { folded, placeholders, corridors };
}

/** After the story host: holdings income by Remake's planet class (decision 93). */
export function finishWarStory(game, Reason) {
  return classifyPlanets(game, undefined, Reason);
}
