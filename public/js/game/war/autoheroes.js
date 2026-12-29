// Galactic War fork (GPL-3.0-or-later): what our heroes do in a battle that is settled without being fought (DESIGN.md §6 decision 449).
//
// Autoresolve weighs each side's combat power and knew nothing of the bonuses their cards promise, so the computer's own battles,
// most of a war's, went as if they had none. Each is a share of the strength of the ships it helps, as the Dark Reaper's drain is
// (reaper.js). What only sometimes holds in a fought battle (a reach, a moment, one target) counts half.
import { AMBUSH, ANALYSIS, DARKSABER, FEUDS, OVERRIDE, PROTOCOL, RECKLESS, REGEN, THEATRE, heroOf } from './heroshipdata.js';

const HALF = 0.5;
/** The share of a battle for which an ability works. */
const uptime = w => w.lasts / (w.lasts + w.recharge);
const isHero = c => !!heroOf(nameOf(c)) || !!(c.original || c.type)?.bool?.('Is_Named_Hero');
/** What the Malevolence's ion wave is worth, a share of its power (PROVISIONAL). Here, as a battle's worker can't load malevolence.js. */
export const ION_WAVE = 0.2;
const nameOf = c => (c.original || c.type)?.name;
const power = roster => roster.reduce((n, c) => n + (Math.max(0, c.power || 0) + Math.max(0, c.spawnPower || 0)) * (c.warDrain ?? 1), 0);

/** `rosters`: one list of combatants a side; `raider`: the Malevolence's id, if it is about; `study`: what Mar Tuuk has learned (study.js studyShares). Call it after reapRosters, which sets `warDrain` anew. */
export function heroRosters(rosters, raider, study = null) {
  // the Malevolence's ion wave (malevolence.js, decision 451)
  if (raider !== undefined) for (const c of rosters.flat()) if (c.record?.nid === raider) c.warDrain = (c.warDrain ?? 1) * (1 + ION_WAVE);
  const heroes = rosters.map(r => new Map(r.map(c => [heroOf(nameOf(c))?.hero, c]).filter(([h]) => h)));
  if (!heroes.some(h => h.size)) return;
  const all = rosters.map(power),
    sum = all.reduce((a, b) => a + b, 0),
    // (as they were before anything below changes them)
    strength = rosters.map(r => new Map(r.map(c => [c, power([c])]))),
    types = rosters.map(r => new Set(r.map(nameOf)));
  rosters.forEach((r, i) => {
    const has = h => heroes[i].has(h),
      among = f => rosters.some((_, j) => j !== i && f(j));
    let side = 1; // what the whole side gains
    if (has('kalani')) side += ANALYSIS.most * HALF;
    if (has('daala') && sum - all[i] >= RECKLESS.odds * all[i]) side += RECKLESS.damage * HALF;
    for (const c of r) {
      const hero = heroOf(nameOf(c))?.hero,
        feud = FEUDS[hero];
      let by = side;
      if (has('maul') && DARKSABER.ships.includes(nameOf(c))) by += DARKSABER.damage;
      if (feud && among(j => heroes[j].has(feud.hero) || feud.types?.some(t => types[j].has(t)))) by += (feud.damage - 1) * HALF;
      // HK-47, with a hero to mark. (Ships that players command from aren't told apart here)
      if (hero === 'hk47' && rosters.some((o, j) => j !== i && o.some(isHero))) by += (PROTOCOL.damage - 1) * uptime(PROTOCOL) * HALF;
      if (hero === 'loathsom') by += THEATRE.auto;
      if (hero === 'durge') by += REGEN.auto;
      // Mar Tuuk: in full, by how much of the enemy he knows
      if (has('tuuk') && study && String(c.owner).toUpperCase() === 'CIS' && sum > all[i])
        rosters.forEach((o, j) => {
          if (j !== i) for (const f of o) by += ((study[String(f.owner).toUpperCase()] || 0) * strength[j].get(f)) / (sum - all[i]);
        });
      if (nameOf(c) === AMBUSH.type) by += ((AMBUSH.damage - 1) * AMBUSH.volley) / AMBUSH.recharge;
      if (by !== 1) c.warDrain = (c.warDrain ?? 1) * by;
    }
  });
  // IG-88 silences the strongest ship against it for a part of the battle. (N-K Necrosis's one hard point is too little to count)
  heroes.forEach((has, i) => {
    if (!has.has('ig88')) return;
    const foes = rosters.filter((_, j) => j !== i).flat();
    let most = null;
    for (const c of foes) if (!most || (c.power || 0) > (most.power || 0)) most = c;
    if (most) most.warDrain = (most.warDrain ?? 1) * (1 - uptime(OVERRIDE) * HALF);
  });
}
