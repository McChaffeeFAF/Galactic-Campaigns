// Galactic War fork (GPL-3.0-or-later): the Tariff-class droid carrier, a Trade Federation ship of our own (DESIGN.md §6).
//
// The model, its textures and its card are ours (tools/war-art/tf_carrier.py). Every figure below was chosen against the fleet of
// Remake Reforged 5.21: half as long as a Munificent and as wide as that is long; the price and the garrison of the mod's light
// carriers (Ton-Falk, Quasar Fire, Usurper), where a Munificent costs less and fights its own battles. Its guns only keep fighters
// off. What it is for flies out of its wings: the mod's own Vulture and Hyena droids.
//
// The CIS builds it where it builds its frigates. The Empire, the Rebels and the Underworld build it as they do the other ships
// of the Separatists' yards: only at the worlds that have them (typeoverlay.js CAPTURED gives the last two their war names).
//
// Nothing is made without the mod's Munificent and its droids. Imports only what has no imports of its own: gamedata.js loads this.
import { describeShip, warLine } from "./warcards.js";

export const CARRIER = "War_TF_Carrier";
// the same ship twice, with one set of textures: only the CIS's carries the CIS's emblem
const MODEL = "WAR_TF_CARRIER.ALO";
const PLAIN = "WAR_TF_CARRIER_PLAIN.ALO";
/** The worlds with Separatist yards, where others than the CIS can build it: those the mod gives the Munificent. */
export const CARRIER_WORLDS = [
  "Mustafar_GC",
  "Muunilinst_GC",
  "Cato_Neimoidia_GC",
  "MonCalamari_GC",
];

/** By the mod's code for the side: who, and where. The CIS's yards are the mod's own for its frigates. */
const SIDES = {
  CIS: {
    faction: "CIS",
    yards:
      "GC_Shipyard_CIS | EU_Shipyard_CIS | OW_Shipyard_CIS | IW_Shipyard_CIS",
  },
  E: {
    faction: "Empire",
    yards: "GC_Shipyard1_E",
    worlds: true,
    needs: "Empire_Frigate_Shipyard",
  },
  R: {
    faction: "Rebel",
    yards: "GC_Shipyard1_R",
    worlds: true,
    needs: "Rebel_Frigate_Shipyard",
  },
  U: {
    faction: "Underworld",
    yards: "GC_Shipyard1_U",
    worlds: true,
    needs: "Underworld_Frigate_Shipyard",
  },
};
export const CARRIER_TYPES = Object.keys(SIDES).map(
  (side) => `${CARRIER}_${side}`,
);

/** Squadrons: at once, and in reserve. */
const FLIES = [
  ["Vulture_Droid_Squadron", 2, 7, "Vulture droid squadrons"],
  ["Hyena_Droid_Squadron", 1, 4, "Hyena bomber squadrons"],
];

const HULL = 10500;
const both = (names) => names.flatMap((n) => [n + "_R", n + "_L"]);
const GUNS = both(["LL_TURRET", "LL_TIP", "LL_AFT", "LL_UNDER"]);
/** Those that turn (gunturrets.js): degrees a second, how long their barrels are and how far aside each lies. The wing tips' are fixed. */
export const CARRIER_TURRETS = {
  LL_TURRET: [30, 11, 1.5, -1.5],
  LL_AFT: [45, 6, 0.75, -0.75],
  LL_UNDER: [45, 6, 0.75, -0.75],
};
const turretOf = (bone) => CARRIER_TURRETS[bone.replace(/_[RL]$/, "")];
const PARTS = [
  ...GUNS.map((bone) => ({ bone, gun: true, health: 1200 })),
  ...both(["BAY_FORE", "BAY_AFT"]).map((bone) => ({
    bone,
    type: "FIGHTER_BAY",
    text: "TEXT_FIGHTER_BAY_HARDPOINT",
    health: 1800,
  })),
  {
    bone: "HP_ENGINES",
    type: "ENGINE",
    text: "TEXT_ENGINE_HARDPOINT",
    health: 2500,
  },
  {
    bone: "HP_SHIELD",
    type: "SHIELD_GENERATOR",
    text: "TEXT_SHIELD_GENERATOR_HARDPOINT",
    health: 2500,
  },
];
const partName = (bone) => "HP_War_TF_Carrier_" + bone;
/** The models, the CIS's first, and the bones its weapons, hangars and engines need (tests). */
export const carrierBones = () => [[MODEL, PLAIN], PARTS.map((p) => p.bone)];

const maker = (ObjType, store) => (tag, name, parent, props) => {
  const o = new ObjType(tag, name);
  if (parent) {
    o.parent = parent;
    o.props.set("variant_of_existing_type", [parent.name]);
  }
  for (const [k, v] of Object.entries(props))
    o.props.set(k.toLowerCase(), Array.isArray(v) ? v : [String(v)]);
  store(o);
  return o;
};

/** The ships, while the game's types are read (heroshipdata.js addHeroHulls). */
export function addCarrier(db, ObjType) {
  const like = db.type("Munificent_Frigate_CIS"),
    base = db.type("Frigate_Base");
  if (
    !like ||
    !base ||
    FLIES.some(([f]) => !db.type(f)) ||
    db.type(CARRIER_TYPES[0])
  )
    return;
  const make = maker(ObjType, (o) => db.addType(o));
  for (const [side, { faction, yards, worlds, needs }] of Object.entries(
    SIDES,
  )) {
    const name = `${CARRIER}_${side}`;
    const t = make("SpaceUnit", name, base, {
      Space_Model_Name: side === "CIS" ? MODEL : PLAIN,
      Scale_Factor: 1,
      Custom_Hard_XExtent: 95, // half its length, then half its width: it is twice as wide as it is long
      Custom_Hard_YExtent: 200,
      Icon_Name: "WAR_CARD_TF_CARRIER.PNG",
      Text_ID: warLine("WAR_TF_CARRIER_NAME", "Tariff-class Droid Carrier"),
      GUI_Row: 1,
      CategoryMask: "Frigate",
      Targeting_Priority_Set: "Corvette",
      Property_Flags: "Kiter", // the mod's own light carriers have it: it stays away from what it can't fight
      // who builds it, and where
      Affiliation: faction,
      Tech_Level: 1,
      Required_Star_Base_Level: 1,
      Required_Special_Structures: yards,
      ...(worlds && { Required_Planets: CARRIER_WORLDS.join(", ") }),
      ...(needs && { Tactical_Build_Prerequisites: needs }),
      Population_Value: 9,
      Build_Cost_Credits: 5000,
      Build_Time_Seconds: 38,
      Tactical_Build_Cost_Multiplayer: 5000,
      Tactical_Build_Time_Seconds: 38,
      // without its droids; the war counts those by themselves
      AI_Combat_Power: 900,
      // how it flies: a barge
      Max_Speed: 3.2,
      Max_Rate_Of_Turn: 0.38,
      Max_Rate_Of_Roll: 0.15,
      Bank_Turn_Angle: 25,
      Max_Thrust: 0.05,
      // what it takes
      Armor_Type: "Armor_Starship_050",
      Shield_Armor_Type: "Shield_Starship",
      Shield_Points: 11000,
      Shield_Refresh_Rate: 180,
      Tactical_Health: HULL,
      Space_FOW_Reveal_Range: 1800,
      Targeting_Max_Attack_Distance: 3500, // as the Ton-Falk's: how far off it sends its craft
      Autonomous_Move_Extension_Vs_Attacker: 1000,
      HardPoints: PARTS.map((p) => partName(p.bone)).join(", "),
      Starting_Spawned_Units_Tech_0: FLIES.map(([f, n]) => `${f}, ${n}`),
      Reserve_Spawned_Units_Tech_0: FLIES.map(([f, , n]) => `${f}, ${n}`),
      Death_Explosions: "Large_Explosion_Space",
      Remove_Upon_Death: "true",
    });
    // the voices and the engines' sound of the frigate its crews come from, and that ship's Redirect Power To Engines
    for (let o = like; o && o !== base; o = o.parent)
      for (const [k, v] of o.props)
        if (/^(death_)?sfxevent_/.test(k) && !t.props.has(k)) t.props.set(k, v);
    const able = like.sub("Unit_Abilities_Data");
    if (able.length) t.subs.set("unit_abilities_data", able);
    describeShip(t, t, {
      cls: "Light carrier",
      does: [
        `${GUNS.length} × Light laser battery`,
        ...FLIES.map(
          ([, n, more, text]) =>
            `${n} ${n > 1 ? text : text.replace(/s$/, "")} (+${more})`,
        ),
      ],
      history:
        "A Trade Federation landing barge that no longer lands. Neimoidian yards took out its troop racks and filled all four wings with " +
        "droid fighters. It is cheap to crew, slow to turn, and never meant to be near the shooting.",
    });
  }
}

/**
 * Its parts: hard points load after the ships (heroshipdata.js addWarHardpoints). The engines name no Engine_Particles: that is one
 * glow for the whole ship, and here it would hang between the two drives, whose light is part of the model.
 */
export function addCarrierParts(db, ObjType) {
  if (!db.type(CARRIER_TYPES[0])) return;
  const make = maker(ObjType, (o) =>
    db.hardpoints.set(o.name.toUpperCase(), o),
  );
  for (const p of PARTS)
    make("HardPoint", partName(p.bone), null, {
      Type: "HARD_POINT_" + (p.gun ? "WEAPON_LASER" : p.type),
      Is_Targetable: "Yes",
      Is_Destroyable: "Yes",
      Health: p.health,
      Tooltip_Text: p.gun ? "Light laser battery" : p.text,
      Death_Explosion_Particles: "Large_Explosion_Space",
      Attachment_Bone: p.bone,
      Collision_Mesh: p.bone,
      ...(p.gun && {
        Fire_Bone_A: p.bone,
        Fire_Bone_B: p.bone,
        Fire_Cone_Width: 360,
        Fire_Cone_Height: 360,
        Fire_Projectile_Type: "Proj_Ship_Laser_Light_R4",
        Fire_Min_Recharge_Seconds: 2,
        Fire_Max_Recharge_Seconds: 3,
        Fire_Pulse_Count: 4,
        Fire_Pulse_Delay_Seconds: 0.2,
        Fire_Range_Distance: 1100,
        Fire_SFXEvent: "Unit_Laser_Fire_CIS_Ship_2",
        Fire_Inaccuracy_Distance: [
          "All, 15",
          "Fighter, 4",
          "Interceptor, 4",
          "Bomber, 4",
        ],
        Allow_Opportunity_Fire_When_Idle: "True",
        Allow_Opportunity_Fire_When_Targeting: "True",
      }),
      ...(turretOf(p.bone) && {
        War_Turret_Speed: turretOf(p.bone)[0],
        War_Turret_Muzzles: turretOf(p.bone).slice(1).map(String),
      }),
    });
}
