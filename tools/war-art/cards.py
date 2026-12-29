# Galactic War fork (GPL-3.0-or-later): the unit cards and radar marks of the fork's own ships, from pictures of our own models.
#
#   python tools/war-art/cards.py <folder of pictures> [<folder to write to>]
#
# For each row of CARDS it needs two square pictures of the model, taken in the engine with nothing else in them: <name>_w.png on
# white and <name>_k.png on black. What differs between them is how much shows through, which gives clean edges. It writes
# WAR_CARD_*.PNG (50 x 50, as the game's own unit cards) and WAR_RADAR_*.PNG (100 x 100, seen from above, nose up, in greys: the
# radar tints it with its owner's colour).
#
# A new ship is a row here, a row in public/js/game/war/warcards.js and its two pictures.
import sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageFilter

# picture, file, kind, turn (degrees), brighter by
CARDS = [
    ("card_reaper", "WAR_CARD_DARK_REAPER", "card", 0, 1.35),
    ("card_shadow", "WAR_CARD_MASS_SHADOW_GENERATOR", "card", 0, 1.2),
    ("card_station", "WAR_CARD_CENTERPOINT", "card", 0, 1.5),
    ("radar_reaper", "WAR_RADAR_DARK_REAPER", "radar", 180, 1.0),
    ("radar_shadow", "WAR_RADAR_MASS_SHADOW_GENERATOR", "radar", 180, 1.0),
    ("radar_vengeance", "WAR_RADAR_VENGEANCE", "radar", 90, 1.0),
    ("card_intransigent", "WAR_CARD_INTRANSIGENT", "alive", 0, 1.0),
    ("radar_intransigent", "WAR_RADAR_INTRANSIGENT", "radar", 0, 1.0),
    ("card_dissident", "WAR_CARD_DISSIDENT", "alive", 0, 1.0),
    ("radar_dissident", "WAR_RADAR_DISSIDENT", "radar", 0, 1.0),
    ("card_rebel", "WAR_CARD_REBEL_DREADNOUGHT", "alive", 0, 0.95),  # keeps its red
    ("card_worldship", "WAR_CARD_WORLDSHIP", "card", 0, 1.9),
    ("radar_worldship", "WAR_RADAR_WORLDSHIP", "radar", 0, 1.0),
    # the Yuuzhan Vong's: what is alive keeps its colours
    *((f"card_{k}", f"WAR_CARD_VONG_{k}", "alive", 0, 1.0 if k == "MIIDBASAL" else 1.45) for k in "SKIPPER BOMBER SLAYER IFRIIL SCOUT SPORE DKRID VUASPAR MATALOK MIID MIIDASSAULT MIIDBASAL SLAVESHIP DREADNOUGHT".split()),
]


def cut(folder, name):
    """The ship alone, colour and transparency, trimmed to a square."""
    w, k = (np.asarray(Image.open(folder / f"{name}_{b}.png").convert("RGB"), float) / 255 for b in "wk")
    a = np.clip(1 - (w - k).mean(2), 0, 1)
    a[a < 0.02] = 0
    rgb = np.where(a[..., None] > 0, k / np.maximum(a[..., None], 1e-3), 0)
    ys, xs = np.nonzero(a > 0.1)
    side = max(np.ptp(ys), np.ptp(xs)) + 1
    cy, cx = (ys.min() + ys.max()) // 2, (xs.min() + xs.max()) // 2
    out = np.zeros((side, side, 4))
    y0, x0 = cy - side // 2, cx - side // 2
    y1, x1 = max(y0, 0), max(x0, 0)
    part = np.dstack([np.clip(rgb, 0, 1), a])[y1 : y0 + side, x1 : x0 + side]
    out[y1 - y0 : y1 - y0 + part.shape[0], x1 - x0 : x1 - x0 + part.shape[1]] = part
    return out


def shrink(p, size):
    """Smaller, the colour weighted by its cover, so nothing dark creeps in from outside."""
    pre = np.dstack([p[..., :3] * p[..., 3:], p[..., 3]]).astype(np.float32)
    ch = [np.asarray(Image.fromarray(pre[..., i]).resize((size, size), Image.LANCZOS)) for i in range(4)]
    a = np.clip(ch[3], 0, 1)
    return np.clip(np.dstack([c / np.maximum(a, 1e-3) for c in ch[:3]]), 0, 1), a


def finish(rgb, a, edge):
    """Fills the clear part with the edge's colour: the game mixes neighbours without regard to cover."""
    rgb = np.where(a[..., None] > 0.02, rgb, edge)
    return Image.fromarray((np.dstack([rgb, a]) * 255 + 0.5).astype(np.uint8), "RGBA")


def bold(p, width):
    """Without what is thinner than this share of the picture: at a card's size it is only noise."""
    n = max(3, int(p.shape[0] * width) | 1)
    a = Image.fromarray((p[..., 3] * 255).astype(np.uint8))
    a = a.filter(ImageFilter.MinFilter(n)).filter(ImageFilter.MaxFilter(n))
    return np.dstack([p[..., :3], np.minimum(p[..., 3], np.asarray(a, float) / 255)])


def card(p, gain, keep=0.35):
    rgb, a = shrink(bold(p, 0.012), 46)
    # hull metal nearly grey, as the game's cards are; the pink and violet lights keep their colour
    grey = rgb.mean(2, keepdims=True)
    lit = np.clip((np.maximum(rgb[..., 0], rgb[..., 2]) - rgb[..., 1]) * 5 - 0.6, 0, 1)[..., None]
    bright = np.clip(rgb * 2.2 - rgb[..., 1:2] * 0.9, 0, 1)
    rgb = np.clip((bright * lit + (grey + (rgb - grey) * keep) * (1 - lit)) * gain, 0, 1) ** 0.85
    soft = np.asarray(Image.fromarray((rgb * 255).astype(np.uint8)).filter(ImageFilter.UnsharpMask(1.0, 70, 0)), float) / 255
    rgb, a = np.pad(soft, ((2, 2), (2, 2), (0, 0))), np.pad(a, 2)
    # a thin light rim, as the game's cards have
    near = np.asarray(Image.fromarray((a * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(3)), float) / 255
    rim = np.clip(near - a, 0, 1) * 0.75
    cover = a + rim * (1 - a)
    grey = np.array([0.72, 0.74, 0.78])
    rgb = (rgb * a[..., None] + grey * (rim * (1 - a))[..., None]) / np.maximum(cover, 1e-3)[..., None]
    return finish(rgb, cover, grey)


def radar(p, gain):
    rgb, a = shrink(p, 92)
    g = rgb.mean(2)
    inside = g[a > 0.5]
    lo, hi = np.percentile(inside, [5, 95])
    g = 0.5 + 0.35 * np.clip((g - lo) / max(hi - lo, 1e-3), 0, 1) * gain
    g, a = np.pad(g, 4), np.pad(a, 4)
    thin = np.asarray(Image.fromarray((a * 255).astype(np.uint8)).filter(ImageFilter.MinFilter(5)), float) / 255
    g = np.where(thin < 0.5, 1.0, g)
    return finish(np.repeat(np.clip(g, 0, 1)[..., None], 3, 2), a, np.ones(3))


if __name__ == "__main__":
    folder = Path(sys.argv[1])
    out = Path(sys.argv[2]) if len(sys.argv) > 2 else Path(__file__).resolve().parents[2] / "public" / "war-art"
    for name, file, kind, turn, gain in CARDS:
        if not (folder / f"{name}_w.png").exists():
            continue
        p = np.rot90(cut(folder, name), turn // 90)
        (radar(p, gain) if kind == "radar" else card(p, gain, 1.0 if kind == "alive" else 0.35)).save(out / f"{file}.PNG")
        print(file)
