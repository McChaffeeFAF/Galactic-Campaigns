// Galactic War fork (GPL-3.0-or-later): the sounds of our own superweapons (DESIGN.md §6 decision 260). They are the game's and
// the mod's recordings, by file name, as events of our own: the stock events carry a hundred units, and these ships' effects
// reach thousands. Where a file is missing, its event is silent.
import { REAPER } from './heroshipdata.js';

const LOOP = { Is_3D: 'Yes', Play_Count: -1, Loop_Fade_In_Seconds: 0.8, Loop_Fade_Out_Seconds: 1.2, Priority: 1, Max_Instances: 2 },
  BLAST = { Is_3D: 'Yes', Priority: 1, Max_Instances: 3 },
  MAP = { Is_2D: 'Yes', Priority: 1, Max_Instances: 1 };
const loud = (volume, reach) => ({ Min_Volume: volume, Max_Volume: volume, Volume_Saturation_Distance: reach });
const pitch = (lo, hi = lo) => ({ Min_Pitch: lo, Max_Pitch: hi });

/** By event name; every one starts with `War_`. */
export const WAR_SOUNDS = {
  // the Dark Reaper: its works' hum, the harvest, a ship caught by it, the shockwave, its harvester's end; on the map, news of it
  War_Reaper_Engine_Loop: { Samples: 'EGL_Star_Forge.wav', ...LOOP, ...loud(75, 500) },
  War_Reaper_Harvest_Loop: { Samples: 'Force_Crush_Loop_1.wav', ...LOOP, ...loud(80, 900) },
  War_Reaper_Drain: { Samples: 'Force_Corruption_1.wav', ...BLAST, Max_Instances: 2, ...loud(85, 1000), ...pitch(82, 92) },
  War_Reaper_Wave: { Samples: 'EXP_Sizemic_Charge_2.wav', ...BLAST, ...loud(90, 1500), ...pitch(80, 86) },
  War_Reaper_Silenced: { Samples: 'EXP_Weaken_1.wav', ...BLAST, ...loud(100, 1500), ...pitch(72) },
  War_Reaper_Built: { Samples: 'Force_Summon_3.wav', ...MAP, ...loud(75, 100) },
  War_Reaper_Caught: { Samples: 'Force_Corruption_1.wav', ...MAP, ...loud(80, 100), ...pitch(80) },
  // the Mass Shadow Generator's collapse
  War_Shadow_Collapse: { Samples: 'EXP_Sizemic_Charge_2.wav', ...BLAST, ...loud(100, 2500), ...pitch(68) },
  // Centerpoint Station, on the map: it wakes, takes aim, fires, and is damaged
  War_Centerpoint_Wake: { Samples: 'GUI_Death_Star_Sequence_1.wav', ...MAP, ...loud(85, 100), ...pitch(70) },
  War_Centerpoint_Aim: { Samples: 'GUI_Death_Star_Sequence_1.wav', ...MAP, ...loud(80, 100), ...pitch(95) },
  War_Centerpoint_Fire: { Samples: 'EXP_Sizemic_Charge_2.wav', ...MAP, ...loud(85, 100), ...pitch(60) },
  War_Centerpoint_Broken: { Samples: 'EXP_Weaken_1.wav', ...MAP, ...loud(90, 100), ...pitch(60) }
};

/** Adds them to the game's events (gamedata.js), in every thread. */
export function addWarSounds(db, ObjType) {
  for (const [name, of] of Object.entries(WAR_SOUNDS)) {
    const e = new ObjType('SFXEvent', name);
    for (const [k, v] of Object.entries(of)) e.props.set(k.toLowerCase(), [String(v)]);
    db.sfx.set(name.toUpperCase(), e);
  }
}

// ---- the harvest's loop: heard while ships are being drained, which the page knows from its pictures (reaperfx.js) ----------
const fed = new WeakMap();
const now = () => globalThis.performance?.now() ?? 0;
export const heardFeeding = by => fed.set(by, now());

/** One more looping sound for a ship, beside its engines (sim.js loopEmitters). */
export function warLoops(u, out) {
  if (u.type.name === REAPER.type && now() - (fed.get(u) ?? -1e9) < 1300)
    out.push({ id: u.id + ':harvest', event: 'War_Reaper_Harvest_Loop', x: u.x, y: u.y, unit: u });
}
