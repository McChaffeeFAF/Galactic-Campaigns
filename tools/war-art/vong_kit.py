# Galactic War fork (GPL-3.0-or-later): what the Yuuzhan Vong fleet's ships carry, and how it is put on them (coral.py, vong_skins.py).
from vong_skins import *


class Grown(Ship):
    """A ship of the fleet: `k` is the size of its detail (1 for one of about 550 units), `file` the script that describes it."""

    def __init__(self, key, file, sheet, k=1.0, seed=77, root=None):
        super().__init__('WAR_VONG_' + key, sheet)
        self.key, self.file, self.k = key, os.path.abspath(file), k
        self.rng = np.random.default_rng(seed)
        self.thorn = self.part(thorn(30 * k, 4.2 * k), thorn_skin(k), 1.0)
        self.organ = self.part(dome(13 * k, 12 * k), organ_skin(k), 1.3)
        self.gun_ = self.part(mouth(5.0 * k, 8.5 * k, 0.62, 14), gun_skin(k), 1.5)
        self.root = self.part(turned(np.stack([np.zeros(12), np.zeros(12), np.linspace(0, 90 * k, 12)], 1), np.linspace(3, 2, 12) * k, 8), root or root_skin(k), 0.9)

    def _within(self, x, y, z, way):
        for _ in range(12):  # a place beyond the hull's edge is brought in towards the middle
            try:
                return self.meet((x, y, z), way)
            except ValueError:
                x *= 0.85
        return self.meet((x, y, z), way)

    def top(self, x, y):
        return self._within(x, y, 400, (0, 0, -1))

    def under(self, x, y):
        return self._within(x, y, -400, (0, 0, 1))

    def flank(self, side, y, z):
        return self.meet((side * 400, y, z), (-side, 0, 0))

    def spike(self, q, n, way, size, sink=3):
        """A thorn, if nothing else grows there."""
        k = self.k * size
        if not self.clear(q, 6 * k):
            return
        self.put(self.thorn, q - unit(way) * sink * k, unit(way), size, self.rng.uniform(0, 6))
        self.seat(q, n, 6.6 * k)

    def gun(self, name, q, n, size, lean=(0, -0.35, 0)):
        """A gun, and the place its shots leave from."""
        k = self.k * size
        fwd = unit(n + V3(*lean))
        self.put(self.gun_, q - fwd * 2.5 * k, fwd, size, self.rng.uniform(0, 6))
        self.seat(q, fwd, 7.2 * k, 3)
        self.bone(name, q + fwd * 8 * k, fwd, (0, 0, 1))

    def basal(self, q, n, size):
        """An organ that shields the ship, sunk in a crater: these go on first, and everything else keeps clear of them."""
        k = self.k * size
        self.put(self.organ, q - n * 8 * k, n, size * self.rng.uniform(0.9, 1.05, 3), self.rng.uniform(0, 6))
        self.seat(q, n, 14.5 * k, True)
        self.lamp('BASAL', q + n * 2 * k, 11 * k)

    def drive(self, q, n, size):
        """One of the bare organs that move the ship."""
        self.lamp('DRIVE', q + n * 4 * self.k * size, 12 * self.k * size)
        self.put(self.organ, q - n * 5 * self.k, unit(n + V3(0, 1.0, 0)), size * self.rng.uniform(0.85, 1.15, 3), self.rng.uniform(0, 6))

    def branch(self, q, way, long, r, deep_):
        """Living coral: a branch that forks `deep_` times."""
        rng = self.rng
        side = unit(np.cross(way, V3(0, 0, 1)))
        turn = side * rng.uniform(-0.5, 0.5) + V3(0, 0.35, rng.uniform(-0.25, 0.35))
        path = bezier([q, q + way * long * 0.4, q + way * long * 0.75 + turn * long * 0.2, q + way * long + turn * long * 0.5], 6 if deep_ else 5)
        self.bend(self.root, path, np.linspace(r, r * 0.45, len(path)), 5 if deep_ > 1 else 4)
        if deep_:
            tip = unit(path[-1] - path[-2])
            for u in np.linspace(-0.75, 0.75, 3 if rng.random() < 0.4 else 2):
                m = len(path) - 1 - rng.integers(0, 2)
                self.branch(path[m], unit(tip + V3(0, 1, 0) * u * 0.9 + V3(0, 0, rng.uniform(-0.45, 0.35))), long * rng.uniform(0.6, 0.85), r * 0.55, deep_ - 1)

    def fan(self, q, n, x):
        """A cluster of branches that hangs out to one side."""
        rng, k = self.rng, self.k
        for j in range(rng.integers(2, 4)):
            self.branch(q - n * 4 * k + V3(0, j * 6 - 6, 0) * k, unit(V3(x * rng.uniform(0.6, 1.0), rng.uniform(0.1, 0.9), rng.uniform(-0.5, 0.0))), rng.uniform(13, 21) * k, rng.uniform(1.9, 2.7) * k, 2)


def surfaces(ship, p, shadow, full, kinds):
    """Paints each point as what it is: `kinds` are (which points, paint(their numbers))."""
    out = [np.zeros(len(p), f32), np.zeros((len(p), 3), f32), np.zeros(len(p), f32), np.zeros((len(p), 3), f32)]
    for m, f in kinds:
        i = np.nonzero(m)[0]
        if len(i):
            r = f(i)
            for o, v in zip(out, r if full else (r, )):
                o[i] = v
    return out


_laid = {}


def laid(f, rents):
    """The rents, brought onto the surface of `f`."""
    if f not in _laid:
        _laid[f] = [(settle(f, np.array(bezier(pts, 7), f32), 8)[0], np.interp(np.linspace(0, 1, 7), np.linspace(0, 1, len(r)), r)) for pts, r in rents]
    return _laid[f]


def crust(p, d, rents, thick=10.0, k=1.0):
    """A hull that has torn open: `rents` are (points, radii) of the tears. Gives the crust, how far its edge is, and the flesh."""
    lip = np.full(len(p), 200.0, f32)
    for pts, radii in rents:
        lip = np.minimum(lip, limb(p, pts, radii, 1.0, 7)[0])
    lip = lip + (6 * noise(p, 34 * k, 301) + 3 * noise(p, 13 * k, 302)) * k
    return both(d, -lip, 4.5 * k), lip, d + thick * k + 1.5 * k * noise(p, 25 * k, 303)


def terrace(d, u, period, high):
    """Shells that lap over one another along `u`: each rises to its lip and drops to the next. Gives the hull and how far the lip is."""
    f = u / period
    f = f - np.floor(f)
    return d - high * f**1.3 * (1 - smooth(f, 0.93, 1.0)), (1 - f) * period


def scales(d, u, v, period, high, tip=0.8, spike=0.0):
    """Pointed scales in staggered rows: `u` runs to their tips, `v` across them (1 a scale)."""
    rise, lip = np.zeros(len(d), f32), np.full(len(d), period, f32)
    row = np.floor(u / period)
    for j in (0, 1):
        i = row - j
        w = v + 0.5 * np.mod(i, 2)
        x = np.abs(2 * (w - np.floor(w)) - 1)
        end = (i + 1) * period + tip * period * (1 - x) ** 1.3
        t = (u - i * period) / (end - i * period)
        ridge = (1 - x) ** 2 * 0.45
        h = high * np.clip(t, 0, 1) ** 1.2 * (0.75 + ridge) * (1 - smooth(t, 0.80, 1.0))
        h = h + spike * (1 - x) ** 5 * np.clip(t, 0, 1) ** 4 * (1 - smooth(t, 0.90, 1.0))
        m = h > rise
        rise, lip = np.where(m, h, rise), np.where(m, end - u, lip)
    return d - rise, lip


def coat(ship, p, n, shadow, full, outer, lip, core, k=1.0, tint=None, sh={}, fl={}, base=None):
    """Coral where the shell is outermost, flesh where it is not, and what grows round the parts."""
    on = outer < core
    steep = smooth(np.abs(n[:, 1]), 0.35, 0.75)
    wall = 0 * steep
    if base:  # the drop from one shell to the next: plain and dark, or its rings would smear down it
        wall = smooth((n * unit(slope(base, p, 3.0))).sum(1), 0.86, 0.50)
        steep, lip = np.maximum(wall, steep * 0.4), lip * (1 - wall)
    out = surfaces(ship, p, shadow, full, (
        (on, lambda i: shell(p[i], lip[i], shadow[i], full, k, steep=steep[i], **sh)),
        (~on, lambda i: flesh(p[i], shadow[i], full, k, **{'glow': 1.3, **fl}))))
    if not full:
        return seated(ship, p, out[0], False, k=k)
    if base:
        out[1] = out[1] * (1 - 0.45 * wall * on)[:, None]
        out[3] = out[3] * (1 - wall * on)[:, None]
    if tint is not None:
        out[1] = np.where(on[:, None], out[1] * tint, out[1])
    return seated(ship, p, *(out[0], True, *out[1:]), k=k)


def pairs(*a):
    """Places on both flanks: (y, z) -> (side, y, z)."""
    return [(x, y, z) for y, z in a for x in (-1, 1)]


def main(build, keys):
    import sys
    for key in sys.argv[1:] or keys:
        build(key).finish()
