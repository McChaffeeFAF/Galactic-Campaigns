# Galactic War fork (GPL-3.0-or-later): the living surfaces the Yuuzhan Vong fleet shares (coral.py paints with them).
#
# Each gives, for places on a ship: how far the surface stands up there (in units), its colour, its shine and its light. With
# full=False only the first is asked for. `k` is the size of a ship's detail: 1 for one of about 550 units.
from coral import *

VIOLET, EMBER, SICK = C(0.50, 0.17, 1.0), C(1.0, 0.36, 0.07), C(0.42, 0.95, 0.16)
BLACK, DARK, MID = C(0.030, 0.026, 0.032), C(0.118, 0.106, 0.116), C(0.262, 0.246, 0.236)
PALE, BONE = C(0.445, 0.420, 0.388), C(0.62, 0.585, 0.520)
UMBER, OXBLOOD, RUST = C(0.150, 0.088, 0.055), C(0.150, 0.020, 0.024), C(0.33, 0.045, 0.040)
NONE = lambda p: np.zeros((len(p), 3), f32)


def pits(p, size, seed, share):
    """Small open mouths with a rim, some large and some small, where `share` is above 0."""
    f1, _, who = cells(p, size, seed)
    r = 0.14 + 0.24 * who**1.5
    on = smooth(share + who * 0.35, 0.22, 0.40)
    t = f1 / r
    return on * (0.55 * bump(t, 1.05, 0.28) - 1.0 * (1 - smooth(t, 0.35, 0.95))), on * (1 - smooth(t, 0.3, 0.9))


def shell(p, lip, shadow, full, k=1.0, hue=0.0, grain=(1, 0.22, 1), seed=0, light=VIOLET, worn=1.0, steep=0.0):
    """A plate of old coral: `lip` is how far its edge is (0 there). Rings of growth follow the edge, fibres run to it."""
    w = noise(p, 60 * k, seed) * 12 * k + noise(p, 21 * k, seed + 1) * 3 * k
    q = p * np.array(grain, f32)
    big = fbm(p, 72 * k, seed + 2, 3)
    fib = fbm(q + w[:, None] * 0.25, 9.5 * k, seed + 3, 3) * (1 - 0.7 * steep)
    r = (lip + w) / (10.5 * k)
    f = r - np.floor(r)
    ring = f**0.7 * (1 - smooth(f, 0.86, 1.0)) * (1 - 0.8 * steep)  # each ring laps over the next, as the shells do
    age = smooth(noise(p, 48 * k, seed + 4) + 0.25 * noise(p, 15 * k, seed + 5), -0.30, 0.35)
    c1, split, who = cells(p + w[:, None] * 0.55, 40 * k, seed + 6)
    crack = (1 - smooth(split, 0.004, 0.026)) * smooth(age + 0.5 * noise(p, 27 * k, seed + 15), 0.55, 1.0)
    _, s2, _ = cells(p + w[:, None] * 0.35, 13 * k, seed + 7)
    fine = (1 - smooth(s2, 0.02, 0.12)) * smooth(noise(p, 36 * k, seed + 16), 0.05, 0.45) * 0.8
    rib = 1 - np.abs(noise(q, 24 * k, seed + 17)) * 2.4  # low ridges that run to the edge
    pit, hole = pits(p, 8.5 * k, seed + 8, noise(p, 44 * k, seed + 9) * 0.9 - 0.10)
    grit = fbm(p, 3.6 * k, seed + 10, 3, 0.7)
    _, s3, w3 = cells(p + grit[:, None] * 1.1, 5.2 * k, seed + 20)
    much = smooth(noise(p, 38 * k, seed + 21) + 0.4 * noise(p, 13 * k, seed + 22), -0.35, 0.55)  # here a crackle, there worn smooth
    net_ = (1 - smooth(s3, 0.02, 0.16)) * much
    w3 = 0.5 + (w3 - 0.5) * much  # the coral's own fine crackle
    tiny, _ = pits(p, 3.4 * k, seed + 18, noise(p, 24 * k, seed + 19) * 0.9)
    rel = k * (2.4 * big + 0.8 * fib + 1.3 * rib + 1.15 * ring * (0.35 + 0.65 * age) - 0.62 * net_ + 0.3 * (w3 - 0.5) + 1.7 * pit + 0.62 * grit + 0.5 * tiny - 2.6 * crack - 0.55 * fine + 0.9 * (who - 0.5) * smooth(split, 0.03, 0.2) * age)
    if not full:
        return rel
    edge = 1 - smooth(lip, 1 * k, 20 * k)
    root = smooth(lip, 30 * k, 105 * k)
    tone = 0.66 + hue + 0.13 * big + 0.16 * fib + 0.26 * (ring - 0.5) + 0.14 * rib + 0.22 * grit - 0.20 * net_ + 0.16 * (w3 - 0.5) + 0.12 * tiny + 0.17 * (who - 0.5) * age + 0.34 * edge * worn - 0.30 * root - 0.55 * crack - 0.45 * hole - 0.16 * fine
    col = mix(mix(np.broadcast_to(DARK, p.shape), MID, tone * 2.6), PALE, tone * 2.3 - 0.75)
    col = mix(col, BONE, np.clip(tone * 1.7 - 1.15, 0, 1) * 0.8)
    stain = np.clip(noise(p, 95 * k, seed + 12) * 1.2 + 0.35 * fib - 0.05, 0, 1)
    col = mix(col, col * C(1.05, 0.90, 0.78), stain * 0.6)
    col = mix(col, col * C(0.90, 0.95, 1.04), np.clip(-noise(p, 80 * k, seed + 13) * 1.3 - 0.1, 0, 0.7))
    dark = 0.10 + 0.95 * shadow**1.25
    col = col * dark[:, None] * (1 - 0.75 * crack)[:, None]
    lit = (crack + 0.25 * (1 - smooth(split, 0.0, 0.11)) * age) * smooth(shadow, 0.62, 0.35)  # light only where it is dark
    gloss = np.clip(0.02 + 0.10 * tone + 0.02 * edge + 0.06 * ring * tone - 0.2 * crack, 0.02, 0.4)
    return rel, col, gloss, lit[:, None] * light * 0.9


def seated(ship, p, rel, full, col=None, gloss=None, lit=None, k=1.0, light=VIOLET):
    """What the paint does round a part: a dark ring at its foot and a worn collar, or a crater with wet, lit walls."""
    o, crater = ship.near(p)
    pit = crater & (o < 1.12)
    calm = np.where(o < 1.5, 0.45, 1)
    fold = np.abs(noise(p, 7 * k, 111)) * 1.4 * pit
    if not full:
        return rel * calm - k * fold
    foot = np.where(crater, 1 - 0.62 * smooth(o, 1.12, 0.80), 1 - 0.45 * smooth(o, 1.0, 0.75))
    rim = bump(o, np.where(crater, 1.22, 1.25), 0.16)
    col = mix(col, C(0.135, 0.070, 0.165), pit * 0.85) * foot[:, None]
    col = mix(col, BONE, rim * np.where(crater, 0.12, 0.30))
    lit = lit + ((smooth(o, 1.10, 0.75) * (0.10 + 0.25 * np.clip(fold, 0, 1))) * crater)[:, None] * light
    return rel * calm - k * fold, col, gloss + 0.25 * pit, lit


def flesh(p, shadow, full, k=1.0, grain=(0.35, 1, 0.35), seed=30, light=VIOLET, glow=1.0, hue=0.0):
    """What the shells grow on: dark sinew in bundles, with lit veins between them."""
    w = noise(p, 40 * k, seed) * 7 * k
    q = p * np.array(grain, f32) + w[:, None] * 0.5
    cord = np.abs(noise(q, 11 * k, seed + 1))
    sinew = 1 - cord * 1.9
    fine = fbm(q, 5 * k, seed + 2, 2)
    lump, split, who = cells(p + w[:, None], 19 * k, seed + 3)
    vein = np.abs(noise(p + w[:, None], 46 * k, seed + 5) + 0.18 * noise(p, 14 * k, seed + 6))
    ridge = bump(vein, 0, 0.10)
    rel = k * (2.2 * sinew + 0.8 * fine + 1.4 * (1 - lump) + 1.7 * ridge)
    if not full:
        return rel
    tone = 0.35 + hue + 0.30 * sinew + 0.20 * fine + 0.2 * (who - 0.5)
    col = mix(np.broadcast_to(C(0.060, 0.042, 0.048), p.shape), C(0.235, 0.155, 0.150), tone)
    col = mix(col, C(0.34, 0.22, 0.25), np.clip(sinew * 0.9 - 0.45 + fine * 0.3, 0, 0.6))
    col = mix(col, light * 0.24, ridge * 0.6) * (0.25 + 0.75 * shadow)[:, None]
    lit = bump(vein, 0, 0.030) * smooth(noise(p, 60 * k, seed + 7), -0.25, 0.35) + 0.20 * ridge
    return rel, col, 0.22 + 0.15 * fine, lit[:, None] * light * glow


# ---- small parts: `s` runs along them and `a` round them, from 0 to 1 --------------------------------------------------------
def thorn_skin(k=1.0, base=DARK, tip=BONE):
    def f(p, s, a, full):
        run = fbm(p * C(1, 1, 0.14), 1.6 * k, 61, 3)
        r = s**0.85 * 15 + noise(p, 9 * k, 62) * 0.5
        ring = np.abs(np.sin(r * math.pi)) ** 0.5
        rel = k * (0.42 * run + 0.30 * ring * (1 - s))
        if not full:
            return rel
        t = np.clip(s * 1.15 + run * 0.25 + 0.15 * (ring - 0.6), 0, 1)
        col = mix(mix(np.broadcast_to(base, p.shape), MID, t * 2.2), tip, t * 1.6 - 0.6) * (0.75 + 0.25 * smooth(s, 0.05, 0.25))[:, None]
        return rel, col, 0.25 + 0.4 * s, NONE(p)
    return f


def organ_skin(k=1.0, light=VIOLET, dark=C(0.050, 0.014, 0.090), hot=1.0):
    """A dovin basal: cords that run down it from the crown, wet and lit from within."""
    def f(p, s, a, full):
        w = noise(p, 9 * k, 71)
        th = a * 2 * math.pi
        cord = np.cos(7 * th + w * 5.0 + s * 4.0) * 0.45 + np.cos(13 * th - w * 6.0 - s * 2.0) * 0.25 + noise(p, 4 * k, 73) * 0.8
        cord = cord * (1 - smooth(s, 0.80, 1.0))
        knob, split, _ = cells(p, 3.6 * k, 72)
        rel = k * (1.0 * cord + 0.6 * (1 - knob) + 0.4 * w)
        if not full:
            return rel
        up = smooth(s, 0.05, 0.75)
        t = 0.45 + 0.35 * cord + 0.25 * w
        col = mix(np.broadcast_to(dark, p.shape), light * 0.22, t * (0.35 + 0.65 * up))
        col = mix(col, light * 0.24 + 0.14, np.clip(cord * 0.5 + up * 0.25 - 0.35, 0, 0.6))
        lit = (0.04 + 0.50 * np.clip(-cord, 0, 1) ** 1.2 + 0.10 * up + 0.12 * smooth(s, 0.82, 1.0)) * smooth(s, 0.08, 0.35) * hot
        return rel, col, 0.55 + 0 * s, lit[:, None] * light
    return f


def gun_skin(k=1.0, light=EMBER):
    """A gun: a swollen foot of coral, a pale lip and a bore that glows deep down."""
    def f(p, s, a, full):
        rough = fbm(p, 3.2 * k, 81, 3)
        rib = np.abs(np.sin(a * 2 * math.pi * 4.5 + noise(p, 6 * k, 82)))
        inside = smooth(s, 0.55, 0.61)
        pit, hole = pits(p, 3.0 * k, 83, noise(p, 7 * k, 84) * 0.8)
        rel = k * ((0.8 * rough + 0.7 * rib + 0.7 * pit) * (1 - inside) + 0.35 * rough * inside)
        if not full:
            return rel
        lip = bump(s, 0.51, 0.08)
        t = np.clip(0.42 + 0.25 * rough + 0.14 * rib + 0.22 * lip - 0.4 * hole, 0, 1)
        col = mix(mix(np.broadcast_to(DARK, p.shape), MID, t * 1.7), BONE, t * 1.5 - 0.75) * (0.70 + 0.30 * smooth(s, 0.1, 0.40))[:, None]
        col = mix(col, C(0.055, 0.022, 0.018), inside)
        deep = smooth(s, 0.62, 0.88)
        return rel, col, 0.06 + 0 * s, (deep**1.6 * (0.62 + 0.3 * rough))[:, None] * light * C(0.85, 0.45, 0.8)
    return f


def root_skin(k=1.0, base=OXBLOOD, tip=RUST, light=EMBER, lit=0.35):
    """Living coral, the only soft thing on the ship: blood red, going to rust at its ends."""
    def f(p, s, a, full):
        run = fbm(p * C(1, 1, 0.25), 2.0 * k, 91, 3)
        knob, split, who = cells(p, 2.6 * k, 92)
        rel = k * (0.55 * run + 0.55 * (1 - knob))
        if not full:
            return rel
        t = np.clip(s + run * 0.35 + (who - 0.5) * 0.3, 0, 1)
        col = mix(np.broadcast_to(base, p.shape), tip, t) * (0.55 + 0.5 * (1 - knob))[:, None]
        return rel, col, 0.35 + 0 * s, (smooth(s, 0.78, 1.0) * lit)[:, None] * light
    return f
