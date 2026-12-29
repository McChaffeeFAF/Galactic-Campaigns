// Galactic War fork (GPL-3.0-or-later): heroes who fly a fighter, gunship, squadron or corvette are hard to get rid of
// (DESIGN.md §4.3.4, decisions 56, 188 and 191).
//
// They shrug off whatever isn't built to hunt them: a capital ship's fighters and point defence take minutes over what a
// pair of corvettes does quickly (heroGuard, asked for every hit in sim.js). They hurt a large ship, but slowly.
//
// Hull, shields and combat power are set on the loaded types in place, once per page, thread or server, before anything
// reads them; damage is a combat bonus of the hero's own (Remake's Combat_Bonus_Ability, so it reaches every weapon they
// fire and nobody else's). Wingmen are in it too: a squadron named for a hero is the hero's.
import { parseXML } from '../../xml.js';

const key = x => String(x || '').toUpperCase();

/**
 * The one place to tune it: `health` for hull and shields, `damage` for their guns, `guard` for the share of a hit they
 * take from a ship that isn't a counter, `counter` for the factor on one from a counter (1 if not given). `power` is the least the AI and autoresolve weigh the whole hero by (a Star
 * Destroyer is 12,500, a Victory 4,600): Remake gives most of them next to nothing. Set by test battles.
 */
export const HERO_TIERS = {
  ace: { health: 3, damage: 5, guard: 0.06, counter: 5, power: 7000 },
  hero: { health: 2, damage: 5, guard: 0.1, power: 3500 },
  // the lightest ships, which fly alone
  light: { health: 3, damage: 10, guard: 0.1, power: 3500 },
  // squadrons of heroes: several ships, each with a full set of guns
  squad: { health: 1.5, damage: 1.5, guard: 0.1, counter: 2, power: 3500 },
  // corvettes: far more hull and guns to begin with
  corvette: { health: 1.5, damage: 1.25, guard: 0.15, counter: 0.45 },
  // Urai Fen's Javelin
  frigate: { health: 1.5, damage: 1, guard: 0.25 },
  // the 35 wingmen of a 181st wing: many ships, so less each, by what they fly
  tie: { health: 2, damage: 2.5, guard: 0.1, power: 5000 },
  interceptor: { health: 2, damage: 1.5, guard: 0.1, power: 5000 },
  defender: { health: 1.5, damage: 0.35, guard: 0.1, power: 7000 }
};

/** What is built to hunt a hero, by what the hero flies: categories of the ship that fires. Heroes hunt each other. */
export const HERO_COUNTERS = {
  craft: ['ANTIFIGHTER', 'GUNSHIP', 'CORVETTE', 'ESCORTCORVETTE'],
  corvette: ['ANTICORVETTE', 'FRIGATE'],
  frigate: ['ANTIFRIGATE', 'BOMBER']
};

/** The share of a hit from an ordinary fighter that a hero in a fighter or gunship takes (the owner, decision 419). Not a bomber's. */
export const FIGHTER_SHARE = 0.4;
const dogfighter = cats => (cats.has('FIGHTER') || cats.has('INTERCEPTOR')) && !cats.has('BOMBER');

/** Every such hero, by the ship on the map, and their tier. `lead`: a tier of its own for the named one; `health`,
 * `damage` and `counter`: instead of the tier's. */
export const HERO_CRAFT = {
  Black_Squadron: { tier: 'ace', health: 4, counter: 3 }, // Vader and eight TIEs without shields
  Luke_Skywalker_X_Wing: { tier: 'ace' },
  Rogue_Squadron: { tier: 'ace', health: 1.5, damage: 2, counter: 6 }, // twelve of them
  Boba_Fett_Slave_I: { tier: 'ace', counter: 1.5 },
  '181st_Fighter_Squadron': { tier: 'tie', lead: 'ace' },
  '181st_Interceptor_Squadron': { tier: 'interceptor', lead: 'ace' },
  '181st_Defender_Squadron': { tier: 'defender', lead: 'ace' },
  Millennium_Falcon: { tier: 'hero' },
  Tantive_IV: { tier: 'corvette' },
  Mara_Jade_Z95_Headhunter: { tier: 'light' },
  Kyle_Katarn_Moldy_Crow: { tier: 'hero', damage: 9 },
  Outrider: { tier: 'light' },
  War_Ahsoka_Eta_2: { tier: 'ace', health: 7, damage: 14 }, // (her hull has a third of Luke's)
  War_Kyp_X_Wing: { tier: 'ace', health: 7, damage: 10 },
  War_HK47_Aurek: { tier: 'ace', health: 7, damage: 6 },
  Defender_Y_Squadron: { tier: 'squad', damage: 1 }, // bombers: big ships are their job
  Defender_K_Squadron: { tier: 'squad', damage: 0.5 }, // and so are these
  Xizor_Virago: { tier: 'hero' },
  Bossk_Houndstooth: { tier: 'hero' },
  IG_88_IG_2000: { tier: 'hero' },
  War_IG88_IG_2000: { tier: 'hero', health: 4 }, // the CIS's (decision 464)
  Kraytfang: { tier: 'light' },
  Peggat_Squadron: { tier: 'squad' },
  Sundered_Heart: { tier: 'corvette', damage: 0.8 },
  Sundered_Heart_Squadron: { tier: 'corvette', damage: 0.8 }, // Bail Organa
  'Urai_Interceptor-IV': { tier: 'corvette' },
  Urai_Javelin: { tier: 'frigate' },
  Savrip: { tier: 'corvette' },
  Wild_Karrde: { tier: 'corvette', damage: 0.8 }
};

const done = new WeakSet(),
  guards = new WeakMap();
const CACHES = ['_raw', '_num', '_list', '_bool', '_levels', '_cat'];
/** A stacking category of its own, so it adds to the bonuses Remake gives. */
const STACK = 188;

const bonus = (name, damage) =>
  parseXML(
    `<x><Combat_Bonus_Ability Name="War_Hero_Guns" WarSelf="yes"><Activation_Style>Space_Automatic</Activation_Style><Applicable_Unit_Types>${name}</Applicable_Unit_Types><Damage_Bonus_Percentage>${damage - 1}</Damage_Bonus_Percentage><Stacking_Category>${STACK}</Stacking_Category></Combat_Bonus_Ability></x>`
  ).children[0].children[0];

/** The types that fly for a hero: the ship itself, or a squadron's craft. */
export function craftOf(db, type) {
  const names = [...new Set(type.list('Squadron_Units'))];
  return names.length ? names.map(n => db.type(n)).filter(Boolean) : [type];
}

/** Applies HERO_CRAFT to the loaded data; a type already done is left alone. Returns the types changed. */
export function applyHeroCraft(db, table = HERO_CRAFT, tiers = HERO_TIERS) {
  const changed = [],
    writes = [];
  for (const [name, spec] of Object.entries(table)) {
    const type = db.type(name);
    if (!type) continue;
    const names = type.list('Squadron_Units'),
      total = (names.length ? names.map(n => db.type(n)).filter(Boolean) : [type]).reduce((n, t) => n + t.num('AI_Combat_Power', 0), 0);
    for (const t of craftOf(db, type)) {
      if (done.has(t)) continue;
      // a craft other squadrons fly as well keeps its values
      const shared = [...db.types.values()].some(
        o => o !== type && !key(o.name).startsWith(key(name)) && o.list('Squadron_Units').some(n => key(n) === key(t.name))
      );
      if (shared) continue;
      done.add(t);
      const {
        health,
        damage,
        guard,
        counter = 1
      } = {
        ...tiers[(spec.lead && t.bool('Is_Named_Hero') && spec.lead) || spec.tier],
        ...(spec.health && { health: spec.health }),
        ...(spec.damage && { damage: spec.damage }),
        ...(spec.counter && { counter: spec.counter })
      };
      const set = (k, by) => {
        const v = t.num(k, 0);
        if (v > 0) writes.push([t, k, v * by]);
      };
      set('Tactical_Health', health);
      set('Shield_Points', health);
      set('Shield_Refresh_Rate', health);
      set('AI_Combat_Power', Math.max(Math.sqrt(health * damage), total > 0 ? (tiers[spec.tier].power || 0) / total : 0));
      const block = t.sub('Abilities')[0] || parseXML('<x><Abilities></Abilities></x>').children[0].children[0];
      writes.push([
        t,
        null,
        Object.assign(Object.create(Object.getPrototypeOf(block)), block, { children: [...block.children, bonus(t.name, damage)] })
      ]);
      const cats = t.categories();
      guards.set(t, {
        share: guard,
        hard: counter,
        counters: HERO_COUNTERS[cats.has('FRIGATE') ? 'frigate' : cats.has('CORVETTE') || cats.has('ESCORTCORVETTE') ? 'corvette' : 'craft']
      });
      changed.push(t.name);
    }
  }
  // read everything before writing: one of them may inherit from another
  for (const [t, k, v] of writes) {
    if (k) t.props.set(k.toLowerCase(), [String(v)]);
    else t.subs.set('abilities', [v]);
  }
  if (changed.length) for (const t of db.types.values()) for (const c of CACHES) delete t[c];
  return changed;
}

/** Whether a craft is one of these heroes' or their wingmen's (once applyHeroCraft has run). */
export const isHeroCraft = type => guards.has(type);

/** The share of a hit a unit of type `target` takes from the ship type `by`: 1 for anyone but a hero. */
export function heroGuard(target, by) {
  const g = guards.get(target);
  if (!g || !by) return 1;
  const cats = by.categories();
  if (guards.has(by) || g.counters.some(c => cats.has(c))) return g.hard;
  return g.counters === HERO_COUNTERS.craft && dogfighter(cats) ? Math.max(g.share, FIGHTER_SHARE) : g.share;
}
