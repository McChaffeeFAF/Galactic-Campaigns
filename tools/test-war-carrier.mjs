// Galactic War fork (GPL-3.0-or-later): the Tariff-class droid carrier (war/carrierdata.js): its model and what sits on it, its
// price and its droids, and who can build it where. Needs the game and Remake.
//
//   node tools/test-war-carrier.mjs
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

const mod =
  process.env.SWR_TEST_MOD ||
  process.env.SWR_REMAKE ||
  "C:/Program Files (x86)/Steam/steamapps/workshop/content/32470/3372762649";
const { bootWar, gamePath } = await import("../war/headless.mjs");
try {
  gamePath();
  if (!existsSync(mod)) throw 0;
} catch {
  console.log("skipped: no game install or no Remake at", mod);
  process.exit(0);
}
const { parseALO } = await import("../public/js/alo.js");
const {
  CARRIER_TYPES,
  CARRIER_WORLDS,
  addCarrier,
  addCarrierParts,
  carrierBones,
} = await import("../public/js/game/war/carrierdata.js");
const { warArt } = await import("../public/js/game/war/warart.js");

// ---- the model: small enough, whole, and with a bone inside its hull for every part
const [[file, plain], wanted] = carrierBones();
const read = (folder, name) => {
  const at = warArt(`Data/Art/${folder}/${name}`);
  assert.ok(at, `${name} comes from our own folder`);
  const b = readFileSync(new URL(at));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
};
const model = parseALO(read("Models", file));
const mesh = (n) => model.meshes.find((m) => m.name === n);
const count = (n) =>
  mesh(n).subs.reduce((sum, s) => sum + s.geometry.nPrims, 0);
const guns = model.meshes
  .filter((m) => /^(Turret|Barrels)$/.test(m.name))
  .reduce((sum, m) => sum + m.subs[0].geometry.nPrims, 0);
const drawn = [count("Hull") + guns, count("Lights")];
assert.ok(drawn[0] > 5000 && drawn[0] + drawn[1] < 25000, `${drawn} triangles`);
assert.ok(
  mesh("Collision").hidden &&
    mesh("Collision").collision &&
    count("Collision") < 1500,
);
for (const n of [".DDS", "_B.DDS", "_L.PNG"])
  assert.ok(read("Textures", file.replace(".ALO", n)).byteLength > 1000, n);
const box = (n) =>
  [mesh(n).bbox.slice(0, 3), mesh(n).bbox.slice(3)].map((v) => [...v]);
const [min, max] = box("Hull"),
  [from, to] = box("Collision"),
  size = min.map((v, i) => max[i] - v);
assert.ok(
  size[0] > 380 && size[0] < 420,
  `its wings are as wide as a Munificent is long: ${size[0]}`,
);
assert.ok(size[1] < 210, `and it is half as long: ${size[1]}`);
for (const [i, v] of from.entries())
  assert.ok(Math.abs(v - min[i]) < 14, "what shots hit is what is seen");
for (const [i, v] of to.entries())
  assert.ok(Math.abs(v - max[i]) < 14, "what shots hit is what is seen");
// the others' version is the same ship with the same textures, but for the places the emblem is on
const other = parseALO(read("Models", plain));
assert.equal(
  other.meshes.find((m) => m.name === "Hull").subs[0].geometry.nPrims,
  count("Hull"),
);
assert.deepEqual(
  [...other.meshes.find((m) => m.name === "Hull").bbox],
  [...mesh("Hull").bbox],
);
assert.deepEqual(
  other.bones.map((b) => [b.name, ...b.matrix]),
  model.bones.map((b) => [b.name, ...b.matrix]),
);
const texturesOf = (name) =>
  [
    ...new Set(
      Buffer.from(read("Models", name))
        .toString("latin1")
        .match(/WAR_TF_CARRIER\w*\.(?:DDS|PNG)/g),
    ),
  ].sort();
assert.deepEqual(texturesOf(file), [
  "WAR_TF_CARRIER.DDS",
  "WAR_TF_CARRIER_B.DDS",
  "WAR_TF_CARRIER_L.PNG",
]);
assert.deepEqual(texturesOf(plain), texturesOf(file));
assert.ok(
  !Buffer.from(read("Models", file)).equals(Buffer.from(read("Models", plain))),
  "only one of them has the emblem",
);
const bones = new Map(model.bones.map((b) => [b.name.toUpperCase(), b]));
for (const n of wanted) {
  const b = bones.get(n.toUpperCase());
  assert.ok(b, `${n}: no such bone`);
  const at = [3, 7, 11].map((i) => b.matrix[i]);
  // (where a gun turns, that is its barrels' end, which is no part of the hull: gunturrets.js)
  const gun = bones.get(n.toUpperCase() + "@0"),
    past = gun ? 14 : 3;
  assert.ok(
    at.every((v, i) => v > min[i] - past && v < max[i] + past),
    `${n} at ${at} is on the ship`,
  );
}
for (const n of wanted.filter((n) => n.endsWith("_R")))
  assert.ok(wanted.includes(n.slice(0, -1) + "L"), n);

// ---- the ships
const war = await bootWar({ mod, seed: 7 }),
  g = war.galaxy,
  { db } = await import("../public/js/gamedata.js"),
  { aiProductionBlock, setTechLevel } = await import(
    "../public/js/game/galacticproduction.js"
  ),
  { stationTypes, catalogue } = await import(
    "../public/js/game/war/ai/spending.js"
  ),
  { placeStartingForce } = await import("../public/js/game/galaxy.js");
const t = (n) => db.type(n);
await war.step();
assert.equal(CARRIER_TYPES.length, 4);
const munificent = t("Munificent_Frigate_CIS");
for (const name of CARRIER_TYPES) {
  const type = t(name);
  assert.ok(type, name);
  assert.equal(
    type.str("Space_Model_Name"),
    name.endsWith("_CIS") ? file : plain,
    `${name}: the emblem is for the CIS alone`,
  );
  assert.deepEqual(
    [
      "Build_Cost_Credits",
      "Tactical_Build_Cost_Multiplayer",
      "Population_Value",
      "Tech_Level",
    ].map((k) => type.num(k, NaN)),
    [5000, 5000, 9, 1],
    name,
  );
  assert.ok(
    type.num("Build_Cost_Credits") > munificent.num("Build_Cost_Credits") &&
      type.num("Tactical_Health") < munificent.num("Tactical_Health"),
    name,
  );
  assert.equal(type.num("Custom_Hard_YExtent") * 2, 400);
  assert.ok(
    db.text.has(type.str("Text_ID").toUpperCase()),
    `${name} has a name`,
  );
  const parts = type.list("HardPoints");
  assert.equal(parts.length, wanted.length);
  for (const n of parts) {
    const h = db.hardpoint(n);
    assert.ok(
      h &&
        bones.has(h.str("Attachment_Bone").toUpperCase()) &&
        h.num("Health", 0) > 0,
      n,
    );
    if (!/WEAPON/.test(h.str("Type"))) continue;
    assert.ok(
      t(h.str("Fire_Projectile_Type"))?.num("Projectile_Damage", 0) > 0,
      n,
    );
    assert.ok(
      bones.has(h.str("Fire_Bone_A").toUpperCase()) &&
        h.num("Fire_Range_Distance", 0) > 0,
      n,
    );
  }
  for (const list of [
    "Starting_Spawned_Units_Tech_0",
    "Reserve_Spawned_Units_Tech_0",
  ]) {
    const flies = type.tuples(list);
    assert.equal(flies.length, 2, list);
    for (const [squad, n] of flies)
      assert.ok(
        t(squad)?.list("Squadron_Units").length && +n > 0,
        `${squad} is in the mod`,
      );
  }
}
// read again (a save, the sandbox), nothing is made twice
const before = db.types.size;
addCarrier(db, null);
assert.equal(db.types.size, before);
assert.equal(typeof addCarrierParts, "function");

// ---- who builds it where
/** Why `owner` can't build it at a world given to it with a full star base and its yard; null where it can. */
function block(planet, owner, yard, ship) {
  const p = g.planets.find((x) => x.name === planet);
  assert.ok(p, planet);
  p.owner = p.stationOwner = owner;
  p.orbitalStructures.length = 0;
  g.fleets.splice(
    0,
    g.fleets.length,
    ...g.fleets.filter((f) => f.planet !== p.index),
  );
  placeStartingForce(
    p,
    owner,
    stationTypes(owner).sort(
      (a, b) => b.num("Base_Level", 0) - a.num("Base_Level", 0),
    )[0],
    g.fleets,
  );
  if (yard) placeStartingForce(p, owner, t(yard), g.fleets);
  p.spaceLevel = 5;
  return aiProductionBlock(g, p.index, owner, t(ship));
}
for (const p of g.players) setTechLevel(g, p.faction, 5);
const home = CARRIER_WORLDS.find((n) => g.planets.some((p) => p.name === n));
assert.ok(home, "one of its worlds is on the map");
for (const [owner, yard, side] of [
  ["CIS", "GC_Shipyard_CIS", "CIS"],
  ["Empire", "GC_Shipyard1_E", "E"],
  ["RebelAlliance", "GC_Shipyard1_RA", "R"],
  ["CriminalUnderworld", "GC_Shipyard1_CU", "U"],
]) {
  const ship = "War_TF_Carrier_" + side;
  if (!g.players.some((p) => p.faction === owner)) {
    console.log(
      `note: ${owner} isn't in this galaxy; its version is only read`,
    );
    assert.ok(t(ship).list("Affiliation").includes(owner), ship);
    continue;
  }
  for (const world of CARRIER_WORLDS.filter((n) =>
    g.planets.some((p) => p.name === n),
  ))
    assert.equal(block(world, owner, yard, ship), null, `${owner} at ${world}`);
  assert.equal(
    block(home, owner, null, ship),
    "Requires a special structure",
    `${owner} needs its yard`,
  );
  assert.equal(
    block("Coruscant_GC", owner, yard, ship),
    side === "CIS" ? null : "Requires another production planet",
    `${owner} at Coruscant`,
  );
  assert.ok(
    catalogue(owner).some((c) => c.type === t(ship)),
    `${owner}'s AI knows it`,
  );
}
console.log(
  `PASS: the droid carrier: ${drawn[0]} + ${drawn[1]} triangles, ${wanted.length} parts at their bones, four sides`,
);
process.exit(0);
