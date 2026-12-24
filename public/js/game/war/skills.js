// Galactic War fork (GPL-3.0-or-later): the officer's skill trees (docs/galactic-war/SKILLS.md, decisions 203 to 217).
//
// Plain data and rules on the commander's state (s.skills = { tree id: [option of tier 1, option of tier 2, ...] }), so the
// galaxy, the battle set-up and the tests share them. A tree's tiers are taken in order, a point each; a tier is a choice
// of two or a set bonus (one option). The battle side applies the summed effects: war/commanderbattle.js, which also runs the active
// abilities (their buttons: war/skillbar.js). Only trees with tiers can be opened; the others are shown as coming.

/**
 * Effects, all on the commander's own ship: damage, rate (fire rate), range and speed are added shares, always on;
 * shieldHit (the target's shields are up at the hit), hullHit (they are down), capital, close and far are added damage
 * shares under that condition. An active is { id, dur, every, rate, speed } in seconds and shares; a later tier's active of the
 * same id replaces its values; refund is the share of the remaining wait a destroyed capital ship takes away.
 *
 * Experienced Engineer, on the commander's own ship: shield (strength), regen (shield recharge) and tough (less damage taken)
 * are always on; partTough (a hit on a ship part), pdTough (from fighters, bombers and missiles), capTough (from capital
 * ships), wallTough (the shields are up) and lastTough (below half hull) are taken off under that condition. fieldRepair
 * mends the hull out of combat and survive leaves the ship alive once. Its active mends: hull and shield shares over dur,
 * parts rebuilt, near the share of it nearby friendly ships get.
 *
 * Brilliant Leadership, on friendly ships near the flagship and never on itself: auraTough, auraDamage, auraSpeed, auraRegen and
 * auraRate as above, auraWing (fighters' and bombers' damage), auraLast (less damage below half hull), auraFocus (damage to
 * the flagship's own target) and reach (the radius). Its active takes tough off and adds rate; all: in the whole battle. On the
 * galaxy map orders is how much faster the officer's ordered ships are ready, and callFleet opens Call a fleet (officergalaxy.js).
 *
 * Logistics Specialist: income, shipCost and yardCost (modules and flagship swaps) are shares of money; orders as above; travel
 * is galaxy speed, pop the population cap, depot how many jumps away a yard may be; salvage and insurance pay shares of ships'
 * value; rush opens Finish an order (officergalaxy.js). In battle hangar is how much faster lost fighters are replaced, and its
 * active resupplies: refresh is the share taken off the ships' ability waits, fleetShield a share of the fleet's shields.
 *
 * Adept Tactician, on the officer's whole fleet (officertactics.js): helm (speed and turning), opening (damage in the first
 * minute), evasive (less damage from capital ships), flank (damage from the side or behind), ambush (damage just after arriving
 * or jumping), breakaway (faster retreat) and breakTough (less damage in it); pin slows the retreat of enemies nearby; muster,
 * wave and anywhere are the friendly AI's reserve: arrives faster, with stronger shields, by the flagship. Its active jumps.
 * On the galaxy map (officersight.js) sight, charts, intercept and farSight are jumps seen, plan shows the enemy's force before a
 * battle and falseSize is the share of the fleet's strength the enemy AI sees.
 *
 * Raider: outTough (the fleet takes less damage when outnumbered), underdog (deals more and takes less against 1.5 times its size),
 * strike (the flagship's damage in its first 30 seconds), breakaway as above, wolf (frigates' and corvettes' damage), cripple (a
 * hit on engines slows the target), prize (a share of capital ships' value) and king (reinforcements). On the galaxy map
 * (officerraids.js) plunder and sabotage follow a win at an enemy world, silent hides the fleet from the AI a jump away, and
 * bounty and raid open those abilities.
 *
 * An option with `needs` waits for something the game doesn't have yet: it can't be taken, so no point buys nothing.
 */
export const TREES = {
  gunnery: {
    name: 'Gunnery Specialist',
    text: 'Your own ship hits harder, faster and from further away.',
    tiers: [
      [
        { name: 'Heavy charges', text: '3% more damage', fx: { damage: 0.03 } },
        { name: 'Drilled crews', text: 'Fires 3% faster', fx: { rate: 0.03 } }
      ],
      [
        { name: 'Long guns', text: '4% more range', fx: { range: 0.04 } },
        { name: 'Hot engines', text: '5% faster', fx: { speed: 0.05 } }
      ],
      [{ name: 'Gunnery Doctrine', text: '2% more damage and fires 2% faster', fx: { damage: 0.02, rate: 0.02 } }],
      [
        { name: 'Shield breaker', text: '6% more damage to shields', fx: { shieldHit: 0.06 } },
        { name: 'Hull breaker', text: '6% more damage to hull and ship parts', fx: { hullHit: 0.06 } }
      ],
      [
        { name: 'Fire control', text: '5% more range', fx: { range: 0.05 } },
        { name: 'Attack speed', text: '5% faster', fx: { speed: 0.05 } }
      ],
      [
        {
          name: 'Full Broadside',
          text: 'Ability: fires 20% faster for 12 seconds, every 2 minutes',
          active: { id: 'broadside', name: 'Full Broadside', dur: 12, every: 120, rate: 0.2 }
        }
      ],
      [
        { name: 'Rapid reload', text: 'Fires 4% faster', fx: { rate: 0.04 } },
        { name: 'Ship hunter', text: '6% more damage to capital ships', fx: { capital: 0.06 } }
      ],
      [
        { name: 'Knife fighter', text: '6% more damage at close range', fx: { close: 0.06 } },
        { name: 'Marksman', text: '6% more damage at long range', fx: { far: 0.06 } }
      ],
      [
        {
          name: 'Master Gunner',
          text: '3% more damage and fires 3% faster. Full Broadside lasts 20 seconds and makes you 10% faster. Destroying a capital ship halves the wait for the next one',
          fx: { damage: 0.03, rate: 0.03 },
          active: { id: 'broadside', name: 'Full Broadside', dur: 20, every: 120, rate: 0.2, speed: 0.1, refund: 0.5 }
        }
      ]
    ]
  },
  engineer: {
    name: 'Experienced Engineer',
    text: 'Your own ship survives longer and repairs itself.',
    tiers: [
      [
        { name: 'Tuned emitters', text: '3% stronger shields', fx: { shield: 0.03 } },
        { name: 'Braced hull', text: 'Takes 3% less damage', fx: { tough: 0.03 } }
      ],
      [
        { name: 'Fast capacitors', text: 'Shields recharge 6% faster', fx: { regen: 0.06 } },
        { name: 'Hardened mounts', text: 'Ship parts take 6% less damage', fx: { partTough: 0.06 } }
      ],
      [
        {
          name: 'Damage Control Teams',
          text: 'After 10 seconds without being hit, your hull slowly repairs, up to 50%',
          fx: { fieldRepair: 1 }
        }
      ],
      [
        { name: 'Point defense', text: '6% less damage from fighters, bombers and missiles', fx: { pdTough: 0.06 } },
        { name: 'Heavy bulkheads', text: '6% less damage from capital ships', fx: { capTough: 0.06 } }
      ],
      [
        { name: 'Backup generators', text: '5% stronger shields', fx: { shield: 0.05 } },
        {
          name: 'Field yards',
          text: "Your fleet's repairs on the galaxy map are 15% faster and cheaper",
          fx: { yardRepair: 0.15 },
          needs: 'repairs on the galaxy map'
        }
      ],
      [
        {
          name: 'Emergency Repairs',
          text: 'Ability: restores 15% hull and 25% shields over 10 seconds, every 3 minutes',
          active: { id: 'repairs', name: 'Emergency Repairs', dur: 10, every: 180, hull: 0.15, shield: 0.25 }
        }
      ],
      [
        { name: 'Quick recovery', text: 'Shields recharge 8% faster', fx: { regen: 0.08 } },
        { name: 'Layered armor', text: 'Takes 4% less damage', fx: { tough: 0.04 } }
      ],
      [
        { name: 'Shield wall', text: '6% less damage while your shields are up', fx: { wallTough: 0.06 } },
        { name: 'Last stand', text: '6% less damage below half hull', fx: { lastTough: 0.06 } }
      ],
      [
        {
          name: 'Chief Engineer',
          text: '3% stronger shields and takes 3% less damage. Emergency Repairs also rebuilds one destroyed part and gives nearby friendly ships half its effect. Once per battle, a killing blow leaves you at 10% hull instead',
          fx: { shield: 0.03, tough: 0.03, survive: 1 },
          active: { id: 'repairs', name: 'Emergency Repairs', dur: 10, every: 180, hull: 0.15, shield: 0.25, parts: 1, near: 0.5 }
        }
      ]
    ]
  },
  leadership: {
    name: 'Brilliant Leadership',
    text: 'Makes friendly ships near you stronger, but not your own ship.',
    tiers: [
      [
        { name: 'Steady crews', text: 'Nearby ships take 3% less damage', fx: { auraTough: 0.03 } },
        { name: 'Focused fire', text: 'Nearby ships deal 3% more damage', fx: { auraDamage: 0.03 } }
      ],
      [
        { name: 'Clear signal', text: 'Your aura reaches 15% further', fx: { reach: 0.15 } },
        { name: 'Recruiter', text: 'Galaxy map: ships you order are ready 15% faster', fx: { orders: 0.15 } }
      ],
      [
        {
          name: 'Command Presence',
          text: 'Nearby ships deal 3% more damage and move 3% faster',
          fx: { auraDamage: 0.03, auraSpeed: 0.03 }
        }
      ],
      [
        { name: 'Shield drills', text: 'Nearby shields recharge 6% faster', fx: { auraRegen: 0.06 } },
        { name: 'Gun drills', text: 'Nearby ships fire 3% faster', fx: { auraRate: 0.03 } }
      ],
      [
        { name: 'Wing leader', text: 'Nearby fighters and bombers deal 6% more damage', fx: { auraWing: 0.06 } },
        {
          name: 'Call for Aid',
          text: 'In a battle, friendly AI fleets one jump further away come to help',
          fx: { aid: 1 },
          needs: 'AI fleets that join a running battle'
        }
      ],
      [
        {
          name: 'Rally',
          text: 'Ability: for 15 seconds nearby ships take 15% less damage and fire 10% faster, every 2 minutes',
          active: { id: 'rally', name: 'Rally', dur: 15, every: 120, rally: { tough: 0.15, rate: 0.1 } }
        }
      ],
      [
        { name: 'Discipline', text: 'Nearby ships take 3% less damage', fx: { auraTough: 0.03 } },
        { name: 'Aggression', text: 'Nearby ships deal 3% more damage', fx: { auraDamage: 0.03 } }
      ],
      [
        { name: 'Hold the line', text: 'Nearby ships below half hull take 5% less damage', fx: { auraLast: 0.05 } },
        { name: 'Press the attack', text: 'Nearby ships deal 5% more damage to the ship you target', fx: { auraFocus: 0.05 } }
      ],
      [
        {
          name: 'Living Legend',
          text: 'Rally reaches every friendly ship in the battle and lasts 25 seconds. Galaxy map: call a friendly AI fleet to join you, every 20 minutes',
          fx: { callFleet: 1 },
          active: { id: 'rally', name: 'Rally', dur: 25, every: 120, rally: { tough: 0.15, rate: 0.1, all: true } }
        }
      ]
    ]
  },
  tactician: {
    name: 'Adept Tactician',
    text: 'Choose where and when your fleet fights.',
    tiers: [
      [
        { name: 'Sharp helmsmen', text: 'Your fleet moves and turns 8% faster', fx: { helm: 0.08 } },
        { name: 'Quick muster', text: 'Friendly AI ships in reserve arrive 20% faster', fx: { muster: 0.2 } }
      ],
      [
        { name: 'Scout network', text: 'Galaxy map: see enemy fleets two jumps further away', fx: { sight: 2 } },
        {
          name: 'Star charts',
          text: "Galaxy map: see the defenses and what's being built at any enemy world within three jumps of your fleet",
          fx: { charts: 3 }
        }
      ],
      [
        {
          name: 'Battle Plan',
          text: "Before a battle, see the enemy's full force, reserves included. Your fleet deals 5% more damage for the first minute. Choosing the side you arrive from comes later",
          fx: { plan: 1, opening: 0.05 }
        }
      ],
      [
        { name: 'Evasive pattern', text: 'Your fleet takes 6% less damage from capital ships', fx: { evasive: 0.06 } },
        { name: 'Flanking', text: 'Your fleet deals 10% more damage from the side or behind', fx: { flank: 0.1 } }
      ],
      [
        {
          name: 'Intercepts',
          text: 'Galaxy map: see where enemy fleets within three jumps are heading, and when they arrive',
          fx: { intercept: 3 }
        },
        {
          name: 'False signals',
          text: 'Galaxy map: the enemy sees your fleet as half its real size, until it has fought you',
          fx: { falseSize: 0.5 }
        }
      ],
      [
        {
          name: 'Tactical Jump',
          text: 'Ability: you and the ships of your fleet near you make a short hyperspace jump, straight ahead or to a point you pick in the tactical view, every 2 minutes',
          active: { id: 'jump', name: 'Tactical Jump', dur: 0, every: 120, jump: true }
        }
      ],
      [
        { name: 'Ambush', text: 'Your ships deal 15% more damage for 20 seconds after arriving or jumping', fx: { ambush: 0.15 } },
        {
          name: 'Clean break',
          text: 'Your fleet retreats 40% faster and takes 10% less damage while doing it',
          fx: { breakaway: 0.4, breakTough: 0.1 }
        }
      ],
      [
        { name: 'Pin them down', text: 'Enemy ships near you take 50% longer to retreat', fx: { pin: 0.5 } },
        {
          name: 'Second wave',
          text: 'Friendly AI ships from the reserve arrive with 20% stronger shields for their first minute',
          fx: { wave: 0.2 }
        }
      ],
      [
        {
          name: 'Grand Tactician',
          text: "Tactical Jump is ready every 75 seconds and restores 10% shields to every ship that jumps. Friendly AI ships in reserve arrive beside you. Galaxy map: see every enemy fleet within five jumps and where it's heading",
          fx: { anywhere: 1, farSight: 5 },
          active: { id: 'jump', name: 'Tactical Jump', dur: 0, every: 75, jump: true, jumpShield: 0.1 }
        }
      ]
    ]
  },
  logistics: {
    name: 'Logistics Specialist',
    text: 'More ships, more money and faster travel.',
    tiers: [
      [
        { name: 'Quartermaster', text: '8% more income', fx: { income: 0.08 } },
        { name: 'Bulk orders', text: 'Ships cost you 5% less', fx: { shipCost: 0.05 } }
      ],
      [
        { name: 'Fast convoys', text: 'Your fleet travels 10% faster', fx: { travel: 0.1 } },
        { name: 'Priority yards', text: 'Ships you order are ready 15% faster', fx: { orders: 0.15 } }
      ],
      [{ name: 'Extended supply', text: 'Your fleet may have 25 more population', fx: { pop: 25 } }],
      [
        { name: 'Yard contacts', text: 'Modules and flagship swaps cost 15% less', fx: { yardCost: 0.15 } },
        { name: 'Forward depot', text: 'Order ships from any friendly shipyard within one jump. They fly to your fleet', fx: { depot: 1 } }
      ],
      [
        { name: 'Deep hangars', text: 'In battle, lost fighters and bombers are replaced 20% faster', fx: { hangar: 0.2 } },
        {
          name: 'Supply train',
          text: 'Your fleet slowly repairs while traveling or waiting, up to 75% hull',
          fx: { train: 1 },
          needs: 'repairs on the galaxy map'
        }
      ],
      [
        {
          name: 'Resupply',
          text: "Ability: replaces your fleet's lost fighters and bombers at once, and halves the wait for every ship's abilities, every 3 minutes",
          active: { id: 'resupply', name: 'Resupply', dur: 0, every: 180, refresh: 0.5 }
        }
      ],
      [
        { name: 'Hyperlane charts', text: 'Your fleet travels another 10% faster', fx: { travel: 0.1 } },
        { name: 'Trade agreements', text: 'Ships cost you 5% less', fx: { shipCost: 0.05 } }
      ],
      [
        {
          name: 'War salvage',
          text: '10% of the value of every enemy ship destroyed in your battles, whoever destroys it',
          fx: { salvage: 0.1 }
        },
        { name: 'Insurance', text: '25% of the value of every ship you lose', fx: { insurance: 0.25 } }
      ],
      [
        {
          name: 'Master of Logistics',
          text: "5% more income, and orders from any friendly shipyard within three jumps. Finish one ship order at once every 15 minutes, never a mega ship. Resupply also restores 15% of the fleet's shields and is ready every 2 minutes",
          fx: { income: 0.05, depot: 3, rush: 1 },
          active: { id: 'resupply', name: 'Resupply', dur: 0, every: 120, refresh: 0.5, fleetShield: 0.15 }
        }
      ]
    ]
  },
  raider: {
    name: 'Raider',
    text: 'Win when outnumbered and strike behind the front.',
    tiers: [
      [
        { name: 'Fast attack', text: 'Your ship is 5% faster', fx: { speed: 0.05 } },
        {
          name: 'Plunder',
          text: 'Galaxy map: winning a battle at an enemy world pays you 15% of what it earns in 5 minutes',
          fx: { plunder: 0.15 }
        }
      ],
      [
        { name: 'Slippery', text: 'Your fleet takes 4% less damage when outnumbered', fx: { outTough: 0.04 } },
        {
          name: 'Silent running',
          text: 'Galaxy map: enemies notice your fleet only when it is one jump closer than normal',
          fx: { silent: 1 }
        }
      ],
      [
        {
          name: 'Underdog',
          text: 'Against a force at least 1.5 times as big as your side, your fleet deals 5% more damage and takes 5% less',
          fx: { underdog: 0.05 }
        }
      ],
      [
        { name: 'Opening strike', text: 'Your ship deals 10% more damage for its first 30 seconds in a battle', fx: { strike: 0.1 } },
        { name: 'Quick exit', text: 'Your fleet retreats 25% faster', fx: { breakaway: 0.25 } }
      ],
      [
        {
          name: 'Saboteurs',
          text: 'Galaxy map: after you win at an enemy world, enemy shipyards there and within one jump build 25% slower for 5 minutes',
          fx: { sabotage: 0.25 }
        },
        {
          name: 'Bounty Hunters',
          text: 'Galaxy map: hire them for 10,000 credits to take a minor enemy hero within two jumps out of the war for 10 minutes, every 15 minutes. They can fail',
          fx: { bounty: 1 }
        }
      ],
      [
        {
          name: 'Raid',
          text: 'Galaxy map: your fleet passes one enemy world and attacks a world behind it, every 10 minutes. If you lose, you retreat back past the world you skipped',
          fx: { raid: 1 }
        }
      ],
      [
        { name: 'Wolf pack', text: "Your fleet's frigates and corvettes deal 8% more damage", fx: { wolf: 0.08 } },
        { name: 'Hard target', text: 'Your fleet takes 6% less damage when outnumbered', fx: { outTough: 0.06 } }
      ],
      [
        { name: 'Cripple', text: "Your ship's hits on engines slow the target by 15% for 5 seconds", fx: { cripple: 0.15 } },
        { name: 'Prize money', text: '15% of the value of every capital ship your fleet destroys', fx: { prize: 0.15 } }
      ],
      [
        {
          name: 'Raider King',
          text: 'Every 5 minutes in a battle, a random group of ships of your faction arrives to help you',
          fx: { king: 1 }
        }
      ]
    ]
  }
};

/** An officer picks three of the six trees (decision 203); a tree counts once a point is in it. */
export const MAX_TREES = 3;
/** Provisional: the fee to take every point back, over a friendly planet (PLAN.md §4). */
export const RESPEC_FEE = 5000;
/** Provisional: "close" and "long" range as shares of the ship's longest weapon range (Knife fighter, Marksman). */
export const CLOSE_SHARE = 0.4;
export const FAR_SHARE = 0.7;

const picks = (s, tree) => s?.skills?.[tree] || [];
export const openTrees = s => Object.keys(TREES).filter(id => picks(s, id).length);
export const pointsSpent = s => Object.keys(TREES).reduce((n, id) => n + picks(s, id).length, 0);
/** The option taken at a tier (0-based), or -1. */
export const pickAt = (s, tree, tier) => picks(s, tree)[tier] ?? -1;

/** Why the next tier of `tree` can't be taken with `option`, or null. `points` is the officer's total. */
export function skillBlock(s, tree, option, points) {
  const t = TREES[tree];
  if (!t) return 'No such tree';
  if (!t.tiers) return 'Coming later';
  const tier = picks(s, tree).length;
  if (tier >= t.tiers.length) return 'This tree is complete';
  if (!Number.isInteger(option) || !t.tiers[tier][option]) return 'No such skill';
  if (t.tiers[tier][option].needs) return `Needs ${t.tiers[tier][option].needs}, coming later`;
  if (!tier && openTrees(s).length >= MAX_TREES) return `You can only use ${MAX_TREES} trees`;
  if (pointsSpent(s) >= points) return 'No skill points left';
  return null;
}

/** Takes the next tier of a tree. Returns the reason it can't, or null. */
export function takeSkill(s, tree, option, points) {
  const why = skillBlock(s, tree, option, points);
  if (why) return why;
  s.skills = { ...(s.skills || {}), [tree]: [...picks(s, tree), option] };
  return null;
}

/** The summed effects of the skills taken: every key a tree has, 0 when not taken, and actives: [...]. */
const KEYS = new Set(
  Object.values(TREES)
    .flatMap(t => (t.tiers || []).flat())
    .flatMap(o => Object.keys(o.fx || {}))
);
export function skillEffects(s) {
  const e = { ...Object.fromEntries([...KEYS].map(k => [k, 0])), actives: [] };
  for (const id of Object.keys(TREES))
    picks(s, id).forEach((option, tier) => {
      const o = TREES[id].tiers?.[tier]?.[option];
      if (!o) return;
      for (const [k, v] of Object.entries(o.fx || {})) e[k] = k === 'depot' ? Math.max(e[k], v) : e[k] + v;
      if (!o.active) return;
      const at = e.actives.findIndex(a => a.id === o.active.id);
      if (at < 0) e.actives.push({ ...o.active });
      else e.actives[at] = { ...o.active };
    });
  return e;
}

const BIG = new Set(['CAPITAL', 'SUPER']);
export const isCapital = u => BIG.has(u?.sizeClass);

/** The damage factor of the officer's ship on one hit, from the conditional skills. */
export function skillHitFactor(fx, ship, target) {
  if (!fx) return 1;
  let add = target.shield > 0 ? fx.shieldHit || 0 : fx.hullHit || 0;
  if (fx.capital && isCapital(target)) add += fx.capital;
  if ((fx.close || fx.far) && ship.maxRange > 0) {
    const d = Math.hypot(target.x - ship.x, target.y - ship.y) / ship.maxRange;
    if (d <= CLOSE_SHARE) add += fx.close || 0;
    else if (d >= FAR_SHARE) add += fx.far || 0;
  }
  return 1 + add;
}

/** The factor on a hit the officer's ship takes. `by` is the ship that fired; small: a fighter, bomber or missile; part: it is on a ship part. */
export function skillGuardFactor(fx, ship, { by = null, small = false, part = false } = {}) {
  if (!fx) return 1;
  let less = small ? fx.pdTough || 0 : 0;
  if (isCapital(by)) less += fx.capTough || 0;
  if (ship.shield > 0) less += fx.wallTough || 0;
  else if (part) less += fx.partTough || 0;
  if (fx.lastTough && ship.healthFrac < 0.5) less += fx.lastTough;
  return 1 - less;
}
